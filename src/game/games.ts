// Pure rules for the 2-4 player mini games (Tug of War, Word Chain, Draw and Guess, Connect Four, Minesweeper Duel, Tic-Tac-Toe, Emoji Quiz).
// Same design as the WordDuel engine: server-authoritative, no I/O, fully unit-testable.
// The Durable Object only forwards intents to `miniAction`/`miniTick` and broadcasts what comes out.
// Every game works with 2, 3 or 4 players: with 2 players each game plays exactly like the original duel version.
import type { RoomState } from './engine';
import { isEnglishWord } from './dictionary';
import { WORDLE_SECRETS } from './wordle-words';

export type GameId = 'wordduel' | 'tug' | 'chain' | 'draw' | 'connect4' | 'mines' | 'tictactoe' | 'quiz' | 'memory' | 'scramble' | 'charades' | 'typing' | 'wordle' | 'codequiz' | 'bulls' | 'npat' | 'cricket' | 'snakes' | 'ludo';
export const GAME_IDS: readonly GameId[] = ['wordduel', 'tug', 'chain', 'draw', 'connect4', 'mines', 'tictactoe', 'quiz', 'memory', 'scramble', 'charades', 'typing', 'wordle', 'codequiz', 'bulls', 'npat', 'cricket', 'snakes', 'ludo'];
export const isGameId = (v: unknown): v is GameId => typeof v === 'string' && (GAME_IDS as readonly string[]).includes(v);
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });

export interface MiniEvent { kind: string; [k: string]: unknown }
export interface MiniOutcome {
  changed: boolean;          // state changed: save + broadcast the full snapshot
  finished: boolean;         // the match just ended
  events: MiniEvent[];       // short notifications for all players (sounds, toasts)
  light?: boolean;           // only the mini view changed (taps): send a small update instead of the full snapshot
  relay?: { to: number[]; payload: object }; // forward a small message to some seats without touching state
}
const NOTHING: MiniOutcome = { changed: false, finished: false, events: [] };

// WIN_POS is how many taps ahead of the best opponent you must get to drag the rope over.
export const TUG = { COUNTDOWN_MS: 3500, ROUND_MS: 12_000, WIN_POS: 80, MAX_TAPS_PER_SEC: 12, FIRST_TO: 2, MAX_ROUNDS: 3, MAX_BATCH: 12 };
// Relaxed timer: 45 s per word at the start, shrinking 1 s every 3 words down to a 20 s floor. Each player gets 2 hints per game.
export const CHAIN = { MIN_LEN: 3, MAX_LEN: 20, START_MS: 45_000, MIN_MS: 20_000, KEEP: 400, HINTS_PER_GAME: 2 };
// Chill timer: 2 minutes per drawing. ROUNDS is the 2-player length; every player draws twice (see drawRounds).
export const DRAW = { HARD_SHARE: 0.65, ROUNDS: 4, ROUND_MS: 120_000, REVEAL_MS: 6_000, MAX_HINT_LEN: 40, HINT_PENALTY: 20, MAX_STROKES: 250, MAX_POINTS: 6000, MAX_CHUNK: 80, MAX_GUESS_LEN: 40, KEEP_GUESSES: 30 };
export const drawRounds = (players: number): number => players * 2;
// Connect Four, Tic-Tac-Toe and Minesweeper grow with the number of players. The constants below are the 2-player sizes.
export const C4 = { COLS: 7, ROWS: 6 };
export const c4Dims = (players: number): { cols: number; rows: number } => ({ 2: { cols: 7, rows: 6 }, 3: { cols: 8, rows: 7 }, 4: { cols: 9, rows: 7 } }[players] ?? { cols: 7, rows: 6 });
export const TTT = { ROUNDS: 3, FIRST_TO: 2, NEXT_MS: 2500 };
/** 2 players: classic 3x3, best of 3. 3 players: 4x4. 4 players: 5x5 (three in a row). With 3 or 4 players everybody starts one round, most rounds won wins. */
export const tttDims = (players: number): { cols: number; rows: number; need: number; rounds: number; firstTo: number } =>
  players <= 2 ? { cols: 3, rows: 3, need: 3, rounds: TTT.ROUNDS, firstTo: TTT.FIRST_TO }
    : players === 3 ? { cols: 4, rows: 4, need: 3, rounds: 3, firstTo: 99 } : { cols: 5, rows: 5, need: 3, rounds: 4, firstTo: 99 };
export const MINES = { COLS: 6, ROWS: 6, BOMBS: 6 };
export const minesDims = (players: number): { cols: number; rows: number; bombs: number } =>
  players <= 2 ? { cols: MINES.COLS, rows: MINES.ROWS, bombs: MINES.BOMBS } : players === 3 ? { cols: 7, rows: 6, bombs: 8 } : { cols: 8, rows: 6, bombs: 10 };
export const QUIZ = { ROUNDS: 10, START_MS: 3000, CLUE_MS: 10_000, ROUND_MS: 25_000, REVEAL_MS: 3500, MAX_GUESS_LEN: 40, KEEP_WRONG: 8 };
export const SCRAMBLE = { ROUNDS: 10, START_MS: 3000, HINT_MS: 12_000, ROUND_MS: 30_000, REVEAL_MS: 3500, MAX_GUESS_LEN: 20, KEEP_WRONG: 8 };
export const MEMORY = { HIDE_MS: 1400 };
/** Memory Match: 4x4 (8 pairs) for 2 players, 5x4 (10 pairs) for 3, 6x4 (12 pairs) for 4. */
export const memoryDims = (players: number): { cols: number; rows: number } => (players <= 2 ? { cols: 4, rows: 4 } : players === 3 ? { cols: 5, rows: 4 } : { cols: 6, rows: 4 });
export const CHARADES = { ROUND_MS: 90_000, REVEAL_MS: 6_000, MAX_EMOJIS: 10, MAX_GUESS_LEN: 40, KEEP_GUESSES: 30 };
export const charadesRounds = (players: number): number => players * 2;

// ---------------------------------------------------------------- state shapes
export interface TugState {
  kind: 'tug'; round: number; wins: number[]; pos: number; taps: number[]; total: number[];
  startAt: number; endAt: number; lastRound: { winner: number | null; reason: 'rope' | 'time' } | null; summary: string | null;
}
export interface ChainState {
  kind: 'chain'; words: { w: string; seat: number }[]; need: string; deadline: number; summary: string | null;
  hintsUsed: number[]; hint: { seat: number; need: string; text: string } | null; // a hint is private to the player who asked for it
  out: boolean[]; // players who ran out of time or gave up (only possible with 3 or 4 players; with 2 the match ends right away)
}
export interface Stroke { id: string; c: number; w: number; pts: number[] } // pts is a flat [x0,y0,x1,y1,...] list, 0..1000
export interface DrawHint { status: 'none' | 'asked' | 'given'; text: string | null; pos: number | null; by: number | null } // pos = index of a revealed letter, by = who asked
export interface DrawState {
  kind: 'draw'; round: number; scores: number[]; drawer: number; word: string; used: string[];
  stage: 'draw' | 'reveal'; endAt: number; revealUntil: number; strokes: Stroke[]; points: number;
  guesses: { seat: number; text: string }[]; skipUsed: boolean; last: { word: string; solved: boolean; gain: number[]; by: number | null } | null; summary: string | null;
  hint: DrawHint; // one hint per round, asked by a guesser and given by the drawer
}
const noHint = (): DrawHint => ({ status: 'none', text: null, pos: null, by: null });
export interface C4State {
  kind: 'connect4'; board: number[]; cols: number; rows: number; moves: number; last: number | null; win: number[] | null; summary: string | null;
}
export interface TttState {
  kind: 'ttt'; board: number[]; cols: number; rows: number; need: number; rounds: number; firstTo: number; round: number; wins: number[]; first: number;
  stage: 'play' | 'between'; nextAt: number; win: number[] | null; last: { winner: number | null } | null; summary: string | null;
}
export interface MinesState {
  kind: 'mines'; cols: number; rows: number; bombs: number; out: boolean[];
  open: number[]; by: number[]; bomb: number[]; placed: boolean; item: number[]; bname: number[]; hit: number | null; last: number | null; summary: string | null;
}
export interface QuizState {
  kind: 'quiz'; round: number; scores: number[]; order: number[]; stage: 'ask' | 'reveal'; startAt: number; clueAt: number; endAt: number; revealUntil: number;
  clueOut: boolean; wrong: { seat: number; text: string }[]; last: { name: string; winner: number | null } | null; summary: string | null;
}
export interface MemoryState {
  kind: 'memory'; cols: number; rows: number; deck: number[]; matched: number[]; up: number[]; scores: number[];
  stage: 'pick' | 'hide'; hideAt: number; last: { seat: number; match: boolean } | null; summary: string | null;
}
export interface ScrambleState {
  kind: 'scramble'; round: number; scores: number[]; order: number[]; letters: string; stage: 'ask' | 'reveal'; startAt: number; hintAt: number; endAt: number; revealUntil: number;
  hintOut: boolean; wrong: { seat: number; text: string }[]; last: { word: string; winner: number | null } | null; summary: string | null;
}
export interface CharadesState {
  kind: 'charades'; round: number; scores: number[]; describer: number; word: string; used: string[]; stage: 'play' | 'reveal'; endAt: number; revealUntil: number;
  emojis: string[]; guesses: { seat: number; text: string }[]; skipUsed: boolean; last: { word: string; solved: boolean; gain: number[]; by: number | null } | null; summary: string | null;
}
export interface TypingState {
  kind: 'typing'; round: number; scores: number[]; order: number[]; stage: 'type' | 'reveal'; startAt: number; endAt: number; revealUntil: number;
  pos: number[]; doneAt: (number | null)[]; finishOrder: number[]; last: { text: string; order: number[]; wpm: (number | null)[]; gain: number[] } | null; summary: string | null;
}
export interface WordleState {
  kind: 'wordle'; round: number; scores: number[]; order: number[]; secret: string; stage: 'play' | 'reveal'; endAt: number; revealUntil: number;
  rows: { word: string; fb: number[] }[][]; last: { word: string; winner: number | null } | null; summary: string | null;
}
export interface CodeQuizState {
  kind: 'codequiz'; round: number; scores: number[]; order: number[]; perm: number[]; locked: boolean[]; stage: 'ask' | 'reveal'; startAt: number; endAt: number; revealUntil: number;
  last: { answer: string; why: string; winner: number | null } | null; summary: string | null;
}
export interface BullsState {
  kind: 'bulls'; secret: string; history: { seat: number; guess: string; bulls: number; cows: number }[]; used: number[]; summary: string | null;
}
export type MiniState = TugState | ChainState | DrawState | C4State | TttState | MinesState | QuizState | MemoryState | ScrambleState | CharadesState | TypingState | WordleState | CodeQuizState | BullsState | NpatState | CricketState | SnakesState | LudoState;
export interface NpatState {
  kind: 'npat'; round: number; scores: number[]; letters: string[]; stage: 'write' | 'vote' | 'result'; endAt: number; resultUntil: number;
  drafts: string[][]; submitted: boolean[]; votes: Record<string, number[]>; voteDone: boolean[]; last: { gain: number[]; pts: number[][] } | null; summary: string | null;
}
export interface CricketState {
  kind: 'cricket'; inning: number; batter: number; ball: number; scores: number[]; balls: number[]; outs: boolean[]; picks: (number | null)[]; stage: 'pick' | 'reveal'; endAt: number; revealUntil: number;
  last: { batter: number; picks: number[]; runs: number; out: boolean; ball: number } | null; log: { batter: number; ball: number; runs: number; out: boolean }[]; summary: string | null;
}
export interface SnakesState {
  kind: 'snakes'; pos: number[]; endAt: number; last: { seat: number; dice: number; from: number; to: number; via: 'ladder' | 'snake' | null; stay: boolean } | null; summary: string | null;
}
export interface LudoState {
  kind: 'ludo'; tokens: number[][]; stage: 'roll' | 'move'; dice: number | null; legal: number[]; sixes: number; endAt: number;
  last: { seat: number; dice: number; token: number | null; captured: { seat: number; token: number }[]; passed: boolean } | null; summary: string | null;
}

// ---------------------------------------------------------------- helpers
function finishMini(s: RoomState, winner: number | null, summary: string, now: number): void {
  s.phase = 'finished';
  s.winner = winner;
  s.endedAt = now;
  for (const p of s.players) p.playAgain = false;
  if (s.mg) s.mg.summary = summary;
}
const zeros = (n: number): number[] => new Array(n).fill(0);
const nextSeat = (s: RoomState, seat: number): number => (seat + 1) % s.players.length;
/** The next seat after `seat` that has not been eliminated. */
function nextAlive(s: RoomState, out: boolean[], seat: number): number {
  const n = s.players.length;
  for (let i = 1; i <= n; i++) { const j = (seat + i) % n; if (!out[j]) return j; }
  return seat;
}
const aliveSeats = (s: RoomState, out: boolean[]): number[] => s.players.map((_, i) => i).filter((i) => !out[i]);
/** The single seat with the highest value, or null when the top value is shared. */
function topSeat(values: number[]): number | null {
  const max = Math.max(...values);
  const best = values.flatMap((v, i) => (v === max ? [i] : []));
  return best.length === 1 ? best[0] : null;
}
const sortedDesc = (values: number[]): number[] => [...values].sort((a, b) => b - a);
const everyoneExcept = (s: RoomState, seat: number): number[] => s.players.map((_, i) => i).filter((i) => i !== seat);

/** Rooms saved before 2-4 player support hold fixed two-player arrays and no board sizes: fill in what is missing. */
function upgradeLegacy(s: RoomState): void {
  const m = s.mg;
  if (!m) return;
  const n = s.players.length;
  switch (m.kind) {
    case 'connect4': { const d = c4Dims(2); m.cols ??= d.cols; m.rows ??= d.rows; break; }
    case 'ttt': { const d = tttDims(2); m.cols ??= d.cols; m.rows ??= d.rows; m.need ??= d.need; m.rounds ??= d.rounds; m.firstTo ??= d.firstTo; break; }
    case 'mines': { const d = minesDims(2); m.cols ??= d.cols; m.rows ??= d.rows; m.bombs ??= d.bombs; m.out ??= new Array(n).fill(false); break; }
    case 'chain': m.out ??= new Array(n).fill(false); m.hintsUsed ??= zeros(n); break;
    case 'draw': m.hint ??= noHint(); m.hint.by ??= null; break;
    default: break;
  }
}

