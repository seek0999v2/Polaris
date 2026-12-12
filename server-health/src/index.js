// polaris-health (status.polaris.fm): is Ask working? Every 10 minutes it checks the API and what the API depends on,
// and keeps the result in one KV record (144 writes a day, well inside the free tier the API also uses).
// GET / shows it as a page, GET /json as data. Only up/down, timings and totals: nothing about any user.
const CHECKS = (env) => [
  ['Ask', 'The assistant itself', `${env.API}/v1/status`, (r) => r.ok],
  ['Sign-in gate', 'Only signed-in Fortnite players get through', `${env.API}/v1/ask`, (r) => r.status === 401 || r.status === 400, { method: 'POST', body: '{"install":"0000000000000000"}', headers: { 'Content-Type': 'application/json' } }],
  ['Claude', 'Anthropic, which writes the answers', 'https://api.anthropic.com/v1/models', (r) => r.status < 500],
  ['Epic accounts', 'Checks your account is an established one', 'https://account-public-service-prod.ol.epicgames.com/account/api/oauth/verify', (r) => r.status < 500],
  ['Fortnite profiles', 'Levels, seasons and lockers', 'https://fortnite-public-service-prod11.ol.epicgames.com/fortnite/api/version', (r) => r.status < 500],
  ['Item shop data', 'Today’s shop and every cosmetic', 'https://fortnite-api.com/v2/aes', (r) => r.ok],
  ['Game data', 'Map, sprites, Infinite and patches', 'https://seek0999v2.github.io/Polaris/data/sprites/sprites.json', (r) => r.ok, { method: 'HEAD' }],
];
const KEEP = 144; // 24 hours of 10-minute checks

