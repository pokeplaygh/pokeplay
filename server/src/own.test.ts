// The cutover (PP_OWN): the intents the client used to keep to itself, the shadow functions working
// on the stored save instead of a copy, the battle team, and the load-time tidying.
// Run with: npx tsx src/own.test.ts
import { buildCaughtMon, levelMovesUpTo, type SrvMon } from "./progression.js";
import { type Inventory, projectInventory } from "./inventory.js";
import { runIntent, AMIE_STONE } from "./intents.js";
import { levelEvoOptionsSrv } from "./items.js";
import { dexSpecies } from "./gamedata.js";
import { ownedBattleParty, migrateInventory } from "./ownparty.js";
import {
  setInventoryStore, ownsInventory, shadowEnabled, ownedInventory, seedShadow, shadowApply, shadowConsume, shadowSpent,
  shadowGrant, shadowPurchase, shadowBattle, shadowTower, shadowWalk, shadowAdminGrant, shadowAdminSet, shadowWatch, diffInventories, SETTLE_MS,
} from "./shadow.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mon = (sp: string, lvl = 20, over: Partial<SrvMon> = {}): SrvMon => Object.assign(buildCaughtMon(sp, lvl, false, "Red")!, over);
const inv = (over: Partial<Inventory> = {}): Inventory => ({ bag: {}, party: [], storage: [], itemBox: { items: [], pokemon: [] }, ...over });

