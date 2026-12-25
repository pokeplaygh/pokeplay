// Map instances (instances.ts + WorldRoom): run with: npx tsx src/instances.test.ts
// The first part checks the rules; the second starts the real world room on a spare port with a
// cap of 2 and connects bots to it, to check who is sent whom.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.PP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-inst-"));
process.env.PP_INSTANCE_CAP = "2";
const { pickInstance, instanceCounts, describeInstances, instanceCap } = await import("./instances.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const counts = (o: Record<number, number>) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));

// ── The rules ──
ok(instanceCap() === 2, "PP_INSTANCE_CAP sets the cap");
delete process.env.PP_INSTANCE_CAP; ok(instanceCap() === 30, "and it is 30 without it"); process.env.PP_INSTANCE_CAP = "2";
ok(pickInstance(counts({}), 30) === 1, "an empty map: instance 1");
ok(pickInstance(counts({ 1: 29 }), 30) === 1, "29 in instance 1: the next one joins them");
ok(pickInstance(counts({ 1: 30 }), 30) === 2, "30 in instance 1: the 31st goes to instance 2");
ok(pickInstance(counts({ 1: 30, 2: 30, 3: 5 }), 30) === 3, "and so on");
ok(pickInstance(counts({ 1: 29, 2: 30 }), 30) === 1, "instance 1 back at 29: it fills up again first");
ok(pickInstance(counts({ 1: 30, 2: 0, 3: 12 }), 30) === 2, "an emptied instance 2 is filled before 3");
ok(pickInstance(counts({ 1: 3 }), 30, 4) === 4, "an instance asked for with room is given");
ok(pickInstance(counts({ 1: 30, 2: 1 }), 30, 1) === 2, "a full one asked for is not (the lowest with room instead)");
ok(pickInstance(counts({ 1: 30 }), 30, 1, true) === 1, "unless staff ask (following a player in)");
ok(pickInstance(counts({}), 30, 0) === 1 && pickInstance(counts({}), 30, 1000) === 1 && pickInstance(counts({}), 30, 1.5) === 1, "a nonsense instance number is ignored");
const ps = [{ id: "a", map: 1, inst: 1 }, { id: "b", map: 1, inst: 1 }, { id: "c", map: 1, inst: 2 }, { id: "d", map: 7, inst: 1 }];
ok(JSON.stringify([...instanceCounts(ps, 1)]) === "[[1,2],[2,1]]", "trainers are counted per instance of one map");
ok(instanceCounts(ps, 1, "a").get(1) === 1, "leaving out the one being placed");
ok(describeInstances(instanceCounts(ps, 1), 30) === "1: 2/30, 2: 1/30" && describeInstances(new Map(), 30) === "empty", "the /instance summary");

// ── The real room ──
const { Server } = await import("@colyseus/core");
const { WebSocketTransport } = await import("@colyseus/ws-transport");
const { WorldRoom } = await import("./rooms/WorldRoom.js");
const { mapNamed } = await import("./battlecheck.js");
const { Client } = await import("@colyseus/sdk");
const PORT = 25600 + Math.floor(Math.random() * 300);
const server = new Server({ transport: new WebSocketTransport() });
server.define("world", WorldRoom);
await server.listen(PORT);
const PALLET = mapNamed("Pallet Town")!.number, ROUTE1 = mapNamed("Route 1")!.number;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(f: () => boolean, ms = 3000) { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await wait(40); } return f(); }
type Bot = { name: string; room: any; chat: string[] };
const bots: Record<string, Bot> = {};
async function join(name: string, map = PALLET, extra: Record<string, unknown> = {}): Promise<Bot> {
  const room = await new Client(`ws://localhost:${PORT}`).joinOrCreate("world", { name, map, x: 20, y: 20, ...extra });
  const b: Bot = { name, room, chat: [] };
  room.onMessage("chat", (m: any) => b.chat.push(String(m?.text ?? "")));
  room.onMessage("*", () => { /* every other message: not needed here */ });
  bots[name] = b;
  return b;
}
/** The trainer names a bot has been sent, sorted. */
const sees = (b: Bot) => { const out: string[] = []; b.room.state.players?.forEach((p: any) => out.push(p.name)); return out.sort().join(","); };
const mine = (b: Bot) => b.room.state.players?.get(b.room.sessionId);
// Guests are named Player-xxxx by the server; map each bot to the name the room gave it.
const real = (b: Bot) => mine(b)?.name as string;

