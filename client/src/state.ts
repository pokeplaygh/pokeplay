// Local player RPG state: party, inventory, and movement abilities.
// (In-memory for now; persistence comes with the accounts milestone.)
import { X2_MULT, type X2State } from "@pn/shared";
import { species, realStat } from "./pokedata";
import { itemDef } from "./items";
import { HAPPINESS_LEGACY, BOSS_RETRY_MS, E4_ROOMS, DEX_GATE_MAX } from "@pn/shared";
import type { Appearance, RGB } from "./paperdoll";
import { emptyAltars, altarMult, ALTAR_KINDS, type Altars, type AltarKind } from "./altar";

export interface MoveSlot {
  id: string;
  pp: number;
  maxPp: number;
}

// A type alias (not an interface) so Stats stays assignable to Record<string, number>.
export type Stats = { hp: number; atk: number; def: number; spa: number; spd: number; spe: number; };
export type StatKey = keyof Stats;

export interface OwnedPokemon {
  uid?: string; // stable per-Pokémon id (server-assigned, 3f) — for intent referencing
  species: string; // lowercase dex key, e.g. "charmander"
  name: string; // display name
  level: number;
  exp: number;
  hp: number;
  maxHp: number;
  shiny: boolean;
  moves: MoveSlot[];
  ivs?: Stats; // 0-31 per stat, rolled at creation
  evs?: Stats; // 0-252 per stat (max 510 total), gained in battle
  nature?: string;
  ability?: string; // the specific ability this Pokémon has (one of its species' slots)
  bank?: string[];  // the Move Bank: moves it knew and was made to forget (free to put back; see keepInBank)
  status?: string; // persistent non-volatile status: "brn"|"psn"|"tox"|"par"|"slp"|"frz" (or "" / undefined)
  happiness?: number;
  heldItem?: string; // name of the held item, if any
  catcher?: string;
  form?: string; // a costume form ("halloween"): sprite only, see monsprite.ts
}

export const NATURES = ["Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax",
  "Timid", "Hasty", "Serious", "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash",
  "Calm", "Gentle", "Sassy", "Careful", "Quirky"];
export function rollNature(): string { return NATURES[Math.floor(Math.random() * NATURES.length)]; }

/** Pick one of the species' abilities at random — its normal slots (0/1) AND its
 *  Hidden Ability ("H"), all equally likely, so hidden abilities can be obtained too. */
export function rollAbility(speciesKey: string): string | undefined {
  const ab = (species(speciesKey) as any)?.abilities;
  if (!ab) return undefined;
  const slots = [...new Set([ab["0"], ab["1"], ab["H"]].filter(Boolean) as string[])];
  return slots.length ? slots[Math.floor(Math.random() * slots.length)] : undefined;
}

// Nature → the stat it raises (×1.1) and the one it lowers (×0.9). The 5 neutral
// natures (Hardy/Docile/Serious/Bashful/Quirky) are absent → no change. Matches
// the original game's natures.json. Nature never affects HP.
const NATURE_MODS: Record<string, { plus: StatKey; minus: StatKey }> = {
  Lonely: { plus: "atk", minus: "def" }, Brave: { plus: "atk", minus: "spe" },
  Adamant: { plus: "atk", minus: "spa" }, Naughty: { plus: "atk", minus: "spd" },
  Bold: { plus: "def", minus: "atk" }, Relaxed: { plus: "def", minus: "spe" },
  Impish: { plus: "def", minus: "spa" }, Lax: { plus: "def", minus: "spd" },
  Timid: { plus: "spe", minus: "atk" }, Hasty: { plus: "spe", minus: "def" },
  Jolly: { plus: "spe", minus: "spa" }, Naive: { plus: "spe", minus: "spd" },
  Modest: { plus: "spa", minus: "atk" }, Mild: { plus: "spa", minus: "def" },
  Quiet: { plus: "spa", minus: "spe" }, Rash: { plus: "spa", minus: "spd" },
  Calm: { plus: "spd", minus: "atk" }, Gentle: { plus: "spd", minus: "def" },
  Sassy: { plus: "spd", minus: "spe" }, Careful: { plus: "spd", minus: "spa" },
};
/** Nature multiplier for a stat: 1.1 (raised), 0.9 (lowered), or 1 (neutral/HP). */
export function natureMult(nature: string | undefined, stat: StatKey): number {
  const m = nature ? NATURE_MODS[nature] : undefined;
  if (!m) return 1;
  if (m.plus === stat) return 1.1;
  if (m.minus === stat) return 0.9;
  return 1;
}

/** Random Individual Values (0-31 each), like a real caught Pokemon. `floor` raises the LOWEST
 *  each stat can roll — an [E] Elite Pokémon is caught with a floor of 10, so none of its six
 *  stats can come out poor. */
/** The Move Bank keeps every move a Pokémon has ever known (the original's rule): call this with
 *  a move it is about to lose. The server does the same on its copy (server intents.ts). */
export function keepInBank(mon: { bank?: string[] }, id?: string): void {
  if (id && !(mon.bank ?? []).includes(id)) mon.bank = [...(mon.bank ?? []), id];
}

export function rollIvs(floor = 0): Stats {
  const lo = Math.max(0, Math.min(31, floor | 0));
  const r = () => lo + Math.floor(Math.random() * (32 - lo));
  return { hp: r(), atk: r(), def: r(), spa: r(), spd: r(), spe: r() };
}
export function emptyEvs(): Stats { return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }; }

/** Recompute max HP from base + HP IV/EV at the current level. */
export function recalcMaxHp(owned: OwnedPokemon) {
  const base = species(owned.species)?.baseStats.hp ?? 40;
  owned.maxHp = realStat(base, owned.ivs?.hp ?? 0, owned.evs?.hp ?? 0, owned.level, true);
  if (base === 1 && owned.hp > 1) owned.hp = 1; // a Shedinja stored before the 1 HP rule
}

/** Add Effort Values to a stat, respecting the 252/stat and 510/total caps. */
export function gainEvs(owned: OwnedPokemon, stat: StatKey, amount: number) {
  if (!owned.evs) owned.evs = emptyEvs();
  const total = Object.values(owned.evs).reduce((a, b) => a + b, 0);
  owned.evs[stat] += Math.max(0, Math.min(amount, 252 - owned.evs[stat], 510 - total));
}

export interface HealPoint {
  map: number;
  x: number;
  y: number;
}

