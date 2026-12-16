// Fortnite's seasons and when each began, worked out from Epic's cosmetics data: a season's new items all appear in the
// files as it launches, so the date by which a tenth of the items it introduced had appeared is its first day (the
// earliest few are items added long before and introduced later, so the very first date can't be used).
// Checked against known launches: Fortnite OG 2023-11-03, Chapter 2 Remix 2024-11-02, Chapter 6 Season 1 2024-12-01.

// cosmetics: fortnite-api's list ({ introduction: { backendValue, chapter, season, text }, added })
export function seasonStarts(cosmetics, minItems = 40) {
  const by = new Map();
  for (const c of cosmetics || []) {
    const b = Number(c.introduction?.backendValue), d = String(c.added || '').slice(0, 10);
    if (!b || !d) continue;
    if (!by.has(b)) by.set(b, { n: b, chapter: c.introduction.chapter, season: c.introduction.season, dates: [] });
    by.get(b).dates.push(d);
  }
  const out = [];
  for (const s of [...by.values()].sort((a, b) => a.n - b.n)) {
    if (s.dates.length < minItems) continue;
    s.dates.sort();
    const start = s.dates[Math.floor(s.dates.length * 0.1)];
    const se = String(s.season || '');
    const short = /^og$/i.test(se) ? `C${s.chapter} OG` : /remix/i.test(se) ? `C${s.chapter} Remix` : `C${s.chapter} S${se}`;
    // a season can't start before the one before it
    if (out.length && start <= out[out.length - 1].start) continue;
    out.push({ n: s.n, short, start });
  }
  return out;
}

// what a day was, season-wise: the season it fell in, and whether it was right at a launch or right at the end of one
// (big live events happen on a season's last day or two)
export function dayInSeason(seasons, day) {
  const i = seasons.findLastIndex((s) => s.start <= day);
  const cur = seasons[i] || null, next = seasons[i + 1] || null;
  const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
  if (cur && days(cur.start, day) <= 2) return { season: cur, what: `${cur.short} launch` };
  if (next && days(day, next.start) <= 3) return { season: cur, what: `End of ${cur ? cur.short : 'the season'}` };
  return { season: cur, what: cur ? cur.short : '' };
}
