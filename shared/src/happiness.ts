// Happiness, as the ORIGINAL game ran it (PPOBuddy's Happiness guide is the source):
//
//   · A Pokémon has 0 happiness when it is obtained.
//   · Walking with it in the party: +1 per 256 steps.
//   · A level-up: +3 to +6, less the happier it already is.
//   · A vitamin (HP Up, Protein, Iron, Calcium, Zinc, Carbos): +10.
//   · A Soothe Bell doubles every gain except a vitamin's.
//   · Those are the only three ways it moves. Nothing lowers it: there is no penalty for fainting
//     and no bonus for beating a Gym Leader (both were ours, taken from the mainline games).
//   · It drives sixteen evolutions (see HAPPY_EVOLVE) and the power of Return and Frustration.
//
// One file for both sides. The client and the server used to keep a twin table each, and the
// server compares `happiness` between the two, so any drift was a false mismatch on every level-up.
//
// What the guide does NOT say, and is therefore ours:
//   · where the 3/4/5/6 bands fall (four even quarters of 0-255);
//   · how much happiness an evolution needs (220, the mainline figure).

export const HAPPINESS_START = 0;    // a newly obtained Pokémon
export const HAPPINESS_MAX = 255;
export const HAPPINESS_MIN = 0;
/** Pokémon saved before happiness was stored at all. They were shown as 70 and still are. */
export const HAPPINESS_LEGACY = 70;
/** Steps with a Pokémon in the party for +1. */
export const STEPS_PER_HAPPINESS = 256;
/** Happiness at which a friendship evolution happens on the next level-up. */
export const HAPPY_EVOLVE = 220;

export type HappinessEvent = "walk" | "levelUp" | "vitamin";

interface HasHappiness { happiness?: number; heldItem?: string }

/** A level-up is worth 6 to a stranger and 3 to a devoted Pokémon. */
function levelUpGain(h: number): number {
  return h < 64 ? 6 : h < 128 ? 5 : h < 192 ? 4 : 3;
}

/** Apply one event. Returns how far the happiness actually moved (0 at the cap). */
export function addHappiness(mon: HasHappiness, event: HappinessEvent): number {
  const before = mon.happiness ?? HAPPINESS_LEGACY;
  const raw = event === "walk" ? 1 : event === "vitamin" ? 10 : levelUpGain(before);
  const gain = event !== "vitamin" && mon.heldItem === "Soothe Bell" ? raw * 2 : raw;
  const after = Math.max(HAPPINESS_MIN, Math.min(HAPPINESS_MAX, before + gain));
  mon.happiness = after;
  return after - before;
}

/** Is this Pokémon happy enough for a friendship evolution? */
export const happyEnough = (mon: HasHappiness): boolean => (mon.happiness ?? HAPPINESS_LEGACY) >= HAPPY_EVOLVE;

/** Day runs 06:00-22:00 UTC (the original's guide: "Night time is from 22:00pm - 5.59am UTC").
 *  One clock for the client and the server, so the two never disagree
 *  about whether an Eevee becomes an Espeon or an Umbreon. */
export function isDaytime(now: number = Date.now()): boolean {
  const h = new Date(now).getUTCHours();
  return h >= 6 && h < 22;
}
/** Does an evolution's "during the day" / "at night" condition hold right now? */
export function evoTimeOk(condition: string | undefined, now: number = Date.now()): boolean {
  if (!condition) return true;
  if (condition.includes("during the day")) return isDaytime(now);
  if (condition.includes("at night")) return !isDaytime(now);
  return true;
}
