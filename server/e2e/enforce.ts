// End-to-end check of the REFUSALS behind `PP_ENFORCE` (see src/enforce.ts), against a real local
// server. room.ts covers the server as it normally runs, where these checks only write a log line;
// this covers the same checks once they are switched to refuse, and that honest play still passes.
//
// Run it against a server on a THROWAWAY data dir, with the refusals on:
//   cd server && PP_DATA_DIR=$(mktemp -d) PP_SHADOW=1 PP_ENFORCE=all npx tsx src/index.ts &
//   cd server && npx tsx e2e/enforce.ts
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { loginMessage, areaRocks, placeRocks, CHAMPION_ARENA_FLAG, getGym, STORY_BOSSES } from "@pn/shared";
import { mapNamed, readJson, trainerTeams } from "../src/battlecheck.js";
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
ok(typeof session.token === "string", "signed in with a throwaway wallet");

const room: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token: session.token, map: 1, x: 25, y: 26 });
const waiters = new Map<string, ((m: any) => void)[]>();
const next = (type: string) => new Promise<any>((res, rej) => {
  waiters.set(type, [...(waiters.get(type) ?? []), res]);
  setTimeout(() => rej(new Error(`timed out waiting for ${type}`)), 10_000);
});
for (const t of ["load", "mon:result", "rock:result", "battle:update"]) room.onMessage(t, (m: any) => waiters.get(t)?.shift()?.(m));
room.onMessage("*", () => {});
const ask = (type: string, wait: string, payload: unknown) => { const p = next(wait); room.send(type, payload); return p; };
const walkTo = (map: number, x: number, y: number) => room.send("move", { map, x, y, direction: "down", moving: false });

await ask("load:request", "load", undefined);

// --- the starter is Oak's to give, at Oak
const lab = mapNamed(OAKS_LAB) as any;
const oak = (lab?.npcs ?? []).find(isOak);
ok(!!oak, "Professor Oak is in his lab in the map data");
const pick = (species: string) => ask("intent", "mon:result", { type: "starter", species });
let s = await pick("squirtle");
ok(!!s.error && !s.mon, "a starter asked for from the far side of the world is refused", s);
walkTo(lab.number, oak.x + 9, oak.y);
s = await pick("squirtle");
ok(!!s.error && !s.mon, "and from nine tiles off in his own lab", s);
walkTo(lab.number, oak.x, oak.y + 2);
s = await pick("squirtle");
ok(s.mon?.species === "squirtle", "standing by him, it is handed over", s);
const stored = (await ask("load:request", "load", undefined)).party;
ok(stored?.length === 1, "and stored");

// --- a battle has to be one the game offers, fought with the team on record
const tables = readJson<Record<string, Record<string, { species: string }[]>>>("data/encounters.json", {});
const route = "Route 1";
const local = Object.values(tables[route] ?? {})[0]?.[0]?.species;
ok(!!local, `${route} lists a wild Pokémon (${local})`);
const wildFoe = (species: string) => [{ species, name: species, level: 3, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] }];
const start = (party: unknown[], species: string) => ask("battle:start", "battle:update", { party, lead: 0, foe: wildFoe(species), map: route, region: "Kanto" });
const refused = (u: any) => u.snapshot === null && u.result === "run";

let u = await start(stored, "mewtwo");
ok(refused(u), `a wild Mewtwo on ${route} is refused`, u);
u = await ask("battle:start", "battle:update", { party: stored, lead: 0, foe: wildFoe("mewtwo"), map: route, region: "Kanto", fromRock: true });
ok(refused(u), "also when the client says a rock held it", u);
const forged = [{ ...stored[0], species: "blastoise", name: "Blastoise", level: 90 }];
u = await start(forged, local!);
ok(refused(u), "a team that isn't the stored one is refused", u);
u = await start(stored, local!);
ok(refused(u), `a listed wild fought from Oak's lab, not ${route}, is refused`, u);
walkTo((mapNamed(route) as any).number, 5, 5);
u = await start(stored, local!);
ok(!!u.snapshot && !u.result, "the real team against a listed wild starts", u);
for (let turn = 0; turn < 40 && !u.result; turn++) u = await ask("battle:choose", "battle:update", { kind: "move", arg: 1 });
ok(!!u.result, `and plays out (${u.result})`);

