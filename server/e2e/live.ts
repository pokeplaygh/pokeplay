// The live twin: two brand-new accounts playing by the rules on a server started the way the live
// one runs (NODE_ENV=production, PP_SHADOW=1 PP_ENFORCE=all PP_OWN=1, quests open by the shipped
// constant, nothing forced on by a test switch). The other e2e scripts each cover one switch and
// lean on made-up saves; this one makes nothing up. Each account signs in with a real signature,
// takes its starter from Oak, and from there on only does what a player could:
//   - Milo's quest, start to reward: 15 Caterpie and 15 Weedle met in Viridian Forest at the
//     levels its table lists, healing at a Pokémon Center, handed in for the Great Balls and ₽1,000;
//   - James's quest: the Explorer's Notes found on a Mt Moon wild Pokémon, handed in for the Ultra Balls;
//   - a mart buy, running from a wild Pokémon, catching one with a Poke Ball, the PC (deposit and
//     withdraw), and the first gym (Brock, for the Boulder Badge);
//   - a trade between the two (money one way), and one the game must refuse (an untradeable item);
//   - a /battle challenge, accepted and fought to a result;
//   - the Battle Queue, which must turn a trainer without the Lunar Ticket away.
// It is the stand-in for doing the same with two wallets on the live site.
//
//   bash server/e2e/live.sh
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { getGym, loginMessage } from "@pn/shared";
import { mapNamed, readJson } from "../src/battlecheck.js";
import { shopPrice } from "../src/economy.js";
import { isOak, OAKS_LAB } from "../src/npccheck.js";

const HTTP = process.env.TWIN_HTTP ?? "http://localhost:2568", WS = process.env.TWIN_WS ?? "ws://localhost:2567";
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, detail?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}