// === the new intents =======================================================
{ // item:spend
  const v = inv({ bag: { Repel: 2 } });
  ok(runIntent(v, { kind: "item:spend", item: "Repel" }).ok && v.bag.Repel === 1, "spending one takes one");
  ok(runIntent(v, { kind: "item:spend", item: "Repel", qty: 1 }).ok && !("Repel" in v.bag), "the last one leaves the bag");
  ok(!runIntent(v, { kind: "item:spend", item: "Repel" }).ok, "none left: refused");
  const w = inv({ bag: { Repel: 5 } });
  ok(!runIntent(w, { kind: "item:spend", item: "Repel", qty: -3 }).ok && w.bag.Repel === 5, "a negative count can't add items");
  ok(!runIntent(w, { kind: "item:spend", item: "Repel", qty: 0.5 }).ok && w.bag.Repel === 5, "nor a fraction");
  ok(!runIntent(w, { kind: "item:spend", item: "Repel", qty: 6 }).ok && w.bag.Repel === 5, "nor more than there are");
}
{ // mon:release
  const a = mon("pikachu"), b = mon("pidgey"), c = mon("rattata");
  const v = inv({ party: [a, b], storage: [c] });
  ok(runIntent(v, { kind: "mon:release", uid: c.uid! }).ok && v.storage.length === 0, "released from the PC");
  ok(runIntent(v, { kind: "mon:release", uid: b.uid! }).ok && v.party.length === 1 && v.party[0] === a, "released from the party");
  ok(!runIntent(v, { kind: "mon:release", uid: a.uid! }).ok && v.party.length === 1, "the last Pokémon can't be released");
  ok(!runIntent(v, { kind: "mon:release", uid: "nope" }).ok, "nor one you don't have");
}
{ // party:move
  const a = mon("pikachu"), b = mon("pidgey"), c = mon("rattata");
  const v = inv({ party: [a, b, c] });
  ok(runIntent(v, { kind: "party:move", from: 2, to: 0 }).ok && v.party[0] === c && v.party[1] === a && v.party[2] === b, "the third moved to the front");
  ok(runIntent(v, { kind: "party:move", from: 0, to: 9 }).ok && v.party[2] === c, "past the end means the end");
  ok(!runIntent(v, { kind: "party:move", from: 5, to: 0 }).ok && v.party.length === 3, "an empty slot can't be moved");
  ok(!runIntent(v, { kind: "party:move", from: 0, to: -1 }).ok, "nor to before the start");
}
{ // bag:swap
  const v = inv({ bag: { Potion: 3, Repel: 1, "Poke Ball": 7 } });
  ok(runIntent(v, { kind: "bag:swap", a: "Potion", b: "Poke Ball" }).ok && Object.keys(v.bag).join() === "Poke Ball,Repel,Potion", "two rows swapped");
  ok(v.bag.Potion === 3 && v.bag["Poke Ball"] === 7 && v.bag.Repel === 1, "and nothing gained or lost");
  ok(!runIntent(v, { kind: "bag:swap", a: "Potion", b: "Master Ball" }).ok && !("Master Ball" in v.bag), "an item you don't have can't be swapped in");
}
{ // bag:order (Sort Inventory)
  const v = inv({ bag: { Potion: 3, Repel: 1, "Poke Ball": 7 } });
  ok(runIntent(v, { kind: "bag:order", order: ["Poke Ball", "Potion", "Repel"] }).ok && Object.keys(v.bag).join() === "Poke Ball,Potion,Repel" && v.bag.Potion === 3 && v.bag["Poke Ball"] === 7, "the bag takes a new order, counts untouched");
  ok(!runIntent(v, { kind: "bag:order", order: ["Poke Ball", "Potion"] }).ok && Object.keys(v.bag).length === 3, "an order missing an item is refused");
  ok(!runIntent(v, { kind: "bag:order", order: ["Poke Ball", "Potion", "Master Ball"] }).ok && !("Master Ball" in v.bag), "nor one that adds an item");
  ok(!runIntent(v, { kind: "bag:order", order: ["Poke Ball", "Potion", "Potion"] }).ok, "nor one with an item twice");
}
{ // moves:set
  const m = mon("pikachu", 30);
  const bank = [...levelMovesUpTo("pikachu", 30)];
  const known = m.moves.map((x) => x.id);
  const fresh = bank.find((id) => !known.includes(id));
  ok(bank.length > 0 && !!fresh, "a Lv30 Pikachu has level-up moves it isn't using");
  const v = inv({ party: [m] });
  ok(runIntent(v, { kind: "moves:set", uid: m.uid!, moves: [...known].reverse() }).ok && m.moves.map((x) => x.id).join() === [...known].reverse().join(), "its own moves, reordered");
  const next = [fresh!, ...known].slice(0, 4);
  ok(runIntent(v, { kind: "moves:set", uid: m.uid!, moves: next }).ok && m.moves[0].id === fresh, "a move from its level-up list goes in");
  ok(!runIntent(v, { kind: "moves:set", uid: m.uid!, moves: ["spacialrend"] }).ok && m.moves[0].id === fresh, "a move it never learns is refused");
  const later = [...levelMovesUpTo("pikachu", 100)].find((id) => !levelMovesUpTo("pikachu", 30).has(id) && !m.moves.some((x) => x.id === id));
  ok(!later || !runIntent(v, { kind: "moves:set", uid: m.uid!, moves: [later] }).ok, "nor one it only learns at a higher level");
  ok(!runIntent(v, { kind: "moves:set", uid: m.uid!, moves: [] }).ok, "no moves at all is refused");
  ok(!runIntent(v, { kind: "moves:set", uid: m.uid!, moves: [fresh!, fresh!] }).ok, "the same move twice is refused");
  ok(!runIntent(v, { kind: "moves:set", uid: m.uid!, moves: [...bank, ...known].slice(0, 5) }).ok || [...bank, ...known].length < 5, "five moves is refused");
}
{ // mon:evolve
  const young = mon("charmander", 10), old = mon("charmander", 20);
  ok(levelEvoOptionsSrv(young).length === 0 && levelEvoOptionsSrv(old).join() === "charmeleon", "Charmander evolves at 16, not before");
  const v = inv({ party: [young, old] });
  ok(!runIntent(v, { kind: "mon:evolve", uid: young.uid!, to: "charmeleon" }).ok && young.species === "charmander", "too young: refused");
  ok(!runIntent(v, { kind: "mon:evolve", uid: old.uid!, to: "mewtwo" }).ok && old.species === "charmander", "into something else entirely: refused");
  const r = runIntent(v, { kind: "mon:evolve", uid: old.uid!, to: "charmeleon", ability: "Wonder Guard" });
  ok(r.ok && old.species === "charmeleon" && old.name === "Charmeleon" && r.evolvedTo === "charmeleon", "old enough: it evolves");
  ok(old.ability !== "Wonder Guard", "an ability the new form can't have is not taken from the client");
  const held = mon("charmander", 20, { heldItem: "Everstone" });
  ok(!runIntent(inv({ party: [held] }), { kind: "mon:evolve", uid: held.uid!, to: "charmeleon" }).ok, "an Everstone stops it");
  const eevee = mon("eevee", 5), pika = mon("pikachu", 5);
  const w = inv({ party: [eevee, pika], bag: { [AMIE_STONE]: 1 } });
  ok(!runIntent(w, { kind: "mon:evolve", uid: pika.uid!, to: "sylveon", item: AMIE_STONE }).ok && w.bag[AMIE_STONE] === 1, "the Amie Stone does nothing to a Pikachu");
  ok(!runIntent(w, { kind: "mon:evolve", uid: eevee.uid!, to: "mewtwo", item: AMIE_STONE }).ok, "and makes nothing but a Sylveon");
  ok(!runIntent(w, { kind: "mon:evolve", uid: eevee.uid!, to: "sylveon", item: "Potion" }).ok, "no other item stands in for it");
  ok(runIntent(w, { kind: "mon:evolve", uid: eevee.uid!, to: "sylveon", item: AMIE_STONE }).ok && eevee.species === "sylveon" && !(AMIE_STONE in w.bag), "on an Eevee it makes a Sylveon and is used up");
  const e2 = mon("eevee", 5);
  ok(!runIntent(inv({ party: [e2] }), { kind: "mon:evolve", uid: e2.uid!, to: "sylveon", item: AMIE_STONE }).ok && e2.species === "eevee", "without the stone, nothing");
}

