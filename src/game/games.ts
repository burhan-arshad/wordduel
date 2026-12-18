// Pure rules for the two-player mini games (Tug of War, Word Chain, Draw and Guess, Connect Four).
// Same design as the WordDuel engine: server-authoritative, no I/O, fully unit-testable.
// The Durable Object only forwards intents to `miniAction`/`miniTick` and broadcasts what comes out.
import type { RoomState } from './engine';

export type GameId = 'wordduel' | 'tug' | 'chain' | 'draw' | 'connect4';
export const GAME_IDS: readonly GameId[] = ['wordduel', 'tug', 'chain', 'draw', 'connect4'];
export const isGameId = (v: unknown): v is GameId => typeof v === 'string' && (GAME_IDS as readonly string[]).includes(v);

type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });

export interface MiniEvent { kind: string; [k: string]: unknown }
export interface MiniOutcome {
  changed: boolean;          // state changed: save + broadcast the full snapshot
  finished: boolean;         // the match just ended
  events: MiniEvent[];       // short notifications for both players (sounds, toasts)
  light?: boolean;           // only the mini view changed (taps): send a small update instead of the full snapshot
  relay?: { to: number; payload: object }; // forward a small message to one seat without touching state
}
const NOTHING: MiniOutcome = { changed: false, finished: false, events: [] };

// WIN_POS is how many taps ahead you must get to drag the rope over. 80 (was 25) means a real fight: the rope no longer snaps over in a few clicks.
export const TUG = { COUNTDOWN_MS: 3500, ROUND_MS: 12_000, WIN_POS: 80, MAX_TAPS_PER_SEC: 12, FIRST_TO: 2, MAX_ROUNDS: 3, MAX_BATCH: 12 };
// Relaxed timer: 45 s per word at the start, shrinking 1 s every 3 words down to a 20 s floor. Each player gets 2 hints per game.
export const CHAIN = { MIN_LEN: 3, MAX_LEN: 20, START_MS: 45_000, MIN_MS: 20_000, KEEP: 400, HINTS_PER_GAME: 2 };
// Chill timer: 2 minutes per drawing. The guesser may ask the drawer for 1 hint per round (a hinted guess scores HINT_PENALTY less).
export const DRAW = { ROUNDS: 4, ROUND_MS: 120_000, REVEAL_MS: 6_000, MAX_HINT_LEN: 40, HINT_PENALTY: 20, MAX_STROKES: 250, MAX_POINTS: 6000, MAX_CHUNK: 80, MAX_GUESS_LEN: 40, KEEP_GUESSES: 30 };
export const C4 = { COLS: 7, ROWS: 6 };

// ---------------------------------------------------------------- state shapes
export interface TugState {
  kind: 'tug'; round: number; wins: [number, number]; pos: number; taps: [number, number]; total: [number, number];
  startAt: number; endAt: number; lastRound: { winner: number | null; reason: 'rope' | 'time' } | null; summary: string | null;
}
export interface ChainState {
  kind: 'chain'; words: { w: string; seat: number }[]; need: string; deadline: number; summary: string | null;
  hintsUsed: [number, number]; hint: { seat: number; need: string; text: string } | null; // a hint is private to the player who asked for it
}
export interface Stroke { id: string; c: number; w: number; pts: number[] } // pts is a flat [x0,y0,x1,y1,...] list, 0..1000
export interface DrawState {
  kind: 'draw'; round: number; scores: [number, number]; drawer: number; word: string; used: string[];
  stage: 'draw' | 'reveal'; endAt: number; revealUntil: number; strokes: Stroke[]; points: number;
  guesses: { seat: number; text: string }[]; skipUsed: boolean; last: { word: string; solved: boolean; gain: [number, number] } | null; summary: string | null;
  hint: DrawHint; // one hint per round, asked by the guesser and given by the drawer
}
export interface DrawHint { status: 'none' | 'asked' | 'given'; text: string | null; pos: number | null } // pos = index of a revealed letter
const noHint = (): DrawHint => ({ status: 'none', text: null, pos: null });
export interface C4State {
  kind: 'connect4'; board: number[]; moves: number; last: number | null; win: number[] | null; summary: string | null;
}
export type MiniState = TugState | ChainState | DrawState | C4State;

