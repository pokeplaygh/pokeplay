// The Global Marketplace window (the Pokémart Vendor's "Global Marketplace" choice).
//
// The server keeps the market (server marketnet.ts): this window shows what it sends and asks for
// what the player wants. Three tabs, organised like the original's:
//   · Auctions: everyone's auctions, ending soonest first, with the top bid and time left;
//   · Buy: everyone's fixed-price listings (a purchase can be confirmed three seconds after it
//     was clicked, as in the original);
//   · Sell: register an item or Pokémon (drag it onto the slot, or click it), then Auction it or
//     Sell it, and below that your own auction and sale listings.
// Listing takes the good out of your inventory at once; what you buy or win, and what you take
// back down, lands in your Item Box. A bid's money is held until you are outbid or it ends.
import type { Room } from "@colyseus/sdk";
import { player, tradeableQty } from "./state";
import { monSprite } from "./monsprite";
import { iconHtml, isUntradeable, itemDef } from "./items";
import { showToast, showSummary } from "./ui";
import type { OwnedPokemon } from "./state";
import { addSystemLine } from "./chat";
import { payDeposit, playReady, playIconHtml, playText } from "./playpay";

interface Mon { uid?: string; species: string; name: string; level: number; shiny?: boolean; form?: string; nature?: string; ability?: string; heldItem?: string; catcher?: string; ivs?: Record<string, number>; moves?: { id: string }[] }
interface Auc { bid: number; bidder: string; top: boolean; left: number }
interface Row { id: number; price: number; /** priced in $PLAY: price and bids are $PLAY */ play?: boolean; seller: string; mine: boolean; item?: { name: string; qty: number }; mon?: Mon; auction?: Auc }
interface Sale { at: number; label: string; price: number; earned: number; buyer: string; play?: boolean }
interface State { rows: Row[]; auctions?: Row[]; mine: Row[]; sold: Sale[]; money: number; fee: number; playFee?: number; max: number; q: string; hours?: [number, number] }
type Pick = { kind: "item"; name: string } | { kind: "mon"; uid: string };

const CONFIRM_WAIT_S = 3;
let room: Room | undefined;
let state: State | null = null;
let gotAt = 0; // when `state` arrived: auction times count down from it
let win: HTMLDivElement | null = null;
let tab: "auctions" | "buy" | "sell" = "sell";
let invKind: "items" | "pokemon" = "items";
let pick: Pick | null = null;
let showSold = false;
/** The Sell tab prices the next listing in $PLAY instead of money. */
let sellPlay = false;
// The Buy and Auctions tabs filter by kind, like the original's left-hand list.
type Cat = "all" | "consumables" | "pokemon" | "held" | "decorative";
let cat: Cat = "all";
// Category pictures: the item art drawn twice its size (pixelated) so it reads at a glance.
const catIcon = (item: string) => `<img class="pn-mkt-caticon" src="/items/${encodeURIComponent(item)}.png" alt=""/>`;
const CATS: { id: Cat; label: string; icon: string }[] = [
  { id: "all", label: "All", icon: "" },
  { id: "consumables", label: "Consumables", icon: catIcon("Potion") },
  { id: "pokemon", label: "Pokémon", icon: catIcon("Poke Ball") },
  { id: "held", label: "Held Items", icon: catIcon("Choice Band") },
  { id: "decorative", label: "Decorative Items", icon: catIcon("Top Hat") },
];
function inCat(r: Row): boolean {
  if (cat === "all") return true;
  if (r.mon) return cat === "pokemon";
  const d = itemDef(r.item!.name);
  if (cat === "held") return !!d?.held || d?.type === "MegaStone";
  if (cat === "decorative") return d?.type === "Decorative";
  if (cat === "consumables") return !d?.held && ["Ball", "UseOnTeam", "Usable", "UseMultiple", "LocalUse"].includes(d?.type ?? "");
  return false;
}
let query = "";
let arming: { id: number; left: number } | null = null;
let armTimer: ReturnType<typeof setInterval> | null = null;
let clock: ReturnType<typeof setInterval> | null = null;
let askedAfterEnd = false;

