// Dev Panel → 🧭 Teleport: every map the game has, with what the menu needs to sort it (region,
// indoors / cave) and a good place to land (owner, 2026-12-16). Built from the same map files the
// door check reads (mapgate.ts), so a map added with the Map Maker shows up without anything else.
import { seasonOfMap } from "@pn/shared";
import { freshJson } from "./battlecheck.js";

export interface CatalogMap {
  n: string;          // name
  num: number;        // map number
  r: string;          // region ("Kanto", …, "Event"; "" when the file has none)
  k: "in" | "cave" | "out"; // indoors, cave, or outdoors
  w: number; h: number;
  ev?: string;        // the seasonal event that owns it (seasonOfMap)
  at?: [number, number]; // where a door into it lands most often: a sensible spot to arrive
}

let cache: { files: unknown[]; list: CatalogMap[] } | null = null;

export function mapCatalog(): CatalogMap[] {
  const index = freshJson<Record<string, number>>("maps/index.json", {});
  const names = Object.keys(index);
  const maps = names.map((n) => [n, freshJson<any>(`maps/map${index[n]}.json`, null)] as const);
  // freshJson hands back the SAME object until a file changes on disk: rebuild only then.
  const files: unknown[] = [index, ...maps.map(([, m]) => m)];
  if (cache && cache.files.length === files.length && cache.files.every((f, i) => f === files[i])) return cache.list;

  // Door landings: for every exit in the game, count where it puts you on its target map.
  const landings = new Map<string, Map<string, number>>();
  for (const [, m] of maps) {
    for (const e of (m?.exits ?? []) as { targetMap?: string; tarX?: number; tarY?: number }[]) {
      if (!e?.targetMap || !(e.targetMap in index) || !Number.isInteger(e.tarX) || !Number.isInteger(e.tarY)) continue;
      const counts = landings.get(e.targetMap) ?? landings.set(e.targetMap, new Map()).get(e.targetMap)!;
      const k = `${e.tarX},${e.tarY}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  const list: CatalogMap[] = [];
  for (const [n, m] of maps) {
    if (!m) continue;
    const c: CatalogMap = {
      n, num: index[n], r: String(m.region ?? ""),
      k: m.isIndoors ? "in" : m.isCave ? "cave" : "out",
      w: m.width | 0, h: m.height | 0,
    };
    const ev = seasonOfMap(n);
    if (ev) c.ev = ev;
    const counts = landings.get(n);
    if (counts?.size) {
      const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      const [x, y] = best.split(",").map(Number);
      if (x >= 0 && y >= 0 && x < c.w && y < c.h) c.at = [x, y];
    }
    list.push(c);
  }
  cache = { files, list };
  return list;
}