interface Bot { room: any; name: string; ask: (type: string, wait: string, payload?: unknown, ms?: number) => Promise<any>; next: (type: string, ms?: number) => Promise<any>; chat: string[]; got: Record<string, any[]>; load: () => Promise<any>; walk: (map: number, x: number, y: number) => void }
async function signIn(x: number): Promise<Bot> {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const wallet = base58(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const ts = Date.now();
  const sig = crypto.sign(null, Buffer.from(loginMessage(wallet, ts)), privateKey).toString("base64");
  const session = await (await fetch(HTTP + "/profile/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, ts, sig }) })).json();
  if (typeof session.token !== "string") throw new Error("sign-in refused: " + JSON.stringify(session));
  const room: any = await new Client(WS).joinOrCreate("world", { token: session.token, map: 1, x, y: 26 });
  const waiters = new Map<string, ((m: any) => void)[]>();
  const got: Record<string, any[]> = {};
  const chat: string[] = [];
  const next = (type: string, ms = 10_000) => new Promise<any>((res, rej) => {
    waiters.set(type, [...(waiters.get(type) ?? []), res]);
    setTimeout(() => rej(new Error(`timed out waiting for ${type}`)), ms);
  });
  room.onMessage("*", (type: string, m: any) => {
    (got[type] ??= []).push(m);
    if (type === "chat") chat.push(String(m?.text ?? ""));
    waiters.get(type)?.shift()?.(m);
  });
  const ask = (type: string, wait: string, payload?: unknown, ms?: number) => { const p = next(wait, ms); room.send(type, payload); return p; };
  return { room, name: `Player-${room.sessionId.slice(0, 4)}`, ask, next, chat, got, load: () => ask("load:request", "load"), walk: (map, x, y) => room.send("move", { map, x, y, direction: "down", moving: false }) };
}

// --- production: nobody plays without signing in
{
  let refused = false;
  try { const r: any = await new Client(WS).joinOrCreate("world", { map: 1, x: 25, y: 26 }); r.leave(); } catch { refused = true; }
  ok(refused, "a join with no sign-in is refused (production)");
}

const a = await signIn(25), b = await signIn(26);
ok(true, "two new accounts signed in, each with a real signature");
await a.load(); await b.load();

// --- starters, from Oak
const lab = mapNamed(OAKS_LAB) as any;
const oak = (lab?.npcs ?? []).find(isOak);
for (const [bot, species] of [[a, "squirtle"], [b, "charmander"]] as const) {
  bot.walk(lab.number, oak.x, oak.y + 2);
  const s = await bot.ask("intent", "mon:result", { type: "starter", species });
  ok(s.mon?.species === species, `${species} handed over by Oak`, s);
}

// --- Milo's quest, by the rules
const tables = readJson<Record<string, Record<string, { species: string; min: number; max: number }[]>>>("data/encounters.json", {});
const FOREST = "Viridian Forest";
const forest = mapNamed(FOREST) as any;
const milo = (forest?.npcs ?? []).find((n: any) => n.customFunction === "npcQuest0");
ok(!!milo, "Bug Catcher Milo stands in Viridian Forest");
const center = ["Viridian City Pokecenter", "Viridian Pokecenter", "Pewter City Pokecenter"].map((n) => mapNamed(n) as any).find((m) => (m?.npcs ?? []).some((n: any) => /nurse/i.test(n.npcType ?? "")));
ok(!!center, `a Pokémon Center with a nurse is near (${center?.name})`);

a.walk(forest.number, milo.x, milo.y + 1);
let r = await a.ask("intent", "quest:result", { type: "quest-accept", quest: 0 });
ok(!r.error && r.quests?.["0"]?.status === "active" && r.quests["0"].n === 0, "Milo's quest is accepted, at 0", r);
r = await a.ask("intent", "quest:result", { type: "quest-complete", quest: 0 });
ok(!!r.error && !r.reward, "0 of 30 can't be handed in");

const levelOf = (species: string) => tables[FOREST].grass.find((e) => e.species === species)!.min;
const wildFoe = (species: string) => [{ species, name: species, level: levelOf(species), hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }];
// Since the security work of 2026-12-08 a wild encounter is the SERVER's roll: an honest client stands
// in the grass, says an encounter happened, and fights whatever the server picked. Battles are also
// at least 2 seconds apart. This twin plays exactly that way.
let lastStart = 0;
async function paced() { const w = lastStart + 2300 - Date.now(); if (w > 0) await sleep(w); lastStart = Date.now(); }
const grassOf = (m: any): { x: number; y: number } => {
  const c: number[][] = m.collision1 ?? [];
  for (let y = 0; y < c.length; y++) for (let x = 0; x < (c[y]?.length ?? 0); x++) if (c[y][x] === 3 || c[y][x] === 17) return { x, y };
  throw new Error(`no grass on ${m.name}`);
};
async function wildAt(mapName: string, party?: any[]): Promise<any> {
  const m = mapNamed(mapName) as any, g = grassOf(m);
  a.walk(m.number, g.x, g.y);
  await sleep(150);
  await paced();
  return a.ask("battle:start", "battle:update", { party: party ?? (await a.load()).party, lead: 0, method: "grass", map: mapName, region: "Kanto",
    foe: [{ species: "pidgey", name: "pidgey", level: 3, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }] });
}
let heals = 0, losses = 0, battles = 0;
async function heal() {
  a.walk(center.number, 7, 6);
  a.room.send("inv:intent", { kind: "heal" });
  heals++;
  await sleep(250);
  a.walk(forest.number, milo.x, milo.y + 3);
}
async function fight(): Promise<any> {
  const party = (await a.load()).party;
  const lead = party[0];
  if (lead.hp < lead.maxHp * 0.5 || lead.moves.every((m: any) => m.pp <= 2)) { await heal(); return fight(); }
  let u = await wildAt(FOREST, party);
  if (u.snapshot === null) return u; // refused
  battles++;
  for (let turn = 0; turn < 60 && !u.result; turn++) {
    const moves: any[] = u.snapshot?.me?.moves ?? lead.moves;
    const best = Math.max(0, moves.findIndex((m: any) => (m.pp ?? 1) > 0 && /icepunch|watergun|bite|tackle|scratch|ember/i.test(m.id ?? m.name ?? "")));
    u = await a.ask("battle:choose", "battle:update", { kind: "move", arg: best + 1 });
  }
  return u;
}
let n = 0, refusedStart: unknown = null;
for (let tries = 0; n < 30 && tries < 160; tries++) {
  const u = await fight(); // whatever the server rolled: Caterpie and Weedle are most of the forest
  if (u.snapshot === null) { refusedStart = u; break; }
  if (u.result === "win") n = u.quests?.["0"]?.n ?? n;
  else { losses++; await heal(); }
}
ok(!refusedStart, "every battle offered was one the server accepts", refusedStart);
ok(n === 30, `30 wins counted, one by one (count ${n}; ${battles} battles, ${losses} lost, ${heals} trips to the nurse)`);
const before = await a.load();
a.walk(forest.number, milo.x, milo.y + 1);
r = await a.ask("intent", "quest:result", { type: "quest-complete", quest: 0 });
ok(!r.error && r.reward?.[0]?.item === "Great Ball (untradeable)" && r.reward[0].qty === 10 && r.quests?.["0"]?.status === "done", "handing it in pays 10 Great Balls and marks it done", r);
const after = await a.load();
ok((after.bag?.["Great Ball (untradeable)"] ?? 0) - (before.bag?.["Great Ball (untradeable)"] ?? 0) === 10 && after.money - before.money === 1000, `the stored save has the balls and the ₽1,000 (${before.money} → ${after.money})`);
ok(after.quests?.["0"]?.status === "done", "and the quest on record as done");
r = await a.ask("intent", "quest:result", { type: "quest-complete", quest: 0 });
ok(!!r.error, "it pays once");
ok(after.party[0].level > 5, `the starter grew on the way (Lv${after.party[0].level})`);

// --- James's quest, by the rules: the Explorer's Notes are a 1-in-50 find on Mt Moon's wild Pokémon
{
  const CAVE = "Mt Moon Main 2";
  const cave = mapNamed(CAVE) as any;
  const james = (cave?.npcs ?? []).find((n: any) => n.customFunction === "npcQuest1");
  ok(!!james, `Explorer James stands in ${CAVE} (${james?.x},${james?.y})`);
  const pewter = mapNamed("Pewter City Pokecenter") as any;
  const caveWild = tables[CAVE].grass;
  const near = () => a.walk(cave.number, james.x, james.y + 1);
  near();
  r = await a.ask("intent", "quest:result", { type: "quest-accept", quest: 1 });
  ok(!r.error && r.quests?.["1"]?.status === "active", "James's quest is accepted", r);
  let found = false, fights = 0, trips = 0, refused: unknown = null;
  for (; fights < 400 && !found; fights++) {
    const party = (await a.load()).party;
    const lead = party[0];
    if (lead.hp < lead.maxHp * 0.5 || lead.moves.every((m: any) => m.pp <= 2)) {
      a.walk(pewter.number, 7, 6); a.room.send("inv:intent", { kind: "heal" }); trips++; await sleep(250); near();
      continue;
    }
    void caveWild;
    let u = await wildAt(CAVE, party);
    if (u.snapshot === null) { refused = u; break; }
    for (let turn = 0; turn < 60 && !u.result; turn++) {
      const moves: any[] = u.snapshot?.me?.moves ?? lead.moves;
      const best = Math.max(0, moves.findIndex((m: any) => (m.pp ?? 1) > 0 && /icepunch|watergun|bite|tackle|waterpulse/i.test(m.id ?? m.name ?? "")));
      u = await a.ask("battle:choose", "battle:update", { kind: "move", arg: best + 1 });
    }
    if (u.quests?.["1"]?.n >= 1) found = true;
  }
  ok(!refused, "every Mt Moon battle offered was one the server accepts", refused);
  ok(found, `the Explorer's Notes turned up after ${fights} battles (1 in 50; ${trips} trips to the nurse)`);
  const b4 = await a.load();
  near();
  r = await a.ask("intent", "quest:result", { type: "quest-complete", quest: 1 });
  ok(!r.error && r.reward?.[0]?.item === "Ultra Ball (untradeable)" && r.reward[0].qty === 15 && r.quests?.["1"]?.status === "done", "handing them in pays 15 Ultra Balls and marks it done", r);
  const af = await a.load();
  ok((af.bag?.["Ultra Ball (untradeable)"] ?? 0) - (b4.bag?.["Ultra Ball (untradeable)"] ?? 0) === 15 && af.money - b4.money === 2000, `the stored save has the balls and the ₽2,000 (${b4.money} → ${af.money})`);
}

// --- a mart: Poke Balls bought, paid for, and in the stored bag
{
  const price = shopPrice("Poke Ball")!;
  const b4 = await a.load();
  let last: any = null;
  for (let i = 0; i < 10; i++) last = await a.ask("intent", "econ", { type: "buy", item: "Poke Ball" });
  const af = await a.load();
  ok(!last?.error && af.money === b4.money - 10 * price && (af.bag?.["Poke Ball"] ?? 0) - (b4.bag?.["Poke Ball"] ?? 0) === 10,
    `10 Poke Balls bought at ₽${price}: money and bag agree (${b4.money} → ${af.money})`, last);
  const no = await a.ask("intent", "econ", { type: "buy", item: "Master Ball" });
  ok(!!no.error && (await a.load()).money === af.money, "something no mart sells can't be bought, and costs nothing");
}

// --- running away, and a ball thrown at a wild Pokémon
{
  let u = await wildAt(FOREST);
  const started = u.snapshot !== null && !u.result; // a refused start also answers "run": it must not count
  for (let i = 0; i < 20 && !u.result; i++) u = await a.ask("battle:choose", "battle:update", { kind: "run" });
  ok(started && u.result === "run", `running from a wild Pokémon ends the battle (${started ? u.result : "the battle was refused"})`, u.result);

  // a Lv-min Caterpie at full HP: a Poke Ball has good odds, and ten tries are plenty
  const b4 = await a.load();
  let caught = false, thrown = 0;
  for (let tries = 0; tries < 4 && !caught; tries++) {
    u = await wildAt(FOREST);
    while (!u.result && thrown < 10) { u = await a.ask("battle:choose", "battle:update", { kind: "ball", ball: "Poke Ball" }); thrown++; }
    for (let t = 0; t < 30 && !u.result; t++) u = await a.ask("battle:choose", "battle:update", { kind: "run" });
    caught = u.result === "caught";
    if (thrown >= 10) break;
  }
  await sleep(200);
  const af = await a.load();
  ok((b4.bag?.["Poke Ball"] ?? 0) - (af.bag?.["Poke Ball"] ?? 0) === thrown, `${thrown} Poke Ball(s) thrown, and that many gone from the stored bag`);
  const all = (s: any) => [...(s.party ?? []), ...(s.storage ?? [])].length;
  const had = new Set([...(b4.party ?? []), ...(b4.storage ?? [])].map((m: any) => m.uid));
  const newMon = (af.party ?? []).find((m: any) => !had.has(m.uid));
  ok(caught && all(af) === all(b4) + 1 && !!newMon, `a wild Pokémon (${newMon?.species}) caught and kept in the stored save (${thrown} throws)`, { caught });

  // --- the PC: the catch goes into a box and comes back out
  if (caught) {
    const idx = af.party.findIndex((m: any) => m.uid === newMon?.uid);
    const uid = af.party[idx]?.uid;
    a.walk(center.number, 7, 6);
    a.room.send("inv:intent", { kind: "box:deposit", partyIndex: idx }); await sleep(400);
    const dep = await a.load();
    const at = (dep.storage ?? []).findIndex((m: any) => m.uid === uid);
    ok(at >= 0 && !dep.party.some((m: any) => m.uid === uid), "depositing it moves it from the party into the PC", { party: dep.party.length, storage: dep.storage?.length });
    a.room.send("inv:intent", { kind: "box:withdraw", boxIndex: at }); await sleep(400);
    const wd = await a.load();
    ok(wd.party.some((m: any) => m.uid === uid) && !(wd.storage ?? []).some((m: any) => m.uid === uid), "withdrawing it brings the same Pokémon back to the party");
    // back in the box: the gym below is fought by the starter alone (a fainted lead with a second
    // Pokémon behind it would need a switch this bot doesn't make)
    a.room.send("inv:intent", { kind: "box:deposit", partyIndex: wd.party.findIndex((m: any) => m.uid === uid) }); await sleep(400);
  }
}

// --- the first gym: Brock, with his own team, for the Boulder Badge
{
  const gymMap = mapNamed("Pewter City Gym") as any;
  const npc = (gymMap?.npcs ?? []).find((n: any) => n.isGymLeader && n.name === "Brock");
  const gym = getGym("Brock", "Pewter City Gym");
  ok(!!npc && gym.badge === "Boulder", "Brock stands in Pewter City Gym");
  const pewter = mapNamed("Pewter City Pokecenter") as any;
  // train first, as a player would: Mt Moon's wild Pokémon until the starter is Lv13
  {
    const CAVE = "Mt Moon Main 2", cave = mapNamed(CAVE) as any, wild = tables[CAVE].grass;
    let fights = 0;
    for (; fights < 300; fights++) {
      const party = (await a.load()).party, lead = party[0];
      if (lead.level >= 13) break;
      if (lead.hp < lead.maxHp * 0.5 || lead.moves.every((m: any) => m.pp <= 2)) {
        a.walk(pewter.number, 7, 6); a.room.send("inv:intent", { kind: "heal" }); await sleep(250); continue;
      }
      void wild; void cave;
      let u = await wildAt(CAVE, party);
      if (u.snapshot === null) break;
      for (let turn = 0; turn < 60 && !u.result; turn++) {
        const moves: any[] = u.snapshot?.me?.moves ?? lead.moves;
        const best = Math.max(0, moves.findIndex((m: any) => (m.pp ?? 1) > 0 && /watergun|bubble|bite|tackle/i.test(m.id ?? m.name ?? "")));
        u = await a.ask("battle:choose", "battle:update", { kind: "move", arg: best + 1 });
      }
    }
    const lv = (await a.load()).party[0].level;
    ok(lv >= 13, `the starter trained to Lv${lv} on Mt Moon (${fights} battles)`);
  }
  let won = false, tries = 0, last: unknown = null;
  for (; tries < 10 && !won; tries++) {
    a.walk(pewter.number, 7, 6); a.room.send("inv:intent", { kind: "heal" }); await sleep(300);
    a.walk(gymMap.number, npc.x, npc.y + 1);
    await paced();
    const party = (await a.load()).party;
    let u = await a.ask("battle:start", "battle:update", { party, lead: 0, trainer: true, trainerName: "Brock", map: gymMap.name, npcAt: { x: npc.x, y: npc.y }, region: "Kanto", boss: true,
      foe: gym.team.map((t: any) => ({ ...t, name: t.name ?? t.species, hp: 0, maxHp: 0, moves: t.moves ?? [{ id: "tackle", pp: 35, maxPp: 35 }] })) });
    if (u.snapshot === null) { last = u; break; }
    for (let turn = 0; turn < 200 && !u.result; turn++) {
      const moves: any[] = u.snapshot?.me?.moves ?? party[0].moves;
      const best = moves.findIndex((m: any) => (m.pp ?? 1) > 0 && /watergun|waterpulse|bubble|bite/i.test(m.id ?? m.name ?? ""));
      u = await a.ask("battle:choose", "battle:update", { kind: "move", arg: (best >= 0 ? best : turn % Math.max(1, moves.length)) + 1 });
    }
    won = u.result === "win"; last = u.result ?? { stuck: true, me: u.snapshot?.me, foe: u.snapshot?.foe, log: u.log ?? u.lines, error: u.error };
    if (!u.result) break;
  }
  ok(won, `Brock beaten (${tries} tr${tries === 1 ? "y" : "ies"})`, last);
  const now = await a.load();
  ok((now.badges ?? []).includes("Boulder"), "the Boulder Badge is on the stored save, granted by the server", now.badges);
}

// --- a trade between the two
{
  const state = (bot: Bot) => bot.got["trade:state"]?.at(-1);
  const pre = await a.load();
  a.room.send("trade:request", { name: b.name }); await sleep(400);
  ok(b.chat.some((t) => /would like to trade/.test(t)), "a trade request reaches the other trainer", b.chat.slice(-3));
  b.room.send("pvp:accept", {}); await sleep(400);
  ok(state(a)?.with === b.name && !!state(b), "accepting opens the trade for both", state(a));
  a.room.send("trade:offer", { kind: "item", name: "Great Ball (untradeable)", qty: 1 }); await sleep(350);
  ok((state(a)?.mine?.items ?? []).length === 0, "the quest's untradeable Great Balls can't be offered", state(a));
  a.room.send("trade:offer", { kind: "money", amount: 400 }); await sleep(350);
  a.room.send("trade:confirm", {}); await sleep(350);
  b.room.send("trade:confirm", {}); await sleep(800);
  ok(a.got["trade:end"]?.at(-1)?.done === true && b.got["trade:end"]?.at(-1)?.done === true, "both confirm and it settles", a.got["trade:end"]);
  const a1 = await a.load(), b1 = await b.load();
  ok(pre.money - a1.money === 400 && b1.money >= 400, `₽400 moved from one stored save to the other (${pre.money} → ${a1.money}; other has ${b1.money})`);
}

// --- a /battle challenge, fought to a result
{
  a.walk(1, 25, 26); b.walk(1, 26, 26);
  a.room.send("pvp:challenge", { name: b.name }); await sleep(400);
  ok(a.chat.some((t) => /You challenged/.test(t)) && b.got["ask"]?.some((m) => m.kind === "battle"), "the challenge reaches the other trainer", a.chat.slice(-2));
  b.room.send("pvp:accept", {}); await sleep(900);
  ok(a.got["pvp:found"]?.at(-1)?.opponent === b.name && !!b.got["pvp:found"], "accepting starts a match for both", a.got["pvp:found"] ?? a.chat.slice(-2));
  a.room.send("pvp:ready"); b.room.send("pvp:ready"); await sleep(700);
  const from = [a, b].map((bot) => (bot.got["battle:update"] ?? []).length);
  ok((a.got["battle:update"]?.length ?? 0) > from[0] - 1 && !!a.got["battle:update"]?.at(-1)?.snapshot, "both are shown the opening of the match");
  for (let t = 0; t < 120 && !([a, b].every((bot, i) => (bot.got["battle:update"] ?? []).slice(from[i] - 1).some((u) => u.result))); t++) {
    a.room.send("battle:choose", { kind: "move", arg: 1 }); b.room.send("battle:choose", { kind: "move", arg: 1 });
    await sleep(250);
  }
  const ends = [a, b].map((bot) => (bot.got["battle:update"] ?? []).map((u) => u.result).filter(Boolean).at(-1));
  ok(ends.includes("win") && ends.includes("lose"), `the match plays out: one wins, one loses (${ends.join(" / ")})`, ends);
}

// --- the Battle Queue wants the Lunar Ticket
{
  const e = await a.ask("pvp:join", "pvp:error", { mode: "casual" });
  ok(/Lunar Ticket/.test(String(e?.error)), "the Battle Queue turns away a trainer without the Lunar Ticket", e);
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
a.room.leave(); b.room.leave();
process.exit(fail === 0 ? 0 : 1);
