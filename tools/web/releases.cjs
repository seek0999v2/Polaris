// Publishes Polaris's own release history on the website, so the app and the site never send anyone to GitHub:
//   docs/data/release/latest.json  the newest version: size, SHA-256, date, notes, and its polaris.fm download
//   docs/data/release/all.json     every version with its notes, for the Patch notes page
// Read from the repository's published releases (drafts skipped). Run after tools/web/build.cjs.
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, '..', '..', 'docs', 'data', 'release');
const REPO = 'seek0999v2/Polaris';
(async () => {
  const headers = { 'User-Agent': 'polaris-site-build', Accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {}) };
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, { headers, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('releases: HTTP ' + r.status);
  const list = (await r.json()).filter((x) => !x.draft && !x.prerelease && /^v\d+\.\d+\.\d+$/.test(x.tag_name || ''));
  const rows = list.map((x) => {
    const exe = (x.assets || []).find((a) => a.name === 'Polaris-Setup.exe');
    const version = x.tag_name.slice(1);
    return {
      version, title: x.name || `Polaris ${version}`, published: x.published_at, notes: String(x.body || '').slice(0, 20000),
      size: exe ? exe.size : null,
      sha256: exe && /^sha256:[0-9a-f]{64}$/i.test(exe.digest || '') ? exe.digest.slice(7).toLowerCase() : null,
      download: exe ? `https://polaris.fm/download/v${version}` : null,
    };
  }).sort((a, b) => b.published.localeCompare(a.published));
  if (!rows.length) throw new Error('releases: none published');
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'latest.json'), JSON.stringify({ ...rows[0], built: new Date().toISOString() }));
  fs.writeFileSync(path.join(OUT, 'all.json'), JSON.stringify({ built: new Date().toISOString(), releases: rows }));
  console.log(`releases: ${rows.length}, latest ${rows[0].version} (${rows[0].size} bytes)`);
})().catch((e) => { console.error(e.message); process.exit(1); });
