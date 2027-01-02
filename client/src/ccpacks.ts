// Collector Crypt packs: the orange-and-blue menu button.
//
// Players open real Collector Crypt gacha packs with the wallet they logged in with, paying USDC on
// Solana; the card goes straight to their wallet. Or they try a demo pack, which costs nothing.
// The look is the Credit Shop's (red and stone); the shelf, the categories, the demo and the
// reveal follow the Robinhood gacha we built (the sealed pack charging while the order runs, then
// the slab's back, its year, grade and rarity, the flip, and the details).
//
// The server talks to Collector Crypt (server/src/collectorcrypt.ts). This file never trusts the
// transaction it is handed blindly: before the wallet is asked, checkPurchase() makes sure it only
// pays USDC, no more than the pack costs, from this wallet, through programs a payment uses.

import type { Room } from "@colyseus/sdk";
import { PublicKey, SystemProgram, Transaction, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import { openWindow, showToast } from "./ui";
import { CC_REAL_OFF } from "./testbuild";
import { checkPurchase, checkGift, checkChallenge, checkSwap, checkBuyback, sameBytes, parseTx } from "@pn/shared";

type Tier = "common" | "uncommon" | "rare" | "epic";
const TIERS: Tier[] = ["common", "uncommon", "rare", "epic"];

interface Machine {
  id: string; name: string; cat: string; price: number;
  odds: Partial<Record<Tier, number>>; ranges: Partial<Record<Tier, { start: number; end: number }>>;
  stock: number; low: boolean; buyback: number;
}
interface Card {
  /** Marketplace and Collection cards: the asking price when listed, and where. */
  price?: number; currency?: string; listedOn?: string; offers?: number; mine?: boolean;
  /** Shown from the player's own Collection. */
  own?: boolean;
  mint: string; name: string; grade: string | null; year: string | null; category: string | null;
  value: number; tier: Tier; front: string | null; back: string | null; frontFb: string | null; backFb: string | null;
  info?: {
    company: string | null; cert: string | null; gradeText: string | null; pop: number | null; totalPop: number | null;
    parallel: string | null; vault: string | null; vaultId: string | null; location: string | null; fullName: string | null;
  };
}
interface Reply {
  kind?: string; error?: string;
  machines?: Machine[]; cards?: Card[]; hasMore?: boolean; id?: string; page?: number;
  usdc?: number; sol?: number; card?: Card; memo?: string; tx?: string; price?: number;
  machine?: string; signature?: string; paid?: boolean; rows?: HistoryRow[];
  gifts?: GiftRow[]; events?: MkEvent[]; owned?: Record<string, number>; nonce?: string; blockhash?: string;
  total?: number; count?: number; toName?: string; ok?: boolean; confirmed?: boolean; machineName?: string; next?: string;
  /** Instant buyback: is Collector Crypt buying this card, for how much (USDC), and until when. */
  /** The admin's packs for filming (server showpack.ts): opened without the wallet or Collector Crypt. */
  show?: Record<string, number> | boolean;
  available?: boolean; amount?: number; until?: string; mint?: string; unsure?: boolean;
}
interface MkEvent { at: string; kind: "sold" | "bought" | "offer-in" | "offer-out" | "listed"; amount: number; currency: string; name: string; mint: string; front: string | null }
interface GiftRow { at: string; dir: "sent" | "received"; name: string; machine: string; count: number; total: number; memo: string; paid: boolean }
interface HistoryRow {
  at: string; machine: string; price: number; memo: string; state: "card" | "opening" | "unsure";
  mint?: string; name?: string; value?: number; tier?: Tier; front?: string | null;
}

// ---------------------------------------------------------------- the server

let room: Room | undefined;
const waiting: Record<string, (m: Reply) => void> = {};
let onStage: ((memo: string, stage: string) => void) | null = null;

export function bindCcPacks(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("cc:result", (m: Reply) => {
    const w = waiting[m?.kind ?? ""];
    if (w) { delete waiting[m.kind!]; w(m); }
  });
  r.onMessage("cc:stage", (m: { memo?: string; stage?: string }) => onStage?.(String(m?.memo ?? ""), String(m?.stage ?? "")));
  // Someone gifted this player a pack while they were online: say so, and count it.
  r.onMessage("cc:gifted", (m: { from?: string; count?: number }) => {
    const many = Number(m?.count) > 1;
    showToast(`${String(m?.from ?? "A trainer")} gifted you ${many ? `${Number(m.count)} packs` : "a pack"}! Open your Collector Crypt inbox to open ${many ? "them" : "it"}.`, 5000);
    void refreshOwned(true);
  });
}

function ask(kind: string, msg: object, timeoutMs = 30_000): Promise<Reply> {
  return new Promise((res) => {
    if (!room) return res({ error: "You're offline." });
    if (waiting[kind]) return res({ error: "One moment: the last request is still being answered." });
    waiting[kind] = res;
    room.send("cc:" + kind, msg);
    setTimeout(() => {
      if (waiting[kind] !== res) return;
      delete waiting[kind];
      res({ error: "The server did not answer. Try again." });
    }, timeoutMs);
  });
}

// ---------------------------------------------------------------- words and numbers

import { esc } from "./esc";
import { isAdmin } from "./commands";
// Money follows the currency, not the visitor's locale: "$50,00" reads as fifty thousand to many.
const usd = (n: number) => `$${(Number.isFinite(n) ? n : 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const usdc = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`;

const CATS: [string, string][] = [
  ["pokemon", "Pokémon"], ["onepiece", "One Piece"], ["dragonball", "Dragon Ball"], ["lorcana", "Lorcana"],
  ["riftbound", "Riftbound"], ["anime", "Anime"], ["sports", "Sports"], ["watches", "Watches"], ["other", "Other"],
];
const CAT_LABEL = Object.fromEntries(CATS) as Record<string, string>;

const TIER_COLOR: Record<Tier, string> = { common: "#a69c8c", uncommon: "#86b061", rare: "#6f9ed0", epic: "#b77fc4" };
const TIER_NAME: Record<Tier, string> = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic" };

/** "Elite Pokémon Gacha Pack" says nothing about price, and five machines share a price: the shelf
 *  leads with what is inside and what it costs ("Pokémon 50"), CC's name underneath. */
const label = (m: Machine) => `${CAT_LABEL[m.cat] ?? "Pack"} ${m.price.toLocaleString("en-US")}`;
const subLabel = (m: Machine) => m.name.replace(/\s*Gacha\s*Pack\s*$/i, "").replace(/\s*Pack\s*$/i, "").replace(/\s*Gacha\s*$/i, "");

const rangeOf = (m: Machine, t: Tier) => {
  const r = m.ranges[t];
  if (!r) return "";
  return t === "epic" ? `${usd0(r.start)}+` : `${usd0(r.start)}-${usd0(r.end)}`;
};
const pct = (p: number | undefined) => {
  if (typeof p !== "number" || !Number.isFinite(p)) return null;
  const v = p * 100;
  return `${v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)}%`;
};

const b64ToBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function bytesToB64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function provider(): any {
  const w = window as any;
  return w.phantom?.solana ?? w.solana ?? null;
}
const myWallet = (): string => {
  const p = provider();
  return String((window as any).PP_WALLET || p?.publicKey?.toString?.() || "");
};

// ---------------------------------------------------------------- the shop window

let machines: Machine[] = [];
let cat = "pokemon";
let selected = "";
let poolOf = "";
let poolCards: Card[] = [];
let poolPage = 0;
let poolMore = false;
let poolLoading = false;
let bal: { usdc?: number; sol?: number; error?: string } = {};
let win: HTMLElement | null = null;
let armed = false; // the Open button asks once more before the wallet does
type View = "gacha" | "collection" | "market" | "inbox";
let view: View = "gacha";
/** Packs waiting in this wallet's Collector Crypt account (gifts, or bought by card on CC), by machine. */
let owned: Record<string, number> = {};
/** Of those, the admin's packs for filming (they open here even where real packs are off). */
let showPacks: Record<string, number> = {};
const ownedTotal = () => Object.values(owned).reduce((a, b) => a + b, 0);
const NAV: [View, string][] = [["gacha", "Gacha"], ["collection", "Collection"], ["market", "Marketplace"], ["inbox", "Inbox"]];
let opening = false; // a pack (real or demo) is on the stage

const machineById = (id: string) => machines.find((m) => m.id === id);
/** A small sealed pack in the game's own style (no emoji): the picture of a pack in the Inbox. */
const miniPack = (cat?: string) => `<div class="pn-cc-hart pn-cc-minipack" data-cat="${esc(cat || "pokemon")}"><img class="ld" src="/favicon.png" alt=""></div>`;
const shelf = () => machines.filter((m) => m.cat === cat);
const realOn = () => !CC_REAL_OFF;

export async function showCcPacks() {
  win = openWindow(`<div class="pn-mart2 pn-cs pn-cc">
      <div class="pn-mart2-title"><span>Collector Crypt</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-cc-body">
        <nav class="pn-cc-nav" aria-label="Collector Crypt"></nav>
        <div class="pn-cc-view" data-v="gacha">
          <div class="pn-cs-tabs pn-cc-tabs"></div>
          <div class="pn-cc-main">
            <div class="pn-cc-left">
              <div class="pn-cc-machines"><div class="pn-cc-wait">Loading packs…</div></div>
              <div class="pn-cc-scroll pn-scroll">
                <div class="pn-cc-h">Top cards in this pack</div>
                <div class="pn-cc-pool"></div>
                <div class="pn-cc-poolfoot"></div>
              </div>
            </div>
            <aside class="pn-cc-panel"></aside>
          </div>
        </div>
        <div class="pn-cc-view pn-cc-alt" data-v="other" hidden></div>
      </div>
      <div class="pn-cs-bar pn-cc-bar"></div>
    </div>`, { onBgClick: true });
  view = "gacha";
  paintNav();
  paintBar();
  void refreshOwned();
  const r = await ask("machines", {});
  if (!win?.isConnected) return;
  if (r.error || !r.machines?.length) {
    win.querySelector(".pn-cc-machines")!.innerHTML = `<div class="pn-cc-wait">${esc(r.error || "No packs are available right now.")}</div>`;
    return;
  }
  machines = r.machines;
  if (!shelf().length) cat = machines[0].cat;
  if (!machineById(selected) || machineById(selected)!.cat !== cat) selected = shelf()[0]?.id ?? "";
  paint();
  refreshBalance();
  watchBalance();
}

/** Keep the USDC readout live while the window is open: every 30 s (each look costs two calls of the Solana plan), and at once when the tab comes back. */
let balTimer = 0;
function watchBalance() {
  if (balTimer) return;
  const tick = () => {
    if (!win?.isConnected) { window.clearInterval(balTimer); balTimer = 0; document.removeEventListener("visibilitychange", onVis); return; }
    if (!document.hidden) void refreshBalance();
  };
  const onVis = () => { if (!document.hidden) tick(); };
  balTimer = window.setInterval(tick, 30_000);
  document.addEventListener("visibilitychange", onVis);
}

function paint() {
  if (!win?.isConnected) return;
  paintTabs(); paintShelf(); paintPanel(); paintBar();
  if (poolOf !== selected) loadPool(true);
  else paintPool();
}

function paintTabs() {
  const present = CATS.filter(([k]) => machines.some((m) => m.cat === k));
  const el = win!.querySelector<HTMLElement>(".pn-cc-tabs")!;
  el.style.display = present.length > 1 ? "" : "none";
  el.innerHTML = present.map(([k, l]) => `<button class="pn-cs-tab${k === cat ? " active" : ""}" data-cat="${k}">${esc(l)}<span class="pn-cc-count">${machines.filter((m) => m.cat === k).length}</span></button>`).join("");
  el.querySelectorAll<HTMLButtonElement>("[data-cat]").forEach((b) => (b.onclick = () => {
    if (cat === b.dataset.cat) return;
    cat = b.dataset.cat!; selected = shelf()[0]?.id ?? ""; armed = false;
    win!.querySelector(".pn-cc-scroll")!.scrollTop = 0;
    paint();
  }));
}

/** The pack picker: one clean bar showing the chosen pack, a dropdown of the rest, and ‹ › to step through them. */
function paintShelf() {
  const el = win!.querySelector<HTMLElement>(".pn-cc-machines")!;
  const list = shelf();
  const i = Math.max(0, list.findIndex((m) => m.id === selected));
  const m = list[i];
  if (!m) { el.innerHTML = ""; return; }
  const flag = (x: Machine) => x.stock <= 0 ? `<span class="pn-cc-flag">Restocking</span>` : x.low ? `<span class="pn-cc-flag">Low stock</span>` : "";
  el.innerHTML = `<div class="pn-cc-pick">
      <button class="pn-cc-step" data-step="-1" title="Previous pack" ${i === 0 ? "disabled" : ""}>‹</button>
      <button class="pn-cc-sel" data-sel aria-haspopup="listbox" aria-expanded="false" data-cat="${esc(m.cat)}">
        <span class="pn-cc-mini" aria-hidden="true"></span>
        <span class="pn-cc-seltxt"><b>${esc(label(m))}</b><em>${esc(subLabel(m))}</em></span>
        ${flag(m)}
        <span class="pn-cc-tprice">${esc(usdc(m.price))}</span>
        <span class="pn-cc-chev" aria-hidden="true"></span>
      </button>
      <button class="pn-cc-step" data-step="1" title="Next pack" ${i === list.length - 1 ? "disabled" : ""}>›</button>
      <div class="pn-cc-menu" role="listbox" hidden>${list.map((x) => `<button class="pn-cc-opt${x.id === m.id ? " on" : ""}" role="option" data-m="${esc(x.id)}" data-cat="${esc(x.cat)}">
          <span class="pn-cc-mini" aria-hidden="true"></span>
          <span class="pn-cc-seltxt"><b>${esc(label(x))}</b><em>${esc(subLabel(x))}</em></span>
          ${flag(x)}
          <span class="pn-cc-oprice">${esc(usdc(x.price))}</span>
        </button>`).join("")}</div>
    </div>`;
  const sel = el.querySelector<HTMLButtonElement>("[data-sel]")!;
  const menu = el.querySelector<HTMLElement>(".pn-cc-menu")!;
  const close = () => { menu.hidden = true; sel.setAttribute("aria-expanded", "false"); document.removeEventListener("pointerdown", outside, true); };
  const outside = (e: Event) => { if (!el.contains(e.target as Node)) close(); };
  const choose = (id: string) => { close(); if (id !== selected) { selected = id; armed = false; paint(); } };
  sel.onclick = () => {
    if (!menu.hidden) { close(); return; }
    menu.hidden = false; sel.setAttribute("aria-expanded", "true");
    menu.querySelector<HTMLElement>(".on")?.scrollIntoView({ block: "nearest" });
    document.addEventListener("pointerdown", outside, true);
  };
  menu.onkeydown = sel.onkeydown = (e) => { if (e.key === "Escape" && !menu.hidden) { e.stopPropagation(); close(); sel.focus(); } };
  menu.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => (b.onclick = () => choose(b.dataset.m!)));
  el.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((b) => (b.onclick = () => {
    const n = list[i + Number(b.dataset.step)]; if (n) choose(n.id);
  }));
}

