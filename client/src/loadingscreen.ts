// Full-screen loading screen shown AFTER the wallet/name gate while the game
// preloads (maps, dex, battle data, sprites, the spawn map + saved state).
// Logo + PokePlay wordmark + a progress bar that fills as `create()` reports
// milestones, then fades out to reveal the fully-loaded game.

export interface LoadingHandle {
  /** Set bar progress 0..1 (monotonic — never goes backwards). */
  setProgress(p: number): void;
  /** Update the status label under the bar. */
  setLabel(text: string): void;
  /** Snap to 100%, fade out, and remove. Idempotent. */
  finish(): void;
}

const CSS = `
#pp-loading {
  position: fixed; inset: 0; z-index: 9998;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  background: radial-gradient(120% 90% at 50% 0%, #16304d, #060c16 80%);
  font-family: "Baloo 2", system-ui, sans-serif; color: #fff;
  transition: opacity .5s ease;
}
#pp-loading.hide { opacity: 0; pointer-events: none; }
#pp-loading .logo {
  /* NOT pixelated — the logo is smooth art, and nearest-neighbour downscaling
     from 180px would fray its curves. */
  width: 104px; height: 104px;
  filter: drop-shadow(0 4px 8px rgba(0,0,0,.55));
  animation: pp-bob 1.8s ease-in-out infinite;
}
@keyframes pp-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-8px) } }
/* Wordmark set in type (matches the website): rounded Baloo, black outline, Poke
   white / Play red to echo the two halves of the ball. paint-order puts the
   stroke BEHIND the fill so the outline hugs the letters, not eats into them.
   The red is sampled from the logo art itself. */
#pp-loading .wordmark {
  margin: 14px 0 30px; font-weight: 800; font-size: 2.6rem; line-height: 1;
  letter-spacing: .2px;
  -webkit-text-stroke: 4px #000;
  paint-order: stroke fill;
  filter: drop-shadow(0 3px 3px rgba(0,0,0,.5));
}
#pp-loading .wordmark .poke { color: #fff; }
#pp-loading .wordmark .play { color: #fe1d23; }
#pp-loading .bar {
  width: min(340px, 72vw); height: 18px; border-radius: 11px;
  background: rgba(255,255,255,.10);
  border: 2px solid rgba(255,203,5,.45);
  overflow: hidden; box-shadow: inset 0 1px 3px rgba(0,0,0,.4);
}
#pp-loading .bar > i {
  display: block; height: 100%; width: 0%; border-radius: 9px;
  background: linear-gradient(90deg, #ffd23f, #ff8a00);
  box-shadow: 0 0 10px rgba(255,170,0,.5);
  transition: width .35s ease;
}
#pp-loading .pct { margin-top: 12px; font-size: 14px; opacity: .82; letter-spacing: .4px; }
`;

export function showLoading(): LoadingHandle {
  if (!document.getElementById("pp-loading-style")) {
    const s = document.createElement("style");
    s.id = "pp-loading-style";
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  const el = document.createElement("div");
  el.id = "pp-loading";
  el.innerHTML = `
    <img class="logo" src="/favicon.png" alt=""/>
    <div class="wordmark"><span class="poke">Poke</span><span class="play">Play</span></div>
    <div class="bar"><i></i></div>
    <div class="pct">Loading… 0%</div>`;
  document.body.appendChild(el);

  const fill = el.querySelector(".bar > i") as HTMLElement;
  const pct = el.querySelector(".pct") as HTMLElement;
  let cur = 0;
  let label = "Loading";
  let done = false;

  const apply = () => {
    const n = Math.round(cur * 100);
    fill.style.width = n + "%";
    pct.textContent = `${label}… ${n}%`;
  };
  apply();

  return {
    setProgress(p: number) {
      if (done) return;
      cur = Math.max(cur, Math.min(1, p)); // monotonic
      apply();
    },
    setLabel(t: string) {
      if (done) return;
      label = t;
      apply();
    },
    finish() {
      if (done) return;
      done = true;
      cur = 1;
      apply();
      el.classList.add("hide");
      setTimeout(() => el.remove(), 560);
    },
  };
}
