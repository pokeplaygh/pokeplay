// The Battle Queue: the server's side (rules and sources in shared pvp.ts).
//
// Who is waiting, who is fighting whom, and whose turn it is to choose all live here, in the
// process. A match is two seats and one PvpBattle. A seat is a connected player: the server's own
// copy of their team (never the client's), and a way to send to them.
//
// Nothing a match does touches a save. Both teams fight at Lv100 and at full health, and walk out
// exactly as they walked in. (Ratings and PvP Tokens come with the Ranked queue.)
import { PVP_LEVEL, PVP_MATCH_RANGE, PVP_START_GRACE_MS, PVP_TURN_MS, pvpTeamProblem, type PvpMode } from "@pn/shared";
import { PvpBattle, type InMon } from "./server-battle.js";
import { randomTeam } from "./pvprandom.js";
import type { SrvMon } from "./progression.js";
import { formatProblem, formatRules, formatTeam, type PvpFormat } from "./clauses.js";

export interface Seat {
  sid: string; wallet: string; name: string;
  rating?: number; // Ranked and Random: who is matched with whom goes by this
  /** The original's option "allowBattleQueueClanMates", switched off: never matched with a clan mate. */
  noClanMates?: boolean;
  /** The address they play from, if known (ip.ts): two on the same one are never matched. */
  ip?: string;
  team: InMon[];
  send: (type: string, msg: unknown) => void;
}
export interface Match {
  mode: PvpMode | "tournament" | "clanwar";
  /** The level both teams wear; 0 = each Pokémon's own (a challenge between two trainers). */
  level: number;
  /** The format whose bans and clauses it is fought under (clauses.ts); none for Casual and Random. */
  format?: PvpFormat;
  /** Time for a turn, where it is not the usual (Clan Wars: 30 seconds). */
  turnMs?: number;
  /** A tournament's own hook: called when this match ends, before the room's. */
  onEnd?: (match: Match) => void;
  seats: [Seat, Seat];
  battle: PvpBattle;
  deadline: number;
  timer: ReturnType<typeof setTimeout> | null;
  over: boolean;
  /** Either player has made a move: the match is under way, and can no longer be called off. */
  begun?: boolean;
  /** Something is staked on it (a wager): it can never be called off, only forfeited. */
  staked?: boolean;
  /** Set when it ends: who won (null = nobody), and why. */
  outcome?: { winner: 0 | 1 | null; why: "battle" | "forfeit" | "timeout" | "left" | "cancelled"; by?: 0 | 1 /* cancelled: who could not play */ };
}

const queues: Record<PvpMode, Seat[]> = { casual: [], ranked: [], random: [] };
const matches = new Map<string, Match>(); // by either seat's session id

/** A stored party as it enters a match: Lv100 (Lv5 in a Little Cup tournament), full health, its
 *  own moves at full PP. "own" keeps each Pokémon's real level: a battle one trainer challenges
 *  another to (the owner, 2026-12-31); the queues, tournaments, Clan Wars and wagers stay flat. */
export function pvpTeam(stored: SrvMon[], level: number | "own" = PVP_LEVEL): InMon[] {
  return stored.map((m) => ({
    species: m.species, name: m.name, level: level === "own" ? Math.max(1, Math.min(100, Math.floor(Number(m.level) || 1))) : level, hp: 1, maxHp: 1,
    moves: m.moves.map((mv) => ({ id: mv.id, pp: mv.maxPp, maxPp: mv.maxPp })),
    ivs: m.ivs, evs: m.evs, item: m.heldItem, nature: m.nature, ability: m.ability,
    shiny: !!m.shiny, happiness: m.happiness, form: m.form,
  }));
}

export const matchOf = (sid: string): Match | undefined => matches.get(sid);
export const queuedIn = (sid: string): PvpMode | null =>
  (Object.keys(queues) as PvpMode[]).find((m) => queues[m].some((s) => s.sid === sid)) ?? null;
export const queueSize = (mode: PvpMode): number => queues[mode].length;

function tellQueue(mode: PvpMode) {
  for (const s of queues[mode]) s.send("pvp:queue", { mode, size: queues[mode].length });
}

