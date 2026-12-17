// Share links: polaris.fm/l/<id> shows someone's locker or sprite collection on fortnite.polaris.fm, with a proper preview card wherever the
// link is pasted. A link exists only because its owner made it, holds only what they chose to share (the items, their
// favourites, a few numbers for the preview, and their Epic name only if they ticked it), and is gone when they delete
// it or after a year. No account id, no IP: the owner is a salted hash, kept only to cap how many links a day one
// account makes. Making one needs the same Epic check Ask uses (an established account), so links can't be sprayed.
//
//   POST /v1/share          { install, pass, kind: 'locker' | 'sprites', data, image }   -> { id, url, del }
//   GET  /v1/share/<id>     the shared data (public)
//   GET  /v1/share/<id>.jpg the preview card
//   POST /v1/share/delete   { id, del }                                    -> { ok }
type KV = { get(k: string, t?: any): Promise<any>; put(k: string, v: any, o?: { expirationTtl?: number; metadata?: unknown }): Promise<void>; delete(k: string): Promise<void> };

export const TTL = 365 * 86400;
const DAILY = 30; // links an account can make a day
const ID = /^[A-Za-z0-9]{8}$/;
const ITEM = /^[A-Za-z0-9_\-.:]{2,96}$/;

export type LockerShare = {
  v: 1; kind: 'locker'; created: string;
  name: string | null;                  // the Epic name, only if the owner chose to show it
  ids: string[];                        // every cosmetic in the locker
  favs: string[];                       // the ones starred in Fortnite
  summary: { total: number; outfits: number; rarest: { id: string; name: string; days: number } | null; oldest: string | null };
};

const randomId = (n: number) => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', b = crypto.getRandomValues(new Uint8Array(n)); return [...b].map((x) => a[x % a.length]).join(''); };
async function sha(s: string) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
// a display name as Epic allows it, and a cosmetic name: letters, numbers and ordinary punctuation, nothing that reads as markup
const ids = (a: unknown, max: number): string[] => (Array.isArray(a) ? [...new Set(a.filter((x) => typeof x === 'string' && ITEM.test(x)))].slice(0, max) as string[] : []);
const int = (n: unknown, max: number) => (Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max ? (n as number) : 0);
const cleanText = (s: unknown, max: number) => typeof s === 'string' ? s.normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';

// the data as it came in -> a clean LockerShare, or an error code
export function readLocker(d: any): LockerShare | string {
  if (!d || typeof d !== 'object') return 'no_data';
  if (!Array.isArray(d.ids) || d.ids.length < 1 || d.ids.length > 25000) return 'bad_items';
  const ids = [...new Set(d.ids.filter((x: unknown) => typeof x === 'string' && ITEM.test(x)).map((x: string) => x.toLowerCase()))] as string[];
  if (!ids.length) return 'bad_items';
  const have = new Set(ids);
  const favs = (Array.isArray(d.favs) ? d.favs : []).filter((x: unknown) => typeof x === 'string' && have.has(x.toLowerCase())).map((x: string) => x.toLowerCase()).slice(0, 2000);
  const s = d.summary || {};
  const rarest = s.rarest && typeof s.rarest.id === 'string' && have.has(s.rarest.id.toLowerCase()) && cleanText(s.rarest.name, 48)
    ? { id: s.rarest.id.toLowerCase(), name: cleanText(s.rarest.name, 48), days: int(s.rarest.days, 6000) } : null;
  const name = cleanText(d.name, 24) || null;
  return {
    v: 1, kind: 'locker', created: new Date().toISOString(), name, ids, favs,
    summary: { total: ids.length, outfits: Math.min(int(s.outfits, 25000), ids.length), rarest, oldest: typeof s.oldest === 'string' && have.has(s.oldest.toLowerCase()) ? s.oldest.toLowerCase() : null },
  };
}

export type SpritesShare = {
  v: 1; kind: 'sprites'; created: string;
  name: string | null;
  owned: string[];                      // variant ids, as the game files name them
  mastered: string[];                   // the owned ones that are mastered
  want: string[];                       // the wishlist
  summary: { owned: number; mastered: number; total: number; complete: number; sprites: number };
};
export function readSprites(d: any): SpritesShare | string {
  if (!d || typeof d !== 'object') return 'no_data';
  const owned = ids(d.owned, 5000);
  if (!owned.length) return 'bad_items';
  const have = new Set(owned), s = d.summary || {};
  const mastered = ids(d.mastered, 5000).filter((x) => have.has(x));
  const total = Math.max(int(s.total, 5000), owned.length), sprites = int(s.sprites, 2000);
  return {
    v: 1, kind: 'sprites', created: new Date().toISOString(), name: cleanText(d.name, 24) || null, owned, mastered, want: ids(d.want, 5000),
    summary: { owned: owned.length, mastered: mastered.length, total, complete: Math.min(int(s.complete, 2000), sprites || 2000), sprites },
  };
}
export const readShare = (kind: unknown, d: unknown): LockerShare | SpritesShare | string => (kind === 'locker' ? readLocker(d) : kind === 'sprites' ? readSprites(d) : 'bad_kind');

