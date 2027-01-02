// NPC gifts, server-side: the HMs, the Poké Flute, the SS Anne Ticket, the Squirtbottle, the Old
// Pickaxe, and Mom's Bike. The client used to add these to its own bag after the NPC's dialogue, so
// a tampered one could hand itself Surf and Fly on the first route. The server gives them now.
//
// What is checked: the gift exists, the player's map (as the server tracks it) really has an NPC
// who gives it, and the player doesn't hold one already. NOT checked yet: that the player is
// standing next to that NPC, or has met the story conditions that make the NPC appear.
import { MOM_BIKE_GIFT, npcGift, GIFT_MIN_CAUGHT } from "@pn/shared";
import { mapNumbered } from "./battlecheck.js";

/** The item this gift hands over, or why not. `mapNumber` is the map the server has the player on. */
export function giftFor(giftId: string, mapNumber: number | undefined, bag: Record<string, number>, caught = 0): { item: string } | { error: string } {
  let item: string | undefined;
  if (giftId === MOM_BIKE_GIFT) item = "Bike"; // a cutscene, not an NPC you talk to: no map to match
  else {
    item = npcGift(giftId);
    const here = mapNumber === undefined ? null : mapNumbered(mapNumber);
    if (!item || !(here?.npcs ?? []).some((n) => n.customFunction === giftId)) return { error: "There's nobody here to give you that." };
  }
  if ((bag[item] ?? 0) > 0) return { error: `You already have the ${item}.` };
  const need = GIFT_MIN_CAUGHT[giftId] ?? 0;
  if (caught < need) return { error: `Come back when you have caught ${need} different species (you have ${caught}).` };
  return { item };
}
