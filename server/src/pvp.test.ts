// The Battle Queue, stage 1 (Casual) — run with: npx tsx src/pvp.test.ts
import { PVP_LEVEL, pvpTeamProblem } from "@pn/shared";
import { PvpBattle } from "./server-battle.js";
import { clientIp, stampPeer } from "./ip.js";
import { choose, decline, drop, joinQueue, leaveQueue, liveMatches, matchOf, pvpTeam, queuedIn, queueSize, ready, resetPvp, setSameClan, timeUp, voidAll } from "./pvp.js";
import type { SrvMon } from "./progression.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const stats = (v: number) => ({ hp: v, atk: v, def: v, spa: v, spd: v, spe: v });
const mon = (species: string, moves: string[], extra: Partial<SrvMon> = {}): SrvMon => ({
  species, name: species[0].toUpperCase() + species.slice(1), level: 12, exp: 0, hp: 3, maxHp: 30, shiny: false,
  moves: moves.map((id) => ({ id, pp: 1, maxPp: 20 })), ivs: stats(31), evs: stats(0), nature: "Hardy",
  status: "", happiness: 70, catcher: "t", ...extra,
} as SrvMon);

// The rules
{
  ok(pvpTeamProblem([], "casual") !== null, "an empty team can't enter");
  ok(pvpTeamProblem([mon("pikachu", ["thunderbolt"])], "casual") === null, "one Pokémon may enter Casual");
  ok(/same Pokémon/.test(pvpTeamProblem([mon("pikachu", ["tackle"]), mon("pikachu", ["tackle"])], "casual") ?? ""), "not two of one species");
  ok(/Leftovers/.test(pvpTeamProblem([mon("pikachu", ["tackle"], { heldItem: "Leftovers" }), mon("eevee", ["tackle"], { heldItem: "Leftovers (untradeable)" })], "casual") ?? ""), "not two of one held item");
  ok(pvpTeamProblem([mon("pikachu", ["tackle"]), mon("eevee", ["tackle"])], "casual") === null, "two with no item are fine");
  ok(pvpTeamProblem([mon("mewtwo", ["psychic"])], "casual") === null, "a legendary may enter Casual");
  const six = ["pikachu", "eevee", "snorlax", "gengar", "lapras", "mewtwo"].map((s) => mon(s, ["tackle"]));
  ok(pvpTeamProblem(six, "ranked") === null, "and, as far as this check goes, Ranked (its ban list is clauses.ts's)");
  ok(/full team/.test(pvpTeamProblem(six.slice(0, 5), "ranked") ?? ""), "and Ranked needs six");
}

// The team that enters: Lv100, healthy, full PP, the stored moves
{
  const t = pvpTeam([mon("pikachu", ["thunderbolt", "quickattack"], { shiny: true, heldItem: "Light Ball" })]);
  ok(t[0].level === PVP_LEVEL && t[0].moves.every((m) => m.pp === 20) && t[0].item === "Light Ball" && t[0].shiny === true, "Lv100, full PP, its item and its shine");
  // a challenge between two trainers: each Pokémon at its own level
  const own = pvpTeam([{ ...mon("pikachu", ["thunderbolt"]), level: 23 }, { ...mon("eevee", ["tackle"]), level: 61 }], "own");
  ok(own[0].level === 23 && own[1].level === 61 && own[0].moves[0].pp === own[0].moves[0].maxPp, "asked for their own levels, each keeps its own, still at full PP");
  const fight = new PvpBattle([own, pvpTeam([{ ...mon("rattata", ["tackle"]), level: 7 }], "own")]);
  ok(fight.snapshot(0).me.level === 23 && fight.snapshot(0).foe.level === 7 && fight.snapshot(0).me.hp === fight.snapshot(0).me.maxHp, "and the battle is fought at those levels, at full health");
}

