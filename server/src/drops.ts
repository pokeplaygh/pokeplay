// Wild-Pokémon drop system. A defeated OR caught wild Pokémon can drop items.
// Faithful to the original: each drop has the rarity-tier rate the sheet lists,
// made **Generous ~3× easier** (user's choice): Rare 1/100→3%, Very Rare 5/100→14%,
// Extremely Rare 30/100→80%, type-berries 30%→65%.
//
// Drops can match by SPECIES (evo/held items, Moon Stone) or by TYPE (evolution
// stones, TMs). A TM drop awards a RANDOM TM of the matching type.
//
// ⚠ NO BERRIES. Berries were removed from the game entirely (user's call, 2026-07-12) —
// every berry item, shop row, recipe, held-item tooltip and drop. The old type-berry tier
// (the game's most common drop) now pays a Potion at the same rate, so the species that
// used to drop a berry still drop something.
//
// ⚠️ ASSIGNED RATES: the sheet lists TMs + evolution stones as rate "unknown".
// STONE/TM below are sensible defaults (tune freely) — there's no official number.
//
// NOT yet included (need data/systems that don't exist): map-wide / event / swarm /
// gold-rush / mining-rock / mega-stone / legendary drops, Elite Tokens. One
// DROP_RATE_MULT knob scales all; Greed Charm (`dropBoost()`, passed as `blessing`)
// is the in-game "Drop Rate Blessing".
import { dailyRoamMap } from "@pn/shared";
import { allItemNames, moveTypeByName } from "./gamedata.js";

/** Global drop-rate scaler — raise/lower ALL drop odds in one place. */
export const DROP_RATE_MULT = 1;

// Rarity-tier rates (Generous ~3× of the original sheet).
const RARE = 0.03; // orig 1/100
const VERY_RARE = 0.14; // orig 5/100
const EXTREME = 0.8; // orig 30/100
const BERRY = 0.65; // the old type-group berry tier, orig 30% — now pays a Potion (see the note above)
const STONE = 1 / 200; // evolution stones: no figure in any source; the owner's call (2026-12-08), "quite rare"
const TM = 1 / 400; // TMs: likewise
const MID = 1 / 1000; // misc map collectibles, orig 1/3000 ×3 (Generous)
const SURF = 1 / 1667; // Surfboard, orig 1/5000 ×3
const FEATHER = 1 / 5000; // legendary feathers — the chase tier. Any wild Pokémon on the bird's map.
const MEGA = 1 / 2000; // Mega Stone / event-mount drop rate (per encounter on its map) — TUNABLE.
                       // Mewtwo's two stones opt OUT of this and drop at the rarer FEATHER rate.
const CAT_MOUNT = 1 / 100_000; // the original's: "1/100k" (its drop sheet and guide)
const SOUL_SHARD = 0.05; // Soul Shard drop chance on a Swarm map (per encounter) — TUNABLE
// The Altering Cave's own rates (user's call). The held items and the Scroll are a 1-in-1,000 find;
// IV Resets and Exp Shares stay at 2% (the cave is where you farm THOSE); and the Ancient Key's
// LOOP HALF is a 1-in-2,000 chase — still the rarest thing in here besides the Mega Stones, which
// sit at 1/5,000 for the table.
const ALTERING_ITEM = 1 / 1000;
const ALTERING_LOOP = 1 / 2000;
// The [ER] table — what an Extremely Rare wild carries (see DROPS). The Pokémon Box is the prize.
const ER_TABLE = 1 / 15;
const ER_BOX = 1 / 50;
// An IV Reset off an ORDINARY wild (not [ER], not a Legendary — they have their own, better tables).
const IV_RESET_WILD = 1 / 8000;
const IV_RESET_CAVE = 1 / 4000; // the Altering Cave doubles it
const EXP_SHARE_WILD = 1 / 300;  // Exp Share off any wild — it had no source at all before this


