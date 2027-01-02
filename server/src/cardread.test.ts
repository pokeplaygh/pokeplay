// Collector Crypt's older cards (shared cardpnft.ts, cardread.ts): derived addresses, reading a
// REAL card's accounts (pnft.fixture.json: public chain data, read 2027-01-01), the deposit and its
// check, and what the signer will and won't sign. No network: Solana is answered from the fixture.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
process.env.PP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-cardread-"));
const S = await import("@pn/shared");
const R = await import("./cardread.js");
const { refusal } = await import("./signer.js");
const { PublicKey } = await import("@solana/web3.js");
const fx = JSON.parse(fs.readFileSync(new URL("./pnft.fixture.json", import.meta.url), "utf8"));
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) pass++; else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };
const addr = () => S.base58(new Uint8Array(crypto.generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" }).subarray(-32)));

// --- addresses: the same as Solana's own library derives ---
let same = 0, curve = 0;
for (let i = 0; i < 300; i++) { const b = crypto.randomBytes(32); if (R.onCurve(new Uint8Array(b)) === PublicKey.isOnCurve(b)) curve++; }
ok(curve === 300, "on-curve check agrees with @solana/web3.js on 300 random values", curve);
for (let i = 0; i < 25; i++) {
  const w = addr(), m = addr();
  const ata = PublicKey.findProgramAddressSync([new PublicKey(w).toBuffer(), new PublicKey(S.SPL_TOKEN).toBuffer(), new PublicKey(m).toBuffer()], new PublicKey(S.ATA_PROGRAM))[0].toBase58();
  const tm = new PublicKey(S.TM_PROGRAM);
  const md = PublicKey.findProgramAddressSync([Buffer.from("metadata"), tm.toBuffer(), new PublicKey(m).toBuffer()], tm)[0].toBase58();
  const ed = PublicKey.findProgramAddressSync([Buffer.from("metadata"), tm.toBuffer(), new PublicKey(m).toBuffer(), Buffer.from("edition")], tm)[0].toBase58();
  const rec = PublicKey.findProgramAddressSync([Buffer.from("metadata"), tm.toBuffer(), new PublicKey(m).toBuffer(), Buffer.from("token_record"), new PublicKey(ata).toBuffer()], tm)[0].toBase58();
  if (R.tokenAccountOf(w, m) === ata && R.metadataOf(m) === md && R.editionOf(m) === ed && R.recordOf(m, ata) === rec) same++;
}
ok(same === 25, "token account, metadata, edition and token record addresses agree with @solana/web3.js", same);
ok(R.metadataOf(fx.mint) === fx.metadata && R.tokenAccountOf(fx.owner, fx.mint) === fx.token && R.recordOf(fx.mint, fx.token) === fx.record, "and with the real card's accounts");

// --- reading the real card ---
const world: Record<string, { owner: string; data: string } | null> = { ...fx.accounts };
let slot = 100;
globalThis.fetch = (async (_u: any, init: any) => {
  const q = JSON.parse(init.body);
  const value = q.method === "getMultipleAccounts" ? (q.params[0] as string[]).map((k) => (world[k] ? { owner: world[k]!.owner, lamports: 1, data: [world[k]!.data, "base64"] } : null)) : null;
  return { status: 200, ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: { context: { slot: slot++ }, value } }) } as any;
}) as any;
const stranger = addr();
let got = await R.readCards([{ mint: fx.mint, maybe: [stranger, fx.owner] }]);
ok(got[0]?.kind === "pnft" && got[0].owner === fx.owner && got[0].free === true && !!got[0].ruleSet, "a real older card is read: its kind, its owner, free to move, its rule set", got[0]);
got = await R.readCards([{ mint: fx.mint, maybe: [stranger] }]);
ok(got[0]?.kind === "pnft" && got[0].owner === "" && got[0].free === false, "asked about the wrong wallets: a card, but with none of them", got[0]);
const seen = { at: 0 };
await R.readCards([{ mint: fx.mint, maybe: [fx.owner] }], seen);
ok(seen.at > 0, "the look says how recent it is");
const edit = (key: string, f: (b: Buffer) => void) => { const b = Buffer.from(fx.accounts[key].data, "base64"); f(b); world[key] = { owner: fx.accounts[key].owner, data: b.toString("base64") }; };
edit(fx.record, (b) => { b[2] = 1; });
ok((await R.readCards([{ mint: fx.mint, maybe: [fx.owner] }]))[0]?.free === false, "a locked token record: not free");
world[fx.record] = fx.accounts[fx.record];
edit(fx.token, (b) => { b.writeUInt32LE(1, 72); });
ok((await R.readCards([{ mint: fx.mint, maybe: [fx.owner] }]))[0]?.free === false, "someone else may move the token (a delegate): not free");
world[fx.token] = fx.accounts[fx.token];
const meta = S.readMetadata(new Uint8Array(Buffer.from(fx.accounts[fx.metadata].data, "base64")))!;
ok(meta.mint === fx.mint && meta.standard === 4 && meta.collection?.verified === true && meta.collection.key === S.CC_PNFT_COLLECTION, "the real metadata names Collector Crypt's collection, verified", meta);
{ // the same card with its collection unverified, or another collection: not accepted
  const raw = Buffer.from(fx.accounts[fx.metadata].data, "base64"), at = raw.indexOf(Buffer.from(S.addressBytes(S.CC_PNFT_COLLECTION)!));
  ok(at > 0, "the collection is where the reader says");
  edit(fx.metadata, (b) => { b[at - 1] = 0; });
  ok((await R.readCards([{ mint: fx.mint, maybe: [fx.owner] }]))[0] === null, "collection not verified: not a card");
  edit(fx.metadata, (b) => { b[at] ^= 1; });
  ok((await R.readCards([{ mint: fx.mint, maybe: [fx.owner] }]))[0] === null, "another collection: not a card");
  world[fx.metadata] = fx.accounts[fx.metadata];
}
world[fx.token] = null;
ok((await R.readCards([{ mint: fx.mint, maybe: [fx.owner] }]))[0]?.owner === "", "the token account is gone (the card moved on): with nobody we asked about");
world[fx.token] = fx.accounts[fx.token];
ok((await R.readCards([{ mint: addr(), maybe: [fx.owner] }]))[0] === null, "an address that is nothing: not a card");