/** Take a player out of whatever queue they are in. */
export function leaveQueue(sid: string): void {
  for (const mode of Object.keys(queues) as PvpMode[]) {
    const i = queues[mode].findIndex((s) => s.sid === sid);
    if (i < 0) continue;
    const [gone] = queues[mode].splice(i, 1);
    gone.send("pvp:queue", { mode: null, size: 0 });
    tellQueue(mode);
  }
}

/** Join a queue. `stored` is the server's copy of the party. `busy` says whether a player is in
 *  some other battle right now (they are passed over until they are not). */
export function joinQueue(mode: PvpMode, who: Omit<Seat, "team">, stored: SrvMon[], busy: (sid: string) => boolean, now = Date.now()): { error?: string } {
  if (matches.has(who.sid)) return { error: "You are already in a match." };
  if (busy(who.sid)) return { error: "Finish your battle first." };
  const problem = pvpTeamProblem(stored, mode);
  if (problem) return { error: problem };
  // "Battle Queue share the same bans and clauses as Overused" (the original's PVP Formats topic).
  if (mode === "ranked") { const broken = formatProblem(stored, "ou", "Ranked battles"); if (broken) return { error: broken }; }
  leaveQueue(who.sid);
  // One seat per wallet: a second window of the same account takes the place of the first.
  for (const m of Object.keys(queues) as PvpMode[]) queues[m] = queues[m].filter((s) => s.wallet !== who.wallet);
  queues[mode].push({ ...who, team: mode === "random" ? randomTeam() : pvpTeam(stored) }); // Random: a team is handed out
  tellQueue(mode);
  pair(mode, busy, now);
  return {};
}

/** The rated queues: may these two be matched? (pvprank.ts: the same pair, only so often a day.) */
let pairRule: ((a: Seat, b: Seat, now: number, mode: PvpMode) => boolean) | null = null;
export function setPairRule(fn: typeof pairRule) { pairRule = fn; }

/** Are these two in the same clan? (The room answers.) Two clan mates are matched only when both
 *  allow it. */
let sameClan: ((a: Seat, b: Seat) => boolean) | null = null;
export function setSameClan(fn: typeof sameClan) { sameClan = fn; }
// "...but won't match you with players from the same IP"
const kept = (a: Seat, b: Seat): boolean => (!!a.ip && a.ip === b.ip) || (!!(a.noClanMates || b.noClanMates) && !!sameClan?.(a, b));

/** Who to match. Casual: the two who have waited longest. Ranked and Random: the two closest in rating
 *  among those allowed to meet. */
function pick(mode: PvpMode, free: Seat[], now: number): [Seat, Seat] | null {
  if (free.length < 2) return null;
  if (mode === "casual") {
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) if (!kept(free[i], free[j])) return [free[i], free[j]];
    return null;
  }
  let best: [Seat, Seat] | null = null, gap = Infinity;
  for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
    if (kept(free[i], free[j]) || (pairRule && !pairRule(free[i], free[j], now, mode))) continue;
    const g = Math.abs((free[i].rating ?? 0) - (free[j].rating ?? 0));
    if (g > PVP_MATCH_RANGE) continue;
    if (g < gap) { gap = g; best = [free[i], free[j]]; }
  }
  return best;
}

function pair(mode: PvpMode, busy: (sid: string) => boolean, now: number) {
  const q = queues[mode];
  for (;;) {
    const found = pick(mode, q.filter((s) => !busy(s.sid) && !matches.has(s.sid)), now);
    if (!found) return;
    const [a, b] = found;
    q.splice(q.indexOf(a), 1);
    q.splice(q.indexOf(b), 1);
    a.send("pvp:queue", { mode: null, size: 0 });
    b.send("pvp:queue", { mode: null, size: 0 });
    tellQueue(mode);
    startMatch(mode, a, b, now, mode === "ranked" ? { format: "ou" } : {});
  }
}

/** Open a match between two seats (the queues do; so does a tournament round). Null if the battle
 *  could not be built. */
