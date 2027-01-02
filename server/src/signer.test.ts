// The signer (signer.ts) and the game's side of it (signclient.ts): the keys live with the signer,
// and it signs only what a payout or a burn looks like. A real socket, no network.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-signer-"));
const keys = path.join(dir, "keys"), data = path.join(dir, "data"), sock = path.join(dir, "s.sock");
fs.mkdirSync(keys); fs.mkdirSync(data);
process.env.PP_DATA_DIR = data;
const S = await import("@pn/shared");
const { startSigner, refusal } = await import("./signer.js");
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const addr = () => S.base58(new Uint8Array(crypto.randomBytes(32)));
const PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
const pubOf = (seed: Buffer) => S.base58(new Uint8Array(crypto.createPublicKey(crypto.createPrivateKey({ key: Buffer.concat([PKCS8, seed]), format: "der", type: "pkcs8" }) as any).export({ format: "der", type: "spki" }).subarray(-32)));
const refSeed = crypto.randomBytes(32), burnSeed = crypto.randomBytes(32);
const REF = pubOf(refSeed), BURN = pubOf(burnSeed);
fs.writeFileSync(path.join(keys, "wager-referee.key"), refSeed.toString("hex") + "\n");
fs.writeFileSync(path.join(keys, "play-burn.key"), JSON.stringify([...burnSeed]));
const BH = addr(), MINT = addr(), X = addr(), CARD = addr(), TOKEN = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", SYS = "11111111111111111111111111111111";
const wire = (payer: string, ixs: any[]) => S.parseTx(S.buildRawTx(payer, BH, ixs));

// --- what it will and won't sign ---
const payout = [S.computeLimitIx(120_000), S.computePriceIx(1000n), S.transferChecked(TOKEN, addr(), MINT, addr(), REF, 5n, 6), S.burnChecked(TOKEN, addr(), MINT, REF, 1n, 6), S.memoIx("PokePlay payout x")];
ok(refusal("referee", wire(REF, payout), REF) === null, "a $PLAY payout with its burn: signed");
ok(refusal("referee", S.parseTx(S.buildCardPayout(REF, BH, [{ card: CARD, to: X }], "m")), REF) === null, "a card payout: signed");
ok(refusal("burn", wire(BURN, [S.createAtaIdempotent(BURN, addr(), BURN, MINT, TOKEN)]), BURN) === null, "opening its own token account: signed");
ok(refusal("referee", wire(REF, [S.createAtaIdempotent(REF, addr(), X, MINT, TOKEN)]), REF) !== null, "paying to open someone else's token account: refused");
ok(refusal("referee", wire(REF, [S.computeLimitIx(400_000), S.computePriceIx(50_000n), ...payout.slice(2)]), REF) === null, "the game's own fee settings: signed");
ok(refusal("referee", wire(REF, [S.computePriceIx(5_000_000_000n), ...payout.slice(2)]), REF) !== null, "a fee price that would burn the wallet's SOL: refused");
ok(refusal("referee", wire(REF, [S.computeLimitIx(1_400_000), ...payout.slice(2)]), REF) !== null, "an oversized unit limit: refused");
ok(refusal("burn", wire(BURN, [S.burnChecked(TOKEN, addr(), MINT, BURN, 9n, 6)]), BURN) === null, "the burn wallet burning: signed");
ok(refusal("burn", wire(BURN, [S.transferChecked(TOKEN, addr(), MINT, addr(), BURN, 9n, 6)]), BURN) !== null, "the burn wallet sending tokens anywhere: refused");
const sol = { program: SYS, accounts: [{ key: REF, signer: true, writable: true }, { key: X, writable: true }], data: [2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0] };
ok(refusal("referee", wire(REF, [sol]), REF) !== null, "sending the wallet's SOL away: refused");
ok(refusal("referee", wire(REF, [...payout, sol]), REF) !== null, "a payout with a SOL transfer slipped in: refused");
ok(refusal("referee", wire(REF, [{ program: TOKEN, accounts: [{ key: addr(), writable: true }, { key: REF, signer: true }], data: [6, 2, 1, ...S.addressBytes(X)!] }]), REF) !== null, "handing a token account to someone else (SetAuthority): refused");
ok(refusal("referee", wire(REF, [{ program: TOKEN, accounts: [{ key: addr(), writable: true }, { key: X }, { key: REF, signer: true }], data: [4, 1, 0, 0, 0, 0, 0, 0, 0] }]), REF) !== null, "approving a delegate: refused");
ok(refusal("referee", wire(REF, [S.transferChecked(TOKEN, addr(), MINT, addr(), X, 5n, 6)]), REF) !== null, "a transfer some other wallet authorises: refused");
const plugin = { program: S.CORE_PROGRAM, accounts: [{ key: CARD, writable: true }, { key: S.CC_COLLECTION, writable: true }, { key: REF, signer: true, writable: true }, { key: REF, signer: true }, { key: SYS }, { key: S.CORE_PROGRAM }], data: [8, 3, 3, ...S.addressBytes(X)!] };
ok(refusal("referee", wire(REF, [plugin]), REF) !== null, "giving someone else control of a held card: refused");
ok(refusal("burn", S.parseTx(S.buildCardPayout(BURN, BH, [{ card: CARD, to: X }], "m")), BURN) !== null, "the burn wallet moving a card: refused");
ok(refusal("referee", wire(X, payout), REF) !== null, "a transaction some other wallet pays for: refused");
ok(refusal("referee", S.parseTx(S.buildStake({ wallet: REF, cards: [CARD] }, { wallet: X, cards: [addr()] }, addr(), BH)), REF) !== null, "a transaction with two signers: refused");

// --- over the socket, as the game does it ---
const server = startSigner(sock, keys);
await new Promise((r) => server.once("listening", r));
process.env.PP_SIGNER_SOCKET = sock;
const C = await import("./signclient.js");
await C.signerReady();
ok(C.signerAddress("referee") === REF && C.signerAddress("burn") === BURN, "the game learns both wallets' addresses from the signer");
const W = await import("./cardwager.js");
ok(W.refereeAddress() === REF, "the game's referee address is the signer's");
ok(!fs.existsSync(path.join(data, "wager-referee.key")), "and the game made no key file of its own");
const tx = S.buildRawTx(REF, BH, payout);
const sig = await W.refereeSignTx(tx);
const pub = crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(S.addressBytes(REF)!)]), format: "der", type: "spki" });
ok(sig.length === 64 && crypto.verify(null, Buffer.from(tx.subarray(65)), pub, Buffer.from(sig)), "a payout comes back signed by the referee wallet, and the signature is valid");
let refused = "";
try { await W.refereeSignTx(S.buildRawTx(REF, BH, [sol])); } catch (e) { refused = String((e as Error).message); }
ok(/refused/.test(refused), "the game asking for a SOL transfer gets a refusal, not a signature");
let threw = false; try { W.refereeSignBytes(new Uint8Array(32)); } catch { threw = true; }
ok(threw, "no raw-bytes signing in signer mode");
const P = await import("./playtoken.js");
ok(P.burnKey().state === "wrong wallet" && !P.burnKey().key, "a signer whose burn key is not the burn wallet's: reported, never used");
server.close();
let down = ""; try { await W.refereeSignTx(tx); } catch (e) { down = String((e as Error).message); }
ok(/can't be reached|did not answer/.test(down), "the signer being down is an error the payout code retries, not a crash");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
