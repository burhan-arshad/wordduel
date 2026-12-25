# PlayDen

PlayDen is a free place to play real-time games with friends on your phone (2 to 4 players). **WordDuel** is one of the games. (Technical names such as the `wordduel-db` database keep their old name on purpose, so nothing has to be recreated.)

A free, real-time, two-player word guessing duel. Each player secretly picks a word, then they take turns guessing one letter of the other's word. Stuck? Ask your opponent for a hint - **they** decide what to give you. Includes live chat, synchronized shared music, a feedback form and a secure admin dashboard.

Everything runs on **one Cloudflare Worker**: static frontend (Workers Static Assets), API (Workers), one SQLite-backed **Durable Object per room** (WebSockets with the Hibernation API) and **D1** for persistent records. No other provider, no paid service.

![game](docs/screenshots/05-game.png)

## Quick start (local)

```bash
npm install
cp .dev.vars.example .dev.vars          # then edit ADMIN_PASSWORD and SESSION_SECRET
npx wrangler d1 migrations apply wordduel-db --local
npx wrangler dev                         # http://localhost:8787
```
Open the URL in two to four browser windows (a normal one and private ones) to play every side. Admin: `/admin/`.
Full steps: [docs/SETUP.md](docs/SETUP.md) - deploy: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) - admin: [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) - tests: [docs/TESTING.md](docs/TESTING.md).

## Games (pick one on the home page)
| Game | Idea |
|---|---|
| WordDuel | Secret words, letter guessing, hints (original game) |
| Connect Four | 7x6 board, drop discs, get four in a row |
| Draw & Guess | One draws a secret word live, the other guesses; 4 rounds, roles swap |
| Tug of War | Tap as fast as you can, best of 3 rounds |
| Word Chain | Each word starts with the last letter of the previous one; the timer shrinks |

All games share the room link, chat, synced YouTube music, rematch, and the "your turn" alert. Game logic is server-side (`src/game/engine.ts` for WordDuel, `src/game/games.ts` for the others); UIs are in `public/js/games.js`. **Upgrading an existing deployment: run `npx wrangler d1 migrations apply wordduel-db --remote` again (migration 0002 adds the `game` column).**

## How WordDuel works
1. Create a room (nickname + avatar + **2, 3 or 4 players**) and send the invite link; the friends join until the room is full (one more is refused).
2. Everybody presses **Ready** (the match starts when the room is full and all are ready), then each player chooses a secret word (3-12 letters by default, A-Z).
3. Players alternate, one letter per turn. All copies of a correct letter are revealed. First to reveal the other's word wins.
4. **Hints (manual, never automatic):** a player can ask for up to 2 *synonym* hints and 1 *letter* hint. The opponent gets a popup, types a synonym or picks a letter from their own word, and sends it. Declined / expired / cancelled requests cost nothing.
5. After the match: stats, both words, rematch, feedback form.

## Fair-play design
* The server holds both words and decides every result. The browser only sends *intents* (`guess A`, `ready`, ...).
* A player's snapshot never contains the opponent's word before the match ends (verified by tests that scan every message a client received).
* Words, tokens and passwords are never put in `localStorage`; only an opaque guest token and the room code are stored. Tokens are stored hashed (SHA-256); admin passwords with PBKDF2.
* Every WebSocket must authenticate in its first message, membership is re-checked on every message, messages are size- and rate-limited.

## Project layout
```
public/            static frontend (index.html, css/, js/, music/, admin/)
src/index.ts       Worker router
src/api/           public REST API          src/admin/        admin API (cookie session, CSRF header)
src/game/          engine.ts = ALL game rules (pure, unit tested), settings.ts
src/durable-objects/GameRoom.ts   one room = one Durable Object (WebSockets, alarms)
src/database/      D1 queries               src/utils/        crypto, validation, rate limiting
migrations/0001_initial.sql       D1 schema + seed data
migrations/0002_games.sql         adds the `game` column (multi-game hub)
tests/             unit + integration + real-browser tests
scripts/generate-music.mjs        regenerates the bundled original music loops
```

## Status - please read
Built and tested end to end **locally**: 90 automated unit/integration tests plus a 25-check real-browser test pass (see [docs/TESTING.md](docs/TESTING.md)). It has **not yet been run on real Cloudflare infrastructure** (no network / Wrangler in the build sandbox), so do the production smoke test in the deployment guide after your first `wrangler deploy`. See "Known limitations" in [docs/TESTING.md](docs/TESTING.md).

Credits: *Developed with passion by Burhan* - https://burhan.cypherai.tech/

## Design notes

- Black and red theme (CSS variables at the top of `public/css/style.css`).
- All avatars and icons are original inline SVG (`public/js/avatars.js`, `public/js/ui.js`); the UI contains no emoji.
- Developer name shows on the home page; full credits live on their own Credits screen.

## Custom room codes

On the Create room screen the host can type their own code (4-10 letters or numbers, e.g. `FRIENDS`). Leave it empty for a random 6-character code. A code that is already in use is refused with a clear message; a code from a closed room becomes reusable 15 minutes after it closed. Anyone who knows a code can join an open seat, so short or obvious codes are guessable.

## Admin sign-in

The login is exactly `ADMIN_USERNAME` + `ADMIN_PASSWORD` (8+ characters), together with `SESSION_SECRET` (32+ characters). Locally put them in `.dev.vars`; in production use `npx wrangler secret put`. If something is missing or too short, the admin login page shows a red notice that says which one. Changing the secrets and restarting is enough; no database edit is needed.

