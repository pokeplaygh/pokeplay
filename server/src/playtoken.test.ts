// $PLAY (shared + server playtoken.ts): the payment the server builds passes the browser's check,
// any tampering fails it, token accounts match @solana/web3.js, and the burn key is only ever the
// burn wallet's. No network: the parts that talk to Solana are tried live on launch day.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-play-"));
process.env.PP_DATA_DIR = dir;
const S = await import("@pn/shared");
const T = await import("./playtoken.js");
const { PLAY_BURN_WALLET, SPL_TOKEN, SPL_TOKEN_2022, ATA_PROGRAM, buildRawTx, parseTx, checkPlayBuy, createAtaIdempotent, transferChecked, memoIx, burnChecked, playMemo, readU64, computeLimitIx, computePriceIx, PLAY_CU_LIMIT, PLAY_CU_PRICE } = S;

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

// --- token accounts: the server's own derivation agrees with web3.js, for both token programs
for (let i = 0; i < 40; i++) {
  const owner = i === 0 ? PLAY_BURN_WALLET : Keypair.generate().publicKey.toBase58();
  const mint = Keypair.generate().publicKey.toBase58();
  for (const prog of [SPL_TOKEN, SPL_TOKEN_2022]) {
    const want = PublicKey.findProgramAddressSync([new PublicKey(owner).toBuffer(), new PublicKey(prog).toBuffer(), new PublicKey(mint).toBuffer()], new PublicKey(ATA_PROGRAM))[0].toBase58();
    if (T.ataOf(owner, mint, prog) !== want) { ok(false, `ATA differs for ${owner} ${prog}`); break; }
  }
}
ok(true, "token accounts match web3.js");
// The real USDC account of a known wallet (a well-known address pair).
ok(T.ataOf("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", SPL_TOKEN)
  === PublicKey.findProgramAddressSync([new PublicKey("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM").toBuffer(), new PublicKey(SPL_TOKEN).toBuffer(), new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").toBuffer()], new PublicKey(ATA_PROGRAM))[0].toBase58(), "a real USDC account");

// --- the payment, as startPlayBuy builds it, and the browser's check of it
const buyer = Keypair.generate().publicKey.toBase58();
const mint = Keypair.generate().publicKey.toBase58();
const from = Keypair.generate().publicKey.toBase58();
const blockhash = Keypair.generate().publicKey.toBase58();
for (const program of [SPL_TOKEN, SPL_TOKEN_2022]) {
  const dest = T.ataOf(PLAY_BURN_WALLET, mint, program);
  const amount = 123_456_789n, decimals = 6, memo = playMemo("abc123", 500);
  const q = { mint, program, decimals, dest, amount, memo };
  const build = (ixs: Parameters<typeof buildRawTx>[2], payer = buyer) => parseTx(buildRawTx(payer, blockhash, ixs));
  const fee = [computeLimitIx(PLAY_CU_LIMIT), computePriceIx(PLAY_CU_PRICE)];
  const good = [createAtaIdempotent(buyer, dest, PLAY_BURN_WALLET, mint, program), transferChecked(program, from, mint, dest, buyer, amount, decimals), memoIx(memo)];
  // As the server really builds it: with its own small, capped network fee.
  ok(checkPlayBuy(build([...fee, ...good]), buyer, q) === null, `${program === SPL_TOKEN ? "SPL" : "2022"}: the payment with its fee settings passes`);
  ok(checkPlayBuy(build([computePriceIx(PLAY_CU_PRICE * 100n), ...good]), buyer, q) !== null, "a server asking a big network fee is refused by the browser");
  ok(checkPlayBuy(build([computeLimitIx(1_400_000), ...good]), buyer, q) !== null, "a server asking a huge compute limit is refused by the browser");
  // What comes back from a wallet: it may add its own guard (Lighthouse) and change the fee.
  const lighthouse = { program: "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95", data: [9, 1, 2, 3], accounts: [{ key: from }] };
  const walletMade = build([computePriceIx(PLAY_CU_PRICE * 100n), computeLimitIx(300_000), ...good, lighthouse]);
  ok(checkPlayBuy(walletMade, buyer, q) !== null, "the browser's own check would not sign a guard it wasn't shown");
  ok(checkPlayBuy(walletMade, buyer, q, true) === null, "the server accepts the wallet's guard and fee");
  ok(checkPlayBuy(build([...good.slice(0, 1), transferChecked(program, from, mint, dest, buyer, amount - 1n, decimals), good[2], lighthouse]), buyer, q, true) !== null, "…but still not a smaller payment");
  ok(checkPlayBuy(build([...good, lighthouse, { program: "11111111111111111111111111111111", data: [2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], accounts: [{ key: buyer, signer: true, writable: true }, { key: from, writable: true }] }]), buyer, q, true) !== null, "…nor anything else slipped in");
  const tag = program === SPL_TOKEN ? "SPL" : "2022";
  ok(checkPlayBuy(build(good), buyer, q) === null, `${tag}: the real payment passes`);
  // Without the account opening (it already exists) is fine too.
  ok(checkPlayBuy(build(good.slice(1)), buyer, q) === null, `${tag}: without the account opening`);
  const other = Keypair.generate().publicKey.toBase58();
  const bad: [string, Parameters<typeof buildRawTx>[2], string?][] = [
    ["more tokens", [good[0], transferChecked(program, from, mint, dest, buyer, amount + 1n, decimals), good[2]]],
    ["to someone else", [transferChecked(program, from, mint, T.ataOf(other, mint, program), buyer, amount, decimals), good[2]]],
    ["another token", [transferChecked(program, from, other, dest, buyer, amount, decimals), good[2]]],
    ["two transfers", [good[1], good[1], good[2]]],
    ["no memo", [good[1]]],
    ["another quote's memo", [good[1], memoIx(playMemo("zzz", 500))]],
    ["a burn of the buyer's tokens", [good[1], burnChecked(program, from, mint, buyer, 5n, decimals), good[2]]],
    ["opening someone else's account", [createAtaIdempotent(buyer, T.ataOf(other, mint, program), other, mint, program), good[1], good[2]]],
    ["a SOL transfer", [good[1], good[2], { program: "11111111111111111111111111111111", data: [2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], accounts: [{ key: buyer, signer: true, writable: true }, { key: other, writable: true }] }]],
    ["paid by another wallet", good, other],
  ];
  for (const [what, ixs, payer] of bad) ok(checkPlayBuy(build(ixs, payer ?? buyer), buyer, q) !== null, `${tag}: refuses ${what}`);
  ok(readU64(new Uint8Array(transferChecked(program, from, mint, dest, buyer, 2n ** 63n + 5n, 6).data), 1) === 2n ** 63n + 5n, "u64 round trip");
}

// --- the burn key: only the burn wallet's, in either format
const keyFile = T.BURN_KEY_FILE();
ok(T.burnKey().state === "missing", "no key file: missing");
fs.writeFileSync(keyFile, "not a key at all!!!");
ok(T.burnKey().state === "damaged", "rubbish: damaged");
const stranger = Keypair.generate();
fs.writeFileSync(keyFile, S.base58(stranger.secretKey));
ok(T.burnKey().state === "wrong wallet", "another wallet's key (base58): refused");
fs.writeFileSync(keyFile, JSON.stringify([...stranger.secretKey]));
ok(T.burnKey().state === "wrong wallet", "another wallet's key (JSON): refused");
// A key whose public half is the burn wallet's but whose seed isn't: refused.
const forged = new Uint8Array(64); forged.set(stranger.secretKey.subarray(0, 32)); forged.set(new PublicKey(PLAY_BURN_WALLET).toBytes(), 32);
fs.writeFileSync(keyFile, S.base58(forged));
ok(T.burnKey().state === "wrong wallet", "a key with the burn wallet's address pasted on: refused");
// The burn path signs a transaction the network would accept: try it with a stand-in key.
const kp = Keypair.generate();
const raw = buildRawTx(kp.publicKey.toBase58(), blockhash, [burnChecked(SPL_TOKEN, from, mint, kp.publicKey.toBase58(), 10n, 6)]);
const pk = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(kp.secretKey.subarray(0, 32))]), format: "der", type: "pkcs8" });
raw.set(crypto.sign(null, raw.subarray(65), pk), 1);
const { Transaction } = await import("@solana/web3.js");
ok(Transaction.from(raw).verifySignatures(), "a burn signed the way the server signs verifies");

