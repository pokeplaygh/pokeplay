// Dev Panel → 🪙 $PLAY (server playtoken.ts). At launch the admin pastes the mint here: from then on
// Credits sell for $PLAY only, and every $PLAY paid is burned from the burn wallet. Shows whether the
// burn wallet's key is installed, its SOL for fees, what is waiting to burn, and every burn so far.
import { playIconHtml } from "./playpay";

interface Status {
  on: boolean; mint: string; program: string; decimals: number; paused: boolean; burnWallet: string;
  key: "ok" | "missing" | "damaged" | "wrong wallet" | "test"; sol: number | null; waiting: number | null; price: number | null; priceSrc: string;
  burned: number; burns: { at: number; amount: number; sig: string }[]; pending: number; lastError: string; paymentsOff: boolean; setAt: number; setBy: string;
  /** The launch watcher (server playlaunch.ts), sent to the admin only. */
  launch?: { wallet: string; watching: boolean; paused?: boolean; found: { mint: string; name: string; at: number } | null; lastCheck: number; lastError: string; note: string };
  /** The creator rewards waiting on Pump.fun (server pumpclaim.ts), sent to the admin only. */
  claim?: { wallet: string; waiting: number | null; busy: boolean; note: string; last: { at: number; sol: number; sig: string } | null };
  /** $PLAY between players (server playescrow.ts): the referee wallet that holds stakes, bids and payments. */
  escrow?: { referee: string; sol: number | null; balance: number | null; cards?: { held: number; inFlight: number; queued: number; stuck: string; lastError: string }; held: number; owed: number; burned: number; inFlight: number; queued: number; stuck: string; lastError: string; short: boolean };
}
type Send = (type: string, m?: Record<string, unknown>) => void;

let st: Status | null = null;
let draftMint = "";
export function onPlayStatus(m: Status) { if (m && typeof m === "object") st = m; }

import { esc } from "./esc";
const num = (n: number | null, d = 0) => (n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d }));
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const KEY_TEXT: Record<Status["key"], string> = {
  ok: "✅ installed",
  missing: "❌ not installed: nothing can be burned until it is",
  damaged: "❌ the file can't be read: paste the key again",
  "wrong wallet": "❌ that key belongs to a different wallet",
  test: "🧪 test route: not needed. Payments land in this wallet and nothing is burned",
};

