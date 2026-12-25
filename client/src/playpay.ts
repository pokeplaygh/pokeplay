// Paying with $PLAY (shared playtoken.ts). Two kinds of payment, signed the same way:
//   - Credits: to the BURN wallet (payCreditsWithPlay);
//   - a deposit: a wager stake, an auction bid, a Global Market purchase or a trade payment, to the
//     game's REFEREE wallet, which pays it out (server playescrow.ts) (payDeposit).
// The server builds the payment; this page checks it before the wallet is asked: exactly the quoted
// $PLAY, from this wallet, to the right wallet's own token account (worked out here with
// @solana/web3.js, not taken from the server), and nothing else. The wallet signs it and it goes back
// to the server whole (a wallet may add its own guard instructions before signing, Phantom does),
// which checks it once more, sends it and acts on it.
import type { Room } from "@colyseus/sdk";
import { PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { ATA_PROGRAM, PLAY_BURN_WALLET, checkPlayBuy, checkCardDeposit, parseTx } from "@pn/shared";
import { playCfg, playQuote, playSubmit, type CreditsResult } from "./credits";
import { DEV_SERVER } from "./testbuild";
import tokenIcon from "./assets/play-token.png";

/** The $PLAY logo, for prices and balances. */
export const PLAY_ICON = tokenIcon;
export const playIconHtml = (size = 16) => `<img src="${PLAY_ICON}" alt="$PLAY" width="${size}" height="${size}" style="vertical-align:-3px;border-radius:50%" draggable="false"/>`;
/** "1,234.5 $PLAY" */
export const playText = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 4 })} $PLAY`;

function tokenAccount(owner: string, mint: string, program: string): string {
  return PublicKey.findProgramAddressSync(
    [new PublicKey(owner).toBuffer(), new PublicKey(program).toBuffer(), new PublicKey(mint).toBuffer()],
    new PublicKey(ATA_PROGRAM),
  )[0].toBase58();
}
const b64ToBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const bytesToB64 = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const provider = () => (window as any).phantom?.solana ?? (window as any).solana;

interface Quoted { id?: string; tx?: string; raw?: string; memo?: string; open?: { ata?: string; owner?: string }; error?: string }
/** Check a quoted payment, have the wallet sign it, and give back the signed transaction. */
async function signPayment(q: Quoted, to: string): Promise<{ tx?: string; error?: string; cancelled?: boolean }> {
  const cfg = playCfg;
  const p = provider();
  const wallet: string = (p?.publicKey ?? (window as any).PP_WALLET)?.toString?.() ?? "";
  if (!p?.signTransaction || !wallet || wallet !== (window as any).PP_WALLET) return { error: "Your wallet can't approve this. Log in with Phantom." };
  if (q.error || !q.id || !q.tx || !q.raw || !q.memo) return { error: q.error || "The payment couldn't be prepared. Nothing was taken." };
  let raw: Uint8Array;
  try {
    // A payment may also open the token account of the trainer being paid: it must really be theirs.
    const open = q.open?.ata && q.open.owner ? { ata: String(q.open.ata), owner: String(q.open.owner) } : undefined;
    if (open && tokenAccount(open.owner, cfg.mint, cfg.program) !== open.ata) return { error: "The payment was stopped, because it opens an account it shouldn't. Nothing was taken." };
    const want = { mint: cfg.mint, program: cfg.program, decimals: cfg.decimals, dest: tokenAccount(to, cfg.mint, cfg.program), destOwner: to, open, amount: BigInt(q.raw), memo: q.memo };
    raw = b64ToBytes(q.tx);
    const bad = checkPlayBuy(parseTx(raw), wallet, want);
    if (bad) return { error: `The payment was stopped, because ${bad}. Nothing was taken.` };
  } catch { return { error: "The payment couldn't be checked. Nothing was taken." }; }
  let signed: Transaction | VersionedTransaction;
  try { signed = await p.signTransaction(Transaction.from(raw)); }
  catch { return { cancelled: true }; }
  try { return { tx: bytesToB64(new Uint8Array(signed.serialize())) }; }
  catch { return { error: "Your wallet's approval could not be read. Nothing was taken." }; }
}

/** Pay for a Credits pack in $PLAY. `cancelled`: the player said no in their wallet. */
export async function payCreditsWithPlay(credits: number, onSent: () => void): Promise<CreditsResult & { cancelled?: boolean }> {
  if (!playCfg.on) return { error: "$PLAY isn't live yet." };
  const q = await playQuote(credits);
  // The burn wallet, always: except on the owner's dev server, whose test route names a test wallet.
  const s = await signPayment(q, DEV_SERVER && playCfg.test ? playCfg.test : PLAY_BURN_WALLET);
  if (!s.tx) return { error: s.error, cancelled: s.cancelled };
  onSent();
  return playSubmit(q.id!, s.tx);
}

// --- $PLAY between players: ask the server (play:req -> play:res), and pay a deposit ---------------------
let room: Room | undefined;
let nextRid = 1;
const waiting = new Map<number, (m: any) => void>();
export function bindPlayPay(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("play:res", (m: { rid?: number }) => { const w = waiting.get(Number(m?.rid)); if (w) { waiting.delete(Number(m.rid)); w(m); } });
}
export function playReq<T = any>(kind: string, msg: object = {}, timeoutMs = 45_000): Promise<T & { error?: string }> {
  return new Promise((res) => {
    if (!room) return res({ error: "You're offline." } as any);
    const rid = nextRid++;
    waiting.set(rid, res);
    room.send("play:req", { ...msg, rid, kind });
    setTimeout(() => { if (waiting.delete(rid)) res({ error: "The server did not answer. Check before trying again." } as any); }, timeoutMs);
  });
}
/** Can $PLAY be used between players right now? */
export const playReady = () => playCfg.on && !playCfg.paused && !!playCfg.referee;

export interface DepositResult { held?: boolean; pending?: boolean; cancelled?: boolean; error?: string }
/** Pay a deposit: `quoteKind` is the play:req that prices it (the server knows what it is for).
 *  held: it is in. pending: sent, the network is still confirming it (the game acts by itself when it lands). */
export async function payDeposit(quoteKind: string, msg: object, onSent?: () => void): Promise<DepositResult> {
  if (!playReady()) return { error: "$PLAY isn't available right now." };
  const q = await playReq<Quoted>(quoteKind, msg);
  const s = await signPayment(q, playCfg.referee!);
  if (!s.tx) return { error: s.error, cancelled: s.cancelled };
  onSent?.();
  return playReq<DepositResult>("deposit", { id: q.id, tx: s.tx });
}
/** This wallet's $PLAY, and its price (for showing). */
export const playBalance = () => playReq<{ usd?: number; balance?: number }>("balance");

// --- Collector Crypt cards paid into the referee wallet (shared carddeposit.ts) --------------------------
// A card wager's stake, or this trainer's cards in a trade: ONE transaction this wallet signs alone,
// which moves only the cards in `expect` (what this screen shows) to the game's referee wallet. The
// game hands them on, or back, by itself.
export async function payCardDeposit(purpose: "wager" | "trade", id: string, expect: string[], onSent?: () => void): Promise<DepositResult> {
  const p = provider();
  const wallet: string = (p?.publicKey ?? (window as any).PP_WALLET)?.toString?.() ?? "";
  if (!p?.signTransaction || !wallet || wallet !== (window as any).PP_WALLET) return { error: "Your wallet can't approve this. Log in with Phantom." };
  const q = await playReq<{ id?: string; tx?: string; cards?: string[]; referee?: string; memo?: string }>("cardquote", { purpose, id });
  if (q.error || !q.id || !q.tx || !q.referee || !q.memo) return { error: q.error || "It couldn't be prepared. Nothing moved." };
  if (playCfg.referee && q.referee !== playCfg.referee) return { error: "It was stopped, because the cards would not go to the game's wallet. Nothing moved." };
  let raw: Uint8Array;
  try {
    raw = b64ToBytes(q.tx);
    const bad = checkCardDeposit(parseTx(raw), wallet, q.referee, expect, q.memo);
    if (bad) return { error: `It was stopped, because ${bad}. Nothing moved.` };
  } catch { return { error: "It couldn't be checked. Nothing moved." }; }
  let signed: Transaction | VersionedTransaction;
  try { signed = await p.signTransaction(Transaction.from(raw)); }
  catch { return { cancelled: true }; }
  let tx: string;
  try { tx = bytesToB64(new Uint8Array(signed.serialize())); }
  catch { return { error: "Your wallet's approval could not be read. Nothing moved." }; }
  onSent?.();
  return playReq<DepositResult>("carddeposit", { id: q.id, tx });
}
