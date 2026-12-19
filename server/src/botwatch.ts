// Bot watch (2026-12-16): notices play that looks scripted and writes it to the 🛡 Moderation tab
// as "Flagged" for a moderator to look at. It NEVER mutes, kicks or bans on its own: a flag is only
// a reason to go and watch that trainer.
//
// Two signs, both things a person at the keyboard doesn't do:
//  - NONSTOP: moving or battling for NONSTOP_MS without one break of BREAK_MS. (The AFK kick already
//    removes idle players, so this counts real activity only.)
//  - STEADY: the time from a battle opening to the first move picked. A person varies by seconds
//    from one battle to the next; a script answers after the same delay every time. The last
//    STEADY_N battles in a row this alike (spread under STEADY_CV of the average) is flagged.
//
// Kept per wallet, so reconnecting doesn't reset the nonstop clock. Staff are never watched (the
// room doesn't call in for them).

export const NONSTOP_MS = 6 * 3600_000;
export const BREAK_MS = 10 * 60_000;
export const STEADY_N = 30;
/** Spread (standard deviation ÷ average) below which reactions count as machine-steady. */
export const STEADY_CV = 0.06;
/** A first move picked later than this is a person thinking (or away): it is not counted. */
const STEADY_MAX_MS = 30_000;
/** The same flag for the same trainer is written at most this often. */
export const REFLAG_MS = 3 * 3600_000;

export interface BotFlag { kind: "nonstop" | "steady"; detail: string }

interface Watch {
  since: number;       // when the current unbroken stretch of play began
  last: number;        // the last activity
  opened: number;      // when the current battle opened (0 = none waiting for its first move)
  reacts: number[];    // the last STEADY_N "battle opened → first move" times, in ms
  flagged: Partial<Record<BotFlag["kind"], number>>;
}

const watches = new Map<string, Watch>();
let calls = 0;

function get(key: string, now: number): Watch {
  let w = watches.get(key);
  if (!w) { w = { since: now, last: now, opened: 0, reacts: [], flagged: {} }; watches.set(key, w); }
  return w;
}

function flag(w: Watch, kind: BotFlag["kind"], detail: string, now: number): BotFlag | null {
  if (now - (w.flagged[kind] ?? -Infinity) < REFLAG_MS) return null;
  w.flagged[kind] = now;
  return { kind, detail };
}

const span = (ms: number) => `${Math.floor(ms / 3600_000)}h ${String(Math.floor((ms % 3600_000) / 60_000)).padStart(2, "0")}m`;

/** Any activity: a step, a battle starting, a move picked. */
export function noteActivity(key: string, now = Date.now()): BotFlag | null {
  if (++calls % 10_000 === 0) pruneBotWatch(now);
  const w = get(key, now);
  if (now - w.last >= BREAK_MS) w.since = now;
  w.last = now;
  const run = now - w.since;
  return run >= NONSTOP_MS ? flag(w, "nonstop", `playing nonstop for ${span(run)} without a 10-minute break`, now) : null;
}

/** A battle opened: start the clock for its first move. */
export function noteBattleOpen(key: string, now = Date.now()): BotFlag | null {
  const w = get(key, now);
  w.opened = now;
  return noteActivity(key, now);
}

/** A move was picked in a battle: the first one after it opened is timed. */
export function noteBattleChoice(key: string, now = Date.now()): BotFlag | null {
  const w = get(key, now);
  const first = w.opened ? now - w.opened : -1;
  w.opened = 0;
  const busy = noteActivity(key, now);
  if (first < 0 || first > STEADY_MAX_MS) return busy;
  w.reacts.push(first);
  if (w.reacts.length > STEADY_N) w.reacts.shift();
  if (w.reacts.length < STEADY_N) return busy;
  const avg = w.reacts.reduce((a, b) => a + b, 0) / w.reacts.length;
  const sd = Math.sqrt(w.reacts.reduce((a, b) => a + (b - avg) ** 2, 0) / w.reacts.length);
  if (avg > 0 && sd / avg < STEADY_CV) {
    const f = flag(w, "steady", `picked the first move of ${STEADY_N} battles in a row after almost the same delay (${(avg / 1000).toFixed(2)}s ± ${(sd / 1000).toFixed(2)}s), like a script`, now);
    if (f) return f;
  }
  return busy;
}

/** Forget trainers who haven't played for a while, so the map can't grow without end. */
export function pruneBotWatch(now = Date.now()) {
  for (const [k, w] of watches) if (now - w.last > BREAK_MS * 3) watches.delete(k);
}

export function resetBotWatch() { watches.clear(); }