export interface PlayerData {
  party: OwnedPokemon[];
  bag: Record<string, number>; // itemName -> count
  money: number;
  credits: number; // Credits (shared credits.ts) — SERVER-OWNED: bought, won or redeemed
  ppEarned: number; // Philanthropist Points earned in all (the Philanthropist achievements) — the server's
  deeds: string[];  // which of blessing / bomb / altar this trainer has done (Generosity) — the server's
  pp: number; // Philanthropist Points — SERVER-OWNED. Earned only by donating to an Altar
              // (₽200 = 1 PP). The PP Shop's only currency. Stripped from client saves.
  /** Battle Tower. `towerStreak` is the run in progress — it survives a logout, so a
   *  run can be picked up where it was left. `towerBest` is the trophy: the highest
   *  streak ever reached, and what the website's Battle Tower leaderboard ranks on. */
  towerStreak: number;
  towerBest: number;
  /** Lifetime wild encounters, counted per rarity tier — the /encounters command.
   *  Keys are the Rarity tiers plus "Legendary" and "Shiny" (a shiny is counted in BOTH its
   *  tier and here, so the tiers still sum to the total). Not retroactive: it starts counting
   *  the day it ships, because nothing was ever recorded before. */
  encounters: Record<string, number>;
  /** LLE, the original's pity counter (shared lle.ts): wild encounters without this legendary, in
   *  places it could have been met, per legendary. `mineLle` is the same for the Regis, counted in
   *  rocks by the server. The /lle command shows both. */
  lle: Record<string, number>;
  mineLle: Record<string, number>;
  canSurf: boolean;
  canWaterfall: boolean; // HM Waterfall — climb waterfalls while surfing
  canCut: boolean; // HM Cut — pass tree obstacles (admin/dev override; owning the HM also grants it)
  canDive: boolean; // HM Dive — submerge on Diveable tiles to the dive map
  hasRod: boolean;
  hasStarter: boolean; // ReceivedStarter — picked a starter from Prof. Oak; gates leaving Pallet Town
  clan: string | null; // active clan membership (null = not in a clan); gates Clan chat
  seen: Set<string>; // species seen (Pokedex)
  caught: Set<string>; // species owned/caught (Pokedex)
  lastHeal: HealPoint; // where you respawn on whiteout (last Pokemon Center / home)
  visitedHeals?: Record<number, HealPoint>; // every PC map visited → its heal tile (Vermilion Rope etc.)
  lastPos: HealPoint; // where you were when you last left the game (resume here)
  storage: OwnedPokemon[]; // PC box (party overflow)
  trainerId: number;
  name: string;
  badges: Set<string>; // earned gym badges (by name, e.g. "Cascade")
  flags: Set<string>; // story-progress markers for map conditions (beatGiovanni, beatKantoE4, alteringCaveOpen, quest:<id>, …)
  safariUntil: Record<string, number>; // per-region Safari Zone pass expiry (region → epoch ms); 24h from purchase
  /** The Altering Cave pass — epoch ms it lapses. ₽400,000 buys 24 HOURS, not a permanent unlock,
   *  and the ticket has to be USED from the bag to start the clock. (It used to be a permanent
   *  story flag you got for FREE by talking to the seller who says "if you want to PURCHASE a
   *  ticket".) The AlteringCaveOpen map condition reads this. */
  alteringUntil: number;
  beatenTrainers: Set<string>; // gym leaders you've WON against (permanent, never rebattle)
  trainerCooldowns: Record<string, number>; // trainer key -> epoch ms when re-battleable
  devXpOverride: number | null; // admin /xp: fixed XP per wild defeat (null = off)
  appearance: Appearance | null; // chosen character look (null = default trainer)
  expTotal: number; // lifetime EXP earned across all Pokemon (for /exp + leaderboards)
  expWeek: number; // EXP earned since the start of the current week (for /weeklyexp)
  expWeekStart: string; // ISO date (yyyy-mm-dd) of the Monday the weekly count began
  itemBox: ItemBox; // claim-queue for items/Pokemon from trading + marketplace (filled later)
  mount?: string; // active LAND mount item name (shown on land, 1.5x speed)
  surfMount?: string; // active SURF mount item name (shown when surfing) — independent slot
  lastMount?: string; // the land mount you rode last — what the B hotkey re-equips (not a random one)
  stashedMount?: string; // land mount put away on entering a no-ride building; auto-restored on exit
  createdAt: string; // ISO date (yyyy-mm-dd) the account was created — shown on the Trainer Card
  fishingXp: number; // lifetime fishing EXP (drives the Fishing trainer level)
  miningXp: number; // lifetime mining EXP (drives the Mining trainer level)
  selectedRod: string; // the fishing rod the player has chosen to use (sticky until changed)
  fishAreasSeen: Set<string>; // fishing areas whose "unlocked" notice has already been shown
  selectedPickaxe: string; // the pickaxe the player has chosen to use (sticky until changed)
  mineAreasSeen: Set<string>; // mining areas whose "unlocked" notice has already been shown
  decoDye: Record<string, RGB>; // decorative item name -> applied dye colour (persists across
                                // unequip; a dyed deco is untradeable). Set by a "Dye", cleared by a "Dye Remover".
  achievementsClaimed: number[]; // achievement ids already auto-granted (guards against re-grant)
  quests: Record<string, { status: "active" | "done"; n: number; day?: string; at?: number; parts?: number[] }>; // quest id -> progress (quests.ts); the `quest:<id>` flag marks a beaten one
  totalBattleEarnings: number;  // lifetime ₽ won from wild + NPC battles (Millionaire achievements)
  eventReturn?: { map: string; x: number; y: number }; // where the Event Sailor puts you back down.
      // The five instanced event worlds have NO exits — the sailor is the only way out — so this is
      // written the moment you step into one. Without it, logging out inside one would seal you in.
}

// Item Box = delivery/claim queue (NOT shop purchases, which go straight to the
// bag). Only trading + the marketplace deposit here; the player claims into bag/party.
export interface ItemBox {
  items: { name: string; qty: number }[];
  pokemon: OwnedPokemon[];
}

export const player: PlayerData = {
  party: [],
  bag: { ...NEW_TRAINER_BAG },
  pp: 0,
  ppEarned: 0,
  deeds: [],
  credits: 0,
  money: 0, // display-only default; the server owns money and sends the real balance on join
  towerStreak: 0,
  towerBest: 0,
  lle: {}, mineLle: {},
  encounters: {}, // ⚠ must exist as a KEY here: applyPlayer skips anything not already on `player`
  quests: {}, // same rule: a key here, or a saved quest never loads back
  canSurf: false, // unlocked via HM Surf
  canWaterfall: false, // unlocked via HM Waterfall
  canCut: false, // unlocked via HM Cut
  canDive: false, // unlocked via HM Dive
  hasRod: true, // Old Rod in bag
  hasStarter: false, // set true once a starter is chosen at Oak's Lab
  clan: null, // set when the player joins a clan (clan system TBD)
  seen: new Set(),
  caught: new Set(),
  lastHeal: { map: 1, x: 22, y: 25 }, // home/respawn in Pallet Town until a PC is visited
  visitedHeals: {},
  lastPos: { map: 1, x: 22, y: 25 }, // new-player spawn / resume point (updated as you move)
  storage: [],
  trainerId: 100000 + Math.floor(Math.random() * 899999),
  name: "Red",
  badges: new Set(),
  flags: new Set(),
  safariUntil: {},
  alteringUntil: 0,
  beatenTrainers: new Set(),
  trainerCooldowns: {},
  devXpOverride: null,
  appearance: null,
  expTotal: 0,
  expWeek: 0,
  expWeekStart: "",
  itemBox: { items: [], pokemon: [] },
  mount: undefined, // active land mount (must be a key here so applyPlayer loads it)
  surfMount: undefined, // active surf mount
  lastMount: undefined, // last land mount ridden (same rule: a key here or applyPlayer skips it)
  stashedMount: undefined, // mount put away indoors, restored on exit (persisted for relog-inside)
  createdAt: "", // stamped on first load if missing (see ensureCreatedAt)
  fishingXp: 0,
  miningXp: 0,
  selectedRod: "Old Rod", // default rod; sticky selection persisted across sessions
  fishAreasSeen: new Set(),
  selectedPickaxe: "Old Pickaxe", // default pickaxe; sticky selection persisted across sessions
  mineAreasSeen: new Set(),
  decoDye: {},
  achievementsClaimed: [],
  totalBattleEarnings: 0,
  eventReturn: undefined, // must exist as a KEY here: applyPlayer skips anything not already on `player`
};

/** True if this decorative has a dye applied — which makes it untradeable (original rule). */
export function isDecoDyed(name: string): boolean {
  return !!player.decoDye[name];
}

/** Current Fishing / Mining trainer levels (from accumulated XP). */
export function fishingLevel(): number { return trainerLevelInfo(player.fishingXp).level; }
export function miningLevel(): number { return trainerLevelInfo(player.miningXp).level; }

// --- trainer levels (Fishing / Mining) -------------------------------------
// EXP → level curve from the ORIGINAL game's fishing table: the XP to advance
// from level L is exactly `L³ + 40` (verified against the full 1–100 table —
// L1=41, L10=1040, L50=125040, L99=970339). Per the user's request the cost is
// HALVED (rounded), so progression is twice as fast. Level 100 is the cap.
import { MAX_TRAINER_LEVEL, NEW_TRAINER_BAG, trainerExpForNext, trainerLevelInfo, HM_FIELD, movesOfBadge, ownsHM, rescaleOldExpAll } from "@pn/shared";
export { MAX_TRAINER_LEVEL, trainerExpForNext, trainerLevelInfo };

