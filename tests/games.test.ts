// Rules of the mini games (pure engine tests: no network, no Durable Object).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/game/engine';
import * as G from '../src/game/games';
import { DEFAULT_SETTINGS } from '../src/game/settings';

const g = (id: string, nickname: string) => ({ id, nickname, avatar: 'fox' });
const T0 = 5_000_000;

/** A started mini game. `rand` 0 => seat 0 starts / first word-list entry. */
function start(game: G.GameId, rand: () => number = () => 0) {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm1', creator: g('a', 'Alice'), settings: { ...DEFAULT_SETTINGS }, now: T0, game });
  assert.ok(E.joinRoom(s, g('b', 'Bob'), T0).ok);
  E.setReady(s, 0, true, T0);
  G.startMini(s, T0, rand);
  return s;
}
const act = (s: E.RoomState, seat: number, msg: object, now = T0 + 1) => G.miniAction(s, seat, msg as any, now);
const okOut = (r: ReturnType<typeof act>) => { assert.ok(!('ok' in r), `expected success, got ${JSON.stringify(r)}`); return r as G.MiniOutcome; };
const errOf = (r: ReturnType<typeof act>) => { assert.ok('ok' in r && r.ok === false, 'expected a failure'); return (r as any).code as string; };

// ------------------------------------------------------------------ lobby / dispatch

test('a mini-game room skips the secret-word step: both ready => playing', () => {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm', creator: g('a', 'Alice'), settings: { ...DEFAULT_SETTINGS }, now: T0, game: 'connect4' });
  E.joinRoom(s, g('b', 'Bob'), T0);
  assert.equal(E.setReady(s, 0, true, T0).ok && (E.setReady(s, 0, true, T0) as any).started, false);
  const r = E.setReady(s, 1, true, T0);
  assert.ok(r.ok && r.started);
  assert.equal(s.phase, 'playing');
  assert.equal(s.mg?.kind, 'connect4');
});

test('WordDuel actions are refused in mini-game rooms and mini actions in WordDuel rooms', () => {
  const s = start('connect4');
  assert.equal((E.guess(s, 0, 'A', T0) as any).code, 'wrong_game');
  assert.equal((E.submitWord(s, 0, 'HELLO', T0) as any).code, 'wrong_game');
  assert.equal((E.requestHint(s, 0, 'synonym', T0, 'x') as any).code, 'wrong_game');
  const w = E.createRoom({ code: 'ABC234', matchId: 'm', creator: g('a', 'Alice'), settings: { ...DEFAULT_SETTINGS }, now: T0 });
  assert.equal(errOf(G.miniAction(w, 0, { a: 'drop', col: 0 }, T0)), 'wrong_game');
});

test('snapshots carry the game and a personalised mini view; unknown game ids are rejected', () => {
  const s = start('draw');
  const snap = E.snapshotFor(s, 0, [true, true], T0) as any;
  assert.equal(snap.game, 'draw');
  assert.equal(snap.mini.kind, 'draw');
  assert.ok(G.isGameId('tug') && !G.isGameId('poker') && !G.isGameId(undefined));
});

// ------------------------------------------------------------------ Connect Four

test('connect four: pieces fall to the bottom, turns alternate, wrong turn and full columns are refused', () => {
  const s = start('connect4');
  assert.equal(s.turn, 0);
  assert.equal(errOf(act(s, 1, { a: 'drop', col: 0 })), 'not_your_turn');
  okOut(act(s, 0, { a: 'drop', col: 3 }));
  const m = s.mg as G.C4State;
  assert.equal(m.board[5 * 7 + 3], 1, 'lands on the bottom row');
  assert.equal(s.turn, 1);
  okOut(act(s, 1, { a: 'drop', col: 3 }));
  assert.equal(m.board[4 * 7 + 3], 2, 'stacks on top');
  for (const bad of [-1, 7, 1.5, '2', null]) assert.equal(errOf(act(s, 0, { a: 'drop', col: bad })), 'invalid_move');
  // fill column 0 with alternating moves
  for (let i = 0; i < 6; i++) okOut(act(s, s.turn, { a: 'drop', col: 0 }));
  if (s.phase === 'playing') assert.equal(errOf(act(s, s.turn, { a: 'drop', col: 0 })), 'column_full');
});