export function playTabHtml(armLabel: (key: string, label: string) => string): string {
  if (!st) return `<div class="pn-dev-scroll"><div class="pn-dev-empty">Loading $PLAY…</div></div>`;
  const s = st;
  const state = !s.on ? "Not live: Credits sell for SOL." : s.paused ? "⏸ Paused: players can't buy Credits or pay each other in $PLAY. You (admin) still can buy Credits: try one purchase, then press Resume." : "✅ Live: Credits sell for $PLAY only.";
  return `<div class="pn-dev-scroll"><div class="pn-dev-cards">
    <div class="pn-dev-card"><h4>${playIconHtml(18)} $PLAY · PokePlay</h4>
      <p>${esc(state)}${s.paymentsOff ? " (Purchases are off on this test server.)" : ""}</p>
      ${s.on ? `<p>Mint <code>${esc(s.mint)}</code> · ${s.program.startsWith("Tokenz") ? "Token-2022" : "SPL Token"} · ${s.decimals} decimals${s.setBy ? ` · set by ${esc(s.setBy)} ${esc(when(s.setAt))}` : ""}</p>
        <p>Price: ${s.price ? `$${s.price.toPrecision(4)} (${esc(s.priceSrc)}) · 100 Credits ≈ ${num(1 / s.price)} PLAY` : "not available right now"}</p>` : ""}
      <p>${s.on ? "Change or clear the mint (clearing puts Credits back on SOL):" : "At launch, paste the token's mint address (its contract address on Pump.fun) and press Go live."}</p>
      <div class="pn-dev-rowf"><input class="pn-dev-input" data-f="playmint" placeholder="Mint address" value="${esc(draftMint || s.mint)}"/>
        <button class="pn-dev-btn green" data-playmint>${s.on ? "Save" : "Go live"}</button>
        ${s.on ? `<button class="pn-dev-btn red" data-playclear>${armLabel("playclear", "Clear")}</button>` : ""}</div>
      ${s.on ? `<div class="pn-dev-rowf">${s.paused ? `<button class="pn-dev-btn green" data-playpause="0">▶ Resume sales</button>` : `<button class="pn-dev-btn amber" data-playpause="1">⏸ Pause sales</button>`}</div>` : ""}</div>
    ${s.launch ? `<div class="pn-dev-card"><h4>🚀 Launch watcher</h4>
      <p>Give it the wallet $PLAY will be launched from. The moment that wallet creates a token with the ticker <b>PLAY</b>, the game sets it as $PLAY by itself (the same as pasting the mint above and pressing Go live). Only a launch that wallet signed counts. Sales open <b>at once</b>: every player's Credit Shop switches from SOL to $PLAY by itself. Pause sales above if anything looks wrong.</p>
      <p>${s.launch.found ? `✅ Launch found ${esc(when(s.launch.found.at))}: “${esc(s.launch.found.name)}” <code>${esc(s.launch.found.mint)}</code>`
        : s.launch.watching ? `👀 Watching${s.launch.lastCheck ? ` · last looked ${esc(when(s.launch.lastCheck))}` : ""}`
        : s.launch.paused ? "Paused: it keeps the wallet and asks nothing. A launch will not be picked up until you press Resume."
        : s.launch.wallet ? (s.on ? "Not watching: a token is already set." : "Not watching.") : "Off: no launch wallet set."}</p>
      ${s.launch.note ? `<p style="color:#ffcf7a">${esc(s.launch.note)}</p>` : ""}
      ${s.launch.lastError && !s.launch.paused ? `<p style="color:#ff8a80">Last problem: ${esc(s.launch.lastError)}</p>` : ""}
      <div class="pn-dev-rowf"><input class="pn-dev-input" data-f="playlauncher" placeholder="Launch wallet address" value="${esc(s.launch.wallet)}"/>
        <button class="pn-dev-btn green" data-playlauncher>Watch</button>
        ${s.launch.paused ? `<button class="pn-dev-btn green" data-launchpause="0">Resume</button>` : s.launch.watching ? `<button class="pn-dev-btn amber" data-launchpause="1">Pause</button>` : ""}
        ${s.launch.wallet ? `<button class="pn-dev-btn red" data-playlauncheroff>Stop</button>` : ""}</div></div>` : ""}
    ${s.claim ? `<div class="pn-dev-card"><h4>💰 Creator rewards</h4>
      <p>Pump.fun sets a little SOL aside for you on every $PLAY trade. Claiming puts it in your PLAY wallet, which pays for the event packs. It never happens by itself: only when you press the button (or claim on Pump.fun).</p>
      ${s.claim.waiting != null ? `<p>Waiting for you: <b>${num(s.claim.waiting, 4)}</b> SOL</p>` : ""}
      ${s.claim.note ? `<p style="color:#ffcf7a">${esc(s.claim.note)}</p>` : ""}
      ${s.claim.last ? `<p>Last claim here: about ${num(s.claim.last.sol, 4)} SOL, ${esc(when(s.claim.last.at))} · <a href="https://solscan.io/tx/${esc(s.claim.last.sig)}" target="_blank" rel="noopener" style="color:#7fb4ff">${esc(s.claim.last.sig.slice(0, 10))}…</a></p>` : ""}
      <div class="pn-dev-rowf"><button class="pn-dev-btn green" data-playclaim${s.claim.waiting != null && s.claim.waiting >= 0.001 && !s.claim.busy ? "" : " disabled"}>${s.claim.busy ? "Claiming…" : "💰 Claim now"}</button><button class="pn-dev-btn" data-playrefresh>↻ Refresh</button></div></div>` : ""}
    <div class="pn-dev-card"><h4>${s.key === "test" ? "🧪 Test wallet (stands in for the burn wallet)" : "🔥 Burn wallet"}</h4>
      <p><code>${esc(s.burnWallet)}</code></p>
      <p>Key: ${esc(KEY_TEXT[s.key] ?? s.key)}</p>
      <p>SOL for fees: <b>${num(s.sol, 4)}</b>${s.sol != null && s.sol < 0.01 ? " ⚠ send it about 0.05 SOL: every burn costs a tiny fee" : ""}</p>
      ${s.on ? `<p>Waiting to burn: <b>${num(s.waiting)}</b> PLAY · Burned so far: <b>${num(s.burned)}</b> PLAY${s.pending ? ` · ${s.pending} payment(s) still confirming` : ""}</p>` : ""}
      ${s.lastError ? `<p style="color:#ff8a80">Last burn problem: ${esc(s.lastError)}</p>` : ""}
      <p>Burning is automatic: soon after every purchase, and a sweep every 10 minutes.</p>
      ${s.on ? `<div class="pn-dev-rowf"><button class="pn-dev-btn" data-playburn>🔥 Burn now</button><button class="pn-dev-btn" data-playrefresh>↻ Refresh</button></div>` : `<div class="pn-dev-rowf"><button class="pn-dev-btn" data-playrefresh>↻ Refresh</button></div>`}</div>
    ${s.escrow ? `<div class="pn-dev-card"><h4>🤝 Player escrow (wagers, market, trades)</h4>
      <p>Wager stakes, auction bids, market purchases and trade payments in $PLAY are paid into the game's referee wallet, which pays them out again by itself (winner, seller, refunds) and burns 2.5% of wager pots and market sales.</p>
      <p><code>${esc(s.escrow.referee)}</code></p>
      <p>SOL for fees: <b>${num(s.escrow.sol, 4)}</b>${s.escrow.sol != null && s.escrow.sol < 0.02 ? " ⚠ send it about 0.1 SOL: it pays the fee of every payout and refund, and nothing can be paid out without it" : ""}</p>
      ${s.on ? `<p>In the wallet: <b>${num(s.escrow.balance, 2)}</b> PLAY · held for players: <b>${num(s.escrow.held, 2)}</b> · being paid out: <b>${num(s.escrow.owed, 2)}</b> (${s.escrow.queued} payout${s.escrow.queued === 1 ? "" : "s"}) · payments arriving: ${s.escrow.inFlight} · burned from wagers and sales: <b>${num(s.escrow.burned, 2)}</b></p>` : ""}
      ${s.escrow.cards ? `<p>Collector Crypt cards (card wagers and card trades use the same wallet): held for players: <b>${s.escrow.cards.held}</b> · being sent out: <b>${s.escrow.cards.queued}</b> · arriving: ${s.escrow.cards.inFlight}</p>${s.escrow.cards.stuck || s.escrow.cards.lastError ? `<p style="color:#ffcf7a">A card payout is waiting: ${esc(s.escrow.cards.stuck || s.escrow.cards.lastError)}</p>` : ""}` : ""}
      ${s.escrow.short ? `<p style="color:#ff8a80">⚠ The wallet holds less $PLAY than it owes players. Pause sales and look into it.</p>` : ""}
      ${s.escrow.stuck ? `<p style="color:#ffcf7a">A payout is waiting: ${esc(s.escrow.stuck)}</p>` : ""}
      ${s.escrow.lastError ? `<p style="color:#ff8a80">Last problem: ${esc(s.escrow.lastError)}</p>` : ""}</div>` : ""}
    ${s.burns.length ? `<div class="pn-dev-card"><h4>📜 Recent burns</h4>${s.burns.map((b) => `<div style="font-size:12px;padding:3px 0;color:#8b94aa">${esc(when(b.at))} · <b style="color:#cfd6e6">${num(b.amount)} PLAY</b> · <a href="https://solscan.io/tx/${esc(b.sig)}" target="_blank" rel="noopener" style="color:#7fb4ff">${esc(b.sig.slice(0, 10))}…</a></div>`).join("")}</div>` : ""}
  </div></div>`;
}