export interface DropRule {
  rate: number;
  item?: string; // fixed item to award
  /** Award exactly ONE of these, chosen evenly, when the rule hits. The Altering Cave's three Mega
   *  Stones are a single 1/5,000 TABLE that then splits three ways — not three separate rolls. */
  oneOf?: string[];
  tmType?: string; // instead award a RANDOM TM of this type
  quality?: boolean; // a species' "high quality" signature drop (Compound Eyes +20%)
  guaranteed?: boolean; // bypasses the 0.95 cap — for a drop a player CANNOT be allowed to miss
  mega?: boolean; // part of the Megastone / event-mount drop table (Compound Eyes +10%)
  // Conditions — ALL specified must hold for the rule to apply:
  species?: string[]; // defeated species' key is in this list
  notSpecies?: string[]; // …and is NOT in this one (so a species rule and a map rule never both pay)
  types?: string[]; // defeated Pokémon has ANY of these types
  maps?: string[]; // current map NAME contains any of these (e.g. "Mt Moon" → all sub-areas)
  mapsExact?: string[]; // current map NAME equals one of these EXACTLY (Megastone table — no bleed)
  onGoldRush?: boolean; // only when the current map is an active Gold Rush map
  onSwarm?: boolean; // only when the current map has an active Swarm invasion
  leadType?: string; // the player's LEAD Pokémon has this type
  roamers?: string[]; // the current map is TODAY's roam map for any of these roaming legendaries.
                      // Unlike `maps`, this MOVES: dailyRoamMap() reseeds at 0:00 UTC, so the rule
                      // follows the roamer around instead of naming a fixed route.
  rarity?: string[];  // the wild's encounter TIER is one of these — the [ER] table
  // ...and the negatives. A drop that comes off ALMOST everything is far easier to state by what it
  // is NOT than by listing every species and map that it is.
  notRarity?: string[];   // its tier is NOT one of these
  notLegendary?: boolean; // never off a Legendary — they have their own guaranteed drop pool
  notMaps?: string[];     // NOT here (used where a map has its OWN, better rate for the same item)
}

const ALL_TYPES = ["Normal", "Fire", "Water", "Electric", "Grass", "Ice", "Fighting", "Poison",
  "Ground", "Flying", "Psychic", "Bug", "Rock", "Ghost", "Dragon", "Dark", "Steel", "Fairy"];

// "High Quality" drops: each species' signature evolution/held item. A Compound Eyes
// lead gives an extra +20% chance at these (on top of the general drop-chance boost).
const HELD_EVO: DropRule[] = ([
  // Cat Mount: the original's drop sheet, 1/100k from Meowth, Meowth-Alolan, Persian, Persian-Alolan,
  // Skitty, Glameow, Purugly, Espurr, Meowstic, Litten, Incineroar, Raikou, Shinx, Luxio, Luxray,
  // Purrloin, Liepard, Litleo, Pyroar and Zangoose.
  { item: "Cat Mount", rate: CAT_MOUNT, species: ["meowth", "meowthalola", "persian", "persianalola", "skitty", "glameow", "purugly", "espurr", "meowstic", "litten", "incineroar", "raikou", "shinx", "luxio", "luxray", "purrloin", "liepard", "litleo", "pyroar", "zangoose"] },
  { item: "Dragon Scale", rate: RARE, species: ["horsea", "seadra"] },
  { item: "Coronet Rock", rate: RARE, species: ["magnemite", "magneton"] },
  { item: "Coronet Rock", rate: VERY_RARE, species: ["nosepass"] },
  { item: "Deep Sea Scale", rate: VERY_RARE, species: ["clamperl"] },
  { item: "Deep Sea Tooth", rate: VERY_RARE, species: ["clamperl"] },
  { item: "King's Rock", rate: VERY_RARE, species: ["slowpoke", "slowbro"] },
  { item: "Magmarizer", rate: VERY_RARE, species: ["magby", "magmar"] },
  { item: "Oval Stone", rate: VERY_RARE, species: ["happiny", "chansey"] },
  { item: "Light Ball", rate: VERY_RARE, species: ["pikachu"] },
  { item: "Lucky Punch", rate: VERY_RARE, species: ["chansey"] },
  { item: "Metal Powder", rate: VERY_RARE, species: ["ditto"] },
  { item: "Quick Powder", rate: VERY_RARE, species: ["ditto"] },
  { item: "Thick Club", rate: VERY_RARE, species: ["cubone", "marowak"] },
  { item: "Electirizer", rate: EXTREME, species: ["elekid", "electabuzz"] },
  { item: "Metal Coat", rate: EXTREME, species: ["onix", "steelix", "scyther"] },
  { item: "Prism Scale", rate: EXTREME, species: ["feebas", "milotic"] },
  { item: "Protector", rate: EXTREME, species: ["rhyhorn", "rhydon"] },
  { item: "Razor Claw", rate: EXTREME, species: ["sneasel"] },
  { item: "Razor Fang", rate: EXTREME, species: ["gligar"] },
  { item: "Reaper Cloth", rate: EXTREME, species: ["duskull", "dusclops", "dusknoir"] },
  { item: "Leftovers", rate: EXTREME, species: ["snorlax", "munchlax"] },
] as DropRule[]).map((r) => ({ ...r, quality: true }));

