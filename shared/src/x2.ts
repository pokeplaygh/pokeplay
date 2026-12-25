// The "x2" events. The original ran them now and then: "Shiny chance in x2: 1/4,096" against 1/8192,
// "Event Legendary in x2: 1/40k" against 1/80k (its guide's rate table). Here an admin turns each one
// on and off by hand (/x2 shiny on|off, /x2 legend on|off); it stays as set, across restarts, until
// an admin changes it. The owner's call (2026-12-08): the shiny one also doubles the chance that a
// bought mount comes as its Shiny variant.
export type X2Kind = "shiny" | "legend";
export interface X2State { shiny: boolean; legend: boolean }
export const X2_KINDS: X2Kind[] = ["shiny", "legend"];
export const X2_MULT = 2;
export const X2_LABEL: Record<X2Kind, string> = { shiny: "x2 Shiny", legend: "x2 Legendary" };
