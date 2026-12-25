// Treasure Chests: the server's side (rules and sources in shared chests.ts).
//
// The chests live here, in the process, like the swarm and the gold rush: which maps hold one,
// where on the map, and until when. The server puts them down, the server decides who opened one
// (the first to ask, with a Treasure Key and the Lunar Ticket in the STORED bag, standing by it),
// and the server rolls what was inside.
import { hasLunarAccess, lunarAccessHint, CHEST_KEY, CHEST_LIFE_MS, CHEST_MAPS, CHEST_REACH, CHEST_TICKET, chestSpots, placeRocks, regionShut, rollChestReward, type ChestReward } from "@pn/shared";
import { mapNamed } from "./battlecheck.js";

export interface Chest { id: number; map: number; mapName: string; region: string; x: number; y: number; until: number }

const chests = new Map<number, Chest>();
let nextId = 1;

/** The chests still standing (expired ones are dropped). */
export function activeChests(now: number): Chest[] {
  for (const [id, c] of chests) if (c.until <= now) chests.delete(id);
  return [...chests.values()];
}

/** Put a chest down: on `onMap`, or on a random one of the original's locations. Null when no
 *  spot could be found (a map with no open floor reachable on foot is skipped). */
export function spawnChest(now: number, onMap?: string, rnd: () => number = Math.random): Chest | null {
  const live = activeChests(now);
  // Only where players can go: 122 of the original's 144 chest spots are in regions still closed
  // (shared regionlock.ts), and a chest nobody can reach is a global notice for nothing.
  const open = CHEST_MAPS.filter((n) => !regionShut((mapNamed(n) as any)?.region));
  if (!onMap && !open.length) return null;
  for (let tries = 0; tries < 12; tries++) {
    const name = onMap ?? open[Math.floor(rnd() * open.length)];
    const m: any = mapNamed(name);
    if (m && typeof m.number === "number") {
      const taken = new Set(live.filter((c) => c.map === m.number).map((c) => `${c.x},${c.y}`));
      for (const r of placeRocks(m, m.number)) taken.add(`${r.x},${r.y}`);
      const spots = chestSpots(m).filter(([x, y]) => !taken.has(`${x},${y}`));
      if (spots.length) {
        const [x, y] = spots[Math.floor(rnd() * spots.length)];
        const c: Chest = { id: nextId++, map: m.number, mapName: name, region: String(m.region ?? ""), x, y, until: now + CHEST_LIFE_MS };
        chests.set(c.id, c);
        return c;
      }
    }
    if (onMap) return null;
  }
  return null;
}

const count = (bag: Record<string, number> | undefined, item: string) => Math.max(0, Math.floor(Number(bag?.[item]) || 0));

export type OpenResult = { error: string; gone?: boolean } | { chest: Chest; bag: Record<string, number>; reward: ChestReward };

/** A player at `at` on map `mapNum` asks to open the chest at (x, y). On success the chest is
 *  gone (so the next to ask finds nothing) and `bag` is the stored bag less one key, plus the reward. */
export function openChest(mapNum: number, at: { x: number; y: number }, x: number, y: number, bag: Record<string, number> | undefined, now: number, rnd: () => number = Math.random, flags?: unknown): OpenResult {
  const chest = activeChests(now).find((c) => c.map === mapNum && c.x === x && c.y === y);
  if (!chest) return { error: "The chest is gone.", gone: true };
  if (Math.abs(at.x - x) > CHEST_REACH || Math.abs(at.y - y) > CHEST_REACH) return { error: "You are too far from the chest." };
  if (!hasLunarAccess(bag, flags)) return { error: `You need the ${CHEST_TICKET} to open Treasure Chests. ${lunarAccessHint()}` };
  if (count(bag, CHEST_KEY) < 1) return { error: "You need a Treasure Key to open this chest." }; // the original's line
  chests.delete(chest.id);
  const reward = rollChestReward(rnd);
  const next = { ...(bag as Record<string, number>) };
  next[CHEST_KEY] = count(bag, CHEST_KEY) - 1;
  if (next[CHEST_KEY] <= 0) delete next[CHEST_KEY];
  next[reward.item] = count(bag, reward.item) + reward.qty;
  return { chest, bag: next, reward };
}

/** For tests. */
export function clearChests(): void { chests.clear(); nextId = 1; }
/** Take one chest away (an admin). Returns it, or null. */
export function removeChest(id: number): Chest | null { const c = chests.get(id) ?? null; chests.delete(id); return c; }
/** The chest maps players can reach now (for the Dev Panel's list). */
export function chestMapsOpen(): string[] { return CHEST_MAPS.filter((n) => !regionShut((mapNamed(n) as any)?.region)); }