// ---------------------------------------------------------------- helpers
function finishMini(s: RoomState, winner: number | null, summary: string, now: number): void {
  s.phase = 'finished';
  s.winner = winner;
  s.endedAt = now;
  for (const p of s.players) p.playAgain = false;
  if (s.mg) s.mg.summary = summary;
}
const other = (seat: number) => 1 - seat;

/** Start (or restart) a mini game. `firstSeat` is the seat that moves/draws first. */
export function startMini(s: RoomState, now: number, rand: () => number = Math.random): void {
  const first = rand() < 0.5 ? 0 : 1;
  s.phase = 'playing';
  s.startedAt = now;
  s.endedAt = null;
  s.winner = null;
  s.turn = first;
  s.turnNumber = 1;
  for (const p of s.players) Object.assign(p, { ready: true, playAgain: false, attempts: 0, correct: 0, wrong: 0 });
  switch (s.game) {
    case 'connect4':
      s.mg = { kind: 'connect4', board: new Array(C4.COLS * C4.ROWS).fill(0), moves: 0, last: null, win: null, summary: null };
      break;
    case 'chain': {
      const letters = 'ABCDEFGHILMNOPRSTW';
      s.mg = { kind: 'chain', words: [], need: letters[Math.floor(rand() * letters.length)], deadline: now + CHAIN.START_MS, summary: null, hintsUsed: [0, 0], hint: null };
      break;
    }
    case 'tug':
      s.turn = -1;
      s.mg = { kind: 'tug', round: 1, wins: [0, 0], pos: 0, taps: [0, 0], total: [0, 0], startAt: now + TUG.COUNTDOWN_MS, endAt: now + TUG.COUNTDOWN_MS + TUG.ROUND_MS, lastRound: null, summary: null };
      break;
    case 'draw': {
      const word = pickWord([], rand);
      s.mg = { kind: 'draw', round: 1, scores: [0, 0], drawer: first, word, used: [word], stage: 'draw', endAt: now + DRAW.ROUND_MS, revealUntil: 0, strokes: [], points: 0, guesses: [], skipUsed: false, last: null, summary: null, hint: noHint() };
      break;
    }
    default:
      s.mg = null;
  }
}

/** The next time something happens by itself (timeout, countdown end...). The Durable Object sets its alarm from this. */
export function miniDeadline(s: RoomState): number | null {
  const m = s.mg;
  if (!m || s.phase !== 'playing') return null;
  switch (m.kind) {
    case 'tug': return m.endAt;
    case 'chain': return m.deadline;
    case 'draw': return m.stage === 'draw' ? m.endAt : m.revealUntil;
    default: return null;
  }
}

// ---------------------------------------------------------------- dispatch
export function miniAction(s: RoomState, seat: number, msg: { a?: unknown; [k: string]: unknown }, now: number, rand: () => number = Math.random): MiniOutcome | Fail {
  const m = s.mg;
  if (!m || s.game === 'wordduel') return fail('wrong_game', 'This room is not running a mini game.');
  if (typeof msg.a !== 'string') return fail('bad_message', 'Missing action.');
  // late taps / strokes that cross the final result on the wire are harmless: ignore them quietly
  if (s.phase === 'finished') return ['taps', 'stroke', 'clear', 'undo'].includes(msg.a) ? NOTHING : fail('match_over', 'The match is over.');
  if (s.phase !== 'playing') return fail('bad_phase', 'The game has not started.');
  let r: MiniOutcome | Fail;
  switch (m.kind) {
    case 'connect4': r = c4Action(s, m, seat, msg, now); break;
    case 'chain': r = chainAction(s, m, seat, msg, now, rand); break;
    case 'tug': r = tugAction(s, m, seat, msg, now); break;
    case 'draw': r = drawAction(s, m, seat, msg, now, rand); break;
  }
  if ('ok' in r) return r;
  if (r.changed || r.light) s.lastActivity = now;
  return r;
}

