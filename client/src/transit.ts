import { ROCK_ENTRY, SINNOH_UNDERGROUND_MINING_LEVEL } from "@pn/shared";
import { hasFlag, miningLevel } from "./state";

// Two more NPCs the original wrote and never wired: the Lift Service and the Underground Man.

// --- The Mt Chimney lift ------------------------------------------------------------------
// Two "Lift Service" NPCs, one at the foot of the mountain and one at the top, each offering the
// trip to the other ("Would you like to go up to Mt Chimney?" / "…to Route 112?"). Neither did
// anything. A plain two-way ride — no fare is ever mentioned, so there isn't one.
export interface LiftStop { to: string; arrive: [number, number]; }
export const LIFTS: Record<string, LiftStop> = {
  "Route 112": { to: "Mt Chimney", arrive: [19, 24] }, // beside the lift NPC at the top
  "Mt Chimney": { to: "Route 112", arrive: [38, 42] }, // beside the lift NPC at the bottom
};
export const isLiftNpc = (fn?: string) => fn === "npcLiftService";
export const liftFrom = (map: string): LiftStop | undefined => LIFTS[map];

// --- The Sinnoh Underground ---------------------------------------------------------------
// Ten "Underground Man" NPCs — five above ground, five below — every one of them saying nothing
// but "Hello there." and doing nothing at all.
//
// They matter more than they look. The five Sinnoh Underground maps have NO exits to the surface:
// walk the whole world and you cannot reach one. These men ARE the way in, and the way out. The
// original's UI even kept the method for it — `UIManager.ShowUndergroundChoices(int)` — so it was
// a CHOICE, a menu, not a fixed staircase.
//
// A menu is also the only design that works: the five underground sections are islands (only
// Middle Left and Middle Right connect to each other), so a one-way stair into Top Right would
// seal a player in with no way back. Talk to any Underground Man and he offers you the other side
// of the world: from above, the five places to dig down to; from below, the five places to
// surface. Nobody can get stranded.
//
// Landing tiles are the tile you'd stand on to talk to that stop's OWN Underground Man (taken from
// his facing), each verified walkable against the map's collision1.
export interface UndergroundStop {
  map: string;
  label: string;
  arrive: [number, number];
  below: boolean;   // true = a Sinnoh Underground section, false = a surface town
  needE4?: boolean; // ⚠ this surface stop is Sinnoh-Champion content — see below
}
export const UNDERGROUND_STOPS: UndergroundStop[] = [
  // Surface — where you can come up.
  { map: "Oreburgh City", label: "Oreburgh City", arrive: [42, 48], below: false },
  { map: "Celestic Town", label: "Celestic Town", arrive: [20, 21], below: false },
  { map: "Sunnyshore City", label: "Sunnyshore City", arrive: [62, 55], below: false },
  // ⚠ These two are Sinnoh-CHAMPION content: the ferry only sails to them once you have beaten the
  // Sinnoh Elite Four, and charges ₽50,000. Left open, the tunnels would be a free back door
  // straight out of Oreburgh — a player could stand in the Battle Zone before their first badge.
  // The tunnel honours the same gate the boat does.
  { map: "Fight Area", label: "Fight Area (Battle Zone)", arrive: [54, 13], below: false, needE4: true },
  { map: "Full Moon Island", label: "Full Moon Island", arrive: [20, 14], below: false, needE4: true },
  // Below — the five sections. Middle Left and Middle Right are joined by real exits; the rest
  // stand alone, which is exactly why the way out has to be this menu.
  { map: "Sinnoh Underground Top Left", label: "Underground — Top Left", arrive: ROCK_ENTRY["Sinnoh Underground Top Left"], below: true },
  { map: "Sinnoh Underground Top Right", label: "Underground — Top Right", arrive: ROCK_ENTRY["Sinnoh Underground Top Right"], below: true },
  { map: "Sinnoh Underground Middle Left", label: "Underground — Middle", arrive: ROCK_ENTRY["Sinnoh Underground Middle Left"], below: true },
  { map: "Sinnoh Underground Bottom Left", label: "Underground — Bottom Left", arrive: ROCK_ENTRY["Sinnoh Underground Bottom Left"], below: true },
  { map: "Sinnoh Underground Bottom Right", label: "Underground — Bottom Right", arrive: ROCK_ENTRY["Sinnoh Underground Bottom Right"], below: true },
];

export const isUndergroundNpc = (fn?: string) => fn === "npcUndergroundMan";

/** Where this Underground Man can take you: the OTHER side. Below ground he offers the surface;
 *  above ground he offers the tunnels. Never the side you are already standing on. */
export function undergroundDestinations(fromMap: string): UndergroundStop[] {
  const here = UNDERGROUND_STOPS.find((s) => s.map === fromMap);
  if (!here) return [];
  return UNDERGROUND_STOPS.filter((s) => s.below !== here.below);
}

/** Why a stop is shut — undefined once it is not. Locked stops are still SHOWN, with the reason,
 *  so the tunnels stay legible instead of quietly hiding half the map. */
export const undergroundBlockedReason = (s: UndergroundStop) =>
  (window as any).PP_RANK === "admin" ? undefined : s.below && miningLevel() < SINNOH_UNDERGROUND_MINING_LEVEL ? `Needs Mining Lv${SINNOH_UNDERGROUND_MINING_LEVEL}`
    : s.needE4 && !hasFlag("beatSinnohE4") ? "Beat the Sinnoh Elite Four" : undefined;
