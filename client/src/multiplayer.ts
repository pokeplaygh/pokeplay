import Phaser from "phaser";
import { showWinnersBox } from "./winnersbox";
import { crispName, nameStyle, nameplateColor, type NameFlags } from "./nameplate";
import { namesHidden, onNamesChange } from "./namevis";
import { setX2State } from "./state";
import { setContest } from "./fishcontest";
import { setShopOverrides } from "./shops";
import { Client, Room, getStateCallbacks } from "@colyseus/sdk";
import { tileToWorld } from "@pn/shared";
import { loadManifest, composeSheet, registerPhaserTexture, createWalkAnims, decodeAppearance, poseRestFrame, fishLineFrame, WALK_MOVE_MS, POSE_FRAMES } from "./paperdoll";
import { Follower, RAISED_DEPTH } from "./follower";
import { Mount, mountDef, DEFAULT_SURF_MOUNT, makeSurfSprite, updateSurfSprite, riderPedals, riderStands, mountLift } from "./mount";
import { FISH_ROD_OY } from "./fishing";
import { player, setBlessings, setAltars, setBlessedBy, type ItemBox } from "./state";
import { setSeason, type Season } from "./season";

const MOVE_MS = WALK_MOVE_MS; // remote step tween locked to the same walk pace
/** How much longer than its own time another trainer's step is drawn (see syncRemote). */
const STEP_CUSHION_MS = 45;

const RDELTA: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const behindTile = (t: { x: number; y: number }, dir: string) => {
  const d = RDELTA[dir] ?? [0, 1];
  return { x: t.x - d[0], y: t.y - d[1] };
};

/** One entry in the global online roster (the Social panel's "Online" list). */
export interface OnlinePlayer {
  name: string;
  gm: boolean;    // Gold Membership → gold name
  admin: boolean; // staff/admin → green name, pinned to the top
}

interface Remote {
  sprite: Phaser.GameObjects.Sprite;
  label: Phaser.GameObjects.Text;
  texKey: string;       // current texture key (default trainer, or remote_<id> once built)
  appearance?: string;  // last appearance string we built a texture for
  follower: Follower;   // this player's trailing lead Pokémon
  lead?: number;        // last lead dex # we set on the follower
  lastTile?: { x: number; y: number }; // remote's previous tile (for follower trailing)
  mount: Mount;         // this player's active ride (under/over their sprite)
  mountName?: string | null; // last mount name we applied
  surfBase?: Phaser.GameObjects.Sprite; // default surf blob (when mountName is the surf sentinel)
  direction: string;    // last reported facing (for mount animation)
  moving: boolean;      // last reported moving state (for mount animation)
  fishing?: boolean;    // last reported fishing state (holds the cast pose + rod)
  rod?: Phaser.GameObjects.Sprite; // rod overlay, shown while this remote is fishing
  arrived?: () => void; // what happens when the step being drawn lands
  goal?: { x: number; y: number; until: number }; // the step being drawn: where to, and by when (update() moves them)
  stepAt?: number;      // when their last step arrived (to follow their real pace)
  pace?: number;        // ms per tile they are moving at, as seen from here
  rest?: Phaser.Time.TimerEvent; // "they stopped", held back a moment (see syncRemote)
  shown?: boolean;      // drawn as moving (their step is still being played out)
}

/**
 * Connects to the Colyseus world room and renders other players who are on the
 * SAME map as us, as trainer sprites with name labels. Reuses the scene's
 * directional walk/idle anims (created by WorldScene).
 */
export class Multiplayer {
  private room?: Room;
  private remotes = new Map<string, Remote>();
  /** A click on another trainer (their sprite or name): who, and where on the page. */
  onPlayerClick: ((name: string, x: number, y: number, flags: NameFlags) => void) | null = null;
  private solo = false; // an instanced map (the Battle Tower arena): never draw anyone else
  private myMap = 1;
  private myInst = 1; // which copy of the map we are in (server instances.ts), from our own player entry
  private spectating = false;
  private _online = 0;
  // Pending resolvers for a requestOnlineList() round-trip (the Social panel).
  private onlineListResolvers: ((list: OnlinePlayer[]) => void)[] = [];
  // Active Honey / Shiny Lure map boosts: map name -> expiry (epoch ms).
  private boostHoney = new Map<string, number>();
  private boostLure = new Map<string, number>();
  private goldRush = new Map<string, number>();                         // map → until-ms
  private swarms = new Map<string, { until: number; tiers: any }>();    // map → {until, swarm tiers}

  /** Called whenever the visible remote set changes (for HUD refresh). */
  onPlayersChanged?: () => void;

  /** Called when the server force-disconnects us (the wallet signed in elsewhere). */
  onKicked?: (info: { reason?: string }) => void;

  /** Maintenance mode was switched (client maintenance.ts). `staff`: we may stay (an admin or a
   *  Global Moderator); otherwise the server is about to send us out. */
  onMaintenance?: (m: { on?: boolean; message?: string; closed?: boolean; staff?: boolean }) => void;

  /** Called on an UNEXPECTED disconnect (e.g. the server restarted on deploy) so
   *  the client can reconnect + reload its saved state. Not fired for our own
   *  deliberate kick (code 4000). */
  onDisconnect?: (code: number) => void;

  /** Called when a remote player steps onto a new tile (same map). WorldScene
   *  uses it to play the tall-grass rustle at that tile — so the grass animation
   *  is multiplayer-synced purely from position, exactly like the original. */
  onRemoteStep?: (x: number, y: number) => void;
  /** Is this tile on a raised walkway (a platform, a bridge)? The scene answers (WorldScene.raisedTile). */
  raisedTile?: (x: number, y: number) => boolean;

  /** Called when another player mines a rock (or the server syncs already-mined rocks on
   *  map entry), so WorldScene can show it depleted + replenishing. */
  onRemoteRock?: (map: number, tx: number, ty: number, remainingSec: number, gold: boolean) => void;
  onRemotePC?: (map: number, x: number, y: number, until: number) => void; // a Portable PC placed/synced
  onChest?: (map: number, x: number, y: number, until: number) => void;    // a Treasure Chest appeared/synced
  onChestGone?: (map: number, x: number, y: number) => void;               // someone opened it
  onChestResult?: (r: { x: number; y: number; error?: string; gone?: boolean; reward?: { item: string; qty: number } }) => void;

  constructor(
    private scene: Phaser.Scene,
    private charKey: string,
    private endpoint = Multiplayer.defaultEndpoint(),
  ) {}

  /**
   * Where to reach the Colyseus server. In production the client is served over
   * HTTPS (e.g. play.pokeplay.fun) and the websocket is reverse-proxied on
   * the SAME origin by Caddy, so we connect to `wss://<host>` (no CORS, no
   * separate port). In local dev we hit the dev server on :2567.
   */
  static defaultEndpoint(): string {
    if (location.protocol === "https:") return `wss://${location.host}`;
    return `ws://${location.hostname}:2567`;
  }

