// Sign-in + session tokens — run with: npx tsx src/wallet-auth.test.ts
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loginMessage } from "@pn/shared";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-auth-"));
process.env.PP_DATA_DIR = dir;
const { issueSession, verifyLogin, verifySession, verifyClaim, claimMessage, SESSION_MS } = await import("./wallet-auth.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
function newWallet() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return { address: base58(raw), sign: (text: string) => crypto.sign(null, Buffer.from(text), privateKey).toString("base64") };
}
const a = newWallet(), b = newWallet();

// Signing in
{
  const ts = Date.now();
  ok(verifyLogin(a.address, ts, a.sign(loginMessage(a.address, ts))), "a wallet's own signature signs it in");
  const once = a.sign(loginMessage(a.address, ts - 1));
  ok(verifyLogin(a.address, ts - 1, once) && !verifyLogin(a.address, ts - 1, once), "but each signature only once: sent again, it's refused");
  ok(!verifyLogin(a.address, ts, b.sign(loginMessage(a.address, ts))), "another wallet's signature doesn't");
  ok(!verifyLogin(a.address, ts, ""), "no signature doesn't");
  ok(!verifyLogin(a.address, ts, "not base64 at all !!"), "garbage doesn't");
  ok(!verifyLogin("notbase58!", ts, a.sign(loginMessage(a.address, ts))), "a malformed address doesn't");
  const old = ts - 6 * 60 * 1000;
  ok(!verifyLogin(a.address, old, a.sign(loginMessage(a.address, old))), "a stale signature doesn't");
  ok(!verifyLogin(a.address, ts + 1, a.sign(loginMessage(a.address, ts))), "a signature for another time doesn't");
  ok(!verifyLogin(a.address, ts, a.sign(claimMessage(a.address, "Red", ts))), "a name claim isn't a sign-in");
  ok(!verifyClaim(a.address, "Red", ts, a.sign(loginMessage(a.address, ts))), "and a sign-in isn't a name claim");
  ok(verifyClaim(a.address, "Red", ts, a.sign(claimMessage(a.address, "Red", ts))), "a real name claim still works");
  ok(!verifyClaim(a.address, "", ts, a.sign(claimMessage(a.address, "", ts))), "an empty name is still refused");
}

// Session tokens
{
  const t = issueSession(a.address);
  ok(verifySession(t) === a.address, "a token names its wallet");
  const [w, exp, mac] = t.split(".");
  ok(verifySession(`${b.address}.${exp}.${mac}`) === null, "swapping the wallet breaks it");
  ok(verifySession(`${w}.${Number(exp) + 1000}.${mac}`) === null, "extending the expiry breaks it");
  ok(verifySession(`${w}.${exp}.${"0".repeat(64)}`) === null, "a made-up signature breaks it");
  ok(verifySession(`${w}.${exp}.`) === null && verifySession(`${t}.extra`) === null, "a malformed token is refused");
  ok(verifySession(a.address) === null, "a bare wallet address isn't a token");
  for (const bad of [undefined, null, 42, {}, ""]) ok(verifySession(bad) === null, `${JSON.stringify(bad)} isn't a token`);
  ok(verifySession(t, Date.now() + SESSION_MS + 1000) === null, "a token expires");
  ok(verifySession(t, Date.now() + SESSION_MS - 60_000) === a.address, "and lasts until then");
}

// The key
{
  const file = path.join(dir, "session-secret");
  ok(fs.statSync(file).size === 64, "the key is stored with the player data");
  ok((fs.statSync(file).mode & 0o077) === 0, "only its owner can read it");
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
