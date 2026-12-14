// Sprite rules shared by the Sprites page and its tests. Two things to get right, both learnt the hard way:
//  1. A season's pool is not only the sprites released in it. Older sprites come back in "unvault drops"; their rotation
//     key starts with the season ("Ch8S1_Sprites_Rotating00"), while their own season stays the one they launched in.
//  2. A drop's calendar day is not when it goes live. Epic switches drops at 14:00 UTC on that day, and ends them at the
//     same time on the end day. The game build's "enabled" flag only says the drop is in this build, not that it started.

export const DROP_TIME = 'T14:00:00Z';

// has this calendar day's drop moment passed
export const reached = (day, now = Date.now()) => !!day && +now >= Date.parse(day + DROP_TIME);

// 'live', 'coming' or 'vaulted' for a sprite, from its drop
export function spriteStatus(s, rotations, now = Date.now()) {
  const r = s.rotation && rotations[s.rotation];
  if (!r) return 'vaulted';
  if (r.until && reached(r.until, now)) return 'vaulted';
  return s.enabled && (!r.from || reached(r.from, now)) ? 'live' : 'coming';
}

// is the sprite in this season's pool: released in it, or brought back by one of its drops
export const inSeason = (s, key) => s.season === key || (!!s.rotation && s.rotation.toLowerCase().startsWith(key.toLowerCase() + '_'));

// Hotfixes change sprite loot after the game files ship (Epic put the Infinite variants in Battle Royale chests on
// Dec 10). The sprite data is read from the files, so it can't know: this takes the newest hotfix change to each
// "<Sprite> Sprite (<Kind> variant)" from the updates data, for the build the sprite data is from (or newer).
const verOf = (b) => (String(b || '').match(/(\d+)\.(\d+)/) || []).slice(1).map(Number);
const newerOrSame = (a, b) => { const [x1 = 0, y1 = 0] = verOf(a), [x2 = 0, y2 = 0] = verOf(b); return x1 > x2 || (x1 === x2 && y1 >= y2); };
export function hotfixLoot(updates, spritesBuild) {
  const out = new Map();
  const entries = [...(updates?.entries || [])].filter((e) => e.kind === 'hotfix' && newerOrSame(e.version, spritesBuild)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  for (const e of entries) for (const l of e.loot || []) {
    const k = String(l.item || '').toLowerCase(); if (!/ sprite \(.+ variant\)$/.test(k) || out.has(k)) continue;
    out.set(k, { date: String(e.date).slice(0, 10), added: Number(l.after) > 0, before: Number(l.before) || 0, after: Number(l.after) || 0, source: String(l.source || 'Chest'), pool: l.pool || '', row: l.row || '' });
  }
  return out;
}
export const hotfixKey = (sprite, v) => `${sprite.name} sprite (${v.kind === 'Standard' ? 'Base' : v.kind} variant)`.toLowerCase();