// Mega Stone drop table: each stone drops from EVERY wild Pokémon on the listed maps
// (EXACT map name, so e.g. "Mossy Cave" doesn't bleed into "Mossy Cave Fire Cavern").
// Event-only maps are only accessible during their event, so being on the map IS the
// gate. A Compound Eyes lead adds +10% and the Greed Charm +20% (megaBoost).
// TODO: "active Gold Rush map" (Aerodactylite) and "active Swarm map" (Beedrillite) are
// dynamic map states that don't exist yet — only their fixed maps are wired here.
// ★ Mewtwo's Lair now SHIPS, so Mewtwonite X and Y (which drop nowhere else) went live with it.
// Mythical Beach / Faraway Forest / Easter Paradise / Reggyrock Cavern are imported but are EVENT
// maps with no encounter table and no way in, so Gyaradosite/Beedrillite/Heracronite stay dormant
// there until the event system runs.
const MEGA_DROPS: DropRule[] = ([
  { item: "Abomasite", mapsExact: ["Frostbite Forest"] },                    // Christmas event
  { item: "Absolite", mapsExact: ["Deep New Moon Island"] },
  { item: "Aerodactylite", mapsExact: ["Ancient Cave R1", "Ancient Cave R2", "Ancient Cave R3", "Ancient Cave R4"] }, // + Gold Rush (TODO)
  { item: "Altarianite", mapsExact: ["Dragonspiral Tower 1F", "Dragonspiral Tower 2F"] },
  { item: "Banettite", mapsExact: ["Haunted Cave B1"] },                     // Halloween event
  { item: "Beedrillite", mapsExact: ["Mossy Cave", "Faraway Forest"] }, // + Swarm (TODO); Faraway Forest = Easter
  { item: "Cameruptite", mapsExact: ["Stark Mountain Chamber", "Stark Mountain Entrance", "Stark Mountain Volcano", "Stark Crater"] }, // Stark Crater = Summer
  { item: "Gengarite", mapsExact: ["Haunted Mansion 2F"] },                  // Halloween event
  { item: "Glalitite", mapsExact: ["Frostbite Cave"] },                      // Christmas event
  { item: "Gyaradosite", mapsExact: ["Water Temple", "Mossy Cave Water Cavern", "Mythical Beach"] }, // Mythical Beach = Summer
  { item: "Heracronite", mapsExact: ["Easter Paradise", "Reggyrock Cavern"] }, // Easter event
  { item: "Houndoominite", mapsExact: ["N Castle", "Mossy Cave Fire Cavern"] },
  { item: "Manectite", mapsExact: ["N Castle Basement", "Mossy Cave Thunder Cavern"] },
  // ★ THE ALTERING CAVE'S THREE. A single 1-in-5,000 table shared between them (so ~1/15,000 each),
  // not three independent rolls — they are the cave's signature, and they drop NOWHERE else in the
  // game. For years they could not drop at all, because the cave had no Pokémon to fight.
  { oneOf: ["Diancite", "Gardevoirite", "Mawilite"], mapsExact: ["Altering Cave"], rate: 1 / 5000 },
  // Mewtwo's two stones are one table as well (the original: "1/50k chance to hit the Mega Stone
  // drop table ... once this drop table is hit there is a 1/2 chance"), at the cave's 1-in-5,000.
  // Mewtwo's Lair is the only place either of them falls.
  { oneOf: ["Mewtwonite X", "Mewtwonite Y"], mapsExact: ["Mewtwo's Lair"], rate: 1 / 5000 },
  { item: "Salamencite", mapsExact: ["Sky Pillar 1F"] },
  { item: "Slowbronite", mapsExact: ["Deep Full Moon Island"] }, // (the original's drop sheet lists it; its Mega Stone topic leaves it out)
  { item: "Tyranitarite", mapsExact: ["Tin Tower Roof", "Whirl Islands B3"] },
] as Array<{ item?: string; oneOf?: string[]; mapsExact: string[]; rate?: number }>).map((r) => ({ ...r, rate: r.rate ?? MEGA, mega: true }));

