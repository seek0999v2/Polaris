// What the connected Epic account owns, as fortnite-api ids in lower case. Empty when no account is connected.
let cache = null, at = 0;
export async function lockerIds() {
  if (cache && Date.now() - at < 60 * 1000) return cache;
  try { const l = await window.fc.epic.locker(); cache = new Set((l?.ids || []).map(x => String(x).toLowerCase())); } catch { cache = new Set(); }
  at = Date.now(); return cache;
}
export function resetLocker() { cache = null; }
export const ownsId = (set, id) => !!id && set.has(String(id).toLowerCase());
window.fc.epic?.onState?.(() => { cache = null; });