export function startMatch(mode: Match["mode"], a: Seat, b: Seat, now: number, opts: { level?: number; turnMs?: number; format?: PvpFormat; staked?: boolean; onEnd?: (match: Match) => void } = {}): Match | null {
  let battle: PvpBattle;
  try { battle = opts.format ? new PvpBattle([formatTeam(a.team, opts.format), formatTeam(b.team, opts.format)], formatRules(opts.format))
      : mode === "random" ? new PvpBattle([a.team, b.team], formatRules("ubers")) // the global Sleep clause; its sets are the original's own
      : new PvpBattle([a.team, b.team]); }
  catch (e: any) {
    console.warn("[pvp] could not start a match:", e?.message);
    for (const s of [a, b]) s.send("pvp:error", { error: "The match could not start." });
    return null;
  }
  const level = opts.level ?? PVP_LEVEL;
  const match: Match = { mode, level, turnMs: opts.turnMs, format: opts.format, staked: opts.staked, onEnd: opts.onEnd, seats: [a, b], battle, deadline: 0, timer: null, over: false };
  matches.set(a.sid, match); matches.set(b.sid, match);
  arm(match, now, PVP_START_GRACE_MS);
  a.send("pvp:found", { mode, opponent: b.name, level });
  b.send("pvp:found", { mode, opponent: a.name, level });
  return match;
}

function arm(match: Match, now: number, extra = 0) {
  if (match.timer) clearTimeout(match.timer);
  const turn = match.turnMs ?? PVP_TURN_MS;
  match.deadline = now + turn + extra;
  match.timer = setTimeout(() => timeUp(match), turn + extra);
  (match.timer as any)?.unref?.();
}

const seatIndex = (match: Match, sid: string): 0 | 1 => (match.seats[0].sid === sid ? 0 : 1);
const left = (match: Match, now: number) => Math.max(0, match.deadline - now);

/** A player's battle screen is open: send them the battle as it stands. */
export function ready(sid: string, now = Date.now()): void {
  const match = matches.get(sid);
  if (!match || match.over) return;
  const i = seatIndex(match, sid), me = match.seats[i], foe = match.seats[1 - i];
  const snap = match.battle.snapshot(i);
  me.send("battle:update", {
    events: [`${foe.name} wants to battle!`, `${foe.name} sent out ${snap.foe.name}!`, `Go! ${snap.me.name}!`, ...match.battle.opening(i)],
    snapshot: snap, left: left(match, now),
  });
}

function finish(match: Match, winner: 0 | 1 | null, why: NonNullable<Match["outcome"]>["why"], lines: [string[], string[]], steps?: [unknown[], unknown[]], by?: 0 | 1) {
  if (match.over) return;
  match.over = true;
  match.outcome = { winner, why, by };
  if (match.timer) clearTimeout(match.timer);
  match.timer = null;
  for (const i of [0, 1] as const) {
    const s = match.seats[i];
    matches.delete(s.sid);
    s.send("battle:update", {
      events: [...(steps ? (steps[i] as { events: string[] }[]).flatMap((st) => st.events) : []), ...lines[i]],
      steps: steps ? [...steps[i], { events: lines[i], meHpAfter: null, foeHpAfter: null }] : undefined,
      snapshot: match.battle.snapshot(i),
      result: winner === null ? "draw" : winner === i ? "win" : "lose",
    });
  }
  try { match.onEnd?.(match); } catch (e: any) { console.warn("[pvp] a match's own hook failed:", e?.message); }
  onFinish?.(match);
}

/** End a match from outside (a tournament calls time on one that has gone on too long). */
export function endMatch(match: Match, winner: 0 | 1 | null, lines: [string[], string[]]): void {
  finish(match, winner, "timeout", lines);
}

/** Called when a match ends (the Ranked queue will pay from here). */
let onFinish: ((match: Match) => void) | null = null;
export function setOnFinish(fn: ((match: Match) => void) | null) { onFinish = fn; }

/** Time ran out: whoever was being waited for loses. Both, and nobody wins. */
export function timeUp(match: Match): void {
  if (match.over) return;
  const late = ([0, 1] as const).filter((i) => match.battle.owes(i));
  if (late.length !== 1) {
    return finish(match, null, "timeout", [["Time ran out. The match is a draw."], ["Time ran out. The match is a draw."]]);
  }
  const l = late[0], w = (1 - l) as 0 | 1;
  const lines: [string[], string[]] = [[], []];
  lines[l] = ["You ran out of time and lost the match."];
  lines[w] = [`${match.seats[l].name} ran out of time. You won the match!`];
  finish(match, w, "timeout", lines);
}