const A = await join("A"); const B = await join("B"); const C = await join("C");
await until(() => !!mine(A) && !!mine(B) && !!mine(C));
ok(mine(A)?.inst === 1 && mine(B)?.inst === 1 && mine(C)?.inst === 2, "cap 2: the first two share instance 1, the third gets instance 2");
const [nA, nB, nC] = [real(A), real(B), real(C)];
ok(await until(() => sees(A) === [nA, nB].sort().join(",") && sees(B) === [nA, nB].sort().join(",")), "the two in instance 1 are sent each other, and only each other");
ok(await until(() => sees(C) === nC), "the one in instance 2 is sent nobody else");

// Local chat stays in the instance.
A.room.send("chat", { text: "hello local", channel: "local" });
await wait(400);
ok(B.chat.some((t) => t === "hello local") && !C.chat.some((t) => t === "hello local"), "Local chat reaches instance 1 only");

// A seat frees up in instance 1: the next arrival takes it.
await B.room.leave();
await wait(300);
const D = await join("D");
await until(() => !!mine(D));
const nD = real(D);
ok(mine(D)?.inst === 1, "instance 1 back at 1 of 2: the next trainer fills it");
ok(await until(() => sees(A) === [nA, nD].sort().join(",")), "and the one already there is sent the newcomer");

// /instance: a full one is refused.
C.room.send("instance", { n: 1 });
ok(await until(() => C.chat.some((t) => /Instance 1 is full/.test(t))), "a full instance can't be switched into");
ok(mine(C)?.inst === 2, "so the trainer stays where they were");

// Leaving the map frees the seat and the view follows.
A.room.send("move", { map: ROUTE1, x: 10, y: 10, direction: "down", moving: false });
ok(await until(() => mine(A)?.inst === 1 && mine(A)?.map === ROUTE1), "a new map: the lowest instance of it with room");
ok(await until(() => sees(A) === nA && sees(D) === nD), "and the trainers left behind on the old map drop out of each other's view");

// (A refused switch starts no cooldown: only a switch that happens does.)
C.room.send("instance", { n: 1 });
ok(await until(() => mine(C)?.inst === 1), "a seat in instance 1 again: /instance 1 works");
ok(await until(() => sees(C) === [nC, nD].sort().join(",") && sees(D) === [nC, nD].sort().join(",")), "and the two now see each other");
C.room.send("instance", {});
ok(await until(() => C.chat.some((t) => /You are in Instance 1 of Pallet Town/.test(t))), "/instance alone says where you are");

// A non-staff move that names an instance on the same map changes nothing (that is /instance's job).
D.room.send("move", { map: PALLET, x: 21, y: 20, direction: "down", moving: false, inst: 5 });
await wait(400);
ok(mine(D)?.inst === 1, "a player can't hop instances through a move");

// A spectator watches instance 1 of a map.
const S = await join("S", PALLET, { spectate: true });
ok(await until(() => sees(S) === [nC, nD].sort().join(",")), "a spectator is sent instance 1 of the map it watches");
S.room.send("watch", { map: ROUTE1 });
ok(await until(() => sees(S) === nA), "and follows when it looks at another map");

for (const b of Object.values(bots)) { try { await b.room.leave(); } catch { /* gone */ } }
await wait(200);
console.log(fail === 0 ? `✅ ALL PASS — ${pass} passed, 0 failed` : `❌ ${fail} failed, ${pass} passed`);
process.exit(fail === 0 ? 0 : 1);
