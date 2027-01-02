// Single-wallet intent runner — STAGE 3f slice ②.
//
// The bridge between a network intent and the 3c/3d engines: it adds the cross-
// cutting rules the engines deliberately left to the caller — you can only USE an
// item you actually own (bag check), consumed items leave the bag, a swapped-off
// held item returns to the bag, claimed Item Box goods flow into bag/party. PURE:
// it mutates the passed Inventory and returns an outcome; it does NO save IO (so it
// unit-tests without the saves store). store.ts wraps it with load+persist.
//
// Targets the 3c/3d single-account domains. Trading + marketplace (3e) are inherently
// multi-account / global-state, so they get their own integration in a later slice;
// their engines already enforce their own invariants.
import type { Inventory } from "./inventory.js";
import { hasItems, takeItems, addToBag } from "./inventory.js";
import { type SrvMon, srvMoveSlot, levelMovesUpTo, buildCaughtMon } from "./progression.js";
import { moveDisplayName, applyItemToMon, giveHeldItemSrv, takeHeldItemSrv, teachTMSrv, levelEvoOptionsSrv, applyEvolutionSrv } from "./items.js";
import { depositToBox, withdrawFromBox, swapPartyBox, addMonToParty } from "./box.js";
import { craft } from "./crafting.js";
import { TUTOR_DEX, hasHiddenAbility, dexSpecies } from "./gamedata.js";
import { TUTOR_TICKETS, PRE_EVO_FEE, tutorRefusal, SHEDINJA_FROM, PARTY_MAX } from "@pn/shared";

export type Intent =
  | { kind: "item:use"; uid: string; item: string; ability?: string }
  | { kind: "item:give-held"; uid: string; item: string }
  | { kind: "item:take-held"; uid: string }
  | { kind: "item:teach"; uid: string; item: string; forgetSlot?: number }
  | { kind: "item:forget"; uid: string; item: string; slot: number }
  | { kind: "move:tutor"; uid: string; moveId: string; ticket?: string; forgetSlot?: number }
  | { kind: "box:deposit"; partyIndex: number }
  | { kind: "box:withdraw"; boxIndex: number }
  | { kind: "box:swap"; partyIndex: number; boxIndex: number }
  | { kind: "craft"; ingredients: string[] }
  | { kind: "itembox:receive"; tab: "items" | "pokemon" }
  | { kind: "heal" }
  // What the client used to do with no word to the server at all. Each was a hole in the server's
  // copy, and would have been silently undone the moment the server's copy became the real one.
  | { kind: "item:spend"; item: string; qty?: number }
  | { kind: "mon:release"; uid: string }
  | { kind: "party:move"; from: number; to: number }
  | { kind: "bag:swap"; a: string; b: string }
  | { kind: "bag:order"; order: string[] }
  | { kind: "moves:set"; uid: string; moves: string[] }
  | { kind: "mon:evolve"; uid: string; to: string; ability?: string; item?: string };

/** The Amie Stone turns an Eevee into Sylveon: this game's own trigger, outside the dex data. */
export const AMIE_STONE = "Amie Stone";

export interface IntentOutcome {
  ok: boolean;
  message: string;
  changed: boolean;     // did the inventory mutate → caller persists + pushes the new state
  evolvedTo?: string;   // dex key of an evolution (caller marks the Pokédex)
  leveledTo?: number;   // new level (Rare Candy)
  crafted?: string;     // product of a craft
  alsoGot?: string;     // a second Pokémon the evolution left in the party (Shedinja): the caller sends the party back
}
const no = (message: string): IntentOutcome => ({ ok: false, message, changed: false });
const done = (message: string, extra: Partial<IntentOutcome> = {}): IntentOutcome => ({ ok: true, message, changed: true, ...extra });
const wrap = (r: { ok: boolean; message: string }): IntentOutcome => (r.ok ? done(r.message) : no(r.message));

/** What a ticketless move:tutor costs in money: 0 for the Move Relearner's (a level-up move the
 *  Pokémon is high enough for), the Pre-Evo tutor's fee for one of his, -1 for a move neither
 *  teaches. 0 for anything else, a ticket's move included. */
