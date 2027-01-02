// Credit Shop payments — client-side. Items are priced in USD ($); the buyer pays the
// SOL-equivalent at the live SOL/USD rate as a native SOL transfer (wallet → PAY.treasury).
// The SERVER re-verifies the on-chain payment before delivering (see server/src/playbuy.ts).
// Everything is a no-op / disabled until a treasury is configured — see payConfigured().

import { PublicKey, Transaction, SystemProgram } from "@solana/web3.js";
import { PAY, payConfigured, LAMPORTS_PER_SOL } from "@pn/shared";
import { chainInfo } from "./credits";
import { PAYMENTS_OFF } from "./testbuild";

// The Phantom (or compatible) provider the boot gate already connected.
function provider(): any {
  const w = window as any;
  return w.phantom?.solana ?? w.solana ?? null;
}
// Nothing here talks to a Solana RPC: the public one answers a browser on our site with "403
// Access forbidden". The game server reads the chain for us (credits.ts chainInfo), the wallet
// sends the payment through its own connection, and the server confirms it before delivering.

// Live SOL/USD price, cached briefly (CoinGecko; swap for a paid feed / Pyth in production).
let _rate = 0, _rateAt = 0;
export async function getSolUsdRate(): Promise<number> {
  if (_rate && Date.now() - _rateAt < 30_000) return _rate;
  const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd");
  const j = await r.json();
  const p = Number(j?.solana?.usd);
  if (!(p > 0)) throw new Error("Couldn't fetch the SOL price.");
  _rate = p; _rateAt = Date.now();
  return p;
}

/** The connected wallet's SOL balance (whole SOL), or 0 if unavailable. */
export async function getSolBalance(walletPubkey: string): Promise<number> {
  if (!payConfigured() || !walletPubkey) return 0;
  return ((await chainInfo()).lamports ?? 0) / LAMPORTS_PER_SOL;
}

/** How many SOL a USD price currently costs (for display / confirm text). */
export async function usdToSol(usd: number): Promise<number> {
  return usd / (await getSolUsdRate());
}

/** Pay `usd` dollars worth of SOL to the treasury. Builds a native SOL transfer, has the
 *  wallet sign+send it, and returns the transaction signature. Throws on any failure. The payment
 *  is NOT confirmed here: the server looks for it on-chain (and is asked again until it shows). */
export async function payWithSol(usd: number): Promise<string> {
  if (!payConfigured()) throw new Error("Purchases aren't open yet.");
  if (PAYMENTS_OFF) throw new Error("Purchases are off on this test server."); // testbuild.ts
  const p = provider();
  const buyerStr: string | undefined = (p?.publicKey ?? (window as any).PP_WALLET)?.toString?.() ?? (window as any).PP_WALLET;
  if (!p || !buyerStr) throw new Error("Connect your wallet first.");
  const rate = await getSolUsdRate();
  const lamports = Math.round((usd / rate) * LAMPORTS_PER_SOL);
  if (!(lamports > 0)) throw new Error("Invalid price.");
  const buyer = new PublicKey(buyerStr);
  const chain = await chainInfo();
  if (!chain.blockhash) throw new Error(chain.error || "Couldn't reach the Solana network. Try again in a moment.");
  const tx = new Transaction().add(SystemProgram.transfer({
    fromPubkey: buyer, toPubkey: new PublicKey(PAY.treasury), lamports,
  }));
  tx.feePayer = buyer;
  tx.recentBlockhash = chain.blockhash;
  const { signature } = await p.signAndSendTransaction(tx);
  if (!signature) throw new Error("The wallet did not send the payment.");
  return String(signature);
}
