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
