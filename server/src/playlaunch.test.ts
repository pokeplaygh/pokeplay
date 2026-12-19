// The $PLAY launch watcher's reading of a transaction (playlaunch.ts). No network.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-launch-"));
process.env.PP_DATA_DIR = dir;
const L = await import("./playlaunch.js");
const { base58 } = await import("@pn/shared");
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const addr = () => base58(new Uint8Array(crypto.randomBytes(32)));
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF1P";
const str = (s: string) => { const b = Buffer.from(s, "utf8"), n = Buffer.alloc(4); n.writeUInt32LE(b.length); return Buffer.concat([n, b]); };
const createData = (name: string, symbol: string, uri: string) => new Uint8Array(Buffer.concat([crypto.randomBytes(8), str(name), str(symbol), str(uri), crypto.randomBytes(32)]));

const made = L.readCreate(createData("PokePlay", "PLAY", "https://ipfs.io/ipfs/abc"));
ok(made?.name === "PokePlay" && made.symbol === "PLAY", "a create instruction gives the name and the ticker");
ok(L.readCreate(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 9])) === null, "a buy or sell is not a create");
ok(L.readCreate(createData("x", "y", "not a link")) === null, "three strings that aren't a name, ticker and link: not a create");

const W = addr(), MINT = addr(), OTHER = addr();
const tx = (signers: string[], ixData: Uint8Array | null, mintIdx = 1, err: unknown = null) => {
  const keys = [...signers, PUMP, addr()];
  return { meta: { err, innerInstructions: [] }, transaction: { message: { header: { numRequiredSignatures: signers.length }, accountKeys: keys,
    instructions: ixData ? [{ programIdIndex: signers.length, accounts: [mintIdx, 0], data: base58(ixData) }] : [] } } };
};
const data = createData("PokePlay", "PLAY", "https://x.y/z.json");
let c = L.candidatesIn(tx([W, MINT], data), W);
ok(c.length === 1 && c[0].mint === MINT && c[0].symbol === "PLAY" && c[0].name === "PokePlay", "the launch wallet's create: the new token and its ticker");
ok(L.candidatesIn(tx([OTHER, MINT], data), W).length === 0, "someone else's launch (the wallet didn't sign): nothing");
ok(L.candidatesIn(tx([W, MINT], data, 1, { InstructionError: [0, "Custom"] }), W).length === 0, "a failed transaction: nothing");
c = L.candidatesIn(tx([W], createData("PokePlay", "PLAY", "https://x.y/z.json"), 2), W);
ok(c.length === 0, "a create naming a token that didn't sign: nothing (a new token always signs its own creation)");
c = L.candidatesIn(tx([W, MINT], null), W);
ok(c.length === 1 && c[0].mint === MINT && c[0].symbol === "", "another signer with no create instruction: looked at, ticker to be read from the token itself");
ok(L.candidatesIn(tx([W], null), W).length === 0, "an ordinary payment by the wallet: nothing");

ok(!!L.setLaunchWallet("not an address", "t").error, "a wallet that isn't an address is refused");
ok(!!L.setLaunchWallet(W, "t").ok && L.launchStatus().wallet === W && L.launchStatus().watching, "set: watching");
ok(JSON.parse(fs.readFileSync(path.join(dir, "play-launch.json"), "utf8")).wallet === W, "kept in the data directory, not in the code");
ok(!!L.setLaunchWallet("", "t").ok && !L.launchStatus().watching, "cleared: not watching");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
