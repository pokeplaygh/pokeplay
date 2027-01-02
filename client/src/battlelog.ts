// The battle log (the dark panel on the left of a battle that lists every move) can be switched off
// in Settings -> Battles -> "Battle log" (the owner, 2026-12-31; settings.ts keeps it in this
// browser). Off, the panel is gone and the arena keeps its size; nothing is shown in its place.
import { battleLogShown } from "./settings";

/** Apply the setting to a battle's frame. Called when a battle's window is built. */
export function applyBattleLogSetting(root: HTMLElement | null) {
  root?.querySelector<HTMLElement>(".bt-frame")?.classList.toggle("nolog", !battleLogShown());
}

/** With the log hidden its prompt line is hidden too, and "Press RUN again to forfeit the match" is
 *  the one prompt with a cost (audit 2026-12-31): the RUN button itself asks instead. */
export function askForfeitOnButton(root: HTMLElement | null) {
  if (!root?.querySelector(".bt-frame.nolog")) return;
  root.querySelectorAll<HTMLElement>('[data-cmd="run"]').forEach((b) => { b.textContent = "FORFEIT?"; });
}
