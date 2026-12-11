// Celadon Game Corner — slot machine + prize shop UI.
//
// You GAMBLE POKÉDOLLARS (₽1,000 / ₽10,000 / ₽100,000 per spin) and WIN CASINO COINS.
// There's no buying coins. The SERVER owns money (validates + deducts the ₽ bet) and
// rolls the reels + coin payout (unforgeable); the client animates the result and adds
// the won "Casino Token" bag items. Coins are spent on prizes at the Prize Corner.
import { player, addItem, saveNow } from "./state";
import { buyFromTokenShop, speciesKey } from "./shopbuy";
import { getShop } from "./shops";
import { showToast } from "./ui";
import { iconHtml } from "./items";
import { attachTips, heldTipAttr } from "./ui";

const COIN = "Casino Token";
export const coinCount = () => player.bag[COIN] ?? 0;

// A prize Pokémon's level isn't in the shop data — grant at a modest fixed level.

// symbol key (from the server grid) -> reel icon file. Note casinoicon4 is lowercase.
const ICON: Record<string, string> = {
  rocket: "casinoJackpot", seven: "casinoIcon7", replay: "casinoIcon6", pikachu: "casinoIcon5",
  psyduck: "casinoicon4", magnemite: "casinoIcon3", golbat: "casinoIcon2", cherry: "casinoIcon1",
};
const SYM_KEYS = Object.keys(ICON).filter((k) => k !== "rocket"); // the jackpot symbol never shows on a spinning reel
const rnd = () => SYM_KEYS[Math.floor(Math.random() * SYM_KEYS.length)];
const iconSrc = (k: string) => `/casino/${ICON[k] ?? k}.png`;

const BET_TIERS = [100, 1000, 10000, 100000]; // ₽ per spin

export interface CasinoNet {
  spinSlots(bet: number): Promise<{ money?: number; slots?: { grid: string[][]; coinsWon: number; lines: string[]; bet: number; jackpot?: boolean }; error?: string }>;
}

