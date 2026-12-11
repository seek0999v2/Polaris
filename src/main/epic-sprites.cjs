// Sprite ownership from an Epic profile. The athena profile carries one token per sprite mastery chain:
//   Token:athena_s<season>_spritemastery_token_<chain>[_<variant>|_<step>]
// The tokens mark MASTERED variants. This season's tokens name the variant (ghostsprite_gummy, burdeesprite_base,
// drspritemdsprite_infinite); older seasons' tokens carry a numeric step, which the sprites dataset's mastery table
// (read from the mastery quests' rewards) turns into the exact variant. Chains are matched to the
// dataset by file name, codename, display name or icon, and anything that does not match is reported, never guessed.
const TOKEN_RE = /^Token:athena_s(\d+)_spritemastery_token_([a-z0-9]+?)(?:_(base|gummy|gold|holofoil|galaxy|gem|quack|cube|infinite|special|reaper|candy|a|b|c|d|e|f|\d+))?$/i;
const VARIANT_ALIAS = { base: ['Base', 'A'], gummy: ['Candy'], candy: ['Candy'], gold: ['Gold'], holofoil: ['Holofoil'], galaxy: ['Galaxy'], gem: ['Gem'], quack: ['Quack'], cube: ['Cube'], infinite: ['I'], special: ['Special'], reaper: ['Reaper'], a: ['A'], b: ['Galaxy'], c: ['Gold'], d: ['Gem'], e: ['Holofoil'], f: ['Cube'] };
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// chains whose name shares nothing with the sprite's files or names (cloakondamage: its quest rewards VTID_Backbling_WarmPrize_GhostDamage)
const CHAIN_ALIAS = { drspritemd: 'Triage', cloakondamage: 'GhostDamage' };

// every name a chain might use for a sprite -> the sprite
function index(dataset) {
  const map = new Map();
  const put = (k, s) => { k = norm(k); if (k && !map.has(k)) map.set(k, s); };
  for (const s of dataset.sprites || []) {
    put(s.codename, s); put(s.codename + 'sprite', s); put(s.id, s); put(s.id + 'sprite', s); put(s.name, s); put(s.name + 'sprite', s);
    const ic = /T_Icon_BR_Creature_Sprite_(.+?)(_L)?$/i.exec(s.icon || ''); if (ic) { put(ic[1], s); put(ic[1] + 'sprite', s); }
    for (const v of s.variants || []) { const m = /^(.+?)_Variant_/.exec(v.id); if (m) { put(m[1], s); put(m[1] + 'sprite', s); } put(v.name, s); }
    if (s.perk) { put(s.perk.name, s); put(String(s.perk.key || '').replace(/^PAID_SpriteBoons_/, ''), s); }
  }
  return map;
}
function pickVariant(sprite, suffix) {
  const vs = sprite.variants || []; if (!vs.length) return null;
  const want = suffix && !/^\d+$/.test(suffix) ? (VARIANT_ALIAS[suffix.toLowerCase()] || [suffix]) : ['Base', 'A'];
  for (const w of want) { const v = vs.find(x => x.id.toLowerCase().endsWith('_variant_' + w.toLowerCase())); if (v) return v; }
  if (!suffix || /^\d+$/.test(suffix) || /^base$/i.test(suffix)) return vs[0];
  return null;
}

// tokens: [{ templateId, quantity, attributes }] -> { owned: { variantId: {src, token, season, at} }, unknown: [...], counts }
function mapSprites(tokens, dataset, now = new Date().toISOString()) {
  const byName = index(dataset || { sprites: [] });
  const owned = {}, unknown = new Map(), chains = new Map();
  for (const t of tokens || []) {
    const m = TOKEN_RE.exec(t.templateId || ''); if (!m) continue;
    const [, season, chain, suffix] = m;
    if (chain === 'generic') continue;
    const bare = norm(chain).replace(/sprite$/, '');
    const sprite = byName.get(norm(chain)) || byName.get(bare) || byName.get(bare + 'sprite') || (CHAIN_ALIAS[bare] && byName.get(norm(CHAIN_ALIAS[bare])));
    const key = `${chain}:${suffix || ''}`;
    if (!sprite) { const u = unknown.get(chain) || { chain, season: +season, tokens: 0, suffixes: new Set() }; u.tokens++; if (suffix) u.suffixes.add(suffix); unknown.set(chain, u); continue; }
    const step = suffix && /^\d+$/.test(suffix) ? suffix : '';
    const fromTable = dataset?.mastery?.[chain.toLowerCase()]?.[step];
    const v = (fromTable && (sprite.variants || []).find(x => x.id === fromTable)) || pickVariant(sprite, suffix);
    if (!v) { const u = unknown.get(key) || { chain, season: +season, tokens: 0, suffixes: new Set([suffix]), sprite: sprite.name }; u.tokens++; unknown.set(key, u); continue; }
    const c = chains.get(sprite.id) || { steps: 0 }; if (suffix && /^\d+$/.test(suffix)) c.steps = Math.max(c.steps, +suffix); chains.set(sprite.id, c);
    if (!owned[v.id]) owned[v.id] = { src: 'epic', token: t.templateId, season: +season, at: now };
  }
  const sprites = new Set(Object.keys(owned).map(id => id.replace(/_Variant_.*$/, '')));
  return {
    owned, unknown: [...unknown.values()].map(u => ({ ...u, suffixes: [...u.suffixes] })),
    counts: { owned: Object.keys(owned).length, sprites: sprites.size, unknown: unknown.size },
  };
}

module.exports = { mapSprites, TOKEN_RE, index, pickVariant };
