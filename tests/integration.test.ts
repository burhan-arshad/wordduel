import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/game/games';
import { api, beginMatch, connect, createEnv, startRoom, worker, type Player, type TestEnv } from './helpers/harness';

const WORDS = { BANANA: ['B', 'A', 'N'], HAPPY: ['H', 'A', 'P', 'Y'] } as const;

/** `winner` reveals the loser's word; `loser` wastes turns with misses. `first` is whoever moves first. */
async function win(winner: Player, loser: Player, letters: readonly string[], first: Player) {
  const junk = ['Z', 'Q', 'X', 'J', 'K', 'V', 'W'];
  let j = 0, i = 0, wTurn = first === winner;
  while (i < letters.length) {
    if (wTurn) await winner.send({ t: 'guess', letter: letters[i++] });
    else await loser.send({ t: 'guess', letter: junk[j++] });
    wTurn = !wTurn;
  }
}
const lettersFor = (word: string) => [...new Set(word)];
const raw = (p: Player) => JSON.stringify(p.msgs);
const one = async (env: TestEnv, sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).first();
const all = async (env: TestEnv, sql: string, ...b: unknown[]) => (await env.DB.prepare(sql).bind(...b).all()).results;

// ------------------------------------------------------------------ rooms

test('create room returns an unpredictable code, invite link and guest token; rows land in D1', async () => {
  const env = createEnv();
  const r = await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox' });
  assert.equal(r.status, 200);
  assert.match(r.data.code, /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal(r.data.inviteUrl, `https://wordduel.test/?room=${r.data.code}`);
  assert.ok(r.data.token.length >= 40 && r.data.guestId);
  assert.equal((await one(env, 'SELECT status FROM rooms WHERE code = ?1', r.data.code) as any).status, 'waiting');
  assert.equal((await one(env, 'SELECT status, player1_nickname FROM game_matches WHERE room_code = ?1', r.data.code) as any).player1_nickname, 'Alice');
  // only a HASH of the token is stored
  assert.equal(await one(env, 'SELECT 1 FROM players WHERE token_hash = ?1', r.data.token), null);
  const info = await api(env, 'GET', `/api/rooms/${r.data.code}`);
  assert.deepEqual(info.data, { ok: true, exists: true, game: 'wordduel' });
  assert.deepEqual((await api(env, 'GET', '/api/rooms/ZZZZZZ')).data, { ok: true, exists: false });
});

test('nickname / avatar / code validation on create and join', async () => {
  const env = createEnv();
  for (const body of [
    { nickname: '', avatar: 'fox' }, { nickname: 'A', avatar: 'fox' }, { nickname: '<script>', avatar: 'fox' },
    { nickname: 'x'.repeat(40), avatar: 'fox' }, { nickname: 'Alice', avatar: 'dog-hacker' }, { nickname: 'Alice' }, { avatar: 'fox' },
  ]) {
    const r = await api(env, 'POST', '/api/rooms', body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.equal((await api(env, 'POST', '/api/rooms/join', { code: 'abc', nickname: 'Bob', avatar: 'cat' })).data.code, 'invalid_code');
  assert.equal((await api(env, 'POST', '/api/rooms/join', { code: 'ZZZZZZ', nickname: 'Bob', avatar: 'cat' })).status, 404);
  const bad = await env.DB.prepare('SELECT 1').first(); void bad;
  const res = await (await import('./helpers/harness')).worker.fetch(new Request('https://wordduel.test/api/rooms', { method: 'POST', body: 'not json' }), env as any);
  assert.equal(res.status, 400);
});

test('third player is rejected; duplicate nickname refused; the same guest can rejoin without creating a second identity', async () => {
  const env = createEnv();
  const c = await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox' });
  const dup = await api(env, 'POST', '/api/rooms/join', { code: c.data.code, nickname: 'ALICE', avatar: 'cat' });
  assert.equal(dup.data.code, 'nickname_taken');
  const j = await api(env, 'POST', '/api/rooms/join', { code: c.data.code, nickname: 'Bob', avatar: 'cat' });
  assert.equal(j.data.seat, 1);
  const third = await api(env, 'POST', '/api/rooms/join', { code: c.data.code, nickname: 'Carol', avatar: 'owl' });
  assert.equal(third.status, 409);
  assert.equal(third.data.code, 'room_full');
  const back = await api(env, 'POST', '/api/rooms/join', { code: c.data.code, nickname: 'Bob', avatar: 'cat', token: j.data.token });
  assert.ok(back.data.ok && back.data.rejoined && back.data.seat === 1 && back.data.token === null);
  assert.equal(back.data.guestId, j.data.guestId);
  // Carol (rejected) still got a guest row but is NOT in the room; players table holds no duplicate for Bob.
  assert.equal(((await one(env, "SELECT COUNT(*) AS n FROM players WHERE nickname = 'Bob'")) as any).n, 1);
  // A third socket with Carol's (valid but non-member) token cannot get in
  const carolToken = third.data.token;
  assert.equal(carolToken ?? null, null); // rejected join does not hand out a usable token for this room
  const room = await api(env, 'GET', `/api/rooms/${c.data.code}`);
  assert.ok(room.data.exists);
});

// ------------------------------------------------------------------ websocket security

test('websocket: must authenticate first; bad token and non-members are refused; unknown rooms 404', async () => {
  const env = createEnv();
  const c = await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox' });
  const { worker } = await import('./helpers/harness');
  const missing = await worker.fetch(new Request('https://wordduel.test/ws/ZZZZZZ', { headers: { Upgrade: 'websocket' } }), env as any);
  assert.equal(missing.status, 404);
  const noUpgrade = await worker.fetch(new Request(`https://wordduel.test/ws/${c.data.code}`), env as any);
  assert.equal(noUpgrade.status, 426);

  const bad = await connect(env, c.data.code, 'x'.repeat(43), 'bad');
  assert.equal(bad.ws.closed?.code, 4403);
  assert.equal(bad.msgs[0].t, 'auth_failed');

  // a real guest who is NOT in this room
  const other = await api(env, 'POST', '/api/rooms', { nickname: 'Mallory', avatar: 'ghost' });
  const intruder = await connect(env, c.data.code, other.data.token, 'mallory');
  assert.equal(intruder.ws.closed?.code, 4403, 'valid guest token but not a member of THIS room');

  // sending game messages before auth closes the socket
  const res = await worker.fetch(new Request(`https://wordduel.test/ws/${c.data.code}`, { headers: { Upgrade: 'websocket' } }), env as any);
  const sock = (res as any).webSocket;
  sock.send(JSON.stringify({ t: 'guess', letter: 'A' }));
  await env.hub.settle();
  assert.equal(sock.closed?.code, 4401);
});

test('unauthenticated sockets are dropped by the alarm after the auth timeout', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const env = createEnv();
  const c = await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox' });
  const { worker } = await import('./helpers/harness');
  const res = await worker.fetch(new Request(`https://wordduel.test/ws/${c.data.code}`, { headers: { Upgrade: 'websocket' } }), env as any);
  const sock = (res as any).webSocket;
  t.mock.timers.tick(11_000);
  await env.rooms.get(c.data.code)!.alarm();
  assert.equal(sock.closed?.code, 4401);
});

test('malformed / oversized / unknown websocket messages get errors, never crash the room', async () => {
  const env = createEnv();
  const { p1 } = await startRoom(env);
  p1.clear();
  p1.ws.send('not json'); await env.hub.settle();
  p1.ws.send(JSON.stringify({ t: 'warp-core' })); await env.hub.settle();
  p1.ws.send(JSON.stringify({ t: 'chat', text: 'x'.repeat(5000) })); await env.hub.settle();
  p1.ws.send(JSON.stringify([1, 2])); await env.hub.settle();
  assert.deepEqual(p1.errors().map((e) => e.code), ['bad_message', 'unknown_type', 'bad_message', 'bad_message']);
  await p1.send({ t: 'ready', ready: true });
  assert.equal(p1.state().players[0].ready, true);
});

test('per-connection rate limit throttles message floods', async () => {
  const env = createEnv();
  const { p1 } = await startRoom(env);
  p1.clear();
  for (let i = 0; i < 60; i++) p1.ws.send(JSON.stringify({ t: 'ping', ts: i }));
  await env.hub.settle();
  assert.ok(p1.errors().some((e) => e.code === 'rate_limited'));
});

// ------------------------------------------------------------------ lobby + gameplay

test('lobby shows both players, presence and ready; game starts only when both are ready; words stay private', async () => {
  const env = createEnv();
  const { p1, p2 } = await startRoom(env);
  const lobby = p1.state();
  assert.equal(lobby.phase, 'lobby');
  assert.deepEqual(lobby.players.map((p: any) => [p.nickname, p.avatar, p.connected, p.ready]), [['Alice', 'fox', true, false], ['Bob', 'cat', true, false]]);
  await p1.send({ t: 'ready', ready: true });
  assert.equal(p2.state().players[0].ready, true);
  assert.equal(p2.state().phase, 'lobby');
  await p1.send({ t: 'word', word: 'BANANA' });
  assert.equal(p1.errors().at(-1).code, 'bad_phase', 'no words before the lobby is complete');
  await p2.send({ t: 'ready', ready: true });
  assert.equal(p1.state().phase, 'words');
  await p1.send({ t: 'word', word: 'a' });
  assert.equal(p1.errors().at(-1).code, 'invalid_word');
  await p1.send({ t: 'word', word: 'bAnAnA ' });
  assert.equal(p1.state().myWord, 'BANANA');
  assert.equal(p2.state().players[0].wordSubmitted, true);
  assert.equal(p2.state().target.length, 6);
  assert.equal(p2.state().phase, 'words');
  await p2.send({ t: 'word', word: 'happy' });
  assert.equal(p1.state().phase, 'playing');
  assert.ok([0, 1].includes(p1.state().turn));
  assert.equal(p1.events('match_started').length, 1);
});

test('full match over websockets: correct/incorrect/duplicate/out-of-turn, winner decided server-side, words hidden until the end', async () => {
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env);
  const { firstP, secondP } = await beginMatch(env, p1, p2);
  const target = (p: Player) => (p === p1 ? 'HAPPY' : 'BANANA');
  // out of turn
  secondP.clear();
  await secondP.send({ t: 'guess', letter: 'A' });
  assert.equal(secondP.errors().at(-1).code, 'not_your_turn');
  // invalid inputs
  firstP.clear();
  for (const letter of ['AB', '5', '', null]) await firstP.send({ t: 'guess', letter });
  assert.deepEqual(new Set(firstP.errors().map((e) => e.code)), new Set(['invalid_guess']));
  // correct then duplicate
  await firstP.send({ t: 'guess', letter: 'a' });
  assert.equal(firstP.events('guess').at(-1).hit, true);
  assert.equal(secondP.state().turn, secondP.seat);
  await secondP.send({ t: 'guess', letter: 'Z' });
  assert.equal(secondP.events('guess').at(-1).hit, false);
  await firstP.send({ t: 'guess', letter: 'A' });
  assert.equal(firstP.errors().at(-1).code, 'duplicate_guess');
  // nobody has seen the opponent's word yet
  assert.ok(!raw(p2).includes('BANANA'), 'p2 must never receive BANANA (p1 secret)');
  assert.ok(!raw(p1).includes('HAPPY'), 'p1 must never receive HAPPY (p2 secret)');
  const st = firstP.state();
  assert.deepEqual(st.stats[firstP.seat], { attempts: 1, correct: 1, wrong: 0 });
  assert.deepEqual(st.stats[secondP.seat], { attempts: 1, correct: 0, wrong: 1 });
  // finish: first player wins
  const need = lettersFor(target(firstP)).filter((l) => l !== 'A');
  let turnIsFirst = true;
  for (const l of need) {
    if (!turnIsFirst) await secondP.send({ t: 'guess', letter: ['Q', 'X', 'J', 'K'][need.indexOf(l)] });
    await firstP.send({ t: 'guess', letter: l });
    turnIsFirst = false;
  }
  // (loop above alternates correctly: second player moves between first player's guesses)
  assert.equal(firstP.state().phase, 'finished');
  assert.equal(p1.state().result.winner, firstP.seat);
  assert.deepEqual(p2.state().result.words, ['BANANA', 'HAPPY']);
  assert.equal(p1.events('finished').length, 1);
  await secondP.send({ t: 'guess', letter: 'E' });
  assert.equal(secondP.errors().at(-1).code, 'match_over');
  // persisted
  const m = (await one(env, 'SELECT * FROM game_matches WHERE room_code = ?1', code)) as any;
  assert.equal(m.status, 'completed');
  assert.equal(m.winner_id, firstP.guestId);
  assert.equal(m.loser_id, secondP.guestId);
  assert.ok(m.duration_seconds >= 0 && m.started_at && m.ended_at);
  const stats = await all(env, 'SELECT * FROM match_statistics WHERE match_id = ?1 ORDER BY seat', m.id) as any[];
  assert.equal(stats.length, 2);
  assert.equal(stats.find((s) => s.player_id === firstP.guestId).won, 1);
  assert.equal(stats.reduce((n, s) => n + s.attempts, 0), (await all(env, 'SELECT 1 FROM letter_guesses WHERE match_id = ?1', m.id)).length);
  assert.equal(((await one(env, 'SELECT status FROM rooms WHERE code = ?1', code)) as any).status, 'finished');
});

test('simultaneous guesses: only one is accepted per turn, the loser of the race is rejected', async () => {
  const env = createEnv();
  const { p1, p2 } = await startRoom(env);
  const { firstP, secondP } = await beginMatch(env, p1, p2);
  // Fire three guesses before the room has answered any of them:
  // the player who is NOT on turn, then the on-turn player twice in a row.
  firstP.clear(); secondP.clear();
  secondP.ws.send(JSON.stringify({ t: 'guess', letter: 'B' }));
  firstP.ws.send(JSON.stringify({ t: 'guess', letter: 'A' }));
  firstP.ws.send(JSON.stringify({ t: 'guess', letter: 'C' }));
  await env.hub.settle();
  const st = firstP.state();
  assert.equal(st.stats[firstP.seat].attempts, 1, 'a second rapid guess in the same turn must not count');
  assert.equal(st.stats[secondP.seat].attempts, 0, 'a guess sent out of turn must not count');
  assert.equal(st.turn, secondP.seat);
  assert.equal(secondP.errors().filter((e) => e.code === 'not_your_turn').length, 1);
  assert.equal(firstP.errors().filter((e) => e.code === 'not_your_turn').length, 1);
});

// ------------------------------------------------------------------ hints over websockets

test('synonym hint: request -> opponent popup event -> manual submission -> requester receives it; counts persisted', async () => {
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env);
  const { firstP } = await beginMatch(env, p1, p2, 'BANANA', 'HAPPY'); void firstP;
  // p1 is guessing HAPPY (p2's word). p1 asks p2 for a synonym.
  p1.clear(); p2.clear();
  await p1.send({ t: 'hint_request', type: 'synonym' });
  assert.equal(p2.events('hint_incoming').length, 1);
  assert.equal(p2.events('hint_incoming')[0].from, 'Alice');
  assert.equal(p1.events('hint_incoming').length, 0, 'requester gets no popup');
  const inc = p2.state().incoming;
  assert.equal(inc.type, 'synonym');
  assert.equal(p1.state().outgoing[0].status, 'pending');
  await p1.send({ t: 'hint_request', type: 'synonym' });
  assert.equal(p1.errors().at(-1).code, 'duplicate_request');
  // the popup is displayed -> ack -> requester is told it was received
  await p2.send({ t: 'hint_ack', requestId: inc.id });
  assert.equal(p1.events('hint_received').length, 1);
  assert.equal(p1.state().outgoing[0].status, 'accepted');
  // requester cannot answer their own request
  await p1.send({ t: 'hint_respond', requestId: inc.id, action: 'submit', synonym: 'glad' });
  assert.equal(p1.errors().at(-1).code, 'not_allowed');
  // leaking the word is refused
  await p2.send({ t: 'hint_respond', requestId: inc.id, action: 'submit', synonym: 'Happy' });
  assert.equal(p2.errors().at(-1).code, 'invalid_hint');
  await p2.send({ t: 'hint_respond', requestId: inc.id, action: 'submit', synonym: 'joyful' });
  assert.equal(p1.events('hint_delivered')[0].hint, 'joyful');
  assert.equal(p1.state().hintsLeft[0].synonym, 1);
  assert.equal(p1.state().outgoing.length, 0);
  assert.equal(p2.state().incoming, null);
  assert.deepEqual(p2.state().hintHistory.map((h: any) => [h.type, h.status, h.payload]), [['synonym', 'completed', 'joyful']]);
  // second hint, then the limit
  await p1.send({ t: 'hint_request', type: 'synonym' });
  await p2.send({ t: 'hint_respond', requestId: p2.state().incoming.id, action: 'submit', synonym: 'cheerful' });
  await p1.send({ t: 'hint_request', type: 'synonym' });
  assert.equal(p1.errors().at(-1).code, 'no_hints_left');
  assert.ok(!raw(p1).includes('HAPPY'));
  // finish quickly and check D1 hint records
  const first = p1.state().turn === 0 ? p1 : p2;
  await win(p1, p2, WORDS.HAPPY, first);
  const rows = await all(env, "SELECT h.*, a.nickname AS req, b.nickname AS resp FROM hint_requests h JOIN players a ON a.id = h.requester_id JOIN players b ON b.id = h.responder_id ORDER BY requested_at") as any[];
  assert.deepEqual(rows.map((r) => [r.req, r.resp, r.hint_type, r.payload, r.status]), [['Alice', 'Bob', 'synonym', 'joyful', 'completed'], ['Alice', 'Bob', 'synonym', 'cheerful', 'completed']]);
  void code;
});

