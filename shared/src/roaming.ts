// The original's grinding guide: the Lati twins "can move to the Hoenn Safari Zone or on any route
// 101-130, with the exception of routes 107, 108, and 109"; the Lake Trio are found "on maps from
// 201-230, excluding 219, 220, and 223 ... all three zones of the Sinnoh Safari Zone, Eterna
// Forest, Old Chateau, and Deep Sinnoh Victory Road B2".
export const HOENN_ROUTES = ["Route 101", "Route 102", "Route 103", "Route 104", "Route 105", "Route 106",
  "Route 110", "Route 111", "Route 112", "Route 113", "Route 114", "Route 115", "Route 116", "Route 117", "Route 118",
  "Route 119", "Route 120", "Route 121", "Route 122", "Route 123", "Route 124", "Route 125", "Route 126", "Route 127", "Route 128", "Route 129", "Route 130",
  "Hoenn Safari Zone"];
export const SINNOH_ROUTES = ["Route 201", "Route 202", "Route 203", "Route 204", "Route 205", "Route 206", "Route 207",
  "Route 208", "Route 209", "Route 210 A", "Route 210 B", "Route 211", "Route 212 A", "Route 212 B", "Route 213", "Route 214",
  "Route 215", "Route 216", "Route 217", "Route 218", "Route 221", "Route 222",
  "Route 224", "Route 225", "Route 226", "Route 227", "Route 228", "Route 229", "Route 230",
  "Sinnoh Safari Zone Area 1", "Sinnoh Safari Zone Area 2", "Sinnoh Safari Zone Area 3", "Eterna Forest", "Old Chateau", "Deep Sinnoh Victory Road B2"];
// Where Mew roams — one of these per UTC day. All twelve numbered islands; the list used to
// skip 9, which was a typo rather than a decision: island 9 is reachable, has 654 grass tiles
// and the same encounter tables as its neighbours, so it was simply an island Mew never
// visited and a player could waste a day searching. ("Faraway Island" itself is the dock.)
export const FARAWAY_ISLANDS = ["Faraway Island 1", "Faraway Island 2", "Faraway Island 3", "Faraway Island 4",
  "Faraway Island 5", "Faraway Island 6", "Faraway Island 7", "Faraway Island 8", "Faraway Island 9",
  "Faraway Island 10", "Faraway Island 11", "Faraway Island 12"];

export const OLD_SEA_MAP = "Old Sea Map";
export interface RoamingLegendary {
  species: string;
  pool: string[];        // maps it can roam to (one is picked per UTC day)
  ticket?: string;       // NOT a gate any more — only what REVEALS today's location. The Eon and
                         // Lunar Tickets are themselves Champion rewards (gyms.ts), so a player who
                         // can meet these roamers already holds one.
  needItem?: string;     // a KEY that must be in the bag (Mew: the Old Sea Map, the original's rule)
  enhancedItem?: string; // held on the lead → +20% (Soul Shard (Enhanced) for Latias/Latios)
}
export const ROAMING_LEGENDARIES: RoamingLegendary[] = [
  { species: "latias", pool: HOENN_ROUTES, ticket: "Eon Ticket", enhancedItem: "Soul Shard (Enhanced)" },
  { species: "latios", pool: HOENN_ROUTES, ticket: "Eon Ticket", enhancedItem: "Soul Shard (Enhanced)" },
  { species: "uxie", pool: SINNOH_ROUTES, ticket: "Lunar Ticket" },
  { species: "mesprit", pool: SINNOH_ROUTES, ticket: "Lunar Ticket" },
  { species: "azelf", pool: SINNOH_ROUTES, ticket: "Lunar Ticket" },
  // Mew has no ticket at all: the Faraway Islands are Kanto, so the Kanto Elite Four gates it like
  // every other Kanto legendary. Its island is shown on the ferry's Faraway Island row.
  // "Mew can be encountered on the Faraway Islands, to get there you need to have the Old Sea
  // Map. The map costs 125 Elite Tokens from the Elite store" (the original's Game Guide).
  { species: "mew", pool: FARAWAY_ISLANDS, needItem: OLD_SEA_MAP },
];
/** Days since the Unix epoch in UTC — the daily-rotation seed (rolls at 0:00 UTC worldwide). */
export function utcDayNumber(): number {
  const n = new Date();
  return Math.floor(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) / 86_400_000);
}
/** Today's roaming map for a legendary (deterministic per UTC day, salted per species). */
export function dailyRoamMap(species: string, day = utcDayNumber()): string | null {
  const r = ROAMING_LEGENDARIES.find((x) => x.species === species);
  if (!r?.pool.length) return null;
  let salt = 0; for (let i = 0; i < species.length; i++) salt = (salt * 131 + species.charCodeAt(i)) >>> 0;
  let h = (day * 2654435761 + salt) >>> 0; h = (h ^ (h >>> 13)) >>> 0;
  return r.pool[h % r.pool.length];
}