function paintPanel() {
  const el = win!.querySelector<HTMLElement>(".pn-cc-panel")!;
  const m = machineById(selected);
  if (!m) { el.innerHTML = ""; return; }
  const odds = TIERS.map((t) => {
    const p = m.odds[t] ?? 0;
    return p > 0 ? `<span style="flex:${p};background:${TIER_COLOR[t]}" title="${TIER_NAME[t]} ${pct(p)}"></span>` : "";
  }).join("");
  const rows = TIERS.filter((t) => (m.odds[t] ?? 0) > 0).map((t) => `<div class="pn-cc-orow">
      <i style="background:${TIER_COLOR[t]}"></i><b>${TIER_NAME[t]}</b><span>${pct(m.odds[t]) ?? ""}</span><em>${esc(rangeOf(m, t))}</em></div>`).join("");
  const can = m.stock > 0;
  const openLabel = !can ? "Restocking" : !realOn() ? "Real packs are off here" : armed ? `Pay ${usdc(m.price)}?` : "Open pack";
  el.innerHTML = `<div class="pn-cc-pack" data-cat="${esc(m.cat)}"><div class="pn-cc-packart"><img src="/favicon.png" alt=""><b>PokePlay</b><span>${esc(CAT_LABEL[m.cat] ?? "Pack")}</span></div></div>
    <div class="pn-cc-pname">${esc(label(m))}</div>
    <div class="pn-cc-psub">${esc(m.name)}</div>
    <div class="pn-cc-pprice"><b>${m.price.toLocaleString("en-US")}</b> USDC</div>
    ${m.low && can ? `<div class="pn-cc-hint">Low on commons: this machine may refuse to open right now. Nothing is charged if it does.</div>` : ""}
    <button class="pn-cs-get pn-cc-open${armed ? " armed" : ""}" data-open ${!can || !realOn() || opening ? "disabled" : ""}>${esc(openLabel)}</button>
    ${armed ? `<div class="pn-cc-hint">Click again, then approve the payment in your wallet. The card goes straight to your wallet.</div>` : ""}
    ${(owned[m.id] ?? 0) > 0 ? `<button class="pn-cs-get pn-cc-open pn-cc-mine" data-owned ${opening || !(realOn() || showPacks[m.id]) ? "disabled" : ""}>Open your pack · ${owned[m.id]} waiting</button>` : ""}
    <div class="pn-cc-links2"><button class="pn-cc-demo" data-demo ${opening ? "disabled" : ""}>Try a demo pack</button>${myWallet() && realOn() ? `<button class="pn-cc-demo" data-gift ${opening ? "disabled" : ""}>🎁 Gift this pack</button>` : ""}</div>
    <div class="pn-cc-odds"><div class="pn-cc-oh">Odds</div><div class="pn-cc-obar">${odds}</div>${rows}</div>
    <div class="pn-cc-fine">Instant buyback on Collector Crypt: <b>${m.buyback}%</b> of a card's insured value. ${m.stock.toLocaleString("en-US")} cards in this machine.</div>`;
  el.querySelector<HTMLButtonElement>("[data-open]")!.onclick = () => {
    if (!armed) { armed = true; paintPanel(); return; }
    armed = false; paintPanel(); openReal(m);
  };
  el.querySelector<HTMLButtonElement>("[data-demo]")!.onclick = () => { armed = false; paintPanel(); openDemo(m); };
  const mine = el.querySelector<HTMLButtonElement>("[data-owned]");
  if (mine) mine.onclick = () => { armed = false; paintPanel(); void openOwned(m); };
  const gift = el.querySelector<HTMLButtonElement>("[data-gift]");
  if (gift) gift.onclick = () => { armed = false; paintPanel(); showGift(m); };
}

// ---------------------------------------------------------------- the left menu

function paintNav() {
  const el = win?.querySelector<HTMLElement>(".pn-cc-nav");
  if (!el) return;
  const n = ownedTotal();
  el.innerHTML = NAV.map(([k, l]) => `<button class="pn-cc-navb${k === view ? " on" : ""}" data-view="${k}">${l}${k === "inbox" && n > 0 ? `<span class="pn-cc-navn" title="${n} pack${n === 1 ? "" : "s"} waiting">${n}</span>` : ""}</button>`).join("");
  el.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => (b.onclick = () => go(b.dataset.view as View)));
}

function go(v: View) {
  if (!win?.isConnected) return;
  view = v;
  paintNav();
  win.querySelector<HTMLElement>('[data-v="gacha"]')!.hidden = v !== "gacha";
  const other = win.querySelector<HTMLElement>('[data-v="other"]')!;
  other.hidden = v === "gacha";
  if (v === "gacha") { if (machines.length) paintPanel(); return; }
  other.innerHTML = "";
  if (v === "collection") void showCollection(other);
  else if (v === "market") showMarket(other);
  else void showInbox(other);
}

async function refreshOwned(fresh = false) {
  if (!myWallet()) return;
  const r = await ask("owned", { fresh });
  if (r.error || !r.owned) return;
  owned = r.owned;
  showPacks = r.show && typeof r.show === "object" ? r.show : {};
  if (!win?.isConnected) return;
  paintNav();
  if (view === "gacha" && machines.length && !opening) paintPanel();
}

