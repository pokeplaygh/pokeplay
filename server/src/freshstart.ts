// THE FRESH START (the owner, 2026-12-31): before the public launch every trainer starts again from
// nothing, and every leaderboard is empty.
//
// It is run ONCE, by hand, on a data folder whose game is STOPPED (deploy/fresh-start.sh does the
// stopping, takes a whole copy of the folder first, and starts the game again). It is not in the
// Dev Panel on purpose: nothing in the running game can wipe the saves.
//
// What is kept on each save (the owner's choices):
//   - the trainer's NAME, and the day it was claimed: nobody can take a name someone already has
//   - CREDITS and GOLD MEMBERSHIP: paid for with real money
//   - a mute or a ban: a fresh start is not a pardon
// Everything else a save holds goes: Pokémon, items, money, badges, the Pokédex, story and quest
// progress, skills, the look, settings. A wallet with none of the kept things is dropped.
//
// The boards and what feeds them are set aside too (moved into the fresh-start folder inside the
// data folder, never deleted): caught, ranked ratings, the weekly boards, clans and clan wars, the
// market, event winners, the Fishing Contest and Gold Rush tallies, the World Boss tally.
//
// NOT touched: staff ranks, the Credit Shop and event settings, the world's switches, everything
// about $PLAY and real cards (the token, purchases, burns, escrows, pack prizes owed, gift
// records), sponsors, the logs, and whether the game is closed. If $PLAY or cards are being HELD for
// players right now (a wager stake, an auction bid, a payout on its way), it refuses: that is paid
// out first.
//
//   npx tsx src/freshstart.ts <data folder>            says what it would do, changes nothing
//   npx tsx src/freshstart.ts <data folder> --apply    does it
import fs from "node:fs";
import path from "node:path";

/** The fields of a save that outlast the fresh start. */
export const KEPT_FIELDS = ["name", "createdAt", "credits", "gmUntil", "mutedUntil", "bannedUntil"] as const;

/** What is left of one save: the kept fields that are worth keeping, or null (the wallet is dropped). */
export function freshSave(blob: unknown, now = Date.now()): Record<string, unknown> | null {
  const b = (blob ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof b.name === "string" && b.name.trim()) {
    out.name = b.name;
    if (typeof b.createdAt === "string" && b.createdAt) out.createdAt = b.createdAt;
  }
  const credits = Math.floor(Number(b.credits) || 0);
  if (credits > 0) out.credits = credits;
  for (const f of ["gmUntil", "mutedUntil", "bannedUntil"] as const) {
    const until = Number(b[f]) || 0;
    if (until > now) out[f] = until;
  }
  return Object.keys(out).length ? out : null;
}

/** Set aside (moved, not deleted): the boards and what feeds them. */
export const RESET_FILES = [
  "leaderboard.json", "pvp-state.json", "weekly.json", "clans.json", "clanwar.json", "market.json",
  "event-winners.json", "fishcontest.json", "goldrace.json", "worldboss.json",
  "saves.json.bak", // the one-step undo of the old saves: it would outlive them otherwise
];
/** $PLAY or cards held for players: the fresh start waits for these to be paid out. */
const ESCROW_FILES = ["play-escrow.json", "card-escrow.json"];

export interface FreshReport {
  saves: number; kept: number; dropped: number;
  names: number; withCredits: number; credits: number; withGold: number; muted: number; banned: number;
  files: string[]; held: string[]; applied: boolean; aside: string;
}

function heldIn(file: string): number {
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    const deposits = Object.values(s?.deposits ?? {}) as any[];
    const payouts = (Array.isArray(s?.payouts) ? s.payouts : []) as any[];
    return deposits.filter((d) => d?.state === "held" || d?.state === "sent").length + payouts.filter((p) => p?.state !== "done").length;
  } catch (e: any) { if (e?.code === "ENOENT") return 0; throw new Error(`${path.basename(file)} can't be read: ${e?.message}`); }
}

