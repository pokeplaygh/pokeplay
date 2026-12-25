// Global "got a rare Pokémon" notices (which pulls count as Extremely Rare) and events that survive a
// restart (eventstore.ts) — run with: npx tsx src/announce.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openBox, extremelyRare, type OpenDone } from "./boxes.js";
import { buyFromTokenShop } from "./tokenshop.js";
import { endOf, liveOnly, restoreEvents, keepEvents } from "./eventstore.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const lead = { species: "pikachu", name: "Pikachu", level: 10, hp: 20, maxHp: 20, uid: "lead" };
const done = (r: ReturnType<typeof openBox>): OpenDone => { if ("error" in r) throw new Error(r.error); return r; };

// Which species are Extremely Rare: only those that are ER everywhere they live
ok(extremelyRare("dratini") && extremelyRare("feebas") && extremelyRare("charmander"), "Dratini, Feebas and Charmander are Extremely Rare");
ok(!extremelyRare("pidgey") && !extremelyRare("rattata"), "Pidgey and Rattata are not");
ok(!extremelyRare("gyarados"), "Gyarados (ER on some routes, commoner elsewhere) is not");

// Boxes and eggs
for (let i = 0; i < 20; i++) {
  const r = done(openBox({ bag: { "Extremely Rare Egg": 1 }, party: [lead], storage: [] }, "Extremely Rare Egg"));
  if (r.legendary) continue;
  ok(r.rare === extremelyRare(String(r.mon!.species)), `an Extremely Rare Egg's ${r.mon!.species} is flagged rare only if it is ER (${r.rare})`);
}
const common = done(openBox({ bag: { "Common Egg": 1 }, party: [lead], storage: [] }, "Common Egg"));
ok(!common.rare, `a Common Egg's ${common.mon!.species} is not announced as Extremely Rare`);

// Token shops: the Summer Shop sells Feebas (ER) and the PvP shop Scyther (ER); the Elite Shop sells none
const blob = { bag: { Seashell: 1_000_000, "PvP Token": 1_000_000 }, party: [lead], storage: [] };
const feebas: any = buyFromTokenShop(blob, "summerShop", "Feebas", { gm: false });
ok(!("error" in feebas) && feebas.rare === true && !feebas.legendary, `buying Feebas is announced as Extremely Rare (${feebas.error ?? feebas.rare})`);
const shops = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../client/public/data/shops.json"), "utf8"));
const elite = shops.find((s: any) => s.id === "eliteShop").items.find((i: any) => i.type === "pokemon");
const em: any = buyFromTokenShop({ bag: { "Elite Token": 1_000_000 }, party: [lead], storage: [] }, "eliteShop", elite.name, { gm: false });
ok(!("error" in em) && !em.rare, `buying ${elite.name} from the Elite Shop is not "Extremely Rare" (${em.error ?? em.rare})`);

// Events kept across a restart
const now = 1_800_000_000_000;
ok(endOf(String(now)) === now && endOf(JSON.stringify({ until: now, tiers: {} })) === now && endOf("junk") === 0, "end times read from both stored shapes");
const snap = {
  hashes: {
    "event:swarm": { "Route 1": JSON.stringify({ until: now + 60_000, tiers: {} }), "Route 2": JSON.stringify({ until: now - 1, tiers: {} }) },
    "event:goldrush": { "Mt Moon": String(now + 5_000) },
    blessing: { drop: String(now - 10), world: JSON.stringify({ until: now + 9_000, stacks: 3 }) },
    "blessing:by": { drop: "Old", world: "MeAdmin" },
    "boost:lure": { "Route 5": String(now - 1) },
    "online:roster": { x: "y" },
  },
  strings: { "event:season": JSON.stringify({ season: "christmas", until: 0 }) },
};
const live = liveOnly(snap as any, now);
ok(!!live.hashes["event:swarm"]?.["Route 1"] && !live.hashes["event:swarm"]?.["Route 2"], "a running swarm is kept, an ended one dropped");
ok(!!live.hashes["event:goldrush"]?.["Mt Moon"], "a running Gold Rush is kept");
ok(!live.hashes.blessing?.drop && !!live.hashes.blessing?.world, "an ended blessing is dropped, a running one kept");
ok(live.hashes["blessing:by"]?.world === "MeAdmin" && !live.hashes["blessing:by"]?.drop, "who gave a blessing follows that blessing");
ok(!live.hashes["boost:lure"], "an ended Shiny Lure is dropped");
ok(!live.hashes["online:roster"], "only event keys are kept (not the online roster)");
ok(!!live.strings["event:season"], "a season with no end time is kept until an admin closes it");

// Round trip through a file and a fresh presence
class FakePresence {
  h = new Map<string, Record<string, string>>(); s = new Map<string, string>();
  async hset(k: string, f: string, v: string) { this.h.set(k, { ...(this.h.get(k) ?? {}), [f]: v }); }
  async hgetall(k: string) { return { ...(this.h.get(k) ?? {}) }; }
  async set(k: string, v: string) { this.s.set(k, v); }
  async get(k: string) { return this.s.get(k) ?? null; }
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-events-"));
const file = path.join(dir, "events.json");
const before = new FakePresence();
const t = Date.now();
await before.hset("event:swarm", "Route 1", JSON.stringify({ until: t + 3_600_000, tiers: { Common: ["pidgey"] } }));
await before.hset("boost:honey", "Route 3", String(t + 600_000));
await before.set("event:season", JSON.stringify({ season: "christmas", until: 0 }));
const stop = keepEvents(before, 20, file);
await new Promise((r) => setTimeout(r, 80));
stop();
ok(fs.existsSync(file), "events.json is written while events run");
const after = new FakePresence();
const back = await restoreEvents(after, Date.now(), file);
ok(JSON.parse((await after.hgetall("event:swarm"))["Route 1"]).tiers.Common[0] === "pidgey", "after a restart the swarm is back, with its Pokémon");
ok((await after.hgetall("boost:honey"))["Route 3"] === String(t + 600_000), "…and the Honey with its end time");
ok(JSON.parse((await after.get("event:season"))!).season === "christmas", "…and the Christmas event");
ok(Object.keys(back.hashes["event:swarm"] ?? {}).length === 1, "restore reports what came back (to re-arm the end timers)");
ok((await restoreEvents(new FakePresence(), Date.now(), path.join(dir, "none.json"))).strings["event:season"] === undefined, "no file yet: nothing restored, no error");
fs.rmSync(dir, { recursive: true, force: true });

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
