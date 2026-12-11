// The battle bot: a scripted player against a real local server. It signs in with a throwaway
// wallet and plays wild and trainer battles through the same messages the client sends: fighting,
// switching, healing, throwing balls and running. The unit tests cover each rule on its own; this
// covers that a whole battle, start to result, still behaves once they are all wired together.
// It is NOT part of the unit test suite (it needs a server).
//
// Run every end-to-end script, each on its own throwaway data dir:   bash server/e2e/all.sh
// Or this one alone:
//   cd server && PP_DATA_DIR=$(mktemp -d) PP_SHADOW=1 npx tsx src/index.ts &
//   cd server && npx tsx e2e/bot.ts
// Its made-up encounters are expected to show up as [battlecheck] lines in the server's log.
//
// Everything asserted here is CERTAIN, not likely: a check that fails one run in a hundred would
// teach everyone to ignore it. Odds are the unit tests' job.
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { loginMessage } from "@pn/shared";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m); } };

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const wallet = base58(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
const ts = Date.now();
const sig = crypto.sign(null, Buffer.from(loginMessage(wallet, ts)), privateKey).toString("base64");
const session = await (await fetch("http://localhost:2568/profile/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, ts, sig }) })).json();
ok(typeof session.token === "string", "signed in with a throwaway wallet");

const room: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token: session.token, map: 1, x: 25, y: 26 });
const waiters = new Map<string, ((m: any) => void)[]>();
const next = (type: string) => new Promise<any>((res, rej) => {
  waiters.set(type, [...(waiters.get(type) ?? []), res]);
  setTimeout(() => rej(new Error(`timed out waiting for ${type}`)), 10_000);
});
for (const t of ["load", "mon:result", "battle:update"]) room.onMessage(t, (m: any) => waiters.get(t)?.shift()?.(m));
room.onMessage("*", () => {});
const ask = (type: string, wait: string, payload: unknown) => { const p = next(wait); room.send(type, payload); return p; };

await ask("load:request", "load", undefined);
await ask("intent", "mon:result", { type: "starter", species: "squirtle" });

const ivs = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const mv = (...ids: string[]) => ids.map((id) => ({ id, pp: 20, maxPp: 20 }));
let uid = 0;
const mine = (species: string, level: number, moves: string[], o: object = {}) =>
  ({ species, name: species, level, hp: 300, maxHp: 300, uid: `bot-${++uid}`, exp: level ** 3, moves: mv(...moves), ivs, evs, nature: "Hardy", status: "", happiness: 70, ...o });
const wild = (species: string, level: number, moves: string[] = ["tackle"]) => [{ species, name: species, level, hp: 0, maxHp: 0, moves: mv(...moves), canBeElite: false }];

const blastoise = mine("blastoise", 90, ["surf", "growl"]);
const gengar = mine("gengar", 90, ["shadowball"]);
const karp = mine("magikarp", 100, ["splash"]);
const bag = { "Poke Ball": 50, "Quick Ball": 10, "Ultra Ball": 50, "Master Ball": 5, Potion: 10 };
room.send("save", { party: [blastoise, gengar, karp], bag, storage: [] });

const start = (party: object[], foe: object[], o: object = {}) => ask("battle:start", "battle:update", { party, lead: 0, foe, map: "Route 1", region: "Kanto", ...o });
const act = (choice: object) => ask("battle:choose", "battle:update", choice);
const move = (slot = 1) => act({ kind: "move", arg: slot });
async function win(u: any): Promise<any> { for (let t = 0; t < 40 && !u.result; t++) u = await move(1); return u; }

// --- a plain win
let u = await start([blastoise], wild("pidgey", 5));
ok(!u.result && u.snapshot?.foe?.species === "pidgey" && u.snapshot.me.species === "blastoise" && u.snapshot.myMoves?.length === 2, "a wild battle opens with both sides and the lead's moves");
u = await win(u);
ok(u.result === "win" && u.grant?.xp > 0 && Array.isArray(u.partyState) && Array.isArray(u.drops), `beating it is a win that pays EXP (${u.grant?.xp})`);
const route1Xp = u.grant?.xp;

// --- where it was fought: N Castle pays half as much EXP again
u = await win(await start([blastoise], wild("pidgey", 5), { map: "N Castle", region: "Unova" }));
ok(u.result === "win" && Math.abs(u.grant?.xp - route1Xp * 1.5) <= 1, `the same Pidgey in N Castle pays x1.5 EXP (${route1Xp} -> ${u.grant?.xp})`);

// --- balls
u = await start([blastoise], wild("pidgey", 5));
u = await act({ kind: "ball", ball: "Quick Ball" });
ok(u.result === "caught" && u.caught === true && u.shakes === 3 && u.caughtMon?.species === "pidgey" && !!u.caughtMon.uid, "a Quick Ball on the first turn catches a common Pokémon, after three shakes, and the server builds it");
ok(u.caughtMon?.level === 5 && u.caughtMon.moves?.length > 0 && !!u.caughtMon.nature && !!u.caughtMon.ivs, "the caught Pokémon has its level, moves, nature and IVs");

u = await start([blastoise], wild("mewtwo", 70, ["confusion"]));
ok(u.snapshot?.foe?.species === "mewtwo", "a Legendary can be met");
let r = await act({ kind: "run" });
ok(!r.result && r.events?.includes("Can't escape!"), "running from a Legendary fails, and the fight goes on");
r = await act({ kind: "ball", ball: "Poke Ball" });
ok(r.caught ? r.shakes === 3 : (r.shakes >= 0 && r.shakes <= 2 && !r.result && r.events?.includes("The Pokémon broke free!")), `a Poké Ball at a full-HP Legendary shakes ${r.shakes} and ${r.caught ? "holds (a 1 in 255 day)" : "breaks"}`);
if (!r.caught) {
  r = await act({ kind: "ball", ball: "Master Ball" });
  ok(r.result === "caught" && r.caughtMon?.species === "mewtwo" && r.caughtMon.level === 40, "a Master Ball catches it, and it comes down to level 40");
}

// --- a rare wild keeps to the fight; an ordinary one may leave
u = await start([blastoise], wild("mewtwo", 5, ["teleport", "selfdestruct", "explosion", "memento"]));
for (let t = 0; t < 6 && !u.result; t++) u = await move(2); // Growl: nothing that could end it from our side
ok(!u.result && u.snapshot?.foe?.hp > 0, "a Legendary sent in with Teleport, Self-Destruct, Explosion and Memento is still there six turns on");
r = await act({ kind: "ball", ball: "Master Ball" });
ok(r.result === "caught", "…and can be caught");
u = await start([blastoise], wild("abra", 5, ["teleport"]));
for (let t = 0; t < 3 && !u.result; t++) u = await move(2);
ok(u.result === "run", "an ordinary Abra still teleports away");

// --- running
u = await start([gengar], wild("pidgey", 5));
r = await act({ kind: "run" });
ok(r.result === "run" && r.events?.includes("Got away safely!"), "a Ghost type always gets away from an ordinary wild");

// --- switching and healing
u = await start([blastoise, gengar], wild("snorlax", 30, ["tackle"]));
r = await act({ kind: "switch", arg: 1 });
ok(r.snapshot?.me?.species === "gengar" && !r.result, "switching brings the other Pokémon in");
r = await act({ kind: "potion", item: "Potion", heal: 20 });
ok(r.events?.includes("Your Pokémon regained health!") && !r.result, "a Potion is used, and costs the turn");
u = await win(r);
ok(u.result === "win", "…and the battle can still be won");

// --- a trainer battle: no bag, no running, no catching
const foeTeam = [{ species: "rattata", name: "rattata", level: 5, hp: 0, maxHp: 0, moves: mv("tackle") }, { species: "pidgey", name: "pidgey", level: 5, hp: 0, maxHp: 0, moves: mv("tackle") }];
u = await start([blastoise], foeTeam, { trainer: true, trainerName: "Youngster Bot" });
r = await act({ kind: "run" });
ok(!r.result && r.events?.[0] === "There's no running from a Trainer battle!", "running from a trainer is refused");
r = await act({ kind: "potion", item: "Potion", heal: 20 });
ok(!r.result && r.events?.[0] === "There's no using items in a Trainer battle!", "so is the bag");
r = await act({ kind: "ball", ball: "Master Ball" });
ok(!r.caught && r.result !== "caught", "and a ball does not catch a trainer's Pokémon");
u = await win(r);
ok(u.result === "win" && u.grant?.xp > 0, "beating both of the trainer's Pokémon wins the battle");

// --- places with rules of their own
u = await start([gengar], wild("pidgey", 5), { map: "Route 226", region: "Sinnoh" });
r = await act({ kind: "run" });
ok(!r.result && r.events?.includes("Can't escape!"), "nobody runs in the Battle Zone, a Ghost type included");
u = await win(r);
u = await win(await start([blastoise], wild("pidgey", 5), { map: "Route 226", region: "Sinnoh" }));
ok(u.result === "win" && Math.abs(u.grant?.xp - route1Xp * 1.5) <= 1, `a Battle Zone Pidgey pays x1.5 EXP (${route1Xp} -> ${u.grant?.xp})`);
u = await start([gengar], wild("pidgey", 5), { map: "Ancient Cave R1", region: "Hoenn" });
r = await act({ kind: "run" });
ok(!r.result && r.events?.includes("Can't escape!"), "nor in the Ancient Cave");
await win(r);

// --- Smoke Ball: always away, but not from a rare wild
const smoker = mine("slowpoke", 5, ["growl"], { item: "Smoke Ball", heldItem: "Smoke Ball" });
let away = 0;
for (let i = 0; i < 25; i++) { await start([smoker], wild("jolteon", 60)); r = await act({ kind: "run" }); if (r.result === "run") away++; else await act({ kind: "ball", ball: "Master Ball" }); }
ok(away === 25, `a slow level 5 Pokémon with a Smoke Ball gets away 25 times out of 25 (${away})`);
u = await start([smoker], wild("mewtwo", 5, ["confusion"]));
r = await act({ kind: "run" });
ok(!r.result && r.events?.includes("Can't escape!"), "the Smoke Ball does not get you away from a Legendary");
await act({ kind: "ball", ball: "Master Ball" });

// --- your own Teleport
const kazam = mine("alakazam", 90, ["teleport", "growl"]);
u = await start([kazam], wild("mewtwo", 5, ["confusion"]));
r = await move(1);
ok(r.result === "run" && r.events?.some((e: string) => /Teleport/.test(e)), "your own Teleport leaves a wild battle, a Legendary's too");
u = await start([kazam], wild("pidgey", 5), { map: "Route 226", region: "Sinnoh" });
r = await move(1);
ok(!r.result, "but not in a no-run place");
await act({ kind: "ball", ball: "Master Ball" });

// --- no wild blows itself up
u = await start([blastoise], wild("electrode", 5, ["selfdestruct", "explosion"]));
for (let t = 0; t < 6 && !u.result; t++) u = await move(2);
ok(!u.result && u.snapshot?.foe?.hp > 0, "a wild Electrode sent in with Self-Destruct and Explosion is still there six turns on");
await win(u);

// --- Hunter Charm: no EXP, no money, and 50 a time
{
  const hunter = mine("blastoise", 90, ["surf"], { item: "Hunter Charm", heldItem: "Hunter Charm" });
  room.send("save", { party: [hunter], bag, storage: [] }); // the EXP is shared out over the STORED party
  await new Promise((res) => setTimeout(res, 300));
  const before = (await ask("load:request", "load", undefined)).money ?? 0;
  u = await win(await start([hunter], wild("pidgey", 5)));
  const after = (await ask("load:request", "load", undefined)).money ?? 0;
  ok(u.result === "win" && Array.isArray(u.grant?.shares) && u.grant.shares.length === 0, `a Hunter Charm lead earns no EXP (${JSON.stringify(u.grant?.shares)})`);
  ok(before >= 50 && after === before - 50, `and the encounter costs 50 with no prize (${before} -> ${after})`);
}

// --- /battle: one trainer challenges another, who accepts
{
  const kp = crypto.generateKeyPairSync("ed25519");
  const w2 = base58(kp.publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const t2 = Date.now();
  const s2 = crypto.sign(null, Buffer.from(loginMessage(w2, t2)), kp.privateKey).toString("base64");
  const sess2 = await (await fetch("http://localhost:2568/profile/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: w2, ts: t2, sig: s2 }) })).json();
  const room2: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token: sess2.token, map: 1, x: 26, y: 26 });
  const heard: Record<string, any[]> = { a: [], b: [] };
  const found: Record<string, any> = {};
  room.onMessage("chat", (m: any) => heard.a.push(m)); room2.onMessage("chat", (m: any) => heard.b.push(m));
  room.onMessage("pvp:found", (m: any) => { found.a = m; }); room2.onMessage("pvp:found", (m: any) => { found.b = m; });
  room2.onMessage("*", () => {});
  const got2 = new Promise<any>((res) => room2.onMessage("mon:result", res));
  room2.send("load:request"); room2.send("intent", { type: "starter", species: "charmander" });
  await got2;
  room.send("save", { party: [blastoise, gengar, karp], bag, storage: [] });
  const pause = (ms = 400) => new Promise((res) => setTimeout(res, ms));
  await pause();
  const said = (who: "a" | "b", re: RegExp) => heard[who].some((m) => re.test(String(m?.text ?? "")));
  const name2 = `Player-${room2.sessionId.slice(0, 4)}`;
  room.send("pvp:challenge", { name: "Nobody-At-All" }); await pause();
  ok(said("a", /not online/), "challenging someone who is not online says so");
  room.send("pvp:accept", {}); await pause();
  ok(said("a", /no challenge to accept/) && !found.a, "/accept with nothing to accept does nothing");
  room.send("pvp:challenge", { name: name2.toUpperCase() }); await pause();
  ok(said("a", /You challenged/) && said("b", /challenges you to a battle/), "a challenge reaches the other trainer, whatever the capitals");
  room2.send("pvp:decline", {}); await pause();
  ok(said("a", /declined your challenge/) && !found.a && !found.b, "declining tells the challenger, and no match starts");
  room.send("pvp:challenge", { name: name2 }); await pause();
  room2.send("pvp:accept", {}); await pause(800);
  ok(found.a?.mode === "casual" && found.b?.mode === "casual" && found.a.opponent === name2, `accepting starts a Casual match for both (${JSON.stringify(found.a)})`);
  room2.leave(); await pause(800); // the match ends when one side leaves
}

// --- losing
u = await start([mine("magikarp", 1, ["splash"], { hp: 5, maxHp: 5 })], wild("snorlax", 60, ["bodyslam"]));
for (let t = 0; t < 10 && !u.result; t++) u = await move(1);
ok(u.result === "lose", "a Pokémon that cannot win loses");

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
room.leave();
process.exit(fail === 0 ? 0 : 1);
