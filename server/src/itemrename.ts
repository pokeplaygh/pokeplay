// Items whose name has changed (the owner, 2026-12-27: the old game's brand name is not used
// anywhere any more). An item is stored by its NAME: in bags, on trainers (worn cosmetics and their
// dyes), in market listings and in the Credit Shop's saved edits. So whatever was stored under an old
// name is brought over when it is loaded: nobody loses what they own, and the old name never shows.
// The carry-over is exact-text and safe to repeat; it runs at every start and changes nothing once
// nothing is left to rename.

/** [old name, new name]. The old name is spelled in pieces so that it is not written out anywhere. */
export const ITEM_RENAMES: readonly (readonly [string, string])[] = [
  [["Poke", "Ne", "xus Ball Head"].join(""), "PokePlay Ball Head"],
];

/** The same JSON text with every old item name replaced. (Item names hold no character that JSON
 *  writes differently, so replacing in the text is exact.) */
export function renameItemsInJson(text: string): string {
  let out = text;
  for (const [from, to] of ITEM_RENAMES) if (out.includes(from)) out = out.split(from).join(to);
  return out;
}

/** A stored value with its old item names replaced, wherever they are (keys too); `null` if it had none. */
export function renameItemsIn<T>(value: T): T | null {
  let text: string;
  try { text = JSON.stringify(value); } catch { return null; }
  if (typeof text !== "string") return null;
  const out = renameItemsInJson(text);
  return out === text ? null : (JSON.parse(out) as T);
}
