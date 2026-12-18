// Sprite rules shared by the Sprites page and its tests. Two things to get right, both learnt the hard way:
//  1. A season's pool is not only the sprites released in it. Older sprites come back in "unvault drops"; their rotation
//     key starts with the season ("Ch8S1_Sprites_Rotating00"), while their own season stays the one they launched in.
//  2. A drop's calendar day is not when it goes live. Epic switches drops at 14:00 UTC on that day, and ends them at the
//     same time on the end day. The game build's "enabled" flag only says the drop is in this build, not that it started.

export const DROP_TIME = 'T14:00:00Z';

// has this calendar day's drop moment passed
export const reached = (day, now = Date.now()) => !!day && +now >= Date.parse(day + DROP_TIME);

// A rotation's start and end as moments: Epic's own times when the live calendar gave them (applyLive), else 14:00 UTC
// on the typed calendar day
const startOf = (r) => (r.since ? Date.parse(r.since) : r.from ? Date.parse(r.from + DROP_TIME) : null);
const endOf = (r) => (r.untilAt ? Date.parse(r.untilAt) : r.until ? Date.parse(r.until + DROP_TIME) : null);

// 'live', 'coming' or 'vaulted' for a sprite, from its drop
export function spriteStatus(s, rotations, now = Date.now()) {
  const r = s.rotation && rotations[s.rotation];
  if (!r) return 'vaulted';
  const end = endOf(r); if (end != null && +now >= end) return 'vaulted';
  if (r.notScheduled) return 'coming';
  const start = startOf(r);
  return s.enabled && (start == null || +now >= start) ? 'live' : 'coming';
}

// Can this variant drop right now? Its sprite must be live, and a variant on a rotation of its own (Winterfest's Frozen
// variants, Ch8S1_Sprites_Seasonal01) only once that rotation has started: with no date yet it isn't out.
export function variantLive(v, s, rotations, now = Date.now()) {
  if (v.enabled === false || spriteStatus(s, rotations, now) !== 'live') return false;
  if (!v.rotation || v.rotation === s.rotation) return true;
  const r = rotations[v.rotation]; if (!r || r.notScheduled) return false;
  const start = startOf(r), end = endOf(r);
  return start != null && +now >= start && !(end != null && +now >= end);
}

