// The $PLAY launch watcher's reading of a transaction (playlaunch.ts). No network.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-launch-"));
process.env.PP_DATA_DIR = dir;
const L = await import("./playlaunch.js");
const { base58 } = await import("@pn/shared");
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const addr = () => base58(new Uint8Array(crypto.randomBytes(32)));
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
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

// A REAL Pump.fun launch, copied from the chain (2027-01-01, transaction vcZe3DuA…): everything above is
// made up here, and a wrong Pump.fun address in the watcher passed all of it.
{
  const real = {"version":1,"meta":{"err":null,"innerInstructions":[]},"transaction":{"message":{"header":{"numReadonlySignedAccounts":0,"numReadonlyUnsignedAccounts":16,"numRequiredSignatures":2},"accountKeys":["Hk8mn3XJC2jVgpiujj8epHptva1Jf8woxjWp5LSQ8jX1","6icxaSWkxHujw8CoweWyPJxDse6P2E599e4TVoUJpump","KfHbT5Jrr5SV3CDkQVCLiSNWyVv5DmuVaCzbAHrzMFQ","MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e","dL3BTG3mYWnpuCdKbF1orUn3mqy5Qs13p7oXV5oKzoH","4vieeGHPYPG2MmyPRcYjdiDmmhN3ww7hsFNap8pVN3Ey","5YxQFdt3Tr9zJLvkFccqXVUwhdTWJQc1fFg2YPbxvxeD","926ZFh1trCWCZveu6z2dEx2Tn1phPB6g8KXoESqEssLS","9mBALzp6PJMA7PCS6jUzuQ2Es9MGpXyk7d6i3B2ua8Bk","BwWK17cbHxwWBKZkUYvzxLcNQ1YVyaFezduWbtm2de6s","C93K8DX4YsABYJtHX9awzgZW3LWzBqBVezEbbLJH4yet","CX28Dr8f2QfxB8B28HXAprZNpneugxPNjK3sGXsz2NVj","Cdi3hUQWa6F8AExPYo44WXFcx1SUCSsXR7cYbbtHJan3","CvT7HbLR5wpTrBBpQAprpv6H6QztqBz5H4bs3gwpAwyp","DUgeQg2da2fRawSATjQ4LE3kWXRKH6BkxjZgRpegSzT1","GesfTA3X2arioaHp8bbKdjG9vJtskViWACZoYvxp4twS","GnaxszHucy9GRGLFvtUrnwHS74Mr57kZC4rKmc1UgYsg","H6r2m6tPakxbYp8yQoAfSRuy9ccHEP8kZ5iHZrrMWQYj","HTZh9JECRCxL4kbEByp1N62kyeDZz1o5a8Gq8KiD1GJ4","HWhLMx9vQDeBZ82H3BRhNNHZnamxVwMxUGocoAsZ7J3K","HYV4uHaskhdofoTJYGypHnZggQuf6DN6zCz7vwp3cpv6","HjQjngTDqoHE6aaGhUqfz9aQ7WZcBRjy5xB8PScLSr8i","11111111111111111111111111111111","13ec7XdrjF3h3YcqBTFDSReRcUFwbCnJaAQspM4j6DDJ","6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P","So11111111111111111111111111111111111111112","TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM","TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA","TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb","pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ","4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf","8Wf5TiAheLUqBrKXeYg2JtAFFMWtKdG2BSFgqUcPVwTt","ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL","Ce6TQqeHC9p8KetsN6JsjHK7UTZk7nasjjnr7XxXp9F1","F1F6u37S55Uvs6x5gYnGTS5X8J6ixEm941PSv9RQikkN","HYZppEDQLSgeA1eohfa4pRSVW8mVCS8LG8r998a7EuC8","Hq2wp8uJ9jCPsYgNHex8RtqdvMPfVGoYwjvF1ATiwn2Y","jitodontfront111111111111111111nopainnogain"],"instructions":[{"programIdIndex":22,"accounts":[0,19,35],"data":"3Bxs4h3j9tbV5DJP"},{"programIdIndex":22,"accounts":[0,2],"data":"3Bxs4R5XJvUpL3rP"},{"programIdIndex":24,"accounts":[1,26,4,16,30,0,22,28,32,3,23,9,17,20,33,24],"data":"528rt1uFaLEy53BpU2JscBsZZ7gYyg7KVPzJnGnLWEvDFQ3PExnhe3nhMQRXS435Dkxot19kJcvuY1XuRs9yTDwrSp33Mn2p7WMFE9SyM8Htybm5KTnf7MJG2JrrCyU3qeWkyVrruguiK5VtwGYUTBrRbYcD37nfBpeEptwBSnA61coVG7WhJN1nqYESLcvkXsUodW1D"},{"programIdIndex":32,"accounts":[0,18,0,1,22,28],"data":"2"},{"programIdIndex":24,"accounts":[30,1,25,28,27,32,15,10,6,21,4,16,7,0,18,8,14,13,34,36,12,11,31,29,22,33,24],"data":"HnQ14hy6fxG7YCKYRTK25EDsGuigDjXSn"},{"programIdIndex":22,"accounts":[0,5],"data":"3Bxs43ZMjSRQLs6o"}]}}};
  const got = L.candidatesIn(real, real.transaction.message.accountKeys[0]);
  ok(got.length === 1 && got[0].mint === "6icxaSWkxHujw8CoweWyPJxDse6P2E599e4TVoUJpump" && got[0].name === "makemerich" && got[0].symbol === "mmrich", "a real launch: the token, its name and its ticker");
}

