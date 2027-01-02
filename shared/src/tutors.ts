// The move tutors' rules, shared by the client (what a tutor offers) and the server (what it will
// accept). From the original's guide ("Pokemon Tutors / Transfer Moves & Move Bank"):
//
//  - "Move Tutor currently follows Gen 7 USUM." "Egg Move Tutor currently follows Gen 7 USUM."
//  - Pre Evo Tutor: "any move a past-evo can learn whereas the partial/fully evolved form cannot
//    learn through other means, for a fee of 50k per move."
//  - Transfer Moves: "moves that Pokemon could learn in a specific generation". "Pokemon with
//    Generation 1+2 Transfer moves MUST have their hidden ability. Pokemon with Generation 3+4
//    Transfer moves must NOT have their hidden ability. Pokemon with Generation 5+6 Transfer moves
//    can have either ability."
//
// The learnset codes are Showdown's: "<gen><method>", L = level-up, M = machine, T = tutor,
// E = egg, S = event, and "7V" = brought up from the Gen 1 and 2 Virtual Console games.

export type TutorKind = "egg" | "tutor" | "event" | "transfer" | "preevo";
/** The ticket each ticket-tutor takes. The Pre-Evo tutor takes money instead. */
export const TUTOR_TICKETS: Record<string, TutorKind> = {
  "Egg Move Ticket": "egg", "Tutor Move Ticket": "tutor", "Event Move Ticket": "event", "Transfer Move Ticket": "transfer",
};
export const PRE_EVO_FEE = 50000;
/** Where each ticket is used: they no longer work from the bag. */
export const TUTOR_PLACE: Record<string, string> = {
  "Egg Move Ticket": "the Egg Move Tutor in Vermilion City's Clan Building",
  "Tutor Move Ticket": "the Move Tutor in Vermilion City's Clan Building",
  "Event Move Ticket": "the Event Move Tutor in Vermilion City's Move Tutor House",
  "Transfer Move Ticket": "the Transfer Move Tutor in Vermilion City's Move Tutor House",
};

type Learnset = Record<string, string[]> | null | undefined;
/** How each side reads its own copy of the data. Keys are dex keys ("charizard"). */
export interface TutorDex {
  learnset(key: string): Learnset;
  /** The dex key of the species this one evolves from, if any. */
  prevo(key: string): string | undefined;
}
/** What a transfer move asks of the Pokémon's ability. */
export type TransferRule = "any" | "hidden" | "plain";

const GEN = 7;
/** The generation a species is read at: 7, or 8 for the few that did not exist before it. */
function genOf(ls: Learnset): number {
  for (const codes of Object.values(ls ?? {})) for (const c of codes) if (+c[0] <= GEN) return GEN;
  return GEN + 1;
}
const has = (codes: string[], gen: number, methods: string) => codes.some((c) => +c[0] === gen && methods.includes(c[1]));

function chain(key: string, dex: TutorDex): string[] {
  const out: string[] = [];
  let cur = dex.prevo(key);
  while (cur && cur !== key && !out.includes(cur)) { out.push(cur); cur = dex.prevo(cur); }
  return out;
}

/** Egg moves: the species' own and those of everything it evolved from (an egg move is bred onto
 *  the baby, and stays through evolution). */
function eggMoves(key: string, dex: TutorDex): string[] {
  const out = new Set<string>();
  for (const k of [key, ...chain(key, dex)]) {
    const ls = dex.learnset(k), g = genOf(ls);
    for (const [id, codes] of Object.entries(ls ?? {})) if (has(codes, g, "E")) out.add(id);
  }
  return [...out];
}
function tutorMoves(key: string, dex: TutorDex): string[] {
  const ls = dex.learnset(key), g = genOf(ls);
  return Object.entries(ls ?? {}).filter(([, codes]) => has(codes, g, "T")).map(([id]) => id);
}
function eventMoves(key: string, dex: TutorDex): string[] {
  return Object.entries(dex.learnset(key) ?? {}).filter(([, codes]) => codes.some((c) => c[1] === "S")).map(([id]) => id);
}
/** Transfer moves: learnable in generations 1 to 6 and by no ordinary means in the 7th. */
export function transferMoves(key: string, dex: TutorDex): Map<string, TransferRule> {
  const out = new Map<string, TransferRule>();
  for (const [id, codes] of Object.entries(dex.learnset(key) ?? {})) {
    if (has(codes, GEN, "LMTE")) continue;
    const old = codes.filter((c) => c[1] !== "S");
    const g12 = old.includes("7V");
    const g34 = old.some((c) => c[0] === "3" || c[0] === "4");
    const g56 = old.some((c) => c[0] === "5" || c[0] === "6");
    if (!g12 && !g34 && !g56) continue;
    out.set(id, g56 || (g12 && g34) ? "any" : g12 ? "hidden" : "plain");
  }
  return out;
}
/** Pre-evolution moves: what an earlier stage learns by level and this one cannot learn by level,
 *  machine or tutor. */
function preEvoMoves(key: string, dex: TutorDex): string[] {
  const own = dex.learnset(key) ?? {}, g = genOf(own);
  const out = new Set<string>();
  for (const k of chain(key, dex)) {
    for (const { id } of levelUpMoves(dex.learnset(k))) {
      if (own[id] && has(own[id], g, "LMT")) continue;
      out.add(id);
    }
  }
  return [...out];
}

/** A species' level-up list: [move, level] pairs. "We have Gen 7 USUM learnsets and mechanics":
 *  the 7th generation's list, or for a species with none there the nearest older one, or (for the
 *  few that came later) the oldest newer one. A move learned at two levels is listed twice. */