// the preview card: a 1200x630 JPEG (small enough for WhatsApp's previews), checked from its frame header; base64 in,
// bytes out
export function readCard(image: unknown): Uint8Array | string {
  if (typeof image !== 'string' || image.length > 2_000_000) return 'bad_image';
  let b: Uint8Array;
  try { b = Uint8Array.from(atob(image.replace(/^data:image\/jpeg;base64,/, '')), (c) => c.charCodeAt(0)); } catch { return 'bad_image'; }
  if (b.length < 200 || b[0] !== 0xff || b[1] !== 0xd8) return 'bad_image';
  // walk the markers to the frame header (SOF0-SOF15, not DHT/JPG/DAC), which holds the size
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return 'bad_image';
    const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const h = (b[i + 5] << 8) | b[i + 6], w = (b[i + 7] << 8) | b[i + 8];
      return w === 1200 && h === 630 ? b : 'bad_image';
    }
    if (m === 0xda || len < 2) return 'bad_image';
    i += 2 + len;
  }
  return 'bad_image';
}

export async function create(kv: KV, owner: string, kind: unknown, data: unknown, image: unknown, now = Date.now()): Promise<{ id: string; del: string | null; reused?: boolean } | { error: string }> {
  const share = readShare(kind, data); if (typeof share === 'string') return { error: share };
  const card = readCard(image); if (typeof card === 'string') return { error: card };
  // the same thing shared again (same items, same name shown) gets the link it already has, not a new one: links don't pile
  // up, and the one already pasted around stays the one people see. Only the account that made it gets its delete key.
  const { created: _c, ...content } = share as any;
  const ckey = 'shc:' + await sha(JSON.stringify(content));
  const prev = await kv.get(ckey);
  if (prev) {
    try { const p = JSON.parse(prev); if (ID.test(p.id) && await kv.get('sh:' + p.id)) return { id: p.id, del: p.owner === await sha(owner) ? p.del : null, reused: true }; } catch { /* make a new one */ }
  }
  const day = new Date(now).toISOString().slice(0, 10), ck = `shn:${owner}:${day}`;
  const n = Number(await kv.get(ck)) || 0;
  if (n >= DAILY) return { error: 'too_many' };
  let id = randomId(8);
  for (let i = 0; i < 3 && (await kv.get('sh:' + id)); i++) id = randomId(8);
  const del = randomId(24);
  await kv.put('sh:' + id, JSON.stringify({ ...share, del: await sha(del) }), { expirationTtl: TTL });
  await kv.put('shi:' + id, card, { expirationTtl: TTL });
  await kv.put(ck, String(n + 1), { expirationTtl: 2 * 86400 });
  await kv.put(ckey, JSON.stringify({ id, del, owner: await sha(owner) }), { expirationTtl: TTL });
  return { id, del };
}
export async function read(kv: KV, id: string): Promise<LockerShare | SpritesShare | null> {
  if (!ID.test(id)) return null;
  const raw = await kv.get('sh:' + id); if (!raw) return null;
  const { del: _del, ...share } = JSON.parse(raw); return share;
}
export async function card(kv: KV, id: string): Promise<ArrayBuffer | null> { return ID.test(id) ? kv.get('shi:' + id, 'arrayBuffer') : null; }
export async function remove(kv: KV, id: unknown, del: unknown): Promise<boolean> {
  if (typeof id !== 'string' || !ID.test(id) || typeof del !== 'string' || del.length !== 24) return false;
  const raw = await kv.get('sh:' + id); if (!raw) return true; // already gone
  if (JSON.parse(raw).del !== await sha(del)) return false;
  const { del: _d, created: _c, ...content } = JSON.parse(raw);
  await kv.delete('sh:' + id); await kv.delete('shi:' + id); await kv.delete('shc:' + await sha(JSON.stringify(content)));
  return true;
}