/** The server's new fishing total after a hook (it worked the XP out, Altar included). Fires a
 *  global milestone notice the moment the player first reaches Fishing level 100. */
export function applyFishingXp(total: number) {
  const before = trainerLevelInfo(player.fishingXp).level;
  player.fishingXp = total;
  const after = trainerLevelInfo(player.fishingXp).level;
  if (after > before) levelUpNotifier?.({ skill: "Fishing", level: after }); // personal level-up notice
  if (before < MAX_TRAINER_LEVEL && after >= MAX_TRAINER_LEVEL)
    milestoneNotifier?.({ skill: "Fishing", level: MAX_TRAINER_LEVEL });
  scheduleSave();
}

/** Award mining EXP and persist (mining gameplay comes later). Fires the global
 *  level-100 milestone notice like fishing. */
/** The server's new mining total after a break (it rolled the XP, Altar included). */
export function applyMiningXp(total: number) {
  const before = trainerLevelInfo(player.miningXp).level;
  player.miningXp = total;
  const after = trainerLevelInfo(player.miningXp).level;
  if (after > before) levelUpNotifier?.({ skill: "Mining", level: after }); // personal level-up notice
  if (before < MAX_TRAINER_LEVEL && after >= MAX_TRAINER_LEVEL)
    milestoneNotifier?.({ skill: "Mining", level: MAX_TRAINER_LEVEL });
  scheduleSave();
}

export function addMiningXp(amount: number) {
  amount = Math.floor(amount * altarMiningMult()); // the Altar of Mining doubles it, for everyone
  if (!(amount > 0)) return;
  const before = trainerLevelInfo(player.miningXp).level;
  player.miningXp = (player.miningXp || 0) + Math.floor(amount);
  const after = trainerLevelInfo(player.miningXp).level;
  if (after > before) levelUpNotifier?.({ skill: "Mining", level: after }); // personal level-up notice
  if (before < MAX_TRAINER_LEVEL && after >= MAX_TRAINER_LEVEL)
    milestoneNotifier?.({ skill: "Mining", level: MAX_TRAINER_LEVEL });
  scheduleSave();
}

/** d/m/yyyy creation date for the Trainer Card (e.g. "19/6/2026"). */
export function creationDateLabel(): string {
  const iso = player.createdAt;
  const d = iso ? new Date(iso + (iso.length <= 10 ? "T00:00:00" : "")) : new Date();
  if (isNaN(d.getTime())) return iso || "—";
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

/** Stamp the account creation date once (legacy accounts get "today" — the real
 *  date wasn't recorded before this field existed). Call after a save loads. */
export function ensureCreatedAt() {
  if (player.createdAt) return;
  const d = new Date();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  player.createdAt = `${d.getFullYear()}-${m}-${day}`;
  scheduleSave();
}

/** Does the bag contain an HM for `move` (e.g. "Surf", "Cut", "Waterfall")? Owning
 *  the HM grants its overworld ability — no need to teach it to a Pokémon. Matches
 *  "HM03 - Surf", "HM - Waterfall", etc. */
export function ownsHMMove(move: string): boolean {
  return ownsHM(player.bag, move);
}
export const hasSurfHM = () => player.canSurf || ownsHMMove("Surf");
export const hasWaterfallHM = () => player.canWaterfall || ownsHMMove("Waterfall");
export const hasCutHM = () => player.canCut || ownsHMMove("Cut");
export const hasDiveHM = () => player.canDive || ownsHMMove("Dive");
/** Owns the Poké Flute? Wakes the Route 12 Snorlax (per-player, local). */
export const hasPokeFlute = () => staffPass() || (player.bag["Poke Flute"] ?? 0) > 0;
/** Admin or Global Mod: doors, guards, passes and tool levels step aside (the owner, 2026-12-31).
 *  This only opens the CLIENT's own checks. The server decides for itself from the signed-in
 *  session, so setting this by hand gets a player nothing the server would refuse. Nothing is ever
 *  written to the save for it: no badge, flag, pass or level is faked. */
export function staffPass(): boolean { return (window as any).PP_RANK === "admin"; }

/** Add an item to the bag (stacks by exact name). */
export function addItem(name: string, qty = 1) {
  if (!name || qty <= 0) return;
  player.bag[name] = (player.bag[name] ?? 0) + qty;
  saveNow();
}

// EXP tracking. `expTotal` is every point of EXP the trainer has ever earned;
// `expWeek` is the rolling weekly total that resets each Monday. Both live in the
// save blob (so they're server-persisted per wallet and ready for leaderboards).
function mondayOf(d: Date): string {
  const dt = new Date(d);
  dt.setHours(0, 0, 0, 0);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7)); // back up to Monday
  const m = `${dt.getMonth() + 1}`.padStart(2, "0");
  const day = `${dt.getDate()}`.padStart(2, "0");
  return `${dt.getFullYear()}-${m}-${day}`;
}

/** Roll the weekly counter over to a fresh week if we've crossed a Monday. */
export function refreshWeeklyExp() {
  const wk = mondayOf(new Date());
  if (player.expWeekStart !== wk) { player.expWeekStart = wk; player.expWeek = 0; }
}

/** Record EXP gained from a battle (counts toward both totals). */
export function recordExpEarned(amount: number) {
  if (!(amount > 0)) return;
  refreshWeeklyExp();
  player.expTotal = (player.expTotal || 0) + amount;
  player.expWeek = (player.expWeek || 0) + amount;
  scheduleSave();
}

/** Award a gym badge (and any HM/move gating it unlocks). The exact badge→HM
 *  mapping for Waterfall/Dive wasn't recoverable from the build (native stubs), so
 *  these are sensible placeholders — adjust the badge names if needed. */
export function earnBadge(badge: string) {
  player.badges.add(badge);
  for (const move of movesOfBadge(badge)) player[HM_FIELD[move]] = true; // Soul: Surf (shared hms.ts)
  scheduleSave();
}

/** Restore the whole party to full HP + PP + cure status (Pokemon Center / whiteout). */
export function healParty() {
  for (const p of player.party) {
    p.hp = p.maxHp;
    p.status = "";
    for (const m of p.moves) m.pp = m.maxPp;
  }
  sendIntent({ kind: "heal" }); // 3f shadow mirror: the server's copy of the party heals too
  scheduleSave();
}

/** Set the respawn/save point (a visited Pokemon Center) and persist it. */
export function setHeal(map: number, x: number, y: number) {
  player.lastHeal = { map, x, y };
  (player.visitedHeals ??= {})[map] = { map, x, y }; // remember every PC visited (for Vermilion Rope etc.)
  scheduleSave();
}

export function partyAlive(): boolean {
  return player.party.some((p) => p.hp > 0);
}

export function firstAliveIndex(): number {
  return player.party.findIndex((p) => p.hp > 0);
}

export function markSeen(species: string) {
  player.seen.add(species.toLowerCase());
}

/** Count a wild encounter against its rarity tier (the /encounters command).
 *  A legendary is counted as "Legendary" rather than the ExtremelyRare tier the encounter
 *  roll labels it with, so the tiers read the way a player thinks about them. A shiny is
 *  counted in its OWN tier as well as "Shiny" — so the tiers still sum to the total. */
export function recordEncounter(tier: string, opts: { legendary?: boolean; shiny?: boolean } = {}) {
  const key = opts.legendary ? "Legendary" : tier || "Common";
  player.encounters[key] = (player.encounters[key] ?? 0) + 1;
  if (opts.shiny) player.encounters.Shiny = (player.encounters.Shiny ?? 0) + 1;
  scheduleSave();
}

/** Register a species as both seen and caught (Pokédex), reporting new catches. */
export function markCaught(species: string) {
  const key = species.toLowerCase();
  const isNew = !player.caught.has(key);
  player.seen.add(key);
  player.caught.add(key);
  if (isNew) caughtReporter?.(key);
}