export function levelUpMoves(ls: Learnset): { id: string; lvl: number }[] {
  const all = ls ?? {};
  const gens = new Set<number>();
  for (const codes of Object.values(all)) for (const c of codes) if (c[1] === "L") gens.add(+c[0]);
  if (!gens.size) return [];
  const sorted = [...gens].sort((a, b) => a - b);
  const gen = gens.has(GEN) ? GEN : sorted.filter((g) => g < GEN).pop() ?? sorted[0];
  const out: { id: string; lvl: number }[] = [];
  for (const [id, codes] of Object.entries(all)) for (const c of codes) {
    const m = /^(\d)L(\d+)$/.exec(c);
    if (m && +m[1] === gen) out.push({ id, lvl: +m[2] });
  }
  return out;
}
/** The level-up moves known by `level`, each once, at the level it is first learned. */
export function levelUpBy(ls: Learnset, level: number): { id: string; lvl: number }[] {
  const first = new Map<string, number>();
  for (const { id, lvl } of levelUpMoves(ls)) if (lvl <= level && (first.get(id) ?? 999) > lvl) first.set(id, lvl);
  return [...first].map(([id, lvl]) => ({ id, lvl }));
}

export interface TutorOffer {
  /** Moves this tutor will teach this Pokémon. */
  moves: string[];
  /** Transfer moves it would teach if the Pokémon's ability were the other kind. */
  blocked: { id: string; needs: "hidden" | "plain" }[];
}
/** What a tutor offers one Pokémon. `hidden` is whether it has its hidden ability. */
export function tutorOffer(kind: TutorKind, speciesKey: string, hidden: boolean, dex: TutorDex): TutorOffer {
  const key = speciesKey.toLowerCase();
  if (kind === "egg") return { moves: eggMoves(key, dex), blocked: [] };
  if (kind === "tutor") return { moves: tutorMoves(key, dex), blocked: [] };
  if (kind === "event") return { moves: eventMoves(key, dex), blocked: [] };
  if (kind === "preevo") return { moves: preEvoMoves(key, dex), blocked: [] };
  const moves: string[] = [], blocked: TutorOffer["blocked"] = [];
  for (const [id, rule] of transferMoves(key, dex)) {
    if (rule === "any" || (rule === "hidden") === hidden) moves.push(id);
    else blocked.push({ id, needs: rule });
  }
  return { moves, blocked };
}
/** Why this tutor won't teach this move to this Pokémon, or null if it will. */
export function tutorRefusal(kind: TutorKind, speciesKey: string, moveId: string, hidden: boolean, dex: TutorDex): string | null {
  const offer = tutorOffer(kind, speciesKey, hidden, dex);
  if (offer.moves.includes(moveId)) return null;
  const b = offer.blocked.find((x) => x.id === moveId);
  if (b) return b.needs === "hidden" ? "That transfer move needs a Pokémon with its hidden ability." : "That transfer move can't be taught to a Pokémon with its hidden ability.";
  return "That tutor doesn't teach that move to this Pokémon.";
}
/** Does a Pokémon with this ability have its species' hidden one? */
export function isHiddenAbility(ability: string | undefined, abilities: Record<string, string> | undefined): boolean {
  const h = abilities?.H;
  return !!h && ability === h && h !== abilities?.["0"] && h !== abilities?.["1"];
}

// --- TMs ------------------------------------------------------------------------------------
// "No Pokemon can learn TM Dig since we use Gen 7 USUM Learnsets" (the original's guide, at the
// Celadon TM shop). So a TM or HM teaches a move only where Ultra Sun / Ultra Moon's own TM did:
// the move is one of that game's 100 TMs, and the species has it as a Gen 7 machine move. (The
// learnset data marks Let's Go's TMs "7M" as well, which is why the list is needed: Dig is one.)
// Field moves do not depend on this: holding the HM is enough (hms.ts).
export const GEN7_TMS: ReadonlySet<string> = new Set("workup dragonclaw psyshock calmmind roar toxic hail bulkup venoshock hiddenpower sunnyday taunt icebeam blizzard hyperbeam lightscreen protect raindance roost safeguard frustration solarbeam smackdown thunderbolt thunder earthquake return leechlife psychic shadowball brickbreak doubleteam reflect sludgewave flamethrower sludgebomb sandstorm fireblast rocktomb aerialace torment facade flamecharge rest attract thief lowsweep round echoedvoice overheat steelwing focusblast energyball falseswipe scald fling chargebeam skydrop brutalswing quash willowisp acrobatics embargo explosion shadowclaw payback smartstrike gigaimpact rockpolish auroraveil stoneedge voltswitch thunderwave gyroball swordsdance fly psychup bulldoze frostbreath rockslide xscissor dragontail infestation poisonjab dreameater grassknot swagger sleeptalk uturn substitute flashcannon trickroom wildcharge surf snarl naturepower darkpulse waterfall dazzlinggleam confide".split(" "));
/** May a TM teach `moveId` to a species whose learnset codes for it are `codes`? */
/** A TM item ("TM28 - Dig") whose move no Pokémon can be taught: the original still sold these,
 *  with a warning ("No Pokemon can learn TM Dig since we use Gen 7 USUM Learnsets"). */
export const tmUnlearnable = (itemName: string): boolean => {
  const m = /^TM\d*\s*-\s*(.+)$/.exec(itemName);
  return !!m && !GEN7_TMS.has(m[1].toLowerCase().replace(/[^a-z0-9]/g, ""));
};
export const tmTeachable = (codes: readonly string[] | undefined | null, moveId: string): boolean =>
  GEN7_TMS.has(moveId) && Array.isArray(codes) && codes.includes("7M");