/** Do it (or, without `apply`, only say what it would do). The game using `dir` must be stopped. */
export async function freshStart(dir: string, opts: { apply?: boolean; now?: number } = {}): Promise<FreshReport> {
  const now = opts.now ?? Date.now();
  const dbFile = path.join(dir, "saves.db"), jsonFile = path.join(dir, "saves.json");
  const stamp = new Date(now).toISOString().replace(/[:.]/g, "-");
  const aside = path.join(dir, `fresh-start-${stamp}`);
  const rep: FreshReport = { saves: 0, kept: 0, dropped: 0, names: 0, withCredits: 0, credits: 0, withGold: 0, muted: 0, banned: 0, files: [], held: [], applied: false, aside };

  for (const f of ESCROW_FILES) { const n = heldIn(path.join(dir, f)); if (n) rep.held.push(`${f}: ${n} open`); }

  // The saves: SQLite is the store, saves.json its mirror (saves.ts).
  const { DatabaseSync } = await import("node:sqlite");
  const old = new Map<string, unknown>();
  let db: any = null;
  if (fs.existsSync(dbFile)) {
    db = new DatabaseSync(dbFile);
    for (const r of db.prepare("SELECT wallet, blob FROM saves").all() as { wallet: string; blob: string }[]) {
      try { old.set(r.wallet, JSON.parse(r.blob)); }
      catch { db.close(); throw new Error(`a stored save can't be read (${String(r.wallet).slice(0, 6)}…): nothing was changed`); }
    }
  } else if (fs.existsSync(jsonFile)) {
    for (const [w, b] of Object.entries(JSON.parse(fs.readFileSync(jsonFile, "utf8")))) old.set(w, b);
  }
  const fresh = new Map<string, Record<string, unknown>>();
  for (const [wallet, blob] of old) {
    rep.saves++;
    const f = freshSave(blob, now);
    if (!f) { rep.dropped++; continue; }
    fresh.set(wallet, f);
    rep.kept++;
    if (f.name) rep.names++;
    if (f.credits) { rep.withCredits++; rep.credits += Number(f.credits); }
    if (f.gmUntil) rep.withGold++;
    if (f.mutedUntil) rep.muted++;
    if (f.bannedUntil) rep.banned++;
  }
  rep.files = RESET_FILES.filter((f) => fs.existsSync(path.join(dir, f)));

  if (!opts.apply || rep.held.length) { db?.close(); return rep; }

  fs.mkdirSync(aside, { recursive: true });
  // The old saves, readable, beside the whole-folder copy the deploy script takes.
  fs.writeFileSync(path.join(aside, "saves-before.json"), JSON.stringify(Object.fromEntries(old)));
  if (db) {
    db.exec("BEGIN");
    try {
      db.exec("DELETE FROM saves");
      const put = db.prepare("INSERT INTO saves (wallet, blob, updated) VALUES (?, ?, ?)");
      for (const [w, b] of fresh) put.run(w, JSON.stringify(b), now);
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); db.close(); throw e; }
    try { db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); } catch { /* the next open does it */ }
    db.close();
  }
  fs.writeFileSync(jsonFile + ".tmp", JSON.stringify(Object.fromEntries(fresh)));
  fs.renameSync(jsonFile + ".tmp", jsonFile);
  for (const f of rep.files) fs.renameSync(path.join(dir, f), path.join(aside, f));
  rep.applied = true;
  return rep;
}

/** The report in words. No names and no wallets: counts only. */
export function describe(r: FreshReport): string {
  const lines = [
    `saves: ${r.saves} (${r.kept} keep something, ${r.dropped} dropped entirely)`,
    `kept: ${r.names} names, ${r.credits} Credits on ${r.withCredits} accounts, Gold Membership on ${r.withGold}, ${r.muted} mutes, ${r.banned} bans`,
    `set aside: ${r.files.length ? r.files.join(", ") : "nothing"}`,
  ];
  if (r.held.length) lines.push(`REFUSED: $PLAY or cards are being held for players (${r.held.join("; ")}). They are paid out first.`);
  else lines.push(r.applied ? `DONE. The old saves and boards are in ${r.aside}` : "Nothing was changed (run with --apply to do it).");
  return lines.join("\n");
}

if (process.argv[1] && path.basename(process.argv[1]) === "freshstart.ts") {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(dir)) { console.error("usage: tsx src/freshstart.ts <data folder> [--apply]"); process.exit(2); }
  freshStart(dir, { apply: process.argv.includes("--apply") })
    .then((r) => { console.log(describe(r)); process.exit(r.held.length ? 1 : 0); })
    .catch((e) => { console.error("fresh start failed:", e?.message ?? e); process.exit(1); });
}