/** Accumulate ₽ won from a wild/NPC battle (drives the Millionaire achievements). */
export function recordBattleEarnings(amount: number) {
  if (!(amount > 0)) return;
  player.totalBattleEarnings = (player.totalBattleEarnings || 0) + amount;
  scheduleSave();
}

// --- Token-currency faucets ---------------------------------------------------
/** Shiny Orbs — the Shiny Merchant's currency, and its only source. Paid for a shiny wild
 *  Pokémon whether you CATCH it or DEFEAT it: finding one is the achievement, and a shiny that
 *  faints (or that you can't spare a ball for) used to pay nothing at all.
 *
 *  A BATCH, not one orb: the merchant's shelf runs to 400 and a shiny is a 1/1024 find, so a
 *  single orb per shiny would put his top stock out of reach forever. Scaled by the rarity of
 *  what you found — a shiny Legendary is worth ten shiny Commons. At the Common rate a Mega
 *  Stone (75) is 8 shinies; at the Legendary rate a Tapu (400) is 4.
 *
 *  ⚠ The encounter roll labels legendaries as "ExtremelyRare", so LEGENDARY IS NOT A TIER HERE —
 *  it is decided by species (isLegendary), and must be checked BEFORE the tier. Granted by
 *  payShinyOrbs() in battle-ui, on both the catch and the win path. */
export const SHINY_ORB_REWARD: Record<string, number> = {
  Common: 10,
  Uncommon: 20,
  Rare: 40,
  VeryRare: 60,
  ExtremelyRare: 80,
  Legendary: 100,
};
/** Orbs for a shiny of this tier (`legendary` overrides the tier — see the warning above). */
export function shinyOrbReward(rarity: string | undefined, legendary = false): number {
  if (legendary) return SHINY_ORB_REWARD.Legendary;
  return SHINY_ORB_REWARD[rarity ?? "Common"] ?? SHINY_ORB_REWARD.Common;
}
// Elite Tokens: the Elite Four USED to pay 2 each — a mistake born of the shared word (see the
// [E] Elite note in pokedata.ts). They pay nothing now. The real faucet is the [E] ELITE wild
// Pokémon (1 in 200 encounters), which pays 1–10 tokens by its rarity, on DEFEAT or CATCH —
// see eliteTokens() + payElite() in battle-ui. The Elite Shop is fully sourced.

/** Record a successful CATCH's rarity/shininess for the Catcher achievements. Each
 *  tier is a distinct one-off flag (catching a very-rare doesn't imply a rare, etc.). */
export function recordCatch(info: { rarity?: string; shiny?: boolean; legendary?: boolean }) {
  const before = player.flags.size;
  if (info.legendary) player.flags.add("caughtLegendary");
  if (info.shiny) player.flags.add("caughtShiny");
  if (info.rarity === "Rare") player.flags.add("caughtRare");
  else if (info.rarity === "VeryRare") player.flags.add("caughtVeryRare");
  else if (info.rarity === "ExtremelyRare") player.flags.add("caughtExtremelyRare");
  if (player.flags.size !== before) scheduleSave();
}

// Hook so the multiplayer layer can report new catches to the leaderboard,
// without state.ts needing to know about networking.
let caughtReporter: ((species: string) => void) | null = null;
export function setCaughtReporter(fn: (species: string) => void) {
  caughtReporter = fn;
}

// SHADOW (3f): hook so mutation sites can mirror a party/bag/storage/itemBox change to
// the server as an intent (the server validates it on its parallel copy). The client
// stays authoritative during the shadow phase — this is fire-and-forget monitoring.
let intentSender: ((intent: Record<string, unknown>) => void) | null = null;
export function setIntentSender(fn: (intent: Record<string, unknown>) => void) { intentSender = fn; }
export function sendIntent(intent: Record<string, unknown>) { intentSender?.(intent); }

/** An admin's /give tells the server too, or its copy of the inventory never hears of the gift. */
let adminGranter: ((g: { item?: string; qty?: number; mon?: unknown }) => void) | null = null;
export function setAdminGranter(fn: (g: { item?: string; qty?: number; mon?: unknown }) => void) { adminGranter = fn; }
export function adminGrant(g: { item?: string; qty?: number; mon?: unknown }) { adminGranter?.(g); }
/** An admin's edit of one of their own Pokémon (/level, /setiv …): the server's copy must follow. */
let adminMonSetter: ((mon: unknown) => void) | null = null;
export function setAdminMonSetter(fn: (mon: unknown) => void) { adminMonSetter = fn; }
export function adminSetMon(mon: unknown) { adminMonSetter?.(mon); }

/** Take the server's party, bag, storage and Item Box in place of ours ("inv:sync"). It is sent
 *  when the server keeps the inventory and ours has drifted from it, or it has refused something
 *  we already did locally. Not mid-battle: the battle screen is holding the party, and the server
 *  doesn't compare during one anyway. Returns whether it was taken. */
export function adoptInventory(d: any): boolean {
  if (!d || typeof d !== "object") return false;
  if (typeof document !== "undefined" && document.querySelector(".bt-root")) return false;
  if (Array.isArray(d.party)) player.party = d.party;
  if (d.bag && typeof d.bag === "object") player.bag = d.bag;
  if (Array.isArray(d.storage)) player.storage = d.storage;
  if (d.itemBox && typeof d.itemBox === "object") player.itemBox = d.itemBox;
  if (d.bound && typeof d.bound === "object") boundItems = { ...d.bound };
  return true;
}

// Untradeable copies of ordinary items (server bound.ts): an event gym leader's drop. The count per
// item name that can't be traded or sold; the server enforces it, this only shows it.
export let boundItems: Record<string, number> = {};
export function addBound(name: string, qty: number) { boundItems = { ...boundItems, [name]: (boundItems[name] ?? 0) + qty }; }
/** How many of a bag item could be traded right now (the bound ones are kept back). */
export const tradeableQty = (name: string): number => Math.max(0, (player.bag[name] ?? 0) - (boundItems[name] ?? 0));

// Fire a global special-grant notice request to the server (box gave a shiny/legendary).
let grantNotifier: ((p: Record<string, unknown>) => void) | null = null;
export function setGrantNotifier(fn: (p: Record<string, unknown>) => void) { grantNotifier = fn; }
export function notifyGrant(p: Record<string, unknown>) { grantNotifier?.(p); }

// Fire a global JACKPOT notice request (a jackpot box gave a rare cosmetic — everyone sees it).
let jackpotNotifier: ((p: Record<string, unknown>) => void) | null = null;
export function setJackpotNotifier(fn: (p: Record<string, unknown>) => void) { jackpotNotifier = fn; }
export function notifyJackpot(p: Record<string, unknown>) { jackpotNotifier?.(p); }

// Global milestone notice (e.g. reaching Fishing/Mining level 100) — broadcast to
// everyone in the game (purple chat notice), routed to the server by WorldScene.
let milestoneNotifier: ((p: { skill: string; level: number }) => void) | null = null;
export function setMilestoneNotifier(fn: (p: { skill: string; level: number }) => void) { milestoneNotifier = fn; }
// Personal (local) notice each time a Fishing/Mining trainer level goes up.
let levelUpNotifier: ((p: { skill: string; level: number }) => void) | null = null;
export function setLevelUpNotifier(fn: (p: { skill: string; level: number }) => void) { levelUpNotifier = fn; }

// THE SERVER CLOCK. The server sends its epoch on join; we keep the OFFSET and derive every
// time the game shows from it. Nothing user-visible may read the PC clock directly — a player
// who winds their system date forward must not be able to talk their way into a longer Gold
// Membership or a different season. (Date.now() is still fine for purely local animation timing.)
let clockSkew = 0; // serverEpoch - localEpoch, at the moment the server told us
export function setServerClock(serverEpoch: number) {
  if (Number.isFinite(serverEpoch) && serverEpoch > 0) clockSkew = serverEpoch - Date.now();
}
/** Now, according to the SERVER. Use this for anything the player is shown. */
export function serverNow(): number { return Date.now() + clockSkew; }

