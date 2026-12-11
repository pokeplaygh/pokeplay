// Clan Wars: the server's side (rules and sources in shared clanwar.ts).
//
// One war at a time lives here, in the process: who is waiting for an opponent, the matches being
// played (ordinary Battle Queue matches, server pvp.ts, marked "clanwar"), each fighter's record
// and each clan's points. What it needs from the room comes in through `WarDeps`, so it runs in a
// test without one. A restart ends a war in progress without prizes, as it ends every match.
import {
  CLAN_ROLE_NAME, TOUR_CREDIT_VOUCHER, WAR_BEST_TOKENS, WAR_BEST_VOUCHERS, WAR_CLAN_PRIZES, WAR_DAYS,
  WAR_FORMAT, WAR_GRACE_MS, WAR_LENGTH_MS, WAR_LEVEL, WAR_NAME, WAR_NOTICE_MS, WAR_PAIR_MAX, WAR_RULES, WAR_START_MIN, WAR_TEAM_SIZE, WAR_TIERS,
  WAR_TOKEN, WAR_TURN_MS, WAR_WIN_TOKENS, isFighter, nextClanWar, type WarTier, type WarView,
} from "@pn/shared";
import fs from "node:fs";
import path from "node:path";
import * as pvp from "./pvp.js";
import { addWarResult, clanById, clanOf } from "./clans.js";
import { tourTeamProblem } from "./tournament.js";
import type { SrvMon } from "./progression.js";

export interface WarDeps {
  /** The server's copy of a player's party. */
  party(wallet: string): SrvMon[];
  /** The name a player goes by. */
  name(wallet: string): string;
  /** A player's connection right now, or null if they are not online. */
  online(wallet: string): { sid: string; send: (type: string, msg: unknown) => void } | null;
  /** In some other battle right now? */
  busy(sid: string): boolean;
  /** The address a player plays from, if known: "not possible to battle players ... who have the same IP". */
  ip?(wallet: string): string | undefined;
  /** Pay items into a player's stored bag and tell them why. */
  pay(wallet: string, items: { item: string; qty: number }[], text: string): void;
  /** Tell one player something. */
  note(wallet: string, text: string): void;
  /** This player had the best record of the war. */
  mvp?(wallet: string): void;
  /** Tell everyone. */
  announce(text: string): void;
  /** Something a player's Clan window shows has changed. */
  changed(wallets: string[]): void;
  rnd?: () => number;
}

interface Fighter { wallet: string; clan: string; wins: number; losses: number }
interface War {
  tier: WarTier; start: number; end: number;
  waiting: string[];                 // wallets, longest wait first
  fighters: Map<string, Fighter>;    // everyone who has fought
  clans: Map<string, { points: number; losses: number; at: number }>;
  open: Set<pvp.Match>;
  met: Map<string, number>;          // "walletA|walletB" (sorted) -> times met
}

let war: War | null = null;
let deps: WarDeps | null = null;
let lastStart = 0;  // the scheduled start most recently acted on
let lastNotice = 0; // the scheduled start most recently announced ahead of time

// A war in progress is kept in `clanwar.json` beside the saves (written whole and atomically after
// every match), so a restart or a deploy in the middle of one does not wipe its standings. What
// is not kept: who was waiting (they ask again) and matches that were being played (the restart
// dropped both players; such a match counts for nobody).
const warFile = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "clanwar.json");
let persist = false; // the real server turns this on (startWarClock); tests keep off the disk
export function setWarPersist(on: boolean): void { persist = on; }
function saveWar(): void {
  if (!persist) return;
  try {
    const f = warFile();
    if (!war) { fs.rmSync(f, { force: true }); return; }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + ".tmp", JSON.stringify({ tier: war.tier, start: war.start, end: war.end, lastStart, fighters: [...war.fighters.values()], clans: [...war.clans], met: [...war.met] }));
    fs.renameSync(f + ".tmp", f);
  } catch (e: any) { console.warn("[clanwar] could not persist clanwar.json:", e?.message); }
}
/** Pick up a war that was in progress when the server stopped. (One that has since run out of
 *  time is settled, and paid, by the next tick.) */
