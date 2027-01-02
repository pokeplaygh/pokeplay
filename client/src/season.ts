// Which of the four seasonal events is running right now.
//
// The original ran its event content on the CALENDAR — an Easter world in spring, a Summer
// archipelago in high summer, the Corn Maze and the Haunted Forest at Halloween, Santa's workshop
// at Christmas — and every one of those worlds is still in the map data, orphaned. Not a single
// exit in the game leads to any of them: they are islands, and the boat that reached them was the
// `npcEventSailor` whose customFunction was never implemented (see eventmaps.ts).
//
// ★★ WE DO NOT USE A CALENDAR. Seasons NEVER open on their own (user's call, 2026-07-12): an event
// runs only because an ADMIN turned it on with `/season`, and it runs until an admin turns it off.
// There is no "quiet months" logic and no auto-turnover to be surprised by — if no admin has opened
// an event, there is no event, and every seasonal isle, drop and shop item is shut for everyone.
//
// ⚠ TWIN of server/src/season.ts. The SERVER IS THE AUTHORITY and the only source of truth: it holds
// the running event and publishes it on join and whenever an admin changes it. With nothing to
// compute, this file no longer derives anything — it just remembers what the server last said.

export type Season = "easter" | "summer" | "halloween" | "christmas" | "anniversary";

export const SEASONS: Season[] = ["easter", "summer", "halloween", "christmas", "anniversary"];

export const SEASON_LABEL: Record<Season, string> = {
  easter: "Easter", summer: "Summer", halloween: "Halloween", christmas: "Christmas", anniversary: "Anniversary",
};

/** How the ferry says a seasonal isle is shut. */
export const SEASON_ONLY: Record<Season, string> = {
  easter: "Only at Easter", summer: "Only in Summer",
  halloween: "Only at Halloween", christmas: "Only at Christmas", anniversary: "Only at the Anniversary",
};

// --- the live season -----------------------------------------------------------
// ★ THE SERVER IS THE AUTHORITY. There is nothing to compute here: a season exists only because an
// admin opened it, and only the server knows that. It tells us on join and again the moment an admin
// changes it, so this is a cache of the server's last word — never a second opinion.
//
// `until` is when an admin's timed event lapses (they may also open one with no expiry, in which
// case the server sends a date far enough out that it never arrives). Past `until` we fall back to
// "no event" rather than guessing, and the server will have told us the truth by then anyway.
let fromServer: { season: Season | null; until: number } | null = null;

/** Apply the server's answer. */
export function setSeason(m: { season?: Season | null; until?: number; forced?: boolean }) {
  const before = activeSeason();
  fromServer = m.until && m.until > Date.now()
    ? { season: m.season ?? null, until: m.until }
    : null;
  if (activeSeason() !== before) for (const fn of seasonListeners) { try { fn(); } catch { /* one bad listener must not stop the rest */ } }
}
const seasonListeners = new Set<() => void>();
/** Called whenever the running event changes (so seasonal NPCs can appear or leave). */
export function onSeasonChange(fn: () => void) { seasonListeners.add(fn); }

/** The event that is actually running — null unless an admin has opened one. */
export function activeSeason(t: number = Date.now()): Season | null {
  if (fromServer && fromServer.until > t) return fromServer.season;
  return null; // no calendar: no admin, no event
}

/** True while `season` is the one running. */
export const seasonOpen = (season: Season, t: number = Date.now()) => activeSeason(t) === season;

/** When the running event lapses, if it was opened with a time limit — else undefined. */
export const seasonUntil = () =>
  fromServer?.season && fromServer.until > Date.now() ? fromServer.until : undefined;