test('letter hint: owner sees only hidden distinct letters, picks one, all occurrences are revealed to the requester; no auto-pick', async () => {
  const env = createEnv();
  const { p1, p2 } = await startRoom(env);
  await beginMatch(env, p1, p2, 'BANANA', 'HAPPY');
  // p2 guesses on BANANA. Reveal A first through a real guess so only B,N remain hidden.
  const first = p1.state().turn === 0 ? p1 : p2;
  const second = first === p1 ? p2 : p1;
  if (first === p1) { await p1.send({ t: 'guess', letter: 'Z' }); await p2.send({ t: 'guess', letter: 'A' }); }
  else { await p2.send({ t: 'guess', letter: 'A' }); await p1.send({ t: 'guess', letter: 'Z' }); }
  void second;
  p1.clear(); p2.clear();
  await p2.send({ t: 'hint_request', type: 'letter' }); // p2 needs a letter of BANANA, p1 owns it
  const inc = p1.state().incoming;
  assert.equal(inc.type, 'letter');
  assert.deepEqual(inc.availableLetters, ['B', 'N']);
  assert.equal(p2.state().incoming, null);
  assert.ok(!raw(p2).includes('availableLetters'));
  assert.equal(p2.state().target.pattern.filter(Boolean).length, 3, 'A already visible');
  await p1.send({ t: 'hint_respond', requestId: inc.id, action: 'submit', letter: 'A' });
  assert.equal(p1.errors().at(-1).code, 'invalid_hint');
  await p1.send({ t: 'hint_respond', requestId: inc.id, action: 'submit', letter: 'n' });
  const delivered = p2.events('hint_delivered')[0];
  assert.deepEqual([delivered.hint, delivered.count], ['N', 2]);
  assert.deepEqual(p2.state().target.pattern, [null, 'A', 'N', 'A', 'N', 'A']);
  assert.equal(p2.state().stats[p2.seat].attempts, 1, 'hint is not an attempt');
  await p2.send({ t: 'hint_request', type: 'letter' });
  assert.equal(p2.errors().at(-1).code, 'no_hints_left');
});