const money = (n: number, cur?: string) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${cur || "USDC"}`;
/** A grid of cards (the pool's look) with a price or value under each; a click opens Card Details. */
function cardGrid(cards: Card[], listed: boolean): string {
  return cards.map((c, i) => `<div class="pn-cc-card" role="button" tabindex="0" data-i="${i}" style="--tier:${TIER_COLOR[c.tier]}" title="${esc(c.name)}">
      <div class="pn-cc-cart">${c.price && !listed ? `<span class="pn-cc-badge">Listed</span>` : c.mine ? `<span class="pn-cc-badge">Yours</span>` : ""}
        ${c.front ? `<img src="${esc(c.front)}" data-fb="${esc(c.frontFb ?? "")}" alt="" loading="lazy" decoding="async">` : ""}</div>
      <div class="pn-cc-cname">${esc(c.name)}</div>
      <div class="pn-cc-cmeta"><b>${listed && c.price ? esc(money(c.price, c.currency)) : usd(c.value)}</b><span>${esc(listed ? `Insured ${usd0(c.value)}` : c.price ? `Listed ${money(c.price, c.currency)}` : c.grade ?? "")}</span></div>
    </div>`).join("");
}
function wireGrid(el: HTMLElement, cards: Card[]) {
  wireFallbacks(el);
  el.querySelectorAll<HTMLElement>("[data-i]").forEach((d) => {
    const open = () => { const c = cards[Number(d.dataset.i)]; if (c) showCardDetails(c); };
    d.onclick = open;
    d.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
  });
}

/** Collection: the graded cards this wallet holds on Collector Crypt. */
async function showCollection(root: HTMLElement) {
  root.innerHTML = `<div class="pn-cc-vhead pn-cc-vmid"><b>Your collection</b><span class="pn-cc-vsub"></span></div>
    <div class="pn-cc-scroll pn-scroll"><div class="pn-cc-pool pn-cc-poolmid"></div><div class="pn-cc-poolfoot"><span>Loading your cards…</span></div></div>`;
  const cards: Card[] = [];
  let next = "", gone = 0;
  const grid = root.querySelector<HTMLElement>(".pn-cc-pool")!, foot = root.querySelector<HTMLElement>(".pn-cc-poolfoot")!;
  const load = async () => {
    foot.innerHTML = `<span>Loading your cards…</span>`;
    const r = await ask("collection", next ? { cursor: next } : {});
    if (!root.isConnected || view !== "collection") return;
    if (r.error) { foot.innerHTML = `<span>${esc(r.error)}</span>`; return; }
    const fresh = (r.cards ?? []).filter((c) => !soldMints.has(c.mint));
    gone += (r.cards ?? []).length - fresh.length; // sold a moment ago: Collector Crypt's list still has them
    cards.push(...fresh.map((c) => ({ ...c, own: true })));
    next = r.next ?? "";
    const total = Math.max(cards.length, (r.total ?? 0) - gone);
    root.querySelector(".pn-cc-vsub")!.textContent = total ? `${total.toLocaleString("en-US")} card${total === 1 ? "" : "s"}` : "";
    grid.innerHTML = cardGrid(cards, false);
    wireGrid(grid, cards);
    foot.innerHTML = !cards.length ? `<span>${myWallet() ? "No Collector Crypt cards in your wallet yet. Open a pack, or buy one on the Marketplace." : "Log in with your wallet to see your cards."}</span>`
      : next ? `<button class="pn-mart2-price" data-more>Show more cards</button>` : "";
    const more = foot.querySelector<HTMLButtonElement>("[data-more]");
    if (more) more.onclick = () => void load();
  };
  await load();
}

/** Marketplace: Pokémon cards listed for sale on Collector Crypt. */
let mkQ = "", mkSort = "new";
function showMarket(root: HTMLElement) {
  root.innerHTML = `<div class="pn-cc-vhead"><b>Marketplace</b><span class="pn-cc-vsub"></span>
      <input class="pn-cc-in pn-cc-search" type="search" placeholder="Search cards…" maxlength="60" value="${esc(mkQ)}">
      <select class="pn-cc-in pn-cc-sort">${[["new", "Newest"], ["cheap", "Price: low to high"], ["dear", "Price: high to low"], ["value", "Insured value"]].map(([k, l]) => `<option value="${k}"${k === mkSort ? " selected" : ""}>${l}</option>`).join("")}</select>
    </div>
    <div class="pn-cc-scroll pn-scroll"><div class="pn-cc-pool"></div><div class="pn-cc-poolfoot"></div></div>`;
  let cards: Card[] = [], next = "", run = 0;
  const grid = root.querySelector<HTMLElement>(".pn-cc-pool")!, foot = root.querySelector<HTMLElement>(".pn-cc-poolfoot")!;
  const load = async (reset: boolean) => {
    const mine = ++run;
    if (reset) { cards = []; next = ""; grid.innerHTML = ""; }
    foot.innerHTML = `<span>Loading cards…</span>`;
    const r = await ask("market", { q: mkQ, sort: mkSort, ...(next ? { cursor: next } : {}) });
    if (!root.isConnected || view !== "market" || mine !== run) return;
    if (r.error) { foot.innerHTML = `<span>${esc(r.error)}</span>`; return; }
    cards.push(...(r.cards ?? []));
    next = r.next ?? "";
    root.querySelector(".pn-cc-vsub")!.textContent = r.total ? `${r.total.toLocaleString("en-US")} for sale` : "";
    grid.innerHTML = cardGrid(cards, true);
    wireGrid(grid, cards);
    foot.innerHTML = !cards.length ? `<span>No cards match.</span>` : next ? `<button class="pn-mart2-price" data-more>Show more cards</button>` : "";
    const more = foot.querySelector<HTMLButtonElement>("[data-more]");
    if (more) more.onclick = () => void load(false);
  };
  const search = root.querySelector<HTMLInputElement>(".pn-cc-search")!;
  let timer = 0;
  search.oninput = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { mkQ = search.value.trim(); void load(true); }, 450); };
  search.onkeydown = (e) => e.stopPropagation(); // typing a card's name must not walk the trainer
  root.querySelector<HTMLSelectElement>(".pn-cc-sort")!.onchange = (e) => { mkSort = (e.target as HTMLSelectElement).value; void load(true); };
  void load(true);
}

const EVENT_TEXT: Record<MkEvent["kind"], string> = { sold: "You sold a card", bought: "You bought a card", "offer-in": "Offer on your card", "offer-out": "You made an offer", listed: "You listed a card" };
const EVENT_COLOR: Record<MkEvent["kind"], string> = { sold: "#86b061", bought: "#6f9ed0", "offer-in": "#e79a00", "offer-out": "#b77fc4", listed: "#a69c8c" };
/** Inbox: packs waiting to be opened, gifts received and sent, and sales and offers on the player's cards. */
async function showInbox(root: HTMLElement) {
  root.innerHTML = `<div class="pn-cc-vhead pn-cc-vmid"><b>Inbox</b></div><div class="pn-cc-scroll pn-scroll"><div class="pn-cc-inbox"><div class="pn-cc-wait">Loading…</div></div></div>`;
  const [h, act] = await Promise.all([ask("history", {}), ask("activity", {}), refreshOwned(true)]);
  if (!root.isConnected || view !== "inbox") return;
  const box = root.querySelector<HTMLElement>(".pn-cc-inbox")!;
  const when = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); };
  const waiting = Object.entries(owned).map(([id, n]) => ({ m: machineById(id), n })).filter((x): x is { m: Machine; n: number } => !!x.m);
  const gifts = h.gifts ?? [];
  const events = act.events ?? [];
  const sec = (title: string, body: string) => `<div class="pn-cc-h">${title}</div>${body}`;
  box.innerHTML =
    sec("Packs waiting for you", waiting.length ? waiting.map(({ m, n }) => `<div class="pn-cc-hrow" style="--tier:#86b061">
        ${miniPack(m.cat)}
        <div class="pn-cc-htxt"><b>${n} × ${esc(label(m))}</b><em>${esc(m.name)}</em></div>
        <div class="pn-cc-hval"><button class="pn-mart2-price" data-open="${esc(m.id)}" ${realOn() || showPacks[m.id] ? "" : "disabled"}>Open</button></div>
      </div>`).join("") : `<div class="pn-cc-empty">No packs waiting. A pack someone gifts you shows up here.</div>`) +
    sec("Gifts", gifts.length ? gifts.map((g) => `<div class="pn-cc-hrow${g.paid ? "" : " pend"}" style="--tier:${g.dir === "received" ? "#86b061" : "#6f9ed0"}">
        ${miniPack(machines.find((x) => x.name === g.machine)?.cat)}
        <div class="pn-cc-htxt"><b>${g.dir === "received" ? `${esc(g.name)} gifted you` : `You gifted ${esc(g.name)}`} ${g.count} × ${esc(g.machine)}</b>
          <em>${esc(when(g.at))}${g.paid ? "" : ` · payment not confirmed. If your wallet shows it, tell a moderator this code: <code>${esc(g.memo)}</code>`}</em></div>
        <div class="pn-cc-hval"><b>${esc(usdc(g.total))}</b></div>
      </div>`).join("") : `<div class="pn-cc-empty">No gifts yet. Use “Gift this pack” on any pack to send one to a friend.</div>`) +
    sec("Sales and offers", events.length ? events.map((e, i) => `<div class="pn-cc-hrow" role="button" tabindex="0" data-ev="${i}" style="--tier:${EVENT_COLOR[e.kind]}">
        <div class="pn-cc-hart">${e.front ? `<img src="${esc(e.front)}" alt="" loading="lazy">` : ""}</div>
        <div class="pn-cc-htxt"><b>${EVENT_TEXT[e.kind]}</b><em>${esc(e.name)}</em><em>${esc(when(e.at))}</em></div>
        <div class="pn-cc-hval"><b>${e.amount > 0 ? esc(money(e.amount, e.currency)) : ""}</b></div>
      </div>`).join("") : `<div class="pn-cc-empty">${esc(act.error || "Nothing yet. Sales of your cards and offers on them will show up here.")}</div>`);
  box.querySelectorAll<HTMLElement>("[data-ev]").forEach((row) => {
    const e = events[Number(row.dataset.ev)];
    const open = () => { if (e?.mint) window.open(`https://collectorcrypt.com/assets/solana/${encodeURIComponent(e.mint)}`, "_blank", "noopener"); };
    row.onclick = open;
    row.onkeydown = (k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); open(); } };
  });
  box.querySelectorAll<HTMLButtonElement>("[data-open]").forEach((b) => (b.onclick = () => {
    const m = machineById(b.dataset.open!);
    if (!m) return;
    cat = m.cat; selected = m.id; go("gacha"); paint();
    void openOwned(m);
  }));
}

