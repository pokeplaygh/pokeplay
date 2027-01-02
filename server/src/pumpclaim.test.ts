// The creator rewards: what is waiting, the claim, and the signer's rule for it. Solana is a stand-in
// here. Run with: npx tsx src/pumpclaim.test.ts
import crypto from "node:crypto"; import fs from "node:fs"; import http from "node:http"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
const fx = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "ccgift.fixture.json"), "utf8"));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pumpclaim-")); process.env.PP_DATA_DIR = dir; delete process.env.PP_SIGNER_SOCKET; delete process.env.PP_PAYMENTS_OFF; delete process.env.PP_PLAY_TEST_DEST;
const { addressBytes, base58: b58, buildRawTx, parseTx, transferChecked } = await import("@pn/shared");
const ck = await import("./pumpclaimcheck.js"), { WSOL, TOKEN, swapRefusal } = await import("./solswapcheck.js");
const ME: string = fx.sender, OTHER: string = fx.receiver, MINT = b58(new Uint8Array(crypto.createHash("sha256").update("mint").digest())), VAULT = b58(new Uint8Array(crypto.createHash("sha256").update("pool sol").digest())), RENT = 329_600;
// the coin's account and its pool, as they are laid out on Solana
const curveOf = (creator: string, fee: bigint, quote?: string, len = 206) => { const d = Buffer.alloc(206); Buffer.from("17b7f83760d8ac60", "hex").copy(d); d.set(addressBytes(creator)!, 49); if (quote) d.set(addressBytes(quote)!, 83); d.writeBigUInt64LE(fee, 125); return d.subarray(0, len); };
const poolOf = (creator: string, fee: bigint, len = 301) => { const d = Buffer.alloc(301); Buffer.from("f19a6d0411b16dbc", "hex").copy(d); d.set(addressBytes(VAULT)!, 171); d.set(addressBytes(creator)!, 211); d.writeBigUInt64LE(fee, 279); return d.subarray(0, len); };
const acc = (owner: string, d: Buffer, lamports = 1) => ({ owner, lamports, data: [d.toString("base64"), "base64"] as [string, string] }), token = (n: bigint) => { const d = Buffer.alloc(165); d.writeBigUInt64LE(n, 64); return acc(TOKEN, d); };
const sys = (l: number) => acc("11111111111111111111111111111111", Buffer.alloc(0), l);
const chain = { accs: [null, null, null, null] as any[], mode: "land" as "land" | "lost" | "refuse" | "fail", sent: [] as string[], status: new Map<string, any>() };
const srv = http.createServer((req, res) => { let raw = ""; req.on("data", (d) => (raw += d)); req.on("end", () => {
  const { method: m, params: p } = JSON.parse(raw), say = (o: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); }, r = (result: unknown) => say({ jsonrpc: "2.0", id: 1, result });
  if (m === "getMultipleAccounts") return r({ value: chain.accs });
  if (m === "getMinimumBalanceForRentExemption") return r(RENT);
  if (m === "getBlockHeight") return r(100);
  if (m === "getLatestBlockhash") return r({ value: { blockhash: b58(new Uint8Array(crypto.randomBytes(32))), lastValidBlockHeight: 250 } });
  if (m === "getSignatureStatuses") return r({ value: [chain.status.get(p[0][0]) ?? null] });
  if (m === "sendTransaction") {
    if (chain.mode === "refuse") return say({ jsonrpc: "2.0", id: 1, error: { code: -32002, message: "Transaction simulation failed: custom program error" } });
    const sig = b58(parseTx(new Uint8Array(Buffer.from(p[0], "base64"))).signatures[0]);
    if (!chain.sent.includes(sig)) { chain.sent.push(sig); if (chain.mode !== "lost") chain.status.set(sig, { confirmationStatus: "confirmed", err: chain.mode === "fail" ? { InstructionError: [2, "x"] } : null }); }
    return r(sig);
  }
  say({ jsonrpc: "2.0", id: 1, error: { code: -1, message: "no " + m } });
}); });
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
process.env.HELIUS_RPC_URL = `http://127.0.0.1:${(srv.address() as any).port}/rpc`;
const s = await import("./pumpclaim.js"), signer = await import("./signer.js"), play = await import("./playtoken.js"), ps = await import("./packsend.js"), { verifyBytes } = await import("./wallet-auth.js");
let pass = 0, fail = 0; const ok = (x: boolean, m: string) => { if (x) pass++; else { fail++; console.error("  ✗ " + m); } };
const why = (f: () => unknown) => { try { f(); return ""; } catch (e) { return (e as Error).message; } };

