// Pure, platform-independent WordDuel rules. The Durable Object is a thin shell around this module.
// Everything here is server-authoritative: clients only ever send intents, never results.
import type { Settings } from './settings';
import { startMini, miniView, MIN_PLAYERS, MAX_PLAYERS, type GameId, type MiniState } from './games';

export type Phase = 'lobby' | 'words' | 'playing' | 'finished' | 'closed';
export type HintType = 'synonym' | 'letter';
export type HintStatus = 'pending' | 'accepted' | 'completed' | 'declined' | 'expired' | 'cancelled';

export interface Guest {
  id: string;
  nickname: string;
  avatar: string;
}

export interface PlayerState extends Guest {
  ready: boolean;
  word: string | null;
  playAgain: boolean;
  attempts: number;
  correct: number;
  wrong: number;
  /** Letters THIS player guessed against the opponent's word (in order). */
  guessed: string[];
  /** Letters revealed to THIS player by the opponent's letter hint. */
  hintLetters: string[];
  synonymsReceived: number;
  lettersReceived: number;
  joinedAt: number;
}

export interface GuessLog {
  seat: number;
  letter: string;
  hit: boolean;
  turn: number;
  at: number;
}

export interface HintRequest {
  id: string;
  requester: number;
  type: HintType;
  status: HintStatus;
  createdAt: number;
  expiresAt: number;
  respondedAt: number | null;
  payload: string | null;
}

export interface ChatMsg {
  id: string;
  seat: number;
  nickname: string;
  text: string;
  at: number;
}

export interface MusicState {
  trackId: string | null;
  playing: boolean;
  offsetMs: number;
  serverTs: number;
}

export interface RoomState {
  code: string;
  /** Which game this room plays. Rooms saved before multi-game support have no value: treat as 'wordduel'. */
  game: GameId;
  /** Live state of the mini games (null for WordDuel). */
  mg: MiniState | null;
  /** How many players this room plays with (2, 3 or 4). The match starts when the room is full and everybody is ready. Old rooms have no value: treat as 2. */
  maxPlayers: number;
  matchId: string;
  phase: Phase;
  players: PlayerState[];
  turn: number;
  turnNumber: number;
  settings: Settings;
  requests: HintRequest[];
  guessLog: GuessLog[];
  chat: ChatMsg[];
  music: MusicState;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  winner: number | null;
  lastActivity: number;
  closed: boolean;
  closedReason: string | null;
  closedAt: number | null;
}

export type Fail = { ok: false; code: string; message: string };
export type Ok<T = object> = { ok: true } & T;
export type Result<T = object> = Ok<T> | Fail;

const fail = (code: string, message: string): Fail => ({ ok: false, code, message });

export const MAX_CHAT_LEN = 300;
export { MIN_PLAYERS, MAX_PLAYERS };

/** Seats are the same everywhere; WordDuel with 3 or 4 players is played in a ring: you guess the word of the NEXT seat. With 2 players that is simply your opponent. */
export const capacity = (s: RoomState): number => s.maxPlayers ?? 2;
export const clampPlayers = (n: unknown): number => (typeof n === 'number' && Number.isInteger(n) && n >= MIN_PLAYERS && n <= MAX_PLAYERS ? n : MIN_PLAYERS);
export const targetOf = (s: RoomState, seat: number): number => (seat + 1) % s.players.length;
export const attackerOf = (s: RoomState, seat: number): number => (seat - 1 + s.players.length) % s.players.length;
const NUMBER_WORD = ['zero', 'one', 'two', 'three', 'four'];
export const MAX_CHAT_HISTORY = 200;
export const MAX_SYNONYM_LEN = 120;

// ---------------------------------------------------------------- helpers

function newPlayer(g: Guest, now: number): PlayerState {
  return {
    id: g.id, nickname: g.nickname, avatar: g.avatar,
    ready: false, word: null, playAgain: false,
    attempts: 0, correct: 0, wrong: 0, guessed: [], hintLetters: [],
    synonymsReceived: 0, lettersReceived: 0, joinedAt: now,
  };
}

export function seatOf(s: RoomState, guestId: string): number {
  return s.players.findIndex((p) => p.id === guestId);
}

