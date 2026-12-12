// Read-only game data the assistant answers from: the same data Polaris shows. Live shop and cosmetics come from
// fortnite-api.com; the map, sprites, Infinite and patch data are the JSON the Polaris website publishes.
// Every function returns plain text, short enough to hand to the model.
import { spriteStatus } from '../../src/renderer/lib/sprites.js';

const FN_API = 'https://fortnite-api.com';
const cache = new Map<string, { at: number; value: unknown }>();

async function getJson(url: string, ttlSec: number): Promise<any> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttlSec * 1000) return hit.value;
  const r = await fetch(url, { headers: { 'User-Agent': 'polaris-api' }, cf: { cacheTtl: ttlSec, cacheEverything: true } } as RequestInit);
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  const value = await r.json();
  cache.set(url, { at: Date.now(), value });
  return value;
}

const clip = (s: string, n = 9000) => (s.length > n ? s.slice(0, n) + '\n…(more left out)' : s);
const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const matches = (hay: unknown, q: string) => !q || norm(hay).includes(norm(q));
const day = (d: unknown) => (d ? String(d).slice(0, 10) : '?');

// ---------- item shop ----------
export async function itemShop(search = ''): Promise<string> {
  const j = await getJson(`${FN_API}/v2/shop?responseFlags=4`, 600);
  const entries: any[] = j?.data?.entries || [];
  const rows = entries.map((e) => {
    const items = (e.brItems || []).concat(e.tracks || [], e.instruments || [], e.cars || [], e.legoKits || []);
    const name = e.bundle?.name || items.map((i: any) => i.name || i.title).filter(Boolean).join(' + ') || 'Unnamed offer';
    const type = e.bundle ? 'Bundle' : items[0]?.type?.displayValue || (e.tracks?.length ? 'Jam track' : 'Item');
    const price = e.finalPrice === e.regularPrice ? `${e.finalPrice} V-Bucks` : `${e.finalPrice} V-Bucks (was ${e.regularPrice})`;
    return { section: e.layout?.name || 'Other', line: `${name} · ${type} · ${price}`, hay: `${name} ${type} ${e.layout?.name || ''}` };
  }).filter((r) => matches(r.hay, search));
  const bySection = new Map<string, string[]>();
  for (const r of rows) bySection.set(r.section, [...(bySection.get(r.section) || []), r.line]);
  const head = `Item shop for ${day(j?.data?.date)} (resets 00:00 UTC). ${entries.length} offers${search ? `, ${rows.length} matching "${search}"` : ''}.`;
  const body = [...bySection].map(([s, lines]) => `## ${s}\n${lines.slice(0, search ? 40 : 12).join('\n')}${lines.length > (search ? 40 : 12) ? `\n(+${lines.length - (search ? 40 : 12)} more in ${s})` : ''}`).join('\n');
  return clip(`${head}\n${body || 'Nothing matches.'}`);
}

// ---------- cosmetics ----------
export async function searchCosmetics(name: string): Promise<string> {
  const q = encodeURIComponent(name.slice(0, 60));
  let list: any[] = [];
  try { const j = await getJson(`${FN_API}/v2/cosmetics/br/search/all?name=${q}&matchMethod=contains&responseFlags=4`, 3600); list = j?.data || []; }
  catch (e) { if (!/404/.test(String(e))) throw e; }
  if (!list.length) return `No cosmetic found named like "${name}".`;
  return clip(list.slice(0, 8).map((c) => {
    const hist: string[] = c.shopHistory || [];
    const intro = c.introduction?.text || '';
    const parts = [
      `${c.name} · ${c.type?.displayValue || '?'} · ${c.rarity?.displayValue || '?'}${c.set?.value ? ` · set ${c.set.value}` : ''}`,
      c.description ? `"${c.description}"` : '',
      intro, c.added ? `added to the game files ${day(c.added)}` : '',
      hist.length ? `in the item shop ${hist.length} time${hist.length === 1 ? '' : 's'}, first ${day(hist[0])}, last ${day(hist[hist.length - 1])}` : 'never in the item shop (battle pass, quest or other reward, or not released)',
    ];
    return parts.filter(Boolean).join('\n  ');
  }).join('\n'));
}

// ---------- sprites ----------
export async function sprites(base: string, status = 'any', name = ''): Promise<string> {
  const d = await getJson(`${base}/sprites/sprites.json`, 3600);
  const rot = d.rotations || {};
  const now = Date.now();
  const rows = (d.sprites || []).filter((s: any) => !s.secret || s.enabled).map((s: any) => {
    const st = spriteStatus(s, rot, now);
    const r = rot[s.rotation] || {};
    const when = st === 'coming' ? `arrives ${r.from} at 14:00 UTC` : st === 'live' && r.until ? `until ${r.until}` : st === 'vaulted' ? 'vaulted' : 'all season';
    return { s, st, line: `${s.name} · ${s.rarity} · ${st === 'live' ? 'obtainable now' : st} (${when}) · ${s.acquisition || '?'}${s.perk?.name ? ` · perk ${s.perk.name}: ${s.perk.desc}` : ''}${s.hint ? ` · hint: ${s.hint}` : ''}` };
  }).filter((r: any) => (status === 'any' || r.st === status) && matches(`${r.s.name} ${r.s.rarity} ${r.s.perk?.name || ''}`, name));
  const live = (d.sprites || []).filter((s: any) => spriteStatus(s, rot, now) === 'live').length;
  return clip(`Sprites (game data ${d.build || '?'}). ${live} obtainable right now. Drops go live at 14:00 UTC on their day.\n${rows.map((r: any) => r.line).join('\n') || 'None match.'}`);
}

