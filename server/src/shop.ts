// The Item Shop straight from Epic: the storefront catalog the game itself reads, fetched with Polaris's own Epic login
// (the same one as player counts and the sprite calendar), so the shop no longer depends on a third-party API being up.
// It changes at 00:00 UTC and when Epic adds a section during the day; it's read every 2 minutes and kept as Epic sent
// it (no parsing here: the Workers plan allows 10 ms of CPU, and the catalog is megabytes), and the app and the site
// turn it into the Shop page (src/renderer/lib/catalog.js).
//   GET /v1/shop/catalog -> Epic's catalog, as JSON; X-Polaris-Changed says when it last changed
import { token, type PcEnv } from './players.ts';

const CATALOG = 'https://fngw-mcp-gc-livefn.ol.epicgames.com/fortnite/api/storefront/v2/catalog';
// Cloudflare's free plan allows about 1,000 storage writes a day, shared with player counts and the sprite calendar:
// this writes only when the shop actually changed (a few times a day), never just to say it looked.
export async function refresh(env: PcEnv, now = Date.now()): Promise<'same' | 'updated'> {
  const { token: t } = await token(env);
  const r = await fetch(CATALOG, { headers: { Authorization: `bearer ${t}`, 'User-Agent': 'polaris-api', 'X-Epic-Locale': 'en' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('catalog ' + r.status);
  const text = await r.text();
  if (text.length < 1000 || !text.includes('storefronts')) throw new Error('catalog looks wrong (' + text.length + ' bytes)');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
  let meta: { hash?: string } = {}; try { meta = JSON.parse((await env.LIMITS.get('shop:meta')) || '{}'); } catch { /* first time */ }
  if (meta.hash === hash) return 'same';
  await env.LIMITS.put('shop:catalog', text, { expirationTtl: 7 * 86400 });
  await env.LIMITS.put('shop:meta', JSON.stringify({ hash, changed: now, bytes: text.length }), { expirationTtl: 7 * 86400 });
  return 'updated';
}
export async function catalog(env: PcEnv): Promise<{ text: string; changed: number; hash: string } | null> {
  const [text, m] = await Promise.all([env.LIMITS.get('shop:catalog'), env.LIMITS.get('shop:meta')]);
  if (!text) return null;
  let meta: { hash?: string; changed?: number } = {}; try { meta = JSON.parse(m || '{}'); } catch { /* none */ }
  return { text, changed: meta.changed || 0, hash: meta.hash || '' };
}
