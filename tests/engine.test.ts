import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/game/engine';
import { DEFAULT_SETTINGS, parseSettings, validateSettingsPatch } from '../src/game/settings';
import { validateNickname, normalizeRoomCode } from '../src/utils/validate';
import { RateLimiter } from '../src/utils/rateLimit';
import { randomRoomCode } from '../src/utils/crypto';

const g = (id: string, nickname: string) => ({ id, nickname, avatar: 'fox' });
const T0 = 1_000_000;

/** Build a room in the 'playing' phase. Seat 0 always moves first. */
function playing(w0 = 'BANANA', w1 = 'HAPPY', settings = DEFAULT_SETTINGS) {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm1', creator: g('a', 'Alice'), settings: { ...settings }, now: T0 });
  assert.ok(E.joinRoom(s, g('b', 'Bob'), T0).ok);
  E.setReady(s, 0, true, T0);
  E.setReady(s, 1, true, T0);
  assert.equal(E.submitWord(s, 0, w0, T0, () => 0).ok, true);
  const r = E.submitWord(s, 1, w1, T0, () => 0);
  assert.ok(r.ok && r.started);
  return s;
}

test('room creation puts the creator in seat 0 in the lobby', () => {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm', creator: g('a', 'Alice'), settings: DEFAULT_SETTINGS, now: T0 });
  assert.equal(s.phase, 'lobby');
  assert.equal(s.players.length, 1);
  assert.equal(E.seatOf(s, 'a'), 0);
});

test('second player joins; a third is rejected; rejoining keeps the same seat', () => {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm', creator: g('a', 'Alice'), settings: DEFAULT_SETTINGS, now: T0 });
  const j = E.joinRoom(s, g('b', 'Bob'), T0);
  assert.ok(j.ok && j.seat === 1 && !j.rejoined);
  const third = E.joinRoom(s, g('c', 'Carol'), T0);
  assert.ok(!third.ok && third.code === 'room_full');
  const again = E.joinRoom(s, g('b', 'Bob'), T0);
  assert.ok(again.ok && again.seat === 1 && again.rejoined);
  assert.equal(s.players.length, 2);
});

test('duplicate nickname inside a room is refused; closed rooms refuse joins; maintenance only blocks NEW players', () => {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm', creator: g('a', 'Alice'), settings: DEFAULT_SETTINGS, now: T0 });
  const dup = E.joinRoom(s, g('b', 'alice'), T0);
  assert.ok(!dup.ok && dup.code === 'nickname_taken');
  const maint = E.joinRoom(s, g('b', 'Bob'), T0, { allowNew: false });
  assert.ok(!maint.ok && maint.code === 'maintenance');
  const existing = E.joinRoom(s, g('a', 'Alice'), T0, { allowNew: false });
  assert.ok(existing.ok && existing.rejoined);
  E.closeRoom(s, 'test', T0);
  assert.ok(!E.joinRoom(s, g('b', 'Bob'), T0).ok);
});

test('game starts only when both players are present and ready', () => {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm', creator: g('a', 'Alice'), settings: DEFAULT_SETTINGS, now: T0 });
  const alone = E.setReady(s, 0, true, T0);
  assert.ok(alone.ok && !alone.started);
  E.joinRoom(s, g('b', 'Bob'), T0);
  const half = E.setReady(s, 1, false, T0);
  assert.ok(half.ok && !half.started && s.phase === 'lobby');
  const both = E.setReady(s, 1, true, T0);
  assert.ok(both.ok && both.started && s.phase === 'words');
});

test('nickname validation (length, characters, blocked words)', () => {
  const rules = { nicknameMinLength: 2, nicknameMaxLength: 8, blockedNicknameWords: 'badword, rude' };
  assert.ok(validateNickname('Ali', rules).ok);
  assert.ok(!validateNickname('A', rules).ok);
  assert.ok(!validateNickname('ThisIsWayTooLong', rules).ok);
  assert.ok(!validateNickname('<b>x</b>', rules).ok);
  assert.ok(!validateNickname('RUDEboy', rules).ok);
  assert.ok(!validateNickname(42, rules).ok);
  assert.equal((validateNickname('  Ali   Khan ', { ...rules, nicknameMaxLength: 12 }) as any).value, 'Ali Khan');
  assert.equal(normalizeRoomCode('abc-234'), 'ABC234');
  assert.equal(normalizeRoomCode('abc'), null);
});

