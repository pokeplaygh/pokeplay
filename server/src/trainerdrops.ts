// The key item a trainer hands over when beaten: the Silph Scope, the Secret Key, the Lift Key, a
// Champion's roaming-legendary ticket. The client used to add these to its own bag on a win, so a
// tampered one could simply take them. They gate the story (the Pokémon Tower, Blaine's gym, the
// Rocket lift, the roamers), so the server pays them now, on a win of a battle it ran itself.
//
// ⚠ Paid ONLY when the opponent is one the game's own data puts there (checkTrainer). Otherwise a
// client could name Giovanni, bring him a Lv1 Magikarp, and collect the Silph Scope for it.
import { STORY_BOSSES } from "@pn/shared";
import { checkTrainer, mapNamed, type FoeMon } from "./battlecheck.js";

/** By name: Scientist Chase guards the Secret Key (Pokémon Mansion) that opens Blaine's gym. */
const TRAINER_ITEM: Record<string, string> = { "Scientist Chase": "Secret Key" };
/** Leaders, by name. The Hoenn and Sinnoh Champions give the ticket that tracks their region's
 *  roamers, and the Viridian Gym's Giovanni drops the Silph Scope like his Hideout self. */
const LEADER_ITEM: Record<string, string> = { Wallace: "Eon Ticket", Cynthia: "Lunar Ticket", Giovanni: "Silph Scope" };
const KANTO_CHAMPION_ROOM = "Elite Four F5";
const POWER_TICKET = "Power Ticket";

/** What this trainer drops when beaten, or null: nothing, or not a fight the game offers. */
export function trainerKeyItem(mapName: string | undefined, at: { x: number; y: number } | undefined, name: string | undefined, foe: FoeMon[]): string | null {
  const m = mapName ? mapNamed(mapName) : null;
  const npc = m && at ? (m.npcs ?? []).find((n) => n.x === at.x && n.y === at.y) : undefined;
  if (!m || !npc || checkTrainer(mapName, at, name, foe).length) return null;
  const story = STORY_BOSSES[m.name];
  if (story?.npcName === npc.name) return story.reward ?? null;
  // The Kanto Champion gives the Power Ticket, the World Boss pass ("By beating the Kanto E4 you are
  // given a 'Power Ticket' (if you have already beaten them you will have to do it again to receive
  // this)", the Game Guide; worldboss.ts). By map: "Rival" is the Champion's name only there.
  if (npc.isGymLeader && m.name === KANTO_CHAMPION_ROOM) return POWER_TICKET;
  if (npc.isGymLeader) return LEADER_ITEM[npc.name ?? ""] ?? null;
  if (!npc.isTrainer) return null;
  return TRAINER_ITEM[npc.name ?? ""] ?? (npc.customFunction === "dropLiftKey" ? "Lift Key" : null);
}

/** A key item is held once: beating him again while you still have it pays nothing. */
export const owesKeyItem = (bag: Record<string, number>, item: string | null | undefined): item is string =>
  !!item && (bag[item] ?? 0) < 1;
