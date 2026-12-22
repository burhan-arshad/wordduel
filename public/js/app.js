// Client. All game rules live on the server; this file only sends intents and renders what the server says.
// Secret words are never written to localStorage/sessionStorage. Only the guest token and room code are stored.
import { BRAND } from './brand.js';
import { h, icon, ls, toast, fmtTime } from './ui.js';
import { avatar, AVATAR_NAMES } from './avatars.js';
import { sfx, setSfxEnabled, isSfxMuted, setSfxMuted } from './sound.js';
import { music, ytIdOf } from './music.js';
import { GAME_META, createGames } from './games.js';

const S = {
  cfg: null,
  token: ls.get('wd_token'),
  code: ls.get('wd_room'),
  ws: null, connected: false, intentional: false, retry: 0, retryTimer: null, pingTimer: null,
  st: null, screen: null, update: null,
  chat: [], unread: 0, panel: null,
  clockOffset: 0,
  pendingGuess: false, pendingTimer: null,
  lastTurn: null, lastMatch: null,
  acked: new Set(), responding: new Set(),
  tracks: [],
};
window.__wd = S; // handy for debugging; contains no secrets beyond what the UI already shows

const app = document.getElementById('app');
const $ = (id) => document.getElementById(id);
const G = createGames({ S, show, send, toast, sfx, avatar, fmtTime, leaveRoom, feedbackCard });
const GAME_ORDER = ['wordduel', 'ludo', 'npat', 'cricket', 'snakes', 'draw', 'charades', 'typing', 'wordle', 'codequiz', 'bulls', 'connect4', 'memory', 'scramble', 'chain', 'quiz', 'mines', 'tictactoe', 'tug'];

// ---------------------------------------------------------------- api helpers
async function api(path, body) {
  try {
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return await res.json();
  } catch {
    return { ok: false, code: 'network', message: 'Cannot reach the server. Check your connection.' };
  }
}

async function loadConfig() {
  const r = await api('/api/config');
  if (r.ok) { S.cfg = r.settings; S.avatars = r.avatars; }
  else { S.cfg = S.cfg || { minWordLength: 3, maxWordLength: 12, nicknameMinLength: 2, nicknameMaxLength: 16 }; S.avatars = S.avatars || AVATAR_NAMES; }
}

function show(name, el, update) {
  S.screen = name;
  S.update = update || null;
  el.classList.add('screen');
  app.replaceChildren(el);
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- navigation
function logo(sub) {
  return h('div', { class: 'logo' },
    h('div', { class: 'tiles', 'aria-hidden': 'true' }, ...BRAND.name.toUpperCase().split('').map((c) => h('span', {}, c))),
    h('div', { class: 'mark' }, BRAND.name),
    h('div', { class: 'byline' }, 'by ', h('b', {}, BRAND.by)),
    sub ? h('div', { class: 'tag' }, sub) : null);
}

function gameCard(id) {
  const g = GAME_META[id];
  return h('button', { class: `gamecard g-${id}`, type: 'button', 'data-game': id, disabled: !!S.cfg?.maintenanceMode, onclick: () => screenCreate(id) },
    h('span', { class: 'gcic' }, icon(g.icon)),
    h('span', { class: 'gctx' }, h('b', {}, g.name), h('span', { class: 'sub' }, g.tagline)),
    h('span', { class: 'chip gctag' }, g.tag));
}

function screenHome() {
  closeAllOverlays();
  const maint = S.cfg?.maintenanceMode;
  const rejoin = S.code && S.token
    ? h('button', { class: 'btn good block', onclick: () => resume() }, icon('log-in'), `Rejoin room ${S.code}`)
    : null;
  const el = h('div', {},
    logo('Pick a game, send the link to your friends and play. 2, 3 or 4 players.'),
    maint ? h('div', { class: 'note' }, 'Games are in maintenance mode. New rooms are paused for a moment.') : null,
    h('div', { class: 'stack' },
      rejoin,
      h('h2', { class: 'hubtitle' }, 'Choose a game'),
      h('div', { class: 'gamegrid' }, ...GAME_ORDER.map(gameCard)),
      h('button', { class: 'btn block', onclick: () => screenJoin() }, icon('log-in'), 'Join with a code'),
      h('div', { class: 'row tri' },
        h('button', { class: 'btn grow', onclick: () => screenLeaderboard() }, icon('trophy'), 'Leaderboard'),
        h('button', { class: 'btn grow', onclick: () => screenAbout() }, icon('info'), 'About'),
        h('button', { class: 'btn grow', onclick: () => screenCredits() }, icon('heart'), 'Credits'))),
    h('div', { class: 'card howto' },
      h('h2', {}, 'How it works'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Pick a game and create a room for 2, 3 or 4 players.'),
        h('li', {}, 'Send the invite link to your friends.'),
        h('li', {}, 'Everybody presses Ready and you play.'),
        h('li', {}, 'Chat and listen to music together while you play.'))),
    h('button', { class: 'devcard', onclick: () => screenCredits() },
      h('span', { class: 'devic' }, icon('heart')),
      h('span', { class: 'devtx' }, h('span', { class: 'sub' }, 'Developed with passion by'), h('b', {}, 'Burhan')),
      icon('external-link')),
    h('footer', { class: 'credit' }, 'Free to play. No sign-up.'));
  show('home', el);
}

function backBar(title, onBack) {
  return h('div', { class: 'topbar' },
    h('button', { class: 'btn ghost icon', 'aria-label': 'Back', onclick: onBack || screenHome }, icon('home')),
    h('h2', {}, title));
}

function identityForm({ title, submitLabel, withCode, withCustomCode, withPlayers, prefillCode, onSubmit }) {
  const cfg = S.cfg;
  let chosen = ls.get('wd_avatar') || 'fox';
  const nick = h('input', { type: 'text', id: 'nick', autocomplete: 'nickname', maxlength: cfg.nicknameMaxLength, placeholder: 'Your nickname', value: ls.get('wd_nick') || '' });
  const code = withCode ? h('input', { type: 'text', id: 'code', class: 'code', maxlength: 10, placeholder: 'ABC234', autocapitalize: 'characters', autocomplete: 'off', value: prefillCode || '' }) : null;
  const custom = withCustomCode ? h('input', { type: 'text', id: 'customcode', class: 'code', maxlength: 10, placeholder: 'Optional, e.g. FRIENDS', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' }) : null;
  let size = [2, 3, 4].includes(Number(ls.get('wd_players'))) ? Number(ls.get('wd_players')) : 2;
  const sizeBtns = [2, 3, 4].map((n) => h('button', { type: 'button', class: 'sizechoice', 'data-n': String(n), 'aria-pressed': String(n === size), onclick: () => { size = n; ls.set('wd_players', String(n)); paintSize(); } }, h('b', {}, String(n)), h('span', {}, 'players')));
  const paintSize = () => sizeBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.n) === size)));
  const sizeField = withPlayers ? h('div', { class: 'field' }, 'How many players?', h('div', { class: 'sizepick', role: 'group', 'aria-label': 'Number of players' }, ...sizeBtns),
    h('span', { class: 'sub' }, 'The match starts when everybody has joined and pressed Ready.')) : null;
  const err = h('div', { class: 'error', role: 'alert' });
  const grid = h('div', { class: 'avatars', role: 'group', 'aria-label': 'Choose an avatar' });
  const paint = () => [...grid.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.a === chosen)));
  for (const a of S.avatars) grid.append(h('button', { type: 'button', 'data-a': a, 'aria-label': a, onclick: () => { chosen = a; paint(); } }, avatar(a, 48)));
  paint();
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, submitLabel);
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    btn.disabled = true;
    const r = await onSubmit({ nickname: nick.value, avatar: chosen, code: code?.value, customCode: custom?.value, maxPlayers: size });
    if (r && !r.ok) { err.textContent = r.message || 'Something went wrong.'; btn.disabled = false; }
  } },
    withCode ? h('label', { class: 'field' }, 'Room code', code) : null,
    withCustomCode ? h('label', { class: 'field' }, 'Room code (optional)', custom, h('span', { class: 'sub' }, 'Pick your own 4-10 letters or numbers, or leave empty for a random code. Anyone who knows the code can join, so avoid easy guesses.')) : null,
    sizeField,
    h('label', { class: 'field' }, 'Nickname', nick),
    h('div', { class: 'field' }, 'Avatar', grid),
    err, btn,
    h('div', { class: 'note' }, 'No account needed. Your guest identity is saved in this browser; if you clear site data it cannot be recovered.'));
  return h('div', { class: 'stack' }, backBar(title), h('div', { class: 'card' }, form));
}

