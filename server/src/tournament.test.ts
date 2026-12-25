// Tournaments — run with: npx tsx src/tournament.test.ts
import { PVP_TOKEN, TOUR_CREDIT_VOUCHER, TOUR_FIRST_ITEMS, TOUR_MEGA_STONES, TOUR_CHARMS, TOUR_BONUS_CHANCE, TOUR_SIGNUP_MS, nextTournament, tourFirstItem, tourBonusName, tourLevel } from "@pn/shared";
import { isUntradeable } from "./gamedata.js";
import * as pvp from "./pvp.js";
import { begin, openTournament, playRound, resetTour, setTourDeps, signUp, tourNow, tourTeamProblem, tourTick, tourView, withdraw, type TourDeps } from "./tournament.js";
import type { SrvMon } from "./progression.js";

let pass = 0, fail = 0;
const T_ = await import("./tournament.js");
T_.setTourTeamSize(1); // these tests fight with small teams; the real rule is checked at the end
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const stats = (v: number) => ({ hp: v, atk: v, def: v, spa: v, spd: v, spe: v });
const mon = (species: string, o: Partial<SrvMon> = {}): SrvMon => ({
  species, name: species, level: 50, exp: 0, hp: 10, maxHp: 10, shiny: false, moves: [{ id: "splash", pp: 40, maxPp: 40 }],
  ivs: stats(31), evs: stats(0), nature: "Hardy", status: "", happiness: 70, catcher: "", ...o,
});

// The schedule
{
  const at = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m); // December 2026: the 7th is a Monday
  const n = nextTournament(at(7, 1));
  ok(n.start === at(7, 2) && n.format === "littlecup", "Monday 01:00 -> Monday 02:00, Little Cup");
  ok(nextTournament(at(7, 2)).start === at(7, 20) && nextTournament(at(7, 12, 1)).start === at(7, 20), "then 20:00: two a day, nothing at 12:00 any more");
  ok(nextTournament(at(7, 21)).start === at(8, 2) && nextTournament(at(7, 21)).format === "selfcaught", "after 20:00 it is the next day's: Tuesday, Self Caught");
  const byDay = [6, 7, 8, 9, 10, 11, 12].map((d) => nextTournament(at(d, 3)).format).join();
  ok(byDay === "ru,littlecup,selfcaught,ubers,ou,monotype,uu", "Sunday RU, Monday LC, Tuesday SC, Wednesday Ubers, Thursday OU, Friday Mono, Saturday UU");
  ok(tourLevel("littlecup") === 5 && tourLevel("ou") === 100, "Little Cup at Lv5, the rest at Lv100");
}

// Which teams may enter
{
  const p = (team: SrvMon[], f: Parameters<typeof tourTeamProblem>[1], owners = ["Ann"]) => tourTeamProblem(team, f, owners);
  ok(p([mon("magikarp"), mon("charmander")], "littlecup") === null, "Little Cup: unevolved Pokémon that can evolve");
  ok(!!p([mon("pikachu")], "littlecup") && !!p([mon("garchomp")], "littlecup") && !!p([mon("tauros")], "littlecup"), "not one that has evolved (Pikachu), is fully evolved, or never evolves");
  ok(p([mon("mewtwo"), mon("garchomp")], "ubers") === null, "Ubers: anything");
  ok(!!p([mon("mewtwo")], "ou") && p([mon("garchomp")], "ou") === null, "Over Used: no Ubers");
  ok(!!p([mon("garchomp")], "uu") && p([mon("scizor")], "uu") === null, "Under Used: nothing Over Used");
  ok(!!p([mon("scizor")], "ru") && p([mon("charizard")], "ru") === null, "Rarely Used: nothing Under Used");
  ok(!!p([mon("charizard", { heldItem: "Charizardite X" })], "ru") && !!p([mon("gengar", { heldItem: "Gengarite" })], "ou"), "a Mega Stone counts as the Mega it makes");
  ok(p([mon("charizard", { heldItem: "Blastoisinite" })], "ru") === null, "someone else's stone changes nothing");
  ok(p([mon("gyarados"), mon("charizard"), mon("pidgeot")], "monotype") === null && !!p([mon("gyarados"), mon("charizard"), mon("pikachu")], "monotype"), "Monotype: a shared type");
  ok(!!p([mon("mewtwo"), mon("mew")], "monotype"), "Monotype: no Ubers either");
  ok(p([mon("pidgey", { catcher: "ann" }), mon("rattata")], "selfcaught") === null && !!p([mon("pidgey", { catcher: "Bob" })], "selfcaught"), "Self Caught: your own catches (and those with no catcher recorded)");
  ok(!!p([mon("pidgey"), mon("pidgey")], "ubers") && !!p([], "ubers"), "the clauses: one of each species, and a team at all");
  ok(!!p([mon("pidgey", { heldItem: "Leftovers" }), mon("rattata", { heldItem: "Leftovers" })], "ubers"), "one of each held item");
}