export const DROPS: DropRule[] = [
  ...HELD_EVO,
  // --- the old type-group berry tier (flat 65%) ---
  // ⚠ BERRIES ARE GONE FROM THIS GAME (user's call, 2026-07-12) — every berry item, shop row,
  // recipe and drop was removed. This tier was the game's most common drop, so deleting it
  // outright would have quietly made every one of these species feel stingy. The species lists
  // are the originals; only the reward changed, to a Potion — a common item, at the same rate,
  // so the cadence of "something dropped" is unchanged.
  { item: "Potion", rate: BERRY, species: ["spheal", "sealeo", "walrein", "snorunt", "glalie", "froslass", "snover", "abomasnow", "swinub", "piloswine", "mamoswine"] },
  { item: "Potion", rate: BERRY, species: ["helioptile", "heliolisk", "heracross", "kangaskhan", "machop", "machoke", "machamp"] },
  { item: "Potion", rate: BERRY, species: ["bronzor", "bronzong", "mimejr", "mrmime", "smoochum", "jynx", "solosis", "duosion", "reuniclus"] },
  { item: "Potion", rate: BERRY, species: ["foongus", "amoonguss", "mareanie", "toxapex", "salandit", "salazzle", "skorupi", "drapion"] },
  { item: "Potion", rate: BERRY, species: ["dhelmise", "golett", "golurk", "mimikyu", "spiritomb"] },
  { item: "Potion", rate: BERRY, species: ["fletchling", "fletchinder", "talonflame", "larvesta", "volcarona", "litwick", "lampent", "chandelure", "numel", "camerupt"] },
  // --- evolution stones (by type; Moon Stone is species-specific) ---
  { item: "Fire Stone", rate: STONE, types: ["Fire"] },
  { item: "Water Stone", rate: STONE, types: ["Water"] },
  { item: "Thunder Stone", rate: STONE, types: ["Electric"] },
  { item: "Leaf Stone", rate: STONE, types: ["Grass"] },
  { item: "Sun Stone", rate: STONE, types: ["Grass"] },
  { item: "Dawn Stone", rate: STONE, types: ["Psychic"] },
  { item: "Dusk Stone", rate: STONE, types: ["Dark", "Ghost"] },
  { item: "Shiny Stone", rate: STONE, types: ["Fairy"] },
  { item: "Moon Stone", rate: STONE, species: ["nidoranf", "nidorina", "nidoranm", "nidorino", "clefairy", "jigglypuff", "cleffa", "igglybuff", "skitty"] },
  // "Also all Pokémon from Mt Moon" (the original's guide)
  { item: "Moon Stone", rate: STONE, maps: ["Mt Moon"], notSpecies: ["nidoranf", "nidorina", "nidoranm", "nidorino", "clefairy", "jigglypuff", "cleffa", "igglybuff", "skitty"] },
  // --- TMs: every type member can drop a random TM of its type ---
  ...ALL_TYPES.map((t): DropRule => ({ tmType: t, rate: TM, types: [t] })),
  // Steel Wire, from Steel types (PPOBuddy lists the Steel types as its droppers, rate unknown; 4%
  // is ours). The drop was removed with the Steel Rod / Steel Pickaxe tier (back since 2026-12-07),
  // but the Adamant Fragment (Dialga's key, shared pillar.ts) takes ten of them.
  { item: "Steel Wire", rate: 0.04, types: ["Steel"] },
  // --- ★ THE ALTERING CAVE'S OWN TABLE (any Pokémon in there) ---
  // "You can find all sorts of rare items in here, too" — the Ticket Seller, about a cave that
  // dropped nothing, because it had nothing to fight.
  //
  // ⚠ THE LOOP HALF IS THE IMPORTANT ONE. The Ancient Key is crafted from a Loop Half + a Tooth
  // Half; the Tooth Half is sold (PP Shop / Prize Corner) but the LOOP HALF HAD NO SOURCE AT ALL —
  // so the key could never be made, and the entire 7-map ANCIENT CAVE dungeon behind it (fully
  // built, with encounter tables and Aerodactylite) has never been opened by anyone. This drop is
  // the only way in.
  ...(["Altering Cave Scroll", "Black Sludge", "Bright Powder", "Lagging Tail", "Quick Claw",
       "Rocky Helmet", "Shell Bell"] as string[]).map((item): DropRule =>
    ({ item, rate: ALTERING_ITEM, mapsExact: ["Altering Cave"] })),
  { item: "Ancient Key (Loop Half)", rate: ALTERING_LOOP, mapsExact: ["Altering Cave"] },

  // --- ★ THE [ER] TABLE: what an EXTREMELY RARE wild Pokémon carries -------------------
  // The rarest thing you can actually meet in the grass should be worth meeting. These come off
  // ANY Extremely Rare wild, anywhere in the game — and off nothing else.
  //
  // ⚠ notLegendary. A Legendary's encounter tier IS "ExtremelyRare" (rollEncounter stamps it), so
  // without this every legendary would pay this table ON TOP of its own guaranteed TM/stone/IV-Reset
  // pool. It has its own drops; these are for the merely extremely rare.
  ...(["Honey", "IV Reset", "Mystery Box", "TM Box"] as string[]).map((item): DropRule =>
    ({ item, rate: ER_TABLE, rarity: ["ExtremelyRare"], notLegendary: true })),
  // ...and the Pokémon Box is the prize of the table, at a third of the rest.
  { item: "Pokemon Box", rate: ER_BOX, rarity: ["ExtremelyRare"], notLegendary: true },

  // --- IV Resets off ordinary wilds ---------------------------------------------------
  // An [ER] pays one at 1/15 (above) and a Legendary at 1/3 (its own pool). EVERYTHING ELSE — every
  // Common through Very Rare Pokémon in the game — pays one at 1/8,000, and the Altering Cave
  // doubles that to 1/4,000. Before this, an IV Reset came off a legendary or a cash purchase and
  // nothing else.
  { item: "IV Reset", rate: IV_RESET_WILD, notRarity: ["ExtremelyRare"], notLegendary: true, notMaps: ["Altering Cave"] },
  { item: "IV Reset", rate: IV_RESET_CAVE, notRarity: ["ExtremelyRare"], notLegendary: true, mapsExact: ["Altering Cave"] },

  // --- Exp Share -----------------------------------------------------------------------
  // ⚠ It had NO SOURCE AT ALL. Nothing dropped it, no shop sold it, and the only recipe that names
  // it CONSUMES one (Exp Share + Everstone → Ever Share) — so an item the game builds a recipe
  // around could not be obtained by anybody. A plain 1/300 off any wild Pokémon.
  { item: "Exp Share", rate: EXP_SHARE_WILD, notLegendary: true },

  // --- map-wide collectibles (any Pokémon on the map) ---
  // (Berry Forest's Miracle Berry drop is gone with the rest of the berries. It only ever fed the
  //  Ability Capsule craft, which now takes a Prism Gemstone from mining instead — so the Capsule
  //  keeps the only source it has ever had.)
  { item: "Silk", rate: MID, maps: ["Viridian Forest", "Ilex Forest"] },
  { item: "Stardust", rate: MID, maps: ["Mt Moon", "Mt Silver"] },
  { item: "Surfboard", rate: SURF, maps: ["Hoenn Safari Zone", "Sinnoh Safari Zone"] },
  // --- the creation trio's Orbs: GUARANTEED, one each ---
  // Each of these is that Pokémon's own signature held item, and a real battle item the sim honours
  // (the Adamant Orb powers up Dialga's Steel and Dragon moves). They dropped from nothing, were
  // sold nowhere and could not be crafted — so the only way to hold one was to take it from its
  // owner, which is now exactly what happens. Guaranteed, because you may only ever meet each once.
  { item: "Adamant Orb", rate: 1, guaranteed: true, species: ["dialga"] },
  { item: "Lustrous Orb", rate: 1, guaranteed: true, species: ["palkia"] },
  { item: "Griseous Orb", rate: 1, guaranteed: true, species: ["giratina"] },

  // --- legendary feathers: map + matching LEAD type (chase tier) ---
  // The feather drops where its bird lives, from ANY wild Pokémon there — no type-matched lead
  // required any more. It is a lure for the bird, not the key to it (the key is the Kanto E4).
  // A feather only falls for a lead of its bird's type (the original's drop sheet: "All Pokémon in
  // Seafoam Island, if lead Pokémon is Ice type"). The rate stays ours.
  { item: "Feather of Articuno", rate: FEATHER, maps: ["Seafoam Island"], leadType: "Ice" },
  { item: "Feather of Moltres", rate: FEATHER, maps: ["Mt Ember", "Mt Silver Cave"], leadType: "Fire" },
  { item: "Feather of Zapdos", rate: FEATHER, maps: ["Power Plant Basement"], leadType: "Electric" },
  // --- Mega Stone / event-mount drop table (exact map, ALL Pokémon; own multiplier) ---
  // ONE roll at most succeeds, tried in the original's order: "The priority system for this is Gold
  // Rush > Swarm > Map Drop", each "as an additional roll if the first roll fails" (dropsFor skips
  // the rest of the table once one has dropped). So the two dynamic ones come first.
  { item: "Aerodactylite", rate: MEGA, mega: true, onGoldRush: true },
  { item: "Beedrillite", rate: MEGA, mega: true, onSwarm: true },
  ...MEGA_DROPS,
  // Soul Shard: any Pokémon on a Swarm map can drop one (craft w/ Legendary Bait →
  // Soul Shard (Enhanced), which raises the Latias/Latios find rate).
  { item: "Soul Shard", rate: SOUL_SHARD, onSwarm: true },
  // …and the Enhanced shard falls, ready-made, from any wild Pokémon on the route the Eon twins
  // are roaming TODAY. The route MOVES — dailyRoamMap reseeds at 0:00 UTC, exactly like Mew — so
  // this rule chases them rather than naming a fixed map. Same chase-tier rate as the legendary
  // birds' feathers (1/5000): it is the hunt itself, and it is what makes the twins easier to find
  // once you have it (held on the lead → +20%, see WorldScene's roamer roll).
  { item: "Soul Shard (Enhanced)", rate: FEATHER, roamers: ["latias", "latios"] },
  // The Ancient Dungeon's own four, each from any wild Pokémon there at 1 in 9,000 (PPOBuddy's
  // page for the Dungeon). None of them had any source here: the Adamant and Lustrous Fragments
  // each take two Muscle Bands / Wise Glasses, four recipes take a Legendary Bait, and the Soothe
  // Bell doubles happiness.
  ...(["Muscle Band", "Wise Glasses", "Legendary Bait", "Soothe Bell"] as string[]).map((item): DropRule =>
    ({ item, rate: 1 / 9000, mapsExact: ["Ancient Dungeon"] })),
  // The Red and Blue Orb: the original's guide, "1/50k Chance to hit the Orb drop table. Once this
  // drop table is hit the player will receive either a Red Orb drop or Blue Orb", from any Pokémon
  // in the Cave of Origin. The Delta Orb (Rayquaza's key) takes one of each, and neither had a
  // source. One table at Mewtwo's stones' rate (theirs is the same 1/50k in the original).
  { oneOf: ["Red Orb", "Blue Orb"], mapsExact: ["Cave of Origin"], rate: 1 / 5000 },
  // ★ WHILE HOENN IS CLOSED (client regionlock.ts). Six ingredients of the legendaries' keys fall
  // only on Hoenn maps a player can't reach: the Ancient Dungeon's four above, and the Altering
  // Cave's Lagging Tail and Rocky Helmet. Without them no key but the Legendary Map can be made:
  // the Spheres take a Legendary Bait (through the Enhanced stones), the Fragments five Lagging
  // Tails. Until Hoenn opens they also fall in the Water Temple, at the same rates as at home.
  // The place is ours, not the original's. DELETE THESE TWO RULES WHEN HOENN OPENS.
  ...(["Muscle Band", "Wise Glasses", "Legendary Bait", "Soothe Bell"] as string[]).map((item): DropRule =>
    ({ item, rate: 1 / 9000, mapsExact: ["Water Temple"] })),
  ...(["Lagging Tail", "Rocky Helmet"] as string[]).map((item): DropRule =>
    ({ item, rate: ALTERING_ITEM, mapsExact: ["Water Temple"] })),
];

