// Ridable mount visual. Each mount sheet (/chars/mounts/<id>.png) is a 6x4 grid
// of 128x128 frames: BASE frames 0-11 (cells 0-11, drawn UNDER the rider) and
// FRONT frames 0-11 (cells 12-23, drawn OVER the rider) so the player sits inside
// the mount. Pivot is baked so the mount's ground point aligns to the player feet.
//
// The exporter remaps every mount into a uniform per-direction grid (3 cells per
// direction): down 0-2, up 3-5, left 6-8, right 9-11 (front layer = same +12).
// Land mounts have no real LEFT frames (mirror=true → flip RIGHT for left) and
// often no DOWN frames (fall back to the UP/back view). Surf mounts have all four.
import Phaser from "phaser";

const DIR_CELLS: Record<string, number[]> = { down: [0, 1, 2], up: [3, 4, 5], left: [6, 7, 8], right: [9, 10, 11] };

// Sentinel "mount name" broadcast to other players when a player is surfing on
// the DEFAULT surf mount (no themed SurfMount equipped). It isn't a real mounts
// entry — remotes intercept it and render the default surf blob sprite instead.
export const DEFAULT_SURF_MOUNT = "__surf__";

// Land mounts whose rider PEDALS — i.e. cycles the trainer's bike leg frames (6-8)
// while moving. Only the actual pedal-powered vehicles. Every OTHER land mount
// (all creatures, plus broom/balloon/train/cloud) holds a single static seated
// frame while the MOUNT sprite animates — matching the original game, which drives
// the body and the mount with separate animation states (so the rider doesn't
// "pedal" on a Charizard). Surf is unaffected.
const PEDAL_MOUNTS = new Set<string>([
  "Bike", "Bike (Black)", "Bike (Cyan)", "Bike (Green)", "Bike (Orange)",
  "Bike (Pink)", "Bike (Purple)", "Bike (Red)", "Bike (White)", "Bike (Yellow)",
]);

/** Indoor maps (by exact map name) where riding a bike/mount IS allowed. By default
 *  you can't ride inside ANY building; list a map here to permit it. The Kanto
 *  Underground Path (both corridors + their entrance/exit rooms) is whitelisted so the
 *  mount stays equipped the whole way through, instead of dismounting at each door. */
export const MOUNT_ALLOWED_INDOOR_MAPS = new Set<string>([
  "Underground Path",           // Route 5-6 corridor
  "Underground Path 2",         // Route 7-8 corridor
  "Underground Path Entrance 2",
  "Underground Path Exit",
  "Underground Path Exit 2",
  "SS Anne F0",                 // ride throughout the ship
  "SS Anne F1",
  "SS Anne F1-2",
  "Pokemon Tower F1",           // ride throughout Pokémon Tower (all floors)
  "Pokemon Tower F2",
  "Pokemon Tower F3",
  "Pokemon Tower F4",
  "Pokemon Tower F5",
  "Pokemon Tower F6",
  "Pokemon Tower F7",
  "Rocket Hideout BF1",         // ride throughout the Rocket Hideout (all floors)
  "Rocket Hideout BF2",
  "Rocket Hideout BF3",
  "Rocket Hideout BF4",
  "Pokemon Mansion F0",         // ride throughout the Cinnabar mansion (all floors)
  "Pokemon Mansion F1",
  "Pokemon Mansion F2",
  "Pokemon Mansion F3",
  // The gate you walk through to reach the Kanto League (and on to Route 26 → Johto). It is a
  // thoroughfare, not a building — dismounting for a corridor you only pass through is a nuisance.
  "Pokemon League Reception Gate",
]);

/** Ride mounts indoors as well (owner, 2026-12-09). */
export const RIDE_INDOORS = true;

/** May the player ride a land mount on this map? Outdoors: always. Indoors (or any
 *  map named "…House…"): only if explicitly listed in MOUNT_ALLOWED_INDOOR_MAPS.
 *
 *  The name check is a safety net: it guarantees NO house allows riding even if its
 *  isIndoors flag is wrong in the map data (Viridian House 1 shipped mislabeled). */
