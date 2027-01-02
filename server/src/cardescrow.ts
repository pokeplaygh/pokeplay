// Collector Crypt cards in the game's care, between a deposit and a payout (2026-12-18).
//
// A card trade or a card wager now has every trainer pay THEIR cards into the referee wallet with
// one signature of their own (shared carddeposit.ts says why: a transaction two wallets must sign
// can be changed by either wallet). This file keeps the books, as playescrow.ts does for $PLAY:
//   - a deposit: these cards, from this wallet, for this purpose ("wager" / "trade") and reference.
//     sent -> held (confirmed: the cards are the referee's) -> released | failed (never landed);
//   - a release: held deposits are paid out, every card to one named wallet (the other trainer, the
//     winner, or back to whoever paid it in). Each card of the deposits is named exactly once.
// A payout is decided by where the card IS: before anything is sent the card's owner is read from
// Solana. A card already with its new owner is done; one still with the referee is moved. So a
// payout can be tried any number of times, across restarts, and a card can only ever move once.
// The referee pays the network fee of payouts, so it needs a little SOL (the Dev Panel shows it).
// It is all on disk (card-escrow.json, with card-escrow.jsonl as the plain history).
import { readBook } from "./books.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { base58, parseTx, buildCardDeposit, buildCardPayout, checkCardDeposit, cardDepositMemo, cardPayoutMemo, CARD_DEPOSIT_MAX, PNFT_MAX_PER_TX, type OldCards } from "@pn/shared";
import { readCards, pnftAccounts, tooManyOld, OLD_CARDS_LIMIT, type CardNow } from "./cardread.js";
import { rpc } from "./collectorcrypt.js";
import { txLanded } from "./playtoken.js";
import { refereeAddress, refereeSignTx } from "./cardwager.js";
import { verifyBytes } from "./wallet-auth.js";

export type CardPurpose = "wager" | "trade";
export interface CardDeposit {
  id: string; wallet: string; cards: string[]; purpose: CardPurpose; ref: string;
  state: "sent" | "held" | "released" | "failed";
  sig: string; tx: string; lastValid: number; at: number;
}
/** `sent`: a payout transaction that moves this card has been sent. */
interface Move { card: string; to: string; sent?: boolean }
interface CardPayout { id: string; ref: string; moves: Move[]; at: number; state: "queued" | "done"; triedAt?: number; doneAt?: number; note?: string;
  /** The deposits this pays out (their signatures), and the Solana slot by which all of them had
   *  landed. A look at the cards only counts if it is at least that recent: on a node that is behind,
   *  "the card is back with its owner" would look the same as "the deposit hasn't shown up yet". */
  sigs?: string[]; minSlot?: number }
interface State { deposits: Record<string, CardDeposit>; payouts: CardPayout[] }

