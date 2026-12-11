// The starters Professor Oak offers, each with the signature move it arrives knowing. Shared so the
// server builds exactly what the client showed (server/src/starter.ts).
export interface StarterChoice { key: string; name: string; type: string; move: string }
export const KANTO_STARTERS: StarterChoice[] = [
  { key: "bulbasaur", name: "Bulbasaur", type: "Grass", move: "sludge" },
  { key: "charmander", name: "Charmander", type: "Fire", move: "crunch" },
  { key: "squirtle", name: "Squirtle", type: "Water", move: "icepunch" },
];
export const STARTER_LEVEL = 5;

/** What a brand-new trainer's bag holds. The client starts from this; the server uses the same
 *  list as its picture of a new account, so the two agree from the first save. */
export const NEW_TRAINER_BAG: Record<string, number> = { "Poke Ball": 10, "Great Ball": 5, "Potion": 5, "Old Rod": 1, "Old Pickaxe": 1 };
