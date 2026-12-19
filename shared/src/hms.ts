// The field moves: Surf, Waterfall, Cut and Dive, and what lets a player use each one.
// A save carries a switch per move (`canSurf` …). A badge turns three of them on, and holding the
// HM itself works for Surf, Waterfall and Cut without the switch. Shared so that the client
// (state.ts earnBadge / hasSurfHM …) and the server (flags.ts guardHMs, battlecheck surfGate) agree.

export const HM_FIELD = { Surf: "canSurf", Waterfall: "canWaterfall", Cut: "canCut", Dive: "canDive" } as const;
export type FieldMove = keyof typeof HM_FIELD;
export const FIELD_MOVES = Object.keys(HM_FIELD) as FieldMove[];

/** The badge that comes with a field move. Cut has none: its HM is a gift (gifts.ts).
 *  Surf comes with Koga's badge, as in the original (its walkthrough, at Fuchsia: "After beating
 *  the gym here, you will be able to Surf outside of battle"). Waterfall has none either: "HM
 *  Waterfall - This is a Casino Prize from Celadon Casino. It costs 500 Casino tokens", which is
 *  where this game sells it too. Dive is the same: "HM Dive - This is a Casino Prize from Celadon
 *  Casino. It costs 500 Casino tokens", and "just having the HMs in your inventory is enough". It
 *  used to come with the Volcano Badge, a placeholder from before the guide was read.
 *  A save that already has a switch on keeps it (guardHMs), so nobody loses a move they had. */
export const HM_BADGE: Partial<Record<FieldMove, string>> = { Surf: "Soul" };

/** The field moves a badge turns on. */
export const movesOfBadge = (badge: string): FieldMove[] => FIELD_MOVES.filter((m) => HM_BADGE[m] === badge);

/** Does this bag hold the HM for `move`? Matches "HM03 - Surf", "HM - Waterfall", etc. */
export function ownsHM(bag: Record<string, number> | undefined | null, move: string): boolean {
  const re = new RegExp(`^HM\\d* - ${move}$`, "i");
  for (const [name, n] of Object.entries(bag ?? {})) if (n > 0 && re.test(name)) return true;
  return false;
}

/** Can the owner of this save use `move` in the field? The switch, its badge, or the HM in the bag. */
export function hasFieldMove(save: unknown, move: FieldMove): boolean {
  const s = (save ?? {}) as Record<string, unknown>;
  if (s[HM_FIELD[move]] === true) return true;
  const badge = HM_BADGE[move];
  if (badge && Array.isArray(s.badges) && s.badges.includes(badge)) return true;
  return ownsHM(s.bag as Record<string, number> | undefined, move);
}
