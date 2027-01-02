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
  /** What it was won in: "Fishing Contest", "Gold Rush" (left out: a tournament). */
  event?: string;
  /** The pack's worth in dollars, when the prize names one (the events' $50 pack). */
  usd?: number;
  /** The gift's payment on the chain, once it was sent from the game. */
  sig?: string;
  /** Sending it by itself (packsend.ts): how often it was tried, when last, and what went wrong. */
  tries?: number; lastTry?: number; note?: string;
  /** The payment MAY have gone through: never sent again by itself, an admin looks first. */
  stuck?: boolean;
}
interface State { prizes: PackPrize[]; /** The pack the admin picked to gift (a Collector Crypt machine id). */ pack: string }

const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "pack-prizes.json");
/** Plenty for years of tournaments at 5% of two a day; the oldest gifted ones drop off first. */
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
export function owePack(wallet: string, name: string, now = Date.now(), won?: { event: string; usd?: number; /** one prize per `key`, however often this is called (an event settled twice) */ key?: string }): PackPrize {
  const key = won?.key ? String(won.key).slice(0, 120) : "";
  const had = key ? load().prizes.find((x) => (x as any).key === key) : undefined;
  if (had) return had;
  const p: PackPrize = { id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`, wallet, name, at: now, status: "owed", ...(won ? { event: won.event.slice(0, 40), ...(won.usd ? { usd: won.usd } : {}) } : {}) };
  if (key) (p as any).key = key;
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
export function markGifted(by: { id?: string; wallet?: string }, admin: string, pack?: string, now = Date.now(), sig?: string): PackPrize | null {
  const owed = load().prizes.filter((p) => p.status === "owed").sort((a, b) => a.at - b.at);
  const p = by.id ? owed.find((x) => x.id === by.id) : by.wallet ? owed.find((x) => x.wallet === by.wallet) : undefined;
  if (!p) return null;
  p.status = "gifted";
  p.giftedAt = now;
  p.giftedBy = admin;
  if (pack) p.pack = pack.slice(0, 80);
  if (sig) p.sig = sig.slice(0, 120);
  save();
  return p;
}

/** How often the game tries to send one prize by itself, and how long it waits between tries. */
const SEND_TRIES = 3, SEND_WAIT_MS = 10 * 60_000;
/** The oldest owed prize the game may try to send now (packsend.ts), or null. */
export function nextToSend(now = Date.now()): PackPrize | null {
  return load().prizes.filter((p) => p.status === "owed" && !p.stuck && (p.tries ?? 0) < SEND_TRIES && now - (p.lastTry ?? 0) >= SEND_WAIT_MS)
    .sort((a, b) => a.at - b.at)[0] ?? null;
}
/** A try starts: counted BEFORE anything is paid, so a crash in the middle can't lead to a second payment unnoticed. */
export function tryStarted(id: string, now = Date.now()): void {
  const p = load().prizes.find((x) => x.id === id);
  if (!p) return;
  p.tries = (p.tries ?? 0) + 1; p.lastTry = now; p.note = "sending";
  save();
}
/** The try never reached Collector Crypt (the sender was busy): it does not count as one. */
export function tryUndo(id: string): void {
  const p = load().prizes.find((x) => x.id === id);
  if (!p) return;
  p.tries = Math.max(0, (p.tries ?? 1) - 1); p.lastTry = 0; delete p.note;
  save();
}
/** The wallet's SOL was not ready for it: not a try, asked again after the usual wait, for as long as
 *  it takes. True the first time it waits (so the admins are told once). */
export function tryLater(id: string, note: string): boolean {
  const p = load().prizes.find((x) => x.id === id);
  if (!p) return false;
  const first = !(p as any).waits;
  (p as any).waits = true;
  p.tries = Math.max(0, (p.tries ?? 1) - 1); p.note = note.slice(0, 200);
  save();
  return first;
}
/** A pack sent to this trainer by hand MAY have been paid: their oldest owed prize is frozen, so the
 *  queue does not send it on top. Returns it, if they were owed one. */
export function freezeOwed(wallet: string, note: string): PackPrize | null {
  const p = load().prizes.filter((x) => x.wallet === wallet && x.status === "owed" && !x.stuck).sort((a, b) => a.at - b.at)[0];
  if (!p) return null;
  p.stuck = true; p.note = note.slice(0, 200);
  save();
  return p;
}
/** The try did not send it. `stuck`: it may have been paid all the same. */
export function tryFailed(id: string, note: string, stuck = false): void {
  const p = load().prizes.find((x) => x.id === id);
  if (!p) return;
  p.note = note.slice(0, 200);
  if (stuck) p.stuck = true;
  save();
}
/** After a restart: a prize left at "sending" was cut off in the middle, so it may have been paid. */
export function sweepInterrupted(): number {
  const cut = load().prizes.filter((p) => p.status === "owed" && p.note === "sending" && !p.stuck);
  for (const p of cut) { p.stuck = true; p.note = "the server restarted while this was being sent: check Collector Crypt before gifting it"; }
  if (cut.length) save();
  return cut.length;
}

/** The pack the admin gifts as the prize. */
export function prizePack(): string { return load().pack; }
export function setPrizePack(id: string) { load().pack = String(id ?? "").slice(0, 64); save(); }

/** Test hook. */
export function _resetPackPrizes() { state = { prizes: [], pack: "" }; }
