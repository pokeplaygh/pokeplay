// Stage 3f slice ② — run with: npx tsx src/intents.test.ts
// The single-wallet intent runner: bag-ownership gating + consumption + Item Box
// claim flow, on top of the 3c/3d engines.
import { buildCaughtMon, srvMoveSlot, type SrvMon } from "./progression.js";
import { type Inventory, type ItemBox } from "./inventory.js";
import { runIntent, tutorFee } from "./intents.js";
import { beforeCraft, boundAfterCraft } from "./bound.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mon = (sp: string, lvl = 20, over: Partial<SrvMon> = {}): SrvMon => Object.assign(buildCaughtMon(sp, lvl, false, "Red")!, over);
const box = (): ItemBox => ({ items: [], pokemon: [] });
const inv = (over: Partial<Inventory> = {}): Inventory => ({ bag: {}, party: [], storage: [], itemBox: box(), ...over });

// === item:use — bag gating + consumption ==================================
{
  const m = mon("snorlax", 30, { hp: 10 });
  const v = inv({ party: [m], bag: { Potion: 2 } });
  const r = runIntent(v, { kind: "item:use", uid: m.uid!, item: "Potion" });
  ok(r.ok && r.changed && m.hp === 30, "Potion heals the party mon");
  ok(v.bag.Potion === 1, "Potion consumed from the bag");
}
// can't use an item you don't own (the core anti-cheat)
{
  const m = mon("pikachu", 20, { hp: 1 });
  const v = inv({ party: [m], bag: {} });
  const r = runIntent(v, { kind: "item:use", uid: m.uid!, item: "Potion" });
  ok(!r.ok && !r.changed && m.hp === 1, "using an item you don't have is rejected (no heal, no bag change)");
}
// engine-rejected use doesn't consume (full HP)
{
  const m = mon("pikachu", 20);
  const v = inv({ party: [m], bag: { Potion: 1 } });
  const r = runIntent(v, { kind: "item:use", uid: m.uid!, item: "Potion" });
  ok(!r.ok && v.bag.Potion === 1, "a no-op use (full HP) keeps the item");
}
// unknown uid
{
  const v = inv({ party: [mon("pikachu")], bag: { Potion: 1 } });
  ok(!runIntent(v, { kind: "item:use", uid: "nope", item: "Potion" }).ok, "item:use on a uid you don't own is rejected");
}
// Nincada's shell: Ninjask, and a Shedinja where the party has room (the original's rule)
{
  const n = mon("nincada", 20, { shiny: true, nature: "Jolly" });
  const v = inv({ party: [n, mon("pidgey", 5)] });
  const r = runIntent(v, { kind: "mon:evolve", uid: n.uid!, to: "ninjask" });
  const shell = v.party[2];
  ok(r.ok && r.alsoGot === "shedinja" && n.species === "ninjask" && v.party.length === 3 && shell?.species === "shedinja", "Nincada becomes Ninjask and leaves a Shedinja in the free slot");
  ok(!!shell && shell.level === 20 && shell.shiny === true && shell.nature === "Jolly" && JSON.stringify(shell.ivs) === JSON.stringify(n.ivs) && shell.uid !== n.uid, "…which is Nincada over again: level, IVs, nature and shininess");
  const full = mon("nincada", 20);
  const v6 = inv({ party: [full, ...[1, 2, 3, 4, 5].map(() => mon("pidgey", 5))] });
  const r6 = runIntent(v6, { kind: "mon:evolve", uid: full.uid!, to: "ninjask" });
  ok(r6.ok && !r6.alsoGot && v6.party.length === 6 && full.species === "ninjask", "with a full party there is no Shedinja");
  const b = mon("bulbasaur", 16), vb = inv({ party: [b] });
  ok(runIntent(vb, { kind: "mon:evolve", uid: b.uid!, to: "ivysaur" }).ok && vb.party.length === 1, "and no other evolution leaves anything behind");
  const direct = mon("nincada", 20);
  ok(!runIntent(inv({ party: [direct] }), { kind: "mon:evolve", uid: direct.uid!, to: "shedinja" }).ok && direct.species === "nincada", "Shedinja can't be asked for outright");
  const mk2 = mon("mantyke", 10), vm = inv({ party: [mk2] });
  ok(!runIntent(vm, { kind: "mon:evolve", uid: mk2.uid!, to: "mantine" }).ok, "Mantyke alone doesn't evolve");
  vm.party.push(mon("remoraid", 5));
  ok(runIntent(vm, { kind: "mon:evolve", uid: mk2.uid!, to: "mantine" }).ok && mk2.species === "mantine", "…with a Remoraid in the party it does");
}
// evolution stone surfaces evolvedTo + consumes
{
  const eevee = mon("eevee", 25);
  const v = inv({ party: [eevee], bag: { "Water Stone": 1 } });
  const r = runIntent(v, { kind: "item:use", uid: eevee.uid!, item: "Water Stone" });
  ok(r.ok && r.evolvedTo === "vaporeon" && eevee.species === "vaporeon" && !("Water Stone" in v.bag), "Water Stone evolves + is consumed + reports evolvedTo");
}