export function miniTick(s: RoomState, now: number, rand: () => number = Math.random): MiniOutcome {
  const m = s.mg;
  if (!m || s.phase !== 'playing') return NOTHING;
  switch (m.kind) {
    case 'tug': return tugTick(s, m, now);
    case 'chain': return chainTick(s, m, now);
    case 'draw': return drawTick(s, m, now, rand);
    default: return NOTHING;
  }
}

// ---------------------------------------------------------------- Connect Four
function c4Check(board: number[], idx: number): number[] | null {
  const me = board[idx];
  const r0 = Math.floor(idx / C4.COLS), c0 = idx % C4.COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [idx];
    for (const sign of [1, -1]) {
      let r = r0 + dr * sign, c = c0 + dc * sign;
      while (r >= 0 && r < C4.ROWS && c >= 0 && c < C4.COLS && board[r * C4.COLS + c] === me) {
        line.push(r * C4.COLS + c);
        r += dr * sign; c += dc * sign;
      }
    }
    if (line.length >= 4) return line;
  }
  return null;
}
export const c4Winner = c4Check; // exported for tests

function c4Action(s: RoomState, m: C4State, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  if (msg.a !== 'drop') return fail('unknown_action', 'Unknown action.');
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  const col = msg.col;
  if (typeof col !== 'number' || !Number.isInteger(col) || col < 0 || col >= C4.COLS) return fail('invalid_move', 'Pick one of the 7 columns.');
  let row = -1;
  for (let r = C4.ROWS - 1; r >= 0; r--) if (m.board[r * C4.COLS + col] === 0) { row = r; break; }
  if (row < 0) return fail('column_full', 'That column is full.');
  const idx = row * C4.COLS + col;
  m.board[idx] = seat + 1;
  m.moves++;
  m.last = idx;
  s.players[seat].attempts++;
  const line = c4Check(m.board, idx);
  if (line) {
    m.win = line;
    finishMini(s, seat, `${s.players[seat].nickname} connected four!`, now);
    return { changed: true, finished: true, events: [{ kind: 'drop', seat, col }] };
  }
  if (m.moves >= C4.COLS * C4.ROWS) {
    finishMini(s, null, 'The board is full. It is a draw!', now);
    return { changed: true, finished: true, events: [{ kind: 'drop', seat, col }] };
  }
  s.turn = other(seat);
  s.turnNumber++;
  return { changed: true, finished: false, events: [{ kind: 'drop', seat, col }] };
}

// ---------------------------------------------------------------- Word Chain hints
// Every letter has hint words (a chain can end on ANY letter, even Q, X or Z). A hint shows the beginning of a real
// word and its length, e.g. "A P _ _ _", and never the full word.
const HINT_BANK: Record<string, string> = {
  A: 'apple anchor animal autumn airport answer artist around amazing adventure agree alarm',
  B: 'banana bridge butter basket brother bright button breeze balance bottle blanket beauty',
  C: 'castle candle circle cousin cotton camera carpet creative charge cherry cloud coffee',
  D: 'dragon doctor dinner desert dolphin diamond delight danger donkey drawing dream double',
  E: 'eagle engine empire escape energy elephant evening effort early enough explore eleven',
  F: 'forest flower friend fabric family finger freedom fisher farmer fantasy frozen future',
  G: 'garden guitar golden galaxy ginger giant gather grape gentle glory ground growth',
  H: 'hammer harbor honey hunter history heaven horizon helmet happy hungry heart hollow',
  I: 'island insect iron ignore impact idea inside invite income indoor instant ice',
  J: 'jungle jacket jewel journey jelly juice jump justice junior jasmine joyful jaguar',
  K: 'kitchen kingdom kitten knight kettle kindness keyboard knowledge karate kidney kayak kernel',
  L: 'lemon ladder lantern library lizard listen luck laptop lesson legend lovely language',
  M: 'mango mirror monkey mountain market magic meadow memory muscle melody marble moment',
  N: 'nature needle night noble narrow network number nurse napkin nectar notice nephew',
  O: 'orange ocean office olive orbit outside oxygen owner object opinion outdoor ostrich',
  P: 'pencil planet pirate puzzle pillow purple pocket picture parrot peanut pepper palace',
  Q: 'queen quiet quick quote quiz queue question quality quarter quest quilt quack',
  R: 'rabbit rocket river rainbow ribbon rescue remote rhythm rubber rooster royal ranger',
  S: 'sunset spider silver summer simple shadow stream school silent spring sparrow system',
  T: 'tiger turtle temple tomato travel thunder tunnel tablet treasure tower teacher toast',
  U: 'umbrella unique uncle unit upper urban useful usual under unlock uphill update',
  V: 'violin village velvet valley victory vision volcano vanilla voice visitor vessel vapor',
  W: 'window winter wizard whisper wonder wallet water wisdom wagon walnut weather wheel',
  X: 'xylophone xenon xerox xylem xenial',
  Y: 'yellow yogurt yawn yacht yearly yonder young yard yesterday yoga yummy yarn',
  Z: 'zebra zipper zero zone zigzag zombie zenith zealous zodiac zoom zucchini zesty',
};
export const CHAIN_HINT_WORDS: Record<string, string[]> = Object.fromEntries(Object.entries(HINT_BANK).map(([k, v]) => [k, v.split(' ').map((w) => w.toUpperCase())]));

