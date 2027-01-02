// Stage 3d verification — run with: npx tsx src/storage.test.ts
// Confirms server-side PC storage (box.ts) + crafting (crafting.ts) match the
// client (state.ts withdraw/deposit/addToParty + ui.ts craftMatch/doCraft).
import { buildCaughtMon, type SrvMon } from "./progression.js";
import { depositToBox, withdrawFromBox, addMonToParty, swapPartyBox, PARTY_MAX } from "./box.js";
import { matchRecipe, craft } from "./crafting.js";

let pass = 0, fail = 0;
const ok = (cond: boolean, msg: string) => { if (cond) { pass++; } else { fail++; console.error("  ✗ " + msg); } };
const mon = (sp: string, lvl = 10): SrvMon => buildCaughtMon(sp, lvl, false, "Red")!;
const names = (a: SrvMon[]) => a.map((m) => m.species);

// === PC STORAGE ============================================================
// deposit
{
  const party = [mon("pikachu"), mon("bulbasaur"), mon("squirtle")];
  const box: SrvMon[] = [];
  const r = depositToBox(party, box, 1); // deposit bulbasaur
  ok(r.ok && r.to === "box", "deposit succeeds");
  ok(party.length === 2 && box.length === 1 && box[0].species === "bulbasaur", "bulbasaur moved party→box");
  ok(names(party).join() === "pikachu,squirtle", "remaining party order preserved");
}
// can't deposit your last
{
  const party = [mon("pikachu")];
  const box: SrvMon[] = [];
  ok(!depositToBox(party, box, 0).ok, "can't deposit your last Pokémon");
  ok(party.length === 1 && box.length === 0, "party/box unchanged after rejected deposit");
}
// bad index
{
  const party = [mon("a", 5), mon("b", 5)];
  ok(!depositToBox(party, [], 9).ok, "deposit with a bad index → rejected");
  ok(!depositToBox(party, [], -1).ok, "deposit with a negative index → rejected");
}
// withdraw
{
  const party = [mon("pikachu")];
  const box = [mon("mew"), mon("dratini")];
  const r = withdrawFromBox(party, box, 0); // withdraw mew
  ok(r.ok && r.to === "party", "withdraw succeeds");
  ok(party.length === 2 && party[1].species === "mew" && box.length === 1 && box[0].species === "dratini", "mew moved box→party");
}
// party full
{
  const party = Array.from({ length: PARTY_MAX }, () => mon("rattata"));
  const box = [mon("mew")];
  ok(!withdrawFromBox(party, box, 0).ok, "can't withdraw into a full party");
  ok(party.length === 6 && box.length === 1, "unchanged after rejected withdraw");
}
ok(!withdrawFromBox([mon("a")], [], 0).ok, "withdraw from an empty box slot → rejected");

// no creation/duplication across a deposit+withdraw round-trip
{
  const party = [mon("pikachu"), mon("eevee")];
  const box: SrvMon[] = [];
  const total = party.length + box.length;
  depositToBox(party, box, 1);
  withdrawFromBox(party, box, 0);
  ok(party.length + box.length === total, "round-trip conserves the Pokémon count (no dupes)");
}

// addMonToParty: into party when room, into box when full
{
  const party = [mon("pikachu")];
  const box: SrvMon[] = [];
  ok(addMonToParty(party, box, mon("caterpie")).to === "party", "caught with room → party");
  const full = Array.from({ length: PARTY_MAX }, () => mon("rattata"));
  const r = addMonToParty(full, box, mon("snorlax"));
  ok(r.to === "box" && box[0].species === "snorlax", "caught with a full party → box");
}

// swap party↔box
{
  const party = [mon("pikachu"), mon("charmander")];
  const box = [mon("mewtwo")];
  const r = swapPartyBox(party, box, 1, 0);
  ok(r.ok && party[1].species === "mewtwo" && box[0].species === "charmander", "swap exchanges the two Pokémon");
  ok(party.length === 2 && box.length === 1, "swap keeps both sizes the same");
  ok(!swapPartyBox(party, box, 5, 0).ok && !swapPartyBox(party, box, 0, 9).ok, "swap with a bad index → rejected");
}

// === CRAFTING ==============================================================
// match by exact ingredient-name set
ok(matchRecipe(["Moon Stone"])?.craftedItem === "Stardust", "single-ingredient recipe matches");
// the original's tool recipes (restored 2026-12-07)
ok(matchRecipe(["Super Rod", "Steel Wire", "Metal Coat"])?.craftedItem === "Steel Rod" && matchRecipe(["Steel Rod", "Master Ball"])?.craftedItem === "Master Rod", "Steel Rod and Master Rod are crafted");
ok(matchRecipe(["Super Pickaxe", "Steel Wire", "Metal Coat"])?.craftedItem === "Steel Pickaxe" && matchRecipe(["Steel Pickaxe", "Master Ball"])?.craftedItem === "Master Pickaxe", "and so are the Steel and Master Pickaxe");
ok(matchRecipe(["Stardust", "Silk"])?.craftedItem === "Ability Capsule", "multi-ingredient recipe matches");
ok(matchRecipe(["Silk", "Stardust"])?.craftedItem === "Ability Capsule", "match is order-independent");
ok(matchRecipe(["Silk"]) === null, "a partial ingredient set matches nothing");
ok(matchRecipe(["Rare Candy"]) === null, "an unknown ingredient set matches nothing");
ok(matchRecipe([]) === null, "an empty grid matches nothing");

// craft consumes ingredients + adds the product
{
  const bag: Record<string, number> = { "Moon Stone": 2 };
  const r = craft(bag, ["Moon Stone"]);
  ok(r.ok && r.crafted === "Stardust" && r.quantity === 1, "craft Stardust");
  ok(bag["Moon Stone"] === 1 && bag["Stardust"] === 1, "ingredient consumed, product added");
}
// ingredient fully consumed → key removed
{
  const bag: Record<string, number> = { "Moon Stone": 1 };
  craft(bag, ["Moon Stone"]);
  ok(!("Moon Stone" in bag), "ingredient key removed when it hits 0");
}
// quantity>1 ingredient enforced
{
  const bag: Record<string, number> = { "Legendary Bait": 1, "Fire Stone": 2 }; // needs 3 Fire Stone
  const r = craft(bag, ["Legendary Bait", "Fire Stone"]);
  ok(!r.ok, "craft rejected without enough of a qty>1 ingredient");
  ok(bag["Fire Stone"] === 2 && bag["Legendary Bait"] === 1, "nothing consumed on a rejected craft");
  bag["Fire Stone"] = 3;
  const r2 = craft(bag, ["Legendary Bait", "Fire Stone"]);
  ok(r2.ok && bag["Fire Stone"] === undefined && bag["Legendary Bait"] === undefined && bag["Fire Stone (Enhanced)"] === 1, "craft consumes 3 Fire Stone + 1 Bait → product");
}
// can't craft what you don't have
{
  const bag: Record<string, number> = {};
  ok(!craft(bag, ["Moon Stone"]).ok, "craft with an empty bag → rejected");
  ok(!("Stardust" in bag), "no product fabricated on a rejected craft");
}
// untradeable products flagged
{
  const enh = craft({ "Legendary Bait": 1, "Fire Stone": 3 }, ["Legendary Bait", "Fire Stone"]);
  ok(typeof enh.untradeable === "boolean", "craft result reports tradability for the UI confirm");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
