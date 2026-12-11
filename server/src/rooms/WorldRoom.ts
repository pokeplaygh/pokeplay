import { QUESTS_OPEN } from "@pn/shared";
import { banBook } from "../clauses.js";
import { enforces } from "../enforce.js";
import { Room, type Client, ServerError } from "@colyseus/core";
import { WorldState, Player } from "../schema.js";
import { ServerBattle, type InMon, type TurnStep } from "../server-battle.js";
import { recordCaught } from "../leaderboard.js";
import { getSave, setSave, updateSave, getName, walletByName, allSaves, flushNow } from "../saves.js";
import * as social from "../social.js";
import { devEdit, devLog, devLogEntries, playerView, keepDevLog, type DevWhere } from "../devpanel.js";
import { SWARM_MAPS } from "../swarms.js";
import { chestMapsOpen, removeChest, clearChests } from "../chests.js";
import * as os from "node:os";
import { checkChat } from "../chatmod.js";
import { getAltars, getX2, setX2, setAltar, getAutoPaused, setAutoPaused } from "../worldstate.js";

/** The flag a region's Elite Four sets (mirrors client elitefour.ts E4_CHAMPION). */
import { HEAL as HEAL_AMOUNT } from "../items.js";
import { wildLevelCeiling, wholeLevel } from "../wildlevel.js";
import { moveAllowed, mapGated } from "../mapgate.js";
import { rollWild, methodFitsTile, HONEY_BOOST, GM_TIER_BOOST, type Method, type WildRolled } from "../encounter.js";
import { dexSpecies, speciesKeyOf } from "../gamedata.js";
import { prizeDue, prizePaidPatch, trainerKey, PRIZED_FIELD, type PrizeKind } from "../rematch.js";
import { initialMoves as wildMoves } from "../progression.js";
/** The shortest gap between two battle starts an honest client ever leaves (battle:start). */
const MIN_BATTLE_GAP_MS = 2000;
/** TEST ONLY: the e2e bots fight back to back, faster than any person could (all.sh sets it to 0;
 *  security.ts runs with the real gap). Never set on the live server. */
/** TEST ONLY (never on production): the wild a test client names is the one it fights, so the
 *  older e2e scripts can still ask for a given species. Live always rolls it on the server. */
/** A Safari Zone interior (client WorldScene isSafariInteriorMap): every "…Safari…" map but its entrance. */
const isSafariInterior = (map?: string) => /safari/i.test(String(map ?? "")) && !/entrance/i.test(String(map ?? ""));
const SAFARI_GRACE_MS = 10 * 60_000;
/** A moderator's "for good" (a mute or ban with no minutes given). */
const MOD_FOREVER = 8_640_000_000_000_000;
/** TEST ONLY (never on production): moves skip the door check (mapgate.ts), so the older e2e scripts
 *  can still put a player straight into a gym or a league room. */
const freeMove = () => process.env.PP_FREE_MOVE === "1" && process.env.NODE_ENV !== "production";
/** The flood guard's budget: MSG_RATE a second, bursts up to MSG_BURST; MSG_KICK_AFTER dropped in 10 s disconnects. */
const MSG_RATE = Math.max(1, Number(process.env.PP_MSG_RATE) || 60), MSG_BURST = 300, MSG_KICK_AFTER = 600;
/** Session claims in flight, per wallet (claimWalletSession). */
const claimChain = new Map<string, Promise<void>>();
const clientWilds = () => process.env.PP_CLIENT_WILD === "1" && process.env.NODE_ENV !== "production";
/** The server's own LLE counters on a save (encounter.ts): seeded once from the client's old ones, capped. */
function wildLleOf(save: any): Record<string, number> {
  const own = save?.wildLle;
  if (own && typeof own === "object" && !Array.isArray(own)) return { ...own };
  const out: Record<string, number> = {};
  const old = save?.lle;
  if (old && typeof old === "object") for (const [k, v] of Object.entries(old)) { const n = Math.floor(Number(v)); if (n > 0) out[String(k).toLowerCase().slice(0, 32)] = Math.min(LLE_SYNC_CAP, n); }
  return out;
}
const battleGapMs = () => (process.env.PP_BATTLE_GAP_MS !== undefined ? Math.max(0, Number(process.env.PP_BATTLE_GAP_MS) || 0) : MIN_BATTLE_GAP_MS);
/** The most a save may weigh once the server-kept inventory is taken out of it. */
const MAX_SAVE_REST_BYTES = 512 * 1024;
/** How far (tiles, along the grid) a player may stand from the rock they mine. */
const ROCK_REACH = 3;
/** The happiness walk is sent once per 256 steps; none comes sooner than this. */
const MIN_WALK_GAP_MS = 15_000;
const DIRECTIONS = new Set(["up", "down", "left", "right"]);
const E4_FLAG: Record<string, string> = {
  Kanto: "beatKantoE4", Johto: "beatJohtoE4", Hoenn: "beatHoennE4",
  Sinnoh: "beatSinnohE4", Unova: "beatUnovaE4",
};
import { processPlayPurchase, creditSeason, creditsOf, processCreditPurchase, buyWithCredits, redeemVoucher, chainInfo, deliverToItemBox } from "../playbuy.js";
import { deedsOf, ppEarnedOf, voucherCredits, type Deed } from "@pn/shared";
import { rankOf, isAdmin, adminOnlyRefuses, type Rank } from "../ranks.js";
import { keepActivity, logChat, logDm, logTrade, activityOf } from "../activity.js";
import { keepStaff, getStaff, setStaff, staffLevel, mayModerate, mayView, isStaff, STAFF_LABEL, type Staff } from "../staff.js";
import { verifySession } from "../wallet-auth.js";
import { shopPrice, gemSellPrice, isLeader, leaderPrize, routeTrainerPrize, wildPrize, rarityMoneyMult, regionMoneyMult, STARTING_MONEY, SAFARI_HOURS, SAFARI_LABELS } from "../economy.js";
import { SAFARI_PRICES } from "@pn/shared";
import { spin as slotSpin, jackpotResult, tierFor } from "../slots.js";
import { buildCaughtMon, battleExp, evYields, caughtLevel, isRealSpecies } from "../progression.js";
import { ownedBattleParty, migrateInventory } from "../ownparty.js";
import { seedShadow, shadowApply, shadowWatch, shadowBattle, shadowConsume, shadowTake, shadowSpent, shadowAdminGrant, shadowAdminSet, shadowWalk, shadowTower, shadowPurchase, shadowGrant, dropShadow, shadowEnabled, ownsInventory, ownedInventory, setInventoryStore } from "../shadow.js";
import { rollWildFlags, wildRarity, wildRewards, eliteDrops } from "../wildroll.js";
import { rollWildLoot } from "../wilddrops.js";
import { breakRock, mineDurationMs, pickFor } from "../miningbreak.js";
import { mapNamed, mapNumbered } from "../battlecheck.js";
import { areaRocks, placeRocks, ROCKS, trainerLevelInfo, ELITE_SKILL_XP_MULT, type RockRarity } from "@pn/shared";
import { TOUR_COIN_POUCH, TOUR_COIN_POUCH_MONEY, ALTERING_CAVE, ELITE_MONEY_MULT, X2_LABEL, PP_HONEY, PP_LURE, PP_DROP_BLESSING, PP_WORLD_BLESSING, PP_PORTABLE_PC, ppForBomb, ppForDonation } from "@pn/shared";
import { isBoostedWorld, TWIN_LEADERS, twinsBeaten, pvpTeamProblem, encounterUpAbility, ENCOUNTER_UP_MONEY, usesLle, lleSyncRate, LLE_SYNC_CAP, isPillarWorld, PILLAR_WILD_LEVEL, PILLAR_MONEY_MULT, isAncientDungeon, ANCIENT_DUNGEON, ANCIENT_DUNGEON_DOOR, ANCIENT_DUNGEON_BUFF, SINNOH_UNDERGROUND_BUFF, isSinnohUnderground, ANCIENT_DUNGEON_MONEY_MULT, ANCIENT_DUNGEON_HELMET_CHANCE, areaExpMult, DUNGEON_FLAG, CHEST_GAP_MIN, CHEST_KEY, SEASON_BOOSTED_TYPES } from "@pn/shared";
import { activeChests, openChest, spawnChest, type Chest } from "../chests.js";
import * as pvp from "../pvp.js";
import * as multi from "../multi.js";
import { MULTI_BATTLES_OPEN, type MultiSize } from "@pn/shared";
import * as tour from "../tournament.js";
import * as clans from "../clans.js";
import * as cwar from "../clanwar.js";
import { clientIp } from "../ip.js";
import type { AuthContext } from "@colyseus/core";
import { WAR_TIERS, WAR_NAME, type WarTier } from "@pn/shared";
import { CLAN_CREATE_COST, CLAN_ROLES, CLAN_ROLE_NAME, type ClanRole } from "@pn/shared";
import { recordOf, board, dailyPayout, mayMeet, noteMet, startDailyPayout, type BoardRow } from "../pvprank.js";
import { TOUR_FORMATS, TOUR_NAME, type TourFormat } from "@pn/shared";
import { PVP_MODES, PVP_TOKEN, PVP_PLACEMENT, PVP_WEEK_NEED, PVP_SAVE_KEY, pvpRated, rankedResult, pvpTier, type PvpRatedMode } from "@pn/shared";
import { CURRENCY_ITEM, FOSSIL_SHARDS_NEEDED, NEW_TRAINER_BAG, isLegendary, npcGift } from "@pn/shared";
import { buyFromTokenShop, mountDelivery } from "../tokenshop.js";
import { towerFloorOf, towerFoe, towerResultPatch, towerTokens } from "../towerbattle.js";
import { checkBattleStart } from "../battlecheck.js";
import { catchFlags, FOSSIL_FLAG, TOUR_WIN_FLAG, guardBadges, guardFlags, guardHMs, hmFieldsFor, questFlag, regionOfFlag, storedBadges, storedFlags, withAll } from "../flags.js";
import { gymBadgeFor, storyFlagFor } from "../battlecheck.js";
import { seasonOfMap, REGION_BADGES, CHAMPION_ARENA_FLAG, championStoneFlag, championStoneItem, hasFieldMove, rescaleOldExpAll } from "@pn/shared";
import { owesKeyItem, trainerKeyItem } from "../trainerdrops.js";
import { acceptQuest, completeQuest, progressQuests, questBook } from "../quests.js";
import { giftFor } from "../gifts.js";
import { claimAchievements, owedKeyItems } from "../achievements.js";
import { SASH } from "../battlegrants.js";
import { guardCaught, knownSpecies } from "../dex.js";
import { sellItem, sellMon, cancelListing, buyListing, bidListing, endedAuctions, deliver as deliverListing, searchMarket, listingsOf, listingLabel, withSale, MARKET_FEE, MARKET_MAX_LISTINGS, AUCTION_MIN_HOURS, AUCTION_MAX_HOURS, type MarketListing, type Refund } from "../marketnet.js";
import { sellerProceeds } from "../economy.js";
import { emptyNetOffer, offerItem, offerMon, offerMoney, removeItem, removeMon, settleTrade, offerView, offerSummary, STARTER_TOOLS, withTradeLog, type NetOffer, type TradeLogEntry } from "../tradenet.js";
import { fishCatch } from "../fishing.js";
import { ballBonus } from "../balls.js";
import { openBox } from "../boxes.js";
import { reviveFossil } from "../fossils.js";
import { pickStarter } from "../starter.js";
import { healReason } from "../healcheck.js";
import { FOSSIL_EXPERT, byFunction, isOak, npcProblem, questNpc, type NpcLike } from "../npccheck.js";
import { BLESSING_ITEMS, BOOST_ITEM, PORTABLE_PC, UseCredits, bombItem, isServerUsed, takeAnyForUse } from "../itemuse.js";
import { projectInventory, takeItems, deliverItemToBox, deliverPokemonToBox, type ItemBox } from "../inventory.js";
import { ensureUid, ensureUids } from "../uid.js";
import { tutorFee, type Intent } from "../intents.js";
import { pickSwarm, pickSwarmTiers, SWARM_DURATION_MS, nextSwarmGap, swarmSummary, noteSwarm, swarmRarity, swarmTable, type SwarmTiers } from "../swarms.js";
import { isSeason, hasIsles, SEASON_LABEL, type Season } from "../season.js";
import { mapShut, regionOfMap } from "../regionlock.js";
import { worldBoss, nextBossAt, scheduleNext, spawnRandom, spawnBoss, despawn, dealDamage, finishBoss, damageOf, tierOf, bossMaps, bossPool, standings, lastBoss,
  POWER_TICKET, WB_LEVEL, WB_STAT_MULT, WB_ENCOUNTER_CHANCE, WB_TIERS, type WorldBoss } from "../worldboss.js";

/** Start a Swarm on `map` for `mins` minutes: set presence, broadcast, bold-white notices
 *  (start now + end after the window). Shared by the auto-scheduler and the admin command. */
async function activateSwarm(presence: any, map: string, tiers: SwarmTiers, mins: number, color = "event") {
  const until = Date.now() + mins * 60_000;
  await presence.hset("event:swarm", map, JSON.stringify({ until, tiers }));
  await presence.publish("eventset", { kind: "swarm", map, until, tiers });
  // The heading in yellow (also when an admin starts it), each rarity and its Pokémon in white.
  const head = `A Swarm invasion has begun at ${map} for the next ${mins >= 120 ? "2 hours" : `${mins} minutes`}! These Pokémon have taken over the route:`;
  const tierLines = swarmSummary(tiers).split("\n").filter(Boolean);
  await presence.publish("globalnotice", {
    text: `${head}\n\n${tierLines.join("\n")}`, color,
    segs: [[{ t: head, c: color === "purple" ? "purple" : "yellow", b: true }], ...tierLines.map((t) => [{ t, c: "white" }])],
  });
  setTimeout(async () => {
    // Only end THIS swarm: an admin may have stopped it already, or started another on the map.
    try { if (JSON.parse((await presence.hget("event:swarm", map)) ?? "null")?.until !== until) return; } catch { return; }
    void presence.hdel("event:swarm", map);
    void presence.publish("eventset", { kind: "swarm", map, until: 0 });
    void presence.publish("globalnotice", { text: `The Swarm at ${map} has ended.`, color: color === "purple" ? "purple" : "green" });
  }, mins * 60_000);
}

/** Start a Gold Rush on `map` for `mins` minutes: set presence, broadcast, chat notices
 *  (start + auto-end). Shared by the auto-scheduler and the admin /goldrush + /newgr. */
async function activateGoldRush(presence: any, map: string, mins: number, color = "event") {
  const until = Date.now() + mins * 60_000;
  await presence.hset("event:goldrush", map, String(until));
  await presence.publish("eventset", { kind: "goldrush", map, until });
  await presence.publish("globalnotice", { text: `A Gold Rush has begun at ${map}! For the next ${mins >= 120 ? `${Math.round(mins / 60)} hours` : mins === 60 ? "hour" : `${mins} minutes`}, rocks there are turning to Gold and the Regis appear twice as often.`, color: color === "purple" ? "purple" : "yellow" }); // yellow, like a Swarm
  setTimeout(async () => {
    if (Number(await presence.hget("event:goldrush", map)) !== until) return; // stopped or replaced by an admin
    void presence.hdel("event:goldrush", map);
    void presence.publish("eventset", { kind: "goldrush", map, until: 0 });
    void presence.publish("globalnotice", { text: `The Gold Rush at ${map} has ended.`, color: color === "purple" ? "purple" : "green" });
  }, mins * 60_000);
}

// Active Gold Rush maps (map → until-ms), kept in sync from the "eventset" feed so the wild
// money reward can be doubled synchronously at battle start (no async presence read).
const goldRushMaps = new Map<string, number>();
const GOLD_RUSH_MONEY_MULT = 2; // wild battles on the Gold Rush map pay double

// The tools every trainer is guaranteed (twin of the client's applyPlayer).
// The Altering Cave pass: one ticket, 24 hours. Twins of the client's alteringcave.ts.
const ALTERING_TICKET = "Altering Cave Ticket";
const ALTERING_MS = 24 * 3600_000;
// Wallets (admins only) whose NEXT casino spin is forced to the 777 jackpot — set by
// the admin /jackpot test command, consumed + cleared on that wallet's next spin. Only
// the flagged wallet is affected, so it never changes another player's spin.
const forceJackpotWallets = new Set<string>();
// True if a Gold Rush is active on `map` — matches an exact-map rush OR an area-keyed rush
// that covers this sub-map (e.g. a "Mt Moon" rush covers "Mt Moon E1"). The trailing space
// guards against "Route 1" matching "Route 10". Keeps the wild money reward in step with the
// area-keyed auto scheduler (and the client's Aerodactylite drops, which match the same way).
const onGoldRushMap = (map?: string) => {
  if (!map) return false;
  const now = Date.now();
  for (const [k, until] of goldRushMaps) if (until > now && (map === k || map.startsWith(k + " "))) return true;
  return false;
};

// Active Swarm maps (map → until-ms), synced from the "eventset" feed like goldRushMaps, so a
// battle can grant the Swarm +25% EXP synchronously. Area-matched (a route swarm has no
// sub-maps, but the trailing-space guard is harmless and consistent with Gold Rush).
const swarmMaps = new Map<string, number>();
const onSwarmMap = (map?: string) => {
  if (!map) return false;
  const now = Date.now();
  for (const [k, until] of swarmMaps) if (until > now && (map === k || map.startsWith(k + " "))) return true;
  return false;
};
// Active World Blessing (EXP), cached from the "blessingset" feed so a battle grant can fold in
// the global +5%/stack synchronously (the server twin of the client's worldExpMult).
let worldBless: { until: number; stacks: number } = { until: 0, stacks: 0 };
const currentWorldStacks = () => (worldBless.until > Date.now() ? worldBless.stacks : 0);
// The Altar of Experience (×2 EXP for everyone), cached the same way so a battle grant can fold it
// in synchronously — the server twin of the client's altarExpMult(). If these two disagreed the
// anti-cheat shadow would flag every single battle.
let altarExpUntil = 0;
const altarExpActive = () => altarExpUntil > Date.now();
// Quests are closed (shared quests.ts). PP_QUESTS=1 opens them: the room e2e sets it, so the
// machinery stays tested for the day they come back. Never set on the live server.
const questsOpen = () => QUESTS_OPEN || process.env.PP_QUESTS === "1";

// A single global auto-swarm scheduler (module singleton — LocalPresence is process-wide,
// so only the first room starts it). Every 3–6 h a fresh 2 h swarm begins on a random route.
let swarmSchedulerStarted = false;
// The automatic Swarms / Gold Rushes / Treasure Chests can be paused by an admin (Dev Panel; kept in
// world.json, so a restart keeps them paused). A paused loop keeps its rhythm; it just skips its turn.
function startSwarmScheduler(presence: any) {
  if (swarmSchedulerStarted) return;
  swarmSchedulerStarted = true;
  const run = () => {
    if (!getAutoPaused().swarm) { const { map, tiers } = pickSwarm(); void activateSwarm(presence, map, tiers, SWARM_DURATION_MS / 60_000); }
    setTimeout(run, nextSwarmGap());
  };
  setTimeout(run, nextSwarmGap()); // first swarm 3–6 h after boot (admins can /startswarm sooner)
}

// Treasure Chests (shared chests.ts, server chests.ts): one appears somewhere in the world every
// 1-2 hours. Module singleton, like the swarm. Nothing is announced: `/chests` says how many are
// out, and finding one is the game. `PP_CHEST_NOW=<map name>` puts one on that map at boot (tests).
const nextChestGap = () => (CHEST_GAP_MIN[0] + Math.random() * (CHEST_GAP_MIN[1] - CHEST_GAP_MIN[0])) * 60_000;
const chestMsg = (c: Chest) => ({ map: c.map, x: c.x, y: c.y, until: c.until });
function putChest(presence: any, onMap?: string): Chest | null {
  const c = spawnChest(Date.now(), onMap);
  if (c) void presence.publish("chestset", chestMsg(c));
  return c;
}
let chestSchedulerStarted = false;
function startChestScheduler(presence: any) {
  if (chestSchedulerStarted) return;
  chestSchedulerStarted = true;
  const run = () => { if (!getAutoPaused().chest) putChest(presence); setTimeout(run, nextChestGap()); };
  setTimeout(run, (10 + Math.random() * 10) * 60_000); // the first, 10-20 minutes after boot
  if (process.env.PP_CHEST_NOW) setTimeout(() => putChest(presence, process.env.PP_CHEST_NOW), 3000);
}

// The World Boss (worldboss.ts): one at a time, every 24-48 hours, on a random map. It stays until it
// is beaten (a 13,000,000 HP pool may take days), and the next one is timed from then.
let wbLastPublish = 0;
function wbPublic(): { species: string; name: string; map: string; hp: number; maxHp: number } | { next: number } {
  const b = worldBoss();
  return b ? { species: b.species, name: dexSpecies(b.species)?.name ?? b.species, map: b.map, hp: b.hp, maxHp: b.maxHp } : { next: nextBossAt() };
}
function announceBoss(presence: any, b: WorldBoss) {
  const sp = dexSpecies(b.species)?.name ?? b.species;
  console.log(`[worldboss] ${sp} appeared on ${b.map}`);
  void presence.publish("globalnotice", { text: `A World Boss has appeared! ${sp} is on ${b.map}. Trainers with a Power Ticket can find it there.`, color: "purple" });
  wbLastPublish = Date.now();
  void presence.publish("wbset", wbPublic());
}
function worldBossPoolPick(): string {
  const pool = bossPool(liveSeason);
  return pool[Math.floor(Math.random() * pool.length)];
}
let wbSchedulerStarted = false;
function startWorldBossScheduler(presence: any) {
  if (wbSchedulerStarted) return;
  wbSchedulerStarted = true;
  if (!worldBoss() && !nextBossAt()) scheduleNext();
  setInterval(() => {
    if (worldBoss() || !nextBossAt() || Date.now() < nextBossAt()) return;
    const b = spawnRandom(liveSeason);
    if (b) announceBoss(presence, b); else scheduleNext(); // no map to put it on: try again later
  }, 60_000).unref?.();
}

// The Ranked leaderboard, read from every save: kept for half a minute, and dropped when a match ends.
let tourNowOpened = false; // PP_TOUR_NOW is acted on once
let warNowOpened = false;  // and so is PP_WAR_NOW
// One board for each rated queue.
/** "Ranked and Random Battles highscores ... are updated hourly on the UI." */
const PVP_BOARD_MS = 3_600_000;
let pvpBoardCache: { at: number; rows: Record<PvpRatedMode, BoardRow[]> } | null = null;
function pvpBoard(now: number, mode: PvpRatedMode = "ranked"): BoardRow[] {
  if (!pvpBoardCache || now - pvpBoardCache.at > PVP_BOARD_MS) {
    const saves = allSaves() as any;
    pvpBoardCache = { at: now, rows: { ranked: board(saves, now, "ranked"), random: board(saves, now, "random") } };
  }
  return pvpBoardCache.rows[mode];
}

// Auto Gold Rush scheduler (module singleton). Every 6–12 h a 1-hour Gold Rush starts on a
// random Kanto mining area (keyed by AREA name so it covers all of a cave's sub-maps; the
// client matches by prefix). Only Kanto areas fire until more regions are published.
const GOLD_RUSH_AREAS = ["Mt Moon", "Rock Tunnel", "Seafoam Islands", "Hellfire Cavern", "Victory Road", "Cerulean Cave"];
const nextGoldRushGap = () => (6 + Math.random() * 6) * 3600_000; // 6–12 h
let goldRushSchedulerStarted = false;
function startGoldRushScheduler(presence: any) {
  if (goldRushSchedulerStarted) return;
  goldRushSchedulerStarted = true;
  const run = async () => {
    if (!getAutoPaused().goldrush) await activateGoldRush(presence, GOLD_RUSH_AREAS[Math.floor(Math.random() * GOLD_RUSH_AREAS.length)], 60);
    setTimeout(run, nextGoldRushGap());
  };
  setTimeout(run, nextGoldRushGap()); // first rush 6–12 h after boot
}

// ★ THE SEASONAL EVENTS (season.ts + the client's eventmaps.ts). Unlike the Swarm and the Gold
// Rush, a season is not rolled — it is simply what time of year it is. The server owns it because
// the server owns the CLOCK: computed browser-side, a player could open Christmas by changing their
// system date. An admin can force one with /season, which is also the only way to see Halloween in
// July.
//
// `event:season` in presence holds THE running event ({season, until}); with nothing set, NO event
// is running — there is no calendar to fall back to. What we publish is always a pair — the event,
// and the moment that answer expires — so a client can cache it and knows exactly how long for.
// (`until: 0` = the admin gave it no time limit; we publish a far-future date for it.)
interface SeasonState { season: Season | null; until: number; forced: boolean }

// How far out we say "this doesn't expire". An admin who opens an event without an [hours] limit
// gets a date the client will never reach, so its cached answer stays true until we say otherwise.
const NO_EXPIRY = 365 * 24 * 3600_000;

/** The running event as seasonNow() last read it, for code that cannot wait (a battle's drops). */
let liveSeason: Season | null = null;
async function seasonNow(presence: any): Promise<SeasonState> {
  const s = await readSeason(presence);
  liveSeason = s.season;
  return s;
}
async function readSeason(presence: any): Promise<SeasonState> {
  const raw = await presence.get("event:season");
  if (raw) {
    try {
      const o = JSON.parse(raw);
      // `until: 0` (or absent) = runs until an admin closes it. Otherwise it lapses on its own.
      const forever = !o?.until;
      if ((forever || o.until > Date.now()) && (o.season === null || isSeason(o.season)))
        return { season: o.season, until: forever ? Date.now() + NO_EXPIRY : o.until, forced: true };
    } catch { /* a corrupt override is no override */ }
  }
  // NO CALENDAR: with nothing set by an admin, no event is running — for everyone, all year.
  return { season: null, until: Date.now() + NO_EXPIRY, forced: false };
}

const seasonText = (s: SeasonState) => {
  if (!s.season) return "The seasonal event has ended. The isles are closed until the next one.";
  const name = SEASON_LABEL[s.season];
  // Halloween and Christmas own maps too, but nothing sails there yet — so their notice must not
  // promise a boat that does not exist.
  return hasIsles(s.season)
    ? `The ${name} event has begun! The ${name} isles are open — see the Sailor in the Vermilion Pokecenter to book a passage.`
    : `The ${name} event has begun!`;
};

/** Publish the live season to every room + client. Called at boot, whenever an admin opens or
 *  closes an event, and when a timed one lapses. `announce` stays quiet for the boot/no-op cases. */
async function publishSeason(presence: any, announce: boolean, color = "event") {
  const s = await seasonNow(presence);
  await presence.publish("seasonset", s);
  if (announce) await presence.publish("globalnotice", { text: seasonText(s), color });
}

// One global season watcher (module singleton, like the swarm/gold-rush loops). With no calendar it
// has only one job: expire an event an admin gave a time limit to. It sleeps until that moment —
// never more than a day at a time, so setTimeout can't overflow its 32-bit delay.
let seasonWatcherStarted = false;
function startSeasonWatcher(presence: any) {
  if (seasonWatcherStarted) return;
  seasonWatcherStarted = true;
  let last: Season | null | undefined;
  const tick = async () => {
    const s = await seasonNow(presence);
    const changed = last !== undefined && last !== s.season;
    last = s.season;
    await publishSeason(presence, changed); // only shout when it actually turned over
    const sleep = Math.max(60_000, Math.min(s.until - Date.now(), 24 * 3600_000));
    setTimeout(() => void tick(), sleep);
  };
  void tick();
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

interface JoinOptions {
  name?: string;
  map?: number;
  x?: number;
  y?: number;
  spectate?: boolean;
  token?: string;
  appearance?: string;
  lead?: number;
}

interface MoveMessage {
  map: number;
  x: number;
  y: number;
  direction: string;
  moving: boolean;
}

/** Swarm encounter tiers (matches the original SwarmDataModel: common..extremelyRare
 *  species lists). Sanitized to lowercase dex keys, capped so a payload can't bloat. */
function sanitizeTiers(t: any): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const k of ["common", "uncommon", "rare", "veryRare", "extremelyRare"]) {
    out[k] = Array.isArray(t?.[k])
      ? t[k].map((s: any) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "")).filter(Boolean).slice(0, 20)
      : [];
  }
  return out;
}
/** Active Gold Rush maps from the presence hash (map → until-ms), dropping expired. */
function activeGoldRush(h: Record<string, string> | null, now: number): { map: string; until: number }[] {
  return Object.entries(h ?? {}).map(([map, u]) => ({ map, until: +u })).filter((e) => e.until > now);
}
/** Active Swarms from the presence hash (map → JSON{until,tiers}), dropping expired. */
function activeSwarms(h: Record<string, string> | null, now: number): { map: string; until: number; tiers: any }[] {
  const out: { map: string; until: number; tiers: any }[] = [];
  for (const [map, v] of Object.entries(h ?? {})) {
    try { const o = JSON.parse(v); if (+o.until > now) out.push({ map, until: +o.until, tiers: o.tiers }); } catch { /* skip */ }
  }
  return out;
}
/** Global blessings from presence hash "blessing" (drop=until-ms, world=JSON{until,stacks}),
 *  zeroed once expired. World Blessing stacks 1–20 (+5% EXP each); Drop Rate is a single 2× flag. */
function activeBlessings(h: Record<string, string> | null, now: number): { drop: number; world: { until: number; stacks: number } } {
  const drop = +(h?.drop ?? 0);
  let world = { until: 0, stacks: 0 };
  try { const o = JSON.parse(h?.world ?? "{}"); if (+o.until > now) world = { until: +o.until, stacks: Math.max(0, Math.min(20, (+o.stacks) | 0)) }; } catch { /* none */ }
  return { drop: drop > now ? drop : 0, world };
}

// --- THE ALTARS ------------------------------------------------------------------------------
// A shared pot per altar, in presence (so every room instance sees the same one). Donate ₽ to fill
// it; at ALTAR_GOAL the whole server gets DOUBLE of something for an hour, and the pot resets. The
// donor keeps Philanthropist Points — the PP Shop's only currency, and its only source.
// See client/src/altar.ts for where this comes from in the original.
const ALTAR_GOAL = 1_000_000;
const ALTAR_DURATION_MS = 60 * 60 * 1000;
// What each deed pays: twice the original's (shared pp.ts).
const BOOST_PP: Record<string, number> = { honey: PP_HONEY, lure: PP_LURE }; // an hour of a better route, for everyone on it
const BLESSING_PP = { drop: PP_DROP_BLESSING, world: PP_WORLD_BLESSING };
type AltarKind = "exp" | "fishing" | "mining";
const ALTAR_KINDS: AltarKind[] = ["exp", "fishing", "mining"];
// The names must match the HUD and the donation window exactly (client/src/altar.ts) — a player
// should read the same words in the chat line, in the top-left HUD, and on the altar itself.
const ALTAR_TITLE: Record<AltarKind, string> = {
  exp: "Altar of Experience", fishing: "Altar of Fishing", mining: "Altar of Mining",
};
const ALTAR_EFFECT: Record<AltarKind, string> = {
  exp: "Double EXP", fishing: "Double Fishing XP", mining: "Double Mining XP",
};
type AltarState = { amount: number; until: number };
// ⚠ The pots live on DISK (worldstate.ts), not in presence. Colyseus runs on LocalPresence — plain
// process memory — so a restart or a deploy would silently zero three ₽1,000,000 community pots and
// eat everyone's donations. Presence is only how the change reaches other room instances.

/** Days of Gold Membership a "N Day/Week/Month/Year GM Ticket" grants (null if not a ticket). */
function gmTicketDays(name: string): number | null {
  const m = /^(\d+)\s*(day|week|month|year)s?\s+GM Ticket/i.exec(name.replace(/\s*\(untradeable\)$/i, "").trim());
  if (!m) return null;
  const n = +m[1], unit = m[2].toLowerCase();
  return n * (unit === "year" ? 365 : unit === "month" ? 30 : unit === "week" ? 7 : 1);
}

// Item Bomb reward pool = the Mystery Box COMMON tier (balls / vitamins / potions & revives).
// Each recipient rolls one entry; "qty" entries give a random count in that range.
const ITEM_BOMB_POOL: { item: string; qty?: [number, number] }[] = [
  { item: "Dive Ball" }, { item: "Fast Ball" }, { item: "Great Ball", qty: [5, 15] }, { item: "Level Ball" },
  { item: "Lure Ball" }, { item: "Moon Ball" }, { item: "Nest Ball" }, { item: "Net Ball" },
  { item: "Poke Ball", qty: [5, 15] }, { item: "Quick Ball" }, { item: "Repeat Ball" }, { item: "Ultra Ball", qty: [3, 8] },
  { item: "HP Up" }, { item: "Protein" }, { item: "Iron" }, { item: "Calcium" }, { item: "Zinc" }, { item: "Carbos" },
  { item: "Max Revive", qty: [1, 3] }, { item: "Potion", qty: [5, 15] }, { item: "Hyper Potion", qty: [2, 6] },
];
// Item Bomb RARE tier = the Mystery Box RARE list (tickets / boxes / IV-EV items). A recipient
// rolls this pool only ITEM_BOMB_RARE_CHANCE of the time, so rares are far scarcer than commons.
const ITEM_BOMB_RARE_POOL: { item: string; qty?: [number, number] }[] = [
  { item: "7 Day GM Ticket" }, { item: "30 Day GM Ticket" }, { item: "TM Box" }, { item: "Evolutional Stone Box" },
  { item: "World Blessing" }, { item: "IV Reset" }, { item: "EV Reset" }, { item: "Effort Brace" },
  { item: "Ability Capsule" }, { item: "Item Bomb" }, { item: "Pokemon Box" }, { item: "Ice Pokemon Box" },
];
const ITEM_BOMB_RARE_CHANCE = 0.05; // 5% of recipients roll the rare tier instead of the common one
function rollBombItem(): { item: string; qty: number } {
  const pool = Math.random() < ITEM_BOMB_RARE_CHANCE ? ITEM_BOMB_RARE_POOL : ITEM_BOMB_POOL;
  const e = pool[Math.floor(Math.random() * pool.length)];
  const qty = e.qty ? e.qty[0] + Math.floor(Math.random() * (e.qty[1] - e.qty[0] + 1)) : 1;
  return { item: e.item, qty };
}

/** One room instance per map. Authoritative store of player positions +
 *  server-authoritative wild battles (one active battle per client). */
// The stored saves are what shadow.ts works on once the server owns the inventory (PP_OWN).
setInventoryStore({ get: getSave, put: updateSave });

/** What a player is told when an NPC's reward is asked for from somewhere else. */
const NOT_AT_NPC = "You need to be standing next to them.";

/** What each wild encounter costs a Hunter Charm lead. */
const HUNTER_CHARM_FEE = 50;
/** May this player start a double or triple battle? Everyone once they are released; until then
 *  an admin (and a test server started with PP_MULTI=1). */
const multiAllowed = (rank: string | undefined): boolean => MULTI_BATTLES_OPEN || rank === "admin" || process.env.PP_MULTI === "1";
/** How long a /battle challenge waits for its answer. */
const CHALLENGE_MS = 60_000;

/** "If AFK for 45 mins you will be AFK kicked" (the original's guide). */
// PP_AFK_MS shortens it for the end-to-end test (server/e2e/features.ts); never set it on a real server.
const AFK_KICK_MS = Number(process.env.PP_AFK_MS) > 0 ? Number(process.env.PP_AFK_MS) : 45 * 60_000;