/** Start (or restart) a mini game for however many players are in the room (2 to 4). */
export function startMini(s: RoomState, now: number, rand: () => number = Math.random): void {
  const n = s.players.length;
  const first = Math.min(n - 1, Math.floor(rand() * n));
  s.phase = 'playing';
  s.startedAt = now;
  s.endedAt = null;
  s.winner = null;
  s.turn = first;
  s.turnNumber = 1;
  for (const p of s.players) Object.assign(p, { ready: true, playAgain: false, attempts: 0, correct: 0, wrong: 0 });
  switch (s.game) {
    case 'connect4': {
      const d = c4Dims(n);
      s.mg = { kind: 'connect4', board: zeros(d.cols * d.rows), cols: d.cols, rows: d.rows, moves: 0, last: null, win: null, summary: null };
      break;
    }
    case 'chain': {
      const letters = 'ABCDEFGHILMNOPRSTW';
      s.mg = { kind: 'chain', words: [], need: letters[Math.floor(rand() * letters.length)], deadline: now + CHAIN.START_MS, summary: null, hintsUsed: zeros(n), hint: null, out: new Array(n).fill(false) };
      break;
    }
    case 'tug':
      s.turn = -1;
      s.mg = { kind: 'tug', round: 1, wins: zeros(n), pos: 0, taps: zeros(n), total: zeros(n), startAt: now + TUG.COUNTDOWN_MS, endAt: now + TUG.COUNTDOWN_MS + TUG.ROUND_MS, lastRound: null, summary: null };
      break;
    case 'draw': {
      const word = pickWord([], rand);
      s.mg = { kind: 'draw', round: 1, scores: zeros(n), drawer: first, word, used: [word], stage: 'draw', endAt: now + DRAW.ROUND_MS, revealUntil: 0, strokes: [], points: 0, guesses: [], skipUsed: false, last: null, summary: null, hint: noHint() };
      break;
    }
    case 'tictactoe': {
      const d = tttDims(n);
      s.mg = { kind: 'ttt', board: zeros(d.cols * d.rows), cols: d.cols, rows: d.rows, need: d.need, rounds: d.rounds, firstTo: d.firstTo, round: 1, wins: zeros(n), first, stage: 'play', nextAt: 0, win: null, last: null, summary: null };
      break;
    }
    case 'mines': {
      const d = minesDims(n);
      const cells = d.cols * d.rows;
      const perm = shuffle(MINE_ITEMS.map((_, i) => i), rand);
      s.mg = {
        kind: 'mines', cols: d.cols, rows: d.rows, bombs: d.bombs, out: new Array(n).fill(false),
        open: zeros(cells), by: new Array(cells).fill(-1), bomb: zeros(cells), placed: false,
        item: Array.from({ length: cells }, (_, i) => perm[i % perm.length]),
        bname: Array.from({ length: cells }, () => Math.floor(rand() * MINE_BOMBS.length)),
        hit: null, last: null, summary: null,
      };
      break;
    }
    case 'quiz': {
      s.turn = -1; // everybody answers at the same time
      const order = shuffle(QUIZ_QUESTIONS.map((_, i) => i), rand).slice(0, QUIZ.ROUNDS);
      s.mg = { kind: 'quiz', round: 1, scores: zeros(n), order, stage: 'ask', startAt: 0, clueAt: 0, endAt: 0, revealUntil: 0, clueOut: false, wrong: [], last: null, summary: null };
      quizBegin(s.mg, now + QUIZ.START_MS);
      break;
    }
    case 'memory': {
      const d = memoryDims(n);
      const pairs = (d.cols * d.rows) / 2;
      const deck = shuffle([...Array(pairs).keys(), ...Array(pairs).keys()], rand);
      s.mg = { kind: 'memory', cols: d.cols, rows: d.rows, deck, matched: new Array(deck.length).fill(-1), up: [], scores: zeros(n), stage: 'pick', hideAt: 0, last: null, summary: null };
      break;
    }
    case 'scramble': {
      s.turn = -1;
      const order = shuffle(SCRAMBLE_WORDS.map((_, i) => i), rand).slice(0, SCRAMBLE.ROUNDS);
      s.mg = { kind: 'scramble', round: 1, scores: zeros(n), order, letters: '', stage: 'ask', startAt: 0, hintAt: 0, endAt: 0, revealUntil: 0, hintOut: false, wrong: [], last: null, summary: null };
      scrambleBegin(s.mg, now + SCRAMBLE.START_MS, rand);
      break;
    }
    case 'typing': {
      s.turn = -1;
      const order = shuffle(TYPING_TEXTS.map((_, i) => i), rand).slice(0, TYPING.ROUNDS);
      s.mg = { kind: 'typing', round: 1, scores: zeros(n), order, stage: 'type', startAt: 0, endAt: 0, revealUntil: 0, pos: zeros(n), doneAt: new Array(n).fill(null), finishOrder: [], last: null, summary: null };
      typingBegin(s, s.mg, now + TYPING.START_MS);
      break;
    }
    case 'wordle': {
      s.turn = -1;
      const order = shuffle(WORDLE_SECRETS.map((_, i) => i), rand).slice(0, WORDLE.ROUNDS);
      s.mg = { kind: 'wordle', round: 1, scores: zeros(n), order, secret: '', stage: 'play', endAt: 0, revealUntil: 0, rows: [], last: null, summary: null };
      wordleBegin(s, s.mg, now);
      break;
    }
    case 'codequiz': {
      s.turn = -1;
      const order = shuffle(CODE_QUESTIONS.map((_, i) => i), rand).slice(0, CODEQUIZ.ROUNDS);
      s.mg = { kind: 'codequiz', round: 1, scores: zeros(n), order, perm: [0, 1, 2, 3], locked: [], stage: 'ask', startAt: 0, endAt: 0, revealUntil: 0, last: null, summary: null };
      codeBegin(s, s.mg, now + CODEQUIZ.START_MS, rand);
      break;
    }
    case 'npat': {
      s.turn = -1;
      s.mg = { kind: 'npat', round: 1, scores: zeros(n), letters: shuffle(NPAT.LETTERS.split(''), rand).slice(0, NPAT.ROUNDS), stage: 'write', endAt: 0, resultUntil: 0, drafts: [], submitted: [], votes: {}, voteDone: [], last: null, summary: null };
      npatBegin(s, s.mg, now);
      break;
    }
    case 'cricket': {
      s.turn = 0;
      s.mg = { kind: 'cricket', inning: 0, batter: 0, ball: 0, scores: zeros(n), balls: zeros(n), outs: new Array(n).fill(false), picks: [], stage: 'pick', endAt: 0, revealUntil: 0, last: null, log: [], summary: null };
      cricketBegin(s, s.mg, now);
      break;
    }
    case 'snakes':
      s.mg = { kind: 'snakes', pos: zeros(n), endAt: now + SNAKES.TURN_MS, last: null, summary: null };
      break;
    case 'ludo':
      s.mg = { kind: 'ludo', tokens: Array.from({ length: n }, () => [-1, -1, -1, -1]), stage: 'roll', dice: null, legal: [], sixes: 0, endAt: now + LUDO.TURN_MS, last: null, summary: null };
      break;
    case 'bulls': {
      const secret = shuffle(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], rand).slice(0, BULLS.LEN).join('');
      s.mg = { kind: 'bulls', secret, history: [], used: zeros(n), summary: null };
      break;
    }
    case 'charades': {
      const word = pickPhrase([], rand);
      s.mg = { kind: 'charades', round: 1, scores: zeros(n), describer: first, word, used: [word], stage: 'play', endAt: now + CHARADES.ROUND_MS, revealUntil: 0, emojis: [], guesses: [], skipUsed: false, last: null, summary: null };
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
    case 'ttt': return m.stage === 'between' ? m.nextAt : null;
    case 'quiz': return m.stage === 'reveal' ? m.revealUntil : m.clueOut ? m.endAt : m.clueAt;
    case 'memory': return m.stage === 'hide' ? m.hideAt : null;
    case 'scramble': return m.stage === 'reveal' ? m.revealUntil : m.hintOut ? m.endAt : m.hintAt;
    case 'charades': return m.stage === 'play' ? m.endAt : m.revealUntil;
    case 'typing': return m.stage === 'type' ? m.endAt : m.revealUntil;
    case 'wordle': return m.stage === 'play' ? m.endAt : m.revealUntil;
    case 'codequiz': return m.stage === 'ask' ? m.endAt : m.revealUntil;
    case 'npat': return m.stage === 'result' ? m.resultUntil : m.endAt;
    case 'cricket': return m.stage === 'pick' ? m.endAt : m.revealUntil;
    case 'snakes': return m.endAt;
    case 'ludo': return m.endAt;
    default: return null;
  }
}

// ---------------------------------------------------------------- dispatch
export function miniAction(s: RoomState, seat: number, msg: { a?: unknown; [k: string]: unknown }, now: number, rand: () => number = Math.random): MiniOutcome | Fail {
  const m = s.mg;
  if (!m || s.game === 'wordduel') return fail('wrong_game', 'This room is not running a mini game.');
  if (typeof msg.a !== 'string') return fail('bad_message', 'Missing action.');
  // late taps / strokes that cross the final result on the wire are harmless: ignore them quietly
  if (s.phase === 'finished') return ['taps', 'stroke', 'clear', 'undo', 'answer', 'place', 'open', 'flip', 'add', 'type', 'pick', 'roll', 'move', 'draft', 'submit', 'vote', 'votedone'].includes(msg.a) ? NOTHING : fail('match_over', 'The match is over.');
  if (s.phase !== 'playing') return fail('bad_phase', 'The game has not started.');
  upgradeLegacy(s);
  let r: MiniOutcome | Fail;
  switch (m.kind) {
    case 'connect4': r = c4Action(s, m, seat, msg, now); break;
    case 'chain': r = chainAction(s, m, seat, msg, now, rand); break;
    case 'tug': r = tugAction(s, m, seat, msg, now); break;
    case 'draw': r = drawAction(s, m, seat, msg, now, rand); break;
    case 'ttt': r = tttAction(s, m, seat, msg, now); break;
    case 'mines': r = minesAction(s, m, seat, msg, now, rand); break;
    case 'quiz': r = quizAction(s, m, seat, msg, now); break;
    case 'memory': r = memoryAction(s, m, seat, msg, now); break;
    case 'scramble': r = scrambleAction(s, m, seat, msg, now, rand); break;
    case 'charades': r = charadesAction(s, m, seat, msg, now, rand); break;
    case 'typing': r = typingAction(s, m, seat, msg, now); break;
    case 'wordle': r = wordleAction(s, m, seat, msg, now); break;
    case 'codequiz': r = codeAction(s, m, seat, msg, now, rand); break;
    case 'bulls': r = bullsAction(s, m, seat, msg, now); break;
    case 'npat': r = npatAction(s, m, seat, msg, now); break;
    case 'cricket': r = cricketAction(s, m, seat, msg, now, rand); break;
    case 'snakes': r = snakesAction(s, m, seat, msg, now, rand); break;
    case 'ludo': r = ludoAction(s, m, seat, msg, now, rand); break;
  }
  if ('ok' in r) return r;
  if (r.changed || r.light) s.lastActivity = now;
  return r;
}

export function miniTick(s: RoomState, now: number, rand: () => number = Math.random): MiniOutcome {
  const m = s.mg;
  if (!m || s.phase !== 'playing') return NOTHING;
  upgradeLegacy(s);
  switch (m.kind) {
    case 'tug': return tugTick(s, m, now);
    case 'chain': return chainTick(s, m, now);
    case 'draw': return drawTick(s, m, now, rand);
    case 'ttt': return tttTick(s, m, now);
    case 'quiz': return quizTick(s, m, now);
    case 'memory': return memoryTick(s, m, now);
    case 'scramble': return scrambleTick(s, m, now, rand);
    case 'charades': return charadesTick(s, m, now, rand);
    case 'typing': return typingTick(s, m, now);
    case 'wordle': return wordleTick(s, m, now);
    case 'codequiz': return codeTick(s, m, now, rand);
    case 'npat': return npatTick(s, m, now);
    case 'cricket': return cricketTick(s, m, now, rand);
    case 'snakes': return snakesTick(s, m, now, rand);
    case 'ludo': return ludoTick(s, m, now, rand);
    default: return NOTHING;
  }
}

// ---------------------------------------------------------------- Connect Four (7x6 for 2 players, 8x7 for 3, 9x7 for 4; connect four)
/** The line of at least `need` equal discs through `idx`, as sorted indices, or null. */
export function lineThrough(board: number[], idx: number, cols: number, rows: number, need: number): number[] | null {
  const me = board[idx];
  if (!me) return null;
  const r0 = Math.floor(idx / cols), c0 = idx % cols;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [idx];
    for (const sign of [1, -1]) {
      let r = r0 + dr * sign, c = c0 + dc * sign;
      while (r >= 0 && r < rows && c >= 0 && c < cols && board[r * cols + c] === me) {
        line.push(r * cols + c);
        r += dr * sign; c += dc * sign;
      }
    }
    if (line.length >= need) return line.sort((a, b) => a - b);
  }
  return null;
}
export const c4Winner = (board: number[], idx: number, cols = C4.COLS, rows = C4.ROWS): number[] | null => lineThrough(board, idx, cols, rows, 4); // exported for tests

function c4Action(s: RoomState, m: C4State, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  if (msg.a !== 'drop') return fail('unknown_action', 'Unknown action.');
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  const col = msg.col;
  if (typeof col !== 'number' || !Number.isInteger(col) || col < 0 || col >= m.cols) return fail('invalid_move', `Pick one of the ${m.cols} columns.`);
  let row = -1;
  for (let r = m.rows - 1; r >= 0; r--) if (m.board[r * m.cols + col] === 0) { row = r; break; }
  if (row < 0) return fail('column_full', 'That column is full.');
  const idx = row * m.cols + col;
  m.board[idx] = seat + 1;
  m.moves++;
  m.last = idx;
  s.players[seat].attempts++;
  const line = lineThrough(m.board, idx, m.cols, m.rows, 4);
  if (line) {
    m.win = line;
    finishMini(s, seat, `${s.players[seat].nickname} connected four!`, now);
    return { changed: true, finished: true, events: [{ kind: 'drop', seat, col }] };
  }
  if (m.moves >= m.cols * m.rows) {
    finishMini(s, null, 'The board is full. It is a draw!', now);
    return { changed: true, finished: true, events: [{ kind: 'drop', seat, col }] };
  }
  s.turn = nextSeat(s, seat);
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
  X: 'xylophone xenon xerox xylem',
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
// 2 players: whoever runs out of time (or gives up) loses at once. With 3 or 4 players that player is knocked out and the others
// carry on; the last player still in wins.
export function chainLimitMs(wordCount: number): number {
  return Math.max(CHAIN.MIN_MS, CHAIN.START_MS - Math.floor(wordCount / 3) * 1000);
}

export function validateChainWord(raw: unknown, need: string, used: string[]): { ok: true; word: string } | Fail {
  if (typeof raw !== 'string') return fail('invalid_word', 'Type a word.');
  const word = raw.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(word)) return fail('invalid_word', 'Use English letters only (A-Z), no spaces.');
  if (word.length < CHAIN.MIN_LEN || word.length > CHAIN.MAX_LEN) return fail('invalid_word', `Words need ${CHAIN.MIN_LEN}-${CHAIN.MAX_LEN} letters.`);
  if (word[0] !== need) return fail('wrong_letter', `Your word must start with ${need}.`);
  if (used.includes(word)) return fail('word_used', 'That word was already used.');
  if (!isEnglishWord(word)) return fail('not_a_word', `"${word.toLowerCase()}" is not in the dictionary. Use a real English word.`);
  return { ok: true, word };
}

function chainEliminate(s: RoomState, m: ChainState, seat: number, why: 'timeout' | 'giveup', now: number): MiniOutcome {
  m.out[seat] = true;
  const name = s.players[seat].nickname;
  const alive = aliveSeats(s, m.out);
  if (alive.length <= 1) {
    const w = alive[0] ?? null;
    const winName = w === null ? '' : s.players[w].nickname;
    finishMini(s, w, why === 'timeout' ? `${name} ran out of time. ${winName} wins!` : `${name} gave up. ${winName} wins!`, now);
    return { changed: true, finished: true, events: why === 'timeout' ? [{ kind: 'timeout', seat }] : [] };
  }
  if (s.turn === seat) { // it was their turn: the next player still in gets a fresh clock
    s.turn = nextAlive(s, m.out, seat);
    s.turnNumber++;
    m.hint = null;
    m.deadline = now + chainLimitMs(s.players.reduce((a, p) => a + p.attempts, 0));
  }
  return { changed: true, finished: false, events: [{ kind: why === 'timeout' ? 'timeout' : 'gave_up', seat, out: true }] };
}

