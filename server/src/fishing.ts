// Fishing XP, server-side. The client used to add the XP itself when it hooked something, and
// Fishing level opens the gated waters, the better rods and the Fisherman achievements (a 30 Day GM
// Ticket and the Master Rod at 100), so a tampered one could simply write Lv100. `fishingXp` is now
// a server-owned field of the save: it moves only here, when a battle with a hooked Pokémon starts.
//
// What is checked: the Pokémon really is in this map's fishing water (which also fixes its rarity;
// in the Altering Cave that is the day's roster, altering.ts),
// the player's level meets the area's gate, the rod is one they own and can use, and enough time
// has passed since their line went in for the rod to have had a bite. A PERFECT hook (×1.5) is
// judged here too (perfectHook, below; it was the client's word until 2026-12-24). NOT checked here:
// that they are standing at water (the room checks that before it rolls the wild).
//
// Pure: the caller stores `fishingXp`.
import { ROD_BY_NAME, FISH_BAR_MAX_MS, bestUsableRod, fishAreaRequirement, fishBarResult, fishingSpeedMs, fishingXpForCatch, rodUsable, trainerLevelInfo, ELITE_SKILL_XP_MULT, type Rod } from "@pn/shared";
import { fishRarity } from "./battlecheck.js";
import { alteringRarity } from "./altering.js";
import { regionOfMap } from "./regionlock.js";

// Twin of the client's value (altar.ts altarMult).
const ALTAR_FISHING_MULT = 2;
const CAVE = "Altering Cave";
const RARITIES = new Set(["Common", "Uncommon", "Rare", "VeryRare", "ExtremelyRare"]);
/** A bite can't come sooner than the rod's cadence; this much slack is for lag. */
export const FISH_TIME_SLACK = 0.7;

/** The rod in use: the chosen one when it's owned and usable, else the best usable one, else the
 *  Old Rod every trainer is guaranteed. */
export function rodFor(bag: Record<string, number>, level: number, chosen?: string, staff = false): Rod {
  const reach = staff ? Infinity : level; // staff may use an OWNED rod above their Fishing level
  if (chosen && rodUsable(chosen, bag, reach)) return ROD_BY_NAME[chosen];
  return bestUsableRod(bag, reach) ?? ROD_BY_NAME["Old Rod"];
}

/** The hook bar the server opened for a bite: when, where its zones are (`u`), how wide the hook zone. */
export interface FishBar { at: number; u: number; frac: number }
/** How long after the press the battle's start may reach the server (the bar reaches the client a
 *  moment after `at`, and the press travels back). */
export const FISH_BAR_LAG_MS = 6000;
/** Was this hook perfect? The client says only WHEN it pressed (`ms` after its bar opened). That has
 *  to fit the server's own clock, and land in the green slice of the bar the server placed.
 *  No bar asked for (an old or modified client), or a time that can't be: not perfect.
 *  What this can't tell: a program that presses at the right moment from a person who does. */
export function perfectHook(bar: FishBar | undefined, ms: unknown, now: number): boolean {
  if (!bar || typeof ms !== "number" || !Number.isFinite(ms) || ms < 0 || ms > FISH_BAR_MAX_MS) return false;
  const waited = now - bar.at; // the press can't be later than this, nor much earlier
  if (ms > waited + 150 || ms < waited - FISH_BAR_LAG_MS) return false;
  return fishBarResult(bar.u, bar.frac, ms) === "perfect";
}

export interface FishCatchInput {
  fishingXp: number;            // the stored total
  bag: Record<string, number>;
  map: string | undefined; region?: string;
  species: string; legendary: boolean; shiny: boolean;
  elite?: boolean;              // an Elite on the line: "increased mining/fishing experience"
  perfect: boolean; chosenRod?: string;
  altar: boolean;
  sinceCastMs: number | undefined; // since the line went in, or since the last catch; undefined = never cast
  roll?: number;                // where in the area's spread this hook lands (0 to 1); left out: random
  staff?: boolean;              // admin or Global Mod (the server's word): rod and area levels are waived
}
export type FishCatch = { xp: number; fishingXp: number; level: number; rod: string; perfect: boolean } | { skip: string };

export function fishCatch(i: FishCatchInput): FishCatch {
  if (i.legendary) return { skip: "legendary" }; // a hooked legendary never paid Fishing XP
  const total = Math.max(0, Number(i.fishingXp) || 0);
  const level = trainerLevelInfo(total).level;
  const need = fishAreaRequirement(i.map ?? "", i.region);
  if (level < need && !i.staff) return { skip: `Fishing Lv ${level} is under this area's ${need}` };
  const rarity = i.map === CAVE ? alteringRarity(i.species) : fishRarity(i.map, i.species);
  if (!rarity || !RARITIES.has(rarity)) return { skip: `${i.species} can't be fished on ${i.map}` };
  const rod = rodFor(i.bag, level, i.chosenRod, !!i.staff);
  const minMs = fishingSpeedMs(level, rod) * FISH_TIME_SLACK;
  if (i.sinceCastMs === undefined) return { skip: "no line in the water" };
  if (i.sinceCastMs < minMs) return { skip: `hooked after ${Math.round(i.sinceCastMs)} ms (min ${Math.round(minMs)})` };
  // The rate's region is the server's own (its map data), never `i.region`, which can be the client's
  // word for a map the server doesn't know; such a map pays the lowest open-water rate.
  const perfect = i.perfect && !rod.afk; // the AFK Rod has no minigame to be perfect at
  const xp = Math.floor(fishingXpForCatch({ rarity: rarity as any, shiny: i.shiny, areaReqLevel: need, perfect, afk: rod.afk, region: regionOfMap(i.map), roll: i.roll ?? Math.random() }) * (i.altar ? ALTAR_FISHING_MULT : 1) * (i.elite ? ELITE_SKILL_XP_MULT : 1));
  return { xp, fishingXp: total + xp, level: trainerLevelInfo(total + xp).level, rod: rod.name, perfect };
}