// --- config: off until a mint is set; SOL is refused once it is
ok(!T.playOn() && T.playCfg().on === false, "off before launch");
T._setPlayCfg({ mint, program: SPL_TOKEN, decimals: 6 });
ok(T.playOn() && T.playCfg().mint === mint, "on once the mint is set");
const { processCreditPurchase } = await import("./playbuy.js");
const r = await processCreditPurchase(buyer, "5".repeat(88), 500);
ok(!r.ok && !!r.error, `a made-up SOL payment buys nothing once $PLAY is live (${r.error})`);
process.env.PP_PAYMENTS_OFF = "1";
ok(/test server/.test((await T.startPlayBuy(buyer, 500)).error ?? ""), "test servers sell nothing");
delete process.env.PP_PAYMENTS_OFF;
T.setPlayPaused(true);
ok(/paused/.test((await T.startPlayBuy(buyer, 500)).error ?? ""), "paused sells nothing");
ok(!/paused/.test((await T.startPlayBuy(buyer, 7, true)).error ?? "paused"), "paused: the admin still gets past the pause");
T.setPlayPaused(false);
ok(/not a Credit pack/.test((await T.startPlayBuy(buyer, 7)).error ?? ""), "only real packs");
ok(/expired/.test((await T.finishPlayBuy(buyer, "nope", "AA==")).error ?? ""), "an unknown quote is refused");

