// World events that must OUTLIVE a restart: Swarms, Gold Rushes, the seasonal event, the Drop and
// World Blessings (and who gave them), Honey and Shiny Lures. They live in Colyseus presence, which
// on this server is LocalPresence: plain memory, so every deploy used to wipe them and an admin had
// to start them again (owner, 2026-12-14). The Altars and the x2 events already live in world.json.
//
// The presence keys are copied to <PP_DATA_DIR>/events.json whenever they change (checked every
// couple of seconds), and read back at start-up before any room exists, so rooms seed from them as
// usual. Anything whose end time has passed is dropped on the way back in.
import fs from "node:fs";
import path from "node:path";

const HASHES = ["event:swarm", "event:goldrush", "blessing", "blessing:by", "boost:honey", "boost:lure"] as const;
const STRINGS = ["event:season"] as const;
export interface EventSnapshot { hashes: Record<string, Record<string, string>>; strings: Record<string, string> }

const fileOf = (dir = process.env.PP_DATA_DIR || process.cwd()) => path.join(dir, "events.json");

/** When a stored value ends: a bare number, or JSON with `until`. 0 = no end time (keep it). */
export function endOf(value: string): number {
  const n = Number(value);
  if (Number.isFinite(n) && String(value).trim() !== "") return n;
  try { const o = JSON.parse(value); return Number(o?.until) || 0; } catch { return 0; }
}

/** Drop what has ended. `blessing:by` (who gave a blessing) follows its blessing. */
export function liveOnly(s: EventSnapshot, now = Date.now()): EventSnapshot {
  const hashes: EventSnapshot["hashes"] = {};
  for (const k of HASHES) {
    const h = s.hashes?.[k];
    if (!h || typeof h !== "object" || k === "blessing:by") continue;
    const kept = Object.fromEntries(Object.entries(h).filter(([, v]) => typeof v === "string" && (endOf(v) === 0 || endOf(v) > now)));
    if (Object.keys(kept).length) hashes[k] = kept;
  }
  const by = s.hashes?.["blessing:by"];
  if (by && hashes.blessing) {
    const kept = Object.fromEntries(Object.entries(by).filter(([k, v]) => typeof v === "string" && k in hashes.blessing!));
    if (Object.keys(kept).length) hashes["blessing:by"] = kept;
  }
  const strings: EventSnapshot["strings"] = {};
  for (const k of STRINGS) {
    const v = s.strings?.[k];
    if (typeof v === "string" && (endOf(v) === 0 || endOf(v) > now)) strings[k] = v;
  }
  return { hashes, strings };
}

async function snapshot(presence: any): Promise<EventSnapshot> {
  const hashes: EventSnapshot["hashes"] = {};
  for (const k of HASHES) { const h = await presence.hgetall(k); if (h && Object.keys(h).length) hashes[k] = { ...h }; }
  const strings: EventSnapshot["strings"] = {};
  for (const k of STRINGS) { const v = await presence.get(k); if (typeof v === "string" && v) strings[k] = v; }
  return { hashes, strings };
}

/** Put the saved events back into presence. Returns what was restored (to re-arm the end timers). */
export async function restoreEvents(presence: any, now = Date.now(), file = fileOf()): Promise<EventSnapshot> {
  let raw: EventSnapshot;
  try { raw = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { hashes: {}, strings: {} }; }
  const s = liveOnly(raw, now);
  for (const [k, h] of Object.entries(s.hashes)) for (const [f, v] of Object.entries(h)) await presence.hset(k, f, v);
  for (const [k, v] of Object.entries(s.strings)) await presence.set(k, v);
  const n = Object.values(s.hashes).reduce((a, h) => a + Object.keys(h).length, 0) + Object.keys(s.strings).length;
  if (n) console.log(`[events] restored after restart: ${[...Object.entries(s.hashes).map(([k, h]) => `${k} ${Object.keys(h).join(", ")}`), ...Object.keys(s.strings)].join(" · ")}`);
  return s;
}

/** Keep events.json in step with presence (written only when something changed). */
export function keepEvents(presence: any, everyMs = 2000, file = fileOf()): () => void {
  let last = "";
  try { last = fs.readFileSync(file, "utf8"); } catch { /* none yet */ }
  const tick = async () => {
    try {
      const text = JSON.stringify(await snapshot(presence));
      if (text === last) return;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + ".tmp", text);
      fs.renameSync(file + ".tmp", file); // atomic, like world.json
      last = text;
    } catch (e: any) { console.warn("[events] could not save events.json:", e?.message); }
  };
  const t = setInterval(() => void tick(), everyMs);
  (t as any).unref?.();
  return () => clearInterval(t);
}
