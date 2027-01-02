// The seasonal events — the server's authoritative copy.
//
// ★★ THERE IS NO CALENDAR. Seasons NEVER open on their own (user's call, 2026-07-12): an event runs
// only because an ADMIN turned it on with `/season`, and it runs until an admin turns it off (or
// until the optional [hours] they gave it run out). If no admin has opened one, there is no event.
//
// The server owns the event because it owns TIME, and because the answer must be the same for every
// player: it holds the running event in presence and publishes it on join and on every change.
//
// ⚠ TWIN of client/src/season.ts — but there is nothing left to keep in sync except the four names:
// with the calendar gone, the client no longer derives anything, it only caches what we tell it.

export type Season = "easter" | "summer" | "halloween" | "christmas" | "anniversary";

export const SEASONS: Season[] = ["easter", "summer", "halloween", "christmas", "anniversary"];
export const SEASON_LABEL: Record<Season, string> = {
  easter: "Easter", summer: "Summer", halloween: "Halloween", christmas: "Christmas", anniversary: "Anniversary",
};

export const isSeason = (s: unknown): s is Season => SEASONS.includes(s as Season);

/** The seasons whose isles are wired (client eventmaps.ts EVENT_ISLES). All four are, now — so the
 *  notice can promise a boat for every one of them. Kept as a list rather than assumed, because a
 *  season with no destination would otherwise announce a passage that does not exist. */
export const SEASONS_WITH_ISLES: Season[] = ["easter", "summer", "halloween", "christmas"];
export const hasIsles = (s: Season) => SEASONS_WITH_ISLES.includes(s);
