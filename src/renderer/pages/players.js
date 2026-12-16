// Players: Fortnite's player count as Epic publishes it (the official Fortnite Data API: players online and players in a
// match, for all of Fortnite, in 10-minute windows), kept as history by api.polaris.fm (server/src/official.ts); the
// islands and modes from Fortnite's Discover (server/src/players.ts). The last answer is kept, so the page paints at
// once and refreshes behind it. The same for everyone; nothing about the viewer is sent.
import { esc } from '../app.js';
import { llamaScreen, looksOffline } from '../lib/llama.js';
import { ghost } from '../lib/ghost.js';
import { loadCosmetics } from '../lib/api.js';
import { seasonStarts, dayInSeason } from '../lib/seasons.js';

const num = (n) => Number(n || 0).toLocaleString();
const short = (n) => { n = Number(n || 0); const a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B' : a >= 1e6 ? (n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M' : a >= 1e4 ? Math.round(n / 1e3) + 'K' : a >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(Math.round(n)); };
const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : m === 1 ? '1 min ago' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const signed = (n, f = num) => (n > 0 ? '+' : n < 0 ? '−' : '') + f(Math.abs(n));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const isCode = (c) => /^\d{4}-\d{4}-\d{4}$/.test(c || '');
const RANGES = [['1h', '1H'], ['24h', '1D'], ['7d', '1W'], ['30d', '1M'], ['1y', '1Y'], ['all', 'ALL']];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// points: [minute, in a match, online]; daily (1Y, ALL): [minute, peak in a match, peak online, average in a match]
const SERIES = [{ k: 2, name: 'Online', cls: 'a' }, { k: 1, name: 'In a match', cls: 'b' }];
const DAILY = [{ k: 2, name: 'Peak online', cls: 'a' }, { k: 1, name: 'Peak in a match', cls: 'b' }, { k: 3, name: 'Average in a match', cls: 'c' }];
const TAG = { pvp: 'PvP', pve: 'PvE', tdm: 'TDM', ffa: 'FFA', rpg: 'RPG', fps: 'FPS', obby: 'Obby', ugc: 'UGC' };
const tagName = (t) => TAG[String(t).toLowerCase()] || (/^\dv\d$/i.test(t) ? t.toLowerCase() : String(t).replace(/\b\w/g, (c) => c.toUpperCase()));
const img = (src, cls = '') => (src ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="${cls} noimg"></span>`);

// a number that counts up to its value
function countUp(el, to, from = 0) {
  if (reduced() || !el) { if (el) el.textContent = num(to); return; }
  const t0 = performance.now(), dur = 1100;
  const step = (now) => { const f = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - f, 3); el.textContent = num(Math.round(from + (to - from) * e)); if (f < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

// squarified treemap: rectangles close to square, biggest first
function squarify(items, W, H) {
  const total = items.reduce((n, x) => n + x.players, 0) || 1, scale = (W * H) / total, out = [];
  let r = { x: 0, y: 0, w: W, h: H }, row = [];
  const nodes = items.map((it) => ({ ...it, a: it.players * scale }));
  const worst = (rw, s) => { const sum = rw.reduce((n, x) => n + x.a, 0), mx = Math.max(...rw.map((x) => x.a)), mn = Math.min(...rw.map((x) => x.a)); return Math.max((s * s * mx) / (sum * sum), (sum * sum) / (s * s * mn)); };
  const lay = (rw) => {
    const sum = rw.reduce((n, x) => n + x.a, 0);
    if (r.w >= r.h) { const cw = sum / r.h; let yy = r.y; for (const n of rw) { const hh = n.a / cw; out.push({ ...n, x: r.x, y: yy, w: cw, h: hh }); yy += hh; } r = { x: r.x + cw, y: r.y, w: r.w - cw, h: r.h }; }
    else { const rh = sum / r.w; let xx = r.x; for (const n of rw) { const ww = n.a / rh; out.push({ ...n, x: xx, y: r.y, w: ww, h: rh }); xx += ww; } r = { x: r.x, y: r.y + rh, w: r.w, h: r.h - rh }; }
  };
  for (let i = 0; i < nodes.length;) {
    const s = Math.min(r.w, r.h);
    if (!row.length || worst([...row, nodes[i]], s) <= worst(row, s)) { row.push(nodes[i]); i++; } else { lay(row); row = []; }
  }
  if (row.length) lay(row);
  return out;
}

// round axis steps: 1, 2, 2.5 or 5 times a power of ten
function niceStep(max, n = 4) {
  const raw = max / n, p = Math.pow(10, Math.floor(Math.log10(raw || 1))), f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}
const timeLabel = (m, span) => new Date(m * 60000).toLocaleString(undefined, span <= 1.5 * 1440 ? { hour: 'numeric', minute: '2-digit' } : span <= 10 * 1440 ? { weekday: 'short', hour: 'numeric' } : { month: 'short', day: 'numeric' });

// a smooth curve through points (x rising) that never overshoots them: monotone cubic (Fritsch-Carlson)
function smooth(p) {
  if (p.length < 3) return p.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join('');
  const n = p.length, dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0] || 1e-6; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = `M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += `C${(p[i][0] + h).toFixed(1)},${(p[i][1] + t[i] * h).toFixed(1)} ${(p[i + 1][0] - h).toFixed(1)},${(p[i + 1][1] - t[i + 1] * h).toFixed(1)} ${p[i + 1][0].toFixed(1)},${p[i + 1][1].toFixed(1)}`; }
  return d;
}

