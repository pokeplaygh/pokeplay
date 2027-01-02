import Phaser from "phaser";
import { crispName, nameStyle } from "./nameplate";
import { namesHidden, onNamesChange } from "./namevis";
import { tileToWorld, type MapData, type MapNpc, type Direction } from "@pn/shared";
import { conditionsMet } from "./state";
import { tileHeldByGuard } from "./regionlock";
import { seasonalNpcPresent, applySeasonalLook } from "./eventmaps";

// An NPC's `npcType` doubles as its sprite FILENAME (/npcs/<npcType>.png). A few entries in the
// original map data don't match the casing of the file that ships with them. That is invisible on
// macOS (case-insensitive filesystem) and FATAL on the Linux server: the request misses, falls
// through to the SPA's index.html, and comes back as HTTP 200 text/html. Phaser then tries to parse
// HTML as a PNG, the texture never registers, and spawn() below quietly SKIPS the NPC — which is
// exactly why the Indigo Plateau shopkeeper was standing nowhere.
//
// The texture KEY stays `npc:<npcType>` (so nothing else has to know); only the file we fetch is
// corrected. ⚠ Add an entry here if a new NPC ever fails to appear — and check the sprite request
// isn't quietly returning index.html.
const SHEET_ALIAS: Record<string, string> = {
  shopKeeper: "Shopkeeper", // Indigo Plateau, Sinnoh + Unova Pokémon League
  ShopKeeper: "Shopkeeper", // the Bike Shop salesman
  hiker: "Hiker",           // Oreburgh House 1 ("Robert")
};
/** The sprite file to fetch for an npcType (its own name, unless the data's casing is wrong). */
const sheetFile = (npcType: string) => SHEET_ALIAS[npcType] ?? npcType;

// NPC sheets are a 3-col x 4-row grid of 64x64 frames. Row order (verified
// against the sheets) is down / up / left / right, same as the player. Within
// each row, col 0 is the STANDING pose; cols 1-2 are walk steps.
const DIR_ROW: Record<string, number> = { down: 0, up: 1, left: 2, right: 3 };
const STAND_COL = 0;
const WALK_COLS = [1, 2];

/** Tile delta for a facing direction (mirrors WorldScene.DELTA). */
const DELTA: Record<Direction, [number, number]> = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };

interface NpcSprite {
  npc: MapNpc; // identity (its data tile never changes — used for cooldown keys)
  sprite: Phaser.GameObjects.Sprite;
  label?: Phaser.GameObjects.Text; // persistent nameplate (trainers only)
  mark?: Phaser.GameObjects.Text; // the bobbing "!" shown when a trainer spots you
  markTween?: Phaser.Tweens.Tween;
  x: number; // LIVE tile (a trainer that walked up to you sits here, not at npc.x/y)
  y: number;
}

/** Spawns a map's NPCs as directional sprites, blocks their tiles, and answers
 *  interaction queries. Trainers also get a floating nameplate and can show a
 *  "!" alert + walk toward the player (sight-line aggro). Some tiles hold MORE
 *  than one NPC entry, gated by `conditions` (e.g. Prof. Oak pre/post starter) —
 *  we draw one sprite per tile but resolve interaction to the entry whose
 *  conditions currently hold. */
export class NpcManager {
  private sprites: NpcSprite[] = [];
  private all: MapNpc[] = []; // every NPC entry (incl. conditional duplicates)
  private occupied = new Set<string>();
  private mapName = ""; // the map these NPCs belong to (a Guard's post is keyed by map + tile)

  constructor(private scene: Phaser.Scene) {
    onNamesChange(() => { for (const s of this.sprites) s.label?.setVisible(!namesHidden()); });
  }

