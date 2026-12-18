// Builds the website (docs/) from the app itself: the renderer's pages and styles, the bundled game data,
// and a browser stand-in for the desktop bridge (web-fc.js). Run `npm run site` before committing a release.
const fs = require('node:fs'), path = require('node:path');
const ROOT = path.join(__dirname, '..', '..'), SRC = path.join(ROOT, 'src', 'renderer'), OUT = path.join(ROOT, 'docs'), WEB = __dirname;
const version = require(path.join(ROOT, 'package.json')).version;

const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
function copyDir(from, to, keep = () => true) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (!keep(a, e)) continue;
    if (e.isDirectory()) copyDir(a, b, keep); else fs.copyFileSync(a, b);
  }
}
function patch(file, edits) {
  let s = fs.readFileSync(file, 'utf8');
  for (const [from, to] of edits) {
    const n = typeof from === 'string' ? s.split(from).length - 1 : (s.match(new RegExp(from.source, from.flags.includes('g') ? from.flags : from.flags + 'g')) || []).length;
    if (n !== 1) throw new Error(`${path.basename(file)}: expected one match for ${from}, found ${n}`);
    s = s.replace(from, to);
  }
  fs.writeFileSync(file, s);
}

// 1. the app's pages, libraries, styles and fonts (not the desktop-only setup and share-render pages)
const APP = path.join(OUT, 'app');
rm(APP);
const SKIP = new Set(['index.html', 'setup.html', 'setup.js', 'setup.css', 'share.html', 'share.js', 'share.css']);
copyDir(SRC, APP, (a) => !(path.dirname(a) === SRC && SKIP.has(path.basename(a))));
// images in the pages point at ../../data/ (the repo's data folder, seen from src/renderer); on the site it sits next to the page
for (const dir of ['pages', 'lib']) for (const e of fs.readdirSync(path.join(APP, dir), { withFileTypes: true })) {
  if (!e.isFile()) continue;   // lib/shaders: generated, no paths in them
  const p = path.join(APP, dir, e.name); const s = fs.readFileSync(p, 'utf8');
  if (s.includes('../../data/')) fs.writeFileSync(p, s.split('../../data/').join('data/'));
}
patch(path.join(APP, 'app.js'), [
  [/^(import \{ wishlist \} from '\.\/lib\/wishlist\.js';)$/m, "$1\nimport { webOnly, webSettings, webDownload, webDoc } from './web.js';"],
  [/^(const pages = \{[^\n]*\};)$/m, "$1\nif (window.__web) Object.assign(pages, { settings: webSettings, stats: webOnly('stats'), download: webDownload, 'download-safety': webDownload, privacy: webDoc('privacy'), license: webDoc('license') });"],
  ['  current = name;\n', "  current = name;\n  if (window.__web && !(window.__viewLink && window.__viewLink.page === name) && location.hash.slice(1) !== (name === 'shop' ? '' : name)) history.pushState(null, '', name === 'shop' ? location.pathname : '#' + name);\n"],
  [/^if \(!linked\(\) && !itemLinked\(\)\) navigate\('shop'\);$/m, "if (!linked() && !itemLinked()) navigate(window.__web ? (location.hash.slice(1) || 'shop') : 'shop');\nif (window.__web) window.addEventListener('popstate', () => { if (!linked() && !itemLinked()) navigate(location.hash.slice(1) || 'shop'); });"],
]);
fs.copyFileSync(path.join(WEB, 'web.js'), path.join(APP, 'web.js'));
fs.copyFileSync(path.join(WEB, 'web.css'), path.join(APP, 'web.css'));
fs.writeFileSync(path.join(APP, 'web-fc.js'), `window.__webVersion = ${JSON.stringify(version)};\n` + fs.readFileSync(path.join(WEB, 'web-fc.js'), 'utf8'));
// the app's own profile reader (src/main/epic-derive.cjs and what it requires), wrapped for the browser, so a website
// sign-in reads the locker, quests, seasons, passes and sprites exactly as the app does
{
  const MAIN = path.join(ROOT, 'src', 'main');
  const mods = ['epic-sprites.cjs', 'passes-lib.cjs', 'winterfest-lib.cjs', 'epic-derive.cjs', 'wrapped-lib.cjs'];
  const body = mods.map((m) => `'./${m}': function (module, exports, require) {\n${fs.readFileSync(path.join(MAIN, m), 'utf8')}\n}`).join(',\n');
  for (const m of mods) for (const r of fs.readFileSync(path.join(MAIN, m), 'utf8').matchAll(/require\(['"]([^'"]+)['"]\)/g)) if (!mods.includes(r[1].replace('./', ''))) throw new Error(`${m} requires ${r[1]}, which the website can't load`);
  fs.writeFileSync(path.join(APP, 'epic-derive.js'), `// built from src/main/${mods.join(', src/main/')} by tools/web/build.cjs\n(function () {\nconst defs = {\n${body}\n};\nconst cache = {};\nfunction req(n) { if (!cache[n]) { const module = { exports: {} }; cache[n] = module; defs[n](module, module.exports, req); } return cache[n].exports; }\nwindow.__polarisDerive = req('./epic-derive.cjs');\nwindow.__polarisWrapped = req('./wrapped-lib.cjs');\n})();\n`);
}

