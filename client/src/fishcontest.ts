// The Fishing Contest on the client (shared fishcontest.ts has the rules; the server keeps the
// standings and rolls every bite). This holds what the server last said, draws the small banner
// shown at the lake, and words what the two NPCs say.
import { CONTEST_RARITY_LABEL, FISH_CONTEST_MAP, FISH_CONTEST_LEVELS, EVENT_PACK_USD, contestSlots, type ContestEntry, type ContestPublic } from "@pn/shared";
import { species as dexSpecies, setContestTableProvider } from "./pokedata";
import { esc } from "./esc";

const NONE: ContestPublic = { until: 0, pool: 0, poolName: "", legend: "", top: [], entrants: 0, prizes: [[], [], []] };
let now: ContestPublic = NONE;
let here = false; // is the player at the lake?
let hud: HTMLElement | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;

export const contestNow = (): ContestPublic => now;
export const contestRunning = (): boolean => now.until > Date.now();
/** What bites at the lake: the running contest's pool, or nothing between contests. */
export const contestTable = () => (contestRunning() ? contestSlots(now.pool) : []);
setContestTableProvider((method) => (method === "fish" ? contestTable().map((s) => ({ ...s, min: FISH_CONTEST_LEVELS[0], max: FISH_CONTEST_LEVELS[1] })) : []) as any);
/** The row in the top-left list of running events (ui.ts updateGlobalHud), while a contest runs. */
export const contestHudEvent = (): { kind: string; map: string; minsLeft: number }[] =>
  contestRunning() ? [{ kind: "fishcontest", map: FISH_CONTEST_MAP, minsLeft: Math.max(1, Math.ceil((now.until - Date.now()) / 60_000)) }] : [];
export const catchText = (e: ContestEntry) => `${e.shiny ? "Shiny " : ""}${e.label} (${CONTEST_RARITY_LABEL[e.rarity] ?? e.rarity}${Math.round(e.odds || 1) > 1 ? `, 1 in ${Math.round(e.odds).toLocaleString("en-US")}` : ""})`;
export const legendName = () => dexSpecies(now.legend)?.name ?? now.legend;
export const timeLeft = (): string => {
  const s = Math.max(0, Math.round((now.until - Date.now()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const prizeText = (p: { item: string; qty: number }[]) => p.map((x) => (x.qty > 1 ? `${x.qty}x ${x.item}` : x.item)).join(", ");
/** What the winner gets: the pack, and any extra items an admin added. */
export function prizesLine(): string {
  const extra = now.prizes?.[0]?.length ? ` and ${prizeText(now.prizes[0])}` : "";
  return `a $${EVENT_PACK_USD} Collector Crypt pack${extra}`;
}

/** The server's word (on join, and whenever the contest or its standings change). */
export function setContest(m: unknown) {
  const v = (m && typeof m === "object" ? m : {}) as Partial<ContestPublic>;
  now = {
    until: Number(v.until) || 0, pool: Number(v.pool) || 0, poolName: String(v.poolName ?? ""), legend: String(v.legend ?? ""),
    top: Array.isArray(v.top) ? v.top : [], entrants: Number(v.entrants) || 0,
    prizes: Array.isArray(v.prizes) ? v.prizes : [[], [], []], ...(v.last ? { last: v.last } : {}),
  };
  draw();
}
/** WorldScene says which map the player is on: the banner shows only at the lake. */
export function contestMap(mapName: string) {
  here = mapName === FISH_CONTEST_MAP;
  draw();
}

function draw() {
  const show = here && contestRunning();
  if (!show) {
    hud?.remove(); hud = null;
    if (ticker) { clearInterval(ticker); ticker = null; }
    return;
  }
  if (!hud) {
    hud = document.createElement("div");
    hud.className = "pn-fishc-hud";
    document.body.appendChild(hud);
  }
  const lead = now.top[0];
  hud.innerHTML = `<b>🎣 Fishing Contest</b><span class="pn-fishc-time">${timeLeft()}</span><span>${lead ? `Leader: <b>${esc(lead.name)}</b> · ${esc(catchText(lead))}` : "No catches yet"}</span>`;
  ticker ??= setInterval(draw, 1000);
}
