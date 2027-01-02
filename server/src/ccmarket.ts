// Collector Crypt's marketplace, read side: the cards a wallet owns (the popup's Collection) and the
// Pokémon cards listed for sale (its Marketplace). Both come from Collector Crypt's public card feed
// (api.collectorcrypt.com/marketplace, read 2026-12-17): no key, no login, paged by an opaque cursor.
// Nothing here moves money or cards.

const API = process.env.PP_CC_MARKET_API || "https://api.collectorcrypt.com";
export const MARKET_PAGE = 24;
/** We say who we are: Collector Crypt throttles anonymous scripts, and can reach us if we ask too much. */
const HEADERS = { accept: "application/json", "user-agent": "PokePlay/1.0 (+https://pokeplay.fun)" };

export interface MkCard {
  mint: string; name: string; grade: string | null; year: string | null; category: string | null;
  value: number; tier: "common" | "uncommon" | "rare" | "epic";
  front: string | null; back: string | null; frontFb: string | null; backFb: string | null;
  /** The asking price, when the card is listed for sale. */
  price?: number; currency?: string;
  /** Where it is listed: "CC" (Collector Crypt) or "ME" (Magic Eden). */
  listedOn?: string;
  /** Offers waiting on the card. */
  offers: number;
  /** Listed by the player who is asking. */
  mine?: boolean;
  info?: {
    company: string | null; cert: string | null; gradeText: string | null; pop: number | null; totalPop: number | null;
    parallel: string | null; vault: string | null; vaultId: string | null; location: string | null; fullName: string | null;
  };
}

export const MARKET_SORTS: Record<string, string> = {
  new: "listedDateDesc", cheap: "listedPriceAsc", dear: "listedPriceDesc", value: "priceDesc",
};

const https = (u: unknown): string | null => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
const str = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : null);

/** A band for the card's colour, by insured value (the marketplace has no pack tiers). */
const tierOf = (v: number): MkCard["tier"] => (v >= 500 ? "epic" : v >= 150 ? "rare" : v >= 50 ? "uncommon" : "common");

export function toMkCard(c: any, viewer = ""): MkCard {
  const value = Number(c?.insuredValue) || 0;
  const full = str(c?.itemName, 200) ?? "Graded card";
  const company = str(c?.gradingCompany, 20);
  const gradeNum = typeof c?.gradeNum === "number" ? String(c.gradeNum) : null;
  const l = c?.listing && Number(c.listing.price) > 0 ? c.listing : null;
  return {
    mint: String(c?.nftAddress ?? ""),
    name: full,
    grade: company && gradeNum ? `${company} ${gradeNum}` : str(c?.grade, 40) ?? company,
    year: c?.year ? String(c.year) : null,
    category: str(c?.category, 40),
    value, tier: tierOf(value),
    front: https(c?.images?.frontM) ?? https(c?.images?.frontS) ?? https(c?.frontImage),
    back: https(c?.images?.backS) ?? https(c?.backImage),
    frontFb: https(c?.frontImage), backFb: https(c?.backImage),
    ...(l ? { price: Number(l.price), currency: str(l.currency, 8) ?? "USDC", listedOn: str(l.marketplace, 12) ?? "CC" } : {}),
    offers: Number(c?.activeOfferCount) || 0,
    ...(l && viewer && c?.owner?.wallet === viewer ? { mine: true } : {}),
    info: {
      company, cert: str(c?.gradingID, 40), gradeText: str(c?.grade, 40), pop: null, totalPop: null, parallel: null,
      vault: str(c?.vault, 60), vaultId: str(c?.vaultId, 40),
      location: Array.isArray(c?.location) ? c.location.filter((x: unknown) => typeof x === "string").join(", ").slice(0, 160) || null : null,
      fullName: null,
    },
  };
}

const infoCache = new Map<string, { at: number; card: MkCard | null }>();
/** One card by its address, for showing it in a trade (Collector Crypt's public card page). Null when they don't know it. */
export async function cardInfo(mint: string): Promise<MkCard | null> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return null;
  const hit = infoCache.get(mint);
  if (hit && Date.now() - hit.at < 60_000) return hit.card;
  let card: MkCard | null = null;
  try {
    const r = await fetch(`${API}/cards/publicNft/${mint}`, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
    if (r.ok) { const c: any = await r.json(); if (c && typeof c === "object" && c.itemName) card = { ...toMkCard(c), mint }; }
  } catch { /* shown by its on-chain name instead */ }
  if (infoCache.size > 3000) infoCache.clear();
  infoCache.set(mint, { at: Date.now(), card });
  return card;
}

interface Page { cards: MkCard[]; next: string; total: number; error?: string }
const cache = new Map<string, { at: number; page: Page }>();
const CURSOR = /^[A-Za-z0-9_\-=.]{1,600}$/;

