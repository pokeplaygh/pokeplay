// Map instances (2026-12-14): at most INSTANCE_CAP trainers share one copy of a map.
//
// Every map is split the same way. A trainer arriving on a map goes into the LOWEST-numbered
// instance that still has room, so instance 1 fills to the cap before anyone lands in 2, and a
// seat freed in instance 1 (30 → 29) is the next newcomer's. Nobody already on the map is moved:
// a trainer keeps their instance until they leave the map.
//
// What an instance changes: who you see walking around and who hears your Local chat. The world
// itself is shared (chests, the World Boss, events, Global chat, trades and battles by name), and
// so is the count of players online.
//
// The server sends each client only the trainers in its own map instance (Colyseus StateView in
// WorldRoom), so a crowded map no longer streams every step of every trainer to every player.

/** Trainers per map instance. PP_INSTANCE_CAP overrides it (a small number to test with). */
export function instanceCap(): number {
  const n = Number(process.env.PP_INSTANCE_CAP);
  return Number.isInteger(n) && n >= 1 ? n : 30;
}

/** The instance a trainer arriving on a map goes into: the lowest-numbered one with room.
 *  `counts` holds how many trainers each instance of that map has now (the arriving one not
 *  counted). `want` is an instance asked for by name (/instance, a staff /tp to a player): it is
 *  given when it has room, or always with `force` (staff). */
export function pickInstance(counts: ReadonlyMap<number, number>, cap = instanceCap(), want?: number, force = false): number {
  if (want !== undefined && Number.isInteger(want) && want >= 1 && want <= 999 && (force || (counts.get(want) ?? 0) < cap)) return want;
  for (let k = 1; ; k++) if ((counts.get(k) ?? 0) < cap) return k;
}

/** How many trainers each instance of `map` has, leaving out `except` (the one being placed). */
export function instanceCounts(players: Iterable<{ id: string; map: number; inst: number }>, map: number, except?: string): Map<number, number> {
  const out = new Map<number, number>();
  for (const p of players) if (p.map === map && p.id !== except) out.set(p.inst, (out.get(p.inst) ?? 0) + 1);
  return out;
}

/** "Instance 2 · 17/30" style summary for /instance and the Dev Panel: every instance of the map. */
export function describeInstances(counts: ReadonlyMap<number, number>, cap = instanceCap()): string {
  const ks = [...counts.keys()].filter((k) => (counts.get(k) ?? 0) > 0).sort((a, b) => a - b);
  return ks.length ? ks.map((k) => `${k}: ${counts.get(k)}/${cap}`).join(", ") : "empty";
}
