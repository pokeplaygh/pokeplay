import { seasonOfMap } from "./seasonmaps";

// Legendary/Mythical species (dex keys). dex.json carries no tags, so this drives the
// client-side "legendary" flag for box-grant global notices (wild legendaries are
// detected server-side via the sim's tags). Covers all gens' legendaries + mythicals.
const LEGENDARY_KEYS = new Set<string>([
  "articuno", "zapdos", "moltres", "mewtwo", "mew",
  "raikou", "entei", "suicune", "lugia", "hooh", "celebi",
  "regirock", "regice", "registeel", "latias", "latios", "kyogre", "groudon", "rayquaza", "jirachi", "deoxys",
  "uxie", "mesprit", "azelf", "dialga", "palkia", "heatran", "regigigas", "giratina", "cresselia", "phione", "manaphy", "darkrai", "shaymin", "arceus",
  "victini", "cobalion", "terrakion", "virizion", "tornadus", "thundurus", "reshiram", "zekrom", "landorus", "kyurem", "keldeo", "meloetta", "genesect",
  "xerneas", "yveltal", "zygarde", "diancie", "hoopa", "volcanion",
  "typenull", "tapukoko", "tapulele", "tapubulu", "tapufini", "cosmog", "cosmoem", "solgaleo", "lunala", "necrozma", "magearna", "marshadow", "zeraora",
  "zacian", "zamazenta", "eternatus", "kubfu", "urshifu", "regieleki", "regidrago", "glastrier", "spectrier", "calyrex",
]);
/** Is this species a Legendary or Mythical? (drives box-grant global notices.) */
export function isLegendary(key: string): boolean {
  return LEGENDARY_KEYS.has(key.toLowerCase());
}

