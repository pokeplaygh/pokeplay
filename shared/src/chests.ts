// Treasure Chests, as the ORIGINAL had them. PPOBuddy's "Treasure Chests" guide says:
//
//   · Chests periodically appear in a random area of the world; the spawn time is roughly 1-2 hours.
//   · Only one person can open each chest. It takes a Treasure Key, which is used up.
//   · Keys are bought at the Elite Shop for 1 Elite Token each.
//   · `/chests` tells you whether any are active.
//   · You must carry the Lunar Ticket (the reward for beating the Sinnoh Elite Four) to SEE them.
//   · Possible rewards and known locations: the two lists below.
//
// The guide gives no odds or amounts for the rewards, and no lifetime for an unopened chest (the
// original client only shows that chests did de-spawn). Those three are ours: CHEST_REWARDS'
// weights and amounts, and CHEST_LIFE_MS.
import { isWalkable, isWater } from "./tiles";
import type { RockMap } from "./rocks";
import { regionShut } from "./regionlock";

export const CHEST_KEY = "Treasure Key";
export const CHEST_TICKET = "Lunar Ticket";
// The Lunar Ticket is the Sinnoh Champion's reward. While Sinnoh is not open nobody can win one,
// which shut every player out of Treasure Chests and the Battle Queue. Until Sinnoh opens, the
// Kanto Champion title stands in for the ticket (the owner, 2026-12-18: "do 4"). It stops by
// itself the day Sinnoh is opened (regionlock.ts).
export const TICKET_REGION = "Sinnoh";
export const TICKET_STAND_IN = "beatKantoE4";
export const TICKET_STAND_IN_TEXT = "beat the Kanto Elite Four";
/** May this trainer do what the Lunar Ticket allows? `flags`: their story flags (a list or a Set). */
export function hasLunarAccess(bag: Record<string, number> | undefined | null, flags: unknown): boolean {
  if (((bag ?? {})[CHEST_TICKET] ?? 0) > 0) return true;
  if (!regionShut(TICKET_REGION)) return false;
  return flags instanceof Set ? flags.has(TICKET_STAND_IN) : Array.isArray(flags) && flags.includes(TICKET_STAND_IN);
}
/** What to tell a trainer who lacks it. */
export const lunarAccessHint = (): string => (regionShut(TICKET_REGION) ? `While Sinnoh is closed, ${TICKET_STAND_IN_TEXT} instead.` : "Beat the Sinnoh Elite Four to receive it.");
/** Minutes between one chest appearing and the next. */
export const CHEST_GAP_MIN: [number, number] = [60, 120];
/** An unopened chest goes away after this long. */
export const CHEST_LIFE_MS = 2 * 3600_000;
/** How near (in tiles, each axis) the server needs you to be to open one. */
export const CHEST_REACH = 2;

/** The guide's "Known Locations", under our map names. */
export const CHEST_MAPS: string[] = [
  // Kanto
  "Mt Moon Main", "Mt Moon Main 2", "Diglett's Cave", "Power Plant", "Power Plant Basement",
  "Victory Road F1", "Victory Road F2", "Victory Road F3", "Viridian Forest", "Deep Viridian Forest",
  "Rock Tunnel F1", "Rock Tunnel F2", "Safari Zone", "Seafoam Island F1", "Seafoam Island F2",
  "Seafoam Island F3", "Seafoam Island F4", "Mt Ember", "Turtle Cove", "Distant Isles",
  "Hellfire Cavern F1", "Hellfire Cavern F2",
  // Johto
  "Toto Cave", "Lost Meadows North", "Ember Cave", "Ilex Forest",
  "Johto Safari Zone Savannah", "Johto Safari Zone Wasteland", "Johto Safari Zone Forest", "Johto Safari Zone Swamp",
  "Johto Safari Zone Marshland", "Johto Safari Zone Wetland", "Johto Safari Zone Meadow", "Johto Safari Zone Plains",
  "Johto Safari Zone Desert", "Ice Path 1F", "Ice Path B1", "Dark Cave 1F", "Dark Cave 2F", "Dragons Den",
  "Mossy Cave", "Mt Silver 1F", "Mt Silver Cave", "Mt Silver Summit",
  // Hoenn
  "Ancient Dungeon", "Ancient Cave", "Ancient Cave R1", "Ancient Cave R2", "Ancient Cave R3", "Ancient Cave R4",
  "Ancient Cave R5", "Granite Cave", "Meteor Falls", "Meteor Falls 1F", "Meteor Falls B1",
  "Hoenn Victory Road 1F", "Hoenn Victory Road B1", "Hoenn Victory Road B2", "Hoenn Safari Zone", "Jagged Pass",
  "Team Magma Hideout 1F", "Team Magma Hideout B1", "Sky Pillar", "Sky Pillar 1F",
  // Sinnoh
  "Sinnoh Safari Zone Area 1", "Sinnoh Safari Zone Area 2", "Sinnoh Safari Zone Area 3",
  "Mt Coronet 2F", "Mt Coronet 3F", "Mt Coronet 4F", "Mt Coronet 5F", "Mt Coronet 6F", "Mt Coronet 7F",
  "Mt Coronet North", "Mt Coronet South", "Mt Coronet Center", "Mt Coronet Summit", "Mt Coronet Tunnel",
  "Fuego Ironworks", "Fuego Ironworks Factory", "Iron Island", "Iron Cave 1", "Iron Cave 2", "Iron Cave 3",
  "Sinnoh Underground Bottom Left", "Sinnoh Underground Bottom Right", "Sinnoh Underground Middle Left",
  "Sinnoh Underground Middle Right", "Sinnoh Underground Top Left", "Sinnoh Underground Top Right",
  "Sinnoh Victory Road", "Sinnoh Victory Road 1F", "Sinnoh Victory Road 2F", "Sinnoh Victory Road B1",
  "Seabreak Path", "Flower Paradise", "Fight Area", "Resort Area", "Survival Area",
  "Route 225", "Route 226", "Route 227", "Route 228", "Route 229", "Route 230",
  "Full Moon Island", "Deep Full Moon Island", "New Moon Island", "Deep New Moon Island",
  "Stark Mountain Entrance", "Stark Mountain Volcano", "Stark Mountain Chamber",
  // Unova
  "Abundant Shrine", "Abyssal Maze", "Abyssal Ruins", "Deep Abyssal Ruins", "Castelia Park", "Castelia Sewers",
  "Celestial Tower Roof", "Chargestone Cave", "Chargestone Cave B1", "Deep Relic Castle", "Desert Resort",
  "Dragonspiral Tower 1F", "Dragonspiral Tower 2F", "Dragonspiral Tower Roof", "Dreamyard",
  "Giant Chasm Entrance", "Deep Giant Chasm", "Giant Chasm Cave", "Lostlorn Forest", "Mistralton Cave",
  "Moor of Icirrus", "N Castle", "N Castle Entrance", "N Castle Basement", "Outer Pinwheel Forest", "Pinwheel Forest",
  "Reversal Mountain", "Reversal Mountain 1F", "Reversal Mountain B1", "Rumination Field", "Twist Mountain",
  "Unova Victory Road Grove",
];