// --- the deposit and the browser's check ---
const A = fx.owner, REF = addr(), X = addr(), BH = addr(), memo = S.cardDepositMemo("trade", "abc123");
const o1 = fx.mint, o2 = addr(), o3 = addr(), c1 = addr(), c2 = addr(), rule = got[0]?.ruleSet ?? meta.ruleSet!;
const accs = (m: string, from: string, to: string) => R.pnftAccounts(m, from, to, rule);
const dep = S.parseTx(S.buildCardDeposit(A, REF, BH, [o1, c1], memo, { [o1]: accs(o1, A, REF) }));
ok(S.checkCardDeposit(dep, A, REF, [o1, c1], memo) === null, "an older card and a newer one in one deposit: passes the check");
ok(S.checkCardDeposit(dep, A, REF, [c1, o1], memo) === null, "in any order");
ok(S.checkCardDeposit(dep, A, REF, [c1], memo) !== null, "it moves an older card that wasn't put up: refused");
ok(S.checkCardDeposit(dep, A, X, [o1, c1], memo) !== null, "the cards go to another wallet than the referee: refused");
const away = S.parseTx(S.buildRawTx(A, BH, [S.pnftMoveIx(o1, A, X, accs(o1, A, X)), S.memoIx(memo)]));
ok(S.checkCardDeposit(away, A, REF, [o1], memo) !== null, "the older card goes to someone else: refused");
const other = S.parseTx(S.buildRawTx(A, BH, [S.pnftMoveIx(o2, A, REF, accs(o2, A, REF)), S.memoIx(memo)]));
ok(S.checkCardDeposit(other, A, REF, [o1], memo) !== null, "it moves a different older card: refused");
{ // the same instruction with one byte more (authorization data), or an amount of 2: not the plain move
  const ix = S.pnftMoveIx(o1, A, REF, accs(o1, A, REF));
  ok(S.checkCardDeposit(S.parseTx(S.buildRawTx(A, BH, [{ ...ix, data: [...ix.data, 0] }, S.memoIx(memo)])), A, REF, [o1], memo) !== null, "a Token Metadata instruction that is not the plain move: refused");
  ok(S.checkCardDeposit(S.parseTx(S.buildRawTx(A, BH, [{ ...ix, data: [50, ...ix.data.slice(1)] }, S.memoIx(memo)])), A, REF, [o1], memo) !== null, "another Token Metadata instruction: refused");
  const swapped = { ...ix, accounts: ix.accounts.map((a, i) => (i === 15 ? { key: X } : a)) };
  ok(S.checkCardDeposit(S.parseTx(S.buildRawTx(A, BH, [swapped, S.memoIx(memo)])), A, REF, [o1], memo) !== null, "another program in the rules' place: refused");
}
{ // a second token account opened in the referee's name (audit 2027-01-01; Solana accepts such a deposit: dry-run that day)
  const mine = { [o1]: accs(o1, A, REF) }, side = addr();
  const evil = S.parseTx(S.buildRawTx(A, BH, [S.pnftMoveIx(o1, A, REF, { ...mine[o1], destToken: side, toRecord: R.recordOf(o1, side) }), S.memoIx(memo)]));
  ok(S.checkCardDeposit(evil, A, REF, [o1], memo, true, mine) !== null, "an older card paid into another account of the referee's: refused");
  ok(S.checkCardDeposit(dep, A, REF, [o1, c1], memo, true, mine) === null, "into the account payouts use: accepted");
  ok(S.checkCardDeposit(dep, A, REF, [o1, c1], memo, true, {}) !== null, "an older card whose accounts the game didn't work out: refused"); }