function chainAction(s: RoomState, m: ChainState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (m.out[seat]) return fail('eliminated', 'You are out of this game. Watch the others finish!');
  if (msg.a === 'giveup') return chainEliminate(s, m, seat, 'giveup', now);
  if (msg.a === 'hint') {
    if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
    if (now > m.deadline) return chainTick(s, m, now);
    const used = m.hintsUsed;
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
  m.deadline = now + chainLimitMs(s.players.reduce((a, p) => a + p.attempts, 0));
  s.turn = nextAlive(s, m.out, seat);
  s.turnNumber++;
  return { changed: true, finished: false, events: [{ kind: 'word', seat, word: v.word }] };
}

function chainTick(s: RoomState, m: ChainState, now: number): MiniOutcome {
  if (now < m.deadline) return NOTHING;
  const loser = s.turn;
  s.players[loser].wrong++;
  return chainEliminate(s, m, loser, 'timeout', now);
}

// ---------------------------------------------------------------- Tug of War
// 2 players: one rope, the knot moves with every tap. 3 or 4 players: everybody pulls for themselves; you win the round by getting
// WIN_POS taps ahead of the BEST of the others, or by having the most taps when time runs out. Best of 3 rounds either way.
function tugEndRound(s: RoomState, m: TugState, winner: number | null, reason: 'rope' | 'time', now: number): MiniOutcome {
  const n = s.players.length;
  if (winner !== null) m.wins[winner]++;
  m.lastRound = { winner, reason };
  const events: MiniEvent[] = [{ kind: 'round', winner, reason, round: m.round }];
  const decided = Math.max(...m.wins) >= TUG.FIRST_TO;
  if (decided || m.round >= TUG.MAX_ROUNDS) {
    for (let i = 0; i < n; i++) s.players[i].attempts = m.total[i];
    const w = topSeat(m.wins);
    const score = sortedDesc(m.wins).join('-');
    finishMini(s, w, w === null ? `Tied ${score}. Nobody could break the deadlock!` : `${s.players[w].nickname} wins the tug of war ${score}!`, now);
    return { changed: true, finished: true, events };
  }
  m.round++;
  m.pos = 0;
  m.taps = zeros(n);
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
  if (s.players.length === 2) { // classic rope: the knot position is the difference of the two players' taps
    m.pos += (seat === 0 ? 1 : -1) * accepted;
    if (Math.abs(m.pos) >= TUG.WIN_POS) {
      m.pos = Math.max(-TUG.WIN_POS, Math.min(TUG.WIN_POS, m.pos));
      return tugEndRound(s, m, m.pos > 0 ? 0 : 1, 'rope', now);
    }
  } else if (tugLead(m, seat) >= TUG.WIN_POS) {
    return tugEndRound(s, m, seat, 'rope', now);
  }
  return { changed: false, light: true, finished: false, events: [] };
}

/** How many taps `seat` is ahead of the best of the other players (negative when behind). */
export function tugLead(m: { taps: number[] }, seat: number): number {
  return m.taps[seat] - Math.max(...m.taps.filter((_, i) => i !== seat));
}

function tugTick(s: RoomState, m: TugState, now: number): MiniOutcome {
  if (now < m.endAt) return NOTHING;
  let winner: number | null;
  if (s.players.length === 2) winner = m.pos === 0 ? null : m.pos > 0 ? 0 : 1;
  else winner = Math.max(...m.taps) === 0 ? null : topSeat(m.taps);
  return tugEndRound(s, m, winner, 'time', now);
}

// ---------------------------------------------------------------- Draw and Guess
// Hard to draw, fun to guess. Every word has a category (shown to the guessers as a clue). About two thirds of the rounds use a HARD word.
export interface DrawWord { w: string; cat: string; hard: boolean }
const DRAW_SRC: Record<string, { medium: string; hard: string }> = {
  Animal: {
    medium: 'elephant|giraffe|penguin|turtle|butterfly|spider|monkey|owl|parrot|squirrel|crab|camel',
    hard: 'chameleon|octopus|flamingo|porcupine|hedgehog|kangaroo|peacock|scorpion|seahorse|jellyfish|woodpecker|armadillo|platypus|crocodile|caterpillar|rhinoceros|bat|snail|starfish|vulture',
  },
  Object: {
    medium: 'umbrella|ladder|scissors|toothbrush|teapot|lantern|backpack|keyboard|headphones|wheelchair|helicopter|wallet',
    hard: 'telescope|parachute|escalator|chandelier|lighthouse|microscope|submarine|hot air balloon|wheelbarrow|typewriter|hourglass|compass|binoculars|vending machine|skateboard|fire extinguisher|stethoscope|trampoline|lawn mower|washing machine|tape measure|cuckoo clock|megaphone|treasure map|bulldozer|satellite dish|snow globe|piggy bank|vacuum cleaner|sewing machine|jigsaw puzzle|drone|mousetrap|remote control',
  },
  Place: {
    medium: 'castle|bridge|farm|airport|hospital|zoo|library',
    hard: 'pyramid|eiffel tower|great wall|leaning tower|statue of liberty|taj mahal|igloo|windmill|desert island|cricket stadium|clock tower|railway station|construction site|haunted house|space station|ferris wheel|roller coaster|drive in cinema|post office',
  },
  Pakistan: {
    medium: 'rickshaw|kite flying|cricket match|chai stall|mango tree',
    hard: 'badshahi mosque|faisal mosque|minar e pakistan|truck art|carrom board|load shedding|shalwar kameez|eid shopping|wedding procession|donkey cart|cricket umpire|green passport|karachi beach|dhaba|mehndi design',
  },
  Food: {
    medium: 'spaghetti|sandwich|pancakes|popcorn|watermelon|pineapple|ice cream cone|hot dog|cupcake',
    hard: 'pomegranate|sushi|biryani|samosa|golgappa|jalebi|chapati|lollipop|noodles|mango shake|birthday cake|barbecue|cotton candy|fruit salad|french fries|pizza slice|kebab|dumplings|avocado',
  },
  Action: {
    medium: 'swimming|dancing|cooking|fishing|painting|climbing',
    hard: 'sleepwalking|juggling|sneezing|skydiving|brushing teeth|snoring|yawning|babysitting|flying a kite|waiting in line|arm wrestling|tug of war|taking a selfie|jumping rope|surfing|ice skating|weightlifting|cheating in exam|studying all night|missing the bus|shaking hands|blowing bubbles|riding a camel|planting a tree|crossing the road|walking the dog',
  },
  Idea: {
    medium: 'sunrise|shadow|echo|bubble|magic',
    hard: 'gravity|electricity|nightmare|friendship|jealousy|traffic jam|time travel|earthquake|hibernation|teamwork|pollution|recycling|photosynthesis|inflation|silence|rush hour|world peace|surprise|deadline|attendance|homesick|brainstorm|teenager|bedtime story|good luck|full moon|bad habit|first aid|stage fright',
  },
  Job: {
    medium: 'astronaut|firefighter|farmer|pilot|dentist|chef|teacher',
    hard: 'detective|magician|scientist|photographer|librarian|lifeguard|plumber|barber|referee|tailor|mechanic|postman|archaeologist|translator|auctioneer|puppeteer|beekeeper|bodyguard|weather reporter|taxi driver',
  },
  Nature: {
    medium: 'volcano|rainbow|desert|waterfall|cactus',
    hard: 'tornado|northern lights|avalanche|coral reef|sandstorm|lightning|iceberg|quicksand|solar eclipse|shooting star|monsoon|glacier|swamp|thunderstorm|tsunami|sunflower|bonfire|dust devil|foggy morning|snowflake',
  },
  Fun: {
    medium: 'chess|hockey|archery|trophy|scoreboard',
    hard: 'fencing|polo|snooker|marathon|dumbbells|mountain climbing|horse riding|bowling alley|goalkeeper|opening batsman|hat trick|penalty kick|slam dunk|tightrope|bungee jumping|karaoke|magic trick|fireworks|roller skates|water slide',
  },
  Fantasy: {
    medium: 'dragon|pirate|robot|ghost|mermaid',
    hard: 'vampire|wizard|unicorn|genie|zombie|werewolf|alien|superhero|haunted castle|pirate ship|magic carpet|treasure chest|monster|fairy tale|time machine|flying saucer|talking parrot|invisible man|sleeping beauty|sea monster',
  },
};
export const DRAW_BANK: DrawWord[] = Object.entries(DRAW_SRC).flatMap(([cat, t]) => [
  ...t.medium.split('|').map((w) => ({ w, cat, hard: false })),
  ...t.hard.split('|').map((w) => ({ w, cat, hard: true })),
]);
export const DRAW_WORDS: string[] = DRAW_BANK.map((x) => x.w);
const DRAW_INFO = new Map(DRAW_BANK.map((x) => [x.w, x] as const));
export const drawWordInfo = (w: string): DrawWord | undefined => DRAW_INFO.get(w);

function pickWord(used: string[], rand: () => number): string {
  const hard = rand() < DRAW.HARD_SHARE;
  const tier = DRAW_BANK.filter((x) => x.hard === hard && !used.includes(x.w));
  const any = DRAW_BANK.filter((x) => !used.includes(x.w));
  const list = tier.length ? tier : any.length ? any : DRAW_BANK;
  return list[Math.floor(rand() * list.length)].w;
}
export const normGuess = (t: string) => t.toLowerCase().replace(/[^a-z]/g, '');

function drawStartRound(s: RoomState, m: DrawState, now: number, rand: () => number): void {
  m.round++;
  m.drawer = nextSeat(s, m.drawer);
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

function drawReveal(s: RoomState, m: DrawState, solved: boolean, gain: number[], by: number | null, now: number): MiniOutcome {
  m.stage = 'reveal';
  m.revealUntil = now + DRAW.REVEAL_MS;
  m.last = { word: m.word, solved, gain, by };
  gain.forEach((g, i) => { m.scores[i] += g; });
  return { changed: true, finished: false, events: [{ kind: 'reveal', solved, word: m.word, gain, by }] };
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
      return { changed: false, finished: false, events: [], relay: { to: everyoneExcept(s, seat), payload: { t: 'mgd', ev: 'stroke', id, c, w, pts: flat } } };
    }
    case 'clear':
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can clear.');
      m.strokes = []; m.points = 0;
      return { changed: false, finished: false, events: [], relay: { to: everyoneExcept(s, seat), payload: { t: 'mgd', ev: 'clear' } } };
    case 'undo': {
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can undo.');
      const gone = m.strokes.pop();
      if (gone) m.points -= gone.pts.length / 2;
      return { changed: false, finished: false, events: [], relay: { to: everyoneExcept(s, seat), payload: { t: 'mgd', ev: 'undo' } } };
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
      if (isDrawer) return fail('not_guesser', 'Only a guesser can ask for a hint.');
      const hint = m.hint;
      if (hint.status === 'given') return fail('hint_used', 'The hint for this word was already given.');
      if (hint.status === 'asked') return fail('hint_pending', hint.by === seat ? 'Already asked. Wait for the drawer to answer.' : 'Somebody already asked. Wait for the drawer to answer.');
      m.hint = { status: 'asked', text: null, pos: null, by: seat };
      return { changed: true, finished: false, events: [{ kind: 'hint_asked', seat }] };
    }
    case 'hint_give': {
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can give a hint.');
      const hint = m.hint;
      if (hint.status !== 'asked') return fail('no_request', 'Nobody is asking for a hint right now.');
      if (msg.letter === true) { // reveal one random letter of the word
        const spots = [...m.word].map((ch, i) => (ch === ' ' ? -1 : i)).filter((i) => i >= 0);
        m.hint = { status: 'given', text: null, pos: spots[Math.floor(rand() * spots.length)], by: hint.by };
      } else {
        if (typeof msg.text !== 'string') return fail('invalid_hint', 'Type a hint or reveal a letter.');
        const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, DRAW.MAX_HINT_LEN);
        if (!normGuess(text)) return fail('invalid_hint', 'Type a hint or reveal a letter.');
        if (normGuess(text).includes(normGuess(m.word))) return fail('hint_leaks', 'The hint cannot contain the word itself!');
        m.hint = { status: 'given', text, pos: null, by: hint.by };
      }
      return { changed: true, finished: false, events: [{ kind: 'hint_given', seat }] };
    }
    case 'hint_decline': {
      if (!isDrawer) return fail('not_drawer', 'Only the drawer can answer a hint request.');
      if (m.hint.status !== 'asked') return fail('no_request', 'Nobody is asking for a hint right now.');
      const asker = m.hint.by;
      m.hint = noHint(); // the guessers keep their hint and may ask again
      return { changed: true, finished: false, events: [{ kind: 'hint_declined', seat, to: asker }] };
    }
    case 'guess': {
      if (isDrawer) return fail('not_guesser', 'You are drawing. Let the others guess!');
      if (typeof msg.text !== 'string') return fail('invalid_guess', 'Type a guess.');
      const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, DRAW.MAX_GUESS_LEN);
      if (!normGuess(text)) return fail('invalid_guess', 'Type a guess.');
      s.players[seat].attempts++;
      if (normGuess(text) === normGuess(m.word)) {
        const left = Math.max(0, Math.ceil((m.endAt - now) / 1000));
        const gain = zeros(s.players.length);
        gain[seat] = 100 + left - (m.hint.status === 'given' ? DRAW.HINT_PENALTY : 0); // a hinted guess is worth a little less
        gain[m.drawer] = 60 + Math.floor(left / 2);
        s.players[seat].correct++;
        return drawReveal(s, m, true, gain, seat, now);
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
    return drawReveal(s, m, false, zeros(s.players.length), null, now);
  }
  if (now < m.revealUntil) return NOTHING;
  if (m.round >= drawRounds(s.players.length)) {
    const w = topSeat(m.scores);
    const sorted = sortedDesc(m.scores);
    const text = w === null ? `A tie at ${sorted[0]} points each!`
      : s.players.length === 2 ? `${s.players[w].nickname} wins ${sorted[0]} to ${sorted[1]}!` : `${s.players[w].nickname} wins with ${sorted[0]} points!`;
    finishMini(s, w, text, now);
    return { changed: true, finished: true, events: [] };
  }
  drawStartRound(s, m, now, rand);
  return { changed: true, finished: false, events: [{ kind: 'round_start', drawer: m.drawer }] };
}

// ---------------------------------------------------------------- shared: shuffle
function shuffle<T>(arr: T[], rand: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------------------------------------------------------------- Tic-Tac-Toe
// 2 players: classic 3x3, best of 3 (X and O). 3 players: 4x4 board, 4 players: 5x5 board, three in a row, one round started by
// each player, most rounds won wins. Seat 0 plays X, seat 1 O, seat 2 and 3 get the triangle and the square.
export function tttLine(board: number[], cols = 3, rows = 3, need = 3): number[] | null {
  for (let i = 0; i < board.length; i++) { const l = lineThrough(board, i, cols, rows, need); if (l) return l; }
  return null;
}

function tttEndRound(s: RoomState, m: TttState, winner: number | null, now: number, events: MiniEvent[]): MiniOutcome {
  if (winner !== null) m.wins[winner]++;
  m.last = { winner };
  events.push({ kind: 'round', winner, reason: 'line', round: m.round });
  const decided = Math.max(...m.wins) >= m.firstTo;
  if (decided || m.round >= m.rounds) {
    const w = topSeat(m.wins);
    const score = sortedDesc(m.wins).join('-');
    finishMini(s, w, w === null ? `Tied ${score}. Nobody could break the deadlock!` : `${s.players[w].nickname} wins ${score}!`, now);
    return { changed: true, finished: true, events };
  }
  m.stage = 'between';
  m.nextAt = now + TTT.NEXT_MS;
  s.turn = -1; // nobody's turn while the finished board is on show
  return { changed: true, finished: false, events };
}

function tttAction(s: RoomState, m: TttState, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  if (msg.a !== 'place') return fail('unknown_action', 'Unknown action.');
  if (m.stage !== 'play') return NOTHING; // a click that crossed the end of the round on the wire
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  const cell = msg.cell;
  const cells = m.cols * m.rows;
  if (typeof cell !== 'number' || !Number.isInteger(cell) || cell < 0 || cell >= cells) return fail('invalid_move', `Pick one of the ${cells} squares.`);
  if (m.board[cell] !== 0) return fail('cell_taken', 'That square is already taken.');
  m.board[cell] = seat + 1;
  s.players[seat].attempts++;
  const events: MiniEvent[] = [{ kind: 'place', seat, cell }];
  const line = lineThrough(m.board, cell, m.cols, m.rows, m.need);
  if (line) { m.win = line; return tttEndRound(s, m, seat, now, events); }
  if (m.board.every((v) => v !== 0)) return tttEndRound(s, m, null, now, events);
  s.turn = nextSeat(s, seat);
  s.turnNumber++;
  return { changed: true, finished: false, events };
}

function tttTick(s: RoomState, m: TttState, now: number): MiniOutcome {
  if (m.stage !== 'between' || now < m.nextAt) return NOTHING;
  m.round++;
  m.board = zeros(m.cols * m.rows);
  m.win = null;
  m.first = nextSeat(s, m.first);
  m.stage = 'play';
  m.nextAt = 0;
  s.turn = m.first;
  s.turnNumber++;
  return { changed: true, finished: false, events: [{ kind: 'round_start', drawer: m.first }] };
}

// ---------------------------------------------------------------- Minesweeper Duel (student edition)
// Every box hides a student thing. Some boxes hide a "bomb" (a bad day at uni). You take turns opening boxes; whoever opens
// a bomb is out. With 2 players that ends the game at once; with 3 or 4 the others carry on and the last one standing wins.
// A safe box shows how many bombs hide in the (up to 8) boxes around it. The very first box is always safe, and so are all its
// neighbours, so the game never ends on move one. Bombs are placed on that first move and never leave the server.
export const MINE_ITEMS: [string, string][] = [
  ['✏️', 'Pencil'], ['🖊️', 'Pen'], ['📒', 'Notes'], ['☕', 'Chai'], ['🥟', 'Samosa'], ['🧮', 'Calculator'], ['🎫', 'Bus Pass'], ['🔋', 'Power Bank'],
  ['🎧', 'Headphones'], ['💻', 'Laptop'], ['🎒', 'Backpack'], ['🪪', 'ID Card'], ['🖍️', 'Highlighter'], ['📏', 'Ruler'], ['✂️', 'Scissors'], ['📎', 'Paper Clip'],
  ['📚', 'Library Book'], ['📱', 'Mobile'], ['🔌', 'Charger'], ['⏰', 'Alarm Clock'], ['🧃', 'Juice Box'], ['🍛', 'Biryani'], ['🥪', 'Sandwich'], ['🍟', 'Fries'],
  ['🍪', 'Biscuits'], ['🥤', 'Cold Drink'], ['🧴', 'Water Bottle'], ['☂️', 'Umbrella'], ['🚲', 'Bicycle'], ['🔦', 'Torch'], ['🖨️', 'Printer'], ['🗓️', 'Timetable'],
  ['🍕', 'Pizza'], ['🧢', 'Cap'], ['🍱', 'Lunch Box'], ['🗒️', 'Sticky Notes'], ['📓', 'Diary'], ['🎓', 'Degree'],
];
export const MINE_BOMBS: [string, string][] = [
  ['📝', 'Surprise Test'], ['🕯️', 'Load Shedding'], ['📋', 'Short Attendance'], ['⏳', 'Assignment Deadline'], ['💸', 'Fee Challan'],
  ['📵', 'Wi-Fi Down'], ['🪫', 'Dead Battery'], ['🚦', 'Traffic Jam'], ['🧑‍🏫', 'Teacher Checking Bags'], ['🌧️', 'Rain on Exam Day'],
];

function mineNeighbors(i: number, cols: number, rows: number): number[] {
  const r = Math.floor(i / cols), c = i % cols, out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) out.push(rr * cols + cc);
  }
  return out;
}

