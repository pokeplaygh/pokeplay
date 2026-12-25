// LLE, "legendless encounters": the original game's pity counter for legendaries.
// (Source: PPOBuddy's Encounter Rates guide, section "Legendless Encounters (LLE)".)
//
//   · Each wild encounter that is NOT a legendary, in a place where you could have met one, adds 1
//     to your LLE for that legendary. LLE is kept per legendary.
//   · The higher it is, the likelier that legendary becomes. The boost follows an s-curve: next to
//     nothing at first, climbing fast around the average number of encounters a legendary takes,
//     and levelling off at about +80% at twice that. (+80% on the odds, not an 80% chance.)
//   · The Synchronize rate on that legendary grows with it too: 26% at 0, 100% at the cap.
//   · Mining counts: one LLE per successful mine, if you meet the Regis' requirements.
//   · Event legendaries are unaffected.
//   · Meeting the legendary sets its counter back to 0. `/lle` shows the counters.
//
// What is ours:
//   · THE SCALE. The original's numbers are for its own legendary rate, where a legendary took
//     about 95,000 encounters on average: its curve turns at 95-100k, tops out at 200k and the
//     Synchronize rate caps at 150k. Our legendary rate is 1 in 10,000 (the owner's call), so the
//     same three points sit at 10,000 / 20,000 / 15,000: the same shape, a tenth of the length.
//   · The exact curve. The guide says "the exact formula is not known"; this is a logistic one
//     that passes through the points it describes.
//   · The Synchronize rate rising in a straight line between its two published ends.

//   · PER MAP (the owner, 2026-12-23). Each map keeps its own counter for a legendary: Suicune's
//     LLE at one cave is not its LLE at the Fishing Contest's lake. The exception is a legendary
//     that ROAMS (a new route every day): it keeps one counter of its own, wherever it is, or it
//     could never build up. A counter from before this (kept per legendary only) is where each
//     map's counter for that legendary starts, so nobody lost what they had.

/** The counter's name in a save: "mew@Faraway Island" for a legendary that lives on a map, plain
 *  "raikou" for one that roams (and for the counters from before they were kept per map). */
export const lleKey = (species: string, map: string, roams: boolean): string => (roams ? species : `${species}@${map}`);
/** A counter's name, taken apart. `map` is "" for a roamer's (or an old) counter. */
export function lleKeyParts(key: string): { species: string; map: string } {
  const i = key.indexOf("@");
  return i < 0 ? { species: key, map: "" } : { species: key.slice(0, i), map: key.slice(i + 1) };
}

/** Encounters at which the boost is half way up: the average a legendary takes at our rate. */
export const LLE_MID = 10_000;
/** The boost at the top of the curve: +80%. */
export const LLE_MAX_BOOST = 0.8;
/** LLE at which a Synchronize lead always passes its nature on. */
export const LLE_SYNC_CAP = 15_000;
const SYNC_BASE = 0.26;
const WIDTH = LLE_MID * 0.15; // how sharply the curve turns: near its top by 1.5×, flat by 2×

/** The seasonal legendaries. "Event legendaries are unaffected by LLE." */
const EVENT_LEGENDARIES = new Set(["celebi", "volcanion", "yveltal", "xerneas"]);
/** Does this legendary keep an LLE counter? */
export const usesLle = (species: string): boolean => !EVENT_LEGENDARIES.has(String(species).toLowerCase());

const curve = (n: number) => 1 / (1 + Math.exp(-(n - LLE_MID) / WIDTH));
const FLOOR = curve(0);
/** What a legendary's odds are multiplied by at this LLE: exactly 1 at 0, about 1.4 at LLE_MID,
 *  1.8 from twice that on. */
export function lleBoost(lle: number): number {
  const n = Math.max(0, Number(lle) || 0);
  return 1 + LLE_MAX_BOOST * Math.max(0, (curve(n) - FLOOR) / (1 - FLOOR));
}
/** The chance a Synchronize lead passes its nature to this legendary: 26% at 0, 100% at the cap. */
export function lleSyncRate(lle: number): number {
  const n = Math.max(0, Number(lle) || 0);
  return SYNC_BASE + (1 - SYNC_BASE) * Math.min(1, n / LLE_SYNC_CAP);
}

/** Settle the counters after one roll. `here` are the LLE legendaries that could have been met;
 *  `met` is the one that was, if any. Returns the LLE the met one had (what its Synchronize rate
 *  is worked out from). A legendary encounter adds nothing to the others: only a legendless one does. */
export function lleSettle(table: Record<string, number>, here: string[], met: string | null): number {
  // (`here` and `met` are counter names: lleKey. usesLle reads the species out of one.)
  if (met && usesLle(lleKeyParts(met).species)) {
    const had = table[met] ?? 0;
    table[met] = 0;
    return had;
  }
  if (!met) for (const sp of new Set(here)) if (usesLle(lleKeyParts(sp).species)) table[sp] = (table[sp] ?? 0) + 1;
  return 0;
}
