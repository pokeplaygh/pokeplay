// Happiness, as the original game ran it. The rules are in shared/src/happiness.ts (one table for
// the client and the server); this file only counts the steps.
//
// The summary card shows the RAW NUMBER and nothing else (user's call, 2026-07-12). Do not add a
// tier word after it.
import { addHappiness, STEPS_PER_HAPPINESS } from "@pn/shared";
import type { OwnedPokemon } from "./state";

export { addHappiness, happyEnough, evoTimeOk, HAPPINESS_START, HAPPINESS_MAX, HAPPINESS_MIN, HAPPINESS_LEGACY, HAPPY_EVOLVE, STEPS_PER_HAPPINESS, type HappinessEvent } from "@pn/shared";

// The counter is on the session, not on each Pokémon, so one swapped into the party mid-stride
// doesn't inherit a nearly-complete step count.
let steps = 0;

/** Call once per overworld step. Every 256th, the whole party gains one happiness.
 *  Returns true on the step that pays out: the caller saves, and tells the server, only then. */
export function walkStep(party: OwnedPokemon[]): boolean {
  if (++steps < STEPS_PER_HAPPINESS) return false;
  steps = 0;
  for (const mon of party) addHappiness(mon, "walk");
  return true;
}
