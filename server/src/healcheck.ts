// Is this party heal one the game gives? The client heals itself in a handful of places and now
// tells the server each time (the "heal" intent). At the cutover the server will be the one that
// heals, so it has to know those places itself; until then this only REPORTS a heal it can't
// account for, as [healcheck], so false alarms show up on real play before anything is refused.
//
// The places: a map with a Nurse on it (walking into a Pokémon Center heals, and so does talking to
// her), the Battle Tower's arena (a free heal before and after every floor), a Portable PC within
// reach, the moment a Portable PC is set down, the trip home after losing a battle, and an admin's
// /heal.

export const TOWER_ARENA = "Battle Room";
/** How long after a lost battle the trip home may heal. The client fades out and loads a map first. */
export const WHITEOUT_WINDOW_MS = 30_000;
/** A Portable PC is used by facing it or standing on it; a little slack for a position still in flight. */
export const PC_REACH = 2;

export interface HealContext {
  mapName?: string;
  npcTypes: string[];                       // the NPCs on the map the server has the player on
  at?: { x: number; y: number };
  portablePcs: { x: number; y: number }[];  // live ones on that map
  placingPortablePc: boolean;               // their save just took a Portable PC out of the bag
  msSinceLoss?: number;                     // since a battle the server ran ended in a loss
  admin: boolean;
}

/** Why this heal is fine, or null if the server can't account for it. */
export function healReason(c: HealContext): string | null {
  if (c.npcTypes.some((t) => /nurse/i.test(t ?? ""))) return "nurse";
  if (c.mapName === TOWER_ARENA) return "tower";
  const at = c.at;
  if (at && c.portablePcs.some((pc) => Math.abs(pc.x - at.x) + Math.abs(pc.y - at.y) <= PC_REACH)) return "portable pc";
  if (c.placingPortablePc) return "placing a portable pc";
  if (c.msSinceLoss !== undefined && c.msSinceLoss >= 0 && c.msSinceLoss <= WHITEOUT_WINDOW_MS) return "whiteout";
  if (c.admin) return "admin";
  return null;
}
