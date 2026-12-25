// Shadow monitor — STAGE 3f slice ③/④ (the SHADOW phase of the shadow-first flip).
//
// While the client is still authoritative, the server keeps an in-memory copy of each
// wallet's inventory, seeded from the loaded blob and advanced by the SAME intents the
// client performs. On every client save it diffs its copy against what the client saved.
// A divergence = the server engine produced a different result than the client for some
// action — an engine parity bug to fix BEFORE we ever strip + trust the server. The
// shadow is monitoring ONLY: it is never persisted and never touches live data.
//
// Gated by env `PP_SHADOW` (default OFF) so it can be wired into the server while staying
// completely inert until we deliberately turn it on for a controlled shadow deploy.
import { runIntent, type Intent, type IntentOutcome } from "./intents.js";
import { type GrantResult, applyBattleGrants, type BattleOutcome } from "./battlegrants.js";
import { type Inventory, projectInventory, takeItems } from "./inventory.js";
import type { SrvMon } from "./progression.js";
import { addHappiness } from "./happiness.js";
import { addMonToParty } from "./box.js";

// THE CUTOVER, behind `PP_OWN` (default OFF). With it on there is no second copy: the functions
// below work on the STORED save itself, a client's save no longer carries party, bag, storage or
// Item Box (the room strips them), and a client that has drifted is sent the stored inventory to
// adopt instead of being followed. Everything the shadow phase proved about these functions
// agreeing with the client is what makes that safe.
export const ownsInventory = (): boolean => !!process.env.PP_OWN;
export const shadowEnabled = (): boolean => !!process.env.PP_SHADOW || ownsInventory();

/** Where the stored saves live. Handed in by the room, so this module (and its tests) never
 *  opens the save database itself. */
export interface InventoryStore { get(wallet: string): unknown; put(wallet: string, patch: Record<string, unknown>): void; }
let store: InventoryStore | null = null;
export function setInventoryStore(s: InventoryStore | null): void { store = s; }

const shadows = new Map<string, Inventory>();

/** The inventory these functions act on: the stored one when the server owns it, else the shadow. */
function invOf(wallet: string): Inventory | undefined {
  if (!ownsInventory()) return shadows.get(wallet);
  return store ? projectInventory(store.get(wallet)) : undefined;
}
/** After changing it. The shadow is only memory; the stored one has to be written back. */
function keep(wallet: string, inv: Inventory): void {
  if (ownsInventory()) store?.put(wallet, { party: inv.party, bag: inv.bag, storage: inv.storage, itemBox: inv.itemBox });
}
/** The stored inventory, for sending to a client that has to adopt it. */
export function ownedInventory(wallet: string | undefined): Inventory | null {
  return wallet && ownsInventory() ? invOf(wallet) ?? null : null;
}

// --- divergence diff (matched by uid; reports the specific differing fields) ----
/** Per-field differences between two Pokémon (for pinpointing a divergence). */
function fieldDiffs(a: SrvMon, b: SrvMon): string[] {
  const d: string[] = [];
  const cmp = (label: string, va: unknown, vb: unknown) => { if (JSON.stringify(va) !== JSON.stringify(vb)) d.push(`${label} ${JSON.stringify(va)}≠${JSON.stringify(vb)}`); };
  cmp("species", a.species, b.species); cmp("level", a.level, b.level); cmp("exp", a.exp, b.exp);
  cmp("hp", a.hp, b.hp); cmp("maxHp", a.maxHp, b.maxHp); cmp("status", a.status ?? "", b.status ?? "");
  cmp("ability", a.ability ?? null, b.ability ?? null); cmp("nature", a.nature, b.nature);
  cmp("heldItem", a.heldItem ?? null, b.heldItem ?? null); cmp("happiness", a.happiness ?? null, b.happiness ?? null);
  cmp("ivs", a.ivs, b.ivs); cmp("evs", a.evs, b.evs);
  cmp("moves", (a.moves ?? []).map((m) => `${m.id}:${m.pp}/${m.maxPp}`), (b.moves ?? []).map((m) => `${m.id}:${m.pp}/${m.maxPp}`));
  return d;
}

/** Diff two mon lists, matched by uid, reporting the SPECIFIC differing fields per
 *  mon (and any present on one side only). */