/** A partial word starting with `need` that is not used yet. The 1st hint shows 2 letters, the 2nd shows 3. Null if nothing is left. */
export function chainHint(need: string, used: string[], nth: number, rand: () => number = Math.random): string | null {
  const pool = (CHAIN_HINT_WORDS[need] ?? []).filter((w) => !used.includes(w));
  if (!pool.length) return null;
  const w = pool[Math.floor(rand() * pool.length)];
  const shown = Math.min(w.length - 1, nth <= 1 ? 2 : 3);
  return [...w].map((ch, i) => (i < shown ? ch : '_')).join(' ');
}

// ---------------------------------------------------------------- Word Chain
export function chainLimitMs(wordCount: number): number {
  return Math.max(CHAIN.MIN_MS, CHAIN.START_MS - Math.floor(wordCount / 3) * 1000);
}

export function validateChainWord(raw: unknown, need: string, used: string[]): { ok: true; word: string } | Fail {
  if (typeof raw !== 'string') return fail('invalid_word', 'Type a word.');
  const word = raw.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(word)) return fail('invalid_word', 'Use English letters only (A-Z), no spaces.');
  if (word.length < CHAIN.MIN_LEN || word.length > CHAIN.MAX_LEN) return fail('invalid_word', `Words need ${CHAIN.MIN_LEN}-${CHAIN.MAX_LEN} letters.`);
  if (word[0] !== need) return fail('wrong_letter', `Your word must start with ${need}.`);
  if (!/[AEIOUY]/.test(word) || /(.)\1\1/.test(word)) return fail('invalid_word', 'That does not look like a real word.');
  if (used.includes(word)) return fail('word_used', 'That word was already used.');
  return { ok: true, word };
}

function chainAction(s: RoomState, m: ChainState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (msg.a === 'giveup') {
    finishMini(s, other(seat), `${s.players[seat].nickname} gave up. ${s.players[other(seat)].nickname} wins!`, now);
    return { changed: true, finished: true, events: [] };
  }
  if (msg.a === 'hint') {
    if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
    if (now > m.deadline) return chainTick(s, m, now);
    const used = (m.hintsUsed ??= [0, 0]); // rooms saved before hints existed
    if (used[seat] >= CHAIN.HINTS_PER_GAME) return fail('no_hints_left', `You already used your ${CHAIN.HINTS_PER_GAME} hints in this game.`);
    const text = chainHint(m.need, m.words.map((x) => x.w), used[seat] + 1, rand);
    if (!text) return fail('no_hint', 'No hint available for this letter.');
    used[seat]++;
    m.hint = { seat, need: m.need, text };
    return { changed: true, finished: false, events: [{ kind: 'chain_hint', seat }] };
  }
  if (msg.a !== 'word') return fail('unknown_action', 'Unknown action.');
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  if (now > m.deadline) return chainTick(s, m, now); // too late: the timeout wins even if the alarm has not fired yet
  const v = validateChainWord(msg.word, m.need, m.words.map((x) => x.w));
  if (!v.ok) return v;
  m.words.push({ w: v.word, seat });
  if (m.words.length > CHAIN.KEEP) m.words.splice(0, m.words.length - CHAIN.KEEP);
  s.players[seat].attempts++;
  s.players[seat].correct++;
  m.need = v.word[v.word.length - 1];
  m.hint = null; // a hint only lives for the turn it was asked in
  m.deadline = now + chainLimitMs(s.players[0].attempts + s.players[1].attempts);
  s.turn = other(seat);
  s.turnNumber++;
  return { changed: true, finished: false, events: [{ kind: 'word', seat, word: v.word }] };
}