  async connect(
    name: string,
    map: number,
    x: number,
    y: number,
    extra: { spectate?: boolean; token?: string; appearance?: string; lead?: number } = {},
  ): Promise<Room> {
    this.myMap = map;
    this.spectating = !!extra.spectate;
    // An admin hides or shows names in their own view (namevis.ts): the ones already drawn follow.
    onNamesChange(() => { for (const r of this.remotes.values()) r.label.setVisible(!namesHidden()); });
    const client = new Client(this.endpoint);
    this.room = await client.joinOrCreate("world", { name, map, x, y, ...extra });
    // Colyseus 0.17+ retries a dropped socket on its own, but the server never holds a seat for that
    // (no allowReconnection), and our own reconnect reloads the saved state. Keep ours: one path.
    this.room.reconnection.enabled = false;
    const me = this.room.sessionId;
    const $ = getStateCallbacks(this.room);

    $(this.room.state).players.onAdd((player: any, id: string) => {
      if (id === me) {
        // Our own entry carries our map instance: when the server moves us to another one, show
        // the trainers there instead (the server sends only those of our instance).
        const take = () => {
          const n = Number(player.inst) || 1;
          if (n === this.myInst) return;
          this.myInst = n;
          this.resync();
          this.onPlayersChanged?.();
        };
        $(player).onChange(take);
        take();
        return;
      }
      $(player).onChange(() => this.syncRemote(id, player));
      this.syncRemote(id, player);
    });
    $(this.room.state).players.onRemove((_p: any, id: string) => this.dropRemote(id));

    // Global online total (all maps), pushed by the server whenever it changes.
    this.room.onMessage("online", (n: number) => {
      this._online = n;
      this.onPlayersChanged?.();
    });

    // Reply to a requestOnlineList(): the full cross-instance roster for the Social panel.
    this.room.onMessage("online:list", (list: OnlinePlayer[]) => {
      const rs = this.onlineListResolvers;
      this.onlineListResolvers = [];
      rs.forEach((r) => r(Array.isArray(list) ? list : []));
    });

    // Authoritative balance push (server-owned money: gym income, admin, buys).
    this.room.onMessage("econ", (m: any) => {
      // Money AND Philanthropist Points are server-owned; the server pushes the authoritative
      // balances here, and this is the only place either of them changes.
      if (typeof m?.pp === "number") player.pp = Math.max(0, m.pp | 0);
      if (typeof m?.ppEarned === "number") player.ppEarned = Math.max(0, m.ppEarned | 0);
      if (Array.isArray(m?.deeds)) player.deeds = m.deeds;
      if (typeof m?.credits === "number") player.credits = Math.max(0, Math.floor(m.credits));
      this.econCb?.(m);
      if (this.pendingBuy) { const r = this.pendingBuy; this.pendingBuy = null; r(m); }
    });
    this.room.onMessage("rock:result", (m: any) => {
      if (this.pendingRockBreak) { const r = this.pendingRockBreak; this.pendingRockBreak = null; r(m); }
    });
    this.room.onMessage("gift:result", (m: any) => {
      if (this.pendingGift) { const r = this.pendingGift; this.pendingGift = null; r(m); }
    });
    this.room.onMessage("fish:bar", (m: any) => { this.pendingFishBar?.(typeof m?.u === "number" ? m.u : null); });
    this.room.onMessage("fish:xp", (m: any) => {
      if (typeof m?.fishingXp === "number") this.fishXpCb?.({ xp: Number(m.xp) || 0, fishingXp: m.fishingXp, perfect: !!m.perfect, elite: !!m.elite });
    });
    this.room.onMessage("mine:xp", (m: any) => {
      if (typeof m?.miningXp === "number") this.mineXpCb?.({ xp: Number(m.xp) || 0, miningXp: m.miningXp });
    });
    this.room.onMessage("open:result", (m: any) => {
      if (this.pendingOpen) { const r = this.pendingOpen; this.pendingOpen = null; r(m); }
    });
    this.room.onMessage("mon:result", (m: any) => {
      if (this.pendingMon) { const r = this.pendingMon; this.pendingMon = null; r(m); }
    });
    this.room.onMessage("ach:result", (m: any) => {
      if (this.pendingAch) { const r = this.pendingAch; this.pendingAch = null; r(m); }
    });
    this.room.onMessage("quest:result", (m: any) => {
      if (this.pendingQuest) { const r = this.pendingQuest; this.pendingQuest = null; r(m); }
    });
    this.room.onMessage("shop:token:result", (m: any) => {
      if (this.pendingTokenBuy) { const r = this.pendingTokenBuy; this.pendingTokenBuy = null; r(m); }
    });
    this.room.onMessage("buy:play:result", (m: any) => {
      if (this.pendingPlayBuy) { const r = this.pendingPlayBuy; this.pendingPlayBuy = null; r(m); }
    });

    // Honey / Shiny Lure map boosts: a live update, or the full active set on join.
    this.room.onMessage("boost", (m: { kind: string; map: string; until: number }) =>
      (m.kind === "lure" ? this.boostLure : this.boostHoney).set(m.map, m.until));
    this.room.onMessage("boost:sync", (m: { honey?: { map: string; until: number }[]; lure?: { map: string; until: number }[] }) => {
      for (const b of m.honey ?? []) this.boostHoney.set(b.map, b.until);
      for (const b of m.lure ?? []) this.boostLure.set(b.map, b.until);
    });

    // Gold Rush / Swarm global events: a live update, or the full active set on join.
    this.room.onMessage("event", (m: { kind: string; map: string; until: number; tiers?: any }) => {
      if (m.kind === "goldrush") { m.until > Date.now() ? this.goldRush.set(m.map, m.until) : this.goldRush.delete(m.map); }
      else if (m.kind === "swarm") { m.until > Date.now() ? this.swarms.set(m.map, { until: m.until, tiers: m.tiers }) : this.swarms.delete(m.map); }
    });
    this.room.onMessage("event:sync", (m: { goldrush?: { map: string; until: number }[]; swarm?: { map: string; until: number; tiers: any }[] }) => {
      for (const e of m.goldrush ?? []) this.goldRush.set(e.map, e.until);
      for (const e of m.swarm ?? []) this.swarms.set(e.map, { until: e.until, tiers: e.tiers });
    });

    // The seasonal event (Easter / Summer / Halloween / Christmas): sent on join and again whenever
    // an admin opens or closes one. The server is the ONLY source of truth — there is no calendar for
    // the client to have an opinion of its own about (see season.ts).
    this.room.onMessage("season", (m: { season?: Season | null; until?: number; forced?: boolean }) => setSeason(m));
    this.room.onMessage("x2", (m: { shiny?: boolean; legend?: boolean }) => setX2State(m ?? {}));
    // The Fishing Contest (fishcontest.ts): on join, and whenever it starts, ends or its standings change.
    this.room.onMessage("fishcontest", (m: unknown) => setContest(m));
    this.room.onMessage("events:winners", (m: any) => showWinnersBox(Array.isArray(m?.winners) ? m.winners : []));
    this.room.onMessage("fishcontest:me", (m: any) => { setContest(m); const f = this.pendingContestMe; this.pendingContestMe = null; f?.(m?.mine ?? null); });
    this.room.onMessage("shops", (m: unknown) => setShopOverrides(m)); // event shops edited by an admin
    // The World Boss (server worldboss.ts): sent on join, when one appears or falls, and every few
    // seconds of its HP while it is being hit. `{ next }` = none out.
    this.room.onMessage("wb", (m: any) => {
      this.worldBoss = m && typeof m.species === "string"
        ? { species: String(m.species), name: String(m.name ?? m.species), map: String(m.map ?? ""), hp: Number(m.hp) || 0, maxHp: Number(m.maxHp) || 1, ends: Number(m.ends) || 0 }
        : null;
    });

    // Global blessings (drop-rate + world-EXP): a live update or the full state on join.
    const applyBlessing = (m: { drop?: number; world?: { until: number; stacks: number } }) => setBlessings(m);
    this.room.onMessage("blessing", applyBlessing);
    this.room.onMessage("blessing:sync", applyBlessing);
    this.room.onMessage("blessing:by", (m: Record<string, string>) => setBlessedBy(m ?? {}));

    // The Altars (server-owned): the three pots + whichever blessings are running.
    this.room.onMessage("altar", (m: any) => setAltars(m));
    this.room.send("altar:status"); // seed on join

    // Mining rock state (shared across players on a map): one live mine, or the full set of
    // already-mined rocks for a map when we enter it.
    this.room.onMessage("rock", (m: { map: number; x: number; y: number; respawnSec: number; gold: boolean }) =>
      this.onRemoteRock?.(m.map, m.x, m.y, m.respawnSec, m.gold));
    this.room.onMessage("rock:sync", (m: { map: number; rocks: { x: number; y: number; remainingSec: number; gold: boolean }[] }) => {
      for (const r of m.rocks ?? []) this.onRemoteRock?.(m.map, r.x, r.y, r.remainingSec, r.gold);
    });

    // Portable PCs (shared 1-hour heal/storage stations): one placed, or the full active set on entry.
    this.room.onMessage("portablepc", (m: { map: number; x: number; y: number; until: number }) => this.onRemotePC?.(m.map, m.x, m.y, m.until));
    this.room.onMessage("portablepc:sync", (m: { map: number; pcs: { x: number; y: number; until: number }[] }) => {
      for (const pc of m.pcs ?? []) this.onRemotePC?.(m.map, pc.x, pc.y, pc.until);
    });

    // Treasure Chests: one appeared, the set on this map (on entry), one was opened, our own try.
    this.room.onMessage("chest", (m: { map: number; x: number; y: number; until: number }) => this.onChest?.(m.map, m.x, m.y, m.until));
    this.room.onMessage("chest:sync", (m: { map: number; chests: { x: number; y: number; until: number }[] }) => {
      for (const c of m.chests ?? []) this.onChest?.(m.map, c.x, c.y, c.until);
    });
    this.room.onMessage("chest:gone", (m: { map: number; x: number; y: number }) => this.onChestGone?.(m.map, m.x, m.y));
    this.room.onMessage("chest:result", (m: any) => this.onChestResult?.(m));

    // The wallet just signed in elsewhere — this session is being closed.
    this.room.onMessage("kicked", (info: any) => this.onKicked?.(info ?? {}));
    this.room.onMessage("maintenance", (m: any) => this.onMaintenance?.(m ?? {}));
    // Unexpected close (server restart / network). 4000 = our own "signed in
    // elsewhere" kick, handled via the message above — don't double-handle it.
    this.room.onLeave((code: number) => { if (code !== 4000) this.onDisconnect?.(code); });
    return this.room;
  }

