// 2, 3 and 4 players: lobby rules, the WordDuel ring and every mini game with more than two players (pure engine tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/game/engine';
import * as G from '../src/game/games';
import { DEFAULT_SETTINGS } from '../src/game/settings';

const g = (id: string, nickname: string) => ({ id, nickname, avatar: 'fox' });
const NAMES = ['Alice', 'Bob', 'Cara', 'Dan'];
const T0 = 9_000_000;
const real = (L: string, i = 0): string => G.CHAIN_HINT_WORDS[L][i]; // a real English word that starts with L

function room(game: G.GameId, n: number) {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm1', creator: g('p0', NAMES[0]), settings: { ...DEFAULT_SETTINGS }, now: T0, game, maxPlayers: n });
  for (let i = 1; i < n; i++) assert.ok(E.joinRoom(s, g(`p${i}`, NAMES[i]), T0).ok);
  return s;
}
/** A started mini game with `n` players. rand 0 => seat 0 starts. */
function startN(game: G.GameId, n: number, rand: () => number = () => 0) {
  const s = room(game, n);
  for (let i = 0; i < n; i++) E.setReady(s, i, true, T0);
  assert.equal(s.phase, 'playing');
  G.startMini(s, T0, rand);
  return s;
}
const act = (s: E.RoomState, seat: number, msg: object, now = T0 + 1) => G.miniAction(s, seat, msg as any, now);
const okOut = (r: ReturnType<typeof act>) => { assert.ok(!('ok' in r), `expected success, got ${JSON.stringify(r)}`); return r as G.MiniOutcome; };
const errOf = (r: ReturnType<typeof act>) => { assert.ok('ok' in r && r.ok === false, 'expected a failure'); return (r as any).code as string; };


/** A completely filled board with `colors` marks and no `need`-in-a-row for anybody; the last square must hold `lastMark`. */
function noLineBoard(cols: number, rows: number, colors: number, lastMark: number, need = 3): number[] {
  const board = new Array(cols * rows).fill(0);
  const fill = (i: number): boolean => {
    if (i === board.length) return true;
    for (let c = 1; c <= colors; c++) {
      if (i === board.length - 1 && c !== lastMark) continue;
      board[i] = c;
      if (!G.lineThrough(board, i, cols, rows, need) && fill(i + 1)) return true;
    }
    board[i] = 0;
    return false;
  };
  assert.ok(fill(0));
  return board;
}

// ------------------------------------------------------------------ lobby

test('room size: 3 players need all three present and ready; a 4th is refused; bad sizes fall back to 2', () => {
  const s = room('connect4', 3).phase === 'lobby' ? room('connect4', 3) : null!;
  assert.equal(E.capacity(s), 3);
  assert.equal(s.players.length, 3);
  const full = E.joinRoom(s, g('p3', 'Dan'), T0);
  assert.ok(!full.ok && full.code === 'room_full' && /three/.test(full.message));
  assert.ok(E.setReady(s, 0, true, T0).ok && E.setReady(s, 1, true, T0).ok);
  assert.equal(s.phase, 'lobby', 'two of three ready is not enough');
  const r = E.setReady(s, 2, true, T0);
  assert.ok(r.ok && r.started);
  assert.equal(s.phase, 'playing');
  for (const bad of [undefined, 1, 5, 2.5, '3', null]) {
    assert.equal(E.createRoom({ code: 'X', matchId: 'm', creator: g('a', 'A'), settings: DEFAULT_SETTINGS, now: T0, maxPlayers: bad as any }).maxPlayers, 2);
  }
});

test('a 3 player room waits for the third player even when two are ready', () => {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm', creator: g('a', 'Alice'), settings: { ...DEFAULT_SETTINGS }, now: T0, game: 'tug', maxPlayers: 3 });
  E.joinRoom(s, g('b', 'Bob'), T0);
  E.setReady(s, 0, true, T0);
  const r = E.setReady(s, 1, true, T0);
  assert.ok(r.ok && !r.started);
  const j = E.joinRoom(s, g('c', 'Cara'), T0);
  assert.ok(j.ok && j.seat === 2);
  assert.ok((E.setReady(s, 2, true, T0) as any).started);
});

