import { tmTeachable, BRANCH_EVO_ITEMS } from "@pn/shared";
// Canonical game data for the SERVER's party domain (Stage 3c+). Loads the SAME
// JSON the client uses (client/public/data/*.json) so server-side evolution + item
// rules match the client EXACTLY. (3a/3b use @pkmn/sim for stats/learnsets; the
// evolution + item registry must come from the original game's dex.json/items.json
// instead — sim's gen-9 evo data diverges. Unify on this source at the flip.)
import { isHiddenAbility, type TutorDex } from "@pn/shared";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Resolve the data dir relative to THIS file (cwd-independent), so it works in dev
// (~/pndev/server/src → ../../client/public/data) and prod (/root/pokeplay/server/
// src → /root/pokeplay/client/public/data, which deploy.sh rsyncs). An env override
// + a dist fallback keep it robust if the layout changes.
const here = path.dirname(fileURLToPath(import.meta.url));
const CANDIDATES = [
  process.env.PP_GAME_DATA_DIR,
  path.resolve(here, "../../client/public/data"),
  path.resolve(here, "../../client/dist/data"),
].filter(Boolean) as string[];

function loadJson<T>(file: string, fallback: T): T {
  for (const dir of CANDIDATES) {
    try {
      const txt = fs.readFileSync(path.join(dir, file), "utf8");
      return JSON.parse(txt) as T;
    } catch { /* try the next candidate */ }
  }
  console.warn(`[gamedata] could not load ${file} from any of: ${CANDIDATES.join(", ")}`);
  return fallback;
}

export interface DexSpecies {
  num: number;
  name: string;
  baseStats: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  abilities: Record<string, string>; // { "0": .., "1"?: .., "H"?: .. }
  types: string[];
  evos?: string[];
  prevo?: string;
  evoType?: string; // "level" (default/absent) | "useItem" | "trade" | "levelMove" | "levelHold" | …  | "levelFriendship" (happiness)
  evoLevel?: number;
  evoItem?: string;
  evoCondition?: string;
  evoMove?: string;
}

export interface ItemDef {
  id: number; name: string; type: string;
  tradable?: boolean; consumable?: boolean; held?: boolean; slot?: string;
}

export interface Recipe {
  craftedItem: string;
  quantity: number;
  requiredIngredients: { itemName: string; quantity: number }[];
}

const DEX = loadJson<Record<string, DexSpecies>>("dex.json", {});
const ITEMS = loadJson<ItemDef[]>("items.json", []);
const LEARN = loadJson<Record<string, { learnset?: Record<string, string[]> }>>("learnsets.json", {});
const RECIPES = loadJson<Recipe[]>("recipes.json", []);
const BASEEXP = loadJson<Record<string, number>>("baseexp.json", {}); // national dex # -> base exp yield
const CATCHRATE = loadJson<Record<string, number>>("catchrate.json", {}); // national dex # -> catch rate (mainline; the original showed the same figures)
const EVYIELD = loadJson<Record<string, Record<string, number>>>("evyield.json", {}); // national dex # -> EVs given (mainline)

const ITEM_BY_NAME = new Map<string, ItemDef>(ITEMS.map((i) => [i.name, i]));
const NAME_TO_KEY = new Map<string, string>(); // species display-name -> dex key
for (const [key, sp] of Object.entries(DEX)) if (sp?.name) NAME_TO_KEY.set(sp.name.toLowerCase(), key);

export const dexKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function dexSpecies(key: string): DexSpecies | undefined {
  return DEX[dexKey(key)] ?? DEX[NAME_TO_KEY.get(key.toLowerCase()) ?? ""];
}
export function speciesKeyOf(nameOrKey: string): string {
  const k = dexKey(nameOrKey);
  if (DEX[k]) return k;
  return NAME_TO_KEY.get(nameOrKey.toLowerCase()) ?? k;
}
const MOVES = loadJson<Record<string, { name: string; type: string; category?: string }>>("moves.json", {});
/** A move's type by its display name. Twin of the client's moveIdFromName() + moveType(). */
export function moveTypeByName(name: string): string {
  const id = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const m = MOVES[id] ?? Object.values(MOVES).find((x) => x.name === name);
  return m?.type ?? "";
}
/** A move's damage category (Physical / Special / Status) by its display name. */
export function moveCategoryByName(name: string): string {
  const id = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const m = MOVES[id] ?? Object.values(MOVES).find((x) => x.name === name);
  return m?.category ?? "";
}
export const allItemNames = () => ITEMS.map((i) => i.name);

