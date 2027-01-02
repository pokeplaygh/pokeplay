import { showDevPanel } from "./devpanel";
// Chat slash-commands. Two kinds:
//   • PUBLIC commands (every player): /exp, /weeklyexp, /pokemon, /discord,
//     /guide, /battle, /trade. Handled client-side; the typed command AND its
//     output are shown ONLY to the player who typed it (never broadcast).
//   • ADMIN commands (rank "admin" only): /level, /xp, /give, … Confirmed via a
//     toast, never sent to chat.
//
// Any line beginning with "/" is treated as a command and is never broadcast to
// other players — unknown ones get a local "Unknown command" reply.
import { showLeaderboards } from "./leaderboards";
import { x2State } from "./state";
import { isBossRound, towerReward } from "@pn/shared";
import { tournamentInfo, openTournamentCmd } from "./pvp";
import { showRules } from "./rules";
import { clanWarInfo, startClanWarCmd } from "./clan";
import { player, scheduleSave, recalcMaxHp, addToParty, adminGrant, adminSetMon, healParty, refreshWeeklyExp, serverNow, gmRemainingMs, altars, NATURES, type OwnedPokemon, type Stats } from "./state";
import { clearChat } from "./chat";
import { ALTAR_KINDS, ALTAR_INFO, ALTAR_GOAL, altarRemaining } from "./altar";
import { expForLevel, initialMoves, hiddenPowerType } from "./battle";
import { refreshPartyBar } from "./partybar";
import { allItems } from "./items";
import { species, maxHpFor, areaEncounters, RARITY_ORDER, RARITY_LABEL, type Method } from "./pokedata";
import { activeSeason, seasonUntil, SEASONS, SEASON_LABEL, type Season } from "./season";
import { questSummary, showQuestLog } from "./quests";
import { isDaytime } from "@pn/shared";
import type { ChatSeg } from "./chat";
import { showCommandsBox } from "./commandsbox";
import { showWinnersBox } from "./winnersbox";
import { lleBoost, lleSyncRate, lleKeyParts, ROAMING_LEGENDARIES } from "@pn/shared";

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const DISCORD_URL = "https://discord.gg/XjCaSFXu2S";
// The game's rules (chat, accounts, trading, PvP) live on the website: pokeplay-web src/data/rules.ts.
const RULES_URL = "https://pokeplay.fun/rules";
const GUIDE_URL = "https://pokeplay.fun/guide";

// Admin status comes from the SERVER (it sends the account's rank on join,
// derived from wallet/username in server/src/ranks.ts). The client never decides.
export function isAdmin(): boolean {
  return (window as any).PP_RANK === "admin";
}
/** admin 3, Global Moderator 2, Moderator 1, player 0 (the server's staff.ts decides; this only shows). */
export function staffLevel(): number {
  if (isAdmin()) return 3;
  const s = (window as any).PP_STAFF;
  return s === "globalmod" ? 2 : s === "mod" ? 1 : 0;
}
/** The admin commands staff may use too, and the level each needs. */
const STAFF_CMDS: Record<string, number> = { mute: 1, unmute: 1, kick: 2, ban: 2, unban: 2, tp: 2, dev: 2 };

// Teleport needs the running scene (map index + other players' positions), so
// WorldScene registers a handler here.
let teleportHandler: ((target: string) => string) | null = null;
export function setTeleportHandler(fn: (target: string) => string) {
  teleportHandler = fn;
}
// Dev Panel → 🧭 Teleport: straight to a map number and tile (no name lookup).
let teleportToHandler: ((map: number, x: number, y: number, label: string) => void) | null = null;
export function setTeleportToHandler(fn: (map: number, x: number, y: number, label: string) => void) { teleportToHandler = fn; }
/** Admin-only teleport to an exact spot. False when the game is not ready for it. */
export function teleportToSpot(map: number, x: number, y: number, label: string): boolean {
  if (!isAdmin() || !teleportToHandler) return false;
  teleportToHandler(map, x, y, label);
  return true;
}

// Walk-through-walls (no-clip) toggle lives in WorldScene; it registers a handler
// that flips the flag and returns the new state.
let noclipHandler: (() => boolean) | null = null;
export function setNoclipHandler(fn: () => boolean) { noclipHandler = fn; }

// /instance [n]: the multiplayer room asks the server, which answers in chat (server instances.ts).
let instanceHandler: ((n?: number) => void) | null = null;
export function setInstanceHandler(fn: (n?: number) => void) { instanceHandler = fn; }

// Money is server-owned; /money sends a validated intent (the server re-checks
// admin rank by wallet) rather than setting it on the client.
let adminMoneyHandler: ((amount: number) => void) | null = null;
export function setAdminMoneyHandler(fn: (amount: number) => void) { adminMoneyHandler = fn; }
let adminGiveMoneyHandler: ((amount: number) => void) | null = null;
export function setAdminGiveMoneyHandler(fn: (amount: number) => void) { adminGiveMoneyHandler = fn; }
// Philanthropist Points are SERVER-OWNED (normally only an Altar donation mints them),
// so this cannot touch player.pp directly — it asks the server, which re-checks admin.
let adminGivePpHandler: ((amount: number) => void) | null = null;
export function setAdminGivePpHandler(fn: (amount: number) => void) { adminGivePpHandler = fn; }
// Treasure Chests: /chests asks the server what is out; an admin's /newchest puts one down.
let chestHandler: { list: () => void; spawn: (map: string) => void } | null = null;
export function setChestHandler(h: { list: () => void; spawn: (map: string) => void }) { chestHandler = h; }
// The World Boss: /wbhp and /wbd ask the server; an admin's /wbspawn and /wbdespawn bring or remove one.
type WbHandler = { status: (what: "hp" | "damage") => void; spawn: (species?: string, map?: string, hp?: number) => void; despawn: () => void };
let wbHandler: WbHandler | null = null;
export function setWorldBossHandler(h: WbHandler) { wbHandler = h; }
// /events: the server answers in chat (WorldRoom "events:daily").
let eventsHandler: (() => void) | null = null;
export function setEventsHandler(fn: () => void) { eventsHandler = fn; }
let winnersHandler: (() => void) | null = null;
export function setWinnersHandler(fn: () => void) { winnersHandler = fn; }
const wbAsk = (what: "hp" | "damage"): ChatSeg[][] => { if (!wbHandler) return [[{ t: "Not connected.", c: "gray" }]]; wbHandler.status(what); return []; };
// Admin: give money / item / Pokemon to ANOTHER player (server re-checks admin + notifies both).
let adminGiveMoneyToHandler: ((target: string, amount: number) => void) | null = null;
export function setAdminGiveMoneyToHandler(fn: (target: string, amount: number) => void) { adminGiveMoneyToHandler = fn; }
let adminGiveItemToHandler: ((target: string, item: string, qty: number) => void) | null = null;
export function setAdminGiveItemToHandler(fn: (target: string, item: string, qty: number) => void) { adminGiveItemToHandler = fn; }
let adminGivePokemonToHandler: ((target: string, species: string, level: number, shiny: boolean) => void) | null = null;
export function setAdminGivePokemonToHandler(fn: (target: string, species: string, level: number, shiny: boolean) => void) { adminGivePokemonToHandler = fn; }
let adminGmHandler: ((target: string | null, days: number) => void) | null = null;
export function setAdminGmHandler(fn: (target: string | null, days: number) => void) { adminGmHandler = fn; }
// Admin test tools: force YOUR OWN next wild encounter / next casino spin.
let forceEncounterHandler: ((species: string, shiny: boolean) => string) | null = null;
export function setForceEncounterHandler(fn: (species: string, shiny: boolean) => string) { forceEncounterHandler = fn; }
// Moderation: /mute, /unmute, /kick, /ban, /unban (the server re-checks admin and answers in chat).
let adminModHandler: ((action: string, name: string, minutes?: number) => void) | null = null;
export function setAdminModHandler(fn: (action: string, name: string, minutes?: number) => void) { adminModHandler = fn; }
/** "/mute Name 30" or "/mute "Two Words" 30": the name, and the minutes if the last word is a number. */
function modArgs(args: string[]): { name: string; minutes?: number } {
  let parts = [...args];
  let minutes: number | undefined;
  if (parts.length > 1 && /^\d+$/.test(parts[parts.length - 1])) { minutes = parseInt(parts[parts.length - 1], 10); parts = parts.slice(0, -1); }
  return { name: parts.join(" ").replace(/^"|"$/g, "").trim(), minutes };
}
const modCommand = (action: string, usage: string, desc: string) => ({
  usage, desc,
  run: (args: string[]) => {
    const { name, minutes } = modArgs(args);
    if (!name) return `Usage: ${usage}`;
    if (!adminModHandler) return "Moderation is unavailable right now.";
    adminModHandler(action, name, minutes);
    return `Asking the server to ${action} ${name}…`;
  },
});
let forceJackpotHandler: (() => void) | null = null;
export function setForceJackpotHandler(fn: () => void) { forceJackpotHandler = fn; }