// Gold Membership (server-authoritative; set from the "gm" message). Drives the GM boosts.
let gmActive = false;
let gmUntil = 0; // epoch ms the membership lapses (0 = never had one). Server-owned; drives /gmtime.
export function setGm(on: boolean, until = 0) { gmActive = on; gmUntil = until; }
export function isGmMember(): boolean { return gmActive; }
/** Milliseconds of Gold Membership left, on the SERVER's clock. 0 when not a member. */
export function gmRemainingMs(): number { return Math.max(0, gmUntil - serverNow()); }
// Redeem a GM ticket → ask the server to grant/extend membership (it parses the days).
let gmRedeemer: ((item: string) => void) | null = null;
export function setGmRedeemer(fn: (item: string) => void) { gmRedeemer = fn; }
export function redeemGmTicket(item: string) { gmRedeemer?.(item); }

// --- wild encounter / shiny boost multipliers (held charms + Honey/Lure + GM) ---
/** Encounter-rate ×mult for non-Common tiers. Held charm only counts on a LIVE lead. */
export function encounterBoost(honey = false): number {
  const lead = player.party[0];
  let m = 1;
  if (lead && lead.hp > 0) {
    if (lead.heldItem === "Rare Charm") m *= 1.1;        // +10%
    else if (lead.heldItem === "Hunter Charm") m *= 1.2; // +20% (also ×0.5 exp/money — applied at the reward)
  }
  if (honey) m *= 1.25; // map-wide Honey (+25%, excl. Common — applied to non-Common tiers only)
  if (gmActive) m *= 1.5; // Gold Membership +50% (UC/R/VR/ER/L)
  return m;
}
/** Shiny-rate ×mult. Shiny Charm/Egg count on a LIVE lead; `lure` = map-wide Shiny Lure. */
export function shinyBoost(lure = false, swarm = false): number {
  const lead = player.party[0];
  let m = 1;
  if (lead && lead.hp > 0 && (lead.heldItem === "Shiny Charm" || lead.heldItem === "Shiny Egg")) m *= 1.25; // +25%
  if (lure) m *= 1.25; // map-wide Shiny Lure (+25%)
  if (gmActive) m *= 1.2; // Gold Membership +20% shiny
  if (swarm) m *= SWARM_SHINY_MULT; // Swarm map: +10% shiny (land only)
  if (x2State.shiny) m *= X2_MULT;   // an x2 Shiny event (the server rolls the real one the same way)
  return m;
}

// --- The x2 events (shared x2.ts): an admin turns each on and off; the server pushes the state. ---
export const x2State: X2State = { shiny: false, legend: false };
export function setX2State(s: Partial<X2State>) { x2State.shiny = s.shiny === true; x2State.legend = s.legend === true; }
/** What a wild legendary's encounter chance is multiplied by: x2 during an x2 Legendary event. */
export function legendX2Mult(): number { return x2State.legend ? X2_MULT : 1; }

// Swarm land-encounter boosts (applied on a map with an active Swarm): +25% encounter
// frequency, +10% shiny, +25% EXP — legendary spawns get a smaller +10% frequency.
export const SWARM_ENCOUNTER_MULT = 1.25;
export const SWARM_SHINY_MULT = 1.10;
export const SWARM_EXP_MULT = 1.25;

// A map-boost item (Honey / Shiny Lure) was used → ask WorldScene to apply it on the
// current map. Returns "ok" (applied, consume), "active" (already up, don't consume), or "nomap".
let mapBoostUser: ((kind: "honey" | "lure") => "ok" | "active" | "nomap") | null = null;
export function setMapBoostUser(fn: (kind: "honey" | "lure") => "ok" | "active" | "nomap") { mapBoostUser = fn; }
export function tryMapBoost(kind: "honey" | "lure"): "ok" | "active" | "nomap" { return mapBoostUser?.(kind) ?? "nomap"; }

// --- The ALTARS (server-owned, all players) ---------------------------------
// A filled altar doubles EXP / Fishing XP / Mining XP for EVERYONE for an hour. State is pushed
// by the server; the client only reads it. See altar.ts.
let _altars: Altars = emptyAltars();
export function setAltars(a: Partial<Altars> | null | undefined) {
  if (!a) return;
  for (const k of ALTAR_KINDS) if (a[k]) _altars[k] = { amount: Math.max(0, a[k]!.amount | 0), until: +a[k]!.until || 0 };
}
export const altars = (): Altars => _altars;
/** ×2 while that altar's blessing is running, ×1 otherwise. */
export const altarExpMult = () => altarMult(_altars.exp);
export const altarFishingMult = () => altarMult(_altars.fishing);
export const altarMiningMult = () => altarMult(_altars.mining);

// --- Global BLESSINGS (server-owned, all players, 1 hr) ---------------------
// World Blessing: +5% EXP per stack (max 20 = +100%). Drop Rate Blessing: item drops
// +20% (single, not stacked). Set from the multiplayer feed; effects + HUD read these.
let _dropBlessingUntil = 0;
let _worldBlessing = { until: 0, stacks: 0 };
export function setBlessings(b: { drop?: number; world?: { until: number; stacks: number } }) {
  if (typeof b.drop === "number") _dropBlessingUntil = b.drop;
  if (b.world) _worldBlessing = { until: +b.world.until || 0, stacks: Math.max(0, Math.min(20, b.world.stacks | 0)) };
}
export const dropBlessingActive = (): boolean => _dropBlessingUntil > Date.now();
/** Global drop-rate ×mult (Drop Rate Blessing = +20%, else 1). */
export const dropBlessingMult = (): number => (dropBlessingActive() ? 1.2 : 1);
export const worldBlessingStacks = (): number => (_worldBlessing.until > Date.now() ? _worldBlessing.stacks : 0);
/** Global EXP ×mult from active World Blessings (1 + 5% per stack). */
export const worldExpMult = (): number => 1 + 0.05 * worldBlessingStacks();
/** For the HUD: active blessings with seconds left (empty when none). */
export type GlobalBuff = { kind: "drop" | "world" | AltarKind; secsLeft: number; stacks: number };
/** For the HUD: every buff running RIGHT NOW that applies to the whole server — the two Blessings
 *  and the three Altars. They belong together: an Altar is a community-funded Blessing. */
// Who started each blessing (server "blessing:by"): drop / world / exp / fishing / mining → name.
let _blessedBy: Record<string, string> = {};
export function setBlessedBy(m: Record<string, string>) { _blessedBy = { ..._blessedBy, ...m }; }
export const blessedBy = (): Record<string, string> => _blessedBy;
export function activeBlessings(): GlobalBuff[] {
  const now = Date.now(), out: GlobalBuff[] = [];
  if (_dropBlessingUntil > now) out.push({ kind: "drop", secsLeft: Math.ceil((_dropBlessingUntil - now) / 1000), stacks: 1 });
  if (_worldBlessing.until > now && _worldBlessing.stacks > 0) out.push({ kind: "world", secsLeft: Math.ceil((_worldBlessing.until - now) / 1000), stacks: _worldBlessing.stacks });
  for (const k of ALTAR_KINDS)
    if (_altars[k].until > now) out.push({ kind: k, secsLeft: Math.ceil((_altars[k].until - now) / 1000), stacks: 1 });
  return out;
}
// A blessing item was used → ask the multiplayer layer to activate it globally.
let blessingUser: ((kind: "drop" | "world", amount: number) => void) | null = null;
export function setBlessingUser(fn: (kind: "drop" | "world", amount: number) => void) { blessingUser = fn; }
export function useBlessing(kind: "drop" | "world", amount = 1) { blessingUser?.(kind, amount); }
/** Battle-EXP ×mult from the LIVE lead's held item (Hunter Charm ×0.5, Shiny Egg ×1.25). */
export function expBoost(): number {
  const lead = player.party[0];
  let m = 1;
  if (lead && lead.hp > 0) {
    if (lead.heldItem === "Hunter Charm") m *= 0;
    else if (lead.heldItem === "Shiny Egg" || lead.heldItem === "Lucky Egg") m *= 1.25;
  }
  if (gmActive) m *= 1.5; // Gold Membership +50% exp
  m *= worldExpMult(); // global World Blessing (+5% per stack, all players)
  m *= altarExpMult(); // the Altar of Experience — ×2 EXP for everyone (server twin: battlegrants)
  return m;
}
/** Party index of the mon that should get the battle EXP: a Growth Charm holder takes
 *  100% (lowest slot, alive); else -1 (give it to the active mon as usual). */