test('connect four: horizontal, vertical and both diagonals win; the winning cells are reported', () => {
  const play = (moves: [number, number][]) => { // [seat, col]
    const s = start('connect4');
    let last: G.MiniOutcome | null = null;
    for (const [seat, col] of moves) { s.turn = seat; last = okOut(act(s, seat, { a: 'drop', col })); }
    return { s, last: last! };
  };
  const horiz = play([[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2], [0, 3]]);
  assert.ok(horiz.last.finished && horiz.s.winner === 0 && (horiz.s.mg as G.C4State).win!.length >= 4);
  const vert = play([[0, 4], [1, 5], [0, 4], [1, 5], [0, 4], [1, 5], [0, 4]]);
  assert.ok(vert.last.finished && vert.s.winner === 0);
  // diagonal "/" for seat 0: (r5,c0) (r4,c1) (r3,c2) (r2,c3)
  const diag = play([[0, 0], [1, 1], [0, 1], [1, 2], [1, 2], [0, 2], [0, 3], [1, 3], [1, 3], [0, 3]]);
  assert.ok(diag.last.finished && diag.s.winner === 0, 'rising diagonal');
  // falling diagonal "\\": (r2,c0) (r3,c1) (r4,c2) (r5,c3), checked from any of its cells
  const board = new Array(42).fill(0);
  for (const [r, c] of [[2, 0], [3, 1], [4, 2], [5, 3]]) board[r * 7 + c] = 1;
  for (const [r, c] of [[2, 0], [3, 1], [4, 2], [5, 3]]) assert.equal(G.c4Winner(board, r * 7 + c)?.length, 4, `from (${r},${c})`);
  assert.equal(G.c4Winner([1, 1, 1, 0, 0, 0, 0, ...new Array(35).fill(0)], 0), null, 'three in a row is not a win');
});

test('connect four: a full board without a line is a draw; after the end no more moves', () => {
  const s = start('connect4');
  const m = s.mg as G.C4State;
  // a known drawn pattern: columns filled in blocks that never make four
  const pattern = [1, 2, 1, 2, 1, 2];
  const flip = [2, 1, 2, 1, 2, 1];
  const cols = [pattern, pattern, flip, flip, pattern, pattern, flip];
  for (let c = 0; c < 7; c++) for (let r = 0; r < 6; r++) m.board[(5 - r) * 7 + c] = cols[c][r];
  m.board[0 * 7 + 6] = 0; m.moves = 41; // leave one cell, then fill it
  s.turn = 1;
  const r = okOut(act(s, 1, { a: 'drop', col: 6 }));
  assert.ok(r.finished && s.winner === null && s.phase === 'finished');
  assert.equal(errOf(act(s, 0, { a: 'drop', col: 0 })), 'match_over');
});

// ------------------------------------------------------------------ Word Chain

test('word chain: first word must start with the shown letter, then each word with the previous last letter', () => {
  const s = start('chain');
  const m = s.mg as G.ChainState;
  const need = m.need;
  assert.equal(errOf(act(s, 1, { a: 'word', word: 'whatever' })), 'not_your_turn');
  const wrongStart = need === 'T' ? 'apple' : 'tiger';
  assert.equal(errOf(act(s, 0, { a: 'word', word: wrongStart })), 'wrong_letter');
  const first = `${need}ARE`;
  okOut(act(s, 0, { a: 'word', word: first.toLowerCase() }));
  assert.equal(m.need, 'E');
  assert.equal(s.turn, 1);
  assert.equal(errOf(act(s, 1, { a: 'word', word: 'tree' })), 'wrong_letter');
  okOut(act(s, 1, { a: 'word', word: 'elephant' }));
  assert.equal(m.need, 'T');
  assert.equal(m.words.length, 2);
});

test('word chain validation: letters only, 3+ letters, vowel, no triple letters, no repeats', () => {
  const need = 'A';
  const used = ['APPLE'];
  for (const [w, code] of [['ab', 'invalid_word'], ['a1b', 'invalid_word'], ['a b', 'invalid_word'], ['', 'invalid_word'], ['apple', 'word_used'], ['bcd', 'wrong_letter'], ['arrrg', 'invalid_word'], [5, 'invalid_word']] as const) {
    const r = G.validateChainWord(w, need, used);
    assert.ok(!r.ok && r.code === code, `${String(w)} -> ${code}, got ${JSON.stringify(r)}`);
  }
  assert.ok(G.validateChainWord('  Orange ', 'O', used).ok);
});

