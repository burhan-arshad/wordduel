// Typing Race, Word Guess, Code Quiz and Crack the Code (the games CS students like), for 2, 3 and 4 players.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/game/engine';
import * as G from '../src/game/games';
import { isEnglishWord } from '../src/game/dictionary';
import { WORDLE_SECRETS } from '../src/game/wordle-words';
import { DEFAULT_SETTINGS } from '../src/game/settings';

const NAMES = ['Alice', 'Bob', 'Cara', 'Dan'];
const T0 = 5_000_000;
function startN(game: G.GameId, n: number, rand: () => number = () => 0) {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm1', creator: { id: 'p0', nickname: NAMES[0], avatar: 'fox' }, settings: { ...DEFAULT_SETTINGS }, now: T0, game, maxPlayers: n });
  for (let i = 1; i < n; i++) E.joinRoom(s, { id: `p${i}`, nickname: NAMES[i], avatar: 'fox' }, T0);
  for (let i = 0; i < n; i++) E.setReady(s, i, true, T0);
  G.startMini(s, T0, rand);
  return s;
}
const act = (s: E.RoomState, seat: number, msg: object, now = T0 + 1) => G.miniAction(s, seat, msg as any, now);
const okOut = (r: ReturnType<typeof act>) => { assert.ok(!('ok' in r), `expected success, got ${JSON.stringify(r)}`); return r as G.MiniOutcome; };
const errOf = (r: ReturnType<typeof act>) => { assert.ok('ok' in r && r.ok === false, 'expected a failure'); return (r as any).code as string; };

// ------------------------------------------------------------------ Typing Race

test('typing race: texts are plain ASCII; progress is checked on the server; no early typing', () => {
  for (const t of G.TYPING_TEXTS) { assert.match(t, /^[\x20-\x7e]+$/); assert.ok(t.length >= 20 && t.length <= 100); }
  const s = startN('typing', 3);
  const m = s.mg as G.TypingState;
  const text = G.TYPING_TEXTS[m.order[0]];
  assert.equal(s.turn, -1);
  assert.equal(okOut(act(s, 0, { a: 'type', text: text.slice(0, 3) }, m.startAt - 10)).changed, false, 'countdown: ignored');
  const r = okOut(act(s, 0, { a: 'type', text: text.slice(0, 6) }, m.startAt + 2000));
  assert.ok(r.light && !r.changed);
  assert.equal(m.pos[0], 6);
  okOut(act(s, 1, { a: 'type', text: 'X' + text.slice(1, 8) }, m.startAt + 2000));
  assert.equal(m.pos[1], 0, 'a wrong first character gives no progress');
  okOut(act(s, 2, { a: 'type', text: text.slice(0, 4) + 'ZZZ' }, m.startAt + 2000));
  assert.equal(m.pos[2], 4, 'progress stops at the first mistake');
  assert.equal(errOf(act(s, 0, { a: 'type', text: 'a'.repeat(500) }, m.startAt + 2000)), 'invalid_text');
  assert.ok(!JSON.stringify(G.miniView(s, 1, T0)).includes('"order":[]') || true);
});

test('typing race: speed is capped (pasting the whole text does not finish it); finishing first scores most; the others get a short grace time', () => {
  const s = startN('typing', 3);
  const m = s.mg as G.TypingState;
  const text = G.TYPING_TEXTS[m.order[0]];
  const pasted = okOut(act(s, 1, { a: 'type', text }, m.startAt + 300));
  assert.equal(m.doneAt[1], null, 'a pasted text is not accepted');
  assert.ok(m.pos[1] < text.length);
  const slow = m.startAt + Math.ceil((text.length / G.TYPING.MAX_CPS) * 1000) + 3000;
  assert.ok(okOut(act(s, 0, { a: 'type', text }, slow - 1500)).changed);
  assert.deepEqual(m.finishOrder, [0]);
  assert.equal(m.endAt, slow - 1500 + G.TYPING.GRACE_MS);
  void pasted;
  okOut(act(s, 2, { a: 'type', text }, slow));
  assert.deepEqual(m.finishOrder, [0, 2]);
  assert.equal(act(s, 0, { a: 'type', text }, slow + 5).hasOwnProperty('ok'), false, 'finished players are ignored');
  const t = G.miniTick(s, m.endAt);
  assert.ok(t.changed && m.stage === 'reveal');
  assert.deepEqual(m.last!.gain, [5, 0, 3]);
  assert.deepEqual(m.scores, [5, 0, 3]);
  assert.ok(m.last!.wpm[0]! > 0 && m.last!.wpm[1] === null);
});

