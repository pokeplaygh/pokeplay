// The fresh start — run with: npx tsx src/freshstart.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { freshSave, freshStart, describe, RESET_FILES } from "./freshstart.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) pass++; else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };
const NOW = 1_800_000_000_000;

// --- one save
const full = { name: "Ash", createdAt: "2026-12-01", credits: 250.9, gmUntil: NOW + 5, mutedUntil: NOW - 5, bannedUntil: NOW + 9,
  money: 99999, party: [{ species: "mew" }], storage: [1], bag: { "Master Ball": 5 }, badges: ["Boulder"], flags: ["beatKantoE4"], caught: ["mew"],
  fishingXp: 400, appearance: { hair: 2 }, quests: { 1: {} }, pp: 40, tourWins: 3, lastPos: { map: 5 } };
const f = freshSave(full, NOW)!;
ok(JSON.stringify(f) === JSON.stringify({ name: "Ash", createdAt: "2026-12-01", credits: 250, gmUntil: NOW + 5, bannedUntil: NOW + 9 }), "a save keeps its name, its day, Credits, running Gold Membership and a running ban; nothing else", f);
ok(freshSave({ money: 5, party: [1], badges: ["Soul"] }, NOW) === null, "a save with nothing to keep is dropped");
ok(JSON.stringify(freshSave({ name: "Gary", gmUntil: NOW - 1, credits: 0 }, NOW)) === '{"name":"Gary"}', "an ended membership and zero Credits leave only the name");
ok(JSON.stringify(freshSave({ credits: 100 }, NOW)) === '{"credits":100}', "Credits bought before a name was chosen are kept");
ok(freshSave(null, NOW) === null && freshSave("x", NOW) === null, "junk is dropped");

// --- a whole data folder
const { DatabaseSync } = await import("node:sqlite");
const mk = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-fresh-"));
  const db = new DatabaseSync(path.join(dir, "saves.db"));
  db.exec("CREATE TABLE saves (wallet TEXT PRIMARY KEY, blob TEXT NOT NULL, updated INTEGER NOT NULL)");
  const put = db.prepare("INSERT INTO saves VALUES (?, ?, ?)");
  put.run("W1", JSON.stringify(full), 1);
  put.run("W2", JSON.stringify({ name: "Misty", money: 10, badges: ["Cascade"] }), 1);
  put.run("W3", JSON.stringify({ money: 10 }), 1);
  db.close();
  fs.writeFileSync(path.join(dir, "saves.json"), JSON.stringify({ W1: full }));
  for (const x of RESET_FILES) fs.writeFileSync(path.join(dir, x), "[]");
  for (const x of ["staff.json", "play-token.json", "creditshop.json", "maintenance.json", "pack-prizes.json", "world.json"]) fs.writeFileSync(path.join(dir, x), `{"keep":"${x}"}`);
  return dir;
};
const rows = (dir: string) => { const db = new DatabaseSync(path.join(dir, "saves.db")); const r = db.prepare("SELECT wallet, blob FROM saves ORDER BY wallet").all() as any[]; db.close(); return r; };

{ // a dry run changes nothing
  const dir = mk();
  const r = await freshStart(dir, { now: NOW });
  ok(!r.applied && r.saves === 3 && r.kept === 2 && r.dropped === 1 && r.names === 2 && r.credits === 250 && r.withGold === 1 && r.banned === 1 && r.muted === 0, "the dry run counts what would happen", r);
  ok(rows(dir).length === 3 && fs.existsSync(path.join(dir, "leaderboard.json")) && !fs.existsSync(r.aside), "and changes nothing");
  ok(!/Ash|Misty|W1/.test(describe(r)), "its report names nobody");
  fs.rmSync(dir, { recursive: true, force: true });
}
{ // the real thing
  const dir = mk();
  const r = await freshStart(dir, { apply: true, now: NOW });
  const after = rows(dir);
  ok(r.applied && after.length === 2 && after[0].wallet === "W1" && after[1].wallet === "W2", "applied: two saves are left, the empty one is gone", after);
  ok(after[0].blob === JSON.stringify(f) && after[1].blob === '{"name":"Misty"}', "each holds only what is kept");
  ok(fs.readFileSync(path.join(dir, "saves.json"), "utf8") === JSON.stringify({ W1: f, W2: { name: "Misty" } }), "the JSON mirror says the same");
  ok(RESET_FILES.every((x) => !fs.existsSync(path.join(dir, x)) && fs.existsSync(path.join(r.aside, x))), "the boards are set aside, not deleted");
  const before = JSON.parse(fs.readFileSync(path.join(r.aside, "saves-before.json"), "utf8"));
  ok(before.W1.money === 99999 && before.W3.money === 10, "the old saves are kept beside them, whole");
  ok(["staff.json", "play-token.json", "creditshop.json", "maintenance.json", "pack-prizes.json", "world.json"].every((x) => fs.readFileSync(path.join(dir, x), "utf8") === `{"keep":"${x}"}`), "staff, $PLAY, the shop, the closed switch, owed prizes and the world are untouched");
  const again = await freshStart(dir, { apply: true, now: NOW + 1000 });
  ok(again.applied && rows(dir).length === 2 && again.files.length === 0, "running it twice does no harm");
  fs.rmSync(dir, { recursive: true, force: true });
}
{ // something is held for a player: refused, nothing changes
  const dir = mk();
  fs.writeFileSync(path.join(dir, "play-escrow.json"), JSON.stringify({ deposits: { a: { state: "held" }, b: { state: "released" } }, payouts: [{ state: "done" }], burned: "0" }));
  const r = await freshStart(dir, { apply: true, now: NOW });
  ok(!r.applied && r.held.length === 1 && rows(dir).length === 3 && fs.existsSync(path.join(dir, "leaderboard.json")), "held $PLAY: refused, nothing changes", r);
  fs.writeFileSync(path.join(dir, "play-escrow.json"), JSON.stringify({ deposits: { a: { state: "released" } }, payouts: [{ state: "done" }] }));
  fs.writeFileSync(path.join(dir, "card-escrow.json"), JSON.stringify({ deposits: {}, payouts: [{ state: "queued" }] }));
  ok((await freshStart(dir, { apply: true, now: NOW })).held[0]?.startsWith("card-escrow.json"), "a card payout on its way: refused too");
  fs.writeFileSync(path.join(dir, "card-escrow.json"), "{ not json");
  let threw = false; try { await freshStart(dir, { apply: true, now: NOW }); } catch { threw = true; }
  ok(threw && rows(dir).length === 3, "an escrow book that can't be read stops it");
  fs.rmSync(dir, { recursive: true, force: true });
}
{ // a damaged save stops everything
  const dir = mk();
  const db = new DatabaseSync(path.join(dir, "saves.db")); db.prepare("INSERT INTO saves VALUES (?, ?, ?)").run("W9", "{broken", 1); db.close();
  let threw = false; try { await freshStart(dir, { apply: true, now: NOW }); } catch { threw = true; }
  ok(threw && rows(dir).length === 4 && fs.existsSync(path.join(dir, "leaderboard.json")), "a save that can't be read: nothing is changed");
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(fail ? `\n❌ FAIL — ${pass} passed, ${fail} failed` : `\n✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