function injectCss() {
  if (document.getElementById("casino-css")) return;
  const s = document.createElement("style"); s.id = "casino-css";
  s.textContent = `
  .cz-ov { position: fixed; inset: 0; z-index: 210; background: rgba(0,0,0,.62); display: flex; align-items: center; justify-content: center; font-family: "Roboto", system-ui, sans-serif; }
  .cz-box { background: #10233f; border: 4px solid #f7d23b; border-radius: 12px; padding: 16px; width: min(520px, 94vw); box-shadow: 0 12px 40px rgba(0,0,0,.5); color: #eaf2ff; }
  .cz-title { font-weight: 800; font-size: 1.05rem; margin-bottom: 4px; display:flex; justify-content:space-between; align-items:center; }
  .cz-coins { font-weight: 800; color: #ffd23f; display:flex; align-items:center; gap:5px; }
  .cz-coins img { width: 18px; height: 18px; image-rendering: pixelated; }
  .cz-machine { position: relative; background: linear-gradient(180deg,#1c3f31,#122a20); border: 4px solid #c8952a; border-radius: 12px; padding: 20px 14px; margin: 10px 0; box-shadow: inset 0 4px 20px rgba(0,0,0,.55); }
  .cz-reels { display:flex; gap:10px; justify-content:center; }
  .cz-reel { position:relative; width: 88px; height: 198px; background: linear-gradient(180deg,#fffdf5,#e7e3d2); border: 3px solid #23364f; border-radius: 8px; overflow:hidden; box-shadow: inset 0 2px 8px rgba(0,0,0,.25); }
  .cz-reel::after { content:""; position:absolute; left:0; right:0; top:66px; height:66px; background:linear-gradient(90deg, rgba(255,210,63,.30), rgba(255,175,40,.30)); box-shadow: inset 0 0 0 2px rgba(255,180,40,.55); pointer-events:none; z-index:2; }
  .cz-strip { display:flex; flex-direction:column; will-change: transform; }
  .cz-strip .cell { height: 66px; flex:none; display:flex; align-items:center; justify-content:center; }
  .cz-strip .cell img { width: 52px; height: 50px; object-fit: contain; image-rendering: pixelated; }
  .cz-reel.win { box-shadow: 0 0 0 3px #ffd23f, 0 0 18px #ffd23f; }
  @keyframes cz-spin { from { transform: translateY(0); } to { transform: translateY(-462px); } }
  .cz-strip.spin { animation: cz-spin 0.4s linear infinite; }
  .cz-payarrow { position:absolute; top:50%; transform:translateY(-50%); color:#ff5c4d; font-size:1.3rem; font-weight:900; pointer-events:none; }
  .cz-payarrow.l { left: 6px; } .cz-payarrow.r { right: 6px; }
  .cz-btn { font-weight: 800; border: 3px solid rgba(2,20,38,.35); border-radius: 999px; padding: 9px 16px; cursor: pointer; color:#fff; background: linear-gradient(180deg,#16a0e0,#0e86c9); }
  .cz-btn.gold { background: linear-gradient(180deg,#ffd84e,#ffc81f); color:#5a3b00; }
  .cz-btn:disabled { opacity:.5; cursor:not-allowed; }
  .cz-betbar { display:flex; align-items:center; justify-content:center; gap:8px; margin-top:10px; flex-wrap:wrap; }
  .cz-betlabel { font-weight:800; color:#9fb6d4; font-size:.8rem; letter-spacing:.08em; }
  .cz-betbtn { padding: 9px 15px; border-radius: 999px; border:2px solid #2b456b; background:#1b3350; color:#eaf2ff; font-weight:800; cursor:pointer; font-size:.92rem; min-width:76px; transition: all .12s; }
  .cz-betbtn:hover { border-color:#3d5f8f; }
  .cz-betbtn.on { background: linear-gradient(180deg,#ffd84e,#ffc81f); color:#5a3b00; border-color:#e0a000; box-shadow: 0 0 0 3px rgba(255,210,63,.28); }
  .cz-spin { display:block; width:64%; margin: 12px auto 2px; padding: 13px; border-radius:999px; border:3px solid rgba(2,20,38,.35); background: linear-gradient(180deg,#ff5c4d,#ee1515); color:#fff; font-weight:900; font-size:1.05rem; letter-spacing:.08em; cursor:pointer; box-shadow: 0 5px 0 rgba(2,20,38,.28); }
  .cz-spin:active { transform: translateY(4px); box-shadow: 0 1px 0 rgba(2,20,38,.28); }
  .cz-spin:disabled { opacity:.55; cursor:not-allowed; }
  .cz-msg { text-align:center; min-height: 20px; font-weight:700; margin-top: 6px; }
  .cz-list { display:flex; flex-direction:column; gap:6px; max-height: 46vh; overflow-y:auto; margin-top:8px; }
  .cz-prize { display:flex; align-items:center; gap:10px; background:#1b3350; border:1px solid #2b456b; border-radius:8px; padding:8px 10px; }
  .cz-prize .lbl { flex:1; font-weight:700; }
  .cz-prize .cost { color:#ffd23f; font-weight:800; }
  .cz-close { margin-top: 10px; width:100%; padding:9px; border:2px solid #2b456b; border-radius:8px; background:#1b3350; color:#cfe0f5; font-weight:800; cursor:pointer; }
  /* Prize Corner reuses the Poké Mart pn-mart2 skin; just widen the coin price. */
  .cz-tok { width:15px; height:15px; image-rendering:pixelated; vertical-align:-2px; margin-right:3px; }
  .cz-tag { font-weight:700; font-size:11px; color:#8a6d1f; background:#f6e4a6; border:1px solid #d9c06a; border-radius:4px; padding:0 5px; margin-left:4px; vertical-align:1px; }
  .cz-coinprice { min-width:104px; }
  /* Pokémon prize sprites are big battle sprites — a fixed box (not pn-iconimg) so
     they scale to fit the slot instead of overflowing it. */
  .cz-monicon { width:38px; height:38px; min-width:0; object-fit:contain; image-rendering:pixelated; }
  /* Buy/Cancel confirm (above the shop) */
  .cz-confirm-ov { z-index: 220; }
  .cz-confirm { background:#10233f; border:3px solid #f7d23b; border-radius:12px; padding:18px; width:min(340px,90vw); text-align:center; box-shadow:0 12px 40px rgba(0,0,0,.5); }
  .cz-confirm-msg { color:#eaf2ff; font-weight:700; font-size:1rem; line-height:1.4; margin-bottom:14px; }
  .cz-confirm-row { display:flex; gap:10px; }
  .cz-cbtn { flex:1; padding:11px; border-radius:999px; font-weight:800; font-size:.95rem; cursor:pointer; border:3px solid rgba(2,20,38,.35); }
  .cz-cbtn.yes { background:linear-gradient(180deg,#ffd84e,#ffc81f); color:#5a3b00; }
  .cz-cbtn.no { background:#1b3350; color:#cfe0f5; border-color:#2b456b; }
  `;
  document.head.appendChild(s);
}