// Long ranges (1M, 1Y, ALL): a smooth "mountain" for the normal level (the typical daily peak: a rolling median, so
// one-day spikes don't make a forest of needles), online as a smooth line, the seasons as bands, and the big days as pins
// saying what they were (a season's launch, or its last days, when the live events happen). Drag across it to zoom in.
// pts: daily [minute, peak in a match, peak online, average]; opts: { seasons, animate }.
function storyChart(box, all, opts = {}) {
  const z = box.__zoom, pts = z ? all.filter((p) => p[0] >= z[0] && p[0] <= z[1]) : all;
  if (pts.length < 5) { box.__zoom = null; if (z) return storyChart(box, all, opts); box.innerHTML = '<div class="pl-soon">Not enough data for this range yet.</div>'; return; }
  const median = (a) => { const b = a.filter((v) => v > 0).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
  const win = pts.length > 500 ? 21 : pts.length > 60 ? 11 : 3, half = win >> 1;
  const base = pts.map((_, i) => median(pts.slice(Math.max(0, i - half), i + half + 1).map((p) => p[1])));
  const onl = pts.map((_, i) => (pts[i][2] ? median(pts.slice(Math.max(0, i - half), i + half + 1).map((p) => p[2] || 0)) : null));
  const gapDays = pts.length > 500 ? 25 : pts.length > 60 ? 10 : 3;
  let ev = pts.map((p, i) => ({ i, v: p[1], r: base[i] ? p[1] / base[i] : 0 })).filter((e) => e.r > 1.5 && pts.slice(Math.max(0, e.i - gapDays), e.i + gapDays + 1).every((q) => q[1] <= e.v));
  const recI = pts.reduce((m, p, i) => (p[1] > pts[m][1] ? i : m), 0); if (!ev.some((e) => e.i === recI)) ev.push({ i: recI, v: pts[recI][1] });
  const kept = [];
  for (const e of ev.sort((a, b) => b.v - a.v)) if (kept.length < (pts.length > 500 ? 7 : 5) && kept.every((k) => Math.abs(k.i - e.i) > pts.length * 0.075)) kept.push(e);
  const pins = kept.sort((a, b) => a.i - b.i), allRec = all.reduce((m, p) => Math.max(m, p[1]), 0);
  const top0 = Math.max(...pins.map((e) => e.v), ...base.filter(Boolean), ...onl.filter(Boolean));
  const step = niceStep(top0, 4), top = Math.ceil((top0 * 1.14) / step) * step;
  const W = 1000, H = 300, t0 = pts[0][0], span = Math.max(1, pts.at(-1)[0] - t0), X = (t) => ((t - t0) / span) * W, Y = (v) => H - (v / top) * H;
  const dayOf = (i) => new Date(pts[i][0] * 60000).toISOString().slice(0, 10);
  const dt = (i, o) => new Date(pts[i][0] * 60000).toLocaleDateString(undefined, o);
  const bpts = base.map((v, i) => (v ? [X(pts[i][0]), Y(v)] : null)).filter(Boolean);
  const area = bpts.length > 1 ? smooth(bpts) + `L${bpts.at(-1)[0].toFixed(1)},${H}L${bpts[0][0].toFixed(1)},${H}Z` : '';
  const opts2 = onl.map((v, i) => (v ? [X(pts[i][0]), Y(v)] : null)).filter(Boolean);
  const ticks = []; for (let v = step; v <= top + 1e-6; v += step) ticks.push(v);
  // the seasons in view, as bands with their names
  const seas = (opts.seasons || []).map((s, k, arr) => ({ ...s, a: Date.parse(s.start + 'T00:00:00Z') / 60000, b: arr[k + 1] ? Date.parse(arr[k + 1].start + 'T00:00:00Z') / 60000 : Infinity }))
    .filter((s) => s.b > t0 && s.a < t0 + span).map((s) => ({ ...s, x0: Math.max(0, X(s.a)), x1: Math.min(W, X(s.b)) }));
  const xn = box.clientWidth < 520 ? 3 : 6;
  const what = (i) => (opts.seasons?.length ? dayInSeason(opts.seasons, dayOf(i)).what : '');
  box.innerHTML = `<div class="pl-y">${ticks.map((v) => `<span style="top:${(Y(v) / H) * 100}%">${short(v)}</span>`).join('')}</div>
    <div class="pl-seasons">${seas.map((s, k) => `<span class="${k % 2 ? 'alt' : ''}" style="left:${(s.x0 / W) * 100}%;width:${((s.x1 - s.x0) / W) * 100}%">${(s.x1 - s.x0) / W > 0.045 ? `<em>${esc(s.short)}</em>` : ''}</span>`).join('')}</div>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs><linearGradient id="pl-mtn" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#4ee6b4" stop-opacity=".45"/><stop offset="1" stop-color="#4ee6b4" stop-opacity=".02"/></linearGradient></defs>
      <g class="g">${ticks.map((v) => `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('')}</g>
      <g class="${opts.animate ? 'reveal' : ''}"><path class="mtn" d="${area}"/><path class="mtn-ln" d="${smooth(bpts)}"/>${opts2.length > 1 ? `<path class="onl" d="${smooth(opts2)}"/>` : ''}</g>
      ${pins.map((e) => `<line class="stalk${e.v === allRec ? ' rec' : ''}" x1="${X(pts[e.i][0])}" x2="${X(pts[e.i][0])}" y1="${Y(base[e.i] || 0)}" y2="${Y(e.v)}"/>`).join('')}
    </svg>
    ${pins.map((e, k) => { const w = what(e.i); return `<div class="pl-pin${e.v === allRec ? ' rec' : ''}${X(pts[e.i][0]) > W * 0.9 ? ' right' : X(pts[e.i][0]) < W * 0.1 ? ' left' : ''}" style="left:${(X(pts[e.i][0]) / W) * 100}%;top:${(Y(e.v) / H) * 100}%;--k:${k}"><i></i><span><b>${short(e.v)}</b><small>${esc(dt(e.i, { month: 'short', day: 'numeric', year: span > 300 * 1440 ? '2-digit' : undefined }))}</small>${e.v === allRec ? '<em class="rec">All-time record</em>' : w && /launch|End/.test(w) ? `<em>${esc(w)}</em>` : ''}</span></div>`; }).join('')}
    <div class="pl-x">${Array.from({ length: xn }, (_, i) => `<span style="left:${(i / (xn - 1)) * 100}%">${esc(new Date((t0 + (span * i) / (xn - 1)) * 60000).toLocaleDateString(undefined, span < 120 * 1440 ? { month: 'short', day: 'numeric' } : { month: 'short', year: 'numeric' }))}</span>`).join('')}</div>
    <div class="pl-cross" hidden><i class="b"></i><i class="a"></i></div><div class="pl-tip" hidden></div><div class="pl-brush" hidden></div>
    ${z ? '<button class="pl-unzoom">Zoom out</button>' : `<span class="pl-zhint">Drag across the chart to zoom in</span>`}`;
  const tip = box.querySelector('.pl-tip'), cross = box.querySelector('.pl-cross'), brush = box.querySelector('.pl-brush');
  const idxAt = (clientX) => { const r = box.getBoundingClientRect(), x = ((clientX - r.left) / r.width) * W; let bi = 0; for (let i = 1; i < pts.length; i++) if (Math.abs(X(pts[i][0]) - x) < Math.abs(X(pts[bi][0]) - x)) bi = i; return bi; };
  let drag = null;
  box.onpointerdown = (e) => { if (e.button !== 0 || e.target.closest('.pl-unzoom')) return; drag = { x: e.clientX, i: idxAt(e.clientX) }; try { box.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ } };
  box.onpointermove = (e) => {
    const r = box.getBoundingClientRect();
    if (drag && Math.abs(e.clientX - drag.x) > 6) {
      tip.hidden = true; cross.hidden = true; brush.hidden = false;
      const a = Math.min(drag.x, e.clientX) - r.left, b = Math.max(drag.x, e.clientX) - r.left;
      brush.style.left = Math.max(0, a) + 'px'; brush.style.width = Math.min(r.width, b) - Math.max(0, a) + 'px';
      return;
    }
    const bi = idxAt(e.clientX), p = pts[bi], px = (X(p[0]) / W) * 100;
    cross.hidden = false; cross.style.left = px + '%';
    const [cb, ca] = cross.children; cb.style.top = (Y(p[1]) / H) * 100 + '%'; ca.hidden = !p[2]; ca.style.top = (Y(p[2] || 0) / H) * 100 + '%';
    tip.hidden = false; tip.style.left = Math.min(86, Math.max(12, px)) + '%';
    const w = what(bi);
    tip.innerHTML = `<small>${esc(dt(bi, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}${w ? ` · ${esc(w)}` : ''}</small><div class="b"><i></i>Peak in a match<b>${num(p[1])}</b></div>${base[bi] ? `<div class="c"><i></i>Usual around then<b>${num(base[bi])}</b></div>` : ''}${p[2] ? `<div class="a"><i></i>Peak online<b>${num(p[2])}</b></div>` : ''}${p[3] ? `<div class="d2"><i></i>Average in a match<b>${num(p[3])}</b></div>` : ''}${base[bi] && p[1] > base[bi] * 1.15 ? `<em class="up">${Math.round((p[1] / base[bi] - 1) * 100)}% above usual</em>` : ''}`;
  };
  box.onpointerup = (e) => {
    if (!drag) return; const d0 = drag; drag = null; brush.hidden = true;
    if (Math.abs(e.clientX - d0.x) < 12) return;
    const a = Math.min(d0.i, idxAt(e.clientX)), b = Math.max(d0.i, idxAt(e.clientX));
    if (b - a < 4) return;
    box.__zoom = [pts[a][0], pts[b][0]]; storyChart(box, all, { ...opts, animate: true }); opts.onZoom?.(box.__zoom);
  };
  box.onpointerleave = () => { if (!drag) { tip.hidden = true; cross.hidden = true; } };
  box.querySelector('.pl-unzoom')?.addEventListener('click', () => { box.__zoom = null; storyChart(box, all, { ...opts, animate: true }); opts.onZoom?.(null); });
}

// A line chart: points are [minute, v1, v2, ...]; each series picks its value by index k. A gap in the readings
// (Polaris not reading, or Epic not answering) is drawn as a gap, never as a line through it.
function lineChart(box, pts, series, opts = {}) {
  const active = series.filter((s) => s.on !== false);
  if (pts.length < 2 || !active.length) { box.innerHTML = `<div class="pl-soon">${opts.empty || 'Not enough data for this range yet.'}</div>`; return; }
  const t0 = pts[0][0], t1 = pts.at(-1)[0], span = Math.max(1, t1 - t0);
  const steps = pts.slice(1).map((p, i) => p[0] - pts[i][0]).sort((a, b) => a - b), typical = steps[steps.length >> 1] || 10;
  const gapAt = (i) => i > 0 && pts[i][0] - pts[i - 1][0] > Math.max(45, typical * 3.2);
  const gh = (opts.ghost || []).filter((g) => g[0] >= t0 && g[0] <= t1);
  const top = Math.max(1, ...pts.flatMap((p) => active.map((s) => p[s.k] || 0)), ...gh.map((g) => g[1]));
  // the round scale that wastes the least room above the highest point
  const [step, max] = [3, 4, 5, 6].map((n) => { const st = niceStep(top, n); return [st, Math.ceil((top * 1.04) / st) * st]; }).sort((a, b) => a[1] - b[1] || b[0] - a[0])[0];
  const W = 1000, H = 300, X = (t) => ((t - t0) / span) * W, Y = (v) => H - (v / max) * H;
  // unbroken stretches of a series (a gap in the data starts a new one), drawn as smooth curves
  const runsOf = (k) => { const runs = []; let run = []; pts.forEach((p, i) => { if (p[k] == null || gapAt(i)) { if (run.length) runs.push(run); run = []; } if (p[k] != null) run.push([X(p[0]), Y(p[k])]); }); if (run.length) runs.push(run); return runs; };
  const path = (k) => runsOf(k).map((r) => smooth(r)).join('');
  const area = (k) => runsOf(k).filter((r) => r.length > 1).map((r) => smooth(r) + `L${r.at(-1)[0].toFixed(1)},${H}L${r[0][0].toFixed(1)},${H}Z`).join('');
  const ticks = []; for (let v = step; v <= max + 1e-6; v += step) ticks.push(v);
  const xn = box.clientWidth < 520 ? 3 : 6;
  const grad = (id, c) => `<linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".30"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient>`;
  const first = active[0];
  box.innerHTML = `<div class="pl-y">${ticks.map((v) => `<span style="top:${(Y(v) / H) * 100}%">${short(v)}</span>`).join('')}</div>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs>${grad('plg-' + first.cls, first.color || '#ffd23f')}</defs>
      <g class="g">${ticks.map((v) => `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('')}</g>
      ${gh.length > 1 ? `<path class="ghost" d="${smooth(gh.map((g) => [X(g[0]), Y(g[1])]))}"/>` : ''}
      <g class="${opts.animate ? 'reveal' : ''}"><path class="area" fill="url(#plg-${first.cls})" d="${area(first.k)}"/>${active.map((s) => `<path class="ln ${s.cls}" d="${path(s.k)}"/>`).join('')}</g></svg>
    ${opts.live ? active.map((s) => { const p = [...pts].reverse().find((q) => q[s.k] != null); return p ? `<i class="pl-now ${s.cls}" style="left:${(X(p[0]) / W) * 100}%;top:${(Y(p[s.k]) / H) * 100}%"></i>` : ''; }).join('') : ''}
    <div class="pl-x">${Array.from({ length: xn }, (_, i) => `<span style="left:${(i / (xn - 1)) * 100}%">${esc(opts.daily ? new Date((t0 + (span * i) / (xn - 1)) * 60000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : timeLabel(t0 + (span * i) / (xn - 1), span))}</span>`).join('')}</div>
    <div class="pl-cross" hidden>${active.map((s) => `<i class="${s.cls}"></i>`).join('')}</div><div class="pl-tip" hidden></div>`;
  const tip = box.querySelector('.pl-tip'), cross = box.querySelector('.pl-cross');
  box.onpointermove = (e) => {
    const r = box.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W;
    let bi = 0; for (let i = 1; i < pts.length; i++) if (Math.abs(X(pts[i][0]) - x) < Math.abs(X(pts[bi][0]) - x)) bi = i;
    const p = pts[bi], px = (X(p[0]) / W) * 100;
    cross.hidden = false; cross.style.left = px + '%';
    [...cross.children].forEach((dot, i) => { const v = p[active[i].k]; dot.hidden = v == null; dot.style.top = (Y(v || 0) / H) * 100 + '%'; });
    tip.hidden = false; tip.style.left = Math.min(86, Math.max(12, px)) + '%';
    tip.innerHTML = `<small>${esc(new Date(p[0] * 60000).toLocaleString(undefined, opts.daily ? { weekday: 'short', month: 'short', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</small>${active.filter((s) => p[s.k] != null).map((s) => `<div class="${s.cls}"><i></i>${esc(s.name)}<b>${num(p[s.k])}</b></div>`).join('')}`;
  };
  box.onpointerleave = () => { tip.hidden = true; cross.hidden = true; };
}

export async function renderPlayers(root) {
  root.classList.add('pl');
  let range = '24h', timer = 0, alive = true, last = null, shown = { 1: true, 2: true, 3: true }, table = 'day', disc = '1d', island = null;
  const offs = [];
  const WAIT = ghost('players');
  if (!root.querySelector('.ghost')) root.innerHTML = WAIT;

  // what the page last showed for this range, painted at once while the fresh numbers load
  async function paintCached() {
    const c = await window.fc.players(range, { cached: true }).catch(() => null);
    if (!alive || !root.isConnected || !c?.count || last) return false;
    last = c; paint(c); return true;
  }
  async function load(first) {
    const d = await window.fc.players(range).catch(() => ({ error: 'offline' }));
    if (!alive || !root.isConnected) return;
    if (d.error || !d.count) {
      if (last && root.querySelector('.pl-hero')) return; // keep showing the last good numbers; the next refresh tries again
      if (d.error) llamaScreen(root, looksOffline(d.error) || d.error === 'offline' ? 'offline' : 'error', { title: d.error === 'offline' ? 'Can’t reach the player count' : 'The player count didn’t load', text: d.error === 'offline' ? 'Polaris can’t reach its server. This page tries again on its own when you’re back.' : 'Polaris’s server didn’t answer properly. Try again in a minute.', actions: [['Try again', () => { root.innerHTML = WAIT; load(true); }, true]] });
      else llamaScreen(root, 'error', { title: 'The player count didn’t load', text: 'Try again in a moment.', actions: [['Try again', () => { root.innerHTML = WAIT; load(true); }, true]] });
      return;
    }
    const prev = last; last = d;
    if (!root.querySelector('.pl-hero')) paint(d); else { paintHero(d, prev); paintChart(d); paintTable(d); if (first) { paintMosaic(d); paintSplits(d); paintLists(d); paintYesterday(d); paintModes(d); paintDiscover(d); paintHeat(d); } }
  }

  function paint(d) {
    root.innerHTML = `
      <section class="pl-hero" id="pl-hero"></section>
      <section class="pl-card pl-chartcard">
        <div class="pl-card-h"><h2>Players over time</h2><div class="pl-seg pl-ranges">${RANGES.map(([k, l]) => `<button data-r="${k}">${l}</button>`).join('')}</div></div>
        <div class="pl-sum" id="pl-sum"></div>
        <div class="pl-chart" id="pl-chart"></div>
        <div class="pl-overview" id="pl-overview"></div>
        <div class="pl-legend" id="pl-legend"></div>
        <div class="pl-tablebar"><div class="pl-seg pl-tables">${[['day', 'Days'], ['week', 'Weeks'], ['month', 'Months']].map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('')}</div><small>Peak and average players in matches, and how they changed</small></div>
        <div class="pl-table" id="pl-table"></div>
      </section>
      <section class="pl-card pl-mosaiccard">
        <div class="pl-card-h"><h2>Where everyone is right now</h2><small>Every mode and island on Discover, sized by players. Click one for its page.</small></div>
        <div class="pl-mosaic" id="pl-mosaic"></div>
      </section>
      <div class="pl-splits" id="pl-splits"></div>
      <div class="pl-grid">
        <section class="pl-card pl-list" data-list="top"><div class="pl-card-h"><h2>Most played islands</h2><span class="pl-cols"><i>Now</i><i>Peak</i></span></div><ol></ol><button class="pl-more">More</button></section>
        <section class="pl-card pl-list" data-list="creators"><div class="pl-card-h"><h2>Top creators</h2><span class="pl-cols"><i>Now</i><i id="pl-crcol">Islands</i></span></div><ol></ol><button class="pl-more">More</button></section>
        <section class="pl-card pl-list" data-list="releases"><div class="pl-card-h"><h2>Popular releases</h2><span class="pl-cols"><i>Now</i><i>Out</i></span></div><ol></ol><button class="pl-more">More</button></section>
        <section class="pl-card pl-list" data-list="fresh"><div class="pl-card-h"><h2>New &amp; updated</h2><span class="pl-cols"><i>Now</i><i>Peak</i></span></div><ol></ol><button class="pl-more">More</button></section>
      </div>
      <section class="pl-card pl-yday" id="pl-yday" hidden></section>
      <div class="pl-grid">
        <section class="pl-card pl-modescard"><div class="pl-card-h"><h2>Epic’s modes</h2><small>share of everyone in Epic’s modes</small></div><div class="pl-bars" id="pl-modes"></div></section>
        <section class="pl-card"><div class="pl-card-h"><h2>Most played genres</h2><small>players on islands with each tag</small></div><div class="pl-bars" id="pl-genres"></div></section>
      </div>
      <section class="pl-card pl-disc"><div class="pl-card-h"><h2>Most time on Discover</h2><div class="pl-seg pl-discr">${[['1d', '1D'], ['7d', '1W'], ['30d', '1M']].map(([k, l]) => `<button data-d="${k}">${l}</button>`).join('')}</div></div><div class="pl-grid2" id="pl-disc"></div></section>
      <div class="pl-grid pl-grid-1">
        <section class="pl-card pl-daycard"><div class="pl-card-h"><h2>When people play</h2><small>players in a match on a typical day, in your time</small></div><div id="pl-heat"></div></section>
      </div>
      <p class="pl-foot" id="pl-foot"></p>
      <div class="pl-island" id="pl-island" hidden></div>`;
    paintHero(d, null);
    paintChart(d);
    paintTable(d);
    paintMosaic(d);
    paintSplits(d);
    paintLists(d);
    paintYesterday(d);
    paintModes(d);
    paintBars(root.querySelector('#pl-genres'), d.genres.slice(0, 10).map((g) => ({ name: tagName(g.tag), v: g.players })));
    paintDiscover(d);
    paintHeat(d);
    const fmtD = (x) => new Date(x + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
    const h = d.count.history;
    root.querySelector('#pl-foot').innerHTML = `Online and in-a-match counts are Epic’s official figures for all of Fortnite (the peak of each 10 minutes)${h ? `; from ${esc(fmtD(h.from))} to ${esc(fmtD(h.to))} they are <a href="https://fortnite.gg/player-count">fortnite.gg</a>’s record of the same figures` : `, kept since ${esc(fmtD(d.count.since))}`}. Islands, modes and creators are what Fortnite’s Discover shows.`;
    const seg = (sel, attr, get, set) => { const box = root.querySelector(sel); const mark = () => box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset[attr] === get())); box.onclick = (e) => { const b = e.target.closest('button'); if (!b || b.dataset[attr] === get()) return; set(b.dataset[attr]); mark(); }; mark(); };
    seg('.pl-ranges', 'r', () => range, (v) => { range = v; window.fc.players(v, { cached: true }).then((c) => { if (c?.count && range === v && alive) paintChart(c); }).catch(() => {}); load(false); });
    seg('.pl-tables', 't', () => table, (v) => { table = v; paintTable(last); });
    seg('.pl-discr', 'd', () => disc, (v) => { disc = v; paintDiscover(last); });
    root.addEventListener('click', openFromClick);
  }

  // a click on an island or mode anywhere on the page opens its page
  function openFromClick(e) {
    const el = e.target.closest('[data-code]'); if (!el || el.closest('#pl-island')) return;
    openIsland(el.dataset.code);
  }
  async function copy(code) {
    try { await navigator.clipboard.writeText(code); } catch { return; }
    const t = document.createElement('div'); t.className = 'pl-copied'; t.textContent = `Copied ${code}`;
    document.body.append(t); setTimeout(() => t.remove(), 1400);
  }

  // ---- the big numbers
  function paintHero(d, prev) {
    const c = d.count, hero = root.querySelector('#pl-hero');
    const bg = (d.mosaic || []).filter((m) => m.img && !m.epic).slice(0, 6).map((m) => `<i style="background-image:url('${esc(m.img)}')"></i>`).join('');
    const when = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const stat = (cls, id, v, label, sub = '') => `<div class="pl-big ${cls}"><b id="${id}">${num(v)}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
    hero.innerHTML = `
      <div class="pl-hero-bg" aria-hidden="true">${bg}</div>
      <div class="pl-hero-in">
        <div class="pl-kicker"><span class="pl-live"><i></i>Live</span> Fortnite player count <span class="pl-upd">updated ${esc(ago(c.t + 10 * 60000))}</span></div>
        <div class="pl-bigs">
          ${stat('on', 'pl-on', c.online, 'Online now', 'in the lobby or a match')}
          ${stat('mt', 'pl-mt', c.match, 'In a match now')}
          ${stat('pk', 'pl-pk', c.peak24.match, '24-hour peak', 'in a match')}
          ${stat('rc', 'pl-rc', c.record.match[0], 'Highest on record', `in a match, ${esc(when(c.record.match[1]))}`)}
        </div>
      </div>`;
    countUp(hero.querySelector('#pl-on'), c.online || 0, prev?.count?.online ?? Math.round((c.online || 0) * 0.9));
    countUp(hero.querySelector('#pl-mt'), c.match, prev?.count?.match ?? Math.round(c.match * 0.9));
  }

  // ---- the seasons (for the bands and the pins on long ranges), worked out from the cosmetics data once
  let seasons = null;
  const seasonsReady = loadCosmetics().then((all) => { seasons = seasonStarts(all); }).catch(() => { seasons = []; });

  // ---- a strip above the chart: what the range on screen comes to
  function paintSummary(d, pts, daily, zoomed) {
    const box = root.querySelector('#pl-sum'); if (!box) return;
    const vals = (pts || []).filter((p) => p[1] > 0);
    if (vals.length < 2) { box.innerHTML = ''; return; }
    const hi = vals.reduce((a, p) => (p[1] > a[1] ? p : a)), lo = vals.reduce((a, p) => (p[1] < a[1] ? p : a));
    const when = (p) => new Date(p[0] * 60000).toLocaleString(undefined, daily ? { month: 'short', day: 'numeric', year: 'numeric' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    const med = (a) => { const b = a.map((p) => p[1]).sort((x, y) => x - y); return b[b.length >> 1]; };
    // short ranges: now against the start of the range (this time yesterday, an hour ago); longer ones: the last stretch
    // of the range against the first, so one busy day doesn't swing it
    const point = d.range === '1h' || d.range === '24h';
    const n = Math.max(1, Math.round(vals.length / 6));
    const change = point && !zoomed ? (vals.at(-1)[1] / vals[0][1] - 1) * 100 : (med(vals.slice(-n)) / med(vals.slice(0, n)) - 1) * 100;
    const trendName = point && !zoomed ? (d.range === '1h' ? 'Now vs an hour ago' : 'Now vs this time yesterday') : 'Trend';
    const trendSub = point && !zoomed ? `${num(vals.at(-1)[1])} now, ${num(vals[0][1])} then` : 'start of the range to the end';
    const label = zoomed ? 'in the part you zoomed into' : { '1h': 'in the last hour', '24h': 'in the last 24 hours', '7d': 'this week', '30d': 'this month', '1y': 'this year', all: 'since ' + new Date(vals[0][0] * 60000).getFullYear() }[d.range] || '';
    box.innerHTML = `
      <div><span>Highest ${esc(label)}</span><b>${num(hi[1])}</b><small>${esc(when(hi))}</small></div>
      <div><span>Lowest</span><b>${num(lo[1])}</b><small>${esc(when(lo))}</small></div>
      <div><span>${daily ? 'Usual daily peak' : 'Average'}</span><b>${num(daily ? med(vals) : Math.round(vals.reduce((a, p) => a + p[1], 0) / vals.length))}</b><small>in a match</small></div>
      <div><span>${trendName}</span><b class="${change >= 0 ? 'up' : 'down'}">${change >= 0 ? '+' : '−'}${Math.abs(change).toFixed(change > -10 && change < 10 ? 1 : 0)}%</b><small>${esc(trendSub)}</small></div>`;
  }

  // ---- the chart: series toggles, a hover readout, and an overview strip below to zoom into part of the range
  function paintChart(d) {
    const box = root.querySelector('#pl-chart'), ov = root.querySelector('#pl-overview'), legend = root.querySelector('#pl-legend');
    // 1Y and ALL: the normal level as a smooth mountain, the big days as pins (storyChart)
    // 1M from the daily figures too (the 10-minute record only reaches back a week or so)
    const story = d.range === '30d' ? (d.table?.day || []).slice(0, 31).reverse().map((r) => [Math.round(Date.parse(r.from + 'T12:00:00Z') / 60000), r.peak, r.peakOnline || null, r.avg || null]) : (d.range === '1y' || d.range === 'all') ? d.series : null;
    if (story?.length) {
      ov.innerHTML = ''; ov.hidden = true; legend.onclick = null; box.classList.add('story');
      if (box.__range !== d.range) box.__zoom = null;
      const fresh = box.__range !== d.range; box.__range = d.range;
      const paintStory = () => storyChart(box, story, { seasons: seasons || [], animate: fresh, onZoom: (zm) => paintSummary(d, zm ? story.filter((p) => p[0] >= zm[0] && p[0] <= zm[1]) : story, true, !!zm) });
      if (!seasons) seasonsReady.then(() => { if (box.__range === d.range && root.isConnected) storyChart(box, story, { seasons: seasons || [], animate: false, onZoom: (zm) => paintSummary(d, zm ? story.filter((p) => p[0] >= zm[0] && p[0] <= zm[1]) : story, true, !!zm) }); });
      paintSummary(d, story, true, false);
      legend.innerHTML = '<span class="pl-colkey"><i class="mtn"></i>Usual daily peak in a match</span><span class="pl-colkey"><i class="pin"></i>Biggest days</span>' + (story.some((p) => p[2]) ? '<span class="pl-colkey"><i class="onl"></i>Usual daily peak online</span>' : '');
      paintStory();
      return;
    }
    box.classList.remove('story'); ov.hidden = false; box.onpointerdown = box.onpointerup = null;
    const freshLine = box.__range !== d.range; box.__range = d.range; box.__zoom = null;
    paintSummary(d, d.series, false, false);
    // 1D: yesterday at the same hours as a faint line, from the week's figures (kept, or asked for)
    let ghostPts = null;
    if (d.range === '24h' && !box.__ghostAsked) {
      box.__ghostAsked = true;
      const useWeek = (w) => { if (!w?.series?.length || box.__range !== '24h' || !root.isConnected) return; ghostPts = w.series.map((p) => [p[0] + 1440, p[1]]); box.__ghost = ghostPts; draw(); };
      window.fc.players('7d', { cached: true }).then((c) => { if (c) useWeek(c); return window.fc.players('7d'); }).then(useWeek).catch(() => {});
    }
    if (d.range === '24h') ghostPts = box.__ghost || null;
    const all = false, pts = d.series;
    const series = SERIES;
    legend.innerHTML = series.map((s) => `<button class="${s.cls}${shown[s.k] ? ' on' : ''}" data-k="${s.k}"><i></i>${s.name}</button>`).join('');
    let win = [0, Math.max(0, pts.length - 1)];
    let firstDraw = freshLine;
    const draw = () => { lineChart(box, pts.slice(win[0], win[1] + 1), series.map((s) => ({ ...s, on: !!shown[s.k] })), { daily: all, animate: firstDraw, live: win[1] === pts.length - 1 && (d.range === '1h' || d.range === '24h'), ghost: d.range === '24h' ? (box.__ghost || ghostPts) : null }); firstDraw = false; };
    legend.innerHTML = series.map((s) => `<button class="${s.cls}${shown[s.k] ? ' on' : ''}" data-k="${s.k}"><i></i>${s.name}</button>`).join('') + (d.range === '24h' ? '<span class="pl-colkey"><i class="ghost"></i>Yesterday, in a match</span>' : '');
    legend.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const k = +b.dataset.k; if (Object.values(shown).filter(Boolean).length === 1 && shown[k]) return; shown[k] = !shown[k]; b.classList.toggle('on', shown[k]); draw(); };
    if (pts.length < 3) { ov.innerHTML = ''; draw(); return; }
    // the overview: the whole range small, with a window you can drag, stretch or click to move
    const OW = 1000, OH = 46, ot0 = pts[0][0], ot1 = pts.at(-1)[0], omax = Math.max(1, ...pts.map((p) => p[1]));
    const ox = (t) => ((t - ot0) / Math.max(1, ot1 - ot0)) * OW, oy = (v) => OH - (v / omax) * (OH - 4);
    ov.innerHTML = `<svg viewBox="0 0 ${OW} ${OH}" preserveAspectRatio="none"><path d="M0,${OH}${pts.map((p) => `L${ox(p[0]).toFixed(1)},${oy(p[1]).toFixed(1)}`).join('')}L${OW},${OH}Z"/></svg><div class="pl-win"><i class="l"></i><i class="r"></i></div>`;
    const wEl = ov.querySelector('.pl-win');
    const place = () => { wEl.style.left = (ox(pts[win[0]][0]) / OW) * 100 + '%'; wEl.style.width = ((ox(pts[win[1]][0]) - ox(pts[win[0]][0])) / OW) * 100 + '%'; };
    const idxAt = (clientX) => { const r = ov.getBoundingClientRect(), t = ot0 + ((clientX - r.left) / r.width) * (ot1 - ot0); let bi = 0; for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i][0] - t) < Math.abs(pts[bi][0] - t)) bi = i; return bi; };
    let drag = null;
    ov.onpointerdown = (e) => {
      ov.setPointerCapture(e.pointerId);
      const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : e.target === wEl ? 'move' : 'jump';
      if (mode === 'jump') { const span = win[1] - win[0], c = idxAt(e.clientX); win = [Math.max(0, Math.min(pts.length - 1 - span, c - (span >> 1))), 0]; win[1] = win[0] + span; place(); draw(); }
      drag = { mode, x: idxAt(e.clientX), w: [...win] };
    };
    ov.onpointermove = (e) => {
      if (!drag) return; const i = idxAt(e.clientX), dlt = i - drag.x;
      if (drag.mode === 'l') win = [Math.min(drag.w[1] - 2, Math.max(0, drag.w[0] + dlt)), drag.w[1]];
      else if (drag.mode === 'r') win = [drag.w[0], Math.max(drag.w[0] + 2, Math.min(pts.length - 1, drag.w[1] + dlt))];
      else { const span = drag.w[1] - drag.w[0], s = Math.max(0, Math.min(pts.length - 1 - span, drag.w[0] + dlt)); win = [s, s + span]; }
      place(); draw();
    };
    ov.onpointerup = () => { drag = null; };
    place(); draw();
  }

  // ---- days, weeks and months, like a stock table
  function paintTable(d) {
    const rows = d.table?.[table] || [], box = root.querySelector('#pl-table');
    const label = (r) => table === 'month' ? new Date(r.from + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : table === 'week' ? 'Week of ' + new Date(r.from + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : new Date(r.from + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    const ch = (v, f = num) => (v == null ? '<span class="pl-dim">–</span>' : `<span class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${signed(v, f)}</span>`);
    const pc = (v) => (v == null ? '<span class="pl-dim">–</span>' : `<span class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${v}%</span>`);
    box.innerHTML = `<div class="pl-tr pl-th"><span>${table === 'day' ? 'Day' : table === 'week' ? 'Week' : 'Month'}</span><span>Peak</span><span>Gain</span><span>% gain</span><span>Average</span><span>Avg gain</span><span>Avg % gain</span><span>Peak online</span></div>`
      + (rows.map((r, i) => `<div class="pl-tr"><span>${esc(label(r))}${i === 0 ? ' <em class="pl-dim">so far</em>' : r.days && table !== 'day' ? ` <em class="pl-dim">${r.days}d</em>` : ''}</span><span>${num(r.peak)}</span>${ch(r.gain)}${pc(r.pct)}<span>${r.avg ? num(r.avg) : '<span class="pl-dim">–</span>'}</span>${r.avg ? ch(r.avgGain) : '<span class="pl-dim">–</span>'}${r.avg ? pc(r.avgPct) : '<span class="pl-dim">–</span>'}<span>${r.peakOnline ? num(r.peakOnline) : '–'}</span></div>`).join('') || '<p class="pl-none">The first full day is still being counted.</p>');
  }

  // ---- the mosaic: every mode and island, sized by players, with their pictures
  function paintMosaic(d) {
    const box = root.querySelector('#pl-mosaic');
    const items = (d.mosaic || []).filter((m) => m.players > 0).sort((a, b) => b.players - a.players);
    const lay = () => {
      const W = box.clientWidth || 1000, H = Math.max(360, Math.min(620, W * 0.52));
      box.style.height = H + 'px';
      const tiles = squarify(items, W, H), total = items.reduce((n, x) => n + x.players, 0);
      box.innerHTML = tiles.map((t, i) => {
        const big = t.w > 150 && t.h > 90, mid = t.w > 70 && t.h > 46;
        return `<button class="pl-tile${t.epic ? ' epic' : ''}${big ? ' big' : mid ? ' mid' : ''}" data-code="${esc(t.code)}" style="left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;--d:${Math.min(i, 40) * 18}ms" title="${esc(`${t.title || t.code}${t.creator ? ' by ' + t.creator : ''}: ${num(t.players)} playing (${pct(t.players, total)}%)`)}">
          ${t.img && t.w > 14 && t.h > 10 ? `<span class="pl-tile-img" style="background-image:url('${esc(t.img)}')"></span>` : ''}
          ${mid ? `<span class="pl-tile-t"><b>${esc(t.title || t.code)}</b><em>${short(t.players)}${big ? ` · ${pct(t.players, total)}%` : ''}</em></span>` : ''}
        </button>`;
      }).join('');
    };
    lay();
    // the tiles fly in once; after that a new size just re-lays them, a moment after the resizing stops
    setTimeout(() => box.classList.add('ready'), 1400);
    let w = box.clientWidth, t = 0; const ro = new ResizeObserver(() => { if (box.clientWidth === w) return; w = box.clientWidth; clearTimeout(t); t = setTimeout(() => { box.classList.add('ready'); lay(); }, 120); }); ro.observe(box); offs.push(() => { ro.disconnect(); clearTimeout(t); });
  }

  // ---- the splits
  function paintSplits(d) {
    const n = d.now, br = n.modes.find((m) => m.code === 'experience_br')?.players || 0, top10 = d.top.slice(0, 10).reduce((s, i) => s + i.players, 0);
    const split = (title, a, b, an, bn) => `<section class="pl-card pl-split"><h2>${title}</h2><div class="pl-sbar"><i class="sa" style="width:${pct(a, a + b)}%"></i><i class="sb" style="width:${pct(b, a + b)}%"></i></div>
      <div class="pl-sv"><div><b>${pct(a, a + b)}%</b><span>${short(a)}</span><em class="sa">${an}</em></div><div><b>${pct(b, a + b)}%</b><span>${short(b)}</span><em class="sb">${bn}</em></div></div></section>`;
    root.querySelector('#pl-splits').innerHTML = split('Epic vs creators', n.epic, n.creative, 'Epic’s modes', 'Creator islands')
      + split('Battle Royale vs the rest', br, n.total - br, 'Battle Royale', 'Everything else')
      + split('Top 10 islands vs the rest', top10, n.creative - top10, 'Top 10 islands', 'Every other island');
  }

  // ---- the four lists
  function paintLists(d) {
    const rel = (p) => { const days = Math.round((Date.now() - Date.parse(p)) / 86400000); return days <= 0 ? 'today' : days === 1 ? '1 day' : `${days} days`; };
    const minutes = d.creators.some((c) => c.minutes);
    root.querySelector('#pl-crcol').textContent = minutes ? 'Hours' : 'Islands';
    const lists = {
      top: d.top.map((i) => ({ code: i.code, img: i.img, title: i.title || i.code, sub: i.creator ? 'by ' + i.creator : i.code, a: num(i.players), b: num(i.peak) })),
      creators: d.creators.map((c) => ({ img: c.img, title: c.name, sub: `${c.islands} island${c.islands === 1 ? '' : 's'} on Discover now`, a: num(c.players), b: minutes ? short(Math.round((c.minutes || 0) / 60)) : c.islands, round: true })),
      releases: d.releases.map((i) => ({ code: i.code, img: i.img, title: i.title || i.code, sub: i.creator ? 'by ' + i.creator : '', a: num(i.players), b: rel(i.published) })),
      fresh: d.fresh.map((i) => ({ code: i.code, img: i.img, title: i.title || i.code, sub: i.creator ? 'by ' + i.creator : '', a: num(i.players), b: num(i.peak) })),
    };
    for (const card of root.querySelectorAll('.pl-list')) {
      const rows = lists[card.dataset.list] || [], ol = card.querySelector('ol'), more = card.querySelector('.pl-more');
      let n = 10;
      const fill = () => {
        ol.innerHTML = rows.slice(0, n).map((r, i) => `<li${r.code ? ` data-code="${esc(r.code)}" tabindex="0"` : ''}><span class="pl-rank">${i + 1}</span>${img(r.img, 'pl-thumb' + (r.round ? ' round' : ''))}<span class="pl-name"><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span><span class="pl-a">${esc(String(r.a))}</span><span class="pl-b">${esc(String(r.b))}</span></li>`).join('') || '<li class="pl-none">Nothing here right now.</li>';
        more.hidden = rows.length <= 10; more.textContent = n > 10 ? 'Less' : 'More';
      };
      more.onclick = () => { n = n > 10 ? 10 : 25; fill(); };
      ol.onkeydown = (e) => { if (e.key === 'Enter' && e.target.dataset.code) openIsland(e.target.dataset.code); };
      fill();
    }
  }

  // ---- yesterday on the biggest islands, as Epic published it
  function paintYesterday(d) {
    const o = d.official, box = root.querySelector('#pl-yday'); if (!o) return;
    const date = new Date(o.day + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    const tile = (label, v, sub = '') => `<div class="pl-ystat"><span>${label}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    box.hidden = false;
    box.innerHTML = `<div class="pl-card-h"><h2>Yesterday on the top ${num(o.islands)} islands</h2><small>${esc(date)}, Epic’s own figures</small></div>
      <div class="pl-ygrid">${tile('Plays', short(o.plays))}${tile('Hours played', short(Math.round(o.minutes / 60)))}${tile('Average session', (o.plays ? (o.minutes / o.plays).toFixed(1) : '–') + ' min')}${tile('Favorites', short(o.favorites))}${tile('Recommendations', short(o.recommendations))}</div>`;
  }

  function paintModes(d) {
    const all = d.now.modes.reduce((s, m) => s + m.players, 0) || 1;
    const box = root.querySelector('#pl-modes');
    box.innerHTML = d.now.modes.map((m) => `<div class="pl-bar pl-mrow" data-code="${esc(m.code)}">${img(m.img, 'pl-mthumb')}<span class="n">${esc(m.name)}</span><span class="t"><i style="width:${(m.players / d.now.modes[0].players) * 100}%"></i></span><span class="v">${pct(m.players, all)}%<em>${short(m.players)}</em></span></div>`).join('');
  }

  function paintBars(box, rows) {
    const top = Math.max(1, ...rows.map((r) => r.v || 0));
    box.innerHTML = rows.map((r) => `<div class="pl-bar"><span class="n">${esc(r.name)}</span><span class="t"><i style="width:${r.v ? (r.v / top) * 100 : 0}%"></i></span><span class="v">${r.v == null ? '<em>soon</em>' : num(r.v)}</span></div>`).join('');
  }

  // ---- time on Discover's home page
  function paintDiscover(d) {
    const box = root.querySelector('#pl-disc'), t = d.discover?.[disc];
    const list = (title, sub, rows) => `<div class="pl-dlist"><h3>${title}<small>${sub}</small></h3>${rows?.length ? `<ol>${rows.map((r, i) => `<li data-code="${esc(r.code)}" tabindex="0"><span class="pl-rank">${i + 1}</span>${img(r.img, 'pl-thumb')}<span class="pl-name"><b>${esc(r.title || r.code)}</b><small>${esc(r.creator ? 'by ' + r.creator : '')}</small></span><span class="pl-a">${r.minutes >= 90 ? Math.round(r.minutes / 60) + ' h' : r.minutes + ' min'}</span></li>`).join('')}</ol>` : '<p class="pl-none">Counting starts with the next reading.</p>'}</div>`;
    box.innerHTML = list('On the top rows', 'Top 10 and Top Rated rows on Discover’s category pages', t?.top) + list('Anywhere on Discover', 'any row on Discover’s pages', t?.any);
  }

  // ---- a typical day: the usual players in a match for each hour (in the viewer's time), per weekday or across the
  // week, with today so far drawn over it, the busiest and quietest hours, and how right now compares with usual
  let dayPick = null;
  function paintHeat(d) {
    const box = root.querySelector('#pl-heat'); if (!box) return;
    // UTC weekday x hour -> the viewer's local weekday x hour
    const now = new Date(), today = now.getDay(), cells = Array(7 * 24).fill(null);
    if (d.hours?.length) {
      // each hour of the last 4 weeks, placed by the viewer's own weekday and hour; today is left out, it is what "usual" is compared with
      const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
      const acc = Array.from({ length: 7 * 24 }, () => [0, 0]);
      for (const [m, v] of d.hours) { const t = new Date(m * 60000); if (t >= midnight) continue; const k = t.getDay() * 24 + t.getHours(); acc[k][0] += v; acc[k][1]++; }
      acc.forEach(([sum, n], k) => { if (n) cells[k] = Math.round(sum / n); });
    } else {
      // the older answer: weekday x hour in UTC, moved to the viewer's time
      const off = -now.getTimezoneOffset() / 60;
      (d.heat || []).forEach((v, i) => { if (v == null) return; const wd = Math.floor(i / 24), h = i % 24, lh = h + off, nwd = (wd + Math.floor(lh / 24) + 7) % 7, nh = ((lh % 24) + 24) % 24; cells[nwd * 24 + Math.floor(nh)] = v; });
    }
    if (dayPick == null) dayPick = today;
    const avgOf = (list) => { const v = list.filter((x) => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
    const hours = (wd) => Array.from({ length: 24 }, (_, h) => wd === 'all' ? avgOf([0, 1, 2, 3, 4, 5, 6].map((w) => cells[w * 24 + h])) : cells[wd * 24 + h]);
    // a day counts once nearly every hour of it has been seen (counting began part-way through a day)
    const full = (wd) => hours(wd).filter((v) => v != null).length >= 20;
    const dayAvg = (wd) => (full(wd) ? avgOf(hours(wd)) : null);
    const usual = hours(dayPick);
    if (!full(dayPick)) {
      // no past day like this one yet (counting began Dec 9): show the whole week instead
      if (dayPick !== 'all' && full('all')) { dayPick = 'all'; return paintHeat(d); }
      box.innerHTML = '<p class="pl-soon">A typical day fills in after a few days of counting.</p>'; return;
    }
    // today so far, by local hour, from the day's 10-minute windows (the 1D data, or what the page last kept)
    const todayPts = (pts) => { const start = new Date(now); start.setHours(0, 0, 0, 0); const by = Array(24).fill(null); for (const p of pts || []) { const t = new Date(p[0] * 60000); if (t >= start) { const h = t.getHours(); by[h] = Math.max(by[h] || 0, p[1]); } } return by; };
    const draw = (todayBy) => {
      const showToday = (dayPick === today || dayPick === 'all') && todayBy.some((v) => v != null);
      const all = [...usual, ...(showToday ? todayBy : [])].filter((v) => v != null);
      const step = niceStep(Math.max(...all), 4), top = Math.ceil((Math.max(...all) * 1.04) / step) * step, W = 1000, H = 220, X = (h) => (h / 23) * W, Y = (v) => H - (v / top) * H;
      const line = (arr) => { let dd = '', pen = false; arr.forEach((v, h) => { if (v == null) { pen = false; return; } dd += `${pen ? 'L' : 'M'}${X(h).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; }); return dd; };
      const fill = (() => { const pts = usual.map((v, h) => (v == null ? null : [X(h), Y(v)])).filter(Boolean); return pts.length > 1 ? `M${pts[0][0]},${H}` + pts.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('') + `L${pts.at(-1)[0]},${H}Z` : ''; })();
      const known = usual.map((v, h) => [h, v]).filter((x) => x[1] != null);
      const busy = known.reduce((a, b) => (b[1] > a[1] ? b : a)), quiet = known.reduce((a, b) => (b[1] < a[1] ? b : a));
      const hr = (h) => new Date(2026, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' });
      const nh = now.getHours(), nowV = todayBy[nh] ?? todayBy[nh - 1] ?? null, base = full(today) ? today : 'all', usualNow = full(base) ? hours(base)[nh] : null;
      const diff = nowV != null && usualNow ? Math.round((nowV / usualNow - 1) * 100) : null;
      const dayName = dayPick === 'all' ? 'day' : DAYS[dayPick];
      box.innerHTML = `
        <div class="pl-days">${['all', 1, 2, 3, 4, 5, 6, 0].map((wd) => { const a = dayAvg(wd); return `<button data-wd="${wd}" class="${String(dayPick) === String(wd) ? 'on' : ''}${wd === today ? ' today' : ''}" ${a ? '' : `disabled title="No past ${wd === 'all' ? 'days' : DAYS[wd]} counted yet"`}><b>${wd === 'all' ? 'Every day' : DAYS[wd].slice(0, 3)}</b><small>${a ? short(a) + ' avg' : '–'}</small></button>`; }).join('')}</div>
        <div class="pl-dayplot">
          <div class="pl-y">${Array.from({ length: Math.round(top / step) }, (_, i) => (i + 1) * step).map((v) => `<span style="top:${(1 - v / top) * 100}%">${short(v)}</span>`).join('')}</div>
          <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
            <defs><linearGradient id="pl-dayg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#4ee6b4" stop-opacity=".35"/><stop offset="1" stop-color="#4ee6b4" stop-opacity="0"/></linearGradient></defs>
            <g class="g">${Array.from({ length: Math.round(top / step) }, (_, i) => (i + 1) * step).map((v) => `<line x1="0" x2="${W}" y1="${(1 - v / top) * H}" y2="${(1 - v / top) * H}"/>`).join('')}</g>
            <path d="${fill}" fill="url(#pl-dayg)"/><path class="usual" d="${line(usual)}"/>
            ${showToday ? `<path class="today" d="${line(todayBy)}"/>` : ''}
            ${dayPick === today ? `<line class="nowl" x1="${X(nh + now.getMinutes() / 60)}" x2="${X(nh + now.getMinutes() / 60)}" y1="0" y2="${H}"/>` : ''}
          </svg>
          <div class="pl-x">${[0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<span style="left:${(h / 23) * 100}%">${esc(hr(h))}</span>`).join('')}</div>
          <div class="pl-cross" hidden><i class="b"></i><i class="a"></i></div><div class="pl-tip" hidden></div>
        </div>
        <div class="pl-daykey"><span><i class="usual"></i>Usual ${dayPick === 'all' ? 'day' : esc(DAYS[dayPick])}</span>${showToday ? '<span><i class="today"></i>Today so far</span>' : ''}</div>
        <div class="pl-dayfacts">
          <div><span>Busiest</span><b>${esc(hr(busy[0]))}</b><small>${num(busy[1])} in a match</small></div>
          <div><span>Quietest</span><b>${esc(hr(quiet[0]))}</b><small>${num(quiet[1])} in a match</small></div>
          <div><span>Swing</span><b>${Math.round((busy[1] / quiet[1] - 1) * 100)}%</b><small>more players at the busiest hour</small></div>
          ${diff != null ? `<div><span>Right now</span><b class="${diff >= 0 ? 'up' : 'down'}">${diff >= 0 ? '+' : '−'}${Math.abs(diff)}%</b><small>vs a usual ${base === 'all' ? 'day' : esc(DAYS[today])} at ${esc(hr(nh))}</small></div>` : ''}
        </div>`;
      box.querySelectorAll('[data-wd]').forEach((b) => b.onclick = () => { dayPick = b.dataset.wd === 'all' ? 'all' : +b.dataset.wd; paintHeat(last || d); });
      // hover: the hour, its usual figure and today's
      const plot = box.querySelector('.pl-dayplot'), tip = plot.querySelector('.pl-tip'), cross = plot.querySelector('.pl-cross');
      plot.onpointermove = (e) => {
        const r = plot.getBoundingClientRect(), h = Math.max(0, Math.min(23, Math.round(((e.clientX - r.left) / r.width) * 23)));
        const u = usual[h], t = showToday ? todayBy[h] : null, px = (X(h) / W) * 100;
        cross.hidden = false; cross.style.left = px + '%';
        const [cu, ct] = cross.children; cu.hidden = u == null; cu.style.top = (Y(u || 0) / H) * 100 + '%'; ct.hidden = t == null; ct.style.top = (Y(t || 0) / H) * 100 + '%';
        tip.hidden = false; tip.style.left = Math.min(86, Math.max(12, px)) + '%';
        tip.innerHTML = `<small>${esc(hr(h))}</small><div class="b"><i></i>Usual ${esc(dayName)}<b>${u == null ? '–' : num(u)}</b></div>${t != null ? `<div class="a"><i></i>Today<b>${num(t)}</b></div>` : ''}`;
      };
      plot.onpointerleave = () => { tip.hidden = true; cross.hidden = true; };
    };
    if (d.range === '24h' || d.range === '1h') draw(todayPts(d.series));
    else { draw(Array(24).fill(null)); window.fc.players('24h', { cached: true }).then((c) => { if (c?.series && root.isConnected) draw(todayPts(c.series)); }).catch(() => {}); }
  }


  // ---- one island's (or mode's) page, over the main page
  async function openIsland(code) {
    const box = root.querySelector('#pl-island'); if (!box) return;
    island = code;
    const known = [...(last?.mosaic || []), ...(last?.top || []), ...(last?.fresh || []), ...(last?.releases || [])].find((x) => x.code === code) || {};
    box.hidden = false; document.documentElement.classList.add('pl-lock');
    box.innerHTML = `<div class="pl-isheet" role="dialog" aria-modal="true" aria-label="${esc(known.title || code)}"><button class="pl-x-btn" aria-label="Close">✕</button><div class="ghost pl-ighost"><div class="pl-ighost-h"><i class="gh gh-img"${known.img ? ` style="background:url('${esc(known.img)}') center/cover"` : ''}></i><span><i class="gh r8" style="width:60%;height:34px"></i><i class="gh" style="width:30%;height:14px"></i><i class="gh pill" style="width:200px;height:34px"></i></span></div><i class="gh r18" style="height:280px;margin:0 24px 16px"></i><div class="pl-ighost-t">${'<i class="gh r8"></i>'.repeat(6)}</div></div></div>`;
    const close = () => { box.hidden = true; box.innerHTML = ''; island = null; document.documentElement.classList.remove('pl-lock'); document.removeEventListener('keydown', esc_); };
    const esc_ = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc_);
    box.onclick = (e) => { if (e.target === box || e.target.closest('.pl-x-btn')) close(); };
    const d = await window.fc.playersIsland(code).catch(() => ({ error: 'offline' }));
    if (island !== code || !box.isConnected) return;
    if (d.error) { llamaScreen(box.querySelector('.pl-ighost'), looksOffline(d.error) ? 'offline' : 'error', { title: 'This island didn’t load', text: 'Check your connection and try again.', actions: [['Try again', () => openIsland(code), true]] }); return; }
    const m = d.meta || {}, title = m.title || known.title || d.mode || code, o = d.official?.daily || null;
    const today = new Date().toISOString().slice(0, 10), done = (x) => String(x.timestamp).slice(0, 10) < today;
    const lastOf = (k) => { const a = (o?.[k] || []).filter((x) => x.value != null && done(x)); return [a.at(-1)?.value ?? null, a.at(-2)?.value ?? null]; };
    const ret = (o?.retention || []).filter((x) => x.d1 != null && done(x)).at(-1);
    const stat = (label, v, prev, f = num) => `<div class="pl-ystat"><span>${label}</span><b>${v == null ? '–' : f(v)}</b>${v != null && prev != null && prev !== 0 ? `<small class="${v >= prev ? 'up' : 'down'}">${v >= prev ? '▲' : '▼'} ${Math.abs(pct(v - prev, prev))}%</small>` : ''}</div>`;
    const hourlyPeak = Math.max(0, ...(d.official?.hourly || []).map((x) => x[1]));
    const peak = Math.max(d.peak?.v || 0, hourlyPeak);
    const [plays, playsP] = lastOf('plays'), [uniq, uniqP] = lastOf('uniquePlayers'), [mins, minsP] = lastOf('minutesPlayed'), [avg, avgP] = lastOf('averageMinutesPerPlayer'), [fav, favP] = lastOf('favorites'), [rec, recP] = lastOf('recommendations');
    box.querySelector('.pl-isheet').innerHTML = `<button class="pl-x-btn" aria-label="Close">✕</button>
      <header class="pl-ihead">${m.img ? `<div class="pl-ihead-bg" style="background-image:url('${esc(m.img)}')"></div>` : ''}
        ${img(m.img, 'pl-iimg')}
        <div class="pl-ititle"><h2>${esc(title)}</h2><p>${m.creator ? 'by <b>' + esc(m.creator) + '</b>' : d.mode ? 'Epic’s own mode' : ''}${m.published ? ` · out ${esc(new Date(m.published).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }))}` : ''}</p>
          <div class="pl-itags">${(m.tags || []).map((t) => `<span>${esc(tagName(t))}</span>`).join('')}</div>
          ${isCode(code) ? `<button class="pl-code" data-copy="${esc(code)}">${esc(code)}<em>Copy code</em></button>` : ''}</div>
        <div class="pl-inow"><b>${d.players == null ? '–' : num(d.players)}</b><span>playing now</span><b class="pk">${peak ? num(peak) : '–'}</b><span>peak${hourlyPeak > (d.peak?.v || 0) ? ' this week' : ' since counting began'}</span></div>
      </header>
      <section class="pl-ichart"><div class="pl-card-h"><h2>Players</h2><small>${d.official?.hourly?.length ? 'hourly peaks from Epic for the last 7 days, and Polaris’s own readings' : 'Polaris’s own readings'}</small></div><div class="pl-chart" id="pl-ichart"></div><div class="pl-legend" id="pl-ilegend"></div></section>
      ${o ? `<section><div class="pl-card-h"><h2>Yesterday</h2><small>Epic’s published figures, compared with the day before</small></div>
        <div class="pl-ygrid">${stat('Plays', plays, playsP, short)}${stat('Players', uniq, uniqP, short)}${stat('Hours played', mins == null ? null : Math.round(mins / 60), minsP == null ? null : Math.round(minsP / 60), short)}${stat('Average session', avg, avgP, (v) => v.toFixed(1) + ' min')}${stat('Favorites', fav, favP, short)}${stat('Recommendations', rec, recP, short)}${ret ? `<div class="pl-ystat"><span>Players back next day</span><b>${Math.round(ret.d1 * 100)}%</b></div><div class="pl-ystat"><span>Back a week later</span><b>${Math.round(ret.d7 * 100)}%</b></div>` : ''}</div></section>
      <section><div class="pl-card-h"><h2>Day by day</h2></div><div class="pl-table pl-itable"><div class="pl-tr pl-th"><span>Day</span><span>Peak</span><span>Plays</span><span>Players</span><span>Hours</span><span>Session</span><span>Favorites</span></div>${(o.peakCCU || []).map((x, i) => ({ t: x.timestamp, peak: x.value, plays: o.plays?.[i]?.value, uniq: o.uniquePlayers?.[i]?.value, mins: o.minutesPlayed?.[i]?.value, avg: o.averageMinutesPerPlayer?.[i]?.value, fav: o.favorites?.[i]?.value })).filter((r) => r.peak != null).reverse().map((r) => `<div class="pl-tr"><span>${esc(new Date(r.t).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }))}${String(r.t).slice(0, 10) === today ? ' <em class="pl-dim">so far</em>' : ''}</span><span>${num(r.peak)}</span><span>${short(r.plays)}</span><span>${short(r.uniq)}</span><span>${short(Math.round((r.mins || 0) / 60))}</span><span>${r.avg != null ? r.avg.toFixed(1) + ' min' : '–'}</span><span>${short(r.fav)}</span></div>`).join('')}</div></section>` : isCode(code) ? '<p class="pl-dim">Epic doesn’t publish figures for this island yet (it does for islands with enough players).</p>' : '<p class="pl-dim">Epic publishes plays and retention for creator islands only; its own modes show Polaris’s readings.</p>'}`;
    // the chart: Epic's hourly peaks and Polaris's readings on one timeline
    const byT = new Map();
    for (const [t, v] of d.official?.hourly || []) byT.set(t, [t, v, null]);
    for (const [t, v] of d.series || []) { const p = byT.get(t) || [t, null, null]; p[2] = v; byT.set(t, p); }
    const pts = [...byT.values()].sort((a, b) => a[0] - b[0]);
    const ser = [{ k: 1, name: 'Hourly peak (Epic)', cls: 'a', on: !!d.official?.hourly?.length }, { k: 2, name: 'Polaris’s readings', cls: 'b', on: !!d.series?.length }];
    lineChart(box.querySelector('#pl-ichart'), pts, ser, { empty: 'No readings for this one yet. It shows up once it’s among the 300 most played.' });
    box.querySelector('#pl-ilegend').innerHTML = ser.filter((s) => s.on).map((s) => `<button class="${s.cls} on" tabindex="-1"><i></i>${s.name}</button>`).join('');
    box.querySelector('.pl-x-btn').focus();
    const cp = box.querySelector('[data-copy]'); if (cp) cp.onclick = () => copy(cp.dataset.copy);
  }

  await paintCached();
  await load(true);
  // keep it live while it's open
  timer = setInterval(() => { if (!document.hidden) load(false); }, 120_000);
  return () => { alive = false; clearInterval(timer); offs.forEach((f) => f()); root.removeEventListener('click', openFromClick); document.documentElement.classList.remove('pl-lock'); };
}
