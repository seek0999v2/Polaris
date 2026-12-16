// Fortnite's player count as Epic publishes it: the official Fortnite Data API's totals for the whole game, players in
// a match ("in match") and players in the game at all, lobby included ("online"), each the peak of a 10-minute window.
// Public, no login. Epic keeps the last 7 days; Polaris keeps every window from the first read on. Each read asks for
// everything since the last window it has (Epic still has it for 7 days), so a missed read never leaves a hole, and a
// window is only stored once Epic has filled it in.
type KV = { get(k: string): Promise<string | null>; put(k: string, v: string, o?: { expirationTtl?: number }): Promise<void> };
export type OfEnv = { LIMITS: KV };

const ECO = 'https://api.fortnite.com/ecosystem/v1/metrics/';
const UA = 'polaris-api';
const MIN = 60_000, DAY = 86_400_000;
export type Pt = [number, number, number | null]; // minute (Unix minutes), in match, online
export type Day = { d: string; peak: number; peakOnline: number; avg: number; avgOnline: number; n: number };
export type State = { t: number; match: number; online: number | null; last: number; record: { match: [number, string]; online: [number, string] }; since: string; checked: number; fails: number };

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, '.000Z');
const dayOf = (minute: number) => new Date(minute * MIN).toISOString().slice(0, 10);
const good = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

// one request, tried three times
async function get(path: string): Promise<any> {
  let err = '';
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(ECO + path, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
      if (r.ok) return await r.json();
      err = `${r.status} ${(await r.text()).slice(0, 160)}`;
      if (r.status === 400) break; // a request Epic won't answer won't improve by asking again
    } catch (e) { err = e instanceof Error ? e.message : String(e); }
    await new Promise((res) => setTimeout(res, 800 + i * 1500));
  }
  throw new Error('epic data api: ' + err);
}

// Epic's two lists (in match, online) -> points, only windows Epic has filled in
export function points(j: any): Pt[] {
  const on = new Map<number, number>();
  for (const x of j?.inClientPeakCCU || []) if (good(x.value)) on.set(Math.round(Date.parse(x.timestamp) / MIN), x.value);
  const out: Pt[] = [];
  for (const x of j?.inMatchPeakCCU || []) if (good(x.value)) { const m = Math.round(Date.parse(x.timestamp) / MIN); out.push([m, x.value, on.get(m) ?? null]); }
  return out.sort((a, b) => a[0] - b[0]);
}
// a day's figures from its windows; Epic's own daily peak wins when it has one (it is the same figure, finer grained)
export function summarize(d: string, pts: Pt[], official?: [number, number | null]): Day {
  const m = pts.map((p) => p[1]), o = pts.map((p) => p[2]).filter(good);
  return {
    d, n: pts.length,
    peak: Math.max(official?.[0] || 0, ...m, 0), peakOnline: Math.max(official?.[1] || 0, ...o, 0),
    avg: m.length ? Math.round(m.reduce((a, b) => a + b, 0) / m.length) : 0,
    avgOnline: o.length ? Math.round(o.reduce((a, b) => a + b, 0) / o.length) : 0,
  };
}

