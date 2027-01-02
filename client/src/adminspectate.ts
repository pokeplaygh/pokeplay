// Spectate any map, from the Dev Panel (the owner, 2026-12-27).
//
// The game already has a spectator mode (?spectate=1): a watcher with no trainer, whom nobody sees
// and who is not counted as online, moving the camera with the arrow keys. The Dev Panel opens it in
// a NEW TAB on the map the admin names, so their own trainer stays signed in where it is; closing
// the tab ends it. The tab carries staff=1, which only skips the welcome meant for visitors.
// (While the game is under maintenance no spectator is let in: an admin is in the game itself then.)

/** The address of a spectator window on that map, looking at that tile if one is given. */
export function spectatorUrl(map: number, x?: number, y?: number): string {
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set("spectate", "1");
  u.searchParams.set("map", String(map | 0));
  if (Number.isFinite(x) && Number.isFinite(y)) { u.searchParams.set("x", String((x as number) | 0)); u.searchParams.set("y", String((y as number) | 0)); }
  u.searchParams.set("staff", "1");
  return u.toString();
}
/** Open it. False if the browser blocked the new tab. */
export function openSpectator(map: number, x?: number, y?: number): boolean {
  return !!window.open(spectatorUrl(map, x, y), "_blank");
}
/** Is this window a spectator an admin opened from the Dev Panel? */
export const staffSpectator = (): boolean => new URLSearchParams(location.search).get("staff") === "1";
