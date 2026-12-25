// Collector Crypt packs: the server's side of the orange-and-blue menu button.
//
// A player opens a real Collector Crypt gacha pack with the wallet they logged in with, paying in
// USDC on Solana, exactly as Collector Crypt's own site does. The card is minted to THEIR wallet by
// Collector Crypt. We never hold the money or the card, and the server never signs anything.
//
// The flow is the one the Robinhood gacha used (~/backup/.../slabs/backend/src/cc/client.ts),
// minus the bridge and the custody, because here the buyer is already on Solana:
//
//   1. generatePack  the server asks CC for a purchase transaction for this player's wallet.
//                    CC builds it (a memo plus a USDC transfer) and co-signs it with its gacha
//                    authority, so it cannot be built anywhere else.
//   2. sign          the browser checks the transaction (ccpacks.ts) and the player approves it in
//                    their own wallet.
//   3. submit        the signed transaction goes back to CC (submitTransaction).
//   4. reveal        openPack(memo) is asked until CC answers with the card (it answers
//                    WAITING_FOR_WEBHOOK while it works), then /vrf/verify gives the card's details.
//
// Gifts (Collector Crypt's own "Gift Packs", read from their site 2026-12-17) work the same way:
//   generateGift     CC builds a USDC payment from the GIVER's wallet, marked "<memo>:gift", and
//                    ties it to the friend's wallet on its side. Once paid, the packs wait in the
//                    friend's Collector Crypt account ("purchasedPacks").
//   opening one      generatePurchasedPack gives a one-time code; the owner proves the wallet is
//                    theirs by signing a transaction that moves nothing (0 SOL to themselves, the
//                    code as its memo); usePurchasedPack answers with a memo, and the reveal is the
//                    same as a bought pack's. Nothing is paid.
//
// Demo packs never touch money: the server rolls a tier by the machine's published odds and shows
// a real card from that machine's pool, the same way the Robinhood gacha's demo did.
//
// Turbo is never asked for: it sells a Common back to CC on the player's behalf.

import fs from "node:fs";
import path from "node:path";
import { SOLANA_RPC } from "./vault.js";
import { checkPurchase, checkGift, checkChallenge, checkBuyback, isAddress, parseTx, sameBytes, CC_AUTHORITY } from "@pn/shared";
import { verifyBytes } from "./wallet-auth.js";

const API = process.env.PP_CC_API || "https://gacha.collectorcrypt.com/api";
/** Partner key, if we get one. CC does not enforce it today, but may at any time. */
const API_KEY = process.env.PP_CC_API_KEY || "";
/** Our referral code with Collector Crypt, sent as their `referrer` cookie. */
const REFERRAL = process.env.PP_CC_REFERRAL ?? "feb3eyqud1on";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export type Tier = "common" | "uncommon" | "rare" | "epic";
export const TIERS: Tier[] = ["common", "uncommon", "rare", "epic"];

export interface CcMachine {
  id: string;
  /** Collector Crypt's own name ("Elite Pokémon Gacha Pack"). */
  name: string;
  /** Our category: pokemon, onepiece, anime, dragonball, lorcana, riftbound, sports, watches, other. */
  cat: string;
  price: number; // whole USDC
  odds: Partial<Record<Tier, number>>;
  ranges: Partial<Record<Tier, { start: number; end: number }>>;
  stock: number;
  low: boolean;
  /** CC's instant buyback, % of insured value. */
  buyback: number;
}

export interface CcCard {
  mint: string;
  name: string;
  grade: string | null;
  year: string | null;
  category: string | null;
  value: number; // insured value, whole USD
  tier: Tier;
  front: string | null;
  back: string | null;
  frontFb: string | null;
  backFb: string | null;
  /** The Card Details view: grading, vault and population, only what CC actually sent. */
  info?: CcInfo;
}

export interface CcInfo {
  company: string | null; cert: string | null; gradeText: string | null;
  pop: number | null; totalPop: number | null; parallel: string | null;
  vault: string | null; vaultId: string | null; location: string | null; fullName: string | null;
}

// ---------------------------------------------------------------- talking to CC

function headers(): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json" };
  if (API_KEY) h["x-api-key"] = API_KEY;
  // /r/<code> links set `refcode` (checked 2026-12-16); older /referral/<code> links set `referrer`.
  if (REFERRAL) h["cookie"] = `refcode=${REFERRAL}; referrer=${REFERRAL}`;
  return h;
}

class CcError extends Error {
  constructor(message: string, readonly status = 0, readonly details?: string) { super(message); }
}

async function cc<T>(p: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const r = await fetch(API + p, {
    method: init.method ?? "GET",
    headers: headers(),
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    redirect: "follow",
    signal: AbortSignal.timeout(init.timeoutMs ?? 20_000),
  });
  let body: any = null;
  try { body = await r.json(); } catch { body = null; }
  if (!r.ok) {
    const details = typeof body?.details === "string" ? body.details : typeof body?.error === "string" ? body.error : "";
    throw new CcError(`Collector Crypt answered ${r.status}${details ? `: ${details}` : ""}`, r.status, details);
  }
  return body as T;
}

/** A refusal, in words a player can act on. */
function playerMessage(e: unknown): string {
  const d = e instanceof CcError ? e.details ?? "" : "";
  if (d === "Machine is empty") return "This machine is out of cards right now. Try again later.";
  if (d === "No purchased packs available") return "You have no packs of this kind waiting.";
  if (d === "Machine is low") return "This machine is low on cards right now. Try another pack, or try again later.";
  if (d === "Machine is off balance") return "This machine is restocking. Try again in a minute.";
  if (e instanceof CcError && e.status === 503) return "Collector Crypt is busy opening packs. Try again in a moment.";
  if (e instanceof CcError && (e.status === 401 || e.status === 403)) return "Collector Crypt isn't accepting packs from PokePlay right now.";
  if (e instanceof CcError && e.status >= 400 && e.status < 500 && d) return d;
  return "Couldn't reach Collector Crypt. Try again in a moment.";
}

// ---------------------------------------------------------------- machines

/** Our category for a machine. CC's ids are `<set>_<price>`, and the set says what is inside. */
export function categoryOf(id: string): string {
  const set = id.split("_")[0].toLowerCase();
  if (/^(pokemon|e10|pikachu|charizard)/.test(set)) return "pokemon";
  if (set === "onepiece") return "onepiece";
  if (set === "anime") return "anime";
  if (set === "dragonball") return "dragonball";
  if (set === "lorcana") return "lorcana";
  if (set === "riftbound") return "riftbound";
  if (/^(sports|basketball|baseball|football|soccer)$/.test(set)) return "sports";
  if (/watch/.test(set)) return "watches";
  return "other";
}

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);

