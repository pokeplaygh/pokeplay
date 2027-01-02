// Fishing rules shared by client and server: 6 rods with level requirements + hook rates, a
// level-scaled fishing speed (bite cadence), ability-boosted hook chance, the original's area/rarity/
// perfect XP rates, and per-area Fishing-level gates. The client runs the cast and the minigame;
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

// --- THE HOOK BAR -----------------------------------------------------------
// "Press Space to Hook": a cursor sweeps the bar end to end and back; stopping it in the hook zone
// lands the Pokémon, and in the thin green slice at the zone's middle it is a PERFECT hook (1.5x).
// The server places the zone (a number `u` it rolls at the bite) and judges the press itself from
// when the press came, with these same functions: a perfect hook used to be the client's word.
export const FISH_BAR_SWEEP_MS = 1150;  // one pass, end to end
export const FISH_BAR_MAX_MS = 8000;    // no press by then: the Pokémon is gone
export const FISH_PERFECT_FRAC = 0.14;  // the green slice, as a share of the bar
/** Where the cursor is (0 to 1) this long after the bar opened. */
export function fishBarPos(ms: number): number {
  const t = (Math.max(0, ms) / FISH_BAR_SWEEP_MS) % 2;
  return t <= 1 ? t : 2 - t;
}
/** The zones, from the server's roll `u` (0 to 1) and the hook zone's width (the rod's hook chance). */
export function fishBarZones(u: number, frac: number): { start: number; frac: number; perfectStart: number; perfectFrac: number } {
  const f = Math.max(0.05, Math.min(1, Number(frac) || 0));
  const start = Math.max(0, Math.min(1, Number(u) || 0)) * (1 - f);
  const perfectFrac = Math.min(f, FISH_PERFECT_FRAC);
  return { start, frac: f, perfectStart: start + (f - perfectFrac) / 2, perfectFrac };
}
/** What a press this long after the bar opened is. */
export function fishBarResult(u: number, frac: number, ms: number): "miss" | "hook" | "perfect" {
  const z = fishBarZones(u, frac), pos = fishBarPos(ms);
  if (pos >= z.perfectStart && pos <= z.perfectStart + z.perfectFrac) return "perfect";
  return pos >= z.start && pos <= z.start + z.frac ? "hook" : "miss";
}

// --- FISHING XP PER CATCH ---------------------------------------------------
// The ORIGINAL's rates (owner, 2026-12-24: "use the original ones but keep the half exp per level").
// No formula was ever published; these come from players' hook-by-hook measurements on the
// original's forum (topics 22005, 32995, 33427), read 2026-12-24:
//   - a regular hook on a common fish paid about 30 in Kanto's open water, 59-66 in Johto's, 73 in
//     Hoenn's; Toto Cave (Lv 30) 123, Dragons Den (Lv 40) 146, Altering Cave (45) and Ancient Cave
//     (55) about 183, Mossy Cave (75) and Ancient Dungeon (80) about 300;
//   - each hook landed within about 13% of the area's average, either way;
//   - a perfect hook paid exactly 1.5x; an uncommon fish about 1.5x, a rare about 6x, a very rare
//     about 6.4x (a Dragons Den Seadra: 935 regular, 1,400 perfect).
// NOT measured by anyone, so estimated here from their neighbours: the Safari Zones, Turtle Cove,
// Cerulean Cave / Water Labyrinth, the Battle Zone, Water Temple and the level-100 waters (the guide
// only says those pay "similar fishing exp to Water Temple"), Sinnoh's and Unova's open water, and
// the extremely rare tier (set equal to very rare). A shiny's x2 and the AFK Rod's half are ours.
// The level curve stays ours (half the original's), so levelling is about 1.5x the original's speed.
const TIER_XP_MULT: Record<Rarity, number> = {
  Common: 1, Uncommon: 1.5, Rare: 6, VeryRare: 6.4, ExtremelyRare: 6.4,
};
/** Open water (no Fishing level needed): a regular hook on a common fish, by region. */
const OPEN_WATER_XP: Record<string, number> = { Kanto: 30, Johto: 63, Hoenn: 73, Sinnoh: 85, Unova: 95 };
/** Gated water, by the Fishing level it needs: [level needed, XP]. Measured: 30, 40, 45, 55, 75, 80.
 *  Not a smooth line in the original either (the Hoenn Safari Zone, 50, paid less than Altering Cave, 45). */
const GATED_XP: [number, number][] = [
  [15, 75], [20, 90], [25, 105], [30, 123], [35, 135], [40, 146], [45, 183], [50, 165], [55, 183],
  [60, 200], [70, 260], [75, 300], [80, 300], [100, 300],
];
/** Each hook pays this far above or below the area's average, at most. */
export const FISH_XP_SPREAD = 0.13;
/** The average a regular hook on a common fish pays in an area. */
export function fishingBaseXp(areaReqLevel: number, region?: string): number {
  if (!(areaReqLevel > 0)) return OPEN_WATER_XP[region ?? ""] ?? OPEN_WATER_XP.Kanto;
  let best = GATED_XP[0];
  for (const row of GATED_XP) if (row[0] <= areaReqLevel) best = row; // the highest tier this water reaches
  return best[1];
}
/** `roll` (0 to 1) places the hook inside the spread; left out, it is the average. */
export function fishingXpForCatch(opts: {
  rarity: Rarity; shiny: boolean; areaReqLevel: number; perfect: boolean; afk: boolean; region?: string; roll?: number;
}): number {
  const roll = Number.isFinite(opts.roll) ? Math.min(1, Math.max(0, opts.roll as number)) : 0.5;
  let xp = fishingBaseXp(opts.areaReqLevel, opts.region) * TIER_XP_MULT[opts.rarity] * (1 + FISH_XP_SPREAD * (2 * roll - 1));
  if (opts.perfect) xp *= 1.5;
  if (opts.shiny) xp *= 2;
  if (opts.afk) xp *= 0.5;
  return Math.max(1, Math.round(xp));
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
