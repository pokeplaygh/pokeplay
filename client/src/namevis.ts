// Names above trainers and NPCs, hidden or shown: for an admin's OWN view only (the owner,
// 2026-12-27; for clean screenshots and recordings). Switched in the Dev Panel (Tools) and
// remembered in this browser. Nothing is sent to the server and nobody else sees a difference.
//
// It only ever applies to an admin's game, or to a spectator window an admin opened from the Dev
// Panel (the switch can only be set there), so another account on the same browser keeps its names.
const KEY = "pp_hide_names";
let wanted = false;
try { wanted = localStorage.getItem(KEY) === "1"; } catch { /* private mode: off */ }
const listeners = new Set<() => void>();

const mayHide = () => (window as any).PP_RANK === "admin" || !!(window as any).PP_SPECTATE;
/** Are the names hidden in this window right now? */
export const namesHidden = (): boolean => wanted && mayHide();
/** The switch as it is set (the Dev Panel shows this). */
export const namesHiddenWanted = (): boolean => wanted;
export function setNamesHidden(hide: boolean) {
  wanted = hide;
  try { if (hide) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* this visit only */ }
  refreshNames();
}
/** Apply the switch again (it was flipped, or the server has just said who we are). */
export function refreshNames() { for (const fn of listeners) fn(); }
/** Whoever draws names registers here and shows or hides what it has drawn. */
export function onNamesChange(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