let machinesCache: { at: number; list: CcMachine[] } | null = null;
let machinesInflight: Promise<CcMachine[]> | null = null;

/** Every PUBLIC Pokémon machine, all price ranges (CC's own flag: the others are private or partner pools). Cached 60 s. */
export async function listMachines(): Promise<CcMachine[]> {
  if (machinesCache && Date.now() - machinesCache.at < 60_000) return machinesCache.list;
  if (machinesInflight) return machinesInflight;
  machinesInflight = (async () => {
    try {
      const body = await cc<any>("/machines");
      const raw: any[] = Array.isArray(body) ? body : body?.machines ?? [];
      const list: CcMachine[] = raw
        .filter((m) => m && m.public === true && typeof m.code === "string" && num(m.price) > 0 && categoryOf(m.code) === "pokemon")
        .map((m) => {
          const stockBy = (m.stock ?? {}) as Record<string, number>;
          const stock = Object.values(stockBy).reduce((a, b) => a + num(b), 0);
          const odds: CcMachine["odds"] = {}, ranges: CcMachine["ranges"] = {};
          for (const t of TIERS) {
            if (typeof m.odds?.[t] === "number") odds[t] = m.odds[t];
            const r = m.tierRanges?.[t];
            if (r && typeof r.start === "number" && typeof r.end === "number") ranges[t] = { start: r.start, end: r.end };
          }
          return {
            id: m.code, name: String(m.name ?? m.code), cat: categoryOf(m.code), price: num(m.price),
            odds, ranges, stock,
            // CC refuses normal opens once the commons run down to its threshold.
            low: typeof stockBy.common === "number" && typeof m.lowThreshold === "number" && stockBy.common <= m.lowThreshold,
            buyback: num(m.instantBuyback),
          };
        })
        .sort((a, b) => a.cat.localeCompare(b.cat) || a.price - b.price || a.id.localeCompare(b.id));
      machinesCache = { at: Date.now(), list };
      return list;
    } finally { machinesInflight = null; }
  })();
  return machinesInflight;
}

async function machine(id: string): Promise<CcMachine | undefined> {
  return (await listMachines()).find((m) => m.id === id);
}

// ---------------------------------------------------------------- cards

const attr = (n: any, trait: string): string | null => {
  const a = (n?.attributes ?? n?.content?.metadata?.attributes ?? []).find((x: any) => String(x?.trait_type ?? "").toLowerCase() === trait.toLowerCase());
  const v = a?.value;
  return v === undefined || v === null || String(v).trim() === "" ? null : String(v);
};

/** Collector Crypt's scans are full size (megabytes): show them through Helius's resizing CDN. */
function sized(uri: unknown, width: number): string | null {
  if (typeof uri !== "string" || !/^https:\/\//.test(uri)) return null;
  if (uri.startsWith("https://cdn.helius-rpc.com/")) return uri;
  return `https://cdn.helius-rpc.com/cdn-cgi/image/width=${width},quality=80,format=auto/${uri}`;
}
const httpsOrNull = (u: unknown): string | null => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);

function tierOf(value: number, m: CcMachine | undefined, rarity?: unknown): Tier {
  const r = String(rarity ?? "").toLowerCase();
  if ((TIERS as string[]).includes(r)) return r as Tier;
  for (const t of ["epic", "rare", "uncommon"] as Tier[]) {
    const band = m?.ranges[t];
    if (band && value >= band.start) return t;
  }
  return "common";
}

/** A card from CC's pool feed (getNfts) or its VRF verifier, in one shape. */
function toCard(n: any, m: CcMachine | undefined, width = 700): CcCard {
  const files: any[] = n?.content?.files ?? n?.nftMetadata?.content?.files ?? [];
  const value = Number(n?.insured_value ?? attr(n, "Insured Value") ?? n?.content?.metadata?.insuredValue ?? 0) || 0;
  const company = attr(n, "Grading Company");
  const grade = attr(n, "The Grade");
  const cardName = attr(n, "Card Name");
  const fullName = String(n?.description ?? n?.content?.metadata?.json_name ?? n?.name ?? n?.content?.metadata?.name ?? "Graded card");
  return {
    mint: String(n?.nft_address ?? n?.id ?? ""),
    name: cardName ?? fullName,
    grade: grade ? (company && !grade.toUpperCase().includes(company.toUpperCase()) ? `${company} ${grade}` : grade) : company,
    year: n?.cardYear ? String(n.cardYear) : attr(n, "Year") ?? /\b(19|20)\d{2}\b/.exec(fullName)?.[0] ?? null,
    category: attr(n, "Category"),
    value,
    tier: tierOf(value, m, n?.rarity),
    front: sized(files[0]?.uri, width) ?? httpsOrNull(n?.image),
    back: sized(files[1]?.uri, width) ?? httpsOrNull(n?.image),
    frontFb: httpsOrNull(files[0]?.cc_cdn) ?? httpsOrNull(n?.image),
    backFb: httpsOrNull(files[1]?.cc_cdn) ?? httpsOrNull(n?.image),
    info: {
      company, cert: attr(n, "Grading ID"), gradeText: grade,
      pop: typeof n?.gradePopulation === "number" ? n.gradePopulation : null,
      totalPop: typeof n?.totalPopulation === "number" ? n.totalPopulation : null,
      parallel: typeof n?.parallel === "string" && n.parallel.trim() ? n.parallel.trim().slice(0, 80) : null,
      vault: attr(n, "Vault"), vaultId: attr(n, "Vault ID"), location: attr(n, "Location"),
      fullName: fullName !== (cardName ?? fullName) ? fullName.slice(0, 200) : null,
    },
  };
}

export const POOL_PAGE = 12;
const poolCache = new Map<string, { at: number; cards: CcCard[]; hasMore: boolean; next: string }>();

/** One page of a machine's pool, dearest first (CC sorts it). Cached 5 minutes. */
export async function pool(id: string, page: number): Promise<{ cards: CcCard[]; hasMore: boolean; error?: string }> {
  const m = await machine(id).catch(() => undefined);
  if (!m) return { cards: [], hasMore: false, error: "Unknown pack." };
  // CC pages with a cursor now (page numbers past 1 answer 410 Gone, seen 2026-12-16): page p is
  // read with page p-1's cursor, so pages are only ever asked for in order. 20 pages is plenty.
  const p = Math.max(1, Math.min(20, Math.floor(page) || 1));
  const hit = poolCache.get(`${id}:${p}`);
  if (hit && Date.now() - hit.at < 300_000) return { cards: hit.cards, hasMore: hit.hasMore };
  const prev = p > 1 ? poolCache.get(`${id}:${p - 1}`) : undefined;
  if (p > 1 && (!prev || !prev.next)) return { cards: [], hasMore: false };
  try {
    const q = p > 1 ? `&cursor=${encodeURIComponent(prev!.next)}` : "&page=1";
    const body = await cc<any>(`/getNfts?code=${encodeURIComponent(id)}&limit=${POOL_PAGE}${q}`);
    const cards = (Array.isArray(body?.nfts) ? body.nfts : []).slice(0, POOL_PAGE).map((n: any) => toCard(n, m, 320)).sort((a: CcCard, b: CcCard) => b.value - a.value);
    const next = typeof body?.nextCursor === "string" ? body.nextCursor : "";
    const out = { at: Date.now(), cards, hasMore: !!body?.hasMore && !!next && p < 20, next };
    if (poolCache.size > 400) poolCache.clear();
    poolCache.set(`${id}:${p}`, out);
    return { cards: out.cards, hasMore: out.hasMore };
  } catch (e) { return { cards: [], hasMore: false, error: playerMessage(e) }; }
}

