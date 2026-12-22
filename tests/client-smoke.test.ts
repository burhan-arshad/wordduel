// Loads the REAL browser code (public/js/*.js) in jsdom and feeds it the REAL server snapshots for 2, 3 and 4 players,
// to make sure every screen renders without errors. Needs `npm i -D jsdom`; the test skips itself when jsdom is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as E from '../src/game/engine';
import * as G from '../src/game/games';
import { DEFAULT_SETTINGS, publicSettings } from '../src/game/settings';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAMES = ['Alice', 'Bob', 'Cara', 'Dan'];
const T0 = 50_000_000;
const g = (i: number) => ({ id: `p${i}`, nickname: NAMES[i], avatar: 'fox' });

function room(game: G.GameId, n: number, ready = true) {
  const s = E.createRoom({ code: 'ABC234', matchId: 'm1', creator: g(0), settings: { ...DEFAULT_SETTINGS }, now: T0, game, maxPlayers: n });
  for (let i = 1; i < n; i++) E.joinRoom(s, g(i), T0);
  if (ready) for (let i = 0; i < n; i++) E.setReady(s, i, true, T0);
  return s;
}
const snap = (s: E.RoomState, seat: number, now = T0 + 1000) => ({ ...E.snapshotFor(s, seat, s.players.map(() => true), now), music: { ...E.snapshotFor(s, seat, [true], now).music } });

let jsdomMod: any = null;
try { jsdomMod = await import('jsdom'); } catch { /* not installed */ }