// === held items — bag <-> mon ============================================
{
  const m = mon("pikachu", 20);
  const v = inv({ party: [m], bag: { Leftovers: 1, Everstone: 1 } });
  ok(runIntent(v, { kind: "item:give-held", uid: m.uid!, item: "Leftovers" }).ok && m.heldItem === "Leftovers" && !("Leftovers" in v.bag), "give-held moves the item from bag to mon");
  const r = runIntent(v, { kind: "item:give-held", uid: m.uid!, item: "Everstone" });
  ok(r.ok && m.heldItem === "Everstone" && v.bag.Leftovers === 1 && !("Everstone" in v.bag), "swapping held returns the old item to the bag");
  ok(runIntent(v, { kind: "item:take-held", uid: m.uid! }).ok && !m.heldItem && v.bag.Everstone === 1, "take-held returns the item to the bag");
  ok(!runIntent(v, { kind: "item:give-held", uid: m.uid!, item: "Potion" }).ok, "can't give a held item you don't have");
}

// === TM teaching — consume TM, gate on ownership =========================
{
  const m = mon("pikachu", 30); m.moves = [srvMoveSlot("tackle")];
  const v = inv({ party: [m], bag: { "TM24 - Thunderbolt": 1 } });
  const r = runIntent(v, { kind: "item:teach", uid: m.uid!, item: "TM24 - Thunderbolt" });
  ok(r.ok && m.moves.some((x) => x.id === "thunderbolt") && !("TM24 - Thunderbolt" in v.bag), "TM teaches + is consumed");
  const m2 = mon("rattata", 20);
  const v2 = inv({ party: [m2], bag: { "TM24 - Thunderbolt": 1 } });
  ok(!runIntent(v2, { kind: "item:teach", uid: m2.uid!, item: "TM24 - Thunderbolt" }).ok && v2.bag["TM24 - Thunderbolt"] === 1, "an incompatible TM teach is rejected + not consumed");
}