export function loadWar(): boolean {
  if (war) return false;
  try {
    const j = JSON.parse(fs.readFileSync(warFile(), "utf8"));
    if (!WAR_TIERS.includes(j?.tier) || !(Number(j?.end) > 0)) return false;
    war = {
      tier: j.tier, start: Number(j.start) || 0, end: Number(j.end), waiting: [], open: new Set(),
      fighters: new Map((Array.isArray(j.fighters) ? j.fighters : []).map((f: Fighter) => [f.wallet, f])),
      clans: new Map(Array.isArray(j.clans) ? j.clans : []),
      met: new Map(Array.isArray(j.met) ? j.met : []),
    };
    lastStart = Number(j.lastStart) || 0;
    console.log(`[clanwar] ${war.tier} picked up after a restart: ${war.fighters.size} fighters, ${war.clans.size} clans on the board`);
    return true;
  } catch { return false; } // no file: no war was on
}

const rnd = () => (deps?.rnd ?? Math.random)();
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
export const warNow = (): War | null => war;
export function setWarDeps(d: WarDeps | null) { deps = d; }

/** Why this player cannot fight in this war, or null. */
export function warProblem(wallet: string, tier: WarTier, d: WarDeps): string | null {
  const clan = clanOf(wallet);
  if (!clan) return "You have to be in a clan to fight in a Clan War.";
  if (!isFighter(clan.members[wallet].role)) return `Only a clan's ${CLAN_ROLE_NAME.leader}, ${CLAN_ROLE_NAME.general}s and ${CLAN_ROLE_NAME.warrior}s fight in Clan Wars.`;
  const team = d.party(wallet);
  if (team.length < WAR_TEAM_SIZE) return "You need a full team of six Pokémon for a Clan War.";
  const tierProblem = tourTeamProblem(team, WAR_FORMAT[tier], [d.name(wallet)]);
  if (tierProblem) return tierProblem.replace(/ tournament(s?)\b/g, " Clan War$1").replace("enter a Clan War", "fight in a Clan War");
  return null;
}

/** Start a war that runs until `end`. */
export function startWar(tier: WarTier, end: number, now: number): boolean {
  if (war || !deps || end <= now) return false;
  war = { tier, start: now, end, waiting: [], fighters: new Map(), clans: new Map(), open: new Set(), met: new Map() };
  const mins = Math.round((end - now) / 60_000);
  deps.announce(`The ${WAR_NAME[tier]} Clan War has begun! Leaders, Generals and Warriors: join from the Clan window or a Clan War Assistant. It lasts ${mins} minute${mins === 1 ? "" : "s"}.`);
  console.log(`[clanwar] ${tier} started, ${mins} min`);
  saveWar();
  return true;
}

/** A fighter asks for an opponent. */
export function enter(wallet: string, now: number): { error?: string } {
  if (!war || !deps) return { error: "There is no Clan War right now." };
  if (now >= war.end) return { error: "This Clan War is over." };
  const problem = warProblem(wallet, war.tier, deps);
  if (problem) return { error: problem };
  const conn = deps.online(wallet);
  if (!conn) return { error: "You are not connected." };
  if (deps.busy(conn.sid) || pvp.matchOf(conn.sid)) return { error: "Finish your battle first." };
  if (!war.waiting.includes(wallet)) war.waiting.push(wallet);
  pair(now);
  return {};
}
/** Stop waiting. (A match in progress goes on.) */
export function stopWaiting(wallet: string | undefined): void {
  if (war && wallet) war.waiting = war.waiting.filter((w) => w !== wallet);
}

/** Put waiting fighters of different clans against each other: for each, in order of waiting, the
 *  one they have met least (and not yet three times). */