function rulesCard(game) {
  const g = GAME_META[game] || GAME_META.wordduel;
  return h('div', { class: 'card rules' }, h('h2', {}, `How to play ${g.name}`), h('ul', {}, ...g.rules.map((r) => h('li', {}, r))));
}

function screenCreate(game = 'wordduel') {
  const form = identityForm({
    title: `${GAME_META[game].name}`, submitLabel: 'Create room', withCustomCode: true, withPlayers: true,
    onSubmit: async ({ nickname, avatar, customCode, maxPlayers }) => {
      const r = await api('/api/rooms', { nickname, avatar, token: S.token, customCode: (customCode || '').trim(), game, maxPlayers });
      if (!r.ok) return r;
      rememberIdentity(r, nickname, avatar);
      enterRoom(r.code);
      return r;
    },
  });
  form.append(rulesCard(game));
  show('create', form);
}

function screenJoin(prefill) {
  show('join', identityForm({
    title: 'Join room', submitLabel: 'Join room', withCode: true, prefillCode: prefill,
    onSubmit: async ({ nickname, avatar, code }) => {
      const r = await api('/api/rooms/join', { code, nickname, avatar, token: S.token });
      if (!r.ok) return r;
      rememberIdentity(r, nickname, avatar);
      enterRoom(r.code);
      return r;
    },
  }));
}

function rememberIdentity(r, nickname, avatar) {
  if (r.token) { S.token = r.token; ls.set('wd_token', r.token); }
  ls.set('wd_nick', nickname.trim());
  ls.set('wd_avatar', avatar);
}

function screenLoading(text) {
  show('loading', h('div', { class: 'center', style: 'margin:auto' }, h('div', { class: 'pulse bigic' }, icon('zap')), h('p', { class: 'sub' }, text)));
}

async function screenLeaderboard(game = 'wordduel') {
  const body = h('div', { class: 'stack' }, h('div', { class: 'sub center' }, 'Loading…'));
  const tabs = h('div', { class: 'lbtabs', role: 'tablist' }, ...GAME_ORDER.map((id) => h('button', { class: 'chip', type: 'button', role: 'tab', 'aria-selected': String(id === game), onclick: () => screenLeaderboard(id) }, GAME_META[id].name)));
  show('leaderboard', h('div', { class: 'stack' }, backBar('Leaderboard'), tabs, body));
  const r = await api(`/api/leaderboard?game=${game}`);
  if (S.screen !== 'leaderboard') return;
  if (!r.ok) { body.replaceChildren(h('div', { class: 'error' }, r.message || 'Could not load.')); return; }
  if (!r.enabled) { body.replaceChildren(h('div', { class: 'note' }, 'The leaderboard is turned off right now.')); return; }
  const wd = game === 'wordduel';
  const rows = r.rows.map((p, i) => h('tr', {},
    h('td', { class: 'rank' }, wd && p.best_attempts == null ? '-' : String(i + 1)),
    h('td', {}, h('span', { class: 'row', style: 'gap:8px;flex-wrap:nowrap' }, avatar(p.avatar, 26), p.nickname)),
    h('td', {}, String(p.played)), h('td', {}, String(p.wins)), h('td', {}, String(p.losses)),
    ...(wd ? [h('td', {}, p.best_attempts ?? '-'), h('td', {}, p.avg_attempts ?? '-')] : []), h('td', {}, `${p.win_pct}%`)));
  const heads = wd ? ['#', 'Player', 'Played', 'Wins', 'Losses', 'Best', 'Avg', 'Win %'] : ['#', 'Player', 'Played', 'Wins', 'Losses', 'Win %'];
  body.replaceChildren(
    r.rows.length
      ? h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, ...heads.map((t) => h('th', {}, t)))), h('tbody', {}, ...rows)))
      : h('div', { class: 'note' }, 'No finished matches yet. Be the first on the board!'),
    h('div', { class: 'note' }, wd
      ? 'Ranked by fewest attempts in a won match; ties go to more wins, then the faster win. Only completed matches count. Your guest identity lives in this browser, so clearing site data may make your record unrecoverable.'
      : 'Ranked by wins, then win rate. Only completed matches count. Your guest identity lives in this browser, so clearing site data may make your record unrecoverable.'));
}

function screenAbout() {
  show('about', h('div', { class: 'stack' }, backBar('About'),
    h('div', { class: 'card stack' },
      h('h2', {}, BRAND.name),
      h('p', { class: 'sub' }, `${BRAND.name} is a place to play real-time games with your friends, 2 to 4 players: WordDuel, Connect Four, Draw & Guess, Tug of War, Word Chain, Minesweeper Duel, Tic-Tac-Toe, Emoji Quiz, Memory Match, Word Scramble, Emoji Charades, Typing Race, Word Guess, Code Quiz, Crack the Code, Ludo, Name Place Animal Thing, Hand Cricket and Snakes & Ladders. Chat and listen to the same music while you play.`),
      h('p', { class: 'sub' }, 'No sign-up - just pick a game and share a room link.')),
    h('button', { class: 'btn block', onclick: () => screenCredits() }, icon('heart'), 'Credits')));
}

function screenCredits() {
  show('credits', h('div', { class: 'stack' }, backBar('Credits'),
    h('div', { class: 'card stack center creditcard' },
      h('div', { class: 'devic big' }, icon('code')),
      h('p', { class: 'sub' }, 'Developed with passion by'),
      h('h2', { class: 'devname' }, 'Burhan'),
      h('p', { class: 'quote' }, '“Great games bring people together, and great ideas turn moments into memories. Keep guessing, keep challenging, and never stop creating.”'),
      h('a', { class: 'btn primary', href: 'https://burhan.cypherai.tech/', target: '_blank', rel: 'noopener noreferrer' }, icon('external-link'), 'Visit portfolio'),
      h('p', { class: 'sub' }, 'burhan.cypherai.tech')),
    h('div', { class: 'card stack' },
      h('h2', {}, 'Built with'),
      h('p', { class: 'sub' }, 'Cloudflare Workers, Durable Objects and D1. Vanilla JavaScript, no frameworks.'),
      h('h2', {}, 'Music'),
      h('p', { class: 'sub' }, `Original instrumental loops generated for ${BRAND.name}.`),
      h('h2', {}, 'Art'),
      h('p', { class: 'sub' }, 'Avatars and icons are original SVG artwork made for this game.'))));
}

// ---------------------------------------------------------------- websocket
// Keep the phone screen on while you are in a room (waiting for your turn must not lock the phone).
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; /* not supported or refused: nothing to do */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.code) keepAwake(true); });
function enterRoom(code) {
  keepAwake(true);
  S.chat = []; S.unread = 0; S.st = null; S.lastTurn = null; S.lastMatch = null; S.screenGame = null; S.onDrawMsg = null; $('dock').dataset.built = '';
  S.acked.clear(); S.responding.clear();
  screenLoading('Entering the room…');
  connect(code);
}

async function resume() {
  screenLoading('Reconnecting to your room…');
  const info = await api(`/api/rooms/${S.code}`);
  if (info.ok && info.exists) connect(S.code);
  else leaveRoom('That room is no longer available.');
}