test('secret word validation: letters only, length bounds, 2+ distinct letters, normalised case/whitespace', () => {
  const v = (w: unknown) => E.validateWord(w, { minWordLength: 3, maxWordLength: 8 });
  assert.deepEqual(v('  banana '), { ok: true, word: 'BANANA' });
  for (const bad of ['', '   ', 'ab', 'abcdefghi', 'ice cream', 'abc1', 'café', 'aaa', 'a-b-c', 42, null]) {
    assert.equal(v(bad).ok, false, `should reject ${String(bad)}`);
  }
});

test('words are chosen privately and can be changed only until the opponent locks in', () => {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm', creator: g('a', 'A'), settings: DEFAULT_SETTINGS, now: T0 });
  E.joinRoom(s, g('b', 'B'), T0);
  assert.ok(!E.submitWord(s, 0, 'apple', T0).ok, 'cannot submit during lobby');
  E.setReady(s, 0, true, T0); E.setReady(s, 1, true, T0);
  E.submitWord(s, 0, 'apple', T0);
  E.submitWord(s, 0, 'grape', T0); // change before opponent submits
  assert.equal(s.players[0].word, 'GRAPE');
  const r = E.submitWord(s, 1, 'melon', T0);
  assert.ok(r.ok && r.started);
  const late = E.submitWord(s, 0, 'lemon', T0);
  assert.ok(!late.ok && late.code === 'bad_phase');
  assert.equal(s.players[0].word, 'GRAPE');
});

test('snapshots never contain the opponent word before the match ends, only the owner sees their own', () => {
  const s = playing('BANANA', 'HAPPY');
  E.guess(s, 0, 'H', T0); // reveals H in HAPPY
  for (const seat of [0, 1]) {
    const snap = E.snapshotFor(s, seat, [true, true], T0);
    const text = JSON.stringify(snap);
    const otherWord = seat === 0 ? 'HAPPY' : 'BANANA';
    assert.ok(!text.includes(otherWord), `seat ${seat} must not see ${otherWord}`);
    assert.equal(snap.myWord, seat === 0 ? 'BANANA' : 'HAPPY');
  }
  const snap0 = E.snapshotFor(s, 0, [true, true], T0);
  assert.deepEqual(snap0.target!.pattern, ['H', null, null, null, null]);
  assert.equal(snap0.target!.length, 5);
  assert.equal(snap0.result, null);
});

test('correct guess reveals ALL occurrences; wrong guess records an attempt; both pass the turn', () => {
  const s = playing('BANANA', 'HAPPY');
  const a = E.guess(s, 0, 'p', T0);
  assert.ok(a.ok && a.hit && a.positions.join() === '2,3');
  assert.deepEqual(E.patternOf(s, 1), [null, null, 'P', 'P', null]);
  assert.equal(s.turn, 1);
  const b = E.guess(s, 1, 'z', T0);
  assert.ok(b.ok && !b.hit);
  assert.equal(s.turn, 0);
  assert.deepEqual([s.players[0].attempts, s.players[0].correct, s.players[0].wrong], [1, 1, 0]);
  assert.deepEqual([s.players[1].attempts, s.players[1].correct, s.players[1].wrong], [1, 0, 1]);
});

test('BANANA example: guessing A reveals three letters', () => {
  const s = playing('HAPPY', 'BANANA');
  E.guess(s, 0, 'A', T0);
  assert.deepEqual(E.patternOf(s, 1), [null, 'A', null, 'A', null, 'A']);
});

