// Packs paid from the PLAY wallet's SOL: the exchange, the signer's rule for it, and that nothing is
// ever bought twice. Solana is a stand-in here. Run with: npx tsx src/solswap.test.ts
import crypto from "node:crypto"; import fs from "node:fs"; import http from "node:http"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
const fx = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "ccgift.fixture.json"), "utf8"));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "solswap-")); process.env.PP_DATA_DIR = dir; delete process.env.PP_SIGNER_SOCKET; delete process.env.PP_PACKS_PAY; delete process.env.PP_PAYMENTS_OFF;
const { addressBytes, buildRawTx, parseTx, readU64, transferChecked } = await import("@pn/shared");
const c = await import("./solswapcheck.js");

// the pool as it was on 2027-01-01 (about $60.78 a SOL)
const pool = Buffer.alloc(653); pool.writeUInt16LE(4, 41); pool.writeUInt16LE(400, 45); pool.writeInt32LE(-28007, 81);
{ const sq = BigInt(Math.floor(Math.sqrt(0.06077708) * 2 ** 64)); pool.writeBigUInt64LE(sq & (2n ** 64n - 1n), 65); pool.writeBigUInt64LE(sq >> 64n, 73); }
for (const [at, k] of [[101, c.WSOL], [133, c.POOL_SOL], [181, c.USDC], [213, c.POOL_USDC]] as const) pool.set(addressBytes(k)!, at);
const chain = { sol: 3e9, usdc: 308e6, height: 100, hash: "", still: 0, mode: "land" as "land" | "lost" | "refuse" | "fail", sent: [] as string[], status: new Map<string, any>() };
const srv = http.createServer((req, res) => { let raw = ""; req.on("data", (d) => (raw += d)); req.on("end", () => {
  const say = (o: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (!req.url!.startsWith("/rpc")) return say(req.url!.includes("machines") ? { machines: [{ code: "pokemon_25", name: "Starter", public: true, price: 25, stock: { common: 50 }, lowThreshold: 5, odds: { common: 0.8, epic: 0.01 } }] } : {});
  const { method: m, params: p } = JSON.parse(raw), r = (result: unknown) => say({ jsonrpc: "2.0", id: 1, result });
  if (m === "getAccountInfo") return r({ value: { owner: c.ORCA, data: [pool.toString("base64"), "base64"] } });
  if (m === "getBalance") return r({ value: chain.sol });
  if (m === "getBlockHeight") return r(chain.height);
  if (m === "getLatestBlockhash") return r({ value: { blockhash: chain.still ? chain.hash : (chain.hash = b58(new Uint8Array(crypto.randomBytes(32)))), lastValidBlockHeight: chain.height + 150 } });
  if (m === "getTokenAccountsByOwner") return r({ value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: String(chain.usdc) } } } } } }] });
  if (m === "getSignatureStatuses") return r({ value: [chain.status.get(p[0][0]) ?? null] });
  if (m === "sendTransaction") {
    if (chain.mode === "refuse") return say({ jsonrpc: "2.0", id: 1, error: { code: -32002, message: "Transaction simulation failed: custom program error" } });
    const tx = parseTx(new Uint8Array(Buffer.from(p[0], "base64"))), sig = b58(tx.signatures[0]);
    if (!chain.sent.includes(sig)) { chain.sent.push(sig); if (chain.mode === "land") { chain.status.set(sig, { confirmationStatus: "confirmed", err: null }); chain.usdc += Number(readU64(tx.instructions[6].data, 8)); } if (chain.mode === "fail") chain.status.set(sig, { confirmationStatus: "confirmed", err: { x: 1 } }); }
    return r(sig);
  }
  say({ jsonrpc: "2.0", id: 1, error: { code: -1, message: "no " + m } });
}); });
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
process.env.HELIUS_RPC_URL = `http://127.0.0.1:${(srv.address() as any).port}/rpc`; process.env.PP_CC_API = `http://127.0.0.1:${(srv.address() as any).port}/api`;
const { base58: b58 } = await import("@pn/shared"); const s = await import("./solswap.js"), signer = await import("./signer.js"), ps = await import("./packsend.js"), { verifyBytes } = await import("./wallet-auth.js");
let pass = 0, fail = 0; const ok = (x: boolean, m: string) => { if (x) pass++; else { fail++; console.error("  ✗ " + m); } };
const ME: string = fx.sender, OTHER: string = fx.receiver, now = s.readPool(new Uint8Array(pool)), M = 50_000_000n, most = s.mostSol(now, M);