// ─── Where the fixed legendaries are ─────────────────────────────────────────
// Shared: the client rolls them (WorldScene, which has the player context for the gates) and the
// server checks a wild legendary against the same maps (battlecheck.ts).
// Gated wild-legendary spawns — rolled in WorldScene (which has the player context: held item,
// bag, badges). All at LEGENDARY_LEVEL. Feather birds need the feather held on a live lead;
// beasts are boosted by the matching Enhanced stone. An Enhanced held item = +20% (per crafting).
export interface LegendarySpawn {
  species: string;
  maps: string[];      // EXACT map names it can appear on
  boostItem?: string;  // lead (alive, slot 1) holding this → +20% odds. A LURE, never a key:
                       // it can only make a legendary likelier, never gate it.
  needFlag?: string;   // a story flag that must ALSO be set (Heatran: Flannery's quest, `quest:3`).
                       // A second gate on top of needE4, never instead of it.
  needItem?: string;   // a KEY that must be in the bag for it to appear at all (the creation trio
                       // and Arceus: the original's rule, see pillar.ts). The only keys in the game.
  method?: "grass" | "surf" | "fish"; // met only this way (the original's guides: Kyogre is hooked,
                       // Groudon and the Water Temple's Articuno are land-only). Unset: land or surf.
  needHeld?: string;   // a KEY the live lead must be HOLDING (the birds at home: the original's
                       // "can only be encountered with Feather Of Moltres held by leading pokemon").
  needDex?: number;    // caught Pokedex entries needed (Kyurem: "after you have 600+ dex").
  needE4?: boolean;    // must have beaten the Elite Four OF THE REGION THE MAP IS IN.
                       // Derived from the map, not fixed per species — which is the only way it can
                       // work: Moltres lives on Mt Ember (Kanto) AND Mt Silver Cave (Johto), and
                       // Genesect in Mossy Cave (Johto) AND Ancient Cave R5 (Hoenn). One legendary,
                       // two regions, two different Elite Fours.
}
const SPAWNS: LegendarySpawn[] = [
  // Kanto birds — the gate is BEATING THE KANTO ELITE FOUR, the same for all three. The feather
  // is no longer the key to the door; it only makes the bird likelier to show (+20%, on a live
  // lead). There is exactly ONE feather per bird now — the old "(Enhanced)" tier is gone.
  // ★ At home the feather is the KEY again, as in the original: "Articuno can be encountered in
  // Seafoam Islands F1 ... F4, when your leading pokemon is alive and holding a Feather of
  // Articuno". (The Elite Four gate stays on top of it. There is one feather per bird, so there is
  // no +20% at home: that was the Enhanced feather's.) In N Castle's maps no feather is needed
  // ("You do not need the feather to hunt them"), and there it is the +20% lure.
  { species: "articuno", maps: ["Seafoam Island F1", "Seafoam Island F2", "Seafoam Island F3", "Seafoam Island F4"], needHeld: "Feather of Articuno", needE4: true },
  { species: "moltres", maps: ["Mt Ember", "Mt Silver Cave"], needHeld: "Feather of Moltres", needE4: true },
  { species: "zapdos", maps: ["Power Plant Basement"], needHeld: "Feather of Zapdos", needE4: true },
  // N Castle (Unova): all three birds, ungated (it is late-game Unova and gates itself). The
  // feather still boosts here — it just never drops here.
  // The second homes are the original's (its grinding guide): "Articuno ... the Seafoam Islands
  // and Water Temple, both only on land"; "Zapdos ... the Power Plant Basement and the N Castle
  // Basement"; "Moltres ... Mt Ember, Mt Silver Cave and N Castle".
  { species: "articuno", maps: ["Water Temple"], boostItem: "Feather of Articuno", needE4: true, method: "grass" },
  { species: "moltres", maps: ["N Castle"], boostItem: "Feather of Moltres", needE4: true },
  { species: "zapdos", maps: ["N Castle Basement"], boostItem: "Feather of Zapdos", needE4: true },
  // Mewtwo, at the bottom of Cerulean Cave. Its Lair (map 1277) was in the original all along —
  // it just shipped as a .txt while every other map is .json, so the import never saw it. The
  // door in Cerulean Cave F4 has always pointed here; it now opens for a Kanto Champion.
  { species: "mewtwo", maps: ["Mewtwo's Lair"], needItem: "Legendary Map" },
  // Beasts — Mossy Cave elemental caverns; the matching Enhanced stone boosts +20%.
  { species: "raikou", maps: ["Mossy Cave Thunder Cavern"], boostItem: "Thunder Stone (Enhanced)", needE4: true },
  { species: "suicune", maps: ["Mossy Cave Water Cavern"], boostItem: "Water Stone (Enhanced)", needE4: true },
  { species: "entei", maps: ["Mossy Cave Fire Cavern"], boostItem: "Fire Stone (Enhanced)", needE4: true },
  // ★ The uber legendaries follow the ORIGINAL's rules, like the Spear Pillar four (PPOBuddy's
  // location pages, the owner's call 2026-12-07): no Elite Four gate. Their maps open to 600
  // caught Pokedex entries (shared zones.ts; the Cave of Origin to 100 Fishing and 100 Mining,
  // which its door in Sootopolis already asks), and each shows only to its crafted key in the bag:
  // "Mewtwo can only be encountered here if you have a Legendary Map in your inventory", and so on.
  // The recipes are the original's (recipes.json), with this game's one feather per bird.
  { species: "lugia", maps: ["Whirl Islands B3"], needItem: "Silver Feather" },
  { species: "hooh", maps: ["Tin Tower Roof"], needItem: "Rainbow Stone" },
  // Cave of Origin: Groudon on land, Kyogre in the water, by fishing (the uber legendaries guide).
  { species: "kyogre", maps: ["Cave of Origin"], needItem: "Team Aqua Totem", method: "fish" },
  { species: "groudon", maps: ["Cave of Origin"], needItem: "Team Magma Totem", method: "grass" },
  { species: "rayquaza", maps: ["Sky Pillar 1F"], needItem: "Delta Orb" },
  { species: "reshiram", maps: ["Dragonspiral Tower 2F"], needItem: "White Sphere" },
  { species: "zekrom", maps: ["Dragonspiral Tower 1F"], needItem: "Black Sphere" },
  // "Genesect is available on the maps Mossy Cave and Ancient Cave R5 whilst the player has the item
  // 'Paleozoic Tracker' in their inventory" (crafted: 100 of each of 8 fossil shards + a Mega Stone).
  { species: "genesect", maps: ["Mossy Cave", "Ancient Cave R5"], needItem: "Paleozoic Tracker" },
  // The creation trio + Arceus, in the four worlds beyond Spear Pillar (maps 1278-1281 — another
  // four the .txt import never saw). Each world answers to its own key item, exactly as the
  // original's encounter table says. All four items already existed and were already craftable;
  // they simply had nowhere to be used. ⚠ The Azure Flute needs the Adamant/Lustrous/Griseous ORBS,
  // which the trio drop — so Arceus is the end of a chain, not a fifth parallel hunt.
  // ★ These four follow the ORIGINAL's rules, not the Elite Four rule (pillar.ts): Cynthia lets in
  // anyone with 600 caught Pokédex entries, and each of them shows only to its key in the bag.
  { species: "dialga", maps: ["Spear Pillar (Time)"], needItem: "Adamant Fragment" },
  { species: "palkia", maps: ["Spear Pillar (Space)"], needItem: "Lustrous Fragment" },
  { species: "giratina", maps: ["Spear Pillar (Distortion World)"], needItem: "Griseous Fragment" },
  { species: "arceus", maps: ["Spear Pillar (Purified World)"], needItem: "Azure Flute" },
  // Heatran had NO spawn anywhere. Flannery stands in Stark Mountain Volcano looking for "the rare
  // Pokemon with a magma-like body and sharp claws" with "too many strong pokemon in the way" — her
  // quest (quests.ts, id 3) clears the way, and then it waits in the Chamber for a Sinnoh Champion.
  // "Heatran can be encountered on Stark Mountain maps" (the original's Game Guide): all three.
  { species: "heatran", maps: ["Stark Mountain Entrance", "Stark Mountain Volcano", "Stark Mountain Chamber"], needE4: true }, // no quest in the way: the original has it simply in Stark Mountain
  // ★ The SEASONAL legendaries.
  //
  // ★★ THESE ARE THE ONLY UNGATED LEGENDARIES IN THE GAME, and that is on purpose. There is no
  // `needE4` because these maps are region "Event" — there is no Event Elite Four for the rule in
  // legendary.ts to point at — and there is no Pokédex gate either, even though the original wrote
  // one into the map data (`accessConditions` type 24: 600 entries for Faraway Forest / Mythical
  // Beach, 400 for Reggyrock Cavern / Stark Crater). THE SEASON IS THE GATE. These maps exist for
  // ~2 months a year; a wall only the game's most complete Pokédexes could clear would have hidden
  // them from nearly everyone for the whole window.
  // Easter and Summer: each legendary where the original put it (PPOBuddy's location pages, the
  // owner's call 2026-12-10). method unset = land or surf; a legendary hooked too gets a fish line.
  // Easter Meadow / Forest / Cave and the Summer Islands have no page there (the original never
  // let anyone reach them), so they keep the season's own legendary.
  { species: "celebi", maps: [
    "Easter Meadow", "Easter Forest", "Easter Cave",
    "Mystical Forest 1", "Mystical Forest 2", "Mystical Forest 3",
    "Mystical Forest 4", "Mystical Forest 5", "Mystical Dungeon",
  ], method: "grass" },
  { species: "celebi", maps: ["Reggyrock Cavern"], method: "fish" },
  { species: "celebi", maps: ["Reggyrock Cavern"], method: "surf" },
  { species: "regirock", maps: ["Reggyrock Cavern"], method: "grass" },
  { species: "shaymin", maps: ["Easter Paradise"] },
  { species: "shaymin", maps: ["Easter Paradise"], method: "fish" },
  { species: "mew", maps: ["Faraway Forest"] },
  { species: "mew", maps: ["Faraway Forest"], method: "fish" },
  { species: "volcanion", maps: ["Blazing Dungeon", "Summer Island 1", "Summer Island 2", "Summer Island 3", "Summer Island 4", "Summer Island 5"], method: "grass" },
  { species: "volcanion", maps: ["Blazing Tropics"] },
  { species: "volcanion", maps: ["Blazing Tropics"], method: "fish" },
  { species: "moltres", maps: ["Blazing Forest"], method: "grass" },
  { species: "entei", maps: ["Stark Crater"], method: "grass" },
  { species: "heatran", maps: ["Stark Crater"], method: "fish" },
  { species: "heatran", maps: ["Stark Crater"], method: "surf" },
  { species: "victini", maps: ["Mythical Beach"], method: "grass" },
  { species: "manaphy", maps: ["Mythical Beach"], method: "fish" },
  { species: "manaphy", maps: ["Mythical Beach"], method: "surf" },
  // Halloween, as the original placed them: none in the Haunted Forest, Fright Town or the cave's
  // first floor.
  { species: "yveltal", maps: ["Haunted Mansion 1F"], method: "grass" },
  { species: "darkrai", maps: ["Haunted Mansion 2F"], method: "grass" },
  { species: "hoopa", maps: ["Haunted Cave B1"], method: "grass" },
  { species: "registeel", maps: ["Hidden Research Facility"], method: "grass" },
  // Christmas: each legendary on its own map, as the original placed them (PPOBuddy's location
  // pages, the owner's call 2026-12-10). Still no Elite Four gate: the season is the gate.
  { species: "xerneas", maps: ["Xmas Peak"], method: "grass" },
  { species: "regice", maps: ["Frostbite Cave"], method: "grass" },
  { species: "suicune", maps: ["Frostbite Cave"], method: "fish" },
  { species: "cresselia", maps: ["Frostbite Cave"], method: "surf" },
  { species: "articuno", maps: ["Shifting Path"] },
  { species: "articuno", maps: ["Shifting Path"], method: "fish" },
  // Six the original had and this game did not (the grinding guide): "Shaymin can be found at
  // Flower Paradise"; "Cresselia can be encountered in Deep Full Moon Island"; "Darkrai ... in Deep
  // New Moon Island"; "Regigigas spawns in the Ancient Dungeon", as does Cosmog; and Kyurem is
  // "available during the Christmas event as an encounter after you have 600+ dex". The dungeon's
  // two answer to its key, like everything else behind that door.
  { species: "shaymin", maps: ["Flower Paradise"], needE4: true },
  { species: "cresselia", maps: ["Deep Full Moon Island"], needE4: true },
  { species: "darkrai", maps: ["Deep New Moon Island"], needE4: true },
  // Regigigas: the current game guide lists it as the Ancient Cave's own legendary (older posts said
  // the Dungeon); the owner's pick, 2026-12-08.
  { species: "regigigas", maps: ["Ancient Cave"] },
  { species: "cosmog", maps: ["Ancient Dungeon"] },
  { species: "kyurem", needDex: 400, maps: ["Frostbite Forest"], method: "grass" },
  // TODO — still map-less. The original ships 1229 maps as .json and 11 as .txt; the importer
  // globbed *.json, so those 11 were never brought in. All that is still missing is the Hidden
  // Research Facility: Mewtwo's Lair (1277), the four Spear Pillar worlds (1278-1281) and the five
  // event worlds (5000-5002, 6000-6001) are all imported now, art and all.
];

