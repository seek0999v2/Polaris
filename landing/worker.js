// polaris.fm: the page (index.html, x.css and the scene in x.js), with strict headers, and the Windows installer.
// /download is the latest Polaris-Setup.exe, /latest its version number, /download/v1.2.3 a given version (the app's updater asks for the exact
// version it was told about). The file is streamed from the release build as it is; the app checks its SHA-256.
import home from './index.html';
import style from './x.css';
import script from './x.js';


const SECURITY = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'Strict-Transport-Security': 'max-age=31536000',
};
const YEAR = 31536000;
const FILES = {
  '/': [home, 'text/html', 600], '/index.html': [home, 'text/html', 600],
  '/x.css': [style, 'text/css', 3600], '/x.js': [script, 'text/javascript', 3600],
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

// /l/<id>: a shared locker or sprite collection. Link previews (X, Discord, iMessage, WhatsApp, Telegram, Slack, Reddit, Facebook and
// Instagram DMs) read the tags in this page, so it is made per link here: the owner's name if they showed it, what's
// in the locker, and the card the app drew. People who open it go straight on to the locker on fortnite.polaris.fm.
const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n = (x) => Number(x || 0).toLocaleString('en-US');
const ago = (d) => d >= 730 ? `${Math.floor(d / 365)} years` : d >= 365 ? 'over a year' : d >= 60 ? `${Math.floor(d / 30)} months` : `${d} days`;
export function sharePage(id, s) {
  const site = `https://fortnite.polaris.fm/#${s?.kind === 'sprites' ? 'sp' : 'l'}/${id}`, self = `https://polaris.fm/l/${id}`, img = `https://api.polaris.fm/v1/share/${id}.jpg`;
  let title, desc, alt;
  if (s?.kind === 'sprites') {
    const m = s.summary || {};
    title = s.name ? `${s.name}’s Fortnite sprites` : 'A Fortnite sprite collection';
    desc = `${n(m.owned)} of ${n(m.total)} sprite variants, ${n(m.mastered)} mastered.` + (m.complete ? ` ${n(m.complete)} sprite${m.complete === 1 ? '' : 's'} complete.` : '');
    alt = `${title}: ${n(m.owned)} variants`;
  } else if (s) {
    const who = s.name ? `${s.name}’s` : 'A';
    title = `${who} Fortnite locker`;
    const r = s.summary?.rarest;
    desc = `${n(s.summary?.total)} cosmetics and ${n(s.summary?.outfits)} outfits.` + (r && r.days >= 30 ? ` Rarest skin: ${r.name}, not in the shop for ${ago(r.days)}.` : '');
    alt = `${title}: ${n(s.summary?.total)} cosmetics`;
  } else { title = 'This link was removed'; desc = 'Its owner deleted it, or it ran out after a year. Polaris shows the Fortnite shop, your locker, the map and more.'; alt = 'Polaris'; }
  const tags = [
    ['name', 'description', desc], ['property', 'og:type', 'website'], ['property', 'og:site_name', 'Polaris'], ['property', 'og:title', title], ['property', 'og:description', desc],
    ['property', 'og:url', self], ...(s ? [['property', 'og:image', img], ['property', 'og:image:secure_url', img], ['property', 'og:image:type', 'image/jpeg'], ['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630'], ['property', 'og:image:alt', alt]] : []),
    ['name', 'twitter:card', s ? 'summary_large_image' : 'summary'], ['name', 'twitter:title', title], ['name', 'twitter:description', desc], ...(s ? [['name', 'twitter:image', img], ['name', 'twitter:image:alt', alt]] : []),
    ['name', 'theme-color', '#ffd23f'],
  ].map(([k, a, v]) => `<meta ${k}="${a}" content="${attr(v)}">`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${attr(title)}</title>
${tags}
<meta name="robots" content="noindex">
<link rel="canonical" href="${self}">
${s ? `<meta http-equiv="refresh" content="0; url=${site}">` : ''}
<style>html{background:#0b0e17;color:#eef0fb;font:17px/1.5 system-ui,sans-serif}body{display:grid;place-items:center;min-height:100vh;margin:0}a{color:#ffd23f}</style>
</head><body><p>${s ? `Opening <a href="${site}">${attr(title)}</a>…` : `${attr(title)}. <a href="https://fortnite.polaris.fm/">Open Polaris</a>`}</p></body></html>`;
}
async function shared(req, id) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  let s = null;
  try { const r = await fetch(`https://api.polaris.fm/v1/share/${id}`, { cf: { cacheEverything: true, cacheTtl: 60 } }); if (r.ok) s = await r.json(); } catch { /* shown as removed */ }
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60', ...SECURITY, 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", 'Referrer-Policy': 'strict-origin-when-cross-origin' };
  return new Response(req.method === 'HEAD' ? null : sharePage(id, s), { status: s ? 200 : 404, headers });
}

// /i/<cosmetic id>: one link per item, the same for everyone (nothing is stored per share). The preview shows the item, its
// rarity, type and set and when it was last in the Item Shop; people who open it land on fortnite.polaris.fm with the item
// open. Item data comes from fortnite-api.com, cached a few hours.
const cap = (t) => String(t || '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
export function itemPage(id, c) {
  const site = `https://fortnite.polaris.fm/#i/${encodeURIComponent(id)}`, self = `https://polaris.fm/i/${encodeURIComponent(id)}`;
  let title, desc, img = null;
  if (c) {
    const kind = [cap(c.series?.value || c.rarity?.displayValue), c.type?.displayValue].filter(Boolean).join(' ');
    const hist = (c.shopHistory || []).map((d) => String(d).slice(0, 10)).sort();
    const last = hist.at(-1), today = new Date().toISOString().slice(0, 10);
    const shop = !hist.length ? 'Never in the Item Shop.' : last === today ? 'In the Item Shop today.' : `Last in the Item Shop ${new Date(last + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}, ${n(new Set(hist).size)} day${hist.length === 1 ? '' : 's'} in all.`;
    title = `${c.name} · ${kind}`;
    desc = [c.set?.value ? `From the ${c.set.value} set.` : '', c.introduction?.chapter ? `Chapter ${c.introduction.chapter}, Season ${c.introduction.season}.` : '', shop].filter(Boolean).join(' ');
    img = c.images?.featured || c.images?.icon || c.images?.smallIcon || null;
  } else { title = 'Fortnite item not found'; desc = 'Polaris shows the Fortnite shop, every cosmetic, your locker, the map and more.'; }
  const tags = [
    ['name', 'description', desc], ['property', 'og:type', 'website'], ['property', 'og:site_name', 'Polaris'], ['property', 'og:title', title], ['property', 'og:description', desc], ['property', 'og:url', self],
    ...(img ? [['property', 'og:image', img], ['property', 'og:image:secure_url', img], ['property', 'og:image:alt', c.name]] : []),
    ['name', 'twitter:card', 'summary'], ['name', 'twitter:title', title], ['name', 'twitter:description', desc], ...(img ? [['name', 'twitter:image', img], ['name', 'twitter:image:alt', c.name]] : []),
    ['name', 'theme-color', '#' + String(c?.series?.colors?.[0] || 'ffd23f').slice(0, 6)],
  ].map(([k, a, v]) => `<meta ${k}="${a}" content="${attr(v)}">`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${attr(title)}</title>
${tags}
<link rel="canonical" href="${self}">
${c ? `<meta http-equiv="refresh" content="0; url=${attr(site)}">` : ''}
<style>html{background:#0b0e17;color:#eef0fb;font:17px/1.5 system-ui,sans-serif}body{display:grid;place-items:center;min-height:100vh;margin:0}a{color:#ffd23f}</style>
</head><body><p>${c ? `Opening <a href="${attr(site)}">${attr(c.name)}</a>…` : `${attr(title)}. <a href="https://fortnite.polaris.fm/">Open Polaris</a>`}</p></body></html>`;
}
async function item(req, id) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  let c = null;
  try { const r = await fetch(`https://fortnite-api.com/v2/cosmetics/br/${encodeURIComponent(id)}?responseFlags=7`, { cf: { cacheEverything: true, cacheTtl: 21600 } }); if (r.ok) c = (await r.json()).data || null; } catch { /* shown as not found */ }
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600', ...SECURITY, 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", 'Referrer-Policy': 'strict-origin-when-cross-origin' };
  return new Response(req.method === 'HEAD' ? null : itemPage(id, c), { status: c ? 200 : 404, headers });
}

export default {
  fetch(req, env) {
    const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (path === '/download') return installer(req, null);
    if (path === '/latest') return newest(req);
    const l = /^\/l\/([A-Za-z0-9]{8})$/.exec(path);
    if (l) return shared(req, l[1]);
    const it = /^\/i\/([A-Za-z0-9_\-.]{2,96})$/i.exec(decodeURIComponent(path));
    if (it) return item(req, it[1].toLowerCase());
    const m = /^\/download\/(v\d+\.\d+\.\d+)$/.exec(path);
    if (m) return installer(req, m[1]);
    const f = FILES[new URL(req.url).pathname];
    if (!f) return Response.redirect('https://polaris.fm/', path === '/links' ? 301 : 302); // the old links page lives in the footer now
    const text = typeof f[0] === 'string';
    const local = env?.DEV === '1'; // wrangler dev --var DEV:1: never cached, so edits show at once
    return new Response(req.method === 'HEAD' ? null : f[0], { headers: { 'Content-Type': text ? `${f[1]}; charset=utf-8` : f[1], 'Cache-Control': local ? 'no-store' : `public, max-age=${f[2]}${f[2] === YEAR ? ', immutable' : ''}`, ...SECURITY } });
  },
};
