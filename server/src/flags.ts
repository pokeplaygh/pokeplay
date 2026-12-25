// Story flags and badges the SERVER hands out. `flags` in a save is otherwise the client's own list
// of story markers, but some of them are worth something:
//   · the Elite Four titles open a region's legendaries and pay the Champion achievements;
//   · the Catcher flags and `revivedFossil` each pay an achievement;
//   · a story boss's flag and a finished quest's open map conditions (and Heatran);
//   · badges rank the progress board, open the HMs and gate the next gym;
//   · the field-move switches (`canSurf` …) open the water, and the Pokémon that live in it.
// A save that simply lists one is a thing nobody earned. The server now adds each of them itself,
// at the moment it happens in something the server ran (a Champion or Gym Leader beaten in a
// checked battle, a catch, a fossil revival: see WorldRoom), and watches saves for one it never gave.
//
// Reported as [flagcheck]; refused only with PP_ENFORCE "flags" (enforce.ts). Anything already in
// the stored save always stays: everyone keeps what they had before this existed.
import { DUNGEON_FLAG, E4_FLAG_BY_REGION, STORY_BOSSES, FIELD_MOVES, HM_BADGE, HM_FIELD, movesOfBadge, type FieldMove } from "@pn/shared";

const CATCH_FLAGS = ["caughtRare", "caughtVeryRare", "caughtExtremelyRare", "caughtShiny", "caughtLegendary"];
export const FOSSIL_FLAG = "revivedFossil";
/** Beating Giovanni in his gym sets the same flag as beating him at Silph Co. (the client's
 *  startGymBattle); it opens map conditions that ask for BeatGiovanni. */
export const GIOVANNI_FLAG = "beatGiovanni";
const STORY_FLAGS = [GIOVANNI_FLAG, ...Object.values(STORY_BOSSES).flatMap((b) => (b.flag ? [b.flag] : []))];
/** Winning a tournament (tournament.ts): pays the "PvP Master" achievement. */
export const TOUR_WIN_FLAG = "pvpWeeklyWin";
export const SERVER_FLAGS = new Set([...Object.values(E4_FLAG_BY_REGION), ...CATCH_FLAGS, FOSSIL_FLAG, DUNGEON_FLAG, TOUR_WIN_FLAG, ...STORY_FLAGS]);

/** The flag a finished quest leaves behind: map conditions read it, and Heatran waits on `quest:3`. */
export const questFlag = (id: number | string): string => `quest:${id}`;
/** Is this flag the server's to give? The fixed ones above, and every quest's. */
// eventdrop:<map>|<leader>: an event gym leader already paid his first-win drops (eventcfg.ts).
export const isServerFlag = (f: string): boolean => SERVER_FLAGS.has(f) || /^quest:\d+$/.test(f) || f.startsWith("champStone:") || f.startsWith("eventdrop:");

/** The Catcher flags one catch earns: twin of the client's recordCatch (state.ts). Each tier is its
 *  own flag (a Very Rare catch doesn't imply a Rare one); shiny and legendary stand apart. */
export function catchFlags(i: { rarity?: string; shiny?: boolean; legendary?: boolean }): string[] {
  const out: string[] = [];
  if (i.legendary) out.push("caughtLegendary");
  if (i.shiny) out.push("caughtShiny");
  if (i.rarity === "Rare") out.push("caughtRare");
  else if (i.rarity === "VeryRare") out.push("caughtVeryRare");
  else if (i.rarity === "ExtremelyRare") out.push("caughtExtremelyRare");
  return out;
}

/** `have` plus whichever of `add` it lacks, or null when there is nothing new to store. */
export function withAll(have: string[], add: string[]): string[] | null {
  const fresh = [...new Set(add)].filter((f) => !have.includes(f));
  return fresh.length ? [...have, ...fresh] : null;
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
export const storedFlags = (save: unknown): string[] => list((save as any)?.flags);
export const storedBadges = (save: unknown): string[] => list((save as any)?.badges);

/** The region a title flag belongs to. */
export const regionOfFlag = (flag: string): string | undefined => Object.keys(E4_FLAG_BY_REGION).find((r) => E4_FLAG_BY_REGION[r] === flag);

/** What a save's `flags` may be stored as. A title the store already has is kept even if the save
 *  leaves it out (a save written before the win can arrive after it); a title the store doesn't
 *  have is `claimed`, and dropped when `refuse`. `flags` is undefined when the save sent none. */
export function guardFlags(sent: unknown, stored: unknown, refuse: boolean): { flags?: string[]; claimed: string[] } {
  return guard(sent, stored, isServerFlag, refuse);
}

/** The same for `badges`, every one of which is the server's to give. */
export function guardBadges(sent: unknown, stored: unknown, refuse: boolean): { flags?: string[]; claimed: string[] } {
  return guard(sent, stored, () => true, refuse);
}

function guard(sent: unknown, stored: unknown, owned: (f: string) => boolean, refuse: boolean): { flags?: string[]; claimed: string[] } {
  if (!Array.isArray(sent)) return { claimed: [] };
  const have = list(stored).filter(owned);
  const mine = list(sent);
  // Sets, not includes() inside a filter (audit 2026-12-17): a save with a million made-up flags
  // made this a million × a million comparisons and froze the server for everyone.
  const haveSet = new Set(have);
  const claimedSet = new Set(mine.filter((f) => owned(f) && !haveSet.has(f)));
  // Each flag once (audit 2026-12-08: 1,000 copies of one real badge read as 1,000 badges on the
  // progress leaderboard and the public profile).
  const flagSet = new Set(mine.filter((f) => !refuse || !claimedSet.has(f)));
  for (const f of have) flagSet.add(f);
  return { flags: [...flagSet], claimed: [...claimedSet] };
}

/** The field-move switches (`canSurf` …) a save turns on that the server has no reason for: the
 *  stored save doesn't have the switch and doesn't hold the move's badge. Cut has no badge, so its
 *  switch is only ever an admin's. With `refuse` those are switched back off in `save` itself.
 *  A switch the stored save already has always stays, like a title. */
export function guardHMs(save: Record<string, unknown>, stored: unknown, refuse: boolean): FieldMove[] {
  const have = (stored ?? {}) as Record<string, unknown>;
  const badges = storedBadges(stored);
  const claimed: FieldMove[] = [];
  for (const move of FIELD_MOVES) {
    const field = HM_FIELD[move], badge = HM_BADGE[move];
    if (have[field] === true) { save[field] = true; continue; }
    if (save[field] !== true || (badge && badges.includes(badge))) continue;
    claimed.push(move);
    if (refuse) save[field] = false;
  }
  return claimed;
}

/** The switches to store along with a badge the server just gave. */
export function hmFieldsFor(badge: string): Record<string, true> {
  return Object.fromEntries(movesOfBadge(badge).map((m) => [HM_FIELD[m], true as const]));
}