// An admin opens a pack for filming from the keyboard: 5, while the Inbox is showing (the owner,
// 2026-12-31). Only a pack for filming, never a real one, and never while typing.
window.addEventListener("keydown", (e) => {
  if (e.key !== "5" || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  if (!win?.isConnected || view !== "inbox" || opening || !isAdmin()) return;
  if (document.querySelector(".pn-req-ov")) return; // a request is showing: the key is its answer (requests.ts)
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
  const m = Object.keys(showPacks).map(machineById).find((x): x is Machine => !!x);
  if (!m) return;
  e.preventDefault(); e.stopPropagation();
  cat = m.cat; selected = m.id; go("gacha"); paint();
  void openOwned(m);
}, true);

// ---------------------------------------------------------------- gifting

/** Gift packs to another trainer: their name, how many, a review, then the wallet. Collector Crypt
 *  takes the USDC from this wallet and the packs wait in the friend's account. */
function showGift(m: Machine, prefillName = "") {
  document.querySelector(".pn-cc-gcd")?.remove();
  const el = document.createElement("div");
  el.className = "pn-cc-cd pn-cc-gcd";
  el.innerHTML = `<div class="pn-cc-cdwin pn-cc-giftwin pn-mart2" role="dialog" aria-modal="true" aria-label="Gift packs">
      <div class="pn-mart2-title"><span>Gift Packs</span><button class="pn-mart2-close" data-x title="Close"></button></div>
      <div class="pn-cc-gift"></div>
    </div>`;
  let busy = false;
  const close = () => { if (busy) return; el.remove(); window.removeEventListener("keydown", onKey, true); };
  const onKey = (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); close(); } };
  window.addEventListener("keydown", onKey, true);
  el.onclick = (e) => { if (e.target === el) close(); };
  el.querySelector<HTMLButtonElement>("[data-x]")!.onclick = close;
  document.body.appendChild(el);
  const box = el.querySelector<HTMLElement>(".pn-cc-gift")!;
  let name = prefillName.trim().slice(0, 40), count = 1;
  const total = () => Math.round(m.price * count * 100) / 100;

  const form = (error = "") => {
    box.innerHTML = `<div class="pn-cc-grow"><span>Pack</span><b>${esc(label(m))} <em>${esc(usdc(m.price))} each</em></b></div>
      <label class="pn-cc-grow"><span>Trainer name</span><input class="pn-cc-in" data-name maxlength="40" autocomplete="off" spellcheck="false" placeholder="Who is it for?" value="${esc(name)}"></label>
      <label class="pn-cc-grow"><span>Number of packs</span><input class="pn-cc-in" data-count type="number" min="1" max="20" step="1" value="${count}"></label>
      <div class="pn-cc-grow pn-cc-gtotal"><span>Total</span><b data-total>${esc(usdc(total()))}</b></div>
      ${error ? `<p class="pn-cc-sfail">${esc(error)}</p>` : ""}
      <p class="pn-cc-fine">Gifts are paid in USDC from your wallet and are final.</p>
      <button class="pn-cs-get pn-cc-open" data-go>Review gift</button>`;
    const nameIn = box.querySelector<HTMLInputElement>("[data-name]")!, countIn = box.querySelector<HTMLInputElement>("[data-count]")!;
    nameIn.oninput = () => { name = nameIn.value.trim(); };
    countIn.oninput = () => { count = Math.max(1, Math.min(20, Math.floor(Number(countIn.value) || 1))); box.querySelector("[data-total]")!.textContent = usdc(total()); };
    box.querySelector<HTMLButtonElement>("[data-go]")!.onclick = () => {
      if (!name) return form("Type the trainer's name.");
      if (bal.usdc !== undefined && bal.usdc < total()) return form(`This gift costs ${usdc(total())}. Your wallet has ${usdc(bal.usdc)}.`);
      review();
    };
    if (!name) nameIn.focus();
  };

  const review = () => {
    box.innerHTML = `<p class="pn-cc-greview">Gift <b>${count} × ${esc(label(m))}</b> to <b>${esc(name)}</b> for <b>${esc(usdc(total()))}</b>?</p>
      <p class="pn-cc-fine">This can't be undone. You'll approve the payment in your wallet next.</p>
      <p class="pn-cc-snote" data-note></p>
      <div class="pn-cc-ract"><button class="pn-cs-get" data-pay>Pay ${esc(usdc(total()))}</button><button class="pn-cc-sbtn" data-back>Back</button></div>`;
    const note = (t: string) => { const n = box.querySelector<HTMLElement>("[data-note]"); if (n) n.textContent = t; };
    box.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => { if (!busy) form(); };
    box.querySelector<HTMLButtonElement>("[data-pay]")!.onclick = async () => {
      if (busy) return;
      const wallet = myWallet(), p = provider();
      if (!wallet || !p?.signTransaction) return form("Your wallet can't approve this payment. Log in with Phantom to gift packs.");
      busy = true;
      box.querySelectorAll("button").forEach((b) => ((b as HTMLButtonElement).disabled = true));
      const fail = (t: string) => { busy = false; form(t); };
      note("Preparing the gift…");
      const r = await ask("gift", { name, id: m.id, count });
      if (r.error || !r.memo || !r.tx) return fail(r.error || "Collector Crypt didn't prepare the gift. Nothing was charged.");
      if (r.toName) name = r.toName;
      let tx: VersionedTransaction, bad: string | null;
      try { const raw = b64ToBytes(r.tx); bad = checkGift(parseTx(raw), wallet, total(), r.memo); tx = VersionedTransaction.deserialize(raw); }
      catch { return fail("Collector Crypt sent a payment this game can't read, so it wasn't signed. Nothing was charged."); }
      if (bad || Math.round((r.total ?? 0) * 100) !== Math.round(total() * 100)) return fail(`This gift wasn't sent to your wallet, because ${bad ?? "its price changed"}. Nothing was charged.`);
      note("Approve the payment in your wallet…");
      let signed: VersionedTransaction;
      try { signed = await p.signTransaction(tx); } catch { return fail("Payment cancelled. Nothing was charged."); }
      note("Sending your gift…");
      const done = await ask("giftsubmit", { memo: r.memo, tx: bytesToB64(signed.serialize()) }, 120_000);
      busy = false;
      void refreshBalance(true);
      if (!done.ok) return form(done.error || "Something went wrong.");
      box.innerHTML = `<div class="pn-cc-gdone">${miniPack(m.cat)}</div>
        <p class="pn-cc-greview">You gifted <b>${count} × ${esc(label(m))}</b> to <b>${esc(name)}</b>.</p>
        <p class="pn-cc-fine">${done.confirmed ? "The packs are waiting in their Inbox." : "The payment went through. Collector Crypt is adding the packs to their account; it can take a minute."}</p>
        <div class="pn-cc-ract"><button class="pn-cs-get" data-done>Done</button></div>`;
      box.querySelector<HTMLButtonElement>("[data-done]")!.onclick = close;
    };
  };
  form();
}

// ---------------------------------------------------------------- tournament pack prizes (Dev Panel)

/** The packs on sale, for the Dev Panel's 🃏 Pack Prizes tab to pick the prize pack from. */
export async function packChoices(): Promise<{ list?: { id: string; label: string; price: number }[]; error?: string }> {
  if (!machines.length) {
    const r = await ask("machines", {});
    if (r.error || !r.machines?.length) return { error: r.error || "No packs are available right now." };
    machines = r.machines;
  }
  return { list: machines.map((m) => ({ id: m.id, label: label(m), price: m.price })) };
}

/** Dev Panel → Pack Prizes: the ordinary gift dialog, with the winner and the prize pack filled in.
 *  The admin still reviews it and approves the USDC in their own wallet; the server marks the prize
 *  gifted once Collector Crypt takes the payment (WorldRoom cc:giftsubmit, packprizes.ts). */
export async function giftPackTo(name: string, id: string): Promise<string | null> {
  const r = await packChoices();
  if (r.error) return r.error;
  const m = machineById(id);
  if (!m) return "That pack isn't on sale right now. Pick another prize pack.";
  if (!realOn()) return "Real packs are off on this server, so a gift can't be paid here.";
  showGift(m, name);
  return null;
}

function paintBar() {
  const el = win?.querySelector<HTMLElement>(".pn-cc-bar");
  if (!el) return;
  const wallet = myWallet();
  const u = !wallet ? "log in" : bal.error ? "—" : bal.usdc === undefined ? "…" : bal.usdc.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  el.innerHTML = `<div class="pn-cs-bal"><span class="pn-cs-pill pn-cc-usdc">$ USDC</span><span class="pn-cs-num">${esc(u)}</span></div>
    ${wallet ? `<button class="pn-cc-histbtn" data-hist title="Every real pack you've opened">My packs</button>` : ""}
    ${realOn() ? "" : `<div class="pn-cc-note"><b>Real packs are off</b> on this test server. Demo packs work.</div>`}`;
  const h = el.querySelector<HTMLButtonElement>("[data-hist]");
  if (h) h.onclick = () => void showHistory();
}

