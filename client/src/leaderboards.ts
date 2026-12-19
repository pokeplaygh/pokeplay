// The in-game Leaderboards window (2026-12-09): the website's boards (server boards.ts,
// GET /leaderboard?board=…), drawn on the original's "Battle Rankings" art like the Battle Queue's
// leaderboard (pvp.ts). The art's title and column heads are painted over with each board's own.
// Opened from the Social window's "Leaderboards" tab and with /leaderboard.
import { player } from "./state";

type Board = "caught" | "progress" | "fishing" | "mining" | "tower";
interface Row { name: string; score: number; badges?: number; e4?: number; level?: number; xp?: number; streak?: number }
interface Data { board: Board; total: number; badgeTotal?: number; e4Total?: number; players: Row[] }

const BOARDS: [Board, string, string][] = [
  ["caught", "Caught", "🎯"], ["progress", "Progress", "🏅"], ["fishing", "Fishing", "🎣"], ["mining", "Mining", "⛏️"], ["tower", "Tower", "🗼"],
];
const PER_PAGE = 20, ROW_TOP = 62, ROW_H = 25.95;
const COLS: [number, number][] = [[8, 61], [70, 99], [170, 81], [252, 108], [361, 107]]; // the art's columns: left, width
const API = location.hostname === "localhost" ? "http://localhost:2568" : "";

let wrap: HTMLDivElement | null = null;
let board: Board = "caught";
let page = 0;
let data: Data | null = null;
let failed = false;

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const num = (n: number | undefined) => (n ?? 0).toLocaleString("en-US");

/** Each board's three columns after Rank and Name. */
function columns(d: Data): { head: string[]; cells: (r: Row) => string[] } {
  switch (d.board) {
    case "progress": return { head: ["Milestones", "Badges", "Elite Four"], cells: (r) => [`${r.score}/${d.total}`, `${r.badges ?? 0}/${d.badgeTotal ?? "?"}`, `${r.e4 ?? 0}/${d.e4Total ?? "?"}`] };
    case "fishing":
    case "mining": return { head: ["Level", "EXP", ""], cells: (r) => [String(r.level ?? r.score), num(r.xp), ""] };
    case "tower": return { head: ["Best Streak", "", ""], cells: (r) => [String(r.streak ?? r.score), "", ""] };
    default: return { head: ["Caught", "Pokédex", ""], cells: (r) => [String(r.score), `${Math.round((r.score / Math.max(1, d.total)) * 100)}%`, ""] };
  }
}

/** What each board last answered: switching shows it at once, and it is refreshed behind. */
const cache = new Map<Board, { at: number; data: Data }>();
const asking = new Map<Board, Promise<Data | null>>();
/** The window fades in once, when it opens: not again on every redraw. */
let opened = false;
function fetchBoard(b: Board): Promise<Data | null> {
  const going = asking.get(b);
  if (going) return going;
  const p = fetch(`${API}/leaderboard?board=${b}`).then((r) => r.json() as Promise<Data>)
    .then((d) => { cache.set(b, { at: Date.now(), data: d }); return d; }, () => null)
    .finally(() => asking.delete(b));
  asking.set(b, p);
  return p;
}
async function load(b: Board) {
  const hit = cache.get(b);
  board = b; page = 0; failed = false; data = hit?.data ?? null;
  draw();
  if (hit && Date.now() - hit.at < 15_000) return;
  const d = await fetchBoard(b);
  if (board !== b || !wrap) return;
  if (d) { if (JSON.stringify(d) !== JSON.stringify(data)) { data = d; draw(); } }
  else if (!data) { failed = true; draw(); }
}