  send(map: number, x: number, y: number, direction: string, moving: boolean, inst?: number) {
    this.room?.send("move", inst ? { map, x, y, direction, moving, inst } : { map, x, y, direction, moving });
  }

  /** Our map instance (1, 2, …): at most 30 trainers share one copy of a map (server instances.ts). */
  get instance(): number { return this.myInst; }
  /** /instance [n]: where we are, or move to instance n (the server answers in chat). */
  sendInstance(n?: number) { this.room?.send("instance", n ? { n } : {}); }
  /** Staff /tp to a player: where they are (map, spot and instance), or null when not online. */
  locate(name: string): Promise<{ name: string; map: number; x: number; y: number; inst: number } | null> {
    const room = this.room;
    if (!room) return Promise.resolve(null);
    return new Promise((res) => {
      const t = setTimeout(() => { off?.(); res(null); }, 3000);
      const off = room.onMessage("locate", (m: any) => {
        clearTimeout(t); off?.();
        res(m && !m.missing && typeof m.map === "number" ? m : null);
      });
      room.send("locate", { name });
    });
  }

  /** Report caught species to the server for the global leaderboard. */
  reportCaught(species: string[]) {
    if (species?.length) this.room?.send("caught", { species });
  }

  // --- Honey / Shiny Lure map boosts ---
  mapHasHoney(map: string): boolean { return (this.boostHoney.get(map) ?? 0) > Date.now(); }
  mapHasLure(map: string): boolean { return (this.boostLure.get(map) ?? 0) > Date.now(); }
  /** Spread Honey / Shiny Lure on a map (1 hr, all players). */
  useBoost(kind: "honey" | "lure", map: string) { this.room?.send("boost:use", { kind, map }); }
  /** Activate a global blessing (1 hr, all players): drop-rate 2× or world-EXP +5%/stack. */
  useBlessing(kind: "drop" | "world", amount = 1) { this.room?.send("blessing:use", { kind, amount }); }
  /** Tell the server we mined a rock (so other players on this map see it deplete). */
  /** The swing timer started on this rock. */
  beginRock(map: string, x: number, y: number) { this.room?.send("rock:begin", { map, x, y }); }
  /** The swing timer finished: the server breaks it and resolves with what came of it. */
  breakRock(map: string, x: number, y: number, rarity: string, pick: string): Promise<any> {
    return new Promise((res) => {
      this.pendingRockBreak = res;
      this.room?.send("rock:break", { map, x, y, rarity, pick });
      setTimeout(() => { if (this.pendingRockBreak === res) { this.pendingRockBreak = null; res({}); } }, 8000);
    });
  }
  /** Ask the server which rocks on `map` are currently mined (called on map entry). */
  wantRocks(map: number) { this.room?.send("rock:want", { map }); }

