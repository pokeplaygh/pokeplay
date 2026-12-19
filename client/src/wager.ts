// Battle a trainer: the chooser that opens when you press Battle on someone.
//   Normal        a casual match, nothing at stake;
//   Money wager   both put up the same amount of ₽; the winner takes both (server wager.ts);
//   Card wager    both stake Collector Crypt cards, held by the game during the battle; the winner takes them (cardwager.ts).
// The server decides everything: this file only asks.
import type { Room } from "@colyseus/sdk";
import { player } from "./state";
import { checkStake, checkSettle } from "@pn/shared";
import { showToast } from "./ui";
import { myCards, signChecked, type TradeCard } from "./ccpacks";
import { PLAY_WAGER_BURN_BP, PLAY_MIN } from "@pn/shared";
import { payDeposit, payCardDeposit, playBalance, playReady, playIconHtml, playText } from "./playpay";

let room: Room | undefined;
let el: HTMLDivElement | null = null;
/** Does this server run card wagers? (It says so when asked what is pending.) */
let cardsOpen = false;
export function bindWager(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  table = null; paintTable();
  r.onMessage("wager:table", (m: Table) => { const fresh = !table || table.id !== m.id; table = m; if (fresh) { picking = false; mineList = null; close(); } paintTable(); });
  r.onMessage("wager:end", (m: { message?: string; started?: boolean }) => { table = null; paintTable(); if (m?.message) showToast(m.message, 4200); });
  // Both confirmed: the server built the stake; this wallet signs it once the check has read it.
  r.onMessage("wager:sign", async (m: { id?: string; escrow?: boolean; tx?: string; referee?: string; mine?: string[]; theirs?: string[] }) => {
    const mine = Array.isArray(m?.mine) ? m.mine.map(String) : [], theirs = Array.isArray(m?.theirs) ? m.theirs.map(String) : [];
    // (the check is against what THIS screen shows, not only what the message says)
    const shown = table ? { mine: table.mine.cards.map((c) => c.mint), theirs: table.theirs.cards.map((c) => c.mint) } : null;
    const sameSet = (x: string[], y: string[]) => x.length === y.length && x.every((v) => y.includes(v));
    if (!shown || !sameSet(shown.mine, mine) || !sameSet(shown.theirs, theirs)) { r.send("wager:nosign", {}); return showToast("The stake did not match what is on the table, so it was stopped.", 4500); }
    if (m?.escrow) {
      // The one-signature way: this wallet sends only ITS staked cards to the game's referee wallet.
      const paid = await payCardDeposit("wager", String(m.id ?? ""), shown.mine);
      if (paid.held) return;
      if (paid.pending) return showToast("Your cards were sent; the network is still confirming them.", 4500);
      r.send("wager:nosign", {});
      if (paid.error) showToast(paid.error, 4500);
      return;
    }
    const res = await signChecked(String(m?.tx ?? ""), "the stake", (tx, wallet) => checkStake(tx, wallet, String(m?.referee ?? ""), shown.mine, shown.theirs));
    if (res.sig) return r.send("wager:signed", { sig: res.sig });
    r.send("wager:nosign", {});
    if (res.error) showToast(res.error, 4500);
  });
  r.onMessage("wager:settle", (m: Settle) => showSettle(m));
  r.onMessage("wager:settletx", (m: { id?: string; tx?: string; take?: string[]; back?: string[]; error?: string }) => void onSettleTx(m));
  r.onMessage("wager:settledone", (m: { id?: string; ok?: boolean; message?: string }) => onSettleDone(m));
  r.onMessage("wager:open", (m: { cards?: boolean }) => { cardsOpen = !!m?.cards; });
  // $PLAY wagers: both stakes are paid into the game's referee wallet before the battle (playpay.ts).
  r.onMessage("wager:playfund", (m: Fund) => showFund(m));
  r.onMessage("wager:playpaid", (m: { id?: string; mine?: boolean; both?: boolean }) => { if (!fund || fund.id !== m?.id) return; if (m.both) return closeFund(); fund.paid = !!m.mine; paintFund(); });
  r.onMessage("wager:result", (m: { kind?: string; id?: string; escrow?: boolean; result?: string }) => {
    if (m?.kind === "play" && fund && (!m.id || m.id === fund.id)) closeFund();
    if (m?.kind === "cards" && m.escrow && m.result === "won") showToast("You won the wager! The cards are on their way to your wallet.", 5000);
  });
  r.send("wager:pending", {}); // cards won or to take back from before this login
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
export const pd = (n: number) => `₽${Math.floor(n).toLocaleString("en-US")}`;
/** The most a trainer may put up (server wager.ts WAGER_MAX_MONEY). */
const MAX = 999_999_999;

function close() {
  el?.remove(); el = null;
  window.removeEventListener("keydown", onKey, true);
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  else if (!(e.target instanceof HTMLInputElement)) e.stopPropagation();
}

/** Send the challenge. */
function challenge(name: string, wager?: { kind: "money"; amount: number } | { kind: "cards" } | { kind: "play"; amount: string }) {
  room?.send("pvp:challenge", wager ? { name, wager } : { name });
  close();
}

/** Battle → Normal / Wager. False when offline. */
export function showBattleOptions(name: string): boolean {
  if (!room) return false;
  close();
  el = document.createElement("div");
  el.className = "pn-req-ov pn-wg-ov";
  document.body.appendChild(el);
  el.onclick = (e) => { if (e.target === el) close(); };
  window.addEventListener("keydown", onKey, true);
  const frame = (title: string, body: string) => {
    el!.innerHTML = `<div class="pn-mart2 pn-req pn-wg" role="dialog" aria-label="${esc(title)}">
        <div class="pn-mart2-title"><span>${esc(title)}</span><button class="pn-mart2-close" data-x title="Close"></button></div>
        ${body}
      </div>`;
    el!.querySelector<HTMLElement>("[data-x]")!.onclick = close;
  };
  const option = (k: string, icon: string, title: string, text: string) =>
    `<button class="pn-wg-opt" data-k="${k}"><i>${icon}</i><span><b>${title}</b><small>${text}</small></span></button>`;

  const home = () => {
    frame(`Battle ${name}`, `<div class="pn-wg-list">
        ${option("normal", "⚔️", "Normal", "A friendly battle. Nothing at stake.")}
        ${option("wager", "🏆", "Wager", "Put money or cards on the line. Winner takes all.")}
      </div>`);
    el!.querySelector<HTMLElement>('[data-k="normal"]')!.onclick = () => challenge(name);
    el!.querySelector<HTMLElement>('[data-k="wager"]')!.onclick = kinds;
  };

  const kinds = () => {
    frame("Wager Battle", `<div class="pn-wg-list">
        ${option("money", `<img class="pd" src="/ui/Icon_Pokedollar.png" alt=""/>`, "Money", "You both put up the same amount of ₽.")}
        ${option("cards", `<img class="cc" src="/ui/menu/btn_orangeblue.png" alt=""/>`, "Cards", cardsOpen ? "You both stake Collector Crypt cards." : "Coming soon.")}
        ${option("play", playIconHtml(40).replace("<img ", '<img class="play" '), "$PLAY", playReady() ? `You both stake the same amount of $PLAY. ${PLAY_WAGER_BURN_BP / 100}% of the pot is burned.` : "Coming soon.")}
      </div>
      <div class="pn-wg-foot"><button class="pn-wg-back" data-back>‹ Back</button></div>`);
    el!.querySelector<HTMLElement>('[data-k="money"]')!.onclick = () => money();
    const cardsBtn = el!.querySelector<HTMLButtonElement>('[data-k="cards"]')!;
    if (cardsOpen) cardsBtn.onclick = () => challenge(name, { kind: "cards" }); else cardsBtn.disabled = true;
    el!.querySelector<HTMLElement>("[data-back]")!.onclick = home;
    const playBtn = el!.querySelector<HTMLButtonElement>('[data-k="play"]')!;
    if (playReady()) playBtn.onclick = () => play(); else playBtn.disabled = true;
  };

  // $PLAY: how much each stakes. The stake itself is paid after the other trainer accepts.
  let playHave: number | null = null;
  const play = (typed = "", error = "") => {
    const keep = (1 - PLAY_WAGER_BURN_BP / 10_000);
    frame("$PLAY Wager", `<div class="pn-wg-form">
        <div class="pn-wg-row"><span>Against</span><b>${esc(name)}</b></div>
        <div class="pn-wg-row"><span>Your $PLAY</span><b data-have>${playHave == null ? "…" : playText(playHave)}</b></div>
        <label class="pn-wg-amount"><span>You each stake</span>
          <div><em>${playIconHtml(16)}</em><input data-amount type="text" inputmode="decimal" maxlength="14" autocomplete="off" placeholder="0" value="${esc(typed)}"></div></label>
        <div class="pn-wg-pot">Winner takes <b data-pot>0 $PLAY</b> <small>(${PLAY_WAGER_BURN_BP / 100}% of the pot is burned)</small></div>
        <div class="pn-wg-row"><span>You both pay your stake from your wallet once they accept. A draw gives both stakes back.</span></div>
        ${error ? `<div class="pn-wg-err">${esc(error)}</div>` : ""}
      </div>
      <div class="pn-req-btns"><button class="pn-req-no" data-back>Back</button><button class="pn-req-yes" data-go>Challenge</button></div>`);
    const input = el!.querySelector<HTMLInputElement>("[data-amount]")!, pot = el!.querySelector<HTMLElement>("[data-pot]")!;
    const amount = () => Number(input.value.replace(/,/g, "")) || 0;
    const show = () => { pot.textContent = playText(amount() * 2 * keep); };
    input.oninput = () => { input.value = input.value.replace(/[^\d.]/g, ""); show(); };
    for (const ev of ["keydown", "keyup", "keypress"]) input.addEventListener(ev, (e) => e.stopPropagation());
    const go = () => {
      const n = amount();
      if (!/^\d+(\.\d{1,6})?$/.test(input.value.trim()) || !(n >= PLAY_MIN)) return play(input.value, `Stake ${PLAY_MIN} $PLAY or more.`);
      if (playHave != null && n > playHave) return play(input.value, `You only have ${playText(playHave)}.`);
      challenge(name, { kind: "play", amount: input.value.trim() });
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); else if (e.key === "Escape") close(); });
    el!.querySelector<HTMLElement>("[data-go]")!.onclick = go;
    el!.querySelector<HTMLElement>("[data-back]")!.onclick = kinds;
    show();
    input.focus();
    if (playHave == null) void playBalance().then((r) => { if (typeof r.balance === "number") { playHave = r.balance; const h = el?.querySelector("[data-have]"); if (h) h.textContent = playText(playHave); } });
  };

  const money = (typed = "", error = "") => {
    const have = Math.max(0, Math.floor(player.money || 0));
    const quick = [1_000, 10_000, 100_000, 1_000_000].filter((n) => n <= have);
    frame("Money Wager", `<div class="pn-wg-form">
        <div class="pn-wg-row"><span>Against</span><b>${esc(name)}</b></div>
        <div class="pn-wg-row"><span>Your money</span><b>${pd(have)}</b></div>
        <label class="pn-wg-amount"><span>You each put up</span>
          <div><em>₽</em><input data-amount type="text" inputmode="numeric" maxlength="11" autocomplete="off" placeholder="0" value="${esc(typed)}"></div></label>
        <div class="pn-wg-chips">${quick.map((n) => `<button data-q="${n}">${pd(n)}</button>`).join("")}${have > 0 ? `<button data-q="${Math.min(have, MAX)}">All in</button>` : ""}</div>
        <div class="pn-wg-pot">Winner takes <b data-pot>₽0</b></div>
        ${error ? `<div class="pn-wg-err">${esc(error)}</div>` : ""}
      </div>
      <div class="pn-req-btns"><button class="pn-req-no" data-back>Back</button><button class="pn-req-yes" data-go>Challenge</button></div>`);
    const input = el!.querySelector<HTMLInputElement>("[data-amount]")!, pot = el!.querySelector<HTMLElement>("[data-pot]")!;
    const amount = () => Math.floor(Number(input.value.replace(/[^\d]/g, "")));
    const show = () => {
      const digits = input.value.replace(/[^\d]/g, "").slice(0, 9);
      input.value = digits ? Number(digits).toLocaleString("en-US") : "";
      pot.textContent = pd((amount() || 0) * 2);
    };
    input.oninput = show;
    for (const ev of ["keydown", "keyup", "keypress"]) input.addEventListener(ev, (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); else if (e.key === "Escape") close(); });
    el!.querySelectorAll<HTMLElement>("[data-q]").forEach((b) => (b.onclick = () => { input.value = b.dataset.q!; show(); }));
    const go = () => {
      const n = amount();
      if (!(n >= 1)) return money(input.value, "Enter how much you each put up.");
      if (n > have) return money(input.value, `You only have ${pd(have)}.`);
      challenge(name, { kind: "money", amount: n });
    };
    el!.querySelector<HTMLElement>("[data-go]")!.onclick = go;
    el!.querySelector<HTMLElement>("[data-back]")!.onclick = kinds;
    show();
    input.focus();
  };

  home();
  return true;
}

