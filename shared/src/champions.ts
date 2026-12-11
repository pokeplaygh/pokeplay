// The Elite Four titles. A region's `beat<Region>E4` flag opens that region's legendaries, the road
// to the next region and the Champion achievements, so the server is the one that hands it out
// (server/src/flags.ts): the client reads these same tables to know which room is a Champion's.

/** The flag a region's Elite Four sets. */
export const E4_FLAG_BY_REGION: Record<string, string> = {
  Kanto: "beatKantoE4", Johto: "beatJohtoE4", Hoenn: "beatHoennE4",
  Sinnoh: "beatSinnohE4", Unova: "beatUnovaE4",
};

/** The Champion's arena of each region, by map name, and the flag a win there earns. Keyed by the
 *  ARENA, not the Champion's name: Lance is the Kanto Elite Four's 4th member AND the Johto Champion. */
export const CHAMPION_ARENA_FLAG: Record<string, string> = {
  "Elite Four F5": "beatKantoE4",
  "Johto Elite Four F5": "beatJohtoE4",
  "Hoenn Champion Room": "beatHoennE4",
  "Sinnoh Elite Four Champion Room": "beatSinnohE4",
  "Unova Champion Room": "beatUnovaE4",
};

/** The Mega Stone each region's Champion gives, once, to whoever beats them (the original's "Mega
 *  Stone Information": "UNTRADABLE reward for beating Kanto Champion Blue", and so on), by title flag. */
export const CHAMPION_STONE: Record<string, string> = {
  beatKantoE4: "Pidgeotite", beatJohtoE4: "Ampharosite", beatHoennE4: "Sharpedonite",
  beatSinnohE4: "Garchompite", beatUnovaE4: "Audinite",
};
/** The stone as it sits in a bag. */
export const championStoneItem = (titleFlag: string): string | undefined => (CHAMPION_STONE[titleFlag] ? `${CHAMPION_STONE[titleFlag]} (untradeable)` : undefined);
/** The flag that says a player has had a Champion's stone (so it is given once, whoever holds it now). */
export const championStoneFlag = (titleFlag: string): string => `champStone:${titleFlag}`;
