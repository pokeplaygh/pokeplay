export const FROSTY_FLAG = "beatFrosty";

/** Story-boss battles: a leader NPC (e.g. Giovanni) who appears OUTSIDE his gym as a
 *  plot fight, with his own faithful team and NO badge gate. Giovanni is fought three
 *  times in Kanto (FireRed/LeafGreen): the Rocket Hideout and Silph Co. are story
 *  bosses here; the Viridian Gym is the real 8th-gym leader (see GYMS + GYM_PREREQ).
 *  Keyed by MAP NAME so the same NPC name resolves differently per location.
 *  On win we grant `reward`/`flag` — which is exactly what the NPC's presence
 *  condition keys off, so he vanishes (flees) on the next NPC re-spawn. */
export interface StoryBoss {
  npcName: string;
  team: { species: string; level: number; shiny?: boolean }[];
  reward?: string; // key item granted on win (Rocket Hideout → Silph Scope)
  flag?: string;   // story flag set on win (Silph Co → beatGiovanni)
  rewardMsg?: string;
  /** Event bosses IGNORE the fixed levels above and fight this many levels above the player's
   *  party average. The seasonal maps scale to whoever walks in (see eventmaps.ts), and a boss
   *  who did not would either wall a rookie out of the content or be free for a champion. */
  scaleToParty?: number;
}
export const STORY_BOSSES: Record<string, StoryBoss> = {
  // Rocket Hideout (Celadon Game Corner basement): Onix / Rhyhorn / Kangaskhan. Beat him
  // and he flees, leaving the Silph Scope. His presence condition = "NOT HasItem Silph Scope".
  "Rocket Hideout BF4": {
    npcName: "Giovanni",
    team: [{ species: "onix", level: 25 }, { species: "rhyhorn", level: 24 }, { species: "kangaskhan", level: 29 }],
    reward: "Silph Scope",
    rewardMsg: "Team Rocket's Boss fled and left behind the Silph Scope!",
  },
  // Silph Co. (Saffron): Nidorino / Kangaskhan / Rhyhorn / Nidoqueen. His presence
  // condition = "NOT beatGiovanni", so the win flag makes him flee the building.
  "Silph Co F1": {
    npcName: "Giovanni",
    team: [{ species: "nidorino", level: 31 }, { species: "kangaskhan", level: 31 }, { species: "rhyhorn", level: 32 }, { species: "nidoqueen", level: 33 }],
    flag: "beatGiovanni",
    rewardMsg: "Giovanni fled the Silph Co. building!",
  },
  // ★ FROSTY — the Christmas boss, and the reason Santa's shop was never open. Santa's own
  // dialogue has always said the fight happened ("Thank you for saving me!... That Frosty is never
  // up to anything good"), and the Frozen Workshop's map conditions have always carried the gate
  // (FrostyGym2016-2019) — there was simply no fight and nothing that read the flag. Now there is:
  // beat him and `beatFrosty` opens Santa (see eventtrade.ts + state.ts evalCondition).
  // He is an Ice team: all six level 80 and all shiny (owner, 2026-12-14). He used to scale to the
  // player's party, which put a level 99 team in front of anyone with a level 99 Pokémon.
  "Santas Frozen Workshop": {
    npcName: "Frosty",
    team: [{ species: "glalie", level: 80, shiny: true }, { species: "froslass", level: 80, shiny: true }, { species: "weavile", level: 80, shiny: true },
      { species: "abomasnow", level: 80, shiny: true }, { species: "avalugg", level: 80, shiny: true }, { species: "mamoswine", level: 80, shiny: true }],
    flag: FROSTY_FLAG,
    rewardMsg: "Frosty melted away — Santa is free! Go and find him.",
  },
};