function chainTick(s: RoomState, m: ChainState, now: number): MiniOutcome {
  if (now < m.deadline) return NOTHING;
  const loser = s.turn;
  s.players[loser].wrong++;
  finishMini(s, other(loser), `${s.players[loser].nickname} ran out of time. ${s.players[other(loser)].nickname} wins!`, now);
  return { changed: true, finished: true, events: [{ kind: 'timeout', seat: loser }] };
}

// ---------------------------------------------------------------- Tug of War
function tugEndRound(s: RoomState, m: TugState, winner: number | null, reason: 'rope' | 'time', now: number): MiniOutcome {
  if (winner !== null) m.wins[winner]++;
  m.lastRound = { winner, reason };
  const events: MiniEvent[] = [{ kind: 'round', winner, reason, round: m.round }];
  const decided = m.wins[0] >= TUG.FIRST_TO || m.wins[1] >= TUG.FIRST_TO;
  if (decided || m.round >= TUG.MAX_ROUNDS) {
    for (const i of [0, 1]) s.players[i].attempts = m.total[i];
    const w = m.wins[0] === m.wins[1] ? null : m.wins[0] > m.wins[1] ? 0 : 1;
    const score = `${m.wins[0]}-${m.wins[1]}`;
    finishMini(s, w, w === null ? `Tied ${score}. Nobody could break the deadlock!` : `${s.players[w].nickname} wins the tug of war ${w === 0 ? score : `${m.wins[1]}-${m.wins[0]}`}!`, now);
    return { changed: true, finished: true, events };
  }
  m.round++;
  m.pos = 0;
  m.taps = [0, 0];
  m.startAt = now + TUG.COUNTDOWN_MS;
  m.endAt = m.startAt + TUG.ROUND_MS;
  return { changed: true, finished: false, events };
}

function tugAction(s: RoomState, m: TugState, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  if (msg.a !== 'taps') return fail('unknown_action', 'Unknown action.');
  const n = msg.n;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > TUG.MAX_BATCH) return fail('invalid_taps', 'Bad tap count.');
  if (now < m.startAt) return NOTHING;
  if (now > m.endAt) return tugTick(s, m, now);
  // a human cannot tap faster than the limit: excess taps (scripts, double-sends) are simply dropped
  const allowed = Math.floor(((now - m.startAt) / 1000) * TUG.MAX_TAPS_PER_SEC) + 3 - m.taps[seat];
  const accepted = Math.min(n, Math.max(0, allowed));
  if (accepted === 0) return NOTHING;
  m.taps[seat] += accepted;
  m.total[seat] += accepted;
  m.pos += (seat === 0 ? 1 : -1) * accepted;
  if (Math.abs(m.pos) >= TUG.WIN_POS) {
    m.pos = Math.max(-TUG.WIN_POS, Math.min(TUG.WIN_POS, m.pos));
    return tugEndRound(s, m, m.pos > 0 ? 0 : 1, 'rope', now);
  }
  return { changed: false, light: true, finished: false, events: [] };
}

function tugTick(s: RoomState, m: TugState, now: number): MiniOutcome {
  if (now < m.endAt) return NOTHING;
  const winner = m.pos === 0 ? null : m.pos > 0 ? 0 : 1;
  return tugEndRound(s, m, winner, 'time', now);
}

