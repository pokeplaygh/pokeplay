// Fossil revival rules shared by client and server. Shards drop from wild battles and mining
// (server/src/wilddrops.ts); 100 of one → its fossil Pokémon, revived by the Fossils Expert at the
// Cinnabar Island Lab. The server does the reviving (server/src/fossils.ts).

/** Shard item name → the fossil Pokémon (dex key) it revives into. */
export const FOSSIL_REVIVE: Record<string, string> = {
  "Helix Shard": "omanyte",
  "Dome Shard": "kabuto",
  "Amber Shard": "aerodactyl",
  "Root Shard": "lileep",
  "Claw Shard": "anorith",
  "Skull Shard": "cranidos",
  "Armor Shard": "shieldon",
  "Cover Shard": "tirtouga",
  "Plume Shard": "archen",
  "Jaw Shard": "tyrunt",
  "Sail Shard": "amaura",
};
export const FOSSIL_SHARDS_NEEDED = 100; // shards required to revive one fossil
export const FOSSIL_LEVEL = 5;           // level the revived fossil arrives at
/** The story flag a first revival sets (the Archaeologist achievement reads it). */
export const FOSSIL_FLAG = "revivedFossil";
