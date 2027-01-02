// Boxes, eggs and vouchers: bag items that turn into something else when used. The tables are shared
// so the client can tell what an item is (and word the prompt), while the SERVER does the opening:
// it takes the item, rolls, and puts the result in the stored save (server/src/boxes.ts).

/** Items that, when used, grant a random Pokémon (level 5; normal shiny odds apply).
 *  `rare` = a small chance to roll from a rarer sub-pool instead of the common pool. */
// Levels are NOT configured here: a granted Pokémon arrives at Lv 5, or Lv 40 if it's a
// legendary. The pools just decide WHICH species can drop.
export const GRANT_BOXES: Record<string, { pool: string[]; rare?: { chance: number; pool: string[] } }> = {
  "Pokemon Box": { pool: ["eevee", "lapras", "tyrogue", "togepi", "lickitung", "porygon", "swirlix", "flabebe"], rare: { chance: 0.01, pool: ["meloetta"] } },
  "Ice Pokemon Box": { pool: ["snorunt", "swinub", "smoochum", "spheal", "sneasel", "snover"], rare: { chance: 0.01, pool: ["articuno", "regice"] } },
  "Cherish Ball": { pool: ["articuno", "moltres", "zapdos", "suicune", "entei", "raikou", "regice", "regirock", "registeel", "xerneas", "celebi", "yveltal", "volcanion"] },
};

// The Decorative Box's COMMON (non-jackpot) prizes are the decorative items the Credit Shop sells,
// event ones left out: the server reads them from the shop itself (boxes.ts decoBoxCommons).
/** @deprecated Unused: kept only because the client re-exports it. */
export const CREDIT_STORE_COSMETICS: string[] = [];

// Jackpot boxes (consumable, click-to-open with a confirm). Each open rolls a 1% jackpot (the original's figure, like its 1% Meloetta).
//  • Starter Pokemon Box: always a random starter (Lv5, all regions); on a jackpot you ALSO
//    get that starter's matching Onesie (a global announcement fires).
//  • Decorative Box: on a jackpot, one of the special cosmetics below (global announce);
//    otherwise a decorative item from the Credit Shop (server boxes.ts decoBoxCommons).
export const ITEM_BOXES: Record<string, {
  jackpotChance: number;
  commonPokemon?: string[];    // Starter box: non-jackpot Pokémon; jackpot adds the matching Onesie
  jackpotCosmetics?: string[]; // Decorative box: jackpot cosmetic pool (common = CREDIT_STORE_COSMETICS)
}> = {
  "Starter Pokemon Box": {
    jackpotChance: 0.01,
    commonPokemon: ["bulbasaur", "charmander", "squirtle", "chikorita", "cyndaquil", "totodile", "treecko",
      "torchic", "mudkip", "turtwig", "chimchar", "piplup", "snivy", "tepig", "oshawott", "chespin", "fennekin", "froakie", "rowlet", "litten", "popplio"],
  },
  "Decorative Box": {
    jackpotChance: 0.01,
    jackpotCosmetics: ["Bouffalant Afro", "Decidueye Hooded Poncho", "Dragonair Ears", "Eevee Headpiece", "Eevee Onesie",
      "Espeon Crown", "Espeon Onesie", "Flareon Onesie", "Glaceon Onesie", "Incineroar Championship Belt",
      "Jolteon Onesie", "Leafeon Onesie", "Luna Moth Wings", "Mimikyu Mask", "Oricorio-Baile Wings",
      "Pheromosa Antennae", "Primarina Headpiece", "Ribombee Wings", "Sylveon Onesie", "Toucannon Beak",
      "Turtonator Shell", "Umbreon Headband", "Umbreon Onesie", "Vaporeon Onesie", "Venonat Head"],
  },
};

// --- Loot boxes (Mystery Box / Easter Egg / Trick Or Treat Bag) -----------------------------
// A tier is rolled (1% jackpot where the box has one, 10% rare, else common), then one entry of it.
export type LootEntry = { item: string; qty?: number | [number, number] };
/** The present of the Christmas event (the original gave one each year: "Christmas Present 2025"). */
export const CHRISTMAS_PRESENT = "Christmas Present 2026";
/** Item types the original's "Send Gift" window sends to another trainer: Gift, GiftMultiple, and
 *  EventGiftUse (opened by its owner, or sent with "Send as Gift" ticked). */