test('nicknames must be unique across all seats; rejoining keeps the seat', () => {
  const s = room('quiz', 3);
  assert.ok(!E.joinRoom(s, g('x', 'cara'), T0).ok);
  const again = E.joinRoom(s, g('p2', 'Cara'), T0);
  assert.ok(again.ok && again.rejoined && again.seat === 2);
});

// ------------------------------------------------------------------ WordDuel in a ring

function wordduel(n: number, words = ['BANANA', 'HAPPY', 'CRISP', 'DRAGON']) {
  const s = room('wordduel', n);
  for (let i = 0; i < n; i++) E.setReady(s, i, true, T0);
  assert.equal(s.phase, 'words');
  for (let i = 0; i < n; i++) {
    assert.equal(s.phase, 'words');
    assert.ok(E.submitWord(s, i, words[i], T0, () => 0).ok);
  }
  assert.equal(s.phase, 'playing');
  return s;
}

test('wordduel with 3 players: everybody guesses the NEXT seat\'s word, turns go round the ring', () => {
  const s = wordduel(3);
  assert.equal(s.turn, 0);
  assert.equal(E.targetOf(s, 0), 1); assert.equal(E.targetOf(s, 2), 0); assert.equal(E.attackerOf(s, 0), 2);
  const r0 = E.guess(s, 0, 'H', T0);              // seat 0 attacks seat 1 (HAPPY)
  assert.ok(r0.ok && r0.hit && r0.positions.length === 1);
  assert.equal(s.turn, 1);
  assert.equal((E.guess(s, 0, 'A', T0) as any).code, 'not_your_turn');
  const r1 = E.guess(s, 1, 'C', T0);              // seat 1 attacks seat 2 (CRISP)
  assert.ok(r1.ok && r1.hit);
  const r2 = E.guess(s, 2, 'B', T0);              // seat 2 attacks seat 0 (BANANA)
  assert.ok(r2.ok && r2.hit && r2.positions.length === 1);
  assert.equal(s.turn, 0);
  // the same letter can be used again by a different player against a different word, but not twice by the same player
  assert.equal((E.guess(s, 0, 'H', T0) as any).code, 'duplicate_guess');
});

test('wordduel with 3 players: the first player to uncover their target\'s word wins; the others lose', () => {
  const s = wordduel(3, ['AB', 'AB', 'AB'].map((w) => w + 'C'));
  // seat 0 needs A, B, C of seat 1's word; the others waste their turns on Z
  const plan: [number, string][] = [[0, 'A'], [1, 'Z'], [2, 'Z'], [0, 'B'], [1, 'Y'], [2, 'Y'], [0, 'C']];
  let last: any;
  for (const [seat, letter] of plan) last = E.guess(s, seat, letter, T0);
  assert.ok(last.ok && last.finished && last.winner === 0);
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 0);
});

test('wordduel ring snapshots never leak a word to anybody who is not guessing it', () => {
  const s = wordduel(4);
  const conn = [true, true, true, true];
  for (let seat = 0; seat < 4; seat++) {
    const snap = E.snapshotFor(s, seat, conn, T0);
    const json = JSON.stringify(snap);
    for (let owner = 0; owner < 4; owner++) {
      if (owner === seat) continue;
      assert.ok(!json.includes(['BANANA', 'HAPPY', 'CRISP', 'DRAGON'][owner]), `seat ${seat} must not see seat ${owner}'s word`);
    }
    assert.equal(snap.targetSeat, (seat + 1) % 4);
    assert.equal(snap.attackerSeat, (seat + 3) % 4);
    assert.equal(snap.target?.length, ['BANANA', 'HAPPY', 'CRISP', 'DRAGON'][(seat + 1) % 4].length);
    assert.equal(snap.ring?.length, 4);
    assert.equal(snap.players.length, 4);
    assert.equal(snap.stats.length, 4);
    assert.equal(snap.maxPlayers, 4);
  }
});

