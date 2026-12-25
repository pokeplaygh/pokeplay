// The $PLAY launch watcher (the owner, 2026-12-19): "build a watcher that automatically does all this
// when I launch my token".
//
// The owner launches $PLAY on Pump.fun from one wallet. Until a token is set (playtoken.ts), this
// watches that wallet; the moment it creates a token whose ticker is PLAY, the game sets that token
// as $PLAY by itself: exactly what Dev Panel → 🪙 $PLAY → "set the mint" does by hand.
//
//   - The launch wallet is NOT in the code (knowing it before the launch lets strangers buy first):
//     it lives in the data directory (play-launch.json), set from the Dev Panel by the admin.
//   - Only a transaction that wallet SIGNED counts, so nobody else can make the game take their token.
//   - The ticker must be PLAY, read from the Pump.fun create instruction or from the token's own
//     metadata. Anything else that wallet makes is noted and left alone.
//   - It never changes a token that is already set, and stops for good once it has set one.
//   - It sets the token with sales PAUSED (2026-12-23): nothing takes a player's $PLAY until the owner
//     has tried one purchase (an admin can buy while paused) and pressed Resume in the Dev Panel.
import fs from "node:fs";
import path from "node:path";

import { rpc } from "./collectorcrypt.js";
import { playOn, setPlayMint, setPlayPaused } from "./playtoken.js";

const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF1P";
const TICKER = "PLAY";
const POLL_MS = 15_000;
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface Launch { wallet: string; setAt?: number; setBy?: string; found?: { mint: string; name: string; sig: string; at: number } }
const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "play-launch.json");
let state: Launch | null = null, fileTime = -1;
/** Read again whenever the file changes on disk (it can be put there by hand as well). */
function load(): Launch {
  let t = 0;
  try { t = fs.statSync(FILE()).mtimeMs; } catch { t = 0; }
  if (state && t === fileTime) return state;
  fileTime = t;
  try { const r = JSON.parse(fs.readFileSync(FILE(), "utf8")); state = { wallet: typeof r?.wallet === "string" && ADDRESS.test(r.wallet) ? r.wallet : "", setAt: r?.setAt, setBy: r?.setBy, found: r?.found }; }
  catch { state = { wallet: "" }; }
  return state!;
}
function save() {
  const f = FILE();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + ".tmp", JSON.stringify(state ?? { wallet: "" }), { mode: 0o600 }); // (what is in memory: never read back first)
  fs.renameSync(f + ".tmp", f);
  try { fileTime = fs.statSync(f).mtimeMs; } catch { /* read again next time */ }
}
/** Admin: the wallet $PLAY will be launched from ("" stops watching). */
export function setLaunchWallet(wallet: string, by: string): { ok?: boolean; error?: string } {
  wallet = wallet.trim();
  if (wallet && !ADDRESS.test(wallet)) return { error: "That isn't a wallet address." };
  state = { wallet, setAt: Date.now(), setBy: by };
  try { save(); } catch { return { error: "It couldn't be saved." }; }
  seen.clear(); lastError = ""; lastNote = "";
  return { ok: true };
}

/** The PLAY Wallet for the website's Token page (tokeninfo.ts): the wallet $PLAY is launched from.
 *  Shown before the launch too: the owner's decision (2026-12-23), knowing that it lets people watch
 *  the wallet for the token (see the top). Empty while no launch wallet is set. */
export function launchWalletPublic(): string { return load().wallet; }

// ── reading a transaction ─────────────────────────────────────────────────────────────────────────
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58d(s: string): Uint8Array | null {
  let n = 0n;
  for (const ch of s) { const i = B58.indexOf(ch); if (i < 0) return null; n = n * 58n + BigInt(i); }
  const out: number[] = [];
  while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const ch of s) { if (ch !== "1") break; out.unshift(0); }
  return new Uint8Array(out);
}
/** Pump.fun's create instruction: 8 bytes, then three strings (name, ticker, link). Null: not one. */
export function readCreate(data: Uint8Array): { name: string; symbol: string; uri: string } | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 8;
  const str = (max: number): string | null => {
    if (at + 4 > data.length) return null;
    const len = view.getUint32(at, true); at += 4;
    if (len > max || at + len > data.length) return null;
    const s = new TextDecoder("utf-8", { fatal: false }).decode(data.subarray(at, at + len)); at += len;
    return s;
  };
  const name = str(64), symbol = name == null ? null : str(24), uri = symbol == null ? null : str(300);
  if (name == null || symbol == null || uri == null || !name || !symbol || !/^(https?:|ipfs:|ar:)/i.test(uri)) return null;
  return { name, symbol, uri };
}
export interface Candidate { mint: string; name: string; symbol: string }
/** The tokens a transaction (getTransaction, encoding "json") may have created, if `wallet` signed it:
 *  every other signer is a possible new token; a Pump.fun create instruction names it and its ticker. */
