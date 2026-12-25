// Opening boxes, hatching eggs and redeeming vouchers, server-side. The client used to take the box
// out of its own bag, roll the result itself and add it, so a tampered one could open a Mystery Box
// straight to the 1 Year GM Ticket, hatch every egg shiny, or pull a legendary from a Pokemon Box
// it never owned. The server now checks the box is in the STORED bag, takes it, rolls, builds any
// Pokémon and stores the result. Pure: it returns the save patch and the caller persists it.
import { getX2 } from "./worldstate.js";
import { X2_MULT } from "@pn/shared";
import { creditShop, EVENT_CAT } from "./creditcfg.js";
import {
  EGG_TIER, EVO_STONES, GRANT_BOXES, ITEM_BOXES, LOOT_BOXES, LOOT_JACKPOT_CHANCE, LOOT_RARE_CHANCE,
  MYSTERY_COMMON, MYSTERY_JACKPOT, MYSTERY_RARE, MYSTERY_FIXED, VOUCHERS, boxKind, isLegendary, tmBundleCategory, type BoxKind, type LootEntry,
  BOX_PITY, TM_BOX_JACKPOT_CHANCE, STONE_BOX_JACKPOT_CHANCE, TM_BUNDLES, TM_BUNDLE_MOVES,
} from "@pn/shared";
import { addMonToParty } from "./box.js";
import { readJson } from "./battlecheck.js";
import { allItemNames, dexKey, dexSpecies, itemDef } from "./gamedata.js";
import { projectInventory, takeItems } from "./inventory.js";
import { syncNatureOf } from "./sync.js";
import { buildCaughtMon, type SrvMon } from "./progression.js";

// Twins of the client's values (pokedata.ts SHINY_RATE; abilities.ts syncNature).
const SHINY_RATE = 1024;
const SYNC_CHANCE = 0.26, SYNC_CHANCE_LEGENDARY = 0.63; // the original: "Legendaries from the shop and Event Legends have a 63% chance to sync"

export interface OpenCtx { catcher?: string; rnd?: () => number; }
export interface OpenDone {
  patch: Record<string, unknown>;
  box: string; kind: BoxKind;
  items: { item: string; qty: number }[]; // what entered the bag
  mon?: SrvMon;                           // the Pokémon delivered
  toStorage?: boolean;                    // …into the PC, because the party was full
  shiny?: boolean; legendary?: boolean;
  rare?: boolean;                         // an Extremely Rare species (announced, extremelyRare())
  jackpot?: boolean;
  pity?: boolean;                         // this was the Nth box of its kind: the guaranteed rare prize
}

// Every TM in the game: numbered ("TM26 - Earthquake") and not ("TM - Leech Life"). "TM boxes can
// contain any Tm that is in the game."
const TM_NAME = /^TM\d* - (.+)$/;
const allTms = () => allItemNames().filter((n) => TM_NAME.test(n));
const moveKey = (m: string) => m.toLowerCase().replace(/[^a-z0-9]/g, "");
/** The TMs a TM Bundle holds: one of each move on the original's list for that bundle. */
export function bundleTms(category: "Physical" | "Special" | "Status"): string[] {
  const byMove = new Map(allTms().map((n) => [moveKey(TM_NAME.exec(n)![1]), n]));
  return TM_BUNDLE_MOVES[category].map((m) => byMove.get(moveKey(m))).filter((n): n is string => !!n);
}
/** "A random tradable Mega Stone (every Mega Stone other than the E4 Prizes)": the E4 prizes are the untradeable ones. */
export const tradableMegaStones = () => allItemNames().filter((n) => itemDef(n)?.type === "MegaStone" && itemDef(n)?.tradable === true);

type Tables = Record<string, Record<string, { species: string; rarity?: string }[]>>;
let eggPools: Record<string, string[]> | null = null;
/** Every species that appears at this rarity anywhere in the encounter tables. */
export function speciesAtRarity(rarity: string): string[] {
  if (!eggPools) {
    eggPools = {};
    const tables = readJson<Tables>("data/encounters.json", {});
    for (const area of Object.values(tables)) for (const slots of Object.values(area)) for (const s of slots ?? []) {
      const pool = (eggPools[s.rarity ?? "Common"] ??= []);
      if (!pool.includes(s.species)) pool.push(s.species);
    }
  }
  return eggPools[rarity] ?? [];
}