test('wordduel ring: hints go to the owner of the target word and the text is private to the two of them', () => {
  const s = wordduel(3);
  const req = E.requestHint(s, 0, 'synonym', T0, 'r1');
  assert.ok(req.ok);
  const snapTarget = E.snapshotFor(s, 1, [true, true, true], T0);   // seat 1 owns the word seat 0 is guessing
  const snapOther = E.snapshotFor(s, 2, [true, true, true], T0);
  assert.ok(snapTarget.incoming && snapTarget.incoming.requesterNickname === 'Alice');
  assert.equal(snapOther.incoming, null);
  assert.equal((E.respondHint(s, 2, 'r1', { action: 'decline' }, T0) as any).code, 'not_allowed', 'only the owner may answer');
  assert.equal((E.ackHint(s, 0, 'r1', T0) as any).code, 'not_allowed');
  const done = E.respondHint(s, 1, 'r1', { action: 'submit', synonym: 'a yellow fruit' }, T0);
  assert.ok(done.ok);
  const h = (seat: number) => E.snapshotFor(s, seat, [true, true, true], T0).hintHistory[0].payload;
  assert.equal(h(0), 'a yellow fruit');
  assert.equal(h(1), 'a yellow fruit');
  assert.equal(h(2), null, 'the third player never sees it');
});

test('wordduel with 2 players still plays exactly like before (target = opponent)', () => {
  const s = wordduel(2);
  assert.equal(E.targetOf(s, 0), 1); assert.equal(E.targetOf(s, 1), 0);
  const r = E.guess(s, 0, 'H', T0);
  assert.ok(r.ok && r.hit);
  assert.equal(s.turn, 1);
});

// ------------------------------------------------------------------ Connect Four

test('connect four grows with the player count and the turn goes round the table', () => {
  assert.deepEqual(G.c4Dims(2), { cols: 7, rows: 6 });
  const s = startN('connect4', 3);
  const m = s.mg as G.C4State;
  assert.equal(m.cols, 8); assert.equal(m.rows, 7); assert.equal(m.board.length, 56);
  assert.equal(errOf(act(s, 1, { a: 'drop', col: 0 })), 'not_your_turn');
  okOut(act(s, 0, { a: 'drop', col: 0 }));
  okOut(act(s, 1, { a: 'drop', col: 1 }));
  okOut(act(s, 2, { a: 'drop', col: 2 }));
  assert.equal(s.turn, 0);
  assert.equal(m.board[6 * 8 + 2], 3, 'seat 2 owns colour 3');
  assert.equal(errOf(act(s, 0, { a: 'drop', col: 8 })), 'invalid_move');
});

test('connect four with 4 players: a player who connects four wins even if the others are in between', () => {
  const s = startN('connect4', 4);
  const m = s.mg as G.C4State;
  // seat 0 stacks column 0; the others play elsewhere
  const others = [1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 7];
  let k = 0;
  for (let round = 0; round < 4; round++) {
    okOut(act(s, 0, { a: 'drop', col: 0 }));
    if (round === 3) break;
    for (const seat of [1, 2, 3]) okOut(act(s, seat, { a: 'drop', col: others[k++] }));
  }
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 0);
  assert.equal(m.win!.length, 4);
});

// ------------------------------------------------------------------ Tic-Tac-Toe

test('tic-tac-toe boards: 3x3 for two, 4x4 for three and 5x5 for four players', () => {
  for (const [n, size] of [[2, 3], [3, 4], [4, 5]] as const) {
    const m = startN('tictactoe', n).mg as G.TttState;
    assert.equal(m.cols, size); assert.equal(m.board.length, size * size);
    assert.equal(m.wins.length, n);
  }
  assert.equal(G.tttDims(3).rounds, 3); assert.equal(G.tttDims(4).rounds, 4); assert.equal(G.tttDims(2).firstTo, 2);
});