export function mountsAllowedOnMap(map: { name?: string; isIndoors?: boolean } | undefined | null): boolean {
  // ★ The owner's call (2026-12-09): mounts may be ridden INSIDE buildings too, everywhere.
  // The indoor rules below are kept, switched off, in case a map ever needs to be excluded again.
  if (RIDE_INDOORS) return true;
  const name = map?.name ?? "";
  const indoors = !!map?.isIndoors || /\bhouse\b/i.test(name);
  if (!indoors) return true;
  return MOUNT_ALLOWED_INDOOR_MAPS.has(name);
}

/** True if the rider should animate (pedal) the bike pose on this land mount;
 *  false ⇒ hold a static seated frame while the mount itself animates. */
export function riderPedals(mountName?: string | null): boolean {
  return !!mountName && PEDAL_MOUNTS.has(mountName);
}

// Mounts where the rider just STANDS (normal standing/idle pose, faces the move
// direction, NO animation) instead of the Bike pose. Empty now — Winter Cloud was
// moved back to the default static Bike pose at the user's request. Reusable for
// any future mount that should show the plain standing pose.
const STAND_POSE_MOUNTS = new Set<string>([]);

/** True if the rider holds the plain standing pose on this mount (no bike/surf,
 *  no animation — just faces the current direction). */
export function riderStands(mountName?: string | null): boolean {
  return !!mountName && STAND_POSE_MOUNTS.has(mountName);
}

// Per-mount, per-direction occlusion: the named mount draws OVER the rider only
// for the listed facings (e.g. a wing crosses in front of the rider on the side
// views, but not facing up/down). Other directions render normally.
const OVER_RIDER_DIRS: Record<string, Set<string>> = {
  "Charizard Mount": new Set(["left", "right"]),
  "Cobalion Mount": new Set(["left", "right"]),
  "Glaceon Mount": new Set(["left", "right"]),
  "Shiny Glaceon Mount": new Set(["left", "right"]),
  "Mega Charizard X Mount": new Set(["left", "right"]),
  "Shiny Mega Charizard X Mount": new Set(["left", "right"]),
  "Mega Charizard Y Mount": new Set(["left", "right"]),
  "Shiny Mega Charizard Y Mount": new Set(["left", "right"]),
  "Origin Giratina Mount": new Set(["left", "right"]),
  "Shiny Origin Giratina Mount": new Set(["left", "right"]),
  "Ribombee Mount": new Set(["left", "right"]),
  "Shiny Ribombee Mount": new Set(["left", "right"]),
  "Stantler Mount": new Set(["left", "right"]),
  "Shiny Stantler Mount": new Set(["left", "right"]),
  "Christmas Stantler Mount": new Set(["left", "right"]),
  "Shiny Typhlosion Mount": new Set(["left", "right"]),
  "Winter Sawsbuck Mount": new Set(["left", "right"]),
  "Shiny Winter Sawsbuck Mount": new Set(["left", "right"]),
};

/** True if this mount should occlude the rider when facing `dir`. */
function overRiderDir(mountName: string | undefined, dir: string): boolean {
  return !!mountName && (OVER_RIDER_DIRS[mountName]?.has(dir) ?? false);
}

// base/front list the BASE-cell indices each layer populates. Standard grid mounts
// imply map=DIR_CELLS (3 cells/dir) and front cell = base cell + 12. Directional
// event mounts (Spheal Sleigh, Solgaleo…) carry MORE frames per direction, so they
// ship an explicit `map` (dir → base cells) and `foff` (front cell = base cell + foff).
export interface MountDef { id: number; name: string; surf: boolean; base: number[]; front: number[]; mirror?: boolean; map?: Record<string, number[]>; foff?: number; oy?: number; ox?: number; scale?: number }

// --- Default surf "mount" (original purple surf blob) -----------------------
// Sheet "surf_default": 2 cols (anim A/B) x 4 rows (down/up/left/right) of 64px
// cells. Resting frame = first frame of each direction.
const SURF_FRAME: Record<string, number> = { down: 0, up: 2, left: 4, right: 6 };

/** Create the 4 directional 2-frame bob anims for the default surf blob. The
 *  "surf_default" spritesheet must already be loaded. Safe to call repeatedly. */
export function createSurfAnims(scene: Phaser.Scene) {
  for (const [dir, start] of Object.entries(SURF_FRAME)) {
    const key = `surf-${dir}`;
    if (scene.anims.exists(key)) continue;
    scene.anims.create({
      key,
      frames: scene.anims.generateFrameNumbers("surf_default", { start, end: start + 1 }),
      frameRate: 3,
      repeat: -1,
    });
  }
}