// === move:tutor (tickets / tutors) =======================================
{
  // Wish is an egg move of Pichu's (Gen 7), so the Egg Move Tutor teaches it to a Pikachu.
  const pik = mon("pikachu", 30); pik.moves = [srvMoveSlot("tackle")];
  const v = inv({ party: [pik], bag: { "Egg Move Ticket": 1 } });
  const r = runIntent(v, { kind: "move:tutor", uid: pik.uid!, moveId: "wish", ticket: "Egg Move Ticket" });
  ok(r.ok && pik.moves.some((m) => m.id === "wish") && !("Egg Move Ticket" in v.bag), "tutor teaches a tutorable move + consumes the ticket");
}
// can't teach an unlearnable move
{
  const rat = mon("rattata", 20);
  const v = inv({ party: [rat], bag: { "Tutor Move Ticket": 1 } });
  ok(!runIntent(v, { kind: "move:tutor", uid: rat.uid!, moveId: "blastburn", ticket: "Tutor Move Ticket" }).ok && v.bag["Tutor Move Ticket"] === 1, "an unlearnable tutor move is rejected + ticket kept");
}
// can't tutor without owning the ticket
{
  const pik = mon("pikachu", 30);
  ok(!runIntent(inv({ party: [pik], bag: {} }), { kind: "move:tutor", uid: pik.uid!, moveId: "wish", ticket: "Egg Move Ticket" }).ok, "tutor without the ticket is rejected");
}
// full moveset needs a forget slot; money/free tutors carry no ticket
{
  const pik = mon("pikachu", 40); pik.moves = ["tackle", "growl", "tailwhip", "thundershock"].map(srvMoveSlot);
  const v = inv({ party: [pik] });
  ok(!runIntent(v, { kind: "move:tutor", uid: pik.uid!, moveId: "quickattack" }).ok, "full moveset tutor without a forget slot is rejected");
  ok(runIntent(v, { kind: "move:tutor", uid: pik.uid!, moveId: "quickattack", forgetSlot: 1 }).ok && pik.moves[1].id === "quickattack", "the Move Relearner (no ticket) teaches a level-up move over a forgotten one");
}
// each tutor teaches from its own list and no other (2026-12-07)
{
  const fresh = (species = "pikachu", ability = "Static") => { const m = mon(species, 40); m.moves = [srvMoveSlot("tackle")]; m.ability = ability; return m; };
  const tries = (m: any, moveId: string, ticket?: string) => runIntent(inv({ party: [m], bag: ticket ? { [ticket]: 1 } : {} }), { kind: "move:tutor", uid: m.uid!, moveId, ticket }).ok;
  ok(!tries(fresh(), "wish"), "an egg move can't be had with no ticket");
  ok(!tries(fresh(), "wish", "Tutor Move Ticket") && !tries(fresh(), "wish", "Transfer Move Ticket"), "nor with another tutor's ticket");
  ok(!tries(fresh(), "wish", "Rare Candy"), "nor with something that isn't a ticket");
  ok(tries(fresh(), "irontail", "Tutor Move Ticket") && !tries(fresh(), "irontail", "Egg Move Ticket"), "a Gen 7 tutor move takes the Tutor Move Ticket");
  ok(tries(fresh("raichu"), "wish", "Egg Move Ticket"), "an evolved Pokémon gets the egg moves of what it evolved from");
  // Transfer moves: "Generation 1+2 ... MUST have their hidden ability", "3+4 ... must NOT"
  ok(tries(fresh("pikachu", "Lightning Rod"), "bide", "Transfer Move Ticket") && !tries(fresh(), "bide", "Transfer Move Ticket"), "a Gen 1-2 transfer move needs the hidden ability");
  ok(tries(fresh(), "captivate", "Transfer Move Ticket") && !tries(fresh("pikachu", "Lightning Rod"), "captivate", "Transfer Move Ticket"), "a Gen 3-4 one can't be taught with it");
  ok(tries(fresh(), "bodyslam", "Transfer Move Ticket") && tries(fresh("pikachu", "Lightning Rod"), "bodyslam", "Transfer Move Ticket"), "one from both, or from Gen 5-6, goes with either ability");
  ok(!tries(fresh(), "thunderbolt", "Transfer Move Ticket"), "a move with an ordinary Gen 7 way to learn it is no transfer move");
  // the Pre-Evo tutor: only what the evolved form can't learn itself, and for 50,000
  const bee = fresh("beedrill");
  const v = inv({ party: [bee] });
  ok(tutorFee(v, { kind: "move:tutor", uid: bee.uid!, moveId: "poisonsting" }) === 50000 && runIntent(v, { kind: "move:tutor", uid: bee.uid!, moveId: "poisonsting" }).ok, "the Pre-Evo tutor teaches Beedrill Weedle's Poison Sting, for 50,000");
  const rai = fresh("raichu");
  ok(tutorFee(inv({ party: [rai] }), { kind: "move:tutor", uid: rai.uid!, moveId: "nuzzle" }) === 50000, "level-up moves are the Gen 7 ones, so Raichu pays the Pre-Evo tutor for Pikachu's Nuzzle (free only in Gen 8)");
  ok(tutorFee(v, { kind: "move:tutor", uid: bee.uid!, moveId: "blastburn" }) === -1 && !runIntent(v, { kind: "move:tutor", uid: bee.uid!, moveId: "blastburn" }).ok, "but no move that neither he nor the Relearner teaches");
  const pik = fresh();
  ok(tutorFee(inv({ party: [pik] }), { kind: "move:tutor", uid: pik.uid!, moveId: "quickattack" }) === 0 && tutorFee(inv({ party: [pik], bag: { "Egg Move Ticket": 1 } }), { kind: "move:tutor", uid: pik.uid!, moveId: "wish", ticket: "Egg Move Ticket" }) === 0, "the Relearner and the ticket tutors take no money");
}