const two = S.buildCardDeposit(A, REF, BH, [o1, o2], memo, { [o1]: accs(o1, A, REF), [o2]: accs(o2, A, REF) });
ok(two.length <= 1232 - 140, `two older cards fit, with room for a wallet's own guard (${two.length} of 1232 bytes)`, two.length);
const mix = S.buildCardDeposit(A, REF, BH, [o1, c1, c2, addr()], memo, { [o1]: accs(o1, A, REF) });
ok(mix.length <= 1232 - 140, `so do one older card and three newer ones (${mix.length} of 1232 bytes)`, mix.length);
let threw = false;
try { S.buildCardDeposit(A, REF, BH, [o1, o2, o3], memo, { [o1]: accs(o1, A, REF), [o2]: accs(o2, A, REF), [o3]: accs(o3, A, REF) }); } catch { threw = true; }
ok(threw, "three older cards do not fit in one transaction");
{ const o = { owner: A, free: true, kind: "pnft" as const }, n = { owner: A, free: true, kind: "core" as const };
  ok(!R.tooManyOld([o, o]) && !R.tooManyOld([o, n, n, n]) && !R.tooManyOld([n, n, n, n]) && R.tooManyOld([o, o, n]) && R.tooManyOld([o, o, o]), "the limit: two older cards alone, or one with others"); }

