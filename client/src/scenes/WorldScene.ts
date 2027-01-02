import { initTouch } from "../touch";
import { showMaintenance, setMaintenanceBadge } from "../maintenance";
import { refreshNames } from "../namevis";
import { staffSpectator } from "../adminspectate";
import { bindDevPanel } from "../devpanel";
import { bindPresents } from "../presents";
import { bindSocial, isIgnored } from "../social";
import { bindMulti } from "../multi";
import { globalNotifEnabled } from "../settings";
import { legendX2Mult } from "../state";
import { staffPass } from "../state";
import { setX2Handler } from "../commands";
import { QUESTS_OPEN, firstRod, firstPick, seasonOfMap } from "@pn/shared";
import Phaser from "phaser";
import { forgetSession } from "../boot";
import { KANTO_STARTERS, TILE_SIZE, tileToWorld, type MapData, type MapExit, type MapNpc, type Direction } from "@pn/shared";

const CAM_ZOOM = 2; // the world is drawn at 2x (pixel art + roundPixels)
import { Multiplayer } from "../multiplayer";
import { NpcManager } from "../npcs";
import { isWalkable, isGrass, isWater, ledgeDir, isIce, isDiveable, isWaterfall, isTree, isSnorlax, layerChangeTo, MapTile } from "@pn/shared";
import { player, serverNow, addBound, addToParty, addItem, buyItem, markSeen, healParty, recalcMaxHp, setHeal, earnBadge, setCaughtReporter, setSaver, setNetBuy, setNetSpend, setNetSell, setPlayBuyHandler, setIntentSender, setAdminGranter, setAdminMonSetter, adoptInventory, setGrantNotifier, setJackpotNotifier, setMilestoneNotifier, setLevelUpNotifier, scheduleSave, saveNow, serializePlayer, applyPlayer, conditionsMet, setFlag, hasFlag, safariHoursLeft, markSaveLoaded, saveIsLoaded, hasSurfHM, hasDiveHM, hasWaterfallHM, hasCutHM, hasPokeFlute, isEliteFour, trainerOnCooldown, setTrainerCooldown, lockLeague, leagueKey, cooldownLabel, COOLDOWN, applyFishingXp, applyMiningXp, miningLevel, dropBlessingMult, activeBlessings, setBlessingUser, ensureCreatedAt, fishingLevel, encounterBoost, shinyBoost, dropBoost, SWARM_ENCOUNTER_MULT, setMapBoostUser, setGm, isGmMember, setGmRedeemer, setServerClock, useItem } from "../state";
import { createChat, addChatMessage, addSystemLine, focusChat, type ChatColor, type Channel } from "../chat";
import { towerTrainer, towerReward, towerAfter, TOWER_LEVEL, TOWER_TEAM_SIZE, TOWER_LOOP, TOWER_TOP } from "@pn/shared";
import { handleChatCommand, isAdmin, setAdminModHandler, setDmHandler, setChallengeHandler, setLastDmFrom, setEventsHandler, setWinnersHandler, setTeleportHandler, setTeleportToHandler, setInstanceHandler, setNoclipHandler, setAdminMoneyHandler, setAdminGiveMoneyHandler, setAdminGivePpHandler, setAdminGiveMoneyToHandler, setAdminGiveItemToHandler, setAdminGivePokemonToHandler, setAdminGmHandler, setForceEncounterHandler, setForceJackpotHandler, setAreaProvider, setBoostProvider, setEventHandler, setSeasonHandler, setEventStatusProvider, setSpeedBoostHandler, setSwarmTiersProvider, setLegendaryProvider, setChestHandler, setWorldBossHandler, setFishContestHandler, setAdminXpHandler } from "../commands";
import { setNetTokenBuy } from "../shopbuy";
import { bindTrade, closeAsk, showPlayerMenu } from "../trade";
import { bindMarket } from "../market";
import { expForLevel, getGym, isMapBoss, GYM_PREREQ, buildTrainerTeam, hasTrainerArea, wildLevelBand, STORY_BOSSES, GIFT_NPCS, GIFT_MIN_CAUGHT, MOM_BIKE_GIFT, type StoryBoss } from "@pn/shared";
import { loadAchievements, runAchievementCheck, setAchievementClaimer } from "../achievements";
import { loadShops, martShopId } from "../shops";
import { playMusic, areaTrack } from "../audio";
import { applySettings } from "../settings";
import { showSpectatorIntro } from "../spectatorIntro";
import { openSlotMachine, openPrizeShop } from "../casino";
import { isFerryNpc, ferryOpen, portLabel, FERRY_NO_SPIEL, type FerryPort } from "../ferry";
import { bindMonEditor } from "../moneditor";
import { seasonalNpcPresent, openIsles, REACHED_CHRISTMAS_TOWN } from "../eventmaps";
import { onSeasonChange, seasonOpen } from "../season";
import { closeDevPanel } from "../devpanel";
import { isEventSailorNpc, eventSailorRole, eventReturnPoint, setEventReturn, mainlandReturn, eventLevelBand, eventBossLevel } from "../eventmaps";
import { isWitchTrader, isChristmasTrader, WITCH_SHOP, CHRISTMAS_SHOP, FROSTY_FLAG } from "../eventtrade";
import { eliteFourAdvance, championFlag } from "../elitefour";
import { createPartyBar, refreshPartyBar } from "../partybar";
import { loadDex, maxHpFor, rollEncounter, hasWild, grassEncounterRolls, species, followerForm, LEGENDARY_SPAWNS, LEGENDARY_LEVEL, legendaryLevel, ROAMING_LEGENDARIES, dailyRoamMap, isLegendary, setAlteringTableProvider } from "../pokedata";
import { alteringTable, ALTERING_CAVE, ALTERING_TICKET, ALTERING_PRICE, ALTERING_HOURS, ALTERING_TIER_BOOST, ALTERING_SHINY_BOOST, ALTERING_WILD_LEVEL, alteringHoursLeft } from "../alteringcave";
import { loadAbilities, encounterRateMult, lureType, leadAbility, dropChanceMult, qualityDropMult, megaDropMult } from "../abilities";
import { setBoxOpener, refreshAfterSync, setMonAsker, toggleInventory, togglePokedex, showMartVendor, showMap, createDock, closePanels, uiOpen, modalOpen, showToast, revealAdminTools, setEscapeRopeHandler, setRepelHandler, setVermilionRopeHandler, setItemBombHandler, setPortablePCHandler, setAppearanceRebuild, setMapRegionProvider, setMountAllowedProvider, setOnlineListProvider, confirmDialog, showStarterSelect, showWelcomeOak, runMoveTutor, isMoveTutorNpc, showStorage, showFossilRevival, showMiningVendor, showTokenShop, showFerry, showSpearPillar, showUnderground, showAltar, showEventSailor, showEventExit, showEventIsles, toggleRandomMount, updateGlobalHud, refreshItemBox, setPowerTicketHandler, type StarterChoice } from "../ui";
import { loadItems, itemDef } from "../items";
import { startBattle } from "../battle-ui";
import { loadBattleData, loadLearnsets, initialMoves, moveSlot } from "../battle";
import { loadManifest, loadDecos, buildAppearanceTexture, createWalkAnims, decodeAppearance, encodeAppearance, poseRestFrame, fishLineFrame, preloadDecos, decoDef, WALK_MOVE_MS, type Appearance } from "../paperdoll";
import { Follower, RAISED_DEPTH } from "../follower";
import { Mount, loadMounts, mountDef, preloadMounts, DEFAULT_SURF_MOUNT, createSurfAnims, makeSurfSprite, updateSurfSprite, riderPedals, riderStands, mountsAllowedOnMap, mountLift } from "../mount";
import { fishingSpeedMs, hookChance, fishAreaRequirement, bestUsableRod, ownsRod, ROD_BY_NAME, FISH_ROD_OY, type Rod } from "../fishing";
import { runFishingMinigame, fishingMinigameActive, cancelFishingMinigame } from "../fishingMinigame";
import { placeRocks, areaRocks, ROCKS, rockReqLevel, rockHits, mineSpeedMs, bestUsablePick, ownsPick, PICK_BY_NAME, MINE_PICK_OY, type RockRarity, type RockDef, type Pickaxe } from "@pn/shared";
import { MountOyTuner } from "../mount-dev";
import { legendariesHere, beatE4Of } from "../legendary";
import { isPillarNpc, isPillarReturnNpc, PILLAR_RETURN } from "../spearpillar";
import { toolVendor } from "../toolvendor";
import { questFor, questPhase, questLines, applyQuestBook, questPaid, type QuestDef } from "../quests";
import { isLiftNpc, liftFrom, isUndergroundNpc } from "../transit";
import { contestMap, contestNow, contestRunning, contestHudEvent, catchText, legendName, timeLeft, prizesLine } from "../fishcontest";
import { e4Place, FISH_CONTEST_MAP, FISH_CONTEST_ARRIVE, FISH_CONTEST_NPC, FISH_CONTEST_RETURN_NPC } from "@pn/shared";
import { isAltarTile } from "../altar";
import { regionGuardAt, regionClosed, guardDialogue, doorHeldShut } from "../regionlock";
import { walkStep } from "../happiness";
import { DEX_GATE_MAX, isPillarWorld, PILLAR_WILD_LEVEL, isAncientDungeon, DUNGEON_FLAG, CHEST_KEY, CHEST_TICKET, hasLunarAccess, hasKeyItem, PVP_LEVEL, SAFARI_PRICES, TWIN_LEADERS, twinsBeaten, WATER_TEMPLE, WATER_TEMPLE_LEVELS, isBoostedWorld, dexNeededFor } from "@pn/shared";
import { bindPvp, setPvpMatchOpen, showBattleQueue } from "../pvp";
import { bindClan, showClan, showClanCreate, showClanWar } from "../clan";
import { bindCredits } from "../credits";
import { bindPlayPay } from "../playpay";
import { bindSponsor } from "../sponsor";
import { bindCcPacks } from "../ccpacks";

// A minable rock placed on the map: its current display rarity (Gold when a rush/luck
// converts it), the base rarity it reverts to, its sprite, and when it finishes replenishing.
interface RockInst { rarity: RockRarity; base: RockRarity; img: Phaser.GameObjects.Image; depletedUntil: number; tx: number; ty: number; }

const MOVE_MS = WALK_MOVE_MS; // tile-step duration locked to the walk pace (1 footstep / tile)
const CHAR = "trainer";

/** The URL test switches (?map ?x ?y ?battle ?testparty ?gym ?lv ?surf ?waterfall ?cut ?dive).
 *  ⚠ DEV SERVER ONLY. They used to be read on the live site too, where anyone who knew them could
 *  warp to any map, start a battle with any species (and catch it), add Pokémon to their party,
 *  fight any Gym Leader from anywhere with their lead set to any level, and switch on every HM.
 *  A production build reads none of them. A spectator has no save or party to cheat with and may
 *  still say which map to watch. */
function testParams(spectator: boolean): URLSearchParams {
  const all = new URLSearchParams(location.search);
  if (import.meta.env.DEV) return all;
  const out = new URLSearchParams();
  if (spectator) for (const k of ["map", "x", "y"]) { const v = all.get(k); if (v !== null) out.set(k, v); }
  return out;
}
// The player's 64x80 cell: feet sit at 0.925 of its height. Raising the origin lifts
// the sprite WITHOUT touching player.y (which the movement tween owns).
const PLAYER_ORIGIN_Y = 0.925;
const PLAYER_CELL_H = 80;
const BUBBLE_OFFSET = 56; // height above a player's feet to float the chat bubble

// New-player onboarding: Professor Oak's Lab (map 6) holds the Poké Ball pedestal
// with the three Kanto starters. Facing any of the pedestal/machine tiles and
// pressing interact opens the chooser (once Oak has spoken). Each starter comes
// with its original signature move.
const OAK_LAB_MAP = 6;
const STARTER_PEDESTAL = new Set(["17,11", "18,11", "19,11", "17,12", "18,12", "19,12"]);

// Story gift NPCs (GIFT_NPCS: customFunction → the key item / HM they hand out once) live in
// shared/src/gifts.ts, because the server is the one that hands the item over.

// Shop NPCs that sell for a token currency (customFunction → shops.json id). Only those
// whose currency actually has a faucet: the Shiny Merchant (Shiny Orbs from catching
// shinies), Lance's Elite Shop (Elite Tokens from Elite Pokémon) and now the Battle
// Tower's Prize Exchanger (Tower Tokens from tower wins).
// npcClanWarPrizeShop / npcPvPPrizeShop are still deliberately left as plain dialogue —
// clan wars and PvP don't exist, so nothing grants their currency and the shop would be
// one nobody could afford.
const TOKEN_SHOP_NPCS: Record<string, string> = {
  npcShinyMerchant: "shinyMerchantShop",
  npcEliteShop: "eliteShop",
};
// ...and some token shops are keyed by the NPC's NAME, because the original gave them no
// customFunction at all. The "PP Exchanger" is one: she stands in Silph Co F1 (and in a
// "Philanthropist Point Shop" map that nothing has ever had a door into — not in our data and not
// in the original's, so Silph Co is where you actually meet her).
const TOKEN_SHOP_NPC_NAMES: Record<string, string> = {
  "PP Exchanger": "ppShop",
  "Treat Exchanger": "anniversaryShop", // Vermilion City, the 10 Year Anniversary
};
/** ⚠⚠ …and some can ONLY be keyed by MAP **and** NAME, because the name alone is ambiguous.
 *
 *  The Battle Tower's Prize Exchanger is the case that forced this. It used to be dispatched off a
 *  customFunction, `npcBattleTowerPrizeShop` — which **NO NPC IN THE GAME HAS**. She has no
 *  customFunction at all, so the tower's prize shop was unreachable: you could earn Tower Tokens
 *  and there was nothing anywhere to spend them on.
 *
 *  And she cannot simply be matched by name, because FOUR different NPCs are called "Prize
 *  Exchanger" — the PvP Center, the Clan Building, the Clan War Center and the tower — and each is
 *  meant to sell for a different currency. A bare name match would open the tower's shop in the
 *  clan hall. (This is exactly the impostor-match bug that once had Route 44's "Sabrina" handing
 *  out the Marsh Badge — see isLeaderNpc below.) So: map first, then name.
 *
 *  (They were dormant until their currencies could be earned: the PvP Center's opened with Ranked
 *  matches, the clan halls' with Clan Wars.) */
/** Where a "Clan Assistant" founds clans (shared clans.ts). */
const CLAN_DESK_MAPS = new Set(["Clan Registration Center", "Clan Building"]);
/** The clan halls: their "Clan War Assistant" opens the war, and their tutors teach for the
 *  tickets the Clan War Prize Exchanger sells. None of these NPCs carries a customFunction, and
 *  their names are common ones, so (as with the token shops) it is map first, then name. */
const CLAN_WAR_MAPS = new Set(["Clan Building", "Clan War Center"]);
const CLAN_TUTORS: Record<string, string> = { "Move Tutor": "npcClanWarMoveTutor", "Egg Move Tutor": "npcClanWarEggMoveTutor" };
/** What a clan-hall NPC does: "desk" (found a clan), "war" (join a Clan War), or a tutor's function. */
const clanNpc = (npc: { name?: string }, mapName: string): string | undefined => {
  const n = (npc.name ?? "").trim();
  if (n === "Clan Assistant" && CLAN_DESK_MAPS.has(mapName)) return "desk";
  if (!CLAN_WAR_MAPS.has(mapName)) return undefined;
  return n === "Clan War Assistant" ? "war" : CLAN_TUTORS[n];
};
const TOKEN_SHOP_BY_MAP: Record<string, Record<string, string>> = {
  "Kanto Battle Tower": { "Prize Exchanger": "battleTowerPrizeShop" },
  "PVP Center": { "Prize Exchanger": "pvpPrizeShop" }, // PvP Tokens come from Ranked matches (shared pvp.ts)
  "Clan Building": { "Prize Exchanger": "clanWarsShop" }, // Clan War Tokens come from Clan Wars (shared clanwar.ts)
  "Clan War Center": { "Prize Exchanger": "clanWarsShop" },
};

// --- the Battle Tower's arena -------------------------------------------------------
// The Battle Room (map 1216) is 15×20 and ships COMPLETELY EMPTY — no NPCs, no signs, nothing but
// a collision grid and the door back out. Its opponents were spawned by the original's server.
// So we place both ends of the fight ourselves:
const TOWER_DOOR_TILE: [number, number] = [7, 16];    // where the lobby door puts you down
const TOWER_TRAINER_TILE: [number, number] = [7, 11]; // dead centre of the open floor, 5 tiles up
/** The sprite he wears if his own sheet is missing. MUST exist, or the room has no trainer at all. */
const TOWER_FALLBACK_SPRITE = "Black Belt";
/** Is this the tower's trainer? He is the only NPC in there, and he is ours. */
const isTowerTrainer = (npc: { customFunction?: string | null }) => npc.customFunction === TOWER_TRAINER_FN;
/** What marks him. His name can be anything now ("Tower Trainer 7", "Kanto Gym Leader Misty"). */
const TOWER_TRAINER_FN = "npcTowerTrainer";

/** COUNTERS the clerk has to stand BEHIND.
 *
 *  A counter is painted on the BASE ground layer — depth 0 — and NPCs are drawn at 9.5/10.5. So an
 *  NPC standing behind a counter is drawn ON TOP of it: the Battle Tower's Prize Exchanger looked
 *  like she was standing on her own counter, because the counter can never cover her legs.
 *  (The overhead layer is where art that covers a character lives, but the counter simply isn't on
 *  it — on this map layer 2 holds nothing but the doorway.)
 *
 *  The fix is the same trick the overhead strips use: re-draw that slice of the base layer a second
 *  time, at a depth ABOVE the NPCs but BELOW the player. Then the counter covers the clerk behind
 *  it, and the customer in front of it still walks over it.
 *
 *  Rects are in TEXTURE PIXELS, not tiles, and that matters: the Battle Tower's counter is not
 *  tile-aligned — its top edge sits at y=249, six pixels up inside the tile row behind it — so a
 *  tile-rounded rect would paint floor over the clerk's legs. Measure the art. */
const COUNTER_DEPTH = 9.7; // NPC-behind-player = 9.5 · player = 10 · NPC-in-front = 10.5
const COUNTER_FRONTS: Record<string, { x: number; y: number; w: number; h: number }[]> = {
  "Kanto Battle Tower": [{ x: 608, y: 249, w: 128, h: 39 }], // the L's long arm, in front of the clerk
};

/** What a token-shop NPC says before their shop opens. The map data leaves most of them with an
 *  EMPTY dialogue array (the Prize Exchanger and the PP Exchanger both carry `[""]`), so without a
 *  line here the player gets a blank box and the shop looks broken. */
const TOKEN_SHOP_GREETING: Record<string, string[]> = {
  ppShop: ["The world remembers those who give.", "Let's see what your generosity has earned you."],
  battleTowerPrizeShop: ["Welcome to the Battle Tower.", "Trade the Tower Tokens you win upstairs for a prize."],
  pvpPrizeShop: ["Welcome to the PvP Center.", "Trade the PvP Tokens you win in Ranked and Random matches for a prize."],
  clanWarsShop: ["Welcome, fighter.", "Trade the Clan War Tokens you win in Clan Wars for a prize."],
};
const tokenShopFor = (npc: { name?: string; customFunction?: string | null }, mapName?: string): string | undefined => {
  const name = (npc.name ?? "").trim();
  return TOKEN_SHOP_BY_MAP[mapName ?? ""]?.[name]
    ?? TOKEN_SHOP_NPCS[npc.customFunction ?? ""]
    ?? TOKEN_SHOP_NPC_NAMES[name];
};
/** An NPC's real lines. ⚠ Some map-data NPCs carry `dialogue: [""]` — ONE EMPTY STRING — and the
 *  PP Exchanger is one of them. `dialogue?.length` is 1, so a `length ? dialogue : fallback` check
 *  sails straight past it and the player gets a BLANK dialogue box: it looks broken, they close it,
 *  and whatever the box was supposed to lead to (her shop) never opens. Strip the blanks. */
const npcLines = (npc: { dialogue?: string[] | null }, fallback: string[]): string[] => {
  const said = (npc.dialogue ?? []).map((l) => (l ?? "").trim()).filter(Boolean);
  return said.length ? said : fallback;
};
// (The Altering Cave's Ticket Seller used to live here, as a "talk → set a permanent flag, free"
// entrance NPC. He sells a 24-hour ticket now — see his branch in the interact chain.)
// Safari Zone entrances: talk → offer a 24-hour pass for ₽500. Buying grants that region's
// Safari access (map conditions 13-16 check the pass is still valid).
const SAFARI_NPCS: Record<string, { region: string; label: string }> = {
  safariZoneTicket: { region: "kanto", label: "Kanto Safari Zone" },
  johtoSafariZoneTicket: { region: "johto", label: "Johto Safari Zone" },
  hoennSafariZoneTicket: { region: "hoenn", label: "Hoenn Safari Zone" },
  sinnohSafariZoneTicket: { region: "sinnoh", label: "Sinnoh Safari Zone" },
};
const SAFARI_REGIONS = ["kanto", "johto", "hoenn", "sinnoh"] as const;
const SAFARI_LABEL: Record<string, string> = { kanto: "Kanto Safari Zone", johto: "Johto Safari Zone", hoenn: "Hoenn Safari Zone", sinnoh: "Sinnoh Safari Zone" };
// Where a player is teleported when their pass expires while inside a zone (the region's
// entrance building + the tile the interior warp normally lands on).
const SAFARI_ENTRANCE: Record<string, { map: string; x: number; y: number }> = {
  kanto: { map: "Safari Zone Entrance", x: 17, y: 7 },
  johto: { map: "Johto Safari Zone Entrance", x: 5, y: 2 },
  hoenn: { map: "Hoenn Safari Zone Entrance", x: 5, y: 2 },
  sinnoh: { map: "Sinnoh Safari Zone Entrance", x: 5, y: 2 },
};
// A Safari Zone INTERIOR map (access gated by the pass) — every "…Safari…" map except its
// entrance building. The entrance is the safe fallback we evict players to.
const isSafariInteriorMap = (m: { name?: string }) => /safari/i.test(m?.name ?? "") && !/entrance/i.test(m?.name ?? "");

/** The key a leader's permanent win / rematch cooldown is stored under. Bare NAME for gyms
 *  and the Kanto/Hoenn/Sinnoh Elite Fours (so existing saves keep working), but MAP-qualified
 *  for the Johto Elite Four, whose Koga, Bruno and Lance share a name with a boss elsewhere.
 *  Without this, beating Fuchsia's Koga would permanently lock the Johto Elite Four's Koga. */
const leaderKey = (npc: MapNpc, mapName: string) => (isMapBoss(mapName) ? `${mapName}:${npc.name}` : npc.name);

// Deoxys form-change meteorites (Route 3): press Space facing one with a Deoxys lead to swap
// its Forme. Positions are PLACEHOLDERS to eyeball in-game — nudge once confirmed.
const DEOXYS_FORM_LABEL: Record<string, string> = { deoxys: "Normal", deoxysattack: "Attack", deoxysdefense: "Defense", deoxysspeed: "Speed" };
const DEOXYS_ROCKS: Record<string, { x: number; y: number; form: string }[]> = {
  "Route 3": [
    { x: 22, y: 27, form: "deoxys" },        // Normal
    { x: 19, y: 30, form: "deoxysattack" },  // Attack
    { x: 25, y: 28, form: "deoxysdefense" }, // Defense
    { x: 21, y: 31, form: "deoxysspeed" },   // Speed (was 23,31 = inside a wall; moved to open floor)
  ],
};
const deoxysName = (k: string) => (k === "deoxys" ? "Deoxys" : `Deoxys-${DEOXYS_FORM_LABEL[k] ?? "?"}`);

const storyBossFor = (npc: MapNpc, mapName?: string): StoryBoss | undefined => {
  const b = mapName ? STORY_BOSSES[mapName] : undefined;
  return b && b.npcName === npc.name ? b : undefined;
};

/** A gym leader / Elite Four member / Champion (interact-to-battle), vs. a regular trainer.
 *  A story-boss appearance (e.g. Rocket Hideout Giovanni) is NOT a gym leader — so his map
 *  is not treated as a gym and he never triggers the badge-order gate.
 *
 *  Identified ONLY by the map data's `isGymLeader` flag. This used to ALSO match on name
 *  (`GYMS[npc.name]`), which made every NPC that merely shares a leader's name into a badge-
 *  granting boss: Route 44's Psychic "Sabrina" handed out the Marsh Badge, Oreburgh's cameo
 *  "Brock" the Boulder Badge, and the ordinary gym trainers named "Drake" in Goldenrod and
 *  Blackthorn fought as the Hoenn Elite Four. Every REAL boss (all gyms, all four Elite Fours,
 *  every champion) carries the flag, so the name fallback bought nothing and cost 20 impostors. */
const isLeaderNpc = (npc: MapNpc, mapName?: string): boolean =>
  !storyBossFor(npc, mapName) && !!(npc as any).isGymLeader;

/** Mom's one-time Bike send-off at Pallet Town's north gate. The flag lives on
 *  `player.flags`, which serializePlayer() persists automatically. */
const PALLET_TOWN_MAP = 1;
const MOM_BIKE_FLAG = "momGaveBike";

// Service NPCs (shop clerks, nurses) are handled by their own interact branches — never
// treated as battle trainers, even if a map flags them isTrainer (e.g. Fuchsia Gym).
// An NPC the map flags `isTrainer` is a battler, whatever sprite it wears. (Some
// trainers were given a "Shopkeeper" sprite by mistake — e.g. Route 24's Team Rocket
// Grunt — and must NOT open a Mart. Real service NPCs have isTrainer:false.)
const isBattleTrainer = (npc: MapNpc, mapName?: string): boolean =>
  !!npc.isTrainer && !isLeaderNpc(npc, mapName) && !storyBossFor(npc, mapName);
// One map-texture chunk. Filenames are `{layer}_{slot}` where:
//   layer = 1 base (opaque ground) or 2 overhead (transparent canopy/roofs,
//           present when map.texUpper) — drawn ABOVE the player so you walk
//           "behind" trees, exactly like the original.
//   slot  = a flattened spatial chunk index, ROW-MAJOR over a texCols×texRows
//           grid: slot = gy*texCols + gx (gx = grid column, gy = grid row).
interface TileRef {
  key: string;
  layer: number;
  gx: number;
  gy: number;
}

/** Loads recovered maps on demand, walks a paperdoll trainer with collision,
 *  warps between maps via each map's `exits`, and shows other online players. */
// Map textures ship as a .png and a lossless .png.webp twin (identical pixels, about a third
// of the bytes — Pallet Town's base chunk is 1.27 MB as PNG and 218 KB as WebP).
//
// We ask for the .webp by NAME rather than letting the server content-negotiate on Accept.
// Negotiation looked tidy but was actively worse: Phaser's loader fetches over XHR with
// `Accept: */*`, which does not advertise image/webp, so it got the PNG while the <img>
// prefetch got the WebP — every texture was downloaded TWICE, and Vary: Accept then split the
// cache on top of it. Naming the file we want makes both paths request the same one thing.
const WEBP = (() => {
  try {
    return document.createElement("canvas").toDataURL("image/webp").startsWith("data:image/webp");
  } catch { return false; } // no canvas (very old browser) → fall back to PNG
})();
// `v` is the map's texVersion: the Map Maker bumps it on every save that changes a map's images.
// The images are served with a week-long cache, so without it an edited map would keep showing the
// old picture; the map JSON itself is fetched no-cache, so a new version reaches players at once.
const texUrl = (num: number, layer: number, slot: number, v?: number) =>
  `/cdn/Maps//MapTextures/${num}/${layer}_${slot}.png${WEBP ? ".webp" : ""}${v ? `?v=${v}` : ""}`;

/** An event gym leader's drops (Dev Panel → Event Editor; paid by the server into the stored bag,
 *  always untradeable). Mirrored here like a key item, and said in chat. */
function mirrorEventDrops(data: any) {
  const d = data?.eventDrops;
  if (!d || !Array.isArray(d.items) || !d.items.length) return;
  for (const e of d.items) {
    const item = String(e?.item ?? ""), qty = Math.max(1, Number(e?.qty) | 0);
    if (!item) continue;
    addItem(item, qty);
    addBound(item, qty);
  }
  const list = d.items.map((e: any) => (e.qty > 1 ? `${e.qty}× ${e.item}` : String(e.item))).join(", ");
  addSystemLine([{ t: `${String(d.from ?? "The leader")} dropped ${list}! `, c: "gold" }, { t: "(untradeable)", c: "gray" }], "system");
}

export class WorldScene extends Phaser.Scene {
  private map!: MapData;
  private mapNum = 1;
  private mapHasWater = false; // any water tile → /pokemon shows Fishing/Surfing
  private mapHasGrass = false; // any tall-grass tile (caves use them too) → /pokemon shows land 'mons
  private mapIsGym = false;    // this map has a gym leader / Elite Four member → its other trainers sight-aggro
  private gymBand?: [number, number]; // level band for gym-interior trainers (scaled to the leader)
  private mapIndex: Record<string, number> = {};
  private mapImages: Phaser.GameObjects.Image[] = [];
  // The overhead map layer, sliced into one strip per tile ROW so each can sort against the
  // player independently (see updateOverheadDepths).
  private overheadStrips: { img: Phaser.GameObjects.Image; row: number }[] = [];
  private overheadKey = ""; // player tile the strips were last sorted for
  // Tiles that have OVERHEAD art painted on them. Read once per map from the layer's own alpha.
  // Standing on one means you are UNDERNEATH a structure — inside a building's archway, beneath
  // a canopy — and it has to cover you completely. That is what tells a building apart from a
  // fence: a fence's art is on the tile ABOVE you, never on the one you are standing on.
  private overheadTiles = new Set<string>();
  private saveArrived?: () => void; // resolves once the server's save has been applied
  private treeSprites = new Map<string, Phaser.GameObjects.Image>(); // cuttable-tree sprites by "x,y"
  private snorlaxSprites = new Map<string, Phaser.GameObjects.Image>(); // Route 12 Snorlax sprites by "x,y"
  private deoxysRocks: Phaser.GameObjects.GameObject[] = []; // Route 3 Deoxys form-rocks + labels
  private repelSteps = 0; // remaining encounter-free steps from a Repel
  private portablePCs = new Map<string, { until: number; img: Phaser.GameObjects.Image }>(); // active PCs on THIS map, by "x,y"
  private treasureChests = new Map<string, { until: number; img: Phaser.GameObjects.Image }>(); // Treasure Chests on THIS map, by "x,y"
  private openingChest = false; // waiting for the server's answer to chest:open
  private cutTrees = new Set<string>(); // tiles whose tree was Cut this visit (walkable; regrow on map reload)
  private safariTimer?: ReturnType<typeof setInterval>; // periodic Safari-pass expiry check
  private safariNotified = new Set<string>(); // regions we've already announced as expired this session

