// Match Review's coach: POST /v1/review. The app sends one match as numbers and known names (read from the replay on
// the player's PC, main/replays.cjs) plus the player's recent averages; this reviews it the way an FNCS pro would.
// The request carries no free text: every field is a number, a boolean, or one of a fixed set of words, and place
// names must look like place names, so there is nothing to smuggle instructions in. Nothing is stored.
import Anthropic from '@anthropic-ai/sdk';
import { MODEL } from './assistant.ts';
import type { Usage } from './guard.ts';

const CAUSES = new Set(['Storm', 'Fall damage', 'Pistol', 'Shotgun', 'Rifle', 'SMG', 'Sniper', 'Sniper (no scope)', 'Melee', 'Infinity Blade', 'Grenade', 'C4', 'Grenade launcher', 'Rocket launcher', 'Minigun', 'Bow', 'Trap', 'Bled out', 'Banned', 'Removed from the game', 'Dive bomb', 'Ranged', 'Vehicle', 'Shopping cart', 'ATK', 'Quadcrasher', 'Biplane', 'Biplane gun', 'LMG', 'Gas grenade', 'The map', 'Fell out of the world', 'Under the map', 'Turret', 'Ship cannon', 'Cube', 'Balloon', 'Storm surge', 'Lava', 'Fiend', 'Elite fiend', 'Ranged fiend', 'Brute', 'Elite brute', 'Mega brute', 'Spectating', 'Logged out', 'Switched teams', 'Won the match', 'Other']);
const KINDS = new Set(['kill', 'knock', 'knocked', 'died']);
const PLACE = /^(?=.{2,32}$)[A-Za-z0-9'&-]+( [A-Za-z0-9'&-]+){0,3}$/; // a place name: up to four words, no sentences

export type Fight = { t: number; kind: string; cause: string; place?: string; bot?: boolean; x?: number; y?: number };
export type Past = { placement: number | null; players: number | null; elims: number; damage: number; taken: number; accuracy: number; survived: number; length: number };
export type Match = {
  builds: boolean; placement: number | null; players: number | null; length: number; out: number | null;
  stats: { accuracy: number; assists: number; eliminations: number; damage: number; taken: number; builds: number; gathered: number; used: number; travelled: number; revives: number } | null;
  fights: Fight[]; left: [number, number][]; lobbyElims: number; history: Past[];
};

const n = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const int = (v: unknown, lo: number, hi: number) => { const x = n(v, lo, hi); return x == null ? null : Math.round(x); };

// Takes what the app sent and keeps only what fits; returns a reason when the match itself is unusable
export function readMatch(raw: unknown): Match | string {
  if (!raw || typeof raw !== 'object') return 'no match';
  const m = raw as Record<string, any>;
  const length = int(m.length, 30, 7200); if (length == null) return 'length';
  const s = m.stats && typeof m.stats === 'object' ? m.stats : null;
  const stats = s ? {
    accuracy: n(s.accuracy, 0, 1) ?? 0, assists: int(s.assists, 0, 500) ?? 0, eliminations: int(s.eliminations, 0, 500) ?? 0,
    damage: int(s.damage, 0, 200000) ?? 0, taken: int(s.taken, 0, 200000) ?? 0, builds: int(s.builds, 0, 2000000) ?? 0,
    gathered: int(s.gathered, 0, 2000000) ?? 0, used: int(s.used, 0, 2000000) ?? 0, travelled: int(s.travelled, 0, 1000) ?? 0, revives: int(s.revives, 0, 200) ?? 0,
  } : null;
  const fights: Fight[] = [];
  for (const f of Array.isArray(m.fights) ? m.fights.slice(0, 80) : []) {
    const t = int(f?.t, 0, 7200); if (t == null || !KINDS.has(f.kind) || !CAUSES.has(f.cause)) continue;
    const x = int(f.x, -2000, 2000), y = int(f.y, -2000, 2000);
    fights.push({ t, kind: f.kind, cause: f.cause, ...(typeof f.place === 'string' && PLACE.test(f.place) ? { place: f.place } : {}), ...(f.bot === true ? { bot: true } : {}), ...(x != null && y != null ? { x, y } : {}) });
  }
  const left: [number, number][] = [];
  for (const p of Array.isArray(m.left) ? m.left.slice(0, 40) : []) { const t = int(p?.[0], 0, 7200), k = int(p?.[1], 0, 150); if (t != null && k != null) left.push([t, k]); }
  const history: Past[] = [];
  for (const h of Array.isArray(m.history) ? m.history.slice(0, 20) : []) {
    history.push({ placement: int(h?.placement, 1, 150), players: int(h?.players, 1, 150), elims: int(h?.elims, 0, 500) ?? 0, damage: int(h?.damage, 0, 200000) ?? 0, taken: int(h?.taken, 0, 200000) ?? 0, accuracy: n(h?.accuracy, 0, 1) ?? 0, survived: int(h?.survived, 0, 7200) ?? 0, length: int(h?.length, 0, 7200) ?? 0 });
  }
  return {
    builds: m.builds === true, placement: int(m.placement, 1, 150), players: int(m.players, 1, 150), length, out: int(m.out, 0, 7200),
    stats, fights, left, lobbyElims: int(m.lobbyElims, 0, 1000) ?? 0, history,
  };
}

