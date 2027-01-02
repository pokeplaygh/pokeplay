import type { MultiActive, MultiAsk, MultiChoice, MultiFx, MultiSize, MultiSnapshot, MultiStep } from "@pn/shared";
// Server-authoritative wild battle using @pkmn/sim. The client only supplies
// the starting teams; the server owns all resolution (damage, RNG, catch).
import { isMapBoss } from "@pn/shared";
import { PILLAR_WILD_BUFF, PILLAR_GEN4_BUFF, isGen4Num, isGenNum, isNoRunMap, isBattleZone, BATTLE_ZONE_BUFF, genBoostOf, SEASON_STAT_BOOST, type StatMults } from "@pn/shared";
import { Battle, Dex } from "@pkmn/sim";

// Sky Attack flies up like Fly (owner, 2026-12-10: "my Lugia outspeeds Zubat with Sky Attack, gets hit
// on the same turn when it's in the sky"). In the main games it only charges and can be hit; here it
// borrows Fly's semi-invulnerable state, so only Gust, Twister, Thunder, Hurricane, Sky Uppercut,
// Smack Down and Thousand Arrows reach it. Fly, Bounce, Dig, Dive and Phantom/Shadow Force already
// work this way in the simulator. Patched once, before any battle reads the move.
{
  const moves = (Dex.mod("gen7") as any).data.Moves;
  if (moves?.skyattack && moves?.fly?.condition && !moves.skyattack.condition) moves.skyattack = { ...moves.skyattack, condition: moves.fly.condition };
}
import { hookTrainerClauses, hookEliteClauses, hookNoRunClauses, hookWorldBossClauses, trainerParty } from "./trainerclauses.js";
import { catchRate } from "./gamedata.js";
import { syncNatureOf } from "./sync.js";

// --- this game has no genders --------------------------------------------------
// Pokémon here have no gender: nothing rolls one, nothing stores one, nothing shows one.
// (Nidoran-M and Nidoran-F are separate SPECIES with separate evolution lines, which is a
// different thing entirely — they need no gender mechanic to stay distinct.)
//
// The sim, being Showdown, always has an opinion anyway: leave gender blank and it invents a
// random one PER BATTLE, so Rivalry would silently swing damage ±25% at random. So we hand it
// "N" (genderless) for everything — one deterministic answer, and Rivalry correctly does nothing.
//
// But genderless also means Showdown REFUSES infatuation, which would leave Attract dead on 21
// species, Captivate dead on 40, and Cute Charm dead on 14. Since the moves exist in this game,
// they should work — so we make them gender-BLIND rather than gender-gated: anyone can attract
// anyone. Patching the shared `attract` volatile covers Cute Charm too, because that ability
// infatuates by applying this very volatile.
function makeMovesGenderBlind() {
  const dex = Dex.forFormat("gen7customgame" as any);
  const always = () => true;
  const attract: any = dex.moves.get("attract");
  attract.onTryImmunity = always;                       // the move itself
  if (attract.condition) attract.condition.onStart = function (this: any, pokemon: any, source: any) {
    if (!source || source === pokemon || !source.isActive) return false; // can't fall for yourself
    this.add("-start", pokemon, "Attract");             // no gender test — that is the point
  };
  const captivate: any = dex.moves.get("captivate");
  captivate.onTryImmunity = always;
}
makeMovesGenderBlind();

export interface InMove { id: string; pp: number; maxPp: number; }
export interface InStats { hp: number; atk: number; def: number; spa: number; spd: number; spe: number; }
export interface InMon { species: string; name: string; level: number; hp: number; maxHp: number; moves: InMove[]; ivs?: InStats; evs?: InStats; item?: string; nature?: string; ability?: string; status?: string; shiny?: boolean; elite?: boolean; happiness?: number; form?: string; }

export interface ActiveState { species: string; name: string; level: number; hp: number; maxHp: number; status: string; synced?: boolean; boosts?: Record<string, number>; shiny?: boolean; form?: string; }
export interface MoveOption { slot: number; id: string; name: string; type: string; pp: number; maxPp: number; disabled: boolean; }
export interface PartyEntry { index: number; pid: number; species: string; name: string; level: number; hp: number; maxHp: number; fainted: boolean; active: boolean; status: string; }
export interface Snapshot {
  me: ActiveState; foe: ActiveState;
  myMoves: MoveOption[]; myParty: PartyEntry[];
  foeParty: { fainted: boolean }[]; // opponent's roster status (count + KO'd) — for the foe's Poké Ball row. Only fainted flags, so the opponent's species/moves stay hidden.
  needSwitch: boolean; result: "win" | "lose" | null;
  canMega: boolean; // active Pokémon can Mega Evolve this turn (holds its stone)
  wait?: boolean;   // PvP: nothing for this player to choose right now (the other is choosing)
}

export interface TurnStep {
  events: string[];
  meHpAfter: number | null;
  foeHpAfter: number | null;
  // The active Pokémon on each side DURING this step. Needed so a mid-turn switch
  // (e.g. being phazed by Whirlwind/Roar) shows the OUTGOING mon for its own events
  // and only swaps the sprite when the incoming mon is actually sent out.
  me?: ActiveState;
  foe?: ActiveState;
  // A stat-stage change to animate on a sprite this step (raised = up, lowered = down).
  // Each stat change is its own step so multi-stat moves play one clean beat per stat.
  fx?: { side: "me" | "foe"; dir: "up" | "down" };
  // Whose action this step is (the actor): "me" = player, "foe" = opponent, undefined =
  // neutral (weather/field). Lets the battle log align/colour lines by who did what.
  side?: "me" | "foe";
}

const speciesAbility0 = (id: string) => (Dex.species.get(id) as any)?.abilities?.["0"] ?? "No Ability";
// Use the Pokémon's stored ability if the sim knows it; else the species' slot-0
// default (so Pokémon caught before abilities existed still battle correctly).
const validAbility = (ab: string | undefined, sp: string): string => {
  if (ab) { const a = Dex.abilities.get(ab) as any; if (a?.exists) return a.name; }
  return speciesAbility0(sp);
};

// Only pass a held item the sim actually knows (real Showdown battle items like
// Leftovers/Choice Band apply automatically); game-only items (Exp Share, etc.)
// resolve to nothing so they never break the battle.
const heldItem = (name?: string): string => {
  if (!name) return "";
  let it = Dex.items.get(name) as any;
  // "(untradeable)" variants (e.g. mega stones) aren't real Showdown item names —
  // strip the suffix so they resolve to the actual battle item.
  // "Focus Sash (Permanent)" is a Focus Sash that is not used up (what comes back from the battle
  // is decided in battlegrants.ts).
  if (!it?.exists) it = Dex.items.get(name.replace(/\s*\((untradeable|Permanent)\)$/i, "")) as any;
  return it?.exists ? it.name : "";
};

// Apply the Pokémon's stored nature (±10% to one stat, like the original). Only
// pass it if the sim recognises it (the 25 standard names match Showdown's),
// else fall back to neutral Hardy so a bad value never breaks the battle.
const validNature = (n?: string): string => {
  if (!n) return "Hardy";
  const nat = Dex.natures.get(n) as any;
  return nat?.exists ? nat.name : "Hardy";
};

