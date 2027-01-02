// Double and triple battles between two players: the matches (the battle itself is MultiBattle in
// server-battle.ts; the rule that keeps them unreleased is MULTI_BATTLES_OPEN in shared pvp.ts).
//
// Started only by an accepted /battle challenge (WorldRoom). Casual: both teams fight at their
// own levels and at full health, nothing is won or lost, and no save is touched. A seat is a connected
// player, as in pvp.ts. Kept apart from pvp.ts because what a player sends (an answer for each of
// their Pokémon on the field) and what they are sent back are different.
import { PVP_START_GRACE_MS, PVP_TURN_MS, multiPlayMs, type MultiChoice, type MultiSize, type MultiState, type MultiStep } from "@pn/shared";
import { MultiBattle } from "./server-battle.js";
import type { Seat } from "./pvp.js";

export interface MultiMatch {
  size: MultiSize;
  seats: [Seat, Seat];
  battle: MultiBattle;
  deadline: number;
  timer: ReturnType<typeof setTimeout> | null;
  over: boolean;
  outcome?: { winner: 0 | 1 | null; why: "battle" | "forfeit" | "timeout" | "left" | "cancelled" };
}

const matches = new Map<string, MultiMatch>(); // by either seat's session id
export const multiOf = (sid: string): MultiMatch | undefined => matches.get(sid);
const seatIndex = (m: MultiMatch, sid: string): 0 | 1 => (m.seats[0].sid === sid ? 0 : 1);

function tell(m: MultiMatch, events: [string[], string[]], now: number, steps?: [MultiStep[], MultiStep[]]) {
  for (const i of [0, 1] as const) {
    const state: MultiState = { size: m.size, opponent: m.seats[1 - i].name, events: events[i], ...(steps ? { steps: steps[i] } : {}), snapshot: m.battle.snapshot(i), left: Math.max(0, m.deadline - now) };
    m.seats[i].send("multi:state", state);
  }
}

function arm(m: MultiMatch, now: number, extra = 0) {
  if (m.timer) clearTimeout(m.timer);
  m.deadline = now + PVP_TURN_MS + extra;
  m.timer = setTimeout(() => timeUp(m), PVP_TURN_MS + extra);
  (m.timer as any)?.unref?.();
}

/** Open a match. Null if the battle could not be built. */
export function startMulti(size: MultiSize, a: Seat, b: Seat, now: number): MultiMatch | null {
  let battle: MultiBattle;
  try { battle = new MultiBattle([a.team, b.team], size); }
  catch (e: any) {
    console.warn("[multi] could not start a match:", e?.message);
    for (const s of [a, b]) s.send("pvp:error", { error: "The match could not start." });
    return null;
  }
  const m: MultiMatch = { size, seats: [a, b], battle, deadline: 0, timer: null, over: false };
  matches.set(a.sid, m); matches.set(b.sid, m);
  arm(m, now, PVP_START_GRACE_MS);
  tell(m, [[`${b.name} wants to battle!`], [`${a.name} wants to battle!`]], now);
  return m;
}

/** A player's screen (re)opened: send the battle as it stands. */
export function readyMulti(sid: string, now: number): void {
  const m = matches.get(sid);
  if (!m || m.over) return;
  const i = seatIndex(m, sid);
  m.seats[i].send("multi:state", { size: m.size, opponent: m.seats[1 - i].name, events: [], snapshot: m.battle.snapshot(i), left: Math.max(0, m.deadline - now) } satisfies MultiState);
}

