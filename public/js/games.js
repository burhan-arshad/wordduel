// Client side of the mini games. The server decides everything; these screens only send intents ({t:'mg', a:...})
// and render the personalised view the server sends in `st.mini`.
import { h, icon } from './ui.js';

export const GAME_META = {
  wordduel: {
    id: 'wordduel', name: 'WordDuel', tag: 'Word', icon: 'type', tagline: 'Guess your friend’s secret word, letter by letter.',
    rules: ['Each player secretly picks a word.', 'Take turns guessing one letter of the other word.', 'Ask your opponent for hints. They decide what to give you.', 'The first to uncover the whole word wins.'],
  },
  tug: {
    id: 'tug', name: 'Tug of War', tag: 'Quick', icon: 'tug', tagline: 'Tap faster than your friend and drag the rope over.',
    rules: ['Best of 3 rounds, each lasts 12 seconds.', 'Tap the big button as fast as you can. The rope is long, so it takes a LOT of taps to drag it over.', 'Pull the rope to your side, or be ahead when time runs out, to win the round.', 'First to win 2 rounds wins the match.'],
  },
  chain: {
    id: 'chain', name: 'Word Chain', tag: 'Word', icon: 'link', tagline: 'Each word starts with the last letter of the one before.',
    rules: ['You get a starting letter. Take turns typing a word that starts with it.', 'Your friend’s next word must start with the last letter of yours.', 'No repeats, at least 3 letters. You get plenty of time, but it slowly gets shorter.', 'Stuck? Use a hint (2 per game) for any letter. Run out of time and you lose.'],
  },
  draw: {
    id: 'draw', name: 'Draw & Guess', tag: 'Party', icon: 'pencil', tagline: 'One draws a secret word, the other guesses it.',
    rules: ['4 rounds. You take turns drawing.', 'The drawer sees a secret word and draws it, with no letters or numbers.', 'The guesser types guesses. Faster guesses score more.', 'Stuck? Ask your friend for a hint (1 per word, a little less score).', 'Most points after 4 rounds wins.'],
  },
  connect4: {
    id: 'connect4', name: 'Connect Four', tag: 'Board', icon: 'grid', tagline: 'Drop discs and get four in a row.',
    rules: ['Take turns dropping a disc into one of the 7 columns.', 'Discs fall to the lowest free spot.', 'Connect four of your discs in a row, a column or a diagonal.', 'If the board fills up, it is a draw.'],
  },
  mines: {
    id: 'mines', name: 'Minesweeper Duel', tag: 'Student', icon: 'bomb', tagline: 'Open boxes of student life. Do not open the Surprise Test!',
    rules: ['A grid of boxes. Each one hides a student thing: Pen, Notes, Chai, Samosa, Calculator, Bus Pass...', 'Take turns opening one box each.', 'Some boxes hide a bomb like Surprise Test or Load Shedding. Whoever opens a bomb loses!', 'A number on a safe box tells how many bombs hide in the boxes around it. Use it to stay safe.', 'The first box is always safe.'],
  },
  tictactoe: {
    id: 'tictactoe', name: 'Tic-Tac-Toe', tag: 'Classic', icon: 'hash', tagline: 'Three in a row wins. Best of 3 rounds.',
    rules: ['X and O take turns marking a square.', 'Get three in a row, a column or a diagonal to win the round.', 'Best of 3: the first player to win 2 rounds wins the match.', 'The player who starts switches every round.'],
  },
  quiz: {
    id: 'quiz', name: 'Emoji Quiz', tag: 'Student', icon: 'help-circle', tagline: 'Guess the student thing from the emoji. Fastest wins!',
    rules: ['10 questions about student life: Calculator, Bus, Canteen, Chai...', 'An emoji is shown. A written clue appears after 10 seconds.', 'You both type at the same time. The first correct answer scores the point.', 'Wrong answers cost nothing, so keep trying. Most points wins.'],
  },
};

export const DRAW_COLORS = ['#ffffff', '#ff4d7a', '#ff9f43', '#fbbf24', '#34d399', '#38bdf8', '#0d0c12']; // the last one is the eraser (paper colour)
export const DRAW_WIDTHS = [6, 14, 30]; // in 1/1000ths of the canvas width

