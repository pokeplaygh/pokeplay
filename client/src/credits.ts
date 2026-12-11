// Credits, the client's side (rules in shared credits.ts). The balance is the server's: it is
// told to us (on joining, and in every answer here) and never changed locally.
import type { Room } from "@colyseus/sdk";
import { player, type ItemBox } from "./state";

export interface CreditsResult {
  kind?: string; ok?: boolean; error?: string; credits?: number;
  delivered?: string; itemBox?: ItemBox; shinyMount?: boolean; baseName?: string;
  blockhash?: string; lamports?: number; worth?: number;
  /** A gift: who it went to, and whether they were online to be told. */
  to?: string; online?: boolean;
}

let room: Room | undefined;
const waiting: Record<string, (m: CreditsResult) => void> = {};

export function bindCredits(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("credits:result", (m: CreditsResult) => {
    if (typeof m?.credits === "number") player.credits = Math.max(0, Math.floor(m.credits));
    const w = waiting[m?.kind ?? ""];
    if (w) { delete waiting[m.kind!]; w(m); }
  });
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
export const buyCredits = (sig: string, credits: number) => ask("buy", { sig, credits });
/** Buy a PokePlay Shop item with Credits. */
export const spendCredits = (item: string) => ask("spend", { item });
/** Buy a PokePlay Shop item as a gift for another trainer (it goes to their Item Box). */
export const giftCredits = (item: string, to: string) => ask("gift", { item, to });
/** What paying needs from the chain (a recent blockhash, the wallet's balance). The server asks
 *  for it: the public RPC refuses a browser on our site. */
export const chainInfo = () => ask("chain", {});
/** Use a Credit Voucher from the bag. */
export const redeemVoucher = (item: string) => ask("redeem", { item });
