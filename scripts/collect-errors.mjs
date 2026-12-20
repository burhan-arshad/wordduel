// Collects everything needed to debug the project into ONE text file: error-report.txt
// Run from the project folder (where package.json is):   node scripts/collect-errors.mjs
// Then send error-report.txt (open it, select all, copy / or attach the file).
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { platform, release, arch } from 'node:os';

const OUT = 'error-report.txt';
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
const clean = (s) => s.replace(ANSI, '').replace(/\r/g, '');

function run(title, command, timeoutMs) {
  return new Promise((resolve) => {
    console.log(`> ${title} ...`);
    let out = '';
    const child = spawn(command, { shell: true, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' } });
    const timer = setTimeout(() => { out += `\n[stopped after ${timeoutMs / 1000}s: timeout]\n`; child.kill(); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => { clearTimeout(timer); resolve({ title, command, code, out: clean(out) }); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ title, command, code: -1, out: `could not start: ${e.message}` }); });
  });
}

const info = [];
info.push(`Date:      ${new Date().toISOString()}`);
info.push(`System:    ${platform()} ${release()} ${arch()}`);
info.push(`Node:      ${process.version}`);
info.push(`Folder:    ${process.cwd()}`);
try { const p = JSON.parse(readFileSync('package.json', 'utf8')); info.push(`Project:   ${p.name} ${p.version ?? ''}`); } catch { info.push('package.json: NOT FOUND - run this from the project folder'); }
for (const f of ['migrations/0001_initial.sql', 'migrations/0002_games.sql', 'migrations/0003_multiplayer.sql', 'src/game/dictionary.ts', 'src/game/games.ts', 'tests/helpers/harness.ts']) info.push(`${existsSync(f) ? 'found  ' : 'MISSING'} ${f}`);

const steps = [];
steps.push(await run('Node and npm versions', 'node -v && npm -v', 30_000));
steps.push(await run('Local database migrations', 'npx wrangler d1 migrations list wordduel-db --local', 90_000));
steps.push(await run('Type check (tsc)', 'npx tsc --noEmit', 180_000));
steps.push(await run('All tests (npm test)', 'npm test', 280_000));

// quick summary at the top: failing test names + the "failing tests" block of the test runner
const tests = steps[steps.length - 1].out;
const failedNames = [...new Set(tests.split('\n').filter((l) => /^\s*(✖|not ok)\s/.test(l)).map((l) => l.trim()))];
const idx = tests.indexOf('failing tests:');
const summary = [];
for (const s of steps) summary.push(`${s.code === 0 ? 'OK     ' : 'PROBLEM'} ${s.title} (exit code ${s.code})`);
summary.push('', `Failed tests: ${failedNames.length}`, ...failedNames.slice(0, 80));
const body = steps.map((s) => `\n\n================ ${s.title}  [${s.command}] ================\n${s.out.trim()}`).join('');
const tail = idx >= 0 ? `\n\n================ FAILING TESTS DETAILS ================\n${tests.slice(idx, idx + 60_000)}` : '';

writeFileSync(OUT, `WORDDUEL ERROR REPORT\n=====================\n${info.join('\n')}\n\nSUMMARY\n-------\n${summary.join('\n')}${tail}${body}\n`, 'utf8');
console.log(`\nDone. Everything was saved in:  ${process.cwd()}${platform() === 'win32' ? '\\' : '/'}${OUT}`);
console.log('Send me that file (or open it and copy everything).');