  // --- Gold Rush / Swarm global events ---
  /** Is a Gold Rush active on `map`? Matches an exact-map rush OR an area-keyed rush that
   *  covers this sub-map (e.g. a "Mt Moon" rush covers "Mt Moon E1"). The trailing space
   *  guards against "Route 1" matching "Route 10". Used by drops, money and mining alike. */
  areaHasGoldRush(map: string): boolean {
    const now = Date.now();
    for (const [k, until] of this.goldRush) if (until > now && (map === k || map.startsWith(k + " "))) return true;
    return false;
  }
  /** Alias for call sites (Aerodactylite drops) that phrase it as an exact-map check. */
  mapHasGoldRush(map: string): boolean { return this.areaHasGoldRush(map); }
  mapHasSwarm(map: string): boolean { return (this.swarms.get(map)?.until ?? 0) > Date.now(); }
  /** Active swarm species tiers for a map (common..extremelyRare), or null if none. */
  swarmTiers(map: string): any | null { const s = this.swarms.get(map); return s && s.until > Date.now() ? s.tiers : null; }
  /** Admin: start a Gold Rush / Swarm on a map for N minutes (server verifies rank). */
  startEvent(kind: "goldrush" | "swarm", map: string, minutes: number, tiers?: any) {
    this.room?.send("event:start", { kind, map, minutes, tiers });
  }
  /** Admin: start (minutes) or stop the Fishing Contest (server verifies rank). */
  fishContest(minutes: number | "stop") {
    if (minutes === "stop") this.room?.send("event:stop", { kind: "fishcontest" });
    else this.room?.send("event:start", { kind: "fishcontest", minutes });
  }
  private pendingContestMe: ((mine: any) => void) | null = null;
  /** The Fishing Contest: the fresh standings, and this trainer's own best catch and place (or null). */
  contestMine(): Promise<any> {
    return new Promise((res) => {
      this.pendingContestMe = res;
      this.room?.send("fishcontest:me", {});
      setTimeout(() => { if (this.pendingContestMe === res) { this.pendingContestMe = null; res(null); } }, 4000);
    });
  }
  /** Admin: OPEN a seasonal event (or `null` to close it). `hours: 0` = it runs until an admin
   *  closes it. The server verifies rank and owns the clock. */
  /** An admin's /x2: turn the x2 Shiny or x2 Legendary event on or off. */
  setX2(kind: "shiny" | "legend", on: boolean) { this.room?.send("x2:set", { kind, on }); }
  setSeasonOverride(season: Season | null, hours: number) {
    this.room?.send("season:set", { season, hours });
  }
  stopEvent(kind: "goldrush" | "swarm", map: string) { this.room?.send("event:stop", { kind, map }); }
  /** The World Boss out now (HUD), or null. */
  worldBoss: { species: string; name: string; map: string; hp: number; maxHp: number; ends?: number } | null = null;
  /** /wbhp, /wbd and the Power Ticket: the server answers in the chat. */
  wbStatus(what: "hp" | "damage" | "ticket") { this.room?.send("wb:status", { what }); }
  /** /events: the server answers in chat with each daily event and when it last was. */
  dailyEvents() { this.room?.send("events:daily", {}); }
  /** /winners: the latest event winners; the answer fills the window (winnersbox.ts). */
  eventWinners() { this.room?.send("events:winners", {}); }
  /** Admin: bring a World Boss now (both optional), or take the one out away. */
  wbSpawn(species?: string, map?: string, hp?: number) { this.room?.send("wb:spawn", { species, map, hp }); }
  wbDespawn() { this.room?.send("wb:despawn", {}); }
  /** Active events for a status/list command: [{ kind, map, minsLeft }]. */
  activeEvents(): { kind: "goldrush" | "swarm"; map: string; minsLeft: number }[] {
    const now = Date.now(), out: { kind: "goldrush" | "swarm"; map: string; minsLeft: number }[] = [];
    for (const [map, until] of this.goldRush) if (until > now) out.push({ kind: "goldrush", map, minsLeft: Math.ceil((until - now) / 60000) });
    for (const [map, s] of this.swarms) if (s.until > now) out.push({ kind: "swarm", map, minsLeft: Math.ceil((s.until - now) / 60000) });
    return out;
  }
  /** Active boosts for /lures: [{ kind, map, minsLeft }]. */
  activeBoosts(): { kind: "honey" | "lure"; map: string; minsLeft: number }[] {
    const now = Date.now(), out: { kind: "honey" | "lure"; map: string; minsLeft: number }[] = [];
    for (const [map, until] of this.boostHoney) if (until > now) out.push({ kind: "honey", map, minsLeft: Math.ceil((until - now) / 60000) });
    for (const [map, until] of this.boostLure) if (until > now) out.push({ kind: "lure", map, minsLeft: Math.ceil((until - now) / 60000) });
    return out;
  }

  // --- chat ---
  sendChat(text: string, channel = "english") {
    this.room?.send("chat", { text, channel });
  }
  /** Private message (`@username …` / /r). The server routes it and refuses if `to` is offline. */
  sendDm(to: string, text: string) {
    this.room?.send("chat:dm", { to, text });
  }
  onChat(cb: (m: { id?: string; name: string; text: string; color?: string; channel?: string; notice?: boolean; global?: boolean; dm?: string; segs?: { t: string; c?: string; b?: boolean }[][] }) => void) {
    this.room?.onMessage("chat", cb);
  }
  /** Item/Pokemon gifts (admin commands + Item Bomb) delivered into our Item Box — adopt the authoritative box (+ notice). */
  onItemBoxPush(cb: (m: { box: ItemBox; note?: string }) => void) {
    this.room?.onMessage("itembox:push", cb);
  }
  /** Set off an Item Bomb — server gifts items to random online players. */
  sendItemBomb(enhanced: boolean) { this.room?.send("item:bomb", { enhanced }); }
  /** Place a Portable PC — server notifies everyone on this map + spawns the shared station. */
  sendPortablePC() { this.room?.send("portable:pc", {}); }
  wantChests(map: number) { this.room?.send("chest:want", { map }); }
  openChest(x: number, y: number) { this.room?.send("chest:open", { x, y }); }
  listChests() { this.room?.send("chest:list", {}); }
  spawnChest(map: string) { this.room?.send("chest:spawn", { map }); }
  /** Ask the server which Portable PCs are active on `map` (called on map entry). */
  wantPortablePCs(map: number) { this.room?.send("portablepc:want", { map }); }
  /** Our own session id (to tell our messages from others'). */
  get sessionId(): string | undefined {
    return this.room?.sessionId;
  }
  /** The on-map sprite for a remote player id (for chat bubbles). */
  remoteSprite(id: string): Phaser.GameObjects.Sprite | undefined {
    return this.remotes.get(id)?.sprite;
  }
  /** Server-assigned account rank ("admin" | "player"), sent on join. */
  onRank(cb: (rank: string) => void) {
    this.room?.onMessage("rank", cb);
  }
  /** Staff rank below admin: "mod" | "globalmod" | "" (sent on join and when an admin changes it). */
  onStaff(cb: (staff: string) => void) {
    this.room?.onMessage("staff", cb);
  }
  /** Gold Membership status + when it lapses (sent on join + when granted/revoked/redeemed). */
  onGm(cb: (m: { active: boolean; until: number }) => void) {
    this.room?.onMessage("gm", cb);
  }
  /** The server's clock, sent on join. The client keeps an offset and never trusts its own. */
  onClock(cb: (serverEpoch: number) => void) {
    this.room?.onMessage("clock", cb);
  }
  /** Admin: grant Gold Membership for `days` (0 = revoke). `target` = a username, or null for yourself. */
  adminGm(target: string | null, days: number) { this.intent("admin:gm", { target: target ?? undefined, days }); }
  /** Redeem a GM ticket → the server grants/extends membership by the ticket's days. */
  redeemGm(item: string) { this.intent("gm:redeem", { item }); }

