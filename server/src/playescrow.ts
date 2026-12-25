// $PLAY between players: the ESCROW (shared playtoken.ts says why). Wagers, the Global Market and
// trades never move $PLAY from player to player directly. Each player's stake, bid or payment is one
// DEPOSIT into the game's referee wallet (the wallet that already holds staked cards, cardwager.ts),
// signed by that one player and checked exactly like a Credits payment. What happens next is a
// PAYOUT the game makes from the referee wallet, signed by the referee alone: the pot to the winner,
// the price to the seller, a refund when something falls through, and the burn.
//
// THE RULES THIS FILE KEEPS (it is real money):
//   - A deposit is "held" only once Solana has confirmed it. Nothing is ever paid out against a
//     deposit that isn't held, and a held deposit is released exactly once (`release`, by `ref`).
//   - What goes out for a release is exactly what came in for it: payouts + burn = the deposits.
//   - Everything is on disk (play-escrow.json) BEFORE anything is sent, so a restart picks up where
//     it was: deposits in flight are watched, payouts in flight are finished, never sent twice.
//   - A deposit that lands for something that is no longer there (the wager timed out, the item
//     was sold) is refunded by itself: the feature's `held` handler says "keep" or "refund".
//   - A payout never opens a token account (that would let rent be farmed from the referee): a
//     payee without one is paid as soon as they have one. Depositors always have one; a seller's is
//     opened by the buyer's own payment.
// The referee pays the network fee of payouts (about 0.000005 SOL each), so it needs a little SOL.
import { readBook } from "./books.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  base58, buildRawTx, parseTx, checkPlayBuy, createAtaIdempotent, transferChecked, burnChecked, memoIx,
  computeLimitIx, computePriceIx, PLAY_CU_LIMIT, PLAY_CU_PRICE, playDepositMemo, playUi, type RawIx,
} from "@pn/shared";
import { rpc } from "./collectorcrypt.js";
import { ataOf, holdings, txLanded, playMint, playPaymentsOff, playTestDest } from "./playtoken.js";
import { refereeAddress, refereeSignTx } from "./cardwager.js";
import { verifyBytes } from "./wallet-auth.js";

export type Purpose = "wager" | "buy" | "bid" | "trade";
export interface Deposit {
  id: string; wallet: string; raw: string; purpose: Purpose; ref: string;
  /** sent: in flight. held: confirmed, in the referee wallet. released: paid out or refunded. failed: never landed. */
  state: "sent" | "held" | "released" | "failed";
  sig: string; tx: string; lastValid: number; at: number;
}
interface Pay { wallet: string; raw: string }
interface Payout {
  id: string; ref: string; to: Pay[]; burn: string; at: number;
  state: "queued" | "sent" | "done";
  sig?: string; tx?: string; lastValid?: number; sentAt?: number; doneAt?: number; note?: string;
}
interface State { deposits: Record<string, Deposit>; payouts: Payout[]; burned: string }

