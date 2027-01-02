// Server-authoritative progression (party/bag/storage) — STAGE 3, sub-stages 3a + 3b.
//
// The server must be able to CONSTRUCT and VALIDATE Pokémon itself so the client
// can never inject one (perfect IVs, illegal species, etc.) and to GRANT the
// rewards of a battle it already ran (the caught mon, EXP, level-ups, the moves
// learned on level-up, EV yields) so those can't be inflated either. This module
// mirrors the client's construction + leveling (state.ts / pokedata.ts /
// battle.ts) using @pkmn/sim's Dex as the data source.
//
// 3a = construct/validate a caught mon (buildCaughtMon / isRealSpecies).
// 3b = battle grants (xpFromBattle / battleExp / evYields / grantExp / learnableAt)
//      + buildCaughtMon now matches the client EXACTLY (HP IV folded into maxHp,
//      caught wilds keep their battle HP).
// It is ADDITIVE: the battle handler now COMPUTES these grants and ships them on
// the battle:update payload, but the client still applies its own copy. The FLIP
// (3f) makes the server's values the only ones — strip party from saves, mirror
// these. So keep every formula here byte-for-byte equal to the client's.

import { levelUpMoves, levelUpBy } from "@pn/shared";
import { Dex } from "@pkmn/sim";
import { newUid } from "./uid.js";
import { baseExpYield, evYieldTable } from "./gamedata.js";
import { addHappiness, HAPPINESS_START } from "./happiness.js";
import { expForLevel, expYield, EXP_RATE } from "@pn/shared";

export interface SrvStats { hp: number; atk: number; def: number; spa: number; spd: number; spe: number; }
export interface SrvMove { id: string; pp: number; maxPp: number; }
export interface SrvMon {
  uid?: string; // stable per-Pokémon id for intent referencing (3f); stamped on build
  species: string; name: string; level: number; exp: number;
  hp: number; maxHp: number; shiny: boolean; moves: SrvMove[];
  ivs: SrvStats; evs: SrvStats; nature: string; ability?: string;
  status: string; happiness: number; catcher: string;
  heldItem?: string; // name of the held item, if any (3c: item↔party)
  bank?: string[];   // the Move Bank: moves it knew and was made to forget (free to put back)
  form?: string;     // a costume form, e.g. "halloween": only changes the sprite (<species><form>[shiny].png)
}

const NATURES = [
  "Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax",
  "Timid", "Hasty", "Serious", "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash",
  "Calm", "Gentle", "Sassy", "Careful", "Quirky",
];

const rand = (n: number) => Math.floor(Math.random() * n);
const rollIv = () => rand(32);
function rollIvs(floor = 0): SrvStats { const r = () => floor + rand(32 - floor); return { hp: r(), atk: r(), def: r(), spa: r(), spd: r(), spe: r() }; }
function emptyEvs(): SrvStats { return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }; }

const dexKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A real stat from base + IV (0-31) + EV (0-252) at a level — byte-for-byte the
 *  client's pokedata.ts realStat(). HP gets the `+level+10` term, others `+5`. */
function realStat(base: number, iv: number, ev: number, level: number, isHp: boolean): number {
  if (isHp && base === 1) return 1; // Shedinja: always 1 HP (client twin: pokedata.ts realStat)
  const core = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100);
  return isHp ? core + level + 10 : core + 5;
}

/** Max HP including the HP IV/EV — matches the client's recalcMaxHp(), which is
 *  what a caught/leveled Pokémon actually ends up with (NOT the IV-less battle HP). */
function maxHpFor(baseHp: number, level: number, hpIv = 0, hpEv = 0): number {
  return realStat(baseHp, hpIv, hpEv, level, true);
}

/** A species' raw learnset map ({ moveId: ["7L1","8M",…] }) from @pkmn/sim, or
 *  null. The client's learnsets.json may differ by generation — see the KEY ARCH
 *  NOTE in the anti-cheat memory: reconcile move/stat data at the flip. */
function learnsetOf(speciesId: string): Record<string, string[]> | null {
  try {
    const a: any = (Dex.species as any).getLearnsetData?.(speciesId) ?? (Dex as any).data?.Learnsets?.[speciesId];
    // Use the `.learnset` map specifically — for an unknown species getLearnsetData
    // still returns a stub object ({exists:false,…}) whose other fields aren't move
    // arrays, so falling back to `a` itself would crash callers that iterate it.
    const ls = a?.learnset;
    return ls && typeof ls === "object" ? ls : null;
  } catch { return null; }
}

/** The last 4 level-up moves a species knows at or below `level` (mirrors the
 *  client's initialMoves). Uses @pkmn/sim learnset data (gen 9 fallback chain). */
export function initialMoves(speciesId: string, level: number): SrvMove[] {
  const out: { id: string; lvl: number }[] = [];
  out.push(...levelUpBy(learnsetOf(speciesId), level)); // the Gen 7 list (shared tutors.ts)
  out.sort((a, b) => a.lvl - b.lvl);
  const ids = out.slice(-4).map((x) => x.id);
  if (!ids.length) ids.push("tackle"); // never leave a Pokémon moveless
  return ids.map((id) => srvMoveSlot(id));
}