// ---- the price
ok(Math.abs(now.price - 60.777) < 0.01 && now.tick === -28007 && now.spacing === 4, `the pool's price is read (${now.price.toFixed(2)})`);
ok(Number(most) / 1e9 > 0.8227 && Number(most) / 1e9 < 0.8320, `$50 takes at most ${Number(most) / 1e9} SOL: the price and 1%`);
{ const odd = new Uint8Array(pool); odd[133] ^= 1; let threw = false; try { s.readPool(odd); } catch { threw = true; } ok(threw, "a pool with another vault is not read"); }

// ---- the signer's rule
const good = s.buildSwap(ME, c.POOL, now, M, most), T = (b: Uint8Array) => parseTx(b);
ok(c.swapRefusal(T(good), ME, M) === null, `the game's own exchange: signed (${c.swapRefusal(T(good), ME, M)})`); ok(good.length <= 1232, "it fits in one transaction");
ok(c.swapRefusal(T(good), OTHER, M) !== null, "for another wallet: refused"); ok(c.swapRefusal(T(good), ME, M - 1n) !== null, "for another amount: refused");
ok(/far too much/.test(c.swapRefusal(T(s.buildSwap(ME, c.POOL, now, M, 20_000_000_000n)), ME, M) ?? ""), "20 SOL for $50: refused");
ok(c.swapRefusal(T(buildRawTx(ME, c.POOL, [transferChecked(c.TOKEN, OTHER, c.USDC, OTHER, ME, 5n, 6)])), ME, M) !== null, "a token transfer: refused");
{ // every single byte of every step, and every account of every step, changed: nothing that differs is signed (but a lower fee, or a smaller stretch of the price list, is no danger)
  let slipped: string[] = []; const base = T(good);
  base.instructions.forEach((ix, i) => {
    ix.data.forEach((_, j) => { const t = T(good); t.instructions[i].data = new Uint8Array(t.instructions[i].data); t.instructions[i].data[j] ^= 0x40; if (c.swapRefusal(t, ME, M) === null && i > 1) slipped.push(`data ${i}.${j}`); });
    ix.accounts.forEach((a, j) => { const t = T(good); t.keys = [...t.keys, OTHER]; t.instructions[i].accounts = [...t.instructions[i].accounts]; t.instructions[i].accounts[j] = t.keys.length - 1; if (c.swapRefusal(t, ME, M) === null && !(i === 6 && j >= 7)) slipped.push(`account ${i}.${j}`); });
    const t = T(good); t.keys = [...t.keys, OTHER]; t.instructions[i].program = t.keys.length - 1; if (c.swapRefusal(t, ME, M) === null) slipped.push(`program ${i}`);
    const gone = T(good); gone.instructions = gone.instructions.filter((_, k) => k !== i); if (c.swapRefusal(gone, ME, M) === null) slipped.push(`without ${i}`);
    const twice = T(good); twice.instructions = [...twice.instructions, twice.instructions[i]]; if (c.swapRefusal(twice, ME, M) === null) slipped.push(`twice ${i}`);
  });
  ok(slipped.length === 0, "anything changed in it: refused " + slipped.join());
}
fs.writeFileSync(path.join(dir, "play-wallet.key"), fx.testSeed);
const ask = (key: string, tx = good, usdc: unknown = Number(M)) => signer.answer(dir, { op: "signswap", key, tx: Buffer.from(tx).toString("base64"), usdc });
{ const a = ask("play"); ok(typeof a.sig === "string" && verifyBytes(ME, T(good).message, new Uint8Array(Buffer.from(a.sig as string, "base64"))), "the signer signs it with the PLAY wallet"); }
ok(!!ask("burn").error && !!ask("referee").error, "no other key does"); ok(!!ask("play", good, 1.5).error && !!ask("play", good, "x").error && !!ask("play", good, -1).error, "no odd amounts");
ok(!!signer.answer(dir, { op: "sign", key: "play", tx: Buffer.from(good).toString("base64") }).error, "and not through the general door");

