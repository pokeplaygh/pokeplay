// The Pokédex's caught list, server-side.
//
// `caught` used to be whatever the client saved. It now decides real things: 600 caught entries
// open the uber legendaries' maps, 500 pay Collector IV and its Castle Key. So once the server
// owns the inventory (PP_OWN) it owns this list too:
//   · every species that enters the STORED party or PC is added here, by the save store itself
//     (saves.ts calls caughtWithOwned on any write that carries a party or a PC). A client's
//     save carries neither under PP_OWN, so only the server's own writes do this: a catch, a
//     gift, an evolution, a fossil, a shop Pokémon, a trade claimed from the Item Box.
//   · a client's save may only name species the store already has, or that sit in the stored
//     party or PC. Anything else is left out (and reported by the room).
// What a trainer had caught before this is kept as it was.
//
// Pure functions over plain records, so they test without a room.
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x).map((s) => s.toLowerCase()) : []);
const speciesOf = (list: unknown): string[] =>
  Array.isArray(list) ? list.map((m) => String((m as { species?: unknown } | null)?.species ?? "").toLowerCase()).filter(Boolean) : [];
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** The species the server can account for: the stored list, and whatever is in the stored party and PC. */
export function knownSpecies(stored: unknown): Set<string> {
  const b = rec(stored);
  return new Set([...strings(b.caught), ...speciesOf(b.party), ...speciesOf(b.storage)]);
}

/** The stored caught list with every species of the stored party and PC in it, or null when it
 *  already has them all. */
export function caughtWithOwned(blob: unknown): string[] | null {
  const b = rec(blob);
  const have = [...new Set(strings(b.caught))];
  const set = new Set(have);
  let grew = false;
  for (const s of [...speciesOf(b.party), ...speciesOf(b.storage)]) if (!set.has(s)) { set.add(s); have.push(s); grew = true; }
  return grew ? have : null;
}

/** A save's caught list, cut down to what the server can account for. `caught` is what to store
 *  (never shorter than the stored list); `claimed` is what was left out. Nothing when the save
 *  sent no list. */
export function guardCaught(sent: unknown, stored: unknown): { caught?: string[]; claimed: string[] } {
  if (!Array.isArray(sent)) return { claimed: [] };
  const ok = knownSpecies(stored);
  const mine = [...new Set(strings(sent))];
  const claimed = mine.filter((s) => !ok.has(s));
  const kept = [...new Set([...strings(rec(stored).caught), ...mine.filter((s) => ok.has(s))])];
  return { caught: kept, claimed };
}
