// Character paperdoll compositor. Stacks the normalized 56-frame layer sheets
// (exported by tools/export_layers.py to /chars/layers/<key>.png) into one
// composited spritesheet for a given Appearance, tinting the grayscale layers
// (hair / shirt / pants / eye-iris / facial hair) by the chosen RGB colour.
// The result is a 14x4 grid of 64x80 cells — identical layout to the original
// "trainer" atlas, so the existing walk animations work unchanged.
import Phaser from "phaser";

export type RGB = [number, number, number];

export interface Appearance {
  gender: "Male" | "Female";
  skin: string;          // tone name, e.g. "White"
  hair: number;          // hair style index
  hairColor: RGB;
  eyes: number;          // eye style index 1..7
  eyeColor: RGB;
  face: string | null;   // "Goatee1" | "Goatee2" | "Blush" | null
  shirt: string;         // layer key, e.g. "Male1_Shirt"
  shirtColor: RGB;
  pants: string;         // layer key, e.g. "Male1_Pants"
  pantsColor: RGB;
  decos?: Record<string, EquippedDeco>; // slot -> equipped decorative (id + optional dye)
}

export interface EquippedDeco { id: number; dye?: RGB }
export interface DecoDef { id: number; name: string; slot: string; dyable: boolean; behind: boolean; gendered?: boolean; fullBody?: boolean }

// Slot draw order (bottom -> top of the FRONT decos; behind sheets use the same
// order but are drawn under the body). Hat sits on top.
export const DECO_SLOTS = ["coat", "costume", "outfit", "pants", "shirt", "belt", "neck", "tail", "cape", "wings", "face2", "hat"] as const;

const DECOS_URL = "/chars/decos";
let decoMan: Map<number, DecoDef> | null = null;
let decoList: DecoDef[] = [];
export async function loadDecos(): Promise<DecoDef[]> {
  if (!decoMan) {
    decoList = await fetch(`${DECOS_URL}/decos.json`, { cache: "no-cache" }).then((r) => r.json());
    decoMan = new Map(decoList.map((d) => [d.id, d]));
  }
  return decoList;
}
export function decoDefs(): DecoDef[] { return decoList; }
export function decoDef(id: number): DecoDef | undefined { return decoMan?.get(id); }

export interface Manifest {
  cell: { w: number; h: number; cols: number; rows: number; frames: number };
  skinTones: string[];
  hair: { Male: number[]; Female: number[] };
  eyes: number[];
  eyesWithColor: number[];
  faces: string[];
  shirts: { Male: string[]; Female: string[] };
  pants: { Male: string[]; Female: string[] };
}

const LAYERS_URL = "/chars/layers";
let manifest: Manifest | null = null;

export async function loadManifest(): Promise<Manifest> {
  if (!manifest) manifest = await fetch(`${LAYERS_URL}/manifest.json`, { cache: "no-cache" }).then((r) => r.json());
  return manifest!;
}
export function getManifest(): Manifest {
  if (!manifest) throw new Error("manifest not loaded");
  return manifest;
}

// --- a sensible default appearance (male trainer, brown hair) -------------
export function defaultAppearance(): Appearance {
  return {
    gender: "Male",
    skin: "White",
    hair: 1,
    hairColor: [110, 72, 48],
    eyes: 1,
    eyeColor: [80, 130, 200],
    face: null,
    shirt: "Male1_Shirt",
    shirtColor: [210, 70, 60],
    pants: "Male1_Pants",
    pantsColor: [60, 80, 120],
    decos: {},
  };
}

// --- compact codec (for the Colyseus schema string + URL/debug) -----------
const hex = (c: RGB) => c.map((v) => (v | 0).toString(16).padStart(2, "0")).join("");
const unhex = (h: string): RGB => [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];

// Equipped decos are appended after the 11 base fields as `~<slot>:<id>:<dyehex>`
// (dyehex empty when undyed), compact enough for the synced appearance string.
function encodeDecos(decos?: Record<string, EquippedDeco>): string {
  if (!decos) return "";
  return Object.entries(decos).filter(([, d]) => d?.id)
    .map(([slot, d]) => `~${slot}:${d.id}:${d.dye ? hex(d.dye) : ""}`).join("");
}
function decodeDecos(parts: string[]): Record<string, EquippedDeco> {
  const out: Record<string, EquippedDeco> = {};
  for (const seg of parts) {
    const [slot, id, dye] = seg.split(":");
    if (slot && id) out[slot] = { id: +id, ...(dye ? { dye: unhex(dye) } : {}) };
  }
  return out;
}

