// The bans and clauses of PvP — run with: npx tsx src/clauses.test.ts
import { formatProblem, formatRules, formatTeam, WAGER_FORMAT, wagerTeamProblem } from "./clauses.js";
import { PvpBattle, type InMon } from "./server-battle.js";
import { tourTeamProblem } from "./tournament.js";
import type { SrvMon } from "./progression.js";

let pass = 0, fail = 0;
(await import("./tournament.js")).setTourTeamSize(1); // small teams here; six is tournament.test.ts's to check
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const stats = (v: number) => ({ hp: v, atk: v, def: v, spa: v, spd: v, spe: v });
const mon = (species: string, moves: string[] = ["splash"], o: Partial<SrvMon> = {}): SrvMon => ({
  species, name: species, level: 50, exp: 0, hp: 10, maxHp: 10, shiny: false, moves: moves.map((id) => ({ id, pp: 40, maxPp: 40 })),
  ivs: stats(31), evs: stats(0), nature: "Hardy", status: "", happiness: 70, catcher: "", ...o,
});
const inMon = (species: string, moves: string[], o: Partial<InMon> = {}): InMon => ({
  species, name: species, level: 100, hp: 1, maxHp: 1, moves: moves.map((id) => ({ id, pp: 40, maxPp: 40 })), ivs: stats(31), evs: stats(0), nature: "Hardy", ...o,
} as InMon);
type F = Parameters<typeof formatProblem>[1];
const p = (m: SrvMon | SrvMon[], f: F = "ou") => formatProblem(Array.isArray(m) ? m : [m], f, "the test");
const ALL: F[] = ["littlecup", "selfcaught", "ubers", "ou", "monotype", "uu", "ru"];

// Global: every format, Ubers too
{
  ok(ALL.every((f) => p(mon("pidgeot", ["bravebird", "roost"]), f) === null), "an ordinary Pokémon with ordinary moves");
  for (const mv of ["acupressure", "batonpass", "doubleteam", "fissure", "guillotine", "horndrill", "minimize", "sheercold"]) ok(ALL.every((f) => p(mon("pidgey", [mv]), f)?.includes("which is not allowed") === true), `no ${mv}, anywhere`);
  ok(p(mon("zygarde10", ["thousandarrows"]), "ou") === null && p(mon("pidgey", ["sandattack", "flash"]), "ou") === null, "Thousand Arrows and the other accuracy moves are not on the list");
  for (const it of ["Bright Powder", "King's Rock", "Quick Claw", "Razor Fang"]) ok(ALL.every((f) => p(mon("pidgey", ["tackle"], { heldItem: it }), f)?.includes("holds") === true), `no ${it}, anywhere`);
  ok(p(mon("pidgey", ["tackle"], { heldItem: "Quick Claw (untradeable)" }), "ubers")?.includes("Quick Claw") === true && p(mon("pidgey", ["tackle"], { heldItem: "Leftovers" }), "ubers") === null, "an untradeable copy is the same item; Leftovers is fine");
  ok(p(mon("rayquaza", ["dragonascent"]), "ubers")?.includes("Mega Rayquaza") === true && p(mon("rayquaza", ["outrage"]), "ubers") === null, "no Mega Rayquaza, even in Ubers");
  ok(p([mon("deoxys"), mon("deoxysspeed")], "ubers")?.includes("Species clause") === true && p([mon("rotommow"), mon("rotomfan")], "ou")?.includes("Species clause") === true, "one Pokémon per Pokédex number, forms included");
  ok(p([mon("mewtwo"), mon("arceus"), mon("darkrai"), mon("xerneas")], "ubers") === null, "Ubers has no ban list of its own");
  ok(formatRules("ou").join() === "Sleep Clause Mod" && formatRules("ubers").join() === "Sleep Clause Mod", "the Sleep clause everywhere; the Freeze clause is gone");
}