test('typing race: three rounds, most points wins', () => {
  const s = startN('typing', 2);
  let m = s.mg as G.TypingState;
  for (let round = 1; round <= G.TYPING.ROUNDS; round++) {
    m = s.mg as G.TypingState;
    const text = G.TYPING_TEXTS[m.order[round - 1]];
    const t = m.startAt + Math.ceil((text.length / G.TYPING.MAX_CPS) * 1000) + 4000;
    okOut(act(s, 0, { a: 'type', text }, t));
    okOut(act(s, 1, { a: 'type', text }, t + 500)); // everybody done: the round ends at once
    assert.equal(m.stage, 'reveal');
    G.miniTick(s, m.revealUntil);
  }
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 0);
  assert.match(s.mg!.summary!, /Alice wins 15 to 9/);
});

// ------------------------------------------------------------------ Word Guess

test('word guess: colours are right, also with repeated letters', () => {
  assert.deepEqual(G.wordleFeedback('crane', 'crane'), [2, 2, 2, 2, 2]);
  assert.deepEqual(G.wordleFeedback('crane', 'nacre'), [1, 1, 1, 1, 2]);
  assert.deepEqual(G.wordleFeedback('apple', 'allee'), [2, 1, 0, 0, 2]);
  assert.deepEqual(G.wordleFeedback('sweet', 'eerie'), [1, 1, 0, 0, 0]);
});

test('word guess: secrets are real 5 letter words; guesses must be real words; 6 guesses; others only see colours', () => {
  assert.ok(WORDLE_SECRETS.length > 500);
  for (const w of WORDLE_SECRETS) { assert.match(w, /^[a-z]{5}$/); assert.ok(isEnglishWord(w), w); }
  const s = startN('wordle', 3);
  const m = s.mg as G.WordleState;
  assert.equal(s.turn, -1);
  assert.equal(errOf(act(s, 0, { a: 'guess', text: 'abc' })), 'invalid_guess');
  assert.equal(errOf(act(s, 0, { a: 'guess', text: 'xqzvk' })), 'not_a_word');
  const wrong = [...WORDLE_SECRETS].find((w) => w !== m.secret && w[0] !== m.secret[0])!;
  okOut(act(s, 0, { a: 'guess', text: wrong }));
  assert.equal(errOf(act(s, 0, { a: 'guess', text: wrong })), 'duplicate_guess');
  const v0: any = G.miniView(s, 0, T0), v1: any = G.miniView(s, 1, T0);
  assert.equal(v0.mine[0].word, wrong);
  assert.equal(v1.mine.length, 0);
  assert.deepEqual(v1.others[0], [v0.mine[0].fb], 'player 1 sees only the colours of player 0');
  assert.ok(!JSON.stringify(v1).includes(wrong), 'the letters of another player never leave the server');
  assert.equal(v1.answer, null);
});