// ------------------------------------------------------------------ the card wager table
interface WCard { mint: string; name: string; front: string | null; value: number; grade: string | null }
interface WSide { cards: WCard[]; ok: boolean; value: number }
interface Table { id: string; with: string; mine: WSide; theirs: WSide; phase: "picking" | "signing" | "sent"; max: number; note?: string }
let table: Table | null = null;
let tableEl: HTMLDivElement | null = null;
let picking = false;
let mineList: { cards: TradeCard[]; next: string; error?: string; loading?: boolean } | null = null;
const usd = (v: number) => `$${(Number(v) || 0).toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 0 : 2 })}`;
const cardFace = (c: { front: string | null }) => (c.front ? `<img src="${esc(c.front)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"/>` : `<span class="noimg">🃏</span>`);

async function loadMine(more = false) {
  if (mineList?.loading) return;
  const prev = more && mineList ? mineList : null;
  mineList = { cards: prev?.cards ?? [], next: prev?.next ?? "", loading: true };
  paintTable();
  const r = await myCards(prev?.next ?? "");
  mineList = { cards: [...(prev?.cards ?? []), ...r.cards], next: r.next, error: r.error };
  paintTable();
}

function paintTable() {
  if (!table) { tableEl?.remove(); tableEl = null; return; }
  const t = table;
  if (!tableEl) { tableEl = document.createElement("div"); tableEl.className = "pn-req-ov pn-wt-ov"; document.body.appendChild(tableEl); }
  const keep = tableEl.querySelector(".pn-wt-pick")?.scrollTop ?? 0;
  const open = t.phase === "picking";
  const slots = (s: WSide, own: boolean) => Array.from({ length: t.max }, (_, i) => {
    const c = s.cards[i];
    if (c) return `<div class="pn-wt-card" title="${esc(c.name)}${c.grade ? ` · ${esc(c.grade)}` : ""}">${cardFace(c)}<b>${usd(c.value)}</b>${own && open ? `<button class="x" data-off="${esc(c.mint)}" title="Take it back">✕</button>` : ""}</div>`;
    return own && open && i === s.cards.length ? `<button class="pn-wt-card add" data-add><i>＋</i><span>Add card</span></button>` : `<div class="pn-wt-card empty"></div>`;
  }).join("");
  const side = (s: WSide, who: string, own: boolean) => `<div class="pn-wt-side${s.ok ? " ok" : ""}">
      <div class="pn-wt-h"><span>${esc(who)}</span><em>${s.ok ? "✓ Confirmed" : s.cards.length ? "Choosing…" : "No cards yet"}</em></div>
      <div class="pn-wt-slots">${slots(s, own)}</div>
      <div class="pn-wt-total"><span>${s.cards.length} card${s.cards.length === 1 ? "" : "s"}</span><b>${usd(s.value)}</b></div>
    </div>`;
  const status = t.note ?? (t.phase === "signing" ? "Approve the stake in your wallet…" : t.phase === "sent" ? "Both approved. Waiting for Solana…"
    : t.mine.ok && t.theirs.ok ? "Both confirmed…" : t.mine.ok ? `Waiting for ${t.with} to confirm…` : t.theirs.ok ? `${t.with} has confirmed. Check their cards, then Confirm!` : "");
  const staked = new Set(t.mine.cards.map((c) => c.mint));
  const picker = !picking || !open ? "" : `<div class="pn-wt-pickwrap">
      <div class="pn-wt-h"><span>Your cards</span><button class="pn-wt-link" data-pickclose>Done</button></div>
      ${!mineList || (mineList.loading && !mineList.cards.length) ? `<div class="pn-wt-empty">Looking in your wallet…</div>`
      : mineList.error && !mineList.cards.length ? `<div class="pn-wt-empty">${esc(mineList.error)}</div>`
      : !mineList.cards.length ? `<div class="pn-wt-empty">You have no Collector Crypt cards yet.</div>`
      : `<div class="pn-wt-pick pn-scroll">${mineList.cards.map((c) => `<button class="pn-wt-card${staked.has(c.mint) ? " in" : ""}${c.listed ? " listed" : ""}" ${c.listed || staked.has(c.mint) ? "disabled" : ""} data-pick="${esc(c.mint)}" title="${esc(c.name)}${c.listed ? " · listed for sale" : ""}">${cardFace(c)}<b>${c.listed ? "Listed" : staked.has(c.mint) ? "Staked" : usd(c.value)}</b></button>`).join("")}
          ${mineList.next ? `<button class="pn-wt-card add" data-pickmore ${mineList.loading ? "disabled" : ""}><span>${mineList.loading ? "Loading…" : "More"}</span></button>` : ""}</div>`}
    </div>`;
  tableEl.innerHTML = `<div class="pn-mart2 pn-req pn-wt" role="dialog" aria-label="Card Wager">
      <div class="pn-mart2-title"><span>Card Wager</span><button class="pn-mart2-close" data-x title="Call it off"></button></div>
      <div class="pn-wt-body">
        <div class="pn-wt-sides">${side(t.mine, "You stake", true)}<div class="pn-wt-vs">VS</div>${side(t.theirs, `${t.with} stakes`, false)}</div>
        ${picker}
        <div class="pn-wt-rule">The winner of the battle takes the other trainer's cards. The game holds the staked cards until the battle is over.</div>
        ${status ? `<div class="pn-wt-note${t.phase !== "picking" ? " wait" : ""}">${t.phase !== "picking" ? `<i class="pn-wt-spin"></i>` : ""}${esc(status)}</div>` : ""}
      </div>
      <div class="pn-req-btns"><button class="pn-req-no" data-x ${t.phase === "sent" ? "disabled" : ""}>Call it off</button>
        <button class="pn-req-yes" data-ok ${!open || !t.mine.cards.length ? "disabled" : ""}>${t.mine.ok ? "Undo confirm" : "Confirm"}</button></div>
    </div>`;
  const q = <T extends HTMLElement = HTMLElement>(sel: string) => Array.from(tableEl!.querySelectorAll<T>(sel));
  const pick = tableEl.querySelector(".pn-wt-pick"); if (pick) pick.scrollTop = keep;
  q("[data-x]").forEach((b) => (b.onclick = () => room?.send("wager:cancel", {})));
  q("[data-ok]").forEach((b) => (b.onclick = () => room?.send("wager:confirm", t.mine.ok ? { off: true } : {})));
  q("[data-off]").forEach((b) => (b.onclick = () => room?.send("wager:card", { mint: b.dataset.off, off: true })));
  q("[data-add]").forEach((b) => (b.onclick = () => { picking = true; if (!mineList) void loadMine(); else paintTable(); }));
  q("[data-pickclose]").forEach((b) => (b.onclick = () => { picking = false; paintTable(); }));
  q("[data-pickmore]").forEach((b) => (b.onclick = () => void loadMine(true)));
  q("[data-pick]").forEach((b) => (b.onclick = () => { room?.send("wager:card", { mint: b.dataset.pick }); if (t.mine.cards.length + 1 >= t.max) picking = false; }));
}

