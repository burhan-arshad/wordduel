// Client side of the mini games. The server decides everything; these screens only send intents ({t:'mg', a:...})
// and render the personalised view the server sends in `st.mini`.
import { h, icon } from './ui.js';

export const GAME_META = {
  wordduel: {
    id: 'wordduel', name: 'WordDuel', tag: 'Word', icon: 'type', tagline: 'Guess the secret word of the player next to you, letter by letter.',
    rules: ['Each player secretly picks a word.', 'Take turns guessing one letter of the word you are aiming at. With 2 players that is your opponent; with 3 or 4 players it is the player who plays right after you, so the words form a circle.', 'Ask the owner of that word for hints. They decide what to give you.', 'The first player to uncover a whole word wins.'],
  },
  tug: {
    id: 'tug', name: 'Tug of War', tag: 'Quick', icon: 'tug', tagline: 'Tap faster than the others and drag the rope over.',
    rules: ['Best of 3 rounds, each lasts 12 seconds.', 'Tap the big button as fast as you can. The rope is long, so it takes a LOT of taps to drag it over.', 'Pull the rope to your side, or be ahead when time runs out, to win the round. With 3 or 4 players everybody pulls for themselves: get far ahead of the best of the others.', 'First to win 2 rounds wins the match.'],
  },
  chain: {
    id: 'chain', name: 'Word Chain', tag: 'Word', icon: 'link', tagline: 'Each word starts with the last letter of the one before.',
    rules: ['You get a starting letter. Take turns typing a word that starts with it.', 'The next player’s word must start with the last letter of yours.', 'No repeats, at least 3 letters. You get plenty of time, but it slowly gets shorter.', 'Stuck? Use a hint (2 per game) for any letter. Run out of time and you lose. With 3 or 4 players you are knocked out and the others play on; the last one in wins.'],
  },
  draw: {
    id: 'draw', name: 'Draw & Guess', tag: 'Party', icon: 'pencil', tagline: 'One draws a secret word, everybody else guesses it.',
    rules: ['Everybody draws twice (4 rounds with 2 players, 6 with 3, 8 with 4).', 'The drawer sees a secret word and draws it, with no letters or numbers.', 'The guesser types guesses. Faster guesses score more.', 'Stuck? Ask the drawer for a hint (1 per word, a little less score for whoever solves it).', 'Most points after 4 rounds wins.'],
  },
  connect4: {
    id: 'connect4', name: 'Connect Four', tag: 'Board', icon: 'grid', tagline: 'Drop discs and get four in a row.',
    rules: ['Take turns dropping a disc into one of the columns (the board gets bigger with 3 or 4 players).', 'Discs fall to the lowest free spot.', 'Connect four of your discs in a row, a column or a diagonal.', 'If the board fills up, it is a draw.'],
  },
  mines: {
    id: 'mines', name: 'Minesweeper Duel', tag: 'Student', icon: 'bomb', tagline: 'Open boxes of student life. Do not open the Surprise Test!',
    rules: ['A grid of boxes. Each one hides a student thing: Pen, Notes, Chai, Samosa, Calculator, Bus Pass...', 'Take turns opening one box each.', 'Some boxes hide a bomb like Surprise Test or Load Shedding. Whoever opens a bomb loses! With 3 or 4 players you are out and the others play on; the last one standing wins.', 'A number on a safe box tells how many bombs hide in the boxes around it. Use it to stay safe.', 'The first box is always safe.'],
  },
  tictactoe: {
    id: 'tictactoe', name: 'Tic-Tac-Toe', tag: 'Classic', icon: 'hash', tagline: 'Three in a row wins. Best of 3 rounds.',
    rules: ['Players take turns marking a square (X, O, then ▲ and ■ for 3 and 4 players).', 'Get three in a row, a column or a diagonal to win the round.', '2 players: classic 3x3, best of 3. 3 players: 4x4 board. 4 players: 5x5 board. With 3 or 4 players everybody starts one round and the most round wins takes the match.', 'The player who starts switches every round.'],
  },
  quiz: {
    id: 'quiz', name: 'Emoji Quiz', tag: 'Student', icon: 'help-circle', tagline: 'Guess the student thing from the emoji. Fastest wins!',
    rules: ['10 questions about student life: Calculator, Bus, Canteen, Chai...', 'An emoji is shown. A written clue appears after 10 seconds.', 'You all type at the same time. The first correct answer scores the point.', 'Wrong answers cost nothing, so keep trying. Most points wins.'],
  },
  memory: {
    id: 'memory', name: 'Memory Match', tag: 'Classic', icon: 'grid', tagline: 'Flip two cards, find the pairs. Remember where they are!',
    rules: ['All the cards start face down. On your turn flip two cards.', 'If they match, you keep the pair and play again. If not, both turn back and the next player goes.', 'Remember what everybody flipped! The board gets bigger with 3 or 4 players.', 'The player with the most pairs wins.'],
  },
  scramble: {
    id: 'scramble', name: 'Word Scramble', tag: 'Words', icon: 'shuffle', tagline: 'Unscramble the mixed up letters before the others do.',
    rules: ['10 words with their letters mixed up. The category is shown at once.', 'The first letter appears after 12 seconds.', 'You all type at the same time. The first correct answer scores the point. Another real word made of the same letters counts too.', 'Wrong answers cost nothing, so keep trying. Most points wins.'],
  },
  charades: {
    id: 'charades', name: 'Emoji Charades', tag: 'Party', icon: 'smile', tagline: 'Describe a secret phrase using only emoji. Others guess!',
    rules: ['One player gets a secret phrase and can only use emoji (up to 10) to describe it.', 'Everybody else guesses. The category and the number of letters are shown.', 'The faster the guess, the more points for the guesser and the describer.', 'Everybody describes twice. Most points wins.'],
  },
  typing: {
    id: 'typing', name: 'Typing Race', tag: 'CS', icon: 'keyboard', tagline: 'Type the code or sentence faster than everybody else.',
    rules: ['3 rounds. Everybody gets the same text (code lines, commands, quotes).', 'Type it exactly. Green is correct, red is a mistake you must fix.', 'Finish first for 5 points, then 3, 2 and 1. Pasting does not work.', 'The most points after 3 rounds wins.'],
  },
  wordle: {
    id: 'wordle', name: 'Word Guess', tag: 'CS', icon: 'type', tagline: 'Find the secret 5 letter word. Green, yellow, grey clues.',
    rules: ['A secret 5 letter word. You all guess at the same time, 6 guesses each, real words only.', 'Green = right letter, right place. Yellow = in the word, wrong place. Grey = not in the word.', 'You see your own letters, the others only see your colours.', 'The first to find the word wins the round (fewer guesses = more points). 5 rounds, most points wins.'],
  },
  codequiz: {
    id: 'codequiz', name: 'Code Quiz', tag: 'CS', icon: 'code', tagline: 'Guess the output of the code. Python, JS, C, Git and more.',
    rules: ['10 questions: what does this code print, plus CS trivia (binary, networks, algorithms, Git).', 'Tap the right answer first. Faster = more points.', 'A wrong answer locks you out of that question.', 'Most points wins.'],
  },
  bulls: {
    id: 'bulls', name: 'Crack the Code', tag: 'CS', icon: 'key', tagline: 'Find the hidden 4 digit code (Bulls and Cows).',
    rules: ['The computer hides a code of 4 different digits.', 'Take turns guessing. A bull = right digit in the right place. A cow = right digit in the wrong place.', 'Everybody sees every guess, so use the clues!', 'First to crack the code wins. Each player has 8 guesses.'],
  },
  npat: {
    id: 'npat', name: 'Name Place Animal Thing', tag: 'Classic', icon: 'list-checks', tagline: 'A letter, four boxes, 60 seconds. Be quick and be original!',
    rules: ['A letter is shown. Write a Name, a Place, an Animal and a Thing that start with it. Everybody writes at the same time.', 'When the first player presses STOP, the others have 10 seconds left.', 'Then everybody checks the answers and can REJECT fake ones (a majority of the others decides).', 'An answer nobody else wrote = 10 points. The same as somebody else = 5. 5 rounds, most points wins.'],
  },
  cricket: {
    id: 'cricket', name: 'Hand Cricket', tag: 'Classic', icon: 'target', tagline: 'Pick 1 to 6. Same number as the bowler and you are OUT!',
    rules: ['Everybody picks a number from 1 to 6 at the same time for every ball.', 'The batter scores the number they picked, unless ANY other player picked the same number: then the batter is OUT.', 'Everybody bats once, until out or 12 balls.', 'The highest score wins.'],
  },
  snakes: {
    id: 'snakes', name: 'Snakes & Ladders', tag: 'Classic', icon: 'trending-up', tagline: 'Roll the dice, climb the ladders, avoid the snakes!',
    rules: ['Take turns rolling the dice and move that many squares.', 'Land at the bottom of a ladder and you climb up. Land on a snake\'s head and you slide down.', 'You need the exact number to land on 100.', 'The first to reach 100 wins.'],
  },
  ludo: {
    id: 'ludo', name: 'Ludo', tag: 'Classic', icon: 'dice', tagline: 'Roll a 6 to leave home, capture the others, get all 4 tokens home.',
    rules: ['Each player has 4 tokens. You need a 6 to bring a token out of the yard.', 'Move a token by the number rolled. Landing on an opponent sends their token back to the yard (not on safe squares marked with a star).', 'A 6 gives another roll. Three 6s in a row lose the turn.', 'You need the exact number to reach the centre. The first player with all 4 tokens home wins.'],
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
  const SEAT_COLORS = ['Rose', 'Gold', 'Sky', 'Green'];
  const MARKS = ['X', 'O', '▲', '■'];
  const nick = (st, seat) => st.players[seat]?.nickname ?? 'Player';
  const turnName = (st) => (st.turn >= 0 ? nick(st, st.turn) : 'the others');
  const listNames = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
  /** One card per player with a one-line status each. `info(seat, st)` returns the little text under the name.
   *  2 players: the classic "you VS opponent" layout. 3 or 4 players: a compact card for everybody, in seat order. */
  function strip(info) {
    const el = h('div', { class: 'hud' });
    const card = (st, seat, cls) => {
      const p = st.players[seat];
      return h('div', { class: cls },
        h('div', { class: 'who' }, avatar(p.avatar, 26), h('span', { class: 'n' }, seat === st.seat ? `${p.nickname} (you)` : p.nickname)),
        h('div', { class: 'nums' }, info(seat, st), st.mini?.out?.[seat] ? h('span', { class: 'chip off' }, 'Out') : ''));
    };
    return {
      el,
      update(st, turnSeat) {
        const count = st.players.length;
        if (count === 2) {
          const opp = 1 - st.seat;
          el.className = 'hud';
          el.replaceChildren(card(st, st.seat, `hp me${turnSeat === st.seat ? ' turn' : ''}`), h('div', { class: 'vs' }, 'VS'), card(st, opp, `hp opp${turnSeat === opp ? ' turn' : ''}`));
        } else {
          el.className = `hud multi n${count}`;
          el.replaceChildren(...st.players.map((_, seat) => card(st, seat, `hp s${seat}${seat === st.seat ? ' me' : ''}${turnSeat === seat ? ' turn' : ''}${st.mini?.out?.[seat] ? ' out' : ''}`)));
        }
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
    let cols = [], dims = '';
    const board = h('div', { class: 'c4board', role: 'group', 'aria-label': 'Connect four board' });
    const turnbar = h('div', { class: 'turnbar' });
    const legend = h('div', { class: 'c4legend sub' });
    const st0 = strip((seat) => [h('span', { class: `disc p${seat}` }), h('span', {}, `${SEAT_COLORS[seat]} discs`)]);
    let lastSeen = null;
    function build(C, R) { // the board has 7x6, 8x7 or 9x7 squares depending on the number of players
      dims = `${C}x${R}`; cols = [];
      board.style.setProperty('--c4cols', String(C));
      board.replaceChildren(...Array.from({ length: C }, (_, c) => {
        const cells = Array.from({ length: R }, () => h('div', { class: 'c4cell' }));
        const btn = h('button', { class: 'c4col', type: 'button', 'aria-label': `Drop a disc in column ${c + 1}`, 'data-col': c, onclick: () => drop(c) }, ...cells);
        cols.push({ btn, cells });
        return btn;
      }));
    }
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
      const C = m.cols, R = m.rows;
      if (dims !== `${C}x${R}`) { build(C, R); lastSeen = null; }
      const myTurn = st.phase === 'playing' && st.turn === st.seat;
      st0.update(st, st.phase === 'playing' ? st.turn : null);
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = myTurn ? 'Your turn - pick a column!' : `Waiting for ${turnName(st)}…`;
      const win = new Set(m.win || []);
      for (let c = 0; c < C; c++) {
        const { btn, cells } = cols[c];
        btn.disabled = !myTurn || m.board[c] !== 0;
        for (let r = 0; r < R; r++) {
          const idx = r * C + c, v = m.board[idx];
          const cell = cells[r];
          const was = cell.dataset.v;
          cell.dataset.v = String(v);
          cell.className = `c4cell${v ? ` p${v - 1}` : ''}${win.has(idx) ? ' win' : ''}${idx === m.last ? ' last' : ''}`;
          if (v && was !== String(v) && lastSeen !== null) { cell.style.setProperty('--fall', String(r + 1)); cell.classList.add('fall'); }
        }
      }
      lastSeen = m.moves;
      legend.textContent = `${m.moves} of ${C * R} discs played`;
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
    const giveUp = h('button', { class: 'btn ghost small', type: 'button', onclick: () => { if (confirm(S.st.players.length === 2 ? 'Give up and let your friend win?' : 'Give up and leave the chain? The others play on.')) mg('giveup'); } }, icon('flag'), 'Give up');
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
      const oppName = turnName(st);
      const out = !!m.out?.[st.seat];
      st0.update(st, st.turn);
      need.textContent = m.need;
      needLbl.textContent = myTurn ? 'Your word starts with' : `${oppName}'s word starts with`;
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = out ? 'You are out. Watch the others finish!' : myTurn ? `Your turn - a word starting with ${m.need}` : `Waiting for ${oppName}…`;
      input.placeholder = `Starts with ${m.need}…`;
      input.disabled = !myTurn; go.disabled = !myTurn;
      list.replaceChildren(...[...m.words].reverse().map((x, i) => h('div', { class: `chainword s${x.seat} ${x.seat === st.seat ? 'me' : 'opp'}${i === 0 ? ' newest' : ''}`, title: st.players[x.seat]?.nickname },
        st.players.length > 2 && x.seat !== st.seat ? h('small', { class: 'by' }, st.players[x.seat].nickname) : '', h('span', {}, [...x.w].slice(0, -1).join('')), h('b', {}, x.w.slice(-1)))));
      if (!m.words.length) list.replaceChildren(h('div', { class: 'sub center' }, 'No words yet. Start the chain!'));
      if (m.count !== lastCount) { lastCount = m.count; input.value = ''; pending = null; err.textContent = ''; }
      if (myTurn && lastTurn !== true) setTimeout(() => { if (document.activeElement?.tagName !== 'INPUT') input.focus({ preventScroll: true }); }, 50);
      lastTurn = myTurn;
      bar.set(m.deadline ? () => (m.deadline - srvNow()) / m.limitMs : null);
      giveUp.hidden = st.phase !== 'playing' || out;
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
    const bars = h('div', { class: 'tugbars', hidden: true, role: 'img', 'aria-label': 'Tap counts' }); // 3 or 4 players: one bar each instead of the rope
    const ropeWrap = h('div', { class: 'ropewrap' }, myAv, rope, oppAv);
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
        ropeWrap, bars, big, sub, bar.el),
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
      const n = st.players.length;
      ropeWrap.hidden = n > 2;
      bars.hidden = n <= 2;
      if (n === 2) {
        bars.replaceChildren();
        const myPos = st.seat === 0 ? m.pos : -m.pos;
        knot.style.left = `${50 - (myPos / m.winPos) * 46}%`;
        myAv.replaceChildren(avatar(st.players[st.seat].avatar, 34));
        oppAv.replaceChildren(avatar(st.players[1 - st.seat].avatar, 34));
      } else {
        const scale = Math.max(m.winPos, ...m.taps);
        bars.replaceChildren(...st.players.map((p, i) => h('div', { class: `tugbar s${i}${i === st.seat ? ' me' : ''}` },
          avatar(p.avatar, 26),
          h('div', { class: 'tbtrack' }, h('i', { style: `width:${Math.min(100, (m.taps[i] / scale) * 100)}%` })),
          h('b', {}, String(m.taps[i])),
          h('span', { class: `lead ${m.lead[i] > 0 ? 'ok' : 'sub'}` }, m.lead[i] > 0 ? `+${m.lead[i]}` : String(m.lead[i])))));
      }
      st0.update(st, null);
      if (m.round !== lastRound) { lastRound = m.round; mine = 0; pendingTaps = 0; count.textContent = '0'; lastBeep = null; }
      turnbar.textContent = `Round ${m.round} of ${m.rounds}  -  first to ${m.firstTo} wins${st.players.length > 2 ? `  -  get ${m.winPos} taps ahead of the best` : ''}`;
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
    const catLine = h('div', { class: 'catline' });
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
      h('div', { class: 'drawinfo' }, catLine, shape, bar.el), hintLine, hintReq, tools, guessBox, hintAsk, wrong);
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
      wrong.replaceChildren(...m.guesses.slice(-6).map((g) => h('span', { class: 'chip' }, st.players.length > 2 ? `${nick(st, g.seat)}: ${g.text}` : g.text)));
      wrong.hidden = !m.guesses.length || m.stage === 'reveal';
      const hs = m.hint?.status || 'none';
      catLine.textContent = m.category ? `${m.hard ? '🔥 Hard' : 'Medium'}  ·  ${m.category}` : '';
      catLine.className = `catline${m.hard ? ' hard' : ''}`;
      hintAsk.hidden = drawer || !drawing;
      hintAsk.disabled = hs !== 'none';
      hintAskLbl.textContent = hs === 'none' ? `Ask for a hint (-${m.hintPenalty ?? 20} pts)` : hs === 'asked' ? (m.hint.by === st.seat ? 'Hint requested… waiting' : `${nick(st, m.hint.by)} asked for a hint`) : 'Hint used';
      hintReq.hidden = !(drawer && drawing && hs === 'asked');
      hintWho.textContent = `${m.hint?.by != null ? nick(st, m.hint.by) : 'Somebody'} wants a hint. What will you give?`;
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
          h('div', { class: 'sub' }, m.last.solved ? (m.last.by === st.seat ? 'You guessed it!' : `${nick(st, m.last.by)} guessed it!`) : 'Time is up'),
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
    let cells = [], dims = '';
    const board = h('div', { class: 'tttboard', role: 'group', 'aria-label': 'Tic-tac-toe board' });
    const turnbar = h('div', { class: 'turnbar' });
    const roundLine = h('div', { class: 'sub center' });
    const st0 = strip((seat, st) => [h('span', { class: `tmark m${seat}` }, MARKS[seat]), h('span', {}, ' Rounds '), st.mini.firstTo < 10 ? pips(st.mini.wins[seat]) : h('b', {}, String(st.mini.wins[seat]))]);
    function build(C, R) { // 3x3, 4x4 or 5x5 depending on the number of players
      dims = `${C}x${R}`;
      board.style.setProperty('--tcols', String(C));
      board.className = `tttboard c${C}`;
      cells = Array.from({ length: C * R }, (_, i) => h('button', { class: 'tcell', type: 'button', 'aria-label': `Square ${i + 1}`, onclick: () => place(i) }));
      board.replaceChildren(...cells);
    }
    function place(i) {
      const st = S.st, m = st?.mini;
      if (!st || st.phase !== 'playing' || m.stage !== 'play' || st.turn !== st.seat || m.board[i] !== 0) return;
      sfx.drop();
      mg('place', { cell: i });
    }
    const el = h('div', { class: 'stack game ttt' }, st0.el, turnbar, board, roundLine);
    show('game', el, (st) => {
      const m = st.mini;
      if (dims !== `${m.cols}x${m.rows}`) build(m.cols, m.rows);
      const playing = st.phase === 'playing' && m.stage === 'play';
      const myTurn = playing && st.turn === st.seat;
      st0.update(st, playing ? st.turn : null);
      const win = new Set(m.win || []);
      cells.forEach((c, i) => {
        const v = m.board[i], was = c.dataset.v;
        c.dataset.v = String(v);
        c.textContent = v ? MARKS[v - 1] : '';
        c.className = `tcell${v ? ` x${v}` : ''}${win.has(i) ? ' win' : ''}${v && was !== String(v) && was !== undefined ? ' pop' : ''}`;
        c.disabled = !myTurn || v !== 0;
      });
      if (m.stage === 'between') {
        const w = m.last?.winner;
        turnbar.className = `turnbar ${w === st.seat ? 'mine' : 'theirs'}`;
        turnbar.textContent = `${w === null ? 'This round is a draw.' : w === st.seat ? 'You won the round!' : `${nick(st, w)} won the round.`} Next round starting…`;
      } else {
        turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
        turnbar.textContent = myTurn ? `Your turn - place your ${MARKS[st.seat]}` : `Waiting for ${turnName(st)}…`;
      }
      roundLine.textContent = `You are ${MARKS[st.seat]}  -  Round ${m.round} of ${m.rounds}  -  ${m.firstTo < 10 ? `first to ${m.firstTo} wins` : 'most rounds won wins'}`;
    });
  }

  // ---------------------------------------------------------------- Minesweeper Duel
  function screenMines() {
    let refs = [], dims = '';
    const board = h('div', { class: 'minesboard', role: 'group', 'aria-label': 'Minesweeper boxes' });
    const turnbar = h('div', { class: 'turnbar' });
    const info = h('div', { class: 'minesinfo', role: 'status' });
    const legend = h('div', { class: 'sub center' });
    const st0 = strip((seat, st) => [h('span', { class: `disc p${seat}` }), h('span', {}, `${st.mini.cells.filter((c) => c && !c.b && c.by === seat).length} safe boxes`)]);
    function build(C, R) { // 6x6, 7x6 or 8x6 depending on the number of players
      dims = `${C}x${R}`;
      board.style.setProperty('--mcols', String(C));
      refs = Array.from({ length: C * R }, (_, i) => {
        const em = h('span', { class: 'mem' }), nm = h('span', { class: 'mnm' }), num = h('span', { class: 'mnum' });
        const btn = h('button', { class: 'mcell closed', type: 'button', 'aria-label': `Box ${i + 1}`, onclick: () => openBox(i) }, em, nm, num);
        return { btn, em, nm, num };
      });
      board.replaceChildren(...refs.map((r) => r.btn));
    }
    function openBox(i) {
      const st = S.st, m = st?.mini;
      if (!st || st.phase !== 'playing' || st.turn !== st.seat || m.cells[i]) return;
      sfx.drop();
      mg('open', { cell: i });
    }
    const el = h('div', { class: 'stack game mines' }, st0.el, turnbar, board, info, legend);
    show('game', el, (st) => {
      const m = st.mini;
      if (dims !== `${m.cols}x${m.rows}`) build(m.cols, m.rows);
      const out = !!m.out?.[st.seat];
      const myTurn = st.phase === 'playing' && st.turn === st.seat;
      st0.update(st, st.phase === 'playing' ? st.turn : null);
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = out ? 'You hit a bomb and are out. Watch the others!' : myTurn ? 'Your turn - open a box!' : `Waiting for ${turnName(st)}…`;
      m.cells.forEach((c, i) => {
        const r = refs[i];
        if (!c) { r.btn.className = 'mcell closed'; r.em.textContent = '📦'; r.nm.textContent = ''; r.num.textContent = ''; r.btn.disabled = !myTurn; return; }
        r.btn.className = `mcell open${c.b ? ' bomb' : ''}${c.shown ? ' shown' : ''}${c.by >= 0 && c.by != null ? ` by${c.by}` : ''}${i === m.last ? ' last' : ''}`;
        r.em.textContent = c.e;
        r.nm.textContent = c.t;
        r.num.textContent = !c.b && c.n ? String(c.n) : '';
        r.num.className = `mnum n${Math.min(c.n || 0, 4)}`;
        r.btn.disabled = true;
      });
      const lc = m.last != null ? m.cells[m.last] : null;
      info.textContent = lc ? `${nick(st, lc.by)}: ${lc.e} ${lc.t} - ${lc.b ? 'BOMB!' : lc.n ? `${lc.n} bomb${lc.n > 1 ? 's' : ''} hiding next to it` : 'no bombs next to it'}` : 'The first box is always safe.';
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
      wrong.replaceChildren(...m.wrong.slice(-6).map((g) => h('span', { class: 'chip' }, `${g.seat === st.seat ? 'You' : nick(st, g.seat)}: ${g.text}`)));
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

  // ---------------------------------------------------------------- Memory Match
  function screenMemory() {
    let refs = [], dims = '';
    const board = h('div', { class: 'memboard', role: 'group', 'aria-label': 'Memory cards' });
    const turnbar = h('div', { class: 'turnbar' });
    const info = h('div', { class: 'sub center' });
    const st0 = strip((seat, st) => [h('span', { class: `disc p${seat}` }), h('span', {}, `${st.mini.scores[seat]} pairs`)]);
    function build(C, R) { // 4x4, 5x4 or 6x4 cards depending on the number of players
      dims = `${C}x${R}`;
      board.style.setProperty('--memcols', String(C));
      refs = Array.from({ length: C * R }, (_, i) => {
        const face = h('span', { class: 'mface' });
        const btn = h('button', { class: 'mcard down', type: 'button', 'aria-label': `Card ${i + 1}`, onclick: () => flip(i) }, face);
        return { btn, face };
      });
      board.replaceChildren(...refs.map((r) => r.btn));
    }
    function flip(i) {
      const st = S.st, m = st?.mini;
      if (!st || st.phase !== 'playing' || st.turn !== st.seat || m.stage !== 'pick' || m.cells[i]) return;
      sfx.drop();
      mg('flip', { cell: i });
    }
    const el = h('div', { class: 'stack game memory' }, st0.el, turnbar, board, info);
    show('game', el, (st) => {
      const m = st.mini;
      if (dims !== `${m.cols}x${m.rows}`) build(m.cols, m.rows);
      const myTurn = st.phase === 'playing' && st.turn === st.seat && m.stage === 'pick';
      st0.update(st, st.phase === 'playing' ? st.turn : null);
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = m.stage === 'hide' ? 'No match… the cards turn back' : myTurn ? 'Your turn - flip a card!' : `Waiting for ${turnName(st)}…`;
      m.cells.forEach((c, i) => {
        const r = refs[i];
        const was = r.btn.dataset.s;
        const now = c ? (c.up ? 'up' : `m${c.by}`) : 'down';
        r.btn.dataset.s = now;
        r.face.textContent = c ? c.e : '❓';
        r.btn.className = `mcard ${c ? (c.up ? 'up' : `found by${c.by}`) : 'down'}${was && was !== now && c ? ' flipin' : ''}`;
        r.btn.disabled = !myTurn || !!c;
      });
      info.textContent = `${m.found} of ${m.pairs} pairs found`;
    });
  }

  // ---------------------------------------------------------------- Word Scramble
  function screenScramble() {
    const roundLine = h('div', { class: 'sub' });
    const tiles = h('div', { class: 'scrtiles', 'aria-live': 'polite' });
    const count = h('div', { class: 'quizcount', hidden: true });
    const catLine = h('div', { class: 'catline' });
    const clue = h('div', { class: 'quizclue sub' });
    const bar = timerBar();
    const reveal = h('div', { class: 'quizreveal', hidden: true });
    const wrong = h('div', { class: 'wrongchips', 'aria-label': 'Wrong answers' });
    const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'send', placeholder: 'Type the word…', 'aria-label': 'Your answer', maxlength: 20 });
    const btn = h('button', { class: 'btn primary', type: 'submit' }, icon('send'), 'Answer');
    const form = h('form', { class: 'guessform' }, input, btn);
    form.onsubmit = (e) => { e.preventDefault(); const t = input.value.trim(); if (!t) return; if (send({ t: 'mg', a: 'answer', text: t })) input.value = ''; input.focus({ preventScroll: true }); };
    const st0 = strip((seat, st) => [h('span', {}, 'Points '), h('b', {}, String(st.mini.scores[seat]))]);
    let lastRound = 0, lastBeep = null, lastFocus = 0;
    const paintStart = () => { // the letters stay hidden until the 3-2-1 is over; the server ignores early answers anyway
      const m = S.st?.mini;
      if (!m || S.st.phase !== 'playing') return;
      const left = m.startAt - srvNow();
      const wait = m.stage === 'ask' && left > 0;
      tiles.replaceChildren(...[...(wait ? '?'.repeat(m.length) : m.letters)].map((ch) => h('span', { class: 'scrtile' }, ch)));
      count.hidden = !(wait && m.round === 1);
      if (!count.hidden) {
        const n = Math.ceil(left / 1000);
        count.textContent = String(n);
        if (lastBeep !== n) { lastBeep = n; sfx.tick(); }
      }
    };
    every(roundLine, 100, paintStart);
    const el = h('div', { class: 'stack game quiz' }, st0.el,
      h('div', { class: 'card quizcard' }, roundLine, catLine, tiles, clue, bar.el, reveal, count),
      form, wrong);
    show('game', el, (st) => {
      const m = st.mini;
      const asking = m.stage === 'ask' && st.phase === 'playing';
      st0.update(st, null);
      if (m.round !== lastRound) { lastRound = m.round; input.value = ''; lastBeep = null; }
      roundLine.textContent = `Word ${m.round} of ${m.rounds}`;
      catLine.textContent = `Category: ${m.category}  ·  ${m.length} letters`;
      clue.textContent = m.stage === 'reveal' ? '' : m.hint ? `It starts with ${m.hint}` : 'The first letter appears in a few seconds…';
      input.disabled = !asking; btn.disabled = !asking;
      wrong.replaceChildren(...m.wrong.slice(-6).map((g) => h('span', { class: 'chip' }, `${g.seat === st.seat ? 'You' : nick(st, g.seat)}: ${g.text}`)));
      wrong.hidden = !m.wrong.length || m.stage === 'reveal';
      reveal.hidden = m.stage !== 'reveal' || !m.last;
      if (!reveal.hidden) {
        const w = m.last.winner;
        reveal.replaceChildren(
          h('div', { class: w === st.seat ? 'ok' : 'sub' }, w === null ? 'Time is up!' : w === st.seat ? 'You got it first! +1' : `${st.players[w].nickname} got it first.`),
          h('div', { class: 'revword' }, String(m.last.word).toUpperCase()));
      }
      bar.set(asking && srvNow() >= m.startAt ? () => (m.endAt - srvNow()) / m.roundMs : null);
      paintStart();
      if (asking && m.round !== lastFocus) { lastFocus = m.round; setTimeout(() => { if (!input.disabled && document.activeElement?.tagName !== 'INPUT') input.focus({ preventScroll: true }); }, 80); }
    });
  }

  // ---------------------------------------------------------------- Emoji Charades
  function screenCharades() {
    const turnbar = h('div', { class: 'turnbar' });
    const catLine = h('div', { class: 'catline' });
    const shape = h('div', { class: 'dshape', 'aria-label': 'Phrase shape' });
    const bar = timerBar();
    const board = h('div', { class: 'emojiboard', role: 'img', 'aria-label': 'Emoji clue', 'aria-live': 'polite' });
    const palette = h('div', { class: 'emojipalette', hidden: true, role: 'group', 'aria-label': 'Emoji palette' });
    const undoBtn = h('button', { class: 'btn small ghost', type: 'button', onclick: () => mg('undo') }, icon('undo'), 'Undo');
    const clearBtn = h('button', { class: 'btn small ghost', type: 'button', onclick: () => mg('clear') }, icon('trash'), 'Clear');
    const skipBtn = h('button', { class: 'btn small ghost', type: 'button', onclick: () => mg('skip') }, icon('refresh'), 'New phrase');
    const tools = h('div', { class: 'row wrap', hidden: true }, undoBtn, clearBtn, skipBtn);
    const reveal = h('div', { class: 'drawreveal', hidden: true });
    const wrong = h('div', { class: 'wrongchips', 'aria-label': 'Wrong guesses' });
    const guessInput = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'send', placeholder: 'Type your guess…', 'aria-label': 'Your guess', maxlength: 40 });
    const guessBtn = h('button', { class: 'btn primary', type: 'submit' }, icon('send'), 'Guess');
    const guessBox = h('form', { class: 'guessform' }, guessInput, guessBtn);
    guessBox.onsubmit = (e) => { e.preventDefault(); const t = guessInput.value.trim(); if (!t) return; if (send({ t: 'mg', a: 'guess', text: t })) guessInput.value = ''; };
    const st0 = strip((seat, st) => [h('span', {}, 'Score '), h('b', {}, String(st.mini.scores[seat])), st.mini.describer === seat ? h('span', { class: 'chip on' }, 'Describing') : '']);
    let paletteBuilt = false, lastRound = 0, lastFocus = 0;
    const el = h('div', { class: 'stack game charades' }, st0.el, turnbar,
      h('div', { class: 'card charcard' }, catLine, shape, board, reveal, bar.el),
      palette, tools, guessBox, wrong);
    show('game', el, (st) => {
      const m = st.mini;
      const describer = m.describer === st.seat;
      const playing = m.stage === 'play' && st.phase === 'playing';
      st0.update(st, playing ? m.describer : null);
      if (m.round !== lastRound) { lastRound = m.round; guessInput.value = ''; }
      turnbar.className = `turnbar ${describer ? 'mine' : 'theirs'}`;
      turnbar.textContent = m.stage === 'reveal' ? 'Round over' : describer ? `Describe it with emoji only: “${m.word}”` : `${nick(st, m.describer)} is describing - guess the phrase!`;
      catLine.textContent = m.category ? `Category: ${m.category}  ·  ${m.length} letters` : '';
      shape.replaceChildren(...[...(m.word ? m.word.toUpperCase() : m.shape)].map((ch) => (ch === ' ' ? h('span', { class: 'gap' }) : h('span', { class: `slot${ch === '_' ? '' : ' fill'}` }, ch === '_' ? '' : ch))));
      board.replaceChildren(...(m.emojis.length ? m.emojis.map((e) => h('span', { class: 'emo' }, e)) : [h('span', { class: 'sub' }, describer ? 'Tap emoji below to build your clue' : 'Waiting for the first emoji…')]));
      if (describer && m.palette && !paletteBuilt) {
        paletteBuilt = true;
        palette.replaceChildren(...m.palette.map((e) => h('button', { class: 'emobtn', type: 'button', 'aria-label': `Add ${e}`, onclick: () => { sfx.drop(); mg('add', { e }); } }, e)));
      }
      palette.hidden = !(describer && playing);
      for (const b of palette.children) b.disabled = m.emojis.length >= m.maxEmojis;
      tools.hidden = !(describer && playing);
      skipBtn.disabled = m.skipUsed;
      guessBox.hidden = describer;
      guessInput.disabled = !playing; guessBtn.disabled = !playing;
      wrong.replaceChildren(...m.guesses.slice(-6).map((g) => h('span', { class: 'chip' }, st.players.length > 2 ? `${nick(st, g.seat)}: ${g.text}` : g.text)));
      wrong.hidden = !m.guesses.length || m.stage === 'reveal';
      reveal.hidden = m.stage !== 'reveal' || !m.last;
      if (!reveal.hidden) {
        reveal.replaceChildren(
          h('div', { class: 'sub' }, m.last.solved ? (m.last.by === st.seat ? 'You guessed it!' : `${nick(st, m.last.by)} guessed it!`) : 'Time is up'),
          h('div', { class: 'revword' }, String(m.last.word).toUpperCase()),
          m.last.gain[st.seat] ? h('div', { class: 'ok' }, `+${m.last.gain[st.seat]} points for you`) : null);
      }
      bar.set(playing ? () => (m.endAt - srvNow()) / m.roundMs : null);
      if (playing && !describer && m.round !== lastFocus) { lastFocus = m.round; setTimeout(() => { if (!guessInput.disabled && document.activeElement?.tagName !== 'INPUT') guessInput.focus({ preventScroll: true }); }, 80); }
    });
  }

  // ---------------------------------------------------------------- Typing Race
  function screenTyping() {
    const roundLine = h('div', { class: 'sub' });
    const textEl = h('div', { class: 'typetext', 'aria-label': 'Text to type' });
    const count = h('div', { class: 'quizcount', hidden: true });
    const bars = h('div', { class: 'tugbars' });
    const reveal = h('div', { class: 'quizreveal', hidden: true });
    const input = h('input', { type: 'text', class: 'typeinput', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Type here', placeholder: 'Start typing when the countdown ends…' });
    input.addEventListener('paste', (e) => e.preventDefault());
    input.addEventListener('drop', (e) => e.preventDefault());
    const st0 = strip((seat, st) => [h('span', {}, 'Points '), h('b', {}, String(st.mini.scores[seat]))]);
    let lastRound = 0, lastBeep = null, lastSent = '', timer = null, target = '';
    const common = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
    function paintText() {
      const typed = input.value, ok = common(typed, target);
      textEl.replaceChildren(...[...target].map((ch, i) => h('span', { class: `tch${i < ok ? ' ok' : i < typed.length ? ' bad' : ''}${i === typed.length ? ' cur' : ''}` }, ch === ' ' ? '\u00a0' : ch)));
    }
    function sendNow() { timer = null; const t = input.value; if (t === lastSent) return; lastSent = t; send({ t: 'mg', a: 'type', text: t }); }
    input.addEventListener('input', () => {
      paintText();
      if (input.value === target) { if (timer) clearTimeout(timer); sendNow(); } else if (!timer) timer = setTimeout(sendNow, 120); // at most ~8 updates per second
    });
    const paintStart = () => {
      const m = S.st?.mini;
      if (!m || S.st.phase !== 'playing') return;
      const left = m.startAt - srvNow();
      const wait = m.stage === 'type' && left > 0;
      count.hidden = !(wait && m.round === 1);
      if (!count.hidden) { const n = Math.ceil(left / 1000); count.textContent = String(n); if (lastBeep !== n) { lastBeep = n; sfx.tick(); } }
      const mineDone = m.done[S.st.seat];
      input.disabled = !(m.stage === 'type' && left <= 0 && !mineDone);
      if (!input.disabled && document.activeElement !== input && m.round !== lastRound) { input.focus({ preventScroll: true }); }
    };
    every(roundLine, 100, paintStart);
    const el = h('div', { class: 'stack game typing' }, st0.el, h('div', { class: 'card quizcard' }, roundLine, textEl, input, count), bars, reveal);
    show('game', el, (st) => {
      const m = st.mini;
      st0.update(st, null);
      if (m.round !== lastRound) { lastRound = m.round; input.value = ''; lastSent = ''; lastBeep = null; }
      target = m.text;
      roundLine.textContent = `Round ${m.round} of ${m.rounds}  -  finish first for the most points`;
      paintText();
      const len = m.text.length;
      bars.replaceChildren(...st.players.map((p, i) => {
        const place = m.order.indexOf(i);
        const wpm = m.last?.wpm?.[i];
        return h('div', { class: `tugbar s${i}${i === st.seat ? ' me' : ''}` }, avatar(p.avatar, 26),
          h('div', { class: 'tbtrack' }, h('i', { style: `width:${Math.min(100, (m.pos[i] / len) * 100)}%` })),
          h('b', {}, `${Math.round((m.pos[i] / len) * 100)}%`),
          h('span', { class: `lead ${m.done[i] ? 'ok' : 'sub'}` }, m.done[i] ? `#${place + 1}${m.stage === 'reveal' && wpm ? ` ${wpm} wpm` : ''}` : ''));
      }));
      reveal.hidden = m.stage !== 'reveal' || !m.last;
      if (!reveal.hidden) {
        const o = m.last.order;
        reveal.replaceChildren(h('div', { class: 'sub' }, o.length ? `${o.map((i, k) => `${k + 1}. ${i === st.seat ? 'You' : nick(st, i)} (${m.last.wpm[i]} wpm)`).join('   ')}` : 'Nobody finished in time.'),
          m.last.gain[st.seat] ? h('div', { class: 'ok' }, `+${m.last.gain[st.seat]} points for you`) : null);
      }
      paintStart();
    });
  }

  // ---------------------------------------------------------------- Word Guess
  function screenWordle() {
    const roundLine = h('div', { class: 'sub' });
    const grid = h('div', { class: 'wgrid', 'aria-label': 'Your guesses' });
    const letters = h('div', { class: 'wletters' });
    const others = h('div', { class: 'wothers' });
    const bar = timerBar();
    const reveal = h('div', { class: 'quizreveal', hidden: true });
    const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'send', placeholder: 'Type a 5 letter word…', 'aria-label': 'Your guess', maxlength: 5 });
    const btn = h('button', { class: 'btn primary', type: 'submit' }, icon('send'), 'Guess');
    const form = h('form', { class: 'guessform' }, input, btn);
    form.onsubmit = (e) => { e.preventDefault(); const t = input.value.trim(); if (t.length !== 5) { toast('A guess has exactly 5 letters.', 'warn'); return; } if (send({ t: 'mg', a: 'guess', text: t })) input.value = ''; input.focus({ preventScroll: true }); };
    input.addEventListener('input', () => { input.value = input.value.replace(/[^a-zA-Z]/g, ''); paintTyped(); });
    const st0 = strip((seat, st) => [h('span', {}, 'Points '), h('b', {}, String(st.mini.scores[seat])), h('span', {}, ` · ${st.mini.others[seat] ? st.mini.others[seat].length : st.mini.mine.length}/${st.mini.maxGuesses}`)]);
    let rows = [], lastRound = 0, maxG = 6, mineLen = 0;
    function build(maxGuesses) {
      maxG = maxGuesses;
      rows = Array.from({ length: maxGuesses }, () => Array.from({ length: 5 }, () => h('span', { class: 'wcell' })));
      grid.replaceChildren(...rows.map((r) => h('div', { class: 'wrow' }, ...r)));
    }
    function paintTyped() { // the row being typed (not sent yet)
      if (mineLen >= maxG) return;
      const t = input.value.toUpperCase();
      rows[mineLen].forEach((c, i) => { c.textContent = t[i] ?? ''; c.className = `wcell${t[i] ? ' typing' : ''}`; });
    }
    const el = h('div', { class: 'stack game wordle' }, st0.el, h('div', { class: 'card quizcard' }, roundLine, grid, letters, bar.el, reveal), form, others);
    show('game', el, (st) => {
      const m = st.mini;
      const playing = m.stage === 'play' && st.phase === 'playing';
      st0.update(st, null);
      if (rows.length !== m.maxGuesses) build(m.maxGuesses);
      if (m.round !== lastRound) { lastRound = m.round; input.value = ''; }
      mineLen = m.mine.length;
      roundLine.textContent = `Word ${m.round} of ${m.rounds}  -  guess ${Math.min(mineLen + 1, m.maxGuesses)} of ${m.maxGuesses}`;
      const best = {};
      rows.forEach((r, ri) => r.forEach((c, ci) => {
        const g = m.mine[ri];
        if (g) { c.textContent = g.word[ci].toUpperCase(); c.className = `wcell wc${g.fb[ci]}`; best[g.word[ci]] = Math.max(best[g.word[ci]] ?? 0, g.fb[ci] + 1); }
        else { c.textContent = ''; c.className = 'wcell'; }
      }));
      paintTyped();
      letters.replaceChildren(...'abcdefghijklmnopqrstuvwxyz'.split('').map((ch) => h('span', { class: `wl wl${best[ch] ?? 0}` }, ch.toUpperCase())));
      others.replaceChildren(...st.players.map((p, i) => (i === st.seat ? null : h('div', { class: 'wother' }, avatar(p.avatar, 22), h('span', { class: 'n' }, p.nickname),
        h('div', { class: 'wmini' }, ...m.others[i].map((fb) => h('div', { class: 'wmrow' }, ...fb.map((v) => h('i', { class: `wc${v}` })))))))).filter(Boolean));
      const out = mineLen >= m.maxGuesses;
      input.disabled = !playing || out; btn.disabled = !playing || out;
      input.placeholder = out ? 'No guesses left. Wait for the others…' : 'Type a 5 letter word…';
      reveal.hidden = m.stage !== 'reveal' || !m.last;
      if (!reveal.hidden) {
        const w = m.last.winner;
        reveal.replaceChildren(h('div', { class: w === st.seat ? 'ok' : 'sub' }, w === null ? 'Nobody found it!' : w === st.seat ? 'You found it first!' : `${nick(st, w)} found it first.`), h('div', { class: 'revword' }, String(m.answer).toUpperCase()));
      }
      bar.set(playing ? () => (m.endAt - srvNow()) / m.roundMs : null);
      if (playing && !input.disabled && document.activeElement?.tagName !== 'INPUT') setTimeout(() => input.focus({ preventScroll: true }), 60);
    });
  }

  // ---------------------------------------------------------------- Code Quiz
  function screenCodeQuiz() {
    const roundLine = h('div', { class: 'sub' });
    const catLine = h('div', { class: 'catline' });
    const qEl = h('div', { class: 'cqq' });
    const codeEl = h('pre', { class: 'cqcode', hidden: true });
    const count = h('div', { class: 'quizcount', hidden: true });
    const optsEl = h('div', { class: 'cqopts', role: 'group', 'aria-label': 'Answers' });
    const bar = timerBar();
    const reveal = h('div', { class: 'quizreveal', hidden: true });
    const info = h('div', { class: 'sub center' });
    const st0 = strip((seat, st) => [h('span', {}, 'Points '), h('b', {}, String(st.mini.scores[seat]))]);
    let lastBeep = null, btns = [];
    const paintStart = () => {
      const m = S.st?.mini;
      if (!m || S.st.phase !== 'playing') return;
      const left = m.startAt - srvNow();
      const wait = m.stage === 'ask' && left > 0;
      count.hidden = !(wait && m.round === 1);
      if (!count.hidden) { const n = Math.ceil(left / 1000); count.textContent = String(n); if (lastBeep !== n) { lastBeep = n; sfx.tick(); } }
      btns.forEach((b) => { if (wait) b.disabled = true; });
    };
    every(roundLine, 100, paintStart);
    const el = h('div', { class: 'stack game codequiz' }, st0.el, h('div', { class: 'card quizcard' }, roundLine, catLine, qEl, codeEl, bar.el, reveal, count), optsEl, info);
    show('game', el, (st) => {
      const m = st.mini;
      const asking = m.stage === 'ask' && st.phase === 'playing';
      const locked = !!m.locked[st.seat];
      st0.update(st, null);
      roundLine.textContent = `Question ${m.round} of ${m.rounds}`;
      catLine.textContent = m.cat;
      qEl.textContent = m.q;
      codeEl.hidden = !m.code;
      codeEl.textContent = m.code;
      btns = m.opts.map((o, i) => h('button', { class: `cqopt${m.correct === i ? ' right' : ''}`, type: 'button', disabled: !asking || locked || srvNow() < m.startAt, onclick: () => { sfx.drop(); mg('pick', { i }); } }, h('b', {}, 'ABCD'[i]), h('span', {}, o)));
      optsEl.replaceChildren(...btns);
      const lockedNames = st.players.filter((_, i) => m.locked[i] && i !== st.seat).map((p) => p.nickname);
      info.textContent = locked ? 'Wrong answer - you are locked out of this question.' : lockedNames.length ? `${lockedNames.join(', ')} got it wrong.` : '';
      reveal.hidden = m.stage !== 'reveal' || !m.last;
      if (!reveal.hidden) {
        const w = m.last.winner;
        reveal.replaceChildren(h('div', { class: w === st.seat ? 'ok' : 'sub' }, w === null ? 'Nobody got it.' : w === st.seat ? 'You got it first!' : `${nick(st, w)} got it first.`), h('div', { class: 'revword small' }, m.last.answer), h('div', { class: 'sub' }, m.why));
      }
      bar.set(asking && srvNow() >= m.startAt ? () => (m.endAt - srvNow()) / m.roundMs : null);
      paintStart();
    });
  }

  // ---------------------------------------------------------------- Crack the Code (Bulls and Cows)
  function screenBulls() {
    const turnbar = h('div', { class: 'turnbar' });
    const list = h('div', { class: 'bullslist', 'aria-label': 'Guesses so far' });
    const input = h('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off', enterkeyhint: 'send', placeholder: '4 different digits', 'aria-label': 'Your guess', maxlength: 4 });
    const btn = h('button', { class: 'btn primary', type: 'submit' }, icon('send'), 'Guess');
    const form = h('form', { class: 'guessform' }, input, btn);
    form.onsubmit = (e) => { e.preventDefault(); const t = input.value.trim(); if (!/^\d{4}$/.test(t) || new Set(t).size !== 4) { toast('Type 4 different digits.', 'warn'); return; } if (send({ t: 'mg', a: 'guess', text: t })) input.value = ''; };
    input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, ''); });
    const help = h('div', { class: 'sub center' }, '🐂 bull = right digit, right place   🐄 cow = right digit, wrong place');
    const st0 = strip((seat, st) => [h('span', {}, `${st.mini.used[seat]}/${st.mini.maxGuesses} guesses`)]);
    let lastCount = -1;
    const el = h('div', { class: 'stack game bulls' }, st0.el, turnbar, form, help, list);
    show('game', el, (st) => {
      const m = st.mini;
      const myTurn = st.phase === 'playing' && st.turn === st.seat;
      st0.update(st, st.phase === 'playing' ? st.turn : null);
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = myTurn ? 'Your turn - guess the code!' : `Waiting for ${turnName(st)}…`;
      input.disabled = !myTurn; btn.disabled = !myTurn;
      list.replaceChildren(...[...m.history].reverse().map((g) => h('div', { class: `bullsrow s${g.seat}${g.seat === st.seat ? ' me' : ''}` },
        h('span', { class: 'bn' }, g.seat === st.seat ? 'You' : nick(st, g.seat)),
        h('span', { class: 'bcode' }, ...[...g.guess].map((d) => h('i', {}, d))),
        h('span', { class: 'bsc' }, `🐂 ${g.bulls}  🐄 ${g.cows}`))));
      if (m.history.length !== lastCount) { lastCount = m.history.length; if (myTurn) setTimeout(() => input.focus({ preventScroll: true }), 60); }
    });
  }

  // ---------------------------------------------------------------- Name Place Animal Thing
  function screenNpat() {
    const roundLine = h('div', { class: 'sub' });
    const letterEl = h('div', { class: 'npletter' });
    const bar = timerBar();
    const status = h('div', { class: 'row wrap center', style: 'justify-content:center' });
    const inputs = ['Name', 'Place', 'Animal', 'Thing'].map((label) => h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', maxlength: 24, placeholder: label, 'aria-label': label }));
    const fields = h('div', { class: 'npfields' }, ...inputs.map((inp, i) => h('label', { class: 'npfield' }, h('span', {}, ['Name', 'Place', 'Animal', 'Thing'][i]), inp)));
    const stopBtn = h('button', { class: 'btn primary', type: 'button' }, icon('check'), 'STOP! I am done');
    const board = h('div', { class: 'npboard' });
    const doneBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => mg('votedone') }, icon('check'), 'Done checking');
    const st0 = strip((seat, st) => [h('span', {}, 'Points '), h('b', {}, String(st.mini.scores[seat]))]);
    let lastRound = 0, lastDraft = '', timer = null;
    const values = () => inputs.map((i) => i.value);
    const sendDraft = () => { timer = null; const v = JSON.stringify(values()); if (v === lastDraft) return; lastDraft = v; send({ t: 'mg', a: 'draft', answers: values() }); };
    inputs.forEach((i) => i.addEventListener('input', () => { if (!timer) timer = setTimeout(sendDraft, 700); }));
    stopBtn.onclick = () => { if (timer) { clearTimeout(timer); timer = null; } send({ t: 'mg', a: 'submit', answers: values() }); };
    inputs.forEach((i, k) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (k < 3) inputs[k + 1].focus(); else stopBtn.click(); } }));
    const el = h('div', { class: 'stack game npat' }, st0.el, h('div', { class: 'card quizcard' }, roundLine, letterEl, bar.el), status, fields, stopBtn, board, doneBtn);
    show('game', el, (st) => {
      const m = st.mini, me = st.seat;
      const writing = m.stage === 'write' && st.phase === 'playing';
      const submitted = m.submitted[me];
      st0.update(st, null);
      if (m.round !== lastRound) { lastRound = m.round; lastDraft = ''; inputs.forEach((i, k) => { i.value = m.mine[k] ?? ''; }); setTimeout(() => { if (writing) inputs[0].focus({ preventScroll: true }); }, 80); }
      roundLine.textContent = `Round ${m.round} of ${m.rounds}  -  ${m.stage === 'write' ? 'write fast!' : m.stage === 'vote' ? 'check the answers' : 'results'}`;
      letterEl.textContent = m.letter;
      fields.hidden = !writing; stopBtn.hidden = !writing;
      inputs.forEach((i) => { i.disabled = !writing || submitted; });
      stopBtn.disabled = submitted;
      stopBtn.lastChild.textContent = submitted ? 'Waiting for the others…' : 'STOP! I am done';
      status.replaceChildren(...(writing ? st.players.map((p, i) => h('span', { class: `chip${m.submitted[i] ? ' on' : ''}` }, `${i === me ? 'You' : p.nickname}${m.submitted[i] ? ' ✓' : ''}`)) : []));
      board.hidden = writing;
      doneBtn.hidden = m.stage !== 'vote';
      doneBtn.disabled = !!m.voteDone[me];
      if (!writing && m.answers) {
        board.replaceChildren(...st.players.map((p, i) => h('div', { class: `npplayer${i === me ? ' me' : ''}` },
          h('div', { class: 'head' }, avatar(p.avatar, 24), h('b', {}, i === me ? 'You' : p.nickname), m.last ? h('span', { class: 'chip on' }, `+${m.last.gain[i]}`) : ''),
          ...m.answers[i].map((a, c) => {
            const pts = m.last ? m.last.pts[i][c] : null;
            const cls = `npans${!a.t ? ' empty' : !a.ok ? ' bad' : a.out ? ' bad' : ''}${pts === 10 ? ' uniq' : pts === 5 ? ' shared' : ''}`;
            const rejectable = m.stage === 'vote' && i !== me && a.t && a.ok;
            return h('div', { class: cls }, h('span', { class: 'npcat' }, m.cats[c]), h('span', { class: 'npt' }, a.t || '—'),
              !a.t ? '' : !a.ok ? h('small', {}, 'invalid') : a.out ? h('small', {}, 'rejected') : pts !== null ? h('small', {}, `+${pts}`) : '',
              rejectable ? h('button', { class: `npreject${a.mineRej ? ' on' : ''}`, type: 'button', 'aria-label': 'Reject this answer', onclick: () => mg('vote', { target: i, cat: c, reject: !a.mineRej }) }, '👎', a.rej ? h('i', {}, String(a.rej)) : '') : '');
          }))));
      }
      bar.set(m.stage === 'result' ? null : () => (m.endAt - srvNow()) / (m.stage === 'write' ? m.writeMs : 30000));
    });
  }

  // ---------------------------------------------------------------- Hand Cricket
  function screenCricket() {
    const inningsLine = h('div', { class: 'turnbar' });
    const roleLine = h('div', { class: 'sub center' });
    const reveal = h('div', { class: 'crreveal', 'aria-live': 'polite' });
    const bar = timerBar();
    const pad = h('div', { class: 'crpad', role: 'group', 'aria-label': 'Pick a number' }, ...[1, 2, 3, 4, 5, 6].map((n) => h('button', { class: 'crnum', type: 'button', onclick: () => { sfx.drop(); mg('pick', { n }); } }, String(n))));
    const log = h('div', { class: 'crlog', 'aria-label': 'Recent balls' });
    const st0 = strip((seat, st) => [h('span', {}, 'Runs '), h('b', {}, String(st.mini.scores[seat])), h('span', {}, ` · ${st.mini.balls[seat]} balls`), st.mini.batter === seat && st.phase === 'playing' ? h('span', { class: 'chip on' }, 'Batting') : '']);
    const el = h('div', { class: 'stack game cricket' }, st0.el, inningsLine, roleLine, reveal, pad, bar.el, log);
    show('game', el, (st) => {
      const m = st.mini, me = st.seat;
      const picking = m.stage === 'pick' && st.phase === 'playing';
      st0.update(st, st.phase === 'playing' ? m.batter : null);
      inningsLine.className = `turnbar ${m.batter === me ? 'mine' : 'theirs'}`;
      inningsLine.textContent = `Innings ${m.inning + 1} of ${st.players.length}  -  ${m.batter === me ? 'You are' : `${nick(st, m.batter)} is`} batting  -  ball ${Math.min(m.ball + (picking ? 1 : 0), m.maxBalls)} of ${m.maxBalls}`;
      roleLine.textContent = m.batter === me ? 'You are the BATTER: pick a number the bowlers will not pick!' : `You are a BOWLER: match ${nick(st, m.batter)}'s number to get them out!`;
      const picked = m.mine !== null;
      pad.querySelectorAll('.crnum').forEach((b, i) => { b.disabled = !picking || picked; b.classList.toggle('chosen', m.mine === i + 1); });
      if (m.stage === 'reveal' && m.last) {
        const l = m.last;
        reveal.className = `crreveal ${l.out ? 'out' : l.runs === 6 ? 'six' : ''}`;
        reveal.replaceChildren(h('div', { class: 'crnums' }, ...st.players.map((p, i) => h('div', { class: `crpick${i === l.batter ? ' bat' : l.picks[i] === l.picks[l.batter] ? ' match' : ''}` }, avatar(p.avatar, 22), h('b', {}, String(l.picks[i])), h('small', {}, i === me ? 'You' : p.nickname)))),
          h('div', { class: 'crresult' }, l.out ? 'OUT!' : l.runs === 6 ? 'SIX! 6 runs' : `${l.runs} run${l.runs > 1 ? 's' : ''}`));
      } else {
        reveal.className = 'crreveal';
        const ready = m.ready.filter(Boolean).length;
        reveal.replaceChildren(h('div', { class: 'sub' }, picked ? `You picked ${m.mine}. Waiting for the others (${ready}/${st.players.length})…` : 'Pick your number!'));
      }
      log.replaceChildren(...m.log.map((b) => h('span', { class: `crball${b.out ? ' out' : b.runs === 6 ? ' six' : ''}`, title: nick(st, b.batter) }, b.out ? 'W' : String(b.runs))));
      bar.set(picking ? () => (m.endAt - srvNow()) / m.pickMs : null);
    });
  }

  // ---------------------------------------------------------------- Snakes and Ladders
  function screenSnakes() {
    const turnbar = h('div', { class: 'turnbar' });
    const info = h('div', { class: 'sub center', role: 'status' });
    const diceEl = h('div', { class: 'bigdice', 'aria-label': 'Dice' }, '🎲');
    const rollBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => { sfx.drop(); mg('roll'); } }, icon('dice'), 'Roll the dice');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 400 440');
    svg.setAttribute('class', 'snakeboard');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Snakes and ladders board');
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = text; return e; };
    const center = (n) => { const row = Math.floor((n - 1) / 10), col = row % 2 === 0 ? (n - 1) % 10 : 9 - ((n - 1) % 10); return [col * 40 + 20, (9 - row) * 40 + 20]; };
    const COL = ['#ff5a5f', '#ffc531', '#5ec8ff', '#7be0a8'];
    let built = false;
    const tokens = mk('g', {});
    function build(m) {
      for (let n = 1; n <= 100; n++) { const [x, y] = center(n); svg.append(mk('rect', { x: x - 20, y: y - 20, width: 40, height: 40, fill: (Math.floor((n - 1) / 10) + (n - 1)) % 2 ? '#ffe9b8' : '#fffaf0', stroke: '#1d1a24', 'stroke-width': 0.8 }), mk('text', { x: x - 17, y: y - 9, 'font-size': 9, 'font-weight': 800, fill: '#6a6275' }, String(n))); }
      for (const [a, b] of Object.entries(m.ladders)) {
        const [x1, y1] = center(+a), [x2, y2] = center(b);
        const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), nx = (-dy / len) * 5, ny = (dx / len) * 5;
        svg.append(mk('line', { x1: x1 + nx, y1: y1 + ny, x2: x2 + nx, y2: y2 + ny, stroke: '#b9803f', 'stroke-width': 3, 'stroke-linecap': 'round' }), mk('line', { x1: x1 - nx, y1: y1 - ny, x2: x2 - nx, y2: y2 - ny, stroke: '#b9803f', 'stroke-width': 3, 'stroke-linecap': 'round' }));
        for (let k = 1; k < len / 14; k++) { const t = (k * 14) / len; svg.append(mk('line', { x1: x1 + dx * t + nx, y1: y1 + dy * t + ny, x2: x1 + dx * t - nx, y2: y1 + dy * t - ny, stroke: '#8a5a22', 'stroke-width': 2.5 })); }
      }
      for (const [a, b] of Object.entries(m.snakes)) {
        const [x1, y1] = center(+a), [x2, y2] = center(b);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), nx = (-dy / len) * 22, ny = (dx / len) * 22;
        svg.append(mk('path', { d: `M${x1} ${y1} C${x1 + nx} ${y1 + ny + (my - y1) / 2} ${x2 - nx} ${y2 - ny - (y2 - my) / 2} ${x2} ${y2}`, fill: 'none', stroke: '#2fbf71', 'stroke-width': 6, 'stroke-linecap': 'round', opacity: 1 }), mk('circle', { cx: x1, cy: y1, r: 7, fill: '#12935a', stroke: '#1d1a24', 'stroke-width': 1 }), mk('circle', { cx: x1 - 2, cy: y1 - 2, r: 1.6, fill: '#fff' }), mk('circle', { cx: x1 + 2, cy: y1 - 2, r: 1.6, fill: '#fff' }));
        void mx;
      }
      svg.append(tokens);
      built = true;
    }
    const st0 = strip((seat, st) => [h('span', {}, `Square ${st.mini.pos[seat] || 'start'}`)]);
    const el = h('div', { class: 'stack game snakes' }, st0.el, turnbar, svg, h('div', { class: 'row', style: 'justify-content:center;align-items:center;gap:14px' }, diceEl, rollBtn), info);
    show('game', el, (st) => {
      const m = st.mini;
      if (!built) build(m);
      const myTurn = st.phase === 'playing' && st.turn === st.seat;
      st0.update(st, st.phase === 'playing' ? st.turn : null);
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = myTurn ? 'Your turn - roll the dice!' : `Waiting for ${turnName(st)}…`;
      rollBtn.disabled = !myTurn;
      tokens.replaceChildren(...st.players.map((p, i) => {
        const pos = m.pos[i];
        const [x, y] = pos === 0 ? [24 + i * 26, 424] : center(pos);
        const ox = pos === 0 ? 0 : (i % 2) * 12 - 6, oy = pos === 0 ? 0 : (i >> 1) * 12 - 6;
        const g = mk('g', {});
        g.append(mk('circle', { cx: x + ox, cy: y + oy, r: 9, fill: COL[i], stroke: '#1d1a24', 'stroke-width': i === st.seat ? 2.5 : 1.5 }), mk('text', { x: x + ox, y: y + oy + 3.5, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 900, fill: '#1d1a24' }, String(i + 1)));
        return g;
      }));
      st.players.forEach(() => {});
      const l = m.last;
      diceEl.textContent = l ? ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][l.dice] : '🎲';
      info.textContent = l ? `${l.seat === st.seat ? 'You' : nick(st, l.seat)} rolled ${l.dice}${l.stay ? ' - needs the exact number for 100, stays at ' + l.from : l.via === 'ladder' ? ` - LADDER! up to ${l.to}` : l.via === 'snake' ? ` - SNAKE! down to ${l.to}` : ` - now on ${l.to}`}.` : `Everybody starts off the board. Roll to begin!  (${st.players.map((p, i) => `${i + 1} = ${p.nickname}`).join(', ')})`;
    });
  }

  // ---------------------------------------------------------------- Ludo
  function screenLudo() {
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = text; return e; };
    const PATH = [];
    const seg = (r, c, dr, dc, n) => { for (let i = 0; i < n; i++) PATH.push([r + dr * i, c + dc * i]); };
    seg(6, 1, 0, 1, 5); seg(5, 6, -1, 0, 6); seg(0, 7, 0, 1, 2); seg(1, 8, 1, 0, 5); seg(6, 9, 0, 1, 6); seg(7, 14, 1, 0, 2);
    seg(8, 13, 0, -1, 5); seg(9, 8, 1, 0, 6); seg(14, 7, 0, -1, 2); seg(13, 6, -1, 0, 5); seg(8, 5, 0, -1, 6); seg(7, 0, -1, 0, 2);
    const HOME = { 0: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]], 13: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]], 26: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]], 39: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]] };
    const YARD = { 0: [0, 0], 13: [0, 9], 26: [9, 9], 39: [9, 0] };
    const GOAL = { 0: [-1, 0], 13: [0, -1], 26: [1, 0], 39: [0, 1] };
    const COL = ['#ff5a5f', '#ffc531', '#5ec8ff', '#7be0a8'];
    const px = (r, c) => [(c + 0.5) * 10, (r + 0.5) * 10];
    const svg = mk('svg', { viewBox: '0 0 150 150', class: 'ludoboard', role: 'img', 'aria-label': 'Ludo board' });
    const tokensG = mk('g', {});
    const turnbar = h('div', { class: 'turnbar' });
    const info = h('div', { class: 'sub center', role: 'status' });
    const diceEl = h('div', { class: 'bigdice', 'aria-label': 'Dice' }, '🎲');
    const rollBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => { sfx.drop(); mg('roll'); } }, icon('dice'), 'Roll the dice');
    const st0 = strip((seat, st) => [h('span', {}, `${st.mini.tokens[seat].filter((p) => p === 56).length}/4 home`)]);
    let built = false;
    const seatOfStart = (start, st) => { const i = st.mini.starts.indexOf(start); return i >= 0 && i < st.players.length ? i : -1; };
    function build(st) {
      const m = st.mini;
      for (const start of m.starts) { // the four yards
        const [yr, yc] = YARD[start], seat = seatOfStart(start, st), colr = seat >= 0 ? COL[seat] : '#3b3846';
        svg.append(mk('rect', { x: yc * 10, y: yr * 10, width: 60, height: 60, fill: colr, opacity: 0.45, stroke: '#1d1a24', 'stroke-width': 0.5, rx: 3 }), mk('rect', { x: yc * 10 + 8, y: yr * 10 + 8, width: 44, height: 44, fill: '#fffaf0', stroke: '#1d1a24', 'stroke-width': 0.6, rx: 6 }));
        for (const [a, b] of [[1.5, 1.5], [1.5, 4.5], [4.5, 1.5], [4.5, 4.5]]) svg.append(mk('circle', { cx: (yc + b) * 10, cy: (yr + a) * 10, r: 4.4, fill: colr, opacity: 0.35 }));
      }
      PATH.forEach(([r, c], idx) => {
        const owner = m.starts.indexOf(idx), seat = owner >= 0 ? seatOfStart(idx, st) : -1, safe = m.safe.includes(idx);
        svg.append(mk('rect', { x: c * 10 + 0.4, y: r * 10 + 0.4, width: 9.2, height: 9.2, fill: owner >= 0 ? (seat >= 0 ? COL[seat] : '#cfc8da') : '#ffffff', stroke: '#1d1a24', 'stroke-width': 0.5, rx: 1 }));
        if (safe) svg.append(mk('text', { x: c * 10 + 5, y: r * 10 + 7.2, 'text-anchor': 'middle', 'font-size': 6, fill: owner >= 0 ? '#1d1a24' : '#f59e0b' }, '★'));
      });
      for (const start of m.starts) {
        const seat = seatOfStart(start, st);
        HOME[start].forEach(([r, c]) => svg.append(mk('rect', { x: c * 10 + 0.4, y: r * 10 + 0.4, width: 9.2, height: 9.2, fill: seat >= 0 ? COL[seat] : '#cfc8da', opacity: 0.9, stroke: '#1d1a24', 'stroke-width': 0.3, rx: 1 })));
      }
      svg.append(mk('rect', { x: 60, y: 60, width: 30, height: 30, fill: '#fff8ea', stroke: '#1d1a24', 'stroke-width': 0.6 }), mk('text', { x: 75, y: 78, 'text-anchor': 'middle', 'font-size': 14 }, '🏠'));
      svg.append(tokensG);
      built = true;
    }
    function where(st, seat, p, k) {
      const start = st.mini.starts[seat];
      if (p === -1) { const [yr, yc] = YARD[start]; const [a, b] = [[1.5, 1.5], [1.5, 4.5], [4.5, 1.5], [4.5, 4.5]][k]; return [(yc + b) * 10, (yr + a) * 10]; }
      if (p <= 50) return px(...PATH[(start + p) % 52]);
      if (p <= 55) return px(...HOME[start][p - 51]);
      const [gr, gc] = GOAL[start]; return [75 + gc * 9 + (k - 1.5) * (gr ? 3.4 : 0) + (gc ? 0 : 0), 75 + gr * 9 + (k - 1.5) * (gc ? 3.4 : 0)];
    }
    const el = h('div', { class: 'stack game ludo' }, st0.el, turnbar, svg, h('div', { class: 'row', style: 'justify-content:center;align-items:center;gap:14px' }, diceEl, rollBtn), info);
    show('game', el, (st) => {
      const m = st.mini, me = st.seat;
      if (!built) build(st);
      const myTurn = st.phase === 'playing' && st.turn === me;
      const choosing = myTurn && m.stage === 'move';
      st0.update(st, st.phase === 'playing' ? st.turn : null);
      turnbar.className = `turnbar ${myTurn ? 'mine' : 'theirs'}`;
      turnbar.textContent = choosing ? `You rolled ${m.dice} - tap a glowing token to move it` : myTurn ? 'Your turn - roll the dice!' : `Waiting for ${turnName(st)}…`;
      rollBtn.disabled = !myTurn || m.stage !== 'roll';
      const seen = new Map();
      tokensG.replaceChildren(...st.players.flatMap((p, seat) => m.tokens[seat].map((pos, k) => {
        const [x0, y0] = where(st, seat, pos, k);
        const key = pos >= 0 && pos <= 50 ? `${(m.starts[seat] + pos) % 52}` : null;
        const n = key ? (seen.get(key) ?? 0) : 0;
        if (key) seen.set(key, n + 1);
        const x = x0 + n * 1.6, y = y0 - n * 1.6;
        const legal = choosing && seat === me && m.legal.includes(k);
        const g = mk('g', { class: `ltoken${legal ? ' legal' : ''}`, tabindex: legal ? 0 : -1, role: legal ? 'button' : 'img', 'aria-label': `${p.nickname} token ${k + 1}` });
        g.append(mk('circle', { cx: x, cy: y, r: 3.9, fill: COL[seat], stroke: '#1d1a24', 'stroke-width': legal ? 1.4 : 0.8 }), mk('text', { x, y: y + 1.5, 'text-anchor': 'middle', 'font-size': 4.2, 'font-weight': 900, fill: '#1d1a24' }, String(k + 1)));
        if (legal) { g.addEventListener('click', () => { sfx.drop(); mg('move', { token: k }); }); g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); mg('move', { token: k }); } }); }
        return g;
      })));
      const l = m.last;
      diceEl.textContent = m.dice ? ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][m.dice] : l ? ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][l.dice] : '🎲';
      info.textContent = l ? `${l.seat === st.seat ? 'You' : nick(st, l.seat)} rolled ${l.dice}${l.passed ? ' - no move' : l.captured.length ? ` - captured ${l.captured.length} token${l.captured.length > 1 ? 's' : ''}!` : ''}.${l.dice === 6 && !l.passed ? ' A six: roll again!' : ''}` : 'Roll a 6 to bring a token out. Tokens are numbered 1 to 4.';
    });
  }

  // ---------------------------------------------------------------- result screen (all mini games)
  function screenMiniResult() {
    const el = h('div', { class: 'stack' });
    show('result', el, (st) => {
      const me = st.seat, r = st.result, m = st.mini, n = st.players.length;
      const win = r.winner === me, draw = r.winner === null;
      // every line is a label plus a function that gives the number for a seat
      const rows = {
        connect4: [['Discs dropped', (i) => r.players[i].attempts]],
        chain: [['Words played', (i) => r.players[i].correct]],
        tug: [['Rounds won', (i) => m.wins?.[i]], ['Total taps', (i) => r.players[i].attempts]],
        draw: [['Points', (i) => m.scores?.[i]], ['Guesses made', (i) => r.players[i].attempts]],
        mines: [['Boxes opened', (i) => r.players[i].attempts]],
        tictactoe: [['Rounds won', (i) => m.wins?.[i]], ['Moves', (i) => r.players[i].attempts]],
        quiz: [['Points', (i) => m.scores?.[i]], ['Wrong answers', (i) => r.players[i].wrong]],
        scramble: [['Points', (i) => m.scores?.[i]], ['Wrong answers', (i) => r.players[i].wrong]],
        memory: [['Pairs found', (i) => m.scores?.[i]], ['Tries', (i) => r.players[i].attempts]],
        charades: [['Points', (i) => m.scores?.[i]], ['Guesses made', (i) => r.players[i].attempts]],
        typing: [['Points', (i) => m.scores?.[i]], ['Rounds finished', (i) => r.players[i].correct]],
        wordle: [['Points', (i) => m.scores?.[i]], ['Guesses', (i) => r.players[i].attempts]],
        codequiz: [['Points', (i) => m.scores?.[i]], ['Wrong answers', (i) => r.players[i].wrong]],
        bulls: [['Guesses', (i) => r.players[i].attempts]],
        npat: [['Points', (i) => m.scores?.[i]], ['Valid answers', (i) => r.players[i].correct]],
        cricket: [['Runs', (i) => m.scores?.[i]], ['Balls faced', (i) => r.players[i].attempts]],
        snakes: [['Rolls', (i) => r.players[i].attempts], ['Ladders climbed', (i) => r.players[i].correct], ['Snakes met', (i) => r.players[i].wrong]],
        ludo: [['Moves', (i) => r.players[i].attempts], ['Captures', (i) => r.players[i].correct], ['Sent home', (i) => r.players[i].wrong]],
      }[st.game] || [];
      const me_ = st.players[me];
      const others = st.players.filter((_, i) => i !== me);
      const meAgain = me_.playAgain;
      const wantAgain = st.players.filter((p, i) => i !== me && p.playAgain);
      const waitingFor = st.players.filter((p) => !p.playAgain);
      const offline = others.some((p) => !p.connected);
      const confetti = win ? h('div', { class: 'confetti' }, ...Array.from({ length: 36 }, (_, i) => h('i', { style: `left:${(i * 29) % 100}%;background:${['#ff5a36', '#ffc531', '#5ec8ff', '#7be0a8', '#1d1a24'][i % 5]};animation-duration:${2.4 + (i % 5) * 0.5}s;animation-delay:${(i % 7) * 0.12}s` }))) : null;
      let table = null;
      if (rows.length && n === 2) {
        const opp_ = st.players[1 - me];
        table = h('div', { class: 'card stack' }, h('div', { class: 'cmp' },
          h('div', { class: 'head' }, avatar(me_.avatar, 40), h('span', {}, 'You')), h('div', {}), h('div', { class: 'head' }, avatar(opp_.avatar, 40), h('span', {}, opp_.nickname)),
          ...rows.flatMap(([label, f]) => [h('div', { class: 'val' }, String(f(me) ?? 0)), h('div', { class: 'lab' }, label), h('div', { class: 'val' }, String(f(1 - me) ?? 0))])));
      } else if (rows.length) { // 3 or 4 players: one column per player, the winner first
        const order = st.players.map((_, i) => i).sort((a, b) => (b === r.winner) - (a === r.winner) || a - b);
        table = h('div', { class: 'card stack' }, h('div', { class: 'rtable', style: `--n:${n}` },
          h('div', {}),
          ...order.map((i) => h('div', { class: `head${i === r.winner ? ' champ' : ''}` }, avatar(st.players[i].avatar, 36), h('span', {}, i === me ? 'You' : st.players[i].nickname))),
          ...rows.flatMap(([label, f]) => [h('div', { class: 'lab' }, label), ...order.map((i) => h('div', { class: 'val' }, String(f(i) ?? 0)))])));
      }
      el.replaceChildren(...[
        h('div', { class: `card winner ${win ? 'win' : 'lose'}` }, confetti,
          h('div', { class: 'trophy' }, icon(win ? 'trophy' : draw ? 'users' : 'flag')),
          h('h1', {}, draw ? 'It’s a draw!' : win ? 'You won!' : `${st.players[r.winner].nickname} wins!`),
          h('div', { class: 'sub' }, `${GAME_META[st.game].name} · ${n} players${r.durationSeconds != null ? ` · ${fmtTime(r.durationSeconds)}` : ''}`),
          r.summary ? h('div', { class: 'sub', style: 'margin-top:6px' }, r.summary) : null),
        table,
        wantAgain.length && !meAgain ? h('div', { class: 'note center' }, `${listNames(wantAgain.map((p) => p.nickname))} ${wantAgain.length === 1 ? 'wants' : 'want'} a rematch!`) : null,
        h('div', { class: 'row' },
          h('button', { class: 'btn primary grow', disabled: meAgain || offline, onclick: () => send({ t: 'play_again' }) }, icon('refresh'), meAgain ? (n === 2 ? `Waiting for ${others[0].nickname}…` : `Waiting for ${listNames(waitingFor.map((p) => p.nickname))}…`) : 'Play again'),
          h('button', { class: 'btn grow', onclick: () => leaveRoom() }, icon('home'), 'Return home')),
        feedbackCard(me_.nickname)].filter(Boolean));
    });
  }

  // ---------------------------------------------------------------- events
  function onEvent(ev, st) {
    switch (ev.kind) {
      case 'drop': if (st && ev.seat !== st.seat) sfx.drop(); break;
      case 'word': if (st && ev.seat !== st.seat) sfx.correct(); else sfx.hint(); break;
      case 'timeout': sfx.wrong(); if (st && ev.out) toast(`${ev.seat === st.seat ? 'You ran' : `${nick(st, ev.seat)} ran`} out of time and ${ev.seat === st.seat ? 'are' : 'is'} out!`, 'warn', 3500); break;
      case 'gave_up': if (st) toast(`${ev.seat === st.seat ? 'You' : nick(st, ev.seat)} gave up and ${ev.seat === st.seat ? 'are' : 'is'} out.`, 'warn', 3000); break;
      case 'round': {
        const w = ev.winner;
        if (w === null) toast('Round tied!', 'warn');
        else if (st && w === st.seat) { sfx.correct(); toast('You won the round!', 'good'); }
        else { sfx.wrong(); toast(st && st.players.length > 2 ? `${nick(st, w)} won the round.` : 'You lost the round.', 'warn'); }
        break;
      }
      case 'reveal': (ev.solved ? sfx.correct : sfx.wrong)(); toast(ev.solved ? `Guessed it: ${String(ev.word).toUpperCase()}` : `Time is up! It was ${String(ev.word).toUpperCase()}`, ev.solved ? 'good' : 'warn', 3500); break;
      case 'wrong_guess': if (st && ev.seat !== st.seat) sfx.chat(); break;
      case 'round_start': sfx.start(); break;
      case 'skipped': toast('New word picked.', 'good'); break;
      case 'place': if (st && ev.seat !== st.seat) sfx.drop(); break;
      case 'flip': if (st && ev.seat !== st.seat) sfx.drop(); break;
      case 'typed': if (st) { if (ev.seat === st.seat) { sfx.correct(); toast('Finished!', 'good', 1500); } else toast(`${nick(st, ev.seat)} finished typing!`, 'warn', 1800); } break;
      case 'typing_result': sfx.hint(); break;
      case 'bulls_guess': if (st && ev.seat !== st.seat) sfx.drop(); break;
      case 'npat_stop': if (st) { sfx.hint(); toast(ev.seat === st.seat ? 'STOP! The others have 10 seconds.' : `${nick(st, ev.seat)} pressed STOP! 10 seconds left!`, 'warn', 2500); } break;
      case 'npat_vote': sfx.hint(); toast('Time to check the answers! Reject the fake ones.', 'good', 3000); break;
      case 'npat_result': sfx.correct(); break;
      case 'ball': if (st) { if (ev.out) { sfx.wrong(); toast(`${ev.batter === st.seat ? 'You are' : `${nick(st, ev.batter)} is`} OUT!`, 'warn', 1800); } else if (ev.runs === 6) { sfx.correct(); toast('SIX!', 'good', 1500); } else sfx.drop(); } break;
      case 'innings': if (st) toast(`${ev.batter === st.seat ? 'Your' : `${nick(st, ev.batter)}'s`} turn to bat!`, 'good', 2200); break;
      case 'snakes_roll': if (st) { sfx.drop(); if (ev.via === 'ladder') { sfx.correct(); toast(`${ev.seat === st.seat ? 'You' : nick(st, ev.seat)} climbed a ladder! 🪜`, 'good', 2000); } else if (ev.via === 'snake') { sfx.wrong(); toast(`${ev.seat === st.seat ? 'You' : nick(st, ev.seat)} met a snake! 🐍`, 'warn', 2000); } } break;
      case 'ludo_move': if (st) { if (ev.captured) { sfx.wrong(); toast(`${ev.seat === st.seat ? 'You' : nick(st, ev.seat)} captured ${ev.captured} token${ev.captured > 1 ? 's' : ''}!`, ev.seat === st.seat ? 'good' : 'warn', 2200); } else if (ev.seat !== st.seat) sfx.drop(); } break;
      case 'ludo_pass': if (st) toast(ev.why === 'sixes' ? `${ev.seat === st.seat ? 'You' : nick(st, ev.seat)} rolled three sixes: turn lost!` : `${ev.seat === st.seat ? 'You' : nick(st, ev.seat)} rolled ${ev.dice}: no move.`, 'warn', 1800); break;
      case 'match': if (st) { if (ev.seat === st.seat) { sfx.correct(); toast('A match! Go again.', 'good', 1800); } else toast(`${nick(st, ev.seat)} found a pair.`, 'warn', 1800); } break;
      case 'nomatch': if (st && ev.seat === st.seat) sfx.wrong(); break;
      case 'open':
        if (ev.bomb) { sfx.wrong(); toast(`💥 ${st ? nick(st, ev.seat) : 'Somebody'} opened ${ev.name}!`, 'warn', 3500); }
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
      case 'hint_asked': if (st && st.mini?.drawer === st.seat) { sfx.hint(); toast(`${nick(st, ev.seat)} wants a hint!`, 'warn', 3500); } break;
      case 'hint_given': if (st && ev.seat !== st.seat) { sfx.hint(); toast('Hint received!', 'good'); } break;
      case 'hint_declined': if (st && ev.to === st.seat) toast('Hint not given this time. You can ask again.', 'warn'); break;
      case 'chain_hint': if (st && ev.seat !== st.seat) toast(`${nick(st, ev.seat)} used a hint.`, 'warn'); else sfx.hint(); break;
      default: break;
    }
  }

  return { screens: { tug: screenTug, chain: screenChain, draw: screenDraw, connect4: screenConnect4, mines: screenMines, tictactoe: screenTicTacToe, quiz: screenQuiz, memory: screenMemory, scramble: screenScramble, charades: screenCharades, typing: screenTyping, wordle: screenWordle, codequiz: screenCodeQuiz, bulls: screenBulls, npat: screenNpat, cricket: screenCricket, snakes: screenSnakes, ludo: screenLudo }, result: screenMiniResult, onEvent };
}