function toSet(o: InMon) {
  return {
    name: o.name, species: o.species, level: o.level, item: heldItem(o.item),
    moves: o.moves.map((m) => m.id), ability: validAbility(o.ability, o.species), nature: validNature(o.nature),
    ivs: o.ivs ?? { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: o.evs ?? { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    // Happiness drives Return (stronger the happier) and Frustration (the reverse), so the
    // Pokémon's REAL friendship has to come in — omit it and the sim assumes 255, pinning Return
    // to max and Frustration to nothing. Wild and trainer Pokémon have no friendship of their
    // own, so they fight on the 70 a Pokémon is caught with. See happiness.ts.
    happiness: o.happiness ?? 70,
    gender: "N", // no genders in this game — see makeMovesGenderBlind()
  };
}

// The 25 standard natures (match the client / Showdown).
const ALL_NATURES = ["Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax",
  "Timid", "Hasty", "Serious", "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash",
  "Calm", "Gentle", "Sassy", "Careful", "Quirky"];
const rollIv = (floor = 0) => floor + Math.floor(Math.random() * (32 - floor));
// [E] Elite Pokémon are caught with an IV FLOOR — none of their six stats can roll below this.
// It is applied to the WILD'S OWN genes, here, at the start of the battle, because a caught mon
// deliberately inherits the genes of the Pokémon you actually fought (see buildCaughtMon). Rolling
// the floor at catch time instead would hand you a different Pokémon from the one on the field.
export const ELITE_IV_FLOOR = 10;
/** A shiny's IVs never roll below this (PPOBuddy, Natures & IVs: "Shiny Pokemon IV range is 20 - 31"). */
export const SHINY_IV_FLOOR = 20;
// Roll a wild Pokémon's genes server-side (can't be forged by the client): random
// IVs (0-31), a random nature, and a random ability from the species' real slots.
/** A random ability from a species' real slots (0/1/Hidden) — used for wild AND NPC-trainer
 *  Pokémon so their ability isn't always the default slot-0 one. */
function randomAbility(species: string): string | undefined {
  const slots = [...new Set(Object.values((Dex.species.get(species) as any)?.abilities ?? {}).filter(Boolean) as string[])];
  return slots.length ? slots[Math.floor(Math.random() * slots.length)] : undefined;
}
/** A wild Pokemon has its Hidden Ability 30% of the time (the original's guide: "In the wild, you
 *  have a 30% chance of the pokemon you catch having its hidden ability"); otherwise one of its
 *  ordinary ones, evenly. The caught Pokemon keeps the ability it was fought with. */
export const HIDDEN_ABILITY_RATE = 0.3;
/** The chance that running from a wild battle fails, where running is allowed at all. */
export const RUN_FAIL_CHANCE = 0.05;
export function wildAbility(species: string, rnd: () => number = Math.random): string | undefined {
  const a: Record<string, string> = (Dex.species.get(species) as any)?.abilities ?? {};
  const normal = [...new Set([a["0"], a["1"]].filter(Boolean))];
  if (a.H && (!normal.length || rnd() < HIDDEN_ABILITY_RATE)) return a.H;
  return normal.length ? normal[Math.floor(rnd() * normal.length)] : undefined;
}
function rollWildGenes(species: string, elite = false, shiny = false): { ivs: InStats; nature: string; ability?: string } {
  const f = shiny ? SHINY_IV_FLOOR : elite ? ELITE_IV_FLOOR : 0;
  const ivs: InStats = { hp: rollIv(f), atk: rollIv(f), def: rollIv(f), spa: rollIv(f), spd: rollIv(f), spe: rollIv(f) };
  const nature = ALL_NATURES[Math.floor(Math.random() * ALL_NATURES.length)];
  return { ivs, nature, ability: wildAbility(species) };
}

// Boss trainers that get the FULL competitive spread server-side (below) — perfect IVs, a
// 252/252 EV spread, a boosting nature, and a held item — instead of the default perfect-IV /
// neutral-nature / no-item genes route trainers use. Unforgeable (a tampered client can't
// weaken them). Names match gyms.ts GYMS keys.
// Sinnoh + Unova bosses (gym leaders, Elite Four, Champion). Listed separately because they
// also carry a stat multiplier — see BOSS_STAT_MULT below.
const SINNOH_BOSSES = ["Roark", "Gardenia", "Maylene", "Crasher Wake", "Fantina", "Byron", "Candice", "Volkner",
  "Aaron", "Bertha", "Flint", "Lucian", "Cynthia"];
const UNOVA_BOSSES = ["Cilan", "Lenora", "Burgh", "Elesa", "Clay", "Skyla", "Drayden", "Marlon",
  "Shauntal", "Marshal", "Grimsley", "Caitlin", "Iris"];
const BOSS_TRAINERS = new Set([
  "Brock", "Misty", "Lt. Surge", "Lt Surge", "Erika", "Koga", "Sabrina", "Blaine", "Giovanni", // Kanto gyms
  "Falkner", "Bugsy", "Whitney", "Morty", "Chuck", "Jasmine", "Pryce", "Clair", // Johto gyms
  "Will", "Karen",                                          // Johto Elite Four (its Koga is above;
                                                            // its Bruno/Lance fall to ITEM_ONLY below)
  "Roxanne", "Brawley", "Brawly", "Wattson", "Flannery", "Norman", "Winona", "Tate", "Liza", "Juan", // Hoenn gyms
  "Sidney", "Phoebe", "Glacia", "Drake", "Wallace",         // Hoenn Elite Four + Champion
  ...SINNOH_BOSSES, ...UNOVA_BOSSES,
]);
// Once LEVEL caps out at 100 (Hoenn's Elite Four), the only lever left for making the later
// regions harder is raw stats. Sinnoh and Unova bosses get their computed stats scaled here,
// server-side and unforgeable. BOSSES ONLY — route trainers and wild Pokémon are untouched,
// so the world at large doesn't get harder, only the people holding the badges.
const BOSS_STAT_MULT: Record<string, number> = {};
// The original's walkthrough: "The gym / e4 leaders are boosted as followed: Unova Gym Leaders:
// +10%, Unova Elite Four: +25%". Nobody else is; the Champion goes with her Elite Four.
const UNOVA_ELITE = new Set(["Shauntal", "Marshal", "Grimsley", "Caitlin", "Iris"]);
for (const n of UNOVA_BOSSES) BOSS_STAT_MULT[n] = UNOVA_ELITE.has(n) ? 1.25 : 1.10;
// The Kanto Elite Four + Champion (the game's FIRST Elite Four) get ONLY a held item — no
// IV/EV/nature boost — so they're a gentler introduction than the later regions' Elite Fours.
const ITEM_ONLY_BOSSES = new Set(["Lorelei", "Bruno", "Agatha", "Lance", "Blue", "Rival"]);
// The eight Kanto Gym Leaders hold NOTHING (the owner's call, 2026-12-05): they are the first gyms
// a new player meets, and a Life Orb or Leftovers on top of the trained stats was too much there.
// They keep the IV/EV/nature spread. By name, so it also covers Giovanni's story fights; a boss
// arena is left alone, because the Johto Elite Four has a Koga of its own (isMapBoss).
const KANTO_GYM_LEADERS = new Set(["Brock", "Misty", "Lt. Surge", "Lt Surge", "Erika", "Koga", "Sabrina", "Blaine", "Giovanni"]);

/** Does this species' evolution line hold a Generation 4 Pokémon? Its whole family: back to the
 *  base form and out along every branch (Magnemite counts, for Magnezone; Eevee, for Leafeon). */
const genLines = new Map<string, boolean>();
export const inGen4Line = (species: string): boolean => inGenLine(species, 4);
/** ...or of any generation (the generationally boosted maps, shared zones.ts). */
export function inGenLine(species: string, gen: number): boolean {
  const start = Dex.species.get(species);
  if (!start?.exists) return false;
  let base: any = Dex.species.get(start.baseSpecies || start.name);
  const key = `${gen}:${base.id}`;
  const known = genLines.get(key);
  if (known !== undefined) return known;
  for (let guard = 0; base.prevo && guard < 5; guard++) base = Dex.species.get(base.prevo);
  let found = false;
  const todo: any[] = [base], seen = new Set<string>();
  while (todo.length && !found) {
    const s = todo.pop();
    if (!s?.exists || seen.has(s.id)) continue;
    seen.add(s.id);
    if (gen === 4 ? isGen4Num(s.num) : isGenNum(s.num, gen)) found = true;
    for (const e of s.evos ?? []) todo.push(Dex.species.get(e));
  }
  genLines.set(key, found);
  return found;
}

/** A competitive spread for a boss-trainer Pokémon, derived from its base stats:
 *  perfect IVs, a 252/252 EV spread + boosting nature aimed at its stronger attacking
 *  side, and a role-based held item. Fast/frail mons become offensive glass cannons
 *  (Life Orb, max Speed); slow/bulky mons become hard-hitting walls (Leftovers, max HP). */
function bossGenes(species: string): { ivs: InStats; evs: InStats; nature: string; item: string } {
  const bs: any = (Dex.species.get(species) as any)?.baseStats ?? { hp: 60, atk: 60, def: 60, spa: 60, spd: 60, spe: 60 };
  const physical = (bs.atk ?? 0) >= (bs.spa ?? 0);
  const off: keyof InStats = physical ? "atk" : "spa"; // its stronger attacking stat
  const bulk = (bs.hp ?? 0) + (bs.def ?? 0) + (bs.spd ?? 0);
  const fast = (bs.spe ?? 0) >= 80 || bulk < 250;      // offensive glass cannon vs bulky wall
  const evs: InStats = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  evs[off] = 252;
  if (fast) { evs.spe = 252; evs.hp = 4; } else { evs.hp = 252; evs.spd = 4; } // 508 total (cap 510)
  return {
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs,
    nature: physical ? "Adamant" : "Modest", // +offense, -unused attacking stat (always harmless)
    item: fast ? "Life Orb" : "Leftovers",
  };
}

/** Did this Pokémon's Focus Sash save it? (The simulator empties the slot and remembers what was
 *  there. A sash knocked off or tricked away is not "used".) */
export const usedSash = (p: any): boolean => p?.lastItem === "focussash" && !p?.item;

export class ServerBattle {
  private battle: Battle;
  private logIdx = 0;
  private foeSwitches = 0; // trainer AI: cap on mid-battle switches so it can't stall
  private order: number[] = [];
  private _opening: string[] = []; // send-out log (Intimidate, weather, …) for the intro
  readonly trainer: boolean;
  readonly swarm: boolean; // wild win on a Swarm map → +25% EXP (server twin of client foe.swarm)
  readonly boss: boolean;  // Gym Leader / Elite Four / Champion → beating one raises party friendship
  // Every party slot that hit 0 HP at any point. Recorded as it happens, not read off the final
  // HP, so a Pokémon revived mid-battle still counts as having been knocked out — which is what
  // the client's own faint tracker does. The two must agree or the shadow reports a false mismatch.
  private readonly _fainted = new Set<number>();
  // 3b battle grants: the server already ran the battle, so it owns the reward
  // inputs too. Foe levels drive EXP; the wild's shiny flag stamps a caught mon.
  private readonly _foeLevels: number[];
  private readonly _foeSpecies: string[];
  private readonly _wildShiny: boolean;
  private readonly _wildElite: boolean;
  private readonly _wildRarity: string; // encounter rarity tier ("ExtremelyRare" etc.) — gates fleeing
  // The wild mon's rolled genes (so a caught mon inherits the exact IVs/nature/ability it fought with).
  private readonly _wildGenes: { ivs?: InStats; nature?: string; ability?: string };
  private _wildSynced = false;   // Synchronize passed the lead's nature to this wild
  private _noFlee = false;       // a place nobody runs from (shared zones.ts isNoRunMap)
  private _items: string[] = []; // what each party slot holds, by its own name (the sim drops the ones it does not know)
  private _escapeAttempts = 0;   // failed run attempts (feeds the FRLG escape formula)
  private _fled = false;         // the wild teleported away (battle ends, no reward)
  // EXP goes to the Pokémon that FOUGHT each foe, not to whoever is standing at the end.
  // Per foe (team order): the party slots that faced it, and, fixed the moment it fainted,
  // which of those were still on their feet (a Pokémon that is down earns nothing from it).
  private _fought: Set<number>[] = [];
  private _credit: (number[] | undefined)[] = [];
  private _stepPids = new Set<number>(); // who has been out during the step being resolved
  readonly worldBoss: boolean;
  /** How the battle text names the foe. */
  private get voice(): Voice { return this.worldBoss ? "worldboss" : this.trainer; }   // the foe is the World Boss (worldboss.ts): shared HP, Divine moves
  private wbRnd: () => number = Math.random;

  /** `fixedSets`: the foe team is a published set (the Battle Tower's): it keeps the item and ability
   *  it came with and gets a trained spread. `statMult`: every foe stat is multiplied by this. */
  constructor(party: InMon[], leadIndex: number, foeTeam: InMon[], opts: { trainer?: boolean; trainerName?: string; swarm?: boolean; rarity?: string; boss?: boolean; map?: string; fixedSets?: boolean; statMult?: number; legendSync?: number; pillar?: boolean; wildBuff?: StatMults; seasonTypes?: string[]; worldBoss?: { hp: number; maxHp: number; statMult: number; rnd?: () => number } } = {}) {
    this.trainer = !!opts.trainer;
    this.swarm = !!opts.swarm;
    this.boss = !!opts.boss;
    this.worldBoss = !opts.trainer && !!opts.worldBoss;
    if (opts.worldBoss?.rnd) this.wbRnd = opts.worldBoss.rnd;
    // A World Boss never heals out of its own moves: on a 13,000,000 HP body one Recover would undo a
    // day of everyone's work (worldboss.ts). Those moves are swapped for others it learns.
    if (this.worldBoss) for (const m of foeTeam) m.moves = swapMoves(m.species, m.level | 0, m.moves ?? [], (id) => WB_FOE_OFF.has(id) || !!(Dex.moves.get(id) as any)?.flags?.heal);
    // Every foe level a whole number in range, BEFORE anything reads it: the simulator and the
    // EXP/prize maths used to disagree on a string level (the sim fought a Lv1, the prize paid "1e9").
    for (const m of foeTeam) m.level = Math.max(1, Math.min(115, Math.floor(Number(m.level)) || 1));
    this._foeLevels = foeTeam.map((m) => m.level | 0);
    this._foeSpecies = foeTeam.map((m) => m.species);
    this._wildShiny = !opts.trainer && !!foeTeam[0]?.shiny; // wild = single foe
    this._wildElite = !opts.trainer && !!foeTeam[0]?.elite;
    this._items = party.map((m) => String(m.item ?? "").replace(/\s*\(untradeable\)$/i, ""));
    // "Explosion, Self-Destruct and Final Gambit are all now disabled" for wild Pokemon (the
    // original's grinding guide): no wild has them.
    if (!this.trainer) for (const m of foeTeam) m.moves = swapMoves(m.species, m.level | 0, m.moves ?? [], (id) => WILD_BANNED_MOVES.has(id));
    this._wildRarity = String(opts.rarity ?? "");
    // An Extremely Rare or Legendary wild never leaves the fight by its own doing (user's call).
    if (!this.trainer && foeTeam[0] && (this._wildRarity === "ExtremelyRare" || this.wildIsLegendary()))
      foeTeam[0].moves = rareWildMoves(foeTeam[0].species, foeTeam[0].level | 0, foeTeam[0].moves ?? []);
    // Wild foes roll their genes here (server-side, unforgeable) so they aren't always
    // perfect-IV/neutral, and a caught mon inherits them. Trainers keep their fixed sets.
    if (!this.trainer) for (const m of foeTeam) {
      const g = rollWildGenes(m.species, !!m.elite, !!m.shiny); // an Elite's IVs never roll below 10, a shiny's below 20
      // ⚠ Only fills what is missing: the ROOM clears a player's client-sent genes before it gets here
      // (WorldRoom battle:start, audit 2026-12-08), so a real wild always takes this roll. Tests and
      // an admin's forced encounter may pre-set them.
      m.ivs ??= g.ivs; m.nature ??= g.nature; m.ability ??= g.ability;
    }
    // NPC trainer Pokémon get a RANDOM ability from their species' slots (0/1/Hidden), like
    // wild mons — set server-side (unforgeable), so a trainer's mon isn't always slot-0.
    if (this.trainer && !opts.fixedSets) for (const m of foeTeam) m.ability = randomAbility(m.species);
    // A published set says what it holds and which ability it has, but not how it was trained
    // (the original's spreads were never written down). It gets the same trained spread a Gym
    // Leader's Pokémon does: perfect IVs, 252/252 EVs and a nature for its stronger attack.
    if (this.trainer && opts.fixedSets) for (const m of foeTeam) {
      const g = bossGenes(m.species);
      m.ivs = g.ivs; m.evs = g.evs; m.nature = g.nature;
    }
    // Gym leaders / Elite Four / Champions battle with a competitive edge — set server-side
    // (OVERWRITES any client-sent foe genes, so it can't be weakened). Regular route trainers
    // keep the default perfect-IV/neutral/no-item genes. The Kanto Elite Four + Champion get
    // ONLY the held item (no stat boost); everyone in BOSS_TRAINERS gets the full spread.
    const bossName = opts.trainerName ?? "";
    const fullBoss = BOSS_TRAINERS.has(bossName), itemBoss = ITEM_ONLY_BOSSES.has(bossName);
    const bareHanded = KANTO_GYM_LEADERS.has(bossName) && !isMapBoss(opts.map);
    if (this.trainer && !opts.fixedSets && (fullBoss || itemBoss)) for (const m of foeTeam) {
      const g = bossGenes(m.species);
      if (!bareHanded) m.item = g.item;
      if (fullBoss) { m.ivs = g.ivs; m.evs = g.evs; m.nature = g.nature; }
    }
    // Synchronize (lead in slot 0, alive): the wild has a chance to be GENERATED with
    // the lead's nature — 26% normally, 63% for an event Legendary (the original's figure). Shown as a green "S".
    if (!this.trainer && foeTeam[0]) {
      // the lead, or a party member holding a Synchronize Stone (sync.ts)
      const nature = syncNatureOf(party.map((m) => ({ ...m, ability: validAbility(m.ability, m.species) })));
      if (nature) {
        const tags: string[] = (Dex.species.get(foeTeam[0].species) as any)?.tags ?? [];
        const legend = tags.some((t) => /legendary|mythical/i.test(t));
        // A legendary with an LLE counter takes its rate from it (`legendSync`, 26% to 100%).
        if (Math.random() < (opts.legendSync ?? (legend ? 0.63 : 0.26))) { foeTeam[0].nature = nature; this._wildSynced = true; }
      }
    }
    this._wildGenes = { ivs: foeTeam[0]?.ivs, nature: foeTeam[0]?.nature, ability: foeTeam[0]?.ability };
    // Gen 7 = the original game's battle generation; it supports Mega Evolution
    // (a Pokémon holding its matching mega stone can Mega Evolve once per battle).
    this.battle = new Battle({ formatid: "gen7customgame" as any });
    // Against an NPC trainer (the Battle Tower included) the original's Trainer Battle Clauses
    // apply to the player's side: trainerclauses.ts.
    if (this.trainer) { party = trainerParty(party); hookTrainerClauses(this.battle); }
    else if (this.worldBoss) {
      // "Some moves are restricted similar to Elite battles" (the Game Guide): the Elite list, plus the
      // moves that take a share of the target's HP rather than doing damage (worldboss.ts).
      hookWorldBossClauses(this.battle);
      party = party.map((m) => (validAbility(m.ability, m.species) === "Wonder Guard" ? { ...m, ability: "No Ability" } : m));
    } else if (this._wildElite) {
      hookEliteClauses(this.battle);
      // "Elite pokemon ignore [Shedinja's] ability, rendering it unable to wall" (the grinding guide)
      party = party.map((m) => (validAbility(m.ability, m.species) === "Wonder Guard" ? { ...m, ability: "No Ability" } : m));
    }
    // Where nobody may run (an Elite can always be run from, so not against one), the player's side
    // cannot use the moves that would end the fight another way (trainerclauses.ts NORUN_OFF_MOVES).
    // Hooked before the teams go in, so it is already true of the first turn's menu. The same two
    // tests that set _noFlee below.
    if (!this.trainer && !this._wildElite && (isNoRunMap(opts.map) || opts.pillar)) hookNoRunClauses(this.battle);
    this.battle.setPlayer("p1", { name: "You", team: party.map(toSet) as any });
    // "Sturdy has been disabled for wild Pokemon" (the original's guide). It is left out of the fight only: the genes above keep it, so a
    // caught one still has it.
    const foeSets = this.trainer ? foeTeam : foeTeam.map((m) => (WILD_OFF_ABILITIES.has(validAbility(m.ability, m.species)) ? { ...m, ability: "No Ability" } : m));
    this.battle.setPlayer("p2", { name: opts.trainerName || "Wild", team: foeSets.map(toSet) as any });
    // Stamp every Pokémon with the party slot it came from, RIGHT NOW — `side.pokemon` is still
    // in party order here, before team preview reorders it lead-first and long before a switch
    // reorders it again.
    //
    // This has to live on the Pokémon OBJECT, not in a positional table. The sim SWAPS entries
    // in `side.pokemon` every time something switches in, so any index captured up front goes
    // stale the moment the player switches: `order` said slot 0 was the lead, but after
    // switching to the 2nd mon slot 0 IS the 2nd mon. Everything keyed off that then addressed
    // the wrong Pokémon — the EXP went to whoever STARTED the battle, and the end-of-battle HP
    // sync wrote each mon's state into the other's party slot. The tag travels with the object,
    // so no amount of reordering can shift it.
    (this.side(0).pokemon as any[]).forEach((p: any, i: number) => { p.pnPid = i; });
    (this.side(1).pokemon as any[]).forEach((p: any, i: number) => { p.pnFid = i; }); // the same for the foe team
    this._fought = foeTeam.map(() => new Set<number>());
    const order = [leadIndex + 1, ...party.map((_, i) => i + 1).filter((n) => n !== leadIndex + 1)];
    this.order = order;
    this.battle.choose("p1", "team " + order.join(""));
    this.battle.choose("p2", "team " + foeTeam.map((_, i) => i + 1).join(""));

    // Carry over each player Pokemon's current HP / fainted state so battles do
    // NOT start at full health. (Wild/foe mons stay at the sim's full HP.)
    const p1: any = this.side(0);
    p1.pokemon.forEach((p: any) => {
      const src = party[p.pnPid];
      if (!src) return;
      const hp = Math.max(0, Math.min(p.maxhp, Math.round(src.hp ?? p.maxhp)));
      if (hp <= 0) { p.hp = 0; p.fainted = true; p.status = ""; }
      else {
        p.hp = hp;
        // Carry a persisted status (burn/poison/paralysis…) INTO the battle so it
        // keeps ticking / halving stats. Force it (it's already on the Pokémon).
        if (src.status) { try { p.setStatus(src.status, null, null, true); } catch { p.status = src.status; } }
      }
    });
    p1.pokemonLeft = p1.pokemon.filter((p: any) => !p.fainted).length;

    // Sinnoh / Unova bosses: level is already maxed, so scale their built stats instead.
    // Done AFTER the sim computes them from base/IV/EV/nature/level, so it stacks on top of
    // the full competitive spread. HP is scaled too (and hp topped up to the new maxhp, since
    // the foe starts full). Server-side, so a tampered client can't weaken them.
    // The Battle Tower's own growth past trainer 100 comes in as `opts.statMult`.
    const statMult = (this.trainer ? BOSS_STAT_MULT[opts.trainerName ?? ""] ?? 1 : 1) * (opts.statMult && opts.statMult > 1 ? opts.statMult : 1);
    if (statMult > 1) for (const p of (this.side(1) as any).pokemon as any[]) {
      for (const k of ["atk", "def", "spa", "spd", "spe"]) p.storedStats[k] = Math.floor(p.storedStats[k] * statMult);
      p.maxhp = Math.floor(p.maxhp * statMult);
      p.hp = p.maxhp;
    }

    // The worlds beyond Spear Pillar (`opts.pillar`, shared pillar.ts): every wild Pokémon is
    // tougher, the player's Pokémon of a Generation 4 line are far stronger, and nobody runs.
    const scale = (p: any, m: StatMults) => {
      for (const k of ["atk", "def", "spa", "spd", "spe"] as const) if (m[k]) p.storedStats[k] = Math.floor(p.storedStats[k] * m[k]!);
      if (m.hp) { const full = p.hp >= p.maxhp; p.maxhp = Math.floor(p.maxhp * m.hp); p.hp = full ? p.maxhp : Math.min(p.maxhp, Math.floor(p.hp * m.hp)); }
    };
    // A running seasonal event (`opts.seasonTypes`): the player's Pokémon of the event's four types get
    // +25% to every stat but HP in a wild battle, ADDED to any other boost ("additive with existing
    // stat boosts"), so it is worked out from the stats before the boosts below and added at the end.
    const seasonBase = new Map<any, Record<string, number>>();
    if (opts.seasonTypes?.length && !this.trainer) for (const p of (this.side(0) as any).pokemon as any[]) {
      const types: string[] = p.species?.types ?? [];
      if (types.some((t) => opts.seasonTypes!.includes(t))) seasonBase.set(p, { ...p.storedStats });
    }
    if (!this.trainer && isNoRunMap(opts.map)) this._noFlee = true;
    // The Battle Zone: every wild Pokemon has x1.5 stats, Speed aside.
    if (!this.trainer && isBattleZone(opts.map)) for (const p of (this.side(1) as any).pokemon as any[]) scale(p, BATTLE_ZONE_BUFF);
    // A generationally boosted map: the same two boosts as the worlds beyond Spear Pillar, for
    // that map's generation. (The guide gives the player's figures; the wilds' are Spear Pillar's.)
    const gen = this.trainer ? undefined : genBoostOf(opts.map);
    if (gen) {
      for (const p of (this.side(1) as any).pokemon as any[]) scale(p, PILLAR_WILD_BUFF);
      for (const p of (this.side(0) as any).pokemon as any[]) if (inGenLine(p.species?.id ?? p.speciesState?.id ?? "", gen)) scale(p, PILLAR_GEN4_BUFF);
    }
    if (opts.pillar && !this.trainer) {
      this._noFlee = true;
      for (const p of (this.side(1) as any).pokemon as any[]) scale(p, PILLAR_WILD_BUFF);
      for (const p of (this.side(0) as any).pokemon as any[]) if (inGen4Line(p.species?.id ?? p.speciesState?.id ?? "")) scale(p, PILLAR_GEN4_BUFF);
    }
    // A place whose wild Pokémon are simply stronger (`opts.wildBuff`: the Ancient Dungeon).
    if (opts.wildBuff && !this.trainer) for (const p of (this.side(1) as any).pokemon as any[]) scale(p, opts.wildBuff);
    // A World Boss: x1.75 stats, and its HP is the whole server's pool. Only `maxhp`/`hp` carry the
    // pool; `baseMaxhp` stays the Pokémon's own, so poison, Leech Seed and the like take a normal
    // Pokémon's share and not an eighth of 13,000,000.
    if (opts.worldBoss && !this.trainer) for (const p of (this.side(1) as any).pokemon as any[]) {
      for (const k of ["atk", "def", "spa", "spd", "spe"]) p.storedStats[k] = Math.floor(p.storedStats[k] * opts.worldBoss.statMult);
      p.maxhp = Math.max(1, Math.floor(opts.worldBoss.maxHp));
      p.hp = Math.max(1, Math.min(p.maxhp, Math.floor(opts.worldBoss.hp)));
    }
    for (const [p, base] of seasonBase) for (const k of ["atk", "def", "spa", "spd", "spe"]) p.storedStats[k] += Math.floor(base[k] * SEASON_STAT_BOOST);

    this._opening = this.battle.log.slice(); // switch-in abilities/weather (Intimidate, Drizzle…)
    this.logIdx = this.battle.log.length;
    this.face();
  }

  /** Note who is out against whom right now. */
  private face() {
    const me: any = this.side(0).active[0], foe: any = this.side(1).active[0];
    if (!me || me.fainted || me.hp <= 0) return;
    this._stepPids.add(me.pnPid);
    if (foe && !foe.fainted && foe.hp > 0) this._fought[foe.pnFid]?.add(me.pnPid);
  }
  /** After a step: any foe that went down in it is credited to those who faced it and are still
   *  standing. A foe can come in and faint inside one step (a trainer switches into your attack),
   *  so whoever was out during the step counts as having faced it. */
  private settle() {
    this.face();
    const up = new Set((this.side(0).pokemon as any[]).filter((p) => !p.fainted && p.hp > 0).map((p) => p.pnPid as number));
    for (const f of this.side(1).pokemon as any[]) {
      if (!(f.fainted || f.hp <= 0) || this._credit[f.pnFid]) continue;
      const faced = this._fought[f.pnFid] ?? new Set<number>();
      for (const pid of this._stepPids) faced.add(pid);
      this._credit[f.pnFid] = [...faced].filter((pid) => up.has(pid)).sort((a, b) => a - b);
    }
    this._stepPids.clear();
    this.face();
  }
  /** Each foe that was knocked out, with the party slots that earn its EXP. */
  foeCredits(): { species: string; level: number; by: number[] }[] {
    const out: { species: string; level: number; by: number[] }[] = [];
    this._foeSpecies.forEach((species, i) => { const by = this._credit[i]; if (by) out.push({ species, level: this._foeLevels[i], by: by.slice() }); });
    return out;
  }

  /** Ability/weather events that fired on send-out (Intimidate, Drizzle, Download…),
   *  shown right after the battle intro. Switch/move lines are filtered out (the
   *  intro already announces the Pokémon). */
  opening(): string[] {
    const keep = new Set(["-ability", "-activate", "-start", "-weather", "-fieldstart", "-boost", "-unboost", "-immune"]);
    return humanize(collapseSplit(this._opening).filter((l) => keep.has(l.split("|")[1])), this.voice);
  }

  private side(i: number) { return this.battle.sides[i]; }
  private active(i: number): ActiveState {
    const a: any = this.side(i).active[0];
    const boosts: Record<string, number> = {};
    for (const k of ["atk", "def", "spa", "spd", "spe", "accuracy", "evasion"]) if (a?.boosts?.[k]) boosts[k] = a.boosts[k];
    return { species: a?.species?.id ?? "", name: a?.name ?? "?", level: a?.level ?? 1, hp: a?.hp ?? 0, maxHp: a?.maxhp ?? 1, status: a?.status ?? "", boosts };
  }
  foeState(): ActiveState { return this.active(1); }

  snapshot(): Snapshot {
    const req: any = this.side(0).activeRequest;
    const myMoves: MoveOption[] = (req?.active?.[0]?.moves ?? []).map((m: any, i: number) => ({
      slot: i + 1, id: m.id, name: m.move, type: (Dex.moves.get(m.id) as any)?.type ?? "Normal",
      ...slotPP(this.side(0).active[0], m), disabled: !!m.disabled || (m.pp ?? 1) <= 0,
    }));
    const myParty: PartyEntry[] = this.side(0).pokemon.map((p: any, i: number) => ({
      index: i, pid: p.pnPid, species: p.species.id, name: p.name, level: p.level, hp: p.hp, maxHp: p.maxhp, fainted: p.fainted, active: p.isActive, status: p.status ?? "",
    }));
    const canMega = !!req?.active?.[0]?.canMegaEvo;
    const foeParty: { fainted: boolean }[] = this.side(1).pokemon.map((p: any) => ({ fainted: !!p.fainted }));
    return { me: this.active(0), foe: { ...this.active(1), synced: this._wildSynced }, myMoves, myParty, foeParty, needSwitch: this.needSwitch(), result: this.result(), canMega };
  }

  needSwitch(): boolean {
    const req: any = this.side(0).activeRequest;
    return !!req?.forceSwitch?.[0] && this.side(0).pokemon.some((p: any) => !p.fainted && !p.isActive);
  }
  private chooseFoe(c: string) { try { this.battle.choose("p2", c); } catch { /* already chosen / not ready */ } }

  // --- trainer AI (smart). Wild Pokémon stay random; trainers play to win using
  //     type-chart heuristics: max-damage moves + switching to good matchups. ---
  private typeEff(moveType: string, targetTypes: string[]): number {
    let m = 1;
    for (const t of targetTypes) {
      const dt = (Dex.types.get(t) as any)?.damageTaken?.[moveType];
      m *= dt === 1 ? 2 : dt === 2 ? 0.5 : dt === 3 ? 0 : 1; // 1=weak,2=resist,3=immune
    }
    return m;
  }
  // Expected-damage heuristic for one of the foe's moves vs the player's active.
  private moveScore(moveId: string, attacker: any, targetTypes: string[]): number {
    const mv: any = Dex.moves.get(moveId);
    if (!mv?.exists) return 0;
    if (mv.category === "Status" || !((mv.basePower ?? 0) > 0)) return 1; // baseline (only if no damage move)
    const stab = (attacker?.types ?? []).includes(mv.type) ? 1.5 : 1;
    const acc = mv.accuracy === true ? 1 : (mv.accuracy ?? 100) / 100;
    return mv.basePower * stab * this.typeEff(mv.type, targetTypes) * acc;
  }
  // Types the player's active can hit hardest with (STAB + its actual damaging moves).
  private playerThreatTypes(): string[] {
    const me: any = this.side(0).active[0];
    const t = new Set<string>(me?.types ?? []);
    for (const m of (me?.moveSlots ?? [])) { const mv: any = Dex.moves.get(m.id); if ((mv?.basePower ?? 0) > 0) t.add(mv.type); }
    return [...t];
  }
  // How good `foeMon` is vs the player's active: reward super-effective offense, penalise
  // taking super-effective hits.
  private matchupScore(foeMon: any, targetTypes: string[], threatTypes: string[]): number {
    let off = 0;
    for (const t of (foeMon?.types ?? [])) off = Math.max(off, this.typeEff(t, targetTypes));
    for (const m of (foeMon?.moveSlots ?? [])) { const mv: any = Dex.moves.get(m.id); if ((mv?.basePower ?? 0) > 0) off = Math.max(off, this.typeEff(mv.type, targetTypes)); }
    let incoming = 1;
    for (const tt of threatTypes) incoming = Math.max(incoming, this.typeEff(tt, foeMon?.types ?? []));
    return off * 2 - incoming;
  }
  private bestFoeSwitchTarget(): number {
    const targetTypes: string[] = this.side(0).active[0]?.types ?? [];
    const threat = this.playerThreatTypes();
    let bestIdx = -1, bestScore = -Infinity;
    this.side(1).pokemon.forEach((p: any, i: number) => {
      if (p.fainted || p.isActive) return;
      const s = this.matchupScore(p, targetTypes, threat);
      if (s > bestScore) { bestScore = s; bestIdx = i; }
    });
    return bestIdx;
  }
  /** Pick the foe's MOVE. Trainers play optimally (max-damage vs your active); wild is random. */
  private resolveFoe() {
    const req: any = this.side(1).activeRequest;
    if (!req || req.forceSwitch || !req.active?.[0]) return; // only when a move is needed
    const moves = req.active[0].moves ?? [];
    const live = moves.map((m: any, i: number) => ({ m, i })).filter((x: any) => !x.m.disabled && x.m.pp > 0);
    if (!live.length) return this.chooseFoe("move 1");
    if (!this.trainer) {
      const noTele = live.filter((x: any) => x.m.id !== "teleport"); // Teleport = flee, handled separately
      const pool = noTele.length ? noTele : live;
      return this.chooseFoe("move " + (pool[Math.floor(Math.random() * pool.length)].i + 1));
    }
    const foeMon: any = this.side(1).active[0];
    const targetTypes: string[] = this.side(0).active[0]?.types ?? [];
    let best = live[0], bestScore = -1;
    for (const x of live) { const s = this.moveScore(x.m.id, foeMon, targetTypes); if (s > bestScore) { bestScore = s; best = x; } }
    this.chooseFoe("move " + (best.i + 1));
  }
  /** Mid-battle switch (trainers only): if the active is at a clear type disadvantage and
   *  a bench mon is a much better matchup, switch instead of attacking. Capped so it can't
   *  stall. Returns true if it switched (the foe then spends the turn on the switch). */
  private maybeFoeSwitch(): boolean {
    if (!this.trainer || this.foeSwitches >= 4) return false;
    const req: any = this.side(1).activeRequest;
    if (!req || req.forceSwitch || !req.active?.[0]) return false;
    if (req.active[0].trapped || req.active[0].maybeTrapped) return false; // can't switch
    const active: any = this.side(1).active[0];
    const threat = this.playerThreatTypes();
    if (!threat.some((tt) => this.typeEff(tt, active?.types ?? []) >= 2)) return false; // not threatened
    const idx = this.bestFoeSwitchTarget();
    if (idx < 0) return false;
    const targetTypes: string[] = this.side(0).active[0]?.types ?? [];
    const cur = this.matchupScore(active, targetTypes, threat);
    const alt = this.matchupScore(this.side(1).pokemon[idx], targetTypes, threat);
    if (alt > cur + 1.5) { this.foeSwitches++; this.chooseFoe("switch " + (idx + 1)); return true; }
    return false;
  }
  /** After the turn, send in the foe's next Pokemon if its active fainted. Trainers send
   *  the BEST counter to your active; wild has only one mon. */
  private settleFoeSwitch() {
    for (let g = 0; g < 8; g++) {
      const req: any = this.side(1).activeRequest;
      if (!req?.forceSwitch?.[0]) break;
      const idx = this.trainer ? this.bestFoeSwitchTarget() : this.side(1).pokemon.findIndex((p: any) => !p.fainted && !p.isActive);
      if (idx < 0) break; // no more foe Pokemon -> win
      this.chooseFoe("switch " + (idx + 1));
    }
  }
  doMove(slot: number, mega = false): TurnStep[] {
    this._actions++;
    // The player's own Teleport leaves a wild battle, a Legendary's or an Extremely Rare's too
    // ("it is possible to teleport from a Legendary or ER"), but not where nobody runs ("using
    // Teleport is no longer possible in boosted maps") and not past a trap. The original's
    // grinding guide. It goes first; the original made it wait its turn by Speed.
    if (!this.trainer && !this._noFlee) {
      const me: any = this.side(0).active[0];
      const mv = me?.moveSlots?.[slot - 1];
      if (mv?.id === "teleport" && (mv.pp ?? 0) > 0 && !mv.disabled && !me.trapped && !me.fainted) {
        this._fled = true;
        const foe: any = this.side(1).active[0];
        return [{ events: [`${me.name} used Teleport!`, "Got away safely!"], meHpAfter: me.hp, foeHpAfter: foe?.hp ?? 0 }];
      }
    }
    this.face();
    const meStart = this.active(0), foeStart = this.active(1); // before the turn resolves
    const wantsTele = this.foeKnowsTeleport() && this.foeRollTeleport(); // wild tries to flee this turn
    this.battle.choose("p1", "move " + slot + (mega ? " mega" : ""));
    if (!this.needSwitch()) {
      if (wantsTele) this.chooseFoeTeleport();          // foe spends its turn on Teleport (no-op in sim)
      else if (!this.maybeFoeSwitch()) this.resolveFoe();
    }
    this.settleFoeSwitch();
    const lines = this.battle.log.slice(this.logIdx);
    this.logIdx = this.battle.log.length;
    let steps = parseTurnSteps(lines, this.voice, meStart, foeStart);
    const foeNow: any = this.side(1).active[0];
    if (wantsTele && foeNow && !foeNow.fainted) {
      // YOUR action always resolves first (you can freely attack / ball / run); then the wild
      // teleports away — unless a trap (Arena Trap, etc.) stops it. This never checks speed, so
      // the flee is deterministic, not a move that pre-empts you. Strip the sim's raw Teleport line.
      steps = steps.map((s) => ({ ...s, events: s.events.filter((e) => !/teleport/i.test(e)) }));
      steps.push(this.teleportStep());
    }
    this.divine(steps, foeStart.hp);
    this.settle();
    return steps;
  }
  doSwitch(index: number): TurnStep[] {
    this._actions++;
    this.face();
    const meStart = this.active(0), foeStart = this.active(1); // before the turn resolves
    this.battle.choose("p1", "switch " + (index + 1));
    this.resolveFoe();
    this.settleFoeSwitch();
    const lines = this.battle.log.slice(this.logIdx);
    this.logIdx = this.battle.log.length;
    const steps = parseTurnSteps(lines, this.voice, meStart, foeStart);
    this.divine(steps, foeStart.hp);
    this.settle();
    return steps;
  }

  // --- the World Boss --------------------------------------------------------------------------
  /** The pool as the server has it now (another player's hits land between our turns). */
  setFoeHp(hp: number) {
    const f: any = this.side(1).active[0];
    if (f && !f.fainted) f.hp = Math.max(1, Math.min(f.maxhp, Math.floor(hp)));
  }
  /** "Additional 'special' moves they have a small chance at using" (the Game Guide), after the
   *  boss's own move. Names and what each does are the guide's; the chance and the sizes are ours:
   *    Divine Judgement   "Damages your entire party": a fifth of each one's max HP, never a knockout.
   *    Divine Punishment  "Damages and removes your buffs": a quarter of the active's, and its boosts.
   *    Divine Grace       "Absorbs damage done, removes debuffs and status conditions": it takes back
   *                       what it lost this turn, and sheds its lowered stats and its status. */
  private divine(steps: TurnStep[], foeHpAtStart: number) {
    if (!this.worldBoss || this.result()) return;
    const me: any = this.side(0).active[0], foe: any = this.side(1).active[0];
    if (!me || !foe || me.fainted || foe.fainted || this.needSwitch()) return;
    if (this.wbRnd() >= WB_DIVINE_CHANCE) return;
    const kind = Math.floor(this.wbRnd() * 3);
    const name = `The World Boss ${foe.name}`;
    const hurt = (p: any, share: number) => { if (!p.fainted && p.hp > 0) p.hp = Math.max(1, p.hp - Math.max(1, Math.floor(p.maxhp * share))); };
    if (kind === 0) {
      for (const p of this.side(0).pokemon as any[]) hurt(p, WB_JUDGEMENT_SHARE);
      steps.push({ events: [`${name} used Divine Judgement!`, "Your whole team was struck!"], meHpAfter: me.hp, foeHpAfter: foe.hp, side: "foe" });
    } else if (kind === 1) {
      hurt(me, WB_PUNISHMENT_SHARE);
      const had = Object.values(me.boosts ?? {}).some((v) => (v as number) > 0);
      if (had) for (const k of Object.keys(me.boosts)) if (me.boosts[k] > 0) me.boosts[k] = 0;
      steps.push({ events: [`${name} used Divine Punishment!`, had ? `${me.name}'s stat boosts were wiped away!` : `${me.name} was punished!`], meHpAfter: me.hp, foeHpAfter: foe.hp, side: "foe" });
    } else {
      const lost = Math.max(0, foeHpAtStart - foe.hp);
      foe.hp = Math.min(foe.maxhp, foe.hp + lost);
      for (const k of Object.keys(foe.boosts ?? {})) if (foe.boosts[k] < 0) foe.boosts[k] = 0;
      if (foe.status) { try { foe.cureStatus(true); } catch { foe.status = ""; } }
      steps.push({ events: [`${name} used Divine Grace!`, lost > 0 ? `It absorbed ${lost.toLocaleString("en-US")} damage!` : "It was cleansed!"], meHpAfter: me.hp, foeHpAfter: foe.hp, side: "foe" });
    }
  }
  /** A healing item on the active Pokémon. `cure`: a Full Restore, which takes its status too. True if a status went. */
  healActive(amount: number, cure = false): boolean {
    const a: any = this.side(0).active[0]; if (!a) return false;
    a.hp = Math.min(a.maxhp, a.hp + amount);
    if (!cure || !a.status) return false;
    try { a.cureStatus(true); } catch { a.status = ""; }
    return !a.status;
  }
  meState(): ActiveState { return this.active(0); }

  /** A single foe attack used when the player spends their turn on an item, a
   *  (failed) ball, etc. — so those actions cost a turn like in real Pokemon.
   *  Resolved through the sim's `runMove`, so EVERY ability applies (Levitate
   *  immunity, Volt/Water Absorb, Rough Skin/Static contact, the foe's offensive
   *  abilities, etc.). Forgiving: it never KOs your active — a faint is reverted
   *  to 1 HP so the battle continues smoothly (no out-of-turn switch desync). */
  foeAttack(): TurnStep[] {
    this._actions++;
    this.face();
    const foeHp0 = this.active(1).hp;
    const steps = this.foeAttackNow();
    this.divine(steps, foeHp0);
    this.settle();
    return steps;
  }
  private foeAttackNow(): TurnStep[] {
    const me: any = this.side(0).active[0];
    const foe: any = this.side(1).active[0];
    if (!me || !foe || me.fainted || foe.fainted) return [];
    if (this.foeKnowsTeleport() && this.foeRollTeleport()) return [this.teleportStep()]; // wild flees instead of attacking
    const foeName = (this.trainer ? "The foe's " : this.worldBoss ? "The World Boss " : "The wild ") + foe.name;

    // Pick a random damaging move the foe knows.
    const damaging = (foe.moveSlots ?? [])
      .filter((m: any) => (m.pp ?? 1) > 0)
      .map((m: any) => ({ id: m.id, mv: Dex.moves.get(m.id) as any }))
      .filter((x: any) => x.mv && x.mv.category !== "Status" && (x.mv.basePower ?? 0) > 0);
    if (!damaging.length) return [{ events: [`${foeName} bides its time.`], meHpAfter: me.hp, foeHpAfter: foe.hp }];
    // Trainers throw their best move; wild Pokémon attack at random.
    const meTypes: string[] = me?.types ?? [];
    const pick = this.trainer
      ? damaging.reduce((b: any, x: any) => this.moveScore(x.id, foe, meTypes) > this.moveScore(b.id, foe, meTypes) ? x : b)
      : damaging[Math.floor(Math.random() * damaging.length)];

    const meStart = this.active(0), foeStart = this.active(1); // before the foe's free move
    const before = this.battle.log.length;
    // Never let the item/ball/failed-run counter-attack KO your active: it hangs on at 1 HP.
    // ⚠ The faint has to be STOPPED, not undone. The sim commits a faint inside the move itself
    // (the Pokémon leaves the field: isActive false, one fewer left on the side, and with nobody
    // left, the battle is over). Setting the HP back to 1 afterwards left a Pokémon on screen that
    // was no longer in play: it never moved again, every wild move "failed" for want of a target,
    // and the battle could not end. So for this one move, the active's own faint() holds it at 1 HP
    // instead: no faint is ever queued, and nothing has to be put back.
    let hungOn = false;
    const realFaint = me.faint;
    me.faint = function (this: any) { if (this.hp <= 0) this.hp = 1; hungOn = true; return 0; };
    try {
      this.battle.actions.runMove(pick.id, foe, 1); // targetLoc 1 = the player's active
      (this.battle as any).faintMessages(false, true); // commit the foe's faint (e.g. KO'd by contact-punish)
    } catch {
      return [{ events: [`${foeName} used ${pick.mv.name}!`], meHpAfter: me.hp, foeHpAfter: foe.hp }];
    } finally {
      me.faint = realFaint;
    }

    const raw = this.battle.log.slice(before);
    this.logIdx = this.battle.log.length; // consume so the next turn doesn't re-read these
    // When we revert a would-be faint, drop the player's "fainted!" line so it
    // doesn't contradict the "hung on" message.
    const lines = hungOn ? raw.filter((l) => !l.startsWith("|faint|p1a:")) : raw;
    const steps = parseTurnSteps(lines, this.voice, meStart, foeStart);
    if (hungOn) {
      for (const s of steps) if (s.meHpAfter != null && s.meHpAfter <= 0) s.meHpAfter = 1; // animate to 1, not 0
      steps.push({ events: [`${me.name} hung on with 1 HP!`], meHpAfter: 1, foeHpAfter: foe.hp });
    }
    return steps.length ? steps : [{ events: [`${foeName} used ${pick.mv.name}!`], meHpAfter: me.hp, foeHpAfter: foe.hp }];
  }

  /** Which of the player's turns this is: 1 until they have done anything at all (a move, a switch,
   *  a ball, an item, a failed run). The Quick Ball's condition. Counted here, because the sim's
   *  own turn number does not move with the actions that are not moves. */
  turnNumber(): number { return 1 + this._actions; }
  private _actions = 0;

  /** Server-side catch roll (authoritative). */
  catchRoll(ballBonus: number): boolean { return this.catchThrow(ballBonus).caught; }

  /** One thrown ball: whether it holds, and how many times it shakes first (the original game sent
   *  each shake, `-captureshake`). A catch always shakes three times. A miss shakes 0 to 2 times,
   *  by how near the roll came: the closer the call, the longer it holds. */
  catchThrow(ballBonus: number, roll = Math.random()): { caught: boolean; shakes: number } {
    return catchOutcome(this.catchChance(ballBonus), roll);
  }

  /** The chance one ball holds. The original's: each species has its catch rate (its fan database
   *  lists them: Mewtwo "3 (0.4%)", Snorlax "25 (3.3%)", the percentage being a Poke Ball at full
   *  HP), and those percentages are the mainline rule read plainly:
   *      rate x ball x status x (3 maxHP - 2 HP) / (3 maxHP), out of 255.
   *  An Elite is "much harder to catch" (its guide; no figure given, so ELITE_CATCH is ours). */
  catchChance(ballBonus: number): number {
    if (ballBonus >= 255) return 1; // a Master Ball
    const f = this.active(1);
    const hp = Math.max(1, f.hp), max = Math.max(1, f.maxHp);
    const status = /slp|frz/.test(f.status) ? 2.5 : /par|psn|tox|brn/.test(f.status) ? 1.5 : 1;
    const rate = catchRate(this._foeSpecies[0] ?? "") * (this._wildElite ? ELITE_CATCH : 1);
    return Math.min(1, (rate * ballBonus * status * (3 * max - 2 * hp)) / (3 * max) / 255);
  }

  result(): "win" | "lose" | null {
    if (this.side(1).pokemon.every((p: any) => p.fainted)) return "win";
    if (this.side(0).pokemon.every((p: any) => p.fainted)) return "lose";
    return null;
  }
  /** HP of each party slot (to sync back to the client after battle). */
  partyHp(): number[] { return this.side(0).pokemon.map((p: any) => Math.max(0, p.hp)); }

  /** Final per-Pokémon state after the battle, keyed by ORIGINAL party index (`pid`,
   *  not the lead-first switch order) — HP, persistent status, and per-move PP — so the
   *  server can carry it onto its own party copy (3f battle grants). */
  partyState(): { pid: number; hp: number; status: string; pp: number[]; fainted: boolean }[] {
    this.markFaints();
    return this.side(0).pokemon.map((p: any) => ({
      pid: p.pnPid,
      hp: Math.max(0, p.hp),
      status: p.status ?? "",
      pp: (p.moveSlots ?? []).map((m: any) => m.pp ?? 0),
      fainted: this._fainted.has(p.pnPid),
      sashUsed: usedSash(p),
    }));
  }

  /** Note anyone currently down. Called on every snapshot, so a knockout is caught even if the
   *  Pokémon is back on its feet by the time the battle ends. */
  private markFaints() {
    for (const p of this.side(0).pokemon as any[])
      if (p.fainted || p.hp <= 0) this._fainted.add(p.pnPid);
  }

  /** Levels of the foe team (drives server-side EXP grants). */
  foeLevels(): number[] { return this._foeLevels.slice(); }
  /** Species of the foe team (drives server-side EV-yield grants). */
  foeSpecies(): string[] { return this._foeSpecies.slice(); }
  /** Was the (single) wild foe shiny? (stamped onto a server-built caught mon). */
  wildShiny(): boolean { return this._wildShiny; }
  /** The wild foe's rolled genes — so a caught mon keeps the IVs/nature/ability it fought with. */
  wildGenes(): { ivs?: InStats; nature?: string; ability?: string } { return this._wildGenes; }
  /** Is the (single) wild foe a Legendary/Mythical species? (10× money bonus.) */
  wildIsLegendary(): boolean {
    if (this.trainer) return false;
    const tags: string[] = (Dex.species.get(this._foeSpecies[0] ?? "") as any)?.tags ?? [];
    return tags.some((t) => /legendary|mythical/i.test(t));
  }
  /** Was this wild generated with the lead's nature via Synchronize? (drives the green "S") */
  wildSynced(): boolean { return this._wildSynced; }
  /** The wild fled (teleported away) — the battle ends with no reward. */
  fled(): boolean { return this._fled; }
  /** Does the wild foe know a usable Teleport? (flee-prone, e.g. Abra) */
  private foeKnowsTeleport(): boolean {
    if (this.trainer) return false;
    const foe: any = this.side(1).active[0];
    return !!foe && !foe.fainted && (foe.moveSlots ?? []).some((m: any) => m.id === "teleport" && (m.pp ?? 1) > 0);
  }
  /** Will the wild pick Teleport this turn? Random among its usable moves, so a pure-
   *  Teleport Abra always tries to flee while a mixed set only sometimes does. */
  private foeRollTeleport(): boolean {
    const foe: any = this.side(1).active[0];
    const live = (foe?.moveSlots ?? []).filter((m: any) => (m.pp ?? 1) > 0);
    return live.length > 0 && live[Math.floor(Math.random() * live.length)].id === "teleport";
  }
  /** Choose the foe's Teleport slot in the sim (resolves the turn; no-op effect in gen 7). */
  private chooseFoeTeleport() {
    const moves = (this.side(1).activeRequest as any)?.active?.[0]?.moves ?? [];
    const i = moves.findIndex((m: any) => m.id === "teleport" && !m.disabled && (m.pp ?? 1) > 0);
    if (i >= 0) this.chooseFoe("move " + (i + 1)); else this.resolveFoe();
  }
  /** A trapping ability on the player's active that stops the wild fleeing (display name),
   *  else null. Arena Trap = grounded foes; Shadow Tag = all; Magnet Pull = Steel foes. */
  private trapAbility(): string | null {
    const me: any = this.side(0).active[0], foe: any = this.side(1).active[0];
    if (!me || !foe) return null;
    if (me.ability === "arenatrap") return "Arena Trap"; // game-custom: traps ALL types (incl. Flying/Levitate)
    if (me.ability === "shadowtag" && foe.ability !== "shadowtag") return "Shadow Tag";
    if (me.ability === "magnetpull" && (foe.types ?? []).includes("Steel")) return "Magnet Pull";
    return null;
  }
  /** Resolve a wild Teleport attempt: blocked by a trapping ability, else the wild flees. */
  private teleportStep(): TurnStep {
    const me: any = this.side(0).active[0], foe: any = this.side(1).active[0];
    const foeName = (this.worldBoss ? "The World Boss " : "The wild ") + foe.name;
    const trap = this.trapAbility();
    if (trap) return { events: [`${foeName} tried to teleport away!`, `But ${me.name}'s ${trap} prevents it from escaping!`], meHpAfter: me.hp, foeHpAfter: foe.hp };
    this._fled = true;
    return { events: [`${foeName} teleported away!`], meHpAfter: me.hp, foeHpAfter: foe.hp };
  }
  /** Attempt to flee a wild battle, by the original's rule (its guide): "There is a 5% chance to
   *  fail running from a wild battle where running is possible", and "Ghost type Pokemon are able
   *  to run from encounters with a 100% success chance". Run Away always escapes too. */
  tryFlee(): boolean {
    const me: any = this.side(0).active[0], foe: any = this.side(1).active[0];
    if (!me || !foe || me.fainted) return true;
    // "If you run from the Boss battle or are defeated, you are able to rejoin" (the Game Guide).
    if (this.worldBoss) return true;
    // The worlds beyond Spear Pillar: there is no running. Except from an Elite: "You can always
    // run from Elite Pokemon regardless of which map they are on" (the original's guide).
    if (this._noFlee && !this._wildElite) return false;
    if (this.wildIsLegendary()) return false; // you can never run from a wild Legendary
    if (this._wildRarity === "ExtremelyRare") return false; // …nor an Extremely Rare
    if (me.ability === "runaway") return true; // Run Away: escape without fail
    // "When held, you are able to run from Wild Battles without fail"; "Hunter Charm has the Smoke
    // Ball effect (100% run chance)". Neither gets past the rules above.
    if (/^(Smoke Ball|Hunter Charm)$/.test(this._items[me.pnPid] ?? "")) return true;
    if (me.hasType?.("Ghost")) return true;    // a Ghost type always gets away
    this._escapeAttempts++;
    return Math.random() >= RUN_FAIL_CHANCE;
  }
  /** The original party index of the Pokémon currently active (pid, not switch slot)
   *  — the EXP recipient on a win, matching the client's `active` party entry. */
  activePid(): number {
    const act = (this.side(0).pokemon as any[]).find((p: any) => p.isActive);
    return act ? act.pnPid : (this.order[0] - 1);
  }
  /** Level of the active (EXP-receiving) Pokémon — drives the scaled-EXP grant. */
  activeLevel(): number {
    const a: any = this.side(0).active[0];
    return a?.level ?? this.side(0).pokemon.find((p: any) => p.isActive)?.level ?? 1;
  }
}

// --- turn step parsing -----------------------------------------------

// Split a turn into ONE step per HP change, so every hit and every end-of-turn
// item/status effect (Leftovers heal, Life Orb recoil, poison/burn, Rocky Helmet,
// etc.) animates on its own — you SEE the damage land, then the item heal back.
// Showdown emits `|split|SIDE` followed by TWO copies of the next event (one with
// secret info for SIDE, one redacted for everyone else). Keep the first (full-info)
// copy and drop the marker + duplicate, so each event is processed exactly once.
function collapseSplit(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("|split|")) {
      if (lines[i + 1] != null) out.push(lines[i + 1]);
      i += 2; // skip the kept line's duplicate too
      continue;
    }
    out.push(lines[i]);
  }
  return out;
}

