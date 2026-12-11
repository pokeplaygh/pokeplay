// Johto and Hoenn, start to finish, by a bot: every gym leader in order, then the region's Elite
// Four and Champion, against a real local server with the refusals on. The regions are still
// CLOSED to players (client regionlock.ts); this is the check that they can be finished the day
// they open: each leader is in the map data where the tables expect them, their team starts, a
// strong team beats it, the badge lands on the stored save, and the Champion's win brings the title.
//
//   cd server && PP_DATA_DIR=$(mktemp -d) PP_SHADOW=1 PP_ENFORCE=all PP_OPEN_REGIONS=1 npx tsx src/index.ts &
// (PP_OPEN_REGIONS lifts the server's region lock for this test only; e2e/regionlock.ts tests the lock.)
//   cd server && npx tsx e2e/regions.ts
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { loginMessage, getGym, GYM_PREREQ, CHAMPION_ARENA_FLAG } from "@pn/shared";
import { mapNamed } from "../src/battlecheck.js";
import { isOak, OAKS_LAB } from "../src/npccheck.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, detail?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, detail === undefined ? "" : JSON.stringify(detail).slice(0, 300)); } };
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
const room: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token: session.token, map: 1, x: 25, y: 26 });
const waiters = new Map<string, ((m: any) => void)[]>();
const next = (type: string) => new Promise<any>((res, rej) => {
  waiters.set(type, [...(waiters.get(type) ?? []), res]);
  setTimeout(() => rej(new Error(`timed out waiting for ${type}`)), 15_000);
});
for (const t of ["load", "mon:result", "battle:update"]) room.onMessage(t, (m: any) => waiters.get(t)?.shift()?.(m));
room.onMessage("*", () => {});
const ask = (type: string, wait: string, payload: unknown) => { const p = next(wait); room.send(type, payload); return p; };
const walkTo = (map: number, x: number, y: number) => room.send("move", { map, x, y, direction: "down", moving: false });
const load = () => ask("load:request", "load", undefined);

await load();
const lab = mapNamed(OAKS_LAB) as any;
const oak = (lab?.npcs ?? []).find(isOak);
walkTo(lab.number, oak.x, oak.y + 2);
await ask("intent", "mon:result", { type: "starter", species: "squirtle" });
const base = (await load()).party[0];

// A team that can win. Without PP_OWN the party is the client's to save, so this is an honest
// player with six very strong Pokémon: what is being tested is the regions, not the team.
const ACES: [string, string, string[]][] = [
  ["mewtwo", "Mewtwo", ["psystrike", "aurasphere", "icebeam", "thunderbolt"]],
  ["rayquaza", "Rayquaza", ["dragonclaw", "earthquake", "extremespeed", "outrage"]],
  ["kyogre", "Kyogre", ["surf", "icebeam", "thunder", "hydropump"]],
  ["groudon", "Groudon", ["earthquake", "stoneedge", "fireblast", "dragonclaw"]],
  ["dialga", "Dialga", ["flashcannon", "dracometeor", "aurasphere", "earthpower"]],
  ["giratina", "Giratina", ["shadowball", "dragonpulse", "aurasphere", "earthquake"]],
];
// Fully trained (perfect IVs, 252 EVs in the attacking stats and Speed): since the security audit of
// 2026-12-08 every Champion fights with his real moves, not the Tackle this script used to send.
const IV31 = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
const EVS = { hp: 4, atk: 252, def: 0, spa: 252, spd: 0, spe: 0 };
const team = ACES.map(([species, name, moves], i) => ({ ...base, uid: `${base.uid ?? "ace"}-${i}`, species, name, level: 100, hp: 999, maxHp: 999, status: "", heldItem: "", ivs: IV31, evs: { ...EVS }, nature: "Hardy", moves: moves.map((id) => ({ id, pp: 40, maxPp: 40 })) }));
const fresh = async () => { const now = await load(); room.send("save", { ...now, party: team }); await sleep(150); return (await load()).party; };