/** A surf-blob sprite, sat under a rider (lower depth). */
export function makeSurfSprite(scene: Phaser.Scene): Phaser.GameObjects.Sprite {
  return scene.add.sprite(0, 0, "surf_default", 0).setOrigin(0.5, 0.78).setVisible(false);
}

/** Drive a default-surf sprite under a rider at (x,y): face `dir`, bob while
 *  moving, settle on a single frame at rest. Identical for local and remotes. */
export function updateSurfSprite(spr: Phaser.GameObjects.Sprite, x: number, y: number, dir: string, moving: boolean) {
  spr.setPosition(x, y + 2);
  if (moving) spr.play(`surf-${dir}`, true);
  else { spr.stop(); spr.setFrame(SURF_FRAME[dir] ?? 0); }
}

const MOUNTS_URL = "/chars/mounts";
// Feet-aligned cells: the exporter stands every mount's feet on FEET_ROW=192 in a
// 200x208 cell (horizontal pivot at x=100). The mount is drawn at the player's exact
// position with origin = the feet row, so the mount's feet land on the SAME ground
// line as the rider's feet — the mount body rises around the rider and the front layer
// occludes the rider's legs, so the rider sits ON the mount (matches the original).
const CELL_W = 200;
const CELL_H = 208;
const ORIGIN_X = 100 / CELL_W; // 0.5 (horizontal pivot)
const ORIGIN_Y = 192 / CELL_H; // feet row → aligns with the rider's feet (origin 0.925)
// Default horizontal origin for LAND mounts (nudged 0.01 right of centre). Surf
// mounts stay at ORIGIN_X (0.5). A per-mount `ox` in the manifest still overrides.
const LAND_DEFAULT_OX = 0.51;
const RIDE_OFFSET = 0;

/** Raise the whole rider+mount pair by this many world px so the mount stands on the
 *  tile the way a walking character does. Measured from the art: an on-foot character's
 *  lowest pixel lands at tile-y 26, while creature mounts' feet land at ~32-44 (they
 *  hang below the tile) and bikes at ~31.
 *
 *  This is applied to the RIDER AND THE MOUNT EQUALLY, so each mount's calibrated `oy`
 *  (which seats the rider on its back, and is frozen) is completely unaffected.
 *  Surf mounts get 0 — surf rendering is frozen and you can't stand on water anyway. */
export const LAND_MOUNT_LIFT = 12;
export const PEDAL_MOUNT_LIFT = 5; // bikes sit much closer to the ground already

/** World-px to raise the pair for the currently ridden mount (0 when on foot/surfing). */
export function mountLift(name?: string | null, surfing = false): number {
  if (surfing || !name) return 0;
  const d = byName[name];
  if (!d || d.surf) return 0;
  return riderPedals(name) ? PEDAL_MOUNT_LIFT : LAND_MOUNT_LIFT;
}
let manifest = new Map<string, MountDef>();
let byName: Record<string, MountDef> = {};

export async function loadMounts() {
  if (manifest.size) return;
  // Always revalidate the manifest — it changes whenever mount placement is tuned, and
  // a stale cached copy silently drops the `oy`/`scale` fields (falling back to feet-
  // alignment). The PNG sheets are content-stable so they can stay cached normally.
  const list: MountDef[] = await fetch(`${MOUNTS_URL}/mounts.json`, { cache: "no-cache" }).then((r) => r.json());
  for (const d of list) { manifest.set(d.name, d); byName[d.name] = d; }
}
export function mountDef(name?: string | null): MountDef | undefined { return name ? byName[name] : undefined; }

/** Warm the browser cache for these mounts' sprite sheets so activating one later
 *  loads instantly (the per-Mount `scene.load.spritesheet` then hits the cache). */
export function preloadMounts(names: string[]): Promise<void> {
  const defs = names.map((n) => mountDef(n)).filter(Boolean) as MountDef[];
  return Promise.all(defs.map((d) => new Promise<void>((res) => {
    const im = new Image();
    im.onload = () => res();
    im.onerror = () => res();
    im.src = `${MOUNTS_URL}/${d.id}.png`;
  }))).then(() => {});
}

