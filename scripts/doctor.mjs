// Checks your local setup and tells you exactly what to fix. Run: npm run doctor
import { existsSync, readFileSync } from 'node:fs';

const bad = [];
const ok = [];
const say = (cond, good, fix) => (cond ? ok.push(good) : bad.push(fix));

// 1. .dev.vars
if (!existsSync('.dev.vars')) {
  bad.push('.dev.vars is missing. Run: cp .dev.vars.example .dev.vars   (Windows: copy .dev.vars.example .dev.vars) and edit it. The file name must be exactly ".dev.vars" (not .dev.vars.txt).');
} else {
  const vars = {};
  for (const line of readFileSync('.dev.vars', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)$/);
    if (m) vars[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  say((vars.ADMIN_USERNAME ?? 'admin').trim().length > 0, `ADMIN_USERNAME = ${vars.ADMIN_USERNAME ?? 'admin'}`, 'ADMIN_USERNAME is empty.');
  say((vars.ADMIN_PASSWORD ?? '').length >= 8, 'ADMIN_PASSWORD is set (8+ characters)', 'ADMIN_PASSWORD must be at least 8 characters.');
  if (/ #/.test(vars.ADMIN_PASSWORD ?? '') || /^change-me/.test(vars.ADMIN_PASSWORD ?? ''))
    bad.push('ADMIN_PASSWORD still looks like the example text or contains " #" (everything after it is treated as a comment). Choose your own password; wrap it in double quotes if it has special characters.');
  say((vars.SESSION_SECRET ?? '').length >= 32, 'SESSION_SECRET is set (32+ characters)', 'SESSION_SECRET must be at least 32 characters. Make one: openssl rand -base64 48   (or: node -e "console.log(require(\'crypto\').randomBytes(36).toString(\'base64\'))")');
  if (/^replace-with/.test(vars.SESSION_SECRET ?? '')) bad.push('SESSION_SECRET is still the example text. Replace it with a random value.');
}

// 2. wrangler.jsonc
const w = existsSync('wrangler.jsonc') ? readFileSync('wrangler.jsonc', 'utf8') : '';
say(!w.includes('REPLACE_WITH_YOUR_DATABASE_ID'), 'D1 database_id is filled in', 'wrangler.jsonc still has REPLACE_WITH_YOUR_DATABASE_ID. Run: npx wrangler d1 create wordduel-db  and paste the printed database_id there. (Needed for deploy; local dev works without it.)');
say(existsSync('node_modules/wrangler'), 'wrangler is installed', 'Dependencies missing. Run: npm install');

console.log('\nWordDuel doctor\n');
for (const g of ok) console.log('  OK    ' + g);
for (const b of bad) console.log('  FIX   ' + b);
console.log(bad.length ? `\n${bad.length} thing(s) to fix. Then restart "npx wrangler dev".\n` : '\nAll good. If sign-in still fails, see docs/DEPLOYMENT.md -> "Admin cannot sign in".\n');
process.exit(bad.length ? 1 : 0);
