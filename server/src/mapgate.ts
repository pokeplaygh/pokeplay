// Which maps a player can REACH, server side (security follow-up, 2026-12-08).
//
// The server took the player's position on trust: a modified client could send a move onto any map
// at all, so a door that wants a badge, a key, a Pokédex count or the Elite Four (the client's own
// evalCondition, state.ts) stopped nobody who skipped it. Every exit in the map data carries those
// conditions, so the server can work out, for a given save, every map reachable by walking through
// doors it is allowed through, and refuse a move to any other.
//
// FAIL-OPEN on purpose. A condition the server can't judge exactly (a clan, fossil shards, a skill
// level, a team move, the event switches) counts as met, and a map no exit leads into (reached by an
// NPC, a boat, Fly, a pillar world, a season world) is a starting point: an honest player is never
// held back by something this file doesn't understand. What it does judge are the gates that matter:
// badges, key items and HMs, the Elite Four titles, the story and quest flags, the Pokédex counts and
// the Safari Zone and Altering Cave passes.
import { hasKeyItem, DEX_GATE_MAX } from "@pn/shared";
import { freshJson } from "./battlecheck.js";
import { storedBadges, storedFlags } from "./flags.js";
import { projectInventory } from "./inventory.js";

type Cond = { type?: number; isNot?: boolean; param1?: unknown };
type Exit = { x: number; y: number; targetMap: string; conditions?: Cond[] };
interface Graph { names: string[]; out: Map<string, { to: string; conds: Cond[] }[]>; starts: string[]; conds: Cond[]; unique: Cond[] }

// The client's lists (state.ts SOURCED_ITEMS / EARNABLE_BADGES): a gate on anything else stays open.
const SOURCED_ITEMS = new Set(["HM01 - Cut", "HM02 - Fly", "HM03 - Surf", "HM05 - Flash", "Poke Flute", "SS Anne Ticket", "Squirtbottle", "Silph Scope", "Secret Key", "Ancient Key", "Lift Key", "Castle Key", "Mossy Key"]);
const EARNABLE_BADGES = new Set([
  "Boulder", "Cascade", "Thunder", "Rainbow", "Marsh", "Soul", "Volcano", "Earth",
  "Zephyr", "Hive", "Plain", "Fog", "Storm", "Mineral", "Glacier", "Rising",
  "Stone", "Knuckle", "Dynamo", "Heat", "Balance", "Feather", "Mind", "Rain",
  "Coal", "Forest", "Cobble", "Fen", "Relic", "Mine", "Icicle", "Beacon",
  "Trio", "Basic", "Insect", "Bolt", "Quake", "Jet", "Legend", "Wave",
]);
/** A pass that ran out a moment ago still lets its holder walk on (the client walks them out). */
const PASS_GRACE_MS = 10 * 60_000;
const START = "Pallet Town";

let graph: Graph | null = null;
function buildGraph(): Graph {
  const index = freshJson<Record<string, number>>("maps/index.json", {});
  const names = Object.keys(index);
  const out = new Map<string, { to: string; conds: Cond[] }[]>();
  const into = new Map<string, number>();
  const all: Cond[] = [];
  for (const name of names) {
    const m = freshJson<any>(`maps/map${index[name]}.json`, null);
    const edges: { to: string; conds: Cond[] }[] = [];
    for (const e of (m?.exits ?? []) as Exit[]) {
      if (!e?.targetMap || !(e.targetMap in index)) continue;
      const conds = Array.isArray(e.conditions) ? e.conditions : [];
      edges.push({ to: e.targetMap, conds });
      all.push(...conds);
      if (e.targetMap !== name) into.set(e.targetMap, (into.get(e.targetMap) ?? 0) + 1);
    }
    // Diving goes down and comes back up with no exit in the data: both ways, open.
    const dive = typeof m?.diveMap === "string" ? m.diveMap : typeof m?.diveMap === "number" ? names.find((n) => index[n] === m.diveMap) : undefined;
    if (dive && dive in index) { edges.push({ to: dive, conds: [] }); into.set(dive, (into.get(dive) ?? 0) + 1); (out.get(dive) ?? out.set(dive, []).get(dive)!).push({ to: name, conds: [] }); }
    out.set(name, [...(out.get(name) ?? []), ...edges]);
  }
  // Starting points: Pallet Town and every map no exit leads into (an NPC, a boat or Fly takes you).
  const starts = [START, ...names.filter((n) => !into.get(n))];
  const unique = [...new Set(all.map((c) => JSON.stringify(c)))].map((k) => JSON.parse(k) as Cond);
  return { names, out, starts, conds: all, unique };
}
const g = (): Graph => (graph ??= buildGraph());

