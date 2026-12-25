// Dry-runs (simulateTransaction, sigVerify off: nothing is signed or sent) of the Core rules card
// wagers lean on, against a real card.   cd server && npx tsx ../tools/stakeprobe.mts <owner> <card>
import crypto from "node:crypto";
import { buildRawTx, buildStake, base58, CORE_PROGRAM, CC_COLLECTION, addressBytes, buildCardDeposit, buildCardPayout, checkCardDeposit, cardDepositMemo, cardPayoutMemo, parseTx, type RawIx } from "@pn/shared";
import { rpc } from "../server/src/collectorcrypt.ts";
const [O, C] = process.argv.slice(2);
const rnd = () => base58(new Uint8Array(crypto.randomBytes(32)));
const R = rnd(), SYS = "11111111111111111111111111111111";
const ref = [...addressBytes(R)!];
const plug = (payer: string, auth: string, data: number[]): RawIx => ({ program: CORE_PROGRAM, data, accounts: [{ key: C, writable: true }, { key: CC_COLLECTION, writable: true }, { key: payer, signer: true, writable: true }, { key: auth, signer: true }, { key: SYS }, { key: CORE_PROGRAM }] });
const move = (auth: string, to: string): RawIx => ({ program: CORE_PROGRAM, data: [14, 0], accounts: [{ key: C, writable: true }, { key: CC_COLLECTION }, { key: O, signer: true, writable: true }, { key: auth, signer: true }, { key: to }, { key: SYS }, { key: CORE_PROGRAM }] });
const burn = (): RawIx => ({ program: CORE_PROGRAM, data: [12, 0], accounts: [{ key: C, writable: true }, { key: CC_COLLECTION, writable: true }, { key: O, signer: true, writable: true }, { key: O, signer: true }, { key: SYS }, { key: CORE_PROGRAM }] });
// (a Collector Crypt card already has a TransferDelegate of its owner's: it is re-pointed)
async function run(name: string, want: "ok" | "fail", ixs: RawIx[] | Uint8Array) {
  const tx = ixs instanceof Uint8Array ? ixs : buildRawTx(O, bh, ixs);
  const sim = await rpc("simulateTransaction", [Buffer.from(tx).toString("base64"), { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" }]);
  const err = sim?.value?.err, got = err ? "fail" : "ok";
  if (got !== want) bad++;
  console.log(`${got === want ? "✓" : "✗"} ${name}: ${got} (wanted ${want}, ${tx.length} bytes, ${sim?.value?.unitsConsumed ?? "?"} CU)${err ? " " + JSON.stringify(err) : ""}`);
}
const bh = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }])).value.blockhash;
let bad = 0;
const X = rnd(), stake = [move(O, R)];
await run("E1 stake: the owner moves the card to the referee wallet (which holds no SOL)", "ok", stake);
await run("E2 the real stake transaction for this card (second trainer: a made-up wallet with no card: must fail)", "fail", buildStake({ wallet: O, cards: [C] }, { wallet: X, cards: [rnd()] }, R, bh));
await run("E3 held, the old owner moves it away", "fail", [...stake, move(O, X)]);
await run("E4 held, the old owner burns it", "fail", [...stake, burn()]);
await run("E5 held, the old owner puts a plugin on it", "fail", [...stake, plug(O, O, [2, 1, 1, 1, 3, ...ref])]);
await run("E6 held, the old owner re-points its TransferDelegate", "fail", [...stake, plug(O, O, [8, 3, 3, ...addressBytes(X)!])]);
await run("E7 the referee hands it to the winner", "ok", [...stake, move(R, X)]);
await run("E8 ...who then owns it outright (moves it on)", "ok", [...stake, move(R, X), move(X, O)]);
await run("E9 ...and the referee has no say any more", "fail", [...stake, move(R, X), move(R, O)]);
await run("E10 the referee hands it back to its owner (a draw), who moves it freely", "ok", [...stake, move(R, O), move(O, X)]);
await run("E11 a stranger moves someone's card", "fail", buildRawTx(O, bh, [move(X, R)]));
// The one-signature way (2026-12-18, shared carddeposit.ts): the real deposit and payout transactions.
const memo = cardDepositMemo("wager", "probe1"), dep = buildCardDeposit(O, R, bh, [C], memo);
const chk = checkCardDeposit(parseTx(dep), O, R, [C], memo);
if (chk) bad++;
console.log(`${chk ? "✗" : "✓"} E12 the browser's check accepts the real deposit transaction${chk ? ": " + chk : ""}`);
await run("E13 the real deposit transaction: the owner alone pays the card in to the referee", "ok", dep);
await run("E14 the real payout transaction's shape (signed and paid by the holder alone, with its note)", "ok", buildCardPayout(O, bh, [{ card: C, to: X }], cardPayoutMemo("probe1")));
await run("E15 a deposit by a wallet that doesn't own the card", "fail", buildCardDeposit(X, R, bh, [C], memo));
console.log(bad ? `\n${bad} did not go as wanted` : "\nall as wanted");