const pd = (n: number) => `₽${n.toLocaleString()}`;
const coinsHtml = () => `<span class="cz-coins"><img src="/casino/Casino_Token.png"/> ${coinCount()}</span>`;
const balHtml = () => `<span class="cz-coins" data-bal>${pd(player.money)} · <img src="/casino/Casino_Token.png"/> ${coinCount()}</span>`;

/** The slot machine. Bet ₽ (1k/10k/100k), server deducts ₽ + rolls, you win coins. */
export function openSlotMachine(net: CasinoNet) {
  injectCss();
  const ov = document.createElement("div"); ov.className = "cz-ov";
  const CELL = 66; // px per symbol cell (matches .cz-strip .cell height)
  const cells = (syms: string[]) => syms.map((s) => `<div class="cell"><img src="${iconSrc(s)}"/></div>`).join("");
  ov.innerHTML =
    `<div class="cz-box">
      <div class="cz-title"><span>Slot Machine</span>${balHtml()}</div>
      <div class="cz-machine">
        <span class="cz-payarrow l">▶</span><span class="cz-payarrow r">◀</span>
        <div class="cz-reels">
          ${[0,1,2].map((c) => `<div class="cz-reel" data-reel="${c}"><div class="cz-strip">${cells(["cherry","cherry","cherry"])}</div></div>`).join("")}
        </div>
      </div>
      <div class="cz-msg" data-msg>Bet Pokédollars, win Casino Coins!</div>
      <div class="cz-betbar">
        <span class="cz-betlabel">BET</span>
        ${BET_TIERS.map((b, i) => `<button class="cz-betbtn ${i===0?"on":""}" data-bet="${b}">${pd(b)}</button>`).join("")}
      </div>
      <button class="cz-spin" data-spin>SPIN</button>
      <button class="cz-close" data-close>Close</button>
    </div>`;
  document.body.appendChild(ov);

  let bet = BET_TIERS[0], busy = false;
  const $ = (s: string) => ov.querySelector(s) as HTMLElement;
  const reels = [0,1,2].map((c) => ov.querySelector(`[data-reel="${c}"]`) as HTMLElement);
  const strips = reels.map((r) => r.querySelector(".cz-strip") as HTMLElement);
  const setBal = () => { $("[data-bal]").outerHTML = balHtml(); };
  const msg = (t: string) => { const m = $("[data-msg]"); if (m) m.textContent = t; };

  ov.querySelectorAll("[data-bet]").forEach((b) => b.addEventListener("click", () => {
    if (busy) return;
    bet = parseInt((b as HTMLElement).dataset.bet!, 10);
    ov.querySelectorAll("[data-bet]").forEach((x) => x.classList.toggle("on", x === b));
  }));

  // Roll a reel to a stop: replace the strip with N random cells followed by the final
  // three (top/mid/bottom), then transition it upward so those land in the window with
  // a decelerating ease-out — an actual rolling reel.
  const landReel = (c: number, final: string[]) => new Promise<void>((resolve) => {
    const s = strips[c];
    s.classList.remove("spin");
    const N = 7;
    const seq = Array.from({ length: N }, () => rnd()).concat(final);
    s.style.transition = "none";
    s.innerHTML = cells(seq);
    s.style.transform = "translateY(0)";
    void s.offsetHeight; // commit the reset before animating
    s.style.transition = "transform .68s cubic-bezier(.18,.72,.28,1)";
    s.style.transform = `translateY(-${N * CELL}px)`; // land cells N..N+2 (= final) in the window
    setTimeout(resolve, 700);
  });

  $("[data-spin]").addEventListener("click", async () => {
    if (busy) return;
    if (player.money < bet) { msg("Not enough Pokédollars for that bet!"); return; }
    busy = true; reels.forEach((r) => r.classList.remove("win")); msg("Spinning…");
    // Start every reel spinning (seamless loop over the 7 symbols) while the server rolls.
    strips.forEach((s) => { s.style.transition = "none"; s.style.transform = ""; s.innerHTML = cells([...SYM_KEYS, ...SYM_KEYS]); s.classList.add("spin"); });
    const res = await net.spinSlots(bet);
    if (typeof res?.money === "number") player.money = res.money; // authoritative ₽ after the bet
    if (!res?.slots) { strips.forEach((s, c) => { s.classList.remove("spin"); s.style.transition = "none"; s.style.transform = "translateY(0)"; s.innerHTML = cells(["cherry","cherry","cherry"]); void c; }); setBal(); msg(res?.error ?? "Spin failed."); busy = false; return; }
    const { grid, coinsWon } = res.slots;
    // Stop the reels one by one, left to right (each keeps spinning until its turn).
    await Promise.all([0,1,2].map((c) => sleep(c * 420).then(() => landReel(c, grid[c]))));
    if (coinsWon > 0) {
      addItem(COIN, coinsWon); // mirrors the server, which has already put them in the stored bag
      const jack = res.slots.jackpot ? "JACKPOT!! " : "";
      msg(`${jack}You won ${coinsWon.toLocaleString()} coins!`);
      reels.forEach((r) => r.classList.add("win"));
    } else {
      msg("No win. Try again!");
    }
    saveNow(); setBal();
    busy = false;
  });

  const close = () => ov.remove();
  $("[data-close]").addEventListener("click", () => { if (!busy) close(); });
  ov.addEventListener("click", (e) => { if (e.target === ov && !busy) close(); });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A small Buy/Cancel confirm, layered above the casino windows (z-index 220). */
function czConfirm(message: string, onYes: () => void) {
  injectCss();
  const ov = document.createElement("div"); ov.className = "cz-ov cz-confirm-ov";
  ov.innerHTML =
    `<div class="cz-confirm">
      <div class="cz-confirm-msg">${message}</div>
      <div class="cz-confirm-row">
        <button class="cz-cbtn no" data-no>Cancel</button>
        <button class="cz-cbtn yes" data-yes>Buy</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.querySelector("[data-no]")!.addEventListener("click", close);
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
  ov.querySelector("[data-yes]")!.addEventListener("click", () => { close(); onYes(); });
}

/** Prize Corner: spend Casino Tokens on the ORIGINAL game's casinoPrizeShop catalog
 *  (loaded from shops.json). Styled like the Poké Mart (pn-mart2). Priciest first. */
export function openPrizeShop() {
  injectCss();
  const items = [...(getShop("casinoPrizeShop")?.items ?? [])].sort((a, b) => b.cost - a.cost);
  const tok = `<img src="/casino/Casino_Token.png" class="cz-tok"/>`;
  // Natural sizing (like the inventory icons) instead of the mart's forced 32px, which
  // stretched the art and looked zoomed. pn-iv-icon + pn-iconimg = the inventory look.
  const iconFor = (p: { name: string; type: string }) =>
    p.type === "pokemon"
      ? `<img class="cz-monicon" src="/pokemon/front/${speciesKey(p.name)}.png"/>`
      : iconHtml(p.name, "pn-iv-icon");
  const rowHtml = (p: { name: string; cost: number; type: string }, i: number) => `
    <div class="pn-mart2-row"${heldTipAttr(p.name)}>
      <div class="pn-mart2-slot">${iconFor(p)}</div>
      <div class="pn-mart2-name">${p.name}${p.type === "pokemon" ? ` <small class="cz-tag">Pokémon</small>` : ""}</div>
      <button class="pn-mart2-price cz-coinprice" data-prize="${i}">${tok}${p.cost.toLocaleString()}</button>
    </div>`;
  const ov = document.createElement("div"); ov.className = "cz-ov";
  ov.innerHTML =
    `<div class="pn-mart2 cz-prizeshop">
      <div class="pn-mart2-title"><span>Prize Corner</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-mart2-list pn-scroll">${items.map(rowHtml).join("")}</div>
      <div class="pn-mart2-foot"><span class="pn-mart2-moneypill cz-coinpill">${tok}Coins</span><span class="pn-mart2-money" data-bal>${coinCount().toLocaleString()}</span></div>
    </div>`;
  document.body.appendChild(ov);
  attachTips(ov); // held-item description tooltips

  const refresh = () => {
    (ov.querySelector("[data-bal]") as HTMLElement).textContent = coinCount().toLocaleString();
    ov.querySelectorAll<HTMLButtonElement>("[data-prize]").forEach((b) => { b.disabled = coinCount() < items[+b.dataset.prize!].cost; });
  };
  ov.querySelectorAll<HTMLButtonElement>("[data-prize]").forEach((b) => b.addEventListener("click", () => {
    const prize = items[+b.dataset.prize!];
    if (!prize || coinCount() < prize.cost) return;
    czConfirm(`Trade ${prize.cost.toLocaleString()} coins for ${prize.name}?`, async () => {
      if (coinCount() < prize.cost) return; // re-check in case coins changed
      // The purchase is shared with every other token shop — see shopbuy.ts. The server keeps the
      // Prize Corner's own fixed level for prize Pokémon.
      const error = await buyFromTokenShop("casinoPrizeShop", prize, "the Prize Corner");
      if (error) showToast(error, 1400);
      refresh();
    });
  }));
  refresh();
  const close = () => ov.remove();
  ov.querySelector("[data-close]")!.addEventListener("click", close);
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
}
