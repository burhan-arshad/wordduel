// Word Chain dictionary, harder Draw & Guess words and the three new games: Memory Match, Word Scramble, Emoji Charades.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/game/engine';
import * as G from '../src/game/games';
import { isEnglishWord, dictionarySize } from '../src/game/dictionary';
import { DEFAULT_SETTINGS } from '../src/game/settings';

const NAMES = ['Alice', 'Bob', 'Cara', 'Dan'];
const T0 = 7_000_000;
function startN(game: G.GameId, n: number, rand: () => number = () => 0) {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm1', creator: { id: 'p0', nickname: NAMES[0], avatar: 'fox' }, settings: { ...DEFAULT_SETTINGS }, now: T0, game, maxPlayers: n });
  for (let i = 1; i < n; i++) E.joinRoom(s, { id: `p${i}`, nickname: NAMES[i], avatar: 'fox' }, T0);
  for (let i = 0; i < n; i++) E.setReady(s, i, true, T0);
  G.startMini(s, T0, rand);
  return s;
}
const act = (s: E.RoomState, seat: number, msg: object, now = T0 + 1, rand: () => number = () => 0) => G.miniAction(s, seat, msg as any, now, rand);
const okOut = (r: ReturnType<typeof act>) => { assert.ok(!('ok' in r), `expected success, got ${JSON.stringify(r)}`); return r as G.MiniOutcome; };
const errOf = (r: ReturnType<typeof act>) => { assert.ok('ok' in r && r.ok === false, 'expected a failure'); return (r as any).code as string; };

// ------------------------------------------------------------------ Word Chain dictionary

test('dictionary: a big list of real everyday English words', () => {
  assert.ok(dictionarySize() > 50_000);
  for (const w of ['apple', 'Elephant', 'RUNNING', 'ran', 'tomatoes', 'quiz', 'jazz', 'calculator', 'samosa', 'biryani']) assert.ok(isEnglishWord(w), w);
  for (const w of ['asdfgh', 'zzzxx', 'aaaaa', 'bcdfg', 'helloo', 'xyzabc', 'tsttst']) assert.ok(!isEnglishWord(w), w);
  assert.ok(!isEnglishWord('fuck'), 'vulgar words are not accepted');
});

test('word chain accepts only real words: gibberish is refused with a clear message and does not use up the turn', () => {
  const s = startN('chain', 2);
  const m = s.mg as G.ChainState;
  const need = m.need; // 'A' with rand 0
  const turn = s.turn;
  for (const junk of [`${need}SDFGH`, `${need}XXQZ`, `${need}BCDEFG`, `${need}AAAAA`]) {
    const r = act(s, turn, { a: 'word', word: junk });
    assert.equal(errOf(r), 'not_a_word');
    assert.match((r as any).message, /dictionary/);
  }
  assert.equal(s.turn, turn, 'still the same player to move');
  assert.equal(m.words.length, 0);
  okOut(act(s, turn, { a: 'word', word: 'apple' }));
  assert.equal(m.words.length, 1);
  assert.equal(errOf(act(s, 1 - turn, { a: 'word', word: `${m.need}sdfg` })), 'not_a_word');
  assert.equal(errOf(act(s, 1 - turn, { a: 'word', word: 'apple' })), 'wrong_letter');
});

test('every hint word offered by Word Chain is itself a real dictionary word', () => {
  for (const [L, words] of Object.entries(G.CHAIN_HINT_WORDS)) for (const w of words) assert.ok(isEnglishWord(w), `${L}: ${w}`);
});

// ------------------------------------------------------------------ harder Draw & Guess

test('draw and guess: a big bank of hard words with categories, about two thirds hard', () => {
  assert.ok(G.DRAW_BANK.length > 300);
  const hard = G.DRAW_BANK.filter((x) => x.hard).length;
  assert.ok(hard / G.DRAW_BANK.length > 0.75, 'most words in the bank are hard');
  const seen = new Set<string>();
  for (const x of G.DRAW_BANK) {
    assert.match(x.w, /^[a-z]+( [a-z]+)*$/, `word format ${x.w}`);
    assert.ok(x.cat && !seen.has(x.w), `${x.w} unique with a category`);
    seen.add(x.w);
  }
  assert.ok(G.DRAW_BANK.some((x) => x.w === 'chameleon' && x.hard) && G.DRAW_BANK.some((x) => x.w === 'badshahi mosque'));
  // the real draw: HARD_SHARE of the picks are hard words
  let hardPicks = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    const s = startN('draw', 2, ((k) => () => ((k = (k * 16807) % 2147483647) / 2147483647))(i + 1));
    if (G.drawWordInfo((s.mg as G.DrawState).word)!.hard) hardPicks++;
  }
  assert.ok(hardPicks / N > 0.5 && hardPicks / N < 0.8, `hard share ${hardPicks / N}`);
});

