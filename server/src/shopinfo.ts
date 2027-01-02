// Everything the website's Shops page shows: every shop in the game, where it is, what it takes,
// how you earn that, and what it sells right now. Built from the same sources the game charges by:
//   · ₽ prices from economy.ts SHOP_PRICES (the server refuses any mart sale not priced there),
//   · token and event shops through eventcfg.ts shopItems (an admin's edit wins over shops.json),
//   · the Credit Shop through creditcfg.ts creditShop (the admins' tabs and prices).
// Served at /leaderboard/shops (under /leaderboard because the live proxy already sends that path
// to the API). Kept for a minute, so an admin's edit shows up on the site soon after.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CURRENCY_ITEM, creditCost } from "@pn/shared";
import { SHOP_PRICES, GEM_SELL_PRICES } from "./economy.js";
import { shopItems } from "./eventcfg.js";
import { creditShop, EVENT_CAT } from "./creditcfg.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/data");
const read = <T>(f: string, fallback: T): T => {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8")) as T; } catch { return fallback; }
};

interface RawShop { id: string; currency: string; items: { name: string; cost: number; type: string; category?: string; description?: string; season?: string }[] }

export interface ShopRow { name: string; price: number; kind: "item" | "pokemon"; icon?: string; sprite?: string; desc?: string }
export interface ShopCard {
  id: string; name: string; where: string; currency: string; earn: string;
  rows: ShopRow[];
  /** The Credit Shop only: its tabs. */
  tabs?: { id: string; label: string; rows: ShopRow[] }[];
  /** "buys": the shop pays you (the Mining Vendor). */
  buys?: boolean;
}
export interface ShopGroup { id: string; title: string; blurb: string; shops: ShopCard[] }

let icons: Set<string> | null = null;
const row = (name: string, price: number, kind: string, desc?: string): ShopRow => {
  icons ??= new Set(read<string[]>("item-icons.json", []));
  const r: ShopRow = { name, price, kind: kind === "pokemon" ? "pokemon" : "item" };
  // Sprite files are the name in lower case with spaces and punctuation dropped ("Tapu Lele" →
  // tapulele, "Type: Null" → typenull), which shopSpeciesKey gets wrong for two-word names.
  if (r.kind === "pokemon") r.sprite = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  else if (icons.has(name)) r.icon = name;
  if (desc) r.desc = desc;
  return r;
};

/** A ₽ shop: shops.json's stock, priced (and limited to) what the server will actually sell. */
function pokedollarRows(raw: RawShop | undefined): ShopRow[] {
  return (raw?.items ?? [])
    .filter((i) => Object.prototype.hasOwnProperty.call(SHOP_PRICES, i.name))
    .map((i) => row(i.name, SHOP_PRICES[i.name], i.type));
}
const priced = (names: string[]) => names.filter((n) => SHOP_PRICES[n] != null).map((n) => row(n, SHOP_PRICES[n], "item"));

/** A token or event shop, as it sells right now. */
const tokenRows = (id: string): ShopRow[] => shopItems(id).map((i) => row(i.name, i.cost, i.type));

const coin = (key: string) => CURRENCY_ITEM[key] ?? key;

const SEASON_NAME: Record<string, string> = {
  christmas: "Christmas", halloween: "Halloween", easter: "Easter", summer: "Summer", anniversary: "Anniversary",
};

let kept: { at: number; body: unknown } | null = null;
const KEEP_MS = 60_000;