function minesAction(s: RoomState, m: MinesState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (msg.a !== 'open') return fail('unknown_action', 'Unknown action.');
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  const n = m.cols * m.rows;
  const cell = msg.cell;
  if (typeof cell !== 'number' || !Number.isInteger(cell) || cell < 0 || cell >= n) return fail('invalid_move', 'Pick one of the boxes.');
  if (m.open[cell]) return fail('already_open', 'That box is already open.');
  if (!m.placed) { // first move: no bomb in this box or next to it
    const banned = new Set([cell, ...mineNeighbors(cell, m.cols, m.rows)]);
    for (const i of shuffle([...Array(n).keys()].filter((x) => !banned.has(x)), rand).slice(0, m.bombs)) m.bomb[i] = 1;
    m.placed = true;
  }
  m.open[cell] = 1;
  m.by[cell] = seat;
  m.last = cell;
  s.players[seat].attempts++;
  if (m.bomb[cell]) {
    m.hit = cell;
    m.out[seat] = true;
    s.players[seat].wrong++;
    const name = MINE_BOMBS[m.bname[cell]][1];
    const alive = aliveSeats(s, m.out);
    const events: MiniEvent[] = [{ kind: 'open', seat, cell, bomb: true, name, out: true }];
    if (alive.length === 1) {
      const w = alive[0];
      finishMini(s, w, s.players.length === 2 ? `${s.players[seat].nickname} opened "${name}"! ${s.players[w].nickname} wins!` : `${s.players[seat].nickname} opened "${name}"! ${s.players[w].nickname} is the last one standing!`, now);
      return { changed: true, finished: true, events };
    }
    s.turn = nextAlive(s, m.out, seat);
    s.turnNumber++;
    return { changed: true, finished: false, events };
  }
  s.players[seat].correct++;
  const events: MiniEvent[] = [{ kind: 'open', seat, cell, bomb: false }];
  const safeOpen = m.open.reduce((a, v, i) => a + (v && !m.bomb[i] ? 1 : 0), 0);
  if (safeOpen >= n - m.bombs) {
    finishMini(s, null, m.out.some(Boolean) ? 'Every safe box is open. The players still in share the win: a draw!' : 'Every safe box is open and nobody hit a bomb. It is a draw!', now);
    return { changed: true, finished: true, events };
  }
  s.turn = nextAlive(s, m.out, seat);
  s.turnNumber++;
  return { changed: true, finished: false, events };
}

// ---------------------------------------------------------------- Emoji / Icon Quiz (student objects)
// All players answer at the same time. The emoji shows right away, a written clue appears after 10 s. First correct answer scores.
export interface QuizQ { e: string; name: string; alt: string[]; clue: string }
export const QUIZ_QUESTIONS: QuizQ[] = [
  { e: '🧮', name: 'Calculator', alt: [], clue: 'Maths paper ka best friend.' },
  { e: '🚌', name: 'Bus', alt: ['coaster', 'van'], clue: 'Takes you to university every morning.' },
  { e: '🍽️🥪', name: 'Canteen', alt: ['cafeteria', 'cafe'], clue: 'Where students eat between classes.' },
  { e: '🖊️', name: 'Pen', alt: ['ballpen', 'ballpoint', 'ballpoint pen'], clue: 'Used to write answers in the exam.' },
  { e: '📒', name: 'Notebook', alt: ['notes', 'copy', 'register'], clue: 'You copy the lecture into this.' },
  { e: '☕', name: 'Chai', alt: ['tea'], clue: 'The favourite drink of every study break.' },
  { e: '🥟', name: 'Samosa', alt: ['samosay'], clue: 'Triangle snack that is always sold out at the canteen.' },
  { e: '🔋', name: 'Power Bank', alt: ['powerbank'], clue: 'Saves your phone when it hits 1%.' },
  { e: '🎧', name: 'Headphones', alt: ['headphone', 'earphones', 'earphone', 'earbuds'], clue: 'You wear them on your ears to block the noise.' },
  { e: '💻', name: 'Laptop', alt: ['computer', 'notebook computer'], clue: 'Used for assignments and for Netflix.' },
  { e: '🎒', name: 'Backpack', alt: ['bag', 'schoolbag', 'school bag', 'bagpack'], clue: 'You carry your books in this.' },
  { e: '🪪', name: 'ID Card', alt: ['idcard', 'student card', 'studentcard', 'card'], clue: 'The guard at the gate asks for this.' },
  { e: '🖍️', name: 'Highlighter', alt: ['marker', 'highlighters'], clue: 'Makes the important lines yellow.' },
  { e: '📏', name: 'Ruler', alt: ['scale', 'foot ruler'], clue: 'Draws straight lines.' },
  { e: '✂️', name: 'Scissors', alt: ['scissor', 'qainchi'], clue: 'Cuts paper, chart and sometimes classes.' },
  { e: '📎', name: 'Paper Clip', alt: ['paperclip', 'clip'], clue: 'Holds your pages together.' },
  { e: '📚', name: 'Books', alt: ['book', 'library', 'textbooks'], clue: 'A pile of these is waiting before finals.' },
  { e: '🏫', name: 'University', alt: ['school', 'college', 'campus', 'varsity'], clue: 'The place where all the classes happen.' },
  { e: '📱', name: 'Mobile', alt: ['phone', 'mobile phone', 'cellphone', 'smartphone'], clue: 'Always in your hand, even in class.' },
  { e: '🔌', name: 'Charger', alt: ['plug', 'cable', 'adapter'], clue: 'Your phone is asking for this.' },
  { e: '⏰', name: 'Alarm Clock', alt: ['alarm', 'clock'], clue: 'Wakes you up for the 8am class (and gets snoozed).' },
  { e: '🎓', name: 'Degree', alt: ['graduation', 'convocation', 'graduate'], clue: 'What you get after years of hard work.' },
  { e: '📝', name: 'Exam', alt: ['test', 'paper', 'quiz', 'surprise test'], clue: 'Everyone dreams about forgetting to study for this.' },
  { e: '🧃', name: 'Juice Box', alt: ['juice', 'juicebox'], clue: 'A small box with a straw.' },
  { e: '🍛', name: 'Biryani', alt: ['biriyani'], clue: 'The best lunch on Friday.' },
  { e: '🥪', name: 'Sandwich', alt: ['sandwhich', 'club sandwich'], clue: 'Two slices of bread with something in the middle.' },
  { e: '🍟', name: 'Fries', alt: ['french fries', 'chips'], clue: 'Crispy potato sticks with ketchup.' },
  { e: '🚲', name: 'Bicycle', alt: ['bike', 'cycle'], clue: 'Two wheels, no petrol.' },
  { e: '☂️', name: 'Umbrella', alt: ['chatri', 'chhatri'], clue: 'Keeps you dry on the way to class.' },
  { e: '🕯️🔌', name: 'Load Shedding', alt: ['loadshedding', 'power cut', 'powercut', 'light gayi', 'no electricity'], clue: 'When the electricity disappears at the worst time.' },
  { e: '📶', name: 'WiFi', alt: ['wi-fi', 'wi fi', 'internet', 'wifi router'], clue: 'Everyone asks for the password.' },
  { e: '🧑‍🏫', name: 'Teacher', alt: ['sir', 'miss', 'professor', 'lecturer', 'madam'], clue: 'Stands in front of the class and explains.' },
  { e: '🧴', name: 'Water Bottle', alt: ['bottle', 'waterbottle', 'water'], clue: 'You refill it at the water cooler.' },
  { e: '🍪', name: 'Biscuit', alt: ['biscuits', 'cookie', 'cookies'], clue: 'Goes very well with chai.' },
  { e: '🖨️', name: 'Printer', alt: ['print', 'photocopier'], clue: 'Runs out of ink right before the deadline.' },
  { e: '📋✅', name: 'Attendance', alt: ['attendance sheet', 'roll call', 'roll number'], clue: 'The teacher calls your name and you say "present".' },
  { e: '🗓️', name: 'Timetable', alt: ['time table', 'schedule', 'datesheet', 'date sheet'], clue: 'Tells you which class is when.' },
  { e: '🥤', name: 'Cold Drink', alt: ['colddrink', 'soda', 'soft drink', 'pepsi', 'cola', 'coke'], clue: 'Fizzy and cold, sold in a bottle.' },
  { e: '🏆', name: 'Trophy', alt: ['cup', 'prize', 'medal'], clue: 'You win this on sports day.' },
  { e: '🔦', name: 'Torch', alt: ['flashlight', 'flash light'], clue: 'Handy when the lights go out.' },
];

function quizBegin(m: QuizState, startAt: number): void {
  m.stage = 'ask';
  m.startAt = startAt;
  m.clueAt = startAt + QUIZ.CLUE_MS;
  m.endAt = startAt + QUIZ.ROUND_MS;
  m.revealUntil = 0;
  m.clueOut = false;
  m.wrong = [];
}
const quizQ = (m: QuizState): QuizQ => QUIZ_QUESTIONS[m.order[m.round - 1]];
export const quizIsCorrect = (q: QuizQ, text: string): boolean => {
  const g = normGuess(text);
  return !!g && [q.name, ...q.alt].some((a) => normGuess(a) === g);
};

function quizReveal(m: QuizState, winner: number | null, now: number): MiniOutcome {
  const q = quizQ(m);
  m.stage = 'reveal';
  m.revealUntil = now + QUIZ.REVEAL_MS;
  m.last = { name: q.name, winner };
  return { changed: true, finished: false, events: [{ kind: 'qresult', winner, name: q.name }] };
}

function quizAction(s: RoomState, m: QuizState, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  if (msg.a !== 'answer') return fail('unknown_action', 'Unknown action.');
  if (m.stage !== 'ask' || now < m.startAt) return NOTHING; // too early, or the round was just decided
  if (now >= m.endAt) return quizTick(s, m, now);
  if (typeof msg.text !== 'string') return fail('invalid_guess', 'Type an answer.');
  const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, QUIZ.MAX_GUESS_LEN);
  if (!normGuess(text)) return fail('invalid_guess', 'Type an answer.');
  s.players[seat].attempts++;
  if (quizIsCorrect(quizQ(m), text)) {
    m.scores[seat]++;
    s.players[seat].correct++;
    return quizReveal(m, seat, now);
  }
  s.players[seat].wrong++;
  m.wrong.push({ seat, text });
  if (m.wrong.length > QUIZ.KEEP_WRONG) m.wrong.shift();
  return { changed: true, finished: false, events: [{ kind: 'wrong_answer', seat, text }] };
}

function quizTick(s: RoomState, m: QuizState, now: number): MiniOutcome {
  if (m.stage === 'ask') {
    if (now >= m.endAt) return quizReveal(m, null, now);
    if (!m.clueOut && now >= m.clueAt) { m.clueOut = true; return { changed: true, finished: false, events: [{ kind: 'clue' }] }; }
    return NOTHING;
  }
  if (now < m.revealUntil) return NOTHING;
  if (m.round >= QUIZ.ROUNDS) {
    const w = topSeat(m.scores);
    const sorted = sortedDesc(m.scores);
    const text = w === null ? `A tie at ${sorted[0]} points each!`
      : s.players.length === 2 ? `${s.players[w].nickname} wins ${sorted[0]} to ${sorted[1]}!` : `${s.players[w].nickname} wins with ${sorted[0]} points!`;
    finishMini(s, w, text, now);
    return { changed: true, finished: true, events: [] };
  }
  m.round++;
  quizBegin(m, now);
  return { changed: true, finished: false, events: [{ kind: 'round_start' }] };
}

// ---------------------------------------------------------------- Memory Match
// Flip two cards per turn. A match scores a pair and you play again; a miss turns both cards back after a moment and the next player
// goes. Face-down cards never leave the server: only flipped and matched cards are sent. Most pairs wins.
export const MEMORY_EMOJI = ['✏️', '📒', '☕', '🥟', '🧮', '🎫', '🔋', '🎧', '💻', '🎒', '🪪', '📏', '✂️', '📎', '📚', '📱', '🔌', '⏰', '🧃', '🍛', '🥪', '🍟', '🍪', '🥤'];

function memoryAction(s: RoomState, m: MemoryState, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  if (msg.a !== 'flip') return fail('unknown_action', 'Unknown action.');
  if (m.stage !== 'pick') return NOTHING; // the two cards of a miss are still showing
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  const cell = msg.cell;
  if (typeof cell !== 'number' || !Number.isInteger(cell) || cell < 0 || cell >= m.deck.length) return fail('invalid_move', 'Pick one of the cards.');
  if (m.matched[cell] >= 0 || m.up.includes(cell)) return fail('already_open', 'That card is already face up.');
  m.up.push(cell);
  const events: MiniEvent[] = [{ kind: 'flip', seat, cell }];
  if (m.up.length === 1) return { changed: true, finished: false, events };
  const [a, b] = m.up;
  s.players[seat].attempts++;
  if (m.deck[a] === m.deck[b]) {
    m.matched[a] = seat; m.matched[b] = seat;
    m.scores[seat]++;
    s.players[seat].correct++;
    m.up = [];
    m.last = { seat, match: true };
    events.push({ kind: 'match', seat });
    if (m.matched.every((x) => x >= 0)) {
      const w = topSeat(m.scores);
      const sorted = sortedDesc(m.scores);
      finishMini(s, w, w === null ? `A tie at ${sorted[0]} pairs each!` : s.players.length === 2 ? `${s.players[w].nickname} wins ${sorted[0]} to ${sorted[1]}!` : `${s.players[w].nickname} wins with ${sorted[0]} pairs!`, now);
      return { changed: true, finished: true, events };
    }
    return { changed: true, finished: false, events }; // a match: same player goes again
  }
  s.players[seat].wrong++;
  m.stage = 'hide';
  m.hideAt = now + MEMORY.HIDE_MS;
  m.last = { seat, match: false };
  events.push({ kind: 'nomatch', seat });
  return { changed: true, finished: false, events };
}

function memoryTick(s: RoomState, m: MemoryState, now: number): MiniOutcome {
  if (m.stage !== 'hide' || now < m.hideAt) return NOTHING;
  m.up = [];
  m.stage = 'pick';
  s.turn = nextSeat(s, s.turn);
  s.turnNumber++;
  return { changed: true, finished: false, events: [] };
}