export function growthCharmHolder(): number {
  return player.party.findIndex((p) => p?.heldItem === "Growth Charm" && p.hp > 0);
}
/** Drop-rate ×mult from the LIVE lead's Greed Charm (+100% drops). */
export function dropBoost(): number {
  const lead = player.party[0];
  return lead && lead.hp > 0 && lead.heldItem === "Greed Charm" ? 2 : 1;
}

// Hook so the multiplayer layer can persist progress (debounced) to the server.
let saver: (() => void) | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
// DURABILITY GUARD: the client must NEVER write a save until it has successfully
// loaded the existing save from the server. Otherwise the fresh default state
// (e.g. spawned at Pallet Town before the real position resumes) could overwrite
// real progress. Saving is OFF until WorldScene confirms a valid load.
let saveLoaded = false;
export function markSaveLoaded() { saveLoaded = true; }
export function saveIsLoaded() { return saveLoaded; }
export function setSaver(fn: () => void) {
  saver = fn;
}

// Server-authoritative economy: purchases go through the server, which validates
// the price + balance, deducts the (server-owned) money, and returns the
// authoritative result. The client never changes `money` itself.
type BuyReply = { money?: number; bought?: string; delivered?: string; error?: string; qty?: number; gave?: Record<string, number> };
let netBuy: ((item: string, qty?: number) => Promise<BuyReply>) | null = null;
export function setNetBuy(fn: (item: string, qty?: number) => Promise<BuyReply>) { netBuy = fn; }

// $PLAY Credit Shop purchase: the client submits the on-chain payment signature + item; the
// server validates the transfer and delivers the item to the Item Box. Wired by WorldScene.
type PlayBuyResult = { ok?: boolean; delivered?: string; itemBox?: ItemBox; error?: string };
let netPlayBuy: ((sig: string, item: string) => Promise<PlayBuyResult>) | null = null;
export function setPlayBuyHandler(fn: (sig: string, item: string) => Promise<PlayBuyResult>) { netPlayBuy = fn; }
export function submitPlayBuy(sig: string, item: string): Promise<PlayBuyResult> {
  return netPlayBuy ? netPlayBuy(sig, item) : Promise.resolve({ error: "You're offline." });
}

// Selling (Mining Vendor): the server credits the authoritative balance; the client
// removes the sold item from its (client-owned) bag on success.
let netSell: ((item: string, qty: number) => Promise<{ money?: number; sold?: string; qty?: number; error?: string }>) | null = null;
export function setNetSell(fn: (item: string, qty: number) => Promise<{ money?: number; sold?: string; qty?: number; error?: string }>) { netSell = fn; }

// Spend money on a server-validated service (e.g. the Pre-Evo move tutor). The
// server deducts from the authoritative balance and pushes the new value back.
let netSpend: ((amount: number) => void) | null = null;
export function setNetSpend(fn: (amount: number) => void) { netSpend = fn; }
export function spendMoney(amount: number) { netSpend?.(amount); }
export function scheduleSave() {
  if (!saver || !saveLoaded) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saver?.(), 1200);
}

/** Persist RIGHT NOW (no 1.2s debounce). Used for low-frequency, important
 *  mutations (getting/using/holding items, catches) so a deploy can't drop an
 *  action made in the last second. Movement stays debounced via scheduleSave. */
export function saveNow() {
  if (!saver || !saveLoaded) return;
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  saver();
}

/** Send a save that is still waiting out its debounce, if there is one. A battle calls this first:
 *  the server compares the team a battle starts with against the SAVED one, and messages arrive in
 *  the order they were sent, so the save has to go out ahead of the battle or a party that changed
 *  a second ago (a catch, a level, a swap) reads as a team the player doesn't own. */
export function flushSave() {
  if (saveTimer) saveNow();
}

// Generic serialize/apply: EVERY field on `player` is persisted automatically
// (Sets become arrays). Adding a new field to `player` later is saved + loaded
// with NO changes here — so future additions never get dropped / reset.
export function serializePlayer(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(player)) out[k] = v instanceof Set ? [...v] : v;
  return out;
}

export function applyPlayer(d: any) {
  if (!d || typeof d !== "object") return;
  for (const k of Object.keys(d)) {
    if (!(k in player)) continue; // ignore unknown/removed fields
    const cur = (player as any)[k];
    const val = d[k];
    if (cur instanceof Set) {
      if (Array.isArray(val)) (player as any)[k] = new Set(val);
    } else if (val !== undefined && val !== null) {
      (player as any)[k] = val;
    }
  }
  // A trainer who owns a Pokémon is past Oak, however it came: a save from before starters
  // existed, a Pokémon traded or handed over before ever visiting the lab. The server refuses a
  // starter to anyone who holds a Pokémon (starter.ts), so without this they would be told
  // "You don't have a Pokémon yet" and held in Pallet Town (condition 1) for good.
  if (!player.hasStarter && (player.party.length > 0 || player.storage.length > 0 || (d.hasStarter === undefined && player.caught.size > 0))) {
    player.hasStarter = true;
  }
  // EXP saved under the old level³ curve moves onto the original game's table (shared exp.ts):
  // same level, same share of the way to the next. The server does the same to its copy on load.
  rescaleOldExpAll([...player.party, ...player.storage, ...(player.itemBox?.pokemon ?? [])]);
  // Every trainer is guaranteed an Old Rod (it's a starter item, not bought). Grant
  // one to any existing account that doesn't have it. Idempotent (no-op if owned).
  if (!(player.bag["Old Rod"] > 0)) { player.bag["Old Rod"] = 1; }
  player.hasRod = true;
  // Same for the Old Pickaxe — a starter mining tool every trainer is guaranteed.
  if (!(player.bag["Old Pickaxe"] > 0)) { player.bag["Old Pickaxe"] = 1; }
  // Migration: the two Focus Sash items were merged into one — rename any legacy
  // "Focus Sash (Permanent)" (bag + held on party/PC) to "Focus Sash" so existing
  // owners keep it (and it now actually works — the sim only knows "Focus Sash").
  // (Reversed 2026-12-07: they are two again, as in the original. A save not yet marked `sashSplit`
  // holds only sashes from the merged time, which were the lasting kind: they become Permanent.
  // The server does the same to its copy on this load, and sets the mark.)
  const OLD_SASH = "Focus Sash (Permanent)";
  if (!(d as any).sashSplit) {
    if (player.bag["Focus Sash"]) { player.bag[OLD_SASH] = (player.bag[OLD_SASH] ?? 0) + player.bag["Focus Sash"]; delete player.bag["Focus Sash"]; }
    for (const mon of [...player.party, ...player.storage, ...(player.itemBox?.pokemon ?? [])]) if (mon?.heldItem === "Focus Sash") mon.heldItem = OLD_SASH;
    for (const row of player.itemBox?.items ?? []) if (row.name === "Focus Sash") row.name = OLD_SASH;
  }
  // Migration: BERRIES WERE REMOVED FROM THE GAME (user's call, 2026-07-12). They were a drop, so
  // existing accounts are holding them — and an item that no longer exists in items.json has no
  // definition, no icon and no effect, so it would sit in the bag as an unusable "?" forever.
  // Strip them from the bag and unequip any a Pokémon is holding. Runs on every load; harmless
  // once there are none left.
  const isBerry = (n: string) => /Berry|Berries/.test(n);
  for (const name of Object.keys(player.bag)) if (isBerry(name)) delete player.bag[name];
  for (const mon of [...player.party, ...player.storage]) {
    if (mon?.heldItem && isBerry(mon.heldItem)) mon.heldItem = undefined;
  }
  // Migration: the two tiers of Kanto-bird feather were merged into ONE. The feather is no longer
  // the key to the bird — that is now beating the Kanto Elite Four — so it is purely a lure, and a
  // separate "Enhanced" tier had nothing left to mean. The Enhanced one survives, under the plain
  // name. Anything a player already owns folds into it 1:1 rather than being destroyed: in the bag,
  // held by a Pokémon (party OR PC), or waiting in the Item Box — so a part-finished Silver Feather
  // (Lugia) craft still completes.
  for (const bird of ["Articuno", "Zapdos", "Moltres"]) {
    const OLD = `Feather of ${bird} (Enhanced)`, NEW = `Feather of ${bird}`;
    if (player.bag[OLD]) { player.bag[NEW] = (player.bag[NEW] ?? 0) + player.bag[OLD]; delete player.bag[OLD]; }
    for (const mon of [...player.party, ...player.storage, ...(player.itemBox?.pokemon ?? [])])
      if (mon?.heldItem === OLD) mon.heldItem = NEW;
    for (const entry of player.itemBox?.items ?? []) if (entry.name === OLD) entry.name = NEW;
  }
}

