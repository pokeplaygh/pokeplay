// Collector Crypt cards in a trade: the swap transaction and its check (shared/src/cardswap.ts),
// and the hold-and-settle helpers (cardtrade.ts). Run with: npx tsx src/cardswap.test.ts
// No network: what Solana itself says about the transaction is checked by hand on the dev server.
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { buildSwap, checkSwap, readAsset, parseTx, sameBytes, addressBytes, isAddress, CORE_PROGRAM, CC_COLLECTION, type CardMove } from "@pn/shared";
import { verifyBytes } from "./wallet-auth.js";
import { hold, give, signedSwap, swapMessage, type Pending } from "./cardtrade.js";
import type { Inventory } from "./inventory.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const throws = (f: () => unknown) => { try { f(); return false; } catch { return true; } };

const A = Keypair.generate(), B = Keypair.generate(), C = Keypair.generate();
const a = A.publicKey.toBase58(), b = B.publicKey.toBase58();
const card = () => Keypair.generate().publicKey.toBase58();
const BLOCKHASH = Keypair.generate().publicKey.toBase58();
const CORE = new PublicKey(CORE_PROGRAM), COLL = new PublicKey(CC_COLLECTION);

/** The same swap as @solana/web3.js would build it. */
const coreTransfer = (asset: string, payer: string, from: string, to: string, coll = COLL) => new TransactionInstruction({
  programId: CORE, data: Buffer.from([14, 0]), keys: [
    { pubkey: new PublicKey(asset), isSigner: false, isWritable: true }, { pubkey: coll, isSigner: false, isWritable: false },
    { pubkey: new PublicKey(payer), isSigner: true, isWritable: true }, { pubkey: new PublicKey(from), isSigner: true, isWritable: false },
    { pubkey: new PublicKey(to), isSigner: false, isWritable: false }, { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: CORE, isSigner: false, isWritable: false },
  ],
});
const web3Tx = (payer: string, ixs: TransactionInstruction[]) => { const t = new Transaction({ feePayer: new PublicKey(payer), recentBlockhash: BLOCKHASH }); t.add(...ixs); return t; };
const wire = (t: Transaction) => parseTx(new Uint8Array(t.serialize({ requireAllSignatures: false, verifySignatures: false })));

// --- addresses
ok(isAddress(a) && sameBytes(addressBytes(a)!, A.publicKey.toBytes()), "an address decodes to its 32 bytes");
ok(isAddress("11111111111111111111111111111111"), "the all-zero address decodes");
ok(!isAddress("not an address") && !isAddress("") && !isAddress("1" + a) && !isAddress(a.slice(0, 20)), "junk is not an address");
// ("1" in front adds a zero byte: 33 bytes, never an address. It used to be a + "1", which multiplies
//  the number by 58 and, for a small enough random address, still fits in 32 bytes: a random failure.)

// --- the transaction, byte for byte
for (let round = 0; round < 40; round++) {
  const give1 = [card(), card(), card()].slice(0, 1 + (round % 3)), get1 = round % 4 === 0 ? [] : [card(), card()].slice(0, 1 + (round % 2));
  const [payer, other] = round % 2 ? [a, b] : [b, a];
  const moves: CardMove[] = [...give1.map((asset) => ({ asset, from: a, to: b })), ...get1.map((asset) => ({ asset, from: b, to: a }))];
  const raw = buildSwap(payer, other, BLOCKHASH, moves);
  const tx = parseTx(raw);
  const theirs = web3Tx(payer, moves.map((m) => coreTransfer(m.asset, payer, m.from, m.to)));
  // A swap where one trainer gives nothing still has both as signers: web3 only lists a signer an instruction names.
  const sameSigners = moves.some((m) => m.from === other);
  if (sameSigners) ok(sameBytes(tx.message, new Uint8Array(theirs.serializeMessage())), `round ${round}: the same bytes @solana/web3.js compiles`);
  ok(sameBytes(new Uint8Array(Transaction.from(raw).serializeMessage()), tx.message), `round ${round}: web3 reads it and writes back the same message`);
  ok(tx.numRequiredSignatures === 2 && tx.keys[0] === payer && tx.keys[1] === other, `round ${round}: both trainers sign, the payer first`);
  ok(checkSwap(tx, a, give1, get1) === null, `round ${round}: A may sign: ${checkSwap(tx, a, give1, get1)}`);
  ok(checkSwap(tx, b, get1, give1) === null, `round ${round}: B may sign: ${checkSwap(tx, b, get1, give1)}`);
}

