// Philanthropist Points: every way to earn them, in one place. The owner's rule (2026-12-08): each pays
// TWICE the original's (PPOBuddy's Philanthropist Points guide and the forum guide), so PP come in two
// times as fast as they did there. The original's figures are in the comments.
export const PP_MULT = 2;
/** Altar donations: the original paid 1 PP per $400, so here 1 PP per ₽200 (a full altar: 5,000 PP). */
export const PP_PER_POKEDOLLAR = PP_MULT / 400;
export const ppForDonation = (pokedollars: number) => Math.floor(Math.max(0, pokedollars) * PP_PER_POKEDOLLAR);
/** Honey 1,050 and Shiny Lure 1,400 in the original. */
export const PP_HONEY = 1050 * PP_MULT;
export const PP_LURE = 1400 * PP_MULT;
/** Drop Rate Blessing 500, World Blessing 350. */
export const PP_DROP_BLESSING = 500 * PP_MULT;
export const PP_WORLD_BLESSING = 350 * PP_MULT;
/** Portable PC 400. */
export const PP_PORTABLE_PC = 400 * PP_MULT;
/** Item Bomb 1,800 + 1 per player online; Enhanced 7,500 + 2 per player online. */
export const ppForBomb = (enhanced: boolean, online: number) => (enhanced ? 7500 + 2 * online : 1800 + online) * PP_MULT;