let erOnly: Set<string> | null = null;
/** A species that is Extremely Rare everywhere it lives in the wild (Dratini, the starters, Feebas…).
 *  Getting one from a box, egg or shop is announced to everyone, like meeting one in the wild. */
export function extremelyRare(speciesKey: string): boolean {
  if (!erOnly) {
    const tiers = new Map<string, Set<string>>();
    const tables = readJson<Tables>("data/encounters.json", {});
    for (const area of Object.values(tables)) for (const slots of Object.values(area)) for (const s of slots ?? []) {
      if (!tiers.has(s.species)) tiers.set(s.species, new Set());
      tiers.get(s.species)!.add(s.rarity ?? "Common");
    }
    erOnly = new Set([...tiers].filter(([, t]) => t.size === 1 && t.has("ExtremelyRare")).map(([k]) => k));
  }
  return erOnly.has(String(speciesKey).toLowerCase());
}

/** The Decorative Box's ordinary prizes, as the original had them: "any of the decorative items
 *  found in the credit store excluding old or current event ones". Read from the Credit Shop as it
 *  stands now (the admins' edits included), so the two never drift apart. */
export function decoBoxCommons(): string[] {
  // Nor one priced above the box itself: the box is not a discount on anything.
  const boxCost = creditShop().items.find((i) => i.name === "Decorative Box")?.cost ?? 5;
  return creditShop().items
    // Not a limited one either (a set number for sale, or on sale until a date): a box must not be a way round that.
    .filter((i) => i.category !== EVENT_CAT && !i.season && i.left == null && i.until == null && i.cost <= boxCost && itemDef(i.name)?.type === "Decorative")
    .map((i) => i.name);
}

