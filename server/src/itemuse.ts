// Using up an item whose EFFECT the server applies: a GM Ticket, Honey, a Shiny Lure, a blessing,
// an Item Bomb, a Portable PC. The handlers for these used to apply the effect on the client's
// word alone, without ever looking for the item. So anyone could send the message in a loop and
// get permanent Gold Membership, +100% EXP for the whole server, or Philanthropist Points (which
// buy things in the PP Shop) and Item-Bomb presents for another account, for free.
//
// The server now needs to see the item go. The client removes it from its own bag and saves BEFORE
// it sends the message, so by then the stored bag no longer holds it. Two ways to see it:
//   1. the save just before dropped that item's count: that drop is a one-use CREDIT, good for a
//      few seconds;
//   2. failing that, the stored bag still holds one (no save went out): take it from there.
// A message with neither is refused.
//
// While the bag is still written by the client, a tampered one can write the item in and take it
// out again. That is the cutover's job to close. What this closes is the free, endless version.

export const USE_WINDOW_MS = 10_000;

type Bag = Record<string, number>;
const count = (bag: Bag | null | undefined, item: string): number => {
  const n = Number(bag?.[item]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

export class UseCredits {
  private credits = new Map<string, Map<string, { qty: number; at: number }>>();

  /** A save arrived: remember what left the bag in it. `watch` limits it to the items that matter. */
  noteSave(key: string, before: Bag | null | undefined, after: Bag | null | undefined, now: number, watch: (item: string) => boolean): void {
    if (!before || !after || typeof before !== "object" || typeof after !== "object") return;
    for (const item of Object.keys(before)) {
      if (!watch(item)) continue;
      const gone = count(before, item) - count(after, item);
      if (gone <= 0) continue;
      const mine = this.credits.get(key) ?? new Map<string, { qty: number; at: number }>();
      const cur = mine.get(item);
      const live = cur && now - cur.at <= USE_WINDOW_MS ? cur.qty : 0;
      mine.set(item, { qty: live + gone, at: now });
      this.credits.set(key, mine);
    }
  }

  /** Spend one credit for `item`, if a fresh one exists. */
  spend(key: string, item: string, now: number): boolean {
    const cur = this.credits.get(key)?.get(item);
    if (!cur || cur.qty < 1 || now - cur.at > USE_WINDOW_MS) return false;
    cur.qty -= 1;
    return true;
  }

  /** Is there a fresh credit for `item`? (Looks without spending it.) */
  has(key: string, item: string, now: number): boolean {
    const cur = this.credits.get(key)?.get(item);
    return !!cur && cur.qty >= 1 && now - cur.at <= USE_WINDOW_MS;
  }

  drop(key: string): void { this.credits.delete(key); }
}

/** Account for one `item` being used. Returns the new stored bag when it had to come out of the
 *  stored bag, `{}` when a credit covered it (the client's save already removed it), or null when
 *  the player has no such item to use. */
export function takeForUse(credits: UseCredits, key: string, stored: Bag | null | undefined, item: string, now: number): { bag?: Bag } | null {
  if (!item) return null;
  if (credits.spend(key, item, now)) return {};
  if (count(stored, item) < 1) return null;
  const bag = { ...(stored as Bag) };
  bag[item] = count(stored, item) - 1;
  if (bag[item] <= 0) delete bag[item];
  return { bag };
}

/** The first of `items` that can be used (see takeForUse), with what it took. */
export function takeAnyForUse(credits: UseCredits, key: string, stored: Bag | null | undefined, items: string[], now: number): { item: string; bag?: Bag } | null {
  for (const item of items) {
    const got = takeForUse(credits, key, stored, item, now);
    if (got) return { item, ...got };
  }
  return null;
}

// --- which items these are ---------------------------------------------------
export const BOOST_ITEM: Record<string, string> = { honey: "Honey", lure: "Shiny Lure" };
/** Blessing kind → the items that grant it. Each grants ONE stack. */
export const BLESSING_ITEMS: Record<string, string[]> = {
  drop: ["Drop Rate Blessing"],
  world: ["World Blessing", "Christmas Blessing", "Halloween Blessing"],
};
export const bombItem = (enhanced: boolean) => (enhanced ? "Item Bomb (Enhanced)" : "Item Bomb");
export const PORTABLE_PC = "Portable PC";
const GM_TICKET = /^\d+\s*(day|week|month|year)s?\s+GM Ticket/i;
const FIXED = new Set([...Object.values(BOOST_ITEM), ...Object.values(BLESSING_ITEMS).flat(), bombItem(false), bombItem(true), PORTABLE_PC]);
/** Is this an item whose use the server has to see? (What noteSave watches.) */
export const isServerUsed = (item: string): boolean => FIXED.has(item) || GM_TICKET.test(item);
