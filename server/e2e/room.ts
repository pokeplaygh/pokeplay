// End-to-end check of the ROOM wiring, against a real local server: signs in with a throwaway wallet
// (a real signature, a real session token), then drives quests and trainer key items through the
// same messages the client sends. The unit tests cover the rules; this covers that the room calls
// them, stores the result and answers. It is NOT part of the test suite (it needs a server).
//
// Run it against a server on a THROWAWAY data dir, never real saves:
//   cd server && PP_DATA_DIR=$(mktemp -d) PP_SHADOW=1 npx tsx src/index.ts &
//   cd server && npx tsx e2e/room.ts
// Its fake wild Pokémon and fake Giovanni are expected to show up as [battlecheck] lines.
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { loginMessage, STORY_BOSSES } from "@pn/shared";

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
for (const t of ["load", "quest:result", "gift:result", "ach:result", "open:result", "mon:result", "econ", "gm", "fish:xp", "battle:update"]) room.onMessage(t, (m: any) => waiters.get(t)?.shift()?.(m));
room.onMessage("*", () => {});
const ask = (type: string, wait: string, payload: unknown) => { const p = next(wait); room.send(type, payload); return p; };
const intent = (type: string, payload: object) => ask("intent", "quest:result", { type, ...payload });

await ask("load:request", "load", undefined);

// The starter: a brand-new account gets one from the server, once
{
  const pick = (species: string) => ask("intent", "mon:result", { type: "starter", species });
  let s = await pick("mewtwo");
  ok(!!s.error && !s.mon, "Oak doesn't hand out a Mewtwo");
  s = await pick("squirtle");
  ok(s.mon?.species === "squirtle" && s.mon.level === 5 && s.mon.moves.some((m: any) => m.id === "icepunch") && !!s.mon.uid, "a new account gets a Lv5 Squirtle that knows Ice Punch, built by the server");
  const got = await ask("load:request", "load", undefined);
  ok(got?.hasStarter === true && got.party?.length === 1 && got.party[0].uid === s.mon.uid, "it is the stored party, and the starter is on record");
  s = await pick("charmander");
  ok(!!s.error && !s.mon, "a second starter is refused");
}

const mon = { species: "blastoise", name: "Blastoise", level: 90, hp: 300, maxHp: 300, uid: "e2e-1", exp: 729000, moves: [{ id: "surf", pp: 15, maxPp: 15 }], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, nature: "Modest", ability: "Torrent", happiness: 70 };
// A save that CLAIMS a finished quest: the server must not take the client's word for it.
room.send("save", { party: [mon], bag: {}, storage: [], quests: { "0": { status: "active", n: 30, parts: [15, 15] } } });

let r = await intent("quest-complete", { quest: 0 });
ok(!!r.error && !r.reward, "a quest count written by the client's save is ignored: nothing to hand in");
r = await intent("quest-accept", { quest: 0 });
ok(!r.error && r.quests?.["0"]?.n === 0 && r.quests["0"].status === "active", "accepting Milo's quest starts it at 0");
r = await intent("quest-accept", { quest: 0 });
ok(!!r.error, "accepting it twice is refused");
r = await intent("quest-complete", { quest: 0 });
ok(!!r.error, "0 of 30 can't be handed in");

async function fight(start: object): Promise<any> {
  let u = await ask("battle:start", "battle:update", { party: [mon], lead: 0, ...start });
  for (let turn = 0; turn < 40 && !u.result; turn++) u = await ask("battle:choose", "battle:update", { kind: "move", arg: 1 });
  return u;
}
const wildFoe = (species: string) => [{ species, name: species, level: 5, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }];