// ---------------------------------------------------------------- demo

const demoCache = new Map<string, { at: number; nfts: any[] }>();

function rollTier(m: CcMachine): Tier {
  const r = Math.random();
  let acc = 0;
  for (const t of TIERS) { acc += m.odds[t] ?? 0; if (r <= acc) return t; }
  return "common";
}

/** A demo pull: a tier rolled by the machine's published odds, shown with a real card from the
 *  machine's pool in that tier. Nothing is bought, nothing is minted, nothing is recorded. */
export async function demoPull(id: string): Promise<{ card?: CcCard; error?: string }> {
  const m = await machine(id).catch(() => undefined);
  if (!m) return { error: "Unknown pack." };
  // The tier is rolled HERE by the machine's published odds, then a card of exactly that tier is
  // shown (CC's getNfts filters by rarity). Before 2026-12-16 the card came from the pool's first
  // page, which is all Epics, so every demo looked like a 1% pull.
  const tier = rollTier(m);
  const cached = demoCache.get(`${id}:${tier}`);
  let nfts: any[] = cached && Date.now() - cached.at < 300_000 ? cached.nfts : [];
  if (!nfts.length) {
    try {
      const body = await cc<any>(`/getNfts?code=${encodeURIComponent(id)}&rarity=${tier}&page=1&limit=40`);
      nfts = (Array.isArray(body?.nfts) ? body.nfts : []).filter((n: any) => String(n?.rarity ?? "").toLowerCase() === tier);
      if (demoCache.size > 200) demoCache.clear();
      if (nfts.length) demoCache.set(`${id}:${tier}`, { at: Date.now(), nfts });
    } catch { return { error: "Couldn't reach Collector Crypt. Try again in a moment." }; }
  }
  if (!nfts.length) return { error: "This pack has no cards to show right now. Try another." };
  const card = toCard(nfts[Math.floor(Math.random() * nfts.length)], m);
  return { card: { ...card, tier } };
}

// ---------------------------------------------------------------- rate limits

/** Per player, per message: every one of these ends in a call to CC or to the Solana RPC, so a
 *  script spamming them must not be able to get our server (and its referral) blocked by CC, or burn
 *  RPC credits. Generous for a human: the window polls the balance every 10 s. */
const LIMITS: Record<string, [number, number]> = {
  machines: [12, 60_000], pool: [40, 60_000], demo: [10, 60_000], wallet: [20, 60_000], buy: [8, 60_000], submit: [8, 60_000], history: [12, 60_000],
  gift: [6, 60_000], giftsubmit: [6, 60_000], owned: [20, 60_000], use: [8, 60_000], usesubmit: [8, 60_000],
  market: [40, 60_000], collection: [20, 60_000], activity: [12, 60_000], tradecard: [20, 60_000],
  sellquote: [40, 60_000], sell: [8, 60_000], sellsubmit: [8, 60_000],
};
const hits = new Map<string, number[]>();
export function ccAllow(who: string, kind: string): boolean {
  const lim = LIMITS[kind];
  if (!lim || !who) return false;
  const now = Date.now();
  const key = `${who}:${kind}`;
  const list = (hits.get(key) ?? []).filter((t) => now - t < lim[1]);
  if (list.length >= lim[0]) { hits.set(key, list); return false; }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 20_000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > 120_000) hits.delete(k);
  return true;
}

// ---------------------------------------------------------------- the wallet

export async function rpc(method: string, params: unknown[]): Promise<any> {
  const r = await fetch(SOLANA_RPC, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(12_000),
  });
  const j: any = await r.json();
  if (j.error) throw new Error(j.error.message || "RPC error");
  return j.result;
}

const balCache = new Map<string, { at: number; usdc: number; sol: number }>();
/** The wallet's USDC and SOL, read live from Solana. Cached 8 s, so the shop's 10-second poll stays cheap. */
export async function walletBalances(wallet: string, fresh = false): Promise<{ usdc?: number; sol?: number; error?: string }> {
  if (!wallet) return { error: "Log in with your wallet to open packs." };
  const hit = balCache.get(wallet);
  // A forced refresh (after a pack) still reuses a read from the last 3 s.
  if (hit && Date.now() - hit.at < (fresh ? 3_000 : 8_000)) return { usdc: hit.usdc, sol: hit.sol };
  try {
    const [toks, lam] = await Promise.all([
      rpc("getTokenAccountsByOwner", [wallet, { mint: USDC_MINT }, { encoding: "jsonParsed", commitment: "confirmed" }]),
      rpc("getBalance", [wallet, { commitment: "confirmed" }]),
    ]);
    const usdc = (toks?.value ?? []).reduce((a: number, t: any) => a + (Number(t?.account?.data?.parsed?.info?.tokenAmount?.uiAmount) || 0), 0);
    const out = { at: Date.now(), usdc, sol: (Number(lam?.value) || 0) / 1e9 };
    if (balCache.size > 5000) balCache.clear();
    balCache.set(wallet, out);
    return { usdc: out.usdc, sol: out.sol };
  } catch { return { error: "Couldn't read your wallet balance right now." }; }
}

// ---------------------------------------------------------------- buying

/** `message` is the exact transaction CC built: only that, signed by this wallet, is ever forwarded. */
interface Pending { wallet: string; machine: string; price: number; at: number; message: Uint8Array; submitted?: boolean }
/** Packs CC has built a transaction for, by memo. A memo is only ever opened by the wallet it was
 *  built for. Forgotten after 10 minutes if never submitted (CC's transaction expires long before). */
const pending = new Map<string, Pending>();
/** One pack at a time per wallet, and a short pause between asks, so a stuck button can't spam CC. */
const lastAsk = new Map<string, number>();
const busy = new Set<string>();

function sweep() {
  const now = Date.now();
  for (const [memo, p] of pending) if (!p.submitted && now - p.at > 10 * 60_000) pending.delete(memo);
}

