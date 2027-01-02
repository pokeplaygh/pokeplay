// Card payouts when one receiver is in the way (audit 2027-01-01): the other trainer's cards still go
// out, nothing is called done that isn't, and a payout that keeps failing is tried less often. And a
// deposit into a second token account of the referee's is refused before anything is sent.
// Solana is a small stand-in in this file (globalThis.fetch); nothing leaves the computer.
import crypto from "node:crypto"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
process.env.PP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-cardpayout-"));
delete process.env.PP_CARDS_OFF; delete process.env.PP_SIGNER_SOCKET;
const S = await import("@pn/shared");
const R = await import("./cardread.js");
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) pass++; else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };
const until = async (f: () => boolean, ms: number) => { const end = Date.now() + ms; while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 50)); return f(); };
const pair = () => { const k = crypto.generateKeyPairSync("ed25519"); return { key: k.privateKey, address: S.base58(new Uint8Array(k.publicKey.export({ format: "der", type: "spki" }).subarray(-32))) }; };
const addr = () => pair().address;
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };

const holds = new Map<string, string>(), old = new Set<string>(), blocked = new Set<string>(), RULES = addr();
let sends = 0, slot = 100;
const acc = (owner: string, data: Buffer) => ({ owner, lamports: 1, data: [data.toString("base64"), "base64"] });
function account(a: string) {
  if (old.has(a)) { const b = Buffer.alloc(82); b.writeBigUInt64LE(1n, 36); return acc(S.SPL_TOKEN, b); }
  if (holds.has(a)) return acc(S.CORE_PROGRAM, Buffer.concat([Buffer.from([1]), S.addressBytes(holds.get(a)!)!, Buffer.from([2]), S.addressBytes(S.CC_COLLECTION)!, u32(1), Buffer.from("c"), u32(1), Buffer.from("u"), Buffer.from([0])]));
  for (const mint of old) {
    const w = holds.get(mint)!, t = R.tokenAccountOf(w, mint), str = (n: number) => Buffer.concat([u32(n), Buffer.alloc(n)]);
    if (a === R.metadataOf(mint)) return acc(S.TM_PROGRAM, Buffer.concat([Buffer.from([4]), crypto.randomBytes(32), S.addressBytes(mint)!, str(32), str(10), str(200), Buffer.from([0, 0, 0, 0, 1, 1, 255, 1, 4, 1, 1]), S.addressBytes(S.CC_PNFT_COLLECTION)!, Buffer.from([0, 0, 1, 0, 1]), S.addressBytes(RULES)!]));
    if (a === t) { const b = Buffer.alloc(165); Buffer.from(S.addressBytes(mint)!).copy(b, 0); Buffer.from(S.addressBytes(w)!).copy(b, 32); b.writeBigUInt64LE(1n, 64); return acc(S.SPL_TOKEN, b); }
    if (a === R.recordOf(mint, t)) { const b = Buffer.alloc(80); b[0] = 11; return acc(S.TM_PROGRAM, b); }
  }
  return null;
}
const movesIn = (raw: string) => { const tx = S.parseTx(new Uint8Array(Buffer.from(raw, "base64"))); return tx.instructions.filter((ix) => tx.keys[ix.program] === S.CORE_PROGRAM).map((ix) => ({ card: tx.keys[ix.accounts[0]], to: tx.keys[ix.accounts[4]] })); };
globalThis.fetch = (async (_u: any, init: any) => {
  const q = JSON.parse(init.body); let result: any = null;
  if (q.method === "getMultipleAccounts") result = { context: { slot: ++slot }, value: q.params[0].map(account) };
  if (q.method === "getLatestBlockhash") result = { value: { blockhash: addr(), lastValidBlockHeight: 999 } };
  if (q.method === "getSignatureStatuses") result = { value: q.params[0].map(() => ({ slot: 1, err: null, confirmationStatus: "confirmed" })) };
  if (q.method === "simulateTransaction") result = { value: movesIn(q.params[0]).some((m) => blocked.has(m.to)) ? { err: { InstructionError: [2, { Custom: 1 }] }, logs: [] } : { err: null, logs: [] } };
  if (q.method === "sendTransaction") { sends++; for (const m of movesIn(q.params[0])) holds.set(m.card, m.to); result = "sent"; }
  return { status: 200, ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result }) } as any;
}) as any;

