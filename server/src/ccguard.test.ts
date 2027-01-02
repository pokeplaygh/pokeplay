// The Collector Crypt pack payment check (shared/src/ccguard.ts, run by the server AND the browser)
// and the server's signature check (wallet-auth verifyBytes): run with: npx tsx src/ccguard.test.ts
// A real purchase is a memo plus a USDC TransferChecked from the player, fee paid by Collector
// Crypt's gacha authority (as generatePack returned it, Dec 2026). Everything else must be refused.
import {
  Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, TransactionInstruction, ComputeBudgetProgram,
  AddressLookupTableAccount,
} from "@solana/web3.js";
import { checkPurchase, checkBuyback, parseTx, sameBytes } from "@pn/shared";
import { verifyBytes } from "./wallet-auth.js";

// The four SPL Token instructions the check must tell apart, built by hand from the token program's
// wire format (2026-12-17: @solana/spl-token was a dependency for this test alone, and it brings in
// bigint-buffer, which has an open "high" advisory and no fixed release).
const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
const key = (pubkey: PublicKey, isWritable: boolean, isSigner = false) => ({ pubkey, isWritable, isSigner });
const AuthorityType = { AccountOwner: 2 };
const createTransferInstruction = (from: PublicKey, to: PublicKey, owner: PublicKey, amount: bigint) =>
  new TransactionInstruction({ programId: TOKEN, keys: [key(from, true), key(to, true), key(owner, false, true)], data: Buffer.concat([Buffer.from([3]), u64(amount)]) });
const createApproveInstruction = (from: PublicKey, delegate: PublicKey, owner: PublicKey, amount: bigint) =>
  new TransactionInstruction({ programId: TOKEN, keys: [key(from, true), key(delegate, false), key(owner, false, true)], data: Buffer.concat([Buffer.from([4]), u64(amount)]) });
const createSetAuthorityInstruction = (account: PublicKey, current: PublicKey, type: number, next: PublicKey) =>
  new TransactionInstruction({ programId: TOKEN, keys: [key(account, true), key(current, false, true)], data: Buffer.concat([Buffer.from([6, type, 1]), next.toBuffer()]) });
const createTransferCheckedInstruction = (from: PublicKey, mint: PublicKey, to: PublicKey, owner: PublicKey, amount: bigint, decimals: number) =>
  new TransactionInstruction({ programId: TOKEN, keys: [key(from, true), key(mint, false), key(to, true), key(owner, false, true)], data: Buffer.concat([Buffer.from([12]), u64(amount), Buffer.from([decimals])]) });

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const CC = new PublicKey("GachaNgyXTU3zFogQ8Z5jR2BLXs8215X2AtEH18VxJq3");
const USDC = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const me = Keypair.generate().publicKey;
const myUsdc = Keypair.generate().publicKey, ccUsdc = Keypair.generate().publicKey;
const memo = new TransactionInstruction({ programId: MEMO, keys: [], data: Buffer.from("cc-1234:open") });
const pay = (usd: number, mint = USDC, decimals = 6) =>
  createTransferCheckedInstruction(myUsdc, mint, ccUsdc, me, BigInt(Math.round(usd * 10 ** decimals)), decimals);
const build = (ixs: TransactionInstruction[], payer = CC) =>
  new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions: ixs }).compileToLegacyMessage());
const why = (ixs: TransactionInstruction[], price = 50, payer = CC, wallet = me) => checkPurchase(parseTx(build(ixs, payer).serialize()), wallet.toBase58(), price);