export function encodeAppearance(a: Appearance): string {
  return [
    a.gender === "Female" ? "F" : "M", a.skin, a.hair, hex(a.hairColor),
    a.eyes, hex(a.eyeColor), a.face ?? "", a.shirt, hex(a.shirtColor), a.pants, hex(a.pantsColor),
  ].join("|") + encodeDecos(a.decos);
}

export function decodeAppearance(s: string | null | undefined): Appearance | null {
  if (!s) return null;
  const [base, ...decoSegs] = s.split("~");
  const p = base.split("|");
  if (p.length < 11) return null;
  // The named parts become image addresses: only plain names (audit 2026-12-17).
  const plain = (v: string) => /^[A-Za-z0-9 _-]{0,40}$/.test(v);
  if (![p[1], p[6], p[7], p[9]].every(plain)) return null;
  return {
    gender: p[0] === "F" ? "Female" : "Male",
    skin: p[1], hair: +p[2] || 1, hairColor: unhex(p[3]),
    eyes: +p[4] || 1, eyeColor: unhex(p[5]), face: p[6] || null,
    shirt: p[7], shirtColor: unhex(p[8]), pants: p[9], pantsColor: unhex(p[10]),
    decos: decodeDecos(decoSegs),
  };
}

// --- image cache ----------------------------------------------------------
const imgCache = new Map<string, Promise<HTMLImageElement>>();
function loadLayer(key: string): Promise<HTMLImageElement> {
  let p = imgCache.get(key);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error(`layer ${key} failed`));
      im.src = `${LAYERS_URL}/${key}.png`;
    });
    imgCache.set(key, p);
  }
  return p;
}

const rgbCss = (c: RGB) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

/** Tint a whole grayscale layer sheet by a colour (multiply), masked to its
 *  own alpha so transparent pixels stay transparent. Returns a new canvas. */
function tintSheet(img: HTMLImageElement, color: RGB): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const x = c.getContext("2d")!;
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = "multiply";
  x.fillStyle = rgbCss(color);
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = "destination-in"; // keep only the layer's shape
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = "source-over";
  return c;
}

/** Ordered list of (layerKey, tintColor|null) for an appearance, bottom→top. */
function layerStack(a: Appearance): Array<[string, RGB | null]> {
  const m = getManifest();
  const stack: Array<[string, RGB | null]> = [];
  stack.push([`${a.skin}${a.gender}`, null]);          // skin (own colour)
  stack.push([`Both${a.eyes}`, null]);                 // eye base (whites/outline)
  if (m.eyesWithColor.includes(a.eyes)) stack.push([`Both${a.eyes}_Color`, a.eyeColor]); // iris
  if (a.face) stack.push([a.face, a.face === "Blush" ? null : a.hairColor]); // facial hair = hair colour
  stack.push([a.pants, a.pantsColor]);
  stack.push([a.shirt, a.shirtColor]);
  // A onesie (full-body deco) has its own head/hood, so hide the base hair.
  const wearingOnesie = Object.values(a.decos ?? {}).some((d) => d?.id && decoDef(d.id)?.fullBody);
  if (!wearingOnesie) stack.push([`${a.gender}${a.hair}_Hair`, a.hairColor]);
  return stack;
}

// Load a deco sheet. Gendered decos (onesies) have per-gender sheets:
//   front  <id>_m.png / <id>_f.png      behind  <id>_mb.png / <id>_fb.png
// Normal decos:  front <id>.png         behind  <id>_b.png
function decoSheetFile(def: DecoDef, behind: boolean, gender: "Male" | "Female"): string {
  if (def.gendered) { const g = gender === "Female" ? "f" : "m"; return `${def.id}_${g}${behind ? "b" : ""}.png`; }
  return `${def.id}${behind ? "_b" : ""}.png`;
}
function loadDecoSheet(file: string): Promise<HTMLImageElement> {
  const key = `deco:${file}`;
  let p = imgCache.get(key);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error(key));
      im.src = `${DECOS_URL}/${file}`;
    });
    imgCache.set(key, p);
  }
  return p;
}
/** Warm the image cache for a set of decos (front + behind sheets for the given
 *  gender) so equipping one later is instant. Best-effort; missing files ignored. */
export async function preloadDecos(defs: DecoDef[], gender: "Male" | "Female"): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  for (const def of defs) {
    if (!def) continue;
    jobs.push(loadDecoSheet(decoSheetFile(def, false, gender)).catch(() => {}));
    if (def.behind) jobs.push(loadDecoSheet(decoSheetFile(def, true, gender)).catch(() => {}));
  }
  await Promise.all(jobs);
}

