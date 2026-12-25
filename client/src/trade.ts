// The trade window (/trade <username>, then the other trainer's /accept).
//
// The server keeps the trade (server tradenet.ts): this window only shows what it says and sends
// what the player asks for. Both offers are checked there when they are made and again when the
// trade settles, and what arrives lands in the Item Box. Any change to either offer withdraws
// both confirmations, so what you confirmed is what you get.
import type { Room } from "@colyseus/sdk";
import { player, tradeableQty } from "./state";
import { monSprite } from "./monsprite";
import { iconHtml, isUntradeable } from "./items";
import { showToast, uiOpen } from "./ui";
import { addSystemLine, whisperTo } from "./chat";
import { pushRequest, dropRequests } from "./requests";
import { nameplateColor, nameTag, type NameFlags } from "./nameplate";
import { getSettings } from "./settings";
import { showProfile, bindProfile } from "./profile";
import { bindCcPacks, myCards, signCardSwap, type TradeCard } from "./ccpacks";
import { bindWager, showBattleOptions } from "./wager";
import { payDeposit, payCardDeposit, playReady, playIconHtml, playText } from "./playpay";
import { playInfo } from "./credits";

interface Mon { uid?: string; species: string; name: string; level: number; shiny?: boolean; form?: string; nature?: string; ability?: string; heldItem?: string; ivs?: Record<string, number>; moves?: { id: string }[] }
interface OfferCard { mint: string; name: string; front: string | null; value: number; grade: string | null }
interface Offer { items: { name: string; qty: number }[]; mons: Mon[]; money: number; confirmed: boolean; cards?: OfferCard[]; /** $PLAY this side pays the other */ play?: number }
/** `chain`: a trade with Collector Crypt cards is being settled on Solana; the offers are locked. */
interface View { with: string; mine: Offer; theirs: Offer; money: number; note?: string; chain?: "building" | "signing" | "sent" | "paying"; /** paying: is it me who pays the $PLAY? */ pay?: boolean }
let paying = false; // my wallet is being asked, or the payment is on its way

