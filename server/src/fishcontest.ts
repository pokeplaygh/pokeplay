// The Fishing Contest, server side (shared fishcontest.ts has the rules). This file keeps the one
// contest that is running: when it ends, which pool it uses, every trainer's best catch, and the
// prizes. It is kept in <PP_DATA_DIR>/fishcontest.json, so a restart in the middle of a contest
// loses nothing. Pure of the room: WorldRoom starts it, tells it about catches, and pays the prizes.
import fs from "node:fs";
import path from "node:path";
import {
  FISH_CONTEST_POOLS, FISH_CONTEST_LEGENDS, FISH_CONTEST_MINUTES, contestBetter, contestSlots, contestRarity,
  type ContestEntry, type ContestPublic,
} from "@pn/shared";
import { dailyDue, dailyNextAt } from "./dailyrandom.js";

export interface Prize { item: string; qty: number }
interface State {
  until: number; startedAt: number; pool: number;
  /** this contest's legendary, and whose turn is next (index into FISH_CONTEST_LEGENDS) */
  legend: string; nextLegend: number;
  /** by wallet: that trainer's best catch */
  entries: Record<string, ContestEntry>;
  /** the pool the NEXT contest uses (they take turns) */
  nextPool: number;
  /** prizes[0]: items the WINNER also gets (beside the pack). The other two are no longer used: one winner only. */
  prizes: Prize[][];
  last?: { at: number; top: ContestEntry[] };
  /** an admin paused the automatic daily contest */
  autoOff: boolean;
}
const EMPTY = (): State => ({ until: 0, startedAt: 0, pool: 0, legend: FISH_CONTEST_LEGENDS[0], nextLegend: 0, entries: {}, nextPool: 0, prizes: [[], [], []], autoOff: false });
const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "fishcontest.json");

let state: State | null = null;
function load(): State {
  if (state) return state;
  state = EMPTY();
  try {
    const r = JSON.parse(fs.readFileSync(FILE(), "utf8"));
    if (r && typeof r === "object") {
      state = { ...EMPTY(), ...r, entries: r.entries && typeof r.entries === "object" ? r.entries : {} };
      state!.prizes = [0, 1, 2].map((i) => cleanPrizes(r.prizes?.[i]));
    }
  } catch { /* none yet */ }
  return state!;
}
function save(): void {
  try {
    const f = FILE();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + ".tmp", JSON.stringify(load()));
    fs.renameSync(f + ".tmp", f);
  } catch (e) { console.error("[fishcontest] could not save fishcontest.json", e); }
}
function cleanPrizes(v: unknown): Prize[] {
  if (!Array.isArray(v)) return [];
  return v.map((p) => ({ item: String(p?.item ?? "").trim().slice(0, 80), qty: Math.floor(Number(p?.qty)) })).filter((p) => p.item && p.qty >= 1 && p.qty <= 999).slice(0, 5);
}

export const contestOn = (now = Date.now()): boolean => load().until > now;
/** The contest's end time (0: none running, or it is over and waiting to be closed). */
export const contestUntil = (): number => load().until;
export const contestPool = (): number => load().pool;
/** What bites at the lake right now: the running contest's pool, or nothing. */
export const contestTable = (now = Date.now()) => (contestOn(now) ? contestSlots(load().pool) : []);
export const contestLegend = (now = Date.now()): string | null => (contestOn(now) && FISH_CONTEST_LEGENDS.includes(load().legend) ? load().legend : null);
/** Could this species ever bite at the lake (any pool)? For checking a wild that was already rolled. */
export const contestSpecies = (species: string): boolean => contestRarity(species) !== undefined;

/** Start a contest. `pool` 0-2 picks the pool; left out, they take turns. */
export function startContest(minutes = FISH_CONTEST_MINUTES, pool?: number, now = Date.now(), legend?: string): { ok: true; until: number; pool: number; legend: string } | { error: string } {
  const s = load();
  if (s.until > now) return { error: "A Fishing Contest is already running." };
  const mins = Math.floor(Number(minutes));
  if (!(mins >= 1 && mins <= 24 * 60)) return { error: "A contest lasts 1 to 1440 minutes." };
  const p = pool !== undefined && Number.isInteger(pool) && pool >= 0 && pool <= 2 ? pool : ((s.nextPool % 3) + 3) % 3;
  s.pool = p; s.nextPool = (p + 1) % 3;
  const li = legend && FISH_CONTEST_LEGENDS.includes(legend) ? FISH_CONTEST_LEGENDS.indexOf(legend) : ((s.nextLegend % FISH_CONTEST_LEGENDS.length) + FISH_CONTEST_LEGENDS.length) % FISH_CONTEST_LEGENDS.length;
  s.legend = FISH_CONTEST_LEGENDS[li]; s.nextLegend = (li + 1) % FISH_CONTEST_LEGENDS.length;
  s.startedAt = now; s.until = now + mins * 60_000; s.entries = {};
  save();
  return { ok: true, until: s.until, pool: p, legend: s.legend };
}