/** Letters of `owner`'s word the opponent has uncovered (by guessing or hint). */
export function revealedSet(s: RoomState, owner: number): Set<string> {
  const opp = s.players[attackerOf(s, owner)]; // the player who is guessing this word
  const out = new Set<string>();
  const word = s.players[owner]?.word;
  if (!word || !opp) return out;
  for (const l of opp.guessed) if (word.includes(l)) out.add(l);
  for (const l of opp.hintLetters) out.add(l);
  return out;
}

export function patternOf(s: RoomState, owner: number): (string | null)[] {
  const word = s.players[owner]?.word;
  if (!word) return [];
  const rev = revealedSet(s, owner);
  return [...word].map((c) => (rev.has(c) ? c : null));
}

function isFullyRevealed(s: RoomState, owner: number): boolean {
  const word = s.players[owner]?.word;
  if (!word) return false;
  const rev = revealedSet(s, owner);
  return [...word].every((c) => rev.has(c));
}

/** Distinct, still-hidden letters of the owner's word. */
export function hintableLetters(s: RoomState, owner: number): string[] {
  const word = s.players[owner]?.word;
  if (!word) return [];
  const rev = revealedSet(s, owner);
  return [...new Set(word)].filter((c) => !rev.has(c)).sort();
}

const isOpen = (r: HintRequest) => r.status === 'pending' || r.status === 'accepted';

function touch(s: RoomState, now: number) {
  s.lastActivity = now;
}

// ---------------------------------------------------------------- room lifecycle

export function createRoom(a: { code: string; matchId: string; creator: Guest; settings: Settings; now: number; game?: GameId; maxPlayers?: number }): RoomState {
  return {
    code: a.code, game: a.game ?? 'wordduel', mg: null, maxPlayers: clampPlayers(a.maxPlayers), matchId: a.matchId, phase: 'lobby',
    players: [newPlayer(a.creator, a.now)],
    turn: 0, turnNumber: 0, settings: a.settings,
    requests: [], guessLog: [], chat: [],
    music: { trackId: null, playing: false, offsetMs: 0, serverTs: a.now },
    createdAt: a.now, startedAt: null, endedAt: null, winner: null,
    lastActivity: a.now, closed: false, closedReason: null, closedAt: null,
  };
}

export function joinRoom(s: RoomState, g: Guest, now: number, opts: { allowNew?: boolean } = {}): Result<{ seat: number; rejoined: boolean }> {
  if (s.closed || s.phase === 'closed') return fail('room_closed', 'This room has been closed.');
  const existing = seatOf(s, g.id);
  if (existing >= 0) {
    touch(s, now);
    return { ok: true, seat: existing, rejoined: true };
  }
  if (opts.allowNew === false) return fail('maintenance', 'WordDuel is in maintenance mode. Only existing players can reconnect.');
  if (s.players.length >= capacity(s)) return fail('room_full', `This room already has ${NUMBER_WORD[capacity(s)]} players.`);
  if (s.players.some((p) => p.nickname.toLowerCase() === g.nickname.toLowerCase()))
    return fail('nickname_taken', capacity(s) === 2 ? 'Your opponent already uses that nickname. Pick another one.' : 'Another player in this room already uses that nickname. Pick another one.');
  s.players.push(newPlayer(g, now));
  touch(s, now);
  return { ok: true, seat: s.players.length - 1, rejoined: false };
}

export function setReady(s: RoomState, seat: number, ready: boolean, now: number): Result<{ started: boolean }> {
  if (s.phase !== 'lobby') return fail('bad_phase', 'The lobby is closed for changes.');
  s.players[seat].ready = ready;
  touch(s, now);
  if (s.players.length === capacity(s) && s.players.every((p) => p.ready)) {
    if (s.game === 'wordduel') s.phase = 'words';
    else startMini(s, now);
    return { ok: true, started: true };
  }
  return { ok: true, started: false };
}

export function validateWord(raw: unknown, settings: Pick<Settings, 'minWordLength' | 'maxWordLength'>): Result<{ word: string }> {
  if (typeof raw !== 'string') return fail('invalid_word', 'Enter a word.');
  const word = raw.trim().toUpperCase();
  if (!word) return fail('invalid_word', 'Enter a word.');
  if (!/^[A-Z]+$/.test(word)) return fail('invalid_word', 'Use English letters only (A-Z), with no spaces, numbers or symbols.');
  if (word.length < settings.minWordLength || word.length > settings.maxWordLength)
    return fail('invalid_word', `Word must be ${settings.minWordLength}-${settings.maxWordLength} letters long.`);
  if (new Set(word).size < 2) return fail('invalid_word', 'Use a word with at least two different letters.');
  return { ok: true, word };
}

