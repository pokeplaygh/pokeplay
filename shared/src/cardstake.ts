// Collector Crypt cards staked on a wager battle (2026-12-17).
//
// While the battle is on, the GAME HOLDS the staked cards: ONE transaction, signed by both
// trainers, moves every staked card from its owner to the game's REFEREE wallet. Nobody but the
// referee can touch them from then on, so a loser has no way to keep a card back.
// When the battle is over the server builds the SETTLE transaction for whoever has something to
// collect: the winner's brings the loser's cards and their own; after a draw each trainer's
// brings their own back. The trainer signs it as fee payer and the referee co-signs.
//
// This file has no Solana library: the transactions byte for byte, and the checks the browser runs
// before the wallet is asked. Tested in server/src/cardstake.test.ts; the Core rules it leans on
// were dry-run against Solana (tools/stakeprobe.mts).
import { base58, type WireTx } from "./ccguard";
import { addressBytes, CORE_PROGRAM, CC_COLLECTION } from "./cardswap";

const SYSTEM = "11111111111111111111111111111111";
/** Cards one trainer can stake. */
export const WAGER_MAX_CARDS = 3;
const MOVE = [14, 0];                                     // Core TransferV1, no compression proof

export interface RawMeta { key: string; signer?: boolean; writable?: boolean }
export interface RawIx { program: string; accounts: RawMeta[]; data: number[] }

/** A legacy transaction, signature slots empty. Accounts are ordered the way @solana/web3.js
 *  compiles them, so a wallet that rebuilds the transaction before signing gets the same bytes. */
export function buildRawTx(payer: string, blockhash: string, ixs: RawIx[]): Uint8Array {
  const metas = new Map<string, { signer: boolean; writable: boolean }>();
  const note = (key: string, signer: boolean, writable: boolean) => {
    const m = metas.get(key);
    if (m) { m.signer ||= signer; m.writable ||= writable; } else metas.set(key, { signer, writable });
  };
  note(payer, true, true);
  for (const ix of ixs) { for (const a of ix.accounts) note(a.key, !!a.signer, !!a.writable); note(ix.program, false, false); }
  const order = (x: string, y: string) => x.localeCompare(y, "en", { localeMatcher: "best fit", usage: "sort", sensitivity: "variant", ignorePunctuation: false, numeric: false, caseFirst: "lower" });
  const group = (signer: boolean, writable: boolean) => [...metas].filter(([k, m]) => k !== payer && m.signer === signer && m.writable === writable).map(([k]) => k).sort(order);
  const sw = group(true, true), sr = group(true, false), w = group(false, true), r = group(false, false);
  const keys = [payer, ...sw, ...sr, ...w, ...r];
  if (keys.length > 64) throw new Error("too many accounts");
  const at = (k: string) => keys.indexOf(k);
  const need = (s: string) => { const b = addressBytes(s); if (!b) throw new Error("bad address"); return b; };
  const out: number[] = [];
  const put = (b: ArrayLike<number>) => { for (let i = 0; i < b.length; i++) out.push(b[i]); };
  const short = (n: number) => { if (n < 0x80) out.push(n); else out.push((n & 0x7f) | 0x80, n >> 7); }; // compact-u16 (up to 16383)
  const signers = 1 + sw.length + sr.length;
  short(signers); put(new Uint8Array(64 * signers));
  out.push(signers, sr.length, r.length);
  short(keys.length); for (const k of keys) put(need(k));
  put(need(blockhash));
  short(ixs.length);
  for (const ix of ixs) {
    out.push(at(ix.program));
    short(ix.accounts.length); put(ix.accounts.map((a) => at(a.key)));
    short(ix.data.length); put(ix.data);
  }
  if (out.length > 1232) throw new Error("the transaction is too large");
  return new Uint8Array(out);
}

/** Core's TransferV1: asset, collection, payer, authority (the card's owner), new owner, system program, log wrapper (none). */
export const cardMoveIx = (asset: string, payer: string, authority: string, to: string): RawIx => ({
  program: CORE_PROGRAM, data: MOVE,
  accounts: [{ key: asset, writable: true }, { key: CC_COLLECTION }, { key: payer, signer: true, writable: true }, { key: authority, signer: true }, { key: to }, { key: SYSTEM }, { key: CORE_PROGRAM }],
});

function cardsOk(...lists: string[][]): void {
  const all = lists.flat();
  if (new Set(all).size !== all.length) throw new Error("a card is listed twice");
  for (const l of lists) if (l.length > WAGER_MAX_CARDS) throw new Error("too many cards");
  for (const c of all) if (!addressBytes(c)) throw new Error("bad card");
}

/** The STAKE: every card moves from its owner to the referee. `a` (the first signer) pays the network fee. */
export function buildStake(a: { wallet: string; cards: string[] }, b: { wallet: string; cards: string[] }, referee: string, blockhash: string): Uint8Array {
  cardsOk(a.cards, b.cards);
  if (!a.cards.length || !b.cards.length) throw new Error("both trainers stake at least one card");
  if (!addressBytes(referee) || a.wallet === b.wallet || referee === a.wallet || referee === b.wallet) throw new Error("bad wallets");
  const ixs: RawIx[] = [];
  for (const side of [a, b]) for (const c of side.cards) ixs.push(cardMoveIx(c, side.wallet, side.wallet, referee));
  return buildRawTx(a.wallet, blockhash, ixs);
}