/** "My packs": every real pack this wallet opened, newest first, from the server's record. */
async function showHistory() {
  document.querySelector(".pn-cc-hcd")?.remove();
  const el = document.createElement("div");
  el.className = "pn-cc-cd pn-cc-hcd"; // a card opened from it stacks on top; it stays underneath
  el.innerHTML = `<div class="pn-cc-cdwin pn-cc-histwin pn-mart2" role="dialog" aria-modal="true" aria-label="My packs">
      <div class="pn-mart2-title"><span>My Packs</span><button class="pn-mart2-close" data-x title="Close"></button></div>
      <div class="pn-cc-hist pn-scroll"><div class="pn-cc-wait">Loading your packs…</div></div>
    </div>`;
  const close = () => { el.remove(); window.removeEventListener("keydown", onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".pn-cc-cdwin:not(.pn-cc-histwin)")) { e.stopPropagation(); e.preventDefault(); close(); } };
  window.addEventListener("keydown", onKey, true);
  el.onclick = (e) => { if (e.target === el) close(); };
  el.querySelector<HTMLButtonElement>("[data-x]")!.onclick = close;
  document.body.appendChild(el);
  const r = await ask("history", {});
  const list = el.querySelector<HTMLElement>(".pn-cc-hist")!;
  if (!el.isConnected) return;
  const rows = r.rows ?? [];
  if (r.error || !rows.length) {
    list.innerHTML = `<div class="pn-cc-wait">${esc(r.error || "No packs yet. The real packs you open show up here, with a link to each card.")}</div>`;
    return;
  }
  const when = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); };
  const total = rows.reduce((a, x) => a + (x.state === "card" ? x.value ?? 0 : 0), 0);
  const spent = rows.reduce((a, x) => a + x.price, 0);
  list.innerHTML = `<div class="pn-cc-histsum"><span>${rows.length} pack${rows.length === 1 ? "" : "s"}</span><span>Paid <b>${esc(usdc(spent))}</b></span><span>Cards worth <b>${esc(usd(total))}</b></span></div>` +
    rows.map((x, i) => {
      const t = (x.tier && TIERS.includes(x.tier) ? x.tier : "common") as Tier;
      if (x.state === "card") return `<div class="pn-cc-hrow" role="button" tabindex="0" data-i="${i}" style="--tier:${TIER_COLOR[t]}">
          <div class="pn-cc-hart">${x.front ? `<img src="${esc(x.front)}" alt="" loading="lazy">` : ""}</div>
          <div class="pn-cc-htxt"><b>${esc(x.name)}</b><em>${esc(x.machine)} · ${esc(when(x.at))}</em></div>
          <div class="pn-cc-hval"><b>${esc(usd(x.value ?? 0))}</b><span style="color:${TIER_COLOR[t]}">${TIER_NAME[t]}</span></div>
        </div>`;
      return `<div class="pn-cc-hrow pend">
          <div class="pn-cc-hart"></div>
          <div class="pn-cc-htxt"><b>${x.state === "opening" ? "Paid, card still on its way" : "Payment not confirmed"}</b><em>${esc(x.machine)} · ${esc(when(x.at))}</em>
            <em>${x.state === "opening" ? "It will arrive in your wallet." : "If your wallet shows the payment, tell a moderator this code."} Code: <code>${esc(x.memo)}</code></em></div>
          <div class="pn-cc-hval"><b>${esc(usdc(x.price))}</b></div>
        </div>`;
    }).join("");
  list.querySelectorAll<HTMLElement>("[data-i]").forEach((row) => {
    const x = rows[Number(row.dataset.i)];
    const open = () => showCardDetails({ mint: x.mint ?? "", name: x.name ?? "Your card", grade: null, year: null, category: null, value: x.value ?? 0,
      tier: (x.tier && TIERS.includes(x.tier) ? x.tier : "common") as Tier, front: x.front ?? null, back: null, frontFb: null, backFb: null });
    row.onclick = open;
    row.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
  });
}

async function refreshBalance(fresh = false) {
  if (!myWallet()) return paintBar();
  const r = await ask("wallet", { fresh });
  bal = r.error ? { error: r.error } : { usdc: r.usdc, sol: r.sol };
  paintBar();
}

async function loadPool(reset: boolean) {
  if (!win?.isConnected) return;
  if (reset) { poolOf = selected; poolCards = []; poolPage = 0; poolMore = true; }
  // One page at a time. A switch while a page loads is picked up when that page comes back.
  if (poolLoading || !poolMore) { paintPool(); return; }
  const id = poolOf;
  poolLoading = true; paintPool();
  const r = await ask("pool", { id, page: poolPage + 1 });
  poolLoading = false;
  if (id !== poolOf) { loadPool(false); return; } // the player moved on: load the new pack's cards now
  if (!r.error) { poolCards.push(...(r.cards ?? [])); poolPage++; poolMore = !!r.hasMore && poolPage < 20; }
  else poolMore = false;
  paintPool(r.error);
}

/** "PSA 10", "CGC 8", "BGS 9.5": the company and the number, as gacha.family showed it. */
function shortGrade(c: Card): string {
  const raw = c.info?.gradeText ?? c.grade ?? "";
  const n = /(\d+(?:\.\d+)?)\s*$/.exec(raw)?.[1];
  const co = c.info?.company ?? /^[A-Z]{2,5}\b/.exec(c.grade ?? "")?.[0] ?? "";
  return n ? `${co} ${n}`.trim() : raw;
}

function paintPool(error?: string) {
  if (!win?.isConnected) return;
  const el = win.querySelector<HTMLElement>(".pn-cc-pool")!;
  el.innerHTML = poolCards.map((c, i) => `<div class="pn-cc-card" role="button" tabindex="0" data-i="${i}" style="--tier:${TIER_COLOR[c.tier]}" title="${esc(c.name)}">
      <div class="pn-cc-cart">${i === 0 ? `<span class="pn-cc-badge">Top</span>` : c.tier === "epic" ? `<span class="pn-cc-badge">Epic</span>` : ""}
        ${c.front ? `<img src="${esc(c.front)}" data-fb="${esc(c.frontFb ?? "")}" alt="" loading="lazy" decoding="async">` : ""}</div>
      <div class="pn-cc-cname">${esc(c.name)}</div>
      <div class="pn-cc-cmeta"><b>${usd(c.value)}</b><span>${esc(shortGrade(c))}</span></div>
    </div>`).join("") + (poolLoading ? Array.from({ length: 4 }, () => `<div class="pn-cc-card skel"></div>`).join("") : "");
  wireFallbacks(el);
  el.querySelectorAll<HTMLElement>("[data-i]").forEach((d) => {
    const go = () => { const c = poolCards[Number(d.dataset.i)]; if (c) showCardDetails(c); };
    d.onclick = go;
    d.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
  });
  const foot = win.querySelector<HTMLElement>(".pn-cc-poolfoot")!;
  foot.innerHTML = error ? `<span>${esc(error)}</span>` : poolMore && !poolLoading && poolCards.length ? `<button class="pn-mart2-price" data-more>Show more cards</button>` : !poolMore && poolCards.length ? `<span>That's the top of the pool.</span>` : "";
  const more = foot.querySelector<HTMLButtonElement>("[data-more]");
  if (more) more.onclick = () => loadPool(false);
}

/** Show the CDN copy if the resized one fails, and hide an image that fails both. */
function wireFallbacks(el: HTMLElement) {
  el.querySelectorAll<HTMLImageElement>("img[data-fb]").forEach((img) => {
    img.onerror = () => {
      const fb = img.dataset.fb;
      if (fb && img.src !== fb) { img.src = fb; img.dataset.fb = ""; } else { img.style.visibility = "hidden"; img.classList.add("ld"); }
    };
  });
}

/** Download a picture ahead of time (once per address), trying its backup copy if it fails, so the
 *  reveal can show it the moment it is needed. Resolves with the address that worked, or null. */
const warmed = new Map<string, Promise<string | null>>();
function warm(src: string | null, fb: string | null): Promise<string | null> {
  if (!src) return Promise.resolve(null);
  let p = warmed.get(src);
  if (!p) {
    const one = (u: string) => new Promise<boolean>((res) => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = u; });
    p = one(src).then(async (ok) => ok ? src : fb && fb !== src && await one(fb) ? fb : null);
    warmed.set(src, p);
    if (warmed.size > 200) warmed.delete(warmed.keys().next().value!);
  }
  return p;
}
const warmCard = (c: Card) => Promise.all([warm(c.back, c.backFb), warm(c.front, c.frontFb)]);

// A soft sheen in an empty picture slot until its picture arrives (or gives up): see .ld in ui.css.
document.addEventListener("load", (e) => { if (e.target instanceof HTMLImageElement) e.target.classList.add("ld"); }, true);
document.addEventListener("error", (e) => { const t = e.target; if (t instanceof HTMLImageElement && !t.dataset.fb) t.classList.add("ld"); }, true);

// ---------------------------------------------------------------- card details

/**
 * Card Details, as on the Robinhood gacha (and Collector Crypt's own modal): slab faces with a
 * front/back rail on the left, name and insured value on the right, then Grading / Vault /
 * Collector Crypt sections. Rows only appear when CC sent a real value.
 */
