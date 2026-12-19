// $PLAY on the server (shared playtoken.ts has the why). Four jobs:
//   1. CONFIG: the mint, set by the admin in the Dev Panel at launch (play-token.json in the data dir).
//      Until then Credits sell for SOL (playbuy.ts); once set, for $PLAY only. The admin can pause it.
//   2. PRICE: $PLAY's live USD price (Jupiter, else DexScreener), so 100 Credits stay $1.
//   3. PAYMENT: quote -> the buyer signs the exact transaction built here -> this server sends it,
//      waits for it, and adds the Credits once (playbuy.ts creditPaid). A payment the network is
//      slow to confirm stays in play-pending.json and is settled by the watcher, even after a restart.
//   4. BURN: everything that reaches the burn wallet is burned, automatically. Needs the burn
//      wallet's key (play-burn.key in the data dir, mode 600, never in git) and a little SOL for fees.
//
// The key file holds the private key as Phantom exports it (base58) or as a Solana CLI keypair
// (a JSON array). It is refused unless it is the key of PLAY_BURN_WALLET, and it is never logged.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  CREDIT_PACKS, CREDITS_PER_USD, PLAY_BURN_WALLET, SPL_TOKEN, SPL_TOKEN_2022, ATA_PROGRAM,
  base58, buildRawTx, parseTx, checkPlayBuy, createAtaIdempotent, transferChecked, burnChecked, memoIx, playMemo, playUi,
  computeLimitIx, computePriceIx, PLAY_CU_LIMIT, PLAY_CU_PRICE,
  type PlayCfg,
} from "@pn/shared";
import { rpc } from "./collectorcrypt.js";
import { creditPaid, setPlayGate, sigUsed } from "./playbuy.js";
import { verifyBytes } from "./wallet-auth.js";

const DIR = () => process.env.PP_DATA_DIR || process.cwd();
const CFG_FILE = () => path.join(DIR(), "play-token.json");
const PENDING_FILE = () => path.join(DIR(), "play-pending.json");
const BURN_LOG = () => path.join(DIR(), "play-burns.jsonl");
export const BURN_KEY_FILE = () => path.join(DIR(), "play-burn.key");
const paymentsOff = () => process.env.PP_PAYMENTS_OFF === "1";

// ── 1. config ─────────────────────────────────────────────────────────────────────────────────────
interface Burn { at: number; raw: string; sig: string }
interface Cfg { mint: string; program: string; decimals: number; paused: boolean; burnedRaw: string; burns: Burn[]; setAt?: number; setBy?: string }
const EMPTY: Cfg = { mint: "", program: "", decimals: 0, paused: false, burnedRaw: "0", burns: [] };
let cfg: Cfg | null = null;
function load(): Cfg {
  if (cfg) return cfg;
  try {
    const r = JSON.parse(fs.readFileSync(CFG_FILE(), "utf8"));
    cfg = { ...EMPTY, ...r, burns: Array.isArray(r?.burns) ? r.burns.slice(-50) : [] };
  } catch { cfg = { ...EMPTY, burns: [] }; }
  return cfg!;
}
function writeJson(file: string, v: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify(v));
  fs.renameSync(file + ".tmp", file);
}
const save = () => { try { writeJson(CFG_FILE(), load()); } catch (e) { console.error("[play] could not save play-token.json", e); } };

/** Credits sell for $PLAY (and not SOL): the mint is set. Paused or not. */
// The referee wallet's address (cardwager.ts), told to pages so they can check a deposit goes to it.
// Set from index.ts: cardwager imports nothing of ours, but this keeps the two files apart.
let refAddr = () => "";
export function setRefereeAddress(fn: () => string) { refAddr = fn; }
export const playOn = () => !!load().mint;
// playbuy.ts is told WHEN $PLAY went live: a SOL payment made before that moment is still honoured.
setPlayGate(() => (load().mint ? load().setAt || 1 : 0));
export function playCfg(): PlayCfg {
  const c = load();
  return { on: !!c.mint, mint: c.mint, program: c.program, decimals: c.decimals, paused: c.paused, referee: refAddr() };
}