function connect(code) {
  closeSocket(true);
  S.code = code;
  ls.set('wd_room', code);
  S.intentional = false;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws/${code}`);
  S.ws = ws;
  ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token: S.token }));
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    onMessage(m);
  };
  ws.onclose = (ev) => {
    if (S.ws !== ws) return;
    S.ws = null;
    setConnected(false);
    if (S.intentional) return;
    if (ev.code === 4410 && S.st?.closed) { ls.del('wd_room'); S.code = null; $('banner').hidden = true; return; } // stay on the "room closed" / result screen
    if ([4403, 4404, 4410].includes(ev.code)) { leaveRoom(ev.code === 4410 ? 'This room has been closed.' : 'You are not a player in that room.'); return; }
    scheduleReconnect();
  };
}

function closeSocket(intentional) {
  clearTimeout(S.retryTimer);
  clearInterval(S.pingTimer);
  if (S.ws) { S.intentional = intentional; try { S.ws.close(); } catch { /* ignore */ } S.ws = null; }
}

function scheduleReconnect() {
  clearTimeout(S.retryTimer);
  const delay = Math.min(8000, 700 * 2 ** Math.min(S.retry++, 4));
  S.retryTimer = setTimeout(async () => {
    if (!S.code) return;
    const info = await api(`/api/rooms/${S.code}`);
    if (info.ok && info.exists === false) { leaveRoom('That room is no longer available.'); return; }
    connect(S.code);
  }, delay);
}

function setConnected(v) {
  S.connected = v;
  const b = $('banner');
  if (S.code && !v) { b.textContent = 'Connection lost. Reconnecting…'; b.hidden = false; }
  else b.hidden = true;
}

function send(msg) {
  if (S.ws && S.ws.readyState === 1) { S.ws.send(JSON.stringify(msg)); return true; }
  toast('Not connected yet. Reconnecting…', 'warn');
  return false;
}

function ping() { if (S.ws?.readyState === 1) S.ws.send(JSON.stringify({ t: 'ping', ts: Date.now() })); }

function leaveRoom(message) {
  keepAwake(false);
  closeSocket(true);
  S.code = null; S.st = null; S.chat = []; S.unread = 0; S.connected = false; S.retry = 0;
  ls.del('wd_room');
  music.stop();
  $('banner').hidden = true;
  closeAllOverlays();
  screenHome();
  if (message) toast(message, 'warn', 4200);
}

function closeAllOverlays() {
  $('hintDock').replaceChildren();
  $('dock').hidden = true;
  closePanel();
}

// ---------------------------------------------------------------- incoming messages
function onMessage(m) {
  switch (m.t) {
    case 'state':
      if (!S.connected) { setConnected(true); S.retry = 0; ping(); clearInterval(S.pingTimer); S.pingTimer = setInterval(ping, 20000); }
      onState(m.state);
      break;
    case 'event': onEvent(m); break;
    case 'mgv': if (S.st && m.mini) { S.st.mini = m.mini; S.update?.(S.st); } break; // light update (tug taps)
    case 'mgd': S.onDrawMsg?.(m); break; // live drawing data
    case 'chat': addChat(m.message); break;
    case 'pong': S.clockOffset = m.serverNow - (Date.now() + m.clientTs) / 2; break;
    case 'auth_failed': leaveRoom(m.message || 'Could not join the room.'); break;
    case 'error':
      S.pendingGuess = false;
      S.responding.clear();
      toast(m.message || 'Something went wrong.', 'err');
      if (S.st) renderHintDock(S.st, true);
      if (S.screen === 'game' && S.update) S.update(S.st);
      break;
    default: break;
  }
}

function onState(st) {
  S.st = st;
  setSfxEnabled(st.settings?.keyboardSounds !== false);
  for (const c of st.chat || []) if (!S.chat.some((x) => x.id === c.id)) S.chat.push(c);
  S.chat.sort((a, b) => a.at - b.at);
  S.pendingGuess = false;
  clearTimeout(S.pendingTimer);
  if (S.lastMatch !== st.matchId) { S.lastMatch = st.matchId; S.acked.clear(); S.responding.clear(); }
  const want = { lobby: 'lobby', words: 'words', playing: 'game', finished: 'result', closed: 'closed' }[st.phase];
  const wd = st.game === 'wordduel';
  if (S.screen !== want || S.screenGame !== st.game) {
    S.screenGame = st.game;
    ({ lobby: screenLobby, words: screenWords, game: wd ? screenGame : G.screens[st.game], result: wd ? screenResult : G.result, closed: screenClosed }[want])();
  }
  S.update?.(st);
  renderHintDock(st);
  renderDock(st);
  refreshPanel();
  music.sync(st.music, S.clockOffset, st.serverNow, st.settings?.musicEnabled !== false);
  const myTurn = st.turn === st.seat;
  if (st.phase === 'playing' && myTurn && S.lastTurn !== true && !S.mutedTurn) notifyTurn();
  S.lastTurn = st.phase === 'playing' ? myTurn : null;
}

// Make it obvious when the turn comes to you: chime, vibration, a "YOUR TURN" flash, and a blinking tab title when the tab is in the background.
const BASE_TITLE = document.title;
let titleTimer = 0;
function notifyTurn() {
  sfx.turn();
  try { navigator.vibrate?.([140, 70, 140]); } catch { /* not supported */ }
  let f = document.getElementById('turnFlash');
  if (!f) { f = h('div', { id: 'turnFlash', 'aria-hidden': 'true' }, h('span', {}, 'YOUR TURN')); document.body.append(f); }
  f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
  if (document.hidden) {
    clearInterval(titleTimer);
    let on = false;
    titleTimer = setInterval(() => { on = !on; document.title = on ? `▶ YOUR TURN! - ${BRAND.name}` : BASE_TITLE; }, 900);
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { clearInterval(titleTimer); document.title = BASE_TITLE; } });

function onEvent(m) {
  const st = S.st;
  switch (m.kind) {
    case 'match_started': sfx.start(); toast('Match started! Good luck!', 'good'); break;
    case 'guess': {
      const mine = st && m.seat === st.seat;
      (m.hit ? sfx.correct : sfx.wrong)();
      const who = st?.players[m.seat]?.nickname || 'Opponent';
      const aimsAtMe = !!st && st.players[(m.seat + 1) % st.players.length] === st.players[st.seat]; // this guess was against MY word
      const owner = st?.players[(m.seat + 1) % st.players.length]?.nickname || 'them';
      setMsg(mine
        ? (m.hit ? `Nice! ${m.letter} appears ${m.count}×` : `No ${m.letter} in ${owner}'s word`)
        : aimsAtMe ? (m.hit ? `${who} found a letter in your word` : `${who} missed with ${m.letter}`)
          : (m.hit ? `${who} found ${m.letter} in ${owner}'s word` : `${who} missed with ${m.letter} on ${owner}'s word`), m.hit ? 'good' : 'bad');
      if (!m.hit && mine) shake('#theirTiles');
      if (m.hit && aimsAtMe) shake('#myTiles', 'pop');
      break;
    }
    case 'hint_incoming': sfx.hint(); break;
    case 'hint_received': toast(`${st && st.targetSeat != null ? st.players[st.targetSeat].nickname : 'Your opponent'} received the request.`, 'good'); break;
    case 'hint_delivered':
      sfx.hint();
      toast(m.type === 'synonym' ? `${st && st.targetSeat != null ? st.players[st.targetSeat].nickname : 'Your opponent'}'s hint: ${String(m.hint).toUpperCase()}` : `Hint: the letter ${m.hint} appears ${m.count}×`, 'good', 5000);
      break;
    case 'hint_declined': toast(`${st && st.targetSeat != null ? st.players[st.targetSeat].nickname : 'Your opponent'} declined the hint request.`, 'warn'); break;
    case 'hint_expired': if (!m.incoming) toast('Your hint request expired. You can ask again.', 'warn'); break;
    case 'hint_cancelled': break;
    case 'finished': (st && m.winner === st.seat ? sfx.win : sfx.lose)(); break;
    case 'rematch': toast(m.game && m.game !== 'wordduel' ? 'Rematch! Good luck!' : 'Rematch! Choose new secret words.', 'good'); break;
    case 'mg': G.onEvent(m.ev, st); break;
    case 'room_closed': toast('This room was closed.', 'warn', 4000); break;
    default: break;
  }
}

