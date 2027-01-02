// The signer: the ONLY process that can read the game's wallet keys (security review, 2026-12-19).
//
// The review: "Hot wallet keys sit beside the game server... one server bug or leaked backup could
// lose escrowed player funds." So on the live server the keys are no longer in the game's data
// directory and the game process cannot read them. This small process runs as its own user, holds
//   - the REFEREE key (cardwager.ts: stakes, bids and trade payments between deposit and payout), and
//   - the BURN key (playtoken.ts: $PLAY paid for Credits, which is burned),
//   - the PLAY WALLET key (packsend.ts, the owner 2026-12-23: the wallet that launches $PLAY and gets
//     the creator rewards; it pays for the Collector Crypt packs the game gives away),
// and signs for the game over a local socket. It has no network access and takes nothing from players.
//
// It does not sign whatever it is handed. A transaction is signed only if the wallet is its sole
// signer and fee payer and EVERY instruction is one of the few the game legitimately needs:
//   referee: token transfers and burns from its own accounts, opening a token account, moving a
//            Collector Crypt card it holds (either kind of card), a compute budget, a memo;
//   burn:    burning from its own account, opening its token account, a compute budget, a memo.
//   play:    ONLY a Collector Crypt gift payment (giftRefusal below): built and co-signed by Collector
//            Crypt, paying USDC for packs, no more than a set amount per gift and per day; and the
//            exchange of its own SOL for that USDC on one fixed pool (swapRefusal, solswapcheck.ts); and
//            collecting its own creator rewards from Pump.fun (claimRefusal, pumpclaimcheck.ts).
// Nothing else: no SOL transfers, no handing an account or a card's control to someone else, no
// closing accounts, no paying for anyone else's account, and a fee no bigger than MAX_FEE_PRICE allows.
// So even a game server that has been taken over cannot get the keys, and the burn wallet can only
// ever burn. What this does NOT stop (review 2026-12-23): a taken-over game could still ask for a
// payout of what the referee holds to the wrong address, because the signer does not know the
// escrow's books. It protects the keys and the wallets' SOL, not the game's own decisions.
//
//   PP_SIGNER_SOCKET=/run/pokeplay-signer/sign.sock PP_SIGNER_KEYS=/var/lib/pokeplay-signer tsx src/signer.ts
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { base58, parseTx, readU64, checkGift, readPnftMove, readTokenClose, CC_AUTHORITY, CORE_PROGRAM, CC_COLLECTION, TM_PROGRAM, ATA_PROGRAM, MEMO_PROGRAM, type WireTx } from "@pn/shared";

import { swapRefusal } from "./solswapcheck.js";
import { claimRefusal } from "./pumpclaimcheck.js";

export type KeyName = "referee" | "burn" | "play";
const SPL_TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", SPL_TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const COMPUTE = "ComputeBudget111111111111111111111111111111";
const PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58d(s: string): Buffer | null {
  let n = 0n;
  for (const ch of s) { const i = B58.indexOf(ch); if (i < 0) return null; n = n * 58n + BigInt(i); }
  const out: number[] = [];
  while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const ch of s) { if (ch !== "1") break; out.unshift(0); }
  return Buffer.from(out);
}

