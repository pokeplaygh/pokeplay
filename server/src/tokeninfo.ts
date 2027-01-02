// Everything the website's Token page shows (pokeplay.fun/token), in one answer, served at
// /leaderboard/token (under /leaderboard because the live proxy already sends that path to the API).
//
// What is public here, and what is not:
//   - $PLAY itself: the mint, its price and market figures (DexScreener), its supply (the chain).
//   - BURNS: the totals, and each burn's transaction id: the proof, anyone can open it on Solscan.
//   - WHAT WAS SPENT IN THE GAME: totals only (dollars, how many payments, how many buyers, per day).
//     No buyer's wallet and no payment id leaves this file.
//   - PACKS SENT OUT: the Collector Crypt packs the game's admins gifted to trainers, each with the
//     payment's transaction id, and the tournament pack prizes won / sent. A trainer is named by
//     trainer name only, as everywhere on the website.
// It never throws and never rejects: a market or network that doesn't answer leaves that figure null.
import { CREDITS_PER_USD, PLAY_WAGER_BURN_BP, PLAY_MARKET_BURN_BP, PLAY_SYMBOL, PLAY_NAME, playUi } from "@pn/shared";
import { playCfg, playDest, playUsd, playBurnBook, playPairs } from "./playtoken.js";
import { escrowBurnBook } from "./playescrow.js";
import { paidGifts, rpc } from "./collectorcrypt.js";
import { packPrizes } from "./packprizes.js";
import { playWallet } from "./packsend.js";
import { isAdmin } from "./ranks.js";
import { launchWalletPublic } from "./playlaunch.js";
import { getName } from "./saves.js";

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

// ── the market and the chain: asked rarely, kept between askings ─────────────────────────────────
interface Market { marketCap: number | null; liquidity: number | null; volume24h: number | null; change24h: number | null; priceUsd: number | null }
let market: { mint: string; at: number; v: Market | null } | null = null;
async function marketOf(mint: string): Promise<Market | null> {
  if (market && market.mint === mint && Date.now() - market.at < 60_000) return market.v;
  let v: Market | null = market && market.mint === mint ? market.v : null; // the last answer, if this one fails
  try {
    const r: any = await (await fetch(`https://api.dexscreener.com/tokens/v1/solana/${mint}`, { signal: AbortSignal.timeout(8_000) })).json();
    const got = marketFrom(r, mint);
    if (got) v = got;
  } catch { /* the last answer stands */ }
  market = { mint, at: Date.now(), v };
  return v;
}
/** The figures out of DexScreener's list of $PLAY's markets (playtoken.ts playPairs says which count).
 *  Price, liquidity and change come from the main market. VOLUME is added up over all of them: on the
 *  day $PLAY leaves Pump.fun's bonding curve its trading is split between the curve and the new pool,
 *  and reading one alone would show the volume falling to almost nothing at that moment. */
export function marketFrom(list: unknown, mint: string): Market | null {
  const pairs = playPairs(list, mint), p = pairs[0];
  if (!p) return null;
  const num = (x: unknown) => (x != null && Number.isFinite(Number(x)) ? Number(x) : null);
  const vols = pairs.map((x: any) => num(x?.volume?.h24)).filter((x): x is number => x != null && x >= 0);
  return { marketCap: num(p.marketCap ?? p.fdv), liquidity: num(p.liquidity?.usd), volume24h: vols.length ? vols.reduce((t, x) => t + x, 0) : null, change24h: num(p.priceChange?.h24), priceUsd: num(p.priceUsd) };
}
/** MARKET CAP = price x the supply that exists on the chain right now. Worked out here, from the same
 *  price the game sells Credits at and the chain's own supply (burned tokens are already gone from
 *  it), so it cannot disagree with the rest of the page and does not depend on how a chart site
 *  counts a token that is still on the bonding curve. The chart site's own figure is only the
 *  fallback, for when the supply could not be read. */
export function marketCapOf(usd: number | null, supply: number | null, listed: number | null): number | null {
  if (usd != null && usd > 0 && supply != null && supply > 0) return Math.round(usd * supply);
  return listed != null && listed > 0 ? Math.round(listed) : null;
}
// The last price that was read, kept for the PAGE only (an hour at most): when the markets blink,
// as they can for a minute while $PLAY moves off the bonding curve, the page keeps its last figures
// instead of going blank. The game itself never sells at a price this old (playtoken.ts: 2 minutes).
let lastUsd: { mint: string; usd: number; at: number } | null = null;
let supply: { mint: string; at: number; v: number | null } | null = null;
async function supplyOf(mint: string): Promise<number | null> {
  if (supply && supply.mint === mint && Date.now() - supply.at < 5 * 60_000) return supply.v;
  let v = supply && supply.mint === mint ? supply.v : null;
  try {
    const r = await rpc("getTokenSupply", [mint, { commitment: "confirmed" }]);
    const ui = Number(r?.value?.uiAmountString ?? r?.value?.uiAmount);
    if (Number.isFinite(ui) && ui >= 0) v = ui;
  } catch { /* the last answer stands */ }
  supply = { mint, at: Date.now(), v };
  return v;
}

