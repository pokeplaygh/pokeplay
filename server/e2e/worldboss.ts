// End-to-end check of THE WORLD BOSS (src/worldboss.ts) against a real local server: an admin brings
// one out, only a trainer holding the Power Ticket meets it on its map, it can't be caught, every hit
// is counted against the shared pool, a fight ends if the boss is gone, and its fall pays prizes to
// the trainers online.
//
// The admin is a THROWAWAY test key (a fixed seed, never a real wallet); all.sh names its address.
//   cd server && PP_DATA_DIR=$(mktemp -d) PP_SHADOW=1 PP_OWN=1 PP_BATTLE_GAP_MS=0 PP_CLIENT_WILD=1 \
//     PP_ADMIN_WALLETS=8ESb6S2iPPgUes97tCQJPn7PTNbkWtfQLGqKgFXyvwrr npx tsx src/index.ts &
//   cd server && npx tsx e2e/worldboss.ts
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { loginMessage } from "@pn/shared";
import { readJson } from "../src/battlecheck.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, detail?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const base58 = (bytes: Uint8Array) => { let n = BigInt("0x" + Buffer.from(bytes).toString("hex")), s = ""; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } return s; };

type Who = { room: any; inbox: { type: string; m: any }[]; wallet: string };
async function join(seed?: Buffer, x = 25): Promise<Who> {
  const privateKey = seed
    ? crypto.createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" })
    : crypto.generateKeyPairSync("ed25519").privateKey;
  const wallet = base58(crypto.createPublicKey(privateKey).export({ format: "der", type: "spki" }).subarray(-32));
  const ts = Date.now();
  const sig = crypto.sign(null, Buffer.from(loginMessage(wallet, ts)), privateKey).toString("base64");
  const session = await (await fetch("http://localhost:2568/profile/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, ts, sig }) })).json();
  const room: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token: session.token, map: 1, x, y: 26 });
  const inbox: Who["inbox"] = [];
  room.onMessage("*", (type: string, m: any) => inbox.push({ type, m }));
  return { room, inbox, wallet };
}
const ask = async (w: Who, type: string, payload: unknown, want: string, ms = 5000) => {
  const from = w.inbox.length;
  w.room.send(type, payload);
  for (let t = 0; t < ms; t += 25) { const hit = w.inbox.slice(from).find((x) => x.type === want); if (hit) return hit.m; await sleep(25); }
  return null;
};
const load = (w: Who) => ask(w, "load:request", undefined, "load");
const chatAfter = async (w: Who, type: string, payload: unknown, re: RegExp) => {
  const from = w.inbox.length;
  w.room.send(type, payload);
  for (let t = 0; t < 3000; t += 25) {
    const hit = w.inbox.slice(from).find((x) => x.type === "chat" && re.test(String(x.m?.text ?? "")));
    if (hit) return String(hit.m.text);
    await sleep(25);
  }
  return w.inbox.slice(from).filter((x) => x.type === "chat").map((x) => String(x.m?.text)).join(" | ") || null;
};
const lastOf = (w: Who, type: string) => [...w.inbox].reverse().find((x) => x.type === type)?.m;

const A = await join(Buffer.alloc(32, 0x5b), 25); // the admin (fixed throwaway seed)
const P = await join(undefined, 26);                // a trainer with no Power Ticket
for (const w of [A, P]) { await load(w); await ask(w, "intent", { type: "starter", species: "squirtle" }, "mon:result"); }
ok(!!lastOf(A, "wb") && typeof lastOf(A, "wb").next === "number", "on joining, the HUD is told there is no World Boss (and when the next is due)", lastOf(A, "wb"));
let line = await chatAfter(P, "wb:status", { what: "hp" }, /World Boss/);
ok(/no World Boss right now/.test(String(line)) && /next one appears in about/.test(String(line)), "/wbhp with none out says when the next one comes", line);
ok(/no World Boss/.test(String(await chatAfter(P, "wb:status", { what: "damage" }, /World Boss/))), "/wbd with none out says so");