/** Off where purchases are off (staging, dev), unless PP_CC_REAL=1 lets packs through (the dev server). */
const paymentsOff = () => process.env.PP_PAYMENTS_OFF === "1" && process.env.PP_CC_REAL !== "1";

/** Step 1: CC builds and co-signs the purchase for this wallet. Costs nothing until it's signed. */
export async function startPurchase(wallet: string, id: string): Promise<{ memo?: string; tx?: string; price?: number; error?: string }> {
  if (!wallet) return { error: "Log in with your wallet to open packs." };
  if (paymentsOff()) return { error: "Packs can't be bought on this test server. Try a demo pack!" };
  if (busy.has(wallet)) return { error: "Your last pack is still opening." };
  const last = lastAsk.get(wallet) ?? 0;
  if (Date.now() - last < 4_000) return { error: "One moment…" };
  lastAsk.set(wallet, Date.now());
  sweep();
  const m = await machine(id).catch(() => undefined);
  if (!m) return { error: "That pack isn't available." };
  if (m.stock <= 0) return { error: "This machine is restocking." };
  try {
    const body = await cc<{ memo?: string; transaction?: string }>("/generatePack", {
      method: "POST", body: { playerAddress: wallet, packType: id, turbo: false },
    });
    if (typeof body?.memo !== "string" || typeof body?.transaction !== "string" || body.memo.length > 200) return { error: "Collector Crypt didn't send a pack. Try again." };
    // The same check the browser runs, here first: a transaction that is anything but this pack's
    // USDC payment from this wallet never reaches the player.
    let tx;
    try { tx = parseTx(Buffer.from(body.transaction, "base64")); } catch { return { error: "Collector Crypt sent a payment this game can't read. Nothing was charged." }; }
    const bad = checkPurchase(tx, wallet, m.price);
    if (bad) {
      console.error(`[cc] refused a generatePack transaction for ${id}: ${bad}`);
      return { error: `This payment wasn't sent to your wallet, because ${bad}. Nothing was charged.` };
    }
    if (pending.size > 5000) sweep();
    pending.set(body.memo, { wallet, machine: id, price: m.price, at: Date.now(), message: tx.message });
    return { memo: body.memo, tx: body.transaction, price: m.price };
  } catch (e) { return { error: playerMessage(e) }; }
}

/** Step 4, shared by a bought pack and an owned one: ask CC until the card exists, then read its
 *  details. From here the pack is spent (paid for, or taken from the player's waiting packs), so a
 *  failure to read the card never means the card is lost. */
async function reveal(
  wallet: string, machineId: string, memo: string, signature: string, price: number, stage: (s: "opening" | "revealing") => void, owned = false,
): Promise<{ card?: CcCard; machine?: string; signature?: string; error?: string; paid?: boolean }> {
    const p = { machine: machineId, price };
    const tag = owned ? { owned: true } : {};
    stage("opening");
    const m = await machine(p.machine).catch(() => undefined);

    // CC answers WAITING_FOR_WEBHOOK while it opens. Real reveals take ~8-20 s; give it two minutes.
    let mint = "";
    for (let i = 0; i < 40 && !mint; i++) {
      try {
        const r = await cc<any>("/openPack", { method: "POST", body: { memo } });
        if (r?.code === "TURBO_MODE_BUYBACK") return { paid: true, signature, error: "Collector Crypt sold this card back automatically. The USDC is in your wallet." };
        if (r?.nft_address) mint = String(r.nft_address);
      } catch { /* keep asking: the pack is paid for */ }
      if (!mint) await new Promise((res) => setTimeout(res, 3_000));
    }
    if (!mint) {
      log({ wallet, machine: p.machine, machineName: m?.name ?? null, memo, signature, price: p.price, mint: null, ...tag });
      return { paid: true, signature, error: `Your pack is ${owned ? "used" : "paid for"} and Collector Crypt is still opening it. The card will arrive in your wallet; you can check it with this code: ${memo}` };
    }
    stage("revealing");
    let card: CcCard = { mint, name: "Your card", grade: null, year: null, category: null, value: 0, tier: "common", front: null, back: null, frontFb: null, backFb: null };
    try {
      const v = await cc<any>(`/vrf/verify?memo=${encodeURIComponent(memo)}`);
      card = { ...toCard({ ...(v?.nftMetadata ?? {}), ...(v?.nftMetadata?.content?.metadata ?? {}), nft_address: v?.nftAddress ?? mint,
        content: v?.nftMetadata?.content }, m), mint };
    } catch { /* the card is in the wallet either way */ }
    log({ wallet, machine: p.machine, machineName: m?.name ?? null, memo, signature, price: p.price, mint, name: card.name, value: card.value, tier: card.tier, front: card.front, ...tag });
    return { card, machine: p.machine, signature, paid: true };
}

/** Steps 3 and 4: hand the signed transaction to CC, then wait for the card. `stage` reports
 *  progress so the reveal can move on. The pack is PAID once CC accepts the transaction: from then
 *  on a failure to read the card does not mean the card is lost (it is in the wallet). */
export async function finishPurchase(
  wallet: string, memo: string, signedTx: string, stage: (s: "opening" | "revealing") => void,
): Promise<{ card?: CcCard; machine?: string; signature?: string; error?: string; paid?: boolean }> {
  const p = pending.get(memo);
  if (!p || p.wallet !== wallet) return { error: "That pack has expired. Open it again." };
  if (p.submitted) return { error: "That pack is already opening." };
  if (typeof signedTx !== "string" || signedTx.length < 100 || signedTx.length > 4000) return { error: "That transaction isn't valid." };
  // Only the exact transaction CC built for this memo, with a valid signature from this wallet, is
  // forwarded: the server never relays anything else to CC in a player's name.
  let signed;
  try { signed = parseTx(Buffer.from(signedTx, "base64")); } catch { return { error: "That transaction isn't valid." }; }
  if (!sameBytes(signed.message, p.message)) return { error: "That isn't the pack Collector Crypt prepared. Open it again." };
  const slot = signed.keys.slice(0, signed.numRequiredSignatures).indexOf(wallet);
  if (slot < 0 || !verifyBytes(wallet, signed.message, signed.signatures[slot])) return { error: "Your wallet's approval didn't check out. Nothing was charged." };
  if (busy.has(wallet)) return { error: "Your last pack is still opening." };
  busy.add(wallet);
  try {
    let signature = "";
    try {
      const r = await cc<{ success?: boolean; signature?: string }>("/submitTransaction", {
        method: "POST", body: { signedTransaction: signedTx }, timeoutMs: 45_000,
      });
      // `success` is read, not assumed: a 200 with success:false means nothing was bought.
      if (!r?.success || !r.signature) return { error: "The payment didn't go through, so nothing was charged. Try again." };
      signature = r.signature;
    } catch (e) {
      // Recorded: a timeout here can still mean CC took the payment, so a moderator can look it up.
      log({ wallet, machine: p.machine, memo, price: p.price, mint: null, submitError: String((e as Error)?.message ?? e).slice(0, 200) });
      return { error: `${playerMessage(e)} If your wallet shows the payment, contact a moderator with this code: ${memo}` };
    }
    p.submitted = true;
    return await reveal(wallet, p.machine, memo, signature, p.price, stage);
  } finally {
    busy.delete(wallet);
    pending.delete(memo);
  }
}

