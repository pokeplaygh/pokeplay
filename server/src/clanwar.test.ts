// Clan Wars — run with: npx tsx src/clanwar.test.ts
import { CLAN_FIGHTER_WAIT_MS, TOUR_CREDIT_VOUCHER, WAR_GRACE_MS, WAR_LENGTH_MS, WAR_TOKEN, nextClanWar } from "@pn/shared";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as pvp from "./pvp.js";
import { acceptInvite, clanOf, createClan, invite, resetClans, setRole } from "./clans.js";
import { enter, loadWar, resetWar, setWarDeps, setWarPersist, settle, startWar, stopWaiting, warNow, warProblem, warTick, warView, type WarDeps } from "./clanwar.js";
import type { SrvMon } from "./progression.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const stats = (v: number) => ({ hp: v, atk: v, def: v, spa: v, spd: v, spe: v });
const mon = (species: string, o: Partial<SrvMon> = {}): SrvMon => ({
  species, name: species, level: 50, exp: 0, hp: 10, maxHp: 10, shiny: false, moves: [{ id: "splash", pp: 40, maxPp: 40 }],
  ivs: stats(31), evs: stats(0), nature: "Hardy", status: "", happiness: 70, catcher: "", ...o,
});
const UU = ["scizor", "charizard", "pidgeot", "raichu", "arcanine", "lapras"].map((s) => mon(s));

interface World { parties: Map<string, SrvMon[]>; paid: Map<string, Record<string, number>>; said: string[]; news: string[]; offline: Set<string>; busy: Set<string> }
function world(): World & { deps: WarDeps } {
  const w: World = { parties: new Map(), paid: new Map(), said: [], news: [], offline: new Set(), busy: new Set() };
  const deps: WarDeps = {
    party: (x) => w.parties.get(x) ?? UU,
    name: (x) => x,
    online: (x) => (w.offline.has(x) ? null : { sid: "s" + x, send: () => {} }),
    busy: (sid) => w.busy.has(sid),
    pay: (x, items, text) => { const b = w.paid.get(x) ?? {}; for (const i of items) b[i.item] = (b[i.item] ?? 0) + i.qty; w.paid.set(x, b); w.said.push(`${x}: ${text}`); },
    note: (x, text) => w.said.push(`${x}: ${text}`),
    announce: (text) => w.news.push(text),
    changed: () => {},
    rnd: () => 0.1,
  };
  return { ...w, deps };
}
const T = Date.UTC(2026, 11, 5, 17); // Saturday 5 December 2026, 17:00 UTC
// A match that ends is timed by the clock on the wall: hold it inside the war.
let wall = T + 2000;
Date.now = () => wall;
/** Clans of one leader each, named after them, plus any extra members as Warriors. */
function clansOf(...groups: string[][]) {
  resetClans();
  const old = T - CLAN_FIGHTER_WAIT_MS - 1000;
  for (const [leader, ...rest] of groups) {
    createClan(leader, "Clan " + leader, old);
    for (const m of rest) { invite(leader, m, m, old); acceptInvite(m, old); if (!m.startsWith("plain")) setRole(leader, m, "warrior", T); }
  }
}
function fresh(...groups: string[][]) {
  pvp.resetPvp(); resetWar(); clansOf(...groups);
  const w = world();
  setWarDeps(w.deps);
  return w;
}
const tokens = (w: World, x: string) => w.paid.get(x)?.[WAR_TOKEN] ?? 0;
/** `winner` beats `loser`: both ask for an opponent, and the loser gives up. */
function fight(winner: string, loser: string, now = T + 1000) {
  enter(winner, now); enter(loser, now);
  const m = pvp.matchOf("s" + loser);
  if (!m || !m.seats.some((s) => s.wallet === winner)) return false;
  pvp.choose("s" + loser, { kind: "run" });
  return true;
}