// The 1st place item
{
  // one rare bonus at most, 1 win in 10: Charm 2%, Mega Stone 3%, Collector Crypt pack 5% (was the Coin Pouch)
  const n = 40000;
  let none = 0, charms = 0, megas = 0, pouches = 0; const charmSeen = new Set<string>();
  for (let i = 0; i < n; i++) {
    const r = tourFirstItem();
    if (!r) none++; else if (/ Charm$/.test(r.item)) { charms++; charmSeen.add(r.item); } else if (TOUR_MEGA_STONES.includes(r.item)) megas++; else if (r.item === "Collector Crypt Pack") pouches++;
    if (r && r.qty !== 1) { ok(false, "a bonus is always just one item"); break; }
  }
  ok(none / n > 0.88 && none / n < 0.92, `usually no bonus (${none} of ${n})`);
  ok(charms / n > 0.014 && charms / n < 0.026 && charmSeen.has("Growth Charm") && charmSeen.size === 4, `a Charm about 2 in 100 (${charms})`);
  ok(megas / n > 0.024 && megas / n < 0.036, `a Mega Stone about 3 in 100 (${megas})`);
  ok(pouches / n > 0.043 && pouches / n < 0.057, `a Collector Crypt pack about 5 in 100 (${pouches})`);
  ok(TOUR_FIRST_ITEMS.reduce((t, x) => t + x.chance, 0) === TOUR_BONUS_CHANCE && TOUR_BONUS_CHANCE <= 0.1, "1 in 10 at most");
  ok([...TOUR_MEGA_STONES, ...TOUR_CHARMS].every((it) => !isUntradeable(it)), "every bonus item is tradeable");
  ok(/Mega Stone Charizardite X/.test(tourBonusName({ item: "Charizardite X", qty: 1 })) && /Collector Crypt pack/.test(tourBonusName({ item: "Collector Crypt Pack", qty: 1 })), "the bonus is named");
}

// --- a tournament, start to finish ---------------------------------------------------------
interface World { deps: TourDeps; paid: Record<string, Record<string, number>>; notes: string[]; said: string[]; offline: Set<string>; busy: Set<string>; champs: string[]; part: Set<string>; teams: Record<string, SrvMon[]> }
function world(players: string[], team: () => SrvMon[] = () => [mon("magikarp")]): World {
  const w: World = { paid: {}, notes: [], said: [], offline: new Set(), busy: new Set(), champs: [], part: new Set(), teams: {}, deps: null as any };
  for (const p of players) w.teams[p] = team();
  w.deps = {
    party: (wal) => w.teams[wal] ?? [],
    names: (wal) => [wal],
    online: (wal) => (w.offline.has(wal) ? null : { sid: "s" + wal, send: (type, msg: any) => { if (type === "tour:note") w.said.push(`${wal}: ${msg.text}`); } }),
    busy: (sid) => w.busy.has(sid.slice(1)),
    pay: (wal, items) => { for (const it of items) (w.paid[wal] ??= {})[it.item] = (w.paid[wal][it.item] ?? 0) + it.qty; },
    participation: (wal, _now, take) => { const used = w.part.has(wal); if (take) w.part.add(wal); return used; },
    champion: (wal) => { w.champs.push(wal); },
    announce: (t) => { w.notes.push(t); },
    rnd: Math.random,
  };
  resetTour(); pvp.resetPvp();
  setTourDeps(w.deps);
  return w;
}
const T0 = Date.UTC(2026, 11, 9, 11, 40); // a Wednesday
const tokens = (w: World, p: string) => w.paid[p]?.[PVP_TOKEN] ?? 0;
/** Play every open match: `loser` forfeits where they are in one; otherwise the first seat does. */
function forfeitAll(players: string[], losers: string[] = []) {
  const done = new Set<pvp.Match>();
  const out: { winner: string; loser: string }[] = [];
  for (const p of players) {
    const m = pvp.matchOf("s" + p);
    if (!m || done.has(m)) continue;
    done.add(m);
    const names = m.seats.map((s) => s.wallet);
    const l = names.find((n) => losers.includes(n)) ?? names[0];
    pvp.choose("s" + l, { kind: "run" });
    out.push({ winner: names.find((n) => n !== l)!, loser: l });
  }
  return out;
}
/** Both players of a match use their first move for `n` turns. */
function playTurns(m: pvp.Match, n: number) {
  for (let i = 0; i < n && !m.over; i++) for (const s of m.seats) pvp.choose(s.sid, { kind: "move", arg: 1 });
}

