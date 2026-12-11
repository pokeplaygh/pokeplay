// Ranked: what the server keeps (rules and sources in shared pvp.ts).
//
// A player's Ranked record lives in their save as `pvp` (the client can't write it: the save
// handler strips it). Here: reading it, the leaderboard, how often the same two players have met
// today, and when the daily payout last ran (a small file beside the saves, so a restart neither
// skips a day nor pays one twice).
import { hiddenFromBoards } from "./ranks.js";
import fs from "node:fs";
import path from "node:path";
import { PVP_DAILY_HOUR_UTC, PVP_PAIR_DAILY, PVP_PLACEMENT, PVP_SAVE_KEY, PVP_WEEK_NEED, pvpDailyTokens, pvpTier, settlePvp, type PvpRatedMode, type PvpRecord } from "@pn/shared";

/** A player's record in one of the rated queues (Ranked unless told otherwise). */
export const recordOf = (save: unknown, now: number, mode: PvpRatedMode = "ranked"): PvpRecord =>
  settlePvp((save as any)?.[PVP_SAVE_KEY[mode]], now, PVP_WEEK_NEED[mode]);

export interface BoardRow { rank: number; wallet: string; name: string; rating: number; tier: string; wins: number; losses: number }

/** Everyone who has finished their placement matches, best first. Ties go to the one with more wins. */
export function board(saves: { wallet: string; blob: Record<string, unknown> }[], now: number, mode: PvpRatedMode = "ranked"): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const s of saves) {
    if (!(s.blob as any)?.[PVP_SAVE_KEY[mode]]) continue;
    if (hiddenFromBoards(s.wallet, String((s.blob as any).name ?? ""))) continue; // never the admin or a test bot
    const r = recordOf(s.blob, now, mode);
    if (r.played < PVP_PLACEMENT) continue;
    rows.push({ rank: 0, wallet: s.wallet, name: String((s.blob as any).name ?? "?"), rating: r.rating, tier: pvpTier(r.rating, r.played).name, wins: r.wins, losses: r.losses });
  }
  rows.sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.name.localeCompare(b.name));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

/** The daily payout for a board: who gets how many tokens. */
export function dailyPayout(rows: BoardRow[]): { wallet: string; rank: number; tokens: number }[] {
  return rows.map((r) => ({ wallet: r.wallet, rank: r.rank, tokens: pvpDailyTokens(r.rank) })).filter((p) => p.tokens > 0);
}

// --- the same two players, only so often a day --------------------------------------------
const day = (now: number) => new Date(now).toISOString().slice(0, 10);
let metDay = "";
const met = new Map<string, number>();
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
function roll(now: number) { const d = day(now); if (d !== metDay) { metDay = d; met.clear(); } }
/** Each player's last opponent: never the same one twice in a row (the original's rule). */
const last = new Map<string, string>();
export function mayMeet(a: string, b: string, now: number): boolean { roll(now); return last.get(a) !== b && last.get(b) !== a && (met.get(pairKey(a, b)) ?? 0) < PVP_PAIR_DAILY; }
export function noteMet(a: string, b: string, now: number): void { roll(now); const k = pairKey(a, b); met.set(k, (met.get(k) ?? 0) + 1); last.set(a, b); last.set(b, a); }
export function resetMet(): void { met.clear(); last.clear(); metDay = ""; }

// --- the daily payout's clock ---------------------------------------------------------------
const stateFile = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "pvp-state.json");
function readState(): { lastDaily?: string } { try { return JSON.parse(fs.readFileSync(stateFile(), "utf8")); } catch { return {}; } }
function writeState(s: { lastDaily?: string }) { try { fs.writeFileSync(stateFile(), JSON.stringify(s)); } catch (e: any) { console.warn("[pvp] could not write pvp-state.json:", e?.message); } }

/** The payout day a moment belongs to: the date of the most recent 01:00 UTC. */
export function payoutDay(now: number): string { return day(now - PVP_DAILY_HOUR_UTC * 3600_000); }
/** Milliseconds until the next 01:00 UTC. */
export function msToNextPayout(now: number): number {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), PVP_DAILY_HOUR_UTC);
  return (next > now ? next : next + 86400_000) - now;
}

let dailyStarted = false;
/** Run `pay` once for every payout day, at 01:00 UTC (or at boot, if the server was down then).
 *  The very first boot only writes the marker: there is no board yet to pay. */
export function startDailyPayout(pay: () => void, now = Date.now()): void {
  if (dailyStarted) return;
  dailyStarted = true;
  const due = () => {
    const today = payoutDay(Date.now()), st = readState();
    if (st.lastDaily === today) return;
    const first = !st.lastDaily;
    writeState({ ...st, lastDaily: today });
    if (!first) { try { pay(); } catch (e: any) { console.warn("[pvp] daily payout failed:", e?.message); } }
  };
  due();
  const arm = () => { const t = setTimeout(() => { due(); arm(); }, msToNextPayout(Date.now()) + 1000); (t as any).unref?.(); };
  arm();
  void now;
}