export function candidatesIn(tx: any, wallet: string): Candidate[] {
  const msg = tx?.transaction?.message;
  if (!msg || tx?.meta?.err) return [];
  const keys: string[] = [...(msg.accountKeys ?? []), ...(tx.meta?.loadedAddresses?.writable ?? []), ...(tx.meta?.loadedAddresses?.readonly ?? [])];
  const signers = keys.slice(0, Number(msg.header?.numRequiredSignatures) || 0);
  if (!signers.includes(wallet)) return [];
  const out = new Map<string, Candidate>();
  for (const s of signers) if (s !== wallet) out.set(s, { mint: s, name: "", symbol: "" });
  const ixs: any[] = [...(msg.instructions ?? []), ...(tx.meta?.innerInstructions ?? []).flatMap((x: any) => x.instructions ?? [])];
  for (const ix of ixs) {
    if (keys[ix.programIdIndex] !== PUMP_PROGRAM) continue;
    const data = typeof ix.data === "string" ? b58d(ix.data) : null, made = data ? readCreate(data) : null;
    const mint = keys[(ix.accounts ?? [])[0]];
    if (made && mint && signers.includes(mint) && mint !== wallet) out.set(mint, { mint, name: made.name, symbol: made.symbol });
  }
  return [...out.values()];
}
/** A token's own ticker and name, where it carries them (Token-2022 metadata). */
async function ownMetadata(mint: string): Promise<{ isMint: boolean; name: string; symbol: string }> {
  const v = (await rpc("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }]))?.value;
  if (v?.data?.parsed?.type !== "mint") return { isMint: false, name: "", symbol: "" };
  const md = (v.data.parsed.info?.extensions ?? []).find((e: any) => e?.extension === "tokenMetadata")?.state;
  return { isMint: true, name: String(md?.name ?? ""), symbol: String(md?.symbol ?? "") };
}
const isTicker = (s: string) => s.trim().replace(/^\$/, "").toUpperCase() === TICKER;

// ── the watcher ───────────────────────────────────────────────────────────────────────────────────
const seen = new Set<string>();
let lastError = "", lastNote = "", lastCheck = 0, checking = false;
let launched: (mint: string, name: string) => void = () => {};
/** Told when the watcher has set the token (the game room tells every player's page). */
export function onPlayLaunched(fn: typeof launched) { launched = fn; }

export async function checkLaunch(): Promise<void> {
  const c = load();
  if (!c.wallet || c.found || playOn() || checking) return;
  checking = true;
  try {
    const sigs: any[] = (await rpc("getSignaturesForAddress", [c.wallet, { limit: 200, commitment: "confirmed" }])) ?? [];
    lastCheck = Date.now(); lastError = "";
    for (const s of [...sigs].reverse()) { // oldest first
      if (!s?.signature || seen.has(s.signature)) continue;
      if (s.err) { seen.add(s.signature); continue; }
      // Only what the wallet did AFTER it was given to the watcher: an older token of its (a test launch) is never taken.
      if (c.setAt && Number(s.blockTime) > 0 && Number(s.blockTime) * 1000 < c.setAt) { seen.add(s.signature); continue; }
      const tx = await rpc("getTransaction", [s.signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
      if (!tx) continue; // not readable yet: looked at again next time
      for (const cand of candidatesIn(tx, c.wallet)) {
        const own = await ownMetadata(cand.mint);
        if (!own.isMint) continue;
        const symbol = cand.symbol || own.symbol, name = cand.name || own.name;
        if (!isTicker(symbol)) { lastNote = `the launch wallet made a token called "${name}" (${symbol || "no ticker"}): not ${TICKER}, left alone`; console.log(`[launch] ${lastNote} (${cand.mint})`); continue; }
        const r = await setPlayMint(cand.mint, "launch watcher");
        if (!r.ok) throw new Error(`found ${cand.mint} but could not set it: ${r.error}`); // tried again next time
        setPlayPaused(true); // straight after, with nothing in between: no player's purchase can slip through
        c.found = { mint: cand.mint, name, sig: s.signature, at: Date.now() };
        try { save(); } catch { /* the token is set either way */ }
        console.log(`[launch] $PLAY launched: ${cand.mint} ("${name}", ${symbol}) in ${s.signature}. It is set as the game's token, with sales paused until the owner resumes them.`);
        try { launched(cand.mint, name); } catch { /* a notice only */ }
        return;
      }
      seen.add(s.signature);
    }
  } catch (e) {
    lastError = String((e as Error)?.message ?? e).slice(0, 200);
    console.warn(`[launch] ${lastError}`);
  } finally { checking = false; }
}
let started = false;
export function startLaunchWatcher() {
  if (started) return;
  started = true;
  setInterval(() => void checkLaunch(), POLL_MS).unref?.();
}
/** For the admin's Dev Panel. */
export function launchStatus(): { wallet: string; watching: boolean; found: Launch["found"] | null; lastCheck: number; lastError: string; note: string } {
  const c = load();
  return { wallet: c.wallet, watching: !!c.wallet && !c.found && !playOn(), found: c.found ?? null, lastCheck, lastError, note: lastNote };
}