// ---------------------------------------------------------------- Draw and Guess
export const DRAW_WORDS = [
  'cat', 'dog', 'house', 'tree', 'sun', 'moon', 'star', 'car', 'bus', 'boat', 'plane', 'train', 'bike', 'fish', 'bird', 'horse', 'cow', 'duck', 'frog', 'snake',
  'apple', 'banana', 'mango', 'pizza', 'burger', 'cake', 'egg', 'bread', 'tea', 'cup', 'spoon', 'knife', 'chair', 'table', 'bed', 'door', 'window', 'clock', 'lamp', 'key',
  'phone', 'laptop', 'camera', 'guitar', 'drum', 'piano', 'book', 'pen', 'ball', 'kite', 'hat', 'shoe', 'sock', 'shirt', 'glasses', 'umbrella', 'bag', 'ring', 'crown', 'sword',
  'flower', 'leaf', 'rose', 'cloud', 'rain', 'rainbow', 'snowman', 'mountain', 'river', 'beach', 'island', 'volcano', 'fire', 'candle', 'heart', 'smile', 'eye', 'nose', 'hand', 'foot',
  'robot', 'rocket', 'ghost', 'dragon', 'pirate', 'castle', 'bridge', 'tent', 'tractor', 'bicycle', 'elephant', 'giraffe', 'lion', 'monkey', 'panda', 'penguin', 'turtle', 'butterfly', 'spider', 'bee',
  'cricket bat', 'football', 'trophy', 'medal', 'balloon', 'gift', 'clown', 'teapot', 'fan', 'ladder', 'scissors', 'toothbrush', 'television', 'ice cream', 'watermelon', 'carrot', 'pumpkin', 'cactus', 'palm tree', 'lighthouse',
];

function pickWord(used: string[], rand: () => number): string {
  const pool = DRAW_WORDS.filter((w) => !used.includes(w));
  const list = pool.length ? pool : DRAW_WORDS;
  return list[Math.floor(rand() * list.length)];
}
export const normGuess = (t: string) => t.toLowerCase().replace(/[^a-z]/g, '');

function drawStartRound(s: RoomState, m: DrawState, now: number, rand: () => number): void {
  m.round++;
  m.drawer = other(m.drawer);
  m.word = pickWord(m.used, rand);
  m.used.push(m.word);
  m.stage = 'draw';
  m.endAt = now + DRAW.ROUND_MS;
  m.strokes = [];
  m.points = 0;
  m.guesses = [];
  m.skipUsed = false;
  m.hint = noHint();
  s.turn = m.drawer;
  s.turnNumber++;
}

function drawReveal(s: RoomState, m: DrawState, solved: boolean, gain: [number, number], now: number): MiniOutcome {
  m.stage = 'reveal';
  m.revealUntil = now + DRAW.REVEAL_MS;
  m.last = { word: m.word, solved, gain };
  m.scores[0] += gain[0];
  m.scores[1] += gain[1];
  return { changed: true, finished: false, events: [{ kind: 'reveal', solved, word: m.word, gain }] };
}