// Gold Rush / Swarm global events — WorldScene wires this to the multiplayer sender.
let eventHandler: ((kind: "goldrush" | "swarm", map: string, minutes: number) => void) | null = null;
export function setEventHandler(fn: (kind: "goldrush" | "swarm", map: string, minutes: number) => void) { eventHandler = fn; }
let adminXpHandler: ((xp: number | null) => void) | null = null;
export function setAdminXpHandler(fn: (xp: number | null) => void) { adminXpHandler = fn; }
let fishContestHandler: ((minutes: number | "stop") => void) | null = null;
export function setFishContestHandler(fn: (minutes: number | "stop") => void) { fishContestHandler = fn; }
let seasonHandler: ((season: Season | null, hours: number) => void) | null = null;
export function setSeasonHandler(fn: (season: Season | null, hours: number) => void) { seasonHandler = fn; }
let x2Handler: ((kind: "shiny" | "legend", on: boolean) => void) | null = null;
export function setX2Handler(fn: (kind: "shiny" | "legend", on: boolean) => void) { x2Handler = fn; }
// /boostspeed toggles 2× movement for the LOCAL player only; returns the new state.
/** Sets the local movement-speed multiplier and returns what it now is. No argument toggles 2× / off. */
let speedBoostHandler: ((mult?: number) => number) | null = null;
export function setSpeedBoostHandler(fn: (mult?: number) => number) { speedBoostHandler = fn; }
const SPEED_MIN = 0.5, SPEED_MAX = 4;
function runSpeed(args: string[], usage: string): string {
  if (!speedBoostHandler) return "Speed boost is unavailable right now.";
  const word = (args[0] ?? "").toLowerCase().replace(/x$/, "");
  let want: number | undefined;
  if (word === "off" || word === "normal") want = 1;
  else if (word) {
    want = Number(word);
    if (!(want >= SPEED_MIN && want <= SPEED_MAX)) return `Usage: ${usage}   (${SPEED_MIN} to ${SPEED_MAX}, e.g. 1.25 or 1.5)`;
  }
  const now = speedBoostHandler(want);
  return now === 1 ? "Speed boost OFF — back to normal speed." : `Speed set to ${now}× — you move ${now}× as fast.`;
}
// The active Swarm's species tiers for a map (null if none), so /pokemon shows the swarm.
// The legendaries a player can actually meet on a map RIGHT NOW — every gate already applied by
// WorldScene, which owns the gates. /pokemon must never invent this list itself, or it would drift
// from what the encounter roll really does.
let legendaryProvider: ((map: string, region: string) => string[]) | null = null;
export function setLegendaryProvider(fn: (map: string, region: string) => string[]) { legendaryProvider = fn; }
let swarmTiersProvider: ((map: string) => Record<string, string[]> | null) | null = null;
export function setSwarmTiersProvider(fn: (map: string) => Record<string, string[]> | null) { swarmTiersProvider = fn; }
/** Parse `<map words...> [minutes]` and start the event (minutes only when it's the last token). */
function runEvent(kind: "goldrush" | "swarm", args: string[], defMins = 60): string {
  if (!eventHandler) return "Event service is unavailable right now.";
  const parts = [...args];
  let minutes = defMins;
  if (parts.length > 1 && /^\d+$/.test(parts[parts.length - 1])) minutes = Math.max(1, Math.min(1440, parseInt(parts.pop()!, 10)));
  const map = parts.join(" ").trim();
  if (!map) return `Usage: /${kind === "goldrush" ? "goldrush" : "startswarm"} <map> [minutes]`;
  eventHandler(kind, map, minutes);
  return `Starting ${kind === "goldrush" ? "Gold Rush" : "Swarm"} at ${map} for ${minutes} min…`;
}

// The current area (map name + region) drives /pokemon; WorldScene registers a
// provider that reads its live map.
let areaProvider: (() => { name: string; region: string; hasWater: boolean; hasGrass: boolean }) | null = null;
export function setAreaProvider(fn: () => { name: string; region: string; hasWater: boolean; hasGrass: boolean }) {
  areaProvider = fn;
}

// Active Honey / Shiny Lure map boosts (for /lures + the /pokemon indicator).
let boostProvider: (() => { active: { kind: string; map: string; minsLeft: number }[]; here: { honey: boolean; lure: boolean } }) | null = null;
export function setBoostProvider(fn: () => { active: { kind: string; map: string; minsLeft: number }[]; here: { honey: boolean; lure: boolean } }) {
  boostProvider = fn;
}

// Active Gold Rush / Swarm events (for /swarm). Registered by WorldScene from multiplayer.
let eventStatusProvider: (() => { swarms: { map: string; minsLeft: number; species: string[] }[]; goldrush: { map: string; minsLeft: number }[]; fish?: { map: string; minsLeft: number }[] }) | null = null;
export function setEventStatusProvider(fn: () => { swarms: { map: string; minsLeft: number; species: string[] }[]; goldrush: { map: string; minsLeft: number }[]; fish?: { map: string; minsLeft: number }[] }) {
  eventStatusProvider = fn;
}


// Private messages. The SERVER routes them (it knows who is online and under what name), so
// the client just hands it a target + body. WorldScene registers the sender.
let challengeHandler: ((kind: "challenge" | "accept" | "decline" | "trade" | "trades", name?: string, size?: number) => void) | null = null;
export function setChallengeHandler(fn: (kind: "challenge" | "accept" | "decline" | "trade" | "trades", name?: string, size?: number) => void) { challengeHandler = fn; }
let dmHandler: ((to: string, text: string) => void) | null = null;
export function setDmHandler(fn: (to: string, text: string) => void) { dmHandler = fn; }
// The last person who DM'd YOU — what /r replies to. Set by WorldScene when a DM arrives.
let lastDmFrom: string | null = null;
export function setLastDmFrom(name: string) { lastDmFrom = name; }

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** "2 days, 3 hours" — the two largest non-zero units, which is all anyone reads. */
function duration(ms: number): string {
  const m = Math.floor(ms / 60_000), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d > 0) return `${plural(d, "day")}, ${plural(h % 24, "hour")}`;
  if (h > 0) return `${plural(h, "hour")}, ${plural(m % 60, "minute")}`;
  return plural(Math.max(1, m), "minute"); // never "0 minutes" while it's still running
}

