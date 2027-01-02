// Welcome popup shown once when someone opens the game in spectator mode
// (?spectate=1). Explains where they are, what spectating actually allows, and
// that a wallet is required to play. Reuses the existing .pn-picker overlay.

let shown = false;

// Styles live here rather than in ui.css: this module is self-contained, and
// ui.css is a hot file for other work.
const CSS = `
.pn-spec-body { color: #2b2b2b; font-size: .9rem; line-height: 1.5; }
.pn-spec-body p { margin: 0 0 8px; }
.pn-spec-body ul { margin: 0 0 8px; padding-left: 18px; }
.pn-spec-body li { margin-bottom: 3px; }
.pn-spec-note { border-top: 1px solid #ddd4bd; padding-top: 8px; color: #555; }
.pn-picker-box.pn-spec { width: min(420px, 92vw); }
.pn-picker-box.pn-spec .pn-picker-title { text-align: center; width: 100%; margin-bottom: 10px; }
`;
function injectCss() {
  if (document.getElementById("pn-spec-css")) return;
  const s = document.createElement("style");
  s.id = "pn-spec-css";
  s.textContent = CSS;
  document.head.appendChild(s);
}

/** Show the spectator welcome once per page load. Safe to call on every map load. */
export function showSpectatorIntro() {
  if (shown) return;
  shown = true;
  injectCss();

  const ov = document.createElement("div");
  ov.className = "pn-picker";
  ov.innerHTML =
    `<div class="pn-picker-box pn-spec">
      <div class="pn-picker-title">Welcome to Pallet Town</div>
      <div class="pn-spec-body">
        <p>You're watching <b>PokePlay</b> as a spectator. This is where every trainer's
        journey begins — Professor Oak's lab is here, and new players pick their first
        partner at the pedestal inside.</p>
        <p><b>While spectating you can:</b></p>
        <ul>
          <li>Look around with <b>WASD</b> or the <b>arrow keys</b></li>
          <li>See other trainers as they explore in real time</li>
          <li>Open the region map with <b>M</b></li>
        </ul>
        <p class="pn-spec-note">Spectators can't move a character, chat, catch Pokémon
        or battle. <b>Connect your Solana wallet to start playing.</b></p>
      </div>
      <div class="pn-confirm-row"><button class="pn-cbtn yes" data-ok>Got it</button></div>
    </div>`;
  document.body.appendChild(ov);

  const close = () => ov.remove();
  ov.querySelector("[data-ok]")!.addEventListener("click", close);
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
}
