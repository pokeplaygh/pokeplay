import fs from "fs";
import { hiddenFromBoards } from "./ranks.js";
import path from "path";

// Persistent "most caught" leaderboard, keyed by wallet (falls back to name).
// caught = number of UNIQUE species that identity has ever caught. Survives
// restarts via a JSON file next to the running process.

// Same deploy-safe data dir as saves (PP_DATA_DIR on prod), so updates can't
// reset the leaderboard either.
const DATA_DIR = process.env.PP_DATA_DIR || process.cwd();
const FILE = path.join(DATA_DIR, "leaderboard.json");

interface Entry {
  key: string;
  name: string;
  wallet: string;
  species: string[]; // unique, lowercased
}

const store = new Map<string, Entry>();

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, "utf8")) as Entry[];
    for (const e of data) store.set(e.key, { ...e, species: e.species ?? [] });
    console.log(`[leaderboard] loaded ${store.size} trainers`);
  } catch {
    /* no file yet */
  }
}

let saveTimer: NodeJS.Timeout | null = null;
function save() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(FILE, JSON.stringify([...store.values()]));
    } catch (e) {
      console.warn("[leaderboard] save failed", e);
    }
  }, 800);
}

/** Record one or more caught species for a trainer. */
export function recordCaught(wallet: string | undefined, name: string, species: string[]) {
  const key = (wallet || name || "").trim();
  if (!key || !species?.length) return;
  let e = store.get(key);
  if (!e) {
    e = { key, name: name || "Trainer", wallet: wallet || "", species: [] };
    store.set(key, e);
  }
  if (name) e.name = name;
  let changed = false;
  for (const raw of species) {
    const s = String(raw || "").toLowerCase().trim();
    if (s && !e.species.includes(s)) {
      e.species.push(s);
      changed = true;
    }
  }
  if (changed) save();
}

/** Top-N trainers by unique species caught. */
export function leaderboard(top = 100) {
  return [...store.values()]
    .filter((e) => !hiddenFromBoards(e.wallet, e.name)) // never the admin or a test bot (ranks.ts)
    .map((e) => ({ name: e.name, caught: e.species.length }))
    .filter((e) => e.caught > 0)
    .sort((a, b) => b.caught - a.caught)
    .slice(0, top);
}

/** Unique species caught, by wallet (the weekly boards' running total). */
export function caughtByWallet(): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of store.values()) if (e.wallet) out.set(e.wallet, e.species.length);
  return out;
}

load();
