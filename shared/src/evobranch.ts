// Evolutions the dex data alone can't describe: one Pokémon, more than one way on. Each rule is
// the ORIGINAL's (its Game Guide's "List of evolving all Pokémon in game"):
//   · Tyrogue, after Level 20: Hitmonlee when Attack is above Defense, Hitmonchan when Defense is
//     above Attack, Hitmontop when they are equal. The numbers are the real stats: base, IVs, EVs
//     and nature together.
//   · Wurmple (7+): Silcoon or Cascoon, 50/50. Burmy (20+): Wormadam or Mothim, 50/50. The coin is
//     the Pokémon's own id, so a Wurmple is one or the other for life: cancelling the evolution and
//     levelling again can't re-toss it, and both sides of the game always agree.
//   · Rockruff (25+): Lycanroc by day, its Midnight form by night. Yungoos and Fomantis evolve by
//     day only, Alolan Rattata by night only.
//   · Cosmoem: a Sun Stone makes Solgaleo, a Moon Stone Lunala. Never by level.
//   · Nosepass: a Coronet Rock makes Probopass.
//   · Mantyke: on a level-up with a Remoraid in the party. Pancham: from Level 32 with a Dark-type
//     Pokémon in the party.
//   · Nincada (20+) becomes Ninjask, and "with empty spot in party" a Shedinja joins too: that second
//     Pokémon is the server's to make (intents.ts mon:evolve), SHEDINJA_FROM says when.
// Used by the client's evolution.ts and the server's items.ts, so the two can't drift.
import { isDaytime } from "./happiness";

type Six = { atk?: number; def?: number };
export interface BranchMon { species: string; level: number; uid?: string; ivs?: Six; evs?: Six; nature?: string }

const UP: Record<"atk" | "def", string[]> = { atk: ["lonely", "brave", "adamant", "naughty"], def: ["bold", "relaxed", "impish", "lax"] };
const DOWN: Record<"atk" | "def", string[]> = { atk: ["bold", "timid", "modest", "calm"], def: ["lonely", "hasty", "mild", "gentle"] };
const TYROGUE_BASE = { atk: 35, def: 35 };
function stat(mon: BranchMon, k: "atk" | "def"): number {
  const core = Math.floor(((2 * TYROGUE_BASE[k] + (mon.ivs?.[k] ?? 0) + Math.floor((mon.evs?.[k] ?? 0) / 4)) * mon.level) / 100) + 5;
  const n = String(mon.nature ?? "").toLowerCase();
  return Math.floor(core * (UP[k].includes(n) ? 1.1 : DOWN[k].includes(n) ? 0.9 : 1));
}
/** Heads or tails, from the Pokémon's own id. */
function coin(uid: string | undefined): boolean {
  let h = 0;
  for (const c of String(uid ?? "")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h & 1) === 0;
}

/** What the rest of the party has to say about it (Mantyke, Pancham). */
export interface BranchParty { remoraid: boolean; dark: boolean }
/** Build it from the party: each member's species key and its types. */
export function branchParty(party: { species: string }[], typesOf: (species: string) => string[] | undefined): BranchParty {
  return { remoraid: party.some((m) => m.species === "remoraid"), dark: party.some((m) => (typesOf(m.species) ?? []).includes("Dark")) };
}
/** Nincada → Ninjask leaves a Shedinja behind when the party has room for it. */
export const SHEDINJA_FROM = { from: "nincada", to: "ninjask", extra: "shedinja" } as const;
export const PARTY_MAX = 6;

/** What this Pokémon becomes on a level-up: a species key, `null` for "nothing now", or `undefined`
 *  when it has no rule here and the dex decides. */
export function levelBranch(mon: BranchMon, now: number = Date.now(), party?: BranchParty): string | null | undefined {
  const at = (lvl: number, to: string | null) => (mon.level >= lvl ? to : null);
  switch (mon.species) {
    case "tyrogue": { const a = stat(mon, "atk"), d = stat(mon, "def"); return at(20, a > d ? "hitmonlee" : a < d ? "hitmonchan" : "hitmontop"); }
    case "wurmple": return at(7, coin(mon.uid) ? "silcoon" : "cascoon");
    case "burmy": return at(20, coin(mon.uid) ? "wormadam" : "mothim");
    case "rockruff": return at(25, isDaytime(now) ? "lycanroc" : "lycanrocmidnight");
    case "yungoos": return at(20, isDaytime(now) ? "gumshoos" : null);
    case "fomantis": return at(34, isDaytime(now) ? "lurantis" : null);
    case "rattataalola": return at(20, isDaytime(now) ? null : "raticatealola");
    case "cosmoem": return null;
    case "nincada": return at(20, "ninjask"); // never straight to Shedinja: that one is the shell left behind
    case "mantyke": return party?.remoraid ? "mantine" : null;
    case "pancham": return at(32, party?.dark ? "pangoro" : null);
    default: return undefined;
  }
}

const ITEM_BRANCH: Record<string, Record<string, string>> = {
  cosmoem: { "Sun Stone": "solgaleo", "Moon Stone": "lunala" },
  nosepass: { "Coronet Rock": "probopass" },
};
/** What using `item` on this species makes it, where the dex doesn't say. */
export const itemBranch = (species: string, item: string): string | undefined => ITEM_BRANCH[species]?.[item];
/** Items that evolve something only through a rule here (the dex names the others). */
export const BRANCH_EVO_ITEMS = ["Coronet Rock"];