/** Admin: set (or clear, with "") the mint. It is read from the chain: it must be a real SPL token. */
export async function setPlayMint(mint: string, by: string): Promise<{ ok?: boolean; error?: string }> {
  mint = mint.trim();
  const c = load();
  if (!mint) { Object.assign(c, { mint: "", program: "", decimals: 0, setAt: Date.now(), setBy: by }); save(); price = null; seen.length = 0; quotes.clear(); return { ok: true }; }
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return { error: "That isn't a token address." };
  let info: any;
  try { info = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }]); }
  catch { return { error: "Couldn't reach the Solana network. Try again." }; }
  const v = info?.value;
  if (!v) return { error: "No token exists at that address (yet)." };
  if (v.owner !== SPL_TOKEN && v.owner !== SPL_TOKEN_2022) return { error: "That address isn't a token." };
  if (v.data?.parsed?.type !== "mint") return { error: "That address is a token account, not the token itself (its mint)." };
  const decimals = Number(v.data.parsed.info?.decimals);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 12) return { error: "That token's decimals look wrong." };
  if (mint !== c.mint) { c.burnedRaw = "0"; c.burns = []; price = null; seen.length = 0; quotes.clear(); } // nothing of the old token's carries over
  Object.assign(c, { mint, program: v.owner, decimals, setAt: Date.now(), setBy: by });
  save();
  burnSoon(5_000); // opens the burn wallet's account, so the first buyer doesn't pay for it
  return { ok: true };
}
export function setPlayPaused(paused: boolean) { load().paused = paused; save(); }

// ── 2. price ──────────────────────────────────────────────────────────────────────────────────────
let price: { usd: number; at: number; src: string } | null = null;
/** $PLAY's price in USD, 20 s old at most; null when no market answers. */
export async function playUsd(fresh = false): Promise<{ usd: number; src: string } | null> {
  const mint = load().mint;
  if (!mint) return null;
  if (!fresh && price && Date.now() - price.at < 20_000) return price;
  const tries: [string, () => Promise<number>][] = [
    ["Jupiter", async () => {
      const r: any = await (await fetch(`https://lite-api.jup.ag/price/v3?ids=${mint}`, { signal: AbortSignal.timeout(8_000) })).json();
      return Number(r?.[mint]?.usdPrice);
    }],
    ["DexScreener", async () => {
      const r: any = await (await fetch(`https://api.dexscreener.com/tokens/v1/solana/${mint}`, { signal: AbortSignal.timeout(8_000) })).json();
      const pairs = (Array.isArray(r) ? r : []).filter((p: any) => Number(p?.priceUsd) > 0);
      pairs.sort((a: any, b: any) => (Number(b?.liquidity?.usd) || 0) - (Number(a?.liquidity?.usd) || 0));
      return Number(pairs[0]?.priceUsd);
    }],
  ];
  for (const [src, get] of tries) {
    try {
      const usd = await get();
      if (Number.isFinite(usd) && usd > 0) {
        price = { usd, at: Date.now(), src };
        seen.push({ usd, at: price.at });
        while (seen.length && price.at - seen[0].at > PRICE_WINDOW_MS) seen.shift();
        return price;
      }
    } catch { /* next */ }
  }
  return price && Date.now() - price.at < 120_000 ? price : null; // a price up to 2 minutes old, if the markets blink
}
// SECURITY (review 2026-12-18): Credits are priced at the LOWEST $PLAY price of the last 3 minutes,
// not the price this second. On a thin market someone can push the price up for a few seconds, take
// a quote for fewer tokens, and sell straight back; holding a fake price for 3 minutes is a
// different matter. In a calm market the two are the same; while the price is climbing fast a
// buyer pays a little more $PLAY (all of it burned). The watcher samples the price every minute.
const PRICE_WINDOW_MS = 3 * 60_000;
const seen: { usd: number; at: number }[] = [];
/** The price Credits are sold at: see above. */
export async function sellUsd(fresh = false): Promise<number | null> {
  const p = await playUsd(fresh);
  if (!p) return null;
  const now = Date.now();
  return Math.min(p.usd, ...seen.filter((x) => now - x.at <= PRICE_WINDOW_MS).map((x) => x.usd));
}

