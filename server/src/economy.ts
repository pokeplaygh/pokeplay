// Server-authoritative economy data. Money is the first server-owned field: the
// client can never set it (it's stripped from saves) — it only changes via
// validated intents (shop purchase, admin) or server-granted income (gym wins).
// These tables are the source of truth the server validates against.

/** Starting balance granted once to an account that has no money recorded yet.
 *  New players begin with nothing and earn their first ₽ in-game. After this
 *  one-time grant, money is server-owned. Existing accounts keep their balance:
 *  the grant only fires when `money` isn't already recorded on the save. */
export const STARTING_MONEY = 0;

/** Safari Zone pass: server-authoritative per-region access, bought at a zone
 *  entrance. The client can never set `safariUntil` (stripped from saves, like
 *  money) — only the validated "safari" intent grants it. A price per region (shared safari.ts), 24h. */
export const SAFARI_HOURS = 24;     // pass lifetime
export const SAFARI_LABELS: Record<string, string> = {
  kanto: "Kanto Safari Zone",
  johto: "Johto Safari Zone",
  hoenn: "Hoenn Safari Zone",
  sinnoh: "Sinnoh Safari Zone",
};

/** Marketplace fee: fraction of a sale's price skimmed off the seller's proceeds
 *  (the buyer pays the full price; the seller nets price·(1−fee)). The skim is
 *  burned from circulation (a credit sink), matching the hotel marketplace's 5%. */
export const MARKET_FEE = 0.05;
/** What the seller nets on a sale of `price` (after the fee), floored to a credit. */
export function sellerProceeds(price: number): number {
  return Math.max(0, Math.floor(price * (1 - MARKET_FEE)));
}

/** ₽ shop catalog — item → price. The `buy` intent validates against this. It's the faithful
 *  UNION of the original pokedollar shops (pokemart / vermilionPokemart / celadonF2–F4, from
 *  the client's shops.json), so every item a mart can sell is priced here. Status-heals are
 *  intentionally NOT sold (the original marts didn't sell them).
 *
 *  Rods and pickaxes aren't mart stock either — they are sold by the Fishing Gurus and Mining
 *  Gurus dotted around Kanto. The server still has to price them, because it is the only thing
 *  that may charge a player, and their NPCs go through the same "buy" intent as any shop. The
 *  prices are the ones those NPCs actually quote in their own dialogue. */
export const SHOP_PRICES: Record<string, number> = {
  // Poké Mart (standard) + Vermilion (adds Vermilion Rope)
  "Poke Ball": 100, "Great Ball": 400, "Ultra Ball": 1000,
  "Potion": 100, "Super Potion": 500, "Hyper Potion": 1250,
  "Revive": 1000, "Escape Rope": 500, "Repel": 300, "Max Repel": 600,
  "Vermilion Rope": 1000,
  // Celadon Dept. Store 3F — vitamins
  "HP Up": 10000, "Protein": 10000, "Iron": 10000, "Calcium": 10000, "Zinc": 10000, "Carbos": 10000,
  // Celadon Dept. Store 4F — TMs
  // (Dig and Secret Power were sold here too. No Pokémon can learn either under the Gen 7
  // learnsets, so they were a way to throw ₽60,000 away: off the shelf, 2026-12-24.)
  "TM05 - Roar": 5000,
  "TM15 - Hyper Beam": 80000, "TM31 - Brick Break": 40000, "TM45 - Attract": 10000,
  // (Return, Frustration and Captivate were sold here for a while; the original's floor has six TMs.
  // They still come out of a TM Box.)
  // The Fishing Gurus (Fisherman's House 1/2/3) and Mining Gurus (Mt Moon, Turtle Cove,
  // Cerulean Cave F4). Prices straight from their dialogue.
  "Old Rod": 5000, "Good Rod": 12000, "Super Rod": 35000,
  "Good Pickaxe": 12000, "Super Pickaxe": 35000, // the Old Pickaxe is a free starter tool
  "Bike": 50000, // the Bike Shop salesman (Kanto)
  // The Altering Cave's Ticket Seller (Route 103). ⚠ The server is the only thing that may charge a
  // player, so an NPC-sold item MUST be priced here or the sale is refused. Buying it only puts the
  // ticket in your bag — USING it is what starts the 24-hour clock.
  "Altering Cave Ticket": 400000,
};

// Gemstones sell to a Mining Vendor for these prices (mirror client mining.ts GEM_SELL).
export const GEM_SELL_PRICES: Record<string, number> = {
  "Red Gemstone": 50, "Blue Gemstone": 100, "Green Gemstone": 200, "Prism Gemstone": 400,
  "Pale Gemstone": 550, "Dark Gemstone": 900, "Rainbow Gemstone": 20000, "Gold Gemstone": 1500,
};
export function gemSellPrice(item: string): number | null {
  return Object.prototype.hasOwnProperty.call(GEM_SELL_PRICES, item) ? GEM_SELL_PRICES[item] : null;
}