// --- an admin brings one out (a test boss with little HP) ---
line = await chatAfter(P, "wb:spawn", { species: "zapdos", map: "Route 1", hp: 400 }, /./);
await sleep(300);
ok(!lastOf(P, "wb")?.species, "a player can't bring one out", lastOf(P, "wb"));
A.room.send("wb:spawn", { species: "zapdos", map: "Route 1", hp: 400 });
await sleep(500);
ok(lastOf(P, "wb")?.species === "zapdos" && lastOf(P, "wb")?.map === "Route 1" && lastOf(P, "wb")?.hp === 400 && lastOf(P, "wb")?.maxHp === 13_000_000, "everyone's HUD hears of it: Zapdos on Route 1", lastOf(P, "wb"));
ok(P.inbox.some((x) => /World Boss has appeared/.test(JSON.stringify(x.m ?? ""))), "with a notice to every player");
line = await chatAfter(P, "wb:status", { what: "hp" }, /World Boss/);
ok(/Zapdos is on Route 1: 400 \/ 13,000,000 HP/.test(String(line)), "/wbhp tells where and how much HP", line);

// --- only a trainer with the Power Ticket meets it ---
const tables = readJson<Record<string, Record<string, { species: string }[]>>>("data/encounters.json", {});
const local = Object.values(tables["Route 1"] ?? {})[0]?.[0]?.species ?? "pidgey";
const wildFoe = [{ species: local, name: local, level: 3, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }];
const isBoss = (u: any) => (u?.events ?? []).some((e: string) => /The World Boss/.test(e));
async function encounter(w: Who, party: any[], lead: number, tries: number): Promise<any> {
  for (let i = 0; i < tries; i++) {
    await ask(w, "inv:intent", { kind: "heal" }, "inv:sync", 300); // (may be refused on a route: no matter)
    let u = await ask(w, "battle:start", { party, lead, foe: wildFoe, map: "Route 1", region: "Kanto" }, "battle:update");
    if (isBoss(u)) return u;
    for (let t = 0; t < 20 && u && !u.result; t++) u = await ask(w, "battle:choose", { kind: "run" }, "battle:update");
  }
  return null;
}
const pParty = (await load(P)).party;
ok((await encounter(P, pParty, 0, 10)) === null, "ten encounters on its map without the Power Ticket: never the boss");

A.room.send("admin:grant", { item: "Power Ticket", qty: 1 });
A.room.send("admin:grant", { mon: { species: "golem", name: "Golem", level: 100, hp: 364, maxHp: 364, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
  moves: [{ id: "rockslide", pp: 16, maxPp: 16 }, { id: "earthquake", pp: 16, maxPp: 16 }] } });
await sleep(400);
let cur = await load(A);
const lead = cur.party.findIndex((m: any) => m.species === "golem");
ok(cur.bag["Power Ticket"] === 1 && lead >= 0, "the admin holds a Power Ticket and a Golem", { bag: cur.bag["Power Ticket"], party: cur.party.map((m: any) => m.species) });
line = await chatAfter(A, "wb:status", { what: "ticket" }, /World Boss/);
ok(/Zapdos is on Route 1/.test(String(line)), "using the Power Ticket says where the boss is", line);

let u = await encounter(A, cur.party, lead, 20);
ok(!!u && u.snapshot?.foe?.species === "zapdos" && u.snapshot.foe.level === 85 && u.snapshot.foe.maxHp === 13_000_000 && u.snapshot.foe.hp === 400, "with it, the boss comes: Lv85 Zapdos with the pool's HP", u?.snapshot?.foe);
ok((u?.events ?? []).some((e: string) => /400 HP left/.test(e)), "and its intro says how much is left", u?.events);

// --- it can't be caught ---
const balls = (await load(A)).bag["Poke Ball"];
u = await ask(A, "battle:choose", { kind: "ball", ball: "Poke Ball" }, "battle:update");
ok((u?.events ?? []).some((e: string) => /not possible to catch/.test(e)) && !u.result, "a ball is refused, and the fight goes on", u?.events);
ok((await load(A)).bag["Poke Ball"] === balls, "and the ball is not spent");