const E = await import("./cardescrow.js");
const { refereeAddress } = await import("./cardwager.js");
const REF = refereeAddress(), A = addr(), B = addr(), quiet = console.error;
console.error = () => {}; // (the payout's own complaints are what is being tested)

// --- a trade where A makes receiving impossible: B still gets A's card, A's is kept and not called done ---
E._resetCardEscrow();
const fromA = addr(), fromB = addr();
holds.set(fromA, REF); holds.set(fromB, REF); blocked.add(A);
E._putCardDeposit({ id: "a", wallet: A, cards: [fromA], purpose: "trade", ref: "t" });
E._putCardDeposit({ id: "b", wallet: B, cards: [fromB], purpose: "trade", ref: "t" });
const queued = E.releaseCards("cardtrade:t", ["a", "b"], [{ card: fromB, to: A }, { card: fromA, to: B }]);
const delivered = await until(() => holds.get(fromA) === B, 5_000);
await until(() => !!E._cardPayouts()[0].note, 2_000);
const p = E._cardPayouts()[0], one = sends;
// --- a card that is nowhere to be found does not stop the others, and the payout is not called done ---
const lost = addr(), fine = addr();
holds.set(lost, addr()); holds.set(fine, REF);
E._putCardDeposit({ id: "c", wallet: A, cards: [lost, fine], purpose: "trade", ref: "u" });
E.releaseCards("cardtrade:u", ["c"], [{ card: lost, to: B }, { card: fine, to: B }]);
const fineCame = await until(() => holds.get(fine) === B, 15_000);
await until(() => !!E._cardPayouts()[1].note, 2_000);
console.error = quiet;
ok(queued === null && delivered, "the other trainer's card goes out although the first receiver's can't");
ok(holds.get(fromB) === REF && p.state === "queued" && /would fail/.test(p.note ?? ""), "the blocked card stays with the referee, the payout stays open and says why", p);
ok(one === 1 && p.moves.find((m) => m.card === fromA)?.sent === true && !p.moves.find((m) => m.card === fromB)?.sent, "only the card that was sent is marked as sent", p.moves);
ok(fineCame && E._cardPayouts()[1].state === "queued" && /look at this/.test(E._cardPayouts()[1].note ?? ""), "a card that can't be found is reported, never taken for delivered", E._cardPayouts()[1]);
ok(E.retryDelay(1) <= 12_000 && E.retryDelay(2) > E.retryDelay(1) && E.retryDelay(50) === 300_000, "a payout that keeps failing waits longer each time, 5 minutes at most");

// --- a deposit: the referee's own account is accepted, a second one in its name is not ---
const t = pair(), card = addr(); old.add(card); holds.set(card, t.address);
const signed = (raw: Uint8Array) => { raw.set(crypto.sign(null, Buffer.from(raw.subarray(65)), t.key), 1); return Buffer.from(raw).toString("base64"); };
const q = await E.quoteCardDeposit(t.address, [card], "trade", "v");
ok(!!q.tx && !q.error, "an older card's deposit is quoted", q);
const side = addr(), good = R.pnftAccounts(card, t.address, REF, RULES), before = sends;
const evil = signed(S.buildCardDeposit(t.address, REF, addr(), [card], q.memo!, { [card]: { ...good, destToken: side, toRecord: R.recordOf(card, side) } }));
const r = await E.submitCardDeposit(t.address, q.id!, evil);
ok(!!r.error && sends === before && !E.liveCardDeposit("v", t.address), "paid into a second account of the referee's: refused, nothing sent, nothing recorded", r);
const r2 = await E.submitCardDeposit(t.address, q.id!, signed(new Uint8Array(Buffer.from(q.tx!, "base64"))));
ok(r2.held === true && sends > before, "the real one is then accepted", r2);

console.log(fail ? `❌ ${pass} passed, ${fail} FAILED` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