export function tutorFee(inv: Inventory, intent: Intent): number {
  if (intent.kind !== "move:tutor" || intent.ticket) return 0;
  const mon = partyMon(inv, intent.uid);
  if (!mon) return 0;
  if (levelMovesUpTo(mon.species, mon.level).has(intent.moveId)) return 0;
  return tutorRefusal("preevo", mon.species, intent.moveId, false, TUTOR_DEX) ? -1 : PRE_EVO_FEE;
}

/** Item operations target PARTY Pokémon only (the client's pickers list the party). */
function partyMon(inv: Inventory, uid: string): SrvMon | null {
  return inv.party.find((m) => m.uid === uid) ?? null;
}

/** Validate + apply one intent against `inv`. Mutates `inv` on success.
 *
 *  The Move Bank (the original's): "stores every move they have ever known. These can be relearned
 *  for free." So whatever an intent makes a Pokémon forget (a TM or tutor move taught over it, a
 *  level-up move taken instead, an Amnesia Potion) is written to that Pokémon's `bank`. */
export function runIntent(inv: Inventory, intent: Intent): IntentOutcome {
  const all = () => [...inv.party, ...inv.storage];
  const before = new Map(all().map((m) => [m, m.moves.map((x) => x.id)] as const));
  const out = applyIntent(inv, intent);
  if (out.ok) for (const m of all()) {
    const now = new Set(m.moves.map((x) => x.id));
    const gone = (before.get(m) ?? []).filter((id) => !now.has(id) && !(m.bank ?? []).includes(id));
    if (gone.length) m.bank = [...(m.bank ?? []), ...gone];
  }
  return out;
}

/** The ability after an evolution: the old one when the new form has it (it carries over, and the
 *  client keeps it too); otherwise the client's roll when the new form can have it; otherwise what
 *  the evolution itself left (`now`: the server's own roll). */
export function evolvedAbility(old: string | undefined, to: string, picked: unknown, now: string | undefined): string | undefined {
  const can = Object.values(dexSpecies(to)?.abilities ?? {}) as string[];
  if (old && can.includes(old)) return old;
  if (typeof picked === "string" && can.includes(picked)) return picked;
  return now;
}

