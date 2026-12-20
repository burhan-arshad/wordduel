// Runs the local server (wrangler dev) and ALSO saves everything it prints into dev-log.txt
// Run from the project folder:   node scripts/dev-log.mjs
// Use the game in the browser until the error happens, then press Ctrl+C here and send dev-log.txt.
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { platform, release } from 'node:os';

const file = createWriteStream('dev-log.txt', { flags: 'w' });
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
file.write(`DEV LOG ${new Date().toISOString()}  node ${process.version}  ${platform()} ${release()}\n\n`);
const child = spawn('npx wrangler dev', { shell: true, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' } });
const tee = (stream) => (d) => { stream.write(d); file.write(String(d).replace(ANSI, '').replace(/\r/g, '')); };
child.stdout.on('data', tee(process.stdout));
child.stderr.on('data', tee(process.stderr));
child.on('close', (code) => { file.end(`\n[server stopped, exit code ${code}]\n`); });
process.on('SIGINT', () => { child.kill(); setTimeout(() => process.exit(0), 300); });
console.log('Server log is also being saved to dev-log.txt  (press Ctrl+C to stop)\n');