// Every script and style carries a fingerprint of this build's code, so a browser that cached the last deploy never runs
// old and new files together (GitHub Pages lets browsers keep files for 10 minutes). Imports between modules get it too.
const crypto = require('crypto');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const appFiles = walk(APP).sort();
const hash = crypto.createHash('sha1'); for (const p of appFiles) hash.update(path.relative(APP, p) + '\0').update(fs.readFileSync(p));
const stamp = hash.digest('hex').slice(0, 10);
for (const p of appFiles.filter(p => p.endsWith('.js'))) {
  const s = fs.readFileSync(p, 'utf8');
  const out = s.replace(/((?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"]))(\.{1,2}\/[^'"?]+?\.js)\2/g, '$1$3?v=' + stamp + '$2');
  if (out !== s) fs.writeFileSync(p, out);
}

// 2. the game data that ships with the release
const DATA = path.join(OUT, 'data');
rm(DATA);
for (const kind of ['map', 'sprites', 'infinite', 'updates', 'weapons', 'quests', 'winterfest']) copyDir(path.join(ROOT, 'data', kind), path.join(DATA, kind), (a, e) => e.isDirectory() || !/\.md$/i.test(a));
// Ask's lookup indexes over the full cosmetics catalogue (sets, every pass's rewards): built fresh with every site build
{
  const r = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, 'build-ai-index.mjs'), path.join(DATA, 'ai')], { stdio: 'inherit' });
  if (r.status !== 0) console.warn('ai index: not built this time (fortnite-api unreachable?); Ask says it cannot look up sets and passes until the next build');
}

// 3. the page itself
const build = (JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'map', 'markers.json'), 'utf8')).build || '').match(/Release-(\d+\.\d+)/)?.[1];
const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8')
  .split('?v=__VERSION__').join('?v=' + stamp)
  .split('__VERSION__').join(version)
  .split('__BUILD__').join(build ? `Fortnite v${build}` : 'the latest release');
fs.writeFileSync(path.join(OUT, 'index.html'), html);
fs.copyFileSync(path.join(ROOT, 'build', 'icon.png'), path.join(OUT, 'icon.png'));
// any address that isn't a page gets the llama 404 (GitHub Pages serves 404.html for it)
fs.writeFileSync(path.join(OUT, '404.html'), fs.readFileSync(path.join(WEB, '404.html'), 'utf8').replace(/__VERSION__/g, encodeURIComponent(version)));
// the privacy policy and the license, as pages on the site
fs.mkdirSync(path.join(DATA, 'docs'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'PRIVACY.md'), path.join(DATA, 'docs', 'privacy.md'));
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(DATA, 'docs', 'license.md'));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
console.log(`site built: Polaris ${version}, game data ${build || '?'}, code ${stamp}`);
