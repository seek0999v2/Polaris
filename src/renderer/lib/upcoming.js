// Early shop: the sections Epic has already put on its shop page that aren't on sale yet (server shop.ts,
// api.polaris.fm/v1/shop/upcoming), the same page the game's shop reads. The next day's sections appear there hours
// before the reset, and collab sections often before they drop. Read at most once a minute.
const URL_ = 'https://api.polaris.fm/v1/shop/upcoming';
let cache = { t: 0, v: null };
export async function upcoming(fresh = false) {
  if (!fresh && cache.v && Date.now() - cache.t < 60e3) return cache.v;
  try { const r = await fetch(URL_, { cache: 'no-cache' }); if (r.ok) cache = { t: Date.now(), v: await r.json() }; }
  catch { /* offline: last copy */ }
  return cache.v;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safe = (u) => (/^https:\/\/cdn\d*\.unrealengine\.com\/[^"'()\s]+$/.test(u || '') ? u : '');
function ago(ms) { const m = Math.round(ms / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; }
function until(ms) { const m = Math.max(0, Math.round(ms / 60e3)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; }
export function whenText(s, now = Date.now()) {
  const start = s.starts ? Date.parse(s.starts) : null;
  return start && start > now ? { on: false, text: `In the shop in ${until(start - now)}` } : { on: true, text: `Spotted ${ago(now - Date.parse(s.firstSeen))}, not on sale yet` };
}

// what's coming that really isn't in today's shop: never a section that's already selling (its id or name matches one of
// the shop's own sections), and never one whose start time has passed on a list that wasn't worked out again since
export function stillComing(sections, live = [], now = Date.now()) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ids = new Set(), names = new Set();
  for (const g of live) { ids.add(norm(String(g.id || '').split('.')[0])); names.add(norm(g.name)); }
  return (sections || []).filter((s) => !ids.has(norm(s.id)) && !names.has(norm(s.name)) && !(s.starts && Date.parse(s.starts) <= now));
}
// the rail above the shop's sections; '' when nothing is coming. live: today's shop sections ({ id, name })
export function upcomingRail(data, now = Date.now(), live = []) {
  // the ones with a start time first (soonest first), then the rest by when they were spotted (newest first)
  const list = stillComing(data?.sections, live, now).sort((a, b) => (!a.starts - !b.starts) || (Date.parse(a.starts || 0) - Date.parse(b.starts || 0)) || (Date.parse(b.firstSeen) - Date.parse(a.firstSeen)));
  if (!list.length) return '';
  return `<section class="sx-soon" id="soon" aria-label="Coming to the shop">
    <header><h2>Coming to the shop <span class="count">${list.length}</span></h2><p>On Epic's shop page already, not on sale yet. Names and art are Epic's; the offers show once they're live.</p></header>
    <div class="sx-soon-row">${list.map((s) => {
      const w = whenText(s, now), bg = safe(s.art?.background), fg = safe(s.art?.foreground), title = safe(s.art?.title);
      return `<article class="sx-soon-c" data-id="${esc(s.id)}" style="${bg ? `--bg:url('${bg}')` : ''}">
        ${fg ? `<img class="fg" src="${fg}" alt="" loading="lazy">` : ''}
        <div class="sx-soon-t">${title ? `<img class="ttl" src="${title}" alt="${esc(s.name)}" loading="lazy">` : `<b>${esc(s.name)}</b>`}${s.subtitle ? `<small>${esc(s.subtitle)}</small>` : ''}</div>
        <span class="sx-soon-when${w.on ? ' on' : ''}" data-starts="${esc(s.starts || '')}" data-seen="${esc(s.firstSeen)}">${esc(w.text)}</span>
      </article>`;
    }).join('')}</div>
  </section>`;
}
// keeps the "in 3 h 12 min" / "spotted 20 min ago" lines current (once a minute). When a section's start time comes, its
// card leaves at once and onStart runs (the caller fetches the list again and redraws): no polling the rest of the day.
// Returns a stop function.
export function tickRail(root, onStart = null) {
  const t = setInterval(() => {
    if (!root.isConnected) return clearInterval(t);
    let started = false;
    for (const el of root.querySelectorAll('.sx-soon-when')) {
      if (el.dataset.starts && Date.parse(el.dataset.starts) <= Date.now()) { el.closest('.sx-soon-c')?.remove(); started = true; continue; }
      const w = whenText({ starts: el.dataset.starts || null, firstSeen: el.dataset.seen }); el.textContent = w.text; el.classList.toggle('on', w.on);
    }
    if (!started) return;
    const left = root.querySelectorAll('.sx-soon-c').length, n = root.querySelector('.sx-soon .count');
    if (n) n.textContent = left;
    if (!left) root.innerHTML = '';
    if (onStart) { clearInterval(t); onStart(); }
  }, 60e3);
  return () => clearInterval(t);
}