function showCardDetails(c: Card) {
  document.querySelector(".pn-cc-cd:not(.pn-cc-hcd)")?.remove();
  const inf = c.info;
  const faces = [
    { url: c.front, fb: c.frontFb, label: "Front" },
    { url: c.back, fb: c.backFb, label: "Back" },
  ].filter((f) => f.url);
  const row = (k: string, v: unknown) => v === null || v === undefined || v === "" ? "" : `<div class="pn-cc-cdrow"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  const num = (n: number | null | undefined) => (n === null || n === undefined ? null : n.toLocaleString("en-US"));
  const section = (title: string, rows: string, open: boolean) => rows.trim() ? `<details class="pn-cc-cdsec"${open ? " open" : ""}><summary>${esc(title)}</summary><div>${rows}</div></details>` : "";
  const short = c.mint ? `${c.mint.slice(0, 4)}…${c.mint.slice(-4)}` : "";
  const el = document.createElement("div");
  el.className = "pn-cc-cd";
  el.innerHTML = `<div class="pn-cc-cdwin pn-mart2" role="dialog" aria-modal="true" aria-label="Card details" style="--tier:${TIER_COLOR[c.tier]}">
      <div class="pn-mart2-title"><span>Card Details</span><button class="pn-mart2-close" data-x title="Close"></button></div>
      <div class="pn-cc-cdbody">
        <div class="pn-cc-cdmedia">
          ${faces.length > 1 ? `<div class="pn-cc-cdthumbs">${faces.map((f, i) => `<button class="pn-cc-cdthumb${i === 0 ? " on" : ""}" data-face="${i}" title="${f.label}"><img src="${esc(f.url)}" data-fb="${esc(f.fb ?? "")}" alt=""><span>${f.label}</span></button>`).join("")}</div>` : ""}
          <div class="pn-cc-cdhero">${faces[0] ? `<img src="${esc(faces[0].url)}" data-fb="${esc(faces[0].fb ?? "")}" alt="${esc(c.name)}">` : `<div class="pn-cc-blank">No image</div>`}</div>
        </div>
        <div class="pn-cc-cdinfo">
          <div class="pn-cc-cdauth">✔ Guaranteed Authenticity</div>
          <div class="pn-cc-rtier">${TIER_NAME[c.tier]}</div>
          <h3 class="pn-cc-cdname">${esc(c.name)}</h3>
          ${inf?.fullName ? `<div class="pn-cc-cdfull">${esc(inf.fullName)}</div>` : ""}
          <div class="pn-cc-cdval"><span>Insured value</span><b>${usd(c.value)}</b></div>
          ${c.price ? `<div class="pn-cc-cdval pn-cc-cdprice"><span>${c.mine ? "Your asking price" : "For sale"}${c.listedOn === "ME" ? " on Magic Eden" : ""}</span><b>${esc(money(c.price, c.currency))}</b></div>` : ""}
          ${section("Grading", row("Grading company", inf?.company) + row("Grading ID", inf?.cert) + row("Grade", inf?.gradeText ?? c.grade) + row("Grade population", num(inf?.pop)) + row("Total population", num(inf?.totalPop)) + row("Parallel", inf?.parallel) + row("Year", c.year) + row("Category", c.category), true)}
          ${section("Vault", row("Vault", inf?.vault) + row("Vault ID", inf?.vaultId) + row("Location", inf?.location), false)}
          ${section("Collector Crypt", row("Blockchain", "Solana") + (c.mint ? `<div class="pn-cc-cdrow"><span>Mint</span><b>${esc(short)} <button class="pn-cc-cdcopy" data-copy title="Copy mint">Copy</button></b></div>` : ""), false)}
          ${c.own && !c.price && c.mint ? `<div class="pn-cc-cdsell" data-sellslot hidden></div>` : ""}
          ${c.mint ? `<a class="pn-cs-get pn-cc-cdlink" href="https://collectorcrypt.com/assets/solana/${encodeURIComponent(c.mint)}" target="_blank" rel="noopener">${c.own ? (c.price ? "Change or cancel your listing on Collector Crypt ↗" : "List it for sale on Collector Crypt ↗") : c.price ? "Buy or make an offer on Collector Crypt ↗" : "View on Collector Crypt ↗"}</a>` : ""}
        </div>
      </div>
    </div>`;
  const close = () => { el.remove(); window.removeEventListener("keydown", onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); } else if (!(e.target instanceof HTMLInputElement)) e.stopPropagation(); };
  window.addEventListener("keydown", onKey, true);
  el.onclick = (e) => { if (e.target === el) close(); };
  el.querySelector<HTMLButtonElement>("[data-x]")!.onclick = close;
  el.querySelectorAll<HTMLButtonElement>("[data-face]").forEach((b) => (b.onclick = () => {
    const f = faces[Number(b.dataset.face)]; if (!f) return;
    el.querySelectorAll(".pn-cc-cdthumb").forEach((t) => t.classList.toggle("on", t === b));
    const hero = el.querySelector<HTMLElement>(".pn-cc-cdhero")!;
    hero.innerHTML = `<img src="${esc(f.url)}" data-fb="${esc(f.fb ?? "")}" alt="${esc(c.name)}">`;
    wireFallbacks(hero);
  }));
  const copy = el.querySelector<HTMLButtonElement>("[data-copy]");
  if (copy) copy.onclick = () => { void navigator.clipboard?.writeText(c.mint).then(() => { copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), 1400); }); };
  wireFallbacks(el);
  document.body.appendChild(el);
  // Their own card, not listed: if Collector Crypt is still buying it back, offer that here.
  const slot = el.querySelector<HTMLElement>("[data-sellslot]");
  if (slot && !soldMints.has(c.mint)) void ask("sellquote", { mint: c.mint }).then((q) => {
    if (!el.isConnected || !q.available || !q.amount) return;
    const left = timeLeft(q.until);
    slot.hidden = false;
    slot.innerHTML = `<button class="pn-cc-cdsellbtn" data-sellnow><span><small>Instant buyback</small>${left ? `<em>Offer ends in ${esc(left)}</em>` : ""}</span><b>${usd(q.amount)}</b></button>`;
    slot.querySelector<HTMLButtonElement>("[data-sellnow]")!.onclick = () => showSell(c, () => {
      soldMints.add(c.mint);
      close();
      if (view === "collection") go("collection");
    });
  });
}

// ---------------------------------------------------------------- instant buyback

/** Cards sold back this session: Collector Crypt's list can take a moment to drop one. */
const soldMints = new Set<string>();

/** "2 days 4 hours", "3 hours", "20 minutes": how long an offer still stands. */
function timeLeft(until: string | undefined): string {
  const ms = until ? Date.parse(until) - Date.now() : NaN;
  if (!(ms > 0)) return "";
  const h = Math.floor(ms / 3_600_000), d = Math.floor(h / 24);
  const n = (v: number, w: string) => `${v} ${w}${v === 1 ? "" : "s"}`;
  if (d >= 1) return h % 24 ? `${n(d, "day")} ${n(h % 24, "hour")}` : n(d, "day");
  if (h >= 1) return n(h, "hour");
  return n(Math.max(1, Math.floor(ms / 60_000)), "minute");
}

/** Sell a card straight back to Collector Crypt. One transaction, built by Collector Crypt and
 *  checked here before the wallet is asked: the card leaves and the USDC arrives together. */
function showSell(c: Card, onSold?: () => void) {
  document.querySelector(".pn-cc-scd")?.remove();
  const el = document.createElement("div");
  el.className = "pn-cc-cd pn-cc-scd";
  el.innerHTML = `<div class="pn-cc-cdwin pn-cc-giftwin pn-mart2" role="dialog" aria-modal="true" aria-label="Instant buyback">
      <div class="pn-mart2-title"><span>Instant Buyback</span><button class="pn-mart2-close" data-x title="Close"></button></div>
      <div class="pn-cc-gift pn-cc-sell"></div>
    </div>`;
  let busy = false;
  const close = () => { if (busy) return; el.remove(); window.removeEventListener("keydown", onKey, true); };
  const onKey = (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); close(); } };
  window.addEventListener("keydown", onKey, true);
  el.onclick = (e) => { if (e.target === el) close(); };
  el.querySelector<HTMLButtonElement>("[data-x]")!.onclick = close;
  document.body.appendChild(el);
  const box = el.querySelector<HTMLElement>(".pn-cc-sell")!;
  const head = `<div class="pn-cc-shead">${c.front ? `<img src="${esc(c.front)}" data-fb="${esc(c.frontFb ?? "")}" alt="">` : ""}
      <div><b>${esc(c.name)}</b><span>${esc([c.grade, c.year].filter(Boolean).join(" · "))}</span></div></div>`;
  const plain = (html: string, button = "Close") => {
    box.innerHTML = `${head}${html}<div class="pn-cc-ract"><button class="pn-cc-sbtn" data-close>${button}</button></div>`;
    wireFallbacks(box);
    box.querySelector<HTMLButtonElement>("[data-close]")!.onclick = close;
  };
  const waiting = (text: string) => { box.innerHTML = `${head}<p class="pn-cc-snote pn-cc-swait">${esc(text)}</p>`; wireFallbacks(box); };

  const offer = (amount: number, until: string | undefined, error = "") => {
    const left = timeLeft(until);
    const share = c.value > 0 ? Math.round((amount / c.value) * 100) : 0;
    box.innerHTML = `${head}
      <div class="pn-cc-grow pn-cc-srow"><span>Insured value</span><b>${usd(c.value)}</b></div>
      <div class="pn-cc-grow pn-cc-srow pn-cc-sget"><span>You receive${share ? ` · ${share}%` : ""}</span><b>${usd(amount)} <em>USDC</em></b></div>
      ${left ? `<div class="pn-cc-grow pn-cc-srow"><span>Offer ends in</span><b>${esc(left)}</b></div>` : ""}
      ${error ? `<p class="pn-cc-sfail">${esc(error)}</p>` : ""}
      <p class="pn-cc-fine">Collector Crypt takes the card and pays the USDC into your wallet.</p>
      <div class="pn-cc-ract"><button class="pn-cs-get pn-cc-sgo" data-go>Sell for ${usd(amount)}</button><button class="pn-cc-sbtn" data-close>Keep card</button></div>`;
    wireFallbacks(box);
    box.querySelector<HTMLButtonElement>("[data-close]")!.onclick = close;
    box.querySelector<HTMLButtonElement>("[data-go]")!.onclick = () => void sell(amount, until);
  };

  const sell = async (shown: number, until: string | undefined) => {
    const wallet = myWallet();
    const p = provider();
    if (!p?.signTransaction) return offer(shown, until, "Your wallet can't approve this sale. Log in with Phantom to sell a card back.");
    busy = true;
    waiting("Preparing the sale…");
    const r = await ask("sell", { mint: c.mint });
    if (r.error || !r.memo || !r.tx || !r.amount) { busy = false; return offer(shown, until, r.error || "Collector Crypt didn't prepare the sale. Nothing was sold."); }
    // The price moved down since it was shown: show the new one and ask again.
    if (r.amount < shown - 0.005) { busy = false; return offer(r.amount, until, "Collector Crypt's price changed. This is the new one."); }
    let tx: VersionedTransaction;
    let bad: string | null;
    try { const raw = b64ToBytes(r.tx); bad = checkBuyback(parseTx(raw), wallet, c.mint, Math.round(shown * 1e6), r.memo); tx = VersionedTransaction.deserialize(raw); }
    catch { busy = false; return offer(shown, until, "Collector Crypt sent a sale this game can't read, so it wasn't signed. Nothing was sold."); }
    if (bad) { busy = false; return offer(shown, until, `This sale wasn't sent to your wallet, because ${bad}. Nothing was sold.`); }
    waiting("Approve the sale in your wallet…");
    let signed: VersionedTransaction;
    try { signed = await p.signTransaction(tx); }
    catch { busy = false; return offer(shown, until, "Sale cancelled. Your card is still yours."); }
    waiting("Selling your card…");
    const done = await ask("sellsubmit", { memo: r.memo, tx: bytesToB64(signed.serialize()) }, 60_000);
    busy = false;
    refreshBalance(true);
    if (done.ok) {
      plain(`<div class="pn-cc-gdone">✅</div><div class="pn-cc-greview"><b>Sold for ${usd(done.amount ?? shown)}</b><br>The USDC is in your wallet.</div>`, "Done");
      onSold?.();
    } else if (done.unsure) {
      plain(`<p class="pn-cc-sfail">${esc(done.error || "The sale may have gone through. Check your wallet.")}</p>`);
      onSold?.();
    } else offer(shown, until, done.error || "The sale didn't go through. Your card is still yours.");
  };

  if (!myWallet()) return plain(`<div class="pn-cc-greview">Log in with your wallet to sell a card back.</div>`);
  waiting("Asking Collector Crypt for a price…");
  void ask("sellquote", { mint: c.mint }).then((q) => {
    if (!el.isConnected) return;
    if (q.error) return plain(`<p class="pn-cc-sfail">${esc(q.error)}</p>`);
    if (!q.available || !q.amount) return plain(`<div class="pn-cc-greview"><b>No instant buyback for this card</b><br>Collector Crypt buys a card back for a few days after its pack is opened. You can still list it for sale on Collector Crypt.</div>`);
    offer(q.amount, q.until);
  });
}

// ---------------------------------------------------------------- opening

