// What the Philanthropist achievements count (the original's achievements file and its guide):
//   · Philanthropist I-IV: "Earn a total of 1,000 / 20,000 / 80,000 / 200,000 philanthropist points"
//     — a total, so spending them in the PP Shop takes nothing away;
//   · Generosity: "use a blessing, Item Bomb and top off an Altar (you have to do all three)".
// Both are the server's fields in a save (`ppEarned`, `deeds`): a client's save cannot write them.
export type Deed = "blessing" | "bomb" | "altar";
export const DEEDS: Deed[] = ["blessing", "bomb", "altar"];

/** Points earned in all. A save from before this was counted starts from what it still holds. */
export const ppEarnedOf = (save: unknown): number => {
  const s = (save ?? {}) as { ppEarned?: unknown; pp?: unknown };
  const n = typeof s.ppEarned === "number" ? s.ppEarned : typeof s.pp === "number" ? s.pp : 0;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
export const deedsOf = (save: unknown): Deed[] => {
  const d = (save as { deeds?: unknown } | null)?.deeds;
  return Array.isArray(d) ? DEEDS.filter((k) => d.includes(k)) : [];
};
