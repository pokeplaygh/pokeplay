// Tournaments, as the ORIGINAL had them (PPOBuddy's "Tournaments" guide and the original
// client's own strings).
//
//   · Two a day, at 02:00 and 20:00 UTC. Sign-up opens 30 minutes before.
//   · Single elimination: everyone is matched with a random other entrant, the winner goes on.
//   · A format for each weekday: Monday Little Cup, Tuesday Self Caught, Wednesday Ubers,
//     Thursday Over Used, Friday Monotype, Saturday Under Used, Sunday Rarely Used.
//   · Little Cup fights at Lv5; every other format at Lv100.
//   · Prizes: 1st 300 PvP Tokens, 400 credits and a small chance of one bonus item; 2nd 150 PvP Tokens and 100
//     credits. Winning your first round pays 35 tokens, each later round 25 (the final pays the
//     prizes instead); a free pass pays 25 in the first round and 10 after. Once a day, losing
//     your first match pays 25 if it lasted 10 turns.
//
// What the original does NOT tell us, so these are ours (the owner's answers, 2026-12-06):
//   · the tiers: the original's lists were on its forum, which is gone. Over Used, Under Used and
//     Rarely Used go by the standard Gen 7 competitive tiers our battle simulator ships with;
//   · credits are paid as Credit Vouchers (four 100 Credit Vouchers for 1st, one for 2nd);
//   · a tournament runs with two entrants, and the Lunar Ticket is not asked for.
// And these are Claude's, where nothing was recorded: you sign up from the Battle Queue window
// rather than by standing in the PvP Arena; Self Caught and Monotype ban the same Pokémon Over
// Used does; a team need not be six; a drawn match goes to whoever has more health left.
export type TourFormat = "littlecup" | "selfcaught" | "ubers" | "ou" | "monotype" | "uu" | "ru";

/** By UTC weekday, Sunday first (Date.getUTCDay). */
export const TOUR_FORMAT_BY_DAY: TourFormat[] = ["ru", "littlecup", "selfcaught", "ubers", "ou", "monotype", "uu"];
export const TOUR_FORMATS: TourFormat[] = ["littlecup", "selfcaught", "ubers", "ou", "monotype", "uu", "ru"];
export const TOUR_NAME: Record<TourFormat, string> = {
  littlecup: "Little Cup", selfcaught: "Self Caught", ubers: "Ubers", ou: "Over Used",
  monotype: "Monotype", uu: "Under Used", ru: "Rarely Used",
};
/** The clauses of every PvP format (the original's "global" ones; server clauses.ts), in a line. */
export const CLAUSES_NOTE = "In every format: no Baton Pass, Double Team, Minimize, Acupressure or one-hit KO moves; no Bright Powder, King's Rock, Quick Claw or Razor Fang; Sand Veil, Snow Cloak and Moody do not work; no Mega Rayquaza; one Pokémon per species; Sleep clause.";
/** What a format adds, where it has ban lists of its own. You are told which Pokémon, item or move it is when you sign up. */
const BANS = (name: string) => `The ${name} ban list of Pokémon and Mega Stones applies; Arena Trap and Shadow Tag do not work. `;
/** A tournament team is a full one (the owner, 2026-12-06: "for real players definitely 6"). */
export const TOUR_TEAM_SIZE = 6;
const SIX = "A full team of six Pokémon. ";
export const TOUR_RULES: Record<TourFormat, string> = {
  littlecup: SIX + "Only Pokémon that have not evolved yet and still can, less the Little Cup's banned ones. Everything fights at Lv5. No Dragon Rage, Sonic Boom, Sticky Web or Swagger. " + CLAUSES_NOTE,
  selfcaught: SIX + "Only Pokémon you caught yourself: nothing received in a trade. " + BANS("Over Used") + CLAUSES_NOTE,
  ubers: SIX + "No ban list. " + CLAUSES_NOTE,
  ou: SIX + BANS("Over Used") + CLAUSES_NOTE,
  monotype: SIX + "Every Pokémon on your team must share a type. " + BANS("Monotype") + CLAUSES_NOTE,
  uu: SIX + BANS("Under Used") + "Nor do Drizzle and Drought. " + CLAUSES_NOTE,
  ru: SIX + BANS("Rarely Used") + "Nor do Drizzle and Power Construct. No Aurora Veil. " + CLAUSES_NOTE,
};
export const tourLevel = (f: TourFormat): number => (f === "littlecup" ? 5 : 100);

/** The /rules window: each format in a sentence, its icon, and its team rules as a list. */
export const TOUR_GUIDE: Record<TourFormat, { icon: string; about: string; team: string[] }> = {
  littlecup: { icon: "🍼", about: "Baby Pokémon only. Everything fights at Lv5.",
    team: ["Only Pokémon that have not evolved yet, and still can", "Every Pokémon fights at Lv5"] },
  selfcaught: { icon: "🎣", about: "Over Used rules, with Pokémon you caught yourself.",
    team: ["Only Pokémon you caught yourself: nothing received in a trade", "Over Used's ban list applies"] },
  ubers: { icon: "👑", about: "Anything goes: legendaries welcome. Only the global rules apply.",
    team: ["No ban list of its own: legendaries and Megas allowed"] },
  ou: { icon: "⚔️", about: "The standard format: the strongest Pokémon and Megas are banned.",
    team: ["The Over Used ban list applies"] },
  monotype: { icon: "🎨", about: "Every Pokémon on your team must share one type.",
    team: ["Every Pokémon must share at least one type", "Over Used's ban list, plus a few more"] },
  uu: { icon: "🥈", about: "Under Used: the popular Pokémon are banned, so others shine.",
    team: ["The Under Used ban list applies"] },
  ru: { icon: "🥉", about: "Rarely Used: only the less common Pokémon may enter.",
    team: ["The Rarely Used ban list applies (the longest)"] },
};
/** Team rules for every format. */
export const TOUR_TEAM_ALWAYS = [
  "A full team of six Pokémon",
  "One Pokémon per species (forms count as the same species)",
  "Sleep clause: you can only put one of the foe's Pokémon to sleep at a time",
  "Your team's levels are set for the match: Lv100 (Lv5 in Little Cup)",
];
/** What the server sends the /rules window (server clauses.ts banBook). */
export interface TourBanBook { pokemon: string[]; items: string[]; moves: string[]; abilities: string[]; allowed: string[]; typeItems: { type: string; items: string[] }[] }