// four players: two rounds
{
  const P = ["a", "b", "c", "d"];
  const w = world(P);
  ok(!!signUp("a", "a", T0).error, "no signing up before sign-up opens");
  ok(openTournament("ubers", T0 + 20 * 60_000, T0) && w.notes.some((n) => /Ubers Tournament \(Lv100\) starts in 20 minutes.*\/tourrules/.test(n)), "sign-up opens, and everyone is told");
  ok(!openTournament("ou", T0 + 60_000, T0), "only one tournament at a time");
  for (const p of P) ok(!signUp(p, p, T0).error, `${p} signs up`);
  w.teams.z = [mon("pidgey"), mon("pidgey")];
  ok(!!signUp("z", "z", T0).error, "a team that breaks the rules is turned away");
  ok(tourView("a", T0).phase === "signup" && tourView("a", T0).entered && tourView("a", T0).entrants === 4 && !tourView("z", T0).entered, "the window shows it");
  withdraw("d"); ok(tourView("d", T0).entrants === 3, "and you can step out again"); signUp("d", "d", T0);
  begin(T0 + 20 * 60_000);
  ok(tourNow()?.phase === "running" && tourNow()?.round === 1 && !tourNow()?.final, "it begins: round 1");
  ok(!!signUp("z", "z", T0).error, "too late to sign up");
  playRound(T0);
  ok(P.every((p) => pvp.matchOf("s" + p)?.mode === "tournament" && pvp.matchOf("s" + p)?.level === 100), "everyone is in a tournament match, at Lv100");
  const r1 = forfeitAll(P);
  ok(r1.length === 2 && r1.every((r) => tokens(w, r.winner) === 35 && tokens(w, r.loser) === 0), "round 1: the winners get 35; a loss that short pays nothing");
  ok(tourNow()?.round === 2 && tourNow()?.final === true && tourView(r1[0].loser, T0).entered === false && tourView(r1[0].winner, T0).entered, "the two winners are in the final");
  playRound(T0);
  const fin = forfeitAll(P);
  const [champ, second] = [fin[0].winner, fin[0].loser];
  ok(tokens(w, champ) === 35 + 300 && w.paid[champ][TOUR_CREDIT_VOUCHER] === 4 && [2, 3].includes(Object.keys(w.paid[champ]).length), "1st: 300 tokens, four 100 Credit Vouchers, and at most one bonus");
  ok(tokens(w, second) === 35 + 150 && w.paid[second][TOUR_CREDIT_VOUCHER] === 1 && Object.keys(w.paid[second]).length === 2, "2nd: 150 tokens and one voucher");
  ok(w.champs.join() === champ && w.notes.some((n) => n.includes(`${champ} won the Ubers Tournament! ${second} placed second.`)), "the champion is recorded and announced");
  ok(tourNow() === null && tourView("a", T0).phase === "idle", "and it is over");
}