// PUBLIC commands — usable by everyone. Each returns the chat lines to show the
// caller (colored segments), or an empty array for no output.
const PUBLIC: Record<string, (args: string[]) => ChatSeg[][]> = {
  exp: () => [[{ t: `Exp: ${player.expTotal || 0}`, c: "green" }]],

  weeklyexp: () => {
    refreshWeeklyExp(); // roll the counter over if a new week started
    return [[{ t: `Weekly Exp: ${player.expWeek || 0}`, c: "green" }]];
  },

  pokemon: () => {
    if (!areaProvider) return [[{ t: "You can't check that right now.", c: "gray" }]];
    const { name, region, hasWater, hasGrass } = areaProvider();
    // An active Swarm REPLACES the route's LAND Pokémon — show those (with a swarm notice).
    const swarm = swarmTiersProvider?.(name);
    const TIER_KEYS: [string, typeof RARITY_ORDER[number]][] = [["common", "Common"], ["uncommon", "Uncommon"], ["rare", "Rare"], ["veryRare", "VeryRare"], ["extremelyRare", "ExtremelyRare"]];
    if (swarm && TIER_KEYS.some(([k]) => swarm[k]?.length)) {
      const lines: ChatSeg[][] = [[{ t: `A SWARM has taken over ${name}! These Pokémon are here now:`, c: "yellow" }]];
      for (const [k, r] of TIER_KEYS) {
        if (swarm[k]?.length) lines.push([{ t: `${RARITY_LABEL[r]}: `, c: "blue" }, { t: swarm[k].map((s) => species(s)?.name ?? s).join(", "), c: "white" }]);
      }
      return lines;
    }
    // Only offer a method where it's actually possible: the encounter engine fires land
    // rolls on grass/cave tiles and fish/surf rolls on water tiles, so we gate purely on
    // the map's tiles — a shown method is always one you can actually use here. Each method
    // reads the same table the real encounter roll uses, so the species match reality too.
    const methods: [Method, string, boolean][] = [
      ["grass", "Grass", hasGrass],
      ["fish", "Fishing", hasWater],
      ["surf", "Surfing", hasWater],
    ];
    const sections = methods
      .filter(([, , show]) => show)
      .map(([m, label]) => ({ label, groups: areaEncounters(name, region, m) }))
      .filter((s) => RARITY_ORDER.some((r) => s.groups[r].length));
    // Legendaries live outside the rarity tables entirely, and they are GATED — a player who has
    // not earned one cannot meet it here, so they are not told about it either. Once the gate
    // opens the same Pokémon simply appears in the list.
    const legends = (legendaryProvider?.(name, region) ?? []).map((s) => species(s)?.name ?? s);
    if (!sections.length && !legends.length) return [[{ t: `No wild Pokemon can be found in ${name}.`, c: "green" }]];
    const multi = sections.length > 1; // sub-headers (and indent) only when >1 method
    const lines: ChatSeg[][] = [[{ t: `Pokemon found in ${name}:`, c: "green" }]];
    for (const s of sections) {
      if (multi) lines.push([{ t: s.label, c: "green" }]);
      for (const r of RARITY_ORDER)
        if (s.groups[r].length) lines.push([{ t: `${multi ? "  " : ""}${RARITY_LABEL[r]}: `, c: "blue" }, { t: s.groups[r].join(", "), c: "white" }]);
    }
    if (legends.length) lines.push([{ t: "Legendary: ", c: "purple" }, { t: legends.join(", "), c: "white" }]);
    const here = boostProvider?.().here;
    if (here?.honey) lines.push([{ t: "Honey is active here (+25% rare encounters)!", c: "yellow" }]);
    if (here?.lure) lines.push([{ t: "A Shiny Lure is active here (+25% shiny)!", c: "yellow" }]);
    return lines;
  },

  lures: () => {
    const active = boostProvider?.().active ?? [];
    if (!active.length) return [[{ t: "No Honey or Shiny Lures are active anywhere right now.", c: "green" }]];
    const lines: ChatSeg[][] = [[{ t: "Active map boosts:", c: "green" }]];
    for (const b of active.sort((a, z) => z.minsLeft - a.minsLeft))
      lines.push([{ t: `${b.kind === "lure" ? "Shiny Lure" : "Honey"}: `, c: "yellow" }, { t: `${b.map} (${b.minsLeft}m left)`, c: "white" }]);
    return lines;
  },

  swarm: () => {
    const st = eventStatusProvider?.();
    const swarms = st?.swarms ?? [];
    const gr = st?.goldrush ?? [];
    const fish = st?.fish ?? [];
    const fishLines: ChatSeg[][] = fish.map((f) => [{ t: "Fishing Contest: ", c: "yellow" }, { t: `${f.map} `, c: "white" }, { t: `(${f.minsLeft}m left)`, c: "blue" }, { t: " · talk to the Fisherman in any Pokémon Center", c: "gray" }]);
    if (!swarms.length && !gr.length && fish.length) return fishLines;
    if (!swarms.length && !gr.length) return [[{ t: "No swarm is active right now. Swarms appear every 3–6 hours for 2 hours.", c: "green" }]];
    const lines: ChatSeg[][] = [...fishLines];
    for (const s of swarms) {
      lines.push([{ t: "Swarm: ", c: "yellow" }, { t: `${s.map} `, c: "white" }, { t: `(${s.minsLeft}m left)`, c: "blue" }]);
      if (s.species.length) lines.push([{ t: `  ${s.species.join(", ")}`, c: "gray" }]);
    }
    for (const g of gr) lines.push([{ t: "Gold Rush: ", c: "yellow" }, { t: `${g.map} `, c: "white" }, { t: `(${g.minsLeft}m left)`, c: "blue" }]);
    return lines;
  },

  // /swarms — the same board as /swarm (kept as an alias; both names read naturally), with any
  // Honey / Shiny Lure running ON a swarm map called out, since that's where it matters most.
  swarms: () => {
    const st = eventStatusProvider?.();
    const swarms = st?.swarms ?? [];
    const gr = st?.goldrush ?? [];
    const fish = st?.fish ?? [];
    const fishLines: ChatSeg[][] = fish.map((f) => [{ t: "Fishing Contest: ", c: "yellow" }, { t: `${f.map} `, c: "white" }, { t: `(${f.minsLeft}m left)`, c: "blue" }, { t: " · talk to the Fisherman in any Pokémon Center", c: "gray" }]);
    if (!swarms.length && !gr.length && fish.length) return fishLines;
    if (!swarms.length && !gr.length) return [[{ t: "No swarm is active right now. Swarms appear every 3–6 hours for 2 hours.", c: "green" }]];
    const boosts = boostProvider?.().active ?? [];
    const lines: ChatSeg[][] = [...fishLines];
    for (const s of swarms) {
      lines.push([{ t: "Swarm: ", c: "yellow" }, { t: `${s.map} `, c: "white" }, { t: `(${s.minsLeft}m left)`, c: "blue" }]);
      if (s.species.length) lines.push([{ t: `  ${s.species.join(", ")}`, c: "gray" }]);
      for (const b of boosts.filter((b) => b.map === s.map))
        lines.push([{ t: `  ${b.kind === "lure" ? "Shiny Lure" : "Honey"} is active here `, c: "yellow" }, { t: `(${b.minsLeft}m left)`, c: "blue" }]);
    }
    for (const g of gr) lines.push([{ t: "Gold Rush: ", c: "yellow" }, { t: `${g.map} `, c: "white" }, { t: `(${g.minsLeft}m left)`, c: "blue" }]);
    return lines;
  },

  pp: () => [[{ t: "Philanthropist Points: ", c: "purple" }, { t: `${player.pp || 0} PP`, c: "white" }]],

  // The SERVER's clock, not the PC's — see serverNow(). Shown in UTC so that every player,
  // wherever they are, reads the same wall clock as everyone else and as the server itself.
  time: () => {
    const d = new Date(serverNow());
    const hh = String(d.getUTCHours()).padStart(2, "0"), mm = String(d.getUTCMinutes()).padStart(2, "0");
    const date = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    return [[{ t: "Time: ", c: "green" }, { t: `${hh}:${mm} UTC`, c: "white" }, { t: ` — ${date}`, c: "gray" }, { t: isDaytime(serverNow()) ? " (day, night falls at 22:00)" : " (night, until 06:00)", c: "gray" }]];
  },

  gmtime: () => {
    const left = gmRemainingMs();
    if (!left) return [[{ t: "You don't have a Gold Membership. ", c: "gray" }, { t: "Redeem a GM Ticket to start one.", c: "gold" }]];
    return [[{ t: "Gold Membership: ", c: "gold" }, { t: `${duration(left)} remaining`, c: "white" }]];
  },

  // How close each of the three shared Altar pots is to firing. The pot is server-owned and
  // pushed to every client, so this is just reading what the HUD already knows.
  altar: () => {
    const a = altars();
    const now = serverNow();
    const lines: ChatSeg[][] = [[{ t: "The Altars of PokePlay:", c: "purple" }]];
    for (const k of ALTAR_KINDS) {
      const st = a[k];
      const title = ALTAR_INFO[k].title;
      if (st.until > now) {
        lines.push([{ t: `${title}: `, c: "yellow" }, { t: `ACTIVE — ${duration(st.until - now)} left`, c: "green" }]);
      } else {
        const left = altarRemaining(st);
        lines.push([{ t: `${title}: `, c: "yellow" }, { t: `₽${left.toLocaleString()} more`, c: "white" },
                    { t: ` (₽${Math.max(0, st.amount).toLocaleString()} / ₽${ALTAR_GOAL.toLocaleString()})`, c: "gray" }]);
      }
    }
    return lines;
  },

  // Lifetime wild encounters per tier. Counted from the day this shipped — nothing was ever
  // recorded before it, so an old save starts at zero rather than lying about its history.
  encounters: () => {
    const e = player.encounters ?? {};
    const tiers: [string, string][] = [...RARITY_ORDER.map((r) => [r, RARITY_LABEL[r]] as [string, string]), ["Legendary", "Legendary"]];
    const total = tiers.reduce((s, [k]) => s + (e[k] ?? 0), 0);
    if (!total) return [[{ t: "You haven't encountered any wild Pokemon yet.", c: "gray" }]];
    const lines: ChatSeg[][] = [[{ t: "Your encounters:", c: "green" }]];
    for (const [k, label] of tiers)
      if (e[k]) lines.push([{ t: `${label}: `, c: k === "Legendary" ? "purple" : "blue" }, { t: String(e[k]), c: "white" }]);
    if (e.Shiny) lines.push([{ t: "Shiny: ", c: "gold" }, { t: String(e.Shiny), c: "white" }]);
    lines.push([{ t: "Total: ", c: "green" }, { t: String(total), c: "white" }]);
    return lines;
  },

  // "/bts - Shows Battle Tower Stats without you having to start a battle with the Battle Tower NPCS"
  bts: () => {
    const streak = player.towerStreak | 0, best = player.towerBest | 0, next = streak + 1;
    return [
      [{ t: "Battle Tower:", c: "green" }],
      [{ t: "Trainers beaten in a row: ", c: "blue" }, { t: String(streak), c: "white" }],
      [{ t: "Next trainer: ", c: "blue" }, { t: `#${next}${isBossRound(next) ? " (a Tycoon)" : ""}, worth ${towerReward(next)} Tower Tokens`, c: "white" }],
      [{ t: "Highest trainer beaten: ", c: "blue" }, { t: String(best), c: "white" }],
      [{ t: "Tower Tokens: ", c: "blue" }, { t: String(player.bag["Tower Token"] ?? 0), c: "white" }],
    ];
  },

  // Treasure Chests (shared chests.ts): are any out? The server answers in the chat.
  chests: () => {
    if (!chestHandler) return [[{ t: "Not connected.", c: "gray" }]];
    chestHandler.list();
    return [];
  },

  // The World Boss (the original's commands): its HP, and the damage you have done to it.
  // The daily events (Fishing Contest, Gold Rush): on now or not, and when each last was.
  events: () => { if (!eventsHandler) return [[{ t: "Not connected.", c: "gray" }]]; eventsHandler(); return []; },
  // Who won the latest events: a window (winnersbox.ts), filled by the server's answer.
  winners: () => { if (!winnersHandler) return [[{ t: "Not connected.", c: "gray" }]]; showWinnersBox(null); winnersHandler(); return []; },
  wbhp: () => wbAsk("hp"),
  worldbosshp: () => wbAsk("hp"),
  wbd: () => wbAsk("damage"),
  worldbossdamage: () => wbAsk("damage"),

  // LLE: the original's pity counter for legendaries (shared lle.ts).
  lle: () => {
    // Kept per map and legendary; a roaming legendary has one of its own (shared lle.ts). A plain
    // counter of a legendary that doesn't roam is from before that: each map's starts from it.
    const roams = new Set(ROAMING_LEGENDARIES.map((r) => r.species));
    const all = Object.entries(player.lle ?? {}).map(([key, n]) => ({ ...lleKeyParts(key), n }));
    const perMap = new Set(all.filter((r) => r.map).map((r) => r.species));
    const rows = [
      ...all.filter((r) => r.map || roams.has(r.species) || !perMap.has(r.species))
        .map((r) => [r.species, r.n, r.map ? ` at ${r.map}` : roams.has(r.species) ? " (roaming)" : " (carried over)"] as [string, number, string]),
      ...Object.entries(player.mineLle ?? {}).map(([sp, n]) => [sp, n, " (mining)"] as [string, number, string]),
    ].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return [[{ t: "You have no LLE yet. It counts the wild encounters without a legendary, in places where you could have met one. Every map has its own count.", c: "gray" }]];
    const lines: ChatSeg[][] = [[{ t: "Your legendless encounters (LLE), per map:", c: "green" }]];
    for (const [sp, n, note] of rows) lines.push([
      { t: `${species(sp)?.name ?? sp}${note}: `, c: "purple" }, { t: n.toLocaleString("en-US"), c: "white" },
      { t: `  +${Math.round((lleBoost(n) - 1) * 100)}% odds, ${Math.round(lleSyncRate(n) * 100)}% Synchronize`, c: "gray" },
    ]);
    return lines;
  },

  quests: () => { showQuestLog(); return questSummary(); },

  // Tournaments (shared tournament.ts): which one is next, and when.
  tournament: () => [[{ t: tournamentInfo(), c: "green" }]],
  // /rules opens the game's rules on the website. With a format (/rules ou) it still opens that
  // format's tournament rules; /tourrules opens the tournament window.
  rules: (a) => {
    if (a.length) { const msg = showRules(a.join(" ")); return msg ? [[{ t: msg, c: "red" }]] : []; }
    window.open(RULES_URL, "_blank", "noopener");
    return [[{ t: "The PokePlay rules: ", c: "green" }, { t: RULES_URL, c: "blue" }]];
  },
  tourrules: (a) => { const msg = showRules(a.join(" ")); return msg ? [[{ t: msg, c: "red" }]] : []; },
  leaderboard: (a) => { showLeaderboards(a[0] || "caught"); return [[{ t: "Opening the leaderboards…", c: "green" }]]; },
  clanwar: () => [[{ t: clanWarInfo(), c: "green" }]],

  clearchat: () => { clearChat(); return []; },

  // /r — reply to whoever DM'd you last. The DM itself is sent with @username (handled in the
  // chat send path, not here, because it isn't a slash command).
  r: (args) => {
    if (!lastDmFrom) return [[{ t: "Nobody has messaged you yet.", c: "gray" }]];
    const body = args.join(" ").trim();
    if (!body) return [[{ t: `Usage: /r <message>   (replies to ${lastDmFrom})`, c: "gray" }]];
    dmHandler?.(lastDmFrom, body);
    return []; // the server echoes the sent DM back to us — no need to print it twice
  },

  discord: () => {
    window.open(DISCORD_URL, "_blank", "noopener");
    return [[{ t: "Join our Discord: ", c: "green" }, { t: DISCORD_URL, c: "blue" }]];
  },

  instance: (args) => {
    if (!instanceHandler) return [[{ t: "You can't check that right now.", c: "gray" }]];
    const raw = (args[0] ?? "").trim();
    if (raw && !/^\d{1,3}$/.test(raw)) return [[{ t: "Usage: /instance, or /instance <number> to switch (for example /instance 2).", c: "gray" }]];
    instanceHandler(raw ? Number(raw) : undefined);
    return [];
  },

  guide: () => {
    window.open(GUIDE_URL, "_blank", "noopener");
    return [[{ t: "Trainer's guide: ", c: "green" }, { t: GUIDE_URL, c: "blue" }]];
  },

  // Every command the player can actually use. Built by walking PUBLIC itself, so a
  // command added later appears here with no second list to remember to update — the
  // worst failure mode for a help list is being quietly wrong.
  commands: () => {
    // (Was a long list in chat; the owner, 2026-12-23: a window.) Still built by walking PUBLIC, so a
    // command added later is in it with nothing else to remember: one without a group lands in "More".
    const groups = new Map<string, [string, string][]>(COMMAND_GROUPS.map((g) => [g.title, []]));
    groups.set("More", []);
    for (const name of Object.keys(PUBLIC)) {
      if (HELP_HIDDEN.has(name)) continue;
      const g = COMMAND_GROUPS.find((x) => x.names.includes(name))?.title ?? "More";
      groups.get(g)!.push([`/${name}`, COMMAND_HELP[name] ?? ""]);
    }
    // DMs are not a slash command (the chat send path handles them), so the list would not mention them without this.
    groups.get("Chat and help")!.push(["@username", "Send a private message: @username your message"]);
    // Within a group, in the order the group lists them (PUBLIC's own order is by where the code sits).
    for (const g of COMMAND_GROUPS) groups.get(g.title)!.sort((a, b) => (g.names.indexOf(a[0].slice(1)) + 1 || 99) - (g.names.indexOf(b[0].slice(1)) + 1 || 99));
    const out = [...groups].filter(([, rows]) => rows.length).map(([title, rows]) => ({ title, rows }));
    showCommandsBox(out, isAdmin() ? Object.entries(ADMIN).map(([name, cmd]) => [cmd.usage || `/${name}`, cmd.desc] as [string, string]) : []);
    return [];
  },

  // Recognized but not yet implemented — kept as placeholders. /battle and /trade take a
  // username so the shape is already right when the systems land behind them.
  // /battle <username>: a Casual battle (each Pokémon at its own level, no clauses, nothing won or lost) with one trainer,
  // who has a minute to /accept or /decline. The server does the asking (WorldRoom pvp:challenge).
  battle: (args) => {
    if (!args[0]) return [[{ t: "Usage: /battle <username>", c: "gray" }]];
    if (!challengeHandler) return [[{ t: "You are not connected.", c: "red" }]];
    // "/battle "username" 2" (doubles) and "3" (triples): not released; the server lets only an admin start one.
    const size = args.length > 1 && /^[23]$/.test(args[args.length - 1]) ? Number(args[args.length - 1]) : undefined;
    const who = (size ? args.slice(0, -1) : args).join(" ").replace(/^"(.*)"$/, "$1");
    challengeHandler("challenge", who, size);
    return [];
  },
  accept: () => { challengeHandler?.("accept"); return []; },
  decline: () => { challengeHandler?.("decline"); return []; },
  trades: () => { challengeHandler?.("trades"); return []; },
  // /trade <username>: opens a trade window with one trainer once they /accept. The server keeps
  // the trade (WorldRoom trade:*); what you receive lands in your Item Box.
  trade: (args) => {
    if (!args[0]) return [[{ t: "Usage: /trade <username>", c: "gray" }]];
    if (!challengeHandler) return [[{ t: "You are not connected.", c: "red" }]];
    challengeHandler("trade", args.join(" "));
    return [];
  },
};

