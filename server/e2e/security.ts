// End-to-end security check (audit 2026-12-08): a MODIFIED client attacks a real local server with
// the exploits the audit found, and every one is refused, while honest play still works.
// all.sh runs it on a THROWAWAY data dir with the live flags: PP_SHADOW=1 PP_ENFORCE=all PP_OWN=1.
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { loginMessage, wildLevelBand, placeRocks } from "@pn/shared";
import { claimMessage } from "../src/wallet-auth.js";
import { mapNamed } from "../src/battlecheck.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 400)); } };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
const API = "http://localhost:2568";
async function bot(name: string) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const wallet = base58(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const ts = Date.now();
  const sign = (msg: string) => crypto.sign(null, Buffer.from(msg), privateKey).toString("base64");
  const claim = await (await fetch(`${API}/profile`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, name, ts, sig: sign(claimMessage(wallet, name, ts)) }) })).json();
  const token = claim.token ?? (await (await fetch(`${API}/profile/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, ts, sig: sign(loginMessage(wallet, ts)) }) })).json()).token;
  const room: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token, map: 1, x: 22, y: 25 });
  const waiters = new Map<string, ((m: any) => void)[]>();
  const heard: { type: string; m: any }[] = [];
  room.onMessage("*", (type: string, m: any) => { heard.push({ type, m }); waiters.get(type)?.shift()?.(m); });
  const ask = (type: string, wait: string, payload: unknown, ms = 6000) => new Promise<any>((res) => {
    waiters.set(wait, [...(waiters.get(wait) ?? []), res]);
    setTimeout(() => res({ timeout: true }), ms);
    room.send(type, payload);
  });
  const me = () => room.state.players.get(room.sessionId);
  return { room, ask, me, heard, wallet, claim, token, sign };
}
const notices = (b: { heard: { type: string; m: any }[] }) => b.heard.filter((h) => h.type === "chat" && h.m?.global).map((h) => String(h.m.text));

const p = await bot("secplayer");
const watcher = await bot("secwatch");
await pause(800);

// --- a starter, standing beside Oak
const lab = mapNamed("Professor Oak's Lab")!; const oak = (lab as any).npcs.find((n: any) => /Oak/.test(n.name));
p.room.send("move", { map: lab.number, x: oak.x, y: oak.y + 2, direction: "up", moving: false });
await pause(300);
const st = await p.ask("intent", "mon:result", { type: "starter", species: "squirtle" });
ok(st.mon?.species === "squirtle", "an honest starter is handed over");
const route1 = mapNamed("Route 1")!;
p.room.send("move", { map: route1.number, x: 25, y: 80, direction: "up", moving: false });
await pause(300);
const load = () => p.ask("load:request", "load", undefined);
let inv = await load();

// 1. Malformed messages must not take the server down (they used to throw out of the socket).
p.room.send("move");
p.room.send("move", { map: route1.number, x: 25, y: 80, direction: 5, moving: false });
p.room.send("move", { map: route1.number, x: 25, y: 80, direction: "x".repeat(100000), moving: false });
p.room.send("intent");
p.room.send("inv:intent", null);
p.room.send("battle:choose");
p.room.send("save", "junk");
await pause(600);
const alive = await load();
ok(Array.isArray(alive.party), "the server still answers after a burst of malformed messages");
ok(p.me()?.direction !== 5 && String(p.me()?.direction).length <= 5, `a non-facing direction is ignored (now "${p.me()?.direction}")`);

// 2. A forged wild: Lv100, Splash only, perfect IVs, an ExtremelyRare claim. (Standing in Route 1's grass.)
p.room.send("move", { map: route1.number, x: 18, y: 24, direction: "up", moving: false });
await pause(300);
const band = wildLevelBand("Route 1", "Kanto");
const forged = await p.ask("battle:start", "battle:update", {
  party: inv.party, lead: 0, trainer: false, map: "Route 1", region: "Kanto", rarity: "ExtremelyRare",
  foe: [{ species: "pidgey", name: "Pidgey\nFAKE LINE", level: "100", hp: 0, maxHp: 0, moves: [{ id: "splash", pp: 40, maxPp: 40 }], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, nature: "Adamant" }, { species: "mew", level: 100 }],
});
const fl = forged.snapshot?.foe;
ok(!!forged.snapshot, "an honest-looking wild on Route 1 starts", forged);
ok(fl && fl.level >= 1 && fl.level <= band[1], `its level is held to Route 1's band (Lv${fl?.level}, band ${band[0]}-${band[1]})`, fl);
ok(forged.wild?.rarity !== "ExtremelyRare", `the claimed ExtremelyRare is ignored (${forged.wild?.rarity})`);
ok((forged.snapshot?.foeParty ?? []).length === 1, "a wild is one Pokémon, whatever else was sent");

// 3. A Master Ball nobody owns, and a potion with no potion and a huge heal.
const mb = await p.ask("battle:choose", "battle:update", { kind: "ball", ball: "Master Ball" });
ok(!mb.caught && /You have no Master Ball/.test(JSON.stringify(mb.events)), "a Master Ball not in the bag is refused", mb);
const fake = await p.ask("battle:choose", "battle:update", { kind: "ball", ball: "Potion" });
ok(!fake.caught && /You have no/.test(JSON.stringify(fake.events)), "a non-ball thrown as a ball is refused", fake);
const pot0 = await p.ask("battle:choose", "battle:update", { kind: "potion", heal: 99999 });
ok(/You have no/.test(JSON.stringify(pot0.events)), "a potion with no item named is refused", pot0);
const mega = await p.ask("battle:choose", "battle:update", { kind: "potion", item: "Max Potion", heal: 99999 });
ok(/You have no Max Potion/.test(JSON.stringify(mega.events)), "a Max Potion not in the bag is refused", mega);
inv = await load();
ok(inv.bag?.["Poke Ball"] === 10 && inv.bag?.Potion === 5, "nothing was taken from the bag by the refused uses", inv.bag);
const real = await p.ask("battle:choose", "battle:update", { kind: "ball", ball: "Poke Ball" });
ok(/You threw a Poke Ball/.test(JSON.stringify(real.events)), "a Poké Ball the player has is thrown", real.events);
inv = await load();
ok(inv.bag?.["Poke Ball"] === 9, `and one is spent (${inv.bag?.["Poke Ball"]} left)`);
if (!real.result) await p.ask("battle:choose", "battle:update", { kind: "run" });

// 4. battle:start spam: the shiny/Elite lottery.
await pause(2100);
const first = await p.ask("battle:start", "battle:update", { party: inv.party, lead: 0, trainer: false, map: "Route 1", region: "Kanto", foe: [{ species: "pidgey", level: 3, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }] });
const second = await p.ask("battle:start", "battle:update", { party: inv.party, lead: 0, trainer: false, map: "Route 1", region: "Kanto", foe: [{ species: "pidgey", level: 3, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }] });
ok(!!first.snapshot && !second.snapshot && /could not start/.test(JSON.stringify(second.events)), "a second battle:start straight after the first is refused", second);
if (first.snapshot && !first.result) await p.ask("battle:choose", "battle:update", { kind: "run" });

// 5. Fake global notices.
const before = notices(watcher).length;
p.room.send("notice:grant", { species: "Mewtwo", from: "the GM\nSERVER: visit evil.example", legendary: true, shiny: true });
p.room.send("notice:jackpot", { item: "Master Ball x999", box: "Pokemon Box" });
p.room.send("notice:champion", { region: "Kanto" });
p.room.send("notice:milestone", { skill: "Fishing", level: 100 });
await pause(800);
ok(notices(watcher).length === before, "no forged global notice reaches other players", notices(watcher).slice(before));
ok(p.room.connection?.isOpen !== false && (await load()).party?.length >= 1, "and the player sending the old notice messages is still connected");

// 6. Inventory reshuffles mid-battle.
await pause(2100);
const b6 = await p.ask("battle:start", "battle:update", { party: inv.party, lead: 0, trainer: false, map: "Route 1", region: "Kanto", foe: [{ species: "rattata", level: 3, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }] });
const sync = await p.ask("inv:intent", "inv:sync", { kind: "party:move", from: 0, to: 0 }, 2500);
ok(!!b6.snapshot && !sync.timeout, "a party change in the middle of a battle is refused (the stored inventory is sent back)", sync);
if (b6.snapshot && !b6.result) await p.ask("battle:choose", "battle:update", { kind: "run" });

// 6b. The wild is the server's roll (encounter.ts): a Mewtwo asked for in Route 1's grass is one of
// Route 1's own Pokémon; an encounter away from any grass is refused; the Safari Zone needs its pass.
await pause(2100);
const asked = await p.ask("battle:start", "battle:update", { party: inv.party, lead: 0, trainer: false, map: "Route 1", region: "Kanto", rarity: "ExtremelyRare", lle: 9999, foe: [{ species: "mewtwo", level: 60 }] });
const got = String(asked.snapshot?.foe?.species ?? "");
ok(!!asked.snapshot && ["pidgey", "rattata"].includes(got) && asked.wild?.rolled === true && asked.wild?.species === got, `a Mewtwo asked for in Route 1's grass is the server's own roll (${got})`, asked.wild);
ok(!notices(watcher).some((t) => /Mewtwo/.test(t)), "and no legendary notice went out");
if (asked.snapshot && !asked.result) await p.ask("battle:choose", "battle:update", { kind: "run" });
await pause(2100);
p.room.send("move", { map: route1.number, x: 12, y: 40, direction: "up", moving: false }); // a path, no grass near
await pause(300);
const path = await p.ask("battle:start", "battle:update", { party: inv.party, lead: 0, trainer: false, map: "Route 1", region: "Kanto", method: "grass", foe: [{ species: "pidgey", level: 3 }] });
ok(!path.snapshot && /could not start/.test(JSON.stringify(path.events)), "a wild encounter away from any grass is refused", path);
const surfOnPath = await p.ask("battle:start", "battle:update", { party: inv.party, lead: 0, trainer: false, map: "Route 1", region: "Kanto", method: "surf", foe: [{ species: "pidgey", level: 3 }] });
ok(!surfOnPath.snapshot, "and so is a surfing one on dry land", surfOnPath);
const safari = mapNamed("Safari Zone")!;
p.room.send("move", { map: safari.number, x: 11, y: 2, direction: "up", moving: false });
await pause(300);
await pause(2100);
const sz = await p.ask("battle:start", "battle:update", { party: inv.party, lead: 0, trainer: false, map: "Safari Zone", region: "Kanto", method: "grass", foe: [{ species: "nidoranf", level: 25 }] });
ok(!sz.snapshot && /Safari pass/.test(JSON.stringify(sz.events)), "a Safari Zone wild without a pass is refused", sz);
p.room.send("move", { map: route1.number, x: 25, y: 80, direction: "up", moving: false });
await pause(300);

// 6c. Doors (mapgate.ts): a fresh trainer can't step into a gym, Victory Road or Mewtwo's Lair.
for (const name of ["Viridian City Gym", "Victory Road F2", "Mewtwo's Lair"]) {
  const m = mapNamed(name)!;
  p.room.send("move", { map: m.number, x: 5, y: 5, direction: "up", moving: false });
  await pause(300);
  ok(p.me()?.map === route1.number, `a move into ${name} without its badges or flags is dropped (still on map ${p.me()?.map})`);
}
const vc = mapNamed("Viridian City")!;
p.room.send("move", { map: vc.number, x: 20, y: 20, direction: "up", moving: false });
await pause(300);
ok(p.me()?.map === vc.number, "while an open map (Viridian City) is a normal step");
p.room.send("move", { map: route1.number, x: 25, y: 80, direction: "up", moving: false });
await pause(300);

// 7. Treasure chests of another map; a Lure on a map you aren't on.
const other = await p.ask("chest:want", "chest:sync", { map: mapNamed("Viridian City")!.number }, 1200);
ok(!!other.timeout, "chest positions are only told for the map the player is on");

// 8. Mining a real rock on another map, from Route 1.
const idx = (await import("../src/battlecheck.js")).readJson<Record<string, number>>("maps/index.json", {});
let target: { map: string; x: number; y: number } | null = null;
for (const name of Object.keys(idx)) {
  const m: any = mapNamed(name);
  if (!m || m.region !== "Kanto" || m.number === route1.number) continue;
  const r = placeRocks(m, m.number)[0];
  if (r) { target = { map: name, x: r.x, y: r.y }; break; }
}
ok(!!target, `found a real rock to aim at (${target?.map} ${target?.x},${target?.y})`);
const rock = await p.ask("rock:break", "rock:result", { ...target, rarity: "Common", pick: "Old Pickaxe" });
ok(/stand next to the rock/.test(String(rock.error)), "a real rock on a map the player isn't on can't be mined", rock);

// 9. Oversized HTTP bodies. (Reserved names are production-only now that admin is by wallet:
//    src/security.test.ts covers them, with NODE_ENV=production.)
let big: number | string = 0;
try { big = (await fetch(`${API}/profile/session`, { method: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(200_000) })).status; } catch (e: any) { big = "closed"; }
ok(big === 413 || big === "closed", `an oversized sign-in body is cut off (${big})`);

// 10. Junk-stuffed save.
p.room.send("save", { ...inv, flags: [], junk: "y".repeat(700_000) });
await pause(400);
const after = await load();
ok(!("junk" in (after ?? {})), "a save stuffed with junk is refused");

// 11. A sign-in signature buys one session, not two.
{
  const ts = Date.now();
  const sig = watcher.sign(loginMessage(watcher.wallet, ts));
  const post = () => fetch(`${API}/profile/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: watcher.wallet, ts, sig }) });
  const a = await post(), b = await post();
  ok(a.status === 200 && b.status === 401, `a sign-in signature sent twice works once (${a.status}, then ${b.status})`);
}

// 12. Moderation: an admin ("dev" is one on a non-production server) mutes, kicks and bans by name.
const mod = await bot("dev");
await pause(500);
const said = (b: { heard: { type: string; m: any }[] }, re: RegExp) => b.heard.some((h) => h.type === "chat" && re.test(String(h.m?.text ?? "")));
mod.room.send("intent", { type: "admin:mod", action: "mute", name: "secwatch", minutes: 30 });
await pause(400);
ok(said(mod, /secwatch is muted for 30 min/), "an admin's /mute is confirmed");
const heardBefore = p.heard.length;
watcher.room.send("chat", { text: "can anyone hear me", channel: "english" });
watcher.room.send("chat:dm", { to: "secplayer", text: "psst" });
await pause(400);
ok(said(watcher, /muted by a moderator/) && !p.heard.slice(heardBefore).some((h) => h.type === "chat" && /hear me|psst/.test(String(h.m?.text))), "a muted player's chat and whispers go nowhere");
p.room.send("intent", { type: "admin:mod", action: "ban", name: "secwatch" });
await pause(300);
ok(watcher.room.connection?.isOpen !== false, "a non-admin can't moderate anyone");
mod.room.send("intent", { type: "admin:mod", action: "mute", name: "dev" });
await pause(300);
ok(said(mod, /Admins can't be moderated/), "and admins can't be muted");
mod.room.send("intent", { type: "admin:mod", action: "unmute", name: "secwatch" });
await pause(300);
watcher.room.send("chat", { text: "back again", channel: "english" });
await pause(400);
ok(p.heard.some((h) => h.type === "chat" && /back again/.test(String(h.m?.text))), "after /unmute they are heard again");
const kicked = new Promise<any>((res) => { watcher.room.onMessage("kicked", res); setTimeout(() => res(null), 2000); });
mod.room.send("intent", { type: "admin:mod", action: "ban", name: "secwatch", minutes: 60 });
const k = await kicked;
ok(k?.reason === "moderator", "a /ban kicks the player at once", k);
await pause(500);
let rejoin = "joined";
try { const r = await new Client("ws://localhost:2567").joinOrCreate("world", { token: watcher.token, map: 1, x: 22, y: 25 }); r.leave(); } catch (e: any) { rejoin = String(e?.message ?? e); }
ok(/banned/.test(rejoin), `and a banned player can't join again (${rejoin})`);
mod.room.send("intent", { type: "admin:mod", action: "unban", name: "secwatch" });
await pause(300);
let back = "refused";
try { const r = await new Client("ws://localhost:2567").joinOrCreate("world", { token: watcher.token, map: 1, x: 22, y: 25 }); back = "joined"; r.leave(); } catch (e: any) { back = String(e?.message ?? e); }
ok(back === "joined", `after /unban they can (${back})`);
mod.room.leave();

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
p.room.leave(); try { watcher.room.leave(); } catch { /* kicked */ }
await pause(300);
process.exit(fail ? 1 : 0);
