// Tournaments: the server's side (rules and sources in shared tournament.ts).
//
// One tournament at a time lives here, in the process: who has signed up, who is still in it, and
// the matches of the round being played (ordinary Battle Queue matches, server pvp.ts, marked
// "tournament"). Everything it needs from the room comes in through `TourDeps`, so it runs in a
// test without one. A restart ends a tournament in progress, as it ends every match.
import { Dex } from "@pkmn/sim";
import {
  TOUR_CREDIT_VOUCHER, TOUR_FIRST_TOKENS, TOUR_FIRST_VOUCHERS, TOUR_MATCH_CAP_MS,
  TOUR_MIN_PLAYERS, TOUR_NAME, TOUR_TEAM_SIZE, TOUR_PARTICIPATION, TOUR_PARTICIPATION_TURNS, TOUR_ROUND_PAUSE_MS, TOUR_RULES, TOUR_SECOND_TOKENS,
  TOUR_SECOND_VOUCHERS, TOUR_SIGNUP_MS, TOUR_WIN_FIRST_ROUND, TOUR_WIN_LATER_ROUND, PVP_TOKEN, nextTournament, pvpTeamProblem,
  tourFirstItem, tourBonusName, tourLevel, TOUR_PACK, type TourFormat, type TourView,
} from "@pn/shared";
import * as pvp from "./pvp.js";
import { formatProblem } from "./clauses.js";
import type { InMon } from "./server-battle.js";
import type { SrvMon } from "./progression.js";

// --- which teams may enter ------------------------------------------------------------------
const gen7 = Dex.forGen(7);
const id = (s: string) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
const plainItem = (item?: string) => String(item ?? "").replace(/\s*\(untradeable\)$/i, "");


// A tournament team is a full one. The tests fight theirs with smaller teams (the owner: "if its
// easier for u to test with fewer fine, but for real players definitely 6"), so they ask for less.
let teamSize = TOUR_TEAM_SIZE;
/** For tests only. */
export function setTourTeamSize(n: number): void { teamSize = n; }

/** Why this team can't enter that format, or null if it can. `owners` are the names its trainer
 *  goes by (Self Caught). */
export function tourTeamProblem(team: SrvMon[], format: TourFormat, owners: string[]): string | null {
  const clause = pvpTeamProblem(team, "casual"); // an empty team, a species twice, a held item twice
  if (clause) return clause;
  if (team.length < teamSize) return "You need a full team of six Pokémon to enter a tournament.";
  const name = TOUR_NAME[format];
  const broken = formatProblem(team, format, `the ${name} tournament`); // the format's bans and clauses (clauses.ts)
  if (broken) return broken;
  for (const m of team) {
    const sp = gen7.species.get(m.species);
    if (!sp?.exists) return `${m.name} cannot enter a tournament.`;
    if (format === "littlecup" && (sp.prevo || !sp.nfe)) return `${sp.name} cannot enter the Little Cup: only Pokémon that have not evolved yet, and still can.`;
    if (format === "selfcaught" && m.catcher && !owners.some((o) => o && o.toLowerCase() === m.catcher.toLowerCase())) {
      return `${m.name} was caught by ${m.catcher}. Only Pokémon you caught yourself may enter the Self Caught tournament.`;
    }
  }
  if (format === "monotype") {
    const shared = team.map((m) => gen7.species.get(m.species).types as string[]).reduce((a, b) => a.filter((t) => b.includes(t)));
    if (!shared.length) return "In the Monotype tournament every Pokémon on your team must share a type.";
  }
  return null;
}

// --- the tournament -------------------------------------------------------------------------
export interface TourDeps {
  /** The server's copy of a player's party. */
  party(wallet: string): SrvMon[];
  /** The names a player goes by. */
  names(wallet: string): string[];
  /** A player's connection right now, or null if they are not online. */
  online(wallet: string): { sid: string; send: (type: string, msg: unknown) => void } | null;
  /** In some other battle right now? */
  busy(sid: string): boolean;
  /** Pay items into a player's stored bag and tell them why. */
  pay(wallet: string, items: { item: string; qty: number }[], text: string): void;
  /** Has this player's once-a-day participation prize been used today? `take` marks it used. */
  participation(wallet: string, now: number, take: boolean): boolean;
  /** A tournament was won. */
  champion(wallet: string): void;
  /** For the past winners list: who won which tournament, and the rare bonus if one dropped. */
  won?(winner: string, tournament: string, bonus: string): void;
  /** Tell everyone. */
  announce(text: string): void;
  rnd?: () => number;
}

