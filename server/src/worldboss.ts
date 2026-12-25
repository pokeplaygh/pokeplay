// World Bosses, as the original ran them before it switched them off "pending rework". Source: the
// forum Game Guide's World Boss section (~/pp-frlg-data/forum/game_guide_18395.txt, "This is the old
// way for World Bosses"). What it says, and where each piece lives:
//
//   · "You must have beaten the Kanto Elite Four … you are given a 'Power Ticket' (if you have already
//     beaten them you will have to do it again to receive this). This item when clicked will tell you
//     how long until the next World Boss. Note: This does not get used up."     → POWER_TICKET
//   · "Every 24-48 hours a World boss will appear on a random map. … players must encounter pokemon
//     on the target map and they have a 50% chance to encounter the world boss. Depending on the map
//     you can grind / surf / fish for the encounter."           → WB_GAP_*, WB_ENCOUNTER_CHANCE
//   · "It is not possible to catch the World boss. Even with a master ball!"
//   · "Some moves are restricted similar to Elite battles"
//   · "World bosses will be level 85, they will have x1.75 stats as well as a huge HP pool
//     (13,000,000) … Every World boss has a few unique movesets, along with additional 'special' moves
//     they have a small chance at using."                         → WB_LEVEL, WB_STAT_MULT, WB_HP
//   · "Any damage players do to the World boss during their battles will be deducted from its total
//     HP. … damage tiers are 2.5k/10k/25k/50k/100k/200k/300k/400k … minimum of 2.5k damage to receive
//     a prize … caps out at 400k."                                                    → WB_TIERS
//   · "For the Charms drop, you need to do atleast 25k Damage."                     → WB_CHARM_MIN
//   · "If you run from the Boss battle or are defeated, you are able to rejoin."
//   · "The first player who defeats the World boss (the person to make the final hit) will be given an
//     IV Reset, then rewards will be given to every player who participated based on how much damage
//     they did, providing they are online at the time."
//   · Rewards: the four charms, Common…Extremely Rare Eggs, IV Resets, TM Boxes, Mystery Boxes; and
//     "The top 3 players who deal the most damage … have a 15%/10%/5% chance to get the Legendary Egg".
//   · The 17 bosses, and the event sets (Halloween: Darkrai, Giratina, Yveltal; Christmas: Suicune,
//     Articuno).                                                          → WB_BOSSES, WB_EVENT_BOSSES
//
// NOT documented, so these are OURS (told to the owner): how many prizes each tier pays and what they
// are drawn from (WB_PRIZE_TABLE), the charm odds, the Divine moves' numbers (server-battle.ts), the
// map list (the guide's map is an image we cannot read), and what happens if nobody kills a boss: it
// leaves after WB_MAX_MS (30 minutes, owner 2026-12-14) and everyone who hit it is paid by damage; the
// next one comes 24-48 hours after that.
//
// ⚠ Kept on disk (worldboss.json in PP_DATA_DIR, beside the saves): a 13,000,000 HP fight may take
// days, and a restart or deploy must not reset the pool or anyone's damage.
import fs from "node:fs";
import path from "node:path";
import { regionShut, seasonOfMap, isBoostedWorld, dexNeededFor, ALTERING_CAVE, WATER_TEMPLE, isAncientDungeon, isBattleZone, isPillarWorld } from "@pn/shared";
import { freshJson, mapNamed } from "./battlecheck.js";
import { dexSpecies } from "./gamedata.js";

export const POWER_TICKET = "Power Ticket";
export const WB_HP = 13_000_000;
/** SECURITY (audit 2026-12-17): the most one action may take off the pool. The strongest honest hit
 *  (a boosted, super-effective critical from a Lv100) is around 25,000; anything far above that is a
 *  move working by a share of the boss's 13,000,000 HP that slipped past the move list. Such a hit is
 *  credited at this cap and never counts as the kill. */
export const WB_MAX_HIT = 50_000;
export const WB_LEVEL = 85;
export const WB_STAT_MULT = 1.75;
export const WB_ENCOUNTER_CHANCE = 0.5;
export const WB_GAP_MIN_MS = 24 * 3600_000;
export const WB_GAP_MAX_MS = 48 * 3600_000;
export const WB_TIERS = [2_500, 10_000, 25_000, 50_000, 100_000, 200_000, 300_000, 400_000];
export const WB_CHARM_MIN = 25_000;
/** A World Boss stays at most this long (owner, 2026-12-14). Not beaten by then, it leaves, and the
 *  prizes are shared out by damage just as for a kill (no final-hit prize, nobody dealt one). */
export const WB_MAX_MS = 30 * 60_000;
/** The boss has been up for its whole time. */
export const bossTimedOut = (now = Date.now()): boolean => !!state.boss && now - (state.boss.since || now) >= WB_MAX_MS;
export const WB_TOP_EGG = [0.15, 0.10, 0.05];
export const WB_FINAL_HIT = "IV Reset";
export const WB_BOSSES = ["articuno", "azelf", "cresselia", "darkrai", "entei", "heatran", "latias", "latios", "mesprit",
  "moltres", "mew", "raikou", "regigigas", "shaymin", "suicune", "uxie", "zapdos"];