test('guess validation: single letter, duplicates, out-of-turn, invalid characters; rejected guesses cost nothing', () => {
  const s = playing();
  const before = s.players[0].attempts;
  for (const bad of ['', 'ab', '1', '!', ' ', 'é', 5, null, undefined]) {
    const r = E.guess(s, 0, bad as any, T0);
    assert.ok(!r.ok && r.code === 'invalid_guess', `reject ${String(bad)}`);
  }
  const oot = E.guess(s, 1, 'a', T0);
  assert.ok(!oot.ok && oot.code === 'not_your_turn');
  E.guess(s, 0, 'a', T0);
  E.guess(s, 1, 'b', T0);
  const dup = E.guess(s, 0, 'A', T0);
  assert.ok(!dup.ok && dup.code === 'duplicate_guess');
  assert.equal(s.players[0].attempts, before + 1);
  assert.equal(s.turn, 0, 'duplicate must not consume the turn');
});

test('the same letter may be tried by both players (each guesses a different word)', () => {
  const s = playing();
  assert.ok(E.guess(s, 0, 'A', T0).ok);
  assert.ok(E.guess(s, 1, 'A', T0).ok);
});

test('full match: first to reveal the opponent word wins, stats are right, words revealed only afterwards', () => {
  const s = playing('CAT', 'DOG'); // seat 0 moves first
  const script: [number, string][] = [[0, 'd'], [1, 'x'], [0, 'o'], [1, 'y'], [0, 'g']];
  let last: any;
  for (const [seat, l] of script) last = E.guess(s, seat, l, T0 + 5000);
  assert.ok(last.ok && last.finished && last.winner === 0);
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 0);
  assert.equal(E.matchDurationSeconds(s), 5);
  const after = E.guess(s, 1, 'z', T0);
  assert.ok(!after.ok && after.code === 'match_over');
  const snap = E.snapshotFor(s, 1, [true, true], T0);
  assert.deepEqual(snap.result!.words, ['CAT', 'DOG']);
  assert.equal(snap.result!.winner, 0);
  assert.deepEqual(snap.stats.map((x) => x.attempts), [3, 2]);
});

test('letter hints do not count as attempts and the letter becomes unavailable for guessing', () => {
  const s = playing('BANANA', 'HAPPY');
  const req = E.requestHint(s, 0, 'letter', T0, 'r1');
  assert.ok(req.ok);
  // seat 1 owns HAPPY and picks P for seat 0
  const res = E.respondHint(s, 1, 'r1', { action: 'submit', letter: 'p' }, T0 + 1000);
  assert.ok(res.ok && res.revealed!.letter === 'P' && res.revealed!.positions.join() === '2,3');
  assert.equal(s.players[0].attempts, 0);
  assert.deepEqual(E.patternOf(s, 1), [null, null, 'P', 'P', null]);
  const dup = E.guess(s, 0, 'P', T0 + 2000);
  assert.ok(!dup.ok && dup.code === 'duplicate_guess');
});

test('synonym hint: full workflow request -> ack -> owner submits -> requester receives; hint consumed only on delivery', () => {
  const s = playing('BANANA', 'HAPPY');
  const r = E.requestHint(s, 0, 'synonym', T0, 'h1');
  assert.ok(r.ok && r.request.status === 'pending');
  const incoming = E.snapshotFor(s, 1, [true, true], T0 + 10).incoming!;
  assert.equal(incoming.id, 'h1');
  assert.equal(incoming.requesterNickname, 'Alice');
  assert.equal(E.snapshotFor(s, 0, [true, true], T0 + 10).incoming, null, 'requester never gets the responder popup');
  const ack = E.ackHint(s, 1, 'h1', T0 + 20);
  assert.ok(ack.ok && ack.changed && ack.request.status === 'accepted');
  assert.equal(s.players[0].synonymsReceived, 0, 'not consumed yet');
  const done = E.respondHint(s, 1, 'h1', { action: 'submit', synonym: 'joyful' }, T0 + 30);
  assert.ok(done.ok && done.request.status === 'completed' && done.request.payload === 'joyful');
  assert.equal(s.players[0].synonymsReceived, 1);
  const hist = E.snapshotFor(s, 0, [true, true], T0 + 40).hintHistory;
  assert.equal(hist[0].payload, 'joyful');
  assert.equal(E.snapshotFor(s, 0, [true, true], T0 + 40).hintsLeft[0].synonym, 1);
});

