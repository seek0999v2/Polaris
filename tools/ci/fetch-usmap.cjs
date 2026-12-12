// CI: download the newest Fortnite type mappings into the exporter folder, so the installer carries a fallback
// for players whose network cannot reach the mappings host. When the host is down, the copy committed in
// tools/mapmine/fallback is used instead. Usage: node tools/ci/fetch-usmap.cjs <out file> [fallback file]
const fs = require('node:fs');
const [out, fallback] = process.argv.slice(2);
if (!out) { console.error('usage: fetch-usmap.cjs <out file>'); process.exit(2); }
(async () => {
  const list = await (await fetch('https://fortnitecentral.com/api/v1/mappings', { signal: AbortSignal.timeout(30000) })).json();
  const pick = list.filter(m => m.url && /\.usmap$/i.test(m.fileName || m.url))
    .sort((a, b) => Date.parse(b.uploaded || 0) - Date.parse(a.uploaded || 0))[0];
  if (!pick) throw new Error('no mappings listed');
  if (!/^https:\/\//.test(pick.url)) throw new Error('mappings url is not https');
  const res = await fetch(pick.url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error('mappings download: HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100000) throw new Error('mappings file is too small: ' + buf.length);
  fs.writeFileSync(out, buf);
  console.log(`mappings: ${pick.fileName} (${pick.meta?.version || '?'}), ${buf.length} bytes`);
})().catch(e => {
  if (fallback && fs.existsSync(fallback)) { fs.copyFileSync(fallback, out); console.log(`mappings host unavailable (${e.message}); using ${fallback}`); return; }
  console.error(e.message); process.exit(1);
});