function applyIntent(inv: Inventory, intent: Intent): IntentOutcome {
  switch (intent.kind) {
    case "item:use": {
      const mon = partyMon(inv, intent.uid);
      if (!mon) return no("That Pokémon isn't in your party.");
      if (!hasItems(inv.bag, intent.item, 1)) return no(`You have no ${intent.item}.`);
      // The Ability Capsule: which of the species' OTHER abilities it becomes is the server's roll
      // (security 2026-12-08). It was the client's pick, so every capsule could be the Hidden Ability.
      // 3 abilities: 50/50 between the two others; 2: the other one; 1: no effect. The room sends
      // the result back (inv:sync), so the client shows what the server rolled.
      if (/^Ability Capsule( \(untradeable\))?$/.test(String(intent.item))) {
        const slots = [...new Set(Object.values(dexSpecies(mon.species)?.abilities ?? {}) as string[])].filter(Boolean);
        const current = mon.ability && slots.includes(mon.ability) ? mon.ability : slots[0];
        const others = slots.filter((a) => a !== current);
        if (!others.length) return no(`The ${intent.item} has no effect on ${mon.name}.`);
        const want = others[Math.floor(Math.random() * others.length)];
        mon.ability = want;
        takeItems(inv.bag, intent.item, 1);
        return done(`${mon.name}'s Ability changed to ${want}!`);
      }
      const oldAbility = mon.ability;
      const res = applyItemToMon(mon, intent.item);
      if (!res.ok) return no(res.message); // engine rejected (full HP, wrong target…) — bag untouched
      if (res.consumed) takeItems(inv.bag, intent.item, 1);
      // A stone evolution: the client rolled the new form's ability when the old one didn't carry
      // over. Its pick is kept when the new form can really have it, so the two sides agree.
      // Only then (audit 2026-12-08): an ability that carries over always does, so the client can't use
      // every evolution as a free pick of the new form's Hidden Ability.
      if (res.evolvedTo) mon.ability = evolvedAbility(oldAbility, res.evolvedTo, intent.ability, mon.ability);
      return done(res.message, { evolvedTo: res.evolvedTo, leveledTo: res.leveledTo });
    }
    case "item:give-held": {
      const mon = partyMon(inv, intent.uid);
      if (!mon) return no("That Pokémon isn't in your party.");
      if (!hasItems(inv.bag, intent.item, 1)) return no(`You have no ${intent.item}.`);
      const res = giveHeldItemSrv(mon, intent.item);
      if (!res.ok) return no(res.message);
      takeItems(inv.bag, intent.item, 1);                 // the new held item leaves the bag
      if (res.prev) addToBag(inv.bag, res.prev, 1);       // the old held item returns to the bag
      return done(res.message);
    }
    case "item:take-held": {
      const mon = partyMon(inv, intent.uid);
      if (!mon) return no("That Pokémon isn't in your party.");
      const res = takeHeldItemSrv(mon);
      if (!res.ok) return no(res.message);
      if (res.returned) addToBag(inv.bag, res.returned, 1);
      return done(res.message);
    }
    case "item:teach": {
      const mon = partyMon(inv, intent.uid);
      if (!mon) return no("That Pokémon isn't in your party.");
      if (!hasItems(inv.bag, intent.item, 1)) return no(`You have no ${intent.item}.`);
      const res = teachTMSrv(mon, intent.item, intent.forgetSlot);
      if (!res.ok) return no(res.message);
      if (res.consumed) takeItems(inv.bag, intent.item, 1); // TMs consumed, HMs not
      return done(res.message);
    }
    case "item:forget": {
      // The Amnesia Potion (the original's): a Pokémon forgets one of its active moves and is left
      // with fewer. The move stays in its Move Bank. It is the only way to hold fewer moves than
      // before (for Last Resort and the like), which is why moves:set below won't shrink a set.
      const mon = partyMon(inv, intent.uid);
      if (!mon) return no("That Pokémon isn't in your party.");
      if (!/^Amnesia Potion( \(untradeable\))?$/.test(String(intent.item))) return no(`${intent.item} can't be used that way.`);
      if (!hasItems(inv.bag, intent.item, 1)) return no(`You have no ${intent.item}.`);
      const slot = Number(intent.slot);
      if (mon.moves.length < 2) return no(`${mon.name} can't forget its only move.`);
      if (!Number.isInteger(slot) || !mon.moves[slot]) return no("Pick a move to forget.");
      const [gone] = mon.moves.splice(slot, 1);
      // ("This will not remove it from the move bank": runIntent keeps it there.)
      takeItems(inv.bag, intent.item, 1);
      return done(`${mon.name} forgot ${moveDisplayName(gone.id)}.`);
    }
    case "move:tutor": {
      // The tutors (shared tutors.ts). A ticket buys a move from ITS tutor's list and no other;
      // with no ticket the move has to be one the Move Relearner gives for free, or one the
      // Pre-Evo tutor sells (the room takes his fee: tutorFee below).
      const mon = partyMon(inv, intent.uid);
      if (!mon) return no("That Pokémon isn't in your party.");
      const kind = intent.ticket ? TUTOR_TICKETS[intent.ticket] : undefined;
      if (intent.ticket && !kind) return no(`${intent.ticket} isn't a tutor's ticket.`);
      if (intent.ticket && !hasItems(inv.bag, intent.ticket, 1)) return no(`You have no ${intent.ticket}.`);
      const why = kind ? tutorRefusal(kind, mon.species, intent.moveId, hasHiddenAbility(mon), TUTOR_DEX)
        : tutorFee(inv, intent) < 0 ? `${mon.name} can't be taught that move.` : null;
      if (why) return no(why);
      if (mon.moves.some((m) => m.id === intent.moveId)) return no(`${mon.name} already knows that move.`);
      if (mon.moves.length >= 4) {
        const slot = intent.forgetSlot;
        if (slot == null || slot < 0 || slot > 3 || !mon.moves[slot]) return no("A move must be forgotten to learn this one.");
        mon.moves[slot] = srvMoveSlot(intent.moveId);
      } else {
        mon.moves.push(srvMoveSlot(intent.moveId));
      }
      if (intent.ticket) takeItems(inv.bag, intent.ticket, 1);
      return done("Move taught.");
    }
    case "heal": {
      // A full party heal: a Pokémon Center nurse, a Portable PC, the trip back after a whiteout,
      // the Battle Tower's free heal. Mirrors the client's healParty(). ⚠ SHADOW ONLY as it stands:
      // it trusts that the client was somewhere a heal is given. Before the cutover it has to check
      // that (standing at a nurse or a PC, or coming off a lost battle), or it is a free full
      // restore anywhere.
      for (const mon of inv.party) {
        mon.hp = mon.maxHp;
        mon.status = "";
        for (const mv of mon.moves) mv.pp = mv.maxPp;
      }
      return done("Your party was healed.");
    }
    case "item:spend": {
      // A consumable whose effect is the client's own (a Repel's steps, a dye, an Escape Rope, the
      // Altering Cave ticket): all the server has to do is see it leave the bag.
      const qty = Math.floor(Number(intent.qty ?? 1));
      if (!(qty >= 1 && qty <= 999)) return no("That isn't a number of items.");
      if (!takeItems(inv.bag, String(intent.item), qty)) return no(`You have no ${intent.item}.`);
      return done(`Used ${intent.item}.`);
    }
    case "mon:release": {
      // From the party or the PC. Released for good: its held item goes with it, as on the client.
      const inBox = inv.storage.findIndex((m) => m.uid === intent.uid);
      if (inBox >= 0) { inv.storage.splice(inBox, 1); return done("Released."); }
      const inParty = inv.party.findIndex((m) => m.uid === intent.uid);
      if (inParty < 0) return no("You don't have that Pokémon.");
      if (inv.party.length <= 1) return no("You can't release your last Pokémon.");
      inv.party.splice(inParty, 1);
      return done("Released.");
    }
    case "party:move": {
      // Drag-reorder: take one out and put it back in at `to` (the client's partybar reorder).
      const from = Math.floor(Number(intent.from)), want = Math.floor(Number(intent.to));
      if (!(from >= 0 && from < inv.party.length) || !(want >= 0)) return no("That isn't a party slot.");
      const to = Math.min(want, inv.party.length - 1);
      const [mon] = inv.party.splice(from, 1);
      inv.party.splice(to, 0, mon);
      return done("Party reordered.");
    }
    case "bag:swap": {
      // The bag's order is the order of its keys: swap two of them, counts untouched.
      const keys = Object.keys(inv.bag);
      const ia = keys.indexOf(intent.a), ib = keys.indexOf(intent.b);
      if (ia < 0 || ib < 0) return no("You don't have both of those.");
      [keys[ia], keys[ib]] = [keys[ib], keys[ia]];
      const counts = { ...inv.bag };
      for (const k of Object.keys(inv.bag)) delete inv.bag[k];
      for (const k of keys) inv.bag[k] = counts[k];
      return done("Bag reordered.");
    }
    case "bag:order": {
      // Sort Inventory: the client sends the whole new order. It must be exactly the items in the
      // bag (each once): only the order changes, never a count.
      const keys = Object.keys(inv.bag);
      const order = Array.isArray(intent.order) ? intent.order.map(String) : [];
      if (order.length !== keys.length || new Set(order).size !== order.length || !order.every((k) => k in inv.bag)) return no("That isn't your bag.");
      const counts = { ...inv.bag };
      for (const k of keys) delete inv.bag[k];
      for (const k of order) inv.bag[k] = counts[k];
      return done("Bag sorted.");
    }
    case "moves:set": {
      // The summary screen's move editor, and a level-up move taken over an old one. A Pokémon's
      // moves may be any one to four of: what it knows now, and what it has learned by level-up.
      const mon = partyMon(inv, intent.uid) ?? inv.storage.find((m) => m.uid === intent.uid) ?? null;
      if (!mon) return no("You don't have that Pokémon.");
      const ids = Array.isArray(intent.moves) ? intent.moves.map(String) : [];
      if (ids.length < 1 || ids.length > 4 || new Set(ids).size !== ids.length) return no("A Pokémon knows one to four different moves.");
      if (ids.length < mon.moves.length) return no("Only an Amnesia Potion makes a Pokémon forget a move."); // see item:forget
      const known = new Map(mon.moves.map((m) => [m.id, m] as const));
      const bank = levelMovesUpTo(mon.species, mon.level);
      const kept = new Set(Array.isArray(mon.bank) ? mon.bank : []); // the Move Bank: every move it has known
      const stranger = ids.find((id) => !known.has(id) && !bank.has(id) && !kept.has(id));
      if (stranger) return no(`${mon.name} can't know that move.`);
      mon.moves = ids.map((id) => known.get(id) ?? srvMoveSlot(id));
      return done("Moves set.");
    }
    case "mon:evolve": {
      // A level-up evolution the player said yes to (they can refuse it, so the server can't just
      // do it), or the Amie Stone. The client rolls the new form's ability if the old one doesn't
      // carry over; its pick is kept when the new form can really have it.
      const mon = partyMon(inv, intent.uid);
      if (!mon) return no("That Pokémon isn't in your party.");
      const to = String(intent.to ?? "").toLowerCase();
      if (intent.item !== undefined) {
        if (intent.item !== AMIE_STONE || mon.species !== "eevee" || to !== "sylveon") return no(`The ${intent.item} has no effect on ${mon.name}.`);
        if (!hasItems(inv.bag, AMIE_STONE, 1)) return no(`You have no ${AMIE_STONE}.`);
      } else if (!levelEvoOptionsSrv(mon, inv.party).includes(to)) return no(`${mon.name} can't evolve into that.`);
      const oldAbility = mon.ability, from = mon.species;
      applyEvolutionSrv(mon, to);
      mon.ability = evolvedAbility(oldAbility, to, intent.ability, mon.ability);
      if (intent.item !== undefined) takeItems(inv.bag, AMIE_STONE, 1);
      // Nincada's shell: "with empty spot in party" a Shedinja stays behind (the original). It is the
      // same Pokémon twice over: level, IVs, nature and shininess are Nincada's.
      if (from === SHEDINJA_FROM.from && to === SHEDINJA_FROM.to && inv.party.length < PARTY_MAX) {
        const shell = buildCaughtMon(SHEDINJA_FROM.extra, mon.level, !!mon.shiny, mon.catcher ?? "", undefined, { ivs: mon.ivs, nature: mon.nature });
        if (shell) { inv.party.push(shell); return done(`${mon.name} evolved. A Shedinja appeared in your party!`, { evolvedTo: to, alsoGot: shell.species }); }
      }
      return done(`${mon.name} evolved.`, { evolvedTo: to });
    }
    case "box:deposit": return wrap(depositToBox(inv.party, inv.storage, intent.partyIndex));
    case "box:withdraw": return wrap(withdrawFromBox(inv.party, inv.storage, intent.boxIndex));
    case "box:swap": return wrap(swapPartyBox(inv.party, inv.storage, intent.partyIndex, intent.boxIndex));
    case "craft": {
      const res = craft(inv.bag, intent.ingredients);
      return res.ok ? done(res.message, { crafted: res.crafted }) : no(res.message);
    }
    case "itembox:receive": {
      const box = inv.itemBox;
      if (intent.tab === "items") {
        if (!box.items.length) return no("Your Item Box has no items.");
        for (const it of box.items) addToBag(inv.bag, it.name, it.qty);
        box.items = [];
        return done("Items claimed to your bag.");
      }
      if (!box.pokemon.length) return no("Your Item Box has no Pokémon.");
      for (const p of box.pokemon) addMonToParty(inv.party, inv.storage, p);
      box.pokemon = [];
      return done("Pokémon claimed to your account.");
    }
  }
}