export function pair(now: number): void {
  if (!war || !deps || now >= war.end) return;
  const w = war, d = deps;
  // only those who can still play: here, free, and still fit to fight
  const ready: { wallet: string; clan: string; conn: NonNullable<ReturnType<WarDeps["online"]>> }[] = [];
  for (const wallet of [...w.waiting]) {
    const conn = d.online(wallet);
    if (!conn) { stopWaiting(wallet); continue; }
    if (d.busy(conn.sid) || pvp.matchOf(conn.sid)) continue; // stays waiting
    const problem = warProblem(wallet, w.tier, d);
    if (problem) { stopWaiting(wallet); d.note(wallet, problem); d.changed([wallet]); continue; }
    ready.push({ wallet, clan: clanOf(wallet)!.id, conn });
  }
  const used = new Set<string>();
  for (const a of ready) {
    if (used.has(a.wallet)) continue;
    let best: (typeof ready)[number] | null = null, bestMet = WAR_PAIR_MAX;
    for (const b of ready) {
      if (b === a || used.has(b.wallet) || b.clan === a.clan) continue;
      const ipA = d.ip?.(a.wallet);
      if (ipA && ipA === d.ip?.(b.wallet)) continue;
      const met = w.met.get(pairKey(a.wallet, b.wallet)) ?? 0;
      if (met < bestMet) { best = b; bestMet = met; }
    }
    if (!best) continue;
    const b = best;
    used.add(a.wallet); used.add(b.wallet);
    for (const x of [a, b]) { stopWaiting(x.wallet); pvp.leaveQueue(x.conn.sid); }
    const seats = [a, b].map((x) => ({ sid: x.conn.sid, wallet: x.wallet, name: d.name(x.wallet), team: pvp.pvpTeam(d.party(x.wallet), WAR_LEVEL), send: x.conn.send })) as [pvp.Seat, pvp.Seat];
    const clans: [string, string] = [a.clan, b.clan];
    // said before the match opens: a client holds what it is told during one until it is over
    for (const [i, x] of [a, b].entries()) d.note(x.wallet, `Clan War: you face ${seats[1 - i].name} of ${clanById(clans[1 - i])?.name ?? "another clan"}.`);
    const match = pvp.startMatch("clanwar", seats[0], seats[1], now, { level: WAR_LEVEL, turnMs: WAR_TURN_MS, format: WAR_FORMAT[w.tier], onEnd: (m) => matchEnded(m, clans) });
    if (!match) continue;
    w.open.add(match);
    w.met.set(pairKey(a.wallet, b.wallet), bestMet + 1);
    d.changed([a.wallet, b.wallet]);
  }
}

/** How much health a side has left, as a share of its whole team's. */
function healthLeft(match: pvp.Match, i: 0 | 1): number {
  const p = match.battle.snapshot(i).myParty;
  return p.reduce((s, m) => s + Math.max(0, m.hp) / Math.max(1, m.maxHp), 0) / Math.max(1, p.length);
}

function matchEnded(match: pvp.Match, clans: [string, string]) {
  if (!war || !deps || !war.open.delete(match)) return;
  const w = war, d = deps, o = match.outcome!, now = Date.now();
  const wallets = match.seats.map((s) => s.wallet);
  // a match that never opened counts for nobody; a draw goes to whoever has more health left
  let winner: 0 | 1 | null = o.winner;
  if (winner === null && o.why !== "cancelled") {
    const a = healthLeft(match, 0), b = healthLeft(match, 1);
    winner = a > b ? 0 : b > a ? 1 : rnd() < 0.5 ? 0 : 1;
    d.note(wallets[winner], "The match was a draw. You had more health left, and win!");
    d.note(wallets[1 - winner], "The match was a draw. Your opponent had more health left, and wins.");
  }
  if (winner === null) {
    for (const x of wallets) d.note(x, "That Clan War match was called off, and counts for nobody.");
  } else {
    const fighter = (i: number) => {
      let f = w.fighters.get(wallets[i]);
      if (!f) w.fighters.set(wallets[i], (f = { wallet: wallets[i], clan: clans[i], wins: 0, losses: 0 }));
      return f;
    };
    const clan = (id: string) => { let c = w.clans.get(id); if (!c) w.clans.set(id, (c = { points: 0, losses: 0, at: now })); return c; };
    fighter(winner).wins++; fighter(1 - winner).losses++;
    const wc = clan(clans[winner]); wc.points++; wc.at = now;
    clan(clans[1 - winner]).losses++;
    d.pay(wallets[winner], [{ item: WAR_TOKEN, qty: WAR_WIN_TOKENS }], `A point for ${clanById(clans[winner])?.name ?? "your clan"}! You received ${WAR_WIN_TOKENS} Clan War Tokens.`);
  }
  saveWar();
  d.changed(wallets);
  if (now >= w.end && !w.open.size) settle(now);
}

