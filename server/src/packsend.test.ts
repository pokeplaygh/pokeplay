// Packs the game sends by itself from the PLAY wallet (packsend.ts), the signer's rule for that
// wallet (signer.ts giftRefusal), the prize queue (packprizes.ts) and the Gold Rush race (goldrace.ts).
// The gift payment is the REAL transaction Collector Crypt built and co-signed for a throwaway wallet
// (ccgift.fixture.json), so every signature check here is the real one.
// Run with: npx tsx src/packsend.test.ts
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = JSON.parse(fs.readFileSync(path.join(here, "ccgift.fixture.json"), "utf8"));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "packsend-"));
process.env.PP_DATA_DIR = dir;
delete process.env.PP_PAYMENTS_OFF;
process.env.PP_PACKS_PAY = "usdc"; // (paying with SOL has its own test: solswap.test.ts)
delete process.env.PP_SIGNER_SOCKET;

const SIG = "5KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK"; // shaped like a real transaction id
let submitMode: "ok" | "down" | "nosuccess" = "ok";
const submitted: string[] = [];
const srv = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let body: any = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { /* not JSON */ }
    const p = (req.url ?? "").split("?")[0].replace(/^\/api/, "");
    const send = (status: number, o: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (p === "/machines") return send(200, { machines: [
      { code: "pokemon_25", name: "Starter Pokémon Gacha Pack", public: true, price: 25, stock: { common: 50 }, lowThreshold: 5, odds: { common: 0.8, epic: 0.01 } },
      { code: "sports_50", name: "Sports Pack", public: true, price: 50, stock: { common: 50 }, lowThreshold: 5, odds: { common: 0.8, epic: 0.01 } },
      { code: "pokemon_50", name: "Elite Pokémon Gacha Pack", public: true, price: 50, stock: { common: 50 }, lowThreshold: 5, odds: { common: 0.8, epic: 0.01 } },
    ] });
    if (p === "/generateGift") return send(200, fx.answer);
    if (p === "/submitTransaction") {
      if (submitMode === "down") return void req.socket.destroy();
      if (submitMode === "nosuccess") return send(200, { success: false, error: "not confirmed in time" });
      submitted.push(String(body?.signedTransaction ?? ""));
      return send(200, { success: true, signature: SIG });
    }
    if (p === "/getGifted") return send(200, { sent: [{ memo: fx.answer.memo }], received: [] });
    send(404, { error: "no such path" });
  });
});
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const port = (srv.address() as any).port;
process.env.PP_CC_API = `http://127.0.0.1:${port}/api`;
process.env.HELIUS_RPC_URL = `http://127.0.0.1:${port}/rpc`;

