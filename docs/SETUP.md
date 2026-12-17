# Setup (local development)

## 1. Prerequisites
1. **Cloudflare account** - free at https://dash.cloudflare.com/sign-up (verify your email). No card is needed for the free plan.
2. **Node.js LTS** (v20 or v22): https://nodejs.org/ - check with `node -v`.
3. **Wrangler CLI** is installed per project by `npm install` (it is in `devDependencies`); run it with `npx wrangler`. A global install is optional: `npm i -g wrangler`.

## 2. Install and log in
```bash
cd wordduel
npm install
npx wrangler login        # opens a browser to authorize Wrangler with your Cloudflare account
```

## 3. Create the D1 database
```bash
npx wrangler d1 create wordduel-db
```
Copy the printed `database_id` into `wrangler.jsonc` (replace `REPLACE_WITH_YOUR_DATABASE_ID`).

## 4. Run the migration (schema + seed music categories/tracks)
```bash
npx wrangler d1 migrations apply wordduel-db --local     # local dev database
npx wrangler d1 migrations apply wordduel-db --remote    # production (later)
```

## 5. Durable Objects (nothing to run)
`wrangler.jsonc` already declares the `GameRoom` class with `"new_sqlite_classes": ["GameRoom"]`, which creates the **SQLite-backed** Durable Object namespace on first deploy. Do not rename the class without adding a new migration tag.

## 6. Secrets / environment
```bash
cp .dev.vars.example .dev.vars
```
Edit `.dev.vars`:
| Name | Purpose |
|---|---|
| `ADMIN_USERNAME` | admin login name (default `admin`) |
| `ADMIN_PASSWORD` | admin password, **8+ characters**. The login is exactly `ADMIN_USERNAME` + `ADMIN_PASSWORD`; change them and restart (or redeploy) and the new values work immediately |
| `SESSION_SECRET` | **32+ random characters** used to sign admin sessions. Generate: `openssl rand -base64 48`. If it is missing/short the admin API refuses to run. |

`.dev.vars` is git-ignored. Never put these values in frontend files.

## 7. Run locally
```bash
npx wrangler dev
```
Open http://localhost:8787 in two different browser profiles (or one normal + one private window): they are two guests. Open http://localhost:8787/admin/ for the dashboard.

## 8. Optional: R2 for music
Not needed. The bundled tracks are static files in `public/music/`. To use R2 for a larger library: `npx wrangler r2 bucket create wordduel-music`, uncomment the `r2_buckets` block in `wrangler.jsonc`, and add a Worker route that streams objects (not included, to stay within "no unnecessary features"). Public `https://` links can also be added as tracks in the admin panel.

## 9. Regenerating the bundled music
`npm run music:generate` re-creates the three original synthesized loops (they contain no third-party copyright).

## Troubleshooting
* *Admin cannot sign in* - run `npm run doctor`, then see "Admin cannot sign in - fix list" in docs/DEPLOYMENT.md.
* *"Admin is disabled: set the SESSION_SECRET"* - `.dev.vars` missing or secret shorter than 32 chars.
* *D1 errors in dev* - run the `--local` migration command again.
* *Port in use* - `npx wrangler dev --port 8790`.