export const COACH = `You are a Fortnite coach who plays at FNCS level: you have qualified for FNCS grand finals, you VOD-review for a living, and you think the way top competitive players think. A player has asked you to review one of their Battle Royale matches. You get what their replay file records, as JSON. Review it like a pro reviewing a teammate's VOD: honest, specific, no hype, no filler.

How pros think about a match:
- Placement is the bigger half of a game. Surviving deep into the match with resources matters more than a fast elimination that costs you the game. A death in the first few minutes throws away the whole game, so judge the drop and the first fight hard.
- Every fight is a decision: was it worth taking, at that time, in that place? Fights taken while the lobby is still big invite third parties. After a fight, a pro resets (shield, heals, materials, position) before moving on.
- Damage dealt versus damage taken shows fight quality. Lots of damage and few eliminations means fights left unfinished or stolen. Taking far more than you deal means losing trades or being caught out.
- Rotations: moving early with a plan beats moving late through the storm. Lots of distance travelled with little damage can mean running around without a plan, or a clean rotate; read it with the rest.
- Endgame: when the players-left curve drops fast, the endgame is on. Late fights matter most for placement.
- Building games: materials gathered versus used shows whether they farmed enough and whether they actually built. Few materials used in a building match means they are not using their best tool. Damage to builds shows pressure on enemy cover. In a Zero Build match (builds: false), judge cover, positioning and movement instead and say nothing about building.
- Bots: if most of their eliminations were bots, say so plainly; it means the lobby was easy and the numbers flatter them.

What the data is, and isn't:
- t, out and length are seconds from the start of the match (the bus). "out" is when they were eliminated for good, if they were.
- fights: their own knocks and eliminations ("knock", "kill") and the times they were knocked or eliminated ("knocked", "died"), with the weapon type or cause, the nearest named place when known, whether the victim was a bot, and x, y in hundreds of metres from the island centre (positive x is east, positive y is south).
- left: how many players were still alive at points in the match. lobbyElims: eliminations in the whole lobby.
- history: their recent matches, newest first, for spotting patterns. survived is how long they lasted; placement 1 is a win.
- The replay does NOT record their path, loadout, storm timings, shield or heals, who they were fighting with, or whether the match was ranked. Never invent any of that. When something would need it, say what to check in the replay itself (Fortnite's Replays tab) instead.
- Don't quote "pro averages" or other numbers you aren't given. Compare them with themselves: this match against their history.

Write it like this, short (under 300 words), in plain words, using times like 4:35:
## The verdict
One or two sentences: how the game went and the one thing that decided it.
## What worked
Up to three bullets, each tied to something in the data.
## What cost you
Up to three bullets, each tied to a time or a number, with what a pro would have done instead.
## Next game
Three concrete things to do next match, specific enough to act on.
If their history shows a pattern (the same early death, the same weak stat), name it in What cost you.
If it was a Victory Royale, still find what to sharpen. Use "you". No emojis. Don't mention JSON or "the data".`;

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export async function reviewMatch(client: Anthropic, m: Match): Promise<{ text: string; usage: Usage[]; refused: boolean }> {
  // times as m:ss alongside the seconds, so the review can quote them without doing arithmetic
  const shown = { ...m, length_mmss: mmss(m.length), out_mmss: m.out == null ? null : mmss(m.out), fights: m.fights.map((f) => ({ ...f, at: mmss(f.t) })) };
  const msg = await client.messages.create({
    model: MODEL, max_tokens: 6000,
    system: [{ type: 'text', text: COACH, cache_control: { type: 'ephemeral' } }],
    output_config: { effort: 'high' },
    messages: [{ role: 'user', content: `My match:\n${JSON.stringify(shown)}` }],
  } as any) as Anthropic.Message;
  const text = (msg.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  return { text, usage: [msg.usage as Usage], refused: (msg.stop_reason as string) === 'refusal' || !text };
}