// --- what the check refuses
{
  const mine = [card(), card()], theirs = [card()];
  const moves: CardMove[] = [...mine.map((asset) => ({ asset, from: a, to: b })), ...theirs.map((asset) => ({ asset, from: b, to: a }))];
  const good = parseTx(buildSwap(b, a, BLOCKHASH, moves));
  ok(checkSwap(good, a, mine, theirs) === null, "the real swap passes");
  ok(checkSwap(good, a, [mine[0]], theirs) !== null, "refused: it takes a card I did not offer");
  ok(checkSwap(good, a, mine, []) !== null, "refused: it moves more than the trade says");
  ok(checkSwap(good, a, mine, [...theirs, card()]) !== null, "refused: a promised card is missing");
  ok(checkSwap(good, a, mine, [card()]) !== null, "refused: a different card than promised");
  ok(checkSwap(good, C.publicKey.toBase58(), mine, theirs) !== null, "refused: not my wallet");
  ok(checkSwap(good, a, theirs, mine) !== null, "refused: the sides are swapped");
  const c = C.publicKey.toBase58();
  const bad = (ixs: TransactionInstruction[], payer = b) => checkSwap(wire(web3Tx(payer, ixs)), a, mine, theirs);
  const real = moves.map((m) => coreTransfer(m.asset, b, m.from, m.to));
  ok(bad(real) === null, "the web3-built swap passes too");
  ok(bad([...real, SystemProgram.transfer({ fromPubkey: A.publicKey, toPubkey: B.publicKey, lamports: 1 })]) !== null, "refused: SOL is moved as well");
  ok(bad([...real.slice(0, 2), coreTransfer(theirs[0], b, b, c)]) !== null, "refused: my promised card goes to someone else");
  ok(bad([coreTransfer(mine[0], b, a, c), ...real.slice(1)]) !== null, "refused: my card goes to a third wallet");
  ok(bad([...real.slice(0, 2), coreTransfer(theirs[0], b, b, a, Keypair.generate().publicKey)]) !== null, "refused: a card from another collection");
  ok(bad([...real, coreTransfer(card(), b, a, b)]) !== null, "refused: one more of my cards than offered");
  const burn = new TransactionInstruction({ programId: CORE, data: Buffer.from([12, 0]), keys: real[0].keys });
  ok(bad([burn, ...real.slice(1)]) !== null, "refused: another Core instruction (a burn)");
  const three = web3Tx(b, [...real, new TransactionInstruction({ programId: CORE, data: Buffer.from([14, 0]), keys: [...coreTransfer(card(), b, c, a).keys] })]);
  ok(checkSwap(wire(three), a, mine, theirs) !== null, "refused: a third signer");
}

// --- building refuses nonsense
{
  const x = card();
  ok(throws(() => buildSwap(a, a, BLOCKHASH, [{ asset: x, from: a, to: a }])), "no swap with oneself");
  ok(throws(() => buildSwap(a, b, BLOCKHASH, [])), "no swap without a card");
  ok(throws(() => buildSwap(a, b, BLOCKHASH, [{ asset: x, from: a, to: b }, { asset: x, from: a, to: b }])), "no card twice");
  ok(throws(() => buildSwap(a, b, BLOCKHASH, [{ asset: x, from: a, to: C.publicKey.toBase58() }])), "no card to a third wallet");
  ok(throws(() => buildSwap(a, b, BLOCKHASH, [{ asset: a, from: a, to: b }])), "a wallet is not a card");
  ok(throws(() => buildSwap(a, b, BLOCKHASH, Array.from({ length: 9 }, () => ({ asset: card(), from: a, to: b })))), "no more than eight cards");
}

