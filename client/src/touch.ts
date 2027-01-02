// Playing without a keyboard (device pass, 2026-12-25).
//
// On a touch device the game gets an on-screen stick (walk), an A button (talk / interact / mine /
// advance a dialogue / hook a fish), a Fish button, a Chat button and, on small screens, a Menu
// button that holds the dock. Nothing here is shown on a desktop with a mouse: everything hangs off
// the body classes set in setupDevice().
//
//   body.pp-touch    a touch device (coarse pointer, or the first real touch, or ?touch=1)
//   body.pp-compact  a screen too small for the desktop dock (narrow, or very short)
//   body.pp-ingame   the world is on screen (past sign-in and trainer creation)
//
// A phone is played on its side (the owner, 2026-12-26): once in the game, a phone held upright
// shows a "turn your phone sideways" screen instead of the world. See buildRotatePrompt().
//
// The controls press the SAME Phaser keys the keyboard does (Key.onDown / onUp), so the world scene
// needs no second input path and cannot behave differently for a touch player.
import type Phaser from "phaser";
import "./touch.css";
import { fishingMinigameActive, pressFishingHook } from "./fishingMinigame";

type Key = Phaser.Input.Keyboard.Key;
type Dir = "LEFT" | "RIGHT" | "UP" | "DOWN";

const COMPACT = "(max-width: 580px), (max-height: 480px)";
let touchOn = false;
const onTouchCbs: (() => void)[] = [];

export const isTouch = (): boolean => touchOn;

function enableTouch() {
  if (touchOn) return;
  touchOn = true;
  document.body.classList.add("pp-touch");
  // A phone browser zooms the page when a small text field is focused, and a double tap zooms too:
  // both wreck a full-screen game. (Desktop keeps the page's own viewport line.)
  document.querySelector('meta[name="viewport"]')?.setAttribute(
    "content", "width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover");
  touchDragShim();
  for (const cb of onTouchCbs.splice(0)) cb();
}

/** Called once at start-up, before the sign-in screen: marks the device so the styles can adapt. */
export function setupDevice() {
  const mq = window.matchMedia(COMPACT);
  const apply = () => document.body.classList.toggle("pp-compact", mq.matches);
  apply();
  mq.addEventListener?.("change", apply);
  const forced = new URLSearchParams(location.search).get("touch") === "1";
  if (forced || window.matchMedia("(pointer: coarse)").matches) enableTouch();
  // A first touch switches a device that did not say it was a touch device, EXCEPT one with a mouse
  // or trackpad (a touchscreen laptop): a single tap there used to swap the desktop game for the
  // phone layout until the page was reloaded (audit 2026-12-31). `?touch=1` still forces it.
  else if (!window.matchMedia("(any-hover: hover) and (any-pointer: fine)").matches) window.addEventListener("touchstart", enableTouch, { once: true, passive: true });
}

const fakeEvent = () => ({ timeStamp: performance.now(), altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, location: 0 }) as unknown as KeyboardEvent;
const press = (k: Key) => { if (!k.isDown) k.onDown(fakeEvent()); };
const release = (k: Key) => { if (k.isDown) k.onUp(fakeEvent()); };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, id: string, cls: string, html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.id = id; e.className = cls; e.innerHTML = html;
  return e;
}

/** A button that holds a key down for as long as a finger is on it. */
function holdButton(b: HTMLElement, down: () => void, up: () => void) {
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch { /* an old browser: the press still works */ }
    b.classList.add("down");
    down();
  });
  const end = () => { b.classList.remove("down"); up(); };
  b.addEventListener("pointerup", end);
  b.addEventListener("pointercancel", end);
  b.addEventListener("contextmenu", (e) => e.preventDefault());
}

export interface TouchKeys {
  move: Record<string, Key>; // the scene's W,A,S,D,UP,DOWN,LEFT,RIGHT set (we press the arrows)
  interact: Key;
  fish: Key;
  spectator: boolean;
}

let built = false;
/** Lets go of the stick and the buttons (set once the controls exist). */
let letGo: (() => void) | null = null;