// Output cells (walk cycle) + horizontal flip for a facing direction. Falls back:
// left→mirror right (land), down→up (no front-facing art), else any populated cell.
function framesFor(def: MountDef, dir: string): { idx: number[]; flip: boolean } {
  const map = def.map ?? DIR_CELLS;
  const has = (cells: number[] = []) => cells.filter((c) => def.base.includes(c) || def.front.includes(c));
  let idx = has(map[dir]);
  let flip = false;
  // Mirror the opposite side ONLY when this side has no real frames (some mounts
  // have a single side). Mounts with both real sides (most) never flip.
  if (!idx.length && dir === "left") { idx = has(map.right); flip = true; }
  else if (!idx.length && dir === "right") { idx = has(map.left); flip = true; }
  if (!idx.length && dir === "down") idx = has(map.up); // no down art → show the back view
  if (!idx.length) { const any = def.base.length ? def.base : def.front; idx = any.slice(0, 3); }
  return { idx: idx.length ? idx : [0], flip };
}

/** How long one mount frame is held at pace 1 (see update()). Divide by the pace for
 *  the real cadence: at 200ms a mounted rider (pace 2) holds each frame for 100ms. */
const MOUNT_FRAME_MS = 200;

export class Mount {
  private behind: Phaser.GameObjects.Sprite;
  private front: Phaser.GameObjects.Sprite;
  private def?: MountDef;
  private texKey = "";
  private stepMs = 0; // elapsed animation time, scaled by pace (see update)
  private active = false; // texture applied and mount currently shown
  private devOy: number | null = null; // admin live-tuner override (visual only)
  private devOx: number | null = null; // admin live-tuner horizontal override (land only)
  private devOverRider = false; // admin live-tuner: draw the WHOLE mount over the rider

  constructor(private scene: Phaser.Scene) {
    this.behind = scene.add.sprite(0, 0, "__MISSING").setOrigin(ORIGIN_X, ORIGIN_Y).setVisible(false);
    this.front = scene.add.sprite(0, 0, "__MISSING").setOrigin(ORIGIN_X, ORIGIN_Y).setVisible(false);
  }

  /** Show the given mount (by item name) or hide if null/unknown. */
  setMount(name?: string | null) {
    const def = mountDef(name);
    this.def = def;
    this.devOy = null; // a freshly equipped mount starts from its manifest oy/ox
    this.devOx = null;
    this.devOverRider = false;
    if (!def) { this.active = false; this.behind.setVisible(false); this.front.setVisible(false); return; }
    // Most mounts are feet-aligned (origin ORIGIN_Y); single-layer surf mounts ship
    // a per-mount `oy` so they're placed by their own pivot instead. Land mounts may
    // also ship an `ox` to nudge horizontally (default centred at ORIGIN_X).
    const sc = def.scale ?? 1;
    this.behind.setScale(sc);
    this.front.setScale(sc);
    this.applyOrigin();
    const key = `mount_${def.id}`;
    this.texKey = key;
    // The picture can arrive after this rider has left the screen (their sprites are destroyed by
    // then). Touching them threw inside the loader's "complete" event (2026-12-17), which cut off
    // everything else that was waiting on the same load: other trainers' looks, even the map.
    const apply = () => {
      if (this.gone || !this.behind.scene || !this.front.scene || !this.scene.textures.exists(key)) return;
      this.active = true; this.behind.setTexture(key, 0).setVisible(true); this.front.setTexture(key, 12).setVisible(!!def.front.length);
    };
    if (this.scene.textures.exists(key)) { apply(); return; }
    this.scene.load.spritesheet(key, `${MOUNTS_URL}/${def.id}.png`, { frameWidth: CELL_W, frameHeight: CELL_H });
    this.scene.load.once(Phaser.Loader.Events.COMPLETE, () => { try { if (this.def === def) apply(); } catch (e) { console.warn("mount picture", e); } });
    this.scene.load.start();
  }

