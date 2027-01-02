// The game's side of the signer (signer.ts). Where PP_SIGNER_SOCKET is set (the live server), the
// game holds no wallet keys: it asks the signer for the wallets' addresses once at start, and for a
// signature per payout or burn. Elsewhere (dev, staging, the tests) the keys are files as before.
import net from "node:net";
import type { KeyName } from "./signer.js";

export const signerOn = (): boolean => !!process.env.PP_SIGNER_SOCKET;

function ask(req: Record<string, unknown>): Promise<any> {
  return new Promise((res, rej) => {
    const c = net.createConnection(process.env.PP_SIGNER_SOCKET!);
    let buf = "";
    const t = setTimeout(() => { c.destroy(); rej(new Error("the signer did not answer")); }, 5_000);
    c.on("connect", () => c.write(JSON.stringify(req) + "\n"));
    c.on("data", (d) => { buf += d.toString("utf8"); });
    c.on("error", (e) => { clearTimeout(t); rej(new Error(`the signer can't be reached (${e.message})`)); });
    c.on("end", () => { clearTimeout(t); try { res(JSON.parse(buf)); } catch { rej(new Error("the signer's answer couldn't be read")); } });
  });
}
const addresses: Partial<Record<KeyName, string>> = {};
/** The wallet's address, as learned at start (signerReady). "" while unknown. */
export const signerAddress = (key: KeyName): string => addresses[key] ?? "";
/** Learn both wallets' addresses. Called at start, and again whenever one is still unknown. */
export async function signerReady(): Promise<void> {
  if (!signerOn()) return;
  for (const key of ["referee", "burn", "play"] as KeyName[]) {
    if (addresses[key]) continue;
    try { const r = await ask({ op: "address", key }); if (typeof r?.address === "string") addresses[key] = r.address; else if (key !== "play") console.error(`[signer] ${key}: ${r?.error}`); } // (the PLAY wallet's key is optional)
    catch (e) { console.error(`[signer] ${key}: ${(e as Error).message}`); }
  }
}
/** The signature of a whole transaction (its signature slot still empty) by that wallet. Throws if refused. */
export async function signerSign(key: KeyName, tx: Uint8Array): Promise<Uint8Array> {
  const r = await ask({ op: "sign", key, tx: Buffer.from(tx).toString("base64") });
  const sig = typeof r?.sig === "string" ? new Uint8Array(Buffer.from(r.sig, "base64")) : null;
  if (!sig || sig.length !== 64) throw new Error(`the signer would not sign: ${r?.error ?? "no answer"}`);
  return sig;
}
/** The PLAY wallet's signature of a Collector Crypt gift payment (signer.ts giftRefusal says what it may be). Throws if refused. */
export async function signerSignGift(tx: Uint8Array, total: number, memo: string): Promise<Uint8Array> {
  const r = await ask({ op: "signgift", key: "play", tx: Buffer.from(tx).toString("base64"), total, memo });
  const sig = typeof r?.sig === "string" ? new Uint8Array(Buffer.from(r.sig, "base64")) : null;
  if (!sig || sig.length !== 64) throw new Error(`the signer would not sign: ${r?.error ?? "no answer"}`);
  return sig;
}
/** The PLAY wallet's signature of an exchange of SOL for `usdc` millionths (solswapcheck.ts says what it may be). Throws if refused. */
export async function signerSignSwap(tx: Uint8Array, usdc: number): Promise<Uint8Array> {
  const r = await ask({ op: "signswap", key: "play", tx: Buffer.from(tx).toString("base64"), usdc });
  const sig = typeof r?.sig === "string" ? new Uint8Array(Buffer.from(r.sig, "base64")) : null;
  if (!sig || sig.length !== 64) throw new Error(`the signer would not sign: ${r?.error ?? "no answer"}`);
  return sig;
}
/** The PLAY wallet's signature of a claim of its creator rewards (pumpclaimcheck.ts says what it may be). Throws if refused. */
export async function signerSignClaim(tx: Uint8Array): Promise<Uint8Array> {
  const r = await ask({ op: "signclaim", key: "play", tx: Buffer.from(tx).toString("base64") });
  const sig = typeof r?.sig === "string" ? new Uint8Array(Buffer.from(r.sig, "base64")) : null;
  if (!sig || sig.length !== 64) throw new Error(`the signer would not sign: ${r?.error ?? "no answer"}`);
  return sig;
}
export function _forgetSigner() { delete addresses.referee; delete addresses.burn; delete addresses.play; }