// ── token accounts ────────────────────────────────────────────────────────────────────────────────
// The associated token account (a program-derived address): sha256 of the seeds, the first bump that
// is NOT a point on ed25519. Checked against @solana/web3.js in playtoken.test.ts.
const P_ = 2n ** 255n - 19n;
const pow = (b: bigint, e: bigint) => { let r = 1n; b %= P_; while (e > 0n) { if (e & 1n) r = r * b % P_; b = b * b % P_; e >>= 1n; } return r; };
const D_ = (-121665n * pow(121666n, P_ - 2n)) % P_ + P_;
function onCurve(b: Uint8Array): boolean {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? b[i] & 0x7f : b[i]);
  if (y >= P_) return false;
  const yy = y * y % P_, u = (yy - 1n + P_) % P_, v = (D_ % P_ * yy + 1n) % P_;
  const x2 = u * pow(v, P_ - 2n) % P_;
  return x2 === 0n || pow(x2, (P_ - 1n) / 2n) === 1n;
}
function b58decode(s: string): Uint8Array | null {
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const ch of s) { const i = A.indexOf(ch); if (i < 0) return null; n = n * 58n + BigInt(i); }
  const out: number[] = [];
  while (n > 0n) { out.unshift(Number(n & 0xffn)); n >>= 8n; }
  for (const ch of s) { if (ch !== "1") break; out.unshift(0); }
  return new Uint8Array(out);
}
const key32 = (s: string) => { const b = b58decode(s); if (!b || b.length !== 32) throw new Error("bad address"); return b; };
export function ataOf(owner: string, mint: string, program: string): string {
  const seeds = [key32(owner), key32(program), key32(mint)];
  for (let bump = 255; bump >= 0; bump--) {
    const h = crypto.createHash("sha256");
    for (const s of seeds) h.update(s);
    h.update(Uint8Array.of(bump)); h.update(key32(ATA_PROGRAM)); h.update("ProgramDerivedAddress");
    const out = new Uint8Array(h.digest());
    if (!onCurve(out)) return base58(out);
  }
  throw new Error("no address");
}

/** A wallet's $PLAY: every account it has for the mint, biggest first. */
export async function holdings(wallet: string): Promise<{ account: string; raw: bigint }[]> {
  const c = load();
  const r = await rpc("getTokenAccountsByOwner", [wallet, { mint: c.mint }, { encoding: "jsonParsed", commitment: "confirmed" }]);
  return (r?.value ?? []).map((a: any) => ({ account: String(a.pubkey), raw: BigInt(a.account?.data?.parsed?.info?.tokenAmount?.amount ?? "0") }))
    .sort((a: { raw: bigint }, b: { raw: bigint }) => (b.raw > a.raw ? 1 : b.raw < a.raw ? -1 : 0));
}
/** What the Credit Shop shows: the price, and this wallet's $PLAY. */
export async function playShopInfo(wallet: string): Promise<{ usd?: number; balance?: number; error?: string }> {
  if (!playOn()) return { error: "$PLAY isn't live yet." };
  const usd = await sellUsd();
  let balance: number | undefined;
  if (wallet) { try { balance = playUi((await holdings(wallet)).reduce((t, a) => t + a.raw, 0n), load().decimals); } catch { /* shown as unknown */ } }
  return { usd: usd ?? undefined, balance, ...(usd ? {} : { error: "$PLAY's price isn't available right now. Try again in a minute." }) };
}

