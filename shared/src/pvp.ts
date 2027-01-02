// The Battle Queue: player against player, as the ORIGINAL had it (PPOBuddy's "Battle Queue"
// guide and the original client's own strings).
//
//   · Modes: Ranked (your own full team of six), Random, and an unrated Casual queue.
//   · A rating that rises and falls with wins and losses; tiers Unranked, Bronze 1-3, Silver 1-3,
//     Gold 1-3, Master; PvP Tokens per match by tier; a daily payout to the top ranks; a weekly decay.
//
// Casual: real matches between two players, nothing at stake. Ranked: the rating, the tiers, the
// PvP Tokens, the daily payout and the weekly decay below. Random: both players are handed a
// generated team (server pvprandom.ts); it has its own rating and tier, the original's smaller
// token table, and needs 5 battles a week instead of 15.
//
// What the original does NOT tell us, so these are ours (agreed with the owner, 2026-12-06):
//   · every Pokémon fights at Lv100, at full health, whatever it really is (as in the Battle Tower).
//     Not so in a battle one trainer challenges another to (/battle, no wager): there each Pokémon
//     fights at its own level, still at full health (the owner, 2026-12-31);
//   · no two of one held item (not in the original's ruleset; ours). The bans and clauses of Ranked
//     are the original's own, Over Used's: server clauses.ts;
//   · the time to choose (the original had a limit; its length is not recorded);
//   · the rating itself: Elo from 1000 with K = 32, the rating each tier starts at, ten placement
//     matches before a tier shows, that 3 is the top step of a tier and 1 the bottom, that decay
//     never takes a rating below where everyone starts, and that the same two players can only
//     meet in Ranked five times a day (so a pair of accounts can't feed each other tokens).
//   · Random: that it uses the same rating rules and tier thresholds as Ranked, and that the daily
//     payout goes by the Ranked board only. (Its teams are the original's own Random Battle sets,
//     each at its set's level: server pvprandom.ts.)
// The token tables, the daily payout and the decay rule (15 battles a week, 5 points for each one
// short, Mondays 02:00 UTC) are the original's.

export type PvpMode = "casual" | "ranked" | "random";
export const PVP_MODES: PvpMode[] = ["casual", "ranked", "random"]; // the queues that are open
/** The queues that carry a rating. */
export type PvpRatedMode = "ranked" | "random";
export const PVP_RATED_MODES: PvpRatedMode[] = ["ranked", "random"];
export const pvpRated = (m: PvpMode): m is PvpRatedMode => m !== "casual";
/** Where each one's record lives in a save. */
export const PVP_SAVE_KEY: Record<PvpRatedMode, string> = { ranked: "pvp", random: "pvpRandom" };
export const PVP_LEVEL = 100;
/** How long a player has to choose, each time one is waited for. */
export const PVP_TURN_MS = 60_000;
/** Extra time before the first turn, for both screens to open. */
export const PVP_START_GRACE_MS = 15_000;

export const PVP_MODE_NAME: Record<PvpMode, string> = { casual: "Casual", ranked: "Ranked", random: "Random" };

/** Why this team can't enter that queue, or null if it can. */
export function pvpTeamProblem(team: { species: string; heldItem?: string }[], mode: PvpMode): string | null {
  if (mode === "random") return null; // nobody brings a team to a Random match
  if (!team.length) return "You have no Pokémon to battle with.";
  if (mode === "ranked" && team.length < 6) return "Ranked needs a full team of six Pokémon.";
  const species = new Set<string>(), items = new Set<string>();
  for (const m of team) {
    const sp = String(m.species).toLowerCase();
    if (species.has(sp)) return "Your team has two of the same Pokémon. Only one of each species may enter.";
    species.add(sp);
    const item = String(m.heldItem ?? "").replace(/\s*\(untradeable\)$/i, "");
    if (item) {
      if (items.has(item)) return `Two of your Pokémon hold a ${item}. Only one of each held item may enter.`;
      items.add(item);
    }
  }
  return null;
}

// --- Ranked ---------------------------------------------------------------------------------

export const PVP_START_RATING = 1000;
export const PVP_K = 32;
/** Ranked matches played before a tier is shown (and before the daily payout or decay apply). */
export const PVP_PLACEMENT = 10;
/** The same two players can meet in Ranked this many times a day (UTC). */
export const PVP_PAIR_DAILY = 5;
/** "you will be matched with players within 500 rating ... nor would you be matched with the same
 *  player twice in a row" (the original's guide). The second half is kept in server pvprank.ts. */
export const PVP_MATCH_RANGE = 500;
export const PVP_TOKEN = "PvP Token";

export type PvpFamily = "Unranked" | "Bronze" | "Silver" | "Gold" | "Master";
const TIER_FLOOR: [PvpFamily, number][] = [["Master", 1700], ["Gold", 1500], ["Silver", 1300], ["Bronze", 1100]];

