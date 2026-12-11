// The trade window (/trade <username>, then the other trainer's /accept).
//
// The server keeps the trade (server tradenet.ts): this window only shows what it says and sends
// what the player asks for. Both offers are checked there when they are made and again when the
// trade settles, and what arrives lands in the Item Box. Any change to either offer withdraws
// both confirmations, so what you confirmed is what you get.
import { isFriend, socialAdd } from "./social";
import type { Room } from "@colyseus/sdk";
import { player } from "./state";
import { monSprite } from "./monsprite";
import { iconHtml, isUntradeable } from "./items";
import { showToast } from "./ui";
import { addSystemLine } from "./chat";

interface Mon { uid?: string; species: string; name: string; level: number; shiny?: boolean; form?: string; nature?: string; ability?: string; heldItem?: string; ivs?: Record<string, number>; moves?: { id: string }[] }
interface Offer { items: { name: string; qty: number }[]; mons: Mon[]; money: number; confirmed: boolean }
interface View { with: string; mine: Offer; theirs: Offer; money: number; note?: string }

let room: Room | undefined;
let view: View | null = null;
let win: HTMLDivElement | null = null;
let tab: "pokemon" | "items" | "money" = "pokemon";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const front = (m: Mon) => `/pokemon/front/${monSprite(m.species, m.shiny, m.form)}.png`;
const send = (type: string, msg: Record<string, unknown> = {}) => room?.send(type, msg);

/** What a trainer should know about a Pokémon before confirming. */
function details(m: Mon): string {
  const iv = m.ivs ? ["hp", "atk", "def", "spa", "spd", "spe"].map((k) => m.ivs![k] ?? 0).join("/") : "";
  return [m.nature, m.ability, m.heldItem ? `holds ${m.heldItem}` : "", iv ? `IVs ${iv}` : "", (m.moves ?? []).map((v) => v.id).join(", ")].filter(Boolean).join(" · ");
}

function offerHtml(o: Offer, mine: boolean): string {
  const x = (attr: string) => mine ? `<button class="pn-tr-rm" ${attr} title="Take it back"></button>` : "";
  const rows = [
    ...o.mons.map((m) => `<div class="pn-tr-item" title="${esc(details(m))}"><span class="pn-tr-slot"><img src="${front(m)}" onerror="this.style.visibility='hidden'"/></span><div class="pn-tr-what"><b>${m.shiny ? "✨ " : ""}${esc(m.name)}</b> <span>Lv ${m.level | 0}</span><small>${esc(details(m))}</small></div>${x(`data-unmon="${esc(m.uid)}"`)}</div>`),
    ...o.items.map((it) => `<div class="pn-tr-item"><span class="pn-tr-slot">${iconHtml(it.name, "pn-iv-icon")}</span><div class="pn-tr-what"><b>${esc(it.name)}</b> <span>x${it.qty | 0}</span></div>${x(`data-unitem="${esc(it.name)}"`)}</div>`),
  ];
  return rows.length ? rows.join("") : `<div class="pn-tr-empty">${mine ? "Pick something below<br>to offer it" : "Nothing offered yet"}</div>`;
}

/** One side of the trade, as the original drew it: name and status on top, the offer, then
 *  "Max Pokémon Level" and the money bar. */
function sideHtml(name: string, o: Offer, mine: boolean): string {
  const top = o.mons.reduce((n, m) => Math.max(n, m.level | 0), 0);
  const status = mine
    ? `<button class="pn-tr-state ${o.confirmed ? "pn-tr-confirmed" : "pn-tr-confirm-btn"}" data-confirm title="${o.confirmed ? "Withdraw your confirmation" : "Confirm the trade"}"></button>`
    : `<span class="pn-tr-state ${o.confirmed ? "pn-tr-confirmed" : "pn-tr-confirming"}" title="${o.confirmed ? "Confirmed" : "Still deciding"}"></span>`;
  return `<div class="pn-tr-side${o.confirmed ? " ok" : ""}">
      <div class="pn-tr-head"><span class="pn-tr-who">${mine ? "You" : esc(name)}</span>${status}</div>
      <div class="pn-tr-box">${offerHtml(o, mine)}</div>
      <div class="pn-tr-max">Max Pokémon Level: <b>${top || "–"}</b></div>
      <div class="pn-tr-moneybar">${mine ? `<button class="pn-tr-moneybtn" data-moneytab title="Offer money"></button>` : `<span class="pn-tr-moneybtn"></span>`}<span>₽${(o.money | 0).toLocaleString()}</span>${mine && o.money > 0 ? `<button class="pn-tr-rm" data-unmoney title="Take it back"></button>` : ""}</div>
    </div>`;
}