interface Entrant { wallet: string; name: string; team: InMon[]; fought: boolean; byes: number }
interface Tour {
  format: TourFormat; start: number; scheduled: boolean;
  phase: "signup" | "running";
  signed: Map<string, string>; // wallet -> name
  alive: Entrant[];
  round: number;
  open: Set<pvp.Match>;        // this round's matches still being played
  winners: Entrant[];          // this round's winners (and whoever had the free pass)
  final: boolean;
  timers: ReturnType<typeof setTimeout>[];
  told: Set<string>;           // the notices already given ("5", "1")
}

let tour: Tour | null = null;
let deps: TourDeps | null = null;
let lastSlot = 0; // the scheduled start most recently opened (so one slot is opened once)

const rnd = () => (deps?.rnd ?? Math.random)();
const say = (wallet: string, text: string) => deps?.online(wallet)?.send("tour:note", { text });
const later = (ms: number, fn0: () => void) => { const fn = () => { try { fn0(); } catch (e: any) { console.warn("[tour] a timed step failed:", e?.message); } }; const t = setTimeout(fn, ms); (t as any).unref?.(); tour?.timers.push(t); };

export function setTourDeps(d: TourDeps | null) { deps = d; }
export const tourNow = (): Tour | null => tour;

/** What a player's Battle Queue window shows. */
export function tourView(wallet: string | undefined, now: number): TourView {
  const base = (format: TourFormat) => ({ format, name: TOUR_NAME[format], rules: TOUR_RULES[format], level: tourLevel(format) });
  if (!tour) { const n = nextTournament(now); return { phase: "idle", ...base(n.format), start: n.start, entrants: 0, entered: false, round: 0, now }; }
  const entered = !!wallet && (tour.phase === "signup" ? tour.signed.has(wallet) : tour.alive.some((e) => e.wallet === wallet));
  return { phase: tour.phase, ...base(tour.format), start: tour.start, entrants: tour.phase === "signup" ? tour.signed.size : tour.alive.length, entered, round: tour.round, now };
}

/** Open sign-up for a tournament that starts at `start`. */
/** The full rules and prizes are in the /rules window; announcements stay short and point there. */
const RULES_HINT = "Type /tourrules to see the rules and prizes.";

export function openTournament(format: TourFormat, start: number, now: number, scheduled = false): boolean {
  if (tour || !deps) return false;
  tour = { format, start, scheduled, phase: "signup", signed: new Map(), alive: [], round: 0, open: new Set(), winners: [], final: false, timers: [], told: new Set() };
  for (const m of [5, 1]) if (start - now <= m * 60_000) tour.told.add(String(m)); // opened at short notice: those notices are past
  const mins = Math.max(1, Math.round((start - now) / 60_000));
  deps.announce(`The ${TOUR_NAME[format]} Tournament (Lv${tourLevel(format)}) starts in ${mins} minute${mins === 1 ? "" : "s"}! Sign up in the Battle Queue window. ${RULES_HINT}`);
  return true;
}

/** Sign up (or say why not). */
export function signUp(wallet: string, name: string, now: number): { error?: string } {
  if (!tour || !deps || tour.phase !== "signup") return { error: tour ? "The tournament has already started." : "Sign-up is not open yet." };
  const problem = tourTeamProblem(deps.party(wallet), tour.format, [name, ...deps.names(wallet)]);
  if (problem) return { error: problem };
  tour.signed.set(wallet, name);
  void now;
  return {};
}
/** Everyone signed up right now (the room's one-entry-per-address rule reads it). */
export const signedUp = (): string[] => (tour?.phase === "signup" ? [...tour.signed.keys()] : []);
export function withdraw(wallet: string): void { if (tour?.phase === "signup") tour.signed.delete(wallet); }

