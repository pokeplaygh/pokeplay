// Tournament pack prizes (packprizes.ts): a win is owed until the admin gifts it, and it survives a restart.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-packprizes-"));
process.env.PP_DATA_DIR = dir;
const P = await import("./packprizes.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const a1 = P.owePack("walletA", "Ash", 1000);
P.owePack("walletB", "Misty", 2000);
const a2 = P.owePack("walletA", "Ash", 3000);
ok(P.owedCount() === 3, "three packs owed");
ok(P.packPrizes()[0].at === 3000, "newest first");

// A gift to Ash settles Ash's OLDEST owed pack, not Misty's.
const g = P.markGifted({ wallet: "walletA" }, "Admin", "Pack 50");
ok(g?.id === a1.id && g.status === "gifted" && g.giftedBy === "Admin" && g.pack === "Pack 50", "a gift settles the winner's oldest pack");
ok(P.owedCount() === 2, "two left");
ok(P.markGifted({ wallet: "walletC" }, "Admin") === null, "a gift to someone owed nothing marks nothing");

// By hand, by id; twice does nothing the second time.
ok(P.markGifted({ id: a2.id }, "Admin")?.id === a2.id, "marked by hand");
ok(P.markGifted({ id: a2.id }, "Admin") === null, "already gifted");
ok(P.markGifted({}, "Admin") === null, "nothing named, nothing marked");

P.setPrizePack("machine-123");
ok(P.prizePack() === "machine-123", "the prize pack is kept");

// A restart reads it all back from disk.
P._resetPackPrizes();
ok(P.owedCount() === 0, "reset clears memory");
const raw = JSON.parse(fs.readFileSync(path.join(dir, "pack-prizes.json"), "utf8"));
ok(raw.prizes.length === 3 && raw.pack === "machine-123", "saved to pack-prizes.json");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
