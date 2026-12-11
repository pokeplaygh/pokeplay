// Tile semantics from the original game's `MapTiles` enum (recovered from
// GameAssembly). collision1 cells use these values.
export enum MapTile {
  Walkable = 0,
  NonWalkable = 1,
  Water = 2,
  TallGrass = 3,
  LedgeDown = 4,
  Boulder = 5,
  Tree = 6,
  Flowers = 7,
  Snorlax = 8,
  WaterWalkable = 9,
  WaterNonWalkable = 10,
  Sudowoodo = 11,
  Diveable = 12,
  FlowersHoenn = 13,
  Waterfall = 14,
  Surfacable = 15,
  Ice = 16,
  TallGrassSnow = 17,
  IceFishing = 18,
  SnowFootprints = 19,
  LayerChange0 = 20,
  LayerChange1 = 21,
  LayerChange0Waterfall = 22,
  LayerChange1Waterfall = 23,
  LayerChange0Water = 24,
  LayerChange1Water = 25,
  LedgeUp = 26,
  LedgeLeft = 27,
  LedgeRight = 28,
}

/** Land tiles you can always step on (grass/flowers/ice/snow included). Ledges are
 *  NOT here — they're one-way hops handled separately. */
const LAND_WALKABLE = new Set<number>([
  MapTile.Walkable,
  MapTile.TallGrass,
  MapTile.Flowers,
  MapTile.FlowersHoenn,
  MapTile.Ice,
  MapTile.TallGrassSnow,
  MapTile.SnowFootprints,
  MapTile.LayerChange0,
  MapTile.LayerChange1,
]);

/** Water tiles you can be on while surfing (incl. the layer-tagged water/waterfall
 *  variants used on multi-level maps). */
const WATER = new Set<number>([
  MapTile.Water,
  MapTile.WaterWalkable,
  MapTile.Diveable,
  MapTile.Waterfall,
  MapTile.Surfacable,
  MapTile.LayerChange0Waterfall,
  MapTile.LayerChange1Waterfall,
  MapTile.LayerChange0Water,
  MapTile.LayerChange1Water,
]);

/** Directional one-way ledges → the only direction you may hop across them. */
const LEDGE_DIR: Record<number, "down" | "up" | "left" | "right"> = {
  [MapTile.LedgeDown]: "down",
  [MapTile.LedgeUp]: "up",
  [MapTile.LedgeLeft]: "left",
  [MapTile.LedgeRight]: "right",
};

/** If `value` is a ledge tile, the direction you may hop over it (else null). */
export function ledgeDir(value: number): "down" | "up" | "left" | "right" | null {
  return LEDGE_DIR[value] ?? null;
}

/** Ice makes you slide one tile further in your current direction. */
export function isIce(value: number): boolean {
  return value === MapTile.Ice;
}

/** A Dive entry/exit tile (used with the map's diveMap target). */
export function isDiveable(value: number): boolean {
  return value === MapTile.Diveable;
}

/** A waterfall tile — surfable only WITH the Waterfall ability (else it blocks). */
export function isWaterfall(value: number): boolean {
  return value === MapTile.Waterfall || value === MapTile.LayerChange0Waterfall || value === MapTile.LayerChange1Waterfall;
}

/** Which collision layer this tile switches you onto (0 or 1), or null if it's not
 *  a layer-change tile. Even values (20/22/24) → layer 0; odd (21/23/25) → layer 1. */
export function layerChangeTo(value: number): 0 | 1 | null {
  switch (value) {
    case MapTile.LayerChange0: case MapTile.LayerChange0Waterfall: case MapTile.LayerChange0Water: return 0;
    case MapTile.LayerChange1: case MapTile.LayerChange1Waterfall: case MapTile.LayerChange1Water: return 1;
    default: return null;
  }
}

export interface MoveAbilities {
  surfing: boolean; // water is only walkable WHILE surfing (start surf by interacting with water)
}

export function isWalkable(value: number, ab: MoveAbilities): boolean {
  if (LAND_WALKABLE.has(value)) return true;
  if (ab.surfing && WATER.has(value)) return true;
  return false;
}

/** A cuttable-tree obstacle tile (rendered as a tree sprite; blocks until Cut). */
export function isTree(value: number): boolean {
  return value === MapTile.Tree;
}

/** The Route 12 Snorlax obstacle tile (rendered as a Snorlax sprite; blocks until
 *  the player owns the Poké Flute). */
export function isSnorlax(value: number): boolean {
  return value === MapTile.Snorlax;
}

export function isGrass(value: number): boolean {
  return value === MapTile.TallGrass || value === MapTile.TallGrassSnow;
}

export function isWater(value: number): boolean {
  return WATER.has(value);
}
