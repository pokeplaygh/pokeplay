// THE FISHING CONTEST (owner, 2026-12-23). For one hour trainers fish at Angler's Lake, a map of its
// own, and whoever lands the RAREST Pokémon wins. Shared by the client (what bites, the NPCs, the
// standings) and the server (which rolls every bite and keeps the standings: server fishcontest.ts).
//
// What bites: every Pokémon that can be fished anywhere in the game (194 species, from
// encounters.json, each at the rarity it most often has), dealt into THREE pools. Each contest uses
// one pool, in turn. Each contest also has ONE Water legendary on the line: Suicune or Manaphy,
// turn and turn about (the owner: those two only).
// (Built by a script from encounters.json on 2026-12-23; a species added to the game later is not here.)
export type ContestTier = "Common" | "Uncommon" | "Rare" | "VeryRare" | "ExtremelyRare";
export interface ContestPool { name: string; fish: Record<ContestTier, string[]> }
/** The contest's legendaries: one per contest, taking turns. */
export const FISH_CONTEST_LEGENDS = ["suicune", "manaphy"];

export const FISH_CONTEST_MAP = "Angler's Lake";
/** Where trainers arrive: on the shore, by the middle pier and the Contest Judge. */
export const FISH_CONTEST_ARRIVE: [number, number] = [36, 34]; // the lake grew on 2026-12-24 (4 tiles west, 7 north)
/** The Fisherman in every Pokémon Center, and the Contest Judge at the lake (map JSON customFunction). */
export const FISH_CONTEST_NPC = "npcFishContest";
export const FISH_CONTEST_RETURN_NPC = "npcFishContestReturn";
export const FISH_CONTEST_MINUTES = 60;
// A contest starts by itself once a day, at a random time (the owner; server dailyrandom.ts).
/** Every wild at the lake is met at one of these levels (a catch comes down to the catch cap as usual). */
export const FISH_CONTEST_LEVELS: [number, number] = [30, 40];
/** The contest's legendary bites this many times as often as a legendary does elsewhere (1 in 10,000
 *  bites there, so 1 in 2,500 here): rare enough to stay a prize, likely enough to be hoped for. */
export const FISH_CONTEST_LEGEND_MULT = 4;

export const FISH_CONTEST_POOLS: ContestPool[] = [
  { name: "Lake Dawn",
    fish: {
      Common: ["beautifly", "crabrawler", "golemalola", "magcargo", "politoed", "tentacool", "wishiwashi"],
      Uncommon: ["ariados", "crustle", "goldeen", "kricketune", "pelipper", "seaking", "swanna", "vivillon"],
      Rare: ["accelgor", "basculin", "buneary", "cloyster", "cryogonal", "eelektrik", "golisopod", "horsea", "lombre", "minccino", "ninjask", "petilil", "quagsire", "scolipede", "shellder", "tympole", "wimpod"],
      VeryRare: ["alakazam", "barboach", "braviary", "clamperl", "cubchoo", "dodrio", "floatzel", "golduck", "jellicent", "magmar", "murkrow", "psyduck", "sharpedo", "slowpoke", "torkoal", "vanilluxe", "wailord", "yanmega"],
      ExtremelyRare: ["blastoise", "charizard", "delphox", "dragonite", "electabuzz", "feraligatr", "greninja", "hydreigon", "kommoo", "mrmime", "pinsir", "salamence", "sceptile", "spheal", "swinub", "toxapex", "volcarona"],
    } },
  { name: "Deep Current",
    fish: {
      Common: ["beedrill", "crobat", "gyarados", "magikarp", "poliwrath", "tentacruel"],
      Uncommon: ["azumarill", "gastrodon", "kingler", "marill", "poliwag", "stunfisk", "swellow", "weepinbell"],
      Rare: ["alomomola", "breloom", "bunnelby", "corphish", "delibird", "espurr", "grimer", "jumpluff", "lumineon", "mothim", "nuzleaf", "pyroar", "qwilfish", "seadra", "stantler", "unfezant", "wooper"],
      VeryRare: ["ampharos", "bergmite", "carvanha", "clawitzer", "dewgong", "dragalge", "flygon", "houndoom", "lanturn", "manectric", "ninetalesalola", "raichualola", "skrelp", "staraptor", "trubbish", "vulpix", "whiscash"],
      ExtremelyRare: ["camerupt", "chesnaught", "dhelmise", "dratini", "empoleon", "froslass", "heliolisk", "jynx", "mareanie", "mudkip", "piplup", "salazzle", "scyther", "squirtle", "torterra", "typhlosion", "walrein"],
    } },
  { name: "Moonlit Tide",
    fish: {
      Common: ["butterfree", "fearow", "luvdisc", "palossand", "sandygast", "unown"],
      Uncommon: ["cherrim", "gloom", "krabby", "masquerain", "poliwhirl", "surskit", "vikavolt"],
      Rare: ["audino", "bruxish", "castform", "crawdaunt", "drampa", "finneon", "heatmor", "leavanny", "magneton", "muk", "octillery", "pyukumuku", "remoraid", "seismitoad", "turtonator", "venomoth"],
      VeryRare: ["araquanid", "binacle", "chinchou", "corsola", "dewpider", "exeggcute", "frillish", "inkay", "luxray", "mantine", "pikachu", "relicanth", "slowbro", "staryu", "vanillite", "wailmer", "wobbuffet"],
      ExtremelyRare: ["chandelure", "decidueye", "dragonair", "druddigon", "feebas", "goodra", "heracross", "kingdra", "milotic", "phione", "primarina", "samurott", "serperior", "swampert", "totodile", "venusaur"],
    } },
];

