// Stable per-Pokémon id — STAGE 3f prerequisite.
//
// 3e tracked Pokémon by object identity, which doesn't survive the network: an
// intent like "use Rare Candy on THIS mon" must name a specific Pokémon by a stable
// id. Every owned Pokémon gets a `uid` — stamped on creation and back-filled onto
// pre-flip mons by an idempotent migration. The value is opaque; callers only rely
// on uniqueness + stability across saves/loads.

// Process-local monotonic counter so two uids minted in the same millisecond differ.
let _seq = 0;

/** Mint a fresh unique id. Server-side (Math.random/Date.now are fine here — the
 *  Workflow-script restriction doesn't apply to the game server). */
export function newUid(): string {
  _seq = (_seq + 1) >>> 0;
  return `${Date.now().toString(36)}-${_seq.toString(36)}-${Math.floor(Math.random() * 46656).toString(36)}`;
}

/** Assign a uid if the mon doesn't have one yet (idempotent). Returns the mon. */
export function ensureUid<T extends { uid?: string }>(mon: T): T {
  if (!mon.uid) mon.uid = newUid();
  return mon;
}

/** Back-fill uids across a list of mons (party / storage / itemBox.pokemon). Used by
 *  the one-time migration when an account's blob is first loaded server-authoritatively. */
export function ensureUids(mons: Array<{ uid?: string }>): void {
  for (const m of mons) ensureUid(m);
}
