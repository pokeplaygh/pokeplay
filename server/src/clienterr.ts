// Errors on players' own screens (the owner, 2027-01-01: "hear about players' errors"). The page sends
// what went wrong (client errorreport.ts); the same error is kept once, with how often and from how many
// connections it came. No wallet, name or address is kept: anything that looks like one is cut out, and
// the connection is only counted. Kept in client-errors.json; the alert script (deploy/alerts) reads it.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface ClientError { key: string; msg: string; stack: string; where: string; build: string; device: string; count: number; people: number; first: number; last: number }
const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "client-errors.json");
const KEEP = 200, PER_MINUTE = 120, PER_PERSON = 6;
const SALT = crypto.randomBytes(16); // new at every start: a connection can't be worked out from what is kept
let list: Map<string, ClientError> | null = null;
const people = new Map<string, Set<string>>();
let minute = { at: 0, n: 0, by: new Map<string, number>() };
let timer: ReturnType<typeof setTimeout> | null = null;

/** Plain text only, without links' questions, wallet addresses, signatures or emails. */
export function cleanText(v: unknown, max: number): string {
  return (typeof v === "string" ? v.slice(0, 4000) : "")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/(https?:\/\/[^\s?#)]*)[?#][^\s):]*/g, "$1")
    .replace(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi, "[email]")
    .replace(/\b(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}\b/g, "[address]")
    .slice(0, max).trim();
}
function load(): Map<string, ClientError> {
  if (list) return list;
  list = new Map();
  try { for (const e of JSON.parse(fs.readFileSync(FILE(), "utf8"))) if (typeof e?.key === "string") list.set(e.key, e); } catch { /* none yet */ }
  return list;
}
function save() {
  timer = null;
  try { fs.writeFileSync(FILE() + ".tmp", JSON.stringify([...load().values()]), { mode: 0o600 }); fs.renameSync(FILE() + ".tmp", FILE()); }
  catch (e) { console.warn("[client] could not save client-errors.json", (e as Error).message); }
}
/** One report from a page. False: not kept (nothing in it, or too many at once). */
export function recordClientError(b: any, ip: string | undefined, now = Date.now()): boolean {
  const msg = cleanText(b?.msg, 200).replace(/\s+/g, " ");
  if (!msg) return false;
  if (now - minute.at >= 60_000) minute = { at: now, n: 0, by: new Map() };
  const who = crypto.createHash("sha256").update(SALT).update(ip ?? "?").digest("hex").slice(0, 16);
  const mine = minute.by.get(who) ?? 0;
  if (minute.n >= PER_MINUTE || mine >= PER_PERSON) return false;
  minute.n++; minute.by.set(who, mine + 1);
  const stack = cleanText(b?.stack, 900), all = load();
  const key = crypto.createHash("sha256").update(msg.replace(/\d+/g, "#") + "|" + (stack.split("\n").find((l) => /:\d+:\d+/.test(l)) ?? "").trim()).digest("hex").slice(0, 12);
  let e = all.get(key);
  if (!e) {
    if (all.size >= KEEP) { const old = [...all.values()].sort((x, y) => x.last - y.last)[0]; all.delete(old.key); people.delete(old.key); }
    e = { key, msg, stack, where: cleanText(b?.where, 60), build: "", device: "", count: 0, people: 0, first: now, last: now };
    all.set(key, e);
    console.warn(`[client] new error on a player's screen: ${msg}`);
  }
  const seen = people.get(key) ?? new Set<string>();
  if (!seen.has(who) && seen.size < 1000) { seen.add(who); e.people++; people.set(key, seen); }
  e.count++; e.last = now; e.build = cleanText(b?.build, 40); e.device = cleanText(b?.device, 160);
  timer ??= setTimeout(save, 5_000);
  return true;
}
export const clientErrors = (): ClientError[] => [...load().values()].sort((a, b) => b.last - a.last);
/** For tests. */
export function _resetClientErrors() { if (timer) clearTimeout(timer); timer = null; list = null; people.clear(); minute = { at: 0, n: 0, by: new Map() }; }
export const _saveClientErrors = save;
