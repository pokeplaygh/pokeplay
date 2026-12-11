// The Altars — the original's community money sink, and the ONLY source of Philanthropist Points.
//
// Recovered from the original's own binary: `pf.altarDonate` / `pf.altarStatus` / `call.altar`,
// `UIManager.AltarDonateMoney()` + `AltarTopOff()`, the `altar_window / altar_bar / altar_donate`
// textures (a donation window with a progress bar), and `AltarInstance { amount, usedBy, expiresAt,
// active }` — a shared pot that fills, is completed by someone, then runs for a while and expires.
// UIManager names three of them: experienceAltar, fishingAltar, miningAltar.
//
// And the game says where it is. Shopkeeper Jerry, on Two Island, still stands there saying:
//   "We're all out of stock for now. If you could donate some money..
//    ..to the altar in Vermilion City, a lot of us would be indebted."
//
// So: you donate ₽ into a shared pot. Fill it, and the whole server gets DOUBLE of something for an
// hour. You keep Philanthropist Points for having paid for it — which is the entire joke of the
// name, and why the PP Shop sells vanity (the Crown, the Gold Cape, the Money Glasses).

export type AltarKind = "exp" | "fishing" | "mining";

export interface AltarState {
  amount: number; // ₽ donated into the pot so far
  until: number;  // epoch ms the buff runs to (0 = not active)
}
export type Altars = Record<AltarKind, AltarState>;

/** ₽ to fill an altar. */
export const ALTAR_GOAL = 1_000_000;
/** How long the buff runs once it fills. A second fill EXTENDS this, never stacks. */
export const ALTAR_DURATION_MS = 60 * 60 * 1000;
/** ₽200 donated = 1 Philanthropist Point (twice the original's rate; shared pp.ts). */
export { PP_PER_POKEDOLLAR, ppForDonation as ppFor } from "@pn/shared";

export const ALTAR_KINDS: AltarKind[] = ["exp", "fishing", "mining"];

export const ALTAR_INFO: Record<AltarKind, { title: string; blurb: string; active: string }> = {
  exp: { title: "Altar of Experience", blurb: "Double EXP for every Pokémon, for everyone.", active: "Double EXP" },
  fishing: { title: "Altar of Fishing", blurb: "Double Fishing XP, for everyone.", active: "Double Fishing XP" },
  mining: { title: "Altar of Mining", blurb: "Double Mining XP, for everyone.", active: "Double Mining XP" },
};

export const emptyAltars = (): Altars => ({
  exp: { amount: 0, until: 0 }, fishing: { amount: 0, until: 0 }, mining: { amount: 0, until: 0 },
});

/** An active altar doubles its thing; an idle one changes nothing. */
export const altarMult = (a: AltarState | undefined, now = Date.now()): number =>
  (a && a.until > now ? 2 : 1);

/** ₽ still needed to fill it. */
export const altarRemaining = (a: AltarState) => Math.max(0, ALTAR_GOAL - Math.max(0, a.amount));

// --- WHERE IT IS ---------------------------------------------------------------------------
// The altar is not a person: it is the SHRINE, drawn into Vermilion City's map art all along. It
// sits in the wooded north-east corner (x59-65, y2-9), up a flight of steps, and you reach it by
// walking the narrow corridor between its platforms.
//
// The OFFERING BOX — the red chest with the gold trim — occupies TWO tiles' worth of art: its
// collision sits on (62,7), but it is drawn down across (62,8) as well.
//
// (62,8) was walkable, so a player could stand there — and because the trainer sprite is taller
// than one tile, it then covered the box completely: you were standing IN the offering box rather
// than in front of it. So (62,8) is now solid too. You stop on the step at (62,9), the box is fully
// in view above you, and you face it to give — which is what it should have looked like all along.
//
// This is why the original needed no altar NPC, and why Shopkeeper Jerry on Two Island can simply
// say "the altar in Vermilion City" and expect you to know what he means.
export const ALTAR_MAP = "Vermilion City";
const ALTAR_TILES: [number, number][] = [[62, 8], [62, 7]]; // the box: the tile you face, and the box itself

/** Is the player facing the offering box? */
export const isAltarTile = (map: string, x: number, y: number): boolean =>
  map === ALTAR_MAP && ALTAR_TILES.some(([ax, ay]) => ax === x && ay === y);