/** Nothing is sent to Solana (the tests). Card trades between real wallets work on every server, as they always did. */
const cardsOff = () => process.env.PP_CARDS_OFF === "1";
const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "card-escrow.json");
let state: State | null = null;
function load(): State {
  if (state) return state;
  const r = readBook(FILE()) as any;
  state = { deposits: r?.deposits && typeof r.deposits === "object" ? r.deposits : {}, payouts: Array.isArray(r?.payouts) ? r.payouts : [] };
  return state!;
}
/** Written whole, atomically. Throws if it can't be: callers then do NOT go on. */
function save() {
  const s = load();
  const old = Date.now() - 30 * 86_400_000; // finished business is trimmed after a month
  for (const [k, d] of Object.entries(s.deposits)) if ((d.state === "released" || d.state === "failed") && d.at < old) delete s.deposits[k];
  s.payouts = s.payouts.filter((p) => p.state !== "done" || (p.doneAt ?? p.at) > old);
  const f = FILE();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + ".tmp", JSON.stringify(s));
  fs.renameSync(f + ".tmp", f);
}
const trySave = (): boolean => { try { save(); return true; } catch (e) { console.error("[cardescrow] could not save card-escrow.json", e); return false; } };
const logLine = (o: Record<string, unknown>) => { try { fs.appendFileSync(path.join(process.env.PP_DATA_DIR || process.cwd(), "card-escrow.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n"); } catch { /* the state file has it */ } };

// ── what features plug in ─────────────────────────────────────────────────────────────────────────
interface Handler {
  /** The cards are confirmed in the referee wallet. "keep": the feature has them (and will release
   *  them); "refund": they aren't wanted any more. Asked again after a restart for every deposit
   *  still held, so it must answer the same for a deposit it already has. */
  held: (d: CardDeposit) => "keep" | "refund";
  /** Is this trade / wager still waiting for this wallet's cards? Asked just before a signed deposit is sent. */
  open?: (ref: string, wallet: string) => boolean;
}
const handlers: Partial<Record<CardPurpose, Handler>> = {};
export function onCardDeposits(purpose: CardPurpose, h: Handler) {
  handlers[purpose] = h;
  setTimeout(() => { for (const d of Object.values(load().deposits)) if (d.purpose === purpose && d.state === "held") offer(d); }, 3_000).unref?.();
}
let delivered: (p: { ref: string; moves: Move[] }) => void = () => {};
/** Told when a payout's cards have all arrived (to tell the trainers). */
export function onCardPayout(fn: typeof delivered) { delivered = fn; }

export const cardDepositById = (id: string): CardDeposit | undefined => load().deposits[id];
export const cardDepositsFor = (ref: string): CardDeposit[] => Object.values(load().deposits).filter((d) => d.ref === ref);
/** This player's live deposit for `ref` (in flight or held), if any. */
export const liveCardDeposit = (ref: string, wallet: string) => cardDepositsFor(ref).find((d) => d.wallet === wallet && (d.state === "sent" || d.state === "held"));

const no = (error: string) => ({ error });
const SOL_HINT = "Your wallet needs a little SOL for the network fee (about 0.00003 SOL).";

/** A card that is still being paid out can't be paid in again yet: the payout in progress would send it straight back out. */
const beingPaidOut = (cards: string[]) => load().payouts.some((p) => p.state !== "done" && p.moves.some((m) => cards.includes(m.card)));
const BUSY_CARD = "One of those cards is still on its way to a wallet from an earlier trade or wager. Try again in a minute.";
/** Why these cards can't be paid in by this wallet right now, or null. */
export async function cardsProblem(wallet: string, cards: string[]): Promise<string | null> {
  if (beingPaidOut(cards)) return BUSY_CARD;
  return problemOf(wallet, await readCards(cards.map((mint) => ({ mint, maybe: [wallet] }))));
}
function problemOf(wallet: string, got: (CardNow | null)[]): string | null {
  for (const c of got) {
    if (!c) return "One of the cards isn't a Collector Crypt card that can be used here.";
    if (c.owner !== wallet) return "A card is not in its owner's wallet any more.";
    if (!c.free) return "A card is locked or listed for sale on Collector Crypt. Take it off sale there first.";
  }
  if (tooManyOld(got)) return OLD_CARDS_LIMIT;
  return null;
}
/** The older cards among these moves, with the accounts each move names (shared cardpnft.ts). */
function oldOf(moves: { card: string; from: string; to: string }[], now: (CardNow | null)[]): OldCards {
  const old: OldCards = {};
  moves.forEach((m, i) => { const c = now[i]; if (c?.kind === "pnft" && c.ruleSet) old[m.card] = pnftAccounts(m.card, m.from, m.to, c.ruleSet); });
  return old;
}

// ── deposits ──────────────────────────────────────────────────────────────────────────────────────
interface Quote { id: string; wallet: string; cards: string[]; purpose: CardPurpose; ref: string; memo: string; lastValid: number; at: number; submitted?: boolean; old: OldCards }
const quotes = new Map<string, Quote>();
const QUOTE_MS = 2 * 60_000;

/** Step 1: the transaction that moves this trainer's `cards` to the referee, for their wallet to sign. */
export async function quoteCardDeposit(wallet: string, cards: string[], purpose: CardPurpose, ref: string): Promise<{ id?: string; tx?: string; cards?: string[]; referee?: string; memo?: string; error?: string }> {
  if (!wallet) return no("Log in with your wallet first.");
  if (cardsOff()) return no("Cards can't be moved on this test server.");
  if (!cards.length || cards.length > CARD_DEPOSIT_MAX || new Set(cards).size !== cards.length) return no("Those aren't cards that can be paid in.");
  if (liveCardDeposit(ref, wallet)) return no("Your cards for this are already on their way.");
  const referee = refereeAddress();
  const id = crypto.randomBytes(6).toString("hex");
  const memo = cardDepositMemo(purpose, id);
  let bh: any, now: (CardNow | null)[];
  try {
    if (beingPaidOut(cards)) return no(BUSY_CARD);
    now = await readCards(cards.map((mint) => ({ mint, maybe: [wallet] })));
    const bad = problemOf(wallet, now);
    if (bad) return no(bad);
    bh = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]))?.value;
  } catch { return no("Couldn't reach the Solana network. Try again."); }
  if (!bh?.blockhash || !Number(bh.lastValidBlockHeight)) return no("Couldn't reach the Solana network. Try again.");
  let tx: Uint8Array;
  const old = oldOf(cards.map((card) => ({ card, from: wallet, to: referee })), now);
  try { tx = buildCardDeposit(wallet, referee, bh.blockhash, cards, memo, old); }
  catch (e) { console.warn(`[cardescrow] a ${purpose} deposit could not be built: ${(e as Error).message}`); return no("Those cards don't fit in one Solana transaction. Take one out and try again."); }
  const b64 = Buffer.from(tx).toString("base64");
  try {
    const sim = await rpc("simulateTransaction", [b64, { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
    if (sim?.value?.err) {
      const logs = (sim.value.logs ?? []).join(" ");
      console.warn(`[cardescrow] a ${purpose} deposit quote for ${wallet.slice(0, 6)}… would fail: ${JSON.stringify(sim.value.err)} ${logs.slice(-400)}`);
      if (/insufficient lamports|insufficient funds for fee|InsufficientFunds|AccountNotFound/i.test(logs + JSON.stringify(sim.value.err))) return no(SOL_HINT);
      if (/freeze_delegate|Reject/.test(logs)) return no("A card is locked or listed for sale on Collector Crypt. Take it off sale there first.");
      return no("Solana would not accept this right now, so it wasn't started. Nothing moved.");
    }
  } catch { return no("Couldn't reach the Solana network. Try again."); }
  for (const [k, q] of quotes) if (Date.now() - q.at > QUOTE_MS) quotes.delete(k);
  quotes.set(id, { id, wallet, cards: [...cards], purpose, ref, memo, lastValid: Number(bh.lastValidBlockHeight), at: Date.now(), old });
  return { id, tx: b64, cards: [...cards], referee, memo };
}

/** Step 2: the transaction as the trainer's wallet signed it. Checked again whole, recorded, sent,
 *  and waited for briefly. `held`: the cards are in. `pending`: still confirming; the feature is
 *  told by itself when they land. */
export async function submitCardDeposit(wallet: string, id: string, txB64: string): Promise<{ held?: boolean; pending?: boolean; error?: string }> {
  const q = quotes.get(id);
  if (!q || q.wallet !== wallet || Date.now() - q.at > QUOTE_MS) return no("That approval has expired. Nothing moved. Try again.");
  if (q.submitted) return no("That is already being sent.");
  if (typeof txB64 !== "string" || txB64.length < 100 || txB64.length > 2200) return no("That couldn't be read. Nothing moved.");
  if (liveCardDeposit(q.ref, wallet)) return no("Your cards for this are already on their way.");
  if (beingPaidOut(q.cards)) return no(BUSY_CARD + " Nothing moved.");
  const h = handlers[q.purpose];
  let wanted = true;
  try { wanted = !h?.open || h.open(q.ref, wallet); } catch { wanted = false; }
  if (!wanted) return no("That is over already, so your cards were not sent. Nothing moved.");
  let tx: Uint8Array, sig: Uint8Array;
  try {
    tx = new Uint8Array(Buffer.from(txB64, "base64"));
    const wire = parseTx(tx);
    if (checkCardDeposit(wire, wallet, refereeAddress(), q.cards, q.memo, true, q.old)) return no("Your wallet changed the transaction in a way the game can't accept. Nothing moved.");
    sig = wire.signatures[0];
    if (!sig || sig.length !== 64 || !verifyBytes(wallet, wire.message, sig)) return no("Your wallet's approval didn't check out. Nothing moved.");
  } catch { return no("That couldn't be read. Nothing moved."); }
  q.submitted = true;
  const s = load();
  const d: CardDeposit = { id, wallet, cards: [...q.cards], purpose: q.purpose, ref: q.ref, state: "sent", sig: base58(sig), tx: Buffer.from(tx).toString("base64"), lastValid: q.lastValid, at: Date.now() };
  if (s.deposits[id] || Object.values(s.deposits).some((x) => x.sig === d.sig)) return no("That is already being handled.");
  s.deposits[id] = d;
  if (!trySave()) { delete s.deposits[id]; return no("It couldn't be started. Nothing moved. Try again."); }
  quotes.delete(id);
  try { await rpc("sendTransaction", [d.tx, { encoding: "base64", skipPreflight: true, maxRetries: 5 }]); }
  catch (e) { console.error("[cardescrow] send failed", String((e as Error)?.message ?? e).slice(0, 200)); }
  const until = Date.now() + 25_000;
  for (let i = 0; Date.now() < until; i++) {
    await new Promise((r) => setTimeout(r, 2_500));
    await watchDeposit(id);
    if (d.state === "held" || d.state === "released") return { held: true };
    if (d.state === "failed") return no("It didn't go through, so nothing moved. Try again.");
    if (i % 2 === 1) { try { await rpc("sendTransaction", [d.tx, { encoding: "base64", skipPreflight: true, maxRetries: 0 }]); } catch { /* the next try */ } }
  }
  return { pending: true };
}

const busy = new Set<string>();
async function watchDeposit(id: string) {
  const d = load().deposits[id];
  if (!d || d.state !== "sent" || busy.has(id)) return;
  busy.add(id);
  try {
    const r = await txLanded(d.sig, d.lastValid, d.at);
    if (r === "wait") return;
    if (r === "yes") {
      d.state = "held";
      if (!trySave()) { d.state = "sent"; return; }
      logLine({ deposit: id, wallet: d.wallet, cards: d.cards, purpose: d.purpose, ref: d.ref, sig: d.sig, state: "held" });
      offer(d);
    } else {
      d.state = "failed"; trySave();
      logLine({ deposit: id, wallet: d.wallet, cards: d.cards, purpose: d.purpose, ref: d.ref, sig: d.sig, state: "failed", why: r });
    }
  } finally { busy.delete(id); }
}
function offer(d: CardDeposit) {
  if (d.state !== "held") return;
  const h = handlers[d.purpose];
  if (!h) return; // nobody to ask yet (the game room isn't up): it stays held, never refunded unasked
  let want: "keep" | "refund" = "refund";
  try { want = h.held(d) ?? "refund"; } catch (e) { console.error("[cardescrow] held-handler threw: the deposit stays held", e); return; }
  if (want === "refund") refundCards(d.id, "not wanted");
}

// ── releases ──────────────────────────────────────────────────────────────────────────────────────
/** Pay out what these held deposits hold: `moves` must name every one of their cards exactly once.
 *  Safe to call again with the same `ref`. Returns why it couldn't, or null. */
export function releaseCards(ref: string, depositIds: string[], moves: Move[]): string | null {
  const s = load();
  const deps = depositIds.map((id) => s.deposits[id]);
  if (s.payouts.some((p) => p.ref === ref)) return deps.some((d) => d?.state === "held") ? "that was already paid out with another deposit" : null;
  if (deps.some((d) => !d || d.state !== "held")) return "a deposit for that isn't held";
  if (new Set(depositIds).size !== depositIds.length) return "a deposit is named twice";
  const have = deps.flatMap((d) => d.cards), named = moves.map((m) => m.card);
  if (new Set(named).size !== named.length || named.length !== have.length || !have.every((c) => named.includes(c))) return "the payout doesn't name every card exactly once";
  if (moves.some((m) => !m.to || m.to === refereeAddress())) return "a card has nowhere to go";
  for (const d of deps) d.state = "released";
  s.payouts.push({ id: crypto.randomBytes(6).toString("hex"), ref, moves: moves.map((m) => ({ card: m.card, to: m.to })), at: Date.now(), state: moves.length ? "queued" : "done", sigs: deps.map((d) => d.sig) });
  try { save(); } catch (e) {
    for (const d of deps) d.state = "held";
    s.payouts.pop();
    console.error("[cardescrow] could not record a release", e);
    return "the release couldn't be recorded";
  }
  logLine({ release: ref, deposits: depositIds, moves });
  soon();
  return null;
}
/** Give one held deposit's cards back to whoever paid them in. */
export function refundCards(id: string, why = ""): string | null {
  const d = load().deposits[id];
  if (!d) return "no such deposit";
  if (d.state !== "held") return d.state === "released" ? null : "that deposit isn't held";
  if (why) console.log(`[cardescrow] returning ${d.purpose} deposit ${id} (${why})`);
  return releaseCards(`refund:${id}`, [id], d.cards.map((card) => ({ card, to: d.wallet })));
}

/** A payout's cards, split into as few transactions as hold them (a transaction is 1232 bytes at most),
 *  never two receivers in one: a receiver can make a transaction to their wallet fail (by giving away
 *  the token account the card would go into), and that must not stop the other trainer's cards. */
export function payoutParts(referee: string, blockhash: string, todo: Move[], old: OldCards): Move[][] {
  const fits = (part: Move[]) => { try { buildCardPayout(referee, blockhash, part, cardPayoutMemo("000000000000"), old); return true; } catch { return false; } };
  const parts: Move[][] = [];
  for (const m of todo) {
    const last = parts[parts.length - 1];
    if (last && last[0].to === m.to && last.filter((x) => old[x.card]).length + (old[m.card] ? 1 : 0) <= PNFT_MAX_PER_TX && fits([...last, m])) last.push(m); else parts.push([m]);
  }
  return parts;
}

// ── payouts: decided by where each card is ────────────────────────────────────────────────────────
let working = false, timer: ReturnType<typeof setTimeout> | null = null, lastError = "";
function soon(ms = 500) { if (!timer) timer = setTimeout(() => { timer = null; void work(); }, ms); }
/** A payout that keeps failing is tried less and less often, 12 s up to 5 minutes apart: a receiver can make
 *  theirs fail for as long as they like, and each try asks Solana several things (the plan ran out once). */
const failing = new Map<string, { n: number; until: number }>();
export const retryDelay = (n: number) => Math.min(5 * 60_000, 11_000 * 2 ** Math.max(0, Math.min(n, 20) - 1));
async function work() {
  if (working) return;
  working = true;
  try {
    for (const p of load().payouts) {
      if (p.state === "done") continue;
      if (cardsOff()) break;
      if ((failing.get(p.id)?.until ?? 0) > Date.now()) continue;
      try { await advance(p); failing.delete(p.id); }
      catch (e) { const n = (failing.get(p.id)?.n ?? 0) + 1; failing.set(p.id, { n, until: Date.now() + retryDelay(n) }); lastError = String((e as Error)?.message ?? e).slice(0, 160); p.note = lastError; console.error("[cardescrow] payout", p.ref, lastError); }
    }
  } finally { working = false; }
  if (load().payouts.some((p) => p.state !== "done")) soon(12_000);
}
const RESEND_MS = 45_000;
async function advance(p: CardPayout): Promise<void> {
  const referee = refereeAddress();
  if (p.minSlot == null) { // once: the slot by which every deposit of this payout had landed
    const st = (await rpc("getSignatureStatuses", [p.sigs ?? [], { searchTransactionHistory: true }]))?.value ?? [];
    const slots = (p.sigs ?? []).map((_, i) => Number(st[i]?.slot) || 0);
    if (!slots.length || slots.some((x) => !x)) throw new Error("a deposit's place on Solana could not be read yet");
    p.minSlot = Math.max(...slots);
    trySave();
  }
  const seen = { at: 0 };
  const now = await readCards(p.moves.map((m) => ({ mint: m.card, maybe: [referee, m.to] })), seen);
  if (seen.at < p.minSlot) return; // this Solana node is behind the deposits: look again later
  const todo: Move[] = [], kinds: (CardNow | null)[] = [];
  // What is wrong with one card or one receiver is kept for the end: the other cards still go out (audit 2027-01-01).
  let trouble = "";
  const anySent = p.moves.some((m) => m.sent);
  for (let i = 0; i < p.moves.length; i++) {
    const m = p.moves[i], c = now[i];
    if (!c) { trouble ||= `card ${m.card.slice(0, 6)} could not be read`; continue; }
    if (c.owner === m.to) continue;              // already where it belongs
    if (c.owner !== referee) {
      // Only the referee can move a card it holds, and it only ever sends it to `m.to`. So once a
      // card's payout has been sent, a card that is somewhere else was delivered and moved on by its new owner.
      // (`triedAt` alone: a payout from before each card was marked.)
      if (m.sent || (p.triedAt && !anySent)) { console.log(`[cardescrow] payout ${p.ref}: card ${m.card.slice(0, 6)}… was delivered and has already moved on`); continue; }
      trouble ||= `card ${m.card.slice(0, 6)} is with neither the referee nor its new owner: look at this`;
      continue;
    }
    todo.push(m); kinds.push(c);
  }
  if (!todo.length && trouble) throw new Error(trouble);
  if (!todo.length) {
    p.state = "done"; p.doneAt = Date.now(); delete p.note;
    trySave();
    logLine({ payout: p.ref, moves: p.moves, state: "done" });
    lastError = "";
    try { delivered({ ref: p.ref, moves: p.moves }); } catch { /* a notice only */ }
    return;
  }
  if (p.triedAt && Date.now() - p.triedAt < RESEND_MS) return; // the last try may still be landing
  const bh = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]))?.value;
  if (!bh?.blockhash) throw new Error("no blockhash");
  // One transaction holds every card of the newer kind, but only a few of the older (shared cardpnft.ts):
  // the payout goes out in as many transactions as it needs. Each is built, signed and dry-run first, and
  // the ones that would work are sent; a card that arrived is skipped the next time round, so a part that
  // fails is simply tried again.
  const old = oldOf(todo.map((m) => ({ card: m.card, from: referee, to: m.to })), kinds);
  const parts = payoutParts(referee, bh.blockhash, todo, old);
  const ready: { b64: string; part: Move[] }[] = [];
  for (const part of parts) {
    const tx = buildCardPayout(referee, bh.blockhash, part, cardPayoutMemo(p.id), old);
    tx.set(await refereeSignTx(tx), 1);
    const b64 = Buffer.from(tx).toString("base64");
    const sim = await rpc("simulateTransaction", [b64, { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
    if (sim?.value?.err) {
      const text = JSON.stringify(sim.value.err) + (sim.value.logs ?? []).join(" ");
      trouble ||= /insufficient lamports|insufficient funds for fee|InsufficientFunds|AccountNotFound/i.test(text) ? "the referee wallet needs a little SOL for fees" : `the card payout would fail: ${text.slice(0, 120)}`;
      continue;
    }
    ready.push({ b64, part });
  }
  if (!ready.length) throw new Error(trouble || "nothing could be sent");
  p.triedAt = Date.now(); delete p.note;
  for (const r of ready) for (const m of r.part) m.sent = true;
  trySave();
  for (const { b64 } of ready) await rpc("sendTransaction", [b64, { encoding: "base64", skipPreflight: true, maxRetries: 5 }]);
  if (trouble) throw new Error(trouble); // said in the Dev Panel and the log, and tried again
}

// ── the watcher, and what the Dev Panel shows ─────────────────────────────────────────────────────
let started = false;
export function startCardEscrow() {
  if (started) return;
  started = true;
  setTimeout(() => { for (const d of Object.values(load().deposits)) if (d.state === "held") offer(d); soon(); }, 20_000).unref?.();
  setInterval(() => { for (const d of Object.values(load().deposits)) if (d.state === "sent") void watchDeposit(d.id); }, 10_000).unref?.();
  setInterval(() => soon(), 60_000).unref?.();
  setInterval(() => { for (const d of Object.values(load().deposits)) if (d.state === "held") offer(d); }, 5 * 60_000).unref?.();
}
export function cardEscrowStatus(): { held: number; inFlight: number; queued: number; stuck: string; lastError: string } {
  const s = load(), queued = s.payouts.filter((p) => p.state !== "done");
  return {
    held: Object.values(s.deposits).filter((d) => d.state === "held").reduce((n, d) => n + d.cards.length, 0),
    inFlight: Object.values(s.deposits).filter((d) => d.state === "sent").length,
    queued: queued.reduce((n, p) => n + p.moves.length, 0), stuck: queued.find((p) => p.note)?.note ?? "", lastError,
  };
}

/** Test hooks. */
export function _resetCardEscrow() { state = { deposits: {}, payouts: [] }; quotes.clear(); }
export function _putCardDeposit(d: Partial<CardDeposit> & { id: string; wallet: string; cards: string[]; purpose: CardPurpose; ref: string }) {
  load().deposits[d.id] = { state: "held", sig: "sig" + d.id, tx: "", lastValid: 0, at: Date.now(), ...d } as CardDeposit;
}
export const _cardPayouts = () => load().payouts;
export const _offerCard = (id: string) => { const d = load().deposits[id]; if (d) offer(d); };
