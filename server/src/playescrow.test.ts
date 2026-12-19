// The $PLAY escrow's money rules (playescrow.ts). No network: deposits are placed as "held" directly.
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-escrow-"));
process.env.PP_DATA_DIR = dir;
process.env.PP_PAYMENTS_OFF = "1"; // nothing is ever sent from a test
const E = await import("./playescrow.js");
const S = await import("@pn/shared");
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

E._putDeposit({ id: "a", wallet: "A", raw: "1000", purpose: "wager", ref: "w1" });
E._putDeposit({ id: "b", wallet: "B", raw: "1000", purpose: "wager", ref: "w1" });
const pot = 2000n, burn = S.bpOf(pot, S.PLAY_WAGER_BURN_BP);
ok(burn === 50n, "2.5% of the pot is burned");
ok(E.release("wager:w1", ["a", "b"], [{ wallet: "A", raw: pot }], burn) !== null, "paying out more than came in is refused");
ok(E.release("wager:w1", ["a", "b"], [{ wallet: "A", raw: pot - burn - 1n }], burn) !== null, "paying out less than came in is refused");
ok(E.release("wager:w1", ["a", "a"], [{ wallet: "A", raw: pot - burn }], burn) !== null, "a deposit can't be counted twice");
ok(E.release("wager:w1", ["a", "zz"], [{ wallet: "A", raw: pot - burn }], burn) !== null, "an unknown deposit is refused");
ok(E.release("wager:w1", ["a", "b"], [{ wallet: "A", raw: pot - burn }], burn) === null, "the winner is paid the pot less the burn");
ok(E._payouts().length === 1 && E._payouts()[0].to[0].raw === "1950" && E._payouts()[0].burn === "50", "one payout is queued: 1950 + 50 burned");
ok(E.depositById("a")!.state === "released" && E.depositById("b")!.state === "released", "both deposits are released");
ok(E.release("wager:w1", ["a", "b"], [{ wallet: "B", raw: pot - burn }], burn) === null && E._payouts().length === 1, "asking again changes nothing (no second payout, not even to someone else)");
E._putDeposit({ id: "b2", wallet: "B2", raw: "2000", purpose: "buy", ref: "w1" });
ok(E.release("wager:w1", ["b2"], [{ wallet: "A", raw: 1950n }], 50n) !== null && E.depositById("b2")!.state === "held", "a new deposit can't ride on a payout that was already made");
ok(E.release("other", ["a"], [{ wallet: "A", raw: 1000n }]) !== null, "a released deposit can't be paid out again");
ok(E.refund("a") === null && E._payouts().length === 1, "nor refunded");

// Refunds
E._putDeposit({ id: "c", wallet: "C", raw: "777", purpose: "bid", ref: "L5" });
ok(E.refund("c") === null && E._payouts().at(-1)!.to[0].wallet === "C" && E._payouts().at(-1)!.to[0].raw === "777" && E._payouts().at(-1)!.burn === "0", "a refund is the whole deposit, back to who paid it");
ok(E.refund("c") === null && E._payouts().length === 2, "refunding twice pays once");
E._putDeposit({ id: "d", wallet: "D", raw: "5", purpose: "buy", ref: "L6", state: "sent" });
ok(E.refund("d") !== null && E.release("x", ["d"], [{ wallet: "D", raw: 5n }]) !== null, "a deposit still in flight can't be paid out or refunded");

// A held deposit nobody wants goes back; one a feature keeps stays.
E.onDeposits("trade", { held: (d) => (d.ref === "keepme" ? "keep" : "refund") });
E._putDeposit({ id: "e", wallet: "E", raw: "10", purpose: "trade", ref: "gone" });
E._putDeposit({ id: "f", wallet: "F", raw: "10", purpose: "trade", ref: "keepme" });
E._putDeposit({ id: "g", wallet: "G", raw: "10", purpose: "buy", ref: "nobody-listens" });
E._offer("e"); E._offer("f"); E._offer("g");
ok(E.depositById("e")!.state === "released" && E._payouts().some((p) => p.ref === "refund:e"), "unwanted: refunded");
ok(E.depositById("f")!.state === "held", "kept: still held");
ok(E.depositById("g")!.state === "held", "nobody to ask yet (the room isn't up after a restart): it stays held, never refunded unasked");
E.onDeposits("buy", { held: () => "refund" });
E._offer("g");
ok(E.depositById("g")!.state === "released", "and once someone answers for it, it is decided");
E.onDeposits("trade", { held: () => { throw new Error("boom"); } });
E._putDeposit({ id: "h", wallet: "H", raw: "10", purpose: "trade", ref: "x" });
E._offer("h");
ok(E.depositById("h")!.state === "held", "a handler that crashes leaves the deposit held (it is asked again later)");

// It is all on disk, and what is owed adds up.
const disk = JSON.parse(fs.readFileSync(path.join(dir, "play-escrow.json"), "utf8"));
ok(Object.keys(disk.deposits).length >= 7 && disk.payouts.length === E._payouts().length, "saved to play-escrow.json");
const inn = Object.values<any>(disk.deposits).filter((d) => d.state === "released").reduce((t, d) => t + BigInt(d.raw), 0n);
const out = disk.payouts.reduce((t: bigint, p: any) => t + BigInt(p.burn) + p.to.reduce((u: bigint, x: any) => u + BigInt(x.raw), 0n), 0n);
ok(inn === out, `everything released is owed out, to the token (${inn} = ${out})`);

// Amounts typed by players
ok(S.playRaw("1", 6) === 1_000_000n && S.playRaw("1,250.5", 6) === 1_250_500_000n, "amounts parse");
for (const bad of ["0", "0.5", "-5", "1e9", "abc", "", "1.2345678", " 5 5", "0x10", "NaN", "Infinity", "99999999999999999999"]) ok(S.playRaw(bad, 6) === null, `"${bad}" is not an amount`);
ok(S.playRaw("1.5", 0) === null, "no fractions of a token that has none");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