/** Aliases — real commands, but listing them twice would just pad the list. */
const HELP_HIDDEN = new Set(["swarms", "worldbosshp", "worldbossdamage"]);

/** How /commands groups them, in this order. */
const COMMAND_GROUPS: { title: string; names: string[] }[] = [
  { title: "Wild Pokémon", names: ["pokemon", "encounters", "lle", "swarm", "lures", "altar"] },
  { title: "Events", names: ["events", "winners", "tournament", "tourrules", "clanwar", "wbhp", "wbd", "chests"] },
  { title: "Battles and trading", names: ["battle", "accept", "decline", "trade", "trades", "bts"] },
  { title: "Your trainer", names: ["exp", "weeklyexp", "pp", "quests", "gmtime", "instance", "leaderboard"] },
  { title: "Chat and help", names: ["commands", "guide", "rules", "discord", "time", "r", "clearchat"] },
];

/** One line per public command, for /commands. */
const COMMAND_HELP: Record<string, string> = {
  commands: "Open this list of commands",
  events: "The daily events: which is on, and when each last was",
  winners: "Past winners of the Fishing Contest, the Gold Rush and the tournaments",
  guide: "Open the trainer's guide",
  instance: "Which copy of this map you're in (30 trainers each); /instance 2 to switch",
  pokemon: "Every wild Pokémon findable on this map",
  encounters: "Your lifetime encounters, by rarity",
  lle: "Your legendless encounters on each map: how overdue each legendary is",
  chests: "Treasure Chests: whether any are out right now",
  wbhp: "The World Boss: where it is and how much HP it has left",
  wbd: "How much damage you have done to the World Boss",
  swarm: "Active Swarms, Gold Rushes and a running Fishing Contest",
  lures: "Honey and Shiny Lure boosts running anywhere",
  altar: "How close the shared Altars are to firing",
  bts: "Your Battle Tower stats",
  exp: "Your total Exp",
  weeklyexp: "Your Exp this week",
  pp: "Your Philanthropist Points",
  quests: "Your quests and how far along they are",
  tournament: "Which tournament is next, and when",
  rules: "Open the PokePlay rules (chat, accounts, trading, PvP) on the website",
  tourrules: "Open the tournament rules: formats, bans, prizes and schedule",
  leaderboard: "Open the leaderboards (caught, progress, fishing, mining, tower)",
  clanwar: "Which Clan War is on or next, and when",
  gmtime: "Gold Membership time remaining",
  time: "The server clock, in UTC",
  r: "Reply to whoever messaged you last",
  clearchat: "Wipe your chat log",
  discord: "Open the Discord invite",
  battle: "Challenge another trainer to a Casual battle: /battle <username>",
  accept: "Accept a battle challenge",
  decline: "Decline a battle challenge",
  trade: "Trade Pokémon, items and money with another trainer",
  trades: "Your last trades",
};

