// The original's rules restored on 2026-12-08 (second gap-audit batch, the user's picks) — run with:
//   npx tsx src/originalrules4.test.ts
// Battle rules where nobody runs, wild abilities, Shinies can be fled, the Sinnoh Underground, Oak's
// starters, the Starter Pokemon Box, Mega Stone priority, Cameruptite, the Coin Pouch, Elites (EXP,
// tokens), and the x2 events (wild shinies and shiny mounts).
import { wildLevelBand, ELITE_EXP_MULT, ITEM_BOXES, SINNOH_UNDERGROUND_BUFF, TOUR_PACK, tourFirstItem } from "@pn/shared";
import { ServerBattle } from "./server-battle.js";
import { NORUN_OFF_MOVES } from "./trainerclauses.js";
import { rollWildDrops } from "./drops.js";
import { rollWildFlags, wildRewards } from "./wildroll.js";
import { mountDelivery } from "./tokenshop.js";
import { expMult, type BattleOutcome } from "./battlegrants.js";
import { pickStarter } from "./starter.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const mon = (species: string, level: number, moves: string[], extra: any = {}) => ({ species, name: species, level, hp: 999, maxHp: 999, moves: moves.map((id) => ({ id, pp: 10, maxPp: 10 })), ...extra });
const withRandom = <T>(v: number, f: () => T): T => { const r = Math.random; Math.random = () => v; try { return f(); } finally { Math.random = r; } };

// --- where nobody runs, the player cannot use the moves that end a fight another way
{
  const me = () => [mon("arcanine", 50, ["roar", "dragontail", "flamethrower", "teleport"])];
  const noRun = new ServerBattle(me() as any, 0, [mon("pidgey", 40, ["tackle"])] as any, { map: "Route 1", pillar: true } as any);
  const m = noRun.snapshot().myMoves;
  ok(m[0].disabled && m[1].disabled && !m[2].disabled && m[3].disabled, "where running is disabled: Roar, Dragon Tail and Teleport are off, Flamethrower is not");
  const plain = new ServerBattle(me() as any, 0, [mon("pidgey", 40, ["tackle"])] as any, { map: "Route 1" });
  ok(plain.snapshot().myMoves.every((x) => !x.disabled), "on an ordinary map all four can be used");
  const elite = new ServerBattle(me() as any, 0, [mon("pidgey", 40, ["tackle"], { elite: true })] as any, { map: "Route 1", pillar: true } as any);
  ok(!elite.snapshot().myMoves[0].disabled, "and against an Elite (which can always be run from) they are not off either");
  ok(["circlethrow", "destinybond", "dragontail", "roar", "teleport", "whirlwind"].every((x) => NORUN_OFF_MOVES.has(x)) && NORUN_OFF_MOVES.size === 6, "the list is the original's six");
}

// --- a Shiny can be run from now (only Legendaries and Extremely Rares cannot)
{
  let fled = 0;
  for (let i = 0; i < 100; i++) {
    const b = new ServerBattle([mon("rattata", 30, ["tackle"])] as any, 0, [mon("pidgey", 5, ["tackle"], { shiny: true })] as any, { map: "Route 1", rarity: "Common" });
    if (b.tryFlee()) fled++;
  }
  ok(fled > 80, `a wild Shiny can be fled from (${fled} of 100)`);
  const er = new ServerBattle([mon("rattata", 30, ["tackle"])] as any, 0, [mon("pidgey", 5, ["tackle"])] as any, { map: "Route 1", rarity: "ExtremelyRare" });
  ok(!er.tryFlee(), "an Extremely Rare still cannot");
}

// --- the Sinnoh Underground: wild Pokémon have +40% stats
{
  ok(Object.values(SINNOH_UNDERGROUND_BUFF).every((v) => v === 1.4), "the Underground's buff is x1.4");
  const stats = (buff?: any) => { const b = new ServerBattle([mon("rattata", 30, ["tackle"])] as any, 0, [mon("geodude", 40, ["tackle"], { ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, nature: "Hardy" })] as any, { map: "Sinnoh Underground Top Left", wildBuff: buff } as any); return (b as any).side(1).pokemon[0].storedStats; };
  const base = stats(), buffed = stats(SINNOH_UNDERGROUND_BUFF);
  ok(buffed.atk === Math.floor(base.atk * 1.4) && buffed.def === Math.floor(base.def * 1.4), `and it is applied (${base.atk} → ${buffed.atk})`);
}

// --- Oak's starters are never shiny; the Starter Pokemon Box has the Gen 7 three
{
  const r = pickStarter({}, "bulbasaur", { rnd: () => 0 });
  ok("mon" in r && !r.shiny && !r.mon.shiny, "Oak's starter is never shiny, even on a roll of 0");
  const pool = ITEM_BOXES["Starter Pokemon Box"]?.commonPokemon ?? [];
  ok(["rowlet", "litten", "popplio"].every((s) => pool.includes(s)) && pool.length === 21, `the Starter Pokemon Box has 21 starters, Rowlet, Litten and Popplio among them (${pool.length})`);
}

