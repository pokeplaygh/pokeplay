// Battle-start checks (Stage 3f, shadow phase). battle:start still takes the team and the opponent
// from the client, so a tampered client can pick a weak foe and collect a real prize. These checks
// compare what it sent against what the game's own data says it should be facing. They only REPORT
// for now, under PP_SHADOW: once the log is clean on real play, the same checks can refuse a battle.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildTrainerTeam, dailyRoamMap, E4_FLAG_BY_REGION, FISHING_LEGENDARIES, getGym, GYM_PREREQ, GYMS, isMapBoss, LEGENDARY_SPAWNS, ROAMING_LEGENDARIES, STORY_BOSSES, utcDayNumber, FISH_CONTEST_MAP, contestRarity } from "@pn/shared";
import { hasKeyItem, isPillarWorld, PILLAR_DEX_NEEDED, dexNeededFor } from "@pn/shared";
import { ALTERING_CAVE, alteringLegend, alteringRarity } from "./altering.js";

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public");
export const readJson = <T>(rel: string, fallback: T): T => {
  // A leading byte-order mark would make JSON.parse throw, and the file would quietly read as missing.
  try { return JSON.parse(fs.readFileSync(path.join(PUBLIC, rel), "utf8").replace(/^\uFEFF/, "")) as T; } catch { return fallback; }
};

/** readJson, kept until the file changes on disk. Maps, the map index and the wild tables are read
 *  through this so a map saved by the Map Maker (or copied in by a deploy) is picked up on the next
 *  lookup, without restarting the server. One stat() per lookup; the parse only when it changed. */
const fresh = new Map<string, { mtime: number; value: unknown }>();
export function freshJson<T>(rel: string, fallback: T): T {
  let mtime = -1;
  try { mtime = fs.statSync(path.join(PUBLIC, rel)).mtimeMs; } catch { /* missing: -1 */ }
  const hit = fresh.get(rel);
  if (hit && hit.mtime === mtime) return hit.value as T;
  // A file that isn't there is not remembered (audit 2026-12-17): a move to map 100001, 100002, …
  // left one entry behind each, for ever. (One that WAS there and is gone still clears its entry.)
  if (mtime < 0) { if (hit) fresh.delete(rel); return fallback; }
  const value = readJson<T>(rel, fallback);
  fresh.set(rel, { mtime, value });
  return value;
}

interface MapNpc { x: number; y: number; name?: string; npcType: string; isTrainer?: boolean; isGymLeader?: boolean; customFunction?: string; }
interface MapInfo { number: number; name: string; region: string; width: number; height: number; npcs?: MapNpc[]; collision1?: (number | null)[][] | null; }
export interface FoeMon { species: string; level: number; }

export function mapNamed(name: string): MapInfo | null {
  const n = freshJson<Record<string, number>>("maps/index.json", {})[name];
  return n === undefined ? null : mapNumbered(n);
}

/** A map by its number, which is how the room tracks where a player is. */
export function mapNumbered(n: number): MapInfo | null {
  if (!Number.isInteger(n) || n < 0) return null;
  return freshJson<MapInfo | null>(`maps/map${n}.json`, null);
}

const teamKey = (team: FoeMon[]) => team.map((m) => `${String(m.species).toLowerCase()}:${m.level | 0}`).join(",");
const isLeaderNpc = (n: MapNpc, mapName: string) => STORY_BOSSES[mapName]?.npcName !== n.name && !!n.isGymLeader;

/** Every team this NPC can really bring. The same builders the client uses, so an honest fight
 *  always matches. A list because some leaders are flagged as plain trainers in the map data.
 *  ⚠ getGym() falls back to a generic team for any name, so it is only asked about real leaders:
 *  otherwise every route trainer could be claimed to bring that weak fallback. */
