// The starter Pokémon, server-side. The client used to build it itself (shiny roll included) and
// could do so as often as it liked. The server now builds the one Oak offered, once: only for an
// account with no starter on record and no Pokémon at all.
// Not checked: that the player has talked to Oak, or is in his lab. Pure: the caller persists.
import { KANTO_STARTERS, STARTER_LEVEL } from "@pn/shared";
import { projectInventory } from "./inventory.js";
import { buildCaughtMon, srvMoveSlot, type SrvMon } from "./progression.js";

const SHINY_RATE = 1024; // twin of the client's (pokedata.ts)

export function pickStarter(blob: unknown, key: string, ctx: { catcher?: string; rnd?: () => number } = {}):
  { patch: Record<string, unknown>; mon: SrvMon; shiny: boolean } | { error: string } {
  const choice = KANTO_STARTERS.find((s) => s.key === key);
  if (!choice) return { error: "Professor Oak isn't offering that one." };
  const inv = projectInventory(blob);
  if ((blob as { hasStarter?: unknown } | null)?.hasStarter === true || inv.party.length || inv.storage.length)
    return { error: "You already have your Pokémon." };
  const shiny = false; // the original's guide: "Starters from oak cannot be shiny"
  const mon = buildCaughtMon(choice.key, STARTER_LEVEL, shiny, ctx.catcher ?? "");
  if (!mon) return { error: "That Pokémon can't be delivered." };
  // Its signature move (Charmander → Crunch, …): keep at most four, dropping the earliest.
  if (!mon.moves.some((m) => m.id === choice.move)) {
    mon.moves.push(srvMoveSlot(choice.move));
    while (mon.moves.length > 4) mon.moves.shift();
  }
  return { patch: { party: [mon], hasStarter: true }, mon, shiny };
}