test('client screens render for 2, 3 and 4 players (real snapshots, real browser code, jsdom)', { skip: !jsdomMod && 'jsdom is not installed (npm i -D jsdom)' }, async () => {
  const html = readFileSync(join(root, 'public', 'index.html'), 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '');
  const dom = new jsdomMod.JSDOM(html, { url: 'https://wordduel.test/', pretendToBeVisual: true });
  const w = dom.window as any;
  const def = (k: string, v: unknown) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location', 'navigator', 'HTMLElement', 'Node', 'Element', 'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'MutationObserver', 'getComputedStyle', 'DOMParser', 'HTMLInputElement']) def(k, w[k]);
  def('requestAnimationFrame', (f: any) => setTimeout(f, 0));
  def('cancelAnimationFrame', (id: any) => clearTimeout(id));
  w.scrollTo = () => {};
  def('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  def('Audio', function () { return new Proxy({ play: () => Promise.resolve(), volume: 1, paused: true, currentTime: 0 } as any, { get: (t, p) => (p in t ? t[p] : () => {}), set: (t, p, v) => { t[p] = v; return true; } }); });
  w.AudioContext = undefined;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_t, p) => (p === 'canvas' ? {} : () => {}), set: () => true });
  w.confirm = () => true;

  // the app starts a few intervals: do not let them keep the test process alive
  const realSetInterval = globalThis.setInterval;
  (globalThis as any).setInterval = (f: any, ms?: number, ...a: any[]) => { const t: any = realSetInterval(f, ms, ...a); t.unref?.(); return t; };
  const sockets: any[] = [];
  const posts: { path: string; body: any }[] = [];
  def('WebSocket', class { sent: string[] = []; readyState = 1; onopen: any; onmessage: any; onclose: any; constructor(public url: string) { sockets.push(this); } send(d: string) { this.sent.push(d); } close() { this.readyState = 3; } });
  def('fetch', async (path: string, init?: any) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    if (init?.method === 'POST') posts.push({ path, body });
    let data: any = { ok: false };
    if (path === '/api/config') data = { ok: true, settings: publicSettings({ ...DEFAULT_SETTINGS }), avatars: ['fox', 'cat', 'owl'] };
    else if (path === '/api/music') data = { ok: true, enabled: false, tracks: [] };
    else if (path === '/api/rooms' && init?.method === 'POST') data = { ok: true, code: 'ABC234', guestId: 'g', token: 'tok' };
    else if (path.startsWith('/api/rooms/')) data = { ok: true, exists: true };
    return { json: async () => data };
  });
  const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
  const app = () => w.document.getElementById('app') as HTMLElement;

  // ---- boot logged out: home screen with all 8 games, then the create form with the player picker
  await import('../public/js/app.js');
  await tick(20);
  assert.equal(w.document.querySelectorAll('.gamecard').length, 19);
  const brandSrc = readFileSync(join(root, 'public', 'js', 'brand.js'), 'utf8');
  const brandName = /name: '([^']+)'/.exec(brandSrc)![1], brandBy = /by: '([^']+)'/.exec(brandSrc)![1];
  assert.equal(w.document.querySelector('.logo .mark')!.textContent, brandName);
  assert.equal(w.document.querySelector('.logo .byline')!.textContent, `by ${brandBy}`);
  assert.equal(w.document.querySelectorAll('.logo .tiles span').length, brandName.length, 'the tiles spell the name');
  assert.match(w.document.querySelector('.devcard')!.textContent ?? '', /Burhan/, 'the credit at the bottom stays as it was');
  (w.document.querySelector('[data-game="tug"]') as HTMLElement).click();
  await tick();
  const picks = [...w.document.querySelectorAll('.sizechoice')] as HTMLElement[];
  assert.equal(picks.length, 3, 'the create screen offers 2, 3 and 4 players');
  assert.equal(picks.find((p) => p.getAttribute('aria-pressed') === 'true')?.dataset.n, '2', 'default is 2 players');
  picks[2].click();
  assert.equal(w.localStorage.getItem('wd_players'), '4');
  (w.document.getElementById('nick') as HTMLInputElement).value = 'Alice';
  (w.document.querySelector('form') as HTMLFormElement).dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
  await tick(20);
  const created = posts.find((p) => p.path === '/api/rooms');
  assert.ok(created, 'the room was requested');
  assert.equal(created!.body.maxPlayers, 4);
  assert.equal(created!.body.game, 'tug');
  assert.equal(sockets.length, 1, 'then the socket connects');
  const ws = sockets[0];
  ws.onopen?.();

  const push = async (state: any) => { ws.onmessage({ data: JSON.stringify({ t: 'state', state }) }); await tick(); };
  const text = () => app().textContent ?? '';

  // ---- lobbies
  let s = room('quiz', 3, false);
  E.joinRoom(s, g(2), T0); // already in
  s.players.pop(); // only 2 of 3 present
  await push(snap(s, 0));
  assert.match(text(), /Waiting for player 3/);
  assert.match((w.document.querySelector('a.wa') as HTMLAnchorElement).href, /^https:\/\/wa\.me\/\?text=.*ABC234/, 'WhatsApp invite link with the room link');
  assert.match(text(), /Waiting for 1 more player/);
  assert.equal(w.document.querySelectorAll('.pcard').length, 3);
  s = room('quiz', 4, false);
  await push(snap(s, 2));
  assert.equal(w.document.querySelectorAll('.pcard').length, 4);
  assert.match(text(), /0\/4/);

  // ---- every mini game, every player count, every seat
  const games: G.GameId[] = ['tug', 'chain', 'draw', 'connect4', 'mines', 'tictactoe', 'quiz', 'memory', 'scramble', 'charades', 'typing', 'wordle', 'codequiz', 'bulls', 'npat', 'cricket', 'snakes', 'ludo'];
  for (const game of games) for (const n of [2, 3, 4]) {
    const st = room(game, n);
    G.startMini(st, T0, () => 0);
    for (let seat = 0; seat < n; seat++) {
      await push(snap(st, seat, T0 + 4000));
      const t = text();
      assert.ok(t.length > 20, `${game} ${n}p seat ${seat} rendered`);
      for (let i = 0; i < n; i++) assert.ok(t.includes(NAMES[i]), `${game} ${n}p seat ${seat} shows ${NAMES[i]}`);
    }
  }

  // ---- game specific details
  let st = room('connect4', 4); G.startMini(st, T0, () => 0);
  await push(snap(st, 0));
  assert.equal(w.document.querySelectorAll('.c4col').length, 9);
  assert.equal(w.document.querySelectorAll('.c4cell').length, 9 * 7);
  st = room('tictactoe', 3); G.startMini(st, T0, () => 0);
  await push(snap(st, 1));
  assert.equal(w.document.querySelectorAll('.tcell').length, 16);
  st = room('tictactoe', 2); G.startMini(st, T0, () => 0);
  await push(snap(st, 1));
  assert.equal(w.document.querySelectorAll('.tcell').length, 9);
  st = room('mines', 4); G.startMini(st, T0, () => 0);
  await push(snap(st, 3));
  assert.equal(w.document.querySelectorAll('.mcell').length, 48);
  st = room('tug', 3); G.startMini(st, T0, () => 0);
  await push(snap(st, 0, T0 + 6000));
  assert.equal(w.document.querySelectorAll('.tugbar').length, 3, 'three bars instead of a rope');
  st = room('tug', 2); G.startMini(st, T0, () => 0);
  await push(snap(st, 0, T0 + 6000));
  assert.equal(w.document.querySelectorAll('.tugbar').length, 0);
  assert.ok(w.document.querySelector('.rope'));

  st = room('memory', 4); G.startMini(st, T0, () => 0);
  await push(snap(st, 0));
  assert.equal(w.document.querySelectorAll('.mcard').length, 24);
  st = room('memory', 2); G.startMini(st, T0, () => 0);
  await push(snap(st, 0));
  assert.equal(w.document.querySelectorAll('.mcard').length, 16);
  st = room('scramble', 3); G.startMini(st, T0, () => 0);
  await push(snap(st, 1, T0 + 5000));
  assert.ok(w.document.querySelectorAll('.scrtile').length >= 5, 'scrambled letters');
  assert.match(text(), /Category:/);
  st = room('charades', 3); G.startMini(st, T0, () => 0);
  await push(snap(st, 0));
  assert.ok(w.document.querySelectorAll('.emobtn').length > 60, 'the describer gets the emoji palette');
  assert.match(text(), /Describe it with emoji only/);
  await push(snap(st, 2));
  assert.equal(w.document.querySelectorAll('.emobtn').length > 60 && !(w.document.querySelector('.emojipalette') as HTMLElement).hidden, false, 'guessers never see the palette');
  assert.ok(!text().includes((st.mg as G.CharadesState).word.toUpperCase()), 'the phrase is not on a guesser screen');
  st = room('draw', 3); G.startMini(st, T0, () => 0);
  await push(snap(st, 1));
  assert.match(text(), /Hard|Medium/);

  st = room('typing', 3); G.startMini(st, T0, () => 0);
  await push(snap(st, 1, T0 + 5000));
  assert.equal(w.document.querySelectorAll('.tch').length, G.TYPING_TEXTS[(st.mg as G.TypingState).order[0]].length, 'the text to type');
  assert.equal(w.document.querySelectorAll('.tugbar').length, 3, 'a progress bar per player');
  st = room('wordle', 4); G.startMini(st, T0, () => 0);
  G.miniAction(st, 0, { a: 'guess', text: 'about' } as any, T0 + 10);
  await push(snap(st, 0, T0 + 20));
  assert.equal(w.document.querySelectorAll('.wrow').length, 6);
  assert.equal(w.document.querySelectorAll('.wother').length, 3, 'the other players show colours only');
  assert.match(w.document.querySelector('.wgrid')!.textContent ?? '', /ABOUT/, 'my own letters');
  await push(snap(st, 1, T0 + 20));
  assert.ok(!(w.document.querySelector('.wgrid')!.textContent ?? '').includes('ABOUT'), 'nobody else sees my letters');
  st = room('codequiz', 2); G.startMini(st, T0, () => 0);
  await push(snap(st, 0, T0 + 5000));
  assert.equal(w.document.querySelectorAll('.cqopt').length, 4);
  st = room('bulls', 3); G.startMini(st, T0, () => 0);
  G.miniAction(st, st.turn, { a: 'guess', text: '0123' } as any, T0 + 5);
  await push(snap(st, 2, T0 + 10));
  assert.equal(w.document.querySelectorAll('.bullsrow').length, 1);

  st = room('ludo', 4); G.startMini(st, T0, () => 0);
  await push(snap(st, 0, T0 + 10));
  assert.equal(w.document.querySelectorAll('.ltoken').length, 16, '4 tokens per player');
  assert.ok(w.document.querySelectorAll('.ludoboard rect').length > 80, 'the board is drawn');
  const lm = st.mg as G.LudoState;
  lm.tokens[0] = [5, 51, -1, 56]; lm.stage = 'move'; lm.dice = 3; lm.legal = [0, 1]; // two tokens can move
  await push(snap(st, 0, T0 + 20));
  assert.equal(w.document.querySelectorAll('.ltoken.legal').length, 2, 'the tokens that can move glow');
  await push(snap(st, 1, T0 + 20));
  assert.equal(w.document.querySelectorAll('.ltoken.legal').length, 0, 'only the player to move can click tokens');
  st = room('snakes', 3); G.startMini(st, T0, () => 0);
  (st.mg as G.SnakesState).pos = [14, 0, 99];
  await push(snap(st, 2, T0 + 10));
  assert.equal(w.document.querySelectorAll('.snakeboard rect').length, 100);
  assert.equal(w.document.querySelectorAll('.snakeboard circle').length >= 3, true);
  st = room('npat', 3); G.startMini(st, T0, () => 0);
  await push(snap(st, 0, T0 + 10));
  assert.equal(w.document.querySelectorAll('.npfields input').length, 4);
  assert.ok(/^[A-Z]$/.test(w.document.querySelector('.npletter')!.textContent ?? ''), 'the round letter');
  const nm = st.mg as G.NpatState; const L = nm.letters[0].toLowerCase();
  G.miniAction(st, 0, { a: 'submit', answers: [`${L}ora`, `${L}ine`, `${L}ark`, `${L}ove`] } as any, T0 + 20);
  G.miniAction(st, 1, { a: 'submit', answers: ['', '', '', ''] } as any, T0 + 21);
  G.miniAction(st, 2, { a: 'submit', answers: ['', '', '', ''] } as any, T0 + 22);
  await push(snap(st, 1, T0 + 30));
  assert.ok(w.document.querySelectorAll('.npplayer').length === 3 && w.document.querySelectorAll('.npreject').length >= 4, 'vote screen with a reject button for the other players answers');
  st = room('cricket', 4); G.startMini(st, T0, () => 0);
  await push(snap(st, 2, T0 + 10));
  assert.equal(w.document.querySelectorAll('.crnum').length, 6);
  assert.match(text(), /BOWLER/);
  await push(snap(st, 0, T0 + 10));
  assert.match(text(), /BATTER/);

  // ---- events never throw
  const stEv = room('chain', 3); G.startMini(stEv, T0, () => 0);
  await push(snap(stEv, 0));
  for (const ev of [{ kind: 'timeout', seat: 1, out: true }, { kind: 'gave_up', seat: 2 }, { kind: 'open', seat: 1, cell: 3, bomb: true, name: 'Load Shedding' }, { kind: 'hint_asked', seat: 1 }, { kind: 'hint_declined', seat: 0, to: 0 }, { kind: 'round', winner: 2 }, { kind: 'qresult', winner: 2, name: 'Chai' }, { kind: 'chain_hint', seat: 2 }, { kind: 'flip', seat: 1, cell: 2 }, { kind: 'match', seat: 1 }, { kind: 'nomatch', seat: 0 }, { kind: 'typed', seat: 2 }, { kind: 'typing_result', order: [2] }, { kind: 'bulls_guess', seat: 1, bulls: 1, cows: 1 }, { kind: 'npat_stop', seat: 1 }, { kind: 'npat_vote' }, { kind: 'ball', batter: 1, runs: 6, out: false }, { kind: 'ball', batter: 1, runs: 0, out: true }, { kind: 'innings', batter: 2 }, { kind: 'snakes_roll', seat: 1, dice: 4, via: 'ladder' }, { kind: 'ludo_move', seat: 1, dice: 6, token: 0, captured: 1 }, { kind: 'ludo_pass', seat: 2, dice: 3, why: 'nomove' }]) {
    ws.onmessage({ data: JSON.stringify({ t: 'event', kind: 'mg', ev }) });
  }

  // ---- results with 3 and 4 players
  for (const game of games) for (const n of [3, 4]) {
    const fin = room(game, n); G.startMini(fin, T0, () => 0);
    fin.phase = 'finished'; fin.winner = 1; fin.endedAt = T0 + 60_000;
    if (fin.mg) fin.mg.summary = 'Bob wins!';
    await push(snap(fin, 0));
    assert.match(text(), /Bob wins!/, `${game} ${n}p result`);
    assert.match(text(), /Play again/);
    assert.ok(w.document.querySelectorAll('.rtable .head').length === n, `${game} ${n}p result table has a column per player`);
  }

  // ---- WordDuel with 3 players: words, ring overview, hints, result
  const wd = room('wordduel', 3);
  assert.equal(wd.phase, 'words');
  await push(snap(wd, 0));
  assert.match(text(), /Secret words|secret word/i);
  assert.match(text(), /Cara will try to guess your word|will try to guess your word/);
  for (let i = 0; i < 3; i++) E.submitWord(wd, i, ['BANANA', 'HAPPY', 'CRISP'][i], T0, () => 0);
  assert.equal(wd.phase, 'playing');
  E.guess(wd, 0, 'H', T0);
  for (let seat = 0; seat < 3; seat++) {
    await push(snap(wd, seat));
    assert.equal(w.document.querySelectorAll('.ringitem').length, 3, 'ring overview');
    assert.match(text(), new RegExp(`${NAMES[(seat + 1) % 3]}'s word`));
    for (let o = 0; o < 3; o++) if (o !== seat) assert.ok(!text().includes(['BANANA', 'HAPPY', 'CRISP'][o]), 'no foreign secret word on screen');
  }
  E.requestHint(wd, 1, 'synonym', T0, 'r1'); // Bob asks Cara
  await push(snap(wd, 2));
  assert.match(w.document.getElementById('hintDock').textContent ?? '', /Bob needs a synonym hint/);
  await push(snap(wd, 1));
  assert.match(w.document.getElementById('hintDock').textContent ?? '', /Waiting for Cara/);
  wd.phase = 'finished'; wd.winner = 0; wd.endedAt = T0 + 9000;
  await push(snap(wd, 2));
  assert.equal(w.document.querySelectorAll('.rescard').length, 3);
  assert.match(text(), /BANANA/);

  // ---- WordDuel with 2 players keeps the duel layout
  const duel = room('wordduel', 2);
  for (let i = 0; i < 2; i++) E.submitWord(duel, i, ['BANANA', 'HAPPY'][i], T0, () => 0);
  await push(snap(duel, 0));
  assert.equal(w.document.querySelectorAll('.ringitem').length, 0);
  assert.ok(w.document.querySelector('.hud .vs'));
});