function setMsg(text, kind) { const el = $('gameMsg'); if (el) { el.textContent = text; el.className = `msgline ${kind || ''}`; } }
function shake(sel, cls = 'shake') { const el = document.querySelector(sel); if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

// ---------------------------------------------------------------- lobby
function playerCard(p, label) {
  if (!p) return h('div', { class: 'pcard empty' }, h('div', { class: 'av' }, avatar('?', 64)), h('div', { class: 'nm' }, 'Waiting…'), h('div', { class: 'chip pulse' }, label));
  return h('div', { class: `pcard ${p.ready ? 'ready' : ''}` },
    h('div', { class: 'av' }, avatar(p.avatar, 64)),
    h('div', { class: 'nm' }, p.nickname),
    h('div', { class: 'row', style: 'justify-content:center;margin-top:6px;flex-wrap:wrap' },
      h('span', { class: `chip ${p.connected ? 'on' : 'off'}` }, h('i', { class: 'dot' }), p.connected ? 'Online' : 'Offline'),
      h('span', { class: `chip ${p.ready ? 'on' : ''}` }, p.ready ? 'Ready' : 'Not ready')));
}

function screenLobby() {
  const codeEl = h('div', { class: 'big' });
  const invite = h('input', { type: 'text', readonly: true, 'aria-label': 'Invite link', onfocus: (e) => e.target.select() });
  const playersEl = h('div', { class: 'players' });
  const status = h('div', { class: 'center sub' });
  const readyBtn = h('button', { class: 'btn primary block', onclick: () => {
    const me = S.st.players[S.st.seat];
    send({ t: 'ready', ready: !me.ready });
  } });
  const copy = h('button', { class: 'btn icon', 'aria-label': 'Copy invite link', onclick: async () => {
    try {
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) await navigator.share({ title: BRAND.name, text: `Join my ${GAME_META[S.st?.game || 'wordduel'].name} room on ${BRAND.name}!`, url: invite.value });
      else { await navigator.clipboard.writeText(invite.value); toast('Invite link copied!', 'good'); }
    } catch { invite.select(); toast('Press copy to share the link.', 'warn'); }
  } }, icon('copy'));
  const wa = h('a', { class: 'btn wa', target: '_blank', rel: 'noopener noreferrer' }, icon('send'), 'Invite on WhatsApp'); // most friends are on WhatsApp
  const el = h('div', { class: 'stack' },
    h('div', { class: 'topbar' },
      h('button', { class: 'btn ghost icon', 'aria-label': 'Leave room', onclick: () => leaveRoom() }, icon('home')),
      h('h2', {}, `Lobby · ${GAME_META[S.st?.game || 'wordduel'].name}`)),
    h('div', { class: 'card roomcode' }, h('div', { class: 'sub' }, 'Room code'), codeEl,
      h('div', { class: 'invite', style: 'margin-top:10px' }, invite, copy), wa),
    playersEl, status, readyBtn, rulesCard(S.st?.game || 'wordduel'));
  show('lobby', el, (st) => {
    codeEl.textContent = st.code;
    invite.value = `${location.origin}/?room=${st.code}`;
    wa.href = `https://wa.me/?text=${encodeURIComponent(`Join my ${GAME_META[st.game || 'wordduel'].name} game on ${BRAND.name}! ${invite.value}`)}`;
    playersEl.className = `players n${st.maxPlayers}`;
    playersEl.replaceChildren(...Array.from({ length: st.maxPlayers }, (_, i) => playerCard(st.players[i], i === 0 ? 'Player 1' : `Waiting for player ${i + 1}`)));
    const me = st.players[st.seat];
    const full = st.players.length === st.maxPlayers;
    readyBtn.disabled = !full;
    readyBtn.replaceChildren(icon('check'), me.ready ? 'Not ready' : 'I’m ready!');
    const n = st.players.filter((p) => p.ready).length;
    const missing = st.maxPlayers - st.players.length;
    status.textContent = full
      ? `The match starts when ${st.maxPlayers === 2 ? 'both players are' : `all ${st.maxPlayers} players are`} ready (${n}/${st.maxPlayers}).`
      : `Waiting for ${missing} more player${missing > 1 ? 's' : ''}. Send the invite link or room code to your ${missing > 1 ? 'friends' : 'friend'}…`;
    status.className = `center sub ${full ? '' : 'pulse'}`;
  });
}

// ---------------------------------------------------------------- word entry
function screenWords() {
  let editing = false;
  let lastSent = null;
  const input = h('input', { type: 'text', id: 'secret', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'Your secret word', style: 'text-transform:uppercase;letter-spacing:4px;text-align:center;font-weight:900;font-size:22px', oninput: () => {
    input.value = input.value.replace(/[^a-zA-Z]/g, '').toUpperCase();
    validate();
  } });
  const err = h('div', { class: 'error', role: 'alert' });
  const btn = h('button', { class: 'btn primary block' }, icon('check'), 'Lock in word');
  const info = h('div', { class: 'sub center' });
  const oppStatus = h('div', { class: 'stack', style: 'font-weight:800;gap:6px' });
  const guessedBy = h('div', { class: 'sub' });
  const set = h('div', { class: 'card center', hidden: true });
  const form = h('div', { class: 'card stack' },
    h('h2', {}, 'Choose your secret word'),
    guessedBy, h('div', { class: 'sub' }, 'Letters A-Z only. Pick something that can be cracked. They will see how many letters it has, never the word itself.'),
    input, info, err, btn);
  function validate() {
    const c = S.st.settings;
    const n = input.value.length;
    info.textContent = `${n} letters (${c.minWordLength}-${c.maxWordLength} allowed)`;
    btn.disabled = n < c.minWordLength || n > c.maxWordLength || new Set(input.value).size < 2;
  }
  btn.onclick = () => {
    err.textContent = '';
    lastSent = input.value;
    if (send({ t: 'word', word: input.value })) btn.disabled = true; else lastSent = null;
  };
  const el = h('div', { class: 'stack' },
    h('div', { class: 'topbar' }, h('button', { class: 'btn ghost icon', 'aria-label': 'Leave room', onclick: () => leaveRoom() }, icon('home')), h('h2', {}, 'Secret words')),
    form, set, oppStatus);
  show('words', el, (st) => {
    const mine = st.myWord;
    const attacker = st.players[st.attackerSeat], target = st.players[st.targetSeat];
    guessedBy.textContent = st.players.length === 2 ? `${attacker.nickname} will try to guess your word, and you will guess theirs.` : `${attacker.nickname} will try to guess your word. You will guess ${target.nickname}'s word.`;
    input.maxLength = st.settings.maxWordLength;
    if (editing && mine && mine === lastSent) editing = false; // server accepted the new word
    const showSet = !!mine && !editing;
    set.hidden = !showSet;
    form.hidden = showSet;
    if (showSet) {
      set.replaceChildren(
        h('div', { class: 'sub' }, 'Your secret word is locked in'),
        h('div', { style: 'font-size:30px;font-weight:900;letter-spacing:6px;margin:8px 0' }, mine),
        h('div', { class: 'sub', style: 'margin-bottom:10px' }, st.players.length === 2 ? 'You can still change it until your opponent locks in theirs.' : 'You can still change it until everybody has locked in.'),
        h('button', { class: 'btn small', onclick: () => { editing = true; lastSent = null; input.value = mine; set.hidden = true; form.hidden = false; validate(); input.focus(); } }, 'Change word'));
    } else if (!editing || document.activeElement !== input) validate();
    oppStatus.replaceChildren(...st.players.filter((_, i) => i !== st.seat).map((p) =>
      h('div', { class: `center ${p.wordSubmitted ? 'ok' : 'sub pulse'}` }, p.wordSubmitted ? `${p.nickname} has chosen a word.` : `${p.nickname} is choosing\u2026`)));
  });
}

// ---------------------------------------------------------------- game
const QWERTY = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
const ALPHA = ['ABCDEFGHI', 'JKLMNOPQR', 'STUVWXYZ'];

function paintTiles(container, letters, opts = {}) {
  const n = letters.length;
  if (container.children.length !== n) {
    container.replaceChildren(...Array.from({ length: n }, () => h('div', { class: `tile${opts.mine ? ' mine' : ''}` })));
    container.style.setProperty('--per', String(Math.min(n, 10)));
  }
  letters.forEach((l, i) => {
    const t = container.children[i];
    const was = t.classList.contains('open');
    if (l) {
      t.textContent = l;
      t.classList.add('open');
      if (!was && opts.animate !== false) { t.classList.remove('flip'); void t.offsetWidth; t.classList.add('flip'); }
    } else { t.textContent = opts.mine ? '' : ''; t.classList.remove('open', 'flip'); }
  });
}