  async spawn(map: MapData) {
    this.clear();
    for (const n of map.npcs) applySeasonalLook(map.name, n); // the Christmas Delibird
    this.all = map.npcs;
    this.mapName = map.name;
    const types = [...new Set(map.npcs.map((n) => n.npcType))];
    const missing = types.filter((t) => !this.scene.textures.exists(`npc:${t}`));
    if (missing.length) {
      await new Promise<void>((resolve) => {
        for (const t of missing)
          this.scene.load.spritesheet(`npc:${t}`, `/npcs/${encodeURIComponent(sheetFile(t))}.png`, {
            frameWidth: 64,
            frameHeight: 64,
          });
        this.scene.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
        this.scene.load.once(Phaser.Loader.Events.FILE_LOAD_ERROR, () => {});
        this.scene.load.start();
      });
    }

    // One sprite per tile. An NPC entry is only PRESENT (drawn + blocking) when its
    // conditions currently hold — so a badge-gated guard (e.g. cond isNot:"Rainbow Badge")
    // vanishes and stops blocking once you earn that badge, unlocking the area behind it.
    // Because conditions read the local player's state, this is inherently per-user.
    const byTile = new Map<string, MapNpc>();
    for (const n of map.npcs) {
      if (!this.present(map.name, n)) continue; // condition unmet → NPC absent (vanished)
      const tk = `${n.x},${n.y}`;
      this.occupied.add(tk); // only present NPCs block their tile
      if (!byTile.has(tk)) byTile.set(tk, n); // first present entry per tile
    }
    for (const n of byTile.values()) {
      const key = `npc:${n.npcType}`;
      if (!this.scene.textures.exists(key)) continue; // sheet unavailable
      const row = DIR_ROW[n.direction] ?? 3;
      const w = tileToWorld(n.x, n.y);
      const sprite = this.scene.add
        .sprite(w.x, w.y, key, row * 3 + STAND_COL)
        .setOrigin(0.5, 0.78)
        .setDepth(8);
      const e: NpcSprite = { npc: n, sprite, x: n.x, y: n.y };
      // Trainers carry a floating nameplate so you can read who's about to battle;
      // Every NPC shows its name above it (Move Tutors, shopkeepers, story NPCs, …),
      // not just trainers. A named NPC uses its name; an unnamed trainer falls back to
      // its class; an unnamed non-trainer gets no plate. Depth is y-sorted per frame in
      // updateDepths(); this initial value is overwritten immediately.
      const label = (n.name || "").trim() || (n.isTrainer || n.isGymLeader ? (n.npcType || "Trainer") : "");
      if (label) {
        e.label = this.scene.add
          .text(w.x, w.y - 28, label, nameStyle("#ffffff", 6.5))
          .setOrigin(0.5, 1)
          .setDepth(9);
        crispName(e.label);
        e.label.setVisible(!namesHidden()); // an admin may hide names in their own view (namevis.ts)
      }
      this.sprites.push(e);
    }
  }

  /** Spawn ONE npc at runtime, outside the map's data (cutscenes — e.g. Mom
   *  catching you at the Route 1 gate). Loads its sheet on demand. Purely local:
   *  like every other NPC here, it exists only in this client. */
  async addNpc(npc: MapNpc): Promise<boolean> {
    const key = `npc:${npc.npcType}`;
    if (!this.scene.textures.exists(key)) {
      await new Promise<void>((resolve) => {
        this.scene.load.spritesheet(key, `/npcs/${encodeURIComponent(sheetFile(npc.npcType))}.png`, {
          frameWidth: 64,
          frameHeight: 64,
        });
        this.scene.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
        this.scene.load.once(Phaser.Loader.Events.FILE_LOAD_ERROR, () => resolve());
        this.scene.load.start();
      });
    }
    if (!this.scene.textures.exists(key)) return false; // sheet missing → caller skips the scene
    const row = DIR_ROW[npc.direction] ?? 3;
    const w = tileToWorld(npc.x, npc.y);
    const sprite = this.scene.add
      .sprite(w.x, w.y, key, row * 3 + STAND_COL)
      .setOrigin(0.5, 0.78)
      .setDepth(8);
    this.all.push(npc);
    this.occupied.add(`${npc.x},${npc.y}`);
    this.sprites.push({ npc, sprite, x: npc.x, y: npc.y });
    return true;
  }

  /** Despawn a runtime NPC (frees its tile so it can never block an exit). */
  removeNpc(npc: MapNpc) {
    const i = this.sprites.findIndex((s) => s.npc === npc);
    if (i >= 0) {
      const e = this.sprites[i];
      e.markTween?.stop();
      e.mark?.destroy();
      e.label?.destroy();
      e.sprite.destroy();
      this.occupied.delete(`${e.x},${e.y}`);
      this.sprites.splice(i, 1);
    }
    const j = this.all.indexOf(npc);
    if (j >= 0) this.all.splice(j, 1);
  }