// --- a trainer has to be one the map has, bringing the team the game gives them
const index = readJson<Record<string, number>>("maps/index.json", {});
let duel: { map: string; npc: any; team: { species: string; level: number }[] } | null = null;
for (const name of Object.keys(index)) {
  const m = mapNamed(name) as any;
  for (const npc of m?.npcs ?? []) {
    if (!npc.isTrainer || npc.isGymLeader) continue;
    const team = trainerTeams(m, npc)[0];
    if (team?.length) { duel = { map: name, npc, team }; break; }
  }
  if (duel) break;
}
ok(!!duel, `found a trainer (${duel?.npc.name || duel?.npc.npcType} on ${duel?.map}: ${duel?.team.map((t) => `${t.species}:${t.level}`).join(",")})`);
if (duel) {
  const asFoe = (team: { species: string; level: number }[]) => team.map((t: any) => ({ ...t, name: t.name ?? t.species, hp: 0, maxHp: 0, moves: t.moves ?? [{ id: "tackle", pp: 35, maxPp: 35 }] }));
  const fight = (foe: unknown[], at: { x: number; y: number }, extra: object = {}) =>
    ask("battle:start", "battle:update", { party: stored, lead: 0, foe, trainer: true, trainerName: duel!.npc.name ?? "Trainer", map: duel!.map, npcAt: at, region: "Kanto", ...extra });
  const here = { x: duel.npc.x, y: duel.npc.y };
  const duelMap = (mapNamed(duel.map) as any).number;
  u = await fight(asFoe(duel.team), here);
  ok(refused(u), "a trainer fought from another map is refused", u);
  walkTo(duelMap, here.x + 9, here.y);
  u = await fight(asFoe(duel.team), here);
  ok(refused(u), "and from nine tiles off on his own map", u);
  walkTo(duelMap, here.x, here.y + 2);
  const weak = asFoe([{ species: "magikarp", level: 1 }]);
  u = await fight(weak, here);
  ok(refused(u), "a trainer made to bring a Lv1 Magikarp is refused", u);
  u = await fight(weak, here, { fromRock: true });
  ok(refused(u), "also when the client says a rock held it", u);
  u = await fight(asFoe(duel.team), { x: here.x + 1, y: here.y });
  ok(refused(u), "a trainer where the map has nobody is refused", u);
  u = await fight(asFoe(duel.team), here);
  ok(!!u.snapshot && !u.result, "the trainer's own team starts", u);
  for (let turn = 0; turn < 80 && !u.result; turn++) {
    u = await ask("battle:choose", "battle:update", { kind: "move", arg: 1 });
    if (!u.result && u.snapshot?.mustSwitch) break;
  }
  ok(!!u.result || !!u.snapshot, `and plays (${u.result ?? "still going"})`);
}