/** Called by the world scene once its keys, dock and chat exist. */
export function initTouch(keys: TouchKeys) {
  // The menu and chat buttons also serve a small desktop window, so they are built for everyone and
  // shown by the styles; the stick and action buttons are built when the device turns out to be touch.
  buildMenuButton();
  document.body.classList.add("pp-ingame");
  buildRotatePrompt();
  if (touchOn) buildControls(keys); else onTouchCbs.push(() => buildControls(keys));
}

// --- a phone is played on its side ----------------------------------------------------------
// The screen itself is shown by the styles (touch.css #pp-rotate): a touch device, in the game,
// upright, and no wider than a phone. Tablets and desktops never see it.
const fullscreenOk = () => typeof document.documentElement.requestFullscreen === "function" && typeof (screen.orientation as any)?.lock === "function";

/** Full screen with the picture locked sideways (Android browsers; an iPhone has no such thing and
 *  the player turns the phone by hand). Must be called from a tap. */
async function goLandscape(): Promise<boolean> {
  if (!fullscreenOk()) return false;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await (screen.orientation as any).lock("landscape");
    return true;
  } catch {
    // Not allowed here: leave the page as it was, the words on the screen still say what to do.
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    return false;
  }
}

/** A phone browser has no wallet extensions, so a wallet found in the page means the page is open
 *  inside that wallet's app (Phantom, Solflare). The test wallet of dev builds does not count. */
function inWalletApp(): boolean {
  const w = window as any;
  return !!(w.phantom?.solana || w.solflare || w.solana);
}

function buildRotatePrompt() {
  if (document.getElementById("pp-rotate")) return;
  const r = el("div", "pp-rotate", "", `
    <div class="pp-rotate-card" role="dialog" aria-label="Turn your phone sideways">
      <div class="pp-rotate-art" aria-hidden="true"><div class="pp-rotate-phone"><i></i></div></div>
      <h2>Turn your phone sideways</h2>
      <p>PokePlay is played with the phone on its side.</p>
      ${fullscreenOk() ? `<button type="button" class="pp-rotate-go">Turn the screen for me</button>` : ""}
      <small>Nothing happens? Switch off rotation lock on your phone.</small>
      ${inWalletApp() ? `<button type="button" class="pp-rotate-skip">My wallet app cannot turn: play upright</button>` : ""}
    </div>`);
  document.body.appendChild(r);
  r.querySelector(".pp-rotate-go")?.addEventListener("click", () => void goLandscape());
  // Phones are sideways only (the owner, 2026-12-26): an ordinary browser gets no way round this
  // screen. The one exception is ours: inside a wallet app's own browser, which may be fixed
  // upright, the player would be locked out of the game, so there the upright layout is offered.
  r.querySelector(".pp-rotate-skip")?.addEventListener("click", () => document.body.classList.add("pp-upright-ok"));
  // Nothing under the screen may be pressed or keep walking.
  for (const t of ["pointerdown", "pointerup", "click", "touchstart"]) r.addEventListener(t, (e) => e.stopPropagation());
  const upright = window.matchMedia("(orientation: portrait)");
  upright.addEventListener?.("change", () => { if (upright.matches) letGo?.(); }); // nobody walks on under the screen

  // Already sideways on a phone: the first tap in the game takes the browser's bars away, once.
  let asked = false;
  document.addEventListener("pointerup", (e) => {
    if (asked || !touchOn || upright.matches || document.fullscreenElement) return;
    if (Math.min(screen.width, screen.height) > 600) return; // a tablet keeps its browser
    if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return; // typing: not now
    asked = true;
    void goLandscape();
  }, true);
}

function buildMenuButton() {
  if (document.getElementById("pp-menu-btn")) return;
  const dock = document.getElementById("pn-dock");
  if (dock) {
    const menu = el("button", "pp-menu-btn", "pp-topbtn", `<span></span><span></span><span></span>`);
    menu.type = "button"; menu.title = "Menu"; menu.setAttribute("aria-label", "Menu");
    menu.onclick = () => { menu.blur(); document.body.classList.toggle("pp-menu-open"); };
    document.body.appendChild(menu);
    // Picking something closes the menu; so does a tap anywhere else.
    dock.addEventListener("click", () => document.body.classList.remove("pp-menu-open"));
    document.addEventListener("pointerdown", (e) => {
      const t = e.target as HTMLElement;
      if (!t.closest("#pn-dock, #pp-menu-btn")) document.body.classList.remove("pp-menu-open");
    }, true);
  }
}

