// New-version check against the GitHub release of this repository (package.json "repository").
// Polaris has no self-updater: this only tells the user that a newer installer exists and where it is.
const https = require('node:https');

module.exports = function createRelease({ app, get, set, send, notify }) {
  const pkg = require('../../package.json');
  const repo = String(process.env.POLARIS_RELEASE_REPO || (pkg.repository && pkg.repository.url) || pkg.repository || '')
    .replace(/^github:/, '').replace(/^git\+/, '').replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
  const HOUR = 60 * 60 * 1000;
  let latest = null, inFlight = null;

  const parse = (v) => String(v || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const newer = (a, b) => { const x = parse(a), y = parse(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

  function fetchJson(url, hops = 0) {
    return new Promise((resolve, reject) => {
      const req = https.get(url, { headers: { 'User-Agent': 'Polaris/' + app.getVersion(), Accept: 'application/vnd.github+json' }, timeout: 15000 }, (r) => {
        if ([301, 302, 307, 308].includes(r.statusCode) && r.headers.location && hops < 3) { r.resume(); return fetchJson(r.headers.location, hops + 1).then(resolve, reject); }
        let body = ''; r.setEncoding('utf8'); r.on('data', (d) => { body += d; });
        r.on('end', () => { if (r.statusCode !== 200) return reject(new Error('HTTP ' + r.statusCode)); try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
      });
      req.on('timeout', () => req.destroy(new Error('timed out')));
      req.on('error', reject);
    });
  }

  async function check(manual = false) {
    if (!repo) throw new Error('NO_REPOSITORY');
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const r = await fetchJson(`https://api.github.com/repos/${repo}/releases/latest`);
      const version = String(r.tag_name || '').replace(/^v/i, '');
      if (!/^\d+\.\d+\.\d+/.test(version)) throw new Error('release has no version tag');
      const asset = (r.assets || []).find(a => /\.exe$/i.test(a.name || ''));
      latest = {
        version, current: app.getVersion(), newer: newer(version, app.getVersion()),
        page: r.html_url, download: asset ? asset.browser_download_url : r.html_url, size: asset ? asset.size : 0,
        published: r.published_at || null, checked: Date.now(),
      };
      set('release', latest);
      if (latest.newer) {
        send('release:latest', latest);
        if (!manual && get('releaseNotified', '') !== version) { set('releaseNotified', version); notify(`Polaris ${version} is out`, 'Open Polaris to download the new version.', 'settings'); }
      }
      return latest;
    })().finally(() => { inFlight = null; });
    return inFlight;
  }

  function schedule() {
    setTimeout(() => check().catch(() => {}), 20 * 1000);
    setInterval(() => check().catch(() => {}), 6 * HOUR);
  }

  return { check, schedule, latest: () => latest || get('release', null), repo: () => repo, newer };
};