function screenGame() {
  let layout = null;
  const keys = new Map();
  const kb = h('div', { class: 'kb', role: 'group', 'aria-label': 'Letter keyboard' });
  const buildKb = (lay) => {
    layout = lay; keys.clear();
    kb.replaceChildren(...(lay === 'alphabetical' ? ALPHA : QWERTY).map((row) =>
      h('div', { class: 'kr' }, ...[...row].map((ch) => {
        const k = h('button', { class: 'key', type: 'button', 'data-k': ch, 'aria-label': `Guess ${ch}`, onclick: () => guessLetter(ch) }, ch);
        keys.set(ch, k);
        return k;
      }))));
  };
  const hudMe = h('div', { class: 'hp me' }), hudOpp = h('div', { class: 'hp opp' });
  const ringEl = h('div', { class: 'ring', hidden: true, 'aria-label': 'Who is guessing whose word' });
  const turnbar = h('div', { class: 'turnbar' });
  const theirTiles = h('div', { class: 'tiles', id: 'theirTiles' });
  const myTiles = h('div', { class: 'tiles small', id: 'myTiles' });
  const theirLbl = h('div', { class: 'lbl' });
  const hints = h('div', { class: 'hints' });
  const msg = h('div', { class: 'msgline', id: 'gameMsg', 'aria-live': 'polite' });
  const synBtn = h('button', { class: 'btn', onclick: () => send({ t: 'hint_request', type: 'synonym' }) });
  const letBtn = h('button', { class: 'btn', onclick: () => send({ t: 'hint_request', type: 'letter' }) });
  const miniLbl = h('div', { class: 'lbl' }, 'Your word (your opponent is guessing it)');
  const mini = h('div', { class: 'mini' }, miniLbl, myTiles);
  const legendTxt = h('span', {}, h('i', { style: 'background:var(--pink)' }), 'opponent tried this letter on your word');
  const el = h('div', { class: 'stack game' },
    h('div', { class: 'hud' }, hudMe, h('div', { class: 'vs' }, 'VS'), hudOpp),
    ringEl, turnbar,
    h('div', { class: 'card board' }, theirLbl, theirTiles, hints, mini),
    msg, kb,
    h('div', { class: 'legend' }, legendTxt),
    h('div', { class: 'tools' }, synBtn, letBtn));

  const hud = (el, p, stats, mine) => {
    el.className = `hp ${mine ? 'me' : 'opp'}`;
    el.replaceChildren(
      h('div', { class: 'who' }, avatar(p.avatar, 26), h('span', { class: 'n' }, mine ? `${p.nickname} (you)` : p.nickname)),
      h('div', { class: 'nums' }, h('span', {}, 'Attempts ', h('b', {}, String(stats.attempts))), h('span', { class: 'g' }, icon('check'), h('b', {}, String(stats.correct))), h('span', { class: 'r' }, icon('x'), h('b', {}, String(stats.wrong)))));
  };

  show('game', el, (st) => {
    if (layout !== st.settings.keyboardLayout) buildKb(st.settings.keyboardLayout);
    const me = st.seat, opp = st.targetSeat, att = st.attackerSeat;
    const n = st.players.length;
    const myTurn = st.turn === me;
    hud(hudMe, st.players[me], st.stats[me], true);
    hud(hudOpp, st.players[opp], st.stats[opp], false);
    hudMe.classList.toggle('turn', myTurn);
    hudOpp.classList.toggle('turn', st.turn === opp);
    // with 3 or 4 players the words form a circle: show who is guessing whose word and how far each one is
    ringEl.hidden = n <= 2 || !st.ring;
    if (!ringEl.hidden) {
      ringEl.replaceChildren(...st.ring.map((r) => {
        const aim = st.ring[r.target];
        return h('div', { class: `ringitem${r.seat === st.turn ? ' turn' : ''}${r.seat === me ? ' me' : ''}` },
          avatar(st.players[r.seat].avatar, 22),
          h('span', { class: 'rn' }, r.seat === me ? 'You' : st.players[r.seat].nickname),
          h('span', { class: 'ra' }, '→'),
          h('span', { class: 'rn' }, r.target === me ? 'You' : st.players[r.target].nickname),
          h('span', { class: 'rp' }, aim.length ? `${aim.shown}/${aim.length}` : '…'));
      }));
    }
    turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
    turnbar.textContent = myTurn ? 'Your turn - pick a letter!' : `Waiting for ${st.players[st.turn].nickname}…`;
    theirLbl.textContent = `${st.players[opp].nickname}'s word (${st.target.length} letters)`;
    miniLbl.textContent = `Your word (${st.players[att].nickname} is guessing it)`;
    legendTxt.replaceChildren(h('i', { style: 'background:var(--pink)' }), `${st.players[att].nickname} tried this letter on your word`);
    paintTiles(theirTiles, st.target.pattern);
    paintTiles(myTiles, st.mine.pattern.map((l, i) => (l ? st.myWord[i] : null)), { mine: true });
    // show my own letters faintly so I can see what I'm defending
    [...myTiles.children].forEach((t, i) => { if (!t.classList.contains('open')) t.textContent = st.myWord[i]; });
    // keyboard
    const mineState = new Map(st.target.guessed.map((g) => [g.letter, g.state]));
    const oppTried = new Set(st.mine.guessed.filter((g) => g.state !== 'hint').map((g) => g.letter));
    kb.classList.toggle('idle', !myTurn);
    for (const [ch, k] of keys) {
      const state = mineState.get(ch);
      k.className = `key${state ? ` used ${state}` : ''}`;
      k.disabled = !!state || !myTurn || S.pendingGuess;
      k.querySelector('.opp')?.remove();
      if (oppTried.has(ch)) k.append(h('i', { class: 'opp' }));
    }
    // hints received
    hints.replaceChildren(...st.hintHistory.filter((x) => x.requester === me && x.type === 'synonym' && x.status === 'completed')
      .map((x) => h('div', { class: 'hintline' }, `${st.players[opp].nickname}’s hint: `, h('b', {}, /\s/.test(String(x.payload)) ? String(x.payload) : String(x.payload).toUpperCase()))));
    // hint buttons
    const left = st.hintsLeft[me];
    const pend = (type) => st.outgoing.some((o) => o.type === type);
    synBtn.replaceChildren(icon('lightbulb'), `Synonym hint `, h('small', {}, `(${left.synonym} left)`));
    synBtn.disabled = left.synonym < 1 || pend('synonym');
    letBtn.replaceChildren(icon('type'), `Letter hint `, h('small', {}, `(${left.letter} left)`));
    letBtn.disabled = !st.settings.letterHintEnabled || left.letter < 1 || pend('letter');
    letBtn.hidden = !st.settings.letterHintEnabled;
    if (!st.settings.letterHintEnabled) synBtn.parentElement.style.gridTemplateColumns = '1fr';
  });
}

function guessLetter(l) {
  const st = S.st;
  if (!st || st.phase !== 'playing' || st.turn !== st.seat || S.pendingGuess) return;
  if (st.target.guessed.some((g) => g.letter === l)) return;
  S.pendingGuess = true;
  clearTimeout(S.pendingTimer);
  S.pendingTimer = setTimeout(() => { S.pendingGuess = false; if (S.screen === 'game') S.update(S.st); }, 4000);
  if (!send({ t: 'guess', letter: l })) { S.pendingGuess = false; return; }
  if (S.screen === 'game') S.update(st); // disable keys immediately: prevents double submission
}

