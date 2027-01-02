// Fossil shard system. Shards drop from wild battles and mining (rolled by the server:
// server/src/wilddrops.ts); 100 of a shard → its fossil Pokémon, revived by the "Fossils Expert"
// (npcPokemonLabScientist) at Cinnabar Island Lab. The server does the reviving too
// (server/src/fossils.ts); the rules live in @pn/shared.
export { FOSSIL_REVIVE, FOSSIL_SHARDS_NEEDED, FOSSIL_LEVEL } from "@pn/shared";
