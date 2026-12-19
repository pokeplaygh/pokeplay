// Fishing system. The rules (rods, speed, hook chance, XP, area gates) live in @pn/shared so the
// server can award Fishing XP from the same numbers; this file keeps what is only about drawing.
export {
  RODS, ROD_BY_NAME, ownsRod, rodUsable, bestUsableRod, fishingSpeedMs, hookChance, fishingXpForCatch,
  FISH_AREA_REQ, fishAreaRequirement, type Rod,
} from "@pn/shared";

// Vertical offset (px) for the rod overlay below the player's anchor, so the rod
// sits at the hands (the 64px rod sheet over the taller 64×80 body). Shared by the
// local player and remotes so everyone's rod lines up.
export const FISH_ROD_OY = 14;