test('declined and expired hint requests do not consume hints; requester is notified', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env);
  await beginMatch(env, p1, p2);
  await p1.send({ t: 'hint_request', type: 'synonym' });
  await p2.send({ t: 'hint_respond', requestId: p2.state().incoming.id, action: 'decline' });
  assert.equal(p1.events('hint_declined').length, 1);
  assert.equal(p1.state().hintsLeft[0].synonym, 2);
  // expiry via the Durable Object alarm
  await p1.send({ t: 'hint_request', type: 'synonym' });
  const id = p2.state().incoming.id;
  assert.ok(env.alarms.get(code)! > Date.now(), 'an alarm is armed for the pending request');
  t.mock.timers.tick(61_000);
  await env.rooms.get(code)!.alarm();
  await env.hub.settle();
  assert.equal(p1.events('hint_expired').length, 1);
  assert.equal(p2.state().incoming, null);
  await p2.send({ t: 'hint_respond', requestId: id, action: 'submit', synonym: 'glad' });
  assert.equal(p2.errors().at(-1).code, 'request_closed');
  assert.equal(p1.state().hintsLeft[0].synonym, 2, 'still 2 left');
  await p1.send({ t: 'hint_request', type: 'synonym' });
  assert.equal(p1.errors().length, 0, 'can request again');
  // cancel
  await p1.send({ t: 'hint_cancel', requestId: p1.state().outgoing[0].id });
  assert.equal(p2.events('hint_cancelled').length, 1);
  assert.deepEqual(p1.state().hintHistory.map((h: any) => h.status), ['declined', 'expired', 'cancelled']);
});

// ------------------------------------------------------------------ chat & music

test('live chat reaches both players instantly, is validated, rate-limited and stored in D1', async () => {
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env);
  p1.clear();
  const chatsSeen = () => p2.msgs.filter((m) => m.t === 'chat').length;
  const before = chatsSeen();
  await p1.send({ t: 'chat', text: '  hello <b>there</b>  ' });
  assert.equal(p2.msgs.find((m) => m.t === 'chat').message.text, 'hello <b>there</b>'); // stored raw; client renders as text
  assert.equal(p2.msgs.find((m) => m.t === 'chat').message.nickname, 'Alice');
  assert.equal(p1.msgs.filter((m) => m.t === 'chat').length, 1);
  await p2.send({ t: 'chat', text: '   ' });
  assert.equal(p2.errors().at(-1).code, 'invalid_message');
  await p2.send({ t: 'chat', text: 'x'.repeat(301) });
  assert.equal(p2.errors().at(-1).code, 'invalid_message');
  for (let i = 0; i < 8; i++) await p1.send({ t: 'chat', text: `spam ${i}` });
  assert.ok(p1.errors().some((e) => e.code === 'rate_limited'));
  const stored = await all(env, 'SELECT nickname, message FROM chat_messages WHERE room_code = ?1 ORDER BY id', code) as any[];
  assert.equal(stored[0].message, 'hello <b>there</b>');
  assert.equal(stored.length, 1 + 4, 'first message + 4 more before the 5-per-10s limit kicked in');
  assert.equal(chatsSeen() - before, 5, 'player 2 received exactly the 5 accepted messages');
  const late = await connect(env, code, p2.token, 'p2-again');
  assert.equal(late.state().chat.length, 5, 'chat history is restored on (re)connect');
});

test('shared music: every control propagates to both players with a consistent server position', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const env = createEnv();
  const { p1, p2 } = await startRoom(env);
  assert.equal(p1.state().music.trackId, null);
  await p1.send({ t: 'music', action: 'select', trackId: 'trk_night_pulse' });
  for (const p of [p1, p2]) {
    assert.deepEqual([p.state().music.trackId, p.state().music.playing, p.state().music.track.title, p.state().music.track.category], ['trk_night_pulse', true, 'Night Pulse', 'Instrumental']);
  }
  t.mock.timers.tick(4000);
  await p2.send({ t: 'music', action: 'pause' });
  assert.equal(p1.state().music.playing, false);
  assert.equal(p1.state().music.positionMs, 4000);
  await p1.send({ t: 'music', action: 'play' });
  assert.equal(p2.state().music.playing, true);
  await p2.send({ t: 'music', action: 'next' });
  assert.equal(p1.state().music.trackId, 'trk_sunrise_keys');
  await p1.send({ t: 'music', action: 'prev' });
  assert.equal(p2.state().music.trackId, 'trk_night_pulse');
  // both clients report the track ended: only one advance
  await p1.send({ t: 'music', action: 'ended', trackId: 'trk_night_pulse' });
  await p2.send({ t: 'music', action: 'ended', trackId: 'trk_night_pulse' });
  assert.equal(p2.state().music.trackId, 'trk_sunrise_keys');
  await p1.send({ t: 'music', action: 'select', trackId: 'trk_nope' });
  assert.equal(p1.errors().at(-1).code, 'invalid_track');
  await p1.send({ t: 'music', action: 'explode' });
  assert.equal(p1.errors().at(-1).code, 'invalid_command');
  // time sync helper for clients
  await p1.send({ t: 'ping', ts: 123 });
  assert.equal(p1.msgs.at(-1).t, 'pong');
});

// ------------------------------------------------------------------ reconnection, disconnect, hibernation

test('disconnect shows offline to the opponent; reconnect restores everything (even after the room was evicted from memory)', async () => {
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env);
  await beginMatch(env, p1, p2, 'BANANA', 'HAPPY');
  const first = p1.state().turn === 0 ? p1 : p2;
  const second = first === p1 ? p2 : p1;
  await first.send({ t: 'guess', letter: first === p1 ? 'H' : 'B' });
  await second.send({ t: 'hint_request', type: 'synonym' });
  await first.send({ t: 'chat', text: 'still here' });
  await first.send({ t: 'music', action: 'select', trackId: 'trk_ambient_drift' });
  const before = second.state();
  const myWord = second.state().myWord;
  // drop the first player's socket
  first.ws.close(1006, 'network');
  await env.hub.settle();
  assert.equal(second.state().players[first.seat].connected, false);
  // simulate the Durable Object being evicted and restarted from storage
  env.rooms.delete(code);
  const again = await connect(env, code, first.token, 'again');
  const s = again.state();
  assert.equal(s.phase, 'playing');
  assert.equal(s.seat, first.seat);
  assert.equal(s.myWord, first === p1 ? 'BANANA' : 'HAPPY');
  assert.equal(s.target.pattern[0], first === p1 ? 'H' : 'B', 'letter revealed before the restart is still revealed');
  assert.equal(s.mine.pattern.filter(Boolean).length, 0, "opponent has not guessed on the reconnected player's word yet");
  assert.equal(before.turn, second.seat, 'turn had already passed to the opponent');
  assert.equal(s.stats[first.seat].attempts, 1);
  assert.equal(s.turn, second.seat);
  assert.equal(s.chat.at(-1).text, 'still here');
  assert.equal(s.music.trackId, 'trk_ambient_drift');
  assert.equal(s.incoming?.type, 'synonym', 'pending hint request survives the reconnect');
  assert.equal(second.state().players[first.seat].connected, true);
  assert.equal(second.state().myWord, myWord);
  assert.equal(((await one(env, 'SELECT COUNT(*) AS n FROM players')) as any).n, 2, 'no duplicate identities');
});

