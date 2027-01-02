// Server-authoritative item↔party rules — STAGE 3c.
//
// Mirrors the client's item-on-Pokémon behaviour (ui.ts applyTeamItem / giveHeldItem
// / teachTM + evolution.ts) so that at the flip the server can VALIDATE + APPLY every
// item use itself — a tampered client can no longer heal a fainted mon for free, max
// out EVs, rare-candy to 100, force an illegal evolution, or teach a move a species
// can't learn. Each function is a pure, validated mutation of a server SrvMon; the
// caller owns the bag (consume on `consumed`) and the Pokédex (mark `evolvedTo`).
//
// Evolution + the item registry read the original game's dex.json/items.json via
// gamedata.ts (so they match the client EXACTLY); HP/EV math reuses progression.ts.
// ADDITIVE: not wired to live intents yet — the party is still client-owned until
// the flip (3f). Built + unit-tested now so the flip is a thin cutover.
import { Dex } from "@pkmn/sim";
import { recalcMaxHp, gainEvs, srvMoveSlot, type SrvMon, type EvStat } from "./progression.js";
import { expForLevel, levelBranch, itemBranch, branchParty } from "@pn/shared";
import { dexSpecies, speciesKeyOf, itemDef, isEvoItem, canLearnByTM, dexKey } from "./gamedata.js";
import { addHappiness, happyEnough, evoTimeOk } from "./happiness.js";

// --- effect tables (byte-for-byte the client's ui.ts maps) -----------------
export const HEAL: Record<string, number> = {
  "Potion": 20, "Super Potion": 60, "Hyper Potion": 120, "Max Potion": 9999, "Full Restore": 9999,
  "Fresh Water": 50, "Soda Pop": 60, "Lemonade": 80, "Moomoo Milk": 100,
};
const VITAMIN: Record<string, EvStat> = {
  "HP Up": "hp", "Protein": "atk", "Iron": "def", "Calcium": "spa", "Zinc": "spd", "Carbos": "spe",
};
/** ⚠ BERRIES ARE GONE (user's call, 2026-07-12) — and the status-cure berries were the ONLY thing
 *  in the game that cured a status outside a Pokémon Center. So FULL RESTORE now does what it does
 *  in the mainline games: heals to full AND cures the status. Without this, removing the berries
 *  would have left burn/paralysis/sleep with no cure at all. */
const CURES_STATUS = "Full Restore";
const STATUS_FULL: Record<string, string> = { brn: "burn", psn: "poison", tox: "bad poison", par: "paralysis", slp: "sleep", frz: "freeze" };
const PP_RESTORE = new Set(["Ether", "Max Ether", "Elixir", "Max Elixir", "PP Up", "PP Max"]);
/** Itemless trade evos (Machamp, Gengar…) instead evolve at this level. Mirrors evolution.ts. */
const TRADE_EVO_LEVEL = 30;
const emptyEvs = () => ({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });

export interface ItemResult {
  ok: boolean;        // the item had a valid effect (and should be consumed if `consumed`)
  message: string;    // user-facing text (mirrors the client's toast)
  consumed: boolean;  // caller should decrement this item from the bag
  evolvedTo?: string; // new species dex key (caller updates Pokédex + follower sprite)
  leveledTo?: number; // new level (Rare Candy)
}
const fail = (message: string): ItemResult => ({ ok: false, message, consumed: false });

// --- helpers ---------------------------------------------------------------
export const moveDisplayName = (id: string) => (Dex.moves.get(id) as any)?.name ?? id;
/** Resolve a move display name → its id, or null if it isn't a real move. */
function moveNameToId(name: string): string | null {
  const m = Dex.moves.get(dexKey(name)) as any;
  return m?.exists ? m.id : null;
}
/** The move a "TMxx - Move" / "HMxx - Move" item teaches, or null. Mirrors ui.ts. */
function tmMoveName(itemName: string): string | null {
  const m = /^(?:TM|HM)\d* - (.+)$/.exec(itemName);
  return m ? m[1] : null;
}
/** A random ability for a (possibly evolved) species, from its dex.json slots. */
function rollAbilityGD(speciesKey: string): string | undefined {
  const ab = dexSpecies(speciesKey)?.abilities;
  if (!ab) return undefined;
  const slots = [...new Set(Object.values(ab).filter(Boolean) as string[])];
  return slots.length ? slots[Math.floor(Math.random() * slots.length)] : undefined;
}