// The battle itself: two sides, each seeing its own
{
  const a = pvpTeam([mon("jolteon", ["thunderbolt"]), mon("eevee", ["tackle"])]);
  const b = pvpTeam([mon("magikarp", ["tackle"], { shiny: true }), mon("snorlax", ["bodyslam"])]);
  const bt = new PvpBattle([a, b]);
  const intim = new PvpBattle([a, pvpTeam([mon("gyarados", ["waterfall"])])]);
  ok(bt.owes(0) && bt.owes(1) && !bt.ended(), "both sides are waited for");
  const s0 = bt.snapshot(0), s1 = bt.snapshot(1);
  ok(s0.me.species === "jolteon" && s0.foe.species === "magikarp" && s1.me.species === "magikarp" && s1.foe.species === "jolteon", "each side sees itself as `me`");
  ok(s0.me.level === 100 && s0.me.hp === s0.me.maxHp && s0.foe.shiny === true && s1.me.shiny === true && s0.me.shiny === false, "Lv100, full health, the shiny one shines for both");
  ok(s0.myMoves.length === 1 && s0.myMoves[0].id === "thunderbolt" && s1.myMoves[0].id === "tackle", "each has its own moves");
  ok(s0.foeParty.length === 2 && s0.myParty.length === 2 && !s0.wait && !s0.needSwitch, "and a count of the other's team");
  ok(intim.opening(0).some((l) => /The foe's Gyarados's Intimidate/.test(l)) && intim.opening(1).some((l) => /^Gyarados's Intimidate/.test(l)), "the opening reads from each side");
  ok(!bt.choose(0, "move", 3).ok && !bt.choose(0, "switch", 0).ok && !bt.choose(0, "switch", 7).ok, "a move it hasn't, the Pokémon already out, a slot that isn't: refused");
  const first = bt.choose(0, "move", 1);
  ok(first.ok && !first.turn && !bt.owes(0) && bt.owes(1), "one choice in: now only the other is waited for");
  ok(!bt.choose(0, "move", 1).ok, "and can't choose twice");
  ok(bt.snapshot(0).wait === true && bt.snapshot(1).wait === false, "the one who chose waits");
  const second = bt.choose(1, "move", 1);
  ok(second.ok && !!second.turn, "the second choice resolves the turn");
  const [v0, v1] = second.turn!.steps;
  const text0 = v0.flatMap((s) => s.events).join(" | "), text1 = v1.flatMap((s) => s.events).join(" | ");
  ok(/Jolteon used Thunderbolt!/.test(text0) && !/The foe's Jolteon/.test(text0), "side 0 reads its own move as its own: " + text0);
  ok(/The foe's Jolteon used Thunderbolt!/.test(text1), "side 1 reads it as the foe's: " + text1);
  // Lv100 Thunderbolt, on a Magikarp: it faints, and its trainer must send the next one
  ok(bt.snapshot(1).needSwitch && bt.owes(1) && !bt.owes(0) && bt.snapshot(0).wait === true, "a knockout: its trainer picks, the other waits");
  ok(v0.some((s) => s.foeHpAfter === 0) && v1.some((s) => s.meHpAfter === 0), "the HP drop is on the right side for each");
  ok(!bt.choose(1, "move", 1).ok && !bt.choose(0, "move", 1).ok, "no moves while a replacement is owed");
  const sw = bt.choose(1, "switch", 1);
  ok(sw.ok && !!sw.turn && /The foe sent out Snorlax!/.test(sw.turn.steps[0].flatMap((s) => s.events).join(" ")) && /Go! Snorlax!/.test(sw.turn.steps[1].flatMap((s) => s.events).join(" ")), "the replacement comes in, told both ways");
  ok(bt.owes(0) && bt.owes(1) && bt.winner() === null, "and the next turn waits for both");
}

// The queue and a whole match
{
  resetPvp();
  const inbox: Record<string, { type: string; msg: any }[]> = { A: [], B: [], C: [] };
  const seat = (sid: string, name: string) => ({ sid, wallet: "w" + sid, name, send: (type: string, msg: unknown) => { inbox[sid].push({ type, msg }); } });
  const last = (sid: string, type: string) => [...inbox[sid]].reverse().find((m) => m.type === type)?.msg;
  const idle = () => false;
  const strong = [mon("mewtwo", ["psychic"])], weak = [mon("magikarp", ["splash"])];

  ok(!!joinQueue("casual", seat("A", "Ann"), [], idle).error, "no team: refused");
  ok(!!joinQueue("casual", seat("A", "Ann"), strong, () => true).error, "in another battle: refused");
  ok(!joinQueue("casual", seat("A", "Ann"), strong, idle).error && queuedIn("A") === "casual" && queueSize("casual") === 1, "Ann waits");
  ok(last("A", "pvp:queue").size === 1, "and is told how many are waiting");
  leaveQueue("A");
  ok(queuedIn("A") === null && last("A", "pvp:queue").mode === null, "she can leave");
  joinQueue("casual", seat("A", "Ann"), strong, idle);
  joinQueue("casual", seat("A", "Ann"), strong, idle);
  ok(queueSize("casual") === 1, "joining twice is one place");
  joinQueue("casual", seat("B", "Bob"), weak, idle);
  ok(queueSize("casual") === 0 && !!matchOf("A") && matchOf("A") === matchOf("B"), "Bob joins: a match");
  ok(last("A", "pvp:found").opponent === "Bob" && last("B", "pvp:found").opponent === "Ann", "each is told who");
  ok(!!joinQueue("casual", seat("A", "Ann"), strong, idle).error, "no queueing during a match");
  ready("A"); ready("B");
  const openA = last("A", "battle:update"), openB = last("B", "battle:update");
  ok(openA.events[0] === "Bob wants to battle!" && openA.snapshot.me.species === "mewtwo" && openB.snapshot.me.species === "magikarp" && openA.left > 0, "the opening, each from their side");
  choose("A", { kind: "potion" });
  ok(/no using items/.test(last("A", "battle:update").events[0]), "no items");
  const before = inbox.B.length;
  choose("A", { kind: "move", arg: 1 });
  ok(inbox.B.length === before, "Ann's choice alone tells Bob nothing");
  choose("B", { kind: "move", arg: 1 });
  const endA = last("A", "battle:update"), endB = last("B", "battle:update");
  ok(endA.result === "win" && endB.result === "lose", "Mewtwo against Magikarp: Ann wins, Bob loses");
  ok(endA.events.at(-1) === "You won the match!" && endB.events.at(-1) === "Ann won the match." && endA.steps.length > 1, "with the turn that did it, and the last line");
  ok(!matchOf("A") && !matchOf("B"), "the match is over for both");

  // forfeit
  joinQueue("casual", seat("A", "Ann"), strong, idle); joinQueue("casual", seat("B", "Bob"), weak, idle);
  const m1 = matchOf("A")!;
  choose("B", { kind: "run" });
  ok(m1.outcome?.winner === 0 && m1.outcome.why === "forfeit" && last("B", "battle:update").result === "lose" && /forfeited/.test(last("A", "battle:update").events[0]), "a forfeit loses");

  // time: only the one waited for loses
  joinQueue("casual", seat("A", "Ann"), strong, idle); joinQueue("casual", seat("B", "Bob"), weak, idle);
  const m2 = matchOf("A")!;
  choose("A", { kind: "move", arg: 1 });
  timeUp(m2);
  ok(m2.outcome?.winner === 0 && m2.outcome.why === "timeout" && last("B", "battle:update").result === "lose", "out of time: the one who hadn't chosen loses");
  joinQueue("casual", seat("A", "Ann"), strong, idle); joinQueue("casual", seat("B", "Bob"), weak, idle);
  const m3 = matchOf("A")!;
  timeUp(m3);
  ok(m3.outcome?.winner === null && last("A", "battle:update").result === "draw" && last("B", "battle:update").result === "draw", "neither chose: a draw");

  // leaving, declining
  joinQueue("casual", seat("A", "Ann"), strong, idle); joinQueue("casual", seat("B", "Bob"), weak, idle);
  const m4 = matchOf("A")!;
  drop("A");
  ok(m4.outcome?.winner === 1 && m4.outcome.why === "left" && last("B", "battle:update").result === "win", "disconnecting loses the match");
  joinQueue("casual", seat("A", "Ann"), strong, idle); joinQueue("casual", seat("B", "Bob"), weak, idle);
  const m5 = matchOf("B")!;
  decline("B");
  ok(m5.outcome?.winner === null && m5.outcome.why === "cancelled" && !matchOf("A"), "a declined match is nobody's loss");
  // …but only before it has begun: after a move, "decline" is a forfeit (it was a way out of a lost match)
  joinQueue("casual", seat("A", "Ann"), strong, idle); joinQueue("casual", seat("B", "Bob"), weak, idle);
  const m5b = matchOf("B")!;
  choose("A", { kind: "move", arg: 1 });
  decline("B");
  ok(m5b.outcome?.winner === 0 && m5b.outcome.why === "forfeit" && !matchOf("B"), "declining a match that is under way loses it");
  // …and a wager can never be called off: the stakes are held and both leads are on show
  joinQueue("casual", seat("A", "Ann"), strong, idle); joinQueue("casual", seat("B", "Bob"), weak, idle);
  const m5c = matchOf("B")!;
  m5c.staked = true;
  decline("B");
  ok(m5c.outcome?.winner === 0 && m5c.outcome.why === "forfeit", "backing out of a staked match before the first move is a forfeit, not a free look");
  // the game is closed by the admin: every match is called off with no result, a wager's hook included
  joinQueue("casual", seat("A", "Ann"), strong, idle); joinQueue("casual", seat("B", "Bob"), weak, idle);
  const m5d = matchOf("B")!;
  m5d.staked = true;
  let hooked: string | undefined;
  m5d.onEnd = (m) => { hooked = `${m.outcome?.winner}:${m.outcome?.why}`; };
  choose("A", { kind: "move", arg: 1 });
  ok(liveMatches().length === 1, "one match is in progress");
  const called = voidAll("The game is closing.");
  ok(called.length === 1 && m5d.outcome?.winner === null && m5d.outcome.why === "cancelled" && hooked === "null:cancelled", "closing the game calls a wager off for nobody (its hook hears: no winner, cancelled)");
  ok(last("A", "battle:update").result === "draw" && last("B", "battle:update").result === "draw" && !matchOf("A") && !matchOf("B") && liveMatches().length === 0, "both are told, and no match is left");
  drop("A");
  ok(m5d.outcome?.winner === null, "leaving afterwards changes nothing");
  // someone busy is passed over, not matched
  joinQueue("casual", seat("A", "Ann"), strong, idle);
  joinQueue("casual", seat("B", "Bob"), weak, (sid) => sid === "A");
  ok(!matchOf("A") && queueSize("casual") === 2, "a player in another battle is not matched");
  joinQueue("casual", seat("C", "Cy"), weak, (sid) => sid === "A");
  ok(!!matchOf("B") && matchOf("B") === matchOf("C") && queuedIn("A") === "casual", "the next two free players are");
  drop("A"); drop("B");
  ok(queueSize("casual") === 0 && !matchOf("C"), "all gone");
  resetPvp();
}

// The original's option: clan mates as opponents
{
  resetPvp();
  const clan: Record<string, string> = { wA: "red", wB: "red", wC: "blue", wD: "red" };
  setSameClan((a, b) => !!clan[a.wallet] && clan[a.wallet] === clan[b.wallet]);
  const seat = (sid: string, off = false) => ({ sid, wallet: "w" + sid, name: sid, rating: 1000, noClanMates: off, send: () => {} });
  const idle = () => false, team = [mon("mewtwo", ["psychic"])];
  joinQueue("casual", seat("A", true), team, idle); joinQueue("casual", seat("B"), team, idle);
  ok(!matchOf("A") && queueSize("casual") === 2, "switched off by one of them: two clan mates are not matched");
  joinQueue("casual", seat("C"), team, idle);
  ok(matchOf("A") === matchOf("C") && !!matchOf("A") && queuedIn("B") === "casual", "the next player from another clan is");
  joinQueue("casual", seat("D"), team, idle);
  ok(!!matchOf("B") && matchOf("B") === matchOf("D"), "both allow it: clan mates meet, as before");
  resetPvp();
  joinQueue("random", seat("A"), [], idle); joinQueue("random", seat("B", true), [], idle);
  ok(!matchOf("A") && queueSize("random") === 2, "the rated queues keep them apart too");
  joinQueue("random", seat("C"), [], idle);
  ok(!!matchOf("C") && queueSize("random") === 1, "and match around them");
  setSameClan(null); resetPvp();
}

// Never matched with someone on the same connection
{
  resetPvp();
  const seat = (sid: string, ip?: string) => ({ sid, wallet: "w" + sid, name: sid, rating: 1000, ip, send: () => {} });
  const idle = () => false, team = [mon("mewtwo", ["psychic"])];
  joinQueue("casual", seat("A", "8.8.8.8"), team, idle); joinQueue("casual", seat("B", "8.8.8.8"), team, idle);
  ok(!matchOf("A") && queueSize("casual") === 2, "two on the same address are not matched");
  joinQueue("casual", seat("C", "9.9.9.9"), team, idle);
  ok(!!matchOf("A") && matchOf("A") === matchOf("C") && queuedIn("B") === "casual", "someone from elsewhere is");
  joinQueue("casual", seat("D"), team, idle);
  ok(!!matchOf("B") && matchOf("B") === matchOf("D"), "an unknown address holds nobody back");
  resetPvp();
  joinQueue("random", seat("A", "8.8.8.8"), [], idle); joinQueue("random", seat("B", "8.8.8.8"), [], idle);
  ok(!matchOf("A") && queueSize("random") === 2, "nor in the rated queues");
  resetPvp();
  // the server stamps the peer; headers are the client's unless the peer is the proxy (this machine)
  const via = (h: Record<string, string>, peer = "127.0.0.1") => ({ headers: { ...h, "x-pp-peer": peer } });
  ok(clientIp(via({})) === undefined && clientIp(undefined) === undefined && clientIp(via({}, "192.168.1.5")) === undefined && clientIp(via({}, "::ffff:10.0.0.2")) === undefined, "a local or private address counts as unknown");
  ok(clientIp({ headers: { "x-forwarded-for": "8.8.8.8" } }) === undefined, "a request the server did not stamp has no address at all");
  ok(clientIp(via({ "x-forwarded-for": "8.8.8.8" })) === "8.8.8.8" && clientIp(via({ "x-forwarded-for": "8.8.8.8" }, "::1")) === "8.8.8.8" && clientIp(via({ "x-forwarded-for": "8.8.8.8" }, "::ffff:127.0.0.1")) === "8.8.8.8", "through the proxy, the address is the one the proxy passes on");
  ok(clientIp(via({ "x-forwarded-for": "1.1.1.1, 8.8.8.8" })) === "8.8.8.8", "of a forwarded chain only the proxy's own entry counts: a client cannot put one in front");
  ok(clientIp(via({ "cf-connecting-ip": "1.2.3.4", "x-real-ip": "1.2.3.4", "x-forwarded-for": "8.8.8.8" })) === "8.8.8.8", "a Cloudflare or real-ip header from the client is ignored");
  ok(clientIp(via({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "1.2.3.4", "x-real-ip": "1.2.3.4" }, "::ffff:8.8.4.4")) === "8.8.4.4", "past the proxy, a player is taken at the address they connect from, whatever they send");
  const req = { headers: { "x-pp-peer": "9.9.9.9" } as Record<string, string>, socket: { remoteAddress: "::ffff:8.8.4.4" } };
  stampPeer(req as any);
  ok(clientIp(req) === "8.8.4.4", "the stamp overwrites a peer header the client sent itself");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