// Read the active-Pokémon identity out of a |switch|/|drag| protocol line, e.g.
// "|drag|p1a: Bulbasaur|Bulbasaur, L50, F|112/112".
function activeFromSwitch(line: string): ActiveState | null {
  const p = line.split("|");
  const nick = p[2]?.split(": ")[1] ?? "?";
  const detail = p[3] ?? "";
  const specName = detail.split(",")[0].trim();
  // ⚠ SHOWDOWN OMITS THE LEVEL WHEN IT IS 100. The details field is "Hypno", not "Hypno, L100" —
  // `L<n>` only appears for a level that isn't 100. This used to fall back to 1, so every Lv100
  // Pokémon flashed "Lv1" as it was sent out and then snapped to Lv100 on the next update. An
  // absent level means 100; that IS the protocol.
  const lvl = Number(/L(\d+)/.exec(detail)?.[1] ?? "100");
  const hpm = /(\d+)\/(\d+)/.exec(p[4] ?? "");
  const id = (Dex.species.get(specName) as any)?.id ?? specName.toLowerCase();
  return { species: id, name: nick, level: lvl, hp: hpm ? Number(hpm[1]) : 1, maxHp: hpm ? Number(hpm[2]) : 1, status: "", boosts: {} };
}

// Which side's action a step's raw lines represent: the FIRST actor line wins (a move by
// p1 that damages p2 is a "me" beat, even though the -damage names p2). Returns undefined
// for neutral beats (weather/field/effectiveness-only) so the log centres them.
function stepSide(buf: string[]): "me" | "foe" | undefined {
  for (const l of buf) {
    const m = /^\|(?:move|switch|drag|cant|-boost|-unboost|-setboost|-status|-curestatus|-damage|-heal|faint|-ability|-activate|-start|-end|-mega|-primal)\|p([12])(?:a:|:)/.exec(l);
    if (m) return m[1] === "1" ? "me" : "foe";
  }
  return undefined;
}

