// $PLAY, PokePlay's own token (the owner, 2026-12-18): ticker PLAY, name PokePlay, launched on Pump.fun.
//
// Its use in the game: Credits are bought with $PLAY ONLY (not SOL) once it has launched, at its
// live market price (100 Credits = $1, shared credits.ts). Every $PLAY paid goes to the BURN WALLET,
// and the server burns whatever lands there, automatically (server playtoken.ts). The mint is set in
// the Dev Panel at launch, so launching needs no release.
//
// A payment is ONE transaction the server builds and the buyer signs:
//   1. create the burn wallet's token account if it isn't there yet (idempotent: nothing if it is);
//   2. TransferChecked: exactly the quoted amount, from the buyer to the burn wallet's account;
//   3. a memo naming the quote.
// The browser runs checkPlayBuy on it before the wallet is asked (and works out the burn wallet's
// account itself); the server only ever sends the exact bytes it built. No Solana library here.
import type { WireTx } from "./ccguard";
import type { RawIx } from "./cardstake";

export const PLAY_SYMBOL = "PLAY";
export const PLAY_NAME = "PokePlay";
/** Receives every $PLAY paid for Credits, and burns it. Its key lives only on the game server. */
export const PLAY_BURN_WALLET = "PLAY3TaYJFujJx6rKj8uX5CYzJ3BrSVMArTWYABofnq";

export const SPL_TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const SPL_TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const SYSTEM = "11111111111111111111111111111111";
const COMPUTE = "ComputeBudget111111111111111111111111111111";
/** Lighthouse: the assertion program wallets (Phantom) add to a transaction to guard their user. */
const LIGHTHOUSE = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";
/** The payment's own network fee settings: at most 120,000 units at 50,000 micro-lamports (0.000006 SOL).
 *  They are in the payment so that a wallet has no reason to add its own. */
export const PLAY_CU_LIMIT = 120_000;
export const PLAY_CU_PRICE = 50_000n;

/** What the game knows about $PLAY, as the server sends it (play:cfg). `on`: Credits sell for $PLAY. */
export interface PlayCfg { on: boolean; mint: string; program: string; decimals: number; paused: boolean; /** The game's referee wallet: holds $PLAY staked on wagers, bid in auctions and paid in trades and sales, until it pays it out. */ referee?: string; /** Only on the owner's test server: the test wallet that Credits payments go to instead of the burn wallet. */ test?: string }