test('idle rooms are closed by the alarm; unfinished match is recorded as abandoned and never reaches the leaderboard', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env);
  await beginMatch(env, p1, p2);
  t.mock.timers.tick(2 * 60 * 60 * 1000 + 1000);
  await env.rooms.get(code)!.alarm();
  await env.hub.settle();
  assert.equal(p1.events('room_closed').length, 1);
  assert.equal(p1.ws.closed?.code, 4410);
  assert.equal(((await one(env, 'SELECT status FROM game_matches WHERE room_code = ?1', code)) as any).status, 'abandoned');
  assert.equal(((await one(env, 'SELECT status FROM rooms WHERE code = ?1', code)) as any).status, 'closed');
  assert.deepEqual((await api(env, 'GET', '/api/leaderboard')).data.rows, []);
  const gone = await api(env, 'POST', '/api/rooms/join', { code, nickname: 'Late', avatar: 'owl' });
  assert.equal(gone.status, 404);
  // storage purged shortly afterwards
  t.mock.timers.tick(11 * 60 * 1000);
  await env.rooms.get(code)!.alarm();
  assert.equal(env.storages.get(code)!.size, 0);
});

// ------------------------------------------------------------------ leaderboard, rematch, feedback

test('leaderboard ranks by fewest attempts in wins, then wins, then speed; losses/abandoned handled; rematch works', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const env = createEnv();
  // Match 1: Alice (BANANA) vs Bob (HAPPY); Alice wins by revealing HAPPY (4 distinct letters)
  const { code, p1, p2 } = await startRoom(env);
  let { first } = { first: (await beginMatch(env, p1, p2, 'BANANA', 'HAPPY')).firstP };
  t.mock.timers.tick(30_000);
  await win(p1, p2, WORDS.HAPPY, first);
  assert.equal(p1.state().phase, 'finished');
  // Rematch needs BOTH players
  await p1.send({ t: 'play_again' });
  assert.equal(p2.state().phase, 'finished');
  assert.equal(p2.state().players[0].playAgain, true);
  await p2.send({ t: 'play_again' });
  assert.equal(p1.state().phase, 'words');
  assert.equal(p1.state().stats[0].attempts, 0);
  assert.equal(p1.events('rematch').length, 1);
  await p1.send({ t: 'word', word: 'BANANA' });
  await p2.send({ t: 'word', word: 'HAPPY' });
  first = p1.state().turn === 0 ? p1 : p2;
  t.mock.timers.tick(10_000);
  await win(p2, p1, WORDS.BANANA, first); // Bob wins in 3 attempts
  const rows = (await api(env, 'GET', '/api/leaderboard')).data.rows;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].nickname, 'Bob', 'best winning attempts = 3 beats Alice\'s 4');
  assert.deepEqual([rows[0].played, rows[0].wins, rows[0].losses, rows[0].best_attempts, rows[0].win_pct], [2, 1, 1, 3, 50]);
  assert.deepEqual([rows[1].nickname, rows[1].best_attempts, rows[1].avg_attempts], ['Alice', 4, 4]);
  assert.equal(((await all(env, "SELECT 1 FROM game_matches WHERE room_code = ?1 AND status = 'completed'", code)).length), 2);
});

test('leaderboard tie-breaks: more wins, then faster win; players without a win sort last; can be disabled', async () => {
  const env = createEnv();
  const now = Date.now();
  const ins = (sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).run();
  for (const [id, n] of [['a', 'Ann'], ['b', 'Ben'], ['c', 'Cy'], ['d', 'Di']]) await ins('INSERT INTO players VALUES (?1, ?2, ?3, ?4, ?5, ?5)', id, `h${id}`, n, 'fox', now);
  let mid = 0;
  const match = async (win: string, lose: string, wAtt: number, lAtt: number, dur: number) => {
    const id = `m${++mid}`;
    await ins("INSERT INTO game_matches (id, room_code, player1_id, player2_id, player1_nickname, player2_nickname, status, winner_id, loser_id, duration_seconds, created_at) VALUES (?1, 'R', ?2, ?3, 'x', 'y', 'completed', ?2, ?3, ?4, ?5)", id, win, lose, dur, now);
    await ins('INSERT INTO match_statistics (match_id, player_id, seat, attempts, won) VALUES (?1, ?2, 0, ?3, 1)', id, win, wAtt);
    await ins('INSERT INTO match_statistics (match_id, player_id, seat, attempts, won) VALUES (?1, ?2, 1, ?3, 0)', id, lose, lAtt);
  };
  await match('a', 'd', 5, 9, 60);   // Ann best 5, 1 win
  await match('b', 'd', 5, 9, 40);   // Ben best 5, 1 win, faster
  await match('b', 'd', 7, 9, 90);   // Ben second win (more wins)
  await match('c', 'd', 5, 9, 20);   // Cy best 5, 1 win, fastest
  const rows = (await api(env, 'GET', '/api/leaderboard')).data.rows;
  assert.deepEqual(rows.map((r: any) => r.nickname), ['Ben', 'Cy', 'Ann', 'Di'], 'same best (5): more wins first (Ben), then faster time (Cy before Ann); Di never won');
  assert.equal(rows[3].best_attempts, null);
  await env.DB.prepare("INSERT INTO game_settings VALUES ('leaderboard_enabled', 'false', 0)").run();
  assert.deepEqual((await api(env, 'GET', '/api/leaderboard')).data, { ok: true, enabled: false, rows: [] });
});

test('feedback: validated, saved in D1, rate limited', async () => {
  const env = createEnv();
  const bad = await api(env, 'POST', '/api/feedback', { type: 'rant', message: 'hello there' });
  assert.equal(bad.status, 400);
  assert.equal((await api(env, 'POST', '/api/feedback', { type: 'bug', message: 'hi' })).status, 400);
  assert.equal((await api(env, 'POST', '/api/feedback', { type: 'bug', message: 'x'.repeat(2001) })).status, 400);
  const ok = await api(env, 'POST', '/api/feedback', { type: 'feature', message: 'Add a timer please', nickname: 'Alice' });
  assert.deepEqual(ok.data, { ok: true });
  const row = (await one(env, 'SELECT * FROM feedback')) as any;
  assert.deepEqual([row.type, row.message, row.nickname, row.status], ['feature', 'Add a timer please', 'Alice', 'new']);
  for (let i = 0; i < 3; i++) await api(env, 'POST', '/api/feedback', { type: 'general', message: `msg ${i}` });
  assert.equal((await api(env, 'POST', '/api/feedback', { type: 'general', message: 'one too many' })).status, 429);
});

// ------------------------------------------------------------------ admin settings influence the game

test('settings: word length applies to new rooms, in-progress rooms keep their rules; maintenance, max rooms and chat toggle work', async () => {
  const env = createEnv();
  const login = await adminLogin(env);
  const { p1, p2 } = await startRoom(env);
  const put = await api(env, 'PUT', '/api/admin/settings', { minWordLength: 5, maxWordLength: 6, chatEnabled: false, synonymHints: 1 }, login);
  assert.equal(put.status, 200, JSON.stringify(put.data));
  // existing room unaffected
  await beginMatch(env, p1, p2, 'CAT', 'DOG');
  assert.equal(p1.state().phase, 'playing');
  await p1.send({ t: 'chat', text: 'chat still works here' });
  assert.equal(p2.msgs.filter((m) => m.t === 'chat').length, 1);
  // new room uses the new rules
  const room2 = await startRoom(env, 'Cara', 'Dan');
  await room2.p1.send({ t: 'ready', ready: true });
  await room2.p2.send({ t: 'ready', ready: true });
  await room2.p1.send({ t: 'word', word: 'cat' });
  assert.equal(room2.p1.errors().at(-1).code, 'invalid_word');
  await room2.p1.send({ t: 'word', word: 'planet' });
  assert.equal(room2.p1.state().myWord, 'PLANET');
  await room2.p1.send({ t: 'chat', text: 'hello' });
  assert.equal(room2.p1.errors().at(-1).code, 'chat_disabled');
  assert.equal(room2.p1.state().settings.synonymHints, 1);
  // maintenance mode: no new rooms, existing players may reconnect
  await api(env, 'PUT', '/api/admin/settings', { maintenanceMode: true }, login);
  assert.equal((await api(env, 'POST', '/api/rooms', { nickname: 'Eve', avatar: 'owl' })).data.code, 'maintenance');
  const rejoin = await api(env, 'POST', '/api/rooms/join', { code: room2.code, nickname: 'Dan', avatar: 'cat', token: room2.p2.token });
  assert.ok(rejoin.data.ok);
  const newbie = await api(env, 'POST', '/api/rooms/join', { code: room2.code, nickname: 'Zed', avatar: 'cat' });
  assert.ok(!newbie.data.ok);
  await api(env, 'PUT', '/api/admin/settings', { maintenanceMode: false, maxActiveRooms: 2 }, login);
  assert.equal((await api(env, 'POST', '/api/rooms', { nickname: 'Eve', avatar: 'owl' })).data.code, 'rooms_full');
  const cfg = (await api(env, 'GET', '/api/config')).data;
  assert.equal(cfg.settings.chatEnabled, false);
  assert.ok(!('maxActiveRooms' in cfg.settings) && !('blockedNicknameWords' in cfg.settings));
});

test('blocked nickname words from settings are enforced', async () => {
  const env = createEnv();
  const login = await adminLogin(env);
  await api(env, 'PUT', '/api/admin/settings', { blockedNicknameWords: 'admin, mod' }, login);
  assert.equal((await api(env, 'POST', '/api/rooms', { nickname: 'SuperAdmin', avatar: 'fox' })).data.code, 'invalid_nickname');
  assert.equal((await api(env, 'POST', '/api/rooms', { nickname: 'Normal', avatar: 'fox' })).status, 200);
});

