# Deployment (Cloudflare only)

Everything deploys as **one Worker** named `wordduel`.

## 0. Zero to live - the complete checklist
Do these in order, in a terminal inside the project folder. (Windows: use PowerShell; replace `cp` with `copy`.)

1. **Install tools**: Node.js 20 or 22 from https://nodejs.org, then `npm install`.
2. **Log in**: `npx wrangler login` (a browser opens; click Allow). Free Cloudflare account is enough.
3. **Create the database**: `npx wrangler d1 create wordduel-db`. Copy the printed `database_id` into `wrangler.jsonc` (replace `REPLACE_WITH_YOUR_DATABASE_ID`).
3b. **Create the file storage for MP3 uploads**: `npx wrangler r2 bucket create wordduel-music`. (If it says R2 is not enabled, open Cloudflare dashboard -> R2 Object Storage and enable it once; the free plan includes 10 GB. Do not want uploads? Delete the `r2_buckets` line in `wrangler.jsonc`.)
4. **Create tables**: `npx wrangler d1 migrations apply wordduel-db --remote` and answer `y`.
5. **Set the two secrets** (you are asked to type each value; do not pipe them with `echo`):
   * `npx wrangler secret put ADMIN_PASSWORD` - your admin password, 8+ characters.
   * `npx wrangler secret put SESSION_SECRET` - 32+ random characters (make one with `openssl rand -base64 48`, or `node -e "console.log(require('crypto').randomBytes(36).toString('base64'))"`).
   * Admin user name: edit `"vars": {"ADMIN_USERNAME": "admin"}` in `wrangler.jsonc` if you want another one.
   * Wrangler may say the Worker does not exist yet and offer to create it: answer `y`. If you prefer, run step 6 first and then step 5.
6. **Deploy**: `npx wrangler deploy`. It prints `https://wordduel.<your-subdomain>.workers.dev`.
7. **Sign in to admin**: open `https://wordduel.<your-subdomain>.workers.dev/admin/`. Username = `ADMIN_USERNAME` (default `admin`), password = what you typed in step 5. If you change a secret later, run `npx wrangler deploy` again (or put the secret again) and use the new value.
8. **Smoke test** (section 5 below), then share the link.

