// Clan Wars, as the ORIGINAL ran them (PPOBuddy's Clan Wars guide, and the Clause Expert's lines in
// the original's Clan Building):
//   · Saturday and Sunday: 17:00 UTC Under Used ("T1"), 17:50 UTC Over Used ("T2"), 40 minutes
//     each with 10 minutes between;
//   · Lv100, 30 seconds a turn, a full team of six that fits the format's ban list;
//   · only a clan's Leader, Generals and Warriors fight (shared clans.ts);
//   · every win is one point for the clan; the six best clans' fighters are paid 88 / 77 / 66 /
//     55 / 44 / 33 Clan War Tokens, every win pays its winner 8, the best win-loss record pays 25
//     and 200 Credits, a fighter needs a win for the clan's prize, and prizes go only to
//     those who are online when the tier ends.
//
// The owner's answers (2026-12-06): no Sinnoh Elite Four requirement; Credits are paid as
// "100 Credit Voucher" items (as in tournaments).
//
// Claude's, where the original cannot be followed or says nothing:
//   · the original had you walk into an arena and click another clan's player. Its arena maps ship
//     with no way in or out, so here a fighter joins the war (the Clan War Assistant, or the Clan
//     window) and is put against a waiting fighter of another clan, the one met least so far;
//   · the same two players meet at most three times in one war;
//   · clans level on points are split by fewer losses, then by who got there first;
//   · a match still going when the war ends counts if it finishes within the break.
import { CLAUSES_NOTE } from "./tournament";

export type WarTier = "t1" | "t2";
export const WAR_TIERS: WarTier[] = ["t1", "t2"];
export const WAR_NAME: Record<WarTier, string> = { t1: "Under Used", t2: "Over Used" };
/** The tournament format whose tier list a war uses. */
export const WAR_FORMAT: Record<WarTier, "uu" | "ou"> = { t1: "uu", t2: "ou" };
export const WAR_RULES: Record<WarTier, string> = {
  t1: "Under Used: its ban list of Pokémon and Mega Stones applies; Arena Trap, Shadow Tag, Drizzle and Drought do not work. Lv100, six Pokémon, 30 seconds a turn. " + CLAUSES_NOTE,
  t2: "Over Used: its ban list of Pokémon and Mega Stones applies; Arena Trap and Shadow Tag do not work. Lv100, six Pokémon, 30 seconds a turn. " + CLAUSES_NOTE,
};
/** Days of the week (UTC) with wars, and when each tier starts (minutes after midnight UTC). */
export const WAR_DAYS = [6, 0];
export const WAR_START_MIN: Record<WarTier, number> = { t1: 17 * 60, t2: 17 * 60 + 50 };
export const WAR_LENGTH_MS = 40 * 60_000;
/** After the end, matches still going have this long to finish and count. */
export const WAR_GRACE_MS = 9 * 60_000;
/** "A Clan War starts in 10 minutes." */
export const WAR_NOTICE_MS = 10 * 60_000;
export const WAR_TURN_MS = 30_000;
export const WAR_LEVEL = 100;
export const WAR_TEAM_SIZE = 6;
export const WAR_PAIR_MAX = 3;

export const WAR_TOKEN = "Clan War Token";
export const WAR_CLAN_PRIZES = [88, 77, 66, 55, 44, 33];
export const WAR_WIN_TOKENS = 8;
export const WAR_BEST_TOKENS = 25;
export const WAR_BEST_VOUCHERS = 2; // 200 Credits, as 100 Credit Vouchers

/** The next war to start at or after `now`. */
export function nextClanWar(now: number): { tier: WarTier; start: number } {
  const day0 = Math.floor(now / 86400_000) * 86400_000;
  for (let d = 0; d < 8; d++) {
    const day = day0 + d * 86400_000;
    if (!WAR_DAYS.includes(new Date(day).getUTCDay())) continue;
    for (const tier of WAR_TIERS) {
      const start = day + WAR_START_MIN[tier] * 60_000;
      if (start >= now) return { tier, start };
    }
  }
  return { tier: "t1", start: day0 + 8 * 86400_000 }; // unreachable: a weekend is never more than a week away
}

/** What the Clan window shows about Clan Wars. */
export interface WarView {
  /** A war that is on (or being wound up), or null. */
  live: {
    tier: WarTier; name: string; rules: string; end: number; over: boolean;
    /** In the pool, waiting for an opponent. */
    waiting: boolean;
    /** Why this player cannot fight, or null. */
    problem: string | null;
    me: { wins: number; losses: number } | null;
    standings: { clan: string; points: number; mine: boolean }[];
  } | null;
  next: { tier: WarTier; name: string; start: number };
  now: number;
}