const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "play-escrow.json");
let state: State | null = null;
function load(): State {
  if (state) return state;
  const r = readBook(FILE()) as any;
  state = { deposits: r?.deposits && typeof r.deposits === "object" ? r.deposits : {}, payouts: Array.isArray(r?.payouts) ? r.payouts : [], burned: String(r?.burned ?? "0") };
  return state!;
}
/** Written whole, atomically. Throws if it can't be: callers then do NOT go on to send anything. */
function save() {
  const s = load();
  // Finished business is trimmed: released/failed deposits and done payouts older than 14 days.
  const old = Date.now() - 14 * 86_400_000;
  for (const [k, d] of Object.entries(s.deposits)) if ((d.state === "released" || d.state === "failed") && d.at < old) delete s.deposits[k];
  s.payouts = s.payouts.filter((p) => p.state !== "done" || (p.doneAt ?? p.at) > old);
  const f = FILE();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + ".tmp", JSON.stringify(s));
  fs.renameSync(f + ".tmp", f);
}
const trySave = (): boolean => { try { save(); return true; } catch (e) { console.error("[escrow] could not save play-escrow.json", e); return false; } };
const logLine = (o: Record<string, unknown>) => { try { fs.appendFileSync(path.join(process.env.PP_DATA_DIR || process.cwd(), "play-escrow.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n"); } catch { /* the state file has it */ } };

// ── what features plug in ─────────────────────────────────────────────────────────────────────────
interface Handler {
  /** The deposit is confirmed and in the referee wallet. "keep": the feature has it (and will release
   *  it); "refund": it isn't wanted any more. Called again after a restart for every deposit still
   *  held, so it must give the same answer for a deposit it already has. */
  held: (d: Deposit) => "keep" | "refund";
  /** The deposit never landed: nothing was taken from the player. */
  failed?: (d: Deposit) => void;
}
const handlers: Partial<Record<Purpose, Handler>> = {};
export function onDeposits(purpose: Purpose, h: Handler) {
  handlers[purpose] = h;
  // Deposits of this kind that were waiting for someone to answer for them (after a restart the
  // game room, which answers, only exists once the first trainer is back) are offered now.
  setTimeout(() => { for (const d of Object.values(load().deposits)) if (d.purpose === purpose && d.state === "held") offer(d); }, 3_000).unref?.();
}
/** Told about every payout that has landed (the room tells the trainers, if online). */
let paidOut: (p: { ref: string; to: Pay[]; burn: string; sig: string }) => void = () => {};
export function onPayout(fn: typeof paidOut) { paidOut = fn; }

export const escrowOn = () => !!playMint().mint && !playPaymentsOff();
/** Is any player's $PLAY in the referee wallet's care right now (held, on its way in, or owed out)?
 *  While it is, the token must not be changed: what is owed would be paid in the wrong one. */
export const escrowBusy = (): boolean => { const s = load(); return Object.values(s.deposits).some((d) => d.state === "held" || d.state === "sent") || s.payouts.some((p) => p.state !== "done"); };
export const depositById = (id: string): Deposit | undefined => load().deposits[id];
export const depositsFor = (ref: string): Deposit[] => Object.values(load().deposits).filter((d) => d.ref === ref);
/** This player's live deposit for `ref` (in flight or held), if any. */
export const liveDeposit = (ref: string, wallet: string) => depositsFor(ref).find((d) => d.wallet === wallet && (d.state === "sent" || d.state === "held"));

// ── deposits ──────────────────────────────────────────────────────────────────────────────────────
interface Quote { id: string; wallet: string; raw: bigint; purpose: Purpose; ref: string; dest: string; memo: string; open?: { ata: string; owner: string }; lastValid: number; at: number; submitted?: boolean }
const quotes = new Map<string, Quote>();
const QUOTE_MS = 2 * 60_000;
const no = (error: string) => ({ error });

/** Step 1: the exact payment of `raw` $PLAY from this player into the referee wallet, for their
 *  wallet to sign. `payee`: a trainer this deposit will end up paying (a seller): their token account
 *  is opened by this payment if they have none, at the payer's cost. */
export async function quoteDeposit(wallet: string, raw: bigint, purpose: Purpose, ref: string, payee?: string): Promise<{ id?: string; tx?: string; raw?: string; amount?: number; dest?: string; memo?: string; open?: { ata: string; owner: string }; error?: string }> {
  const c = playMint();
  if (!wallet) return no("Log in with your wallet first.");
  if (playPaymentsOff()) return no("$PLAY payments are off on this test server.");
  if (!c.mint) return no("$PLAY isn't live yet.");
  if (c.paused) return no("$PLAY payments are paused for a moment. Try again later.");
  if (raw <= 0n) return no("That isn't an amount of $PLAY.");
  if (liveDeposit(ref, wallet)) return no("Your payment for this is already on its way.");
  let from: { account: string; raw: bigint } | undefined;
  try { from = (await holdings(wallet))[0]; } catch { return no("Couldn't reach the Solana network. Try again."); }
  const need = playUi(raw, c.decimals);
  if (!from || from.raw < raw) return no(`You need ${need.toLocaleString("en-US", { maximumFractionDigits: 6 })} $PLAY, and you have ${playUi(from?.raw ?? 0n, c.decimals).toLocaleString("en-US", { maximumFractionDigits: 2 })}.`);
  const referee = refereeAddress();
  const id = crypto.randomBytes(6).toString("hex");
  const dest = ataOf(referee, c.mint, c.program);
  const memo = playDepositMemo(purpose, id);
  const open = payee && payee !== wallet ? { ata: ataOf(payee, c.mint, c.program), owner: payee } : undefined;
  let bh: any;
  try { bh = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]))?.value; } catch { return no("Couldn't reach the Solana network. Try again."); }
  if (!bh?.blockhash || !Number(bh.lastValidBlockHeight)) return no("Couldn't reach the Solana network. Try again.");
  const tx = buildRawTx(wallet, bh.blockhash, [
    computeLimitIx(PLAY_CU_LIMIT), computePriceIx(PLAY_CU_PRICE),
    createAtaIdempotent(wallet, dest, referee, c.mint, c.program),
    ...(open ? [createAtaIdempotent(wallet, open.ata, open.owner, c.mint, c.program)] : []),
    transferChecked(c.program, from.account, c.mint, dest, wallet, raw, c.decimals),
    memoIx(memo),
  ]);
  const b64 = Buffer.from(tx).toString("base64");
  try {
    const sim = await rpc("simulateTransaction", [b64, { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
    if (sim?.value?.err) {
      const logs = (sim.value.logs ?? []).join(" ");
      console.warn(`[escrow] a ${purpose} deposit quote for ${wallet.slice(0, 6)}… would fail: ${JSON.stringify(sim.value.err)} ${logs.slice(-400)}`);
      return no(/insufficient lamports|insufficient funds for fee|AccountNotFound/i.test(logs + JSON.stringify(sim.value.err))
        ? "Your wallet needs a little SOL for the network fee." : "This payment would fail right now, so it wasn't started. Nothing was taken.");
    }
  } catch { return no("Couldn't reach the Solana network. Try again."); }
  for (const [k, q] of quotes) if (Date.now() - q.at > QUOTE_MS) quotes.delete(k);
  quotes.set(id, { id, wallet, raw, purpose, ref, dest, memo, open, lastValid: Number(bh.lastValidBlockHeight) || 0, at: Date.now() });
  return { id, tx: b64, raw: raw.toString(), amount: need, dest, memo, open };
}

/** Step 2: the payment signed by the player's wallet. Checked again whole (a wallet may add its own
 *  guard instructions), recorded, sent, and waited for briefly. `held`: it is in. `pending`: the
 *  network is still confirming it; the feature is told by itself when it lands. */
export async function submitDeposit(wallet: string, id: string, txB64: string): Promise<{ held?: boolean; pending?: boolean; deposit?: string; error?: string }> {
  const q = quotes.get(id);
  if (!q || q.wallet !== wallet || Date.now() - q.at > QUOTE_MS) return no("That payment has expired. Nothing was taken. Try again.");
  if (q.submitted) return no("That payment is already being sent.");
  if (typeof txB64 !== "string" || txB64.length < 100 || txB64.length > 2200) return no("That payment couldn't be read. Nothing was taken.");
  if (liveDeposit(q.ref, wallet)) return no("Your payment for this is already on its way.");
  const c = playMint();
  let tx: Uint8Array, sig: Uint8Array;
  try {
    tx = new Uint8Array(Buffer.from(txB64, "base64"));
    const wire = parseTx(tx);
    const bad = checkPlayBuy(wire, wallet, { mint: c.mint, program: c.program, decimals: c.decimals, dest: q.dest, destOwner: refereeAddress(), open: q.open, amount: q.raw, memo: q.memo }, true);
    if (bad) return no("Your wallet changed the payment in a way the game can't accept. Nothing was taken.");
    sig = wire.signatures[0];
    if (!sig || sig.length !== 64 || !verifyBytes(wallet, wire.message, sig)) return no("Your wallet's approval didn't check out. Nothing was taken.");
  } catch { return no("That payment couldn't be read. Nothing was taken."); }
  q.submitted = true;
  const s = load();
  const d: Deposit = { id, wallet, raw: q.raw.toString(), purpose: q.purpose, ref: q.ref, state: "sent", sig: base58(sig), tx: Buffer.from(tx).toString("base64"), lastValid: q.lastValid, at: Date.now() };
  if (s.deposits[id] || Object.values(s.deposits).some((x) => x.sig === d.sig)) return no("That payment is already being handled.");
  s.deposits[id] = d;
  if (!trySave()) { delete s.deposits[id]; return no("The payment couldn't be started. Nothing was taken. Try again."); }
  quotes.delete(id);
  try { await rpc("sendTransaction", [d.tx, { encoding: "base64", skipPreflight: true, maxRetries: 5 }]); }
  catch (e) { console.error("[escrow] send failed", String((e as Error)?.message ?? e).slice(0, 200)); }
  const until = Date.now() + 25_000;
  for (let i = 0; Date.now() < until; i++) {
    await new Promise((r) => setTimeout(r, 2_500));
    await watchDeposit(id);
    if (d.state === "held" || d.state === "released") return { held: true, deposit: id };
    if (d.state === "failed") return no("The payment didn't go through, so nothing was taken. Try again.");
    if (i % 2 === 1) { try { await rpc("sendTransaction", [d.tx, { encoding: "base64", skipPreflight: true, maxRetries: 0 }]); } catch { /* the next try */ } }
  }
  return { pending: true, deposit: id };
}

const busy = new Set<string>();
/** Move one in-flight deposit on: held (and offered to its feature) or failed. */
async function watchDeposit(id: string) {
  const d = load().deposits[id];
  if (!d || d.state !== "sent" || busy.has(id)) return;
  busy.add(id);
  try {
    const r = await txLanded(d.sig, d.lastValid, d.at);
    if (r === "wait") return;
    if (r === "yes") {
      d.state = "held";
      if (!trySave()) { d.state = "sent"; return; } // decided again on the next look
      logLine({ deposit: id, wallet: d.wallet, raw: d.raw, purpose: d.purpose, ref: d.ref, sig: d.sig, state: "held" });
      offer(d);
    } else {
      d.state = "failed"; trySave();
      logLine({ deposit: id, wallet: d.wallet, raw: d.raw, purpose: d.purpose, ref: d.ref, sig: d.sig, state: "failed", why: r });
      try { handlers[d.purpose]?.failed?.(d); } catch (e) { console.error("[escrow] failed-handler threw", e); }
    }
  } finally { busy.delete(id); }
}
/** Ask the feature whether it still wants a held deposit; refund it if not (or if nobody answers). */
function offer(d: Deposit) {
  if (d.state !== "held") return;
  // Nobody to ask yet (the game room isn't up): it stays held, and is offered when there is. Never
  // refunded unasked: it may be an auction's top bid.
  const h = handlers[d.purpose];
  if (!h) return;
  let want: "keep" | "refund" = "refund";
  try { want = h.held(d) ?? "refund"; } catch (e) { console.error("[escrow] held-handler threw: the deposit stays held", e); return; }
  if (want === "refund") refund(d.id, "not wanted");
}

// ── releases: a held deposit leaves the referee wallet, once ──────────────────────────────────────
/** Pay out what these held deposits hold: `to` + `burn` must add up to exactly their total. Safe to
 *  call again with the same `ref` (nothing happens the second time). Returns why it couldn't, or null. */
export function release(ref: string, depositIds: string[], to: { wallet: string; raw: bigint }[], burn = 0n): string | null {
  const s = load();
  const deps = depositIds.map((id) => s.deposits[id]);
  // Already done: idempotent. But never "done" for a deposit that is still held: that would be a
  // second payment riding on the first one's name, and its tokens would stay here for ever.
  if (s.payouts.some((p) => p.ref === ref)) return deps.some((d) => d?.state === "held") ? "that was already paid out with another deposit" : null;
  if (deps.some((d) => !d || d.state !== "held")) return "a deposit for that isn't held";
  if (new Set(depositIds).size !== depositIds.length) return "a deposit is named twice";
  const total = deps.reduce((t, d) => t + BigInt(d.raw), 0n);
  if (burn < 0n || to.some((p) => p.raw < 0n || !p.wallet)) return "a negative payout";
  const out = to.reduce((t, p) => t + p.raw, 0n) + burn;
  if (out !== total) return `the payout (${out}) isn't what was deposited (${total})`;
  const pays = to.filter((p) => p.raw > 0n).map((p) => ({ wallet: p.wallet, raw: p.raw.toString() }));
  for (const d of deps) d.state = "released";
  s.payouts.push({ id: crypto.randomBytes(6).toString("hex"), ref, to: pays, burn: burn.toString(), at: Date.now(), state: pays.length || burn > 0n ? "queued" : "done" });
  try { save(); } catch (e) {
    for (const d of deps) d.state = "held";
    s.payouts.pop();
    console.error("[escrow] could not record a release", e);
    return "the release couldn't be recorded";
  }
  logLine({ release: ref, deposits: depositIds, to: pays, burn: burn.toString() });
  soon();
  return null;
}
/** Give one held deposit back to whoever made it. */
export function refund(id: string, why = ""): string | null {
  const d = load().deposits[id];
  if (!d) return "no such deposit";
  if (d.state !== "held") return d.state === "released" ? null : "that deposit isn't held";
  if (why) console.log(`[escrow] refunding ${d.purpose} deposit ${id} (${why})`);
  return release(`refund:${id}`, [id], [{ wallet: d.wallet, raw: BigInt(d.raw) }]);
}

// ── payouts: sent by the referee, one at a time, never twice ──────────────────────────────────────
let working = false, timer: ReturnType<typeof setTimeout> | null = null, lastError = "";
function soon(ms = 500) { if (!timer) timer = setTimeout(() => { timer = null; void work(); }, ms); }

async function work() {
  if (working) return;
  working = true;
  try {
    const s = load();
    for (const p of s.payouts) {
      if (p.state === "done") continue;
      if (playPaymentsOff() || !playMint().mint) break;
      // One at a time; one that can't go yet (a payee with no $PLAY account, a busy network) never
      // holds up the ones behind it.
      try { await advance(p); }
      catch (e) { lastError = String((e as Error)?.message ?? e).slice(0, 160); console.error("[escrow] payout", p.ref, lastError); }
    }
  } finally { working = false; }
  if (load().payouts.some((p) => p.state !== "done")) soon(15_000);
}

/** Did a transaction carrying this payout's memo go through? Read from the referee wallet's history. */
async function paidByMemo(payoutId: string, referee: string): Promise<"yes" | "no" | "unknown"> {
  try {
    const want = `PokePlay payout ${payoutId}`;
    let before: string | undefined;
    for (let page = 0; page < 3; page++) {
      const list = await rpc("getSignaturesForAddress", [referee, { limit: 1000, commitment: "confirmed", ...(before ? { before } : {}) }]);
      if (!Array.isArray(list)) return "unknown";
      if (list.some((x: any) => !x.err && typeof x.memo === "string" && x.memo.includes(want))) return "yes";
      if (list.length < 1000) return "no";
      before = list[list.length - 1].signature;
    }
    return "unknown"; // too much history to be sure: a person looks (the Dev Panel shows it waiting)
  } catch { return "unknown"; }
}

/** Move one payout on. True when it is done (the next one may go). */
async function advance(p: Payout): Promise<boolean> {
  const c = playMint();
  const referee = refereeAddress();
  if (p.state === "sent" && p.sig) {
    const r = await txLanded(p.sig, p.lastValid ?? 0, p.sentAt ?? p.at);
    if (r === "wait") { try { await rpc("sendTransaction", [p.tx, { encoding: "base64", skipPreflight: true, maxRetries: 0 }]); } catch { /* next look */ } return false; }
    // "no" means the network has no record of it after its time ran out. Before it is built again,
    // the referee wallet's own history is searched for this payout's memo (unique to it): if any
    // transaction carrying it went through, it was paid, and it is never paid twice. If the history
    // can't be read, it waits.
    let paid = r === "yes";
    if (r === "no") {
      const seen = await paidByMemo(p.id, referee);
      if (seen === "unknown") { p.note = "waiting: checking whether it was already paid"; return false; }
      paid = seen === "yes";
    }
    if (paid) {
      p.state = "done"; p.doneAt = Date.now(); delete p.tx;
      const st = load();
      st.burned = (BigInt(st.burned || "0") + BigInt(p.burn)).toString();
      trySave();
      logLine({ payout: p.ref, sig: p.sig, to: p.to, burn: p.burn, state: "done" });
      lastError = "";
      try { paidOut({ ref: p.ref, to: p.to, burn: p.burn, sig: p.sig }); } catch { /* a notice only */ }
      return true;
    }
    // "no": it provably never landed, so it is safe to build it again. "failed": it landed and
    // failed (nothing moved): the same.
    p.state = "queued"; p.note = `rebuilt after ${r}`; delete p.sig; delete p.tx;
    if (!trySave()) return false;
  }
  // Who can be paid right now? Only trainers who have a $PLAY account; the rest wait for one.
  const from = ataOf(referee, c.mint, c.program);
  const ixs: RawIx[] = [computeLimitIx(PLAY_CU_LIMIT), computePriceIx(PLAY_CU_PRICE)];
  for (const t of p.to) {
    const dest = ataOf(t.wallet, c.mint, c.program);
    const info = await rpc("getAccountInfo", [dest, { encoding: "base64", commitment: "confirmed" }]);
    if (!info?.value) { p.note = `waiting: ${t.wallet.slice(0, 6)} has no $PLAY account`; lastError = p.note; return false; }
    ixs.push(transferChecked(c.program, from, c.mint, dest, referee, BigInt(t.raw), c.decimals));
  }
  // The burn. On the owner's test route (playtoken.ts) nothing is burned: that share goes to the
  // test wallet instead, whose token account the referee opens if it has to.
  const testDest = playTestDest();
  if (BigInt(p.burn) > 0n && testDest) {
    const td = ataOf(testDest, c.mint, c.program);
    ixs.push(createAtaIdempotent(referee, td, testDest, c.mint, c.program), transferChecked(c.program, from, c.mint, td, referee, BigInt(p.burn), c.decimals));
  } else if (BigInt(p.burn) > 0n) ixs.push(burnChecked(c.program, from, c.mint, referee, BigInt(p.burn), c.decimals));
  ixs.push(memoIx(`PokePlay payout ${p.id}`));
  const bh = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]))?.value;
  if (!bh?.blockhash || !Number(bh.lastValidBlockHeight)) throw new Error("no blockhash");
  const tx = buildRawTx(referee, bh.blockhash, ixs);
  tx.set(await refereeSignTx(tx), 1);
  const b64 = Buffer.from(tx).toString("base64");
  const sim = await rpc("simulateTransaction", [b64, { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
  if (sim?.value?.err) {
    const text = JSON.stringify(sim.value.err) + (sim.value.logs ?? []).join(" ");
    throw new Error(/insufficient lamports|insufficient funds for fee|AccountNotFound/i.test(text) ? "the referee wallet needs a little SOL for fees" : `the payout would fail: ${text.slice(0, 100)}`);
  }
  // On disk as "sent", with its signature, BEFORE it leaves: after a restart it is finished, not repeated.
  Object.assign(p, { state: "sent", sig: base58(tx.subarray(1, 65)), tx: b64, lastValid: Number(bh.lastValidBlockHeight) || 0, sentAt: Date.now() });
  delete p.note;
  if (!trySave()) { p.state = "queued"; delete p.sig; delete p.tx; throw new Error("could not record the payout"); }
  await rpc("sendTransaction", [b64, { encoding: "base64", skipPreflight: true, maxRetries: 5 }]);
  return false; // confirmed on a later look
}

// ── the watcher, and what the Dev Panel shows ─────────────────────────────────────────────────────
let started = false;
export function startEscrow() {
  if (started) return;
  started = true;
  // After a restart: deposits still held are offered to their features again (they keep or refund).
  setTimeout(() => { for (const d of Object.values(load().deposits)) if (d.state === "held") offer(d); soon(); }, 20_000).unref?.();
  setInterval(() => { for (const d of Object.values(load().deposits)) if (d.state === "sent") void watchDeposit(d.id); }, 10_000).unref?.();
  setInterval(() => soon(), 60_000).unref?.();
  // Anything still held is offered to its feature again now and then (they answer the same way
  // twice), so a hiccup while deciding one mends itself without a restart.
  setInterval(() => { for (const d of Object.values(load().deposits)) if (d.state === "held") offer(d); }, 5 * 60_000).unref?.();
}
/** Look at one deposit right now (a feature that is waiting on it). */
export const checkDeposit = (id: string) => watchDeposit(id);

export async function escrowStatus(): Promise<Record<string, unknown>> {
  const s = load(), c = playMint();
  const referee = refereeAddress();
  const sum = (xs: string[]) => xs.reduce((t, x) => t + BigInt(x), 0n);
  const held = sum(Object.values(s.deposits).filter((d) => d.state === "held").map((d) => d.raw));
  const queued = s.payouts.filter((p) => p.state !== "done");
  const owed = sum(queued.flatMap((p) => [...p.to.map((t) => t.raw), p.burn]));
  let sol: number | null = null, balance: number | null = null;
  try { sol = Number((await rpc("getBalance", [referee, { commitment: "confirmed" }]))?.value) / 1e9; } catch { /* unknown */ }
  if (c.mint) { try { balance = playUi((await holdings(referee)).reduce((t, a) => t + a.raw, 0n), c.decimals); } catch { /* unknown */ } }
  return {
    referee, sol, balance, held: playUi(held, c.decimals), owed: playUi(owed, c.decimals), burned: playUi(s.burned || "0", c.decimals),
    inFlight: Object.values(s.deposits).filter((d) => d.state === "sent").length, queued: queued.length,
    stuck: queued[0]?.note ?? "", lastError,
    // The referee must hold at least everything it owes: if not, something is wrong and it says so.
    short: balance != null && balance + 1e-9 < playUi(held + owed, c.decimals),
  };
}

/** The burns taken from wager pots and market sales, for the website's Token page (tokeninfo.ts).
 *  The total is for ever; the list is what the record still holds (14 days). */
export function escrowBurnBook(): { burnedRaw: string; burns: { at: number; raw: string; sig: string; ref: string }[] } {
  const s = load();
  return {
    burnedRaw: s.burned || "0",
    burns: s.payouts.filter((p) => p.state === "done" && !!p.sig && /^[0-9]+$/.test(p.burn) && BigInt(p.burn) > 0n)
      .map((p) => ({ at: p.doneAt ?? p.at, raw: p.burn, sig: p.sig!, ref: p.ref })),
  };
}

/** Test hooks. */
export function _resetEscrow() { state = { deposits: {}, payouts: [], burned: "0" }; quotes.clear(); }
export function _putDeposit(d: Partial<Deposit> & { id: string; wallet: string; raw: string; purpose: Purpose; ref: string }) {
  load().deposits[d.id] = { state: "held", sig: "sig" + d.id, tx: "", lastValid: 0, at: Date.now(), ...d } as Deposit;
}
export const _payouts = () => load().payouts;
export const _offer = (id: string) => { const d = load().deposits[id]; if (d) offer(d); };