function parseTurnSteps(rawLines: string[], trainer: Voice, meStart: ActiveState, foeStart: ActiveState): TurnStep[] {
  const lines = collapseSplit(rawLines);
  const steps: TurnStep[] = [];
  let buf: string[] = [];
  let meHp: number | null = null, foeHp: number | null = null;
  // Track who is active on each side as the turn plays, so every step is tagged with
  // the mon that's actually on the field for it (see TurnStep.me/foe).
  let meCur: ActiveState = { ...meStart, boosts: { ...(meStart.boosts ?? {}) } }, foeCur: ActiveState = { ...foeStart, boosts: { ...(foeStart.boosts ?? {}) } };
  const flush = (fx?: { side: "me" | "foe"; dir: "up" | "down" }) => {
    const events = humanize(buf, trainer);
    const side = stepSide(buf); // whose action this beat is (for log attribution)
    // Snapshot each side's identity + CURRENT stat stages for this step (own copies).
    if (events.length || meHp !== null || foeHp !== null) steps.push({ events, meHpAfter: meHp, foeHpAfter: foeHp, me: { ...meCur, boosts: { ...meCur.boosts } }, foe: { ...foeCur, boosts: { ...foeCur.boosts } }, ...(fx ? { fx } : {}), ...(side ? { side } : {}) });
    buf = []; meHp = null; foeHp = null;
  };
  for (const line of lines) {
    // A stat-stage change (-boost/-unboost/-setboost): give it its OWN beat with a sprite
    // FX, so a multi-stat move plays one clean animated line per stat instead of all at
    // once. Silent tweaks (no on-screen effect in the games) are dropped.
    const bo = /^\|(-boost|-unboost|-setboost)\|p([12])a:[^|]+\|([a-z]+)\|(-?\d+)/.exec(line);
    if (bo) {
      if (line.includes("[silent]")) continue;
      flush(); // close whatever preceded it (e.g. the move announce) as its own beat
      buf.push(line);
      const amt = Number(bo[4]);
      // Update the affected side's stat stage so THIS step (and the panel) shows the new value.
      const bs = (bo[2] === "1" ? meCur : foeCur).boosts!;
      const stat = bo[3];
      if (bo[1] === "-setboost") bs[stat] = amt;
      else if (bo[1] === "-unboost") bs[stat] = Math.max(-6, (bs[stat] ?? 0) - amt);
      else bs[stat] = Math.min(6, (bs[stat] ?? 0) + amt);
      if (!bs[stat]) delete bs[stat]; // drop back-to-neutral stats
      const noChange = bo[1] !== "-setboost" && amt === 0; // "won't go any higher/lower!"
      flush(noChange ? undefined : { side: bo[2] === "1" ? "me" : "foe", dir: bo[1] === "-unboost" ? "down" : "up" });
      continue;
    }
    // A switch/drag (voluntary swap, phaze by Whirlwind/Roar, or an AI mid-battle switch):
    // (1) close the current step so the outgoing mon keeps its own events (e.g. its attack
    // before a phaze), (2) swap the active identity, then (3) close AGAIN so the send-out is
    // its OWN beat — the new mon appears and pauses before the turn continues (the foe's move
    // and its damage land as later steps), instead of everything animating at once.
    const sw = /^\|(?:switch|drag)\|p([12])a:/.exec(line);
    if (sw) {
      flush();
      const st = activeFromSwitch(line);
      if (st) { if (sw[1] === "1") meCur = st; else foeCur = st; }
      buf.push(line);
      flush();
      continue;
    }
    // Haze / White Herb / Z-move: wipe stat stages so the panel updates too.
    const cb = /^\|(-clearallboost|-clearboost|-clearnegativeboost)\|(?:p([12])a:)?/.exec(line);
    if (cb) {
      if (cb[1] === "-clearallboost") { meCur.boosts = {}; foeCur.boosts = {}; }
      else if (cb[2]) { const bs = (cb[2] === "1" ? meCur : foeCur).boosts!; for (const k of Object.keys(bs)) if (cb[1] !== "-clearnegativeboost" || bs[k] < 0) delete bs[k]; }
    }
    buf.push(line);
    const m = /^\|(?:-damage|-heal)\|p([12])a:[^|]+\|(\d+)/.exec(line);
    if (m) {
      if (m[1] === "1") { meHp = Number(m[2]); meCur.hp = meHp; } else { foeHp = Number(m[2]); foeCur.hp = foeHp; }
      flush(); // close a step at each HP change so the client animates it
    }
  }
  flush();
  return steps.length ? steps : [{ events: humanize(lines, trainer), meHpAfter: null, foeHpAfter: null, me: { ...meStart }, foe: { ...foeStart } }];
}