import { esc } from "./esc";
const money = (n: number) => `₽${(n | 0).toLocaleString()}`;
/** A listing's price or bid, in what it is priced in. */
const cost = (r: { play?: boolean }, n: number) => (r.play ? `${playIconHtml(14)} ${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}` : money(n));
const costText = (r: { play?: boolean }, n: number) => (r.play ? playText(n) : money(n));
/** Pay for something in $PLAY from the wallet, and say how it went. */
async function payPlay(kind: "buyquote" | "bidquote", msg: object, done: string) {
  showToast("Approve the payment in your wallet…", 4000);
  const r = await payDeposit(kind, msg, () => showToast("Payment sent. Waiting for the network to confirm it…", 6000));
  if (r.cancelled) return;
  if (r.error) return showToast(r.error, 5000);
  showToast(r.held ? done : "Your payment was sent and is still being confirmed. It completes by itself; if it can't, your $PLAY comes back.", 5000);
  send("market:search", { q: query });
}
const front = (m: Mon) => `/pokemon/front/${monSprite(m.species, m.shiny, m.form)}.png`;
const send = (type: string, msg: Record<string, unknown> = {}) => room?.send(type, msg);
function details(m: Mon): string {
  const iv = m.ivs ? ["hp", "atk", "def", "spa", "spd", "spe"].map((k) => m.ivs![k] ?? 0).join("/") : "";
  return [m.nature, m.ability, m.heldItem ? `holds ${m.heldItem}` : "", iv ? `IVs ${iv}` : "", (m.moves ?? []).map((v) => v.id).join(", "), m.catcher ? `caught by ${m.catcher}` : ""].filter(Boolean).join(" · ");
}
const monCell = (m: Mon, sub = "") => `<span class="pn-mkt-item" title="${esc(details(m))}"><img class="pn-mkt-mon" src="${front(m)}" onerror="this.style.visibility='hidden'"/><span><b>${m.shiny ? "[S] " : ""}${esc(m.name)}</b><small>Lv ${m.level | 0}${sub}</small></span></span>`;
const itemCell = (name: string, qty: number, sub = "") => `<span class="pn-mkt-item"><span class="pn-mkt-ic">${iconHtml(name, "pn-mkt-icon")}</span><span><b>${esc(name)}</b><small>x${qty | 0}${sub}</small></span></span>`;
const listedMon = (r: Row) => `<span class="pn-mkt-item pn-mkt-monlink" data-mon="${r.id}" title="Click to see its stats"><img class="pn-mkt-mon" src="${front(r.mon!)}" onerror="this.style.visibility='hidden'"/><span><b>Lv ${r.mon!.level | 0} ${r.mon!.shiny ? "[S] " : ""}${esc(r.mon!.name)}</b><small>click for stats</small></span></span>`;
const what = (r: Row) => (r.mon ? listedMon(r) : itemCell(r.item!.name, r.item!.qty));