let room: Room | undefined;
let view: View | null = null;
let win: HTMLDivElement | null = null;
let tab: "pokemon" | "items" | "money" | "cards" | "play" = "pokemon";
/** The player's Collector Crypt cards, read once per trade when the Cards tab is opened. */
let cards: { list: TradeCard[]; next: string; error?: string; loading: boolean } | null = null;
async function loadCards(more = false) {
  if (cards?.loading || (cards && !more)) return;
  const prev = more && cards ? cards : null;
  cards = { list: prev?.list ?? [], next: "", loading: true };
  paint();
  const r = await myCards(prev?.next ?? "");
  cards = { list: [...(prev?.list ?? []), ...r.cards], next: r.next, error: r.error, loading: false };
  paint();
}
const usd = (n: number) => `$${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
// $PLAY is shown and typed in DOLLARS (owner, 2026-12-23): its live price, asked for at most every
// 30 s while a trade is open. Until it is known, amounts fall back to tokens.
let playPrice = 0, playPriceAt = 0;
function wantPlayPrice() {
  if (Date.now() - playPriceAt < 30_000) return;
  playPriceAt = Date.now();
  void playInfo().then((r: any) => { if (r?.usd > 0 && r.usd !== playPrice) { playPrice = r.usd; if (view) paint(); } }).catch(() => {});
}
const usd2 = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** A $PLAY amount as its dollar value (tokens when the price isn't known yet). */
const playUsdText = (tokens: number) => (playPrice > 0 ? usd2(tokens * playPrice) : playText(tokens));

import { esc } from "./esc";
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
    ...(o.play ? [`<div class="pn-tr-item pn-tr-playitem"><span class="pn-tr-playico">${playIconHtml(28)}</span><div class="pn-tr-what"><b>${playUsdText(o.play)}${playPrice > 0 ? ` <i class="pn-tr-playtag">in $PLAY</i>` : ""}</b>${playPrice > 0 ? `<small>${playText(o.play)}</small>` : ""}</div>${x("data-unplay")}</div>`] : []),
    ...o.mons.map((m) => `<div class="pn-tr-item" title="${esc(details(m))}"><span class="pn-tr-slot"><img src="${front(m)}" onerror="this.style.visibility='hidden'"/></span><div class="pn-tr-what"><b>${m.shiny ? "✨ " : ""}${esc(m.name)}</b> <span>Lv ${m.level | 0}</span><small>${esc(details(m))}</small></div>${x(`data-unmon="${esc(m.uid)}"`)}</div>`),
    ...o.items.map((it) => `<div class="pn-tr-item"><span class="pn-tr-slot">${iconHtml(it.name, "pn-iv-icon")}</span><div class="pn-tr-what"><b>${esc(it.name)}</b> <span>x${it.qty | 0}</span></div>${x(`data-unitem="${esc(it.name)}"`)}</div>`),
    ...(o.cards ?? []).map((c) => `<div class="pn-tr-item pn-tr-carditem" title="${esc(c.name)}"><span class="pn-tr-slot pn-tr-cardslot">${c.front ? `<img src="${esc(c.front)}" alt="" onerror="this.style.visibility='hidden'"/>` : ""}</span><div class="pn-tr-what"><b>${esc(c.name)}</b><small>Collector Crypt card${c.value > 0 ? ` · insured ${usd(c.value)}` : ""} · <a href="https://collectorcrypt.com/assets/solana/${encodeURIComponent(c.mint)}" target="_blank" rel="noopener">view ↗</a></small></div>${x(`data-uncard="${esc(c.mint)}"`)}</div>`),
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
    const list = Object.entries(player.bag).map(([name]) => ({ name, left: tradeableQty(name) - (offered.get(name) ?? 0) })).filter((e) => e.left > 0 && !isUntradeable(e.name) && e.name !== "Old Rod" && e.name !== "Old Pickaxe").sort((a, b) => a.name.localeCompare(b.name));
    return list.length
      ? list.map((e) => `<div class="pn-tr-row">${iconHtml(e.name, "pn-iv-icon")}<div class="pn-tr-what"><b>${esc(e.name)}</b> <span>x${e.left}</span></div><input class="pn-tr-qty" type="number" min="1" max="${e.left}" value="1"/><button class="pn-tr-addbtn" data-item="${esc(e.name)}">Add</button></div>`).join("")
      : `<div class="pn-tr-empty">No tradeable items</div>`;
  }
  if (tab === "cards") {
    if (!cards || (cards.loading && !cards.list.length)) return `<div class="pn-tr-empty">Reading your wallet…</div>`;
    const offered = new Set((v.mine.cards ?? []).map((c) => c.mint));
    const list = cards.list.filter((c) => !offered.has(c.mint));
    const rows = list.map((c) => `<div class="pn-tr-row pn-tr-cardrow${c.listed ? " off" : " pn-tr-pickrow"}" ${c.listed ? "" : `data-card="${esc(c.mint)}"`} title="${esc(c.name)}"><span class="pn-tr-slot pn-tr-cardslot">${c.front ? `<img src="${esc(c.front)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"/>` : ""}</span><div class="pn-tr-what"><b>${esc(c.name)}</b><small>${c.listed ? "Listed for sale: take it off sale on Collector Crypt to trade it" : c.value > 0 ? `Insured ${usd(c.value)}` : "Collector Crypt card"}</small></div></div>`).join("");
    const more = cards.next ? `<button class="pn-tr-addbtn pn-tr-more" data-morecards>${cards.loading ? "Loading…" : "Show more"}</button>` : "";
    return (rows || `<div class="pn-tr-empty">${esc(cards.error || "No Collector Crypt cards in your wallet")}</div>`) + more;
  }
  if (tab === "play") {
    const inUsd = playPrice > 0;
    const val = inUsd ? Math.round((v.mine.play || 0) * playPrice * 100) / 100 : v.mine.play || 0;
    return `<div class="pn-tr-row pn-tr-playrow"><span class="pn-tr-playico">${playIconHtml(28)}</span><div class="pn-tr-what"><b>Pay in $PLAY</b></div>
      <label class="pn-tr-playbox"><span>${inUsd ? "$" : "PLAY"}</span><input class="pn-tr-play" type="number" min="0" step="${inUsd ? "0.01" : "1"}" value="${val}" data-usd="${inUsd ? 1 : 0}"/></label><button class="pn-tr-addbtn" data-play>Set</button></div>`;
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
  if (playReady() && (tab === "play" || v.mine.play || v.theirs.play)) wantPlayPrice();
  const keepScroll = win.querySelector<HTMLElement>(".pn-tr-pick")?.scrollTop ?? 0;
  const tabBtn = (id: typeof tab, label: string) => `<button class="pn-ib-tab${tab === id ? " active" : ""}" data-tab="${id}">${label}</button>`;
  const both = v.mine.confirmed && v.theirs.confirmed;
  const locked = !!v.chain;
  const note = v.note ?? (both ? "Both confirmed: trading…" : v.mine.confirmed ? `Waiting for ${v.with} to confirm…` : v.theirs.confirmed ? `${v.with} has confirmed. Check their offer, then Confirm!` : "");
  win.innerHTML = `<div class="pn-fbar"><span class="pn-ftitle">Trade with ${esc(v.with)}</span><button class="pn-fx" data-cancel title="Cancel the trade"></button></div>
    <div class="pn-fbody">
      <div class="pn-tr-cols">
        ${sideHtml(v.with, v.theirs, false)}
        <div class="pn-tr-swap${both ? " go" : ""}">⇄</div>
        ${sideHtml(v.with, v.mine, true)}
      </div>
      <div class="pn-tr-note">${esc(note)}</div>
      <div class="pn-ib-tabs">${tabBtn("pokemon", "Pokémon")}${tabBtn("items", "Items")}${tabBtn("money", "Money")}${tabBtn("cards", "Cards")}${playReady() ? tabBtn("play", "$PLAY") : ""}</div>
      <div class="pn-tr-pick${locked ? " locked" : ""}">${locked ? `<div class="pn-tr-empty">${v.chain === "paying" ? (v.pay ? (paying ? "Approve the payment in your wallet, then wait a moment<br>while the network confirms it…" : `Pay ${playUsdText(v.mine.play || 0)} from your wallet to complete the trade.<br><button class="pn-tr-addbtn" data-paytrade>Pay ${playUsdText(v.mine.play || 0)}</button>`) : `Waiting for ${esc(v.with)} to pay ${playUsdText(v.theirs.play || 0)}.<br>The trade completes by itself when it arrives.`) : v.chain === "sent" ? "Both wallets approved.<br>Waiting for Solana…" : v.chain === "signing" ? "Approve sending your cards in your wallet.<br>The game holds everything until all the cards are in, then hands it all across.<br>If the trade doesn't happen, everything goes back." : "Checking the cards on Solana…"}</div>` : pickerHtml(v)}</div>
    </div>`;
  const q = <T extends HTMLElement>(sel: string) => [...win!.querySelectorAll<T>(sel)];
  win.querySelector<HTMLElement>(".pn-tr-pick")!.scrollTop = keepScroll;
  q("[data-cancel]").forEach((b) => (b.onclick = () => send("trade:cancel")));
  q("[data-confirm]").forEach((b) => (b.onclick = () => send(v.mine.confirmed ? "trade:unconfirm" : "trade:confirm")));
  q("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab as typeof tab; paint(); if (tab === "cards") void loadCards(); }));
  q("[data-card]").forEach((b) => (b.onclick = () => send("trade:card", { mint: b.dataset.card })));
  q("[data-uncard]").forEach((b) => (b.onclick = () => send("trade:remove", { kind: "card", mint: b.dataset.uncard })));
  q("[data-morecards]").forEach((b) => (b.onclick = () => void loadCards(true)));
  if (locked) q<HTMLButtonElement>("[data-confirm], .pn-tr-rm").forEach((b) => { b.disabled = true; });
  q("[data-moneytab]").forEach((b) => (b.onclick = () => { tab = "money"; paint(); win?.querySelector<HTMLInputElement>(".pn-tr-money")?.select(); }));
  q("[data-unmon]").forEach((b) => (b.onclick = () => send("trade:remove", { kind: "mon", uid: b.dataset.unmon })));
  q("[data-unitem]").forEach((b) => (b.onclick = () => send("trade:remove", { kind: "item", name: b.dataset.unitem })));
  q("[data-unplay]").forEach((b) => (b.onclick = () => send("trade:offer", { kind: "play", amount: "0" })));
  q("[data-play]").forEach((b) => (b.onclick = () => {
    const inp = win?.querySelector<HTMLInputElement>(".pn-tr-play");
    const typed = Number(inp?.value);
    if (!(typed >= 0)) return showToast("Enter an amount.");
    // Typed in dollars: turned into $PLAY at the live price, to the whole token.
    const amount = inp?.dataset.usd === "1" && playPrice > 0 ? Math.round(typed / playPrice) : typed;
    send("trade:offer", { kind: "play", amount: String(amount) });
  }));
  q("[data-paytrade]").forEach((b) => (b.onclick = async () => {
    paying = true; paint();
    const r = await payDeposit("tradequote", {});
    paying = !!(r.held || r.pending);
    if (r.error) showToast(r.error, 5000);
    paint();
  }));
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

// --- being asked: a trade request, a battle challenge or a friend request (requests.ts) -------
/** Also for an answer typed in chat (/accept, /decline). */
export function closeAsk() { dropRequests(["trade", "battle"]); }
function showAsk(m: { kind?: string; from?: string; ms?: number; size?: number; flags?: NameFlags; wager?: { kind?: string; amount?: number } }) {
  const from = String(m?.from ?? "");
  if (!from) return;
  if (m?.kind === "friend") {
    return pushRequest({ kind: "friend", from, flags: m.flags, ms: Number(m.ms) || 60_000,
      accept: () => send("social:answer", { name: from, yes: true }), decline: () => send("social:answer", { name: from, yes: false }) });
  }
  // A trade request and a challenge are both answered with pvp:accept / pvp:decline (the server
  // knows which one is waiting).
  pushRequest({ kind: m?.kind === "trade" ? "trade" : "battle", from, flags: m?.flags, ms: Number(m?.ms) || 60_000, size: m?.size,
    wager: m?.wager?.kind === "money" ? { kind: "money", amount: Math.floor(Number(m.wager.amount) || 0) } : m?.wager?.kind === "cards" ? { kind: "cards" } : m?.wager?.kind === "play" ? { kind: "play", amount: Number(m.wager.amount) || 0 } : undefined,
    accept: () => send("pvp:accept"), decline: () => send("pvp:decline") });
}

/** Ask a trainer to trade or to battle (the Online list's buttons; /trade and /battle do the same). */
export function askPlayer(kind: "trade" | "battle", name: string): boolean {
  if (!room) return false;
  if (kind === "battle") return showBattleOptions(name); // Normal, or a wager (wager.ts)
  room.send("trade:request", { name });
  return true;
}

/** Tell the server which requests this trainer refuses (Settings → "Disable … Requests"). */
export function sendRequestPrefs() {
  const s = getSettings();
  room?.send("prefs:requests", { trade: !!s.noTradeReq, battle: !!s.noBattleReq, friend: !!s.noFriendReq, hideCards: !!s.hideCards });
}

// --- clicking a trainer on the map: a small card where the click landed -----------------------
let menu: HTMLDivElement | null = null;
function closeMenu() { menu?.remove(); menu = null; document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", onKey, true); }
function outside(e: Event) { if (menu && !menu.contains(e.target as Node)) closeMenu(); }
function onKey(e: KeyboardEvent) { if (e.key === "Escape") closeMenu(); }
export function showPlayerMenu(name: string, x: number, y: number, flags?: NameFlags) {
  closeMenu();
  if (!name || view) return;
  // Not while something else has the screen: a battle, a trade, a window or a popup. And never
  // through one: the click has to land on the game itself, not on whatever is drawn over it.
  if (uiOpen() || document.querySelector(".bt-root, .pn-req-ov, .cz-ov, .pn-multi, .pn-prof-cardov")) return;
  const under = document.elementFromPoint(x, y);
  if (under && under.tagName !== "CANVAS") return;
  menu = document.createElement("div");
  menu.className = "pn-pm";
  const tag = nameTag(flags);
  menu.innerHTML = `<div class="pn-pm-head"><span class="pn-pm-name" style="color:${nameplateColor(flags)}">${esc(name)}</span>${tag ? `<span class="pn-online-tag ${tag.cls}" title="${tag.title}">${tag.text}</span>` : ""}</div>
    <div class="pn-pm-list">
      <button data-k="profile"><i>👤</i>Profile</button>
      <button data-k="trade"><i>🔁</i>Trade</button>
      <button data-k="battle"><i>⚔️</i>Battle</button>
      <button data-k="whisper"><i>💬</i>Whisper</button>
    </div>`;
  document.body.appendChild(menu);
  // Beside the click, but always fully on screen.
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = `${Math.max(6, Math.min(window.innerWidth - w - 6, x + 10))}px`;
  menu.style.top = `${Math.max(6, Math.min(window.innerHeight - h - 6, y - h / 2))}px`;
  menu.querySelectorAll<HTMLElement>("button").forEach((b) => (b.onclick = () => {
    const k = b.dataset.k;
    closeMenu();
    if (k === "whisper") whisperTo(name);
    else if (k === "profile") showProfile(name);
    else askPlayer(k as "trade" | "battle", name);
  }));
  setTimeout(() => { document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", onKey, true); }, 0); // not the click that opened it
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
  bindCcPacks(r);
  bindWager(r);
  r.onMessage("trade:state", (m: View) => { const fresh = !view; view = m; if (fresh) { tab = "pokemon"; cards = null; closeAsk(); } if (fresh || m.chain !== "paying") paying = false; paint(); });
  // A trade with cards: the server has built the swap; this wallet signs it (checked first, ccpacks.ts).
  r.onMessage("trade:sign", async (m: { tx?: string; give?: string[]; get?: string[]; escrow?: boolean; id?: string }) => {
    if (m?.escrow) {
      // The one-signature way: this wallet sends only its own cards to the game's referee wallet,
      // which hands everything across once every card is in. Checked against what THIS screen shows.
      const give = Array.isArray(m.give) ? m.give.map(String) : [];
      if (!give.length) return; // nothing of mine to send: the other trainer's cards are on their way to me
      const shown = (view?.mine.cards ?? []).map((c) => c.mint);
      if (shown.length !== give.length || !give.every((c) => shown.includes(c))) { showToast("The cards did not match what is in the trade, so it was stopped.", 4500); return void send("trade:cancel"); }
      const res = await payCardDeposit("trade", String(m.id ?? ""), shown);
      if (res.held) return;
      if (res.pending) return showToast("Your cards were sent; the network is still confirming them.", 4500);
      if (res.error) showToast(res.error, 4500);
      return void send("trade:cancel");
    }
    const res = await signCardSwap(String(m?.tx ?? ""), Array.isArray(m?.give) ? m.give.map(String) : [], Array.isArray(m?.get) ? m.get.map(String) : []);
    if (res.sig) return send("trade:signed", { sig: res.sig });
    if (res.error) showToast(res.error, 4200);
    send("trade:cancel");
  });
  sendRequestPrefs();
  bindProfile(r);
  r.onMessage("trade:end", (m: { message?: string; done?: boolean }) => {
    view = null; paint();
    if (m?.message) addSystemLine([{ t: String(m.message), c: m.done ? "green" : "gray" }], "system");
    if (m?.done) showToast("Trade complete! Check your Item Box.", 2600);
  });
}