export function shopsInfo(now = Date.now()) {
  if (kept && now - kept.at < KEEP_MS) return kept.body;
  const raw = read<RawShop[]>("shops.json", []);
  const byId = (id: string) => raw.find((s) => s.id === id);

  const marts: ShopGroup = {
    id: "marts", title: "Poké Marts", blurb: "Everyday supplies, paid for with Pokédollars (₽).",
    shops: [
      { id: "pokemart", name: "Poké Mart", where: "Every town's Poké Mart", currency: "₽", earn: "Battles, gym wins and selling items", rows: pokedollarRows(byId("pokemart")) },
      { id: "vermilionPokemart", name: "Vermilion City Poké Mart", where: "Vermilion City", currency: "₽", earn: "Battles, gym wins and selling items", rows: pokedollarRows(byId("vermilionPokemart")) },
      { id: "celadonF2", name: "Celadon Dept. Store 2F", where: "Celadon City", currency: "₽", earn: "Battles, gym wins and selling items", rows: pokedollarRows(byId("celadonF2")) },
      { id: "celadonF3", name: "Celadon Dept. Store 3F", where: "Celadon City: vitamins", currency: "₽", earn: "Battles, gym wins and selling items", rows: pokedollarRows(byId("celadonF3")) },
      { id: "celadonF4", name: "Celadon Dept. Store 4F", where: "Celadon City: TMs", currency: "₽", earn: "Battles, gym wins and selling items", rows: pokedollarRows(byId("celadonF4")) },
    ],
  };

  const sellers: ShopGroup = {
    id: "sellers", title: "Specialist sellers", blurb: "People around the world who sell one kind of thing, or buy it from you.",
    shops: [
      { id: "fishing", name: "Fishing Gurus", where: "The Fisherman's Houses", currency: "₽", earn: "", rows: priced(["Old Rod", "Good Rod", "Super Rod"]) },
      { id: "mining", name: "Mining Gurus", where: "Mt Moon, Turtle Cove and Cerulean Cave F4 (the Old Pickaxe is free)", currency: "₽", earn: "", rows: priced(["Good Pickaxe", "Super Pickaxe"]) },
      { id: "bike", name: "Bike Shop", where: "Kanto", currency: "₽", earn: "", rows: priced(["Bike"]) },
      { id: "altering", name: "Ticket Seller", where: "Route 103: the Altering Cave Ticket lasts 24 hours from when you use it", currency: "₽", earn: "", rows: priced(["Altering Cave Ticket"]) },
      { id: "gems", name: "Mining Vendor", where: "Buys the gemstones you mine", currency: "₽", earn: "", buys: true,
        rows: Object.entries(GEM_SELL_PRICES).sort((a, b) => a[1] - b[1]).map(([n, p]) => row(n, p, "item")) },
    ],
  };

  const tok = (id: string, name: string, where: string, cur: string, earn: string): ShopCard =>
    ({ id, name, where, currency: coin(cur), earn, rows: tokenRows(id) });

  const tokens: ShopGroup = {
    id: "tokens", title: "Token shops", blurb: "Each one takes its own currency, earned by playing a part of the game.",
    shops: [
      tok("pvpPrizeShop", "PvP Prizes", "Prize Exchanger, PVP Center", "pvptoken", "Ranked matches, tournaments and the daily Ranked payout"),
      tok("battleTowerPrizeShop", "Battle Tower Prizes", "Prize Exchanger, Kanto Battle Tower", "towertoken", "Winning Battle Tower battles"),
      tok("clanWarsShop", "Clan War Prizes", "Prize Exchanger, Clan Building and Clan War Center", "clanwartoken", "Clan Wars"),
      tok("eliteShop", "Elite Shop", "Lance, at Indigo Plateau and Blackthorn City", "elitetoken", "Defeating Elite Pokémon"),
      tok("shinyMerchantShop", "Shiny Merchant", "Indigo Plateau and the Fight Area", "shinyorb", "Catching shiny Pokémon"),
      tok("casinoPrizeShop", "Prize Corner", "Celadon Game Corner", "casinotoken", "The Game Corner's slot machines"),
      { ...tok("ppShop", "Philanthropist Point Exchange", "PP Exchanger, Silph Co. 1F", "pp", "Donating at altars, Honey, Shiny Lures and blessings"), currency: "Philanthropist Points" },
    ],
  };

  const events: ShopGroup = {
    id: "events", title: "Event shops", blurb: "Open while their event runs. Their currency drops during that event.",
    shops: [
      tok("christmasShop", "Santa's Christmas Shop", "Santa, Christmas Town (Christmas event)", "christmascoin", "Rare wild Pokémon on the Christmas maps"),
      tok("witchShop", "The Witch's Exchange", "The Witch (Halloween event)", "brains", "Rare wild Pokémon on the Halloween maps"),
      tok("summerShop", "The Summer Sailor", "The Summer Sailor (Summer event)", "seashell", "Rare wild Pokémon on the Summer maps"),
      tok("anniversaryShop", "Treat Exchanger", "Vermilion City (Anniversary event)", "anniversarytreat", "Battles, mining, chests and more during the Anniversary"),
    ],
  };

  // The Credit Shop: its own tabs, plus each event's items (sold only while that event runs).
  const cs0 = creditShop();
  const cs = { ...cs0, items: cs0.items.filter((i) => !(i.until != null && i.until <= now) && i.left !== 0) }; // not what has ended or sold out
  const crow = (i: { name: string; cost: number; type: string; description?: string }) => row(i.name, creditCost(i.cost), i.type, i.description);
  const tabs = cs.cats.map((c) => ({ id: c.id, label: c.label, rows: cs.items.filter((i) => i.category === c.id).map(crow) })).filter((t) => t.rows.length);
  const seasons = [...new Set(cs.items.filter((i) => i.category === EVENT_CAT && i.season).map((i) => i.season!))];
  for (const s of seasons) {
    tabs.push({ id: `event-${s}`, label: `${SEASON_NAME[s] ?? s} event`, rows: cs.items.filter((i) => i.category === EVENT_CAT && i.season === s).map(crow) });
  }
  const credit: ShopGroup = {
    id: "credits", title: "Credit Shop", blurb: "PokePlay's premium shop, open from the in-game menu anywhere. Event tabs appear only while that event runs.",
    shops: [{ id: "creditShop", name: "Credit Shop", where: "In-game menu, anywhere", currency: "Credits", earn: "", rows: [], tabs }],
  };

  const body = { groups: [marts, tokens, events, credit, sellers] };
  kept = { at: now, body };
  return body;
}