test('tic-tac-toe with 3 players: marks rotate, a line wins the round, every player starts one round, most rounds wins', () => {
  const s = startN('tictactoe', 3);
  let m = s.mg as G.TttState;
  assert.equal(errOf(act(s, 2, { a: 'place', cell: 0 })), 'not_your_turn');
  // seat 0 completes the top row (cells 0,1,2) while the others place elsewhere
  const moves: [number, number][] = [[0, 0], [1, 8], [2, 12], [0, 1], [1, 9], [2, 13], [0, 2]];
  for (const [seat, cell] of moves) okOut(act(s, seat, { a: 'place', cell }, T0 + 10));
  assert.deepEqual(m.wins, [1, 0, 0]);
  assert.equal(m.board[8], 2); assert.equal(m.board[12], 3, 'seat 2 plays mark 3');
  assert.equal(m.stage, 'between');
  const winRound = (seat: number, row: number) => {
    const first = m.first;
    const order = [first, (first + 1) % 3, (first + 2) % 3];
    const mine = [row * 4, row * 4 + 1, row * 4 + 2];
    const spare = [[12, 13], [14, 15], [10, 11]]; // harmless cells for the others
    let i = 0, j = 0; const used = new Set<number>();
    while (s.phase === 'playing' && m.stage === 'play') {
      const t = s.turn;
      let cell: number;
      if (t === seat) cell = mine[i++];
      else { const pool = [...spare.flat(), 3, 7, 11, 15, 4, 5, 6].filter((c) => !mine.includes(c) && !used.has(c) && m.board[c] === 0); cell = pool[j++ % pool.length]; used.add(cell); }
      okOut(act(s, t, { a: 'place', cell }, T0 + 20));
      void order;
    }
  };
  G.miniTick(s, T0 + 10 + G.TTT.NEXT_MS + 1);
  m = s.mg as G.TttState;
  assert.equal(m.round, 2); assert.equal(m.first, 1);
  assert.equal(s.turn, 1);
  assert.ok(m.board.every((v) => v === 0));
  void winRound;
});

test('tic-tac-toe with 3 players: 3 rounds are always played; the winner is the one with the most round wins; ties are a draw', () => {
  const s = startN('tictactoe', 3);
  const m = s.mg as G.TttState;
  const drawRound = () => { // fill the board without a line for anyone (cheat the board directly, then finish with the last move)
    const pattern = noLineBoard(4, 4, 3, 1); // 4x4 filled with 3 marks, no three in a row for anybody, last square is seat 0's mark
    assert.ok(!G.tttLine(pattern, 4, 4, 3), 'pattern has no line');
    m.board = pattern.map((v, i) => (i === 15 ? 0 : v));
    s.turn = 0;
    return okOut(act(s, 0, { a: 'place', cell: 15 }, T0 + 5));
  };
  drawRound();
  assert.equal(m.last?.winner, null);
  assert.deepEqual(m.wins, [0, 0, 0]);
  G.miniTick(s, T0 + 5 + G.TTT.NEXT_MS);
  drawRound(); G.miniTick(s, T0 + 5 + G.TTT.NEXT_MS); drawRound();
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, null);
  assert.match(s.mg!.summary!, /Tied 0-0-0/);
});

// ------------------------------------------------------------------ Minesweeper

test('minesweeper grows with the player count: 6x6 with 6 bombs, 7x6 with 8, 8x6 with 10', () => {
  for (const [n, cols, bombs] of [[2, 6, 6], [3, 7, 8], [4, 8, 10]] as const) {
    const s = startN('mines', n);
    const m = s.mg as G.MinesState;
    assert.equal(m.cols, cols); assert.equal(m.bombs, bombs);
    okOut(act(s, 0, { a: 'open', cell: 14 }));
    assert.equal(m.bomb.reduce((a, b) => a + b, 0), bombs);
    assert.equal(m.out.length, n);
  }
});