export function trainerTeams(m: MapInfo, npc: MapNpc): FoeMon[][] {
  const story = STORY_BOSSES[m.name];
  if (story?.npcName === npc.name) return story.scaleToParty === undefined ? [story.team] : [];
  const out: FoeMon[][] = [];
  if (npc.name && (npc.isGymLeader || npc.name in GYMS || isMapBoss(m.name))) out.push(getGym(npc.name, m.name).team);
  if (!npc.isTrainer || isLeaderNpc(npc, m.name)) return out;
  const leaders = (m.npcs ?? []).filter((n) => isLeaderNpc(n, m.name));
  const topLv = Math.max(0, ...leaders.flatMap((n) => getGym(n.name ?? "", m.name).team.map((t) => t.level)));
  const band: [number, number] | undefined = topLv > 0 ? [Math.max(2, topLv - 10), Math.max(3, topLv - 4)] : undefined;
  out.push(buildTrainerTeam(m.number, npc, band, m.region));
  return out;
}

/** The badge at stake in this trainer battle: the NPC standing there is a Gym Leader and the team
 *  sent is his gym's own. "" for everyone else, and in a rematch arena (getGym). The client pays
 *  the same badge off the same lookup (WorldScene startGymBattle). */
export function gymBadgeFor(mapName: string | undefined, at: { x: number; y: number } | undefined, foe: FoeMon[]): string {
  const m = mapName ? mapNamed(mapName) : null;
  const npc = m && at ? (m.npcs ?? []).find((n) => n.x === at.x && n.y === at.y) : undefined;
  if (!m || !npc?.name || !(npc.isGymLeader || npc.name in GYMS || isMapBoss(m.name))) return "";
  const gym = getGym(npc.name, m.name);
  return gym.badge && teamKey(gym.team) === teamKey(foe) ? gym.badge : "";
}

/** Gym order: a leader is fought only with the previous gym's badge (GYM_PREREQ), as the client
 *  asks in tryLeaderBattle. `badges` are the stored save's. Not asked on a boss map (a rematch
 *  arena, the Johto Elite Four's Koga) or of a story boss, who share names with gym leaders. */
export function gymGate(mapName: string | undefined, at: { x: number; y: number } | undefined, badges: string[]): string[] {
  const m = mapName ? mapNamed(mapName) : null;
  const npc = m && at ? (m.npcs ?? []).find((n) => n.x === at.x && n.y === at.y) : undefined;
  if (!m || !npc?.name || isMapBoss(m.name) || !isLeaderNpc(npc, m.name)) return [];
  const need = GYM_PREREQ[npc.name];
  return !need || badges.includes(need) ? [] : [`${npc.name} on ${m.name} before the ${need} Badge`];
}

/** The story flag at stake in this trainer battle: a story boss who leaves one (Giovanni at Silph
 *  Co., Frosty), or Giovanni as a Gym Leader with his gym's own team. "" for everyone else. The
 *  caller has already checked the team (checkTrainer), which is what covers a scaled boss. */
export function storyFlagFor(mapName: string | undefined, at: { x: number; y: number } | undefined, foe: FoeMon[]): string {
  const m = mapName ? mapNamed(mapName) : null;
  const npc = m && at ? (m.npcs ?? []).find((n) => n.x === at.x && n.y === at.y) : undefined;
  if (!m || !npc?.name) return "";
  const story = STORY_BOSSES[m.name];
  if (story?.npcName === npc.name) return story.flag ?? "";
  return npc.name === "Giovanni" && isLeaderNpc(npc, m.name) && teamKey(getGym(npc.name, m.name).team) === teamKey(foe) ? "beatGiovanni" : "";
}

/** What is wrong with a trainer battle's claim, if anything. */
export function checkTrainer(mapName: string | undefined, at: { x: number; y: number } | undefined, name: string | undefined, foe: FoeMon[]): string[] {
  const m = mapName ? mapNamed(mapName) : null;
  if (!m) return [`trainer on unknown map "${mapName}"`];
  const npc = at && (m.npcs ?? []).find((n) => n.x === at.x && n.y === at.y);
  if (!npc) return [`no NPC at ${at?.x},${at?.y} on ${mapName}`];
  const story = STORY_BOSSES[m.name];
  if (story?.npcName === npc.name && story.scaleToParty !== undefined) {
    // A scaled event boss: his species are fixed, his levels follow the player's party.
    const same = foe.map((f) => f.species).join() === story.team.map((t) => t.species).join();
    return same ? [] : [`${npc.name} brought the wrong species`];
  }
  const sent = teamKey(foe);
  return trainerTeams(m, npc).some((t) => teamKey(t) === sent) ? [] : [`${npc.name || npc.npcType} on ${mapName} brought ${sent}`];
}