  // --- persistence ---
  save(blob: unknown) {
    this.room?.send("save", blob);
  }
  requestLoad() {
    this.room?.send("load:request");
  }
  onLoad(cb: (data: any) => void) {
    this.room?.onMessage("load", cb);
  }

  // --- economy (server-authoritative money) ---
  private econCb: ((m: any) => void) | null = null;
  private pendingBuy: ((m: any) => void) | null = null;
  private pendingTokenBuy: ((m: any) => void) | null = null;
  private pendingRockBreak: ((m: any) => void) | null = null;
  /** Register a handler for authoritative balance pushes (gym income / admin / buy). */
  onEcon(cb: (m: { money: number; bought?: string; error?: string }) => void) { this.econCb = cb; }
  /** Send a validated economy intent (server validates, applies, persists, pushes "econ"). */
  intent(type: string, payload: Record<string, unknown> = {}) { this.room?.send("intent", { type, ...payload }); }
  /** Buy a shop item — resolves with the server's authoritative result. */
  buy(item: string, qty = 1): Promise<{ money: number; bought?: string; delivered?: string; error?: string; qty?: number; gave?: Record<string, number> }> {
    return new Promise((res) => { this.pendingBuy = res; this.intent("buy", { item, qty }); });
  }
  /** Buy from a token shop — the server validates, charges and builds what's delivered. */
  buyToken(shop: string, item: string, qty = 1): Promise<any> {
    return new Promise((res) => {
      this.pendingTokenBuy = res;
      this.intent("token-shop", { shop, item, qty });
      setTimeout(() => { if (this.pendingTokenBuy === res) { this.pendingTokenBuy = null; res({ error: "The shop isn't answering. Try again." }); } }, 8000);
    });
  }
  private pendingGift: ((m: any) => void) | null = null;
  /** Ask for an NPC's gift (by the NPC's customFunction, or Mom's Bike). The server decides whether
   *  it is owed and puts it in the stored bag; it answers with the item, or why not. */
  gift(gift: string): Promise<{ item?: string; error?: string }> {
    return new Promise((res) => {
      if (!this.room) return res({ error: "You're offline." });
      this.pendingGift = res;
      this.intent("gift", { gift });
      setTimeout(() => { if (this.pendingGift === res) { this.pendingGift = null; res({ error: "No answer from the server. Try again." }); } }, 8000);
    });
  }
  private fishXpCb: ((m: { xp: number; fishingXp: number; perfect: boolean; elite?: boolean }) => void) | null = null;
  private mineXpCb: ((m: { xp: number; miningXp: number }) => void) | null = null;
  /** An Elite came out of a rock: the server's extra Mining EXP for it. */
  onMineXp(cb: (m: { xp: number; miningXp: number }) => void) { this.mineXpCb = cb; }
  /** Fishing XP the server just paid for a hooked Pokémon: the gain, and its new total. */
  onFishXp(cb: (m: { xp: number; fishingXp: number; perfect: boolean; elite?: boolean }) => void) { this.fishXpCb = cb; }
  private pendingOpen: ((m: any) => void) | null = null;
  /** Open a box, hatch an egg or redeem a voucher. The server takes it from the stored bag, rolls
   *  and stores the result; it answers with what came out, or why not. */
  openBox(item: string): Promise<any> {
    return new Promise((res) => {
      if (!this.room) return res({ error: "You're offline." });
      if (this.pendingOpen) return res({ error: "Still opening the last one." });
      this.pendingOpen = res;
      this.intent("open", { item });
      setTimeout(() => { if (this.pendingOpen === res) { this.pendingOpen = null; res({ error: "No answer from the server. Try again." }); } }, 8000);
    });
  }
  private pendingMon: ((m: any) => void) | null = null;
  /** Ask the server for a Pokémon it builds: "revive" a fossil ({ item: shard }) or pick the
   *  "starter" ({ species }). It stores the Pokémon and answers with it, or with why not. */
  askMon(type: "revive" | "starter" | "altering", payload: Record<string, unknown>): Promise<{ mon?: any; shiny?: boolean; toStorage?: boolean; until?: number; error?: string }> {
    return new Promise((res) => {
      if (!this.room) return res({ error: "You're offline." });
      if (this.pendingMon) return res({ error: "One moment…" });
      this.pendingMon = res;
      this.intent(type, payload);
      setTimeout(() => { if (this.pendingMon === res) { this.pendingMon = null; res({ error: "No answer from the server. Try again." }); } }, 8000);
    });
  }
  private pendingAch: ((m: any) => void) | null = null;
  /** Ask the server to pay any finished achievements. It works them out from the stored save, so
   *  send the save first. Answers with the ids it just paid, its claimed list, and the rewards. */
  achievements(): Promise<{ done?: number[]; claimed?: number[]; rewards?: { item: string; qty: number }[]; error?: string }> {
    return new Promise((res) => {
      if (!this.room) return res({ error: "You're offline." });
      this.pendingAch = res;
      this.intent("achievements");
      setTimeout(() => { if (this.pendingAch === res) { this.pendingAch = null; res({ error: "No answer from the server. Try again." }); } }, 8000);
    });
  }
  private pendingQuest: ((m: any) => void) | null = null;
  /** Take a quest on, or hand a finished one in. The server keeps the count and pays the reward;
   *  it answers with its quest record (and the reward, when it paid one) or an error. */
  quest(action: "accept" | "complete", quest: number): Promise<{ quests?: Record<string, any>; reward?: { item: string; qty: number }[]; error?: string }> {
    return new Promise((res) => {
      if (!this.room) return res({ error: "You're offline." });
      this.pendingQuest = res;
      this.intent(`quest-${action}`, { quest });
      setTimeout(() => { if (this.pendingQuest === res) { this.pendingQuest = null; res({ error: "No answer from the server. Try again." }); } }, 8000);
    });
  }
  /** Sell gemstones to a Mining Vendor — resolves with the server's authoritative result. */
  sell(item: string, qty = 1): Promise<{ money: number; sold?: string; qty?: number; error?: string }> {
    return new Promise((res) => { this.pendingBuy = res; this.intent("sell", { item, qty }); });
  }
  /** Buy a region's Safari Zone pass — the SERVER validates money, charges, and sets
   *  the (server-owned) 24h expiry; resolves with the authoritative result. */
  buySafari(region: string): Promise<{ money: number; safari?: { region: string; until: number }; error?: string }> {
    return new Promise((res) => { this.pendingBuy = res; this.intent("safari", { region }); });
  }
  /** Casino slot spin — gamble a ₽ bet (1k/10k/100k). The SERVER deducts the ₽ and
   *  rolls the reels + coin payout; resolves with the authoritative money + result. */
  spinSlots(bet: number): Promise<{ money?: number; slots?: { grid: string[][]; coinsWon: number; lines: string[]; bet: number }; error?: string }> {
    return new Promise((res) => { this.pendingBuy = res; this.intent("slots", { amount: bet }); });
  }
  private pendingPlayBuy: ((m: any) => void) | null = null;
  /** Submit a $PLAY Credit Shop purchase: the server validates the on-chain payment `sig`,
   *  then delivers `item` to the Item Box. Resolves with the server's authoritative result. */
  buyPlay(sig: string, item: string): Promise<{ ok?: boolean; delivered?: string; itemBox?: any; error?: string }> {
    return new Promise((res) => { this.pendingPlayBuy = res; this.room?.send("buy:play", { sig, item }); });
  }
  /** Spend money on a server-validated service (move tutor, etc.). */
  spend(amount: number) { this.intent("spend", { amount }); }
  /** Admin: set money (the server re-checks admin rank by wallet). */
  adminSetMoney(amount: number) { this.intent("admin:money", { amount }); }
  /** Admin: ADD money to your own balance (server re-checks admin rank by wallet). */
  adminGiveMoney(amount: number) { this.intent("admin:givemoney", { amount }); }
  /** Admin: mint Philanthropist Points to yourself. The server re-checks the rank. */
  adminGivePp(amount: number) { this.intent("admin:givepp", { amount }); }
  /** Admin: give money / an item / a Pokemon to ANOTHER player (server validates admin). */
  adminGiveMoneyTo(target: string, amount: number) { this.intent("admin:givemoneyto", { target, amount }); }
  adminGiveItemTo(target: string, item: string, qty: number) { this.intent("admin:giveitemto", { target, item, qty }); }
  adminGivePokemonTo(target: string, species: string, level: number, shiny: boolean) { this.intent("admin:givepokemonto", { target, species, level, shiny }); }
  /** Admin: flag YOUR next casino spin to be a jackpot (server re-verifies admin rank). */
  adminForceJackpot() { this.intent("admin:forcejackpot", {}); }
  adminMod(action: string, name: string, minutes?: number) { this.intent("admin:mod", { action, name, minutes }); }