// three players: a free pass; two players: straight to the final; one: cancelled
{
  const w = world(["a", "b", "c"]);
  openTournament("ubers", T0 + 60_000, T0);
  for (const p of ["a", "b", "c"]) signUp(p, p, T0);
  begin(T0); playRound(T0);
  const lucky = ["a", "b", "c"].find((p) => !pvp.matchOf("s" + p))!;
  ok(tokens(w, lucky) === 0, "three players: one has a free pass, which pays nothing");
  const r1 = forfeitAll(["a", "b", "c"]);
  playRound(T0);
  const fin = forfeitAll(["a", "b", "c"]);
  ok(tourNow() === null && [fin[0].winner, fin[0].loser].sort().join() === [lucky, r1[0].winner].sort().join(), "then the final, between the winner and the one who waited");

  const w2 = world(["a", "b"]);
  openTournament("ubers", T0 + 60_000, T0);
  signUp("a", "a", T0); signUp("b", "b", T0);
  begin(T0);
  ok(tourNow()?.final === true, "two players: the first round is the final");
  playRound(T0); forfeitAll(["a", "b"], ["b"]);
  ok(tokens(w2, "a") === 300 && tokens(w2, "b") === 150 && w2.champs.join() === "a", "paid as a final");

  const w1 = world(["a"]);
  openTournament("ubers", T0 + 60_000, T0);
  signUp("a", "a", T0);
  begin(T0);
  ok(tourNow() === null && w1.notes.some((n) => /cancelled/.test(n)) && !w1.paid.a, "one player: cancelled, nobody paid");
}

// Little Cup at Lv5; the once-a-day participation prize; a draw; a no-show; a decline
{
  const P = ["a", "b", "c", "d"];
  const w = world(P);
  openTournament("littlecup", T0 + 60_000, T0);
  for (const p of P) signUp(p, p, T0);
  w.teams.d = [mon("garchomp")]; // changed after signing up: checked again when it starts
  begin(T0);
  ok(tourNow()?.alive.length === 3 && w.said.some((s) => s.startsWith("d: You are out")), "a team changed for one that is not allowed is out when it starts");
  playRound(T0);
  const m = pvp.matchOf("sa") ?? pvp.matchOf("sb")!;
  ok(m.level === 5 && m.battle.snapshot(0).me.level === 5, "Little Cup fights at Lv5");
  playTurns(m, 10);
  ok(m.battle.turns() >= 10, "ten turns of Splash");
  const loser = m.seats[0].wallet, winner = m.seats[1].wallet;
  pvp.choose("s" + loser, { kind: "run" });
  ok(tokens(w, loser) === 25 && w.part.has(loser), "losing your first match after ten turns pays 25, once a day");
  ok(tokens(w, winner) === 35, "and the winner 35");

  // the same player loses another first match the same day: nothing this time
  const w2 = world(P);
  w2.part.add("a");
  openTournament("littlecup", T0 + 60_000, T0);
  for (const p of P) signUp(p, p, T0);
  begin(T0); playRound(T0);
  const ma = pvp.matchOf("sa")!;
  playTurns(ma, 10); pvp.choose("sa", { kind: "run" });
  ok(tokens(w2, "a") === 0, "not a second time that day");
  // the other match times out with nobody choosing: a draw, decided so the tournament goes on
  const other = P.filter((p) => p !== "a" && pvp.matchOf("s" + p))[0];
  const mo = pvp.matchOf("s" + other)!;
  pvp.timeUp(mo);
  ok(mo.over && tourNow()?.round === 2 && tourNow()?.alive.length === 2, "a drawn match still sends one of them through");

  // a no-show and a decline
  const w3 = world(P);
  openTournament("ubers", T0 + 60_000, T0);
  for (const p of P) signUp(p, p, T0);
  begin(T0);
  w3.busy.add("a");
  playRound(T0);
  ok(!pvp.matchOf("sa") && tourNow()!.winners.length >= 1 && !tourNow()!.winners.some((e) => e.wallet === "a"), "in another battle when the round opens: out, and the opponent goes through");
  const rest = ["b", "c", "d"].filter((p) => pvp.matchOf("s" + p));
  ok(rest.length === 2, "the other two play");
  pvp.decline("s" + rest[0]);
  ok(tourNow()?.final === true && tourNow()!.alive.some((e) => e.wallet === rest[1]) && !tourNow()!.alive.some((e) => e.wallet === rest[0]), "a player who cannot open the match loses it");
}

