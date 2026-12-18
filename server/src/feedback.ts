// Anonymous feedback and ideas (POST /v1/feedback), from the app and the website.
//
// What's kept: the text, its kind (idea, bug, other), the page it was sent from, the Polaris version, app or website, and
// the day. Nothing else: no account, no address, no time of day. The same text sent again the same day is kept once.
//
// Limits, so it can't be flooded and the free plan's budget holds: Cloudflare's rate limiter per network (index.ts,
// RL_FEEDBACK), a few a day per network (counted under the network's hash for that day, which changes every day and is
// thrown away the next), and a ceiling for the whole day. Reading it needs the admin key (index.ts, /v1/admin/feedback).

export type Kind = 'idea' | 'bug' | 'other';
export type Row = { id?: number; day: string; kind: Kind; text: string; page: string | null; version: string | null; src: 'app' | 'web' };
export type Reply = { status: number; body: Record<string, unknown> };

export const LIMITS = { min: 3, max: 2000, links: 3, perNetDay: 8, perDay: 400 };
const KINDS = new Set(['idea', 'bug', 'other']);
const PAGES = new Set(['shop', 'cosmetics', 'passes', 'map', 'sprites', 'infinite', 'updates', 'matches', 'players', 'winterfest', 'wishlist', 'stats', 'settings', 'account', 'patchnotes']);

// what the store does; d1Store below, a Map in the tests
export interface Store {
  netCount(net: string, day: string): Promise<number>;
  dayCount(day: string): Promise<number>;
  has(key: string): Promise<boolean>;
  add(row: Row, key: string, net: string): Promise<void>;
  list(limit: number): Promise<Row[]>;
  remove(id: number): Promise<boolean>;
}

// the text as it's kept: control characters and text-direction overrides out (they can make a message display as
// something other than what it says), line breaks tidied, trimmed
export function cleanText(s: unknown): string {
  return String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\u200e\u200f]/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parse(body: Record<string, unknown>): { ok: true; row: Omit<Row, 'day'> } | { ok: false; error: string } {
  const kind = String(body.kind || 'other');
  if (!KINDS.has(kind)) return { ok: false, error: 'bad_kind' };
  const text = cleanText(body.text);
  if (text.length < LIMITS.min) return { ok: false, error: 'too_short' };
  if (text.length > LIMITS.max) return { ok: false, error: 'too_long' };
  if ((text.match(/https?:\/\/|www\./gi) || []).length > LIMITS.links) return { ok: false, error: 'too_many_links' };
  const page = PAGES.has(String(body.page)) ? String(body.page) : null;
  const version = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(String(body.version || '')) ? String(body.version) : null;
  const src = body.src === 'web' ? 'web' : 'app';
  return { ok: true, row: { kind: kind as Kind, text, page, version, src } };
}

// net: the sender's network, hashed with a salt that changes every day; key: the text's hash for the day
export async function submit(store: Store, body: Record<string, unknown>, net: string, day: string, keyOf: (text: string) => Promise<string>): Promise<Reply> {
  // a form field people never see: something that fills it in is a bot. It's told it worked and nothing is kept.
  if (typeof body.website === 'string' && body.website.trim()) return { status: 200, body: { ok: true } };
  const p = parse(body);
  if (!p.ok) return { status: 400, body: { error: p.error } };
  if (await store.netCount(net, day) >= LIMITS.perNetDay) return { status: 429, body: { error: 'daily_limit' } };
  if (await store.dayCount(day) >= LIMITS.perDay) return { status: 503, body: { error: 'busy' } };
  const key = await keyOf(p.row.text.toLowerCase().replace(/\s+/g, ' '));
  if (await store.has(key)) return { status: 200, body: { ok: true } }; // sent before today: kept once
  await store.add({ ...p.row, day }, key, net);
  return { status: 200, body: { ok: true } };
}

// D1: the feedback table, and a table of today's counts per network (yesterday's rows are deleted as today's arrive)
export function d1Store(db: D1Database): Store {
  let ready: Promise<unknown> | null = null;
  const init = () => (ready ||= db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, page TEXT, version TEXT, src TEXT NOT NULL, key TEXT NOT NULL UNIQUE)'),
    db.prepare('CREATE TABLE IF NOT EXISTS feedback_net (net TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (net, day))'),
  ]));
  return {
    async netCount(net, day) { await init(); return (await db.prepare('SELECT n FROM feedback_net WHERE net = ? AND day = ?').bind(net, day).first<number>('n')) ?? 0; },
    async dayCount(day) { await init(); return (await db.prepare('SELECT COUNT(*) AS c FROM feedback WHERE day = ?').bind(day).first<number>('c')) ?? 0; },
    async has(key) { await init(); return !!(await db.prepare('SELECT 1 AS x FROM feedback WHERE key = ?').bind(key).first('x')); },
    async add(r, key, net) {
      await init();
      await db.batch([
        db.prepare('INSERT OR IGNORE INTO feedback (day, kind, text, page, version, src, key) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(r.day, r.kind, r.text, r.page, r.version, r.src, key),
        db.prepare('INSERT INTO feedback_net (net, day, n) VALUES (?, ?, 1) ON CONFLICT (net, day) DO UPDATE SET n = n + 1').bind(net, r.day),
        db.prepare('DELETE FROM feedback_net WHERE day < ?').bind(r.day),
      ]);
    },
    async list(limit) { await init(); return ((await db.prepare('SELECT id, day, kind, text, page, version, src FROM feedback ORDER BY id DESC LIMIT ?').bind(limit).all<Row>()).results) || []; },
    async remove(id) { await init(); return ((await db.prepare('DELETE FROM feedback WHERE id = ?').bind(id).run()).meta?.changes || 0) > 0; },
  };
}

// the same in memory, for the tests
export function memoryStore(): Store & { rows: (Row & { key: string })[]; nets: Map<string, number> } {
  const rows: (Row & { key: string })[] = [], nets = new Map<string, number>(); let id = 0;
  return {
    rows, nets,
    async netCount(net, day) { return nets.get(net + '|' + day) || 0; },
    async dayCount(day) { return rows.filter((r) => r.day === day).length; },
    async has(key) { return rows.some((r) => r.key === key); },
    async add(r, key, net) { rows.push({ ...r, id: ++id, key }); nets.set(net + '|' + r.day, (nets.get(net + '|' + r.day) || 0) + 1); },
    async list(limit) { return rows.slice(-limit).reverse().map(({ key, ...r }) => r); },
    async remove(n) { const i = rows.findIndex((r) => r.id === n); if (i < 0) return false; rows.splice(i, 1); return true; },
  };
}
