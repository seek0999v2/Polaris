// Alerts: every Windows notification Polaris sends goes through here, so one place decides whether it is wanted, whether
// it should wait (quiet hours, or while Fortnite is open), and keeps a short history Settings can show.
// Everything runs on this PC: the shop, the sprite calendar and the game files are read locally, nothing is sent anywhere.
//
// Kinds (each one a switch in Settings → Alerts):
//   shop.wishlist   a wishlisted item is in the Item Shop
//   shop.returns    an item is back after a long time away (threshold: shop.returnDays)
//   shop.daily      a short summary of every new shop
//   sprites.drops   a sprite drop goes live (optionally ahead of time: sprites.lead minutes)
//   sprites.wanted  a sprite on your sprite wishlist comes back (always called out, even with drops off)
//   sprites.leaving sprites leave the loot pool tomorrow and you are missing variants of them
//   game.build      a new Fortnite build is live
//   game.cosmetics  new cosmetics landed in the files
//   game.recap      the patch recap for a new version is ready
//   game.data       map, sprites and Infinite data were re-read from your install
//   app.updates     a new Polaris version
//   app.winterfest  Winterfest presents
const DROP_HOUR = 14; // drops switch at 14:00 UTC (lib/sprites.js)
const HOUR = 3600 * 1000, DAY = 24 * HOUR;

const DEFAULTS = {
  shop: { wishlist: true, returns: true, returnDays: 365, daily: false, upcoming: true },
  sprites: { drops: true, lead: 0, wanted: true, leaving: true },
  game: { build: true, cosmetics: true, recap: true, data: false },
  app: { updates: true, winterfest: true },
  quiet: { on: false, from: '23:00', to: '09:00' },
  hold: 'never', // 'never' | 'match' (during a match) | 'game' (while Fortnite is open)
  silent: false,
  snooze: 0, // all alerts wait until this time (ms)
};

// saved settings over the defaults; the two switches from before Alerts existed carry over
function settings(raw, legacy = {}) {
  const out = JSON.parse(JSON.stringify(DEFAULTS));
  if (!raw) {
    if (legacy.notifyBuilds === false) out.game.build = false;
    if (legacy.notifyNew === false) out.game.cosmetics = false;
  }
  for (const [k, v] of Object.entries(raw || {})) {
    if (v && typeof v === 'object' && out[k] && typeof out[k] === 'object') Object.assign(out[k], v);
    else if (k in out) out[k] = v;
  }
  return out;
}
function enabled(s, kind) {
  const [g, k] = kind.split('.');
  return !(s[g] && s[g][k] === false);
}

// "HH:MM" in local time; the window may wrap past midnight (23:00 to 09:00)
function inQuiet(q, date = new Date()) {
  if (!q || !q.on) return false;
  const min = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? (+m[1]) * 60 + (+m[2]) : null; };
  const a = min(q.from), b = min(q.to); if (a == null || b == null || a === b) return false;
  const n = date.getHours() * 60 + date.getMinutes();
  return a < b ? n >= a && n < b : n >= a || n < b;
}