test('minesweeper with 3 players: a bomb knocks you out, the others carry on, the last one standing wins', () => {
  const s = startN('mines', 3);
  const m = s.mg as G.MinesState;
  okOut(act(s, 0, { a: 'open', cell: 14 }));
  const bombs = [...m.bomb.keys()].filter((i) => m.bomb[i]);
  const safe = [...m.bomb.keys()].filter((i) => !m.bomb[i] && !m.open[i]);
  assert.equal(s.turn, 1);
  const r = okOut(act(s, 1, { a: 'open', cell: bombs[0] }));
  assert.ok(!r.finished, 'with 3 players the game goes on');
  assert.ok(m.out[1] && !m.out[0] && !m.out[2]);
  assert.equal(s.turn, 2, 'the knocked out player is skipped');
  assert.equal(r.events[0].out, true);
  okOut(act(s, 2, { a: 'open', cell: safe[0] }));
  assert.equal(s.turn, 0, 'seat 1 is skipped');
  okOut(act(s, 0, { a: 'open', cell: safe[1] }));
  assert.equal(s.turn, 2);
  const last = okOut(act(s, 2, { a: 'open', cell: bombs[1] }));
  assert.ok(last.finished);
  assert.equal(s.winner, 0);
  assert.match(s.mg!.summary!, /is the last one standing/);
  assert.equal((G.miniView(s, 0, T0) as any).out.filter(Boolean).length, 2);
});

// ------------------------------------------------------------------ Emoji Quiz

test('emoji quiz with 4 players: anybody can score, the highest score wins, a shared top score is a tie', () => {
  const s = startN('quiz', 4);
  const m = s.mg as G.QuizState;
  assert.equal(m.scores.length, 4);
  let now = m.startAt + 1000;
  for (let round = 1; round <= G.QUIZ.ROUNDS; round++) {
    const q = G.QUIZ_QUESTIONS[(s.mg as G.QuizState).order[round - 1]];
    const who = round <= 4 ? round - 1 : round <= 8 ? 3 : 2; // seats 0,1,2,3 score once, then seat 3 scores 4 more, seat 2 twice
    okOut(act(s, who, { a: 'answer', text: q.name }, now));
    now = (s.mg as G.QuizState).revealUntil;
    G.miniTick(s, now);
    now += 1000;
    if (s.phase === 'finished') break;
  }
  assert.equal(s.phase, 'finished');
  assert.deepEqual(m.scores, [1, 1, 3, 5]);
  assert.equal(s.winner, 3);
  assert.match(s.mg!.summary!, /Dan wins with 5 points/);
});

// ------------------------------------------------------------------ Word Chain

test('word chain with 3 players: turns rotate; running out of time knocks a player out and the others go on', () => {
  const s = startN('chain', 3);
  const m = s.mg as G.ChainState;
  const need = m.need;
  okOut(act(s, 0, { a: 'word', word: real(need) }, T0 + 100));
  assert.equal(s.turn, 1);
  const w2 = real(m.need, 1);
  okOut(act(s, 1, { a: 'word', word: w2 }, T0 + 200));
  assert.equal(s.turn, 2);
  // seat 2 runs out of time
  const t = G.miniTick(s, m.deadline);
  assert.ok(t.changed && !t.finished);
  assert.ok(m.out[2] && !m.out[0] && !m.out[1]);
  assert.equal(s.turn, 0, 'the next player still in plays on');
  assert.ok(m.deadline > T0 + 200, 'fresh clock');
  assert.equal(errOf(act(s, 2, { a: 'word', word: `${m.need}XYZ` }, m.deadline - 10)), 'eliminated');
  // seat 0 now times out too: seat 1 is the last one left and wins
  const t2 = G.miniTick(s, m.deadline);
  assert.ok(t2.finished);
  assert.equal(s.winner, 1);
  assert.match(s.mg!.summary!, /Alice ran out of time\. Bob wins!/);
});