// ------------------------------------------------------------------ after the battle: collect
interface Settle { id: string; result: "won" | "void"; with: string; take: WCard[]; back: WCard[] }
let settle: { m: Settle; el: HTMLDivElement; busy: boolean; note: string; done: boolean } | null = null;
const waiting: Settle[] = [];

function showSettle(m: Settle) {
  if (!m?.id || settle?.m.id === m.id || waiting.some((w) => w.id === m.id)) return;
  if (settle) { waiting.push(m); return; }
  const el = document.createElement("div");
  el.className = "pn-req-ov pn-wt-ov";
  document.body.appendChild(el);
  settle = { m, el, busy: false, note: "", done: false };
  paintSettle();
}
function closeSettle() {
  settle?.el.remove(); settle = null;
  const next = waiting.shift();
  if (next) showSettle(next);
}
function paintSettle() {
  if (!settle) return;
  const { m, el, busy, note, done } = settle, won = m.result === "won";
  const grid = (cards: WCard[]) => `<div class="pn-wt-slots wide">${cards.map((c) => `<div class="pn-wt-card" title="${esc(c.name)}">${cardFace(c)}<b>${usd(c.value)}</b></div>`).join("")}</div>`;
  el.innerHTML = `<div class="pn-mart2 pn-req pn-wt" role="dialog">
      <div class="pn-mart2-title"><span>${won ? "You won the wager!" : "Wager called off"}</span><button class="pn-mart2-close" data-x title="Later"></button></div>
      <div class="pn-wt-body">
        ${won ? `<div class="pn-wt-win">🏆 You beat <b>${esc(m.with)}</b>. These cards are yours:</div>${grid(m.take)}` : `<div class="pn-wt-win">The battle with <b>${esc(m.with)}</b> did not count. Nobody lost a card.</div>`}
        ${m.back.length ? `<div class="pn-wt-h"><span>${won ? "Your own cards, back to you" : "Your cards, to take back"}</span></div>${grid(m.back)}` : ""}
        <div class="pn-wt-rule">${done ? "" : won ? "Collect them with one approval in your wallet. The network fee is a fraction of a cent of SOL." : "Take them back with one approval in your wallet. The network fee is a fraction of a cent of SOL."}</div>
        ${note ? `<div class="pn-wt-note${busy ? " wait" : ""}">${busy ? `<i class="pn-wt-spin"></i>` : ""}${esc(note)}</div>` : ""}
      </div>
      <div class="pn-req-btns">${done ? `<button class="pn-req-yes" data-x style="grid-column:1/-1">Done</button>`
        : `<button class="pn-req-no" data-x ${busy ? "disabled" : ""}>Later</button><button class="pn-req-yes" data-go ${busy ? "disabled" : ""}>${won ? "Collect cards" : "Take my cards back"}</button>`}</div>
    </div>`;
  el.querySelectorAll<HTMLElement>("[data-x]").forEach((b) => (b.onclick = () => { if (!settle?.busy) closeSettle(); }));
  const go = el.querySelector<HTMLElement>("[data-go]");
  if (go) go.onclick = () => { if (!settle || settle.busy) return; settle.busy = true; settle.note = "Getting it ready…"; paintSettle(); room?.send("wager:settleget", { id: m.id }); };
}
async function onSettleTx(m: { id?: string; tx?: string; take?: string[]; back?: string[]; error?: string }) {
  if (!settle || settle.m.id !== m?.id) return;
  const st = settle, fail = (why: string) => { if (settle !== st) return; st.busy = false; st.note = why; paintSettle(); };
  if (m.error || !m.tx) return fail(m.error ?? "Try again in a moment.");
  // Checked against what the server said this wager was when the window opened: nothing but those cards.
  const take = (m.take ?? []).map(String), back = (m.back ?? []).map(String);
  const known = (list: string[], from: WCard[]) => list.every((x) => from.some((c) => c.mint === x));
  if (!known(take, st.m.take) || !known(back, st.m.back)) return fail("It did not match the wager, so it was stopped.");
  st.note = "Approve it in your wallet…"; paintSettle();
  const res = await signChecked(m.tx, "it", (tx, wallet) => checkSettle(tx, wallet, take, back));
  if (settle !== st) return;
  if (!res.sig) return fail(res.cancelled ? "You did not approve. Nothing changed." : res.error ?? "Your wallet did not approve.");
  st.note = "Waiting for Solana…"; paintSettle();
  room?.send("wager:settled", { id: st.m.id, sig: res.sig });
}
function onSettleDone(m: { id?: string; ok?: boolean; message?: string }) {
  if (!settle || settle.m.id !== m?.id) return;
  settle.busy = false; settle.note = String(m.message ?? ""); settle.done = !!m.ok;
  paintSettle();
}