/** A fresh move slot at full base PP — matches the client's moveSlot()/initialMoves
 *  (raw base PP, NO PP-Up ×1.6; that's also the sim's PP with zero PP Ups). */
export function srvMoveSlot(id: string): SrvMove {
  const pp = (Dex.moves.get(id) as any)?.pp ?? 5;
  return { id, pp, maxPp: pp };
}

/** Build a caught Pokémon SERVER-SIDE (so the client can't fabricate one).
 *  Mirrors the client's catch construction (state.ts addToParty + battle-ui
 *  onCaught); @pkmn/sim Dex is the data source.
 *  - `currentHp` (the wild's HP at the moment of capture) is kept, capped to maxHp,
 *    exactly like the client (`p.hp = min(f.hp, maxHp)`); omit it for a full-HP mon
 *    (the admin /catch path, which gives a fresh full-health Pokémon). */
// The level a CAUGHT Pokémon joins your party at — capped, so catching can never replace raising.
// ⚠ The cap belongs at the CATCH site, not inside buildCaughtMon: that function also builds admin
// gifts (/givepokemonto), which must be able to hand over a Lv100.
// Twin of client/src/pokedata.ts caughtLevel().
export const CATCH_LEVEL_CAP = 40;
export const caughtLevel = (wildLevel: number) => Math.min(CATCH_LEVEL_CAP, Math.max(1, wildLevel | 0));

export function buildCaughtMon(speciesInput: string, level: number, shiny = false, catcher = "", currentHp?: number, genes?: { ivs?: SrvStats; nature?: string; ability?: string }): SrvMon | null {
  const key = dexKey(speciesInput);
  const sp: any = Dex.species.get(key);
  if (!sp?.exists) return null; // illegal/unknown species -> rejected
  const lvl = Math.max(1, Math.min(100, level | 0));
  const baseHp = sp.baseStats?.hp ?? 40;
  // A caught mon keeps the wild Pokémon's rolled genes (so it matches the one fought);
  // each is validated and falls back to a fresh random roll if absent/invalid.
  // Each IV a whole number 0..31 (audit 2026-12-08: a client-sent spread used to pass straight through).
  const iv = (v: unknown) => Math.max(0, Math.min(31, Math.floor(Number(v)) || 0));
  const ivs = genes?.ivs ? { hp: iv(genes.ivs.hp), atk: iv(genes.ivs.atk), def: iv(genes.ivs.def), spa: iv(genes.ivs.spa), spd: iv(genes.ivs.spd), spe: iv(genes.ivs.spe) } : rollIvs(shiny ? 20 : 0); // a shiny's IVs are 20-31 (server-battle SHINY_IV_FLOOR)
  const maxHp = maxHpFor(baseHp, lvl, ivs.hp, 0); // HP IV folded in (EVs start at 0)
  const hp = currentHp == null ? maxHp : Math.max(1, Math.min(maxHp, Math.round(currentHp)));
  const abilitySlots = Object.values(sp.abilities ?? { 0: "No Ability" }) as string[];
  const ability = (genes?.ability && abilitySlots.includes(genes.ability)) ? genes.ability : abilitySlots[rand(abilitySlots.length)];
  const nature = (genes?.nature && NATURES.includes(genes.nature)) ? genes.nature : NATURES[rand(NATURES.length)];
  return {
    uid: newUid(),
    species: key,
    name: sp.name ?? key,
    level: lvl,
    exp: expForLevel(lvl),
    hp,
    maxHp,
    shiny: !!shiny,
    moves: initialMoves(key, lvl),
    ivs,
    evs: emptyEvs(),
    nature,
    ability,
    status: "",
    happiness: HAPPINESS_START, // 0 when obtained, as in the original
    catcher,
  };
}

/** Is this a real, catchable species? (server-side validation helper) */
export function isRealSpecies(speciesInput: string): boolean {
  return !!(Dex.species.get(dexKey(speciesInput)) as any)?.exists;
}

// --- 3b: battle grants ------------------------------------------------
// Everything below mirrors the client (battle.ts / pokedata.ts / abilities.ts)
// so that at the flip the server's numbers can REPLACE the client's with zero
// behaviour change. Keep these formulas identical to their client twins.

// EXP: the original game's level table and the battle formula that fits it both live in shared
// (exp.ts, with where they come from), so the client and the server cannot drift apart.
export const XP_RATE = EXP_RATE;

/** EXP a single defeated foe yields. The level of the Pokémon receiving it no longer matters.
 *  Client twin: battle.ts xpFromBattle — both call the shared expYield. */
export function xpFromBattle(foeSpecies: string, foeLevel: number, _winnerLevel: number, isTrainer: boolean): number {
  return expYield(baseExpYield(foeSpecies), foeLevel, isTrainer);
}