/** Both words in => match starts. A word can be changed until the opponent has also locked in. */
export function submitWord(s: RoomState, seat: number, raw: unknown, now: number, rand: () => number = Math.random): Result<{ started: boolean }> {
  if (s.game !== 'wordduel') return fail('wrong_game', 'This room is not playing WordDuel.');
  if (s.phase !== 'words') return fail('bad_phase', s.phase === 'playing' ? 'The match already started; words are locked.' : 'Not ready for words yet.');
  const v = validateWord(raw, s.settings);
  if (!v.ok) return v;
  s.players[seat].word = v.word;
  touch(s, now);
  if (s.players.length === capacity(s) && s.players.every((p) => p.word)) {
    s.phase = 'playing';
    s.startedAt = now;
    s.turn = Math.min(s.players.length - 1, Math.floor(rand() * s.players.length));
    s.turnNumber = 1;
    return { ok: true, started: true };
  }
  return { ok: true, started: false };
}

// ---------------------------------------------------------------- guessing

export function guess(s: RoomState, seat: number, raw: unknown, now: number): Result<{ letter: string; hit: boolean; positions: number[]; finished: boolean; winner: number | null }> {
  if (s.game !== 'wordduel') return fail('wrong_game', 'This room is not playing WordDuel.');
  if (s.phase === 'finished' || s.phase === 'closed') return fail('match_over', 'The match is already over.');
  if (s.phase !== 'playing') return fail('bad_phase', 'The match has not started.');
  if (typeof raw !== 'string' || raw.length !== 1) return fail('invalid_guess', 'Guess exactly one letter.');
  const letter = raw.toUpperCase();
  if (!/^[A-Z]$/.test(letter)) return fail('invalid_guess', 'Guess a letter from A to Z.');
  if (s.turn !== seat) return fail('not_your_turn', "It's not your turn.");
  const me = s.players[seat];
  if (me.guessed.includes(letter) || me.hintLetters.includes(letter)) return fail('duplicate_guess', 'You already used that letter.');
  const tgt = targetOf(s, seat); // the next seat in the ring (with 2 players: your opponent)
  const target = s.players[tgt].word!;
  const positions: number[] = [];
  for (let i = 0; i < target.length; i++) if (target[i] === letter) positions.push(i);
  const hit = positions.length > 0;
  me.guessed.push(letter);
  me.attempts++;
  if (hit) me.correct++; else me.wrong++;
  s.guessLog.push({ seat, letter, hit, turn: s.turnNumber, at: now });
  touch(s, now);
  if (isFullyRevealed(s, tgt)) {
    finish(s, seat, now);
    return { ok: true, letter, hit, positions, finished: true, winner: seat };
  }
  s.turn = tgt; // the next seat plays next
  s.turnNumber++;
  return { ok: true, letter, hit, positions, finished: false, winner: null };
}

function finish(s: RoomState, winner: number, now: number) {
  s.phase = 'finished';
  s.winner = winner;
  s.endedAt = now;
  for (const r of s.requests) if (isOpen(r)) { r.status = 'cancelled'; r.respondedAt = now; }
  for (const p of s.players) p.playAgain = false;
}

// ---------------------------------------------------------------- hints

export function requestHint(s: RoomState, seat: number, type: unknown, now: number, id: string): Result<{ request: HintRequest }> {
  if (s.game !== 'wordduel') return fail('wrong_game', 'Hints are only part of WordDuel.');
  if (s.phase !== 'playing') return fail('bad_phase', 'Hints are only available during a match.');
  if (type !== 'synonym' && type !== 'letter') return fail('invalid_type', 'Unknown hint type.');
  expireHints(s, now);
  const me = s.players[seat];
  if (type === 'synonym') {
    if (me.synonymsReceived >= s.settings.synonymHints) return fail('no_hints_left', 'No synonym hints left.');
  } else {
    if (!s.settings.letterHintEnabled) return fail('hint_disabled', 'Letter hints are turned off.');
    if (me.lettersReceived >= 1) return fail('no_hints_left', 'No letter hint left.');
    if (hintableLetters(s, targetOf(s, seat)).length < 2) return fail('no_letters', "That word is almost revealed - no letter hint is possible.");
  }
  if (s.requests.some((r) => r.requester === seat && r.type === type && isOpen(r)))
    return fail('duplicate_request', 'You already have a pending request of that type.');
  const request: HintRequest = {
    id, requester: seat, type, status: 'pending', createdAt: now,
    expiresAt: now + s.settings.hintTimeoutSeconds * 1000, respondedAt: null, payload: null,
  };
  s.requests.push(request);
  touch(s, now);
  return { ok: true, request };
}

