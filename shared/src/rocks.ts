// Where a map's minable rocks sit, and which rock each one is. Shared because the server has to know
// what's being broken. Faithful to the original's ground rocks: each sits ON a FLOOR tile against a
// cave wall (like a boulder), blocking that tile — you mine it from an adjacent tile. Spots are
// chosen with ≥3 open neighbours (+ no adjacent rock) so a rock can never trap you. Seeded by map
// number → same layout for all. (NOTE: the ORIGINAL's exact rock coordinates lived on its game
// server and aren't in any recovered file, so positions are generated here rather than copied.)
import { areaRocks, type RockRarity } from "./mining";
import { isWalkable, isWater, isDiveable } from "./tiles";

export interface RockMap {
  name: string; width: number; height: number;
  collision1?: (number | null)[][] | null;
  exits?: { x: number; y: number }[]; npcs?: { x: number; y: number }[];
  signs?: { x: number; y: number }[]; pcs?: { x: number; y: number }[];
  rockSpots?: [number, number][];
}
export interface PlacedRock { x: number; y: number; rarity: RockRarity; }

/** Where you are set down on a map that has no exit to walk in through. The five Sinnoh Underground
 *  sections are reached only through the Underground Men (client transit.ts, which reads its
 *  landing tiles from here), so the exits alone find no floor on four of them. */
export const ROCK_ENTRY: Record<string, [number, number]> = {
  "Sinnoh Underground Top Left": [53, 3],
  "Sinnoh Underground Top Right": [27, 27],
  "Sinnoh Underground Middle Left": [68, 39],
  "Sinnoh Underground Bottom Left": [40, 29],
  "Sinnoh Underground Bottom Right": [75, 21],
  // The four worlds beyond Spear Pillar. Cynthia sets you down beside her at the top of the room
  // and takes you back; the exit tile the map file carries (18,49) is walled in on all four.
  "Spear Pillar (Time)": [18, 9],
  "Spear Pillar (Space)": [18, 9],
  "Spear Pillar (Distortion World)": [18, 9],
  "Spear Pillar (Purified World)": [18, 9],
};

/** This map's rocks: a function of the map alone, so the client that draws them and the server that
 *  breaks them always hold the same layout. (The client used to add the player's own tile to the
 *  flood fill. On a map with no exits that gave it rocks the server did not have, and every swing
 *  there was refused.) */