// ── 3. payments ───────────────────────────────────────────────────────────────────────────────────
interface Quote { id: string; wallet: string; credits: number; raw: bigint; dest: string; memo: string; lastValid: number; at: number; submitted?: boolean }
const quotes = new Map<string, Quote>();
const QUOTE_MS = 2 * 60_000;
interface Pending { wallet: string; credits: number; raw: string; tx: string; lastValid: number; at: number }
let pending: Record<string, Pending> = {};
try { pending = JSON.parse(fs.readFileSync(PENDING_FILE(), "utf8")) ?? {}; } catch { pending = {}; }
const savePending = (): boolean => { try { writeJson(PENDING_FILE(), pending); return true; } catch (e) { console.error("[play] could not save play-pending.json", e); return false; } };

/** Told when a payment the watcher settled has added Credits (the room tells the buyer, if online). */
let credited: (wallet: string, credits: number, total: number, answered: boolean) => void = () => {};
export function onPlayCredited(fn: typeof credited) { credited = fn; }

const sold = (why: string) => ({ error: why });
/** Step 1: the exact transaction for this pack, at today's price, for the buyer's wallet to sign. */
export async function startPlayBuy(wallet: string, credits: number): Promise<{ id?: string; tx?: string; raw?: string; amount?: number; usd?: number; dest?: string; memo?: string; error?: string }> {
  const c = load();
  if (!wallet) return sold("Log in with your wallet to buy Credits.");
  if (paymentsOff()) return sold("Purchases are off on this test server.");
  if (!c.mint) return sold("$PLAY isn't live yet.");
  if (c.paused) return sold("Buying Credits is paused for a moment. Try again later.");
  if (!CREDIT_PACKS.includes(credits)) return sold("That is not a Credit pack.");
  const each = await sellUsd(true);
  if (!each) return sold("$PLAY's price isn't available right now. Try again in a minute.");
  const usd = credits / CREDITS_PER_USD;
  const raw = BigInt(Math.ceil((usd / each) * 10 ** c.decimals));
  if (raw <= 0n) return sold("$PLAY's price looks wrong right now. Try again in a minute.");
  let from: { account: string; raw: bigint } | undefined;
  try { from = (await holdings(wallet))[0]; } catch { return sold("Couldn't reach the Solana network. Try again."); }
  const need = playUi(raw, c.decimals);
  if (!from || from.raw < raw) return sold(`You need ${Math.ceil(need).toLocaleString("en-US")} $PLAY for this pack, and you have ${Math.floor(playUi(from?.raw ?? 0n, c.decimals)).toLocaleString("en-US")}.`);
  const id = crypto.randomBytes(6).toString("hex");
  const dest = ataOf(PLAY_BURN_WALLET, c.mint, c.program);
  const memo = playMemo(id, credits);
  let bh: any;
  try { bh = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]))?.value; } catch { return sold("Couldn't reach the Solana network. Try again."); }
  if (!bh?.blockhash) return sold("Couldn't reach the Solana network. Try again.");
  const tx = buildRawTx(wallet, bh.blockhash, [
    computeLimitIx(PLAY_CU_LIMIT), computePriceIx(PLAY_CU_PRICE),
    createAtaIdempotent(wallet, dest, PLAY_BURN_WALLET, c.mint, c.program),
    transferChecked(c.program, from.account, c.mint, dest, wallet, raw, c.decimals),
    memoIx(memo),
  ]);
  const b64 = Buffer.from(tx).toString("base64");
  // A dry run first: a payment that would fail is never put in front of the buyer.
  try {
    const sim = await rpc("simulateTransaction", [b64, { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
    if (sim?.value?.err) {
      const logs = (sim.value.logs ?? []).join(" ");
      return sold(/insufficient lamports|insufficient funds for fee|AccountNotFound/i.test(logs + JSON.stringify(sim.value.err))
        ? "Your wallet needs a little SOL for the network fee." : "This payment would fail right now, so it wasn't started. Nothing was charged.");
    }
  } catch { return sold("Couldn't reach the Solana network. Try again."); }
  for (const [k, q] of quotes) if (Date.now() - q.at > QUOTE_MS) quotes.delete(k);
  quotes.set(id, { id, wallet, credits, raw, dest, memo, lastValid: Number(bh.lastValidBlockHeight) || 0, at: Date.now() });
  return { id, tx: b64, raw: raw.toString(), amount: need, usd, dest, memo };
}

/** Step 2: the payment, signed by the buyer's wallet. The wallet may have added its own guard
 *  instructions or changed the fee (Phantom does, to protect its user), so the transaction that comes
 *  back is checked again here, whole: it must still be exactly this quote's payment, and really
 *  signed by this wallet. Then it is sent from here, and waited for. */
export async function finishPlayBuy(wallet: string, id: string, txB64: string): Promise<{ ok?: boolean; credits?: number; pending?: boolean; sig?: string; error?: string }> {
  const q = quotes.get(id);
  if (!q || q.wallet !== wallet || Date.now() - q.at > QUOTE_MS) return { error: "That price has expired. Nothing was charged. Try again." };
  if (q.submitted) return { error: "That payment is already being sent." };
  if (typeof txB64 !== "string" || txB64.length < 100 || txB64.length > 2000) return { error: "That payment couldn't be read. Nothing was charged." };
  const c = load();
  let tx: Uint8Array, sig: Uint8Array;
  try {
    tx = new Uint8Array(Buffer.from(txB64, "base64"));
    const wire = parseTx(tx);
    const bad = checkPlayBuy(wire, wallet, { mint: c.mint, program: c.program, decimals: c.decimals, dest: q.dest, amount: q.raw, memo: q.memo }, true);
    if (bad) return { error: "Your wallet changed the payment in a way the game can't accept. Nothing was charged." };
    sig = wire.signatures[0];
    if (!sig || sig.length !== 64 || !verifyBytes(wallet, wire.message, sig)) return { error: "Your wallet's approval didn't check out. Nothing was charged." };
  } catch { return { error: "That payment couldn't be read. Nothing was charged." }; }
  q.submitted = true;
  const sigText = base58(sig);
  if (sigUsed(sigText) || pending[sigText]) return { error: "That payment is already being handled." };
  // Kept on disk BEFORE it is sent: if the server stops now, the watcher still settles it.
  pending[sigText] = { wallet, credits: q.credits, raw: q.raw.toString(), tx: Buffer.from(tx).toString("base64"), lastValid: q.lastValid, at: Date.now() };
  if (!savePending()) { delete pending[sigText]; return { error: "The payment couldn't be started. Nothing was charged. Try again." }; }
  quotes.delete(id);
  const b64 = pending[sigText].tx;
  awaited.add(sigText);
  try {
    try { await rpc("sendTransaction", [b64, { encoding: "base64", skipPreflight: true, maxRetries: 5 }]); }
    catch (e) { console.error("[play] send failed", String((e as Error)?.message ?? e).slice(0, 200)); }
    // Wait about 25 s (the buyer's page gives up at 45), sending it again now and then: Solana drops
    // some transactions. After that the watcher takes over and the buyer is told when it lands.
    const until = Date.now() + 25_000;
    for (let i = 0; Date.now() < until; i++) {
      await new Promise((r) => setTimeout(r, 2_500));
      const r = await settle(sigText);
      if (r === "credited") return { ok: true, credits: lastTotal.get(sigText), sig: sigText };
      if (r === "failed") return { error: "The payment didn't go through, so nothing was charged. Try again." };
      if (i % 2 === 1) { try { await rpc("sendTransaction", [b64, { encoding: "base64", skipPreflight: true, maxRetries: 0 }]); } catch { /* the next try */ } }
    }
    return { pending: true, sig: sigText };
  } finally { awaited.delete(sigText); }
}

/** Payments whose buyer is being answered right now (finishPlayBuy): the watcher's "it went through" note is not sent for these. */
const awaited = new Set<string>();
const lastTotal = new Map<string, number>();
const settling = new Set<string>();
/** Where one pending payment stands: credited now, failed (never landed: nothing was charged), or still out. */
async function settle(sig: string): Promise<"credited" | "failed" | "waiting"> {
  const p = pending[sig];
  if (!p) return sigUsed(sig) ? "credited" : "failed";
  if (settling.has(sig)) return "waiting";
  settling.add(sig);
  try {
    const st = (await rpc("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]))?.value?.[0];
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
      if (st.err) { gaveUp(sig, p, "failed on-chain"); return "failed"; }
      const r = creditPaid(p.wallet, sig, p.credits, `${playUi(p.raw, load().decimals)} PLAY`);
      if (!r.ok && !/already been redeemed/.test(r.error ?? "")) return "waiting"; // couldn't be recorded: try again later
      delete pending[sig]; savePending();
      if (r.ok) {
        if (lastTotal.size > 500) lastTotal.clear();
        lastTotal.set(sig, r.credits!);
        credited(p.wallet, p.credits, r.credits!, awaited.has(sig));
      }
      burnSoon(15_000);
      return "credited";
    }
    // Never landed? Only decided once it CANNOT land any more: its blockhash ran out long ago (a
    // blockhash lasts about a minute; this waits 5, and 200 blocks past the quote's), and the network
    // was asked twice. Until then it stays pending, so a slow or confused node can't lose a payment.
    if (!st && Date.now() - p.at > 5 * 60_000) {
      const height = Number(await rpc("getBlockHeight", [{ commitment: "finalized" }]));
      if (p.lastValid && height > p.lastValid + 200) {
        const again = (await rpc("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]))?.value?.[0];
        if (!again) { gaveUp(sig, p, "never landed"); return "failed"; }
      }
    }
    return "waiting";
  } catch { return "waiting"; }
  finally { settling.delete(sig); }
}

/** Has a transaction landed? "no" only once it provably never can (see settle above): used by the
 *  escrow (playescrow.ts) for deposits and payouts. */
export async function txLanded(sig: string, lastValid: number, at: number): Promise<"yes" | "no" | "failed" | "wait"> {
  try {
    const st = (await rpc("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]))?.value?.[0];
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return st.err ? "failed" : "yes";
    if (!st && Date.now() - at > 5 * 60_000 && lastValid) {
      const height = Number(await rpc("getBlockHeight", [{ commitment: "finalized" }]));
      if (height > lastValid + 200) {
        const again = (await rpc("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]))?.value?.[0];
        if (!again) return "no";
        if (again.confirmationStatus === "confirmed" || again.confirmationStatus === "finalized") return again.err ? "failed" : "yes";
      }
    }
    return "wait";
  } catch { return "wait"; }
}
export const playPaymentsOff = paymentsOff;
/** The raw config the escrow needs. */
export const playMint = () => { const c = load(); return { mint: c.mint, program: c.program, decimals: c.decimals, paused: c.paused }; };

/** A payment that will never add Credits is dropped from the pending list, and kept in a log: if a
 *  buyer ever says otherwise, its id is here to look up. */
function gaveUp(sig: string, p: Pending, why: string) {
  try { fs.appendFileSync(path.join(DIR(), "play-dropped.jsonl"), JSON.stringify({ at: new Date().toISOString(), sig, wallet: p.wallet, credits: p.credits, raw: p.raw, why }) + "\n"); } catch { /* the console has it */ }
  console.log(`[play] dropped ${sig.slice(0, 12)} (${why})`);
  delete pending[sig]; savePending();
}

// ── 4. burning ────────────────────────────────────────────────────────────────────────────────────
const PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
let keyCache: { key: crypto.KeyObject; mtime: number } | null = null;
/** The burn wallet's key, or why there isn't one. Read again whenever the file changes. */
export function burnKey(): { key?: crypto.KeyObject; state: "ok" | "missing" | "damaged" | "wrong wallet" } {
  const f = BURN_KEY_FILE();
  let st: fs.Stats;
  try { st = fs.statSync(f); } catch { keyCache = null; return { state: "missing" }; }
  if (keyCache && keyCache.mtime === st.mtimeMs) return { key: keyCache.key, state: "ok" };
  let text = "";
  try { text = fs.readFileSync(f, "utf8").trim(); } catch { return { state: "missing" }; }
  if (!text) return { state: "missing" };
  let bytes: Uint8Array | null = null;
  try {
    if (text.startsWith("[")) { const a = JSON.parse(text); if (Array.isArray(a) && a.every((n) => Number.isInteger(n) && n >= 0 && n < 256)) bytes = Uint8Array.from(a); }
    else bytes = b58decode(text.replace(/\s+/g, ""));
  } catch { bytes = null; }
  if (!bytes || (bytes.length !== 64 && bytes.length !== 32)) return { state: "damaged" };
  const key = crypto.createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.from(bytes.subarray(0, 32))]), format: "der", type: "pkcs8" });
  const pub = new Uint8Array(crypto.createPublicKey(key as any).export({ format: "der", type: "spki" }).subarray(-32));
  if (base58(pub) !== PLAY_BURN_WALLET || (bytes.length === 64 && base58(bytes.subarray(32)) !== PLAY_BURN_WALLET)) return { state: "wrong wallet" };
  keyCache = { key, mtime: st.mtimeMs };
  return { key, state: "ok" };
}

let lastBurnError = "", burning = false, burnTimer: ReturnType<typeof setTimeout> | null = null;
/** Burn soon (after a purchase), at most once per wait. */
export function burnSoon(ms = 15_000) { if (!burnTimer) burnTimer = setTimeout(() => { burnTimer = null; void burnNow(); }, ms); }

async function sendSigned(ixs: Parameters<typeof buildRawTx>[2], key: crypto.KeyObject): Promise<string> {
  const bh = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]))?.value;
  const tx = buildRawTx(PLAY_BURN_WALLET, bh.blockhash, ixs);
  const sig = crypto.sign(null, tx.subarray(65), key);
  tx.set(sig, 1);
  const b64 = Buffer.from(tx).toString("base64");
  const s = base58(new Uint8Array(sig));
  await rpc("sendTransaction", [b64, { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed" }]);
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 2_000));
    const st = (await rpc("getSignatureStatuses", [[s]]))?.value?.[0];
    if (st?.err) throw new Error("the burn failed on-chain");
    if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return s;
    if (i % 3 === 2) { try { await rpc("sendTransaction", [b64, { encoding: "base64", skipPreflight: true }]); } catch { /* next */ } }
  }
  throw new Error("the network didn't confirm the burn in time");
}

/** Burn every $PLAY the burn wallet holds. Opens its token account first if it has none. */
export async function burnNow(): Promise<{ burned?: number; error?: string }> {
  const c = load();
  if (!c.mint) return { error: "$PLAY isn't set yet." };
  if (burning) return { error: "A burn is already running." };
  const k = burnKey();
  if (!k.key) { lastBurnError = `the burn key is ${k.state}`; return { error: `The burn wallet's key is ${k.state} (play-burn.key).` }; }
  burning = true;
  try {
    const dest = ataOf(PLAY_BURN_WALLET, c.mint, c.program);
    let accounts = await holdings(PLAY_BURN_WALLET);
    if (!accounts.some((a) => a.account === dest)) {
      await sendSigned([createAtaIdempotent(PLAY_BURN_WALLET, dest, PLAY_BURN_WALLET, c.mint, c.program)], k.key);
      accounts = await holdings(PLAY_BURN_WALLET);
    }
    let total = 0n;
    for (const a of accounts.filter((x) => x.raw > 0n)) {
      const sig = await sendSigned([burnChecked(c.program, a.account, c.mint, PLAY_BURN_WALLET, a.raw, c.decimals)], k.key);
      total += a.raw;
      c.burnedRaw = (BigInt(c.burnedRaw || "0") + a.raw).toString();
      c.burns = [...c.burns, { at: Date.now(), raw: a.raw.toString(), sig }].slice(-50);
      save();
      try { fs.appendFileSync(BURN_LOG(), JSON.stringify({ at: new Date().toISOString(), mint: c.mint, raw: a.raw.toString(), amount: playUi(a.raw, c.decimals), sig }) + "\n"); } catch { /* the file above has it */ }
      console.log(`[play] burned ${playUi(a.raw, c.decimals)} PLAY (${sig})`);
    }
    lastBurnError = "";
    return { burned: playUi(total, c.decimals) };
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    lastBurnError = /insufficient|lamports|fee/i.test(m) ? "the burn wallet needs a little SOL for fees" : m.slice(0, 160);
    console.error("[play] burn failed:", lastBurnError);
    return { error: `The burn failed: ${lastBurnError}.` };
  } finally { burning = false; }
}

/** Everything the Dev Panel's 🪙 $PLAY tab shows. */
export async function playStatus(): Promise<Record<string, unknown>> {
  const c = load();
  const k = burnKey();
  let sol: number | null = null, waiting: number | null = null;
  try { sol = Number((await rpc("getBalance", [PLAY_BURN_WALLET, { commitment: "confirmed" }]))?.value) / 1e9; } catch { /* unknown */ }
  if (c.mint) { try { waiting = playUi((await holdings(PLAY_BURN_WALLET)).reduce((t, a) => t + a.raw, 0n), c.decimals); } catch { /* unknown */ } }
  const p = c.mint ? await playUsd() : null;
  return {
    ...playCfg(), burnWallet: PLAY_BURN_WALLET, key: k.state, sol, waiting, price: p?.usd ?? null, priceSrc: p?.src ?? "",
    burned: playUi(c.burnedRaw || "0", c.decimals), burns: [...c.burns].reverse().slice(0, 20).map((b) => ({ at: b.at, amount: playUi(b.raw, c.decimals), sig: b.sig })),
    pending: Object.keys(pending).length, lastError: lastBurnError, paymentsOff: paymentsOff(), setAt: c.setAt ?? 0, setBy: c.setBy ?? "",
  };
}

// ── the watcher: unsettled payments, and anything left to burn ────────────────────────────────────
let watching = false;
export function startPlayWatcher() {
  if (watching) return;
  watching = true;
  setInterval(() => { for (const sig of Object.keys(pending)) void settle(sig); }, 30_000).unref?.();
  // The price is sampled every minute while $PLAY is on sale (sellUsd's 3-minute window needs it).
  setInterval(() => { const c = load(); if (c.mint && !c.paused && !paymentsOff()) void playUsd(true); }, 60_000).unref?.();
  // A sweep every 10 minutes catches $PLAY sent to the burn wallet any other way.
  setInterval(() => { if (load().mint && burnKey().key) void burnNow(); }, 10 * 60_000).unref?.();
  if (load().mint && burnKey().key) burnSoon(30_000);
}

/** Test hooks. */
export function _resetPlay() { cfg = { ...EMPTY, burns: [] }; quotes.clear(); pending = {}; price = null; keyCache = null; seen.length = 0; }
export function _setPlayCfg(c: Partial<Cfg>) { Object.assign(load(), c); }
export function _setPrice(usd: number, at = Date.now()) { price = { usd, at, src: "test" }; seen.push({ usd, at }); }
export const _seen = seen;