test('draw and guess: guessers see the category and whether the word is hard, never the word', () => {
  const s = startN('draw', 3);
  const m = s.mg as G.DrawState;
  const info = G.drawWordInfo(m.word)!;
  for (const seat of [0, 1, 2]) {
    const v: any = G.miniView(s, seat, T0);
    assert.equal(v.category, info.cat);
    assert.equal(v.hard, info.hard);
    assert.equal(v.word, seat === m.drawer ? m.word : null);
  }
  // multi word answers still work: "badshahi mosque" is guessed as "BadshahiMosque"
  m.word = 'badshahi mosque';
  okOut(act(s, 1, { a: 'guess', text: 'Badshahi  Mosque' }));
  assert.equal(m.last?.solved, true);
});

// ------------------------------------------------------------------ Memory Match

test('memory match: board grows with the players, face-down cards never leave the server', () => {
  for (const [n, cols] of [[2, 4], [3, 5], [4, 6]] as const) {
    const s = startN('memory', n);
    const m = s.mg as G.MemoryState;
    assert.equal(m.cols, cols); assert.equal(m.deck.length, cols * 4);
    const counts = new Map<number, number>();
    for (const c of m.deck) counts.set(c, (counts.get(c) ?? 0) + 1);
    assert.ok([...counts.values()].every((c) => c === 2), 'every card exists exactly twice');
    const v: any = G.miniView(s, 0, T0);
    assert.ok(v.cells.every((c: any) => c === null));
    assert.equal(v.pairs, cols * 2);
  }
});

test('memory match: a match scores and keeps the turn; a miss shows both cards, then hides them and passes the turn', () => {
  const s = startN('memory', 3);
  const m = s.mg as G.MemoryState;
  const a = 0, b = m.deck.findIndex((c, i) => i > 0 && c === m.deck[0]);
  const x = m.deck.findIndex((c) => c !== m.deck[0]);
  assert.equal(errOf(act(s, 1, { a: 'flip', cell: 0 })), 'not_your_turn');
  assert.equal(errOf(act(s, 0, { a: 'flip', cell: 99 })), 'invalid_move');
  okOut(act(s, 0, { a: 'flip', cell: a }));
  assert.equal(errOf(act(s, 0, { a: 'flip', cell: a })), 'already_open');
  assert.equal((G.miniView(s, 2, T0) as any).cells[a].up, 1, 'everybody sees the face-up card');
  const hit = okOut(act(s, 0, { a: 'flip', cell: b }));
  assert.ok(hit.events.some((e) => e.kind === 'match'));
  assert.deepEqual(m.scores, [1, 0, 0]);
  assert.equal(s.turn, 0, 'a match: same player again');
  assert.equal((G.miniView(s, 1, T0) as any).cells[b].by, 0);
  // now a miss
  const first = m.deck.findIndex((_c, i) => m.matched[i] < 0);
  const other = m.deck.findIndex((c, i) => m.matched[i] < 0 && c !== m.deck[first]);
  okOut(act(s, 0, { a: 'flip', cell: first }));
  const miss = okOut(act(s, 0, { a: 'flip', cell: other }, T0 + 100));
  assert.ok(miss.events.some((e) => e.kind === 'nomatch'));
  assert.equal(m.stage, 'hide');
  assert.equal(G.miniDeadline(s), m.hideAt);
  assert.equal(okOut(act(s, 1, { a: 'flip', cell: 3 }, T0 + 200)).changed, false, 'cards are still showing: taps are ignored');
  assert.equal(G.miniTick(s, m.hideAt - 1).changed, false);
  assert.ok(G.miniTick(s, m.hideAt).changed);
  assert.equal(m.stage, 'pick');
  assert.equal(s.turn, 1, 'the next player');
  assert.deepEqual(m.up, []);
  assert.equal((G.miniView(s, 2, T0) as any).cells[first], null, 'hidden again');
});