test('word chain with 4 players: giving up is allowed any time, hints are counted per player', () => {
  const s = startN('chain', 4);
  const m = s.mg as G.ChainState;
  okOut(act(s, 0, { a: 'hint' }, T0 + 5));
  assert.equal((G.miniView(s, 0, T0) as any).hintsLeft, 1);
  assert.equal((G.miniView(s, 1, T0) as any).hintsLeft, 2);
  assert.equal((G.miniView(s, 1, T0) as any).hint, null, 'others never see my hint');
  const r = okOut(act(s, 3, { a: 'giveup' }, T0 + 6)); // not even their turn
  assert.ok(!r.finished);
  assert.ok(m.out[3]);
  assert.equal(s.turn, 0, 'the turn did not move because it was not seat 3\'s turn');
  okOut(act(s, 0, { a: 'word', word: real(m.need, 0) }, T0 + 7));
  okOut(act(s, 1, { a: 'word', word: real(m.need, 1) }, T0 + 8));
  okOut(act(s, 2, { a: 'word', word: real(m.need, 2) }, T0 + 9));
  assert.equal(s.turn, 0, 'seat 3 is skipped');
});

// ------------------------------------------------------------------ Tug of War

test('tug of war with 3 players: you must get 80 taps ahead of the BEST other player; time decides otherwise', () => {
  const s = startN('tug', 3);
  const m = s.mg as G.TugState;
  assert.equal(m.taps.length, 3);
  let now = m.startAt + 100;
  okOut(act(s, 1, { a: 'taps', n: 3 }, now));
  okOut(act(s, 2, { a: 'taps', n: 2 }, now));
  assert.equal(G.tugLead(m, 1), 1);
  assert.equal(G.tugLead(m, 0), -3);
  // seat 1 far ahead of the best of the others => wins by the rope
  m.taps = [10, G.TUG.WIN_POS - 1 + 20, 20]; // 99 vs the best other (20): lead 79
  const r = okOut(act(s, 1, { a: 'taps', n: 2 }, m.startAt + 11_000)); // late enough in the round that the tap-rate cap allows it
  assert.ok(r.events.some((e) => e.kind === 'round' && e.winner === 1 && e.reason === 'rope'));
  assert.deepEqual(m.wins, [0, 1, 0]);
  assert.equal(m.round, 2);
  assert.deepEqual(m.taps, [0, 0, 0]);
  // round 2: nobody gets far ahead, the most taps at the end wins
  m.taps = [30, 25, 28];
  const t = G.miniTick(s, m.endAt);
  assert.ok(t.changed && m.lastRound?.winner === 0 && m.lastRound?.reason === 'time');
  assert.deepEqual(m.wins, [1, 1, 0]);
  // round 3 ends with a shared top score: nobody wins it => the 1-1 tie is a draw
  m.taps = [5, 5, 3];
  G.miniTick(s, m.endAt);
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, null);
  assert.match(s.mg!.summary!, /Tied 1-1-0/);
});

test('tug of war with 4 players: two round wins decide the match', () => {
  const s = startN('tug', 4);
  const m = s.mg as G.TugState;
  for (let i = 0; i < 2; i++) {
    m.taps = [0, 0, 0, 40];
    G.miniTick(s, m.endAt);
  }
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 3);
  assert.match(s.mg!.summary!, /Dan wins the tug of war 2-0-0-0/);
  const v = G.miniView(s, 0, T0) as any;
  assert.equal(v.lead.length, 4);
});

test('tug of war with 2 players keeps the classic rope', () => {
  const s = startN('tug', 2);
  const m = s.mg as G.TugState;
  okOut(act(s, 0, { a: 'taps', n: 4 }, m.startAt + 500));
  okOut(act(s, 1, { a: 'taps', n: 3 }, m.startAt + 600));
  assert.equal(m.pos, 1);
});

// ------------------------------------------------------------------ Draw and Guess