// The schedule
{
  const at = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m); // December 2026: the 5th is a Saturday
  ok(nextClanWar(at(2, 9)).start === at(5, 17) && nextClanWar(at(2, 9)).tier === "t1", "from Wednesday: Saturday 17:00, Under Used");
  ok(nextClanWar(at(5, 17, 1)).start === at(5, 17, 50) && nextClanWar(at(5, 17, 1)).tier === "t2", "then 17:50, Over Used");
  ok(nextClanWar(at(5, 18)).start === at(6, 17) && nextClanWar(at(6, 17, 51)).start === at(12, 17), "then Sunday, then next Saturday");
}

// Who may fight
{
  const w = fresh(["A", "warA", "plainA"], ["B"]);
  ok(warProblem("A", "t1", w.deps) === null && warProblem("warA", "t1", w.deps) === null, "a Leader and a Warrior may");
  ok(warProblem("plainA", "t1", w.deps)?.includes("Leader, Generals and Warriors") === true, "a plain Member may not");
  ok(warProblem("nobody", "t1", w.deps)?.includes("in a clan") === true, "nor someone in no clan");
  w.parties.set("A", UU.slice(0, 5));
  ok(warProblem("A", "t1", w.deps)?.includes("full team of six") === true, "a full team of six");
  w.parties.set("A", [...UU.slice(0, 5), mon("garchomp")]);
  ok(warProblem("A", "t1", w.deps)?.includes("Under Used Clan War") === true && warProblem("A", "t2", w.deps) === null, "the tier's list: Garchomp is Over Used");
  w.parties.set("A", [...UU.slice(0, 5), mon("mewtwo")]);
  ok(!!warProblem("A", "t2", w.deps), "no Ubers in Over Used");
  w.parties.set("A", [...UU.slice(0, 5), mon("articuno")]);
  ok(warProblem("A", "t1", w.deps) === null && warProblem("A", "t2", w.deps) === null, "a Legendary that is on neither ban list may fight in both");
  w.parties.set("A", [...UU.slice(0, 5), mon("scizor")]);
  ok(!!warProblem("A", "t1", w.deps), "a species once");
  ok(enter("A", T).error === "There is no Clan War right now.", "and only while a war is on");
}

// Pairing
{
  const w = fresh(["A", "warA"], ["B"], ["C"]);
  ok(startWar("t1", T + WAR_LENGTH_MS, T) && !startWar("t2", T + WAR_LENGTH_MS, T) && w.news[0].includes("Under Used Clan War has begun"), "a war starts, once, and is announced");
  enter("A", T); enter("warA", T);
  ok(!pvp.matchOf("sA") && !pvp.matchOf("swarA") && warView("A", T).live?.waiting === true, "clan mates are never put against each other: they wait");
  stopWaiting("warA");
  ok(warView("warA", T).live?.waiting === false, "a fighter can stop waiting");
  enter("B", T);
  const m = pvp.matchOf("sA");
  ok(!!m && m === pvp.matchOf("sB") && m.mode === "clanwar" && m.level === 100 && m.turnMs === 30_000, "two clans' fighters meet: a Lv100 match with 30 seconds a turn");
  ok(m!.deadline - T === 30_000 + 15_000, "the clock runs at 30 seconds (after the opening grace)");
  ok(m!.seats[0].team.every((x) => x.level === 100), "everyone at Lv100");
  ok(enter("A", T).error === "Finish your battle first.", "one match at a time");
  ok(w.said.some((s) => s === "A: Clan War: you face B of Clan B."), "each is told who they face");
  pvp.choose("sB", { kind: "run" });
  ok(tokens(w, "A") === 8 && tokens(w, "B") === 0, "a win pays 8 Clan War Tokens");
  const v = warView("A", T);
  ok(v.live?.me?.wins === 1 && v.live.standings.length === 1 && v.live.standings[0].clan === "Clan A" && v.live.standings[0].points === 1 && v.live.standings[0].mine, "and is a point for the clan");
  ok(warView("B", T).live?.me?.losses === 1 && warView("B", T).live?.waiting === false, "the loser has a loss, and nobody is waiting again by themselves");

  // met least first, and at most three times
  ok(fight("A", "B") && fight("A", "B"), "the same two can meet again");
  enter("A", T); enter("B", T);
  ok(!pvp.matchOf("sA"), "but not a fourth time");
  enter("C", T);
  ok(pvp.matchOf("sC") === pvp.matchOf("sA") && !pvp.matchOf("sB"), "the longest waiting gets the newcomer");
  pvp.choose("sC", { kind: "run" });
  enter("C", T);
  ok(!!pvp.matchOf("sB") && pvp.matchOf("sB") === pvp.matchOf("sC"), "and those left over meet each other");
  pvp.choose("sC", { kind: "run" });

  // someone whose team stops fitting is dropped at pairing
  enter("B", T);
  w.parties.set("B", UU.slice(0, 3));
  enter("C", T);
  ok(!pvp.matchOf("sB") && warView("B", T).live?.waiting === false && w.said.some((s) => s.startsWith("B: You need a full team")), "a team changed while waiting is checked again");
  // busy elsewhere, or gone
  w.parties.delete("B"); w.busy.add("sB");
  ok(enter("B", T).error === "Finish your battle first.", "not from inside another battle");
  w.busy.delete("sB"); w.offline.add("B");
  ok(!!enter("B", T).error, "nor offline");
}