test('synonym limits: exactly two per match, duplicates blocked while pending, cannot reveal the word', () => {
  const s = playing('BANANA', 'HAPPY');
  E.requestHint(s, 0, 'synonym', T0, 'a');
  const dup = E.requestHint(s, 0, 'synonym', T0, 'b');
  assert.ok(!dup.ok && dup.code === 'duplicate_request');
  for (const leak of ['happy', 'H A P P Y', 'unhappy', 'x']) {
    const bad = E.respondHint(s, 1, 'a', { action: 'submit', synonym: leak }, T0 + 1);
    assert.ok(!bad.ok && bad.code === 'invalid_hint', `reject ${leak}`);
  }
  assert.ok(E.respondHint(s, 1, 'a', { action: 'submit', synonym: 'glad' }, T0 + 2).ok);
  E.requestHint(s, 0, 'synonym', T0 + 3, 'c');
  assert.ok(E.respondHint(s, 1, 'c', { action: 'submit', synonym: 'cheerful' }, T0 + 4).ok);
  const third = E.requestHint(s, 0, 'synonym', T0 + 5, 'd');
  assert.ok(!third.ok && third.code === 'no_hints_left');
  const reuse = E.respondHint(s, 1, 'c', { action: 'submit', synonym: 'again' }, T0 + 6);
  assert.ok(!reuse.ok && reuse.code === 'request_closed', 'no double consumption');
  assert.equal(s.players[0].synonymsReceived, 2);
});

test('hint authorisation: only the opponent can respond, only the requester can cancel', () => {
  const s = playing();
  E.requestHint(s, 0, 'synonym', T0, 'a');
  assert.equal((E.respondHint(s, 0, 'a', { action: 'submit', synonym: 'glad' }, T0) as any).code, 'not_allowed');
  assert.equal((E.ackHint(s, 0, 'a', T0) as any).code, 'not_allowed');
  assert.equal((E.cancelHint(s, 1, 'a', T0) as any).code, 'not_allowed');
  assert.equal((E.respondHint(s, 1, 'nope', { action: 'decline' }, T0) as any).code, 'no_request');
  assert.ok(E.cancelHint(s, 0, 'a', T0).ok);
  assert.equal(s.players[0].synonymsReceived, 0);
  assert.ok(E.requestHint(s, 0, 'synonym', T0, 'b').ok, 'cancel frees the slot');
});

test('letter hint: owner picks only from hidden distinct letters; requester never sees the list; one per match', () => {
  const s = playing('BANANA', 'HAPPY');
  assert.ok(E.guess(s, 0, 'Z', T0).ok); // seat 0 moves first (a miss)
  assert.ok(E.guess(s, 1, 'A', T0).ok); // seat 1 guesses A on BANANA -> A revealed
  E.requestHint(s, 1, 'letter', T0, 'L1'); // seat 1 asks seat 0 (owner of BANANA)
  const owner = E.snapshotFor(s, 0, [true, true], T0 + 1);
  assert.deepEqual(owner.incoming!.availableLetters, ['B', 'N'], 'A is already revealed, so only B and N are offered');
  const asker = E.snapshotFor(s, 1, [true, true], T0 + 1);
  assert.equal(asker.incoming, null);
  assert.ok(!JSON.stringify(asker).includes('availableLetters'), 'requester must not see the choices');
  const bad = E.respondHint(s, 0, 'L1', { action: 'submit', letter: 'A' }, T0 + 2);
  assert.ok(!bad.ok && bad.code === 'invalid_hint');
  const z = E.respondHint(s, 0, 'L1', { action: 'submit', letter: 'Z' }, T0 + 2);
  assert.ok(!z.ok);
  const ok = E.respondHint(s, 0, 'L1', { action: 'submit', letter: 'N' }, T0 + 3);
  assert.ok(ok.ok && ok.revealed!.positions.join() === '2,4');
  assert.deepEqual(E.patternOf(s, 0), [null, 'A', 'N', 'A', 'N', 'A']);
  const again = E.requestHint(s, 1, 'letter', T0 + 4, 'L2');
  assert.ok(!again.ok && again.code === 'no_hints_left');
});