{ // a stone evolution keeps an ability that carries over, whatever the client says (audit 2026-12-08:
  // the client's pick was always taken, so every evolution was a free choice of the Hidden Ability)
  const stone = "Thunder Stone";
  const make = () => mon("pikachu", 20);
  const a = make(), va = inv({ party: [a], bag: { [stone]: 1 } });
  const before = a.ability;
  const can = Object.values(dexSpecies("raichu")?.abilities ?? {});
  const pick = can.find((x) => x !== before) ?? can[0];
  const r = runIntent(va, { kind: "item:use", uid: a.uid!, item: stone, ability: pick });
  ok(r.ok && a.species === "raichu" && can.includes(before as string) && a.ability === before && !(stone in va.bag), `a Thunder Stone makes a Raichu that keeps its ${before}, not the client's ${pick}`);
  const b = make(), vb = inv({ party: [b], bag: { [stone]: 1 } });
  runIntent(vb, { kind: "item:use", uid: b.uid!, item: stone, ability: "Wonder Guard" });
  ok(b.species === "raichu" && can.includes(b.ability ?? ""), "but never an ability a Raichu can't have");
  const c = mon("snorlax", 30, { hp: 10 }), vc = inv({ party: [c], bag: { Potion: 1 } });
  const was = c.ability;
  runIntent(vc, { kind: "item:use", uid: c.uid!, item: "Potion", ability: "Wonder Guard" });
  ok(c.ability === was, "and an item that doesn't evolve anything never changes an ability");
}

// === the battle team =======================================================
{
  const a = mon("pikachu", 30, { heldItem: "Light Ball", hp: 40 }), b = mon("pidgey", 12);
  const sent = (m: SrvMon, over: object = {}) => ({ species: m.species, name: m.name, level: m.level, hp: m.hp, maxHp: m.maxHp, moves: m.moves, ivs: m.ivs, evs: m.evs, item: m.heldItem, nature: m.nature, ability: m.ability, ...over });
  const cheat = sent(a, { moves: [{ id: "spacialrend", pp: 5, maxPp: 5 }], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, item: "Leftovers", hp: 999, nature: "Timid" });
  const team = ownedBattleParty([cheat, sent(b)] as any, [a, b], false);
  ok(!!team && team[0].moves[0].id === a.moves[0].id && team[0].item === "Light Ball" && team[0].hp === 40 && team[0].nature === a.nature && team[0].ivs === a.ivs, "moves, item, HP, nature and IVs are the stored ones, whatever was sent");
  ok(!!team && team[0].moves !== a.moves && team[0].moves[0] !== a.moves[0], "and the battle gets its own copy of the moves");
  ok(ownedBattleParty([sent(b), sent(a)] as any, [a, b], false) === null, "the team in another order is not the stored team");
  ok(ownedBattleParty([sent(a)] as any, [a, b], false) === null, "nor is part of it");
  ok(ownedBattleParty([sent(a, { level: 99 }), sent(b)] as any, [a, b], false) === null, "nor the same Pokémon at another level");
  ok(ownedBattleParty([] as any, [], false) === null && ownedBattleParty(undefined, [a], false) === null, "no team is no battle");
  // The tower's Lv100 costume is the SERVER's since the audit of 2026-12-08 (a Lv9999 team was sent).
  const flat = ownedBattleParty([sent(a, { level: 9999, hp: 99999, maxHp: 99999 }), sent(b, { level: 100, hp: 200, maxHp: 200 })] as any, [a, b], true);
  ok(!!flat && flat[0].level === 100 && flat[0].hp === flat[0].maxHp && flat[0].maxHp < 1000 && flat[0].item === "Light Ball" && flat[0].moves[0].id === a.moves[0].id, `in the tower every Pokémon is Lv100 with its own HP bar, whatever was sent, the rest still stored (${flat?.[0].hp}/${flat?.[0].maxHp})`);
}