  /** SHADOW (3f): mirror a party/bag/storage/itemBox mutation the client just made,
   *  so the server can validate it on its parallel inventory copy. Fire-and-forget —
   *  the client stays authoritative during the shadow phase. */
  invIntent(intent: Record<string, unknown>) { this.room?.send("inv:intent", intent); }
  /** An admin's /give, told to the server so its copy of the inventory has the gift too. */
  adminGrant(g: { item?: string; qty?: number; mon?: unknown }) { this.room?.send("admin:grant", g); }
  adminSetMon(mon: unknown) { this.room?.send("admin:setmon", { mon }); }
  /** The server's inventory, to take in place of ours (see state.ts adoptInventory). */
  onInvSync(cb: (m: any) => void) { this.room?.onMessage("inv:sync", cb); }

  /** Instance the current map to us alone (the Battle Tower's arena). */
  setSolo(on: boolean) {
    if (this.solo === on) return;
    this.solo = on;
    if (on) for (const id of [...this.remotes.keys()]) this.dropRemote(id);
  }

  /** Switch our active map: drop everyone, then re-show those on the new map. */
  setMap(map: number) {
    this.myMap = map;
    if (this.spectating) this.room?.send("watch", { map }); // a spectator watches instance 1 of it
    this.resync();
  }

  /** Drop everyone drawn, then draw again whoever is on our map and instance. */
  private resync() {
    for (const id of [...this.remotes.keys()]) this.dropRemote(id);
    if (!this.room) return;
    const me = this.room.sessionId;
    (this.room.state.players as any).forEach((player: any, id: string) => {
      if (id !== me) this.syncRemote(id, player);
    });
  }

  get count(): number {
    return this.remotes.size;
  }

  /** Total players online across every map (server-reported), not just this one. */
  get online(): number {
    return this._online;
  }

  /** Ask the server for the full online roster (name + GM + admin) — used by the
   *  Social panel's "Online" list. Resolves [] if there's no room or the server
   *  (an older build) never replies within a short window. */
  requestOnlineList(): Promise<OnlinePlayer[]> {
    if (!this.room) return Promise.resolve([]);
    return new Promise((res) => {
      const resolve = (list: OnlinePlayer[]) => { clearTimeout(t); res(list); };
      const t = setTimeout(() => {
        this.onlineListResolvers = this.onlineListResolvers.filter((r) => r !== resolve);
        res([]);
      }, 4000);
      this.onlineListResolvers.push(resolve);
      this.room!.send("online:list", {});
    });
  }

  /** The Colyseus room (for server-authoritative battles). */
  get colyseusRoom(): Room | undefined {
    return this.room;
  }