// A wager battle: Over Used, the global clauses and its ban list (the owner, 2026-12-26)
{
  ok(WAGER_FORMAT === "ou" && wagerTeamProblem([mon("mewtwo")])?.includes("Mewtwo is not allowed in wager battles") === true && wagerTeamProblem([mon("blissey")]) !== null, "a wager has the Over Used ban list: Mewtwo and Blissey stay out");
  ok(wagerTeamProblem([mon("pikachu", ["thunderbolt"]), mon("garchomp", ["earthquake"])]) === null && wagerTeamProblem([mon("gengar", ["shadowball"], { heldItem: "Gengarite" })])?.includes("Gengarite") === true, "a wager: an ordinary team may fight, an Over Used item ban is refused");
  ok(formatTeam([inMon("dugtrio", ["earthquake"], { ability: "Arena Trap" })], WAGER_FORMAT)[0].ability !== "Arena Trap", "a wager: Arena Trap does not work");
  ok(wagerTeamProblem([mon("espeon", ["batonpass"])])?.includes("not allowed in wager battles") === true && wagerTeamProblem([mon("pidgey", ["tackle"], { heldItem: "Quick Claw" })])?.includes("wager battles") === true, "a wager refuses the banned moves and items, and says where");
  ok(wagerTeamProblem([mon("rotommow"), mon("rotomfan")])?.includes("Species clause") === true && wagerTeamProblem([mon("rayquaza", ["dragonascent"])])?.includes("Rayquaza is not allowed in wager battles") === true, "a wager: one per Pokédex number, no Rayquaza (so no Mega Rayquaza)");
  ok(formatTeam([inMon("garchomp", ["earthquake"], { ability: "Sand Veil" })], WAGER_FORMAT)[0].ability !== "Sand Veil", "a wager: Sand Veil does not work");
}

// Over Used (and Self Caught, Ranked, the Over Used Clan War)
{
  for (const s of ["aegislash", "arceus", "blaziken", "blissey", "chansey", "darkrai", "deoxys", "deoxysspeed", "genesect", "landorus", "kyuremwhite", "necrozmaduskmane", "shayminsky", "shedinja", "zygarde", "mewtwo"]) ok(!!p(mon(s), "ou") && !!p(mon(s), "selfcaught"), `${s} is out of Over Used`);
  for (const s of ["greninja", "landorustherian", "kyurem", "kyuremblack", "necrozma", "shaymin", "zygarde10", "latios", "garchomp", "articuno", "tapulele"]) ok(p(mon(s), "ou") === null, `${s} may enter Over Used`);
  for (const it of ["Blazikenite", "Gengarite", "Kangaskhanite", "Lucarionite", "Metagrossite", "Mewtwonite X", "Sablenite", "Salamencite"]) ok(p(mon("pidgey", ["tackle"], { heldItem: it }), "ou")?.includes("holds") === true, `${it} is out of Over Used`);
  ok(p(mon("charizard", ["tackle"], { heldItem: "Charizardite X" }), "ou") === null && p(mon("scizor", ["tackle"], { heldItem: "Scizorite" }), "ou") === null, "other Mega Stones are fine there");
  ok(p(mon("mewtwo"), "ou") === "Mewtwo is not allowed in the test.", "the refusal names the Pokémon");
  ok(p(mon("lapras", ["sheercold"]), "ou") === "lapras knows Sheer Cold, which is not allowed in the test. Replace the move, or bring another Pokémon.", "or the Pokémon and its move");
}

// Under Used
{
  for (const s of ["greninja", "garchomp", "dragonite", "gyarados", "latios", "rotomwash", "tornadustherian", "ninetalesalola", "hoopaunbound", "kyuremblack", "thundurustherian", "landorustherian", "alomomola", "pyukumuku"]) ok(!!p(mon(s), "uu"), `${s} is out of Under Used`);
  for (const s of ["scizor", "latias", "rotomheat", "tornadus", "ninetales", "hoopa", "kyurem", "suicune", "gengar", "articuno"]) ok(p(mon(s), "uu") === null, `${s} may enter Under Used`);
  ok(!!p(mon("scizor", ["tackle"], { heldItem: "Scizorite" }), "uu") && !!p(mon("charizard", ["tackle"], { heldItem: "Charizardite Y" }), "uu") && p(mon("absol", ["tackle"], { heldItem: "Absolite" }), "uu") === null, "its own list of Mega Stones");
}

