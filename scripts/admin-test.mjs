// Tries the admin sign-in against a RUNNING server and explains the result.
// Local:  npm run admin:test            (server started with: npx wrangler dev)
// Live:   npm run admin:test -- https://wordduel.<you>.workers.dev  "your-admin-password" [username]
import { existsSync, readFileSync } from 'node:fs';

const [base = 'http://localhost:8787', passArg, userArg] = process.argv.slice(2);
let user = userArg ?? 'admin';
let pass = passArg;
if (!pass && existsSync('.dev.vars')) {
  for (const line of readFileSync('.dev.vars', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (m[1] === 'ADMIN_PASSWORD') pass = v;
    if (m[1] === 'ADMIN_USERNAME' && !userArg) user = v.trim();
  }
}
const show = async (label, res) => {
  const text = await res.text();
  console.log(`${label}: HTTP ${res.status}\n   ${text.slice(0, 300).replace(/\n/g, ' ')}`);
  try { return JSON.parse(text); } catch { return {}; }
};

console.log(`\nTesting ${base}  (username "${user}", password ${pass ? pass.length + ' characters' : 'NOT FOUND'})\n`);
try {
  const st = await show('1) status', await fetch(`${base}/api/admin/status`));
  if (st.problems?.length) console.log('   -> FIX: ' + st.problems.join('\n   -> FIX: '));
  if (!pass) { console.log('\nNo password: put ADMIN_PASSWORD in .dev.vars or pass it as the 2nd argument.'); process.exit(1); }
  const res = await fetch(`${base}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) });
  const body = await show('2) login', res);
  const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
  if (res.status === 200 && cookie) {
    const me = await show('3) session check', await fetch(`${base}/api/admin/me`, { headers: { cookie } }));
    console.log(me.ok ? '\nSIGN-IN WORKS with these values. Use exactly this username and password on /admin/.\n' : '\nLogin passed but the session was not accepted. Tell me this output.\n');
  } else {
    const hints = { invalid_credentials: 'Username or password does not match what the SERVER has. Restart "wrangler dev" after editing .dev.vars, and check there are no spaces or # in the password.', locked: 'Locked after too many wrong tries. Run: npm run admin:unlock:local  (or wait 15 minutes).', db_error: 'Database tables missing. Run: npx wrangler d1 migrations apply wordduel-db --local', admin_not_configured: 'SESSION_SECRET missing/short in .dev.vars. Restart wrangler dev after fixing.' };
    console.log('\n' + (hints[body.code] || 'Unexpected answer. Copy this whole output and send it to me; also copy any red error from the "wrangler dev" window.') + '\n');
    process.exit(1);
  }
} catch (e) {
  console.log('Could not reach the server: ' + e.message + '\nIs "npx wrangler dev" running in another terminal window? Is the port 8787?');
  process.exit(1);
}
