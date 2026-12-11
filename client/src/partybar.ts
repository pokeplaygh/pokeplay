// Top party bar — the original "Team" HUD: 6 Poke Ball slots showing each
// party Pokemon (full ball alive / empty when fainted), drag to reorder,
// click to open the Pokemon detail (Summary). Built from World.unity layout.
import { player, sendIntent } from "./state";
import { monSprite } from "./monsprite";
import { showSummary } from "./ui";

let bar: HTMLElement | null = null;
// When set (e.g. the Storage PC is open), clicking a party Pokémon runs this
// (to deposit it) instead of opening its Summary.
/** A party holds six. */
const PARTY_MAX = 6;

/** Empty slots are only drawn while the PC is open — they exist to be dropped
 *  into, so outside the PC they are clutter on the HUD. */
let showEmpty = false;
export function setEmptySlots(on: boolean) {
  if (showEmpty === on) return;
  showEmpty = on;
  refreshPartyBar();
}

let partyClickOverride: ((index: number) => void) | null = null;
export function setPartyClickOverride(fn: ((index: number) => void) | null) { partyClickOverride = fn; }

export function createPartyBar() {
  if (bar) return;
  bar = document.createElement("div");
  bar.className = "pn-teambar";
  document.body.appendChild(bar);
  refreshPartyBar();
}

export function refreshPartyBar() {
  if (!bar) return;
  bar.innerHTML = "";
  bar.classList.toggle("hidden", player.party.length === 0);
  player.party.forEach((mon, i) => {
    const fainted = mon.hp <= 0;
    const pct = mon.maxHp > 0 ? Math.max(0, Math.min(1, mon.hp / mon.maxHp)) : 0;
    // Pokemon-style colour bands: green > 50%, amber 20–50%, red below.
    const band = pct > 0.5 ? "hi" : pct > 0.2 ? "mid" : "lo";
    const slot = document.createElement("div");
    slot.className = "pn-teamslot" + (fainted ? " fainted" : "");
    slot.dataset.index = String(i);
    slot.innerHTML =
      `<img class="pn-teamicon" src="/pokemon/front/${monSprite(mon.species, mon.shiny, mon.form)}.png" draggable="false"/>` +
      (mon.shiny ? `<span class="pn-shiny">✦</span>` : "") +
      `<div class="pn-teamhp"><i class="${band}" style="width:${(pct * 100).toFixed(1)}%"></i></div>`;
    const stat = mon.status ? `  [${mon.status.toUpperCase()}]` : "";
    slot.title = `${mon.shiny ? "[S] " : ""}${mon.name}  Lv${mon.level}  ${Math.max(0, mon.hp)}/${mon.maxHp} HP${stat}`;
    wireSlot(slot, i);
    bar!.appendChild(slot);
  });

  // The EMPTY slots — ONLY while the PC is open.
  //
  // They are not decoration: the bar renders only the Pokemon you have, so with
  // three in your party it is three cells wide and the free space beside it is
  // not part of .pn-teambar at all. A Pokemon dragged out of the PC could only be
  // dropped ONTO another Pokemon, because there was no empty slot to aim at — none
  // existed. They give the drop a target. Outside the PC there is nothing to drop,
  // so they would just be clutter on the HUD.
  //
  // The inner div is what gives the slot its height: an empty <div> collapses to
  // its padding, which is why the placeholder first appeared as a squashed sliver.
  if (showEmpty) {
    for (let i = player.party.length; i < PARTY_MAX; i++) {
      const slot = document.createElement("div");
      slot.className = "pn-teamslot empty";
      slot.title = "Empty slot — drag a Pokémon here from the PC";
      slot.innerHTML = `<div class="pn-teamempty"></div>`;
      bar!.appendChild(slot);
    }
  }
}

// pointer-based drag (reorder) that falls back to click (open Summary)
function wireSlot(slot: HTMLElement, index: number) {
  slot.onpointerdown = (e) => {
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    let dragging = false;
    let ghost: HTMLElement | null = null;

    const onMove = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (!dragging && dist > 6) {
        dragging = true;
        slot.classList.add("dragging");
        ghost = slot.querySelector<HTMLElement>(".pn-teamicon")!.cloneNode(true) as HTMLElement;
        ghost.className = "pn-teamghost";
        document.body.appendChild(ghost);
      }
      if (dragging && ghost) {
        ghost.style.left = `${ev.clientX}px`;
        ghost.style.top = `${ev.clientY}px`;
        bar!.querySelectorAll(".pn-teamslot").forEach((s) => s.classList.remove("over"));
        const target = slotUnder(ev.clientX, ev.clientY);
        if (target && target !== slot) target.classList.add("over");
      }
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      slot.classList.remove("dragging");
      ghost?.remove();
      bar!.querySelectorAll(".pn-teamslot").forEach((s) => s.classList.remove("over"));
      if (!dragging) {
        if (!player.party[index]) return;
        if (partyClickOverride) partyClickOverride(index); // e.g. Storage open → deposit
        else showSummary(player.party[index]); // click = open detail
        return;
      }
      // Dropped onto the open Storage box → deposit (handled by the override).
      if (partyClickOverride && document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".pn-store-grid")) {
        if (player.party[index]) partyClickOverride(index);
        return;
      }
      // Dropped anywhere else: windows that take a Pokémon (the Marketplace's sell slot) listen.
      window.dispatchEvent(new CustomEvent("pn:mondrop", { detail: { uid: player.party[index]?.uid, x: ev.clientX, y: ev.clientY } }));
      const target = slotUnder(ev.clientX, ev.clientY);
      const to = target ? Number(target.dataset.index) : -1;
      if (to >= 0 && to !== index && player.party[index]) reorder(index, to);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
}

function slotUnder(x: number, y: number): HTMLElement | null {
  for (const s of Array.from(bar!.querySelectorAll<HTMLElement>(".pn-teamslot"))) {
    const r = s.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return s;
  }
  return null;
}

/** Move party[from] to position `to` (insert, like the original drag-reorder). */
function reorder(from: number, to: number) {
  const arr = player.party;
  const clampedTo = Math.min(to, arr.length - 1);
  const [m] = arr.splice(from, 1);
  arr.splice(clampedTo, 0, m);
  sendIntent({ kind: "party:move", from, to: clampedTo }); // the server's party keeps the same order
  refreshPartyBar();
}
