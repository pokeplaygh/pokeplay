import { caughtWithOwned } from "./dex.js";
import { renameItemsIn } from "./itemrename.js";
import fs from "fs";
import path from "path";

// Per-wallet player save blobs (party, bag, money, caught, name, etc.), keyed by
// wallet. Persisted so progress survives reloads, restarts, browsers.
//
// PERSISTENCE: a SQLite database (Node 22.5+ built-in `node:sqlite`) is the
// PRIMARY store. The JSON file (saves.json) is kept as a LIVE MIRROR, and the
// hourly snapshots + .bak as the safety net — so the durability contract below
// is unchanged, and if SQLite is ever unavailable (older Node) we transparently
// fall back to the JSON-only behaviour. All state lives in the in-memory `saves`
// Map; the public API operates on that, so swapping the backend changes nothing
// for the rest of the server.
//
// DURABILITY CONTRACT (so future changes never reset a user):
//  - Writes MERGE into the existing blob: absent fields are kept.
//  - The username is never dropped by a save that omits it.
//  - If the store is missing/corrupt we fall back to the backup and REFUSE to
//    overwrite a non-empty store with an empty one.
//  - A rolling .bak plus hourly snapshots make any bad write recoverable.

// Built-in SQLite is optional: on Node < 22.5 (or without the experimental flag)
// the import fails → we run JSON-only, exactly as before. No crash, no change.
let DatabaseSync: (new (p: string) => any) | null = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* JSON-only mode */ }

// Storage lives OUTSIDE the deploy tree (systemd sets PP_DATA_DIR to e.g.
// /root/pokeplay-data), so a deploy can NEVER overwrite player saves.
const DATA_DIR = process.env.PP_DATA_DIR || process.cwd();
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch { /* exists */ }
const FILE = path.join(DATA_DIR, "saves.json");
const BAK = FILE + ".bak";
const BACKUP_DIR = path.join(DATA_DIR, "saves-backups");
const DB_FILE = path.join(DATA_DIR, "saves.db");

const saves = new Map<string, Record<string, unknown>>();
const dirty = new Set<string>();          // wallets changed since the last SQLite flush
let loadedOk = false;                      // did we successfully read an existing store?
let db: any = null;                        // SQLite handle (null = JSON-only)
let upsertStmt: any = null;
let dbReadable = false;                    // the DB opened AND its table read without error
/** Wallets whose stored row could not be read at boot: never written over (see loadFromDb). */
const unreadable = new Set<string>();
export const saveUnreadable = (wallet?: string): boolean => !!wallet && unreadable.has(wallet);

function openDb() {
  if (!DatabaseSync) return;
  try {
    db = new DatabaseSync(DB_FILE);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    db.exec("CREATE TABLE IF NOT EXISTS saves (wallet TEXT PRIMARY KEY, blob TEXT NOT NULL, updated INTEGER NOT NULL)");
    upsertStmt = db.prepare(
      "INSERT INTO saves (wallet, blob, updated) VALUES (?, ?, ?) ON CONFLICT(wallet) DO UPDATE SET blob=excluded.blob, updated=excluded.updated",
    );
  } catch (e) {
    console.warn("[saves] SQLite open failed — using JSON only:", e);
    db = null; upsertStmt = null;
  }
}

function loadFromDb(): boolean {
  if (!db) return false;
  try {
    const rows = db.prepare("SELECT wallet, blob FROM saves").all() as { wallet: string; blob: string }[];
    dbReadable = true;
    for (const r of rows) {
      try { saves.set(r.wallet, JSON.parse(r.blob)); }
      catch (e: any) {
        // Not silently (audit 2026-12-17): this trainer would log in to an empty game, and their first
        // save would then replace the damaged row for good. It is locked until someone has looked.
        unreadable.add(r.wallet);
        console.error(`[saves] ⚠ the stored save of ${String(r.wallet).slice(0, 6)}… can't be read (${e?.message}); it is left as it is and NOT overwritten. Restore it from saves-backups/.`);
      }
    }
    return rows.length > 0;
  } catch (e) {
    console.warn("[saves] SQLite read failed:", e);
    return false;
  }
}