// ---------------------------------------------------------------- Word Scramble
// The letters of a word are mixed up. Everybody unscrambles at the same time; the first correct answer scores. Any real English word that
// uses exactly the same letters counts too (listen/silent). The category is shown at once, the first letter after 12 seconds.
export interface ScrambleWord { w: string; cat: string }
const SCRAMBLE_SRC: Record<string, string> = {
  School: 'student|teacher|chapter|library|notebook|homework|science|history|diploma|lecture|campus|pencil|eraser|project|subject|geometry|algebra|grammar|lesson|result',
  Food: 'biscuit|chicken|noodles|pancake|popcorn|pumpkin|tomato|cabbage|chocolate|sandwich|mushroom|broccoli|spinach|pudding|banana|orange|yogurt|cucumber|pomegranate|vanilla',
  Animal: 'giraffe|dolphin|penguin|kangaroo|leopard|monkey|rabbit|spider|turtle|buffalo|peacock|panther|octopus|dragonfly|sparrow|donkey|crocodile|squirrel',
  Nature: 'thunder|rainbow|volcano|glacier|jungle|desert|forest|meadow|island|sunset|planet|galaxy|tornado|blizzard|canyon|mountain|waterfall',
  Tech: 'keyboard|computer|battery|charger|monitor|printer|network|internet|website|software|browser|android|camera|speaker|password',
  Home: 'blanket|curtain|pillow|mirror|kitchen|window|ladder|bucket|lantern|wallet|umbrella|scissors|toaster|bicycle|helmet|cupboard|carpet',
  Sports: 'cricket|football|tennis|hockey|stadium|trophy|referee|wicket|bowler|batsman|umpire|racket|marathon|champion|goalpost',
  Travel: 'airport|passport|luggage|station|journey|tourist|highway|harbour|compass|ticket|hotel|holiday|suitcase|airplane|adventure',
};
export const SCRAMBLE_WORDS: ScrambleWord[] = Object.entries(SCRAMBLE_SRC).flatMap(([cat, list]) => list.split('|').map((w) => ({ w, cat })));
const sortLetters = (w: string): string => [...w].sort().join('');

function scrambleLetters(word: string, rand: () => number): string {
  for (let i = 0; i < 20; i++) { const j = shuffle([...word], rand).join(''); if (j !== word) return j; }
  return [...word].reverse().join('');
}
function scrambleBegin(m: ScrambleState, startAt: number, rand: () => number): void {
  m.stage = 'ask';
  m.startAt = startAt;
  m.hintAt = startAt + SCRAMBLE.HINT_MS;
  m.endAt = startAt + SCRAMBLE.ROUND_MS;
  m.revealUntil = 0;
  m.hintOut = false;
  m.wrong = [];
  m.letters = scrambleLetters(SCRAMBLE_WORDS[m.order[m.round - 1]].w, rand);
}
const scrambleQ = (m: ScrambleState): ScrambleWord => SCRAMBLE_WORDS[m.order[m.round - 1]];
/** The right word, or another real English word made of exactly the same letters. */
export function scrambleIsCorrect(word: string, text: string): boolean {
  const g = normGuess(text);
  if (!g || g.length !== word.length) return false;
  return g === word || (isEnglishWord(g) && sortLetters(g) === sortLetters(word));
}

function scrambleReveal(m: ScrambleState, winner: number | null, now: number): MiniOutcome {
  m.stage = 'reveal';
  m.revealUntil = now + SCRAMBLE.REVEAL_MS;
  m.last = { word: scrambleQ(m).w, winner };
  return { changed: true, finished: false, events: [{ kind: 'qresult', winner, name: scrambleQ(m).w }] };
}

function scrambleAction(s: RoomState, m: ScrambleState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (msg.a !== 'answer') return fail('unknown_action', 'Unknown action.');
  if (m.stage !== 'ask' || now < m.startAt) return NOTHING;
  if (now >= m.endAt) return scrambleTick(s, m, now, rand);
  if (typeof msg.text !== 'string') return fail('invalid_guess', 'Type an answer.');
  const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, SCRAMBLE.MAX_GUESS_LEN);
  if (!normGuess(text)) return fail('invalid_guess', 'Type an answer.');
  s.players[seat].attempts++;
  if (scrambleIsCorrect(scrambleQ(m).w, text)) {
    m.scores[seat]++;
    s.players[seat].correct++;
    return scrambleReveal(m, seat, now);
  }
  s.players[seat].wrong++;
  m.wrong.push({ seat, text });
  if (m.wrong.length > SCRAMBLE.KEEP_WRONG) m.wrong.shift();
  return { changed: true, finished: false, events: [{ kind: 'wrong_answer', seat, text }] };
}

function scrambleTick(s: RoomState, m: ScrambleState, now: number, rand: () => number): MiniOutcome {
  if (m.stage === 'ask') {
    if (now >= m.endAt) return scrambleReveal(m, null, now);
    if (!m.hintOut && now >= m.hintAt) { m.hintOut = true; return { changed: true, finished: false, events: [{ kind: 'clue' }] }; }
    return NOTHING;
  }
  if (now < m.revealUntil) return NOTHING;
  if (m.round >= SCRAMBLE.ROUNDS) {
    const w = topSeat(m.scores);
    const sorted = sortedDesc(m.scores);
    finishMini(s, w, w === null ? `A tie at ${sorted[0]} points each!` : s.players.length === 2 ? `${s.players[w].nickname} wins ${sorted[0]} to ${sorted[1]}!` : `${s.players[w].nickname} wins with ${sorted[0]} points!`, now);
    return { changed: true, finished: true, events: [] };
  }
  m.round++;
  scrambleBegin(m, now, rand);
  return { changed: true, finished: false, events: [{ kind: 'round_start' }] };
}

// ---------------------------------------------------------------- Emoji Charades
// Like Draw & Guess, but the describer can only use emoji: pick up to 10 from the palette to hint at a secret phrase. Everybody else guesses.
export const CHARADES_PALETTE = [
  '😀', '😂', '😭', '😡', '😴', '🤒', '😱', '🥶', '🥵', '🤔', '😍', '🤯', '👶', '👦', '👧', '👨', '👩', '👴', '🧙', '🤴', '👮', '🐶', '🐱', '🐴', '🐘', '🐍', '🐟', '🐦', '🐒', '🐑',
  '🍎', '🍌', '🍕', '🍔', '🍚', '🍦', '🎂', '☕', '🥤', '🍗', '⚽', '🏏', '🏀', '🎬', '🎵', '🎸', '📚', '✏️', '💻', '📱', '🚗', '🚌', '✈️', '🚀', '🚲', '🏠', '🏫', '🏥', '🏖️', '⛰️',
  '🌧️', '☀️', '🌙', '⭐', '🔥', '💧', '❄️', '⚡', '💰', '🎁', '🔑', '⏰', '💣', '👑', '❤️', '👍', '🚫', '➕', '➡️', '❓', '🌳', '🌊', '🎈', '🕯️',
];
export interface CharadesPhrase { w: string; cat: string }
const CHARADES_SRC: Record<string, string> = {
  Event: 'birthday party|eid shopping|wedding|rainy day|movie night|camping trip|sports day|school picnic|exam stress|online class|fire drill|graduation day',
  Place: 'library|airport|hospital|shopping mall|swimming pool|train station|police station|beach holiday|haunted house|space station|zoo|cricket stadium',
  Food: 'biryani|pizza|mango shake|cold drink|ice cream|birthday cake|hot tea|french fries|samosa|burger|chocolate|fruit salad',
  Action: 'sleeping|cooking|haircut|taking a selfie|paying bills|brushing teeth|crossing the road|studying all night|missing the bus|flying a kite|fishing|dancing',
  Nature: 'thunderstorm|earthquake|snowman|sandstorm|volcano|rainbow|full moon|shooting star|tsunami|sunrise',
  Thing: 'mobile phone|alarm clock|school bus|load shedding|traffic jam|fire alarm|rocket launch|pirate ship|time machine|treasure map|football match|cricket match',
  Job: 'doctor|teacher|astronaut|farmer|pilot|firefighter|dentist|chef|police officer|taxi driver',
  Story: 'superhero|dragon|mermaid|vampire|zombie|genie|alien|robot|wizard|magic carpet',
};
export const CHARADES_PHRASES: CharadesPhrase[] = Object.entries(CHARADES_SRC).flatMap(([cat, list]) => list.split('|').map((w) => ({ w, cat })));
const CHARADES_INFO = new Map(CHARADES_PHRASES.map((x) => [x.w, x] as const));

function pickPhrase(used: string[], rand: () => number): string {
  const pool = CHARADES_PHRASES.filter((x) => !used.includes(x.w));
  const list = pool.length ? pool : CHARADES_PHRASES;
  return list[Math.floor(rand() * list.length)].w;
}

function charadesReveal(m: CharadesState, solved: boolean, gain: number[], by: number | null, now: number): MiniOutcome {
  m.stage = 'reveal';
  m.revealUntil = now + CHARADES.REVEAL_MS;
  m.last = { word: m.word, solved, gain, by };
  gain.forEach((g, i) => { m.scores[i] += g; });
  return { changed: true, finished: false, events: [{ kind: 'reveal', solved, word: m.word, gain, by }] };
}

function charadesAction(s: RoomState, m: CharadesState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (m.stage !== 'play') return NOTHING;
  if (now > m.endAt) return charadesTick(s, m, now, rand);
  const isDescriber = seat === m.describer;
  switch (msg.a) {
    case 'add':
      if (!isDescriber) return fail('not_describer', 'Only the describer can pick emoji.');
      if (typeof msg.e !== 'string' || !CHARADES_PALETTE.includes(msg.e)) return fail('invalid_emoji', 'Pick an emoji from the palette.');
      if (m.emojis.length >= CHARADES.MAX_EMOJIS) return fail('too_many', `You can use at most ${CHARADES.MAX_EMOJIS} emoji. Undo one or clear.`);
      m.emojis.push(msg.e);
      return { changed: true, finished: false, events: [] };
    case 'undo':
      if (!isDescriber) return fail('not_describer', 'Only the describer can undo.');
      m.emojis.pop();
      return { changed: true, finished: false, events: [] };
    case 'clear':
      if (!isDescriber) return fail('not_describer', 'Only the describer can clear.');
      m.emojis = [];
      return { changed: true, finished: false, events: [] };
    case 'skip':
      if (!isDescriber) return fail('not_describer', 'Only the describer can skip the phrase.');
      if (m.skipUsed) return fail('skip_used', 'You can skip only once per round.');
      m.skipUsed = true;
      m.word = pickPhrase(m.used, rand);
      m.used.push(m.word);
      m.emojis = []; m.guesses = [];
      return { changed: true, finished: false, events: [{ kind: 'skipped' }] };
    case 'guess': {
      if (isDescriber) return fail('not_guesser', 'You are describing. Let the others guess!');
      if (typeof msg.text !== 'string') return fail('invalid_guess', 'Type a guess.');
      const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, CHARADES.MAX_GUESS_LEN);
      if (!normGuess(text)) return fail('invalid_guess', 'Type a guess.');
      s.players[seat].attempts++;
      if (normGuess(text) === normGuess(m.word)) {
        const left = Math.max(0, Math.ceil((m.endAt - now) / 1000));
        const gain = zeros(s.players.length);
        gain[seat] = 100 + left;
        gain[m.describer] = 60 + Math.floor(left / 2);
        s.players[seat].correct++;
        return charadesReveal(m, true, gain, seat, now);
      }
      s.players[seat].wrong++;
      m.guesses.push({ seat, text });
      if (m.guesses.length > CHARADES.KEEP_GUESSES) m.guesses.shift();
      return { changed: true, finished: false, events: [{ kind: 'wrong_guess', seat, text }] };
    }
    default:
      return fail('unknown_action', 'Unknown action.');
  }
}

function charadesTick(s: RoomState, m: CharadesState, now: number, rand: () => number): MiniOutcome {
  if (m.stage === 'play') {
    if (now < m.endAt) return NOTHING;
    return charadesReveal(m, false, zeros(s.players.length), null, now);
  }
  if (now < m.revealUntil) return NOTHING;
  if (m.round >= charadesRounds(s.players.length)) {
    const w = topSeat(m.scores);
    const sorted = sortedDesc(m.scores);
    finishMini(s, w, w === null ? `A tie at ${sorted[0]} points each!` : s.players.length === 2 ? `${s.players[w].nickname} wins ${sorted[0]} to ${sorted[1]}!` : `${s.players[w].nickname} wins with ${sorted[0]} points!`, now);
    return { changed: true, finished: true, events: [] };
  }
  m.round++;
  m.describer = nextSeat(s, m.describer);
  m.word = pickPhrase(m.used, rand);
  m.used.push(m.word);
  m.stage = 'play';
  m.endAt = now + CHARADES.ROUND_MS;
  m.emojis = []; m.guesses = []; m.skipUsed = false;
  s.turn = m.describer;
  s.turnNumber++;
  return { changed: true, finished: false, events: [{ kind: 'round_start', drawer: m.describer }] };
}

// ---------------------------------------------------------------- Typing Race
// Everybody types the same text. Progress bars update live. Finishing first is worth the most points; 3 rounds, most points wins.
// The server only trusts what it can check: it compares the typed text with the real text and caps the speed (no pasting).
export const TYPING_TEXTS: string[] = [
  'The quick brown fox jumps over the lazy dog.',
  'git commit -m "fix bug" && git push origin main',
  'for i in range(10): print(i * i)',
  'const sum = (a, b) => a + b; console.log(sum(2, 3));',
  'There are only two hard things in computer science: cache invalidation and naming things.',
  'SELECT name, marks FROM students WHERE marks > 80 ORDER BY marks DESC;',
  'while (true) { if (coffee === 0) break; study(); }',
  'It works on my machine, said every student before the demo failed.',
  'Debugging is like being the detective in a crime movie where you are also the murderer.',
  'int main() { printf("Hello, World!"); return 0; }',
  'First solve the problem. Then, write the code.',
  'The best way to learn programming is to write programs and break them.',
  'def greet(name): return f"Hello, {name}!"',
  'Never trust a deadline that starts after the exam is over.',
  'chmod 755 script.sh && ./script.sh',
  'Keep calm, clear the cache and restart the server.',
  'npm install && npm run build && npm start',
  'A good programmer looks both ways before crossing a one-way street.',
  'Late night assignments, cold chai and one last bug to fix.',
  '<div class="card"><h1>Hello</h1></div>',
  'if (x > 0) { x--; } else { x = 10; }',
  'import numpy as np; a = np.array([1, 2, 3])',
  'Talk is cheap. Show me the code.',
  'Every expert was once a beginner who did not quit.',
  'Semicolons are the punctuation that separates working code from errors.',
  'ping google.com -n 4 && ipconfig /all',
];
export const TYPING = { ROUNDS: 3, START_MS: 3000, ROUND_MS: 60_000, GRACE_MS: 10_000, REVEAL_MS: 5000, MAX_CPS: 22, POINTS: [5, 3, 2, 1], MAX_EXTRA: 8 };
const typingText = (m: TypingState): string => TYPING_TEXTS[m.order[m.round - 1]];
const commonPrefix = (a: string, b: string): number => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };

function typingBegin(s: RoomState, m: TypingState, startAt: number): void {
  const n = s.players.length;
  m.stage = 'type';
  m.startAt = startAt;
  m.endAt = startAt + TYPING.ROUND_MS;
  m.revealUntil = 0;
  m.pos = zeros(n);
  m.doneAt = new Array(n).fill(null);
  m.finishOrder = [];
}

function typingEnd(s: RoomState, m: TypingState, now: number): MiniOutcome {
  const text = typingText(m);
  const gain = zeros(s.players.length);
  m.finishOrder.forEach((seat, rank) => { gain[seat] = TYPING.POINTS[rank] ?? 0; m.scores[seat] += gain[seat]; });
  const wpm = s.players.map((_, i) => (m.doneAt[i] === null ? null : Math.round((text.length / 5) / (Math.max(1, (m.doneAt[i] as number) - m.startAt) / 60000))));
  m.stage = 'reveal';
  m.revealUntil = now + TYPING.REVEAL_MS;
  m.last = { text, order: [...m.finishOrder], wpm, gain };
  return { changed: true, finished: false, events: [{ kind: 'typing_result', order: [...m.finishOrder] }] };
}