/** One condition against the STORED save (client state.ts evalCondition), fail-open where unsure. */
function met(c: Cond, s: any, now: number): boolean {
  // The "every door open" save: what the doors can reach at all. It is THIS object and nothing else
  // (audit 2026-12-17: it was recognised by a field, and a player's save could carry that field).
  if (s === EVERY_DOOR) return !c?.isNot;
  const p = String(c?.param1 ?? "");
  const n = parseInt(p, 10) || 0;
  const { badges, flags, bag } = facts(s);
  switch (c?.type) {
    case 1: return !!s?.hasStarter || (Array.isArray(s?.party) && s.party.length > 0);
    case 2: { const b = p.replace(/\s*Badge.*$/i, "").trim(); return !EARNABLE_BADGES.has(b) || badges.has(b); }
    case 3: return badges.size >= n;
    case 4: case 5: return !SOURCED_ITEMS.has(p) || hasKeyItem(bag, p);
    case 8: return flags.has("beatGiovanni");
    case 9: return flags.has("beatKantoE4");
    case 10: return flags.has("beatJohtoE4");
    case 11: return flags.has("beatHoennE4");
    case 12: return flags.has("beatSinnohE4");
    case 13: case 14: case 15: case 16: {
      const region = ["kanto", "johto", "hoenn", "sinnoh"][c.type - 13];
      return Number(s?.safariUntil?.[region] ?? 0) + PASS_GRACE_MS > now;
    }
    case 17: return Number(s?.alteringUntil ?? 0) + PASS_GRACE_MS > now;
    case 18: case 19: case 20: case 21: return flags.has("beatFrosty");
    case 24: return (Array.isArray(s?.caught) ? s.caught.length : 0) >= Math.min(n, DEX_GATE_MAX); // never more than 400 (shared zones.ts)
    case 25: return p ? flags.has(`quest:${p}`) : flags.has("beatFrosty"); // no number: Christmas Town's gym door (client state.ts)
    case 29: return flags.has(`quest:${p}`);
    case 30: return flags.has(`vitem:${p}`);
    default: return true; // 6, 7, 22, 23, 26, 27, 28 and anything unknown: never blocks
  }
}
/** A save's badges, flags and bag, worked out ONCE for a whole reachableMaps() pass (audit 2026-12-17:
 *  they were rebuilt for every one of the ~70 door conditions, on every map change, so a save padded
 *  with 40,000 flags cost millions of operations per step). Only kept while that pass runs. */
let pass: { s: any; badges: Set<string>; flags: Set<string>; bag: Record<string, number> } | null = null;
function facts(s: any) {
  if (pass && pass.s === s) return pass;
  const f = { s, badges: new Set(storedBadges(s).map((b) => String(b).replace(/\s*Badge.*$/i, "").trim())), flags: new Set(storedFlags(s)), bag: projectInventory(s).bag };
  return f;
}
const allMet = (conds: Cond[], s: any, now: number) => conds.every((c) => met(c, s, now) === !c?.isNot);

const cache = new Map<string, Set<string>>();
/** Every map this save can walk to. Cached by which of the data's conditions it meets. */
export function reachableMaps(save: unknown, now = Date.now()): Set<string> {
  const G = g();
  const outer = pass;
  pass = save === EVERY_DOOR ? null : facts(save);
  try {
    const key = G.unique.map((c) => (met(c, save, now) ? "1" : "0")).join("");
    const hit = cache.get(key);
    if (hit) return hit;
    const seen = new Set<string>(G.starts);
    const queue = [...G.starts];
    while (queue.length) {
      const at = queue.pop()!;
      for (const e of G.out.get(at) ?? []) if (!seen.has(e.to) && allMet(e.conds, save, now)) { seen.add(e.to); queue.push(e.to); }
    }
    if (cache.size > 500) cache.clear();
    cache.set(key, seen);
    return seen;
  } finally { pass = outer; }
}

/** Is this map behind a door this save can't pass? Only a map the doors CAN reach (with every door
 *  open) counts: one that is reached some other way (a ferry, an NPC, a pillar or season world) is
 *  never judged here. */
export function mapGated(save: unknown, map: string, now = Date.now()): boolean {
  if (!map || !reachableMaps(EVERY_DOOR, now).has(map)) return false;
  return !reachableMaps(save, now).has(map);
}
const EVERY_DOOR = { __all: true };

/** May a player with this save step from `from` onto `to`? Yes unless `to` is gated for them; and a
 *  player already inside a gated area (a pass ran out while inside) still walks its own exits. */
export function moveAllowed(save: unknown, from: string | undefined, to: string, now = Date.now()): boolean {
  if (!to || from === to || !mapGated(save, to, now)) return true;
  return !!from && mapGated(save, from, now) && (g().out.get(from) ?? []).some((e) => e.to === to);
}

/** Test seam: forget the graph (a map edit) and the cached answers. */
export function _resetMapGate() { graph = null; cache.clear(); }
