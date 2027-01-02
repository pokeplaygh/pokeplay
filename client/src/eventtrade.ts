// The seasonal token economy — the Witch's secret ingredient and Santa's Christmas Coins.
//
// ★ WHAT THE ORIGINAL LEFT US. Two NPCs with dialogue and no code behind either of them, and
// the dialogue IS the specification:
//
//   The Witch (Haunted Forest) — "I'm running low on some... erm... ingredients. Would you mind
//   helping a lady out? If you defeat or catch the pokemon around here they'll have a chance to
//   drop my secret ingredient. Bring enough of these to me and I'll exchange them for some rewards."
//
//   Santa (Santa's Workshop) — "Thank you for saving me! ... as a reward for saving me you can have
//   a look at my Christmas Shop. All the pokemon around here will drop Christmas Coins, why don't
//   you have a look for some?"
//
// So both are the same machine: a wild Pokémon on the season's maps drops a token, and the season's
// NPC sells for it. That is exactly a token shop (Casino Tokens, Elite Tokens…), so they ARE token
// shops — `player.bag[token]` is the balance, and showTokenShop() already serves any of them.
//
// ★ THE ITEMS WERE ALREADY THERE. "Halloween Candy" and "Christmas Coin" both sit in items.json with
// icons and ZERO code references — nothing in the game granted or spent either of them. So do the 96
// seasonal cosmetics behind them (mounts, costumes, hats, the yearly Presents). They are unspent
// because THIS is what they were for.
//
// ★ WHICH POKEMON PAY. The rare ones: Rare, Very Rare and Extremely Rare wilds drop the token, on
// kill OR catch, exactly as the Witch says (user's call, 2026-07-12). Commons pay nothing — the
// ingredient is meant to be hunted. The amount scales with the tier, the same shape as the Elite
// Token payout (ELITE_TOKENS_BY_RARITY in pokedata.ts).
import type { Season } from "./season";

// --- the two shops ---------------------------------------------------------------
/** Santa is locked until you beat Frosty. The map data has always had the gate — the Frozen
 *  Workshop's `FrostyGym` map conditions — it just had nothing to read it (state.ts hard-coded
 *  them `false`). Frosty is a STORY_BOSS whose win flag is this. */
import { FROSTY_FLAG } from "@pn/shared";
export { FROSTY_FLAG };

export const WITCH_SHOP = "witchShop";
export const CHRISTMAS_SHOP = "christmasShop";

/** ⚠ There are TWO Witches, and only ONE of them trades. The Corn Maze witch is the signpost —
 *  "if you can make it through this maze you'll come across ANOTHER witch. She's in a bit of
 *  trouble, so why don't you find her and help her out?" — and the one she is pointing at, in the
 *  Haunted Forest, is the one who wants the ingredients. Matching on the name alone would put the
 *  exchange on both and throw away the little quest the original wrote. */
const WITCH_TRADER_MAP = "Haunted Forest 1";
export const isWitchTrader = (map: string, npcName?: string) =>
  map === WITCH_TRADER_MAP && (npcName ?? "").trim() === "Witch";

export const isChristmasTrader = (fn?: string | null) => fn === "npcChristmasTrader";
