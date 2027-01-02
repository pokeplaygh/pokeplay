// "My packs" (collectorcrypt.ts pullHistory): a player sees only their own packs, newest first, and a
// pack that was paid but never revealed shows its code. Run with: npx tsx src/cchistory.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cchist-"));
process.env.PP_DATA_DIR = dir;
const { pullHistory } = await import("./collectorcrypt.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const A = "AAAA1111111111111111111111111111111111111111", B = "BBBB2222222222222222222222222222222222222222";
ok(pullHistory(A).length === 0, "no record yet: an empty list, no error");
const line = (o: object) => JSON.stringify(o) + "\n";
fs.writeFileSync(path.join(dir, "cc-pulls.jsonl"),
  line({ at: "2026-12-16T10:00:00Z", wallet: A, machine: "pokemon_25", machineName: "Pokémon 25", memo: "m1", signature: "s1", price: 25, mint: "MINT1", name: "Pikachu", value: 40, tier: "uncommon", front: "https://x/1.png" }) +
  line({ at: "2026-12-16T11:00:00Z", wallet: B, machine: "pokemon_25", memo: "m2", signature: "s2", price: 25, mint: "MINT2", name: "Not yours", value: 900, tier: "epic" }) +
  "this line is broken\n" +
  line({ at: "2026-12-16T12:00:00Z", wallet: A, machine: "pokemon_50", memo: "m3", signature: "s3", price: 50, mint: null }) +
  line({ at: "2026-12-16T13:00:00Z", wallet: A, machine: "pokemon_50", memo: "m4", price: 50, mint: null, submitError: "timeout" }) +
  line({ at: "2026-12-16T14:00:00Z", wallet: "x" + A, machine: "pokemon_25", memo: "m5", signature: "s5", price: 25, mint: "MINT5" }));

const h = pullHistory(A);
ok(h.length === 3, `only this wallet's packs (got ${h.length})`);
ok(h.map((r) => r.memo).join() === "m4,m3,m1", "newest first");
ok(h[2].state === "card" && h[2].name === "Pikachu" && h[2].value === 40 && h[2].machine === "Pokémon 25", "a revealed card keeps its name, value and pack");
ok(h[1].state === "opening", "paid but not revealed: 'still on its way'");
ok(h[0].state === "unsure" && h[0].memo === "m4", "a submit that failed shows its code");
ok(!h.some((r) => r.memo === "m2" || r.memo === "m5"), "another wallet's packs never show, even one whose address contains this one");
ok(pullHistory("").length === 0, "no wallet: nothing");
ok(pullHistory(A, 1).length === 1, "the list is capped");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`cchistory: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
