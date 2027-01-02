// Wallet-signature verification: the username claim, signing in, and the session token.
//
// Claiming a username or playing as a wallet acts on that player's identity, so the caller has to
// prove they hold the wallet's private key. Phantom/Solflare sign the message
// with ed25519; a Solana address IS the raw ed25519 public key (base58-encoded),
// so we can verify with node:crypto alone — no @solana/web3.js, no tweetnacl.
// (The server's dependency list installs on the VPS at deploy; keep it lean.)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loginMessage, packGiftMessage } from "@pn/shared";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Decode a base58 string (Solana address) to bytes. Null if it isn't valid base58. */
function base58Decode(s: string): Uint8Array | null {
  if (!s) return null;
  const bytes: number[] = [0];
  for (const ch of s) {
    const val = B58.indexOf(ch);
    if (val < 0) return null; // not base58
    let carry = val;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  // Each leading '1' in base58 is a leading zero byte.
  for (let i = 0; i < s.length && s[i] === "1"; i++) bytes.push(0);
  return new Uint8Array(bytes.reverse());
}

// node:crypto can't import a bare 32-byte ed25519 key, only SPKI DER. That DER
// is a fixed 12-byte header followed by the raw key, so we can wrap it ourselves.
const SPKI_ED25519_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** The exact message a wallet must sign to claim `name`. Built server-side from
 *  the request fields, so a caller can never sign one thing and submit another. */
export function claimMessage(wallet: string, name: string, ts: number): string {
  return `PokePlay username claim\n\nwallet: ${wallet}\nname: ${name}\nissued: ${ts}`;
}

/** Signatures older than this are refused, so a leaked one can't be replayed later. */
const MAX_AGE_MS = 5 * 60 * 1000;

/**
 * Does `sigB64` prove that the holder of `wallet` signed the claim for `name`?
 * Returns false on any malformed input rather than throwing.
 */
export function verifyClaim(wallet: string, name: string, ts: number, sigB64: string): boolean {
  if (!name) return false;
  return verifySigned(wallet, claimMessage(wallet, name, ts), ts, sigB64);
}

/** Does `sigB64` prove that the holder of `wallet` signed in? */
export function verifyLogin(wallet: string, ts: number, sigB64: string): boolean {
  return verifySigned(wallet, loginMessage(wallet, ts), ts, sigB64);
}

/** Does `sigB64` prove that the holder of `wallet` approved THIS pack gift (to, pack, count), just now?
 *  One signature approves one gift. */
export function verifyPackGift(wallet: string, to: string, packId: string, count: number, shown: string, ts: number, sigB64: string): boolean {
  if (!to || !packId) return false;
  return verifySigned(wallet, packGiftMessage(wallet, to, packId, count, shown, ts), ts, sigB64);
}

/** Signatures already accepted, until they would be too old anyway (security follow-up 2026-12-08):
 *  each one buys ONE session or ONE claim. Before, a signature seen in transit or in a log could be
 *  sent again for a second token at any time in its five minutes. */
const usedSigs = new Map<string, number>();
function spend(sigB64: string, ts: number): boolean {
  const now = Date.now();
  if (usedSigs.size > 10_000) for (const [k, until] of usedSigs) if (until < now) usedSigs.delete(k);
  // (the decoded bytes: base64 is read leniently, so the same signature spelled another way passed as new)
  const key = crypto.createHash("sha256").update(Buffer.from(sigB64, "base64")).digest("hex");
  if (usedSigs.has(key)) return false;
  usedSigs.set(key, ts + MAX_AGE_MS + 60_000);
  return true;
}

/** Did `wallet` sign exactly these bytes? (A Solana transaction signature: ed25519 over the message.) */
export function verifyBytes(wallet: string, message: Uint8Array, sig: Uint8Array): boolean {
  const pub = base58Decode(wallet);
  if (!pub || pub.length !== 32 || sig.length !== 64) return false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(pub)]), format: "der", type: "spki" });
    return crypto.verify(null, Buffer.from(message), key, Buffer.from(sig));
  } catch { return false; }
}

function verifySigned(wallet: string, message: string, ts: number, sigB64: string): boolean {
  return checkSigned(wallet, message, ts, sigB64) && spend(sigB64, ts);
}

function checkSigned(wallet: string, message: string, ts: number, sigB64: string): boolean {
  if (!wallet || !sigB64) return false;
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_AGE_MS) return false;

  const pub = base58Decode(wallet);
  if (!pub || pub.length !== 32) return false; // not a Solana address

  let sig: Buffer;
  try {
    sig = Buffer.from(sigB64, "base64");
  } catch {
    return false;
  }
  if (sig.length !== 64) return false; // not an ed25519 signature

  try {
    const key = crypto.createPublicKey({
      key: Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(pub)]),
      format: "der",
      type: "spki",
    });
    // ed25519 takes no separate digest — algorithm must be null.
    return crypto.verify(null, Buffer.from(message, "utf8"), key, sig);
  } catch {
    return false;
  }
}

// --- session tokens ----------------------------------------------------------------------
// Signing in once buys a token, so a player isn't asked to sign on every visit. The room trusts the
// wallet inside a token and nothing else: a wallet address alone proves nothing, since it's public.
export const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

let secret: Buffer | null = null;
/** The key tokens are signed with. Generated once and kept with the player data, outside the deploy
 *  tree, so a deploy doesn't sign everybody out. Deleting the file signs everyone out. */
function sessionSecret(): Buffer {
  if (secret) return secret;
  const file = path.join(process.env.PP_DATA_DIR || process.cwd(), "session-secret");
  try {
    secret = Buffer.from(fs.readFileSync(file, "utf8").trim(), "hex");
    if (secret.length === 32) return secret;
  } catch { /* first run */ }
  secret = crypto.randomBytes(32);
  fs.writeFileSync(file, secret.toString("hex"), { mode: 0o600 });
  return secret;
}
const tokenMac = (wallet: string, expires: number) => crypto.createHmac("sha256", sessionSecret()).update(`${wallet}.${expires}`).digest("hex");

export function issueSession(wallet: string, now = Date.now()): string {
  const expires = now + SESSION_MS;
  return `${wallet}.${expires}.${tokenMac(wallet, expires)}`;
}

/** The wallet a token was issued to, or null if it's forged, altered or expired. */
export function verifySession(token: unknown, now = Date.now()): string | null {
  if (typeof token !== "string") return null;
  const [wallet, exp, mac, extra] = token.split(".");
  const expires = Number(exp);
  if (!wallet || !mac || extra !== undefined || !Number.isFinite(expires) || expires <= now) return null;
  const want = Buffer.from(tokenMac(wallet, expires), "hex");
  const got = Buffer.from(mac, "hex");
  return got.length === want.length && crypto.timingSafeEqual(got, want) ? wallet : null;
}