function finish(m: MultiMatch, winner: 0 | 1 | null, why: NonNullable<MultiMatch["outcome"]>["why"], lines: [string[], string[]], steps?: [MultiStep[], MultiStep[]], closing?: [string[], string[]]) {
  if (m.over) return;
  m.over = true;
  m.outcome = { winner, why };
  if (m.timer) clearTimeout(m.timer);
  m.timer = null;
  for (const i of [0, 1] as const) {
    const s = m.seats[i];
    matches.delete(s.sid);
    const snapshot = m.battle.snapshot(i);
    snapshot.ask = [];
    snapshot.result = winner === null ? "draw" : winner === i ? "win" : "lose"; // a forfeit ends it without the simulator knowing
    s.send("multi:state", { size: m.size, opponent: m.seats[1 - i].name, events: lines[i], ...(steps ? { steps: steps[i], closing: closing?.[i] ?? [] } : {}), snapshot, left: 0 } satisfies MultiState);
  }
}

/** Time ran out: whoever was being waited for loses. Both, and nobody wins. */
export function timeUp(m: MultiMatch): void {
  if (m.over) return;
  const late = ([0, 1] as const).filter((i) => m.battle.owes(i));
  if (late.length !== 1) return finish(m, null, "timeout", [["Time ran out. The match is a draw."], ["Time ran out. The match is a draw."]]);
  const l = late[0], w = (1 - l) as 0 | 1;
  const lines: [string[], string[]] = [[], []];
  lines[l] = ["You ran out of time and lost the match."];
  lines[w] = [`${m.seats[l].name} ran out of time. You won the match!`];
  finish(m, w, "timeout", lines);
}

/** A player's answers for this turn. */
export function chooseMulti(sid: string, choices: MultiChoice[], now: number): void {
  const m = matches.get(sid);
  if (!m || m.over) return;
  const i = seatIndex(m, sid);
  const r = m.battle.choose(i, choices);
  if (!r.ok) return m.seats[i].send("multi:state", { size: m.size, opponent: m.seats[1 - i].name, events: ["You can't do that right now."], snapshot: m.battle.snapshot(i), left: Math.max(0, m.deadline - now) } satisfies MultiState);
  if (!r.events) return readyMulti(sid, now); // waiting for the other player
  if (m.battle.ended()) {
    const w = m.battle.winner();
    const end = (k: 0 | 1) => (w === null ? "The match is a draw." : w === k ? "You won the match!" : `${m.seats[1 - k].name} won the match.`);
    return finish(m, w, "battle", [[...r.events[0], end(0)], [...r.events[1], end(1)]], r.steps, [[end(0)], [end(1)]]);
  }
  arm(m, now, Math.max(multiPlayMs(r.steps?.[0]), multiPlayMs(r.steps?.[1]))); // the minute starts when the turn has played
  tell(m, r.events, now, r.steps);
}

export function forfeitMulti(sid: string): void {
  const m = matches.get(sid);
  if (!m || m.over) return;
  const i = seatIndex(m, sid), o = (1 - i) as 0 | 1;
  const lines: [string[], string[]] = [[], []];
  lines[i] = ["You forfeited the match."];
  lines[o] = [`${m.seats[i].name} forfeited. You won the match!`];
  finish(m, o, "forfeit", lines);
}

/** A player is gone: a match in progress is lost. */
export function dropMulti(sid: string): void {
  const m = matches.get(sid);
  if (!m || m.over) return;
  const i = seatIndex(m, sid), o = (1 - i) as 0 | 1;
  const lines: [string[], string[]] = [[], []];
  lines[i] = ["You left the match."];
  lines[o] = [`${m.seats[i].name} left. You won the match!`];
  finish(m, o, "left", lines);
}

/** Every double or triple battle in progress, each once. */
export function liveMulti(): MultiMatch[] { return [...new Set(matches.values())].filter((m) => !m.over); }

/** Call them all off with no result (the game is being closed: see pvp.ts voidAll). */
export function voidAllMulti(line: string): number {
  const all = liveMulti();
  for (const m of all) finish(m, null, "cancelled", [[line], [line]]);
  return all.length;
}

/** For tests. */
export function resetMulti(): void {
  for (const m of new Set(matches.values())) if (m.timer) clearTimeout(m.timer);
  matches.clear();
}
