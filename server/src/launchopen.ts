// Opening a CLOSED game when the $PLAY token goes live (the owner, 2026-12-31). It lives outside the
// room on purpose (audit 2026-12-31): a closed game keeps players at the closed screen, so after a
// restart there may be no room at all, and the launch watcher must still be able to open the game.
import { maintenance, setMaintenance } from "./maintenance.js";
import { devLog } from "./devpanel.js";

/** The token was just set: if the game is CLOSED (not merely under maintenance), open it and tell
 *  everyone who is listening. True if it opened something. */
export function openClosedGame(presence: { publish: (topic: string, data: unknown) => unknown } | undefined, by: string): boolean {
  const m = maintenance();
  if (!m.on || !m.closed) return false;
  setMaintenance(false, "", by);
  devLog(by, "OPENED the game: $PLAY is live");
  try { void presence?.publish("maintenance", { on: false, message: "", closed: true }); } catch { /* nobody to tell */ }
  return true;
}