function pickerHtml(v: View): string {
  if (tab === "pokemon") {
    const offered = new Set(v.mine.mons.map((m) => m.uid));
    const list = [...player.party.map((m) => ({ m: m as unknown as Mon, where: "Party" })), ...player.storage.map((m) => ({ m: m as unknown as Mon, where: "PC" }))].filter((e) => e.m.uid && !offered.has(e.m.uid));
    return list.length
      ? list.map((e) => `<div class="pn-tr-row pn-tr-pickrow" data-mon="${esc(e.m.uid)}" title="${esc(details(e.m))}"><img class="pn-mon-icon" src="${front(e.m)}" onerror="this.style.visibility='hidden'"/><div class="pn-tr-what"><b>${e.m.shiny ? "[S] " : ""}${esc(e.m.name)}</b> <span>Lv ${e.m.level | 0} · ${e.where}</span></div><span class="pn-tr-add">Add</span></div>`).join("")
      : `<div class="pn-tr-empty">No Pokémon to add</div>`;
  }
  if (tab === "items") {
    const offered = new Map(v.mine.items.map((i) => [i.name, i.qty]));
    const list = Object.entries(player.bag).map(([name, n]) => ({ name, left: (n | 0) - (offered.get(name) ?? 0) })).filter((e) => e.left > 0 && !isUntradeable(e.name) && e.name !== "Old Rod" && e.name !== "Old Pickaxe").sort((a, b) => a.name.localeCompare(b.name));
    return list.length
      ? list.map((e) => `<div class="pn-tr-row">${iconHtml(e.name, "pn-iv-icon")}<div class="pn-tr-what"><b>${esc(e.name)}</b> <span>x${e.left}</span></div><input class="pn-tr-qty" type="number" min="1" max="${e.left}" value="1"/><button class="pn-tr-addbtn" data-item="${esc(e.name)}">Add</button></div>`).join("")
      : `<div class="pn-tr-empty">No tradeable items</div>`;
  }
  return `<div class="pn-tr-row"><div class="pn-tr-what"><b>Money</b> <span>you have ₽${(v.money | 0).toLocaleString()}</span></div><input class="pn-tr-qty pn-tr-money" type="number" min="0" max="${v.money | 0}" value="${v.mine.money | 0}"/><button class="pn-tr-addbtn" data-money>Set</button></div>`;
}