export class WorldRoom extends Room<{ state: WorldState }> {
  private battles = new Map<string, ServerBattle>();
  private identity = new Map<string, { wallet?: string; name: string; rank: Rank; gm: boolean; ip?: string; staff?: Staff }>();
  /** admin 3, global mod 2, mod 1, player 0 (staff.ts). */
  private levelOf(id?: { rank: Rank; staff?: Staff }): number { return id ? staffLevel(id.rank === "admin", id.staff) : 0; }
  // Champions already announced this process — a backstop against a client sending the notice twice
  // before its save (which is the durable record) has landed. See "notice:champion".
  private championAnnounced = new Set<string>();
  private milestoneAnnounced = new Set<string>();
  /** When each session last started a battle (the battle:start pace limit). */
  private battleStarts = new Map<string, number>();
  private lastWalk = new Map<string, number>();
  /** A chest:want for a map the player hadn't reached yet: answered on arrival. */
  private chestWant = new Map<string, number>();
  /** The trainer whose prize this battle pays, recorded as paid on a win (rematch.ts). */
  private prizeKeys = new Map<string, { key: string; kind: PrizeKind }>();
  /** The last shiny/legendary token-shop pull the server made for a session: notice:grant may announce it, once. */
  private pendingGrant = new Map<string, { name: string; shiny: boolean; legendary: boolean; at: number }>();
  // Pending gym prize for an in-progress trainer battle (granted server-side on a win).
  private gymPrizes = new Map<string, number>();
  /** The floor of a Battle Tower fight in progress, by session. Absent for every other battle. */
  private towerFloors = new Map<string, number>();
  /** When each session's swing timer started, and on which rock. */
  private mineStarts = new Map<string, { key: string; at: number }>();
  /** Rocks that came back Gold. Kept apart from mineRocks, which forgets a rock once it's back up. */
  private goldRocks = new Set<string>();
  /** The wild the server just put in a rock for this session, so its rarity is the server's too. */
  private rockEncounters = new Map<string, { species: string; level?: number; rarity: string; lle?: number; xp: number }>();
  /** The title at stake in a Champion battle the server checked and found honest, by session. */
  private championFights = new Map<string, string>();
  /** The badge at stake in a Gym Leader battle the server checked and found honest, by session. */
  private badgeFights = new Map<string, string>();
  /** Every connection's address as ip.ts reads it (spectators and admins too), for the "addr" message. */
  private addrs = new Map<string, string | undefined>();
  /** Open /battle challenges, by the challenged session: who asked, and until when. */
  private challenges = new Map<string, { from: string; until: number; size?: MultiSize }>();
  /** /trade: who asked whom (by the asked trainer's session), and the trades that are open
   *  (under both sessions). The offers are tradenet.ts's. */
  private tradeAsks = new Map<string, { from: string; until: number }>();
  private trades = new Map<string, { a: string; b: string; offers: Record<string, NetOffer> }>();
  /** sessionId → the story flag a win in the current battle leaves (Giovanni, Frosty). */
  private storyFights = new Map<string, string>();
  /** The map a battle started on, by session. */
  private battleMaps = new Map<string, string | undefined>();
  /** A wild battle's server-rolled flags, by session: its rewards are paid from these. */
  private wildInfo = new Map<string, { shiny: boolean; elite: boolean; rarity: string; species: string; dropBlessing: boolean; fished?: boolean; perfect?: boolean }>();
  /** The key item the trainer in this session's battle hands over if beaten (trainerdrops.ts). */
  private keyDrops = new Map<string, string>();
  /** sessionId → when a battle the server ran last ended in a loss (the trip home heals). */
  private lastLoss = new Map<string, number>();
  /** Items each session's saves just removed from the bag: see itemuse.ts. */
  private useCredits = new UseCredits();
  /** sessionId → when their line went into the water, or when they last hooked something. */
  private fishCasts = new Map<string, number>();
  // Shared mining-rock state so players on a map see each other's mines: "map:x,y" →
  // { until (respawn epoch ms), gold (returns as Gold?) }. In-memory per room instance.
  private mineRocks = new Map<string, { until: number; gold: boolean }>();
  // Shared Portable PCs: "map:x,y" → { until (epoch ms it expires) }. 1-hour heal/storage stations.
  private portablePCs = new Map<string, { until: number }>();

  /** A wallet's authoritative money, read from its save (the server-owned source). */
  private moneyOf(wallet?: string): number {
    return wallet ? Math.max(0, Number((getSave(wallet) as any)?.money ?? 0) | 0) : 0;
  }
  /** Is this session an admin? (The rank is the server's, set on join from the stored account.) */
  private isAdminSession(client: Client): boolean {
    return this.identity.get(client.sessionId)?.rank === "admin";
  }
  /** Something a modified client tried in a closed region (regionlock.ts). Logged once a minute
   *  per session, so a client that keeps trying can't flood the log. */
  private shutNoted = new Map<string, number>();
  private noteShut(client: Client, what: string, tag: "regionlock" | "pace" | "jump" | "shop" = "regionlock"): void {
    const now = Date.now(), key = `${client.sessionId}:${tag}`;
    if ((this.shutNoted.get(key) ?? 0) > now - 60_000) return;
    this.shutNoted.set(key, now);
    console.warn(`[${tag}] ${this.identity.get(client.sessionId)?.name ?? client.sessionId}: ${tag === "jump" || tag === "shop" ? "noted" : "refused"} ${what}${tag === "regionlock" ? " (closed region)" : ""}`);
  }
  /** Gold Membership active for this wallet? (server-owned `gmUntil` epoch ms on the save.) */
  private isGm(wallet?: string): boolean {
    return !!wallet && Date.now() < Number((getSave(wallet) as any)?.gmUntil ?? 0);
  }
  /** When this wallet's Gold Membership runs out (epoch ms; 0 = never had one). Drives /gmtime. */
  private gmUntilOf(wallet?: string): number {
    return wallet ? Number((getSave(wallet) as any)?.gmUntil ?? 0) : 0;
  }
  /** AFK kick (the original's guide: "If AFK for 45 mins you will be AFK kicked"). The last time each
   *  connection walked, chatted, battled or used something. */
  private lastActive = new Map<string, number>();
  private kickIdle(now = Date.now()) {
    for (const client of this.clients) {
      const last = this.lastActive.get(client.sessionId);
      if (last === undefined || now - last < AFK_KICK_MS) continue;
      const who = this.identity.get(client.sessionId);
      if (!who?.wallet) continue; // spectators and the not-yet-signed-in are not players
      this.lastActive.delete(client.sessionId);
      console.log(`[afk] kicked ${who.name ?? "?"} after ${Math.round((now - last) / 60_000)} min idle`);
      client.send("kicked", { reason: "afk" });
      setTimeout(() => { try { client.leave(4000); } catch { /* already gone */ } }, 250);
    }
  }

  /** Send a system chat notice to one client (same shape the gm/admin flows use). */
  // --- clans (shared clans.ts, server clans.ts) ------------------------------------------------
  /** What a player's clan window shows: their clan (or none), and an invitation waiting for them. */
  private clanState(wallet: string) {
    const inv = clans.inviteFor(wallet, Date.now());
    return {
      clan: clans.clanView(wallet, (w) => getName(w) ?? "?", (w) => !!this.clientOf(w)),
      invite: inv ? { clan: inv.clan.name, by: getName(inv.by) ?? "?" } : null,
      cost: CLAN_CREATE_COST,
      war: cwar.warView(wallet, Date.now()),
    };
  }
  /** What Clan Wars need from the room (clanwar.ts). */
  private warDeps(): cwar.WarDeps {
    const t = this.tourDeps();
    return {
      party: t.party, online: t.online, busy: t.busy, pay: t.pay,
      ip: (w) => { const cl = this.clientOf(w); return cl ? this.identity.get(cl.sessionId)?.ip : undefined; },
      name: (w) => getName(w) ?? "?",
      note: (w, text) => this.clientOf(w)?.send("tour:note", { text }),
      announce: t.announce,
      changed: (wallets) => this.clanPush(wallets),
      mvp: (w) => this.giveTreats(w, 2000, this.clientOf(w)), // "Clan Wars MVP will get rewarded 2000 Treats"
    };
  }
  /** Send these players their clan window afresh (everyone a change touched). */
  private clanPush(wallets: Iterable<string>) {
    for (const w of wallets) this.clientOf(w)?.send("clan:state", this.clanState(w));
  }
  /** Tell a clan's online members something. */
  private clanSay(clan: clans.Clan, text: string) {
    for (const w of Object.keys(clan.members)) { const cl = this.clientOf(w); if (cl) this.chatTo(cl, text, "green"); }
  }
  /** A clan member's wallet, from the name the roster shows. */
  private clanMember(clan: clans.Clan | undefined, name: unknown): string | undefined {
    const n = String(name ?? "").trim().toLowerCase();
    return clan && n ? Object.keys(clan.members).find((w) => (getName(w) ?? "").toLowerCase() === n) : undefined;
  }
  /** Change a player's money (server-owned) and tell them, if they are here. */
  private payMoney(wallet: string, delta: number) {
    const money = Math.max(0, this.moneyOf(wallet) + delta);
    updateSave(wallet, { money });
    this.clientOf(wallet)?.send("econ", { money });
  }

  /** A player's connection, wherever they are. */
  private clientOf(wallet: string): Client | undefined {
    return this.clients.find((cl) => this.identity.get(cl.sessionId)?.wallet === wallet);
  }

  /** What a tournament needs from the room (tournament.ts). */
  private tourDeps(): tour.TourDeps {
    const day = (now: number) => new Date(now).toISOString().slice(0, 10);
    return {
      party: (w) => projectInventory(getSave(w)).party,
      names: (w) => [getName(w) ?? "", String((getSave(w) as any)?.name ?? "")].filter(Boolean),
      online: (w) => {
        const cl = this.clientOf(w);
        return cl ? { sid: cl.sessionId, send: (type, msg) => { try { cl.send(type, msg); } catch { /* gone */ } } } : null;
      },
      busy: (sid) => this.battles.has(sid) || !!multi.multiOf(sid),
      pay: (w, items, text) => {
        const bag = { ...projectInventory(getSave(w)).bag };
        // A Coin Pouch is money, not a bag item (the original: "a Coin Pouch with 3kk money in it").
        const pouches = items.filter((it) => it.item === TOUR_COIN_POUCH).reduce((n, it) => n + it.qty, 0);
        items = items.filter((it) => it.item !== TOUR_COIN_POUCH);
        for (const it of items) bag[it.item] = (bag[it.item] ?? 0) + it.qty;
        updateSave(w, { bag });
        if (pouches) {
          const money = this.moneyOf(w) + pouches * TOUR_COIN_POUCH_MONEY;
          updateSave(w, { money });
          this.clientOf(w)?.send("econ", { money });
        }
        shadowGrant(w, items);
        this.clientOf(w)?.send("tour:grant", { items, text });
        console.log(`[tour] paid ${getName(w) ?? w.slice(0, 6)}: ${items.map((i) => `${i.qty}x ${i.item}`).join(", ")}`);
      },
      participation: (w, now, take) => {
        const used = (getSave(w) as any)?.tourPart === day(now);
        if (take && !used) updateSave(w, { tourPart: day(now) });
        return used;
      },
      champion: (w) => {
        const flags = withAll(storedFlags(getSave(w)), [TOUR_WIN_FLAG]);
        if (flags) updateSave(w, { flags });
        this.clientOf(w)?.send("tour:flag", { flag: TOUR_WIN_FLAG });
        this.giveTreats(w, 3000, this.clientOf(w)); // "Winning a tournament will reward the player with 3000 Treats"
      },
      announce: (text) => this.globalNotice(text, "event"),
    };
  }

  /** A player's standing in one rated queue. */
  private pvpStanding(wallet: string, now: number, mode: PvpRatedMode) {
    const rec = recordOf(getSave(wallet), now, mode);
    return {
      rating: rec.rating, played: rec.played, wins: rec.wins, losses: rec.losses,
      weekPlayed: rec.weekPlayed, weekNeed: PVP_WEEK_NEED[mode], placement: PVP_PLACEMENT,
      tier: pvpTier(rec.rating, rec.played).name,
      rank: pvpBoard(now, mode).find((r) => r.wallet === wallet)?.rank ?? null,
    };
  }
  /** A player's standing as the queue window shows it: Ranked, with Random's beside it. */
  private pvpView(wallet: string, now: number) {
    return { ...this.pvpStanding(wallet, now, "ranked"), random: this.pvpStanding(wallet, now, "random") };
  }

  /** A Battle Queue match ended. Ranked and Random: the ratings move and PvP Tokens are paid into
   *  the stored bags (shared pvp.ts). A cancelled match, and every Casual one, changes nothing. */
  /** A Focus Sash that worked in a match fought with the trainer's own team is used up, as in a
   *  wild battle. (Random hands out its teams: nothing of the trainer's is in it.) */
  private pvpSashes(match: pvp.Match) {
    if (match.mode === "random") return;
    match.seats.forEach((seat, i) => {
      const used = match.battle.sashesUsed(i);
      if (!used.length || !seat.wallet) return;
      const party = projectInventory(getSave(seat.wallet)).party.map((m) => ({ ...m }));
      const gone = used.filter((pid) => party[pid]?.heldItem === SASH);
      if (!gone.length) return;
      for (const pid of gone) party[pid].heldItem = undefined;
      updateSave(seat.wallet, { party });
      const inv = ownedInventory(seat.wallet);
      if (inv) seat.send("inv:sync", { party: inv.party, bag: inv.bag, storage: inv.storage, itemBox: inv.itemBox, why: "a Focus Sash was used up" });
    });
  }

  private pvpFinished(match: pvp.Match) {
    try { this.pvpSashes(match); } catch (e: any) { console.warn("[pvp] sash:", e?.message); }
    const mode = match.mode;
    // The Anniversary: "Winning a ranked PVP game (Tournaments, Battle Queue and Clan Wars) will
    // reward the player with 200 Treats", losing one 40 "as long as the game lasted at least 10 turn".
    const w = match.outcome && match.outcome.why !== "cancelled" ? match.outcome.winner : null;
    if (mode !== "casual" && w !== null && w !== undefined)
      match.seats.forEach((seat, i) => this.giveTreats(seat.wallet, w === i ? 200 : match.battle.turns() >= 10 ? 40 : 0, seat));
    if (mode === "tournament" || mode === "clanwar") return; // these pay for themselves (tournament.ts, clanwar.ts)
    if (!pvpRated(mode) || !match.outcome || match.outcome.why === "cancelled") return;
    const now = Date.now();
    const [a, b] = match.seats;
    const r = rankedResult(recordOf(getSave(a.wallet), now, mode), recordOf(getSave(b.wallet), now, mode), match.outcome.winner, match.battle.turns(), mode);
    noteMet(mode + ":" + a.wallet, mode + ":" + b.wallet, now);
    match.seats.forEach((seat, i) => {
      const tokens = r.tokens[i];
      const patch: Record<string, unknown> = { [PVP_SAVE_KEY[mode]]: r.records[i] };
      if (tokens > 0) {
        const bag = { ...projectInventory(getSave(seat.wallet)).bag };
        bag[PVP_TOKEN] = (bag[PVP_TOKEN] ?? 0) + tokens;
        patch.bag = bag;
      }
      updateSave(seat.wallet, patch);
      if (tokens > 0) shadowGrant(seat.wallet, [{ item: PVP_TOKEN, qty: tokens }]);
    });
    pvpBoardCache = null;
    match.seats.forEach((seat, i) => seat.send("pvp:result", { mode: match.mode, delta: r.delta[i], tokens: r.tokens[i], ...this.pvpView(seat.wallet, now) }));
    console.log(`[pvp] ${mode}: ${a.name} ${r.records[0].rating} (${r.delta[0] >= 0 ? "+" : ""}${r.delta[0]}, ${r.tokens[0]} tokens) vs ${b.name} ${r.records[1].rating} (${r.delta[1] >= 0 ? "+" : ""}${r.delta[1]}, ${r.tokens[1]} tokens), ${match.outcome.why}, turn ${match.battle.turns()}`);
  }

  /** The daily Ranked payout (01:00 UTC): PvP Tokens to the top of the board, by rank. */
  private pvpDaily() {
    const now = Date.now();
    pvpBoardCache = null;
    const paid = dailyPayout(pvpBoard(now));
    for (const p of paid) {
      const bag = { ...projectInventory(getSave(p.wallet)).bag };
      bag[PVP_TOKEN] = (bag[PVP_TOKEN] ?? 0) + p.tokens;
      updateSave(p.wallet, { bag });
      shadowGrant(p.wallet, [{ item: PVP_TOKEN, qty: p.tokens }]);
      void this.presence.publish("pvppaid", p);
    }
    console.log(`[pvp] daily payout: ${paid.length} players, ${paid.reduce((s, p) => s + p.tokens, 0)} tokens`);
  }

  /** A moderator's mute (admin:mod), stored on the save so it outlives a reconnect: the notice, or null. */
  private modMuted(id: { wallet?: string; rank: Rank } | undefined): string | null {
    if (!id?.wallet || id.rank === "admin") return null;
    const until = Number((getSave(id.wallet) as any)?.mutedUntil ?? 0);
    if (!(until > Date.now())) return null;
    return until >= MOD_FOREVER ? "You are muted by a moderator." : `You are muted by a moderator for another ${Math.ceil((until - Date.now()) / 60_000)} min.`;
  }

  /** Moderation by name: mute / unmute / kick / ban / unban (chat commands and the Dev Panel).
   *  Mutes and bans live on the target's save, so a reconnect or a restart keeps them; a ban refuses
   *  the join itself (onAuth). Admins can't be moderated. Every action is logged. */
  private moderate(adminName: string, action: string, rawName: string, minutesIn?: unknown, actorLevel = 3): { ok: boolean; text: string } {
    if (!mayModerate(actorLevel, action)) return { ok: false, text: "Your rank can't do that." };
    const name = String(rawName ?? "").trim().slice(0, 40);
    const target = name ? walletByName(name) : undefined;
    if (!target) return { ok: false, text: `No trainer named "${name}".` };
    // Only someone of a LOWER rank: a mod can't mute a global mod, nobody moderates an admin.
    const tLevel = staffLevel(isAdmin(target, getName(target) ?? undefined), getStaff(target));
    if (tLevel >= actorLevel) return { ok: false, text: tLevel >= 3 ? "Admins can't be moderated." : "You can't moderate staff of your own rank or higher." };
    const mins = Math.floor(Number(minutesIn));
    const until = Number.isFinite(mins) && mins > 0 ? Date.now() + Math.min(mins, 5_256_000) * 60_000 : MOD_FOREVER;
    const span = until >= MOD_FOREVER ? "until lifted" : `for ${Math.min(mins, 5_256_000)} min`;
    const who = getName(target) ?? name;
    if (action === "mute") { updateSave(target, { mutedUntil: until }); const tc = this.clientOf(target); if (tc) this.chatTo(tc, `You have been muted by a moderator ${span}.`, "red"); }
    else if (action === "unmute") updateSave(target, { mutedUntil: 0 });
    else if (action === "ban") { updateSave(target, { bannedUntil: until }); flushNow(); void this.presence.publish("modkick", target); }
    else if (action === "unban") updateSave(target, { bannedUntil: 0 });
    else if (action === "kick") void this.presence.publish("modkick", target);
    else return { ok: false, text: "Unknown moderation action." };
    console.log(`[mod] ${adminName} ${action} ${who}${action === "mute" || action === "ban" ? " " + span : ""}`);
    devLog(adminName, `${action} ${who}${action === "mute" || action === "ban" ? " " + span : ""}`);
    const done: Record<string, string> = { mute: `${who} is muted ${span}.`, unmute: `${who} can chat again.`, kick: `${who} was kicked.`, ban: `${who} is banned ${span} and was kicked.`, unban: `${who} is no longer banned.` };
    return { ok: true, text: done[action] };
  }

  /** Everything that can be running, for the Dev Panel's Events tab. */
  private async devEventState() {
    const now = Date.now();
    const p = this.presence;
    const [sw, gr, bl, honey, lure] = await Promise.all([p.hgetall("event:swarm"), p.hgetall("event:goldrush"), p.hgetall("blessing"), p.hgetall("boost:honey"), p.hgetall("boost:lure")]);
    const boosts = (h: Record<string, string> | null) => Object.entries(h ?? {}).map(([map, u]) => ({ map, until: Number(u) })).filter((b) => b.until > now);
    const season = await seasonNow(p);
    const war = cwar.warNow();
    const t = tour.tourNow();
    return {
      now,
      swarms: activeSwarms(sw, now).map((s) => ({ map: s.map, until: s.until })),
      goldrush: activeGoldRush(gr, now),
      x2: getX2(),
      season: season.season ? { season: season.season, until: (season as any).until ?? 0 } : null,
      blessings: activeBlessings(bl, now),
      altars: getAltars(now),
      boosts: { honey: boosts(honey), lure: boosts(lure) },
      chests: activeChests(now).map((c) => ({ id: c.id, map: c.mapName, region: c.region, x: c.x, y: c.y, until: c.until })),
      war: war ? { tier: war.tier, name: WAR_NAME[war.tier], end: war.end } : null,
      tour: t ? { format: t.format, name: TOUR_NAME[t.format], phase: t.phase, start: t.start, entrants: t.phase === "signup" ? t.signed.size : t.alive.length } : null,
      auto: getAutoPaused(),
      options: {
        swarmMaps: SWARM_MAPS, goldRushAreas: GOLD_RUSH_AREAS, chestMaps: chestMapsOpen(), seasons: ["easter", "summer", "halloween", "christmas", "anniversary"],
        warTiers: WAR_TIERS.map((x) => ({ id: x, name: WAR_NAME[x] })), tourFormats: TOUR_FORMATS.map((x) => ({ id: x, name: TOUR_NAME[x] })),
      },
    };
  }

  /** Start or stop any event (Dev Panel). The caller has checked admin rank and logs the result. */
  private async devEvent(admin: string, m: any): Promise<{ ok: boolean; text: string }> {
    const p = this.presence;
    const now = Date.now();
    const kind = String(m?.kind ?? ""), on = m?.action !== "stop";
    const mins = (def: number, max = 1440) => Math.max(1, Math.min(max, Math.floor(Number(m?.minutes) || def)));
    const map = String(m?.map ?? "").trim().slice(0, 60);
    const fmtMins = (n: number) => (n >= 120 && n % 60 === 0 ? `${n / 60} hours` : n === 60 ? "1 hour" : `${n} minutes`);
    switch (kind) {
      case "swarm": {
        if (!on) {
          if (!map) return { ok: false, text: "Which swarm?" };
          await p.hdel("event:swarm", map);
          await p.publish("eventset", { kind: "swarm", map, until: 0 });
          void p.publish("globalnotice", { text: `The Swarm at ${map} has ended.`, color: "green" });
          return { ok: true, text: `Stopped the Swarm at ${map}.` };
        }
        const n = mins(120);
        let target = map, tiers: SwarmTiers;
        if (!target) { const s = pickSwarm(); target = s.map; tiers = s.tiers; } else tiers = pickSwarmTiers();
        await activateSwarm(p, target, tiers, n);
        return { ok: true, text: `Started a Swarm at ${target} for ${fmtMins(n)}.` };
      }
      case "goldrush": {
        if (!on) {
          if (!map) return { ok: false, text: "Which Gold Rush?" };
          await p.hdel("event:goldrush", map);
          await p.publish("eventset", { kind: "goldrush", map, until: 0 });
          void p.publish("globalnotice", { text: `The Gold Rush at ${map} has ended.`, color: "green" });
          return { ok: true, text: `Stopped the Gold Rush at ${map}.` };
        }
        const n = mins(60);
        const target = map || GOLD_RUSH_AREAS[Math.floor(Math.random() * GOLD_RUSH_AREAS.length)];
        await activateGoldRush(p, target, n);
        return { ok: true, text: `Started a Gold Rush at ${target} for ${fmtMins(n)}.` };
      }
      case "x2shiny": case "x2legend": {
        const k = kind === "x2shiny" ? "shiny" : "legend";
        const before = getX2()[k];
        const s = setX2(k, on);
        await p.publish("x2set", s);
        if (before !== s[k]) this.globalNotice(`${X2_LABEL[k]} event ${s[k] ? "has started!" : "has ended."}`, "yellow");
        return { ok: true, text: `${X2_LABEL[k]} is ${on ? "on" : "off"}.` };
      }
      case "season": {
        if (!on) { await p.del("event:season"); await publishSeason(p, true); return { ok: true, text: "Closed the seasonal event." }; }
        const season = String(m?.season ?? "");
        if (!isSeason(season)) return { ok: false, text: "Pick a season." };
        const hours = Math.max(0, Math.min(720, Math.floor(Number(m?.hours) || 0)));
        await p.set("event:season", JSON.stringify({ season, until: hours ? now + hours * 3600_000 : 0 }));
        await publishSeason(p, true);
        return { ok: true, text: `Opened ${SEASON_LABEL[season]}${hours ? ` for ${hours} h` : " (until you close it)"}.` };
      }
      case "drop": {
        const cur = activeBlessings(await p.hgetall("blessing"), now);
        if (!on) {
          await p.hdel("blessing", "drop");
          await p.publish("blessingset", { drop: 0, world: cur.world });
          return { ok: true, text: "Drop Rate Blessing off." };
        }
        const n = mins(60);
        const until = now + n * 60_000;
        await p.hset("blessing", "drop", String(until));
        await this.blessedBy("drop", admin);
        await p.publish("blessingset", { drop: until, world: cur.world });
        return { ok: true, text: `Drop Rate Blessing on for ${fmtMins(n)}.` };
      }
      case "world": {
        const cur = activeBlessings(await p.hgetall("blessing"), now);
        if (!on) {
          await p.hdel("blessing", "world");
          await p.publish("blessingset", { drop: cur.drop, world: { until: 0, stacks: 0 } });
          return { ok: true, text: "World Blessing off." };
        }
        const n = mins(60);
        const stacks = Math.max(1, Math.min(20, Math.floor(Number(m?.stacks) || 1)));
        const world = { until: now + n * 60_000, stacks };
        await p.hset("blessing", "world", JSON.stringify(world));
        await this.blessedBy("world", admin);
        await p.publish("blessingset", { drop: cur.drop, world });
        return { ok: true, text: `World Blessing +${stacks * 5}% EXP for ${fmtMins(n)}.` };
      }
      case "altar": {
        const k = String(m?.altar ?? "") as AltarKind;
        if (!ALTAR_KINDS.includes(k)) return { ok: false, text: "Which altar?" };
        const a = getAltars(now)[k];
        const n = mins(60);
        const saved = setAltar(k, { amount: a.amount, until: on ? now + n * 60_000 : 0 });
        if (on) await this.blessedBy(k, admin);
        await p.publish("altarset", saved);
        this.globalNotice(on ? `The ${ALTAR_TITLE[k]} is blessed! ${ALTAR_EFFECT[k]} for EVERYONE for ${fmtMins(n)}!` : `The ${ALTAR_TITLE[k]}'s blessing has ended.`, "yellow");
        return { ok: true, text: on ? `${ALTAR_TITLE[k]}: ${ALTAR_EFFECT[k]} for ${fmtMins(n)}.` : `${ALTAR_TITLE[k]} off.` };
      }
      case "honey": case "lure": {
        if (!map) return { ok: false, text: "Type a map name." };
        const named = mapNamed(map);
        if (on && !named) return { ok: false, text: `No map called "${map}".` };
        const mapName = (named as any)?.name ?? map;
        const label = kind === "lure" ? "Shiny Lure" : "Honey";
        if (!on) { await p.hdel(`boost:${kind}`, map); await p.publish("boostset", { kind, map, until: 0 }); return { ok: true, text: `Took the ${label} off ${map}.` }; }
        const n = mins(60);
        const until = now + n * 60_000;
        await p.hset(`boost:${kind}`, mapName, String(until));
        await p.publish("boostset", { kind, map: mapName, until });
        this.globalNotice(kind === "lure" ? `A Shiny Lure is set on ${mapName}: shinies are drawn there for ${fmtMins(n)}!` : `Honey is spread across ${mapName}: uncommon and rarer Pokémon appear 25% more often there for ${fmtMins(n)}!`, "yellow");
        return { ok: true, text: `${label} on ${mapName} for ${fmtMins(n)}.` };
      }
      case "chest": {
        if (on) {
          const c = putChest(p, map || undefined);
          return c ? { ok: true, text: `Put a Treasure Chest on ${c.mapName} at ${c.x},${c.y}.` } : { ok: false, text: "No chest could be placed there." };
        }
        const gone = m?.id != null ? [removeChest(Number(m.id))].filter((c): c is NonNullable<typeof c> => !!c) : activeChests(now);
        for (const c of gone) await p.publish("chestgone", { map: c.map, x: c.x, y: c.y });
        if (m?.id == null) clearChests();
        return gone.length ? { ok: true, text: `Removed ${gone.length} Treasure Chest${gone.length === 1 ? "" : "s"}.` } : { ok: false, text: "No chest to remove." };
      }
      case "war": {
        if (!on) return cwar.endWarNow(now) ? { ok: true, text: "Ended the Clan War (any match still being fought finishes first)." } : { ok: false, text: "There is no Clan War on." };
        const tier = WAR_TIERS.find((x) => x === String(m?.tier ?? ""));
        if (!tier) return { ok: false, text: "Pick a tier." };
        const n = mins(40, 240);
        return cwar.startWar(tier, now + n * 60_000, now) ? { ok: true, text: `Started the ${WAR_NAME[tier]} Clan War for ${fmtMins(n)}.` } : { ok: false, text: "A Clan War is already on." };
      }
      case "tour": {
        if (!on) { const err = tour.cancelTournament(); return err ? { ok: false, text: err } : { ok: true, text: "Cancelled the tournament." }; }
        const format = TOUR_FORMATS.find((x) => x === String(m?.format ?? ""));
        if (!format) return { ok: false, text: "Pick a tournament type." };
        const n = mins(10, 120);
        return tour.openTournament(format, now + n * 60_000, now) ? { ok: true, text: `Opened sign-up for the ${TOUR_NAME[format]} Tournament; it starts in ${fmtMins(n)}.` } : { ok: false, text: "A tournament is already open or running." };
      }
      case "auto": {
        const which = String(m?.which ?? "");
        if (which !== "swarm" && which !== "goldrush" && which !== "chest") return { ok: false, text: "Which automatic event?" };
        setAutoPaused(which, !on);
        const label = { swarm: "Swarms", goldrush: "Gold Rushes", chest: "Treasure Chests" }[which];
        return { ok: true, text: `Automatic ${label} ${on ? "resumed" : "paused (until you resume them)"}.` };
      }
    }
    return { ok: false, text: "Unknown event." };
  }

  private chatTo(c: Client, text: string, color: string) {
    c.send("chat", { id: "", name: "", text, color, channel: "system", notice: true });
  }

  /** Trainers currently online (excludes spectators, who have no player entry). */
  private onlineCount(): number { return this.state.players.size; }

  /** An intent sent from somewhere other than beside its NPC (npccheck.ts) is reported. Returns
   *  true when it is also to be REFUSED: only with `PP_ENFORCE` on, and never for an admin. */
  private checkAtNpc(client: Client, fits: (n: NpcLike) => boolean, who: string, doing: string): boolean {
    const refuse = enforces("npc");
    if (!shadowEnabled() && !refuse) return false;
    const p = this.state.players.get(client.sessionId);
    const problem = npcProblem(p?.map, p ? { x: p.x, y: p.y } : undefined, fits, who);
    if (!problem) return false;
    const id = this.identity.get(client.sessionId);
    const stop = refuse && id?.rank !== "admin";
    console.warn(`[npccheck] ${id?.name}: ${doing}, but ${problem}${stop ? " (refused)" : ""}`);
    return stop;
  }

  private busyFor(sid: string): boolean { return this.battles.has(sid) || !!pvp.matchOf(sid) || !!multi.multiOf(sid); }

  /** The Global Market as one trainer sees it: what matches their search, their own listings and sales. */
  private sendMarket(client: Client, wallet: string, q: unknown): void {
    this.settleAuctions();
    const query = String(q ?? "").slice(0, 80), now = Date.now();
    // An auction shows its top bid and bidder's NAME (never a wallet) and the time left in ms,
    // so the client's own clock doesn't matter.
    const view = (l: MarketListing) => ({
      id: l.id, price: l.price, seller: l.sellerName, mine: l.seller === wallet, item: l.item, mon: l.mon,
      auction: l.auction ? { bid: l.auction.bid ?? 0, bidder: l.auction.bidderName ?? "", top: l.auction.bidder === wallet, left: Math.max(0, l.auction.ends - now) } : undefined,
    });
    const sold = (getSave(wallet) as any)?.marketSold;
    client.send("market:list", {
      q: query, rows: searchMarket(query).map(view), auctions: searchMarket(query, true, now).map(view),
      mine: listingsOf(wallet).map(view), sold: Array.isArray(sold) ? sold : [],
      money: this.moneyOf(wallet), fee: MARKET_FEE, max: MARKET_MAX_LISTINGS, hours: [AUCTION_MIN_HOURS, AUCTION_MAX_HOURS],
    });
  }
  /** The market gives money back (an outbid or cancelled auction bid): stored at once, and the
   *  trainer is told if they are online here. */
  private marketRefund(r: Refund | undefined, label: string, why: string): void {
    if (!r) return;
    const money = this.moneyOf(r.wallet) + r.amount;
    updateSave(r.wallet, { money });
    const c = this.clients.find((x) => this.identity.get(x.sessionId)?.wallet === r.wallet);
    if (c) { c.send("econ", { money }); this.chatTo(c, `${why} ${label}: your ₽${r.amount.toLocaleString("en-US")} bid was returned.`, "gold"); }
  }
  /** Close every auction whose time is up: the good goes to the top bidder's Item Box and the
   *  seller is paid (less the fee), or it goes back to the seller if nobody bid. Runs on a timer
   *  and before the market is shown. */
  private settleAuctions(): void {
    for (const l of endedAuctions()) {
      const label = listingLabel(l), a = l.auction!;
      const online = (w: string) => this.clients.find((x) => this.identity.get(x.sessionId)?.wallet === w);
      if (a.bidder && a.bid) {
        const inv = projectInventory(getSave(a.bidder));
        deliverListing(l, inv);
        updateSave(a.bidder, { itemBox: inv.itemBox });
        const earned = sellerProceeds(a.bid), sellerMoney = this.moneyOf(l.seller) + earned;
        updateSave(l.seller, { money: sellerMoney, marketSold: withSale(getSave(l.seller), { at: Date.now(), label, price: a.bid, earned, buyer: a.bidderName ?? "" }) });
        console.log(`[market] auction #${l.id} ${label}${l.mon ? ` [${l.mon.uid}]` : ""} won by ${a.bidderName} (${a.bidder.slice(0, 6)}…) for ${a.bid}; ${l.sellerName} (${l.seller.slice(0, 6)}…) got ${earned}`);
        const w = online(a.bidder);
        if (w) { this.sendInventory(w, a.bidder, ""); this.chatTo(w, `You won the auction for ${label} with ₽${a.bid.toLocaleString("en-US")}. Check your Item Box.`, "gold"); }
        const s = online(l.seller);
        if (s) { s.send("econ", { money: sellerMoney }); this.chatTo(s, `Your auction for ${label} sold to ${a.bidderName} for ₽${a.bid.toLocaleString("en-US")}. You received ₽${earned.toLocaleString("en-US")}.`, "gold"); }
      } else {
        const inv = projectInventory(getSave(l.seller));
        deliverListing(l, inv);
        updateSave(l.seller, { itemBox: inv.itemBox });
        console.log(`[market] auction #${l.id} ${label} ended with no bids; back to ${l.sellerName}`);
        const s = online(l.seller);
        if (s) { this.sendInventory(s, l.seller, ""); this.chatTo(s, `Nobody bid on your auction for ${label}. It is back in your Item Box.`, "gray"); }
      }
    }
  }
  /** May this trainer use the market right now? Says why not. */
  private marketBlocked(client: Client): string | null {
    if (!ownsInventory()) return "The Global Market is not open yet.";
    if (this.busyFor(client.sessionId)) return "Finish your battle first.";
    if (this.trades.has(client.sessionId)) return "Finish your trade first.";
    return null;
  }

