# Testing

## What was actually run (last run: all green)
| Suite | Command | Result |
|---|---|---|
| Engine unit tests (28) | `npm test` | 28 / 28 pass |
| Integration tests (28): real Worker + real `GameRoom` code, D1 emulated on SQLite running the real migration | `npm test` | 28 / 28 pass |
| Real-browser end-to-end (19 checks): two mobile-profile Chromium players play a full match | `npm run e2e:server` then `npm run e2e` | 19 / 19 pass (run 3 times in a row after the final fix) |

```bash
npm install
npm test                                     # 56 tests, no browser needed
npm run e2e:server &                          # local server (real Worker code, WebSocket bridge)
npx playwright install chromium               # first time only
E2E_URL=http://127.0.0.1:8788 npm run e2e     # browser test; screenshots in tests/e2e/shots
```

## How the tests relate to Cloudflare
The game rules, SQL, API, admin and Durable Object classes are the **same files that get deployed**. What is simulated in tests:
* **D1** -> Node's built-in SQLite (the same SQL dialect; foreign keys on; the real `0001_initial.sql`).
* **Durable Object runtime** -> a small fake providing storage, hibernatable WebSockets (attachments, `getWebSockets`), alarms and restart-from-storage (the tests delete the room instance and reconnect to prove state survives).
So the tests prove the logic. They do **not** prove Cloudflare-specific configuration - hence the smoke test in DEPLOYMENT.md.

## Required test list -> where it is covered
| # | Requirement | Test |
|---|---|---|
| 1-3 | room create / join / third player rejected | integration: *create room*, *third player is rejected*; browser: *creates a room*, *third player is refused* |
| 4 | nickname validation | engine: *nickname validation*; integration: *nickname / avatar / code validation*, *blocked nickname words* |
| 5-7 | word validation, privacy, both words | engine: *secret word validation*, *snapshots never contain the opponent word*; integration: *lobby ... words stay private*; browser: DOM and storage contain no secret |
| 8-10 | correct / incorrect / multiple occurrences | engine: *correct guess reveals ALL occurrences*, *BANANA example* |
| 11-13 | duplicate, one letter per turn, out of turn | engine: *guess validation*; integration: *full match over websockets* |
| 14-17 | synonym request, popup, manual answer, delivery | integration + browser: synonym workflow (incl. leak refusal) |
| 18-21 | letter request, popup, selection, reveal | engine + integration + browser: letter hint (owner sees B,N; requester sees none) |
| 22-23 | hint limits; declined/expired | engine, integration (alarm-driven expiry), browser (decline) |
| 24 | real-time chat | integration + browser (HTML is rendered as text) |
| 25 | shared music sync | engine, integration, browser (state mirrored; per-user volume) |
| 26-28 | attempts, winner, persistence | engine, integration (D1 rows checked), browser |
| 29-30 | leaderboard, feedback | integration (ranking + tie-breaks), browser |
| 31-33 | admin auth, settings, unauthorized | integration (every endpoint 401 without login, forged cookies, lockout, CSRF, hashed password), browser |
| 34-35 | reconnection, disconnect | integration (restart from storage), browser (reload) |
| 36 | simultaneous guesses | integration: *simultaneous guesses* |
| 37 | mobile responsiveness | browser: no horizontal overflow at 320x568, 375x667, 768x1024, 1280x800 on home, create, join, lobby, word entry, game, result, leaderboard, about, admin |

## Known limitations (honest list)
* **Not yet exercised on real Cloudflare** (`wrangler dev/deploy`, real D1, real DO hibernation): the sandbox that built this had no Cloudflare access. Run the smoke test after deploying. `npm run typecheck` needs `npm install` (the backend was type-checked here against a minimal stub of the Workers types, not the official package).
* **Mobile checks are emulation** (Chromium with Pixel 5 / iPhone 13 profiles and viewport sweeps), not real phones, and not Safari/WebKit.
* **Music sync** is tested at the state level (what both clients are told, server-computed position). Actual audio output/drift on devices was not listened to. Browsers may block autoplay; the UI then shows "Tap to enable audio" (any tap also re-enables it).
* **Pakistani and Indian categories are empty** (copyright). Only three original instrumental loops ship; add licensed tracks via the admin panel.
* **Rate limiting** is in memory per isolate / room (good for chat and WebSocket floods, best effort for room creation and feedback). Add a WAF rule for stronger protection. Admin login lockout is stored in D1.
* **"Used letters disabled for both players":** each player guesses a *different* word, so a letter used by one player is still valid for the other. Each player's used letters are disabled for them; a small pink dot on a key shows the opponent already tried that letter on your word.
* **Leaderboard identity** is per guest token (stored in the browser). Clearing site data means a new guest identity; the UI says so. Nicknames are not unique across the site.
* Settings changes apply to new rooms only (by design, so running matches are not corrupted).
* One Durable Object write per state change (whole-room object); fine for 2 players, not tuned for scale beyond that.
* Free-tier quotas are described in DEPLOYMENT.md and can change.

