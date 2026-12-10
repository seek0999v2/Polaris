// Marker grouping for the map canvas.
//
// Every layer that is switched on goes into one pool, and the pool is grouped by distance (not per layer), so a busy
// spot shows one marker with a count instead of a pile of overlapping icons. Groups are anchored to the image, so
// panning never regroups; only crossing a zoom tier does, and the map tweens each group from where its points sat at
// the previous tier.

// Tier radii in image pixels (1 image px = 1.42 m). Tier 0 only merges markers that sit on top of each other.
export const RADII = [...Array(19)].map((_, i) => 4 * Math.pow(1.3, i));

// The finest tier whose radius is at least `target` screen pixels at this scale: markers closer than that would overlap.
export function tierFor(scale, target = 46) {
  for (let i = 0; i < RADII.length; i++) if (RADII[i] * scale >= target) return i;
  return RADII.length - 1;
}

// Group points ({x, y} in image px) by radius R. Greedy seeding in a fixed order (west to east), then nearby groups
// are merged so no two group centres end up closer than 0.7 R. Returns [{ x, y, n, pts: [indices] }].
export function clusterRadius(pts, R) {
  if (!pts.length) return [];
  const order = pts.map((p, i) => i).sort((a, b) => pts[a].x - pts[b].x || pts[a].y - pts[b].y);
  const cell = R, grid = new Map(), keyOf = (x, y) => Math.floor(x / cell) * 100003 + Math.floor(y / cell);
  for (const i of order) { const k = keyOf(pts[i].x, pts[i].y); let b = grid.get(k); if (!b) grid.set(k, b = []); b.push(i); }
  const taken = new Uint8Array(pts.length), out = [];
  for (const i of order) {
    if (taken[i]) continue;
    const p = pts[i], members = [], gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const b = grid.get((gx + dx) * 100003 + (gy + dy)); if (!b) continue;
      for (const j of b) if (!taken[j] && Math.hypot(pts[j].x - p.x, pts[j].y - p.y) <= R) { taken[j] = 1; members.push(j); }
    }
    let sx = 0, sy = 0; for (const j of members) { sx += pts[j].x; sy += pts[j].y; }
    out.push({ x: sx / members.length, y: sy / members.length, n: members.length, pts: members });
  }
  // merge groups whose centres would still overlap on screen
  const lim = R * 0.7; out.sort((a, b) => a.x - b.x);
  const merged = [];
  for (const c of out) {
    let hit = null;
    for (let j = merged.length - 1; j >= 0 && c.x - merged[j].x < lim; j--) if (Math.hypot(c.x - merged[j].x, c.y - merged[j].y) < lim) { hit = merged[j]; break; }
    if (!hit) { merged.push(c); continue; }
    const n = hit.n + c.n; hit.x = (hit.x * hit.n + c.x * c.n) / n; hit.y = (hit.y * hit.n + c.y * c.n) / n; hit.n = n; hit.pts.push(...c.pts);
  }
  return merged;
}

// Lazily computed tiers for one pool of points. `owner[tier][pointIndex]` is the group index holding that point.
export function makeTiers(pts) {
  const tiers = [], owner = [];
  const tier = (t) => {
    if (!tiers[t]) { tiers[t] = clusterRadius(pts, RADII[t]); const o = new Int32Array(pts.length); tiers[t].forEach((c, ci) => { for (const i of c.pts) o[i] = ci; }); owner[t] = o; }
    return tiers[t];
  };
  // where a group of tier `to` starts its tween from: the centre of the tier-`from` group that held its first point
  const originOf = (from, c) => { tier(from); const o = tiers[from][owner[from][c.pts[0]]]; return { x: o.x, y: o.y }; };
  return { tier, originOf, pts };
}