// === box deposit / withdraw / swap =======================================
{
  const a = mon("pikachu"), b = mon("bulbasaur");
  const v = inv({ party: [a, b] });
  ok(runIntent(v, { kind: "box:deposit", partyIndex: 1 }).ok && v.party.length === 1 && v.storage[0] === b, "deposit moves party→box");
  ok(runIntent(v, { kind: "box:withdraw", boxIndex: 0 }).ok && v.party.length === 2 && v.storage.length === 0, "withdraw moves box→party");
  ok(!runIntent(inv({ party: [mon("pidgey")] }), { kind: "box:deposit", partyIndex: 0 }).ok, "can't deposit your last party mon");
  const sw = inv({ party: [mon("rattata"), mon("caterpie")], storage: [mon("weedle")] });
  ok(runIntent(sw, { kind: "box:swap", partyIndex: 0, boxIndex: 0 }).ok && sw.party[0].species === "weedle" && sw.storage[0].species === "rattata", "swap exchanges party↔box");
}

// === craft ===============================================================
{
  const v = inv({ bag: { "Moon Stone": 1 } });
  const r = runIntent(v, { kind: "craft", ingredients: ["Moon Stone"] });
  ok(r.ok && r.crafted === "Stardust" && v.bag.Stardust === 1 && !("Moon Stone" in v.bag), "craft consumes ingredients + adds product");
  ok(!runIntent(inv({ bag: {} }), { kind: "craft", ingredients: ["Moon Stone"] }).ok, "can't craft without materials");
}

// === itembox:receive =====================================================
{
  const claimMon = mon("mew", 50);
  const v = inv({ party: [mon("pikachu")], bag: { Potion: 1 }, itemBox: { items: [{ name: "Ultra Ball", qty: 3 }, { name: "Potion", qty: 2 }], pokemon: [claimMon] } });
  ok(runIntent(v, { kind: "itembox:receive", tab: "items" }).ok && v.bag["Ultra Ball"] === 3 && v.bag.Potion === 3 && v.itemBox.items.length === 0, "receive items → bag (stacks), Item Box emptied");
  ok(runIntent(v, { kind: "itembox:receive", tab: "pokemon" }).ok && v.party.includes(claimMon) && v.itemBox.pokemon.length === 0, "receive Pokémon → party");
  ok(!runIntent(v, { kind: "itembox:receive", tab: "items" }).ok, "receiving an empty tab is rejected");
}
// claim Pokémon with a full party → overflow to box
{
  const claim = mon("mewtwo", 70);
  const full = Array.from({ length: 6 }, () => mon("rattata"));
  const v = inv({ party: full, itemBox: { items: [], pokemon: [claim] } });
  runIntent(v, { kind: "itembox:receive", tab: "pokemon" });
  ok(v.storage.includes(claim), "claimed Pokémon overflow to the box when the party is full");
}