  /** Y-sort every NPC (sprite + nameplate) against the player each frame, so an NPC
   *  on the player's row or below draws IN FRONT (it's nearer the camera) and one
   *  above draws behind. Without this NPCs sat at a fixed depth under the player, so
   *  walking down past a trainer looked like standing inside them, and their name got
   *  clipped by the player. The "!" alert keeps its own always-on-top depth. */
  updateDepths(playerTileY: number, raised?: (x: number, y: number) => boolean) {
    for (const e of this.sprites) {
      const front = e.y >= playerTileY; // same row or lower on screen → in front of the player (depth 10)
      // an NPC on a raised walkway is drawn over the overhead layer, like a trainer there (WorldScene.raisedTile)
      e.sprite.setDepth((front ? 10.5 : 9.5) + (raised?.(e.x, e.y) ? 1.5 : 0));
      // Nameplate renders above the overhead map layer (depth 11 — signs, canopies, cliffs)
      // so an adjacent object can't clip the name. The sprite still y-sorts for walk-behind.
      e.label?.setDepth(12);
    }
  }

  /** True if an NPC stands on this tile (so the player can't walk through). */
  blocks(x: number, y: number): boolean {
    return this.occupied.has(`${x},${y}`);
  }

  /** The NPC to interact with on a given tile: a sprite that walked here (live
   *  tile) first, else the data entry whose conditions hold (falls back to any). */
  at(x: number, y: number): MapNpc | undefined {
    const moved = this.sprites.find((s) => s.x === x && s.y === y && (s.x !== s.npc.x || s.y !== s.npc.y));
    if (moved) return moved.npc;
    // Only the entry whose conditions hold is interactable — a vanished (unmet) NPC
    // isn't there to talk to. Unconditional NPCs always match (empty conditions → true).
    const here = this.all.filter((n) => n.x === x && n.y === y);
    return here.find((n) => this.present(this.mapName, n));
  }

  /** Is this NPC actually standing here? Normally that is just its map-data conditions — but a
   *  Guard holding a CLOSED region shut stays at his post regardless (regionlock.ts), because the
   *  same flag that dismisses him is the one that opens the exit under his feet.
   *
   *  Spawning and talking BOTH go through this. If they disagreed you would get a guard you can
   *  walk straight through, or one you cannot talk to. */
  private present(mapName: string, n: MapNpc): boolean {
    if (tileHeldByGuard(mapName, n.x, n.y)) return true;
    if (!seasonalNpcPresent(mapName, n.name ?? "", (n as any).customFunction)) return false; // event NPC, event not on
    return conditionsMet((n as any).conditions);
  }

  /** Turn the sprite for an NPC to face a direction (when talked to). */
  face(npc: MapNpc, dir: string) {
    const e = this.find(npc);
    if (!e) return;
    const row = DIR_ROW[dir] ?? 3;
    e.sprite.setFrame(row * 3 + STAND_COL);
  }

  /** Show / hide the bobbing "!" alert above a trainer that just spotted you. */
  setAlert(npc: MapNpc, on: boolean) {
    const e = this.find(npc);
    if (!e) return;
    e.markTween?.stop();
    e.markTween = undefined;
    e.mark?.destroy();
    e.mark = undefined;
    if (!on) return;
    const baseY = e.sprite.y - (e.label ? 44 : 34);
    e.mark = this.scene.add
      .text(e.sprite.x, baseY, "!", {
        fontFamily: "monospace", fontSize: "20px", fontStyle: "bold",
        color: "#ffd23f", stroke: "#000000", strokeThickness: 4,
      })
      .setOrigin(0.5, 1)
      // Above ALL world sprites: overhead map tiles (tree canopies, roofs) render at
      // depth 11, so a "!" at 10 hid behind them. 900 clears every in-world layer while
      // staying below the fishing alert (1001). DOM UI is unaffected (separate layer).
      .setDepth(900);
    e.markTween = this.scene.tweens.add({ targets: e.mark, y: baseY - 6, duration: 260, yoyo: true, repeat: -1 });
  }