// === the load-time tidying =================================================
{
  const holder = mon("pikachu", 20, { heldItem: "Oran Berry" }), sash = mon("pidgey", 20, { heldItem: "Focus Sash (Permanent)" });
  const boxed = mon("zubat", 20, { heldItem: "Feather of Zapdos (Enhanced)" });
  const v = inv({
    bag: { "Oran Berry": 4, "Focus Sash (Permanent)": 1, "Focus Sash": 2, "Feather of Articuno (Enhanced)": 3, Potion: 1 },
    party: [holder, sash], itemBox: { items: [{ name: "Feather of Moltres (Enhanced)", qty: 2 }], pokemon: [boxed] },
  });
  ok(migrateInventory(v, true), "something to tidy");
  ok(!("Oran Berry" in v.bag) && holder.heldItem === undefined, "berries are gone, from the bag and from a Pokémon holding one");
  ok(v.bag["Focus Sash (Permanent)"] === 3 && !("Focus Sash" in v.bag) && sash.heldItem === "Focus Sash (Permanent)", "a save from the merged time: every sash it has is the lasting one");
  ok(v.bag["Feather of Articuno"] === 3 && v.itemBox.items[0].name === "Feather of Moltres" && boxed.heldItem === "Feather of Zapdos", "the feathers are one tier, in the bag, the Item Box and held");
  ok(v.bag.Potion === 1, "nothing else is touched");
  ok(!migrateInventory(v), "a second pass finds nothing");
  v.bag["Focus Sash"] = 2;
  ok(!migrateInventory(v) && v.bag["Focus Sash"] === 2 && v.bag["Focus Sash (Permanent)"] === 3, "once the save is marked, a Focus Sash bought since stays the one that is used up");
}

// === off: nothing changes ==================================================
{
  delete process.env.PP_OWN; delete process.env.PP_SHADOW;
  ok(!ownsInventory() && !shadowEnabled() && ownedInventory("w") === null, "unset, the server owns nothing");
  process.env.PP_SHADOW = "1";
  const saves = new Map<string, any>([["w", { bag: { Potion: 1 }, party: [mon("pikachu")] }]]);
  setInventoryStore({ get: (w) => saves.get(w), put: (w, p) => saves.set(w, { ...saves.get(w), ...p }) });
  seedShadow("w", saves.get("w"));
  shadowConsume("w", "Potion");
  ok(saves.get("w").bag.Potion === 1, "in the shadow phase the stored save is never written by these functions");
  ok(shadowWatch("w", { bag: {}, party: saves.get("w").party }).length === 0, "and the shadow is what moved");
}