interface AdminCommand {
  usage: string;
  desc: string;
  run: (args: string[]) => string; // message shown to the admin
}

/** Admin commands whose first argument is a party slot and which change that Pokémon in place. */
const MON_EDITS = new Set(["level", "setiv", "setev", "hiddenpower", "setnature", "setability", "helditem", "setshiny"]);

const ADMIN: Record<string, AdminCommand> = {
  level: {
    usage: "/level <slot 1-6> <level 1-100>",
    desc: "Set a party Pokémon's level",
    run: (args) => {
      const slot = parseInt(args[0], 10);
      const lvl = parseInt(args[1], 10);
      if (!(slot >= 1 && slot <= 6)) return "Usage: /level <slot 1-6> <level>";
      if (!(lvl >= 1 && lvl <= 100)) return "Level must be between 1 and 100.";
      const mon = player.party[slot - 1];
      if (!mon) return `No Pokémon in party slot ${slot}.`;
      mon.level = lvl;
      mon.exp = expForLevel(lvl);
      recalcMaxHp(mon);
      mon.hp = mon.maxHp;
      scheduleSave();
      refreshPartyBar();
      return `${cap(mon.name)} (slot ${slot}) set to Lv ${lvl}.`;
    },
  },

  xp: {
    usage: "/xp <number>   (or /xp off)",
    desc: "Fixed XP gained per wild Pokémon you defeat",
    run: (args) => {
      if (!adminXpHandler) return "Not connected right now.";
      // The SERVER pays EXP, so it is the server that is told; it forgets when you leave the game.
      if (player.devXpOverride != null) { player.devXpOverride = null; scheduleSave(); } // the old client-side setting
      if (args[0]?.toLowerCase() === "off") {
        adminXpHandler(null);
        return "Wild-battle XP override turned OFF (back to normal XP).";
      }
      const n = parseInt(args[0], 10);
      if (!(n >= 0)) return "Usage: /xp <number>   (or /xp off)";
      adminXpHandler(n);
      return `Wild-battle XP set to ${n} XP per defeat, until you leave the game.`;
    },
  },

  encounter: {
    usage: "/encounter <species> [shiny]",
    desc: "Force YOUR next wild encounter to a species (tests rare/legendary + notices)",
    run: (args) => {
      const key = (args[0] ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!key) return "Usage: /encounter <species> [shiny]   (e.g. /encounter mewtwo shiny)";
      if (!species(key)) return `No such species "${args[0]}".`;
      const shiny = (args[1] ?? "").toLowerCase() === "shiny";
      if (!forceEncounterHandler) return "Encounter service is unavailable right now.";
      return forceEncounterHandler(key, shiny);
    },
  },

  mute: modCommand("mute", "/mute <name> [minutes]", "Mute a player in every chat (no minutes: until /unmute)"),
  unmute: modCommand("unmute", "/unmute <name>", "Lift a mute"),
  kick: modCommand("kick", "/kick <name>", "Disconnect a player"),
  ban: modCommand("ban", "/ban <name> [minutes]", "Ban a player and kick them (no minutes: until /unban)"),
  unban: modCommand("unban", "/unban <name>", "Lift a ban"),

  jackpot: {
    usage: "/jackpot",
    desc: "Force YOUR next casino spin to be the 777 jackpot",
    run: () => {
      if (!forceJackpotHandler) return "Casino service is unavailable right now.";
      forceJackpotHandler(); // server validates admin + flags only YOUR wallet
      return "Your next casino spin will be the JACKPOT. Go pull the lever!";
    },
  },

  give: {
    usage: "/give [user] <item|pokemon> [qty|level] [shiny]",
    desc: "Add an item to your bag or a Pokémon to your party; name a player first to give it to them",
    run: (args) => {
      const usage = "Usage: /give [user] <item|pokemon> [qty|level] [shiny]";
      if (!args.length) return usage;
      // "shiny" anywhere, and a trailing number or "lv100" / "lvl 100" / "level 100" as qty or level.
      let shiny = false;
      let parts = args.filter((p) => (p.toLowerCase() === "shiny" ? ((shiny = true), false) : true));
      let num = NaN;
      const lvTail = parts[parts.length - 1]?.match(/^(?:lv|lvl|level|l)?\.?(\d+)$/i);
      if (parts.length > 1 && lvTail) {
        num = parseInt(lvTail[1], 10); parts = parts.slice(0, -1);
        if (parts.length > 1 && /^(lv|lvl|level)$/i.test(parts[parts.length - 1])) parts = parts.slice(0, -1);
      }
      const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
      const itemNamed = (s: string) => allItems().find((i) => i.name.toLowerCase() === s.toLowerCase())?.name;
      const knownItems = allItems().length > 0;
      const name = parts.join(" ").trim();
      if (!name) return usage;
      // A Pokémon must NEVER be a bag item — a real species goes to the party (the number is its level).
      const sp = species(keyOf(name));
      if (sp) {
        const key = keyOf(name);
        if (player.party.length >= 6) return `Your party is full (6/6), can't add ${sp.name}.`;
        const lvl = Math.max(1, Math.min(100, Number.isNaN(num) ? 5 : num));
        const hp = maxHpFor(key, lvl);
        const gift = { species: key, name: sp.name, level: lvl, exp: expForLevel(lvl), hp, maxHp: hp, shiny, moves: initialMoves(key, lvl) };
        addToParty(gift);
        adminGrant({ mon: gift });
        refreshPartyBar();
        return `Added ${shiny ? "shiny " : ""}${sp.name} (Lv ${lvl}) to your party!`;
      }
      // "/give <user> <pokemon|item> …": the first word is a player (into their Item Box).
      if (parts.length > 1) {
        const user = parts[0];
        const rest = parts.slice(1).join(" ");
        const sp2 = species(keyOf(rest));
        if (sp2) {
          if (!adminGivePokemonToHandler) return "Pokemon service is unavailable right now.";
          const lvl = Math.max(1, Math.min(100, Number.isNaN(num) ? 5 : num));
          adminGivePokemonToHandler(user, keyOf(rest), lvl, shiny);
          return `Giving ${shiny ? "shiny " : ""}${sp2.name} (Lv ${lvl}) to ${user}…`;
        }
        const item2 = itemNamed(rest);
        if (item2 && !itemNamed(name)) {
          if (!adminGiveItemToHandler) return "Item service is unavailable right now.";
          const qty = Number.isNaN(num) ? 1 : Math.max(1, num);
          adminGiveItemToHandler(user, item2, qty);
          return `Giving ${qty > 1 ? qty + "× " : ""}${item2} to ${user}…`;
        }
      }
      // Only real items go in the bag (a typo used to make a junk bag entry).
      const item = itemNamed(name) ?? (knownItems ? undefined : name);
      if (!item) return `No item or Pokémon called "${name}".`;
      const qty = Number.isNaN(num) ? 1 : num;
      if (qty < 1) return usage;
      player.bag[item] = (player.bag[item] ?? 0) + qty;
      adminGrant({ item, qty });
      scheduleSave();
      return `Added ${qty}× ${item} to your bag.`;
    },
  },

  money: {
    usage: "/money <amount>",
    desc: "Set your money",
    run: (args) => {
      const n = parseInt(args[0], 10);
      if (!(n >= 0)) return "Usage: /money <amount>";
      if (!adminMoneyHandler) return "Money service is unavailable right now.";
      adminMoneyHandler(n); // server validates admin + sets the authoritative balance
      return `Money set to ₽${n.toLocaleString()}.`;
    },
  },

  givemoney: {
    usage: "/givemoney <amount>",
    desc: "Add PokeDollars to your balance (enter how much to give yourself)",
    run: (args) => {
      const n = parseInt(args[0], 10);
      if (!(n >= 1)) return "Usage: /givemoney <amount>";
      if (!adminGiveMoneyHandler) return "Money service is unavailable right now.";
      adminGiveMoneyHandler(n); // server validates admin + adds to the authoritative balance
      return `Gave yourself ₽${n.toLocaleString()}.`;
    },
  },

  givepp: {
    usage: "/givepp <amount>",
    desc: "Add Philanthropist Points to your balance",
    run: (args) => {
      const n = parseInt(args[0], 10);
      if (!(n >= 1)) return "Usage: /givepp <amount>";
      if (!adminGivePpHandler) return "PP service is unavailable right now.";
      adminGivePpHandler(n); // server validates admin + adds to the authoritative balance
      return `Gave yourself ${n.toLocaleString()} PP.`;
    },
  },

  givemoneyto: {
    usage: "/givemoneyto <user> <amount>",
    desc: "Give PokeDollars to another player",
    run: (args) => {
      const user = args[0];
      const n = parseInt(args[1], 10);
      if (!user || !(n >= 1)) return "Usage: /givemoneyto <user> <amount>";
      if (!adminGiveMoneyToHandler) return "Money service is unavailable right now.";
      adminGiveMoneyToHandler(user, n); // server validates admin, applies, and notifies both
      return `Giving ₽${n.toLocaleString()} to ${user}…`;
    },
  },

  giveitemto: {
    usage: "/giveitemto <user> <item> [qty]",
    desc: "Give an item to another player (into their Item Box)",
    run: (args) => {
      const user = args[0];
      let parts = args.slice(1);
      if (!user || !parts.length) return "Usage: /giveitemto <user> <item> [qty]";
      let qty = 1;
      const last = parts[parts.length - 1];
      if (parts.length > 1 && /^\d+$/.test(last)) { qty = Math.max(1, parseInt(last, 10)); parts = parts.slice(0, -1); }
      const item = parts.join(" ").trim();
      if (!item) return "Usage: /giveitemto <user> <item> [qty]";
      // A Pokémon must never be gifted as a bag item — route the admin to the right command.
      if (species(item.toLowerCase().replace(/[^a-z0-9]/g, ""))) return `"${item}" is a Pokemon. Use /givepokemonto instead.`;
      if (!adminGiveItemToHandler) return "Item service is unavailable right now.";
      adminGiveItemToHandler(user, item, qty); // server validates admin, applies, and notifies both
      return `Giving ${qty > 1 ? qty + "× " : ""}${item} to ${user}…`;
    },
  },

  givepokemonto: {
    usage: "/givepokemonto <user> <species> [level] [shiny]",
    desc: "Give a Pokemon to another player (into their Item Box)",
    run: (args) => {
      const user = args[0];
      let parts = args.slice(1);
      if (!user || !parts.length) return "Usage: /givepokemonto <user> <species> [level] [shiny]";
      let shiny = false;
      parts = parts.filter((p) => (p.toLowerCase() === "shiny" ? ((shiny = true), false) : true));
      let lvl = 5;
      const last = parts[parts.length - 1];
      if (parts.length > 1 && /^\d+$/.test(last)) { lvl = Math.max(1, Math.min(100, parseInt(last, 10))); parts = parts.slice(0, -1); }
      const raw = parts.join(" ");
      const key = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!key) return "Usage: /givepokemonto <user> <species> [level] [shiny]";
      const sp = species(key);
      if (!sp) return `No Pokemon called "${raw}".`;
      if (!adminGivePokemonToHandler) return "Pokemon service is unavailable right now.";
      adminGivePokemonToHandler(user, key, lvl, shiny); // server validates admin, applies, and notifies both
      return `Giving ${shiny ? "shiny " : ""}${sp.name} (Lv ${lvl}) to ${user}…`;
    },
  },

  givegm: {
    usage: "/givegm [user] <days>",
    desc: "Grant Gold Membership — yourself, or another player (0 days = revoke)",
    run: (args) => {
      if (!adminGmHandler) return "Membership service is unavailable right now.";
      // /givegm <days> = yourself ; /givegm <user> <days> = that player.
      const target = args.length >= 2 ? args[0] : null;
      const days = parseInt(args[args.length >= 2 ? 1 : 0], 10);
      if (!(days >= 0 && days <= 3650)) return "Usage: /givegm [user] <days 0-3650>";
      adminGmHandler(target, days); // server validates admin + resolves the target + notifies
      return target ? `Requesting Gold Membership for ${target}…` : days > 0 ? `Requesting Gold Membership (${days}d)…` : "Revoking your Gold Membership…";
    },
  },

  fishcontest: {
    usage: "/fishcontest [minutes | stop]",
    desc: "Start the Fishing Contest at Angler's Lake (default 60 min), or stop it (the winner gets the pack)",
    run: (args) => {
      if (!fishContestHandler) return "Event service is unavailable right now.";
      const a = String(args[0] ?? "").toLowerCase();
      if (a === "stop" || a === "end" || a === "off") { fishContestHandler("stop"); return "Ending the Fishing Contest…"; }
      if (a && !/^\d+$/.test(a)) return "Usage: /fishcontest [minutes | stop]";
      const mins = a ? Math.max(1, Math.min(1440, parseInt(a, 10))) : 60;
      fishContestHandler(mins);
      return `Starting a Fishing Contest for ${mins} min…`;
    },
  },

  goldrush: {
    usage: "/goldrush <map> [minutes]",
    desc: "Start a Gold Rush on a map (Aerodactylite drops there; default 60 min)",
    run: (args) => args.length ? runEvent("goldrush", args) : "Usage: /goldrush <map> [minutes]",
  },

  startswarm: {
    usage: "/startswarm [map] [minutes]",
    desc: "Start a Swarm (no map = random route; server picks the species; default 120 min)",
    run: (args) => {
      if (!eventHandler) return "Event service is unavailable right now.";
      // No args → random swarm (map "" tells the server to pick). Else parse map [minutes].
      if (!args.length) { eventHandler("swarm", "", 120); return "Starting a random Swarm…"; }
      return runEvent("swarm", args, 120);
    },
  },

  // ★ THE ONLY WAY AN EVENT EVER RUNS. There is no calendar — a seasonal event exists because an
  // admin opened it here, and it stays open until an admin closes it. [hours] is optional and only
  // there to make an event that expires on its own (useful for a test).
  season: {
    usage: "/season [easter|summer|halloween|christmas|off] [hours]",
    desc: "Open a seasonal event (runs until you close it; [hours] to auto-close). 'off' = close it",
    run: (args) => {
      if (!seasonHandler) return "Season service is unavailable right now.";
      const live = activeSeason();
      if (!args.length) {
        const until = seasonUntil();
        const now = live ? `${SEASON_LABEL[live]} is running.` : "No event is running.";
        const how = !live ? "" : until ? ` (${Math.max(1, Math.round((until - Date.now()) / 3600_000))}h left)` : " (until you close it)";
        return `${now}${how} — /season <easter|summer|halloween|christmas|off> [hours]`;
      }
      const word = args[0].toLowerCase();
      const hours = args[1] && /^\d+$/.test(args[1]) ? Math.max(0, Math.min(720, parseInt(args[1], 10))) : 0;
      // "none" kept as an alias for "off" — it used to mean "shut them all", which is now just off.
      if (word === "off" || word === "none") {
        seasonHandler(null, 0);
        return live ? `Closing ${SEASON_LABEL[live]}…` : "No event was running.";
      }
      if (!SEASONS.includes(word as Season)) return "Usage: /season <easter|summer|halloween|christmas|anniversary|off> [hours]";
      seasonHandler(word as Season, hours);
      return hours
        ? `Opening ${SEASON_LABEL[word as Season]} for ${hours}h…`
        : `Opening ${SEASON_LABEL[word as Season]} — it runs until you /season off.`;
    },
  },

  // The x2 events (shared x2.ts): each stays on until turned off here.
  x2: {
    usage: "/x2 [shiny|legend] [on|off]",
    desc: "Start or end an x2 Shiny (also shiny mounts) or x2 Legendary event; no arguments shows both",
    run: (args) => {
      if (!x2Handler) return "The x2 service is unavailable right now.";
      const show = () => `x2 Shiny: ${x2State.shiny ? "ON" : "off"} · x2 Legendary: ${x2State.legend ? "ON" : "off"}`;
      if (!args.length) return `${show()} — /x2 <shiny|legend> <on|off>`;
      const kind = args[0].toLowerCase().replace(/^legendary$/, "legend");
      const word = (args[1] ?? "").toLowerCase();
      if ((kind !== "shiny" && kind !== "legend") || (word !== "on" && word !== "off")) return "Usage: /x2 <shiny|legend> <on|off>";
      x2Handler(kind, word === "on");
      return `Turning the ${kind === "shiny" ? "x2 Shiny" : "x2 Legendary"} event ${word}…`;
    },
  },

  // Quick-test shortcuts: spawn a random Swarm / Gold Rush immediately (server picks the map).
  newswarm: {
    usage: "/newswarm",
    desc: "Spawn a random Swarm right now (for testing)",
    run: () => { if (!eventHandler) return "Event service is unavailable right now."; eventHandler("swarm", "", 120); return "Spawning a random Swarm now…"; },
  },
  newchest: {
    usage: "/newchest [map name]",
    desc: "Put a Treasure Chest down now, on this map name or a random one (for testing)",
    run: (args) => { if (!chestHandler) return "Not connected."; chestHandler.spawn(args.join(" ")); return "Asking for a Treasure Chest…"; },
  },
  wbspawn: {
    usage: "/wbspawn [pokemon] [| map name] [| hp]",
    desc: "Bring a World Boss now: random, or that Pokemon, on that map; a test one with less HP (admin)",
    run: (args) => {
      if (!wbHandler) return "Not connected.";
      const [sp, map, hp] = args.join(" ").split("|").map((x) => x.trim());
      wbHandler.spawn(sp || undefined, map || undefined, Number(hp) > 0 ? Number(hp) : undefined);
      return "Asking for a World Boss…";
    },
  },
  wbdespawn: {
    usage: "/wbdespawn",
    desc: "Take the World Boss away (no prizes); the next is timed from now (admin)",
    run: () => { if (!wbHandler) return "Not connected."; wbHandler.despawn(); return "Taking the World Boss away…"; },
  },
  startclanwar: {
    usage: "/startclanwar <t1|t2> [minutes]",
    desc: "Start a Clan War now that lasts that many minutes (admin)",
    run: (args) => startClanWarCmd(String(args[0] ?? ""), Number(args[1]) || 40),
  },
  opentournament: {
    usage: "/opentournament <type> [minutes]",
    desc: "Open sign-up for a tournament that starts in that many minutes (admin)",
    run: (args) => openTournamentCmd(String(args[0] ?? ""), Number(args[1]) || 5),
  },
  newgr: {
    usage: "/newgr",
    desc: "Spawn a random Gold Rush right now (for testing)",
    run: () => { if (!eventHandler) return "Event service is unavailable right now."; eventHandler("goldrush", "", 60); return "Spawning a random Gold Rush now…"; },
  },

  boostspeed: {
    usage: "/boostspeed [multiplier | off]",
    desc: "Set your own movement speed, e.g. 1.25 or 1.5 (no number toggles 2×; local only)",
    run: (args) => runSpeed(args, "/boostspeed [multiplier | off]"),
  },

  speed: {
    usage: "/speed <multiplier | off>",
    desc: "Same as /boostspeed: /speed 1.25, /speed 1.5, /speed off",
    run: (args) => runSpeed(args, "/speed <multiplier | off>"),
  },

  dev: {
    usage: "/dev",
    desc: "Open the Dev Panel: players, moderation, inventories, server, events",
    run: () => { showDevPanel(); return "Dev Panel"; },
  },

  heal: {
    usage: "/heal",
    desc: "Fully heal your party (HP + PP)",
    run: () => {
      if (!player.party.length) return "Your party is empty.";
      healParty();
      refreshPartyBar();
      return "Your party was fully healed.";
    },
  },

  catch: {
    usage: "/catch <species> [level] [shiny]",
    desc: "Add a Pokémon to your party (add 'shiny' for a shiny)",
    run: (args) => {
      if (!args.length) return "Usage: /catch <species> [level] [shiny]";
      let parts = [...args];
      // optional 'shiny' token anywhere in the args
      let shiny = false;
      parts = parts.filter((p) => (p.toLowerCase() === "shiny" ? ((shiny = true), false) : true));
      let lvl = 5;
      const last = parts[parts.length - 1];
      if (parts.length > 1 && /^\d+$/.test(last)) { lvl = Math.max(1, Math.min(100, parseInt(last, 10))); parts = parts.slice(0, -1); }
      const raw = parts.join(" ");
      const key = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
      const sp = species(key);
      if (!sp) return `No Pokémon called "${raw}".`;
      const hp = maxHpFor(key, lvl);
      const gift = { species: key, name: sp.name, level: lvl, exp: expForLevel(lvl), hp, maxHp: hp, shiny, moves: initialMoves(key, lvl) };
      addToParty(gift);
      adminGrant({ mon: gift });
      refreshPartyBar();
      return `Added ${shiny ? "✦ shiny " : ""}${sp.name} (Lv ${lvl}) to your party!`;
    },
  },

  tp: {
    usage: "/tp <map name | map number | username>",
    desc: "Teleport to a map, or to another online player",
    run: (args) => {
      const target = args.join(" ").trim();
      if (!target) return "Usage: /tp <map name | map number | username>";
      if (!teleportHandler) return "Teleport is unavailable right now.";
      return teleportHandler(target);
    },
  },
  wtw: {
    usage: "/wtw",
    desc: "Toggle walk-through-walls (no-clip) + no wild encounters on/off",
    run: () => {
      if (!noclipHandler) return "Walk-through-walls is unavailable right now.";
      return noclipHandler()
        ? "Walk-through-walls is now ON (wild encounters disabled). Type /wtw again to turn it off."
        : "Walk-through-walls is now OFF.";
    },
  },

  // --- fixing up a Pokémon -----------------------------------------------------------
  // ⚠ WHY THESE EXIST. Setting a Pokémon's IVs used to mean SURGERY ON THE LIVE DATABASE: stop the
  // server (everyone online gets dropped), hand-write SQL against saves.db, re-derive the maxHp
  // formula in a throwaway script — which is a silent corruption waiting to happen the first time
  // someone types the wrong base stat — then restart and hope. These do the same job through the
  // game's OWN code (recalcMaxHp, scheduleSave), on a live server, with no downtime and nothing to
  // get wrong. If you ever find yourself opening saves.db by hand again, add a command instead.
  setiv: {
    usage: "/setiv <slot 1-6> <hp> <atk> <def> <spa> <spd> <spe>   |   /setiv <slot> max",
    desc: "Set a party Pokémon's IVs (0-31 each, or 'max' for all 31)",
    run: (args) => {
      const mon = partySlot(args[0]);
      if (typeof mon === "string") return mon;
      let vals: number[];
      if ((args[1] ?? "").toLowerCase() === "max") vals = [31, 31, 31, 31, 31, 31];
      else {
        vals = args.slice(1, 7).map((n) => parseInt(n, 10));
        if (vals.length !== 6 || vals.some((v) => !(v >= 0 && v <= 31)))
          return "Usage: /setiv <slot 1-6> <hp> <atk> <def> <spa> <spd> <spe>   (0-31 each), or /setiv <slot> max";
      }
      mon.ivs = { hp: vals[0], atk: vals[1], def: vals[2], spa: vals[3], spd: vals[4], spe: vals[5] };
      recalcMaxHp(mon);          // the HP IV moves maxHp — the ONE thing a hand-edit always forgets
      mon.hp = mon.maxHp;
      scheduleSave();
      refreshPartyBar();
      return `${cap(mon.name)}: IVs ${ivString(mon.ivs)} (total ${vals.reduce((a, b) => a + b, 0)}/186). Hidden Power is now ${hiddenPowerType(mon.ivs)}.`;
    },
  },
  setev: {
    usage: "/setev <slot 1-6> <hp> <atk> <def> <spa> <spd> <spe>   |   /setev <slot> clear",
    desc: "Set a party Pokémon's EVs (max 252 per stat, 510 total)",
    run: (args) => {
      const mon = partySlot(args[0]);
      if (typeof mon === "string") return mon;
      let vals: number[];
      if ((args[1] ?? "").toLowerCase() === "clear") vals = [0, 0, 0, 0, 0, 0];
      else {
        vals = args.slice(1, 7).map((n) => parseInt(n, 10));
        if (vals.length !== 6 || vals.some((v) => !(v >= 0 && v <= EV_MAX_STAT)))
          return `Usage: /setev <slot 1-6> <hp> <atk> <def> <spa> <spd> <spe>   (0-${EV_MAX_STAT} each), or /setev <slot> clear`;
        // ⚠ Enforced here on purpose. EVs are the one stat block with a BUDGET, and the game caps
        // it in gainEvs (client) and awardEvs (server). An admin command that quietly wrote 252
        // across the board would hand out a Pokémon the game itself says cannot exist — and the
        // anti-cheat shadow would be right to flag it.
        const total = vals.reduce((a, b) => a + b, 0);
        if (total > EV_MAX_TOTAL)
          return `That's ${total} EVs — the limit is ${EV_MAX_TOTAL} in total (and ${EV_MAX_STAT} in any one stat). You're ${total - EV_MAX_TOTAL} over.`;
      }
      mon.evs = { hp: vals[0], atk: vals[1], def: vals[2], spa: vals[3], spd: vals[4], spe: vals[5] };
      recalcMaxHp(mon);          // HP EVs move maxHp
      mon.hp = mon.maxHp;
      scheduleSave();
      refreshPartyBar();
      const spent = vals.reduce((a, b) => a + b, 0);
      return `${cap(mon.name)}: EVs ${ivString(mon.evs)} — ${spent}/${EV_MAX_TOTAL} spent, ${EV_MAX_TOTAL - spent} left.`;
    },
  },
  hiddenpower: {
    usage: "/hiddenpower <slot 1-6> <type>",
    desc: "Give a Pokémon the BEST possible IVs for a given Hidden Power type",
    run: (args) => {
      const mon = partySlot(args[0]);
      if (typeof mon === "string") return mon;
      const want = (args[1] ?? "").toLowerCase();
      const type = HP_TYPES.find((t) => t.toLowerCase() === want);
      if (!type) return `Usage: /hiddenpower <slot> <type>. Types: ${HP_TYPES.join(", ")}.`;
      const best = bestIvsForHiddenPower(type);
      if (!best) return `No IV spread produces Hidden Power ${type}.`; // can't happen; here for honesty
      mon.ivs = best;
      recalcMaxHp(mon);
      mon.hp = mon.maxHp;
      scheduleSave();
      refreshPartyBar();
      const total = Object.values(best).reduce((a, b) => a + b, 0);
      return `${cap(mon.name)}: Hidden Power ${type}, with the best IVs that type allows — ${ivString(best)} (total ${total}/186).`;
    },
  },
  setnature: {
    usage: "/setnature <slot 1-6> <nature>",
    desc: "Set a party Pokémon's nature",
    run: (args) => {
      const mon = partySlot(args[0]);
      if (typeof mon === "string") return mon;
      const want = (args[1] ?? "").toLowerCase();
      const nat = NATURES.find((n) => n.toLowerCase() === want);
      if (!nat) return `Usage: /setnature <slot> <nature>. Natures: ${NATURES.join(", ")}.`;
      mon.nature = nat;
      recalcMaxHp(mon); // nature never touches HP, but keep the bar honest if anything else moved
      scheduleSave();
      refreshPartyBar();
      return `${cap(mon.name)} is now ${nat}.`;
    },
  },
  setability: {
    usage: "/setability <slot 1-6> <ability>",
    desc: "Set a party Pokémon's ability (must be one its species can have)",
    run: (args) => {
      const mon = partySlot(args[0]);
      if (typeof mon === "string") return mon;
      const slots = abilitiesOf(mon.species);
      if (!slots.length) return `${cap(mon.name)} has no abilities in the data.`;
      const want = args.slice(1).join(" ").trim().toLowerCase();
      const ab = slots.find((a) => a.toLowerCase() === want);
      if (!ab) return `${cap(mon.name)} can have: ${slots.join(", ")}.`;
      mon.ability = ab;
      scheduleSave();
      refreshPartyBar();
      return `${cap(mon.name)}'s ability is now ${ab}.`;
    },
  },
  helditem: {
    usage: "/helditem <slot 1-6> <item name | none>",
    desc: "Give a party Pokémon a held item (or 'none' to take it away)",
    run: (args) => {
      const mon = partySlot(args[0]);
      if (typeof mon === "string") return mon;
      const want = args.slice(1).join(" ").trim();
      if (!want) return "Usage: /helditem <slot 1-6> <item name | none>";
      if (want.toLowerCase() === "none") {
        const had = mon.heldItem;
        mon.heldItem = undefined;
        scheduleSave(); refreshPartyBar();
        return had ? `${cap(mon.name)} is no longer holding the ${had}.` : `${cap(mon.name)} wasn't holding anything.`;
      }
      const def = allItems().find((i) => i.name.toLowerCase() === want.toLowerCase());
      if (!def) return `No such item "${want}".`;
      mon.heldItem = def.name;
      scheduleSave();
      refreshPartyBar();
      return `${cap(mon.name)} is now holding the ${def.name}.`;
    },
  },
  setshiny: {
    usage: "/setshiny <slot 1-6> [on|off]",
    desc: "Make a party Pokémon shiny (or not)",
    run: (args) => {
      const mon = partySlot(args[0]);
      if (typeof mon === "string") return mon;
      const arg = (args[1] ?? "on").toLowerCase();
      if (!["on", "off"].includes(arg)) return "Usage: /setshiny <slot 1-6> [on|off]";
      mon.shiny = arg === "on";
      scheduleSave();
      refreshPartyBar();
      return `${cap(mon.name)} is ${mon.shiny ? "now SHINY" : "no longer shiny"}.`;
    },
  },
};