/** The tier a rating shows as ("Silver 2"), and its family (which is what is paid by, and the badge). */
export function pvpTier(rating: number, played: number): { family: PvpFamily; name: string } {
  if (played < PVP_PLACEMENT) return { family: "Unranked", name: "Unranked" };
  for (const [family, floor] of TIER_FLOOR) {
    if (rating < floor) continue;
    if (family === "Master") return { family, name: "Master" };
    const step = 1 + Math.min(2, Math.floor((rating - floor) / (200 / 3))); // 1 at the bottom, 3 at the top
    return { family, name: `${family} ${step}` };
  }
  return { family: "Unranked", name: "Unranked" };
}

/** Rating points the winner takes from the loser (Elo). */
export function eloDelta(winner: number, loser: number): number {
  const expected = 1 / (1 + Math.pow(10, (loser - winner) / 400));
  return Math.max(1, Math.round(PVP_K * (1 - expected)));
}

/** PvP Tokens for a Ranked match, [win, loss], by the player's own tier (the original's table). */
export const PVP_RANKED_TOKENS: Record<PvpFamily, [number, number]> = {
  Unranked: [5, 0], Bronze: [6, 1], Silver: [9, 2], Gold: [13, 4], Master: [18, 5],
};
/** The same for a Random match (the original's table). */
export const PVP_RANDOM_TOKENS: Record<PvpFamily, [number, number]> = {
  Unranked: [3, 0], Bronze: [4, 1], Silver: [6, 2], Gold: [8, 3], Master: [10, 4],
};
/** A loss pays only if the match lasted 10 turns; a Ranked match (not a Random one) pays 1 more
 *  from 20 turns, 2 from 40. */
export function rankedTokens(family: PvpFamily, won: boolean, turns: number, mode: PvpRatedMode = "ranked"): number {
  const [win, loss] = (mode === "random" ? PVP_RANDOM_TOKENS : PVP_RANKED_TOKENS)[family];
  const base = won ? win : turns >= 10 ? loss : 0;
  return base + (mode === "ranked" ? (turns >= 40 ? 2 : turns >= 20 ? 1 : 0) : 0);
}

/** The daily payout (01:00 UTC) by rank, 1-based. */
const DAILY_TOP = [54, 49, 45, 42, 40, 38, 36, 34, 32, 30];
export function pvpDailyTokens(rank: number): number {
  if (rank < 1) return 0;
  if (rank <= 10) return DAILY_TOP[rank - 1];
  return rank <= 25 ? 25 : rank <= 50 ? 20 : rank <= 100 ? 15 : 0;
}
export const PVP_DAILY_HOUR_UTC = 1;

export const PVP_WEEK_BATTLES = 15; // "you have to at least battle 15 times a week to prevent your rating from decaying"
/** Battles a week each rated queue asks for. */
export const PVP_WEEK_NEED: Record<PvpRatedMode, number> = { ranked: PVP_WEEK_BATTLES, random: 5 };
export const PVP_DECAY_PER_BATTLE = 5;
const WEEK_MS = 7 * 86400_000;
const FIRST_MONDAY_2AM = 4 * 86400_000 + 2 * 3600_000; // 1970-01-05 02:00 UTC
/** Which week a moment falls in. Weeks turn over on Monday at 02:00 UTC. */
export const pvpWeek = (now: number): number => Math.floor((now - FIRST_MONDAY_2AM) / WEEK_MS);

export interface PvpRecord { rating: number; played: number; wins: number; losses: number; week: number; weekPlayed: number }

/** A player's Ranked record as it stands now: the stored one, with every week that has
 *  ended since it was written settled (5 points off for each battle short of 20, never below the
 *  starting rating, and only once the placement matches are done). */
export function settlePvp(stored: Partial<PvpRecord> | undefined | null, now: number, need: number = PVP_WEEK_BATTLES): PvpRecord {
  const n = (v: unknown, d = 0) => (typeof v === "number" && isFinite(v) ? v : d);
  const week = pvpWeek(now);
  const rec: PvpRecord = {
    rating: Math.round(n(stored?.rating, PVP_START_RATING)), played: Math.max(0, n(stored?.played) | 0),
    wins: Math.max(0, n(stored?.wins) | 0), losses: Math.max(0, n(stored?.losses) | 0),
    week: n(stored?.week, week) | 0, weekPlayed: Math.max(0, n(stored?.weekPlayed) | 0),
  };
  if (rec.week >= week) return rec;
  if (rec.played >= PVP_PLACEMENT && rec.rating > PVP_START_RATING) {
    const short = Math.max(0, need - rec.weekPlayed) + (week - rec.week - 1) * need;
    rec.rating = Math.max(PVP_START_RATING, rec.rating - short * PVP_DECAY_PER_BATTLE);
  }
  rec.week = week; rec.weekPlayed = 0;
  return rec;
}

/** Two records after a Ranked match between them. The winner is 0, 1, or null for a draw (nothing moves
 *  but the count of battles). Tokens go by the tier each player held going in. */
