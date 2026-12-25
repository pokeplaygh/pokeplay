// The Battle Queue, stage 2 (Ranked) — run with: npx tsx src/pvprank.test.ts
import { PVP_PAIR_DAILY, PVP_START_RATING, pvpTeamProblem, eloDelta, pvpDailyTokens, pvpTier, pvpWeek, rankedResult, rankedTokens, settlePvp, type PvpRecord } from "@pn/shared";
import { board, dailyPayout, mayMeet, msToNextPayout, noteMet, payoutDay, recordOf, resetMet } from "./pvprank.js";
import { joinQueue, matchOf, queuedIn, resetPvp, setPairRule } from "./pvp.js";
import type { SrvMon } from "./progression.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const MON = Date.UTC(2026, 11, 7, 2, 0, 0); // Monday 2026-12-07 02:00 UTC
const rec = (o: Partial<PvpRecord> = {}): PvpRecord => ({ rating: 1000, played: 0, wins: 0, losses: 0, week: pvpWeek(MON), weekPlayed: 0, ...o });

// Tiers
{
  ok(pvpTier(2000, 9).name === "Unranked", "no tier before ten matches, whatever the rating");
  ok(pvpTier(1099, 10).name === "Unranked" && pvpTier(1100, 10).name === "Bronze 1", "Bronze starts at 1100, at step 1");
  ok(pvpTier(1167, 10).name === "Bronze 2" && pvpTier(1234, 10).name === "Bronze 3" && pvpTier(1299, 10).name === "Bronze 3", "and climbs to step 3");
  ok(pvpTier(1300, 10).name === "Silver 1" && pvpTier(1500, 10).name === "Gold 1" && pvpTier(1699, 10).name === "Gold 3", "Silver 1300, Gold 1500");
  ok(pvpTier(1700, 10).name === "Master" && pvpTier(2400, 50).family === "Master", "Master from 1700");
}

// Rating
{
  ok(eloDelta(1000, 1000) === 16, "even players: 16 points");
  ok(eloDelta(1400, 1000) < 5 && eloDelta(1000, 1400) > 27, "beating a weaker player earns little, a stronger one a lot");
  const r = rankedResult(rec(), rec(), 0, 12);
  ok(r.records[0].rating === 1016 && r.records[1].rating === 984 && r.delta[0] === 16 && r.delta[1] === -16, "the winner takes what the loser gives");
  ok(r.records[0].wins === 1 && r.records[1].losses === 1 && r.records.every((x) => x.played === 1 && x.weekPlayed === 1), "the counts move");
  const d = rankedResult(rec({ rating: 1200 }), rec(), null, 30);
  ok(d.records[0].rating === 1200 && d.delta[0] === 0 && d.tokens[0] === 0 && d.records[0].played === 1, "a draw moves nothing but the count");
}

// Tokens: the original's tables
{
  ok(rankedTokens("Unranked", true, 3) === 5 && rankedTokens("Bronze", true, 3) === 6 && rankedTokens("Silver", true, 3) === 9 && rankedTokens("Gold", true, 3) === 13 && rankedTokens("Master", true, 3) === 18, "a win, by tier");
  ok(rankedTokens("Gold", false, 9) === 0 && rankedTokens("Gold", false, 10) === 4 && rankedTokens("Master", false, 10) === 5 && rankedTokens("Unranked", false, 15) === 0, "a loss pays only from ten turns");
  ok(rankedTokens("Bronze", true, 20) === 7 && rankedTokens("Bronze", true, 40) === 8 && rankedTokens("Bronze", false, 40) === 3, "one more from 20 turns, two from 40, win or lose");
  const r = rankedResult(rec({ rating: 1510, played: 30 }), rec({ rating: 1320, played: 30 }), 1, 12);
  ok(r.tokens[1] === 9 && r.tokens[0] === 4, "each is paid by their own tier going in");
  ok(pvpDailyTokens(1) === 54 && pvpDailyTokens(2) === 49 && pvpDailyTokens(10) === 30 && pvpDailyTokens(11) === 25 && pvpDailyTokens(25) === 25 && pvpDailyTokens(26) === 20 && pvpDailyTokens(50) === 20 && pvpDailyTokens(51) === 15 && pvpDailyTokens(100) === 15 && pvpDailyTokens(101) === 0, "the daily payout by rank");
}

