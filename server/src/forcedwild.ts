// An admin's "next encounter" for a trainer (Dev Panel → a trainer → 🎯 Next Encounter): the next
// wild Pokémon they meet is a random one of a rarity on the map they are on, or one species, and
// may be made shiny. Used once, then gone. A rarity the map doesn't have waits for a map that has
// it. Kept on disk (PP_DATA_DIR/forcedwild.json) so a restart doesn't lose one that was set.
import fs from "node:fs";
import path from "node:path";
import { isLegendary } from "@pn/shared";
import { dexSpecies } from "./gamedata.js";
import { wildTable, wildBand, type Method, type WildContext } from "./encounter.js";

export const FORCE_RARITIES = ["Common", "Uncommon", "Rare", "VeryRare", "ExtremelyRare"] as const;
export type ForceRarity = (typeof FORCE_RARITIES)[number];
export const RARITY_LABEL: Record<ForceRarity, string> = { Common: "Common", Uncommon: "Uncommon", Rare: "Rare", VeryRare: "Very Rare", ExtremelyRare: "Extremely Rare" };

export interface ForcedWild { rarity?: ForceRarity; species?: string; shiny: boolean; by: string; at: number }

const fileOf = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "forcedwild.json");
let all: Record<string, ForcedWild> | null = null;
function load(): Record<string, ForcedWild> {
  if (all) return all;
  try { const raw = JSON.parse(fs.readFileSync(fileOf(), "utf8")); all = raw && typeof raw === "object" ? raw : {}; } catch { all = {}; }
  return all!;
}
function flush() {
  try { fs.writeFileSync(fileOf() + ".tmp", JSON.stringify(load())); fs.renameSync(fileOf() + ".tmp", fileOf()); }
  catch (e: any) { console.warn("[forcedwild] could not save:", e?.message); }
}
export function _resetForced() { all = {}; }

export const forcedFor = (wallet: string): ForcedWild | undefined =>
  wallet && Object.prototype.hasOwnProperty.call(load(), wallet) ? load()[wallet] : undefined;

/** Set one from the editor's fields; the cleaned order, or why not. */
export function setForced(wallet: string, m: { rarity?: unknown; species?: unknown; shiny?: unknown }, by: string, now = Date.now()): ForcedWild | { error: string } {
  const sp = String(m?.species ?? "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  const rarity = FORCE_RARITIES.find((r) => r === m?.rarity);
  if (sp) {
    const key = dexSpecies(sp) ? sp : sp.replace(/-/g, "");
    if (!dexSpecies(key)) return { error: `No Pokémon called "${String(m?.species)}".` };
    load()[wallet] = { species: key, shiny: m?.shiny === true, by, at: now };
  } else if (rarity) load()[wallet] = { rarity, shiny: m?.shiny === true, by, at: now };
  else return { error: "Pick a rarity or type a Pokémon." };
  flush();
  return load()[wallet];
}
export function clearForced(wallet: string): void {
  if (forcedFor(wallet)) { delete load()[wallet]; flush(); }
}

/** Plain words: "a shiny Extremely Rare from the area", "a Dratini". */
export function describeForced(f: ForcedWild): string {
  const what = f.species ? dexSpecies(f.species)?.name ?? f.species : `${RARITY_LABEL[f.rarity!]} Pokémon from the area`;
  return `${f.shiny ? "a Shiny " : /^[AEIOU]/.test(what) ? "an " : "a "}${what}`;
}

/** The Pokémon this encounter becomes, or null when the order can't be met here (a rarity the
 *  map's table for this method doesn't have: it keeps waiting). */
export function pickForced(f: ForcedWild, c: { map: string; method: Method; partyLevels: number[]; swarm?: [string, string][] | null; season?: string | null; badges?: number; rolledLevel?: number }, rnd: () => number = Math.random):
  { species: string; level: number; rarity: string; legendary: boolean } | null {
  const table = wildTable({ ...(c as Partial<WildContext>), flags: [], bag: {}, caught: 0, leadItem: null, encMult: 1, x2Legend: false, lle: {} } as WildContext);
  const [lo, hi] = wildBand(c.map, c.partyLevels);
  const level = c.rolledLevel ?? lo + Math.floor(rnd() * (Math.max(lo, hi) - lo + 1));
  if (f.species) {
    const tier = table.find((s) => s.species === f.species)?.rarity ?? (isLegendary(f.species) ? "ExtremelyRare" : "Rare");
    return { species: f.species, level, rarity: tier, legendary: isLegendary(f.species) };
  }
  const pool = table.filter((s) => (s.rarity ?? "Common") === f.rarity);
  if (!pool.length) return null;
  const pick = pool[Math.floor(rnd() * pool.length)].species;
  return { species: pick, level, rarity: f.rarity!, legendary: isLegendary(pick) };
}

/** Which rarities a map has, by method (for the editor's hint). */
export function raritiesOn(map: string): Record<Method, ForceRarity[]> {
  const out = {} as Record<Method, ForceRarity[]>;
  for (const method of ["grass", "surf", "fish"] as Method[]) {
    const t = wildTable({ map, method, flags: [], bag: {}, caught: 0, leadItem: null, partyLevels: [], encMult: 1, x2Legend: false, lle: {} });
    out[method] = FORCE_RARITIES.filter((r) => t.some((s) => (s.rarity ?? "Common") === r));
  }
  return out;
}