// --- trainer rematch cooldowns ---------------------------------------------
// A defeat by a Gym Leader or by anyone in an Elite Four: 15 minutes (shared BOSS_RETRY_MS; the server
// keeps it too, bosslock.ts). `elite` is the rematch wait after BEATING an Elite Four member.
export const COOLDOWN = { route: 24 * 60 * 60 * 1000, gymLoss: BOSS_RETRY_MS, eliteLoss: BOSS_RETRY_MS, elite: 30 * 60 * 1000 };
const ELITE_FOUR = new Set(["Lorelei", "Bruno", "Agatha", "Lance", "Rival", "Blue",
  "Will", "Karen",                                 // Johto E4 (its Koga/Bruno/Lance are already above)
  "Sidney", "Phoebe", "Glacia", "Drake", "Wallace", // Hoenn E4 + Champion
  "Aaron", "Bertha", "Flint", "Lucian", "Cynthia",  // Sinnoh E4 + Champion
  "Shauntal", "Marshal", "Grimsley", "Caitlin", "Iris"]); // Unova E4 + Champion
/** Elite Four member / Champion? (30-min rematch on win OR loss; never permanent.) */
export function isEliteFour(name: string): boolean { return ELITE_FOUR.has(name); }
/** Still on cooldown (not yet re-battleable)? */
export function trainerOnCooldown(key: string): boolean {
  const t = player.trainerCooldowns[key]; return !!t && Date.now() < t;
}
/** The key of a whole league's wait after a defeat in it. */
export const leagueKey = (league: string) => `e4:${league}`;
/** Defeated in a league: it is shut for 15 minutes (or until `until`), and the members already beaten
 *  in this run can be fought again, because the whole Elite Four starts over. */
export function lockLeague(league: string, until = Date.now() + COOLDOWN.eliteLoss) {
  const rooms = E4_ROOMS[league] ?? [];
  for (const k of Object.keys(player.trainerCooldowns))
    if (isEliteFour(k) || rooms.some((r) => k.startsWith(`${r}:`))) delete player.trainerCooldowns[k];
  player.trainerCooldowns[leagueKey(league)] = until;
  scheduleSave();
}
/** Start a rematch cooldown of `ms` for a trainer key. */
export function setTrainerCooldown(key: string, ms: number) {
  player.trainerCooldowns[key] = Date.now() + ms; scheduleSave();
}
/** Human "12m" / "3h" until a trainer is available again ("" if ready). */
export function cooldownLabel(key: string): string {
  const left = (player.trainerCooldowns[key] ?? 0) - Date.now();
  if (left <= 0) return "";
  const mins = Math.ceil(left / 60000);
  return mins >= 60 ? `${Math.ceil(mins / 60)}h` : `${mins}m`;
}

/** Evaluate a map condition list (exits / NPCs / messages). The only gate we
 *  enforce is type 1 = ReceivedStarter; unknown types pass (fail-open) so no
 *  other map content is accidentally locked. isNot inverts the requirement. */
/** Set a story-progress flag used by map conditions (persists on the save). */
export function setFlag(flag: string) { if (!player.flags.has(flag)) { player.flags.add(flag); scheduleSave(); } }
export function hasFlag(flag: string): boolean { return player.flags.has(flag); }

/** Grant a region's Safari Zone pass for `hours` (default 24) from now. */
export function grantSafari(region: string, hours = 24) { (player.safariUntil ??= {})[region] = Date.now() + hours * 3600_000; scheduleSave(); }
export function safariHoursLeft(region: string): number { return Math.max(0, Math.ceil(((player.safariUntil?.[region] ?? 0) - Date.now()) / 3600_000)); }
/** Start the Altering Cave's 24-hour clock. Called when the TICKET is used from the bag — buying it
 *  only puts it in your pocket, exactly as the seller describes. */
// (The Altering Cave pass is started by the server: see the "altering" intent and ui.ts.)

/** Does any party Pokémon know the given move (by display name)? */
function teamKnowsMove(name: string): boolean {
  const id = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return player.party.some((m) => (m.moves ?? []).some((mv) => String(mv.id).toLowerCase().replace(/[^a-z0-9]/g, "") === id));
}

// Requirements we can currently satisfy. A gate whose item/badge is NOT here stays OPEN, so
// unfinished content (non-Kanto gyms, un-sourced key items) can never soft-lock players. Add
// entries here as their obtain-source (or gym) gets wired, and that gate tightens automatically.
const SOURCED_ITEMS = new Set(["HM01 - Cut", "HM02 - Fly", "HM03 - Surf", "HM05 - Flash", "Poke Flute", "SS Anne Ticket", "Squirtbottle", "Silph Scope", "Secret Key", "Ancient Key", "Lift Key", "Castle Key", "Mossy Key"]);
// Badges a player can actually EARN. A type-2 (BadgeAcquired) gate on a badge that ISN'T in
// here stays OPEN — that's what keeps unwired regions from soft-locking. Adding a badge here
// therefore ARMS every gate in its region: the Johto entries below are what switch on the
// Goldenrod/Olivine gym doors, the Union Cave, Route 38, Ice Path and Dark Cave guards.
const EARNABLE_BADGES = new Set([
  "Boulder", "Cascade", "Thunder", "Rainbow", "Marsh", "Soul", "Volcano", "Earth",   // Kanto (Saffron/Marsh 5th, Fuchsia/Soul 6th)
  "Zephyr", "Hive", "Plain", "Fog", "Storm", "Mineral", "Glacier", "Rising",         // Johto
  "Stone", "Knuckle", "Dynamo", "Heat", "Balance", "Feather", "Mind", "Rain",        // Hoenn
  "Coal", "Forest", "Cobble", "Fen", "Relic", "Mine", "Icicle", "Beacon",            // Sinnoh
  "Trio", "Basic", "Insect", "Bolt", "Quake", "Jet", "Legend", "Wave",               // Unova
]);
// 40 badges in all — which is exactly what the league doors ask for: Johto's Elite Four wants
// 16, Hoenn's 25, Sinnoh's 32 and Unova's 40. (Sinnoh/Unova badges have no art on the trainer
// card, whose base image only has three rows; BADGE_POS skips them, so they simply don't draw.)

/** Evaluate ONE map condition against the player, faithful to the original game's
 *  Condition.MapConditionTypes enum. `isNot` inversion is applied by conditionsMet. */