async function openReal(m: Machine) {
  if (opening) return;
  if (!realOn()) return showToast("Real packs are off on this test server. Try a demo pack!", 2400);
  const wallet = myWallet();
  const p = provider();
  if (!wallet) return showToast("Log in with your wallet to open packs.", 2200);
  if (!p?.signTransaction) return showToast("Your wallet can't approve this payment. Log in with Phantom to open packs.", 2800);
  if (bal.usdc !== undefined && bal.usdc < m.price) return showToast(`This pack costs ${usdc(m.price)}. Your wallet has ${usdc(bal.usdc)}.`, 2800);
  const stage = new Stage(m, false);
  const r = await ask("buy", { id: m.id });
  if (r.error || !r.memo || !r.tx) return stage.fail(r.error || "Collector Crypt didn't send a pack. Nothing was charged.", false);
  let tx: VersionedTransaction;
  let bad: string | null;
  try { const raw = b64ToBytes(r.tx); bad = checkPurchase(parseTx(raw), wallet, m.price); tx = VersionedTransaction.deserialize(raw); }
  catch { return stage.fail("Collector Crypt sent a payment this game can't read, so it wasn't signed. Nothing was charged.", false); }
  if (bad) return stage.fail(`This payment wasn't sent to your wallet, because ${bad}. Nothing was charged.`, false);
  stage.note("Approve the payment in your wallet…");
  let signed: VersionedTransaction;
  try { signed = await p.signTransaction(tx); }
  catch { return stage.fail("Payment cancelled. Nothing was charged.", false); }
  stage.note("");
  const memo = r.memo;
  onStage = (mm, s) => { if (mm === memo) stage.to(s === "revealing" ? 2 : 1); };
  const done = await ask("submit", { memo, tx: bytesToB64(signed.serialize()) }, 180_000);
  onStage = null;
  refreshBalance(true);
  if (done.card) stage.reveal(done.card, memo);
  else stage.fail(done.error || "Something went wrong.", !!done.paid);
}

/** Open a pack this wallet already owns (a gift, or one bought by card on Collector Crypt). Nothing
 *  is paid: the wallet signs a transaction that moves nothing, which proves the pack is theirs. */
const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
async function openOwned(m: Machine) {
  if (opening) return;
  if (showPacks[m.id]) return openShow(m);
  if (!realOn()) return showToast("Real packs are off on this test server. Try a demo pack!", 2400);
  const wallet = myWallet();
  const p = provider();
  if (!wallet) return showToast("Log in with your wallet to open packs.", 2200);
  if (!p?.signTransaction) return showToast("Your wallet can't approve this. Log in with Phantom to open packs.", 2800);
  const stage = new Stage(m, false, true);
  const r = await ask("use", { id: m.id });
  if (r.error || !r.nonce || !r.blockhash) return stage.fail(r.error || "Collector Crypt didn't prepare the pack. It is still waiting for you.", false);
  const nonce = r.nonce;
  let b64: string;
  try {
    const me = new PublicKey(wallet);
    const tx = new Transaction({ feePayer: me, recentBlockhash: r.blockhash }).add(
      SystemProgram.transfer({ fromPubkey: me, toPubkey: me, lamports: 0 }),
      new TransactionInstruction({ programId: new PublicKey(MEMO_PROGRAM), keys: [{ pubkey: me, isSigner: true, isWritable: false }], data: new TextEncoder().encode(nonce) as any }),
    );
    stage.note("Approve in your wallet. This only confirms the pack is yours: nothing is paid.");
    const signed: Transaction = await p.signTransaction(tx);
    const raw = new Uint8Array(signed.serialize());
    // Whatever the wallet hands back is checked before it leaves: it must still move nothing.
    const bad = checkChallenge(parseTx(raw), wallet, nonce);
    if (bad) return stage.fail(`Your wallet's approval wasn't used, because ${bad}. Your pack is still waiting.`, false);
    b64 = bytesToB64(raw);
  } catch { return stage.fail("Cancelled. Your pack is still waiting.", false); }
  stage.note("");
  stage.to(1);
  onStage = (mm, s) => { if (mm === nonce) stage.to(s === "revealing" ? 2 : 1); };
  const done = await ask("usesubmit", { nonce, tx: b64 }, 180_000);
  onStage = null;
  void refreshOwned(true);
  if (done.card) stage.reveal(done.card, done.memo ?? null);
  else stage.fail(done.error || "Something went wrong.", !!done.paid);
}

/** The admin's pack for filming (server showpack.ts): it plays exactly like a gifted pack, but the
 *  card is a demo pull. No wallet is asked and nothing reaches Collector Crypt. */
async function openShow(m: Machine) {
  const stage = new Stage(m, false, true);
  const r = await ask("use", { id: m.id });
  if (r.error || r.show !== true) return stage.fail(r.error || "That pack is no longer waiting.", false);
  const card = ask("usesubmit", { show: m.id });
  void card.then((c) => { if (c.card) void warmCard(c.card); });
  const at = (ms: number) => new Promise((res) => setTimeout(res, ms));
  await at(1300); stage.to(1);
  await at(1800); stage.to(2);
  await at(1800);
  const done = await card;
  await refreshOwned(true);
  if (done.card) stage.reveal(done.card, null);
  else stage.fail(done.error || "The pack couldn't load a card. Try again.", false);
}

async function openDemo(m: Machine) {
  if (opening) return;
  const stage = new Stage(m, true);
  // The same pacing as the Robinhood gacha's demo: payment, opening, revealing, done.
  const card = ask("demo", { id: m.id });
  void card.then((r) => { if (r.card) void warmCard(r.card); }); // the pictures load while the pack animates
  const at = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await at(1300); stage.to(1);
  await at(1800); stage.to(2);
  await at(1800);
  const r = await card;
  if (r.card) stage.reveal(r.card, null);
  else stage.fail(r.error || "The demo couldn't load a card. Try again.", false);
}

// ---------------------------------------------------------------- the reveal

const STEPS = ["Paying USDC", "Opening your pack", "Displaying card"];
const STEPS_OWNED = ["Confirming it's your pack", "Opening your pack", "Displaying card"];

/** The stage: a dark theatre over the game. The sealed pack holds the suspense while the order
 *  is genuinely running; once a card exists, the beats play: its back with the year, the grade,
 *  the rarity, the flip to its front, and the details. Skip jumps to the details. The close
 *  button is hidden mid-beat, so a stray click can't throw away the moment the player paid for. */
class Stage {
  private el: HTMLDivElement;
  private step = 0;
  private timers: number[] = [];
  private card: Card | null = null;
  private memo: string | null = null;
  private phase: "working" | "back" | "grade" | "rarity" | "flip" | "panel" = "working";
  private waited = 0;
  private tick: number;

  constructor(private m: Machine, private demo: boolean, private owned = false) {
    opening = true;
    if (win?.isConnected) paintPanel();
    this.el = document.createElement("div");
    this.el.className = "pn-cc-stage";
    document.body.appendChild(this.el);
    this.paintWorking();
    this.onKey = this.onKey.bind(this);
    window.addEventListener("keydown", this.onKey, true);
    this.tick = window.setInterval(() => { this.waited++; if (this.phase === "working" && !this.demo && this.waited === 45) this.paintWorking(); }, 1000);
  }

  private onKey(e: KeyboardEvent) {
    if (!this.el.isConnected) return;
    e.stopPropagation(); // the game behind must not walk or open menus while the stage is up
    if (e.key === "Escape" && this.dismissable()) this.close();
  }
  private dismissable() { return this.phase === "working" || this.phase === "panel"; }

  close() {
    this.timers.forEach(clearTimeout);
    clearInterval(this.tick);
    window.removeEventListener("keydown", this.onKey, true);
    this.el.remove();
    opening = false;
    if (win?.isConnected) paintPanel();
  }

  note(text: string) {
    const n = this.el.querySelector<HTMLElement>(".pn-cc-snote");
    if (n) n.textContent = text;
  }

  to(step: number) {
    if (step <= this.step || this.phase !== "working") return;
    this.step = step;
    this.paintWorking();
  }

  private chrome(skip: boolean) {
    return `${this.dismissable() ? `<button class="pn-cc-x" data-x title="Close">✕</button>` : ""}${skip ? `<button class="pn-cc-skip" data-skip>Skip ▸|</button>` : ""}`;
  }
  private wireChrome() {
    this.el.querySelector<HTMLButtonElement>("[data-x]")?.addEventListener("click", () => this.close());
    this.el.querySelector<HTMLButtonElement>("[data-skip]")?.addEventListener("click", (e) => { e.stopPropagation(); this.skip(); });
  }

  private paintWorking(failText?: string, paid = false) {
    const steps = (this.owned ? STEPS_OWNED : STEPS).map((s, i) => `<div class="pn-cc-srow" data-state="${failText ? (i < this.step ? "done" : "idle") : i < this.step ? "done" : i === this.step ? "active" : "idle"}"><span class="pn-cc-dot"></span>${s}</div>`).join("");
    const activity = this.step >= 2 ? "imminent" : "waiting";
    const longWait = !failText && !this.demo && this.waited >= 45
      ? `<p class="pn-cc-snote2">Still working. Packs usually open in under a minute. Your card is minted to your wallet even if you close this.</p>` : "";
    this.el.innerHTML = `${this.chrome(false)}<div class="pn-cc-sin">
        <div class="pn-cc-swrap"><div class="pn-cc-spack" data-cat="${esc(this.m.cat)}" data-activity="${failText ? "still" : activity}">
          <span class="pn-cc-seam"></span><div class="pn-cc-seal"><img src="/favicon.png" alt=""><b>PokePlay</b><span>${this.demo ? "Demo" : "Sealed"}</span></div></div></div>
        <div class="pn-cc-sname">${esc(label(this.m))}${this.demo ? " · demo" : ""}</div>
        <div class="pn-cc-steps">${steps}</div>
        ${failText ? `<p class="pn-cc-sfail${paid ? " paid" : ""}">${esc(failText)}</p><button class="pn-cc-sbtn" data-x2>Close</button>` : `<p class="pn-cc-snote"></p>${longWait}`}
      </div>`;
    this.wireChrome();
    this.el.querySelector<HTMLButtonElement>("[data-x2]")?.addEventListener("click", () => this.close());
  }

  fail(text: string, paid: boolean) {
    this.phase = "working";
    this.paintWorking(text, paid);
  }

  reveal(card: Card, memo: string | null) {
    this.card = card; this.memo = memo;
    this.step = 3;
    const ready = warmCard(card).then(([back, front]) => {
      if (back && back !== card.back) card.back = back; // the resized copy failed: use the backup that loaded
      if (front && front !== card.front) card.front = front;
    });
    // Wait for both faces to decode before the beats start, or the year plays over an empty slab.
    Promise.race([ready, new Promise((r) => setTimeout(r, 5000))]).then(() => {
      if (!this.el.isConnected) return;
      this.beat("back");
      const t = (ms: number, f: () => void) => this.timers.push(window.setTimeout(f, ms));
      t(1900, () => this.beat("grade"));
      t(3800, () => this.beat("rarity"));
      t(5700, () => this.flip());
      t(6650, () => this.beat("panel"));
    });
  }