  private player!: Phaser.GameObjects.Sprite;
  private follower?: Follower; // lead party Pokémon trailing one tile behind
  private mount?: Mount; // active ride visual (under/over the player)
  private lastMount?: string | null; // last player.mount we applied (to detect changes)
  private charKey = CHAR; // local player's texture key (CHAR default, "me" once a custom look is built)
  private tileX = 0;
  private tileY = 0;
  private moving = false;
  private loading = true;
  private facing: Direction = "down";
  private layer: 0 | 1 = 0; // active collision layer on multi-level maps (collision1 / collision2)

  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private hud = document.getElementById("hud")!;
  private mp!: Multiplayer;
  private spectator = !!(window as any).PP_SPECTATE;
  private autosave?: ReturnType<typeof setInterval>;
  private wallet: string | null = (window as any).PP_WALLET ?? null;
  private myName = (window as any).PP_NAME || `Player-${Math.floor(Math.random() * 9000 + 1000)}`;
  private npcs!: NpcManager;
  private interactKey!: Phaser.Input.Keyboard.Key;
  private bagKey!: Phaser.Input.Keyboard.Key;
  private dexKey!: Phaser.Input.Keyboard.Key;
  private escKey!: Phaser.Input.Keyboard.Key;
  private fishKey!: Phaser.Input.Keyboard.Key;
  private mapKey!: Phaser.Input.Keyboard.Key; // M — opens the region map (was mute)
  private clanKey!: Phaser.Input.Keyboard.Key;  // C — the clan window (the original's key)
  private mountKey!: Phaser.Input.Keyboard.Key; // B — ride a random owned mount / dismount
  private enterKey!: Phaser.Input.Keyboard.Key; // Enter — focuses the chat input
  private encountering = false;
  private towerBusy = false; // one tower battle at a time
  private talkedToOak = false; // heard Oak's intro this session → pedestal is usable
  private welcomeShown = false; // first-load "go find Oak" popup shown this session
  private loadRetries = 0; // retries when a returning account's save loads empty
  private loadingDone = false; // loading screen already revealed the game
  // Map JSON already fetched this session. Maps are fetched `no-cache` on purpose (so a map
  // edit applies on a plain reload), which also means every re-entry re-fetches — a reload
  // clears this, so the no-cache intent still holds.
  private mapCache = new Map<number, MapData>();
  private warmed = new Set<number>(); // maps whose textures we've already asked the browser for
  private fishing = false; // true from cast → result (blocks movement + re-casting)
  private fishBite = 0;    // counts bites: an answer about an earlier bite's bar is dropped
  private pickingStarter = false; // waiting on the server for the starter
  private fishingSession = false; // continuous fishing: keep re-casting until a miss
  private fishRod!: Phaser.GameObjects.Sprite; // rod overlay shown while fishing
  private fishTimer?: Phaser.Time.TimerEvent; // the cast→bite delay timer
  private fishAlert?: Phaser.GameObjects.Text;
  private rocks = new Map<string, RockInst>(); // minable rocks on this map, by "x,y"
  private minePick!: Phaser.GameObjects.Sprite; // pickaxe overlay (swings while mining)
  private mining = false; // true while an auto-mining session is running
  private mineTimer?: Phaser.Time.TimerEvent; // per-swing tick that fills the bar
  private mineFill = 0;   // 0–1 progress toward breaking the current rock
  private mineSwings = 0; // swings taken on the current rock (drives the accelerating fill)
  private surfing = false;
  private oyTuner?: MountOyTuner; // admin-only live land-mount oy tuner (created on rank=admin)
  private surfBase!: Phaser.GameObjects.Sprite; // default surf "mount" sprite (original surf blob)
  private bubbles: { obj: Phaser.GameObjects.Container; target: Phaser.GameObjects.Sprite; until: number }[] = [];

  // dialogue state
  private dlgLines: string[] = [];
  private dlgIndex = 0;
  private dlgOnEnd: (() => void) | null = null; // action to run when the dialogue closes (e.g. open a move tutor)
  private dlgEl = document.getElementById("dialogue")!;
  private dlgNameEl = document.getElementById("dlg-name")!;
  private dlgTextEl = document.getElementById("dlg-text")!;

  constructor() {
    super("World");
  }

  preload() {
    this.load.atlas(CHAR, `/chars/${CHAR}.png`, `/chars/${CHAR}.json`);
    // Recovered original chat-bubble art (over-head speech bubbles).
    this.load.image("bubble_body", "/ui/bubble_body.png");
    this.load.image("bubble_tail", "/ui/bubble_tail.png");
    this.load.image("tree", "/tiles/tree.png"); // cuttable-tree obstacle (original sprite)
    this.load.image("snorlax", "/pokemon/front/snorlax.png"); // Route 12 roadblock (Poké Flute gate)
    this.load.image("portablepc", "/items/Portable PC.png"); // deployed Portable PC station
    this.load.image("treasurechest", "/items/Treasure Chest.png"); // the original's chest sprite
    // Original tall-grass rustle: 3 frames that settle as you step on grass.
    for (let i = 0; i < 3; i++) this.load.image(`grass_${i}`, `/fx/grass_${i}.png`);
    // Original default surf "mount": the purple surf blob. 2 cols (anim A/B) x 4
    // rows (down/up/left/right) of 64px cells — recovered from the original
    // mounts/surf.png (frame cols 12/13 = Surf1/Surf2).
    this.load.spritesheet("surf_default", "/chars/mounts/surf-default.png", { frameWidth: 64, frameHeight: 64 });
    // Fishing rod overlay (original rod.png): 14 cols × 4 rows of 64px cells, same
    // layout as the character — drawn over the body while fishing (frames 9-11).
    this.load.spritesheet("rod", "/chars/rod.png", { frameWidth: 64, frameHeight: 64 });
    // Mining: rock sprites (one per rarity + a depleted state) and the pickaxe swing overlay.
    for (const r of ["Red", "Blue", "Green", "Prism", "Pale", "Dark", "Lava", "Rainbow", "Gold", "Depleted"]) this.load.image(`rock_${r}`, `/rocks/${r}.png`);
    this.load.spritesheet("pickaxe", "/chars/pickaxe.png", { frameWidth: 64, frameHeight: 64 });
  }

  async create() {
    // Phaser.Scale.RESIZE: the viewport tracks the window, so the "does the map fill the view?"
    // answer can change at any moment. Recompute the bounds whenever it does.
    this.scale.on("resize", () => this.applyCameraBounds());
    this.loadProgress(0.06, "Loading");
    this.mapIndex = await fetch("/maps/index.json", { cache: "no-cache" }).then((r) => r.json());
    this.loadProgress(0.16);
    // The spawn map's textures are the single biggest download at boot (Pallet Town alone is
    // 1.7 MB) and they depend on NOTHING but the map index — so start them alongside the data
    // files rather than after them. These two phases used to run back to back, which simply
    // added their times together.
    const q0 = testParams(this.spectator);
    const spawnMap = q0.get("map") ? Number(q0.get("map")) : player.lastPos.map;
    const warmSpawn = this.mapJson(spawnMap).then((m) => this.warmTextures(spawnMap, m)).catch(() => {});
    await Promise.all([loadDex(), loadBattleData(), loadItems(), loadDecos(), loadMounts(), loadAbilities(), loadAchievements(), loadShops(), warmSpawn]);
    // The Altering Cave is the one map whose roster CHANGES, so it is generated per day rather than
    // read out of encounters.json — which is exactly why the cave had no Pokémon at all. Register it
    // once the encounter tables are loaded (its daily pick draws from them).
    setAlteringTableProvider(alteringTable);
    this.loadProgress(0.45, "Building world");
    if (!this.spectator) {
      player.name = this.myName; // catcher = the logged-in trainer's username
      // New players get NO Pokémon — they must visit Professor Oak in Pallet
      // Town and choose a starter from the pedestal (see tryStarter()).
    }
    this.createAnims();
    this.player = this.makePlayer();
    if (this.spectator) this.player.setVisible(false);
    else { this.follower = new Follower(this); this.mount = new Mount(this); }
    this.npcs = new NpcManager(this);

    this.keys = this.input.keyboard!.addKeys(
      "W,A,S,D,UP,DOWN,LEFT,RIGHT"
    ) as Record<string, Phaser.Input.Keyboard.Key>;
    const KC = Phaser.Input.Keyboard.KeyCodes;
    this.interactKey = this.input.keyboard!.addKey(KC.SPACE);
    this.dexKey = this.input.keyboard!.addKey(KC.P);   // P opens the Pokédex
    this.bagKey = this.input.keyboard!.addKey(KC.I);   // I opens the inventory
    this.escKey = this.input.keyboard!.addKey(KC.ESC);
    this.fishKey = this.input.keyboard!.addKey(KC.F);
    this.mapKey = this.input.keyboard!.addKey(KC.M);   // M opens the map (mute moved to Options)
    this.clanKey = this.input.keyboard!.addKey(KC.C);  // C opens the clan window
    this.mountKey = this.input.keyboard!.addKey(KC.B); // B rides a random owned mount / dismounts
    this.enterKey = this.input.keyboard!.addKey(KC.ENTER);

    // Let HTML text fields (search bars, dye inputs, the username gate, etc.)
    // receive ALL keystrokes. The game captures WASD/hotkeys (S, I, P, X, F, M…)
    // at the window level and preventDefaults them, which would otherwise swallow
    // those letters while you type. We stop the keydown at `document` (bubble —
    // after the field's own handlers, before Phaser's window listener) and pause
    // the game keyboard while a field is focused so the character can't move.
    const isField = (el: EventTarget | null) => {
      const t = el as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    };
    document.addEventListener("keydown", (e) => { if (isField(e.target)) e.stopPropagation(); });
    document.addEventListener("focusin", (e) => { if (isField(e.target) && this.input.keyboard) this.input.keyboard.enabled = false; });
    document.addEventListener("focusout", (e) => { if (isField(e.target) && this.input.keyboard) this.input.keyboard.enabled = true; });

    if (!this.spectator) {
      createDock();
      createPartyBar();
    }
    // Keep the top-left Gold Rush / Swarm badge refreshed (countdown + auto show/hide).
    this.time.addEvent({ delay: 5000, loop: true, callback: () => updateGlobalHud(activeBlessings(), [...(this.mp?.activeEvents() ?? []), ...contestHudEvent()], this.mp?.worldBoss ?? null) });

    // Left-side chat (input disabled for spectators). While typing, suspend the
    // game keyboard so WASD/hotkeys don't fire.
    createChat({
      spectator: this.spectator,
      onSend: (text, channel) => {
        // Slash-commands are handled client-side (never sent to the server, so
        // other players can't see them). The typed command + its output are
        // echoed only to this player; admin commands confirm via a popup.
        const cmd = handleChatCommand(text);
        if (cmd.handled) {
          if (cmd.echo) addChatMessage(this.myName, cmd.echo, isAdmin() ? "red" : isGmMember() ? "gold" : "white", "system");
          cmd.lines?.forEach((line) => addSystemLine(line));
          if (cmd.toast) showToast("⚙ " + cmd.toast, 3800);
          return;
        }
        // PRIVATE MESSAGE: `@username some text`. Not a slash command, so it's caught here,
        // before the line would otherwise be broadcast to the whole channel. The server does
        // the routing (and refuses if the target isn't online) — see "chat:dm" in WorldRoom.
        const dm = /^@(\S+)\s+([\s\S]+)$/.exec(text.trim());
        if (dm) { this.mp?.sendDm(dm[1], dm[2]); return; }
        if (/^@\S*\s*$/.test(text.trim())) { // "@bob" with nothing to say
          addSystemLine([{ t: "Usage: @username <message>", c: "gray" }]);
          return;
        }
        // Clan chat is members-only (no rank bypass). Until the player joins a
        // clan, the message isn't posted — a local error shows in the Clan tab.
        if (channel === "clan" && !player.clan) {
          addSystemLine([{ t: "You have to be in a clan to use Clan chat.", c: "red" }], "clan");
          return;
        }
        this.mp?.sendChat(text, channel); // post to the selected chat channel
      },
      onFocus: () => { this.input.keyboard!.enabled = false; },
      onBlur: () => { this.input.keyboard!.enabled = true; },
    });
    // Touch devices: on-screen stick and buttons that press these same keys (touch.ts).
    initTouch({ move: this.keys, interact: this.interactKey, fish: this.fishKey, spectator: this.spectator });

    // Welcome splash (original style: blue text, red command names).
    addSystemLine([{ t: "Welcome to PokePlay!", c: "green" }]);
    addSystemLine([
      { t: "Type ", c: "blue" }, { t: "/pokemon", c: "red" }, { t: " to see wild Pokémon in your area, ", c: "blue" },
      { t: "/exp", c: "red" }, { t: " for your total EXP, ", c: "blue" },
      { t: "/discord", c: "red" }, { t: " to join the community.", c: "blue" },
    ]);

    // Default surf "mount" rendered under the player on water (original surf blob).
    this.surfBase = makeSurfSprite(this).setDepth(9);
    this.fishRod = this.add.sprite(0, 0, "rod", 11).setOrigin(0.5, 1).setDepth(11).setVisible(false);
    this.minePick = this.add.sprite(0, 0, "pickaxe", 11).setOrigin(0.5, 1).setDepth(11).setVisible(false);

    // Dev: grant the field HMs via URL until the HM item flow exists.
    const qs = testParams(this.spectator);
    if (qs.get("surf") === "1") player.canSurf = true;
    if (qs.get("waterfall") === "1") player.canWaterfall = true;
    if (qs.get("cut") === "1") player.canCut = true;
    if (qs.get("dive") === "1") player.canDive = true;

    // Resume where the player last left off (lastPos). New players default to
    // the Pallet Town home; a dev ?map=N&x=&y= overrides it.
    const q = testParams(this.spectator);
    const devMap = q.get("map");
    const qx = q.get("x");
    const qy = q.get("y");

    this.loadProgress(0.6, "Connecting");
    this.mp = new Multiplayer(this, CHAR);
    this.mp.onPlayersChanged = () => this.updateHud();
    this.mp.onKicked = (info) => this.showKickedOverlay(info?.reason);
    this.mp.onDisconnect = () => this.showReconnecting();
    // Maintenance mode (maintenance.ts): staff stay and get a tag; everyone else gets the screen.
    this.mp.onMaintenance = (m) => (m.staff ? setMaintenanceBadge(!!m.on, !!m.closed) : m.on ? this.showMaintenanceScreen(m.message, !!m.closed) : undefined);
    // Remote players rustle the grass too (synced from their position).
    this.mp.onRemoteStep = (x, y) => { if (isGrass(this.tileValue(x, y))) this.spawnGrassRustle(x, y); };
    this.mp.raisedTile = this.raisedTile;
    this.mp.onRemoteRock = (map, tx, ty, rem, gold) => this.applyRemoteRock(map, tx, ty, rem, gold);
    this.mp.onRemotePC = (map, x, y, until) => this.applyPortablePC(map, x, y, until);
    this.mp.onChest = (map, x, y, until) => this.applyChest(map, x, y, until);
    this.mp.onChestGone = (map, x, y) => { if (map === this.mapNum) this.removeChest(`${x},${y}`); };
    this.mp.onChestResult = (r) => this.chestResult(r);
    // Connect BEFORE loading any map. A returning player's real position only arrives WITH the
    // save, which comes over the network — so the old order (load map, then connect, then get
    // the save, then load the real map) made nearly every returning player download a whole
    // map's textures for a map they never see. Pallet Town, the default, is the biggest map in
    // the game. We join with the default position and send the real one once the map is up.
    const connected = this.mp
      .connect(this.myName, player.lastPos.map, player.lastPos.x, player.lastPos.y, {
        spectate: this.spectator,
        token: (window as any).PP_SESSION ?? undefined,
        appearance: (window as any).PP_APPEARANCE ?? undefined,
        lead: this.encodedLead(),
      })
      .catch((e) => {
        console.warn("multiplayer offline:", e?.message ?? e);
        // Refused because the game is under maintenance (it started after the sign-in screen).
        if (e?.code === 503 || e?.message === "maintenance") return void this.showMaintenanceScreen();
        // The server didn't accept our session (expired, or everyone was signed out): sign in again.
        // Once only, so a server that keeps refusing can't turn into a reload loop.
        if (e?.code === 401 && !sessionStorage.getItem("pp_resigned")) {
          sessionStorage.setItem("pp_resigned", "1");
          forgetSession(this.wallet);
          location.reload();
        }
      });

    // After connecting: chat for everyone; persistence + leaderboard for players.
    connected.then(() => {
      // Connected: the one-reload guard above is spent only while it is needed (audit 2026-12-17:
      // it stayed set for the life of the tab, so a session that ran out a day later left the
      // player offline with no way back but closing the tab).
      if (this.mp.colyseusRoom) { try { sessionStorage.removeItem("pp_resigned"); } catch { /* private mode */ } }
      this.loadProgress(0.9, "Almost there");
      this.mp.onChat((m) => {
        // Global notices (no sender) render as colored system line(s). A multi-line notice
        // (e.g. a Swarm's species list) is split so each line is its own chat row.
        // Rich multi-segment notice (e.g. Item Bomb): each entry is one line of colored/bold segments.
        if (m.segs) { for (const line of m.segs) addSystemLine(line as { t: string; c?: ChatColor; b?: boolean }[], "system"); return; }
        // An incoming DM carries the sender's name — remember it, so /r knows who to answer.
        if (m.dm) setLastDmFrom(m.dm);
        // The original's "Disable Global Notifications": hides other players' feats (shinies, Extremely
        // Rares, legendaries, Elite Fours: the yellow and purple notices), not events or swarms.
        if (m.global && !globalNotifEnabled() && (m.color === "yellow" || m.color === "purple")) return;
        if (m.notice) { for (const line of m.text.split("\n")) addSystemLine([{ t: line, c: (m.color as ChatColor) ?? "yellow" }], "system"); return; }
        // Chat shows ONLY in the chat panel — no speech bubble over the player.
        // Each message lands in the channel it was sent to (default English).
        if (m.color !== "red" && isIgnored(m.name)) return; // the Ignore list (admins can't be ignored)
        addChatMessage(m.name, m.text, (m.color as ChatColor) ?? "white", (m.channel as Channel) ?? "english");
      });
      // Item gifts (admin commands + Item Bomb) land in our Item Box — adopt the server's authoritative box,
      // refresh the Item Box window if it's open, and show the "check your Item Box" notice.
      this.mp.onItemBoxPush((m) => {
        if (m?.box) { player.itemBox = m.box; saveNow(); refreshItemBox(); }
        if (m?.note) addSystemLine([{ t: m.note, c: "green" }], "system");
      });
      // Gold Membership status → drives the GM encounter/shiny/exp boosts, and /gmtime.
      this.mp.onGm((m) => setGm(m.active, m.until));
      // The server's clock → everything time-related the player is shown derives from this.
      this.mp.onClock((t) => setServerClock(t));
      // /r sends its reply through the same private-message route as `@username`.
      setDmHandler((to, text) => this.mp?.sendDm(to, text));
      setChallengeHandler((kind, name, size) => { if (kind === "accept" || kind === "decline") closeAsk(); this.mp?.colyseusRoom?.send(kind === "trade" ? "trade:request" : kind === "trades" ? "trade:history" : `pvp:${kind}`, { name, size }); });
      bindMulti(this.mp?.colyseusRoom);
      bindTrade(this.mp?.colyseusRoom);
      bindSocial(this.mp?.colyseusRoom);
      bindDevPanel(this.mp?.colyseusRoom);
      bindMonEditor(this.mp?.colyseusRoom);
      bindMarket(this.mp?.colyseusRoom);
      this.mp.onPlayerClick = (name, x, y, flags) => showPlayerMenu(name, x, y, flags); // click a trainer: Trade / Battle
      // Server-authoritative account rank → gates admin commands.
      this.mp.onRank((rank) => {
        (window as any).PP_RANK = rank;
        refreshNames(); // an admin's "hide names" switch applies once we know this is an admin (namevis.ts)
        if (rank === "admin") {
          revealAdminTools(); player.canSurf = true; player.canWaterfall = true; player.canCut = true; player.canDive = true; // admins get all field HMs (to test)
          this.oyTuner ??= new MountOyTuner({ // live LAND-mount origin tuner (oy + ox)
            onOy: (v) => this.mount?.setDevOy(v),
            onOx: (v) => this.mount?.setDevOx(v),
            onOver: (b) => this.mount?.setDevOverRider(b),
          });
        }
      });
      // Moderator / Global Moderator (server staff.ts): green or light-blue name, the mod commands,
      // and for a Global Moderator the 🛡 Staff Panel.
      this.mp.onStaff((s) => {
        const before = (window as any).PP_STAFF;
        (window as any).PP_STAFF = s || "";
        revealAdminTools();
        if (!s && before) closeDevPanel();
      });
      setTeleportHandler((target) => this.adminTeleport(target));
      setTeleportToHandler((map, x, y, label) => this.teleportTo({ map, x, y, label })); // Dev Panel → Teleport
      setInstanceHandler((n) => this.mp?.sendInstance(n));
      setNoclipHandler(() => (this.noclip = !this.noclip)); // /wtw toggle, returns new state
      setSpeedBoostHandler((mult) => (this.speedBoost = mult ?? (this.speedBoost === 1 ? 2 : 1))); // /speed 1.5 sets it; bare /boostspeed toggles 2×
      setAdminMoneyHandler((amount) => this.mp.adminSetMoney(amount)); // /money via server
      setAdminGiveMoneyHandler((amount) => this.mp.adminGiveMoney(amount)); // /givemoney via server
      setAdminGivePpHandler((amount) => this.mp.adminGivePp(amount)); // /givepp via server
      setChestHandler({ list: () => this.mp.listChests(), spawn: (map) => this.mp.spawnChest(map) }); // /chests, /newchest
      setEventsHandler(() => this.mp.dailyEvents()); // /events
      setWinnersHandler(() => this.mp.eventWinners()); // /winners
      setWorldBossHandler({ status: (w) => this.mp.wbStatus(w), spawn: (sp, map, hp) => this.mp.wbSpawn(sp, map, hp), despawn: () => this.mp.wbDespawn() }); // /wbhp /wbd /wbspawn
      setPowerTicketHandler(() => this.mp.wbStatus("ticket")); // the Power Ticket: when is the next World Boss
      bindPvp(this.mp.colyseusRoom, (m) => this.startPvpMatch(m)); // the Battle Queue found a match
      bindClan(this.mp.colyseusRoom); // which clan we are in, and invitations
      bindPlayPay(this.mp.colyseusRoom); // $PLAY between players (playpay.ts)
      bindCredits(this.mp.colyseusRoom); // the Credits balance, as the server reports it
      bindSponsor(this.mp.colyseusRoom); // Sponsor (purple name) + Link Discord (sponsor.ts)
      bindCcPacks(this.mp.colyseusRoom); // Collector Crypt packs (the orange-and-blue button)
      bindPresents(this.mp.colyseusRoom); // presents sent to other trainers (presents.ts)
      setAdminGiveMoneyToHandler((target, amount) => this.mp.adminGiveMoneyTo(target, amount)); // /givemoneyto
      setAdminGiveItemToHandler((target, item, qty) => this.mp.adminGiveItemTo(target, item, qty)); // /giveitemto
      setAdminGivePokemonToHandler((target, sp, lvl, shiny) => this.mp.adminGivePokemonTo(target, sp, lvl, shiny)); // /givepokemonto
      setAdminGmHandler((target, days) => this.mp.adminGm(target, days)); // /givegm via server
      setForceEncounterHandler((sp, shiny) => this.forceEncounter(sp, shiny)); // /encounter (this client only)
      setForceJackpotHandler(() => this.mp.adminForceJackpot()); // /jackpot (server flags this wallet)
      setAdminModHandler((action, name, minutes) => this.mp.adminMod(action, name, minutes)); // /mute /kick /ban …
      setEventHandler((kind, map, mins) => this.mp.startEvent(kind, map, mins)); // /goldrush /startswarm via server
      setFishContestHandler((mins) => this.mp.fishContest(mins)); // /fishcontest
      setAdminXpHandler((xp) => this.mp?.colyseusRoom?.send("dev:xp", xp == null ? { off: true } : { xp })); // /xp
      setSeasonHandler((season, hours) => this.mp.setSeasonOverride(season, hours)); // /season via server
      setX2Handler((kind, on) => this.mp.setX2(kind, on)); // /x2 via server
      setEventStatusProvider(() => { // /swarm status
        const ev = this.mp?.activeEvents() ?? [];
        const swarms = ev.filter((e) => e.kind === "swarm").map((e) => {
          const t = this.mp?.swarmTiers(e.map);
          const names = t ? [...(t.common ?? []), ...(t.uncommon ?? []), ...(t.rare ?? []), ...(t.veryRare ?? []), ...(t.extremelyRare ?? [])].map((k: string) => species(k)?.name ?? k) : [];
          return { map: e.map, minsLeft: e.minsLeft, species: names };
        });
        const goldrush = ev.filter((e) => e.kind === "goldrush").map((e) => ({ map: e.map, minsLeft: e.minsLeft }));
        return { swarms, goldrush, fish: contestHudEvent().map((e) => ({ map: e.map, minsLeft: e.minsLeft })) };
      });
      setSwarmTiersProvider((map) => this.mp?.swarmTiers(map) ?? null); // /pokemon shows the active swarm
      setEscapeRopeHandler(() => this.escapeRope());
      setRepelHandler((steps) => { this.repelSteps = steps; });
      setVermilionRopeHandler(() => { void this.useVermilionRope(); });
      setItemBombHandler((enhanced) => this.mp?.sendItemBomb(enhanced));
      setPortablePCHandler(() => this.mp?.sendPortablePC());
      // Equipping/dyeing a decorative rebuilds the avatar texture + syncs it.
      setAppearanceRebuild(() => { void this.rebuildAppearance(); });
      // /pokemon reads the live area (map name + region).
      setAreaProvider(() => ({ name: this.map?.name ?? "", region: this.map?.region ?? "Kanto", hasWater: this.mapHasWater, hasGrass: this.mapHasGrass }));
      setLegendaryProvider((map, region) => legendariesHere(map, region)); // /pokemon lists only what this player can actually meet
      setBoostProvider(() => ({
        active: this.mp?.activeBoosts() ?? [],
        here: { honey: this.mp?.mapHasHoney(this.map?.name ?? "") ?? false, lure: this.mp?.mapHasLure(this.map?.name ?? "") ?? false },
      }));
      // The Map popup opens to the region the player is currently in.
      setMapRegionProvider(() => this.map?.region ?? "Kanto");
      setMountAllowedProvider(() => mountsAllowedOnMap(this.map));
      // An event opening or closing makes its NPCs (Treat Exchanger, Vermilion Event Sailor) appear
      // or leave at once, for anyone standing on their map.
      onSeasonChange(() => {
        if (this.loading || !this.map) return;
        const name = this.map.name;
        if (this.map.npcs.some((n: any) => !seasonalNpcPresent(name, n.name ?? "", n.customFunction) || n.name === "Treat Exchanger" || isEventSailorNpc(n.customFunction)))
          void this.npcs.spawn(this.map);
      });
      // The Social panel's "Online" list pulls the roster from the server.
      setOnlineListProvider(() => this.mp?.requestOnlineList() ?? Promise.resolve([]));
      applySettings(); // apply saved music volume + screen brightness
      // (a spectator window an admin opened from the Dev Panel needs no welcome: adminspectate.ts)
      if (this.spectator) { this.finishLoading(); if (!staffSpectator()) showSpectatorIntro(); return; }

      // Load saved progress first; only then start reporting + autosaving so we
      // never overwrite the save with the fresh starter state.
      this.mp.onLoad((data) => {
        // DURABILITY GUARD: never overwrite a real save with defaults. If a
        // returning account's load comes back empty (transient server hiccup,
        // e.g. mid-deploy), DON'T apply/enable saving — retry the load. Saving
        // stays OFF (markSaveLoaded not called) so the real save is untouched.
        const hasData = !!data && typeof data === "object" && Object.keys(data).length > 0;
        const returning = !!(window as any).PP_RETURNING;
        if (!hasData && returning) {
          if (this.loadRetries++ < 6) {
            console.warn(`[load] empty load for returning account — retry ${this.loadRetries} (saving stays OFF)`);
            this.time.delayedCall(1500, () => this.mp?.requestLoad());
          } else {
            console.warn("[load] save still unavailable — prompting reload (saving stays OFF)");
            this.showReconnecting();
          }
          return; // critical: do not proceed to enable saving / autosave
        }
        applyPlayer(data);
        player.name = this.myName;
        // Custom appearance: first-timers carry PP_APPEARANCE from the creator;
        // returning players have it in their save. Build the texture + sync it.
        if (!player.appearance && (window as any).PP_APPEARANCE) {
          player.appearance = decodeAppearance((window as any).PP_APPEARANCE);
          scheduleSave();
        }
        if (player.appearance) {
          this.applyLocalAppearance(player.appearance);
          this.mp.sendAppearance(encodeAppearance(player.appearance));
        }
        // The save carries the player's REAL position. create() is holding off on loading any
        // map until this lands, so it can load the one map they actually want — see the note
        // on connect() above. Warm the player's owned deco/mount images and their party's
        // battle sprites meanwhile, so nothing pops in on first use.
        this.saveArrived?.();
        this.saveArrived = undefined;
        void this.preloadOwnedCosmetics();
        this.preloadBattleSprites(); // party front/back sprites, so the first battle doesn't pop in
        // If the save was SLOW and create() already gave up and loaded the default map, move
        // them to their real position now (the old behaviour, kept as the fallback path).
        const lp = player.lastPos;
        if (this.map && !devMap && (lp.map !== this.mapNum || lp.x !== this.tileX || lp.y !== this.tileY)) {
          void this.loadMap(lp.map, lp.x, lp.y).then(() => {
            this.facing = "down";
            this.player.play(this.anim("idle", "down"), true);
            this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
            this.updateHud();
            refreshPartyBar();
            this.refreshFollower(true);
          });
        } else if (this.map) {
          this.updateHud();
          refreshPartyBar();
          this.refreshFollower(true); // show the loaded party's lead following us
        }
        this.mp.reportCaught([...player.caught]);
        setCaughtReporter((sp) => this.mp.reportCaught([sp]));
        setSaver(() => this.mp.save(serializePlayer()));
        // Server-authoritative money: route shop buys through the server, and apply
        // the authoritative balance it pushes (gym income, admin, purchases).
        setNetBuy((item, qty) => this.mp.buy(item, qty));
        setNetTokenBuy((shop, item, qty) => this.mp.buyToken(shop, item, qty));
        setNetSpend((amount) => this.mp.spend(amount));
        setNetSell((item, qty) => this.mp.sell(item, qty));
        setPlayBuyHandler((sig, item) => this.mp.buyPlay(sig, item)); // $PLAY Credit Shop purchase
        // SHADOW (3f): mirror inventory mutations to the server for parallel validation.
        setIntentSender((intent) => this.mp.invIntent(intent));
        setAdminGranter((g) => this.mp.adminGrant(g));
        setAdminMonSetter((mon) => this.mp.adminSetMon(mon));
        // The server keeps the inventory and ours had drifted (or it refused something): take its.
        this.mp.onInvSync((m) => {
          if (!adoptInventory(m)) return;
          refreshPartyBar(); refreshAfterSync(); this.updateHud();
          if (m?.why) addSystemLine([{ t: String(m.why), c: "gray" }], "system");
        });
        setGrantNotifier((p) => this.mp?.colyseusRoom?.send("notice:grant", p));
        setJackpotNotifier((p) => this.mp?.colyseusRoom?.send("notice:jackpot", p)); // global box-jackpot announce
        setMilestoneNotifier((p) => this.mp?.colyseusRoom?.send("notice:milestone", p));
        setLevelUpNotifier((p) => addSystemLine([{ t: `Your ${p.skill} level rose to ${p.level}!`, c: "green" }], "system")); // personal chat notice
        setGmRedeemer((item) => this.mp?.redeemGm(item));
        this.mp.onFishXp((m) => {
          applyFishingXp(m.fishingXp);
          addSystemLine([{ t: `${m.perfect ? "Perfect hook! " : ""}+${m.xp} Fishing XP${m.elite ? " (an Elite: doubled)" : ""}`, c: "green" }], "system");
          runAchievementCheck(); // Fisherman achievements
        });
        this.mp.onMineXp((m) => {
          applyMiningXp(m.miningXp);
          addSystemLine([{ t: `An Elite was in the rock! +${m.xp} Mining XP`, c: "green" }], "system");
          runAchievementCheck(); // Miner achievements
        });
        setBoxOpener((item) => this.mp?.openBox(item) ?? Promise.resolve({ error: "You're offline." }));
        setMonAsker((type, payload) => this.mp?.askMon(type, payload) ?? Promise.resolve({ error: "You're offline." }));
        setAchievementClaimer(() => this.mp?.achievements() ?? Promise.resolve({ error: "You're offline." }));
        setMapBoostUser((kind) => {
          const map = this.map.name;
          if (kind === "honey" ? this.mp?.mapHasHoney(map) : this.mp?.mapHasLure(map)) return "active";
          this.mp?.useBoost(kind, map);
          return "ok";
        });
        setBlessingUser((kind, amount) => this.mp?.useBlessing(kind, amount)); // global 1h blessing
        this.mp.onEcon((m) => {
          if (typeof m.money === "number") { player.money = m.money; this.updateHud(); }
          // Server-owned Safari pass grant: apply the authoritative expiry so the
          // zone-entrance map gates (conditions 13-16) open right away, and re-arm the
          // expiry notice for this region (in case a prior pass already lapsed this session).
          if ((m as any).safari?.region) {
            const rg = (m as any).safari.region as string;
            (player.safariUntil ??= {})[rg] = (m as any).safari.until;
            this.safariNotified.delete(rg);
          }
        });
        // Saving is SAFE now: the real save loaded and the resume (if any) is in
        // flight with movement blocked (`loading`), so no default position can be
        // written. Autosave is also gated on this flag.
        markSaveLoaded();
        ensureCreatedAt(); // stamp account creation date once (Trainer Card)
        if (!this.autosave) this.autosave = setInterval(() => { if (saveIsLoaded()) this.mp.save(serializePlayer()); }, 8000);
        if (!this.safariTimer) this.safariTimer = setInterval(() => this.checkSafari(), 15000); // Safari pass expiry watchdog
        if (!this.eventMapTimer) this.eventMapTimer = setInterval(() => this.checkEventMap(), 3000); // an event map empties when its event ends
        // First-timers (no starter yet) get a one-time nudge to find Prof. Oak.
        if (!player.hasStarter && !this.welcomeShown) {
          this.welcomeShown = true;
          this.time.delayedCall(700, () => { if (!uiOpen()) showWelcomeOak(); });
        }
      });
      this.mp.requestLoad();
      // Safety net: if the save load never arrives (offline / slow), reveal the
      // game anyway so the loading screen never sticks.
      this.time.delayedCall(6000, () => this.finishLoading());
    });

    // Hold here until the save lands, so the map we load is the one they left off in. A
    // spectator has no save, and ?map= pins the map, so neither waits. If the save is slow or
    // never comes (offline), fall through to the default and let onLoad move them afterwards.
    if (!this.spectator && !devMap) {
      await Promise.race([
        new Promise<void>((res) => (this.saveArrived = res)),
        new Promise<void>((res) => this.time.delayedCall(5000, res)),
      ]);
    }

    const startMap = devMap ? Number(devMap) : player.lastPos.map;
    const startX = qx ? Number(qx) : devMap ? undefined : player.lastPos.x;
    const startY = qy ? Number(qy) : devMap ? undefined : player.lastPos.y;
    this.loadProgress(0.75, "Loading map");
    // A save that points at a map that no longer exists must not leave a grey screen: start where the
    // trainer last healed, and failing that in Pallet Town.
    try { await this.loadMap(startMap, startX, startY); }
    catch (e) {
      console.warn(`[world] map ${startMap} could not be loaded, starting elsewhere`, e);
      try { await this.loadMap(player.lastHeal.map, player.lastHeal.x, player.lastHeal.y); }
      catch { await this.loadMap(1, 22, 25); }
    }
    this.loadProgress(0.95, "Almost there");
    await loadLearnsets(); // downloading since the start (battle.ts); needed from the first battle on
    // The map exists now, so the save-dependent UI can settle and the server can be told where
    // we actually are (we joined with the default position, before the map was known).
    this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
    if (saveIsLoaded()) { this.updateHud(); refreshPartyBar(); this.refreshFollower(true); }
    this.finishLoading();

    // Dev: ?battle=species,level starts a test battle (once connected).
    const bt = q.get("battle");
    if (bt) {
      const [sp, lv, sh] = bt.split(",");
      connected.then(() => this.startEncounter({ species: sp, level: Number(lv) || 5, shiny: sh === "shiny", elite: sh === "elite", rarity: "Common" }));
    }
    // Dev: ?testparty fills the party with a few Pokemon (party bar testing).
    if (q.get("testparty")) {
      for (const [sp, lv] of [["pikachu", 8], ["squirtle", 6], ["pidgey", 4], ["bulbasaur", 7]] as [string, number][]) {
        addToParty({ species: sp, name: sp.charAt(0).toUpperCase() + sp.slice(1), level: lv, exp: expForLevel(lv), hp: maxHpFor(sp, lv), maxHp: maxHpFor(sp, lv), shiny: false, moves: initialMoves(sp, lv) });
      }
      this.updateHud();
    }
    // Dev: ?gym=Leader[&lv=50] starts a gym battle (boost the lead for testing).
    const gym = q.get("gym");
    if (gym) connected.then(() => {
      const boost = Number(q.get("lv"));
      const o = player.party[0];
      if (boost && o) { o.level = boost; o.maxHp = maxHpFor(o.species, boost); o.hp = o.maxHp; }
      this.startGymBattle({ name: gym, npcType: gym, isGymLeader: true, x: this.tileX, y: this.tileY - 1, direction: "down", dialogue: [], defeatDialogue: ["Incredible! You truly earned this."] } as unknown as MapNpc);
    });
  }