// The week: Monday 02:00 UTC, 15 battles, 5 points each one short
{
  ok(pvpWeek(MON) === pvpWeek(MON - 1) + 1 && pvpWeek(MON + 6 * 86400_000) === pvpWeek(MON), "weeks turn over on Monday at 02:00 UTC");
  const fresh = settlePvp(undefined, MON);
  ok(fresh.rating === PVP_START_RATING && fresh.played === 0 && fresh.week === pvpWeek(MON), "a player with no record starts at 1000");
  const last = pvpWeek(MON) - 1;
  ok(settlePvp(rec({ rating: 1500, played: 40, week: last, weekPlayed: 15 }), MON).rating === 1500, "15 battles: no decay");
  const s = settlePvp(rec({ rating: 1500, played: 40, week: last, weekPlayed: 9 }), MON);
  ok(s.rating === 1470 && s.weekPlayed === 0 && s.week === pvpWeek(MON), "6 short: 30 points, and the week starts again");
  ok(settlePvp(rec({ rating: 1500, played: 40, week: last, weekPlayed: 14 }), MON - 1).rating === 1500, "not before the week ends");
  ok(settlePvp(rec({ rating: 1500, played: 40, week: last - 2, weekPlayed: 15 }), MON).rating === 1350, "two whole weeks away: 150 points");
  ok(settlePvp(rec({ rating: 1040, played: 40, week: last, weekPlayed: 0 }), MON).rating === 1000, "never below where everyone starts");
  ok(settlePvp(rec({ rating: 900, played: 40, week: last, weekPlayed: 0 }), MON).rating === 900, "a rating already below it is left alone");
  ok(settlePvp(rec({ rating: 1200, played: 6, week: last, weekPlayed: 0 }), MON).rating === 1200, "nor during the placement matches");
  ok(recordOf({ pvp: { rating: 1500, played: 40, week: last, weekPlayed: 9 } }, MON).rating === 1470 && recordOf({}, MON).rating === 1000, "read from a save");
}

// The board and the daily payout
{
  const week = pvpWeek(MON);
  const save = (wallet: string, name: string, pvp?: Partial<PvpRecord>) => ({ wallet, blob: { name, ...(pvp ? { pvp: { week, weekPlayed: 20, wins: 0, losses: 0, ...pvp } } : {}) } as Record<string, unknown> });
  const rows = board([save("w1", "Ann", { rating: 1400, played: 30, wins: 20 }), save("w2", "Bob", { rating: 1650, played: 12 }), save("w3", "Cy", { rating: 1900, played: 9 }), save("w4", "Di"), save("w5", "Ed", { rating: 1400, played: 30, wins: 25 })], MON);
  ok(rows.map((r) => r.name).join() === "Bob,Ed,Ann", "ranked by rating, then wins; placement matches and no record are left out");
  ok(rows[0].rank === 1 && rows[0].tier === "Gold 3" && rows[2].rank === 3, "with rank and tier");
  const pay = dailyPayout(rows);
  ok(pay.length === 3 && pay[0].tokens === 54 && pay[1].tokens === 49 && pay[2].tokens === 45 && pay[0].wallet === "w2", "the top three are paid 54, 49, 45");
  ok(payoutDay(Date.UTC(2026, 11, 7, 0, 59)) === "2026-12-06" && payoutDay(Date.UTC(2026, 11, 7, 1, 0)) === "2026-12-07", "a payout day runs from 01:00 UTC");
  ok(msToNextPayout(Date.UTC(2026, 11, 7, 0, 0)) === 3600_000 && msToNextPayout(Date.UTC(2026, 11, 7, 1, 0)) === 86400_000, "and the next one is at 01:00");
}

