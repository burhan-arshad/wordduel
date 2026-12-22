// The site name, the phone settings and the installable app files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const BRAND = { name: /name: '([^']+)'/.exec(read('public/js/brand.js'))![1], by: /by: '([^']+)'/.exec(read('public/js/brand.js'))![1] };

test('the site has its own name (WordDuel is only one of the games); the top byline uses brand.js', () => {
  const html = read('public/index.html');
  assert.notEqual(BRAND.name, 'WordDuel');
  assert.ok(html.includes(`<title>${BRAND.name}`), 'page title');
  assert.ok(html.includes(`content="${BRAND.name}"`), 'home screen title');
  assert.ok(!/WordDuel/.test(html), 'no old name in the page shell');
  assert.ok(read('public/admin/index.html').includes(BRAND.name) && !/WordDuel/.test(read('public/admin/index.html')));
  const app = read('public/js/app.js');
  assert.match(app, /BRAND\.by/);
  assert.ok(!/class: 'byline' \}, 'by ', h\('b', \{\}, 'Burhan'/.test(app), 'the top byline is not Burhan any more');
  assert.match(read('public/js/games.js'), /name: 'WordDuel'/, 'the WordDuel game keeps its own name');
});

test('phone setup: viewport for notches and keyboards, manifest with icons that exist, 16px inputs, no double-tap zoom', () => {
  const html = read('public/index.html');
  assert.match(html, /viewport-fit=cover/); assert.match(html, /interactive-widget=resizes-content/);
  assert.match(html, /rel="manifest"/); assert.match(html, /apple-touch-icon/); assert.match(html, /apple-mobile-web-app-capable/);
  const mf = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(mf.short_name, BRAND.name); assert.equal(mf.display, 'standalone');
  const sizes = mf.icons.map((i: any) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  for (const i of mf.icons) assert.ok(existsSync(join(root, 'public', i.src)), i.src);
  const css = read('public/css/style.css');
  assert.match(css, /input, textarea, select, \.invite input \{ font-size: 16px; \}/);
  assert.match(css, /touch-action: manipulation/);
  assert.match(css, /overscroll-behavior-y: none/);
});
