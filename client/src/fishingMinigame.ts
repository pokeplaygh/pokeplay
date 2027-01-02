// Fishing minigame — the original "Press Spacebar to Hook" bar. A Hook cursor
// sweeps the Bluebar track; the player stops it (Space/F) over the success zone to
// hook a Pokémon. The success-zone WIDTH equals the rod's hook chance (Master Rod
// 100% = whole bar; abilities widen it), and a green "perfect" zone inside grants
// bonus XP. Stopping outside the zone = the Pokémon escapes. Pure DOM overlay +
// rAF, so it's independent of the Phaser scene (WorldScene just awaits the result).
import "./fishingMinigame.css";
import { fishBarPos, fishBarResult, fishBarZones, FISH_BAR_MAX_MS } from "@pn/shared";

export type HookResult = "miss" | "hook" | "perfect";

let active = false;
let abortFn: (() => void) | null = null;
let hookFn: (() => void) | null = null;
/** Press the hook now, as Space does (the touch A button). */
export function pressFishingHook() { hookFn?.(); }
/** True while the bar is on-screen (WorldScene ignores its own fish key meanwhile). */
export function fishingMinigameActive(): boolean { return active; }
/** Tear the bar down with NO result (e.g. the player walked away). Safe if inactive. */
export function cancelFishingMinigame(): void { abortFn?.(); }

export interface FishingMinigameOpts {
  hookFraction: number; // 0–1: success-zone width (rod hook chance, ability-boosted)
  /** Where the zones sit: the SERVER's roll (it judges the press with the same numbers). Left out
   *  when it didn't answer: the bar still works, but the server will not count a perfect hook. */
  u?: number;
  /** `ms`: how long after the bar opened the press came. The server is told this, not the result. */
  onResult: (r: HookResult, ms: number) => void;
}

/** Show the bar and resolve once the player presses (or it times out → miss). */
export function runFishingMinigame(opts: FishingMinigameOpts): void {
  if (active) return;
  active = true;

  // The zones and the cursor's sweep are the shared rules' (shared/src/fishing.ts), so this bar and
  // the server's judgement of the press can't disagree.
  const u = typeof opts.u === "number" ? opts.u : Math.random();
  const { start: successStart, frac, perfectStart, perfectFrac } = fishBarZones(u, opts.hookFraction);

  const overlay = document.createElement("div");
  overlay.className = "pn-fm";
  overlay.innerHTML = `
    <div class="pn-fm-bar">
      <div class="pn-fm-zone" style="left:${successStart * 100}%;width:${frac * 100}%"></div>
      <div class="pn-fm-perfect" style="left:${perfectStart * 100}%;width:${perfectFrac * 100}%"></div>
      <div class="pn-fm-cursor"></div>
    </div>
    <div class="pn-fm-hint">${document.body.classList.contains("pp-touch") ? "<b>Tap</b> to Hook" : "Press <b>Space</b> to Hook"}</div>`;
  document.body.appendChild(overlay);
  const cursor = overlay.querySelector<HTMLElement>(".pn-fm-cursor")!;

  // The cursor is where the CLOCK says (not a sum of frames): a slow or hidden tab can't put it
  // somewhere other than where the server works it out to be.
  let raf = 0;
  const t0 = performance.now();
  const frame = () => {
    cursor.style.left = `${fishBarPos(performance.now() - t0) * 100}%`;
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  const teardown = () => {
    active = false;
    abortFn = null;
    hookFn = null;
    cancelAnimationFrame(raf);
    window.removeEventListener("keydown", onKey, true);
    clearTimeout(timeout);
    overlay.remove();
  };
  abortFn = () => { if (active) teardown(); }; // walk-away cancel (no result fired)
  hookFn = () => evaluate();
  const finish = (r: HookResult, ms: number) => {
    if (!active) return;
    teardown();
    opts.onResult(r, ms);
  };
  const evaluate = () => {
    const ms = performance.now() - t0;
    finish(fishBarResult(u, opts.hookFraction, ms), ms);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Space" || e.key === " " || e.key === "f" || e.key === "F") {
      e.preventDefault(); e.stopPropagation(); evaluate();
    }
  };
  window.addEventListener("keydown", onKey, true);
  // Touch: a tap on the bar hooks, like Space. (The on-screen A button does too, see touch.ts.)
  overlay.addEventListener("pointerdown", (e) => { e.preventDefault(); evaluate(); });
  // Auto-miss if the player never reacts (the fish gets bored and leaves).
  const timeout = setTimeout(() => finish("miss", FISH_BAR_MAX_MS), FISH_BAR_MAX_MS);
}