// ---------- map ----------
export async function map(base: string, what = '', place = ''): Promise<string> {
  const m = await getJson(`${base}/map/markers.json`, 3600);
  const pois: any[] = (m.pois || []).filter((p: any) => p.name);
  const cats: any[] = (m.groups || []).flatMap((g: any) => g.cats || []);
  const nearest = (x: number, y: number) => {
    let best: any = null, bd = Infinity;
    for (const p of pois) { const dd = Math.hypot(p.x - x, p.y - y); if (dd < bd) { bd = dd; best = p; } }
    return { name: best?.name || 'open ground', m: Math.round(bd / 100) };
  };
  if (place) {
    const p = pois.find((q) => matches(q.name, place));
    if (!p) return `No named place like "${place}". Named places: ${pois.map((q) => q.name).join(', ')}.`;
    const near = cats.map((c) => ({ c, n: (c.points || []).filter((pt: number[]) => Math.hypot(pt[0] - p.x, pt[1] - p.y) < 15000).length })).filter((r) => r.n).sort((a, b) => b.n - a.n);
    return clip(`Within about 150 m of ${p.name} (${p.kind}):\n${near.map((r) => `${r.c.name}: ${r.n}`).join('\n') || 'nothing on Polaris’s layers'}`);
  }
  const hits = cats.filter((c) => matches(`${c.name} ${c.key}`, what));
  if (!hits.length) return `No map layer like "${what}". Layers: ${cats.map((c) => c.name).join(', ')}.`;
  return clip(hits.slice(0, 4).map((c) => {
    const by = new Map<string, number>();
    for (const pt of c.points || []) { const n = nearest(pt[0], pt[1]); const k = n.m < 250 ? n.name : `open ground (nearest: ${n.name})`; by.set(k, (by.get(k) || 0) + 1); }
    const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => `${k}: ${n}`).join('; ');
    return `${c.name}: ${c.count ?? (c.points || []).length} on the island${c.spawn === 'chance' ? ' (possible spawns, not every match)' : ''}. By place: ${top}`;
  }).join('\n') + '\nThe Polaris map page shows the exact spots.');
}

// ---------- Infinite ----------
export async function infinite(base: string): Promise<string> {
  const d = await getJson(`${base}/infinite/infinite.json`, 3600);
  const levels = (d.levels || []).map((l: any) => `Level ${l.level}: shield up to ${l.maxShield} (+${l.overshield} overshield), towers ${l.towersText}, temples ${l.templesText}, weapons unlocked: ${l.weaponsText || 'none'}${(l.sprites || []).length ? `, sprites: ${l.sprites.map((s: any) => s.name).join(', ')}` : ''}`);
  const weapons = (d.weapons || []).map((w: any) => `${w.name} (${w.class}): ${w.short || w.desc || ''}`);
  return clip(`${d.season?.name || 'Fortnite Infinite'} (game data ${d.build || '?'}).\nLevels:\n${levels.join('\n')}\nInfinite weapons:\n${weapons.join('\n')}\nMechanics: ${JSON.stringify(d.mechanics || {}).slice(0, 2500)}`);
}

// ---------- patch notes ----------
export async function patches(base: string, version = '', limit = 3): Promise<string> {
  const d = await getJson(`${base}/updates/updates.json`, 1800);
  const list = (d.entries || []).filter((e: any) => !version || String(e.version).startsWith(version)).slice(0, Math.min(6, Math.max(1, limit)));
  if (!list.length) return `No patch or hotfix found${version ? ` for ${version}` : ''}.`;
  return clip(list.map((e: any) => {
    const w = (e.weapons || []).slice(0, 12).map((x: any) => {
      const st = (x.stats || []).slice(0, 4).map((s: any) => {
        const r = Object.entries(s.byRarity || {})[0] as [string, any] | undefined;
        return r ? `${s.label} ${r[1].before}→${r[1].after}` : s.label;
      }).join(', ');
      return `  ${x.name}: ${st}`;
    }).join('\n');
    const counts = Object.entries(e.counts || {}).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ');
    return `${e.kind === 'hotfix' ? 'Hotfix' : 'Update'} ${e.version} on ${day(e.date)} · changes: ${counts}${w ? `\n${w}` : ''}`;
  }).join('\n\n'));
}