// The clock
{
  const w = world(["a", "b"]);
  const start = Date.UTC(2026, 11, 9, 20, 0);
  tourTick(start - TOUR_SIGNUP_MS - 1000);
  ok(tourNow() === null, "nothing more than half an hour before");
  tourTick(start - TOUR_SIGNUP_MS + 1000);
  ok(tourNow()?.phase === "signup" && tourNow()?.format === "ubers" && tourNow()?.start === start, "sign-up opens half an hour before (Wednesday: Ubers)");
  signUp("a", "a", start - 1000); signUp("b", "b", start - 1000);
  tourTick(start - 4 * 60_000); tourTick(start - 4 * 60_000);
  ok(w.notes.filter((n) => /starts in 5 minutes/.test(n)).length === 1, "a five-minute notice, once");
  tourTick(start + 100);
  ok(tourNow()?.phase === "running", "and it starts on the hour");
  playRound(start); forfeitAll(["a", "b"]);
  tourTick(start + 60_000);
  ok(tourNow() === null, "the same slot is not opened twice");
  openTournament("ou", start + 90_000, start);
  tourTick(start + 10_000); tourTick(start + 40_000);
  ok(!w.notes.some((n) => /Over Used Tournament starts in 5 minute/.test(n)), "one opened at short notice gives no stale notices");
}

resetTour(); pvp.resetPvp();
// A full team of six
{
  T_.setTourTeamSize(6);
  const five = ["garchomp", "metagross", "gyarados", "tyranitar", "dragonite"].map((x) => mon(x));
  ok(T_.tourTeamProblem(five, "ou", ["me"]) === "You need a full team of six Pokémon to enter a tournament.", "five Pokémon: not a tournament team");
  ok(T_.tourTeamProblem([...five, mon("volcarona")], "ou", ["me"]) === null && T_.tourTeamProblem([], "ou", ["me"]) !== null, "six is; none is not");
  T_.setTourTeamSize(1);
}

// An admin cancels a tournament during sign-up (Dev Panel)
{
  resetTour();
  const news: string[] = [];
  setTourDeps({ party: () => [mon("magikarp")], names: () => [], online: () => null, busy: () => false, pay: () => {}, note: () => {}, announce: (t: string) => news.push(t), changed: () => {}, rnd: () => 0.1 } as unknown as TourDeps);
  ok(T_.cancelTournament() === "No tournament is open.", "nothing to cancel");
  const now = Date.UTC(2026, 11, 7, 1, 50);
  openTournament("ou", now + 600_000, now);
  ok(T_.cancelTournament() === null && tourNow() === null && /cancelled/.test(news.at(-1) ?? ""), "sign-up is cancelled, and everyone is told");
  resetTour();
}

// An admin cancels a tournament that is being played (Dev Panel)
{
  const P = ["a", "b", "c", "d"];
  const w = world(P);
  openTournament("ubers", T0 + 60_000, T0);
  for (const p of P) signUp(p, p, T0);
  begin(T0 + 60_000); playRound(T0);
  const m = pvp.matchOf("sa")!;
  ok(!!m && tourNow()?.phase === "running", "a round is being played");
  ok(T_.cancelTournament() === null && tourNow() === null, "it can be cancelled mid-round");
  ok(m.over && m.outcome?.winner === null && P.every((p) => !pvp.matchOf("s" + p)), "the matches end with no result, and everyone is free");
  ok(P.every((p) => tokens(w, p) === 0) && !w.champs.length, "nobody is paid for a cancelled round");
  ok(w.notes.some((n) => /cancelled/.test(n)) && w.said.some((x) => /cancelled by an admin/.test(x)), "everyone is told");
  resetTour(); pvp.resetPvp();
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