// Rarely Used
{
  for (const s of ["scizor", "gengar", "suicune", "latias", "kyurem", "tornadus", "rotomheat", "rotomwash", "mukalola", "mew", "zoroark"]) ok(!!p(mon(s), "ru"), `${s} is out of Rarely Used`);
  for (const s of ["charizard", "muk", "rotommow", "hoopa", "articuno", "zygarde10"]) ok(p(mon(s), "ru") === null, `${s} may enter Rarely Used`);
  ok(!!p(mon("abomasnow", ["auroraveil"]), "ru") && p(mon("abomasnow", ["auroraveil"]), "uu") === null, "no Aurora Veil in Rarely Used alone");
  ok(!!p(mon("absol", ["tackle"], { heldItem: "Absolite" }), "ru") && !!p(mon("houndoom", ["tackle"], { heldItem: "Houndoominite" }), "ru") && p(mon("blastoise", ["tackle"], { heldItem: "Blastoisinite" }), "ru") === null, "its own list of Mega Stones");
}

// Monotype: Over Used's, with changes
{
  for (const s of ["hoopaunbound", "magearna", "tapulele", "zygarde10", "kartana", "mewtwo", "deoxys", "deoxysattack"]) ok(!!p(mon(s), "monotype"), `${s} is out of Monotype`);
  for (const s of ["deoxysdefense", "deoxysspeed", "landorus", "landorustherian", "dugtrio"]) ok(p(mon(s), "monotype") === null, `${s} may enter Monotype`);
  for (const it of ["Damp Rock", "Smooth Rock", "Terrain Extender", "Medichamite", "Mawilite", "Gengarite"]) ok(!!p(mon("pidgey", ["tackle"], { heldItem: it }), "monotype"), `${it} is out of Monotype`);
  const flying = (item: string) => [mon("charizard", ["tackle"], { heldItem: item }), mon("pidgeot"), mon("gyarados")];
  ok(p(flying("Charizardite X"), "monotype")?.includes("on a Flying team") === true && p(flying("Charizardite Y"), "monotype") === null, "Charizardite X is out of a Flying team");
  ok(p([mon("charizard", ["tackle"], { heldItem: "Charizardite X" }), mon("arcanine"), mon("typhlosion")], "monotype") === null, "and fine on a Fire team");
  ok(p([mon("aggron", ["tackle"], { heldItem: "Aggronite" }), mon("golem")], "monotype")?.includes("on a Rock team") === true && p([mon("aggron", ["tackle"], { heldItem: "Aggronite" }), mon("scizor")], "monotype") === null, "Aggronite is out of a Rock team, not a Steel one");
}

// Little Cup
{
  for (const s of ["aipom", "cutiefly", "drifloon", "gligar", "gothita", "meditite", "misdreavus", "murkrow", "porygon", "scyther", "sneasel", "swirlix", "tangela", "trapinch", "vulpix", "vulpixalola", "wingull", "yanma"]) ok(!!p(mon(s), "littlecup"), `${s} is out of the Little Cup`);
  ok(!!p(mon("charmander", ["dragonrage"]), "littlecup") && !!p(mon("magnemite", ["sonicboom"]), "littlecup") && !!p(mon("pichu", ["swagger"]), "littlecup") && !!p(mon("spinarak", ["stickyweb"]), "littlecup"), "nor Dragon Rage, Sonic Boom, Swagger, Sticky Web");
  ok(p(mon("scizor", ["swagger"]), "ou") === null && p(mon("scyther"), "uu") === null && p(mon("charmander", ["dragonrage"]), "ou") === null, "the Little Cup's bans are the Little Cup's only");
}

// Through the tournament's own check
{
  ok(tourTeamProblem([mon("espeon", ["batonpass"])], "ou", ["A"])?.includes("Baton Pass") === true, "Over Used: Baton Pass keeps a team out");
  ok(tourTeamProblem([mon("espeon", ["batonpass"])], "ubers", ["A"])?.includes("Baton Pass") === true && tourTeamProblem([mon("darkrai"), mon("mewtwo")], "ubers", ["A"]) === null, "Ubers: the global clauses, no ban list");
  ok(tourTeamProblem([mon("scyther")], "littlecup", ["A"]) === "Scyther is not allowed in the Little Cup tournament.", "Little Cup: Scyther is out");
  ok(tourTeamProblem([mon("greninja")], "ou", ["A"]) === null && tourTeamProblem([mon("greninja")], "uu", ["A"]) === "Greninja is not allowed in the Under Used tournament.", "Greninja: in Over Used, out of Under Used");
}