async function feed(query: string, viewer: string, ttl: number): Promise<Page> {
  const key = `${viewer && query.includes("ownerAddress") ? "" : viewer}|${query}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.page;
  try {
    const r = await fetch(`${API}/marketplace?${query}`, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return { cards: [], next: "", total: 0, error: "Couldn't reach Collector Crypt. Try again in a moment." };
    const body: any = await r.json();
    const list: any[] = Array.isArray(body?.filterNFtCard) ? body.filterNFtCard : [];
    const page: Page = {
      cards: list.slice(0, MARKET_PAGE).map((c) => toMkCard(c, viewer)).filter((c) => c.mint),
      next: typeof body?.nextCursor === "string" && CURSOR.test(body.nextCursor) ? body.nextCursor : "",
      total: Number(body?.findTotal) || 0,
    };
    if (cache.size > 600) cache.clear();
    cache.set(key, { at: Date.now(), page });
    return page;
  } catch { return { cards: [], next: "", total: 0, error: "Couldn't reach Collector Crypt. Try again in a moment." }; }
}

export interface MkEvent {
  at: string;
  /** sold / bought: a finished sale. offer-in: someone offered on this player's card. offer-out: this player's own offer. listed: put up for sale. */
  kind: "sold" | "bought" | "offer-in" | "offer-out" | "listed";
  amount: number; currency: string; name: string; mint: string; front: string | null;
}
const actCache = new Map<string, { at: number; rows: MkEvent[] }>();

/** What happened to this wallet's cards on Collector Crypt's marketplace lately: sales, offers and
 *  listings, newest first (their public card-activity feed). Offers that were withdrawn are left out. */
export async function activityOf(wallet: string, max = 40): Promise<{ rows: MkEvent[]; error?: string }> {
  if (!wallet) return { rows: [] };
  const hit = actCache.get(wallet);
  if (hit && Date.now() - hit.at < 30_000) return { rows: hit.rows };
  try {
    const r = await fetch(`${API}/card-activity?wallet=${encodeURIComponent(wallet)}`, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return { rows: [], error: "Couldn't reach Collector Crypt. Try again in a moment." };
    const body: any = await r.json();
    const list: any[] = Array.isArray(body?.activities) ? body.activities : [];
    // An offer that was later cancelled is no longer news: CC marks those with "<offer id>-cancelled".
    const cancelled = new Set(list.filter((a) => a?.action === "Offer Cancelled").map((a) => String(a?.id ?? "").replace(/-cancelled$/, "")));
    const rows: MkEvent[] = [];
    for (const a of list) {
      if (rows.length >= max) break;
      const from = a?.from?.wallet, to = a?.to?.wallet;
      let kind: MkEvent["kind"] | null = null;
      if (a?.action === "Sale") kind = from === wallet ? "sold" : to === wallet ? "bought" : null;
      else if (a?.action === "Offer Made" && !cancelled.has(String(a?.id ?? ""))) kind = from === wallet ? "offer-out" : "offer-in";
      else if (a?.action === "List") kind = from === wallet ? "listed" : null;
      if (!kind) continue;
      const amount = Number(a?.amount);
      rows.push({
        at: String(a?.createdAt ?? ""), kind, amount: Number.isFinite(amount) ? amount : 0, currency: str(a?.currency, 8) ?? "USDC",
        name: str(a?.card?.itemName, 200) ?? "A card", mint: String(a?.nftAddress ?? a?.card?.nftAddress ?? ""),
        front: https(a?.card?.images?.frontS) ?? https(a?.card?.frontImage),
      });
    }
    if (actCache.size > 3000) actCache.clear();
    actCache.set(wallet, { at: Date.now(), rows });
    return { rows };
  } catch { return { rows: [], error: "Couldn't reach Collector Crypt. Try again in a moment." }; }
}

const cur = (c: unknown) => (typeof c === "string" && CURSOR.test(c) ? `&cursor=${encodeURIComponent(c)}` : "");

/** The graded cards this wallet holds on Collector Crypt, dearest first. */
export function collectionOf(wallet: string, cursor?: string, fresh = false): Promise<Page> {
  if (!wallet) return Promise.resolve({ cards: [], next: "", total: 0, error: "Log in with your wallet to see your cards." });
  return feed(`step=${MARKET_PAGE}&blockchain=Solana&ownerAddress=${encodeURIComponent(wallet)}&orderBy=priceDesc${cur(cursor)}`, wallet, fresh ? 2_000 : 20_000);
}

/** Pokémon cards listed for sale right now. `q` searches names; `sort` is a key of MARKET_SORTS. */
export function marketListings(viewer: string, q: string, sort: string, cursor?: string): Promise<Page> {
  const order = MARKET_SORTS[sort] ?? MARKET_SORTS.new;
  const search = q.trim().slice(0, 60);
  return feed(`step=${MARKET_PAGE}&blockchain=Solana&categories=Pokemon&marketplaceStatus=${encodeURIComponent("Buy now")}&orderBy=${order}${search ? `&search=${encodeURIComponent(search)}` : ""}${cur(cursor)}`, viewer, 15_000);
}
