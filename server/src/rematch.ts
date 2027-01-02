// Trainer prize money, once per rematch window (security audit 2026-12-08).
//
// The rematch rules lived only in the client (state.ts COOLDOWN, beatenTrainers): a Gym Leader is
// never fought again, the Elite Four every 30 minutes, a route trainer every 24 hours. A modified
// client that simply sent the same battle:start again was paid the prize every time. The server
// now keeps, on the stored save, when each trainer's prize may next be paid, and pays nothing
// before then. (The fight itself is not refused: a rematch for fun is harmless, it just pays ₽0.)

export const ROUTE_REMATCH_MS = 24 * 60 * 60 * 1000;
export const ELITE_REMATCH_MS = 30 * 60 * 1000;
/** A Gym Leader's purse is paid once, ever (his badge is the proof of that win). */
export const NEVER = Number.MAX_SAFE_INTEGER;

export type PrizeKind = "leader" | "elite" | "route";

/** The save field: trainer key → epoch ms when its prize may be paid again. Server-owned. */
export const PRIZED_FIELD = "trainerPrized";

export const trainerKey = (map: string | undefined, at: { x: number; y: number } | undefined) =>
  `${String(map ?? "").slice(0, 60)}@${(at?.x ?? 0) | 0},${(at?.y ?? 0) | 0}`;

function prizedOf(save: unknown): Record<string, number> {
  const p = (save as any)?.[PRIZED_FIELD];
  return p && typeof p === "object" && !Array.isArray(p) ? p : {};
}

/** May this trainer's prize be paid now? `badgeHeld`: a leader whose badge the save already has
 *  was beaten before (also before this rule existed), so his purse is already spent. */
export function prizeDue(save: unknown, key: string, kind: PrizeKind, now: number, badgeHeld = false): boolean {
  if (kind === "leader" && badgeHeld) return false;
  return !(now < (prizedOf(save)[key] ?? 0));
}

/** The save patch that records a paid prize (expired entries are dropped as it goes). */
export function prizePaidPatch(save: unknown, key: string, kind: PrizeKind, now: number): Record<string, unknown> {
  const out: Record<string, number> = {};
  for (const [k, until] of Object.entries(prizedOf(save))) if (Number(until) > now) out[k] = Number(until);
  out[key] = kind === "leader" ? NEVER : now + (kind === "elite" ? ELITE_REMATCH_MS : ROUTE_REMATCH_MS);
  return { [PRIZED_FIELD]: out };
}