const timeOk = evoTimeOk; // one clock for both sides (UTC, shared/src/happiness.ts)

export type EvoTrigger = { kind: "level" } | { kind: "item"; item: string };

/** Which species (dex key) this Pokémon should evolve into for the given trigger,
 *  or null. Reads the condition off each candidate (the evolved form), exactly like
 *  the client's evolution.ts evolutionTarget. */
export function evolutionTargetSrv(mon: SrvMon, trigger: EvoTrigger, party: SrvMon[] = []): string | null {
  if (mon.heldItem === "Everstone") return null; // Everstone prevents all evolution
  // The species with more than one way on (Tyrogue, Wurmple, Cosmoem…): shared evobranch.ts decides.
  if (trigger.kind === "item") { const ib = itemBranch(mon.species, trigger.item); if (ib) return ib; }
  else { const lb = levelBranch(mon, Date.now(), branchParty(party, (k) => dexSpecies(k)?.types)); if (lb !== undefined) return lb; }
  const evos = dexSpecies(mon.species)?.evos ?? [];
  for (const name of evos) {
    const key = speciesKeyOf(name);
    const t = dexSpecies(key);
    if (!t) continue;
    const type = t.evoType || "level";
    if (trigger.kind === "item") {
      // The Moss Rock is a Leaf Stone for an Eevee, and nothing for anything else (client evolution.ts).
      const item = trigger.item === "Moss Rock" ? (mon.species === "eevee" ? "Leaf Stone" : "") : trigger.item;
      if ((type === "useItem" || type === "trade") && t.evoItem === item) return key;
    } else {
      if (type === "level") { if (t.evoLevel && mon.level >= t.evoLevel) return key; }
      else if (type === "trade") { if (!t.evoItem && mon.level >= TRADE_EVO_LEVEL) return key; }
      // A friendship evolution: happy enough, at the right time of day, on a level-up.
      else if (type === "levelFriendship") { if (happyEnough(mon) && evoTimeOk(t.evoCondition)) return key; }
      else if (type === "levelMove") { if (t.evoMove && mon.moves.some((m) => moveDisplayName(m.id) === t.evoMove)) return key; }
      else if (type === "levelHold") { if (mon.heldItem && mon.heldItem === t.evoItem && timeOk(t.evoCondition)) return key; }
      // levelExtra / location / affection / useItem: never on level-up
    }
  }
  return null;
}

/** Every species this Pokémon may LEVEL-evolve into right now (Eevee can have two). The twin of
 *  the client's evolution.ts levelEvoOptions, which is what its evolve prompt is built from: an
 *  Everstone or an Ever Share blocks it, and a held-item evolution doesn't look at the clock. */
export function levelEvoOptionsSrv(mon: SrvMon, party: SrvMon[] = []): string[] {
  if (mon.heldItem === "Everstone" || mon.heldItem === "Ever Share") return [];
  const lb = levelBranch(mon, Date.now(), branchParty(party, (k) => dexSpecies(k)?.types));
  if (lb !== undefined) return lb ? [lb] : [];
  const out: string[] = [];
  for (const name of dexSpecies(mon.species)?.evos ?? []) {
    const key = speciesKeyOf(name);
    const t = dexSpecies(key);
    if (!t) continue;
    const type = t.evoType || "level";
    if (type === "level") { if (t.evoLevel && mon.level >= t.evoLevel) out.push(key); }
    else if (type === "trade") { if (!t.evoItem && mon.level >= TRADE_EVO_LEVEL) out.push(key); }
    else if (type === "levelMove") { if (t.evoMove && mon.moves.some((m) => moveDisplayName(m.id) === t.evoMove)) out.push(key); }
    else if (type === "levelHold") { if (mon.heldItem && mon.heldItem === t.evoItem) out.push(key); }
    else if (type === "levelFriendship") { if (happyEnough(mon) && evoTimeOk(t.evoCondition)) out.push(key); }
  }
  return out;
}