export function rankedResult(a: PvpRecord, b: PvpRecord, winner: 0 | 1 | null, turns: number, mode: PvpRatedMode = "ranked"): { records: [PvpRecord, PvpRecord]; delta: [number, number]; tokens: [number, number] } {
  const recs: [PvpRecord, PvpRecord] = [{ ...a }, { ...b }];
  const delta: [number, number] = [0, 0], tokens: [number, number] = [0, 0];
  for (const r of recs) { r.played++; r.weekPlayed++; }
  if (winner !== null) {
    const l = (1 - winner) as 0 | 1;
    const d = eloDelta(recs[winner].rating, recs[l].rating);
    delta[winner] = d; delta[l] = -d;
    const before = [a, b]; // the tier each held going in
    tokens[winner] = rankedTokens(pvpTier(before[winner].rating, before[winner].played).family, true, turns, mode);
    tokens[l] = rankedTokens(pvpTier(before[l].rating, before[l].played).family, false, turns, mode);
    recs[winner].rating += d; recs[winner].wins++;
    recs[l].rating -= d; recs[l].losses++;
  }
  return { records: recs, delta, tokens };
}

// --- Doubles and triples ----------------------------------------------------------------------
/** '/battle "username" 2 - To battle another player in doubles format', '... 3 - ... in triples
 *  format' (the original's guide). BUILT BUT NOT RELEASED: while this is false only an admin can
 *  start one (to test it) and everyone else's /battle is singles. Casual only: nothing is won or
 *  lost. The server runs them in multi.ts on MultiBattle (server-battle.ts); the client's screen
 *  is client/src/multi.ts, a plain test screen, not the finished battle screen. */
export const MULTI_BATTLES_OPEN = false;
export type MultiSize = 2 | 3;
export const MULTI_NAME: Record<MultiSize, string> = { 2: "Double", 3: "Triple" };

export interface MultiActive { species: string; name: string; level: number; hp: number; maxHp: number; status: string; shiny?: boolean; form?: string; /** stat stages that are not 0 */ boosts?: Record<string, number> }
/** Something to animate on one Pokémon: it attacks, is hit, is healed, faints, comes in, or a stat of its goes up or down. */
export interface MultiFx { kind: "move" | "hit" | "heal" | "faint" | "enter" | "up" | "down"; who: "me" | "foe"; slot: number }
/** One beat of a turn: its lines, whose action it was, the field as it is AFTER it, and what to animate. */
export interface MultiStep { events: string[]; side?: "me" | "foe"; me: (MultiActive | null)[]; foe: (MultiActive | null)[]; fx: MultiFx[] }
export interface MultiMove {
  slot: number; id: string; name: string; type: string; pp: number; maxPp: number; disabled: boolean;
  /** Does the player have to pick who it is aimed at? `target` is the simulator's kind of target. */
  aim: boolean; target: string;
}
/** One of the player's Pokémon on the field that must act now: pick a move, or send in another. */
export interface MultiAsk { slot: number; kind: "move" | "switch"; moves: MultiMove[]; canMega: boolean; trapped: boolean }
export interface MultiSnapshot {
  size: MultiSize; turn: number;
  /** The field, by slot. null: nobody stands there (fainted, with nothing left to send in). */
  me: (MultiActive | null)[]; foe: (MultiActive | null)[];
  myParty: { index: number; species: string; name: string; level: number; hp: number; maxHp: number; fainted: boolean; active: boolean; status: string }[];
  foeParty: { fainted: boolean }[];
  /** What this player must choose now, in order. Empty: nothing (the other player is choosing). */
  ask: MultiAsk[];
  result: "win" | "lose" | "draw" | null;
}
/** One answer per entry of `ask`. A move's `target`: 1, 2, 3 = that slot of the other side;
 *  -1, -2, -3 = that slot of one's own. Only for a move with `aim`. */
export type MultiChoice = { kind: "move"; move: number; target?: number; mega?: boolean } | { kind: "switch"; to: number };
/** What the server sends a player each time something changes. */
/** How long the screen takes over a turn: per line, for an HP bar to drain, for a faint. The
 *  server adds this to the time to choose, so that watching the turn costs the player nothing. */
export const MULTI_LINE_MS = 800, MULTI_HP_MS = 500, MULTI_FAINT_MS = 550;
export const multiPlayMs = (steps: MultiStep[] | undefined): number => Math.min(60_000, (steps ?? []).reduce((t, s) =>
  t + s.events.length * MULTI_LINE_MS + (s.fx.some((f) => f.kind === "hit" || f.kind === "heal") ? MULTI_HP_MS : 0) + (s.fx.some((f) => f.kind === "faint") ? MULTI_FAINT_MS : 0), 0));
/** `events`: every line of what happened. `steps`: the same turn beat by beat, to animate (then
 *  `closing` holds the lines that come after the last beat, e.g. who won). */
export interface MultiState { size: MultiSize; opponent: string; events: string[]; steps?: MultiStep[]; closing?: string[]; snapshot: MultiSnapshot; left: number }