To test on your own computer first: `cp .dev.vars.example .dev.vars`, edit it, run `npm run doctor`, then `npx wrangler d1 migrations apply wordduel-db --local` and `npx wrangler dev` (open http://localhost:8787 and http://localhost:8787/admin/).

### Admin cannot sign in - fix list
Open `/admin/` first: a red notice above the form names the problem if one of these applies.

| Symptom | Fix |
|---|---|
| Red notice: SESSION_SECRET or ADMIN_PASSWORD missing/short | Local: fix `.dev.vars`, restart `wrangler dev`. Live: `npx wrangler secret put ...`, then `npx wrangler deploy`. |
| Red notice or error: database tables are missing | Run the migration: `--local` for `wrangler dev`, `--remote` for the live site. |
| "Wrong username or password" | Username is `ADMIN_USERNAME` (default `admin`), not your nickname or email. Password is exactly `ADMIN_PASSWORD`. In `.dev.vars` wrap passwords with special characters in double quotes: `ADMIN_PASSWORD="my pass#word"`. Tick "Show password" to check what you typed. |
| "Too many failed attempts" (5 wrong tries lock for 15 min) | Wait, or clear the lock: `npm run admin:unlock:local` (local) or `npm run admin:unlock:remote` (live). |
| Signs in, then bounces back to the login | Browser blocks the cookie: do not open the page inside an embedded/in-app browser; use normal Chrome or Safari. On the live site use the `https://` URL. |
| Nothing changes after editing `.dev.vars` | Stop `wrangler dev` (Ctrl+C) and start it again; `.dev.vars` is read at start-up. |
| `npm run doctor` | Checks `.dev.vars` and `wrangler.jsonc` and prints exactly what to fix. |

## 1. One-time production setup
```bash
npx wrangler login
npx wrangler d1 create wordduel-db                 # if not done yet; paste database_id into wrangler.jsonc
npx wrangler d1 migrations apply wordduel-db --remote
npx wrangler secret put ADMIN_PASSWORD             # 8+ chars
npx wrangler secret put SESSION_SECRET             # 32+ random chars (openssl rand -base64 48)
# optional: change the admin user name in wrangler.jsonc ("vars": {"ADMIN_USERNAME": "..."})
```

## 2. Deploy
```bash
npx wrangler deploy
```
Wrangler uploads the Worker, the static `public/` folder, creates the SQLite Durable Object class (migration tag `v1`) and prints your URL: `https://wordduel.<your-subdomain>.workers.dev`.

## 3. HTTPS / WSS
Automatic. `*.workers.dev` and custom domains are HTTPS-only, so the app uses `wss://` automatically (`location.protocol === 'https:'`). The admin cookie is marked `Secure` on HTTPS.

## 4. Custom domain (optional)
1. Add your domain to Cloudflare (Websites -> Add a site) and switch its nameservers.
2. Workers & Pages -> `wordduel` -> Settings -> Domains & Routes -> **Add -> Custom domain**, e.g. `wordduel.example.com`.
   Or in `wrangler.jsonc`: `"routes": [{ "pattern": "wordduel.example.com", "custom_domain": true }]` and redeploy.

## 5. Production smoke test (do this once)
1. Open the URL on your phone and on a laptop; create a room on one, join via the invite link on the other.
2. Play a few turns, request a synonym hint and a letter hint, send a chat message, change the music track.
3. Finish the match; check the leaderboard and submit feedback.
4. Open `/admin/`, sign in, confirm overview numbers, feedback and the match record.
5. Optional: `npx wrangler tail` while testing to watch logs.

## 6. Recommended hardening
* Add a Cloudflare **WAF rate-limiting rule** for `/api/*` (the built-in limiters are per-isolate, best effort).
* Keep `SESSION_SECRET` and `ADMIN_PASSWORD` only as Wrangler secrets.
* Rotate the admin password: `npx wrangler secret put ADMIN_PASSWORD` then `npx wrangler deploy`. The new value works immediately and the old one stops working. Changing `SESSION_SECRET` signs every admin out.

## Free-tier notes (verify current numbers at https://developers.cloudflare.com/workers/platform/pricing/ , .../durable-objects/platform/pricing/ and .../d1/platform/pricing/)
Cloudflare's free plan has daily limits, roughly: Workers 100,000 requests/day; Durable Objects 100,000 requests/day plus a duration allowance, with incoming WebSocket messages counted at a reduced ratio; D1 about 5 million rows read and 100,000 rows written per day. These can change.
How WordDuel stays small: static files are served without invoking the Worker; each room is one hibernating Durable Object (no cost while idle); D1 is written when a match finishes, plus one row per chat message and a few for hints/feedback; `maxActiveRooms` (admin setting) caps usage.
**Free tiers are not unlimited.** If you hit a limit, Cloudflare returns errors until the daily reset (Workers) - players would see failed requests. Watch the dashboard, and consider the paid Workers plan if the game becomes popular.


## Uploading MP3 files (R2) and custom domain

* **Uploads survive deployments.** Files you upload in Admin -> Music -> *Upload an MP3* are stored in the R2 bucket, not in Git, so `git push` / redeploys never remove them. You only need the bucket to exist (step 3b) before the first deploy, because the Worker is bound to it.
* **Quality / size:** max 15 MB per file. Export at 64 kbps to save space (about 2 MB for 4 minutes, so roughly 5,000 songs fit in the free 10 GB). With ffmpeg: `ffmpeg -i input.mp3 -b:a 64k output.mp3`.
* **Own domain:** Workers & Pages -> `wordduel` -> Settings -> Domains & Routes -> Add -> *Custom domain* -> enter a sub-domain such as `wordduel.cypherai.tech` (the domain must be on the same Cloudflare account). Cloudflare creates the DNS record and certificate for you. Prefer a sub-domain: it keeps your main site and the game separate. Keep the workers.dev address too if you like.