// --- a rock has to be where the layout puts it, and take a swing's worth of time
let mine: { name: string; number: number; rock: { x: number; y: number; rarity: string }; rocks: { x: number; y: number }[] } | null = null;
for (const name of Object.keys(index)) {
  if (!areaRocks(name)) continue;
  const m = mapNamed(name) as any;
  const rocks = m ? placeRocks(m, m.number) : [];
  const rock = rocks.find((r: any) => r.rarity === areaRocks(name)![0]);
  if (rock) { mine = { name, number: m.number, rock, rocks }; break; }
}
ok(!!mine, `found a rock to mine (${mine?.rock.rarity} at ${mine?.rock.x},${mine?.rock.y} on ${mine?.name})`);
if (mine) {
  const brk = (x: number, y: number) => ask("rock:break", "rock:result", { map: mine!.name, x, y, rarity: mine!.rock.rarity });
  let bare = { x: 0, y: 0 };
  while (mine.rocks.some((r) => r.x === bare.x && r.y === bare.y)) bare = { x: bare.x + 1, y: 0 };
  walkTo(mine.number, mine.rock.x, mine.rock.y + 1);
  let r = await brk(bare.x, bare.y);
  ok(/nothing to mine/i.test(r.error ?? "") && !r.items, "a rock the layout doesn't have is refused", r);
  r = await brk(mine.rock.x, mine.rock.y);
  ok(/didn't break/i.test(r.error ?? "") && !r.items, "a rock broken without swinging at it is refused", r);
  room.send("rock:begin", { map: mine.name, x: mine.rock.x, y: mine.rock.y });
  await sleep(300);
  r = await brk(mine.rock.x, mine.rock.y);
  ok(/didn't break/i.test(r.error ?? "") && !r.items, "and one broken a third of a second into the swing", r);
  room.send("rock:begin", { map: mine.name, x: mine.rock.x, y: mine.rock.y });
  await sleep(3_000);
  r = await brk(mine.rock.x, mine.rock.y);
  ok(!r.error && Array.isArray(r.items), "a full swing breaks it", r);
}

// --- an Elite Four title is the server's to give, and it opens the region's legendaries
{
  const lair = mapNamed("Mewtwo's Lair") as any;
  const arenaName = Object.keys(CHAMPION_ARENA_FLAG).find((m) => CHAMPION_ARENA_FLAG[m] === "beatKantoE4")!;
  const arena = mapNamed(arenaName) as any;
  const champ = (arena?.npcs ?? []).map((npc: any) => ({ npc, team: trainerTeams(arena, npc)[0] })).find((c: any) => c.team?.length);
  ok(!!lair && !!champ, `found Mewtwo's Lair and the Kanto Champion (${champ?.npc.name}: ${champ?.team.map((t: any) => `${t.species}:${t.level}`).join(",")})`);
  let now = await ask("load:request", "load", undefined);
  room.send("save", { ...now, flags: [...(now.flags ?? []), "vitem:1", "beatGiovanni", "quest:3", "beatKantoE4", "caughtShiny", "revivedFossil"], badges: [...(now.badges ?? []), "Boulder"] });
  await sleep(200);
  now = await ask("load:request", "load", undefined);
  ok(!now.flags?.includes("beatKantoE4") && now.flags?.includes("vitem:1"), "a save that claims the Kanto title doesn't get it (other flags are kept)", now.flags);
  ok(!now.flags?.includes("beatGiovanni") && !now.flags?.includes("quest:3"), "nor Giovanni's flag, nor a quest's", now.flags);
  ok(!now.flags?.includes("caughtShiny") && !now.flags?.includes("revivedFossil"), "nor the Catcher and fossil flags", now.flags);
  ok(!(now.badges ?? []).includes("Boulder"), "nor a badge", now.badges);
  // Articuno at home answers to the Kanto Elite Four (and to its feather on the lead). Mewtwo no
  // longer does: it wants the Legendary Map and 600 caught entries, whatever the titles.
  const seafoam = mapNamed("Seafoam Island F4") as any;
  const feathered = async () => {
    const cur = await ask("load:request", "load", undefined);
    room.send("save", { ...cur, party: cur.party.map((p: any, i: number) => (i === 0 ? { ...p, heldItem: "Feather of Articuno" } : p)) });
    await sleep(200);
    return (await ask("load:request", "load", undefined)).party;
  };
  const birdFight = (party: unknown[]) => ask("battle:start", "battle:update", { party, lead: 0, foe: wildFoe("articuno"), map: "Seafoam Island F4", region: "Kanto" });
  const lairFight = (party: unknown[]) => ask("battle:start", "battle:update", { party, lead: 0, foe: wildFoe("mewtwo"), map: "Mewtwo's Lair", region: "Kanto" });
  walkTo(seafoam.number, 5, 5);
  u = await birdFight(await feathered());
  ok(refused(u), "Articuno at home is refused before the Kanto Elite Four, feather or not", u);
  if (champ) {
    // A team that can win: without PP_OWN the party is still the client's to save, so this is an
    // honest player with a very strong Pokémon. What is being tested is the title, not the team.
    const ace = { ...now.party[0], species: "mewtwo", name: "Mewtwo", level: 100, hp: 999, maxHp: 999, moves: ["psystrike", "aurasphere", "icebeam", "thunderbolt"].map((id) => ({ id, pp: 40, maxPp: 40 })) };
    room.send("save", { ...now, party: [ace] });
    await sleep(200);
    const team = (await ask("load:request", "load", undefined)).party;
    walkTo(arena.number, champ.npc.x, champ.npc.y + 1);
    u = await ask("battle:start", "battle:update", { party: team, lead: 0, trainer: true, trainerName: champ.npc.name, map: arenaName, npcAt: { x: champ.npc.x, y: champ.npc.y }, region: "Kanto", boss: true,
      foe: champ.team.map((t: any) => ({ ...t, name: t.name ?? t.species, hp: 0, maxHp: 0, moves: t.moves ?? [{ id: "tackle", pp: 35, maxPp: 35 }] })) });
    // Security audit 2026-12-08: the Champion's title needs all eight of the region's badges on the
    // stored save. This player has none, so reaching his room is not enough: refused, no title.
    // (The honest road, eight gyms then the Champion, is played end to end by e2e/regions.ts.)
    ok(refused(u), "the Champion is refused to a player with none of the eight badges", u);
    now = await ask("load:request", "load", undefined);
    ok(!now.flags?.includes("beatKantoE4"), "and no Kanto title is on the stored save", now.flags);
    walkTo(lair.number, 5, 5);
    u = await lairFight(now.party);
    ok(refused(u), "Mewtwo in its Lair is still refused", u);
    walkTo(seafoam.number, 5, 5);
    u = await birdFight(await feathered());
    ok(refused(u), "and Articuno at home stays refused without the title", u);

    // gym order: Misty won't be fought before the Boulder Badge is on the stored save
    const gymOf = (who: string) => {
      for (const name of Object.keys(index)) {
        const m = mapNamed(name) as any;
        const npc = (m?.npcs ?? []).find((n: any) => n.isGymLeader && n.name === who);
        if (npc && getGym(who, name).badge) return { map: m, npc };
      }
      return null;
    };
    const challenge = (g: { map: any; npc: any }, party: unknown[]) => {
      walkTo(g.map.number, g.npc.x, g.npc.y + 1);
      return ask("battle:start", "battle:update", { party, lead: 0, trainer: true, trainerName: g.npc.name, map: g.map.name, npcAt: { x: g.npc.x, y: g.npc.y }, region: "Kanto", boss: true,
        foe: getGym(g.npc.name, g.map.name).team.map((t: any) => ({ ...t, name: t.name ?? t.species, hp: 0, maxHp: 0, moves: t.moves ?? [{ id: "tackle", pp: 35, maxPp: 35 }] })) });
    };
    const misty = gymOf("Misty");
    ok(!!misty, `found Misty (${misty?.map.name})`);
    if (misty) {
      u = await challenge(misty, now.party);
      ok(refused(u), "Misty is refused before the Boulder Badge", u);
    }
    // a badge is earned the same way: Brock, in his gym, with his own team
    let brock: { map: any; npc: any } | null = null;
    for (const name of Object.keys(index)) {
      const m = mapNamed(name) as any;
      const npc = (m?.npcs ?? []).find((n: any) => n.isGymLeader && n.name === "Brock");
      if (npc && getGym("Brock", name).badge) { brock = { map: m, npc }; break; }
    }
    ok(!!brock, `found Brock (${brock?.map.name})`);
    if (brock) {
      const gym = getGym("Brock", brock.map.name);
      walkTo(brock.map.number, brock.npc.x, brock.npc.y + 1);
      u = await ask("battle:start", "battle:update", { party: now.party, lead: 0, trainer: true, trainerName: "Brock", map: brock.map.name, npcAt: { x: brock.npc.x, y: brock.npc.y }, region: "Kanto", boss: true,
        foe: gym.team.map((t: any) => ({ ...t, name: t.name ?? t.species, hp: 0, maxHp: 0, moves: t.moves ?? [{ id: "tackle", pp: 35, maxPp: 35 }] })) });
      ok(!!u.snapshot && !u.result, "Brock's own team starts", u);
      for (let turn = 0; turn < 200 && !u.result; turn++) u = await ask("battle:choose", "battle:update", { kind: "move", arg: 1 + (turn % 4) });
      now = await ask("load:request", "load", undefined);
      ok(u.result === "win" && (now.badges ?? []).includes(gym.badge), `beating him puts the ${gym.badge} Badge on the stored save (${u.result})`, now.badges);
      // a story boss leaves his flag the same way: Giovanni at Silph Co.
      {
        const silph = mapNamed("Silph Co F1") as any, boss = STORY_BOSSES["Silph Co F1"];
        const gio = (silph?.npcs ?? []).find((n: any) => n.name === boss.npcName);
        ok(!!gio, "found Giovanni at Silph Co.");
        if (gio) {
          walkTo(silph.number, gio.x, gio.y + 1);
          u = await ask("battle:start", "battle:update", { party: now.party, lead: 0, trainer: true, trainerName: "Giovanni", map: "Silph Co F1", npcAt: { x: gio.x, y: gio.y }, region: "Kanto", boss: true,
            foe: boss.team.map((t: any) => ({ ...t, name: t.species, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] })) });
          for (let turn = 0; turn < 200 && !u.result; turn++) u = await ask("battle:choose", "battle:update", { kind: "move", arg: 1 + (turn % 4) });
          now = await ask("load:request", "load", undefined);
          ok(u.result === "win" && !!now.flags?.includes("beatGiovanni"), `beating him puts beatGiovanni on the stored save (${u.result})`, now.flags);
        }
      }
      // Surf comes with Koga's badge: until then a save can't switch it on, and a wild that
      // Pallet Town only has in its water (Tentacool) can't be met
      const pallet = mapNamed("Pallet Town") as any;
      const swim = (party: unknown[]) => { walkTo(pallet.number, 10, 10); return ask("battle:start", "battle:update", { party, lead: 0, foe: wildFoe("tentacool"), map: "Pallet Town", region: "Kanto" }); };
      room.send("save", { ...now, canSurf: true, canCut: true });
      await sleep(200);
      now = await ask("load:request", "load", undefined);
      ok(now.canSurf !== true && now.canCut !== true, "a save that switches Surf and Cut on doesn't get them", { canSurf: now.canSurf, canCut: now.canCut });
      u = await swim(now.party);
      ok(refused(u), "a Tentacool off Pallet Town is refused without Surf", u);
      if (misty) {
        u = await challenge(misty, now.party);
        ok(!!u.snapshot && !u.result, "and with it Misty's own team starts", u);
        for (let turn = 0; turn < 200 && !u.result; turn++) u = await ask("battle:choose", "battle:update", { kind: "move", arg: 1 + (turn % 4) });
        now = await ask("load:request", "load", undefined);
        // Surf is Koga's badge now (the original's rule): Misty's brings the badge and no more.
        ok(u.result === "win" && (now.badges ?? []).includes("Cascade") && now.canSurf !== true, `beating her puts the Cascade Badge on the stored save, and not Surf (${u.result})`, { badges: now.badges, canSurf: now.canSurf });
        room.send("save", { ...now, canSurf: true });
        await sleep(200);
        now = await ask("load:request", "load", undefined);
        ok(now.canSurf !== true, "and a save still can't switch Surf on");
        u = await swim(now.party);
        ok(refused(u), "the Tentacool is still refused", u);
      }
    }
  }
}

console.log(fail ? `\n❌ ${fail} FAILED, ${pass} passed` : `\n✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