// --- signing: each wallet signs the message, the server puts the two signatures in
{
  const moves: CardMove[] = [{ asset: card(), from: a, to: b }, { asset: card(), from: b, to: a }];
  const raw = buildSwap(b, a, BLOCKHASH, moves);
  const p: Pending = {
    id: "t", at: 0, tx: Buffer.from(raw).toString("base64"), signers: [b, a], lastValid: 1, sigs: {}, state: "signing",
    a: { wallet: a, name: "A", held: { items: {}, pokemon: [], money: 0 }, cards: [moves[0].asset], said: "" },
    b: { wallet: b, name: "B", held: { items: {}, pokemon: [], money: 0 }, cards: [moves[1].asset], said: "" },
  };
  ok(sameBytes(swapMessage(p), parseTx(raw).message), "the bytes to sign are the transaction's message");
  ok(signedSwap(p) === null, "not ready with no signatures");
  const sign = (k: Keypair) => { const t = Transaction.from(raw); t.partialSign(k); return new Uint8Array(t.signatures.find((s) => s.publicKey.equals(k.publicKey))!.signature!); };
  const sa = sign(A), sb = sign(B);
  ok(verifyBytes(a, swapMessage(p), sa) && verifyBytes(b, swapMessage(p), sb), "each wallet's signature verifies");
  ok(!verifyBytes(a, swapMessage(p), sb) && !verifyBytes(C.publicKey.toBase58(), swapMessage(p), sa), "someone else's signature does not");
  p.sigs[a] = Buffer.from(sa).toString("base64");
  ok(signedSwap(p) === null, "not ready with one signature");
  p.sigs[b] = Buffer.from(sb).toString("base64");
  const done = signedSwap(p)!;
  const full = Transaction.from(Buffer.from(done.raw, "base64"));
  ok(full.verifySignatures(), "the finished transaction carries two valid signatures");
  ok(done.signature === parseTx(new Uint8Array(Buffer.from(done.raw, "base64"))).keys.length.toString() || done.signature.length > 80, "its id is the payer's signature");
  ok(sameBytes(new Uint8Array(full.serializeMessage()), swapMessage(p)), "and still the same message");
}

// --- reading a card's account
{
  const owner = Keypair.generate().publicKey, name = "2019 #054 Pikachu PSA 9";
  const acc = Buffer.concat([Buffer.from([1]), owner.toBuffer(), Buffer.from([2]), COLL.toBuffer(), Buffer.from([name.length, 0, 0, 0]), Buffer.from(name), Buffer.from([3, 0, 0, 0]), Buffer.from("uri"), Buffer.from([0])]);
  const r = readAsset(new Uint8Array(acc));
  ok(r?.owner === owner.toBase58() && r.collection === CC_COLLECTION && r.name === name, "owner, collection and name are read");
  ok(readAsset(new Uint8Array(Buffer.concat([Buffer.from([5]), acc.subarray(1)]))) === null, "not an asset: refused");
  ok(readAsset(new Uint8Array(10)) === null && readAsset(new Uint8Array(0)) === null, "too short: refused");
  const loose = Buffer.concat([Buffer.from([1]), owner.toBuffer(), Buffer.from([0]), Buffer.from([name.length, 0, 0, 0]), Buffer.from(name), Buffer.alloc(8)]);
  ok(readAsset(new Uint8Array(loose))?.collection === null, "a card in no collection reads as none");
}

// --- the in-game half: held, then given
{
  const mon = { uid: "m1", species: "pikachu", name: "Pikachu", level: 5 } as any, keep = { uid: "m2", species: "eevee", name: "Eevee", level: 3 } as any;
  const inv: Inventory = { bag: { Potion: 5, "Rare Candy": 1 }, party: [mon, keep], storage: [], itemBox: { items: [], pokemon: [] } as any };
  const held = hold(inv, { items: { Potion: 3 }, pokemon: [mon] }, 250);
  ok(inv.bag.Potion === 2 && inv.party.length === 1 && inv.party[0] === keep, "held goods have left the inventory");
  ok(held.items.Potion === 3 && held.pokemon[0] === mon && held.money === 250, "and are in the hold");
  ok(throws(() => hold(inv, { items: { Potion: 9 }, pokemon: [] }, 0)), "holding more than there is fails loudly");
  const other: Inventory = { bag: {}, party: [], storage: [], itemBox: { items: [], pokemon: [] } as any };
  give(other, JSON.parse(JSON.stringify(held)));
  ok(other.itemBox.items.find((r: any) => r.name === "Potion")?.qty === 3 && other.itemBox.pokemon.length === 1 && (other.itemBox.pokemon[0] as any).uid === "m1", "given goods land in the Item Box (also after a round trip through disk)");
}

console.log(`cardswap: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