// --- protocol -> human messages ---------------------------------------

/** A move's PP for the move buttons. While a Pokémon is locked into a move (Outrage, Thrash, Petal
 *  Dance, a charging turn) the simulator offers that one move with no PP figures, and the button read
 *  "undefined/undefined" (the owner, 2026-12-31): they are taken from the Pokémon's own move then. */
function slotPP(mon: any, m: any): { pp: number; maxPp: number } {
  const s = (mon?.moveSlots ?? []).find((x: any) => x.id === m.id);
  return { pp: m.pp ?? s?.pp ?? 0, maxPp: m.maxpp ?? s?.maxpp ?? 0 };
}

const STATUS_NAME: Record<string, string> = { brn: "was burned", psn: "was poisoned", tox: "was badly poisoned", par: "is paralyzed", slp: "fell asleep", frz: "was frozen solid" };
const STATUS_HURT: Record<string, string> = { brn: "its burn", psn: "poison", tox: "poison", par: "paralysis", frz: "frost" };
const STAT: Record<string, string> = { atk: "Attack", def: "Defense", spa: "Sp. Atk", spd: "Sp. Def", spe: "Speed", accuracy: "accuracy", evasion: "evasion" };
// Stat-stage message with intensity (faithful to the games): +1 rose / +2 sharply /
// +3 or more drastically; -1 fell / -2 harshly / -3 severely. Amount 0 = at the cap.
function boostPhrase(stat: string, amt: number, up: boolean): string {
  const s = STAT[stat] ?? stat;
  if (amt <= 0) return `${s} won't go any ${up ? "higher" : "lower"}!`;
  if (up) return `${s} rose${amt >= 3 ? " drastically" : amt === 2 ? " sharply" : ""}!`;
  return `${s} ${amt >= 3 ? "severely " : amt === 2 ? "harshly " : ""}fell!`;
}
const WEATHER: Record<string, string> = { RainDance: "It started to rain!", SunnyDay: "The sunlight turned harsh!", Sandstorm: "A sandstorm kicked up!", Hail: "It started to hail!" };
/** Who the foe is in the text: a trainer's (true), the World Boss ("worldboss"), or a wild one (false). */
type Voice = boolean | "worldboss";
const identFor = (trainer: Voice) => (s: string) => { const n = s.split(": ")[1] ?? s; return s.startsWith("p2") ? (trainer === "worldboss" ? "The World Boss " + n : trainer ? "The foe's " + n : "The wild " + n) : n; };

