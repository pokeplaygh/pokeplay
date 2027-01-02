// Overworld follower Pokémon — the lead party Pokémon trails one tile behind the
// player (HGSS-style), using the original game's `pokemon/follow/<dex>.png` sheets
// (a 4x4 grid of 64x64 frames: rows = down/left/right/up, cols = a neutral→step→
// neutral→step walk). Reused for the local player AND remote players.
import Phaser from "phaser";
import { tileToWorld, type Direction } from "@pn/shared";
import { WALK_FPS, WALK_MOVE_MS } from "./paperdoll";

// Followers render much smaller than the trainer — measured from the original
// game (Squirtle ≈ 0.32× the character's height) → scale the 64px sheet by ~0.4.
// (Big-Pokemon sheets are 128px, so their followers come out proportionally larger,
// which matches the original's oversized legendary followers.)
const FOLLOWER_SCALE = 0.4;
const DIR_ROW: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 };

const pad3 = (n: number) => String(n).padStart(3, "0");

// Candidate filenames for a (num, shiny, form), best → fallback. Naming is NOT
// uniform: most species use `<num>.png` for the base, but heavily-forme'd ones
// (e.g. Pikachu) only have `<num>_0.png`. We try the ideal first, then degrade
// gracefully (keep form, drop shiny → base) so we NEVER end up with no sheet.
function candidateNames(num: number, shiny: boolean, form: number): string[] {
  const p = pad3(num);
  const out: string[] = [];
  const add = (s: string) => { if (!out.includes(s)) out.push(s); };
  if (form > 0) { if (shiny) add(`${p}s_${form}`); add(`${p}_${form}`); }
  if (shiny) { add(`${p}s`); add(`${p}s_0`); }
  add(`${p}`); add(`${p}_0`);
  return out;
}

/** Load ONE sheet. The Phaser loader fires COMPLETE even when a file 404s, so we
 *  verify the texture actually exists (and isn't the missing-texture placeholder)
 *  before resolving. Rejects if the file isn't there. */
function loadOne(scene: Phaser.Scene, name: string): Promise<string> {
  const key = `follow_${name}`;
  if (scene.textures.exists(key)) return Promise.resolve(key);
  return new Promise((resolve, reject) => {
    // Load as a plain image first: every follow sheet is a 4x4 grid, but the frame size
    // VARIES (64px for a 256px sheet, 128px for the big-Pokemon 512px sheets like
    // Xerneas / Lugia / Wailord, 80px for 320px). Hardcoding 64 sliced those big sheets
    // into an 8x8 grid and drew a quarter of one frame — the "completely bugged" look.
    // So we read the real size and derive the frame dimensions from it.
    scene.load.image(key, `/pokemon/follow/${name}.png`);
    scene.load.once(Phaser.Loader.Events.COMPLETE, () => {
      const tex = scene.textures.exists(key) ? scene.textures.get(key) : null;
      if (!tex || tex.key === "__MISSING") { if (tex) scene.textures.remove(key); return reject(new Error(`missing follower ${name}`)); }
      const src = tex.getSourceImage() as HTMLImageElement;
      const w = src.width, h = src.height;
      const fw = Math.floor(w / 4), fh = Math.floor(h / 4); // 4 cols x 4 rows
      if (fw < 8 || fh < 8) { scene.textures.remove(key); return reject(new Error(`bad follower ${name} ${w}x${h}`)); }
      try {
        // Re-slice the just-loaded image into the correct 4x4 frames in place. (The
        // SpriteSheet parser is a real Phaser API missing from the .d.ts, hence the cast.)
        (Phaser.Textures.Parsers as any).SpriteSheet(tex, 0, 0, 0, w, h, { frameWidth: fw, frameHeight: fh });
      } catch { scene.textures.remove(key); return reject(new Error(`slice failed ${name}`)); }
      if (tex.frameTotal >= 16) resolve(key);
      else { scene.textures.remove(key); reject(new Error(`too few frames ${name}`)); }
    });
    scene.load.start();
  });
}

/** Try candidate sheets in order; the first that loads as a valid 4x4 sheet wins. */
async function loadFollowerSheet(scene: Phaser.Scene, num: number, shiny: boolean, form: number): Promise<string> {
  for (const name of candidateNames(num, shiny, form)) {
    try { return await loadOne(scene, name); } catch { /* try the next candidate */ }
  }
  throw new Error(`no follower sheet for #${num}`);
}

/** Walk/idle anims per follower texture (namespaced so each species animates on its own). */
function createFollowerAnims(scene: Phaser.Scene, key: string) {
  if (!scene.textures.exists(key) || scene.textures.get(key).frameTotal < 16) return; // not a valid sheet
  for (const dir of ["down", "left", "right", "up"] as Direction[]) {
    const base = DIR_ROW[dir] * 4;
    const wk = `fwalk-${dir}-${key}`;
    const ik = `fidle-${dir}-${key}`;
    try {
      if (!scene.anims.exists(wk)) {
        scene.anims.create({
          key: wk,
          frames: scene.anims.generateFrameNumbers(key, { frames: [base, base + 1, base + 2, base + 3] }),
          frameRate: WALK_FPS,
          repeat: -1,
        });
      }
      if (!scene.anims.exists(ik)) {
        scene.anims.create({ key: ik, frames: [{ key, frame: base }], frameRate: 1 });
      }
    } catch { /* skip a bad direction rather than break the follower */ }
  }
}