type Tables = Record<string, Record<string, { species: string; rarity?: string }[]>>;
let tables: Tables | null = null;

/** This species' rarity on this map's own table, if it's listed there. */
export function listedRarity(mapName: string | undefined, species: string): string | undefined {
  tables = freshJson<Tables>("data/encounters.json", {});
  const sp = String(species).toLowerCase();
  for (const slots of Object.values(tables[mapName ?? ""] ?? {})) {
    const hit = slots.find((s) => s.species === sp);
    if (hit) return hit.rarity;
  }
  return undefined;
}

/** This species' rarity in the water a rod reaches on this map: the map's own fishing table.
 *  Undefined if it can't be fished here (a map with no fishing table has nothing on a rod). */
export function fishRarity(mapName: string | undefined, species: string): string | undefined {
  // The Fishing Contest's lake has no table in encounters.json: its pools are in shared fishcontest.ts.
  if (mapName === FISH_CONTEST_MAP) { const r = contestRarity(species); return r === "Legendary" ? undefined : r; }
  tables = freshJson<Tables>("data/encounters.json", {});
  const slots = tables[mapName ?? ""]?.fish ?? [];
  const hit = slots.find((s) => s.species === String(species).toLowerCase());
  return hit ? hit.rarity ?? "Common" : undefined;
}

/** Is this roaming legendary on this map today (or was it yesterday: a wild met just before
 *  00:00 UTC is fought just after)? */
export function roamsHere(mapName: string | undefined, species: string, day = utcDayNumber()): boolean {
  const sp = String(species).toLowerCase();
  if (!mapName || !ROAMING_LEGENDARIES.some((r) => r.species === sp)) return false;
  return dailyRoamMap(sp, day) === mapName || dailyRoamMap(sp, day - 1) === mapName;
}

/** Is this one of the fixed legendaries, on a map it lives on (or can be hooked on)? Its gates
 *  (the region's Elite Four, a quest flag, the season) are the client's: only the place is checked. */
export function legendLivesHere(mapName: string | undefined, species: string): boolean {
  const sp = String(species).toLowerCase();
  return !!mapName && [...LEGENDARY_SPAWNS, ...FISHING_LEGENDARIES].some((l) => l.species === sp && l.maps.includes(mapName));
}

/** A legendary answers to the Elite Four of the region its map is in (the client's legendary.ts):
 *  a fixed spawn marked `needE4`, and every roamer. `flags` are the stored save's. The Altering
 *  Cave's legendaries answer to its ticket instead, and the seasonal and fishing ones to nothing.
 *  Heatran also waits on a quest (`needFlag`), which the server marks when it pays the quest. */
