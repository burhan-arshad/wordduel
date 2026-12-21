// Name Place Animal Thing, Hand Cricket, Snakes & Ladders and Ludo for 2, 3 and 4 players.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/game/engine';
import * as G from '../src/game/games';
import { DEFAULT_SETTINGS } from '../src/game/settings';

const NAMES = ['Alice', 'Bob', 'Cara', 'Dan'];
const T0 = 3_000_000;
function startN(game: G.GameId, n: number, rand: () => number = () => 0) {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm1', creator: { id: 'p0', nickname: NAMES[0], avatar: 'fox' }, settings: { ...DEFAULT_SETTINGS }, now: T0, game, maxPlayers: n });
  for (let i = 1; i < n; i++) E.joinRoom(s, { id: `p${i}`, nickname: NAMES[i], avatar: 'fox' }, T0);
  for (let i = 0; i < n; i++) E.setReady(s, i, true, T0);
  G.startMini(s, T0, rand);
  return s;
}
/** A random generator that gives the dice values in order: rand = (d - 1) / 6 + a little. */
const diceSeq = (...vals: number[]) => { let i = 0; return () => ((vals[i++ % vals.length] - 1) / 6) + 0.01; };
const act = (s: E.RoomState, seat: number, msg: object, now = T0 + 1, rand: () => number = () => 0) => G.miniAction(s, seat, msg as any, now, rand);
const okOut = (r: ReturnType<typeof act>) => { assert.ok(!('ok' in r), `expected success, got ${JSON.stringify(r)}`); return r as G.MiniOutcome; };
const errOf = (r: ReturnType<typeof act>) => { assert.ok('ok' in r && r.ok === false, 'expected a failure'); return (r as any).code as string; };

// ------------------------------------------------------------------ Name Place Animal Thing

test('npat: an answer must start with the letter, have 2+ letters and not be one repeated letter', () => {
  assert.ok(G.npatValid('M', 'Mango') && G.npatValid('m', "Mary-Ann") && G.npatValid('M', '  maria '));
  for (const bad of ['', 'M', 'Banana', 'mmmm', 'm1x', 'Mx!!']) assert.ok(!G.npatValid('M', bad), bad);
});

test('npat: answers stay hidden while writing; the first STOP gives the others 10 seconds; everybody submitted starts the vote', () => {
  const s = startN('npat', 3);
  const m = s.mg as G.NpatState;
  const L = m.letters[0];
  const ans = (a: string[]) => ({ a: 'submit', answers: a });
  const w = (cat: string) => `${L}${cat}`.toLowerCase() + 'ab';
  assert.equal(s.turn, -1);
  assert.equal(errOf(act(s, 0, { a: 'submit', answers: ['x'] })), 'invalid_answers');
  okOut(act(s, 1, { a: 'draft', answers: [w('n'), '', '', ''] }, T0 + 100));
  assert.equal(G.miniView(s, 0, T0).mine.join(''), '', 'my drafts are mine only');
  assert.equal((G.miniView(s, 1, T0) as any).mine[0], w('n'));
  assert.equal((G.miniView(s, 0, T0) as any).answers, null, 'nobody sees the answers while writing');
  assert.ok(!JSON.stringify(G.miniView(s, 0, T0)).includes(w('n')));
  const stop = okOut(act(s, 0, ans([w('n'), w('p'), w('a'), w('t')]), T0 + 5000));
  assert.ok(stop.events.some((e) => e.kind === 'npat_stop'));
  assert.equal(m.endAt, T0 + 5000 + G.NPAT.GRACE_MS);
  okOut(act(s, 1, ans([w('n'), w('p'), w('a'), w('t')]), T0 + 6000));
  assert.equal(m.stage, 'write');
  okOut(act(s, 2, ans(['', '', '', '']), T0 + 7000));
  assert.equal(m.stage, 'vote', 'all submitted');
  assert.equal(errOf(act(s, 0, { a: 'draft', answers: ['x', 'y', 'z', 'q'] }, T0 + 7100)), 'unknown_action', 'no more writing once the vote started');
  const v: any = G.miniView(s, 2, T0);
  assert.equal(v.answers[0][0].t, w('n'));
});

