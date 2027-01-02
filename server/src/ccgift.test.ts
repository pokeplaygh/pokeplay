// Gifting Collector Crypt packs, and opening a pack that was gifted (collectorcrypt.ts), against a
// stand-in for Collector Crypt's API. The gift payment is a REAL transaction Collector Crypt built
// and co-signed for a throwaway wallet (ccgift.fixture.json), so its signature check is the real one.
// Run with: npx tsx src/ccgift.test.ts
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = JSON.parse(fs.readFileSync(path.join(here, "ccgift.fixture.json"), "utf8"));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccgift-"));
process.env.PP_DATA_DIR = dir;
delete process.env.PP_PAYMENTS_OFF;

// ---- the stand-in Collector Crypt (and Solana RPC)
const seen: { path: string; body: any }[] = [];
let giftAnswer: any = fx.answer;
let useAnswer: { status: number; body: any } = { status: 200, body: { memo: "cc-open-1" } };
let purchased: any = { pokemon_25: { purchased: 0, gifted: 3, used_purchased: 0, used_gifted: 1 }, secret_9: { purchased: 5, gifted: 0, used_purchased: 0, used_gifted: 0 } };
const BLOCKHASH = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi";
const srv = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let body: any = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { /* not JSON */ }
    const p = (req.url ?? "").split("?")[0].replace(/^\/api/, "");
    seen.push({ path: p, body });
    const send = (status: number, o: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (p === "/machines") return send(200, { machines: [{ code: "pokemon_25", name: "Starter Pokémon Gacha Pack", public: true, price: 25, stock: { common: 50 }, lowThreshold: 5, odds: { common: 0.8, epic: 0.01 }, instantBuyback: 85 }] });
    if (p === "/generateGift") return send(200, giftAnswer);
    if (p === "/submitTransaction") return send(200, { success: true, signature: "SIG111" });
    if (p === "/getGifted") return send(200, { sent: [{ memo: fx.answer.memo }], received: [] });
    if (p === "/purchasedPacks") return send(200, purchased);
    if (p === "/generatePurchasedPack") return send(200, { nonce: "nonce-abc-123" });
    if (p === "/usePurchasedPack") return send(useAnswer.status, useAnswer.body);
    if (p === "/openPack") return send(200, { nft_address: "MINTgift1111111111111111111111111111111111" });
    if (p === "/vrf/verify") return send(200, { nftAddress: "MINTgift1111111111111111111111111111111111", nftMetadata: { rarity: "rare", insured_value: 140, attributes: [{ trait_type: "Card Name", value: "Gifted Pikachu" }] } });
    if (p === "/rpc") return send(200, { jsonrpc: "2.0", id: 1, result: { value: { blockhash: BLOCKHASH } } });
    send(404, { error: "no such path" });
  });
});
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const port = (srv.address() as any).port;
process.env.PP_CC_API = `http://127.0.0.1:${port}/api`;
process.env.HELIUS_RPC_URL = `http://127.0.0.1:${port}/rpc`;

const { startGift, finishGift, giftHistory, ownedPacks, startOwned, finishOwned, pullHistory } = await import("./collectorcrypt.js");
const { parseTx, checkGift, checkChallenge, base58, memosOf } = await import("@pn/shared");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- keys and transactions, by hand
const PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
const keyOf = (seedHex: string) => crypto.createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.from(seedHex, "hex")]), format: "der", type: "pkcs8" });
const pubOf = (k: crypto.KeyObject) => new Uint8Array(crypto.createPublicKey(k as any).export({ type: "spki", format: "der" }).subarray(-32));
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const unb58 = (s: string) => { let n = 0n; for (const c of s) n = n * 58n + BigInt(B58.indexOf(c)); const out = new Uint8Array(32); for (let i = 31; i >= 0; i--) { out[i] = Number(n & 255n); n >>= 8n; } return out; };
/** Put `key`'s signature into the transaction's slot for it. */
function signTx(b64: string, key: crypto.KeyObject, as = key): string {
  const raw = Buffer.from(b64, "base64");
  const tx = parseTx(raw);
  const slot = tx.keys.indexOf(base58(pubOf(as)));
  crypto.sign(null, Buffer.from(tx.message), key).copy(raw, 1 + slot * 64);
  return raw.toString("base64");
}

const sender = keyOf(fx.testSeed);
const SENDER: string = fx.sender, RECEIVER: string = fx.receiver;
const other = crypto.generateKeyPairSync("ed25519").privateKey;
const OTHER = base58(pubOf(other));

