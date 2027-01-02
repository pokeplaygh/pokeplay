// Unit checks for the security audit of 2026-12-08. Run: npx tsx src/security.test.ts
import { ServerBattle } from "./server-battle.js";
import { buildCaughtMon } from "./progression.js";
import { wildLevelCeiling, wholeLevel, WILD_LEGENDARY_LEVEL } from "./wildlevel.js";
import { rankOf, reservedName, hiddenFromBoards, adminOnlyRefuses } from "./ranks.js";
import { ownedBattleParty, TOWER_PARTY_LEVEL } from "./ownparty.js";
import { evolvedAbility } from "./intents.js";
import { guardBadges } from "./flags.js";
import { wildRarity } from "./wildroll.js";
import { wildLevelBand } from "@pn/shared";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };

const me = [{ species: "squirtle", name: "Squirtle", level: 10, hp: 30, maxHp: 30, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }] as any;

// A wild with its genes cleared (as the room clears a player's) gets the server's roll.
let perfect = 0;
for (let i = 0; i < 6; i++) {
  const foe = [{ species: "pidgey", name: "Pidgey", level: 5, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }] as any;
  const b = new ServerBattle(structuredClone(me), 0, foe, { map: "Route 1" });
  const g: any = b.wildGenes();
  if (Object.values(g.ivs ?? {}).every((v) => v === 31)) perfect++;
}
ok(perfect === 0, "a wild with no genes sent rolls its own (never all 31)");

// Foe levels are whole numbers, the same for the fight and for the rewards.
{
  const foe = [{ species: "pidgey", name: "Pidgey", level: "1000000000", hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }] as any;
  const b = new ServerBattle(structuredClone(me), 0, foe, { map: "Route 1" });
  ok(b.foeLevels()[0] === 115 && b.snapshot().foe.level === 115, `a string level becomes one number for sim and rewards (${b.foeLevels()[0]} / ${b.snapshot().foe.level})`);
}

// Caught IVs are clamped.
const caught = buildCaughtMon("pidgey", 5, false, "t", undefined, { ivs: { hp: 999, atk: -4, def: 31, spa: 0, spd: 12.7, spe: "x" as any } });
ok(!!caught && caught.ivs.hp === 31 && caught.ivs.atk === 0 && caught.ivs.spd === 12 && caught.ivs.spe === 0, "a caught Pokémon's IVs are whole numbers 0..31", caught?.ivs);

// Wild level ceilings.
ok(wildLevelCeiling("Route 1", "pidgey", [10]) === wildLevelBand("Route 1", "Kanto")[1], "Route 1's ceiling is its band");
ok(wildLevelCeiling("Route 1", "mewtwo", [10]) === WILD_LEGENDARY_LEVEL, "a legendary's is Lv60");
ok(wholeLevel("15") === 15 && wholeLevel(1e12) === 115 && wholeLevel("junk") === 1 && wholeLevel(-3) === 1, "levels are made whole and in range");

// Rarity is never the client's for a listed species, on land or in the map's own water.
ok(wildRarity("Route 1", "pidgey", "ExtremelyRare") !== "ExtremelyRare", "a listed species keeps its listed rarity");
ok(wildRarity("Pallet Town", "magikarp", "ExtremelyRare") !== "ExtremelyRare", "so does one from the map's own water");

// Admin names.
const env = process.env.NODE_ENV;
process.env.NODE_ENV = "production";
ok(rankOf("w", "dev") === "player" && rankOf("w", "DEV") === "player", "on production the test name 'dev' is NOT an admin");
const ADMINW = "TestAdminWa11et1111111111111111111111111111";
process.env.PP_ADMIN_WALLETS = ADMINW;
ok(reservedName("dev") && reservedName("tst40874") && reservedName("Player-ab12"), "and nobody may register 'dev' or a bot's name there");
ok(!reservedName("dev", ADMINW), "except the owner's admin wallet, which may take 'dev'");
ok(rankOf(ADMINW, "dev") === "admin", "the owner's wallet is an admin");
ok(hiddenFromBoards(ADMINW, "dev") && hiddenFromBoards("w", "tst123") && hiddenFromBoards("w", "Player-ab12"), "the admin and the bots are never on a leaderboard");
ok(!hiddenFromBoards("w", "Hades") && !hiddenFromBoards("w", "developer") && !hiddenFromBoards("w", "Robot"), "a real player is");
ok(!adminOnlyRefuses("w") && !adminOnlyRefuses(undefined), "an ordinary server lets everyone in");
process.env.PP_ADMIN_ONLY = "1";
ok(!adminOnlyRefuses(ADMINW) && adminOnlyRefuses("w") && adminOnlyRefuses(undefined), "the private dev server lets only the admin wallet in");
delete process.env.PP_ADMIN_ONLY;
ok(rankOf("w", "aass") === "player" && !reservedName("aass"), "the retired 'aass' is an ordinary name now");
process.env.NODE_ENV = "development";
ok(rankOf("w", "dev") === "admin" && !reservedName("dev"), "off production 'dev' stays the test admin");
process.env.NODE_ENV = env;

// The Battle Tower party is Lv100 whatever the client says.
{
  const stored = [{ uid: "a", species: "squirtle", name: "Squirtle", level: 12, exp: 0, hp: 20, maxHp: 34, shiny: false, moves: [{ id: "tackle", pp: 35, maxPp: 35 }], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, nature: "Hardy", ability: "Torrent", status: "", happiness: 0 }] as any;
  const t = ownedBattleParty([{ species: "squirtle", level: 9999, hp: 99999, maxHp: 99999 }] as any, stored, true);
  ok(!!t && t[0].level === TOWER_PARTY_LEVEL && t[0].maxHp < 400 && t[0].hp === t[0].maxHp, `the tower team is Lv100 with a real HP bar (Lv${t?.[0].level}, ${t?.[0].hp}/${t?.[0].maxHp})`);
}

// Evolution keeps an ability that carries over.
ok(evolvedAbility("Torrent", "wartortle", "Rain Dish", "Torrent") === "Torrent", "an ability that carries over is kept, whatever the client picks");
ok(evolvedAbility("Overgrow", "wartortle", "Rain Dish", "Torrent") === "Rain Dish", "otherwise the client's valid roll is taken");
ok(evolvedAbility("Overgrow", "wartortle", "Huge Power", "Torrent") === "Torrent", "and an invalid pick falls back to the server's own");

// Duplicate badges collapse.
const g = guardBadges(["Boulder", "Boulder", "Boulder"], ["Boulder"], true);
ok(g.flags?.length === 1, "repeated copies of a badge are stored once", g);

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
