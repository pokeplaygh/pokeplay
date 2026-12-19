// Authoritative inventory store — STAGE 3f slice ②.
//
// The IO layer between the per-wallet save blob and the pure intent runner: read the
// 4 server-owned fields (party/bag/storage/itemBox) out of the blob into an Inventory,
// back-fill uids on first load (the one-time migration), run an intent, and persist the
// 4 fields back MERGE-SAFE (updateSave preserves every other field — name/money/caught/
// badges/lastPos/appearance/…). This is the only place the cluster's authoritative state
// is read or written. (Keep IO here; the validation logic lives in intents.ts so it tests
// without the saves store.)
import { getSave, updateSave } from "./saves.js";
import { ensureUids } from "./uid.js";
import { type Inventory, projectInventory } from "./inventory.js";
import { runIntent, type Intent, type IntentOutcome } from "./intents.js";

const readInventory = (wallet: string): Inventory => projectInventory(getSave(wallet));

/** Write the 4 server-owned fields back, whole, merge-safe (no other field touched). */
export function persistInventory(wallet: string, inv: Inventory): void {
  updateSave(wallet, { party: inv.party, bag: inv.bag, storage: inv.storage, itemBox: inv.itemBox });
}

/** Load a wallet's authoritative inventory, back-filling uids on the first server-
 *  authoritative load (idempotent migration; persists only if it actually stamped any). */
export function getInventory(wallet: string): Inventory {
  const inv = readInventory(wallet);
  const mons = [...inv.party, ...inv.storage, ...inv.itemBox.pokemon];
  const needed = mons.some((m) => !m.uid);
  ensureUids(mons);
  if (needed) persistInventory(wallet, inv); // one-time uid back-fill write
  return inv;
}

/** Validate + apply an intent to a wallet's authoritative inventory, persisting on
 *  success. Returns the outcome (the caller pushes the new state + handles side data
 *  like `evolvedTo` → Pokédex). */
export function applyIntent(wallet: string | undefined, intent: Intent): IntentOutcome {
  if (!wallet) return { ok: false, message: "No account.", changed: false };
  const inv = getInventory(wallet);
  const out = runIntent(inv, intent);
  if (out.changed) persistInventory(wallet, inv);
  return out;
}
