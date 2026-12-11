// Durable world state — things the whole server shares, that must OUTLIVE the process.
//
// The Altars are the first: three shared pots that players fill with ₽1,000,000 between them. That
// is a lot of money and potentially days of a community chipping in, so it cannot live only in
// Colyseus presence — the server runs on LocalPresence, which is plain memory, so every restart
// and every deploy would silently reset the pots to zero and quietly eat everyone's donations.
//
// So the disk is the source of truth and presence is only the broadcast channel.
//
// ⚠ Written to PP_DATA_DIR, alongside the player saves — OUTSIDE the deploy tree, so a deploy
// (which rsyncs over the code) can never wipe it. Same rule as saves.ts.
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = process.env.PP_DATA_DIR || process.cwd();
const FILE = path.join(DATA_DIR, "world.json");

export type AltarKind = "exp" | "fishing" | "mining";
export interface AltarState { amount: number; until: number }
export type Altars = Record<AltarKind, AltarState>;

export const ALTAR_KINDS: AltarKind[] = ["exp", "fishing", "mining"];
const empty = (): Altars => ({
  exp: { amount: 0, until: 0 }, fishing: { amount: 0, until: 0 }, mining: { amount: 0, until: 0 },
});

export type AutoPaused = { swarm: boolean; goldrush: boolean; chest: boolean };
let world: { altars: Altars; x2?: { shiny: boolean; legend: boolean }; autoPaused?: AutoPaused } = { altars: empty() };

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
    const a = empty();
    for (const k of ALTAR_KINDS) {
      const o = raw?.altars?.[k];
      if (o) a[k] = { amount: Math.max(0, (+o.amount) | 0), until: Math.max(0, +o.until || 0) };
    }
    world = { altars: a, x2: { shiny: raw?.x2?.shiny === true, legend: raw?.x2?.legend === true },
      autoPaused: { swarm: raw?.autoPaused?.swarm === true, goldrush: raw?.autoPaused?.goldrush === true, chest: raw?.autoPaused?.chest === true } };
    const pots = ALTAR_KINDS.map((k) => `${k}=₽${a[k].amount.toLocaleString()}`).join(" ");
    console.log(`[world] altars loaded from disk — ${pots}`);
  } catch {
    // No file yet (fresh install) — start empty. Never overwrite on a READ failure; the write path
    // below only ever runs after a real donation, so a transient read error can't zero the pots.
    console.log("[world] no world.json yet — altars start empty");
  }
}
load();

function flush() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE + ".tmp", JSON.stringify(world));
    fs.renameSync(FILE + ".tmp", FILE); // atomic: a crash mid-write can't leave a torn file
  } catch (e) {
    console.warn("[world] could not persist world.json:", e);
  }
}

/** The three pots as they stand, with any expired blessing already zeroed. */
export function getAltars(now = Date.now()): Altars {
  const a = empty();
  for (const k of ALTAR_KINDS) {
    const s = world.altars[k];
    a[k] = { amount: Math.max(0, Math.floor(s.amount)), until: s.until > now ? s.until : 0 };
  }
  return a;
}

/** Persist one altar. Called on every donation, so a restart never loses a coin. */
export function setAltar(kind: AltarKind, state: AltarState): Altars {
  // ⚠ NEVER `| 0` a timestamp: Date.now() is ~1.7e12 and bitwise-or truncates to 32 bits, which
  // turns "an hour from now" into a moment in 1970 — the blessing would expire the instant it began.
  world.altars[kind] = {
    amount: Math.max(0, Math.floor(state.amount)),
    until: Math.max(0, Math.floor(state.until)),
  };
  flush();
  return getAltars();
}

/** The x2 events (shared x2.ts): each is on until an admin turns it off. */
/** The automatic Swarms / Gold Rushes / Treasure Chests an admin has paused (Dev Panel). Kept on disk. */
export function getAutoPaused(): AutoPaused {
  const a = world.autoPaused;
  return { swarm: a?.swarm === true, goldrush: a?.goldrush === true, chest: a?.chest === true };
}
export function setAutoPaused(kind: keyof AutoPaused, paused: boolean): AutoPaused {
  world.autoPaused = { ...getAutoPaused(), [kind]: paused };
  flush();
  return getAutoPaused();
}

export function getX2(): { shiny: boolean; legend: boolean } {
  return { shiny: world.x2?.shiny === true, legend: world.x2?.legend === true };
}
export function setX2(kind: "shiny" | "legend", on: boolean): { shiny: boolean; legend: boolean } {
  world.x2 = { ...getX2(), [kind]: on };
  flush();
  return getX2();
}