// ------------------------------------------------------------------ admin

async function adminLogin(env: TestEnv, username = 'admin', password = 'correct horse battery') {
  const r = await api(env, 'POST', '/api/admin/login', { username, password });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  return { Cookie: cookie, 'X-WordDuel-Admin': '1' };
}

test('admin: login required for every endpoint; wrong password rejected; lockout after repeated failures', async () => {
  const env = createEnv();
  const endpoints: [string, string][] = [
    ['GET', '/me'], ['GET', '/overview'], ['GET', '/matches'], ['GET', '/players'], ['GET', '/feedback'], ['GET', '/settings'],
    ['PUT', '/settings'], ['GET', '/music'], ['POST', '/music'], ['GET', '/rooms'], ['POST', '/rooms/ABC234/close'], ['GET', '/logs'], ['GET', '/hints'],
    ['DELETE', '/feedback/1'], ['PATCH', '/feedback/1'],
  ];
  for (const [m, p] of endpoints) {
    const r = await api(env, m, `/api/admin${p}`, m === 'GET' ? undefined : {}, { 'X-WordDuel-Admin': '1' });
    assert.equal(r.status, 401, `${m} ${p} must require login`);
  }
  // forged / tampered cookies
  for (const cookie of ['wd_admin=abc.def', 'wd_admin=', 'wd_admin=' + Buffer.from('{"uid":1,"u":"admin","exp":9999999999999}').toString('base64url') + '.AAAA']) {
    assert.equal((await api(env, 'GET', '/api/admin/me', undefined, { Cookie: cookie })).status, 401);
  }
  const bad = await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'wrong' });
  assert.equal(bad.status, 401);
  assert.equal((await api(env, 'POST', '/api/admin/login', { username: 'nobody', password: 'wrong' })).status, 401);
  for (let i = 0; i < 3; i++) await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'wrong' });
  const locked = await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'correct horse battery' });
  assert.equal(locked.status, 429, 'even the right password is refused while locked');
});

test('admin: password is stored hashed (PBKDF2), session cookie is HttpOnly + SameSite=Strict, logout clears it, CSRF header required', async () => {
  const env = createEnv();
  const r = await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'correct horse battery' });
  const cookie = r.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Path=\/api\/admin/);
  const row = (await one(env, 'SELECT * FROM admin_users')) as any;
  assert.match(row.password_hash, /^pbkdf2\$100000\$/);
  assert.ok(!row.password_hash.includes('correct horse'));
  const hdr = { Cookie: cookie.split(';')[0] };
  assert.equal((await api(env, 'GET', '/api/admin/me', undefined, hdr)).data.username, 'admin');
  assert.equal((await api(env, 'PUT', '/api/admin/settings', { chatEnabled: false }, hdr)).status, 403, 'mutations need X-WordDuel-Admin');
  assert.equal((await api(env, 'PUT', '/api/admin/settings', { chatEnabled: false }, { ...hdr, 'X-WordDuel-Admin': '1', Origin: 'https://evil.example' })).status, 403);
  const out = await api(env, 'POST', '/api/admin/logout', {}, { ...hdr, 'X-WordDuel-Admin': '1' });
  assert.match(out.headers.get('set-cookie')!, /Max-Age=0/);
});

test('admin is disabled (503) when SESSION_SECRET is missing or weak', async () => {
  for (const SESSION_SECRET of [undefined, 'short']) {
    const env = createEnv({ SESSION_SECRET: SESSION_SECRET as any });
    assert.equal((await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'correct horse battery' })).status, 503);
  }
});

test('admin: dashboard, matches (search/filter/detail), players, hints, feedback moderation, settings, logs', async () => {
  const env = createEnv();
  const h = await adminLogin(env);
  const { code, p1, p2 } = await startRoom(env, 'Alice', 'Bob');
  const { firstP } = await beginMatch(env, p1, p2, 'BANANA', 'HAPPY');
  await p1.send({ t: 'chat', text: 'good luck' });
  await p1.send({ t: 'hint_request', type: 'synonym' });
  await p2.send({ t: 'hint_respond', requestId: p2.state().incoming.id, action: 'submit', synonym: 'glad' });
  await win(p1, p2, WORDS.HAPPY, firstP);
  await api(env, 'POST', '/api/feedback', { type: 'bug', message: 'It glitched once', nickname: 'Bob' });
  await api(env, 'POST', '/api/feedback', { type: 'general', message: 'Love this game' });

  const ov = (await api(env, 'GET', '/api/admin/overview', undefined, h)).data;
  assert.deepEqual([ov.totalMatches, ov.completedMatches, ov.totalPlayers, ov.feedbackTotal, ov.feedbackNew, ov.activeRooms], [1, 1, 2, 2, 2, 0]);

  const list = (await api(env, 'GET', '/api/admin/matches?status=completed&q=alic', undefined, h)).data;
  assert.equal(list.total, 1);
  const row = list.rows[0];
  assert.deepEqual([row.room_code, row.player1_nickname, row.player2_nickname, row.winner, row.loser, row.hints_used], [code, 'Alice', 'Bob', 'Alice', 'Bob', 1]);
  assert.equal((await api(env, 'GET', '/api/admin/matches?status=abandoned', undefined, h)).data.total, 0);
  assert.equal((await api(env, 'GET', '/api/admin/matches?q=%25', undefined, h)).data.total, 0, 'LIKE wildcards are escaped');
  const detail = (await api(env, 'GET', `/api/admin/matches/${row.id}`, undefined, h)).data;
  assert.equal(detail.stats.length, 2);
  assert.equal(detail.hints[0].payload, 'glad');
  assert.equal(detail.chat[0].message, 'good luck');
  assert.ok(detail.guesses.length >= 4);
  assert.equal((await api(env, 'GET', '/api/admin/matches/00000000-0000-0000-0000-000000000000', undefined, h)).status, 404);

  const players = (await api(env, 'GET', '/api/admin/players', undefined, h)).data.rows;
  const alice = players.find((p: any) => p.nickname === 'Alice');
  assert.deepEqual([alice.played, alice.wins, alice.losses, alice.best_attempts], [1, 1, 0, 4]);
  assert.ok(alice.guest_ref && alice.last_seen);
  assert.equal((await api(env, 'GET', '/api/admin/players?q=bo', undefined, h)).data.rows.length, 1);
  assert.equal((await api(env, 'GET', '/api/admin/hints', undefined, h)).data.rows[0].requester, 'Alice');

  const fb = (await api(env, 'GET', '/api/admin/feedback?type=bug', undefined, h)).data.rows;
  assert.equal(fb.length, 1);
  assert.equal((await api(env, 'GET', '/api/admin/feedback?q=love', undefined, h)).data.rows.length, 1);
  assert.equal((await api(env, 'PATCH', `/api/admin/feedback/${fb[0].id}`, { status: 'reviewed' }, h)).status, 200);
  assert.equal((await api(env, 'PATCH', `/api/admin/feedback/${fb[0].id}`, { status: 'resolved' }, h)).status, 200);
  assert.equal((await api(env, 'PATCH', `/api/admin/feedback/${fb[0].id}`, { status: 'bogus' }, h)).status, 400);
  assert.equal((await api(env, 'GET', '/api/admin/feedback?status=resolved', undefined, h)).data.rows.length, 1);
  assert.equal((await api(env, 'DELETE', `/api/admin/feedback/${fb[0].id}`, undefined, h)).status, 200);
  assert.equal((await api(env, 'DELETE', `/api/admin/feedback/${fb[0].id}`, undefined, h)).status, 404);

  const bad = await api(env, 'PUT', '/api/admin/settings', { minWordLength: 99, nope: 1 }, h);
  assert.equal(bad.status, 400);
  assert.equal(bad.data.errors.length, 2);
  await api(env, 'PUT', '/api/admin/settings', { hintTimeoutSeconds: 45 }, h);
  assert.equal((await api(env, 'GET', '/api/admin/settings', undefined, h)).data.settings.hintTimeoutSeconds, 45);

  const logs = (await api(env, 'GET', '/api/admin/logs', undefined, h)).data.rows.map((l: any) => l.action);
  assert.ok(logs.includes('login.success') && logs.includes('settings.update') && logs.includes('feedback.status') && logs.includes('feedback.delete'));
});

