// Fossil revival, server-side. The client used to take 100 shards from its own bag and build the
// Pokémon itself, shiny roll included. The server now takes the shards from the STORED bag, rolls,
// builds the Pokémon and stores it, and sets the flag the Archaeologist achievement reads.
// Not checked: that the player is at the Fossils Expert. Pure: the caller persists the patch.
import { FOSSIL_FLAG, FOSSIL_LEVEL, FOSSIL_REVIVE, FOSSIL_SHARDS_NEEDED } from "@pn/shared";
import { addMonToParty } from "./box.js";
import { dexSpecies } from "./gamedata.js";
import { projectInventory, takeItems } from "./inventory.js";
import { syncNatureOf } from "./sync.js";
import { buildCaughtMon, type SrvMon } from "./progression.js";

// Twins of the client's values (pokedata.ts SHINY_RATE; abilities.ts syncNature).
const SHINY_RATE = 1024;
const SYNC_CHANCE = 0.26;

export interface ReviveDone { patch: Record<string, unknown>; shard: string; mon: SrvMon; shiny: boolean; toStorage: boolean; }

export function reviveFossil(blob: unknown, shard: string, ctx: { catcher?: string; rnd?: () => number } = {}): ReviveDone | { error: string } {
  const species = Object.prototype.hasOwnProperty.call(FOSSIL_REVIVE, shard) ? FOSSIL_REVIVE[shard] : undefined;
  if (!species) return { error: "That isn't a fossil shard." };
  const rnd = ctx.rnd ?? Math.random;
  const inv = structuredClone(projectInventory(blob));
  if (!takeItems(inv.bag, shard, FOSSIL_SHARDS_NEEDED)) return { error: `You need ${FOSSIL_SHARDS_NEEDED} ${shard}.` };
  const shiny = rnd() < 1 / SHINY_RATE;
  // Synchronize: a living lead with it can pass its nature on.
  const lead = inv.party[0];
  const syncFrom = syncNatureOf(inv.party as any); // the lead, or a Synchronize Stone holder
  const nature = syncFrom && rnd() < SYNC_CHANCE ? syncFrom : undefined;
  const mon = buildCaughtMon(species, FOSSIL_LEVEL, shiny, ctx.catcher ?? "", undefined, { nature });
  if (!mon) return { error: "The DNA couldn't be extracted." };
  const toStorage = addMonToParty(inv.party, inv.storage, mon).to === "box";
  const stored = (blob as { flags?: unknown } | null)?.flags;
  const flags = Array.isArray(stored) ? stored.filter((f): f is string => typeof f === "string") : [];
  return {
    patch: { bag: inv.bag, party: inv.party, storage: inv.storage, flags: flags.includes(FOSSIL_FLAG) ? flags : [...flags, FOSSIL_FLAG] },
    shard, mon, shiny, toStorage,
  };
}