interface Stop { who: string; map: string; badge?: string; title?: string }
const fight = async (s: Stop, region: string): Promise<{ started: boolean; result: string | null; turns: number; u: any }> => {
  const m = mapNamed(s.map) as any;
  const npc = (m?.npcs ?? []).find((n: any) => n.name === s.who && n.isTrainer);
  if (!m || !npc) return { started: false, result: "no such trainer in the map data", turns: 0, u: null };
  const party = await fresh();
  walkTo(m.number, npc.x, npc.y + 1);
  let u = await ask("battle:start", "battle:update", { party, lead: 0, trainer: true, trainerName: npc.name, map: m.name, npcAt: { x: npc.x, y: npc.y }, region, boss: true,
    foe: getGym(npc.name, m.name).team.map((t: any) => ({ ...t, name: t.name ?? t.species, hp: 0, maxHp: 0, moves: t.moves ?? [{ id: "tackle", pp: 35, maxPp: 35 }] })) });
  if (!u.snapshot || u.result) return { started: false, result: u.result, turns: 0, u };
  let turns = 0;
  for (; turns < 400 && !u.result; turns++) {
    const snap = u.snapshot;
    if (snap?.needSwitch) {
      const to = (snap.myParty ?? []).find((p: any) => !p.fainted && !p.active);
      u = await ask("battle:choose", "battle:update", { kind: "switch", arg: to?.index ?? 0 });
    } else u = await ask("battle:choose", "battle:update", { kind: "move", arg: 1 + (turns % 4) });
  }
  await sleep(120);
  return { started: true, result: u.result, turns, u };
};

const REGIONS: { region: string; stops: Stop[] }[] = [
  { region: "Johto", stops: [
    { who: "Falkner", map: "Violet City Gym", badge: "Zephyr" }, { who: "Bugsy", map: "Azalea Town Gym", badge: "Hive" },
    { who: "Whitney", map: "Goldenrod City Gym", badge: "Plain" }, { who: "Morty", map: "Ecruteak City Gym", badge: "Fog" },
    { who: "Chuck", map: "Cianwood City Gym", badge: "Storm" }, { who: "Jasmine", map: "Olivine City Gym", badge: "Mineral" },
    { who: "Pryce", map: "Mahogany Town Gym", badge: "Glacier" }, { who: "Clair", map: "Blackthorn City Gym", badge: "Rising" },
    { who: "Will", map: "Johto Elite Four F1" }, { who: "Koga", map: "Johto Elite Four F2" }, { who: "Bruno", map: "Johto Elite Four F3" },
    { who: "Karen", map: "Johto Elite Four F4" }, { who: "Lance", map: "Johto Elite Four F5", title: "beatJohtoE4" },
  ] },
  { region: "Hoenn", stops: [
    { who: "Roxanne", map: "Rustboro City Gym", badge: "Stone" }, { who: "Brawley", map: "Dewford Town Gym", badge: "Knuckle" },
    { who: "Wattson", map: "Mauville City Gym", badge: "Dynamo" }, { who: "Flannery", map: "Lavaridge Town Gym", badge: "Heat" },
    { who: "Norman", map: "Petalburg City Gym Back Rooms", badge: "Balance" }, { who: "Winona", map: "Fortree City Gym", badge: "Feather" },
    { who: "Tate", map: "Mossdeep City Gym" }, { who: "Liza", map: "Mossdeep City Gym", badge: "Mind" },
    { who: "Juan", map: "Sootopolis City Gym", badge: "Rain" },
    { who: "Sidney", map: "Hoenn Elite Four F1" }, { who: "Phoebe", map: "Hoenn Elite Four F2" }, { who: "Glacia", map: "Hoenn Elite Four F3" },
    { who: "Drake", map: "Hoenn Elite Four F4" }, { who: "Wallace", map: "Hoenn Champion Room", title: "beatHoennE4" },
  ] },
];

for (const { region, stops } of REGIONS) {
  console.log(`\n== ${region}`);
  // the second gym won't be fought before the first badge
  const second = stops[1];
  const early = await fight(second, region);
  ok(!early.started && GYM_PREREQ[second.who] === stops[0].badge, `${second.who} is refused before the ${stops[0].badge} Badge`, early.result);
  for (const s of stops) {
    const before = await load();
    const r = await fight(s, region);
    const now = await load();
    const team = getGym(s.who, s.map).team.map((t: any) => `${t.species}:${t.level}`).join(",");
    ok(r.started, `${s.who} (${s.map}) is there and the fight starts`, r.u ?? r.result);
    ok(r.result === "win", `${s.who} is beaten in ${r.turns} turns (${r.result}) [${team}]`);
    if (s.badge) ok((now.badges ?? []).includes(s.badge) && getGym(s.who, s.map).badge === s.badge, `and the ${s.badge} Badge is on the stored save`, now.badges);
    else if (!s.title) ok((now.badges ?? []).length === (before.badges ?? []).length, `${s.who} gives no badge`, now.badges);
    if (s.title) ok(CHAMPION_ARENA_FLAG[s.map] === s.title && !!now.flags?.includes(s.title), `and the ${region} title (${s.title}) is on the stored save`, now.flags);
    ok((now.money | 0) > (before.money | 0), `${s.who} pays out (₽${(now.money | 0) - (before.money | 0)})`);
  }
}
const end = await load();
ok((end.badges ?? []).length === 16, "sixteen badges in all", end.badges);

console.log(fail ? `\n❌ ${fail} FAILED, ${pass} passed` : `\n✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
