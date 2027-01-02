// The website's Token page feed (/leaderboard/token): the sums are right, the proofs are there, and
// no buyer's wallet or payment id gets out.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-token-"));
process.env.PP_DATA_DIR = dir;
const ADMIN = "AdmnWa11et1111111111111111111111111111111111", BUYER = "BuyerWa11et111111111111111111111111111111111", OTHER = "0therWa11et111111111111111111111111111111111";
process.env.PP_ADMIN_WALLETS = ADMIN;
const sig = (c: string) => c.repeat(88);
const now = Date.now(), DAY = 86_400_000;
const put = (f: string, v: unknown) => fs.writeFileSync(path.join(dir, f), typeof v === "string" ? v : JSON.stringify(v));
put("play-token.json", { mint: "", program: "", decimals: 6, paused: false, burnedRaw: "1500000000", burns: [{ at: now - 1000, raw: "1500000000", sig: sig("2") }] });
put("play-escrow.json", { deposits: {}, burned: "250000000", payouts: [
  { id: "a", ref: "wager:1", to: [], burn: "250000000", at: now - 500, state: "done", sig: sig("3"), doneAt: now - 400 },
  { id: "b", ref: "trade:2", to: [], burn: "0", at: now - 300, state: "done", sig: sig("4") },
] });
put("play-purchases.json", {
  [sig("5")]: { wallet: BUYER, item: "500 Credits", ts: now - 2 * DAY },
  [sig("6")]: { wallet: BUYER, item: "1000 Credits", ts: now - 1000, how: "123456 PLAY" },
  [sig("7")]: { wallet: OTHER, item: "100 Credits", ts: now - 40 * DAY },
});
put("cc-gifts.jsonl", [
  { at: new Date(now - 5000).toISOString(), from: ADMIN, to: BUYER, toName: "Misty", machineName: "Pokemon 50", count: 2, total: 100, memo: "m1", signature: sig("8"), confirmed: true },
  { at: new Date(now - 4000).toISOString(), from: OTHER, to: BUYER, toName: "Misty", machineName: "Pokemon 50", count: 1, total: 50, memo: "m2", signature: sig("9"), confirmed: true }, // a player's gift: not ours
  { at: new Date(now - 3000).toISOString(), from: ADMIN, to: BUYER, toName: "Brock", machineName: "Pokemon 50", count: 1, total: 50, memo: "m3", signature: null, submitError: "x" },   // never paid
].map((e) => JSON.stringify(e)).join("\n") + "\nnot json\n");
put("play-launch.json", { wallet: "LaunchWa11et11111111111111111111111111111111" });
put("pack-prizes.json", { pack: "", prizes: [
  { id: "p1", wallet: BUYER, name: "Misty", at: now - 9000, status: "gifted", giftedAt: now - 5000, giftedBy: "aass" },
  { id: "p2", wallet: OTHER, name: "Brock", at: now - 100, status: "owed" },
] });