export function placeRocks(m: RockMap, mapNum: number): PlacedRock[] {
  const out = new Map<string, PlacedRock>();
  const set = areaRocks(m.name);
  if (!set?.length) return [];
  // Deterministic per-map RNG (mulberry32) so placement is stable across clients/reloads.
  // Shared by both the hand-authored override and the auto placer below.
  let s = (mapNum * 2654435761) >>> 0;
  const rng = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const weights = set.map((_, i) => set.length - i); // earlier in the set = more common
  const totalW = weights.reduce((a, b) => a + b, 0);
  const pickRarity = (): RockRarity => { let r = rng() * totalW; for (let i = 0; i < set.length; i++) { r -= weights[i]; if (r <= 0) return set[i]; } return set[set.length - 1]; };
  const placeRock = (x: number, y: number) => {
    if (out.has(`${x},${y}`)) return;
    out.set(`${x},${y}`, { x, y, rarity: pickRarity() });
  };
  // Per-map HAND-AUTHORED rock spots. Some caves (e.g. Rock Tunnel F2) have collision that
  // doesn't cleanly match their art — raised walls and STEP platforms are flagged walkable —
  // so the auto placer can't tell them from real floor and drops rocks in/behind them. Such a
  // map ships an exact `rockSpots` list (chosen on genuine open floor); we use it verbatim.
  if (Array.isArray(m.rockSpots) && m.rockSpots.length) {
    for (const spot of m.rockSpots) if (Array.isArray(spot) && spot.length === 2) placeRock(spot[0], spot[1]);
    return [...out.values()];
  }
  const col = m.collision1 ?? [];
  const walkable = (x: number, y: number) => { const v = col[y]?.[x]; return v != null && isWalkable(v, { surfing: false } as any) && !isWater(v); };
  const NB: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const key = (x: number, y: number) => `${x},${y}`;
  // REACHABILITY: only place on the walkable floor the player can actually reach. Many cave
  // maps flag their raised rocky WALLS as "walkable" too, but those pockets are sealed off by
  // non-walkable borders — a rock dropped there is stranded inside a wall (unreachable). So we
  // flood-fill from the map's exits (and its ROCK_ENTRY tile, if it has one) and keep only that.
  const reach = new Set<string>();
  const q: [number, number][] = [];
  const seed = (x: number, y: number) => { if (walkable(x, y) && !reach.has(key(x, y))) { reach.add(key(x, y)); q.push([x, y]); } };
  for (const e of m.exits ?? []) { seed(e.x, e.y); for (const [a, b] of NB) seed(e.x + a, e.y + b); }
  const entry = ROCK_ENTRY[m.name];
  if (entry) seed(entry[0], entry[1]);
  while (q.length) { const [x, y] = q.pop()!; for (const [a, b] of NB) seed(x + a, y + b); }
  // A map you can only come into ACROSS WATER has no floor at its door: Turtle Cove's one exit is
  // a water tile (you surf in from Distant Isles), and the Water Temple has no exit at all (you
  // surface into it from the Deep Abyssal Ruins). Both had rocks in the original. So when the
  // walk-in fill finds nothing, fill again as a surfer would travel, starting from the exits and
  // the dive spots, and keep the land that reaches. Only maps the first fill left empty get here,
  // so every other map's rocks stay exactly where they were.
  if (!reach.size) {
    const passable = (x: number, y: number) => { const v = col[y]?.[x]; return v != null && (isWater(v) || isWalkable(v, { surfing: true } as any)); };
    const seen = new Set<string>();
    const wq: [number, number][] = [];
    const visit = (x: number, y: number) => { if (passable(x, y) && !seen.has(key(x, y))) { seen.add(key(x, y)); wq.push([x, y]); } };
    for (const e of m.exits ?? []) { visit(e.x, e.y); for (const [a, b] of NB) visit(e.x + a, e.y + b); }
    for (let y = 0; y < col.length; y++) for (let x = 0; x < (col[y]?.length ?? 0); x++) if (isDiveable(col[y]![x] as number)) visit(x, y);
    while (wq.length) { const [x, y] = wq.pop()!; for (const [a, b] of NB) visit(x + a, y + b); }
    for (const k of seen) { const [x, y] = k.split(",").map(Number); if (walkable(x, y)) reach.add(k); }
  }
  if (!reach.size) return []; // no reachable floor found → place nothing rather than guess
  const floor = (x: number, y: number) => reach.has(key(x, y));   // a tile the player can stand on
  const obstacle = (x: number, y: number) => !floor(x, y);        // wall / water / tree / sealed pocket / off-map
  // Never place on/next to an exit, or on an NPC/sign/PC tile.
  const reserved = new Set<string>();
  for (const e of m.exits ?? []) for (const [a, b] of [[0, 0], ...NB]) reserved.add(key(e.x + a, e.y + b));
  for (const n of m.npcs ?? []) reserved.add(key(n.x, n.y));
  for (const t of m.signs ?? []) reserved.add(key(t.x, t.y));
  for (const p of m.pcs ?? []) reserved.add(key(p.x, p.y));
  // DIAGONAL openness: also require ≥2 of the 4 corner neighbours to be reachable
  // floor. With ≥3 orthogonal open + ≥2 diagonal open a rock sits in ≥5/8 open floor —
  // genuinely in the open, not wedged into a bridge-pit or the fringe of a wall (which
  // reads as "stuck in the wall", the reported bug). `strict` is preferred; `loose` is
  // the old rule, used only as a fallback so a tight cave never ends up with no rocks.
  const DIAG: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const strict: [number, number][] = [];
  const loose: [number, number][] = [];
  for (let y = 0; y < col.length; y++) {
    const row = col[y]; if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      if (!floor(x, y) || reserved.has(key(x, y))) continue;
      const walls = NB.filter(([a, b]) => obstacle(x + a, y + b)).length;
      const opens = NB.filter(([a, b]) => floor(x + a, y + b)).length;
      if (!(walls >= 1 && opens >= 3)) continue; // against a wall, ≥3 reachable open sides (never traps / blocks a path)
      loose.push([x, y]);
      if (DIAG.filter(([a, b]) => floor(x + a, y + b)).length >= 2) strict.push([x, y]);
    }
  }
  const cands: [number, number][] = strict.length ? strict : loose;
  if (!cands.length) return [];
  for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
  const count = Math.max(5, Math.min(14, Math.round((m.width * m.height) / 220)));
  let placed = 0;
  for (const [x, y] of cands) {
    if (placed >= count) break;
    if (NB.some(([a, b]) => out.has(`${x + a},${y + b}`))) continue; // space rocks so two can't co-block a passage
    placeRock(x, y);
    placed++;
  }
  return [...out.values()];
}