// --- the price Credits sell at: the lowest of the last 3 minutes, so a moment's pump buys nothing
T._seen.length = 0;
const t0 = Date.now();
T._setPrice(0.001, t0 - 100_000);   // the honest price, 100 s ago
T._setPrice(0.01, t0 - 1_000);      // pumped tenfold a second ago (the cached "live" price)
ok(Math.abs((await T.sellUsd())! - 0.001) < 1e-12, "a sudden pump doesn't make Credits cheaper");
T._seen.length = 0;
T._setPrice(0.001, t0 - 10 * 60_000); // an old, lower price has aged out
T._setPrice(0.002, t0 - 1_000);
ok(Math.abs((await T.sellUsd())! - 0.002) < 1e-12, "a price older than the window is forgotten");

// --- the owner's test route: only on a server that takes no real purchases and has no signer
{
  const testWallet = Keypair.generate().publicKey.toBase58();
  process.env.PP_PLAY_TEST_DEST = testWallet;
  ok(T.playTestDest() === "" && T.playDest() === PLAY_BURN_WALLET && !T.playCfg().test, "test route: ignored on a server that takes real purchases (live)");
  process.env.PP_PAYMENTS_OFF = "1";
  ok(T.playTestDest() === testWallet && T.playDest() === testWallet && T.playCfg().test === testWallet, "test route: on a test server, payments go to the test wallet");
  ok(!/test server/.test((await T.startPlayBuy(buyer, 500)).error ?? ""), "test route: Credits can be bought there");
  ok(/nothing is burned/.test((await T.burnNow()).error ?? ""), "test route: nothing is burned");
  process.env.PP_SIGNER_SOCKET = "/tmp/none.sock";
  ok(T.playTestDest() === "" && T.playDest() === PLAY_BURN_WALLET, "test route: ignored where the signer runs (live)");
  delete process.env.PP_SIGNER_SOCKET;
  process.env.PP_PLAY_TEST_DEST = "not an address";
  ok(T.playTestDest() === "", "test route: a bad address is ignored");
  process.env.PP_PLAY_TEST_DEST = PLAY_BURN_WALLET;
  ok(T.playTestDest() === "", "test route: the burn wallet itself is not a test wallet");
  delete process.env.PP_PLAY_TEST_DEST; delete process.env.PP_PAYMENTS_OFF;
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