// --- the signer ---
const pay = (moves: { card: string; to: string }[], old: Record<string, any>) => S.parseTx(S.buildCardPayout(REF, BH, moves, S.cardPayoutMemo("p1"), old));
ok(refusal("referee", pay([{ card: o1, to: A }, { card: c1, to: X }], { [o1]: accs(o1, REF, A) }), REF) === null, "the referee signs a payout of an older card and a newer one");
{ const p = pay([{ card: o1, to: A }], { [o1]: accs(o1, REF, A) });
  const closesIt = p.instructions.filter((ix) => S.readTokenClose(p, ix)).map((ix) => S.readTokenClose(p, ix)!);
  ok(closesIt.length === 1 && closesIt[0].account === accs(o1, REF, A).token && closesIt[0].to === REF && closesIt[0].authority === REF, "a payout of an older card closes the referee's emptied account, rent back to the referee", closesIt);
  const a1 = accs(o1, REF, A);
  const raw = (ixs: any[]) => refusal("referee", S.parseTx(S.buildRawTx(REF, BH, ixs)), REF);
  ok(raw([S.pnftMoveIx(o1, REF, A, a1), S.pnftCloseIx(a1, REF)]) === null, "the signer signs the move with the close");
  ok(raw([S.pnftCloseIx(a1, REF)]) !== null, "a close with no card moved: refused");
  ok(raw([S.pnftMoveIx(o1, REF, A, a1), S.pnftCloseIx({ ...a1, token: addr() }, REF)]) !== null, "closing another account (its PLAY or USDC account): refused");
  ok(raw([S.pnftMoveIx(o1, REF, A, a1), { ...S.pnftCloseIx(a1, REF), accounts: [{ key: a1.token, writable: true }, { key: X, writable: true }, { key: REF, signer: true }] }]) !== null, "the rent going to someone else: refused");
  ok(refusal("burn", S.parseTx(S.buildRawTx(REF, BH, [S.pnftCloseIx(a1, REF)])), REF) !== null, "the burn wallet closes nothing"); }
ok(refusal("burn", pay([{ card: o1, to: A }], { [o1]: accs(o1, REF, A) }), REF) !== null, "the burn wallet never moves a card");
ok(refusal("referee", S.parseTx(S.buildRawTx(REF, BH, [S.pnftMoveIx(o1, A, X, accs(o1, A, X))])), REF) !== null, "a move of a card someone else holds: refused");
{ const ix = S.pnftMoveIx(o1, REF, A, accs(o1, REF, A));
  ok(refusal("referee", S.parseTx(S.buildRawTx(REF, BH, [{ ...ix, data: [...ix.data.slice(0, 2), 2, ...ix.data.slice(3)] }])), REF) !== null, "anything but the plain move of one card: refused");
  const toSelf = S.pnftMoveIx(o1, REF, REF, accs(o1, REF, REF));
  ok(refusal("referee", S.parseTx(S.buildRawTx(REF, BH, [toSelf])), REF) !== null, "a move to itself: refused"); }

// --- a payout is split so that every part fits ---
{ const E = await import("./cardescrow.js");
  const n = [1, 2, 3, 4].map(() => addr()), o = [o1, o2, o3];
  const oldAll = Object.fromEntries(o.map((m) => [m, accs(m, REF, A)]));
  const todo = [...n.map((card) => ({ card, to: A })), ...o.map((card) => ({ card, to: A }))];
  const parts = E.payoutParts(REF, BH, todo, oldAll);
  let fine = parts.flat().length === 7 && new Set(parts.flat().map((m) => m.card)).size === 7;
  for (const part of parts) { try { if (S.buildCardPayout(REF, BH, part, S.cardPayoutMemo("abcdefabcdef"), oldAll).length > 1232) fine = false; if (refusal("referee", S.parseTx(S.buildCardPayout(REF, BH, part, S.cardPayoutMemo("abcdefabcdef"), oldAll)), REF) !== null) fine = false; } catch { fine = false; } }
  ok(fine && parts.length >= 2 && parts.length <= 3, "four newer and three older cards: every card is in exactly one part, each part fits and the signer signs it", parts.map((p) => p.length));
  ok(E.payoutParts(REF, BH, n.map((card) => ({ card, to: A })), {}).length === 1, "newer cards alone still go out in one transaction"); }

console.log(fail ? `❌ ${pass} passed, ${fail} FAILED` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
