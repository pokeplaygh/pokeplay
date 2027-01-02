// MAINTENANCE MODE, the player's side (the owner, 2026-12-27; server maintenance.ts).
//
// While the game is under maintenance only admins and Global Moderators may be in it. Everyone else
// sees this screen instead: on opening the game (boot.ts asks before the sign-in), on being refused
// at the door, and when maintenance starts while they are playing. The screen asks the server every
// few seconds and opens the game by itself when maintenance is over.
//
// Staff never see it and there is no staff sign-in on it (the owner, 2026-12-27): boot.ts knows a
// staff wallet when the browser already trusts it, and lets it straight through to the usual sign-in.
import { TEST_BUILD, DEV_SERVER } from "./testbuild";

const API = location.hostname === "localhost" ? "http://localhost:2568/profile" : "/profile";
const CHECK_EVERY_MS = 20_000;
/** Closed until the launch: people are waiting on this screen for the moment it opens. */
const CHECK_EVERY_CLOSED_MS = 8_000;

/** `closed`: the game is closed until it opens ("Opening soon"), not down for maintenance. */
export interface MaintenanceStatus { on: boolean; message: string; closed?: boolean; allowed?: boolean; /** the server gave no readable answer (restarting, offline) */ unreachable?: boolean }

/** Is the game under maintenance? With a session token or a wallet address: and may that account
 *  come in anyway? (The address is only a hint for skipping the screen: the game's door asks for a
 *  signed-in session.) A server that cannot be reached is not "under maintenance". */
export async function maintenanceStatus(who?: { token?: string | null; wallet?: string | null }): Promise<MaintenanceStatus> {
  try {
    const r = await fetch(`${API}/maintenance`, who && (who.token || who.wallet)
      ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: who.token ?? undefined, wallet: who.wallet ?? undefined }), cache: "no-store" }
      : { cache: "no-store" });
    const j = await r.json();
    if (!r.ok || typeof j?.on !== "boolean") return { on: false, message: "", unreachable: true };
    return { on: j?.on === true, message: typeof j?.message === "string" ? j.message : "", closed: j?.closed === true, allowed: j?.allowed === true };
  } catch { return { on: false, message: "", unreachable: true }; }
}