// ---------------------------------------------------------------- instant buyback

// Collector Crypt buys a card straight back for a share of its insured value (the machine's
// "instant buyback", 85% when this was written), for a few days after the pack was opened. Read
// from a real /buyback on 2026-12-17: ONE transaction, built and co-signed by Collector Crypt, in
// which the card leaves the player's wallet and the USDC arrives in it. Neither can happen without
// the other, the player pays no fee, and nothing moves until their own wallet signs. The server
// never signs and never holds the card or the money.

/** What Collector Crypt will pay for this card right now, if anything. */
export async function sellQuote(wallet: string, mint: string): Promise<{ available?: boolean; amount?: number; until?: string; error?: string }> {
  if (!wallet) return { error: "Log in with your wallet to sell a card back." };
  if (!isAddress(mint)) return { error: "That card can't be read." };
  if (paymentsOff()) return { available: false };
  try {
    const r = await cc<{ available?: boolean; amount?: number; buybackExpiresAt?: string }>(
      `/buyback/available?wallet=${encodeURIComponent(wallet)}&nft=${encodeURIComponent(mint)}`);
    const units = Number(r?.amount);
    if (!r?.available || !(units > 0)) return { available: false };
    return { available: true, amount: units / 1e6, until: typeof r.buybackExpiresAt === "string" ? r.buybackExpiresAt.slice(0, 40) : undefined };
  } catch (e) { return { error: playerMessage(e) }; }
}

interface Selling { wallet: string; mint: string; units: number; at: number; message: Uint8Array; submitted?: boolean }
/** Sales Collector Crypt has built a transaction for, by memo; forgotten after 10 minutes. */
const selling = new Map<string, Selling>();
const sellBusy = new Set<string>();

/** Step 1: Collector Crypt builds and co-signs the sale. Nothing moves until the player signs. */
export async function startSell(wallet: string, mint: string): Promise<{ memo?: string; tx?: string; amount?: number; error?: string }> {
  if (!wallet) return { error: "Log in with your wallet to sell a card back." };
  if (!isAddress(mint)) return { error: "That card can't be read." };
  if (paymentsOff()) return { error: "Cards can't be sold on this test server." };
  if (sellBusy.has(wallet)) return { error: "Your last sale is still going through." };
  const now = Date.now();
  for (const [memo, p] of selling) if (!p.submitted && now - p.at > 10 * 60_000) selling.delete(memo);
  try {
    // The price is asked for separately and the transaction is held to it: a sale that would pay
    // less than the quote Collector Crypt just gave is never sent to the player.
    const q = await cc<{ available?: boolean; amount?: number }>(`/buyback/available?wallet=${encodeURIComponent(wallet)}&nft=${encodeURIComponent(mint)}`);
    const units = Number(q?.amount);
    if (!q?.available || !(units > 0)) return { error: "Collector Crypt isn't buying this card back any more." };
    const body = await cc<{ success?: boolean; serializedTransaction?: string; refundAmount?: number; memo?: string }>("/buyback", {
      method: "POST", body: { playerAddress: wallet, nftAddress: mint },
    });
    if (!body?.success || typeof body.serializedTransaction !== "string" || typeof body.memo !== "string" || body.memo.length > 200) return { error: "Collector Crypt didn't prepare the sale. Nothing was sold." };
    let tx;
    try { tx = parseTx(Buffer.from(body.serializedTransaction, "base64")); } catch { return { error: "Collector Crypt sent a sale this game can't read. Nothing was sold." }; }
    const bad = checkBuyback(tx, wallet, mint, units, body.memo);
    if (bad) {
      console.error(`[cc] refused a buyback transaction: ${bad}`);
      return { error: `This sale wasn't sent to your wallet, because ${bad}. Nothing was sold.` };
    }
    selling.set(body.memo, { wallet, mint, units, at: now, message: tx.message });
    return { memo: body.memo, tx: body.serializedTransaction, amount: units / 1e6 };
  } catch (e) { return { error: playerMessage(e) }; }
}

/** Step 2: the signed sale goes to Collector Crypt. Only the exact transaction it built for this
 *  memo, with a valid signature from this wallet, is forwarded. */
/** Cards sold back in the last while. Collector Crypt's own list keeps showing a card for some
 *  time after it is sold, so ours leaves these out (withoutSold). */
const soldCards = new Map<string, number>();
const SOLD_KEEP_MS = 24 * 3600_000;
let soldSeeded = false;
export function withoutSold<T extends { cards: { mint: string }[]; total: number }>(page: T): T {
  const cut = Date.now() - SOLD_KEEP_MS;
  if (!soldSeeded) { // after a restart: the sales on record from the last day
    soldSeeded = true;
    try {
      for (const line of fs.readFileSync(path.join(DATA_DIR, "cc-buybacks.jsonl"), "utf8").split("\n").slice(-500)) {
        if (!line) continue;
        const e = JSON.parse(line), at = Date.parse(e.at);
        if (typeof e.mint === "string" && e.signature && at > cut && !soldCards.has(e.mint)) soldCards.set(e.mint, at);
      }
    } catch { /* no sales yet */ }
  }
  for (const [m, at] of soldCards) if (at < cut) soldCards.delete(m);
  if (!soldCards.size) return page;
  const cards = page.cards.filter((c) => !soldCards.has(c.mint));
  return cards.length === page.cards.length ? page : { ...page, cards, total: Math.max(0, page.total - (page.cards.length - cards.length)) };
}
export async function finishSell(wallet: string, memo: string, signedTx: string): Promise<{ ok?: boolean; amount?: number; signature?: string; mint?: string; error?: string; unsure?: boolean }> {
  const p = selling.get(memo);
  if (!p || p.wallet !== wallet) return { error: "That sale has expired. Start it again." };
  if (p.submitted) return { error: "That sale is already going through." };
  if (typeof signedTx !== "string" || signedTx.length < 100 || signedTx.length > 4000) return { error: "That transaction isn't valid." };
  let signed;
  try { signed = parseTx(Buffer.from(signedTx, "base64")); } catch { return { error: "That transaction isn't valid." }; }
  if (!sameBytes(signed.message, p.message)) return { error: "That isn't the sale Collector Crypt prepared. Start it again." };
  const slot = signed.keys.slice(0, signed.numRequiredSignatures).indexOf(wallet);
  if (slot < 0 || !verifyBytes(wallet, signed.message, signed.signatures[slot])) return { error: "Your wallet's approval didn't check out. Nothing was sold." };
  if (sellBusy.has(wallet)) return { error: "Your last sale is still going through." };
  sellBusy.add(wallet);
  p.submitted = true;
  const amount = p.units / 1e6;
  try {
    const r = await cc<{ success?: boolean; signature?: string }>("/submitTransaction", {
      method: "POST", body: { signedTransaction: signedTx }, timeoutMs: 45_000,
    });
    if (!r?.success || !r.signature) return { error: "The sale didn't go through, so your card is still yours. Try again." };
    logSale({ wallet, mint: p.mint, memo, amount, signature: r.signature });
    soldCards.set(p.mint, Date.now());
    return { ok: true, amount, signature: r.signature, mint: p.mint };
  } catch (e) {
    // A timeout can still mean the sale happened: say so, and keep a record a moderator can look up.
    logSale({ wallet, mint: p.mint, memo, amount, submitError: String((e as Error)?.message ?? e).slice(0, 200) });
    return { unsure: true, error: `${playerMessage(e)} Check your wallet: if the card is gone, the USDC has arrived.` };
  } finally {
    sellBusy.delete(wallet);
    selling.delete(memo);
  }
}

