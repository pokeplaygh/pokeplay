// What the server does to an inventory because it is the one keeping it (PP_OWN, see shadow.ts):
// the team a battle is fought with, and the tidying the client used to do to its own save on load.
import type { Inventory } from "./inventory.js";
import { recalcMaxHp, type SrvMon } from "./progression.js";

/** The level every Pokémon wears in the Battle Tower (client battle-ui foe.flatLevel). */
export const TOWER_PARTY_LEVEL = 100;

/** A stored Pokémon dressed for the tower: Lv100, its HP bar recomputed there, full unless fainted
 *  (exactly what the client shows). SERVER-SIDE since the audit of 2026-12-08: these came from the
 *  client, so a Lv9999 team cleared every floor. */
function towerDress(m: SrvMon): { level: number; hp: number; maxHp: number; status: string } {
  const at100 = { ...m, level: TOWER_PARTY_LEVEL, ivs: { ...m.ivs }, evs: { ...m.evs } } as SrvMon;
  recalcMaxHp(at100);
  return { level: TOWER_PARTY_LEVEL, hp: m.hp > 0 ? at100.maxHp : 0, maxHp: at100.maxHp, status: "" };
}
import type { InMon } from "./server-battle.js";

/** The team a battle is fought with, once the server owns the party: the STORED Pokémon, in the
 *  stored order. The client still says who it is sending, and that has to be the same team, or
 *  null comes back and there is no battle. `flat` is the Battle Tower, where every Pokémon wears
 *  Lv100 and a recomputed HP bar: those two stay the client's, everything else is still stored. */
export function ownedBattleParty(sent: InMon[] | undefined, stored: SrvMon[], flat: boolean): InMon[] | null {
  if (!Array.isArray(sent) || !sent.length || sent.length !== stored.length) return null;
  const out: InMon[] = [];
  for (let i = 0; i < stored.length; i++) {
    const s = sent[i], m = stored[i];
    if (!s || String(s.species).toLowerCase() !== m.species) return null;
    if (!flat && (s.level | 0) !== m.level) return null;
    out.push({
      ...s,
      species: m.species, name: m.name, shiny: m.shiny,
      moves: m.moves.map((mv) => ({ ...mv })),
      ivs: m.ivs, evs: m.evs, nature: m.nature, ability: m.ability, item: m.heldItem, happiness: m.happiness,
      ...(flat ? towerDress(m) : { level: m.level, hp: m.hp, maxHp: m.maxHp, status: m.status ?? "" }),
    });
  }
  return out;
}

const OLD_SASH = "Focus Sash (Permanent)";
const isBerry = (n: string) => /Berry|Berries/.test(n);
const BIRDS = ["Articuno", "Zapdos", "Moltres"];

/** The load-time migrations of the client's state.ts applyPlayer, done to the stored inventory.
 *  The client still runs its own; when the server keeps the inventory they have to have happened
 *  here too, or the client's tidied copy reads as a mismatch and is put back. True if anything moved. */
export function migrateInventory(inv: Inventory, splitSash = false): boolean {
  let changed = false;
  const rename = (from: string, to: string) => {
    if (inv.bag[from]) { inv.bag[to] = (inv.bag[to] ?? 0) + inv.bag[from]; delete inv.bag[from]; changed = true; }
    for (const mon of [...inv.party, ...inv.storage, ...inv.itemBox.pokemon]) if (mon?.heldItem === from) { mon.heldItem = to; changed = true; }
    for (const row of inv.itemBox.items) if (row.name === from) { row.name = to; changed = true; }
  };
  // The two Focus Sashes are two again, as in the original: "Focus Sash" (500 Casino tokens) is used
  // up when it works, "Focus Sash (Permanent)" (50,000) is not. While they were one item, every
  // sash was the lasting one and cost 50,000, so a save's sashes from that time become Permanent.
  // Once per save (`splitSash`: the save has no `sashSplit` mark yet).
  if (splitSash) rename("Focus Sash", OLD_SASH);
  // Berries were removed from the game: out of the bag, and off any Pokémon holding one.
  for (const name of Object.keys(inv.bag)) if (isBerry(name)) { delete inv.bag[name]; changed = true; }
  for (const mon of [...inv.party, ...inv.storage]) if (mon?.heldItem && isBerry(mon.heldItem)) { mon.heldItem = undefined; changed = true; }
  // The two tiers of Kanto-bird feather became one.
  for (const bird of BIRDS) rename(`Feather of ${bird} (Enhanced)`, `Feather of ${bird}`);
  return changed;
}