test('word chain: running out of time loses, the limit shrinks as the chain grows, giving up concedes', () => {
  const s = start('chain');
  const m = s.mg as G.ChainState;
  assert.equal(G.chainLimitMs(0), 45_000);
  assert.ok(G.chainLimitMs(30) < G.chainLimitMs(3) && G.chainLimitMs(500) === G.CHAIN.MIN_MS);
  assert.equal(G.miniTick(s, m.deadline - 1).changed, false);
  assert.equal(G.miniDeadline(s), m.deadline);
  const t = G.miniTick(s, m.deadline + 1);
  assert.ok(t.finished && s.phase === 'finished' && s.winner === 1, 'seat 0 was to move and timed out');
  assert.match(s.mg!.summary!, /ran out of time/);

  const s2 = start('chain');
  const r = okOut(act(s2, 0, { a: 'giveup' }));
  assert.ok(r.finished && s2.winner === 1);
  const s3 = start('chain');
  const late = okOut(act(s3, 0, { a: 'word', word: `${(s3.mg as G.ChainState).need}ARE` }, (s3.mg as G.ChainState).deadline + 5));
  assert.ok(late.finished && s3.winner === 1, 'a word that arrives after the deadline does not count');
});

// ------------------------------------------------------------------ Tug of War

test('tug of war: taps before the countdown ends are ignored; taps move the rope toward the tapper', () => {
  const s = start('tug');
  const m = s.mg as G.TugState;
  assert.equal(s.turn, -1);
  assert.equal(okOut(act(s, 0, { a: 'taps', n: 5 }, m.startAt - 10)).light, undefined);
  assert.equal(m.pos, 0);
  const r = okOut(act(s, 0, { a: 'taps', n: 4 }, m.startAt + 500));
  assert.ok(r.light && m.pos === 4 && m.taps[0] === 4);
  okOut(act(s, 1, { a: 'taps', n: 3 }, m.startAt + 600));
  assert.equal(m.pos, 1);
});

test('tug of war: tap rate is capped, bad batches are refused', () => {
  const s = start('tug');
  const m = s.mg as G.TugState;
  for (const n of [0, -1, 1.5, 13, '5', null]) assert.equal(errOf(act(s, 0, { a: 'taps', n }, m.startAt + 100)), 'invalid_taps');
  // 1 second in, at most 12 taps/s + 3 slack => 15, even if a script sends far more
  for (let i = 0; i < 10; i++) act(s, 0, { a: 'taps', n: 12 }, m.startAt + 1000);
  assert.ok(m.taps[0] <= 15, `capped, got ${m.taps[0]}`);
});

test('tug of war: pulling the rope to the end wins the round; first to two rounds wins the match', () => {
  const s = start('tug');
  let m = s.mg as G.TugState;
  let t = m.startAt + 10_000;
  const pull = (seat: number) => { // legit pace: 10 taps every ~1s
    for (let i = 0; i < 40 && s.phase === 'playing' && (s.mg as G.TugState).wins[seat] === m.wins[seat]; i++) { t += 1000; act(s, seat, { a: 'taps', n: 12 }, Math.min(t, (s.mg as G.TugState).endAt - 1)); }
  };
  void pull;
  // simpler: set the rope next to the edge and tap once
  m.pos = G.TUG.WIN_POS - 1;
  const r1 = okOut(act(s, 0, { a: 'taps', n: 2 }, m.startAt + 1000));
  assert.equal(r1.finished, false);
  assert.deepEqual((s.mg as G.TugState).wins, [1, 0]);
  assert.equal((s.mg as G.TugState).round, 2);
  assert.equal((s.mg as G.TugState).pos, 0, 'rope resets for the next round');
  m = s.mg as G.TugState;
  m.pos = G.TUG.WIN_POS - 1;
  const r2 = okOut(act(s, 0, { a: 'taps', n: 2 }, m.startAt + 1000));
  assert.ok(r2.finished && s.winner === 0 && s.phase === 'finished');
  assert.match(s.mg!.summary!, /Alice wins/);
});