// Read what's new from Epic and store it. Returns whether anything new arrived.
export async function sync(env: OfEnv, now = Date.now()): Promise<{ added: number; state: State | null }> {
  const st: State | null = JSON.parse((await env.LIMITS.get('po:state')) || 'null');
  const floor = Math.floor(now / DAY) * DAY - 7 * DAY; // Epic answers back to the start of the day 7 days ago
  const from = st?.last ? Math.max(floor, (st.last - 30) * MIN) : floor;
  let j: any;
  try { j = await get(`minute?from=${iso(from)}&to=${iso(now - 2 * MIN)}`); } // Epic refuses an end in the future, so stay clear of clock drift
  catch (e) {
    if (st) await env.LIMITS.put('po:state', JSON.stringify({ ...st, checked: now, fails: (st.fails || 0) + 1 }));
    throw e;
  }
  const fresh = points(j);
  if (!fresh.length) return { added: 0, state: st };
  // merge into each day's list (a window Epic revised replaces the old figure)
  const byDay = new Map<string, Pt[]>();
  for (const p of fresh) { const d = dayOf(p[0]); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d)!.push(p); }
  let added = 0;
  const merged = new Map<string, Pt[]>();
  for (const [d, list] of byDay) {
    const key = 'po:d:' + d, have: Pt[] = JSON.parse((await env.LIMITS.get(key)) || '[]');
    const m = new Map(have.map((p) => [p[0], p] as [number, Pt]));
    let changed = 0;
    for (const p of list) { const o = m.get(p[0]); if (!o || o[1] !== p[1] || o[2] !== p[2]) { m.set(p[0], p); changed++; } }
    if (!changed) continue;
    const all = [...m.values()].sort((a, b) => a[0] - b[0]);
    await env.LIMITS.put(key, JSON.stringify(all));
    merged.set(d, all); added += changed;
  }
  // nothing new since the last read: nothing to write
  if (!added && st) return { added: 0, state: st };
  const days: Day[] = JSON.parse((await env.LIMITS.get('po:days')) || '[]');
  // Epic's daily peaks for the days it still has
  let offDay = new Map<string, [number, number | null]>();
  try {
    const dj = await get(`day?from=${iso(floor)}&to=${iso(now - 2 * MIN)}`);
    const on = new Map<string, number>(); for (const x of dj?.inClientPeakCCU || []) if (good(x.value)) on.set(x.timestamp.slice(0, 10), x.value);
    for (const x of dj?.inMatchPeakCCU || []) if (good(x.value)) offDay.set(x.timestamp.slice(0, 10), [x.value, on.get(x.timestamp.slice(0, 10)) ?? null]);
  } catch { offDay = new Map(); }
  for (const [d, all] of merged) {
    const sum = summarize(d, all, offDay.get(d));
    const i = days.findIndex((x) => x.d === d); if (i >= 0) days[i] = sum; else days.push(sum);
  }
  days.sort((a, b) => a.d.localeCompare(b.d));
  const newest = fresh[fresh.length - 1];
  const rec = st?.record || { match: [0, ''], online: [0, ''] } as State['record'];
  for (const x of days) { if (x.peak > rec.match[0]) rec.match = [x.peak, x.d]; if (x.peakOnline > rec.online[0]) rec.online = [x.peakOnline, x.d]; }
  const state: State = { t: newest[0] * MIN, match: newest[1], online: newest[2], last: Math.max(st?.last || 0, newest[0]), record: rec, since: days[0]?.d || dayOf(newest[0]), checked: now, fails: 0 };
  await env.LIMITS.put('po:days', JSON.stringify(days));
  await env.LIMITS.put('po:state', JSON.stringify(state));
  return { added, state };
}

// ---- what the page shows, worked out once per new window and stored, so a visitor gets it in one read
export type Views = { state: State; peak24: { match: number; online: number }; ranges: Record<string, (number | null)[][]>; table: any; weekdays: { day: number; avg: number | null }[]; heat: (number | null)[]; hours: [number, number][]; days: Day[]; history?: { from: string; to: string; source: string } | null };