const real = [ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }), memo, pay(50), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 })];
ok(why(real) === null, "a real-shaped $50 purchase passes");
ok(why(real, 50, me) === null, "it passes when the player pays the network fee too");
ok(why([memo, pay(25)]) === null, "paying less than the price passes (a discount is fine)");
ok(/more than/.test(why(real, 49.99) ?? ""), "paying more than the pack's price is refused");
ok(/isn't a payment from your wallet/.test(why(real, 50, CC, Keypair.generate().publicKey) ?? ""), "a payment from another wallet is refused");
ok(/someone other/.test(why(real, 50, Keypair.generate().publicKey) ?? ""), "a fee payer that is neither CC nor the player is refused");
ok(/isn't USDC/.test(why([memo, pay(50, Keypair.generate().publicKey)]) ?? ""), "paying in another token is refused");
ok(/isn't USDC/.test(why([memo, pay(50, USDC, 9)]) ?? ""), "a USDC-named transfer with the wrong decimals is refused");
ok(/more than a payment/.test(why([memo, pay(50), createApproveInstruction(myUsdc, ccUsdc, me, 10n ** 12n)]) ?? ""), "an Approve (a spending allowance) is refused");
ok(/more than a payment/.test(why([memo, pay(50), createSetAuthorityInstruction(myUsdc, me, AuthorityType.AccountOwner, ccUsdc)]) ?? ""), "handing over the token account is refused");
ok(/without naming/.test(why([memo, pay(50), createTransferInstruction(myUsdc, ccUsdc, me, 1n)]) ?? ""), "an untyped token transfer from the wallet is refused");
ok(/SOL as well/.test(why([memo, pay(50), SystemProgram.transfer({ fromPubkey: me, toPubkey: CC, lamports: 1_000_000_000 })]) ?? ""), "draining SOL alongside is refused");
ok(why([memo, pay(50), SystemProgram.transfer({ fromPubkey: me, toPubkey: CC, lamports: 5_000 })]) === null, "a tip-sized SOL transfer passes");
ok(/program/.test(why([memo, pay(50), new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: [], data: Buffer.from([1]) })]) ?? ""), "an unknown program is refused");
ok(/network fee/.test(why([memo, pay(50), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000_000 })], 50, me) ?? ""), "an outrageous priority fee is refused");
const signedMemo = new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: me, isSigner: true, isWritable: false }], data: Buffer.from("hi") });
ok(/doesn't pay/.test(why([signedMemo]) ?? ""), "a transaction the wallet signs but that pays nothing is refused");


// Holes closed in the 2026-12-16 review.
ok(/SOL as well/.test(why([memo, pay(50), SystemProgram.createAccount({ fromPubkey: me, newAccountPubkey: Keypair.generate().publicKey, lamports: 2_000_000_000, space: 0, programId: CC })]) ?? ""), "draining SOL through a 'create account' is refused");
ok(/more than a payment/.test(why([memo, pay(50), new TransactionInstruction({ programId: new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"), keys: [], data: Buffer.from([2]) })]) ?? ""), "the token-account program's RecoverNested is refused");
{
  const table = new AddressLookupTableAccount({ key: Keypair.generate().publicKey, state: { deactivationSlot: 2n ** 64n - 1n, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, authority: undefined, addresses: [USDC, ccUsdc] } });
  const v0 = new VersionedTransaction(new TransactionMessage({ payerKey: CC, recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions: [memo, pay(50)] }).compileToV0Message([table]));
  ok(/hides/.test(checkPurchase(parseTx(v0.serialize()), me.toBase58(), 50) ?? ""), "a transaction hiding accounts in a lookup table is refused");
}
ok(parseTx(build([memo, SystemProgram.transfer({ fromPubkey: me, toPubkey: CC, lamports: 1 })]).serialize()).keys.includes("11111111111111111111111111111111"), "addresses are read correctly (the all-zero System Program)");
let threw = false; try { parseTx(build(real).serialize().slice(0, 90)); } catch { threw = true; }
ok(threw, "a truncated transaction is refused, not half-read");

// The server forwards only the exact transaction CC built, signed by this wallet.
{
  const kp = Keypair.generate();
  const ix = createTransferCheckedInstruction(myUsdc, USDC, ccUsdc, kp.publicKey, 50_000_000n, 6);
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: kp.publicKey, recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions: [memo, ix] }).compileToLegacyMessage());
  const built = parseTx(tx.serialize());
  tx.sign([kp]);
  const signed = parseTx(tx.serialize());
  const w = kp.publicKey.toBase58();
  ok(sameBytes(signed.message, built.message), "the signed transaction matches the one built");
  ok(verifyBytes(w, signed.message, signed.signatures[0]), "the player's real signature verifies");
  ok(!verifyBytes(Keypair.generate().publicKey.toBase58(), signed.message, signed.signatures[0]), "someone else's key does not verify it");
  const other = parseTx(build([memo, pay(1)]).serialize());
  ok(!sameBytes(other.message, built.message), "a different transaction does not match");
  const forged = new Uint8Array(signed.signatures[0]); forged[5] ^= 1;
  ok(!verifyBytes(w, signed.message, forged), "a tampered signature does not verify");
}

// ---- instant buyback (checkBuyback): the shape of a real /buyback read on 2026-12-17 ----
{
  const CORE = new PublicKey("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d");
  const CARDS = new PublicKey("CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac");
  const ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  const card = Keypair.generate().publicKey, other = Keypair.generate().publicKey, vault = Keypair.generate().publicKey;
  const hand = (asset = card, authority = me, collection = CARDS, data = [14, 0]) => new TransactionInstruction({ programId: CORE, data: Buffer.from(data), keys: [
    key(asset, true), key(collection, false), key(CC, true, true), key(authority, false, true), key(vault, false), key(CORE, false), key(CORE, false)] });
  const makeAta = (owner = me, ata = myUsdc, payer = CC, mint = USDC) => new TransactionInstruction({ programId: ATA, data: Buffer.from([1]), keys: [
    key(payer, true, true), key(ata, true), key(owner, false), key(mint, false), key(SystemProgram.programId, false), key(TOKEN, false)] });
  const paid = (usd: number, to = myUsdc, from = ccUsdc, auth = CC, mint = USDC, dec = 6) => createTransferCheckedInstruction(from, mint, to, auth, BigInt(Math.round(usd * 10 ** dec)), dec);
  const note = (t = "cc-9:buyback") => new TransactionInstruction({ programId: MEMO, keys: [], data: Buffer.from(t) });
  const limit = ComputeBudgetProgram.setComputeUnitLimit({ units: 250_000 }), fee = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000 });
  const sale = (ixs: TransactionInstruction[], want = 63.75, payer = CC, wallet = me, mint = card) =>
    checkBuyback(parseTx(build(ixs, payer).serialize()), wallet.toBase58(), mint.toBase58(), Math.round(want * 1e6), "cc-9");
  const good = [limit, hand(), fee, makeAta(), paid(63.75), note()];
  ok(sale(good) === null, "a real-shaped buyback passes");
  ok(sale([limit, hand(), fee, makeAta(), paid(70), note()]) === null, "being paid more than the quote passes");
  ok(/less than/.test(sale([limit, hand(), makeAta(), paid(63.74), note()]) ?? ""), "being paid less than the price shown is refused");
  ok(/less than/.test(sale([limit, hand(), makeAta(), note()]) ?? ""), "a card handed over for nothing is refused");
  ok(/less than/.test(sale([limit, hand(), makeAta(), paid(63.75, ccUsdc), note()]) ?? ""), "USDC paid to somebody else's account is refused");
  ok(/USDC account/.test(sale([limit, hand(), paid(63.75), note()]) ?? ""), "a payment to an account not shown to be the player's is refused");
  ok(/less than/.test(sale([limit, hand(), makeAta(other, myUsdc), paid(63.75), note()]) ?? "") || /USDC account/.test(sale([limit, hand(), makeAta(other, myUsdc), paid(63.75), note()]) ?? ""), "an account created for another owner does not count as the player's");
  ok(/isn't USDC/.test(sale([limit, hand(), makeAta(), paid(63.75, myUsdc, ccUsdc, CC, other), note()]) ?? ""), "being paid in another token is refused");
  ok(/different card/.test(sale([limit, hand(other), makeAta(), paid(63.75), note()]) ?? ""), "a transaction that moves a different card is refused");
  ok(/more than one card/.test(sale([limit, hand(), hand(), makeAta(), paid(63.75), note()]) ?? ""), "two card moves are refused");
  ok(/different card/.test(sale([limit, hand(), hand(other), makeAta(), paid(63.75), note()]) ?? ""), "a second card riding along is refused");
  ok(/Collector Crypt card/.test(sale([limit, hand(card, me, other), makeAta(), paid(63.75), note()]) ?? ""), "a card from another collection is refused");
  ok(/other than hand over/.test(sale([limit, hand(card, me, CARDS, [12, 0]), makeAta(), paid(63.75), note()]) ?? ""), "any other card instruction (a burn) is refused");
  ok(/takes tokens/.test(sale([limit, hand(), makeAta(), paid(63.75), paid(1, ccUsdc, myUsdc, me), note()]) ?? ""), "a token transfer the player authorises is refused");
  ok(/takes tokens/.test(sale([limit, hand(), makeAta(), paid(63.75), paid(1, ccUsdc, myUsdc, CC), note()]) ?? ""), "USDC leaving the player's account is refused");
  ok(/more than sell/.test(sale([limit, hand(), makeAta(), paid(63.75), createApproveInstruction(myUsdc, ccUsdc, me, 10n ** 12n), note()]) ?? ""), "an Approve is refused");
  ok(/program/.test(sale([limit, hand(), makeAta(), paid(63.75), SystemProgram.transfer({ fromPubkey: me, toPubkey: CC, lamports: 1 }), note()]) ?? ""), "any SOL movement is refused");
  ok(/pay for an account/.test(sale([limit, hand(), makeAta(me, myUsdc, me), paid(63.75), note()]) ?? ""), "the player paying for an account is refused");
  ok(/this sale/.test(sale([limit, hand(), makeAta(), paid(63.75), note("cc-8:buyback")]) ?? ""), "another sale's memo is refused");
  ok(/this sale/.test(sale([limit, hand(), makeAta(), paid(63.75)]) ?? ""), "a sale with no memo is refused");
  ok(/someone other/.test(sale(good, 63.75, me) ?? ""), "a sale not built by Collector Crypt is refused");
  ok(/your wallet alone/.test(sale(good, 63.75, CC, other) ?? ""), "a sale from another wallet is refused");
  ok(/your card/.test(sale([limit, hand(card, other), makeAta(), paid(63.75), note(), new TransactionInstruction({ programId: MEMO, keys: [key(me, false, true)], data: Buffer.from("x") })]) ?? "") ||
     /alone|this sale/.test(sale([limit, hand(card, other), makeAta(), paid(63.75), note()]) ?? ""), "a card someone else authorises is refused");
}

// ---- instant buyback of one of Collector Crypt's OLDER cards: the shape of a real /buyback read on 2027-01-01 ----
{
  const TM = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"), ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  const RULES = new PublicKey("auth9SigNpDKz4sJJ1DfCTuZrZNSAgh9sFD3rboVmgg"), SYSVAR = new PublicKey("Sysvar1nstructions1111111111111111111111111");
  const k = () => Keypair.generate().publicKey;
  const card = k(), other = k(), vault = k(), myTok = k(), theirTok = k(), md = k(), ed = k(), rec1 = k(), rec2 = k(), ruleSet = k();
  const hand = (o: { mint?: PublicKey; from?: PublicKey; auth?: PublicKey; payer?: PublicKey; tok?: PublicKey; data?: number[] } = {}) => new TransactionInstruction({ programId: TM, data: Buffer.from(o.data ?? [49, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]), keys: [
    key(o.tok ?? myTok, true), key(o.from ?? me, false), key(theirTok, true), key(vault, false), key(o.mint ?? card, false), key(md, true), key(ed, false), key(rec1, true), key(rec2, true),
    key(o.auth ?? me, false, true), key(o.payer ?? CC, true, true), key(SystemProgram.programId, false), key(SYSVAR, false), key(TOKEN, false), key(ATA, false), key(RULES, false), key(ruleSet, false)] });
  const makeAta = () => new TransactionInstruction({ programId: ATA, data: Buffer.from([1]), keys: [key(CC, true, true), key(myUsdc, true), key(me, false), key(USDC, false), key(SystemProgram.programId, false), key(TOKEN, false)] });
  const paid = (usd: number) => createTransferCheckedInstruction(ccUsdc, USDC, myUsdc, CC, BigInt(Math.round(usd * 1e6)), 6);
  const close = (account = myTok, to = CC, auth = me) => new TransactionInstruction({ programId: TOKEN, data: Buffer.from([9]), keys: [key(account, true), key(to, true), key(auth, false, true)] });
  const note = new TransactionInstruction({ programId: MEMO, keys: [], data: Buffer.from("cc-9:buyback") });
  const limit = ComputeBudgetProgram.setComputeUnitLimit({ units: 250_000 }), fee = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000 });
  const sale = (ixs: TransactionInstruction[], want = 45.05) => checkBuyback(parseTx(build(ixs).serialize()), me.toBase58(), card.toBase58(), Math.round(want * 1e6), "cc-9");
  ok(sale([limit, hand(), fee, makeAta(), paid(45.05), close(), note]) === null, "a real-shaped buyback of an older card passes");
  ok(sale([limit, hand(), fee, makeAta(), paid(45.05), note]) === null, "and without the closing of the emptied account");
  ok(/less than/.test(sale([limit, hand(), makeAta(), paid(45.04), close(), note]) ?? ""), "an older card: being paid less than the price shown is refused");
  ok(/different card/.test(sale([limit, hand({ mint: other }), makeAta(), paid(45.05), note]) ?? ""), "an older card: a different card is refused");
  ok(/more than one card/.test(sale([limit, hand(), hand(), makeAta(), paid(45.05), note]) ?? ""), "an older card: two moves are refused");
  ok(/different card/.test(sale([limit, hand(), hand({ mint: other, tok: k() }), makeAta(), paid(45.05), note]) ?? ""), "an older card: a second card riding along is refused");
  ok(/pay for an account/.test(sale([limit, hand({ payer: me }), makeAta(), paid(45.05), note]) ?? ""), "an older card: the player paying for the buyer's account is refused");
  ok(/other than hand over/.test(sale([limit, hand({ data: [49, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0] }), makeAta(), paid(45.05), note]) ?? ""), "any other Token Metadata instruction is refused");
  ok(/other than hand over/.test(sale([limit, hand({ data: [44, 0] }), makeAta(), paid(45.05), note]) ?? ""), "a Token Metadata delegate (someone else allowed to move the card) is refused");
  ok(/more than sell/.test(sale([limit, hand(), makeAta(), paid(45.05), close(myUsdc), note]) ?? ""), "closing the player's USDC account is refused");
  ok(/more than sell/.test(sale([limit, hand(), makeAta(), paid(45.05), close(k()), note]) ?? ""), "closing any other account of the player's is refused");
  ok(/more than sell/.test(sale([limit, makeAta(), paid(45.05), close(), note]) ?? "") , "closing an account with no card sold is refused");
  ok(/more than sell/.test(sale([limit, hand(), makeAta(), paid(45.05), createSetAuthorityInstruction(myUsdc, me, AuthorityType.AccountOwner, CC), note]) ?? ""), "an older card: handing an account's ownership over is refused");
}

console.log(`ccguard: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
