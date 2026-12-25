// Cards in the referee wallet's care (cardescrow.ts) and the one-signature deposit (shared carddeposit.ts).
// No network: deposits are placed as "held" directly.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-cardesc-"));
process.env.PP_DATA_DIR = dir;
process.env.PP_CARDS_OFF = "1"; // nothing is ever sent from a test
const E = await import("./cardescrow.js");
const S = await import("@pn/shared");
const { refereeAddress } = await import("./cardwager.js");
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const addr = () => S.base58(new Uint8Array(crypto.randomBytes(32)));
const A = addr(), B = addr(), X = addr(), REF = refereeAddress();
const [c1, c2, c3, c4] = [addr(), addr(), addr(), addr()];
const BH = addr();

// --- the deposit transaction and its check ---
const memo = S.cardDepositMemo("wager", "abc123");
const tx = S.parseTx(S.buildCardDeposit(A, REF, BH, [c1, c2], memo));
ok(S.checkCardDeposit(tx, A, REF, [c1, c2], memo) === null, "the deposit the server builds passes the check");
ok(S.checkCardDeposit(tx, A, REF, [c2, c1], memo) === null, "in any order");
ok(S.checkCardDeposit(tx, A, REF, [c1], memo) !== null, "it moves a card that isn't in the stake: refused");
ok(S.checkCardDeposit(tx, A, REF, [c1, c2, c3], memo) !== null, "it leaves a card out: refused");
ok(S.checkCardDeposit(tx, A, X, [c1, c2], memo) !== null, "the cards go to another wallet than the referee: refused");
ok(S.checkCardDeposit(tx, B, REF, [c1, c2], memo) !== null, "it is another wallet's transaction: refused");
ok(S.checkCardDeposit(tx, A, REF, [c1, c2], S.cardDepositMemo("wager", "zzz")) !== null, "another deposit's note: refused");
ok(S.checkCardDeposit(tx, A, A, [c1, c2], memo) !== null, "a referee that is the trainer: refused");
// a transaction that also moves a card to someone else
const evil = S.parseTx(S.buildRawTx(A, BH, [S.cardMoveIx(c1, A, A, REF), S.cardMoveIx(c2, A, A, X), S.memoIx(memo)]));
ok(S.checkCardDeposit(evil, A, REF, [c1, c2], memo) !== null, "one card to the referee and one elsewhere: refused");
// the old two-signer stake is not a deposit
const two = S.parseTx(S.buildStake({ wallet: A, cards: [c1] }, { wallet: B, cards: [c3] }, REF, BH));
ok(S.checkCardDeposit(two, A, REF, [c1], memo) !== null, "a transaction two wallets sign: refused");
// extra instructions: only the wallet's own guard, and only once it has signed
const LH = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";
const guarded = S.parseTx(S.buildRawTx(A, BH, [S.cardMoveIx(c1, A, A, REF), S.memoIx(memo), { program: LH, accounts: [{ key: c1 }], data: [1, 2, 3] }]));
ok(S.checkCardDeposit(guarded, A, REF, [c1], memo) !== null, "a guard instruction before signing: refused");
ok(S.checkCardDeposit(guarded, A, REF, [c1], memo, true) === null, "the wallet's guard instruction on what it signed: accepted");
const sys = S.parseTx(S.buildRawTx(A, BH, [S.cardMoveIx(c1, A, A, REF), S.memoIx(memo), { program: "11111111111111111111111111111111", accounts: [{ key: A, signer: true, writable: true }, { key: X, writable: true }], data: [2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0] }]));
ok(S.checkCardDeposit(sys, A, REF, [c1], memo, true) !== null, "a SOL transfer slipped in: refused, signed or not");
// the payout: one signer (the referee), each card to its new owner
const out = S.parseTx(S.buildCardPayout(REF, BH, [{ card: c1, to: B }, { card: c3, to: A }], S.cardPayoutMemo("p1")));
ok(out.numRequiredSignatures === 1 && out.keys[0] === REF, "the payout is signed by the referee alone");
let threw = false; try { S.buildCardPayout(REF, BH, [{ card: c1, to: REF }], "x"); } catch { threw = true; }
ok(threw, "a payout back to the referee itself is not built");