const { createApiServer } = await import("./http-api.js");
let failed = 0;
const ok = (c: unknown, what: string) => { if (!c) { failed++; console.error("✗ " + what); } else console.log("✓ " + what); };
const server = createApiServer();
await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
const res = await fetch(`http://127.0.0.1:${(server.address() as any).port}/leaderboard/token`);
const text = await res.text();
const t = JSON.parse(text);
ok(res.status === 200 && t.symbol === "PLAY", "the feed answers");
ok(t.live === false && t.mint === "" && t.price === null && t.supply === null, "before launch: not live, no price");
ok(t.burn.credits === 1500 && t.burn.fees === 250 && t.burn.total === 1750, "burn totals: Credits + fees");
ok(t.burn.recent.length === 2 && t.burn.recent[0].kind === "Wager fee" && t.burn.recent[0].sig === sig("3") && t.burn.recent[1].kind === "Credits", "each burn is listed with its transaction, newest first; a payout that burned nothing is not");
ok(t.packs.sent === 2 && t.packs.gifts === 1 && t.packs.usd === 100 && t.packs.recent.length === 1 && t.packs.recent[0].to === "Misty" && t.packs.recent[0].sig === sig("8"), "packs sent: only an admin's PAID gifts, each with its transaction");
ok(t.packs.prizes.won === 2 && t.packs.prizes.sent === 1 && t.packs.prizes.owed === 1 && t.packs.prizes.recent[0].name === "Brock", "tournament pack prizes: won, sent, waiting");
ok(t.wallets.play === "LaunchWa11et11111111111111111111111111111111", "the PLAY Wallet (the launch wallet) is shown, before the launch too");
ok(!("revenue" in t) && !("treasury" in t.wallets) && !/revenue|treasury|buyers/.test(text), "no revenue figures and no treasury wallet in the feed (the owner took them off the page, 2026-12-24)");
ok(t.rules.wagerBurnPct === 2.5 && t.rules.marketBurnPct === 2.5 && t.rules.creditsPerUsd === 100, "the rules the page quotes");
ok(![ADMIN, BUYER, OTHER, sig("5"), sig("6"), sig("7"), sig("9")].some((s) => text.includes(s)), "no player's wallet and no payment id is in the answer");
// The market figures: Pump.fun's bonding curve first, then the pool it graduates to.
const { marketFrom, marketCapOf } = await import("./tokeninfo.js");
const { pickPair } = await import("./playtoken.js");
const M = "P1ayMint11111111111111111111111111111111111", X = "0therMint1111111111111111111111111111111111";
const SOL = "So11111111111111111111111111111111111111112";
const curve = { dexId: "pumpfun", baseToken: { address: M }, quoteToken: { address: SOL }, priceUsd: "0.00002", volume: { h24: 40000 }, marketCap: 20000, pairCreatedAt: 1000 };
const pool = { dexId: "pumpswap", baseToken: { address: M }, quoteToken: { address: SOL }, priceUsd: "0.00007", liquidity: { usd: 30000 }, volume: { h24: 15000 }, fdv: 70000, priceChange: { h24: 12 }, pairCreatedAt: 2000 };
const trap = { dexId: "raydium", baseToken: { address: X }, quoteToken: { address: M }, priceUsd: "55", liquidity: { usd: 9_000_000 }, volume: { h24: 1 } };
ok(pickPair([curve], M) === curve && marketFrom([curve], M)!.priceUsd === 0.00002 && marketFrom([curve], M)!.liquidity === null, "on the bonding curve: its price is read, with no liquidity figure");
ok(pickPair([curve, pool], M) === pool && pickPair([pool, curve], M) === pool, "after graduation: the new pool is the price, whatever order the list comes in");
ok(marketFrom([curve, pool], M)!.volume24h === 55000, "24 h volume is added up over the curve and the new pool");
ok(pickPair([trap, curve], M) === curve && pickPair([trap], M) === null, "a pool with $PLAY as the OTHER token is never read as $PLAY's price, however deep");
// A pool of somebody's own, opened at a made-up price (audit 2026-12-24)
const fake = { dexId: "meteora", baseToken: { address: M }, quoteToken: { address: SOL }, priceUsd: "9", liquidity: { usd: 40 }, volume: { h24: 3 }, pairCreatedAt: 3000 };
ok(pickPair([fake, curve], M) === curve && marketFrom([fake, curve], M)!.priceUsd === 0.00002, "on the curve, a few-dollar pool at a made-up price is not read");
ok(pickPair([fake, curve, pool], M) === pool && marketFrom([fake, curve, pool], M)!.volume24h === 55000, "…nor after graduation, and its volume is not counted");
ok(pickPair([{ ...fake, quoteToken: { address: X }, liquidity: { usd: 5_000_000 } }, curve], M) === curve, "a pool against some other token is never read, however much it says is in it");
ok(pickPair([{ ...fake, liquidity: { usd: 2_999 } }, pool], M) === pool && pickPair([{ ...pool, liquidity: { usd: 3_000 } }], M) !== null, "a pool counts from $3,000 up");
ok(pickPair([{ ...pool, liquidity: { usd: 800 } }], M)?.dexId === "pumpswap", "when a small pool is all there is, it is read (a quiet token still has a price)");
ok(pickPair([{ ...curve, priceUsd: "0" }], M) === null && pickPair("nonsense", M) === null && marketFrom({}, M) === null, "no usable market: nothing, and nothing throws");
ok(marketCapOf(0.00007, 1_000_000_000, 123) === 70000 && marketCapOf(0.00007, 990_000_000, null) === 69300, "market cap = price x the supply on the chain (so burns lower it)");
ok(marketCapOf(null, 1e9, 70000) === 70000 && marketCapOf(0.00007, null, 70000) === 70000 && marketCapOf(null, null, null) === null, "without a price or the supply: the listed figure, else none");
function round(n: number) { return Math.round(n * 100) / 100; }
server.close();
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("✅ ALL PASS — the Token page feed");
process.exit(0);