// --- every hit counts ---
u = await ask(A, "battle:choose", { kind: "move", arg: 1 }, "battle:update");
await sleep(200);
line = await chatAfter(A, "wb:status", { what: "damage" }, /Your damage/);
const dealt = Number(/Your damage to the World Boss: ([\d,]+)/.exec(String(line))?.[1]?.replace(/,/g, "") ?? -1);
ok(dealt > 0 && dealt < 400 && /#1 of 1/.test(String(line)), `a Rock Slide is counted (${dealt}), and the trainer is first`, line);
line = await chatAfter(P, "wb:status", { what: "hp" }, /World Boss/);
ok(String(line).includes(`${(400 - dealt).toLocaleString("en-US")} / 13,000,000`), "the pool everyone sees is down by it", line);

// --- a fight ends when the boss is gone ---
A.room.send("wb:despawn", {});
await sleep(400);
ok(lastOf(P, "wb")?.species === undefined && typeof lastOf(P, "wb")?.next === "number", "taking it away clears the HUD", lastOf(P, "wb"));
u = await ask(A, "battle:choose", { kind: "move", arg: 1 }, "battle:update");
ok(u?.result === "run" && (u.events ?? []).some((e: string) => /already been defeated/.test(e)), "the next turn of a fight with it ends that fight", u);

// --- beaten: the final blow, the notice, the prizes ---
A.room.send("wb:spawn", { species: "zapdos", map: "Route 1", hp: 300 });
// (a fresh Golem: the first took the boss's hits, and there is no healing on a route)
A.room.send("admin:grant", { mon: { species: "golem", name: "Golem", level: 100, hp: 364, maxHp: 364, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
  moves: [{ id: "rockslide", pp: 16, maxPp: 16 }, { id: "earthquake", pp: 16, maxPp: 16 }] } });
await sleep(400);
cur = await load(A);
const lead2 = cur.party.map((m: any) => m.species).lastIndexOf("golem");
console.log("  · party:", cur.party.map((m: any) => `${m.species} ${m.hp}/${m.maxHp}`).join(", "));
u = await encounter(A, cur.party, lead2, 20);
ok(!!u && u.snapshot?.foe?.hp === 300, "a second boss comes, the tallies starting again", u?.snapshot?.foe);
for (let t = 0; t < 30 && u && !u.result; t++) {
  u = await ask(A, "battle:choose", { kind: "move", arg: 1 }, "battle:update");
  console.log(`  · turn ${t}: ${JSON.stringify(u?.events ?? null).slice(0, 300)} result=${u?.result} me=${u?.snapshot?.me?.hp} foe=${u?.snapshot?.foe?.hp}`);
}
ok(u?.result === "win", `beaten (${u?.result})`, u?.events);
ok((u?.events ?? []).some((e: string) => /final blow/.test(e)) && (u?.events ?? []).some((e: string) => /Your damage to the World Boss: 300 /.test(e)), "the fight ends with the final blow and the trainer's total", u?.events);
ok(!u?.grant?.xp && !(u?.grant?.evs ?? []).length, "no EXP or EVs from the boss itself", u?.grant);
await sleep(800);
ok(P.inbox.some((x) => /dealt the final blow! The World Boss Zapdos has been defeated/.test(JSON.stringify(x.m ?? ""))), "everyone is told who beat it");
const push = [...A.inbox].reverse().find((x) => x.type === "itembox:push")?.m;
ok(!!push && /World Boss Zapdos/.test(String(push.note)) && /IV Reset/.test(String(push.note)), "the prizes reach the winner's Item Box: the final hit's IV Reset", push?.note);
cur = await load(A);
ok(cur.itemBox?.items?.some((i: any) => i.name === "IV Reset"), "and they are stored", cur.itemBox);
ok(lastOf(P, "wb")?.species === undefined, "the HUD drops it");
line = await chatAfter(P, "wb:status", { what: "hp" }, /World Boss/);
ok(/The last, Zapdos, fell to/.test(String(line)) && /next one appears in about/.test(String(line)), "/wbhp now names the last boss and when the next is due", line);
u = await encounter(A, cur.party, lead, 6);
ok(u === null, "and no more boss encounters");

A.room.leave(); P.room.leave();
console.log(fail ? `\n❌ ${fail} FAILED, ${pass} passed` : `\n✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
