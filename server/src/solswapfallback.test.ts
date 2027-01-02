// The SOL exchange when the MAIN Solana connection goes silent and the backup says no (audit 2027-01-01,
// reproduced the same day): an exchange the silent one passed on must never be forgotten and bought again.
// Two stand-in connections. Run with: npx tsx src/solswapfallback.test.ts   (takes about 20 s: the game
// waits 6 s for a connection before it asks the next)
import crypto from "node:crypto"; import fs from "node:fs"; import http from "node:http"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
const fx = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "ccgift.fixture.json"), "utf8"));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swapfb-")); process.env.PP_DATA_DIR = dir; delete process.env.PP_SIGNER_SOCKET; delete process.env.PP_PACKS_PAY; delete process.env.PP_PAYMENTS_OFF;
const { addressBytes, parseTx, readU64, base58: b58 } = await import("@pn/shared"); const c = await import("./solswapcheck.js");
const pool = Buffer.alloc(653); pool.writeUInt16LE(4, 41); pool.writeUInt16LE(400, 45); pool.writeInt32LE(-28007, 81);
{ const sq = BigInt(Math.floor(Math.sqrt(0.06077708) * 2 ** 64)); pool.writeBigUInt64LE(sq & (2n ** 64n - 1n), 65); pool.writeBigUInt64LE(sq >> 64n, 73); }
for (const [at, k] of [[101, c.WSOL], [133, c.POOL_SOL], [181, c.USDC], [213, c.POOL_USDC]] as const) pool.set(addressBytes(k)!, at);
// main: "pass" = passes the exchange on (it lands `landMs` later) and never answers; "drop" = never answers and passes nothing on; "ok" = answers.
// backup: "no" = refuses in its try-out; "ok" = takes it (it lands at once).
const chain = { usdc: 0, height: 100, main: "pass" as "pass" | "drop" | "ok", backup: "no" as "no" | "ok", landMs: 9_000, land: new Map<string, { at: number; usdc: number; done: boolean }>(), hung: [] as http.ServerResponse[] };
const tick = () => { for (const x of chain.land.values()) if (!x.done && Date.now() >= x.at) { x.done = true; chain.usdc += x.usdc; } };
const landed = () => { tick(); return [...chain.land.values()].filter((x) => x.done).length; };
const serve = (who: "main" | "backup") => http.createServer((req, res) => { let raw = ""; req.on("data", (d) => (raw += d)); req.on("end", () => {
  tick(); const { method: m, params: p } = JSON.parse(raw), say = (o: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); }, r = (result: unknown) => say({ jsonrpc: "2.0", id: 1, result });
  if (m === "sendTransaction") {
    const tx = parseTx(new Uint8Array(Buffer.from(p[0], "base64"))), sig = b58(tx.signatures[0]), put = (ms: number) => { if (!chain.land.has(sig)) chain.land.set(sig, { at: Date.now() + ms, usdc: Number(readU64(tx.instructions[6].data, 8)), done: false }); };
    const mode = who === "main" ? chain.main : chain.backup;
    if (mode === "pass") { put(chain.landMs); chain.hung.push(res); return; }
    if (mode === "drop") { chain.hung.push(res); return; }
    if (mode === "no") return say({ jsonrpc: "2.0", id: 1, error: { code: -32002, message: "Transaction simulation failed: Blockhash not found" } });
    put(0); tick(); return r(sig);
  }
  if (m === "getAccountInfo") return r({ value: { owner: c.ORCA, data: [pool.toString("base64"), "base64"] } });
  if (m === "getBalance") return r({ value: 3e9 }); if (m === "getBlockHeight") return r(chain.height);
  if (m === "getLatestBlockhash") return r({ value: { blockhash: b58(new Uint8Array(crypto.randomBytes(32))), lastValidBlockHeight: chain.height + 150 } });
  if (m === "getTokenAccountsByOwner") return r({ value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: String(chain.usdc) } } } } } }] });
  if (m === "getSignatureStatuses") return r({ value: [chain.land.get(p[0][0])?.done ? { confirmationStatus: "confirmed", err: null } : null] });
  say({ jsonrpc: "2.0", id: 1, error: { code: -1, message: "no " + m } });
}); });
const A = serve("main"), B = serve("backup"); await new Promise<void>((r) => A.listen(0, "127.0.0.1", r)); await new Promise<void>((r) => B.listen(0, "127.0.0.1", r));
process.env.HELIUS_RPC_URL = `http://127.0.0.1:${(A.address() as any).port}/rpc`; process.env.HELIUS_RPC_URL_BACKUP = `http://127.0.0.1:${(B.address() as any).port}/rpc`;
const s = await import("./solswap.js"), signer = await import("./signer.js"), { SOLANA_RPCS } = await import("./vault.js");
let pass = 0, fail = 0; const ok = (x: boolean, m: string) => { if (x) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m); } };
fs.writeFileSync(path.join(dir, "play-wallet.key"), fx.testSeed);
const sign = async (tx: Uint8Array, usdc: bigint) => new Uint8Array(Buffer.from(signer.answer(dir, { op: "signswap", key: "play", tx: Buffer.from(tx).toString("base64"), usdc: Number(usdc) }).sig as string, "base64"));
const fails = async (usd = 50) => { try { await s.readyUsdc(fx.sender, usd, sign); return ""; } catch (e) { return (e as Error).message; } };
const awake = () => { for (const e of SOLANA_RPCS) e.restUntil = 0; }; // (a connection that failed is left alone for a minute: not in a test)
ok(SOLANA_RPCS.length === 2, "two connections, and no real network");

// 1. passed on by the silent main, refused by the backup, lands 9 s later: the very case that was forgotten
s._swapTiming(200, 20_000);
ok((await fails()) === "" && landed() === 1 && chain.usdc === 50e6 && s._swapBook().ready === 50e6 && !s._swapBook().pending, `it is followed until it lands, and counted: ready ${s._swapBook().ready / 1e6} of ${chain.usdc / 1e6} bought`);
ok((await fails()) === "" && chain.land.size === 1, "asked again for the same pack: nothing more is bought");
s.usedUsdc(50);

// 2. the silent main passed NOTHING on, and the backup refuses: nobody can know that yet, so it waits
awake(); chain.main = "drop"; s._swapTiming(200, 1_500); { const n = chain.land.size;
  ok(/not confirmed/.test(await fails()) && !!s._swapBook().pending && chain.land.size === n, "no proof either way: it stays written down, nothing new is bought");
  chain.backup = "ok"; ok(/not confirmed/.test(await fails()) && chain.land.size === n, "asked again while it still could land: still nothing new");
  chain.height += 1000; ok((await fails()) === "" && chain.land.size === n + 1 && landed() === 2 && s._swapBook().ready === 50e6, "once it provably never can: a new one is made, and only then"); }
s.usedUsdc(50);

// 3. a plain "no" from the first connection asked is still final at once (no waiting)
awake(); chain.main = "ok"; chain.backup = "ok"; A.closeAllConnections();
{ const real = chain.main; (chain as any).main = "no"; const t = Date.now(), n = chain.land.size; ok(/did not go through/.test(await fails()) && Date.now() - t < 3_000 && !s._swapBook().pending && chain.land.size === n, "refused by the first connection asked: known at once, nothing pending"); chain.main = real; }
ok((await fails()) === "" && s._swapBook().ready === 50e6 && chain.usdc === 150e6 && landed() === 3, "and the next try simply buys: three packs, three exchanges, $150");
for (const r of chain.hung) r.destroy(); A.closeAllConnections(); A.close(); B.close(); fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
