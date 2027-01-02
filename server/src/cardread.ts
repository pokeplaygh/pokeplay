// A Collector Crypt card as it is on Solana right now: whose it is, whether its owner can move it,
// and which of the two kinds it is (2027-01-01):
//   "core": a Metaplex Core asset; the card's own account says who owns it (shared cardswap.ts);
//   "pnft": one of the older cards, a token with a metadata account and a token record (shared
//           cardpnft.ts). Who owns it is not written on the card: it is in whichever wallet's token
//           account holds it, so the caller names the wallets it may be with (`maybe`).
// Every reader of cards in the game goes through here: the trade and wager tables when a card is
// put in (cardtrade.ts, cardwager.ts), and the escrow before a deposit and at every payout
// (cardescrow.ts). Read only: nothing here signs or sends.
import crypto from "node:crypto";
import { addressBytes, base58, readAsset, readPlugins, readMint, readTokenAccount, readMetadata, readTokenRecord, CC_COLLECTION, CORE_PROGRAM,
  CC_PNFT_COLLECTION, TM_PROGRAM, SPL_TOKEN, ATA_PROGRAM, PNFT_MAX_PER_TX, type PnftAccounts } from "@pn/shared";
import { rpc } from "./collectorcrypt.js";

export interface CardNow { owner: string; free: boolean; kind: "core" | "pnft"; ruleSet?: string }
export const OLD_CARDS_LIMIT = `Cards of Collector Crypt's older kind are large on Solana: one side can put in ${PNFT_MAX_PER_TX} of them and nothing else, or 1 of them with other cards. Take a card out first.`;
/** More than one transaction holds, with room left for what a wallet adds before it signs (Phantom's
 *  guard instructions)? Two of the older cards fill it by themselves (about 1080 of 1232 bytes). */
export function tooManyOld(cards: (CardNow | null)[]): boolean {
  const old = cards.filter((c) => c?.kind === "pnft").length;
  return old > PNFT_MAX_PER_TX || (old === PNFT_MAX_PER_TX && cards.length > PNFT_MAX_PER_TX);
}

// ── program-derived addresses, with no Solana library ─────────────────────────────────────────────
const P = 2n ** 255n - 19n;
const D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const SQRT_M1 = 19681161376707505956807079304988542015446066515923890162744021073123829784752n;
const mod = (a: bigint) => ((a % P) + P) % P;
function pow(b: bigint, e: bigint): bigint { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; }
/** Is this 32-byte value a point on the ed25519 curve (so: a possible wallet, not a derived address)? */
export function onCurve(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) return false;
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(bytes[i]);
  const sign = y >> 255n;
  y &= (1n << 255n) - 1n;
  if (y >= P) return false;
  const y2 = (y * y) % P, u = mod(y2 - 1n), v = mod(D * y2 + 1n);
  const v3 = (v * v * v) % P, v7 = (v3 * v3 * v) % P;
  let x = (u * v3 * pow(u * v7, (P - 5n) / 8n)) % P;
  const vx2 = (v * x * x) % P;
  if (vx2 === u) { /* x is the root */ } else if (vx2 === mod(-u)) x = (x * SQRT_M1) % P; else return false;
  return !(x === 0n && sign === 1n);
}
const derived = new Map<string, string>();
/** The address a program derives from these seeds (Solana's findProgramAddress). */
export function pda(seeds: (Uint8Array | string)[], program: string): string {
  const parts = seeds.map((s) => (typeof s === "string" ? addressBytes(s) ?? Buffer.from(s, "utf8") : s));
  const key = program + "|" + parts.map((p) => Buffer.from(p).toString("hex")).join("|");
  const hit = derived.get(key);
  if (hit) return hit;
  const prog = addressBytes(program);
  if (!prog) throw new Error("bad program address");
  for (let bump = 255; bump >= 0; bump--) {
    const h = crypto.createHash("sha256");
    for (const p of parts) h.update(p);
    h.update(Buffer.from([bump])); h.update(prog); h.update("ProgramDerivedAddress");
    const out = new Uint8Array(h.digest());
    if (!onCurve(out)) {
      const a = base58(out);
      if (derived.size > 20_000) derived.clear();
      derived.set(key, a);
      return a;
    }
  }
  throw new Error("no address could be derived");
}
// (Seeds that are words are passed as bytes, so a word that happens to read as an address is never mistaken for one.)
const word = (s: string) => new Uint8Array(Buffer.from(s, "utf8"));
export const tokenAccountOf = (wallet: string, mint: string) => pda([wallet, SPL_TOKEN, mint], ATA_PROGRAM);
export const metadataOf = (mint: string) => pda([word("metadata"), TM_PROGRAM, mint], TM_PROGRAM);
export const editionOf = (mint: string) => pda([word("metadata"), TM_PROGRAM, mint, word("edition")], TM_PROGRAM);
export const recordOf = (mint: string, tokenAccount: string) => pda([word("metadata"), TM_PROGRAM, mint, word("token_record"), tokenAccount], TM_PROGRAM);
/** Everything an older card's move from one wallet to another names. */
export function pnftAccounts(mint: string, from: string, to: string, ruleSet: string): PnftAccounts {
  const token = tokenAccountOf(from, mint), destToken = tokenAccountOf(to, mint);
  return { token, destToken, metadata: metadataOf(mint), edition: editionOf(mint), fromRecord: recordOf(mint, token), toRecord: recordOf(mint, destToken), ruleSet };
}

