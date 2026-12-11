// End-to-end check of THE CUTOVER (`PP_OWN`, see src/shadow.ts), against a real local server: the
// server keeps party, bag, storage and Item Box, a client's save can't write them, and a client
// that disagrees is sent the stored inventory. room.ts can't run here: it conjures its test items
// by saving them, which is exactly what this mode ends.
//
// Run it against a server on a THROWAWAY data dir, with the cutover on:
//   cd server && PP_DATA_DIR=$(mktemp -d) PP_OWN=1 npx tsx src/index.ts &
//   cd server && npx tsx e2e/own.ts
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { loginMessage, NEW_TRAINER_BAG } from "@pn/shared";
import { readJson } from "../src/battlecheck.js";
import { SETTLE_MS } from "../src/shadow.js";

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
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const wallet = base58(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
const ts = Date.now();
const sig = crypto.sign(null, Buffer.from(loginMessage(wallet, ts)), privateKey).toString("base64");
const session = await (await fetch("http://localhost:2568/profile/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, ts, sig }) })).json();
ok(typeof session.token === "string", "signed in with a throwaway wallet");

const room: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token: session.token, map: 1, x: 25, y: 26 });
const waiters = new Map<string, ((m: any) => void)[]>();
const next = (type: string, ms = 10_000) => new Promise<any>((res, rej) => {
  waiters.set(type, [...(waiters.get(type) ?? []), res]);
  setTimeout(() => rej(new Error(`timed out waiting for ${type}`)), ms);
});
for (const t of ["load", "mon:result", "battle:update", "inv:sync"]) room.onMessage(t, (m: any) => waiters.get(t)?.shift()?.(m));
room.onMessage("*", () => {});
const ask = (type: string, wait: string, payload: unknown) => { const p = next(wait); room.send(type, payload); return p; };
const load = () => ask("load:request", "load", undefined);
const act = async (intent: object) => { room.send("inv:intent", intent); await sleep(150); return load(); };
/** Does a refusal come back as the stored inventory? Resolves it, or null if nothing came. */
const refusedWith = (intent: object) => { const p = next("inv:sync", 2_000).catch(() => null); room.send("inv:intent", intent); return p; };

await load();
const s = await ask("intent", "mon:result", { type: "starter", species: "squirtle" });
ok(s.mon?.species === "squirtle", "the server hands over a starter");
let cur = await load();
const bagIs = (bag: any, want: Record<string, number>) => Object.entries(want).every(([k, v]) => bag?.[k] === v);
ok(cur.party?.length === 1 && bagIs(cur.bag, NEW_TRAINER_BAG) && cur.bag["Old Rod"] === 1, "a new trainer's bag is stored by the server, with nothing saved by the client", cur.bag);
const balls = cur.bag["Poke Ball"], potions = cur.bag.Potion;

// --- a save can't write the inventory
const mewtwo = { ...cur.party[0], species: "mewtwo", name: "Mewtwo", level: 100, uid: "forged" };
const lie = { ...cur, party: [mewtwo], bag: { "Master Ball": 99 }, storage: [mewtwo], flags: ["e2e-flag"] };
room.send("save", lie);
await sleep(200);
cur = await load();
ok(cur.party.length === 1 && cur.party[0].species === "squirtle" && !cur.bag["Master Ball"] && cur.bag.Potion === potions && !(cur.storage?.length), "a save claiming a Mewtwo and 99 Master Balls changes none of it", { party: cur.party.map((m: any) => m.species), bag: cur.bag });
ok(cur.flags?.includes("e2e-flag"), "the rest of that save is still taken");

// --- intents are how it changes, and a refused one is put right at once
cur = await act({ kind: "item:spend", item: "Potion" });
ok(cur.bag.Potion === potions - 1, "spending a Potion takes it from the stored bag");
let sync = await refusedWith({ kind: "item:spend", item: "Master Ball" });
ok(!!sync && sync.bag?.Potion === potions - 1 && !sync.bag["Master Ball"] && sync.party?.[0]?.species === "squirtle", "spending an item that isn't there is refused, and the stored inventory is sent back", sync);
sync = await refusedWith({ kind: "moves:set", uid: cur.party[0].uid, moves: ["spacialrend"] });
ok(!!sync && !sync.party[0].moves.some((m: any) => m.id === "spacialrend"), "so is a move the Pokémon can't know");
const ids = cur.party[0].moves.map((m: any) => m.id);
cur = await act({ kind: "moves:set", uid: cur.party[0].uid, moves: [...ids].reverse() });
ok(cur.party[0].moves.map((m: any) => m.id).join() === [...ids].reverse().join(), "its own moves in another order are stored");
room.send("admin:grant", { item: "Rare Candy", qty: 50 });
await sleep(150);
cur = await load();
ok(!cur.bag["Rare Candy"], "an admin's grant from a player who isn't one does nothing");

// --- battles are fought with the stored team, and their results are stored
const tables = readJson<Record<string, Record<string, { species: string }[]>>>("data/encounters.json", {});
const local = Object.values(tables["Route 1"] ?? {})[0]?.[0]?.species ?? "pidgey";
const wildFoe = [{ species: local, name: local, level: 3, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }];
const start = (party: unknown[]) => ask("battle:start", "battle:update", { party, lead: 0, foe: wildFoe, map: "Route 1", region: "Kanto" });
const syncAfterForgery = next("inv:sync", 3_000).catch(() => null);
let u = await start([{ ...cur.party[0], species: "blastoise", name: "Blastoise", level: 90 }]);
ok(u.snapshot === null && u.result === "run", "a battle with a team that isn't the stored one doesn't start", u);
ok(!!(await syncAfterForgery), "and the stored inventory is sent back");
const boosted = { ...cur.party[0], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, moves: [{ id: "hydropump", pp: 5, maxPp: 5 }], hp: 999, maxHp: 999 };
u = await start([boosted]);
ok(!!u.snapshot && u.snapshot.me.hp <= cur.party[0].maxHp && !u.snapshot.myMoves.some((m: any) => m.id === "hydropump"), "the right Pokémon with forged HP and moves fights as the stored one", u.snapshot?.me);
const expBefore = cur.party[0].exp;
for (let turn = 0; turn < 60 && !u.result; turn++) u = await ask("battle:choose", "battle:update", { kind: "move", arg: 1 });
ok(u.result === "win" || u.result === "lose", `the battle plays out (${u.result})`);
await sleep(150);
cur = await load();
ok(u.result !== "win" || cur.party[0].exp > expBefore, "a win's EXP is in the stored party, with no save from the client", { before: expBefore, after: cur.party[0].exp });

// --- a ball thrown is a ball gone, and a catch is the server's Pokémon
u = await start(cur.party);
let thrown = 0, great = 0;
const greats = cur.bag["Great Ball"] ?? 0;
while (!u.result && thrown < 9) { u = await ask("battle:choose", "battle:update", { kind: "ball", ball: "Poke Ball" }); thrown++; }
while (!u.result && great < greats - 1) { u = await ask("battle:choose", "battle:update", { kind: "ball", ball: "Great Ball" }); great++; }
for (let turn = 0; turn < 60 && !u.result; turn++) u = await ask("battle:choose", "battle:update", { kind: "run" });
await sleep(150);
cur = await load();
ok(cur.bag["Poke Ball"] === balls - thrown && cur.bag["Great Ball"] === greats - great, `${thrown} Poke Balls and ${great} Great Balls thrown, and that many gone from the stored bag`, cur.bag);
if (u.result === "caught") {
  ok(cur.party.length === 2 && cur.party[1].species === local && !!cur.party[1].uid, "the caught Pokémon is in the stored party");
  const order = cur.party.map((m: any) => m.uid);
  cur = await act({ kind: "party:move", from: 1, to: 0 });
  ok(cur.party.map((m: any) => m.uid).join() === [order[1], order[0]].join(), "dragging it to the front reorders the stored party");
  const gone = cur.party[0].uid;
  cur = await act({ kind: "mon:release", uid: gone });
  ok(cur.party.length === 1 && cur.party[0].uid !== gone, "releasing it removes it from the stored party");
  sync = await refusedWith({ kind: "mon:release", uid: cur.party[0].uid });
  ok(!!sync && sync.party.length === 1, "the last Pokémon can't be released");
} else console.log(`  · nothing caught in ${thrown + great} balls (${u.result}); the party checks were skipped`);

// --- a heal has to come from somewhere
sync = await refusedWith({ kind: "heal" });
ok(!!sync && /heal/i.test(sync.why ?? ""), "a heal in the middle of a route is refused", sync?.why);

// --- a client that stays out of step is corrected once the mismatch has settled
const drift = { ...cur, bag: { ...cur.bag, Nugget: 500 } };
room.send("save", drift);
await sleep(SETTLE_MS + 1_000);
const settled = next("inv:sync", 3_000).catch(() => null);
room.send("save", drift);
sync = await settled;
ok(!!sync && !sync.bag?.Nugget, "a client still claiming 500 Nuggets after the settle time is sent the stored bag", sync?.bag);

// --- the Pokédex is the server's: a save can't add species the server never stored
{
  const before = await load();
  ok(Array.isArray(before.caught) && before.caught.includes("squirtle"), "the starter the server handed over is in the stored caught list", before.caught);
  room.send("save", { ...before, caught: [...before.caught, ...Array.from({ length: 600 }, (_, i) => `fake${i}`), "mewtwo"] });
  await sleep(250);
  const after = await load();
  ok(after.caught.length === before.caught.length && !after.caught.includes("mewtwo"), "a save claiming 600 more species leaves the stored list as it was", after.caught.length);
  room.send("save", { ...before, caught: [] });
  await sleep(250);
  ok((await load()).caught.length === before.caught.length, "and a save can't empty it either");
}

// --- /trade: two trainers swap items, and neither can give what can't be given
{
  const kp = crypto.generateKeyPairSync("ed25519");
  const w2 = base58(kp.publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const t2 = Date.now();
  const s2 = crypto.sign(null, Buffer.from(loginMessage(w2, t2)), kp.privateKey).toString("base64");
  const sess2 = await (await fetch("http://localhost:2568/profile/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: w2, ts: t2, sig: s2 }) })).json();
  const room2: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token: sess2.token, map: 1, x: 26, y: 26 });
  const seen: Record<string, any> = {}, ended: Record<string, any> = {}, chat: Record<string, string[]> = { a: [], b: [] };
  let load2: ((m: any) => void) | null = null;
  room.onMessage("trade:state", (m: any) => { seen.a = m; }); room2.onMessage("trade:state", (m: any) => { seen.b = m; });
  room.onMessage("trade:end", (m: any) => { ended.a = m; }); room2.onMessage("trade:end", (m: any) => { ended.b = m; });
  const asked: any[] = []; room2.onMessage("ask", (m: any) => asked.push(m));
  room.onMessage("chat", (m: any) => chat.a.push(String(m?.text ?? ""))); room2.onMessage("chat", (m: any) => chat.b.push(String(m?.text ?? "")));
  room2.onMessage("load", (m: any) => { load2?.(m); load2 = null; });
  const got2 = new Promise<any>((res) => room2.onMessage("mon:result", res));
  room2.onMessage("*", () => {});
  const loadB = () => new Promise<any>((res) => { load2 = res; room2.send("load:request"); });
  await loadB();
  room2.send("intent", { type: "starter", species: "charmander" });
  await got2;
  const a0 = await load(), b0 = await loadB();
  const name2 = `Player-${room2.sessionId.slice(0, 4)}`;
  const step = (ms = 350) => sleep(ms);
  room.send("trade:offer", { kind: "item", name: "Potion", qty: 1 }); await step();
  ok(!seen.a, "an offer outside a trade does nothing");
  room.send("trade:request", { name: name2 }); await step();
  ok(chat.b.some((t) => /would like to trade/.test(t)) && asked[0]?.kind === "trade" && !!asked[0]?.from, "a trade request reaches the other trainer, with a prompt to answer", asked);
  room2.send("pvp:decline", {}); await step();
  ok(chat.a.some((t) => /declined your trade/.test(t)) && !seen.a, "declining it tells the asker, and no trade opens", chat.a);
  room.send("trade:request", { name: name2 }); await step();
  room2.send("pvp:accept", {}); await step();
  ok(!!seen.a && !!seen.b && seen.a.with === name2 && seen.a.mine.items.length === 0, "accepting opens the trade for both", seen.a);
  const potions0 = a0.bag.Potion | 0, balls0 = b0.bag["Poke Ball"] | 0;
  room.send("trade:offer", { kind: "item", name: "Potion", qty: potions0 + 1 }); await step();
  ok(!!seen.a.note && seen.a.mine.items.length === 0, "more Potions than the stored bag holds is refused", seen.a.note);
  room.send("trade:offer", { kind: "item", name: "Old Pickaxe", qty: 1 }); await step();
  ok(seen.a.mine.items.length === 0 && /can't be traded/.test(String(seen.a.note)), "the Old Pickaxe every trainer is handed can't be traded", seen.a.note);
  room.send("trade:offer", { kind: "mon", uid: a0.party[0].uid }); await step();
  ok(seen.a.mine.mons.length === 0 && /keep one/.test(String(seen.a.note)), "the only Pokémon in the party can't be offered", seen.a.note);
  room.send("trade:offer", { kind: "mon", uid: b0.party[0].uid }); await step();
  ok(seen.a.mine.mons.length === 0, "nor the other trainer's Pokémon");
  room.send("trade:offer", { kind: "money", amount: 999_999 }); await step();
  ok(seen.a.mine.money === 0, "nor money that isn't there");
  room.send("trade:offer", { kind: "item", name: "Potion", qty: 1 }); await step();
  room2.send("trade:offer", { kind: "item", name: "Poke Ball", qty: 2 }); await step();
  ok(seen.b.theirs.items[0]?.name === "Potion" && seen.a.theirs.items[0]?.qty === 2, "each side sees the other's offer", seen.b.theirs);
  room.send("trade:confirm", {}); await step();
  ok(seen.b.theirs.confirmed === true && !ended.a, "one confirmation settles nothing");
  room2.send("trade:offer", { kind: "item", name: "Poke Ball", qty: 1 }); await step();
  ok(seen.a.mine.confirmed === false && seen.a.theirs.items[0]?.qty === 3, "a change to either offer withdraws the confirmation", seen.a.mine);
  room.send("trade:confirm", {}); await step();
  const synced = next("inv:sync", 4_000).catch(() => null);
  room2.send("trade:confirm", {}); await step(600);
  const sy = await synced;
  ok(ended.a?.done === true && ended.b?.done === true, "both confirmations settle the trade", ended);
  const a1 = await load(), b1 = await loadB();
  ok(a1.bag.Potion === potions0 - 1 && a1.itemBox?.items?.some((i: any) => i.name === "Poke Ball" && i.qty === 3), "the giver's Potion is gone and the Poké Balls are in their Item Box", a1.itemBox);
  ok((b1.bag["Poke Ball"] | 0) === balls0 - 3 && b1.itemBox?.items?.some((i: any) => i.name === "Potion" && i.qty === 1), "and the other way round", b1.itemBox);
  ok(!!sy && sy.itemBox?.items?.some((i: any) => i.name === "Poke Ball"), "and the client is sent its new inventory", sy?.itemBox);
  ok(a1.party.length === 1 && b1.party.length === 1, "the parties are untouched");
  // a trade is called off when one side leaves
  seen.a = undefined; ended.a = undefined;
  room.send("trade:request", { name: name2 }); await step();
  room2.send("pvp:accept", {}); await step();
  room.send("trade:offer", { kind: "item", name: "Potion", qty: 1 }); await step();
  room2.leave(); await step(800);
  ok(!!ended.a && !ended.a.done, "a trade is off when the other trainer leaves", ended.a);
  const a2 = await load();
  ok(a2.bag.Potion === a1.bag.Potion, "and nothing was taken");
}

// --- the Global Market: a listing holds the good, a purchase pays the seller
// The seller is a new trainer (S); the buyer is this script's own (B), who first needs money: a
// new trainer has none, so B wins wild battles until some has been paid.
{
  const kp = crypto.generateKeyPairSync("ed25519");
  const w3 = base58(kp.publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const t3 = Date.now();
  const s3 = crypto.sign(null, Buffer.from(loginMessage(w3, t3)), kp.privateKey).toString("base64");
  const sess3 = await (await fetch("http://localhost:2568/profile/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: w3, ts: t3, sig: s3 }) })).json();
  const room3: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token: sess3.token, map: 1, x: 27, y: 26 });
  const lists: Record<string, any> = {}, results: Record<string, any[]> = { s: [], b: [] }, econ: Record<string, any> = {};
  let load3: ((m: any) => void) | null = null;
  room3.onMessage("market:list", (m: any) => { lists.s = m; }); room.onMessage("market:list", (m: any) => { lists.b = m; });
  room3.onMessage("market:result", (m: any) => results.s.push(m)); room.onMessage("market:result", (m: any) => results.b.push(m));
  room3.onMessage("econ", (m: any) => { econ.s = m; });
  room3.onMessage("load", (m: any) => { load3?.(m); load3 = null; });
  const got3 = new Promise<any>((res) => room3.onMessage("mon:result", res));
  room3.onMessage("*", () => {});
  const loadS = () => new Promise<any>((res) => { load3 = res; room3.send("load:request"); });
  await loadS();
  room3.send("intent", { type: "starter", species: "bulbasaur" });
  await got3;
  const step = (ms = 350) => sleep(ms);
  for (let tries = 0; tries < 6 && ((await load()).money | 0) < 2; tries++) {
    await act({ kind: "heal" });
    let f = await start((await load()).party);
    for (let turn = 0; turn < 60 && !f.result; turn++) f = await ask("battle:choose", "battle:update", { kind: "move", arg: 1 });
    await sleep(150);
  }
  const s0 = await loadS(), b0 = await load();
  const price = Math.min(40, b0.money | 0);
  room3.send("market:sell", { kind: "item", name: "Old Rod", qty: 1, price: 5 }); await step();
  ok(results.s.at(-1)?.ok === false, "the Old Rod can't be listed", results.s.at(-1));
  room3.send("market:sell", { kind: "mon", uid: s0.party[0].uid, price: 5 }); await step();
  ok(results.s.at(-1)?.ok === false && (await loadS()).party.length === 1, "nor a party's only Pokémon");
  room3.send("market:sell", { kind: "item", name: "Poke Ball", qty: 1, price: 0 }); await step();
  ok(results.s.at(-1)?.ok === false, "nor anything for nothing");
  if (price < 1) console.log("  · the buyer won no money in six battles; the purchase checks were skipped");
  else {
    room3.send("market:sell", { kind: "item", name: "Poke Ball", qty: 2, price }); await step();
    const s1 = await loadS();
    ok(results.s.at(-1)?.ok === true && s1.bag["Poke Ball"] === s0.bag["Poke Ball"] - 2 && lists.s?.mine?.length === 1, "listing two Poké Balls takes them out of the stored bag", results.s.at(-1));
    room.send("market:search", { q: "poke" }); await step();
    const row = lists.b?.rows?.find((r: any) => r.item?.name === "Poke Ball");
    ok(!!row && row.price === price && row.mine === false && lists.b.rows.length === 1, "the other trainer finds it by searching", lists.b?.rows);
    room.send("market:search", { q: "30 poke" }); await step();
    ok(lists.b.rows.length === 0, "a search that doesn't match finds nothing");
    room3.send("market:buy", { id: row.id }); await step();
    ok(results.s.at(-1)?.ok === false, "the seller can't buy their own listing");
    room.send("market:buy", { id: row.id }); await step(500);
    const s2 = await loadS(), b2 = await load();
    const earned = Math.floor(price * 0.95);
    ok(results.b.at(-1)?.ok === true && b2.money === b0.money - price && b2.itemBox?.items?.some((i: any) => i.name === "Poke Ball" && i.qty >= 2), "buying takes the price and puts the goods in the buyer's Item Box", { money: b2.money, box: b2.itemBox });
    ok(s2.money === (s0.money | 0) + earned && (earned === 0 || econ.s?.money === s2.money), `the seller is paid the price less the fee (${earned} of ${price})`, { was: s0.money, now: s2.money });
    ok(Array.isArray(s2.marketSold) && s2.marketSold.at(-1)?.price === price, "and has a record of the sale", s2.marketSold);
    room.send("market:buy", { id: row.id }); await step();
    ok(results.b.at(-1)?.ok === false && (await load()).money === b2.money, "a sold listing can't be bought again");
    room3.send("save", { ...s2, marketSold: [], totalBattleEarnings: 5_000_000 }); await step();
    const s3b = await loadS();
    ok(s3b.marketSold?.length === s2.marketSold.length && !(s3b.totalBattleEarnings >= 5_000_000), "a save can't rewrite the sales record or the battle earnings", { sold: s3b.marketSold?.length, earned: s3b.totalBattleEarnings });
    ok((b2.totalBattleEarnings | 0) >= (b0.money | 0), "battle money is counted by the server towards the Millionaire achievements", b2.totalBattleEarnings);
  }
  room3.send("market:sell", { kind: "item", name: "Poke Ball", qty: 1, price: 999 }); await step();
  const mine = lists.s.mine[0];
  room.send("market:cancel", { id: mine.id }); await step();
  ok(results.b.at(-1)?.ok === false, "only the seller can take a listing down");
  room3.send("market:cancel", { id: mine.id }); await step();
  const s4 = await loadS();
  ok(lists.s.mine.length === 0 && s4.itemBox?.items?.some((i: any) => i.name === "Poke Ball" && i.qty === 1), "a listing taken down returns to the seller's Item Box", s4.itemBox);
  room3.leave();
}

console.log(fail ? `\n❌ ${fail} FAILED, ${pass} passed` : `\n✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