let u = await fight({ foe: wildFoe("geodude"), map: "Route 1", region: "Kanto" });
ok(u.result === "win" && !u.quests, "a win over another Pokémon moves nothing");
const counts: number[] = [];
for (let i = 0; i < 31; i++) {
  u = await fight({ foe: wildFoe(i < 16 ? "caterpie" : "weedle"), map: "Viridian Forest", region: "Kanto" });
  if (u.result !== "win") { ok(false, `battle ${i} ended ${u.result}`); break; }
  counts.push(u.quests?.["0"]?.n ?? -1);
}
const want = [...Array.from({ length: 15 }, (_, i) => i + 1), -1, ...Array.from({ length: 15 }, (_, i) => i + 16)];
ok(counts.join() === want.join(), `15 Caterpie count 1 to 15, a 16th counts nothing, then 15 Weedle count 16 to 30 (${counts.join(",")})`);

const paidMoney = next("econ");
r = await intent("quest-complete", { quest: 0 });
ok(!r.error && r.reward?.[0]?.item === "Great Ball (untradeable)" && r.quests?.["0"]?.status === "done", "handing it in pays the Great Balls and marks it done");
ok((await paidMoney)?.money >= 1000, "and the 1,000");
r = await intent("quest-complete", { quest: 0 });
ok(!!r.error, "it pays once");

// Trainer key items: Giovanni in the Rocket Hideout, honestly and not
const boss = STORY_BOSSES["Rocket Hideout BF4"];
const fs = await import("node:fs");
const idx = JSON.parse(fs.readFileSync(new URL("../../client/public/maps/index.json", import.meta.url), "utf8"));
const hideout = JSON.parse(fs.readFileSync(new URL(`../../client/public/maps/map${idx["Rocket Hideout BF4"]}.json`, import.meta.url), "utf8"));
const gio = hideout.npcs.find((n: any) => n.name === "Giovanni");
const team = (t: { species: string; level: number }[]) => t.map((m) => ({ species: m.species, name: m.species, level: m.level, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }));
u = await fight({ foe: team([{ species: "magikarp", level: 1 }]), trainer: true, trainerName: "Giovanni", boss: true, map: "Rocket Hideout BF4", region: "Kanto", npcAt: { x: gio.x, y: gio.y } });
ok(u.result === "win" && !u.keyItem, "beating a fake Giovanni (Lv1 Magikarp) pays no Silph Scope");
u = await fight({ foe: team(boss.team), trainer: true, trainerName: "Giovanni", boss: true, map: "Rocket Hideout BF4", region: "Kanto", npcAt: { x: gio.x, y: gio.y } });
ok(u.result === "win" && u.keyItem === "Silph Scope", "beating the real one pays the Silph Scope");
u = await fight({ foe: team(boss.team), trainer: true, trainerName: "Giovanni", boss: true, map: "Rocket Hideout BF4", region: "Kanto", npcAt: { x: gio.x, y: gio.y } });
ok(u.result === "win" && !u.keyItem, "beating him again while holding it pays nothing");

// NPC gifts: Surf from its NPC's map, and Mom's Bike
{
  const gift = (id: string) => ask("intent", "gift:result", { type: "gift", gift: id });
  const mapsDir = new URL("../../client/public/maps/", import.meta.url);
  const has = (n: number, fn: string) => { try { return JSON.parse(fs.readFileSync(new URL(`map${n}.json`, mapsDir), "utf8")).npcs?.some((x: any) => x.customFunction === fn); } catch { return false; } };
  const numbers = Object.values(idx) as number[];
  const surfMap = numbers.find((n) => has(n, "npcSurf"))!, otherMap = numbers.find((n) => !has(n, "npcSurf"))!;
  room.send("move", { map: otherMap, x: 5, y: 5, direction: "down", moving: false });
  let g = await gift("npcSurf");
  ok(!!g.error && !g.item, "Surf can't be had from a map its NPC isn't on");
  room.send("move", { map: surfMap, x: 5, y: 5, direction: "down", moving: false });
  g = await gift("npcSurf");
  ok(g.item === "HM03 - Surf", "on the NPC's own map, the server hands over HM03 - Surf");
  g = await gift("npcSurf");
  ok(!!g.error, "…once");
  g = await gift("goodRod");
  ok(!!g.error, "a rod that is for sale is not handed out");
  g = await gift("momBike");
  ok(g.item === "Bike", "Mom gives the Bike");
  g = await gift("momBike");
  ok(!!g.error, "…once");
}