  /** Both sides of a trade are shown both offers. `note` goes to `noteTo` (or to both). */
  private pushTrade(t: { a: string; b: string; offers: Record<string, NetOffer> }, note?: string, noteTo?: string): void {
    for (const [me, other] of [[t.a, t.b], [t.b, t.a]]) {
      const c = this.clients.find((x) => x.sessionId === me);
      const mine = this.identity.get(me), theirs = this.identity.get(other);
      if (!c || !mine?.wallet || !theirs?.wallet) continue;
      c.send("trade:state", {
        with: theirs.name, money: this.moneyOf(mine.wallet),
        mine: offerView(projectInventory(getSave(mine.wallet)), t.offers[me]),
        theirs: offerView(projectInventory(getSave(theirs.wallet)), t.offers[other]),
        ...(note && (!noteTo || noteTo === me) ? { note } : {}),
      });
    }
  }
  private endTrade(t: { a: string; b: string }, message: string, done = false): void {
    for (const sid of [t.a, t.b]) {
      this.trades.delete(sid);
      this.clients.find((x) => x.sessionId === sid)?.send("trade:end", { message, done });
    }
  }
  /** This trainer's open trade (and any request waiting on them) is called off. */
  private dropTrade(sid: string, why: string): void {
    this.tradeAsks.delete(sid);
    const t = this.trades.get(sid);
    if (t) this.endTrade(t, why);
  }
  /** /accept, when what is waiting is a trade request. False when there is none. */
  private acceptTrade(client: Client): boolean {
    const ask = this.tradeAsks.get(client.sessionId);
    if (!ask) return false;
    this.tradeAsks.delete(client.sessionId);
    const from = this.clients.find((c) => c.sessionId === ask.from);
    const a = from ? this.identity.get(from.sessionId) : undefined, b = this.identity.get(client.sessionId);
    if (ask.until < Date.now() || !from || !a?.wallet || !b?.wallet) { this.chatTo(client, "That trade request has run out.", "gray"); return true; }
    const busy = (sid: string) => this.busyFor(sid) || this.trades.has(sid);
    if (busy(from.sessionId) || busy(client.sessionId)) { this.chatTo(client, "One of you is busy.", "red"); return true; }
    for (const w of [a.wallet, b.wallet]) { // an offer names a Pokémon by its uid
      const inv = projectInventory(getSave(w));
      const mons = [...inv.party, ...inv.storage];
      if (mons.some((m) => !m.uid)) { ensureUids(mons); updateSave(w, { party: inv.party, storage: inv.storage }); }
    }
    const t = { a: from.sessionId, b: client.sessionId, offers: { [from.sessionId]: emptyNetOffer(), [client.sessionId]: emptyNetOffer() } };
    this.trades.set(t.a, t); this.trades.set(t.b, t);
    this.pushTrade(t);
    return true;
  }
  private declineTrade(client: Client): boolean {
    const ask = this.tradeAsks.get(client.sessionId);
    if (!ask) return false;
    this.tradeAsks.delete(client.sessionId);
    const from = this.clients.find((c) => c.sessionId === ask.from);
    if (from && ask.until > Date.now()) this.chatTo(from, `${this.identity.get(client.sessionId)?.name ?? "They"} declined your trade request.`, "gray");
    this.chatTo(client, "Trade request declined.", "gray");
    return true;
  }

  /** Anniversary Treats for something other than a wild battle (wilddrops.ts pays those): "a Battle
   *  Tower Trainer 5, a Tycoon 10", "any rock 1, a Gold Rock 9 more, 2 more in a Gold Rush", "a
   *  Treasure Chest 500", ranked PvP "200" for a win and "40" for a loss of "at least 10 turns". */
  private giveTreats(wallet: string | undefined, qty: number, to?: { send: (type: string, m: unknown) => void }): void {
    if (!wallet || qty <= 0 || liveSeason !== "anniversary") return;
    const bag = { ...projectInventory(getSave(wallet)).bag };
    bag["Anniversary Treat"] = (bag["Anniversary Treat"] ?? 0) + qty;
    updateSave(wallet, { bag });
    shadowGrant(wallet, [{ item: "Anniversary Treat", qty }]);
    const inv = ownedInventory(wallet);
    if (inv && to) to.send("inv:sync", { party: inv.party, bag: inv.bag, storage: inv.storage, itemBox: inv.itemBox, why: `${qty} Anniversary Treat${qty === 1 ? "" : "s"}` });
  }

  /** The live Treasure Chests on one map, to one client. */
  private sendChests(client: Client, map: number): void {
    const here = activeChests(Date.now()).filter((c) => c.map === map).map(chestMsg);
    if (here.length) client.send("chest:sync", { map, chests: here });
  }

  /** Send a client the stored inventory to adopt. Only means anything once the server owns it. */
  private sendInventory(client: Client, wallet: string | undefined, why: string): void {
    const inv = ownedInventory(wallet);
    if (inv) client.send("inv:sync", { party: inv.party, bag: inv.bag, storage: inv.storage, itemBox: inv.itemBox, why });
  }

  /** A player says they used an item whose effect the server applies (one of `items`). Only true
   *  if the server can see it go: see itemuse.ts. Returns the item used, or null (refused, logged). */
  private spendItem(client: Client, items: string[], what: string): string | null {
    const id = this.identity.get(client.sessionId);
    const got = id?.wallet ? takeAnyForUse(this.useCredits, client.sessionId, projectInventory(getSave(id.wallet)).bag, items, Date.now()) : null;
    if (!id?.wallet || !got) {
      console.warn(`[usecheck] ${id?.name ?? client.sessionId}: ${what} without the item`);
      client.send("chat", { id: "", name: "", text: `You have no ${items[0]}.`, color: "red", channel: "system", notice: true });
      return null;
    }
    if (got.bag) updateSave(id.wallet, { bag: got.bag });
    shadowSpent(id.wallet, got.item, 1);
    return got.item;
  }

  /** Pay Philanthropist Points. SERVER-OWNED, like money — the client can only ever be told.
   *
   *  PP is earned by doing something for OTHER players; that is the whole point of the name. The
   *  Altars are one way (you fund a blessing for the entire server). These items are the other:
   *  an Item Bomb hands presents to strangers, a Portable PC leaves a free healing station in the
   *  world for anyone to use. So they pay you back in exactly the currency the deed earns.
   *
   *  The two Bombs scale with how many people are online — the more trainers your gift reaches,
   *  the more it was worth. */
  private grantPp(client: Client, amount: number, deed: string, kind?: Deed) {
    const id = this.identity.get(client.sessionId);
    if (!id?.wallet || !(amount > 0)) return;
    const save = (getSave(id.wallet) as any) ?? {};
    const pp = Math.max(0, (+save.pp || 0)) + Math.floor(amount);
    // The Philanthropist achievements count every point ever earned; Generosity the kinds of deed.
    const ppEarned = ppEarnedOf(save) + Math.floor(amount);
    const deeds = kind && !deedsOf(save).includes(kind) ? [...deedsOf(save), kind] : deedsOf(save);
    updateSave(id.wallet, { pp, ppEarned, deeds });
    client.send("econ", { money: this.moneyOf(id.wallet), pp, ppEarned, deeds, credits: creditsOf(getSave(id.wallet)) });
    this.chatTo(client, `${deed} — you earned ${Math.floor(amount).toLocaleString()} Philanthropist Points.`, "green");
  }
  /** A wallet's Item Box as a fresh mutable copy (merge-safe — never drops other save fields). */
  private itemBoxOf(wallet: string): ItemBox {
    const b = (getSave(wallet) as any)?.itemBox;
    return b && typeof b === "object"
      ? { items: [...(b.items ?? [])], pokemon: [...(b.pokemon ?? [])] }
      : { items: [], pokemon: [] };
  }
  /** Resolve a player NAME (case-insensitive) to their wallet + online client (if any).
   *  Prefers an online session; falls back to any saved wallet by name (offline). */
  private resolveTarget(name: string): { wallet?: string; online?: Client } {
    const n = name.trim();
    if (!n) return {};
    for (const c of this.clients) {
      const ci = this.identity.get(c.sessionId);
      if (ci?.name.toLowerCase() === n.toLowerCase()) return { wallet: ci.wallet, online: c };
    }
    return { wallet: walletByName(n) };
  }
  /** Who started a blessing (drop / world / exp / fishing / mining): the HUD shows "(name, ends)". */
  private async blessedBy(kind: string, name: string) {
    await this.presence.hset("blessing:by", kind, name.slice(0, 40));
    await this.presence.publish("blessbyset", { [kind]: name.slice(0, 40) });
  }
  /** Publish a global encounter notice to every player across all room instances. */
  private globalNotice(text: string, color: "yellow" | "purple" | "event") {
    void this.presence.publish("globalnotice", { text, color });
  }
  // --- the World Boss (worldboss.ts) -----------------------------------------------------------
  /** "Your damage to the World Boss: …" with the prize tier it has reached, for the end of a fight. */
  private wbDamageLine(wallet: string | undefined): string[] {
    if (!wallet) return [];
    const d = damageOf(wallet), t = tierOf(d), next = WB_TIERS[t];
    return [`Your damage to the World Boss: ${d.toLocaleString("en-US")} (prize tier ${t} of ${WB_TIERS.length}${next ? `; next at ${next.toLocaleString("en-US")}` : ""}).`];
  }
  /** The HUD's line, to everyone: the boss as it stands, at most every 10 seconds while it is hit. */
  private wbPublishSoon() {
    const now = Date.now();
    if (now - wbLastPublish < 10_000) return;
    wbLastPublish = now;
    void this.presence.publish("wbset", wbPublic());
  }
  /** The boss is down: prizes worked out, everyone told, prizes handed to those online (every room
   *  delivers to its own players: "wbdone"). */
  private wbKilled(wallet: string, name: string) {
    const done = finishBoss(wallet);
    if (!done) return;
    const sp = dexSpecies(done.boss.species)?.name ?? done.boss.species;
    console.log(`[worldboss] ${sp} defeated on ${done.boss.map}; final blow ${name}; ${done.prizes.length} trainers hit it`);
    const top = done.prizes.slice(0, 3).map((p, i) => `${i + 1}. ${p.name} (${p.damage.toLocaleString("en-US")})`).join("   ");
    this.globalNotice(`${name} dealt the final blow! The World Boss ${sp} has been defeated!`, "purple");
    if (top) this.globalNotice(`Most damage: ${top}`, "purple");
    void this.presence.publish("wbdone", { species: sp, prizes: done.prizes.map((p) => ({ wallet: p.wallet, damage: p.damage, items: p.items })) });
    wbLastPublish = Date.now();
    void this.presence.publish("wbset", wbPublic());
  }

  /** Publish a rich multi-segment global notice (colored/bold lines) to every player. */
  private globalNoticeSegs(segs: { t: string; c?: string; b?: boolean }[][]) {
    void this.presence.publish("globalnotice", { segs });
  }

  /** Message budget per session (security follow-up 2026-12-08): a token bucket. An honest client
   *  never comes near it; a flood is dropped, and a session that keeps flooding is disconnected. */
  private msgBudget = new Map<string, { tokens: number; at: number; dropped: number; since: number }>();
  private flooded(client: Client): boolean {
    const now = Date.now();
    let b = this.msgBudget.get(client.sessionId);
    if (!b) { b = { tokens: MSG_BURST, at: now, dropped: 0, since: now }; this.msgBudget.set(client.sessionId, b); }
    b.tokens = Math.min(MSG_BURST, b.tokens + ((now - b.at) / 1000) * MSG_RATE);
    b.at = now;
    if (b.tokens >= 1) { b.tokens -= 1; return false; }
    if (now - b.since > 10_000) { b.dropped = 0; b.since = now; }
    if (++b.dropped === 1) console.warn(`[flood] ${this.identity.get(client.sessionId)?.name ?? client.sessionId}: over ${MSG_RATE} messages a second, dropping`);
    if (b.dropped === MSG_KICK_AFTER) { console.warn(`[flood] ${this.identity.get(client.sessionId)?.name ?? client.sessionId}: still flooding, disconnected`); try { client.leave(4002); } catch { /* gone */ } }
    return true;
  }

