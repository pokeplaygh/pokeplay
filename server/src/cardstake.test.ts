// Card wagers: the stake and settle transactions and the browser's checks (shared/src/cardstake.ts),
// the referee key and the money payout (cardwager.ts, wager.ts). Run with: npx tsx src/cardstake.test.ts
// No network: what Solana says about these transactions is dry-run by tools/stakeprobe.mts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair, Transaction } from "@solana/web3.js";
import { buildStake, buildSettle, buildRawTx, checkStake, checkSettle, checkSwap, readPlugins, parseTx, sameBytes, addressBytes, base58, CORE_PROGRAM, CC_COLLECTION, WAGER_MAX_CARDS, type RawIx } from "@pn/shared";
import { verifyBytes } from "./wallet-auth.js";

process.env.PP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-wager-"));
const { refereeAddress, refereeSign, resetReferee, txMessage, withSignatures } = await import("./cardwager.js");
const { saveWager, dropWager, wagers, resetWagers, moneyStakeProblem, moneyPayout } = await import("./wager.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const throws = (f: () => unknown) => { try { f(); return false; } catch { return true; } };
const key = () => Keypair.generate().publicKey.toBase58();
const a = key(), b = key(), R = key(), X = key(), BH = key(), SYS = "11111111111111111111111111111111";
const ca = [key(), key()], cb = [key(), key(), key()];
const P = (tx: Uint8Array) => parseTx(tx);

// ---- the stake: every card moves to the referee wallet
const stake = buildStake({ wallet: a, cards: ca }, { wallet: b, cards: cb }, R, BH);
ok(stake.length <= 1232, `the stake fits a transaction (${stake.length} bytes)`);
ok(buildStake({ wallet: a, cards: [key(), key(), key()] }, { wallet: b, cards: cb }, R, BH).length <= 1232, `also with ${WAGER_MAX_CARDS} cards a side`);
ok(checkStake(P(stake), a, R, ca, cb) === null && checkStake(P(stake), b, R, cb, ca) === null, "both trainers' checks pass it");
ok(sameBytes(new Uint8Array(Transaction.from(stake).serializeMessage()), P(stake).message), "a wallet that rebuilds it gets the same bytes");
ok(P(stake).instructions.every((ix) => P(stake).keys[ix.accounts[4]] === R), "every card goes to the referee");
ok(checkStake(P(stake), a, X, ca, cb) !== null, "another referee than the one named is refused");
ok(checkStake(P(stake), a, R, [ca[0]], cb) !== null, "it stakes a card I did not put up: refused");
ok(checkStake(P(stake), a, R, [...ca, key()], cb) !== null, "it leaves out one of my cards: refused");
ok(checkStake(P(stake), a, R, ca, cb.slice(0, 2)) !== null, "it stakes more of theirs than agreed: refused");
ok(checkStake(P(stake), a, R, ca, [...cb.slice(0, 2), key()]) !== null, "it stakes another card of theirs than the one shown: refused");
ok(checkStake(P(stake), X, R, ca, cb) !== null, "it isn't for my wallet: refused");
ok(checkStake(P(stake), a, R, cb, ca) !== null, "the sides swapped: refused");
ok(throws(() => buildStake({ wallet: a, cards: [] }, { wallet: b, cards: cb }, R, BH)), "nobody stakes nothing");
ok(throws(() => buildStake({ wallet: a, cards: [ca[0], ca[0]] }, { wallet: b, cards: cb }, R, BH)), "a card can't be staked twice");
ok(throws(() => buildStake({ wallet: a, cards: [...ca, key(), key()] }, { wallet: b, cards: cb }, R, BH)), "nor more than the limit");
ok(throws(() => buildStake({ wallet: a, cards: ca }, { wallet: a, cards: cb }, R, BH)) && throws(() => buildStake({ wallet: a, cards: ca }, { wallet: b, cards: cb }, a, BH)), "the wallets and the referee are three different keys");

// forged stakes
const ref = [...addressBytes(R)!];
const plug = (asset: string, payer: string, auth: string, data: number[]): RawIx => ({ program: CORE_PROGRAM, data, accounts: [{ key: asset, writable: true }, { key: CC_COLLECTION, writable: true }, { key: payer, signer: true, writable: true }, { key: auth, signer: true }, { key: SYS }, { key: CORE_PROGRAM }] });
const move = (asset: string, payer: string, auth: string, to: string): RawIx => ({ program: CORE_PROGRAM, data: [14, 0], accounts: [{ key: asset, writable: true }, { key: CC_COLLECTION }, { key: payer, signer: true, writable: true }, { key: auth, signer: true }, { key: to }, { key: SYS }, { key: CORE_PROGRAM }] });
const one = [move(ca[0], a, a, R), move(cb[0], b, b, R)];
ok(checkStake(P(buildRawTx(a, BH, one)), a, R, [ca[0]], [cb[0]]) === null, "(a hand-built stake of one card each passes)");
ok(checkStake(P(buildRawTx(a, BH, [...one, move(ca[1], a, a, b)])), a, R, [ca[0]], [cb[0]]) !== null, "a stake that also moves a card to the other trainer: refused");
ok(checkStake(P(buildRawTx(a, BH, [move(ca[0], a, a, R), move(cb[0], b, b, b)])), a, R, [ca[0]], [cb[0]]) !== null, "their card 'staked' to themselves: refused");
ok(checkStake(P(buildRawTx(a, BH, [move(ca[0], a, a, b), move(cb[0], b, b, R)])), a, R, [ca[0]], [cb[0]]) !== null, "my card going to the other trainer instead of the referee: refused");
ok(checkStake(P(buildRawTx(a, BH, [move(ca[0], a, a, R), move(cb[0], b, b, R), move(ca[1], a, a, R)])), a, R, [ca[0]], [cb[0]]) !== null, "one more of my cards than I put up: refused");
ok(checkStake(P(buildRawTx(a, BH, [move(ca[0], a, a, R), plug(cb[0], b, b, [2, 1, 1, 1, 3, ...ref])])), a, R, [ca[0]], [cb[0]]) !== null, "their card only 'frozen', not handed over: refused");
ok(checkStake(P(buildRawTx(a, BH, [...one, { program: SYS, accounts: [{ key: a, signer: true, writable: true }, { key: X, writable: true }], data: [2, 0, 0, 0, 0, 202, 154, 59, 0, 0, 0, 0] }])), a, R, [ca[0]], [cb[0]]) !== null, "a stake that also sends SOL: refused");
ok(checkSwap(P(stake), a, ca, cb) !== null, "a stake is not mistaken for a trade's swap");

// ---- the settle: the referee hands the cards out
const win = buildSettle(a, R, BH, cb, ca);
ok(win.length <= 1232 && buildSettle(a, R, BH, [key(), key(), key()], [key(), key(), key()]).length <= 1232, `the winner's settle fits (${win.length} bytes)`);
ok(checkSettle(P(win), a, cb, ca) === null, "the winner's check passes it");
ok(P(win).keys[0] === a && P(win).keys[1] === R && P(win).numRequiredSignatures === 2, "the trainer pays, the referee is the second signer");
ok(sameBytes(new Uint8Array(Transaction.from(win).serializeMessage()), P(win).message), "a wallet that rebuilds it gets the same bytes");
const free = buildSettle(a, R, BH, [], ca);
ok(checkSettle(P(free), a, [], ca) === null, "after a draw: taking my own cards back passes");
ok(checkSettle(P(win), a, cb.slice(0, 2), ca) !== null, "it brings a card I was not told about: refused");
ok(checkSettle(P(win), a, [...cb, key()], ca) !== null, "it leaves out a card I won: refused");
ok(checkSettle(P(win), b, cb, ca) !== null, "it isn't mine to sign: refused");
ok(checkSettle(P(buildRawTx(a, BH, [move(ca[0], a, R, a), move(ca[1], a, a, X)])), a, [], ca) !== null, "a settle that moves MY card away: refused");
ok(checkSettle(P(buildRawTx(a, BH, [move(cb[0], a, R, X)])), a, [cb[0]], []) !== null, "a card I won going to someone else: refused");
ok(checkSettle(P(buildRawTx(a, BH, [move(ca[0], a, R, a), plug(ca[0], a, a, [8, 3, 3, ...ref])])), a, [], [ca[0]]) !== null, "a settle that also hands my card's permission out: refused");
ok(throws(() => buildSettle(a, R, BH, [], [])) && throws(() => buildSettle(a, a, BH, [], ca)), "nothing to settle, or no referee: not built");

// ---- reading a card's plugins (the layout of a real Collector Crypt card)
{
  const name = Buffer.from("2023 #034 Mega Lucario EX PSA 10"), uri = Buffer.from("https://example.invalid/card.json");
  const u32 = (n: number) => { const x = Buffer.alloc(4); x.writeUInt32LE(n); return x; };
  const u64 = (n: number) => { const x = Buffer.alloc(8); x.writeBigUInt64LE(BigInt(n)); return x; };
  const base = Buffer.concat([Buffer.from([1]), addressBytes(a)!, Buffer.from([2]), addressBytes(CC_COLLECTION)!, u32(name.length), name, u32(uri.length), uri, Buffer.from([0])]);
  const asset = (plugins: { type: number; auth: number[]; data: number[] }[]) => {
    let at = base.length + 9; const offs = plugins.map((p) => { const o = at; at += p.data.length; return o; });
    const reg = Buffer.concat([Buffer.from([4]), u32(plugins.length), ...plugins.map((p, i) => Buffer.concat([Buffer.from([p.type, ...p.auth]), u64(offs[i])])), u32(0)]);
    return new Uint8Array(Buffer.concat([base, Buffer.from([3]), u64(at), ...plugins.map((p) => Buffer.from(p.data)), reg]));
  };
  const cc = readPlugins(asset([{ type: 5, auth: [3, ...addressBytes(X)!], data: [5, 0] }, { type: 3, auth: [1], data: [3] }]));
  ok(!!cc && cc.length === 2 && cc[0].type === 5 && cc[0].authority === X && cc[0].frozen === false && cc[1].type === 3 && cc[1].authority === "owner", "a fresh card: Collector Crypt's permanent freeze (off) and the owner's TransferDelegate");
  const st = readPlugins(asset([{ type: 5, auth: [3, ...addressBytes(X)!], data: [5, 0] }, { type: 3, auth: [3, ...ref], data: [3] }, { type: 1, auth: [3, ...ref], data: [1, 1] }]));
  ok(!!st && st[1].authority === R && st[2].type === 1 && st[2].frozen === true && st[2].authority === R, "a staked card: frozen, and both in the referee's hands");
  ok(readPlugins(new Uint8Array(base))?.length === 0, "a card with no plugins at all");
  ok(readPlugins(new Uint8Array([9, 9, 9])) === null && readPlugins(new Uint8Array(200)) === null, "junk is not a card");
}

// ---- the referee key
const addr = refereeAddress(), file = path.join(process.env.PP_DATA_DIR, "wager-referee.key");
ok(!!addressBytes(addr) && fs.existsSync(file), "the referee key is made on first use");
ok((fs.statSync(file).mode & 0o077) === 0 || process.platform === "win32", "and only the server's user can read it");
resetReferee();
ok(refereeAddress() === addr, "it is the same key after a restart");
const settle = buildSettle(a, addr, BH, cb, ca), sig = refereeSign(settle);
ok(verifyBytes(addr, txMessage(settle), sig), "its signature is over the settle's message");
const kp = Keypair.generate(), mine = buildSettle(kp.publicKey.toBase58(), addr, BH, cb, ca);
const t = Transaction.from(mine); t.partialSign(kp);
const done = withSignatures(mine, new Uint8Array(t.signatures[0].signature!), refereeSign(mine));
ok(Transaction.from(Buffer.from(done.raw, "base64")).verifySignatures() && done.signature === base58(new Uint8Array(t.signatures[0].signature!)), "with the trainer's signature it is a fully signed transaction");
fs.writeFileSync(file, "nonsense\n"); resetReferee();
ok(throws(() => refereeAddress()) && fs.readFileSync(file, "utf8") === "nonsense\n", "a damaged key file stops card wagers: it is never replaced by a new key");

// ---- money wagers
ok(moneyStakeProblem(1) === null && moneyStakeProblem(999_999_999) === null, "a whole amount in range is a stake");
for (const bad of [0, -1, 1.5, NaN, Infinity, 1e12, "100", null, undefined, {}]) ok(moneyStakeProblem(bad) !== null, `not a stake: ${String(bad)}`);
const w = { id: "w1", at: 1, kind: "money" as const, amount: 500, a: { wallet: a, name: "A", cards: [] }, b: { wallet: b, name: "B", cards: [] } };
const pay = (winner: string | null) => moneyPayout(w, winner).map((p) => p.pay).join();
ok(pay(a) === "1000,0" && pay(b) === "0,1000" && pay(null) === "500,500" && pay(X) === "500,500", "the winner gets both stakes; nobody winning, each their own");
saveWager(w); resetWagers();
ok(wagers().length === 1 && wagers()[0].amount === 500, "a held stake is on disk, and still there after a restart");
dropWager("w1"); resetWagers();
ok(wagers().length === 0, "and gone once paid");

console.log(`${fail ? "❌" : "✅"} cardstake: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
