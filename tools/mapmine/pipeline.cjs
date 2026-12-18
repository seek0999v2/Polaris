// The whole datamine as one function: installed game -> fresh map, sprites, Infinite and updates data.
// Plain Node, no Electron: the app calls run() from its main process, and the same code runs from a shell:
//   node tools/mapmine/pipeline.cjs --game "C:/Epic Games/Fortnite" --out <dir> --work <dir> [--mm <mapmine.exe>] [--bundled <app data dir>] [--steps map,sprites,infinite,updates]
// Every input is found by regex in the game files (nothing is tied to one build's asset paths). Each step writes its
// own folder under <out>; a step that fails leaves the others alone and is reported in <out>/manifest.json.
'use strict';
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { spawn } = require('node:child_process');

const AES_URL = 'https://fortnite-api.com/v2/aes';
// Type mappings for the installed build, tried in order. Each source answers [{url, fileName, version, uploaded}].
const MAPPINGS_SOURCES = [
  async () => (await fetchJson('https://fortnitecentral.com/api/v1/mappings', 4000)).map(m => ({ url: m.url, fileName: m.fileName, version: m.meta?.version || '', uploaded: m.uploaded })),
];
// Floors below which a step's output is not believed: a half-mounted game or a changed asset layout must not replace good data
const SANITY = { map: (m) => m.groups.reduce((n, g) => n + g.cats.reduce((k, c) => k + c.count, 0), 0) >= 800 && m.groups.reduce((n, g) => n + g.cats.length, 0) >= 15, sprites: (s) => s.counts.sprites >= 30 && s.counts.variants >= 60, infinite: (i) => (i.weapons || []).length >= 5 && (i.levels || []).length >= 5, updates: (u) => Array.isArray(u.entries) };
const UA = 'PolarisFortnite/0.2';
// Epic's on-demand containers (IAS): each one lists the same files as its local twin, so mounting them doubles the reader's
// file index (3.4M entries, 2.3 GB, instead of 1.7M and 1.2 GB) and costs a ~500 MB download the first time. On v44.10
// every output is identical without them, so a run reads the local files only and falls back to on-demand for the steps
// that fail (a later update may move something Polaris needs to on-demand only). POLARIS_IAS=<url>|off forces one way.
const IAS_URL = 'https://download.epicgames.com';
// one search over the game files feeds every builder; the hits are sorted into groups below
const FIND_RE = '(/ESD_[^/]+\\.uasset$|DT_SpriteAssetRegistry|RelicsBackendData|DT_VariantWeights|DT_SpriteMappingActivation|DT_SpriteReleaseCalendar|/LET_Sprites_|SpriteLibrary_LootPackages|DT_ExtractionPoints|DT_SpriteBoons_ScalablePerks_GameData|SpriteLibrary_GameData_|/ST_SpriteBoons|Stub_PAID_SpriteBoons_|FortExtractableSpriteLevelUpRates|SpriteChest_Variants/.*StreamingObject_|DT_UI_BrightCalm|BrotherBouquetLootPackages_Client|DT_BrightCalm_|BrightCalmGameData|BrightCalmChampionRewards|TacOvershieldGameData_BrightCalm|BrightCalmUIGameData|LegendaryPOIGameData|LegendaryPOITagsTable|InfinitePOITags_Staggered_Table|ST_UI_BrightCalm_Gameplay|StrTable_BrightCalm_InfiniteWeapons|MapLegendEntries_WorldModifiers|TurtlePecanRangedWeapons|BrotherBouquetRangedWeaponsOverrides\\.uasset$|/Athena/Items/Weapons/AthenaRangedWeapons\\.uasset$|TurtlePecanExoticGameplay/.*/(WID|AGID)_[^/]+\\.uasset$)';
const GROUPS = {
  esd: /\/ESD_[^/]+\.uasset$/,
  season: /DT_SpriteAssetRegistry|RelicsBackendData|DT_VariantWeights|DT_SpriteMappingActivation|DT_SpriteReleaseCalendar|\/LET_Sprites_|SpriteLibrary_LootPackages/,
  tables: /DT_ExtractionPoints|DT_SpriteBoons_ScalablePerks_GameData|SpriteLibrary_GameData_/,
  boons: /\/ST_SpriteBoons|Stub_PAID_SpriteBoons_|FortExtractableSpriteLevelUpRates/,
  spritechest: /StreamingObject_/,
  wids: /TurtlePecanExoticGameplay\/.*\/(WID|AGID)_/,
  stats: /TurtlePecanRangedWeapons|\/BrotherBouquetRangedWeaponsOverrides\.uasset$/,
  athena: /\/Athena\/Items\/Weapons\/AthenaRangedWeapons\.uasset$/,
  bc: /BrightCalm|BrotherBouquetLootPackages_Client|LegendaryPOI|InfinitePOITags|MapLegendEntries/,
};
const groupOf = (p) => Object.keys(GROUPS).find(k => GROUPS[k].test(p)) || null;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const paksOf = (game) => path.join(game, 'FortniteGame', 'Content', 'Paks');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function fetchJson(url, timeoutMs = 20000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs);
  try { const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ac.signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } finally { clearTimeout(t); }
}
async function download(url, file, timeoutMs = 120000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs);
  try { const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ac.signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); await fsp.writeFile(file, Buffer.from(await r.arrayBuffer())); } finally { clearTimeout(t); }
}
// "## path" sections of a mapmine json dump -> { path: text }
function splitDump(text) {
  const out = {}; let cur = null, buf = [];
  for (const line of text.split('\n')) { if (line.startsWith('## ')) { if (cur) out[cur] = buf.join('\n'); cur = line.slice(3).trim(); buf = []; } else buf.push(line); }
  if (cur) out[cur] = buf.join('\n');
  return out;
}
// Quest definitions ("## path" sections of a json dump) -> { quest_id: { name, objectives: [{ key, count, text }], xp } }
const ftext = (t) => t && typeof t === 'object' ? (t.LocalizedString || t.SourceString || t.CultureInvariantString || '').trim() : (typeof t === 'string' ? t.trim() : '');
function parseQuestDump(sections) {
  const out = {};
  const tidy = (t) => t.replace(/\s+/g, ' ').trim();
  for (const [p, text] of Object.entries(sections)) {
    const id = p.split('/').pop().replace(/\.uasset$/i, '').toLowerCase();
    let exports; try { exports = JSON.parse(text); } catch { continue; }
    const def = (Array.isArray(exports) ? exports : []).find(e => e && e.Properties && (e.Properties.Objectives || e.Properties.ItemName || e.Properties.DisplayName)) || null;
    if (!def) continue;
    const P = def.Properties;
    const objectives = (P.Objectives || []).map(o => ({ key: String(o.BackendName || '').toLowerCase(), count: Number(o.Count ?? o.ObjectiveCompletionCount ?? 1) || 1, text: ftext(o.Description) || ftext(o.HudShortDescription) })).filter(o => o.key);
    const itemName = ftext(P.ItemName) || ftext(P.DisplayName), desc = ftext(P.ItemDescription);
    const placeholder = !itemName || /^item name \[/i.test(itemName);
    let name = placeholder ? (desc || objectives[0]?.text || '') : itemName;
    if (/\[[^\]]+\]/.test(name) && desc && desc.length <= 90 && !/\[[^\]]+\]/.test(desc)) name = desc;
    name = tidy(name.replace(/\[([^\]]+)\]/g, '$1'));
    const tags = (P.DataList || []).flatMap(x => x?.Tags || []);
    const category = (tags.find(t => /^QuestCategory\./.test(t)) || '').replace(/^QuestCategory\./, '');
    let xp = 0; for (const r of P.Rewards || []) { const n = r?.ItemPrimaryAssetId?.PrimaryAssetName || ''; if (/xp/i.test(n)) xp += Number(r.Quantity) || 0; }
    out[id] = { name, desc: desc && desc !== name ? tidy(desc) : '', category, objectives, xp: xp || null };
  }
  return out;
}
// QuestDisplayData_quest_sNN_spritemastery_<chain>[_NN] rewards VTID_..._WarmPrize_<Sprite>[_<Variant>]; map each step to a
// variant id of the sprites dataset. Steps whose reward names no variant, or a variant the dataset lacks, are left out.
const VARIANT_ALIAS = { hacker: 'loothacker', bountyhunter: 'reaper', gummy: 'candy', cheatmaster: 'cheatmaster', liquidgold: 'liquidgold', fortune: 'jeweled' };
function masteryMap(sections, sp) {
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const bySprite = new Map();
  for (const s of sp.sprites || []) for (const k of [s.codename, s.id, String(s.icon || '').replace(/^T_Icon_BR_Creature_Sprite_/i, '').replace(/_L$/i, '')]) if (k) bySprite.set(norm(k).replace(/sprite$/, ''), s);
  const out = {};
  for (const [p, text] of Object.entries(sections)) {
    const m = /QuestDisplayData_quest_s\d+_spritemastery_([a-z0-9]+?)(?:_(\d+))?\.uasset$/i.exec(p); if (!m) continue;
    const chain = m[1].toLowerCase(), step = m[2] || '';
    const vt = (text.match(/"PrimaryAssetName":\s*"(VTID_[^"]+)"/i) || [])[1]; if (!vt) continue;
    const parts = vt.replace(/^VTID_(Backpack|Backbling)_WarmPrize_/i, '').split('_');
    const sprite = bySprite.get(norm(parts[0]).replace(/sprite$/, '')) || bySprite.get(norm(chain)); if (!sprite) continue;
    const want = parts.length > 1 ? norm(parts.slice(1).join('')) : '';
    const key = VARIANT_ALIAS[want] || want;
    const v = key ? sprite.variants.find(x => norm(x.id.replace(/^.*_Variant_/i, '')) === key) : sprite.variants.find(x => /_Variant_(A|Base)$/i.test(x.id)) || sprite.variants[0];
    if (!v) continue;
    (out[chain] ||= {})[step] = v.id;
  }
  return out;
}
const joinDump = (sections) => Object.entries(sections).map(([p, t]) => `## ${p}\n${t}`).join('\n') + '\n';
const parseSection = (t) => { try { return JSON.parse(t); } catch { return null; } };