// Achievements: paid from the stored save, once, and the claimed list can't be written by the client
{
  const claim = () => ask("intent", "ach:result", { type: "achievements" });
  let a = await claim();
  ok(a.done?.join() === "0" && a.rewards?.length === 1, `the starter the server gave pays Starting Your Journey, and nothing else is owed (${a.done})`);
  const cur = await ask("load:request", "load", undefined);
  // The save now says: beat the Kanto Elite Four. It also CLAIMS that one is already paid.
  room.send("save", { ...cur, flags: ["beatKantoE4"], achievementsClaimed: [0, 1] });
  a = await claim();
  ok(a.done?.join() === "1" && a.claimed?.join() === "0,1", `the client's own claimed list is ignored, and Champion I is paid (${a.done})`);
  ok(a.rewards?.some((x: any) => x.item === "1 Day GM Ticket (untradeable)" && x.qty === 1), "Champion I pays its 1 Day GM Ticket");
  // A save that wipes the list must not make them payable again.
  room.send("save", { ...cur, hasStarter: true, flags: ["beatKantoE4"], achievementsClaimed: [], bag: { ...cur.bag, "1 Day GM Ticket (untradeable)": 1, backpack: 1 } });
  a = await claim();
  ok(a.done?.length === 0 && a.claimed?.join() === "0,1", "wiping the list in a save doesn't get them paid twice");
}

// Fishing XP: paid by the server for a hooked Pokémon, never taken from the client's save
let fishTotal = -1;
{
  const enc = JSON.parse(fs.readFileSync(new URL("../../client/public/data/encounters.json", import.meta.url), "utf8"));
  const fishSp = (enc["Route 1"]?.fish ?? enc["*"].fish)[0].species;
  const hooked = { foe: wildFoe(fishSp), map: "Route 1", region: "Kanto", fish: { perfect: false, rod: "Old Rod" } };
  const xpNow = async () => (await ask("load:request", "load", undefined))?.fishingXp ?? 0;
  const cur = await ask("load:request", "load", undefined);
  room.send("save", { ...cur, fishingXp: 5_000_000 });
  ok(await xpNow() === 0, "Fishing XP written into a save by the client is ignored");
  await fight(hooked);
  ok(await xpNow() === 0, "a 'hooked' Pokémon with no line in the water pays no Fishing XP");
  room.send("fishing", { f: true });
  await fight(hooked);
  ok(await xpNow() === 0, "…nor does one hooked the instant the line goes in");
  room.send("fishing", { f: true });
  await new Promise((res) => setTimeout(res, 2000));
  const paid = next("fish:xp");
  await fight(hooked);
  const m = await paid;
  fishTotal = await xpNow();
  ok(m.xp > 0 && m.fishingXp === m.xp && fishTotal === m.xp, `after the rod's bite time, the server pays ${m.xp} Fishing XP and stores it`);
  await fight({ ...hooked, foe: wildFoe("pidgey") });
  ok(await xpNow() === fishTotal, "a land Pokémon called 'hooked' pays none");
  room.send("fishing", { f: false });
}

// Boxes: opened by the server, from the stored bag
{
  const open = (item: string) => ask("intent", "open:result", { type: "open", item });
  let o = await open("Pokemon Box");
  ok(!!o.error && !o.mon, "a Pokemon Box that isn't in the stored bag can't be opened");
  const cur = await ask("load:request", "load", undefined);
  // Stage 3 leaves the bag client-written (shops are stage 4), so this is how a box gets there.
  room.send("save", { ...cur, bag: { ...cur.bag, "Pokemon Box": 1, "Bike Voucher": 1 } });
  o = await open("Pokemon Box");
  ok(!o.error && !!o.mon?.uid && o.mon.level === (o.legendary ? 40 : 5), `opening one gives a Pokémon the server built (${o.mon?.species})`);
  const after = await ask("load:request", "load", undefined);
  ok(!after.bag["Pokemon Box"] && [...after.party, ...after.storage].some((m: any) => m.uid === o.mon.uid), "the box is gone from the stored bag and the Pokémon is in the stored save");
  o = await open("Pokemon Box");
  ok(!!o.error, "it can't be opened twice");
  o = await open("Bike Voucher");
  ok(!o.error && o.items?.[0]?.item === "Bike", "the Bike Voucher is redeemed by the server");
  // Hand the voucher's Bike back, so the bag check below still sees the one Bike from Mom.
  const now = await ask("load:request", "load", undefined);
  room.send("save", { ...now, bag: { ...now.bag, Bike: 1 } });
}