export const WB_EVENT_BOSSES: Record<string, string[]> = { halloween: ["darkrai", "giratina", "yveltal"], christmas: ["suicune", "articuno"] };
export const WB_CHARMS = ["Rare Charm", "Greed Charm", "Growth Charm", "Hunter Charm"];
/** One draw per tier reached (ours). Weights. */
export const WB_PRIZE_TABLE: [string, number][] = [
  ["Mystery Box", 25], ["TM Box", 25], ["Common Egg", 14], ["Uncommon Egg", 11], ["Rare Egg", 9],
  ["Very Rare Egg", 6], ["Extremely Rare Egg", 3], ["IV Reset", 7],
];
/** The chance of a charm, per tier reached from 25k up. Ours, as the guide gives no figure: the owner
 *  (2026-12-17) wanted it rare, as in the original, so 1% a tier: 25k = 1%, 400k = 6%. */
export const WB_CHARM_PER_TIER = 0.01;

export interface WorldBoss {
  species: string;
  map: string;
  maxHp: number;
  hp: number;
  since: number;
  damage: Record<string, number>; // wallet → total damage dealt
  names: Record<string, string>;  // wallet → trainer name, for the boards
}
interface State { boss: WorldBoss | null; nextAt: number; last?: { species: string; at: number; by: string } }

const DATA_DIR = process.env.PP_DATA_DIR || process.cwd();
const FILE = path.join(DATA_DIR, "worldboss.json");
let state: State = { boss: null, nextAt: 0 };

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
    const b = raw?.boss;
    state = {
      boss: b && typeof b.species === "string" && typeof b.map === "string"
        ? { species: b.species, map: b.map, maxHp: Math.max(1, +b.maxHp || WB_HP), hp: Math.max(0, Math.floor(+b.hp || 0)), since: +b.since || 0,
            damage: Object.fromEntries(Object.entries(b.damage ?? {}).map(([w, n]) => [w, Math.max(0, Math.floor(+(n as number) || 0))])),
            names: { ...(b.names ?? {}) } }
        : null,
      nextAt: +raw?.nextAt || 0,
      last: raw?.last,
    };
    if (state.boss) console.log(`[worldboss] ${state.boss.species} on ${state.boss.map}, ${state.boss.hp.toLocaleString()} HP left`);
  } catch { /* no file yet: nothing running, the scheduler picks a time */ }
}
load();

let dirty = false;
function flush() {
  dirty = false;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE + ".tmp", JSON.stringify(state));
    fs.renameSync(FILE + ".tmp", FILE);
  } catch (e) { console.warn("[worldboss] could not persist:", e); }
}
/** Damage comes in every turn of every boss battle: written at most once a second. */
function flushSoon() { if (!dirty) { dirty = true; setTimeout(flush, 1000).unref?.(); } }
export function flushWorldBossNow() { if (dirty) flush(); }

export const worldBoss = (): WorldBoss | null => state.boss;
export const nextBossAt = (): number => state.nextAt;
export const lastBoss = () => state.last;

/** The next spawn, 24 to 48 hours from `now`. */
export function scheduleNext(now = Date.now(), rnd: () => number = Math.random): number {
  state.nextAt = now + WB_GAP_MIN_MS + Math.floor(rnd() * (WB_GAP_MAX_MS - WB_GAP_MIN_MS));
  flush();
  return state.nextAt;
}

/** The maps a boss may appear on: every map with wild Pokémon that any player may walk, minus the
 *  special ones (event worlds, the gated and boosted maps, the Altering Cave, the Water Temple, the
 *  Ancient Dungeon, the Battle Zone, the Safari Zones). */
export function bossMaps(): string[] {
  const t = freshJson<Record<string, Record<string, unknown[]>>>("data/encounters.json", {});
  return Object.keys(t).filter((name) => {
    if (name === "*" || !Object.values(t[name] ?? {}).some((s) => Array.isArray(s) && s.length)) return false;
    const m = mapNamed(name);
    if (!m || regionShut(String(m.region ?? ""))) return false;
    if (seasonOfMap(name) || isBoostedWorld(name) || isPillarWorld(name) || dexNeededFor(name) || isBattleZone(name) || isAncientDungeon(name)) return false;
    if (name === ALTERING_CAVE || name === WATER_TEMPLE || /safari|raid/i.test(name)) return false;
    return true;
  });
}

/** Which bosses can come now: the event's own set while its event runs, else the seventeen. */
export function bossPool(season?: string | null): string[] {
  return (season && WB_EVENT_BOSSES[season]) || WB_BOSSES;
}