test('letter hint is refused when it would reveal the final hidden letters (the hint can never win the game)', () => {
  const s = playing('AAB', 'XYZ');
  const r = E.requestHint(s, 1, 'letter', T0, 'x'); // seat 1 hints on seat 0 word AAB: hidden A,B => 2 ok
  assert.ok(r.ok);
  E.respondHint(s, 0, 'x', { action: 'decline' }, T0);
  E.guess(s, 0, 'X', T0); // seat 0 reveals X in XYZ
  E.guess(s, 1, 'A', T0); // seat 1 reveals A in AAB; B remains
  const only = E.requestHint(s, 1, 'letter', T0, 'y');
  assert.ok(!only.ok && only.code === 'no_letters');
});

test('declined, cancelled and expired requests never consume a hint and allow a new request', () => {
  const s = playing();
  E.requestHint(s, 0, 'synonym', T0, 'a');
  assert.ok(E.respondHint(s, 1, 'a', { action: 'decline' }, T0 + 1).ok);
  assert.equal(s.requests[0].status, 'declined');
  E.requestHint(s, 0, 'synonym', T0 + 2, 'b');
  const expired = E.expireHints(s, T0 + 2 + 61_000);
  assert.deepEqual(expired.map((r) => r.id), ['b']);
  const late = E.respondHint(s, 1, 'b', { action: 'submit', synonym: 'glad' }, T0 + 62_000);
  assert.ok(!late.ok && late.code === 'request_closed');
  E.requestHint(s, 0, 'synonym', T0 + 63_000, 'c');
  const late2 = E.respondHint(s, 1, 'c', { action: 'submit', synonym: 'glad' }, T0 + 63_000 + 61_000);
  assert.ok(!late2.ok && late2.code === 'request_expired');
  assert.equal(s.players[0].synonymsReceived, 0);
  assert.ok(E.requestHint(s, 0, 'synonym', T0 + 200_000, 'd').ok);
});

test('hint timeout and counts follow settings; letter hint can be disabled', () => {
  const s = playing('BANANA', 'HAPPY', { ...DEFAULT_SETTINGS, hintTimeoutSeconds: 15, synonymHints: 1, letterHintEnabled: false });
  const r = E.requestHint(s, 0, 'synonym', T0, 'a');
  assert.ok(r.ok && r.request.expiresAt === T0 + 15_000);
  const l = E.requestHint(s, 0, 'letter', T0, 'b');
  assert.ok(!l.ok && l.code === 'hint_disabled');
  E.respondHint(s, 1, 'a', { action: 'submit', synonym: 'glad' }, T0);
  assert.equal((E.requestHint(s, 0, 'synonym', T0, 'c') as any).code, 'no_hints_left');
});

test('pending hints are cancelled when the match finishes', () => {
  const s = playing('CAT', 'DOG');
  E.requestHint(s, 1, 'synonym', T0, 'a');
  for (const [seat, l] of [[0, 'd'], [1, 'x'], [0, 'o'], [1, 'y'], [0, 'g']] as [number, string][]) E.guess(s, seat, l, T0);
  assert.equal(s.requests[0].status, 'cancelled');
});

test('chat: trims, validates, limits length, strips control characters, keeps history', () => {
  const s = playing();
  assert.ok(!E.addChat(s, 0, '   ', T0, 'c1').ok);
  assert.ok(!E.addChat(s, 0, 'x'.repeat(301), T0, 'c1').ok);
  assert.ok(!E.addChat(s, 0, 5, T0, 'c1').ok);
  const m = E.addChat(s, 0, '  hi\u0007   there \n ', T0, 'c2');
  assert.ok(m.ok && m.message.text === 'hi there' && m.message.nickname === 'Alice');
  s.settings.chatEnabled = false;
  assert.equal((E.addChat(s, 0, 'hello', T0, 'c3') as any).code, 'chat_disabled');
  assert.equal(E.snapshotFor(s, 1, [true, true], T0).chat.length, 1);
});