/** Gym prize money (the only income source) — granted server-side on a real win. */
export const GYM_PRIZES: Record<string, number> = {
  Brock: 1400, Misty: 2100, "Lt. Surge": 2400, "Lt Surge": 2400,
  Erika: 2900, Koga: 4300, Sabrina: 4300, Blaine: 4700, Giovanni: 5000,
  // Elite Four + Champion (Indigo Plateau).
  Lorelei: 6000, Bruno: 6200, Agatha: 6400, Lance: 6600, Rival: 8000, Blue: 8000,
  // Johto gyms. Johto is endgame here (its guard wants the Kanto E4 beaten first).
  Falkner: 5200, Bugsy: 5400, Whitney: 5600, Morty: 5800,
  Chuck: 6100, Jasmine: 6300, Pryce: 6600, Clair: 7000,
  // Johto Elite Four. Its Koga / Bruno / Lance are already listed above.
  Will: 8000, Karen: 8600,
  // Hoenn gyms (Mossdeep has two leaders) + its Elite Four is already listed above.
  Roxanne: 7400, Brawley: 7600, Brawly: 7600, Wattson: 7800, Flannery: 8000,
  Norman: 8200, Winona: 8400, Tate: 8600, Liza: 8600, Juan: 8800,
  // Sinnoh gyms + Unova gyms and Elite Four.
  Roark: 9000, Gardenia: 9100, Maylene: 9200, "Crasher Wake": 9300,
  Fantina: 9400, Byron: 9500, Candice: 9600, Volkner: 9800,
  Cilan: 10000, Lenora: 10100, Burgh: 10200, Elesa: 10300,
  Clay: 10400, Skyla: 10500, Drayden: 10600, Marlon: 10800,
  Shauntal: 11000, Marshal: 11200, Grimsley: 11400, Caitlin: 11600, Iris: 15000,
  // Frosty — the Christmas event boss who holds Santa (WorldScene STORY_BOSSES).
  // ⚠ He is here for MEMBERSHIP, not for the number. Nothing ever reads a value out of this
  // table: `isLeader()` is just `name in GYM_PRIZES`, and a leader's purse is the flat
  // `leaderPrize()` (₽1050-1200) below. What being in here actually buys him is `isLeader()`
  // saying yes — which is what earns him competitive boss spreads (bossGenes, server-battle.ts)
  // and a leader's purse instead of a route trainer's. The figure below is inert; it is written
  // to sit sensibly among its neighbours, not because it is ever paid.
  Frosty: 12000, Dracula: 12000, // Dracula: the Halloween gym boss, here for the same reason
};

export function shopPrice(item: string): number | null {
  return Object.prototype.hasOwnProperty.call(SHOP_PRICES, item) ? SHOP_PRICES[item] : null;
}
/** Is this trainer a gym leader / Elite Four member (vs a generic route trainer)? */
export function isLeader(name?: string): boolean {
  return !!name && name in GYM_PRIZES;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const rndInt = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

// --- Battle prize money (server-granted on a verified win) ---
// Gold Membership multiplier (GM). Membership isn't implemented yet → always 1;
// when it lands, pass the winner's GM factor into wildPrize.
export const GM_DEFAULT = 1;

/** Encounter-rarity money multiplier; legendaries pay 10×. */
const RARITY_MULT: Record<string, number> = { Common: 1, Uncommon: 1.25, Rare: 1.5, VeryRare: 2, ExtremelyRare: 3 };
export function rarityMoneyMult(rarity?: string, legendary?: boolean): number {
  if (legendary) return 10;
  return RARITY_MULT[rarity ?? "Common"] ?? 1;
}

/** Wild-battle prize: (40 + level) × rand(1–1.5) × rarity/legendary × GM. No cap. */
export function wildPrize(level: number, rarityMult: number, gm = GM_DEFAULT): number {
  const r = 1 + Math.random() * 0.5; // 1.0 .. 1.5
  return Math.max(1, Math.round((40 + (level | 0)) * r * rarityMult * gm));
}

/** Kanto route trainer: random ₽400–800, scaling up with how far into Kanto they are
 *  (their strongest Pokémon's level: ~lv8 early → ~lv50 late). */
export function routeTrainerPrize(maxLevel: number): number {
  const lv = clamp(maxLevel | 0, 8, 50);
  const base = 400 + Math.round(((lv - 8) / 42) * 400); // 400 (early) → 800 (late)
  return clamp(base + rndInt(-40, 40), 400, 800);
}

/** Kanto gym leader / Elite Four member: random ₽1050–1200. */
export function leaderPrize(): number {
  return rndInt(1050, 1200);
}

/** Region money multiplier — later regions pay more (applied to ALL battle prizes). */
const REGION_MULT: Record<string, number> = { Kanto: 1, Johto: 1.1, Hoenn: 1.2, Sinnoh: 1.3, Unova: 1.4 };
export function regionMoneyMult(region?: string): number {
  return REGION_MULT[region ?? "Kanto"] ?? 1;
}