function typingAction(s: RoomState, m: TypingState, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  if (msg.a !== 'type') return fail('unknown_action', 'Unknown action.');
  if (m.stage !== 'type' || now < m.startAt || m.doneAt[seat] !== null) return NOTHING;
  if (now >= m.endAt) return typingTick(s, m, now);
  const target = typingText(m);
  if (typeof msg.text !== 'string' || msg.text.length > target.length + TYPING.MAX_EXTRA) return fail('invalid_text', 'Bad text.');
  const allowed = Math.floor(((now - m.startAt) / 1000) * TYPING.MAX_CPS) + TYPING.MAX_EXTRA; // nobody types (or pastes) faster than this
  const ok = commonPrefix(msg.text, target);
  m.pos[seat] = Math.min(ok, allowed);
  if (msg.text === target && target.length <= allowed) {
    m.doneAt[seat] = now;
    m.finishOrder.push(seat);
    s.players[seat].correct++;
    if (m.finishOrder.length === s.players.length) return typingEnd(s, m, now);
    if (m.finishOrder.length === 1) m.endAt = Math.min(m.endAt, now + TYPING.GRACE_MS); // the others have a few seconds left
    return { changed: true, finished: false, events: [{ kind: 'typed', seat }] };
  }
  return { changed: false, light: true, finished: false, events: [] };
}

function typingTick(s: RoomState, m: TypingState, now: number): MiniOutcome {
  if (m.stage === 'type') return now >= m.endAt ? typingEnd(s, m, now) : NOTHING;
  if (now < m.revealUntil) return NOTHING;
  if (m.round >= TYPING.ROUNDS) {
    const w = topSeat(m.scores);
    const sorted = sortedDesc(m.scores);
    finishMini(s, w, w === null ? `A tie at ${sorted[0]} points each!` : s.players.length === 2 ? `${s.players[w].nickname} wins ${sorted[0]} to ${sorted[1]}!` : `${s.players[w].nickname} wins with ${sorted[0]} points!`, now);
    for (let i = 0; i < s.players.length; i++) s.players[i].attempts = m.scores[i];
    return { changed: true, finished: true, events: [] };
  }
  m.round++;
  typingBegin(s, m, now);
  return { changed: true, finished: false, events: [{ kind: 'round_start' }] };
}

// ---------------------------------------------------------------- Word Guess (Wordle style race)
// A secret 5-letter word. Everybody guesses at the same time (6 guesses each, real words only). Green = right letter in the right spot,
// yellow = in the word but elsewhere, grey = not in the word. You only see your own letters; the others only see your colours.
// The first player to find the word wins the round (faster = more points). 5 rounds, most points wins.
export const WORDLE = { ROUNDS: 5, LEN: 5, MAX_GUESSES: 6, ROUND_MS: 150_000, REVEAL_MS: 4500 };

/** 2 = right letter, right place; 1 = letter is in the word elsewhere; 0 = not in the word (repeated letters are counted correctly). */
export function wordleFeedback(secret: string, guess: string): number[] {
  const fb = new Array(guess.length).fill(0);
  const left: Record<string, number> = {};
  for (let i = 0; i < secret.length; i++) { if (guess[i] === secret[i]) fb[i] = 2; else left[secret[i]] = (left[secret[i]] ?? 0) + 1; }
  for (let i = 0; i < guess.length; i++) { if (fb[i] === 0 && (left[guess[i]] ?? 0) > 0) { fb[i] = 1; left[guess[i]]--; } }
  return fb;
}
function wordleBegin(s: RoomState, m: WordleState, now: number): void {
  m.stage = 'play';
  m.endAt = now + WORDLE.ROUND_MS;
  m.revealUntil = 0;
  m.rows = s.players.map(() => []);
  m.secret = WORDLE_SECRETS[m.order[m.round - 1]];
}
function wordleReveal(m: WordleState, winner: number | null, now: number, gain = 0): MiniOutcome {
  if (winner !== null) m.scores[winner] += gain;
  m.stage = 'reveal';
  m.revealUntil = now + WORDLE.REVEAL_MS;
  m.last = { word: m.secret, winner };
  return { changed: true, finished: false, events: [{ kind: 'qresult', winner, name: m.secret }] };
}
function wordleAction(s: RoomState, m: WordleState, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  if (msg.a !== 'guess') return fail('unknown_action', 'Unknown action.');
  if (m.stage !== 'play') return NOTHING;
  if (now >= m.endAt) return wordleTick(s, m, now);
  if (typeof msg.text !== 'string') return fail('invalid_guess', 'Type a 5 letter word.');
  const word = msg.text.trim().toLowerCase();
  if (!/^[a-z]{5}$/.test(word)) return fail('invalid_guess', 'A guess is a word with exactly 5 letters.');
  if (m.rows[seat].length >= WORDLE.MAX_GUESSES) return fail('no_guesses_left', 'You used all 6 guesses this round. Wait for the others.');
  if (!isEnglishWord(word)) return fail('not_a_word', `"${word}" is not in the dictionary.`);
  if (m.rows[seat].some((r) => r.word === word)) return fail('duplicate_guess', 'You already tried that word.');
  const fb = wordleFeedback(m.secret, word);
  m.rows[seat].push({ word, fb });
  s.players[seat].attempts++;
  if (word === m.secret) {
    s.players[seat].correct++;
    return wordleReveal(m, seat, now, 5 + (WORDLE.MAX_GUESSES - m.rows[seat].length));
  }
  s.players[seat].wrong++;
  if (m.rows.every((r) => r.length >= WORDLE.MAX_GUESSES)) return wordleReveal(m, null, now); // everybody is out of guesses
  return { changed: true, finished: false, events: [{ kind: 'wordle_row', seat }] };
}
function wordleTick(s: RoomState, m: WordleState, now: number): MiniOutcome {
  if (m.stage === 'play') return now >= m.endAt ? wordleReveal(m, null, now) : NOTHING;
  if (now < m.revealUntil) return NOTHING;
  if (m.round >= WORDLE.ROUNDS) {
    const w = topSeat(m.scores);
    const sorted = sortedDesc(m.scores);
    finishMini(s, w, w === null ? `A tie at ${sorted[0]} points each!` : s.players.length === 2 ? `${s.players[w].nickname} wins ${sorted[0]} to ${sorted[1]}!` : `${s.players[w].nickname} wins with ${sorted[0]} points!`, now);
    return { changed: true, finished: true, events: [] };
  }
  m.round++;
  wordleBegin(s, m, now);
  return { changed: true, finished: false, events: [{ kind: 'round_start' }] };
}

// ---------------------------------------------------------------- Code Quiz (guess the output + CS trivia)
// Multiple choice. The first correct answer scores (faster = more points). A wrong answer locks you out of that question.
export interface CodeQ { cat: string; q: string; code: string; opts: string[]; a: number; why: string }
const CQ = (cat: string, q: string, code: string, opts: string[], a: number, why: string): CodeQ => ({ cat, q, code, opts, a, why });
export const CODE_QUESTIONS: CodeQ[] = [
  CQ('Python', 'What does this print?', 'print(2 ** 3 ** 2)', ['64', '512', '36', '128'], 1, '** is right-associative: 3 ** 2 = 9, then 2 ** 9 = 512.'),
  CQ('Python', 'What does this print?', 'print(7 // 2, 7 % 2)', ['3.5 1', '3 1', '4 1', '3 0'], 1, '// is integer division (3) and % is the remainder (1).'),
  CQ('Python', 'What does this print?', 'x = [1, 2, 3]\ny = x\ny.append(4)\nprint(x)', ['[1, 2, 3]', '[1, 2, 3, 4]', '[4]', 'Error'], 1, 'y and x are the same list object, so the append shows in both.'),
  CQ('Python', 'What does this print?', 'print("ab" * 3)', ['ab3', 'ababab', 'aaabbb', 'Error'], 1, 'Multiplying a string repeats it.'),
  CQ('Python', 'What does this print?', 'print(bool([]))', ['True', 'False', '[]', 'None'], 1, 'An empty list is falsy.'),
  CQ('Python', 'What does this print?', 'a, b = 3, 5\na, b = b, a\nprint(a, b)', ['3 5', '5 3', '5 5', '3 3'], 1, 'Tuple assignment swaps the values.'),
  CQ('Python', 'What does this print?', 'print("Hello"[-1])', ['H', 'o', 'l', 'Error'], 1, 'Index -1 is the last character.'),
  CQ('Python', 'What does this print?', 'for i in range(3):\n    print(i, end=" ")', ['1 2 3', '0 1 2', '0 1 2 3', '0 1'], 1, 'range(3) gives 0, 1, 2.'),
  CQ('Python', 'What does this print?', 'print(round(2.5))', ['2', '3', '2.5', '2.0'], 0, 'Python rounds .5 to the nearest EVEN number (banker\'s rounding).'),
  CQ('Python', 'What does this print?', 'print(len({1, 2, 2, 3}))', ['4', '3', '2', 'Error'], 1, 'A set keeps only unique values: {1, 2, 3}.'),
  CQ('Python', 'What does this print?', 'print(type(3 / 2))', ["<class 'int'>", "<class 'float'>", "<class 'str'>", "<class 'double'>"], 1, 'In Python 3 the / operator always returns a float.'),
  CQ('JavaScript', 'What does this print?', 'console.log(0.1 + 0.2 === 0.3)', ['true', 'false', 'undefined', 'Error'], 1, 'Floating point numbers cannot store 0.1 and 0.2 exactly.'),
  CQ('JavaScript', 'What does this print?', 'console.log(typeof null)', ['"null"', '"object"', '"undefined"', '"number"'], 1, 'A famous old bug in JavaScript: typeof null is "object".'),
  CQ('JavaScript', 'What does this print?', 'console.log("5" + 3)', ['8', '53', '2', 'NaN'], 1, '+ with a string joins them: "5" + 3 = "53".'),
  CQ('JavaScript', 'What does this print?', 'console.log("5" - 3)', ['53', '2', 'NaN', '8'], 1, '- always converts to numbers: 5 - 3 = 2.'),
  CQ('JavaScript', 'What does this print?', 'console.log(Boolean("false"))', ['false', 'true', 'undefined', 'Error'], 1, 'Any non-empty string is truthy, even "false".'),
  CQ('JavaScript', 'What does this print?', 'console.log(1 < 2 < 3, 3 > 2 > 1)', ['true true', 'true false', 'false true', 'false false'], 1, '3 > 2 is true, and true > 1 is false (true becomes 1).'),
  CQ('C', 'What does this print?', 'printf("%d", 7 / 2);', ['3.5', '3', '4', '3.0'], 1, 'Both numbers are integers, so the division is an integer division.'),
  CQ('C', 'What does this print?', 'printf("%d", 7 % 3);', ['2', '1', '0', '3'], 1, '7 divided by 3 leaves a remainder of 1.'),
  CQ('Bits', 'What is 5 ^ 3 (XOR)?', '', ['6', '7', '1', '8'], 0, '101 XOR 011 = 110, which is 6.'),
  CQ('Bits', 'What is 5 & 3 (AND)?', '', ['1', '7', '8', '15'], 0, '101 AND 011 = 001, which is 1.'),
  CQ('Bits', 'What is 1 << 4?', '', ['4', '8', '16', '32'], 2, 'Shifting left by 4 multiplies by 2^4 = 16.'),
  CQ('Bits', 'What is the binary number 1010 in decimal?', '', ['8', '10', '12', '5'], 1, '8 + 2 = 10.'),
  CQ('Bits', 'What is hexadecimal FF in decimal?', '', ['15', '128', '255', '256'], 2, 'F is 15: 15 * 16 + 15 = 255.'),
  CQ('Algorithms', 'What is the time complexity of binary search?', '', ['O(n)', 'O(log n)', 'O(n^2)', 'O(1)'], 1, 'Each step halves the remaining range.'),
  CQ('Algorithms', 'Worst case time of bubble sort?', '', ['O(n log n)', 'O(n)', 'O(n^2)', 'O(log n)'], 2, 'Two nested loops over the data: O(n^2).'),
  CQ('Algorithms', 'Which sorting algorithm guarantees O(n log n) even in the worst case?', '', ['Bubble sort', 'Merge sort', 'Insertion sort', 'Selection sort'], 1, 'Merge sort always splits in half and merges in linear time.'),
  CQ('Data structures', 'Which data structure works as Last In, First Out (LIFO)?', '', ['Queue', 'Stack', 'Array', 'Tree'], 1, 'Like a pile of plates: the last plate put on top is taken first.'),
  CQ('Data structures', 'Which data structure works as First In, First Out (FIFO)?', '', ['Stack', 'Queue', 'Heap', 'Graph'], 1, 'Like a line at the canteen.'),
  CQ('Networking', 'Which port does HTTPS use by default?', '', ['21', '80', '443', '8080'], 2, 'HTTP uses 80, HTTPS uses 443.'),
  CQ('Networking', 'What does DNS do?', '', ['Encrypts traffic', 'Turns domain names into IP addresses', 'Stores your passwords', 'Speeds up Wi-Fi'], 1, 'Domain Name System: the phone book of the internet.'),
  CQ('Networking', 'What does HTTP status 404 mean?', '', ['Server error', 'Not Found', 'Forbidden', 'OK'], 1, 'The server could not find what you asked for.'),
  CQ('Networking', 'In the OSI model, HTTP works on which layer?', '', ['Physical', 'Network', 'Transport', 'Application'], 3, 'HTTP is an application layer protocol.'),
  CQ('Git', 'Which command creates a new branch AND switches to it?', '', ['git branch new', 'git checkout -b new', 'git merge new', 'git clone new'], 1, 'checkout -b = create + switch (git switch -c does the same).'),
  CQ('Git', 'What does git pull do?', '', ['Only uploads your commits', 'Fetches and merges remote changes', 'Deletes the branch', 'Creates a repository'], 1, 'pull = fetch + merge.'),
  CQ('Databases', 'Which SQL keyword removes duplicate rows from the result?', '', ['UNIQUE', 'DISTINCT', 'DELETE', 'GROUP'], 1, 'SELECT DISTINCT returns each different row once.'),
  CQ('Hardware', 'What does RAM stand for?', '', ['Read Access Memory', 'Random Access Memory', 'Run All Memory', 'Rapid Active Module'], 1, 'Random Access Memory.'),
  CQ('Hardware', 'What does SSD stand for?', '', ['Solid State Drive', 'Super Speed Disk', 'System Storage Device', 'Simple Serial Drive'], 0, 'Solid State Drive: no moving parts.'),
  CQ('Programming', 'Which of these loops does NOT exist in Python?', '', ['for', 'while', 'do-while', 'for ... in'], 2, 'Python has no do-while loop.'),
  CQ('Programming', 'In most programming languages the first array index is?', '', ['1', '0', '-1', '2'], 1, 'Arrays start at index 0.'),
  CQ('Programming', 'What is it called when a class gets features from another class?', '', ['Encapsulation', 'Inheritance', 'Compilation', 'Recursion'], 1, 'Inheritance: the child class reuses the parent class.'),
  CQ('Linux', 'Which Linux command lists the files in a folder?', '', ['cd', 'ls', 'rm', 'cat'], 1, 'ls = list.'),
  CQ('Web', 'Which HTML tag is used for the biggest heading?', '', ['<head>', '<h1>', '<title>', '<big>'], 1, '<h1> is the top level heading.'),
  CQ('Web', 'What does CSS stand for?', '', ['Computer Style Sheets', 'Cascading Style Sheets', 'Creative Style System', 'Coded Site Styles'], 1, 'Cascading Style Sheets.'),
  CQ('Programming', 'What is the result of 10 % 4 in most languages?', '', ['2', '2.5', '1', '0'], 0, '10 = 2 * 4 + 2, so the remainder is 2.'),
  CQ('Programming', 'What does the acronym API stand for?', '', ['Applied Program Internet', 'Application Programming Interface', 'Automatic Page Index', 'Advanced Python Interpreter'], 1, 'Application Programming Interface.'),
];
export const CODEQUIZ = { ROUNDS: 10, START_MS: 3000, ROUND_MS: 30_000, REVEAL_MS: 5000 };
const codeQ = (m: CodeQuizState): CodeQ => CODE_QUESTIONS[m.order[m.round - 1]];
function codeBegin(s: RoomState, m: CodeQuizState, startAt: number, rand: () => number): void {
  m.stage = 'ask';
  m.startAt = startAt;
  m.endAt = startAt + CODEQUIZ.ROUND_MS;
  m.revealUntil = 0;
  m.locked = new Array(s.players.length).fill(false);
  m.perm = shuffle([0, 1, 2, 3], rand); // the answers are shown in a different order each time
}
function codeReveal(m: CodeQuizState, winner: number | null, now: number): MiniOutcome {
  m.stage = 'reveal';
  m.revealUntil = now + CODEQUIZ.REVEAL_MS;
  const q = codeQ(m);
  m.last = { answer: q.opts[q.a], why: q.why, winner };
  return { changed: true, finished: false, events: [{ kind: 'qresult', winner, name: q.opts[q.a] }] };
}
function codeAction(s: RoomState, m: CodeQuizState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (msg.a !== 'pick') return fail('unknown_action', 'Unknown action.');
  if (m.stage !== 'ask' || now < m.startAt) return NOTHING;
  if (now >= m.endAt) return codeTick(s, m, now, rand);
  if (m.locked[seat]) return fail('locked', 'You already answered this one. Wait for the next question.');
  const i = msg.i;
  if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i > 3) return fail('invalid_pick', 'Pick one of the 4 answers.');
  const q = codeQ(m);
  s.players[seat].attempts++;
  if (m.perm[i] === q.a) {
    m.scores[seat] += 5 + Math.floor(Math.max(0, m.endAt - now) / 6000); // faster = a bit more
    s.players[seat].correct++;
    return codeReveal(m, seat, now);
  }
  s.players[seat].wrong++;
  m.locked[seat] = true;
  if (m.locked.every(Boolean)) return codeReveal(m, null, now);
  return { changed: true, finished: false, events: [{ kind: 'wrong_answer', seat, text: '' }] };
}
function codeTick(s: RoomState, m: CodeQuizState, now: number, rand: () => number): MiniOutcome {
  if (m.stage === 'ask') return now >= m.endAt ? codeReveal(m, null, now) : NOTHING;
  if (now < m.revealUntil) return NOTHING;
  if (m.round >= CODEQUIZ.ROUNDS) {
    const w = topSeat(m.scores);
    const sorted = sortedDesc(m.scores);
    finishMini(s, w, w === null ? `A tie at ${sorted[0]} points each!` : s.players.length === 2 ? `${s.players[w].nickname} wins ${sorted[0]} to ${sorted[1]}!` : `${s.players[w].nickname} wins with ${sorted[0]} points!`, now);
    return { changed: true, finished: true, events: [] };
  }
  m.round++;
  codeBegin(s, m, now, rand);
  return { changed: true, finished: false, events: [{ kind: 'round_start' }] };
}