// The two faces of the screen: down for maintenance, or closed until it opens (the owner, 2026-12-31).
const FACE = {
  maint: { label: "PokePlay is under maintenance", tag: "Maintenance", head: "We'll be back soon", line: "The game is down for maintenance. Your progress is safe.",
    backTag: "Back online", backHead: "The game is back", badge: "MAINTENANCE MODE: players are locked out" },
  closed: { label: "PokePlay is opening soon", tag: "Coming soon", head: "Opening soon", line: "" /* no line under the heading (the owner, 2026-12-31) */,
    backTag: "Now open", backHead: "The game is open", badge: "GAME CLOSED: players are locked out" },
};
const STYLE = `
#pp-maint,#pp-maint *{box-sizing:border-box;}
#pp-maint{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;
  padding:calc(16px + env(safe-area-inset-top,0px)) 16px calc(16px + env(safe-area-inset-bottom,0px));overflow:auto;
  font-family:"Baloo 2",system-ui,sans-serif;color:#2b2a28;
  background-color:#060c16;
  background-image:radial-gradient(100% 80% at 50% 45%,rgba(6,12,22,.55),rgba(6,12,22,.88) 75%),url("/img/gate-bg.jpg");
  background-size:cover,cover;background-repeat:no-repeat,no-repeat;background-position:center,center 40%;
  animation:pp-maint-in .35s ease both;}
@keyframes pp-maint-in{from{opacity:0}to{opacity:1}}
#pp-maint .card{width:min(420px,100%);margin:auto;text-align:center;background:#cfccc6;border:4px solid #9a3b30;border-radius:10px;
  padding:34px 30px 32px;box-shadow:inset 0 6px 0 #b34a3d,0 18px 50px rgba(0,0,0,.6);}
#pp-maint img.logo{width:84px;height:84px;filter:drop-shadow(0 3px 5px rgba(0,0,0,.5));animation:pp-maint-bob 2.4s ease-in-out infinite;}
@keyframes pp-maint-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
#pp-maint .wordmark{display:block;margin:8px auto 16px;font-weight:800;font-size:2.1rem;line-height:1;letter-spacing:.2px;
  -webkit-text-stroke:4px #000;paint-order:stroke fill;filter:drop-shadow(0 3px 3px rgba(0,0,0,.5));}
#pp-maint .wordmark .poke{color:#fff;}
#pp-maint .wordmark .play{color:#fe1d23;}
#pp-maint .tag{display:inline-block;padding:5px 14px 4px;border-radius:999px;background:linear-gradient(#cf5442,#a5352a);color:#fff;
  font-weight:800;font-size:.78rem;letter-spacing:.14em;text-transform:uppercase;text-shadow:0 1px 1px #5a140b;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 2px 0 #7e2b22;}
#pp-maint.closed .tag{background:linear-gradient(#f2c14e,#d79a1f);color:#3a2a05;text-shadow:0 1px 0 rgba(255,255,255,.35);box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 2px 0 #9a6a10;}
#pp-maint.wait .card{visibility:hidden;}
#pp-maint.back .tag{color:#fff;background:linear-gradient(#4fae5c,#2f8a3d);text-shadow:0 1px 1px #1c5a26;box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 2px 0 #1f6a2b;}
#pp-maint h2{margin:16px 0 6px;font-size:1.7rem;line-height:1.15;font-weight:800;color:#2b2a28;}
#pp-maint p{margin:0 auto;max-width:30ch;font-size:1.02rem;line-height:1.4;font-weight:600;color:#3a3936;overflow-wrap:anywhere;}
#pp-maint .close{margin-top:20px;cursor:pointer;font:inherit;font-weight:800;font-size:.95rem;color:#fff;padding:9px 20px;border-radius:8px;
  border:1px solid #7e2b22;background:linear-gradient(#cf5442,#a5352a);text-shadow:0 1px 1px #5a140b;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 3px 0 #7e2b22;}
@media (max-height:480px){
  /* a phone on its side */
  #pp-maint .card{padding:16px 26px 18px;}
  #pp-maint img.logo{width:52px;height:52px;animation:none;}
  #pp-maint .wordmark{font-size:1.6rem;margin:4px auto 10px;}
  #pp-maint h2{font-size:1.35rem;margin:10px 0 4px;}
  #pp-maint .close{margin-top:10px;}
}
@media (prefers-reduced-motion:reduce){#pp-maint,#pp-maint img.logo{animation:none;}}
#pp-maint-badge{position:fixed;left:50%;transform:translateX(-50%);z-index:99990;background:#a5352a;color:#fff;
  font:800 12px/1 "Baloo 2",system-ui,sans-serif;letter-spacing:.08em;padding:5px 12px 4px;border-radius:0 0 8px 8px;
  box-shadow:0 2px 6px rgba(0,0,0,.4);pointer-events:none;white-space:nowrap;}
`;
function ensureStyle() {
  if (document.getElementById("pp-maint-style")) return;
  const s = document.createElement("style");
  s.id = "pp-maint-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

export interface MaintenanceScreen { close(): void }
/** The maintenance screen, over everything: the logo, a tag, a heading and one line (the owner's own
 *  line from the Dev Panel if there is one). It watches the server and reloads the page when the game
 *  is back. `preview`: the Dev Panel's look at it: a Close button, and it does not watch the server. */
export function showMaintenance(opts: { message?: string; preview?: boolean; closed?: boolean } = {}): MaintenanceScreen {
  document.getElementById("pp-maint")?.remove();
  ensureStyle();
  const el = document.createElement("div");
  el.id = "pp-maint";
  el.setAttribute("role", "dialog");
  el.innerHTML = `<div class="card">
    <img class="logo" src="/favicon.png" alt=""/>
    <div class="wordmark"><span class="poke">Poke</span><span class="play">Play</span></div>
    <span class="tag"></span>
    <h2></h2>
    <p></p>
    ${opts.preview ? `<button type="button" class="close">Close preview</button>` : ""}
  </div>`;
  const line = el.querySelector("p") as HTMLElement;
  // Which face: told by the caller, or (refused at the door, nothing known) asked of the server first.
  let face = FACE.maint, lastLine = opts.message;
  const setLine = (text?: string) => { lastLine = text; line.textContent = (text ?? "").trim() || face.line; line.style.display = line.textContent ? "" : "none"; };
  const setFace = (closed: boolean) => {
    face = closed ? FACE.closed : FACE.maint;
    el.classList.toggle("closed", closed);
    el.classList.remove("wait");
    el.setAttribute("aria-label", face.label);
    (el.querySelector(".tag") as HTMLElement).textContent = face.tag;
    (el.querySelector("h2") as HTMLElement).textContent = face.head;
    setLine(lastLine);
  };
  if (opts.closed === undefined && !opts.preview) {
    el.classList.add("wait");
    void maintenanceStatus().then((s) => { if (el.isConnected && el.classList.contains("wait")) { lastLine = lastLine || s.message; setFace(!!s.closed); } });
    setTimeout(() => { if (el.classList.contains("wait")) setFace(false); }, 4000);
  } else setFace(!!opts.closed);
  // Nothing under the screen may be pressed, typed into or walked.
  for (const t of ["pointerdown", "pointerup", "click", "touchstart", "keydown", "keyup", "wheel"]) el.addEventListener(t, (e) => e.stopPropagation());
  document.body.appendChild(el);

  let timer: ReturnType<typeof setTimeout> | null = null;
  const close = () => { if (timer) clearTimeout(timer); timer = null; el.remove(); };
  el.querySelector(".close")?.addEventListener("click", close);
  if (!opts.preview) {
    const check = async () => {
      if (!el.isConnected) return close();
      const s = await maintenanceStatus();
      if (!el.isConnected) return;
      // No answer (the server is restarting, the connection dropped) is not "it is over": the screen
      // stays and asks again (audit 2026-12-31: every waiting player was told the game was open and
      // reloaded into a server that was still down).
      if (s.unreachable) return;
      if (s.on) { if (!!s.closed !== (face === FACE.closed)) setFace(!!s.closed); return setLine(s.message); }
      // Over: say so, then open the game afresh (a new sign-in, the latest version of the game).
      if (timer) clearTimeout(timer);
      timer = null;
      el.classList.add("back");
      el.classList.remove("wait");
      (el.querySelector(".tag") as HTMLElement).textContent = face.backTag;
      (el.querySelector("h2") as HTMLElement).textContent = face.backHead;
      line.textContent = "Taking you in...";
      line.style.display = "";
      setTimeout(() => location.reload(), 1500);
    };
    const tick = () => { timer = setTimeout(() => { void check().then(() => { if (timer) tick(); }); }, face === FACE.closed ? CHECK_EVERY_CLOSED_MS : CHECK_EVERY_MS); };
    tick();
  }
  return { close };
}

/** Staff in the game while maintenance is on: a small red tag at the top, so it is not forgotten. */
export function setMaintenanceBadge(on: boolean, closed = false) {
  const old = document.getElementById("pp-maint-badge");
  // While the game is CLOSED there is no tag (the owner, 2027-01-01: he films in the closed game and
  // does not want it on screen). The Dev Panel still says it is closed. Maintenance keeps its tag.
  if (!on || closed) return void old?.remove();
  if (old) return void (old.textContent = (closed ? FACE.closed : FACE.maint).badge);
  ensureStyle();
  const b = document.createElement("div");
  b.id = "pp-maint-badge";
  b.textContent = (closed ? FACE.closed : FACE.maint).badge;
  // (dev and staging builds have their own tag at the very top: boot.ts)
  b.style.top = (TEST_BUILD && !import.meta.env.DEV) || DEV_SERVER ? "18px" : "0";
  document.body.appendChild(b);
}