function drawAction(s: RoomState, m: DrawState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (m.stage !== 'draw') return NOTHING;
  if (now > m.endAt) return drawTick(s, m, now, rand);
  const isDrawer = seat === m.drawer;
  switch (msg.a) {
    case 'stroke': {
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can draw.');
      const { id, c, w, pts } = msg as { id?: unknown; c?: unknown; w?: unknown; pts?: unknown };
      if (typeof id !== 'string' || id.length < 1 || id.length > 16) return fail('invalid_stroke', 'Bad stroke.');
      if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c > 6) return fail('invalid_stroke', 'Bad colour.');
      if (typeof w !== 'number' || !Number.isInteger(w) || w < 0 || w > 2) return fail('invalid_stroke', 'Bad brush size.');
      if (!Array.isArray(pts) || pts.length < 2 || pts.length > DRAW.MAX_CHUNK * 2 || pts.length % 2 !== 0) return fail('invalid_stroke', 'Bad stroke points.');
      const flat: number[] = [];
      for (const v of pts) {
        if (typeof v !== 'number' || !Number.isFinite(v)) return fail('invalid_stroke', 'Bad stroke points.');
        flat.push(Math.max(0, Math.min(1000, Math.round(v))));
      }
      if (m.points + flat.length / 2 > DRAW.MAX_POINTS) return fail('drawing_full', 'The canvas is full. Clear it to keep drawing.');
      const last = m.strokes[m.strokes.length - 1];
      if (last && last.id === id) last.pts.push(...flat);
      else {
        if (m.strokes.length >= DRAW.MAX_STROKES) return fail('drawing_full', 'Too many strokes. Clear the canvas.');
        m.strokes.push({ id, c, w, pts: flat });
      }
      m.points += flat.length / 2;
      return { changed: false, finished: false, events: [], relay: { to: other(seat), payload: { t: 'mgd', ev: 'stroke', id, c, w, pts: flat } } };
    }
    case 'clear':
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can clear.');
      m.strokes = []; m.points = 0;
      return { changed: false, finished: false, events: [], relay: { to: other(seat), payload: { t: 'mgd', ev: 'clear' } } };
    case 'undo': {
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can undo.');
      const gone = m.strokes.pop();
      if (gone) m.points -= gone.pts.length / 2;
      return { changed: false, finished: false, events: [], relay: { to: other(seat), payload: { t: 'mgd', ev: 'undo' } } };
    }
    case 'skip':
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can skip the word.');
      if (m.skipUsed) return fail('skip_used', 'You can skip only once per round.');
      m.skipUsed = true;
      m.word = pickWord(m.used, rand);
      m.used.push(m.word);
      m.strokes = []; m.points = 0; m.guesses = []; m.hint = noHint();
      return { changed: true, finished: false, events: [{ kind: 'skipped' }] };
    case 'hint_ask': {
      if (isDrawer) return fail('not_guesser', 'Only the guesser can ask for a hint.');
      const hint = (m.hint ??= noHint());
      if (hint.status === 'given') return fail('hint_used', 'You already got the hint for this word.');
      if (hint.status === 'asked') return fail('hint_pending', 'Already asked. Wait for your friend to answer.');
      hint.status = 'asked';
      return { changed: true, finished: false, events: [{ kind: 'hint_asked', seat }] };
    }
    case 'hint_give': {
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can give a hint.');
      const hint = (m.hint ??= noHint());
      if (hint.status !== 'asked') return fail('no_request', 'Nobody is asking for a hint right now.');
      if (msg.letter === true) { // reveal one random letter of the word
        const spots = [...m.word].map((ch, i) => (ch === ' ' ? -1 : i)).filter((i) => i >= 0);
        m.hint = { status: 'given', text: null, pos: spots[Math.floor(rand() * spots.length)] };
      } else {
        if (typeof msg.text !== 'string') return fail('invalid_hint', 'Type a hint or reveal a letter.');
        const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, DRAW.MAX_HINT_LEN);
        if (!normGuess(text)) return fail('invalid_hint', 'Type a hint or reveal a letter.');
        if (normGuess(text).includes(normGuess(m.word))) return fail('hint_leaks', 'The hint cannot contain the word itself!');
        m.hint = { status: 'given', text, pos: null };
      }
      return { changed: true, finished: false, events: [{ kind: 'hint_given', seat }] };
    }
    case 'hint_decline': {
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can answer a hint request.');
      const hint = (m.hint ??= noHint());
      if (hint.status !== 'asked') return fail('no_request', 'Nobody is asking for a hint right now.');
      m.hint = noHint(); // the guesser keeps their hint and may ask again
      return { changed: true, finished: false, events: [{ kind: 'hint_declined', seat }] };
    }
    case 'guess': {
      if (isDrawer) return fail('not_guesser', 'You are drawing. Let your friend guess!');
      if (typeof msg.text !== 'string') return fail('invalid_guess', 'Type a guess.');
      const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, DRAW.MAX_GUESS_LEN);
      if (!normGuess(text)) return fail('invalid_guess', 'Type a guess.');
      s.players[seat].attempts++;
      if (normGuess(text) === normGuess(m.word)) {
        const left = Math.max(0, Math.ceil((m.endAt - now) / 1000));
        const gain: [number, number] = [0, 0];
        gain[seat] = 100 + left - (m.hint?.status === 'given' ? DRAW.HINT_PENALTY : 0); // a hinted guess is worth a little less
        gain[m.drawer] = 60 + Math.floor(left / 2);
        s.players[seat].correct++;
        return drawReveal(s, m, true, gain, now);
      }
      s.players[seat].wrong++;
      m.guesses.push({ seat, text });
      if (m.guesses.length > DRAW.KEEP_GUESSES) m.guesses.shift();
      return { changed: true, finished: false, events: [{ kind: 'wrong_guess', seat, text }] };
    }
    default:
      return fail('unknown_action', 'Unknown action.');
  }
}