  /** Position + animate the mount under/over a rider at (x,y) facing `dir`. */
  /** `pace` = how many times faster than the base walk the rider crosses a tile
   *  (1 on foot, 2 mounted, 4 mounted + boost). Frames advance on the clock, scaled
   *  by pace, so the mount's legs match its ground speed at any display refresh rate. */
  update(x: number, y: number, dir: string, moving: boolean, depth: number, pace = 1) {
    if (!this.def || !this.active) return;
    const { idx, flip } = framesFor(this.def, dir);
    // idle = middle frame; while moving, cycle through the frames on the clock.
    if (moving) this.stepMs += (this.scene.game.loop.delta || 1000 / 60) * pace;
    else this.stepMs = 0;
    const f = moving ? idx[Math.floor(this.stepMs / MOUNT_FRAME_MS) % idx.length] : idx[Math.floor(idx.length / 2)];
    // Same lift the rider gets (WorldScene raises his origin) — the pair moves as one.
    const lift = this.def.surf ? 0 : riderPedals(this.def.name) ? PEDAL_MOUNT_LIFT : LAND_MOUNT_LIFT;
    let baseCell: number, frontCell: number;
    if (this.def.map) {
      // Directional mount: explicit cells per layer; hide a layer that lacks this
      // frame (e.g. Spheal facing down has only the sleigh front, no behind part).
      const foff = this.def.foff ?? 12;
      baseCell = this.def.base.includes(f) ? f : -1;
      frontCell = this.def.front.includes(f) ? f + foff : -1;
    } else {
      // Standard grid mount: front cell = base cell + 12. HIDE a layer that has no
      // frame for this facing (don't fall back to base[0]/front[0] — that drew a
      // stray wrong-direction ghost behind mounts like Staryu whose base only covers
      // some directions). framesFor guarantees f is in base OR front, so one shows.
      baseCell = this.def.base.includes(f) ? f : -1;
      frontCell = this.def.front.includes(f) ? 12 + f : -1;
    }
    for (const [spr, cell] of [[this.behind, baseCell], [this.front, frontCell]] as const) {
      if (cell < 0) { spr.setVisible(false); continue; }
      spr.setVisible(true).setPosition(x, y + RIDE_OFFSET - lift).setFlipX(flip).setFrame(cell);
    }
    // Normal: base behind the rider, front over. "Over rider": BOTH layers above the
    // rider so the whole mount occludes the character — from the live test toggle, or
    // the per-mount/per-direction rule (e.g. Charizard occludes on left/right only).
    const over = this.devOverRider || overRiderDir(this.def.name, dir);
    // On a raised walkway (rider above the overhead layer at 11) the back layer stays above it too:
    // half a step down put it under the bridge the mount stands on.
    this.behind.setDepth(depth + (over ? 0.4 : depth > 11 ? -0.3 : -0.5));
    this.front.setDepth(depth + (over ? 0.6 : 0.5));
  }

  /** Admin live-tuner: when true the whole mount draws OVER the rider (occludes the
   *  character); when false the rider sits between base (behind) and front (over). */
  setDevOverRider(over: boolean) { this.devOverRider = over; }

  /** The currently-shown mount def (admin oy-tuner), or undefined if none. */
  activeDef(): MountDef | undefined { return this.active ? this.def : undefined; }

  /** Effective origin in use right now (live override, else manifest, else default).
   *  LAND mounts default to LAND_DEFAULT_OX (0.51); surf stays centred at ORIGIN_X. */
  effectiveOy(): number { return this.devOy ?? this.def?.oy ?? ORIGIN_Y; }
  effectiveOx(): number {
    return this.devOx ?? this.def?.ox ?? (this.def && !this.def.surf ? LAND_DEFAULT_OX : ORIGIN_X);
  }

  /** Apply the current effective (ox, oy) origin to both layers. */
  private applyOrigin() {
    const ox = this.effectiveOx();
    const oy = this.effectiveOy();
    this.behind.setOrigin(ox, oy);
    this.front.setOrigin(ox, oy);
  }

  /** Admin live-tuner: override the rendered origin-Y (visual only — does NOT change
   *  the manifest or persist). Pass null to revert to the mount's manifest oy. */
  setDevOy(oy: number | null) { this.devOy = oy; this.applyOrigin(); }

  /** Admin live-tuner: override the rendered origin-X (horizontal). Land only —
   *  visual only, does NOT persist. Pass null to revert to the manifest ox. */
  setDevOx(ox: number | null) { this.devOx = ox; this.applyOrigin(); }

  private gone = false;
  destroy() { this.gone = true; this.active = false; this.behind.destroy(); this.front.destroy(); }
}