test('rate limiter blocks bursts and recovers after the window', () => {
  const rl = new RateLimiter(3, 1000);
  assert.deepEqual([0, 1, 2, 3].map(() => rl.allow('k', 100)), [true, true, true, false]);
  assert.equal(rl.allow('other', 100), true);
  assert.equal(rl.allow('k', 1200), true);
});

test('shared music: select/play/pause/next/prev stay consistent, position is server-computed, ended is de-duplicated', () => {
  const s = playing();
  const tracks = [1, 2, 3].map((i) => ({ id: `t${i}`, title: `T${i}`, category: 'Instrumental', url: `/m/${i}.wav` }));
  assert.ok(E.applyMusic(s, { action: 'select', trackId: 't2' }, tracks, 1000).ok);
  assert.deepEqual([s.music.trackId, s.music.playing, E.musicPosition(s.music, 6000)], ['t2', true, 5000]);
  E.applyMusic(s, { action: 'pause' }, tracks, 6000);
  assert.deepEqual([s.music.playing, s.music.offsetMs], [false, 5000]);
  assert.equal(E.musicPosition(s.music, 99999), 5000, 'paused position does not advance');
  E.applyMusic(s, { action: 'play' }, tracks, 10_000);
  assert.equal(E.musicPosition(s.music, 12_000), 7000, 'resumes from where it paused');
  E.applyMusic(s, { action: 'next' }, tracks, 12_000);
  assert.equal(s.music.trackId, 't3');
  E.applyMusic(s, { action: 'next' }, tracks, 12_000);
  assert.equal(s.music.trackId, 't1', 'wraps around');
  E.applyMusic(s, { action: 'prev' }, tracks, 12_000);
  assert.equal(s.music.trackId, 't3');
  assert.ok(E.applyMusic(s, { action: 'ended', trackId: 't3' }, tracks, 20_000).ok);
  assert.equal(s.music.trackId, 't1');
  const dup = E.applyMusic(s, { action: 'ended', trackId: 't3' }, tracks, 20_001);
  assert.ok(dup.ok && !dup.changed && s.music.trackId === 't1', 'second "ended" report is ignored');
  assert.equal((E.applyMusic(s, { action: 'select', trackId: 'nope' }, tracks, 1) as any).code, 'invalid_track');
  s.settings.musicEnabled = false;
  assert.equal((E.applyMusic(s, { action: 'play' }, tracks, 1) as any).code, 'music_disabled');
});

test('rematch resets the board only after BOTH players choose play again', () => {
  const s = playing('CAT', 'DOG');
  for (const [seat, l] of [[0, 'd'], [1, 'x'], [0, 'o'], [1, 'y'], [0, 'g']] as [number, string][]) E.guess(s, seat, l, T0);
  assert.equal((E.playAgain(playing(), 0, 'x', T0) as any).code, 'bad_phase');
  assert.ok(E.playAgain(s, 0, 'm2', T0).ok && s.phase === 'finished');
  const r = E.playAgain(s, 1, 'm2', T0);
  assert.ok(r.ok && r.restarted);
  assert.equal(s.phase, 'words');
  assert.equal(s.matchId, 'm2');
  assert.deepEqual(s.players.map((p) => [p.word, p.attempts]), [[null, 0], [null, 0]]);
});

test('settings: defaults, parsing, validation and range checks', () => {
  assert.equal(parseSettings([]).minWordLength, 3);
  assert.equal(parseSettings([{ key: 'min_word_length', value: '5' }]).minWordLength, 5);
  assert.equal(parseSettings([{ key: 'min_word_length', value: 'abc' }]).minWordLength, 3, 'garbage falls back to default');
  const ok = validateSettingsPatch({ minWordLength: 4, chatEnabled: false, keyboardLayout: 'alphabetical' }, DEFAULT_SETTINGS);
  assert.ok(ok.ok && ok.changes.min_word_length === '4' && ok.changes.chat_enabled === 'false');
  for (const bad of [{ minWordLength: 99 }, { chatEnabled: 'yes' }, { nope: 1 }, { minWordLength: 15, maxWordLength: 10 }, { keyboardLayout: 'dvorak' }]) {
    assert.equal(validateSettingsPatch(bad as any, DEFAULT_SETTINGS).ok, false, JSON.stringify(bad));
  }
});