test('memory match: finding the last pair ends the game; most pairs wins, equal pairs are a draw', () => {
  const play = (scores: number[]) => {
    const s = startN('memory', 2);
    const m = s.mg as G.MemoryState;
    const pairs = new Map<number, number[]>();
    m.deck.forEach((c, i) => pairs.set(c, [...(pairs.get(c) ?? []), i]));
    const list = [...pairs.values()];
    // seat 0 takes `scores[0]` pairs, seat 1 the rest (turn changes by one deliberate miss between)
    let seat = 0, taken0 = 0;
    for (let k = 0; k < list.length; k++) {
      const want = taken0 < scores[0] ? 0 : 1;
      if (want !== seat) { // burn a miss to pass the turn
        const hid = m.deck.findIndex((_c, i) => m.matched[i] < 0);
        const o = m.deck.findIndex((c, i) => m.matched[i] < 0 && c !== m.deck[hid]);
        okOut(act(s, seat, { a: 'flip', cell: hid })); okOut(act(s, seat, { a: 'flip', cell: o }));
        G.miniTick(s, m.hideAt); seat = want;
      }
      okOut(act(s, seat, { a: 'flip', cell: list[k][0] })); okOut(act(s, seat, { a: 'flip', cell: list[k][1] }));
      if (want === 0) taken0++;
    }
    return s;
  };
  const w = play([5, 3]);
  assert.equal(w.phase, 'finished'); assert.equal(w.winner, 0); assert.match(w.mg!.summary!, /Alice wins 5 to 3/);
  const t = play([4, 4]);
  assert.equal(t.phase, 'finished'); assert.equal(t.winner, null); assert.match(t.mg!.summary!, /tie at 4 pairs each/);
});

// ------------------------------------------------------------------ Word Scramble

test('word scramble: every word is a real dictionary word, letters are really mixed, nothing leaks before the reveal', () => {
  for (const x of G.SCRAMBLE_WORDS) assert.ok(isEnglishWord(x.w), x.w);
  assert.ok(G.SCRAMBLE_WORDS.length >= 80);
  const s = startN('scramble', 3, ((k) => () => ((k = (k * 16807) % 2147483647) / 2147483647))(7));
  const m = s.mg as G.ScrambleState;
  const word = G.SCRAMBLE_WORDS[m.order[0]].w;
  assert.equal(m.letters.length, word.length);
  assert.equal([...m.letters].sort().join(''), [...word].sort().join(''));
  assert.notEqual(m.letters, word);
  assert.equal(s.turn, -1);
  const v = JSON.stringify(G.miniView(s, 1, m.startAt + 1));
  assert.ok(!v.toLowerCase().includes(`"answer":"${word}`) && !v.includes(`"hint":"`), 'no answer and no hint yet');
  assert.ok(v.includes(G.SCRAMBLE_WORDS[m.order[0]].cat));
});

test('word scramble: first correct answer scores (also another real word with the same letters); hint after 12 s; ten rounds', () => {
  assert.ok(G.scrambleIsCorrect('listen', 'silent') && G.scrambleIsCorrect('listen', ' LISTEN ') && !G.scrambleIsCorrect('listen', 'tinsel x') && !G.scrambleIsCorrect('listen', 'ilstne'));
  const s = startN('scramble', 4);
  const m = s.mg as G.ScrambleState;
  assert.equal(okOut(act(s, 0, { a: 'answer', text: 'x' }, m.startAt - 5)).changed, false, 'too early');
  const w = G.SCRAMBLE_WORDS[m.order[0]].w;
  okOut(act(s, 1, { a: 'answer', text: 'wrongwrong' }, m.startAt + 100));
  assert.equal(m.wrong.length, 1);
  assert.equal(G.miniDeadline(s), m.hintAt);
  G.miniTick(s, m.hintAt);
  assert.equal((G.miniView(s, 0, m.hintAt) as any).hint, w[0].toUpperCase());
  okOut(act(s, 3, { a: 'answer', text: w }, m.startAt + 5000));
  assert.deepEqual(m.scores, [0, 0, 0, 1]);
  assert.equal((G.miniView(s, 0, m.startAt + 5000) as any).answer, w);
  let now = m.revealUntil;
  for (let r = 1; r <= G.SCRAMBLE.ROUNDS; r++) {
    G.miniTick(s, now);
    if (s.phase === 'finished') break;
    const q = s.mg as G.ScrambleState;
    now = q.startAt + 2000;
    if (r < 3) okOut(act(s, 2, { a: 'answer', text: G.SCRAMBLE_WORDS[q.order[q.round - 1]].w }, now));
    else { G.miniTick(s, q.endAt); }
    now = (s.mg as G.ScrambleState).revealUntil;
  }
  G.miniTick(s, now);
  assert.equal(s.phase, 'finished');
  assert.equal(s.winner, 2);
  assert.match(s.mg!.summary!, /Cara wins with 2 points/);
});