export interface ChestReward { item: string; qty: number }
/** The guide's "Possible Rewards". A chest holds ONE of them. `w` = weight (they add up to 100),
 *  `qty` = how many: both are ours, the guide lists the items only. */
export const CHEST_REWARDS: { item: string; qty: number; w: number }[] = [
  ...["Repeat Ball", "Dive Ball", "Fast Ball", "Level Ball", "Lure Ball", "Moon Ball", "Nest Ball", "Net Ball", "Quick Ball"]
    .map((item) => ({ item, qty: 5, w: 5 })),
  { item: "TM Box", qty: 1, w: 10 },
  { item: "Evolutional Stone Box", qty: 1, w: 10 },
  { item: "Honey", qty: 1, w: 8 },
  { item: "Dye", qty: 1, w: 8 },
  { item: "Ability Capsule", qty: 1, w: 5 },
  { item: "World Blessing", qty: 1, w: 5 },
  { item: "Rainbow Gemstone", qty: 1, w: 4 },
  { item: "1 Day GM Ticket", qty: 1, w: 3 },
  { item: "Cherish Ball", qty: 1, w: 2 },
];

export function rollChestReward(rnd: () => number = Math.random): ChestReward {
  const total = CHEST_REWARDS.reduce((s, r) => s + r.w, 0);
  let roll = rnd() * total;
  for (const r of CHEST_REWARDS) { roll -= r.w; if (roll < 0) return { item: r.item, qty: r.qty }; }
  const last = CHEST_REWARDS[CHEST_REWARDS.length - 1];
  return { item: last.item, qty: last.qty };
}

/** Where a chest may stand on a map: open floor a player can walk to from a door (land only),
 *  with all four sides free, and not on or beside a door, an NPC, a sign or a PC. */
export function chestSpots(m: RockMap): [number, number][] {
  const col = m.collision1 ?? [];
  const walkable = (x: number, y: number) => { const v = col[y]?.[x]; return v != null && isWalkable(v, { surfing: false } as any) && !isWater(v); };
  const NB: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const key = (x: number, y: number) => `${x},${y}`;
  const reach = new Set<string>();
  const q: [number, number][] = [];
  const seed = (x: number, y: number) => { if (walkable(x, y) && !reach.has(key(x, y))) { reach.add(key(x, y)); q.push([x, y]); } };
  for (const e of m.exits ?? []) { seed(e.x, e.y); for (const [a, b] of NB) seed(e.x + a, e.y + b); }
  while (q.length) { const [x, y] = q.pop()!; for (const [a, b] of NB) seed(x + a, y + b); }
  const reserved = new Set<string>();
  for (const e of m.exits ?? []) for (const [a, b] of [[0, 0], ...NB]) reserved.add(key(e.x + a, e.y + b));
  for (const list of [m.npcs, m.signs, m.pcs]) for (const t of list ?? []) for (const [a, b] of [[0, 0], ...NB]) reserved.add(key(t.x + a, t.y + b));
  const out: [number, number][] = [];
  for (const k of reach) {
    if (reserved.has(k)) continue;
    const [x, y] = k.split(",").map(Number);
    if (NB.every(([a, b]) => reach.has(key(x + a, y + b)))) out.push([x, y]);
  }
  return out.sort((p, r) => p[1] - r[1] || p[0] - r[0]);
}