export function wirePlayTab(w: HTMLElement, send: Send, say: (ok: boolean, text: string) => void, confirmFirst: (key: string, act: () => void) => void) {
  const input = w.querySelector<HTMLInputElement>('[data-f="playmint"]');
  if (input) input.oninput = () => { draftMint = input.value; };
  const go = w.querySelector<HTMLButtonElement>("[data-playmint]");
  if (go) go.onclick = () => {
    const mint = (input?.value ?? "").trim();
    if (!mint) return say(false, "Paste the mint address first.");
    say(true, "Checking the token on Solana…");
    draftMint = "";
    send("dev:play:mint", { mint });
  };
  const clear = w.querySelector<HTMLButtonElement>("[data-playclear]");
  if (clear) clear.onclick = () => confirmFirst("playclear", () => { draftMint = ""; send("dev:play:mint", { mint: "" }); });
  w.querySelectorAll<HTMLButtonElement>("[data-playpause]").forEach((b) => (b.onclick = () => send("dev:play:pause", { paused: b.dataset.playpause === "1" })));
  const burn = w.querySelector<HTMLButtonElement>("[data-playburn]");
  if (burn) burn.onclick = () => { burn.disabled = true; say(true, "Burning… this takes a few seconds."); send("dev:play:burn"); };
  const claim = w.querySelector<HTMLButtonElement>("[data-playclaim]");
  if (claim) claim.onclick = () => { claim.disabled = true; say(true, "Claiming… this can take up to a minute."); send("dev:play:claim"); };
  const lw = w.querySelector<HTMLInputElement>('[data-f="playlauncher"]');
  const watch = w.querySelector<HTMLButtonElement>("[data-playlauncher]");
  if (watch) watch.onclick = () => { const wallet = (lw?.value ?? "").trim(); if (!wallet) return say(false, "Paste the launch wallet's address first."); send("dev:play:launcher", { wallet }); };
  const stop = w.querySelector<HTMLButtonElement>("[data-playlauncheroff]");
  if (stop) stop.onclick = () => send("dev:play:launcher", { wallet: "" });
  w.querySelectorAll<HTMLButtonElement>("[data-launchpause]").forEach((b) => (b.onclick = () => send("dev:play:launchpause", { paused: b.dataset.launchpause === "1" })));
  w.querySelectorAll<HTMLButtonElement>("[data-playrefresh]").forEach((b) => (b.onclick = () => send("dev:play")));
}