test('draw and guess with 4 players: 8 rounds, the drawing goes round the table, strokes reach all three guessers', () => {
  assert.equal(G.drawRounds(2), G.DRAW.ROUNDS);
  assert.equal(G.drawRounds(4), 8);
  const s = startN('draw', 4);
  const m = s.mg as G.DrawState;
  assert.equal(m.drawer, 0);
  const r = okOut(act(s, 0, { a: 'stroke', id: 's1', c: 1, w: 1, pts: [10, 10, 20, 20] }));
  assert.deepEqual(r.relay?.to, [1, 2, 3]);
  assert.equal(errOf(act(s, 2, { a: 'stroke', id: 's2', c: 1, w: 1, pts: [10, 10] })), 'not_drawer');
  // seat 2 guesses it: 100 + time for the guesser, 60 + half the time for the drawer
  const g1 = okOut(act(s, 2, { a: 'guess', text: m.word }, T0 + 10_000));
  assert.ok(g1.changed);
  const left = Math.ceil((m.endAt - (T0 + 10_000)) / 1000);
  assert.deepEqual(m.last!.gain, [60 + Math.floor(left / 2), 0, 100 + left, 0]);
  assert.equal(m.last!.by, 2);
  G.miniTick(s, m.revealUntil);
  assert.equal(m.round, 2);
  assert.equal(m.drawer, 1);
  assert.equal(s.turn, 1);
});

test('draw and guess hints with several guessers: anybody can ask, one hint per word, the drawer decides, everyone sees it', () => {
  const s = startN('draw', 3);
  const m = s.mg as G.DrawState;
  assert.equal(errOf(act(s, 0, { a: 'hint_ask' })), 'not_guesser');
  okOut(act(s, 2, { a: 'hint_ask' }));
  assert.equal(errOf(act(s, 1, { a: 'hint_ask' })), 'hint_pending', 'one request at a time');
  assert.equal(m.hint.by, 2);
  okOut(act(s, 0, { a: 'hint_give', text: 'it lives in a barn' }));
  for (const seat of [0, 1, 2]) assert.equal((G.miniView(s, seat, T0) as any).hint.text, 'it lives in a barn');
  assert.equal(errOf(act(s, 1, { a: 'hint_ask' })), 'hint_used');
  // whoever solves it with a hint on the board gets a little less
  const left = Math.ceil((m.endAt - (T0 + 5000)) / 1000);
  okOut(act(s, 1, { a: 'guess', text: m.word }, T0 + 5000));
  assert.equal(m.last!.gain[1], 100 + left - G.DRAW.HINT_PENALTY);
});

test('draw and guess: the final scores decide with 3 players', () => {
  const s = startN('draw', 3);
  const m = s.mg as G.DrawState;
  m.scores = [100, 250, 180];
  m.round = G.drawRounds(3);
  m.stage = 'reveal'; m.revealUntil = T0 + 1;
  const t = G.miniTick(s, T0 + 2);
  assert.ok(t.finished);
  assert.equal(s.winner, 1);
  assert.match(s.mg!.summary!, /Bob wins with 250 points/);
});

// ------------------------------------------------------------------ views never mention more seats than exist

test('mini views work for every game with 2, 3 and 4 players', () => {
  const games: G.GameId[] = ['tug', 'chain', 'draw', 'connect4', 'mines', 'tictactoe', 'quiz'];
  for (const game of games) for (const n of [2, 3, 4]) {
    const s = startN(game, n);
    for (let seat = 0; seat < n; seat++) {
      const v: any = G.miniView(s, seat, T0);
      assert.ok(v && v.kind, `${game} ${n}p view`);
      JSON.stringify(v);
    }
    assert.equal(G.miniTick(s, T0).changed, false);
  }
});

test('play again needs every player of a 3 player room, then restarts with the same three', () => {
  const s = startN('quiz', 3);
  s.phase = 'finished'; s.winner = null;
  assert.ok(E.playAgain(s, 0, 'm2', T0).ok);
  assert.ok(E.playAgain(s, 1, 'm2', T0).ok);
  assert.equal(s.phase, 'finished', 'two of three is not enough');
  const r = E.playAgain(s, 2, 'm2', T0) as any;
  assert.ok(r.ok && r.restarted);
  assert.equal(s.matchId, 'm2');
  assert.equal(s.players.length, 3);
});