// Fossil revival: the server takes the shards and builds the Pokémon
{
  const revive = (item: string) => ask("intent", "mon:result", { type: "revive", item });
  let f = await revive("Helix Shard");
  ok(!!f.error && !f.mon, "no shards in the stored bag, no fossil");
  const cur = await ask("load:request", "load", undefined);
  room.send("save", { ...cur, bag: { ...cur.bag, "Helix Shard": 130 } });
  f = await revive("Helix Shard");
  ok(f.mon?.species === "omanyte" && f.mon.level === 5 && !!f.mon.uid, "100 Helix Shards revive a Lv5 Omanyte, built by the server");
  const after = await ask("load:request", "load", undefined);
  ok(after.bag["Helix Shard"] === 30 && after.flags?.includes("revivedFossil") && [...after.party, ...after.storage].some((m: any) => m.uid === f.mon.uid),
    "the stored save has 30 shards left, the Omanyte, and the Archaeologist flag");
  f = await revive("Helix Shard");
  ok(!!f.error, "30 shards can't revive another");
}

// The mart: paying and receiving are one step on the server
{
  const before = await ask("load:request", "load", undefined);
  let b = await ask("intent", "econ", { type: "buy", item: "Master Ball" });
  ok(!!b.error && !b.bought, "something the marts don't sell can't be bought");
  b = await ask("intent", "econ", { type: "buy", item: "Poke Ball" });
  const after = await ask("load:request", "load", undefined);
  ok(b.bought === "Poke Ball" && b.delivered === "Poke Ball" && after.money === before.money - 100 && (after.bag["Poke Ball"] ?? 0) === (before.bag["Poke Ball"] ?? 0) + 1,
    "buying a Poke Ball takes ₽100 and puts the ball in the stored bag");
}

// Items whose effect the server applies: it has to see the item go
{
  const load = () => ask("load:request", "load", undefined);
  let cur = await load();
  const pp0 = cur.pp ?? 0;
  // With nothing in the bag, the messages that used to be believed do nothing.
  room.send("intent", { type: "gm:redeem", item: "1 Year GM Ticket" });
  room.send("item:bomb", { enhanced: true });
  room.send("portable:pc", {});
  room.send("boost:use", { kind: "honey", map: "Route 1" });
  room.send("blessing:use", { kind: "world", amount: 20 });
  cur = await load();
  ok(!cur.gmUntil && (cur.pp ?? 0) === pp0, "a GM Ticket, Item Bomb, Portable PC, Honey and blessing that aren't in the bag grant nothing");

  // A ticket in the stored bag, used before any save removes it: taken from the stored bag.
  room.send("save", { ...cur, bag: { ...cur.bag, "1 Day GM Ticket": 2, "Item Bomb": 1 } });
  let gm = await ask("intent", "gm", { type: "gm:redeem", item: "1 Day GM Ticket" });
  let after = await load();
  ok(gm.active === true && after.bag["1 Day GM Ticket"] === 1 && after.gmUntil > Date.now(), "a GM Ticket in the stored bag is taken from it and grants its day");
  // The usual order: the client's save removes the item, then the message arrives.
  const first = after.gmUntil;
  const { "1 Day GM Ticket": _t, ...bagWithout } = after.bag;
  room.send("save", { ...after, bag: bagWithout });
  gm = await ask("intent", "gm", { type: "gm:redeem", item: "1 Day GM Ticket" });
  after = await load();
  ok(gm.until > first && !after.bag["1 Day GM Ticket"], "one a save just removed from the bag is honoured too, and adds its day");
  room.send("intent", { type: "gm:redeem", item: "1 Day GM Ticket" });
  cur = await load();
  ok(cur.gmUntil === after.gmUntil, "a third redeem, with both tickets gone, grants nothing");
  // An Item Bomb that is really there pays its Philanthropist Points, once.
  room.send("item:bomb", { enhanced: false });
  room.send("item:bomb", { enhanced: false });
  cur = await load();
  ok(cur.pp > pp0 && cur.pp < pp0 + 6000 && !cur.bag["Item Bomb"], `one Item Bomb pays once, however often it is sent (${cur.pp - pp0} PP)`);
}