test('admin: music management (add needs a license, edit, disable hides from players, remove, categories)', async () => {
  const env = createEnv();
  const h = await adminLogin(env);
  const pub = async () => (await api(env, 'GET', '/api/music')).data.tracks.map((t: any) => t.id);
  assert.deepEqual(await pub(), ['trk_ambient_drift', 'trk_night_pulse', 'trk_sunrise_keys']);
  const noLicense = await api(env, 'POST', '/api/admin/music', { title: 'Song', url: '/music/s.mp3', categoryId: 'indian' }, h);
  assert.equal(noLicense.data.code, 'license_required');
  assert.equal((await api(env, 'POST', '/api/admin/music', { title: 'Song', url: 'javascript:alert(1)', categoryId: 'indian', license: 'CC0' }, h)).data.code, 'invalid_url');
  assert.equal((await api(env, 'POST', '/api/admin/music', { title: 'Song', url: '/music/s.mp3', categoryId: 'nope', license: 'CC0' }, h)).data.code, 'invalid_category');
  const add = await api(env, 'POST', '/api/admin/music', { title: 'Folk Tune', url: 'https://example.org/folk.mp3', categoryId: 'pakistani', license: 'CC0 public domain' }, h);
  assert.equal(add.status, 200);
  const id = add.data.id;
  assert.ok((await pub()).includes(id));
  assert.equal((await api(env, 'PATCH', `/api/admin/music/${id}`, { title: 'Folk Tune (Remastered)', categoryId: 'indian' }, h)).status, 200);
  assert.equal((await api(env, 'PATCH', `/api/admin/music/${id}`, { enabled: false }, h)).status, 200);
  assert.ok(!(await pub()).includes(id), 'disabled tracks are hidden');
  const { p1 } = await startRoom(env);
  await p1.send({ t: 'music', action: 'select', trackId: id });
  assert.equal(p1.errors().at(-1).code, 'invalid_track', 'disabled tracks cannot be played');
  const cat = await api(env, 'POST', '/api/admin/music/categories', { name: 'Qawwali' }, h);
  assert.equal(cat.status, 200);
  assert.equal((await api(env, 'POST', '/api/admin/music/categories', { name: 'Qawwali' }, h)).status, 409);
  assert.equal((await api(env, 'PATCH', '/api/admin/music/categories/qawwali', { name: 'Qawwali & Sufi' }, h)).status, 200);
  assert.equal((await api(env, 'DELETE', '/api/admin/music/categories/instrumental', undefined, h)).status, 409, 'category in use');
  assert.equal((await api(env, 'DELETE', '/api/admin/music/categories/qawwali', undefined, h)).status, 200);
  assert.equal((await api(env, 'DELETE', `/api/admin/music/${id}`, undefined, h)).status, 200);
  const music = (await api(env, 'GET', '/api/admin/music', undefined, h)).data;
  assert.ok(music.tracks.every((t: any) => t.id !== id));
  // music disabled globally
  await api(env, 'PUT', '/api/admin/settings', { musicEnabled: false }, h);
  assert.deepEqual((await api(env, 'GET', '/api/music')).data, { ok: true, enabled: false, tracks: [] });
});

test('admin rooms: list, inspect (never exposes secret words) and close abusive rooms', async () => {
  const env = createEnv();
  const h = await adminLogin(env);
  const { code, p1, p2 } = await startRoom(env);
  await beginMatch(env, p1, p2, 'BANANA', 'HAPPY');
  const list = (await api(env, 'GET', '/api/admin/rooms', undefined, h)).data.rooms;
  assert.deepEqual([list[0].code, list[0].status, list[0].p1, list[0].p2], [code, 'playing', 'Alice', 'Bob']);
  const insp = await api(env, 'GET', `/api/admin/rooms/${code}`, undefined, h);
  assert.equal(insp.data.phase, 'playing');
  assert.equal(insp.data.players[0].connected, true);
  assert.ok(!JSON.stringify(insp.data).includes('BANANA') && !JSON.stringify(insp.data).includes('HAPPY'));
  const closed = await api(env, 'POST', `/api/admin/rooms/${code}/close`, {}, h);
  assert.equal(closed.status, 200);
  assert.equal(p1.events('room_closed').length, 1);
  assert.equal(p2.state().phase, 'closed');
  assert.equal(((await one(env, 'SELECT status FROM game_matches WHERE room_code = ?1', code)) as any).status, 'abandoned');
  assert.equal((await api(env, 'GET', '/api/admin/rooms', undefined, h)).data.rooms.length, 0);
  const logs = (await api(env, 'GET', '/api/admin/logs', undefined, h)).data.rows;
  assert.equal(logs[0].action, 'room.close');
});

// ------------------------------------------------------------------ custom room codes
test('custom room code: creator can pick a code, it is normalised, joinable, unique, and validated', async () => {
  const env = createEnv();
  const mk = (customCode: unknown, token = 'tok-' + Math.random()) =>
    api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox', token, customCode });
  const a = await mk('  friends ');
  assert.equal(a.status, 200);
  assert.equal(a.data.code, 'FRIENDS');
  assert.match(a.data.inviteUrl, /room=FRIENDS$/);
  const j = await api(env, 'POST', '/api/rooms/join', { code: 'friends', nickname: 'Bob', avatar: 'cat', token: 'tok-bob' });
  assert.equal(j.status, 200);
  assert.equal(j.data.code, 'FRIENDS');
  const dup = await mk('FRIENDS');
  assert.equal(dup.status, 409);
  assert.equal(dup.data.code, 'code_taken');
  for (const bad of ['ab', 'abc', 'has space', 'bad-code', 'way-too-long-code', 'sym$bol']) {
    const r = await mk(bad);
    assert.equal(r.status, 400, `"${bad}" must be rejected`);
  }
  const rnd = await mk('');
  assert.equal(rnd.status, 200);
  assert.match(rnd.data.code, /^[A-Z0-9]{6}$/);
});

// ------------------------------------------------------------------ admin credentials follow the secrets
test('admin: ADMIN_USERNAME/ADMIN_PASSWORD secrets are the login, changing them works, short password is reported', async () => {
  const env = createEnv();
  assert.equal((await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'correct horse battery' })).status, 200);
  env.ADMIN_PASSWORD = 'a brand new passphrase';
  assert.equal((await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'correct horse battery' })).status, 401, 'old password no longer works');
  assert.equal((await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'a brand new passphrase' })).status, 200);
  env.ADMIN_USERNAME = 'burhan';
  assert.equal((await api(env, 'POST', '/api/admin/login', { username: 'burhan', password: 'a brand new passphrase' })).status, 200);
  const st = await api(env, 'GET', '/api/admin/status');
  assert.equal(st.data.configured, true);
  env.ADMIN_PASSWORD = 'short';
  const st2 = await api(env, 'GET', '/api/admin/status');
  assert.equal(st2.data.configured, false);
  assert.match(st2.data.problems.join(' '), /ADMIN_PASSWORD/);
});

test('admin login is forgiving: trailing newline in the secret, username case, and clear errors when the database is not ready', async () => {
  const env = createEnv();
  env.ADMIN_PASSWORD = 'pipe-created secret\n';
  assert.equal((await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'pipe-created secret' })).status, 200, 'trimmed password accepted');
  assert.equal((await api(env, 'POST', '/api/admin/login', { username: 'ADMIN', password: 'pipe-created secret' })).status, 200, 'username is case-insensitive');
  assert.equal((await api(env, 'POST', '/api/admin/login', { username: 'admin', password: 'pipe-created secre' })).status, 401);
  const broken = createEnv();
  broken.DB = { prepare() { throw new Error('no such table: admin_users'); }, batch() { throw new Error('no such table'); } } as any;
  const st = await api(broken, 'GET', '/api/admin/status');
  assert.equal(st.data.database, false);
  assert.match(st.data.problems.join(' '), /migrations apply/);
  const lg = await api(broken, 'POST', '/api/admin/login', { username: 'admin', password: 'correct horse battery' });
  assert.equal(lg.status, 500);
  assert.match(lg.data.message, /migrations apply/);
});

// ------------------------------------------------------------------ YouTube tracks
test('music: admin can add YouTube links in bulk (titles via oEmbed), duplicates/invalid links are reported, and rooms can play them', async () => {
  const env = createEnv();
  const login = await adminLogin(env);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const u = String(input?.url ?? input);
    if (u.includes('youtube.com/oembed')) {
      if (u.includes('BLOCKED0001')) return new Response('nope', { status: 401 });
      return new Response(JSON.stringify({ title: 'Test Song ' + (u.match(/v%3D([\w-]{11})/)?.[1] ?? '') }), { status: 200 });
    }
    return realFetch(input);
  }) as any;
  try {
    const cats = await api(env, 'GET', '/api/admin/music', undefined, login);
    const categoryId = cats.data.categories[0].id;
    const links = [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/abcdefghijk?t=10',
      'https://m.youtube.com/shorts/ZZZZZZZZZZZ',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://example.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/playlist?list=PLabc',
      'https://www.youtube.com/watch?v=BLOCKED0001',
    ].join('\n');
    const r = await api(env, 'POST', '/api/admin/music/youtube', { links, categoryId }, login);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.added, 3);
    assert.equal(r.data.results.filter((x: any) => !x.ok).length, 4);
    assert.ok(r.data.results.some((x: any) => /cannot be embedded/.test(x.reason ?? '')), 'blocked video is reported as not embeddable');
    const again = await api(env, 'POST', '/api/admin/music/youtube', { links: 'https://youtu.be/dQw4w9WgXcQ', categoryId }, login);
    assert.equal(again.data.added, 0);
    assert.match(again.data.results[0].reason, /Already/);
    const pub = await api(env, 'GET', '/api/music');
    const yt = pub.data.tracks.filter((t: any) => t.url.startsWith('https://www.youtube.com/watch?v='));
    assert.equal(yt.length, 3);
    assert.ok(yt.some((t: any) => t.title.startsWith('Test Song dQw4w9WgXcQ')));
    // single add form accepts a YouTube link without title/licence
    const one = await api(env, 'POST', '/api/admin/music', { url: 'https://www.youtube.com/embed/AAAAAAAAAAA', categoryId, title: '', license: '' }, login);
    assert.equal(one.status, 200, JSON.stringify(one.data));
    // too many links
    const many = await api(env, 'POST', '/api/admin/music/youtube', { links: Array.from({ length: 16 }, (_, i) => `https://youtu.be/${String(i).padStart(11, 'x')}`).join('\n'), categoryId }, login);
    assert.equal(many.status, 400);
    // a room can select a YouTube track and both players get its url
    const { p1, p2 } = await startRoom(env);
    const t = (await api(env, 'GET', '/api/music')).data.tracks.find((x: any) => x.url.includes('dQw4w9WgXcQ'));
    await p1.send({ t: 'music', action: 'select', trackId: t.id });
    assert.equal(p2.state().music.track.url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  } finally { globalThis.fetch = realFetch; }
});

