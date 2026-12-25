// The clauses of battles against NPC trainers, as the ORIGINAL lists them: the forum topic "Trainer
// Battle Clauses" (All PokeNexus Trainer Battle Clauses, by Anubisius; last edited 2024-03-28;
// "this applies to Battle Tower as well as any NPC battles"), read 2026-12-06 and kept in
// ~/pp-frlg-data/forum/trainer_battle_clauses_57994.txt.
//
//   · no bag and no running (the room already refuses both in a trainer battle);
//   · held items that "have no effect against Trainers": Bright Powder, Focus Band, Focus Sash, Red Card;
//   · abilities that have no effect: Aftermath, Cursed Body, Moody, Sand Veil, Snow Cloak, Tangled
//     Feet, Wonder Guard;
//   · 32 moves that "will not be able to be used";
//   · seven moves that still do their damage but no longer lower accuracy.
//
// These are rules for the PLAYER's side: they are the things a computer opponent cannot answer.
// The trainer's own Pokémon are left as they are (Claude's reading; the topic does not say).
//   · an item or ability on the list is simply not brought into the battle (the Pokémon keeps it);
//   · a move on the list shows as disabled, exactly as under Disable or Taunt; a Pokémon left with
//     nothing else Struggles.
import { Dex, type Battle } from "@pkmn/sim";
import type { InMon } from "./server-battle.js";

const id = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const ids = (s: string) => new Set(s.split(",").map(id).filter(Boolean));

export const TRAINER_OFF_ITEMS = ids("Bright Powder, Focus Band, Focus Sash, Red Card");
export const TRAINER_OFF_ABILITIES = ids("Aftermath, Cursed Body, Moody, Sand Veil, Snow Cloak, Tangled Feet, Wonder Guard");
export const TRAINER_OFF_MOVES = ids(`Acupressure, Baton Pass, Bestow, Destiny Bond, Disable, Double Team, Encore, Endeavor,
  Entrainment, Fissure, Flash, Grudge, Guard Split, Guillotine, Horn Drill, Imprison, Kinesis, Minimize, Perish Song, Power Split,
  Role Play, Sand Attack, Sheer Cold, Skill Swap, Smokescreen, Swagger, Switcheroo, Taunt, Teleport, Torment, Trick, Wonder Room`);
/** Still do damage; no chance of lowering accuracy. */
export const TRAINER_NO_ACCURACY_DROP = ids("Leaf Tornado, Mirror Shot, Mud Bomb, Mud-Slap, Muddy Water, Night Daze, Octazooka");

/** The player's team as it enters a trainer battle: listed items and abilities stay outside. */
export function trainerParty(party: InMon[]): InMon[] {
  return party.map((m) => {
    const item = id(String(m.item ?? "").replace(/\s*\((untradeable|Permanent)\)$/i, "")); // "this includes Perma Sash too"
    const sp = Dex.species.get(m.species);
    const stored = Dex.abilities.get(m.ability ?? "");
    const has = stored?.exists ? stored.name : Object.values((sp?.abilities ?? {}) as unknown as Record<string, string>)[0] ?? "";
    const offItem = TRAINER_OFF_ITEMS.has(item), offAbility = TRAINER_OFF_ABILITIES.has(id(has));
    if (!offItem && !offAbility) return m;
    return { ...m, ...(offItem ? { item: undefined } : {}), ...(offAbility ? { ability: "No Ability" } : {}) };
  });
}

/** SECURITY (audit 2026-12-17): "disabled" only greys out the move's own slot. Sleep Talk, Metronome,
 *  Assist, Copycat, Me First… CALL a move without choosing it, so a listed move still went off that
 *  way: Rest + Sleep Talk + Sheer Cold took a World Boss's whole 13,000,000 HP in one hit. This
 *  stops a listed move (and, where asked, every one-hit-KO move) when it is about to be USED by the
 *  player's side, however it was reached. */
function blockUse(b: any, listed: Set<string>, ohko = false): void {
  b.onEvent("TryMove", b.format, function (this: any, pokemon: any, _target: any, move: any) {
    if (pokemon?.side?.id !== "p1" || !move) return;
    if (!listed.has(move.id) && !(ohko && move.ohko)) return;
    this.add("-fail", pokemon);
    this.hint(`${move.name} can't be used in this battle.`);
    return false;
  });
}

