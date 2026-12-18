// Real-browser end-to-end test: two players (mobile viewports) play a complete WordDuel match against the real
// Worker + Durable Object code. Usage: start `npm run e2e:server`, then `E2E_URL=http://127.0.0.1:8788 npm run e2e`.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.E2E_URL || 'http://127.0.0.1:8788';
const SHOTS = process.env.SHOTS_DIR || path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const log = (ok, name, extra = '') => { results.push([ok, name]); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
async function noEmoji(page, where) {
  const t = await page.locator('body').innerText();
  assert.ok(!/\p{Extended_Pictographic}/u.test(t), `emoji found on ${where}`);
}
async function step(name, fn) { try { await fn(); log(true, name); } catch (e) { log(false, name, String(e.message).split('\n')[0]); throw e; } }

const SIZES = [[320, 568], [375, 667], [768, 1024], [1280, 800]];
async function noHScroll(page, label) {
  for (const [w, h] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(60);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 1, `${label}: horizontal overflow of ${over}px at ${w}x${h}`);
  }
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = async (device) => {
    const c = await browser.newContext({ ...devices[device], baseURL: BASE });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    return p;
  };
  const A = await ctx('Pixel 5');
  const B = await ctx('iPhone 13');
  const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  let code;

  try {
    await step('home screen renders with create / join / leaderboard / credit footer', async () => {
      // Seed two YouTube tracks through the real admin API (titles fall back because the sandbox is offline).
      const lg = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'correct horse battery' }) });
      const ck = (lg.headers.get('set-cookie') || '').split(';')[0];
      const adminCall = (m, p, b) => fetch(`${BASE}/api/admin${p}`, { method: m, headers: { 'Content-Type': 'application/json', 'X-WordDuel-Admin': '1', cookie: ck }, body: b ? JSON.stringify(b) : undefined }).then((r) => r.json());
      const cats = await adminCall('GET', '/music');
      const added = await adminCall('POST', '/music/youtube', { links: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ\nhttps://youtu.be/abcdefghijk', categoryId: cats.categories[0].id });
      assert.equal(added.added, 2);
      await A.goto('/');
      await A.locator('.gamecard[data-game="wordduel"]').waitFor();
      assert.equal(await A.locator('.gamecard').count(), 5, 'five games on the hub');
      assert.match(await A.locator('.logo .mark').innerText(), /WordDuel/);
      await shot(A, '01-home');
      await noEmoji(A, 'home');
      assert.match(await A.locator('body').innerText(), /burhan/i);
      await noHScroll(A, 'home');
      await A.setViewportSize({ width: 393, height: 727 });
    });

    await step('player A creates a room (nickname + avatar) and sees a code and invite link', async () => {
      await A.locator('.gamecard[data-game="wordduel"]').click();
      await noHScroll(A, 'create');
      assert.equal(await A.locator('.avatars button svg').count(), 12, '12 svg avatars');
      await noEmoji(A, 'create');
      await A.setViewportSize({ width: 393, height: 727 });
      await A.fill('#nick', 'Alice');
      await A.locator('.avatars button[data-a="panda"]').click();
      await A.getByRole('button', { name: 'Create room', exact: true }).click();
      await A.locator('.roomcode .big').waitFor();
      code = (await A.locator('.roomcode .big').innerText()).trim();
      assert.match(code, /^[A-HJKMNP-Z2-9]{6}$/);
      assert.equal(await A.locator('.invite input').inputValue(), `${BASE}/?room=${code}`);
      assert.match(await A.locator('.status, .screen').first().innerText(), /Send the invite link/);
      await shot(A, '02-lobby-waiting');
    });

    await step('player B opens the invite link, code is prefilled, joins; third player is refused', async () => {
      await B.goto(`/?room=${code}`);
      assert.equal(await B.locator('#code').inputValue(), code);
      await noHScroll(B, 'join');
      await B.setViewportSize({ width: 390, height: 664 });
      await B.fill('#nick', 'Bob');
      await B.getByRole('button', { name: 'Join room', exact: true }).click();
      await B.locator('.roomcode .big').waitFor();
      await A.locator('.pcard .nm', { hasText: 'Bob' }).waitFor();
      // a third browser cannot join
      const C = await ctx('Pixel 5');
      await C.goto(`/?room=${code}`);
      await C.fill('#nick', 'Carol');
      await C.getByRole('button', { name: 'Join room', exact: true }).click();
      await C.locator('.error', { hasText: /already has two players/ }).waitFor();
      await C.context().close();
    });

    await step('lobby shows both players online; game starts only when both are ready', async () => {
      await shot(A, '03-lobby-two');
      await noEmoji(A, 'lobby');
      assert.ok((await A.locator('.pcard .avatar svg').count()) >= 2, 'lobby avatars are svg');
      await noHScroll(A, 'lobby');
      await A.setViewportSize({ width: 393, height: 727 });
      assert.equal(await A.locator('.pcard .chip.on', { hasText: 'Online' }).count(), 2);
      await A.getByRole('button', { name: /ready/i }).click();
      await B.locator('.pcard.ready').waitFor();
      assert.equal(await B.locator('h2', { hasText: 'Choose your secret word' }).count(), 0, 'not started yet');
      await B.getByRole('button', { name: /ready/i }).click();
      await A.locator('#secret').waitFor();
      await B.locator('#secret').waitFor();
    });

    await step('secret words: validated, private, locked in; match begins when both are set', async () => {
      await A.fill('#secret', 'ab1');
      assert.equal(await A.inputValue('#secret'), 'AB', 'non-letters are stripped');
      assert.ok(await A.getByRole('button', { name: 'Lock in word' }).isDisabled(), 'too short');
      await A.fill('#secret', 'banana');
      await shot(A, '04-word-entry');
      await noHScroll(A, 'words');
      await A.setViewportSize({ width: 393, height: 727 });
      await A.getByRole('button', { name: 'Lock in word' }).click();
      await A.locator('text=Your secret word is locked in').waitFor();
      await B.locator('text=Alice has chosen a word (6 letters)').waitFor();
      await B.fill('#secret', 'happy');
      await B.getByRole('button', { name: 'Lock in word' }).click();
      await A.locator('.turnbar').waitFor();
      await B.locator('.turnbar').waitFor();
    });

    await step('gameplay screen: tiles show the right length, keyboard A-Z, both HUD stat cards, secrets hidden from the DOM', async () => {
      assert.equal(await A.locator('#theirTiles .tile').count(), 5, "A sees HAPPY's length");
      assert.equal(await B.locator('#theirTiles .tile').count(), 6, "B sees BANANA's length");
      assert.equal(await A.locator('.key').count(), 26);
      assert.equal(await A.locator('.hp').count(), 2);
      const htmlA = await A.content(), htmlB = await B.content();
      assert.ok(!htmlA.includes('HAPPY'), "Alice's page never contains Bob's secret");
      assert.ok(!htmlB.includes('BANANA'), "Bob's page never contains Alice's secret");
      const stored = await A.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
      assert.ok(!/BANANA|HAPPY/i.test(stored), 'no secret words in browser storage');
      assert.ok(/wd_token/.test(stored));
      assert.ok(!/null|undefined/.test(await A.locator('#dock').innerText()), 'no stray null/undefined text in the dock');
      await shot(A, '05-game');
      await noEmoji(A, 'game');
    });

    // who moves first?
    const firstIsA = await A.locator('.turnbar.mine').count() > 0;
    const pages = { A, B };
    const turnPage = async () => {
      for (let i = 0; i < 60; i++) {
        if (await A.locator('.turnbar.mine').count()) return A;
        if (await B.locator('.turnbar.mine').count()) return B;
        await A.waitForTimeout(100);
      }
      throw new Error('nobody has the turn');
    };

    await step('turn indicator, out-of-turn keys disabled, desktop keyboard works, wrong guess feedback', async () => {
      const first = firstIsA ? A : B, second = firstIsA ? B : A;
      assert.ok(await second.locator('.key[data-k="Q"]').isDisabled(), 'keys are disabled when it is not your turn');
      assert.match(await second.locator('.turnbar').innerText(), /Waiting for/);
      await first.keyboard.press('z'); // physical keyboard
      await first.locator('.key.miss[data-k="Z"]').waitFor();
      assert.ok(await first.locator('.key[data-k="Z"]').isDisabled(), 'used letter is disabled');
      await first.locator('#gameMsg.bad').waitFor();
      await second.locator('.key .opp').first().waitFor(); // opponent tried this letter on my word (marker)
      await second.locator('.turnbar.mine').waitFor();
      assert.equal(await second.locator('#turnFlash.go').count(), 1, 'the player whose turn it just became gets the YOUR TURN flash');
    });

    await step('synonym hint: popup for the opponent, manual answer, delivered to requester (full workflow)', async () => {
      // A asks B (A is guessing HAPPY, B owns it)
      await A.locator('button:has-text("Synonym hint")').click();
      await B.locator('.popup h3', { hasText: 'Your opponent needs a synonym hint!' }).waitFor();
      assert.match(await B.locator('.popup .meta').innerText(), /Alice/);
      await A.locator('.popup.waiting', { hasText: 'Synonym hint requested' }).waitFor();
      assert.ok(await A.locator('button:has-text("Synonym hint")').isDisabled(), 'no duplicate pending request');
      await A.locator('.popup.waiting', { hasText: /has it/ }).waitFor({ timeout: 5000 }); // ack received
      await shot(B, '06-hint-popup');
      const send = B.getByRole('button', { name: 'Send Hint' });
      assert.ok(await send.isDisabled(), 'cannot send an empty hint');
      await B.fill('textarea[aria-label="Hint"]', 'happy'); // leaking the word is refused by the server
      await send.click();
      await B.locator('.toast.err').waitFor();
      await B.fill('textarea[aria-label="Hint"]', 'joyful');
      await send.click();
      await A.locator('.hintline', { hasText: "Your opponent’s hint: JOYFUL" }).waitFor();
      await B.locator('.popup').waitFor({ state: 'detached' });
      assert.match(await A.locator('button:has-text("Synonym hint")').innerText(), /1 left/);
    });

    await step('declined hint does not consume a hint and is announced to the requester', async () => {
      await A.locator('button:has-text("Synonym hint")').click();
      await B.getByRole('button', { name: 'Decline' }).click();
      await A.locator('.toast', { hasText: 'declined' }).waitFor();
      assert.match(await A.locator('button:has-text("Synonym hint")').innerText(), /1 left/);
    });

    await step('letter hint: owner sees choices, requester sees none; chosen letter is revealed everywhere', async () => {
      await A.locator('button:has-text("Letter hint")').click();
      await B.locator('.popup h3', { hasText: 'Your opponent needs a letter hint!' }).waitFor();
      const opts = await B.locator('.popup .opts button').allInnerTexts();
      assert.deepEqual(opts.sort(), ['A', 'H', 'P', 'Y'].sort());
      assert.equal(await A.locator('.opts').count(), 0, 'requester never sees the letter choices');
      assert.ok(await B.getByRole('button', { name: 'Send Selected Letter' }).isDisabled());
      const before = await A.locator('#theirTiles .tile.open').count();
      await B.locator('.popup .opts button', { hasText: 'P' }).click();
      await B.getByRole('button', { name: 'Send Selected Letter' }).click();
      await A.locator('.toast', { hasText: 'the letter P appears 2' }).waitFor();
      assert.equal(await A.locator('#theirTiles .tile.open').count(), before + 2, 'both Ps revealed');
      assert.ok(await A.locator('button:has-text("Letter hint")').innerText().then((t) => /0 left/.test(t)));
      const attempts = await A.locator('.hp.me .nums b').first().innerText();
      assert.ok(Number(attempts) <= 1, 'hints are not attempts');
      await shot(A, '07-after-hints');
      await noHScroll(A, 'game');
      // iPhone 11 Pro with Safari's toolbars: ~375 x 635 visible. The whole game (with hints on the board) must fit without scrolling.
      const vp = A.viewportSize();
      await A.setViewportSize({ width: 375, height: 635 });
      await A.waitForTimeout(300);
      const fit = await A.evaluate(() => ({ sh: document.documentElement.scrollHeight, ih: window.innerHeight }));
      await shot(A, '07b-iphone11pro-fit');
      assert.ok(fit.sh <= fit.ih + 1, `game screen should fit 375x635 without scrolling (scrollHeight ${fit.sh} > ${fit.ih})`);
      await A.setViewportSize(vp);
      await A.setViewportSize({ width: 393, height: 727 });
    });

    await step('live chat: always-visible box, instant delivery as pop-up bubbles, history, rejects empty messages', async () => {
      assert.equal(await A.getByRole('button', { name: 'Chat history' }).count(), 1);
      await A.fill('input[aria-label="Chat message"]', '   ');
      await A.keyboard.press('Enter'); // empty / blank is ignored
      await A.fill('input[aria-label="Chat message"]', 'hello Bob <b>x</b>');
      await A.keyboard.press('Enter');
      assert.equal(await A.inputValue('input[aria-label="Chat message"]'), '', 'box clears after sending');
      const msg = B.locator('.bubble', { hasText: 'hello Bob' });
      await msg.waitFor();
      assert.equal(await msg.locator('b').count(), 1, 'only the name is bold; markup in the message is rendered as text, not HTML');
      assert.match(await msg.innerText(), /Alice/);
      await B.fill('input[aria-label="Chat message"]', 'hi Alice!');
      await B.keyboard.press('Enter');
      await A.locator('.bubble', { hasText: 'hi Alice!' }).waitFor();
      await shot(B, '08-chat');
      await B.getByRole('button', { name: 'Chat history' }).click();
      await B.locator('.msg', { hasText: 'hello Bob' }).waitFor();
      assert.match(await B.locator('.msg', { hasText: 'hello Bob' }).locator('.by').innerText(), /Alice/);
      await B.getByRole('button', { name: 'Close' }).click();
    });

    await step('shared music: A picks a track, B gets the same one; pause/play/next are mirrored; per-user volume', async () => {
      await A.getByRole('button', { name: /Music/ }).click();
      await A.locator('.track', { hasText: 'Night Pulse' }).click();
      await A.locator('.player .title', { hasText: 'Night Pulse' }).waitFor();
      await B.getByRole('button', { name: /Music/ }).click();
      await B.locator('.player .title', { hasText: 'Night Pulse' }).waitFor();
      assert.match(await B.locator('.player .sub').first().innerText(), /Instrumental/);
      await shot(B, '09-music');
      await B.getByRole('button', { name: 'Next' }).click();
      await A.locator('.player .title', { hasText: 'Sunrise Keys' }).waitFor();
      await A.getByRole('button', { name: 'Pause' }).click();
      await B.getByRole('button', { name: 'Play', exact: true }).waitFor();
      await A.locator('input[aria-label="My volume"]').fill('20');
      assert.equal(await B.locator('input[aria-label="My volume"]').inputValue(), '60', "A's volume does not change B's");
      await A.getByRole('button', { name: 'Close' }).click();
      await B.getByRole('button', { name: 'Close' }).click();
    });


    await step('YouTube tracks: official embedded player is mirrored on both devices (play/pause), shown in the panel, mini outside, and a blocked video is skipped', async () => {
      const FAKE = `window.YT={PlayerState:{ENDED:0,PLAYING:1,PAUSED:2,BUFFERING:3,CUED:5},Player:class{
        constructor(id,o){window.__yt=this;this.ev=o.events;this.videoId=o.videoId;this.state=5;this.t=0;this.vol=100;const f=document.createElement('iframe');f.title='youtube';const h=document.getElementById(id);f.id=id;h.replaceWith(f);setTimeout(()=>this.ev.onReady({}),20);}
        loadVideoById(o){this.videoId=o.videoId;this.t=o.startSeconds||0;this.state=1;}
        cueVideoById(o){this.videoId=o.videoId;this.t=o.startSeconds||0;this.state=5;}
        playVideo(){this.state=1;this.ev.onStateChange({data:1});} pauseVideo(){this.state=2;}
        seekTo(t){this.t=t;} getCurrentTime(){return this.t;} getDuration(){return 200;} getPlayerState(){return this.state;} setVolume(v){this.vol=v;}}};
        setTimeout(()=>window.onYouTubeIframeAPIReady&&window.onYouTubeIframeAPIReady(),10);`;
      for (const P of [A, B]) await P.context().route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE }));
      await A.getByRole('button', { name: /Music/ }).click();
      await A.locator('.track', { hasText: 'YouTube dQw4w9WgXcQ' }).click();
      await B.getByRole('button', { name: /Music/ }).click();
      // default: audio only - no video is shown, but the song plays on both devices
      for (const P of [A, B]) await P.waitForFunction(() => window.__yt && window.__yt.videoId === 'dQw4w9WgXcQ' && window.__yt.state === 1);
      for (const P of [A, B]) await P.waitForFunction(() => document.getElementById('ytbox').classList.contains('tiny'));
      assert.equal(await A.locator('.ytslot').count(), 0, 'no video in the panel by default');
      await shot(A, '16-youtube-audio-only');
      // song position: +10s / -10s buttons and the slider move BOTH players
      await A.waitForFunction(() => document.querySelector('[data-seek]') && document.querySelector('[data-seek]').max === '200');
      await A.getByRole('button', { name: 'Forward 10 seconds' }).click();
      for (const P of [A, B]) await P.waitForFunction(() => window.__yt.t >= 9);
      await B.getByRole('button', { name: 'Back 10 seconds' }).click();
      for (const P of [A, B]) await P.waitForFunction(() => window.__yt.t < 5);
      await A.waitForFunction(() => document.querySelector('[data-seek]').max === '200' && !document.querySelector('[data-seek]').disabled);
      await A.locator('[data-seek]').fill('120');
      for (const P of [A, B]) await P.waitForFunction(() => window.__yt.t >= 119 && window.__yt.t < 130);
      await shot(A, '16b-seek');
      await A.getByLabel('Audio only (hide video)').uncheck();
      await B.getByLabel('Audio only (hide video)').uncheck();
      await A.locator('.ytslot').waitFor();
      await B.locator('.ytslot').waitFor();
      const slotBox = await A.locator('.ytslot').boundingBox();
      await A.waitForFunction(() => document.getElementById('ytbox').classList.contains('inpanel'));
      const vb = await A.locator('#ytbox').boundingBox();
      assert.ok(Math.abs(vb.x - slotBox.x) < 3 && Math.abs(vb.width - slotBox.width) < 3, 'video sits inside the music panel');
      await shot(A, '16-youtube-panel');
      await A.getByRole('button', { name: 'Pause' }).click();
      for (const P of [A, B]) await P.waitForFunction(() => window.__yt.state === 2);
      await A.getByRole('button', { name: 'Play', exact: true }).click();
      for (const P of [A, B]) await P.waitForFunction(() => window.__yt.state === 1);
      await A.getByRole('button', { name: 'Close' }).click();
      await A.waitForFunction(() => document.getElementById('ytbox').classList.contains('mini'));
      await noHScroll(A, 'youtube mini');
      // B's player reports "embedding disabled": B asks the server to move on, both devices skip.
      await B.evaluate(() => window.__yt.ev.onError({ data: 150 }));
      await B.locator('text=does not allow embedding (error 150)').waitFor();
      await A.getByRole('button', { name: /Music/ }).click();
      await A.waitForFunction(() => document.querySelector('.player .title') && !/YouTube dQw4w9WgXcQ/.test(document.querySelector('.player .title').textContent));
      await A.getByRole('button', { name: 'Close' }).click();
      await B.getByRole('button', { name: 'Close' }).click();
    });

    await step('reconnect: reload restores the match, hints, chat and turn without a new identity', async () => {
      const before = await A.evaluate(() => localStorage.getItem('wd_token'));
      await A.reload();
      await A.locator('.turnbar').waitFor();
      assert.equal(await A.evaluate(() => localStorage.getItem('wd_token')), before);
      assert.equal(await A.locator('.hintline', { hasText: 'JOYFUL' }).count(), 1);
      assert.equal(await A.locator('#theirTiles .tile.open').count(), 2, 'revealed letters survived');
      await A.getByRole('button', { name: 'Chat history' }).click();
      await A.locator('.msg', { hasText: 'hello Bob' }).waitFor();
      await A.getByRole('button', { name: 'Close' }).click();
    });

    await step('play to the end: server declares the winner, both words revealed, stats shown', async () => {
      const need = ['H', 'A', 'Y']; // A already has P via hint; Z was a miss
      const junkB = ['Q', 'X', 'J', 'K', 'V', 'W'];
      for (let guard = 0; guard < 40; guard++) {
        if (await A.locator('.winner').count()) break;
        const p = await turnPage();
        if (p === A) {
          for (const l of need) { const k = A.locator(`.key[data-k="${l}"]`); if (!(await k.isDisabled())) { await k.click(); break; } }
        } else {
          for (const l of junkB) { const k = B.locator(`.key[data-k="${l}"]`); if (!(await k.isDisabled())) { await k.click(); break; } }
        }
        await A.waitForTimeout(250);
      }
      await A.locator('.winner h1').waitFor();
      await B.locator('.winner h1').waitFor();
      assert.match(await A.locator('.winner h1').innerText(), /You won/);
      assert.match(await B.locator('.winner h1').innerText(), /Alice wins/);
      assert.equal(await A.locator('.tile.final').count(), 11, 'both words revealed (6 + 5 letters)');
      const letters = (await B.locator('.tile.final').allInnerTexts()).join('');
      assert.equal(letters, 'HAPPYBANANA', "loser's page now shows both words (own first)");
      assert.match(await A.locator('text=Thanks for playing WordDuel!').innerText(), /WordDuel/);
      assert.ok(!/\bnull\b|undefined/.test(await A.locator('#app').innerText()), 'no stray null/undefined text on the result screen');
      await shot(A, '10-result-win');
      await shot(B, '11-result-lose');
      await noHScroll(A, 'result');
      await A.setViewportSize({ width: 393, height: 727 });
    });

    await step('feedback form saves to the server and confirms', async () => {
      await A.selectOption('select', 'feature');
      await A.fill('textarea', 'Please add a timer mode!');
      await A.getByRole('button', { name: 'Send feedback' }).click();
      await A.locator('text=Your feedback was sent').waitFor();
    });

    await step('rematch needs both players; board resets for new words', async () => {
      await A.getByRole('button', { name: 'Play again' }).click();
      await A.locator('text=Waiting for Bob').waitFor();
      await B.locator('text=Alice wants a rematch').waitFor();
      await B.getByRole('button', { name: 'Play again' }).click();
      await A.locator('#secret').waitFor();
      await B.locator('#secret').waitFor();
    });

    await step('leaderboard lists the finished match (winner first) and explains guest identity', async () => {
      const L = await ctx('Pixel 5');
      await L.goto('/');
      await L.getByRole('button', { name: 'Leaderboard' }).click();
      await L.locator('tbody tr').first().waitFor();
      assert.match(await L.locator('tbody tr').first().innerText(), /Alice/);
      assert.match(await L.locator('.note').innerText(), /clearing site data|unrecoverable/);
      await shot(L, '12-leaderboard');
      await noHScroll(L, 'leaderboard');
      await L.goto('/');
      await L.locator('.byline').waitFor();
      assert.match(await L.locator('.logo').innerText(), /burhan/i);
      await shot(L, '13-home-red');
      await L.getByRole('button', { name: 'Credits' }).click();
      await L.locator('.creditcard').waitFor();
      assert.match(await L.locator('body').innerText(), /Developed with passion by/);
      assert.match(await L.locator('.devname').innerText(), /burhan/i);
      assert.match(await L.locator('body').innerText(), /Great games bring people together/);
      assert.equal(await L.locator('a[href="https://burhan.cypherai.tech/"]').count(), 1);
      await shot(L, '14-credits');
      await noHScroll(L, 'credits');
      await L.context().close();
    });

    await step('custom room code: creator picks a code, it is used; duplicate and invalid codes show clear errors', async () => {
      const C = await ctx('Pixel 5');
      await C.goto('/');
      await C.locator('.gamecard[data-game="wordduel"]').click();
      await C.fill('#nick', 'Carol');
      await C.fill('#customcode', 'duel42');
      await C.getByRole('button', { name: 'Create room' }).last().click();
      await C.locator('text=DUEL42').first().waitFor();
      const D2 = await ctx('Pixel 5');
      await D2.goto('/');
      await D2.locator('.gamecard[data-game="wordduel"]').click();
      await D2.fill('#nick', 'Dan');
      await D2.fill('#customcode', 'DUEL42');
      await D2.getByRole('button', { name: 'Create room' }).last().click();
      await D2.locator('.error', { hasText: 'already in use' }).waitFor();
      await D2.fill('#customcode', 'ab');
      await D2.getByRole('button', { name: 'Create room' }).last().click();
      await D2.locator('.error', { hasText: '4-10 letters or numbers' }).waitFor();
      await shot(D2, '15-custom-code');
      await noHScroll(D2, 'custom code');
      await C.context().close(); await D2.context().close();
    });

    await step('admin: login required, wrong password refused, dashboard shows live data, can close the room', async () => {
      const D = await ctx('Desktop Chrome');
      await D.goto('/admin/');
      await D.locator('input[type=password]').waitFor();
      await shot(D, '13-admin-login');
      await D.fill('input[type=password]', 'wrong');
      await D.getByRole('button', { name: 'Sign in' }).click();
      await D.locator('.error', { hasText: /Wrong username or password/ }).waitFor();
      await D.fill('input[type=password]', 'correct horse battery');
      await D.getByRole('button', { name: 'Sign in' }).click();
      await D.locator('.stat').first().waitFor();
      const stats = await D.locator('.stat .n').allInnerTexts();
      assert.equal(stats[1], '1', 'one completed match');
      assert.equal(stats[4], '1', 'one feedback');
      await shot(D, '14-admin-overview');
      await D.getByRole('tab', { name: 'Feedback' }).click();
      await D.locator('.fb', { hasText: 'Please add a timer mode!' }).waitFor();
      await D.getByRole('button', { name: 'Mark reviewed' }).click();
      await D.locator('.tag.reviewed').waitFor();
      await D.getByRole('tab', { name: 'Matches' }).click();
      await D.locator('tbody tr', { hasText: 'completed' }).first().click();
      await D.locator('.detail h3', { hasText: 'Hint requests' }).waitFor();
      assert.ok((await D.locator('.detail').innerText()).includes('joyful'));
      await D.getByRole('tab', { name: 'Settings' }).click();
      await D.locator('.setgrid').waitFor();
      await shot(D, '15-admin-settings');
      await D.getByRole('tab', { name: 'Rooms' }).click();
      await D.locator('tbody tr').first().waitFor();
      D.on('dialog', (d) => d.accept());
      await D.locator('tbody tr', { hasText: 'Alice' }).getByRole('button', { name: 'Close' }).first().click();
      await A.locator('h2', { hasText: 'This room was closed' }).waitFor({ timeout: 8000 });
      await D.getByRole('tab', { name: 'Music' }).click();
      await noHScroll(D, 'admin music');
      await noHScroll(D, 'admin');
      await D.context().close();
    });

    // ------------------------------------------------------------------ the four extra games, on an iPhone 11 Pro sized screen
    const PHONE = { width: 375, height: 635 };
    const duo = async (game, nameA, nameB) => {
      const P = await ctx('Pixel 5'), Q = await ctx('iPhone 13');
      for (const x of [P, Q]) await x.setViewportSize(PHONE);
      await P.goto('/');
      await P.locator(`.gamecard[data-game="${game}"]`).click();
      await P.fill('#nick', nameA);
      await P.getByRole('button', { name: 'Create room', exact: true }).click();
      await P.locator('.roomcode .big').waitFor();
      const c = (await P.locator('.roomcode .big').innerText()).trim();
      await Q.goto(`/?room=${c}`);
      await Q.fill('#nick', nameB);
      await Q.getByRole('button', { name: 'Join room', exact: true }).click();
      await Q.locator('.roomcode .big').waitFor();
      await P.locator('.pcard .nm', { hasText: nameB }).waitFor();
      assert.ok((await P.locator('.rules').innerText()).length > 40, 'rules are shown in the lobby');
      await P.getByRole('button', { name: /ready/i }).click();
      await Q.getByRole('button', { name: /ready/i }).click();
      return [P, Q, c];
    };
    const fits = async (page, label) => {
      const f = await page.evaluate(() => ({ sh: document.documentElement.scrollHeight, ih: window.innerHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      assert.ok(f.sh <= f.ih + 1, `${label} should fit 375x635 without scrolling (scrollHeight ${f.sh} > ${f.ih})`);
      assert.ok(f.sw <= f.iw + 1, `${label} has horizontal overflow`);
    };
    const whoseTurn = async (pages, sel = '.turnbar.mine') => {
      for (let i = 0; i < 100; i++) {
        for (const x of pages) if (await x.locator(sel).count()) return x;
        await pages[0].waitForTimeout(100);
      }
      throw new Error('nobody has the turn');
    };

    await step('Connect Four: two phones play to a win, the board fits the screen, the winner is ranked on the Connect Four leaderboard', async () => {
      const [P, Q] = await duo('connect4', 'Cora', 'Dev');
      await P.locator('.c4board').waitFor(); await Q.locator('.c4board').waitFor();
      await fits(P, 'connect four'); await fits(Q, 'connect four');
      await shot(P, '20-connect4');
      let mover = await whoseTurn([P, Q]);
      const winner = mover;
      const other = mover === P ? Q : P;
      for (let i = 0; i < 3; i++) {
        await mover.locator('.c4col[data-col="0"]').click();
        await other.locator('.turnbar.mine').waitFor();
        assert.equal(await other.locator('#turnFlash.go').count(), 1, 'turn alert');
        await other.locator('.c4col[data-col="1"]').click();
        await mover.locator('.turnbar.mine').waitFor();
      }
      await mover.locator('.c4col[data-col="0"]').click();
      await winner.locator('h1', { hasText: 'You won!' }).waitFor();
      await other.locator('h1', { hasText: 'wins!' }).waitFor();
      assert.match(await other.locator('.winner').innerText(), /connected four/i);
      await shot(winner, '21-connect4-result');
      // rematch starts straight away
      await winner.getByRole('button', { name: 'Play again' }).click();
      await other.getByRole('button', { name: 'Play again' }).click();
      await P.locator('.c4board').waitFor();
      assert.equal(await P.locator('.c4cell.p0, .c4cell.p1').count(), 0, 'fresh board');
      // leaderboard tab for this game
      const LB = await ctx('Pixel 5');
      await LB.goto('/');
      await LB.getByRole('button', { name: 'Leaderboard' }).click();
      await LB.getByRole('tab', { name: 'Connect Four' }).click();
      await LB.locator('tbody tr').first().waitFor();
      const wname = winner === P ? 'Cora' : 'Dev';
      assert.match(await LB.locator('tbody tr').first().innerText(), new RegExp(wname));
      await LB.context().close();
      await P.context().close(); await Q.context().close();
    });

    await step('Word Chain: letter rule enforced, words appear for both, give up ends the match', async () => {
      const [P, Q] = await duo('chain', 'Cleo', 'Dara');
      await P.locator('.chainneed').waitFor(); await Q.locator('.chainneed').waitFor();
      await fits(P, 'word chain'); await fits(Q, 'word chain');
      const mover = await whoseTurn([P, Q]);
      const other = mover === P ? Q : P;
      const need = (await mover.locator('.chainneed').innerText()).trim();
      assert.equal((await other.locator('.chainneed').innerText()).trim(), need);
      await mover.fill('.chaininput', need === 'T' ? 'apple' : 'tiger');
      await mover.keyboard.press('Enter');
      await mover.locator('.toast', { hasText: `must start with ${need}` }).waitFor();
      await mover.fill('.chaininput', `${need.toLowerCase()}are`);
      await mover.keyboard.press('Enter');
      await other.locator('.chainword', { hasText: `${need}ARE` }).waitFor();
      await other.locator('.turnbar.mine').waitFor();
      assert.match(await other.locator('.turnbar').innerText(), /starting with E/);
      await shot(other, '22-chain');
      await other.fill('.chaininput', 'element');
      await other.keyboard.press('Enter');
      await mover.locator('.chainword', { hasText: 'ELEMENT' }).waitFor();
      await mover.locator('.turnbar.mine').waitFor();
      mover.on('dialog', (d) => d.accept());
      await mover.getByRole('button', { name: 'Give up' }).click();
      await other.locator('h1', { hasText: 'You won!' }).waitFor();
      await mover.locator('h1', { hasText: 'wins!' }).waitFor();
      await P.context().close(); await Q.context().close();
    });

    await step('Tug of War: countdown, tapping pulls the rope, the better tapper wins two rounds', async () => {
      const [P, Q] = await duo('tug', 'Tess', 'Tom');
      await P.locator('.pullbtn').waitFor(); await Q.locator('.pullbtn').waitFor();
      await fits(P, 'tug of war'); await fits(Q, 'tug of war');
      await P.locator('.tugbig.count').waitFor();
      await shot(P, '23-tug-countdown');
      let won = false;
      for (let i = 0; i < 400 && !won; i++) {
        if (await P.locator('.tugbig.go').count()) {
          await P.locator('.pullbtn').click({ delay: 0, force: true });
          if (i % 5 === 0) await Q.locator('.pullbtn').click({ force: true }); // the other player taps slowly
        }
        await P.waitForTimeout(40);
        won = (await P.locator('h1', { hasText: 'You won!' }).count()) > 0;
      }
      assert.ok(won, 'Tess wins the tug of war');
      await Q.locator('h1', { hasText: 'Tess wins!' }).waitFor();
      assert.match(await Q.locator('.winner').innerText(), /tug of war/i);
      await shot(P, '24-tug-result');
      await P.context().close(); await Q.context().close();
    });

    await step('Draw and Guess: the drawing reaches the guesser, the word stays secret, a right guess scores and roles swap', async () => {
      const [P, Q] = await duo('draw', 'Dina', 'Ravi');
      await P.locator('.drawcanvas').waitFor(); await Q.locator('.drawcanvas').waitFor();
      await fits(P, 'draw (first view)'); await fits(Q, 'draw (first view)');
      const drawer = (await P.locator('.turnbar', { hasText: 'Draw this' }).count()) ? P : Q;
      const guesser = drawer === P ? Q : P;
      const word = (await drawer.locator('.turnbar').innerText()).replace('Draw this:', '').trim();
      assert.ok(word.length >= 2);
      assert.ok(!(await guesser.locator('body').innerText()).toUpperCase().includes(`DRAW THIS: ${word}`), 'the guesser never sees the word');
      assert.equal(await drawer.locator('.drawtools').isVisible(), true);
      assert.equal(await guesser.locator('.drawtools').isVisible(), false);
      const box = await drawer.locator('.drawcanvas').boundingBox();
      await drawer.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
      await drawer.mouse.down();
      for (let i = 1; i <= 12; i++) await drawer.mouse.move(box.x + box.width * (0.2 + i * 0.05), box.y + box.height * (0.3 + (i % 3) * 0.1));
      await drawer.mouse.up();
      const ink = () => guesser.evaluate(() => { const c = document.querySelector('.drawcanvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 120 && d[i + 1] > 120) n++; return n; });
      await guesser.waitForFunction(() => { const c = document.querySelector('.drawcanvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 120 && d[i + 1] > 120) return true; return false; });
      assert.ok((await ink()) > 20, 'strokes arrived on the guesser canvas');
      await shot(guesser, '25-draw-guesser');
      await shot(drawer, '26-draw-drawer');
      await fits(drawer, 'draw (drawer)'); await fits(guesser, 'draw (guesser)');
      await guesser.fill('input[aria-label="Your guess"]', 'definitely wrong');
      await guesser.keyboard.press('Enter');
      await drawer.locator('.wrongchips .chip', { hasText: 'definitely wrong' }).waitFor();
      await guesser.fill('input[aria-label="Your guess"]', word.toLowerCase());
      await guesser.keyboard.press('Enter');
      await guesser.locator('.drawreveal .revword', { hasText: word }).waitFor();
      assert.match(await guesser.locator('.drawreveal').innerText(), /\+\d+ points/);
      // after the short reveal the other player becomes the drawer
      await guesser.locator('.turnbar', { hasText: 'Draw this' }).waitFor({ timeout: 12000 });
      await drawer.locator('.turnbar', { hasText: 'is drawing' }).waitFor();
      await P.context().close(); await Q.context().close();
    });
  } catch (e) {
    console.error('\nStopped at first failure:', e.message);
    await A.screenshot({ path: path.join(SHOTS, 'failure-A.png') }).catch(() => {});
    await B.screenshot({ path: path.join(SHOTS, 'failure-B.png') }).catch(() => {});
  }

  const real = errors.filter((e) => !/favicon|Failed to load resource.*(401|404|400|409|429)/.test(e));
  log(real.length === 0, 'no unexpected browser console errors', real.slice(0, 3).join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r[0]).length;
  console.log(`\n${results.length - failed}/${results.length} browser checks passed`);
  process.exit(failed ? 1 : 0);
})();