function close(text?: string) {
  if (!tour) return;
  for (const t of tour.timers) clearTimeout(t);
  tour = null;
  if (text) deps?.announce(text);
}

/** Sign-up is over: lock the teams of everyone who is here with a team that is still allowed. */
export function begin(now: number): void {
  if (!tour || !deps || tour.phase !== "signup") return;
  const name = TOUR_NAME[tour.format];
  for (const [wallet, who] of tour.signed) {
    if (!deps.online(wallet)) continue;
    const party = deps.party(wallet);
    const problem = tourTeamProblem(party, tour.format, [who, ...deps.names(wallet)]);
    if (problem) { say(wallet, `You are out of the ${name} Tournament: ${problem}`); continue; }
    tour.alive.push({ wallet, name: who, team: pvp.pvpTeam(party, tourLevel(tour.format)), fought: false, byes: 0 });
  }
  if (tour.alive.length < TOUR_MIN_PLAYERS) {
    for (const e of tour.alive) say(e.wallet, `The ${name} Tournament was cancelled: not enough players signed up.`);
    return close(`The ${name} Tournament was cancelled: not enough players signed up.`);
  }
  tour.phase = "running";
  deps.announce(`The ${name} Tournament has begun with ${tour.alive.length} players!`);
  planRound(now);
}

function planRound(now: number) {
  if (!tour) return;
  tour.round++;
  tour.final = tour.alive.length === 2;
  const label = tour.final ? "The final" : `Round ${tour.round}`;
  for (const e of tour.alive) say(e.wallet, `${label} of the tournament begins in ${Math.round(TOUR_ROUND_PAUSE_MS / 1000)} seconds. Finish what you are doing: if you are in another battle when it opens, you are out.`);
  later(TOUR_ROUND_PAUSE_MS, () => playRound(Date.now()));
  void now;
}

/** Pair everyone still in at random and open the matches. With an odd number, one gets a free pass. */
export function playRound(now: number): void {
  if (!tour || !deps || tour.phase !== "running" || tour.open.size) return;
  const d = deps, t = tour;
  const pool = [...t.alive];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  t.winners = [];
  if (pool.length % 2) {
    // the free pass goes to someone who has had the fewest
    const least = Math.min(...pool.map((e) => e.byes));
    const lucky = pool.splice(pool.findIndex((e) => e.byes === least), 1)[0];
    lucky.byes++;
    t.winners.push(lucky);
    d.pay(lucky.wallet, [], "You have a free pass this round."); // the original pays nothing for it
  }
  for (let i = 0; i < pool.length; i += 2) {
    const pair = [pool[i], pool[i + 1]] as const;
    const conn = pair.map((e) => { const c = d.online(e.wallet); return c && !d.busy(c.sid) && !pvp.matchOf(c.sid) ? c : null; });
    if (!conn[0] || !conn[1]) {
      // someone is not here (or is in another battle): the other goes through
      pair.forEach((e, k) => {
        if (conn[k] && !conn[1 - k]) { say(e.wallet, `${pair[1 - k].name} did not show up. You go through!`); settle(pair[k], pair[1 - k], 0, true, now); }
        else say(e.wallet, conn[k] ? "Neither of you was ready. You are both out of the tournament." : "You were not ready when your tournament match opened, and are out.");
      });
      if (!conn[0] && !conn[1] && t.final) { /* nobody takes the title */ }
      continue;
    }
    for (const c of conn) pvp.leaveQueue(c!.sid);
    const seats = pair.map((e, k) => ({ sid: conn[k]!.sid, wallet: e.wallet, name: e.name, team: e.team, send: conn[k]!.send })) as [pvp.Seat, pvp.Seat];
    const match = pvp.startMatch("tournament", seats[0], seats[1], now, { level: tourLevel(t.format), format: t.format, onEnd: (m) => matchEnded(m, pair[0], pair[1]) });
    if (!match) { settle(pair[0], pair[1], 0, true, now); continue; } // never seen; the first named goes through
    t.open.add(match);
    later(TOUR_MATCH_CAP_MS, () => { if (!match.over) callTime(match); });
  }
  if (!t.open.size) roundOver(now);
}

