// Everything the website's Tournaments page shows, built from the game's own rules (shared
// tournament.ts) and ban lists (clauses.ts), so the page can never disagree with what the game
// enforces. Served at /leaderboard/tournament-rules (under /leaderboard because the live proxy
// already sends that path to the API).
import {
  TOUR_FORMATS, TOUR_FORMAT_BY_DAY, TOUR_NAME, TOUR_GUIDE, TOUR_TEAM_ALWAYS, TOUR_HOURS_UTC,
  TOUR_SIGNUP_MS, TOUR_MIN_PLAYERS, TOUR_MATCH_CAP_MS, TOUR_FIRST_TOKENS, TOUR_SECOND_TOKENS,
  TOUR_WIN_FIRST_ROUND, TOUR_WIN_LATER_ROUND, TOUR_PARTICIPATION, TOUR_PARTICIPATION_TURNS,
  TOUR_CREDIT_VOUCHER, TOUR_FIRST_VOUCHERS, TOUR_SECOND_VOUCHERS, TOUR_FIRST_ITEMS, TOUR_CHARMS,
  TOUR_MEGA_STONES, tourLevel, type TourFormat,
} from "@pn/shared";
import { banBook } from "./clauses.js";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const minus = (a: string[], b: string[]) => a.filter((x) => !b.includes(x));

let kept: unknown = null;

export function tournamentRules() {
  if (kept) return kept;
  const book = banBook();
  // Ubers has no ban list of its own: what it bans is exactly the global rules.
  const g = book.ubers;
  const global = { pokemon: g.pokemon, items: g.items, moves: g.moves, abilities: g.abilities };
  const formats = TOUR_FORMATS.map((f: TourFormat) => {
    const b = book[f];
    return {
      id: f,
      name: TOUR_NAME[f],
      icon: TOUR_GUIDE[f].icon,
      about: TOUR_GUIDE[f].about,
      team: TOUR_GUIDE[f].team,
      level: tourLevel(f),
      day: DAYS[TOUR_FORMAT_BY_DAY.indexOf(f)],
      // Only what this format adds on top of the global rules.
      bans: {
        pokemon: minus(b.pokemon, global.pokemon),
        items: minus(b.items, global.items),
        moves: minus(b.moves, global.moves),
        abilities: minus(b.abilities, global.abilities),
      },
      allowed: b.allowed,
      typeItems: b.typeItems,
    };
  });
  kept = {
    schedule: {
      hoursUtc: TOUR_HOURS_UTC,
      signupMinutes: TOUR_SIGNUP_MS / 60_000,
      minPlayers: TOUR_MIN_PLAYERS,
      matchCapMinutes: TOUR_MATCH_CAP_MS / 60_000,
    },
    always: TOUR_TEAM_ALWAYS,
    global,
    prizes: {
      first: { tokens: TOUR_FIRST_TOKENS, vouchers: TOUR_FIRST_VOUCHERS, voucher: TOUR_CREDIT_VOUCHER },
      second: { tokens: TOUR_SECOND_TOKENS, vouchers: TOUR_SECOND_VOUCHERS, voucher: TOUR_CREDIT_VOUCHER },
      winFirstRound: TOUR_WIN_FIRST_ROUND,
      winLaterRound: TOUR_WIN_LATER_ROUND,
      participation: TOUR_PARTICIPATION,
      participationTurns: TOUR_PARTICIPATION_TURNS,
      bonus: TOUR_FIRST_ITEMS.map((b) => ({ item: b.item, percent: Math.round(b.chance * 1000) / 10 })),
      charms: TOUR_CHARMS,
      megaStones: TOUR_MEGA_STONES,
      // (coinPouch, ₽3,000,000, until 2026-12-18: the Coin Pouch became a Collector Crypt pack.)
    },
    formats,
  };
  return kept;
}
