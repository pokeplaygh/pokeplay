// Fishing minigame — the original "Press Spacebar to Hook" bar. A Hook cursor
// sweeps the Bluebar track; the player stops it (Space/F) over the success zone to
// hook a Pokémon. The success-zone WIDTH equals the rod's hook chance (Master Rod
// 100% = whole bar; abilities widen it), and a green "perfect" zone inside grants
// bonus XP. Stopping outside the zone = the Pokémon escapes. Pure DOM overlay +
// rAF, so it's independent of the Phaser scene (WorldScene just awaits the result).
import "./fishingMinigame.css";

export type HookResult = "miss" | "hook" | "perfect";

let active = false;
let abortFn: (() => void) | null = null;
/** True while the bar is on-screen (WorldScene ignores its own fish key meanwhile). */
export function fishingMinigameActive(): boolean { return active; }
/** Tear the bar down with NO result (e.g. the player walked away). Safe if inactive. */
export function cancelFishingMinigame(): void { abortFn?.(); }

export interface FishingMinigameOpts {
  hookFraction: number; // 0–1: success-zone width (rod hook chance, ability-boosted)
  onResult: (r: HookResult) => void;
}

/** Show the bar and resolve once the player presses (or it times out → miss). */
export function runFishingMinigame(opts: FishingMinigameOpts): void {
  if (active) return;
  active = true;

  const frac = Math.max(0.05, Math.min(1, opts.hookFraction));
  // Success zone: width = hook fraction, placed at a random spot it fully fits in.
  const successStart = Math.random() * (1 - frac);
  // Perfect zone: a slim slice centered inside the success zone.
  const perfectFrac = Math.min(frac, 0.14);
  const perfectStart = successStart + (frac - perfectFrac) / 2;

  const overlay = document.createElement("div");
  overlay.className = "pn-fm";
  overlay.innerHTML = `
    <div class="pn-fm-bar">
      <div class="pn-fm-zone" style="left:${successStart * 100}%;width:${frac * 100}%"></div>
      <div class="pn-fm-perfect" style="left:${perfectStart * 100}%;width:${perfectFrac * 100}%"></div>
      <div class="pn-fm-cursor"></div>
    </div>
    <div class="pn-fm-hint">Press <b>Space</b> to Hook</div>`;
  document.body.appendChild(overlay);
  const cursor = overlay.querySelector<HTMLElement>(".pn-fm-cursor")!;

  // Ping-pong sweep across the track; ~periodMs for a one-way pass.
  let pos = 0, dir = 1, raf = 0, last = performance.now();
  const periodMs = 1150;
  const frame = (now: number) => {
    const dt = Math.min(64, now - last); last = now;
    pos += dir * (dt / periodMs);
    if (pos >= 1) { pos = 1; dir = -1; } else if (pos <= 0) { pos = 0; dir = 1; }
    cursor.style.left = `${pos * 100}%`;
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  const teardown = () => {
    active = false;
    abortFn = null;
    cancelAnimationFrame(raf);
    window.removeEventListener("keydown", onKey, true);
    clearTimeout(timeout);
    overlay.remove();
  };
  abortFn = () => { if (active) teardown(); }; // walk-away cancel (no result fired)
  const finish = (r: HookResult) => {
    if (!active) return;
    teardown();
    opts.onResult(r);
  };
  const evaluate = () => {
    if (pos >= perfectStart && pos <= perfectStart + perfectFrac) finish("perfect");
    else if (pos >= successStart && pos <= successStart + frac) finish("hook");
    else finish("miss");
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Space" || e.key === " " || e.key === "f" || e.key === "F") {
      e.preventDefault(); e.stopPropagation(); evaluate();
    }
  };
  window.addEventListener("keydown", onKey, true);
  // Auto-miss if the player never reacts (the fish gets bored and leaves).
  const timeout = setTimeout(() => finish("miss"), 8000);
}