test('tug of war: when the time is up the player ahead wins the round; an even rope is a tie round', () => {
  const s = start('tug');
  const m = s.mg as G.TugState;
  m.pos = -3;
  const r = G.miniTick(s, m.endAt);
  assert.ok(r.changed);
  assert.deepEqual((s.mg as G.TugState).wins, [0, 1]);
  const m2 = s.mg as G.TugState;
  assert.equal(G.miniTick(s, m2.endAt - 1).changed, false);
  G.miniTick(s, m2.endAt); // tie round
  assert.deepEqual((s.mg as G.TugState).wins, [0, 1]);
  const m3 = s.mg as G.TugState;
  assert.equal(m3.round, 3);
  m3.pos = 2;
  const end = G.miniTick(s, m3.endAt);
  assert.ok(end.finished, 'three rounds played: the match ends');
  assert.deepEqual(s.mg && (s.mg as G.TugState).wins, [1, 1]);
  assert.equal(s.winner, null, '1-1 is a draw');
});

// ------------------------------------------------------------------ Draw and Guess

test('draw and guess: only the drawer sees the word; the guesser sees its shape until the reveal', () => {
  const s = start('draw');
  const m = s.mg as G.DrawState;
  const drawerView = G.miniView(s, m.drawer, T0) as any;
  const guesserView = G.miniView(s, 1 - m.drawer, T0) as any;
  assert.equal(drawerView.word, m.word);
  assert.equal(guesserView.word, null);
  assert.ok(!JSON.stringify(E.snapshotFor(s, 1 - m.drawer, [true, true], T0)).toLowerCase().includes(`"${m.word}"`), 'the secret word is absent from the guesser snapshot');
  assert.match(guesserView.shape, /^[_ ]+$/);
});

test('draw and guess: strokes are validated, merged by id, relayed to the guesser only, and capped', () => {
  const s = start('draw');
  const m = s.mg as G.DrawState;
  const d = m.drawer, o = 1 - d;
  assert.equal(errOf(act(s, o, { a: 'stroke', id: 'a', c: 0, w: 0, pts: [1, 1, 2, 2] })), 'not_drawer');
  const r = okOut(act(s, d, { a: 'stroke', id: 'a', c: 1, w: 1, pts: [10, 10, 20, 20] }));
  assert.equal(r.relay?.to, o);
  assert.equal(r.changed, false);
  okOut(act(s, d, { a: 'stroke', id: 'a', c: 1, w: 1, pts: [30, 30.4, 5000, -5] }));
  assert.equal(m.strokes.length, 1, 'same id continues the same stroke');
  assert.deepEqual(m.strokes[0].pts, [10, 10, 20, 20, 30, 30, 1000, 0], 'coordinates are clamped to the canvas');
  for (const bad of [{ id: '', c: 0, w: 0, pts: [1, 1] }, { id: 'x', c: 9, w: 0, pts: [1, 1] }, { id: 'x', c: 0, w: 5, pts: [1, 1] }, { id: 'x', c: 0, w: 0, pts: [1] }, { id: 'x', c: 0, w: 0, pts: [1, 'a'] }, { id: 'x', c: 0, w: 0, pts: new Array(G.DRAW.MAX_CHUNK * 2 + 2).fill(1) }])
    assert.equal(errOf(act(s, d, { a: 'stroke', ...bad })), 'invalid_stroke');
  okOut(act(s, d, { a: 'undo' }));
  assert.equal(m.strokes.length, 0);
  okOut(act(s, d, { a: 'stroke', id: 'b', c: 0, w: 0, pts: [1, 1] }));
  okOut(act(s, d, { a: 'clear' }));
  assert.equal(m.strokes.length, 0);
  assert.equal(m.points, 0);
  m.points = G.DRAW.MAX_POINTS - 1;
  assert.equal(errOf(act(s, d, { a: 'stroke', id: 'c', c: 0, w: 0, pts: [1, 1, 2, 2] })), 'drawing_full');
});