test('npat: the time running out ends the writing with the saved drafts', () => {
  const s = startN('npat', 2);
  const m = s.mg as G.NpatState;
  okOut(act(s, 0, { a: 'draft', answers: ['x', 'y', 'z', 'w'] }, T0 + 10));
  G.miniTick(s, m.endAt);
  assert.equal(m.stage, 'vote');
  assert.deepEqual(m.drafts[0], ['x', 'y', 'z', 'w']);
  assert.equal(G.miniDeadline(s), m.endAt);
});

test('npat: unique answers score 10, shared ones 5, invalid ones 0; a majority of the others can reject an answer', () => {
  const s = startN('npat', 3);
  const m = s.mg as G.NpatState;
  const L = m.letters[0].toLowerCase();
  const a0 = [`${L}ina`, `${L}ome`, `${L}at`, `${L}en`];       // Alice
  const a1 = [`${L}ina`, `${L}ome`, `${L}og`, `${L}xyzzy`];     // Bob: shares Name and Place with Alice
  const a2 = [`${L}ora`, 'wrong', `${L}at`, `${L}kk`];          // Cara: Animal shared with Alice, 'wrong' is invalid
  okOut(act(s, 0, { a: 'submit', answers: a0 }, T0 + 1)); okOut(act(s, 1, { a: 'submit', answers: a1 }, T0 + 2)); okOut(act(s, 2, { a: 'submit', answers: a2 }, T0 + 3));
  assert.equal(m.stage, 'vote');
  assert.equal(errOf(act(s, 1, { a: 'vote', target: 1, cat: 3, reject: true })), 'invalid_vote', 'cannot judge your own answer');
  // Alice and Cara reject Bob's 4th answer ("xyzzy"); with 3 players both others must agree
  okOut(act(s, 0, { a: 'vote', target: 1, cat: 3, reject: true }));
  assert.equal(m.votes['1:3'].length, 1);
  assert.equal((G.miniView(s, 1, T0) as any).answers[1][3].out, false, 'one of two others is not a majority');
  okOut(act(s, 2, { a: 'vote', target: 1, cat: 3, reject: true }));
  assert.equal((G.miniView(s, 1, T0) as any).answers[1][3].out, true);
  okOut(act(s, 2, { a: 'vote', target: 1, cat: 3, reject: false })); // a vote can be taken back
  okOut(act(s, 2, { a: 'vote', target: 1, cat: 3, reject: true }));
  for (const seat of [0, 1]) okOut(act(s, seat, { a: 'votedone' }));
  assert.equal(m.stage, 'vote');
  const end = okOut(act(s, 2, { a: 'votedone' }));
  assert.ok(end.changed && m.stage === 'result');
  // Name: Alice+Bob share "<L>ina" (5 each), Cara unique "<L>ora" (10). Place: Alice+Bob share (5 each), Cara invalid (0).
  // Animal: Alice+Cara share (5 each), Bob unique (10). Thing: Alice unique (10), Bob rejected (0), Cara unique (10).
  assert.deepEqual(m.last!.pts, [[5, 5, 5, 10], [5, 5, 10, 0], [10, 0, 5, 10]]);
  assert.deepEqual(m.last!.gain, [25, 20, 25]);
  assert.deepEqual(m.scores, [25, 20, 25]);
});

test('npat: five rounds, different letters, most points wins', () => {
  const s = startN('npat', 2);
  let m = s.mg as G.NpatState;
  assert.equal(new Set(m.letters).size, G.NPAT.ROUNDS);
  for (let r = 1; r <= G.NPAT.ROUNDS; r++) {
    m = s.mg as G.NpatState;
    const L = m.letters[r - 1].toLowerCase();
    okOut(act(s, 0, { a: 'submit', answers: [`${L}ora`, `${L}ine`, `${L}ark`, `${L}ove`] }, T0 + 10));
    okOut(act(s, 1, { a: 'submit', answers: ['', '', '', ''] }, T0 + 11));
    for (const seat of [0, 1]) okOut(act(s, seat, { a: 'votedone' }, T0 + 12));
    G.miniTick(s, m.resultUntil);
  }
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 0);
  assert.match(s.mg!.summary!, /Alice wins 200 to 0/);
});