function readStore(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

function loadFromJson(): boolean {
  for (const src of [FILE, BAK]) {
    try {
      const data = readStore(src);
      for (const [k, v] of Object.entries(data)) saves.set(k, v as Record<string, unknown>);
      console.log(`[saves] loaded ${saves.size} player saves from JSON${src === BAK ? " (backup)" : ""}`);
      return true;
    } catch { /* try next source */ }
  }
  return false;
}

function load() {
  // Snapshot presence BEFORE openDb(), which CREATES the db file — otherwise the
  // "protect an existing store" check below always sees a store, even on a fresh install.
  const hadDb = fs.existsSync(DB_FILE);
  openDb();
  // Prefer SQLite if it has data; otherwise load the JSON and migrate it in.
  if (loadFromDb()) {
    loadedOk = true;
    console.log(`[saves] loaded ${saves.size} player saves from SQLite`);
    return;
  }
  if (loadFromJson()) {
    loadedOk = true;
    if (db) { // one-time migration JSON → SQLite
      for (const k of saves.keys()) dirty.add(k);
      flushDb();
      console.log(`[saves] migrated ${saves.size} saves JSON → SQLite`);
    }
    return;
  }
  // Nothing loaded. Protect a store that EXISTS but could not be read; an empty
  // one that read cleanly is a fresh install, not a corrupt store.
  const jsonPresent = fs.existsSync(FILE) || fs.existsSync(BAK);
  if (jsonPresent || (hadDb && !dbReadable)) {
    console.warn("[saves] store present but unreadable — NOT overwriting it");
  } else {
    loadedOk = true; // genuinely a fresh (or cleanly emptied) install
  }
}

/** Upsert the changed wallets into SQLite (per-row, cheap). */
function flushDb() {
  if (!db || !upsertStmt || dirty.size === 0) return;
  const now = Date.now();
  // Each row on its own (audit 2026-12-17): one save that can't be written (far too big, say) used to
  // abort the whole loop on every flush, so nobody after it in the list was ever written again.
  for (const w of [...dirty]) {
    try {
      const b = saves.get(w);
      if (b) upsertStmt.run(w, JSON.stringify(b), now);
      dirty.delete(w);
    } catch (e: any) {
      const n = (writeFails.get(w) ?? 0) + 1;
      writeFails.set(w, n);
      if (n === 1 || n % 100 === 0) console.error(`[saves] ⚠ could not write the save of ${w.slice(0, 6)}… (try ${n}): ${e?.message}`);
    }
  }
}
const writeFails = new Map<string, number>();

let lastSnapshot = 0;
function snapshot() {
  const now = Date.now();
  if (now - lastSnapshot < 3_600_000) return; // hourly
  lastSnapshot = now;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date(now).toISOString().replace(/[:.]/g, "-");
    fs.writeFileSync(path.join(BACKUP_DIR, `saves-${stamp}.json`), JSON.stringify(Object.fromEntries(saves)));
    const old = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith("saves-")).sort();
    for (const f of old.slice(0, Math.max(0, old.length - 72))) fs.unlinkSync(path.join(BACKUP_DIR, f)); // keep ~3 days
  } catch (e) {
    console.warn("[saves] snapshot failed", e);
  }
}

function writeNow() {
  // Never clobber an existing store with an empty one (e.g. after a failed load).
  if (saves.size === 0) return;
  flushDb(); // SQLite (primary)
  // JSON mirror + .bak + hourly snapshots — the durability safety net (unchanged).
  const target = loadedOk ? FILE : FILE.replace(/\.json$/, ".recovered.json");
  try {
    if (loadedOk && fs.existsSync(FILE)) fs.copyFileSync(FILE, BAK); // 1-step undo
    // Written beside it and moved into place, so a crash mid-write can't leave half a file.
    fs.writeFileSync(target + ".tmp", JSON.stringify(Object.fromEntries(saves)));
    fs.renameSync(target + ".tmp", target);
    snapshot();
  } catch (e) {
    console.warn("[saves] JSON persist failed", e);
  }
}

let timer: NodeJS.Timeout | null = null;
let pendingSince = 0;
/** At most this long between a change and its write, however busy the server is. (Audit 2026-12-08:
 *  the 1 s debounce restarted on EVERY write, so a steady stream of writes — one player toggling a
 *  setting twice a second, or just a busy server — meant nothing reached disk until it went quiet.) */
export const MAX_SAVE_WAIT_MS = 5000;
function persist() {
  const now = Date.now();
  if (!timer) pendingSince = now;
  else clearTimeout(timer);
  const wait = Math.max(0, Math.min(1000, pendingSince + MAX_SAVE_WAIT_MS - now));
  timer = setTimeout(() => { timer = null; writeNow(); }, wait);
}