  update() {
    this.updateChatBubbles(); // keep chat bubbles above their players (always)
    if (this.loading) return;
    this.npcs?.updateDepths(this.tileY, this.raisedTile); // y-sort NPCs against the player every frame
    this.updatePlayerLevel();             // on a raised walkway the player is drawn over the overhead layer
    this.updateOverheadDepths();          // ...and the overhead map layer, row by row

    // Spectators just watch — pan the camera, no character, no gameplay.
    if (this.spectator) { this.spectatePan(); return; }

    // Keep the default surf mount under the player (incl. mid-tween): face the
    // player's direction and bob while moving, settle to a single frame at rest.
    if (this.surfing) updateSurfSprite(this.surfBase, this.player.x, this.player.y, this.facing, this.moving);

    // Active mount: on land show the LAND mount, while surfing show the SURF
    // mount (two independent slots). Apply equip/terrain changes, tell other
    // players, and keep it under/over the player every frame (incl. mid-tween).
    if (this.mount) {
      // The LAND mount is HIDDEN (and its lift dropped) whenever you're doing something
      // off the mount: mining, fishing, an encounter/battle, an NPC dialogue, or a modal
      // panel (shop / tutor / etc.). It re-appears the instant the interaction ends. Only
      // player.mount is touched — a SURF mount routes via player.surfMount below and stays
      // on — and player.mount is never cleared, so nothing is unequipped and others see
      // us dismounted too.
      const interacting = this.dlgEl.classList.contains("open") || modalOpen();
      const riding = (this.mining || this.fishingSession || this.encountering || interacting) ? null : player.mount;
      const active = (this.surfing ? player.surfMount : riding) ?? null;
      // What other players should render: the themed mount, or the default-surf
      // sentinel when we're surfing the default blob (no themed surf mount).
      const broadcast = this.surfing && !mountDef(player.surfMount) ? DEFAULT_SURF_MOUNT : active;
      if (broadcast !== this.lastMount) {
        this.lastMount = broadcast;
        this.mount.setMount(active); // local themed mount only; default surf uses surfBase
        this.mp?.sendMount(broadcast); // so other players see what we're riding
      }
      // Raise the RIDER by exactly the lift the mount uses, so the pair moves as one
      // and each mount's calibrated seat offset (oy) still lines up.
      const lift = mountLift(this.surfing ? null : riding, this.surfing);
      this.player.setOrigin(0.5, PLAYER_ORIGIN_Y + lift / PLAYER_CELL_H);
      this.follower?.setLift(lift); // keep the trailing Pokémon at the rider's height
      this.mount.update(this.player.x, this.player.y, this.facing, this.moving, this.player.depth, this.pace());
      // Admin oy tuner: show for a LAND mount only (hidden while surfing / surf mounts).
      this.oyTuner?.sync(this.surfing ? undefined : this.mount.activeDef(), this.mount.effectiveOy(), this.mount.effectiveOx());
      // Surf blob only when surfing without a RENDERABLE surf mount (so a surf
      // mount whose art didn't export still leaves you visibly on the water).
      this.surfBase.setVisible(this.surfing && !mountDef(player.surfMount) && !this.map.isUnderwater);
    }
    this.mp?.update(); // keep other players' mounts under/over their sprites

    // Dialogue captures input while open — handled BEFORE the encounter gate so a
    // pre-battle trainer dialogue can still be advanced during the approach lock
    // (encountering=true freezes movement but the battle overlay isn't up yet).
    if (this.dlgEl.classList.contains("open")) {
      if (Phaser.Input.Keyboard.JustDown(this.interactKey)) this.advanceDialogue();
      return;
    }

    // During a wild encounter / trainer approach, the overlay owns the keyboard.
    if (this.encountering) return;
    // While a fishing session is active (casting / waiting / hook bar up), block
    // re-casting and normal movement — but pressing a DIRECTION walks away, cancelling
    // fishing (so you don't have to deliberately miss the minigame to stop).
    if (this.fishing || this.fishingSession || fishingMinigameActive()) {
      const k = this.keys;
      if (k.LEFT.isDown || k.RIGHT.isDown || k.UP.isDown || k.DOWN.isDown ||
          k.A.isDown || k.D.isDown || k.W.isDown || k.S.isDown) {
        cancelFishingMinigame(); // tear down the hook bar if it's up
        this.cancelFishing();    // stop the session, hide rod, reset pose
      }
      return;
    }
    // While auto-mining, block movement; a direction key OR pressing interact again walks
    // away and cancels (no reward — the rock isn't consumed).
    if (this.mining) {
      const k = this.keys;
      if (k.LEFT.isDown || k.RIGHT.isDown || k.UP.isDown || k.DOWN.isDown ||
          k.A.isDown || k.D.isDown || k.W.isDown || k.S.isDown ||
          Phaser.Input.Keyboard.JustDown(this.interactKey)) {
        this.stopMining(true);
      }
      return;
    }

    // Enter focuses the chat input so you can type without clicking it. (When chat is
    // focused the game keyboard is disabled, so this only fires while playing in-world.)
    if (Phaser.Input.Keyboard.JustDown(this.enterKey)) { if (!modalOpen()) focusChat(); return; }

    // Esc closes any open panel or floating window.
    if (Phaser.Input.Keyboard.JustDown(this.escKey) && uiOpen()) { closePanels(); return; }

    // Modal panels (shop / summary / map / …) capture all input. Floating windows
    // (inventory, crafting, Item Box, PC, settings) do NOT — you keep playing with them up.
    if (modalOpen()) return;

    // Open/close party, bag, pokedex, map (these toggle even with the inventory float up).
    if (Phaser.Input.Keyboard.JustDown(this.bagKey)) { toggleInventory(); return; }
    if (Phaser.Input.Keyboard.JustDown(this.dexKey)) { togglePokedex(); return; }
    if (Phaser.Input.Keyboard.JustDown(this.mapKey)) { showMap(); return; }
    if (Phaser.Input.Keyboard.JustDown(this.clanKey)) { showClan(); return; }
    // B: ride a random owned land mount, or dismount if already riding (land only — not while surfing).
    if (Phaser.Input.Keyboard.JustDown(this.mountKey)) { if (!this.surfing) toggleRandomMount(); return; }

    if (this.moving) return;

    // Fish with the rod (facing water, or while surfing).
    if (Phaser.Input.Keyboard.JustDown(this.fishKey)) { this.fish(); return; }

    // Talk to the NPC / interact with the object we're facing.
    if (Phaser.Input.Keyboard.JustDown(this.interactKey)) {
      const [dx, dy] = DELTA[this.facing];
      const fx = this.tileX + dx, fy = this.tileY + dy;
      // A minable rock in front of us (Space to mine) — rocks sit on wall tiles.
      const rock = this.rocks.get(`${fx},${fy}`);
      if (rock) { this.mine(rock); return; }
      // A shop clerk stands BEHIND a counter, so the tile you face is the counter, not her — you
      // must be able to talk THROUGH it. The Poké Mart already works this way (its counter is a
      // `shops` tile), but the PP Exchanger's counter in Silph Co F1 is just scenery: she was
      // sealed behind it with no way in, and no amount of standing at the counter did anything.
      // So: if the tile ahead is solid and a token-shop NPC stands directly beyond it, serve the
      // player across the counter.
      const overCounter = !this.npcs.at(fx, fy) && this.npcs.at(fx + dx, fy + dy);
      const counterNpc = overCounter && (tokenShopFor(overCounter as any, this.map.name) || clanNpc(overCounter as any, this.map.name)) ? overCounter : null;
      const npc = this.npcs.at(fx, fy) ?? counterNpc;
      if (npc) {
        // Gym leaders battle (once); shopkeepers open the Mart; Nurses heal; else talk.
        // E4/Champion NPCs are `isTrainer` in the map data → also match them by GYMS name.
        // ★ The Battle Tower's trainer, standing in the middle of the room. You walk up to him and
        // talk to him — opening the door does not start a fight.
        if (this.isBattleRoom && isTowerTrainer(npc)) {
          this.npcs.face(npc, OPPOSITE[this.facing]);
          void this.runBattleTower();
          return;
        }
        const boss = storyBossFor(npc, this.map.name);
        if (boss) {
          // ⚠ A story boss is a ONCE-ONLY fight. Both Giovannis get that for free from the map
          // data — their NPCs carry a presence condition ("NOT beatGiovanni" / "NOT HasItem Silph
          // Scope"), so a beaten Giovanni simply stops being spawned. FROSTY HAS NO SUCH CONDITION
          // (`conditions: []`), so without this he would still be standing in the workshop after
          // he melted, ready to be fought again — and he pays a champion's prize money, which
          // would make him an infinite ₽12,000 farm. Once his flag is set, he only talks.
          if (boss.flag && hasFlag(boss.flag)) this.openDialogue(npc);
          else this.tryStoryBoss(npc, boss); // plot fight — own team, no badge gate
        } else if (isLeaderNpc(npc, this.map.name)) {
          this.tryLeaderBattle(npc); // gym (win=permanent / loss=15m) or Elite Four (30m)
        } else if (isBattleTrainer(npc, this.map.name) && (hasTrainerArea(this.mapNum, this.map.region) || this.mapIsGym)) {
          this.tryRouteTrainer(npc); // route trainer OR gym-interior trainer → battle, 24h rematch
        } else if ((npc as any).customFunction === "npcPokemonLabScientist") {
          // Fossils Expert (Cinnabar Lab): revive a fossil from 100 of its shard.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          this.dialogueThen(npc.name || "Fossils Expert", npc.dialogue?.length ? npc.dialogue : ["..."], () => showFossilRevival());
        } else if ((npc as any).customFunction === "npcMiningVendor") {
          // Mining Vendor (original game NPC): greet, then open the sell-your-gemstones shop.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          this.dialogueThen(npc.name || "Mining Vendor", npc.dialogue?.length ? npc.dialogue : ["..."], () => showMiningVendor());
        } else if (isPillarNpc((npc as any).customFunction)) {
          // Cynthia at the top of Spear Pillar. Her customFunction was never implemented, so the
          // pillar was a dead end and the four worlds behind her — Time, Space, Distortion,
          // Purified — were unreachable, along with Dialga, Palkia, Giratina and Arceus.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          this.dialogueThen(npc.name || "Cynthia", npc.dialogue?.length ? npc.dialogue : ["The pillar answers to those who carry its keys..."],
            () => showSpearPillar((w) => {
              addSystemLine([{ t: `You stepped through into ${w.label}.`, c: "purple" }], "system");
              this.doWarp({ x: 0, y: 0, targetMap: w.map, tarX: w.arrive[0], tarY: w.arrive[1], conditions: [] } as unknown as MapExit);
            }));
        } else if (isPillarReturnNpc((npc as any).customFunction)) {
          // The Cynthia INSIDE a world — a way home that doesn't need you to find the exit tile.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          this.dialogueThen(npc.name || "Cynthia", npc.dialogue?.length ? npc.dialogue : ["Shall I return you to the pillar?"],
            () => this.doWarp({ x: 0, y: 0, targetMap: PILLAR_RETURN.map, tarX: PILLAR_RETURN.arrive[0], tarY: PILLAR_RETURN.arrive[1], conditions: [] } as unknown as MapExit));
        } else if (isEventSailorNpc((npc as any).customFunction) && eventSailorRole(this.map.name)) {
          // ★ The EVENT SAILOR — the most common customFunction in the game (29 NPCs) and, until
          // now, the only one that did nothing at all. He is a two-way boat: on a seasonal isle he
          // rows you out to the instanced worlds, and inside one he is the ONLY way back (those
          // maps have `exits: []`). See eventmaps.ts for how the map data spells that out.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const role = eventSailorRole(this.map.name)!;
          if (role.kind === "mainland") {
            // The Vermilion Pokecenter berth — the mainland end of the seasonal boat, and the one
            // NPC here the original never had (all 29 of its sailors stand on maps you could not
            // reach, so there was no door from the mainland at all).
            // As in the original: one line, then "Would you like to go to the Event?" (free). With
            // two isles open (Easter, Summer) the choice of isle follows the yes.
            const goTo = (isle: { label: string; map: string; arrive: [number, number] }) => {
              addSystemLine([{ t: `You went to ${isle.label}.`, c: "green" }], "system");
              this.doWarp({ x: 0, y: 0, targetMap: isle.map, tarX: isle.arrive[0], tarY: isle.arrive[1], conditions: [] } as unknown as MapExit);
            };
            this.dialogueThen(npc.name || "Sailor", npc.dialogue?.length ? npc.dialogue : ["Care for a crossing?"], () => {
              const isles = openIsles();
              if (!isles.length) return showToast("There is no event running right now.", 1800);
              confirmDialog("Would you like to go to the Event?", () => (isles.length === 1 ? goTo(isles[0]) : showEventIsles(goTo)), { yes: "Confirm", no: "Cancel" });
            });
          } else if (role.kind === "world") {
            // Inside a world. Never refuses — even out of season, or he'd seal the player in.
            const back = eventReturnPoint(role.world);
            this.dialogueThen(npc.name || "Sailor", npc.dialogue?.length ? npc.dialogue : ["Leaving so soon?"], () =>
              showEventExit(role.world, () => {
                addSystemLine([{ t: `You sailed back from ${role.world.label}.`, c: "green" }], "system");
                this.doWarp({ x: 0, y: 0, targetMap: back.map, tarX: back.x, tarY: back.y, conditions: [] } as unknown as MapExit);
              }));
          } else {
            // On an isle. The isle sailors have `dialogue: [""]` in the map data — an NPC with
            // nothing to say is one whose whole job is the menu — so go straight to it.
            const spiel = npc.dialogue?.filter((d) => d.trim()) ?? [];
            // ★ THE WITCH wears two hats. She is an `npcEventSailor` — so she is the boat home —
            // but every word she says is about her exchange ("bring enough of these to me and I'll
            // exchange them for some rewards"). The original clearly branched inside its sailor
            // handler; so do we. She gets a Trade row; the Delibirds and the ordinary sailors don't.
            const trade = isWitchTrader(this.map.name, npc.name)
              ? { label: "The Witch's Exchange", blurb: "Trade the Brains her Pokémon drop.",
                  onTrade: () => showTokenShop(WITCH_SHOP) }
              // The Summer Sailor: "Water Balloons ... buy from the sailor NPC", for Seashells.
              : role.season === "summer"
              ? { label: "The Summer Sailor's Shop", blurb: "Trade the Seashells the Pokémon here drop.",
                  onTrade: () => showTokenShop("summerShop") }
              : undefined;
            const openSailor = () => showEventSailor(role.season,
              (w) => {
                setEventReturn(this.map.name, this.tileX, this.tileY); // ← the way home, written BEFORE we go
                saveNow();
                addSystemLine([{ t: `You rowed out to ${w.label}.`, c: "purple" }], "system");
                this.doWarp({ x: 0, y: 0, targetMap: w.map, tarX: w.arrive[0], tarY: w.arrive[1], conditions: [] } as unknown as MapExit);
              },
              () => {
                // Home. Free, and never refused even once the season has ended — the isles have no
                // exits either, so a straggler still has to be able to leave.
                const home = mainlandReturn();
                addSystemLine([{ t: "You sailed back to Vermilion.", c: "green" }], "system");
                this.doWarp({ x: 0, y: 0, targetMap: home.map, tarX: home.x, tarY: home.y, conditions: [] } as unknown as MapExit);
              },
              trade);
            if (spiel.length) this.dialogueThen(npc.name || "Sailor", spiel, openSailor);
            else openSailor();
          }
        } else if (isFerryNpc((npc as any).customFunction)) {
          // Sailor (Ferry Service): the boats are the ONLY link between the game's separate
          // landmasses — Sinnoh, Unova and the Sevii Islands cannot be walked to. Honors the
          // sailor's own map-data conditions (only Vermilion's has one: the Volcano Badge).
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const fn = (npc as any).customFunction as string;
          const spiel = npc.dialogue?.length ? npc.dialogue : ["Hello there."];
          const openFerry = () => showFerry(this.map.name, fn, (port) => this.sailTo(port));
          if (!ferryOpen((npc as any).conditions)) {
            this.dialogueThen(npc.name || "Sailor", spiel, () =>
              addSystemLine([{ t: "The Sailor will not take you aboard yet.", c: "gray" }], "system"));
          } else if (FERRY_NO_SPIEL.has(fn)) {
            openFerry(); // straight to the timetable — see FERRY_NO_SPIEL
          } else {
            this.dialogueThen(npc.name || "Sailor", spiel, openFerry);
          }
        } else if (isChristmasTrader((npc as any).customFunction)) {
          // ★ SANTA. His dialogue has always been written for AFTER the rescue ("Thank you for
          // saving me!... as a reward you can have a look at my Christmas Shop"), and the Frozen
          // Workshop has always carried the FrostyGym gate — but Frosty could not be fought and
          // nothing read the flag, so the shop was unreachable for the life of the game. Now the
          // gate is real: beat Frosty and Santa says his piece and opens the shop.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          // Christmas Town's own Santa (in front of the stairs) trades with everyone; only the one in
          // his workshop waits for Frosty to be beaten (owner, 2026-12-14).
          if (!hasFlag(FROSTY_FLAG) && this.map.name !== "Christmas Town") {
            this.dialogueThen(npc.name || "Santa", [
              "Ho ho... ho. I'm afraid I'm in no state for visitors.",
              "Frosty has taken my workshop, and he isn't letting me back in.",
              "Deal with him for me, would you? Then we'll talk presents.",
            ], () => {});
          } else {
            this.dialogueThen(npc.name || "Santa", npcLines(npc, ["Ho ho ho!"]),
              () => showTokenShop(CHRISTMAS_SHOP));
          }
        } else if (clanNpc(npc as any, this.map.name)) {
          // The clan halls' staff (client clan.ts). Their map lines are placeholders ("You
          // shouldn't be seeing this."), so they get real ones.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const what = clanNpc(npc as any, this.map.name)!;
          if (what === "desk") this.dialogueThen("Clan Assistant", ["Welcome to the Clan Registration Center.", "Would you like to found a clan of your own?"], () => showClanCreate());
          else if (what === "war") this.dialogueThen("Clan War Assistant", ["Clan Wars are fought every Saturday and Sunday.", "Under Used at 17:00 UTC, Over Used at 17:50 UTC.", "A clan's Leader, Generals and Warriors can join from here."], () => showClanWar());
          else this.dialogueThen(npc.name || "Move Tutor", [what === "npcClanWarEggMoveTutor" ? "I teach egg moves, for an Egg Move Ticket." : "I teach tutor moves, for a Tutor Move Ticket.", "The Prize Exchanger has tickets for Clan War Tokens."], () => runMoveTutor(what));
        } else if (tokenShopFor(npc as any, this.map.name)) {
          // Token-shop NPC (Shiny Merchant / Elite Shop / PP Exchanger): greet, then open their
          // shop. They sell for a currency that isn't ₽, so they go through showTokenShop.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const shopId = tokenShopFor(npc as any, this.map.name)!;
          const spiel = npcLines(npc, TOKEN_SHOP_GREETING[shopId] ?? ["..."]);
          this.dialogueThen(npc.name || npc.npcType, spiel, () => showTokenShop(shopId));
        } else if (isMoveTutorNpc((npc as any).customFunction)) {
          // Move Tutor NPCs (Egg/Tutor/Event/Transfer/Pre-Evo/Relearner): say their
          // spiel, then open the move-teaching UI for the chosen Pokémon.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const fn = (npc as any).customFunction as string;
          this.dialogueThen(npc.name || npc.npcType, npc.dialogue?.length ? npc.dialogue : ["..."], () => runMoveTutor(fn));
        } else if (GIFT_NPCS[(npc as any).customFunction]) {
          // Story gift NPC: say their line, then hand over the HM / key item (once).
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const fn = (npc as any).customFunction as string;
          const item = GIFT_NPCS[fn];
          this.dialogueThen(npc.name || npc.npcType, npc.dialogue?.length ? npc.dialogue : ["..."], async () => {
            if ((player.bag[item] ?? 0) > 0) { addSystemLine([{ t: `You already have the ${item}.`, c: "gray" }], "system"); return; }
            const need = GIFT_MIN_CAUGHT[fn] ?? 0;
            if (player.caught.size < need) { addSystemLine([{ t: `Catch ${need} different species first (you have ${player.caught.size}), then come back for the ${item}.`, c: "gray" }], "system"); return; }
            // The server hands it over (server/src/gifts.ts) and has put it in the stored bag; this mirrors it.
            const r = await this.mp.gift(fn);
            if (!r.item) { showToast(r.error ?? "You couldn't receive that right now.", 2400); return; }
            addItem(r.item, 1);
            addSystemLine([{ t: `You received ${r.item}!`, c: "gold" }], "system");
          });
        } else if ((npc as any).customFunction === FISH_CONTEST_NPC) {
          // The Fisherman in every Pokémon Center: the way to the Fishing Contest while one runs.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const c = contestNow();
          if (!contestRunning()) {
            const last = c.last?.top?.[0];
            this.startDialogue(npc.name || "Fisherman", [
              "I run the Fishing Contest at Angler's Lake. Once a day, for one hour, whoever lands the RAREST Pokémon wins a $50 Collector Crypt pack!",
              last ? `Last time ${last.name} won with a ${catchText(last)}.` : "There's no contest right now. You'll hear the call when the next one starts.",
              ...(last ? ["There's no contest right now. You'll hear the call when the next one starts."] : []),
            ]);
          } else {
            const prizes = prizesLine();
            this.dialogueThen(npc.name || "Fisherman", [
              `The Fishing Contest is on! Whoever catches the rarest Pokémon at Angler's Lake wins.`,
              `They say ${legendName()} has been seen in the water today…`,
              `The winner gets ${prizes}. One winner only!`,
            ], () => {
              confirmDialog("Go to Angler's Lake for the Fishing Contest?", () => {
                setEventReturn(this.map.name, this.tileX, this.tileY); // the Contest Judge brings you back here
                this.rememberPosition();
                addSystemLine([{ t: "You travelled to Angler's Lake. Cast your rod from the shore or a pier!", c: "green" }], "system");
                this.doWarp({ x: 0, y: 0, targetMap: FISH_CONTEST_MAP, tarX: FISH_CONTEST_ARRIVE[0], tarY: FISH_CONTEST_ARRIVE[1], conditions: [] } as unknown as MapExit);
              }, { yes: "Let's go", no: "Not now" });
            });
          }
        } else if ((npc as any).customFunction === FISH_CONTEST_RETURN_NPC) {
          // The Contest Judge at the lake: the standings, your own best catch, and the way back.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          void this.mp.contestMine().then((mine) => {
            const c = contestNow();
            const lines: string[] = [];
            if (contestRunning()) {
              lines.push(`The contest has ${timeLeft()} left. The catch with the longest odds wins, and a Shiny is 1,024 times rarer. If two are equal, the first one caught wins.`);
              lines.push(c.top.length ? `Standings: ${c.top.slice(0, 3).map((e, i) => `#${i + 1} ${e.name}, ${catchText(e)}`).join(" · ")}` : "Nobody has landed a catch yet. The lead is yours for the taking!");
              lines.push(mine ? `Your best: ${catchText(mine)}. You are #${mine.place} of ${c.entrants}.` : "You haven't caught anything yet. A Pokémon only counts once it's caught!");
            } else {
              const last = c.last?.top ?? [];
              lines.push(last.length ? `The contest is over. ${last.map((e, i) => `#${i + 1} ${e.name}, ${catchText(e)}`).join(" · ")}` : "There's no contest right now, so nothing is biting.");
            }
            this.dialogueThen(npc.name || "Contest Judge", lines, () => {
              confirmDialog("Head back to where you came from?", () => this.leaveContestLake(), { yes: "Go back", no: "Stay" });
            });
          });
        } else if (isLiftNpc((npc as any).customFunction)) {
          // The Mt Chimney lift. Both attendants asked "would you like to go up?" and neither
          // could take you anywhere. No fare is ever mentioned, so the ride is free.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const lift = liftFrom(this.map.name);
          this.dialogueThen(npc.name || "Lift Service", npc.dialogue?.length ? npc.dialogue : ["Going up?"], () => {
            if (!lift) return;
            confirmDialog(`Take the lift to ${lift.to}?`, () => {
              addSystemLine([{ t: `You took the lift to ${lift.to}.`, c: "green" }], "system");
              this.doWarp({ x: 0, y: 0, targetMap: lift.to, tarX: lift.arrive[0], tarY: lift.arrive[1], conditions: [] } as unknown as MapExit);
            });
          });
        } else if (isUndergroundNpc((npc as any).customFunction)) {
          // The Underground Man. The five Sinnoh Underground maps have NO exits to the surface —
          // these ten men are the only way in AND the only way out, and the original kept a
          // ShowUndergroundChoices() for them. A menu, not a staircase: the sections are islands,
          // so a one-way stair down would seal a player in.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          this.dialogueThen(npc.name || "Underground Man", npc.dialogue?.length ? npc.dialogue : ["Hello there."], () =>
            showUnderground(this.map.name, (stop) => {
              addSystemLine([{ t: stop.below ? `You dug down to the ${stop.label}.` : `You surfaced at ${stop.label}.`, c: "green" }], "system");
              this.doWarp({ x: 0, y: 0, targetMap: stop.map, tarX: stop.arrive[0], tarY: stop.arrive[1], conditions: [] } as unknown as MapExit);
            }));
        } else if (questFor((npc as any).customFunction)) {
          // ★ THE QUEST NPCs. Four NPCs carry `questId` + `npcQuest<N>` and the original's quest
          // logic lived on its server, which is gone — so they stood there with a story and no
          // way to act on it (Milo had nothing to say at all). See quests.ts for the four.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          this.talkQuest(npc, questFor((npc as any).customFunction)!);
        } else if (toolVendor((npc as any).customFunction)) {
          // Fishing Guru / Mining Guru: they name a price in their own dialogue, and until now
          // nothing happened when you agreed. Every rod and pickaxe past the starter pair was
          // unbuyable — and so were the Steel/Master tiers crafted from them.
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const v = toolVendor((npc as any).customFunction)!;
          const owned = (player.bag[v.item] ?? 0) > 0;
          this.dialogueThen(npc.name || npc.npcType, npc.dialogue?.length ? npc.dialogue : ["..."], async () => {
            if (owned) { addSystemLine([{ t: `You already have the ${v.item}.`, c: "gray" }], "system"); return; }
            if (!v.price) { // a gift, not a sale — the Old Pickaxe's guru never names a price
              // The server hands it over (server/src/gifts.ts); this mirrors it.
              const r = await this.mp.gift((npc as any).customFunction);
              if (!r.item) { showToast(r.error ?? "You couldn't receive that right now.", 2400); return; }
              addItem(r.item, 1);
              addSystemLine([{ t: `You received the ${r.item}!`, c: "gold" }], "system");
              scheduleSave();
              return;
            }
            if (player.money < v.price) { addSystemLine([{ t: `The ${v.item} costs ₽${v.price.toLocaleString()} — you can't afford it yet.`, c: "gray" }], "system"); return; }
            confirmDialog(`Buy the ${v.item} for ₽${v.price.toLocaleString()}?`, async () => {
              // Server-authoritative: it owns the price and the balance, and pushes the real
              // total back. The client never charges anyone.
              const got = await buyItem(v.item, v.price);
              if (!got) { showToast("You can't buy that right now.", 2000); return; }
              addSystemLine([{ t: `You bought the ${v.item}!`, c: "gold" }], "system");
              if (v.kind === "bike") return; // no level to meet — you just ride it
              const need = v.kind === "rod" ? ROD_BY_NAME[v.item]?.reqLevel : PICK_BY_NAME[v.item]?.reqLevel;
              const have = v.kind === "rod" ? fishingLevel() : miningLevel();
              // Sold to anyone, but it only WORKS at its level — say so now rather than let a
              // player wonder why their shiny new rod refuses to be selected.
              if (need && have < need)
                addSystemLine([{ t: `You'll need ${v.kind === "rod" ? "Fishing" : "Mining"} Lv${need} to use it (you're Lv${have}).`, c: "gray" }], "system");
            });
          });
        } else if (SAFARI_NPCS[(npc as any).customFunction]) {
          // Safari Zone entrance: greet, then offer a 24-hour pass for ₽500 (or show time left).
          this.npcs.face(npc, OPPOSITE[this.facing]);
          const s = SAFARI_NPCS[(npc as any).customFunction];
          const left = safariHoursLeft(s.region);
          this.dialogueThen(npc.name || npc.npcType, npc.dialogue?.length ? npc.dialogue : ["Welcome to the Safari Zone!"], () => {
            if (left > 0) { addSystemLine([{ t: `Your ${s.label} pass is still valid for about ${left} more hour${left === 1 ? "" : "s"}.`, c: "green" }], "system"); return; }
            confirmDialog(`Buy a ${s.label} pass for 24 hours? It costs ₽${(SAFARI_PRICES[s.region] ?? 0).toLocaleString()}.`, async () => {
              // Server-authoritative: the server validates money, charges, and sets the
              // (server-owned) 24h expiry. onEcon applies the returned pass locally.
              const res = await this.mp.buySafari(s.region);
              if (res?.error) { showToast(res.error, 2400); return; }
              if (res?.safari) addSystemLine([{ t: `You bought a ${s.label} pass! Access is granted for the next 24 hours.`, c: "gold" }], "system");
            });
          });
        } else if ((npc as any).customFunction === "alteringCaveTicket") {
          // ★ THE ALTERING CAVE'S TICKET SELLER. He has always ended with "I can let you in, if you
          // want to PURCHASE a ticket" — and we let you in for FREE, permanently, just for talking
          // to him. He sells one now: ₽400,000. Buying only puts it in your bag; USING it from the
          // bag is what starts the 24 hours (which is what he means by a ticket).
          this.npcs.face(npc, OPPOSITE[this.facing]);
          this.dialogueThen(npc.name || npc.npcType, npcLines(npc, ["Care to buy a ticket?"]), () => {
            const left = alteringHoursLeft();
            if (left > 0) { addSystemLine([{ t: `Your Altering Cave pass is still good for about ${left} more hour${left === 1 ? "" : "s"}.`, c: "green" }], "system"); return; }
            if ((player.bag[ALTERING_TICKET] ?? 0) > 0) { addSystemLine([{ t: `You already have an ${ALTERING_TICKET} — use it from your bag to start your 24 hours.`, c: "gray" }], "system"); return; }
            confirmDialog(`Buy an ${ALTERING_TICKET} for ₽${ALTERING_PRICE.toLocaleString()}? It grants ${ALTERING_HOURS} hours inside, once you use it.`, async () => {
              const res = await this.mp.buy(ALTERING_TICKET); // the SERVER owns money and validates the price
              if (res?.error) { showToast(res.error, 2400); return; }
              addItem(ALTERING_TICKET, 1);
              addSystemLine([{ t: `You bought an ${ALTERING_TICKET}! Use it from your bag to open the cave for ${ALTERING_HOURS} hours.`, c: "gold" }], "system");
            });
          });
        } else if (!npc.isTrainer && /shopkeeper|mart|clerk|cashier/i.test(npc.npcType)) {
          // Only a NON-trainer shopkeeper opens a Mart (a trainer with a shop sprite is
          // handled as a battler above; this guard covers maps that aren't trainer areas).
          this.npcs.face(npc, OPPOSITE[this.facing]);
          showMartVendor(martShopId(this.map.name)); // Vendor Items (the per-map ₽ stock) or Global Marketplace
        } else if (/nurse/i.test(npc.npcType)) {
          this.npcs.face(npc, OPPOSITE[this.facing]);
          healParty();
          if (!seasonOfMap(this.map.name)) setHeal(this.mapNum, this.tileX, this.tileY); // an event Nurse never becomes your respawn: the event closes
          showToast("We've restored your Pokémon to full health! See you again!", 2400);
          // ★ The event maps had no Pokémon Center at all (the original's neither: no Nurse, PC or
          // Mart on any of them). Each event's hub now has a Nurse (Santa's Workshop, Fright Town,
          // Easter Meadow, Mystical Forest 1, Summer Island 1, Blazing Tropics) — and there being no
          // PC machine drawn in those maps, she keeps the boxes too (the owner's call 2026-12-13).
          if (seasonOfMap(this.map.name)) { refreshPartyBar(); showStorage(); }
        } else {
          // Hearing Professor Oak's intro unlocks the starter pedestal.
          if (/oak/i.test(npc.npcType) && !player.hasStarter) this.talkedToOak = true;
          this.openDialogue(npc);
        }
        return;
      }
      // A Treasure Chest: face it (or stand on it) and use it. The server opens it, for one player.
      const chestKey = this.treasureChests.has(`${fx},${fy}`) ? `${fx},${fy}` : this.treasureChests.has(`${this.tileX},${this.tileY}`) ? `${this.tileX},${this.tileY}` : null;
      if (chestKey) {
        if (this.treasureChests.get(chestKey)!.until <= Date.now()) this.removeChest(chestKey);
        else {
          if (!hasKeyItem(player.bag, CHEST_KEY)) { showToast("You need a Treasure Key to open this chest.", 2200); return; }
          if (!this.openingChest) {
            this.openingChest = true;
            this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false); // so the server knows we are beside it
            const [cx, cy] = chestKey.split(",").map(Number);
            this.mp?.openChest(cx, cy);
            this.time.delayedCall(4000, () => { this.openingChest = false; });
          }
          return;
        }
      }
      // Portable PC (temporary shared station): face it (or stand on it) → heal party + storage.
      const pcKey = this.portablePCs.has(`${fx},${fy}`) ? `${fx},${fy}` : this.portablePCs.has(`${this.tileX},${this.tileY}`) ? `${this.tileX},${this.tileY}` : null;
      if (pcKey) {
        if ((this.portablePCs.get(pcKey)!.until) <= Date.now()) { this.removePortablePC(pcKey); }
        else { healParty(); refreshPartyBar(); addSystemLine([{ t: "The Portable PC restored your Pokémon to full health.", c: "green" }], "system"); showStorage(); return; }
      }
      // The Altars of PokePlay: the shrine is drawn into the map, and its offering box is the
      // tile you face. Not an NPC — you give to the altar itself.
      if (isAltarTile(this.map.name, fx, fy)) {
        showAltar((kind, amount) => this.mp?.colyseusRoom?.send("altar:donate", { kind, amount }));
        return;
      }
      // Casino slot machine: facing a `casinos` tile opens the Game Corner slot UI.
      if ((this.map as any).casinos?.some((c: any) => c.x === fx && c.y === fy)) {
        openSlotMachine({ spinSlots: (b: number) => this.mp.spinSlots(b) });
        return;
      }
      // PC (Pokémon Center storage): interacting with a `pcs` tile opens the box UI.
      if ((this.map as any).pcs?.some((p: any) => p.x === fx && p.y === fy && conditionsMet(p.conditions))) {
        showStorage();
        return;
      }
      // Poké Mart counter: facing a `shops` tile opens the map's ₽ shop (the clerk stands
      // behind the counter, so you interact with the counter tile, not the NPC's tile).
      if ((this.map as any).shops?.some((s: any) => s.x === fx && s.y === fy && conditionsMet(s.conditions))) {
        showMartVendor(martShopId(this.map.name));
        return;
      }
      // Signs: clan Move/Egg tutors are signs with a customFunction; others just read.
      const sign = (this.map as any).signs?.find((s: any) => s.x === fx && s.y === fy && conditionsMet(s.conditions));
      if (sign) {
        const lines = ((sign.messages?.length ? sign.messages : [sign.message]) as string[]).filter(Boolean);
        const show = lines.length ? lines : ["..."];
        if (sign.customFunction === "npcPrizeShop") this.dialogueThen(sign.title || "Prize Seller", show, () => openPrizeShop());
        else if (isMoveTutorNpc(sign.customFunction)) this.dialogueThen(sign.title || "", show, () => runMoveTutor(sign.customFunction));
        else this.startDialogue(sign.title || "", show);
        return;
      }
      // The Poké Ball pedestal in Oak's Lab → choose your starter.
      if (this.mapNum === OAK_LAB_MAP && STARTER_PEDESTAL.has(`${fx},${fy}`)) {
        this.tryStarter();
        return;
      }
      // Deoxys form-meteorite (Route 3): facing a rock → swap the Deoxys lead's Forme.
      const drock = DEOXYS_ROCKS[this.map.name]?.find((r) => r.x === fx && r.y === fy);
      if (drock) { this.changeDeoxysForm(drock.form); return; }
      // Cut: facing a tree obstacle → cut it down if you own HM Cut.
      if (isTree(this.tileValue(fx, fy)) && !this.cutTrees.has(`${fx},${fy}`)) {
        if (hasCutHM()) this.cutTree(fx, fy);
        else showToast("A thin tree blocks the way. You'll need HM Cut.", 1800);
        return;
      }
      // Route 12 Snorlax: only reachable while it still blocks (no Poké Flute yet).
      if (isSnorlax(this.tileValue(fx, fy)) && !hasPokeFlute()) {
        this.startDialogue("", ["A SNORLAX is blocking the way!", "It's fast asleep — maybe the right music would wake it."]);
        return;
      }
      // Dive: submerge from a Diveable tile on the surface, or surface from
      // anywhere on an underwater map (those maps have no Diveable tiles — only a
      // diveMap pointing back). Both require HM Dive.
      if (this.map.diveMap && (this.map.isUnderwater || isDiveable(this.tileValue(this.tileX, this.tileY)))) {
        if (hasDiveHM()) { this.dive(); } else { showToast("Something seems to be underwater. You'll need HM Dive.", 1800); }
        return;
      }
      // Surf: facing water with HM Surf → step onto the water and start surfing
      // (just like the original — you can't walk onto water, you surf onto it).
      if (!this.surfing && isWater(this.tileValue(fx, fy)) && !(this.npcs?.blocks(fx, fy))) {
        if (hasSurfHM()) {
          this.surfing = true; // so the move onto the water tile is allowed
          this.tryMove(this.facing);
          showToast("Let's surf!", 1200);
        } else {
          // Don't fail silently — tell the player why nothing happens.
          showToast("The water is deep. You'll need HM Surf to cross.", 1800);
        }
        return;
      }
    }

    this.movementInput();
  }

  /** Read the held direction and step. Called from update(), and again the instant a
   *  step lands (see continueWalk) so a held key never loses a frame. */
  private movementInput() {
    let dir: Direction | null = null;
    const k = this.keys;
    if (k.LEFT.isDown || k.A.isDown) dir = "left";
    else if (k.RIGHT.isDown || k.D.isDown) dir = "right";
    else if (k.UP.isDown || k.W.isDown) dir = "up";
    else if (k.DOWN.isDown || k.S.isDown) dir = "down";
    if (dir) {
      // Step immediately in every direction (no turn-in-place hold). Facing still
      // works: walls, NPCs and water are blocked, and bump() turns you to face them.
      this.tryMove(dir);
    } else {
      this.animatePlayer(this.facing, false);
      this.follower?.rest();
    }
  }

  // --- dialogue ---------------------------------------------------------

  private openDialogue(npc: MapNpc) {
    this.npcs.face(npc, OPPOSITE[this.facing]); // NPC turns to face the player
    // A Guard holding a closed region shut has something else to say to a Champion — the flag that
    // should have sent him home is set, and he is standing there anyway. He owes an explanation.
    const guard = regionGuardAt(this.map.name, npc.x, npc.y);
    // npcLines strips blank lines: 93 NPCs in the map data carry `dialogue: [""]`, which has
    // length 1 and therefore sails past any `length ? … : fallback` check, leaving the player
    // staring at an empty dialogue box.
    const lines = guard && regionClosed(guard.region)
      ? guardDialogue(guard, npc.dialogue)
      : npcLines(npc, ["..."]);
    this.startDialogue(npc.name || npc.npcType, lines);
  }

  /** Show a dialogue box (NPC or system message). `name` "" hides the name bar.
   *  Substitutes the original `+_root.username+` token with the player's name. */
  /** Show dialogue, then run `onEnd` once the player reads through it all. */
  private dialogueThen(name: string, lines: string[], onEnd: () => void) {
    this.startDialogue(name, lines);
    this.dlgOnEnd = onEnd; // set AFTER startDialogue (which clears it)
  }

  /** Await a dialogue box: resolves once the player reads through every line. */
  private dialogueAsync(name: string, lines: string[]): Promise<void> {
    return new Promise((resolve) => this.dialogueThen(name, lines, resolve));
  }

  /** Scene-clock delay (cleaner than setTimeout — paused with the scene). */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => this.time.delayedCall(ms, resolve));
  }

  private startDialogue(name: string, lines: string[]) {
    this.dlgOnEnd = null;
    this.player.play(this.anim("idle", this.facing), true);
    this.dlgLines = (lines.length ? lines : ["..."]).map((l) =>
      l.replace(/\+_root\.username\+/g, player.name || this.myName));
    this.dlgIndex = 0;
    this.dlgNameEl.textContent = name;
    (this.dlgNameEl as HTMLElement).style.display = name ? "" : "none";
    this.dlgTextEl.textContent = this.dlgLines[0];
    this.dlgEl.classList.add("open");
  }

  private advanceDialogue() {
    this.dlgIndex++;
    if (this.dlgIndex >= this.dlgLines.length) {
      this.dlgEl.classList.remove("open");
      const cb = this.dlgOnEnd; this.dlgOnEnd = null; if (cb) cb(); // e.g. open the move tutor
      return;
    }
    this.dlgTextEl.textContent = this.dlgLines[this.dlgIndex];
  }

  /** Show a tile's map message whose conditions hold (e.g. the "It's dangerous
   *  outside of Pallet Town…" warning, or a locked gym door). */
  private showBlockedMessage(x: number, y: number) {
    const msgs = (this.map as any).messages as
      | { x: number; y: number; message: string; conditions?: any[] }[]
      | undefined;
    const m = msgs?.find((mm) => mm.x === x && mm.y === y && conditionsMet(mm.conditions));
    if (m) { this.startDialogue("", [m.message]); return; }
    // No authored message for this tile: derive one from the gated exit's own unmet
    // requirement. Otherwise every gate falls back to the starter line, which is wrong
    // for e.g. Pewter's exit (needs the Boulder Badge, not a Pokémon).
    const exit = this.exitAt(x, y);
    const dex = exit ? this.dexShort(exit) : 0;
    if (doorHeldShut(this.map.name, (exit as any)?.targetMap)) return this.startDialogue("", ["The way ahead isn't open to trainers yet."]);
    this.startDialogue("", [dex ? `Only trainers who have caught ${dex} kinds of Pokémon may enter. You have caught ${player.caught.size}.` : this.blockedReason((exit as any)?.conditions)]);
  }

  /** A sensible "you can't pass yet" line for an exit, based on WHY it's locked
   *  (its first unmet condition). Falls back to the starter-gate line. */
  private blockedReason(conditions?: any[]): string {
    const unmet = (conditions ?? []).find((c) => !conditionsMet([c]));
    switch (unmet?.type) {
      case 1: // ReceivedStarter
        return "It's too dangerous to leave without a Pokémon.";
      case 2: // BadgeAcquired — param1 already reads like "Boulder Badge". Don't say
              // "the Gym here": most badge gates are on routes, far from that badge's Gym.
        return `You need the ${unmet.param1} to pass. Come back once you've earned it at the Gym.`;
      case 3: { // BadgeCountMinimum
        const n = parseInt(String(unmet.param1 ?? ""), 10) || 0;
        return `You need at least ${n} Gym Badge${n === 1 ? "" : "s"} before you can pass.`;
      }
      case 4: // HasItem — e.g. the Rocket Hideout lift needs the Lift Key
        return unmet.param1 === "Lift Key"
          ? "The lift won't move. It looks like it needs a special key to operate."
          : `You need the ${unmet.param1} to pass.`;
      // The region gates. A region opens once the PREVIOUS region's Elite Four is beaten — the
      // rule the game already sets at the Pokémon League Reception Gate (Route 26 wants the
      // Kanto Elite Four beaten, Route 28 the Johto one). The ferry enforces the same rule on
      // its destinations (see ferry.ts), since it is the only way into Sinnoh and Unova.
      case 24: { // HasDexCount
        const n = Math.min(parseInt(String(unmet.param1 ?? ""), 10) || 0, DEX_GATE_MAX); // what the door really asks (state.ts)
        return `Only trainers who have caught ${n} kinds of Pokémon may enter. You have caught ${player.caught.size}.`;
      }
      case 9: return "You need to beat the Kanto Elite Four before you can go on.";
      case 10: return "You need to beat the Johto Elite Four before you can go on.";
      case 11: return "You need to beat the Hoenn Elite Four before you can go on.";
      case 12: return "You need to beat the Sinnoh Elite Four before you can go on.";
      default:
        return "You can't go this way yet.";
    }
  }

  /** An exit on this tile that the player hasn't unlocked yet (locked gym door,
   *  Pallet Town's gate before you have a starter). Such a tile is NOT enterable:
   *  we stop the player in front of it rather than letting them stand inside the
   *  doorway while the "It's locked…" line shows. */
  private gatedExitAt(x: number, y: number): MapExit | undefined {
    if (this.noclip || staffPass()) return undefined; // /wtw, or staff: every door opens (the server lets an admin through too)
    const exit = this.exitAt(x, y);
    return exit && !(conditionsMet((exit as any).conditions) && !this.dexShort(exit) && !doorHeldShut(this.map.name, exit.targetMap)) ? exit : undefined;
  }

  /** The exit on this tile. Where one tile holds two exits picked by a condition (Christmas Town's
   *  gym door: Santa's Frozen Workshop until Frosty is beaten, Santa's Workshop after), the one
   *  whose conditions hold wins, else the first. */
  private exitAt(x: number, y: number): MapExit | undefined {
    const here = this.map.exits.filter((e) => e.x === x && e.y === y);
    return here.find((e) => conditionsMet((e as any).conditions)) ?? here[0];
  }

  /** The caught Pokedex entries this exit's map still wants (shared zones.ts), or 0. The original
   *  wrote the same 600 into these doors as a type 24 condition, which is otherwise off in this
   *  game. An admin walks through. */
  private dexShort(exit: MapExit): number {
    const need = dexNeededFor(String(exit.targetMap));
    return need && player.caught.size < need && (window as any).PP_RANK !== "admin" ? need : 0;
  }

  // --- map loading ------------------------------------------------------

  /** Periodic Safari-pass watchdog (server-owned expiry, synced onto `player`):
   *   1. When a pass expires this session, tell the player once in chat and clear the
   *      server record (so login never re-announces it).
   *   2. If they're standing inside that zone when it lapses, escort them to the entrance.
   *  Login-time eviction (offline expiry) is handled by loadMap's redirect. */
  /** An event map empties when its event ends: a trainer standing in a seasonal map or at Angler's
   *  Lake is sent to the last Pokémon Center they healed at. Only an event SEEN running during this
   *  stay counts, so an admin who teleports into a closed event map to work on it is left alone
   *  (a save left in one resumes at the Center: the server's "load"). Waits for a battle to end. */
  private eventMapTimer?: ReturnType<typeof setInterval>;
  private eventSeenOpen = "";   // the event (a season's name, or "lake") last seen running from inside its map
  private eventClosedTicks = 0; // checks in a row that found the event of this map closed
  private checkEventMap() {
    if (this.loading || this.spectator || !this.map) return;
    const name = this.map.name, season = seasonOfMap(name);
    const isLake = name === FISH_CONTEST_MAP;
    if (!season && !isLake) { this.eventClosedTicks = 0; return; }
    // by the server's clock: a PC clock that runs fast must not end the event early for its owner
    const key = isLake ? "lake" : season!, t = serverNow();
    const open = isLake ? contestNow().until > t : seasonOpen(season!, t);
    if (open) { this.eventSeenOpen = key; this.eventClosedTicks = 0; return; }
    this.eventClosedTicks++;
    // An admin who never saw it open came here to work on the map. Anyone else leaves once the event
    // has been found closed twice running (so its state has had time to arrive after a login).
    const admin = (window as any).PP_RANK === "admin";
    if (this.eventSeenOpen !== key && (admin || this.eventClosedTicks < 2)) return;
    if (this.encountering || this.moving || modalOpen() || this.dlgEl.classList.contains("open")) return; // after the battle, the step, the window, the talk
    this.eventSeenOpen = ""; this.eventClosedTicks = 0;
    cancelFishingMinigame(); this.cancelFishing(); if (this.mining) this.stopMining(true); // no line or pick comes along
    const what = isLake ? "The Fishing Contest is over" : "The event has ended";
    addSystemLine([{ t: `${what}. You were taken back to your last Pokémon Center.`, c: "yellow" }], "system");
    void this.escapeRope();
  }

  private checkSafari() {
    if (this.loading || this.spectator) return;
    const now = Date.now();
    for (const region of SAFARI_REGIONS) {
      const until = player.safariUntil?.[region];
      if (until && until <= now && !this.safariNotified.has(region)) {
        this.safariNotified.add(region);
        addSystemLine([{ t: `Your ${SAFARI_LABEL[region]} pass has expired.`, c: "yellow" }], "system");
        this.mp?.intent("safari:expire", { region });
        delete player.safariUntil![region];
      }
    }
    // Standing inside a zone whose pass is no longer valid → warp out to the entrance.
    if (isSafariInteriorMap(this.map)) {
      const region = (this.map.region ?? "").toLowerCase();
      const ent = SAFARI_ENTRANCE[region];
      const entNum = ent && this.mapIndex[ent.map];
      if (entNum && entNum !== this.mapNum && !staffPass() && !((player.safariUntil?.[region] ?? 0) > now)) {
        void this.loadMap(entNum, ent.x, ent.y);
      }
    }
  }

  /** Fetch a map's JSON, remembering it for this session. */
  private async mapJson(num: number): Promise<MapData> {
    const hit = this.mapCache.get(num);
    if (hit) return hit;
    const m: MapData = await fetch(`/maps/map${num}.json`, { cache: "no-cache" }).then((r) => r.json());
    this.mapCache.set(num, m);
    return m;
  }

  /** Every texture chunk URL for a map (see the chunk layout note above). */
  private texUrls(num: number, map: MapData): string[] {
    const layers = map.texUpper ? [1, 2] : [1];
    const out: string[] = [];
    for (const layer of layers)
      for (let gy = 0; gy < map.texRows; gy++)
        for (let gx = 0; gx < map.texCols; gx++)
          out.push(texUrl(num, layer, gy * map.texCols + gx, (map as any).texVersion));
    return out;
  }

  /** Ask the BROWSER to fetch a map's textures into its HTTP cache. Deliberately not the
   *  Phaser loader: that fires one global COMPLETE event, so a background prefetch finishing
   *  would resolve the foreground map's load early. An <img> warms the same cache, and the
   *  Phaser load that follows then hits it and returns near-instantly. */
  private warmTextures(num: number, map: MapData) {
    if (this.warmed.has(num)) return;
    this.warmed.add(num);
    for (const url of this.texUrls(num, map)) {
      const img = new Image();
      img.decoding = "async";
      (img as any).fetchPriority = "low";
      img.src = url; // fire and forget — a 404 on a blank grid corner is fine
    }
  }

  /** Warm the maps you could walk to from here. A map's textures are 0.6-1.7 MB and are only
   *  fetched when you arrive, so every new door used to stall for about a second. Fetching
   *  them while you're still walking around turns that into nothing. Bounded and idle-timed so
   *  it never competes with what's on screen. */
  private prefetchNeighbours(map: MapData) {
    const nums = [...new Set((map.exits ?? []).map((e) => e.targetMap))]
      .map((name) => this.mapIndex[name])
      .filter((n): n is number => !!n && !this.warmed.has(n))
      .slice(0, 8); // a handful of doors is plenty; don't hoover the whole region
    if (!nums.length) return;
    const idle = (cb: () => void) =>
      (window as any).requestIdleCallback ? (window as any).requestIdleCallback(cb, { timeout: 4000 }) : setTimeout(cb, 1200);
    idle(() => { for (const n of nums) void this.mapJson(n).then((m) => this.warmTextures(n, m)).catch(() => {}); });
  }

  /** Warm the battle sprites for the Pokémon we already know will show up — the party. Their
   *  front/back images were fetched the instant a battle opened, so the first one popped in. */
  private preloadBattleSprites() {
    const keys = new Set(player.party.map((p) => p.species.toLowerCase()));
    for (const k of keys)
      for (const side of ["front", "back"]) {
        const img = new Image();
        (img as any).fetchPriority = "low";
        img.src = `/pokemon/${side}/${k}.png`;
      }
  }

  /** ★ `collisionOverrides` — the original's per-tile collision patches, ignored by this client until
   *  now. 13 maps carry them: `{x, y, value, conditions}` (CollisionOverride.cs), and the original
   *  applied each one whose conditions hold on top of `collision1` (Route 12 fences the Snorlax
   *  road off "until you have the Poke Flute"; the Sinnoh and Unova Pokemon League doors, Twist
   *  Mountain, Victory Road Cliffside and Route 210 B OPEN tiles the grid has as solid; Route 2,
   *  Route 3 and Cerulean Cave F2 close or re-type one). A few had been hand-baked into collision1
   *  as workarounds (Celadon's tree, Vermilion's tree, the Snorlax) — identical values, harmless.
   *
   *  Applied at map load, and again before every step when the map has a CONDITIONAL override, so
   *  picking up the flute on the route itself lets you through without leaving. The untouched
   *  value is remembered per tile on the cached map object, so an override whose condition stops
   *  holding restores it rather than sticking. */
  private conditionalOverrides = false;
  private applyCollisionOverrides() {
    const map = this.map as any;
    const list: { x: number; y: number; value: number; conditions?: any[] }[] = map?.collisionOverrides ?? [];
    this.conditionalOverrides = list.some((o) => o.conditions?.length);
    if (!list.length || !map.collision1) return;
    const base: Record<string, number> = (map.__collisionBase ??= {});
    for (const o of list) {
      const row = map.collision1[o.y];
      if (!row || o.x < 0 || o.x >= row.length) continue;
      const key = `${o.x},${o.y}`;
      if (!(key in base)) base[key] = row[o.x];
      const want = conditionsMet(o.conditions) ? o.value : base[key];
      if (row[o.x] !== want) row[o.x] = want;
    }
  }

  private async loadMap(num: number, spawnX?: number, spawnY?: number) {
    this.loading = true;
    const map: MapData = await this.mapJson(num);
    // Safari eviction: you can never STAND inside a Safari Zone without a valid pass.
    // This covers login-spawn into a saved safari position AND any warp in — redirect to
    // the zone entrance. (Live expiry while already standing is handled by checkSafari.)
    if (isSafariInteriorMap(map)) {
      const region = (map.region ?? "").toLowerCase();
      if (!staffPass() && !((player.safariUntil?.[region] ?? 0) > Date.now())) {
        const ent = SAFARI_ENTRANCE[region];
        const entNum = ent && this.mapIndex[ent.map];
        if (entNum && entNum !== num) { await this.loadMap(entNum, ent.x, ent.y); return; }
      }
    }
    this.map = map;
    contestMap(map.name); // the Fishing Contest's banner shows only at its lake
    this.mapNum = num;
    // Been to Christmas Town once: from now on the Vermilion Delibird lands you there (eventmaps).
    if (map.name === "Christmas Town") setFlag(REACHED_CHRISTMAS_TOWN);
    this.layer = 0; // every map starts on the ground collision layer
    this.applyCollisionOverrides(); // before anything reads collision1 (grass/water scans, spawn, NPCs)
    // Mount handling on map change. Entering a no-ride building STASHES the mount and
    // puts you on foot (the update() loop then hides the sprite + syncs others).
    // Stepping back out onto a ride-allowed map auto-restores it — no re-mounting by
    // hand. The stash lives on `player` so it survives even a relog while inside.
    if (!mountsAllowedOnMap(map)) {
      if (player.mount) {
        player.stashedMount = player.mount;
        player.mount = undefined;
        saveNow();
      }
    } else if (player.stashedMount) {
      // Ride-allowed map: hop back on the mount we stashed indoors, if we're on foot
      // and still own it. Clear the stash either way so it never lingers.
      if (!player.mount && (player.bag[player.stashedMount] ?? 0) > 0) {
        player.mount = player.stashedMount;
      }
      player.stashedMount = undefined;
      saveNow();
    }
    // Which encounter methods are physically possible here — drives /pokemon's sections.
    // Land encounters fire on tall-grass tiles (caves encode their floors as grass too);
    // fishing/surfing need water (underwater maps count).
    this.mapHasGrass = [map.collision1, map.collision2].some((grid) => grid?.some((row) => row?.some((v) => isGrass(v))));
    this.mapHasWater = !!map.isUnderwater ||
      [map.collision1, map.collision2].some((grid) => grid?.some((row) => row?.some((v) => isWater(v))));
    // A gym / Elite Four map = one that has a leader NPC. Its OTHER (non-leader) trainers
    // then behave like route trainers (sight-aggro walk-up). Gym trainers are scaled to a
    // level band a little below the leader's strongest Pokémon.
    const leaders = ((map.npcs ?? []) as MapNpc[]).filter((n) => isLeaderNpc(n, map.name));
    this.mapIsGym = leaders.length > 0;
    this.gymBand = undefined;
    if (this.mapIsGym) {
      const topLv = Math.max(...leaders.flatMap((n) => (getGym(n.name, map.name)?.team ?? []).map((m) => m.level)), 0);
      if (topLv > 0) this.gymBand = [Math.max(2, topLv - 10), Math.max(3, topLv - 4)];
    }

    // Enumerate every chunk: each layer (1 = base, 2 = overhead when texUpper)
    // across the full texCols×texRows spatial grid (slot = gy*texCols + gx).
    const layers = map.texUpper ? [1, 2] : [1];
    const tiles: TileRef[] = [];
    for (const layer of layers)
      for (let gy = 0; gy < map.texRows; gy++)
        for (let gx = 0; gx < map.texCols; gx++) {
          const slot = gy * map.texCols + gx;
          tiles.push({ key: `m${num}_${layer}_${slot}${(map as any).texVersion ? `_v${(map as any).texVersion}` : ""}`, layer, gx, gy });
        }

    const missing = tiles.filter((t) => !this.textures.exists(t.key));
    if (missing.length) {
      await new Promise<void>((resolve) => {
        for (const t of missing) {
          const slot = t.gy * map.texCols + t.gx;
          this.load.image(t.key, texUrl(num, t.layer, slot, (map as any).texVersion));
        }
        // Some grid corners are blank and simply 404 — ignore those, don't hang.
        this.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
        this.load.start();
      });
    }
    this.buildMap(tiles, spawnX, spawnY);
    this.prefetchNeighbours(map); // make the next door instant
    await this.npcs.spawn(this.map);
    this.updateSurfState();
    if (!this.encountering) playMusic(areaTrack(this.map.name)); // area theme
    this.loading = false;
    // Walking into the Ancient Dungeon is the Explorer achievement. The server gives the flag when
    // it hears we are here, so say so now and ask a moment later.
    if (isAncientDungeon(this.map.name) && !player.flags.has(DUNGEON_FLAG)) {
      this.mp?.send(this.map.number, this.tileX, this.tileY, this.facing, false);
      player.flags.add(DUNGEON_FLAG);
      this.time.delayedCall(1200, () => runAchievementCheck());
    }
    // Place the follower behind the player at the new spawn / map.
    this.refreshFollower(true);

    // The Battle Room. The map ships EMPTY (no NPCs at all — the original's opponents were spawned
    // by its server), so we put this floor's trainer in the middle of it ourselves, and the player
    // walks up and talks to him. Walking through the door does NOT start a fight.
    if (this.isBattleRoom) await this.spawnTowerTrainer();

    // Pokemon Center: just walking in heals the whole party + sets the save point
    // (no need to talk to the Nurse).
    if (!this.spectator && this.map.npcs?.some((n) => /nurse/i.test(n.npcType))) {
      const needed = player.party.some((p) => p.hp < p.maxHp);
      // Tell the server where we are BEFORE the heal: it only accepts a heal it can place at a
      // Nurse (server/src/healcheck.ts), and the caller's own position update comes after loadMap.
      this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
      healParty();
      if (!seasonOfMap(this.map.name)) setHeal(this.mapNum, this.tileX, this.tileY); // not an event map: whiting out there must still take you home
      if (needed) showToast("Your Pokémon were healed to full health!", 2200);
    }
  }

  /** Which tiles carry overhead art, read straight off the layer's alpha channel. One
   *  getImageData per overhead chunk, once per map load. */
  private scanOverheadTiles(tiles: TileRef[], colW: number[], rowH: number[]) {
    this.overheadTiles.clear();
    const cv = document.createElement("canvas");
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    for (const t of tiles) {
      if (t.layer < 2 || !this.textures.exists(t.key)) continue;
      const src = this.textures.get(t.key).getSourceImage() as CanvasImageSource & { width: number; height: number };
      const w = src.width, h = src.height;
      if (!w || !h) continue;
      cv.width = w; cv.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(src, 0, 0);
      let data: Uint8ClampedArray;
      try { data = ctx.getImageData(0, 0, w, h).data; } catch { return; } // tainted canvas — bail, keep the old behaviour
      // Where this chunk starts, in tiles.
      let ox = 0; for (let c = 0; c < t.gx; c++) ox += (colW[c] ?? 0);
      let oy = 0; for (let r = 0; r < t.gy; r++) oy += (rowH[r] ?? 0);
      ox = Math.round(ox / TILE_SIZE); oy = Math.round(oy / TILE_SIZE);
      for (let ty = 0; ty * TILE_SIZE < h; ty++)
        for (let tx = 0; tx * TILE_SIZE < w; tx++) {
          let opaque = false;
          for (let y = ty * TILE_SIZE; y < Math.min((ty + 1) * TILE_SIZE, h) && !opaque; y += 2)
            for (let x = tx * TILE_SIZE; x < Math.min((tx + 1) * TILE_SIZE, w); x += 2)
              if (data[(y * w + x) * 4 + 3] > 32) { opaque = true; break; }
          if (opaque) this.overheadTiles.add(`${ox + tx},${oy + ty}`);
        }
    }
  }

  private buildMap(tiles: TileRef[], spawnX?: number, spawnY?: number) {
    for (const img of this.mapImages) img.destroy();
    this.mapImages = [];
    this.overheadStrips = [];
    this.overheadKey = "";
    this.overheadTiles.clear();

    // Column widths / row heights come from each grid cell's actual pixel size
    // (the last column/row is a smaller remainder). Read from whichever layer
    // has the chunk, since base + overhead share the same grid.
    const colW: number[] = [];
    const rowH: number[] = [];
    for (const t of tiles) {
      if (!this.textures.exists(t.key)) continue;
      const src = this.textures.get(t.key).getSourceImage() as HTMLImageElement;
      if (colW[t.gx] == null && t.gy === 0) colW[t.gx] = src.width;
      if (rowH[t.gy] == null && t.gx === 0) rowH[t.gy] = src.height;
    }
    for (const t of tiles) {
      if (!this.textures.exists(t.key)) continue;
      let x = 0;
      for (let c = 0; c < t.gx; c++) x += colW[c] ?? 0;
      let y = 0;
      for (let r = 0; r < t.gy; r++) y += rowH[r] ?? 0;
      if (t.layer >= 2) {
        // The OVERHEAD layer. It used to be one image pinned above the player, which meant
        // anything baked into it covered you wherever you stood — walk below a fence and its
        // posts still painted over your head. But the layer holds two different kinds of art:
        // things you walk BEHIND (cliffs, roofs, canopies) and things you walk IN FRONT OF
        // (a fence on the row above you). Which one it is depends entirely on where you are.
        //
        // So slice it into one strip per tile ROW and sort each against the player's row, the
        // same rule NpcManager.updateDepths already uses. A strip on the player's row or above
        // it draws behind them; one below draws in front. See updateOverheadDepths.
        const w = colW[t.gx] ?? 0, h = rowH[t.gy] ?? 0;
        for (let ly = 0; ly < Math.ceil(h / TILE_SIZE); ly++) {
          const img = this.add.image(x, y, t.key).setOrigin(0, 0).setDepth(11);
          img.setCrop(0, ly * TILE_SIZE, w, TILE_SIZE); // renders in place — crop is texture-space
          this.mapImages.push(img);
          this.overheadStrips.push({ img, row: Math.round(y / TILE_SIZE) + ly });
        }
      } else {
        this.mapImages.push(this.add.image(x, y, t.key).setOrigin(0, 0).setDepth(0)); // base ground
        // ...and re-draw any COUNTER on this chunk ON TOP of the NPCs standing behind it.
        const w = colW[t.gx] ?? 0, h = rowH[t.gy] ?? 0;
        for (const r of COUNTER_FRONTS[this.map.name] ?? []) {
          const cx = r.x - x, cy = r.y - y;
          if (cx + r.w <= 0 || cy + r.h <= 0 || cx >= w || cy >= h) continue; // not on this chunk
          const img = this.add.image(x, y, t.key).setOrigin(0, 0).setDepth(COUNTER_DEPTH);
          img.setCrop(cx, cy, r.w, r.h); // renders in place — crop is texture-space, like the strips above
          this.mapImages.push(img);
        }
      }
    }

    // Set the spawn tile FIRST so renderRocks can seed its reachability flood-fill from
    // where the player actually stands (needed on maps with no usable exit tiles).
    const sp =
      spawnX != null && spawnY != null ? { x: spawnX, y: spawnY } : this.findSpawn();
    this.tileX = sp.x;
    this.tileY = sp.y;

    this.scanOverheadTiles(tiles, colW, rowH); // which tiles we can stand UNDER
    this.renderTrees();
    this.renderDeoxysRocks();
    this.renderPortablePCs();
    this.renderChests();
    this.renderRocks();

    this.snapPlayer();

    const cam = this.cameras.main;
    this.applyCameraBounds();
    if (this.spectator) {
      // Spectators aren't attached to a character — center the camera and let
      // them pan around with the arrow keys (handled in update()).
      cam.stopFollow();
      cam.centerOn(this.player.x, this.player.y);
    } else {
      // Lerp 1 = camera locked to the player. At 0.15 it trailed him and, because
      // roundPixels snaps at 2x zoom, that trailing position jittered a pixel a frame.
      cam.startFollow(this.player, true, 1, 1);
    }

    this.mp?.setSolo(this.isBattleRoom); // the tower arena is instanced — your run, alone
    this.mp?.setMap(this.mapNum);
    this.updateHud();
  }

  // --- movement + warps -------------------------------------------------

  /** Follower identity for the lead party Pokémon: dex #, alt-form index, shiny. */
  private leadFollow(): { num: number; form: number; shiny: boolean } | null {
    const lead = player.party[0];
    if (!lead) return null;
    const ff = followerForm(lead.species);
    return ff ? { num: ff.num, form: ff.form, shiny: !!lead.shiny } : null;
  }

  /** The tile directly behind the player (where the follower rests when stopped). */
  private behindTile(): { x: number; y: number } {
    const [dx, dy] = DELTA[this.facing];
    return { x: this.tileX - dx, y: this.tileY - dy };
  }

  /** Lead encoded for the network: num + form*1000 + 100000(shiny); 0 = none. */
  private encodedLead(): number {
    const f = this.leadFollow();
    return f ? f.num + f.form * 1000 + (f.shiny ? 100000 : 0) : 0;
  }

  /** Ensure the follower shows the current lead. `snap` repositions it behind the
   *  player (spawn / warp); otherwise it keeps trailing from where it is. */
  private async refreshFollower(snap: boolean) {
    if (this.spectator || !this.follower) return;
    const at = snap ? this.behindTile() : { x: this.follower.tileX, y: this.follower.tileY };
    const f = this.leadFollow();
    await this.follower.setLead(f?.num ?? null, !!f?.shiny, f?.form ?? 0, at, this.tileY);
    if (snap) this.follower.snapTo(this.behindTile(), this.tileY);
    this.mp?.sendLead(this.encodedLead()); // sync to other players (form+shiny encoded)
  }

  /** Moving while mounted is 2× faster (shorter per-tile step): ANY surfing
   *  (default blob or a themed surf mount) and any land mount all get the boost —
   *  the speed comes from being mounted, not from owning a specific mount. */
  private speedBoost = 1; // admin /speed, /boostspeed: movement multiplier for THIS client only (1 = normal)
  private moveDuration(): number {
    const mounted = this.surfing || !!player.mount;
    const base = mounted ? MOVE_MS / 2 : MOVE_MS;
    return Math.round(base / this.speedBoost);
  }

  /** How many times faster than the base walk we're crossing a tile: 1 on foot,
   *  2 mounted, 4 mounted + boost. Locomotion anims are authored at pace 1. */
  private pace(): number {
    return MOVE_MS / this.moveDuration();
  }

  private tryMove(dir: Direction) {
    this.facing = dir;
    if (this.conditionalOverrides) this.applyCollisionOverrides(); // a flag/item may have changed since we arrived
    const [dx, dy] = DELTA[dir];
    const nx = this.tileX + dx;
    const ny = this.tileY + dy;
    // One-way ledge: if the tile ahead is a ledge facing our way, HOP over it
    // (two tiles, with a jump arc) onto the landing tile beyond.
    if (ledgeDir(this.tileValue(nx, ny)) === dir) {
      const lx = this.tileX + dx * 2, ly = this.tileY + dy * 2;
      if (this.gatedExitAt(lx, ly)) { this.bump(dir); this.showBlockedMessage(lx, ly); return; }
      if (!this.blocked(lx, ly)) this.beginStep(dir, lx, ly, true);
      else this.bump(dir);
      return;
    }
    // A locked exit stops you IN FRONT of it — you never stand in the doorway. Bump like a
    // wall (face it, drop out of the walk cycle, rest the follower) THEN show the message,
    // otherwise the follower keeps its walk animation looping in place against the gate.
    if (this.gatedExitAt(nx, ny)) {
      this.bump(dir);
      this.showBlockedMessage(nx, ny);
      return;
    }
    if (this.blocked(nx, ny)) {
      this.bump(dir);
      return;
    }
    this.beginStep(dir, nx, ny, false);
  }

  /** Walked into a wall: no step happens, so drop out of the walk cycle and hold
   *  the resting frame for `dir`. Without this the walk animation started by the
   *  previous beginStep() keeps looping in place against the wall. */
  private bump(dir: Direction) {
    this.animatePlayer(dir, false);
    this.follower?.rest();
    this.updateHud();
  }

  /** Start a tile step (or a 2-tile ledge hop) toward (nx,ny), tweening the
   *  player there and running step-completion logic when it lands. */
  private beginStep(dir: Direction, nx: number, ny: number, hop: boolean) {
    this.moving = true;
    const from = { x: this.tileX, y: this.tileY };
    this.tileX = nx;
    this.tileY = ny;
    // Tall-grass rustle as we step onto a grass tile (others see it too — their
    // client spawns the same effect from our synced position).
    if (isGrass(this.tileValue(nx, ny))) this.spawnGrassRustle(nx, ny);
    const dur = hop ? Math.round(this.moveDuration() * 1.7) : this.moveDuration();
    // Walk on foot; hold the bike/surf rider pose while mounted (the mount animates).
    this.animatePlayer(dir, true);
    // Follower walks onto the tile the player just left (one step behind), and
    // picks up a lead change (e.g. just caught your first Pokémon).
    this.refreshFollower(false);
    this.follower?.stepTo(from, dur, ny);
    this.mp?.send(this.mapNum, nx, ny, dir, true);
    const dest = tileToWorld(nx, ny);
    if (hop) {
      // Jump arc: tween X linearly and lift Y with a sine hump over the step.
      const sy = this.player.y, ey = dest.y;
      this.tweens.add({
        targets: this.player, x: dest.x, duration: dur,
        onUpdate: (tw) => { const t = tw.progress; this.player.y = Phaser.Math.Linear(sy, ey, t) - Math.sin(t * Math.PI) * 14; },
        onComplete: () => this.onStepComplete(),
      });
    } else {
      this.tweens.add({ targets: this.player, x: dest.x, y: dest.y, duration: dur, onComplete: () => this.onStepComplete() });
    }
  }

  /** Runs when a step/hop lands: warps, sync, encounters, surf state. */
  private onStepComplete() {
    // Friendship: the party warms to you as you walk (the original: +1 every 256 steps). On the step
    // that actually pays out, persist it and tell the server, so its shadow copy ticks in lockstep.
    if (walkStep(player.party)) {
      this.mp?.colyseusRoom?.send("friendship:walk");
      scheduleSave();
    }
    this.moving = false;
    if (this.maybeMomScene()) return; // Mom catches you at the Route 1 gate (before any warp)
    // Where one tile holds two exits picked by a condition (Christmas Town's gym door), the one
    // whose condition holds wins, else the first (exitAt). /wtw then takes it, locked or not.
    const exit = this.exitAt(this.tileX, this.tileY);
    if (exit && (this.noclip || staffPass() || (conditionsMet((exit as any).conditions) && !this.dexShort(exit) && !doorHeldShut(this.map.name, exit.targetMap)))) {
      // ★ The Battle Tower is a full 6-on-6 and every opponent brings six, so the door asks for six.
      // (The original had no gate because its server owned the room; ours is the honest equivalent.)
      if (exit.targetMap === "Battle Room" && player.party.length < TOWER_TEAM_SIZE) {
        this.bump(this.facing);
        this.startDialogue("Assistant Tayaba", [
          `Come back when you have ${TOWER_TEAM_SIZE} Pokémon with you. You have ${player.party.length}.`,
        ]);
        return;
      }
      this.doWarp(exit);
      return;
    }
    // Safety net: tryMove() now stops you in front of a gated exit, so this only
    // fires if you somehow land ON one (e.g. warped or teleported onto it).
    if (exit) this.showBlockedMessage(this.tileX, this.tileY);
    // Layer-change tiles (bridges/overpasses) switch which collision grid is
    // active for subsequent movement.
    const lc = layerChangeTo(this.tileValue(this.tileX, this.tileY));
    if (lc !== null) this.layer = lc;
    this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
    this.rememberPosition();
    this.updateSurfState();
    this.updateHud();
    if (this.maybeTrainerSight()) return; // a trainer spotted you → trainer battle
    this.maybeWildEncounter();
    if (this.repelSteps > 0 && --this.repelSteps === 0) addSystemLine([{ t: "The repellent wore off.", c: "gray" }], "system"); // Repel counts down per step
    // Ice: you can't stop on ice — keep sliding one tile in the same direction
    // until you reach solid ground or hit something.
    if (isIce(this.tileValue(this.tileX, this.tileY)) && !this.encountering) {
      const [dx, dy] = DELTA[this.facing];
      const nx = this.tileX + dx, ny = this.tileY + dy;
      if (ledgeDir(this.tileValue(nx, ny)) !== this.facing && !this.blocked(nx, ny)) {
        this.beginStep(this.facing, nx, ny, false);
      }
      return; // sliding — don't also take a walk step this frame
    }
    this.continueWalk();
  }

  /** Chain straight into the next step if a direction is still held. Without this a
   *  step ends inside the tween's onComplete and the next can't start until update()
   *  runs again, stalling a whole frame at EVERY tile boundary. */
  private continueWalk() {
    if (this.moving || this.loading || this.encountering) return;
    if (this.dlgEl.classList.contains("open")) return;
    if (this.fishing || this.fishingSession || fishingMinigameActive() || this.mining) return;
    if (this.spectator) return;
    this.movementInput();
  }

  // --- Mom's send-off (Pallet Town → Route 1, once per account) -----------

  /** Fires once, the first time a player with a starter reaches Pallet Town's
   *  north gate. Guarded by a saved flag, so it never repeats; `momScenePlayed`
   *  additionally guards re-entry within this session (the walk-up is async). */
  private momScenePlayed = false;

  private maybeMomScene(): boolean {
    if (this.mapNum !== PALLET_TOWN_MAP || this.momScenePlayed) return false;
    if (!player.hasStarter || hasFlag(MOM_BIKE_FLAG)) return false;
    // Trigger on y=1, the tile BEFORE the gate — never on the exit row (y=0) itself.
    // Row 0's exits (x 24-28) can only be entered from y=1 (x23,y0 is solid), so the
    // player can't reach Route 1 without passing through here first.
    if (this.tileY !== 1 || this.tileX < 24 || this.tileX > 28) return false;
    this.momScenePlayed = true;
    // Freeze NOW, synchronously. runMomScene() awaits Mom's spritesheet load, and
    // during that await an unfrozen player holding "up" would step onto the exit
    // and warp to Route 1 mid-scene.
    this.encountering = true;
    void this.runMomScene();
    return true;
  }

  private async runMomScene() {
    // Columns 24-26 are a clear corridor to the gate; 27 and 28 are walled at y=2,
    // so Mom always walks up one of the open columns.
    const col = Math.min(26, Math.max(24, this.tileX));
    const mom: MapNpc = {
      x: col, y: this.tileY + 4, direction: "up", npcType: "Mom",
      isTrainer: false, name: "Mom", dialogue: [], number: 0,
    };
    if (!(await this.npcs.addNpc(mom))) { this.encountering = false; return; } // sheet missing → don't strand the player

    try {
      this.facing = "down";   // turn to face her as she comes up behind you
      this.player.play(this.anim("idle", "down"), true);

      this.npcs.setAlert(mom, true);
      await this.delay(450);
      this.npcs.setAlert(mom, false);
      await this.npcs.walkToward(mom, 3, (x, y) => this.blocked(x, y)); // stops on the tile below/beside you (never onto collision)

      await this.dialogueAsync("Mom", [
        `${player.name || "Sweetie"}! Wait! You almost left without saying goodbye.`,
        "So Professor Oak really did give you a Pokémon. You're a Trainer now!",
        "Route 1 is a long walk, and those shoes of yours won't last. Here, take this.",
      ]);

      // The server gives the Bike (server/src/gifts.ts), and never a second one; this mirrors it.
      if ((player.bag["Bike"] ?? 0) < 1) {
        const r = await this.mp.gift(MOM_BIKE_GIFT);
        if (r.item) addItem(r.item, 1);
      }
      // Only remembered once the Bike is really in the bag: if the server couldn't be reached, Mom
      // catches up with you again next time rather than leaving you without one for good.
      if ((player.bag["Bike"] ?? 0) > 0) {
        setFlag(MOM_BIKE_FLAG);
        saveNow();
        addSystemLine([{ t: "Mom gave you the Bike!", c: "gold" }], "system");
      }

      await this.dialogueAsync("Mom", [
        "It's your very own Bike. Press B to hop on, and press B again to get off.",
        "Now go on. Be careful out there, and come home once in a while!",
      ]);

      await this.npcs.returnToOrigin(mom); // walks back down toward home…
    } finally {
      // Whatever happens, never leave the player frozen at the gate.
      this.npcs.removeNpc(mom); // frees her tile so it can't block the exit
      this.encountering = false; // only now can the player step onto the gate
    }
  }

  /** Sail to a ferry port: the same warp an exit does, but the destination comes from the
   *  ferry line rather than a tile the player stepped on. `arrive` is a verified-walkable
   *  tile in the destination port (where you'd stand to talk to its own sailor). */
  private sailTo(port: FerryPort) {
    addSystemLine([{ t: `You sailed to ${portLabel(port)}.`, c: "green" }], "system");
    this.doWarp({ x: 0, y: 0, targetMap: port.map, tarX: port.arrive[0], tarY: port.arrive[1], conditions: [] } as unknown as MapExit);
  }

  private doWarp(exit: MapExit) {
    const target = this.mapIndex[exit.targetMap];
    if (!target) {
      console.warn("warp to unknown map:", exit.targetMap);
      return;
    }
    this.loading = true;
    const cam = this.cameras.main;
    cam.fadeOut(120);
    cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, async () => {
      await this.loadMap(target, exit.tarX, exit.tarY);
      this.facing = "down";
      this.player.play(this.anim("idle", "down"), true);
      this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
      this.rememberPosition();
      cam.fadeIn(150);
    });
  }

  /** Submerge to (or surface from) the map's dive target — a Diveable tile + HM
   *  Dive warps to diveMap.mapName at (x,y); the dive map's own diveMap returns. */
  private dive() {
    const dm = this.map.diveMap;
    if (!dm) return;
    const target = this.mapIndex[dm.mapName];
    if (!target) { console.warn("dive to unknown map:", dm.mapName); return; }
    const surfacing = this.map.isUnderwater;
    this.loading = true;
    const cam = this.cameras.main;
    cam.fadeOut(150);
    cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, async () => {
      await this.loadMap(target, dm.x, dm.y);
      this.facing = "down";
      this.animatePlayer("down", false);
      this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
      this.rememberPosition();
      showToast(surfacing ? "You surfaced." : "You used Dive and submerged!", 1500);
      cam.fadeIn(180);
    });
  }

  /** Persist the current map/tile as the resume point (debounced save). */
  private rememberPosition() {
    if (this.spectator) return;
    player.lastPos = { map: this.mapNum, x: this.tileX, y: this.tileY };
    scheduleSave();
  }

  /** Admin /tp: target is an online username, a map number, or a map name. */
  private adminTeleport(target: string): string {
    const tl = target.trim().toLowerCase();
    let dest: { map: number; x: number; y: number; label: string } | undefined;
    // 1) a map number
    if (!dest) {
      const n = Number(target);
      if (Number.isInteger(n) && Object.values(this.mapIndex).includes(n)) dest = { map: n, x: -1, y: -1, label: `map ${n}` };
    }
    // 2) a map name (case-insensitive)
    if (!dest) {
      const key = Object.keys(this.mapIndex).find((k) => k.toLowerCase() === tl);
      if (key) dest = { map: this.mapIndex[key], x: -1, y: -1, label: key };
    }
    // 3) otherwise an online player by username, wherever they are. Only the trainers in our own
    //    map instance are sent to us now (server instances.ts), so the server is asked, and we
    //    land in the same instance as them.
    if (!dest) {
      if (!this.mp) return `No online player or map called "${target}".`;
      void this.mp.locate(target).then((p) => {
        if (!p) { addChatMessage("", `No online player or map called "${target}".`, "red", "system"); return; }
        this.teleportTo({ map: p.map, x: p.x, y: p.y, label: `player ${p.name}` }, p.inst);
      });
      return `Looking for ${target}…`;
    }
    this.teleportTo(dest);
    return `Teleporting to ${dest.label}…`;
  }

  private teleportTo(d: { map: number; x: number; y: number; label: string }, inst?: number) {
    this.cameras.main.fadeOut(120);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, async () => {
      await this.loadMap(d.map, d.x >= 0 ? d.x : undefined, d.y >= 0 ? d.y : undefined);
      this.facing = "down";
      this.player.play("idle-down", true);
      this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false, inst);
      this.rememberPosition();
      this.cameras.main.fadeIn(150);
    });
  }

  /** The collision grid for the layer the player is currently on (collision2 for
   *  the elevated layer on multi-level maps, collision1 otherwise). */
  private activeCollision(): number[][] {
    return this.layer === 1 && this.map.collision2 ? this.map.collision2 : this.map.collision1;
  }

  private noclip = false; // admin /wtw: walk through walls (collision bypass)

  private blocked(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.map.width || y >= this.map.height) return true; // stay on the map
    if (this.noclip) return false; // /wtw — admin walks through any wall
    if (this.rocks.has(`${x},${y}`)) return true; // a minable rock is a solid boulder on the floor
    if (DEOXYS_ROCKS[this.map.name]?.some((r) => r.x === x && r.y === y)) return true; // Deoxys form-meteorite is solid too — you mine/interact from an adjacent tile
    const row = this.activeCollision()[y];
    if (!row) return true;
    const v = row[x];
    // A cuttable tree blocks until it's been Cut down this visit (then it's walkable).
    if (isTree(v)) return !this.cutTrees.has(`${x},${y}`);
    // The Route 12 Snorlax blocks the road until the player owns the Poké Flute.
    if (isSnorlax(v)) return !hasPokeFlute();
    if (!isWalkable(v, { surfing: this.surfing })) return true;
    // A waterfall can only be entered while surfing WITH the Waterfall ability (HM Waterfall owned).
    if (isWaterfall(v) && !hasWaterfallHM()) return true;
    if (!(this.npcs?.blocks(x, y) ?? false)) return false;
    // A guard posted ON a door's tile steps aside for staff, like the door itself. Any other NPC blocks.
    return !(staffPass() && this.exitAt(x, y));
  }

  /** Draw a tree sprite on every cuttable-tree (MapTile.Tree) tile. Rebuilt each map
   *  load (trees regrow on re-entry). Sprite sits on the tile, base aligned to the
   *  tile bottom, depth below the player so you stand in front of it. */
  private renderTrees() {
    for (const s of this.treeSprites.values()) s.destroy();
    this.treeSprites.clear();
    this.cutTrees.clear();
    for (const s of this.snorlaxSprites.values()) s.destroy();
    this.snorlaxSprites.clear();
    const hasFlute = hasPokeFlute();
    const col = this.map.collision1 ?? [];
    for (let y = 0; y < col.length; y++) {
      const row = col[y]; if (!row) continue;
      for (let x = 0; x < row.length; x++) {
        if (row[x] === MapTile.Tree) {
          const img = this.add.image(x * TILE_SIZE + TILE_SIZE / 2, (y + 1) * TILE_SIZE, "tree").setOrigin(0.5, 1).setDepth(5);
          this.treeSprites.set(`${x},${y}`, img);
        } else if (row[x] === MapTile.Snorlax && !hasFlute) {
          // Snorlax roadblock: only drawn while the player lacks the Poké Flute.
          const img = this.add.image(x * TILE_SIZE + TILE_SIZE / 2, (y + 1) * TILE_SIZE + 6, "snorlax").setOrigin(0.5, 1).setDepth(5);
          img.setDisplaySize(48, 48);
          this.snorlaxSprites.set(`${x},${y}`, img);
        }
      }
    }
  }

  /** Draw the 4 labelled Deoxys form-meteorites for the current map (Route 3). Rebuilt each load. */
  private renderDeoxysRocks() {
    for (const s of this.deoxysRocks) s.destroy();
    this.deoxysRocks = [];
    for (const r of DEOXYS_ROCKS[this.map.name] ?? []) {
      const cx = r.x * TILE_SIZE + TILE_SIZE / 2;
      const img = this.add.image(cx, (r.y + 1) * TILE_SIZE, "rock_Depleted").setOrigin(0.5, 1).setDepth(5);
      const label = this.add.text(cx, r.y * TILE_SIZE - 4, DEOXYS_FORM_LABEL[r.form] ?? "?", {
        fontSize: "11px", color: "#fff", backgroundColor: "#000a", padding: { x: 3, y: 1 },
      }).setOrigin(0.5, 1).setDepth(6);
      this.deoxysRocks.push(img, label);
    }
  }

  /** Clear this map's Portable PC sprites and ask the server which stations are active here. */
  private renderPortablePCs() {
    for (const pc of this.portablePCs.values()) pc.img.destroy();
    this.portablePCs.clear();
    this.mp?.wantPortablePCs(this.mapNum);
  }

  /** The Battle Queue found us a match (client pvp.ts): open the battle against the other player.
   *  Everything fights at Lv100 and none of it sticks, like the Battle Tower. */
  private startPvpMatch(m: { mode: string; opponent: string; level?: number }) {
    const room = this.mp?.colyseusRoom;
    if (!room) return;
    if (this.encountering) { // already in some other battle: the match is called off, nobody loses
      room.send("pvp:decline", {});
      addSystemLine([{ t: `A match against ${m.opponent} was found while you were busy, and was cancelled.`, c: "gray" }], "system");
      return;
    }
    this.encountering = true;
    setPvpMatchOpen(true);
    closePanels();
    this.cameras.main.flash(260, 250, 250, 255);
    playMusic("battle");
    addSystemLine([{ t: m.mode === "tournament" ? `Tournament match: you against ${m.opponent}!` : m.mode === "clanwar" ? `Clan War match: you against ${m.opponent}!` : `${m.mode === "ranked" ? "Ranked match" : m.mode === "random" ? "Random match" : "Match"} found: you against ${m.opponent}!`, c: "gold" }], "system");
    if (m.mode === "random") addSystemLine([{ t: "Both of you have been handed a random team for this match.", c: "gray" }], "system");
    startBattle(room, 0, { team: [], trainer: true, trainerName: m.opponent, flatLevel: m.level === 0 ? undefined : m.level ?? PVP_LEVEL /* 0: a challenge, at their own levels */, exhibition: true, pvp: true, rental: m.mode === "random" }, (result) => {
      this.encountering = false;
      playMusic(areaTrack(this.map.name));
      refreshPartyBar();
      addSystemLine([{
        t: result === "win" ? `You won your match against ${m.opponent}!`
          : result === "lose" ? `You lost your match against ${m.opponent}.`
          : `Your match against ${m.opponent} ended with no winner.`,
        c: result === "win" ? "green" : result === "lose" ? "red" : "gray",
      }], "system");
      setPvpMatchOpen(false); // now the Ranked result (rating, PvP Tokens) may be shown
    });
  }

  /** Clear this map's Treasure Chests and ask the server which are standing here. */
  private renderChests() {
    for (const c of this.treasureChests.values()) c.img.destroy();
    this.treasureChests.clear();
    this.mp?.wantChests(this.mapNum);
  }

  /** Show a Treasure Chest on the current map. Only a trainer carrying the Lunar Ticket sees them
   *  (the original's rule; the server asks for the ticket again when one is opened). */
  private applyChest(map: number, x: number, y: number, until: number) {
    if (map !== this.mapNum || until <= Date.now() || !hasLunarAccess(player.bag, player.flags)) return;
    const key = `${x},${y}`;
    const existing = this.treasureChests.get(key);
    if (existing) { existing.until = until; return; }
    const img = this.add.image(x * TILE_SIZE + TILE_SIZE / 2, (y + 1) * TILE_SIZE, "treasurechest").setOrigin(0.5, 1).setDepth(5);
    this.treasureChests.set(key, { until, img });
    this.time.delayedCall(Math.max(0, until - Date.now()), () => { if ((this.treasureChests.get(key)?.until ?? 0) <= Date.now()) this.removeChest(key); });
  }

  private removeChest(key: string) {
    this.treasureChests.get(key)?.img.destroy();
    this.treasureChests.delete(key);
  }

  /** The server's answer to our chest:open. It has already taken the key and stored the reward. */
  private chestResult(r: { x: number; y: number; error?: string; gone?: boolean; reward?: { item: string; qty: number } }) {
    this.openingChest = false;
    if (r.gone || r.reward) this.removeChest(`${r.x},${r.y}`);
    if (r.error) { showToast(r.error, 2200); return; }
    if (!r.reward) return;
    useItem(CHEST_KEY, 1); // mirror only: the server took the key itself (spendItem would take a second)
    addItem(r.reward.item, r.reward.qty);
    saveNow();
    addSystemLine([{ t: `You opened the Treasure Chest and found ${r.reward.qty > 1 ? `${r.reward.qty}× ` : "a "}${r.reward.item}!`, c: "gold" }], "system");
  }

  /** Show/refresh a Portable PC station on the current map (ignores other maps + expired ones). */
  private applyPortablePC(map: number, x: number, y: number, until: number) {
    if (map !== this.mapNum || until <= Date.now()) return;
    const key = `${x},${y}`;
    const existing = this.portablePCs.get(key);
    if (existing) { existing.until = until; return; }
    const img = this.add.image(x * TILE_SIZE + TILE_SIZE / 2, (y + 1) * TILE_SIZE, "portablepc").setOrigin(0.5, 1).setDepth(5);
    img.setDisplaySize(TILE_SIZE, TILE_SIZE);
    this.portablePCs.set(key, { until, img });
    this.time.delayedCall(Math.max(0, until - Date.now()), () => this.removePortablePC(key)); // auto-remove when it expires
  }

  private removePortablePC(key: string) {
    this.portablePCs.get(key)?.img.destroy();
    this.portablePCs.delete(key);
  }

  /** A Deoxys lead touching a form-meteorite swaps its Forme (stats derive from the new species). */
  private changeDeoxysForm(form: string) {
    const lead = player.party[0];
    if (!lead || !/^deoxys/.test(lead.species)) { showToast("The meteorite hums, but nothing responds to it.", 1800); return; }
    if (lead.species === form) { showToast(`Your ${deoxysName(form)} is already in this Forme.`, 1800); return; }
    const fromName = deoxysName(lead.species);
    lead.species = form;
    recalcMaxHp(lead);
    lead.hp = Math.min(lead.hp, lead.maxHp);
    saveNow();
    this.refreshFollower(true);
    addSystemLine([{ t: `Your ${fromName} reacts to the meteorite, transforming it into ${deoxysName(form)}!`, c: "green" }], "system");
  }

  /** Cut down the tree at a tile (HM Cut): fade out the sprite + make the tile walkable
   *  for this visit. */
  private cutTree(x: number, y: number) {
    const key = `${x},${y}`;
    this.cutTrees.add(key);
    const img = this.treeSprites.get(key);
    if (img) {
      this.treeSprites.delete(key);
      this.tweens.add({ targets: img, alpha: 0, scaleY: 0.25, y: img.y - 6, duration: 240, onComplete: () => img.destroy() });
    }
    showToast("You used Cut!", 1200);
  }

  // --- Mining -----------------------------------------------------------
  /** Place this map's minable rocks (rebuilt each load). Faithful to the original's ground
   *  rocks: each sits ON a FLOOR tile against a cave wall (like a boulder), blocking that
   *  tile — you mine it from an adjacent tile. Spots are chosen with ≥3 open neighbours (+ no
   *  adjacent rock) so a rock can never trap you. Seeded by map number → same layout for all.
   *  (NOTE: the ORIGINAL's exact rock coordinates lived on its game server and aren't in any
   *  recovered file, so positions are generated here rather than copied.) */
  private renderRocks() {
    for (const r of this.rocks.values()) r.img.destroy();
    this.rocks.clear();
    for (const { x, y, rarity } of placeRocks(this.map as any, this.mapNum)) {
      const img = this.add.image(x * TILE_SIZE + TILE_SIZE / 2, (y + 1) * TILE_SIZE, `rock_${rarity}`).setOrigin(0.5, 1).setDepth(5);
      this.rocks.set(`${x},${y}`, { rarity, base: rarity, img, depletedUntil: 0, tx: x, ty: y });
    }
    if (this.rocks.size) this.mp?.wantRocks(this.mapNum); // ask the server which rocks others have already mined here
  }

  /** Apply a rock mined by ANOTHER player (or the server's join-sync): show it depleted and
   *  replenish it to the same gold/base outcome, so everyone in the cave shares rock state. */
  applyRemoteRock(map: number, tx: number, ty: number, remainingSec: number, goldNext: boolean) {
    if (map !== this.mapNum) return; // only the map we're rendering has rock sprites
    const rock = this.rocks.get(`${tx},${ty}`);
    if (!rock || rock.depletedUntil > Date.now() || remainingSec <= 0) return; // unknown / already down
    this.deplete(rock, remainingSec, goldNext);
  }

  /** The pickaxe actually used: sticky selection if owned + level-met; else the best
   *  usable one; if the selection is owned but under-level, refuse with a chat error. */
  private activePick(lvl: number): Pickaxe | null {
    // the first pickaxe in the bag, as with rods
    const pick = firstPick(player.bag);
    if (!pick) { showToast("You don't have a pickaxe."); return null; }
    if (lvl < pick.reqLevel && !staffPass()) {
      addSystemLine([{ t: `You need Mining Lv ${pick.reqLevel} to use the ${pick.name}, the first pickaxe in your bag. Click another pickaxe in your bag to put it first.`, c: "red" }], "system");
      return null;
    }
    return pick;
  }

  /** Hold the "using" body pose facing the rock + loop the pickaxe swing overlay. */
  private minePose() {
    const f = fishLineFrame(this.facing);
    this.player.anims.stop();
    // Stand on the ground for the swing: drop any mount lift now so the pose and the
    // pickaxe align this frame (the mount block hides the mount sprite next frame).
    this.player.setOrigin(0.5, PLAYER_ORIGIN_Y);
    this.player.setFrame(`${this.charKey}_${f}`);
    this.minePick.setPosition(this.player.x, this.player.y + MINE_PICK_OY).setVisible(true).play(`mine-${this.facing}`);
  }
  private hideMinePick() { this.minePick.setVisible(false); this.minePick.anims.stop(); }


  /** Start auto-mining the rock we face: gate on replenish/pickaxe/level, then swing on a
   *  timer, filling the bar a little more each swing (faster the longer you mine), until it
   *  tops off → the rock breaks. Faithful to the original (no timing minigame). */
  private mine(rock: RockInst) {
    if (this.mining) return;
    if (rock.depletedUntil > Date.now()) {
      addSystemLine([{ t: "This rock has been mined — give it time to replenish.", c: "gray" }], "system");
      return;
    }
    const lvl = miningLevel();
    const pick = this.activePick(lvl);
    if (!pick) return;
    const req = rockReqLevel(rock.rarity, rock.base);
    if (lvl < req && !staffPass()) { addSystemLine([{ t: `You need Mining Lv ${req} to mine a ${rock.rarity} Rock.`, c: "red" }], "system"); return; }
    const def = ROCKS[rock.rarity];
    this.mining = true;
    this.mp?.beginRock(this.map.name, rock.tx, rock.ty);
    this.mineFill = 0; this.mineSwings = 0;
    this.minePose();
    const hits = Math.max(2, rockHits(def, lvl, pick)); // baseline swings (gear/level-scaled)
    this.mineTimer = this.time.addEvent({
      delay: mineSpeedMs(lvl, pick), loop: true, // swing cadence: better gear/level = faster
      callback: () => {
        this.mineSwings++;
        this.mineFill += (1 / hits) * (1 + this.mineSwings * 0.15); // progresses faster the longer you mine
        if (this.mineFill >= 1) { this.stopMining(); void this.resolveMineReward(rock, pick); }
      },
    });
  }

  /** Tear down the mining session (swing + timer). `cancelled` = walked away (no reward). */
  private stopMining(cancelled = false) {
    this.mineTimer?.remove(); this.mineTimer = undefined;
    this.hideMinePick();
    this.mining = false;
    this.animatePlayer(this.facing, false);
    if (cancelled) addSystemLine([{ t: "You stop mining.", c: "gray" }], "system");
  }

  /** The swing timer finished: the server breaks the rock and says what came of it. */
  private async resolveMineReward(rock: RockInst, pick: Pickaxe) {
    const mapName = this.map.name;
    const r = await this.mp?.breakRock(mapName, rock.tx, rock.ty, rock.rarity, pick.name);
    if (!r || r.error) { if (r?.error) addSystemLine([{ t: r.error, c: "red" }], "system"); return; }
    for (const { item, qty } of r.items) addItem(item, qty);
    applyMiningXp(r.miningXp);
    if (r.mineLle) player.mineLle = r.mineLle; // the Regis' LLE is the server's count
    runAchievementCheck(); // Miner achievements
    addSystemLine([{ t: `You mined ${r.gemQty > 1 ? r.gemQty + "× " : ""}${r.gem}! +${r.xp} Mining XP`, c: "green" }], "system");
    if (r.item) addSystemLine([{ t: `You also found a ${r.item}!`, c: "gold" }], "system");
    for (const sh of r.shards) addSystemLine([{ t: `You unearthed a ${sh}!`, c: "gold" }], "system");
    if (this.map.name !== mapName) return; // walked off while the answer was on its way
    this.deplete(rock, r.respawnSec, r.goldNext);
    if (r.encounter) {
      addSystemLine([{ t: "A wild Pokémon burst out of the rock!", c: "blue" }], "system");
      this.startEncounter({ ...r.encounter, shiny: false } as ReturnType<typeof rollEncounter>);
    }
  }

  /** Show the depleted sprite + schedule replenish (as `goldNext` ? Gold : its base rock). */
  private deplete(rock: RockInst, respawnSec: number, goldNext: boolean) {
    rock.depletedUntil = Date.now() + respawnSec * 1000;
    if (rock.img.active) rock.img.setTexture("rock_Depleted");
    this.time.delayedCall(respawnSec * 1000, () => {
      rock.rarity = goldNext ? "Gold" : rock.base;
      rock.depletedUntil = 0;
      if (rock.img.active) rock.img.setTexture(`rock_${rock.rarity}`);
    });
  }

  private tileValue(x: number, y: number): number {
    // We now connect to the world BEFORE the first map is built (so the save can tell us WHICH
    // map to build), which means remote-player events can land while there is no map yet.
    // Report "solid" until there is one — nothing acts on it during loading anyway.
    if (!this.map) return 1;
    return this.activeCollision()[y]?.[x] ?? 1;
  }

  /** Interact with Oak's Lab Poké Ball pedestal: choose a starter (only after
   *  Professor Oak has explained things, and only if you don't already have one). */
  private tryStarter() {
    if (player.hasStarter) { showToast("The Poké Balls here are empty now.", 1800); return; }
    if (!this.talkedToOak) { this.startDialogue("", ["Maybe I should talk to Professor Oak first."]); return; }
    showStarterSelect(KANTO_STARTERS, (s) => this.giveStarter(s));
  }

  /** Grant the chosen starter (Lv 5, with its original signature move), flip the
   *  ReceivedStarter flag (which unlocks Pallet Town's exits), and let Oak see you off. */
  private async giveStarter(s: StarterChoice) {
    // The SERVER builds it (server/src/starter.ts): once, with its signature move and its own
    // shiny roll. This asks and mirrors the answer.
    if (this.pickingStarter || player.hasStarter) return;
    this.pickingStarter = true;
    saveNow();
    let r: { mon?: any; error?: string };
    try { r = await this.mp.askMon("starter", { species: s.key }); } finally { this.pickingStarter = false; }
    if (r.error || !r.mon) { showToast(r.error ?? "Professor Oak is busy. Try again.", 2400); return; }
    addToParty(r.mon);
    player.hasStarter = true;
    refreshPartyBar();
    this.updateHud();
    this.refreshFollower(true);
    saveNow();
    this.startDialogue("Professor Oak", [
      `So, you chose ${species(s.key)?.name ?? s.name}! A fine choice.`,
      "Your very own Pokémon adventure is about to unfold! Go on, the world is waiting!",
    ]);
  }

  /** Admin /encounter tool: start a wild battle with a chosen species RIGHT NOW, on THIS
   *  client only. Legendaries use the legendary level + the server fires their purple
   *  global notice; everything else is flagged ExtremelyRare so the yellow notice fires.
   *  Runs only for the admin who typed it — it never touches anyone else's encounters. */
  forceEncounter(sp: string, shiny: boolean): string {
    if (this.encountering) return "Finish the current battle first.";
    const legendary = isLegendary(sp);
    const level = legendary ? legendaryLevel(sp) : 50;
    this.startEncounter({ species: sp, level, shiny, elite: false, rarity: "ExtremelyRare" } as ReturnType<typeof rollEncounter>);
    return `Encountering ${shiny ? "shiny " : ""}${species(sp)?.name ?? sp} (Lv ${level}${legendary ? ", legendary" : ""})…`;
  }

  private maybeWildEncounter() {
    if (this.noclip) return; // /wtw also suppresses wild encounters (this client only)
    if (this.repelSteps > 0) return; // a Repel is active — no wild encounters
    const v = this.tileValue(this.tileX, this.tileY);
    // Surfing over open water rolls SURF encounters; walking in tall grass rolls GRASS
    // ones. (Underwater/dive maps have their own flow — no surf rolls there.)
    const method: "surf" | "grass" | null =
      (this.surfing && isWater(v) && !this.map.isUnderwater) ? "surf" : isGrass(v) ? "grass" : null;
    if (!method) return;
    const swarm = this.mp?.swarmTiers(this.map.name) ?? undefined; // active Swarm species (if any)
    const swarmLand = !!swarm && method === "grass";                // Swarm effects are LAND-only
    // Lead ability tweaks the encounter rate (Illuminate ×2 / Stench ×0.5, abilities.ts); a Swarm adds
    // +25% encounter frequency on land. Lures pull a matching type into the roll.
    if (!grassEncounterRolls(encounterRateMult() * (swarmLand ? SWARM_ENCOUNTER_MULT : 1))) return;
    // WHICH Pokémon appears, and every legendary, is the SERVER's roll (server/src/encounter.ts,
    // security 2026-12-08): this roll is only a stand-in for the moment before its answer, and says
    // whether anything lives here at all. The legendaries and their LLE counters are the server's.
    const roll = rollEncounter(this.map.name, this.map.region, method, lureType(),
      encounterBoost(this.mp?.mapHasHoney(this.map.name)) * this.caveTierBoost(),
      shinyBoost(this.mp?.mapHasLure(this.map.name), swarmLand) * this.caveShinyBoost(),
      this.levelBand(), swarm);
    const legend = roll ? null : legendariesHere(this.map.name, this.map.region)[0];
    this.startEncounter(roll ?? (legend ? { species: legend, level: legendaryLevel(legend), shiny: false, elite: false, rarity: "ExtremelyRare" } : null), swarmLand, undefined, method);
  }

  // (Wild legendaries, their lures and LLE counters are rolled by the SERVER now: server/src/encounter.ts.)

  /** The original tall-grass rustle: a 3-frame effect at the player's feet that
   *  plays when a player steps onto a TallGrass tile. Rendered just above the
   *  player so the bright blades brush their legs. Reused for the local player
   *  AND remote players (multiplayer-synced purely from position). */
  spawnGrassRustle(tx: number, ty: number) {
    // Caves + buildings reuse grass-value floor tiles for encounters → no rustle there, only
    // real outdoor tall grass. Some cave maps are mislabeled (isCave=false), so ALSO treat the
    // rock battle background as a cave — it's used only by caves/dungeons, never by routes/forests.
    if (this.map.isCave || this.map.isIndoors || this.map.battleBg === "rock") return;
    if (!this.textures.exists("grass_0")) return;
    const w = tileToWorld(tx, ty);
    const fx = this.add.image(w.x, w.y, "grass_0").setOrigin(0.5, 1).setDepth(11);
    // The blades stay "up" for ~one full walk step (300ms/tile) so the rustle reads
    // as a continuous brush while moving — like the original — then settle over the
    // next ~170ms. (Was 100ms/frame, which looked too quick / flickery.)
    this.time.delayedCall(270, () => { if (fx.active) fx.setTexture("grass_1"); });
    this.time.delayedCall(380, () => { if (fx.active) fx.setTexture("grass_2"); });
    this.time.delayedCall(470, () => { if (fx.active) fx.destroy(); });
  }

  /** The wild level band for THIS map. The seasonal event maps scale to the player's own
   *  party (they are open to everyone for two weeks a year, so no fixed band fits); every
   *  other map keeps its FireRed/region band. */
  private levelBand(): [number, number] {
    // The original's guide: "The Pokémon spawn at level 80" (its legends: see LEGENDARY level).
    if (this.map.name === ALTERING_CAVE) return [ALTERING_WILD_LEVEL, ALTERING_WILD_LEVEL];
    if (isBoostedWorld(this.map.name)) return [PILLAR_WILD_LEVEL, PILLAR_WILD_LEVEL]; // the original: all Lv100, there and on the generation maps
    if (this.map.name === WATER_TEMPLE) return WATER_TEMPLE_LEVELS; // the original: 110-115
    return eventLevelBand(this.map.name) ?? wildLevelBand(this.map.name, this.map.region);
  }

  /** In the Altering Cave everything but the Common tier is 1.3× likelier, and shinies 1.1×. */
  private get inAlteringCave(): boolean { return this.map.name === ALTERING_CAVE; }
  private caveTierBoost(): number { return this.inAlteringCave ? ALTERING_TIER_BOOST : 1; }
  private caveShinyBoost(): number { return this.inAlteringCave ? ALTERING_SHINY_BOOST : 1; }

  private startEncounter(wild: ReturnType<typeof rollEncounter>, swarmLand = false, fish?: { perfect: boolean; rod: string; ms?: number }, method?: "grass" | "surf") {
    if (!wild || !player.party.length) return;
    // The battle screen marks it seen once the server has said which Pokémon it really is.
    const t0 = { species: wild.species, level: wild.level, shiny: wild.shiny, elite: wild.elite };
    this.encountering = true;
    this.player.play(this.anim("idle", this.facing), true);
    this.follower?.rest(); // stop the follower's walk anim too (update() bails while encountering)
    this.cameras.main.flash(260, 250, 250, 255); // classic encounter flash
    playMusic("battle");
    startBattle(this.mp?.colyseusRoom, 0, { team: [t0], rarity: wild.rarity, region: this.map.region, map: this.map.name, swarm: swarmLand, fish, method }, (result, data) => {
      this.encountering = false;
      playMusic(areaTrack(this.map.name));
      this.updateHud();
      if (result === "whiteout") { this.fishingSession = false; this.mp?.sendFishing(false); this.whiteout(); return; }
      if (result === "win" || result === "caught") {
        for (const line of applyQuestBook(data?.quests)) addSystemLine(line, "system"); // quest progress: counted by the server
        // What it left behind. The server rolled all of it (server/src/wilddrops.ts) and has already
        // put it in the stored bag; this mirrors it and says so.
        const shards: string[] = data?.shards ?? [];
        for (const s of shards) addItem(s, 1);
        if (shards.length) addSystemLine([{ t: `You found ${shards.join(" + ")}!`, c: "green" }], "system");
        const paid: { item: string; qty: number } | null = data?.season ?? null;
        if (paid) {
          addItem(paid.item, paid.qty);
          addSystemLine([{ t: `You collected ${paid.qty}× ${paid.item}!`, c: "gold" }], "system");
        }
        const drops: string[] = data?.drops ?? [];
        for (const it of drops) addItem(it);
        if (drops.length) {
          const who = species(t0.species)?.name ?? t0.species;
          const count = new Map<string, number>();
          for (const it of drops) count.set(it, (count.get(it) ?? 0) + 1); // an Elite's five balls read "5× Nest Ball"
          addSystemLine([{ t: `The wild ${who} dropped ${[...count].map(([it, n]) => (n > 1 ? `${n}× ${it}` : it)).join(" + ")}!`, c: "gold" }], "system");
        }
      }
      // Continuous fishing: after a fishing encounter resolves, auto re-cast (only a
      // missed minigame ends the session). Grass encounters never set fishingSession.
      if (this.fishingSession) this.recast();
    });
  }

  /** A quest NPC. New: their own lines, then the offer and a Yes/No. Active: a progress line.
   *  Goal met: the completion lines, then the reward. Done: a closing line (a daily quest is "new"
   *  again on the next server day, and its NPC offers it afresh). */
  private talkQuest(npc: MapNpc, q: QuestDef) {
    const name = npc.name || npc.npcType;
    if (!QUESTS_OPEN) { // quests are closed (shared quests.ts): the NPC only has their own words
      const own = npcLines(npc, []);
      return this.startDialogue(name, own.length ? own : ["Sorry, I have nothing for you right now."]);
    }
    const phase = questPhase(q);
    if (phase === "new") {
      this.dialogueThen(name, [...npcLines(npc, []), ...q.offer], () =>
        confirmDialog(q.ask, async () => {
          // The server keeps the quest record (server/src/quests.ts); this asks it and mirrors the answer.
          const r = await this.mp.quest("accept", q.id);
          applyQuestBook(r.quests);
          if (r.error) return showToast(r.error, 2400);
          addSystemLine([{ t: `Quest accepted: ${q.title}. ${q.goal.label}.`, c: "gold" }], "system");
        }));
    } else if (phase === "active") {
      this.startDialogue(name, questLines(q, q.progress));
    } else if (phase === "ready") {
      this.dialogueThen(name, q.complete, async () => {
        // The server checks the count and pays the reward into the stored bag; this mirrors it.
        const r = await this.mp.quest("complete", q.id);
        if (r.error || !r.reward || !r.quests) { applyQuestBook(r.quests); return showToast(r.error ?? "The quest couldn't be completed.", 2400); }
        const got = r.reward;
        questPaid(q, r.quests, got);
        addSystemLine([{ t: `Quest complete: ${q.title}! You received ${got.map((r) => `${r.qty}× ${r.item}`).join(" + ")}.`, c: "gold" }], "system");
        showToast(`Quest complete: ${q.title}`, 2200);
      });
    } else {
      this.startDialogue(name, q.after());
    }
  }

  /** Talk to a gym leader / Elite Four member: battle if available, else show status. */
  private tryLeaderBattle(npc: MapNpc) {
    const key = leaderKey(npc, this.map.name);
    if (player.beatenTrainers.has(key)) { // gym already won — never again, and the leader says so (the owner, 2026-12-31)
      this.npcs.face(npc, OPPOSITE[this.facing]);
      const badge = getGym(npc.name, this.map.name)?.badge;
      this.startDialogue(npc.name, [badge ? `You have already defeated me and collected the ${badge} Badge.` : "You have already defeated me."]);
      return;
    }
    // Gym order: you must hold the previous gym's badge before challenging this leader.
    const prereq = GYM_PREREQ[npc.name];
    if (prereq && !isMapBoss(this.map.name) && !player.badges.has(prereq)) {
      this.npcs.face(npc, OPPOSITE[this.facing]);
      showToast(`You need the ${prereq} Badge before you can challenge ${npc.name}!`, 2800);
      return;
    }
    // Defeated in this Elite Four: the whole league is shut for 15 minutes, and then it starts over.
    const league = e4Place(this.map.name)?.league;
    if (league && trainerOnCooldown(leagueKey(league))) {
      this.npcs.face(npc, OPPOSITE[this.facing]);
      showToast(`You were defeated by the Elite Four. You can challenge them again in ${cooldownLabel(leagueKey(league))}.`, 3200);
      return;
    }
    if (trainerOnCooldown(key)) {
      this.npcs.face(npc, OPPOSITE[this.facing]);
      showToast(`${npc.name}: Challenge me again in ${cooldownLabel(key)}.`, 2600);
      return;
    }
    this.startGymBattle(npc);
  }

  /** Talk to a route trainer: battle if off cooldown, else show the rematch timer. */
  private tryRouteTrainer(npc: MapNpc) {
    const key = `t:${this.mapNum}:${npc.x},${npc.y}`;
    if (trainerOnCooldown(key)) {
      this.npcs.face(npc, OPPOSITE[this.facing]);
      showToast(`${npc.name || npc.npcType}: Let's rematch in ${cooldownLabel(key)}!`, 2400);
      return;
    }
    this.startTrainerBattle(npc);
  }

  /** THE BATTLE TOWER.
   *
   *  The floor you are on is `player.towerStreak + 1`, and it is SAVED — walk out whenever you
   *  like and the next trainer is still standing there when you come back. Lose and you are sent
   *  back (to floor 1, or to 101 once you have beaten trainer 100); the Tower Tokens you already
   *  won are always yours.
   *
   *  See shared tower.ts for the rules, which are the original's.
   */
  private get isBattleRoom(): boolean { return this.map.name === "Battle Room"; }
  private get towerFloor(): number { return (player.towerStreak | 0) + 1; }

  /** Put THIS floor's trainer in the middle of the room. The map ships with no NPCs whatsoever, so
   *  he is ours: named for the floor ("Tower Trainer 7", "Battle Tower Tycoon 1", "Kanto Gym Leader Misty"), and re-made after every
   *  win so the next one is already waiting when the player is set back down at the door. */
  private async spawnTowerTrainer(): Promise<void> {
    const foe = towerTrainer(this.towerFloor);
    const put = async (sprite: string) => {
      (this.map as any).npcs = [{
        x: TOWER_TRAINER_TILE[0], y: TOWER_TRAINER_TILE[1], direction: "down",
        npcType: sprite, name: foe.name, isTrainer: false, isGymLeader: false,
        dialogue: [], defeatDialogue: null, questId: -1, customFunction: TOWER_TRAINER_FN, conditions: [], number: 0,
      }];
      await this.npcs.spawn(this.map);
      return !!this.npcs.at(TOWER_TRAINER_TILE[0], TOWER_TRAINER_TILE[1]);
    };
    if (await put(foe.sprite)) return;
    // ⚠ HE DID NOT SPAWN — his sprite sheet doesn't exist, and NpcManager SKIPS an NPC whose sheet
    // is missing. In an ordinary map that costs you a bit of scenery; here it costs the player the
    // FLOOR, because the trainer IS the fight and there is nothing else in the room to talk to.
    // So never let a bad sprite name end the run: fall back to one that certainly ships.
    console.warn(`[tower] no sprite sheet "${foe.sprite}" — falling back to ${TOWER_FALLBACK_SPRITE}`);
    await put(TOWER_FALLBACK_SPRITE);
  }

  /** Talk to him → fight him. */
  private async runBattleTower(): Promise<void> {
    if (this.towerBusy) return;
    // The door already refuses anyone without six, but a Pokémon can be deposited from inside the
    // room via the PC — so check again at the moment it matters.
    if (player.party.length < TOWER_TEAM_SIZE) {
      showToast(`The Battle Tower is a full ${TOWER_TEAM_SIZE}-on-${TOWER_TEAM_SIZE}. Bring six Pokémon.`, 2400);
      return;
    }
    this.towerBusy = true;

    const n = this.towerFloor;
    const foe = towerTrainer(n);

    healParty();  // a free heal before every floor: a long run should be a test of the TEAM, not of
    refreshPartyBar(); // how many Potions you packed.

    addSystemLine([{ t: foe.boss
      ? `Battle Tower floor ${n} — ${foe.name} steps up!`
      : `Battle Tower floor ${n} — ${foe.name} wants to battle!`, c: foe.boss ? "gold" : "white" }], "system");

    this.encountering = true;
    this.cameras.main.flash(260, 250, 250, 255);
    playMusic("battle");

    startBattle(this.mp?.colyseusRoom, 0, {
      team: [],                // his six are the server's to pick (server/src/towerbattle.ts)
      trainer: true,
      trainerName: foe.name,
      region: this.map.region,
      boss: foe.boss,
      // ★ Everything fights at 100 — his six AND yours — and none of it sticks. No EXP, no EVs, no
      //   money: the tower pays in Tower Tokens and nothing else. See FoeDesc.exhibition.
      flatLevel: TOWER_LEVEL,
      exhibition: true,
    }, (result) => {
      this.encountering = false;
      playMusic(areaTrack(this.map.name));
      this.towerBusy = false;
      healParty();             // whatever happened up there, your real team comes down unharmed
      refreshPartyBar();

      // Where the run stands now is the original's rule (shared towerAfter); the server applies the
      // same one to the stored save, and this mirrors it.
      const after = towerAfter(n - 1, player.towerBest | 0, result === "win");
      player.towerStreak = after.towerStreak;
      player.towerBest = after.towerBest;

      if (result !== "win") {
        scheduleSave();
        addSystemLine([{ t: after.towerStreak >= TOWER_LOOP
          ? `${foe.name} beat you on floor ${n}. You are sent back to floor ${TOWER_LOOP + 1}; your Tower Tokens are yours to keep.`
          : `${foe.name} beat you on floor ${n}. You are sent back to floor 1; your Tower Tokens are yours to keep.`, c: "red" }], "system");
        void this.warpToTowerLobby();
        return;
      }

      const reward = towerReward(n);
      addItem("Tower Token", reward);
      scheduleSave();

      const next = after.towerStreak + 1;
      addSystemLine([{ t: n >= TOWER_TOP
        ? `${foe.name} DEFEATED! You have cleared floor ${TOWER_TOP}, the top of the tower: ${reward} Tower Tokens. The climb begins again at floor ${next}.`
        : foe.boss
          ? `${foe.name} DEFEATED! Floor ${n} cleared: ${reward} Tower Tokens. On to floor ${next}.`
          : `Floor ${n} cleared! ${reward} Tower Token${reward === 1 ? "" : "s"}. On to floor ${next}.`,
        c: "gold" }], "system");

      // Back to the door, and the NEXT floor's trainer is already standing in the middle. Walking
      // out from here is how you stop — the floor is saved, so you resume on it.
      void this.nextTowerFloor();
    });
  }

  /** After a win: set the player back down at the door and put the next trainer in the middle. */
  private async nextTowerFloor(): Promise<void> {
    if (!this.isBattleRoom) return;              // they left mid-animation — fine, the floor is saved
    this.tileX = TOWER_DOOR_TILE[0];
    this.tileY = TOWER_DOOR_TILE[1];
    const w = tileToWorld(this.tileX, this.tileY);
    this.player.setPosition(w.x, w.y);
    this.facing = "up";
    this.player.play(this.anim("idle", "up"), true);
    this.cameras.main.centerOn(w.x, w.y);
    this.refreshFollower(true);
    this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
    await this.spawnTowerTrainer();
  }

  /** Back down to the tower lobby — after a loss. */
  private async warpToTowerLobby(): Promise<void> {
    const lobby = this.mapIndex["Kanto Battle Tower"];
    if (lobby) await this.loadMap(lobby, 16, 3);
  }

  /** Challenge a gym leader / Elite Four member (interact-triggered): walk up and
   *  talk → pre-battle dialogue → battle → win = after-battle dialogue + badge +
   *  ₽ reward (chat); loss = warp to the last Pokémon Center. */
  private async startGymBattle(npc: MapNpc) {
    if (!player.party.length) { showToast("You have no Pokémon to battle with!", 2200); return; }
    const gym = getGym(npc.name, this.map.name);
    const tname = npc.name;
    this.npcs.face(npc, OPPOSITE[this.facing]);
    this.encountering = true;
    this.player.play(this.anim("idle", this.facing), true);
    // Pre-battle dialogue (popup dialogue box) → then the battle begins.
    if (npc.dialogue?.length) await this.dialogueAsync(tname, npc.dialogue);
    this.cameras.main.flash(260, 250, 250, 255);
    playMusic("battle");
    startBattle(this.mp?.colyseusRoom, 0, { team: gym.team, trainer: true, trainerName: tname, region: this.map.region, boss: true, map: this.map.name, npcAt: { x: npc.x, y: npc.y } }, (result, data) => {
      this.encountering = false;
      playMusic(areaTrack(this.map.name));
      // An Elite Four member by name, OR any boss standing in a map-specific Elite Four arena
      // (the Johto E4's Koga shares his name with the Fuchsia GYM leader, so name alone lies).
      const elite = isEliteFour(npc.name) || isMapBoss(this.map.name);
      const key = leaderKey(npc, this.map.name);
      const league = e4Place(this.map.name)?.league;
      // The server would not start it (bosslock.ts): still waiting after a defeat, or an Elite Four
      // room reached without the rooms before it. It says why; a league shows the trainer out.
      const lock = result === "run" ? data?.bossLock : undefined;
      if (lock) {
        if (lock.until > Date.now()) { if (lock.league) lockLeague(lock.league, lock.until); else player.trainerCooldowns[key] = lock.until; }
        addSystemLine([{ t: String(lock.text), c: "gold" }], "system");
        if (lock.out) this.whiteout(); else showToast(String(lock.text), 3200);
        return;
      }
      if (result === "whiteout") {
        // Defeated: 15 minutes before a retry. A Gym Leader: just him. The Elite Four: the whole
        // league, and the run is over, so it is fought from the first room again.
        if (league) {
          lockLeague(league);
          addSystemLine([{ t: "You were defeated by the Elite Four. You can challenge them again in 15 minutes, starting from the first room.", c: "gold" }], "system");
        } else {
          setTrainerCooldown(key, elite ? COOLDOWN.eliteLoss : COOLDOWN.gymLoss);
          addSystemLine([{ t: `You were defeated by ${tname}. You can challenge ${tname} again in 15 minutes.`, c: "gold" }], "system");
        }
        this.whiteout(); return;
      }
      if (result === "win") {
        // Gym win = permanent (never rebattle); Elite Four win = 30-min rematch cooldown.
        if (elite) {
          setTrainerCooldown(key, COOLDOWN.elite);
          // Beating an Elite Four member pays NOTHING but the win itself — no Elite Tokens. It never
          // did in the real games, and it shouldn't here.
        } else player.beatenTrainers.add(key);
        // Regional Champion wins grant the roaming-legendary ticket (re-obtainable: beat again
        // if you no longer have it). Hoenn Champion → Eon Ticket; Sinnoh Champion → Lunar Ticket.
        // ★ The SERVER decides and pays these (server/src/trainerdrops.ts): it ran the battle, and
        //   it has already put the item in the stored bag. This mirrors it and says so.
        const keyItem: string | undefined = data?.keyItem;
        if (keyItem) addItem(keyItem, 1);
        mirrorEventDrops(data);
        // The Champion's Mega Stone, the first time (paid by the server; mirrored here).
        if (data?.championStone) { addItem(data.championStone, 1); addSystemLine([{ t: `The Champion gave you a ${String(data.championStone).replace(" (untradeable)", "")}!`, c: "gold" }], "system"); }
        if (keyItem === "Eon Ticket") addSystemLine([{ t: "You received the Eon Ticket! Use it to see where Latias & Latios are roaming today.", c: "gold" }], "system");
        if (keyItem === "Lunar Ticket") addSystemLine([{ t: "You received the Lunar Ticket! Use it to see where Uxie, Mesprit & Azelf are roaming today.", c: "gold" }], "system");
        if (keyItem === "Silph Scope") addSystemLine([{ t: "Team Rocket's Boss dropped the Silph Scope!", c: "gold" }], "system");
        // Story-progress flags for map conditions (elevators, gated stairs/warps).
        if (npc.name === "Giovanni") setFlag("beatGiovanni"); // Rocket Hideout / Viridian Gym boss
        // Beating a Champion earns that region's beat<Region>E4 flag — keyed by their ARENA,
        // not their name: Lance is the Kanto Elite Four's 4th member AND the Johto Champion.
        // These flags gate the world (beatKantoE4 opens Route 26 into Johto; beatJohtoE4 opens
        // Route 28 through Mt Silver) and drive the Champion achievements.
        const champion = championFlag(this.map.name);
        if (champion) {
          const firstTime = !hasFlag(champion); // the Elite Four is re-battleable — only herald it once
          setFlag(champion);
          addSystemLine([{ t: `You are the ${this.map.region} Champion!`, c: "gold" }], "system");
          // Toppling a region's Elite Four is the rarest thing a trainer does — the whole server
          // hears about it, once, the first time.
          if (firstTime) this.mp?.colyseusRoom?.send("notice:champion", { region: this.map.region });
          // Taking the Kanto title is what stirs the Kanto legendaries. Tell the player, or the
          // unlock is invisible: nothing in the world announces itself and they would never know
          // to go looking.
          if (firstTime && champion === "beatKantoE4") {
            addSystemLine([{ t: "The Legendary Pokémon of Kanto have stirred!", c: "purple" }], "system");
            addSystemLine([{ t: "Articuno, Zapdos, Moltres, Mew and Mewtwo can now be encountered.", c: "purple" }], "system");
          }
        }
        runAchievementCheck(); // Champion achievements
        // Gym prize money is granted SERVER-SIDE on the verified win and pushed
        // back via "econ" (see WorldScene.onEcon) — never added on the client.
        // Mossdeep: "we have to battle both Liza and Tate ... to get the badge" (the walkthrough).
        const twin = TWIN_LEADERS[npc.name];
        if (twin) player.flags.add(twin);
        const badgeNow = !!gym.badge && twinsBeaten(npc.name, [...player.flags]);
        if (badgeNow) earnBadge(gym.badge!);
        else if (twin) addSystemLine([{ t: "Beat the other twin too for the Mind Badge.", c: "gold" }], "system");
        // After-battle dialogue (popup dialogue box); badge + perk + the ₽ reward
        // (green chat line from battle-ui) are local-only chat notices.
        // The Elite Four is a gauntlet of one-boss rooms that the map data never links: only
        // the FIRST room has an entrance. Beating the boss carries you onward (for Kanto, into
        // the "_2" copy of the room where the member steps aside and the north door is open),
        // and beating a Champion shows you out of their exit-less room. See elitefour.ts.
        const onward = eliteFourAdvance(this.map.name);
        this.dialogueThen(tname, npc.defeatDialogue?.length ? npc.defeatDialogue : [`${tname}: You're strong! Well done.`], () => {
          if (onward) this.doWarp({ x: 0, y: 0, targetMap: onward.map, tarX: onward.x, tarY: onward.y, conditions: [] } as unknown as MapExit);
        });
        if (badgeNow) addSystemLine([{ t: `You received the ${gym.badge} Badge!`, c: "gold" }], "system");
        if (gym.badge === "Soul" && badgeNow) addSystemLine([{ t: "You can now use Surf outside of battle!", c: "green" }], "system");
      }
      this.updateHud();
    });
  }

  /** Story-boss battle (Rocket Hideout / Silph Co Giovanni): his own faithful team,
   *  NO badge gate and NO "already beaten" lock — each appearance is a separate fight.
   *  Win grants the reward/flag his presence condition keys off, so he flees on the next
   *  NPC re-spawn. Loss warps to the last Pokémon Center. Prize ₽ is server-side (trainer). */
  private async tryStoryBoss(npc: MapNpc, boss: StoryBoss) {
    if (!player.party.length) { showToast("You have no Pokémon to battle with!", 2200); return; }
    const tname = npc.name;
    this.npcs.face(npc, OPPOSITE[this.facing]);
    this.encountering = true;
    this.player.play(this.anim("idle", this.facing), true);
    this.follower?.rest();
    if (npc.dialogue?.length) await this.dialogueAsync(tname, npc.dialogue);
    this.cameras.main.flash(260, 250, 250, 255);
    playMusic("battle");
    // An event boss (Frosty) scales to the player's party; every other story boss keeps the
    // fixed levels the original gave him.
    const scaled = boss.scaleToParty !== undefined ? eventBossLevel(boss.scaleToParty) : undefined;
    const team = boss.team.map((t) => ({ species: t.species, level: scaled ?? t.level, shiny: !!t.shiny }));
    startBattle(this.mp?.colyseusRoom, 0, { team, trainer: true, trainerName: tname, region: this.map.region, boss: true, map: this.map.name, npcAt: { x: npc.x, y: npc.y } }, async (result, data) => {
      this.encountering = false;
      playMusic(areaTrack(this.map.name));
      if (result === "whiteout") { this.whiteout(); return; }
      if (result === "win") {
        if (npc.defeatDialogue?.length) this.startDialogue(tname, npc.defeatDialogue);
        else addSystemLine([{ t: `${tname} was defeated!`, c: "green" }], "system");
        if (boss.flag) setFlag(boss.flag);
        if (data?.keyItem) addItem(data.keyItem, 1); // his reward: paid by the server, mirrored here
        mirrorEventDrops(data);
        if (boss.rewardMsg) addSystemLine([{ t: boss.rewardMsg, c: "gold" }], "system");
        runAchievementCheck();
        saveNow();
        await this.npcs.spawn(this.map); // re-evaluate presence conditions → the beaten boss flees
      }
      this.updateHud();
    });
  }

  /** Route-trainer battle (team reconstructed from sprite class + area level band).
   *  Pre-battle dialogue → battle → win = after-battle dialogue + ₽ reward (chat);
   *  loss = warp to the last PC. Re-battleable for grinding (24h). Reached either
   *  by talking (interact) or after the sight-aggro walk-up (runSightApproach). */
  private async startTrainerBattle(npc: MapNpc) {
    this.follower?.rest(); // choke point for sight + interact battles: never leave it walking
    if (!player.party.length) { showToast("You have no Pokémon to battle with!", 2200); this.encountering = false; return; }
    // Gym-interior trainers use a level band scaled to the gym leader (this.gymBand);
    // route trainers use their area band (from AREAS, inside buildTrainerTeam).
    const team = buildTrainerTeam(this.mapNum, npc as any, this.mapIsGym ? this.gymBand : undefined, this.map.region);
    if (!team.length) { this.encountering = false; return; }
    const key = `t:${this.mapNum}:${npc.x},${npc.y}`;
    const tname = npc.name || npc.npcType || "Trainer";
    this.npcs.face(npc, OPPOSITE[this.facing]);
    this.encountering = true;
    this.player.play(this.anim("idle", this.facing), true);
    // Pre-battle dialogue (popup dialogue box) → then the battle begins.
    if (npc.dialogue?.length) await this.dialogueAsync(tname, npc.dialogue);
    this.cameras.main.flash(260, 250, 250, 255);
    playMusic("battle");
    startBattle(this.mp?.colyseusRoom, 0, { team, trainer: true, trainerName: tname, region: this.map.region, map: this.map.name, npcAt: { x: npc.x, y: npc.y } }, (result, data) => {
      this.encountering = false;
      playMusic(areaTrack(this.map.name));
      if (result === "whiteout") { this.whiteout(); return; }
      void this.npcs.returnToOrigin(npc); // a sight-aggro trainer walks back to its original spot (no-op if it didn't move)
      if (result === "win") {
        setTrainerCooldown(key, COOLDOWN.route); // re-battleable in 24h (no sight-aggro until then)
        // After-battle dialogue (popup dialogue box); the ₽ reward shows as a green
        // chat line (battle-ui), local-only. No defeat line → a short chat result.
        if (npc.defeatDialogue?.length) this.startDialogue(tname, npc.defeatDialogue);
        else addSystemLine([{ t: `${tname} was defeated!`, c: "green" }], "system");
        // Key-item drop (Scientist Chase → Secret Key; the Rocket Grunt guarding the Hideout lift →
        // Lift Key, needed to ride down to Giovanni on BF4). The server decides and pays it
        // (server/src/trainerdrops.ts); this mirrors it.
        const drop: string | undefined = data?.keyItem;
        if (drop) { addItem(drop, 1); addSystemLine([{ t: `${tname} dropped the ${drop}!`, c: "gold" }], "system"); }
      }
      this.updateHud();
    });
  }

  /** Has any un-beaten route trainer just spotted the player? If so, start the
   *  sight-aggro sequence (alert → walk up → battle). */
  private maybeTrainerSight(): boolean {
    if (this.encountering || this.spectator || !(hasTrainerArea(this.mapNum, this.map.region) || this.mapIsGym)) return false;
    for (const npc of ((this.map.npcs ?? []) as MapNpc[])) {
      // Leaders / Elite Four are interact-only (never sight-aggro); shop/nurse NPCs never battle.
      if (!isBattleTrainer(npc, this.map.name) || !conditionsMet((npc as any).conditions)) continue;
      if (trainerOnCooldown(`t:${this.mapNum}:${npc.x},${npc.y}`)) continue; // beaten <24h ago
      if (!this.inTrainerSight(npc)) continue;
      this.encountering = true; // lock input now; the async approach runs below
      void this.runSightApproach(npc);
      return true;
    }
    return false;
  }

  /** What a trainer can move through, read off the tile they are standing on. Three cases, and
   *  the counts across the game say this is the right cut: 846 trainers stand on LAND, 45 stand
   *  on WATER, and just 11 stand on a SOLID tile — five of them "Divers" sitting in a gym pool.
   *  Standing on solid ground is not a placement convention here; it means the trainer is in
   *  something you cannot walk on, so they simply do not move and you come to them. */
  private npcMedium(npc: MapNpc): "land" | "water" | "stuck" {
    const v = this.tileValue(npc.x, npc.y);
    if (isWater(v)) return "water";
    if (isWalkable(v, { surfing: false })) return "land";
    return "stuck";
  }

  /** Can this NPC step onto (x,y)? Judged by the NPC's OWN medium — never the player's.
   *
   *  The approach used to be pathed with this.blocked(), which answers "can the PLAYER walk
   *  here": it reads `surfing: this.surfing`. So the trainer inherited the player's abilities.
   *  Surf past an island and its Bird Keeper strolled out to sea after you; stand beside the
   *  Cerulean pool and the Diver climbed out and walked over the tiles. One bug, both ways. */
  private npcBlocked(x: number, y: number, medium: "land" | "water" | "stuck"): boolean {
    if (medium === "stuck") return true; // in the pool / on a rock — they go nowhere
    if (x < 0 || y < 0 || x >= this.map.width || y >= this.map.height) return true;
    if (x === this.tileX && y === this.tileY) return true; // never walk onto the player
    if (this.rocks.has(`${x},${y}`)) return true;
    const v = this.activeCollision()[y]?.[x];
    if (v == null || isTree(v) || isSnorlax(v)) return true;
    // The terrain test, from the NPC's point of view — NOT the player's.
    if (medium === "water" ? !isWater(v) : !isWalkable(v, { surfing: false })) return true;
    return this.npcs?.blocks(x, y) ?? false;
  }

  /** Walk the player `steps` tiles in `dir` as part of a cutscene, stopping early if something
   *  blocks the way. Deliberately NOT beginStep(): that lands in onStepComplete, which fires
   *  warps and wild encounters, and we are mid-approach. The mount and the follower keep up on
   *  their own — update() syncs them before it bails on `encountering`. */
  private async walkPlayerToward(dir: Direction, steps: number) {
    const [dx, dy] = DELTA[dir] ?? [0, 0];
    for (let i = 0; i < steps; i++) {
      const nx = this.tileX + dx, ny = this.tileY + dy;
      if (this.blocked(nx, ny)) break; // our own rules this time
      const from = { x: this.tileX, y: this.tileY };
      this.tileX = nx; this.tileY = ny;
      this.facing = dir;
      this.moving = true;
      const dur = this.moveDuration();
      this.animatePlayer(dir, true);
      this.refreshFollower(false);
      this.follower?.stepTo(from, dur, ny);
      this.mp?.send(this.mapNum, nx, ny, dir, true);
      const dest = tileToWorld(nx, ny);
      await new Promise<void>((res) =>
        this.tweens.add({ targets: this.player, x: dest.x, y: dest.y, duration: dur, onComplete: () => res() }));
    }
    this.moving = false;
    this.follower?.rest();
    this.updateSurfState(); // we may have come ashore / put out to sea on the way
  }

  /** The sight-aggro cinematic: a "!" pops over the trainer, the gap between you closes, then
   *  the normal trainer battle (pre-dialogue) runs.
   *
   *  WHO closes the gap: the trainer walks as far as their OWN terrain allows, and the player
   *  covers whatever is left. Normally the trainer can make the whole trip and the player never
   *  moves — that path is unchanged. But a trainer on an island cannot swim out to a surfing
   *  player, and a gym swimmer cannot climb out of the pool; there, the one who CAN make the
   *  trip is the player. If both are stuck (you on the shore, them in the water) each closes in
   *  as far as they can and you meet across the water's edge. */
  private async runSightApproach(npc: MapNpc) {
    // A sight-aggro stop freezes the player mid-step, but update() bails while
    // encountering, so the normal "released keys → idle" path never runs — the player
    // AND the follower would keep looping their walk anim through the "!" pause and the
    // trainer's walk-up. Settle both to idle the instant the trainer stops us.
    this.player.play(this.anim("idle", this.facing), true);
    this.follower?.rest();
    const [dx, dy] = DELTA[npc.direction as Direction] ?? [0, 0];
    // How many tiles away the player stands along the trainer's facing line.
    let k = 0;
    for (let i = 1; i <= 4; i++) { if (npc.x + dx * i === this.tileX && npc.y + dy * i === this.tileY) { k = i; break; } }
    this.npcs.setAlert(npc, true);
    await this.delay(650);
    this.npcs.setAlert(npc, false);

    // How far the trainer can actually come, over their own ground.
    const medium = this.npcMedium(npc);
    const want = Math.max(0, k - 1); // tiles needed to end up right in front of the player
    let canWalk = 0;
    while (canWalk < want && !this.npcBlocked(npc.x + dx * (canWalk + 1), npc.y + dy * (canWalk + 1), medium)) canWalk++;
    if (canWalk > 0) await this.npcs.walkToward(npc, canWalk, (x, y) => this.npcBlocked(x, y, medium));

    // Whatever the trainer couldn't cross, we close ourselves.
    const gap = want - canWalk;
    if (gap > 0) await this.walkPlayerToward(OPPOSITE[npc.direction as Direction] ?? this.facing, gap);

    // Face the trainer, then run the battle (which plays the pre-battle dialogue).
    this.facing = OPPOSITE[npc.direction as Direction] ?? this.facing;
    this.player.play(this.anim("idle", this.facing), true);
    await this.startTrainerBattle(npc);
  }

  /** Player within a trainer's line of sight: in front, ≤4 tiles, unobstructed. */
  private inTrainerSight(npc: MapNpc): boolean {
    const [dx, dy] = DELTA[npc.direction as Direction] ?? [0, 0];
    if (dx === 0 && dy === 0) return false;
    for (let k = 1; k <= 4; k++) {
      const sx = npc.x + dx * k, sy = npc.y + dy * k;
      if (sx === this.tileX && sy === this.tileY) return true;
      if (this.blocked(sx, sy)) break; // a wall/obstacle blocks the line of sight
    }
    return false;
  }

  /** All Pokemon fainted: heal up and return to the last Pokemon Center / home. */
  /** Leave Angler's Lake: back to where the Fisherman sent you from, or your last Pokémon Center. */
  private leaveContestLake() {
    const back = player.eventReturn;
    if (back?.map && back.map !== FISH_CONTEST_MAP && this.mapIndex[back.map]) {
      this.doWarp({ x: 0, y: 0, targetMap: back.map, tarX: back.x, tarY: back.y, conditions: [] } as unknown as MapExit);
      return;
    }
    void this.escapeRope();
  }
  /** Escape Rope: warp to the last Pokémon Center WITHOUT healing. */
  private async escapeRope() {
    const h = player.lastHeal;
    this.cameras.main.fadeOut(150);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, async () => {
      await this.loadMap(h.map, h.x, h.y);
      this.facing = "down";
      this.player.play(this.anim("idle", "down"), true);
      this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
      this.rememberPosition();
      this.cameras.main.fadeIn(200);
    });
  }

  /** Vermilion Rope — warp to the Vermilion City Pokémon Center (map 151), but only if you've
   *  healed there before (does NOT change your last-PC respawn). Otherwise, a chat error. */
  private async useVermilionRope() {
    const VERMILION_PC = 151;
    const h = player.visitedHeals?.[VERMILION_PC];
    if (!h) { addSystemLine([{ t: "The Vermilion Rope fizzles — you must visit the Vermilion City Pokémon Center first.", c: "red" }], "system"); return; }
    this.cameras.main.fadeOut(150);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, async () => {
      await this.loadMap(h.map, h.x, h.y);
      this.facing = "down";
      this.player.play(this.anim("idle", "down"), true);
      this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
      this.rememberPosition();
      this.cameras.main.fadeIn(200);
      addSystemLine([{ t: "You used the Vermilion Rope and warped to Vermilion City.", c: "green" }], "system");
    });
  }

  private async whiteout() {
    healParty();
    const h = player.lastHeal;
    showToast("You scurried back to safety…", 1800);
    this.cameras.main.fadeOut(150);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, async () => {
      await this.loadMap(h.map, h.x, h.y);
      this.facing = "down";
      this.player.play(this.anim("idle", "down"), true);
      this.mp?.send(this.mapNum, this.tileX, this.tileY, this.facing, false);
      this.rememberPosition();
      this.cameras.main.fadeIn(200);
    });
  }

  /** Are we standing on a water tile? (surf mount visible, fishing from here). */
  private updateSurfState() {
    this.surfing = isWater(this.tileValue(this.tileX, this.tileY));
    // Blob only when surfing without a renderable surf mount (mount replaces it).
    this.surfBase.setVisible(this.surfing && !mountDef(player.surfMount) && !this.map.isUnderwater);
  }

  /** Cast at adjacent water (or while surfing): pick the active rod, enforce the
   *  area's Fishing-level gate, then after the rod's cast delay either auto-roll
   *  (AFK Rod) or open the hook minigame. */
  private fish() {
    if (this.fishing || this.fishingSession || fishingMinigameActive()) return;
    // No Pokémon, no fishing: a hook starts a battle, and with nobody to send out the battle could
    // not start, which left the trainer standing frozen after the hook (reported 2026-12-24).
    if (!player.party.length) {
      addSystemLine([{ t: "You need a Pokémon before you can fish: whatever you hook has to be battled.", c: "red" }], "system");
      return;
    }
    this.fishingSession = true;
    this.mp?.sendFishing(true); // others render our cast rod
    this.castLine(true);
  }

  /** Cast one line: validate rod/water/area, hold the cast pose, then after the
   *  rod's bite delay open the minigame (AFK auto-rolls). A failed precondition
   *  ends the session cleanly. `initial` gates the one-time cast/unlock messages. */
  private castLine(initial: boolean) {
    if (!this.fishingSession) return;
    const lvl = fishingLevel();
    const rod = this.activeRod(lvl);
    if (!rod) { this.cancelFishing(); return; } // activeRod() messaged why
    const [dx, dy] = DELTA[this.facing];
    const facingWater = isWater(this.tileValue(this.tileX + dx, this.tileY + dy));
    if (!this.surfing && !facingWater) {
      if (initial) showToast("There's no water to fish in here."); // validation → toast
      this.cancelFishing();
      return;
    }
    // Water with no fishing list holds nothing (there is no default water: pokedata.ts). Say so,
    // rather than casting for ever. A fishing legendary's water always has a list of its own.
    if (this.map.name !== FISH_CONTEST_MAP && !hasWild(this.map.name, this.map.region, "fish")) { // (the lake says its own line between contests)
      if (initial) showToast("Nothing lives in this water.");
      this.cancelFishing();
      return;
    }
    // Area Fishing-level gate (self-only chat error; original HasFishingLevel cond).
    const areaReq = fishAreaRequirement(this.map.name, this.map.region);
    if (lvl < areaReq && !staffPass()) {
      addSystemLine([{ t: `You need Fishing Lv ${areaReq} to fish in ${this.map.name}.`, c: "red" }], "system");
      this.cancelFishing();
      return;
    }
    // First time fishing a gated area you qualify for → personal unlock notice.
    if (areaReq > 0 && lvl >= areaReq && !player.fishAreasSeen.has(this.map.name)) {
      player.fishAreasSeen.add(this.map.name);
      scheduleSave();
      addSystemLine([{ t: `You've unlocked fishing in ${this.map.name}! (Fishing Lv ${areaReq})`, c: "gold" }], "system");
    }
    this.fishing = true;
    this.castPose();
    if (initial) addSystemLine([{ t: `You cast the ${rod.name}…`, c: "blue" }], "system");
    // Bite cadence: better rods + higher level shorten it (the "fishing speed").
    const delay = fishingSpeedMs(lvl, rod) + Math.floor(Math.random() * 500);
    this.fishTimer = this.time.delayedCall(delay, () => this.onBite(rod, areaReq));
  }

  /** Hold the "line in the water" pose (body frame 11 + the rod overlay) facing the
   *  water — no looping (fixes the re-throwing flail); the rod is a separate sprite. */
  private castPose() {
    const f = fishLineFrame(this.facing);
    this.player.anims.stop();
    // Stand on the ground for the cast: drop any land-mount lift now so the pose and
    // the rod align this frame (the mount block hides the land mount next frame). No-op
    // while surfing, where the surf mount stays and sets its own height.
    if (!this.surfing) this.player.setOrigin(0.5, PLAYER_ORIGIN_Y);
    this.player.setFrame(`${this.charKey}_${f}`);
    this.fishRod.setFrame(f).setPosition(this.player.x, this.player.y + FISH_ROD_OY).setVisible(true);
  }
  private hideRod() { this.fishRod.setVisible(false); }

  /** The rod actually used: the player's sticky selection if owned + level-met.
   *  If the selection isn't owned, fall back to the best usable rod; if it's owned
   *  but the level is too low, refuse with a self-only chat error. */
  private activeRod(lvl: number): Rod | null {
    // "the F hotkey will use the first fishing rod in your inventory" (the original's guide)
    const rod = firstRod(player.bag) ?? (player.hasRod ? ROD_BY_NAME["Old Rod"] : null);
    if (!rod) { showToast("You don't have a fishing rod."); return null; }
    if (lvl < rod.reqLevel && !staffPass()) {
      addSystemLine([{ t: `You need Fishing Lv ${rod.reqLevel} to use the ${rod.name}, the first rod in your bag. Click another rod in your bag to put it first.`, c: "red" }], "system");
      return null;
    }
    return rod;
  }

  /** A bite: AFK Rod auto-rolls its (low) hook chance; every other rod opens the
   *  Press-Space-to-Hook minigame, where the success-zone width = the hook chance. */
  private onBite(rod: Rod, areaReq: number) {
    if (!this.fishing) return; // cancelled during the delay
    this.fishTimer = undefined;
    const chance = hookChance(rod, leadAbility());
    if (rod.afk) {
      // No minigame to fail → the AFK session just keeps casting.
      if (Math.random() < chance) this.landFish(rod, areaReq, false);
      else this.recast();
      return;
    }
    this.showFishAlert();
    // The server places the bar's zones and judges the press (a perfect hook is its call): ask it
    // first. If it doesn't answer the bar opens anyway, with no perfect hook to be had.
    const bite = ++this.fishBite;
    void (this.mp ? this.mp.askFishBar(chance) : Promise.resolve(null)).then((u) => {
      if (!this.fishing || bite !== this.fishBite) return; // walked away, or cast again, while asking
      runFishingMinigame({
        hookFraction: chance, u: u ?? undefined,
        onResult: (r, ms) => {
          this.fishAlert?.destroy(); this.fishAlert = undefined;
          // A MISS is the only thing that ends the session.
          if (r === "miss") { this.cancelFishing("The Pokémon got away…"); return; }
          this.landFish(rod, areaReq, r === "perfect", ms); // green zone = perfect
        },
      });
    });
  }

  /** Hooked → roll the water encounter, award Fishing XP (rarity/area/shiny/perfect
   *  scaled), then start the battle. */
  private landFish(rod: Rod, _areaReq: number, perfect: boolean, ms?: number) {
    this.fishing = false;
    this.hideRod();
    // What is hooked, the fishing legendaries included (the Altering Cave's, Manaphy, Kyogre), is
    // the SERVER's roll (server/src/encounter.ts): this one is only a stand-in until it answers.
    if (this.map.name === FISH_CONTEST_MAP && !contestRunning()) { this.cancelFishing("Nothing is biting: there is no Fishing Contest right now."); return; }
    const roll = rollEncounter(this.map.name, this.map.region, "fish", undefined,
      encounterBoost(this.mp?.mapHasHoney(this.map.name)) * this.caveTierBoost(),
      shinyBoost(this.mp?.mapHasLure(this.map.name)) * this.caveShinyBoost(), this.levelBand());
    if (!roll) { this.recast(); return; } // empty water here → keep fishing
    if (!player.party.length) { this.cancelFishing("You have no Pokémon to battle it with."); return; } // (the party emptied mid-session)
    roll.level = Math.min(100, roll.level + rod.levelBonus);
    // Fishing XP is the server's to give (server/src/fishing.ts): the battle start tells it this one
    // was hooked, and it answers with "fish:xp" (see onFishXp in create()).
    this.startEncounter(roll, false, { perfect, rod: rod.name, ms }); // sets the idle pose itself; fishing resumes after the battle
  }

  /** Re-cast to continue the session shortly after a non-failing outcome. */
  private recast() {
    if (!this.fishingSession) return;
    this.fishing = false;
    this.time.delayedCall(500, () => this.castLine(false));
  }

  /** Stop the fishing session: clear flags, hide the rod, tell others, rest pose. */
  private cancelFishing(msg?: string) {
    this.fishingSession = false;
    this.fishing = false;
    this.fishTimer?.remove(); this.fishTimer = undefined;
    this.fishAlert?.destroy(); this.fishAlert = undefined;
    this.hideRod();
    this.mp?.sendFishing(false);
    this.animatePlayer(this.facing, false); // back to walk/surf/bike rest pose
    if (msg) addSystemLine([{ t: `${msg}`, c: "gray" }], "system");
  }

  /** Bounce a "!" over the player's head to signal the bite. */
  private showFishAlert() {
    this.fishAlert?.destroy();
    const t = this.add
      .text(this.player.x, this.player.y - 40, "!", {
        fontSize: "26px",
        color: "#ffd84a",
        fontFamily: '"Baloo 2", system-ui, sans-serif',
        fontStyle: "bold",
        stroke: "#23311c",
        strokeThickness: 5,
      })
      .setOrigin(0.5, 1)
      .setDepth(1001);
    this.tweens.add({ targets: t, y: t.y - 8, duration: 200, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    this.fishAlert = t;
  }

  private findSpawn(): { x: number; y: number } {
    const cx = Math.floor(this.map.width / 2);
    const cy = Math.floor(this.map.height / 2);
    for (let r = 0; r < Math.max(this.map.width, this.map.height); r++)
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++) if (!this.blocked(x, y)) return { x, y };
    return { x: cx, y: cy };
  }

  // --- character --------------------------------------------------------

  /** Sort the overhead layer's row-strips against the player.
   *
   *  The layer holds two very different things, and which behaviour is right depends on where
   *  you are standing:
   *
   *   - You are UNDER it — inside Silph Co's archway, beneath a canopy. Then the whole thing
   *     covers you (depth 11), the way it always did. This is the common case: the layer is
   *     mostly buildings, houses and trees you walk behind, and Saffron alone has 1908 walkable
   *     tiles sitting under it.
   *   - You are NOT under it, so anything above your row is something you are standing IN FRONT
   *     of — a fence on the row above — and it drops behind you (9.9, still over the ground,
   *     the trees and the NPCs). Anything on your row or below still covers you.
   *
   *  Row alone cannot separate the two: a fence above you and a building above you are both
   *  "above your row". What separates them is whether there is art on the tile UNDER YOUR FEET.
   *  Sorting on row alone is what made the player show through Silph Co.
   *
   *  Only recomputed when the player changes tile. */
  private updateOverheadDepths() {
    if (!this.overheadStrips.length) return;
    const key = `${this.tileX},${this.tileY}`;
    if (key === this.overheadKey) return;
    this.overheadKey = key;
    const under = this.overheadTiles.has(key);
    for (const s of this.overheadStrips)
      s.img.setDepth(!under && this.tileY > s.row ? 9.9 : 11);
  }

  /** Raised walkways (Fortree City's tree-house platforms and bridges, the owner 2026-12-31).
   *
   *  Their art is on the OVERHEAD layer, the one that covers a character, so a trainer on one was
   *  drawn under it. A map with a second collision grid says where they are: the upper grid is the
   *  walkway, and layer-change tiles (the ladders) join the two. A trainer there is drawn over the
   *  overhead layer instead.
   *
   *  For anyone but the player we only have the tile, so: a ladder tile, or a tile that is walkable
   *  up there and solid on the ground. (Where a walkway crosses open ground both are walkable and a
   *  remote trainer is taken to be on the ground; the player's own layer is always known.) */
  raisedTile = (x: number, y: number): boolean => {
    const up = this.map?.collision2?.[y]?.[x];
    if (up === undefined) return false;
    const down = this.map.collision1?.[y]?.[x];
    if (layerChangeTo(up) !== null || layerChangeTo(down ?? -1) !== null) return true;
    return down === MapTile.NonWalkable && isWalkable(up, { surfing: false });
  };
  /** The player's own: the layer they are on is known, so a walkway over open ground counts too. */
  private playerRaised(x: number, y: number): boolean {
    if (this.raisedTile(x, y)) return true;
    const up = this.map?.collision2?.[y]?.[x];
    return this.layer === 1 && up !== undefined && isWalkable(up, { surfing: false });
  }
  private levelKey = "";
  private updatePlayerLevel() {
    const key = `${this.mapNum}:${this.tileX},${this.tileY}:${this.layer}`;
    if (key === this.levelKey) return;
    this.levelKey = key;
    // Arrived on a walkway without climbing to it (signed in there, teleported): be on its layer.
    if (this.layer === 0 && this.map?.collision2 && this.map.collision1?.[this.tileY]?.[this.tileX] === MapTile.NonWalkable && isWalkable(this.map.collision2[this.tileY]?.[this.tileX] ?? MapTile.NonWalkable, { surfing: false })) this.layer = 1;
    const up = this.playerRaised(this.tileX, this.tileY);
    this.player?.setDepth(up ? RAISED_DEPTH : 10);
    // The rod and the pickaxe are held in front of the trainer, on a walkway as on the ground.
    this.fishRod?.setDepth(up ? RAISED_DEPTH + 1 : 11);
    this.minePick?.setDepth(up ? RAISED_DEPTH + 1 : 11);
    if (this.follower) this.follower.raised = (x, y) => this.playerRaised(x, y);
  }

  private makePlayer(): Phaser.GameObjects.Sprite {
    const s = this.add.sprite(0, 0, CHAR, `${CHAR}_0`);
    s.setOrigin(0.5, PLAYER_ORIGIN_Y);
    s.setDepth(10);
    s.play(this.anim("idle", "down"));
    return s;
  }

  /** Spectator camera: free-pan with arrow keys / WASD; M still toggles music. */
  private spectatePan() {
    const cam = this.cameras.main;
    const k = this.keys;
    const speed = 9;
    if (k.LEFT.isDown || k.A.isDown) cam.scrollX -= speed;
    else if (k.RIGHT.isDown || k.D.isDown) cam.scrollX += speed;
    if (k.UP.isDown || k.W.isDown) cam.scrollY -= speed;
    else if (k.DOWN.isDown || k.S.isDown) cam.scrollY += speed;
    if (Phaser.Input.Keyboard.JustDown(this.mapKey)) showMap(); // M opens the map (spectators too)
  }

  // --- chat bubbles (recovered original look) ---------------------------

  /** Pop a speech bubble above a player's head, like the original game. */
  private showChatBubble(target: Phaser.GameObjects.Sprite, text: string) {
    // One bubble per player — replace any existing one.
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      if (this.bubbles[i].target === target) { this.bubbles[i].obj.destroy(); this.bubbles.splice(i, 1); }
    }
    const msg = text.length > 90 ? text.slice(0, 88) + "…" : text;
    const txt = this.add.text(0, 0, msg, {
      fontSize: "11px", color: "#23311c", fontFamily: '"Baloo 2", system-ui, sans-serif',
      align: "center", wordWrap: { width: 150 },
    }).setOrigin(0.5);
    const bw = Math.max(34, Math.ceil(txt.width) + 18);
    const bh = Math.max(22, Math.ceil(txt.height) + 12);
    // Body: the recovered rounded-bubble sprite stretched to fit the text.
    const body = this.add.image(0, 0, "bubble_body").setOrigin(0.5, 1).setDisplaySize(bw, bh);
    const tail = this.add.image(0, 0, "bubble_tail").setOrigin(0.5, 0); // tail hangs below the body
    txt.setPosition(0, -bh / 2);
    const obj = this.add.container(target.x, target.y - BUBBLE_OFFSET, [body, tail, txt]).setDepth(1000);
    this.bubbles.push({ obj, target, until: this.time.now + 5000 });
  }

  /** Keep bubbles pinned above their players; expire old ones. */
  private updateChatBubbles() {
    if (!this.bubbles.length) return;
    const now = this.time.now;
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      if (!b.target.active || now > b.until) { b.obj.destroy(); this.bubbles.splice(i, 1); continue; }
      b.obj.setPosition(b.target.x, b.target.y - BUBBLE_OFFSET);
    }
  }

  private createAnims() {
    // Walk/idle anims are namespaced per texture key (createWalkAnims) so every
    // custom-looking player animates independently. The default trainer too.
    createWalkAnims(this, CHAR);
    createSurfAnims(this); // default surf blob: 2-frame bob per direction
    // Pickaxe swing overlay: 3 frames per facing (Swing1/2/3 = cols 9/10/11 of the row,
    // like the original), looped while mining. fishLineFrame(dir) is that row's frame 11.
    for (const dir of ["down", "up", "left", "right"]) {
      const key = `mine-${dir}`;
      if (this.anims.exists(key)) continue;
      const f = fishLineFrame(dir);
      this.anims.create({ key, frames: [{ key: "pickaxe", frame: f - 2 }, { key: "pickaxe", frame: f - 1 }, { key: "pickaxe", frame: f }], frameRate: 7, repeat: -1 });
    }
  }

  /** Animation key for the LOCAL player, namespaced by its current texture. */
  private anim(kind: "walk" | "idle" | "bike" | "surf" | "fish", dir: string): string {
    return `${kind}-${dir}-${this.charKey}`;
  }

  /** Which rider pose the local player is in right now: surfing → "surf", on a
   *  land mount → "bike" (all land mounts ride like a bike, as in the original),
   *  else null (on foot → walk/idle). Fishing is handled in fish(). */
  private riderPose(): "bike" | "surf" | null {
    if (this.surfing) return "surf";
    if (mountDef(player.mount)) return "bike";
    return null;
  }

  /** Drive the player sprite's animation for the current state + facing. While
   *  mounted/surfing the rider holds the mount pose (bobs while moving, rests on a
   *  single frame); on foot it walks / idles. */
  private animatePlayer(dir: Direction, moving: boolean) {
    // Locomotion anims are authored for the base walk pace; scale them to the real
    // tile duration. Surfing stays at 1: its animation is a bob, not a stride.
    this.player.anims.timeScale = this.surfing ? 1 : this.pace();
    // Stand-pose mounts (Winter Cloud): rider stands still, faces the direction,
    // no animation — hold the plain idle frame whether moving or not.
    if (riderStands(player.mount)) {
      this.player.anims.stop();
      this.player.setFrame(`${this.charKey}_${poseRestFrame("idle", dir)}`);
      return;
    }
    const pose = this.riderPose();
    if (pose) {
      // Cycle the rider pose only when it should animate: surfing (bob) or a true
      // pedal vehicle. On creature land mounts the rider holds a static seated
      // frame while the MOUNT animates — like the original (no pedalling on a mon).
      const cycle = moving && (pose === "surf" || riderPedals(player.mount));
      if (cycle) this.player.play(this.anim(pose, dir), true);
      else { this.player.anims.stop(); this.player.setFrame(`${this.charKey}_${poseRestFrame(pose, dir)}`); }
    } else {
      this.player.play(this.anim(moving ? "walk" : "idle", dir), true);
    }
  }

  /** Build the local player's custom appearance texture and switch to it.
   *  No-op (keeps default trainer) when there's no appearance. */
  /** Rebuild the local avatar after a cosmetic change (equip / dye) and sync it. */
  async rebuildAppearance() {
    if (!player.appearance) return;
    await this.applyLocalAppearance(player.appearance);
    this.mp?.sendAppearance(encodeAppearance(player.appearance));
  }

  private async applyLocalAppearance(app: Appearance | null) {
    if (!app) return;
    try {
      await loadManifest();
      await loadDecos();
      await buildAppearanceTexture(this, "me", app);
      createWalkAnims(this, "me");
      this.charKey = "me";
      this.player.setTexture("me", "me_0");
      this.player.play(this.anim("idle", this.facing), true);
    } catch (e) {
      console.warn("appearance build failed:", e);
    }
  }

  /** Camera bounds for the current map.
   *
   *  A map SMALLER than the camera's view cannot fill it, and Phaser resolves that badly: it clamps
   *  the scroll into the bounds, and the clamp works out so that the camera's left edge lands
   *  exactly on `bounds.x`. With bounds starting at 0, the map is therefore pinned to the left of
   *  the screen with all the empty space on the right — which is what Viridian City Gym (9 tiles
   *  wide, against a view of ~19) looked like. 351 maps are small enough to be affected.
   *
   *  So on any axis the map cannot fill, we start the bounds at the offset that CENTRES it and make
   *  them exactly one view wide. The clamp then has only one legal position to park in — the middle.
   *  On an axis the map does fill, this is bit-for-bit the old behaviour (offset 0, bounds = map). */
  private applyCameraBounds() {
    if (!this.map) return;
    const cam = this.cameras.main;
    cam.setZoom(CAM_ZOOM); // zoom FIRST — displayWidth (the slice of world we see) is derived from it
    const worldW = this.map.width * TILE_SIZE;
    const worldH = this.map.height * TILE_SIZE;
    const viewW = cam.displayWidth;   // = cam.width / zoom, in WORLD pixels
    const viewH = cam.displayHeight;
    const bx = worldW < viewW ? (worldW - viewW) / 2 : 0;
    const by = worldH < viewH ? (worldH - viewH) / 2 : 0;
    cam.setBounds(bx, by, Math.max(worldW, viewW), Math.max(worldH, viewH));
  }

  private snapPlayer() {
    const w = tileToWorld(this.tileX, this.tileY);
    this.player.x = w.x;
    this.player.y = w.y;
  }

  /** "Newest wins" single-session kick: this wallet signed in from another
   *  window/device, so the server closed this session. Block the screen and
   *  stop saving — do NOT auto-reconnect (that would ping-pong with the new
   *  session). The button reloads to make THIS browser the active one again. */
  private showKickedOverlay(reason?: string) {
    if (document.getElementById("pp-kicked")) return;
    if (this.autosave) clearInterval(this.autosave);
    if (this.safariTimer) clearInterval(this.safariTimer);
    this.scene.pause();
    if (this.input.keyboard) this.input.keyboard.enabled = false;

    const style = document.createElement("style");
    style.textContent = `
      #pp-kicked{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;
        font-family:"Baloo 2",system-ui,sans-serif;color:#fff;
        background:radial-gradient(120% 90% at 50% 0%,#3a1616,#0a0606 80%);}
      #pp-kicked .kbox{width:min(420px,92vw);text-align:center;background:rgba(16,6,6,.82);
        border:3px solid rgba(255,120,90,.5);border-radius:22px;padding:32px 28px;
        box-shadow:0 18px 50px rgba(0,0,0,.55);backdrop-filter:blur(6px);}
      #pp-kicked img{width:72px;height:72px;filter:drop-shadow(0 3px 5px rgba(0,0,0,.5));}
      #pp-kicked h2{margin:14px 0 8px;font-size:1.4rem;}
      #pp-kicked p{color:#e7d6d6;font-weight:500;margin:0 0 22px;line-height:1.5;}
      #pp-kicked button{font-family:inherit;font-weight:800;font-size:1.05rem;cursor:pointer;
        padding:13px 24px;border-radius:14px;border:3px solid #b81f00;background:#e3350d;color:#fff;
        box-shadow:0 5px 0 rgba(0,0,0,.3);transition:transform .08s,filter .15s;}
      #pp-kicked button:hover{filter:brightness(1.07);}
      #pp-kicked button:active{transform:translateY(4px);box-shadow:0 1px 0 rgba(0,0,0,.3);}`;
    document.head.appendChild(style);

    const el = document.createElement("div");
    el.id = "pp-kicked";
    el.innerHTML = `<div class="kbox">
      <img src="/favicon.png" alt=""/>
      <h2>${reason === "afk" || reason === "moderator" || reason === "movement" ? "Disconnected" : "Signed in elsewhere"}</h2>
      <p>${reason === "afk" ? "You have been kicked for being idle.<br>Your progress is saved." : reason === "moderator" ? "You were removed from the game by a moderator.<br>Your progress is saved." : reason === "movement" ? "Your trainer kept jumping across the map faster than anyone can walk.<br>Your progress is saved." : "Your account was opened in another window or device.<br>Only one session can be active at a time."}</p>
      <button type="button">${reason === "afk" ? "Play again" : reason === "moderator" || reason === "movement" ? "Reconnect" : "Reconnect here"}</button>
    </div>`;
    document.body.appendChild(el);
    el.querySelector("button")!.addEventListener("click", () => location.reload());
  }

  /** Unexpected disconnect (e.g. the server restarted on a deploy). Show a brief
   *  overlay and reload — the client reconnects + reloads its saved state, so
   *  nothing is lost from the player's view. */
  /** The game went under maintenance and this account may not stay (maintenance.ts): the world
   *  stops, like a kick, and the maintenance screen takes over until the game is back. */
  private showMaintenanceScreen(message?: string, closed?: boolean) {
    if (document.getElementById("pp-maint")) return;
    if (this.autosave) clearInterval(this.autosave);
    if (this.safariTimer) clearInterval(this.safariTimer);
    try { this.scene.pause(); } catch { /* not running yet */ }
    if (this.input.keyboard) this.input.keyboard.enabled = false;
    showMaintenance({ message, closed }); // `closed` unknown (refused at the door): the screen asks
  }

  private showReconnecting() {
    if (document.getElementById("pp-reconnect") || document.getElementById("pp-kicked") || document.getElementById("pp-maint")) return;
    if (this.autosave) clearInterval(this.autosave);
    if (this.safariTimer) clearInterval(this.safariTimer);
    const el = document.createElement("div");
    el.id = "pp-reconnect";
    el.style.cssText = "position:fixed;inset:0;z-index:99998;display:flex;align-items:center;justify-content:center;" +
      "font-family:'Baloo 2',system-ui,sans-serif;color:#fff;background:rgba(8,10,16,.78);backdrop-filter:blur(4px)";
    el.innerHTML = `<div style="text-align:center"><div style="font-size:1.25rem;font-weight:800">Reconnecting…</div>` +
      `<div style="opacity:.8;margin-top:6px">The game updated — your progress is safe.</div></div>`;
    document.body.appendChild(el);
    setTimeout(() => location.reload(), 2500);
  }

  // --- loading screen (driven from create() milestones) -----------------

  /** Advance the HTML loading screen bar (set up in main.ts before boot). */
  private loadProgress(p: number, label?: string) {
    const l = (window as any).PP_LOADING as { setProgress(p: number): void; setLabel(t: string): void } | undefined;
    l?.setProgress(p);
    if (label) l?.setLabel(label);
  }

  /** Reveal the fully-loaded game (fade out the loading screen). Idempotent. */
  private finishLoading() {
    if (this.loadingDone) return;
    this.loadingDone = true;
    ((window as any).PP_LOADING as { finish(): void } | undefined)?.finish();
  }

  /** Warm the images for cosmetics the player OWNS (bag decos + mounts) so the
   *  first time they activate one there's no load delay. Best-effort. */
  private async preloadOwnedCosmetics(): Promise<void> {
    try {
      this.loadProgress(0.95, "Loading cosmetics");
      const names = Object.keys(player.bag);
      const decoDefs = names
        .map((n) => itemDef(n))
        .filter((d) => !!d && d.type === "Decorative" && !!d.slot)
        .map((d) => decoDef((d as any).id))
        .filter(Boolean) as any[];
      const mountNames = names.filter((n) => { const d = itemDef(n); return d?.type === "Mount" || d?.type === "SurfMount"; });
      await Promise.all([
        preloadDecos(decoDefs, player.appearance?.gender ?? "Male"),
        preloadMounts(mountNames),
      ]);
    } catch { /* best-effort warmup */ }
  }

  private updateHud() {
    const m = this.map;
    // The roster callback (onPlayersChanged → updateHud) is registered in create(), but the map
    // is only assigned once it finishes loading. A roster update that lands in between — which
    // is what happens when another player joins while you are still loading — would otherwise
    // throw on m.name and take the rest of the join handler down with it.
    if (!m) return;
    if (this.spectator) {
      this.hud.innerHTML =
        `<b>SPECTATING</b> &middot; <b>${m.name}</b> (${m.region}) &middot; <span class="pn-inst">Instance 1</span><br>` +
        `players here: ${this.mp?.count ?? 0}<br>` +
        `<span class="pn-keys-hint" style="opacity:.7">Arrow keys / WASD to look around &middot; SPACE interact</span>`;
      return;
    }
    this.hud.innerHTML =
      `<b>${m.name}</b> (${m.region}) &middot; <span class="pn-inst">Instance ${this.mp?.instance ?? 1}</span><br>` +
      `party: ${player.party.length}/6` +
      `${this.surfing ? " &middot; surfing" : ""}<br>` +
      `<span class="pn-keys-hint" style="opacity:.7">WASD &middot; SPACE interact</span>`;
    refreshPartyBar();
  }
}

const DELTA: Record<Direction, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

const OPPOSITE: Record<Direction, Direction> = {
  up: "down",
  down: "up",
  left: "right",
  right: "left",
};
