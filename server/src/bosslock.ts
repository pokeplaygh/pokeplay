// The wait after losing to a Gym Leader or the Elite Four, and the Elite Four as one run.
//
// The owner, 2026-12-24: "when fighting elite 4 members or gym members and you are defeated, you
// have to wait 15 minutes before u can retry. make it so when u lose to any elite 4 member u get
// kicked out and have to do the whole e4 again". Until then the wait lived in the client alone
// (state.ts COOLDOWN), so reloading the page or a modified client skipped it, and nothing made a
// trainer start a league over.
//
// Two server-owned fields on the stored save:
//   bossLock: key → epoch ms until that fight is offered again. A Gym Leader's key is his own
//             (rematch.ts trainerKey); a whole league shares one ("e4:Kanto").
//   e4Run:    league → how many of its rooms were won in the run that is going on.
// Pure functions on a save: the room calls them and writes the patches.
import { BOSS_RETRY_MS, e4Place } from "@pn/shared";
import { trainerKey } from "./rematch.js";

export const LOCK_FIELD = "bossLock";
export const RUN_FIELD = "e4Run";

const rec = (save: unknown, field: string): Record<string, number> => {
  const p = (save as any)?.[field];
  return p && typeof p === "object" && !Array.isArray(p) ? p : {};
};
const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60_000));

/** The fight a battle:start names, if it is one these rules cover. `leader`: a Gym Leader. */
export interface BossFight { key: string; league?: string; step?: number }
export function bossFightOf(map: string | undefined, at: { x: number; y: number } | undefined, leader: boolean): BossFight | null {
  const e4 = e4Place(map);
  if (e4?.battle) return { key: `e4:${e4.league}`, league: e4.league, step: e4.step };
  return leader ? { key: trainerKey(map, at) } : null;
}

/** May this fight start now? A refusal carries what to tell the trainer, until when, and whether
 *  they are to be shown out of the league. */
export function bossGate(save: unknown, f: BossFight, now: number): { text: string; until: number; out: boolean } | null {
  const until = Number(rec(save, LOCK_FIELD)[f.key]) || 0;
  if (until > now) {
    const m = minutes(until - now);
    return { until, out: !!f.league, text: f.league
      ? `You were defeated by the Elite Four. You can challenge them again in ${m} minute${m === 1 ? "" : "s"}.`
      : `You were defeated here. You can challenge this Gym Leader again in ${m} minute${m === 1 ? "" : "s"}.` };
  }
  if (f.league && (f.step ?? 0) > 0 && (Number(rec(save, RUN_FIELD)[f.league]) || 0) < (f.step ?? 0))
    return { until: 0, out: true, text: "The Elite Four must be challenged from the first room." };
  return null;
}

/** The fight begins: walking up to a league's first member starts a new run. */
export function bossStartPatch(save: unknown, f: BossFight): Record<string, unknown> | null {
  if (!f.league || f.step !== 0) return null;
  return { [RUN_FIELD]: { ...rec(save, RUN_FIELD), [f.league]: 0 } };
}

/** Won: the run moves on a room (the Champion's ends it). */
export function bossWonPatch(save: unknown, f: BossFight, rooms: number): Record<string, unknown> | null {
  if (!f.league) return null;
  const run = { ...rec(save, RUN_FIELD) };
  if ((f.step ?? 0) + 1 >= rooms) delete run[f.league]; else run[f.league] = Math.max(Number(run[f.league]) || 0, (f.step ?? 0) + 1);
  return { [RUN_FIELD]: run };
}

/** Lost (or left in the middle of it): the wait starts, and a league's run is over. */
export function bossLostPatch(save: unknown, f: BossFight, now: number): Record<string, unknown> {
  const lock: Record<string, number> = {};
  for (const [k, until] of Object.entries(rec(save, LOCK_FIELD))) if (Number(until) > now) lock[k] = Number(until);
  lock[f.key] = now + BOSS_RETRY_MS;
  const out: Record<string, unknown> = { [LOCK_FIELD]: lock };
  if (f.league) { const run = { ...rec(save, RUN_FIELD) }; delete run[f.league]; out[RUN_FIELD] = run; }
  return out;
}

/** Standing in a league room this save has not fought its way to (a run that ended in a defeat or
 *  a dropped connection, or a hand-edited position)? Then the league it is shown out of. */
export function e4Stray(save: unknown, map: string | null | undefined): string | null {
  const p = e4Place(map);
  if (!p || p.need === 0) return null;
  return (Number(rec(save, RUN_FIELD)[p.league]) || 0) < p.need ? p.league : null;
}