/** Open one `name` from the stored save. */
export function openBox(blob: unknown, name: string, ctx: OpenCtx = {}): OpenDone | { error: string } {
  const kind = boxKind(String(name));
  // An item that only LOOKS like an egg (Lucky Egg, Shiny Egg, an egg backpack) isn't one.
  if (!kind || (kind === "egg" && (!itemDef(name) || itemDef(name)!.held))) return { error: "That can't be opened." };
  const rnd = ctx.rnd ?? Math.random;
  const pick = <T>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))];
  const inv = structuredClone(projectInventory(blob));
  if ((inv.bag[name] ?? 0) < 1) return { error: `You have no ${name}.` };

  const out: OpenDone = { patch: {}, box: name, kind, items: [] };
  // Bad-luck protection: every Nth box of a kind is a guaranteed rare prize (BOX_PITY).
  let pity = false;
  if (Object.prototype.hasOwnProperty.call(BOX_PITY, name)) {
    const opened = { ...((blob as any)?.boxesOpened ?? {}) } as Record<string, number>;
    opened[name] = (opened[name] | 0) + 1;
    pity = opened[name] % BOX_PITY[name] === 0;
    out.patch.boxesOpened = opened;
  }
  const give = (item: string, qty = 1) => { inv.bag[item] = (inv.bag[item] ?? 0) + qty; out.items.push({ item, qty }); };
  const loot = (e: LootEntry) => give(e.item, Array.isArray(e.qty) ? e.qty[0] + Math.floor(rnd() * (e.qty[1] - e.qty[0] + 1)) : e.qty ?? 1);
  /** Build and deliver a Pokémon: Lv40 for a legendary, Lv5 otherwise; plain shiny odds. */
  const hatch = (species: string): boolean => {
    const key = dexKey(species);
    const legendary = isLegendary(key);
    const shiny = rnd() < 1 / SHINY_RATE;
    // Synchronize: a living lead with it can pass its nature on (26%, 63% for a legendary).
    const lead = inv.party[0];
    const syncFrom = syncNatureOf(inv.party as any); // the lead, or a Synchronize Stone holder
    const nature = syncFrom && rnd() < (legendary ? SYNC_CHANCE_LEGENDARY : SYNC_CHANCE) ? syncFrom : undefined;
    const mon = buildCaughtMon(key, legendary ? 40 : 5, shiny, ctx.catcher ?? "", undefined, { nature });
    if (!mon) return false;
    out.toStorage = addMonToParty(inv.party, inv.storage, mon).to === "box";
    out.mon = mon; out.shiny = shiny; out.legendary = legendary; out.rare = !legendary && extremelyRare(key);
    out.patch.party = inv.party; out.patch.storage = inv.storage;
    return true;
  };

  if (kind === "grant") {
    const cfg = GRANT_BOXES[name];
    // The Ice Pokemon Box's Articuno / Regice: "1% … during x2 it becomes 2%" (an x2 Legendary event).
    const rareChance = (cfg.rare?.chance ?? 0) * (name === "Ice Pokemon Box" && getX2().legend ? X2_MULT : 1);
    const pool = cfg.rare && rnd() < rareChance ? cfg.rare.pool : cfg.pool;
    if (!hatch(pick(pool))) return { error: `The ${name} wouldn't open.` };
  } else if (kind === "itembox") {
    const cfg = ITEM_BOXES[name];
    const jackpot = rnd() < cfg.jackpotChance;
    if (cfg.commonPokemon) {
      // Starter box: always a random starter; a jackpot ALSO gives the matching Onesie.
      if (!hatch(pick(cfg.commonPokemon))) return { error: `The ${name} wouldn't open.` };
      if (jackpot) { give(`${out.mon!.name} Onesie`); out.jackpot = true; }
    } else {
      // Decorative box: 1% a jackpot-only cosmetic, else one of the Credit Shop's decorative items.
      const pool = cfg.jackpotCosmetics ?? [], commons = decoBoxCommons();
      // Nothing ordinary to give (the shop was edited so that no decorative item qualifies): the box
      // stays shut. It must never turn into a sure jackpot.
      if (!commons.length) return { error: `The ${name} can't be opened right now.` };
      if (jackpot) {
        if (!pool.length) return { error: `The ${name} is empty.` };
        give(pick(pool)); out.jackpot = true;
      } else give(pick(commons));
    }
  } else if (kind === "loot") {
    const hasJackpot = LOOT_BOXES[name].jackpot;
    const r = rnd();
    const jackpotAt = hasJackpot ? LOOT_BOXES[name].jackpotChance ?? LOOT_JACKPOT_CHANCE : 0;
    // After the jackpot, the Mystery Box's two prizes with their own odds (MYSTERY_FIXED); a pity
    // box always takes the rare tier instead.
    const fixed = name === "Mystery Box" ? MYSTERY_FIXED : [];
    let at = jackpotAt, fixedHit: string | null = null;
    for (const f of fixed) { if (!fixedHit && r >= at && r < at + f.chance) fixedHit = f.item; at += f.chance; }
    if (r < jackpotAt) { loot(pick(LOOT_BOXES[name].jackpotPool ?? MYSTERY_JACKPOT)); out.jackpot = true; }
    else if (fixedHit && !pity) loot({ item: fixedHit });
    else if (r < LOOT_RARE_CHANCE + at || pity) { loot(pick(LOOT_BOXES[name].rare ?? MYSTERY_RARE)); out.pity = pity && r >= LOOT_RARE_CHANCE + at; }
    else loot(pick(LOOT_BOXES[name].common ?? MYSTERY_COMMON));
  } else if (kind === "stone") {
    const megas = tradableMegaStones();
    if (megas.length && (rnd() < STONE_BOX_JACKPOT_CHANCE || pity)) { give(pick(megas)); out.jackpot = !pity; out.pity = pity; }
    else give(pick(EVO_STONES));
  } else if (kind === "tm") {
    if (rnd() < TM_BOX_JACKPOT_CHANCE || pity) { give(pick(TM_BUNDLES)); out.jackpot = !pity; out.pity = pity; }
    else {
      const tms = allTms();
      if (!tms.length) return { error: "No matching TMs available." };
      give(pick(tms));
    }
  } else if (kind === "tmbundle") {
    // A bundle is the whole list: one of every TM on it.
    const tms = bundleTms(tmBundleCategory(name));
    if (!tms.length) return { error: "No matching TMs available." };
    for (const tm of tms) give(tm);
  } else if (kind === "egg") {
    const tier = EGG_TIER[name];
    const species = tier ? pick(speciesAtRarity(tier).length ? speciesAtRarity(tier) : ["pidgey"]) : name.replace(/ Egg$/, "");
    if (!hatch(species)) return { error: `The ${name} wouldn't hatch.` };
  } else {
    give(VOUCHERS[name]);
  }

  takeItems(inv.bag, name, 1);
  out.patch.bag = inv.bag;
  return out;
}
