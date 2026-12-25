// Who won the events (the owner, 2026-12-24: a past winners list in the game and on the website).
// One line per win: the Fishing Contest, the Gold Rush and the tournaments. Trainer NAMES only, never
// a wallet: this list is public (/leaderboard/winners, and /winners in the game).
// Kept in <PP_DATA_DIR>/event-winners.json, newest last, the last MAX of them.
import fs from "node:fs";
import path from "node:path";

export interface EventWin { at: number; event: string; winner: string; /** what they won it with */ what?: string; where?: string; /** dollars of the Collector Crypt pack won, if one */ pack?: number }
const MAX = 300;
const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "event-winners.json");
let list: EventWin[] | null = null;
function load(): EventWin[] {
  if (list) return list;
  list = [];
  try {
    const r = JSON.parse(fs.readFileSync(FILE(), "utf8"));
    if (Array.isArray(r)) list = r.filter((x) => x && Number.isFinite(x.at) && typeof x.event === "string" && typeof x.winner === "string");
  } catch { /* none yet */ }
  return list!;
}
const short = (v: unknown, n: number) => String(v ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, n);

export function recordWinner(w: { event: string; winner: string; what?: string; where?: string; pack?: number }, now = Date.now()): void {
  const l = load();
  const e: EventWin = { at: now, event: short(w.event, 40), winner: short(w.winner, 40) };
  if (w.what) e.what = short(w.what, 120);
  if (w.where) e.where = short(w.where, 60);
  if (Number.isFinite(w.pack) && (w.pack as number) > 0) e.pack = Math.round(w.pack as number);
  if (!e.event || !e.winner) return;
  l.push(e);
  if (l.length > MAX) l.splice(0, l.length - MAX);
  try {
    const f = FILE();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + ".tmp", JSON.stringify(l));
    fs.renameSync(f + ".tmp", f);
  } catch (e2) { console.error("[winners] could not save event-winners.json", e2); }
}
/** The latest wins, newest first. */
export const recentWinners = (n = 50): EventWin[] => load().slice(-Math.max(1, Math.min(MAX, Math.floor(n) || 50))).reverse();

/** For tests. */
export function _resetWinners() { list = []; }