  /** Walk a trainer `steps` tiles in its facing direction toward the player,
   *  animating the sheet's walk frames. Resolves when it stops. */
  walkToward(npc: MapNpc, steps: number, isBlocked?: (x: number, y: number) => boolean): Promise<void> {
    const e = this.find(npc);
    if (!e || steps <= 0) return Promise.resolve();
    const [dx, dy] = DELTA[npc.direction as Direction] ?? [0, 0];
    if (dx === 0 && dy === 0) return Promise.resolve();
    const row = DIR_ROW[npc.direction] ?? 3;
    let remaining = steps;
    return new Promise<void>((resolve) => {
      const stepOnce = () => {
        const nx = e.x + dx, ny = e.y + dy;
        // Respect collision: never step onto a wall/obstacle (or another NPC) during
        // the approach — the trainer stops at the last free tile instead.
        if (remaining <= 0 || isBlocked?.(nx, ny) || this.occupied.has(`${nx},${ny}`)) {
          e.sprite.setFrame(row * 3 + STAND_COL); resolve(); return;
        }
        const w = tileToWorld(nx, ny);
        e.sprite.setFrame(row * 3 + WALK_COLS[remaining % 2]); // alternate stride
        this.scene.tweens.add({
          targets: e.sprite,
          x: w.x, y: w.y,
          duration: 200,
          onUpdate: () => { if (e.label) { e.label.x = e.sprite.x; e.label.y = e.sprite.y - 30; } if (e.mark) e.mark.x = e.sprite.x; },
          onComplete: () => {
            this.occupied.delete(`${e.x},${e.y}`);
            e.x = nx; e.y = ny;
            this.occupied.add(`${e.x},${e.y}`);
            if (e.label) e.label.y = e.sprite.y - 30;
            remaining--;
            stepOnce();
          },
        });
      };
      stepOnce();
    });
  }

  /** Walk a trainer that sight-approached the player back to its original (data) tile,
   *  then restore its original facing. No-op if it never moved (e.g. battled by talking). */
  returnToOrigin(npc: MapNpc): Promise<void> {
    const e = this.find(npc);
    if (!e || (e.x === npc.x && e.y === npc.y)) return Promise.resolve();
    const sdx = Math.sign(npc.x - e.x), sdy = Math.sign(npc.y - e.y);
    const backRow = DIR_ROW[sdx > 0 ? "right" : sdx < 0 ? "left" : sdy > 0 ? "down" : "up"] ?? 3;
    let step = 0;
    return new Promise<void>((resolve) => {
      const stepOnce = () => {
        if (e.x === npc.x && e.y === npc.y) { e.sprite.setFrame((DIR_ROW[npc.direction] ?? 3) * 3 + STAND_COL); resolve(); return; }
        const nx = e.x + sdx, ny = e.y + sdy;
        const w = tileToWorld(nx, ny);
        e.sprite.setFrame(backRow * 3 + WALK_COLS[step++ % 2]);
        this.scene.tweens.add({
          targets: e.sprite,
          x: w.x, y: w.y,
          duration: 200,
          onUpdate: () => { if (e.label) { e.label.x = e.sprite.x; e.label.y = e.sprite.y - 30; } if (e.mark) e.mark.x = e.sprite.x; },
          onComplete: () => {
            this.occupied.delete(`${e.x},${e.y}`);
            e.x = nx; e.y = ny;
            this.occupied.add(`${e.x},${e.y}`);
            if (e.label) e.label.y = e.sprite.y - 30;
            stepOnce();
          },
        });
      };
      stepOnce();
    });
  }

  private find(npc: MapNpc): NpcSprite | undefined {
    // Match by identity first (data tile), then by live tile.
    return this.sprites.find((s) => s.npc === npc)
      ?? this.sprites.find((s) => s.npc.x === npc.x && s.npc.y === npc.y);
  }

  clear() {
    for (const s of this.sprites) { s.markTween?.stop(); s.mark?.destroy(); s.label?.destroy(); s.sprite.destroy(); }
    this.sprites = [];
    this.all = [];
    this.occupied.clear();
  }
}