// heal: the whole party back to full HP and PP, status cleared; the box is left alone
{
  const hurt = mon("pikachu", 20), boxed = mon("rattata", 5);
  hurt.hp = 1; hurt.status = "psn"; hurt.moves[0].pp = 0;
  boxed.hp = 1;
  const v = inv({ party: [hurt, mon("eevee", 10)], storage: [boxed] });
  const out = runIntent(v, { kind: "heal" });
  ok(out.ok && hurt.hp === hurt.maxHp && hurt.status === "" && hurt.moves[0].pp === hurt.moves[0].maxPp, "heal restores HP and PP and clears status");
  ok(boxed.hp === 1, "heal doesn't reach the PC box");
}

// === item:forget — the Amnesia Potion ======================================
{
  const m = mon("snorlax", 40);
  m.moves = ["tackle", "rest", "snore", "bodyslam"].map((id) => srvMoveSlot(id));
  const v = inv({ party: [m], bag: { "Amnesia Potion (untradeable)": 2, Potion: 1 } });
  const shrink = runIntent(v, { kind: "moves:set", uid: m.uid!, moves: ["tackle", "rest", "snore"] });
  ok(!shrink.ok && m.moves.length === 4, "the move editor can't make a Pokémon forget a move");
  ok(runIntent(v, { kind: "moves:set", uid: m.uid!, moves: ["rest", "tackle", "snore", "bodyslam"] }).ok, "but it still reorders");
  const r = runIntent(v, { kind: "item:forget", uid: m.uid!, item: "Amnesia Potion (untradeable)", slot: 1 });
  ok(r.ok && m.moves.map((x) => x.id).join() === "rest,snore,bodyslam" && v.bag["Amnesia Potion (untradeable)"] === 1, "the potion takes the chosen move and is used up");
  ok(!runIntent(v, { kind: "item:forget", uid: m.uid!, item: "Potion", slot: 0 }).ok && m.moves.length === 3, "another item can't do it");
  ok(!runIntent(v, { kind: "item:forget", uid: m.uid!, item: "Amnesia Potion (untradeable)", slot: 7 }).ok && v.bag["Amnesia Potion (untradeable)"] === 1, "a slot it doesn't have is refused, potion kept");
  ok(runIntent(v, { kind: "item:forget", uid: m.uid!, item: "Amnesia Potion (untradeable)", slot: 0 }).ok && !v.bag["Amnesia Potion (untradeable)"], "a second one takes another");
  ok(!runIntent(v, { kind: "item:forget", uid: m.uid!, item: "Amnesia Potion (untradeable)", slot: 0 }).ok && m.moves.length === 2, "and none left is refused");
  // a move level-up wouldn't give back stays in the bank and can be put back; a stranger can't
  const t = mon("snorlax", 40);
  t.moves = ["tackle", "rest", "icebeam"].map((id) => srvMoveSlot(id));
  const tv = inv({ party: [t], bag: { "Amnesia Potion (untradeable)": 1 } });
  ok(runIntent(tv, { kind: "item:forget", uid: t.uid!, item: "Amnesia Potion (untradeable)", slot: 2 }).ok && (t.bank ?? []).join() === "icebeam", "a forgotten TM move is kept in the bank");
  // ...and so is a move a TM is taught over: the bank holds every move it has known
  const tm = mon("snorlax", 40);
  tm.moves = ["tackle", "rest", "snore", "icebeam"].map((id) => srvMoveSlot(id));
  const tmv = inv({ party: [tm], bag: { "TM24 - Thunderbolt": 1 } });
  const taught = runIntent(tmv, { kind: "item:teach", uid: tm.uid!, item: "TM24 - Thunderbolt", forgetSlot: 3 });
  ok(taught.ok && (tm.bank ?? []).join() === "icebeam" && runIntent(tmv, { kind: "moves:set", uid: tm.uid!, moves: ["tackle", "rest", "snore", "icebeam"] }).ok && (tm.bank ?? []).includes("thunderbolt"), "a move taught over goes to the bank, and swapping it back banks the other: " + taught.message);
  ok(runIntent(tv, { kind: "moves:set", uid: t.uid!, moves: ["tackle", "icebeam"] }).ok && t.moves.map((x) => x.id).join() === "tackle,icebeam", "and can be put back from it");
  ok(!runIntent(tv, { kind: "moves:set", uid: t.uid!, moves: ["tackle", "thunderbolt"] }).ok, "a move it never knew still can't be set");
  // the Ability Capsule: the server rolls one of the species' OTHER abilities; the client's pick is ignored
  const c2 = mon("snorlax", 40, { ability: "Immunity" });
  const cv = inv({ party: [c2], bag: { "Ability Capsule (untradeable)": 40 } });
  const got = new Set<string>();
  for (let i = 0; i < 30; i++) { const before = c2.ability; ok(runIntent(cv, { kind: "item:use", uid: c2.uid!, item: "Ability Capsule (untradeable)", ability: "Levitate" }).ok && c2.ability !== before, "capsule " + i + ": a change (" + c2.ability + ")"); got.add(String(c2.ability)); }
  ok([...got].every((a) => ["Immunity", "Thick Fat", "Gluttony"].includes(a)) && got.size === 3 && cv.bag["Ability Capsule (untradeable)"] === 10, "only the species' own abilities, never the one asked for, a capsule each: " + [...got]);
  const mew = mon("unown", 70); const mv = inv({ party: [mew], bag: { "Ability Capsule": 1 } });
  ok(!runIntent(mv, { kind: "item:use", uid: mew.uid!, item: "Ability Capsule" }).ok && mv.bag["Ability Capsule"] === 1, "no effect on a one-ability species, capsule kept");
  const one = mon("pikachu", 20); one.moves = [srvMoveSlot("thundershock")];
  const w = inv({ party: [one], bag: { "Amnesia Potion (untradeable)": 1 } });
  ok(!runIntent(w, { kind: "item:forget", uid: one.uid!, item: "Amnesia Potion (untradeable)", slot: 0 }).ok && one.moves.length === 1, "a Pokémon keeps its last move");
  const c = inv({ bag: { Potion: 1, "EV Reset": 3 } });
  ok(runIntent(c, { kind: "craft", ingredients: ["Potion", "EV Reset"] }).ok && c.bag["Amnesia Potion (untradeable)"] === 1, "crafted from a Potion and three EV Resets");
}