async function drawDeco(ctx: CanvasRenderingContext2D, d: EquippedDeco, behind: boolean, gender: "Male" | "Female") {
  const def = decoDef(d.id);
  if (!def || (behind && !def.behind)) return;
  let img: HTMLImageElement;
  try { img = await loadDecoSheet(decoSheetFile(def, behind, gender)); } catch { return; }
  // Dyeable decos are grayscale and tinted by the chosen colour (multiply); others draw as-is.
  if (def.dyable && d.dye) ctx.drawImage(tintSheet(img, d.dye), 0, 0);
  else ctx.drawImage(img, 0, 0);
}

// --- hair under a hat -------------------------------------------------------
// The owner, 2026-12-31: "when wearing head decos the hair of trainers is coming out the sides".
// The hat is simply drawn over the hair, so a big hairstyle shows around a cap. There are 202 head
// decos and nothing in their data says which ones cover the head (a cap, a helmet, a whole-head
// mask) and which sit on it (ears, a ribbon, a halo, a face mask), so it is read off the art,
// frame by frame:
//   · a row of the hat "covers" when it has at least HAT_ROW_MIN solid pixels;
//   · the hat covers the head when it has at least HAT_ROWS_MIN such rows and the highest of them
//     reaches the top of the bare head (within HAT_TOP_SLACK pixels). Ears, ribbons, halos, tiaras
//     and face masks fail one of the two, and the hair is left alone.
// Then the hair is tucked in: everything above the hat goes, and in the hat's rows everything to
// the left and right of it. Hair below the hat (long hair, a fringe under the brim) stays.
const HAT_ROW_MIN = 14, HAT_ROWS_MIN = 6, HAT_TOP_SLACK = 3;
const pixelsOf = (src: CanvasImageSource, w: number, h: number): Uint8ClampedArray => {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(src, 0, 0);
  return x.getImageData(0, 0, w, h).data;
};
const skinPixels = new Map<string, Uint8ClampedArray>();
async function tuckHair(hair: CanvasImageSource, hat: EquippedDeco, a: Appearance): Promise<CanvasImageSource> {
  const def = decoDef(hat.id);
  if (!def) return hair;
  const m = getManifest(), cw = m.cell.w, ch = m.cell.h, W = m.cell.cols * cw, H = m.cell.rows * ch;
  const front = await loadDecoSheet(decoSheetFile(def, false, a.gender));
  const hatPx = pixelsOf(front, W, H);
  const skinKey = `${a.skin}${a.gender}`;
  let skinPx = skinPixels.get(skinKey);
  if (!skinPx) { skinPx = pixelsOf(await loadLayer(skinKey), W, H); skinPixels.set(skinKey, skinPx); }
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const ox = out.getContext("2d", { willReadFrequently: true })!;
  ox.drawImage(hair, 0, 0);
  const img = ox.getImageData(0, 0, W, H), px = img.data;
  const solid = (d: Uint8ClampedArray, x: number, y: number) => d[(y * W + x) * 4 + 3] > 96;
  let changed = false;
  for (let f = 0; f < m.cell.frames; f++) {
    const fx = (f % m.cell.cols) * cw, fy = ((f / m.cell.cols) | 0) * ch;
    let headTop = -1;
    for (let y = 0; y < ch && headTop < 0; y++) for (let x = 0; x < cw; x++) if (solid(skinPx, fx + x, fy + y)) { headTop = y; break; }
    if (headTop < 0) continue;
    // the hat's covering rows, as one run from the highest down (a gap of one row is let through)
    const L: number[] = [], R: number[] = [];
    let top = -1, bottom = -1, gap = 0;
    for (let y = 0; y < ch; y++) {
      let n = 0, l = -1, r = -1;
      for (let x = 0; x < cw; x++) if (solid(hatPx, fx + x, fy + y)) { n++; if (l < 0) l = x; r = x; }
      L[y] = l; R[y] = r;
      if (n >= HAT_ROW_MIN) { if (top < 0) top = y; bottom = y; gap = 0; }
      else if (top >= 0 && ++gap > 1) break;
    }
    if (top < 0 || bottom - top + 1 < HAT_ROWS_MIN || top > headTop + HAT_TOP_SLACK) continue;
    for (let y = 0; y <= bottom; y++) for (let x = 0; x < cw; x++) {
      if (y >= top && L[y] >= 0 && x >= L[y] && x <= R[y]) continue; // under the hat: kept (the hat is drawn over it)
      const i = ((fy + y) * W + fx + x) * 4 + 3;
      if (px[i]) { px[i] = 0; changed = true; }
    }
  }
  if (!changed) return hair;
  ox.putImageData(img, 0, 0);
  return out;
}