document.addEventListener('keydown', (e) => {
  if (S.screen !== 'game' || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if (/^[a-zA-Z]$/.test(e.key)) { e.preventDefault(); guessLetter(e.key.toUpperCase()); }
});

// ---------------------------------------------------------------- hint popups (non-blocking)
const timers = new Set();
function timerEl(expiresAt) {
  const t = h('span', { class: 'timer' });
  t.dataset.exp = String(expiresAt);
  timers.add(t);
  return t;
}
setInterval(() => {
  for (const t of timers) {
    if (!t.isConnected) { timers.delete(t); continue; }
    const left = Math.max(0, Math.ceil((Number(t.dataset.exp) - (Date.now() + S.clockOffset)) / 1000));
    t.textContent = fmtTime(left);
    t.classList.toggle('low', left <= 10);
  }
}, 250);

function renderHintDock(st, force) {
  const dock = $('hintDock');
  if (st.phase !== 'playing') { dock.replaceChildren(); return; }
  const want = new Map();
  if (st.incoming) want.set(`in:${st.incoming.id}`, () => incomingPopup(st.incoming));
  for (const o of st.outgoing) want.set(`out:${o.id}`, () => outgoingCard(o, st));
  for (const child of [...dock.children]) if (!want.has(child.dataset.key)) child.remove();
  for (const [key, build] of want) {
    let node = [...dock.children].find((c) => c.dataset.key === key);
    if (!node) { node = build(); node.dataset.key = key; dock.append(node); }
    else if (key.startsWith('out:')) { const fresh = build(); fresh.dataset.key = key; node.replaceWith(fresh); }
    else if (key.startsWith('in:') && (force || node.dataset.sig !== incomingSig(st.incoming))) {
      const fresh = build(); fresh.dataset.key = key; node.replaceWith(fresh);
    }
  }
  // tell the server the popup was displayed (requester sees "received")
  if (st.incoming && !S.acked.has(st.incoming.id)) { S.acked.add(st.incoming.id); send({ t: 'hint_ack', requestId: st.incoming.id }); }
}

const incomingSig = (inc) => `${inc.status}|${(inc.availableLetters || []).join('')}`;
let letterChoice = null, synonymDraft = '';

function incomingPopup(inc) {
  const busy = S.responding.has(inc.id);
  const isLetter = inc.type === 'letter';
  const status = h('span', { class: 'chip' }, inc.status === 'accepted' ? 'Delivered' : 'Pending');
  const count = h('span', { class: 'sub count' }, `${synonymDraft.length}/120`);
  const synInput = h('textarea', { rows: 2, maxlength: 120, class: 'hintbox', placeholder: 'Write a synonym, a clue or a short sentence…', 'aria-label': 'Hint', disabled: busy, oninput: () => { synonymDraft = synInput.value; count.textContent = `${synInput.value.length}/120`; sendBtn.disabled = busy || synInput.value.trim().length < 2; } }, synonymDraft);
  const sendBtn = h('button', { class: 'btn good grow', disabled: true, onclick: () => {
    S.responding.add(inc.id); sendBtn.disabled = true; decl.disabled = true;
    if (isLetter) send({ t: 'hint_respond', requestId: inc.id, action: 'submit', letter: letterChoice });
    else { send({ t: 'hint_respond', requestId: inc.id, action: 'submit', synonym: synInput.value }); synonymDraft = ''; }
    letterChoice = null;
  } }, icon('send'), isLetter ? 'Send Selected Letter' : 'Send Hint');
  const decl = h('button', { class: 'btn', disabled: busy, onclick: () => { S.responding.add(inc.id); decl.disabled = true; sendBtn.disabled = true; send({ t: 'hint_respond', requestId: inc.id, action: 'decline' }); } }, 'Decline');
  let opts = null;
  if (isLetter) {
    const letters = inc.availableLetters || [];
    if (!letters.includes(letterChoice)) letterChoice = null;
    opts = h('div', { class: 'opts', role: 'group', 'aria-label': 'Available letters' }, ...letters.map((l) => h('button', { type: 'button', 'aria-pressed': String(l === letterChoice), disabled: busy, onclick: (e) => {
      letterChoice = l;
      opts.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === l)));
      sendBtn.disabled = false;
    } }, l)));
    sendBtn.disabled = busy || !letterChoice;
  } else sendBtn.disabled = busy || synInput.value.trim().length < 2;
  const node = h('div', { class: 'popup', role: 'dialog', 'aria-label': 'Hint request' },
    h('h3', {}, isLetter ? `${inc.requesterNickname} needs a letter hint!` : `${inc.requesterNickname} needs a synonym hint!`),
    h('div', { class: 'meta' },
      h('span', {}, h('b', {}, inc.requesterNickname), ` · ${isLetter ? 'Letter hint' : 'Synonym hint'}`),
      status, h('span', {}, 'Time left ', timerEl(inc.expiresAt))),
    isLetter ? h('div', { class: 'sub', style: 'margin-bottom:8px' }, 'Pick one letter from your word to reveal (every copy of it will show):') : h('div', { class: 'sub', style: 'margin-bottom:8px' }, 'Type a synonym, a clue or a short sentence (up to 120 characters). Don’t give away the word itself!'),
    isLetter ? opts : h('div', { class: 'hintwrap' }, synInput, count),
    h('div', { class: 'row', style: 'margin-top:10px' }, sendBtn, decl));
  node.dataset.sig = incomingSig(inc);
  return node;
}

function outgoingCard(o, st) {
  const owner = st && st.targetSeat != null ? st.players[st.targetSeat].nickname : 'your opponent';
  return h('div', { class: 'popup waiting' }, h('div', { class: 'row' },
    h('div', { class: 'grow' }, h('b', {}, o.type === 'synonym' ? 'Synonym hint requested' : 'Letter hint requested'),
      h('div', { class: 'sub' }, o.status === 'accepted' ? `${owner} has it… waiting for their answer` : `Waiting for ${owner}…`, ' ', timerEl(o.expiresAt))),
    h('button', { class: 'btn small', onclick: () => send({ t: 'hint_cancel', requestId: o.id }) }, 'Cancel')));
}

// ---------------------------------------------------------------- results + feedback
function screenResult() {
  const el = h('div', { class: 'stack' });
  show('result', el, (st) => {
    const me = st.seat, r = st.result, n = st.players.length;
    const win = r.winner === me;
    const confetti = win ? h('div', { class: 'confetti' }, ...Array.from({ length: 36 }, (_, i) => h('i', { style: `left:${(i * 29) % 100}%;background:${['#8b6cff', '#22d3ee', '#ff4d8d', '#fbbf24', '#34d399'][i % 5]};animation-duration:${2 + (i % 5) * 0.5}s;animation-delay:${(i % 7) * 0.12}s` }))) : null;
    const wordTiles = (idx) => {
      const c = h('div', { class: 'tiles small' });
      const w = r.words?.[idx] || '';
      c.style.setProperty('--per', String(Math.min(w.length, 10)));
      for (const ch of w) c.append(h('div', { class: `tile final${r.winner !== idx ? ' win' : ''}` }, ch));
      return c;
    };
    const me_ = st.players[me];
    const others = st.players.filter((_, i) => i !== me);
    const wantAgain = others.filter((p) => p.playAgain);
    const waitingFor = st.players.filter((p) => !p.playAgain);
    const againBtn = h('button', { class: 'btn primary grow', disabled: me_.playAgain || others.some((p) => !p.connected), onclick: () => send({ t: 'play_again' }) }, icon('zap'),
      me_.playAgain ? `Waiting for ${waitingFor.map((p) => p.nickname).join(', ')}…` : 'Play again');
    const head = h('div', { class: `card winner ${win ? 'win' : 'lose'}` }, confetti,
      h('div', { class: 'trophy' }, icon(win ? 'trophy' : 'flag')),
      h('h1', {}, win ? 'You won!' : `${st.players[r.winner].nickname} wins!`),
      h('div', { class: 'sub' }, `${r.durationSeconds != null ? `Match time ${fmtTime(r.durationSeconds)} · ` : ''}${r.players[r.winner].attempts} winning attempts`));
    let body;
    if (n === 2) {
      const opp = 1 - me, opp_ = st.players[opp];
      const maxAtt = Math.max(1, r.players[0].attempts, r.players[1].attempts);
      const stat = (label, key) => [h('div', { class: 'val' }, String(r.players[me][key])), h('div', { class: 'lab' }, label), h('div', { class: 'val' }, String(r.players[opp][key]))];
      body = [
        h('div', { class: 'card stack' },
          h('div', { class: 'cmp' },
            h('div', { class: 'head' }, avatar(me_.avatar, 40), h('span', {}, 'You')), h('div', {}), h('div', { class: 'head' }, avatar(opp_.avatar, 40), h('span', {}, opp_.nickname)),
            ...stat('Attempts', 'attempts'), ...stat('Correct', 'correct'), ...stat('Wrong', 'wrong'),
            ...stat('Synonym hints', 'synonymHints'), ...stat('Letter hints', 'letterHints'),
            h('div', { class: 'bar r' }, h('i', { style: `width:${(r.players[me].attempts / maxAtt) * 100}%` })), h('div', { class: 'lab' }, 'attempts'), h('div', { class: 'bar' }, h('i', { style: `width:${(r.players[opp].attempts / maxAtt) * 100}%` })))),
        h('div', { class: 'card stack' }, h('h2', {}, 'The secret words'),
          h('div', { class: 'sub center' }, `${me_.nickname} (you)`), wordTiles(me),
          h('div', { class: 'sub center' }, opp_.nickname), wordTiles(opp)),
      ];
    } else { // 3 or 4 players: a card per player with their secret word and numbers, the winner first
      const order = st.players.map((_, i) => i).sort((a, b) => (b === r.winner) - (a === r.winner) || a - b);
      body = [h('div', { class: 'card stack' }, h('h2', {}, 'Players and secret words'),
        ...order.map((i) => h('div', { class: `rescard${i === r.winner ? ' champ' : ''}` },
          h('div', { class: 'head' }, avatar(st.players[i].avatar, 36), h('b', {}, i === me ? `${st.players[i].nickname} (you)` : st.players[i].nickname), i === r.winner ? h('span', { class: 'chip on' }, 'Winner') : ''),
          wordTiles(i),
          h('div', { class: 'sub' }, `Attempts ${r.players[i].attempts} · Correct ${r.players[i].correct} · Wrong ${r.players[i].wrong} · Hints ${r.players[i].synonymHints + r.players[i].letterHints}`))))];
    }
    el.replaceChildren(...[head, ...body,
      wantAgain.length && !me_.playAgain ? h('div', { class: 'note center' }, `${wantAgain.map((p) => p.nickname).join(', ')} ${wantAgain.length === 1 ? 'wants' : 'want'} a rematch!`) : null,
      h('div', { class: 'row' }, againBtn, h('button', { class: 'btn grow', onclick: () => leaveRoom() }, icon('home'), 'Return home')),
      feedbackCard(me_.nickname)].filter(Boolean));
  });
}