export const TOUR_HOURS_UTC = [2, 20]; // two a day since 2026-12-24 (the owner; it was three, with 12:00)
export const TOUR_SIGNUP_MS = 30 * 60_000;
export const TOUR_MIN_PLAYERS = 2;
/** The pause before each round's matches open (time to get out of whatever you are doing). */
export const TOUR_ROUND_PAUSE_MS = 30_000;
/** A match still going after this long is decided on health left, so the tournament can go on. */
export const TOUR_MATCH_CAP_MS = 30 * 60_000;

/** The next scheduled tournament that has not started yet at `now`. */
export function nextTournament(now: number): { start: number; format: TourFormat } {
  const d = new Date(now);
  for (let day = 0; day < 3; day++) {
    for (const h of TOUR_HOURS_UTC) {
      const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + day, h);
      if (start > now) return { start, format: TOUR_FORMAT_BY_DAY[new Date(start).getUTCDay()] };
    }
  }
  throw new Error("no tournament found"); // unreachable: there are two every day
}

// --- prizes -------------------------------------------------------------------------------
export const TOUR_FIRST_TOKENS = 300;
export const TOUR_SECOND_TOKENS = 150;
export const TOUR_WIN_FIRST_ROUND = 35;
export const TOUR_WIN_LATER_ROUND = 25;
export const TOUR_PARTICIPATION = 25;
export const TOUR_PARTICIPATION_TURNS = 10;
/** Credits are paid as these: 400 for 1st, 100 for 2nd. */
export const TOUR_CREDIT_VOUCHER = "100 Credit Voucher";
export const TOUR_FIRST_VOUCHERS = 4;
export const TOUR_SECOND_VOUCHERS = 1;
export const TOUR_MEGA_STONES = ["Blazikenite", "Blastoisinite", "Charizardite Y", "Charizardite X", "Sceptilite", "Swampertite", "Venusaurite"];
/** A Collector Crypt pack (the owner, 2026-12-18: it replaced the ₽3,000,000 Coin Pouch, at the same
 *  5%). It is not a bag item: the server records it as owed (packprizes.ts) and the admin gifts the
 *  pack by hand from the Dev Panel, because a pack is paid in USDC by a wallet that signs it. */
export const TOUR_PACK = "Collector Crypt Pack";
export const TOUR_CHARMS = ["Hunter Charm", "Rare Charm", "Greed Charm", "Growth Charm"];
/** 1st place's rare bonus prize: at most ONE, and usually none (1 win in 10 gets one). Every item
 *  here is tradeable (checked by the tests). The Growth Charm's only source is this. */
export const TOUR_CHARM_CHANCE = 0.02;
export const TOUR_MEGA_CHANCE = 0.03;
export const TOUR_PACK_CHANCE = 0.05;
export const TOUR_BONUS_CHANCE = TOUR_CHARM_CHANCE + TOUR_MEGA_CHANCE + TOUR_PACK_CHANCE;
/** The bonus prize kinds, for showing the odds. */
export const TOUR_FIRST_ITEMS: { item: string; chance: number }[] = [
  { item: TOUR_PACK, chance: TOUR_PACK_CHANCE },
  { item: "Mega Stone", chance: TOUR_MEGA_CHANCE },
  { item: "Charm", chance: TOUR_CHARM_CHANCE },
];
/** One roll: a Charm, a Mega Stone, a Collector Crypt pack, or (most of the time) nothing. */
export function tourFirstItem(rnd: () => number = Math.random): { item: string; qty: number } | null {
  const r = rnd();
  if (r < TOUR_CHARM_CHANCE) return { item: TOUR_CHARMS[Math.floor(rnd() * TOUR_CHARMS.length)], qty: 1 };
  if (r < TOUR_CHARM_CHANCE + TOUR_MEGA_CHANCE) return { item: TOUR_MEGA_STONES[Math.floor(rnd() * TOUR_MEGA_STONES.length)], qty: 1 };
  if (r < TOUR_BONUS_CHANCE) return { item: TOUR_PACK, qty: 1 };
  return null;
}
/** How a bonus prize is named to players. */
export function tourBonusName(p: { item: string; qty: number }): string {
  if (p.item === TOUR_PACK) return "a Collector Crypt pack";
  if (TOUR_MEGA_STONES.includes(p.item)) return `the Mega Stone ${p.item}`;
  return `a ${p.item}`;
}

/** What the Battle Queue window is told about tournaments. */
export interface TourView {
  phase: "idle" | "signup" | "running";
  format: TourFormat; name: string; rules: string; level: number;
  start: number;      // when it starts (or started)
  entrants: number;   // signed up, or still in it
  entered: boolean;   // this player is signed up / still in it
  round: number;      // 0 until it starts
  now?: number;       // the server's clock when this was made: countdowns go by it, not by the player's PC
}
