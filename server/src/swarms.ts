// Swarm system data + picker. Faithful to the original: a swarm runs for 2 hours on a
// random eligible route, replacing that route's wild Pokémon (legendaries still spawn) with
// 3 commons / 2 uncommons / 2 rares / 2 very-rares / 2 extremely-rares drawn from the pools
// below. A new swarm auto-starts every 3–6 hours. Species keys are @pkmn dex ids.
import { Dex } from "@pkmn/sim";
import { regionShut } from "@pn/shared";
import { mapNamed } from "./battlecheck.js";

export const SWARM_DURATION_MS = 2 * 60 * 60_000;       // swarms last 2 hours
export const SWARM_MIN_GAP_MS = 3 * 60 * 60_000;        // next swarm 3–6 h after the last STARTED
export const SWARM_MAX_GAP_MS = 6 * 60 * 60_000;

// How many of each tier a swarm draws (from the spec).
const PICK = { common: 3, uncommon: 2, rare: 2, veryRare: 2, extremelyRare: 2 } as const;

export const SWARM_POOLS: Record<string, string[]> = {
  common: ["geodudealola", "rattataalola", "diglettalola", "exploud", "crobat", "gengar", "gyarados",
    "beedrill", "pidgeot", "toucannon", "shiinotic", "palossand", "golem", "nidorino", "nidorina",
    "butterfree", "watchog"],
  uncommon: ["meowthalola", "sandshrewalola", "azumarill", "ribombee", "vivillon", "stoutland", "swellow",
    "gastrodon", "crustle", "persian", "gloom", "weepinbell", "pelipper"],
  rare: ["grimeralola", "panpour", "pansage", "pansear", "litleo", "blitzle", "scolipede", "ambipom",
    "scrafty", "magneton", "mothim", "crawdaunt"],
  veryRare: ["raichualola", "vulpixalola", "exeggutoralola", "marowakalola", "durant", "zorua", "abra",
    "timburr", "drilbur", "rufflet", "wynaut", "happiny", "staryu", "rotom"],
  extremelyRare: ["bulbasaur", "charmander", "squirtle", "chikorita", "cyndaquil", "totodile", "treecko",
    "torchic", "mudkip", "turtwig", "chimchar", "piplup", "snivy", "tepig", "oshawott", "chespin",
    "fennekin", "froakie", "rowlet", "litten", "popplio", "druddigon", "mimikyu", "jangmoo", "pancham",
    "sneasel", "scyther", "gligar", "mareanie", "foongus", "pawniard"],
};

// Full eligible swarm routes/areas across all regions (exact map names, official list).
// Which of them a swarm may pick NOW: swarmAreas() below, by which regions are open.
export const SWARM_MAPS_ALL: string[] = [
  ...[11, 12, 13, 14, 15, 16, 17, 18, 23, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 42, 43,
    44, 45, 46, 48, 101, 102, 103, 104, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 123,
    211, 224, 201, 202, 203, 204, 205, 206, 207, 208, 209, 213, 214, 215, 216, 217, 218, 221, 222].map((n) => `Route ${n}`),
  "Route 210 A", "Route 212 A", "Route 212B",
  ...[1, 2, 3, 5, 6, 7, 9, 11, 12, 13, 14, 15, 16, 18, 21, 22, 23].map((n) => `Unova Route ${n}`),
  "Power Plant", "Berry Forest", "Deep Viridian Forest", "Deep Viridian Forest 2", "Ilex Forest",
  "Diglett's Cave", "Mt Ember", "National Park", "Rusturf Tunnel", "Rumination Field",
  "Outer Pinwheel Forest", "Pinwheel Forest", "Moor of Icirrus", "Lostlorn Forest",
];
/** The swarm areas players can reach now (the owner, 2027-01-02): those of SWARM_MAPS_ALL in a region
 *  that is open (shared regionlock.ts). Kanto only at launch; a region's routes join by themselves the
 *  moment it is opened there. (Until then this was a list of the Kanto ones, written out by hand.)
 *  `shut` is only given by tests. */
export function swarmAreas(shut: (region: string) => boolean = regionShut): string[] {
  return SWARM_MAPS_ALL.filter((n) => { const r = (mapNamed(n) as { region?: string } | null)?.region; return !!r && !shut(String(r)); });
}