// ---------------------------------------------------------------- Crack the Code (Bulls and Cows)
// The server hides a code of 4 different digits. You take turns guessing; everybody sees every guess with its score:
// a bull = right digit in the right place, a cow = right digit in the wrong place. Crack the code first to win.
export const BULLS = { LEN: 4, MAX_GUESSES: 8 };
export function bullsScore(secret: string, guess: string): { bulls: number; cows: number } {
  let bulls = 0, cows = 0;
  for (let i = 0; i < guess.length; i++) { if (guess[i] === secret[i]) bulls++; else if (secret.includes(guess[i])) cows++; }
  return { bulls, cows };
}
function bullsAction(s: RoomState, m: BullsState, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  if (msg.a !== 'guess') return fail('unknown_action', 'Unknown action.');
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  const g = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (!/^\d{4}$/.test(g)) return fail('invalid_guess', 'A guess is 4 digits.');
  if (new Set(g).size !== 4) return fail('invalid_guess', 'The 4 digits must all be different.');
  m.used[seat]++;
  s.players[seat].attempts++;
  const r = bullsScore(m.secret, g);
  m.history.push({ seat, guess: g, bulls: r.bulls, cows: r.cows });
  if (r.bulls === 4) {
    s.players[seat].correct++;
    finishMini(s, seat, `${s.players[seat].nickname} cracked the code ${m.secret}!`, now);
    return { changed: true, finished: true, events: [{ kind: 'bulls_guess', seat, bulls: r.bulls, cows: r.cows }] };
  }
  s.players[seat].wrong++;
  const n = s.players.length;
  for (let i = 1; i <= n; i++) { // next player who still has guesses left
    const j = (seat + i) % n;
    if (m.used[j] < BULLS.MAX_GUESSES) { s.turn = j; s.turnNumber++; return { changed: true, finished: false, events: [{ kind: 'bulls_guess', seat, bulls: r.bulls, cows: r.cows }] }; }
  }
  finishMini(s, null, `Nobody cracked the code. It was ${m.secret}!`, now);
  return { changed: true, finished: true, events: [{ kind: 'bulls_guess', seat, bulls: r.bulls, cows: r.cows }] };
}

// ---------------------------------------------------------------- Name Place Animal Thing
// A letter is shown. Everybody writes a Name, a Place, an Animal and a Thing that start with it, at the same time. When the first player
// presses STOP the others get 10 seconds. Then everybody can REJECT answers that look fake (a majority of the other players decides).
// A valid answer nobody else wrote is worth 10 points, the same answer as somebody else 5. 5 rounds, most points wins.
export const NPAT = { ROUNDS: 5, WRITE_MS: 60_000, GRACE_MS: 10_000, VOTE_MS: 30_000, RESULT_MS: 8000, MAX_LEN: 24, LETTERS: 'ABCDEFGHJKLMNPRSTW', CATS: ['Name', 'Place', 'Animal', 'Thing'], UNIQUE: 10, SHARED: 5 };
const cleanAns = (t: unknown): string => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, NPAT.MAX_LEN) : '');
const normAns = (t: string): string => t.toLowerCase().replace(/[^a-z]/g, '');
/** Starts with the letter, at least 2 letters, only letters/spaces/apostrophes/hyphens, not one letter repeated ("mmmm"). */
export function npatValid(letter: string, ans: string): boolean {
  const n = normAns(ans);
  return n.length >= 2 && n[0] === letter.toLowerCase() && /^[a-z' -]+$/i.test(ans) && !/^(.)\1+$/.test(n);
}
const npatLetter = (m: NpatState): string => m.letters[m.round - 1];
const npatKey = (target: number, cat: number): string => `${target}:${cat}`;
const npatRejected = (m: NpatState, n: number, target: number, cat: number): boolean => (m.votes[npatKey(target, cat)]?.length ?? 0) * 2 > n - 1;

function npatBegin(s: RoomState, m: NpatState, now: number): void {
  const n = s.players.length;
  m.stage = 'write';
  m.endAt = now + NPAT.WRITE_MS;
  m.resultUntil = 0;
  m.drafts = Array.from({ length: n }, () => ['', '', '', '']);
  m.submitted = new Array(n).fill(false);
  m.votes = {};
  m.voteDone = new Array(n).fill(false);
  m.last = null;
}
function npatToVote(m: NpatState, now: number): MiniOutcome {
  m.stage = 'vote';
  m.endAt = now + NPAT.VOTE_MS;
  return { changed: true, finished: false, events: [{ kind: 'npat_vote' }] };
}
function npatScore(s: RoomState, m: NpatState, now: number): MiniOutcome {
  const n = s.players.length, letter = npatLetter(m);
  const pts = Array.from({ length: n }, () => [0, 0, 0, 0]);
  for (let c = 0; c < 4; c++) {
    const counts = new Map<string, number>();
    const ok: (string | null)[] = m.drafts.map((d, i) => (npatValid(letter, d[c]) && !npatRejected(m, n, i, c) ? normAns(d[c]) : null));
    for (const a of ok) if (a) counts.set(a, (counts.get(a) ?? 0) + 1);
    ok.forEach((a, i) => { if (a) { pts[i][c] = counts.get(a) === 1 ? NPAT.UNIQUE : NPAT.SHARED; s.players[i].correct++; } });
  }
  const gain = pts.map((r) => r.reduce((a, b) => a + b, 0));
  gain.forEach((g, i) => { m.scores[i] += g; s.players[i].attempts += 4; });
  m.last = { gain, pts };
  m.stage = 'result';
  m.resultUntil = now + NPAT.RESULT_MS;
  return { changed: true, finished: false, events: [{ kind: 'npat_result' }] };
}

function npatAction(s: RoomState, m: NpatState, seat: number, msg: { [k: string]: unknown }, now: number): MiniOutcome | Fail {
  const n = s.players.length;
  if (m.stage === 'write') {
    if (now >= m.endAt) return npatTick(s, m, now);
    if (msg.a === 'draft' || msg.a === 'submit') {
      if (m.submitted[seat]) return NOTHING;
      if (!Array.isArray(msg.answers) || msg.answers.length !== 4) return fail('invalid_answers', 'Fill the four boxes.');
      m.drafts[seat] = msg.answers.map(cleanAns);
      if (msg.a === 'draft') return NOTHING; // saved quietly, nothing to broadcast (others never see drafts)
      m.submitted[seat] = true;
      if (m.submitted.every(Boolean)) return npatToVote(m, now);
      if (m.submitted.filter(Boolean).length === 1) m.endAt = Math.min(m.endAt, now + NPAT.GRACE_MS); // STOP! the others have 10 seconds left
      return { changed: true, finished: false, events: [{ kind: 'npat_stop', seat }] };
    }
    return fail('unknown_action', 'Unknown action.');
  }
  if (m.stage === 'vote') {
    if (now >= m.endAt) return npatTick(s, m, now);
    if (msg.a === 'vote') {
      const { target, cat, reject } = msg as { target?: unknown; cat?: unknown; reject?: unknown };
      if (typeof target !== 'number' || !Number.isInteger(target) || target < 0 || target >= n || target === seat) return fail('invalid_vote', 'You can only judge the answers of other players.');
      if (typeof cat !== 'number' || !Number.isInteger(cat) || cat < 0 || cat > 3) return fail('invalid_vote', 'Unknown box.');
      const key = npatKey(target, cat);
      const list = (m.votes[key] ??= []);
      const has = list.includes(seat);
      if (reject === true && !has) list.push(seat);
      else if (reject !== true && has) list.splice(list.indexOf(seat), 1);
      return { changed: true, finished: false, events: [] };
    }
    if (msg.a === 'votedone') {
      m.voteDone[seat] = true;
      if (m.voteDone.every(Boolean)) return npatScore(s, m, now);
      return { changed: true, finished: false, events: [] };
    }
    return fail('unknown_action', 'Unknown action.');
  }
  return NOTHING;
}

function npatTick(s: RoomState, m: NpatState, now: number): MiniOutcome {
  if (m.stage === 'write') return now >= m.endAt ? npatToVote(m, now) : NOTHING;
  if (m.stage === 'vote') return now >= m.endAt ? npatScore(s, m, now) : NOTHING;
  if (now < m.resultUntil) return NOTHING;
  if (m.round >= NPAT.ROUNDS) {
    const w = topSeat(m.scores);
    const sorted = sortedDesc(m.scores);
    finishMini(s, w, w === null ? `A tie at ${sorted[0]} points each!` : s.players.length === 2 ? `${s.players[w].nickname} wins ${sorted[0]} to ${sorted[1]}!` : `${s.players[w].nickname} wins with ${sorted[0]} points!`, now);
    return { changed: true, finished: true, events: [] };
  }
  m.round++;
  npatBegin(s, m, now);
  return { changed: true, finished: false, events: [{ kind: 'round_start' }] };
}

// ---------------------------------------------------------------- Hand Cricket
// Everybody shows a number from 1 to 6 at the same time. The batter scores the number they showed, unless ANY other player showed the same
// number: then the batter is OUT. Everybody bats once (until out, or 12 balls); the highest score wins.
export const CRICKET = { MAX_BALLS: 12, PICK_MS: 12_000, REVEAL_MS: 2600 };
function cricketBegin(s: RoomState, m: CricketState, now: number): void {
  m.stage = 'pick';
  m.endAt = now + CRICKET.PICK_MS;
  m.revealUntil = 0;
  m.picks = new Array(s.players.length).fill(null);
}
function cricketResolve(s: RoomState, m: CricketState, now: number, rand: () => number): MiniOutcome {
  const n = s.players.length;
  const picks = m.picks.map((p) => p ?? 1 + Math.floor(rand() * 6)) as number[]; // somebody did not pick in time: a random number
  const b = picks[m.batter];
  const out = picks.some((p, i) => i !== m.batter && p === b);
  const runs = out ? 0 : b;
  m.ball++;
  m.balls[m.batter]++;
  m.scores[m.batter] += runs;
  if (out) m.outs[m.batter] = true;
  m.last = { batter: m.batter, picks, runs, out, ball: m.ball };
  m.log.push({ batter: m.batter, ball: m.ball, runs, out });
  if (m.log.length > 30) m.log.shift();
  m.stage = 'reveal';
  m.revealUntil = now + CRICKET.REVEAL_MS;
  void n;
  return { changed: true, finished: false, events: [{ kind: 'ball', batter: m.batter, runs, out }] };
}
function cricketAction(s: RoomState, m: CricketState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (msg.a !== 'pick') return fail('unknown_action', 'Unknown action.');
  if (m.stage !== 'pick') return NOTHING;
  if (now >= m.endAt) return cricketTick(s, m, now, rand);
  const n = msg.n;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 6) return fail('invalid_pick', 'Pick a number from 1 to 6.');
  if (m.picks[seat] !== null) return fail('already_picked', 'You already picked for this ball.');
  m.picks[seat] = n;
  if (m.picks.every((p) => p !== null)) return cricketResolve(s, m, now, rand);
  return { changed: true, finished: false, events: [] };
}
function cricketTick(s: RoomState, m: CricketState, now: number, rand: () => number): MiniOutcome {
  if (m.stage === 'pick') return now >= m.endAt ? cricketResolve(s, m, now, rand) : NOTHING;
  if (now < m.revealUntil) return NOTHING;
  if (m.outs[m.batter] || m.ball >= CRICKET.MAX_BALLS) { // this innings is over
    if (m.inning + 1 >= s.players.length) {
      const w = topSeat(m.scores);
      const sorted = sortedDesc(m.scores);
      s.players.forEach((p, i) => { p.attempts = m.balls[i]; p.correct = m.scores[i]; });
      finishMini(s, w, w === null ? `A tie at ${sorted[0]} runs each!` : s.players.length === 2 ? `${s.players[w].nickname} wins by ${sorted[0] - sorted[1]} runs!` : `${s.players[w].nickname} wins with ${sorted[0]} runs!`, now);
      return { changed: true, finished: true, events: [] };
    }
    m.inning++;
    m.batter = m.inning;
    m.ball = 0;
    s.turn = m.batter;
    s.turnNumber++;
    cricketBegin(s, m, now);
    return { changed: true, finished: false, events: [{ kind: 'innings', batter: m.batter }] };
  }
  cricketBegin(s, m, now);
  return { changed: true, finished: false, events: [] };
}

// ---------------------------------------------------------------- Snakes and Ladders
export const SNAKES_BOARD: { ladders: Record<number, number>; snakes: Record<number, number> } = {
  ladders: { 4: 14, 9: 31, 20: 38, 28: 84, 40: 59, 51: 67, 63: 81, 71: 91 },
  snakes: { 17: 7, 54: 34, 62: 19, 64: 60, 87: 24, 93: 73, 95: 75, 98: 79 },
};
export const SNAKES = { WIN: 100, TURN_MS: 25_000 };
function snakesRoll(s: RoomState, m: SnakesState, seat: number, now: number, rand: () => number): MiniOutcome {
  const dice = 1 + Math.floor(rand() * 6);
  const from = m.pos[seat];
  let to = from + dice, via: 'ladder' | 'snake' | null = null, stay = false;
  if (to > SNAKES.WIN) { to = from; stay = true; } // you need the exact number to reach 100
  else if (SNAKES_BOARD.ladders[to]) { to = SNAKES_BOARD.ladders[to]; via = 'ladder'; }
  else if (SNAKES_BOARD.snakes[to]) { to = SNAKES_BOARD.snakes[to]; via = 'snake'; }
  m.pos[seat] = to;
  m.last = { seat, dice, from, to, via, stay };
  s.players[seat].attempts++;
  if (via === 'ladder') s.players[seat].correct++; else if (via === 'snake') s.players[seat].wrong++;
  const events: MiniEvent[] = [{ kind: 'snakes_roll', seat, dice, via }];
  if (to === SNAKES.WIN) {
    finishMini(s, seat, `${s.players[seat].nickname} reached 100!`, now);
    return { changed: true, finished: true, events };
  }
  s.turn = nextSeat(s, seat);
  s.turnNumber++;
  m.endAt = now + SNAKES.TURN_MS;
  return { changed: true, finished: false, events };
}