/** How much health a side has left, as a share of its whole team's. */
function healthLeft(match: pvp.Match, i: 0 | 1): number {
  const p = match.battle.snapshot(i).myParty;
  return p.reduce((s, m) => s + Math.max(0, m.hp) / Math.max(1, m.maxHp), 0) / Math.max(1, p.length);
}
/** A drawn (or timed out) match still needs a winner: whoever has more health left, then a coin. */
function decide(match: pvp.Match): 0 | 1 {
  const a = healthLeft(match, 0), b = healthLeft(match, 1);
  return a > b ? 0 : b > a ? 1 : rnd() < 0.5 ? 0 : 1;
}
function callTime(match: pvp.Match) {
  const w = decide(match);
  const lines: [string[], string[]] = [[], []];
  lines[w] = ["The match ran out of time. You had more health left, and win!"];
  lines[1 - w] = ["The match ran out of time. Your opponent had more health left, and wins."];
  pvp.endMatch(match, w, lines);
}

function matchEnded(match: pvp.Match, a: Entrant, b: Entrant) {
  if (!tour || !tour.open.delete(match)) return;
  const o = match.outcome!;
  // a draw goes to health left; a match one player could not open goes to the other
  const w: 0 | 1 = o.winner ?? (o.why === "cancelled" && o.by !== undefined ? ((1 - o.by) as 0 | 1) : decide(match));
  const pair = [a, b];
  if (o.winner === null) {
    say(pair[w].wallet, o.why === "cancelled" ? "Your opponent could not play. You go through!" : "The match was a draw. You had more health left, and go through!");
    say(pair[1 - w].wallet, o.why === "cancelled" ? "You could not play your tournament match, and are out." : "The match was a draw. Your opponent had more health left, and goes through.");
  }
  settle(pair[w], pair[1 - w], match.battle.turns(), o.why === "cancelled", Date.now());
  if (!tour.open.size) roundOver(Date.now());
}

/** One pairing is decided: pay both, and the winner goes on. `walkover`: it was never played. */
function settle(winner: Entrant, loser: Entrant, turns: number, walkover: boolean, now: number) {
  if (!tour || !deps) return;
  const t = tour, d = deps, name = TOUR_NAME[t.format];
  t.winners.push(winner);
  if (t.final) {
    const bonus = tourFirstItem(d.rnd);
    d.pay(winner.wallet, [{ item: PVP_TOKEN, qty: TOUR_FIRST_TOKENS }, { item: TOUR_CREDIT_VOUCHER, qty: TOUR_FIRST_VOUCHERS }, ...(bonus ? [bonus] : [])],
      `🏆 You won the ${name} Tournament! Your prize: ${TOUR_FIRST_TOKENS} PvP Tokens and ${TOUR_FIRST_VOUCHERS}x ${TOUR_CREDIT_VOUCHER}.` +
      (bonus ? ` 🎁 Lucky you, a rare bonus prize: ${tourBonusName(bonus)}!${bonus.item === TOUR_PACK ? " It is sent to you automatically in a minute or two: open it from Collector Crypt → Inbox." : " (Tradeable)"}` : ""));
    d.champion(winner.wallet);
    d.won?.(winner.name, name, bonus ? tourBonusName(bonus) : "");
    d.pay(loser.wallet, [{ item: PVP_TOKEN, qty: TOUR_SECOND_TOKENS }, { item: TOUR_CREDIT_VOUCHER, qty: TOUR_SECOND_VOUCHERS }],
      `You placed second in the ${name} Tournament! You received ${TOUR_SECOND_TOKENS} PvP Tokens and ${TOUR_SECOND_VOUCHERS}x ${TOUR_CREDIT_VOUCHER}.`);
    d.announce(`${winner.name} won the ${name} Tournament! ${loser.name} placed second.` + (bonus ? ` ${winner.name} also won a rare bonus: ${tourBonusName(bonus)}!` : ""));
    return;
  }
  const tokens = t.round === 1 ? TOUR_WIN_FIRST_ROUND : TOUR_WIN_LATER_ROUND;
  d.pay(winner.wallet, [{ item: PVP_TOKEN, qty: tokens }], `You won your tournament match and received ${tokens} PvP Tokens. Stay ready for the next round!`);
  // Once a day: losing your first match pays, if it lasted ten turns. (A match never played is no match.)
  if (!walkover && !loser.fought && turns >= TOUR_PARTICIPATION_TURNS && !d.participation(loser.wallet, now, false)) {
    d.participation(loser.wallet, now, true);
    d.pay(loser.wallet, [{ item: PVP_TOKEN, qty: TOUR_PARTICIPATION }], `You are out of the tournament, and received ${TOUR_PARTICIPATION} PvP Tokens for taking part.`);
  } else say(loser.wallet, "You are out of the tournament.");
  if (!walkover) { winner.fought = true; loser.fought = true; }
}