/** The most a transaction may ask to pay in fees: 400,000 units at 1 lamport each is 0.0004 SOL (the game uses 0.05 lamports a unit). */
const MAX_FEE_UNITS = 400_000, MAX_FEE_PRICE = 1_000_000n;
/** Why this transaction may not be signed by `self` (the wallet of key `which`), or null. */
export function refusal(which: KeyName, tx: WireTx, self: string): string | null {
  if (tx.lookups) return "it uses address tables";
  if (tx.numRequiredSignatures !== 1 || tx.keys[0] !== self) return "the wallet is not its only signer";
  if (!tx.instructions.length) return "it does nothing";
  for (const ix of tx.instructions) {
    const program = tx.keys[ix.program], acc = (i: number) => tx.keys[ix.accounts[i]], d = ix.data;
    if (program === MEMO_PROGRAM) continue;
    if (program === COMPUTE) { // only a unit limit and a unit price, both small: a huge price would burn the wallet's SOL as fees
      if (d.length === 5 && d[0] === 2 && ((d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24)) >>> 0) <= MAX_FEE_UNITS) continue;
      if (d.length === 9 && d[0] === 3 && readU64(d, 1) <= MAX_FEE_PRICE) continue;
      return "a fee setting it doesn't allow";
    }
    if (program === ATA_PROGRAM) { // open this wallet's OWN token account (idempotent): paying the rent of someone else's was a way to bleed SOL
      if (d.length !== 1 || d[0] !== 1 || ix.accounts.length !== 6 || acc(0) !== self || acc(2) !== self) return "an account-opening instruction it doesn't allow";
      continue;
    }
    if (program === SPL_TOKEN && which === "referee" && d.length === 1 && d[0] === 9) {
      // Closing the emptied token account of an older card that THIS transaction moves on, rent back to this
      // wallet (2027-01-01). Nothing else can be closed: not its PLAY or USDC account, not with the rent going elsewhere.
      const c = readTokenClose(tx, ix);
      const moved = tx.instructions.some((o) => { const m = readPnftMove(tx, o); return !!m && m.from === self && tx.keys[o.accounts[0]] === c?.account; });
      if (c && moved && c.to === self && c.authority === self) continue;
      return "a token instruction it doesn't allow";
    }
    if (program === SPL_TOKEN || program === SPL_TOKEN_2022) {
      if (d.length === 10 && d[0] === 15 && ix.accounts.length === 3 && acc(2) === self) continue;                         // burnChecked, by this wallet
      if (which === "referee" && d.length === 10 && d[0] === 12 && ix.accounts.length === 4 && acc(3) === self) continue;  // transferChecked, by this wallet
      return "a token instruction it doesn't allow";
    }
    if (program === CORE_PROGRAM && which === "referee") { // a Collector Crypt card this wallet holds moves on
      if (d.length === 2 && d[0] === 14 && d[1] === 0 && ix.accounts.length === 7 && acc(1) === CC_COLLECTION && acc(2) === self && acc(3) === self && acc(4) !== self) continue;
      return "a card instruction it doesn't allow";
    }
    if (program === TM_PROGRAM && which === "referee") { // one of Collector Crypt's older cards (shared cardpnft.ts) this wallet holds moves on
      // Only the plain move of one card that THIS wallet owns, signs for and pays for, to someone else.
      // (It pays the rent of the receiver's accounts, about 0.0035 SOL a card, and gets the rent of its
      // own back in the same transaction: what the deposit paid in. A card it does not hold can't be
      // moved, so this can't be used to drain its SOL beyond the cards it is paying out.)
      const m = readPnftMove(tx, ix);
      if (m && m.from === self && m.authority === self && m.payer === self && m.to !== self) continue;
      return "a card instruction it doesn't allow";
    }
    return "an instruction for a program it doesn't sign for";
  }
  return null;
}

// -- the PLAY wallet: gifts of packs only --
// It holds real money (the creator rewards), so it signs ONE thing: the payment for a gift of packs
// exactly as Collector Crypt builds it (shared ccguard.ts checkGift: Collector Crypt is the fee
// payer and has ALREADY signed, the only thing of value that leaves is USDC, no more than the
// gift's stated total, and the memo is the gift's). On top of that, limits of the signer's own, so
// that even a game server that has been taken over can only give away so much in packs:
// NO LIMITS by default (the owner, 2026-12-23: "no limits"). Setting PP_PLAY_GIFT_MAX (dollars, one
// gift) or PP_PLAY_GIFT_DAY (dollars, one UTC day) on the signer turns that limit on.
const giftMax = () => Number(process.env.PP_PLAY_GIFT_MAX) || Infinity;
const giftDay = () => Number(process.env.PP_PLAY_GIFT_DAY) || Infinity;
let giftSpent: { day: number; usd: number } = { day: 0, usd: 0 };
// The day's total is kept in PP_SIGNER_STATE (a folder only the signer can write) where one is set,
// so restarting the signer does not hand out a fresh day's budget. With a folder set and the file
// unreadable or unwritable, nothing is signed: better no packs than no limit.
const LEDGER = () => (process.env.PP_SIGNER_STATE ? path.join(process.env.PP_SIGNER_STATE, "gift-ledger.json") : "");
let ledgerRead = false;
function spentToday(day: number): number | null {
  const f = LEDGER();
  if (f && !ledgerRead) {
    try {
      const r = JSON.parse(fs.readFileSync(f, "utf8"));
      if (Number.isFinite(r?.day) && Number.isFinite(r?.usd) && r.usd >= 0) giftSpent = { day: r.day, usd: r.usd }; else return null;
    } catch (e: any) { if (e?.code !== "ENOENT") return null; }
    ledgerRead = true;
  }
  return giftSpent.day === day ? giftSpent.usd : 0;
}
function spend(day: number, usd: number): boolean {
  const next = { day, usd: (giftSpent.day === day ? giftSpent.usd : 0) + usd };
  const f = LEDGER();
  if (f) { try { fs.writeFileSync(f + ".tmp", JSON.stringify(next), { mode: 0o600 }); fs.renameSync(f + ".tmp", f); } catch { return false; } }
  giftSpent = next;
  return true;
}
/** For tests. */
export function _resetGiftLedger() { giftSpent = { day: 0, usd: 0 }; ledgerRead = false; }
const ED25519_SPKI = Buffer.from("302a300506032b6570032100", "hex");
function signedBy(address: string, message: Uint8Array, sig: Uint8Array): boolean {
  try {
    const raw = b58d(address);
    if (!raw || raw.length !== 32 || sig.length !== 64) return false;
    return crypto.verify(null, Buffer.from(message), crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI, raw]), format: "der", type: "spki" }), Buffer.from(sig));
  } catch { return false; }
}
/** Why this gift payment may not be signed by the PLAY wallet `self`, or null. `total` and `memo`
 *  are what the game says the gift is; the transaction must be exactly that and no more. */
