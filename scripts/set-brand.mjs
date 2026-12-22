// Change the site name (and the "by ..." name) everywhere in one go.
//   node scripts/set-brand.mjs "PlayDen" "Jerry"
// It updates: public/js/brand.js, the page title and descriptions, the admin title, the app manifest (name on the phone home screen),
// the maintenance message and the README. Then run `npm test` and refresh the browser (Ctrl+F5).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const [newName, newBy] = process.argv.slice(2);
if (!newName) { console.log('Usage: node scripts/set-brand.mjs "New Name" "By Name"'); process.exit(1); }
if (!/^[A-Za-z0-9][A-Za-z0-9 &'.-]{1,24}$/.test(newName)) { console.log('Use a short name with letters, numbers and spaces only (2 to 25 characters).'); process.exit(1); }

const brandFile = 'public/js/brand.js';
const brand = readFileSync(brandFile, 'utf8');
const oldName = /name: '([^']+)'/.exec(brand)?.[1];
const oldBy = /by: '([^']+)'/.exec(brand)?.[1];
if (!oldName) { console.log('Run this from the project folder (public/js/brand.js was not found).'); process.exit(1); }

const files = ['public/index.html', 'public/admin/index.html', 'public/admin/admin.js', 'public/manifest.webmanifest', 'src/game/engine.ts', 'README.md', 'package.json', 'public/css/style.css'];
for (const f of files) {
  if (!existsSync(f)) continue;
  const text = readFileSync(f, 'utf8');
  const out = text.split(oldName).join(newName);
  if (out !== text) { writeFileSync(f, out); console.log(`updated ${f}`); }
}
writeFileSync(brandFile, brand.replace(`name: '${oldName}'`, `name: '${newName.replace(/'/g, "\\'")}'`).replace(`by: '${oldBy}'`, `by: '${(newBy ?? oldBy).replace(/'/g, "\\'")}'`));
console.log(`updated ${brandFile}\n\nThe site is now called "${newName}" by ${newBy ?? oldBy}. Run "npm test", then refresh the browser with Ctrl+F5.`);
