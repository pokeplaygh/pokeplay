// Which of the server's checks REFUSE, rather than only report.
//
// Every check here started life writing a log line and nothing else ([npccheck], [minecheck],
// [battlecheck]), so false alarms could be found on real play before they cost anyone anything.
// `PP_ENFORCE` turns chosen ones into refusals: "all", or a comma list such as "npc,mine".
// "flags" is [flagcheck] (flags.ts): a title, badge or achievement flag in a save that the server never gave.
// Unset (the default) refuses nothing, which is how the server has always behaved.
//
// Not here: [fishcheck] already withholds the Fishing XP it reports, [usecheck] has always
// refused, and a party heal can't be refused until the server owns the party.
export type Check = "npc" | "mine" | "battle" | "flags";
export const CHECKS: Check[] = ["npc", "mine", "battle", "flags"];

/** The checks a `PP_ENFORCE` value turns on. Unknown names are ignored. */
export function enforcedBy(value: string | undefined): Set<Check> {
  const words = String(value ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (words.includes("all")) return new Set(CHECKS);
  return new Set(CHECKS.filter((c) => words.includes(c)));
}

/** Does this server refuse what `check` finds? Read each time, so a test can flip it. */
export const enforces = (check: Check): boolean => enforcedBy(process.env.PP_ENFORCE).has(check);