/** Composite an appearance into one 56-frame canvas spritesheet. */
export async function composeSheet(a: Appearance, opts: { tuckHair?: boolean } = {}): Promise<HTMLCanvasElement> {
  const m = getManifest();
  const W = m.cell.cols * m.cell.w;
  const H = m.cell.rows * m.cell.h;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  // Only a COSTUME replaces the whole base look (skin/hair/eyes/clothes) — you
  // become the costume. Onesies (and everything else) are worn OVER the base
  // character, so your normal look stays visible underneath/around them.
  // SAFETY: only skip the base if the costume's sprite actually loads — a missing
  // costume must never leave the character invisible (base shows instead).
  let replaceBase = false;
  const costume = a.decos?.costume;
  if (costume) {
    const def = decoDef(costume.id);
    if (def) { try { await loadDecoSheet(decoSheetFile(def, false, a.gender)); replaceBase = true; } catch { /* missing art → keep base */ } }
  }
  // 1) behind decos (under the body) in slot order
  for (const slot of DECO_SLOTS) { const d = a.decos?.[slot]; if (d) await drawDeco(ctx, d, true, a.gender); }
  // 2) the body (skin -> hair) — skipped only when a costume is worn
  const hairKey = `${a.gender}${a.hair}_Hair`, hat = a.decos?.hat;
  if (!replaceBase) for (const [key, color] of layerStack(a)) {
    let img: HTMLImageElement;
    try { img = await loadLayer(key); } catch { continue; }
    let layer: CanvasImageSource = color ? tintSheet(img, color) : img;
    // hair under a hat that covers the top of the head is trimmed to the hat (tuckHair below)
    if (key === hairKey && hat && opts.tuckHair !== false) layer = await tuckHair(layer, hat, a).catch(() => layer);
    ctx.drawImage(layer, 0, 0);
  }
  // 3) front decos (over the body), hat last
  for (const slot of DECO_SLOTS) { const d = a.decos?.[slot]; if (d) await drawDeco(ctx, d, false, a.gender); }
  return canvas;
}

/** Register (or replace) a composited sheet as a Phaser atlas texture with
 *  frames <key>_0 .. <key>_55, matching the original "trainer" atlas layout. */
export function registerPhaserTexture(scene: Phaser.Scene, key: string, canvas: HTMLCanvasElement) {
  const m = getManifest();
  const tm = scene.textures;
  // Re-equip path: if the texture already exists, REDRAW onto its existing canvas
  // (keeping the same frames + the anims that reference them) instead of
  // removing it. Removing a texture the sprite is mid-animation on orphans the
  // anim frames and freezes the character.
  const existing = tm.exists(key) ? (tm.get(key) as Phaser.Textures.CanvasTexture) : null;
  if (existing && (existing as any).canvas && existing.width === canvas.width && existing.height === canvas.height) {
    existing.context.clearRect(0, 0, existing.width, existing.height);
    existing.context.drawImage(canvas, 0, 0);
    existing.refresh();
    return existing;
  }
  if (tm.exists(key)) tm.remove(key);
  const tex = tm.addCanvas(key, canvas)!;
  for (let i = 0; i < m.cell.frames; i++) {
    const fx = (i % m.cell.cols) * m.cell.w;
    const fy = ((i / m.cell.cols) | 0) * m.cell.h;
    tex.add(`${key}_${i}`, 0, fx, fy, m.cell.w, m.cell.h);
  }
  return tex;
}

/** Build a Phaser texture for an appearance in one call. */
export async function buildAppearanceTexture(scene: Phaser.Scene, key: string, a: Appearance) {
  const canvas = await composeSheet(a);
  return registerPhaserTexture(scene, key, canvas);
}

// Frame layout (matches WorldScene.createAnims): row 0 down, 1 up, 2 left, 3 right.
export const DIR_ROW: Record<string, number> = { down: 0, up: 1, left: 2, right: 3 };
export const DIR_IDLE_FRAME: Record<string, number> = { down: 0, up: 14, left: 28, right: 42 };
// Clockwise rotation order for the creation-screen preview.
export const ROTATE_ORDER = ["down", "left", "up", "right"] as const;