## Final implementation checklist
- [x] Two-player rooms, invite link, lobby with presence/ready, 3rd player rejected
- [x] Guest tokens (hashed at rest), reconnection without duplicate identity
- [x] Backend-validated secret words, never exposed before the end
- [x] Turn-based single-letter guessing, animated tiles, QWERTY (or A-Z) keyboard, physical keyboard, double-submit protection
- [x] Manual opponent-controlled synonym (2) and letter (1) hints; popups with timer/status; declined/expired/cancelled cost nothing; history for players and admin
- [x] Live chat (validated, rate limited, stored in D1)
- [x] Shared music (server-timed), local volume, autoplay prompt, admin track/category management with licence field
- [x] Attempts/correct/wrong stats, live
- [x] Leaderboard with specified ranking and tie-breaks; guest-identity warning
- [x] Result + Thank-you + feedback (4 types) stored in D1
- [x] Admin: login, overview, matches (search/filter/detail), players, feedback moderation, settings, room inspect/close, activity log
- [x] Single-provider Cloudflare design, no paid services
- [x] Docs: README, SETUP, DEPLOYMENT, ADMIN_GUIDE, TESTING
- [ ] Verified on live Cloudflare infrastructure (do the smoke test)

## Update: custom room codes and admin secrets

58 of 58 unit/integration tests and 20 of 20 browser checks pass. New coverage: custom room code (normalised, joinable, duplicate refused with 409, invalid lengths and symbols refused with 400), admin login following changed secrets (old password stops working), and the admin status endpoint reporting missing or short secrets. Still not run on real Cloudflare.

## Update: YouTube tracks

60 of 60 unit/integration and 21 of 21 browser checks pass. YouTube support is tested with YouTube's iframe API replaced by a scripted stand-in (the sandbox cannot reach YouTube): link parsing, bulk add with duplicates/invalid/blocked links, both players mirroring play/pause, the in-panel and floating video positions, and skipping a video that reports an embedding error. **Not tested with the real YouTube player**: real playback, ads, autoplay rules on real phones and background-tab behaviour. Please try two real devices after deploying.

## Update: YouTube diagnostics and embeddable-only search
YouTube check (disables blocked videos) and the embeddable-only search are tested against stand-ins for the YouTube APIs; the sandbox cannot reach YouTube, so neither was run against the real service.

## Update: R2 / MP3 upload removed, inline chat
The R2 bucket and MP3 upload were removed (music is YouTube-only). Chat is now a box in the bottom bar. Result of the last run: 63 of 63 unit/integration and 21 of 21 browser checks pass. Not tested: real Cloudflare, real YouTube, real phones.
## Update: seek / skip inside a song
(at that time) 65 of 65 unit/integration and 21 of 21 browser checks pass. Covered: server-side seek and +/-10 s skip (clamping, paused stays paused, bad input refused), both players receiving the new position, and the slider and buttons moving a stand-in YouTube player on both devices. Not tested: dragging the slider on a real phone, or seeking in a real MP3/YouTube stream.

## Update: compact game screen and longer hints
- The game screen is checked in the browser suite at 375 x 635 (iPhone 11 Pro with Safari toolbars): it must fit without vertical scrolling, with a hint on the board.
- Synonym hints are free text up to 120 characters (letters, numbers, simple punctuation; no markup). Engine tests cover long sentences and rejection of leaks or markup.
- Last run: 64 of 64 unit/integration, 21 of 21 browser checks. Not tested: a real iPhone.

## Multi-game update (Connect Four, Draw & Guess, Tug of War, Word Chain)
- Last run: 90 of 90 unit/integration tests and 25 of 25 browser checks pass. New coverage: pure mini-game engines (wins, draws, timeouts, tap-rate cap, drawing secrecy), per-game leaderboards, `wrong_game` guards, live drawing relay and reconnect over sockets, alarm-driven timers, old rooms loading as WordDuel, and Playwright runs of all four games on a 375x635 screen (no scrolling asserted).
- Not tested: real Cloudflare (including the new D1 migration), real phones/Safari, touch drawing with a real finger, and tap-speed fairness on real hardware.