function diffMons(label: string, a: SrvMon[], b: SrvMon[], out: string[]): void {
  const bByUid = new Map(b.filter((m) => m.uid).map((m) => [m.uid, m] as const));
  const matchedB = new Set<SrvMon>();
  for (const am of a) {
    const bm = am.uid ? bByUid.get(am.uid) : undefined;
    if (!bm) { out.push(`${label} +shadow ${am.name} (uid ${String(am.uid).slice(0, 4)} not in client)`); continue; }
    matchedB.add(bm);
    const fd = fieldDiffs(am, bm);
    if (fd.length) out.push(`${label} ${am.name}#${String(am.uid).slice(0, 4)}: ${fd.join(", ")}`);
  }
  for (const bm of b) if (!matchedB.has(bm)) out.push(`${label} +client ${bm.name} (uid ${String(bm.uid).slice(0, 4)} not in shadow)`);
}
function diffCounts(label: string, a: Record<string, number>, b: Record<string, number>, out: string[]): void {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
    if ((a[k] ?? 0) !== (b[k] ?? 0)) out.push(`${label} ${k}: shadow ${a[k] ?? 0} vs client ${b[k] ?? 0}`);
}
const itemsToCounts = (rows: { name: string; qty: number }[]): Record<string, number> => {
  const m: Record<string, number> = {};
  for (const r of rows) m[r.name] = (m[r.name] ?? 0) + r.qty;
  return m;
};

/** List the divergences between the server's shadow inventory and the client's. Empty
 *  array = the two agree (the engine is faithful for everything done so far). */
export function diffInventories(shadow: Inventory, client: Inventory): string[] {
  const out: string[] = [];
  diffCounts("bag", shadow.bag, client.bag, out);
  diffMons("party", shadow.party, client.party, out);
  // The order of the party matters (the lead fights first, and gives its ability to the wild
  // roll), and the uid matching above ignores it. Only said when the two hold the same Pokémon.
  const order = (p: SrvMon[]) => p.map((m) => m.uid ?? "?").join(",");
  if (shadow.party.length === client.party.length && order(shadow.party) !== order(client.party)
    && [...shadow.party].map((m) => m.uid).sort().join() === [...client.party].map((m) => m.uid).sort().join())
    out.push(`party order: shadow ${shadow.party.map((m) => m.name).join(",")} vs client ${client.party.map((m) => m.name).join(",")}`);
  diffMons("storage", shadow.storage, client.storage, out);
  diffCounts("itemBox.items", itemsToCounts(shadow.itemBox.items), itemsToCounts(client.itemBox.items), out);
  diffMons("itemBox.pokemon", shadow.itemBox.pokemon, client.itemBox.pokemon, out);
  return out;
}

// --- per-wallet shadow lifecycle -------------------------------------------
/** Seed (or reseed) a wallet's shadow from its loaded blob. DEEP-COPIED so applying
 *  intents can never mutate the live stored blob (getSave returns live references). */
export function seedShadow(wallet: string | undefined, blob: unknown): void {
  if (!shadowEnabled() || !wallet || ownsInventory()) return; // owned: the stored save IS the copy
  shadows.set(wallet, structuredClone(projectInventory(blob)));
}

/** Advance a wallet's shadow by an intent (mirrors what the client just did locally). */
export function shadowApply(wallet: string | undefined, intent: Intent): IntentOutcome | null {
  if (!shadowEnabled() || !wallet) return null;
  const inv = invOf(wallet);
  if (!inv) return null;
  const out = runIntent(inv, intent);
  if (out.changed) keep(wallet, inv);
  return out;
}

/** Consume an item from a wallet's shadow bag the moment it's used (a ball thrown or
 *  potion used IN battle — those go through battle:choose, not an inv:intent, so the
 *  shadow would otherwise never spend them). Mirrors the client's immediate useItem. */
export function shadowConsume(wallet: string | undefined, item: string, qty = 1): void {
  if (!shadowEnabled() || !wallet || !item) return;
  const inv = invOf(wallet);
  if (inv && takeItems(inv.bag, item, qty)) keep(wallet, inv);
}

/** Take one item for an in-battle use (a ball thrown, a potion drunk) and say whether it was there.
 *  SECURITY (audit 2026-12-08): shadowConsume shrugs off a missing item, and the throw went ahead
 *  anyway — a Master Ball nobody owned caught anything. With the server keeping the inventory this
 *  is the one place that decides. With no shadow at all (old local servers) the client is trusted. */