function evalCondition(c: any): boolean {
  const p = String(c?.param1 ?? "");
  const n = parseInt(p, 10) || 0;
  switch (c?.type) {
    case 1: return player.hasStarter;                                       // ReceivedStarter
    case 2: { const b = p.replace(/\s*Badge.*$/i, "").trim(); return !EARNABLE_BADGES.has(b) || player.badges.has(b); } // BadgeAcquired (open until that gym is wired)
    case 3: return player.badges.size >= n;                                 // BadgeCountMinimum
    case 4: return !SOURCED_ITEMS.has(p) || (player.bag[p] ?? 0) > 0;       // HasItem (open until the item has a source)
    case 5: return !SOURCED_ITEMS.has(p) || (player.bag[p] ?? 0) > 0;       // HasHm (HMs live in the bag)
    case 6: return Object.keys(player.bag).some((k) => /shard/i.test(k) && (player.bag[k] ?? 0) > 0); // HasFossilShards
    case 7: return player.clan != null;                                     // InClan
    case 8: return player.flags.has("beatGiovanni");                        // BeatGiovanni
    case 9: return player.flags.has("beatKantoE4");                         // BeatKantoE4
    case 10: return player.flags.has("beatJohtoE4");                        // BeatJohtoE4
    case 11: return player.flags.has("beatHoennE4");                        // BeatHoennE4
    case 12: return player.flags.has("beatSinnohE4");                       // BeatSinnohE4
    case 13: return (player.safariUntil?.kanto ?? 0) > Date.now();          // KantoSafariOpen (24h pass)
    case 14: return (player.safariUntil?.johto ?? 0) > Date.now();          // JohtoSafariOpen
    case 15: return (player.safariUntil?.hoenn ?? 0) > Date.now();          // HoennSafariOpen
    case 16: return (player.safariUntil?.sinnoh ?? 0) > Date.now();         // SinnohSafariOpen
    case 17: return (player.alteringUntil ?? 0) > Date.now();               // AlteringCaveOpen (the 24h pass)
    // FrostyGym 2016-2019 — the four year-stamped copies of the same gate: "has Frosty been
    // beaten?". It hard-returned false for the life of the game because nothing could beat him;
    // he is now a story boss (WorldScene STORY_BOSSES) and this is his win flag, which is what
    // frees Santa and opens the Christmas Shop.
    case 18: case 19: case 20: case 21: return player.flags.has("beatFrosty"); // FrostyGym 2016-2019
    case 22: return teamKnowsMove(p);                                       // TeamKnowsMove
    case 23: return false;                                                  // EventActive (no live event)
    // ★ THE ORIGINAL'S POKEDEX GATES ARE ON (the owner's call, 2026-12-07; they were off from
    // 2026-07-12 until the caught list became the server's, dex.ts). A door that asks for 400 or
    // 600 caught entries now means it: Sky Pillar, Whirl Islands B2, Tin Tower 4F, Dragonspiral
    // Tower, the Haunted Cave and Mansion, Christmas Town's Frostbite Cave. An admin walks through.
    case 24: return player.caught.size >= Math.min(n, DEX_GATE_MAX) || (typeof window !== "undefined" && (window as any).PP_RANK === "admin"); // HasDexCount
    // BeatEventQuest. Its one use in the map data has no quest number: Christmas Town's gym door
    // (25,24), which holds two exits, Santa's Workshop (met) and Santa's Frozen Workshop (not met).
    // That event's quest is Frosty, so with no number it reads his win flag (server mapgate.ts too).
    case 25: return p ? player.flags.has(`quest:${p}`) : player.flags.has("beatFrosty");
    case 26: return miningLevel() >= n;                                     // HasMiningLevel
    case 27: return fishingLevel() >= n;                                    // HasFishingLevel
    case 28: return false;                                                  // DecadeAnniversaryEvent (off)
    case 29: return player.flags.has(`quest:${p}`);                         // HasBeatenQuest
    case 30: return player.flags.has(`vitem:${p}`);                         // CollectedVirtualItem
    default: return true;                                                   // None / unknown → never blocks
  }
}

/** True if EVERY condition is satisfied. Each condition's `isNot` inverts its meaning
 *  (isNot:false → must be true; isNot:true → must be false). Faithful to the original. */
export function conditionsMet(conditions?: any[]): boolean {
  if (!conditions || !conditions.length) return true;
  for (const c of conditions) {
    const need = !c?.isNot; // isNot:false → condition must hold; isNot:true → must NOT hold
    if (evalCondition(c) !== need) return false;
  }
  return true;
}

export function addToParty(p: OwnedPokemon) {
  if (!p.uid) p.uid = crypto.randomUUID(); // stable id for server intents (3f)
  if (!p.ivs) p.ivs = rollIvs(); // every Pokemon gets IVs/EVs
  if (!p.evs) p.evs = emptyEvs();
  if (!p.nature) p.nature = rollNature();
  if (!p.ability) p.ability = rollAbility(p.species);
  if (p.happiness == null) p.happiness = HAPPINESS_LEGACY;
  if (!p.catcher) p.catcher = player.name; // who caught it (current trainer)
  const wasFull = p.hp >= p.maxHp;
  recalcMaxHp(p);
  p.hp = wasFull || p.hp <= 0 ? p.maxHp : Math.min(p.hp, p.maxHp);
  const species = p.species.toLowerCase();
  const isNew = !player.caught.has(species);
  player.seen.add(species);
  player.caught.add(species);
  if (isNew) caughtReporter?.(species);
  if (player.party.length < 6) player.party.push(p);
  else player.storage.push(p); // party full -> PC box
  scheduleSave();
}

/** Move a stored Pokemon into the party (if there's room). */
export function withdraw(storageIndex: number): boolean {
  if (player.party.length >= 6) return false;
  const [p] = player.storage.splice(storageIndex, 1);
  if (p) player.party.push(p);
  scheduleSave();
  if (p) sendIntent({ kind: "box:withdraw", boxIndex: storageIndex }); // 3f shadow mirror
  return !!p;
}

/** Move a party Pokemon into PC storage (can't store your last one). */
export function deposit(partyIndex: number): boolean {
  if (player.party.length <= 1) return false;
  const p = player.party[partyIndex];
  if (!p) return false;
  player.party.splice(partyIndex, 1);
  player.storage.push(p);
  scheduleSave();
  sendIntent({ kind: "box:deposit", partyIndex }); // 3f shadow mirror
  return true;
}

/** useItem, for a consumable whose effect is ours alone (a Repel, a dye, an Escape Rope): the
 *  server is told the item is gone. NOT for anything the server itself takes when it applies the
 *  effect (boxes, GM Tickets, map boosts...), or it would be taken twice. */
export function spendItem(name: string, qty = 1): boolean {
  if (!useItem(name, qty)) return false;
  sendIntent({ kind: "item:spend", item: name, qty });
  return true;
}

export function useItem(name: string, qty = 1): boolean {
  if ((player.bag[name] ?? 0) < qty) return false;
  player.bag[name] -= qty;
  if (player.bag[name] <= 0) delete player.bag[name];
  saveNow();
  return true;
}

/** Buy an item. The SERVER validates the price, charges, and puts the item in the stored bag in
 *  the same step; a mount rolls there for its Shiny variant (a flat 1/20 when a "Shiny <name>"
 *  exists; no boost applies), and the server announces a hit. This mirrors what it delivered.
 *  Returns the DELIVERED item name (the shiny name when it rolled), or null on failure. */
export async function buyItem(name: string, _price?: number, qty = 1): Promise<string | null> {
  if (!netBuy) return null;
  const r = await netBuy(name, qty);
  if (r.error || !r.bought) return null;
  if (typeof r.money === "number") player.money = r.money; // authoritative balance
  const delivered = r.delivered ?? name;
  // What the server put in the bag (a mount can roll Shiny, so it may be two names).
  for (const [item, n] of Object.entries(r.gave ?? { [delivered]: 1 })) player.bag[item] = (player.bag[item] ?? 0) + (Number(n) || 0);
  saveNow();
  return delivered;
}

/** Sell `qty` of an item to a vendor: the server credits money (authoritative), then
 *  the client removes it from the bag. Returns false if unsellable / not enough. */
export async function sellItem(name: string, qty = 1): Promise<boolean> {
  if (!netSell || (player.bag[name] ?? 0) < qty) return false;
  const r = await netSell(name, qty);
  if (r.error || !r.sold) return false;
  if (typeof r.money === "number") player.money = r.money; // authoritative balance
  player.bag[name] -= qty;
  if (player.bag[name] <= 0) delete player.bag[name];
  saveNow();
  return true;
}