function drawTick(s: RoomState, m: DrawState, now: number, rand: () => number): MiniOutcome {
  if (m.stage === 'draw') {
    if (now < m.endAt) return NOTHING;
    return drawReveal(s, m, false, [0, 0], now);
  }
  if (now < m.revealUntil) return NOTHING;
  if (m.round >= DRAW.ROUNDS) {
    const [a, b] = m.scores;
    const w = a === b ? null : a > b ? 0 : 1;
    finishMini(s, w, w === null ? `A tie at ${a} points each!` : `${s.players[w].nickname} wins ${Math.max(a, b)} to ${Math.min(a, b)}!`, now);
    return { changed: true, finished: true, events: [] };
  }
  drawStartRound(s, m, now, rand);
  return { changed: true, finished: false, events: [{ kind: 'round_start', drawer: m.drawer }] };
}

// ---------------------------------------------------------------- personalised view (never leaks the secret word)
export function miniView(s: RoomState, seat: number, now: number) {
  const m = s.mg;
  if (!m) return null;
  const base = { kind: m.kind, summary: m.summary };
  switch (m.kind) {
    case 'connect4':
      return { ...base, board: m.board, last: m.last, win: m.win, moves: m.moves, cols: C4.COLS, rows: C4.ROWS };
    case 'chain':
      return { ...base, words: m.words.slice(-12), count: m.words.length, counts: [s.players[0].attempts, s.players[1].attempts], need: m.need, deadline: s.phase === 'playing' ? m.deadline : null, limitMs: chainLimitMs(s.players[0].attempts + s.players[1].attempts),
        hintsLeft: CHAIN.HINTS_PER_GAME - (m.hintsUsed?.[seat] ?? 0), hint: m.hint && m.hint.seat === seat && m.hint.need === m.need ? m.hint.text : null }; // the opponent never sees your hint
    case 'tug':
      return { ...base, round: m.round, rounds: TUG.MAX_ROUNDS, firstTo: TUG.FIRST_TO, wins: m.wins, pos: m.pos, winPos: TUG.WIN_POS, taps: m.taps, total: m.total, startAt: m.startAt, endAt: m.endAt, last: m.lastRound, roundMs: TUG.ROUND_MS, serverNow: now };
    case 'draw': {
      const reveal = m.stage === 'reveal' || s.phase === 'finished';
      const showWord = seat === m.drawer || reveal;
      return {
        ...base, round: m.round, rounds: DRAW.ROUNDS, scores: m.scores, drawer: m.drawer, stage: m.stage,
        word: showWord ? m.word : null, length: m.word.replace(/ /g, '').length, shape: [...m.word].map((ch, i) => (ch === ' ' ? ' ' : i === m.hint?.pos ? ch : '_')).join(''),
        hint: m.hint ?? noHint(), hintPenalty: DRAW.HINT_PENALTY,
        endAt: m.endAt, revealUntil: m.revealUntil, roundMs: DRAW.ROUND_MS, strokes: m.strokes, guesses: m.guesses, skipUsed: m.skipUsed, last: m.last,
      };
    }
  }
}
