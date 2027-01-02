// Packs the GAME gives away (the owner, 2026-12-23): the Fishing Contest's and the Gold Rush's $50
// pack, tournament pack prizes, and a pack an admin gifts from the Dev Panel. They are paid by the
// PLAY wallet (the wallet that launches $PLAY and receives the creator rewards), as an ordinary
// Collector Crypt gift: the same generateGift -> sign -> submit as a player's gift (collectorcrypt.ts
// startGift / finishGift, with all of their checks), except that the signature comes from the signer
// (signer.ts, key "play": it signs nothing but such a gift, within a per-gift and a per-day limit).
//
// Where the key is: on live, with the signer only. Elsewhere (dev, staging, tests) a key FILE in the
// data directory (play-wallet.key), read through the very same rule. No key: nothing is sent, and
// prizes stay "owed" for the admin to gift by hand, as before.
import { parseTx } from "@pn/shared";
import { startGift, finishGift, listMachines, type GiftDone } from "./collectorcrypt.js";
import { signerOn, signerAddress, signerSignClaim, signerSignGift, signerSignSwap } from "./signclient.js";
import { packsPaidInSol, readyUsdc, usedUsdc } from "./solswap.js";
import { answer } from "./signer.js";

const dataDir = () => process.env.PP_DATA_DIR || process.cwd();
let localAddr: { at: number; v: string } | null = null;

/** The PLAY wallet's address, or "" when the game has no way to sign for it. */
export function playWallet(): string {
  if (signerOn()) return signerAddress("play");
  if (localAddr && Date.now() - localAddr.at < 60_000) return localAddr.v;
  const r = answer(dataDir(), { op: "address", key: "play" });
  localAddr = { at: Date.now(), v: typeof r.address === "string" ? r.address : "" };
  return localAddr.v;
}

async function signGift(tx: Uint8Array, total: number, memo: string): Promise<Uint8Array> {
  if (signerOn()) return signerSignGift(tx, total, memo);
  const r = answer(dataDir(), { op: "signgift", key: "play", tx: Buffer.from(tx).toString("base64"), total, memo });
  if (typeof r.sig !== "string") throw new Error(`the gift would not be signed: ${r.error ?? "no answer"}`);
  return new Uint8Array(Buffer.from(r.sig, "base64"));
}

async function signSwap(tx: Uint8Array, usdc: bigint): Promise<Uint8Array> {
  if (signerOn()) return signerSignSwap(tx, Number(usdc));
  const r = answer(dataDir(), { op: "signswap", key: "play", tx: Buffer.from(tx).toString("base64"), usdc: Number(usdc) });
  if (typeof r.sig !== "string") throw new Error(`the exchange would not be signed: ${r.error ?? "no answer"}`);
  return new Uint8Array(Buffer.from(r.sig, "base64"));
}

/** The signature of a claim of the creator rewards (pumpclaim.ts). */
export async function signClaim(tx: Uint8Array): Promise<Uint8Array> {
  if (signerOn()) return signerSignClaim(tx);
  const r = answer(dataDir(), { op: "signclaim", key: "play", tx: Buffer.from(tx).toString("base64") });
  if (typeof r.sig !== "string") throw new Error(`the claim would not be signed: ${r.error ?? "no answer"}`);
  return new Uint8Array(Buffer.from(r.sig, "base64"));
}

let sending = false;
/** Gift `count` of pack `id` to the trainer at `to`, paid by the PLAY wallet. One at a time.
 *  `unsure: true` means the payment MAY have gone through (Collector Crypt did not answer after it
 *  was handed the signed payment): never send that one again without looking first. */
export async function sendPack(to: string, toName: string, id: string, count = 1): Promise<GiftDone & { unsure?: boolean; /** nothing was asked of Collector Crypt: try again shortly */ busy?: boolean; /** nor here: the SOL for it is not ready (too little in the wallet), try again in a while */ later?: boolean }> {
  const wallet = playWallet();
  if (!wallet) return { error: "The PLAY wallet's key is not installed, so the game can't send packs by itself." };
  if (sending) return { error: "Another pack is being sent. Try again in a moment.", busy: true };
  sending = true;
  try {
    // The USDC for it is bought with the wallet's SOL first (solswap.ts). Only where a pack can really
    // be sent: with payments off, or to the wallet itself, startGift says no and nothing is bought.
    const inSol = packsPaidInSol(), off = process.env.PP_PAYMENTS_OFF === "1" && process.env.PP_CC_REAL !== "1";
    if (inSol && !off && to !== wallet && Number.isInteger(count) && count > 0) {
      const m = (await listMachines().catch(() => [])).find((x) => x.id === id);
      if (!m) return { error: "That pack isn't available." };
      try { await readyUsdc(wallet, Math.round(m.price * count * 1e6) / 1e6, signSwap); }
      catch (e) { return { error: `The pack's SOL payment isn't ready: ${String((e as Error)?.message ?? e).slice(0, 160)}.`, later: true }; }
    }
    const g = await startGift(wallet, to, toName, id, count, true);
    if (g.error || !g.tx || !g.memo || !g.total) return { error: g.error ?? "Collector Crypt didn't prepare the gift.", ...(/^One moment/.test(g.error ?? "") ? { busy: true } : {}) };
    const raw = Buffer.from(g.tx, "base64");
    const wire = parseTx(new Uint8Array(raw));
    const slot = wire.keys.slice(0, wire.numRequiredSignatures).indexOf(wallet);
    if (slot < 0 || wire.numRequiredSignatures > 127) return { error: "The gift isn't a payment from the PLAY wallet." };
    let sig: Uint8Array;
    try { sig = await signGift(new Uint8Array(raw), g.total, g.memo); } catch (e) { return { error: (e as Error).message }; }
    Buffer.from(sig).copy(raw, 1 + 64 * slot); // the signatures start after their one-byte count
    const done = await finishGift(wallet, g.memo, raw.toString("base64"));
    if (inSol && (done.ok || done.unsure)) usedUsdc(g.total);
    return done.unsure ? { ...done, error: `${done.error} (gift code ${g.memo})` } : done;
  } catch (e) {
    return { error: String((e as Error)?.message ?? e).slice(0, 200) };
  } finally { sending = false; }
}

/** The pack that is an event's prize: the one that costs exactly `usd`. Several at that price: a
 *  Pokémon one first. Null when Collector Crypt sells none at that price right now. */
export async function packWorth(usd: number): Promise<{ id: string; name: string; price: number } | null> {
  const list = (await listMachines().catch(() => [])).filter((m) => Math.round(m.price * 100) === Math.round(usd * 100));
  const m = list.find((x) => x.cat === "pokemon") ?? list[0];
  return m ? { id: m.id, name: m.name, price: m.price } : null;
}

/** For tests. */
export function _resetPackSend() { localAddr = null; sending = false; }