// ---------------------------------------------------------------- Ludo
// 4 tokens each. A 6 brings a token out; move by the dice; land on an opponent (not on a safe star/start square) to send them home;
// you need the exact number to reach the centre; a 6 gives another roll (three 6s in a row lose the turn). First with 4 tokens home wins.
// Token progress p: -1 = in the yard, 0..50 = on the 52 square track (0 is your start square), 51..55 = your home column, 56 = home.
export const LUDO = { TURN_MS: 30_000, STARTS: [0, 26, 13, 39], SAFE: [0, 8, 13, 21, 26, 34, 39, 47], TRACK: 52, HOME: 56 };
export const ludoCell = (seat: number, p: number): number => (LUDO.STARTS[seat] + p) % LUDO.TRACK; // only for 0 <= p <= 50
export function ludoLegal(tokens: number[], dice: number): number[] {
  const out: number[] = [];
  tokens.forEach((p, i) => { if (p === -1 ? dice === 6 : p + dice <= LUDO.HOME) out.push(i); });
  return out;
}
function ludoNext(s: RoomState, m: LudoState, seat: number, now: number): void {
  m.stage = 'roll'; m.dice = null; m.legal = []; m.sixes = 0;
  s.turn = nextSeat(s, seat);
  s.turnNumber++;
  m.endAt = now + LUDO.TURN_MS;
}
function ludoMove(s: RoomState, m: LudoState, seat: number, token: number, now: number): MiniOutcome {
  const dice = m.dice as number;
  const p = m.tokens[seat][token];
  const np = p === -1 ? 0 : p + dice;
  m.tokens[seat][token] = np;
  s.players[seat].attempts++;
  const captured: { seat: number; token: number }[] = [];
  if (np <= 50 && !LUDO.SAFE.includes(ludoCell(seat, np))) {
    const cell = ludoCell(seat, np);
    m.tokens.forEach((ts, j) => { if (j !== seat) ts.forEach((q, k) => { if (q >= 0 && q <= 50 && ludoCell(j, q) === cell) { ts[k] = -1; captured.push({ seat: j, token: k }); s.players[seat].correct++; s.players[j].wrong++; } }); });
  }
  m.last = { seat, dice, token, captured, passed: false };
  const events: MiniEvent[] = [{ kind: 'ludo_move', seat, dice, token, captured: captured.length }];
  if (m.tokens[seat].every((q) => q === LUDO.HOME)) {
    finishMini(s, seat, `${s.players[seat].nickname} brought all 4 tokens home!`, now);
    return { changed: true, finished: true, events };
  }
  if (dice === 6) { m.stage = 'roll'; m.dice = null; m.legal = []; m.endAt = now + LUDO.TURN_MS; } // a six: roll again
  else ludoNext(s, m, seat, now);
  return { changed: true, finished: false, events };
}
function ludoRoll(s: RoomState, m: LudoState, seat: number, now: number, rand: () => number): MiniOutcome {
  const dice = 1 + Math.floor(rand() * 6);
  m.sixes = dice === 6 ? m.sixes + 1 : 0;
  m.dice = dice;
  if (m.sixes >= 3) { // three sixes in a row: the turn is lost
    m.last = { seat, dice, token: null, captured: [], passed: true };
    ludoNext(s, m, seat, now);
    return { changed: true, finished: false, events: [{ kind: 'ludo_pass', seat, dice, why: 'sixes' }] };
  }
  const legal = ludoLegal(m.tokens[seat], dice);
  if (legal.length === 0) {
    m.last = { seat, dice, token: null, captured: [], passed: true };
    ludoNext(s, m, seat, now);
    return { changed: true, finished: false, events: [{ kind: 'ludo_pass', seat, dice, why: 'nomove' }] };
  }
  if (legal.length === 1) return ludoMove(s, m, seat, legal[0], now); // only one possible move: play it
  m.stage = 'move';
  m.legal = legal;
  m.endAt = now + LUDO.TURN_MS;
  return { changed: true, finished: false, events: [{ kind: 'ludo_roll', seat, dice }] };
}
function ludoAction(s: RoomState, m: LudoState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  if (msg.a === 'roll') {
    if (m.stage !== 'roll') return fail('move_first', 'Move a token first.');
    return ludoRoll(s, m, seat, now, rand);
  }
  if (msg.a === 'move') {
    if (m.stage !== 'move') return fail('roll_first', 'Roll the dice first.');
    const t = msg.token;
    if (typeof t !== 'number' || !m.legal.includes(t)) return fail('invalid_move', 'That token cannot move.');
    return ludoMove(s, m, seat, t, now);
  }
  return fail('unknown_action', 'Unknown action.');
}
function ludoTick(s: RoomState, m: LudoState, now: number, rand: () => number): MiniOutcome {
  if (now < m.endAt) return NOTHING;
  if (m.stage === 'roll') return ludoRoll(s, m, s.turn, now, rand); // too slow: the server rolls for you
  return ludoMove(s, m, s.turn, m.legal[0], now); // too slow: the server plays the first possible move
}

function snakesAction(s: RoomState, m: SnakesState, seat: number, msg: { [k: string]: unknown }, now: number, rand: () => number): MiniOutcome | Fail {
  if (msg.a !== 'roll') return fail('unknown_action', 'Unknown action.');
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  return snakesRoll(s, m, seat, now, rand);
}
function snakesTick(s: RoomState, m: SnakesState, now: number, rand: () => number): MiniOutcome {
  return now >= m.endAt ? snakesRoll(s, m, s.turn, now, rand) : NOTHING; // too slow: the server rolls for you
}

// ---------------------------------------------------------------- personalised view (never leaks the secret word)
export function miniView(s: RoomState, seat: number, now: number) {
  const m = s.mg;
  if (!m) return null;
  upgradeLegacy(s);
  const base = { kind: m.kind, summary: m.summary };
  switch (m.kind) {
    case 'connect4':
      return { ...base, board: m.board, last: m.last, win: m.win, moves: m.moves, cols: m.cols, rows: m.rows };
    case 'chain': {
      const total = s.players.reduce((a, p) => a + p.attempts, 0);
      return { ...base, words: m.words.slice(-12), count: m.words.length, counts: s.players.map((p) => p.attempts), out: m.out, need: m.need, deadline: s.phase === 'playing' ? m.deadline : null, limitMs: chainLimitMs(total),
        hintsLeft: CHAIN.HINTS_PER_GAME - (m.hintsUsed?.[seat] ?? 0), hint: m.hint && m.hint.seat === seat && m.hint.need === m.need ? m.hint.text : null }; // the others never see your hint
    }
    case 'tug': {
      const lead = s.players.map((_, i) => tugLead(m, i));
      return { ...base, round: m.round, rounds: TUG.MAX_ROUNDS, firstTo: TUG.FIRST_TO, wins: m.wins, pos: m.pos, lead, winPos: TUG.WIN_POS, taps: m.taps, total: m.total, startAt: m.startAt, endAt: m.endAt, last: m.lastRound, roundMs: TUG.ROUND_MS, serverNow: now };
    }
    case 'ttt':
      return { ...base, board: m.board, cols: m.cols, rows: m.rows, need: m.need, round: m.round, rounds: m.rounds, firstTo: m.firstTo, wins: m.wins, first: m.first, stage: m.stage, win: m.win, last: m.last };
    case 'mines': {
      const done = s.phase === 'finished';
      const near = (i: number) => (m.placed ? mineNeighbors(i, m.cols, m.rows).reduce((a, j) => a + m.bomb[j], 0) : 0);
      const cells = m.open.map((o, i) => {
        if (!o) return done && m.bomb[i] ? { b: 1, e: MINE_BOMBS[m.bname[i]][0], t: MINE_BOMBS[m.bname[i]][1], shown: 1 } : null; // bombs stay secret until the game is over
        if (m.bomb[i]) return { b: 1, e: MINE_BOMBS[m.bname[i]][0], t: MINE_BOMBS[m.bname[i]][1], by: m.by[i] };
        return { e: MINE_ITEMS[m.item[i]][0], t: MINE_ITEMS[m.item[i]][1], n: near(i), by: m.by[i] };
      });
      const safeOpen = m.open.reduce((a, v, i) => a + (v && !m.bomb[i] ? 1 : 0), 0);
      return { ...base, cols: m.cols, rows: m.rows, cells, bombs: m.bombs, out: m.out, hit: m.hit, last: m.last, opened: safeOpen, safe: m.cols * m.rows - m.bombs };
    }
    case 'quiz': {
      const q = quizQ(m);
      const reveal = m.stage === 'reveal' || s.phase === 'finished';
      return {
        ...base, round: m.round, rounds: QUIZ.ROUNDS, scores: m.scores, stage: m.stage, startAt: m.startAt, clueAt: m.clueAt, endAt: m.endAt, revealUntil: m.revealUntil, roundMs: QUIZ.ROUND_MS,
        e: q.e, clue: m.clueOut || reveal ? q.clue : null,
        shape: q.name.replace(/[A-Za-z]/g, '_'), answer: reveal ? q.name : null, wrong: m.wrong, last: m.last, serverNow: now,
      };
    }
    case 'npat': {
      const n = s.players.length, letter = npatLetter(m);
      const answers = m.stage === 'write' ? null : m.drafts.map((d, i) => d.map((t, c) => ({ t, ok: npatValid(letter, t), rej: m.votes[npatKey(i, c)]?.length ?? 0, mineRej: !!m.votes[npatKey(i, c)]?.includes(seat), out: npatRejected(m, n, i, c) })));
      return { ...base, round: m.round, rounds: NPAT.ROUNDS, scores: m.scores, stage: m.stage, endAt: m.endAt, resultUntil: m.resultUntil, letter, cats: NPAT.CATS, submitted: m.submitted,
        mine: m.drafts[seat] ?? ['', '', '', ''], answers, voteDone: m.voteDone, last: m.last, serverNow: now, writeMs: NPAT.WRITE_MS }; // other players' answers stay hidden until the voting starts
    }
    case 'cricket':
      return { ...base, inning: m.inning, batter: m.batter, ball: m.ball, maxBalls: CRICKET.MAX_BALLS, scores: m.scores, balls: m.balls, outs: m.outs, stage: m.stage, endAt: m.endAt, revealUntil: m.revealUntil,
        mine: m.picks[seat] ?? null, ready: m.picks.map((p) => p !== null), last: m.last, log: m.log.slice(-12), pickMs: CRICKET.PICK_MS, serverNow: now }; // picks stay secret until everybody has picked
    case 'snakes':
      return { ...base, pos: m.pos, last: m.last, endAt: m.endAt, turnMs: SNAKES.TURN_MS, ladders: SNAKES_BOARD.ladders, snakes: SNAKES_BOARD.snakes, win: SNAKES.WIN, serverNow: now };
    case 'ludo':
      return { ...base, tokens: m.tokens, stage: m.stage, dice: m.dice, legal: s.turn === seat ? m.legal : [], sixes: m.sixes, endAt: m.endAt, turnMs: LUDO.TURN_MS, last: m.last, starts: LUDO.STARTS, safe: LUDO.SAFE, serverNow: now };
    case 'typing':
      return { ...base, round: m.round, rounds: TYPING.ROUNDS, scores: m.scores, stage: m.stage, startAt: m.startAt, endAt: m.endAt, revealUntil: m.revealUntil, text: typingText(m), pos: m.pos, done: m.doneAt.map((x) => x !== null), order: m.finishOrder, last: m.last, serverNow: now };
    case 'wordle': {
      const reveal = m.stage === 'reveal' || s.phase === 'finished';
      return { ...base, round: m.round, rounds: WORDLE.ROUNDS, scores: m.scores, stage: m.stage, endAt: m.endAt, revealUntil: m.revealUntil, maxGuesses: WORDLE.MAX_GUESSES, roundMs: WORDLE.ROUND_MS,
        mine: m.rows[seat] ?? [], others: m.rows.map((r, i) => (i === seat ? null : r.map((x) => x.fb))), // the others' letters stay secret, only their colours are shown
        answer: reveal ? m.secret : null, last: m.last, serverNow: now };
    }
    case 'codequiz': {
      const q = codeQ(m);
      const reveal = m.stage === 'reveal' || s.phase === 'finished';
      return { ...base, round: m.round, rounds: CODEQUIZ.ROUNDS, scores: m.scores, stage: m.stage, startAt: m.startAt, endAt: m.endAt, revealUntil: m.revealUntil, roundMs: CODEQUIZ.ROUND_MS,
        cat: q.cat, q: q.q, code: q.code, opts: m.perm.map((i) => q.opts[i]), locked: m.locked, correct: reveal ? m.perm.indexOf(q.a) : null, why: reveal ? q.why : null, last: m.last, serverNow: now };
    }
    case 'bulls':
      return { ...base, history: m.history, used: m.used, maxGuesses: BULLS.MAX_GUESSES, secret: s.phase === 'finished' ? m.secret : null, len: BULLS.LEN };
    case 'memory': {
      const cells = m.deck.map((e, i) => (m.matched[i] >= 0 ? { e: MEMORY_EMOJI[e], by: m.matched[i] } : m.up.includes(i) ? { e: MEMORY_EMOJI[e], up: 1 } : null)); // face-down cards stay secret
      return { ...base, cols: m.cols, rows: m.rows, cells, scores: m.scores, stage: m.stage, last: m.last, pairs: m.deck.length / 2, found: m.matched.filter((x) => x >= 0).length / 2 };
    }
    case 'scramble': {
      const q = scrambleQ(m);
      const reveal = m.stage === 'reveal' || s.phase === 'finished';
      return {
        ...base, round: m.round, rounds: SCRAMBLE.ROUNDS, scores: m.scores, stage: m.stage, startAt: m.startAt, hintAt: m.hintAt, endAt: m.endAt, revealUntil: m.revealUntil, roundMs: SCRAMBLE.ROUND_MS,
        letters: m.letters.toUpperCase(), length: q.w.length, category: q.cat, hint: m.hintOut || reveal ? q.w[0].toUpperCase() : null,
        answer: reveal ? q.w : null, wrong: m.wrong, last: m.last, serverNow: now,
      };
    }
    case 'charades': {
      const reveal = m.stage === 'reveal' || s.phase === 'finished';
      const showWord = seat === m.describer || reveal;
      return {
        ...base, round: m.round, rounds: charadesRounds(s.players.length), scores: m.scores, describer: m.describer, stage: m.stage,
        word: showWord ? m.word : null, length: m.word.replace(/ /g, '').length, shape: m.word.replace(/[a-z]/g, '_'), category: CHARADES_INFO.get(m.word)?.cat ?? null,
        emojis: m.emojis, maxEmojis: CHARADES.MAX_EMOJIS, palette: seat === m.describer ? CHARADES_PALETTE : null,
        endAt: m.endAt, revealUntil: m.revealUntil, roundMs: CHARADES.ROUND_MS, guesses: m.guesses, skipUsed: m.skipUsed, last: m.last,
      };
    }
    case 'draw': {
      const reveal = m.stage === 'reveal' || s.phase === 'finished';
      const showWord = seat === m.drawer || reveal;
      return {
        ...base, round: m.round, rounds: drawRounds(s.players.length), scores: m.scores, drawer: m.drawer, stage: m.stage,
        word: showWord ? m.word : null, length: m.word.replace(/ /g, '').length, shape: [...m.word].map((ch, i) => (ch === ' ' ? ' ' : i === m.hint?.pos ? ch : '_')).join(''),
        hint: m.hint ?? noHint(), hintPenalty: DRAW.HINT_PENALTY, category: drawWordInfo(m.word)?.cat ?? null, hard: !!drawWordInfo(m.word)?.hard,
        endAt: m.endAt, revealUntil: m.revealUntil, roundMs: DRAW.ROUND_MS, strokes: m.strokes, guesses: m.guesses, skipUsed: m.skipUsed, last: m.last,
      };
    }
  }
}
