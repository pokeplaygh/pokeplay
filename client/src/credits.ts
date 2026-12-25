// Credits, the client's side (rules in shared credits.ts). The balance is the server's: it is
// told to us (on joining, and in every answer here) and never changed locally.
import type { Room } from "@colyseus/sdk";
import { player, type ItemBox } from "./state";
import { addSystemLine } from "./chat";
import type { PlayCfg } from "@pn/shared";

export interface CreditsResult {
  kind?: string; ok?: boolean; error?: string; credits?: number;
  delivered?: string; itemBox?: ItemBox; shinyMount?: boolean; baseName?: string;
  blockhash?: string; lamports?: number; worth?: number;
  /** A gift: who it went to, and whether they were online to be told. */
  to?: string; online?: boolean;
  /** $PLAY (shared playtoken.ts): its price and this wallet's balance; a quote; a payment still out. */
  usd?: number; balance?: number; id?: string; tx?: string; raw?: string; amount?: number; dest?: string; memo?: string; pending?: boolean; sig?: string;
}

/** Whether Credits sell for $PLAY, as the server says (play:cfg). Before launch: off, and SOL is used. */
export let playCfg: PlayCfg = { on: false, mint: "", program: "", decimals: 0, paused: false };
const playWatchers = new Set<() => void>();
export function watchPlay(fn: () => void): () => void { playWatchers.add(fn); return () => playWatchers.delete(fn); }

let room: Room | undefined;
const waiting: Record<string, (m: CreditsResult) => void> = {};

export function bindCredits(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("play:cfg", (m: PlayCfg) => {
    if (!m || typeof m !== "object") return;
    playCfg = { on: !!m.on, mint: String(m.mint ?? ""), program: String(m.program ?? ""), decimals: m.decimals | 0, paused: !!m.paused, referee: String(m.referee ?? ""), ...(m.test ? { test: String(m.test) } : {}) };
    for (const fn of playWatchers) fn();
  });
  r.onMessage("credits:result", (m: CreditsResult) => {
    if (typeof m?.credits === "number") player.credits = Math.max(0, Math.floor(m.credits));
    const w = waiting[m?.kind ?? ""];
    if (w) { delete waiting[m.kind!]; w(m); }
  });
  setTimeout(() => void claimPending(), 6000);
}

// A payment that was SENT but not yet answered for (audit 2026-12-17). The money leaves the wallet
// before the server is asked to add the Credits; a dropped connection or a closed tab in between
// left the buyer with nothing but a line in chat. The payment's id is kept on this device until
// the server has given a final answer, and is asked about again the next time the game connects.
// (The id is public, and the server only ever credits the wallet that paid, once.)
const PENDING = "pp_pending_credits";
interface Pending { sig: string; credits: number; at: number }
const WEEK = 7 * 24 * 3600_000;
function pending(): Pending[] {
  try {
    const a = JSON.parse(localStorage.getItem(PENDING) ?? "[]");
    return Array.isArray(a) ? a.filter((p) => typeof p?.sig === "string" && Number.isFinite(p?.credits) && Date.now() - (Number(p?.at) || 0) < WEEK).slice(-20) : [];
  } catch { return []; }
}
const store = (list: Pending[]) => { try { if (list.length) localStorage.setItem(PENDING, JSON.stringify(list)); else localStorage.removeItem(PENDING); } catch { /* private mode */ } };
/** Call the moment a payment has been sent, before asking the server about it. */
export function rememberPayment(sig: string, credits: number) { store([...pending().filter((p) => p.sig !== sig), { sig, credits, at: Date.now() }]); }
const forget = (sig: string) => store(pending().filter((p) => p.sig !== sig));
/** An answer that will not change by asking again: the payment is settled, one way or the other. */
const FINAL = /already been redeemed|too low|didn't reach the treasury|failed on-chain|not a Credit pack|not a payment signature|not the payment's signature/i;
let claiming = false;
async function claimPending() {
  if (claiming) return;
  claiming = true;
  try {
    for (const p of pending()) {
      const res = await ask("buy", { sig: p.sig, credits: p.credits });
      if (res.ok) {
        forget(p.sig);
        addSystemLine([{ t: `Your earlier payment went through: ${p.credits.toLocaleString("en-US")} Credits were added. You now have ${player.credits.toLocaleString("en-US")}.`, c: "green" }], "system");
      } else if (FINAL.test(res.error ?? "")) forget(p.sig);
      await new Promise((r) => setTimeout(r, 1500));
    }
  } finally { claiming = false; }
}

function ask(kind: string, msg: object): Promise<CreditsResult> {
  return new Promise((res) => {
    if (!room) return res({ error: "You're offline." });
    if (waiting[kind]) return res({ error: "One moment: the last request is still being answered." });
    waiting[kind] = res;
    room.send("credits:" + kind, msg);
    setTimeout(() => {
      if (waiting[kind] !== res) return;
      delete waiting[kind];
      res({ error: "The server did not answer. Check your Credits before trying again." });
    }, 45_000);
  });
}

/** Credits were paid for on-chain (`sig`): have the server check the payment and add them. */
export const buyCredits = async (sig: string, credits: number) => {
  const res = await ask("buy", { sig, credits });
  if (res.ok || FINAL.test(res.error ?? "")) forget(sig);
  return res;
};
/** Buy a PokePlay Shop item with Credits. */
export const spendCredits = (item: string) => ask("spend", { item });
/** Buy a PokePlay Shop item as a gift for another trainer (it goes to their Item Box). */
export const giftCredits = (item: string, to: string) => ask("gift", { item, to });
/** What paying needs from the chain (a recent blockhash, the wallet's balance). The server asks
 *  for it: the public RPC refuses a browser on our site. */
export const chainInfo = () => ask("chain", {});
/** $PLAY: its live price and this wallet's balance. */
export const playInfo = () => ask("playinfo", {});
/** $PLAY: the exact payment for a pack, for the wallet to sign. */
export const playQuote = (credits: number) => ask("playquote", { credits });
/** $PLAY: that payment, signed by the wallet; the server checks it again, sends it and adds the Credits. */
export const playSubmit = (id: string, tx: string) => ask("playsubmit", { id, tx });
/** Use a Credit Voucher from the bag. */
export const redeemVoucher = (item: string) => ask("redeem", { item });