function logSale(entry: Record<string, unknown>) {
  try { fs.appendFileSync(path.join(DATA_DIR, "cc-buybacks.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n"); }
  catch (e) { console.error("[cc] could not record a buyback", e); }
}

// ---------------------------------------------------------------- gifting

/** The most packs in one gift (Collector Crypt's own limit is 20). */
export const GIFT_MAX = 20;
const SOL_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface PendingGift { wallet: string; to: string; toName: string; machine: string; machineName: string; count: number; total: number; at: number; message: Uint8Array; submitted?: boolean; game?: boolean }
const gifts = new Map<string, PendingGift>();

/** Step 1 of a gift: CC builds and co-signs the giver's payment for `count` packs that will wait in
 *  `to`'s Collector Crypt account. `to` is ALWAYS resolved by the room from a trainer name; the giver
 *  never names (or sees) an address. Costs nothing until it's signed. */
export async function startGift(wallet: string, to: string, toName: string, id: string, count: number, byGame = false): Promise<{ memo?: string; tx?: string; total?: number; count?: number; toName?: string; error?: string }> {
  if (!wallet) return { error: "Log in with your wallet to gift packs." };
  if (paymentsOff()) return { error: "Packs can't be gifted on this test server." };
  if (!SOL_ADDRESS.test(to)) return { error: `${toName} can't receive packs.` };
  if (to === wallet) return { error: "You can't gift a pack to yourself." };
  if (!Number.isInteger(count) || count < 1 || count > GIFT_MAX) return { error: `Choose between 1 and ${GIFT_MAX} packs.` };
  if (busy.has(wallet)) return { error: "Your last pack is still opening." };
  const last = lastAsk.get(wallet) ?? 0;
  if (Date.now() - last < 4_000) return { error: "One moment…" };
  lastAsk.set(wallet, Date.now());
  sweep();
  const m = await machine(id).catch(() => undefined);
  if (!m) return { error: "That pack isn't available." };
  const total = Math.round(m.price * count * 1e6) / 1e6;
  try {
    const body = await cc<{ memo?: string; transaction?: string; totalCost?: number; count?: number; packType?: string }>("/generateGift", {
      method: "POST", body: { count, packType: id, receiver: to, sender: wallet, token: "USDC" },
    });
    if (typeof body?.memo !== "string" || typeof body?.transaction !== "string" || !body.memo || body.memo.length > 200) return { error: "Collector Crypt didn't prepare the gift. Nothing was charged." };
    // CC must answer for exactly what was asked: this pack, this many, at the price the player saw.
    if (body.packType !== id || Number(body.count) !== count || Math.round(Number(body.totalCost) * 1e6) !== Math.round(total * 1e6)) {
      return { error: "The gift's price changed. Nothing was charged. Try again." };
    }
    let tx;
    try { tx = parseTx(Buffer.from(body.transaction, "base64")); } catch { return { error: "Collector Crypt sent a payment this game can't read. Nothing was charged." }; }
    const bad = checkGift(tx, wallet, total, body.memo);
    // CC's own signature is checked too: a payment it did not really co-sign is not a gift it will honour.
    const cosigned = !bad && verifyBytes(CC_AUTHORITY, tx.message, tx.signatures[0]);
    if (bad || !cosigned) {
      console.error(`[cc] refused a generateGift transaction for ${id}: ${bad ?? "not co-signed by Collector Crypt"}`);
      return { error: `This gift wasn't sent to your wallet, because ${bad ?? "Collector Crypt didn't sign it"}. Nothing was charged.` };
    }
    if (gifts.size > 5000) for (const [k, g] of gifts) if (!g.submitted && Date.now() - g.at > 10 * 60_000) gifts.delete(k);
    gifts.set(body.memo, { wallet, to, toName, machine: id, machineName: m.name, count, total, at: Date.now(), message: tx.message, game: byGame || undefined });
    return { memo: body.memo, tx: body.transaction, total, count, toName };
  } catch (e) { return { error: playerMessage(e) }; }
}

export interface GiftDone { ok?: boolean; error?: string; /** the signed payment was handed to Collector Crypt and it MAY have gone through */ unsure?: boolean; paid?: boolean; signature?: string; to?: string; toName?: string; machine?: string; machineName?: string; count?: number; total?: number; confirmed?: boolean }

/** Step 2 of a gift: only the exact payment CC built, signed by the giver, goes back to CC. Once CC
 *  accepts it the gift is PAID and the packs are the friend's. */
export async function finishGift(wallet: string, memo: string, signedTx: string): Promise<GiftDone> {
  const g = gifts.get(memo);
  if (!g || g.wallet !== wallet || Date.now() - g.at > 10 * 60_000) return { error: "That gift has expired. Nothing was charged. Start it again." };
  if (g.submitted) return { error: "That gift is already being sent." };
  if (typeof signedTx !== "string" || signedTx.length < 100 || signedTx.length > 4000) return { error: "That transaction isn't valid." };
  let signed;
  try { signed = parseTx(Buffer.from(signedTx, "base64")); } catch { return { error: "That transaction isn't valid." }; }
  if (!sameBytes(signed.message, g.message)) return { error: "That isn't the gift Collector Crypt prepared. Nothing was charged." };
  const slot = signed.keys.slice(0, signed.numRequiredSignatures).indexOf(wallet);
  if (slot < 0 || !verifyBytes(wallet, signed.message, signed.signatures[slot])) return { error: "Your wallet's approval didn't check out. Nothing was charged." };
  g.submitted = true;
  // `game`: the game itself sent it (a prize, or a gift from the Dev Panel). Written down with the gift, so the
  // Inbox still says "PokePlay" if the game's wallet ever changes (2026-12-24: it turned into "a trainer").
  const base = { to: g.to, toName: g.toName, machine: g.machine, machineName: g.machineName, count: g.count, total: g.total, ...(g.game ? { game: true } : {}) };
  try {
    let signature = "";
    try {
      const r = await cc<{ success?: boolean; signature?: string }>("/submitTransaction", {
        method: "POST", body: { signedTransaction: signedTx }, timeoutMs: 45_000,
      });
      if (!r?.success || !r.signature) {
        // Collector Crypt had the signed payment and did not say it went through. It usually has not,
        // but "not confirmed in time" answers the same way: the game's own sender must not pay again blind.
        logGift({ from: wallet, ...base, memo, signature: null, submitError: `answered without success (${JSON.stringify(r ?? null).slice(0, 120)})` });
        return { error: "The payment didn't go through, so nothing was charged. Try again.", unsure: true };
      }
      signature = r.signature;
    } catch (e) {
      logGift({ from: wallet, ...base, memo, signature: null, submitError: String((e as Error)?.message ?? e).slice(0, 200) });
      return { error: `${playerMessage(e)} If your wallet shows the payment, contact a moderator with this code: ${memo}`, unsure: true };
    }
    // CC lists the gift under the giver once it has credited the packs (its own site waits the same way).
    let confirmed = false;
    for (let i = 0; i < 8 && !confirmed; i++) {
      try {
        const r = await cc<any>(`/getGifted?wallet=${encodeURIComponent(wallet)}`);
        confirmed = (Array.isArray(r?.sent) ? r.sent : []).some((x: any) => x?.memo === memo);
      } catch { /* the payment is made either way */ }
      if (!confirmed) await new Promise((res) => setTimeout(res, 2_500));
    }
    ownedCache.delete(g.to);
    logGift({ from: wallet, ...base, memo, signature, confirmed });
    return { ok: true, paid: true, signature, confirmed, ...base };
  } finally { gifts.delete(memo); }
}

const GIFT_LOG = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "cc-gifts.jsonl");
/** Every gift, one line each: who paid, who it was for, and CC's code for it. */
function logGift(entry: Record<string, unknown>) {
  try { fs.appendFileSync(GIFT_LOG(), JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n"); }
  catch (e) { console.error("[cc] could not record a gift", e); }
}

/** Every PAID gift in the record (the newest 4 MB of it), oldest first: the website's Token page
 *  lists the packs the game's own admins sent (tokeninfo.ts picks those out). */
export function paidGifts(): Array<{ at: string; from: string; toName: string; machine: string; count: number; total: number; signature: string }> {
  let text = "";
  try {
    const fd = fs.openSync(GIFT_LOG(), "r");
    try {
      const size = fs.fstatSync(fd).size, len = Math.min(size, 4_000_000);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      text = buf.toString("utf8");
      if (len < size) text = text.slice(text.indexOf("\n") + 1);
    } finally { fs.closeSync(fd); }
  } catch { return []; }
  const rows: ReturnType<typeof paidGifts> = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    if (typeof e?.signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(e.signature) || typeof e?.from !== "string") continue;
    rows.push({ at: String(e.at ?? ""), from: e.from, toName: String(e.toName ?? "").slice(0, 40), machine: String(e.machineName ?? e.machine ?? "Pack").slice(0, 80),
      count: Math.max(1, Math.floor(Number(e.count) || 1)), total: Math.max(0, Number(e.total) || 0), signature: e.signature });
  }
  return rows;
}

export interface CcGiftRow { at: string; dir: "sent" | "received"; other: string; machine: string; count: number; total: number; memo: string; paid: boolean; game: boolean }
/** A player's own gifts, sent and received, newest first. `other` is the other side's WALLET: the
 *  room turns it into a trainer name before anything reaches a player. */
export function giftHistory(wallet: string, max = 30): CcGiftRow[] {
  if (!wallet) return [];
  let text = "";
  try {
    const fd = fs.openSync(GIFT_LOG(), "r");
    try {
      const size = fs.fstatSync(fd).size, len = Math.min(size, 1_000_000);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      text = buf.toString("utf8");
      if (len < size) text = text.slice(text.indexOf("\n") + 1);
    } finally { fs.closeSync(fd); }
  } catch { return []; }
  const rows: CcGiftRow[] = [];
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0 && rows.length < max; i--) {
    if (!lines[i].includes(wallet)) continue;
    let e: any;
    try { e = JSON.parse(lines[i]); } catch { continue; }
    const sent = e?.from === wallet, got = e?.to === wallet && !!e?.signature; // an unpaid gift is only the giver's business
    if (!sent && !got) continue;
    rows.push({ at: String(e.at ?? ""), dir: sent ? "sent" : "received", other: String(sent ? e.to : e.from), machine: String(e.machineName ?? e.machine ?? "Pack"),
      count: Number(e.count) || 1, total: Number(e.total) || 0, memo: String(e.memo ?? ""), paid: !!e.signature, game: e.game === true });
  }
  return rows;
}