function paint() {
  if (!view) { win?.remove(); win = null; return; }
  const v = view;
  if (!win) {
    win = document.createElement("div");
    win.className = "pn-float pn-trade-win";
    document.body.appendChild(win);
  }
  const keepScroll = win.querySelector<HTMLElement>(".pn-tr-pick")?.scrollTop ?? 0;
  const tabBtn = (id: typeof tab, label: string) => `<button class="pn-ib-tab${tab === id ? " active" : ""}" data-tab="${id}">${label}</button>`;
  const both = v.mine.confirmed && v.theirs.confirmed;
  const note = v.note ?? (both ? "Both confirmed: trading…" : v.mine.confirmed ? `Waiting for ${v.with} to confirm…` : v.theirs.confirmed ? `${v.with} has confirmed. Check their offer, then Confirm!` : "Add what you want to give, then press Confirm. Any change withdraws both confirmations.");
  win.innerHTML = `<div class="pn-fbar"><span class="pn-ftitle">Trade with ${esc(v.with)}</span><button class="pn-fx" data-cancel title="Cancel the trade"></button></div>
    <div class="pn-fbody">
      <div class="pn-tr-cols">
        ${sideHtml(v.with, v.theirs, false)}
        <div class="pn-tr-swap${both ? " go" : ""}">⇄</div>
        ${sideHtml(v.with, v.mine, true)}
      </div>
      <div class="pn-tr-note">${esc(note)}</div>
      <div class="pn-ib-tabs">${tabBtn("pokemon", "Pokémon")}${tabBtn("items", "Items")}${tabBtn("money", "Money")}<button class="pn-tr-cancel" data-cancel>Cancel trade</button></div>
      <div class="pn-tr-pick">${pickerHtml(v)}</div>
    </div>`;
  const q = <T extends HTMLElement>(sel: string) => [...win!.querySelectorAll<T>(sel)];
  win.querySelector<HTMLElement>(".pn-tr-pick")!.scrollTop = keepScroll;
  q("[data-cancel]").forEach((b) => (b.onclick = () => send("trade:cancel")));
  q("[data-confirm]").forEach((b) => (b.onclick = () => send(v.mine.confirmed ? "trade:unconfirm" : "trade:confirm")));
  q("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab as typeof tab; paint(); }));
  q("[data-moneytab]").forEach((b) => (b.onclick = () => { tab = "money"; paint(); win?.querySelector<HTMLInputElement>(".pn-tr-money")?.select(); }));
  q("[data-unmon]").forEach((b) => (b.onclick = () => send("trade:remove", { kind: "mon", uid: b.dataset.unmon })));
  q("[data-unitem]").forEach((b) => (b.onclick = () => send("trade:remove", { kind: "item", name: b.dataset.unitem })));
  q("[data-unmoney]").forEach((b) => (b.onclick = () => send("trade:offer", { kind: "money", amount: 0 })));
  q("[data-mon]").forEach((b) => (b.onclick = () => send("trade:offer", { kind: "mon", uid: b.dataset.mon })));
  q("[data-item]").forEach((b) => (b.onclick = () => {
    const qty = Math.floor(Number((b.previousElementSibling as HTMLInputElement)?.value));
    if (!(qty > 0)) return showToast("Enter how many.");
    send("trade:offer", { kind: "item", name: b.dataset.item, qty });
  }));
  q("[data-money]").forEach((b) => (b.onclick = () => {
    const amount = Math.floor(Number((b.previousElementSibling as HTMLInputElement)?.value));
    if (!(amount >= 0)) return showToast("Enter an amount.");
    send("trade:offer", { kind: "money", amount });
  }));
  // Typing in the window must not walk the trainer or open other windows.
  q<HTMLInputElement>("input").forEach((i) => { for (const ev of ["keydown", "keyup", "keypress"]) i.addEventListener(ev, (e) => e.stopPropagation()); });
}

// --- being asked: a trade request or a battle challenge, with Accept and Decline ------------
let askBox: HTMLDivElement | null = null;
let askTimer: ReturnType<typeof setTimeout> | null = null;
/** Also for an answer typed in chat (/accept, /decline). */
export function closeAsk() { askBox?.remove(); askBox = null; if (askTimer) clearTimeout(askTimer); askTimer = null; }
function showAsk(m: { kind?: string; from?: string; ms?: number; size?: number }) {
  closeAsk();
  askBox = document.createElement("div");
  askBox.className = "pn-ask";
  askBox.innerHTML = `<span><b>${esc(m?.from)}</b> ${m?.kind === "trade" ? "would like to trade with you." : `challenges you to ${m?.size === 3 ? "a triple battle" : m?.size === 2 ? "a double battle" : "a battle"}!`}</span><button class="pn-ask-yes">Accept</button><button class="pn-ask-no">Decline</button>`;
  document.body.appendChild(askBox);
  askBox.querySelector<HTMLElement>(".pn-ask-yes")!.onclick = () => { send("pvp:accept"); closeAsk(); };
  askBox.querySelector<HTMLElement>(".pn-ask-no")!.onclick = () => { send("pvp:decline"); closeAsk(); };
  askTimer = setTimeout(closeAsk, Math.max(5_000, Math.min(120_000, Number(m?.ms) || 60_000)));
}

/** Ask a trainer to trade or to battle (the Online list's buttons; /trade and /battle do the same). */
export function askPlayer(kind: "trade" | "battle", name: string): boolean {
  if (!room) return false;
  room.send(kind === "trade" ? "trade:request" : "pvp:challenge", { name });
  return true;
}

// --- clicking a trainer on the map: a small menu where the click landed ----------------------
let menu: HTMLDivElement | null = null;
function closeMenu() { menu?.remove(); menu = null; document.removeEventListener("pointerdown", outside, true); }
function outside(e: Event) { if (menu && !menu.contains(e.target as Node)) closeMenu(); }
export function showPlayerMenu(name: string, x: number, y: number) {
  closeMenu();
  if (!name || view) return;
  menu = document.createElement("div");
  menu.className = "pn-pmenu";
  menu.style.left = `${Math.max(4, Math.min(window.innerWidth - 150, x))}px`;
  menu.style.top = `${Math.max(4, Math.min(window.innerHeight - 110, y))}px`;
  menu.innerHTML = `<b>${esc(name)}</b><button data-k="trade">Trade</button><button data-k="battle">Battle</button>${isFriend(name) ? "" : `<button data-s="friends">⭐ Add Friend</button>`}<button data-s="ignored">🚫 Ignore</button>`;
  document.body.appendChild(menu);
  menu.querySelectorAll<HTMLElement>("button").forEach((b) => (b.onclick = () => {
    if (b.dataset.s) socialAdd(b.dataset.s as "friends" | "ignored", name); else askPlayer(b.dataset.k as "trade" | "battle", name);
    closeMenu();
  }));
  setTimeout(() => document.addEventListener("pointerdown", outside, true), 0); // not the click that opened it
}

/** Is a trade open? (WorldScene keeps the trainer still while it is.) */
export const tradeOpen = (): boolean => view !== null;

/** Listen to this room's trade messages. */
export function bindTrade(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  view = null; paint();
  r.onMessage("ask", showAsk);
  r.onMessage("pvp:found", closeAsk); // (pvp.ts opens the battle)
  r.onMessage("trade:state", (m: View) => { const fresh = !view; view = m; if (fresh) { tab = "pokemon"; closeAsk(); } paint(); });
  r.onMessage("trade:end", (m: { message?: string; done?: boolean }) => {
    view = null; paint();
    if (m?.message) addSystemLine([{ t: String(m.message), c: m.done ? "green" : "gray" }], "system");
    if (m?.done) showToast("Trade complete! Check your Item Box.", 2600);
  });
}