// === on: the stored save is the copy =======================================
{
  process.env.PP_OWN = "1"; delete process.env.PP_SHADOW;
  ok(ownsInventory() && shadowEnabled(), "PP_OWN brings the shadow machinery with it");
  const a = mon("pikachu", 20, { hp: 5 }), b = mon("pidgey", 10);
  const saves = new Map<string, any>([["w", { money: 500, bag: { Potion: 2, Repel: 1 }, party: [a, b], storage: [] }]]);
  let writes = 0;
  setInventoryStore({ get: (w) => saves.get(w), put: (w, p) => { writes++; saves.set(w, { ...saves.get(w), ...p }); } });
  const stored = () => projectInventory(saves.get("w"));

  const r = shadowApply("w", { kind: "item:use", uid: a.uid!, item: "Potion" });
  ok(!!r?.ok && stored().bag.Potion === 1 && stored().party[0].hp > 5 && writes === 1, "an intent changes the stored save and writes it");
  ok(saves.get("w").money === 500, "and leaves the rest of the save alone");
  const before = writes;
  const no = shadowApply("w", { kind: "item:use", uid: a.uid!, item: "Master Ball" });
  ok(!!no && !no.ok && writes === before, "a refused intent writes nothing, and says so");
  shadowConsume("w", "Repel");
  ok(!("Repel" in stored().bag), "an item thrown in battle leaves the stored bag");
  const bagNow = JSON.stringify(stored().bag);
  shadowSpent("w", "Potion"); shadowGrant("w", [{ item: "Nugget", qty: 5 }]); shadowPurchase("w", { coin: null, cost: 0, item: "Bike" });
  ok(JSON.stringify(stored().bag) === bagNow, "what the room already stored is not applied a second time");
  shadowTower("w", { won: true, tokens: 3, boss: false });
  ok(stored().bag["Tower Token"] === 3 && stored().party[0].hp === stored().party[0].maxHp, "a tower win pays its tokens and heals, in the stored save");
  shadowBattle("w", { result: "lose", partyState: [{ pid: 0, hp: 0, status: "", pp: [] }, { pid: 1, hp: 3, status: "", pp: [] }] });
  ok(stored().party[0].hp === 0 && stored().party[1].hp === 3, "a battle's damage lands in the stored party");
  const hap = stored().party[1].happiness;
  shadowWalk("w");
  ok(stored().party[1].happiness >= hap, "a walk tick reaches the stored party");
  shadowAdminGrant("w", { item: "Rare Candy", qty: 4 });
  shadowAdminGrant("w", { mon: mon("mew", 50) });
  ok(stored().bag["Rare Candy"] === 4 && stored().party.length === 3 && stored().party[2].species === "mew", "an admin's gift lands in the stored save");
  const mew = stored().party[2];
  ok(shadowAdminSet("w", { ...mew, level: 100, nature: "Timid" }) && stored().party[2].level === 100 && stored().party[2].nature === "Timid" && stored().party[2].uid === mew.uid, "an admin's edit of that Pokémon replaces the stored one, same uid");
  ok(stored().party.length === 3, "and adds nothing");
  ok(!shadowAdminSet("w", { ...mew, uid: "not-mine", level: 1 }) && stored().party[2].level === 100, "a Pokémon the account doesn't hold is not written");
  ok(!shadowAdminSet("w", undefined), "nor is nothing at all");

  // a client save that disagrees: reported once it has settled, and the stored save does not follow it
  const lie = { bag: { "Master Ball": 99 }, party: stored().party, storage: [] };
  ok(shadowWatch("w", lie, { now: 1000 }).length === 0, "a fresh mismatch is given time");
  const ripe = shadowWatch("w", lie, { now: 1000 + SETTLE_MS });
  ok(ripe.some((d) => d.includes("Master Ball")), "a settled one is reported");
  ok(!("Master Ball" in stored().bag) && stored().bag["Rare Candy"] === 4, "and the stored save is not moved by it");
  ok(ownedInventory("w")!.bag["Rare Candy"] === 4, "the stored inventory is what the client is sent");
  ok(shadowWatch("w", { bag: stored().bag, party: stored().party, storage: [] }, { now: 99_000 }).length === 0, "a client that took it agrees");
}

// === party order is part of the comparison =================================
{
  const a = mon("pikachu"), b = mon("pidgey");
  const d = diffInventories(inv({ party: [a, b] }), inv({ party: [{ ...b }, { ...a }] }));
  ok(d.length === 1 && d[0].startsWith("party order"), "the same Pokémon in another order is a mismatch");
  ok(diffInventories(inv({ party: [a, b] }), inv({ party: [{ ...a }, { ...b }] })).length === 0, "the same order is not");
  ok(!diffInventories(inv({ party: [a, b] }), inv({ party: [{ ...a }] })).some((x) => x.startsWith("party order")), "a missing Pokémon is reported as missing, not as an order");
}

delete process.env.PP_OWN;
setInventoryStore(null);
console.log(`own: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