// --- helpers for the Pokémon-fixing commands ----------------------------------------
/** The party Pokémon in `slot` (1-6), or the error to print. */
function partySlot(arg: string): OwnedPokemon | string {
  const slot = parseInt(arg, 10);
  if (!(slot >= 1 && slot <= 6)) return "Slot must be 1-6.";
  const mon = player.party[slot - 1];
  if (!mon) return `No Pokémon in party slot ${slot}.`;
  return mon;
}
const ivString = (iv: Stats) => `HP ${iv.hp} / Atk ${iv.atk} / Def ${iv.def} / SpA ${iv.spa} / SpD ${iv.spd} / Spe ${iv.spe}`;
/** The EV budget. ⚠ Must match gainEvs (state.ts) and awardEvs (server/progression.ts). */
const EV_MAX_STAT = 252, EV_MAX_TOTAL = 510;
/** Every ability a species can legally have — its two normal slots and its Hidden Ability. */
function abilitiesOf(key: string): string[] {
  const ab = (species(key) as any)?.abilities;
  return ab ? [...new Set([ab["0"], ab["1"], ab["H"]].filter(Boolean) as string[])] : [];
}

/** The 16 Hidden Power types, in the order the IV formula indexes them (see battle.ts). */
const HP_TYPES = ["Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel",
  "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"];

