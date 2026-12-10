// Wishlist persisted through the main process store. Items: {id, name, image, type, rarity, addedAt}
const listeners = new Set();
let cache = null;

async function load() { if (!cache) cache = await window.fc.store.get('wishlist', []); return cache; }
async function save() { await window.fc.store.set('wishlist', cache); listeners.forEach(l => l()); }

export const wishlist = {
  all: load,
  has: async (id) => (await load()).some(w => w.id === id),
  ids: async () => (await load()).map(w => w.id),
  async toggle(item) {
    await load();
    const i = cache.findIndex(w => w.id === item.id);
    if (i >= 0) cache.splice(i, 1); else cache.push({ id: item.id, name: item.name, image: item.images?.icon || item.images?.smallIcon || '', type: item.type?.displayValue || '', rarity: item.series?.value || item.rarity?.displayValue || '', rc: item.series?.value || item.rarity?.value || '', addedAt: new Date().toISOString() });
    await save();
    return i < 0;
  },
  async remove(id) { await load(); cache = cache.filter(w => w.id !== id); await save(); },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