/** Total EXP from a battle = sum over the foe team (trainers field >1 mon), each foe
 *  paired with its species (for base exp) and level. `winnerLevel` is the level of the
 *  Pokémon receiving the EXP; `isTrainer` applies the 1.5x trainer bonus. */
export function battleExp(foeSpecies: string[], foeLevels: number[], winnerLevel: number, isTrainer: boolean): number {
  return (foeLevels ?? []).reduce((s, lv, i) => s + xpFromBattle(foeSpecies[i] ?? "", lv, winnerLevel, isTrainer), 0);
}

export type EvStat = "hp" | "atk" | "def" | "spa" | "spd" | "spe";
const EV_STATS: EvStat[] = ["hp", "atk", "def", "spa", "spd", "spe"];

/** EVs given for defeating a species: the mainline yields, as in the original game (its EV guide:
 *  "defeating Paras rewards 1 Attack EV"). Client twin: pokedata.ts evYields. A species the table
 *  lacks falls back to 1 (2 if evolved) in its highest base stat, so it still gives something. */
export function evYields(speciesInput: string): { stat: EvStat; amount: number }[] {
  const sp: any = Dex.species.get(dexKey(speciesInput));
  if (!sp?.exists || !sp.baseStats) return [];
  const known = evYieldTable(dexKey(speciesInput));
  if (known) return EV_STATS.filter((s) => known[s] > 0).map((stat) => ({ stat, amount: known[stat] }));
  const bs = sp.baseStats as Record<EvStat, number>;
  const stat = EV_STATS.reduce((x, y) => (bs[y] > bs[x] ? y : x), "hp" as EvStat);
  return [{ stat, amount: sp.prevo ? 2 : 1 }];
}

/** Move ids a species learns at EXACTLY this level (for level-up move learning).
 *  Client twin: battle.ts learnableAt (regex ^[0-9]+L<level>$). */
export function learnableAt(speciesInput: string, level: number): string[] {
  return [...new Set(levelUpMoves(learnsetOf(dexKey(speciesInput))).filter((m) => m.lvl === level).map((m) => m.id))];
}

/** Every move a species has learned by level-up at or below this level: the client's Move Bank
 *  (battle.ts learnsetUpTo), which a Pokémon's four moves may be freely drawn from. */
export function levelMovesUpTo(speciesInput: string, level: number): Set<string> {
  return new Set(levelUpBy(learnsetOf(dexKey(speciesInput)), level).map((m) => m.id));
}

/** Award EVs to a stat, respecting the 252/stat and 510/total caps.
 *  Client twin: state.ts gainEvs. Mutates `mon.evs`. */
export function gainEvs(mon: SrvMon, stat: EvStat, amount: number): void {
  if (!mon.evs) mon.evs = emptyEvs();
  const total = EV_STATS.reduce((a, s) => a + mon.evs[s], 0);
  mon.evs[stat] += Math.max(0, Math.min(amount, 252 - mon.evs[stat], 510 - total));
}

/** Recompute maxHp from base + HP IV/EV at the current level. Client twin:
 *  state.ts recalcMaxHp. */
export function recalcMaxHp(mon: SrvMon): void {
  const baseHp = (Dex.species.get(dexKey(mon.species)) as any)?.baseStats?.hp ?? 40;
  mon.maxHp = maxHpFor(baseHp, mon.level, mon.ivs?.hp ?? 0, mon.evs?.hp ?? 0);
  if (baseHp === 1 && mon.hp > 1) mon.hp = 1; // a Shedinja stored before the 1 HP rule
}

/** Award EXP, leveling up (the original's level table: shared exp.ts). Mutates `mon`.
 *  Returns the level-up messages + the move ids now learnable, exactly like the
 *  client's battle.ts gainExp. Leveling up fully heals (hp = maxHp), as in-game. */
export function grantExp(mon: SrvMon, amount: number): { messages: string[]; learns: string[] } {
  const messages: string[] = [];
  const learns: string[] = [];
  mon.exp = (mon.exp || 0) + amount;
  const down = (mon.hp ?? 0) <= 0; // it earned this before it fainted: the level is real, a revive isn't
  while (mon.level < 100 && mon.exp >= expForLevel(mon.level + 1)) {
    mon.level++;
    recalcMaxHp(mon); // includes HP IV/EV
    mon.hp = down ? 0 : mon.maxHp; // leveling up fully restores HP
    addHappiness(mon, "levelUp"); // twin of client battle.ts gainExp
    messages.push(`${mon.name} grew to Lv${mon.level}!`);
    learns.push(...learnableAt(mon.species, mon.level));
  }
  // Lv100 is the top of the original's table (shared exp.ts): there is nothing past it to earn
  // towards, so the total stops there instead of running on. Client twin: battle.ts gainExp.
  if (mon.level >= 100) mon.exp = Math.min(mon.exp, expForLevel(100));
  return { messages, learns };
}