// ---- what is waiting
const P = ck.PUMP, A = ck.PUMP_AMM;
{ const w = s.readWaiting(ME, [acc(P, curveOf(ME, 700n)), sys(RENT + 50), null, null], RENT); ok(w.lamports === 750n && w.poolSol === null, "before PumpSwap: on the coin and in the vault, without what must stay in the vault"); }
{ const w = s.readWaiting(ME, [acc(P, curveOf(ME, 700n, WSOL)), null, acc(A, poolOf(ME, 9_000n)), token(20n)], RENT); ok(w.lamports === 9_720n && w.poolSol === VAULT, "on PumpSwap: the pool and its vault too"); }
ok(s.readWaiting(ME, [acc(P, curveOf(ME, 5n, undefined, 120)), sys(10), acc(A, poolOf(ME, 5n, 245)), null], RENT).lamports === 0n, "older, shorter accounts: the missing fields are 0");
ok(/another address/.test(why(() => s.readWaiting(ME, [acc(P, curveOf(OTHER, 7n)), null, null, null], RENT))), "someone else's coin: no");
ok(/another address/.test(why(() => s.readWaiting(ME, [acc(P, curveOf(ME, 7n)), null, acc(A, poolOf(OTHER, 7n)), null], RENT))), "someone else's pool: no");
ok(/isn't traded in SOL/.test(why(() => s.readWaiting(ME, [acc(P, curveOf(ME, 7n, OTHER)), null, null, null], RENT))), "a coin not traded in SOL: no");
ok(/isn't a Pump.fun coin/.test(why(() => s.readWaiting(ME, [null, null, null, null], RENT))) && /isn't a Pump.fun coin/.test(why(() => s.readWaiting(ME, [acc(OTHER, curveOf(ME, 7n)), null, null, null], RENT))), "not a Pump.fun coin: no");

// ---- the signer's rule
const T = (b: Uint8Array) => parseTx(b), short = s.buildClaim(ME, WSOL, MINT, null), long = s.buildClaim(ME, WSOL, MINT, VAULT);
ok(ck.claimRefusal(T(short), ME) === null && ck.claimRefusal(T(long), ME) === null, `the game's own claims: signed (${ck.claimRefusal(T(short), ME)}, ${ck.claimRefusal(T(long), ME)})`);
ok(short.length <= 1232 && long.length <= 1232, `they fit in one transaction (${short.length}, ${long.length})`);
ok(ck.claimRefusal(T(s.buildClaim(OTHER, WSOL, MINT, VAULT)), ME) !== null, "another wallet's claim: refused");
ok(ck.claimRefusal(T(buildRawTx(ME, WSOL, [transferChecked(TOKEN, OTHER, WSOL, OTHER, ME, 5n, 6)])), ME) !== null, "a token transfer: refused"); ok(swapRefusal(T(long), ME, 5n) !== null, "a claim is not an exchange");
{ // Anything changed: refused. What may differ: the coin and the accounts that only say WHERE the program looks (Pump.fun checks those itself; none of them receives anything).
  const free = new Set(["2.1", "2.2", "2.7", "2.8", "2.10", "2.11", "3.1", "3.3", "3.8", "5.1", "5.2", "5.5", "5.10", "6.6"]), slipped: string[] = [], held: string[] = [];
  for (const good of [short, long]) { const n = T(good).instructions.length;
    T(good).instructions.forEach((ix, i) => {
      ix.data.forEach((_, j) => { const t = T(good); t.instructions[i].data = new Uint8Array(t.instructions[i].data); t.instructions[i].data[j] ^= 0x40; if (i > 1 && ck.claimRefusal(t, ME) === null) slipped.push(`data ${i}.${j}`); });
      ix.accounts.forEach((_, j) => { const t = T(good); t.keys = [...t.keys, OTHER]; t.instructions[i].accounts = [...t.instructions[i].accounts]; t.instructions[i].accounts[j] = t.keys.length - 1; const no = ck.claimRefusal(t, ME); if (no === null && !free.has(`${i}.${j}`)) slipped.push(`account ${i}.${j}`); if (no !== null && free.has(`${i}.${j}`)) held.push(`${i}.${j}`); });
      const p = T(good); p.keys = [...p.keys, OTHER]; p.instructions[i].program = p.keys.length - 1; if (ck.claimRefusal(p, ME) === null) slipped.push(`program ${i}`);
      const gone = T(good); gone.instructions = gone.instructions.filter((_, k) => k !== i); if (ck.claimRefusal(gone, ME) === null) slipped.push(`without ${i}`);
      const twice = T(good); twice.instructions = [...twice.instructions, twice.instructions[i]]; if (ck.claimRefusal(twice, ME) === null) slipped.push(`twice ${i} of ${n}`);
    }); }
  ok(slipped.length === 0 && held.length === 0, `anything that matters changed in it: refused ${slipped.join()} ${held.join()}`);
  const dear = T(short); dear.instructions[1].data = new Uint8Array([3, 0, 0, 0, 0, 1, 0, 0, 0]); ok(ck.claimRefusal(dear, ME) !== null, "a huge fee: refused");
}
fs.writeFileSync(path.join(dir, "play-wallet.key"), fx.testSeed);
const ask = (key: string, tx = long) => signer.answer(dir, { op: "signclaim", key, tx: Buffer.from(tx).toString("base64") });
{ const a = ask("play"); ok(typeof a.sig === "string" && verifyBytes(ME, T(long).message, new Uint8Array(Buffer.from(a.sig as string, "base64"))), "the signer signs it with the PLAY wallet"); }
ok(!!ask("burn").error && !!ask("referee").error && !!signer.answer(dir, { op: "sign", key: "play", tx: Buffer.from(long).toString("base64") }).error && !!signer.answer(dir, { op: "signclaim", key: "play", tx: "AAAA" }).error, "no other key, no other door, no junk");

// ---- the button
s._claimTiming(5, 120);
ok(/before \$PLAY is live/.test((await s.claimRewards()).error ?? "") && /before \$PLAY is live/.test((await s.claimStatus()).note), "before the launch: nothing to claim, and it says so");
play._setPlayCfg({ mint: MINT, program: TOKEN, decimals: 6 }); const full = () => { chain.accs = [acc(P, curveOf(ME, 1_500_000_000n)), sys(RENT + 500_000_000), null, null]; }; full();
{ const st = await s.claimStatus(); ok(st.waiting === 2 && st.note === "" && !st.busy && chain.sent.length === 0, "the card shows 2 SOL waiting, and looking claims nothing"); }
{ const [a, b] = await Promise.all([s.claimRewards(), s.claimRewards()]); ok(a.sol === 2 && !!a.sig && /already on its way/.test(b.error ?? "") && chain.sent.length === 1, "pressed twice: one claim of 2 SOL"); ok((await s.claimStatus()).last?.sig === a.sig, "the card remembers the last claim"); }
chain.accs = [acc(P, curveOf(ME, 500n)), null, null, null]; { const n = chain.sent.length; ok(/not worth/.test((await s.claimRewards()).error ?? "") && chain.sent.length === n, "next to nothing waiting: no claim"); }
chain.accs = [acc(P, curveOf(OTHER, 1_500_000_000n)), null, null, null]; { const n = chain.sent.length; ok(/claim on Pump.fun/.test((await s.claimRewards()).error ?? "") && /claim on Pump.fun/.test((await s.claimStatus()).note) && chain.sent.length === n, "rewards that go to another address: says to use Pump.fun"); } full();
chain.mode = "refuse"; ok(/refused the claim, nothing was moved/.test((await s.claimRewards()).error ?? ""), "Solana refuses it: says so"); chain.mode = "fail"; ok(/nothing was moved/.test((await s.claimRewards()).error ?? ""), "it fails on Solana: says so");
chain.mode = "lost"; { const r = await s.claimRewards(); ok(/hasn't confirmed/.test(r.error ?? "") && !(await s.claimStatus()).busy, "no answer: says so, and can be pressed again"); } chain.mode = "land"; ok((await s.claimRewards()).sol === 2, "and then it works");
process.env.PP_PAYMENTS_OFF = "1"; { const n = chain.sent.length; ok(/Payments are off/.test((await s.claimRewards()).error ?? "") && chain.sent.length === n, "a test server never claims"); } delete process.env.PP_PAYMENTS_OFF;
fs.rmSync(path.join(dir, "play-wallet.key")); ps._resetPackSend(); ok(/key is not installed/.test((await s.claimRewards()).error ?? "") && /key is not installed/.test((await s.claimStatus()).note), "without the key: says so");
srv.close(); fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
