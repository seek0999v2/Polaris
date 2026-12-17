// Renderer-side API wrapper over the main-process fetcher (with disk cache for big payloads).
const MIN = 60 * 1000, HOUR = 60 * MIN;

async function call(path, opts) {
  const r = await window.fc.api.get(path, opts);
  if (!r.ok) { const e = new Error(r.error); e.status = r.status; throw e; }
  return r.data;
}

export const api = {
  shop: () => call('/v2/shop?responseFlags=4', { ttl: 10 * MIN, stale: true }),
  cosmetics: () => call('/v2/cosmetics/br?responseFlags=6', { ttl: 6 * HOUR }),
  newCosmetics: () => call('/v2/cosmetics/new?responseFlags=4', { ttl: 30 * MIN }),
  aes: () => call('/v2/aes', { ttl: 10 * MIN }),
  map: () => call('/v1/map', { ttl: 24 * HOUR }),
  stats: (name, accountType = 'epic', timeWindow = 'lifetime') =>
    call(`/v2/stats/br/v2?name=${encodeURIComponent(name)}&accountType=${accountType}&timeWindow=${timeWindow}&image=all`, { auth: true }),
};

// The full list (~10 MB) is read once and shared by every page. Polaris stays open in the tray for days, so the copy
// in memory is let go after a few hours, and at once when new cosmetics land (app.js calls forgetCosmetics).
let cosmeticsPromise = null, cosmeticsAt = 0;
export function loadCosmetics({ fresh = false } = {}) {
  if (fresh || (cosmeticsPromise && Date.now() - cosmeticsAt > 3 * HOUR)) cosmeticsPromise = null;
  if (!cosmeticsPromise) {
    cosmeticsAt = Date.now();
    cosmeticsPromise = (fresh ? call('/v2/cosmetics/br?responseFlags=6', { ttl: 6 * HOUR, fresh: true }) : api.cosmetics()).then(r => r.data).catch(e => { cosmeticsPromise = null; throw e; });
  }
  return cosmeticsPromise;
}
export function forgetCosmetics() { cosmeticsPromise = null; }