export function itemDef(name: string): ItemDef | undefined {
  return ITEM_BY_NAME.get(name);
}
/** Canonical base-experience yield of a species (mainline `b`), keyed by national dex
 *  # so every form shares its base value. Falls back to 64 for species without data.
 *  Client twin: pokedata.ts baseExpYield. */
export function baseExpYield(speciesKey: string): number {
  const num = dexSpecies(speciesKey)?.num;
  return (num != null && BASEEXP[num] != null) ? BASEEXP[num] : 64;
}
/** A species' catch rate, 3 (the Legendaries) to 255, by national dex number so every form shares
 *  it. 45 for a species the table lacks: the commonest low figure, so a gap never makes a catch easy. */
export function catchRate(speciesKey: string): number {
  const num = dexSpecies(speciesKey)?.num;
  return (num != null && CATCHRATE[num] != null) ? CATCHRATE[num] : 45;
}
/** The mainline EV yield of a species by national dex number, or undefined if the table lacks it. */
export function evYieldTable(speciesKey: string): Record<string, number> | undefined {
  const num = dexSpecies(speciesKey)?.num;
  return num != null ? EVYIELD[num] : undefined;
}
export function recipes(): Recipe[] {
  return RECIPES;
}
/** Untradeable = the item's `tradable` flag isn't explicitly true (covers items with
 *  no flag + the "(untradeable)" variants). Mirrors items.ts isUntradeable. */
export function isUntradeable(name: string): boolean {
  const d = ITEM_BY_NAME.get(name);
  return d ? d.tradable !== true : /\(untradeable\)/i.test(name);
}

/** Items that trigger an evolution on USE — every `evoItem` from a `useItem` evo
 *  (real stones) OR a `trade` evo (Metal Coat, King's Rock…). Mirrors the client's
 *  evolution.ts evoItemNames(), derived from the dex so it auto-covers new species. */
let _evoItems: Set<string> | null = null;
export function evoItemNames(): Set<string> {
  if (_evoItems) return _evoItems;
  const s = new Set<string>();
  for (const sp of Object.values(DEX))
    if ((sp.evoType === "useItem" || sp.evoType === "trade") && sp.evoItem) s.add(sp.evoItem);
  s.add("Moss Rock"); // Eevee → Leafeon (items.ts)
  for (const i of BRANCH_EVO_ITEMS) s.add(i); // Nosepass → Probopass (shared evobranch.ts)
  _evoItems = s;
  return s;
}
export const isEvoItem = (name: string) => evoItemNames().has(name);

/** Can this species learn `moveId` from a TM/HM? (an "M" machine code in its
 *  original learnset). Mirrors the client's battle.ts canLearnByTM. */
export function canLearnByTM(speciesKey: string, moveId: string): boolean {
  const codes = LEARN[dexKey(speciesKey)]?.learnset?.[moveId];
  return tmTeachable(codes, moveId);
}

const learnsetMapOf = (speciesKey: string): Record<string, string[]> | null => LEARN[dexKey(speciesKey)]?.learnset ?? null;

/** Every move id a species can learn by ANY method/generation (the full learnset) —
 *  what the Transfer Move Ticket allows. Mirrors battle.ts allLearnableMoves. */
export function allLearnableMoves(speciesKey: string): string[] {
  const ls = learnsetMapOf(speciesKey);
  return ls ? Object.keys(ls) : [];
}

/** Level-up moves of every PRE-evolution in the chain (the Pre-Evo Move Tutor).
 *  Mirrors ui.ts preEvoMoves. */
export function preEvoMoveIds(speciesKey: string): string[] {
  const out = new Set<string>();
  const seen = new Set<string>();
  let cur = dexSpecies(speciesKey)?.prevo;
  while (cur) {
    const key = speciesKeyOf(cur);
    if (seen.has(key)) break;
    seen.add(key);
    const ls = learnsetMapOf(key);
    if (ls) for (const [id, codes] of Object.entries(ls)) if (codes.some((c) => /^[0-9]+L[0-9]+/.test(c))) out.add(id);
    cur = dexSpecies(key)?.prevo;
  }
  return [...out];
}

/** The server's copy of the data, for the tutors' rules (shared tutors.ts). */
export const TUTOR_DEX: TutorDex = {
  learnset: (key) => learnsetMapOf(key),
  prevo: (key) => { const p = dexSpecies(key)?.prevo; return p ? speciesKeyOf(p) : undefined; },
};
/** Does this Pokémon have its species' hidden ability? */
export const hasHiddenAbility = (mon: { species: string; ability?: string }): boolean =>
  isHiddenAbility(mon.ability, dexSpecies(mon.species)?.abilities);

/** True once the data actually loaded (guards features if the files are missing). */
export const gameDataReady = () => Object.keys(DEX).length > 0 && ITEMS.length > 0;
