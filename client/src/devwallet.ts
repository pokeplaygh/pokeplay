// DEV ONLY — a throwaway wallet that lives in the page, for playing a local build without a wallet
// extension (and for automated browser tests). Open the dev server with `?testwallet` (or
// `?testwallet=<any name>` for a second, separate account).
//
// It is a real ed25519 keypair and really signs the sign-in message, so the server treats it like
// any other wallet: nothing about sign-in is bypassed. The key is kept in this browser's
// localStorage so a reload is the same account. It never holds funds and exists only in a test
// build (the dev server, or staging's build): boot.ts loads this file only when TEST_BUILD is true
// (testbuild.ts), so live's build does not contain it.

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = BigInt("0x" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
const toB64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Put a test wallet on `window.__ppTestWallet`, shaped like the bit of Phantom that boot.ts uses. */
export async function installTestWallet(slot: string): Promise<void> {
  const ED = { name: "Ed25519" } as const;
  const storeKey = `pp_testwallet:${slot || "default"}`;
  let priv: CryptoKey, pubRaw: Uint8Array;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(storeKey) ?? "null"); } catch { return null; } })();
  if (saved?.priv && saved?.pub) {
    priv = await crypto.subtle.importKey("pkcs8", fromB64(saved.priv), ED, false, ["sign"]);
    pubRaw = fromB64(saved.pub);
  } else {
    const kp = (await crypto.subtle.generateKey(ED, true, ["sign", "verify"])) as CryptoKeyPair;
    priv = kp.privateKey;
    pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    try {
      localStorage.setItem(storeKey, JSON.stringify({ priv: toB64(await crypto.subtle.exportKey("pkcs8", kp.privateKey)), pub: toB64(pubRaw.buffer as ArrayBuffer) }));
    } catch { /* a fresh wallet next reload, then */ }
  }
  const address = base58(pubRaw);
  const publicKey = { toString: () => address, toBase58: () => address, toBytes: () => pubRaw };
  (window as any).__ppTestWallet = {
    isTestWallet: true,
    publicKey,
    connect: async () => ({ publicKey }),
    signMessage: async (bytes: Uint8Array) => ({ signature: new Uint8Array(await crypto.subtle.sign(ED, priv, bytes as BufferSource)), publicKey }),
  };
  console.info(`[devwallet] test wallet ${address} (slot "${slot || "default"}")`);
}
