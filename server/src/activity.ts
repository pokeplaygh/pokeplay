// Chat and trade logs per trainer, for the Dev Panel (owner, 2026-12-09). Every chat line a
// trainer sends (any channel, whispers too) and every trade they settle is kept for SEVEN DAYS,
// then deleted. Stored in activity.db (SQLite) in the data folder, apart from the saves; falls back
// to memory when SQLite is not available (tests, old Node).
import fs from "node:fs";
import path from "node:path";

let DatabaseSync: (new (p: string) => any) | null = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* memory only */ }

export const KEEP_MS = 7 * 86_400_000;
export type ActKind = "chat" | "dm" | "trade";
export interface ActRow { at: number; kind: ActKind; channel: string; other: string; text: string; gave?: string; got?: string; out?: boolean }
interface Stored { at: number; wallet: string; kind: ActKind; channel: string; other: string; otherWallet: string; text: string }

let db: any = null;
let ins: any = null;
const mem: Stored[] = [];
let opened = false;

/** Open activity.db in the data folder (once). Without a call everything stays in memory. */
export function keepActivity(dir = process.env.PP_DATA_DIR || process.cwd()) {
  if (opened) return;
  opened = true;
  if (!DatabaseSync) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    db = new DatabaseSync(path.join(dir, "activity.db"));
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    db.exec(`CREATE TABLE IF NOT EXISTS act (at INTEGER NOT NULL, wallet TEXT NOT NULL, kind TEXT NOT NULL, channel TEXT NOT NULL,
      other TEXT NOT NULL, other_wallet TEXT NOT NULL, text TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS act_w ON act (wallet, at); CREATE INDEX IF NOT EXISTS act_o ON act (other_wallet, at); CREATE INDEX IF NOT EXISTS act_at ON act (at);`);
    ins = db.prepare("INSERT INTO act (at, wallet, kind, channel, other, other_wallet, text) VALUES (?, ?, ?, ?, ?, ?, ?)");
    prune();
    const t = setInterval(prune, 3_600_000); (t as any).unref?.();
  } catch (e: any) {
    console.warn("[activity] SQLite unavailable, keeping logs in memory:", e?.message);
    db = null; ins = null;
  }
}

/** Delete everything older than seven days. */
export function prune(now = Date.now()) {
  const cut = now - KEEP_MS;
  if (db) { try { db.prepare("DELETE FROM act WHERE at < ?").run(cut); } catch { /* next hour */ } }
  let i = 0; while (i < mem.length && mem[i].at < cut) i++;
  if (i) mem.splice(0, i);
}

function put(r: Stored) {
  if (ins) { try { ins.run(r.at, r.wallet, r.kind, r.channel, r.other, r.otherWallet, r.text); return; } catch { /* fall through */ } }
  mem.push(r);
  if (mem.length > 200_000) mem.splice(0, mem.length - 200_000);
}

/** A chat line in a channel (english, trade, local, nonenglish, clan). */
export function logChat(wallet: string | undefined, channel: string, text: string, at = Date.now()) {
  if (wallet) put({ at, wallet, kind: "chat", channel, other: "", otherWallet: "", text });
}
/** A whisper: kept once, found from both sides. */
export function logDm(from: string | undefined, toName: string, toWallet: string | undefined, fromName: string, text: string, at = Date.now()) {
  if (from) put({ at, wallet: from, kind: "dm", channel: "whisper", other: `${fromName}\u0000${toName}`, otherWallet: toWallet ?? "", text });
}
/** A settled trade, kept once and found from both sides. */
export function logTrade(a: { wallet: string; name: string; gave: string }, b: { wallet: string; name: string; gave: string }, at = Date.now()) {
  put({ at, wallet: a.wallet, kind: "trade", channel: "trade", other: `${a.name}\u0000${b.name}`, otherWallet: b.wallet, text: JSON.stringify({ a: a.gave, b: b.gave }) });
}

/** A trainer's chat (with whispers both ways) or trades, newest first, as they saw them. */
export function activityOf(wallet: string, what: "chat" | "trade", limit = 1500, now = Date.now()): ActRow[] {
  const cut = now - KEEP_MS;
  const kinds = what === "trade" ? ["trade"] : ["chat", "dm"];
  let rows: Stored[];
  if (db) {
    try {
      rows = db.prepare(`SELECT at, wallet, kind, channel, other, other_wallet AS otherWallet, text FROM act
        WHERE (wallet = ? OR other_wallet = ?) AND at >= ? AND kind IN (${kinds.map(() => "?").join(",")}) ORDER BY at DESC LIMIT ?`)
        .all(wallet, wallet, cut, ...kinds, limit) as Stored[];
    } catch { rows = []; }
  } else {
    rows = mem.filter((r) => r.at >= cut && kinds.includes(r.kind) && (r.wallet === wallet || r.otherWallet === wallet)).reverse().slice(0, limit);
  }
  return rows.map((r) => {
    const mine = r.wallet === wallet;
    if (r.kind === "chat") return { at: r.at, kind: r.kind, channel: r.channel, other: "", text: r.text };
    const [aName, bName] = r.other.split("\u0000");
    if (r.kind === "dm") return { at: r.at, kind: r.kind, channel: "whisper", other: mine ? bName : aName, text: r.text, out: mine };
    let t: { a?: string; b?: string } = {};
    try { t = JSON.parse(r.text); } catch { /* keep empty */ }
    return { at: r.at, kind: r.kind, channel: "trade", other: mine ? bName : aName, text: "", gave: (mine ? t.a : t.b) ?? "", got: (mine ? t.b : t.a) ?? "" };
  });
}
export function resetActivity() { mem.length = 0; }