export function giftRefusal(tx: WireTx, self: string, total: number, memo: string, now = Date.now()): string | null {
  if (!(Number.isFinite(total) && total > 0)) return "no total was given";
  if (total > giftMax()) return `one gift may cost at most $${giftMax()}`;
  const bad = checkGift(tx, self, total, memo);
  if (bad) return bad;
  if (tx.numRequiredSignatures !== 2 || tx.keys[1] !== self) return "the wallet and Collector Crypt are not its only signers";
  if (!signedBy(CC_AUTHORITY, tx.message, tx.signatures[0])) return "Collector Crypt has not signed it";
  const day = Math.floor(now / 86_400_000);
  const spent = spentToday(day);
  if (spent === null && Number.isFinite(giftDay())) return "the day's ledger could not be read";
  if ((spent ?? 0) + total > giftDay()) return `the day's limit for gifts ($${giftDay()}) is reached`;
  return null;
}
/** For tests. */
export function _resetGiftSpent() { giftSpent = { day: 0, usd: 0 }; }

interface Held { key: crypto.KeyObject; address: string }
function readKey(file: string): Held | null {
  let text: string;
  try { text = fs.readFileSync(file, "utf8").trim(); } catch { return null; }
  // The referee key is a 32-byte seed in hex; the burn key is as Phantom exports it (base58) or a JSON array.
  let raw: Buffer | null = null;
  try { raw = /^[0-9a-f]{64}$/i.test(text) ? Buffer.from(text, "hex") : text.startsWith("[") ? Buffer.from(JSON.parse(text)) : b58d(text.replace(/\s+/g, "")); } catch { raw = null; }
  if (!raw || (raw.length !== 32 && raw.length !== 64)) return null;
  const key = crypto.createPrivateKey({ key: Buffer.concat([PKCS8, raw.subarray(0, 32)]), format: "der", type: "pkcs8" });
  const pub = crypto.createPublicKey(key as any).export({ format: "der", type: "spki" }).subarray(-32);
  if (raw.length === 64 && !raw.subarray(32).equals(pub)) return null;
  return { key, address: base58(new Uint8Array(pub)) };
}
const FILES: Record<KeyName, string> = { referee: "wager-referee.key", burn: "play-burn.key", play: "play-wallet.key" };