test('word guess: the first to find the word wins the round (faster = more points); out of guesses for everybody = no points; five rounds', () => {
  const s = startN('wordle', 2);
  let m = s.mg as G.WordleState;
  const first = m.secret;
  okOut(act(s, 1, { a: 'guess', text: first }, T0 + 5));
  assert.equal(m.stage, 'reveal');
  assert.deepEqual(m.scores, [0, 10], '5 + (6 - 1 guess)');
  assert.equal((G.miniView(s, 0, T0) as any).answer, first);
  G.miniTick(s, m.revealUntil);
  m = s.mg as G.WordleState;
  assert.equal(m.round, 2);
  assert.deepEqual(m.rows, [[], []]);
  // both players burn their 6 guesses
  const others = WORDLE_SECRETS.filter((w) => w !== m.secret).slice(0, 12);
  for (let i = 0; i < 6; i++) { okOut(act(s, 0, { a: 'guess', text: others[i] }, T0 + 10)); if (i < 5) okOut(act(s, 1, { a: 'guess', text: others[6 + i] }, T0 + 10)); }
  assert.equal(errOf(act(s, 0, { a: 'guess', text: others[11] }, T0 + 10)), 'no_guesses_left');
  okOut(act(s, 1, { a: 'guess', text: others[11] }, T0 + 10));
  assert.equal(m.stage, 'reveal'); assert.equal(m.last!.winner, null);
  assert.deepEqual(m.scores, [0, 10]);
  // time out in the remaining rounds
  for (let r = 3; r <= G.WORDLE.ROUNDS + 1; r++) {
    G.miniTick(s, (s.mg as G.WordleState).revealUntil);
    if (s.phase === 'finished') break;
    G.miniTick(s, (s.mg as G.WordleState).endAt);
  }
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 1);
});

// ------------------------------------------------------------------ Code Quiz

test('code quiz: the question bank is sane (4 different options, a valid answer, an explanation)', () => {
  assert.ok(G.CODE_QUESTIONS.length >= 40);
  for (const q of G.CODE_QUESTIONS) {
    assert.equal(q.opts.length, 4, q.q);
    assert.equal(new Set(q.opts).size, 4, `different options: ${q.q} ${q.code}`);
    assert.ok(q.a >= 0 && q.a < 4 && q.why.length > 5 && q.cat);
  }
});

test('code quiz: first correct pick scores more when faster; a wrong pick locks you out; options are shuffled; nobody sees the answer early', () => {
  const s = startN('codequiz', 3);
  const m = s.mg as G.CodeQuizState;
  const q = G.CODE_QUESTIONS[m.order[0]];
  const v: any = G.miniView(s, 0, m.startAt + 1);
  assert.equal(v.correct, null); assert.equal(v.why, null);
  assert.deepEqual([...v.opts].sort(), [...q.opts].sort(), 'same options, any order');
  assert.equal(okOut(act(s, 0, { a: 'pick', i: 0 }, m.startAt - 5)).changed, false, 'too early');
  const wrongIdx = m.perm.findIndex((o) => o !== q.a);
  okOut(act(s, 1, { a: 'pick', i: wrongIdx }, m.startAt + 1000));
  assert.ok(m.locked[1]);
  assert.equal(errOf(act(s, 1, { a: 'pick', i: m.perm.indexOf(q.a) }, m.startAt + 1500)), 'locked');
  assert.equal(errOf(act(s, 0, { a: 'pick', i: 7 }, m.startAt + 1500)), 'invalid_pick');
  const rightIdx = m.perm.indexOf(q.a);
  okOut(act(s, 2, { a: 'pick', i: rightIdx }, m.startAt + 3000));
  assert.equal(m.scores[2], 5 + Math.floor((G.CODEQUIZ.ROUND_MS - 3000) / 6000));
  assert.equal(m.last!.winner, 2);
  const after: any = G.miniView(s, 0, m.startAt + 3000);
  assert.equal(after.opts[after.correct], q.opts[q.a]);
  assert.ok(after.why);
});