// The same two players, five times a day; and Ranked pairs the closest ratings
{
  resetMet(); resetPvp();
  noteMet("b", "a", MON);
  ok(!mayMeet("a", "b", MON) && !mayMeet("b", "a", MON) && mayMeet("a", "c", MON), "never the same opponent twice in a row; someone else is fine");
  noteMet("a", "c", MON);
  ok(!mayMeet("a", "b", MON), "still not while a was b's last opponent");
  noteMet("b", "d", MON);
  ok(mayMeet("a", "b", MON), "once both have fought someone else, they may meet again");
  resetMet();
  for (let i = 0; i < PVP_PAIR_DAILY; i++) { noteMet("b", "a", MON); noteMet("a", "x" + i, MON); noteMet("b", "y" + i, MON); ok(mayMeet("a", "b", MON) === (i < PVP_PAIR_DAILY - 1), `after meeting ${i + 1}`); }
  ok(!mayMeet("a", "b", MON) && mayMeet("a", "b", MON + 86400_000), "five times a day at most; tomorrow it is allowed again");

  resetMet();
  setPairRule((a, b, now) => mayMeet(a.wallet, b.wallet, now));
  const stats = (v: number) => ({ hp: v, atk: v, def: v, spa: v, spd: v, spe: v });
  const team = ["pikachu", "eevee", "snorlax", "gengar", "lapras", "arcanine"].map((species) => ({
    species, name: species, level: 50, exp: 0, hp: 10, maxHp: 10, shiny: false, moves: [{ id: "tackle", pp: 35, maxPp: 35 }],
    ivs: stats(31), evs: stats(0), nature: "Hardy", status: "", happiness: 70, catcher: "t",
  } as SrvMon));
  const seat = (sid: string, rating: number) => ({ sid, wallet: "w" + sid, name: sid, rating, send: () => {} });
  const idle = () => false;
  ok(!!joinQueue("ranked", seat("A", 1000), team.slice(0, 5), idle, MON).error, "Ranked wants six");
  joinQueue("ranked", seat("A", 1000), team, idle, MON);
  for (let i = 0; i < PVP_PAIR_DAILY; i++) noteMet("wA", "wB", MON);
  joinQueue("ranked", seat("B", 1010), team, idle, MON);
  ok(!matchOf("A") && queuedIn("A") === "ranked" && queuedIn("B") === "ranked", "two who have met five times today are not matched again");
  joinQueue("ranked", seat("C", 1600), team, idle, MON);
  ok(!matchOf("C") && queuedIn("C") === "ranked", "nobody is matched with someone more than 500 rating away");
  joinQueue("ranked", seat("D", 1400), team, idle, MON);
  ok(!!matchOf("D") && matchOf("D") === matchOf("C") && !matchOf("A") && !matchOf("B"), "the newcomer meets the closest of those in range (1600, not 1010 or 1000)");
  resetPvp(); resetMet();
}