function buildControls(keys: TouchKeys) {
  if (built) return;
  built = true;
  const body = document.body;

  // --- chat: a sheet at the top of the screen (the phone keyboard covers the bottom half) ---
  const chat = document.getElementById("pn-chat");
  if (chat) {
    const chatBtn = el("button", "pp-chat-btn", "pp-topbtn",
      `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg><i></i>`);
    chatBtn.type = "button"; chatBtn.title = "Chat"; chatBtn.setAttribute("aria-label", "Chat");
    const setOpen = (open: boolean) => {
      body.classList.toggle("pp-chat-open", open);
      if (open) { chatBtn.classList.remove("new"); const l = chat.querySelector(".pn-chat-list"); if (l) l.scrollTop = l.scrollHeight; }
      else (chat.querySelector(".pn-chat-input") as HTMLInputElement | null)?.blur();
    };
    chatBtn.onclick = () => { chatBtn.blur(); setOpen(!body.classList.contains("pp-chat-open")); };
    body.appendChild(chatBtn);
    const field = chat.querySelector<HTMLInputElement>(".pn-chat-input");
    if (field && !field.disabled) field.placeholder = "Type a message or /command";
    // The chat's own minimise button closes the sheet here (there is no bar to shrink to).
    chat.querySelector(".pn-chat-min")?.addEventListener("click", (e) => { e.stopImmediatePropagation(); setOpen(false); }, true);
    // A dot on the button when something was said while the sheet was closed.
    const list = chat.querySelector(".pn-chat-list");
    if (list) {
      const armedAt = Date.now() + 4000; // not for the welcome lines
      new MutationObserver(() => { if (!body.classList.contains("pp-chat-open") && Date.now() > armedAt) chatBtn.classList.add("new"); })
        .observe(list, { childList: true });
    }
  }

  // --- the stick -------------------------------------------------------------------------
  const stick = el("div", "pp-stick", "pp-ctl", `<div class="pp-stick-knob"></div>`);
  const knob = stick.firstElementChild as HTMLElement;
  const dirs: Dir[] = ["LEFT", "RIGHT", "UP", "DOWN"];
  let held: Dir | null = null;
  let pointer = -1;
  const setDir = (d: Dir | null) => {
    if (d === held) return;
    // Press the new direction BEFORE letting go of the old one, so a turn never drops a step.
    if (d) press(keys.move[d]);
    for (const o of dirs) if (o !== d) release(keys.move[o]);
    held = d;
  };
  const track = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const max = r.width / 2 - 14, len = Math.hypot(dx, dy);
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    if (len < r.width * 0.13) setDir(null); // dead zone in the middle
    else if (Math.abs(dx) > Math.abs(dy)) setDir(dx < 0 ? "LEFT" : "RIGHT");
    else setDir(dy < 0 ? "UP" : "DOWN");
  };
  const drop = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    pointer = -1; knob.style.transform = ""; stick.classList.remove("down"); setDir(null);
  };
  stick.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    pointer = e.pointerId;
    try { stick.setPointerCapture(e.pointerId); } catch { /* fine */ }
    stick.classList.add("down");
    track(e);
  });
  stick.addEventListener("pointermove", (e) => { if (e.pointerId === pointer) track(e); });
  stick.addEventListener("pointerup", drop);
  stick.addEventListener("pointercancel", drop);
  stick.addEventListener("contextmenu", (e) => e.preventDefault());
  // A finger that leaves the page (a notification, the app switcher) must not leave the trainer walking.
  const dropStick = () => { pointer = -1; knob.style.transform = ""; stick.classList.remove("down"); setDir(null); };
  window.addEventListener("blur", dropStick);
  letGo = () => { dropStick(); release(keys.interact); release(keys.fish); };
  body.appendChild(stick);

  if (keys.spectator) return; // a spectator only looks around

  // --- A (interact) and Fish ---------------------------------------------------------------
  const a = el("button", "pp-btn-a", "pp-ctl pp-round", "A");
  a.type = "button"; a.setAttribute("aria-label", "Interact");
  holdButton(a, () => { if (fishingMinigameActive()) pressFishingHook(); else press(keys.interact); }, () => release(keys.interact));
  body.appendChild(a);

  const f = el("button", "pp-btn-fish", "pp-ctl pp-round", `<img src="/items/Old%20Rod.png" alt="" draggable="false"/>`);
  f.type = "button"; f.title = "Fish"; f.setAttribute("aria-label", "Fish");
  holdButton(f, () => { if (fishingMinigameActive()) pressFishingHook(); else press(keys.fish); }, () => release(keys.fish));
  body.appendChild(f);

  // A dialogue is advanced by tapping it, as well as by A.
  const dlg = document.getElementById("dialogue");
  dlg?.addEventListener("click", () => { press(keys.interact); setTimeout(() => release(keys.interact), 80); });
}