  /** Create/update/remove a remote sprite depending on whether it's on our map. */
  private syncRemote(id: string, player: any) {
    // A SOLO map is instanced: the Battle Tower's arena is your run and yours alone, so nobody
    // else is ever drawn in it. (Everyone shares the one map number, so without this you would be
    // fighting your floor while a stranger walked through the middle of it.)
    if (this.solo || player.map !== this.myMap || (Number(player.inst) || 1) !== this.myInst) {
      this.dropRemote(id);
      return;
    }
    const { x: tx, y: ty } = tileToWorld(player.x, player.y);
    let r = this.remotes.get(id);
    if (!r) {
      const sprite = this.scene.add
        .sprite(tx, ty, this.charKey, `${this.charKey}_0`)
        .setOrigin(0.5, 0.925)
        .setDepth(9);
      const label = this.scene.add
        .text(tx, ty - 34, player.name, nameStyle(nameplateColor(player)))
        .setOrigin(0.5, 1)
        .setDepth(20);
      crispName(label);
      label.setVisible(!namesHidden()); // an admin may hide names in their own view (namevis.ts)
      for (const obj of [sprite, label]) {
        obj.setInteractive({ useHandCursor: true });
        obj.on("pointerdown", (p: Phaser.Input.Pointer) => {
          const ev = p.event as MouseEvent | undefined;
          this.onPlayerClick?.(label.text, ev?.clientX ?? p.x, ev?.clientY ?? p.y, { admin: !!player.admin, gm: !!player.gm, staff: player.staff || "", sponsor: !!player.sponsor });
        });
      }
      r = { sprite, label, texKey: this.charKey, follower: new Follower(this.scene), mount: new Mount(this.scene), direction: player.direction, moving: false };
      this.remotes.set(id, r);
      this.onPlayersChanged?.();
    }
    // Keep the nameplate colour current (admin/GM status can change at runtime).
    r.label.setColor(nameplateColor(player));
    // Active mount (the ride they're showing) — set/replace when it changes. The
    // default-surf sentinel renders the surf blob, not a mounts.json mount.
    const mountName = player.mount || null;
    if (mountName !== r.mountName) {
      r.mountName = mountName;
      const surfing = mountName === DEFAULT_SURF_MOUNT;
      r.mount.setMount(surfing ? null : mountName);
      if (surfing && !r.surfBase) r.surfBase = makeSurfSprite(this.scene).setDepth(8);
      r.surfBase?.setVisible(surfing);
    }
    r.direction = player.direction;
    r.moving = !!player.moving;
    r.fishing = !!player.fishing;
    // Custom look: build this player's texture once (or when it changes).
    const appStr: string = player.appearance || "";
    if (appStr && r.appearance !== appStr) {
      r.appearance = appStr;
      this.buildRemoteTexture(id, appStr);
    }
    // Follower (lead Pokémon): set/replace when it changes, placed behind them.
    // `lead` is encoded as num + form*1000 + 100000(shiny).
    const lead = (player.lead | 0) || 0;
    const tile = { x: player.x, y: player.y };
    // On a raised walkway they are drawn over the overhead layer (the walkway's own art), not under it.
    r.follower.raised = (x, y) => this.raisedTile?.(x, y) ?? false;
    r.sprite.setDepth(this.raisedTile?.(tile.x, tile.y) ? RAISED_DEPTH - 0.05 : 9);
    if (lead !== r.lead) {
      r.lead = lead;
      const shiny = lead >= 100000;
      const rest = lead % 100000;
      const form = Math.floor(rest / 1000);
      const num = rest % 1000;
      r.follower.setLead(num || null, shiny, form, behindTile(tile, player.direction), tile.y);
    }
    // Drawing another trainer's steps (2026-12-17). A step is played at the pace THEY move at: a
    // mounted trainer crosses a tile in half the time, and every step used to be drawn at walking
    // pace, so riders trailed behind where they really were and slid to catch up. Each new step
    // replaces the one being drawn (two used to pull on the sprite at once). And "stopped" is what
    // a client sends as every step lands, just before the next one starts: it is only believed
    // once the step has been played out and no new step has come.
    const stepped = !!r.lastTile && (r.lastTile.x !== tile.x || r.lastTile.y !== tile.y);
    const far = r.lastTile ? Math.max(Math.abs(r.lastTile.x - tile.x), Math.abs(r.lastTile.y - tile.y)) : 0;
    const stop = () => { r!.goal = undefined; };
    const settle = () => {
      r!.rest?.remove(); r!.rest = undefined;
      r!.shown = false;
      this.pose(r!, r!.direction, false);
      r!.follower.rest();
    };
    if (stepped && far <= 2) {
      const now = performance.now();
      const base = r.mountName ? MOVE_MS / 2 : MOVE_MS;
      const gap = r.stepAt ? now - r.stepAt : base;
      // Their pace is the one their ride gives them. Only a trainer who keeps arriving clearly faster
      // than that (a speed boost) is drawn at the pace seen, averaged over several steps: single
      // gaps wobble by a server tick either way and must not change the speed.
      const seen = Math.max(base * 0.3, Math.min(base * 1.5, gap / far));
      r.pace = r.pace && gap < 600 ? r.pace * 0.8 + seen * 0.2 : base;
      r.stepAt = now;
      const pace = r.pace < base * 0.75 ? r.pace : base;
      // A cushion (measured 2026-12-17): steps reach us up to a server tick early or late, and a
      // step drawn in exactly its own time finished before the next one came: the trainer stood
      // still for a tenth of the frames of a steady walk. Each step is drawn a little long instead,
      // starting from wherever the sprite is, so it is still moving when the next one arrives.
      // While they keep walking, each step is due one pace after the one before it (not one pace
      // after it happened to arrive), so the speed is the same from tile to tile. They are shown
      // a fraction of a tile behind where they are.
      const due = r.goal && r.goal.until > now ? r.goal.until + pace * far : now + pace * far + STEP_CUSHION_MS;
      const dur = Math.round(Math.min(due, now + pace * far + 1.6 * STEP_CUSHION_MS) - now);
      stop();
      r.rest?.remove(); r.rest = undefined;
      r.shown = true;
      this.pose(r, player.direction, true);
      // Moved frame by frame in update(), not by a tween: a tween starts a frame late, and
      // replacing one every step left the trainer still for a frame at every tile.
      r.goal = { x: tx, y: ty, until: now + dur };
      r.arrived = () => {
        // Still walking? The next step is on its way: hold the pose for a moment before standing them still.
        r!.rest?.remove();
        r!.rest = this.scene.time.delayedCall(r!.moving ? 260 : 110, () => { if (this.remotes.get(id) === r) settle(); });
      };
      // Follower walks onto the tile this remote just left (one step behind).
      r.follower.stepTo(r.lastTile!, dur, tile.y);
      this.onRemoteStep?.(tile.x, tile.y); // tall-grass rustle at the remote's new tile
    } else if (stepped || !r.lastTile) {
      // A warp, a ledge landing far away, or the first sight of them: put them there.
      stop();
      r.sprite.setPosition(tx, ty);
      r.label.setPosition(tx, ty - 34);
      r.stepAt = undefined; r.pace = undefined;
      settle();
    } else if (!r.goal) {
      // Same tile, nothing being drawn: a turn on the spot, or they stopped.
      if (!player.moving && !r.rest) settle();
      else if (!r.shown) this.pose(r, player.direction, false);
    }
    r.lastTile = tile;
  }