// ------------------------------------------------------------------ Hand Cricket

test('hand cricket: picks are secret; the batter is OUT when any other player shows the same number; otherwise scores the number', () => {
  const s = startN('cricket', 3);
  const m = s.mg as G.CricketState;
  assert.equal(m.batter, 0); assert.equal(s.turn, 0);
  assert.equal(errOf(act(s, 0, { a: 'pick', n: 7 })), 'invalid_pick');
  okOut(act(s, 0, { a: 'pick', n: 4 }));
  assert.equal(errOf(act(s, 0, { a: 'pick', n: 5 })), 'already_picked');
  assert.equal((G.miniView(s, 1, T0) as any).mine, null);
  assert.deepEqual((G.miniView(s, 1, T0) as any).ready, [true, false, false]);
  assert.ok(!JSON.stringify(G.miniView(s, 1, T0)).includes('"picks"'), 'nobody sees the picks of others');
  okOut(act(s, 1, { a: 'pick', n: 2 }));
  const r = okOut(act(s, 2, { a: 'pick', n: 6 }));
  assert.ok(r.events.some((e) => e.kind === 'ball' && e.runs === 4 && e.out === false));
  assert.equal(m.scores[0], 4); assert.equal(m.stage, 'reveal');
  assert.deepEqual((G.miniView(s, 1, T0) as any).last.picks, [4, 2, 6]);
  G.miniTick(s, m.revealUntil);
  assert.equal(m.stage, 'pick'); assert.equal(m.ball, 1);
  okOut(act(s, 0, { a: 'pick', n: 3 })); okOut(act(s, 1, { a: 'pick', n: 1 })); okOut(act(s, 2, { a: 'pick', n: 3 })); // Cara matches
  assert.ok(m.outs[0]); assert.equal(m.scores[0], 4);
  G.miniTick(s, m.revealUntil);
  assert.equal(m.inning, 1); assert.equal(m.batter, 1); assert.equal(s.turn, 1); assert.equal(m.ball, 0);
});

test('hand cricket: somebody not picking in time gets a random number; an innings ends after 12 balls; the best score wins', () => {
  const s = startN('cricket', 2);
  const m = s.mg as G.CricketState;
  okOut(act(s, 0, { a: 'pick', n: 5 }));
  const t = G.miniTick(s, m.endAt, () => 0); // Bob's random pick is 1
  assert.ok(t.changed && m.last!.picks[1] === 1 && m.scores[0] === 5);
  let now = m.revealUntil;
  // Alice keeps scoring (Bob always picks a different number): 12 balls then Bob bats
  for (let b = 1; b < G.CRICKET.MAX_BALLS; b++) { G.miniTick(s, now); okOut(act(s, 0, { a: 'pick', n: 6 }, now)); okOut(act(s, 1, { a: 'pick', n: 1 }, now)); now = m.revealUntil; }
  assert.equal(m.ball, G.CRICKET.MAX_BALLS);
  assert.equal(m.scores[0], 5 + 6 * 11);
  G.miniTick(s, now);
  assert.equal(m.batter, 1);
  okOut(act(s, 0, { a: 'pick', n: 2 }, now)); okOut(act(s, 1, { a: 'pick', n: 2 }, now)); // Bob is out first ball
  G.miniTick(s, m.revealUntil);
  assert.equal(s.phase, 'finished'); assert.equal(s.winner, 0);
  assert.match(s.mg!.summary!, /Alice wins by 71 runs/);
});

// ------------------------------------------------------------------ Snakes and Ladders

