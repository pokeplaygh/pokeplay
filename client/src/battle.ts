import { tmTeachable } from "@pn/shared";
// Wild battle logic using recovered Showdown move data + learnsets.
// Standard damage formula + full 18-type effectiveness chart.
import { species, baseExpYield } from "./pokedata";
import { addHappiness } from "./happiness";
import { expForLevel, expYield, EXP_RATE, tutorOffer, isHiddenAbility, levelUpMoves, levelUpBy, type TutorDex, type TutorKind, type TutorOffer } from "@pn/shared";

export interface Move {
  id: string;
  name: string;
  type: string;
  category: "Physical" | "Special" | "Status";
  basePower: number;
  accuracy: number | true;
  pp: number; // current PP
  maxPp: number;
}

/** Persistent move slot stored on an OwnedPokemon. */
export interface MoveSlot {
  id: string;
  pp: number;
  maxPp: number;
}

let MOVES: Record<string, any> = {};
let LEARN: Record<string, any> = {};

let learnsets: Promise<void> | null = null;
/** The learnsets: the biggest data file (392 KB packed, 3.7 MB unpacked). Nothing reads it until the
 *  player can act, so it downloads while the world is built and the server is joined, and the start
 *  only waits for it at the very end (WorldScene create). Every reader below stays synchronous. */
export function loadLearnsets(): Promise<void> {
  return (learnsets ??= fetch("/data/learnsets.json", { cache: "no-cache" }).then((r) => r.json()).then((j) => { LEARN = j; }));
}

export async function loadBattleData() {
  loadLearnsets().catch(() => {}); // started here, waited for later; a failure is met there
  MOVES = await fetch("/data/moves.json", { cache: "no-cache" }).then((r) => r.json());
}

// Defending type -> { attacking type -> multiplier } (only non-1x listed).
const CHART: Record<string, Record<string, number>> = {
  Normal: { Fighting: 2, Ghost: 0 },
  Fire: { Water: 2, Ground: 2, Rock: 2, Fire: 0.5, Grass: 0.5, Ice: 0.5, Bug: 0.5, Steel: 0.5, Fairy: 0.5 },
  Water: { Electric: 2, Grass: 2, Fire: 0.5, Water: 0.5, Ice: 0.5, Steel: 0.5 },
  Electric: { Ground: 2, Electric: 0.5, Flying: 0.5, Steel: 0.5 },
  Grass: { Fire: 2, Ice: 2, Poison: 2, Flying: 2, Bug: 2, Water: 0.5, Electric: 0.5, Grass: 0.5, Ground: 0.5 },
  Ice: { Fire: 2, Fighting: 2, Rock: 2, Steel: 2, Ice: 0.5 },
  Fighting: { Flying: 2, Psychic: 2, Fairy: 2, Bug: 0.5, Rock: 0.5, Dark: 0.5 },
  Poison: { Ground: 2, Psychic: 2, Grass: 0.5, Fighting: 0.5, Poison: 0.5, Bug: 0.5, Fairy: 0.5 },
  Ground: { Water: 2, Grass: 2, Ice: 2, Poison: 0.5, Rock: 0.5, Electric: 0 },
  Flying: { Electric: 2, Ice: 2, Rock: 2, Grass: 0.5, Fighting: 0.5, Bug: 0.5, Ground: 0 },
  Psychic: { Bug: 2, Ghost: 2, Dark: 2, Fighting: 0.5, Psychic: 0.5 },
  Bug: { Fire: 2, Flying: 2, Rock: 2, Grass: 0.5, Fighting: 0.5, Ground: 0.5 },
  Rock: { Water: 2, Grass: 2, Fighting: 2, Ground: 2, Steel: 2, Normal: 0.5, Fire: 0.5, Poison: 0.5, Flying: 0.5 },
  Ghost: { Ghost: 2, Dark: 2, Poison: 0.5, Bug: 0.5, Normal: 0, Fighting: 0 },
  Dragon: { Ice: 2, Dragon: 2, Fairy: 2, Fire: 0.5, Water: 0.5, Electric: 0.5, Grass: 0.5 },
  Dark: { Fighting: 2, Bug: 2, Fairy: 2, Ghost: 0.5, Dark: 0.5, Psychic: 0 },
  Steel: { Fire: 2, Fighting: 2, Ground: 2, Normal: 0.5, Grass: 0.5, Ice: 0.5, Flying: 0.5, Psychic: 0.5, Bug: 0.5, Rock: 0.5, Dragon: 0.5, Steel: 0.5, Fairy: 0.5, Poison: 0 },
  Fairy: { Poison: 2, Steel: 2, Fighting: 0.5, Bug: 0.5, Dark: 0.5, Dragon: 0 },
};