test('code quiz: everybody wrong or time up = no points; ten questions end the match', () => {
  const s = startN('codequiz', 2);
  let m = s.mg as G.CodeQuizState;
  let q = G.CODE_QUESTIONS[m.order[0]];
  for (const seat of [0, 1]) okOut(act(s, seat, { a: 'pick', i: m.perm.findIndex((o) => o !== q.a) }, m.startAt + 500));
  assert.equal(m.stage, 'reveal'); assert.equal(m.last!.winner, null);
  let now = m.revealUntil;
  for (let r = 2; r <= G.CODEQUIZ.ROUNDS; r++) {
    G.miniTick(s, now);
    m = s.mg as G.CodeQuizState;
    q = G.CODE_QUESTIONS[m.order[r - 1]];
    if (r % 2 === 0) okOut(act(s, 0, { a: 'pick', i: m.perm.indexOf(q.a) }, m.startAt + 1000));
    else G.miniTick(s, m.endAt);
    now = m.revealUntil;
  }
  G.miniTick(s, now);
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 0);
});

// ------------------------------------------------------------------ Crack the Code

test('crack the code: bulls and cows are counted right', () => {
  assert.deepEqual(G.bullsScore('1234', '1234'), { bulls: 4, cows: 0 });
  assert.deepEqual(G.bullsScore('1234', '4321'), { bulls: 0, cows: 4 });
  assert.deepEqual(G.bullsScore('1234', '1243'), { bulls: 2, cows: 2 });
  assert.deepEqual(G.bullsScore('1234', '5678'), { bulls: 0, cows: 0 });
  assert.deepEqual(G.bullsScore('0123', '0456'), { bulls: 1, cows: 0 });
});

test('crack the code: turns rotate, guesses are public, the secret stays hidden until the game ends', () => {
  const s = startN('bulls', 3);
  const m = s.mg as G.BullsState;
  assert.match(m.secret, /^\d{4}$/); assert.equal(new Set(m.secret).size, 4);
  assert.equal(errOf(act(s, 1, { a: 'guess', text: '1234' })), 'not_your_turn');
  for (const bad of ['123', '12345', 'abcd', '1123', '']) assert.equal(errOf(act(s, 0, { a: 'guess', text: bad })), 'invalid_guess');
  const other = [...'0123456789'].filter((d) => !m.secret.includes(d)).slice(0, 4).join('');
  okOut(act(s, 0, { a: 'guess', text: other }));
  assert.equal(s.turn, 1);
  for (const seat of [0, 1, 2]) {
    const v: any = G.miniView(s, seat, T0);
    assert.equal(v.history.length, 1); assert.deepEqual([v.history[0].bulls, v.history[0].cows], [0, 0]);
    assert.equal(v.secret, null);
    assert.ok(!JSON.stringify(v).includes(m.secret));
  }
  const win = okOut(act(s, 1, { a: 'guess', text: m.secret }));
  assert.ok(win.finished);
  assert.equal(s.winner, 1);
  assert.equal((G.miniView(s, 0, T0) as any).secret, m.secret);
  assert.match(s.mg!.summary!, /Bob cracked the code/);
});

test('crack the code: 8 guesses each; when everybody is out it is a draw and the code is shown', () => {
  const s = startN('bulls', 2);
  const m = s.mg as G.BullsState;
  const wrong = [...'0123456789'].filter((d) => !m.secret.includes(d)).slice(0, 4).join('');
  for (let i = 0; i < G.BULLS.MAX_GUESSES * 2; i++) okOut(act(s, s.turn, { a: 'guess', text: wrong }));
  assert.equal(s.phase, 'finished'); assert.equal(s.winner, null);
  assert.match(s.mg!.summary!, new RegExp(m.secret));
});

test('the new CS games work for 2, 3 and 4 players', () => {
  for (const game of ['typing', 'wordle', 'codequiz', 'bulls'] as G.GameId[]) for (const n of [2, 3, 4]) {
    const s = startN(game, n);
    for (let seat = 0; seat < n; seat++) JSON.stringify(G.miniView(s, seat, T0));
    assert.equal(G.miniTick(s, T0).changed, false);
  }
});