## YouTube music

Add songs by pasting YouTube links in Admin -> Music. They play for both players through YouTube's official embedded player, so no MP3 files need to be downloaded or uploaded. See docs/ADMIN_GUIDE.md.

## 2 to 4 players

Every game works with 2, 3 or 4 players. The host picks the room size when creating the room; with 2 players every game plays exactly like the original duel.

| Game | With 3 or 4 players |
| --- | --- |
| WordDuel | The words form a **circle**: you guess the word of the player who plays right after you, and the player before you guesses yours. Hints are asked from the owner of the word you are guessing. First to uncover a whole word wins. |
| Tug of War | Everybody pulls for themselves: get 80 taps ahead of the best of the others to win the round, or have the most taps when time is up. Best of 3 rounds. |
| Word Chain | Turns go round the table. Running out of time or giving up knocks you out; the others play on and the last one in wins. 2 hints per player. |
| Draw & Guess | Everybody draws twice (6 rounds with 3 players, 8 with 4). Anybody can guess; anybody can ask the drawer for the one hint per word. |
| Connect Four | Bigger board (8x7 for 3 players, 9x7 for 4), one colour per player. |
| Minesweeper Duel | 7x6 with 8 bombs for 3 players, 8x6 with 10 bombs for 4. A bomb knocks you out, the last one standing wins. |
| Tic-Tac-Toe | 4x4 board for 3 players, 5x5 for 4 (three in a row); everybody starts one round, the most rounds won wins. Marks: X, O, triangle, square. |
| Emoji Quiz | All answer at once; first correct answer scores. |
| Memory Match | Bigger board (5x4 / 6x4); most pairs wins. |
| Word Scramble | All answer at once; first correct answer scores. |
| Emoji Charades | Everybody describes twice; anybody can guess. |
| Typing Race / Word Guess / Code Quiz / Crack the Code | Everybody plays the same round; the first one to finish or answer scores. Crack the Code goes in turns. |

**Database:** run the new migration (`migrations/0003_multiplayer.sql`) once: `npm run db:migrate:remote` (and `db:migrate:local` for local testing). It adds the player count to `game_matches` and lets `match_statistics` store seats 0-3.

## Dictionary, harder drawings and more games

- **Word Chain only accepts real English words.** The built-in dictionary (`src/game/dictionary.ts`, about 78,000 everyday words, generated from the `word-list` package filtered by real-world use) is checked on the server, so made-up words are refused and the player keeps their turn.
- **Draw & Guess is harder.** About 400 words in 11 categories (animals, objects, places, Pakistan, food, actions, ideas, jobs, nature, fun, fantasy). Two thirds of the rounds use a hard word. Guessers see the category and a Hard/Medium badge. Change `DRAW.HARD_SHARE` to make it easier or harder.
- **Memory Match:** flip two cards, find pairs; a match gives another turn. 4x4 / 5x4 / 6x4 cards for 2 / 3 / 4 players.
- **Word Scramble:** unscramble the letters; category shown at once, the first letter after 12 seconds; another real word with the same letters also counts.
- **Emoji Charades:** like Draw & Guess, but the describer can only use emoji (up to 10) to hint at a secret phrase.

## Games for CS students

- **Typing Race:** everybody types the same code line, command or quote; finishing first gives the most points. The server checks the text and caps the typing speed, so pasting does not work. 3 rounds.
- **Word Guess:** a secret 5 letter word, 6 guesses each, real dictionary words only. Green / yellow / grey clues. You see your own letters, the others only see your colours.
- **Code Quiz:** guess the output of Python, JavaScript and C snippets, plus CS trivia (bits, algorithms, networks, Git). First correct answer scores; a wrong answer locks you out of that question.
- **Crack the Code:** Bulls and Cows. Find the hidden 4 digit code; everybody sees all guesses.

All four work with 2, 3 and 4 players. Add your own typing texts in `TYPING_TEXTS` and quiz questions in `CODE_QUESTIONS` (`src/game/games.ts`).

## Classic timepass games

- **Ludo:** 4 tokens each, a 6 brings a token out, captures send tokens home (not on star squares), a 6 rolls again (three 6s lose the turn), exact number to finish. The server rolls the dice. If a player is too slow (30 s) the server rolls / moves for them.
- **Name Place Animal Thing:** a letter, four boxes, 60 seconds. When somebody presses STOP the others have 10 seconds. Then everybody can reject fake answers (majority of the others decides). Unique answer 10 points, shared 5. 5 rounds.
- **Hand Cricket:** everybody picks 1-6 at the same time; the batter is OUT when any other player picked the same number. Everybody bats once (12 balls max).
- **Snakes & Ladders:** classic 10x10 board with 8 snakes and 8 ladders, exact number needed for 100.

All four work with 2, 3 and 4 players.

## Look and fonts

The look is "sticker paper": cream background with a dot grid, thick ink outlines, hard offset shadows and flat bright colours (no glows, no gradients). Fonts are self-hosted from `public/fonts/` (Lilita One for headings and buttons, Nunito for text), both under the SIL Open Font License (the licence files are next to the fonts). The colours are variables at the top of `public/css/style.css` (`--bg`, `--ink`, `--violet` is the main red-orange, `--amber` the yellow...), so a different palette is a few lines.