/** `hp`: an admin's test boss can start with less than the full pool (it keeps the full maximum). */
export function spawnBoss(species: string, map: string, now = Date.now(), hp = WB_HP): WorldBoss {
  state.boss = { species, map, maxHp: WB_HP, hp: Math.max(1, Math.min(WB_HP, Math.floor(hp))), since: now, damage: {}, names: {} };
  state.nextAt = 0;
  flush();
  return state.boss;
}

/** A random boss on a random map (the scheduler, or an admin's /wbspawn with nothing named). */
export function spawnRandom(season?: string | null, now = Date.now(), rnd: () => number = Math.random): WorldBoss | null {
  const maps = bossMaps(), pool = bossPool(season);
  if (!maps.length) return null;
  return spawnBoss(pool[Math.floor(rnd() * pool.length)], maps[Math.floor(rnd() * maps.length)], now);
}

export function despawn(): void { state.boss = null; flush(); }

/** Credit `amount` damage to `wallet` and take it off the pool. `killed` on the hit that empties it. */
export function dealDamage(wallet: string, name: string, amount: number): { hp: number; killed: boolean } {
  const b = state.boss;
  if (!b || b.hp <= 0) return { hp: 0, killed: false };
  const dmg = Math.max(0, Math.min(b.hp, Math.floor(amount)));
  if (!dmg) return { hp: b.hp, killed: false };
  b.hp -= dmg;
  b.damage[wallet] = (b.damage[wallet] ?? 0) + dmg;
  b.names[wallet] = name;
  flushSoon();
  return { hp: b.hp, killed: b.hp <= 0 };
}

/** Divine Grace: the boss takes back what it just lost. The players keep their credit for it. */
export function healBoss(amount: number): number {
  const b = state.boss;
  if (!b || b.hp <= 0) return 0;
  b.hp = Math.min(b.maxHp, b.hp + Math.max(0, Math.floor(amount)));
  flushSoon();
  return b.hp;
}

export const damageOf = (wallet: string): number => state.boss?.damage[wallet] ?? 0;
/** How many of the eight damage tiers this much damage reaches (0 = no prize). */
export const tierOf = (damage: number): number => WB_TIERS.filter((t) => damage >= t).length;

/** Everyone who hit it, most damage first. */
export function standings(b: WorldBoss | null = state.boss): { wallet: string; name: string; damage: number }[] {
  if (!b) return [];
  return Object.entries(b.damage).map(([wallet, damage]) => ({ wallet, name: b.names[wallet] ?? "?", damage })).sort((a, b2) => b2.damage - a.damage);
}

const pickWeighted = (table: [string, number][], rnd: () => number): string => {
  const total = table.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [item, w] of table) { if ((r -= w) < 0) return item; }
  return table[table.length - 1][0];
};

/** One player's prize for a boss beaten: one draw per tier reached, a chance of a charm from 25k, the
 *  legendary's own egg for the top three, and the IV Reset for the final hit. */
export function prizesFor(o: { damage: number; place: number; species: string; finalHit: boolean; rnd?: () => number }): { item: string; qty: number }[] {
  const rnd = o.rnd ?? Math.random;
  const out = new Map<string, number>();
  const add = (item: string) => out.set(item, (out.get(item) ?? 0) + 1);
  const tiers = tierOf(o.damage);
  for (let i = 0; i < tiers; i++) add(pickWeighted(WB_PRIZE_TABLE, rnd));
  if (o.damage >= WB_CHARM_MIN) {
    const charmTiers = WB_TIERS.filter((t) => t >= WB_CHARM_MIN && o.damage >= t).length;
    if (rnd() < charmTiers * WB_CHARM_PER_TIER) add(WB_CHARMS[Math.floor(rnd() * WB_CHARMS.length)]);
  }
  const eggOdds = WB_TOP_EGG[o.place];
  const egg = `${dexSpecies(o.species)?.name ?? o.species} Egg`;
  if (tiers > 0 && eggOdds !== undefined && rnd() < eggOdds) add(egg);
  if (o.finalHit) add(WB_FINAL_HIT);
  return [...out].map(([item, qty]) => ({ item, qty }));
}

/** The boss is down: work out everyone's prizes, clear it and set the next one. The room delivers
 *  them (to those online, as the original did) and tells the server. */
export function finishBoss(finalWallet: string, now = Date.now(), rnd: () => number = Math.random): {
  boss: WorldBoss; prizes: { wallet: string; name: string; damage: number; items: { item: string; qty: number }[] }[];
} | null {
  const b = state.boss;
  if (!b) return null;
  const prizes = standings(b).map((s, place) => ({ ...s, items: prizesFor({ damage: s.damage, place, species: b.species, finalHit: s.wallet === finalWallet, rnd }) }));
  state.last = { species: b.species, at: now, by: b.names[finalWallet] ?? "?" };
  state.boss = null;
  scheduleNext(now, rnd);
  return { boss: b, prizes };
}

/** Test hook: start from a clean slate. */
export function _resetWorldBoss(): void { state = { boss: null, nextAt: 0 }; }