// for long ranges, one point per bucket: its busiest window
function bucket(pts: Pt[], minutes: number): Pt[] {
  const m = new Map<number, Pt>();
  for (const p of pts) { const k = Math.floor(p[0] / minutes); const o = m.get(k); if (!o || p[1] > o[1]) m.set(k, p); }
  return [...m.values()];
}
export function build(state: State, days: Day[], recent: Pt[], now = Date.now(), monthAvg: Record<string, number> = {}): Views {
  const nowMin = Math.round(now / MIN);
  const since = (mins: number) => recent.filter((p) => p[0] >= nowMin - mins);
  const last24 = since(1440);
  const daily = days.map((x) => [Math.round(Date.parse(x.d + 'T12:00:00Z') / MIN), x.peak, x.peakOnline || null, x.avg || null]); // a day without an average (imported history) draws none, not zero
  const byDay = Array.from({ length: 7 }, () => [0, 0]), grid = Array.from({ length: 7 * 24 }, () => [0, 0]);
  // each hour's average over the last 4 weeks, so the app can work out a usual day in the viewer's own time zone
  // (leaving out the viewer's today); weekdays and heat are the same in UTC, for Polaris 0.3.x
  const hourly = new Map<number, [number, number]>();
  for (const p of since(28 * 1440)) { const k = Math.floor(p[0] / 60) * 60, o = hourly.get(k) || [0, 0]; o[0] += p[1]; o[1]++; hourly.set(k, o); }
  for (const p of since(28 * 1440)) { const dt = new Date(p[0] * MIN), wd = dt.getUTCDay(), h = dt.getUTCHours(); byDay[wd][0] += p[1]; byDay[wd][1]++; grid[wd * 24 + h][0] += p[1]; grid[wd * 24 + h][1]++; }
  return {
    state,
    peak24: { match: Math.max(0, ...last24.map((p) => p[1])), online: Math.max(0, ...last24.map((p) => p[2] || 0)) },
    ranges: { '1h': since(60), '24h': last24, '7d': bucket(since(7 * 1440), 30), '30d': bucket(since(30 * 1440), 120), '1y': daily.slice(-366), all: daily },
    table: tables(days, monthAvg),
    weekdays: byDay.map(([s, n], i) => ({ day: i, avg: n ? Math.round(s / n) : null })),
    heat: grid.map(([s, n]) => (n ? Math.round(s / n) : null)),
    hours: [...hourly].sort((a, b) => a[0] - b[0]).map(([k, [s, n]]) => [k, Math.round(s / n)]),
    days: days.slice(-60).reverse(),
  };
}
// The days before Epic's own figures begin come from an imported history (po:hist: fortnite.gg's record, imported once
// with polaris-admin/tools/players). From the first day Epic has, Epic's figures are used; the history only fills in before.
export function withHistory(days: Day[], hist: Day[]): Day[] {
  const first = days[0]?.d;
  return [...hist.filter((h) => h.peak > 0 && (!first || h.d < first)).sort((a, b) => a.d.localeCompare(b.d)), ...days];
}
export function recordOf(days: Day[]): State['record'] {
  const r: State['record'] = { match: [0, ''], online: [0, ''] };
  for (const x of days) { if (x.peak > r.match[0]) r.match = [x.peak, x.d]; if (x.peakOnline > r.online[0]) r.online = [x.peakOnline, x.d]; }
  return r;
}
export async function rebuild(env: OfEnv, state: State, now = Date.now()): Promise<Views> {
  const own: Day[] = JSON.parse((await env.LIMITS.get('po:days')) || '[]');
  const hist: Day[] = JSON.parse((await env.LIMITS.get('po:hist')) || '[]');
  const histMonths: Record<string, number> = JSON.parse((await env.LIMITS.get('po:histm')) || '{}');
  const days = withHistory(own, hist), before = days.filter((x) => !own.length || x.d < own[0].d);
  const recent: Pt[] = [];
  for (let i = 30; i >= 0; i--) recent.push(...(JSON.parse((await env.LIMITS.get('po:d:' + new Date(now - i * DAY).toISOString().slice(0, 10))) || '[]') as Pt[]));
  const v = build({ ...state, record: recordOf(days), since: days[0]?.d || state.since }, days, recent, now, histMonths);
  v.history = before.length ? { from: before[0].d, to: before[before.length - 1].d, source: 'fortnite.gg' } : null;
  await env.LIMITS.put('po:views', JSON.stringify(v));
  return v;
}

// day, week and month rows like a stock table: peak in match, its change from the row before, average and its change
type Row = { from: string; peak: number; avg: number; peakOnline: number; days: number; gain?: number; pct?: number; avgGain?: number; avgPct?: number };
// monthAvg: averages for months whose days carry none (the imported history has daily peaks and monthly averages)
export function tables(days: Day[], monthAvg: Record<string, number> = {}) {
  const group = (key: (d: string) => string, fill: Record<string, number> = {}) => {
    const m = new Map<string, Row & { sum: number; n: number }>();
    for (const x of days) { const k = key(x.d); const r = m.get(k) || { from: k, peak: 0, avg: 0, peakOnline: 0, days: 0, sum: 0, n: 0 }; r.peak = Math.max(r.peak, x.peak); r.peakOnline = Math.max(r.peakOnline, x.peakOnline); r.sum += x.avg * x.n; r.n += x.n; r.days++; m.set(k, r); }
    const rows: Row[] = [...m.values()].map(({ sum, n, ...r }) => ({ ...r, avg: n ? Math.round(sum / n) : fill[r.from] || 0 }));
    rows.forEach((r, i) => { const p = rows[i - 1]; if (p) { r.gain = r.peak - p.peak; r.pct = p.peak ? +((r.gain / p.peak) * 100).toFixed(1) : 0; if (r.avg && p.avg) { r.avgGain = r.avg - p.avg; r.avgPct = +((r.avgGain / p.avg) * 100).toFixed(1); } } });
    return rows.reverse();
  };
  const monday = (d: string) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  return { day: group((d) => d).slice(0, 120), week: group(monday).slice(0, 60), month: group((d) => d.slice(0, 7) + '-01', monthAvg).slice(0, 48) };
}
