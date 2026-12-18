# WordDuel

A free, real-time, two-player word guessing duel. Each player secretly picks a word, then they take turns guessing one letter of the other's word. Stuck? Ask your opponent for a hint - **they** decide what to give you. Includes live chat, synchronized shared music, a leaderboard, a feedback form and a secure admin dashboard.

Everything runs on **one Cloudflare Worker**: static frontend (Workers Static Assets), API (Workers), one SQLite-backed **Durable Object per room** (WebSockets with the Hibernation API) and **D1** for persistent records. No other provider, no paid service.

![game](docs/screenshots/05-game.png)

## Quick start (local)

```bash
npm install
cp .dev.vars.example .dev.vars          # then edit ADMIN_PASSWORD and SESSION_SECRET
npx wrangler d1 migrations apply wordduel-db --local
npx wrangler dev                         # http://localhost:8787
```
Open the URL in two browser windows (one normal, one private) to play both sides. Admin: `/admin/`.
Full steps: [docs/SETUP.md](docs/SETUP.md) - deploy: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) - admin: [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) - tests: [docs/TESTING.md](docs/TESTING.md).

## Games (pick one on the home page)
| Game | Idea |
|---|---|
| WordDuel | Secret words, letter guessing, hints (original game) |
| Connect Four | 7x6 board, drop discs, get four in a row |
| Draw & Guess | One draws a secret word live, the other guesses; 4 rounds of 2 minutes, roles swap; the guesser can ask the drawer for 1 hint per word |
| Tug of War | Tap as fast as you can (a long rope: it takes many taps), best of 3 rounds of 12 s |
| Word Chain | Each word starts with the last letter of the previous one; 45 s per word, shrinking slowly; 2 hints per game for any letter |
| Minesweeper Duel | Student edition: take turns opening boxes (Pen, Chai, Samosa...). Open a bomb (Surprise Test, Load Shedding...) and you lose |
| Tic-Tac-Toe | Classic 3x3, best of 3 rounds, X and O have their own colours |
| Emoji Quiz | Guess student things from emoji and clues; the first correct answer scores, 10 questions |

All games share the room link, chat, synced YouTube music, rematch, "your turn" alert and a per-game leaderboard. Game logic is server-side (`src/game/engine.ts` for WordDuel, `src/game/games.ts` for the others); UIs are in `public/js/games.js`. **Upgrading an existing deployment: run `npx wrangler d1 migrations apply wordduel-db --remote` again (migration 0002 adds the `game` column).**

## How WordDuel works
1. Create a room (nickname + avatar) and send the invite link; the friend joins (a third player is refused).
2. Both press **Ready**, then each chooses a secret word (3-12 letters by default, A-Z).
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