export function legendGate(mapName: string | undefined, species: string, flags: string[], bag?: Record<string, number>, caught?: number, leadItem?: string | null): string[] {
  const sp = String(species).toLowerCase();
  if (!mapName || mapName === ALTERING_CAVE) return [];
  const homes = LEGENDARY_SPAWNS.filter((l) => l.species === sp && l.maps.includes(mapName));
  const out: string[] = [];
  // The creation trio and Arceus show only to their key (the original's rule, shared pillar.ts).
  // `bag` is the stored one; a caller without it (older tests) isn't checking keys.
  if (bag) for (const l of homes) if (l.needItem && !hasKeyItem(bag, l.needItem)) out.push(`wild ${sp} on ${mapName} without the ${l.needItem}`);
  // The birds at home show only to their feather on the lead. `leadItem`: null = holding nothing;
  // undefined = the caller isn't checking.
  if (leadItem !== undefined) for (const l of homes) if (l.needHeld && leadItem !== l.needHeld) out.push(`wild ${sp} on ${mapName} without the ${l.needHeld} on the lead`);
  if (caught !== undefined) for (const l of homes) if (l.needDex && caught < l.needDex) out.push(`wild ${sp} on ${mapName} with ${caught} caught Pokédex entries (needs ${l.needDex})`);
  const roamer = homes.length ? undefined : ROAMING_LEGENDARIES.find((r) => r.species === sp);
  if (bag && roamer?.needItem && roamsHere(mapName, sp) && !hasKeyItem(bag, roamer.needItem)) out.push(`wild ${sp} on ${mapName} without the ${roamer.needItem}`);
  const gated = homes.length ? homes.every((l) => l.needE4) : roamsHere(mapName, sp);
  if (!gated) return [...new Set(out)]; // an event legendary has one entry per way: say each reason once
  const region = mapNamed(mapName)?.region;
  const flag = region ? E4_FLAG_BY_REGION[region] : undefined;
  if (!(flag && flags.includes(flag))) out.push(`wild ${sp} on ${mapName} before the ${region ?? "region's"} Elite Four`);
  for (const l of homes) if (l.needFlag && !flags.includes(l.needFlag)) out.push(`wild ${sp} on ${mapName} without ${l.needFlag}`);
  return [...new Set(out)];
}

/** The worlds beyond Spear Pillar open to 600 caught Pokédex entries (shared pillar.ts). Any wild
 *  battle there by a save with fewer is one Cynthia never let in. */
export function pillarGate(mapName: string | undefined, caught: number | undefined): string[] {
  const need = isPillarWorld(mapName) ? PILLAR_DEX_NEEDED : dexNeededFor(mapName); // and the generation maps (shared zones.ts)
  if (!need || caught === undefined || caught >= need) return [];
  return [`wild battle on ${mapName} with ${caught} caught Pokédex entries (needs ${need})`];
}

/** Is this wild Pokémon one this map can produce? Its own table, a fixed
 *  legendary's home, a roaming legendary's map for the day, or the Altering Cave's daily roster.
 *  A swarm's species and a wild out of a rock are the room's to vouch for (checkBattleStart). */
export function checkWild(mapName: string | undefined, foe: FoeMon[]): string[] {
  if (foe.length !== 1) return [`wild battle with ${foe.length} foes`];
  const sp = String(foe[0].species).toLowerCase();
  if (mapName === ALTERING_CAVE) return alteringRarity(sp) || alteringLegend(sp) ? [] : [`wild ${sp} is not in the Altering Cave today`];
  if (mapName === FISH_CONTEST_MAP) return contestRarity(sp) ? [] : [`wild ${sp} is not in the Fishing Contest's pools`];
  if (roamsHere(mapName, sp) || legendLivesHere(mapName, sp)) return [];
  tables = freshJson<Tables>("data/encounters.json", {});
  const area = tables[mapName ?? ""] ?? {};
  const listed = Object.values(area).some((slots) => slots.some((s) => s.species === sp));
  return listed ? [] : [`wild ${sp} is not listed on ${mapName}`];
}

/** Is this wild one that this map only has for a surfer? Listed in the water here (the map's own
 *  surf table) and not in its grass or on a rod. Such a wild can't be met
 *  without Surf. The legendaries, the roamers and the Altering Cave are other checks' business. */
export function surfOnly(mapName: string | undefined, species: string): boolean {
  const sp = String(species).toLowerCase();
  if (!mapName || mapName === ALTERING_CAVE || roamsHere(mapName, sp) || legendLivesHere(mapName, sp)) return false;
  tables = freshJson<Tables>("data/encounters.json", {});
  const area = tables[mapName] ?? {};
  const lists = (slots?: { species: string }[]) => !!slots?.some((s) => s.species === sp);
  if (!lists(area.surf)) return false;
  return !Object.entries(area).some(([kind, slots]) => kind !== "surf" && lists(slots));
}

/** Surf: a wild that only a surfer meets here, claimed by a player the stored save says can't surf. */
export function surfGate(mapName: string | undefined, species: string, canSurf: boolean): string[] {
  return !canSurf && surfOnly(mapName, species) ? [`wild ${String(species).toLowerCase()} on ${mapName} is only met surfing, without Surf`] : [];
}

