// Epic's live hotfix over the game's tables: the DataTable/CurveTable RowUpdate lines the game caches after every launch
// (%LOCALAPPDATA%/FortniteGame/Saved/PersistentDownloadDir/EMS), or, without that cache, the rows the last updates run saved
// (updates/state.json "hotfix"). Builders apply them to their mapmine dumps so what they show is what players get today.
const fs = require('fs'), path = require('path');
const LINE = /^\+(DataTable|CurveTable)=([^;]+);RowUpdate;([^;]+);([^;]+);(.*)$/;
const EMS = process.env.POLARIS_EMS || path.join(process.env.LOCALAPPDATA || '', 'FortniteGame', 'Saved', 'PersistentDownloadDir', 'EMS');

// { 'DataTable|/Plugin/Path/Table|Row|Column': 'value' } and where it came from
function readHotfix(stateFiles = []) {
  const cur = {};
  if (fs.existsSync(EMS)) {
    for (const f of fs.readdirSync(EMS)) {
      const p = path.join(EMS, f); let text; try { if (!fs.statSync(p).size) continue; text = fs.readFileSync(p, 'utf8'); } catch { continue; }
      for (const raw of text.split(/\r?\n/)) { const m = raw.trim().match(LINE); if (m) cur[`${m[1]}|${m[2]}|${m[3]}|${m[4]}`] = m[5].trim(); }
    }
    if (Object.keys(cur).length) return { rows: cur, from: 'EMS' };
  }
  for (const f of stateFiles) {
    try { const h = JSON.parse(fs.readFileSync(f, 'utf8')).hotfix; if (h && Object.keys(h).length) return { rows: h, from: f }; } catch {}
  }
  return { rows: {}, from: null };
}

// '/BrightCalm/Gameplay/Loot/X' and '/Game/Items/X' -> the dump's 'FortniteGame/Plugins/GameFeatures/BrightCalm/Content/Gameplay/Loot/X.uasset'
// and 'FortniteGame/Content/Items/X.uasset'; matched on the path's tail so either layout works
const tailOf = (t) => { const [, plugin, rest] = t.replace(/\.[^/]*$/, '').match(/^\/([^/]+)\/(.*)$/) || []; return plugin === 'Game' ? `/Content/${rest}.uasset` : `/${plugin}/Content/${rest}.uasset`; };

// a hotfix value in the shape the dump already has for that column
function valueFor(old, v) {
  const s = String(v).trim();
  if (typeof old === 'number' || (old == null && /^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(s))) { const n = parseFloat(s); return Number.isFinite(n) ? n : old; }
  if (typeof old === 'boolean') return /^true$/i.test(s);
  if (Array.isArray(old) && /TagName=/.test(s)) return [...s.matchAll(/TagName="?([^",)]+)"?/g)].map(m => ({ TagName: m[1] }));
  if (old && typeof old === 'object' && 'AssetPathName' in old) return { ...old, AssetPathName: s === 'None' ? '' : s };
  if (old && typeof old === 'object' && 'TagName' in old) return { TagName: s.replace(/^\(TagName="?|"?\)$/g, '') };
  return s === 'None' ? '' : s.replace(/^"|"$/g, '');
}

// apply to { dumpPath: [exports] } in place; returns how many cells changed
function applyHotfix(dump, rows) {
  const find = (t) => { const tail = tailOf(t); return Object.keys(dump).find(p => p.endsWith(tail)) || null; };
  const cache = new Map(); let n = 0;
  for (const [key, v] of Object.entries(rows)) {
    const [kind, t, row, col] = key.split('|');
    if (!cache.has(t)) cache.set(t, find(t));
    const p = cache.get(t); if (!p) continue;
    const dt = (dump[p] || []).find(e => e && e.Rows); if (!dt) continue;
    if (kind === 'CurveTable') {
      const r = dt.Rows[row]; if (!r || !Array.isArray(r.Keys)) continue;
      const time = parseFloat(col), val = parseFloat(v); if (!Number.isFinite(time) || !Number.isFinite(val)) continue;
      const k = r.Keys.find(k => Math.abs(k.Time - time) < 1e-6);
      if (k) k.Value = val; else { r.Keys.push({ ...(r.Keys[0] || {}), Time: time, Value: val }); r.Keys.sort((a, b) => a.Time - b.Time); }
      n++;
    } else {
      // a row the table doesn't have: the game skips it too (a RowUpdate never adds a row)
      const r = dt.Rows[row]; if (!r) continue; r[col] = valueFor(r[col], v); n++;
    }
  }
  return n;
}

module.exports = { readHotfix, applyHotfix, EMS };
