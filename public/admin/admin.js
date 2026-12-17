import { h, icon, toast } from '/js/ui.js';

const root = document.getElementById('root');
let me = null;
let tab = 'overview';
const when = (ms) => (ms ? new Date(ms).toLocaleString() : '-');

async function adm(method, path, body) {
  try {
    const res = await fetch(`/api/admin${path}`, {
      method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-WordDuel-Admin': '1' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!data.message && !res.ok) data.message = `Server answered ${res.status}. If you are running locally, check the terminal running "wrangler dev" for the error.`;
    if (res.status === 401 && path !== '/login') { me = null; renderLogin(); }
    return { status: res.status, ...data };
  } catch { return { ok: false, message: 'Network error' }; }
}

function renderLogin(msg) {
  const err = h('div', { class: 'error', role: 'alert' }, msg || '');
  const u = h('input', { type: 'text', autocomplete: 'username', placeholder: 'Username', value: 'admin', autocapitalize: 'none', spellcheck: 'false' });
  const p = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Password' });
  const show = h('input', { type: 'checkbox', id: 'showpw', onchange: () => { p.type = show.checked ? 'text' : 'password'; } });
  const warn = h('div', { class: 'note', role: 'alert', hidden: true });
  adm('GET', '/status').then((r) => {
    if (!r.ok && r.status) { warn.hidden = false; warn.textContent = r.message || 'Cannot reach the admin API.'; }
    else if (r.ok && !r.configured) { warn.hidden = false; warn.textContent = 'Admin is not set up yet: ' + r.problems.join(' ') + ' Set them in .dev.vars (local) or with wrangler secret put (production), then restart.'; }
  });
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, icon('shield'), 'Sign in');
  root.replaceChildren(h('div', { style: 'max-width:420px;margin:8vh auto 0' },
    h('div', { class: 'logo' }, h('div', { class: 'mark' }, 'WordDuel'), h('div', { class: 'tag' }, 'Admin dashboard')),
    h('form', { class: 'card stack', onsubmit: async (e) => {
      e.preventDefault(); btn.disabled = true; err.textContent = '';
      const r = await adm('POST', '/login', { username: u.value, password: p.value });
      if (r.ok) { me = r.username; renderShell(); } else { err.textContent = r.message || 'Sign-in failed.'; btn.disabled = false; if (r.status !== 503) p.value = ''; }
    } }, h('h2', {}, 'Sign in'), warn, u, p, h('label', { class: 'sub row', style: 'gap:8px;justify-content:flex-start' }, show, 'Show password'), err, btn)));
}

const TABS = [['overview', 'Overview'], ['matches', 'Matches'], ['players', 'Players'], ['feedback', 'Feedback'], ['hints', 'Hints'], ['rooms', 'Rooms'], ['settings', 'Settings'], ['music', 'Music'], ['logs', 'Activity log']];

function renderShell() {
  const body = h('div', { class: 'stack', id: 'view' });
  const nav = h('div', { class: 'nav', role: 'tablist' }, ...TABS.map(([id, label]) => h('button', { role: 'tab', 'aria-current': id === tab ? 'page' : null, onclick: () => { tab = id; renderShell(); } }, label)));
  root.replaceChildren(h('div', { class: 'stack' },
    h('div', { class: 'topbar' }, h('h2', {}, 'WordDuel Admin'), h('span', { class: 'sub' }, me),
      h('button', { class: 'btn small', onclick: async () => { await adm('POST', '/logout', {}); me = null; renderLogin(); } }, 'Sign out')),
    nav, body));
  VIEWS[tab](body);
}

function table(cols, rows, onRow) {
  if (!rows.length) return h('div', { class: 'note' }, 'Nothing here yet.');
  return h('div', { class: 'tablewrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ...cols.map(([t]) => h('th', {}, t)))),
    h('tbody', {}, ...rows.map((r) => h('tr', { class: onRow ? 'click' : '', onclick: onRow ? () => onRow(r) : null }, ...cols.map(([, f]) => h('td', {}, f(r))))))));
}
const tag = (s) => h('span', { class: `tag ${s}` }, s);

function pager(state, reload, size, count) {
  return h('div', { class: 'pager' },
    h('button', { class: 'btn small', disabled: state.page === 0, onclick: () => { state.page--; reload(); } }, 'Previous'),
    h('span', { class: 'sub' }, `Page ${state.page + 1}`),
    h('button', { class: 'btn small', disabled: count < size, onclick: () => { state.page++; reload(); } }, 'Next'));
}

const VIEWS = {
  async overview(el) {
    const r = await adm('GET', '/overview');
    if (!r.ok) return;
    const stat = (n, l) => h('div', { class: 'stat' }, h('div', { class: 'n' }, String(n)), h('div', { class: 'l' }, l));
    el.replaceChildren(
      h('div', { class: 'stats' }, stat(r.totalMatches, 'Total matches'), stat(r.completedMatches, 'Completed matches'), stat(r.activeRooms, 'Active rooms'), stat(r.totalPlayers, 'Guest players'), stat(r.feedbackTotal, 'Feedback submissions'), stat(r.feedbackNew, 'Unreviewed feedback')),
      h('div', { class: 'cols' },
        h('div', { class: 'card stack' }, h('h2', {}, 'Recent matches'),
          table([['Room', (m) => m.room_code], ['Players', (m) => `${m.player1_nickname} vs ${m.player2_nickname || '-'}`], ['Status', (m) => tag(m.status)], ['When', (m) => when(m.created_at)]], r.recentMatches)),
        h('div', { class: 'card stack' }, h('h2', {}, 'Recent admin activity'),
          table([['Action', (l) => l.action], ['By', (l) => l.admin_username], ['When', (l) => when(l.created_at)]], r.recentActivity))));
  },

  async matches(el) {
    const st = { page: 0, q: '', status: '' };
    const list = h('div', { class: 'stack' });
    const detail = h('div', {});
    const q = h('input', { type: 'text', placeholder: 'Search room code or nickname', oninput: () => { st.q = q.value; st.page = 0; load(); } });
    const status = h('select', { onchange: () => { st.status = status.value; st.page = 0; load(); } }, ...[['', 'All statuses'], ['completed', 'Completed'], ['playing', 'Playing'], ['waiting', 'Waiting'], ['abandoned', 'Abandoned']].map(([v, l]) => h('option', { value: v }, l)));
    async function load() {
      const r = await adm('GET', `/matches?page=${st.page}&q=${encodeURIComponent(st.q)}&status=${st.status}`);
      if (!r.ok) return;
      list.replaceChildren(h('div', { class: 'sub' }, `${r.total} match(es)`), table([
        ['Match', (m) => m.id.slice(0, 8)], ['Room', (m) => m.room_code], ['Player 1', (m) => m.player1_nickname], ['Player 2', (m) => m.player2_nickname || '-'],
        ['Date', (m) => when(m.created_at)], ['Winner', (m) => m.winner || '-'], ['Loser', (m) => m.loser || '-'],
        ['Attempts', (m) => (m.p1_attempts == null ? '-' : `${m.p1_attempts} / ${m.p2_attempts}`)], ['Hints', (m) => String(m.hints_used)],
        ['Duration', (m) => (m.duration_seconds == null ? '-' : `${m.duration_seconds}s`)], ['Status', (m) => tag(m.status)],
      ], r.rows, (m) => openDetail(m.id)), pager(st, load, r.pageSize, r.rows.length));
    }
    async function openDetail(id) {
      const r = await adm('GET', `/matches/${id}`);
      if (!r.ok) return;
      const m = r.match;
      detail.replaceChildren(h('div', { class: 'card detail stack' },
        h('div', { class: 'topbar' }, h('h2', {}, `Match ${id.slice(0, 8)} · room ${m.room_code}`), h('button', { class: 'btn small', onclick: () => detail.replaceChildren() }, icon('x'), 'Close')),
        h('div', { class: 'sub' }, `${tag(m.status).textContent} · started ${when(m.started_at)} · ended ${when(m.ended_at)} · ${m.duration_seconds ?? '-'}s`),
        h('h3', {}, 'Player statistics'),
        table([['Player', (s) => s.nickname], ['Attempts', (s) => s.attempts], ['Correct', (s) => s.correct_guesses], ['Wrong', (s) => s.incorrect_guesses], ['Synonym hints', (s) => s.synonym_hints_used], ['Letter hints', (s) => s.letter_hints_used], ['Won', (s) => (s.won ? 'Yes' : 'No')]], r.stats),
        h('h3', {}, 'Hint requests'),
        table([['Requested by', (x) => x.requester], ['Answered by', (x) => x.responder], ['Type', (x) => x.hint_type], ['Hint', (x) => x.payload || '-'], ['Status', (x) => tag(x.status)], ['Requested', (x) => when(x.requested_at)], ['Responded', (x) => when(x.responded_at)]], r.hints),
        h('h3', {}, 'Guesses'),
        table([['#', (g) => g.turn_number], ['Player', (g) => g.nickname], ['Letter', (g) => g.letter], ['Result', (g) => (g.is_correct ? 'Hit' : 'Miss')]], r.guesses),
        h('h3', {}, 'Chat'),
        table([['Time', (c) => when(c.created_at)], ['Player', (c) => c.nickname], ['Message', (c) => c.message]], r.chat)));
      detail.scrollIntoView({ behavior: 'smooth' });
    }
    el.replaceChildren(h('div', { class: 'filters' }, q, status), detail, list);
    load();
  },

  async players(el) {
    const st = { page: 0, q: '' };
    const list = h('div', { class: 'stack' });
    const q = h('input', { type: 'text', placeholder: 'Search nickname', oninput: () => { st.q = q.value; st.page = 0; load(); } });
    async function load() {
      const r = await adm('GET', `/players?page=${st.page}&q=${encodeURIComponent(st.q)}`);
      if (!r.ok) return;
      list.replaceChildren(table([['Nickname', (p) => p.nickname], ['Guest ref', (p) => p.guest_ref.slice(0, 8)], ['Played', (p) => p.played], ['Wins', (p) => p.wins], ['Losses', (p) => p.losses], ['Best attempts', (p) => p.best_attempts ?? '-'], ['Last activity', (p) => when(p.last_seen)]], r.rows), pager(st, load, r.pageSize, r.rows.length));
    }
    el.replaceChildren(h('div', { class: 'filters' }, q), list);
    load();
  },

  async feedback(el) {
    const st = { page: 0, q: '', status: '', type: '' };
    const list = h('div', { class: 'stack' });
    const q = h('input', { type: 'text', placeholder: 'Search feedback', oninput: () => { st.q = q.value; st.page = 0; load(); } });
    const sel = (key, opts) => { const s = h('select', { onchange: () => { st[key] = s.value; st.page = 0; load(); } }, ...opts.map(([v, l]) => h('option', { value: v }, l))); return s; };
    async function act(id, status) { const r = await adm('PATCH', `/feedback/${id}`, { status }); if (r.ok) load(); else toast(r.message || 'Failed', 'err'); }
    async function del(id) { if (!confirm('Delete this feedback permanently?')) return; const r = await adm('DELETE', `/feedback/${id}`); if (r.ok) load(); else toast(r.message || 'Failed', 'err'); }
    async function load() {
      const r = await adm('GET', `/feedback?page=${st.page}&q=${encodeURIComponent(st.q)}&status=${st.status}&type=${st.type}`);
      if (!r.ok) return;
      list.replaceChildren(...(r.rows.length ? r.rows.map((f) => h('div', { class: 'card fb' },
        h('div', { class: 'row wrap' }, h('b', {}, f.type), tag(f.status), h('span', { class: 'sub' }, `${f.nickname || 'Anonymous'} · ${when(f.created_at)}`)),
        h('div', { class: 'msg' }, f.message),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn small', disabled: f.status === 'reviewed', onclick: () => act(f.id, 'reviewed') }, 'Mark reviewed'),
          h('button', { class: 'btn small good', disabled: f.status === 'resolved', onclick: () => act(f.id, 'resolved') }, 'Mark resolved'),
          h('button', { class: 'btn small hot', onclick: () => del(f.id) }, icon('trash'), 'Delete')))) : [h('div', { class: 'note' }, 'No feedback found.')]), pager(st, load, r.pageSize, r.rows.length));
    }
    el.replaceChildren(h('div', { class: 'filters' }, q, sel('status', [['', 'All statuses'], ['new', 'New'], ['reviewed', 'Reviewed'], ['resolved', 'Resolved']]), sel('type', [['', 'All types'], ['improvement', 'Improvement'], ['bug', 'Bug'], ['feature', 'Feature'], ['general', 'General']])), list);
    load();
  },

  async hints(el) {
    const st = { page: 0 };
    const list = h('div', { class: 'stack' });
    async function load() {
      const r = await adm('GET', `/hints?page=${st.page}`);
      if (!r.ok) return;
      list.replaceChildren(table([['Room', (x) => x.room_code], ['Requested by', (x) => x.requester], ['Answered by', (x) => x.responder], ['Type', (x) => x.hint_type], ['Hint', (x) => x.payload || '-'], ['Status', (x) => tag(x.status)], ['Requested', (x) => when(x.requested_at)], ['Responded', (x) => when(x.responded_at)]], r.rows), pager(st, load, r.pageSize, r.rows.length));
    }
    el.replaceChildren(list);
    load();
  },

  async rooms(el) {
    const list = h('div', { class: 'stack' });
    const detail = h('div', {});
    async function inspect(code) {
      const r = await adm('GET', `/rooms/${code}`);
      if (!r.ok) { detail.replaceChildren(h('div', { class: 'note' }, r.message || 'Not available')); return; }
      detail.replaceChildren(h('div', { class: 'card detail stack' }, h('h2', {}, `Room ${code}`),
        h('div', { class: 'sub' }, `Phase: ${r.phase} · created ${when(r.createdAt)} · last activity ${when(r.lastActivity)} · open hint requests: ${r.openHintRequests} · chat messages: ${r.chatMessages}`),
        table([['Player', (p) => p.nickname], ['Online', (p) => (p.connected ? 'Yes' : 'No')], ['Ready', (p) => (p.ready ? 'Yes' : 'No')], ['Word set', (p) => (p.wordSubmitted ? 'Yes' : 'No')], ['Attempts', (p) => p.attempts], ['Correct', (p) => p.correct], ['Wrong', (p) => p.wrong], ['Hints', (p) => `${p.synonymHints} syn / ${p.letterHints} letter`]], r.players),
        h('div', { class: 'note' }, 'Secret words are never shown, not even to admins.')));
    }
    async function close(code) {
      if (!confirm(`Close room ${code}? Both players will be disconnected and an unfinished match is recorded as abandoned.`)) return;
      const r = await adm('POST', `/rooms/${code}/close`, {});
      if (r.ok) { toast('Room closed', 'good'); detail.replaceChildren(); load(); } else toast(r.message || 'Failed', 'err');
    }
    async function load() {
      const r = await adm('GET', '/rooms');
      if (!r.ok) return;
      list.replaceChildren(h('div', { class: 'row' }, h('div', { class: 'sub grow' }, `${r.rooms.length} active room(s)`), h('button', { class: 'btn small', onclick: load }, 'Refresh')),
        table([['Code', (x) => x.code], ['Players', (x) => `${x.p1} vs ${x.p2 || '-'}`], ['Status', (x) => tag(x.status)], ['Created', (x) => when(x.created_at)], ['Last update', (x) => when(x.updated_at)],
          ['', (x) => h('span', { class: 'row' }, h('button', { class: 'btn small', onclick: () => inspect(x.code) }, 'Inspect'), h('button', { class: 'btn small hot', onclick: () => close(x.code) }, 'Close'))]], r.rooms));
    }
    el.replaceChildren(list, detail);
    load();
  },

  async settings(el) {
    const r = await adm('GET', '/settings');
    if (!r.ok) return;
    const s = r.settings;
    const fields = [
      ['minWordLength', 'Minimum word length', 'int'], ['maxWordLength', 'Maximum word length', 'int'],
      ['synonymHints', 'Synonym hints per player', 'int'], ['letterHintEnabled', 'Letter hint available', 'bool'],
      ['hintTimeoutSeconds', 'Hint request timeout (seconds)', 'int'], ['keyboardLayout', 'Keyboard layout', 'enum:qwerty,alphabetical'],
      ['keyboardSounds', 'Sound effects on', 'bool'], ['chatEnabled', 'Chat enabled', 'bool'], ['musicEnabled', 'Music enabled', 'bool'],
      ['leaderboardEnabled', 'Leaderboard enabled', 'bool'], ['maintenanceMode', 'Maintenance mode (blocks new rooms)', 'bool'],
      ['nicknameMinLength', 'Nickname min length', 'int'], ['nicknameMaxLength', 'Nickname max length', 'int'],
      ['blockedNicknameWords', 'Blocked nickname words (comma separated)', 'text'], ['maxActiveRooms', 'Maximum active rooms', 'int'],
    ];
    const inputs = {};
    const nodes = fields.map(([key, label, type]) => {
      let input;
      if (type === 'bool') input = h('input', { type: 'checkbox', checked: !!s[key] });
      else if (type.startsWith('enum')) input = h('select', {}, ...type.slice(5).split(',').map((o) => h('option', { value: o, selected: s[key] === o }, o)));
      else input = h('input', { type: 'text', value: String(s[key] ?? ''), inputmode: type === 'int' ? 'numeric' : 'text' });
      inputs[key] = [input, type];
      return type === 'bool' ? h('label', { class: 'toggle' }, label, input) : h('label', { class: 'field' }, label, input);
    });
    const out = h('div', { role: 'status' });
    el.replaceChildren(h('div', { class: 'card stack' }, h('h2', {}, 'Game settings'),
      h('div', { class: 'note' }, 'Changes apply to new rooms. Matches already in progress keep the rules they started with.'),
      h('div', { class: 'setgrid' }, ...nodes), out,
      h('button', { class: 'btn primary', onclick: async () => {
        const body = {};
        for (const [key, [input, type]] of Object.entries(inputs)) body[key] = type === 'bool' ? input.checked : type === 'int' ? Number(input.value) : input.value;
        const res = await adm('PUT', '/settings', body);
        out.className = res.ok ? 'ok' : 'error';
        out.textContent = res.ok ? 'Saved.' : (res.errors ? res.errors.join(' · ') : res.message || 'Failed');
      } }, 'Save settings')));
  },

  async music(el) {
    const wrap = h('div', { class: 'stack' });
    async function load() {
      const r = await adm('GET', '/music');
      if (!r.ok) return;
      const cats = r.categories;
      const title = h('input', { type: 'text', placeholder: 'Track title (optional for YouTube)', maxlength: 80 });
      const url = h('input', { type: 'text', placeholder: '/music/file.mp3, https://file.mp3 or a YouTube link' });
      const cat = h('select', {}, ...cats.map((c) => h('option', { value: c.id }, c.name)));
      const lic = h('input', { type: 'text', placeholder: 'Licence / permission (required, except YouTube)', maxlength: 200 });
      const catName = h('input', { type: 'text', placeholder: 'New category name', maxlength: 30 });
      const call = async (m, p, b, ok) => { const x = await adm(m, p, b); if (x.ok) { if (ok) toast(ok, 'good'); load(); } else toast(x.message || 'Failed', 'err'); };
      const links = h('textarea', { rows: 5, placeholder: 'Paste YouTube links here, one per line\nhttps://www.youtube.com/watch?v=...\nhttps://youtu.be/...' });
      const ytCat = h('select', {}, ...cats.map((c) => h('option', { value: c.id }, c.name)));
      const ytOut = h('div', { class: 'sub', role: 'status' });
      const ytBtn = h('button', { class: 'btn primary', type: 'submit' }, icon('plus'), 'Add YouTube tracks');
      wrap.replaceChildren(
        h('form', { class: 'card stack', onsubmit: async (e) => {
          e.preventDefault(); ytBtn.disabled = true; ytOut.textContent = 'Adding...';
          const x = await adm('POST', '/music/youtube', { links: links.value, categoryId: ytCat.value });
          ytBtn.disabled = false;
          if (!x.ok) { ytOut.textContent = x.message || 'Failed'; toast(x.message || 'Failed', 'err'); return; }
          toast(`Added ${x.added} of ${x.results.length}`, x.added ? 'good' : 'err');
          ytOut.replaceChildren(...x.results.map((r) => h('div', {}, r.ok ? `Added: ${r.title}` : `Skipped: ${r.link} - ${r.reason}`)));
          if (x.added) { links.value = ''; setTimeout(load, 1500); }
        } },
          h('h2', {}, 'Add from YouTube'),
          h('p', { class: 'sub' }, 'Paste links, pick a category, done. Nothing is downloaded or uploaded: players stream each video from YouTube through its official embedded player, and the title is fetched automatically. Videos whose owner disabled embedding will be skipped by the game automatically.'),
          links, ytCat, ytBtn, ytOut),
        (() => {
          const file = h('input', { type: 'file', accept: 'audio/mpeg,.mp3' });
          const title = h('input', { type: 'text', placeholder: 'Title (optional, taken from the file name)', maxlength: 80 });
          const cSel = h('select', {}, ...cats.map((c) => h('option', { value: c.id }, c.name)));
          const note = h('input', { type: 'text', placeholder: 'Licence note (optional), e.g. "bought on iTunes"', maxlength: 120 });
          const rights = h('input', { type: 'checkbox', id: 'rights' });
          const out = h('div', { class: 'sub', role: 'status' });
          const btn = h('button', { class: 'btn primary', type: 'submit' }, icon('plus'), 'Upload MP3');
          return h('form', { class: 'card stack', onsubmit: async (e) => {
            e.preventDefault();
            const f = file.files[0];
            if (!f) { out.textContent = 'Choose an MP3 file first.'; return; }
            if (f.size > 15 * 1024 * 1024) { out.textContent = 'File is over 15 MB. Re-export it at 64 kbps first.'; return; }
            if (!rights.checked) { out.textContent = 'Please confirm you own this file or are licensed to use it.'; return; }
            const fd = new FormData();
            fd.append('file', f); fd.append('title', title.value); fd.append('categoryId', cSel.value); fd.append('license', note.value); fd.append('rights', 'yes');
            btn.disabled = true; out.textContent = `Uploading ${(f.size / 1048576).toFixed(1)} MB...`;
            try {
              const res = await fetch('/api/admin/music/upload', { method: 'POST', credentials: 'same-origin', headers: { 'X-WordDuel-Admin': '1' }, body: fd });
              const x = await res.json().catch(() => ({}));
              if (!res.ok) { out.textContent = x.message || `Upload failed (${res.status}).`; toast(out.textContent, 'err'); }
              else { out.textContent = `Uploaded: ${x.title}`; toast('Uploaded', 'good'); file.value = ''; title.value = ''; setTimeout(load, 800); }
            } catch { out.textContent = 'Network error during upload.'; }
            btn.disabled = false;
          } },
            h('h2', {}, 'Upload an MP3'),
            h('p', { class: 'sub' }, 'For songs you own or are licensed to use. The file is stored in your Cloudflare R2 bucket and plays from there for both players. No redeploy needed. Max 15 MB; 64 kbps (about 2 MB for 4 minutes) is plenty.'),
            file, title, cSel, note,
            h('label', { class: 'row', style: 'gap:8px;justify-content:flex-start' }, rights, 'I own this file or am licensed to use it'),
            btn, out);
        })(),
        h('div', { class: 'card stack' },
          h('h2', {}, 'Check YouTube tracks'),
          h('p', { class: 'sub' }, 'Asks YouTube which saved videos can still be embedded and disables the ones that cannot (owner blocked embedding, removed, private).'),
          h('button', { class: 'btn', onclick: async (e) => {
            e.target.disabled = true;
            const x = await adm('POST', '/music/youtube/check');
            e.target.disabled = false;
            if (!x.ok) return toast(x.message || 'Failed', 'err');
            toast(x.disabled ? `Disabled ${x.disabled} blocked video(s)` : 'All checked videos look embeddable', x.disabled ? 'err' : 'good');
            if (x.disabled) setTimeout(load, 800);
          } }, icon('shield'), 'Check now')),
        (() => {
          const q = h('input', { type: 'text', placeholder: 'Search a song, e.g. "Tum Hi Ho" or "Coke Studio Pasoori"', maxlength: 80 });
          const out = h('div', { class: 'stack' });
          const cSel = h('select', {}, ...cats.map((c) => h('option', { value: c.id }, c.name)));
          const go = async (e) => {
            e.preventDefault(); out.replaceChildren(h('div', { class: 'sub' }, 'Searching...'));
            const x = await adm('GET', `/music/youtube/search?q=${encodeURIComponent(q.value)}`);
            if (!x.ok) return out.replaceChildren(h('div', { class: 'note' }, x.message || 'Search failed'));
            if (!x.configured) return out.replaceChildren(h('div', { class: 'note' }, 'Search is not set up yet. Create a free Google API key (YouTube Data API v3) and store it as the YOUTUBE_API_KEY secret: see docs/ADMIN_GUIDE.md. Until then, paste links above.'));
            if (!x.results.length) return out.replaceChildren(h('div', { class: 'sub' }, 'No embeddable videos found. Try other words, for example add "audio" or "lyrics".'));
            out.replaceChildren(...x.results.map((t) => h('div', { class: 'row', style: 'justify-content:space-between;gap:10px;flex-wrap:nowrap' },
              h('span', { class: 'row', style: 'gap:10px;flex-wrap:nowrap;min-width:0' },
                t.thumb ? h('img', { src: t.thumb, alt: '', width: 64, height: 48, style: 'border-radius:8px;flex:none;object-fit:cover' }) : null,
                h('span', { style: 'min-width:0' }, h('b', {}, t.title), h('div', { class: 'sub' }, t.channel))),
              h('button', { class: 'btn small', type: 'button', disabled: t.added, onclick: () => call('POST', '/music', { title: t.title, url: `https://www.youtube.com/watch?v=${t.videoId}`, categoryId: cSel.value, license: '' }, 'Track added') }, t.added ? 'Added' : 'Add'))));
          };
          return h('form', { class: 'card stack', onsubmit: go },
            h('h2', {}, 'Find songs that can be played'),
            h('p', { class: 'sub' }, 'Search by song name. Only videos that YouTube allows to be embedded are listed, so they will play in the game.'),
            q, cSel, h('button', { class: 'btn primary', type: 'submit' }, icon('search'), 'Search'), out);
        })(),
        h('div', { class: 'note' }, 'For your own files: only add public-domain, royalty-free, properly licensed or user-authorized music. Upload files into public/music/ and deploy, or link an https:// file you are licensed to use.'),
        h('div', { class: 'card stack' }, h('h2', {}, 'Tracks'),
          table([['Title', (t) => t.title], ['Category', (t) => t.category], ['Source', (t) => t.url], ['Licence', (t) => t.license], ['Enabled', (t) => tag(t.enabled ? 'on' : 'closed')],
            ['', (t) => h('span', { class: 'row' },
              h('button', { class: 'btn small', onclick: () => { const n = prompt('New title', t.title); if (n) call('PATCH', `/music/${t.id}`, { title: n }); } }, 'Rename'),
              h('button', { class: 'btn small', onclick: () => call('PATCH', `/music/${t.id}`, { enabled: !t.enabled }) }, t.enabled ? 'Disable' : 'Enable'),
              h('button', { class: 'btn small hot', onclick: () => { if (confirm(`Remove "${t.title}"?`)) call('DELETE', `/music/${t.id}`, undefined, 'Track removed'); } }, icon('trash')))]], r.tracks)),
        h('form', { class: 'card stack', onsubmit: (e) => { e.preventDefault(); call('POST', '/music', { title: title.value, url: url.value, categoryId: cat.value, license: lic.value }, 'Track added'); } },
          h('h2', {}, 'Add a track'), title, url, cat, lic, h('button', { class: 'btn primary', type: 'submit' }, icon('plus'), 'Add track')),
        h('div', { class: 'card stack' }, h('h2', {}, 'Categories'),
          table([['Name', (c) => c.name], ['', (c) => h('span', { class: 'row' },
            h('button', { class: 'btn small', onclick: () => { const n = prompt('Rename category', c.name); if (n) call('PATCH', `/music/categories/${c.id}`, { name: n }); } }, 'Rename'),
            h('button', { class: 'btn small hot', onclick: () => { if (confirm(`Delete category "${c.name}"?`)) call('DELETE', `/music/categories/${c.id}`, undefined, 'Category removed'); } }, icon('trash')))]], cats),
          h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); call('POST', '/music/categories', { name: catName.value }, 'Category added'); } }, catName, h('button', { class: 'btn', type: 'submit' }, 'Add'))));
    }
    el.replaceChildren(wrap);
    load();
  },

  async logs(el) {
    const st = { page: 0 };
    const list = h('div', { class: 'stack' });
    async function load() {
      const r = await adm('GET', `/logs?page=${st.page}`);
      if (!r.ok) return;
      list.replaceChildren(table([['When', (l) => when(l.created_at)], ['Admin', (l) => l.admin_username], ['Action', (l) => l.action], ['Details', (l) => l.details || '']], r.rows), pager(st, load, r.pageSize, r.rows.length));
    }
    el.replaceChildren(list);
    load();
  },
};

(async () => {
  const r = await adm('GET', '/me');
  if (r.ok) { me = r.username; renderShell(); }
  else renderLogin(r.status === 503 ? r.message : '');
})();