/** The depth of a trainer standing on a raised walkway: over the overhead map layer (11). */
export const RAISED_DEPTH = 11.5;

export class Follower {
  private sprite?: Phaser.GameObjects.Sprite;
  private texKey = "";       // resolved texture key currently in use
  private reqId = "";        // last REQUESTED lead "num|shiny|form" (change detection)
  private tile = { x: 0, y: 0 };
  private facing: Direction = "down";
  private loadToken = 0;
  private lift = 0;          // world-px to raise the sprite (matches the player's mount lift)

  /** Is this tile on a raised walkway (a tree-house platform, a bridge)? The scene answers. There the
   *  Pokémon is drawn over the overhead map layer, which is where the walkway's own art is. */
  raised: (x: number, y: number) => boolean = () => false;

  constructor(private scene: Phaser.Scene) {}

  /** Set/replace the lead species. shiny picks the `<dex>s` sheet; form picks the
   *  `<dex>_<form>` alt-form sheet (0 = base). num=null hides it. Robust: a missing
   *  sheet degrades gracefully and never throws into the caller (no freeze). */
  async setLead(num: number | null, shiny: boolean, form: number, atTile: { x: number; y: number }, playerTileY: number) {
    if (num == null) { this.reqId = ""; this.sprite?.setVisible(false); return; }
    const reqId = `${num}|${shiny ? 1 : 0}|${form}`;
    if (reqId === this.reqId && this.sprite) { this.sprite.setVisible(true); return; }
    this.reqId = reqId;
    const token = ++this.loadToken;
    let key: string;
    try {
      key = await loadFollowerSheet(this.scene, num, shiny, form);
    } catch {
      this.sprite?.setVisible(false); // genuinely no sheet for this species
      return;
    }
    if (token !== this.loadToken) return; // a newer lead superseded us
    createFollowerAnims(this.scene, key);
    this.texKey = key;
    if (!this.sprite) {
      // origin Y = 1.0 (frame bottom) so the Pokémon's feet land on the same
      // baseline as the player's feet (measured: player feet sit ~2px above the
      // tile point; this matches it). setScale shrinks toward that anchor.
      this.sprite = this.scene.add.sprite(0, 0, key, 0).setOrigin(0.5, 1).setScale(FOLLOWER_SCALE);
    } else {
      this.sprite.setTexture(key, 0);
    }
    this.sprite.setVisible(true);
    this.snapTo(atTile, playerTileY);
  }

  /** Play an anim only if it exists (defensive — never throws into the caller). */
  private safePlay(prefix: "fwalk" | "fidle") {
    const key = `${prefix}-${this.facing}-${this.texKey}`;
    if (this.sprite && this.texKey && this.scene.anims.exists(key)) {
      try { this.sprite.play(key, true); } catch { /* ignore */ }
    }
  }

  /** Raise the follower by `px` so it rides at the same height as a mounted player
   *  (0 = on foot). Shifts the current sprite immediately so a standing follower
   *  updates the instant you mount/dismount, not on the next step. */
  setLift(px: number) {
    if (px === this.lift) return;
    if (this.sprite) this.sprite.y -= px - this.lift; // apply the delta now
    this.lift = px;
  }

  /** Place instantly (spawn / warp / map load). */
  snapTo(tile: { x: number; y: number }, playerTileY: number) {
    if (!this.sprite) return;
    this.tile = { ...tile };
    const w = tileToWorld(tile.x, tile.y);
    this.sprite.setPosition(w.x, w.y - this.lift);
    this.applyDepth(playerTileY);
    this.safePlay("fidle");
  }

  /** The player vacated `tile` — walk there over `durationMs`, facing the move. */
  stepTo(tile: { x: number; y: number }, durationMs: number, playerTileY: number) {
    if (!this.sprite || !this.sprite.visible) return;
    const dx = tile.x - this.tile.x;
    const dy = tile.y - this.tile.y;
    if (dx === 0 && dy === 0) return; // already standing there
    // Match the walk cycle to the step it's actually taking: the follower keeps up
    // with a mounted player, so its legs must speed up by the same factor.
    this.sprite.anims.timeScale = WALK_MOVE_MS / Math.max(1, durationMs);
    this.facing = dx > 0 ? "right" : dx < 0 ? "left" : dy > 0 ? "down" : "up";
    this.tile = { ...tile };
    const w = tileToWorld(tile.x, tile.y);
    this.applyDepth(playerTileY);
    this.safePlay("fwalk");
    this.scene.tweens.add({ targets: this.sprite, x: w.x, y: w.y - this.lift, duration: durationMs });
  }

  /** Settle into idle (player stopped moving). */
  rest() {
    this.safePlay("fidle");
  }

  /** Render behind the player when above it, in front when below (rough y-sort). */
  private applyDepth(playerTileY: number) {
    const front = this.tile.y >= playerTileY;
    this.sprite?.setDepth(this.raised(this.tile.x, this.tile.y) ? (front ? RAISED_DEPTH + 0.1 : RAISED_DEPTH - 0.1) : front ? 11 : 9);
  }

  hide() { this.sprite?.setVisible(false); }
  get tileX() { return this.tile.x; }
  get tileY() { return this.tile.y; }
  destroy() { this.sprite?.destroy(); this.sprite = undefined; this.texKey = ""; }
}