export const GIFT_TYPES = new Set(["Gift", "GiftMultiple", "EventGiftUse"]);
/** Most of one present sent in a single go. */
export const GIFT_MAX_QTY = 99;
const EVENT_BALLS: LootEntry[] = [
  { item: "Dive Ball" }, { item: "Fast Ball" }, { item: "Great Ball", qty: [5, 15] }, { item: "Level Ball" },
  { item: "Lure Ball" }, { item: "Moon Ball" }, { item: "Nest Ball" }, { item: "Net Ball" },
  { item: "Poke Ball", qty: [5, 15] }, { item: "Quick Ball" }, { item: "Repeat Ball" }, { item: "Ultra Ball", qty: [3, 8] },
];
const EVENT_VITAMINS: LootEntry[] = [{ item: "HP Up" }, { item: "Protein" }, { item: "Iron" }, { item: "Calcium" }, { item: "Zinc" }, { item: "Carbos" }];
/** "Potions*": the Water Balloon gives Soda Pops "in place of potions", the bag Halloween Candy. */
const eventCommon = (potion: string, extra: LootEntry[] = []): LootEntry[] => [
  ...EVENT_BALLS, ...EVENT_VITAMINS, ...extra,
  { item: "Max Revive", qty: [1, 3] }, { item: potion, qty: [5, 15] }, { item: "Hyper Potion", qty: [2, 6] },
  { item: "Casino Token", qty: [10, 99] }, // "less than hundred"
];
export const EVENT_RARE: LootEntry[] = [
  { item: "7 Day GM Ticket" }, { item: "30 Day GM Ticket" }, { item: "Bike Voucher" }, { item: "Mystery Box" },
  { item: "TM Box" }, { item: "Evolutional Stone Box" }, { item: "World Blessing" }, { item: "IV Reset" },
  { item: "EV Reset" }, { item: "Effort Brace" }, { item: "Ability Capsule" }, { item: "Item Bomb" }, { item: "Pokemon Box" },
];
/** "The Epic prizes include 10 Pokemon Boxes, 10 IV Resets, 50 Mystery Boxes, 50 World Blessings and 3 Ice Pokémon Boxes". */
export const EVENT_JACKPOT: LootEntry[] = [
  { item: "Pokemon Box", qty: 10 }, { item: "IV Reset", qty: 10 }, { item: "Mystery Box", qty: 50 },
  { item: "World Blessing", qty: 50 }, { item: "Ice Pokemon Box", qty: 3 },
];
export const LOOT_BOXES: Record<string, { jackpot: boolean; jackpotChance?: number; jackpotPool?: LootEntry[]; common?: LootEntry[]; rare?: LootEntry[] }> = {
  // the original's guide: "a jackpot of 20 IV resets or a 1 Year Gold Membership. The jackpot has a 1/1000 chance"
  "Mystery Box": { jackpot: true, jackpotChance: 1 / 1000 },
  // The event boxes: the game guide's "Prizes from Event type Mystery Boxes" (the owner's pick,
  // 2026-12-08, over PPOBuddy's per-box lists). One shared list, each box's own extras, and the
  // "Epic prizes". The Trick Or Treat Bag is "like a mystery box except nerfed. There is no Jackpot".
  // Which prizes are rare, the amounts and the jackpot odds are ours (the guide gives none).
  "Easter Egg": { jackpot: true, jackpotPool: EVENT_JACKPOT, common: eventCommon("Potion"), rare: EVENT_RARE },
  "Water Balloon": { jackpot: true, jackpotPool: EVENT_JACKPOT, common: eventCommon("Soda Pop"), rare: EVENT_RARE },
  "Trick Or Treat Bag": { jackpot: false, common: eventCommon("Halloween Candy", [{ item: "Halloween Ball", qty: [1, 3] }]), rare: EVENT_RARE },
  // This year's Christmas Present (ours, 2026-12-13): the event list, with Christmas Coins among the
  // common prizes. It is opened, or sent to another trainer (an "EventGiftUse" item, see GIFT_TYPES).
  [CHRISTMAS_PRESENT]: { jackpot: true, jackpotPool: EVENT_JACKPOT, common: eventCommon("Potion", [{ item: "Christmas Coin", qty: [3, 10] }]), rare: EVENT_RARE },
};
export const LOOT_JACKPOT_CHANCE = 0.01;
export const LOOT_RARE_CHANCE = 0.10;
export const MYSTERY_COMMON: LootEntry[] = [
  { item: "Dive Ball" }, { item: "Fast Ball" }, { item: "Great Ball", qty: [5, 15] }, { item: "Level Ball" },
  { item: "Lure Ball" }, { item: "Moon Ball" }, { item: "Nest Ball" }, { item: "Net Ball" },
  { item: "Poke Ball", qty: [5, 15] }, { item: "Quick Ball" }, { item: "Repeat Ball" }, { item: "Ultra Ball", qty: [3, 8] },
  { item: "HP Up" }, { item: "Protein" }, { item: "Iron" }, { item: "Calcium" }, { item: "Zinc" }, { item: "Carbos" },
  { item: "Max Revive", qty: [1, 3] }, { item: "Potion", qty: [5, 15] }, { item: "Hyper Potion", qty: [2, 6] },
];
export const MYSTERY_RARE: LootEntry[] = [
  { item: "7 Day GM Ticket" }, { item: "30 Day GM Ticket" }, { item: "TM Box" }, { item: "Evolutional Stone Box" },
  { item: "World Blessing" }, { item: "IV Reset" }, { item: "EV Reset" }, { item: "Effort Brace" },
  { item: "Ability Capsule" }, { item: "Item Bomb" }, { item: "Pokemon Box" }, { item: "Ice Pokemon Box" },
];
export const MYSTERY_JACKPOT: LootEntry[] = [{ item: "IV Reset", qty: 20 }, { item: "1 Year GM Ticket" }];
/** Two Mystery Box prizes with the original's own odds: the Bike Voucher, "2.5% chance in a Mystery
 *  Box", and a Rare Candy, "3% chance … from Mystery Boxs" (its guide). */
