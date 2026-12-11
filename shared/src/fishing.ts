// Fishing rules shared by client and server: 6 rods with level requirements + hook rates, a
// level-scaled fishing speed (bite cadence), ability-boosted hook chance, rarity/area/shiny/
// perfect-scaled XP, and per-area Fishing-level gates. The client runs the cast and the minigame;
// the server awards the XP (server/src/fishing.ts) from these same numbers.
type Rarity = "Common" | "Uncommon" | "Rare" | "VeryRare" | "ExtremelyRare";

// --- ROD MODEL --------------------------------------------------------------
export interface Rod {
  name: string;
  reqLevel: number; // fishing level needed to USE this rod
  hookRate: number; // base chance (0–1) to hook on a press
  speedBoost: number; // fraction faster per cast cycle (0.05 = +5%); AFK = 0
  afk: boolean; // AFK rod: no minigame, less XP, slower cadence
  levelBonus: number; // added to the rolled fish level (capped at 100)
  source: string; // how it's obtained (shown in shop/error text)
}

// Ordered best → worst (so a "best usable" scan prefers stronger rods).
export const RODS: Rod[] = [
  { name: "Master Rod", reqLevel: 100, hookRate: 1.0, speedBoost: 0.05, afk: false, levelBonus: 8, source: "Crafted: Steel Rod + Master Ball" },
  { name: "Steel Rod", reqLevel: 50, hookRate: 0.8, speedBoost: 0.05, afk: false, levelBonus: 6, source: "Crafted: Super Rod + Steel Wire + Metal Coat" },
  { name: "AFK Rod", reqLevel: 50, hookRate: 0.18, speedBoost: 0, afk: true, levelBonus: 5, source: "Elite Token Store — 50 Elite Tokens" },
  { name: "Super Rod", reqLevel: 20, hookRate: 0.7, speedBoost: 0.05, afk: false, levelBonus: 4, source: "Fishing Guru, Fisherman's House 2 — ₽35,000" },
  { name: "Good Rod", reqLevel: 5, hookRate: 0.6, speedBoost: 0.05, afk: false, levelBonus: 2, source: "Fishing Guru, Fisherman's House 3 — ₽12,000" },
  { name: "Old Rod", reqLevel: 0, hookRate: 0.5, speedBoost: 0.05, afk: false, levelBonus: 0, source: "Starter — everyone gets one" },
];
export const ROD_BY_NAME: Record<string, Rod> = Object.fromEntries(RODS.map((r) => [r.name, r]));

export const ownsRod = (bag: Record<string, number>, name: string) => (bag[name] ?? 0) > 0;
/** Can the player use this rod right now (owns it AND meets the level req)? */
export function rodUsable(name: string, bag: Record<string, number>, fishingLevel: number): boolean {
  const r = ROD_BY_NAME[name];
  return !!r && ownsRod(bag, name) && fishingLevel >= r.reqLevel;
}
/** The rod F uses: "the F hotkey will use the first fishing rod in your inventory" (the original's
 *  guide). The bag's order is the order of its keys. */
export function firstRod(bag: Record<string, number>): Rod | null {
  for (const k of Object.keys(bag)) if (ROD_BY_NAME[k] && bag[k] > 0) return ROD_BY_NAME[k];
  return null;
}
/** The strongest rod the player both owns and is high-enough level to use. */
export function bestUsableRod(bag: Record<string, number>, fishingLevel: number): Rod | null {
  for (const r of RODS) if (rodUsable(r.name, bag, fishingLevel)) return r;
  return null;
}

// --- FISHING SPEED (hook-attempt cadence) -----------------------------------
// "You have a chance to hook a Pokémon every <fishing speed> seconds." Lower = faster.
// All rods except AFK: 2000 − level×10 ms; AFK: 2100 − level×10. Non-AFK rods then
// apply their +5% speed boost (×0.95). Floored so it never goes non-positive.
export function fishingSpeedMs(fishingLevel: number, rod: Rod): number {
  const base = (rod.afk ? 2100 : 2000) - fishingLevel * 10;
  return Math.max(250, Math.round(base * (1 - rod.speedBoost)));
}