// Random: its own record, the smaller token table, 5 battles a week, and a team that is handed out
{
  const { randomTeam, RANDOM_POOL } = await import("./pvprandom.js");
  const { RANDOM_SETS } = await import("./randomsets.js");
  const { PvpBattle } = await import("./server-battle.js");
  const { Dex } = await import("@pkmn/sim");

  ok(rankedTokens("Unranked", true, 3, "random") === 3 && rankedTokens("Bronze", true, 3, "random") === 4 && rankedTokens("Silver", true, 3, "random") === 6 && rankedTokens("Gold", true, 3, "random") === 8 && rankedTokens("Master", true, 3, "random") === 10, "Random: a win, by tier");
  ok(rankedTokens("Gold", false, 9, "random") === 0 && rankedTokens("Gold", false, 10, "random") === 3 && rankedTokens("Master", false, 45, "random") === 4 && rankedTokens("Master", true, 45, "random") === 10, "Random: a loss from ten turns, and no more for a long match");
  const r = rankedResult(rec({ rating: 1510, played: 30 }), rec({ rating: 1320, played: 30 }), 0, 12, "random");
  ok(r.tokens[0] === 8 && r.tokens[1] === 2 && r.delta[0] === -r.delta[1], "Random: a match pays by its own table");
  const last = pvpWeek(MON) - 1;
  ok(settlePvp(rec({ rating: 1500, played: 40, week: last, weekPlayed: 5 }), MON, 5).rating === 1500 && settlePvp(rec({ rating: 1500, played: 40, week: last, weekPlayed: 2 }), MON, 5).rating === 1485, "Random: 5 battles a week, 5 points for each one short");
  const save = { pvp: { rating: 1400, played: 12, week: pvpWeek(MON), weekPlayed: 1 }, pvpRandom: { rating: 1150, played: 11, week: pvpWeek(MON), weekPlayed: 1 } };
  ok(recordOf(save, MON).rating === 1400 && recordOf(save, MON, "random").rating === 1150 && recordOf({}, MON, "random").rating === 1000, "the two records are kept apart");
  const rows = board([{ wallet: "w1", blob: { name: "Ann", ...save } }, { wallet: "w2", blob: { name: "Bob", pvp: save.pvp } }], MON, "random");
  ok(rows.length === 1 && rows[0].name === "Ann" && rows[0].tier === "Bronze 1", "and so are the boards");
  ok(pvpTeamProblem([], "random") === null && !!pvpTeamProblem([], "ranked"), "nobody needs a team of their own for Random");

  ok(RANDOM_POOL.length === 512 && Object.values(RANDOM_SETS).flat().length === 825, `the pool: the original's ${RANDOM_POOL.length} species and 825 sets`);
  ok(RANDOM_SETS.abomasnow[0][0] === 87 && RANDOM_SETS.abomasnow[1][1].join() === "Abomasite" && RANDOM_SETS.lumineon[0][0] === 91 && RANDOM_SETS.milotic[0][0] === 84, "a set carries its level (the two printed without one are worked out from their speed)");
  let bad = "";
  for (let n = 0; n < 300 && !bad; n++) {
    const t = randomTeam();
    if (t.length !== 6) bad = "not six";
    else if (new Set(t.map((m) => Dex.species.get(m.species).num)).size !== 6) bad = "a Pokémon twice";
    else if (t.some((m) => m.level !== 100)) bad = "level"; // "All battles are set level 100"
    else if (t.some((m) => !m.moves.length || m.moves.length > 4 || new Set(m.moves.map((x) => x.id)).size !== m.moves.length)) bad = "moves";
    else if (t.some((m) => m.evs?.spe !== 84 || m.ivs?.spe !== 31)) bad = "training";
    else if (t.filter((m) => (Dex.items.get(m.item ?? "") as any)?.megaStone).length > 1) bad = "two Mega Stones";
  }
  ok(!bad, "300 teams: six different Pokémon at their sets' levels, up to four moves, at most one Mega Stone" + (bad ? ` (${bad})` : ""));
  // every set in the pool is something the sim accepts: real moves, and a battle that starts
  const unknown: string[] = [];
  for (const sp of RANDOM_POOL) for (const [level, items, abilities, moves] of RANDOM_SETS[sp]) {
    if (!(level >= 60 && level <= 100)) unknown.push(`${sp}:level ${level}`);
    for (const mv of moves) if (!Dex.moves.get(mv).exists) unknown.push(`${sp}:${mv}`);
    for (const it of items) if (!Dex.items.get(it).exists) unknown.push(`${sp}:${it}`);
    for (const ab of abilities) if (!Dex.abilities.get(ab).exists) unknown.push(`${sp}:${ab}`);
    if (!moves.length) unknown.push(`${sp}:no moves`);
  }
  ok(unknown.length === 0, "every level, move, item and ability in the pool is real" + (unknown.length ? ` (${unknown.slice(0, 5).join(", ")})` : ""));
  let started = 0;
  for (let n = 0; n < 25; n++) { const b = new PvpBattle([randomTeam(), randomTeam()], ["Sleep Clause Mod"]); if (!b.ended() && b.snapshot(0).myParty.length === 6 && b.snapshot(1).myMoves.length > 0) started++; }
  ok(started === 25, "25 battles between handed-out teams start");

  resetPvp(); resetMet();
  const seat = (sid: string, rating: number) => ({ sid, wallet: "w" + sid, name: sid, rating, send: () => {} });
  ok(!joinQueue("random", seat("R1", 1000), [], () => false, MON).error && queuedIn("R1") === "random", "an empty party can join Random");
  joinQueue("random", seat("R2", 1000), [], () => false, MON);
  const m = matchOf("R1");
  ok(!!m && m === matchOf("R2") && m.mode === "random" && m.seats[0].team.length === 6, "and two of them are matched with teams of six");
  resetPvp(); resetMet();
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