let feedbackDraft = { type: 'general', message: '' };
function feedbackCard(nickname) {
  const types = [['improvement', 'Improvement suggestion'], ['bug', 'Bug report'], ['feature', 'New feature request'], ['general', 'General feedback']];
  const sel = h('select', { id: 'fbType', 'aria-label': 'Feedback type', onchange: () => { feedbackDraft.type = sel.value; } }, ...types.map(([v, l]) => h('option', { value: v, selected: v === feedbackDraft.type }, l)));
  const msg = h('textarea', { maxlength: 2000, placeholder: 'Tell us what you think…', oninput: () => { feedbackDraft.message = msg.value; } }, feedbackDraft.message);
  msg.value = feedbackDraft.message;
  const nick = h('input', { type: 'text', maxlength: 32, placeholder: 'Nickname (optional)', value: nickname || '' });
  const out = h('div', { role: 'status' });
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, icon('send'), 'Send feedback');
  return h('form', { class: 'card stack', onsubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true; out.textContent = '';
    const r = await api('/api/feedback', { type: sel.value, message: msg.value, nickname: nick.value });
    if (r.ok) { feedbackDraft = { type: 'general', message: '' }; out.className = 'ok'; out.textContent = 'Thank you! Your feedback was sent.'; msg.value = ''; }
    else { out.className = 'error'; out.textContent = r.message || 'Could not send. Try again.'; }
    btn.disabled = false;
  } },
    h('h2', {}, `Thanks for playing ${BRAND.name}!`),
    h('div', { class: 'sub' }, 'Would you like to suggest any improvement or a new feature?'),
    sel, msg, nick, out, btn);
}

function screenClosed() {
  show('closed', h('div', { class: 'stack center', style: 'margin:auto' },
    h('div', { class: 'bigic' }, icon('shield')),
    h('h2', {}, 'This room was closed'),
    h('p', { class: 'sub' }, S.st?.closedReason || 'The room is no longer available.'),
    h('button', { class: 'btn primary', onclick: () => leaveRoom() }, icon('home'), 'Back to home')));
}