test('music: YouTube check disables blocked videos; embeddable-only search works only when configured and maps results', async () => {
  const env = createEnv();
  const login = await adminLogin(env);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const u = String(input?.url ?? input);
    if (u.includes('youtube.com/oembed')) return u.includes('BLOCKED0001') ? new Response('', { status: 401 }) : new Response(JSON.stringify({ title: 'Fine' }), { status: 200 });
    if (u.startsWith('https://www.googleapis.com/youtube/v3/videos')) {
      assert.match(u, /key=KEY123/);
      return new Response(JSON.stringify({ items: [
        { id: 'dQw4w9WgXcQ', status: { embeddable: true, privacyStatus: 'public' }, contentDetails: {} },
        { id: 'NOEMBED0001', status: { embeddable: false, privacyStatus: 'public' }, contentDetails: {} },
        { id: 'REGIONLOCK1', status: { embeddable: true, privacyStatus: 'public' }, contentDetails: { regionRestriction: { blocked: ['PK'] } } },
      ] }), { status: 200 });
    }
    if (u.startsWith('https://www.googleapis.com/youtube/v3/search')) {
      assert.match(u, /videoEmbeddable=true/);
      assert.match(u, /videoSyndicated=true/);
      assert.match(u, /key=KEY123/);
      return new Response(JSON.stringify({ items: [
        { id: { videoId: 'dQw4w9WgXcQ' }, snippet: { title: 'Tum &amp; Hum &quot;Live&quot;', channelTitle: 'Chan', thumbnails: { default: { url: 'https://i.ytimg.com/vi/x/default.jpg' } } } },
        { id: { videoId: 'NOEMBED0001' }, snippet: { title: 'Not really embeddable' } },
        { id: { videoId: 'REGIONLOCK1' }, snippet: { title: 'Region locked' } },
        { id: { videoId: 'bad' }, snippet: { title: 'Invalid id dropped' } },
        { id: {}, snippet: { title: 'No id dropped' } },
      ] }), { status: 200 });
    }
    return realFetch(input);
  }) as any;
  try {
    const categoryId = (await api(env, 'GET', '/api/admin/music', undefined, login)).data.categories[0].id;
    // sneak a now-blocked video in directly (as if embedding was disabled after it was added)
    await env.DB.prepare("INSERT INTO music_tracks (id,title,category_id,url,license,enabled,sort_order,created_at) VALUES ('trk_blk','Blocked',?1,'https://www.youtube.com/watch?v=BLOCKED0001','x',1,1,1)").bind(categoryId).run();
    const chk = await api(env, 'POST', '/api/admin/music/youtube/check', {}, login);
    assert.equal(chk.status, 200);
    assert.equal(chk.data.disabled, 1);
    assert.ok(!(await api(env, 'GET', '/api/music')).data.tracks.some((t: any) => t.id === 'trk_blk'));
    const off = await api(env, 'GET', '/api/admin/music/youtube/search?q=tum', undefined, login);
    assert.equal(off.data.configured, false);
    env.YOUTUBE_API_KEY = 'KEY123';
    const short = await api(env, 'GET', '/api/admin/music/youtube/search?q=t', undefined, login);
    assert.equal(short.status, 400);
    const on = await api(env, 'GET', '/api/admin/music/youtube/search?q=tum%20hi%20ho', undefined, login);
    assert.equal(on.data.configured, true);
    assert.equal(on.data.results.length, 1, 'invalid ids, non-embeddable and region-restricted videos are dropped');
    assert.equal(on.data.results[0].title, 'Tum & Hum "Live"');
    assert.equal(on.data.results[0].added, false);
    const add = await api(env, 'POST', '/api/admin/music', { title: on.data.results[0].title, url: `https://www.youtube.com/watch?v=${on.data.results[0].videoId}`, categoryId, license: '' }, login);
    assert.equal(add.status, 200, JSON.stringify(add.data));
    const again = await api(env, 'GET', '/api/admin/music/youtube/search?q=tum%20hi%20ho', undefined, login);
    assert.equal(again.data.results[0].added, true, 'already-added songs are marked');
  } finally { globalThis.fetch = realFetch; }
});

test('shared music over the socket: either player can seek / skip and both receive the new position', async () => {
  const env = createEnv();
  const { p1, p2 } = await startRoom(env);
  const t = (await api(env, 'GET', '/api/music')).data.tracks[0];
  await p1.send({ t: 'music', action: 'select', trackId: t.id });
  await p2.send({ t: 'music', action: 'seek', toMs: 42_000 });
  for (const p of [p1, p2]) assert.ok(Math.abs(p.state().music.positionMs - 42_000) < 2000, 'both see about 0:42');
  await p1.send({ t: 'music', action: 'skip', deltaMs: -10_000 });
  for (const p of [p1, p2]) assert.ok(Math.abs(p.state().music.positionMs - 32_000) < 2000);
  p1.clear();
  await p1.send({ t: 'music', action: 'seek', toMs: 'abc' });
  assert.ok(p1.msgs.some((m: any) => m.t === 'error'), 'invalid seek is refused');
});

// ------------------------------------------------------------------ multi-game hub

