// Public trainer profile shown on the website (pokeplay.fun/profile).
//
// Builds a SAFE, read-only view of a save blob. Deliberately an allow-list, not
// a blob dump: the save carries things a profile has no business exposing (bag,
// PC box, item box, story flags, heal/last position, admin overrides), and a
// leaked position or inventory is a griefing vector.
import { getSave } from "./saves.js";

// Level curve for the Fishing/Mining trainer levels. MUST stay identical to the
// client's trainerLevelInfo() in client/src/state.ts (halved `L³ + 40` table).
const MAX_TRAINER_LEVEL = 100;
export function trainerLevel(xp: number): number {
  let level = 1;
  let rem = Math.max(0, Math.floor(xp || 0));
  while (level < MAX_TRAINER_LEVEL) {
    const need = Math.round((level ** 3 + 40) / 2);
    if (rem < need) return level;
    rem -= need;
    level++;
  }
  return MAX_TRAINER_LEVEL;
}

/** Species count in the Pokédex (dex data ships 898 species). */
export const DEX_TOTAL = 898;

export interface ProfileSummary {
  name: string | null;
  trainerId: number | null;
  createdAt: string | null;
  money: number;
  badges: string[];
  seen: number;
  caught: number;
  dexTotal: number;
  fishingLevel: number;
  miningLevel: number;
  achievements: number;
  expTotal: number;
  party: { species: string; name: string; level: number; shiny: boolean }[];
}

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The public profile for a wallet, or null if that wallet has no save yet. */
export function profileSummary(wallet?: string): ProfileSummary | null {
  const blob = getSave(wallet) as Record<string, any> | null;
  if (!blob) return null;

  const party = Array.isArray(blob.party) ? blob.party : [];

  return {
    name: typeof blob.name === "string" ? blob.name : null,
    trainerId: typeof blob.trainerId === "number" ? blob.trainerId : null,
    createdAt: typeof blob.createdAt === "string" ? blob.createdAt : null,
    money: num(blob.money),
    badges: [...new Set(arr(blob.badges))],
    seen: arr(blob.seen).length,
    caught: arr(blob.caught).length,
    dexTotal: DEX_TOTAL,
    fishingLevel: trainerLevel(num(blob.fishingXp)),
    miningLevel: trainerLevel(num(blob.miningXp)),
    achievements: Array.isArray(blob.achievementsClaimed) ? blob.achievementsClaimed.length : 0,
    expTotal: num(blob.expTotal),
    party: party.slice(0, 6).map((m: any) => ({
      species: String(m?.species ?? ""),
      name: String(m?.name ?? m?.species ?? ""),
      level: num(m?.level),
      shiny: !!m?.shiny,
    })),
  };
}