/** @param {object} o  game, out, work, mm, scripts, bundled, node:{exec,args,env}, usmapFallback, steps, log, progress, signal, ems, appVersion */
async function run(o) {
  try {
    const forced = process.env.POLARIS_IAS;
    const first = await runInner(o, forced || 'off');
    const failed = Object.entries(first.steps || {}).filter(([, st]) => !st.ok).map(([k]) => k);
    if (forced || !failed.length || o.signal?.aborted) return first;
    (o.log || (() => {}))(`retrying ${failed.join(', ')} with Epic's on-demand files`);
    // remembered for Polaris's Ask, which then reads with on-demand too (src/main/gamefiles.cjs)
    await fsp.writeFile(path.join(o.work, 'ias-needed'), failed.join(',')).catch(() => {});
    try { o.__closeBatch?.(); } catch { /* gone */ } try { o.__stopNice?.(); } catch { /* gone */ }
    const steps0 = o.steps; o.steps = failed;
    let second; try { second = await runInner(o, IAS_URL); } finally { o.steps = steps0; }
    if (Object.values(second.steps || {}).some((st) => !st.ok)) { /* on-demand didn't help either: the marker stays, harmless */ }
    const merged = { ...second, steps: { ...first.steps, ...second.steps }, seconds: (first.seconds || 0) + (second.seconds || 0), onDemand: failed };
    await fsp.writeFile(path.join(o.out, 'manifest.json'), JSON.stringify(merged, null, 2));
    return merged;
  } finally { o.signal?.removeEventListener('abort', o.__onAbort || (() => {})); try { o.__closeBatch?.(); } catch { /* gone */ } try { o.__stopNice?.(); } catch { /* gone */ } }
}
async function runInner(o, IAS_HOST) {
  const t0 = Date.now();
  const log = o.log || (() => {});
  const progress = o.progress || (() => {});
  const steps = o.steps || ['map', 'sprites', 'infinite', 'updates'];
  const scripts = o.scripts || __dirname;
  const paks = paksOf(o.game);
  if (!fs.existsSync(path.join(paks, 'pakchunk0-WindowsClient.utoc'))) throw new Error('GAME_NOT_FOUND');
  if (!fs.existsSync(o.mm)) throw new Error('EXPORTER_MISSING');
  const W = (...p) => path.join(o.work, ...p), O = (...p) => path.join(o.out, ...p), B = (...p) => o.bundled ? path.join(o.bundled, ...p) : null;
  for (const d of [o.work, W('dump'), W('icons', 'sprites'), W('icons', 'infinite'), o.out]) await fsp.mkdir(d, { recursive: true });
  if (IAS_HOST === 'off') await fsp.rm(W('ias-needed'), { force: true }).catch(() => {}); // a local-only run that works clears it
  const manifest = { started: new Date(t0).toISOString(), game: o.game, steps: {}, build: null, format: o.format ?? null };
  const STEP_DIR = { map: 'map', sprites: 'sprites', infinite: 'infinite', updates: 'updates', quests: 'quests' };
  const stepFail = (name, e) => { manifest.steps[name] = { ok: false, error: String(e && e.message || e).slice(0, 400) }; log(`[${name}] FAILED ${e && e.stack || e}`); try { fs.rmSync(O(STEP_DIR[name]), { recursive: true, force: true }); } catch { /* fine */ } };
  const okStep = (name, extra) => { manifest.steps[name] = { ok: true, ...extra }; };
  let aborted = false; let child = null;
  const onAbort = () => { aborted = true; if (child) { try { child.kill(); } catch { /* gone */ } } };
  o.__onAbort = onAbort; o.signal?.addEventListener('abort', onAbort);
  const checkAbort = () => { if (aborted || o.signal?.aborted) throw new Error('CANCELLED'); };

  // ---- the exporter: one process for the whole run. It mounts the game once and answers one command per JSON line;
  // each command's output goes to a file (stdoutTo, or a scratch file read back as a string), its stderr to the log.
  let batch = null, errTail = [];
  // Gentle while Fortnite is open (o.gentle() says so, and can change mid-run): the reader and the scripts drop to the
  // lowest priority and the reader uses 2 threads, so the game keeps the CPU and the disk comes second.
  const gentle = () => { try { return !!o.gentle?.(); } catch { return false; } };
  const prio = () => (gentle() ? os.constants.priority.PRIORITY_LOW : os.constants.priority.PRIORITY_BELOW_NORMAL);
  const live = new Set();
  const nice = (p) => { live.add(p); try { os.setPriority(p.pid, prio()); } catch { /* best effort */ } p.on('close', () => live.delete(p)); };
  const reNice = setInterval(() => { for (const p of live) { try { os.setPriority(p.pid, prio()); } catch { /* gone */ } } }, 10 * 1000);
  reNice.unref?.();
  o.__stopNice = () => clearInterval(reNice);
  function closeBatch() { const b = batch; batch = null; if (!b) return; try { b.p.stdin.write('exit\n'); } catch { /* gone */ } setTimeout(() => { try { b.p.kill(); } catch { /* gone */ } }, 1500); }
  o.__closeBatch = closeBatch;
  // The reader's memory ceiling: 35% of this PC's RAM, kept between 2 and 8 GB. The .NET heap stops there instead of
  // growing into whatever is free (it used to take 50+ GB on a 64 GB PC), and anything that tries to go past it, such as
  // a game file the reader misunderstands, fails on its own while the rest of the read carries on.
  const heapCap = () => Math.round(Math.min(8 * 2 ** 30, Math.max(2 * 2 ** 30, os.totalmem() * 0.35)));
  const threads = () => String(gentle() ? 2 : Math.max(2, Math.min(8, os.cpus().length - 1)));
  function ensureBatch() {
    if (batch) return batch.ready.then(() => batch);
    checkAbort();
    const p = spawn(o.mm, ['batch', paks, usmapFile, aesFile], { cwd: path.dirname(o.mm), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, UE_GAME: 'GAME_UE6_0', IAS_HOST, IAS_CACHE: W('ias'), FIND_MAX: '50000', MM_THREADS: threads(), DOTNET_GCHeapHardLimit: '0x' + heapCap().toString(16), DOTNET_GCConserveMemory: '5' } });
    child = p; nice(p);
    const b = batch = { p, pending: new Map(), next: 1, label: 'mount', ready: null };
    b.ready = new Promise((resolve, reject) => { b.readyResolve = resolve; b.readyReject = reject; });
    let outBuf = '';
    p.stdout.on('data', d => { outBuf += d; let i; while ((i = outBuf.indexOf('\n')) >= 0) { const l = outBuf.slice(0, i).trim(); outBuf = outBuf.slice(i + 1); if (!l) continue; let j; try { j = JSON.parse(l); } catch { continue; } if (j.ready) { log(`[mount] ready in ${(j.ms / 1000).toFixed(1)}s, ${j.files} files`); b.readyResolve(j); continue; } const q = b.pending.get(j.id); if (q) { b.pending.delete(j.id); q(j); } } });
    let errBuf = '';
    p.stderr.on('data', d => { errBuf += d; let i; while ((i = errBuf.indexOf('\n')) >= 0) { const l = errBuf.slice(0, i).trimEnd(); errBuf = errBuf.slice(i + 1); if (!l) continue; errTail.push(l); if (errTail.length > 30) errTail.shift(); if (/^(mounted|files|done|exported|umaps|\d+\/\d+ maps|game:)/.test(l)) log(`[${b.label}] ${l}`); } });
    p.on('error', (e) => { b.readyReject(e); for (const q of b.pending.values()) q({ ok: false, error: e.message }); b.pending.clear(); });
    p.on('close', (code) => { if (child === p) child = null; if (batch === b) batch = null; const err = `mapmine exited ${code}: ${errTail.slice(-3).join(' | ')}`; b.readyReject(new Error(err)); for (const q of b.pending.values()) q({ ok: false, error: err }); b.pending.clear(); });
    return b.ready.then(() => b);
  }
  async function mm(mode, extra, { stdoutTo = null, env = {}, label = mode } = {}) {
    checkAbort();
    const b = await ensureBatch();
    checkAbort();
    const id = b.next++, out = stdoutTo || W('tmp', `${id}.txt`);
    await fsp.mkdir(path.dirname(out), { recursive: true });
    b.label = label;
    const t1 = Date.now();
    const res = await new Promise((resolve) => { b.pending.set(id, resolve); b.p.stdin.write(JSON.stringify({ id, args: [mode, ...extra], out, env: { MM_THREADS: threads(), ...env } }) + '\n'); });
    if (aborted || o.signal?.aborted) throw new Error('CANCELLED');
    if (!res.ok) throw new Error(`mapmine ${mode} failed: ${res.error || ('exit ' + res.code)} | ${errTail.slice(-3).join(' | ')}`);
    log(`[${label}] ${((res.ms ?? Date.now() - t1) / 1000).toFixed(1)}s`);
    return stdoutTo ? stdoutTo : await fsp.readFile(out, 'utf8');
  }
  function runNode(script, args, env = {}) {
    checkAbort();
    return new Promise((resolve, reject) => {
      const exec = o.node?.exec || process.execPath;
      const p = spawn(exec, [...(o.node?.args || []), path.join(scripts, script), ...args], { cwd: o.work, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...(o.node?.env || {}), POLARIS_OUT: o.out, POLARIS_WORK: o.work, POLARIS_AES: aesFile, POLARIS_USMAP: usmapFile, POLARIS_MM: o.mm, IAS_HOST, IAS_CACHE: W('ias'), POLARIS_POIS: path.join(scripts, 'pois.json'), POLARIS_BUNDLED: o.bundled || '', POLARIS_BUILD: manifest.installed || '', ...env } });
      child = p; nice(p);
      let out = '', err = '';
      p.stdout.on('data', d => { out += d; });
      p.stderr.on('data', d => { err += d; });
      p.on('error', reject);
      p.on('close', (code) => { child = null; for (const l of (out + '\n' + err).split('\n')) if (l.trim()) log(`[${script}] ${l.trimEnd()}`); if (aborted || o.signal?.aborted) reject(new Error('CANCELLED')); else if (code !== 0) reject(new Error(`${script} exited ${code}: ${err.trim().split('\n').slice(-2).join(' | ')}`)); else resolve(out); });
    });
  }
  const copyDir = async (from, to, filter = () => true) => { if (!from || !fs.existsSync(from)) return 0; await fsp.mkdir(to, { recursive: true }); let n = 0; for (const f of await fsp.readdir(from)) if (filter(f)) { await fsp.copyFile(path.join(from, f), path.join(to, f)); n++; } return n; };

  // ---- keys and mappings for this build
  progress({ step: 'prepare', pct: 1, text: 'Fetching keys and type mappings for the game files' });
  const aesFile = W('aes.json');
  const installed = (() => { try { const fd = fs.openSync(path.join(paks, 'pakchunk0ondemand-WindowsClient.uondemandtoc'), 'r'); const b = Buffer.alloc(8192); fs.readSync(fd, b, 0, 8192, 0); fs.closeSync(fd); return (b.toString('latin1').match(/\+\+Fortnite\+Release-[\d.]+-CL-\d+/) || [''])[0]; } catch { return ''; } })();
  if (installed) { manifest.installed = installed; log(`installed: ${installed}`); }
  // keys and mappings are fetched side by side; a mappings source that failed in the last 6 hours isn't waited on again
  const aesTask = (async () => {
    try { const aes = await fetchJson(AES_URL); await fsp.writeFile(aesFile, JSON.stringify(aes)); manifest.build = aes.data?.build || null; log(`aes: ${aes.data?.build}, ${aes.data?.dynamicKeys?.length || 0} dynamic keys`); }
    catch (e) { if (!fs.existsSync(aesFile)) throw new Error('AES_UNAVAILABLE: ' + e.message); log('aes refresh failed, using the last copy: ' + e.message); try { manifest.build = JSON.parse(fs.readFileSync(aesFile, 'utf8')).data.build; } catch { /* keep */ } }
  })();
  let usmapFile = W('fortnite.usmap');
  const mapTask = (async () => {
  const stamp = W('fortnite.usmap.json'), failFile = W('mappings-failed.json');
  let have = null; try { have = JSON.parse(fs.readFileSync(stamp, 'utf8')); } catch { /* none */ }
  const wantCl = installed.match(/CL-(\d+)/)?.[1];
  let failedAt = 0; try { failedAt = JSON.parse(fs.readFileSync(failFile, 'utf8')).at || 0; } catch { /* never */ }
  if (fs.existsSync(usmapFile) && have && wantCl && String(have.version || '').includes(`CL-${wantCl}`)) { log(`mappings: cached ${have.version}`); manifest.mappings = have.version; return; }
  if (fs.existsSync(usmapFile) && Date.now() - failedAt < 6 * 3600e3) { log('mappings: source was down earlier, using the last copy'); return; }
  try {
    let list = null, errs = [];
    for (const src of MAPPINGS_SOURCES) { try { list = await src(); if (list.length) break; } catch (e) { errs.push(e.message); } }
    if (!list || !list.length) throw new Error('no source answered: ' + errs.join('; '));
    const want = (installed || manifest.build || '').match(/CL-(\d+)/)?.[1];
    const cands = list.filter(m => m.url && /\.usmap$/i.test(m.fileName || m.url)).sort((a, b) => Date.parse(b.uploaded || 0) - Date.parse(a.uploaded || 0) || String(b.fileName).localeCompare(String(a.fileName)));
    const pick = cands.find(m => want && String(m.version || '').includes(`CL-${want}`)) || cands[0];
    if (!pick) throw new Error('no mappings listed');
    if (!have || have.url !== pick.url || !fs.existsSync(usmapFile)) { await download(pick.url, usmapFile + '.tmp'); await fsp.rename(usmapFile + '.tmp', usmapFile); await fsp.writeFile(stamp, JSON.stringify({ url: pick.url, version: pick.version || null, uploaded: pick.uploaded || null })); log(`mappings: ${pick.fileName || pick.url} (${pick.version || '?'})`); }
    else log(`mappings: cached ${have.version || ''}`);
    manifest.mappings = pick.version || null;
  } catch (e) {
    log('mappings download failed: ' + e.message);
    await fsp.writeFile(failFile, JSON.stringify({ at: Date.now(), error: e.message })).catch(() => {});
    if (!fs.existsSync(usmapFile)) { if (o.usmapFallback && fs.existsSync(o.usmapFallback)) { await fsp.copyFile(o.usmapFallback, usmapFile); log('mappings: using the bundled file'); } else throw new Error('MAPPINGS_UNAVAILABLE'); }
  }
  })();
  await Promise.all([aesTask, mapTask]);

  // ---- one search for every table, definition and icon source the builders read
  progress({ step: 'find', pct: 4, text: 'Reading the game file index' });
  const found = (await mm('find', [FIND_RE], { label: 'find' })).split('\n').map(s => s.trim()).filter(Boolean);
  const by = {}; for (const p of found) { const g = groupOf(p); if (g) (by[g] ||= []).push(p); }
  log(`found: ${Object.entries(by).map(([k, v]) => `${k} ${v.length}`).join(', ')}`);
  manifest.found = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.length]));

  // ---- map: every actor of the live island (the world-partition map with the most cells)
  if (steps.includes('map')) {
    try {
      progress({ step: 'map', pct: 8, text: 'Finding the live island' });
      const scan = (await mm('scan', [], { label: 'scan' })).split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = l.match(/^(\d+)\s+(.+)$/); return m ? { n: +m[1], key: m[2] } : null; }).filter(Boolean);
      if (!scan.length) throw new Error('no world-partition maps found');
      const best = scan[0].n;
      const top = (scan.find(c => /_Terrain$/i.test(c.key) && c.n >= best * 0.5) || scan[0]).key;
      log(`maps: ${scan.slice(0, 4).map(c => `${c.key.split('/').pop()}=${c.n}`).join(' ')}`);
      const mapRe = esc(top.replace(/^FortniteGame\/(Content|Plugins\/GameFeatures\/[^/]+\/Content)\//, '')).replace(/\\\/Content\\\//, '/(Content/)?'); // FortniteGame/Plugins/GameFeatures/Vega_Map/Content/Maps/Vega_Terrain -> Maps/Vega_Terrain
      log(`island: ${top} -> /${mapRe}/`);
      const actors = W('actors.jsonl');
      if (fs.existsSync(actors)) { try { await fsp.copyFile(actors, W('actors.prev.jsonl')); } catch { /* fine */ } }
      progress({ step: 'map', pct: 10, text: 'Reading every actor on the island (the slow part)' });
      // cells unchanged since the last read come from the cell cache (keyed on the mappings and the exporter too)
      let salt = ''; try { salt = require('node:crypto').createHash('sha1').update(fs.readFileSync(usmapFile)).update(String(fs.statSync(path.join(path.dirname(o.mm), 'mapmine.dll')).mtimeMs)).digest('hex').slice(0, 16); } catch { /* no cache this time */ }
      await mm('extract', [mapRe, actors], { label: 'extract', env: salt ? { MM_CELL_CACHE: W('cells.jsonl'), MM_CELL_SALT: salt } : {} });
      progress({ step: 'map', pct: 40, text: 'Sprite chest cells' });
      const sc = by.spritechest || [];
      if (sc.length) await mm('json', [sc[0]], { stdoutTo: W('spritechests.json'), label: 'json' });
      progress({ step: 'map', pct: 44, text: 'Building the marker layers' });
      await fsp.mkdir(O('map'), { recursive: true });
      await runNode('build-layers.cjs', [actors, aesFile], { POLARIS_ICONS: B('map', 'icons') || path.join(scripts, '..', '..', 'data', 'map', 'icons'), POLARIS_SPRITECHESTS: W('spritechests.json') });
      const mk = JSON.parse(await fsp.readFile(O('map', 'markers.json'), 'utf8'));
      if (!SANITY.map(mk)) throw new Error('map output looks wrong (too few markers or categories), keeping the previous data');
      okStep('map', { markers: mk.groups.reduce((n, g) => n + g.cats.reduce((m, c) => m + c.count, 0), 0), categories: mk.groups.reduce((n, g) => n + g.cats.length, 0) });
    } catch (e) { if (e.message === 'CANCELLED') throw e; stepFail('map', e); }
  }

  // ---- one dump of every table the sprites, Infinite and updates builders want
  let dumpSections = null, dumpError = null;
  const needDump = steps.some(s => ['sprites', 'infinite'].includes(s));
  if (needDump) try {
    progress({ step: 'tables', pct: 46, text: 'Dumping the sprite and Infinite tables' });
    const list = ['esd', 'season', 'tables', 'boons', 'stats', 'athena', 'bc', 'wids'].flatMap(k => by[k] || []);
    await fsp.writeFile(W('dump-list.txt'), list.join('\n'));
    await mm('json', ['@' + W('dump-list.txt')], { stdoutTo: W('dump', 'all.json'), label: 'json' });
    dumpSections = splitDump(await fsp.readFile(W('dump', 'all.json'), 'utf8'));
    const pick = (g) => Object.fromEntries(Object.entries(dumpSections).filter(([p]) => groupOf(p) === g));
    for (const g of ['esd', 'season', 'tables', 'boons']) await fsp.writeFile(W('dump', g + '.json'), joinDump(pick(g)));
    await fsp.writeFile(W('dump', 'bc-dump.json'), joinDump(pick('bc')));
    await fsp.writeFile(W('dump', 'stats.json'), joinDump(pick('stats')));
    await fsp.writeFile(W('dump', 'athena-rw.json'), joinDump(pick('athena')));
    log(`dump: ${Object.keys(dumpSections).length} packages`);
  } catch (e) { if (e.message === 'CANCELLED') throw e; dumpError = e; log('tables dump FAILED ' + e.message); }

  // ---- sprites: definitions + tables, then any icon the bundled set does not have yet (resized in the exporter)
  if (steps.includes('sprites')) {
    try {
      if (dumpError) throw dumpError;
      progress({ step: 'sprites', pct: 58, text: 'Building the sprites dataset' });
      const iconsOut = O('sprites', 'icons'); await fsp.mkdir(iconsOut, { recursive: true });
      await copyDir(B('sprites', 'icons'), iconsOut, f => f.endsWith('.png'));
      const args = ['esd', 'season', 'boons', 'tables'].map(g => W('dump', g + '.json')).concat([aesFile]);
      const env = { POLARIS_SPRITE_ICONS_RAW: iconsOut, SPRITE_ICON_LIST: o.work };
      await runNode('build-sprites.cjs', args, env);
      // icons the dataset wants that are not on disk yet: export them at 144 px, then rebuild so they are referenced
      const wanted = fs.existsSync(W('sprite-icons-needed.txt')) ? fs.readFileSync(W('sprite-icons-needed.txt'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean) : [];
      const sprites1 = JSON.parse(await fsp.readFile(O('sprites', 'sprites.json'), 'utf8'));
      // definitions whose icon came back null may still have one in the files: their DataList names are not in the needed list, so ask for every sprite's codename art too
      const names = new Set(wanted.filter(n => !fs.existsSync(path.join(iconsOut, n + '.png'))));
      for (const s of sprites1.sprites) for (const x of [s, ...s.variants]) if (!x.icon && s.codename) names.add(`T_Icon_BR_Creature_Sprite_${s.codename}[^/]*`);
      if (names.size) {
        progress({ step: 'sprites', pct: 62, text: `Exporting ${names.size} new sprite icons` });
        await fsp.writeFile(W('sprite-icons-re.txt'), `/(${[...names].map(n => n.includes('[^/]') ? n : esc(n)).join('|')})\\.uasset$`);
        try { await mm('tex', ['@' + W('sprite-icons-re.txt'), iconsOut], { env: { TEX_SIZE: '144' }, label: 'tex' }); } catch (e) { log('sprite icons: ' + e.message); }
        await runNode('build-sprites.cjs', args, env);
      }
      const sp = JSON.parse(await fsp.readFile(O('sprites', 'sprites.json'), 'utf8'));
      if (!SANITY.sprites(sp)) throw new Error('sprites output looks wrong (too few sprites), keeping the previous data');
      // which variant each mastery step rewards, for reading an account's mastery tokens (best effort: the step stays ok without it)
      try {
        const qd = (await mm('find', ['QuestDisplayData_quest_s\\d+_spritemastery_[a-z0-9]+(_\\d+)?\\.uasset$'], { label: 'find' })).split('\n').map(x => x.trim()).filter(Boolean);
        if (qd.length) {
          await mm('json', qd, { stdoutTo: W('mastery-dump.json'), label: 'json' });
          sp.mastery = masteryMap(splitDump(await fsp.readFile(W('mastery-dump.json'), 'utf8')), sp);
          await fsp.writeFile(O('sprites', 'sprites.json'), JSON.stringify(sp));
          log(`mastery: ${Object.keys(sp.mastery).length} chains mapped to variants`);
        }
      } catch (e) { if (e.message === 'CANCELLED') throw e; log('mastery map skipped: ' + e.message); }
      okStep('sprites', { sprites: sp.counts.sprites, variants: sp.counts.variants, live: sp.counts.live, newIcons: names.size, mastery: Object.keys(sp.mastery || {}).length });
    } catch (e) { if (e.message === 'CANCELLED') throw e; stepFail('sprites', e); }
  }

  // ---- Infinite: the weapon definitions and their Legendary twins, the items the loot packages reference, then the builder
  if (steps.includes('infinite')) {
    try {
      if (dumpError) throw dumpError;
      progress({ step: 'infinite', pct: 70, text: 'Reading the Infinite weapons' });
      const bc = Object.fromEntries(Object.entries(dumpSections).filter(([p]) => groupOf(p) === 'bc').map(([p, t]) => [p, parseSection(t)]));
      const lootPkgPath = Object.keys(bc).find(p => /DT_BrightCalm_ExoticLootPackage\.uasset$/.test(p));
      const rows = ((bc[lootPkgPath] || []).find(e => e && e.Rows) || {}).Rows || {};
      const pkgNames = new Set(Object.values(rows).map(r => (r.ItemDefinition?.AssetPathName || '').split('/').pop().split('.')[0]).filter(Boolean));
      // items Epic's live hotfix puts in those packages (the Infinite Anchor in the locked chests) need their names too
      for (const [k, v] of Object.entries(require('./hotfix.cjs').readHotfix([path.join(o.out, 'updates', 'state.json')]).rows)) if (/DT_BrightCalm_ExoticLootPackage\|[^|]+\|ItemDefinition$/.test(k)) { const n = String(v).split('/').pop().split('.')[0]; if (n && n !== 'None') pkgNames.add(n); }
      const widNames = (by.wids || []).map(p => path.basename(p, '.uasset'));
      // every item an Infinite level hands out, wherever it lives (Winterfest's Icicle Crossbow sits outside the usual folder)
      const modPath = Object.keys(bc).find(p => /BrightCalmGameplay_WorldModifierItems\.uasset$/.test(p));
      const levelItems = Object.values(((bc[modPath] || []).find(e => e && e.Rows) || {}).Rows || {}).map(r => r.ItemDefinitionId?.PrimaryAssetName).filter(n => /^(WID|AGID)_/.test(n || ''));
      const allWids = [...new Set([...widNames, ...levelItems])];
      const twins = allWids.map(n => n.replace(/_X_mark$|_X_EMP$|_EX$|_IX$|_X$/, '_SR'));
      const extraNames = [...new Set([...pkgNames, ...twins, ...levelItems, 'AGID_SuingClock_X', 'AGID_SuingClock_SR'])].filter(n => !widNames.includes(n));
      await fsp.writeFile(W('infinite-re.txt'), `/(${extraNames.map(esc).join('|')})\\.uasset$`);
      const extraPaths = (await mm('find', ['@' + W('infinite-re.txt')], { label: 'find' })).split('\n').map(s => s.trim()).filter(p => p && !/\/L10N\//.test(p));
      // one file per name: the core FortniteGame/Content copy first, then any plugin copy
      const chosen = new Map(); for (const p of extraPaths) { const n = path.basename(p, '.uasset'); if (!chosen.has(n) || (!chosen.get(n).startsWith('FortniteGame/Content/') && p.startsWith('FortniteGame/Content/'))) chosen.set(n, p); }
      await fsp.writeFile(W('infinite-list.txt'), [...(by.wids || []), ...chosen.values()].join('\n'));
      await mm('json', ['@' + W('infinite-list.txt')], { stdoutTo: W('dump', 'wids-all.json'), label: 'json' });
      const all = splitDump(await fsp.readFile(W('dump', 'wids-all.json'), 'utf8'));
      const isWid = (p) => (by.wids || []).includes(p) || [...twins, ...levelItems].some(t => p.endsWith('/' + t + '.uasset')) || /AGID_SuingClock/.test(p);
      await fsp.writeFile(W('dump', 'wids.json'), joinDump(Object.fromEntries(Object.entries(all).filter(([p]) => isWid(p)))));
      await fsp.writeFile(W('dump', 'pkgitems.json'), joinDump(Object.fromEntries(Object.entries(all).filter(([p]) => !isWid(p)))));
      // the stat tables those items point at, beyond the two read up front (Winterfest's crossbow has its own table)
      const statNames = new Set(); for (const t of Object.values(all)) for (const m of String(t).matchAll(/"WeaponStatHandle":\s*\{\s*"DataTable":\s*\{[^}]*?"ObjectPath":\s*"([^"]+?)\.\d+"/g)) statNames.add(m[1].split('/').pop());
      for (const known of ['TurtlePecanRangedWeapons', 'AthenaRangedWeapons']) statNames.delete(known);
      try {
        await fsp.rm(W('dump', 'stats-extra.json'), { force: true });
        if (statNames.size) {
          const statPaths = (await mm('find', [`/(${[...statNames].map(esc).join('|')})\\.uasset$`], { label: 'find' })).split('\n').map(x => x.trim()).filter(p => p && !/\/L10N\//.test(p));
          if (statPaths.length) await mm('json', statPaths, { stdoutTo: W('dump', 'stats-extra.json'), label: 'json' });
        }
      } catch (e) { if (e.message === 'CANCELLED') throw e; log('extra stat tables: ' + e.message); }
      // the reward tracks (Season tab, Infinite): the newest season's progression-track quests and bundles, then every
      // reward they name and, for style tokens, the cosmetic the style belongs to (best effort: Infinite stays ok without)
      try {
        for (const f of ['tracks.json', 'track-items.json']) await fsp.rm(W('dump', f), { force: true });
        const tp = (await mm('find', ['/BattlePassS\\d+_ProgressionTrack/Content/Items/(QuestItems|QuestBundles)/.*\\.uasset$'], { label: 'find' })).split('\n').map(x => x.trim()).filter(p => p && !/\/L10N\//.test(p));
        const season = Math.max(0, ...tp.map(p => +(/BattlePassS(\d+)_/.exec(p) || [])[1] || 0));
        const mine = tp.filter(p => p.includes(`/BattlePassS${season}_ProgressionTrack/`));
        if (mine.length) {
          await mm('json', mine, { stdoutTo: W('dump', 'tracks.json'), label: 'json' });
          const named = (text, re) => [...String(text).matchAll(re)].map(m => m[1].split('/').pop().split('.')[0]);
          const first = named(await fsp.readFile(W('dump', 'tracks.json'), 'utf8'), /"(?:ItemDefinition|CosmeticDefinition|VariantTokenDefinition)":\s*\{\s*"AssetPathName":\s*"([^"]+)"/g);
          const findPaths = async (names) => names.length ? (await mm('find', [`/(${[...new Set(names)].map(esc).join('|')})\\.uasset$`], { label: 'find' })).split('\n').map(x => x.trim()).filter(p => p && !/\/L10N\//.test(p)) : [];
          let paths = await findPaths(first);
          if (paths.length) {
            await mm('json', paths, { stdoutTo: W('dump', 'track-items.json'), label: 'json' });
            const owners = named(await fsp.readFile(W('dump', 'track-items.json'), 'utf8'), /"cosmetic_item":\s*\{\s*"ObjectName":\s*"[^"]*",\s*"ObjectPath":\s*"([^"]+)"/g).filter(n => !first.includes(n));
            if (owners.length) { paths = [...paths, ...await findPaths(owners)]; await mm('json', paths, { stdoutTo: W('dump', 'track-items.json'), label: 'json' }); }
          }
          log(`reward tracks: season ${season}, ${mine.length} quests and bundles, ${paths.length} rewards`);
        }
      } catch (e) { if (e.message === 'CANCELLED') throw e; log('reward tracks skipped: ' + e.message); }
      progress({ step: 'infinite', pct: 78, text: 'Building the Infinite dataset' });
      await copyDir(B('infinite', 'icons'), W('icons', 'infinite'), f => f.endsWith('.png'));
      await fsp.mkdir(O('infinite'), { recursive: true });
      const needFile = W('infinite-icons-needed.txt'), ienv = { INFINITE_ICONS_NEEDED: needFile };
      await runNode('build-infinite.cjs', [W('dump'), W('icons', 'infinite')], ienv);
      // a new update's Infinite items bring their own pictures: export them at 128 px, then build again so they're used
      const need = fs.existsSync(needFile) ? fs.readFileSync(needFile, 'utf8').split('\n').map(s => s.trim()).filter(Boolean) : [];
      if (need.length) {
        try {
          await mm('tex', [`/(${need.map(esc).join('|')})\\.uasset$`, W('icons', 'infinite')], { env: { TEX_SIZE: '128' }, label: 'tex' });
          await copyDir(W('icons', 'infinite'), O('infinite', 'icons'), f => need.some(n => f === n + '.png'));
          await runNode('build-infinite.cjs', [W('dump'), W('icons', 'infinite')], ienv);
        } catch (e) { if (e.message === 'CANCELLED') throw e; log('Infinite icons: ' + e.message); }
      }
      const inf = JSON.parse(await fsp.readFile(O('infinite', 'infinite.json'), 'utf8'));
      if (!SANITY.infinite(inf)) throw new Error('Infinite output looks wrong (too few weapons or levels), keeping the previous data');
      okStep('infinite', { levels: inf.counts?.levels, weapons: inf.counts?.weapons });
    } catch (e) { if (e.message === 'CANCELLED') throw e; stepFail('infinite', e); }
  }

  // ---- updates: hotfix payloads the game cached, diffed against the tables; history continues from the bundled file
  if (steps.includes('updates')) {
    try {
      progress({ step: 'updates', pct: 84, text: 'Reading hotfixes and patch changes' });
      await fsp.mkdir(O('updates'), { recursive: true });
      if (!fs.existsSync(O('updates', 'updates.json'))) await copyDir(B('updates'), O('updates'), f => f.endsWith('.json'));
      const args = ['--game', o.game, '--aes', aesFile, '--actors', W('actors.jsonl')];
      if (fs.existsSync(W('actors.prev.jsonl'))) args.push('--prev-actors', W('actors.prev.jsonl'));
      if (o.ems) args.push('--ems', o.ems);
      await runNode('build-updates.cjs', args);
      const up = JSON.parse(await fsp.readFile(O('updates', 'updates.json'), 'utf8'));
      if (!SANITY.updates(up)) throw new Error('updates output looks wrong, keeping the previous data');
      okStep('updates', { entries: up.entries?.length || 0 });
    } catch (e) { if (e.message === 'CANCELLED') throw e; stepFail('updates', e); }
  }

  // ---- quests: names, goals and XP for the quests on the connected account (o.questIds), read from their definitions
  if (steps.includes('quests') && (o.questIds || []).length) {
    try {
      progress({ step: 'quests', pct: 92, text: 'Reading your quests' });
      const ids = [...new Set(o.questIds.map(x => String(x).toLowerCase()))].filter(x => /^[a-z0-9_]+$/.test(x));
      const reFile = W('quest-re.txt');
      await fsp.writeFile(reFile, '/(' + ids.join('|') + ')\\.uasset$');
      const paths = (await mm('find', ['@' + reFile], { label: 'find' })).split('\n').map(x => x.trim()).filter(Boolean).filter(p => !/\/L10N\//i.test(p));
      const want = new Set(ids), byName = new Map();
      for (const p of paths) { const n = p.split('/').pop().replace(/\.uasset$/i, '').toLowerCase(); if (want.has(n) && !byName.has(n)) byName.set(n, p); }
      log(`quests: ${byName.size} of ${ids.length} definitions found`);
      const quests = {};
      const list = [...byName.values()];
      for (let i = 0; i < list.length; i += 150) {
        const part = W('quests-' + i + '.json');
        await mm('json', list.slice(i, i + 150), { stdoutTo: part, label: 'json' });
        Object.assign(quests, parseQuestDump(splitDump(await fsp.readFile(part, 'utf8'))));
      }
      const named = Object.values(quests).filter(q => q.name).length;
      if (!named) throw new Error('no quest definitions could be read');
      await fsp.mkdir(O('quests'), { recursive: true });
      await fsp.writeFile(O('quests', 'names.json'), JSON.stringify({ build: manifest.installed || manifest.build, generated: new Date().toISOString(), quests }));
      okStep('quests', { asked: ids.length, found: byName.size, named });
    } catch (e) { if (e.message === 'CANCELLED') throw e; stepFail('quests', e); }
  }

  o.signal?.removeEventListener('abort', onAbort);
  manifest.appVersion = o.appVersion || null;
  manifest.finished = new Date().toISOString(); manifest.seconds = Math.round((Date.now() - t0) / 1000);
  manifest.ok = Object.values(manifest.steps).some(s => s.ok);
  await fsp.writeFile(O('manifest.json'), JSON.stringify(manifest, null, 2));
  progress({ step: 'done', pct: 100, text: manifest.ok ? 'Done' : 'Nothing could be built' });
  log(`finished in ${manifest.seconds}s: ${JSON.stringify(manifest.steps)}`);
  return manifest;
}

module.exports = { run, FIND_RE, GROUPS, SANITY, splitDump, parseQuestDump, masteryMap };

if (require.main === module) {
  const a = process.argv.slice(2); const opt = (n, d) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
  const root = path.resolve(__dirname, '..', '..');
  run({
    game: opt('--game', process.env.POLARIS_GAME || 'C:/Epic Games/Fortnite'), out: path.resolve(opt('--out', 'mined-out')), work: path.resolve(opt('--work', 'mined-work')),
    mm: opt('--mm', path.join(__dirname, 'publish', 'mapmine.exe')), bundled: opt('--bundled', path.join(root, 'data')), usmapFallback: path.join(__dirname, 'publish', 'fortnite.usmap'),
    steps: opt('--steps', 'map,sprites,infinite,updates').split(','), log: (l) => console.log(l), progress: (p) => console.log(`-- ${p.step} ${p.pct ?? ''} ${p.text || ''}${p.sub != null ? ' ' + Math.round(p.sub * 100) + '%' : ''}`),
  }).then(m => { console.log(JSON.stringify(m.steps)); process.exit(m.ok ? 0 : 1); }, e => { console.error('pipeline failed:', e.message); process.exit(1); });
}
