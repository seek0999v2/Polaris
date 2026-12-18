#!/usr/bin/env node
// Updates dataset (data/updates/updates.json): every patch and hotfix, down to the numbers.
//
// Sources, all on this PC:
//  - Epic's hotfix payloads the game caches after every launch (%LOCALAPPDATA%/FortniteGame/Saved/PersistentDownloadDir/EMS):
//    `+DataTable=/Game/.../AthenaRangedWeapons;RowUpdate;<row>;<column>;<value>` lines that override the game files live.
//    Diffed against the previous run (data/updates/state.json) and, for rows never seen before, against the base tables
//    in the game files (dumped with mapmine json), so each change reads "before -> after".
//  - The installed build (++Fortnite+Release-44.00-CL-61384392 from the on-demand toc): the same tables diffed against
//    the previous build's dump (what the patch itself changed), the island actor export (mapmine extract) diffed
//    against the previous export, and fortnite-api's new cosmetics.
//
//   node tools/mapmine/build-updates.cjs [--aes tools/mapmine/aes.new.json] [--actors tools/mapmine/actors4.jsonl]
//        [--prev-actors tools/mapmine/actors3.jsonl] [--game "D:/Epic Games/Fortnite"] [--ems <dir>] [--no-fetch]
//
// Run it after every game update and after the game has been launched once (so the hotfix cache is current).
// Idempotent: a run that finds no new build and no hotfix changes writes nothing new.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const GAME = opt('--game', process.env.POLARIS_GAME || 'D:/Epic Games/Fortnite');
const PAKS = path.join(GAME, 'FortniteGame', 'Content', 'Paks');
const AES = path.resolve(opt('--aes', process.env.POLARIS_AES || path.join(__dirname, 'aes.new.json')));
const USMAP = process.env.POLARIS_USMAP || path.join(__dirname, 'fortnite.usmap');
const EMS = opt('--ems', path.join(process.env.LOCALAPPDATA || '', 'FortniteGame', 'Saved', 'PersistentDownloadDir', 'EMS'));
const MM = process.env.POLARIS_MM || [path.join(__dirname, 'bin', 'Release', 'net10.0', 'mapmine.exe'), path.join(__dirname, 'publish', 'mapmine.exe')].find(fs.existsSync);
const OUT_DIR = process.env.POLARIS_OUT ? path.join(process.env.POLARIS_OUT, 'updates') : path.join(ROOT, 'data', 'updates');
const DUMP_DIR = process.env.POLARIS_WORK ? path.join(process.env.POLARIS_WORK, 'dump') : path.join(__dirname, 'dump');
const OUT = path.join(OUT_DIR, 'updates.json'), STATE = path.join(OUT_DIR, 'state.json');
const DUMP = path.join(DUMP_DIR, 'updates-tables.json'), DUMP_PREV = path.join(DUMP_DIR, 'updates-tables.prev.json');
const NAMES = fs.existsSync(path.join(__dirname, 'weapon-names.json')) ? JSON.parse(fs.readFileSync(path.join(__dirname, 'weapon-names.json'), 'utf8')) : { items: {}, rows: {} };
const SPRITES_FILE = [process.env.POLARIS_OUT && path.join(process.env.POLARIS_OUT, 'sprites', 'sprites.json'), path.join(process.env.POLARIS_BUNDLED || path.join(ROOT, 'data'), 'sprites', 'sprites.json')].find(f => f && fs.existsSync(f));
const SPRITES = SPRITES_FILE ? JSON.parse(fs.readFileSync(SPRITES_FILE, 'utf8')) : null;
// only this season's sprite plugin registers its loot tables (SpriteLibrary_Ch8S1's LootPackageData); an older season's
// SpriteLibrary_LootPackages has the same row names but no chest rolls it, so hotfix rows on it change nothing in-game
const SEASON_KEY = String(SPRITES?.seasons?.at(-1)?.key || '').toLowerCase();
const pastSpriteLoot = (t) => { const p = (t.match(/^\/([^/]+)\//) || [])[1] || ''; return /^SpriteLibrary_/i.test(p) && /LootPackages|LootTier/.test(t) && !!SEASON_KEY && p.toLowerCase() !== 'spritelibrary_' + SEASON_KEY; };
const POIS_FILE = process.env.POLARIS_POIS || path.join(__dirname, 'pois.json');
const POIS = fs.existsSync(POIS_FILE) ? JSON.parse(fs.readFileSync(POIS_FILE, 'utf8')).pois : [];

// ---------- the installed build ----------
function installedBuild() {
  const toc = path.join(PAKS, 'pakchunk0ondemand-WindowsClient.uondemandtoc');
  const utoc = path.join(PAKS, 'pakchunk0-WindowsClient.utoc');
  let build = '';
  try { const fd = fs.openSync(toc, 'r'); const b = Buffer.alloc(8192); fs.readSync(fd, b, 0, 8192, 0); fs.closeSync(fd); build = (b.toString('latin1').match(/\+\+Fortnite\+Release-[\d.]+-CL-\d+/) || [''])[0]; } catch { /* no toc */ }
  const date = fs.existsSync(utoc) ? fs.statSync(utoc).mtime.toISOString() : new Date().toISOString();
  const m = build.match(/Release-([\d.]+)-CL-(\d+)/);
  return { build, version: m ? m[1] : '', cl: m ? m[2] : '', date };
}

// ---------- hotfix payloads ----------
const LINE = /^\+(DataTable|CurveTable)=([^;]+);RowUpdate;([^;]+);([^;]+);(.*)$/;
function readHotfix() {
  const cur = {}; let latest = 0;
  if (!fs.existsSync(EMS)) { console.error(`no hotfix cache at ${EMS} (launch the game once)`); return { cur, date: null }; }
  for (const f of fs.readdirSync(EMS)) {
    const p = path.join(EMS, f); const st = fs.statSync(p); if (!st.size) continue;
    const text = fs.readFileSync(p, 'utf8');
    let hit = false;
    for (const raw of text.split(/\r?\n/)) {
      const m = raw.trim().match(LINE); if (!m) continue;
      hit = true;
      cur[`${m[1]}|${m[2]}|${m[3]}|${m[4]}`] = m[5].trim();
    }
    if (hit) latest = Math.max(latest, st.mtimeMs);
  }
  return { cur, date: latest ? new Date(latest).toISOString() : null };
}

// Which tables matter to Battle Royale players (the rest is quests, UI text, Lego, Festival...)
const RELEVANT = /RangedWeapons|WeaponData|WeaponGameplay|AthenaGameData|OverrideGameData|LootPackages|LootTierData|SafeZoneData|DT_VariantWeights|DT_RelicsBackendData|DT_SpriteReleaseCalendar|DT_ExtractionPoints|DT_ExtractionMulltiplier|GameData$|GameplayValues|_BeamDamageTable|CurveData$|ZBGadget_GameData/;
const EXCLUDE = /^\/(Juno|Pilgrim|PH_|Figment|Blastberry|BlastBerry|Sparks|Hera_)/i; // Lego, Festival, placeholders, other modes
const relevant = (t) => RELEVANT.test(t) && !EXCLUDE.test(t) && !/Essences|Journal/.test(t);
const tableName = (t) => t.split('/').pop();
const pluginOf = (t) => (t.match(/^\/([^/]+)\//) || [])[1];
const CORE = /^(Game|BRPlaylists|BrightCalm|TurtlePecan\w*|Sprite\w*|ZeroBuildLoot|ExtractionCore|Athena)$/;
const scopeOf = (t) => { const p = pluginOf(t); return !p || CORE.test(p) ? null : p.replace(/(Loot|Gameplay|DataTables|Shared)$/, '').replace(/([a-z])([A-Z])/g, '$1 $2'); };

// ---------- base tables from the game files (cached per build; the previous build's cache is kept for the patch diff) ----------
function baseTables(cl, tables) {
  let cache = fs.existsSync(DUMP) ? JSON.parse(fs.readFileSync(DUMP, 'utf8')) : null;
  if (cache && cache.cl !== cl) { fs.renameSync(DUMP, DUMP_PREV); cache = null; }
  const missing = tables.filter(t => !cache || !(t in (cache.paths || {})));
  if (!cache) cache = { cl, paths: {}, dump: {} };
  if (missing.length && MM) {
    const names = [...new Set(missing.map(tableName))];
    const found = run('find', `/(${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\.uasset$`, { FIND_MAX: '5000' }).split('\n').map(s => s.trim()).filter(s => s.startsWith('FortniteGame'));
    for (const t of missing) {
      const n = tableName(t), plugin = pluginOf(t);
      const cands = found.filter(p => p.endsWith(`/${n}.uasset`));
      // only the table in the plugin the hotfix names: last season's SpriteLibrary_Ch7S4 table shares its name with this
      // season's, and comparing one against the other made up changes
      cache.paths[t] = (plugin === 'Game' ? cands.find(p => p.startsWith('FortniteGame/Content/')) : cands.find(p => p.includes(`/${plugin}/`))) || null;
    }
    const paths = [...new Set(missing.map(t => cache.paths[t]).filter(Boolean))];
    if (paths.length) Object.assign(cache.dump, parseDump(run('json', ...paths)));
    fs.mkdirSync(path.dirname(DUMP), { recursive: true });
    fs.writeFileSync(DUMP, JSON.stringify(cache));
  }
  return tableApi(cache);
}
function parseDump(out) {
  const dump = {}; let cur = null, buf = [];
  const flush = () => { if (!cur) return; const txt = buf.join('\n').trim(); try { dump[cur] = txt.includes(' FAIL ') ? null : JSON.parse(txt); } catch { dump[cur] = null; } cur = null; buf = []; };
  for (const line of out.split('\n')) { if (line.startsWith('## ')) { flush(); cur = line.slice(3).trim(); } else buf.push(line); }
  flush();
  return dump;
}
function tableApi(cache) {
  const byName = {}; for (const [p, exps] of Object.entries(cache.dump || {})) byName[path.basename(p, '.uasset')] = exps;
  const rowsOf = (t) => { const exps = cache.dump?.[cache.paths?.[t]] || byName[tableName(t)]; const dt = (exps || []).find(e => e.Rows); return dt ? dt.Rows : null; };
  const kindOf = (t) => { const exps = cache.dump?.[cache.paths?.[t]] || byName[tableName(t)]; return (exps || []).find(e => e.Rows)?.Type || 'DataTable'; };
  return {
    cl: cache.cl, names: Object.keys(byName), rows: rowsOf, kind: kindOf,
    value(kind, t, row, col) {
      const rows = rowsOf(t); if (!rows || !(row in rows)) return undefined;
      const r = rows[row];
      if (kind === 'CurveTable') { const k = (r.Keys || []).find(k => Math.abs(k.Time - parseFloat(col)) < 1e-6); return k ? k.Value : undefined; }
      return r[col];
    },
  };
}
// the previous build's tables: last run's cache, or (first time) the older dumps the Infinite builder made
function prevTables() {
  if (fs.existsSync(DUMP_PREV)) return tableApi(JSON.parse(fs.readFileSync(DUMP_PREV, 'utf8')));
  const dump = {};
  for (const f of ['athena-rw.json', 'stats.json']) { const p = path.join(DUMP_DIR, f); if (fs.existsSync(p)) Object.assign(dump, parseDump(fs.readFileSync(p, 'utf8'))); }
  return Object.keys(dump).length ? tableApi({ cl: 'seed', paths: {}, dump }) : null;
}
function run(mode, ...rest) {
  const opts = typeof rest[rest.length - 1] === 'object' ? rest.pop() : {};
  return execFileSync(MM, [mode, PAKS, USMAP, AES, ...rest], { env: { ...process.env, UE_GAME: 'GAME_UE6_0', ...opts }, maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8');
}

// ---------- value helpers ----------
const num = (v) => { if (typeof v === 'number') return v; if (typeof v === 'boolean' || v == null) return null; const s = String(v).trim(); return /^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(s) ? parseFloat(s) : null; };
const bool = (v) => typeof v === 'boolean' ? v : /^(true|false)$/i.test(String(v)) ? /^true$/i.test(String(v)) : null;
// `(A=1,B=True,C=(X=1,Y=2))` ini structs -> object; everything else stays a string
function parseStruct(s) {
  if (typeof s !== 'string' || !/^\(.*\)$/.test(s.trim())) return null;
  const out = {}; let depth = 0, key = '', val = '', inKey = true;
  for (const ch of s.trim().slice(1, -1) + ',') {
    if (ch === '(') depth++; if (ch === ')') depth--;
    if (depth === 0 && ch === ',') { if (key) out[key.trim()] = parseStruct(val.trim()) ?? val.trim(); key = ''; val = ''; inKey = true; continue; }
    if (depth === 0 && ch === '=' && inKey) { inKey = false; continue; }
    if (inKey) key += ch; else val += ch;
  }
  return out;
}
const normStr = (v) => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v).trim();
const same = (a, b) => { const x = num(a), y = num(b); if (x != null && y != null) return Math.abs(x - y) < 1e-6; const p = bool(a), q = bool(b); if (p != null && q != null) return p === q; return normStr(a).toLowerCase() === normStr(b).toLowerCase(); };
const show = (v) => {
  const n = num(v); if (n != null) return Math.round(n * 1000) / 1000;
  const b = bool(v); if (b != null) return b;
  if (v == null) return null;
  const st = typeof v === 'object' ? v : parseStruct(v);
  if (st && 'X' in st && 'Y' in st && Object.keys(st).length === 2) return num(st.X) === num(st.Y) ? show(st.X) : `${show(st.X)}–${show(st.Y)}`;
  if (st && (st.AssetPathName || typeof v === 'string' && v.includes('/'))) { const p = String(st.AssetPathName || v); return pretty(p.split('/').pop().split('.')[0]); }
  return typeof v === 'object' ? JSON.stringify(v).slice(0, 120) : String(v).slice(0, 120);
};
const pretty = (s) => String(s).replace(/^Default\./, '').replace(/^WID_|_Athena|_Ore_T\d+/g, '').replace(/[._]/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
const flagLabel = (k) => pretty(k.replace(/^b/, '')).replace(/^Disable /, 'No ');

// weapon stat columns: label + which direction is a buff (+1 higher is better, -1 lower is better, 0 neutral) + unit + scale
const STATS = {
  DmgPB: ['Damage', 1], DmgMid: ['Damage · mid range', 1], DmgLong: ['Damage · long range', 1], DmgMaxRange: ['Damage · max range', 1],
  EnvDmgPB: ['Structure damage', 1], EnvDmgMid: ['Structure damage · mid', 1], EnvDmgLong: ['Structure damage · long', 1], EnvDmgMaxRange: ['Structure damage · max range', 1],
  DamageZone_Critical: ['Headshot multiplier', 1, 'x'], DamageZone_Vulnerability: ['Weak-point multiplier', 1, 'x'], DamageZone_Normal: ['Body multiplier', 1, 'x'],
  ClipSize: ['Magazine size', 1], ReloadTime: ['Reload time', -1, 's'], FiringRate: ['Fire rate', 1, '/s'], BurstFiringRate: ['Burst fire rate', 1, '/s'], CartridgePerFire: ['Rounds per shot', 1], BulletsPerCartridge: ['Pellets', 1], AmmoCostPerFire: ['Ammo per shot', -1],
  RngPB: ['Point-blank range', 1, ' m', 0.01], RngMid: ['Mid range', 1, ' m', 0.01], RngLong: ['Long range', 1, ' m', 0.01], RngMax: ['Max range', 1, ' m', 0.01],
  Spread: ['Spread', -1], SpreadDownsights: ['Spread · aiming', -1], StandingStillSpreadMultiplier: ['Spread · standing still', -1, 'x'], AthenaCrouchingSpreadMultiplier: ['Spread · crouching', -1, 'x'], AthenaSlidingSpreadMultiplier: ['Spread · sliding', -1, 'x'], AthenaJumpingFallingSpreadMultiplier: ['Spread · in air', -1, 'x'],
  MaxChargeTime: ['Max charge time', -1, 's'], MinChargeTime: ['Min charge time', -1, 's'], AutofireMinChargingTime: ['Charge to fire', -1, 's'], AutofireReleaseTime: ['Auto-release time', -1, 's'], ChargeDownTime: ['Charge-down time', -1, 's'],
  ProjectileSpeed: ['Projectile speed', 1], MaxHandleDamageTime: ['Max damage window', 1, 's'],
  OverheatingMaxValue: ['Overheat cap', 1], OverheatHeatPerShot: ['Heat per shot', -1], OverheatCooldownTime: ['Overheat cooldown', -1, 's'],
};
const RARITY = { C: 'Common', UC: 'Uncommon', R: 'Rare', VR: 'Epic', SR: 'Legendary', UR: 'Mythic', X: 'Infinite', IX: 'Infinite', EX: 'Infinite' };
const RORDER = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Exotic', 'Infinite'];
// hotfix rows sometimes spell a row differently from the item definition (ChronoPan vs Chrono_Pan): match ignoring underscores
const LOOSE = Object.fromEntries(Object.entries(NAMES.rows).map(([k, v]) => [k.replace(/_/g, '').toLowerCase(), v]));
const knownRow = (row) => NAMES.rows[row] || LOOSE[row.replace(/_/g, '').toLowerCase()] || null;
function weaponRow(row) {
  const m = row.match(/_(C|UC|R|VR|SR|UR|X|IX|EX)(?:_|$)/);
  const family = m ? row.slice(0, m.index) : row;
  const known = knownRow(row);
  return { family: family.replace(/_Athena$/, ''), rarity: known?.rarity || (m ? RARITY[m[1]] : null), name: known?.name || null, id: known?.id || null };
}
const familyName = (family, rows) => { for (const r of rows) { const k = knownRow(r); if (k?.name) return k.name; } return pretty(family); };

// ---------- diffs ----------
// expand struct values into one change per differing field, otherwise one change
function pushChange(list, kind, table, row, col, before, after, meta) {
  const sa = parseStruct(after) || (after && typeof after === 'object' ? after : null);
  const sb = parseStruct(before) || (before && typeof before === 'object' ? before : null);
  if (sa && !('X' in sa && 'Y' in sa) && !sa.AssetPathName) {
    for (const [k, v] of Object.entries(sa)) { const b = sb ? sb[k] : undefined; if (b !== undefined && same(b, v)) continue; list.push({ kind, table, row, col: `${col}.${k}`, before: show(b), after: show(v), ...meta }); }
    return;
  }
  list.push({ kind, table, row, col, before: show(before), after: show(after), ...meta });
}
function hotfixChanges(cur, prevSnap, base) {
  const changes = [];
  for (const key of new Set([...Object.keys(cur), ...Object.keys(prevSnap || {})])) {
    const [kind, table, row, col] = key.split('|');
    if (!relevant(table)) continue;
    const baseVal = base.value(kind, table, row, col);
    const before = prevSnap && key in prevSnap ? prevSnap[key] : baseVal;
    const after = key in cur ? cur[key] : baseVal; // gone from the hotfix = back to the game-file value
    if (before === undefined && after === undefined) continue;
    if (!(key in cur) && baseVal === undefined) continue; // gone, and the files don't have that row: nothing to show
    if (before !== undefined && same(before, after)) continue;
    pushChange(changes, kind, table, row, col, before, after, { fresh: !(prevSnap && key in prevSnap), reverted: !(key in cur) });
  }
  return changes;
}
// what the patch itself changed: the same tables, previous build vs this build
function buildChanges(prev, cur, tables) {
  const changes = [], added = [], removed = [];
  for (const t of tables) {
    const a = prev.rows(t), b = cur.rows(t); if (!a || !b) continue;
    const kind = cur.kind(t) === 'CurveTable' ? 'CurveTable' : 'DataTable';
    const weapon = /RangedWeapons|WeaponData/.test(t);
    for (const row of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(row in a)) { if (weapon && weaponRow(row).name) added.push({ table: tableName(t), row, name: weaponRow(row).name, rarity: weaponRow(row).rarity }); continue; }
      if (!(row in b)) { if (weapon && weaponRow(row).name) removed.push({ table: tableName(t), row, name: weaponRow(row).name, rarity: weaponRow(row).rarity }); continue; }
      if (kind === 'CurveTable') {
        const ka = Object.fromEntries((a[row].Keys || []).map(k => [k.Time, k.Value])), kb = Object.fromEntries((b[row].Keys || []).map(k => [k.Time, k.Value]));
        for (const tm of new Set([...Object.keys(ka), ...Object.keys(kb)])) if (!same(ka[tm], kb[tm])) pushChange(changes, kind, t, row, String(tm), ka[tm], kb[tm], { fresh: !(tm in ka) });
      } else {
        for (const col of new Set([...Object.keys(a[row]), ...Object.keys(b[row])])) {
          if (weapon && !(col in STATS)) continue;
          if (!weapon && typeof b[row][col] === 'object' && !/ItemDefinition|CountRange/.test(col)) continue;
          if (!same(a[row][col], b[row][col])) pushChange(changes, kind, t, row, col, a[row][col], b[row][col], { fresh: !(col in a[row]) });
        }
      }
    }
  }
  return { changes, added, removed };
}

// ---------- shape the changes into sections ----------
function sections(changes, base, cur = {}) {
  const weapons = new Map(), storm = [], game = [], loot = [], sprites = [], other = [];
  // ESD_<Codename>_Sprite[_Variant_X] loot items are Sprites
  const spriteItem = (def) => { const m = def.match(/^ESD_(\w+?)_?Sprite(?:_Variant_(\w+))?$/); if (!m || !SPRITES) return null; const sp = (SPRITES.sprites || []).find(x => x.codename === m[1] || x.id === m[1]); return sp ? { name: `${sp.name} Sprite${m[2] ? ` (${m[2] === 'I' ? 'Infinite' : m[2]} variant)` : ''}`, rarity: m[2] === 'I' ? 'Infinite' : sp.rarity } : null; };
  const spriteName = (row) => { if (!SPRITES) return null; const id = row.replace(/_Base$|_Variant_.*$/, ''); for (const s of SPRITES.sprites || []) if (s.id === id || s.codename === id) return s.name + (row.includes('_Variant_') ? ` (${row.split('_Variant_')[1]} variant)` : ''); return null; };
  for (const c of changes) {
    const t = tableName(c.table), scope = scopeOf(c.table);
    if (/RangedWeapons|WeaponData/.test(t)) {
      const w = weaponRow(c.row); const fam = `${t}:${w.family}`;
      if (!weapons.has(fam)) weapons.set(fam, { family: w.family, table: t, scope, rows: new Set(), stats: new Map() });
      const g = weapons.get(fam); g.rows.add(c.row);
      const [colKey, sub] = c.col.split('.');
      const st = STATS[colKey] || [sub ? flagLabel(sub) : pretty(colKey), 0];
      const key = sub ? c.col : colKey;
      if (!g.stats.has(key)) g.stats.set(key, { key, label: st[0], dir: st[1], unit: st[2] || '', scale: st[3] || 1, byRarity: {} });
      g.stats.get(key).byRarity[w.rarity || 'All'] = { before: c.before, after: c.after, fresh: c.fresh };
    } else if (/SafeZone/.test(c.row) || /SafeZoneData/.test(t)) {
      const m = c.row.match(/SafeZone\.(\w+)/);
      storm.push({ table: t, mode: /ChampionOnly/.test(t) ? 'Infinite-only match' : /Squad|Duo|Trio|Solo/.test(t) ? pretty(t.replace(/OverrideGameData/, '')) : 'Battle Royale', row: c.row, phase: c.kind === 'CurveTable' ? Math.round(parseFloat(c.col)) : null, what: m ? pretty(m[1]) : pretty(c.row), col: c.col, before: c.before, after: c.after, fresh: c.fresh });
    } else if (/LootPackages|LootTierData/.test(t)) {
      if (pastSpriteLoot(c.table)) continue;
      const rows = base.rows(c.table) || {}; const r = rows[c.row] || {};
      // rows the hotfix itself adds carry their item in a sibling ItemDefinition line
      const def = (r.ItemDefinition?.AssetPathName || (typeof r.ItemDefinition === 'string' ? r.ItemDefinition : '') || cur[`DataTable|${c.table}|${c.row}|ItemDefinition`] || '').toString().split('/').pop().split('.')[0];
      if (c.col === 'ItemDefinition' && !c.fresh) { /* keep: the item itself changed */ } else if (c.col === 'ItemDefinition') continue; // the Weight line of the same row tells the story
      const known = NAMES.items[def] || spriteItem(def);
      const m = c.row.match(/^(?:PKG|LIST|LT|LTD)_?([A-Za-z]+?)_/);
      const source = m ? pretty(m[1]).replace(/Rare Chest/, 'Rare chest') : pretty(c.row.split('.')[0]);
      loot.push({ table: t, from: pluginOf(c.table), scope, pool: /ZeroBuild/.test(t) ? 'Zero Build' : /TurtlePecan|BrightCalm/.test(t) ? 'Infinite' : scope || 'Battle Royale', row: c.row, source, item: known?.name || (def ? pretty(def) : null), rarity: known?.rarity || weaponRow(def).rarity || null, col: c.col, before: c.before, after: c.after, fresh: c.fresh });
    } else if (/Sprite|Relics|Extraction|VariantWeights/.test(t)) {
      sprites.push({ table: t, scope, row: c.row, name: spriteName(c.row) || pretty(c.row), col: c.col, before: c.before, after: c.after, fresh: c.fresh });
    } else if (/GameData|GameplayValues|CurveData|BeamDamageTable/.test(t)) {
      game.push({ table: t, scope, row: c.row, what: pretty(c.row), col: c.col, time: c.kind === 'CurveTable' ? parseFloat(c.col) : null, before: c.before, after: c.after, fresh: c.fresh });
    } else other.push({ table: t, scope, row: c.row, col: c.col, before: c.before, after: c.after, fresh: c.fresh });
  }
  const order = Object.keys(STATS);
  const weaponsOut = [...weapons.values()].map(g => ({
    family: g.family, table: g.table, scope: g.scope, name: familyName(g.family, [...g.rows]),
    rarities: RORDER.filter(r => [...g.rows].some(row => weaponRow(row).rarity === r)),
    stats: [...g.stats.values()].sort((a, b) => (order.indexOf(a.key.split('.')[0]) + 1 || 99) - (order.indexOf(b.key.split('.')[0]) + 1 || 99)),
  })).sort((a, b) => b.stats.length - a.stats.length);
  storm.sort((a, b) => a.mode.localeCompare(b.mode) || a.what.localeCompare(b.what) || ((a.phase ?? 0) - (b.phase ?? 0)));
  // rolls whose item is not in the readable files (e.g. Sprite chest rolls) collapse into one line per pool
  const named = loot.filter(l => l.item), anon = loot.filter(l => !l.item), bucket = new Map();
  for (const l of anon) { const k = `${l.pool}|${l.source}|${l.table}`; if (!bucket.has(k)) bucket.set(k, { ...l, item: null, rows: 0, zeroed: 0 }); const b = bucket.get(k); b.rows++; if (l.col === 'Weight' && l.after === 0) b.zeroed++; }
  for (const b of bucket.values()) { b.item = `${b.rows} ${pretty(b.source)} rolls re-weighted${b.zeroed ? ` (${b.zeroed} set to 0)` : ''}`; b.summary = true; b.before = null; b.after = null; b.col = 'Weight'; named.push(b); }
  loot.length = 0; loot.push(...named);
  loot.sort((a, b) => a.pool.localeCompare(b.pool) || a.source.localeCompare(b.source) || String(a.item).localeCompare(String(b.item)));
  return { weapons: weaponsOut, storm, game, loot, sprites, other };
}
const counts = (s, total) => ({ stats: total, weapons: s.weapons.length, storm: s.storm.length, loot: s.loot.length, sprites: s.sprites.length, game: s.game.length, other: s.other.length });

// ---------- the island, as the map's own categories: chests, ammo boxes, vending machines... before and after ----------
// (a raw diff of every object, trees and building pieces included, was thousands of lines nobody could read)
const MARKERS = [process.env.POLARIS_OUT && path.join(process.env.POLARIS_OUT, 'map', 'markers.json')].find((f) => f && fs.existsSync(f));
const BUNDLED_MARKERS = path.join(process.env.POLARIS_BUNDLED || path.join(ROOT, 'data'), 'map', 'markers.json');
function catsOf(file) {
  try { const m = JSON.parse(fs.readFileSync(file, 'utf8')); const out = {}; for (const g of m.groups || []) for (const c of g.cats || []) out[c.key] = { name: c.name, group: g.name, count: c.count ?? (c.points || []).length }; return { build: m.build || '', cats: out }; } catch { return null; }
}
function catDiff(prev, cur) {
  if (!prev || !cur) return null;
  const rows = [];
  for (const k of new Set([...Object.keys(prev), ...Object.keys(cur)])) {
    const a = prev[k]?.count ?? 0, b = cur[k]?.count ?? 0; if (a === b) continue;
    rows.push({ key: k, name: (cur[k] || prev[k]).name, group: (cur[k] || prev[k]).group, before: a, after: b });
  }
  return rows.sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before));
}

// ---------- island actors (map) ----------
function actorDiff(prevFile, curFile) {
  if (!prevFile || !curFile || !fs.existsSync(prevFile) || !fs.existsSync(curFile)) return null;
  // island geometry (HLODs, foliage, landscape, mesh partitions) isn't read since 0.7: an older read that has it must not
  // count it as removed
  const SKIPPED = /HLOD|^InstancedFoliageActor$|^Landscape|^MeshPartition$/;
  const load = (f) => { const d = new Map(); for (const line of fs.readFileSync(f, 'utf8').split('\n')) { if (!line.trim()) continue; try { const a = JSON.parse(line); if (!SKIPPED.test(a.cls)) d.set(`${a.cls}|${a.name}`, a); } catch { /* skip */ } } return d; };
  const a = load(prevFile), b = load(curFile);
  const near = (x, y) => { let best = null, bd = Infinity; for (const p of POIS) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } } return best && bd < 25000 ? best.name : null; };
  const list = (src, keys) => { const by = {}; for (const k of keys) { const act = src.get(k); const poi = near(act.x, act.y) || 'open island'; by[act.cls] ??= {}; by[act.cls][poi] = (by[act.cls][poi] || 0) + 1; } return Object.entries(by).map(([cls, where]) => ({ cls, count: Object.values(where).reduce((s, n) => s + n, 0), where })).sort((x, y) => y.count - x.count); };
  const added = list(b, [...b.keys()].filter(k => !a.has(k))), removed = list(a, [...a.keys()].filter(k => !b.has(k)));
  let moved = 0; for (const [k, act] of a) { const n = b.get(k); if (n && (Math.abs(n.x - act.x) > 1 || Math.abs(n.y - act.y) > 1)) moved++; }
  return { total: b.size, added, removed, moved };
}

// ---------- cosmetics (fortnite-api) ----------
// fortnite-api's "new" list is everything that entered the game files since the previous build, each with the moment it
// was first seen. A cosmetic belongs to the build whose window it was first seen in, which says nothing about when (or
// whether) it reaches the Item Shop. Epic deploys a build server-side hours before the client download, so windows start
// a little before the local install time.
const LEAD = 12 * 3600 * 1000;
let apiNew = null;
async function fetchNew() {
  if (apiNew || args.includes('--no-fetch')) return apiNew;
  try { const r = await fetch('https://fortnite-api.com/v2/cosmetics/new', { headers: { 'User-Agent': 'PolarisFortnite/0.1' } }); if (r.ok) apiNew = (await r.json()).data; } catch { /* offline */ }
  return apiNew;
}
async function cosmeticsBetween(fromMs, toMs) {
  const d = await fetchNew(); if (!d) return null;
  const items = (d.items?.br || []).filter(c => { const t = Date.parse(c.added); return t >= fromMs && t < toMs; }).map(c => ({ id: c.id, name: c.name, type: c.type?.displayValue || c.type?.value, rarity: c.rarity?.displayValue || c.rarity?.value, image: c.images?.smallIcon || c.images?.icon || null, added: c.added }));
  items.sort((x, y) => Date.parse(y.added) - Date.parse(x.added));
  return { count: items.length, byType: Object.fromEntries(Object.entries(items.reduce((o, c) => (o[c.type] = (o[c.type] || 0) + 1, o), {})).sort((a, b) => b[1] - a[1])), items: items.slice(0, 200) };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
  const data = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { entries: [] };
  const build = installedBuild();
  const hot = readHotfix();
  const tables = [...new Set(Object.keys(hot.cur).concat(Object.keys(state.hotfix || {})).map(k => k.split('|')[1]).filter(relevant))];
  const newBuild = build.cl && build.cl !== state.cl;
  const base = baseTables(build.cl, tables);
  const entries = [];

  if (newBuild) {
    const prev = prevTables();
    const patch = prev ? buildChanges(prev, base, tables) : null;
    const s = patch ? sections(patch.changes, base) : null;
    const map = actorDiff(opt('--prev-actors', path.join(__dirname, 'actors3.jsonl')), opt('--actors', path.join(__dirname, 'actors4.jsonl')));
    // the map's categories against the build before: the last read's, else the bundled map when it's from an older build
    const curM = MARKERS ? catsOf(MARKERS) : null;
    const bundled = catsOf(BUNDLED_MARKERS);
    const prevCats = state.cats || (bundled && curM && bundled.build !== curM.build ? bundled.cats : null);
    if (map && curM) { map.cats = catDiff(prevCats, curM.cats); map.other = (map.added || []).length + (map.removed || []).length; delete map.added; delete map.removed; }
    if (curM) state.cats = curM.cats;
    const from = Date.parse(build.date) - LEAD;
    const cosmetics = await cosmeticsBetween(from, Date.now());
    entries.push({ id: `update-${build.cl}`, kind: 'update', version: build.version, cl: build.cl, build: build.build, date: build.date, prevCl: state.cl || null, map, cosmetics, notes: 'https://www.fortnite.com/news',
      ...(s ? { counts: counts(s, patch.changes.length), newWeapons: patch.added, goneWeapons: patch.removed, tablesCompared: prev.names.length, ...s } : {}) });
    // the build before this one, as fortnite-api saw it (its launch and the cosmetics that came with it), when it is not on record yet
    const api = await fetchNew();
    const m = (api?.build || '').match(/Release-([\d.]+)-CL-(\d+)/);
    if (m && m[2] !== build.cl && !(data.entries || []).some(e => e.cl === m[2])) {
      const launch = Date.parse(api.date);
      entries.unshift({ id: `update-${m[2]}`, kind: 'update', version: m[1], cl: m[2], build: api.build, date: api.date, prevBuild: api.previousBuild || null, map: null, cosmetics: await cosmeticsBetween(launch - LEAD, from), notes: 'https://www.fortnite.com/news', launch: true });
    }
  }
  const changes = hotfixChanges(hot.cur, state.hotfix || null, base);
  if (changes.length) {
    const s = sections(changes, base, hot.cur);
    entries.push({ id: `hotfix-${(hot.date || new Date().toISOString()).slice(0, 16).replace(/[:T]/g, '-')}`, kind: 'hotfix', version: build.version, cl: build.cl, date: hot.date || new Date().toISOString(), first: !state.hotfix, counts: counts(s, changes.length), ...s });
  }
  if (!entries.length) { console.log('nothing new: same build, same hotfix'); return; }
  const out = { generated: new Date().toISOString(), build: build.build, source: 'Hotfix payloads cached by the game (EMS) diffed against the game files and the previous run; game tables, island actors and new cosmetics per build.', entries: [...entries.reverse(), ...(data.entries || []).filter(e => !entries.some(n => n.id === e.id))].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)) };
  fs.writeFileSync(OUT, JSON.stringify(out));
  fs.writeFileSync(STATE, JSON.stringify({ cl: build.cl, buildDate: build.date, hotfix: hot.cur, hotfixDate: hot.date, cats: state.cats || null, updated: new Date().toISOString() }));
  for (const e of entries) { const c = e.counts; console.log(`${e.kind} ${e.version} CL ${e.cl} ${e.date}` + (c ? ` · ${c.stats} values: ${c.weapons} weapons, ${c.storm} storm, ${c.loot} loot, ${c.sprites} sprites, ${c.game} game data, ${c.other} other` : '') + (e.kind === 'update' ? ` · map ${e.map ? `+${e.map.added.length}/-${e.map.removed.length} kinds, ${e.map.moved} moved` : 'n/a'} · cosmetics ${e.cosmetics?.count ?? 'n/a'}` : '')); }
  console.log(`-> ${OUT} (${out.entries.length} entries)`);
})();