// ── the game's own records ───────────────────────────────────────────────────────────────────────
function burns(decimals: number) {
  const credits = playBurnBook(), fees = escrowBurnBook();
  const kind = (ref: string) => (ref.startsWith("wager:") ? "Wager fee" : ref.startsWith("sale:") ? "Market fee" : "Fee");
  const recent = [
    ...credits.burns.map((b) => ({ at: b.at, amount: playUi(b.raw, decimals), sig: b.sig, kind: "Credits" })),
    ...fees.burns.map((b) => ({ at: b.at, amount: playUi(b.raw, decimals), sig: b.sig, kind: kind(b.ref) })),
  ].sort((a, b) => b.at - a.at).slice(0, 25);
  const c = playUi(credits.burnedRaw, decimals), f = playUi(fees.burnedRaw, decimals);
  return { total: c + f, credits: c, fees: f, recent };
}


function packs() {
  // The packs the game itself gave away: a paid gift whose giver is one of the game's admins.
  const own = playWallet(); // (the PLAY wallet pays for prizes and Dev Panel gifts: packsend.ts)
  const sent = paidGifts().filter((g) => (own && g.from === own) || isAdmin(g.from, getName(g.from) ?? undefined));
  const prizes = packPrizes();
  const wonBy = new Map(prizes.filter((p) => p.sig).map((p) => [p.sig!, p.event ?? "Tournament"]));
  return {
    sent: sent.reduce((t, g) => t + g.count, 0),
    gifts: sent.length,
    usd: round(sent.reduce((t, g) => t + g.total, 0)),
    trainers: new Set(sent.map((g) => g.toName.toLowerCase())).size,
    // `won`: what the pack was a prize for ("Fishing Contest", "Gold Rush", "Tournament"), when it was one.
    recent: sent.slice(-50).reverse().map((g) => ({ at: Date.parse(g.at) || 0, to: g.toName, pack: g.machine, count: g.count, usd: round(g.total), sig: g.signature, won: wonBy.get(g.signature) ?? "" })),
    prizes: {
      won: prizes.length,
      sent: prizes.filter((p) => p.status === "gifted").length,
      owed: prizes.filter((p) => p.status === "owed").length,
      recent: prizes.slice(0, 20).map((p) => ({ at: p.at, name: p.name, event: p.event ?? "Tournament", sent: p.status === "gifted", sentAt: p.giftedAt ?? 0 })),
    },
  };
}

async function build() {
  const now = Date.now();
  const cfg = playCfg();
  const [price, mkt, sup] = cfg.on
    ? await Promise.all([playUsd().catch(() => null), marketOf(cfg.mint), supplyOf(cfg.mint)])
    : [null, null, null];
  const burn = burns(cfg.decimals);
  let usd = price?.usd ?? mkt?.priceUsd ?? null;
  if (usd != null && usd > 0) lastUsd = { mint: cfg.mint, usd, at: now };
  else usd = cfg.on && lastUsd && lastUsd.mint === cfg.mint && now - lastUsd.at < 3_600_000 ? lastUsd.usd : null;
  return {
    at: now,
    symbol: PLAY_SYMBOL, name: PLAY_NAME,
    live: cfg.on, paused: cfg.on && cfg.paused, mint: cfg.mint, decimals: cfg.decimals,
    launchedAt: cfg.on ? playBurnBook().setAt : 0,
    price: usd,
    market: cfg.on ? { marketCap: marketCapOf(usd, sup, mkt?.marketCap ?? null), liquidity: mkt?.liquidity ?? null, volume24h: mkt?.volume24h ?? null, change24h: mkt?.change24h ?? null } : null,
    /** What exists on the chain right now: burned tokens are already gone from it. */
    supply: sup,
    burn: { ...burn, usd: usd != null ? round(burn.total * usd) : null },
    rules: { creditsPerUsd: CREDITS_PER_USD, wagerBurnPct: PLAY_WAGER_BURN_BP / 100, marketBurnPct: PLAY_MARKET_BURN_BP / 100 },
    /** `play`: the wallet the token was launched from (creator rewards, packs). Empty while none is set. */
    wallets: { play: launchWalletPublic(), burn: playDest(), escrow: cfg.referee || "" },
    packs: packs(),
  };
}

export type TokenInfo = Awaited<ReturnType<typeof build>>;
const KEEP_MS = 30_000;
let kept: { at: number; v: TokenInfo } | null = null;
let building: Promise<TokenInfo> | null = null;
/** The page's figures, built at most once every 30 seconds however many people ask. */
export function tokenInfo(): Promise<TokenInfo> {
  if (kept && Date.now() - kept.at < KEEP_MS && process.env.PP_BOARD_CACHE !== "0") return Promise.resolve(kept.v);
  building ??= build().then((v) => { kept = { at: Date.now(), v }; return v; }).finally(() => { building = null; });
  return building;
}
/** Test hook. */
export function _resetTokenInfo() { kept = null; market = null; supply = null; lastUsd = null; }