const sample = (arr: string[], n: number): string[] => {
  const pool = [...arr], out: string[] = [];
  for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
};

export interface SwarmTiers { common: string[]; uncommon: string[]; rare: string[]; veryRare: string[]; extremelyRare: string[]; }

/** A fresh species draw per tier (3 common / 2 uncommon / 2 rare / 2 very-rare / 2 ER). */
export function pickSwarmTiers(): SwarmTiers {
  return {
    common: sample(SWARM_POOLS.common, PICK.common),
    uncommon: sample(SWARM_POOLS.uncommon, PICK.uncommon),
    rare: sample(SWARM_POOLS.rare, PICK.rare),
    veryRare: sample(SWARM_POOLS.veryRare, PICK.veryRare),
    extremelyRare: sample(SWARM_POOLS.extremelyRare, PICK.extremelyRare),
  };
}

/** Pick a random swarm: an eligible map + a fresh species draw per tier. */
export function pickSwarm(): { map: string; tiers: SwarmTiers } {
  const maps = swarmAreas();
  return { map: maps[Math.floor(Math.random() * maps.length)], tiers: pickSwarmTiers() };
}

/** Milliseconds until the next auto-swarm (3–6 h). */
export function nextSwarmGap(): number {
  return SWARM_MIN_GAP_MS + Math.floor(Math.random() * (SWARM_MAX_GAP_MS - SWARM_MIN_GAP_MS));
}

// One-line species summary of a swarm, grouped by tier — for the global "swarm started"
// notice (reads like /pokemon). Uses proper display names via the Showdown dex.
const TIER_LABELS: [keyof SwarmTiers, string][] = [
  ["common", "Common"], ["uncommon", "Uncommon"], ["rare", "Rare"], ["veryRare", "Very Rare"], ["extremelyRare", "Extremely Rare"],
];
const dexName = (id: string): string => (Dex.species.get(id) as any)?.name ?? id;
export function swarmSummary(tiers: SwarmTiers): string {
  return TIER_LABELS.filter(([k]) => tiers[k]?.length).map(([k, label]) => `${label}: ${tiers[k].map(dexName).join(", ")}`).join("\n");
}

// --- what is swarming where, for the battle check -------------------------------------
// The room hears every swarm start and end (the "eventset" feed) and notes it here, so a swarm
// species met on its map is a wild the server knows about, at the tier the swarm gave it.
const TIER_RARITY: Record<keyof SwarmTiers, string> = { common: "Common", uncommon: "Uncommon", rare: "Rare", veryRare: "VeryRare", extremelyRare: "ExtremelyRare" };
/** A wild met in a swarm's last moments is fought after it ends. */
export const SWARM_GRACE_MS = 120_000;
const live = new Map<string, { until: number; species: Map<string, string> }>();

/** A swarm started on this map (until > now, with its tiers) or ended (anything else). */
export function noteSwarm(map: string, until: number, tiers: Partial<SwarmTiers> | undefined, now = Date.now()) {
  if (until > now && tiers) {
    const species = new Map<string, string>();
    for (const tier of Object.keys(TIER_RARITY) as (keyof SwarmTiers)[])
      for (const sp of tiers[tier] ?? []) if (!species.has(String(sp).toLowerCase())) species.set(String(sp).toLowerCase(), TIER_RARITY[tier]);
    live.set(map, { until, species });
  } else {
    const s = live.get(map);
    if (s) s.until = Math.min(s.until, now);
  }
}

/** The running swarm on this map as [species, tier], or null (encounter.ts rolls a land wild from it). */
export function swarmTable(map: string | undefined, now = Date.now()): [string, string][] | null {
  const s = map ? live.get(map) : undefined;
  return s && s.until > now ? [...s.species] : null;
}

/** This species' tier in the swarm on this map (running, or ended within the grace), else undefined. */
export function swarmRarity(map: string | undefined, species: string, now = Date.now()): string | undefined {
  const s = map ? live.get(map) : undefined;
  if (!s) return undefined;
  if (s.until + SWARM_GRACE_MS < now) { live.delete(map!); return undefined; }
  return s.species.get(String(species).toLowerCase());
}