// Walk cycle (frame offsets within a 14-frame direction row): NEUTRAL → left-step
// → NEUTRAL → right-step. Matches the original game's gentle walk — the trainer
// keeps returning to the resting pose between steps, the head stays level (only
// ~1px), and the arms barely move, so it reads as "only hands + legs animate".
// Shared by the in-game anims AND the creator preview.
export const WALK_STEP_OFFSETS = [0, 1, 0, 2];
// The 14 columns of each direction row are the original animation states:
// 0-2 Walk · 3-5 Run · 6-8 Bike · 9-11 Swing(fishing) · 12-13 Surf. While riding a
// land mount the rider holds the Bike pose, while surfing the Surf pose, while
// fishing the Swing pose — each a short loop that bobs, with the first frame as the
// resting pose. (Mounts move you faster; the rider sprite never "walks" mounted.)
export const POSE_FRAMES: Record<string, number[]> = {
  bike: [6, 7, 8],
  surf: [12, 13],
  fish: [9, 10, 11],
};
// SINGLE SOURCE OF TRUTH for walk pace. WALK_STEP_MS = how long each animation
// frame is held. Movement is locked so one tile = one footstep (the cycle takes
// two steps across its frames → length/2 frames per tile), keeping the in-game
// walk, remote players, and the creator preview all in sync.
// 136 = the original 150 sped up 1.1× (2026-12-05, the owner's call after trying it with /speed):
// a tile takes 272 ms on foot instead of 300.
export const WALK_STEP_MS = 136;
export const WALK_FPS = 1000 / WALK_STEP_MS;
export const WALK_MOVE_MS = WALK_STEP_MS * (WALK_STEP_OFFSETS.length / 2);

/** Create walk/idle anims for a per-player appearance texture, namespaced by
 *  the texture key so every character can animate independently. Safe to call
 *  repeatedly (existing anims are skipped). */
export function createWalkAnims(scene: Phaser.Scene, texKey: string) {
  for (const dir of ["down", "up", "left", "right"]) {
    const base = DIR_ROW[dir] * 14;
    const wk = `walk-${dir}-${texKey}`;
    const ik = `idle-${dir}-${texKey}`;
    if (!scene.anims.exists(wk)) {
      // Walk = alternate the two step frames (left-step / right-step) ONLY. These
      // two frames share a pixel-identical head + torso, so the head/body stay
      // completely still and only the hands and legs move (classic Gen-1 walk).
      // The neutral frame (base) is the idle pose, shown when standing still.
      scene.anims.create({
        key: wk,
        frames: scene.anims.generateFrameNames(texKey, { prefix: `${texKey}_`, frames: WALK_STEP_OFFSETS.map((o) => base + o) }),
        frameRate: WALK_FPS,
        repeat: -1,
      });
    }
    if (!scene.anims.exists(ik)) {
      scene.anims.create({ key: ik, frames: [{ key: texKey, frame: `${texKey}_${base}` }], frameRate: 1 });
    }
    // Mounted/fishing poses: a short loop per direction (surf bobs slower).
    for (const [kind, offs] of Object.entries(POSE_FRAMES)) {
      const pk = `${kind}-${dir}-${texKey}`;
      if (scene.anims.exists(pk)) continue;
      scene.anims.create({
        key: pk,
        frames: scene.anims.generateFrameNames(texKey, { prefix: `${texKey}_`, frames: offs.map((o) => base + o) }),
        frameRate: kind === "surf" ? 3 : WALK_FPS,
        repeat: -1,
      });
    }
  }
}

/** Resting (first) frame index for a mounted/fishing pose in `dir` — shown when
 *  stationary so the rider holds the pose instead of animating. */
export function poseRestFrame(kind: string, dir: string): number {
  return DIR_ROW[dir] * 14 + (POSE_FRAMES[kind]?.[0] ?? 0);
}

/** Frame where the rod is fully cast (line in the water) — held while fishing.
 *  Used for both the body sprite and the matching rod-overlay frame. */
export function fishLineFrame(dir: string): number {
  return DIR_ROW[dir] * 14 + (POSE_FRAMES.fish?.[2] ?? 11);
}

/** Draw a single frame of an appearance into a DOM canvas (for the UI preview). */
export function drawFrameTo(target: HTMLCanvasElement, sheet: HTMLCanvasElement, frame: number, scale = 3) {
  const m = getManifest();
  const fx = (frame % m.cell.cols) * m.cell.w;
  const fy = ((frame / m.cell.cols) | 0) * m.cell.h;
  target.width = m.cell.w * scale;
  target.height = m.cell.h * scale;
  const ctx = target.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(sheet, fx, fy, m.cell.w, m.cell.h, 0, 0, target.width, target.height);
}
