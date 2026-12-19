// Synchronize outside battle: whose nature a wild, bought, boxed or revived Pokemon may take.
// The original's guide: the Pokemon with the ability must be "alive and your lead", and "You can
// lead with another Pokemon if your Synchronize Pokemon is in your team and is holding a
// Synchronize Stone" (20,000 Tower Tokens at the Battle Tower Shop).
import { dexSpecies } from "./gamedata.js";

export const SYNC_STONE = "Synchronize Stone";
interface SyncMon { species: string; ability?: string; nature?: string; hp?: number; heldItem?: string; item?: string; }

const syncs = (m: SyncMon | undefined): m is SyncMon =>
  !!m && (m.hp ?? 1) > 0 && !!m.nature && (m.ability || (dexSpecies(m.species) as any)?.abilities?.["0"]) === "Synchronize";

/** The nature Synchronize would pass on, or undefined when nobody in the party can. */
export function syncNatureOf(party: (SyncMon | undefined)[] | undefined): string | undefined {
  const p = party ?? [];
  if (syncs(p[0])) return p[0].nature;
  return p.find((m) => syncs(m) && (m.heldItem ?? m.item) === SYNC_STONE)?.nature;
}
