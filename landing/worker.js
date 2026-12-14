// polaris.fm: the landing page and its links page, as static files with strict headers, and the Windows installer.
// /download is the latest Polaris-Setup.exe, /latest its version number, /download/v1.2.3 a given version (the app's updater asks for the exact
// version it was told about). The file is streamed from the release build as it is; the app checks its SHA-256.
import home from './index.html';
import links from './links.html';
import scene from './g.js';
import style from './s.css';

const SECURITY = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'Strict-Transport-Security': 'max-age=31536000',
};
const FILES = {
  '/': [home, 'text/html', 600], '/index.html': [home, 'text/html', 600],
  '/links': [links, 'text/html', 600], '/links/': [links, 'text/html', 600],
  '/g.js': [scene, 'text/javascript', 3600], '/s.css': [style, 'text/css', 3600],
};

const RELEASES = 'https://github.com/seek0999v2/Polaris/releases';
async function installer(req, tag) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const src = tag ? `${RELEASES}/download/${tag}/Polaris-Setup.exe` : `${RELEASES}/latest/download/Polaris-Setup.exe`;
  // a given version never changes, so Cloudflare keeps it for a week; "latest" is looked up again every 5 minutes
  const r = await fetch(src, { method: req.method, redirect: 'follow', cf: { cacheEverything: true, cacheTtl: tag ? 604800 : 300 } });
  if (!r.ok) return new Response('That version of Polaris is not available.', { status: r.status === 404 ? 404 : 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const headers = { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="Polaris-Setup.exe"', 'Cache-Control': tag ? 'public, max-age=604800, immutable' : 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': 'https://fortnite.polaris.fm', 'Strict-Transport-Security': 'max-age=31536000' };
  const len = r.headers.get('content-length'); if (len) headers['Content-Length'] = len;
  return new Response(req.method === 'HEAD' ? null : r.body, { headers });
}

// /latest: the newest version number, read from where the release's "latest" link points (no API, no rate limit). The
// app asks this next to the site's release file, so it never settles for an older version while the site catches up.
async function newest(req) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const r = await fetch(`${RELEASES}/latest`, { method: 'HEAD', redirect: 'manual', cf: { cacheEverything: true, cacheTtl: 60 } });
  const m = /\/releases\/tag\/v(\d+\.\d+\.\d+)$/.exec(r.headers.get('location') || '');
  if (!m) return new Response(JSON.stringify({ error: 'unavailable' }), { status: 502, headers: { 'Content-Type': 'application/json' } });
  return new Response(req.method === 'HEAD' ? null : JSON.stringify({ version: m[1] }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff', 'Strict-Transport-Security': 'max-age=31536000' } });
}

export default {
  fetch(req) {
    const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (path === '/download') return installer(req, null);
    if (path === '/latest') return newest(req);
    const m = /^\/download\/(v\d+\.\d+\.\d+)$/.exec(path);
    if (m) return installer(req, m[1]);
    const f = FILES[new URL(req.url).pathname];
    if (!f) return Response.redirect('https://polaris.fm/', 302);
    return new Response(f[0], { headers: { 'Content-Type': `${f[1]}; charset=utf-8`, 'Cache-Control': `public, max-age=${f[2]}`, ...SECURITY } });
  },
};