// ---- the checks themselves
const real = parseTx(Buffer.from(fx.answer.transaction, "base64"));
ok(checkGift(real, SENDER, 50, fx.answer.memo) === null, "Collector Crypt's own gift payment passes");
ok(memosOf(real).join() === `${fx.answer.memo}:gift`, "its memo is the gift's memo");
ok(!!checkGift(real, SENDER, 49, fx.answer.memo), "a gift that asks for more than the total is refused");
ok(!!checkGift(real, SENDER, 50, "cc-some-other-gift"), "a payment marked for another gift is refused");
ok(!!checkGift(real, OTHER, 50, fx.answer.memo), "a payment from another wallet is refused");

// ---- starting a gift
ok(!!(await startGift("", RECEIVER, "Ash", "pokemon_25", 2)).error, "no wallet: refused");
ok(!!(await startGift(SENDER, SENDER, "Me", "pokemon_25", 2)).error, "a gift to yourself is refused");
ok(!!(await startGift(SENDER, "not-an-address", "Ash", "pokemon_25", 2)).error, "a friend without a Solana wallet is refused");
ok(!!(await startGift(SENDER, RECEIVER, "Ash", "pokemon_25", 0)).error && !!(await startGift(SENDER, RECEIVER, "Ash", "pokemon_25", 21)).error && !!(await startGift(SENDER, RECEIVER, "Ash", "pokemon_25", 1.5)).error, "0, 21 or half a pack is refused");
ok(!seen.some((s) => s.path === "/generateGift"), "none of those reached Collector Crypt");
ok(!!(await startGift(SENDER, RECEIVER, "Ash", "nope_1", 2)).error, "an unknown pack is refused");