/** A trainer caught something at the lake during the contest. Kept if it beats their best so far.
 *  `place`: where their best stands now (1 = leading). */
export function recordCatch(wallet: string, entry: ContestEntry, now = Date.now()): { kept: boolean; place: number; best: ContestEntry } | null {
  const s = load();
  if (!(s.until > now) || !wallet) return null;
  const had = s.entries[wallet];
  const kept = !had || contestBetter(entry, had) > 0;
  if (kept) { s.entries[wallet] = entry; save(); }
  const best = s.entries[wallet];
  return { kept, place: standings().findIndex((e) => e.wallet === wallet) + 1, best };
}

/** Everyone's best catch, best first. */
export function standings(): (ContestEntry & { wallet: string })[] {
  return Object.entries(load().entries).map(([wallet, e]) => ({ ...e, wallet })).sort((a, b) => contestBetter(b, a));
}
export const entryOf = (wallet: string): { entry: ContestEntry; place: number } | null => {
  const i = standings().findIndex((e) => e.wallet === wallet);
  return i < 0 ? null : { entry: load().entries[wallet], place: i + 1 };
};

/** Close the contest (its time is up, or an admin stopped it). Returns the podium, with each
 *  place's prizes: the caller pays them. Null when there was nothing to close. */
export function endContest(now = Date.now()): { top: (ContestEntry & { wallet: string; prizes: Prize[] })[]; entrants: number } | null {
  const s = load();
  if (!s.until) return null;
  const all = standings();
  const top = all.slice(0, 3).map((e, i) => ({ ...e, prizes: i === 0 ? s.prizes[0] ?? [] : [] })); // one winner only (the owner)
  s.last = { at: now, top: all.slice(0, 3).map(({ wallet: _w, ...e }) => e) };
  s.until = 0; s.entries = {};
  save();
  return { top, entrants: all.length };
}

/** The automatic contest: when the next one starts, and whether it is paused. */
export const contestNextAt = (): number => dailyNextAt("fishcontest");
export const contestAuto = (): boolean => !load().autoOff;
/** Is it time for the automatic contest? Once a day at a random time (dailyrandom.ts). The day's
 *  moment is used up even when it is paused or a contest an admin started is still running: that
 *  day simply has no automatic one. */
export function contestDue(now = Date.now(), rnd: () => number = Math.random): boolean {
  const due = dailyDue("fishcontest", FISH_CONTEST_MINUTES * 60_000, now, rnd);
  const s = load();
  return due && !s.autoOff && !s.until;
}
/** Pause or resume the automatic contest. */
export function setContestAuto(on: boolean): void {
  load().autoOff = !on;
  save();
}

export function setPrizes(place: number, prizes: unknown): Prize[] | null {
  if (place !== 0) return null; // only the winner has a prize
  const s = load();
  s.prizes[place] = cleanPrizes(prizes);
  save();
  return s.prizes[place];
}
export const contestPrizes = (): Prize[][] => load().prizes;

/** What every client is told. */
export function contestPublic(now = Date.now()): ContestPublic {
  const s = load(), on = s.until > now;
  const all = on ? standings() : [];
  const p = FISH_CONTEST_POOLS[s.pool % 3];
  return {
    until: on ? s.until : 0, pool: s.pool, poolName: on ? p.name : "", legend: on ? s.legend : "",
    top: all.slice(0, 5).map(({ wallet: _w, ...e }) => e), entrants: all.length,
    prizes: s.prizes, ...(s.last ? { last: s.last } : {}),
  };
}

/** For tests. */
export function _resetContest() { state = EMPTY(); }
/** For tests: forget what is in memory, as a restart does (the next call reads the file again). */
export function _reloadContest() { state = null; }