  override onCreate() {
    // Every handler below goes through the flood guard (registered before any of them).
    {
      const register = this.onMessage.bind(this) as any;
      // Colyseus: onMessage(type, callback, validate?), the client always first in the callback.
      (this as any).onMessage = (type: any, cb: (...a: any[]) => any, validate?: any) =>
        register(type, (client: Client, ...rest: any[]) => (this.flooded(client) ? undefined : cb(client, ...rest)), validate);
    }
    this.state = new WorldState();

    // Global online count, shared across every map's room instance via Colyseus
    // presence. Each room broadcasts the latest total to its own clients so the
    // HUD shows everyone online in the game, not just this map.
    this.listen("online:count", (n: number) => this.broadcast("online", n));

    // The Social panel's "Online" list: a client asks for the full cross-instance
    // roster (name + Gold-Membership + admin flags) and we reply with the presence
    // hash that onJoin/onLeave keep in sync (parallel to the "online" count set).
    this.onMessage("online:list", (client: Client) => {
      void this.presence.hgetall("online:roster").then((h) => {
        const list = Object.values(h ?? {})
          .map((v) => { try { return JSON.parse(v); } catch { return null; } })
          .filter(Boolean);
        client.send("online:list", list);
      });
    });

    // Friends / Ignore (social.ts). The lists are the server's; the client sees names only.
    const onlineNames = async () => {
      const h = await this.presence.hgetall("online:roster");
      const set = new Set<string>();
      for (const v of Object.values(h ?? {})) { try { const n = JSON.parse(v)?.name; if (n) set.add(String(n).toLowerCase()); } catch { /* skip */ } }
      return set;
    };
    const sendSocial = async (client: Client, wallet: string) => client.send("social:state", social.socialView(wallet, await onlineNames()));
    const isAdminWallet = (w: string) => rankOf(w) === "admin";
    this.onMessage("social:get", (client: Client) => {
      const w = this.identity.get(client.sessionId)?.wallet;
      if (w) void sendSocial(client, w);
    });
    for (const op of ["add", "remove"] as const) {
      this.onMessage(`social:${op}`, (client: Client, m: { list?: string; name?: string }) => {
        const w = this.identity.get(client.sessionId)?.wallet;
        if (!w) return;
        const list: social.SocialList = m?.list === "ignored" ? "ignored" : "friends";
        const r = op === "add" ? social.addTo(w, list, String(m?.name ?? ""), isAdminWallet) : social.removeFrom(w, list, String(m?.name ?? ""));
        if (r.error) this.chatTo(client, r.error, "red");
        else this.chatTo(client, list === "friends"
          ? (op === "add" ? `${r.name} is now on your friends list.` : `${r.name} was removed from your friends list.`)
          : (op === "add" ? `You are ignoring ${r.name}.` : `You are no longer ignoring ${r.name}.`), "green");
        void sendSocial(client, w);
      });
    }
    // The Dev Panel (devpanel.ts; client/src/devpanel.ts). Admin rank is re-checked on every message.
    const devMsg = (type: string, run: (client: Client, admin: string, m: any) => void | Promise<void>) =>
      this.onMessage(type, (client: Client, m: any) => {
        const id = this.identity.get(client.sessionId);
        if (id?.wallet && id.rank === "admin") void run(client, id.name, m ?? {});
      });
    // The Players tab is also the GLOBAL MODERATORS' Staff Panel (staff.ts): search, look, moderate.
    const staffMsg = (type: string, run: (client: Client, who: string, m: any, level: number) => void | Promise<void>) =>
      this.onMessage(type, (client: Client, m: any) => {
        const id = this.identity.get(client.sessionId);
        const level = this.levelOf(id);
        if (id?.wallet && mayView(level)) void run(client, id.name, m ?? {}, level);
      });
    keepDevLog(); // the Log tab survives a restart (devlog.json in the data folder)
    keepStaff(); // mods and global mods (staff.json in the data folder)
    keepActivity(); // chat + trade logs, seven days (activity.db in the data folder)
    const devResult = (client: Client, ok: boolean, text: string) => client.send("dev:result", { ok, text });
    const devPlayer = (client: Client, wallet: string) => {
      const on = this.clientOf(wallet);
      const map = on ? this.state.players.get(on.sessionId)?.map : undefined;
      const view = playerView(wallet, getSave(wallet), {
        online: !!on, map, mapName: map != null ? (mapNumbered(map) as any)?.name : undefined,
        clan: clans.clanOf(wallet)?.name, isAdmin: rankOf(wallet) === "admin", credits: creditsOf(getSave(wallet)),
      });
      // A global mod sees the account, never the wallet address (the admin's is private).
      const viewerAdmin = this.identity.get(client.sessionId)?.rank === "admin";
      client.send("dev:player", { ...view, wallet: viewerAdmin ? view.wallet : "", staff: getStaff(wallet) ?? "" });
    };
    staffMsg("dev:search", async (client, _a, m) => {
      const q = String(m.q ?? "").trim().toLowerCase().slice(0, 40);
      const on = await onlineNames();
      const now = Date.now();
      const rows = allSaves()
        .map(({ wallet, blob }) => ({ wallet, name: String((blob as any)?.name ?? "") , b: blob as any }))
        .filter((r) => r.name && (!q || r.name.toLowerCase().includes(q)))
        .map((r) => ({ name: r.name, online: on.has(r.name.toLowerCase()), admin: rankOf(r.wallet) === "admin", staff: getStaff(r.wallet) ?? "",
          banned: Number(r.b?.bannedUntil) > now, muted: Number(r.b?.mutedUntil) > now }))
        .sort((a, b) => Number(b.online) - Number(a.online) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
        .slice(0, 60);
      client.send("dev:results", { q, rows, total: allSaves().length });
    });
    staffMsg("dev:lookup", (client, _a, m) => {
      const w = walletByName(String(m.name ?? ""));
      if (!w) return devResult(client, false, `No trainer named "${String(m.name ?? "").slice(0, 40)}".`);
      devPlayer(client, w);
    });
    staffMsg("dev:mod", (client, admin, m, level) => {
      const r = this.moderate(admin, String(m.action ?? ""), String(m.name ?? ""), m.minutes, level);
      devResult(client, r.ok, r.text);
      const w = walletByName(String(m.name ?? ""));
      if (w) setTimeout(() => devPlayer(client, w), 300);
    });
    devMsg("dev:edit", (client, admin, m) => {
      const w = walletByName(String(m.name ?? ""));
      if (!w) return devResult(client, false, "No such trainer.");
      const on = this.clientOf(w);
      if (on && !ownsInventory()) return devResult(client, false, "They are online: edit them once they log off.");
      if (on && (this.busyFor(on.sessionId) || this.trades.has(on.sessionId))) return devResult(client, false, `${getName(w)} is in a battle or a trade. Try again in a moment.`);
      const where = String(m.where) as DevWhere;
      if (!["party", "storage", "boxMons", "bag", "boxItems"].includes(where)) return devResult(client, false, "Unknown place.");
      const r = devEdit(getSave(w), { where, index: Number(m.index), uid: typeof m.uid === "string" ? m.uid : undefined, item: m.item, qty: m.qty });
      if (r.error || !r.patch) return devResult(client, false, r.error ?? "Nothing changed.");
      updateSave(w, r.patch as Record<string, unknown>);
      if (on) this.sendInventory(on, w, "An admin changed your inventory.");
      devLog(admin, `${getName(w)}: ${r.did}`);
      devResult(client, true, `${getName(w)}: ${r.did}.`);
      devPlayer(client, w);
    });
    // An admin makes someone a Moderator or Global Moderator, or takes it away (staff.ts).
    devMsg("dev:staff", (client, admin, m) => {
      const w = walletByName(String(m.name ?? ""));
      if (!w) return devResult(client, false, "No such trainer.");
      if (rankOf(w, getName(w) ?? undefined) === "admin") return devResult(client, false, "Admins already have every power.");
      const s: Staff | null = isStaff(m.staff) ? m.staff : null;
      setStaff(w, s);
      for (const c of this.clients) {
        if (this.identity.get(c.sessionId)?.wallet !== w) continue;
        const ti = this.identity.get(c.sessionId); if (ti) ti.staff = s ?? undefined;
        const tp = this.state.players.get(c.sessionId); if (tp) tp.staff = s ?? "";
        void this.syncRoster(c.sessionId);
        c.send("staff", s ?? "");
        this.chatTo(c, s ? `You are now a ${STAFF_LABEL[s]}! ${s === "mod" ? "You can /mute and /unmute players." : "You can /mute, /unmute, /kick, /ban, /unban and /tp, and look up any trainer in the Staff Panel (🛡 button)."}` : "You are no longer staff.", s ? "green" : "yellow");
      }
      const text = s ? `${getName(w)} is now a ${STAFF_LABEL[s]}.` : `${getName(w)} is no longer staff.`;
      devLog(admin, text);
      devResult(client, true, text);
      devPlayer(client, w);
    });
    // A trainer's chat lines (whispers both ways) or trades from the last seven days (activity.ts).
    devMsg("dev:activity", (client, _a, m) => {
      const w = walletByName(String(m.name ?? ""));
      if (!w) return devResult(client, false, "No such trainer.");
      const what = m.what === "trade" ? "trade" : "chat";
      client.send("dev:activity", { name: getName(w), what, rows: activityOf(w, what) });
    });
    // Give or set a trainer's Money, PP or Credits (Dev Panel → 🎁 Give). Online or not.
    devMsg("dev:balance", (client, admin, m) => {
      const w = walletByName(String(m.name ?? ""));
      if (!w) return devResult(client, false, "No such trainer.");
      const field = String(m.field ?? "");
      if (field !== "money" && field !== "pp" && field !== "credits") return devResult(client, false, "Unknown balance.");
      const amt = Math.floor(Number(m.amount));
      if (!Number.isFinite(amt) || amt < 0 || (m.mode !== "set" && amt < 1)) return devResult(client, false, "Enter an amount.");
      const save = (getSave(w) ?? {}) as Record<string, unknown>;
      const before = field === "money" ? this.moneyOf(w) : field === "credits" ? creditsOf(save) : Math.max(0, Number(save.pp) || 0);
      const after = Math.max(0, Math.min(999_999_999, m.mode === "set" ? amt : before + amt));
      updateSave(w, { [field]: after });
      const label = (n: number) => (field === "money" ? `₽${n.toLocaleString("en-US")}` : `${n.toLocaleString("en-US")} ${field === "pp" ? "PP" : "Credits"}`);
      const on = this.clientOf(w);
      if (on) {
        on.send("econ", { [field]: after });
        if (after > before && m.mode !== "set") this.chatTo(on, `🎁 An admin gave you ${label(after - before)}!`, "green");
      }
      const text = `${getName(w)}: ${field === "money" ? "money" : field === "pp" ? "PP" : "Credits"} ${label(before)} → ${label(after)}`;
      devLog(admin, text);
      devResult(client, true, `${text}.`);
      devPlayer(client, w);
    });
    devMsg("dev:money", (client, admin, m) => {
      const w = walletByName(String(m.name ?? ""));
      if (!w) return devResult(client, false, "No such trainer.");
      const before = this.moneyOf(w);
      const money = Math.max(0, Math.min(999_999_999, Math.floor(Number(m.money) || 0)));
      updateSave(w, { money });
      this.clientOf(w)?.send("econ", { money });
      devLog(admin, `${getName(w)}: money ₽${before.toLocaleString()} → ₽${money.toLocaleString()}`);
      devResult(client, true, `${getName(w)} now has ₽${money.toLocaleString()}.`);
      devPlayer(client, w);
    });
    devMsg("dev:announce", (client, admin, m) => {
      const text = String(m.text ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").trim().slice(0, 200);
      if (!text) return devResult(client, false, "Type a message.");
      this.globalNoticeSegs([[{ t: "📢 ", c: "red" }, { t: text, c: "red", b: true }]]);
      devLog(admin, `announced: ${text}`);
      devResult(client, true, "Announcement sent to everyone.");
    });
    devMsg("dev:stats", async (client) => {
      const now = Date.now();
      const all = allSaves();
      const mem = process.memoryUsage();
      client.send("dev:stats", {
        online: await this.presence.scard("online"), accounts: all.length,
        banned: all.filter((s) => Number((s.blob as any)?.bannedUntil) > now).length,
        muted: all.filter((s) => Number((s.blob as any)?.mutedUntil) > now).length,
        uptimeS: Math.round(process.uptime()), rssMb: Math.round(mem.rss / 1048576), heapMb: Math.round(mem.heapUsed / 1048576),
        freeMb: Math.round(os.freemem() / 1048576), totalMb: Math.round(os.totalmem() / 1048576), load: os.loadavg()[0],
        node: process.version, owns: ownsInventory(),
      });
    });
    devMsg("dev:log", (client) => client.send("dev:log", devLogEntries().slice(0, 300)));
    devMsg("dev:events", async (client) => client.send("dev:events", await this.devEventState()));
    devMsg("dev:event", async (client, admin, m) => {
      let r: { ok: boolean; text: string };
      try { r = await this.devEvent(admin, m); } catch (e: any) { r = { ok: false, text: `That failed: ${e?.message ?? e}` }; }
      if (r.ok) devLog(admin, r.text);
      devResult(client, r.ok, r.text);
      setTimeout(async () => client.send("dev:events", await this.devEventState()), 250);
    });

    // "Your friend X is online": every room tells its own players.
    this.listen("friendon", (m: { wallet: string; name: string }) => {
      for (const c of this.clients) {
        const w = this.identity.get(c.sessionId)?.wallet;
        if (w && social.friendedBy(m.wallet, [w]).length) this.chatTo(c, `⭐ Your friend ${m.name} is now online.`, "green");
      }
    });

    // Single active session per wallet ("newest wins"): when a wallet signs in
    // from a new browser/device, the server publishes a kick for its previous
    // session id. Every room checks whether it still holds that client and, if
    // so, disconnects it. A crashed/closed tab therefore never locks you out —
    // the new login always takes over.
    // A moderator's /kick or /ban (admin:mod): every room drops that wallet's session.
    this.listen("modkick", (wallet: string) => {
      for (const client of this.clients) {
        if (this.identity.get(client.sessionId)?.wallet !== wallet) continue;
        client.send("kicked", { reason: "moderator" });
        setTimeout(() => { try { client.leave(4000); } catch { /* already gone */ } }, 250);
      }
    });
    this.listen("kick", (sessionId: string) => {
      const client = this.clients.find((c) => c.sessionId === sessionId);
      if (!client) return;
      client.send("kicked", { reason: "signed-in-elsewhere" });
      // Let the message flush to the socket before we close it.
      setTimeout(() => { try { client.leave(4000); } catch { /* already gone */ } }, 250);
    });

    // Global special-encounter notices (shiny / extremely-rare = yellow, legendary =
    // purple). Broadcast to EVERY player across all room instances via presence; shown
    // in the chat box and NOT user-disableable.
    this.listen("globalnotice", (m: { text?: string; color?: string; segs?: unknown }) =>
      this.broadcast("chat", { id: "", name: "", text: m.text ?? "", color: m.color, channel: "system", notice: true, global: true, segs: m.segs }));

    // Honey / Shiny Lure map boosts (1 hr, all players on the map). State lives in
    // presence (cross-instance); each room rebroadcasts updates to its own clients.
    this.listen("boostset", (m: { kind: string; map: string; until: number }) => this.broadcast("boost", m));
    this.onMessage("boost:use", async (client: Client, m: { kind?: string; map?: string }) => {
      const kind = m?.kind === "lure" ? "lure" : m?.kind === "honey" ? "honey" : null;
      const map = String(m?.map ?? "").slice(0, 60);
      if (!kind || !map) return;
      if (mapShut(map) && !this.isAdminSession(client)) return this.noteShut(client, `${kind} on ${map}`);
      // One already running on this map: nothing to add, so nothing is used up.
      if (+((await this.presence.hgetall(`boost:${kind}`))?.[map] ?? 0) > Date.now()) return;
      const here = this.state.players.get(client.sessionId)?.map;
      // On the map you are boosting, and a real one (audit 2026-12-08: this only logged, so a Lure
      // could go on any map from anywhere, or on made-up names, each paying its PP).
      if ((mapNamed(map)?.number ?? -1) !== here && !this.isAdminSession(client)) {
        console.warn(`[usecheck] ${this.identity.get(client.sessionId)?.name}: ${BOOST_ITEM[kind]} on ${map} while on map ${here} (refused)`);
        return client.send("chat", { id: "", name: "", text: "You can only use that on the map you are standing on.", color: "red", channel: "system", notice: true });
      }
      if (!this.spendItem(client, [BOOST_ITEM[kind]], `${kind} boost`)) return;
      const until = Date.now() + 3600_000; // 1 hour
      await this.presence.hset(`boost:${kind}`, map, String(until));
      await this.presence.publish("boostset", { kind, map, until });
      // Honey and the Shiny Lure boost the map for EVERY trainer standing on it, for an hour — the
      // user pays, the route benefits. That is philanthropy, so it pays Philanthropist Points like
      // the Item Bomb and the Portable PC do.
      this.grantPp(client, BOOST_PP[kind] ?? 0, kind === "lure" ? "You set a Shiny Lure" : "You spread Honey");
      // Global yellow notice for everyone (uses <user>/<item>/<map>).
      const who = this.identity.get(client.sessionId)?.name ?? "Someone";
      this.globalNotice(kind === "lure"
        ? `${who} set a Shiny Lure on ${map}. Shinies are drawn there for the next hour!`
        : `${who} spread Honey across ${map}. Uncommon and rarer Pokémon appear 25% more often there for the next hour!`, "yellow");
    });

    // Global BLESSINGS (all players, 1 hr). World Blessing = +5% EXP per stack (max 20 =
    // +100%); Drop Rate Blessing = a single 2× item-drop flag (not stacked). State lives in
    // presence (cross-instance); each room rebroadcasts the full {drop,world} snapshot.
    // The Altars (all players, cross-instance). Any change is pushed to everyone.
    this.listen("altarset", (m: any) => {
      altarExpUntil = +m?.exp?.until || 0;
      this.broadcast("altar", m);
    });
    altarExpUntil = getAltars().exp.until; // seed from disk on boot

    this.listen("blessbyset", (m: Record<string, string>) => this.broadcast("blessing:by", m));
    this.listen("blessingset", (m: { drop: number; world: { until: number; stacks: number } }) => {
      this.broadcast("blessing", m);
      if (m?.world) worldBless = { until: +m.world.until || 0, stacks: Math.max(0, Math.min(20, m.world.stacks | 0)) };
    });
    void this.presence.hgetall("blessing").then((h) => { worldBless = activeBlessings(h, Date.now()).world; }); // seed on boot
    this.onMessage("blessing:use", async (client: Client, m: { kind?: string; amount?: number }) => {
      const id = this.identity.get(client.sessionId);
      if (!id) return;
      const now = Date.now(), HOUR = 3600_000;
      const cur = activeBlessings(await this.presence.hgetall("blessing"), now);
      // No global chat notice here — only the activating client shows a local note. Guard
      // against stacking a Drop Rate Blessing / going past the World Blessing cap.
      if (m?.kind === "drop") {
        if (cur.drop > now) return; // already active — can't stack (don't refresh/consume-effect)
        if (!this.spendItem(client, BLESSING_ITEMS.drop, "drop blessing")) return;
        const until = now + HOUR;
        await this.presence.hset("blessing", "drop", String(until));
        await this.blessedBy("drop", id.name);
        await this.presence.publish("blessingset", { drop: until, world: cur.world });
        // No chat line when it starts or ends (World Blessing neither): the blessing HUD shows it.
        this.grantPp(client, BLESSING_PP.drop, "You gave a Drop Rate Blessing", "blessing");
      } else if (m?.kind === "world") {
        const have = cur.world.until > now ? cur.world.stacks : 0;
        if (have >= 20) return; // already at the +100% cap
        if (!this.spendItem(client, BLESSING_ITEMS.world, "world blessing")) return;
        const add = 1; // one item, one stack: the client used to say how many, and was believed
        const stacks = Math.min(20, have + add);
        const until = now + HOUR;
        const world = { until, stacks };
        await this.presence.hset("blessing", "world", JSON.stringify(world));
        await this.blessedBy("world", id.name);
        await this.presence.publish("blessingset", { drop: cur.drop, world });
        this.grantPp(client, BLESSING_PP.world, "You gave a World Blessing", "blessing");
      }
    });

    // Shared mining rocks: a client mined one → record its respawn + broadcast to everyone
    // else on that map so they see it deplete. `rock:want` (on map entry) returns the map's
    // currently-mined rocks so a newcomer's cave matches what others have already worked.
    this.onMessage("rock:begin", (client: Client, m: { map?: string; x?: number; y?: number }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      this.mineStarts.set(client.sessionId, { key: `${String(m?.map ?? "").slice(0, 60)}:${(m?.x ?? 0) | 0},${(m?.y ?? 0) | 0}`, at: Date.now() });
    });
    // Breaking a rock is the server's to resolve. Its layout, level gate, pickaxe and timer come from
    // the server's own data. Two checks only report for now, like [battlecheck]: a rock the layout
    // doesn't have, and a swing timer that finished too soon.
    this.onMessage("rock:break", async (client: Client, m: { map?: string; x?: number; y?: number; rarity?: string; pick?: string }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet) return client.send("rock:result", {});
      const name = String(m?.map ?? ""), x = (m?.x ?? 0) | 0, y = (m?.y ?? 0) | 0;
      const info = mapNamed(name);
      if (!info) return client.send("rock:result", {});
      if (mapShut(name) && !this.isAdminSession(client)) { this.noteShut(client, `mining on ${name}`); return client.send("rock:result", {}); }
      const key = `${info.number}:${x},${y}`;
      const now = Date.now();
      if ((this.mineRocks.get(key)?.until ?? 0) > now) return client.send("rock:result", { error: "This rock has been mined — give it time to replenish." });
      const placed = placeRocks(info as any, info.number).find((r) => r.x === x && r.y === y);
      const claimed = String(m?.rarity ?? "") as RockRarity;
      const base = placed?.rarity ?? (areaRocks(name)?.includes(claimed) ? claimed : null);
      if (!base) return client.send("rock:result", { error: "There's nothing to mine here." });
      if (!placed) {
        console.warn(`[minecheck] ${id.name}: no rock at ${x},${y} on ${name}, claimed ${claimed}${enforces("mine") ? " (refused)" : ""}`);
        if (enforces("mine")) return client.send("rock:result", { error: "There's nothing to mine here." });
      }
      // Standing at the rock (audit 2026-12-08: the map and tile were the message's, so every rock in
      // the world could be mined from one spot). A few tiles of slack for the position trailing.
      {
        const me = this.state.players.get(client.sessionId);
        const far = !me || me.map !== info.number || Math.abs(me.x - x) + Math.abs(me.y - y) > ROCK_REACH;
        if (far && !this.isAdminSession(client)) {
          console.warn(`[minecheck] ${id.name}: rock at ${x},${y} on ${name} while at ${me?.x},${me?.y} on map ${me?.map} (refused)`);
          return client.send("rock:result", { error: "You need to stand next to the rock." });
        }
      }
      const rarity: RockRarity = this.goldRocks.has(key) ? "Gold" : base;
      const blessings = activeBlessings(await this.presence.hgetall("blessing"), now);
      const honey = await this.presence.hgetall("boost:honey");
      const save = getSave(id.wallet);
      const r = breakRock({
        blob: save, rarity, base, chosenPick: m?.pick, mapName: name, region: info.region,
        honey: +(honey?.[name] ?? 0) > now, goldRush: onGoldRushMap(name),
        altar: (getAltars().mining?.until ?? 0) > now, dropBlessing: blessings.drop > 0,
      });
      if ("error" in r) return client.send("rock:result", r);
      const started = this.mineStarts.get(client.sessionId);
      this.mineStarts.delete(client.sessionId);
      const lvl = trainerLevelInfo(Number((save as any)?.miningXp) || 0).level;
      const pick = pickFor(projectInventory(save).bag, lvl, m?.pick);
      const minMs = pick ? mineDurationMs(ROCKS[rarity], lvl, pick) * 0.7 : 0;
      if (started?.key !== `${name}:${x},${y}` || now - started.at < minMs) {
        console.warn(`[minecheck] ${id.name}: broke ${rarity} on ${name} after ${started ? now - started.at : "no start"} ms (min ${Math.round(minMs)})${enforces("mine") ? " (refused)" : ""}`);
        if (enforces("mine")) return client.send("rock:result", { error: "The rock didn't break. Try again." });
      }
      updateSave(id.wallet, r.patch);
      shadowGrant(id.wallet, r.items);
      if (r.goldNext) this.goldRocks.add(key); else this.goldRocks.delete(key);
      this.mineRocks.set(key, { until: now + r.respawnSec * 1000, gold: r.goldNext });
      for (const [k, v] of this.mineRocks) if (v.until <= now) this.mineRocks.delete(k); // sweep expired
      if (r.encounter) this.rockEncounters.set(client.sessionId, { species: r.encounter.species, level: r.encounter.level, rarity: r.encounter.rarity, lle: r.encounterLle, xp: r.xp });
      this.broadcast("rock", { map: info.number, x, y, respawnSec: r.respawnSec, gold: r.goldNext }, { except: client });
      const { patch: _patch, ...reply } = r;
      client.send("rock:result", reply);
      this.giveTreats(id.wallet, 1 + (rarity === "Gold" ? 9 : 0) + (onGoldRushMap(name) ? 2 : 0), client);
    });
    this.onMessage("rock:want", (client: Client, m: { map?: number }) => {
      if (m?.map == null) return;
      const map = m.map | 0;
      const now = Date.now();
      const rocks: { x: number; y: number; remainingSec: number; gold: boolean }[] = [];
      for (const [k, v] of this.mineRocks) {
        if (v.until <= now) { this.mineRocks.delete(k); continue; }
        const [mp, xy] = k.split(":");
        if (+mp !== map) continue;
        const [x, y] = xy.split(",").map(Number);
        rocks.push({ x, y, remainingSec: Math.ceil((v.until - now) / 1000), gold: v.gold });
      }
      if (rocks.length) client.send("rock:sync", { map, rocks });
    });

    // Global timed events — Gold Rush (a map where Aerodactylite drops) and Swarm (a map
    // with a swarm invasion where Beedrillite drops + optional swarm species). Faithful to
    // the original GoldRushModel / SwarmDataModel; admin-triggered, cross-instance via presence.
    this.listen("eventset", (m: any) => {
      this.broadcast("event", m);
      if (m?.kind === "goldrush") { m.until > Date.now() ? goldRushMaps.set(m.map, m.until) : goldRushMaps.delete(m.map); }
      if (m?.kind === "swarm") { m.until > Date.now() ? swarmMaps.set(m.map, m.until) : swarmMaps.delete(m.map); noteSwarm(m.map, +m.until || 0, m.tiers); }
    });
    void this.presence.hgetall("event:goldrush").then((h) => { for (const [mp, u] of Object.entries(h ?? {})) goldRushMaps.set(mp, +u); }); // seed on boot
    void this.presence.hgetall("event:swarm").then((h) => { for (const e of activeSwarms(h, Date.now())) { swarmMaps.set(e.map, e.until); noteSwarm(e.map, e.until, e.tiers); } }); // seed on boot
    startSwarmScheduler(this.presence); // one global auto-swarm loop (3–6 h cadence, 2 h each)
    startGoldRushScheduler(this.presence); // one global auto-gold-rush loop (6–12 h cadence, 1 h each)
    startChestScheduler(this.presence);    // one Treasure Chest somewhere every 1-2 h
    // Ranked (shared pvp.ts): who may meet, what a finished match is worth, and the daily payout.
    pvp.setPairRule((a, b, now, mode) => mayMeet(mode + ":" + a.wallet, mode + ":" + b.wallet, now)); // counted per queue
    pvp.setSameClan((a, b) => { const c = clans.clanOf(a.wallet); return !!c && c === clans.clanOf(b.wallet); });
    pvp.setOnFinish((match) => this.pvpFinished(match));
    startDailyPayout(() => this.pvpDaily());
    tour.startTournamentClock(this.tourDeps()); // three tournaments a day (shared tournament.ts)
    cwar.startWarClock(this.warDeps()); // Clan Wars at the weekend (shared clanwar.ts)
    // Testing: PP_WAR_NOW=<t1|t2>:<minutes> starts one at boot.
    if (process.env.PP_WAR_NOW && !warNowOpened) {
      warNowOpened = true;
      const [t, mins] = process.env.PP_WAR_NOW.split(":");
      const tier = WAR_TIERS.find((x) => x === t);
      if (tier) setTimeout(() => cwar.startWar(tier, Date.now() + (Number(mins) || 5) * 60_000, Date.now()), 3000);
    }
    // Testing: PP_TOUR_NOW=<format>:<minutes> opens one at boot (as PP_CHEST_NOW puts a chest down).
    if (process.env.PP_TOUR_NOW && !tourNowOpened) {
      tourNowOpened = true;
      const [fmt, mins] = process.env.PP_TOUR_NOW.split(":");
      const format = TOUR_FORMATS.find((x) => x === fmt);
      if (format) setTimeout(() => tour.openTournament(format, Date.now() + (Number(mins) || 2) * 60_000, Date.now()), 3000);
    }
    this.listen("pvppaid", (p: { wallet: string; rank: number; tokens: number }) => {
      for (const cl of this.clients) if (this.identity.get(cl.sessionId)?.wallet === p.wallet) cl.send("pvp:paid", { rank: p.rank, tokens: p.tokens });
    });
    // A chest appeared / was opened: tell the players standing on that map.
    this.listen("chestset", (c: { map: number; x: number; y: number; until: number }) => {
      for (const cl of this.clients) if (this.state.players.get(cl.sessionId)?.map === c.map) cl.send("chest", c);
    });
    this.listen("chestgone", (c: { map: number; x: number; y: number }) => {
      for (const cl of this.clients) if (this.state.players.get(cl.sessionId)?.map === c.map) cl.send("chest:gone", c);
    });
    // The seasonal event (Easter / Summer / Halloween / Christmas). ★ An ADMIN opens it — nothing
    // else does — and the client is told both the event and when that answer expires.
    this.listen("seasonset", (s: any) => this.broadcast("season", s));
    startSeasonWatcher(this.presence); // one global watcher; re-publishes + expires timed events
    startWorldBossScheduler(this.presence); // one World Boss every 24-48 h (worldboss.ts)
    this.listen("wbset", (s: unknown) => this.broadcast("wb", s));
    // A World Boss beaten: each room hands the prizes to its own players who are online now ("rewards
    // will be given to every player who participated … providing they are online at the time").
    this.listen("wbdone", (m: { species: string; prizes: { wallet: string; damage: number; items: { item: string; qty: number }[] }[] }) => {
      for (const p of m?.prizes ?? []) {
        const c = this.clients.find((cl) => this.identity.get(cl.sessionId)?.wallet === p.wallet);
        if (!c) continue;
        if (!p.items.length) { this.chatTo(c, `You did ${p.damage.toLocaleString("en-US")} damage to ${m.species}: ${WB_TIERS[0].toLocaleString("en-US")} is needed for a prize.`, "gray"); continue; }
        let box: any = null;
        for (const { item, qty } of p.items) box = deliverToItemBox(p.wallet, item, qty);
        const list = p.items.map(({ item, qty }) => (qty > 1 ? `${qty}x ${item}` : item)).join(", ");
        c.send("itembox:push", { box, note: `World Boss ${m.species} (your damage: ${p.damage.toLocaleString("en-US")}): ${list}! Check your Item Box to claim it.` });
      }
    });
    this.clock.setInterval(() => this.settleAuctions(), 30_000); // auctions end on their own
    this.clock.setInterval(() => this.kickIdle(), Math.min(60_000, Math.max(1_000, AFK_KICK_MS / 4))); // AFK kick, checked once a minute
    // The x2 events: an admin's /x2 shiny|legend on|off. Kept on disk (worldstate.ts) until changed.
    this.listen("x2set", (s: any) => this.broadcast("x2", s));
    this.onMessage("x2:set", async (client: Client, m: { kind?: string; on?: boolean }) => {
      const id = this.identity.get(client.sessionId);
      if (id?.rank !== "admin") return; // admin-only
      if (m?.kind !== "shiny" && m?.kind !== "legend") return;
      const before = getX2()[m.kind];
      const s = setX2(m.kind, !!m.on);
      await this.presence.publish("x2set", s);
      if (before !== s[m.kind]) this.globalNotice(`${X2_LABEL[m.kind]} event ${s[m.kind] ? "has started!" : "has ended."}`, "yellow");
      console.log(`[x2] ${id.name} turned ${m.kind} ${s[m.kind] ? "ON" : "off"}`);
    });
    this.onMessage("season:set", async (client: Client, m: { season?: string | null; hours?: number }) => {
      if (this.identity.get(client.sessionId)?.rank !== "admin") return; // admin-only
      // AN EVENT ONLY EXISTS BECAUSE AN ADMIN OPENED IT — there is no calendar to fall back to.
      //   season = null  → CLOSE the running event (delete the key; nothing is running).
      //   season = <one> → OPEN it. `hours` is OPTIONAL: 0/absent means it runs until an admin
      //                    closes it, which is what you want for a real event that lasts weeks.
      //                    A number (≤720h) makes it lapse on its own — handy for a test.
      const hours = Math.max(0, Math.min(720, (m?.hours ?? 0) | 0));
      if (m?.season == null) {
        await this.presence.del("event:season"); // closed
      } else {
        if (!isSeason(m.season)) return; // not a season we know — ignore rather than guess
        const until = hours ? Date.now() + hours * 3600_000 : 0; // 0 = no expiry
        await this.presence.set("event:season", JSON.stringify({ season: m.season, until }));
      }
      await publishSeason(this.presence, true);
    });
    this.onMessage("event:start", async (client: Client, m: { kind?: string; map?: string; minutes?: number; tiers?: any }) => {
      if (this.identity.get(client.sessionId)?.rank !== "admin") return; // admin-only global event
      const kind = m?.kind === "goldrush" ? "goldrush" : m?.kind === "swarm" ? "swarm" : null;
      if (!kind) return;
      let map = String(m?.map ?? "").slice(0, 60).trim();
      const mins = Math.max(1, Math.min(1440, (m?.minutes ?? 60) | 0));
      if (kind === "goldrush") {
        // No map (e.g. /newgr) → pick a random Kanto mining area, like the auto-scheduler.
        if (!map) map = GOLD_RUSH_AREAS[Math.floor(Math.random() * GOLD_RUSH_AREAS.length)];
        await activateGoldRush(this.presence, map, mins);
      } else {
        // Swarm species are server-chosen so manual + auto swarms match. No map given → random.
        let tiers: SwarmTiers;
        if (!map) { const s = pickSwarm(); map = s.map; tiers = s.tiers; }
        else tiers = pickSwarmTiers();
        await activateSwarm(this.presence, map, tiers, mins);
      }
    });
    this.onMessage("event:stop", async (client: Client, m: { kind?: string; map?: string }) => {
      if (this.identity.get(client.sessionId)?.rank !== "admin") return;
      const kind = m?.kind === "goldrush" ? "goldrush" : "swarm";
      const map = String(m?.map ?? "").slice(0, 60).trim();
      if (!map) return;
      await this.presence.hdel(`event:${kind}`, map);
      await this.presence.publish("eventset", { kind, map, until: 0 });
    });

    // Box/ball grant produced a special Pokémon → broadcast a global notice naming the
    // item (so it reads differently from a wild-encounter notice).
    // SECURITY (audit 2026-12-08): this used to broadcast whatever the client wrote, from anyone,
    // spectators included, as often as they liked (fake "X got the Legendary …" lines, even forged
    // extra lines through a newline). Now it only speaks for a token-shop pull the SERVER just made for
    // this session (pendingGrant), once, and `from` is reduced to plain words.
    this.onMessage("notice:grant", (client: Client, m: { species?: string; item?: string; from?: string; shiny?: boolean; legendary?: boolean }) => {
      const id = this.identity.get(client.sessionId);
      const g = this.pendingGrant.get(client.sessionId);
      this.pendingGrant.delete(client.sessionId);
      if (!id?.wallet || !g || Date.now() - g.at > 30_000) return;
      const from = String(m?.from ?? "").replace(/[^A-Za-z0-9 '&.-]/g, "").slice(0, 40).trim();
      if (!from) return;
      if (g.legendary) this.globalNotice(`${id.name} got the Legendary ${g.shiny ? "Shiny " : ""}${g.name} from ${from}!`, "purple");
      else if (g.shiny) this.globalNotice(`${id.name} got a Shiny ${g.name} from ${from}!`, "yellow");
    });

    // Donate ₽ to an Altar. FULLY server-authoritative: the server owns money and it owns the
    // pot, so the client only ever asks. It cannot donate money it does not have, cannot donate
    // into a pot past its goal, and cannot mint itself Philanthropist Points.
    this.onMessage("altar:donate", async (client: Client, m: { kind?: string; amount?: number }) => {
      const id = this.identity.get(client.sessionId);
      const kind = String(m?.kind ?? "") as AltarKind;
      if (!id?.wallet || !ALTAR_KINDS.includes(kind)) return;

      const now = Date.now();
      const altars = getAltars(now);
      const a = altars[kind];
      const remaining = Math.max(0, ALTAR_GOAL - a.amount);
      const money = this.moneyOf(id.wallet);
      // Never take more than the altar still needs, nor more than they have. AltarTopOff() in the
      // original does exactly this: a donation that would overshoot pays only the remainder.
      const give = Math.min(Math.max(0, (m?.amount ?? 0) | 0), remaining, money);
      if (give <= 0) return client.send("econ", { money, error: remaining <= 0 ? "That altar is already full." : "Not enough money!" });

      const pp = ppForDonation(give);
      const save = (getSave(id.wallet) as any) ?? {};
      const filled = a.amount + give >= ALTAR_GOAL;
      // "Top off an Altar" (Generosity) is the donation that completes it.
      const ppEarned = ppEarnedOf(save) + pp;
      const deeds = filled && !deedsOf(save).includes("altar") ? [...deedsOf(save), "altar"] : deedsOf(save);
      updateSave(id.wallet, { money: money - give, pp: Math.max(0, (+save.pp || 0)) + pp, ppEarned, deeds });
      client.send("econ", { money: money - give, pp: Math.max(0, (+save.pp || 0)) + pp, ppEarned, deeds });

      const next: AltarState = filled
        // Goal reached: the pot starts again from ZERO, and the blessing runs. A re-fill EXTENDS
        // the timer rather than stacking it.
        ? { amount: 0, until: Math.max(now, a.until) + ALTAR_DURATION_MS }
        : { amount: a.amount + give, until: a.until };
      const saved = setAltar(kind, next); // to DISK, before anyone is told — a coin is never lost
      if (filled) await this.blessedBy(kind, id.name ?? "Someone");
      await this.presence.publish("altarset", saved);

      // The donor always hears what they gave and what they earned...
      this.chatTo(client, `You gave ₽${give.toLocaleString()} to the ${ALTAR_TITLE[kind]} and earned ${pp.toLocaleString()} Philanthropist Points.`, "green");
      // ...and if that was the coin that completed it, the whole server hears about it.
      const who = id.name ?? "Someone";
      if (filled) this.globalNotice(`${who} completed the ${ALTAR_TITLE[kind]}! ${ALTAR_EFFECT[kind]} for EVERYONE for the next hour!`, "event");
    });

    // Someone opened an altar window (or just joined) → tell them where the three pots stand.
    this.onMessage("altar:status", (client: Client) => {
      client.send("altar", getAltars());
    });

    // A region's Elite Four has fallen → a yellow global announcement, the FIRST time only.
    // The client only sends this on its first clear, but it is the client saying so — and the Elite
    // Four is re-battleable — so the server decides for itself. The durable record is the player's
    // own save: if the beat<Region>E4 flag is already in it, they have been Champion before and the
    // server stays quiet. (The client sets that flag and saves on a debounce, so at this moment the
    // save still shows the world as it was a second ago, which is exactly what we want to read.)
    // SECURITY (audit 2026-12-08): "notice:champion" and "notice:jackpot" now do nothing. The server
    // announces a real Champion win (battle:choose, championFights) and a real box jackpot (intent
    // "open") itself; the client's word let anyone announce wins nobody earned.
    // ⚠ They stay REGISTERED: Colyseus disconnects a client that sends a message type with no handler,
    // and the current client still sends both.
    this.onMessage("notice:champion", () => {});
    this.onMessage("notice:jackpot", () => {});

    // Trainer-skill milestone (Fishing/Mining level 100) → global purple notice. Only when the
    // SERVER-OWNED xp says so, once per account per process.
    this.onMessage("notice:milestone", (client: Client, m: { skill?: string; level?: number }) => {
      const id = this.identity.get(client.sessionId);
      const skill = m?.skill === "Fishing" || m?.skill === "Mining" ? m.skill : null;
      if (!id?.wallet || !skill) return;
      const xp = Number((getSave(id.wallet) as any)?.[skill === "Fishing" ? "fishingXp" : "miningXp"]) || 0;
      const key = `${id.wallet}:${skill}`;
      if (trainerLevelInfo(xp).level < 100 || this.milestoneAnnounced.has(key)) return;
      this.milestoneAnnounced.add(key);
      this.globalNotice(`${id.name} has reached Level 100 ${skill}!`, "purple");
    });

    // Item Bomb / Enhanced → gift a random common item to N random OTHER players who are
    // CURRENTLY ONLINE (rewards go into their Item Box to claim), then a GLOBAL notice:
    // bold-white header + one bold-white "<name> received" line per recipient with the item
    // in green (PP self-payout deferred — see memory).
    this.onMessage("item:bomb", (client: Client, m: { enhanced?: boolean }) => {
      const bomber = this.identity.get(client.sessionId);
      if (!bomber) return;
      const enhanced = !!m?.enhanced;
      const label = bombItem(enhanced);
      if (!this.spendItem(client, [label], "item bomb")) return;
      // The original: "Grants the user and 9 random people items", Enhanced "49 random people and the user".
      const count = enhanced ? 49 : 9;
      // Twice the original's payout: 1,800 + (players online), or 7,500 + 2x(players online) enhanced.
      const online = this.onlineCount();
      this.grantPp(client, ppForBomb(enhanced, online), `You set off an ${label}`, "bomb");
      // Eligible recipients = other ONLINE players with a wallet (needed to persist the Item
      // Box). Connected `this.clients` are online by definition; spectators have no identity.
      const eligible = this.clients.filter((c) => {
        const cid = this.identity.get(c.sessionId);
        return c.sessionId !== client.sessionId && cid && cid.wallet;
      });
      for (let i = eligible.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [eligible[i], eligible[j]] = [eligible[j], eligible[i]]; }
      const others = eligible.slice(0, count);
      const picks = bomber.wallet ? [client, ...others] : others; // the user gets an item too
      const lines: { t: string; c?: string; b?: boolean }[][] = [[{ t: `${bomber.name} used an ${label}!`, c: "white", b: true }]];
      for (const c of picks) {
        const cid = this.identity.get(c.sessionId)!;
        const self = c === client;
        const { item, qty } = rollBombItem();
        // Deliver into the recipient's Item Box (items tab) + refresh their live box, same as
        // an admin gift. They claim it from the Item Box afterward.
        const box = this.itemBoxOf(cid.wallet!);
        deliverItemToBox(box, item, qty);
        updateSave(cid.wallet!, { itemBox: box });
        const q = qty > 1 ? `${qty}x ` : "";
        c.send("itembox:push", { box, note: self ? `Your ${label} gave you ${q}${item}! Check your Item Box to claim it.`
          : `You received ${q}${item} from ${bomber.name}'s ${label}! Check your Item Box to claim it.` });
        lines.push([{ t: `  ${cid.name} received `, c: "white", b: true }, { t: qty > 1 ? `${qty}x ${item}` : item, c: "green" }]);
      }
      if (!others.length) lines.push([{ t: "  ...but no other trainers were online to receive anything.", c: "gray" }]);
      this.globalNoticeSegs(lines);
    });

    // Portable PC → spawn a shared 1-hour heal/storage station at the placer's tile, tell
    // everyone ON THAT MAP (bold white), and broadcast the station so their clients render it.
    this.onMessage("portable:pc", (client: Client) => {
      const who = this.identity.get(client.sessionId)?.name;
      const p = this.state.players.get(client.sessionId);
      if (!who || !p) return;
      if (!this.spendItem(client, [PORTABLE_PC], "portable pc")) return;
      const now = Date.now(), until = now + 3600_000; // 1 hour
      const key = `${p.map}:${p.x},${p.y}`;
      this.portablePCs.set(key, { until });
      this.grantPp(client, PP_PORTABLE_PC, "You set up a Portable PC"); // twice the original's payout to the placer
      for (const [k, v] of this.portablePCs) if (v.until <= now) this.portablePCs.delete(k); // sweep expired
      const segs = [[{ t: `${who} set up a Portable PC here — heal your Pokémon and access your storage!`, c: "white", b: true }]];
      for (const c of this.clients) {
        if (this.state.players.get(c.sessionId)?.map !== p.map) continue;
        c.send("portablepc", { map: p.map, x: p.x, y: p.y, until }); // render the station
        if (c.sessionId !== client.sessionId) c.send("chat", { id: "", name: "", text: "", channel: "system", notice: true, segs }); // placer saw a local note
      }
    });
    // Treasure Chests. `chest:want` on map entry; `chest:open` when a player uses one; `chest:list`
    // is /chests; `chest:spawn` is an admin's /newchest.
    this.onMessage("chest:want", (client: Client, m: { map?: number }) => {
      if (m?.map == null) return;
      const map = m.map | 0;
      // Only the chests on the map the player is on (audit 2026-12-08: any map number could be asked,
      // so a script could list every live chest in the world). The client asks while it is still
      // loading the new map, a moment before its first move there, so a question about another map
      // is held and answered when the player arrives (the move handler).
      if (map !== this.state.players.get(client.sessionId)?.map) { this.chestWant.set(client.sessionId, map); return; }
      this.chestWant.delete(client.sessionId);
      this.sendChests(client, map);
    });
    this.onMessage("chest:open", (client: Client, m: { x?: number; y?: number }) => {
      const id = this.identity.get(client.sessionId);
      const p = this.state.players.get(client.sessionId);
      if (!id?.wallet || !p) return;
      const x = (m?.x ?? -1) | 0, y = (m?.y ?? -1) | 0;
      const r = openChest(p.map, { x: p.x, y: p.y }, x, y, projectInventory(getSave(id.wallet)).bag, Date.now());
      if ("error" in r) return client.send("chest:result", { x, y, error: r.error, gone: !!r.gone });
      updateSave(id.wallet, { bag: r.bag });
      shadowSpent(id.wallet, CHEST_KEY, 1);
      shadowGrant(id.wallet, [r.reward]);
      client.send("chest:result", { x, y, reward: r.reward });
      this.giveTreats(id.wallet, 500, client);
      void this.presence.publish("chestgone", { map: r.chest.map, x, y });
      // The original: "a global notification will be displayed with the players name" (its guide).
      const prize = `${r.reward.qty > 1 ? `${r.reward.qty}x ` : "a "}${r.reward.item}`;
      this.globalNotice(`${id.name ?? "Someone"} opened a Treasure Chest and found ${prize}!`, "yellow");
    });
    this.onMessage("chest:list", (client: Client) => {
      const live = activeChests(Date.now());
      if (!live.length) return this.chatTo(client, "There are no Treasure Chests in the world right now.", "gray");
      const by = new Map<string, number>();
      for (const c of live) by.set(c.region || "the world", (by.get(c.region || "the world") ?? 0) + 1);
      const where = [...by].map(([region, n]) => `${n} in ${region}`).join(", ");
      this.chatTo(client, `Treasure Chests waiting to be found: ${where}.`, "green");
    });
    // The World Boss: /wbhp, /wbd and the Power Ticket ("when clicked will tell you how long until the
    // next World Boss") ask here; an admin can bring one now (/wbspawn [pokemon] [map]) or take it away.
    this.onMessage("wb:status", (client: Client, m: { what?: string }) => {
      const b = worldBoss(), wallet = this.identity.get(client.sessionId)?.wallet;
      const until = (ms: number) => { const mins = Math.max(1, Math.ceil((ms - Date.now()) / 60_000)); return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`; };
      if (m?.what === "damage") {
        if (!b) return this.chatTo(client, "There is no World Boss right now.", "gray");
        const s = standings(b), place = s.findIndex((r) => r.wallet === wallet);
        return this.chatTo(client, `${this.wbDamageLine(wallet)[0] ?? "Sign in to fight the World Boss."}${place >= 0 ? ` You are #${place + 1} of ${s.length}.` : ""}`, "purple");
      }
      if (b) return this.chatTo(client, `World Boss ${dexSpecies(b.species)?.name ?? b.species} is on ${b.map}: ${b.hp.toLocaleString("en-US")} / ${b.maxHp.toLocaleString("en-US")} HP.`, "purple");
      const last = lastBoss();
      this.chatTo(client, `There is no World Boss right now.${nextBossAt() ? ` The next one appears in about ${until(nextBossAt())}.` : ""}${last ? ` The last, ${dexSpecies(last.species)?.name ?? last.species}, fell to ${last.by}.` : ""}`, "gray");
    });
    this.onMessage("wb:spawn", (client: Client, m: { species?: string; map?: string; hp?: number }) => {
      if (this.identity.get(client.sessionId)?.rank !== "admin") return;
      if (worldBoss()) return this.chatTo(client, "A World Boss is already out. /wbdespawn first.", "red");
      const sp = String(m?.species ?? "").trim(), mapName = String(m?.map ?? "").trim();
      const species = sp && dexSpecies(sp) ? speciesKeyOf(sp) : "";
      if (sp && !species) return this.chatTo(client, `No Pokémon called ${sp.slice(0, 30)}.`, "red");
      if (mapName && !mapNamed(mapName)) return this.chatTo(client, `No map called ${mapName.slice(0, 40)}.`, "red");
      const hp = Number(m?.hp) > 0 ? Number(m.hp) : undefined; // a test boss with less HP: /wbspawn zapdos | Route 1 | 500
      const b = species || mapName || hp
        ? spawnBoss(species || worldBossPoolPick(), mapName || bossMaps()[Math.floor(Math.random() * bossMaps().length)], Date.now(), hp)
        : spawnRandom(liveSeason);
      if (!b) return this.chatTo(client, "There is no map to put a World Boss on.", "red");
      announceBoss(this.presence, b);
    });
    this.onMessage("wb:despawn", (client: Client) => {
      if (this.identity.get(client.sessionId)?.rank !== "admin") return;
      if (!worldBoss()) return this.chatTo(client, "There is no World Boss out.", "gray");
      despawn();
      scheduleNext();
      this.chatTo(client, "The World Boss was taken away. The next one is timed from now.", "green");
      wbLastPublish = Date.now();
      void this.presence.publish("wbset", wbPublic());
    });
    this.onMessage("chest:spawn", (client: Client, m: { map?: string }) => {
      if (this.identity.get(client.sessionId)?.rank !== "admin") return;
      const c = putChest(this.presence, String(m?.map ?? "").trim() || undefined);
      this.chatTo(client, c ? `A Treasure Chest appeared on ${c.mapName} at ${c.x},${c.y}.` : "No chest could be placed there.", c ? "green" : "red");
    });
    // The Battle Queue (shared pvp.ts, server pvp.ts): player against player. The team that
    // fights is the STORED party (or, in Random, one the server hands out); the client only says
    // which queue.
    this.onMessage("pvp:join", (client: Client, m: { mode?: string; clanMates?: boolean }) => {
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet) return;
      const mode = PVP_MODES.find((x) => x === m?.mode);
      if (!mode) return client.send("pvp:error", { error: "That queue is not open yet." });
      // "You must have the Lunar Ticket (recieve from defeating Sinnoh E4) to take part." Admins are let in to test.
      if (id.rank !== "admin" && !((projectInventory(getSave(id.wallet)).bag["Lunar Ticket"] ?? 0) > 0))
        return client.send("pvp:error", { error: "You need the Lunar Ticket to use the Battle Queue. Beat the Sinnoh Elite Four to receive it." });
      const r = pvp.joinQueue(mode,
        { sid: client.sessionId, wallet: id.wallet, name: getName(id.wallet) ?? id.name, rating: pvpRated(mode) ? recordOf(getSave(id.wallet), Date.now(), mode).rating : undefined,
          noClanMates: m?.clanMates === false, // the Options window's "clan mates as opponents", off
          ip: id.ip,
          send: (type, msg) => { try { client.send(type, msg); } catch { /* gone */ } } },
        projectInventory(getSave(id.wallet)).party, (sid) => this.battles.has(sid) || !!multi.multiOf(sid));
      if (r.error) client.send("pvp:error", { error: r.error });
    });
    // The address the server takes this connection to come from (ip.ts): its own, to nobody else. It is
    // how the same-address rule is checked on a live server without two accounts: a connection asks,
    // then asks again with forged headers, and must be told the same address both times.
    this.onMessage("addr", (client: Client) => client.send("addr", { addr: this.addrs.get(client.sessionId) ?? null }));
    this.onMessage("pvp:leave", (client: Client) => pvp.leaveQueue(client.sessionId));
    this.onMessage("pvp:me", (client: Client) => {
      const w = this.identity.get(client.sessionId)?.wallet;
      if (w) client.send("pvp:me", this.pvpView(w, Date.now()));
    });
    this.onMessage("pvp:board", (client: Client, m: { mode?: string }) => {
      const w = this.identity.get(client.sessionId)?.wallet;
      const mode: PvpRatedMode = m?.mode === "random" ? "random" : "ranked";
      const rows = pvpBoard(Date.now(), mode).slice(0, 100).map(({ rank, name, rating, tier, wins, losses }) => ({ rank, name, rating, tier, wins, losses }));
      client.send("pvp:board", { mode, rows, me: w ? this.pvpView(w, Date.now()) : null });
    });
    this.onMessage("pvp:ready", (client: Client) => pvp.ready(client.sessionId));
    // Clans (shared clans.ts, server clans.ts). The client only ever asks; names, ranks, the bank
    // and every permission are checked here.
    const clanMsg = (type: string, run: (client: Client, wallet: string, name: string, m: any) => void) =>
      this.onMessage(type, (client: Client, m: any) => {
        const id = this.identity.get(client.sessionId);
        if (id?.wallet) run(client, id.wallet, getName(id.wallet) ?? id.name, m ?? {});
      });
    const clanErr = (client: Client, error: string) => client.send("clan:error", { error });
    clanMsg("clan:me", (client, w) => client.send("clan:state", this.clanState(w)));
    clanMsg("clan:opt", (_client, w, _name, m) => { if (!!(getSave(w) as any)?.noInvites !== !!m.noInvites) updateSave(w, { noInvites: !!m.noInvites }); });
    clanMsg("clan:top", (client, w) => client.send("clan:ranking", clans.clanRanking(w)));
    clanMsg("clan:create", (client, w, name, m) => {
      if (this.moneyOf(w) < CLAN_CREATE_COST) return clanErr(client, `Creating a clan costs ₽${CLAN_CREATE_COST.toLocaleString("en-US")}. You don't have enough money.`);
      const r = clans.createClan(w, String(m.name ?? ""), Date.now());
      if (r.error !== undefined) return clanErr(client, r.error);
      this.payMoney(w, -CLAN_CREATE_COST);
      this.chatTo(client, `You founded the clan ${r.clan.name}!`, "green");
      console.log(`[clans] ${name} founded "${r.clan.name}"`);
      this.clanPush([w]);
    });
    clanMsg("clan:invite", (client, w, name, m) => {
      // Online or not: an invitation waits (CLAN_INVITE_KEEP_MS) and shows when they next sign in.
      const typed = String(m.name ?? "").trim();
      const here = this.clients.find((c) => this.identity.get(c.sessionId)?.name.toLowerCase() === typed.toLowerCase());
      const hid = here && this.identity.get(here.sessionId);
      const tw = hid?.wallet ?? (typed ? walletByName(typed) : undefined);
      if (!tw) return clanErr(client, `There is no player named "${typed}".`);
      const tname = getName(tw) ?? hid?.name ?? typed;
      // "Disable Invites": "will stop anyone being able to send you clan requests"
      if ((getSave(tw) as any)?.noInvites) return clanErr(client, `${tname} is not accepting invites.`);
      const r = clans.invite(w, tw, tname, Date.now());
      if (r.error !== undefined) return clanErr(client, r.error);
      const target = this.clientOf(tw);
      this.chatTo(client, target ? `You invited ${tname} to the clan.` : `${tname} is offline. Your invitation will wait for them for 7 days.`, "green");
      if (target) this.chatTo(target, `${name} has invited you to join the clan ${r.clan.name}. Open the Clan window to answer.`, "green");
      this.clanPush([tw]);
    });
    clanMsg("clan:accept", (client, w, name) => {
      const r = clans.acceptInvite(w, Date.now());
      if (r.error !== undefined) { clanErr(client, r.error); return this.clanPush([w]); }
      this.clanSay(r.clan, `${name} joined the clan.`);
      this.clanPush(Object.keys(r.clan.members));
    });
    clanMsg("clan:reject", (_client, w) => { clans.rejectInvite(w); this.clanPush([w]); });
    clanMsg("clan:leave", (client, w, name) => {
      const r = clans.leave(w);
      if (r.error !== undefined) return clanErr(client, r.error);
      this.chatTo(client, "You have left the clan.", "green");
      this.clanSay(r.clan, `${name} left the clan.`);
      this.clanPush([w, ...Object.keys(r.clan.members)]);
    });
    clanMsg("clan:kick", (client, w, name, m) => {
      const target = this.clanMember(clans.clanOf(w), m.name);
      if (!target) return clanErr(client, "That player is not in your clan.");
      const targetName = getName(target) ?? "?";
      const r = clans.kick(w, target);
      if (r.error !== undefined) return clanErr(client, r.error);
      const tc = this.clientOf(target);
      if (tc) this.chatTo(tc, "You were kicked from the clan.", "red");
      this.clanSay(r.clan, `${name} removed ${targetName} from the clan.`);
      this.clanPush([target, ...Object.keys(r.clan.members)]);
    });
    clanMsg("clan:role", (client, w, name, m) => {
      const target = this.clanMember(clans.clanOf(w), m.name);
      const role = CLAN_ROLES.find((x) => x === m.role) as ClanRole | undefined;
      if (!target || !role) return clanErr(client, "That player is not in your clan.");
      const r = clans.setRole(w, target, role, Date.now());
      if (r.error !== undefined) return clanErr(client, r.error);
      this.clanSay(r.clan, `${getName(target) ?? "?"} is now a ${CLAN_ROLE_NAME[role]}.`);
      this.clanPush(Object.keys(r.clan.members));
    });
    clanMsg("clan:disband", (client, w, name) => {
      const r = clans.disband(w);
      if (r.error !== undefined) return clanErr(client, r.error);
      if (r.bank > 0) this.payMoney(w, r.bank); // what was in the bank goes back to the leader
      for (const mw of r.members) { const cl = this.clientOf(mw); if (cl) this.chatTo(cl, "Your clan has been disbanded.", "red"); }
      console.log(`[clans] ${name} disbanded "${r.clan.name}" (bank ₽${r.bank})`);
      this.clanPush(r.members);
    });
    clanMsg("clan:deposit", (client, w, name, m) => {
      const amount = Math.floor(Number(m.amount));
      if (!(amount > 0)) return clanErr(client, "That is not an amount.");
      if (this.moneyOf(w) < amount) return clanErr(client, "Not enough money!");
      const r = clans.deposit(w, amount);
      if (r.error !== undefined) return clanErr(client, r.error);
      this.payMoney(w, -amount);
      this.clanSay(r.clan, `${name} put ₽${amount.toLocaleString("en-US")} in the clan bank.`);
      this.clanPush(Object.keys(r.clan.members));
    });
    clanMsg("clan:withdraw", (client, w, name, m) => {
      const amount = Math.floor(Number(m.amount));
      const r = clans.withdraw(w, amount);
      if (r.error !== undefined) return clanErr(client, r.error);
      this.payMoney(w, amount);
      this.clanSay(r.clan, `${name} took ₽${amount.toLocaleString("en-US")} from the clan bank.`);
      this.clanPush(Object.keys(r.clan.members));
    });
    clanMsg("clan:upgrade", (client, w) => {
      const r = clans.upgrade(w);
      if (r.error !== undefined) return clanErr(client, r.error);
      this.clanSay(r.clan, `The clan's roster now holds ${r.clan.size} members.`);
      this.clanPush(Object.keys(r.clan.members));
    });
    // Clan Wars (shared clanwar.ts, server clanwar.ts): a fighter asks for an opponent, or stops.
    clanMsg("war:join", (client, w) => {
      const r = cwar.enter(w, Date.now());
      if (r.error) clanErr(client, r.error);
      this.clanPush([w]);
    });
    clanMsg("war:leave", (_client, w) => { cwar.stopWaiting(w); this.clanPush([w]); });
    // An admin's /startclanwar <t1|t2> [minutes] (the original had the same command).
    this.onMessage("war:open", (client: Client, m: { tier?: string; minutes?: number }) => {
      if (this.identity.get(client.sessionId)?.rank !== "admin") return;
      const tier = WAR_TIERS.find((x) => x === String(m?.tier ?? "").toLowerCase()) as WarTier | undefined;
      if (!tier) return this.chatTo(client, `Unrecognised Clan War tier. Possible values are: ${WAR_TIERS.join(", ")}.`, "red");
      const mins = Math.min(120, Math.max(0.2, Number(m?.minutes) || 40));
      if (!cwar.startWar(tier, Date.now() + mins * 60_000, Date.now())) this.chatTo(client, "A Clan War is already on.", "red");
    });
    // Tournaments (shared tournament.ts, server tournament.ts): sign-up is from the Battle Queue
    // window; the team that enters is the STORED party, checked against the day's format.
    this.onMessage("tour:rules", (client: Client) => client.send("tour:rules", banBook())); // the /rules window
    this.onMessage("tour:me", (client: Client) => {
      client.send("tour:state", tour.tourView(this.identity.get(client.sessionId)?.wallet, Date.now()));
    });
    this.onMessage("tour:join", (client: Client) => {
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet) return;
      const r = tour.signUp(id.wallet, getName(id.wallet) ?? id.name, Date.now());
      if (r.error) client.send("pvp:error", { error: r.error });
      client.send("tour:state", tour.tourView(id.wallet, Date.now()));
    });
    this.onMessage("tour:leave", (client: Client) => {
      const w = this.identity.get(client.sessionId)?.wallet;
      if (w) tour.withdraw(w);
      client.send("tour:state", tour.tourView(w, Date.now()));
    });
    // An admin's /opentournament <format> <minutes> (the original had the same command).
    this.onMessage("tour:open", (client: Client, m: { format?: string; minutes?: number }) => {
      if (this.identity.get(client.sessionId)?.rank !== "admin") return;
      const format = TOUR_FORMATS.find((x) => x === String(m?.format ?? "").toLowerCase() || TOUR_NAME[x].replace(/\s/g, "").toLowerCase() === String(m?.format ?? "").replace(/\s/g, "").toLowerCase()) as TourFormat | undefined;
      if (!format) return this.chatTo(client, `Unrecognised tournament type. Possible values are: ${TOUR_FORMATS.join(", ")}.`, "red");
      const mins = Math.min(120, Math.max(0.2, Number(m?.minutes) || 5));
      const ok = tour.openTournament(format, Date.now() + mins * 60_000, Date.now());
      if (!ok) this.chatTo(client, "A tournament is already open or running.", "red");
    });
    this.onMessage("pvp:decline", (client: Client) => {
      // /decline answers a challenge when there is one; otherwise it is the match-found prompt's.
      const ch = this.challenges.get(client.sessionId);
      if (!ch && this.declineTrade(client)) return; // or a trade request
      if (!ch) return pvp.decline(client.sessionId);
      this.challenges.delete(client.sessionId);
      const from = this.clients.find((c) => c.sessionId === ch.from);
      if (from && ch.until > Date.now()) this.chatTo(from, `${this.identity.get(client.sessionId)?.name ?? "They"} declined your challenge.`, "gray");
      this.chatTo(client, "Challenge declined.", "gray");
    });
    // /battle <username>: a Casual match with one trainer, if they /accept within a minute.
    this.onMessage("pvp:challenge", (client: Client, m: { name?: string; size?: number }) => {
      const me = this.identity.get(client.sessionId);
      if (!me?.wallet) return;
      // "/battle "username" 2" and "3": doubles and triples. Built but not released (shared pvp.ts
      // MULTI_BATTLES_OPEN): until it is, only an admin can start one, to test it.
      const size: MultiSize | undefined = m?.size === 2 || m?.size === 3 ? m.size : undefined;
      if (size && !multiAllowed(me.rank)) return this.chatTo(client, "Only single battles are open for now: /battle <username>", "red");
      if (size && projectInventory(getSave(me.wallet)).party.length < size) return this.chatTo(client, `You need at least ${size} Pokémon for that.`, "red");
      const want = String(m?.name ?? "").trim().toLowerCase();
      const target = want ? this.clients.find((c) => (this.identity.get(c.sessionId)?.name ?? "").toLowerCase() === want) : undefined;
      const them = target ? this.identity.get(target.sessionId) : undefined;
      if (!target || !them?.wallet) return this.chatTo(client, `${m?.name ?? "That trainer"} is not online.`, "red");
      if (target.sessionId === client.sessionId || them.wallet === me.wallet) return this.chatTo(client, "You can't battle yourself.", "red");
      if (social.ignores(them.wallet, me.wallet, me.rank === "admin")) return this.chatTo(client, `${them.name} is not accepting challenges from you.`, "red");
      const busy = (sid: string) => this.battles.has(sid) || !!pvp.matchOf(sid) || !!multi.multiOf(sid);
      if (busy(client.sessionId)) return this.chatTo(client, "Finish your battle first.", "red");
      if (busy(target.sessionId)) return this.chatTo(client, `${them.name} is in a battle.`, "red");
      const problem = pvpTeamProblem(projectInventory(getSave(me.wallet)).party, "casual");
      if (problem) return this.chatTo(client, problem, "red");
      const now = Date.now();
      const open = this.challenges.get(target.sessionId);
      if (open && open.until > now && open.from !== client.sessionId) return this.chatTo(client, `${them.name} is answering another challenge.`, "red");
      const what = size === 3 ? "a triple battle" : size === 2 ? "a double battle" : "a battle";
      this.challenges.set(target.sessionId, { from: client.sessionId, until: now + CHALLENGE_MS, size });
      this.chatTo(client, `You challenged ${them.name} to ${what}. They have a minute to accept.`, "green");
      this.chatTo(target, `${me.name} challenges you to ${what}! Type /accept or /decline.`, "gold");
      target.send("ask", { kind: "battle", from: me.name, ms: CHALLENGE_MS, size });
    });
    this.onMessage("multi:choose", (client: Client, m: { choices?: unknown }) => multi.chooseMulti(client.sessionId, Array.isArray(m?.choices) ? (m!.choices as any[]) : [], Date.now()));
    this.onMessage("multi:forfeit", (client: Client) => multi.forfeitMulti(client.sessionId));
    this.onMessage("multi:ready", (client: Client) => multi.readyMulti(client.sessionId, Date.now()));
    this.onMessage("pvp:accept", (client: Client) => {
      if (!this.challenges.has(client.sessionId) && this.acceptTrade(client)) return; // /accept answers a trade request too
      const ch = this.challenges.get(client.sessionId);
      this.challenges.delete(client.sessionId);
      const from = ch ? this.clients.find((c) => c.sessionId === ch.from) : undefined;
      const a = from ? this.identity.get(from.sessionId) : undefined, b = this.identity.get(client.sessionId);
      if (!ch || ch.until < Date.now() || !from || !a?.wallet || !b?.wallet) return this.chatTo(client, "There is no challenge to accept.", "gray");
      const busy = (sid: string) => this.battles.has(sid) || !!pvp.matchOf(sid) || !!multi.multiOf(sid);
      if (busy(from.sessionId) || busy(client.sessionId)) return this.chatTo(client, "One of you is in a battle.", "red");
      const seat = (c: Client, who: { wallet: string; name: string }): pvp.Seat | string => {
        const party = projectInventory(getSave(who.wallet)).party;
        const problem = pvpTeamProblem(party, "casual");
        return problem ?? { sid: c.sessionId, wallet: who.wallet, name: getName(who.wallet) ?? who.name, team: pvp.pvpTeam(party),
          send: (type, msg) => { try { c.send(type, msg); } catch { /* gone */ } } };
      };
      const sa = seat(from, a as any), sb = seat(client, b as any);
      if (typeof sa === "string") { this.chatTo(client, `${a.name} can't battle right now.`, "red"); return this.chatTo(from, sa, "red"); }
      if (typeof sb === "string") { this.chatTo(from, `${b.name} can't battle right now.`, "red"); return this.chatTo(client, sb, "red"); }
      pvp.leaveQueue(from.sessionId); pvp.leaveQueue(client.sessionId);
      if (ch.size) { // doubles or triples (multi.ts)
        if (sa.team.length < ch.size || sb.team.length < ch.size) { for (const c of [from, client]) this.chatTo(c, `Both trainers need at least ${ch.size} Pokémon for that.`, "red"); return; }
        multi.startMulti(ch.size, sa, sb, Date.now());
        return;
      }
      pvp.startMatch("casual", sa, sb, Date.now());
    });
    // /trade <username>: two online trainers swap Pokémon, items and money (tradenet.ts). Only
    // once the server owns the inventory (PP_OWN): before that a client's save could write back
    // what it had just given away.
    this.onMessage("trade:request", (client: Client, m: { name?: string }) => {
      const me = this.identity.get(client.sessionId);
      if (!me?.wallet) return;
      if (!ownsInventory()) return this.chatTo(client, "Trading is not open yet.", "red");
      const want = String(m?.name ?? "").trim().toLowerCase();
      const target = want ? this.clients.find((c) => (this.identity.get(c.sessionId)?.name ?? "").toLowerCase() === want) : undefined;
      const them = target ? this.identity.get(target.sessionId) : undefined;
      if (!target || !them?.wallet) return this.chatTo(client, `${m?.name ?? "That trainer"} is not online.`, "red");
      if (target.sessionId === client.sessionId || them.wallet === me.wallet) return this.chatTo(client, "You can't trade with yourself.", "red");
      if (social.ignores(them.wallet, me.wallet, me.rank === "admin")) return this.chatTo(client, `${them.name} is not accepting trades from you.`, "red");
      const busy = (sid: string) => this.busyFor(sid) || this.trades.has(sid);
      if (busy(client.sessionId)) return this.chatTo(client, "Finish what you are doing first.", "red");
      if (busy(target.sessionId)) return this.chatTo(client, `${them.name} is busy.`, "red");
      const now = Date.now();
      const open = this.tradeAsks.get(target.sessionId);
      if (open && open.until > now && open.from !== client.sessionId) return this.chatTo(client, `${them.name} is answering another request.`, "red");
      this.tradeAsks.set(target.sessionId, { from: client.sessionId, until: now + CHALLENGE_MS });
      this.chatTo(client, `You asked ${them.name} to trade. They have a minute to accept.`, "green");
      this.chatTo(target, `${me.name} would like to trade with you. Type /accept or /decline.`, "gold");
      target.send("ask", { kind: "trade", from: me.name, ms: CHALLENGE_MS });
    });
    // The Global Market (marketnet.ts): a listing holds the good, a purchase pays the seller
    // whether they are online or not, and everything received lands in the Item Box.
    this.onMessage("market:search", (client: Client, m: { q?: string }) => {
      const w = this.identity.get(client.sessionId)?.wallet;
      if (!w) return;
      if (!ownsInventory()) return client.send("market:result", { ok: false, message: "The Global Market is not open yet." });
      this.sendMarket(client, w, m?.q);
    });
    this.onMessage("market:sell", (client: Client, m: { kind?: string; name?: string; qty?: number; uid?: string; price?: number; hours?: number; q?: string }) => {
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet) return;
      const blocked = this.marketBlocked(client);
      if (blocked) return client.send("market:result", { ok: false, message: blocked });
      const inv = projectInventory(getSave(id.wallet));
      ensureUids([...inv.party, ...inv.storage]);
      const hours = Number(m?.hours) || 0; // > 0: an auction, `price` its starting bid
      const r = m?.kind === "mon" ? sellMon(id.wallet, id.name, inv, String(m.uid ?? ""), Number(m.price), Date.now(), hours)
        : sellItem(id.wallet, id.name, inv, String(m?.name ?? ""), Number(m?.qty), Number(m?.price), Date.now(), hours);
      if (!r.ok) return client.send("market:result", { ok: false, message: r.message });
      updateSave(id.wallet, { bag: inv.bag, party: inv.party, storage: inv.storage });
      console.log(`[market] ${id.name} (${id.wallet.slice(0, 6)}…) listed #${r.listing.id} ${listingLabel(r.listing)}${r.listing.mon ? ` [${r.listing.mon.uid}]` : ""} for ${r.listing.price}${hours ? ` (auction, ${hours}h)` : ""}`);
      this.sendInventory(client, id.wallet, "");
      client.send("market:result", { ok: true, message: hours
        ? `Auctioning ${listingLabel(r.listing)} for ${hours} hour${hours === 1 ? "" : "s"}, starting at ₽${r.listing.price.toLocaleString("en-US")}.`
        : `Listed ${listingLabel(r.listing)} for ₽${r.listing.price.toLocaleString("en-US")}.` });
      this.sendMarket(client, id.wallet, m?.q);
    });
    this.onMessage("market:cancel", (client: Client, m: { id?: number; q?: string }) => {
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet) return;
      const blocked = this.marketBlocked(client);
      if (blocked) return client.send("market:result", { ok: false, message: blocked });
      const inv = projectInventory(getSave(id.wallet));
      const r = cancelListing(Number(m?.id), id.wallet, inv);
      if (!r.ok) { client.send("market:result", { ok: false, message: r.message }); return this.sendMarket(client, id.wallet, m?.q); }
      updateSave(id.wallet, { itemBox: inv.itemBox });
      console.log(`[market] ${id.name} (${id.wallet.slice(0, 6)}…) took down #${r.listing.id} ${listingLabel(r.listing)}${r.refund ? ` (bid ${r.refund.amount} refunded)` : ""}`);
      this.marketRefund(r.refund, listingLabel(r.listing), "The auction was cancelled for");
      this.sendInventory(client, id.wallet, "");
      client.send("market:result", { ok: true, message: `${listingLabel(r.listing)} is back in your Item Box.` });
      this.sendMarket(client, id.wallet, m?.q);
    });
    this.onMessage("market:buy", (client: Client, m: { id?: number; q?: string }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet) return;
      const blocked = this.marketBlocked(client);
      if (blocked) return client.send("market:result", { ok: false, message: blocked });
      const inv = projectInventory(getSave(id.wallet));
      const have = this.moneyOf(id.wallet);
      const r = buyListing(Number(m?.id), id.wallet, inv, have);
      if (!r.ok) { client.send("market:result", { ok: false, message: r.message }); return this.sendMarket(client, id.wallet, m?.q); }
      const label = listingLabel(r.listing), seller = r.listing.seller;
      updateSave(id.wallet, { itemBox: inv.itemBox, money: have - r.price });
      const sellerMoney = this.moneyOf(seller) + r.earned;
      updateSave(seller, { money: sellerMoney, marketSold: withSale(getSave(seller), { at: Date.now(), label, price: r.price, earned: r.earned, buyer: id.name }) });
      console.log(`[market] ${id.name} (${id.wallet.slice(0, 6)}…) bought #${r.listing.id} ${label}${r.listing.mon ? ` [${r.listing.mon.uid}]` : ""} from ${r.listing.sellerName} (${seller.slice(0, 6)}…) for ${r.price} (seller ${r.earned}, fee ${r.fee})`);
      this.sendInventory(client, id.wallet, "");
      client.send("econ", { money: have - r.price });
      client.send("market:result", { ok: true, message: `You bought ${label} for ₽${r.price.toLocaleString("en-US")}. Check your Item Box.` });
      this.sendMarket(client, id.wallet, m?.q);
      const online = this.clients.find((c) => this.identity.get(c.sessionId)?.wallet === seller);
      if (online) {
        online.send("econ", { money: sellerMoney });
        this.chatTo(online, `Your ${label} sold to ${id.name} for ₽${r.price.toLocaleString("en-US")}. You received ₽${r.earned.toLocaleString("en-US")}.`, "gold");
      }
    });
    this.onMessage("market:bid", (client: Client, m: { id?: number; amount?: number; q?: string }) => {
      this.lastActive.set(client.sessionId, Date.now());
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet) return;
      const blocked = this.marketBlocked(client);
      if (blocked) return client.send("market:result", { ok: false, message: blocked });
      this.settleAuctions();
      const have = this.moneyOf(id.wallet);
      const r = bidListing(Number(m?.id), id.wallet, id.name, Math.floor(Number(m?.amount)), have);
      if (!r.ok) { client.send("market:result", { ok: false, message: r.message }); return this.sendMarket(client, id.wallet, m?.q); }
      const label = listingLabel(r.listing), bid = r.listing.auction!.bid!;
      updateSave(id.wallet, { money: have - bid }); // the market holds the top bid
      client.send("econ", { money: have - bid });
      console.log(`[market] ${id.name} (${id.wallet.slice(0, 6)}…) bid ${bid} on #${r.listing.id} ${label}${r.refund ? ` (outbid ${r.refund.wallet.slice(0, 6)}…, ${r.refund.amount} refunded)` : ""}`);
      this.marketRefund(r.refund, label, "You were outbid on");
      client.send("market:result", { ok: true, message: `You bid ₽${bid.toLocaleString("en-US")} on ${label}. The money is held until you are outbid or the auction ends.` });
      this.sendMarket(client, id.wallet, m?.q);
    });
    // /trades: the trainer's last trades, as the server recorded them.
    this.onMessage("trade:history", (client: Client) => {
      const w = this.identity.get(client.sessionId)?.wallet;
      if (!w) return;
      const log = ((getSave(w) as any)?.tradeLog ?? []) as TradeLogEntry[];
      if (!Array.isArray(log) || !log.length) return this.chatTo(client, "You have not traded with anyone yet.", "gray");
      this.chatTo(client, `Your last ${log.length} trade${log.length === 1 ? "" : "s"}:`, "gold");
      for (const e of [...log].reverse())
        this.chatTo(client, `${new Date(e.at).toISOString().slice(0, 16).replace("T", " ")} UTC, with ${e.with}: you gave ${e.gave}; you got ${e.got}.`, "white");
    });
    this.onMessage("trade:offer", (client: Client, m: { kind?: string; name?: string; qty?: number; uid?: string; amount?: number }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      const t = this.trades.get(client.sessionId), w = this.identity.get(client.sessionId)?.wallet;
      if (!t || !w) return;
      const o = t.offers[client.sessionId], inv = projectInventory(getSave(w));
      const err = m?.kind === "item" ? offerItem(inv, o, String(m.name ?? ""), Number(m.qty))
        : m?.kind === "mon" ? offerMon(inv, o, String(m.uid ?? ""))
        : m?.kind === "money" ? offerMoney(this.moneyOf(w), o, Number(m.amount))
        : "That can't be traded.";
      if (err) return this.pushTrade(t, err, client.sessionId);
      for (const side of Object.values(t.offers)) side.confirmed = false; // any change withdraws both confirmations
      this.pushTrade(t);
    });
    this.onMessage("trade:remove", (client: Client, m: { kind?: string; name?: string; uid?: string }) => {
      const t = this.trades.get(client.sessionId);
      if (!t) return;
      const o = t.offers[client.sessionId];
      if (m?.kind === "item") removeItem(o, String(m.name ?? "")); else if (m?.kind === "mon") removeMon(o, String(m.uid ?? "")); else return;
      for (const side of Object.values(t.offers)) side.confirmed = false;
      this.pushTrade(t);
    });
    this.onMessage("trade:unconfirm", (client: Client) => {
      const t = this.trades.get(client.sessionId);
      if (!t) return;
      t.offers[client.sessionId].confirmed = false;
      this.pushTrade(t);
    });
    this.onMessage("trade:cancel", (client: Client) => {
      const t = this.trades.get(client.sessionId);
      if (t) this.endTrade(t, `${this.identity.get(client.sessionId)?.name ?? "A trainer"} cancelled the trade.`);
    });
    this.onMessage("trade:confirm", (client: Client) => {
      const t = this.trades.get(client.sessionId);
      if (!t) return;
      t.offers[client.sessionId].confirmed = true;
      const ia = this.identity.get(t.a), ib = this.identity.get(t.b);
      if (!ia?.wallet || !ib?.wallet) return this.endTrade(t, "The trade is off.");
      if (!t.offers[t.a].confirmed || !t.offers[t.b].confirmed) return this.pushTrade(t);
      const fail = (why: string) => { for (const side of Object.values(t.offers)) side.confirmed = false; this.pushTrade(t, why); };
      if (this.busyFor(t.a) || this.busyFor(t.b)) return fail("One of you is in a battle. Confirm again after it.");
      // Settled on the inventories as they are stored NOW, both offers checked before anything moves.
      const invA = projectInventory(getSave(ia.wallet)), invB = projectInventory(getSave(ib.wallet));
      const gaveA = offerSummary(invA, t.offers[t.a]), gaveB = offerSummary(invB, t.offers[t.b]);
      const saidA = offerSummary(invA, t.offers[t.a], false), saidB = offerSummary(invB, t.offers[t.b], false), at = Date.now();
      const r = settleTrade({ inv: invA, money: this.moneyOf(ia.wallet), offer: t.offers[t.a] }, { inv: invB, money: this.moneyOf(ib.wallet), offer: t.offers[t.b] });
      if ("error" in r) return fail(r.error);
      updateSave(ia.wallet, { bag: invA.bag, party: invA.party, storage: invA.storage, itemBox: invA.itemBox, money: r.moneyA, tradeLog: withTradeLog(getSave(ia.wallet), { at, with: ib.name, gave: saidA, got: saidB }) });
      updateSave(ib.wallet, { bag: invB.bag, party: invB.party, storage: invB.storage, itemBox: invB.itemBox, money: r.moneyB, tradeLog: withTradeLog(getSave(ib.wallet), { at, with: ia.name, gave: saidB, got: saidA }) });
      console.log(`[trade] ${ia.name} (${ia.wallet.slice(0, 6)}…) gave ${gaveA} | ${ib.name} (${ib.wallet.slice(0, 6)}…) gave ${gaveB}`);
      logTrade({ wallet: ia.wallet, name: ia.name, gave: saidA }, { wallet: ib.wallet, name: ib.name, gave: saidB }, at);
      for (const [sid, wallet, money] of [[t.a, ia.wallet, r.moneyA], [t.b, ib.wallet, r.moneyB]] as [string, string, number][]) {
        const c = this.clients.find((x) => x.sessionId === sid);
        if (!c) continue;
        this.sendInventory(c, wallet, "");
        c.send("econ", { money });
      }
      this.endTrade(t, "Trade complete! Check your Item Box.", true);
    });
    this.onMessage("portablepc:want", (client: Client, m: { map?: number }) => {
      if (m?.map == null) return;
      const map = m.map | 0, now = Date.now();
      const pcs: { x: number; y: number; until: number }[] = [];
      for (const [k, v] of this.portablePCs) {
        if (v.until <= now) { this.portablePCs.delete(k); continue; }
        const [mp, xy] = k.split(":");
        if (+mp !== map) continue;
        const [x, y] = xy.split(",").map(Number);
        pcs.push({ x, y, until: v.until });
      }
      if (pcs.length) client.send("portablepc:sync", { map, pcs });
    });