function draw() {
  if (!wrap) return;
  const rows = data?.players ?? [];
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  page = Math.min(page, pages - 1);
  const me = player.name?.toLowerCase();
  const cols = data ? columns(data) : { head: ["", "", ""], cells: () => ["", "", ""] };
  const cell = (i: number, text: string, cls = "") => `<div class="pn-bq-cell ${cls}" style="left:${COLS[i][0]}px;width:${COLS[i][1]}px">${text}</div>`;
  const lines = rows.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE).map((r, k) => {
    const rank = page * PER_PAGE + k + 1;
    const c = cols.cells(r);
    return `<div class="pn-bq-line${rank <= 3 ? ` pn-bq-top${rank}` : ""}${me && r.name.toLowerCase() === me ? " pn-bq-me" : ""}" style="top:${(ROW_TOP + k * ROW_H).toFixed(1)}px">
        ${cell(0, rank <= 3 ? ["🥇", "🥈", "🥉"][rank - 1] : String(rank))}${cell(1, esc(r.name), "pn-bq-name")}${cell(2, c[0])}${cell(3, c[1])}${cell(4, c[2])}
      </div>`;
  }).join("");
  const mine = me ? rows.findIndex((r) => r.name.toLowerCase() === me) : -1;
  const empty = failed ? `<div class="pn-bq-empty">The leaderboards could not be loaded.<br><small>Try again in a moment.</small></div>`
    : !data ? `<div class="pn-bq-empty"><span class="pn-bq-spin pn-bq-spin-big"></span></div>`
    : rows.length ? "" : `<div class="pn-bq-empty">Nobody is on this board yet.<br><small>Be the first!</small></div>`;
  const scale = Math.min(1, (window.innerHeight - 24) / 637, (window.innerWidth - 16) / 477);
  const still = opened ? " pn-lb-still" : "";
  opened = true;
  wrap.innerHTML = `<div class="pn-bq-board pn-lb${still}" style="transform:translate(-50%,-50%) scale(${scale.toFixed(3)})">
      <div class="pn-lb-tabs">${BOARDS.map(([id, name, icon]) => `<button class="pn-lb-tab${id === board ? " on" : ""}" data-board="${id}">${icon} ${name}</button>`).join("")}</div>
      <button class="pn-bq-hit" style="left:446px;top:0;width:30px;height:30px" data-x title="Close"></button>
      <div class="pn-lb-head">${["Rank", "Name", ...cols.head].map((h, i) => `<span style="left:${COLS[i][0]}px;width:${COLS[i][1]}px">${h}</span>`).join("")}</div>
      ${lines}${empty}
      <button class="pn-bq-hit" style="left:9px;top:590px;width:90px;height:30px" data-pg="first" title="First Page"${page === 0 ? " disabled" : ""}></button>
      <button class="pn-bq-hit" style="left:102px;top:590px;width:29px;height:30px" data-pg="prev" title="Previous"${page === 0 ? " disabled" : ""}></button>
      <div class="pn-bq-pages">${page + 1} / ${pages}${mine >= 0 ? `<br><small>You are rank ${mine + 1}</small>` : ""}</div>
      <button class="pn-bq-hit" style="left:344px;top:590px;width:29px;height:30px" data-pg="next" title="Next"${page >= pages - 1 ? " disabled" : ""}></button>
      <button class="pn-bq-hit" style="left:375px;top:590px;width:90px;height:30px" data-pg="last" title="Last Page"${page >= pages - 1 ? " disabled" : ""}></button>
    </div>`;
  wrap.querySelector<HTMLElement>("[data-x]")!.onclick = () => closeLeaderboards();
  wrap.querySelectorAll<HTMLElement>("[data-board]").forEach((b) => (b.onclick = () => void load(b.dataset.board as Board)));
  wrap.querySelectorAll<HTMLButtonElement>("[data-pg]").forEach((b) => (b.onclick = () => {
    const to = b.dataset.pg;
    page = to === "first" ? 0 : to === "last" ? pages - 1 : to === "prev" ? page - 1 : page + 1;
    draw();
  }));
}

export function closeLeaderboards() { wrap?.remove(); wrap = null; opened = false; }

/** Open (or close) the Leaderboards window, on `which` board. */
export function showLeaderboards(which?: string) {
  if (wrap && !which) return closeLeaderboards();
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.className = "pn-bq-boardwrap";
    wrap.style.zIndex = "46";
    document.body.appendChild(wrap);
  }
  const b = BOARDS.find(([id, name]) => id === which?.toLowerCase() || name.toLowerCase() === which?.toLowerCase())?.[0];
  void load(b ?? board);
  for (const [id] of BOARDS) if (id !== (b ?? board)) void fetchBoard(id); // the others, ready for when their tab is pressed
}