function roundOver(now: number) {
  if (!tour) return;
  const name = TOUR_NAME[tour.format];
  if (tour.final || tour.winners.length < 2) {
    // the final was settled (and announced) in settle(); or everyone else fell away
    if (!tour.final && tour.winners.length === 1) {
      const last = tour.winners[0];
      deps?.announce(`${last.name} is the last player standing in the ${name} Tournament.`);
      say(last.wallet, "Everyone else is out. The tournament ends without a final.");
    } else if (!tour.winners.length) deps?.announce(`The ${name} Tournament ended with nobody left standing.`);
    return close();
  }
  tour.alive = tour.winners;
  planRound(now);
}

// --- the clock -------------------------------------------------------------------------------
/** Called every few seconds: opens sign-up half an hour before each scheduled tournament, gives
 *  the notices, and starts it on the hour. */
export function tourTick(now: number): void {
  if (!deps) return;
  if (!tour) {
    const n = nextTournament(now);
    if (n.start !== lastSlot && now >= n.start - TOUR_SIGNUP_MS) { lastSlot = n.start; openTournament(n.format, n.start, now, true); }
    return;
  }
  if (tour.phase !== "signup") return;
  const left = tour.start - now;
  if (left <= 0) return begin(now);
  for (const m of [5, 1]) {
    if (left <= m * 60_000 && !tour.told.has(String(m)) && left > (m === 5 ? 60_000 : 0)) {
      tour.told.add(String(m));
      deps.announce(`The ${TOUR_NAME[tour.format]} Tournament starts in ${m} minute${m === 1 ? "" : "s"}! Sign up in the Battle Queue window. ${RULES_HINT}`);
    }
  }
}

let clock: ReturnType<typeof setInterval> | null = null;
export function startTournamentClock(d: TourDeps): void {
  deps = d;
  if (clock) return;
  clock = setInterval(() => { try { tourTick(Date.now()); } catch (e: any) { console.warn("[tour] tick failed:", e?.message); } }, 5000);
  (clock as any).unref?.();
}

/** A player has gone: out of a sign-up list they were on. (A match in progress is lost by pvp.drop.) */
export function tourDrop(wallet: string | undefined): void { if (wallet && tour?.phase === "signup") tour.signed.delete(wallet); }

/** An admin cancels a tournament, in sign-up or while it is being played. Matches still going end
 *  with no result (no winner, so nothing is paid for them); prizes already paid for earlier rounds
 *  stay paid. */
export function cancelTournament(): string | null {
  if (!tour) return "No tournament is open.";
  const t = tour, name = TOUR_NAME[t.format];
  tour = null; // first: a match ended below reports to nobody (matchEnded checks for a tournament)
  for (const x of t.timers) clearTimeout(x);
  const line = `The ${name} Tournament was cancelled by an admin. This match has no result.`;
  for (const m of t.open) if (!m.over) pvp.endMatch(m, null, [[line], [line]]);
  if (t.phase === "running") for (const e of t.alive) say(e.wallet, `The ${name} Tournament was cancelled by an admin.`);
  deps?.announce(`The ${name} Tournament has been cancelled.`);
  return null;
}

/** For tests. */
export function resetTour(): void {
  if (tour) for (const t of tour.timers) clearTimeout(t);
  tour = null; deps = null; lastSlot = 0;
  if (clock) clearInterval(clock);
  clock = null;
}