// ── reading ───────────────────────────────────────────────────────────────────────────────────────
const bytesOf = (acc: any): Uint8Array | null => (acc?.data?.[0] ? new Uint8Array(Buffer.from(acc.data[0], "base64")) : null);

/** Each card as it is now. Null: not a Collector Crypt card of either kind. An older card that is
 *  with none of the wallets in `maybe` comes back with owner "" (it is somewhere else). `slot`:
 *  how recent the look is (the older of its two reads). */
export async function readCards(items: { mint: string; maybe: string[] }[], slot?: { at: number }): Promise<(CardNow | null)[]> {
  if (!items.length) return [];
  const r = await rpc("getMultipleAccounts", [items.map((c) => c.mint), { encoding: "base64", commitment: "confirmed" }]);
  let seenAt = Number(r?.context?.slot) || 0;
  const out: (CardNow | null)[] = items.map(() => null);
  const old: { i: number; keys: string[] }[] = [];
  items.forEach((it, i) => {
    const acc = r?.value?.[i], data = bytesOf(acc);
    if (!acc || !data) return;
    if (acc.owner === CORE_PROGRAM) {
      const a = readAsset(data), plugins = readPlugins(data);
      if (!a || !plugins || a.collection !== CC_COLLECTION) return;
      const d = plugins.find((p) => p.type === 3);
      const free = !plugins.some((p) => p.type === 1) && !plugins.some((p) => p.type === 5 && p.frozen) && (!d || d.authority === "owner");
      out[i] = { owner: a.owner, free, kind: "core" };
    } else if (acc.owner === SPL_TOKEN) {
      const m = readMint(data);
      if (!m || m.supply !== 1n || m.decimals !== 0) return;
      const wallets = [...new Set(it.maybe.filter((w) => addressBytes(w)))].slice(0, 4);
      const keys = [metadataOf(it.mint)];
      for (const w of wallets) { const t = tokenAccountOf(w, it.mint); keys.push(t, recordOf(it.mint, t)); }
      old.push({ i, keys });
    }
  });
  if (old.length) {
    const all = old.flatMap((o) => o.keys);
    const got: any[] = [];
    for (let at = 0; at < all.length; at += 90) {
      const part = await rpc("getMultipleAccounts", [all.slice(at, at + 90), { encoding: "base64", commitment: "confirmed" }]);
      seenAt = Math.min(seenAt, Number(part?.context?.slot) || 0);
      got.push(...(part?.value ?? []));
    }
    let at = 0;
    for (const o of old) {
      const accs = got.slice(at, at + o.keys.length); at += o.keys.length;
      const it = items[o.i];
      const md = accs[0]?.owner === TM_PROGRAM ? bytesOf(accs[0]) : null, meta = md ? readMetadata(md) : null;
      if (!meta || meta.mint !== it.mint || meta.standard !== 4 || !meta.collection?.verified || meta.collection.key !== CC_PNFT_COLLECTION || !meta.ruleSet) continue;
      const card: CardNow = { owner: "", free: false, kind: "pnft", ruleSet: meta.ruleSet };
      for (let w = 0; 1 + w * 2 < accs.length; w++) {
        const ta = accs[1 + w * 2], rec = accs[2 + w * 2];
        const tok = ta?.owner === SPL_TOKEN ? readTokenAccount(bytesOf(ta) ?? new Uint8Array()) : null;
        if (!tok || tok.mint !== it.mint || tok.amount !== 1n) continue;
        const record = rec?.owner === TM_PROGRAM ? readTokenRecord(bytesOf(rec) ?? new Uint8Array()) : null;
        card.owner = tok.owner;
        card.free = !tok.delegated && !!record && record.state === 0 && !record.delegated;
        break;
      }
      out[o.i] = card;
    }
  }
  if (slot) slot.at = seenAt;
  return out;
}