/** The HIGHEST-total IVs that still produce Hidden Power `type`.
 *
 *  Only the PARITY of each IV feeds the formula, so every stat wants to be 31 (odd) or 30 (even) —
 *  never anything lower. That leaves just 64 spreads to check, so check them all rather than trust
 *  a remembered table. The ceiling is 183/186 for most types: two stats are forced even, and which
 *  two is not negotiable.
 *
 *  ⚠ TIE-BREAK: several spreads usually reach the same total. Prefer the one that dumps ATTACK,
 *  because Hidden Power is a SPECIAL move — anyone who wants a particular Hidden Power type is
 *  building a special attacker, and Attack is the stat they can afford to lose. */
export function bestIvsForHiddenPower(type: string): Stats | null {
  const STATS = ["hp", "atk", "def", "spe", "spa", "spd"] as const; // ⚠ the formula's own bit order
  let best: Stats | null = null;
  for (let mask = 0; mask < 64; mask++) {
    const iv = {} as Stats;
    STATS.forEach((s, i) => { (iv as any)[s] = (mask >> i) & 1 ? 31 : 30; });
    if (hiddenPowerType(iv) !== type) continue;
    const total = (t: Stats) => t.hp + t.atk + t.def + t.spa + t.spd + t.spe;
    if (!best || total(iv) > total(best) || (total(iv) === total(best) && iv.atk < best.atk)) best = iv;
  }
  return best;
}