  /** Animate a remote's sprite for its pose + facing — surf/bike while mounted
   *  (held still at rest), walk/idle on foot. Mirrors the local player's logic. */
  /** applyRemotePose, but a pose that cannot be shown never stops the step itself being drawn. */
  private pose(r: Remote, dir: string, moving: boolean) {
    try { this.applyRemotePose(r, dir, moving); } catch (e) { console.warn("remote pose failed", e); }
  }
  private applyRemotePose(r: Remote, dir: string, moving: boolean) {
    // Fishing overrides every other pose: hold the line-in-water frame + show the
    // rod overlay (mirrors the local player's fishing look).
    if (r.fishing) {
      r.sprite.anims.stop();
      r.sprite.setFrame(`${r.texKey}_${fishLineFrame(dir)}`);
      if (!r.rod) r.rod = this.scene.add.sprite(0, 0, "rod", 11).setOrigin(0.5, 1).setDepth(r.sprite.depth + 1);
      r.rod.setFrame(fishLineFrame(dir)).setPosition(r.sprite.x, r.sprite.y + FISH_ROD_OY).setVisible(true);
      return;
    }
    r.rod?.setVisible(false);
    const m = r.mountName;
    // Stand-pose mounts (Winter Cloud): rider stands still, faces dir, no anim.
    if (riderStands(m)) {
      r.sprite.anims.stop();
      r.sprite.setFrame(`${r.texKey}_${poseRestFrame("idle", dir)}`);
      return;
    }
    const pose = (m === DEFAULT_SURF_MOUNT || mountDef(m)?.surf) ? "surf" : (m ? "bike" : null);
    if (pose) {
      // Match the local rule: only surf (bob) or a true pedal vehicle cycles the
      // rider; creature land mounts hold a static seated frame (mount animates).
      const cycle = moving && (pose === "surf" || riderPedals(m));
      if (cycle) r.sprite.play(`${pose}-${dir}-${r.texKey}`, true);
      else { r.sprite.anims.stop(); r.sprite.setFrame(`${r.texKey}_${poseRestFrame(pose, dir)}`); }
    } else {
      r.sprite.play(`${moving ? "walk" : "idle"}-${dir}-${r.texKey}`, true);
    }
  }

  /** Every animation made for one trainer's own picture (paperdoll.ts createWalkAnims): walking and
   *  standing, and the riding, surfing and fishing poses. ALL of them go when the picture goes
   *  (2026-12-17): only walking and standing used to, so a trainer who left the map and came back
   *  riding was played frames of a picture that no longer existed. That threw an error in the
   *  middle of drawing their step, every step: they stood frozen where they came in. */
  private dropAnims(key: string) {
    for (const dir of ["down", "up", "left", "right"])
      for (const kind of ["walk", "idle", ...Object.keys(POSE_FRAMES)]) this.scene.anims.remove(`${kind}-${dir}-${key}`);
  }

  /** Compose a remote player's appearance into its own texture + anims, then
   *  swap their sprite onto it. Runs async; the default trainer shows meanwhile. */
  private async buildRemoteTexture(id: string, appStr: string) {
    const app = decodeAppearance(appStr);
    if (!app) return;
    const key = `remote_${id}`;
    const was = this.remotes.get(id);
    try {
      await loadManifest();
      const sheet = await composeSheet(app);
      // Left, or left and came back, while the picture was being put together: that trainer is
      // gone, and whoever stands there now has a picture of their own on the way.
      const now = this.remotes.get(id);
      if (!now || now !== was || now.appearance !== appStr) return;
      registerPhaserTexture(this.scene, key, sheet);
      createWalkAnims(this.scene, key);
    } catch (e) {
      console.warn("remote appearance failed", e);
      return;
    }
    const r = this.remotes.get(id);
    if (!r) return;
    r.texKey = key;
    const frame = r.sprite.anims.currentAnim?.key.startsWith("walk") ? 0 : 0;
    r.sprite.setTexture(key, `${key}_${frame}`);
  }

  /** Tell the server our chosen look so others can render it. */
  sendAppearance(appearance: string) {
    this.room?.send("appearance", { a: appearance });
  }

  /** Tell the server our lead Pokémon (dex #) so others render our follower. */
  sendLead(num: number) {
    this.room?.send("lead", { n: num | 0 });
  }

  /** Tell the server which mount we're currently showing (terrain-resolved). */
  sendMount(name: string | null) {
    this.room?.send("mount", { m: name ?? "" });
  }

  /** Tell the server we're fishing (or stopped) so others render our cast rod. */
  sendFishing(on: boolean) {
    this.room?.send("fishing", { f: on });
  }
  private pendingFishBar: ((u: number | null) => void) | null = null;
  /** A bite: ask the server where the hook bar's zones are (it judges the press: a perfect hook is
   *  its call). null when it doesn't answer in time: the bar still opens, with no perfect hook. */
  askFishBar(frac: number): Promise<number | null> {
    return new Promise((resolve) => {
      if (!this.room) return resolve(null);
      this.pendingFishBar?.(null);
      const done = (u: number | null) => { if (this.pendingFishBar === done) this.pendingFishBar = null; clearTimeout(t); resolve(u); };
      const t = setTimeout(() => done(null), 1500);
      this.pendingFishBar = done;
      this.room.send("fish:bite", { frac });
    });
  }

  /** Per-frame: keep each remote player's mount under/over their (tweened) sprite. */
  update() {
    const now = performance.now(), dt = this.scene.game.loop.delta || 1000 / 60;
    for (const r of this.remotes.values()) {
      // The step being drawn: an even share of what is left, every frame, so they land on time.
      if (r.goal) {
        const left = r.goal.until - now;
        if (left <= dt) { r.sprite.setPosition(r.goal.x, r.goal.y); r.goal = undefined; r.arrived?.(); }
        else { const k = dt / left; r.sprite.x += (r.goal.x - r.sprite.x) * k; r.sprite.y += (r.goal.y - r.sprite.y) * k; }
        r.label.setPosition(r.sprite.x, r.sprite.y - 34);
      }
      // Mount.update lifts the mount off the tile; raise the remote RIDER by the same
      // amount or he'd sit 12px below his own mount. (0 on foot / surfing.)
      r.sprite.setOrigin(0.5, 0.925 + mountLift(r.mountName) / 80);
      r.follower.setLift(mountLift(r.mountName)); // trailing Pokémon rides at the rider's height
      const going = r.moving || !!r.shown; // their step is still being played out
      r.mount.update(r.sprite.x, r.sprite.y, r.direction, going, r.sprite.depth);
      if (r.surfBase?.visible) updateSurfSprite(r.surfBase, r.sprite.x, r.sprite.y, r.direction, going);
      if (r.rod?.visible) r.rod.setPosition(r.sprite.x, r.sprite.y + FISH_ROD_OY);
    }
  }

  private dropRemote(id: string) {
    const r = this.remotes.get(id);
    if (!r) return;
    r.goal = undefined;
    r.rest?.remove();
    r.sprite.destroy();
    r.label.destroy();
    r.follower.destroy();
    r.mount.destroy();
    r.surfBase?.destroy();
    r.rod?.destroy();
    this.remotes.delete(id);
    // Free the per-player texture + anims we built for them.
    const key = `remote_${id}`;
    this.dropAnims(key);
    if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    this.onPlayersChanged?.();
  }
}