// Casino: the coins a spin wins go into the stored bag without the client adding anything
{
  // Bankroll first, so a run of losing spins can't end the test: sell gemstones to the Mining Vendor.
  const cur = await ask("load:request", "load", undefined);
  room.send("save", { ...cur, bag: { ...cur.bag, "Rainbow Gemstone": 10 } });
  const sold = await ask("intent", "econ", { type: "sell", item: "Rainbow Gemstone", qty: 10 });
  ok(sold.sold === "Rainbow Gemstone" && sold.money === cur.money + 200_000, "selling 10 Rainbow Gemstones credits ₽200,000 and takes them from the stored bag");
  let won = 0, spins = 0, last: any;
  for (; spins < 150 && won === 0; spins++) {
    last = await ask("intent", "econ", { type: "slots", amount: 1000 });
    if (!last.slots) break;
    won += last.slots.coinsWon;
  }
  const after = await ask("load:request", "load", undefined);
  ok(won > 0 && (after.bag["Casino Token"] ?? 0) === won, `a winning spin puts its ${won} coins in the stored bag (${spins} spins${last?.error ? `, stopped: ${last.error}` : ""})`);
  ok(after.money === last.money, "and the bets came off the stored money");
}

// What the server has stored, read back
const stored = await ask("load:request", "load", undefined);
ok(stored?.fishingXp === fishTotal, "the stored save has the Fishing XP the server paid");
ok(stored?.achievementsClaimed?.join() === "0,1" && stored?.bag?.["1 Day GM Ticket (untradeable)"] === 1, "the stored save has both achievements ticked off and one GM ticket");
ok(stored?.quests?.["0"]?.status === "done" && (stored?.flags ?? []).includes("quest:0"), "the stored save has the quest done, and its flag");
ok(stored?.bag?.["Great Ball (untradeable)"] === 10 && stored?.bag?.["Silph Scope"] === 1 && stored?.bag?.["HM03 - Surf"] === 1 && stored?.bag?.Bike === 1,
  `the stored bag holds the Great Balls, the Silph Scope, Surf and the Bike (${JSON.stringify(stored?.bag)})`);

// The Altering Cave pass: the ticket starts it, on the server's clock, and a save can't
{
  const use = () => ask("intent", "mon:result", { type: "altering" });
  let now = await ask("load:request", "load", undefined);
  room.send("save", { ...now, alteringUntil: Date.now() + 999 * 3600_000 });
  await new Promise((r) => setTimeout(r, 150));
  now = await ask("load:request", "load", undefined);
  ok(!(now.alteringUntil > Date.now()), "a save claiming an Altering Cave pass doesn't get one");
  let a = await use();
  ok(!!a.error && !a.until, "nor does using a ticket you don't have");
  room.send("save", { ...now, bag: { ...now.bag, "Altering Cave Ticket": 2 } });
  await new Promise((r) => setTimeout(r, 150));
  a = await use();
  const day = 24 * 3600_000;
  ok(!a.error && Math.abs(a.until - (Date.now() + day)) < 60_000, "a ticket starts a 24-hour pass");
  now = await ask("load:request", "load", undefined);
  ok(now.alteringUntil === a.until && now.bag["Altering Cave Ticket"] === 1, "the pass is stored and one ticket is gone");
  a = await use();
  ok(!!a.error && now.bag["Altering Cave Ticket"] === 1, "a second ticket isn't burned while the pass is running");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