/** Transform the Pokémon: change species + recalc HP, keep nickname/IV/EV/nature,
 *  carry the ability if the new form can have it. Mirrors evolution.ts applyEvolution
 *  (Pokédex marking is the caller's job via the returned key). */
export function applyEvolutionSrv(mon: SrvMon, targetKey: string): void {
  const fromName = dexSpecies(mon.species)?.name ?? mon.species;
  const toName = dexSpecies(targetKey)?.name ?? targetKey;
  const wasNicknamed = mon.name !== fromName;
  mon.species = dexKey(targetKey);
  if (!wasNicknamed) mon.name = toName; // non-nicknamed mons take the new species name
  recalcMaxHp(mon);
  mon.hp = Math.max(1, Math.min(mon.hp, mon.maxHp)); // keep current HP, clamp to new max
  const abilities = Object.values(dexSpecies(targetKey)?.abilities ?? {});
  if (!mon.ability || !abilities.includes(mon.ability)) mon.ability = rollAbilityGD(targetKey);
}

/** Use a USE-ON-TEAM item on a Pokémon (heal/revive/candy/vitamin/EV-reset/status/
 *  PP/evolution stone). Returns the validated result; the caller consumes the bag
 *  item only when `consumed`. Order mirrors the client's dispatch + applyTeamItem. */
export function applyItemToMon(mon: SrvMon, name: string): ItemResult {
  // Evolution stones / trade items: evolve if valid, else "no effect" (item kept).
  if (isEvoItem(name)) {
    const target = evolutionTargetSrv(mon, { kind: "item", item: name });
    if (!target) return fail(`It won't have any effect on ${mon.name}.`);
    const fromName = mon.name;
    applyEvolutionSrv(mon, target);
    return { ok: true, message: `Congratulations! Your ${fromName} evolved into ${dexSpecies(target)?.name ?? target}!`, consumed: true, evolvedTo: target };
  }
  if (name in HEAL) {
    if (mon.hp <= 0) return fail(`${mon.name} has fainted — revive it first.`);
    // Full Restore is the game's only status cure now the berries are gone, so it is useful on a
    // Pokémon that is merely poisoned/paralysed at full HP — every other heal still is not.
    const was = name === CURES_STATUS ? (mon.status ?? "") : "";
    if (mon.hp >= mon.maxHp && !was) return fail(`${mon.name} is already at full HP.`);
    mon.hp = Math.min(mon.maxHp, mon.hp + HEAL[name]);
    if (!was) return { ok: true, message: `${mon.name} recovered HP.`, consumed: true };
    mon.status = "";
    return { ok: true, message: `${mon.name} recovered HP and its ${STATUS_FULL[was] ?? "status"} was cured!`, consumed: true };
  }
  // The original's two set-up items: "Use one of these on a Pokemon that is fainted to revive
  // them with 1HP" and "on a Pokemon with above 1HP to bring it down to 1HP. This is to make it
  // more convenient to use strategies that involve Pokemon being on low HP."
  if (/^Flawed Revive/.test(name)) {
    if (mon.hp > 0) return fail(`${mon.name} doesn't need reviving.`);
    mon.hp = 1;
    return { ok: true, message: `${mon.name} was revived with 1 HP!`, consumed: true };
  }
  if (/^Endurance Potion/.test(name)) {
    if (mon.hp <= 1) return fail(`It won't have any effect on ${mon.name}.`);
    mon.hp = 1;
    return { ok: true, message: `${mon.name} was brought down to 1 HP.`, consumed: true };
  }
  if (name === "Revive" || name === "Max Revive") {
    if (mon.hp > 0) return fail(`${mon.name} doesn't need reviving.`);
    mon.hp = name === "Max Revive" ? mon.maxHp : Math.ceil(mon.maxHp / 2);
    return { ok: true, message: `${mon.name} was revived!`, consumed: true };
  }
  if (name === "Rare Candy") {
    if (mon.level >= 100) return fail(`${mon.name} is already Lv 100.`);
    mon.level++; mon.exp = expForLevel(mon.level); recalcMaxHp(mon); mon.hp = mon.maxHp;
    addHappiness(mon, "levelUp"); // a Rare Candy is a level-up (twin of client ui.ts)
    return { ok: true, message: `${mon.name} grew to Lv ${mon.level}!`, consumed: true, leveledTo: mon.level };
  }
  if (name in VITAMIN) {
    gainEvs(mon, VITAMIN[name], 10); recalcMaxHp(mon); addHappiness(mon, "vitamin");
    return { ok: true, message: `${mon.name}'s base points rose!`, consumed: true };
  }
  if (name.startsWith("EV Reset")) {
    mon.evs = emptyEvs(); recalcMaxHp(mon);
    return { ok: true, message: `${mon.name}'s effort values were reset to 0.`, consumed: true };
  }
  if (PP_RESTORE.has(name)) {
    for (const m of mon.moves) m.pp = m.maxPp;
    return { ok: true, message: `${mon.name}'s PP was restored.`, consumed: true };
  }
  return fail(`${name} has no effect on ${mon.name}.`);
}