// The end: prizes
{
  const w = fresh(["A", "a2"], ["B"], ["C"], ["D"]);
  startWar("t2", T + WAR_LENGTH_MS, T);
  // A's clan: A beats B and C; a2 loses three times. B beats C once. D loses once, wins none.
  fight("A", "B"); fight("A", "C");
  fight("B", "a2"); fight("C", "a2"); fight("D", "a2");
  fight("B", "C");
  fight("A", "D");
  // points: Clan A 3 (A 3-0, a2 0-3), Clan B 2 (B 2-1), Clan C 1 (C 1-2), Clan D 1 (D 1-1)
  const before = { A: tokens(w, "A"), B: tokens(w, "B"), C: tokens(w, "C"), D: tokens(w, "D") };
  ok(before.A === 24 && before.B === 16 && before.C === 8 && before.D === 8, "8 a win along the way");
  ok(warView("B", T).live?.standings.map((s) => `${s.clan}:${s.points}`).join() === "Clan A:3,Clan B:2,Clan D:1,Clan C:1", "standings: points, then fewer losses");
  enter("B", T);
  w.offline.add("C"); // gone before the end
  warTick(T + WAR_LENGTH_MS);
  ok(warNow() === null, "at the end, with no match going, the war is settled");
  ok(tokens(w, "C") === before.C && tokens(w, "B") > before.B, "a fighter who is offline at the end gets no prize; one who is online does");
  ok(tokens(w, "A") === 24 + 88 + 25 && w.paid.get("A")?.[TOUR_CREDIT_VOUCHER] === 2, "1st place 88, and the best record 25 and two Credit Vouchers");
  ok(tokens(w, "a2") === 0, "no wins: nothing, however many battles were fought");
  ok(tokens(w, "B") === 16 + 77 && tokens(w, "D") === 8 + 66 && tokens(w, "C") === 8, "2nd 77, 3rd 66; the 4th clan's fighter was offline and gets nothing");
  ok(!w.paid.get("B")?.[TOUR_CREDIT_VOUCHER], "one best record");
  ok(w.news.some((n) => n.includes("is over! 1. Clan A (3)  2. Clan B (2)  3. Clan D (1)")), "the result is announced");
  ok(clanOf("A")?.warPoints === 3 && clanOf("A")?.warWins === 1 && clanOf("B")?.warPoints === 2 && !clanOf("B")?.warWins, "and goes on each clan's record");
  ok(enter("A", T + WAR_LENGTH_MS + 1).error === "There is no Clan War right now.", "nobody fights after it");
}