// Pull the cause of an event: "[from] ability: X" / "item: X" / a status code.
function causeOf(line: string): { kind: "ability" | "item" | "status"; name: string } | null {
  const ab = line.match(/\[from\] ability: ([^|]+?)(?:\s*\[|$|\|)/); if (ab) return { kind: "ability", name: ab[1].trim() };
  const it = line.match(/\[from\] item: ([^|]+?)(?:\s*\[|$|\|)/); if (it) return { kind: "item", name: it[1].trim() };
  const st = line.match(/\[from\] (brn|psn|tox|par|slp|frz)\b/); if (st) return { kind: "status", name: st[1] };
  return null;
}
// "X's ABILITY!" announcement for -ability / -activate / -start ability lines.
const abilityFrom = (p: string[], line: string): string | null => {
  if (p[1] === "-ability") return p[3] ? p[3].split("|")[0] : null;
  const m = (p[3] || "").match(/^ability:\s*(.+)/); // -activate / -start "ability: X"
  return m ? m[1] : (causeOf(line)?.kind === "ability" ? causeOf(line)!.name : null);
};

function humanize(lines: string[], trainer: Voice = false): string[] {
  const ident = identFor(trainer);
  const out: string[] = [];
  for (const line of lines) {
    const p = line.split("|"); const tag = p[1];
    switch (tag) {
      case "move": out.push(`${ident(p[2])} used ${p[3]}!`); break;
      case "-crit": out.push("A critical hit!"); break;
      case "-supereffective": out.push("It's super effective!"); break;
      case "-resisted": out.push("It's not very effective…"); break;
      case "-immune": { const c = causeOf(line); out.push(c?.kind === "ability" ? `${ident(p[2])} is unaffected thanks to ${c.name}!` : `${ident(p[2])} is unaffected!`); break; }
      case "-miss": out.push(`${ident(p[2] || p[3])}'s attack missed!`); break;
      case "-fail": out.push("But it failed!"); break;
      // An ability blocked the move (Soundproof, Bulletproof, Damp, Dazzling…).
      case "-block": { const ab = (p[3] || "").match(/ability:\s*(.+)/); out.push(ab ? `${ident(p[2])}'s ${ab[1]} blocks it!` : "It was blocked!"); break; }
      case "-status": { const c = causeOf(line); out.push(c?.kind === "ability" ? `${ident(p[2])} ${STATUS_NAME[p[3]] ?? "was afflicted"} by ${c.name}!` : `${ident(p[2])} ${STATUS_NAME[p[3]] ?? "was afflicted"}!`); break; }
      // Indirect damage only (ability like Rough Skin/Aftermath, item like Rocky Helmet/
      // Life Orb, or a status). Plain attack damage has no [from] and just animates.
      case "-damage": { const c = causeOf(line); if (line.includes("[from] confusion")) out.push("It hurt itself in its confusion!"); else if (c?.kind === "status") out.push(`${ident(p[2])} was hurt by ${STATUS_HURT[c.name] ?? "its status"}!`); else if (c) out.push(`${ident(p[2])} was hurt by ${c.kind === "item" ? "the " : ""}${c.name}!`); break; }
      case "-heal": { const c = causeOf(line); if (c?.kind === "ability") out.push(`${ident(p[2])} restored HP with its ${c.name}!`); else if (c?.kind === "item") out.push(`${ident(p[2])} restored a little HP using its ${c.name}!`); else out.push(`${ident(p[2])} restored HP.`); break; }
      case "-boost": out.push(`${ident(p[2])}'s ${boostPhrase(p[3], Number(p[4]), true)}`); break;
      case "-unboost": out.push(`${ident(p[2])}'s ${boostPhrase(p[3], Number(p[4]), false)}`); break;
      case "-setboost": out.push(`${ident(p[2])} maximized its ${STAT[p[3]] ?? p[3]}!`); break; // Belly Drum
      case "-clearboost": case "-clearallboost": out.push("All stat changes were eliminated!"); break; // Haze
      case "-clearnegativeboost": out.push(`${ident(p[2])}'s lowered stats were reset!`); break; // White Herb / Z-move
      case "-invertboost": out.push(`${ident(p[2])}'s stat changes were inverted!`); break; // Topsy-Turvy
      // Weather (incl. from Drizzle/Drought/Sand Stream/Snow Warning). Skip per-turn upkeep.
      case "-weather": if (p[2] && p[2] !== "none" && !line.includes("[upkeep]")) out.push(WEATHER[p[2]] ?? `${p[2]}!`); break;
      // Terrains from abilities (Electric/Psychic/Grassy/Misty Surge).
      case "-fieldstart": { const f = (p[2] || "").replace(/^move:\s*/, ""); if (f) out.push(`${f} set in!`); break; }
      // Ability announces itself (Intimidate, Drizzle, Trace, Mold Breaker, Download…).
      case "-ability": { const a = abilityFrom(p, line); if (a) out.push(`${ident(p[2])}'s ${a}!`); break; }
      // Ability activates mid-turn (Sturdy, Cursed Body, Flash Fire start, Anger Point…).
      // Confusion had no lines at all, so Outrage seemed not to confuse (the owner, 2026-12-31).
      case "-activate": case "-start": {
        if (p[3] === "confusion") { out.push(tag === "-activate" ? `${ident(p[2])} is confused!` : line.includes("[fatigue]") ? `${ident(p[2])} became confused due to fatigue!` : `${ident(p[2])} became confused!`); break; }
        const a = abilityFrom(p, line); if (a) out.push(`${ident(p[2])}'s ${a}!`); break;
      }
      case "-end": if (p[3] === "confusion") out.push(`${ident(p[2])} snapped out of its confusion!`); break;
      case "-mega": { const mn = (Dex.species.get(p[3]) as any)?.name ?? "its Mega form"; out.push(`${ident(p[2])} Mega Evolved into ${mn}!`); break; }
      case "-primal": out.push(`${ident(p[2])} reverted to its Primal form!`); break;
      case "faint": out.push(`${ident(p[2])} fainted!`); break;
      // Why a Pokémon couldn't act (paralysis / freeze / sleep / flinch).
      case "cant": {
        const who = ident(p[2]), r = p[3];
        if (r === "par") out.push(`${who} is paralyzed! It can't move!`);
        else if (r === "frz") out.push(`${who} is frozen solid!`);
        else if (r === "slp") out.push(`${who} is fast asleep.`);
        else if (r === "flinch") out.push(`${who} flinched and couldn't move!`);
        else out.push(`${who} can't move!`);
        break;
      }
      // Status cured (thawed/woke/healed) by nature, a berry, or a move.
      case "-curestatus": {
        const who = ident(p[2]), s = p[3];
        if (s === "frz") out.push(`${who} thawed out!`);
        else if (s === "slp") out.push(`${who} woke up!`);
        else if (s === "brn") out.push(`${who}'s burn was healed!`);
        else if (s === "par") out.push(`${who} was cured of paralysis!`);
        else if (s === "psn" || s === "tox") out.push(`${who} was cured of its poisoning!`);
        else out.push(`${who} was cured of its status!`);
        break;
      }
      case "switch": case "drag": { const nm = p[2]?.split(": ")[1] ?? "?"; out.push(p[2]?.startsWith("p2") ? (trainer === "worldboss" ? `The World Boss ${nm} appeared!` : trainer ? `The foe sent out ${nm}!` : `The wild ${nm} appeared!`) : `Go! ${nm}!`); break; }
    }
  }
  return out.filter((m, i) => m !== out[i - 1]); // drop consecutive duplicates
}

/** Moves an Extremely Rare or Legendary wild does not get: the ones that take it out of the fight
 *  before the player has had their chance at it, by leaving (Teleport, and Roar and Whirlwind,
 *  which end a wild battle in the main games) or by knocking itself out. */
export const RARE_WILD_BANNED_MOVES = new Set([
  "teleport", "roar", "whirlwind",
  "selfdestruct", "explosion", "mistyexplosion", "memento", "perishsong", "healingwish", "lunardance", "finalgambit",
]);
/** ...and any move that hurts its own user: recoil (Double-Edge, Brave Bird), a crash on a miss
 *  (High Jump Kick), or a cost in HP for attacking (Mind Blown, Steel Beam). At 1 HP, which is
 *  where a player wants a rare wild, one of these would faint it. Read from the sim's own data. */
export function rareWildBanned(moveId: string): boolean {
  const id = String(moveId).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (RARE_WILD_BANNED_MOVES.has(id)) return true;
  const m: any = Dex.moves.get(id);
  return !!m?.exists && !!(m.recoil || m.hasCrashDamage || m.mindBlownRecoil || m.selfdestruct);
}

/** A rare wild's moves with the banned ones taken out, each replaced by the latest level-up move
 *  it would otherwise know (so it still has four where the species has four to give). */
export function rareWildMoves(species: string, level: number, moves: InMove[]): InMove[] {
  return swapMoves(species, level, moves, rareWildBanned);
}
/** Moves no wild Pokemon has at all. */
export const WILD_BANNED_MOVES = new Set(["explosion", "selfdestruct", "finalgambit", "mistyexplosion"]);
/** A World Boss's own moves that would heal it, spend its HP by the share (a Substitute on a
 *  13,000,000 HP body costs 3,250,000) or knock it out: never in its set. Healing moves are left out
 *  by their flag as well. */
export const WB_FOE_OFF = new Set(["rest", "painsplit", "wish", "healingwish", "lunardance", "memento", "perishsong", "destinybond",
  "curse", "substitute", "bellydrum", "mindblown", "steelbeam", "explosion", "selfdestruct", "finalgambit", "mistyexplosion", "teleport"]);
/** The Divine moves (ours: the Game Guide only says "a small chance"): the chance after each of the
 *  player's turns, and how hard Judgement (every Pokémon) and Punishment (the active) hit. */
export const WB_DIVINE_CHANCE = 0.1;
export const WB_JUDGEMENT_SHARE = 0.2;
export const WB_PUNISHMENT_SHARE = 0.25;
/** `moves` with the ones `banned` says no to taken out, each replaced by the latest other level-up move. */
export function swapMoves(species: string, level: number, moves: InMove[], banned: (moveId: string) => boolean): InMove[] {
  const id = (s: string) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
  const kept = moves.filter((m) => !banned(id(m.id)));
  if (kept.length === moves.length) return moves;
  const known = new Set(kept.map((m) => id(m.id)));
  let learnset: Record<string, string[]> = {};
  try { learnset = ((Dex.species as any).getLearnsetData?.(id(species)) as any)?.learnset ?? {}; } catch { /* none */ }
  const spare: { id: string; lvl: number }[] = [];
  for (const moveId of Object.keys(learnset)) {
    if (known.has(moveId) || banned(moveId) || WILD_BANNED_MOVES.has(moveId)) continue;
    for (const how of learnset[moveId] ?? []) {
      const m = /^\d+L(\d+)$/.exec(how);
      if (m && +m[1] <= level) { spare.push({ id: moveId, lvl: +m[1] }); break; }
    }
  }
  spare.sort((a, b) => b.lvl - a.lvl);
  for (const s of spare) {
    if (kept.length >= moves.length) break;
    const pp = Dex.moves.get(s.id).pp || 5;
    kept.push({ id: s.id, pp, maxPp: pp });
  }
  if (!kept.length) kept.push({ id: "tackle", pp: 35, maxPp: 35 }); // never leave a Pokemon moveless
  return kept;
}

/** Abilities that do nothing on a wild Pokemon. */
/** The original's guide: "Sturdy has been disabled for wild Pokémon / Intimidate has been disabled for
 *  wild Pokémon / Innards Out ability has been disabled for wild Pokémon". */
export const WILD_OFF_ABILITIES = new Set(["Sturdy", "Intimidate", "Innards Out"]);

/** An Elite wild is this much harder to catch than its species. */
export const ELITE_CATCH = 0.5;

/** What a roll in [0,1) against catch chance `p` comes to. Split out so it can be tested. */
export function catchOutcome(p: number, roll: number): { caught: boolean; shakes: number } {
  if (roll < p) return { caught: true, shakes: 3 };
  const miss = p >= 1 ? 1 : (roll - p) / (1 - p); // 0 = only just missed, 1 = nowhere near
  return { caught: false, shakes: miss < 1 / 3 ? 2 : miss < 2 / 3 ? 1 : 0 };
}

// --- player against player ------------------------------------------------------------------
//
// The Battle Queue's battle (shared pvp.ts, server pvp.ts). Two human sides, so nothing here
// chooses for anyone: each side's choice goes to the sim, and the sim resolves the moment the
// last choice it was waiting for comes in. A side with nothing to choose (the other is picking
// a replacement, or switching out of U-turn) is simply not waited for.
//
// Each player is shown the battle from their own side: the same protocol lines, with p1 and p2
// swapped for the second player, through the same step parser the single-player battle uses.

const swapSides = (line: string) => line.replace(/\bp([12])(a?):/g, (_m, n: string, a: string) => `p${n === "1" ? "2" : "1"}${a}:`);

export interface PvpTurn { steps: [TurnStep[], TurnStep[]] }

export class PvpBattle {
  private battle: Battle;
  private logIdx = 0;
  private chosen: [boolean, boolean] = [false, false];
  private start: [ActiveState, ActiveState];
  private readonly shiny: [Map<string, boolean>, Map<string, boolean>] = [new Map(), new Map()];
  /** Costume forms ("halloween"), by species: only the sprite changes, for both players. */
  private readonly forms: [Map<string, string>, Map<string, string>] = [new Map(), new Map()];
  private readonly _opening: string[];

  /** `rules`: extra simulator rules for this match (the clauses of tournaments and Clan Wars). */
  constructor(teams: [InMon[], InMon[]], rules: string[] = []) {
    this.battle = new Battle({ formatid: ("gen7customgame" + (rules.length ? "@@@" + rules.join(",") : "")) as any });
    this.battle.setPlayer("p1", { name: "1", team: teams[0].map(toSet) as any });
    this.battle.setPlayer("p2", { name: "2", team: teams[1].map(toSet) as any });
    for (const i of [0, 1] as const) {
      (this.side(i).pokemon as any[]).forEach((p: any, n: number) => { p.pnPid = n; });
      for (const m of teams[i]) this.shiny[i].set(String(m.species).toLowerCase(), !!m.shiny);
      for (const m of teams[i]) if (m.form) this.forms[i].set(String(m.species).toLowerCase(), m.form);
      this.battle.choose(i ? "p2" : "p1", "team " + teams[i].map((_, n) => n + 1).join(""));
    }
    this._opening = this.battle.log.slice();
    this.logIdx = this.battle.log.length;
    this.start = [this.active(0), this.active(1)];
  }

  private side(i: number) { return this.battle.sides[i]; }
  /** The party slots of seat `i` whose Focus Sash was used up in this match. */
  sashesUsed(i: number): number[] {
    return (this.side(i).pokemon as any[]).filter(usedSash).map((p) => p.pnPid as number);
  }
  private formOf(i: number, species: string): string | undefined {
    const own = this.forms[i];
    if (!own.size) return undefined;
    if (own.has(species)) return own.get(species);
    return own.get(String((Dex.species.get(species) as any)?.baseSpecies ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")); // a Mega
  }
  private isShiny(i: number, species: string): boolean {
    const own = this.shiny[i];
    if (own.has(species)) return !!own.get(species);
    const base = String((Dex.species.get(species) as any)?.baseSpecies ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""); // a Mega
    return !!own.get(base);
  }
  private active(i: number): ActiveState {
    const a: any = this.side(i).active[0];
    const boosts: Record<string, number> = {};
    for (const k of ["atk", "def", "spa", "spd", "spe", "accuracy", "evasion"]) if (a?.boosts?.[k]) boosts[k] = a.boosts[k];
    const species = a?.species?.id ?? "";
    return { species, name: a?.name ?? "?", level: a?.level ?? 1, hp: a?.hp ?? 0, maxHp: a?.maxhp ?? 1, status: a?.status ?? "", boosts, shiny: this.isShiny(i, species), form: this.formOf(i, species) };
  }

  ended(): boolean { return !!this.battle.ended; }
  /** Who won: 0 or 1, or null while it is still going (or for a tie). */
  winner(): 0 | 1 | null {
    if (!this.battle.ended) return null;
    return this.battle.winner === "1" ? 0 : this.battle.winner === "2" ? 1 : null;
  }
  turns(): number { return this.battle.turn | 0; }

  /** Is this side being waited for? */
  owes(i: number): boolean {
    if (this.battle.ended) return false;
    const req: any = this.side(i).activeRequest;
    return !!req && !req.wait && !this.chosen[i];
  }
  private mustSwitch(i: number): boolean { return !!(this.side(i).activeRequest as any)?.forceSwitch?.[0]; }

  /** The send-out lines (Intimidate, weather...) as side `i` reads them. */
  opening(i: number): string[] {
    const keep = new Set(["-ability", "-activate", "-start", "-weather", "-fieldstart", "-boost", "-unboost", "-immune"]);
    const lines = collapseSplit(this._opening).filter((l) => keep.has(l.split("|")[1]));
    return humanize(i ? lines.map(swapSides) : lines, true);
  }

  snapshot(i: number): Snapshot {
    const o = 1 - i;
    const req: any = this.side(i).activeRequest;
    const myMoves: MoveOption[] = (req?.active?.[0]?.moves ?? []).map((m: any, n: number) => ({
      slot: n + 1, id: m.id, name: m.move, type: (Dex.moves.get(m.id) as any)?.type ?? "Normal",
      ...slotPP(this.side(i).active[0], m), disabled: !!m.disabled || (m.pp ?? 1) <= 0,
    }));
    const myParty: PartyEntry[] = this.side(i).pokemon.map((p: any, n: number) => ({
      index: n, pid: p.pnPid, species: p.species.id, name: p.name, level: p.level, hp: p.hp, maxHp: p.maxhp, fainted: p.fainted, active: p.isActive, status: p.status ?? "",
    }));
    const foeParty = this.side(o).pokemon.map((p: any) => ({ fainted: !!p.fainted }));
    const w = this.winner();
    return {
      me: this.active(i), foe: this.active(o), myMoves, myParty, foeParty,
      needSwitch: !this.battle.ended && this.mustSwitch(i) && !this.chosen[i],
      result: w === null ? null : w === i ? "win" : "lose",
      canMega: !!req?.active?.[0]?.canMegaEvo,
      wait: !this.battle.ended && !this.owes(i),
    };
  }

  /** Side `i` chooses. `ok` false: not its turn to choose, or not a choice the sim accepts (nothing
   *  changes). `turn` is there when that choice was the last one waited for: what happened, as
   *  each side sees it. */
  choose(i: 0 | 1, kind: "move" | "switch", arg: number, mega = false): { ok: boolean; turn?: PvpTurn } {
    if (!this.owes(i)) return { ok: false };
    const must = this.mustSwitch(i);
    if (kind === "move" && must) return { ok: false };
    const n = arg | 0;
    if (kind === "switch") {
      const t: any = this.side(i).pokemon[n];
      if (!t || t.fainted || t.isActive) return { ok: false };
    } else if (n < 1 || n > 4) return { ok: false };
    let ok = false;
    try { ok = !!this.battle.choose(i ? "p2" : "p1", kind === "switch" ? "switch " + (n + 1) : "move " + n + (mega ? " mega" : "")); } catch { ok = false; }
    if (!ok) return { ok: false };
    this.chosen[i] = true;
    if (this.battle.log.length === this.logIdx) return { ok: true }; // still waiting for the other side
    const lines = this.battle.log.slice(this.logIdx);
    this.logIdx = this.battle.log.length;
    this.chosen = [false, false];
    const [a, b] = this.start;
    const steps: [TurnStep[], TurnStep[]] = [
      parseTurnSteps(lines, true, a, b),
      parseTurnSteps(lines.map(swapSides), true, b, a),
    ];
    for (const i2 of [0, 1] as const) for (const st of steps[i2]) {
      if (st.me) { st.me.shiny = this.isShiny(i2, st.me.species); st.me.form = this.formOf(i2, st.me.species); }
      if (st.foe) { st.foe.shiny = this.isShiny(1 - i2, st.foe.species); st.foe.form = this.formOf(1 - i2, st.foe.species); }
    }
    this.start = [this.active(0), this.active(1)];
    return { ok: true, turn: { steps } };
  }
}

// --- Doubles and triples (shared pvp.ts MULTI_BATTLES_OPEN; the matches run in multi.ts) --------
// Two players, two or three Pokémon a side at once. The same simulator and the same teams as a
// single match; what differs is that a side answers for every one of its Pokémon on the field,
// and that some moves are aimed. What happened in a turn is given as lines of text and as steps
// (MultiStep: the field after each beat and what to animate), each as that side sees it.
const swapAllSides = (line: string) => line.replace(/\bp([12])([abc]?):/g, (_m, n: string, a: string) => `p${n === "1" ? "2" : "1"}${a}:`);
/** The kinds of target a player has to pick for. */
const AIMED = new Set(["normal", "any", "adjacentFoe", "adjacentAlly", "adjacentAllyOrSelf"]);

export class MultiBattle {
  private battle: Battle;
  private logIdx = 0;
  private chosen: [boolean, boolean] = [false, false];
  private readonly shiny: [Map<string, boolean>, Map<string, boolean>] = [new Map(), new Map()];
  private readonly forms: [Map<string, string>, Map<string, string>] = [new Map(), new Map()];
  readonly size: MultiSize;
  /** The field as the players have last been shown it (the starting point of the next steps). */
  private shown: [(MultiActive | null)[], (MultiActive | null)[]] = [[], []];

  constructor(teams: [InMon[], InMon[]], size: MultiSize) {
    this.size = size;
    // Gen 7 has no triples format of its own in the simulator: the custom game, with its kind of battle set.
    const base: any = Dex.formats.get("gen7customgame");
    const format = Object.assign(Object.create(Object.getPrototypeOf(base)), base, { gameType: size === 3 ? "triples" : "doubles" });
    this.battle = new Battle({ formatid: "gen7customgame" as any, format } as any);
    this.battle.setPlayer("p1", { name: "1", team: teams[0].map(toSet) as any });
    this.battle.setPlayer("p2", { name: "2", team: teams[1].map(toSet) as any });
    for (const i of [0, 1] as const) {
      for (const m of teams[i]) { this.shiny[i].set(String(m.species).toLowerCase(), !!m.shiny); if (m.form) this.forms[i].set(String(m.species).toLowerCase(), m.form); }
      this.battle.choose(i ? "p2" : "p1", "team " + teams[i].map((_, n) => n + 1).join(""));
    }
    this.logIdx = this.battle.log.length;
    this.shown = [this.field(0), this.field(1)];
  }

  private side(i: number) { return this.battle.sides[i]; }
  private look<T>(own: Map<string, T>, species: string): T | undefined {
    if (own.has(species)) return own.get(species);
    return own.get(String((Dex.species.get(species) as any)?.baseSpecies ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")); // a Mega
  }
  private field(i: number): (MultiActive | null)[] {
    return Array.from({ length: this.size }, (_, k) => {
      const a: any = this.side(i).active[k];
      if (!a || a.fainted) return null;
      const species = a.species?.id ?? "";
      const boosts: Record<string, number> = {};
      for (const [k, v] of Object.entries((a.boosts ?? {}) as Record<string, number>)) if (v) boosts[k] = v;
      return { species, name: a.name ?? "?", level: a.level ?? 1, hp: a.hp ?? 0, maxHp: a.maxhp ?? 1, status: a.status ?? "", shiny: !!this.look(this.shiny[i], species), form: this.look(this.forms[i], species), boosts };
    });
  }

  /** A turn's protocol lines as steps, for each side: a new step at every move, HP change, stat
   *  change, faint and switch, each with the field as it stands after it and what to animate. */
  private stepsOf(lines: string[]): [MultiStep[], MultiStep[]] {
    type Field = [(MultiActive | null)[], (MultiActive | null)[]];
    type RawFx = { kind: MultiFx["kind"]; side: 0 | 1; slot: number };
    const copy = (f: Field): Field => f.map((s) => s.map((m) => (m ? { ...m, boosts: { ...(m.boosts ?? {}) } } : null))) as Field;
    const cur = copy(this.shown);
    const raw: { buf: string[]; fx: RawFx[]; fields: Field }[] = [];
    let buf: string[] = [], fx: RawFx[] = [];
    const flush = () => { if (buf.length || fx.length) raw.push({ buf, fx, fields: copy(cur) }); buf = []; fx = []; };
    const at = (ident: string | undefined): [0 | 1, number] | null => {
      const m = /^p([12])([abc]):/.exec(ident ?? "");
      return m && "abc".indexOf(m[2]) < this.size ? [m[1] === "1" ? 0 : 1, "abc".indexOf(m[2])] : null;
    };
    const condition = (s: string | undefined) => {
      const m = /^(\d+)(?:\/(\d+))?(?:\s+([a-z]+))?/.exec(s ?? "");
      return m ? { hp: Number(m[1]), maxHp: m[2] ? Number(m[2]) : undefined, status: m[3] && m[3] !== "fnt" ? m[3] : m[3] === "fnt" ? undefined : "" } : null;
    };
    for (const line of lines) {
      const p = line.split("|"), tag = p[1], w = at(p[2]);
      const mon = w ? cur[w[0]][w[1]] : null;
      if ((tag === "switch" || tag === "drag" || tag === "replace") && w) {
        flush();
        const st = activeFromSwitch(line);
        if (st) {
          const c = condition(p[4]);
          cur[w[0]][w[1]] = { species: st.species, name: st.name, level: st.level, hp: st.hp, maxHp: st.maxHp, status: c?.status ?? "", shiny: !!this.look(this.shiny[w[0]], st.species), form: this.look(this.forms[w[0]], st.species), boosts: {} };
        }
        buf.push(line); fx.push({ kind: "enter", side: w[0], slot: w[1] });
        flush();
        continue;
      }
      if (tag === "move") { flush(); buf.push(line); if (w) fx.push({ kind: "move", side: w[0], slot: w[1] }); continue; }
      if (tag === "-damage" || tag === "-heal" || tag === "-sethp") {
        buf.push(line);
        const c = condition(p[3]);
        if (mon && w && c) {
          const was = mon.hp;
          mon.hp = c.hp;
          if (c.maxHp) mon.maxHp = c.maxHp;
          if (c.status !== undefined) mon.status = c.status;
          if (c.hp !== was) fx.push({ kind: c.hp < was ? "hit" : "heal", side: w[0], slot: w[1] });
        }
        flush();
        continue;
      }
      if (tag === "faint") {
        flush();
        buf.push(line);
        if (w) { fx.push({ kind: "faint", side: w[0], slot: w[1] }); cur[w[0]][w[1]] = null; }
        flush();
        continue;
      }
      if (tag === "-boost" || tag === "-unboost" || tag === "-setboost") {
        if (line.includes("[silent]")) continue;
        flush();
        buf.push(line);
        const amt = Number(p[4]) || 0, stat = p[3];
        if (mon && w) {
          const bs = (mon.boosts ??= {});
          if (tag === "-setboost") bs[stat] = amt;
          else if (tag === "-unboost") bs[stat] = Math.max(-6, (bs[stat] ?? 0) - amt);
          else bs[stat] = Math.min(6, (bs[stat] ?? 0) + amt);
          if (!bs[stat]) delete bs[stat];
          if (tag === "-setboost" || amt !== 0) fx.push({ kind: tag === "-unboost" ? "down" : "up", side: w[0], slot: w[1] });
        }
        flush();
        continue;
      }
      if (tag === "swap" && w) { // Ally Switch, or stepping to the middle of a triple battle
        const to = Number(p[3]);
        if (Number.isInteger(to) && to >= 0 && to < this.size && to !== w[1]) {
          flush();
          const row = cur[w[0]];
          [row[w[1]], row[to]] = [row[to], row[w[1]]];
          buf.push(line);
          flush();
          continue;
        }
      }
      if (tag === "-status" && mon) mon.status = p[3] ?? "";
      else if (tag === "-curestatus" && mon) mon.status = "";
      else if (tag === "-clearallboost") { for (const s of cur) for (const m of s) if (m) m.boosts = {}; }
      else if (tag === "-clearboost" && mon) mon.boosts = {};
      else if (tag === "-clearnegativeboost" && mon) { for (const k of Object.keys(mon.boosts ?? {})) if (mon.boosts![k] < 0) delete mon.boosts![k]; }
      else if ((tag === "detailschange" || tag === "-formechange") && mon) {
        const sp: any = Dex.species.get(String(p[3] ?? "").split(",")[0].trim());
        if (sp?.exists) mon.species = sp.id;
      }
      buf.push(line);
    }
    flush();
    this.shown = [this.field(0), this.field(1)];
    const actor = (b: string[]): 0 | 1 | null => {
      for (const l of b) { const m = /^\|[^|]+\|p([12])[abc]?:/.exec(l); if (m) return m[1] === "1" ? 0 : 1; }
      return null;
    };
    const forSide = (i: 0 | 1): MultiStep[] => raw.map((r) => {
      const a = actor(r.buf);
      return {
        events: humanize(i ? r.buf.map(swapAllSides) : r.buf, true),
        ...(a === null ? {} : { side: a === i ? "me" as const : "foe" as const }),
        me: r.fields[i], foe: r.fields[1 - i],
        fx: r.fx.map((f) => ({ kind: f.kind, who: f.side === i ? "me" as const : "foe" as const, slot: f.slot })),
      };
    }).filter((s) => s.events.length || s.fx.length);
    return [forSide(0), forSide(1)];
  }

  ended(): boolean { return !!this.battle.ended; }
  winner(): 0 | 1 | null {
    if (!this.battle.ended) return null;
    return this.battle.winner === "1" ? 0 : this.battle.winner === "2" ? 1 : null;
  }
  turns(): number { return this.battle.turn | 0; }

  /** What side `i` must choose now, in the order the simulator wants it. */
  asks(i: number): MultiAsk[] {
    if (this.battle.ended || this.chosen[i]) return [];
    const req: any = this.side(i).activeRequest;
    if (!req || req.wait) return [];
    if (req.forceSwitch) {
      // as many replacements as there are Pokémon left to send; a slot beyond that stays empty
      let bench = (this.side(i).pokemon as any[]).filter((p) => !p.isActive && !p.fainted).length;
      const out: MultiAsk[] = [];
      (req.forceSwitch as boolean[]).forEach((f, slot) => { if (f && bench > 0) { bench--; out.push({ slot, kind: "switch", moves: [], canMega: false, trapped: false }); } });
      return out;
    }
    const out: MultiAsk[] = [];
    ((req.active ?? []) as any[]).forEach((a, slot) => {
      const p: any = this.side(i).active[slot];
      if (!p || p.fainted) return;
      out.push({
        slot, kind: "move", canMega: !!a.canMegaEvo, trapped: !!a.trapped,
        moves: ((a.moves ?? []) as any[]).map((m, n) => ({
          slot: n + 1, id: m.id, name: m.move, type: (Dex.moves.get(m.id) as any)?.type ?? "Normal", ...slotPP(p, m),
          disabled: !!m.disabled || (m.pp ?? 1) <= 0, target: String(m.target ?? "normal"), aim: AIMED.has(String(m.target ?? "normal")),
        })),
      });
    });
    return out;
  }
  owes(i: number): boolean { return this.asks(i).length > 0; }

  snapshot(i: number): MultiSnapshot {
    const w = this.winner();
    return {
      size: this.size, turn: this.turns(), me: this.field(i), foe: this.field(1 - i),
      myParty: (this.side(i).pokemon as any[]).map((p, n) => ({ index: n, species: p.species.id, name: p.name, level: p.level, hp: p.hp, maxHp: p.maxhp, fainted: !!p.fainted, active: !!p.isActive, status: p.status ?? "" })),
      foeParty: (this.side(1 - i).pokemon as any[]).map((p) => ({ fainted: !!p.fainted })),
      ask: this.asks(i),
      result: !this.battle.ended ? null : w === null ? "draw" : w === i ? "win" : "lose",
    };
  }

  /** Side `i` answers everything it was asked, at once. `ok` false: not asked, or not an answer the
   *  simulator accepts (nothing changes). `events`, when that answer was the last one waited for:
   *  what happened, as each side reads it. */
  choose(i: 0 | 1, choices: MultiChoice[]): { ok: boolean; events?: [string[], string[]]; steps?: [MultiStep[], MultiStep[]] } {
    const asks = this.asks(i);
    if (!asks.length || !Array.isArray(choices) || choices.length !== asks.length) return { ok: false };
    const req: any = this.side(i).activeRequest;
    const parts: string[] = [];
    const sent = new Set<number>();
    let mega = false;
    const sw = (to: unknown): string | null => {
      const n = Number(to) | 0, t: any = this.side(i).pokemon[n];
      if (!t || t.fainted || t.isActive || sent.has(n)) return null;
      sent.add(n);
      return "switch " + (n + 1);
    };
    if (req.forceSwitch) {
      let k = 0;
      for (const [slot, f] of (req.forceSwitch as boolean[]).entries()) {
        if (!f) continue; // the simulator passes for a slot that needs nobody
        const ask = asks[k]?.slot === slot ? asks[k] : null;
        if (!ask) { parts.push("pass"); continue; } // nobody left to send in
        const c = choices[k++];
        const s = c?.kind === "switch" ? sw(c.to) : null;
        if (!s) return { ok: false };
        parts.push(s);
      }
    } else {
      for (const [k, ask] of asks.entries()) {
        const c = choices[k];
        if (c?.kind === "switch") {
          const s = ask.trapped ? null : sw(c.to);
          if (!s) return { ok: false };
          parts.push(s);
        } else if (c?.kind === "move") {
          const mv = ask.moves[(Number(c.move) | 0) - 1];
          if (!mv || mv.disabled) return { ok: false };
          const t = Number(c.target) | 0;
          if (mv.aim && (!t || Math.abs(t) > this.size)) return { ok: false };
          const wantsMega = !!c.mega && ask.canMega && !mega;
          if (wantsMega) mega = true;
          parts.push("move " + mv.slot + (mv.aim ? " " + t : "") + (wantsMega ? " mega" : ""));
        } else return { ok: false };
      }
    }
    let ok = false;
    try { ok = !!this.battle.choose(i ? "p2" : "p1", parts.join(", ")); } catch { ok = false; }
    if (!ok) return { ok: false };
    this.chosen[i] = true;
    if (this.battle.log.length === this.logIdx) return { ok: true }; // still waiting for the other side
    const lines = collapseSplit(this.battle.log.slice(this.logIdx));
    this.logIdx = this.battle.log.length;
    this.chosen = [false, false];
    return { ok: true, events: [humanize(lines, true), humanize(lines.map(swapAllSides), true)], steps: this.stepsOf(lines) };
  }
}
