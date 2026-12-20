// 3 and 4 player rooms over real (fake) sockets: the Worker API, the Durable Object, D1 persistence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnv, api, startRoomN } from './helpers/harness';

const readyAll = async (ps: any[]) => { for (const p of ps) await p.send({ t: 'ready', ready: true }); };

test('creating a room validates maxPlayers (2-4, default 2) and the lobby shows the size', async () => {
  const env = createEnv();
  for (const bad of [1, 5, 2.5, '3']) {
    const r = await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox', game: 'tug', maxPlayers: bad });
    assert.equal(r.status, 400, `maxPlayers ${String(bad)}`);
    assert.equal(r.data.code, 'invalid_players');
  }
  const def = await api(env, 'POST', '/api/rooms', { nickname: 'Alice', avatar: 'fox', game: 'tug' });
  assert.equal(def.status, 200);
  const { ps } = await startRoomN(env, 'quiz', 4);
  assert.equal(ps[0].state().maxPlayers, 4);
  assert.equal(ps[3].state().players.length, 4);
  assert.deepEqual(ps[0].state().players.map((p: any) => p.nickname), ['Alice', 'Bob', 'Cara', 'Dan']);
});

test('a room for 3 is full after 3 and refuses a 4th; nobody can start early', async () => {
  const env = createEnv();
  const { code, ps } = await startRoomN(env, 'connect4', 3);
  const late = await api(env, 'POST', '/api/rooms/join', { code, nickname: 'Eve', avatar: 'cat' });
  assert.equal(late.status, 409);
  await ps[0].send({ t: 'ready', ready: true });
  await ps[1].send({ t: 'ready', ready: true });
  assert.equal(ps[2].state().phase, 'lobby');
  await ps[2].send({ t: 'ready', ready: true });
  for (const p of ps) assert.equal(p.state().phase, 'playing');
});

test('connect four with 4 players over sockets: everybody sees every move, turns rotate in seat order', async () => {
  const env = createEnv();
  const { ps } = await startRoomN(env, 'connect4', 4);
  await readyAll(ps);
  const first = ps[0].state().turn as number;
  for (let k = 0; k < 4; k++) {
    const seat = (first + k) % 4;
    await ps[seat].send({ t: 'mg', a: 'drop', col: k });
  }
  for (const p of ps) {
    assert.equal(p.state().mini.moves, 4);
    assert.equal(p.state().mini.cols, 9);
    assert.equal(p.state().turn, first);
  }
});

test('draw and guess with 3 players: strokes are relayed to both guessers and never echoed to the drawer', async () => {
  const env = createEnv();
  const { ps } = await startRoomN(env, 'draw', 3);
  await readyAll(ps);
  const drawerSeat = ps[0].state().mini.drawer as number;
  const views = ps.map((p) => p.state().mini);
  for (const p of ps) p.clear();
  await ps[drawerSeat].send({ t: 'mg', a: 'stroke', id: 'a1', c: 2, w: 1, pts: [10, 10, 30, 30] });
  const strokes = ps.map((p) => p.msgs.filter((m: any) => m.t === 'mgd' && m.ev === 'stroke').length);
  assert.deepEqual(strokes.map((n, i) => (i === drawerSeat ? n : n - 1)), [0, 0, 0]);
  // the secret word reaches the drawer only
  assert.ok(views[drawerSeat].word);
  for (let i = 0; i < 3; i++) if (i !== drawerSeat) assert.equal(views[i].word, null);
});

test('word duel with 3 players over sockets: ring turns, each player only ever receives their own word', async () => {
  const env = createEnv();
  const { ps } = await startRoomN(env, 'wordduel', 3);
  await readyAll(ps);
  const words = ['BANANA', 'HAPPY', 'CRISP'];
  for (let i = 0; i < 3; i++) await ps[i].send({ t: 'word', word: words[i] });
  for (const p of ps) assert.equal(p.state().phase, 'playing');
  const first = ps[0].state().turn as number;
  await ps[first].send({ t: 'guess', letter: 'A' });
  const target = (first + 1) % 3;
  assert.ok(ps[first].state().target.guessed.some((x: any) => x.letter === 'A'));
  // the attacked player's word shows the hit, the third player sees nothing of it
  const owner = ps[target].state();
  assert.equal(owner.mine.guessed.length, 1);
  for (let i = 0; i < 3; i++) {
    const json = JSON.stringify(ps[i].state());
    for (let o = 0; o < 3; o++) if (o !== i) assert.ok(!json.includes(words[o]), `player ${i} must not receive word ${o}`);
  }
  assert.equal(ps[(first + 1) % 3].state().turn, (first + 1) % 3);
});

test('finished matches with 3 players are stored: every player gets statistics, only the winner is marked', async () => {
  const env = createEnv();
  const { code, ps } = await startRoomN(env, 'connect4', 3);
  await readyAll(ps);
  const first = ps[0].state().turn as number;
  // seat `first` stacks column 0 four times while the others play other columns
  for (let round = 0; round < 4; round++) {
    for (let k = 0; k < 3; k++) {
      const seat = (first + k) % 3;
      await ps[seat].send({ t: 'mg', a: 'drop', col: seat === first ? 0 : 1 + k + round });
      if (ps[0].state().phase === 'finished') break;
    }
    if (ps[0].state().phase === 'finished') break;
  }
  assert.equal(ps[0].state().phase, 'finished');
  assert.equal(ps[0].state().result.winner, first);
  assert.equal(ps[0].state().result.players.length, 3);
  const rows = env.DB.sqlite.prepare('SELECT seat, won FROM match_statistics ORDER BY seat').all() as any[];
  assert.deepEqual(rows.map((r) => r.seat), [0, 1, 2]);
  assert.deepEqual(rows.map((r) => r.won), [0, 1, 2].map((x) => (x === first ? 1 : 0)));
  const m = env.DB.sqlite.prepare('SELECT player_count, player3_nickname, status, loser_id FROM game_matches WHERE room_code = ?').get(code) as any;
  assert.equal(m.player_count, 3);
  assert.equal(m.player3_nickname, 'Cara');
  assert.equal(m.status, 'completed');
  assert.equal(m.loser_id, null, 'no single loser with 3 players');
});