// Abilities that do not work
{
  const t = formatTeam([
    inMon("dugtrio", ["earthquake"], { ability: "Arena Trap" }),
    inMon("garchomp", ["earthquake"]),
    inMon("wobbuffet", ["counter"], { ability: "Shadow Tag" }),
    inMon("octillery", ["surf"], { ability: "Moody" }),
    inMon("scizor", ["bulletpunch"], { ability: "Technician" }),
    inMon("aegislash", ["kingsshield"]),
  ], "ou");
  ok(t[0].ability === "Sand Force", "Arena Trap Dugtrio: Sand Veil is out as well, so it fights with Sand Force (" + t[0].ability + ")");
  ok(t[1].ability === "Rough Skin", "a Garchomp with Sand Veil fights with Rough Skin");
  ok(t[2].ability === "Telepathy" && t[3].ability === "Suction Cups", "Shadow Tag and Moody likewise");
  ok(t[4].ability === "Technician" && t[5].ability === undefined, "an allowed ability is left alone (Stance Change is one now)");
  const u = formatTeam([inMon("dugtrio", ["earthquake"], { ability: "Arena Trap" }), inMon("glalie", ["tackle"], { ability: "Moody" }), inMon("froslass", ["tackle"])], "ubers");
  ok(u[0].ability === "Arena Trap" && u[1].ability !== "Moody" && u[2].ability === "Cursed Body", "Ubers: Arena Trap works; Moody and Snow Cloak do not");
  const w = formatTeam([inMon("politoed", ["surf"], { ability: "Drizzle" }), inMon("torkoal", ["tackle"], { ability: "Drought" })], "uu");
  ok(w[0].ability !== "Drizzle" && w[1].ability !== "Drought" && formatTeam([inMon("torkoal", ["tackle"], { ability: "Drought" })], "ru")[0].ability === "Drought" && formatTeam([inMon("politoed", ["surf"], { ability: "Drizzle" })], "ou")[0].ability === "Drizzle", "Drizzle and Drought: off in Under Used, Drought on in Rarely Used, Drizzle on in Over Used");
  ok(formatTeam([inMon("zygarde10", ["tackle"], { ability: "Power Construct" })], "ru")[0].ability === "Aura Break" && formatTeam([inMon("greninja", ["tackle"], { ability: "Battle Bond" })], "monotype")[0].ability !== "Battle Bond", "Power Construct off in Rarely Used, Battle Bond off in Monotype");
  const b = new PvpBattle([formatTeam([inMon("garchomp", ["tackle"]), inMon("dugtrio", ["tackle"], { ability: "Arena Trap" })], "ou"), [inMon("pidgeot", ["tackle"]), inMon("raichu", ["tackle"])]], formatRules("ou"));
  const side: any = (b as any).battle.sides[0];
  ok(side.pokemon[0].ability === "roughskin" && side.pokemon[1].ability === "sandforce", "and that is what the battle is fought with");
}

// Sleep, in the battle itself
{
  const sleeper = () => [inMon("breloom", ["spore"], { item: "Choice Scarf" }), inMon("raichu", ["tackle"])];
  const victims = () => [inMon("snorlax", ["splash"]), inMon("blissey", ["splash"]), inMon("lapras", ["splash"])];
  const run = (rules: string[]) => {
    const b = new PvpBattle([sleeper(), victims()], rules);
    const raw: any = (b as any).battle;
    raw.choose("p1", "move 1"); raw.choose("p2", "move 1");   // Snorlax sleeps
    raw.choose("p1", "move 1"); raw.choose("p2", "switch 2");  // Blissey comes in, and is put to sleep?
    return raw.sides[1].pokemon.filter((p: any) => p.status === "slp").length;
  };
  const without = run([]), withRule = run(formatRules("ou"));
  ok(without === 2, "without the clause, two can sleep (" + without + ")");
  ok(withRule === 1, "with it, a second Pokémon cannot be put to sleep (" + withRule + ")");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