export function typeEffect(moveType: string, defTypes: string[]): number {
  let m = 1;
  for (const dt of defTypes) m *= CHART[dt]?.[moveType] ?? 1;
  return m;
}

const statAt = (base: number, level: number) => Math.floor((2 * base * level) / 100) + 5;

function moveIdsUpTo(speciesKey: string, level: number): string[] {
  const ls = LEARN[speciesKey.toLowerCase()]?.learnset ?? {};
  const leveled = levelUpBy(ls, level); // the Gen 7 list (shared tutors.ts)
  leveled.sort((a, b) => b.lvl - a.lvl);
  let ids = leveled.slice(0, 4).map((e) => e.id);
  if (!ids.length) ids = Object.keys(ls).slice(0, 4);
  if (!ids.length) ids = ["tackle"];
  return ids;
}

/** Move ids a species learns at exactly `level` (for level-up move learning). */
export function learnableAt(speciesKey: string, level: number): string[] {
  const ls = LEARN[speciesKey.toLowerCase()]?.learnset ?? {};
  return [...new Set(levelUpMoves(ls).filter((m) => m.lvl === level).map((m) => m.id))];
}

export function moveName(id: string): string {
  return MOVES[id]?.name ?? id;
}

/** Resolve a move id from its display name ("Thunderbolt" → "thunderbolt"). */
export function moveIdFromName(name: string): string | null {
  const id = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (MOVES[id]) return id;
  for (const [mid, m] of Object.entries(MOVES)) if (m.name === name) return mid;
  return null;
}

/** Can this species learn `moveId` from a TM/HM? (an "M" machine code in its
 *  learnset, e.g. "8M"/"7M") — straight from the original learnsets.json. */
export function canLearnByTM(speciesKey: string, moveId: string): boolean {
  const codes = LEARN[speciesKey.toLowerCase()]?.learnset?.[moveId];
  return tmTeachable(codes as string[] | undefined, moveId);
}

// Learnset source codes (gen-prefixed): E=egg, T=tutor, S=event, L<n>=level-up.
const SOURCE_RE: Record<string, RegExp> = {
  E: /^[0-9]+E$/, T: /^[0-9]+T$/, S: /^[0-9]+S/, L: /^[0-9]+L[0-9]+/, M: /^[0-9]+M$/,
};
/** Move ids a species can learn from a given SOURCE — E (egg), T (tutor),
 *  S (event), L (level-up / relearn). Backs the egg/tutor/event/transfer tickets. */
export function movesBySource(speciesKey: string, source: "E" | "T" | "S" | "L" | "M"): string[] {
  const ls = LEARN[speciesKey.toLowerCase()]?.learnset ?? {};
  const re = SOURCE_RE[source];
  const out: string[] = [];
  for (const [id, codes] of Object.entries(ls))
    if ((codes as string[]).some((c) => re.test(c))) out.push(id);
  return out.sort((a, b) => moveName(a).localeCompare(moveName(b)));
}

/** Every move a species can learn by ANY method/generation (the full learnset). */
export function allLearnableMoves(speciesKey: string): string[] {
  const ls = LEARN[speciesKey.toLowerCase()]?.learnset ?? {};
  return Object.keys(ls).sort((a, b) => moveName(a).localeCompare(moveName(b)));
}

/** The client's copy of the data, for the tutors' rules (shared tutors.ts). */
const TUTOR_DEX: TutorDex = {
  learnset: (key) => LEARN[key]?.learnset,
  prevo: (key) => species(key)?.prevo?.toLowerCase().replace(/[^a-z0-9]/g, ""),
};
/** What a tutor offers this Pokémon, in name order. */
export function tutorOfferFor(kind: TutorKind, mon: { species: string; ability?: string }): TutorOffer {
  const offer = tutorOffer(kind, mon.species, isHiddenAbility(mon.ability, (species(mon.species) as any)?.abilities), TUTOR_DEX);
  return { ...offer, moves: offer.moves.sort((a, b) => moveName(a).localeCompare(moveName(b))) };
}

export function moveType(id: string): string {
  return MOVES[id]?.type ?? "Normal";
}

