// Quest rewards Epic changes after an update. The game files say what each quest gives, but Epic can swap rewards later
// through the hotfix config the game downloads at startup (cloudstorage DefaultGame.ini, +HotfixedQuestData lines): in
// v44.10 it reordered the Infinite win-streak track that way, so the files alone showed the wrong order. This reads
// those lines with Polaris's own Epic login (players.ts) and serves them, public and the same for everyone:
//   GET /v1/live/quests -> { at, changed, quests: { <quest id>: { rewards: [{ kind, id, count? }] } } }
// The file list is checked every 10 minutes; the file (~750 KB) is downloaded only when its hash changes, and the result
// is written only when the quest changes do (Cloudflare's free plan allows about 1,000 writes a day).
import { token, type PcEnv } from './players.ts';

const CLOUD = 'https://fortnite-public-service-prod11.ol.epicgames.com/fortnite/api/cloudstorage/system';
export type Reward = { kind: 'style' | 'cosmetic' | 'item'; id: string; count?: number };
export type QuestFixes = Record<string, { rewards: Reward[] }>;
type Stored = { at: string; changed: string; hash: string; quests: QuestFixes };

const nameOf = (p: unknown) => String(p || '').split('/').pop()!.split('.')[0];
// every reward entry in one hotfix: any object holding a *Definition path; its key says what kind it is
function rewardsIn(node: any, out: Reward[] = []): Reward[] {
  if (Array.isArray(node)) { for (const x of node) rewardsIn(x, out); return out; }
  if (!node || typeof node !== 'object') return out;
  for (const [k, v] of Object.entries(node)) {
    if (typeof v === 'string' && /definition$/i.test(k) && v.startsWith('/') && v !== 'None') {
      const kind: Reward['kind'] = /variantToken/i.test(k) ? 'style' : /cosmetic/i.test(k) ? 'cosmetic' : 'item';
      const count = Number(node.itemCount ?? node.quantity ?? node.ItemCount) || undefined;
      out.push(count && kind === 'item' ? { kind, id: nameOf(v), count } : { kind, id: nameOf(v) });
    } else if (v && typeof v === 'object' && !/displayExtensions|editorOnly/i.test(k)) rewardsIn(v, out);
  }
  return out;
}
export function questFixes(ini: string): QuestFixes {
  const out: QuestFixes = {};
  for (const line of ini.split(/\r?\n/)) {
    if (!line.startsWith('+HotfixedQuestData=')) continue;
    const f: Record<string, string> = {};
    for (const m of line.matchAll(/(\w+)="((?:[^"\\]|\\.)*)"/g)) f[m[1]] = m[2].replace(/\\(.)/g, '$1');
    const id = (f.QuestTemplateId || '').split(':')[1]?.toLowerCase();
    if (!id || !/^[a-z0-9_]{3,120}$/.test(id) || !f.QuestHotfixSyntax) continue;
    let j: any; try { j = JSON.parse(f.QuestHotfixSyntax); } catch { continue; }
    const comps = (j.QuestComponentsToApply || []).filter((c: any) => /Rewards$/.test(c?.Type || ''));
    if (!comps.length) continue;
    out[id] = { rewards: rewardsIn(comps.map((c: any) => c.Data)) };
  }
  return out;
}

export async function refresh(env: PcEnv, now = Date.now()): Promise<'same' | 'updated'> {
  const { token: t } = await token(env);
  const h = { Authorization: `bearer ${t}`, 'User-Agent': 'polaris-api' };
  const list = await fetch(CLOUD, { headers: h, signal: AbortSignal.timeout(15000) });
  if (!list.ok) throw new Error('cloudstorage ' + list.status);
  const f = ((await list.json()) as any[]).find((x) => x?.filename === 'DefaultGame.ini');
  if (!f?.uniqueFilename) throw new Error('no DefaultGame.ini');
  let have: Stored | null = null; try { have = JSON.parse((await env.LIMITS.get('live:quests')) || 'null'); } catch { /* none */ }
  if (have && have.hash === f.hash) return 'same';
  const r = await fetch(`${CLOUD}/${encodeURIComponent(f.uniqueFilename)}`, { headers: h, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('DefaultGame.ini ' + r.status);
  const quests = questFixes(await r.text());
  const same = have && JSON.stringify(have.quests) === JSON.stringify(quests);
  // a new file with the same quest changes: remember its hash only (so it isn't downloaded again), same date
  await env.LIMITS.put('live:quests', JSON.stringify({ at: new Date(now).toISOString(), changed: same ? have!.changed : new Date(now).toISOString(), hash: f.hash, quests }), { expirationTtl: 30 * 86400 });
  return same ? 'same' : 'updated';
}
export async function read(env: PcEnv): Promise<Stored | null> { const v = await env.LIMITS.get('live:quests'); return v ? JSON.parse(v) : null; }