test('snakes and ladders: the board is valid (no snake or ladder starts on another end, all inside 1..99)', () => {
  const { ladders, snakes } = G.SNAKES_BOARD;
  for (const [a, b] of Object.entries(ladders)) { assert.ok(+a < b && +a >= 1 && b <= 99, `ladder ${a}`); assert.ok(!(b in snakes) && !(b in ladders), `ladder end ${b}`); }
  for (const [a, b] of Object.entries(snakes)) { assert.ok(+a > b && +a <= 99 && b >= 1, `snake ${a}`); assert.ok(!(b in snakes) && !(b in ladders), `snake end ${b}`); assert.ok(!(+a in ladders)); }
});

test('snakes and ladders: the server rolls, ladders lift, snakes drop, you need the exact number for 100, turns rotate', () => {
  const s = startN('snakes', 3);
  const m = s.mg as G.SnakesState;
  assert.equal(errOf(act(s, 1, { a: 'roll' })), 'not_your_turn');
  okOut(act(s, 0, { a: 'roll' }, T0 + 1, diceSeq(4))); // 0 -> 4 = ladder to 14
  assert.equal(m.pos[0], 14); assert.equal(m.last!.via, 'ladder'); assert.equal(s.turn, 1);
  m.pos[1] = 11;
  okOut(act(s, 1, { a: 'roll' }, T0 + 2, diceSeq(6))); // 11 + 6 = 17 = snake to 7
  assert.equal(m.pos[1], 7); assert.equal(m.last!.via, 'snake');
  m.pos[2] = 97;
  okOut(act(s, 2, { a: 'roll' }, T0 + 3, diceSeq(5))); // 97 + 5 = 102: too many, stay
  assert.equal(m.pos[2], 97); assert.ok(m.last!.stay);
  assert.equal(s.turn, 0);
  m.pos[0] = 96;
  const win = okOut(act(s, 0, { a: 'roll' }, T0 + 4, diceSeq(4)));
  assert.ok(win.finished); assert.equal(s.winner, 0);
});

test('snakes and ladders: a player who is too slow is rolled for by the server', () => {
  const s = startN('snakes', 2);
  const m = s.mg as G.SnakesState;
  assert.equal(G.miniDeadline(s), m.endAt);
  assert.equal(G.miniTick(s, m.endAt - 1).changed, false);
  assert.ok(G.miniTick(s, m.endAt, diceSeq(2)).changed);
  assert.equal(m.pos[0], 2); assert.equal(s.turn, 1);
});

// ------------------------------------------------------------------ Ludo

test('ludo: a 6 brings a token out; other numbers with all tokens at home pass the turn; a 6 rolls again; three 6s lose the turn', () => {
  const s = startN('ludo', 2);
  const m = s.mg as G.LudoState;
  assert.equal(errOf(act(s, 1, { a: 'roll' })), 'not_your_turn');
  assert.equal(errOf(act(s, 0, { a: 'move', token: 0 })), 'roll_first');
  const pass = okOut(act(s, 0, { a: 'roll' }, T0 + 1, diceSeq(3)));
  assert.ok(pass.events.some((e) => e.kind === 'ludo_pass'));
  assert.equal(s.turn, 1);
  // seat 1: a 6 -> several tokens could come out: it must choose
  const r = okOut(act(s, 1, { a: 'roll' }, T0 + 2, diceSeq(6)));
  assert.equal(m.stage, 'move'); assert.deepEqual(m.legal, [0, 1, 2, 3]);
  assert.deepEqual((G.miniView(s, 0, T0) as any).legal, [], 'only the player to move sees the legal tokens');
  assert.equal(errOf(act(s, 1, { a: 'move', token: 9 })), 'invalid_move');
  okOut(act(s, 1, { a: 'move', token: 2 }));
  assert.equal(m.tokens[1][2], 0);
  assert.equal(s.turn, 1, 'a six: roll again');
  assert.equal(m.stage, 'roll');
  void r;
  // 6, 6 -> third six in a row loses the turn
  okOut(act(s, 1, { a: 'roll' }, T0 + 3, diceSeq(6))); okOut(act(s, 1, { a: 'move', token: 0 }));
  const lost = okOut(act(s, 1, { a: 'roll' }, T0 + 4, diceSeq(6)));
  assert.ok(lost.events.some((e) => e.kind === 'ludo_pass' && e.why === 'sixes'));
  assert.equal(s.turn, 0);
});