test('draw and guess: a correct guess (any case/spacing) scores both players; wrong guesses are listed; the drawer cannot guess', () => {
  const s = start('draw');
  const m = s.mg as G.DrawState;
  const d = m.drawer, o = 1 - d;
  assert.equal(errOf(act(s, d, { a: 'guess', text: m.word })), 'not_guesser');
  okOut(act(s, o, { a: 'guess', text: 'definitely-not' }));
  assert.equal(m.guesses.length, 1);
  assert.equal(errOf(act(s, o, { a: 'guess', text: '   ' })), 'invalid_guess');
  const r = okOut(act(s, o, { a: 'guess', text: `  ${m.word.toUpperCase().split('').join(' ')} ` }, T0 + 10_000));
  assert.ok(r.changed && m.stage === 'reveal');
  assert.ok(m.scores[o] >= 100 && m.scores[d] >= 60, JSON.stringify(m.scores));
  assert.equal(m.last?.solved, true);
  assert.equal((G.miniView(s, o, T0) as any).word, m.word, 'the word is revealed to both after the round');
});

test('draw and guess: timeouts reveal the word, rounds alternate drawers, four rounds end the match with the higher score winning', () => {
  const s = start('draw');
  let m = s.mg as G.DrawState;
  const firstDrawer = m.drawer;
  const seen = new Set<string>([m.word]);
  let now = T0;
  for (let round = 1; round <= G.DRAW.ROUNDS; round++) {
    m = s.mg as G.DrawState;
    assert.equal(m.round, round);
    assert.equal(m.drawer, round % 2 === 1 ? firstDrawer : 1 - firstDrawer);
    assert.equal(s.turn, m.drawer);
    if (round === 1) { // solved by the guesser: gets the points
      okOut(act(s, 1 - m.drawer, { a: 'guess', text: m.word }, now + 1000));
    } else {
      now = m.endAt;
      const t = G.miniTick(s, now);
      assert.ok(t.changed && (s.mg as G.DrawState).last?.solved === false);
    }
    assert.equal((s.mg as G.DrawState).stage, 'reveal');
    now = (s.mg as G.DrawState).revealUntil;
    G.miniTick(s, now);
    if (s.phase === 'playing') { const w = (s.mg as G.DrawState).word; assert.ok(!seen.has(w), 'words do not repeat'); seen.add(w); }
  }
  assert.equal(s.phase, 'finished');
  assert.ok(s.winner === 0 || s.winner === 1);
  assert.match(s.mg!.summary!, /wins/);
});

test('draw and guess: the drawer may skip the word once per round', () => {
  const s = start('draw');
  const m = s.mg as G.DrawState;
  const before = m.word;
  okOut(act(s, m.drawer, { a: 'skip' }));
  assert.notEqual(m.word, before);
  assert.equal(errOf(act(s, m.drawer, { a: 'skip' })), 'skip_used');
  assert.equal(errOf(act(s, 1 - m.drawer, { a: 'skip' })), 'not_drawer');
});

// ------------------------------------------------------------------ rematch

test('rematch restarts any mini game from scratch when both players ask', () => {
  const s = start('connect4');
  okOut(act(s, 0, { a: 'drop', col: 0 }));
  s.phase = 'finished'; s.winner = 0;
  assert.equal((E.playAgain(s, 0, 'm2', T0 + 5) as any).restarted, false);
  const r = E.playAgain(s, 1, 'm2', T0 + 6);
  assert.ok(r.ok && r.restarted);
  assert.equal(s.phase, 'playing');
  assert.equal(s.matchId, 'm2');
  assert.equal((s.mg as G.C4State).moves, 0);
  assert.equal(s.winner, null);
});

// ------------------------------------------------------------------ fixes: tug length, hints, relaxed timers

test('tug of war: the rope is long, a handful of taps no longer wins a round', () => {
  assert.ok(G.TUG.WIN_POS >= 60, 'many taps are needed to drag the rope over');
  const s = start('tug');
  const m = s.mg as G.TugState;
  okOut(act(s, 0, { a: 'taps', n: 12 }, m.startAt + 1000));
  okOut(act(s, 0, { a: 'taps', n: 12 }, m.startAt + 2000));
  assert.equal(m.round, 1, '24 taps do not end the round');
  assert.deepEqual(m.wins, [0, 0]);
});

test('timers are relaxed: draw rounds last 2 minutes and the chain starts at 45 seconds', () => {
  assert.equal(G.DRAW.ROUND_MS, 120_000);
  assert.equal(G.chainLimitMs(0), 45_000);
  assert.ok(G.chainLimitMs(10_000) >= 20_000);
});

