/** The bag item backing each token currency (`Shop.currency` → item name). A token is an
 *  ordinary bag item, exactly like the Casino Token: `player.bag[item]` IS the balance.
 *  `pokedollar` (player.money) and `credit` (USD paid in SOL) aren't tokens and aren't here.
 *
 *  The last three have no faucet yet — they're listed so that wiring their shop is a single
 *  dispatch line once Battle Tower / clan wars / PvP land. */
export const CURRENCY_ITEM: Record<string, string> = {
  casinotoken: "Casino Token",
  elitetoken: "Elite Token",
  shinyorb: "Shiny Orb",
  towertoken: "Tower Token",
  clanwartoken: "Clan War Token",
  pvptoken: "PvP Token",
  // The seasonal currencies. Both items shipped in items.json with icons and no code behind
  // them — the rare wilds on a season's maps now pay them out (eventtrade.ts), which is exactly
  // what the Witch's and Santa's own dialogue always said happened.
  christmascoin: "Christmas Coin",
  // The original's event currencies: the Witch sells for Brains, the Summer Sailor for Seashells,
  // the Treat Exchanger for Anniversary Treats (server wilddrops.ts pays them out).
  brains: "Brains",
  seashell: "Seashell",
  anniversarytreat: "Anniversary Treat",
};
