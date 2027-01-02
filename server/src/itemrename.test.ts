// Renamed items: what is stored under an old name is carried over. Run with: npx tsx src/itemrename.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m); } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-rename-"));
process.env.PP_DATA_DIR = dir;
const { ITEM_RENAMES, renameItemsIn, renameItemsInJson } = await import("./itemrename.js");
const [OLD, NEW] = ITEM_RENAMES[0];
ok(NEW === "PokePlay Ball Head" && OLD !== NEW && OLD.endsWith("Ball Head"), "the Ball Head has its new name");

// the game's own data knows only the new name
const data = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/data");
for (const f of ["items.json", "item-icons.json", "shops.json"]) {
  const text = fs.readFileSync(path.join(data, f), "utf8");
  ok(!text.includes(OLD) && text.includes(NEW), `${f} has the new name and not the old one`);
}

// a save: in the bag, worn, dyed, and inside a label
const save = { name: "Ash", bag: { [OLD]: 2, "Poke Ball": 5 }, worn: { face2: OLD }, decoDye: { [OLD]: [1, 2, 3] }, note: `1x ${OLD}` };
const out = renameItemsIn(save)!;
ok(!!out && out.bag[NEW] === 2 && !(OLD in out.bag) && out.bag["Poke Ball"] === 5, "the bag keeps the count under the new name");
ok(out.worn.face2 === NEW && out.decoDye[NEW]?.join() === "1,2,3" && out.note === `1x ${NEW}`, "worn, dyed and inside a label too");
ok(renameItemsIn(out) === null && renameItemsIn({ bag: { "Poke Ball": 1 } }) === null, "nothing to rename: nothing changes (safe to repeat)");
ok(renameItemsInJson(`{"listings":[{"id":1,"item":{"name":"${OLD}","qty":1},"label":"1x ${OLD}"}]}`) === `{"listings":[{"id":1,"item":{"name":"${NEW}","qty":1},"label":"1x ${NEW}"}]}`, "a market listing is carried over");

// the save store carries it over when it starts
fs.writeFileSync(path.join(dir, "saves.json"), JSON.stringify({ WalletA: save, WalletB: { name: "Misty", bag: { "Poke Ball": 1 } } }));
const { getSave, flushNow } = await import("./saves.js");
const a = getSave("WalletA") as typeof save, b = getSave("WalletB") as any;
ok(a.bag[NEW] === 2 && !(OLD in a.bag) && a.worn.face2 === NEW && a.name === "Ash", "at start, a stored save has the new name and everything else as it was");
ok(b.bag["Poke Ball"] === 1 && b.name === "Misty", "a save without the item is untouched");
flushNow();
ok(!fs.readFileSync(path.join(dir, "saves.json"), "utf8").includes(OLD), "and it is written back that way");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