function findRequest(s: RoomState, id: unknown): HintRequest | undefined {
  return typeof id === 'string' ? s.requests.find((r) => r.id === id) : undefined;
}

/** Owner's client confirms the popup was displayed -> status 'accepted' (requester learns it was received). */
export function ackHint(s: RoomState, seat: number, id: unknown, now: number): Result<{ request: HintRequest; changed: boolean }> {
  const r = findRequest(s, id);
  if (!r) return fail('no_request', 'Unknown request.');
  if (targetOf(s, r.requester) !== seat) return fail('not_allowed', 'Only the player who was asked can answer this request.');
  if (r.status !== 'pending') return { ok: true, request: r, changed: false };
  if (now >= r.expiresAt) return { ok: true, request: r, changed: false };
  r.status = 'accepted';
  touch(s, now);
  return { ok: true, request: r, changed: true };
}

export type HintResponse = { action: 'decline' } | { action: 'submit'; synonym?: unknown; letter?: unknown };

export function respondHint(s: RoomState, seat: number, id: unknown, resp: HintResponse, now: number):
  Result<{ request: HintRequest; revealed?: { letter: string; positions: number[] } }> {
  const r = findRequest(s, id);
  if (!r) return fail('no_request', 'Unknown request.');
  if (targetOf(s, r.requester) !== seat) return fail('not_allowed', 'Only the player who was asked can answer this request.');
  if (s.phase !== 'playing') return fail('bad_phase', 'The match is not in progress.');
  if (!isOpen(r)) return fail('request_closed', `This request is already ${r.status}.`);
  if (now >= r.expiresAt) {
    r.status = 'expired';
    r.respondedAt = now;
    return fail('request_expired', 'This request has expired.');
  }
  const owner = seat; // the responder owns the word being hinted
  const requester = s.players[r.requester];
  if (resp.action === 'decline') {
    r.status = 'declined';
    r.respondedAt = now;
    touch(s, now);
    return { ok: true, request: r };
  }
  const word = s.players[owner].word!;
  if (r.type === 'synonym') {
    if (typeof resp.synonym !== 'string') return fail('invalid_hint', 'Enter a hint.');
    const text = resp.synonym.replace(/\s+/g, ' ').trim();
    if (text.length < 2 || text.length > MAX_SYNONYM_LEN) return fail('invalid_hint', `Hint must be 2-${MAX_SYNONYM_LEN} characters.`);
    if (!/^[\p{L}\p{N}][\p{L}\p{N} '’".,!?:;()\-]*$/u.test(text)) return fail('invalid_hint', 'Use letters, numbers and simple punctuation only.');
    const squashed = text.toUpperCase().replace(/[^A-Z]/g, '');
    if (squashed === word || squashed.includes(word))
      return fail('invalid_hint', "That would give away your secret word. Use a different word.");
    if (requester.synonymsReceived >= s.settings.synonymHints) return fail('no_hints_left', 'No synonym hints left for your opponent.');
    r.payload = text;
    r.status = 'completed';
    r.respondedAt = now;
    requester.synonymsReceived++; // atomic: status + counter change together, synchronously
    touch(s, now);
    return { ok: true, request: r };
  }
  // letter hint
  const available = hintableLetters(s, owner);
  if (available.length < 2) {
    r.status = 'cancelled';
    r.respondedAt = now;
    return fail('no_letters', 'Too few hidden letters remain; this request was cancelled.');
  }
  if (typeof resp.letter !== 'string' || !/^[A-Za-z]$/.test(resp.letter)) return fail('invalid_hint', 'Choose one letter.');
  const letter = resp.letter.toUpperCase();
  if (!available.includes(letter)) return fail('invalid_hint', 'That letter is not available (not in your word, or already revealed).');
  if (requester.lettersReceived >= 1) return fail('no_hints_left', 'No letter hint left for your opponent.');
  requester.hintLetters.push(letter);
  requester.lettersReceived++;
  r.payload = letter;
  r.status = 'completed';
  r.respondedAt = now;
  touch(s, now);
  const positions: number[] = [];
  for (let i = 0; i < word.length; i++) if (word[i] === letter) positions.push(i);
  return { ok: true, request: r, revealed: { letter, positions } };
}

export function cancelHint(s: RoomState, seat: number, id: unknown, now: number): Result<{ request: HintRequest }> {
  const r = findRequest(s, id);
  if (!r) return fail('no_request', 'Unknown request.');
  if (r.requester !== seat) return fail('not_allowed', 'Only the requester can cancel.');
  if (!isOpen(r)) return fail('request_closed', `This request is already ${r.status}.`);
  r.status = 'cancelled';
  r.respondedAt = now;
  touch(s, now);
  return { ok: true, request: r };
}

export function expireHints(s: RoomState, now: number): HintRequest[] {
  const out: HintRequest[] = [];
  for (const r of s.requests) {
    if (isOpen(r) && now >= r.expiresAt) {
      r.status = 'expired';
      r.respondedAt = now;
      out.push(r);
    }
  }
  return out;
}

// ---------------------------------------------------------------- chat

export function addChat(s: RoomState, seat: number, raw: unknown, now: number, id: string): Result<{ message: ChatMsg }> {
  if (!s.settings.chatEnabled) return fail('chat_disabled', 'Chat is turned off.');
  if (typeof raw !== 'string') return fail('invalid_message', 'Message must be text.');
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return fail('invalid_message', 'Message is empty.');
  if (text.length > MAX_CHAT_LEN) return fail('invalid_message', `Message is too long (max ${MAX_CHAT_LEN}).`);
  const message: ChatMsg = { id, seat, nickname: s.players[seat].nickname, text, at: now };
  s.chat.push(message);
  if (s.chat.length > MAX_CHAT_HISTORY) s.chat.splice(0, s.chat.length - MAX_CHAT_HISTORY);
  touch(s, now);
  return { ok: true, message };
}

// ---------------------------------------------------------------- shared music

export interface TrackRef {
  id: string;
  title: string;
  category: string;
  url: string;
}

const MAX_TRACK_MS = 6 * 3600 * 1000; // sanity cap; clients clamp to the real duration
const MAX_SKIP_MS = 60_000;

export function musicPosition(m: MusicState, now: number): number {
  return m.playing ? m.offsetMs + Math.max(0, now - m.serverTs) : m.offsetMs;
}

export type MusicCommand =
  | { action: 'play' | 'pause' | 'next' | 'prev' }
  | { action: 'select'; trackId: unknown }
  | { action: 'seek'; toMs: unknown }
  | { action: 'skip'; deltaMs: unknown }
  | { action: 'ended'; trackId: unknown };

export function applyMusic(s: RoomState, cmd: MusicCommand, tracks: TrackRef[], now: number): Result<{ changed: boolean }> {
  if (!s.settings.musicEnabled) return fail('music_disabled', 'Music is turned off.');
  if (s.phase === 'closed') return fail('room_closed', 'Room closed.');
  const m = s.music;
  const idx = tracks.findIndex((t) => t.id === m.trackId);
  const setTrack = (t: TrackRef) => {
    s.music = { trackId: t.id, playing: true, offsetMs: 0, serverTs: now };
  };
  if (tracks.length === 0) return fail('no_tracks', 'No music tracks are available.');
  switch (cmd.action) {
    case 'select': {
      const t = tracks.find((x) => x.id === cmd.trackId);
      if (!t) return fail('invalid_track', 'That track is not available.');
      setTrack(t);
      break;
    }
    case 'next':
      setTrack(tracks[(idx + 1 + tracks.length) % tracks.length]);
      break;
    case 'prev':
      setTrack(tracks[(idx <= 0 ? tracks.length - 1 : idx - 1)]);
      break;
    case 'ended': {
      // Both players report the end of a track; only the first report advances.
      if (cmd.trackId !== m.trackId || !m.playing) return { ok: true, changed: false };
      setTrack(tracks[(idx + 1) % tracks.length]);
      break;
    }
    case 'seek':
    case 'skip': {
      if (m.trackId === null || idx < 0) return fail('no_track', 'Nothing is playing.');
      const v = cmd.action === 'seek' ? cmd.toMs : cmd.deltaMs;
      if (typeof v !== 'number' || !Number.isFinite(v)) return fail('invalid_command', 'Invalid position.');
      const pos = cmd.action === 'seek' ? v : musicPosition(m, now) + Math.max(-MAX_SKIP_MS, Math.min(MAX_SKIP_MS, v));
      s.music = { trackId: m.trackId, playing: m.playing, offsetMs: Math.round(Math.max(0, Math.min(MAX_TRACK_MS, pos))), serverTs: now };
      break;
    }
    case 'play':
      if (m.trackId === null || idx < 0) setTrack(tracks[0]);
      else if (!m.playing) s.music = { trackId: m.trackId, playing: true, offsetMs: m.offsetMs, serverTs: now };
      else return { ok: true, changed: false };
      break;
    case 'pause':
      if (!m.playing) return { ok: true, changed: false };
      s.music = { trackId: m.trackId, playing: false, offsetMs: musicPosition(m, now), serverTs: now };
      break;
    default:
      return fail('invalid_command', 'Unknown music command.');
  }
  touch(s, now);
  return { ok: true, changed: true };
}

// ---------------------------------------------------------------- rematch & closing

export function playAgain(s: RoomState, seat: number, newMatchId: string, now: number): Result<{ restarted: boolean }> {
  if (s.phase !== 'finished' || s.closed) return fail('bad_phase', 'A rematch is only possible after a finished match.');
  s.players[seat].playAgain = true;
  touch(s, now);
  if (s.players.length === capacity(s) && s.players.every((p) => p.playAgain)) {
    s.matchId = newMatchId;
    if (s.game !== 'wordduel') {
      s.requests = []; s.guessLog = [];
      startMini(s, now);
      return { ok: true, restarted: true };
    }
    s.phase = 'words';
    s.turn = 0;
    s.turnNumber = 0;
    s.requests = [];
    s.guessLog = [];
    s.startedAt = null;
    s.endedAt = null;
    s.winner = null;
    for (const p of s.players) {
      Object.assign(p, { word: null, playAgain: false, ready: true, attempts: 0, correct: 0, wrong: 0, guessed: [], hintLetters: [], synonymsReceived: 0, lettersReceived: 0 });
    }
    return { ok: true, restarted: true };
  }
  return { ok: true, restarted: false };
}

/** Returns true if an unfinished match was abandoned by this close. */
export function closeRoom(s: RoomState, reason: string, now: number): boolean {
  if (s.closed) return false;
  const abandoned = s.phase !== 'finished';
  if (abandoned) s.phase = 'closed';
  s.closed = true;
  s.closedReason = reason;
  s.closedAt = now;
  for (const r of s.requests) if (isOpen(r)) { r.status = 'cancelled'; r.respondedAt = now; }
  return abandoned;
}

// ---------------------------------------------------------------- views

export function matchDurationSeconds(s: RoomState): number | null {
  return s.startedAt !== null && s.endedAt !== null ? Math.max(0, Math.round((s.endedAt - s.startedAt) / 1000)) : null;
}

export function guessedView(s: RoomState, guesser: number) {
  const target = s.players[targetOf(s, guesser)]?.word;
  const g = s.players[guesser];
  if (!target) return [];
  return [
    ...g.guessed.map((letter) => ({ letter, state: target.includes(letter) ? 'hit' : 'miss' })),
    ...g.hintLetters.map((letter) => ({ letter, state: 'hint' })),
  ];
}

/** How many letters of `owner`'s word are uncovered (public: it is only a count). */
function shownCount(s: RoomState, owner: number): number {
  const word = s.players[owner]?.word;
  if (!word) return 0;
  const rev = revealedSet(s, owner);
  return [...word].filter((c) => rev.has(c)).length;
}

/** Personalised, secret-safe snapshot for one seat. Nobody else's word is EVER included before the match ends. */
export function snapshotFor(s: RoomState, seat: number, connected: boolean[], now: number) {
  const n = s.players.length;
  const tgt = n > 1 ? targetOf(s, seat) : -1;    // whose word I am guessing
  const att = n > 1 ? attackerOf(s, seat) : -1;  // who is guessing my word
  const me = s.players[seat];
  const other = tgt >= 0 ? s.players[tgt] : undefined;
  const over = s.phase === 'finished' || s.phase === 'closed';
  const reveal = s.phase === 'finished';
  const stat = (p?: PlayerState) => ({ attempts: p?.attempts ?? 0, correct: p?.correct ?? 0, wrong: p?.wrong ?? 0 });
  const hintsLeft = (p?: PlayerState) => ({
    synonym: p ? Math.max(0, s.settings.synonymHints - p.synonymsReceived) : 0,
    letter: p && s.settings.letterHintEnabled ? Math.max(0, 1 - p.lettersReceived) : 0,
  });
  // a hint request goes to the owner of the word the requester is guessing: the NEXT seat in the ring
  const incomingReq = s.requests.find((r) => targetOf(s, r.requester) === seat && isOpen(r) && now < r.expiresAt);
  const incoming = incomingReq
    ? {
        id: incomingReq.id, type: incomingReq.type, status: incomingReq.status, expiresAt: incomingReq.expiresAt,
        requesterNickname: s.players[incomingReq.requester].nickname,
        availableLetters: incomingReq.type === 'letter' ? hintableLetters(s, seat) : undefined,
      }
    : null;
  const outgoing = s.requests
    .filter((r) => r.requester === seat && isOpen(r) && now < r.expiresAt)
    .map((r) => ({ id: r.id, type: r.type, status: r.status, expiresAt: r.expiresAt }));
  // A second open incoming request (other type) is delivered after the first completes; keep the API simple.
  return {
    code: s.code,
    game: s.game,
    maxPlayers: capacity(s),
    mini: miniView(s, seat, now),
    matchId: s.matchId,
    phase: s.phase,
    closed: s.closed,
    closedReason: s.closedReason,
    seat,
    turn: s.phase === 'playing' ? s.turn : null,
    turnNumber: s.turnNumber,
    players: s.players.map((p, i) => ({
      seat: i, nickname: p.nickname, avatar: p.avatar, ready: p.ready,
      connected: !!connected[i], wordSubmitted: !!p.word, playAgain: p.playAgain,
    })),
    myWord: me.word, // owner only
    targetSeat: tgt >= 0 ? tgt : null,
    attackerSeat: att >= 0 ? att : null,
    target: other?.word ? { length: other.word.length, pattern: patternOf(s, tgt), guessed: guessedView(s, seat) } : null,
    mine: me.word ? { length: me.word.length, pattern: patternOf(s, seat), guessed: guessedView(s, att) } : null,
    // WordDuel ring overview (public, counts only): who is guessing whose word and how far along they are
    ring: s.game === 'wordduel' && s.phase !== 'lobby'
      ? s.players.map((p, i) => ({ seat: i, target: targetOf(s, i), length: p.word?.length ?? null, shown: shownCount(s, i), done: !!p.word && isFullyRevealed(s, i) }))
      : null,
    stats: s.players.map(stat),
    hintsLeft: s.players.map(hintsLeft),
    incoming,
    outgoing,
    hintHistory: s.requests.map((r) => ({
      id: r.id, requester: r.requester, type: r.type, status: r.status,
      // only the player who asked (and the one who answered) ever see the hint text
      payload: r.status === 'completed' && (r.requester === seat || targetOf(s, r.requester) === seat) ? r.payload : null,
      requestedAt: r.createdAt, respondedAt: r.respondedAt,
    })),
    chat: s.chat.slice(-100),
    music: { ...s.music, positionMs: musicPosition(s.music, now) },
    serverNow: now,
    settings: {
      chatEnabled: s.settings.chatEnabled, musicEnabled: s.settings.musicEnabled,
      keyboardLayout: s.settings.keyboardLayout, keyboardSounds: s.settings.keyboardSounds,
      synonymHints: s.settings.synonymHints, letterHintEnabled: s.settings.letterHintEnabled,
      hintTimeoutSeconds: s.settings.hintTimeoutSeconds,
      minWordLength: s.settings.minWordLength, maxWordLength: s.settings.maxWordLength,
    },
    result: over
      ? {
          winner: s.winner,
          words: reveal && s.game === 'wordduel' ? s.players.map((p) => p.word) : null,
          summary: s.mg?.summary ?? null,
          durationSeconds: matchDurationSeconds(s),
          players: s.players.map((p) => ({
            nickname: p.nickname, avatar: p.avatar, attempts: p.attempts, correct: p.correct, wrong: p.wrong,
            synonymHints: p.synonymsReceived, letterHints: p.lettersReceived,
          })),
        }
      : null,
  };
}