/** Moves the player's side cannot use against an Elite wild (the original's guide: "The following
 *  moves are now suppressed for Players in Elite Battles"). */
export const ELITE_OFF_MOVES = new Set(["destinybond", "fissure", "guillotine", "horndrill", "perishsong", "sheercold"]);
export function hookEliteClauses(battle: Battle): void {
  const b: any = battle;
  b.onEvent("DisableMove", b.format, function (this: any, pokemon: any) {
    if (pokemon?.side?.id !== "p1") return;
    for (const slot of pokemon.moveSlots ?? []) if (ELITE_OFF_MOVES.has(slot.id)) pokemon.disableMove(slot.id);
  });
  blockUse(b, ELITE_OFF_MOVES, true);
}

/** A World Boss: the Elite list, plus every move that works by a share of the target's HP (Super Fang
 *  would take 6,500,000 off a full boss, Endeavor all but one point of it) — worldboss.ts. */
export const WORLD_BOSS_OFF_MOVES = new Set([...ELITE_OFF_MOVES, "superfang", "naturesmadness", "endeavor", "painsplit", "guardianofalola",
  "ruination", "powder" /* a quarter of the target's full HP whenever it uses a Fire move */]);
export function hookWorldBossClauses(battle: Battle): void {
  const b: any = battle;
  b.onEvent("DisableMove", b.format, function (this: any, pokemon: any) {
    if (pokemon?.side?.id !== "p1") return;
    for (const slot of pokemon.moveSlots ?? []) if (WORLD_BOSS_OFF_MOVES.has(slot.id)) pokemon.disableMove(slot.id);
  });
  blockUse(b, WORLD_BOSS_OFF_MOVES, true);
  // The boss does not heal inside a fight (audit 2026-12-17). Its HP is the server's pool, set
  // again before every turn, so a Roost or Leftovers never restored anything real: all it did was
  // cancel the credit for the damage a trainer dealt that same turn (the credit is the HP the
  // boss ended the turn lower by), sometimes down to nothing.
  b.onEvent("TryHeal", b.format, function (this: any, _amount: any, target: any) {
    if (target?.side?.id === "p2") return false;
  });
}

/** Moves the player's side cannot use in a wild battle where running is disabled (the original's
 *  guide: "The Following moves cannot be used by players in a wild encounter where run is disabled:
 *  Circle Throw, Destiny Bond, Dragon Tail, Roar, Teleport, Whirlwind"). */
export const NORUN_OFF_MOVES = new Set(["circlethrow", "destinybond", "dragontail", "roar", "teleport", "whirlwind"]);
export function hookNoRunClauses(battle: Battle): void {
  const b: any = battle;
  b.onEvent("DisableMove", b.format, function (this: any, pokemon: any) {
    if (pokemon?.side?.id !== "p1") return;
    for (const slot of pokemon.moveSlots ?? []) if (NORUN_OFF_MOVES.has(slot.id)) pokemon.disableMove(slot.id);
  });
  blockUse(b, NORUN_OFF_MOVES);
}

/** Hook the move rules into a battle whose player is side p1. */
export function hookTrainerClauses(battle: Battle): void {
  const b: any = battle;
  b.onEvent("DisableMove", b.format, function (this: any, pokemon: any) {
    if (pokemon?.side?.id !== "p1") return;
    for (const slot of pokemon.moveSlots ?? []) if (TRAINER_OFF_MOVES.has(slot.id)) pokemon.disableMove(slot.id);
  });
  blockUse(b, TRAINER_OFF_MOVES);
  b.onEvent("ModifyMove", b.format, function (this: any, move: any, pokemon: any) {
    if (pokemon?.side?.id !== "p1" || !TRAINER_NO_ACCURACY_DROP.has(move?.id)) return;
    const lowers = (s: any) => (s?.boosts?.accuracy ?? 0) < 0;
    if (move.secondaries) move.secondaries = move.secondaries.filter((s: any) => !lowers(s));
    if (move.secondary && lowers(move.secondary)) move.secondary = null;
  });
}