// ---------------------------------------------------------------- packs already owned

const ownedCache = new Map<string, { at: number; owned: Record<string, number> }>();
/** The packs waiting in this wallet's Collector Crypt account (gifts, and packs bought by card on
 *  CC's site), by machine, for the machines this game shows. Cached 8 s. */
export async function ownedPacks(wallet: string, fresh = false): Promise<{ owned?: Record<string, number>; error?: string }> {
  if (!wallet) return { owned: {} };
  const hit = ownedCache.get(wallet);
  if (hit && Date.now() - hit.at < (fresh ? 2_000 : 8_000)) return { owned: hit.owned };
  try {
    const [body, list] = await Promise.all([cc<any>(`/purchasedPacks?wallet=${encodeURIComponent(wallet)}`), listMachines()]);
    const owned: Record<string, number> = {};
    for (const m of list) {
      const e = body?.[m.id];
      if (!e) continue;
      const n = Math.max(0, Math.floor(num(e.purchased) + num(e.gifted) - num(e.used_purchased) - num(e.used_gifted)));
      if (n > 0) owned[m.id] = n;
    }
    if (ownedCache.size > 5000) ownedCache.clear();
    ownedCache.set(wallet, { at: Date.now(), owned });
    return { owned };
  } catch (e) { return { error: playerMessage(e) }; }
}

interface PendingUse { wallet: string; machine: string; at: number }
const uses = new Map<string, PendingUse>();