test('ludo: with one possible move the server plays it; captures send tokens home except on safe squares; exact number needed to finish', () => {
  const s = startN('ludo', 2); // seat 0 starts at 0, seat 1 starts at 26
  const m = s.mg as G.LudoState;
  m.tokens[0] = [10, -1, -1, -1];   // seat 0 token on track position 10 (cell 10)
  m.tokens[1] = [-1, -1, -1, -1];
  m.tokens[1][0] = 36;              // seat 1: p = 36 -> cell (26 + 36) % 52 = 10, same cell as seat 0's token (10 is not a safe cell)
  assert.ok(!G.LUDO.SAFE.includes(10));
  // seat 1 rolls 1: ... p 36 -> 37 (cell 11). Instead seat 0 lands on seat 1: move seat 0 token from 6 to 10 with a 4
  m.tokens[0][0] = 6;
  const r = okOut(act(s, 0, { a: 'roll' }, T0 + 1, diceSeq(4))); // the only legal move (others in the yard need a 6): auto-played
  assert.equal(m.tokens[0][0], 10);
  assert.deepEqual(m.tokens[1][0], -1, 'captured: back to the yard');
  assert.ok(r.events.some((e) => e.kind === 'ludo_move' && e.captured === 1));
  // safe square: no capture
  s.turn = 0; m.stage = 'roll'; m.sixes = 0; m.dice = null;
  m.tokens[0] = [4, -1, -1, -1]; m.tokens[1] = [-1, -1, -1, -1];
  m.tokens[1][0] = 34; // cell (26 + 34) % 52 = 8, a safe star square
  okOut(act(s, 0, { a: 'roll' }, T0 + 2, diceSeq(4))); // seat 0: 4 + 4 = 8 = safe cell
  assert.equal(m.tokens[0][0], 8); assert.equal(m.tokens[1][0], 34, 'not captured on a safe square');
  // exact finish
  s.turn = 0; m.stage = 'roll'; m.sixes = 0;
  m.tokens[0] = [54, 56, 56, 56];
  const pass = okOut(act(s, 0, { a: 'roll' }, T0 + 3, diceSeq(5))); // 54 + 5 > 56: no move
  assert.ok(pass.events.some((e) => e.kind === 'ludo_pass'));
  s.turn = 0; m.stage = 'roll';
  const win = okOut(act(s, 0, { a: 'roll' }, T0 + 4, diceSeq(2)));
  assert.ok(win.finished); assert.equal(s.winner, 0);
});

test('ludo: a slow player is played by the server', () => {
  const s = startN('ludo', 3);
  const m = s.mg as G.LudoState;
  assert.equal(G.miniDeadline(s), m.endAt);
  assert.equal(G.miniTick(s, m.endAt - 1).changed, false);
  const t = G.miniTick(s, m.endAt, diceSeq(2)); // nothing can move with a 2: the turn passes
  assert.ok(t.changed); assert.equal(s.turn, 1);
  const t2 = G.miniTick(s, m.endAt, diceSeq(6)); // seat 1 is too slow and rolls a 6: several tokens could move, so it waits for a choice
  assert.ok(t2.changed); assert.equal(m.stage, 'move');
  const t3 = G.miniTick(s, m.endAt, diceSeq(6)); // still too slow: the first possible move is played
  assert.ok(t3.changed);
  assert.ok(m.tokens[1].includes(0));
  assert.equal(s.turn, 1, 'it was a six: seat 1 rolls again');
});

test('the four classic games work for 2, 3 and 4 players', () => {
  for (const game of ['npat', 'cricket', 'snakes', 'ludo'] as G.GameId[]) for (const n of [2, 3, 4]) {
    const s = startN(game, n);
    for (let seat = 0; seat < n; seat++) JSON.stringify(G.miniView(s, seat, T0));
    assert.equal(G.miniTick(s, T0).changed, false);
  }
});
