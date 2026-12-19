// Stage 3f (wild flags + rewards) — run with: npx tsx src/wildroll.test.ts
import { rollWildFlags, wildRarity, wildRewards } from "./wildroll.js";
import { seedShadow, shadowGrant, shadowCheck, dropShadow } from "./shadow.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const base = { legendary: false, canBeElite: true, gm: false, lure: false, swarm: false };
const seq = (...v: number[]) => { let i = 0; return () => v[i++] ?? 0.999; };

// The odds, at the edge of each boost
{
  const justUnder = (odds: number) => () => odds - 1e-9;
  const shiny = (o: Partial<typeof base> & { lead?: any; map?: string }, at: number) => rollWildFlags({ ...base, ...o, rnd: justUnder(at) }).shiny;
  ok(shiny({}, 1 / 1024), "base shiny odds are 1/1024");
  ok(!rollWildFlags({ ...base, rnd: () => 1 / 1024 }).shiny, "and not a hair more");
  ok(shiny({ lead: { hp: 1, heldItem: "Shiny Charm" } }, 1.25 / 1024), "a live lead's Shiny Charm is +25%");
  ok(!shiny({ lead: { hp: 0, heldItem: "Shiny Charm" } }, 1.25 / 1024), "a fainted lead's charm does nothing");
  ok(shiny({ lure: true }, 1.25 / 1024), "a Shiny Lure is +25%");
  ok(shiny({ gm: true }, 1.2 / 1024), "Gold Membership is +20%");
  ok(shiny({ swarm: true }, 1.1 / 1024), "a swarm is +10%");
  ok(shiny({ map: "Altering Cave" }, 1.1 / 1024), "the Altering Cave is +10%");
  ok(rollWildFlags({ ...base, rnd: seq(0.9, 1 / 50 - 1e-9) }).elite, "Elite is 1/50");
  ok(!rollWildFlags({ ...base, rnd: seq(0.9, 1 / 50) }).elite, "and not a hair more");
  ok(!rollWildFlags({ ...base, legendary: true, rnd: () => 0 }).elite, "a Legendary is never Elite");
  ok(!rollWildFlags({ ...base, canBeElite: false, rnd: () => 0 }).elite, "off-table encounters are never Elite");
}

// Rarity comes from the table when the species is listed
{
  const claimedHigh = wildRarity("Route 1", "pidgey", "ExtremelyRare");
  ok(claimedHigh !== "ExtremelyRare", "a Route 1 local can't claim ExtremelyRare: " + claimedHigh);
  ok(wildRarity("Nowhere", "mew", "Rare") === "Rare", "off-table falls back to the claim");
  ok(wildRarity("Nowhere", "mew", "constructor") === "Common", "a nonsense claim is Common");
  ok(wildRarity("Altering Cave", "nosuchmon", "ExtremelyRare") === "Common", "in the Altering Cave a claim counts for nothing");
}

// Rewards
{
  const r = (o: any) => wildRewards({ shiny: false, elite: false, rarity: "Common", legendary: false, won: true, party: [], rnd: () => 0.999, ...o });
  ok(r({}).items.length === 0, "an ordinary win pays nothing extra");
  ok(r({ elite: true, rarity: "VeryRare", rnd: () => 0.19 }).items[0]?.item === "Elite Token" && r({ elite: true, rarity: "VeryRare", rnd: () => 0.19 }).items[0].qty === 1, "an Elite pays one Elite Token on a roll under 20%");
  ok(r({ elite: true, rarity: "ExtremelyRare", rnd: () => 0.2 }).items.length === 0, "…and none at or above it (\"a 20% chance to drop an Elite Token\")");
  const orbs = (rarity: string, won: boolean, legendary = false) => r({ shiny: true, rarity, legendary, won }).items[0].qty;
  ok(orbs("Common", true) === 2 && orbs("Uncommon", true) === 6 && orbs("Rare", true) === 12 && orbs("ExtremelyRare", true) === 12 && orbs("ExtremelyRare", true, true) === 12, "beating a shiny pays the original's release amounts: 2, 6, 12");
  ok(orbs("Common", false) === 3 && orbs("Uncommon", false) === 9 && orbs("VeryRare", false) === 18 && orbs("Rare", false, true) === 18, "catching one pays the self-caught amounts: 3, 9, 18");
  ok(r({ elite: true, won: false, rnd: () => 0 }).items.length === 1, "a catch pays too");
  const mon = [{ species: "meowth", ability: "Pickup" }];
  ok(!r({ party: mon, rnd: () => 0 }).pickup && r({ party: mon, rnd: () => 0.999 }).items.length === 0, "Pickup finds nothing (it is not on the original's out-of-battle list)");
}

// The shadow takes the same rewards the client adds
{
  process.env.PP_SHADOW = "1";
  seedShadow("w", { bag: { "Elite Token": 1 }, party: [] });
  shadowGrant("w", [{ item: "Elite Token", qty: 2 }, { item: "Potion", qty: 1 }]);
  const d = shadowCheck("w", { bag: { "Elite Token": 3, Potion: 1 }, party: [] });
  ok(d.length === 0, "no divergence after a reward: " + d.join(" | "));
  dropShadow("w");
  delete process.env.PP_SHADOW;
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