export const MYSTERY_FIXED: { item: string; chance: number }[] = [{ item: "Bike Voucher", chance: 0.025 }, { item: "Rare Candy", chance: 0.03 }];

export const STONE_BOX = "Evolutional Stone Box";
export const EVO_STONES = ["Fire Stone", "Water Stone", "Thunder Stone", "Leaf Stone", "Sun Stone", "Moon Stone", "Dusk Stone", "Dawn Stone", "Shiny Stone"];
export const TM_BOX = "TM Box"; // (BOX_PITY above spells these two names out; keep them in step)
export const TM_BUNDLE_PREFIX = "TM Bundle";

// ---- The original's bad-luck protection and jackpots (Game Guide, "Mystery box, TM box and Evolution
// Stone Box UI Info") ----
/** "There is a rare prize offered after every so many boxes": Mystery 30, TM 20, Evo 10. The guide
 *  does not say what the prize is; ours is each box's top tier: a Mystery Box rare-tier item, a TM
 *  Bundle, a tradable Mega Stone (our reading, 2026-12-08). Counted per trainer in `boxesOpened`. */
export const BOX_PITY: Record<string, number> = { "Mystery Box": 30, "TM Box": 20, "Evolutional Stone Box": 10 };
/** "TM Boxes have a 1% chance to hit a jackpot which will reward the player with one of 3 TM bundles." */
export const TM_BOX_JACKPOT_CHANCE = 0.01;
/** Evolution Stone Boxes: "a 1% chance to hit a jackpot which will reward the player with a random
 *  tradable Mega Stone (every Mega Stone other than the E4 Prizes)". */
export const STONE_BOX_JACKPOT_CHANCE = 0.01;
export const TM_BUNDLES = ["TM Bundle - Physical", "TM Bundle - Special", "TM Bundle - Status"];
/** What each TM Bundle holds: one of every TM listed (the guide's lists, by move). */
export const TM_BUNDLE_MOVES: Record<"Physical" | "Special" | "Status", string[]> = {
  Physical: ["Dragon Claw", "Earthquake", "Return", "Leech Life", "Brick Break", "Rock Tomb", "Facade", "False Swipe", "Acrobatics",
    "Explosion", "Shadow Claw", "Stone Edge", "Gyro Ball", "Rock Slide", "X-Scissor", "Poison Jab", "U-turn", "Wild Charge"],
  Special: ["Psyshock", "Hidden Power", "Ice Beam", "Thunderbolt", "Psychic", "Shadow Ball", "Sludge Wave", "Flamethrower", "Sludge Bomb",
    "Focus Blast", "Energy Ball", "Scald", "Volt Switch", "Flash Cannon", "Dark Pulse", "Dazzling Gleam"],
  Status: ["Work Up", "Calm Mind", "Roar", "Toxic", "Taunt", "Light Screen", "Protect", "Roost", "Safeguard", "Reflect", "Rest",
    "Will-O-Wisp", "Rock Polish", "Aurora Veil", "Thunder Wave", "Swords Dance", "Swagger", "Sleep Talk", "Substitute", "Trick Room"],
};

/** The damage category a TM Bundle draws from. */
export const tmBundleCategory = (name: string): "Physical" | "Special" | "Status" =>
  name.includes("Physical") ? "Physical" : name.includes("Special") ? "Special" : "Status";

/** Tiered egg name → the encounter rarity it hatches from. Any other "<Name> Egg" hatches that
 *  Pokémon, if there is one by that name. */
export const EGG_TIER: Record<string, "Common" | "Uncommon" | "Rare" | "VeryRare" | "ExtremelyRare"> = {
  "Common Egg": "Common", "Uncommon Egg": "Uncommon", "Rare Egg": "Rare", "Very Rare Egg": "VeryRare", "Extremely Rare Egg": "ExtremelyRare",
};
export const VOUCHERS: Record<string, string> = { "Bike Voucher": "Bike" };

export type BoxKind = "grant" | "itembox" | "loot" | "stone" | "tm" | "tmbundle" | "egg" | "voucher";
/** What kind of openable this item is, or null if it isn't one. Checked in the client's order. */
export function boxKind(name: string): BoxKind | null {
  if (Object.prototype.hasOwnProperty.call(GRANT_BOXES, name)) return "grant";
  if (Object.prototype.hasOwnProperty.call(ITEM_BOXES, name)) return "itembox";
  if (Object.prototype.hasOwnProperty.call(LOOT_BOXES, name)) return "loot";
  if (name === STONE_BOX) return "stone";
  if (name === TM_BOX) return "tm";
  if (name.startsWith(TM_BUNDLE_PREFIX)) return "tmbundle";
  if (name.endsWith(" Egg")) return "egg";
  if (Object.prototype.hasOwnProperty.call(VOUCHERS, name)) return "voucher";
  return null;
}