test('word chain hints: every letter has hint words, hints are private, limited to 2 per game, only on your turn', () => {
  for (const L of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const words = G.CHAIN_HINT_WORDS[L];
    assert.ok(words && words.length >= 3, `hint words for ${L}`);
    for (const w of words) assert.ok(G.validateChainWord(w, L, []).ok, `${w} is a valid chain word`);
    const h = G.chainHint(L, [], 1, () => 0)!;
    assert.ok(h.startsWith(L) && h.includes('_'), 'a partial word, never the full word');
  }
  const s = start('chain');
  const m = s.mg as G.ChainState;
  const me = s.turn, other = 1 - me;
  assert.equal(errOf(act(s, other, { a: 'hint' })), 'not_your_turn');
  const r = okOut(act(s, me, { a: 'hint' }));
  assert.ok(r.changed);
  const mine = G.miniView(s, me, T0 + 1) as any, theirs = G.miniView(s, other, T0 + 1) as any;
  assert.ok(mine.hint && mine.hint.startsWith(m.need), 'the asker sees the hint');
  assert.equal(theirs.hint, null, 'the opponent never sees it');
  assert.equal(mine.hintsLeft, 1);
  okOut(act(s, me, { a: 'hint' }));
  assert.equal(errOf(act(s, me, { a: 'hint' })), 'no_hints_left');
  okOut(act(s, me, { a: 'word', word: `${m.need}ARE` }));
  assert.equal((G.miniView(s, me, T0 + 2) as any).hint, null, 'the hint disappears once the turn is played');
  assert.equal((G.miniView(s, me, T0 + 2) as any).hintsLeft, 0);
});

test('draw and guess hints: the guesser asks, the drawer decides, one per word, no leaking the word', () => {
  const s = start('draw');
  const m = s.mg as G.DrawState;
  const d = m.drawer, o = 1 - d;
  assert.equal(errOf(act(s, d, { a: 'hint_ask' })), 'not_guesser');
  assert.equal(errOf(act(s, d, { a: 'hint_give', text: 'x' })), 'no_request');
  okOut(act(s, o, { a: 'hint_ask' }));
  assert.equal(errOf(act(s, o, { a: 'hint_ask' })), 'hint_pending');
  assert.equal(errOf(act(s, o, { a: 'hint_give', text: 'x' })), 'not_drawer');
  assert.equal(errOf(act(s, d, { a: 'hint_give', text: `it is a ${m.word}` })), 'hint_leaks');
  // declining gives the hint back
  okOut(act(s, d, { a: 'hint_decline' }));
  assert.equal((G.miniView(s, o, T0) as any).hint.status, 'none');
  okOut(act(s, o, { a: 'hint_ask' }));
  okOut(act(s, d, { a: 'hint_give', text: 'you can see it outside' }));
  assert.equal((G.miniView(s, o, T0) as any).hint.text, 'you can see it outside');
  assert.equal(errOf(act(s, o, { a: 'hint_ask' })), 'hint_used');
  // a hinted correct guess scores a little less
  const r = okOut(act(s, o, { a: 'guess', text: m.word }, T0 + 10_000));
  assert.ok(r.changed && m.last?.solved);
  assert.equal(m.last!.gain[o], 100 + Math.ceil((m.endAt - (T0 + 10_000)) / 1000) - G.DRAW.HINT_PENALTY);
});

test('draw and guess hints: revealing a letter shows exactly one letter in the guesser shape', () => {
  const s = start('draw');
  const m = s.mg as G.DrawState;
  const d = m.drawer, o = 1 - d;
  okOut(act(s, o, { a: 'hint_ask' }));
  okOut(act(s, d, { a: 'hint_give', letter: true }));
  const shape = (G.miniView(s, o, T0) as any).shape as string;
  const shown = [...shape].filter((c) => c !== '_' && c !== ' ');
  assert.equal(shown.length, 1);
  assert.ok(m.word.includes(shown[0]));
  assert.equal(shape.length, m.word.length);
});

test('draw and guess hints reset for the next round and after a skipped word', () => {
  const s = start('draw');
  const m = s.mg as G.DrawState;
  okOut(act(s, 1 - m.drawer, { a: 'hint_ask' }));
  okOut(act(s, m.drawer, { a: 'skip' }));
  assert.equal(m.hint.status, 'none');
});