const dropAt = (day) => Date.parse(`${day}T${String(DROP_HOUR).padStart(2, '0')}:00:00Z`);
const names = (list, max = 3) => { const n = list.map((s) => String(s.name || s.id).replace(/ Sprite$/, '')); return n.length <= max ? n.join(', ') : `${n.slice(0, max).join(', ')} +${n.length - max}`; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// The sprite calendar as alert events: each drop (returning sprites from the rotations, brand-new ones from the release
// calendar's placeholders) and each "leaving tomorrow" for drops where you are still missing variants.
// coll: the Sprites page collection { owned: { variantId }, want: [variantId] }.
function spriteEvents(data, coll = {}, s = DEFAULTS) {
  if (!data?.sprites) return [];
  const owned = coll.owned || {}, want = new Set(coll.want || []);
  const days = new Map(); // day -> { known: [sprite], fresh: n, variants: n, update }
  const day = (d) => { if (!days.has(d)) days.set(d, { known: [], fresh: 0, variants: 0, update: null }); return days.get(d); };
  for (const sp of data.sprites) { const r = data.rotations?.[sp.rotation]; if (r?.from && sp.soon && sp.soon !== 'None') { const x = day(r.from); x.known.push(sp); if (r.since) x.since = Date.parse(r.since); } }
  for (const d of Object.values(data.drops || {})) if (d.date && (d.newSprites || d.newVariants)) { const x = day(d.date); x.fresh += d.newSprites || 0; x.variants += d.newVariants || 0; x.update = x.update || d.update || null; }
  const out = [];
  for (const [d, x] of days) {
    const at = x.since || dropAt(d), wanted = x.known.filter((sp) => sp.variants?.some((v) => want.has(v.id)));
    const what = [x.known.length ? names(x.known) : '', x.fresh ? plural(x.fresh, 'new sprite') : '', x.variants ? plural(x.variants, 'new variant') : ''].filter(Boolean).join(' + ');
    const via = x.update ? ` with v${x.update}` : '';
    if (wanted.length) out.push({ id: `sprites.wanted:${d}`, kind: 'sprites.wanted', at, nav: 'sprites', soon: `${names(wanted, 2)} back (on your wishlist)`, title: `${names(wanted, 2)} ${wanted.length === 1 ? 'is' : 'are'} back`, body: `On your sprite wishlist, in the loot pool from now. Also in this drop: ${what}.` });
    if (s.sprites?.lead > 0) out.push({ id: `sprites.drops:${d}:early`, kind: 'sprites.drops', at: at - s.sprites.lead * 60000, nav: 'sprites', before: at, soon: `Heads-up before the drop: ${what}`, title: `Sprite drop in ${s.sprites.lead >= 60 ? plural(Math.round(s.sprites.lead / 60), 'hour') : plural(s.sprites.lead, 'minute')}`, body: `${what}${via}.` });
    // with a wishlisted sprite in it, the wishlist alert says it all (it names the rest of the drop too)
    if (!(wanted.length && s.sprites?.wanted !== false)) out.push({ id: `sprites.drops:${d}`, kind: 'sprites.drops', at, nav: 'sprites', soon: `Sprite drop: ${what}${via}`, title: x.fresh && !x.known.length ? `${plural(x.fresh, 'new sprite')} just dropped` : 'Sprite drop is live', body: `${what}${via}. In the loot pool now.` });
  }
  // leaving: one event per end day, only for drops with variants you don't have yet
  const ends = new Map();
  for (const sp of data.sprites) { const r = data.rotations?.[sp.rotation]; if (!r?.until) continue; const missing = (sp.variants || []).filter((v) => !owned[v.id]).length; if (!missing) continue; if (!ends.has(r.until)) ends.set(r.until, []); ends.get(r.until).push({ sp, missing }); }
  // someone who has never ticked a sprite off isn't told they're "missing" every variant; they just hear what's leaving
  const tracking = Object.keys(owned).length > 0;
  for (const [d, list] of ends) {
    const n = list.reduce((t, x) => t + x.missing, 0);
    out.push({ id: `sprites.leaving:${d}`, kind: 'sprites.leaving', at: dropAt(d) - DAY, nav: 'sprites', soon: `Last chance: ${names(list.map((x) => x.sp))} leave the next day`, title: `${names(list.map((x) => x.sp))} leave tomorrow`, body: tracking ? `You're still missing ${plural(n, 'variant')} from ${list.length === 1 ? 'it' : 'them'}. They go back in the vault in 24 hours.` : `${list.length === 1 ? 'It goes' : 'They go'} back in the vault in 24 hours.` });
  }
  return out.sort((a, b) => a.at - b.at);
}
// events due now: reached, not fired yet, and not stale (an early warning is pointless once the drop started)
function due(events, fired = {}, now = Date.now(), window = 3 * HOUR) {
  return events.filter((e) => !fired[e.id] && e.at <= now && now - e.at < window && !(e.before && now >= e.before));
}

// Items in today's shop that were last sold a long time ago. shopDate: the shop's date (ISO); entries: fortnite-api shop
// entries with brItems carrying shopHistory.
function shopReturns(entries, shopDate, minDays = 365) {
  const today = String(shopDate || '').slice(0, 10), t = Date.parse(today);
  const seen = new Set(), out = [];
  for (const e of entries || []) for (const it of e.brItems || []) {
    if (seen.has(it.id)) continue; seen.add(it.id);
    const before = (it.shopHistory || []).map((d) => String(d).slice(0, 10)).filter((d) => d < today).sort();
    if (!before.length) continue;
    const days = Math.round((t - Date.parse(before[before.length - 1])) / DAY);
    if (days >= minDays) out.push({ id: it.id, name: it.name, type: it.type?.displayValue || it.type?.value || '', days });
  }
  return out.sort((a, b) => b.days - a.days);
}
const ago = (days) => days >= 365 ? `${(days / 365).toFixed(days >= 730 ? 0 : 1).replace(/\.0$/, '')} year${days >= 730 ? 's' : ''}` : `${days} days`;

// fortnite-api's shop -> the daily summary line
function shopSummary(entries, returns) {
  const ids = new Set(); for (const e of entries || []) for (const it of e.brItems || []) ids.add(it.id);
  const fresh = [...ids].length;
  return { title: `The Item Shop just reset`, body: `${plural(fresh, 'item')} today${returns.length ? `, ${plural(returns.length, 'item')} back after a long break (${names(returns, 2)})` : ''}.` };
}

// deps: { get, set, show(title, body, nav, { silent }), held: async () => 'match'|'game'|null (what is happening now) }
function createAlerts(deps) {
  const { get, set, show } = deps;
  const cfg = () => settings(get('alerts', null), { notifyBuilds: get('notifyBuilds', true), notifyNew: get('notifyNew', true) });
  const log = (a) => { const h = get('alertLog', []); h.unshift(a); set('alertLog', h.slice(0, 60)); deps.onLog?.(a); };

  async function blocked(s) {
    if (s.snooze && Date.now() < s.snooze) return 'snooze';
    if (inQuiet(s.quiet)) return 'quiet';
    if (s.hold !== 'never') { const now = await deps.held(s.hold).catch(() => null); if (now) return now; }
    return null;
  }
  // kind: one of the kinds above; force skips the switch (the Test buttons)
  async function send(kind, title, body, nav, { force = false } = {}) {
    const s = cfg();
    if (!force && !enabled(s, kind)) return 'off';
    const entry = { at: Date.now(), kind, title, body, nav: nav || null };
    const why = force ? null : await blocked(s);
    if (why) { const q = get('alertQueue', []); q.push(entry); set('alertQueue', q.slice(-30)); log({ ...entry, held: why }); return 'held'; }
    show(title, body, nav, { silent: !!s.silent }); log(entry);
    return 'shown';
  }
  // the alerts held back during quiet hours or a match, once they may show: one by one if few, else one summary
  async function flush() {
    const q = get('alertQueue', []); if (!q.length) return;
    const s = cfg(); if (await blocked(s)) return;
    set('alertQueue', []);
    const fresh = q.filter((a) => Date.now() - a.at < 2 * DAY);
    if (fresh.length <= 2) for (const a of fresh) show(a.title, a.body, a.nav, { silent: !!s.silent });
    else show(`${fresh.length} alerts while you were away`, fresh.slice(0, 4).map((a) => a.title).join(' · '), 'inbox', { silent: !!s.silent });
    const h = get('alertLog', []); for (const a of h) if (a.held && fresh.some((f) => f.at === a.at && f.title === a.title)) { a.held = null; a.late = true; }
    set('alertLog', h); deps.onLog?.(null);
  }
  // the sprite calendar: called every minute with the sprite data and the Sprites collection
  async function spriteTick(data, coll) {
    const s = cfg();
    const fired = get('alertFired', {});
    let changed = false;
    for (const e of due(spriteEvents(data, coll, s), fired)) {
      fired[e.id] = Date.now(); changed = true;
      await send(e.kind, e.title, e.body, e.nav);
    }
    if (changed) { for (const [k, t] of Object.entries(fired)) if (Date.now() - t > 60 * DAY) delete fired[k]; set('alertFired', fired); }
  }
  async function shopChanged(shop) {
    const s = cfg(), date = shop?.data?.date || shop?.date, entries = shop?.data?.entries || shop?.entries || [];
    const done = get('alertShopDay', '');
    if (!date || done === date) return;
    set('alertShopDay', date);
    const returns = shopReturns(entries, date, Math.max(30, Number(s.shop.returnDays) || 365));
    if (s.shop.daily) { const m = shopSummary(entries, returns); await send('shop.daily', m.title, m.body, 'shop'); }
    else if (returns.length) await send('shop.returns', returns.length === 1 ? `${returns[0].name} is back after ${ago(returns[0].days)}` : `${returns.length} items back after a long break`, returns.length === 1 ? `Last in the Item Shop ${ago(returns[0].days)} ago.` : returns.slice(0, 4).map((r) => `${r.name} (${ago(r.days)})`).join(', '), 'shop#back');
  }
  return { send, flush, spriteTick, shopChanged, settings: cfg, setSettings: (v) => { set('alertQueue', get('alertQueue', [])); set('alerts', settings(v)); return cfg(); }, history: () => get('alertLog', []), upcoming: (data, coll) => spriteEvents(data, coll, cfg()).filter((e) => e.at > Date.now() && enabled(cfg(), e.kind)).slice(0, 6).map((e) => ({ ...e, title: e.soon || e.title })) };
}

// Epic's live windows on the rotations (the same as lib/sprites.js applyLive): exact on/off times from the calendar the
// game reads, via api.polaris.fm; a rotation Epic hasn't scheduled isn't on. Unchanged when no flag lines up.
function applyLive(data, live) {
  const flags = live?.flags; if (!data?.rotations || !flags) return data;
  const names = Object.keys(flags), find = (k) => flags[k] || flags[names.find((n) => n.endsWith(k))];
  const rotations = {}; let matched = 0;
  for (const [k, r] of Object.entries(data.rotations)) {
    const f = find(k);
    if (f) { matched++; rotations[k] = { ...r, since: f.since, untilAt: f.until, from: f.since.slice(0, 10), until: f.until ? f.until.slice(0, 10) : null, live: true }; }
    else rotations[k] = { ...r, notScheduled: true };
  }
  if (!matched) return data;
  // each upcoming drop's "coming soon" flag (Ch8S1_Sprites_Drop03_CS) ends the moment that drop goes live: its date
  const drops = {}; for (const [k, d] of Object.entries(data.drops || {})) { const f = flags[k]; drops[k] = f?.until ? { ...d, date: f.until.slice(0, 10), at: f.until } : d; }
  for (const [k, f] of Object.entries(flags)) if (/_Drop\d+_CS$/.test(k) && !drops[k] && f.until) drops[k] = { label: `Drop ${+k.match(/_Drop(\d+)_CS$/)[1]}`, date: f.until.slice(0, 10), at: f.until, flag: k, sprites: [], newSprites: 0, newVariants: 0, versions: [] };
  return { ...data, rotations, drops, liveAt: live.at };
}

module.exports = { applyLive, DEFAULTS, settings, enabled, inQuiet, spriteEvents, due, shopReturns, shopSummary, ago, createAlerts };