/** Dragging with a finger. The bag, the crafting grid and a Pokemon's held-item slot use the
 *  browser's own drag and drop, which a touch screen never starts. So: press and hold something
 *  draggable for a third of a second, then move it; the same dragstart / dragover / drop events are
 *  sent that a mouse drag sends. A plain tap is still a tap, and a swipe still scrolls the list. */
function touchDragShim() {
  let src: HTMLElement | null = null;
  let ghost: HTMLElement | null = null;
  let over: Element | null = null;
  let timer = 0, active = false, sx = 0, sy = 0, lx = 0, ly = 0;
  const store: Record<string, string> = {};
  const dt = {
    setData: (k: string, v: string) => { store[k] = v; },
    getData: (k: string) => store[k] ?? "",
    effectAllowed: "all", dropEffect: "move",
  };
  const fire = (target: Element, type: string) => {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "dataTransfer", { value: dt });
    Object.defineProperty(ev, "clientX", { value: lx });
    Object.defineProperty(ev, "clientY", { value: ly });
    target.dispatchEvent(ev);
  };
  const reset = () => {
    clearTimeout(timer);
    ghost?.remove(); ghost = null;
    if (over) fire(over, "dragleave");
    over = null; src = null; active = false;
  };
  const under = () => {
    if (ghost) ghost.style.display = "none";
    const e = document.elementFromPoint(lx, ly);
    if (ghost) ghost.style.display = "";
    return e;
  };
  document.addEventListener("touchstart", (e) => {
    reset();
    if (e.touches.length !== 1) return;
    const t = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[draggable="true"]');
    if (!t) return;
    src = t; sx = lx = e.touches[0].clientX; sy = ly = e.touches[0].clientY;
    timer = window.setTimeout(() => {
      if (!src || !src.isConnected) return reset();
      for (const k in store) delete store[k];
      fire(src, "dragstart");
      active = true;
      const r = src.getBoundingClientRect();
      ghost = src.cloneNode(true) as HTMLElement;
      ghost.classList.add("pp-drag-ghost");
      ghost.style.width = `${r.width}px`; ghost.style.height = `${r.height}px`;
      ghost.style.left = `${lx - r.width / 2}px`; ghost.style.top = `${ly - r.height / 2}px`;
      document.body.appendChild(ghost);
      try { navigator.vibrate?.(12); } catch { /* not allowed: fine */ }
    }, 320);
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!src) return;
    const p = e.touches[0];
    if (!active) { if (Math.hypot(p.clientX - sx, p.clientY - sy) > 10) reset(); return; } // a swipe: let it scroll
    e.preventDefault();
    lx = p.clientX; ly = p.clientY;
    if (ghost) { ghost.style.left = `${lx - ghost.offsetWidth / 2}px`; ghost.style.top = `${ly - ghost.offsetHeight / 2}px`; }
    const el = under();
    if (el !== over) { if (over) fire(over, "dragleave"); over = el; }
    if (el) fire(el, "dragover");
  }, { passive: false });
  document.addEventListener("touchend", (e) => {
    if (active && src) {
      e.preventDefault(); // no tap after a drag
      const el = under();
      over = null;
      if (el) fire(el, "drop");
      if (src.isConnected) fire(src, "dragend");
    }
    reset();
  }, { passive: false });
  document.addEventListener("touchcancel", reset, { passive: true });
  document.addEventListener("contextmenu", (e) => { if (src) e.preventDefault(); });
}