/** Clans in order: most points, then fewest losses, then who got there first. */
function ranking(w: War): { id: string; points: number }[] {
  return [...w.clans.entries()].filter(([, c]) => c.points > 0)
    .sort(([, a], [, b]) => b.points - a.points || a.losses - b.losses || a.at - b.at)
    .map(([id, c]) => ({ id, points: c.points }));
}

/** The war is over: pay the clans' fighters, the best record, and say who won. */
export function settle(now: number): void {
  if (!war || !deps) return;
  const w = war, d = deps, name = WAR_NAME[w.tier];
  war = null;
  saveWar(); // it is over: nothing to pick up
  w.open.clear(); // a match still going counts for nothing now
  const ranked = ranking(w);
  const place = new Map(ranked.map((c, i) => [c.id, i]));
  const fighters = [...w.fighters.values()];
  for (const f of fighters) {
    const p = place.get(f.clan);
    const prize = p !== undefined && p < WAR_CLAN_PRIZES.length ? WAR_CLAN_PRIZES[p] : 0;
    const ord = p === undefined ? "" : ["1st", "2nd", "3rd", "4th", "5th", "6th"][p] ?? `${p + 1}th`;
    if (!d.online(f.wallet)) continue; // "You MUST be online to receive prizes at the end of each tier!"
    if (f.wins >= 1 && prize) d.pay(f.wallet, [{ item: WAR_TOKEN, qty: prize }], `Your clan finished ${ord} in the ${name} Clan War. You received ${prize} Clan War Tokens.`);
    else d.note(f.wallet, f.wins >= 1 ? `The ${name} Clan War is over. Your clan finished ${ord || "outside the prizes"}.` : `The ${name} Clan War is over. You need at least one win for your clan's prize.`);
  }
  // the best win-loss record (among those who won at all); level records share it
  const score = (f: Fighter) => f.wins - f.losses;
  const winners = fighters.filter((f) => f.wins >= 1);
  if (winners.length) {
    const top = winners.reduce((a, b) => (score(b) > score(a) || (score(b) === score(a) && b.wins > a.wins) ? b : a));
    for (const f of winners) {
      if (score(f) !== score(top) || f.wins !== top.wins || !d.online(f.wallet)) continue;
      d.pay(f.wallet, [{ item: WAR_TOKEN, qty: WAR_BEST_TOKENS }, { item: TOUR_CREDIT_VOUCHER, qty: WAR_BEST_VOUCHERS }],
        `You had the best record of the ${name} Clan War (${f.wins} won, ${f.losses} lost)! You received ${WAR_BEST_TOKENS} Clan War Tokens and ${WAR_BEST_VOUCHERS}x ${TOUR_CREDIT_VOUCHER}.`);
      d.mvp?.(f.wallet);
    }
  }
  ranked.forEach((c, i) => addWarResult(c.id, c.points, i === 0));
  const names = ranked.slice(0, 3).map((c, i) => `${i + 1}. ${clanById(c.id)?.name ?? "a disbanded clan"} (${c.points})`);
  d.announce(ranked.length ? `The ${name} Clan War is over! ${names.join("  ")}` : `The ${name} Clan War is over. No clan scored a point.`);
  console.log(`[clanwar] ${w.tier} settled: ${ranked.map((c) => `${clanById(c.id)?.name}=${c.points}`).join(", ") || "no points"}`);
  d.changed([...new Set([...fighters.map((f) => f.wallet), ...w.waiting])]);
}