// === crafting with untradeable (bound) ingredients: the product is bound too (review 2026-12-23) ===
{
  const L = "Ancient Key (Loop Half)", T = "Ancient Key (Tooth Half)";
  // one bound Loop Half, nothing spare: the craft has to use it
  const a = inv({ bag: { [L]: 1, [T]: 1 }, bound: { [L]: 1 } });
  const a0 = beforeCraft(a)!;
  ok(runIntent(a, { kind: "craft", ingredients: [L, T] }).ok, "bound ingredient: crafted");
  const ab = boundAfterCraft(a0, a, "Ancient Key");
  ok(!!ab && ab["Ancient Key"] === 1 && !ab[L], "a craft that used a bound copy makes a bound product, and the used count is gone");
  // a spare tradeable copy: that one is spent, the bound one stays, the product is free
  const b = inv({ bag: { [L]: 2, [T]: 1 }, bound: { [L]: 1 } });
  const b0 = beforeCraft(b)!;
  runIntent(b, { kind: "craft", ingredients: [L, T] });
  ok(boundAfterCraft(b0, b, "Ancient Key") === null && b.bag[L] === 1, "a spare tradeable copy is spent first: nothing new is bound");
  // nothing bound at all: nothing to remember
  ok(beforeCraft(inv({ bag: { [L]: 1, [T]: 1 } })) === null, "no bound items: crafting is untouched");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