export interface CommandResult {
  handled: boolean; // false → not a command, send to chat normally
  echo?: string; // command text to echo back to the caller in chat
  lines?: ChatSeg[][]; // chat output lines shown only to the caller
  toast?: string; // admin confirmation toast
}

/** Process a chat line. Anything starting with "/" is handled here (and never
 *  broadcast). Returns what the caller should render. */
export function handleChatCommand(text: string): CommandResult {
  const t = text.trim();
  if (!t.startsWith("/")) return { handled: false };
  const parts = t.slice(1).split(/\s+/);
  const name = parts[0].toLowerCase();
  const args = parts.slice(1);

  if (PUBLIC[name]) {
    // The command itself is never shown in chat, only what it answers (the owner's call 2026-12-17).
    return { handled: true, lines: PUBLIC[name](args) };
  }

  if (ADMIN[name] && !isAdmin() && STAFF_CMDS[name] && staffLevel() >= STAFF_CMDS[name]) {
    return { handled: true, toast: ADMIN[name].run(args) }; // a mod's /mute, a global mod's /ban, /tp …
  }
  if (ADMIN[name]) {
    if (!isAdmin()) return { handled: true, lines: [[{ t: `Unknown command "/${name}".`, c: "gray" }]] };
    const toast = ADMIN[name].run(args);
    // A command that edits one of the admin's own Pokémon: tell the server what it is now.
    if (MON_EDITS.has(name)) { const mon = player.party[parseInt(args[0], 10) - 1]; if (mon) adminSetMon(mon); }
    return { handled: true, toast };
  }

  const avail = isAdmin() ? [...Object.keys(PUBLIC), ...Object.keys(ADMIN)] : [...Object.keys(PUBLIC), ...Object.keys(STAFF_CMDS).filter((c) => staffLevel() >= STAFF_CMDS[c])];
  return { handled: true, lines: [[{ t: `Unknown command "/${name}". Available: ${avail.map((c) => "/" + c).join(", ")}`, c: "gray" }]] };
}