/** Attach a held item to a Pokémon. Returns the previously-held item (the caller
 *  returns it to the bag) + whether to consume the new one. Mirrors giveHeldItem. */
export function giveHeldItemSrv(mon: SrvMon, name: string): ItemResult & { prev?: string } {
  const d = itemDef(name);
  if (!d?.held) return fail(`${name} can't be held.`);
  if (mon.heldItem === name) return fail(`${mon.name} is already holding ${name}.`);
  const prev = mon.heldItem;
  mon.heldItem = name;
  return { ok: true, consumed: true, prev, message: prev ? `${mon.name}'s ${prev} was swapped for ${name}.` : `${mon.name} is now holding ${name}.` };
}

/** Take a Pokémon's held item off. Returns the item to give back to the bag. */
export function takeHeldItemSrv(mon: SrvMon): ItemResult & { returned?: string } {
  if (!mon.heldItem) return fail(`${mon.name} isn't holding anything.`);
  const returned = mon.heldItem; mon.heldItem = undefined;
  return { ok: true, consumed: false, returned, message: `${mon.name} is no longer holding ${returned}.` };
}

/** Teach a TM/HM move. Validates TM compatibility + duplicates; needs a `forgetSlot`
 *  (0-3) when the Pokémon already knows 4 moves. Mirrors teachTM. HMs aren't consumed
 *  (their item def isn't `consumable`); TMs are. */
export function teachTMSrv(mon: SrvMon, itemName: string, forgetSlot?: number): ItemResult {
  const moveDisp = tmMoveName(itemName);
  if (!moveDisp) return fail(`${itemName} can't be used.`);
  const moveId = moveNameToId(moveDisp);
  if (!moveId) return fail(`${moveDisp} isn't a known move.`);
  if (!canLearnByTM(mon.species, moveId)) return fail(`${mon.name} can't learn ${moveDisp}.`);
  if (mon.moves.some((m) => m.id === moveId)) return fail(`${mon.name} already knows ${moveDisp}.`);
  const consumed = itemDef(itemName)?.consumable === true; // HMs reusable, TMs consumed
  if (mon.moves.length < 4) {
    mon.moves.push(srvMoveSlot(moveId));
    return { ok: true, message: `${mon.name} learned ${moveDisp}!`, consumed };
  }
  if (forgetSlot == null || forgetSlot < 0 || forgetSlot > 3 || !mon.moves[forgetSlot])
    return fail(`${mon.name} must forget a move to learn ${moveDisp}.`);
  const forgot = moveDisplayName(mon.moves[forgetSlot].id);
  mon.moves[forgetSlot] = srvMoveSlot(moveId);
  return { ok: true, message: `${mon.name} forgot ${forgot} and learned ${moveDisp}!`, consumed };
}