export function shadowTake(wallet: string | undefined, item: string): boolean {
  if (!shadowEnabled() || !wallet) return true;
  const inv = invOf(wallet);
  if (!inv) return true;
  const took = !!item && takeItems(inv.bag, item, 1);
  if (took) keep(wallet, inv);
  // Only a bag the SERVER keeps (PP_OWN, as live runs) can say no: a shadow-only copy just mirrors
  // a client that is still the authority, and may lag it.
  return took || !ownsInventory();
}

/** An item the room has ALREADY taken out of the stored bag (a box opened, a GM Ticket redeemed):
 *  the shadow has to lose it too. With the server owning the inventory that was the one and only
 *  copy, so there is nothing left to do. The same goes for shadowGrant and shadowPurchase. */
export function shadowSpent(wallet: string | undefined, item: string, qty = 1): void {
  if (ownsInventory()) return;
  shadowConsume(wallet, item, qty);
}

/** An admin's /give: an item or a whole Pokémon out of thin air. The room checks the rank. */
export function shadowAdminGrant(wallet: string | undefined, g: { item?: string; qty?: number; mon?: SrvMon }): void {
  if (!shadowEnabled() || !wallet) return;
  const inv = invOf(wallet);
  if (!inv) return;
  if (g.item && (g.qty ?? 1) > 0) inv.bag[g.item] = (inv.bag[g.item] ?? 0) + Math.floor(g.qty ?? 1);
  if (g.mon) addMonToParty(inv.party, inv.storage, g.mon);
  keep(wallet, inv);
}

/** An admin's edit of one of their own Pokémon (/level, /setiv, /setnature …): the server's copy of
 *  it becomes what the admin's client now has. Only a Pokémon the account already holds, found by
 *  its uid, and it keeps that uid. The room checks the rank. Returns whether one was replaced. */
export function shadowAdminSet(wallet: string | undefined, mon: SrvMon | undefined): boolean {
  if (!shadowEnabled() || !wallet || !mon?.uid) return false;
  const inv = invOf(wallet);
  if (!inv) return false;
  for (const list of [inv.party, inv.storage]) {
    const i = list.findIndex((m) => m.uid === mon.uid);
    if (i === -1) continue;
    list[i] = { ...mon, uid: list[i].uid };
    keep(wallet, inv);
    return true;
  }
  return false;
}

/** Advance a wallet's shadow by a finished battle's outcome (HP/PP/status carryover +
 *  EXP/EV/level grants + catch), applied to the server's own party copy. */
export function shadowBattle(wallet: string | undefined, outcome: BattleOutcome): GrantResult | undefined {
  if (!shadowEnabled() || !wallet) return undefined;
  const inv = invOf(wallet);
  if (!inv) return undefined;
  const res = applyBattleGrants(inv, outcome);
  keep(wallet, inv);
  return res; // the room tells the client who earned what (res.shares)
}

/** Advance a wallet's shadow by a Battle Tower fight, mirroring the client: an exhibition grants
 *  no EXP or EVs and everyone comes down healed, a win pays its tokens, and beating a boss still
 *  raises friendship. Going through shadowBattle would award EXP the client never applies. */
export function shadowTower(wallet: string | undefined, r: { won: boolean; tokens: number; boss: boolean }): void {
  if (!shadowEnabled() || !wallet) return;
  const inv = invOf(wallet);
  if (!inv) return;
  for (const mon of inv.party) {
    mon.hp = mon.maxHp;
    mon.status = "";
    for (const mv of mon.moves) mv.pp = mv.maxPp;
  }
  // Not paid anywhere else: the room's tower patch only moves the streak.
  if (r.tokens > 0) inv.bag["Tower Token"] = (inv.bag["Tower Token"] ?? 0) + r.tokens;
  keep(wallet, inv);
}