// --- HOOK CHANCE ------------------------------------------------------------
// Base = rod hook rate; a lead with Suction Cups or Sticky Hold improves it.
const HOOK_ABILITIES = new Set(["Suction Cups", "Sticky Hold"]);
export function hookChance(rod: Rod, leadAbility?: string): number {
  let c = rod.hookRate;
  if (leadAbility && HOOK_ABILITIES.has(leadAbility)) c += 0.15;
  return Math.min(1, c);
}

// --- FISHING XP PER CATCH ---------------------------------------------------
// Scales with the fish's rarity tier, shininess, the AREA's required fishing level
// (higher areas = more XP), and a 1.5× bonus for a "perfect" (green-zone) hook. AFK
// rod earns half (no minigame skill). Tuned against the halved L³+40 1–100 curve.
const TIER_XP_MULT: Record<Rarity, number> = {
  Common: 1, Uncommon: 1.5, Rare: 2.5, VeryRare: 4, ExtremelyRare: 6,
};
export function fishingXpForCatch(opts: {
  rarity: Rarity; shiny: boolean; areaReqLevel: number; perfect: boolean; afk: boolean;
}): number {
  const base = 25 + opts.areaReqLevel * 6; // open water 25 → lvl-80 area 505
  let xp = base * TIER_XP_MULT[opts.rarity];
  if (opts.perfect) xp *= 1.5;
  if (opts.shiny) xp *= 2;
  if (opts.afk) xp *= 0.5;
  return Math.round(xp);
}

// --- AREA FISHING-LEVEL GATES -----------------------------------------------
// Maps that require a minimum Fishing level to fish in (original used the
// HasFishingLevel map condition). Keyed by map NAME (+ a few aliases for names
// that differ in encounters.json). 0 / absent = fishable at any level.
// NOTE: "Battle Zone — lvl 70" covers Fight Area + all its routes (incl. Full/New
// Moon); those are matched by region in fishAreaRequirement() once the region
// string is confirmed. Some names (Altering Cave, Ancient Cave/Dungeon) aren't in
// encounters.json yet — harmless until those maps exist.
export const FISH_AREA_REQ: Record<string, number> = {
  "Kanto Safari": 15, "Safari Zone": 15,
  "Turtle Cove": 20,
  "Cerulean Cave F4": 25, "Water Labyrinth": 25,
  "Toto Cave": 30,
  "Johto Safari": 35, "Johto Safari Zone": 35,
  "Dragons Den": 40,
  "Altering Cave": 45,
  "Hoenn Safari": 50, "Hoenn Safari Zone": 50,
  "Ancient Cave R2": 55, "Ancient Cavern R2": 55,
  "Sinnoh Safari": 60, "Sinnoh Safari Zone": 60,
  // The Battle Zone (the original's guide: "Fight Area / Resort Area / Survival Area & routes").
  "Fight Area": 70, "Resort Area": 70, "Survival Area": 70,
  "Route 225": 70, "Route 226": 70, "Route 227": 70, "Route 228": 70, "Route 229": 70, "Route 230": 70,
  // "check ... Fight Area and all routes including Full Moon and New Moon"
  // What bites there is in no source we have. The two islands with water (Full Moon, New Moon)
  // carry the Fight Area's fish and surf tables (the original's guide) as a stand-in (owner, 2026-12-08).
  "Full Moon Island": 70, "New Moon Island": 70, "Deep Full Moon Island": 70, "Deep New Moon Island": 70,
  "Mossy Cave": 75,
  "Ancient Dungeon": 80,
  "Water Temple": 80,
  "Whirl Islands B3": 100, // Lugia
  "Cave of Origin": 100,   // Kyogre
  "Dragonspiral Tower 1F": 100, // "Players can fish on this map if they have level 100 Fishing" (PPOBuddy)
};
/** Required Fishing level to fish on `mapName` (0 if unrestricted). */
export function fishAreaRequirement(mapName: string, region?: string): number {
  if (mapName in FISH_AREA_REQ) return FISH_AREA_REQ[mapName];
  // An area's sub-maps share its gate: the Kanto Safari Zone's maps are "Safari Zone East",
  // "Safari Zone North"… The space keeps "Route 22" from matching "Route 225"; the longest
  // matching name wins.
  let best = "";
  for (const area of Object.keys(FISH_AREA_REQ)) if (area.length > best.length && mapName.startsWith(area + " ")) best = area;
  if (best) return FISH_AREA_REQ[best];
  if (region === "Battle Zone") return 70;
  return 0;
}