/** What a player's Clan window shows about Clan Wars. */
export function warView(wallet: string | undefined, now: number): WarView {
  const n = nextClanWar(now);
  const next = { tier: n.tier, name: WAR_NAME[n.tier], start: n.start };
  if (!war || !deps) return { live: null, next, now };
  const w = war, mine = wallet ? clanOf(wallet)?.id : undefined;
  const f = wallet ? w.fighters.get(wallet) : undefined;
  return {
    live: {
      tier: w.tier, name: WAR_NAME[w.tier], rules: WAR_RULES[w.tier], end: w.end, over: now >= w.end,
      waiting: !!wallet && w.waiting.includes(wallet),
      problem: wallet ? warProblem(wallet, w.tier, deps) : "Sign in to fight.",
      me: f ? { wins: f.wins, losses: f.losses } : null,
      standings: ranking(w).slice(0, 6).map((c) => ({ clan: clanById(c.id)?.name ?? "a disbanded clan", points: c.points, mine: c.id === mine })),
    },
    next, now,
  };
}

/** The clock: announce a war ten minutes ahead, start it on time, wind it up when it ends. */
export function warTick(now: number): void {
  if (!deps) return;
  if (war && now >= war.end) {
    if (war.waiting.length) { const gone = war.waiting; war.waiting = []; deps.changed(gone); }
    if (!war.open.size || now >= war.end + WAR_GRACE_MS) settle(now);
  }
  const day = Math.floor(now / 86400_000) * 86400_000;
  if (WAR_DAYS.includes(new Date(day).getUTCDay())) {
    for (const tier of WAR_TIERS) {
      const start = day + WAR_START_MIN[tier] * 60_000;
      if (now >= start - WAR_NOTICE_MS && now < start && lastNotice !== start) {
        lastNotice = start;
        const mins = Math.max(1, Math.round((start - now) / 60_000));
        deps.announce(`The ${WAR_NAME[tier]} Clan War starts in ${mins} minute${mins === 1 ? "" : "s"}.`);
      }
      if (now >= start && now < start + WAR_LENGTH_MS && lastStart !== start) {
        if (war) settle(now); // the one before has run out of time
        lastStart = start;
        startWar(tier, start + WAR_LENGTH_MS, now);
      }
    }
  }
  if (war && now < war.end) pair(now);
}

let clock: ReturnType<typeof setInterval> | null = null;
export function startWarClock(d: WarDeps): void {
  deps = d;
  if (clock) return;
  persist = true;
  loadWar();
  clock = setInterval(() => { try { warTick(Date.now()); } catch (e: any) { console.warn("[clanwar] tick failed:", e?.message); } }, 5000);
  (clock as any).unref?.();
}

/** A player has gone: no longer waiting. (A match in progress is lost by pvp.drop.) */
export function warDrop(wallet: string | undefined): void { stopWaiting(wallet); }

/** An admin ends the war now: it settles as if its time were up (matches still being fought finish first). */
export function endWarNow(now: number): boolean {
  if (!war) return false;
  war.end = Math.min(war.end, now);
  // Not warTick: on a war day that would also start the day's scheduled war again.
  if (war.waiting.length && deps) { const gone = war.waiting; war.waiting = []; deps.changed(gone); }
  if (!war.open.size) settle(now); // otherwise the tick settles it once those matches end (or the grace runs out)
  return true;
}

/** For tests. */
export function resetWar(): void {
  war = null; deps = null; lastStart = 0; lastNotice = 0; persist = false;
  if (clock) clearInterval(clock);
  clock = null;
}