test('room codes are 6 unambiguous characters and look random', () => {
  const codes = new Set(Array.from({ length: 2000 }, () => randomRoomCode()));
  assert.equal(codes.size, 2000);
  for (const c of codes) assert.match(c, /^[A-HJKMNP-Z2-9]{6}$/);
});

test('shared music: seek and skip move the position for both players, keep play/pause state, clamp, and reject bad input', () => {
  const s = playing();
  const tracks = [1, 2].map((i) => ({ id: `t${i}`, title: `T${i}`, category: 'Instrumental', url: `/m/${i}.wav` }));
  assert.equal(E.applyMusic(s, { action: 'seek', toMs: 5000 }, tracks, 1000).ok, false, 'nothing is playing yet');
  assert.ok(E.applyMusic(s, { action: 'select', trackId: 't1' }, tracks, 1000).ok);
  // playing: position keeps advancing from the new point
  assert.ok(E.applyMusic(s, { action: 'seek', toMs: 60_000 }, tracks, 2000).ok);
  assert.equal(E.musicPosition(s.music, 5000), 63_000);
  assert.equal(s.music.playing, true);
  // skip is relative to the server's current position
  assert.ok(E.applyMusic(s, { action: 'skip', deltaMs: 10_000 }, tracks, 5000).ok);
  assert.equal(E.musicPosition(s.music, 5000), 73_000);
  assert.ok(E.applyMusic(s, { action: 'skip', deltaMs: -10_000 }, tracks, 5000).ok);
  assert.equal(E.musicPosition(s.music, 5000), 63_000);
  // paused stays paused
  E.applyMusic(s, { action: 'pause' }, tracks, 6000);
  assert.ok(E.applyMusic(s, { action: 'skip', deltaMs: 10_000 }, tracks, 9000).ok);
  assert.equal(s.music.playing, false);
  assert.equal(E.musicPosition(s.music, 99_000), 74_000);
  // clamps: cannot go below zero, skip size is limited, seek is capped
  E.applyMusic(s, { action: 'seek', toMs: 3000 }, tracks, 10_000);
  E.applyMusic(s, { action: 'skip', deltaMs: -60_000 }, tracks, 10_000);
  assert.equal(s.music.offsetMs, 0);
  E.applyMusic(s, { action: 'skip', deltaMs: 9_999_999 }, tracks, 10_000);
  assert.equal(s.music.offsetMs, 60_000);
  E.applyMusic(s, { action: 'seek', toMs: -5 }, tracks, 10_000);
  assert.equal(s.music.offsetMs, 0);
  E.applyMusic(s, { action: 'seek', toMs: 1e15 }, tracks, 10_000);
  assert.equal(s.music.offsetMs, 6 * 3600 * 1000);
  // bad input
  for (const bad of ['x', NaN, Infinity, null, undefined, {}]) {
    assert.equal(E.applyMusic(s, { action: 'seek', toMs: bad }, tracks, 11_000).ok, false);
    assert.equal(E.applyMusic(s, { action: 'skip', deltaMs: bad }, tracks, 11_000).ok, false);
  }
});

test('synonym hints may be free text up to 120 characters, with simple punctuation, but never leak the word or contain markup', () => {
  const s = playing('BANANA', 'HAPPY');
  const long = 'Feeling really glad, like when you win a game with your best friend!';
  assert.ok(long.length > 30 && long.length <= E.MAX_SYNONYM_LEN);
  E.requestHint(s, 0, 'synonym', T0, 'a');
  for (const bad of ['x'.repeat(E.MAX_SYNONYM_LEN + 1), '<b>glad</b>', 'it is not unhappy at all', 'h a p p y']) {
    const r = E.respondHint(s, 1, 'a', { action: 'submit', synonym: bad }, T0 + 1);
    assert.ok(!r.ok && r.code === 'invalid_hint', `reject ${bad.slice(0, 20)}`);
  }
  const ok = E.respondHint(s, 1, 'a', { action: 'submit', synonym: long }, T0 + 2);
  assert.ok(ok.ok, 'long sentence with punctuation is accepted');
});