export function createGames(ctx) {
  const { S, show, send, toast, sfx, avatar, fmtTime, leaveRoom, feedbackCard } = ctx;
  const intervals = new Set();
  /** An interval that stops by itself once its screen is gone. */
  const every = (el, ms, fn) => {
    const id = setInterval(() => { if (!el.isConnected) { clearInterval(id); intervals.delete(id); return; } fn(); }, ms);
    intervals.add(id);
    return id;
  };
  const srvNow = () => Date.now() + S.clockOffset;
  const pips = (wins, n = 2) => h('span', { class: 'pips' }, ...Array.from({ length: n }, (_, i) => h('i', { class: i < wins ? 'on' : '' })));
  const mg = (a, extra) => send({ t: 'mg', a, ...extra });
  let tugKey = null;

  // ---------------------------------------------------------------- shared pieces
  /** Two player cards with a one-line status each. `info(seat, st)` returns the little text under the name. */
  function strip(info) {
    const me = h('div', { class: 'hp me' }), opp = h('div', { class: 'hp opp' });
    const el = h('div', { class: 'hud' }, me, h('div', { class: 'vs' }, 'VS'), opp);
    const paint = (node, st, seat, mine) => {
      const p = st.players[seat];
      node.className = `hp ${mine ? 'me' : 'opp'}`;
      node.replaceChildren(
        h('div', { class: 'who' }, avatar(p.avatar, 26), h('span', { class: 'n' }, mine ? `${p.nickname} (you)` : p.nickname)),
        h('div', { class: 'nums' }, info(seat, st)));
    };
    return {
      el,
      update(st, turnSeat) {
        paint(me, st, st.seat, true);
        paint(opp, st, 1 - st.seat, false);
        me.classList.toggle('turn', turnSeat === st.seat);
        opp.classList.toggle('turn', turnSeat === 1 - st.seat);
      },
    };
  }

  function timerBar() {
    const fill = h('i');
    const el = h('div', { class: 'tbar', role: 'presentation' }, fill);
    let get = null;
    every(el, 100, () => {
      if (!get) return;
      const f = get();
      fill.style.width = `${Math.max(0, Math.min(1, f)) * 100}%`;
      el.classList.toggle('low', f < 0.25);
    });
    return { el, set(fn) { get = fn; } };
  }

  // ---------------------------------------------------------------- Connect Four
  function screenConnect4() {
    const cols = [];
    const board = h('div', { class: 'c4board', role: 'group', 'aria-label': 'Connect four board' });
    for (let c = 0; c < 7; c++) {
      const cells = Array.from({ length: 6 }, () => h('div', { class: 'c4cell' }));
      const btn = h('button', { class: 'c4col', type: 'button', 'aria-label': `Drop a disc in column ${c + 1}`, 'data-col': c, onclick: () => drop(c) }, ...cells);
      cols.push({ btn, cells });
      board.append(btn);
    }
    const turnbar = h('div', { class: 'turnbar' });
    const legend = h('div', { class: 'c4legend sub' });
    const st0 = strip((seat) => [h('span', { class: `disc p${seat}` }), h('span', {}, seat === 0 ? 'Rose discs' : 'Gold discs')]);
    let lastSeen = null;
    function drop(c) {
      const st = S.st;
      if (!st || st.phase !== 'playing' || st.turn !== st.seat) return;
      if (st.mini.board[c] !== 0) { toast('That column is full.', 'warn'); return; }
      sfx.drop();
      mg('drop', { col: c });
    }
    const el = h('div', { class: 'stack game c4' }, st0.el, turnbar, board, legend);
    show('game', el, (st) => {
      const m = st.mini;
      const myTurn = st.phase === 'playing' && st.turn === st.seat;
      st0.update(st, st.phase === 'playing' ? st.turn : null);
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = myTurn ? 'Your turn - pick a column!' : `Waiting for ${st.players[1 - st.seat].nickname}…`;
      const win = new Set(m.win || []);
      for (let c = 0; c < 7; c++) {
        const { btn, cells } = cols[c];
        btn.disabled = !myTurn || m.board[c] !== 0;
        for (let r = 0; r < 6; r++) {
          const idx = r * 7 + c, v = m.board[idx];
          const cell = cells[r];
          const was = cell.dataset.v;
          cell.dataset.v = String(v);
          cell.className = `c4cell${v ? ` p${v - 1}` : ''}${win.has(idx) ? ' win' : ''}${idx === m.last ? ' last' : ''}`;
          if (v && was !== String(v) && lastSeen !== null) { cell.style.setProperty('--fall', String(r + 1)); cell.classList.add('fall'); }
        }
      }
      lastSeen = m.moves;
      legend.textContent = `${m.moves} of 42 discs played`;
    });
  }

  // ---------------------------------------------------------------- Word Chain
  function screenChain() {
    const need = h('div', { class: 'chainneed' });
    const needLbl = h('div', { class: 'sub' });
    const list = h('div', { class: 'chainlist', 'aria-label': 'Words so far' });
    const turnbar = h('div', { class: 'turnbar' });
    const bar = timerBar();
    const err = h('div', { class: 'msgline bad', role: 'alert' }); // cleared on every new word
    const input = h('input', { type: 'text', class: 'chaininput', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'send', placeholder: 'Type a word…', 'aria-label': 'Your word', maxlength: 20 });
    const go = h('button', { class: 'btn primary', type: 'submit' }, icon('send'), 'Send');
    const form = h('form', { class: 'chainform', onsubmit: (e) => {
      e.preventDefault();
      const w = input.value.trim();
      if (!w) return;
      err.textContent = '';
      if (send({ t: 'mg', a: 'word', word: w })) pending = w;
    } }, input, go);
    const giveUp = h('button', { class: 'btn ghost small', type: 'button', onclick: () => { if (confirm('Give up and let your friend win?')) mg('giveup'); } }, icon('flag'), 'Give up');
    const hintLbl = h('span', {}, 'Hint (2 left)');
    const hintBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: () => mg('hint') }, icon('lightbulb'), hintLbl);
    const hintBox = h('div', { class: 'hintbox', hidden: true, role: 'status' });
    const st0 = strip((seat, st) => [h('span', {}, 'Words '), h('b', {}, String(st.mini.counts[seat]))]);
    let pending = null, lastTurn = null, lastCount = -1;
    const el = h('div', { class: 'stack game chain' }, st0.el, turnbar,
      h('div', { class: 'card chaincard' },
        h('div', { class: 'chainhead' }, h('div', {}, needLbl, need), bar.el),
        hintBox, list, err, form, h('div', { class: 'row chainbtns' }, hintBtn, giveUp)));
    show('game', el, (st) => {
      const m = st.mini;
      const myTurn = st.phase === 'playing' && st.turn === st.seat;
      const oppName = st.players[1 - st.seat].nickname;
      // per-player word counts come from the words list the server sends (last 12) plus the total
      st0.update(st, st.turn);
      need.textContent = m.need;
      needLbl.textContent = myTurn ? 'Your word starts with' : `${oppName}'s word starts with`;
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = myTurn ? `Your turn - a word starting with ${m.need}` : `Waiting for ${oppName}…`;
      input.placeholder = `Starts with ${m.need}…`;
      input.disabled = !myTurn; go.disabled = !myTurn;
      list.replaceChildren(...[...m.words].reverse().map((x, i) => h('div', { class: `chainword ${x.seat === st.seat ? 'me' : 'opp'}${i === 0 ? ' newest' : ''}` },
        h('span', {}, [...x.w].slice(0, -1).join('')), h('b', {}, x.w.slice(-1)))));
      if (!m.words.length) list.replaceChildren(h('div', { class: 'sub center' }, 'No words yet. Start the chain!'));
      if (m.count !== lastCount) { lastCount = m.count; input.value = ''; pending = null; err.textContent = ''; }
      if (myTurn && lastTurn !== true) setTimeout(() => { if (document.activeElement?.tagName !== 'INPUT') input.focus({ preventScroll: true }); }, 50);
      lastTurn = myTurn;
      bar.set(m.deadline ? () => (m.deadline - srvNow()) / m.limitMs : null);
      giveUp.hidden = st.phase !== 'playing';
      // hints: 2 per game, only on your own turn; the hint text is private to you (the server never sends it to your friend)
      const left = m.hintsLeft ?? 0;
      hintLbl.textContent = `Hint (${left} left)`;
      hintBtn.disabled = !myTurn || left <= 0 || st.phase !== 'playing';
      hintBtn.hidden = st.phase !== 'playing';
      hintBox.hidden = !(myTurn && m.hint);
      if (!hintBox.hidden) hintBox.replaceChildren(h('span', { class: 'sub' }, 'Try a word like'), h('b', { class: 'hintword' }, m.hint));
    });
  }

  // ---------------------------------------------------------------- Tug of War
  function screenTug() {
    const turnbar = h('div', { class: 'turnbar theirs' });
    const knot = h('div', { class: 'knot' }, icon('tug'));
    const rope = h('div', { class: 'rope', role: 'img', 'aria-label': 'Tug of war rope' }, h('div', { class: 'ropeline' }), h('div', { class: 'mid' }), knot);
    const myAv = h('div', { class: 'ropeav me' }), oppAv = h('div', { class: 'ropeav opp' });
    const big = h('div', { class: 'tugbig', 'aria-live': 'polite' });
    const sub = h('div', { class: 'tugsub sub' });
    const bar = timerBar();
    const count = h('span', { class: 'tapcount' }, '0');
    const btn = h('button', { class: 'pullbtn', type: 'button', 'aria-label': 'Tap to pull the rope' }, h('span', { class: 'pulllbl' }, 'TAP!'), h('span', { class: 'sub' }, 'taps ', count));
    const pips = (wins) => h('span', { class: 'pips' }, ...[0, 1].map((i) => h('i', { class: i < wins ? 'on' : '' })));
    const st0 = strip((seat, st) => [h('span', {}, 'Rounds '), pips(st.mini.wins[seat])]);
    let pendingTaps = 0, mine = 0, lastRound = 0, lastBeep = null;
    const active = () => {
      const m = S.st?.mini;
      return !!m && S.st.phase === 'playing' && srvNow() >= m.startAt - 80 && srvNow() < m.endAt;
    };
    const tap = (e) => {
      e?.preventDefault();
      if (!active()) return;
      pendingTaps++; mine++;
      count.textContent = String(mine);
      btn.classList.remove('bump'); void btn.offsetWidth; btn.classList.add('bump');
      try { navigator.vibrate?.(8); } catch { /* not supported */ }
    };
    btn.addEventListener('pointerdown', tap);
    btn.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { if (!e.repeat) tap(e); else e.preventDefault(); } });
    const keyHandler = (e) => { if (e.code === 'Space' && el.isConnected && !/INPUT|TEXTAREA|BUTTON/.test(e.target.tagName) && !e.repeat) tap(e); };
    if (tugKey) document.removeEventListener('keydown', tugKey);
    tugKey = keyHandler;
    document.addEventListener('keydown', keyHandler);
    const el = h('div', { class: 'stack game tug' }, st0.el, turnbar,
      h('div', { class: 'card tugcard' },
        h('div', { class: 'ropewrap' }, myAv, rope, oppAv), big, sub, bar.el),
      btn);
    every(el, 100, () => { // flush taps in small batches: the server caps the rate, we just keep messages few
      if (pendingTaps > 0 && active()) { const n = Math.min(pendingTaps, 12); pendingTaps -= n; send({ t: 'mg', a: 'taps', n }); }
      else if (!active()) pendingTaps = 0;
      paintCountdown();
    });
    function paintCountdown() {
      const m = S.st?.mini;
      if (!m || S.st.phase !== 'playing') return;
      const now = srvNow();
      const left = m.startAt - now;
      btn.classList.toggle('ready', active());
      if (left > 0) {
        const n = Math.ceil(left / 1000);
        big.textContent = String(n);
        big.className = 'tugbig count';
        if (lastBeep !== n) { lastBeep = n; sfx.tick(); }
        bar.set(null);
      } else if (now < m.endAt) {
        if (lastBeep !== 0) { lastBeep = 0; sfx.go(); }
        big.textContent = 'PULL!';
        big.className = 'tugbig go';
        bar.set(() => (m.endAt - srvNow()) / m.roundMs);
      }
    }
    show('game', el, (st) => {
      const m = st.mini;
      const myPos = st.seat === 0 ? m.pos : -m.pos;
      knot.style.left = `${50 - (myPos / m.winPos) * 46}%`;
      st0.update(st, null);
      myAv.replaceChildren(avatar(st.players[st.seat].avatar, 34));
      oppAv.replaceChildren(avatar(st.players[1 - st.seat].avatar, 34));
      if (m.round !== lastRound) { lastRound = m.round; mine = 0; pendingTaps = 0; count.textContent = '0'; lastBeep = null; }
      turnbar.textContent = `Round ${m.round} of ${m.rounds}  -  first to ${m.firstTo} wins`;
      const now = srvNow();
      if (now < m.startAt && m.last) {
        const w = m.last.winner;
        sub.textContent = w === null ? 'Last round: a tie!' : w === st.seat ? 'You won the last round!' : `${st.players[w].nickname} won the last round.`;
        sub.className = `tugsub sub ${w === st.seat ? 'ok' : w === null ? '' : 'bad'}`;
      } else { sub.textContent = 'Tap as fast as you can!'; sub.className = 'tugsub sub'; }
      btn.disabled = st.phase !== 'playing';
      paintCountdown();
    });
  }

  // ---------------------------------------------------------------- Draw and Guess
  function screenDraw() {
    const canvas = h('canvas', { class: 'drawcanvas', 'aria-label': 'Drawing canvas' });
    const c2 = canvas.getContext('2d');
    const reveal = h('div', { class: 'drawreveal', hidden: true });
    const turnbar = h('div', { class: 'turnbar' });
    const shape = h('div', { class: 'dshape', 'aria-label': 'Word shape' });
    const bar = timerBar();
    const tools = h('div', { class: 'drawtools' });
    const guessBox = h('form', { class: 'guessform' });
    const wrong = h('div', { class: 'wrongchips', 'aria-label': 'Wrong guesses' });
    const guessInput = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'send', placeholder: 'Type your guess…', 'aria-label': 'Your guess', maxlength: 40 });
    const guessBtn = h('button', { class: 'btn primary', type: 'submit' }, icon('send'), 'Guess');
    guessBox.append(guessInput, guessBtn);
    guessBox.onsubmit = (e) => { e.preventDefault(); const t = guessInput.value.trim(); if (!t) return; if (send({ t: 'mg', a: 'guess', text: t })) guessInput.value = ''; };
    const st0 = strip((seat, st) => [h('span', {}, 'Score '), h('b', {}, String(st.mini.scores[seat])), st.mini.drawer === seat ? h('span', { class: 'chip on' }, 'Drawing') : '']);

    // Hint: the guesser asks, the drawer decides what to give (a typed clue, or one revealed letter). One per word.
    const hintLine = h('div', { class: 'hintbox', hidden: true, role: 'status' });
    const hintAskLbl = h('span', {}, 'Ask for a hint');
    const hintAsk = h('button', { class: 'btn small ghost', type: 'button', onclick: () => mg('hint_ask') }, icon('lightbulb'), hintAskLbl);
    const hintIn = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'send', placeholder: 'Type a hint (not the word!)', 'aria-label': 'Your hint', maxlength: 40 });
    const hintWho = h('div', { class: 'hintwho' });
    const sendHint = () => { const t = hintIn.value.trim(); if (!t) { toast('Type a hint first, or reveal a letter.', 'warn'); return; } if (send({ t: 'mg', a: 'hint_give', text: t })) hintIn.value = ''; };
    const hintReq = h('form', { class: 'card hintreq', hidden: true, onsubmit: (e) => { e.preventDefault(); sendHint(); } },
      hintWho, hintIn,
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn small primary', type: 'submit' }, icon('send'), 'Send hint'),
        h('button', { class: 'btn small', type: 'button', onclick: () => mg('hint_give', { letter: true }) }, 'Reveal a letter'),
        h('button', { class: 'btn small ghost', type: 'button', onclick: () => mg('hint_decline') }, 'Not now')));

    let strokes = [];            // local copy of the drawing: {id,c,w,pts}
    let color = 0, width = 1;
    let cur = null, buf = [], lastRound = 0, sig = '', size = 0;
    const isDrawer = () => S.st?.mini?.drawer === S.st?.seat && S.st?.mini?.stage === 'draw' && S.st.phase === 'playing';

    function paintSeg(s, from) {
      const pts = s.pts, n = pts.length / 2;
      c2.lineCap = 'round'; c2.lineJoin = 'round';
      c2.strokeStyle = c2.fillStyle = DRAW_COLORS[s.c];
      c2.lineWidth = Math.max(1, (DRAW_WIDTHS[s.w] * size) / 1000);
      const k = size / 1000;
      if (n === 1) { c2.beginPath(); c2.arc(pts[0] * k, pts[1] * k, c2.lineWidth / 2, 0, Math.PI * 2); c2.fill(); return; }
      c2.beginPath();
      const start = Math.max(0, from - 1);
      c2.moveTo(pts[start * 2] * k, pts[start * 2 + 1] * k);
      for (let i = start + 1; i < n; i++) c2.lineTo(pts[i * 2] * k, pts[i * 2 + 1] * k);
      c2.stroke();
    }
    function redraw() {
      c2.fillStyle = DRAW_COLORS[6];
      c2.fillRect(0, 0, canvas.width, canvas.height);
      for (const s of strokes) paintSeg(s, 0);
    }
    function fit() {
      const r = canvas.getBoundingClientRect();
      if (!r.width) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const px = Math.round(r.width * dpr);
      if (canvas.width !== px) { canvas.width = px; canvas.height = px; size = px; c2.setTransform(1, 0, 0, 1, 0, 0); redraw(); }
    }
    new ResizeObserver(fit).observe(canvas);

    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return [Math.max(0, Math.min(1000, Math.round(((e.clientX - r.left) / r.width) * 1000))), Math.max(0, Math.min(1000, Math.round(((e.clientY - r.top) / r.height) * 1000)))];
    };
    function flush() {
      if (!cur || buf.length < 2) return;
      send({ t: 'mg', a: 'stroke', id: cur.id, c: cur.c, w: cur.w, pts: buf.splice(0, 160) });
      if (buf.length) flush();
    }
    canvas.addEventListener('pointerdown', (e) => {
      if (!isDrawer()) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      cur = { id: Math.random().toString(36).slice(2, 10), c: color, w: width, pts: [x, y] };
      strokes.push(cur); buf = [x, y];
      paintSeg(cur, 0);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!cur) return;
      e.preventDefault();
      const [x, y] = pos(e);
      const n = cur.pts.length;
      if (Math.abs(x - cur.pts[n - 2]) + Math.abs(y - cur.pts[n - 1]) < 4) return;
      cur.pts.push(x, y); buf.push(x, y);
      paintSeg(cur, n / 2); // n/2 = number of points BEFORE this one, so the new segment starts at the previous point
      if (buf.length >= 140) flush();
    });
    const end = () => { if (cur) { flush(); cur = null; buf = []; } };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    every(canvas, 120, flush);

    // incoming drawing data for the guesser
    S.onDrawMsg = (m) => {
      if (m.ev === 'stroke') {
        let s = strokes.find((x) => x.id === m.id);
        const from = s ? s.pts.length / 2 : 0;
        if (!s) { s = { id: m.id, c: m.c, w: m.w, pts: [] }; strokes.push(s); }
        s.pts.push(...m.pts);
        paintSeg(s, from);
      } else if (m.ev === 'clear') { strokes = []; redraw(); }
      else if (m.ev === 'undo') { strokes.pop(); redraw(); }
    };

    const colorBtns = DRAW_COLORS.map((col, i) => h('button', { class: `swatch${i === 6 ? ' eraser' : ''}`, type: 'button', 'aria-label': i === 6 ? 'Eraser' : `Colour ${i + 1}`, 'aria-pressed': String(i === color), style: i === 6 ? '' : `background:${col}`, onclick: () => { color = i; paintTools(); } }, i === 6 ? icon('x') : null));
    const sizeBtns = DRAW_WIDTHS.map((w, i) => h('button', { class: 'sizebtn', type: 'button', 'aria-label': `Brush size ${i + 1}`, 'aria-pressed': String(i === width), onclick: () => { width = i; paintTools(); } }, h('i', { style: `width:${6 + i * 5}px;height:${6 + i * 5}px` })));
    const undoBtn = h('button', { class: 'btn small icon', type: 'button', 'aria-label': 'Undo', onclick: () => { const g = strokes.pop(); if (g) { redraw(); mg('undo'); } } }, icon('undo'));
    const clearBtn = h('button', { class: 'btn small icon', type: 'button', 'aria-label': 'Clear canvas', onclick: () => { strokes = []; redraw(); mg('clear'); } }, icon('trash'));
    const skipBtn = h('button', { class: 'btn small', type: 'button', onclick: () => mg('skip') }, icon('skip-forward'), 'New word');
    tools.append(h('div', { class: 'swatches' }, ...colorBtns), h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap;justify-content:space-between' }, h('div', { class: 'sizes' }, ...sizeBtns), h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, undoBtn, clearBtn, skipBtn)));
    function paintTools() {
      colorBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === color)));
      sizeBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === width)));
    }

    const el = h('div', { class: 'stack game draw' }, st0.el, turnbar,
      h('div', { class: 'canvaswrap' }, canvas, reveal),
      h('div', { class: 'drawinfo' }, shape, bar.el), hintLine, hintReq, tools, guessBox, hintAsk, wrong);
    let lastStage = null;
    show('game', el, (st) => {
      const m = st.mini;
      const drawer = m.drawer === st.seat;
      const drawing = m.stage === 'draw' && st.phase === 'playing';
      st0.update(st, m.drawer);
      if (m.round !== lastRound) { lastRound = m.round; strokes = []; sig = ''; cur = null; buf = []; guessInput.value = ''; }
      // The guesser always follows the server. The drawer keeps their local strokes (they are ahead of the server by a few ms)
      // and only takes the server copy when starting from nothing (reconnect).
      const srvSig = `${m.strokes.length}:${m.strokes.reduce((a, s) => a + s.pts.length, 0)}`;
      if (!drawer && srvSig !== sig) { strokes = m.strokes.map((s) => ({ ...s, pts: [...s.pts] })); sig = srvSig; fit(); redraw(); }
      else if (drawer && !strokes.length && m.strokes.length) { strokes = m.strokes.map((s) => ({ ...s, pts: [...s.pts] })); fit(); redraw(); }
      turnbar.className = `turnbar ${drawing && drawer ? 'mine' : 'theirs'}`;
      turnbar.textContent = m.stage === 'reveal' ? 'Round over!' : drawer ? `Draw this: ${String(m.word).toUpperCase()}` : `${st.players[m.drawer].nickname} is drawing - guess it!`;
      shape.replaceChildren(...(drawer || m.stage === 'reveal' ? [...String(m.word)] : [...m.shape]).map((ch) => (ch === ' ' ? h('span', { class: 'gap' }) : h('span', { class: `slot${ch === '_' ? '' : ' fill'}` }, ch === '_' ? '' : ch.toUpperCase()))));
      shape.hidden = drawer && m.stage === 'draw';
      tools.hidden = !(drawer && drawing);
      skipBtn.disabled = m.skipUsed;
      guessBox.hidden = drawer || !drawing;
      wrong.replaceChildren(...m.guesses.slice(-6).map((g) => h('span', { class: 'chip' }, g.text)));
      wrong.hidden = !m.guesses.length || m.stage === 'reveal';
      const hs = m.hint?.status || 'none';
      hintAsk.hidden = drawer || !drawing;
      hintAsk.disabled = hs !== 'none';
      hintAskLbl.textContent = hs === 'none' ? `Ask for a hint (-${m.hintPenalty ?? 20} pts)` : hs === 'asked' ? 'Hint requested… waiting' : 'Hint used';
      hintReq.hidden = !(drawer && drawing && hs === 'asked');
      hintWho.textContent = `${st.players[1 - st.seat].nickname} wants a hint. What will you give?`;
      hintLine.hidden = !(drawing && hs === 'given');
      if (!hintLine.hidden) {
        hintLine.replaceChildren(h('span', { class: 'sub' }, 'Hint'),
          h('b', { class: 'hintword' }, m.hint.text ? m.hint.text : drawer ? 'You revealed a letter.' : 'One letter is revealed in the word above.'));
      }
      canvas.classList.toggle('canedit', drawer && drawing);
      reveal.hidden = m.stage !== 'reveal' || !m.last;
      if (!reveal.hidden) {
        const gain = m.last.gain[st.seat];
        reveal.replaceChildren(
          h('div', { class: 'sub' }, m.last.solved ? 'Guessed it!' : 'Time is up'),
          h('div', { class: 'revword' }, String(m.last.word).toUpperCase()),
          h('div', { class: gain ? 'ok' : 'sub' }, gain ? `+${gain} points for you` : 'No points this round'));
      }
      if (m.stage === 'draw') bar.set(() => (m.endAt - srvNow()) / m.roundMs); else bar.set(null);
      if (m.stage === 'draw' && !drawer && lastStage !== 'draw') setTimeout(() => guessInput.focus({ preventScroll: true }), 80);
      if (drawing && drawer && hs === 'asked' && document.activeElement !== hintIn) setTimeout(() => { if (!hintReq.hidden && document.activeElement?.tagName !== 'INPUT') hintIn.focus({ preventScroll: true }); }, 60);
      lastStage = m.stage;
      fit();
    });
  }

  // ---------------------------------------------------------------- Tic-Tac-Toe
  function screenTicTacToe() {
    const mark = (v) => (v === 1 ? 'X' : v === 2 ? 'O' : '');
    const cells = Array.from({ length: 9 }, (_, i) => h('button', { class: 'tcell', type: 'button', 'aria-label': `Square ${i + 1}`, onclick: () => place(i) }));
    const board = h('div', { class: 'tttboard', role: 'group', 'aria-label': 'Tic-tac-toe board' }, ...cells);
    const turnbar = h('div', { class: 'turnbar' });
    const roundLine = h('div', { class: 'sub center' });
    const st0 = strip((seat, st) => [h('span', { class: `tmark m${seat}` }, seat === 0 ? 'X' : 'O'), h('span', {}, ' Rounds '), pips(st.mini.wins[seat])]);
    function place(i) {
      const st = S.st, m = st?.mini;
      if (!st || st.phase !== 'playing' || m.stage !== 'play' || st.turn !== st.seat || m.board[i] !== 0) return;
      sfx.drop();
      mg('place', { cell: i });
    }
    const el = h('div', { class: 'stack game ttt' }, st0.el, turnbar, board, roundLine);
    show('game', el, (st) => {
      const m = st.mini;
      const playing = st.phase === 'playing' && m.stage === 'play';
      const myTurn = playing && st.turn === st.seat;
      const opp = st.players[1 - st.seat].nickname;
      st0.update(st, playing ? st.turn : null);
      const win = new Set(m.win || []);
      cells.forEach((c, i) => {
        const v = m.board[i], was = c.dataset.v;
        c.dataset.v = String(v);
        c.textContent = mark(v);
        c.className = `tcell${v ? ` x${v}` : ''}${win.has(i) ? ' win' : ''}${v && was !== String(v) && was !== undefined ? ' pop' : ''}`;
        c.disabled = !myTurn || v !== 0;
      });
      if (m.stage === 'between') {
        const w = m.last?.winner;
        turnbar.className = `turnbar ${w === st.seat ? 'mine' : 'theirs'}`;
        turnbar.textContent = `${w === null ? 'This round is a draw.' : w === st.seat ? 'You won the round!' : `${opp} won the round.`} Next round starting…`;
      } else {
        turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
        turnbar.textContent = myTurn ? `Your turn - place your ${st.seat === 0 ? 'X' : 'O'}` : `Waiting for ${opp}…`;
      }
      roundLine.textContent = `You are ${st.seat === 0 ? 'X' : 'O'}  -  Round ${m.round} of ${m.rounds}  -  first to ${m.firstTo} wins`;
    });
  }

  // ---------------------------------------------------------------- Minesweeper Duel
  function screenMines() {
    const COLS = 6, ROWS = 6;
    const refs = Array.from({ length: COLS * ROWS }, (_, i) => {
      const em = h('span', { class: 'mem' }), nm = h('span', { class: 'mnm' }), num = h('span', { class: 'mnum' });
      const btn = h('button', { class: 'mcell closed', type: 'button', 'aria-label': `Box ${i + 1}`, onclick: () => openBox(i) }, em, nm, num);
      return { btn, em, nm, num };
    });
    const board = h('div', { class: 'minesboard', role: 'group', 'aria-label': 'Minesweeper boxes' }, ...refs.map((r) => r.btn));
    const turnbar = h('div', { class: 'turnbar' });
    const info = h('div', { class: 'minesinfo', role: 'status' });
    const legend = h('div', { class: 'sub center' });
    const st0 = strip((seat, st) => [h('span', { class: `disc p${seat}` }), h('span', {}, `${st.mini.cells.filter((c) => c && !c.b && c.by === seat).length} safe boxes`)]);
    function openBox(i) {
      const st = S.st, m = st?.mini;
      if (!st || st.phase !== 'playing' || st.turn !== st.seat || m.cells[i]) return;
      sfx.drop();
      mg('open', { cell: i });
    }
    const el = h('div', { class: 'stack game mines' }, st0.el, turnbar, board, info, legend);
    show('game', el, (st) => {
      const m = st.mini;
      const myTurn = st.phase === 'playing' && st.turn === st.seat;
      st0.update(st, st.phase === 'playing' ? st.turn : null);
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = myTurn ? 'Your turn - open a box!' : `Waiting for ${st.players[1 - st.seat].nickname}…`;
      m.cells.forEach((c, i) => {
        const r = refs[i];
        if (!c) { r.btn.className = 'mcell closed'; r.em.textContent = '📦'; r.nm.textContent = ''; r.num.textContent = ''; r.btn.disabled = !myTurn; return; }
        r.btn.className = `mcell open${c.b ? ' bomb' : ''}${c.shown ? ' shown' : ''}${c.by === 0 ? ' by0' : c.by === 1 ? ' by1' : ''}${i === m.last ? ' last' : ''}`;
        r.em.textContent = c.e;
        r.nm.textContent = c.t;
        r.num.textContent = !c.b && c.n ? String(c.n) : '';
        r.num.className = `mnum n${Math.min(c.n || 0, 4)}`;
        r.btn.disabled = true;
      });
      const lc = m.last != null ? m.cells[m.last] : null;
      info.textContent = lc ? `${lc.e} ${lc.t}: ${lc.b ? 'BOMB!' : lc.n ? `${lc.n} bomb${lc.n > 1 ? 's' : ''} hiding next to it` : 'no bombs next to it'}` : 'The first box is always safe.';
      legend.textContent = `${m.opened} of ${m.safe} safe boxes open  -  ${m.bombs} bombs hiding  -  a number = bombs around that box`;
    });
  }

  // ---------------------------------------------------------------- Emoji Quiz
  function screenQuiz() {
    const roundLine = h('div', { class: 'sub' });
    const emoji = h('div', { class: 'quizemoji', 'aria-live': 'polite' });
    const count = h('div', { class: 'quizcount', hidden: true });
    const shape = h('div', { class: 'dshape', 'aria-label': 'Answer shape' });
    const clue = h('div', { class: 'quizclue sub' });
    const bar = timerBar();
    const reveal = h('div', { class: 'quizreveal', hidden: true });
    const wrong = h('div', { class: 'wrongchips', 'aria-label': 'Wrong answers' });
    const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'send', placeholder: 'Type your answer…', 'aria-label': 'Your answer', maxlength: 40 });
    const btn = h('button', { class: 'btn primary', type: 'submit' }, icon('send'), 'Answer');
    const form = h('form', { class: 'guessform' }, input, btn);
    form.onsubmit = (e) => { e.preventDefault(); const t = input.value.trim(); if (!t) return; if (send({ t: 'mg', a: 'answer', text: t })) input.value = ''; input.focus({ preventScroll: true }); };
    const st0 = strip((seat, st) => [h('span', {}, 'Points '), h('b', {}, String(st.mini.scores[seat]))]);
    let lastRound = 0, lastBeep = null, lastFocus = 0;
    const paintStart = () => { // the emoji stays hidden until the 3-2-1 is over; the server ignores early answers anyway
      const m = S.st?.mini;
      if (!m || S.st.phase !== 'playing') return;
      const left = m.startAt - srvNow();
      const wait = m.stage === 'ask' && left > 0;
      emoji.textContent = wait ? '❔' : m.e;
      count.hidden = !(wait && m.round === 1);
      if (!count.hidden) {
        const n = Math.ceil(left / 1000);
        count.textContent = String(n);
        if (lastBeep !== n) { lastBeep = n; sfx.tick(); }
      }
    };
    every(roundLine, 100, paintStart);
    const el = h('div', { class: 'stack game quiz' }, st0.el,
      h('div', { class: 'card quizcard' }, roundLine, emoji, shape, clue, bar.el, reveal, count),
      form, wrong);
    show('game', el, (st) => {
      const m = st.mini;
      const asking = m.stage === 'ask' && st.phase === 'playing';
      st0.update(st, null);
      if (m.round !== lastRound) { lastRound = m.round; input.value = ''; lastBeep = null; }
      roundLine.textContent = `Question ${m.round} of ${m.rounds}`;
      shape.replaceChildren(...[...(m.answer || m.shape)].map((ch) => (ch === ' ' ? h('span', { class: 'gap' }) : h('span', { class: `slot${ch === '_' ? '' : ' fill'}` }, ch === '_' ? '' : ch.toUpperCase()))));
      clue.textContent = m.stage === 'reveal' ? '' : m.clue ? `Clue: ${m.clue}` : 'A written clue appears in a few seconds…';
      input.disabled = !asking; btn.disabled = !asking;
      wrong.replaceChildren(...m.wrong.slice(-6).map((g) => h('span', { class: 'chip' }, `${g.seat === st.seat ? 'You' : st.players[g.seat].nickname}: ${g.text}`)));
      wrong.hidden = !m.wrong.length || m.stage === 'reveal';
      reveal.hidden = m.stage !== 'reveal' || !m.last;
      if (!reveal.hidden) {
        const w = m.last.winner;
        reveal.replaceChildren(
          h('div', { class: w === st.seat ? 'ok' : 'sub' }, w === null ? 'Time is up!' : w === st.seat ? 'You got it first! +1' : `${st.players[w].nickname} got it first.`),
          h('div', { class: 'revword' }, String(m.last.name).toUpperCase()));
      }
      bar.set(asking && srvNow() >= m.startAt ? () => (m.endAt - srvNow()) / m.roundMs : null);
      paintStart();
      if (asking && m.round !== lastFocus) { lastFocus = m.round; setTimeout(() => { if (!input.disabled && document.activeElement?.tagName !== 'INPUT') input.focus({ preventScroll: true }); }, 80); }
    });
  }

  // ---------------------------------------------------------------- result screen (all mini games)
  function screenMiniResult() {
    const el = h('div', { class: 'stack' });
    show('result', el, (st) => {
      const me = st.seat, opp = 1 - st.seat, r = st.result, m = st.mini;
      const win = r.winner === me, draw = r.winner === null;
      const rows = {
        connect4: [['Discs dropped', r.players[me].attempts, r.players[opp].attempts]],
        chain: [['Words played', r.players[me].correct, r.players[opp].correct]],
        tug: [['Rounds won', m.wins?.[me], m.wins?.[opp]], ['Total taps', r.players[me].attempts, r.players[opp].attempts]],
        draw: [['Points', m.scores?.[me], m.scores?.[opp]], ['Guesses made', r.players[me].attempts, r.players[opp].attempts]],
        mines: [['Boxes opened', r.players[me].attempts, r.players[opp].attempts]],
        tictactoe: [['Rounds won', m.wins?.[me], m.wins?.[opp]], ['Moves', r.players[me].attempts, r.players[opp].attempts]],
        quiz: [['Points', m.scores?.[me], m.scores?.[opp]], ['Wrong answers', r.players[me].wrong, r.players[opp].wrong]],
      }[st.game] || [];
      const me_ = st.players[me], opp_ = st.players[opp];
      const meAgain = me_.playAgain;
      const confetti = win ? h('div', { class: 'confetti' }, ...Array.from({ length: 36 }, (_, i) => h('i', { style: `left:${(i * 29) % 100}%;background:${['#ff4d7a', '#ff8a4c', '#fbbf24', '#34d399', '#ffffff'][i % 5]};animation-duration:${2.4 + (i % 5) * 0.5}s;animation-delay:${(i % 7) * 0.12}s` }))) : null;
      el.replaceChildren(...[
        h('div', { class: `card winner ${win ? 'win' : 'lose'}` }, confetti,
          h('div', { class: 'trophy' }, icon(win ? 'trophy' : draw ? 'users' : 'flag')),
          h('h1', {}, draw ? 'It’s a draw!' : win ? 'You won!' : `${st.players[r.winner].nickname} wins!`),
          h('div', { class: 'sub' }, `${GAME_META[st.game].name}${r.durationSeconds != null ? ` · ${fmtTime(r.durationSeconds)}` : ''}`),
          r.summary ? h('div', { class: 'sub', style: 'margin-top:6px' }, r.summary) : null),
        rows.length ? h('div', { class: 'card stack' }, h('div', { class: 'cmp' },
          h('div', { class: 'head' }, avatar(me_.avatar, 40), h('span', {}, 'You')), h('div', {}), h('div', { class: 'head' }, avatar(opp_.avatar, 40), h('span', {}, opp_.nickname)),
          ...rows.flatMap(([label, a, b]) => [h('div', { class: 'val' }, String(a ?? 0)), h('div', { class: 'lab' }, label), h('div', { class: 'val' }, String(b ?? 0))]))) : null,
        opp_.playAgain && !meAgain ? h('div', { class: 'note center' }, `${opp_.nickname} wants a rematch!`) : null,
        h('div', { class: 'row' },
          h('button', { class: 'btn primary grow', disabled: meAgain || !opp_.connected, onclick: () => send({ t: 'play_again' }) }, icon('refresh'), meAgain ? `Waiting for ${opp_.nickname}…` : 'Play again'),
          h('button', { class: 'btn grow', onclick: () => leaveRoom() }, icon('home'), 'Return home')),
        feedbackCard(me_.nickname)].filter(Boolean));
    });
  }

  // ---------------------------------------------------------------- events
  function onEvent(ev, st) {
    switch (ev.kind) {
      case 'drop': if (st && ev.seat !== st.seat) sfx.drop(); break;
      case 'word': if (st && ev.seat !== st.seat) sfx.correct(); else sfx.hint(); break;
      case 'timeout': sfx.wrong(); break;
      case 'round': {
        const w = ev.winner;
        if (w === null) toast('Round tied!', 'warn');
        else if (st && w === st.seat) { sfx.correct(); toast('You won the round!', 'good'); }
        else { sfx.wrong(); toast('You lost the round.', 'warn'); }
        break;
      }
      case 'reveal': (ev.solved ? sfx.correct : sfx.wrong)(); toast(ev.solved ? `Guessed it: ${String(ev.word).toUpperCase()}` : `Time is up! It was ${String(ev.word).toUpperCase()}`, ev.solved ? 'good' : 'warn', 3500); break;
      case 'wrong_guess': if (st && ev.seat !== st.seat) sfx.chat(); break;
      case 'round_start': sfx.start(); break;
      case 'skipped': toast('New word picked.', 'good'); break;
      case 'place': if (st && ev.seat !== st.seat) sfx.drop(); break;
      case 'open':
        if (ev.bomb) { sfx.wrong(); toast(`💥 ${ev.name}!`, 'warn', 3500); }
        else if (st && ev.seat !== st.seat) sfx.drop();
        break;
      case 'qresult':
        if (!st) break;
        if (ev.winner === null) { sfx.wrong(); toast(`Time is up! It was ${String(ev.name).toUpperCase()}`, 'warn', 3000); }
        else if (ev.winner === st.seat) { sfx.correct(); toast('You got it first! +1', 'good', 2500); }
        else { sfx.wrong(); toast(`${st.players[ev.winner].nickname} got it first: ${String(ev.name).toUpperCase()}`, 'warn', 3000); }
        break;
      case 'wrong_answer': if (st && ev.seat !== st.seat) sfx.chat(); break;
      case 'clue': sfx.hint(); break;
      case 'hint_asked': if (st && ev.seat !== st.seat) { sfx.hint(); toast('Your friend wants a hint!', 'warn', 3500); } break;
      case 'hint_given': if (st && ev.seat !== st.seat) { sfx.hint(); toast('Hint received!', 'good'); } break;
      case 'hint_declined': if (st && ev.seat !== st.seat) toast('Hint not given this time. You can ask again.', 'warn'); break;
      case 'chain_hint': if (st && ev.seat !== st.seat) toast('Your friend used a hint.', 'warn'); else sfx.hint(); break;
      default: break;
    }
  }

  return { screens: { tug: screenTug, chain: screenChain, draw: screenDraw, connect4: screenConnect4, mines: screenMines, tictactoe: screenTicTacToe, quiz: screenQuiz }, result: screenMiniResult, onEvent };
}