// Epic's calendar, live: which sprite rotations are switched on and their exact times, read by api.polaris.fm from the
// timeline the game itself reads (server live.ts). It replaces the dates typed into the data, so a drop counts as
// obtainable the moment Epic turns it on, ends when Epic ends it, and a new patch needs no app update for it.
let liveCache = null;
export async function liveFlags() {
  if (liveCache && Date.now() - liveCache.t < 5 * 60e3) return liveCache.v;
  try { const r = await fetch('https://api.polaris.fm/v1/live/sprites', { cache: 'no-store' }); const v = r.ok ? await r.json() : null; liveCache = { t: Date.now(), v }; return v; }
  catch { return liveCache?.v || null; }
}
// the sprite data with Epic's windows on its rotations. A rotation Epic hasn't scheduled isn't on (its typed end stays,
// so a finished one still reads as vaulted). If no flag name lines up with the data, the typed dates stay as they are.
export function applyLive(data, live) {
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
export async function withLive(data) { return applyLive(data, await liveFlags()); }

// The season's drops in order, from the in-game Sprite Release Calendar: each with its date (null when Epic hasn't set
// one), the update it ships with, the known sprites it brings back (their "coming soon" flag) and how many brand-new
// sprites and variants it adds (the calendar holds placeholders for those until their update names them).
// state: 'done' once its moment has passed, 'coming' when dated, 'tba' when not.
export function seasonDrops(data, now = Date.now()) {
  const num = (f) => +((/Drop(\d+)_CS$/.exec(f) || [])[1] || 0);
  const map = new Map();
  for (const [flag, d] of Object.entries(data?.drops || {})) map.set(flag, { flag, n: num(flag), label: d.label || `Drop ${num(flag)}`, date: d.date || null, update: d.update || (d.versions || []).at(-1) || null, newSprites: d.newSprites || 0, newVariants: d.newVariants || 0, known: [] });
  for (const sp of data?.sprites || []) {
    const f = sp.soon; if (!f || !num(f)) continue;
    if (!map.has(f)) map.set(f, { flag: f, n: num(f), label: `Drop ${num(f)}`, date: null, update: null, newSprites: 0, newVariants: 0, known: [] });
    const d = map.get(f); d.known.push(sp);
    if (!d.date) d.date = data.rotations?.[sp.rotation]?.from || null;
  }
  const list = [...map.values()].sort((a, b) => a.n - b.n);
  for (const d of list) d.state = !d.date ? 'tba' : reached(d.date, now) ? 'done' : 'coming';
  return list;
}

// is the sprite in this season's pool: released in it, or brought back by one of its drops
export const inSeason = (s, key) => s.season === key || (!!s.rotation && s.rotation.toLowerCase().startsWith(key.toLowerCase() + '_'));

// Hotfixes change sprite loot after the game files ship (Dec 10 rebalanced the chest sprite list and put Infinite
// variants in it). The sprite data is read from the files, so it can't know: lootNow() applies every hotfix change
// for the sprite data's build (or newer) from the updates data and works out each variant's odds as they are now.
const verOf = (b) => (String(b || '').match(/(\d+)\.(\d+)/) || []).slice(1).map(Number);
const newerOrSame = (a, b) => { const [x1 = 0, y1 = 0] = verOf(a), [x2 = 0, y2 = 0] = verOf(b); return x1 > x2 || (x1 === x2 && y1 >= y2); };
// the loot package a hotfix row belongs to, by the row's name, as build-sprites.cjs names the sources
const PACKAGE = [[/^LIST_Rotating_Chest_Sprites/i, 'chest_rotating'], [/^LIST_Chest_Sprites/i, 'chest'], [/^LIST_AncientSpriteChest/i, 'ancient_chest'], [/^LIST_SpriteChest/i, 'sprite_chest'], [/^LIST_Meteor/i, 'meteor']];
const packageOf = (row) => (PACKAGE.find(([re]) => re.test(String(row || ''))) || [])[1] || null;
export const hotfixKey = (sprite, v) => `${sprite.name} sprite (${v.kind === 'Standard' ? 'Base' : v.kind} variant)`.toLowerCase();
const round = (p) => (p >= 1 ? Math.round(p * 10) / 10 : +p.toPrecision(2));

// Map(variant id -> { now: { source: % }, was: { source: % }, date }) for the variants a hotfix changed, directly or by
// changing the size of their list. Variants no hotfix touched are not in it (their v.loot stands).
export function lootNow(data, updates) {
  const out = new Map();
  if (!data?.sprites) return out;
  const hot = [...(updates?.entries || [])].filter((e) => e.kind === 'hotfix' && newerOrSame(e.version, data.build)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  // per row: the first "before" (the files' value) and the last "after" (what's live). Only rows aimed at this season's
  // sprite table (SpriteLibrary_<season>): an older season's table has the same row names but isn't in the game's loot
  const season = String(data.seasons?.at(-1)?.key || '').toLowerCase();
  const ours = (l) => !l.from || !/^SpriteLibrary_/i.test(l.from) || !season || l.from.toLowerCase() === 'spritelibrary_' + season;
  const rows = new Map();
  for (const e of hot) for (const l of e.loot || []) {
    const pkg = packageOf(l.row); if (!pkg || !ours(l) || !/ sprite \(.+ variant\)$/i.test(String(l.item || ''))) continue;
    const r = rows.get(l.row) || { pkg, item: String(l.item).toLowerCase(), before: Number(l.before) || 0 };
    r.after = Number(l.after) || 0; r.date = String(e.date).slice(0, 10); rows.set(l.row, r);
  }
  if (!rows.size) return out;
  const variants = data.sprites.flatMap((s) => (s.variants || []).map((v) => ({ s, v, key: hotfixKey(s, v) })));
  for (const pkg of new Set([...rows.values()].map((r) => r.pkg))) {
    const rs = [...rows.values()].filter((r) => r.pkg === pkg);
    // the list's total weight in the files, from a row we also have a percentage for (the biggest is the most exact)
    let total = 0, bestPct = 0;
    for (const r of rs) {
      if (!(r.before > 0)) continue;
      const hit = variants.find((x) => x.key === r.item && x.v.loot?.[pkg]);
      if (hit && hit.v.loot[pkg] > bestPct) { bestPct = hit.v.loot[pkg]; total = r.before / (bestPct / 100); }
    }
    if (!total) continue; // can't size the list: leave its odds as the files say
    const newTotal = total + rs.reduce((n, r) => n + r.after - r.before, 0);
    const date = rs.map((r) => r.date).sort().at(-1);
    for (const { v, key } of variants) {
      const was = v.loot?.[pkg] || 0;
      const delta = rs.filter((r) => r.item === key).reduce((n, r) => n + r.after - r.before, 0);
      if (!was && !delta) continue;
      const now = Math.max(0, ((was / 100) * total + delta) / newTotal * 100);
      const o = out.get(v.id) || { now: { ...(v.loot || {}) }, was: { ...(v.loot || {}) }, date };
      if (now > 0) o.now[pkg] = round(now); else delete o.now[pkg];
      if (o.date < date) o.date = date;
      out.set(v.id, o);
    }
  }
  return out;
}
