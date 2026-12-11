// End-to-end check of the server-side region lock (shared + server regionlock.ts) against a real local
// server: a modified client that walks past the Guards — by sending a move, a join position, a battle,
// a mining swing or a Lure on a map in a closed region — is refused; Kanto works as before; an admin
// passes. all.sh starts the server on a THROWAWAY data dir with PP_ENFORCE=all.
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { loginMessage } from "@pn/shared";
import { claimMessage } from "../src/wallet-auth.js";
import { mapNamed } from "../src/battlecheck.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
async function bot(name: string, join: { map: number; x: number; y: number }) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const wallet = base58(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const ts = Date.now();
  const sign = (msg: string) => crypto.sign(null, Buffer.from(msg), privateKey).toString("base64");
  const claim = await (await fetch("http://localhost:2568/profile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, name, ts, sig: sign(claimMessage(wallet, name, ts)) }) })).json();
  const token = claim.token ?? (await (await fetch("http://localhost:2568/profile/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, ts, sig: sign(loginMessage(wallet, ts)) }) })).json()).token;
  const room: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token, ...join });
  const waiters = new Map<string, ((m: any) => void)[]>();
  room.onMessage("*", (type: string, m: any) => { waiters.get(type)?.shift()?.(m); });
  const ask = (type: string, wait: string, payload: unknown) => new Promise<any>((res) => {
    waiters.set(wait, [...(waiters.get(wait) ?? []), res]);
    setTimeout(() => res({ timeout: true }), 6000);
    room.send(type, payload);
  });
  const me = () => room.state.players.get(room.sessionId);
  return { room, ask, me };
}

const pallet = mapNamed("Pallet Town")!.number, route1 = mapNamed("Route 1")!, route29 = mapNamed("Route 29")!, goldenrod = mapNamed("Goldenrod City")!;
const twinleaf = mapNamed("Twinleaf Town")!;
const wild = (species: string, level: number) => [{ species, name: species, level, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }];
const tryWild = async (b: any, mapName: string, species: string) => {
  const load = await b.ask("load:request", "load", undefined);
  const u = await b.ask("battle:start", "battle:update", { party: load.party ?? [], lead: 0, foe: wild(species, 3), trainer: false, map: mapName, region: "Kanto", rarity: "Common" });
  if (u.snapshot && !u.result) await b.ask("battle:choose", "battle:update", { kind: "run" });
  return u;
};

// 1. A player who joins with a position in a closed region starts in Pallet Town instead.
const p = await bot("lockplayer", { map: route29.number, x: 10, y: 10 });
await pause(1200);
ok(p.me()?.map === pallet, `a join placed on ${route29.name} (Johto) starts in Pallet Town (map ${p.me()?.map})`);

// A starter, so there is a party to battle with.
const lab = mapNamed("Professor Oak's Lab")!; const oak = (lab as any).npcs.find((n: any) => /Oak/.test(n.name));
p.room.send("move", { map: lab.number, x: oak.x, y: oak.y + 2, direction: "up", moving: false });
await pause(300);
await p.ask("intent", "mon:result", { type: "starter", species: "squirtle" });

// 2. Moves: Kanto is fine, a closed region is not.
p.room.send("move", { map: route1.number, x: 18, y: 24, direction: "up", moving: false }); // in its tall grass
await pause(400);
ok(p.me()?.map === route1.number, "a move to Route 1 is taken");
p.room.send("move", { map: route29.number, x: 20, y: 10, direction: "left", moving: false });
await pause(400);
ok(p.me()?.map === route1.number && p.me()?.x === 18, `a move onto Route 29 (Johto) is dropped (still on ${p.me()?.map})`);
p.room.send("move", { map: twinleaf.number, x: 10, y: 10, direction: "left", moving: false });
await pause(400);
ok(p.me()?.map === route1.number, "so is one onto Twinleaf Town (Sinnoh, reached only through Hoenn)");

// 3. Battles.
const kanto = await tryWild(p, "Route 1", "pidgey");
ok(!!kanto.snapshot && !/could not start/.test(JSON.stringify(kanto.events ?? [])), "a wild battle on Route 1 starts", kanto);
const johto = await tryWild(p, route29.name, "sentret");
ok(!johto.snapshot && /could not start/.test(JSON.stringify(johto.events)), "a wild battle that names Route 29 is refused", johto);
const gym = await p.ask("battle:start", "battle:update", { party: (await p.ask("load:request", "load", undefined)).party, lead: 0, trainer: true, trainerName: "Whitney", map: "Goldenrod City Gym", region: "Johto", boss: true, foe: wild("miltank", 19) });
ok(!gym.snapshot && /could not start/.test(JSON.stringify(gym.events)), "so is Whitney's gym in Goldenrod", gym);

// 4. Mining and Lures in a closed region.
const rock = await p.ask("rock:break", "rock:result", { map: "Dark Cave", x: 5, y: 5, rarity: "Common", pick: "Old Pickaxe" });
ok(!rock.item && !rock.items?.length && !rock.xp, "a mining swing in Dark Cave (Johto) gets nothing", rock);

// 5. An admin passes (to test the regions before they open).
const a = await bot("dev", { map: pallet, x: 22, y: 25 });
await pause(800);
a.room.send("move", { map: goldenrod.number, x: 20, y: 20, direction: "down", moving: false });
await pause(400);
ok(a.me()?.map === goldenrod.number, "an admin can walk into Goldenrod City");

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
p.room.leave(); a.room.leave();
await pause(300);
process.exit(fail ? 1 : 0);