/** Opening an owned pack, step 1: CC's one-time code, and a recent blockhash for the proof the
 *  player's wallet signs (ccpacks.ts builds it; checkChallenge says what it may contain). */
export async function startOwned(wallet: string, id: string): Promise<{ nonce?: string; blockhash?: string; error?: string }> {
  if (!wallet) return { error: "Log in with your wallet to open packs." };
  if (paymentsOff()) return { error: "Packs can't be opened on this test server. Try a demo pack!" };
  if (busy.has(wallet)) return { error: "Your last pack is still opening." };
  const last = lastAsk.get(wallet) ?? 0;
  if (Date.now() - last < 4_000) return { error: "One moment…" };
  lastAsk.set(wallet, Date.now());
  const m = await machine(id).catch(() => undefined);
  if (!m) return { error: "That pack isn't available." };
  try {
    const body = await cc<{ nonce?: string }>("/generatePurchasedPack", { method: "POST", body: { packType: id, publicKey: wallet } });
    if (typeof body?.nonce !== "string" || !/^[\x21-\x7e]{4,200}$/.test(body.nonce)) return { error: "Collector Crypt didn't prepare the pack. Try again." };
    const bh = await rpc("getLatestBlockhash", [{ commitment: "finalized" }]);
    const blockhash = String(bh?.value?.blockhash ?? "");
    if (!SOL_ADDRESS.test(blockhash)) return { error: "Couldn't reach Solana. Try again in a moment." };
    for (const [k, u] of uses) if (Date.now() - u.at > 10 * 60_000) uses.delete(k);
    uses.set(body.nonce, { wallet, machine: id, at: Date.now() });
    return { nonce: body.nonce, blockhash };
  } catch (e) { return { error: e instanceof CcError ? playerMessage(e) : "Couldn't reach Solana. Try again in a moment." }; }
}

/** Opening an owned pack, step 2: the signed proof goes to CC, which takes one waiting pack and
 *  opens it. Only a proof that moves nothing, signed by this wallet, is ever forwarded. */
export async function finishOwned(
  wallet: string, nonce: string, signedTx: string, stage: (s: "opening" | "revealing") => void,
): Promise<{ card?: CcCard; machine?: string; signature?: string; error?: string; paid?: boolean; memo?: string }> {
  const u = uses.get(nonce);
  if (!u || u.wallet !== wallet) return { error: "That pack has expired. Open it again." };
  if (typeof signedTx !== "string" || signedTx.length < 100 || signedTx.length > 1644) return { error: "That approval isn't valid." };
  let signed;
  try { signed = parseTx(Buffer.from(signedTx, "base64")); } catch { return { error: "That approval isn't valid." }; }
  const bad = checkChallenge(signed, wallet, nonce);
  if (bad) {
    // Which programs it called, so a wallet that adds something new shows up here (addresses of programs only).
    console.warn(`[cc] a pack-opening proof was refused: ${bad} | programs: ${[...new Set(signed.instructions.map((ix) => signed.keys[ix.program]))].join(", ")}`);
    return { error: `Your wallet's approval wasn't used, because ${bad.replace(/ \(it calls .*\)$/, "")}.` };
  }
  if (!verifyBytes(wallet, signed.message, signed.signatures[0])) return { error: "Your wallet's approval didn't check out." };
  if (busy.has(wallet)) return { error: "Your last pack is still opening." };
  busy.add(wallet);
  uses.delete(nonce);
  try {
    let memo = "";
    try {
      // turbo is never asked for (it sells a Common back on the player's behalf); CC's own site retries
      // with it when a machine is low, and we show the refusal instead.
      const r = await cc<{ memo?: string }>("/usePurchasedPack", {
        method: "POST", timeoutMs: 45_000,
        body: { ledger: true, nonce, packType: u.machine, publicKey: wallet, transactionSignature: signedTx, turbo: false },
      });
      if (typeof r?.memo !== "string" || !r.memo || r.memo.length > 200) return { error: "Collector Crypt didn't open the pack. It is still waiting for you. Try again." };
      memo = r.memo;
    } catch (e) {
      const refused = e instanceof CcError && e.status >= 400 && e.status < 500;
      if (!refused) log({ wallet, machine: u.machine, memo: `use:${nonce}`, price: 0, mint: null, owned: true, submitError: String((e as Error)?.message ?? e).slice(0, 200) });
      return { error: refused ? `${playerMessage(e)} Your pack is still waiting.` : `${playerMessage(e)} If the pack is gone from your count, the card is on its way to your wallet.` };
    }
    ownedCache.delete(wallet);
    return { ...(await reveal(wallet, u.machine, memo, "", 0, stage, true)), memo };
  } finally { busy.delete(wallet); }
}

// ---------------------------------------------------------------- the record

const DATA_DIR = process.env.PP_DATA_DIR || process.cwd();
const LOG = path.join(DATA_DIR, "cc-pulls.jsonl");
/** Every real pack, one line each, so a player's "I paid and saw nothing" can be looked up by memo. */
function log(entry: Record<string, unknown>) {
  try { fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n"); }
  catch (e) { console.error("[cc] could not record a pack", e); }
}

/** A player's own packs, newest first, for the window's "My packs" list. Read from the record above
 *  (only its last 2 MB: years of packs at today's pace), and only the asking wallet's lines. */
export interface CcHistoryRow {
  at: string; machine: string; price: number; memo: string;
  state: "card" | "opening" | "unsure";
  mint?: string; name?: string; value?: number; tier?: string; front?: string | null;
}
export function pullHistory(wallet: string, max = 40): CcHistoryRow[] {
  if (!wallet) return [];
  let text = "";
  try {
    const fd = fs.openSync(LOG, "r");
    try {
      const size = fs.fstatSync(fd).size, len = Math.min(size, 2_000_000);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      text = buf.toString("utf8");
      if (len < size) text = text.slice(text.indexOf("\n") + 1); // drop the cut first line
    } finally { fs.closeSync(fd); }
  } catch { return []; } // no packs yet
  const rows: CcHistoryRow[] = [];
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0 && rows.length < max; i--) {
    if (!lines[i].includes(wallet)) continue;
    let e: any;
    try { e = JSON.parse(lines[i]); } catch { continue; }
    if (e?.wallet !== wallet) continue;
    const base = { at: String(e.at ?? ""), machine: String(e.machineName ?? e.machine ?? "Pack"), price: Number(e.price) || 0, memo: String(e.memo ?? "") };
    if (e.mint) rows.push({ ...base, state: "card", mint: String(e.mint), name: String(e.name ?? "Your card"), value: Number(e.value) || 0, tier: String(e.tier ?? "common"), front: e.front ?? null });
    else rows.push({ ...base, state: e.signature || (e.owned && !e.submitError) ? "opening" : "unsure" });
  }
  return rows;
}