/** Answer one request. Exported for the tests. */
export function answer(keysDir: string, req: any): Record<string, unknown> {
  const which: KeyName | null = req?.key === "referee" || req?.key === "burn" || req?.key === "play" ? req.key : null;
  if (!which) return { error: "no such key" };
  const held = readKey(path.join(keysDir, FILES[which]));
  if (!held) return { error: "that key is missing or damaged" };
  if (req.op === "address") return { address: held.address };
  if (which === "play" && req.op === "signswap") { // SOL for exactly the USDC a pack costs, into this same wallet
    if (typeof req.tx !== "string" || req.tx.length > 2400 || !Number.isSafeInteger(req.usdc) || req.usdc <= 0) return { error: "not understood" };
    let swap: WireTx;
    try { swap = parseTx(new Uint8Array(Buffer.from(req.tx, "base64"))); } catch { return { error: "that isn't a transaction" }; }
    const why = swapRefusal(swap, held.address, BigInt(req.usdc));
    if (why) { console.warn(`[signer] REFUSED a play (exchange) transaction: ${why}`); return { error: `refused: ${why}` }; }
    console.log(`[signer] signed an exchange of SOL for ${req.usdc / 1e6} USDC`);
    return { sig: crypto.sign(null, Buffer.from(swap.message), held.key).toString("base64") };
  }
  if (which === "play" && req.op === "signclaim") { // this wallet's own creator rewards, into this same wallet
    if (typeof req.tx !== "string" || req.tx.length > 2400) return { error: "not understood" };
    let claim: WireTx;
    try { claim = parseTx(new Uint8Array(Buffer.from(req.tx, "base64"))); } catch { return { error: "that isn't a transaction" }; }
    const why = claimRefusal(claim, held.address);
    if (why) { console.warn(`[signer] REFUSED a play (claim) transaction: ${why}`); return { error: `refused: ${why}` }; }
    console.log("[signer] signed a claim of the creator rewards");
    return { sig: crypto.sign(null, Buffer.from(claim.message), held.key).toString("base64") };
  }
  if (which === "play") { // gifts of packs only, never the general "sign"
    if (req.op !== "signgift" || typeof req.tx !== "string" || req.tx.length > 4000 || typeof req.memo !== "string" || req.memo.length > 200) return { error: "not understood" };
    let gift: WireTx;
    try { gift = parseTx(new Uint8Array(Buffer.from(req.tx, "base64"))); } catch { return { error: "that isn't a transaction" }; }
    const total = Number(req.total);
    const why = giftRefusal(gift, held.address, total, req.memo);
    if (why) { console.warn(`[signer] REFUSED a play (gift) transaction: ${why}`); return { error: `refused: ${why}` }; }
    const day = Math.floor(Date.now() / 86_400_000);
    if (!spend(day, total) && Number.isFinite(giftDay())) { console.warn("[signer] REFUSED a play (gift) transaction: the day's ledger could not be written"); return { error: "refused: the day's ledger could not be written" }; }
    console.log(`[signer] signed a gift payment of $${total} (today: $${giftSpent.usd}${Number.isFinite(giftDay()) ? ` of $${giftDay()}` : ""})`);
    return { sig: crypto.sign(null, Buffer.from(gift.message), held.key).toString("base64") };
  }
  if (req.op !== "sign" || typeof req.tx !== "string" || req.tx.length > 2400) return { error: "not understood" };
  let wire: WireTx;
  try { wire = parseTx(new Uint8Array(Buffer.from(req.tx, "base64"))); } catch { return { error: "that isn't a transaction" }; }
  const no = refusal(which, wire, held.address);
  if (no) { console.warn(`[signer] REFUSED a ${which} transaction: ${no}`); return { error: `refused: ${no}` }; }
  return { sig: crypto.sign(null, Buffer.from(wire.message), held.key).toString("base64") };
}

export function startSigner(socket: string, keysDir: string): net.Server {
  try { fs.unlinkSync(socket); } catch { /* none there */ }
  const server = net.createServer((c) => {
    let buf = "", answered = false;
    c.setTimeout(5_000, () => c.destroy());
    c.on("error", () => { /* a client went away */ });
    c.on("data", (d) => {
      if (answered) return; // one request, one answer: anything sent after it is not a second request
      buf += d.toString("utf8");
      if (buf.length > 8_000) return void c.destroy();
      const nl = buf.indexOf("\n");
      if (nl < 0) return;
      answered = true;
      let out: Record<string, unknown>;
      try { out = answer(keysDir, JSON.parse(buf.slice(0, nl))); } catch { out = { error: "not understood" }; }
      c.end(JSON.stringify(out) + "\n");
    });
  });
  server.maxConnections = 32; // the game asks one thing at a time; a flood is refused, not queued in memory
  server.on("error", (e) => console.error("[signer] socket error:", (e as Error)?.message)); // never an uncaught exception (a restart)
  const old = process.umask(0o117); // the socket: this user and its group (the game) only
  server.listen(socket, () => { process.umask(old); console.log(`[signer] listening on ${socket}`); });
  return server;
}

// Run as a program (not when a test imports it).
if (process.env.PP_SIGNER_SOCKET && process.env.PP_SIGNER_KEYS && process.argv[1]?.replace(/\\/g, "/").endsWith("/signer.ts")) {
  for (const k of ["referee", "burn", "play"] as KeyName[]) { const r = answer(process.env.PP_SIGNER_KEYS, { op: "address", key: k }); console.log(`[signer] ${k}: ${r.address ?? r.error}`); }
  startSigner(process.env.PP_SIGNER_SOCKET, process.env.PP_SIGNER_KEYS);
}
