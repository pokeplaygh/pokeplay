// Tournament pack prizes (the owner, 2026-12-18): 1st place's 5% bonus prize is a Collector Crypt pack
// instead of the Coin Pouch. The game can't pay one by itself: a gifted pack is paid in USDC by a
// wallet that signs it (collectorcrypt.ts startGift), and the server never signs. So a win is RECORDED
// here as owed, the admin is told, and the admin gifts it from the Dev Panel's 🎁 Pack Prizes tab. A
// gift from an admin to a winner marks that winner's oldest owed prize as gifted; the tab can also
// mark one by hand (a pack gifted on Collector Crypt's own site).
//
// Kept on disk (pack-prizes.json in PP_DATA_DIR, beside the saves) so a restart never forgets a prize.
import fs from "node:fs";
import path from "node:path";

export interface PackPrize {
  id: string;
  wallet: string;
  name: string;
  at: number;
  status: "owed" | "gifted";
  giftedAt?: number;
  giftedBy?: string;
  /** What was gifted, as Collector Crypt names the pack. */
  pack?: string;
}
interface State { prizes: PackPrize[]; /** The pack the admin picked to gift (a Collector Crypt machine id). */ pack: string }

const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "pack-prizes.json");
/** Plenty for years of tournaments at 5% of three a day; the oldest gifted ones drop off first. */
const KEEP = 500;

let state: State | null = null;
function load(): State {
  if (state) return state;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE(), "utf8"));
    const prizes = (Array.isArray(raw?.prizes) ? raw.prizes : []).filter((p: any) =>
      p && typeof p.id === "string" && typeof p.wallet === "string" && (p.status === "owed" || p.status === "gifted"));
    state = { prizes, pack: typeof raw?.pack === "string" ? raw.pack.slice(0, 64) : "" };
  } catch { state = { prizes: [], pack: "" }; }
  return state;
}
function save() {
  const s = load();
  // Never drop an owed prize; trim only the oldest gifted ones.
  while (s.prizes.length > KEEP) {
    const i = s.prizes.findIndex((p) => p.status === "gifted");
    if (i < 0) break;
    s.prizes.splice(i, 1);
  }
  try {
    const f = FILE();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + ".tmp", JSON.stringify(s));
    fs.renameSync(f + ".tmp", f);
  } catch (e) { console.error("[packprizes] could not save", e); }
}

/** A tournament winner won a pack: remember it until the admin has gifted it. */
export function owePack(wallet: string, name: string, now = Date.now()): PackPrize {
  const p: PackPrize = { id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`, wallet, name, at: now, status: "owed" };
  load().prizes.push(p);
  save();
  return p;
}

/** Every prize, newest first. */
export function packPrizes(): PackPrize[] {
  return [...load().prizes].sort((a, b) => b.at - a.at);
}

/** How many packs are still to be gifted. */
export function owedCount(): number {
  return load().prizes.filter((p) => p.status === "owed").length;
}

/** Mark a prize gifted: by its id (the Dev Panel), or the oldest one owed to this wallet (a gift to the winner). */
export function markGifted(by: { id?: string; wallet?: string }, admin: string, pack?: string, now = Date.now()): PackPrize | null {
  const owed = load().prizes.filter((p) => p.status === "owed").sort((a, b) => a.at - b.at);
  const p = by.id ? owed.find((x) => x.id === by.id) : by.wallet ? owed.find((x) => x.wallet === by.wallet) : undefined;
  if (!p) return null;
  p.status = "gifted";
  p.giftedAt = now;
  p.giftedBy = admin;
  if (pack) p.pack = pack.slice(0, 80);
  save();
  return p;
}

/** The pack the admin gifts as the prize. */
export function prizePack(): string { return load().pack; }
export function setPrizePack(id: string) { load().pack = String(id ?? "").slice(0, 64); save(); }

/** Test hook. */
export function _resetPackPrizes() { state = { prizes: [], pack: "" }; }