ok(!!L.setLaunchWallet("not an address", "t").error, "a wallet that isn't an address is refused");
ok(!!L.setLaunchWallet(W, "t").ok && L.launchStatus().wallet === W && L.launchStatus().watching, "set: watching");
ok(JSON.parse(fs.readFileSync(path.join(dir, "play-launch.json"), "utf8")).wallet === W, "kept in the data directory, not in the code");
ok(!!L.setLaunchPaused(true).ok && !L.launchStatus().watching && L.launchStatus().paused && L.launchStatus().wallet === W, "paused: not watching, the wallet is kept");
{ let asked = 0; const f = globalThis.fetch; globalThis.fetch = (async () => { asked++; throw new Error("asked"); }) as any;
  await L.checkLaunch(); ok(asked === 0, "paused: a check asks the Solana connection nothing");
  ok(!!L.setLaunchPaused(false).ok && L.launchStatus().watching && !L.launchStatus().paused, "resumed: watching again");
  await L.checkLaunch(); ok(asked > 0, "resumed: a check asks again");
  globalThis.fetch = f; }
{ const f = path.join(dir, "play-launch.json"), before = JSON.parse(fs.readFileSync(f, "utf8"));
  fs.writeFileSync(f, JSON.stringify({ wallet: W, setAt: before.setAt, setBy: "t" })); fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));
  ok(!L.launchStatus().watching && L.launchStatus().paused && L.launchStatus().wallet === W, "a file from before the pause existed: paused, wallet kept"); }
ok(!!L.setLaunchWallet(W, "t").ok && L.launchStatus().watching, "Watch on a wallet starts it");
ok(!!L.setLaunchWallet("", "t").ok && !L.launchStatus().watching && !L.launchStatus().paused, "cleared: not watching");
ok(!!L.setLaunchPaused(false).error, "nothing to resume without a wallet");

// --- the whole way: the launch wallet creates PLAY, and the game takes it with sales OPEN (the owner, 2026-12-27)
{
  const T = await import("./playtoken.js");
  T.setPlayPaused(true); // a pause left over from a test must not survive the launch
  ok(!!L.setLaunchWallet(W, "t").ok && !T.playOn(), "before the launch: watching, no token set");
  const when = Math.ceil(Date.now() / 1000) + 5, asked: string[] = [];
  const answers: Record<string, unknown> = {
    getSignaturesForAddress: [{ signature: "sigLaunch", blockTime: when, err: null }],
    getTransaction: tx([W, MINT], data),
    getAccountInfo: { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: { type: "mint", info: { decimals: 6 } } } } },
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init: any) => {
    const q = JSON.parse(String(init?.body ?? "{}")), m = q.method as string; asked.push(m);
    if (m === "getTransaction") maxVersion = q.params[1].maxSupportedTransactionVersion;
    if (m === "getTransaction" && q.params[0] === "sigDust") return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, error: { code: -32015, message: "Transaction version (2) is not supported by the requesting client." } }) };
    return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result: answers[m] ?? null }) };
  }) as any;
  // Anyone can send the wallet something in a newer transaction format. One that can't be read at all
  // comes first here, and the launch behind it must still be found (2027-01-01).
  (answers.getSignaturesForAddress as any[]).push({ signature: "sigDust", blockTime: when - 1, err: null });
  let told = "", maxVersion = -1;
  L.onPlayLaunched((mint) => { told = mint; });
  // At first the new token can't be seen yet: the launch must be looked at again, not ticked off.
  const mintInfo = answers.getAccountInfo; answers.getAccountInfo = { value: null };
  await L.checkLaunch(); ok(!T.playOn() && L.launchStatus().watching, "the token isn't visible yet: still watching");
  answers.getAccountInfo = mintInfo;
  await L.checkLaunch();
  globalThis.fetch = realFetch;
  ok(T.playOn() && T.playCfg().mint === MINT, "the launch is found and set as the game's token");
  ok(maxVersion === 1, "transactions of version 1 are asked for too");
  ok(T.playCfg().paused === false, "sales are open from the first moment");
  ok(told === MINT, "the game room is told, so every player's shop switches");
  ok(L.launchStatus().found?.mint === MINT && !L.launchStatus().watching, "the watcher records it and stops");
  const n = asked.length; await L.checkLaunch(); ok(asked.length === n, "and asks nothing more afterwards");
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