/** Does the team sent match the stored one? `flat` skips levels and HP: a tower team wears Lv100. */
export function checkParty(sent: { species: string; level: number }[], stored: unknown, flat: boolean): string[] {
  const party = Array.isArray(stored) ? (stored as { species: string; level: number }[]) : [];
  const show = (p: { species: string; level: number }[]) => p.map((m) => (flat ? m.species : `${m.species}:${m.level}`)).join(",");
  return show(sent ?? []) === show(party) ? [] : [`party sent ${show(sent ?? [])} but saved ${show(party)}`];
}

export interface BattleClaim {
  party: { species: string; level: number }[];
  foe?: FoeMon[];
  trainer?: boolean;
  trainerName?: string;
  map?: string;
  npcAt?: { x: number; y: number };
  exhibition?: boolean;
  fromRock?: boolean; // the server itself put this wild in a rock
  worldBoss?: boolean; // the server itself made this wild the World Boss (worldboss.ts)
}

/** How far (in tiles, along the grid) a player may be from the trainer they are fighting. A trainer
 *  spots you from 4 tiles and walks up, but `npcAt` stays where the map put him; the rest is slack
 *  for the server's idea of the player trailing by a step. */
export const TRAINER_REACH = 6;

/** Where the server has the player: the map by number, as the room tracks it. */
export interface Where { map: number; x: number; y: number; }

/** Is the player where this battle is said to happen? On the map it names, and for a trainer,
 *  within reach of him. Without this the right team could be fought from anywhere in the world. */
export function checkWhere(c: BattleClaim, where: Where | undefined): string[] {
  if (!where || c.exhibition) return [];
  const on = mapNumbered(where.map);
  const same = (!!on && on.name === c.map) || (c.map ? mapNamed(c.map)?.number === where.map : false);
  if (!same) return [`battle on ${c.map}, but the player is on ${on?.name ?? `map ${where.map}`}`];
  if (!c.trainer || !c.npcAt) return [];
  const d = Math.abs(c.npcAt.x - where.x) + Math.abs(c.npcAt.y - where.y);
  return d <= TRAINER_REACH ? [] : [`trainer at ${c.npcAt.x},${c.npcAt.y} on ${c.map} is ${d} tiles from the player (at ${where.x},${where.y})`];
}

/** Everything suspicious about a battle:start. A tower foe is already the server's own. */
export function checkBattleStart(c: BattleClaim, storedParty: unknown, where?: Where, swarmWild = false, flags?: string[], badges?: string[], canSurf?: boolean, own?: { bag?: Record<string, number>; caught?: number; leadItem?: string | null; staff?: boolean }): string[] {
  // `staff` (admin or Global Mod, the server's own word) waives only the two rules about being
  // ALLOWED somewhere: the Pokédex-count worlds and Surf. What a map can produce, the legendaries'
  // own conditions, the gym order, where the player stands and the party are checked as for anyone.
  const wildFoe = !c.trainer && !c.exhibition && !c.fromRock && !c.worldBoss ? c.foe?.[0] : undefined;
  const gate = wildFoe && flags ? [...legendGate(c.map, wildFoe.species, flags, own?.bag, own?.caught, own?.leadItem), ...(own?.staff ? [] : pillarGate(c.map, own?.caught))] : [];
  const surf = wildFoe && !swarmWild && canSurf !== undefined && !own?.staff ? surfGate(c.map, wildFoe.species, canSurf) : [];
  const foe = c.exhibition || c.fromRock || c.worldBoss || (swarmWild && !c.trainer) ? [] : c.trainer ? checkTrainer(c.map, c.npcAt, c.trainerName, c.foe ?? []) : checkWild(c.map, c.foe ?? []);
  const order = c.trainer && !c.exhibition && badges ? gymGate(c.map, c.npcAt, badges) : [];
  return [...foe, ...gate, ...surf, ...order, ...checkWhere(c, where), ...checkParty(c.party, storedParty, !!c.exhibition)];
}