/** "2d 4h", "3h 12m", "9m 30s": an auction's time left, counted down from when the list came. */
function leftText(ms: number): string {
  const t = Math.max(0, ms - (Date.now() - gotAt));
  if (t <= 0) return "Ended";
  const s = Math.floor(t / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s % 60}s`;
}
const left = (r: Row) => `<span data-left="${r.auction!.left}">${leftText(r.auction!.left)}</span>`;

/** A table: a red header row and rows below it, or a centred note when there are none. */
function table(cols: { label: string; w: string }[], rows: string[][], empty: string, cls = "", attrs: string[] = []): string {
  const grid = `grid-template-columns:${cols.map((c) => c.w).join(" ")}`;
  return `<div class="pn-mkt-table ${cls}"><div class="pn-mkt-thead" style="${grid}">${cols.map((c) => `<span>${c.label}</span>`).join("")}</div>
    <div class="pn-mkt-tbody pn-scroll">${rows.length ? rows.map((r, i) => `<div class="pn-mkt-tr${attrs[i] ? " click" : ""}" style="${grid}" ${attrs[i] ?? ""}>${r.map((c) => `<span>${c}</span>`).join("")}</div>`).join("") : `<div class="pn-mkt-empty">${empty}</div>`}</div></div>`;
}

function stopArming() { if (armTimer) clearInterval(armTimer); armTimer = null; arming = null; }

// --- the left column ------------------------------------------------------------------------
function pickValid(): boolean {
  if (!pick) return false;
  if (pick.kind === "item") return (player.bag[pick.name] | 0) > 0;
  const uid = pick.uid;
  return [...player.party, ...player.storage].some((m) => (m as unknown as Mon).uid === uid);
}
function pickedMon(): Mon | undefined {
  return pick?.kind === "mon" ? ([...player.party, ...player.storage] as unknown as Mon[]).find((m) => m.uid === (pick as { uid: string }).uid) : undefined;
}
function registerHtml(): string {
  if (!pickValid()) pick = null;
  const m = pickedMon();
  const inSlot = !pick ? `<span class="pn-mkt-slotbox"></span><span class="pn-mkt-slottext">Drag item here to sell</span>`
    : m ? monCell(m) : itemCell((pick as { name: string }).name, player.bag[(pick as { name: string }).name] | 0, " in bag");
  const items = Object.entries(player.bag).filter(([name, n]) => (n | 0) > 0 && tradeableQty(name) > 0 && !isUntradeable(name) && name !== "Old Rod" && name !== "Old Pickaxe").sort((a, b) => a[0].localeCompare(b[0]));
  const mons = [...player.party.map((x) => ({ m: x as unknown as Mon, where: "Party" })), ...player.storage.map((x) => ({ m: x as unknown as Mon, where: "PC" }))].filter((e) => e.m.uid);
  const list = invKind === "items"
    ? items.map(([name, n]) => `<div class="pn-mkt-inv${pick?.kind === "item" && pick.name === name ? " on" : ""}" draggable="true" data-pick="item:${esc(name)}">${itemCell(name, n)}</div>`).join("") || `<div class="pn-mkt-empty small">No tradeable items</div>`
    : mons.map((e) => `<div class="pn-mkt-inv${pick?.kind === "mon" && pick.uid === e.m.uid ? " on" : ""}" draggable="true" data-pick="mon:${esc(e.m.uid)}">${monCell(e.m, ` · ${e.where}`)}</div>`).join("") || `<div class="pn-mkt-empty small">No Pokémon</div>`;
  const kind = (id: typeof invKind, label: string) => `<button class="pn-mkt-kind${invKind === id ? " on" : ""}" data-kind="${id}">${label}</button>`;
  return `<div class="pn-mkt-h">Register Item</div>
    <div class="pn-mkt-slot${pick ? " full" : ""}" data-slot title="${pick ? "Click to empty" : "Drag an item or Pokémon here, or click one below"}">${inSlot}</div>
    <div class="pn-mkt-acts"><button class="pn-mkt-btn" data-auction ${pick ? "" : "disabled"}>Auction</button><span>or</span><button class="pn-mkt-btn" data-sell ${pick ? "" : "disabled"}>Sell</button></div>
    <div class="pn-mkt-h pn-mkt-kinds">${kind("items", "Items")}${kind("pokemon", "Pokémon")}</div>
    <div class="pn-mkt-invlist pn-scroll">${list}</div>`;
}
function catsHtml(): string {
  return `<div class="pn-mkt-cats">${CATS.map((c) => `<button class="pn-mkt-cat${cat === c.id ? " on" : ""}" data-cat="${c.id}"><span class="pn-mkt-ic">${c.icon}</span>${c.label}</button>`).join("")}</div>`;
}
const SEARCH_TIPS = "Search tips: 30 gyarados (a level) · pikachu -timid (a nature or ability) · -Name (who caught it) · [S]gyarados (shinies only) · 30_day (a space)";
const searchBox = () => `<div class="pn-mkt-search"><input class="pn-mk-q" type="text" placeholder="Search" title="${SEARCH_TIPS}" value="${esc(query)}"/><button class="pn-mkt-btn" data-search>Search</button></div>`;

// --- the right side -------------------------------------------------------------------------
// Buy and Auctions are plain lists, like the original's: click a row to buy it or bid on it
// (clicking a listed Pokémon's picture shows its stats instead).
function auctionsHtml(s: State): string {
  const list = (s.auctions ?? []).filter(inCat);
  const rows = list.map((r) => {
    const a = r.auction!;
    const bid = a.bid ? `${cost(r, a.bid)}<small>${a.top ? "your bid" : esc(a.bidder)}</small>` : `${cost(r, r.price)}<small>starting bid</small>`;
    return [what(r), bid, left(r), `${esc(r.seller)}${r.mine ? "<small>yours</small>" : ""}`];
  });
  return table([{ label: "Item", w: "minmax(0,2.2fr)" }, { label: "Current Bid", w: "minmax(0,1fr)" }, { label: "Time Remaining", w: "minmax(0,1fr)" }, { label: "Seller", w: "minmax(0,1.1fr)" }],
    rows, query || cat !== "all" ? "No auctions match that" : "There are no auctions right now", "tall", list.map((r) => `data-bidrow="${r.id}"`));
}
function buyHtml(s: State): string {
  const list = s.rows.filter(inCat);
  const rows = list.map((r) => [what(r), cost(r, r.price), `${esc(r.seller)}${r.mine ? "<small>yours</small>" : ""}`]);
  return table([{ label: "Item", w: "minmax(0,2.4fr)" }, { label: "Price", w: "minmax(0,1fr)" }, { label: "Seller", w: "minmax(0,1.1fr)" }],
    rows, query || cat !== "all" ? "Nothing for sale matches that" : "Nothing is for sale right now", "tall", list.map((r) => `data-buyrow="${r.id}"`));
}
/** "Buy X for ₽Y?": the Buy button wakes after three seconds, as in the original. */
function confirmBuy(r: Row) {
  const label = r.mon ? `Lv ${r.mon.level | 0} ${r.mon.shiny ? "[S] " : ""}${r.mon.name}` : `${r.item!.qty}x ${r.item!.name}`;
  const ov = document.createElement("div");
  ov.className = "pn-picker pn-mkt-ask";
  ov.innerHTML = `<div class="pn-picker-box"><div class="pn-picker-title">Buy ${esc(label)} from ${esc(r.seller)} for ${costText(r, r.price)}?</div>
    <div class="pn-mkt-asknote">${r.play ? "You pay from your wallet; it goes to your Item Box as soon as the payment is confirmed. If someone else got it first, your $PLAY comes straight back." : `It goes to your Item Box. You have ${money(state?.money ?? 0)}.`}</div>
    <div class="pn-confirm-row"><button class="pn-cbtn yes" data-yes disabled>Buy (${CONFIRM_WAIT_S})</button><button class="pn-cbtn" data-no>Cancel</button></div></div>`;
  document.body.appendChild(ov);
  const yes = ov.querySelector<HTMLButtonElement>("[data-yes]")!;
  let n = CONFIRM_WAIT_S;
  const t = setInterval(() => { n--; if (n > 0) yes.textContent = `Buy (${n})`; else { clearInterval(t); yes.textContent = "Buy"; yes.disabled = false; } }, 1000);
  const done = () => { clearInterval(t); ov.remove(); };
  ov.onclick = (e) => { if (e.target === ov) done(); };
  ov.querySelector<HTMLElement>("[data-no]")!.onclick = done;
  yes.onclick = () => { done(); if (r.play) void payPlay("buyquote", { id: r.id }, `You bought ${label}. Check your Item Box.`); else send("market:buy", { id: r.id, q: query }); };
}
function sellSideHtml(s: State): string {
  const mineA = s.mine.filter((r) => r.auction), mineS = s.mine.filter((r) => !r.auction);
  const auc = table([{ label: "Item", w: "minmax(0,2fr)" }, { label: "Starting Bid", w: "minmax(0,1fr)" }, { label: "Current Bid", w: "minmax(0,1.1fr)" }, { label: "Time Remaining", w: "minmax(0,1fr)" }, { label: "", w: "84px" }],
    mineA.map((r) => [what(r), cost(r, r.price), r.auction!.bid ? `${cost(r, r.auction!.bid)}<small>${esc(r.auction!.bidder)}</small>` : `<small>no bids yet</small>`, left(r), `<button class="pn-mkt-rowbtn grey" data-cancel="${r.id}">Cancel</button>`]),
    "You do not have any auction listings");
  const sales = showSold
    ? table([{ label: "Sold", w: "minmax(0,2fr)" }, { label: "To", w: "minmax(0,1fr)" }, { label: "Price", w: "minmax(0,1fr)" }, { label: "You got", w: "minmax(0,1fr)" }],
      [...s.sold].reverse().map((x) => [`${esc(x.label)}<small>${new Date(x.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>`, esc(x.buyer), cost(x, x.price), cost(x, x.earned)]),
      "You have not sold anything yet")
    : table([{ label: "Item", w: "minmax(0,2.6fr)" }, { label: "Price", w: "minmax(0,1fr)" }, { label: "", w: "84px" }],
      mineS.map((r) => [what(r), cost(r, r.price), `<button class="pn-mkt-rowbtn grey" data-cancel="${r.id}">Cancel</button>`]),
      "You do not have any sale listings");
  return `${auc}${sales}`;
}

// --- dialogs --------------------------------------------------------------------------------
/** A small form over the window: number fields and an OK button. Resolves with the values. */
function askNumbers(title: string, note: string, fields: { key: string; label: string; value: number; min: number; max: number }[], okLabel: string, run: (v: Record<string, number>) => void,
  top?: { html: string; wire: (ov: HTMLElement, close: () => void, typed: () => Record<string, number>) => void }) {
  const ov = document.createElement("div");
  ov.className = "pn-picker pn-mkt-ask";
  ov.innerHTML = `<div class="pn-picker-box"><div class="pn-picker-title">${title}</div>
    ${top?.html ?? ""}
    ${fields.map((f) => `<label class="pn-mkt-field"><span>${f.label}</span><input type="number" data-k="${f.key}" min="${f.min}" max="${f.max}" value="${f.value}"/></label>`).join("")}
    ${note ? `<div class="pn-mkt-asknote">${note}</div>` : ""}
    <div class="pn-confirm-row"><button class="pn-cbtn yes" data-yes>${okLabel}</button><button class="pn-cbtn" data-no>Cancel</button></div></div>`;
  document.body.appendChild(ov);
  const done = () => ov.remove();
  const inputs = [...ov.querySelectorAll<HTMLInputElement>("input")];
  const ok = () => {
    const v: Record<string, number> = {};
    for (const i of inputs) {
      const f = fields.find((x) => x.key === i.dataset.k)!;
      const n = Math.floor(Number(i.value));
      if (!(n >= f.min && n <= f.max)) { i.focus(); return showToast(`${f.label}: ${f.min.toLocaleString()} to ${f.max.toLocaleString()}.`, 2000); }
      v[f.key] = n;
    }
    done(); run(v);
  };
  for (const i of inputs) for (const ev of ["keydown", "keyup", "keypress"]) i.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === "keydown" && (e as KeyboardEvent).key === "Enter") ok(); if (ev === "keydown" && (e as KeyboardEvent).key === "Escape") done(); });
  ov.querySelector<HTMLElement>("[data-no]")!.onclick = done;
  ov.onclick = (e) => { if (e.target === ov) done(); };
  ov.querySelector<HTMLElement>("[data-yes]")!.onclick = ok;
  top?.wire(ov, done, () => Object.fromEntries(inputs.map((i) => [i.dataset.k!, Math.floor(Number(i.value)) || 0])));
  inputs[inputs.length > 1 && fields[0].key === "qty" ? 1 : 0]?.select();
}

function listPicked(auction: boolean, typed: Record<string, number> = {}) {
  if (!state || !pick || !pickValid()) return;
  const s = state, MAXP = 999_999_999;
  const m = pickedMon();
  const name = m ? `${m.shiny ? "[S] " : ""}${m.name} Lv ${m.level | 0}` : (pick as { name: string }).name;
  const have = pick.kind === "item" ? player.bag[pick.name] | 0 : 1;
  const [hMin, hMax] = s.hours ?? [1, 168];
  const inPlay = sellPlay && playReady(), unit = inPlay ? "$PLAY" : "₽";
  const fields = [
    ...(pick.kind === "item" && have > 1 ? [{ key: "qty", label: `How many (you have ${have})`, value: typed.qty || 1, min: 1, max: have }] : []),
    { key: "price", label: auction ? `Starting bid (${unit})` : `Price for the lot (${unit})`, value: typed.price || 100, min: 1, max: MAXP },
    ...(auction ? [{ key: "hours", label: `Duration (${hMin} to ${hMax} hours)`, value: typed.hours || 24, min: hMin, max: hMax }] : []),
  ];
  const note = `${inPlay ? `You are paid in $PLAY, straight to your wallet; ${(s.playFee ?? 0.025) * 100}% of the sale is burned.` : `The market keeps ${Math.round(s.fee * 100)}% of the sale.`}`;
  const p = pick;
  askNumbers(`${auction ? "Auction" : "Sell"} ${esc(name)}`, note, fields, auction ? "Auction" : "Sell", (v) => {
    const base = { ...(inPlay ? { play: String(v.price) } : { price: v.price }), q: query, ...(auction ? { hours: v.hours } : {}) };
    if (p.kind === "mon") send("market:sell", { kind: "mon", uid: p.uid, ...base });
    else send("market:sell", { kind: "item", name: p.name, qty: v.qty ?? 1, ...base });
  }, !playReady() ? undefined : {
    // What buyers pay in: chosen here, in the popup (owner, 2026-12-23). Switching draws the popup
    // again in the other currency and keeps what was typed.
    html: `<div class="pn-mkt-kinds pn-mkt-cur" title="What buyers pay you in"><button class="pn-mkt-kind${!inPlay ? " on" : ""}" data-cur="pd">For ₽</button><button class="pn-mkt-kind${inPlay ? " on" : ""}" data-cur="play">For $PLAY</button></div>`,
    wire: (ov, close, now) => ov.querySelectorAll<HTMLElement>("[data-cur]").forEach((b) => (b.onclick = () => {
      const want = b.dataset.cur === "play";
      if (want === inPlay) return;
      sellPlay = want; close(); listPicked(auction, now());
    })),
  });
}

function bidOn(id: number) {
  const r = state?.auctions?.find((x) => x.id === id);
  if (!r?.auction || !state) return;
  const min = r.auction.bid ? Math.floor(r.auction.bid) + 1 : Math.ceil(r.price);
  const label = r.mon ? `${r.mon.shiny ? "[S] " : ""}${r.mon.name} Lv ${r.mon.level | 0}` : `${r.item!.qty}x ${r.item!.name}`;
  if (r.play) return askNumbers(`Enter bid for ${esc(label)}`, `${r.auction.bid ? `Current bid ${playText(r.auction.bid)} by ${esc(r.auction.bidder)}.` : `Starting bid ${playText(r.price)}.`} You pay your bid from your wallet now. It is held until you are outbid (then it comes straight back to your wallet) or the auction ends.`,
    [{ key: "amount", label: "Your bid ($PLAY)", value: min, min, max: 999_999_999 }], "Bid",
    (v) => void payPlay("bidquote", { id, amount: String(v.amount) }, `You bid ${playText(v.amount)} on ${label}.`));
  askNumbers(`Enter bid for ${esc(label)}`, `${r.auction.bid ? `Current bid ${money(r.auction.bid)} by ${esc(r.auction.bidder)}.` : `Starting bid ${money(r.price)}.`} You have ${money(state.money)}. Your bid is held until you are outbid (then it comes straight back) or the auction ends.`,
    [{ key: "amount", label: "Your bid (₽)", value: min, min, max: 999_999_999 }], "Bid",
    (v) => send("market:bid", { id, amount: v.amount, q: query }));
}

// --- painting -------------------------------------------------------------------------------
function tick() {
  if (!win) return;
  let ended = false;
  win.querySelectorAll<HTMLElement>("[data-left]").forEach((el) => {
    const t = leftText(Number(el.dataset.left));
    if (t === "Ended") ended = true;
    if (el.textContent !== t) el.textContent = t;
  });
  if (ended && !askedAfterEnd) { askedAfterEnd = true; setTimeout(() => send("market:search", { q: query }), 1500); }
}

function paint() {
  if (!state) { win?.remove(); win = null; stopArming(); if (clock) clearInterval(clock); clock = null; return; }
  const s = state;
  if (!win) {
    win = document.createElement("div");
    win.className = "pn-float pn-trade-win pn-market-win pn-mkt-win";
    document.body.appendChild(win);
  }
  if (!clock) clock = setInterval(tick, 1000);
  const keep = [...win.querySelectorAll<HTMLElement>(".pn-mkt-tbody, .pn-mkt-invlist")].map((e) => e.scrollTop);
  const focused = document.activeElement?.classList.contains("pn-mk-q");
  const tabBtn = (id: typeof tab, label: string) => `<button class="pn-mkt-tab${tab === id ? " on" : ""}" data-tab="${id}">${label}</button>`;
  const head = tab === "sell"
    ? `<span class="pn-mkt-title">Your listings <small>${s.mine.length} of ${s.max}</small></span><button class="pn-mkt-btn grey" data-history>${showSold ? "Sale listings" : "Sales history"}</button>`
    : `<span class="pn-mkt-title"></span>${searchBox()}`;
  win.innerHTML = `<div class="pn-fbar"><span class="pn-ftitle">Global Marketplace</span><button class="pn-fx" data-close></button></div>
    <div class="pn-fbody pn-mkt">
      <div class="pn-mkt-left">
        <div class="pn-mkt-tabs">${tabBtn("auctions", "Auctions")}${tabBtn("buy", "Buy")}${tabBtn("sell", "Sell")}</div>
        <div class="pn-mkt-panel">${tab === "sell" ? registerHtml() : catsHtml()}</div>
        <div class="pn-mkt-money"><span class="pn-mkt-pill">₽ Money</span><span class="pn-mkt-cash">${(s.money | 0).toLocaleString()}</span></div>
      </div>
      <div class="pn-mkt-right">
        <div class="pn-mkt-top">${head}${tab === "sell" ? `<button class="pn-mkt-btn" data-refresh>Refresh</button>` : ""}</div>
        ${tab === "sell" ? sellSideHtml(s) : tab === "buy" ? buyHtml(s) : auctionsHtml(s)}
      </div>
    </div>`;
  win.querySelectorAll<HTMLElement>(".pn-mkt-tbody, .pn-mkt-invlist").forEach((e, i) => { if (keep[i]) e.scrollTop = keep[i]; });
  const q = <T extends HTMLElement>(sel: string) => [...win!.querySelectorAll<T>(sel)];
  q("[data-close]").forEach((b) => (b.onclick = closeMarket));
  q("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab as typeof tab; stopArming(); paint(); }));
  q("[data-kind]").forEach((b) => (b.onclick = () => { invKind = b.dataset.kind as typeof invKind; paint(); }));
  q("[data-cat]").forEach((b) => (b.onclick = () => { cat = b.dataset.cat as Cat; stopArming(); paint(); }));
  // A listed Pokémon: its Summary, to look at (nothing on it can be changed from here).
  q("[data-mon]").forEach((el) => (el.onclick = () => {
    const r = [...s.rows, ...(s.auctions ?? []), ...s.mine].find((x) => x.id === Number(el.dataset.mon));
    if (r?.mon) showSummary(JSON.parse(JSON.stringify(r.mon)) as OwnedPokemon, { topmost: true, viewOnly: true });
  }));
  q("[data-history]").forEach((b) => (b.onclick = () => { showSold = !showSold; paint(); }));
  q("[data-refresh]").forEach((b) => (b.onclick = () => { stopArming(); send("market:search", { q: query }); }));
  const input = win.querySelector<HTMLInputElement>(".pn-mk-q");
  const search = () => { query = input?.value ?? ""; stopArming(); send("market:search", { q: query }); };
  q("[data-search]").forEach((b) => (b.onclick = search));
  if (input) { input.onkeydown = (e) => { if (e.key === "Enter") search(); }; if (focused) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); } }

  // Register: click an entry, or drag it onto the slot.
  const choose = (v: string) => { const i = v.indexOf(":"); const kind = v.slice(0, i), key = v.slice(i + 1); pick = kind === "mon" ? { kind: "mon", uid: key } : { kind: "item", name: key }; paint(); };
  q("[data-pick]").forEach((el) => {
    el.onclick = () => choose(el.dataset.pick!);
    el.ondragstart = (e) => { e.dataTransfer?.setData("text/plain", el.dataset.pick!); if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy"; };
  });
  const slot = win.querySelector<HTMLElement>("[data-slot]");
  if (slot) {
    slot.ondragover = (e) => { e.preventDefault(); slot.classList.add("over"); };
    slot.ondragleave = () => slot.classList.remove("over");
    slot.ondrop = (e) => { e.preventDefault(); slot.classList.remove("over"); const v = e.dataTransfer?.getData("text/plain"), bagItem = e.dataTransfer?.getData("text/pp-item");
      if (v && /^(item|mon):/.test(v)) choose(v);
      else if (bagItem) { if (tab !== "sell") tab = "sell"; choose(`item:${bagItem}`); } };
    slot.onclick = () => { if (pick) { pick = null; paint(); } };
  }
  q("[data-auction]").forEach((b) => (b.onclick = () => listPicked(true)));
  q("[data-sell]").forEach((b) => (b.onclick = () => listPicked(false)));

  // Buy: "When you click something to buy there is a 3 second cooldown before you are able to confirm."
  q("[data-buy]").forEach((b) => (b.onclick = () => {
    stopArming();
    arming = { id: Number(b.dataset.buy), left: CONFIRM_WAIT_S };
    armTimer = setInterval(() => { if (!arming) return stopArming(); arming.left--; if (arming.left <= 0 && armTimer) { clearInterval(armTimer); armTimer = null; } paint(); }, 1000);
    paint();
  }));
  q("[data-confirm]").forEach((b) => (b.onclick = () => { const id = Number(b.dataset.confirm); stopArming(); send("market:buy", { id, q: query }); }));
  q("[data-buyrow]").forEach((el) => (el.onclick = (e) => {
    if ((e.target as HTMLElement).closest("[data-mon]")) return; // the picture: its stats
    const r = s.rows.find((x) => x.id === Number(el.dataset.buyrow));
    if (!r) return;
    if (r.mine) return showToast("That is your own listing.", 1600);
    if (!r.play && s.money < r.price) return showToast("You don't have enough money.", 1600);
    if (r.play && !playReady()) return showToast("$PLAY isn't available right now.", 1800);
    confirmBuy(r);
  }));
  q("[data-bidrow]").forEach((el) => (el.onclick = (e) => {
    if ((e.target as HTMLElement).closest("[data-mon]")) return;
    const r = s.auctions?.find((x) => x.id === Number(el.dataset.bidrow));
    if (!r) return;
    if (r.mine) return showToast("You can't bid on your own listing.", 1600);
    if (r.auction?.top) return showToast("You can't bid on an item that you have the current bid for.", 2000);
    bidOn(r.id);
  }));
  q("[data-cancel]").forEach((b) => (b.onclick = () => {
    const r = s.mine.find((x) => x.id === Number(b.dataset.cancel));
    const ov = document.createElement("div");
    ov.className = "pn-picker";
    ov.innerHTML = `<div class="pn-picker-box"><div class="pn-picker-title">Are you sure you want to cancel this listing?${r?.auction?.bid ? ` The top bid (${costText(r, r.auction.bid)}) goes back to its bidder.` : ""} It comes back to your Item Box.</div>
      <div class="pn-confirm-row"><button class="pn-cbtn yes" data-yes>Cancel listing</button><button class="pn-cbtn" data-no>Keep it</button></div></div>`;
    document.body.appendChild(ov);
    ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
    ov.querySelector<HTMLElement>("[data-no]")!.onclick = () => ov.remove();
    ov.querySelector<HTMLElement>("[data-yes]")!.onclick = () => { ov.remove(); send("market:cancel", { id: Number(b.dataset.cancel), q: query }); };
  }));
  // Typing in the window must not walk the trainer or open other windows.
  q<HTMLInputElement>("input").forEach((i) => { for (const ev of ["keydown", "keyup", "keypress"]) i.addEventListener(ev, (e) => e.stopPropagation()); });
}

/** The party bar dropped a Pokémon on the screen: if that was the Register slot, it goes in. */
window.addEventListener("pn:mondrop", (e) => {
  const d = (e as CustomEvent<{ uid?: string; x: number; y: number }>).detail;
  if (!win || !d?.uid || tab !== "sell") return;
  if (!document.elementFromPoint(d.x, d.y)?.closest(".pn-mkt-slot")) return;
  pick = { kind: "mon", uid: d.uid }; invKind = "pokemon"; paint();
});

export function closeMarket() { state = null; paint(); }
/** Open the market (the Pokémart Vendor's "Global Marketplace"). The server answers with the listings. */
export function openMarket(): void {
  if (!room) return void showToast("You are not connected.");
  tab = "sell"; query = ""; pick = null; showSold = false; cat = "all";
  send("market:search", { q: "" });
}

/** Listen to this room's market messages. */
export function bindMarket(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  state = null; paint();
  r.onMessage("market:list", (m: State) => {
    state = m; gotAt = Date.now(); askedAfterEnd = false;
    if (arming && !m.rows.some((x) => x.id === arming!.id)) stopArming();
    paint();
  });
  r.onMessage("market:changed", () => { if (state) send("market:search", { q: query }); }); // a $PLAY sale or bid settled
  r.onMessage("market:result", (m: { ok?: boolean; message?: string }) => {
    if (!m?.message) return;
    if (m.ok) pick = null; // listed: the slot empties
    addSystemLine([{ t: String(m.message), c: m.ok ? "green" : "red" }], "system");
    showToast(String(m.message), 2400);
  });
}