// --- $PLAY between players (2026-12-18): wagers, the Global Market and trades ----------------------------
// Every stake, bid, purchase and trade payment is ONE payment by ONE player into the referee wallet
// (a "deposit"), checked like a Credits payment. The game then pays out from the referee wallet:
// the pot to the winner, the price to the seller, a refund when something falls through, and the burn.
/** Burned from every $PLAY wager pot the winner collects, and from every $PLAY sale: 2.5% (the owner). */
export const PLAY_WAGER_BURN_BP = 250;
export const PLAY_MARKET_BURN_BP = 250;
/** `bp` basis points of a raw amount, rounded down. */
export const bpOf = (raw: bigint, bp: number) => (raw * BigInt(bp)) / 10_000n;
/** The smallest stake, bid, price or trade amount, in whole $PLAY. */
export const PLAY_MIN = 1;
export const playDepositMemo = (purpose: string, id: string) => `PokePlay ${purpose} ${id}`;
/** A typed amount of $PLAY as a raw amount, or null if it isn't a sensible one (at most 6 decimals typed). */
export function playRaw(amount: unknown, decimals: number): bigint | null {
  const t = String(amount ?? "").trim().replace(/,/g, "");
  if (!/^\d{1,15}(\.\d{1,6})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  if (frac.length > decimals) return null;
  const raw = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
  return raw >= BigInt(PLAY_MIN) * 10n ** BigInt(decimals) ? raw : null;
}

/** A u64, little-endian. */
export function u64le(n: bigint): number[] {
  const out: number[] = [];
  for (let i = 0; i < 8; i++) { out.push(Number(n & 0xffn)); n >>= 8n; }
  return out;
}
export function readU64(b: Uint8Array, at: number): bigint {
  let n = 0n;
  for (let i = 7; i >= 0; i--) n = (n << 8n) | BigInt(b[at + i]);
  return n;
}

/** A raw amount as a number of whole tokens, for showing. */
export const playUi = (raw: bigint | string, decimals: number) => Number(BigInt(raw)) / 10 ** decimals;
/** "12,345" / "1.25M": short enough for a price button. */
export function playShort(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace(/\.?0+$/, "")}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2).replace(/\.?0+$/, "")}M`;
  return n >= 100 ? Math.ceil(n).toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// --- instructions ------------------------------------------------------------------------------------
/** Create `owner`'s associated token account for `mint` if it doesn't exist yet; `payer` pays the rent. */
export const createAtaIdempotent = (payer: string, ata: string, owner: string, mint: string, program: string): RawIx => ({
  program: ATA_PROGRAM, data: [1],
  accounts: [{ key: payer, signer: true, writable: true }, { key: ata, writable: true }, { key: owner }, { key: mint }, { key: SYSTEM }, { key: program }],
});
export const transferChecked = (program: string, from: string, mint: string, to: string, owner: string, amount: bigint, decimals: number): RawIx => ({
  program, data: [12, ...u64le(amount), decimals],
  accounts: [{ key: from, writable: true }, { key: mint }, { key: to, writable: true }, { key: owner, signer: true }],
});
export const burnChecked = (program: string, account: string, mint: string, owner: string, amount: bigint, decimals: number): RawIx => ({
  program, data: [15, ...u64le(amount), decimals],
  accounts: [{ key: account, writable: true }, { key: mint, writable: true }, { key: owner, signer: true }],
});
export const computeLimitIx = (units: number): RawIx => ({ program: COMPUTE, data: [2, units & 0xff, (units >> 8) & 0xff, (units >> 16) & 0xff, (units >>> 24) & 0xff], accounts: [] });
export const computePriceIx = (microLamports: bigint): RawIx => ({ program: COMPUTE, data: [3, ...u64le(microLamports)], accounts: [] });
export const memoIx = (text: string): RawIx => ({ program: MEMO_PROGRAM, data: [...new TextEncoder().encode(text)], accounts: [] });

/** The memo on a Credits payment: names the quote, so one payment can't be passed off as another. */
export const playMemo = (quoteId: string, credits: number) => `PokePlay ${credits} Credits ${quoteId}`;

export interface PlayQuoteCheck {
  mint: string; program: string; decimals: number; dest: string; amount: bigint; memo: string;
  /** Whose token account `dest` is: the burn wallet (Credits; the default) or the referee wallet (a deposit). */
  destOwner?: string;
  /** One more token account the payment may open: the trainer's who is to be paid (a seller with no $PLAY yet). */
  open?: { ata: string; owner: string };
}

/** Why this transaction must NOT be signed as a Credits payment in $PLAY, or null when it is exactly
 *  one: paid and signed by this wallet alone, moving exactly the quoted amount of the game's $PLAY
 *  to `dest` (the burn wallet's account; the caller checks that address itself), with the quote's
 *  memo, and nothing else at all but its small, capped network fee.
 *
 *  `signedByWallet`: the SERVER's check of what came back from the wallet. A wallet may add its own
 *  guard instructions (Lighthouse) and change the fee; those are the buyer's wallet's business and
 *  are let through. Everything about the payment itself is checked exactly the same. */
export function checkPlayBuy(tx: WireTx, wallet: string, q: PlayQuoteCheck, signedByWallet = false): string | null {
  if (tx.lookups) return "it uses address tables";
  if (tx.numRequiredSignatures !== 1 || tx.keys[0] !== wallet) return "it isn't paid and signed by your wallet alone";
  if (q.program !== SPL_TOKEN && q.program !== SPL_TOKEN_2022) return "the token program is unknown";
  let transfers = 0, memos = 0;
  for (const ix of tx.instructions) {
    const prog = tx.keys[ix.program];
    const acc = (i: number) => tx.keys[ix.accounts[i]];
    if (prog === COMPUTE) {
      if (signedByWallet) continue;
      const limit = ix.data.length === 5 && ix.data[0] === 2 ? (ix.data[1] | (ix.data[2] << 8) | (ix.data[3] << 16) | (ix.data[4] << 24)) >>> 0 : -1;
      const price = ix.data.length === 9 && ix.data[0] === 3 ? readU64(ix.data, 1) : -1n;
      if (!(limit >= 0 && limit <= PLAY_CU_LIMIT) && !(price >= 0n && price <= PLAY_CU_PRICE)) return "its network fee is higher than it should be";
    } else if (prog === LIGHTHOUSE && signedByWallet) {
      continue;
    } else if (prog === ATA_PROGRAM) {
      if (!(ix.data.length === 1 && ix.data[0] === 1)) return "it does something unexpected with token accounts";
      const mine = acc(1) === q.dest && acc(2) === (q.destOwner ?? PLAY_BURN_WALLET);
      const theirs = !!q.open && acc(1) === q.open.ata && acc(2) === q.open.owner;
      if (acc(0) !== wallet || !(mine || theirs) || acc(3) !== q.mint || acc(4) !== SYSTEM || acc(5) !== q.program)
        return "it opens a token account it shouldn't";
    } else if (prog === q.program) {
      if (ix.data.length !== 10 || ix.data[0] !== 12) return "it does something other than a transfer with your tokens";
      if (acc(1) !== q.mint) return "it moves a different token";
      if (acc(2) !== q.dest) return "the tokens don't go where they should";
      if (acc(3) !== wallet) return "it moves tokens that aren't yours";
      if (readU64(ix.data, 1) !== q.amount || ix.data[9] !== q.decimals) return "the amount isn't the one you were quoted";
      transfers++;
    } else if (prog === MEMO_PROGRAM) {
      if (new TextDecoder().decode(ix.data) !== q.memo) return "its note isn't this purchase's";
      memos++;
    } else return "it calls a program a payment doesn't need";
  }
  if (transfers !== 1) return "it doesn't make exactly one payment";
  if (memos !== 1) return "it has no purchase note";
  return null;
}