await wait(4100);
giftAnswer = { ...fx.answer, totalCost: 75 };
ok(/price changed/.test((await startGift(SENDER, RECEIVER, "Ash", "pokemon_25", 2)).error ?? ""), "Collector Crypt answering with another total is refused");
await wait(4100);
giftAnswer = { ...fx.answer, count: 3 };
ok(!!(await startGift(SENDER, RECEIVER, "Ash", "pokemon_25", 2)).error, "…or with another count");
await wait(4100);
{ // a payment Collector Crypt did not really sign
  const raw = Buffer.from(fx.answer.transaction, "base64"); raw[5] ^= 0xff;
  giftAnswer = { ...fx.answer, transaction: raw.toString("base64") };
  ok(/didn't sign/.test((await startGift(SENDER, RECEIVER, "Ash", "pokemon_25", 2)).error ?? ""), "a payment without Collector Crypt's real signature is refused");
}
await wait(4100);
giftAnswer = fx.answer;
const g = await startGift(SENDER, RECEIVER, "Ash", "pokemon_25", 2);
ok(!g.error && g.memo === fx.answer.memo && g.total === 50 && g.count === 2 && g.toName === "Ash", `a good gift is prepared (${g.error ?? "ok"})`);
const asked = seen.filter((s) => s.path === "/generateGift").pop()?.body;
ok(asked?.sender === SENDER && asked?.receiver === RECEIVER && asked?.count === 2 && asked?.packType === "pokemon_25" && asked?.token === "USDC", "Collector Crypt is asked for exactly this gift");

// ---- paying for it
ok(!!(await finishGift(OTHER, g.memo!, signTx(g.tx!, sender))).error, "another player can't submit someone's gift");
ok(!!(await finishGift(SENDER, g.memo!, g.tx!)).error, "an unsigned payment is refused");
ok(!!(await finishGift(SENDER, g.memo!, signTx(g.tx!, other, sender))).error, "a payment signed by the wrong key is refused");
ok(!seen.some((s) => s.path === "/submitTransaction"), "none of those were sent on");
const done = await finishGift(SENDER, g.memo!, signTx(g.tx!, sender));
ok(done.ok === true && done.paid === true && done.signature === "SIG111" && done.confirmed === true && done.to === RECEIVER && done.count === 2 && done.total === 50, `the signed gift goes through (${done.error ?? "ok"})`);
ok(seen.filter((s) => s.path === "/submitTransaction").length === 1, "it was sent to Collector Crypt once");
ok(!!(await finishGift(SENDER, g.memo!, signTx(g.tx!, sender))).error, "the same gift can't be paid twice");

const sent = giftHistory(SENDER), got = giftHistory(RECEIVER);
ok(sent.length === 1 && sent[0].dir === "sent" && sent[0].other === RECEIVER && sent[0].count === 2 && sent[0].total === 50 && sent[0].paid, "the giver's record shows the gift");
ok(got.length === 1 && got[0].dir === "received" && got[0].other === SENDER, "the friend's record shows it too");
ok(giftHistory(OTHER).length === 0 && giftHistory("").length === 0, "nobody else sees it");
ok(got[0].game === false, "a player's gift is not marked as the game's");
// a pack the game itself sends is marked as such in the record, whatever wallet the game uses later
await wait(4100);
{
  const gg = await startGift(SENDER, RECEIVER, "Ash", "pokemon_25", 2, true);
  const d2 = gg.memo ? await finishGift(SENDER, gg.memo, signTx(gg.tx!, sender)) : { error: gg.error };
  const rows = giftHistory(RECEIVER);
  ok(!d2.error && rows.length === 2 && rows[0].game === true && rows[1].game === false, `a pack sent by the game is recorded as from the game (${d2.error ?? "ok"})`);
}

// ---- packs that are waiting
const own = await ownedPacks(RECEIVER);
ok(own.owned?.pokemon_25 === 2 && Object.keys(own.owned ?? {}).length === 1, "waiting packs are counted (gifted + bought - used), only for packs this game shows");
ok(Object.keys((await ownedPacks("")).owned ?? {}).length === 0, "no wallet: none");

// ---- the proof that opens one: a transaction that moves nothing
const SYS = new Uint8Array(32), MEMO = unb58("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"), BUDGET = unb58("ComputeBudget111111111111111111111111111111");
function challenge(key: crypto.KeyObject, nonce: string, o: { lamports?: bigint; to?: Uint8Array; extra?: "budget" | "second-transfer" | "lighthouse" | "stranger" | "heap" } = {}): string {
  const me = pubOf(key);
  const guard = o.extra === "lighthouse" ? unb58("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95") : o.extra === "stranger" ? pubOf(crypto.generateKeyPairSync("ed25519").privateKey) : null;
  const keys = [me, ...(o.to ? [o.to] : []), SYS, MEMO, BUDGET, ...(guard ? [guard] : [])];
  const idx = (k: Uint8Array) => keys.indexOf(k);
  const transfer = (lamports: bigint) => { const d = Buffer.alloc(12); d.writeUInt32LE(2, 0); d.writeBigUInt64LE(lamports, 4); return [idx(SYS), 2, 0, o.to ? 1 : 0, d.length, ...d]; };
  const memo = Buffer.from(nonce, "utf8");
  const ixs = [transfer(o.lamports ?? 0n), [idx(MEMO), 1, 0, memo.length, ...memo]];
  if (o.extra === "budget") { const d = Buffer.alloc(9); d[0] = 3; d.writeBigUInt64LE(1000n, 1); ixs.unshift([idx(BUDGET), 0, d.length, ...d]); }
  if (o.extra === "second-transfer") ixs.push(transfer(0n));
  if (o.extra === "heap") { const d = Buffer.alloc(5); d[0] = 1; d.writeUInt32LE(65536, 1); ixs.unshift([idx(BUDGET), 0, d.length, ...d]); }
  // what a wallet's guard looks like: one more program, called with the wallet's own account and a few bytes
  if (guard) ixs.push([idx(guard), 1, 0, 3, 9, 0, 1]);
  const msg = Buffer.concat([Buffer.from([1, 0, 3 + (guard ? 1 : 0), keys.length]), ...keys.map((k) => Buffer.from(k)), Buffer.from(unb58(BLOCKHASH)), Buffer.from([ixs.length]), ...ixs.map((i) => Buffer.from(i))]);
  // header: 1 signature, 0 read-only signed, 3 read-only unsigned (the three programs)
  return Buffer.concat([Buffer.from([1]), crypto.sign(null, msg, key), msg]).toString("base64");
}
const recv = crypto.generateKeyPairSync("ed25519").privateKey;
const RECV = base58(pubOf(recv));
const good = parseTx(Buffer.from(challenge(recv, "nonce-abc-123"), "base64"));
ok(checkChallenge(good, RECV, "nonce-abc-123") === null, "the proof (0 SOL to yourself, the code as memo) passes");
ok(checkChallenge(parseTx(Buffer.from(challenge(recv, "nonce-abc-123", { extra: "budget" }), "base64")), RECV, "nonce-abc-123") === null, "a wallet's own network-fee setting is allowed");
ok(checkChallenge(parseTx(Buffer.from(challenge(recv, "nonce-abc-123", { extra: "lighthouse" }), "base64")), RECV, "nonce-abc-123") === null, "Phantom's guard (Lighthouse assertions) added by the wallet is allowed");
ok(checkChallenge(parseTx(Buffer.from(challenge(recv, "nonce-abc-123", { extra: "heap" }), "base64")), RECV, "nonce-abc-123") === null, "another of the network's budget settings is allowed");
{
  const why = checkChallenge(parseTx(Buffer.from(challenge(recv, "nonce-abc-123", { extra: "stranger" }), "base64")), RECV, "nonce-abc-123");
  ok(!!why && /does more than prove your wallet \(it calls [1-9A-HJ-NP-Za-km-z]{32,44}\)/.test(why), "any other program is still refused, and named for the log");
}
ok(!!checkChallenge(good, RECV, "another-code"), "a proof for another code is refused");
ok(!!checkChallenge(good, OTHER, "nonce-abc-123"), "a proof from another wallet is refused");
ok(!!checkChallenge(parseTx(Buffer.from(challenge(recv, "nonce-abc-123", { lamports: 1n }), "base64")), RECV, "nonce-abc-123"), "a 'proof' that moves SOL is refused");
ok(!!checkChallenge(parseTx(Buffer.from(challenge(recv, "nonce-abc-123", { to: pubOf(other) }), "base64")), RECV, "nonce-abc-123"), "a 'proof' that pays someone else is refused");
ok(!!checkChallenge(parseTx(Buffer.from(challenge(recv, "nonce-abc-123", { extra: "second-transfer" }), "base64")), RECV, "nonce-abc-123"), "a 'proof' with a second transfer is refused");
ok(!!checkChallenge(real, SENDER, fx.answer.memo), "a payment is not a proof");

// ---- opening a waiting pack
const u = await startOwned(RECV, "pokemon_25");
ok(u.nonce === "nonce-abc-123" && u.blockhash === BLOCKHASH, `the one-time code and a blockhash come back (${u.error ?? "ok"})`);
const stages: string[] = [];
ok(!!(await finishOwned(OTHER, u.nonce!, challenge(recv, u.nonce!), () => {})).error, "another player can't use someone's code");
ok(!!(await finishOwned(RECV, u.nonce!, challenge(other, u.nonce!), () => {})).error, "a proof signed by another wallet is refused");
ok(!!(await finishOwned(RECV, u.nonce!, challenge(recv, u.nonce!, { lamports: 5n }), () => {})).error, "a proof that moves SOL is never forwarded");
ok(!seen.some((s) => s.path === "/usePurchasedPack"), "none of those reached Collector Crypt");
const opened = await finishOwned(RECV, u.nonce!, challenge(recv, u.nonce!), (s) => stages.push(s));
ok(opened.card?.name === "Gifted Pikachu" && opened.card?.tier === "rare" && opened.paid === true && opened.memo === "cc-open-1", `the pack opens and the card comes back (${opened.error ?? "ok"})`);
const used = seen.filter((s) => s.path === "/usePurchasedPack").pop()?.body;
ok(used?.turbo === false && used?.publicKey === RECV && used?.packType === "pokemon_25" && used?.nonce === "nonce-abc-123" && used?.ledger === true, "Collector Crypt is asked without turbo, for this wallet and pack");
ok(stages.join() === "opening,revealing", "the reveal reports its stages");
ok(!!(await finishOwned(RECV, u.nonce!, challenge(recv, u.nonce!), () => {})).error, "a code is used once");
const hist = pullHistory(RECV);
ok(hist.length === 1 && hist[0].state === "card" && hist[0].name === "Gifted Pikachu" && hist[0].price === 0, "the opened gift is in My Packs, at no cost");

// a refusal from Collector Crypt leaves the pack waiting
await wait(4100);
useAnswer = { status: 400, body: { error: "Machine is low" } };
const u2 = await startOwned(RECV, "pokemon_25");
const refused = await finishOwned(RECV, u2.nonce!, challenge(recv, u2.nonce!), () => {});
ok(!refused.card && /still waiting/.test(refused.error ?? "") && !refused.paid, "a machine that refuses says the pack is still waiting");

// test servers never gift or open real packs
process.env.PP_PAYMENTS_OFF = "1";
ok(/test server/.test((await startGift(SENDER, RECEIVER, "Ash", "pokemon_25", 1)).error ?? ""), "payments off: no gifts");
ok(/test server/.test((await startOwned(RECV, "pokemon_25")).error ?? ""), "payments off: no opening");

srv.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log(`ccgift: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
