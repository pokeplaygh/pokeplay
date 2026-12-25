// The Gold Rush race (the owner, 2026-12-23): while a Gold Rush runs, whoever mines the MOST Gold
// rocks in its cave wins a pack. This keeps the count for each running rush. Two trainers on the
// same count: whoever got there FIRST. Kept in <PP_DATA_DIR>/goldrace.json so a restart in the
// middle of a rush loses nothing. Pure of the room: WorldRoom counts the rocks and pays the winner.
import fs from "node:fs";
import path from "node:path";

export interface Miner { wallet: string; name: string; gold: number; /** when they reached this count */ at: number }
/** One rush: keyed by its area and its end time, so a new rush on the same cave starts from nothing. */
type Races = Record<string, Record<string, Omit<Miner, "wallet">>>;

const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "goldrace.json");
const key = (area: string, until: number) => `${area}|${until}`;
let races: Races | null = null;
function load(): Races {
  if (races) return races;
  races = {};
  try { const r = JSON.parse(fs.readFileSync(FILE(), "utf8")); if (r && typeof r === "object") races = r; } catch { /* none yet */ }
  return races!;
}
function save(): void {
  try {
    const f = FILE();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + ".tmp", JSON.stringify(load()));
    fs.renameSync(f + ".tmp", f);
  } catch (e) { console.error("[goldrace] could not save goldrace.json", e); }
}

/** A trainer mined a Gold rock in a rush's cave. Returns their count and where they stand. */
export function goldMined(area: string, until: number, wallet: string, name: string, now = Date.now()): { gold: number; place: number } {
  const r = (load()[key(area, until)] ??= {});
  const m = (r[wallet] ??= { name, gold: 0, at: now });
  m.gold++; m.at = now; m.name = name;
  save();
  return { gold: m.gold, place: goldStandings(area, until).findIndex((x) => x.wallet === wallet) + 1 };
}

/** Most Gold rocks first; the same count: whoever reached it first. */
export function goldStandings(area: string, until: number): Miner[] {
  return Object.entries(load()[key(area, until)] ?? {}).map(([wallet, m]) => ({ wallet, ...m })).sort((a, b) => b.gold - a.gold || a.at - b.at);
}

/** The rush is over: its standings, once (the race is forgotten). Empty when nobody mined Gold. */
export function goldRaceEnd(area: string, until: number): Miner[] {
  const all = goldStandings(area, until);
  if (load()[key(area, until)]) { delete load()[key(area, until)]; save(); }
  return all;
}

/** Every race not settled yet. */
export function goldRacesOpen(): { area: string; until: number }[] {
  return Object.keys(load()).map((k) => { const i = k.lastIndexOf("|"); return { area: k.slice(0, i), until: Number(k.slice(i + 1)) || 0 }; }).filter((r) => r.area && r.until);
}

/** For tests. */
export function _resetGoldRace() { races = {}; }