/** ★ On the EVENT maps every legendary is met every way: walking, surfing AND fishing (the owner's
 *  call 2026-12-13 — Frostbite Cave's Regice was land-only, Suicune hook-only and Cresselia
 *  surf-only, so a player on the wrong tile never saw two of the three). The `method` written
 *  above stays as the record of where the original put each one; here each event entry becomes
 *  one per map with no method (land or surf) plus one hooked. Ordinary maps are untouched:
 *  Kyogre stays hooked and Groudon walked into. A map with no water simply never rolls the rest. */
function everyWayOnEventMaps(list: LegendarySpawn[]): LegendarySpawn[] {
  const out: LegendarySpawn[] = [];
  const seen = new Set<string>();
  for (const s of list) {
    if (!s.maps.every((m) => seasonOfMap(m))) { out.push(s); continue; }
    for (const map of s.maps) {
      const key = `${s.species}|${map}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const { method: _m, ...rest } = s;
      out.push({ ...rest, maps: [map] }, { ...rest, maps: [map], method: "fish" });
    }
  }
  return out;
}
export const LEGENDARY_SPAWNS: LegendarySpawn[] = everyWayOnEventMaps(SPAWNS);

// Fishing legendaries — hooked while fishing on their map, at the reserved LEGENDARY_RATE (Lv60).
export const FISHING_LEGENDARIES: { species: string; maps: string[] }[] = [
  { species: "manaphy", maps: ["Water Temple"] },
];