// ---- buying, and never twice
s._swapTiming(5, 300); const sign = async (tx: Uint8Array, usdc: bigint) => new Uint8Array(Buffer.from(ask("play", tx, Number(usdc)).sig as string, "base64"));
const fails = async (usd = 50) => { try { await s.readyUsdc(ME, usd, sign); return ""; } catch (e) { return (e as Error).message; } };
ok((await fails()) === "" && chain.sent.length === 1 && s._swapBook().ready === 50e6 && chain.usdc === 358e6, "SOL buys exactly $50");
ok((await fails()) === "" && chain.sent.length === 1, "the pack failed and is tried again: nothing more is bought");
s.usedUsdc(50); chain.still = 1; setTimeout(() => { chain.still = 0; }, 700); ok((await fails()) === "" && chain.sent.length === 2 && chain.usdc === 408e6, "the same block again: waits for a newer one, and really buys"); s.usedUsdc(50); ok(s._swapBook().ready === 0, "the pack was paid: that USDC is used");
await fails(25); ok((await fails(75)) === "" && s._swapBook().ready === 75e6 && chain.usdc === 483e6, "a dearer pack next: only the difference is bought"); s.usedUsdc(75);
chain.sol = 0.5e9; { const n = chain.sent.length, e = await fails(); ok(/needs about 0\.8\d SOL.*has 0\.50/.test(e) && chain.sent.length === n, "too little SOL: nothing is sent, and it says so: " + e); } chain.sol = 3e9;
chain.mode = "refuse"; ok(/did not go through/.test(await fails()) && s._swapBook().pending === null, "Solana refuses it: nothing is pending");
chain.mode = "fail"; ok(/did not go through/.test(await fails()) && s._swapBook().ready === 0 && s._swapBook().pending === null, "it fails on Solana: nothing was bought");
chain.mode = "lost"; { const n = chain.sent.length; ok(/not confirmed/.test(await fails()) && !!s._swapBook().pending, "no answer yet: it stays written down");
  ok(/not confirmed/.test(await fails()) && chain.sent.length === n + 1, "asked again meanwhile: no second exchange");
  chain.status.set(s._swapBook().pending!.sig, { confirmationStatus: "finalized", err: null }); ok((await fails()) === "" && chain.sent.length === n + 1 && s._swapBook().ready === 50e6, "it went through after all: used, not bought again"); s.usedUsdc(50); }
{ await fails(); chain.height += 1000; chain.mode = "land"; const n = chain.sent.length; ok((await fails()) === "" && chain.sent.length === n + 1, "it can't go through any more: a new one is made"); }
chain.usdc = 10e6; { const n = chain.sent.length; ok((await fails()) === "" && chain.sent.length === n + 1 && s._swapBook().ready === 50e6, "the owner moved the USDC away: what is missing is bought"); } s.usedUsdc(50);
fs.writeFileSync(path.join(dir, "pack-swap.json"), "{oops"); { const n = chain.sent.length; ok(/damaged/.test(await fails()) && chain.sent.length === n, "a damaged record: nothing is bought"); } fs.rmSync(path.join(dir, "pack-swap.json"));

// ---- from the pack's side
ps._resetPackSend(); chain.sol = 0.1e9; const poor = await ps.sendPack(OTHER, "Ann", "pokemon_25", 1);
ok(!poor.ok && poor.later === true && !poor.unsure && /SOL/.test(poor.error ?? ""), "a pack without enough SOL: later, nothing was asked of Collector Crypt");
chain.sol = 3e9; process.env.PP_PAYMENTS_OFF = "1"; { const n = chain.sent.length; const off = await ps.sendPack(OTHER, "Ann", "pokemon_25", 1); ok(!off.ok && chain.sent.length === n, "a server with payments off buys nothing"); } delete process.env.PP_PAYMENTS_OFF;
{ const n = chain.sent.length; await ps.sendPack(ME, "Me", "pokemon_25", 1); ok(chain.sent.length === n, "a pack for the PLAY wallet itself: nothing is bought"); }
{ const r = await ps.sendPack(OTHER, "Ann", "pokemon_25", 1); ok(!r.ok && s._swapBook().ready === 25e6, "Collector Crypt fails after the exchange: the USDC is kept for the next try"); }
srv.close(); fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