/** Advance a wallet's shadow by a token-shop purchase the server just made. */
export function shadowPurchase(wallet: string | undefined, r: { coin: string | null; cost: number; item?: string; gave?: Record<string, number>; mon?: SrvMon }): void {
  if (!shadowEnabled() || !wallet || ownsInventory()) return; // owned: the room already stored it
  const inv = shadows.get(wallet);
  if (!inv) return;
  if (r.coin) takeItems(inv.bag, r.coin, r.cost);
  if (r.gave) for (const [name, n] of Object.entries(r.gave)) inv.bag[name] = (inv.bag[name] ?? 0) + n;
  else if (r.item) inv.bag[r.item] = (inv.bag[r.item] ?? 0) + 1;
  if (r.mon) addMonToParty(inv.party, inv.storage, structuredClone(r.mon));
}

/** Advance a wallet's shadow by items the server just paid out. */
export function shadowGrant(wallet: string | undefined, items: { item: string; qty: number }[]): void {
  if (!shadowEnabled() || !wallet || ownsInventory()) return; // owned: the room already stored it
  const inv = shadows.get(wallet);
  if (inv) for (const { item, qty } of items) inv.bag[item] = (inv.bag[item] ?? 0) + qty;
}

/** A walk tick: the client has counted another 128 steps, so the party warms to it by one.
 *  The client announces the TICK rather than each step, because "move" is also sent for turning
 *  in place, warping and teleporting — the server cannot tell a real step from those, and a
 *  miscount would show up as a phantom happiness divergence on the next save. */
export function shadowWalk(wallet: string | undefined): void {
  if (!shadowEnabled() || !wallet) return;
  const inv = invOf(wallet);
  if (!inv) return;
  for (const mon of inv.party) addHappiness(mon, "walk");
  keep(wallet, inv);
}

/** Compare the shadow against a client save; returns the divergences (also resyncs the
 *  shadow TO the client so a one-off mismatch doesn't echo on every later save — the
 *  client is still the source of truth during shadow). */
export function shadowCheck(wallet: string | undefined, clientBlob: unknown): string[] {
  if (!shadowEnabled() || !wallet) return [];
  const inv = shadows.get(wallet);
  if (!inv) { seedShadow(wallet, clientBlob); return []; }
  const divergences = diffInventories(inv, projectInventory(clientBlob));
  shadows.set(wallet, structuredClone(projectInventory(clientBlob))); // resync to truth
  return divergences;
}

// --- the settled check: what the live server logs ---------------------------
// shadowCheck reports the instant two copies differ, and on live that was nearly all lag. The
// client saves BEFORE the message that moves the shadow (a ball: save, then battle:choose), or
// before it has applied what the server already has (EXP lands after its animation), and every
// turn of a battle moves HP the shadow only learns at the end. Each of those logged a mismatch,
// resynced the shadow to the stale save, and logged the mirror image a few seconds later: one
// player's 40 minutes made 120 lines with a handful of real findings buried in them.
//
// So: a save sent mid-battle is not compared at all, and a mismatch is only reported once it has
// outlived SETTLE_MS. Until then the shadow is NOT resynced, so the two sides can simply catch up
// and agree. What is left in the log is what the server really never heard about.
export const SETTLE_MS = 15_000;
const pending = new Map<string, Map<string, number>>(); // wallet → mismatch text → first seen

export function shadowWatch(wallet: string | undefined, clientBlob: unknown, opts: { inBattle?: boolean; now?: number } = {}): string[] {
  if (!shadowEnabled() || !wallet) return [];
  const inv = invOf(wallet);
  if (!inv) { seedShadow(wallet, clientBlob); return []; }
  if (opts.inBattle) return [];
  const now = opts.now ?? Date.now();
  const client = projectInventory(clientBlob);
  const seen = pending.get(wallet);
  const current = new Map(diffInventories(inv, client).map((d) => [d, seen?.get(d) ?? now] as const));
  const ripe = [...current].filter(([, since]) => now - since >= SETTLE_MS).map(([d]) => d);
  if (!ripe.length) {
    if (current.size) pending.set(wallet, current); else pending.delete(wallet);
    return [];
  }
  // Reported. While the client is the truth the shadow follows it; once the server owns the
  // inventory it is the client that has to follow, and the room sends it the stored one.
  if (!ownsInventory()) shadows.set(wallet, structuredClone(client));
  pending.delete(wallet);
  return ripe;
}

export function dropShadow(wallet: string | undefined): void {
  if (!wallet) return;
  shadows.delete(wallet);
  pending.delete(wallet);
}
