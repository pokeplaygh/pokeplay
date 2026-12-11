// Dev Panel edits — run with: npx tsx src/devpanel.test.ts
import { devEdit, devLog, devLogEntries, playerView, resetDevLog } from "./devpanel.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mon = (uid: string, name: string, level = 10, shiny = false) => ({ uid, species: name.toLowerCase(), name, level, exp: 0, hp: 1, maxHp: 1, shiny, moves: [{ id: "tackle" }], ivs: { hp: 31, atk: 31, def: 0, spa: 0, spd: 0, spe: 0 }, evs: {}, nature: "Bold", status: "", happiness: 0, catcher: "Ash" });
const blob = {
  name: "Ash", money: 500, party: [mon("a", "Pikachu"), mon("b", "Gyarados", 40, true)], storage: [mon("c", "Rattata")],
  bag: { "Poke Ball": 10, "Rare Candy": 2 }, itemBox: { items: [{ name: "Master Ball", qty: 1 }], pokemon: [mon("d", "Mew", 5)] },
};

const v = playerView("W", blob, { online: true, map: 3, isAdmin: false, credits: 7 });
ok(v.name === "Ash" && v.party.length === 2 && v.storage.length === 1 && v.boxMons.length === 1 && v.bag.length === 2 && v.party[1].shiny && v.party[0].ivTotal === 62 && v.party[0].moves[0] === "tackle", "the view lists party, PC, bag and Item Box");

let r = devEdit(blob, { where: "party", uid: "b" });
ok(!r.error && (r.patch!.party as any[]).length === 1 && (r.patch!.party as any[])[0].uid === "a" && /shiny Gyarados Lv 40/.test(r.did!), "a party Pokémon is deleted by uid");
ok(blob.party.length === 2, "the save itself is not touched (pure)");
ok(!!devEdit({ ...blob, party: [mon("a", "Pikachu")] }, { where: "party", uid: "a" }).error, "the last party Pokémon stays");
ok(!!devEdit(blob, { where: "party", uid: "zzz" }).error, "a Pokémon that isn't there");
r = devEdit(blob, { where: "storage", index: 0 });
ok(!r.error && (r.patch!.storage as any[]).length === 0, "a PC Pokémon by index");
r = devEdit(blob, { where: "boxMons", uid: "d" });
ok(!r.error && (r.patch!.itemBox as any).pokemon.length === 0 && (r.patch!.itemBox as any).items.length === 1, "an Item Box Pokémon, keeping its items");
r = devEdit(blob, { where: "bag", item: "Rare Candy", qty: 50 });
ok(!r.error && (r.patch!.bag as any)["Rare Candy"] === 50 && (r.patch!.bag as any)["Poke Ball"] === 10, "set an item's count");
r = devEdit(blob, { where: "bag", item: "Rare Candy", qty: 0 });
ok(!r.error && !("Rare Candy" in (r.patch!.bag as any)), "0 deletes it");
ok(!!devEdit(blob, { where: "bag", item: "Nugget", qty: 3 }).error, "only items they have");
r = devEdit(blob, { where: "boxItems", item: "Master Ball", qty: 0 });
ok(!r.error && (r.patch!.itemBox as any).items.length === 0 && (r.patch!.itemBox as any).pokemon.length === 1, "an Item Box item");
ok(devEdit(blob, { where: "bag", item: "Poke Ball", qty: 1e12 }).patch!.bag!["Poke Ball" as never] === 999_999, "counts are capped");

resetDevLog();
for (let i = 0; i < 1005; i++) devLog("dev", `x${i}`, i);
ok(devLogEntries().length === 1000 && devLogEntries()[0].text === "x1004", "the log keeps the newest 1000, newest first");

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
if (fail) process.exit(1);
