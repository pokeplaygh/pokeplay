// Fossil revival and the starter pick, server-side — run with: npx tsx src/newmons.test.ts
import { FOSSIL_FLAG, FOSSIL_REVIVE, FOSSIL_SHARDS_NEEDED, KANTO_STARTERS } from "@pn/shared";
import { itemDef } from "./gamedata.js";
import { isRealSpecies } from "./progression.js";
import { reviveFossil } from "./fossils.js";
import { pickStarter } from "./starter.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const dice = (...v: number[]) => { let i = 0; return () => (i < v.length ? v[i++] : 0.5); };
const lead = { species: "pikachu", name: "Pikachu", level: 10, hp: 20, maxHp: 20, uid: "lead" };

// --- fossils ---
ok(Object.entries(FOSSIL_REVIVE).every(([shard, sp]) => !!itemDef(shard) && isRealSpecies(sp)), "every shard is a real item and revives a real species");
for (const shard of Object.keys(FOSSIL_REVIVE)) {
  const r = reviveFossil({ bag: { [shard]: FOSSIL_SHARDS_NEEDED }, party: [lead] }, shard);
  ok("mon" in r && r.mon.species === FOSSIL_REVIVE[shard] && r.mon.level === 5, `${shard} revives a Lv5 ${FOSSIL_REVIVE[shard]}`);
}
ok("error" in reviveFossil({ bag: { "Helix Shard": 99 }, party: [lead] }, "Helix Shard"), "99 shards is not enough");
ok("error" in reviveFossil({ bag: {}, party: [lead] }, "Helix Shard"), "no shards, no fossil");
ok("error" in reviveFossil({ bag: { Potion: 500 }, party: [lead] }, "Potion"), "a Potion is not a shard");
ok("error" in reviveFossil({ bag: { constructor: 500 } }, "constructor") && "error" in reviveFossil(null, "Helix Shard"), "junk input is refused");
const before = { bag: { "Helix Shard": 250, Potion: 2 }, party: [lead], storage: [], flags: ["beatKantoE4"] };
let r = reviveFossil(before, "Helix Shard", { catcher: "Tester", rnd: dice(0.5) });
ok("mon" in r && (r.patch.bag as any)["Helix Shard"] === 150 && (r.patch.bag as any).Potion === 2, "exactly 100 shards are taken");
ok("mon" in r && (r.patch.party as any[]).length === 2 && !r.toStorage && !r.shiny && r.mon.catcher === "Tester" && !!r.mon.uid, "the Pokémon joins the party, built by the server");
ok("mon" in r && (r.patch.flags as string[]).join() === `beatKantoE4,${FOSSIL_FLAG}`, "the Archaeologist flag is added beside the others");
ok(before.bag["Helix Shard"] === 250 && before.party.length === 1 && before.flags.length === 1, "the save passed in is not changed");
r = reviveFossil({ bag: { "Helix Shard": 100 }, party: [lead], flags: [FOSSIL_FLAG] }, "Helix Shard");
ok("mon" in r && (r.patch.flags as string[]).length === 1 && !("Helix Shard" in (r.patch.bag as any)), "a second revival doesn't repeat the flag, and the last shards leave the bag");
r = reviveFossil({ bag: { "Dome Shard": 100 }, party: Array(6).fill(lead) }, "Dome Shard", { rnd: dice(0) });
ok("mon" in r && r.toStorage && r.shiny && (r.patch.storage as any[]).length === 1, "with a full party it goes to the PC; a roll under 1/1024 is shiny");
const sync = { ...lead, species: "abra", ability: "Synchronize", nature: "Timid" };
r = reviveFossil({ bag: { "Dome Shard": 100 }, party: [sync] }, "Dome Shard", { rnd: dice(0.5, 0.1) });
ok("mon" in r && r.mon.nature === "Timid", "a Synchronize lead can pass its nature on");

// --- the starter ---
for (const s of KANTO_STARTERS) {
  const p = pickStarter({ bag: {} }, s.key, { catcher: "Tester" });
  ok("mon" in p && p.mon.species === s.key && p.mon.level === 5 && p.mon.moves.length <= 4 && p.mon.moves.some((m) => m.id === s.move),
    `${s.name} arrives at Lv5 knowing ${s.move}`);
  ok("mon" in p && (p.patch.party as any[]).length === 1 && p.patch.hasStarter === true && p.mon.catcher === "Tester", "…as the whole party, with the starter recorded");
}
ok("mon" in pickStarter(null, "squirtle"), "a brand-new account with no save yet can pick");
ok("error" in pickStarter({}, "mewtwo") && "error" in pickStarter({}, "pikachu"), "only what Oak offers can be picked");
ok("error" in pickStarter({ hasStarter: true }, "squirtle"), "an account that has had its starter can't pick again");
ok("error" in pickStarter({ party: [lead] }, "squirtle"), "nor one that already has a Pokémon in the party");
ok("error" in pickStarter({ party: [], storage: [lead] }, "squirtle"), "…or in the PC");
let shiny = pickStarter({}, "charmander", { rnd: dice(0) });
ok("mon" in shiny && !shiny.shiny && !shiny.mon.shiny, "a starter is never shiny, whatever the roll (\"Starters from oak cannot be shiny\")");
shiny = pickStarter({}, "charmander", { rnd: dice(0.001) });
ok("mon" in shiny && !shiny.shiny, "…and one just over it is not");

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