const TIERS: ContestTier[] = ["Common", "Uncommon", "Rare", "VeryRare", "ExtremelyRare"];
/** A pool as an encounter table. */
export function contestSlots(pool: number): { species: string; rarity: ContestTier }[] {
  const p = FISH_CONTEST_POOLS[((pool % 3) + 3) % 3];
  return TIERS.flatMap((rarity) => p.fish[rarity].map((species) => ({ species, rarity })));
}
/** The rarity a species has in the contest (any pool), "Legendary" for a pool's legendary. */
export function contestRarity(species: string): ContestTier | "Legendary" | undefined {
  const sp = String(species).toLowerCase();
  if (FISH_CONTEST_LEGENDS.includes(sp)) return "Legendary";
  for (const p of FISH_CONTEST_POOLS) for (const t of TIERS) if (p.fish[t].includes(sp)) return t;
  return undefined;
}

// --- the standings ---------------------------------------------------------------------------------
/** A trainer's best catch of the contest. */
export interface ContestEntry { name: string; species: string; label: string; rarity: ContestTier | "Legendary"; shiny: boolean; odds: number; at: number }
/** How rare each kind of bite is, as "1 in N" (the game's own encounter rates: server encounter.ts
 *  TIER_RATE, and LEGENDARY_RATE x FISH_CONTEST_LEGEND_MULT for the legendary). */
export const CONTEST_ODDS: Record<string, number> = { Common: 1, Uncommon: 5, Rare: 30, VeryRare: 100, ExtremelyRare: 800, Legendary: 10_000 / FISH_CONTEST_LEGEND_MULT };
/** A Shiny is 1 in this many (server wildroll.ts SHINY_RATE). */
export const CONTEST_SHINY_ODDS = 1024;
/** A catch's odds, "1 in N": its rarity's, times the Shiny odds for a Shiny. So a Shiny Rare
 *  (1 in 30,720) is a rarer catch than an Extremely Rare (1 in 800). */
export const contestOdds = (rarity: string, shiny: boolean): number => (CONTEST_ODDS[rarity] ?? 1) * (shiny ? CONTEST_SHINY_ODDS : 1);
/** "Best" is the catch with the LONGEST ODDS (the owner's rule, 2026-12-23). Two catches at the same
 *  odds: whoever caught theirs FIRST. So there is always exactly one winner. Above 0: `a` is better. */
export function contestBetter(a: ContestEntry, b: ContestEntry): number {
  return a.odds - b.odds || b.at - a.at;
}
/** The winner's prize: a Collector Crypt pack worth this many dollars (also the Gold Rush winner's). */
export const EVENT_PACK_USD = 50;
export const CONTEST_RARITY_LABEL: Record<string, string> = { Common: "Common", Uncommon: "Uncommon", Rare: "Rare", VeryRare: "Very Rare", ExtremelyRare: "Extremely Rare", Legendary: "Legendary" };

/** What every client is told. `until` 0: no contest is running. */
export interface ContestPublic {
  until: number; pool: number; poolName: string; legend: string;
  top: ContestEntry[]; entrants: number;
  prizes: { item: string; qty: number }[][];
  /** The last contest's podium, shown by the NPCs between contests. */
  last?: { at: number; top: ContestEntry[] };
}
