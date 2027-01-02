// Show packs: a pack the admin puts in their OWN Collector Crypt Inbox to film the "open a gifted
// pack" flow without paying for one (the owner, 2026-12-31). It looks and opens like a real gift
// from the game, but it is the demo pull underneath: nothing is paid, nothing is minted, nothing is
// sent to Collector Crypt, and the card it shows is not the admin's. Only the admin can make one,
// only for themselves, and they are kept in memory: a restart clears them.
export interface ShowGift { at: string; machine: string; count: number; total: number }

// (objects with no prototype: a pack id is a client's string, and "constructor" must not be found)
const none = (): Record<string, number> => Object.create(null);
const waiting = new Map<string, Record<string, number>>();
const given = new Map<string, ShowGift[]>();

export function giveShowPack(wallet: string, id: string, machineName: string, price: number) {
  const mine = waiting.get(wallet) ?? none();
  mine[id] = Math.min(20, (mine[id] ?? 0) + 1);
  waiting.set(wallet, mine);
  const rows = given.get(wallet) ?? [];
  rows.unshift({ at: new Date().toISOString(), machine: machineName, count: 1, total: price });
  given.set(wallet, rows.slice(0, 20));
}

/** The show packs waiting for this wallet, by machine. */
export const showOwned = (wallet: string): Record<string, number> => Object.assign(none(), waiting.get(wallet));
export const showGifts = (wallet: string): ShowGift[] => given.get(wallet) ?? [];

/** Take one waiting show pack; false if there is none. */
export function takeShowPack(wallet: string, id: string): boolean {
  const mine = waiting.get(wallet);
  if (!mine?.[id]) return false;
  if (--mine[id] <= 0) delete mine[id];
  return true;
}
export function returnShowPack(wallet: string, id: string) {
  const mine = waiting.get(wallet) ?? none();
  mine[id] = (mine[id] ?? 0) + 1;
  waiting.set(wallet, mine);
}
