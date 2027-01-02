// The vault's real on-chain holdings, served to the website.
//
// WHY THIS LIVES ON THE SERVER: the Helius key must never reach the browser. A
// Vite build inlines anything the front end can see, so a key used client-side is
// published to every visitor. Here it stays in server/.env (gitignored, chmod
// 600) and the browser only ever talks to our own endpoint.
//
// SPARING THE HELIUS QUOTA (three layers):
//   1. The NFT COUNT comes from the FREE public RPC. Helius is not touched.
//   2. Helius (DAS) is called ONLY when the treasury actually holds something,
//      because only then is there metadata to resolve. It holds 0 today, so in
//      practice Helius is never hit.
//   3. Everything is cached, so a thousand visitors cost at most one upstream
//      call per minute, not a thousand.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { endpoints } from "./solrpc.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Read server/.env once. No dependency — the file is a handful of KEY=VALUE lines. */
function loadEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of [path.join(HERE, "..", ".env"), path.join(process.cwd(), ".env")]) {
    try {
      for (const line of fs.readFileSync(p, "utf8").split("\n")) {
        const t = line.trim();
        if (!t || t.startsWith("#")) continue;
        const eq = t.indexOf("=");
        if (eq < 1) continue;
        const k = t.slice(0, eq).trim();
        const v = t.slice(eq + 1).trim();
        if (v) out[k] = v;
      }
      break;
    } catch { /* not there — try the next path */ }
  }
  return out;
}

const ENV = loadEnv();
const HELIUS_RPC = process.env.HELIUS_RPC_URL || ENV.HELIUS_RPC_URL || "";
export const TREASURY_WALLET =
  process.env.TREASURY_WALLET || ENV.TREASURY_WALLET || "PLAYnvK7NEPvDx4tvqRQBruhyViw42vmQCoWfZC3AFc";

const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";
/** Live's private Helius RPC when it has one (steadier under load), its backup, then the public one (solrpc.ts). */
export const SOLANA_RPCS = endpoints(HELIUS_RPC, process.env.HELIUS_RPC_URL_BACKUP || ENV.HELIUS_RPC_URL_BACKUP || "");
console.log(`[solana] connections: ${SOLANA_RPCS.map((e) => e.name).join(", ")}`);
const TOKEN_PROGRAMS = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022
];

export interface VaultCard {
  id: string;
  name: string;
  grade: string;
  price: number;      // insured value, when the metadata carries one
  image: string;
}
export interface Holdings {
  count: number;
  total: number;
  cards: VaultCard[];
  /** We can see the NFTs but couldn't describe them (no Helius key configured). */
  unresolved: boolean;
  updated: number;
}

async function rpc(url: string, method: string, params: unknown): Promise<any> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "vault", method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message ?? method);
  return j.result;
}

/** Metaplex Core: Collector Crypt's NEWER cards are assets of this program, not tokens, so the token
 *  count below never saw them (2027-01-01). An asset's account starts with the byte 1, then its owner. */
const CORE_PROGRAM = "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d";
async function countCoreAssets(): Promise<number> {
  const res = await rpc(PUBLIC_RPC, "getProgramAccounts", [CORE_PROGRAM, {
    encoding: "base64", dataSlice: { offset: 0, length: 0 },
    filters: [{ memcmp: { offset: 0, bytes: "2" } }, { memcmp: { offset: 1, bytes: TREASURY_WALLET } }], // "2" is the byte 1 in base58
  }]);
  return Array.isArray(res) ? res.length : 0;
}

/** How many NFTs the treasury holds, of both kinds. Free public RPC — never touches Helius. */
async function countNfts(): Promise<number> {
  let n = await countCoreAssets();
  for (const programId of TOKEN_PROGRAMS) {
    const res = await rpc(PUBLIC_RPC, "getTokenAccountsByOwner", [
      TREASURY_WALLET,
      { programId },
      { encoding: "jsonParsed" },
    ]);
    for (const a of res?.value ?? []) {
      const amt = a?.account?.data?.parsed?.info?.tokenAmount;
      if (amt?.decimals === 0 && amt?.uiAmount === 1) n++;
    }
  }
  return n;
}

const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** Full card details. Helius only — and only when there is something to describe. */
async function describeNfts(): Promise<VaultCard[]> {
  const res = await rpc(HELIUS_RPC, "getAssetsByOwner", {
    ownerAddress: TREASURY_WALLET,
    page: 1,
    limit: 1000,
  });
  const items: any[] = res?.items ?? [];
  return items
    .filter((a) => a?.interface !== "FungibleToken" && a?.interface !== "FungibleAsset")
    .map((a) => {
      const meta = a?.content?.metadata ?? {};
      const attrs: any[] = Array.isArray(meta.attributes) ? meta.attributes : [];
      const attr = (...keys: string[]) =>
        attrs.find((x) => keys.some((k) => String(x?.trait_type ?? "").toLowerCase().includes(k)))?.value;
      return {
        id: String(a.id),
        name: String(meta.name ?? "Graded card"),
        grade: String(attr("grade") ?? ""),
        price: num(attr("insured", "value", "price")),
        image: String(a?.content?.links?.image ?? a?.content?.files?.[0]?.uri ?? ""),
      };
    });
}

// Cache: one upstream call per minute at most, however busy the site gets.
const TTL_MS = 60_000;
let cache: Holdings | null = null;
let inflight: Promise<Holdings> | null = null;

async function build(): Promise<Holdings> {
  const count = await countNfts();

  // Nothing held → nothing to describe. Helius is never called.
  if (count === 0) {
    return { count: 0, total: 0, cards: [], unresolved: false, updated: Date.now() };
  }

  if (!HELIUS_RPC) {
    // We know how many, but not what. Never invent the cards.
    return { count, total: 0, cards: [], unresolved: true, updated: Date.now() };
  }

  try {
    const cards = await describeNfts();
    return {
      count: cards.length || count,
      total: cards.reduce((s, c) => s + c.price, 0),
      cards,
      unresolved: false,
      updated: Date.now(),
    };
  } catch (e) {
    console.warn("[vault] Helius lookup failed:", (e as Error).message);
    return { count, total: 0, cards: [], unresolved: true, updated: Date.now() };
  }
}

/** Cached holdings. Concurrent callers share one in-flight request. */
export async function getHoldings(): Promise<Holdings> {
  if (cache && Date.now() - cache.updated < TTL_MS) return cache;
  if (inflight) return inflight;
  inflight = build()
    .then((h) => {
      cache = h;
      return h;
    })
    .catch((e) => {
      console.warn("[vault] holdings failed:", (e as Error).message);
      // Serve the last good answer rather than a lie or an error.
      return cache ?? { count: 0, total: 0, cards: [], unresolved: false, updated: Date.now() };
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