// --- Mega Stones: one at most, Gold Rush first, then Swarm, then the map's own
{
  const megas = new Set(["Aerodactylite", "Beedrillite", "Houndoominite", "Cameruptite"]);
  const all = withRandom(0, () => rollWildDrops({ species: "pidgey", types: ["Normal", "Flying"], map: "N Castle", goldRush: true, swarm: true }));
  const got = all.filter((x) => megas.has(x));
  ok(got.length === 1 && got[0] === "Aerodactylite", `with Gold Rush, Swarm and a map stone all able to drop, only the Gold Rush one does (${got.join(", ")})`);
  const sw = withRandom(0, () => rollWildDrops({ species: "pidgey", types: ["Normal", "Flying"], map: "N Castle", swarm: true })).filter((x) => megas.has(x));
  ok(sw.length === 1 && sw[0] === "Beedrillite", "with a Swarm and the map's stone, the Swarm's");
  const crater = withRandom(0, () => rollWildDrops({ species: "numel", types: ["Fire", "Ground"], map: "Stark Crater" }));
  ok(crater.includes("Cameruptite"), "Cameruptite drops in Stark Crater (the Summer event)");
}

// --- the tournament's 1st-place item: a Charm, a Mega Stone or (the owner, 2026-12-18, in the Coin Pouch's place) a Collector Crypt pack, nothing else
{
  const seen = new Set<string>();
  for (let i = 0; i < 3000; i++) { const p = tourFirstItem(); if (!p) continue; seen.add(/ Charm$/.test(p.item) ? "Charm" : p.item === TOUR_PACK ? "Pack" : /ite( [XY])?$/.test(p.item) ? "Mega" : p.item); }
  ok(seen.size === 3 && seen.has("Charm") && seen.has("Mega") && seen.has("Pack"), `only Charms, Mega Stones and Collector Crypt packs (${[...seen].join(", ")})`);
}

// --- Elites: x1.5 EXP, and a 20% chance of one Elite Token
{
  const o = { result: "win", partyState: [] } as unknown as BattleOutcome;
  const party = [{ species: "pikachu", level: 10, hp: 20 }] as any;
  ok(expMult(party, { ...o, elite: true }) === ELITE_EXP_MULT && expMult(party, { ...o, elite: true, isTrainer: true }) === 1, "an Elite gives x1.5 EXP (never a trainer's)");
  let tokens = 0, qty = 0; const n = 20000;
  for (let i = 0; i < n; i++) { const r = wildRewards({ shiny: false, elite: true, rarity: "ExtremelyRare", legendary: false, won: true, party: [] }); const t = r.items.find((x) => x.item === "Elite Token"); if (t) { tokens++; qty += t.qty; } }
  ok(tokens / n > 0.18 && tokens / n < 0.22 && qty === tokens, `one Elite Token about 1 time in 5 (${tokens} of ${n})`);
}

// --- x2 events: the shiny odds double, and so does a bought mount's Shiny chance
{
  const flags = (x2: boolean, roll: number) => rollWildFlags({ legendary: false, canBeElite: false, gm: false, lure: false, swarm: false, map: "Route 1", x2, rnd: () => roll });
  ok(!flags(false, 1.5 / 1024).shiny && flags(true, 1.5 / 1024).shiny && !flags(true, 2.5 / 1024).shiny, "x2 Shiny doubles a wild's shiny odds");
  const mount = (x2: boolean, roll: number) => mountDelivery("Mamoswine Mount", () => roll, x2);
  const plain = mount(false, 0.07), doubled = mount(true, 0.07);
  if (plain.item !== "Mamoswine Mount" || doubled.item === plain.item) {
    // the mount used here needs a Shiny variant; find one that has
    ok(false, `test mount has no Shiny variant (${plain.item} / ${doubled.item})`);
  } else ok(doubled.mountShiny && !mount(true, 0.11).mountShiny, "x2 Shiny doubles a bought mount's 1/20 Shiny chance to 1/10");
}

// --- second pass (2026-12-08): the original's wild levels, Moon Stones in Mt Moon
{
  const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];
  ok(same(wildLevelBand("Ancient Cave R3", "Hoenn"), [70, 80]) && same(wildLevelBand("Mossy Cave Fire Cavern", "Johto"), [80, 90]), "Ancient Cave rooms Lv70-80, Mossy Cave caverns Lv80-90");
  ok(same(wildLevelBand("N Castle Basement", "Unova"), [110, 115]) && same(wildLevelBand("Faraway Island 3", "Hoenn"), [85, 100]), "N Castle Lv110-115, Faraway Island Lv85-100 whatever the floor's region");
  ok(same(wildLevelBand("Route 1", "Kanto"), [2, 5]), "an ordinary route keeps its band");
  const moon = (species: string, map: string) => withRandom(0, () => rollWildDrops({ species, types: ["Rock"], map })).filter((x) => x === "Moon Stone").length;
  ok(moon("geodude", "Mt Moon B1") === 1 && moon("clefairy", "Mt Moon B1") === 1 && moon("geodude", "Rock Tunnel") === 0, "every Pokémon in Mt Moon can drop a Moon Stone (one, never two)");
}

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
if (fail) process.exit(1);