// Hidden Power's type is derived from the user's IVs (never stored). The battle sim
// (@pkmn/sim, Gen 7) computes it live every battle, so it already adapts when an item
// changes a Pokémon's IVs. This mirrors that formula so the UI shows the SAME type.
const HP_TYPES = ["Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel", "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"];
/** Hidden Power's real type from a Pokémon's IVs (Gen 3-7 LSB formula; matches the sim).
 *  Missing IVs default to 31 (→ Dark), exactly like the sim's all-31 fallback. */
export function hiddenPowerType(ivs?: Partial<Record<"hp" | "atk" | "def" | "spa" | "spd" | "spe", number>>): string {
  let x = 0, i = 1;
  for (const s of ["hp", "atk", "def", "spe", "spa", "spd"] as const) { x += i * ((ivs?.[s] ?? 31) % 2); i *= 2; }
  return HP_TYPES[Math.floor((x * 15) / 63)];
}
/** Displayed type of a move for a specific Pokémon — the live IV-derived type for
 *  Hidden Power, else the move's static type. Use this wherever a mon's IVs are known. */
export function displayMoveType(id: string, ivs?: Partial<Record<string, number>>): string {
  return id === "hiddenpower" ? hiddenPowerType(ivs as any) : moveType(id);
}
export function moveData(id: string): { name: string; type: string; category: string; basePower: number; desc: string } | null {
  const m = MOVES[id] as any;
  if (!m) return null;
  return { name: m.name, type: m.type ?? "Normal", category: m.category ?? "Status", basePower: m.basePower ?? 0, desc: m.shortDesc ?? m.desc ?? "" };
}
export function learnsetUpTo(speciesKey: string, level: number): { id: string; lvl: number }[] {
  const ls = LEARN[speciesKey.toLowerCase()]?.learnset ?? {};
  return levelUpBy(ls, level).sort((a, b) => a.lvl - b.lvl || a.id.localeCompare(b.id));
}

export function moveSlot(id: string): MoveSlot {
  const max = MOVES[id]?.pp ?? 5;
  return { id, pp: max, maxPp: max };
}

function toMove(id: string, pp?: number): Move | null {
  const m = MOVES[id];
  if (!m) return null;
  const maxPp = m.pp ?? 5;
  return {
    id, name: m.name, type: m.type, category: m.category,
    basePower: m.basePower ?? 0, accuracy: m.accuracy, pp: pp ?? maxPp, maxPp,
  };
}

/** Starting move slots for a new Pokemon (full PP). */
export function initialMoves(speciesKey: string, level: number): MoveSlot[] {
  return moveIdsUpTo(speciesKey, level)
    .map((id) => { const max = MOVES[id]?.pp ?? 5; return { id, pp: max, maxPp: max }; });
}

// --- experience / leveling: the original game's level table and the formula that fits it ----
// (shared/src/exp.ts has both, and the story of where they come from)
export { expForLevel };
export const XP_RATE = EXP_RATE;

/** EXP a single defeated foe yields. The level of the Pokémon receiving it no longer matters.
 *  Server twin: progression.ts xpFromBattle — both call the shared expYield. */
export function xpFromBattle(foeSpecies: string, foeLevel: number, _winnerLevel: number, isTrainer: boolean): number {
  return expYield(baseExpYield(foeSpecies), foeLevel, isTrainer);
}

import type { OwnedPokemon } from "./state";
import { recalcMaxHp } from "./state";
/** Award exp, leveling up; returns level-up messages + moves now learnable. */
export function gainExp(owned: OwnedPokemon, amount: number): { messages: string[]; learns: string[] } {
  const messages: string[] = [];
  const learns: string[] = [];
  owned.exp = (owned.exp || 0) + amount;
  const down = (owned.hp ?? 0) <= 0; // it earned this before it fainted: the level is real, a revive isn't (server twin: grantExp)
  while (owned.level < 100 && owned.exp >= expForLevel(owned.level + 1)) {
    owned.level++;
    recalcMaxHp(owned); // includes HP IV/EV
    owned.hp = down ? 0 : owned.maxHp; // leveling up fully restores HP
    addHappiness(owned, "levelUp"); // it likes you a little more every level (mainline)
    messages.push(`${owned.name} grew to Lv${owned.level}!`);
    learns.push(...learnableAt(owned.species, owned.level));
  }
  // Lv100 is the top of the original's table: the total stops there (server twin: grantExp).
  if (owned.level >= 100) owned.exp = Math.min(owned.exp, expForLevel(100));
  return { messages, learns };
}