// The end: a match still going, a war nobody won, the clock
{
  let w = fresh(["A"], ["B"]);
  startWar("t1", T + WAR_LENGTH_MS, T);
  fight("A", "B");
  enter("A", T + 5000); enter("B", T + 5000);
  const m = pvp.matchOf("sA")!;
  warTick(T + WAR_LENGTH_MS);
  ok(warNow() !== null && enter("A", T + WAR_LENGTH_MS).error !== undefined, "a match still going holds the result back, but no new ones start");
  wall = T + WAR_LENGTH_MS + 60_000;
  pvp.choose("sA", { kind: "run" });
  wall = T + 2000;
  ok(m.over && warNow() === null, "when it ends, in the break, the war is settled");
  ok(tokens(w, "A") === 8 + 88 + 25 && tokens(w, "B") === 8 + 77 + 25, "and it counted: one point each, the clan that got there first is 1st, and the level best records share that prize");

  w = fresh(["A"], ["B"]);
  startWar("t1", T + WAR_LENGTH_MS, T);
  enter("A", T + 5000); enter("B", T + 5000);
  warTick(T + WAR_LENGTH_MS + WAR_GRACE_MS);
  ok(warNow() === null && w.news.some((n) => n.includes("No clan scored a point")), "after the break a match still going is left behind");
  pvp.choose("sA", { kind: "run" });
  ok(tokens(w, "B") === 0, "and pays nothing");

  w = fresh(["A"], ["B"]);
  warTick(T - 11 * 60_000);
  ok(!w.news.length, "the clock: nothing eleven minutes before");
  warTick(T - 10 * 60_000); warTick(T - 9 * 60_000);
  ok(w.news.length === 1 && w.news[0] === "The Under Used Clan War starts in 10 minutes.", "ten minutes before, once");
  warTick(T); warTick(T + 5000);
  ok(warNow()?.tier === "t1" && warNow()?.end === T + WAR_LENGTH_MS && w.news.length === 2, "Saturday 17:00: Under Used, for 40 minutes");
  warTick(T + WAR_LENGTH_MS);
  ok(warNow() === null, "over at 17:40");
  warTick(T + 50 * 60_000);
  ok(warNow()?.tier === "t2", "17:50: Over Used");
  settle(T + 51 * 60_000);
  warTick(T + 52 * 60_000);
  ok(warNow() === null, "a war that was settled does not start again");
  warTick(T + 86400_000 * 2);
  ok(warNow() === null, "nothing on a Monday");
}

pvp.resetPvp(); resetWar();
// A restart in the middle of a war
{
  process.env.PP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-war-"));
  const file = path.join(process.env.PP_DATA_DIR, "clanwar.json");
  fresh(["A"], ["B"], ["C"]);
  setWarPersist(true);
  startWar("t2", T + WAR_LENGTH_MS, T);
  ok(fs.existsSync(file), "a war that starts is written down");
  fight("A", "B"); fight("A", "C"); fight("B", "C");
  const before = JSON.stringify(warView("A", T + 5000).live?.standings);
  // the server stops: nothing is left in memory
  pvp.resetPvp(); resetWar();
  const w2 = world();
  setWarDeps(w2.deps);
  ok(warNow() === null && loadWar() && warNow()?.tier === "t2" && warNow()?.end === T + WAR_LENGTH_MS, "after a restart the war is picked up, with its end time");
  const live = warView("A", T + 5000).live;
  ok(JSON.stringify(live?.standings) === before && live?.standings[0].points === 2 && live?.me?.wins === 2 && warView("C", T + 5000).live?.me?.losses === 2, "with the standings and every fighter's record");
  ok(!loadWar(), "it is not picked up twice");
  setWarPersist(true);
  ok(fight("C", "A") && warView("C", T + 6000).live?.me?.wins === 1, "and it goes on: the next match counts");
  settle(T + WAR_LENGTH_MS);
  ok(tokens(w2, "A") === 88 + 25 && tokens(w2, "C") >= 8 && !fs.existsSync(file), "it is settled from what was kept, and the file is gone");
  resetWar();
  ok(!loadWar() && warNow() === null, "nothing to pick up after a war that ended");
  resetWar();
}

// An admin ends a war early (Dev Panel)
{
  resetWar();
  const w = world();
  setWarDeps(w.deps);
  ok(!(await import("./clanwar.js")).endWarNow(wall), "no war, nothing to end");
  startWar("t1", wall + 40 * 60_000, wall);
  ok((await import("./clanwar.js")).endWarNow(wall) && warNow() === null, "a war with no match being fought ends at once");
  resetWar();
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