// --- the books ---
E._putCardDeposit({ id: "a", wallet: A, cards: [c1, c2], purpose: "wager", ref: "w1" });
E._putCardDeposit({ id: "b", wallet: B, cards: [c3], purpose: "wager", ref: "w1" });
const all = [c1, c2, c3].map((card) => ({ card, to: A }));
ok(E.releaseCards("cardwager:w1", ["a", "b"], all.slice(0, 2)) !== null, "a payout that leaves a card out is refused");
ok(E.releaseCards("cardwager:w1", ["a", "b"], [...all, { card: c4, to: A }]) !== null, "a payout that names a card nobody paid in is refused");
ok(E.releaseCards("cardwager:w1", ["a", "b"], [all[0], all[0], all[2]]) !== null, "a card named twice is refused");
ok(E.releaseCards("cardwager:w1", ["a", "a"], all) !== null, "a deposit named twice is refused");
ok(E.releaseCards("cardwager:w1", ["a", "b"], [all[0], all[1], { card: c3, to: REF }]) !== null, "a card left with the referee is refused");
ok(E.releaseCards("cardwager:w1", ["a", "b"], all) === null, "the winner is sent every card");
ok(E._cardPayouts().length === 1 && E._cardPayouts()[0].moves.length === 3 && E.cardDepositById("a")!.state === "released" && E.cardDepositById("b")!.state === "released", "one payout, both deposits released");
ok(E.releaseCards("cardwager:w1", ["a", "b"], [c1, c2, c3].map((card) => ({ card, to: B }))) === null && E._cardPayouts().length === 1 && E._cardPayouts()[0].moves[0].to === A, "asking again changes nothing (not even who gets them)");
ok(E.refundCards("a") === null && E._cardPayouts().length === 1, "a released deposit is not also refunded");
ok(/still on its way/.test((await E.cardsProblem(A, [c1])) ?? ""), "a card that is still being paid out can't be paid in again yet");
ok(E._cardPayouts()[0].sigs?.length === 2, "a payout remembers which deposits it pays out");
E._putCardDeposit({ id: "n", wallet: X, cards: [c4], purpose: "wager", ref: "w1" });
ok(E.releaseCards("cardwager:w1", ["n"], [{ card: c4, to: A }]) !== null && E.cardDepositById("n")!.state === "held", "a new deposit can't ride on a payout already made");
ok(E.refundCards("n") === null && E._cardPayouts().at(-1)!.moves.every((m) => m.to === X) && E._cardPayouts().at(-1)!.moves[0].card === c4, "a refund sends the cards back to who paid them in");
ok(E.refundCards("n") === null && E._cardPayouts().length === 2, "refunding twice sends once");
E._putCardDeposit({ id: "s", wallet: A, cards: [addr()], purpose: "trade", ref: "t1", state: "sent" });
ok(E.refundCards("s") !== null, "cards still on their way in can't be sent anywhere yet");

// Held cards nobody answers for stay held; a feature that doesn't want them sends them back.
const k1 = addr(), k2 = addr(), k3 = addr();
E._putCardDeposit({ id: "e", wallet: A, cards: [k1], purpose: "trade", ref: "gone" });
E._offerCard("e");
ok(E.cardDepositById("e")!.state === "held", "nobody to ask yet (the room isn't up after a restart): it stays held");
E.onCardDeposits("trade", { held: (d) => (d.ref === "keepme" ? "keep" : "refund") });
E._putCardDeposit({ id: "f", wallet: B, cards: [k2], purpose: "trade", ref: "keepme" });
E._offerCard("e"); E._offerCard("f");
ok(E.cardDepositById("e")!.state === "released" && E._cardPayouts().some((p) => p.ref === "refund:e"), "unwanted: sent back");
ok(E.cardDepositById("f")!.state === "held", "kept: still held");
E.onCardDeposits("wager", { held: () => { throw new Error("boom"); } });
E._putCardDeposit({ id: "h", wallet: A, cards: [k3], purpose: "wager", ref: "x" });
E._offerCard("h");
ok(E.cardDepositById("h")!.state === "held", "a handler that crashes leaves the cards held");

// Every released card is owed to exactly one wallet, and it is on disk.
const disk = JSON.parse(fs.readFileSync(path.join(dir, "card-escrow.json"), "utf8"));
const released = Object.values<any>(disk.deposits).filter((d) => d.state === "released").flatMap((d) => d.cards).sort();
const owed = disk.payouts.flatMap((p: any) => p.moves.map((m: any) => m.card)).sort();
ok(JSON.stringify(released) === JSON.stringify(owed), "every released card is in exactly one payout");
const st = E.cardEscrowStatus();
ok(st.held === 2 && st.inFlight === 1 && st.queued === owed.length, "the Dev Panel's numbers add up");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
