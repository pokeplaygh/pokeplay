// What NPCs hand over: the story gifts (HMs and key items) and the tools the gurus sell or give.
// Shared, because the server decides and pays a gift and the client says the lines around it.

// Story gift NPCs (customFunction → the key item / HM they hand out once). Faithful to the
// original: the SS Anne captain gives Cut, Mr. Fuji gives the Poké Flute, Bill the SS Ticket, etc.
export const GIFT_NPCS: Record<string, string> = {
  npcCaptain: "HM01 - Cut",
  npcFlyHM: "HM02 - Fly",
  npcSurf: "HM03 - Surf",
  npcOaksAidHM05: "HM05 - Flash",
  npcBill: "SS Anne Ticket",
  npcMrFugi: "Poke Flute",
  npcSquirtbottle: "Squirtbottle",
};

/** Gifts with a Pokédex requirement. Oak's aide gives Flash only once you have caught ten different
 *  species (the original's FAQ: "To get Flash, catch ten different species of pokemon … and talk to
 *  Oak's Assistant"). */
export const GIFT_MIN_CAUGHT: Record<string, number> = { npcOaksAidHM05: 10 };

// The Fishing Gurus and the Mining Gurus.
//
// Six NPCs stand around Kanto with a customFunction each — `oldRod`, `goodRod`, `superRod`,
// `oldPickaxe`, `goodPickaxe`, `superPickaxe` — and the original never implemented any of them.
// They had their whole sales pitch written and would name a price, and then nothing happened: you
// could not buy the rod or the pickaxe they were offering. Every tool beyond the starter pair was
// therefore unobtainable, and with it every gate those tools open (the deeper fishing spots, the
// harder rocks, and the Steel/Master tiers crafted FROM them).
//
// The prices are the ones the NPCs quote in their own dialogue — nothing invented.
export interface ToolVendor {
  item: string;
  price: number;   // 0 = a gift, not a sale (the Old Pickaxe: its NPC never names a price)
  kind: "rod" | "pickaxe" | "bike";
}

export const TOOL_VENDORS: Record<string, ToolVendor> = {
  // Fishing Gurus — Fisherman's House 1 / 2 / 3.
  oldRod:       { item: "Old Rod",       price: 5_000,  kind: "rod" },
  goodRod:      { item: "Good Rod",      price: 12_000, kind: "rod" },
  superRod:     { item: "Super Rod",     price: 35_000, kind: "rod" },
  // Mining Gurus — Mt Moon Main / Turtle Cove / Cerulean Cave F4.
  oldPickaxe:   { item: "Old Pickaxe",   price: 0,      kind: "pickaxe" },
  goodPickaxe:  { item: "Good Pickaxe",  price: 12_000, kind: "pickaxe" },
  superPickaxe: { item: "Super Pickaxe", price: 35_000, kind: "pickaxe" },
  // The Bike Shop salesman (Kanto) — "Would you like to purchase a bike? Only $50,000."
  // ⚠ Mom already gives every trainer a Bike for free at the Route 1 gate, so in practice he will
  // tell you that you already have one. Wired faithfully to his own dialogue all the same.
  bikeShop:     { item: "Bike",          price: 50_000, kind: "bike" },
};

export const toolVendor = (fn?: string): ToolVendor | undefined => (fn ? TOOL_VENDORS[fn] : undefined);

/** Mom's Bike isn't an NPC interaction but a cutscene at the Route 1 gate, so it has its own id. */
export const MOM_BIKE_GIFT = "momBike";

/** What an NPC with this customFunction gives away for nothing, if anything: a story gift, or a
 *  guru's tool that has no price. Something with a price is a sale, not a gift. */
export function npcGift(fn?: string | null): string | undefined {
  if (!fn) return undefined;
  if (GIFT_NPCS[fn]) return GIFT_NPCS[fn];
  const tool = TOOL_VENDORS[fn];
  return tool && tool.price === 0 ? tool.item : undefined;
}