// ---------------------------------------------------------------- dock + side panel (chat, music, hint history)
// The chat box lives right in the bottom bar: type and press Enter, no menu to open. New messages pop up above it for a few seconds.
const BUBBLE_MS = 9000;
let bubbleTimer = 0;
function renderDock(st) {
  const dock = $('dock');
  dock.hidden = false;
  const chatOn = st.settings.chatEnabled, musicOn = st.settings.musicEnabled;
  const key = `${chatOn}`;
  if (dock.dataset.built !== key) { // build the skeleton once, so typing is never interrupted by a re-render
    dock.dataset.built = key;
    let row;
    if (chatOn) {
      const input = h('input', { type: 'text', maxlength: 300, placeholder: 'Say something…', autocomplete: 'off', enterkeyhint: 'send', 'aria-label': 'Chat message' });
      row = h('form', { class: 'dockrow', onsubmit: (e) => { e.preventDefault(); const t = input.value.trim(); if (!t) return; if (send({ t: 'chat', text: t })) input.value = ''; } },
        input, h('button', { class: 'btn primary icon', type: 'submit', 'aria-label': 'Send message' }, icon('send')), h('span', { class: 'dockbtns' }));
    } else row = h('div', { class: 'dockrow' }, h('span', { class: 'dockbtns' }));
    dock.replaceChildren(h('div', { class: 'bubbles', 'aria-live': 'polite' }), row);
  }
  dock.querySelector('.dockbtns').replaceChildren(...[
    chatOn ? h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Chat history', title: 'Chat history', onclick: () => openPanel('chat') }, icon('message-circle')) : null,
    musicOn ? h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Music', title: 'Music', onclick: () => openPanel('music') }, icon('music')) : null,
    st.hintHistory.length ? h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Hints', title: 'Hints', onclick: () => openPanel('hints') }, icon('lightbulb')) : null].filter(Boolean));
  renderBubbles();
}

function renderBubbles() {
  const box = $('dock').querySelector('.bubbles');
  if (!box || !S.st) return;
  const now = Date.now();
  const fresh = S.chat.filter((m) => m.seenAt && now - m.seenAt < BUBBLE_MS).slice(-3);
  box.replaceChildren(...fresh.map((m) => {
    const mine = m.seat === S.st.seat;
    return h('div', { class: `bubble${mine ? ' me' : ''}` }, h('b', {}, mine ? 'You' : m.nickname), ' ', m.text);
  }));
  clearTimeout(bubbleTimer);
  if (fresh.length) bubbleTimer = setTimeout(renderBubbles, BUBBLE_MS - (now - fresh[0].seenAt) + 50);
}

function addChat(msg) {
  if (!S.chat.some((x) => x.id === msg.id)) S.chat.push({ ...msg, seenAt: Date.now() });
  const mine = S.st && msg.seat === S.st.seat;
  if (S.panel === 'chat') refreshPanel(true);
  if (!mine) sfx.chat();
  renderBubbles();
}

function openPanel(tab) {
  S.panel = tab;
  const wrap = $('panelWrap');
  wrap.hidden = false;
  wrap.onclick = (e) => { if (e.target === wrap) closePanel(); };
  refreshPanel(false, true);
}
function closePanel() { S.panel = null; music.place(null); const w = $('panelWrap'); w.hidden = true; w.replaceChildren(); }

function refreshPanel(scrollChat, rebuild) {
  if (!S.panel || !S.st) return;
  const st = S.st;
  const wrap = $('panelWrap');
  let panel = wrap.querySelector('#panel');
  if (!panel || rebuild) {
    panel = h('div', { id: 'panel', role: 'dialog', 'aria-label': 'Side panel' });
    wrap.replaceChildren(panel);
  }
  const tabBtn = (id, label, ic) => h('button', { role: 'tab', 'aria-selected': String(S.panel === id), onclick: () => openPanel(id) }, icon(ic), label);
  const tabs = h('div', { class: 'tabs', role: 'tablist' },
    st.settings.chatEnabled ? tabBtn('chat', 'Chat', 'message-circle') : null,
    st.settings.musicEnabled ? tabBtn('music', 'Music', 'music') : null,
    tabBtn('hints', 'Hints', 'lightbulb'),
    h('button', { class: 'x', 'aria-label': 'Close', onclick: closePanel }, icon('x')));
  let body;
  if (S.panel === 'chat') body = chatBody(st, scrollChat);
  else if (S.panel === 'music') body = musicBody(st);
  else body = hintsBody(st);
  // keep chat input focus/typing when only new messages arrive
  if (S.panel === 'chat' && !rebuild && panel.querySelector('.chatlog')) {
    const log = panel.querySelector('.chatlog');
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    log.replaceChildren(...S.chat.map((m) => chatMsg(m, st)));
    if (near || scrollChat) log.scrollTop = log.scrollHeight;
    return;
  }
  panel.replaceChildren(tabs, ...(Array.isArray(body) ? body : [body]));
  const log = panel.querySelector('.chatlog');
  if (log) log.scrollTop = log.scrollHeight;
}

function chatMsg(m, st) {
  const mine = m.seat === st.seat;
  return h('div', { class: `msg${mine ? ' me' : ''}` },
    h('div', { class: 'by' }, h('span', {}, mine ? 'You' : m.nickname), h('span', {}, new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))),
    h('div', {}, m.text));
}

function chatBody(st) {
  const input = h('input', { type: 'text', maxlength: 300, placeholder: 'Message…', autocomplete: 'off', 'aria-label': 'Chat history message' });
  const log = h('div', { class: 'chatlog', 'aria-live': 'polite' }, ...(S.chat.length ? S.chat.map((m) => chatMsg(m, st)) : [h('div', { class: 'sub center', style: 'margin:auto' }, 'Say hi!')]));
  const form = h('form', { class: 'chatform', onsubmit: (e) => { e.preventDefault(); const t = input.value.trim(); if (!t) return; if (send({ t: 'chat', text: t })) input.value = ''; } },
    input, h('button', { class: 'btn primary icon', type: 'submit', 'aria-label': 'Send message' }, icon('send')));
  setTimeout(() => input.focus(), 50);
  return [h('div', { class: 'pbody', style: 'padding-bottom:0' }, log), form];
}

function hintsBody(st) {
  const rows = st.hintHistory.map((x) => {
    const mineReq = x.requester === st.seat;
    const who = mineReq ? 'You asked' : `${st.players[x.requester].nickname} asked`;
    const what = x.type === 'synonym' ? 'synonym' : 'letter';
    return h('div', { class: 'h' }, h('span', {}, `${who} for a ${what} hint`, x.payload ? h('b', {}, ` → ${String(x.payload).toUpperCase()}`) : null), h('span', { class: `st-${x.status}` }, x.status));
  });
  const left = st.hintsLeft[st.seat];
  return h('div', { class: 'pbody' },
    h('div', { class: 'note' }, `You have ${left.synonym} synonym hint(s) and ${left.letter} letter hint left. The owner of the word chooses every hint by hand.`),
    h('div', { class: 'hist' }, ...(rows.length ? rows : [h('div', { class: 'sub center' }, 'No hint requests yet.')])));
}

// After the listener lets go of the slider, keep showing their chosen spot until the server's new position has arrived.
const heldSeek = () => (S.seekHold && Date.now() < S.seekHold.until ? S.seekHold.value : null);
const fmtClock = (sec) => { const s = Math.max(0, Math.floor(Number(sec) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// Keeps the song-position slider moving (without re-rendering the panel). Not while the user is dragging it.
setInterval(() => {
  const el = document.querySelector('[data-seek]');
  if (!el || S.seeking) return;
  const dur = music.duration();
  el.max = String(Math.max(0, Math.floor(dur)));
  el.disabled = dur <= 0;
  const shown = heldSeek() ?? music.position();
  el.value = String(Math.min(Math.floor(shown), Math.floor(dur)));
  const p = document.querySelector('[data-pos]'); if (p) p.textContent = fmtClock(shown);
  const d = document.querySelector('[data-dur]'); if (d) d.textContent = fmtClock(dur);
}, 400);

function musicBody(st) {
  const m = st.music;
  const cur = m.track;
  const cats = new Map();
  for (const t of S.tracks) { if (!cats.has(t.category)) cats.set(t.category, []); cats.get(t.category).push(t); }
  const vol = h('input', { type: 'range', min: 0, max: 100, value: String(Math.round(music.volume * 100)), 'aria-label': 'My volume', oninput: () => music.setVolume(vol.value / 100) });
  const mc = (action) => () => { music.unlock(); send({ t: 'music', action }); };
  const dur0 = Math.floor(music.duration()), pos0 = Math.min(Math.floor(heldSeek() ?? music.position()), dur0); // so the slider does not flash empty on every re-render
  const isYT = !!(cur && ytIdOf(cur.url));
  const slot = isYT && (!music.audioOnly || music.blocked) ? h('div', { class: 'ytslot', 'aria-label': 'Video from YouTube' }) : null;
  music.place(slot);
  const enable = h('button', { class: 'btn good block', hidden: !music.blocked, onclick: () => { music.unlock(); music.resume(); } }, icon('volume-2'), 'Tap to enable audio');
  return h('div', { class: 'pbody' },
    h('div', { class: 'card player' },
      h('div', { class: 'sub' }, cur ? cur.category : 'Shared music - you both hear the same track'),
      h('div', { class: 'title' }, cur ? cur.title : 'Nothing playing'),
      slot,
      isYT && music.blocked ? h('div', { class: 'sub center' }, 'Your browser needs one tap on the video to allow sound. Tap the video once.') : null,
      isYT && music.status ? h('div', { class: 'sub center', 'data-ytstatus': '' }, `Player: ${music.status}`) : null,
      cur ? h('div', { class: 'seek' },
        h('span', { class: 't', 'data-pos': '' }, fmtClock(pos0)),
        h('input', { type: 'range', min: 0, max: dur0, step: 1, value: pos0, disabled: dur0 <= 0, 'data-seek': '', 'aria-label': 'Song position',
          onpointerdown: () => { S.seeking = true; }, onpointerup: () => { S.seeking = false; },
          oninput: (e) => { const l = document.querySelector('[data-pos]'); if (l) l.textContent = fmtClock(e.target.value); },
          onchange: (e) => { S.seeking = false; S.seekHold = { value: Number(e.target.value), until: Date.now() + 1500 }; music.unlock(); send({ t: 'music', action: 'seek', toMs: Math.round(Number(e.target.value) * 1000) }); } }),
        h('span', { class: 't', 'data-dur': '' }, fmtClock(dur0))) : null,
      h('div', { class: 'ctl' },
        h('button', { class: 'btn icon', 'aria-label': 'Previous song', onclick: mc('prev') }, icon('skip-back')),
        h('button', { class: 'btn icon', 'aria-label': 'Back 10 seconds', onclick: () => { music.unlock(); send({ t: 'music', action: 'skip', deltaMs: -10000 }); } }, icon('rewind')),
        h('button', { class: 'btn primary icon', 'aria-label': m.playing ? 'Pause' : 'Play', onclick: mc(m.playing ? 'pause' : 'play') }, icon(m.playing ? 'pause' : 'play')),
        h('button', { class: 'btn icon', 'aria-label': 'Forward 10 seconds', onclick: () => { music.unlock(); send({ t: 'music', action: 'skip', deltaMs: 10000 }); } }, icon('fast-forward')),
        h('button', { class: 'btn icon', 'aria-label': 'Next song', onclick: mc('next') }, icon('skip-forward'))),
      h('label', { class: 'field' }, h('span', { class: 'row' }, icon('volume-2'), 'My volume (only affects you)'), vol), enable,
      h('label', { class: 'row', style: 'justify-content:center;margin-top:10px;color:var(--muted);font-size:14px' },
        h('input', { type: 'checkbox', checked: !isSfxMuted(), onchange: (e) => setSfxMuted(!e.target.checked) }), 'Sound effects'),
      isYT ? h('label', { class: 'row', style: 'justify-content:center;margin-top:6px;color:var(--muted);font-size:14px' },
        h('input', { type: 'checkbox', checked: music.audioOnly, onchange: (e) => { music.setAudioOnly(e.target.checked); refreshPanel(false, true); } }), 'Audio only (hide video)') : null,
      isYT && !music.audioOnly ? h('label', { class: 'row', style: 'justify-content:center;margin-top:6px;color:var(--muted);font-size:14px' },
        h('input', { type: 'checkbox', checked: music.miniOn, onchange: (e) => music.setMini(e.target.checked) }), 'Show small video outside this panel') : null),
    ...[...cats].map(([cat, list]) => h('div', { class: 'stack' }, h('div', { class: 'sub', style: 'font-weight:800' }, cat),
      ...list.map((t) => h('button', { class: `track${cur?.id === t.id ? ' cur' : ''}`, onclick: () => { music.unlock(); send({ t: 'music', action: 'select', trackId: t.id }); } }, icon(cur?.id === t.id && m.playing ? 'volume-2' : 'play'), t.title)))),
    cats.size ? null : h('div', { class: 'sub center' }, 'No tracks available.'));
}

music.onBlockedChange = () => { if (S.panel === 'music') refreshPanel(false, true); };
music.onStatus = () => { const el = document.querySelector('[data-ytstatus]'); if (el) el.textContent = `Player: ${music.status}`; };
music.onEnded = (trackId) => send({ t: 'music', action: 'ended', trackId });
const YT_WHY = {
  offline: 'YouTube could not be loaded on this device (offline, or blocked by an ad-blocker/network).',
  2: 'the link is invalid (error 2)', 5: 'the browser could not play it (error 5)',
  100: 'the video was removed or is private (error 100)',
  101: 'the owner does not allow embedding (error 101)', 150: 'the owner does not allow embedding (error 150)',
  153: 'YouTube could not verify this website, usually a browser privacy setting that hides the referrer (error 153)',
};
music.onUnavailable = (trackId, code) => toast(code === 'offline' ? YT_WHY.offline : `YouTube video skipped: ${YT_WHY[code] || 'error ' + code}.`);

// ---------------------------------------------------------------- boot
async function boot() {
  screenLoading('Loading…');
  await loadConfig();
  const r = await api('/api/music');
  if (r.ok) S.tracks = r.tracks;
  const param = new URLSearchParams(location.search).get('room');
  const wanted = param ? param.toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
  if (S.code && S.token && (!wanted || wanted === S.code)) return resume();
  if (wanted) return screenJoin(wanted);
  screenHome();
}
boot();