// Lazy TM-by-type index (built from the item list + move data on first use).
let _tmByType: Record<string, string[]> | null = null;
function tmPool(type: string): string[] {
  if (!_tmByType) {
    _tmByType = {};
    for (const name of allItemNames()) {
      const m = /^TM\d*\s*-\s*(.+)$/.exec(name); // TMs only (skip HMs); "TM - Dazzling Gleam" has no number
      if (!m) continue;
      const t = moveTypeByName(m[1].trim());
      if (t) (_tmByType[t] ??= []).push(name);
    }
  }
  return _tmByType[type] ?? [];
}

export interface DropCtx {
  species: string; // lowercase dex key of the defeated/caught wild Pokémon
  types: string[]; // its types (e.g. ["Fire", "Flying"])
  map?: string; // current map name (for map-wide drops)
  leadTypes?: string[]; // the player's lead Pokémon's types (for lead-gated drops)
  blessing?: number; // general drop-rate mult: Greed Charm ×2 · Compound Eyes +30% (default 1)
  qualityBoost?: number; // extra mult on "high quality" drops (Compound Eyes +20%; default 1)
  megaBoost?: number; // extra mult on Megastone-table drops (Compound Eyes +10%; default 1)
  goldRush?: boolean; // the current map is an active Gold Rush map
  swarm?: boolean; // the current map has an active Swarm invasion
  legendary?: boolean; // the defeated Pokémon is a Legendary (guaranteed TM/stone/IV-Reset drop)
  rarity?: string; // its encounter tier ("Common".."ExtremelyRare") — some drops exclude a tier
}