// --- a $PLAY wager: paying the stake ----------------------------------------------------------------
// Both trainers accepted: each pays their stake into the game's referee wallet, within two minutes.
// The battle starts by itself when both stakes are in; if it doesn't happen, a paid stake comes back.
interface Fund { id: string; amount: number; with: string; ms: number; until?: number; paid?: boolean; busy?: boolean; note?: string }
let fund: Fund | null = null;
let fundEl: HTMLDivElement | null = null;
let fundTick: ReturnType<typeof setInterval> | null = null;
function closeFund() {
  fund = null;
  if (fundTick) { clearInterval(fundTick); fundTick = null; }
  fundEl?.remove(); fundEl = null;
}
function showFund(m: Fund) {
  if (!m?.id) return;
  closeFund(); close();
  fund = { id: String(m.id), amount: Number(m.amount) || 0, with: String(m.with ?? ""), ms: Number(m.ms) || 120_000 };
  fund.until = Date.now() + fund.ms;
  fundEl = document.createElement("div");
  fundEl.className = "pn-req-ov pn-wg-ov";
  document.body.appendChild(fundEl);
  fundTick = setInterval(() => { if (!fund || Date.now() > fund.until! + 15_000) return closeFund(); const t = fundEl?.querySelector("[data-left]"); if (t) t.textContent = `${Math.max(0, Math.ceil((fund.until! - Date.now()) / 1000))}s`; }, 1000);
  paintFund();
}
function paintFund() {
  if (!fund || !fundEl) return;
  const f = fund, keep = 1 - PLAY_WAGER_BURN_BP / 10_000;
  fundEl.innerHTML = `<div class="pn-mart2 pn-req pn-wg" role="dialog" aria-label="$PLAY Wager">
      <div class="pn-mart2-title"><span>$PLAY Wager</span></div>
      <div class="pn-wg-form">
        <div class="pn-wg-row"><span>Against</span><b>${esc(f.with)}</b></div>
        <div class="pn-wg-row"><span>Your stake</span><b>${playIconHtml(15)} ${playText(f.amount)}</b></div>
        <div class="pn-wg-pot">Winner takes <b>${playText(f.amount * 2 * keep)}</b></div>
        <div class="pn-wg-row"><span>${f.paid ? `Your stake is in. Waiting for ${esc(f.with)}'s…` : f.busy ? "Approve the payment in your wallet, then wait a moment while the network confirms it…" : "Pay your stake from your wallet. The battle starts when both stakes are in."}</span><b data-left></b></div>
        ${f.note ? `<div class="pn-wg-err">${esc(f.note)}</div>` : ""}
      </div>
      <div class="pn-req-btns"><button class="pn-req-no" data-cancel${f.busy ? " disabled" : ""}>${f.paid ? "Call it off" : "Cancel"}</button>${f.paid ? "" : `<button class="pn-req-yes" data-pay${f.busy ? " disabled" : ""}>Pay stake</button>`}</div>
    </div>`;
  fundEl.querySelector<HTMLElement>("[data-cancel]")!.onclick = () => { room?.send("wager:playcancel", { id: f.id }); };
  const pay = fundEl.querySelector<HTMLButtonElement>("[data-pay]");
  if (pay) pay.onclick = async () => {
    f.busy = true; f.note = ""; paintFund();
    const r = await payDeposit("wagerquote", { id: f.id });
    if (fund !== f) return; // the wager ended meanwhile
    f.busy = false;
    if (r.held) f.paid = true;
    else if (r.pending) { f.paid = true; f.note = "Your payment was sent; the network is still confirming it."; }
    else if (!r.cancelled) f.note = r.error || "The payment couldn't be made. Nothing was taken.";
    paintFund();
  };
}