    // Leaderboard: client reports caught species (sync on join + each new catch).
    this.onMessage("caught", (client: Client, msg: { species?: string | string[] }) => {
      const id = this.identity.get(client.sessionId);
      if (!id) return;
      let list = Array.isArray(msg?.species) ? msg.species : msg?.species ? [msg.species] : [];
      // The leaderboard counts what the server can account for too (dex.ts).
      if (ownsInventory() && id.rank !== "admin") { const known = knownSpecies(getSave(id.wallet)); list = list.filter((s) => known.has(String(s).toLowerCase())); }
      recordCaught(id.wallet, id.name, list);
    });

    // Chat: relay to everyone. Only real players (with an identity) can send,
    // so spectators can read the chat but never post.
    this.onMessage("chat", (client: Client, msg: { text?: string; channel?: string }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      const id = this.identity.get(client.sessionId);
      // A signed-in trainer only, on the live server (audit 2026-12-08: a spectator with no wallet
      // could chat, and a fresh one shed any mute). Control characters become spaces: a newline
      // let one message draw extra, fake lines (a forged "[From: …]" or system line) in the chat.
      if (!id || (!id.wallet && process.env.NODE_ENV === "production")) return;
      const muted = this.modMuted(id);
      if (muted) return this.chatTo(client, muted, "red");
      let text = String(msg?.text ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").slice(0, 200).trim();
      if (!text) return;
      // Channel the message was posted to (one of the chat tabs); unknown → English.
      const CHANNELS = ["english", "trade", "local", "nonenglish", "clan"];
      let channel = CHANNELS.includes(String(msg?.channel)) ? String(msg!.channel) : "english";
      // "% - add this symbol at the start of your message to post in Clan chat"
      if (text.startsWith("%")) { channel = "clan"; text = text.slice(1).trim(); if (!text) return; }
      // Name color: admins red, Gold Members gold, everyone else white.
      const color = id.rank === "admin" ? "red" : id.staff === "globalmod" ? "gmod" : id.staff === "mod" ? "mod" : id.gm ? "gold" : "white";
      // Clan chat is members-only and scoped to a single clan (clans.ts). Moderated like the rest.
      if (channel === "clan") {
        const clan = clans.clanOf(id.wallet);
        if (!clan) return this.chatTo(client, "You are not in a clan.", "red");
        const v = checkChat(id.wallet || id.name, text, id.rank === "admin", channel);
        if (!v.ok) return this.chatTo(client, v.notice, "red");
        for (const c of this.clients) {
          const w = this.identity.get(c.sessionId)?.wallet;
          if (w && clan.members[w]) c.send("chat", { id: client.sessionId, name: id.name, text, color, channel });
        }
        logChat(id.wallet, channel, text);
        return;
      }

      // Moderation runs HERE, on the server, before anything is broadcast — a
      // client-side filter is bypassed by anyone who opens devtools.
      //
      // Keyed by WALLET, not session id: keyed by session, a spammer would shed
      // their mute simply by reconnecting.
      const verdict = checkChat(id.wallet || id.name, text, id.rank === "admin", channel);
      if (!verdict.ok) {
        return this.chatTo(client, verdict.notice, "red"); // only the offender sees this
      }

      // Local chat: only the trainers standing on the sender's map hear it.
      if (channel === "local") {
        const here = this.state.players.get(client.sessionId)?.map;
        for (const c of this.clients) if (this.state.players.get(c.sessionId)?.map === here) c.send("chat", { id: client.sessionId, name: id.name, text, color, channel });
        logChat(id.wallet, channel, text);
        return;
      }
      this.broadcast("chat", { id: client.sessionId, name: id.name, text, color, channel });
      logChat(id.wallet, channel, text);
    });

    // PRIVATE MESSAGES — `@username <text>` and /r. Routed HERE because only the server knows
    // who is online and under what (server-stored) name; the client just names a target.
    //
    // Online-only, by design: there is no offline inbox, so a DM to someone who isn't here
    // fails loudly rather than vanishing. Moderation runs on DMs exactly as it does on public
    // chat — a DM is still a message from one player to another, and the mute ladder is keyed
    // by wallet, so a muted spammer can't simply switch to whispering people instead.
    this.onMessage("chat:dm", (client: Client, msg: { to?: string; text?: string }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      const id = this.identity.get(client.sessionId);
      if (!id) return;
      if (!id.wallet && process.env.NODE_ENV === "production") return;
      const muted = this.modMuted(id);
      if (muted) return this.chatTo(client, muted, "red");
      const to = String(msg?.to ?? "").trim().slice(0, 40);
      // Control characters become spaces, as in public chat (a newline drew fake lines).
      const text = String(msg?.text ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").slice(0, 200).trim();
      if (!to || !text) return;

      const verdict = checkChat(id.wallet || id.name, text, id.rank === "admin", "english");
      if (!verdict.ok) return this.chatTo(client, verdict.notice, "red");

      // Find the target among the players actually in the room, by their SERVER-stored name.
      let target: Client | null = null;
      let targetName = to;
      for (const c of this.clients) {
        const ci = this.identity.get(c.sessionId);
        if (ci?.name.toLowerCase() === to.toLowerCase()) { target = c; targetName = ci.name; break; }
      }
      if (!target) return this.chatTo(client, `No player named "${to}" is online.`, "red");
      if (target === client) return this.chatTo(client, "You can't message yourself.", "red");
      if (social.ignores(this.identity.get(target.sessionId)?.wallet, id.wallet, id.rank === "admin")) return this.chatTo(client, `${targetName} is not accepting your messages.`, "red");

      // Both ends see the message. `dm` carries the OTHER party's name, which is what the
      // receiving client remembers so that /r knows who to answer.
      const dm = (c: Client, line: string, from: string) =>
        c.send("chat", { id: "", name: "", text: line, color: "pm", channel: "system", notice: true, dm: from });
      // The original's private-message lines: "[From: name]" and "[To: name]", in yellow (#F4F400).
      dm(target, `[From: ${id.name}] ${text}`, id.name);
      dm(client, `[To: ${targetName}] ${text}`, ""); // no `dm` name back to the sender: /r replies to who messaged YOU
      logDm(id.wallet, targetName, this.identity.get(target.sessionId)?.wallet, id.name, text);
    });

    // Persistence: client requests its saved state on join, and pushes saves.
    // $PLAY Credit Shop purchase: validate the on-chain payment, then deliver to the Item Box.
    this.onMessage("buy:play", async (client: Client, m: { sig?: string; item?: string }) => {
      const id = this.identity.get(client.sessionId);
      const item = String(m?.item ?? "");
      // SEASONAL STOCK (the Lucky Egg is Easter-only). Checked HERE rather than in playbuy because
      // this is the only place that knows the EFFECTIVE season — an admin `/season` override as well
      // as the calendar. Gate on the calendar alone and a forced Easter would put the item on the
      // client's shelf while the server refused to sell it.
      // ⚠ This is a BACKSTOP, not the real gate: by the time we see the signature the player has
      // already paid on-chain. Out of season the item is not on the shelf at all (ui.ts), so an
      // honest client can never reach this — only a tampered one, which is its own problem.
      const need = creditSeason(item);
      if (need) {
        const s = await seasonNow(this.presence);
        if (s.season !== need) {
          return client.send("buy:play:result", { error: `${item} is only sold during the ${SEASON_LABEL[need as Season] ?? need} event.` });
        }
      }
      const res = await processPlayPurchase(id?.wallet ?? "", String(m?.sig ?? ""), item);
      // A mount that rolled its Shiny variant in the Credit Shop gets the same global notice as other shops.
      if (res.ok && res.shinyMount) this.globalNotice(`${id?.name ?? "Someone"} got a Shiny ${res.baseName} from the PokePlay Shop!`, "yellow");
      client.send("buy:play:result", res);
    });
    // Credits (shared credits.ts): bought on-chain, spent in the PokePlay Shop, or redeemed from a
    // 100 Credit Voucher. Every answer carries the balance as it now stands.
    this.onMessage("credits:chain", async (client: Client) => {
      const w = this.identity.get(client.sessionId)?.wallet ?? "";
      client.send("credits:result", { kind: "chain", ...(await chainInfo(w)), credits: creditsOf(w ? getSave(w) : null) });
    });
    this.onMessage("credits:buy", async (client: Client, m: { sig?: string; credits?: number }) => {
      const w = this.identity.get(client.sessionId)?.wallet ?? "";
      const res = await processCreditPurchase(w, String(m?.sig ?? ""), Number(m?.credits));
      client.send("credits:result", { kind: "buy", ...res, credits: res.credits ?? creditsOf(w ? getSave(w) : null) });
    });
    this.onMessage("credits:spend", async (client: Client, m: { item?: string }) => {
      const id = this.identity.get(client.sessionId);
      const item = String(m?.item ?? "");
      const need = creditSeason(item); // seasonal stock, as for "buy:play" above
      if (need && (await seasonNow(this.presence)).season !== need) {
        return client.send("credits:result", { kind: "spend", error: `${item} is only sold during the ${SEASON_LABEL[need as Season] ?? need} event.` });
      }
      const res = buyWithCredits(id?.wallet ?? "", item);
      if (res.ok && res.shinyMount) this.globalNotice(`${id?.name ?? "Someone"} got a Shiny ${res.baseName} from the PokePlay Shop!`, "yellow");
      client.send("credits:result", { kind: "spend", ...res });
    });
    // A gift from the PokePlay Shop: the buyer pays in Credits, the item lands in the other
    // trainer's Item Box (online or not), and they're told who sent it.
    this.onMessage("credits:gift", async (client: Client, m: { item?: string; to?: string }) => {
      const id = this.identity.get(client.sessionId);
      const reply = (r: Record<string, unknown>) => client.send("credits:result", { kind: "gift", credits: creditsOf(id?.wallet ? getSave(id.wallet) : null), ...r });
      if (!id?.wallet) return reply({ error: "You must be logged in with a wallet." });
      const item = String(m?.item ?? "");
      const toName = String(m?.to ?? "").trim().slice(0, 40);
      if (!toName) return reply({ error: "Type the name of the trainer the gift is for." });
      const { wallet: to, online } = this.resolveTarget(toName);
      if (!to || !getSave(to)) return reply({ error: `There's no trainer called "${toName}".` });
      if (to === id.wallet) return reply({ error: "That's you! Use Buy to get it for yourself." });
      const label = getName(to) || toName;
      if (social.ignores(to, id.wallet, rankOf(id.wallet) === "admin")) return reply({ error: `${label} isn't accepting gifts from you.` });
      const need = creditSeason(item);
      if (need && (await seasonNow(this.presence)).season !== need)
        return reply({ error: `${item} is only sold during the ${SEASON_LABEL[need as Season] ?? need} event.` });
      const res = buyWithCredits(id.wallet, item, to);
      if (!res.ok) return reply({ error: res.error, credits: res.credits });
      const got = res.delivered ?? item;
      if (online) online.send("itembox:push", { box: res.itemBox, note: `🎁 ${id.name} sent you a gift: ${res.shinyMount ? "a SHINY " : ""}${got}! Check your Item Box to claim it.` });
      if (res.shinyMount) this.globalNotice(`${id.name}'s gift to ${label} rolled a Shiny ${res.baseName}!`, "yellow");
      reply({ ok: true, credits: res.credits, delivered: got, shinyMount: res.shinyMount, to: label, online: !!online });
    });
    this.onMessage("credits:redeem", (client: Client, m: { item?: string }) => {
      const w = this.identity.get(client.sessionId)?.wallet;
      if (!w) return client.send("credits:result", { kind: "redeem", error: "You must be logged in with a wallet." });
      const save = getSave(w);
      const item = voucherCredits(String(m?.item ?? "")) ? String(m!.item) : "100 Credit Voucher";
      const r = redeemVoucher(save, projectInventory(save).bag, item);
      if ("error" in r) return client.send("credits:result", { kind: "redeem", error: r.error, credits: creditsOf(save) });
      updateSave(w, r.patch);
      shadowSpent(w, item, 1);
      client.send("credits:result", { kind: "redeem", ok: true, credits: r.credits, worth: r.worth });
    });
    this.onMessage("load:request", (client: Client) => {
      const id = this.identity.get(client.sessionId);
      const blob = id?.wallet ? (getSave(id.wallet) as Record<string, unknown> | null) : null;
      // EXP saved under the old level³ curve moves onto the original game's table (shared exp.ts):
      // same level, same share of the way to the next. It recognises an old value by itself, so
      // this runs on every load and only ever changes a Pokémon once.
      if (blob && id?.wallet) {
        const inv = projectInventory(blob);
        if (rescaleOldExpAll([...inv.party, ...inv.storage, ...inv.itemBox.pokemon]) > 0)
          updateSave(id.wallet, { party: inv.party, storage: inv.storage, itemBox: inv.itemBox });
      }
      // uid back-fill (3f): every owned Pokémon gets a stable server-assigned uid so the
      // client + server share one id space for intents. projectInventory returns refs INTO
      // the blob, so ensureUids stamps the real mon objects; persist if any were added.
      // Gated by PP_SHADOW so an un-flagged server makes ZERO new writes (instant rollback).
      if (blob && id?.wallet && shadowEnabled()) {
        const inv = projectInventory(blob);
        const mons = [...inv.party, ...inv.storage, ...inv.itemBox.pokemon];
        const missing = mons.some((m) => !m.uid);
        ensureUids(mons);
        if (missing) updateSave(id.wallet, { party: inv.party, storage: inv.storage, itemBox: inv.itemBox });
        // Every trainer is guaranteed an Old Rod and an Old Pickaxe. The client hands itself both
        // on load when they're missing (state.ts applyPlayer); do the same to the stored bag, or
        // the server's copy is two items short of the client's from the first save on.
        const tools = STARTER_TOOLS.filter((t) => !((inv.bag[t] ?? 0) > 0));
        if (tools.length) updateSave(id.wallet, { bag: { ...inv.bag, ...Object.fromEntries(tools.map((t) => [t, 1])) } });
        // The client's load-time tidying (merged items, removed berries), done to the stored copy too.
        const now = projectInventory(getSave(id.wallet));
        const split = !(getSave(id.wallet) as any)?.sashSplit;
        if (migrateInventory(now, split) || split) updateSave(id.wallet, { bag: now.bag, party: now.party, storage: now.storage, itemBox: now.itemBox, sashSplit: true });
      }
      // A key item owed on an achievement that was paid before the key was among its rewards.
      if (blob && id?.wallet) {
        const bagNow = projectInventory(getSave(id.wallet)).bag;
        const owed = owedKeyItems(getSave(id.wallet), bagNow);
        if (owed.length) {
          updateSave(id.wallet, { bag: { ...bagNow, ...Object.fromEntries(owed.map((k) => [k, 1])) } });
          shadowGrant(id.wallet, owed.map((item) => ({ item, qty: 1 })));
        }
      }
      // Once the server owns the inventory, a new trainer's bag has to be STORED: the client's
      // first save no longer brings one.
      if (id?.wallet && ownsInventory() && (!blob || typeof blob.bag !== "object" || blob.bag === null))
        updateSave(id.wallet, { bag: { ...NEW_TRAINER_BAG, ...Object.fromEntries(STARTER_TOOLS.map((t) => [t, 1])) } });
      client.send("load", blob);
      // SHADOW (3f, gated by PP_SHADOW): seed the server's parallel inventory copy from
      // the loaded (now uid-stamped) state, advanced by intents + diffed on save. Inert off.
      // A save with no bag yet (a wallet that has only claimed its name, or has nothing at all) is
      // a new trainer, whose client starts with the new-trainer bag: start the server's copy from
      // the same thing, or every new account's first save reads as five items it never heard about.
      const isNew = !blob || typeof blob.bag !== "object" || blob.bag === null;
      seedShadow(id?.wallet, isNew ? { ...(blob ?? {}), bag: { ...NEW_TRAINER_BAG } } : blob);
    });
    this.onMessage("save", (client: Client, blob: unknown) => {
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet || !blob || typeof blob !== "object") return;
      // SERVER-OWNED FIELDS: money is authoritative on the server — strip it from
      // client saves so a tampered blob can never set/inflate it. It only changes
      // via validated intents (buy / admin) or server-granted income (gym wins).
      const clean = { ...(blob as Record<string, unknown>) };
      delete clean.money;
      delete clean.gmUntil; // Gold Membership is server-owned too — never set by the client
      delete clean.credits; // Credits are server-owned: bought, won or redeemed, never set by the client (playbuy.ts)
      delete clean.pp; // Philanthropist Points are server-owned — earned ONLY by donating to an Altar
      delete clean.safariUntil; // Safari passes are server-owned — granted only via the "safari" intent
      delete clean.alteringUntil; // so is the Altering Cave pass: started only by the "altering" intent
      // The trainer name is claimed once via the signature-verified POST /profile and
      // is permanent. Stripping it here stops a tampered blob from renaming itself to
      // an already-taken name (the /profile uniqueness check is the only gate).
      // setSave() re-adds the stored name when a blob omits it, so nothing is lost.
      delete clean.name;
      // The tower run is server-owned: it only changes when a tower battle the server ran finishes.
      delete clean.towerStreak;
      delete clean.towerBest;
      delete clean.pvp; // the Ranked record: it moves only when a match the server ran ends (pvprank.ts)
      delete clean.pvpRandom; // and the Random one
      delete clean.noInvites; // the "Disable Invites" option, set by clan:opt
      delete clean.friends; delete clean.ignored; // the Friends / Ignore lists (social.ts), set by social:*
      delete clean.tourPart; // the day a tournament's participation prize was last paid (tournament.ts)
      delete clean.miningXp; // earned only by breaking rocks, which the server resolves
      delete clean.mineLle; // and so is the miner's LLE for the Regis (shared lle.ts)
      delete clean.quests; // counted from battles the server ran, and paid by it (quests.ts)
      delete clean.fishingXp; // earned only by hooking something, which the server pays (fishing.ts)
      delete clean.achievementsClaimed; // ticked off only when the server pays one (achievements.ts)
      delete clean.boxesOpened; // the boxes' bad-luck counter, moved only when the server opens one (boxes.ts)
      delete clean[PRIZED_FIELD]; // the trainer rematch windows are the server's (rematch.ts)
      delete clean.mutedUntil; // a moderator's mute and ban (admin:mod), never the client's to lift
      delete clean.bannedUntil;
      delete clean.wildLle; // the legendaries' LLE counters: settled by the server's own encounter rolls (encounter.ts)
      delete clean.giftsClaimed; // the server's record of the one-time gifts (intent "gift")
      delete clean.hasStarter; // set by the server when it hands out the starter (starter.ts), never by a save
      delete clean.totalBattleEarnings; // counted where battle money is paid (the Millionaire achievements)
      delete clean.tradeLog; // the trainer's last trades, written when one settles
      delete clean.marketSold; // and what they sold on the Global Market
      delete clean.ppEarned; // Philanthropist Points earned in all, and
      delete clean.deeds; // the deeds done for others: counted where they are paid (shared deeds.ts)
      delete clean.sashSplit; // the mark that this save's Focus Sashes have been sorted (ownparty.ts)
      // Grant starting money ONCE to an account with none recorded yet (new
      // players, whose client default never persists now that money is stripped).
      const existing = getSave(id.wallet) as any;
      if (!existing || typeof existing.money !== "number") clean.money = STARTING_MONEY;
      // An Elite Four title is the server's to give (flags.ts): one the store already has stays,
      // one it never gave is reported, and with `PP_ENFORCE` dropped. Never an admin's.
      // The same goes for the Catcher and fossil flags, and for every badge.
      const refuseFlags = enforces("flags") && id.rank !== "admin";
      const fl = guardFlags(clean.flags, existing?.flags, refuseFlags);
      if (fl.flags) clean.flags = fl.flags;
      const bd = guardBadges(clean.badges, existing?.badges, refuseFlags);
      if (bd.flags) clean.badges = bd.flags;
      // The caught list is the server's once the inventory is (dex.ts): a save may only name
      // species the store has, or that are in the stored party or PC. Never an admin's.
      if (ownsInventory() && id.rank !== "admin") {
        const cg = guardCaught(clean.caught, existing);
        if (cg.caught) clean.caught = cg.caught;
        if (cg.claimed.length) console.warn(`[dexcheck] ${id.name} (${id.wallet.slice(0, 6)}…): the save claims ${cg.claimed.length} caught species the server never stored (${cg.claimed.slice(0, 5).join(", ")}${cg.claimed.length > 5 ? ", …" : ""}); left out`);
      }
      // Nor may a save switch a field move on (`canSurf` …): that comes with a badge. An admin's
      // client switches all four on to test with, and is left alone.
      const hms = id.rank === "admin" ? [] : guardHMs(clean, existing, refuseFlags);
      const claimed = [...fl.claimed, ...bd.claimed.map((b) => `the ${b} Badge`), ...hms.map((m) => `HM ${m}`)];
      if (claimed.length && (shadowEnabled() || enforces("flags")))
        console.warn(`[flagcheck] ${id.name} (${id.wallet.slice(0, 6)}…): the save claims ${claimed.join(", ")}, which the server never gave${refuseFlags ? " (refused)" : ""}`);
      // THE CUTOVER (PP_OWN): party, bag, storage and Item Box are the server's. What the client
      // sent of them is only compared, below; the stored ones stay as they are.
      if (ownsInventory()) for (const f of ["party", "bag", "storage", "itemBox"]) delete clean[f];
      // What is left is small (flags, the Pokédex, settings). A save far past that is junk being
      // stuffed into the store, which every write re-serialises (audit 2026-12-08): refused.
      if (ownsInventory()) {
        const size = JSON.stringify(clean).length;
        if (size > MAX_SAVE_REST_BYTES) { console.warn(`[savecheck] ${id.name} (${id.wallet.slice(0, 6)}…): a ${size}-byte save refused`); return; }
      }
      // What this save removed from the bag is what the player may now be about to "use" (itemuse.ts).
      this.useCredits.noteSave(client.sessionId, existing?.bag, clean.bag as any, Date.now(), isServerUsed);
      setSave(id.wallet, clean);
      // SHADOW: diff the server's intent-built inventory vs what the client saved. A
      // divergence is an engine-parity bug to fix before the cutover. Monitoring only.
      // Settled: lag between the two sides is given time to resolve, and a save sent mid-battle
      // isn't compared (see shadowWatch).
      const divergences = shadowWatch(id.wallet, blob, { inBattle: this.battles.has(client.sessionId) });
      if (divergences.length) console.warn(`[shadow] ${id.name} (${id.wallet?.slice(0, 6)}…): ${divergences.join(" | ")}${ownsInventory() ? " (client corrected)" : ""}`);
      if (divergences.length) this.sendInventory(client, id.wallet, "Your game was out of step with the server and has been brought back in line.");
    });

    // SHADOW intents (3f): the client mirrors each party/bag/storage/itemBox mutation it
    // makes as an intent; the server applies it to its shadow copy (validated via the
    // same 3c/3d engines). Gated OFF by default — no effect on live play until enabled.
    this.onMessage("inv:intent", (client: Client, intent: Intent) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet || !intent || typeof (intent as any).kind !== "string") return;
      // SECURITY (audit 2026-12-08): no reshuffling the party, PC or held items in the middle of a
      // battle or a trade. The battle fights a copy and pays HP, EXP and a used Focus Sash back BY
      // PARTY SLOT, and a trade re-finds its Pokémon by uid: so taking the Sash off mid-fight kept a
      // one-use item forever, swapping a fainted Pokémon into the fighter's slot revived it, and
      // stripping a confirmed trade offer handed the partner less than they agreed to. A heal and a
      // plain item spend (a Repel) are harmless and still go through.
      const k0 = (intent as any).kind;
      if (k0 !== "heal" && k0 !== "item:spend" && (this.busyFor(client.sessionId) || this.trades.has(client.sessionId))) {
        return this.sendInventory(client, id.wallet, this.trades.has(client.sessionId) ? "Finish your trade first." : "Finish your battle first.");
      }
      // A party heal: report one the server can't account for (healcheck.ts). Nothing is refused.
      if ((intent as any).kind === "heal" && shadowEnabled()) {
        const p = this.state.players.get(client.sessionId), now = Date.now();
        const here = p ? mapNumbered(p.map) : null;
        const pcs: { x: number; y: number }[] = [];
        for (const [k, v] of this.portablePCs) {
          const m = /^(\d+):(-?\d+),(-?\d+)$/.exec(k);
          if (m && p && +m[1] === p.map && v.until > now) pcs.push({ x: +m[2], y: +m[3] });
        }
        const lost = this.lastLoss.get(client.sessionId);
        const why = healReason({
          mapName: here?.name, npcTypes: (here?.npcs ?? []).map((n) => n.npcType), at: p ? { x: p.x, y: p.y } : undefined,
          portablePcs: pcs, placingPortablePc: this.useCredits.has(client.sessionId, PORTABLE_PC, now),
          msSinceLoss: lost === undefined ? undefined : now - lost, admin: id.rank === "admin",
        });
        if (!why) console.warn(`[healcheck] ${id.name}: healed on ${here?.name ?? `map ${p?.map}`} at ${p?.x},${p?.y} with no nurse, PC or lost battle${ownsInventory() ? " (refused)" : ""}`);
        // Once the party is the server's, a heal from nowhere is simply not given.
        if (!why && ownsInventory()) return this.sendInventory(client, id.wallet, "Your party can't be healed here.");
      }
      // The Pre-Evo tutor's 50,000: taken here, with the move, not by a separate message the
      // client could leave out.
      const fee = intent.kind === "move:tutor" ? Math.max(0, tutorFee(projectInventory(getSave(id.wallet)), intent)) : 0;
      if (fee > this.moneyOf(id.wallet)) return this.sendInventory(client, id.wallet, "You can't afford that.");
      const out = shadowApply(id.wallet, intent);
      if (fee && (!out || out.ok)) {
        const money = this.moneyOf(id.wallet) - fee;
        updateSave(id.wallet, { money });
        client.send("econ", { money });
      }
      // The client has already done this to its own copy. If the server wouldn't, put it right now
      // rather than at the next settled save.
      if (out && !out.ok && ownsInventory()) {
        console.warn(`[intent] ${id.name}: ${(intent as any).kind} refused: ${out.message}`);
        this.sendInventory(client, id.wallet, out.message);
      }
      // The Ability Capsule's result is the server's roll: send it back, with what it became.
      else if (out?.ok && ownsInventory() && /^Ability Capsule/.test(String((intent as any).item ?? ""))) this.sendInventory(client, id.wallet, out.message);
    });

    // An admin's /give and the admin item panel: an item or a Pokémon out of thin air, which the
    // server's copy has to hear about like anything else. Admins only.
    this.onMessage("admin:grant", (client: Client, m: { item?: string; qty?: number; mon?: any }) => {
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet || id.rank !== "admin") return;
      const qty = Math.max(1, Math.min(9999, Math.floor(Number(m?.qty ?? 1)) || 1));
      // Always a NEW uid (security follow-up 2026-12-08): the client's could copy one already in someone's party.
      const mon = m?.mon && typeof m.mon === "object" && isRealSpecies(String(m.mon.species ?? "")) ? ensureUid({ ...m.mon, uid: undefined }) : undefined;
      shadowAdminGrant(id.wallet, { item: typeof m?.item === "string" ? m.item.slice(0, 80) : undefined, qty, mon });
    });

    // An admin's /level, /setiv, /setnature … on one of their own Pokémon: the server's copy follows,
    // or (once the server owns the party) the edit would be undone by the next sync.
    this.onMessage("admin:setmon", (client: Client, m: { mon?: any }) => {
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet || id.rank !== "admin") return;
      const mon = m?.mon && typeof m.mon === "object" && typeof m.mon.uid === "string" && isRealSpecies(String(m.mon.species ?? "")) ? m.mon : undefined;
      if (mon && !this.battles.has(client.sessionId)) shadowAdminSet(id.wallet, mon);
    });

    // Server-authoritative economy intents. The client never mutates money; it
    // requests an action and the server validates, applies, persists, and pushes
    // back the authoritative balance via an "econ" message.
    this.onMessage("intent", (client: Client, msg: { type?: string; item?: string; amount?: number; qty?: number; days?: number; target?: string; region?: string; species?: string; level?: number; shiny?: boolean }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      const id = this.identity.get(client.sessionId);
      if (!id?.wallet) return;
      const w = id.wallet;
      if (msg.type === "buy") {
        const item = String(msg.item ?? "");
        const price = shopPrice(item);
        const cur = this.moneyOf(w);
        if (price == null) return client.send("econ", { money: cur, error: "That item isn't for sale." });
        // Where the purchase was made is LOGGED, not checked (security follow-up 2026-12-08): which NPC
        // sells what lives in the client, so a rule here could refuse honest buyers.
        { const here: any = mapNumbered(this.state.players.get(client.sessionId)?.map ?? -1); if (!(here?.shops?.length) && !this.isAdminSession(client)) this.noteShut(client, `bought ${item} on ${here?.name ?? "?"} (no mart on that map)`, "shop"); }
        if (cur < price) return client.send("econ", { money: cur, error: "Not enough money!" });
        const next = cur - price;
        // The item goes into the STORED bag in the same step as the charge. (It used to be the
        // client that added it, so paying and receiving were two separate things.) A mount rolls
        // for its Shiny variant here, as in the token shops.
        const got = mountDelivery(item);
        const bag = projectInventory(getSave(w)).bag;
        updateSave(w, { money: next, bag: { ...bag, [got.item]: (bag[got.item] ?? 0) + 1 } });
        shadowGrant(w, [{ item: got.item, qty: 1 }]);
        if (got.mountShiny) this.globalNotice(`${id.name} got a Shiny ${item} from a Mount Shop!`, "yellow");
        return client.send("econ", { money: next, bought: item, delivered: got.item });
      }
      // Token shops: price, balance, shiny and the Pokémon itself are all decided here. The PP Shop
      // goes through this too, and this is what actually takes the points: the client can't write them.
      if (msg.type === "token-shop") {
        const r = buyFromTokenShop(getSave(w), String((msg as any).shop ?? ""), String(msg.item ?? ""), { gm: this.isGm(w), catcher: id.name });
        if ("error" in r) return client.send("shop:token:result", { error: r.error });
        updateSave(w, r.patch);
        shadowPurchase(w, r);
        if (r.shiny || r.legendary || r.mountShiny) this.pendingGrant.set(client.sessionId, { name: r.mon ? String(r.mon.name ?? r.mon.species) : String(msg.item ?? "").slice(0, 32), shiny: !!(r.shiny || r.mountShiny), legendary: !!r.legendary && !!r.mon, at: Date.now() });
        return client.send("shop:token:result", { coin: r.coin, balance: r.balance, item: r.item, mountShiny: r.mountShiny, mon: r.mon, shiny: r.shiny, legendary: r.legendary });
      }
      // Quests: taking one on, and handing a finished one in for its reward. The count in between
      // moves only at the end of a wild battle (battle:choose), never on the client's say-so.
      // Not checked yet: that the player is standing at the quest's NPC.
      if (msg.type === "quest-accept" || msg.type === "quest-complete") {
        const qid = Number((msg as any).quest);
        const save = getSave(w);
        if (!questsOpen()) return client.send("quest:result", { error: "Quests are closed while they are being reworked.", quests: questBook(save) });
        if (this.checkAtNpc(client, questNpc(qid), `quest ${qid}'s NPC`, msg.type)) return client.send("quest:result", { error: NOT_AT_NPC, quests: questBook(save) });
        if (msg.type === "quest-accept") {
          const r = acceptQuest(questBook(save), qid, Date.now());
          if ("error" in r) return client.send("quest:result", { error: r.error, quests: questBook(save) });
          updateSave(w, { quests: r.quests });
          return client.send("quest:result", { quests: r.quests });
        }
        const r = completeQuest(questBook(save), projectInventory(save).bag, qid, Date.now());
        if ("error" in r) return client.send("quest:result", { error: r.error, quests: questBook(save) });
        // and its flag, which map conditions (and Heatran) read
        updateSave(w, { quests: r.quests, bag: r.bag, flags: withAll(storedFlags(save), [questFlag(qid)]) ?? storedFlags(save), ...(r.money > 0 ? { money: this.moneyOf(w) + r.money } : {}) });
        shadowGrant(w, r.reward);
        if (r.money > 0) client.send("econ", { money: this.moneyOf(w) });
        return client.send("quest:result", { quests: r.quests, reward: r.reward });
      }
      // NPC gifts (HMs, key items, the free Old Pickaxe, Mom's Bike): the server hands them over,
      // from an NPC on the map it has the player on, once. See gifts.ts for what isn't checked yet.
      if (msg.type === "gift") {
        const giftId = String((msg as any).gift ?? "");
        // Mom's Bike is a cutscene, and the free tools come from vendors: only real NPC gifts are placed.
        if (npcGift(giftId) && this.checkAtNpc(client, byFunction(giftId), `the ${giftId} NPC`, "gift")) return client.send("gift:result", { error: NOT_AT_NPC });
        const giftSave = getSave(w) as any;
        const bag = projectInventory(giftSave).bag;
        const caughtN = Array.isArray(giftSave?.caught) ? new Set(giftSave.caught).size : 0;
        // Each gift ONCE per account, recorded on the save (audit 2026-12-08: "not in the bag" was the
        // only guard, so selling or trading Mom's ₽50,000 Bike away and asking again was a money tap).
        const claimed: string[] = Array.isArray(giftSave?.giftsClaimed) ? giftSave.giftsClaimed : [];
        if (claimed.includes(giftId)) return client.send("gift:result", { error: "You have already been given that." });
        const r = giftFor(giftId, this.state.players.get(client.sessionId)?.map, bag, caughtN);
        if ("error" in r) return client.send("gift:result", { error: r.error });
        updateSave(w, { bag: { ...bag, [r.item]: 1 }, giftsClaimed: [...claimed, giftId] });
        shadowGrant(w, [{ item: r.item, qty: 1 }]);
        return client.send("gift:result", { item: r.item });
      }
      // Boxes, eggs and vouchers: the server takes the item from the stored bag, rolls, builds any
      // Pokémon and stores the result (boxes.ts). The global notices for a special pull are sent
      // from here too, so they can't be made up.
      if (msg.type === "open") {
        const r = openBox(getSave(w), String(msg.item ?? ""), { catcher: id.name });
        if ("error" in r) return client.send("open:result", { error: r.error });
        updateSave(w, r.patch);
        shadowSpent(w, r.box, 1);
        shadowGrant(w, r.items);
        if (r.mon) shadowPurchase(w, { coin: null, cost: 0, mon: r.mon });
        if (r.mon && (r.shiny || r.legendary)) {
          if (r.legendary) this.globalNotice(`${id.name} got the Legendary ${r.shiny ? "Shiny " : ""}${r.mon.name} from a ${r.box}!`, "purple");
          else this.globalNotice(`${id.name} got a Shiny ${r.mon.name} from a ${r.box}!`, "yellow");
        }
        if (r.jackpot) {
          const won = r.items.map((x) => (x.qty > 1 ? `${x.qty}× ${x.item}` : x.item)).join(" + ");
          this.globalNotice(`${id.name} hit the JACKPOT and won ${won} from a ${r.box}!`, r.kind === "loot" ? "purple" : "event");
        }
        const { patch: _patch, ...reply } = r;
        return client.send("open:result", reply);
      }
      // Fossil revival: the server takes the 100 shards from the stored bag and builds the Pokémon.
      if (msg.type === "revive") {
        if (this.checkAtNpc(client, FOSSIL_EXPERT, "the Fossils Expert", "revive")) return client.send("mon:result", { error: NOT_AT_NPC });
        const r = reviveFossil(getSave(w), String(msg.item ?? ""), { catcher: id.name });
        if ("error" in r) return client.send("mon:result", { error: r.error });
        updateSave(w, r.patch);
        const revived = withAll(storedFlags(getSave(w)), [FOSSIL_FLAG]); // the Archaeologist achievement's flag
        if (revived) updateSave(w, { flags: revived });
        shadowSpent(w, r.shard, FOSSIL_SHARDS_NEEDED);
        shadowPurchase(w, { coin: null, cost: 0, mon: r.mon });
        if (r.shiny) this.globalNotice(`${id.name} got a Shiny ${r.mon.name} from a Fossil revival!`, "yellow");
        return client.send("mon:result", { mon: r.mon, shiny: r.shiny, toStorage: r.toStorage });
      }
      // The Altering Cave ticket: using it starts a 24-hour pass, and the clock is the server's. A
      // pass set by a save would be a free one; this takes the ticket from the stored bag first.
      if (msg.type === "altering") {
        const save = getSave(w) as any, now = Date.now();
        const running = Number(save?.alteringUntil) || 0;
        if (running > now) return client.send("mon:result", { error: "Your Altering Cave pass is still active.", until: running });
        const bag = { ...projectInventory(save).bag };
        if (!takeItems(bag, ALTERING_TICKET, 1)) return client.send("mon:result", { error: `You have no ${ALTERING_TICKET}.` });
        const until = now + ALTERING_MS;
        updateSave(w, { bag, alteringUntil: until });
        shadowSpent(w, ALTERING_TICKET, 1);
        return client.send("mon:result", { until });
      }
      // The starter: built here, once, for an account with no Pokémon (starter.ts).
      if (msg.type === "starter") {
        if (this.checkAtNpc(client, isOak, "Professor Oak", "starter")) return client.send("mon:result", { error: NOT_AT_NPC });
        const r = pickStarter(getSave(w), String(msg.species ?? ""), { catcher: id.name });
        if ("error" in r) return client.send("mon:result", { error: r.error });
        updateSave(w, r.patch);
        shadowPurchase(w, { coin: null, cost: 0, mon: r.mon });
        return client.send("mon:result", { mon: r.mon, shiny: r.shiny });
      }
      // Achievements: pays whatever the STORED save has finished and not been paid for. The client
      // sends its save first, then asks. See achievements.ts for which stats can be trusted so far.
      if (msg.type === "achievements") {
        const save = getSave(w);
        const r = claimAchievements(save, projectInventory(save).bag);
        if (r.done.length) {
          updateSave(w, { achievementsClaimed: r.claimed, bag: r.bag });
          shadowGrant(w, r.rewards);
        }
        return client.send("ach:result", { done: r.done, claimed: r.claimed, rewards: r.rewards });
      }
      if (msg.type === "sell") {
        // Sell gemstones to a Mining Vendor. The server owns money; the client owns the
        // bag (removes the item after a success), so we credit cash and light-check the
        // last-saved bag to reject obviously-forged sells.
        const item = String(msg.item ?? "");
        const qty = Math.max(1, Math.min(9999, (msg.qty ?? 1) | 0));
        const unit = gemSellPrice(item);
        const cur = this.moneyOf(w);
        if (unit == null) return client.send("econ", { money: cur, error: "I don't buy that here." });
        // Atomically deduct the sold gems from the saved bag AND credit money, so a
        // rapid double-sell can't be double-credited (the 2nd sees the reduced bag).
        const bag = { ...((getSave(w) as any)?.bag ?? {}) } as Record<string, number>;
        if ((bag[item] ?? 0) < qty) return client.send("econ", { money: cur, error: "You don't have those to sell." });
        bag[item] -= qty;
        if (bag[item] <= 0) delete bag[item];
        const next = cur + unit * qty;
        updateSave(w, { money: next, bag });
        return client.send("econ", { money: next, sold: item, qty });
      }
      if (msg.type === "spend") {
        // Pay for a service (e.g. move tutor). Validated against the balance; the
        // service itself (the move) is still client-side until that domain moves.
        const amount = Math.max(0, (msg.amount ?? 0) | 0);
        const cur = this.moneyOf(w);
        if (cur < amount) return client.send("econ", { money: cur, error: "Not enough money!" });
        const next = cur - amount;
        updateSave(w, { money: next });
        return client.send("econ", { money: next });
      }
      if (msg.type === "safari") {
        // Safari Zone pass — server-authoritative, per region, 24h. The client can
        // never set `safariUntil` (it's stripped from saves), so a pass can't be
        // forged or extended: only this validated purchase grants it.
        const region = String(msg.region ?? "").toLowerCase();
        const label = SAFARI_LABELS[region];
        const cur = this.moneyOf(w);
        if (!label) return client.send("econ", { money: cur, error: "Unknown Safari Zone." });
        const now = Date.now();
        const safariUntil = { ...((getSave(w) as any)?.safariUntil ?? {}) } as Record<string, number>;
        if ((safariUntil[region] ?? 0) > now) // already active — don't charge again
          return client.send("econ", { money: cur, safari: { region, until: safariUntil[region] }, error: "Your Safari pass is still active." });
        const SAFARI_PRICE = SAFARI_PRICES[region];
        if (!(SAFARI_PRICE > 0)) return client.send("econ", { money: cur, error: "Unknown Safari Zone." });
        if (cur < SAFARI_PRICE) return client.send("econ", { money: cur, error: "Not enough money for a Safari pass!" });
        const until = now + SAFARI_HOURS * 3_600_000;
        safariUntil[region] = until;
        updateSave(w, { money: cur - SAFARI_PRICE, safariUntil });
        return client.send("econ", { money: cur - SAFARI_PRICE, safari: { region, until } });
      }
      if (msg.type === "safari:expire") {
        // The client handled an online expiry (notified + evicted). Clear the (expired)
        // record so the next login doesn't announce the same expiry again. Only ever
        // removes an already-expired pass — it can't cancel an active one.
        const region = String(msg.region ?? "").toLowerCase();
        const safariUntil = { ...((getSave(w) as any)?.safariUntil ?? {}) } as Record<string, number>;
        if (region in safariUntil && (safariUntil[region] ?? 0) <= Date.now()) {
          delete safariUntil[region];
          updateSave(w, { safariUntil });
        }
        return;
      }
      if (msg.type === "slots") {
        // Celadon Game Corner slot machine — GAMBLE ₽, WIN CASINO COINS. The bet is a
        // ₽ tier (1,000 / 10,000 / 100,000); the server owns money so it validates and
        // deducts the ₽ authoritatively, then rolls the reels + coin payout (unforgeable
        // outcome). The won Casino Tokens go into the STORED bag here; the client only mirrors
        // them. (It used to be the one adding them, so a spin's winnings were whatever it said.)
        const bet = (msg.amount ?? 0) | 0;
        if (!tierFor(bet)) return client.send("econ", { money: this.moneyOf(w), error: "Invalid bet." });
        const money = this.moneyOf(w);
        if (money < bet) return client.send("econ", { money, error: "Not enough money!" });
        const nextMoney = money - bet;
        // Admin /jackpot test tool: this wallet's next spin is forced to the jackpot.
        const forced = forceJackpotWallets.delete(w);
        const res = forced ? jackpotResult(bet) : slotSpin(bet);
        const patch: Record<string, unknown> = { money: nextMoney };
        if (res.coinsWon > 0) {
          const bag = projectInventory(getSave(w)).bag;
          patch.bag = { ...bag, [CURRENCY_ITEM.casinotoken]: (bag[CURRENCY_ITEM.casinotoken] ?? 0) + res.coinsWon };
        }
        updateSave(w, patch);
        if (res.coinsWon > 0) shadowGrant(w, [{ item: CURRENCY_ITEM.casinotoken, qty: res.coinsWon }]);
        // 777 jackpot → purple global chat notice for everyone.
        if (res.jackpot) this.globalNotice(`${id.name} hit the JACKPOT at the Game Corner and won ${res.coinsWon.toLocaleString()} Casino Tokens!`, "purple");
        return client.send("econ", { money: nextMoney, slots: { grid: res.grid, coinsWon: res.coinsWon, lines: res.lines, bet, jackpot: res.jackpot } });
      }
      // Moderation (security follow-up 2026-12-08): /mute, /unmute, /kick, /ban, /unban by name.
      // Mutes and bans live on the target's save, so a reconnect or a server restart keeps them; a
      // ban refuses the join itself (onAuth). Admins can't be moderated. Every action is logged.
      if (msg.type === "admin:mod") {
        const level = this.levelOf(id); // admins, global mods and mods (staff.ts); moderate() checks the action
        if (!level) return;
        const r = this.moderate(id.name, String((msg as any).action ?? ""), String((msg as any).name ?? ""), (msg as any).minutes, level);
        return this.chatTo(client, r.text, r.ok ? "green" : "red");
      }
      if (msg.type === "admin:forcejackpot") {
        if (id.rank !== "admin") return; // server-verified admin rank — flags ONLY this wallet
        forceJackpotWallets.add(w);
        return client.send("econ", { forcedJackpot: true });
      }
      if (msg.type === "admin:money") {
        if (id.rank !== "admin") return; // server-verified admin rank
        const amount = Math.max(0, Math.min(999_999_999, (msg.amount ?? 0) | 0));
        updateSave(w, { money: amount });
        return client.send("econ", { money: amount });
      }
      if (msg.type === "admin:givemoney") {
        if (id.rank !== "admin") return; // server-verified admin rank
        const add = Math.max(0, Math.min(999_999_999, (msg.amount ?? 0) | 0));
        const next = Math.max(0, Math.min(999_999_999, this.moneyOf(w) + add));
        updateSave(w, { money: next });
        return client.send("econ", { money: next });
      }
      // Admin: mint Philanthropist Points to yourself (/givepp).
      //
      // PP is SERVER-OWNED — normally it is minted only by donating at an Altar —
      // so the grant must happen here; the client cannot write player.pp. The rank
      // is re-checked against the WALLET, never trusted from the message: a forged
      // "admin:givepp" from an ordinary player falls straight through this guard.
      if (msg.type === "admin:givepp") {
        if (id.rank !== "admin") return; // server-verified admin rank
        const add = Math.max(0, Math.min(999_999_999, (msg.amount ?? 0) | 0));
        if (add < 1) return;
        const save = (getSave(w) ?? {}) as Record<string, unknown>;
        const next = Math.max(0, Math.min(999_999_999, (Number(save.pp) || 0) + add));
        updateSave(w, { pp: next });
        client.send("econ", { pp: next });
        return this.chatTo(client, `Gave yourself ${add.toLocaleString()} PP. Balance: ${next.toLocaleString()} PP.`, "green");
      }
      // --- Admin: give money / item / Pokemon to ANOTHER player. Server re-checks admin
      // rank by wallet, resolves the target by name (online or offline save), applies the
      // grant, and sends reciprocal chat notices (admin: "You have given…", target: "You
      // have received…"). Money + items work offline; a Pokemon needs the target online.
      if (msg.type === "admin:givemoneyto") {
        if (id.rank !== "admin") return;
        const name = String(msg.target ?? "").trim();
        const amount = Math.max(1, Math.min(999_999_999, (msg.amount ?? 0) | 0));
        const { wallet, online } = this.resolveTarget(name);
        if (!wallet) return this.chatTo(client, `No player named "${name}" found.`, "red");
        const next = Math.max(0, Math.min(999_999_999, this.moneyOf(wallet) + amount));
        updateSave(wallet, { money: next });
        const label = getName(wallet) || name;
        if (online) {
          online.send("econ", { money: next }); // update their live HUD balance
          if (online !== client) this.chatTo(online, `You have received ₽${amount.toLocaleString()} from ${id.name}!`, "green");
        }
        devLog(id.name, `gave ${label}: ${(msg.type as string) === "admin:givemoneyto" ? "₽" + (msg.amount ?? 0) : (msg.type as string) === "admin:giveitemto" ? `${msg.qty ?? 1}× ${msg.item}` : `${msg.shiny ? "shiny " : ""}${msg.species} Lv ${msg.level ?? 5}`}`);
        return this.chatTo(client, `You have given ${label} ₽${amount.toLocaleString()}.${online ? "" : " (offline)"}`, "green");
      }
      if (msg.type === "admin:giveitemto") {
        if (id.rank !== "admin") return;
        const name = String(msg.target ?? "").trim();
        const item = String(msg.item ?? "").trim().slice(0, 60);
        const qty = Math.max(1, Math.min(9999, (msg.qty ?? 1) | 0));
        if (!item) return this.chatTo(client, "No item name given.", "red");
        const { wallet, online } = this.resolveTarget(name);
        if (!wallet) return this.chatTo(client, `No player named "${name}" found.`, "red");
        const label = getName(wallet) || name;
        const q = qty > 1 ? `${qty}x ` : "";
        // Deliver into the recipient's Item Box (items tab) — a claim queue that works whether
        // they're online or offline, and never touches their live bag.
        const box = this.itemBoxOf(wallet);
        deliverItemToBox(box, item, qty);
        updateSave(wallet, { itemBox: box });
        if (online) {
          const note = online !== client ? `You have received ${q}${item} from ${id.name}! Check your Item Box to claim it.` : undefined;
          online.send("itembox:push", { box, note }); // refresh their live Item Box (+ notify)
        }
        devLog(id.name, `gave ${label}: ${(msg.type as string) === "admin:givemoneyto" ? "₽" + (msg.amount ?? 0) : (msg.type as string) === "admin:giveitemto" ? `${msg.qty ?? 1}× ${msg.item}` : `${msg.shiny ? "shiny " : ""}${msg.species} Lv ${msg.level ?? 5}`}`);
        return this.chatTo(client, `You have given ${label} ${q}${item} (sent to their Item Box).`, "green");
      }
      if (msg.type === "admin:givepokemonto") {
        if (id.rank !== "admin") return;
        const name = String(msg.target ?? "").trim();
        const speciesInput = String(msg.species ?? "").trim().slice(0, 40);
        const level = Math.max(1, Math.min(100, (msg.level ?? 5) | 0));
        const shiny = !!msg.shiny;
        if (!buildCaughtMon(speciesInput, level, shiny)) return this.chatTo(client, `No Pokemon called "${speciesInput}".`, "red"); // validate species before resolving target
        const { wallet, online } = this.resolveTarget(name);
        if (!wallet) return this.chatTo(client, `No player named "${name}" found.`, "red");
        const label = getName(wallet) || name;
        const built = buildCaughtMon(speciesInput, level, shiny, label)!; // recipient is the original trainer
        // Deliver into the recipient's Item Box (pokemon tab) — works online or offline.
        const box = this.itemBoxOf(wallet);
        deliverPokemonToBox(box, built);
        updateSave(wallet, { itemBox: box });
        if (online) {
          const note = online !== client ? `You have received a ${shiny ? "shiny " : ""}${cap(built.name)} from ${id.name}! Check your Item Box to claim it.` : undefined;
          online.send("itembox:push", { box, note });
        }
        devLog(id.name, `gave ${label}: ${(msg.type as string) === "admin:givemoneyto" ? "₽" + (msg.amount ?? 0) : (msg.type as string) === "admin:giveitemto" ? `${msg.qty ?? 1}× ${msg.item}` : `${msg.shiny ? "shiny " : ""}${msg.species} Lv ${msg.level ?? 5}`}`);
        return this.chatTo(client, `You have given ${label} a ${shiny ? "shiny " : ""}Lv ${level} ${cap(built.name)} (sent to their Item Box).`, "green");
      }
      if (msg.type === "admin:gm") {
        if (id.rank !== "admin") return; // server-verified admin rank
        const days = Math.max(0, Math.min(3650, (msg.days ?? 30) | 0)); // 0 = revoke
        const until = days > 0 ? Date.now() + days * 86_400_000 : 0;
        const gm = until > Date.now();
        const targetName = String(msg.target ?? "").trim();
        const sysline = (c: Client, text: string, color: string) =>
          c.send("chat", { id: "", name: "", text, color, channel: "system", notice: true });
        // Resolve the target: self if no name; else an online session, else any saved wallet.
        let wallet: string | undefined, online: Client | undefined;
        if (!targetName) { wallet = w; online = client; }
        else {
          for (const c of this.clients) {
            const ci = this.identity.get(c.sessionId);
            if (ci?.name.toLowerCase() === targetName.toLowerCase()) { wallet = ci.wallet; online = c; break; }
          }
          if (!wallet) wallet = walletByName(targetName);
        }
        if (!wallet) return sysline(client, `No player named "${targetName}" found.`, "red");
        updateSave(wallet, { gmUntil: until });
        if (online) {
          const ti = this.identity.get(online.sessionId); if (ti) ti.gm = gm;
          const tp = this.state.players.get(online.sessionId); if (tp) tp.gm = gm;
          void this.syncRoster(online.sessionId); // keep the Online-list colour current
          online.send("gm", { active: gm, until });
          // Notify the recipient (when it isn't the admin themselves).
          if (online !== client) sysline(online, gm ? `You've been granted Gold Membership for ${days} day(s)!` : "Your Gold Membership has been revoked.", "gold");
        }
        // Confirm to the admin.
        return sysline(client, gm ? `Gold Membership granted to ${targetName || "you"} for ${days} day(s).` : `Gold Membership revoked from ${targetName || "you"}.`, "gold");
      }
      if (msg.type === "gm:redeem") {
        // Player used a "N Day GM Ticket" → grant/extend their own GM (any player).
        const days = gmTicketDays(String(msg.item ?? ""));
        if (!days || !w) return;
        if (!this.spendItem(client, [String(msg.item)], "gm ticket")) return;
        const cur = Number((getSave(w) as any)?.gmUntil ?? 0);
        const until = Math.max(Date.now(), cur) + days * 86_400_000; // extend / stack onto existing
        updateSave(w, { gmUntil: until });
        id.gm = true;
        const p = this.state.players.get(client.sessionId); if (p) p.gm = true;
        void this.syncRoster(client.sessionId); // keep the Online-list colour current
        client.send("gm", { active: true, until });
        return client.send("chat", { id: "", name: "", text: `Gold Membership activated! ${days} day(s) added.`, color: "gold", channel: "system", notice: true });
      }
    });

    // Happiness: the client counted another 256 steps (see happiness.ts). Mirror it onto the
    // shadow party so the two stay in step and no phantom divergence is reported.
    this.onMessage("friendship:walk", (client: Client) => {
      // 256 steps take most of a minute even on a Bike: a faster stream is a script (audit
      // 2026-12-08: each message was a walk's worth of happiness, so a loop maxed it at once).
      const now = Date.now();
      if (now - (this.lastWalk.get(client.sessionId) ?? 0) < MIN_WALK_GAP_MS) return;
      this.lastWalk.set(client.sessionId, now);
      shadowWalk(this.identity.get(client.sessionId)?.wallet);
    });

    this.onMessage("move", (client: Client, msg: MoveMessage) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      const p = this.state.players.get(client.sessionId);
      if (!p || !msg || typeof msg !== "object") return;
      const from = p.map;
      // The region lock (regionlock.ts): no one but an admin steps onto a map in a closed region.
      // The client's Guards stop honest players; a move a modified client sends past them is dropped.
      if (typeof msg.map === "number" && (msg.map | 0) !== from && mapShut(msg.map | 0) && !this.isAdminSession(client)) {
        this.noteShut(client, `move to map ${msg.map | 0}`);
        return;
      }
      // The doors (mapgate.ts, security 2026-12-08): no stepping onto a map behind a door this save
      // can't pass (a badge, a key, the Pokédex count, a pass, the Elite Four), however it is sent.
      // (A global mod's /tp goes through doors too, to reach the player they were called to.)
      if (typeof msg.map === "number" && (msg.map | 0) !== from && !freeMove() && !this.isAdminSession(client) && !mayView(this.levelOf(this.identity.get(client.sessionId)))) {
        const w = this.identity.get(client.sessionId)?.wallet;
        const to = mapNumbered(msg.map | 0)?.name ?? "";
        if (w && !moveAllowed(getSave(w), mapNumbered(from)?.name, to)) {
          this.noteShut(client, `move to ${to} (behind a door this save can't pass)`, "pace");
          return;
        }
      }
      // A long jump inside one map is LOGGED, not refused (security follow-up 2026-12-08): ledges,
      // ice, Fly and warps inside a map all move a player more than a step, and refusing a move the
      // client has already made would leave the two out of step. The log shows who does it, and how often.
      if (typeof msg.map === "number" && (msg.map | 0) === from && !this.isAdminSession(client)) {
        const far = Math.max(Math.abs((msg.x | 0) - p.x), Math.abs((msg.y | 0) - p.y));
        if (far > 8) {
          const m0 = mapNumbered(from) as any;
          const viaExit = (m0?.exits ?? []).some((e: any) => e.targetMap === m0?.name && e.tarX === (msg.x | 0) && e.tarY === (msg.y | 0));
          if (!viaExit) this.noteShut(client, `a ${far}-tile jump on ${m0?.name ?? from} (${p.x},${p.y} → ${msg.x | 0},${msg.y | 0})`, "jump");
        }
      }
      if (typeof msg.map === "number") p.map = msg.map | 0;
      // A chest question held until the player got here (chest:want).
      if (this.chestWant.get(client.sessionId) === p.map) { this.chestWant.delete(client.sessionId); this.sendChests(client, p.map); }
      // Walking into the Ancient Dungeon (from the Ancient Cave, its only door) is the Explorer
      // achievement. The flag is the server's to give (flags.ts).
      if (p.map === mapNamed(ANCIENT_DUNGEON)?.number && (from === p.map || from === mapNamed(ANCIENT_DUNGEON_DOOR)?.number)) {
        const w = this.identity.get(client.sessionId)?.wallet;
        const entered = w ? withAll(storedFlags(getSave(w)), [DUNGEON_FLAG]) : null;
        if (w && entered) updateSave(w, { flags: entered });
      }
      p.x = msg.x | 0;
      p.y = msg.y | 0;
      // Only the four facings: anything else (a number threw inside the schema and took the whole
      // process down; a megabyte string was re-broadcast to every player) is ignored. Audit 2026-12-08.
      if (DIRECTIONS.has(msg.direction as string)) p.direction = msg.direction;
      p.moving = !!msg.moving;
    });

    // Custom character look — broadcast to others via the synced Player schema.
    this.onMessage("appearance", (client: Client, msg: { a?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (p && typeof msg?.a === "string") p.appearance = msg.a.slice(0, 300);
    });

    // Lead party Pokémon (follower) — broadcast via the synced Player schema.
    this.onMessage("lead", (client: Client, msg: { n?: number }) => {
      const p = this.state.players.get(client.sessionId);
      if (p && typeof msg?.n === "number") p.lead = Math.max(0, Math.min(199999, msg.n | 0));
    });

    // Active mount (the ride the player is currently showing) — broadcast so
    // others render it. The client sends the terrain-resolved name (land or surf).
    this.onMessage("mount", (client: Client, msg: { m?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (p) p.mount = typeof msg?.m === "string" ? msg.m.slice(0, 60) : "";
    });

    // Fishing state — broadcast so others see the player holding a cast rod.
    this.onMessage("fishing", (client: Client, msg: { f?: boolean }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      const p = this.state.players.get(client.sessionId);
      if (p) p.fishing = !!msg?.f;
      // When the line went in: a bite can't come sooner than the rod's cadence after this.
      if (msg?.f) this.fishCasts.set(client.sessionId, Date.now()); else this.fishCasts.delete(client.sessionId);
    });

    // --- server-authoritative battles ---------------------------------
    // `exhibition` = the Battle Tower: both teams fight at a flat Lv100 and it pays NO money.
    this.onMessage("battle:start", async (client, msg: { party: InMon[]; lead: number; foe: InMon[]; trainer?: boolean; trainerName?: string; rarity?: string; region?: string; map?: string; boss?: boolean; exhibition?: boolean }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      pvp.leaveQueue(client.sessionId); // another battle is starting: out of the Battle Queue
      this.dropTrade(client.sessionId, "A battle started. The trade is off.");
      if (pvp.matchOf(client.sessionId) || multi.multiOf(client.sessionId)) return client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
      // The region lock: no battle on a map in a closed region, by the map it names or the one the
      // server has the player on (an admin is let through, to test the regions before they open).
      if (!this.isAdminSession(client) && (mapShut(msg?.map) || mapShut(this.state.players.get(client.sessionId)?.map))) {
        this.noteShut(client, `battle on ${msg?.map}`);
        return client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
      }
      // SECURITY (audit 2026-12-08): a pace limit. Every start rolls shiny and Elite on the server, so
      // a modified client that sent start after start (abandoning each) turned it into a lottery at
      // network speed. No honest encounter follows the last one this quickly. Admins are exempt.
      // A spectator (no wallet) never battles on the live server: their battle used the client's own
      // team and could still post a global notice (audit 2026-12-08).
      if (!this.identity.get(client.sessionId)?.wallet && process.env.NODE_ENV === "production") return client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
      // An event world is open only in its season (audit 2026-12-08: nothing on the server checked).
      const evSeason = seasonOfMap(String(msg?.map ?? ""));
      if (evSeason && evSeason !== liveSeason && !this.isAdminSession(client)) {
        this.noteShut(client, `battle on ${msg?.map} out of season`, "pace");
        return client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
      }
      const now0 = Date.now(), last0 = this.battleStarts.get(client.sessionId) ?? 0;
      if (now0 - last0 < battleGapMs() && !this.isAdminSession(client)) {
        this.noteShut(client, "battle:start too soon after the last one", "pace");
        return client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
      }
      this.battleStarts.set(client.sessionId, now0);
      // A Battle Tower fight that is dropped by starting another one is a LOSS, exactly as leaving
      // mid-fight is (onLeave): otherwise a fight going badly was escaped by just starting over.
      {
        const oldFloor = this.towerFloors.get(client.sessionId), w0 = this.identity.get(client.sessionId)?.wallet;
        if (oldFloor && w0 && this.battles.has(client.sessionId)) updateSave(w0, towerResultPatch(getSave(w0), oldFloor, false));
        this.towerFloors.delete(client.sessionId);
      }
      try {
        // `fromRock` is the server's own note (set below when a rock it broke held this wild) and
        // it waives the foe check, so one sent by the client is dropped.
        delete (msg as any).fromRock;
        delete (msg as any).worldBoss; // likewise the server's own note, set below
        // THE CUTOVER (PP_OWN): the battle is fought with the STORED team, not the one sent.
        const owner = this.identity.get(client.sessionId);
        if (owner?.wallet && ownsInventory()) {
          const team = ownedBattleParty(msg.party, projectInventory(getSave(owner.wallet)).party, !!msg.exhibition);
          if (!team) {
            console.warn(`[battlecheck] ${owner.name} (${owner.wallet.slice(0, 6)}…): the team sent isn't the stored one (refused)`);
            this.sendInventory(client, owner.wallet, "Your team was out of step with the server.");
            return client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
          }
          msg.party = structuredClone(team);
        }
        // A tower fight's opponent is the server's to pick, from the floor on the stored save.
        const towerWallet = msg.exhibition ? this.identity.get(client.sessionId)?.wallet : undefined;
        const towerFloor = towerWallet ? towerFloorOf(getSave(towerWallet)) : 0;
        const tower = towerFloor ? towerFoe(towerFloor) : null;
        const foe = tower?.team ?? (Array.isArray(msg.foe) ? msg.foe : []);
        // Every NPC trainer's Pokémon fights with its own natural moves and the default genes, as
        // the client builds them (battle-ui initialMoves): the client's list is not used (audit
        // 2026-12-08: a gym team that knew only Splash was a free badge). A boss's spread and every
        // trainer's ability are still set in ServerBattle. Not the tower (its sets are the server's).
        // And the trainer's NAME is the map's, from the NPC standing at npcAt, worked out exactly as the
        // client does (WorldScene: npc.name, or for a route trainer his type). It picks the prize (a
        // leader's ₽1,050+), the boss spread and the twin-leader badge, so a route trainer claimed as
        // "Brock" paid a leader's purse (audit 2026-12-08).
        if (!tower && msg.trainer && !this.isAdminSession(client)) {
          const at = (msg as any).npcAt, m = mapNamed(String(msg.map ?? ""));
          const npc: any = at && m ? ((m as any).npcs ?? []).find((n: any) => n.x === (at.x | 0) && n.y === (at.y | 0)) : undefined;
          msg.trainerName = String(npc?.name || npc?.npcType || "Trainer");
        }
        if (!tower && msg.trainer && !this.isAdminSession(client)) for (const m of foe as any[]) {
          if (!m || typeof m !== "object") continue;
          m.level = wholeLevel(m.level);
          m.moves = wildMoves(String(m.species ?? ""), m.level);
          m.ivs = undefined; m.evs = undefined; m.nature = undefined; m.item = undefined; m.shiny = false; m.elite = false;
        }
        // A wild's shiny, Elite and rarity are the server's to decide: tokens, orbs and a catch's
        // shininess all hang off them. Only an admin's forced /encounter keeps what it asked for.
        let wild: { shiny: boolean; elite: boolean; rarity: string; species: string; dropBlessing: boolean; fished?: boolean; perfect?: boolean } | null = null;
        let swarmWild = false; // a species of the swarm the server itself started on this map
        let wbFight: WorldBoss | null = null; // this wild is the World Boss (worldboss.ts)
        let legendSync: number | undefined; // a legendary's Synchronize rate, from its LLE
        if (!tower && !msg.trainer && foe[0]) {
          const who = this.identity.get(client.sessionId);
          const f0: any = foe[0];
          // SECURITY (2026-12-08): the wild itself is the SERVER's roll (encounter.ts). The client only
          // says an encounter happened (and whether on grass, surfing or on a rod); which Pokémon, its
          // tier, its level and every legendary are rolled here with the client's own rules. Before,
          // a modified client named the rarest species, or a legendary, on every encounter. Not for an
          // admin's /encounter, nor a wild out of a rock (the server rolled that one when it broke it).
          let rolled: WildRolled | null = null;
          let lleNow: Record<string, number> | undefined; // the server's LLE counters after this roll (shown by /lle)
          const rock0 = this.rockEncounters.get(client.sessionId);
          // The Safari Zone's wilds need its pass, which the server sells and keeps (intent "safari"):
          // nothing checked it for a battle. Ten minutes of grace for a fight begun as the pass ran out.
          if (!isAdmin(who?.wallet, who?.name) && isSafariInterior(msg.map)) {
            const region = String(mapNamed(String(msg.map))?.region ?? "").toLowerCase();
            const until = Number((who?.wallet ? (getSave(who.wallet) as any) : null)?.safariUntil?.[region] ?? 0);
            if (!(until + SAFARI_GRACE_MS > Date.now())) {
              this.noteShut(client, `wild on ${msg.map} without a Safari pass`, "pace");
              return client.send("battle:update", { events: ["You need a Safari pass to battle here."], snapshot: null, result: "run" });
            }
          }
          if (f0 && typeof f0 === "object" && !isAdmin(who?.wallet, who?.name) && rock0?.species !== String(f0.species).toLowerCase() && !clientWilds()) {
            const map = String(msg.map ?? ""), where = this.state.players.get(client.sessionId);
            const hook = (msg as any).fish;
            const asked = (msg as any).method;
            const onMap = !!where && mapNamed(map)?.number === where.map;
            const method: Method = hook ? "fish" : asked === "grass" || asked === "surf" ? asked : onMap && methodFitsTile(map, where!.x, where!.y, "grass") ? "grass" : "surf";
            // Where the server has the player: on that map, on grass or water as the method needs.
            if (!onMap || !methodFitsTile(map, where!.x, where!.y, method)) {
              this.noteShut(client, `wild (${method}) on ${map} away from its tiles`, "pace");
              return client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
            }
            const save = who?.wallet ? (getSave(who.wallet) as any) : null;
            const inv = projectInventory(save);
            const lead: any = inv.party[0];
            const leadLive = !!lead && lead.hp > 0;
            const leadItem = leadLive ? String(lead.heldItem ?? "").replace(/\s*\(untradeable\)$/i, "") || null : null;
            const honey = await this.presence.hgetall("boost:honey");
            let encMult = 1;
            if (leadItem === "Rare Charm") encMult *= 1.1; else if (leadItem === "Hunter Charm") encMult *= 1.2;
            if (+(honey?.[map] ?? 0) > Date.now()) encMult *= HONEY_BOOST;
            if (this.isGm(who?.wallet)) encMult *= GM_TIER_BOOST;
            const lle = wildLleOf(save);
            rolled = rollWild({
              map, method, flags: storedFlags(save), bag: inv.bag, caught: Array.isArray(save?.caught) ? save.caught.length : 0, leadItem,
              partyLevels: inv.party.map((m: any) => Number(m?.level) || 1), encMult, x2Legend: getX2().legend, lle,
              swarm: swarmTable(map), rod: typeof hook?.rod === "string" ? hook.rod : undefined,
              season: liveSeason, badges: Array.isArray(save?.badges) ? save.badges.length : 0,
            });
            if (who?.wallet) updateSave(who.wallet, { wildLle: lle });
            lleNow = lle;
            if (!rolled) return client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
            f0.species = rolled.species; f0.name = dexSpecies(rolled.species)?.name ?? rolled.species; f0.level = rolled.level;
            f0.canBeElite = !rolled.legendary;
            msg.rarity = rolled.rarity;
          }
          // THE WORLD BOSS (worldboss.ts): on its map, half the encounters of a trainer holding the Power
          // Ticket are the boss ("they have a 50% chance to encounter the world boss"). Never in place of
          // a legendary the roll just found, nor of a wild that came out of a rock.
          const wbNow = worldBoss();
          if (wbNow && wbNow.hp > 0 && wbNow.map === String(msg.map ?? "") && !rolled?.legendary && !rock0
            && (projectInventory(who?.wallet ? getSave(who.wallet) : null).bag[POWER_TICKET] ?? 0) > 0 && Math.random() < WB_ENCOUNTER_CHANCE) {
            wbFight = wbNow;
            f0.species = wbNow.species; f0.name = dexSpecies(wbNow.species)?.name ?? wbNow.species; f0.level = WB_LEVEL; f0.canBeElite = false;
            f0.moves = wildMoves(wbNow.species, WB_LEVEL);
            f0.item = undefined; f0.ivs = undefined; f0.evs = undefined; f0.nature = undefined; f0.ability = undefined;
            foe.length = 1;
            msg.rarity = "ExtremelyRare";
            (msg as any).worldBoss = true;
            if (rolled) rolled = { ...rolled, species: wbNow.species, level: WB_LEVEL, rarity: "ExtremelyRare", legendary: false, lleHad: undefined };
          }
          const species = String(f0.species).toLowerCase();
          // Every wild Pokémon in the worlds beyond Spear Pillar is level 100 (shared pillar.ts).
          if (isBoostedWorld(msg.map) && !isAdmin(who?.wallet, who?.name)) f0.level = PILLAR_WILD_LEVEL;
          const lures = await this.presence.hgetall("boost:lure");
          const flags = wbFight ? { shiny: false, elite: false } : isAdmin(who?.wallet, who?.name) ? { shiny: !!f0.shiny, elite: !!f0.elite } : rollWildFlags({
            legendary: isLegendary(species), canBeElite: !!f0.canBeElite, gm: this.isGm(who?.wallet),
            lead: projectInventory(who?.wallet ? getSave(who.wallet) : null).party[0],
            lure: +(lures?.[msg.map ?? ""] ?? 0) > Date.now(), swarm: onSwarmMap(msg.map), map: msg.map, x2: getX2().shiny,
          });
          f0.shiny = flags.shiny; f0.elite = flags.elite;
          // The Ancient Dungeon: one wild in eight holds a Rocky Helmet (for the fight; a catch doesn't keep it).
          if (isAncientDungeon(msg.map)) f0.item = Math.random() < ANCIENT_DUNGEON_HELMET_CHANCE ? "Rocky Helmet" : undefined;
          const fromRock = this.rockEncounters.get(client.sessionId);
          this.rockEncounters.delete(client.sessionId);
          const rockMatch = fromRock?.species === species;
          if (rockMatch) (msg as any).fromRock = true;
          // SECURITY (audit 2026-12-08): the wild is rebuilt from what the SERVER says it can be.
          // Its level is capped at the map's ceiling (wildlevel.ts) — a rock's wild at the level the
          // server rolled for it — and its moves are its own natural level-up moves, never the
          // client's list (a Splash-only foe was a free win paying a fortune). Its genes are rolled in
          // ServerBattle. One wild per battle. Admins (a forced /encounter) are left alone.
          if (!isAdmin(who?.wallet, who?.name)) {
            const ceiling = wbFight ? WB_LEVEL : rolled ? rolled.level : rockMatch && fromRock!.level ? fromRock!.level : wildLevelCeiling(msg.map, species, projectInventory(who?.wallet ? getSave(who.wallet) : null).party.map((m: any) => Number(m?.level) || 0));
            f0.level = Math.min(wholeLevel(f0.level), wholeLevel(ceiling));
            f0.moves = wildMoves(species, f0.level);
            f0.item = undefined; f0.ivs = undefined; f0.evs = undefined; f0.nature = undefined; f0.ability = undefined;
            foe.length = 1;
          }
          // An Elite out of a rock: that rock's Mining EXP again (ELITE_SKILL_XP_MULT).
          if (rockMatch && flags.elite && who?.wallet && fromRock!.xp > 0) {
            const extra = Math.floor(fromRock!.xp * (ELITE_SKILL_XP_MULT - 1));
            const miningXp = Math.max(0, Number((getSave(who.wallet) as any)?.miningXp) || 0) + extra;
            updateSave(who.wallet, { miningXp });
            client.send("mine:xp", { xp: extra, miningXp });
          }
          // LLE (shared lle.ts): how long this legendary was waited for sets its Synchronize rate.
          // A Regi's count is the server's own; for the rest it is the client's, as the roll that
          // found the legendary is (the server checks where and whether, not how often).
          if (isLegendary(species) && usesLle(species))
            legendSync = lleSyncRate(rolled ? rolled.lleHad ?? 0 : rockMatch ? fromRock!.lle ?? 0 : Math.min(LLE_SYNC_CAP, Math.max(0, Number((msg as any).lle) || 0)));
          // A swarm species the map's own table doesn't list takes the tier the swarm gave it.
          const swarmTier = swarmRarity(msg.map, species);
          swarmWild = !!swarmTier;
          // The claimed rarity is never used: listed, or the swarm's tier, or Common (audit 2026-12-08).
          msg.rarity = rolled ? rolled.rarity : rockMatch ? fromRock!.rarity : isLegendary(species) ? "ExtremelyRare" : wildRarity(msg.map, species, swarmTier ?? (isAdmin(who?.wallet, who?.name) ? msg.rarity : "Common"));
          const blessings = activeBlessings(await this.presence.hgetall("blessing"), Date.now());
          // hooked: the Lure Ball's condition. Set below only when the server accepts the hook (audit
          // 2026-12-08: it was the client's flag alone, so every wild was a ×3 Lure Ball catch).
          wild = { ...flags, rarity: msg.rarity, species, dropBlessing: blessings.drop > 0, fished: false };
          if (wbFight) (wild as any).worldBoss = true;
          if (rolled) { (wild as any).level = f0.level; (wild as any).rolled = true; (wild as any).lle = lleNow; }
          // A hooked Pokémon: Fishing XP is the server's to give (fishing.ts). Refusals only skip
          // the XP, never the battle, and are logged so false alarms show up before they matter.
          const hook = (msg as any).fish;
          if (hook && who?.wallet && !rockMatch) {
            const now = Date.now(), save = getSave(who.wallet) as any;
            const cast = this.fishCasts.get(client.sessionId);
            const r = fishCatch({
              fishingXp: save?.fishingXp, bag: projectInventory(save).bag, map: msg.map, region: regionOfMap(msg.map) || msg.region,
              species, legendary: isLegendary(species), shiny: flags.shiny, elite: flags.elite,
              perfect: !!hook.perfect, chosenRod: typeof hook.rod === "string" ? hook.rod : undefined,
              altar: (getAltars().fishing?.until ?? 0) > now, sinceCastMs: cast === undefined ? undefined : now - cast,
            });
            if ("skip" in r && r.skip === "legendary" && wild) wild.fished = true; // a hooked legendary: no XP, still hooked
            if ("skip" in r) {
              if (r.skip !== "legendary") console.warn(`[fishcheck] ${who.name}: no Fishing XP for ${species} on ${msg.map}: ${r.skip}`);
            } else {
              this.fishCasts.set(client.sessionId, now);
              updateSave(who.wallet, { fishingXp: r.fishingXp });
              if (wild) { wild.perfect = r.perfect; wild.fished = true; } // "perfect hooking gives 1.5x regular and fishing exp"
              client.send("fish:xp", { xp: r.xp, fishingXp: r.fishingXp, perfect: r.perfect, elite: flags.elite });
            }
          }
        }
        if (wild) this.wildInfo.set(client.sessionId, wild); else this.wildInfo.delete(client.sessionId);
        // A trainer's key item is the server's to pay, and only for a fight the game really offers.
        const keyDrop = msg.trainer && !tower ? trainerKeyItem(msg.map, (msg as any).npcAt, msg.trainerName, foe as any) : null;
        if (keyDrop) this.keyDrops.set(client.sessionId, keyDrop); else this.keyDrops.delete(client.sessionId);
        this.battleMaps.set(client.sessionId, msg.map);
        const b = new ServerBattle(msg.party, msg.lead | 0, foe, { trainer: tower ? true : msg.trainer, trainerName: tower?.name ?? msg.trainerName, swarm: !msg.trainer && onSwarmMap(msg.map), rarity: msg.rarity, boss: tower?.boss ?? msg.boss, map: tower ? undefined : msg.map, fixedSets: tower?.fixed, statMult: tower?.statMult, legendSync, pillar: !tower && !msg.trainer && isPillarWorld(msg.map), seasonTypes: !tower && !msg.trainer && liveSeason ? SEASON_BOOSTED_TYPES[liveSeason] : undefined,
          wildBuff: tower || msg.trainer ? undefined : isAncientDungeon(msg.map) ? ANCIENT_DUNGEON_BUFF : isSinnohUnderground(msg.map) ? SINNOH_UNDERGROUND_BUFF : undefined,
          worldBoss: wbFight ? { hp: wbFight.hp, maxHp: wbFight.maxHp, statMult: WB_STAT_MULT } : undefined });
        this.battles.set(client.sessionId, b);
        if (towerFloor) this.towerFloors.set(client.sessionId, towerFloor); else this.towerFloors.delete(client.sessionId);
        // Report a battle that doesn't match the game's data. With `PP_ENFORCE` it is also refused,
        // and everything this handler set up for it is taken back down. Never an admin's: a forced
        // /encounter is unlisted on purpose.
        const checkId = this.identity.get(client.sessionId);
        this.championFights.delete(client.sessionId);
        this.badgeFights.delete(client.sessionId);
        this.storyFights.delete(client.sessionId);
        if (checkId?.wallet) {
          const at = this.state.players.get(client.sessionId);
          const stored = getSave(checkId.wallet) as any;
          const problems = checkBattleStart(msg as any, stored?.party, at ? { map: at.map, x: at.x, y: at.y } : undefined, swarmWild, storedFlags(stored), storedBadges(stored), hasFieldMove(stored, "Surf"),
            { bag: projectInventory(stored).bag, caught: Array.isArray((stored as any)?.caught) ? (stored as any).caught.length : undefined,
              leadItem: ((m: any) => (m && m.hp > 0 ? String(m.heldItem ?? "").replace(/\s*\(untradeable\)$/i, "") || null : null))(stored?.party?.[msg.lead | 0]) });
          // A Champion fought honestly: a win pays the region's title (see the win, below).
          const title = msg.trainer && !tower ? CHAMPION_ARENA_FLAG[msg.map ?? ""] : undefined;
          // ...but only with all eight of the region's badges on the stored save (audit 2026-12-08: a
          // player who reached the Champion's room by any other way than the Elite Four's door, with
          // no badges, could take the title, the Mega Stone and every legendary gate it opens).
          const titleRegion = title ? regionOfFlag(title) ?? "" : "";
          const have = new Set(storedBadges(stored).map((b: string) => String(b).replace(/ Badge$/, "")));
          const missing = (REGION_BADGES[titleRegion] ?? []).filter((b) => !have.has(b));
          if (title && missing.length) problems.push(`the ${titleRegion} Champion without the ${missing.join("/")} badge${missing.length > 1 ? "s" : ""}`);
          if (title && !problems.length) this.championFights.set(client.sessionId, title);
          // Likewise a Gym Leader with his gym's own team: a win pays his badge.
          const badge = msg.trainer && !tower ? gymBadgeFor(msg.map, (msg as any).npcAt, foe as any) : "";
          if (badge && !problems.length) this.badgeFights.set(client.sessionId, TWIN_LEADERS[String(msg.trainerName)] ? `${badge}|${msg.trainerName}` : badge);
          // And a story boss: a win leaves his flag.
          const story = msg.trainer && !tower ? storyFlagFor(msg.map, (msg as any).npcAt, foe as any) : "";
          if (story && !problems.length) this.storyFights.set(client.sessionId, story);
          if (!shadowEnabled() && !enforces("battle")) problems.length = 0; // checked for the title only
          const stop = problems.length > 0 && enforces("battle") && !isAdmin(checkId.wallet, checkId.name);
          if (problems.length) console.warn(`[battlecheck] ${checkId.name} (${checkId.wallet.slice(0, 6)}…): ${problems.join(" | ")}${stop ? " (refused)" : ""}`);
          if (stop) {
            for (const m of [this.battles, this.wildInfo, this.keyDrops, this.battleMaps, this.towerFloors, this.championFights, this.badgeFights, this.storyFights] as Map<string, unknown>[]) m.delete(client.sessionId);
            return client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
          }
        }
        // Prize to grant on a verified win. Gyms/E4 = ₽1050-1200; route trainers = ₽400-800
        // by progression; wild = (40+lvl)×rand(1-1.5)×rarity/legendary×GM. The Kanto base is
        // then scaled by region (Johto 1.1× … Unova 1.4×).
        const levels = b.foeLevels();
        const base = msg.trainer
          ? (isLeader(msg.trainerName) ? leaderPrize() : routeTrainerPrize(Math.max(0, ...levels)))
          : wildPrize(levels[0] ?? 5, rarityMoneyMult(msg.rarity, b.wildIsLegendary()));
        // The original's grinding guide: "The Hunter Charm gives ... -100% exp and money, and
        // removing 50 pokedollars per encounter" (on a live lead); "The Growth Charm gives +50% exp
        // and -100% money" (on anyone still standing). Gold Membership ×1.5.
        const lead = msg.party[msg.lead | 0] ?? msg.party[0];
        const hunterLead = !!lead && lead.hp > 0 && lead.item === "Hunter Charm";
        const hunter = hunterLead || msg.party.some((m: any) => m && m.hp > 0 && m.item === "Growth Charm") ? 0 : 1;
        const gmMoney = this.isGm(this.identity.get(client.sessionId)?.wallet) ? 1.5 : 1;
        // A lead whose ability doubles encounters halves what each wild holds (shared zones.ts).
        const crowd = !msg.trainer && lead && lead.hp > 0 && encounterUpAbility((lead as any).ability) ? ENCOUNTER_UP_MONEY : 1;
        // Gold Rush: wild battles on the active Gold Rush map pay double.
        const goldRush = !msg.trainer && onGoldRushMap(msg.map) ? GOLD_RUSH_MONEY_MULT : 1;
        const eliteMoney = !msg.trainer && wild?.elite ? ELITE_MONEY_MULT : 1; // an Elite "will give more … money"
        // ⚠ An EXHIBITION — the Battle Tower — pays NO MONEY. Its trainers pay in Tower Tokens and
        // nothing else. This has to be enforced HERE, because prize money is granted server-side on
        // a verified win: the tower is an endless queue of six-Pokémon Lv100 trainers, so paying a
        // trainer's purse per floor would make it far and away the best ₽ farm in the game.
        // Altering Cave: "You do not gain money from battles in Altering Cave" (the original's guide).
        const prize = msg.exhibition || (!msg.trainer && msg.map === ALTERING_CAVE) ? 0
          : Math.round(base * regionMoneyMult(regionOfMap(msg.map) || "Kanto") * hunter * crowd * gmMoney * goldRush * eliteMoney * (!msg.trainer && isBoostedWorld(msg.map) ? PILLAR_MONEY_MULT : 1) * (!msg.trainer && isAncientDungeon(msg.map) ? ANCIENT_DUNGEON_MONEY_MULT : 1));
        // Once per rematch window (rematch.ts): a leader once ever, the Elite Four every 30 minutes,
        // a route trainer every 24 hours, as the client's own cooldowns. Decided here, recorded on a win.
        this.prizeKeys.delete(client.sessionId);
        let paid = prize;
        if (msg.trainer && !tower && !msg.exhibition && !this.isAdminSession(client)) { // an admin testing fights is exempt
          const kw = this.identity.get(client.sessionId)?.wallet;
          const npcAt = (msg as any).npcAt;
          const badge = gymBadgeFor(msg.map, npcAt, foe as any);
          const kind: PrizeKind = badge ? "leader" : isLeader(msg.trainerName) ? "elite" : "route";
          const key = trainerKey(msg.map, npcAt);
          if (kw && !prizeDue(getSave(kw), key, kind, Date.now(), !!badge && storedBadges(getSave(kw) as any).includes(badge))) paid = 0;
          else this.prizeKeys.set(client.sessionId, { key, kind });
        }
        this.gymPrizes.set(client.sessionId, wbFight ? 0 : paid); // a World Boss pays in its own prizes
        const feeWallet = this.identity.get(client.sessionId)?.wallet;
        if (hunterLead && !msg.trainer && feeWallet) {
          const left = Math.max(0, this.moneyOf(feeWallet) - HUNTER_CHARM_FEE);
          updateSave(feeWallet, { money: left });
          client.send("econ", { money: left });
        }
        // Global special-encounter notice (wild only). ONE notice max — legendary takes
        // priority over shiny/extremely-rare, so a shiny-legendary never double-posts.
        //
        // ⚠ An [E] ELITE is NOT on this list, and must not be: at 1 in 200 it is far too common to
        // announce to the whole server — it would drown the channel. An Elite only ever appears in
        // a notice that some OTHER quality had already earned (shiny, extremely-rare, legendary),
        // and then the [E] is shown, so the announcement doesn't understate what was found.
        if (!msg.trainer && !wbFight) {
          const f0: any = foe[0];
          const shiny = !!f0?.shiny, legendary = b.wildIsLegendary(), er = msg.rarity === "ExtremelyRare";
          const elite = !!f0?.elite; // never a reason to announce — only ever a detail of one
          if (shiny || legendary || er) {
            const who = this.identity.get(client.sessionId)?.name ?? "Someone";
            // Named from the server's Pokédex and the level the battle really has (audit 2026-12-08:
            // the client's `name` went out to everyone, any length, newlines and all).
            const sp = String(dexSpecies(String(f0?.species ?? ""))?.name ?? "Pokémon").slice(0, 32), lvl = b.foeLevels()[0] ?? 5;
            // Uniform text (no "Legendary"/"Extremely Rare" wording); "Shiny" and "[E]" kept.
            // Legendaries stay purple; shiny / extremely-rare stay yellow.
            this.globalNotice(`${who} encountered a Lv${lvl} ${elite ? "[E] " : ""}${shiny ? "Shiny " : ""}${sp}!`, legendary ? "purple" : "yellow");
          }
        }
        const intro = msg.trainer
          ? [`${msg.trainerName ?? "Trainer"} wants to battle!`, `${msg.trainerName ?? "Trainer"} sent out ${cap(foe[0]?.name ?? "")}!`, `Go! ${cap(msg.party[msg.lead]?.name ?? "")}!`]
          : wbFight
            ? [`The World Boss ${cap(foe[0]?.name ?? "")} appeared!`, `It has ${wbFight.hp.toLocaleString("en-US")} HP left. Every point you take off it counts.`, `Go! ${cap(msg.party[msg.lead]?.name ?? "")}!`]
            : [`A wild ${cap(foe[0]?.name ?? "")} appeared!`, `Go! ${cap(msg.party[msg.lead]?.name ?? "")}!`];
        // Append any send-out ability events (Intimidate, Drizzle, Download…).
        client.send("battle:update", { events: [...intro, ...b.opening()], snapshot: b.snapshot(), wild });
      } catch (e: any) {
        // Nothing half-built is left behind: a stray entry would hold the player "in a battle".
        for (const m of [this.battles, this.wildInfo, this.keyDrops, this.battleMaps, this.towerFloors, this.championFights, this.badgeFights, this.storyFights, this.gymPrizes, this.prizeKeys] as Map<string, unknown>[]) m.delete(client.sessionId);
        client.send("battle:update", { events: ["The battle could not start."], snapshot: null, result: "run" });
        console.warn("battle:start failed", e?.message);
      }
    });

    this.onMessage("battle:choose", (client, msg: { kind: string; arg?: number; ball?: string; heal?: number; mega?: boolean; item?: string }) => {
      this.lastActive.set(client.sessionId, Date.now()); // AFK kick: this counts as activity
      // A Battle Queue match speaks the same message: its choices go to the match (server pvp.ts).
      if (pvp.matchOf(client.sessionId)) return pvp.choose(client.sessionId, msg);
      const b = this.battles.get(client.sessionId);
      if (!b) return;
      const wallet = this.identity.get(client.sessionId)?.wallet;
      // THE WORLD BOSS: its HP is the server's pool, which other trainers' hits have moved since this
      // player's last turn, so the fight takes it up before every turn. If the boss is gone (beaten by
      // someone else, or taken away by an admin) this fight is over.
      let wbBefore = -1;
      if (b.worldBoss) {
        const wb = worldBoss();
        if (!wb || wb.hp <= 0 || wb.species !== b.foeSpecies()[0]) {
          for (const m of [this.battles, this.gymPrizes, this.towerFloors, this.wildInfo, this.battleMaps] as Map<string, unknown>[]) m.delete(client.sessionId);
          return client.send("battle:update", { events: ["The World Boss has already been defeated!", ...this.wbDamageLine(wallet)], snapshot: b.snapshot(), result: "run" });
        }
        // "It is not possible to catch the World boss. Even with a master ball!" Refused before the ball
        // is taken: the client spent it already, so it gets its true bag back.
        if (msg.kind === "ball") {
          if (wallet) this.sendInventory(client, wallet, "The World Boss can't be caught.");
          return client.send("battle:update", { events: ["It's not possible to catch the World Boss!"], snapshot: b.snapshot() });
        }
        b.setFoeHp(wb.hp);
        wbBefore = b.foeState().hp;
      }
      // TRAINER-BATTLE CLAUSES: no bag, no running. The client hides both behind a refusal
      // message, but the rule is enforced HERE so a tampered client can't potion its way
      // through a gym leader or flee the Elite Four. Refused before the battle state or the
      // shadow bag is touched: the turn is NOT spent and the item is NOT consumed — the foe
      // does not get a free attack out of an action the game never allowed in the first place.
      if (b.trainer && (msg.kind === "potion" || msg.kind === "run")) {
        const line = msg.kind === "potion" ? "There's no using items in a Trainer battle!"
                                           : "There's no running from a Trainer battle!";
        return client.send("battle:update", { events: [line], snapshot: b.snapshot() });
      }
      // SHADOW: the client consumes the ball/potion the instant it's used (before this
      // message), so mirror that on the shadow bag immediately (these don't flow as
      // inv:intents). A ball is spent on every throw, even at a trainer (client does so).
      // SECURITY (audit 2026-12-08): the item has to BE in the bag. Before, a missing ball or potion
      // was shrugged off and the throw or heal happened anyway (a free Master Ball, a free full heal
      // of any size, since the amount was the client's). Now the ball must be a ball the player has,
      // and a potion heals what the SERVER's table says it heals, never what the message says.
      if (msg.kind === "ball" || msg.kind === "potion") {
        const item = String((msg.kind === "ball" ? msg.ball ?? "Poke Ball" : msg.item) ?? "");
        const fits = msg.kind === "ball" ? / Ball( \(untradeable\))?$/.test(item) : HEAL_AMOUNT[item.replace(/ \(untradeable\)$/, "")] !== undefined;
        const fainted = msg.kind === "potion" && b.meState().hp <= 0;
        if (!fits || fainted || !shadowTake(wallet, item)) {
          console.warn(`[usecheck] ${this.identity.get(client.sessionId)?.name ?? client.sessionId}: battle ${msg.kind} "${item.slice(0, 40)}" without the item (refused)`);
          if (wallet) this.sendInventory(client, wallet, "Your bag was out of step with the server.");
          return client.send("battle:update", { events: [fainted ? "It won't have any effect." : `You have no ${item.slice(0, 40) || "item"}!`], snapshot: b.snapshot() });
        }
        if (msg.kind === "ball") msg.ball = item;
      }
      let events: string[] = [];
      let steps: TurnStep[] = [];
      let caught = false;
      let shakes: number | undefined; // a thrown ball: how many times it shook (the client plays them)
      // 3b (additive): on a successful catch the server CONSTRUCTS the caught
      // Pokémon itself (valid IVs/ability/nature/moves for a real species) and
      // ships it on the payload. The client still builds + adds its own copy for
      // now; the flip makes this server mon the only one the party trusts.
      let caughtMon: ReturnType<typeof buildCaughtMon> = null;
      if (msg.kind === "move") { steps = b.doMove((msg.arg ?? 1) | 0, !!msg.mega); events = steps.flatMap((s) => s.events); }
      else if (msg.kind === "switch") { steps = b.doSwitch((msg.arg ?? 0) | 0); events = steps.flatMap((s) => s.events); }
      else if (msg.kind === "ball") {
        if (b.trainer) { events = ["You can't catch another trainer's Pokémon!"]; }
        else {
          const f = b.foeState();
          ({ caught, shakes } = b.catchThrow(ballBonus(msg.ball ?? "Poke Ball", {
            species: b.foeSpecies()[0] ?? f.species, foeLevel: f.level, myLevel: b.meState().level, turn: b.turnNumber(),
            map: this.battleMaps.get(client.sessionId), fished: this.wildInfo.get(client.sessionId)?.fished,
          })));
          if (caught) {
            events = [`You threw a ${msg.ball}!`, `Congratulations, you caught ${cap(f.name)}!`]; // the original's wording
            // Catcher = the SERVER-STORED username (unforgeable), like rank/money.
            const idn = this.identity.get(client.sessionId);
            const catcher = (idn?.wallet ? getName(idn.wallet) : null) ?? idn?.name ?? "";
            // Keep the wild's current battle HP, stamp its shiny, and carry the genes it
            // fought with (IVs/nature/ability) — so the caught mon IS the one you battled.
            // wildGenes already carries the Synchronize nature (rolled at encounter gen).
            // ⚠ CAUGHT AT Lv40 MAX. It fought at its real level and paid EXP for its real level;
            // it just doesn't come home stronger than you can raise. Its HP is clamped to the maxHp
            // of the capped level inside buildCaughtMon, and its moves are the ones legal there.
            caughtMon = buildCaughtMon(f.species, caughtLevel(f.level), b.wildShiny(), catcher, f.hp, b.wildGenes());
          } else {
            // A failed ball costs your turn — the wild Pokemon attacks back.
            const foeSteps = b.foeAttack();
            events = [`You threw a ${msg.ball}!`, "The Pokémon broke free!", ...foeSteps.flatMap((s) => s.events)];
          }
        }
      } else if (msg.kind === "potion") {
        b.healActive(HEAL_AMOUNT[String(msg.item).replace(/ \(untradeable\)$/, "")] ?? 20);
        // Using an item costs your turn — the foe attacks after the heal.
        steps = [{ events: ["Your Pokémon regained health!"], meHpAfter: b.meState().hp, foeHpAfter: b.foeState().hp }, ...b.foeAttack()];
        events = steps.flatMap((s) => s.events);
      }
      else if (msg.kind === "run") {
        if (b.tryFlee()) { events = ["Got away safely!"]; this.battles.delete(client.sessionId); this.gymPrizes.delete(client.sessionId); this.towerFloors.delete(client.sessionId); this.wildInfo.delete(client.sessionId); this.battleMaps.delete(client.sessionId); return client.send("battle:update", { events, snapshot: b.snapshot(), result: "run" }); }
        // Failed to escape — you forfeit the turn and the wild Pokémon attacks.
        steps = [{ events: ["Can't escape!"], meHpAfter: b.meState().hp, foeHpAfter: b.foeState().hp }, ...b.foeAttack()];
        events = steps.flatMap((s) => s.events);
      }

      // The World Boss: what this turn took off it comes off the server's pool and onto this player's
      // tally. The hit that empties the pool is the final blow.
      let wbFinalLine: string[] | null = null; // the winner's total, taken before the kill clears the tallies
      if (b.worldBoss && wbBefore >= 0) {
        const lost = wbBefore - Math.max(0, b.foeState().hp);
        const idn = this.identity.get(client.sessionId);
        if (lost > 0 && wallet) {
          const r = dealDamage(wallet, idn?.name ?? "?", lost);
          if (r.killed) { wbFinalLine = this.wbDamageLine(wallet); this.wbKilled(wallet, idn?.name ?? "Someone"); }
          else this.wbPublishSoon();
        }
      }
      const snap = b.snapshot();
      const fled = b.fled(); // the wild teleported away → battle ends with no reward
      if (fled) { this.battles.delete(client.sessionId); this.gymPrizes.delete(client.sessionId); this.towerFloors.delete(client.sessionId); this.wildInfo.delete(client.sessionId); this.battleMaps.delete(client.sessionId); }
      const result = caught ? "caught" : fled ? "run" : snap.result;
      if (result && result !== "win" && result !== "caught" && result !== "run") this.lastLoss.set(client.sessionId, Date.now());
      const payload: any = { events, steps, snapshot: snap, result, caught, partyHp: b.partyHp() };
      if (shakes !== undefined) payload.shakes = shakes;
      // Paid here because the server rolled what earns them. The client just shows and mirrors it.
      const wildInfo = this.wildInfo.get(client.sessionId);
      if (b.worldBoss && result) payload.events = [...payload.events, ...(result === "win" ? ["You dealt the final blow to the World Boss!"] : []), ...(wbFinalLine ?? this.wbDamageLine(wallet))];
      if (wallet && wildInfo && (result === "win" || result === "caught") && !(wildInfo as any).worldBoss) {
        const save = projectInventory(getSave(wallet));
        const legendary = isLegendary(wildInfo.species);
        const reward = wildRewards({ ...wildInfo, legendary, won: result === "win", party: save.party });
        const leadHp = b.partyState().find((p) => p.pid === 0)?.hp ?? 0;
        const loot = rollWildLoot({
          map: this.battleMaps.get(client.sessionId), species: wildInfo.species, rarity: wildInfo.rarity, legendary,
          lead: save.party[0], leadAlive: leadHp > 0, dropBlessing: wildInfo.dropBlessing,
          goldRush: onGoldRushMap(this.battleMaps.get(client.sessionId)), swarm: onSwarmMap(this.battleMaps.get(client.sessionId)),
          season: liveSeason, elite: !!wildInfo.elite, badges: ((getSave(wallet) as any)?.badges ?? []).length,
        });
        if (wildInfo.elite) loot.drops.push(...eliteDrops()); // an Elite's own drops (wildroll.ts)
        const items = [...reward.items, ...loot.shards.map((item) => ({ item, qty: 1 })), ...(loot.season ? [loot.season] : []), ...loot.event, ...loot.drops.map((item) => ({ item, qty: 1 }))];
        if (items.length) {
          const bag = { ...save.bag };
          for (const { item, qty } of items) bag[item] = (bag[item] ?? 0) + qty;
          updateSave(wallet, { bag });
          shadowGrant(wallet, items);
        }
        // A catch earns its Catcher flags here, from the rarity and shininess the server itself rolled.
        if (result === "caught") {
          const earned = withAll(storedFlags(getSave(wallet)), catchFlags({ rarity: wildInfo.rarity, shiny: wildInfo.shiny, legendary: isLegendary(wildInfo.species) }));
          if (earned) updateSave(wallet, { flags: earned });
        }
        // Quest progress: this battle is the only thing that moves a count. Sent whole when it did.
        const quest = !questsOpen() ? { quests: {}, changed: [] as number[] } : progressQuests(questBook(getSave(wallet)), this.battleMaps.get(client.sessionId), wildInfo.species, result, Date.now(), Math.random, { rarity: wildInfo.rarity, elite: wildInfo.elite });
        if (quest.changed.length) {
          updateSave(wallet, { quests: quest.quests });
          payload.quests = quest.quests;
        }
        payload.rewards = reward.items;
        payload.pickup = reward.pickup;
        payload.shards = loot.shards;
        payload.season = loot.season;
        payload.drops = loot.drops;
      }
      // Server-built caught Pokémon — sent ONLY under shadow (then the client adopts it,
      // making catches server-authoritative). Off → client builds its own (old behavior).
      if (caughtMon && shadowEnabled()) payload.caughtMon = caughtMon;
      // Final per-mon HP/status/PP — sent under shadow so the client persists battle PP
      // (it previously only synced HP, so PP never depleted). Off → old behavior.
      if (shadowEnabled()) payload.partyState = b.partyState();
      // Gym income is granted server-side on a verified win (the server ran the
      // battle, so the result can't be forged), then pushed as the new balance.
      if (result === "win") {
        const id = this.identity.get(client.sessionId);
        const prize = this.gymPrizes.get(client.sessionId) ?? 0;
        const pk = this.prizeKeys.get(client.sessionId);
        if (pk && id?.wallet) updateSave(id.wallet, prizePaidPatch(getSave(id.wallet), pk.key, pk.kind, Date.now()));
        this.prizeKeys.delete(client.sessionId);
        if (prize > 0 && id?.wallet) {
          const next = this.moneyOf(id.wallet) + prize;
          // ...and the lifetime total the Millionaire achievements are paid on: counted here, where
          // the money is paid, and no longer taken from the client's save.
          updateSave(id.wallet, { money: next, totalBattleEarnings: Math.max(0, Number((getSave(id.wallet) as any)?.totalBattleEarnings) || 0) + prize });
          payload.prize = prize;
          client.send("econ", { money: next });
        }
        // A Champion beaten in a battle that passed every check: the region's title goes on the
        // stored save here, and the whole server hears of it, the first time only.
        const title = this.championFights.get(client.sessionId);
        if (title && id?.wallet && !storedFlags(getSave(id.wallet)).includes(title)) {
          updateSave(id.wallet, { flags: [...storedFlags(getSave(id.wallet)), title] });
          const region = regionOfFlag(title) ?? "";
          console.log(`[flags] ${id.name} (${id.wallet.slice(0, 6)}…) earned ${title}`);
          if (!this.championAnnounced.has(`${id.wallet}:${region}`)) {
            this.championAnnounced.add(`${id.wallet}:${region}`);
            this.globalNotice(`${id.name ?? "Someone"} has defeated the ${region} Elite 4!`, "yellow");
          }
        }
        // And the Champion's Mega Stone, once: also to someone who held the title before the stones
        // were given, the next time they win there. The client mirrors it.
        const stone = title && id?.wallet ? championStoneItem(title) : undefined;
        if (stone && title && id?.wallet && !storedFlags(getSave(id.wallet)).includes(championStoneFlag(title))) {
          const bag = { ...projectInventory(getSave(id.wallet)).bag };
          bag[stone] = (bag[stone] ?? 0) + 1;
          updateSave(id.wallet, { bag, flags: [...storedFlags(getSave(id.wallet)), championStoneFlag(title)] });
          shadowGrant(id.wallet, [{ item: stone, qty: 1 }]);
          payload.championStone = stone;
          console.log(`[flags] ${id.name} (${id.wallet.slice(0, 6)}…) received ${stone}`);
        }
        // A Gym Leader beaten the same way: his badge goes on the stored save.
        // (Mossdeep's twins: each leaves a flag, and the badge comes with the second of them.)
        const [badgeWon, twin] = (this.badgeFights.get(client.sessionId) ?? "").split("|");
        let badge: string | undefined = badgeWon || undefined;
        if (badge && twin && id?.wallet) {
          const twinFlags = withAll(storedFlags(getSave(id.wallet)), [TWIN_LEADERS[twin]]);
          if (twinFlags) updateSave(id.wallet, { flags: twinFlags });
          if (!twinsBeaten(twin, storedFlags(getSave(id.wallet)))) badge = undefined;
        }
        const badges = badge && id?.wallet ? withAll(storedBadges(getSave(id.wallet)), [badge]) : null;
        if (badges && id?.wallet) {
          updateSave(id.wallet, { badges, ...hmFieldsFor(badge!) }); // and the field move that comes with it
          console.log(`[flags] ${id.name} (${id.wallet.slice(0, 6)}…) earned the ${badge} Badge`);
        }
        // A story boss beaten the same way: his flag goes on the stored save.
        const story = this.storyFights.get(client.sessionId);
        const storyFlags = story && id?.wallet ? withAll(storedFlags(getSave(id.wallet)), [story]) : null;
        if (storyFlags && id?.wallet) {
          updateSave(id.wallet, { flags: storyFlags });
          console.log(`[flags] ${id.name} (${id.wallet.slice(0, 6)}…) earned ${story}`);
        }
        // The trainer's key item, if he has one and the player doesn't. The client mirrors it.
        const keyDrop = this.keyDrops.get(client.sessionId);
        if (id?.wallet && owesKeyItem(projectInventory(getSave(id.wallet)).bag, keyDrop)) {
          const bag = { ...projectInventory(getSave(id.wallet)).bag };
          bag[keyDrop] = 1;
          updateSave(id.wallet, { bag });
          shadowGrant(id.wallet, [{ item: keyDrop, qty: 1 }]);
          payload.keyItem = keyDrop;
        }
        // The server computes the AUTHORITATIVE battle reward — total EXP (sum over the
        // foe team) to the active Pokémon + each wild foe's EV yield (trainers give none).
        // Sent ONLY under shadow (then the client uses it); off → client computes its own.
        if (shadowEnabled()) payload.grant = {
          slot: b.activePid(),
          // (wild Pokémon in the Ancient Dungeon and N Castle give half as much again: shared dungeon.ts)
          // (a World Boss pays in its own prizes, shared out when it falls: no EXP for the last hit)
          xp: b.worldBoss ? 0 : Math.round(battleExp(b.foeSpecies(), b.foeLevels(), b.activeLevel(), b.trainer) * (b.trainer ? 1 : areaExpMult(this.battleMaps.get(client.sessionId)))),
          evs: b.trainer || b.worldBoss ? [] : b.foeSpecies().flatMap((sp) => evYields(sp)),
        };
      }
      // SHADOW (3f): carry the finished battle onto the server's own party copy — HP/
      // PP/status + EXP/EV/level grants + the server-built caught Pokémon — so the
      // shadow tracks battles too. Gated by PP_SHADOW (inert otherwise).
      const towerFloor = this.towerFloors.get(client.sessionId);
      if (result && towerFloor && wallet) {
        const won = result === "win";
        updateSave(wallet, towerResultPatch(getSave(wallet), towerFloor, won));
        shadowTower(wallet, { won, tokens: towerTokens(towerFloor, won), boss: b.boss });
        if (won) this.giveTreats(wallet, b.boss ? 10 : 5, client);
      } else if (result) {
        const granted = shadowBattle(wallet, {
          result, partyState: b.partyState(), activePid: b.activePid(), foes: b.worldBoss ? [] : b.foeCredits(),
          xp: payload.grant?.xp, evYields: payload.grant?.evs, isTrainer: b.trainer, caught: caughtMon,
          // friendship inputs (mirror the client's end()): who went down, what beat them, and
          // whether this was a Gym Leader / Elite Four / Champion.
          boss: b.boss, foeTopLevel: Math.max(...b.foeLevels()),
          // EXP ×multiplier inputs so the shadow grant matches the client's boosted XP.
          worldStacks: currentWorldStacks(), swarm: b.swarm, gm: this.isGm(wallet), altarExp: altarExpActive(), perfectHook: !!this.wildInfo.get(client.sessionId)?.perfect,
          event: !!liveSeason, // any running seasonal event: EXP x1.5
          elite: !b.trainer && !!this.wildInfo.get(client.sessionId)?.elite,
        });
        // Who earned how much EXP, boosts included: the client shows and applies exactly this.
        if (granted && payload.grant) payload.grant.shares = granted.shares;
        if (granted?.sashUsed.length) payload.sashUsed = granted.sashUsed; // party slots whose Focus Sash was used up
      }
      if (result) { this.battles.delete(client.sessionId); this.gymPrizes.delete(client.sessionId); this.towerFloors.delete(client.sessionId); this.wildInfo.delete(client.sessionId); this.battleMaps.delete(client.sessionId); this.championFights.delete(client.sessionId); this.badgeFights.delete(client.sessionId); this.storyFights.delete(client.sessionId); }
      client.send("battle:update", payload);
    });
  }

  /** ★ WHO YOU ARE comes from a session token, which only a wallet signature can buy. A wallet
   *  address proves nothing, since it's public: joining used to take one on trust, so anybody could
   *  load and overwrite anybody's save, or play as an admin. Spectators have no wallet to prove.
   *  Outside production a join without a token is a walletless guest, which keeps tools/bot.mjs working. */
  override onAuth(_client: Client, options: JoinOptions = {}, context?: AuthContext) {
    const ip = clientIp(context);
    // The private dev server (PP_ADMIN_ONLY=1): admin wallets only, no spectators, no guests.
    if (adminOnlyRefuses(verifySession(options.token) ?? undefined)) throw new ServerError(403, "private");
    if (options.spectate) return { ip };
    const wallet = verifySession(options.token);
    // A moderator's ban (admin:mod) refuses the join itself.
    if (wallet && Number((getSave(wallet) as any)?.bannedUntil ?? 0) > Date.now()) throw new ServerError(403, "banned");
    if (wallet) return { wallet, ip };
    if (process.env.NODE_ENV !== "production" && !options.token) return { ip };
    throw new ServerError(401, "session");
  }

  override async onJoin(client: Client, options: JoinOptions = {}, auth?: { wallet?: string; ip?: string }) {
    this.lastActive.set(client.sessionId, Date.now());
    const wallet = auth?.wallet;
    this.addrs.set(client.sessionId, auth?.ip);
    // Spectators watch the world but are not part of it: no Player entry, so
    // other players never see them and they can't move. They also don't count
    // toward the global "Players Online" total.
    if (options.spectate) {
      console.log(`[👁] spectator joined (${this.state.players.size} players online)`);
      // Still hand the spectator the current global count for their HUD.
      client.send("online", await this.presence.scard("online"));
      return;
    }
    const p = new Player();
    p.id = client.sessionId;
    // The claimed trainer name, never the join option, or anyone could pose as anyone in chat.
    p.name = getName(wallet) || `Player-${client.sessionId.slice(0, 4)}`;
    p.map = options.map ?? 1;
    p.x = options.x ?? 25;
    p.y = options.y ?? 26;
    p.direction = "down";
    p.appearance = (options.appearance ?? "").slice(0, 300);
    p.lead = Math.max(0, Math.min(199999, (options.lead ?? 0) | 0));
    this.state.players.set(client.sessionId, p);
    // Rank from wallet OR the SERVER-STORED username (not the client-supplied
    // join name) so it can't be forged by passing a fake name.
    const rank = rankOf(wallet, getName(wallet) ?? undefined);
    const gm = this.isGm(wallet);
    p.gm = gm; // synced → other players see a gold nameplate
    p.admin = rank === "admin"; // synced → admins get a RED nameplate (priority over gold)
    const staff = rank === "admin" ? undefined : getStaff(wallet); // mod / global mod (staff.ts)
    p.staff = staff ?? "";
    this.identity.set(client.sessionId, { wallet: wallet, name: p.name, rank, gm, staff, ip: rank === "admin" ? undefined : auth?.ip }); // an admin is never held back by the same-address rule (to test with two accounts)
    client.send("rank", rank); // server-authoritative account rank
    client.send("staff", staff ?? "");
    // A join placed in a closed region (a hand-edited save or join option) starts in Pallet Town.
    if (rank !== "admin" && mapShut(p.map)) {
      const pallet = mapNamed("Pallet Town")?.number ?? 1;
      console.warn(`[regionlock] ${p.name}: joined on map ${p.map} (closed region) → Pallet Town`);
      p.map = pallet; p.x = 22; p.y = 25;
    }
    // ...and so does one placed behind a door the save can't pass (mapgate.ts): a hand-edited position.
    if (rank !== "admin" && wallet && !freeMove() && mapGated(getSave(wallet), mapNumbered(p.map)?.name ?? "")) {
      console.warn(`[mapgate] ${p.name}: joined on map ${p.map} (behind a door this save can't pass) → Pallet Town`);
      p.map = mapNamed("Pallet Town")?.number ?? 1; p.x = 22; p.y = 25;
    }
    client.send("gm", { active: gm, until: this.gmUntilOf(wallet) }); // drives client-side boosts + gold name + /gmtime
    // THE CLOCK. The client keeps an offset from this and never reads its own PC clock for
    // anything the game shows (/time, /gmtime) — the same reasoning as the season windows:
    // a player who changes their system date must not change what the game tells them.
    client.send("clock", Date.now());
    await this.bumpOnline("add", client.sessionId);
    await this.claimWalletSession(client, wallet);
    // Send the currently-active Honey/Lure maps so the new client's rolls include them.
    const active = (h: Record<string, string>) =>
      Object.entries(h ?? {}).map(([map, until]) => ({ map, until: +until })).filter((x) => x.until > Date.now());
    const [honey, lure] = await Promise.all([this.presence.hgetall("boost:honey"), this.presence.hgetall("boost:lure")]);
    client.send("boost:sync", { honey: active(honey), lure: active(lure) });
    // Send the currently-active Gold Rush / Swarm events too.
    const [gr, sw] = await Promise.all([this.presence.hgetall("event:goldrush"), this.presence.hgetall("event:swarm")]);
    client.send("event:sync", { goldrush: activeGoldRush(gr, Date.now()), swarm: activeSwarms(sw, Date.now()) });
    // And which seasonal event is running — the ferry needs it before the player can reach a sailor.
    client.send("season", await seasonNow(this.presence));
    client.send("wb", wbPublic()); // the World Boss, if one is out (HUD)
    client.send("x2", getX2()); // the x2 events (shared x2.ts)
    // Send the currently-active global blessings (drop-rate + world-EXP) too.
    const bless = activeBlessings(await this.presence.hgetall("blessing"), Date.now());
    client.send("blessing:sync", { drop: bless.drop, world: bless.world });
    client.send("blessing:by", (await this.presence.hgetall("blessing:by")) ?? {}); // who started each one (HUD)
    console.log(`[+] ${p.name} joined (${this.state.players.size} online)`);
    // Safari Zone pass reminder on login (server-authoritative expiry):
    //  - still valid  → tell them how long is left.
    //  - expired while offline → tell them ONCE that it expired, then forget it (so
    //    it never notifies again). The client teleports them out of the zone on load.
    const safariUntil: Record<string, number> = { ...((getSave(wallet) as any)?.safariUntil ?? {}) };
    const now = Date.now();
    let safariChanged = false;
    for (const [region, until] of Object.entries(safariUntil)) {
      const label = SAFARI_LABELS[region] ?? "Safari Zone";
      const ms = Number(until) - now;
      if (ms > 0) {
        const hrs = Math.floor(ms / 3_600_000);
        const mins = Math.max(1, Math.round((ms % 3_600_000) / 60_000));
        const left = hrs > 0 ? `${hrs} hour${hrs === 1 ? "" : "s"}${mins ? ` ${mins} minute${mins === 1 ? "" : "s"}` : ""}` : `${mins} minute${mins === 1 ? "" : "s"}`;
        client.send("chat", { id: "", name: "", text: `Your ${label} pass is active — ${left} left.`, color: "green", channel: "system", notice: true });
      } else {
        client.send("chat", { id: "", name: "", text: `Your ${label} pass has expired.`, color: "yellow", channel: "system", notice: true });
        delete safariUntil[region];
        safariChanged = true;
      }
    }
    if (safariChanged && wallet) updateSave(wallet, { safariUntil });
  }

  /** What this room listens for across rooms, so that onDispose can stop listening. The world room
   *  closes whenever it empties and a new one opens for the next visitor: without this every old
   *  room stayed subscribed (and in memory) for the life of the process. */
  private subs: [string, (...args: any[]) => void][] = [];
  private listen(topic: string, cb: (...args: any[]) => void) {
    this.subs.push([topic, cb]);
    void this.presence.subscribe(topic, cb);
  }

  override onDispose() {
    for (const [topic, cb] of this.subs) void this.presence.unsubscribe(topic, cb);
    this.subs = [];
  }

  /** SECURITY (audit 2026-12-08): with this method present Colyseus wraps EVERY message handler,
   *  timer and lifecycle hook in a try/catch. Without it one malformed message (`move` with no body,
   *  a number where a string goes) threw out of the socket listener and Node exited: every player
   *  disconnected and saves still in the debounce window were lost. A throwing handler now just
   *  drops that one message. */
  override onUncaughtException(err: Error, methodName: string) {
    console.error(`[room] ${methodName} threw: ${err?.message ?? err}`);
  }

  override async onLeave(client: Client) {
    this.shutNoted.delete(`${client.sessionId}:regionlock`); this.shutNoted.delete(`${client.sessionId}:pace`);
    this.lastActive.delete(client.sessionId);
    const id = this.identity.get(client.sessionId);
    this.addrs.delete(client.sessionId);
    this.state.players.delete(client.sessionId);
    pvp.drop(client.sessionId); // out of the Battle Queue; a match in progress is lost
    multi.dropMulti(client.sessionId);
    this.challenges.delete(client.sessionId);
    this.dropTrade(client.sessionId, `${id?.name ?? "The other trainer"} left. The trade is off.`);
    tour.tourDrop(this.identity.get(client.sessionId)?.wallet); // and off a tournament's sign-up list
    cwar.warDrop(this.identity.get(client.sessionId)?.wallet); // and no longer waiting in a Clan War
    // Leaving in the middle of a Battle Tower fight (a disconnect, a refresh) is a loss, as it was
    // in the original: otherwise closing the tab would be the way out of every fight going badly.
    const leftFloor = this.towerFloors.get(client.sessionId);
    if (leftFloor && id?.wallet && this.battles.has(client.sessionId)) updateSave(id.wallet, towerResultPatch(getSave(id.wallet), leftFloor, false));
    this.battles.delete(client.sessionId);
    this.gymPrizes.delete(client.sessionId); this.towerFloors.delete(client.sessionId); this.wildInfo.delete(client.sessionId); this.battleMaps.delete(client.sessionId);
    this.keyDrops.delete(client.sessionId);
    this.fishCasts.delete(client.sessionId);
    // Every per-session map is let go here (audit 2026-12-08: some were never cleared, a slow leak).
    this.mineStarts.delete(client.sessionId); this.rockEncounters.delete(client.sessionId);
    this.championFights.delete(client.sessionId); this.badgeFights.delete(client.sessionId); this.storyFights.delete(client.sessionId);
    this.pendingGrant.delete(client.sessionId); this.msgBudget.delete(client.sessionId); this.battleStarts.delete(client.sessionId); this.prizeKeys.delete(client.sessionId); this.lastWalk.delete(client.sessionId); this.chestWant.delete(client.sessionId);
    this.useCredits.drop(client.sessionId);
    this.lastLoss.delete(client.sessionId);
    dropShadow(id?.wallet);
    this.identity.delete(client.sessionId);
    await this.bumpOnline("rm", client.sessionId);
    // Release the wallet's session slot, but only if we still own it: a newer
    // login for the same wallet may have already claimed it (newest wins).
    if (id?.wallet) {
      const cur = await this.presence.hget("session:wallet", id.wallet);
      if (cur === client.sessionId) await this.presence.hdel("session:wallet", id.wallet);
    }
    console.log(`[-] ${client.sessionId} left (${this.state.players.size} online)`);
  }

  /** Update the cross-room online set + roster hash and notify every room of the new total. */
  private async bumpOnline(kind: "add" | "rm", sessionId: string) {
    if (kind === "add") {
      await this.presence.sadd("online", sessionId); await this.syncRoster(sessionId);
      const id = this.identity.get(sessionId);
      if (id?.wallet) await this.presence.publish("friendon", { wallet: id.wallet, name: id.name });
    }
    else { await this.presence.srem("online", sessionId); await this.presence.hdel("online:roster", sessionId); }
    await this.presence.publish("online:count", await this.presence.scard("online"));
  }

  /** Write this session's row into the global "online:roster" hash from its identity
   *  (name never changes at runtime; gm can, so this is re-called on a GM change). */
  private async syncRoster(sessionId: string) {
    const id = this.identity.get(sessionId);
    if (!id) return;
    await this.presence.hset("online:roster", sessionId, JSON.stringify({ name: id.name, gm: id.gm, admin: id.rank === "admin", staff: id.staff ?? "" }));
  }

  /** Enforce one active session per wallet: kick any previous session for this
   *  wallet, then record this session as the wallet's current one. */
  private async claimWalletSession(client: Client, wallet?: string) {
    if (!wallet) return; // spectators / wallet-less clients aren't deduped
    // One claim at a time per wallet (security follow-up 2026-12-08): two sign-ins at the same moment
    // both read "nobody" before either wrote, and both stayed in. Now the second waits for the first,
    // reads it, and kicks it.
    const prior = claimChain.get(wallet) ?? Promise.resolve();
    const mine = prior.then(async () => {
      const prev = await this.presence.hget("session:wallet", wallet);
      if (prev && prev !== client.sessionId) await this.presence.publish("kick", prev);
      await this.presence.hset("session:wallet", wallet, client.sessionId);
    }).catch((e) => console.warn("[session] claim failed", e));
    claimChain.set(wallet, mine);
    await mine;
    if (claimChain.get(wallet) === mine) claimChain.delete(wallet);
  }
}