// Evolution stones a Legendary can hand out (its guaranteed drop is a random TM, one of these
// stones, or an IV Reset.
const LEGEND_STONES = ["Fire Stone", "Water Stone", "Thunder Stone", "Leaf Stone", "Sun Stone",
  "Moon Stone", "Dusk Stone", "Dawn Stone", "Shiny Stone"];

/** Roll every drop the defeated/caught Pokémon qualifies for. Returns item names. */
export function rollWildDrops(ctx: DropCtx): string[] {
  const blessing = ctx.blessing && ctx.blessing > 0 ? ctx.blessing : 1;
  const qualityBoost = ctx.qualityBoost && ctx.qualityBoost > 0 ? ctx.qualityBoost : 1;
  const megaBoost = ctx.megaBoost && ctx.megaBoost > 0 ? ctx.megaBoost : 1;
  const map = ctx.map ?? "";
  const leadTypes = ctx.leadTypes ?? [];
  const out: string[] = [];
  // Legendaries ALWAYS drop one of: a random TM, a random evolution stone, or an IV Reset.
  if (ctx.legendary) {
    const roll = Math.random();
    // Only types that have a TM (a Legendary must always drop something).
    if (roll < 1 / 3) { const typed = ALL_TYPES.filter((t) => tmPool(t).length); const tm = tmPool(typed[Math.floor(Math.random() * typed.length)]); out.push(tm[Math.floor(Math.random() * tm.length)]); }
    else if (roll < 2 / 3) out.push(LEGEND_STONES[Math.floor(Math.random() * LEGEND_STONES.length)]);
    else out.push("IV Reset");
  }
  let megaDropped = false;
  for (const r of DROPS) {
    if (r.mega && megaDropped) continue; // one Mega Stone (or event mount) per Pokémon at most
    // Every SPECIFIED condition must hold (a rule always has at least one).
    if (r.species && !r.species.includes(ctx.species)) continue;
    if (r.notSpecies?.includes(ctx.species)) continue;
    if (r.types && !r.types.some((t) => ctx.types.includes(t))) continue;
    if (r.maps && !r.maps.some((m) => map.includes(m))) continue;
    if (r.mapsExact && !r.mapsExact.includes(map)) continue;
    if (r.onGoldRush && !ctx.goldRush) continue;
    if (r.onSwarm && !ctx.swarm) continue;
    if (r.leadType && !leadTypes.includes(r.leadType)) continue;
    if (r.rarity && !(ctx.rarity && r.rarity.includes(ctx.rarity))) continue;
    if (r.notRarity && ctx.rarity && r.notRarity.includes(ctx.rarity)) continue;
    if (r.notLegendary && ctx.legendary) continue;
    if (r.notMaps?.includes(map)) continue;
    if (r.roamers && !r.roamers.some((s) => dailyRoamMap(s) === map)) continue;
    // Mega Stones use their OWN multiplier (Greed Charm +20% · Compound Eyes +10%); every
    // other drop uses the general blessing (Greed Charm ×2 · Compound Eyes +30%) + quality.
    const rate = r.mega
      ? r.rate * megaBoost * DROP_RATE_MULT
      : r.rate * blessing * (r.quality ? qualityBoost : 1) * DROP_RATE_MULT;
    // Nothing is ever a certainty here — every rate is capped at 95% — EXCEPT a drop marked
    // guaranteed. The creation trio's Orbs are: you may only ever meet Dialga once, and missing
    // its Orb would lock Arceus away for good.
    if (r.guaranteed || Math.random() < Math.min(0.95, rate)) {
      if (r.mega) megaDropped = true;
      if (r.item) out.push(r.item);
      else if (r.oneOf?.length) out.push(r.oneOf[Math.floor(Math.random() * r.oneOf.length)]);
      else if (r.tmType) {
        const pool = tmPool(r.tmType);
        if (pool.length) out.push(pool[Math.floor(Math.random() * pool.length)]);
      }
    }
  }
  return out;
}