const { parseTx } = await import("@pn/shared");
const { verifyBytes } = await import("./wallet-auth.js");
const signer = await import("./signer.js");
const ps = await import("./packsend.js");
const pp = await import("./packprizes.js");
const gr = await import("./goldrace.js");
const { paidGifts } = await import("./collectorcrypt.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const SENDER: string = fx.sender, RECEIVER: string = fx.receiver;
const TOTAL = Number(fx.answer.totalCost), COUNT = Number(fx.answer.count), MEMO: string = fx.answer.memo;
const wire = parseTx(new Uint8Array(Buffer.from(fx.answer.transaction, "base64")));

// ---- no key: nothing can be sent
ok(ps.playWallet() === "", "no key file: the game has no PLAY wallet");
ok(/not installed/.test((await ps.sendPack(RECEIVER, "Ann", "pokemon_25", COUNT)).error ?? ""), "and it sends nothing");

// ---- the signer's rule for the PLAY wallet
ok(signer.giftRefusal(wire, SENDER, TOTAL, MEMO) === null, "Collector Crypt's own gift payment, for its stated total: signed");
ok(/more than/.test(signer.giftRefusal(wire, SENDER, TOTAL - 1, MEMO) ?? ""), "a payment bigger than the total the game named: refused");
ok(signer.giftRefusal(wire, SENDER, TOTAL, "another-memo") !== null, "a payment that is not this gift: refused");
ok(signer.giftRefusal(wire, RECEIVER, TOTAL, MEMO) !== null, "a payment from another wallet: refused");
ok(signer.giftRefusal(wire, SENDER, 5000, MEMO) === null, "no per-gift limit unless one is set");
process.env.PP_PLAY_GIFT_MAX = "260";
ok(/at most/.test(signer.giftRefusal(wire, SENDER, 5000, MEMO) ?? ""), "with PP_PLAY_GIFT_MAX set, a gift over it: refused");
delete process.env.PP_PLAY_GIFT_MAX;
{
  const forged = { ...wire, signatures: [new Uint8Array(64), wire.signatures[1]] };
  ok(/Collector Crypt has not signed/.test(signer.giftRefusal(forged as any, SENDER, TOTAL, MEMO) ?? ""), "a payment Collector Crypt did not sign: refused");
}
fs.writeFileSync(path.join(dir, "play-wallet.key"), fx.testSeed);
const tx64: string = fx.answer.transaction;
ok(signer.answer(dir, { op: "address", key: "play" }).address === SENDER, "the signer reads the PLAY wallet's key");
ok(typeof signer.answer(dir, { op: "sign", key: "play", tx: tx64 }).error === "string", "the PLAY wallet never signs through the general door");
ok(typeof signer.answer(dir, { op: "signgift", key: "burn", tx: tx64, total: TOTAL, memo: MEMO }).error === "string", "and no other key signs a gift");
for (let i = 0; i < 20; i++) signer.answer(dir, { op: "signgift", key: "play", tx: tx64, total: TOTAL, memo: MEMO });
ok(typeof signer.answer(dir, { op: "signgift", key: "play", tx: tx64, total: TOTAL, memo: MEMO }).sig === "string", "no daily limit unless one is set: the 21st gift of a day is signed");
signer._resetGiftLedger();
process.env.PP_PLAY_GIFT_DAY = String(TOTAL * 2);
signer._resetGiftSpent();
ok(typeof signer.answer(dir, { op: "signgift", key: "play", tx: tx64, total: TOTAL, memo: MEMO }).sig === "string", "a gift is signed");
ok(typeof signer.answer(dir, { op: "signgift", key: "play", tx: tx64, total: TOTAL, memo: MEMO }).sig === "string", "and a second one, up to the day's limit");
ok(/day's limit/.test(String(signer.answer(dir, { op: "signgift", key: "play", tx: tx64, total: TOTAL, memo: MEMO }).error)), "past the day's limit: refused");
delete process.env.PP_PLAY_GIFT_DAY;
signer._resetGiftSpent();

// ---- sending a pack, end to end
ps._resetPackSend();
ok(ps.playWallet() === SENDER, "with the key file, the game knows its PLAY wallet");
const sent = await ps.sendPack(RECEIVER, "Ann", "pokemon_25", COUNT);
ok(sent.ok === true && sent.signature === SIG && sent.total === TOTAL && sent.count === COUNT, `the pack is sent (${sent.error ?? "ok"})`);
{
  const signed = parseTx(new Uint8Array(Buffer.from(submitted[0] ?? "", "base64")));
  ok(submitted.length === 1 && verifyBytes(SENDER, signed.message, signed.signatures[1]) && Buffer.from(signed.signatures[0]).equals(Buffer.from(wire.signatures[0])), "what Collector Crypt got: its own payment, now signed by the PLAY wallet too");
}
const logged = paidGifts();
ok(logged.length === 1 && logged[0].from === SENDER && logged[0].toName === "Ann" && logged[0].signature === SIG && logged[0].total === TOTAL, "it is in the gift record the Token page reads, with its proof");
ok(/yourself/.test((await new Promise<any>((r) => setTimeout(() => r(ps.sendPack(SENDER, "Me", "pokemon_25", 1)), 4100))).error ?? ""), "the PLAY wallet can't gift itself");

// Collector Crypt goes quiet after being handed the signed payment: it MAY be paid, so never again by itself
submitMode = "down";
const unsure = await new Promise<any>((r) => setTimeout(() => r(ps.sendPack(RECEIVER, "Ann", "pokemon_25", COUNT)), 4100));
ok(!unsure.ok && unsure.unsure === true, "no answer after the payment was handed over: marked unsure");
// Collector Crypt answers, but not with "it went through": it may still land, so that is unsure too
submitMode = "nosuccess";
const vague = await new Promise<any>((r) => setTimeout(() => r(ps.sendPack(RECEIVER, "Ann", "pokemon_25", COUNT)), 4100));
ok(!vague.ok && vague.unsure === true && /gift code/.test(vague.error ?? ""), "an answer without success after the payment was handed over: unsure, with the gift's code");
// Asked again at once: nothing reaches Collector Crypt, and it says so (not a try)
const quick = await ps.sendPack(RECEIVER, "Ann", "pokemon_25", COUNT);
ok(!quick.ok && quick.busy === true && !quick.unsure, "asked again within moments: busy, nothing was sent");
submitMode = "ok";

// ---- the signer's day total survives a restart where it has a state folder, and fails closed
{
  const state = path.join(dir, "signer-state"); fs.mkdirSync(state);
  process.env.PP_SIGNER_STATE = state; process.env.PP_PLAY_GIFT_DAY = String(TOTAL * 2);
  signer._resetGiftLedger();
  const ask = () => signer.answer(dir, { op: "signgift", key: "play", tx: tx64, total: TOTAL, memo: MEMO });
  ok(typeof ask().sig === "string" && fs.existsSync(path.join(state, "gift-ledger.json")), "with a state folder: a signed gift is written to the ledger");
  signer._resetGiftLedger(); // the signer restarts
  ok(typeof ask().sig === "string", "after a restart the day's total is read back: the second gift still fits");
  signer._resetGiftLedger();
  ok(/day's limit/.test(String(ask().error)), "and a restart does not hand out a fresh day's budget");
  fs.writeFileSync(path.join(state, "gift-ledger.json"), "not json");
  signer._resetGiftLedger();
  ok(/ledger could not be read/.test(String(ask().error)), "a damaged ledger: nothing is signed");
  fs.rmSync(path.join(state, "gift-ledger.json")); fs.chmodSync(state, 0o500);
  signer._resetGiftLedger();
  const ro = ask();
  if (process.getuid?.() !== 0) ok(/ledger could not be written/.test(String(ro.error)), "a ledger that can't be written: nothing is signed");
  fs.chmodSync(state, 0o700);
  delete process.env.PP_SIGNER_STATE; delete process.env.PP_PLAY_GIFT_DAY; signer._resetGiftLedger();
}

// ---- the event's pack: the one that costs $50, a Pokémon one first
const fifty = await ps.packWorth(50);
ok(fifty?.id === "pokemon_50", "the $50 prize is the Pokémon pack at that price");
ok((await ps.packWorth(75)) === null, "no pack at a price: none");

// ---- the prize queue
pp._resetPackPrizes();
const t0 = 1_000_000;
const a = pp.owePack("W1", "Ann", t0, { event: "Fishing Contest", usd: 50 });
const b = pp.owePack("W2", "Bob", t0 + 1, { event: "Gold Rush", usd: 50 });
pp.owePack("W3", "Cy", t0 + 2);
ok(a.event === "Fishing Contest" && a.usd === 50 && pp.packPrizes().find((p) => p.name === "Cy")!.event === undefined, "a prize remembers what it was won in");
ok(pp.nextToSend(t0 + 10)?.id === a.id, "the oldest owed prize is sent first");
pp.tryStarted(a.id, t0 + 10);
ok(pp.nextToSend(t0 + 20)?.id === b.id, "one that was just tried waits its turn");
pp.tryFailed(a.id, "not enough USDC");
ok(pp.nextToSend(t0 + 10 + 10 * 60_000)?.id === a.id, "and is tried again ten minutes later");
pp.tryStarted(a.id, t0 + 2e6); pp.tryStarted(a.id, t0 + 4e6);
ok(pp.nextToSend(t0 + 9e6)?.id === b.id && pp.packPrizes().find((p) => p.id === a.id)!.status === "owed", "three tries, then it is left for the admin (still owed)");
pp.tryFailed(a.id, "not enough USDC");
pp.tryStarted(b.id, t0 + 9e6);
ok(pp.sweepInterrupted() === 1 && pp.packPrizes().find((p) => p.id === b.id)!.stuck === true, "cut off by a restart while sending: never sent again by itself");
ok(pp.nextToSend(t0 + 99e6)?.name === "Cy", "the others go on");
const g = pp.markGifted({ id: a.id }, "the PLAY wallet", "Elite Pokémon Gacha Pack", t0 + 5, "SIGX");
ok(g?.status === "gifted" && g.sig === "SIGX", "a sent prize keeps its proof");

// ---- the Gold Rush race
gr._resetGoldRace();
// one prize per event, however often it is settled; a busy sender is not a try; a doubtful hand gift freezes what is owed
{
  const k1 = pp.owePack("WK", "Kim", t0 + 50, { event: "Gold Rush", usd: 50, key: "goldrush|Mt Moon|123" });
  const k2 = pp.owePack("WK", "Kim", t0 + 60, { event: "Gold Rush", usd: 50, key: "goldrush|Mt Moon|123" });
  ok(k1.id === k2.id && pp.packPrizes().filter((x) => x.wallet === "WK").length === 1, "the same event settled twice owes one pack");
  pp.tryStarted(k1.id, t0 + 70); pp.tryUndo(k1.id);
  const again = pp.packPrizes().find((x) => x.id === k1.id)!;
  ok((again.tries ?? 0) === 0 && !again.lastTry, "a try that never reached Collector Crypt is not counted");
  const fr = pp.freezeOwed("WK", "a gift by hand may have been paid");
  ok(fr?.id === k1.id && pp.packPrizes().find((x) => x.id === k1.id)!.stuck === true && pp.freezeOwed("WK", "x") === null, "a doubtful hand gift freezes the trainer's owed prize");
  pp.markGifted({ id: k1.id }, "test", "x", t0 + 80);
}
const U = 5_000_000;
gr.goldMined("Mt Moon", U, "W1", "Ann", 10);
gr.goldMined("Mt Moon", U, "W2", "Bob", 20);
let r2 = gr.goldMined("Mt Moon", U, "W2", "Bob", 30);
ok(r2.gold === 2 && r2.place === 1, "most Gold rocks leads");
gr.goldMined("Mt Moon", U, "W1", "Ann", 40);
ok(gr.goldStandings("Mt Moon", U).map((m) => m.name).join() === "Bob,Ann", "the same count: whoever got there first");
gr.goldMined("Mt Moon", U + 1, "W3", "Cy", 50);
ok(gr.goldStandings("Mt Moon", U).length === 2, "another rush on the same cave is its own race");
const end = gr.goldRaceEnd("Mt Moon", U);
ok(end[0].name === "Bob" && end[0].gold === 2 && gr.goldRaceEnd("Mt Moon", U).length === 0, "the race ends once, with one winner");
ok(gr.goldRaceEnd("Rock Tunnel", U).length === 0, "a rush nobody mined Gold in has no winner");

srv.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