  private skip() {
    this.timers.forEach(clearTimeout); this.timers = [];
    this.beat("panel");
  }

  private flip() {
    this.phase = "flip";
    const slab = this.el.querySelector<HTMLElement>(".pn-cc-slab");
    this.el.querySelector(".pn-cc-over")?.remove();
    if (!slab) return;
    slab.classList.add("flipping");
    // Swap the face at the squash's midpoint, where the slab is edge-on.
    this.timers.push(window.setTimeout(() => this.setFace(true), 320));
    this.timers.push(window.setTimeout(() => slab.classList.remove("flipping"), 700));
  }

  private setFace(front: boolean) {
    const c = this.card!;
    const box = this.el.querySelector<HTMLElement>(".pn-cc-slab");
    if (!box) return;
    const src = front ? c.front : c.back, fb = front ? c.frontFb : c.backFb;
    box.innerHTML = src ? `<img src="${esc(src)}" data-fb="${esc(fb ?? "")}" alt="${front ? esc(c.name) : ""}">` : `<div class="pn-cc-blank">${front ? esc(c.grade ?? "") : ""}</div>`;
    wireFallbacks(box);
  }

  private beat(phase: "back" | "grade" | "rarity" | "panel") {
    const c = this.card!;
    const first = this.phase === "working";
    this.phase = phase;
    if (first || !this.el.querySelector(".pn-cc-reveal")) {
      this.el.innerHTML = `<div class="pn-cc-x-slot"></div><div class="pn-cc-sin"><div class="pn-cc-reveal" style="--tier:${TIER_COLOR[c.tier]}">
          <div class="pn-cc-glow"><div class="pn-cc-slab"></div></div><div class="pn-cc-side"></div></div></div>`;
      this.setFace(phase === "panel");
    }
    if (phase === "panel") this.setFace(true);
    this.el.querySelector(".pn-cc-x-slot")!.innerHTML = this.chrome(phase !== "panel");
    this.wireChrome();
    const glow = this.el.querySelector<HTMLElement>(".pn-cc-glow")!;
    glow.querySelector(".pn-cc-over")?.remove();
    const over = phase === "back" ? (c.year ? `<div class="pn-cc-over year">${esc(c.year)}</div>` : c.grade ? `<div class="pn-cc-over grade">${esc(c.grade)}</div>` : "")
      : phase === "grade" ? (c.grade ? `<div class="pn-cc-over grade">${esc(c.grade)}</div>` : "")
      : phase === "rarity" ? `<div class="pn-cc-over rarity">${TIER_NAME[c.tier]}</div>` : "";
    if (over) glow.insertAdjacentHTML("beforeend", over);
    if (phase === "panel") this.paintDetails();
  }

  private paintDetails() {
    const c = this.card!, m = this.m;
    const odds = pct(m.odds[c.tier]);
    const buyback = c.value * (m.buyback / 100);
    const side = this.el.querySelector<HTMLElement>(".pn-cc-side")!;
    side.innerHTML = `<div class="pn-cc-rpanel">
        <div class="pn-cc-rtier">${TIER_NAME[c.tier]}${odds ? ` · ${odds}` : ""}</div>
        <div class="pn-cc-rname">${esc(c.name)}</div>
        <div class="pn-cc-rpills">${c.grade ? `<span class="g">${esc(c.grade)}</span>` : ""}${c.year ? `<span>${esc(c.year)}</span>` : ""}${c.category ? `<span>${esc(c.category)}</span>` : ""}</div>
        <div class="pn-cc-rvals">
          <div><small>Insured value</small><b>${usd(c.value)}</b></div>
          <button class="sell" data-sell title="${this.demo ? "A demo card can't be sold" : "Sell it back to Collector Crypt"}"><small>Instant buyback</small><b>${usd(buyback)}</b></button>
        </div>
        ${this.demo ? `<p class="pn-cc-rdemo">Demo pull. This card is not yours and nothing was bought.</p>` : `<p class="pn-cc-rmine">It's in your wallet now. Keep it, trade it or sell it back.</p>`}
        <div class="pn-cc-ract">
          <button class="pn-cs-get" data-again>${this.demo ? "Open another demo" : this.owned && (owned[m.id] ?? 0) > 0 ? `Open another · ${owned[m.id]} waiting` : "Open another"}</button>
          <button class="pn-cc-sbtn" data-x3>${this.demo ? "Close" : "Keep it"}</button>
        </div>
        ${!this.demo && c.mint ? `<div class="pn-cc-links"><a href="https://collectorcrypt.com/assets/solana/${encodeURIComponent(c.mint)}" target="_blank" rel="noopener noreferrer">View on Collector Crypt ↗</a>${this.memo ? `<a href="https://gacha.collectorcrypt.com/verify-selection/${encodeURIComponent(this.memo)}" target="_blank" rel="noopener noreferrer">Verify ↗</a>` : ""}</div>` : ""}
        <div class="pn-cc-notice" hidden></div>
      </div>`;
    side.querySelector<HTMLButtonElement>("[data-x3]")!.onclick = () => this.close();
    side.querySelector<HTMLButtonElement>("[data-again]")!.onclick = () => {
      this.close();
      // "Open another" on a real pull is a real pack again: it goes back to the shop's two-step button.
      if (this.demo) openDemo(m);
      else if (this.owned && (owned[m.id] ?? 0) > 0) void openOwned(m);
      else if (win?.isConnected) { selected = m.id; armed = true; paintPanel(); }
    };
    side.querySelector<HTMLButtonElement>("[data-sell]")!.onclick = () => {
      const n = side.querySelector<HTMLElement>(".pn-cc-notice")!;
      if (this.demo) { n.hidden = false; n.innerHTML = `<b>This is a demo pull</b><p>Nothing was bought, so there is nothing to sell back.</p>`; return; }
      showSell(c, () => {
        soldMints.add(c.mint);
        // Sold: the card is no longer theirs, so the sell button and "it's in your wallet" go.
        const b = side.querySelector<HTMLButtonElement>("[data-sell]");
        if (b) { b.disabled = true; b.classList.add("sold"); b.innerHTML = `<small>Instant buyback</small><b>Sold</b>`; }
        const mine = side.querySelector<HTMLElement>(".pn-cc-rmine");
        if (mine) mine.textContent = "You sold this card back to Collector Crypt. The USDC is in your wallet.";
        side.querySelector(".pn-cc-links")?.remove();
        const keep = side.querySelector<HTMLButtonElement>("[data-x3]");
        if (keep) keep.textContent = "Close";
      });
    };
  }
}

// ---------------------------------------------------------------- for the trade window (trade.ts)

export interface TradeCard { mint: string; name: string; front: string | null; value: number; grade: string | null; listed: boolean }
/** The Collector Crypt cards in the player's wallet, a page at a time. */
export async function myCards(cursor = ""): Promise<{ cards: TradeCard[]; next: string; error?: string }> {
  const r = await ask("collection", cursor ? { cursor } : {});
  return { cards: (r.cards ?? []).map((c) => ({ mint: c.mint ?? "", name: c.name, front: c.front ?? null, value: c.value, grade: c.grade ?? null, listed: !!c.price })).filter((c) => c.mint), next: r.next ?? "", error: r.error };
}

/** Ask the wallet to sign a transaction the server built, after `check` (a shared guard) has read
 *  it and found nothing wrong. Only the signature leaves the browser, and only when the wallet
 *  signed those exact bytes. `what` names it in messages ("the stake"). */
export async function signChecked(txB64: string, what: string, check: (tx: ReturnType<typeof parseTx>, wallet: string) => string | null): Promise<{ sig?: string; error?: string; cancelled?: boolean }> {
  const wallet = myWallet(), p = provider();
  if (!wallet || !p?.signTransaction) return { error: "Your wallet can't approve this. Log in with Phantom." };
  let raw: Uint8Array, message: Uint8Array;
  try {
    raw = b64ToBytes(txB64);
    const wire = parseTx(raw);
    const bad = check(wire, wallet);
    if (bad) return { error: `It was stopped, because ${bad}.` };
    message = wire.message;
  } catch { return { error: `${what[0].toUpperCase()}${what.slice(1)} could not be read.` }; }
  let signed: Transaction;
  try { signed = await p.signTransaction(Transaction.from(raw)); }
  catch { return { cancelled: true }; }
  try {
    if (!sameBytes(new Uint8Array(signed.serializeMessage()), message)) return { error: `Your wallet changed ${what}, so its approval wasn't used.` };
    const mine = signed.signatures.find((x) => x.publicKey.toBase58() === wallet)?.signature;
    if (!mine || mine.length !== 64) return { error: `Your wallet did not sign ${what}.` };
    return { sig: bytesToB64(new Uint8Array(mine)) };
  } catch { return { error: "Your wallet's approval could not be read." }; }
}

/** Ask the wallet to sign the swap of a trade's cards. Before it is asked, checkSwap makes sure the
 *  transaction moves only the cards this player offered and brings the ones they were promised.
 *  Only the signature leaves the browser, and only when the wallet signed those exact bytes. */
export async function signCardSwap(txB64: string, give: string[], get: string[]): Promise<{ sig?: string; error?: string; cancelled?: boolean }> {
  const wallet = myWallet(), p = provider();
  if (!wallet || !p?.signTransaction) return { error: "Your wallet can't approve this. Log in with Phantom to trade cards." };
  let raw: Uint8Array, message: Uint8Array;
  try {
    raw = b64ToBytes(txB64);
    const wire = parseTx(raw);
    const bad = checkSwap(wire, wallet, give, get);
    if (bad) return { error: `The card trade was stopped, because ${bad}.` };
    message = wire.message;
  } catch { return { error: "The card trade could not be read." }; }
  let signed: Transaction;
  try { signed = await p.signTransaction(Transaction.from(raw)); }
  catch { return { cancelled: true }; }
  try {
    if (!sameBytes(new Uint8Array(signed.serializeMessage()), message)) return { error: "Your wallet changed the trade, so its approval wasn't used." };
    const mine = signed.signatures.find((x) => x.publicKey.toBase58() === wallet)?.signature;
    if (!mine || mine.length !== 64) return { error: "Your wallet did not sign the trade." };
    return { sig: bytesToB64(new Uint8Array(mine)) };
  } catch { return { error: "Your wallet's approval could not be read." }; }
}