/** A choice from a player's battle screen (the same message a single-player battle sends). */
export function choose(sid: string, msg: { kind?: string; arg?: number; mega?: boolean }, now = Date.now()): void {
  const match = matches.get(sid);
  if (!match || match.over) return;
  const i = seatIndex(match, sid), o = (1 - i) as 0 | 1;
  const me = match.seats[i], foe = match.seats[o];
  if (msg.kind === "run") {
    const lines: [string[], string[]] = [[], []];
    lines[i] = ["You forfeited the match."];
    lines[o] = [`${me.name} forfeited. You won the match!`];
    return finish(match, o, "forfeit", lines);
  }
  if (msg.kind !== "move" && msg.kind !== "switch") {
    return me.send("battle:update", { events: ["There's no using items in a match!"], snapshot: match.battle.snapshot(i), left: left(match, now) });
  }
  const r = match.battle.choose(i, msg.kind, (msg.arg ?? 0) | 0, !!msg.mega);
  if (!r.ok) return me.send("battle:update", { events: ["You can't do that right now."], snapshot: match.battle.snapshot(i), left: left(match, now) });
  match.begun = true;
  if (!r.turn) return; // waiting for the other player; the answer comes when they have chosen
  if (match.battle.ended()) {
    const w = match.battle.winner();
    const lines: [string[], string[]] = w === null
      ? [["The match is a draw."], ["The match is a draw."]]
      : [[w === 0 ? "You won the match!" : `${match.seats[1].name} won the match.`], [w === 1 ? "You won the match!" : `${match.seats[0].name} won the match.`]];
    return finish(match, w, "battle", lines, r.turn.steps);
  }
  arm(match, now);
  for (const k of [0, 1] as const) {
    const steps = r.turn.steps[k];
    match.seats[k].send("battle:update", { events: steps.flatMap((s) => s.events), steps, snapshot: match.battle.snapshot(k), left: left(match, now) });
  }
  void foe;
}

/** The found match can't be played by this player after all (they were busy when it came). */
export function decline(sid: string): void {
  const match = matches.get(sid);
  if (!match || match.over) return;
  const i = seatIndex(match, sid);
  // SECURITY (audit 2026-12-17): "could not make it" is for the moment a match is found. Once a move
  // has been made it is a match, and calling it off is a forfeit: this message used to cancel a
  // rated match one turn before losing it, with no loss and nothing for the other trainer.
  // A wager (review 2026-12-23): the stakes are held and both leads are on show, so backing out there
  // was a free look at the other trainer's team, as often as wanted. It is a forfeit from the start.
  if (match.begun || match.staked) return choose(sid, { kind: "run" });
  const lines: [string[], string[]] = [[], []];
  lines[i] = ["The match was cancelled."];
  lines[1 - i] = [`${match.seats[i].name} could not make it. The match was cancelled.`];
  finish(match, null, "cancelled", lines, undefined, i);
}

/** A player is gone (disconnected, closed the tab): out of the queue, and a match in progress is lost. */
export function drop(sid: string): void {
  leaveQueue(sid);
  const match = matches.get(sid);
  if (!match || match.over) return;
  const i = seatIndex(match, sid), o = (1 - i) as 0 | 1;
  const lines: [string[], string[]] = [[], []];
  lines[i] = ["You left the match."];
  lines[o] = [`${match.seats[i].name} left. You won the match!`];
  finish(match, o, "left", lines);
}

/** Every match in progress, each once. */
export function liveMatches(): Match[] { return [...new Set(matches.values())].filter((m) => !m.over); }

/** Call every match in progress off, with no result (the game is being closed or put under
 *  maintenance, the owner 2026-12-31). Nobody wins and nobody loses: a wager's own hook pays both
 *  stakes back, a rated match changes no rating. ONLY the server calls this, when the admin switches
 *  the game off: nothing a player sends can reach it, so it is no way out of a losing match. */
export function voidAll(line: string): Match[] {
  const all = liveMatches();
  for (const m of all) finish(m, null, "cancelled", [[line], [line]]);
  return all;
}

/** For tests. */
export function resetPvp(): void {
  for (const m of new Set(matches.values())) if (m.timer) clearTimeout(m.timer);
  matches.clear();
  for (const mode of Object.keys(queues) as PvpMode[]) queues[mode] = [];
  onFinish = null;
  pairRule = null;
}