async function runChecks(env) {
  const results = await Promise.all(CHECKS(env).map(async ([name, what, url, ok, init]) => {
    const t0 = Date.now();
    try {
      // the API is reached over a service binding: no public hop, so Cloudflare's browser checks never get in the way
      const go = url.startsWith(env.API) && env.APISVC ? (u, i) => env.APISVC.fetch(u, i) : fetch;
      const r = await go(url, { ...init, headers: { 'User-Agent': 'polaris-health', ...(init?.headers || {}) }, signal: AbortSignal.timeout(10000) });
      return { name, what, up: ok(r), ms: Date.now() - t0 };
    } catch { return { name, what, up: false, ms: Date.now() - t0 }; }
  }));
  const month = new Date().toISOString().slice(0, 7);
  const spent = Number((await env.KV.get(`m:${month}:usd`)) || 0);
  const prev = JSON.parse((await env.KV.get('health')) || 'null');
  const history = [...(prev?.history || []), { at: Date.now(), up: results.every((x) => x.up), down: results.filter((x) => !x.up).map((x) => x.name) }].slice(-KEEP);
  const out = { at: new Date().toISOString(), results, budgetUsed: Math.min(1, spent / Number(env.BUDGET_USD || 25)), history };
  await env.KV.put('health', JSON.stringify(out));
  return out;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LOGO = '<svg viewBox="0 0 512 512" aria-hidden="true"><path fill="#7df9ff" d="M256 20 L292 220 L492 256 L292 292 L256 492 L220 292 L20 256 L220 220 Z"/></svg>';
const FONTS = 'https://seek0999v2.github.io/Polaris/app/fonts';

function page(h) {
  const allUp = h.results.every((x) => x.up);
  const down = h.results.filter((x) => !x.up).map((x) => x.name);
  const upPct = h.history.length ? Math.round((h.history.filter((x) => x.up).length / h.history.length) * 1000) / 10 : 100;
  const ago = Math.max(0, Math.round((Date.now() - Date.parse(h.at)) / 60000));
  const slots = Array.from({ length: KEEP }, (_, i) => h.history[h.history.length - KEEP + i] || null);
  const used = Math.round(h.budgetUsed * 100);
  const fast = (ms) => (ms < 300 ? 'fast' : ms < 1000 ? 'ok' : 'slow');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="120">
<title>${allUp ? 'All good' : 'Trouble'} · Polaris status</title>
<style>
@font-face{font-family:t;src:url(${FONTS}/LilitaOne.woff2) format("woff2");font-display:swap}
@font-face{font-family:b;src:url(${FONTS}/Rubik.woff2) format("woff2");font-weight:400 700;font-display:swap}
*{box-sizing:border-box}
body{margin:0;background:#0b0e17;color:#eef0fb;font:15px/1.5 b,"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:760px;margin:0 auto;padding:44px 20px 60px}
.top{display:flex;align-items:center;gap:12px}.top svg{width:30px;height:30px}
.top b{font:26px t,sans-serif;letter-spacing:.4px}.top span{margin-left:auto;color:#8b93b0;font-size:13px}
.hero{position:relative;margin-top:26px;padding:30px 28px;border-radius:18px;background:#131827;overflow:hidden}
.hero::before{content:"";position:absolute;left:0;top:0;bottom:0;width:6px;background:var(--c)}
.hero h1{margin:0;font:46px/1 t,sans-serif;letter-spacing:.5px;text-transform:uppercase}
.hero p{margin:10px 0 0;color:#aab2cf;font-size:16px}
.pulse{display:inline-block;width:14px;height:14px;margin-right:14px;border-radius:50%;background:var(--c);vertical-align:6px;box-shadow:0 0 0 0 var(--c);animation:p 2.2s infinite}
@keyframes p{70%{box-shadow:0 0 0 12px transparent}100%{box-shadow:0 0 0 0 transparent}}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px}
.stat{padding:16px 18px;border-radius:14px;background:#131827}.stat b{display:block;font:30px/1 t,sans-serif}.stat span{color:#8b93b0;font-size:13px}
h2{margin:34px 0 12px;font:20px t,sans-serif;letter-spacing:.4px;text-transform:uppercase}
.list{border-radius:16px;background:#131827;overflow:hidden}
.svc{display:flex;align-items:center;gap:14px;padding:15px 20px;border-top:1px solid rgba(255,255,255,.06)}.svc:first-child{border:0}
.svc .dot{width:10px;height:10px;border-radius:50%;flex:none}.svc div{flex:1;min-width:0}.svc div b{display:block;font-weight:600}.svc div small{color:#8b93b0;font-size:13px}
.ms{font-variant-numeric:tabular-nums;font-size:13px;padding:3px 10px;border-radius:999px;background:#1b2235;color:#aab2cf}
.ms.fast{color:#3fe3c5}.ms.slow{color:#ffc24d}.ms.down{color:#ff6b7a;background:rgba(255,107,122,.12)}
.up{background:#3fe3c5}.down{background:#ff6b7a}.none{background:#273150}
.bar{display:flex;gap:2px;height:38px;padding:14px 16px 0;border-radius:16px 16px 0 0;background:#131827}
.bar i{flex:1;border-radius:2px}.bar i:hover{opacity:.7}
.axis{display:flex;justify-content:space-between;padding:8px 16px 14px;border-radius:0 0 16px 16px;background:#131827;color:#8b93b0;font-size:12px}
.budget{padding:18px 20px;border-radius:16px;background:#131827}.budget .row{display:flex;justify-content:space-between;color:#aab2cf}
.track{height:10px;margin-top:12px;border-radius:5px;background:#273150;overflow:hidden}.track i{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,#3fe3c5,#8f7dff)}
footer{margin-top:40px;color:#8b93b0;font-size:13px}footer a{color:#cfd6f5}
@media (max-width:560px){.stats{grid-template-columns:1fr}.hero h1{font-size:34px}}
@media (prefers-reduced-motion:reduce){.pulse{animation:none}}
</style></head><body><main>
<div class="top">${LOGO}<b>POLARIS STATUS</b><span>checked ${ago === 0 ? 'just now' : ago + ' min ago'} · every 10 min</span></div>
<section class="hero" style="--c:${allUp ? '#3fe3c5' : '#ff6b7a'}">
  <h1><i class="pulse"></i>${allUp ? 'All good' : 'Trouble'}</h1>
  <p>${allUp ? 'Ask is up, and everything it relies on is answering.' : `Not answering right now: ${esc(down.join(', '))}. Ask may be slow or unavailable until it’s back.`}</p>
</section>
<div class="stats">
  <div class="stat"><b>${upPct}%</b><span>up over the last 24 hours</span></div>
  <div class="stat"><b>${Math.round(h.results.reduce((n, x) => n + x.ms, 0) / h.results.length)} ms</b><span>average answer time</span></div>
  <div class="stat"><b>${h.results.filter((x) => x.up).length}/${h.results.length}</b><span>services answering</span></div>
</div>
<h2>Services</h2>
<div class="list">${h.results.map((r) => `<div class="svc"><i class="dot ${r.up ? 'up' : 'down'}"></i><div><b>${esc(r.name)}</b><small>${esc(r.what)}</small></div><span class="ms ${r.up ? fast(r.ms) : 'down'}">${r.up ? r.ms + ' ms' : 'down'}</span></div>`).join('')}</div>
<h2>Last 24 hours</h2>
<div class="bar">${slots.map((x) => `<i class="${x ? (x.up ? 'up' : 'down') : 'none'}" title="${x ? new Date(x.at).toUTCString().slice(17, 22) + ' UTC' + (x.up ? ' · all up' : ' · down: ' + esc((x.down || []).join(', '))) : 'no check yet'}"></i>`).join('')}</div>
<div class="axis"><span>24 hours ago</span><span>now</span></div>
<h2>This month</h2>
<div class="budget"><div class="row"><span>AI budget used</span><b>${used}%</b></div><div class="track"><i style="width:${Math.max(used, 1)}%"></i></div></div>
<footer>Polaris is a free, unofficial Fortnite companion for Windows. <a href="https://github.com/seek0999v2/Polaris/releases/latest">Download it</a> · <a href="https://github.com/seek0999v2/Polaris">Source</a>. Not affiliated with or endorsed by Epic Games.</footer>
</main></body></html>`;
}

export default {
  async scheduled(_e, env, ctx) { ctx.waitUntil(runChecks(env)); },
  async fetch(req, env) {
    const url = new URL(req.url);
    let h = JSON.parse((await env.KV.get('health')) || 'null');
    if (!h) h = await runChecks(env); // first visit before the first scheduled run
    if (url.pathname === '/json') return new Response(JSON.stringify(h), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=60', 'Access-Control-Allow-Origin': '*' } });
    if (url.pathname !== '/') return new Response('Not found', { status: 404 });
    return new Response(page(h), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'max-age=60' } });
  },
};