test('rooms remember their game; unknown games are rejected; room info and D1 rows carry the game', async () => {
  const env = createEnv();
  assert.equal((await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox', game: 'poker' })).data.code, 'invalid_game');
  for (const game of ['tug', 'chain', 'draw', 'connect4', 'wordduel']) {
    const r = await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox', game });
    assert.equal(r.status, 200, game);
    assert.equal((await api(env, 'GET', `/api/rooms/${r.data.code}`)).data.game, game);
    assert.equal((await one(env, 'SELECT game FROM rooms WHERE code = ?1', r.data.code) as any).game, game);
    assert.equal((await one(env, 'SELECT game FROM game_matches WHERE room_code = ?1', r.data.code) as any).game, game);
  }
  assert.equal((await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox' })).status, 200, 'game is optional: defaults to WordDuel');
  const custom = await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox', game: 'draw', customCode: 'DRAWFUN' });
  assert.deepEqual((await api(env, 'GET', '/api/rooms/DRAWFUN')).data, { ok: true, exists: true, game: 'draw' }, 'custom 4-10 character codes can be looked up too');
});

test('connect four end to end: ready starts the match at once, moves are server-checked, the win is stored and ranked per game', async () => {
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env, 'Alice', 'Bob', 'connect4');
  await p1.send({ t: 'ready', ready: true });
  await p2.send({ t: 'ready', ready: true });
  assert.equal(p1.state().phase, 'playing');
  assert.equal(p1.state().game, 'connect4');
  assert.equal(p1.events('match_started').length, 1);
  assert.equal((await one(env, 'SELECT status FROM rooms WHERE code = ?1', code) as any).status, 'playing');
  const first = p1.state().turn as number;
  const [a, b] = first === 0 ? [p1, p2] : [p2, p1];
  await b.send({ t: 'mg', a: 'drop', col: 0 });
  assert.equal(b.errors().at(-1).code, 'not_your_turn');
  for (let i = 0; i < 3; i++) { await a.send({ t: 'mg', a: 'drop', col: 0 }); await b.send({ t: 'mg', a: 'drop', col: 1 }); }
  await a.send({ t: 'mg', a: 'drop', col: 0 });
  assert.equal(p1.state().phase, 'finished');
  assert.equal(p1.state().result.winner, a.seat);
  assert.match(p2.state().result.summary, /connected four/);
  assert.equal(p1.state().mini.win.length, 4);
  assert.equal((await one(env, 'SELECT status, winner_id FROM game_matches WHERE room_code = ?1', code) as any).winner_id, a.guestId);
  const c4 = (await api(env, 'GET', '/api/leaderboard?game=connect4')).data;
  assert.equal(c4.rows.length, 2);
  assert.equal(c4.rows[0].nickname, a.name);
  assert.equal(c4.rows[0].wins, 1);
  assert.equal((await api(env, 'GET', '/api/leaderboard')).data.rows.length, 0, 'mini games never leak into the WordDuel leaderboard');
  assert.equal((await api(env, 'GET', '/api/leaderboard?game=nope')).status, 400);
  // rematch
  await p1.send({ t: 'play_again' }); await p2.send({ t: 'play_again' });
  assert.equal(p1.state().phase, 'playing');
  assert.equal(p1.state().mini.moves, 0);
  assert.equal((await all(env, 'SELECT id FROM game_matches WHERE room_code = ?1', code)).length, 2);
});

test('WordDuel messages are refused in mini-game rooms and mini-game messages in WordDuel rooms', async () => {
  const env = createEnv();
  const { p1, p2 } = await startRoom(env, 'Alice', 'Bob', 'connect4');
  await p1.send({ t: 'ready', ready: true }); await p2.send({ t: 'ready', ready: true });
  for (const m of [{ t: 'guess', letter: 'A' }, { t: 'word', word: 'HELLO' }, { t: 'hint_request', type: 'synonym' }]) {
    await p1.send(m);
    assert.equal(p1.errors().at(-1).code, 'wrong_game', JSON.stringify(m));
  }
  const w = await startRoom(env);
  await beginMatch(env, w.p1, w.p2);
  await w.p1.send({ t: 'mg', a: 'drop', col: 1 });
  assert.equal(w.p1.errors().at(-1).code, 'wrong_game');
});

test('draw and guess over sockets: strokes reach only the guesser, the word never does, reconnecting restores the drawing', async () => {
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env, 'Alice', 'Bob', 'draw');
  await p1.send({ t: 'ready', ready: true }); await p2.send({ t: 'ready', ready: true });
  const drawer = p1.state().mini.drawer === 0 ? p1 : p2;
  const guesser = drawer === p1 ? p2 : p1;
  const word = drawer.state().mini.word as string;
  assert.ok(word);
  assert.equal(guesser.state().mini.word, null);
  drawer.clear(); guesser.clear();
  await drawer.send({ t: 'mg', a: 'stroke', id: 's1', c: 2, w: 1, pts: [100, 100, 200, 220] });
  assert.equal(guesser.msgs.filter((m) => m.t === 'mgd' && m.ev === 'stroke').length, 1);
  assert.equal(drawer.msgs.filter((m) => m.t === 'mgd').length, 0, 'the drawer does not get their own strokes echoed');
  await guesser.send({ t: 'mg', a: 'stroke', id: 'x', c: 0, w: 0, pts: [1, 1] });
  assert.equal(guesser.errors().at(-1).code, 'not_drawer');
  assert.ok(!JSON.stringify(guesser.msgs).toLowerCase().includes(`"${word.toLowerCase()}"`), 'the secret word was never sent to the guesser');
  await guesser.send({ t: 'mg', a: 'guess', text: 'nope nope' });
  assert.equal(drawer.state().mini.guesses.at(-1).text, 'nope nope');
  // a late joiner / reconnect gets the strokes in the snapshot
  const again = await connect(env, code, guesser.token, 'again');
  assert.deepEqual(again.state().mini.strokes[0].pts, [100, 100, 200, 220]);
  assert.equal(again.state().mini.word, null);
  await guesser.send({ t: 'mg', a: 'guess', text: word });
  assert.equal(guesser.state().mini.stage, 'reveal');
  assert.equal(guesser.state().mini.word, word);
  assert.ok(guesser.state().mini.scores[guesser.seat] >= 100);
});

test('tug of war over sockets: taps send light updates instead of full snapshots, and the round timer runs on the alarm', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env, 'Alice', 'Bob', 'tug');
  await p1.send({ t: 'ready', ready: true }); await p2.send({ t: 'ready', ready: true });
  assert.equal(p1.state().turn, -1);
  const startAt = p1.state().mini.startAt as number;
  assert.ok(env.alarms.get(code)! >= p1.state().mini.endAt, 'an alarm is armed for the end of the round');
  t.mock.timers.tick(startAt - Date.now() + 500);
  p1.clear(); p2.clear();
  await p1.send({ t: 'mg', a: 'taps', n: 5 });
  await p2.send({ t: 'mg', a: 'taps', n: 2 });
  assert.equal(p1.msgs.filter((m) => m.t === 'state').length, 0, 'no heavy snapshot per tap');
  const last = p2.msgs.filter((m) => m.t === 'mgv').at(-1);
  assert.equal(last.mini.pos, 3);
  assert.deepEqual(last.mini.taps, [5, 2]);
  // the alarm ends the round when time is up: seat 0 pulled more, so seat 0 takes round 1
  t.mock.timers.tick(13_000); // past the 12 s round
  await env.rooms.get(code)!.alarm();
  await env.hub.settle();
  const st = p1.state();
  assert.deepEqual(st.mini.wins, [1, 0]);
  assert.equal(st.mini.round, 2);
  assert.ok(p2.events('mg').some((e) => e.ev.kind === 'round' && e.ev.winner === 0));
});

test('word chain over sockets: the alarm ends the match when the player to move runs out of time', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env, 'Alice', 'Bob', 'chain');
  await p1.send({ t: 'ready', ready: true }); await p2.send({ t: 'ready', ready: true });
  const mover = p1.state().turn === 0 ? p1 : p2;
  const need = p1.state().mini.need as string;
  await mover.send({ t: 'mg', a: 'word', word: G.CHAIN_HINT_WORDS[need][0] });
  assert.equal(p1.state().mini.words.length, 1);
  assert.equal(p1.state().turn, 1 - mover.seat);
  t.mock.timers.tick(50_000); // past the 45 s limit
  await env.rooms.get(code)!.alarm();
  await env.hub.settle();
  assert.equal(p1.state().phase, 'finished');
  assert.equal(p1.state().result.winner, mover.seat, 'the other player timed out');
  assert.equal((await one(env, 'SELECT status FROM game_matches WHERE room_code = ?1', code) as any).status, 'completed');
});

test('rooms saved before multi-game support still load as WordDuel', async () => {
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env);
  await beginMatch(env, p1, p2);
  const store = env.storages.get(code)!;
  const room = store.get('room') as any;
  delete room.game; delete room.mg;
  env.rooms.delete(code); // force a fresh Durable Object instance that reads the old shape
  const again = await connect(env, code, p1.token, 'again');
  assert.equal(again.state().game, 'wordduel');
  assert.equal(again.state().phase, 'playing');
});

// ------------------------------------------------------------------ Tic-Tac-Toe, Minesweeper Duel, Emoji Quiz over sockets

test('tic-tac-toe over sockets: a finished round pauses, then the alarm starts the next round', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env, 'Alice', 'Bob', 'tictactoe');
  await p1.send({ t: 'ready', ready: true }); await p2.send({ t: 'ready', ready: true });
  const byseat = (n: number) => (p1.seat === n ? p1 : p2);
  const mine = [0, 1, 2], theirs = [3, 4];
  let a = 0, b = 0;
  const first = p1.state().turn as number;
  while (p1.state().mini.stage === 'play') {
    const turn = p1.state().turn as number;
    await byseat(turn).send({ t: 'mg', a: 'place', cell: turn === first ? mine[a++] : theirs[b++] });
  }
  assert.equal(p1.state().mini.stage, 'between');
  assert.deepEqual(p1.state().mini.wins[first], 1);
  assert.equal(p1.state().turn, -1);
  assert.equal(env.alarms.get(code), Date.now() + 2500, 'an alarm is armed for the next round');
  t.mock.timers.tick(3000);
  await env.rooms.get(code)!.alarm();
  await env.hub.settle();
  assert.equal(p1.state().mini.round, 2);
  assert.equal(p1.state().mini.stage, 'play');
  assert.equal(p1.state().turn, 1 - first, 'the other player starts round 2');
});

test('minesweeper duel over sockets: bombs never reach a client before the game is over', async () => {
  const env = createEnv();
  const { p1, p2 } = await startRoom(env, 'Alice', 'Bob', 'mines');
  await p1.send({ t: 'ready', ready: true }); await p2.send({ t: 'ready', ready: true });
  const byseat = (n: number) => (p1.seat === n ? p1 : p2);
  await byseat(p1.state().turn).send({ t: 'mg', a: 'open', cell: 14 });
  const st = p2.state().mini;
  assert.equal(st.cells[14].n, 0);
  assert.equal(raw(p1).includes('"b":1') || raw(p2).includes('"b":1'), false, 'no bomb in any message so far');
  assert.equal(st.cells.filter((c: any) => c).length, 1);
  assert.equal(p2.state().phase, 'playing');
});

test('emoji quiz over sockets: the clue arrives on the alarm, an unanswered question times out, wrong answers are listed', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const env = createEnv();
  const { code, p1, p2 } = await startRoom(env, 'Alice', 'Bob', 'quiz');
  await p1.send({ t: 'ready', ready: true }); await p2.send({ t: 'ready', ready: true });
  assert.equal(p1.state().turn, -1);
  const mq = p1.state().mini;
  assert.equal(mq.clue, null);
  assert.equal(mq.answer, null);
  t.mock.timers.tick(mq.startAt - Date.now() + 500);
  await p2.send({ t: 'mg', a: 'answer', text: 'totally wrong zzz' });
  assert.equal(p1.state().mini.wrong.length, 1);
  t.mock.timers.tick(10_000);
  await env.rooms.get(code)!.alarm();
  await env.hub.settle();
  assert.ok(p1.state().mini.clue, 'the written clue appears after 10 seconds');
  t.mock.timers.tick(16_000);
  await env.rooms.get(code)!.alarm();
  await env.hub.settle();
  const after = p1.state().mini;
  assert.equal(after.stage, 'reveal');
  assert.ok(after.answer, 'the answer is shown once the round is over');
  assert.equal(after.last.winner, null);
  assert.deepEqual(after.scores, [0, 0]);
});