/** The SETTLE: the referee hands `me` (fee payer) the cards in `take` (won) and `back` (their own). */
export function buildSettle(me: string, referee: string, blockhash: string, take: string[], back: string[]): Uint8Array {
  cardsOk(take, back);
  if (!take.length && !back.length) throw new Error("nothing to settle");
  if (me === referee || !addressBytes(referee)) throw new Error("bad wallets");
  return buildRawTx(me, blockhash, [...take, ...back].map((c) => cardMoveIx(c, me, referee, me)));
}

const same = (d: Uint8Array, want: number[]) => d.length === want.length && want.every((v, i) => d[i] === v);

/** Why the STAKE must not be signed, or null when it is exactly this wager: it moves `mine` (my
 *  cards) and `theirs` (the other signer's) to `referee`, and nothing else. */
export function checkStake(tx: WireTx, me: string, referee: string, mine: string[], theirs: string[]): string | null {
  if (tx.lookups) return "it uses address tables";
  if (tx.numRequiredSignatures !== 2) return "it is not signed by exactly the two trainers";
  const signers = tx.keys.slice(0, 2);
  if (!signers.includes(me)) return "it isn't for your wallet";
  const other = signers[0] === me ? signers[1] : signers[0];
  if (!addressBytes(referee) || other === me || referee === me || referee === other) return "it is not signed by exactly the two trainers";
  if (!mine.length || !theirs.length || mine.length > WAGER_MAX_CARDS || theirs.length > WAGER_MAX_CARDS) return "it doesn't stake the cards you agreed on";
  if (tx.instructions.length !== mine.length + theirs.length) return "it doesn't stake the cards you agreed on";
  const seen = new Set<string>();
  for (const ix of tx.instructions) {
    if (tx.keys[ix.program] !== CORE_PROGRAM || ix.accounts.length !== 7 || !same(ix.data, MOVE)) return "it does more than stake cards";
    const [asset, coll, payer, authority, to, sys, log] = ix.accounts.map((i) => tx.keys[i]);
    if (coll !== CC_COLLECTION || sys !== SYSTEM || log !== CORE_PROGRAM || payer !== authority) return "it does more than stake cards";
    if (to !== referee) return "a card goes somewhere it should not";
    const list = authority === me ? mine : authority === other ? theirs : null;
    if (!list || !list.includes(asset)) return authority === me ? "it stakes a card you did not put up" : "it doesn't stake the cards you agreed on";
    if (seen.has(asset)) return "it does more than stake cards";
    seen.add(asset);
  }
  if (seen.size !== mine.length + theirs.length) return "it doesn't stake the cards you agreed on";
  return null;
}

/** Why the SETTLE must not be signed, or null when all it does is bring `take` and `back` to `me`
 *  from the referee (the only other signer). No card leaves `me`. */
export function checkSettle(tx: WireTx, me: string, take: string[], back: string[]): string | null {
  if (tx.lookups) return "it uses address tables";
  if (tx.numRequiredSignatures !== 2 || tx.keys[0] !== me) return "it isn't for your wallet";
  const referee = tx.keys[1];
  if (!referee || referee === me) return "it isn't for your wallet";
  const cards = [...take, ...back];
  if (!cards.length) return "there is nothing to collect";
  if (new Set(cards).size !== cards.length || tx.instructions.length !== cards.length) return "it doesn't match the wager";
  const seen = new Set<string>();
  for (const ix of tx.instructions) {
    if (tx.keys[ix.program] !== CORE_PROGRAM || ix.accounts.length !== 7 || !same(ix.data, MOVE)) return "it does more than settle the wager";
    const [asset, coll, payer, authority, to, sys, log] = ix.accounts.map((i) => tx.keys[i]);
    if (coll !== CC_COLLECTION || sys !== SYSTEM || log !== CORE_PROGRAM || payer !== me) return "it does more than settle the wager";
    if (authority !== referee || to !== me) return "a card goes somewhere it should not";
    if (!cards.includes(asset) || seen.has(asset)) return "it does more than settle the wager";
    seen.add(asset);
  }
  return seen.size === cards.length ? null : "it doesn't bring all the cards";
}

/** The Core plugins on an asset: each one's type (1 FreezeDelegate, 3 TransferDelegate,
 *  5 PermanentFreezeDelegate …), who holds it ("owner", "update", "none" or an address) and, for
 *  the two freezes, whether it is frozen. Null when the bytes are not a Core asset. */
export function readPlugins(data: Uint8Array): { type: number; authority: string; frozen?: boolean }[] | null {
  try {
    if (data.length < 42 || data[0] !== 1) return null;
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let at = 33;
    if (data[at] === 0) at += 1; else if (data[at] === 1 || data[at] === 2) at += 33; else return null;
    at += 4 + dv.getUint32(at, true);          // name
    at += 4 + dv.getUint32(at, true);          // uri
    at += data[at] === 1 ? 9 : 1;              // seq
    if (at >= data.length) return [];
    if (data[at] !== 3) return null;           // PluginHeaderV1
    let p = Number(dv.getBigUint64(at + 1, true));
    if (data[p] !== 4) return null;            // PluginRegistryV1
    const count = dv.getUint32(p + 1, true); p += 5;
    if (count > 40) return null;
    const out: { type: number; authority: string; frozen?: boolean }[] = [];
    for (let i = 0; i < count; i++) {
      const type = data[p++], a = data[p++];
      let authority = a === 0 ? "none" : a === 1 ? "owner" : a === 2 ? "update" : "";
      if (a === 3) { authority = base58(data.subarray(p, p + 32)); p += 32; } else if (a > 3) return null;
      const off = Number(dv.getBigUint64(p, true)); p += 8;
      if (off + 2 > data.length) return null;
      out.push({ type, authority, ...(type === 1 || type === 5 ? { frozen: data[off + 1] === 1 } : {}) });
    }
    return out;
  } catch { return null; }
}
