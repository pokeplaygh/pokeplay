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

// ---- The Elite Four as one run, and the wait after a defeat (the owner, 2026-12-24) ----------------
// "when fighting elite 4 members or gym members and you are defeated, you have to wait 15 minutes
// before u can retry … when u lose to any elite 4 member u get kicked out and have to do the whole
// e4 again". The server keeps both (server/src/bosslock.ts); the client shows them.

/** How long a trainer waits after losing to a Gym Leader or to anyone in an Elite Four. */
export const BOSS_RETRY_MS = 15 * 60 * 1000;

/** Each region's Elite Four, room by room in the order it is fought (the last is the Champion's). */
export const E4_ROOMS: Record<string, string[]> = {
  Kanto: ["Elite Four F1", "Elite Four F2", "Elite Four F3", "Elite Four F4", "Elite Four F5"],
  Johto: ["Johto Elite Four F1", "Johto Elite Four F2", "Johto Elite Four F3", "Johto Elite Four F4", "Johto Elite Four F5"],
  Hoenn: ["Hoenn Elite Four F1", "Hoenn Elite Four F2", "Hoenn Elite Four F3", "Hoenn Elite Four F4", "Hoenn Champion Room"],
  Sinnoh: ["Sinnoh Elite Four Room 1", "Sinnoh Elite Four Room 2", "Sinnoh Elite Four Room 3", "Sinnoh Elite Four Room 4", "Sinnoh Elite Four Champion Room"],
  Unova: ["Unova Elite Four R1", "Unova Elite Four R2", "Unova Elite Four R3", "Unova Elite Four R4", "Unova Champion Room"],
};

/** Where a trainer who is shown out of a league stands (its lobby, as after beating the Champion). */
export const E4_OUTSIDE: Record<string, { map: string; x: number; y: number }> = {
  Kanto: { map: "Indigo Plateau", x: 10, y: 3 },
  Johto: { map: "Indigo Plateau", x: 7, y: 3 },
  Hoenn: { map: "Hoenn Pokemon League Lobby", x: 16, y: 3 },
  Sinnoh: { map: "Sinnoh Pokemon League", x: 16, y: 3 },
  Unova: { map: "Unova Pokemon League", x: 16, y: 3 },
};

/** The league a map belongs to and how many of its rooms must be won to stand there: a battle room
 *  needs every room before it; Kanto's "_2" room (the same room after the fight) needs its own too. */
export function e4Place(map: string | null | undefined): { league: string; step: number; need: number; battle: boolean } | null {
  const name = String(map ?? "");
  for (const [league, rooms] of Object.entries(E4_ROOMS)) {
    const i = rooms.indexOf(name);
    if (i >= 0) return { league, step: i, need: i, battle: true };
    const j = rooms.findIndex((r) => `${r}_2` === name);
    if (j >= 0) return { league, step: j, need: j + 1, battle: false };
  }
  return null;
}