// ------------------------------------------------------------------ Emoji Charades

test('emoji charades: the describer builds an emoji clue; only palette emoji, at most 10, only the describer', () => {
  const s = startN('charades', 3);
  const m = s.mg as G.CharadesState;
  assert.equal(m.describer, 0); assert.equal(s.turn, 0);
  assert.equal(errOf(act(s, 1, { a: 'add', e: '🍕' })), 'not_describer');
  assert.equal(errOf(act(s, 0, { a: 'add', e: 'pizza' })), 'invalid_emoji');
  assert.equal(errOf(act(s, 0, { a: 'add', e: '😀😀' })), 'invalid_emoji');
  for (let i = 0; i < G.CHARADES.MAX_EMOJIS; i++) okOut(act(s, 0, { a: 'add', e: G.CHARADES_PALETTE[i] }));
  assert.equal(errOf(act(s, 0, { a: 'add', e: '🍕' })), 'too_many');
  okOut(act(s, 0, { a: 'undo' }));
  assert.equal(m.emojis.length, 9);
  okOut(act(s, 0, { a: 'clear' }));
  assert.deepEqual(m.emojis, []);
  okOut(act(s, 0, { a: 'add', e: '🍕' }));
  for (const seat of [0, 1, 2]) assert.deepEqual((G.miniView(s, seat, T0) as any).emojis, ['🍕'], 'everybody sees the emoji');
  assert.ok((G.miniView(s, 0, T0) as any).palette.length > 60);
  assert.equal((G.miniView(s, 1, T0) as any).palette, null);
});

test('emoji charades: the phrase is secret to the guessers; a correct guess scores for guesser and describer; rotation and end', () => {
  const s = startN('charades', 4);
  const m = s.mg as G.CharadesState;
  const v1: any = G.miniView(s, 1, T0);
  assert.equal(v1.word, null);
  assert.ok(v1.category && v1.shape.includes('_'));
  assert.equal(errOf(act(s, 0, { a: 'guess', text: m.word })), 'not_guesser');
  const wrong = okOut(act(s, 2, { a: 'guess', text: 'definitely not it' }));
  assert.ok(wrong.changed && m.guesses.length === 1);
  const left = Math.ceil((m.endAt - (T0 + 20_000)) / 1000);
  okOut(act(s, 3, { a: 'guess', text: m.word.toUpperCase() }, T0 + 20_000));
  assert.deepEqual(m.last!.gain, [60 + Math.floor(left / 2), 0, 0, 100 + left]);
  assert.equal((G.miniView(s, 1, T0) as any).word, m.word, 'revealed');
  const used = m.word;
  G.miniTick(s, m.revealUntil);
  assert.equal(m.round, 2); assert.equal(m.describer, 1); assert.equal(s.turn, 1);
  assert.notEqual(m.word, used);
  assert.deepEqual(m.emojis, []);
  assert.equal(G.charadesRounds(4), 8);
  // skip once
  okOut(act(s, 1, { a: 'skip' }));
  assert.equal(errOf(act(s, 1, { a: 'skip' })), 'skip_used');
  // finish
  m.round = G.charadesRounds(4); m.scores = [100, 400, 250, 50];
  G.miniTick(s, m.endAt); // time is up -> reveal
  G.miniTick(s, m.revealUntil);
  assert.equal(s.phase, 'finished'); assert.equal(s.winner, 1);
  assert.match(s.mg!.summary!, /Bob wins with 400 points/);
});

test('emoji charades: every phrase can be typed and is unique', () => {
  const seen = new Set<string>();
  for (const x of G.CHARADES_PHRASES) { assert.match(x.w, /^[a-z]+( [a-z]+)*$/); assert.ok(!seen.has(x.w)); seen.add(x.w); }
  assert.ok(G.CHARADES_PHRASES.length >= 80);
  assert.equal(new Set(G.CHARADES_PALETTE).size, G.CHARADES_PALETTE.length, 'no duplicate emoji in the palette');
});

test('the new games work for 2, 3 and 4 players', () => {
  for (const game of ['memory', 'scramble', 'charades'] as G.GameId[]) for (const n of [2, 3, 4]) {
    const s = startN(game, n);
    for (let seat = 0; seat < n; seat++) JSON.stringify(G.miniView(s, seat, T0));
    assert.equal(G.miniTick(s, T0).changed, false);
  }
});