/** Write any pending save to disk RIGHT NOW (synchronously). Called on server
 *  shutdown/restart so a deploy can never drop an in-flight save. */
export function flushNow() {
  if (timer) { clearTimeout(timer); timer = null; }
  writeNow();
}

/** Every stored save, for the leaderboards. Read-only snapshot — callers must
 *  not mutate the blobs (they are the live objects). */
export function allSaves(): { wallet: string; blob: Record<string, unknown> }[] {
  return [...saves.entries()].map(([wallet, blob]) => ({ wallet, blob }));
}

export function getSave(wallet?: string): unknown {
  return wallet ? saves.get(wallet) ?? null : null;
}

/** Merge an update into a wallet's save. Absent fields are preserved, so this
 *  NEVER wipes unrelated data (or the username). */
export function setSave(wallet: string | undefined, blob: unknown) {
  if (!wallet || !blob || typeof blob !== "object") return;
  if (unreadable.has(wallet)) return; // its stored row is damaged: nothing may replace it (loadFromDb)
  const existing = saves.get(wallet) ?? {};
  const merged: Record<string, unknown> = { ...existing, ...(blob as Record<string, unknown>) };
  if (existing.name && !merged.name) merged.name = existing.name;
  // The client's default state carries `createdAt: ""`, and an empty string wins
  // a spread. Without this, the first save from a fresh client would erase the
  // date we stamped at name-claim.
  if (existing.createdAt && !merged.createdAt) merged.createdAt = existing.createdAt;
  // The Pokédex is the server's once the inventory is (dex.ts): a write that carries a party or a
  // PC is the server's own, and every species in them counts as caught.
  if (process.env.PP_OWN && ("party" in (blob as object) || "storage" in (blob as object))) {
    const caught = caughtWithOwned(merged);
    if (caught) merged.caught = caught;
  }
  saves.set(wallet, merged);
  dirty.add(wallet);
  persist();
}

/** Safe per-user patch for events/admin tools — only the given fields change. */
export function updateSave(wallet: string | undefined, patch: Record<string, unknown>) {
  setSave(wallet, patch);
}

export function getName(wallet?: string): string | null {
  if (!wallet) return null;
  const b = saves.get(wallet) as any;
  return b && typeof b.name === "string" ? b.name : null;
}

/** The wallet whose stored username matches `name` (case-insensitive), or undefined. */
export function walletByName(name: string): string | undefined {
  const want = name.trim().toLowerCase();
  if (!want) return undefined;
  for (const [w, b] of saves) if (String((b as any)?.name ?? "").toLowerCase() === want) return w;
  return undefined;
}

/** yyyy-mm-dd, matching the client's ensureCreatedAt() stamp. */
function today(): string {
  const d = new Date();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function setName(wallet: string | undefined, name: string) {
  if (!wallet || !name) return;
  // Claiming the name is the moment you become a trainer, so stamp the date here.
  // The game client only stamps it on its own first load, which left anyone who
  // signed up on the website but never launched the game reading "Trainer since —".
  const existing = saves.get(wallet) as Record<string, unknown> | undefined;
  const patch: Record<string, unknown> = { name };
  if (typeof existing?.createdAt !== "string" || !existing.createdAt) patch.createdAt = today();
  setSave(wallet, patch);
}

export function hasAppearance(wallet?: string): boolean {
  if (!wallet) return false;
  const b = saves.get(wallet) as any;
  return !!(b && b.appearance);
}

export function isNameTaken(name: string, wallet?: string): boolean {
  const want = name.trim().toLowerCase();
  if (!want) return false;
  for (const [w, b] of saves) {
    if (w === wallet) continue;
    const n = (b as any)?.name;
    if (typeof n === "string" && n.trim().toLowerCase() === want) return true;
  }
  return false;
}

load();
// Items that were renamed (itemrename.ts): what a trainer holds under an old name is carried over.
{
  let n = 0;
  for (const [wallet, blob] of saves) {
    if (unreadable.has(wallet)) continue;
    const renamed = renameItemsIn(blob);
    if (renamed) { saves.set(wallet, renamed); dirty.add(wallet); n++; }
  }
  if (n) { console.log(`[saves] renamed items carried over in ${n} save(s)`); persist(); }
}
