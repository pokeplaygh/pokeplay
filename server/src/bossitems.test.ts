// Which bosses bring held items. Run with: npx tsx src/bossitems.test.ts
import { getGym } from "@pn/shared";
import { ServerBattle } from "./server-battle.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const mon = (species: string, level: number) => ({ species, name: species, level, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] });
const me = () => [{ ...mon("pikachu", 50), hp: 100, maxHp: 100 }];
/** The foe side as the battle was really built: [item, hp EVs + attack EVs] per Pokémon. */
function foes(name: string, map: string | undefined, team = getGym(name, map).team) {
  const b = new ServerBattle(me() as any, 0, team.map((t) => mon(t.species, t.level)) as any, { trainer: true, trainerName: name, boss: true, map });
  return ((b as any).battle.sides[1].pokemon as any[]).map((p) => ({ item: String(p.item ?? ""), evs: Object.values(p.set.evs ?? {}).reduce((a: number, v: any) => a + v, 0) as number }));
}

for (const [name, map] of [["Brock", "Pewter City Gym"], ["Misty", "Cerulean City Gym"], ["Lt Surge", "Vermilion City Gym"], ["Erika", "Celadon City Gym"], ["Koga", "Fuchsia City Gym"], ["Sabrina", "Saffron City Gym"], ["Blaine", "Cinnabar Island Gym"], ["Giovanni", "Viridian City Gym"]] as const) {
  const f = foes(name, map);
  ok(f.length > 0 && f.every((p) => p.item === ""), `${name} in ${map} holds nothing (${f.map((p) => p.item || "-").join()})`);
  ok(f.every((p) => p.evs >= 500), `${name} keeps the trained stats`);
}
ok(foes("Falkner", "Violet City Gym").every((p) => p.item !== ""), "a Johto leader still holds items");
ok(foes("Lorelei", "Indigo Plateau").every((p) => p.item !== ""), "so does the Kanto Elite Four");
const johtoKoga = foes("Koga", "Johto Elite Four F2");
ok(johtoKoga.length > 0 && johtoKoga.every((p) => p.item !== ""), `and the Johto Elite Four's Koga, who shares a name (${johtoKoga.map((p) => p.item || "-").join()})`);

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
