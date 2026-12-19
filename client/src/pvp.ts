// The Battle Queue window (rules and sources in shared pvp.ts).
//
// The dock's Battle Queue button opens it. Searching does not hold the player in place: the
// window can be closed and a small bar keeps saying the search is on, as the original did
// ("Searching for a match... N in queue"). When the server finds a match it tells WorldScene,
// which opens the battle. After a Ranked or Random match the server says what it was worth; that is shown
// (and the PvP Tokens mirrored into the bag) once the battle screen has closed.
//
// Tournaments (shared tournament.ts) are signed up for here too: the top of the window says which
// one is next, and when. Its matches arrive like any other found match.
import type { Room } from "@colyseus/sdk";
import { PVP_MODE_NAME, PVP_TOKEN, TOUR_FORMATS, TOUR_NAME, type PvpMode, type PvpRatedMode, type TourView } from "@pn/shared";
import { showToast } from "./ui";
import { queueClanMates } from "./settings";
import { addItem, player } from "./state";
import { addSystemLine } from "./chat";
import { showRules, bindRules } from "./rules";

interface Standing { rating: number; played: number; wins: number; losses: number; weekPlayed: number; weekNeed: number; placement: number; tier: string; rank?: number | null }
interface Me extends Standing { random?: Standing } // Ranked's standing, with Random's beside it
interface Result extends Me { mode: PvpMode; delta: number; tokens: number }
interface Row { rank: number; name: string; rating: number; tier: string; wins: number; losses: number }

let room: Room | undefined;
let queued: PvpMode | null = null;
let size = 0;
let win: HTMLDivElement | null = null;
let bar: HTMLDivElement | null = null;
let me: Me | null = null;
let boardRows: Row[] | null = null; // the leaderboard, while its window is open
let boardMode: PvpRatedMode = "ranked";
const standingOf = (mode: PvpRatedMode): Standing | null => (mode === "random" ? me?.random ?? null : me);
let matchOpen = false;
let held: (() => void)[] = []; // what a match was worth, kept until its battle screen has closed
const afterMatch = (fn: () => void) => { if (matchOpen) held.push(fn); else fn(); };
let tourState: TourView | null = null;
let tourAt = 0; // when `tourState` arrived, by this PC's clock (only ever used for time elapsed since)
let ticker: ReturnType<typeof setInterval> | null = null;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
// The original's badges, from the recovered client: a big one for every step (Bronze 1-3, Silver 1-3,
// Gold 1-3: the ribbons count the step), Master and Unranked; and a small one per family for rows.
// ?v=: a browser that once cached a bad answer for these (index.html served as the image while the
// file was missing during a deploy, kept for a week) fetches them fresh. Bump it if they break again;
// the web server no longer caches a missing image (Caddyfile @artmissing, 2026-12-18).
const BADGE_V = "?v=2";
const tierImg = (tier: string) => `/ui/pvp/tier_${/^(Bronze|Silver|Gold) [123]$|^Master$/.test(tier) ? tier.replace(" ", "_") : "Unranked"}.png${BADGE_V}`;
const smallBadge = (tier: string) => { const f = tier.split(" ")[0]; return (f === "Unranked" ? "/ui/pvp/Unranked.png" : `/ui/pvp/Small_${f}.png`) + BADGE_V; };
let helpOpen = false;

/** Listen to this room's queue messages. `found` opens the battle. */
export function bindPvp(r: Room | undefined, found: (m: { mode: PvpMode | "tournament"; opponent: string; level?: number }) => void) {
  if (!r || r === room) return;
  room = r;
  queued = null;
  r.onMessage("pvp:queue", (m: { mode: PvpMode | null; size: number }) => { queued = m?.mode ?? null; size = m?.size | 0; paint(); });
  r.onMessage("pvp:found", (m: { mode: PvpMode | "tournament"; opponent: string; level?: number }) => { queued = null; closeWindow(); closeBoard(); paint(); found(m); });
  r.onMessage("pvp:error", (m: { error: string }) => { showToast(String(m?.error ?? "The Battle Queue is unavailable."), 2800); });
  r.onMessage("pvp:me", (m: Me) => { me = m; paint(); });
  r.onMessage("pvp:board", (m: { mode?: PvpRatedMode; rows: Row[]; me: Me }) => { if (!boardRows || (m?.mode ?? "ranked") !== boardMode) return; boardRows = m?.rows ?? []; if (m?.me) me = m.me; paint(); });
  r.onMessage("pvp:result", (m: Result) => { me = m; afterMatch(() => showResult(m)); });
  // Tournaments: what the window shows, what the organiser says, and what was won.
  bindRules(r);
  r.onMessage("tour:state", (m: TourView) => { tourState = m; tourAt = Date.now(); paint(); });
  r.onMessage("tour:note", (m: { text: string }) => { afterMatch(() => addSystemLine([{ t: String(m?.text ?? ""), c: "gold" }], "system")); });
  r.onMessage("tour:grant", (m: { items: { item: string; qty: number }[]; text: string }) => {
    afterMatch(() => {
      for (const it of m?.items ?? []) if (it.qty > 0) addItem(it.item, it.qty);
      addSystemLine([{ t: String(m?.text ?? ""), c: "gold" }], "system");
    });
    r.send("tour:me", {});
  });
  r.onMessage("tour:flag", (m: { flag: string }) => { if (m?.flag) player.flags.add(m.flag); });
  r.send("tour:me", {});
  r.onMessage("pvp:paid", (m: { tokens: number; rank: number }) => {
    if (!(m?.tokens > 0)) return;
    addItem(PVP_TOKEN, m.tokens);
    addSystemLine([{ t: `Daily Ranked reward: you are rank ${m.rank} and received ${m.tokens} PvP Tokens!`, c: "gold" }], "system");
  });
  paint();
}

export const pvpQueued = (): PvpMode | null => queued;
/** Step out of the queue (another battle is starting, or the player cancelled). */
export function leavePvpQueue() { if (queued) room?.send("pvp:leave", {}); }

/** WorldScene says when a match's battle screen opens and closes. */
export function setPvpMatchOpen(open: boolean) {
  matchOpen = open;
  if (!open) { const run = held; held = []; for (const fn of run) fn(); }
}

function showResult(r: Result) {
  if (r.mode === "casual") return;
  const s: Standing = (r.mode === "random" ? r.random : r) ?? r;
  const placing = s.played < s.placement;
  const where = placing ? `${s.played} of ${s.placement} placement matches played` : s.tier;
  const moved = r.delta > 0 ? `+${r.delta}` : String(r.delta);
  addSystemLine([{ t: `${PVP_MODE_NAME[r.mode]}: ${moved} rating. You are at ${s.rating} (${where}).`, c: r.delta > 0 ? "green" : r.delta < 0 ? "red" : "gray" }], "system");
  if (r.tokens > 0) {
    addItem(PVP_TOKEN, r.tokens);
    addSystemLine([{ t: `You received ${r.tokens} PvP Token${r.tokens === 1 ? "" : "s"}! Spend them at the PvP Prize Exchanger in Vermilion City.`, c: "gold" }], "system");
  }
}

const searching = () => `Searching for a ${PVP_MODE_NAME[queued!].toLowerCase()} match… ${size} in queue`;

function closeWindow() { win?.remove(); win = null; if (ticker) { clearInterval(ticker); ticker = null; } }

// --- tournaments -----------------------------------------------------------------------------
const two = (n: number) => String(n).padStart(2, "0");
function inTime(ms: number): string {
  const m = Math.max(0, Math.ceil(ms / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m > 1 ? `${m} minutes` : ms > 0 ? "under a minute" : "a moment";
}
/** One line saying which tournament is next, or how the one going on stands. */
export function tournamentLine(): string {
  const t = tourState;
  if (!t) return "No tournament information yet.";
  const d = new Date(t.start);
  const when = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
  if (t.phase === "running") return `The ${t.name} Tournament is being played: ${t.round ? `round ${t.round}, ` : ""}${t.entrants} players left.`;
  return `The ${t.name} Tournament starts at ${when}, in ${inTime(t.start - (typeof t.now === "number" ? t.now + (Date.now() - tourAt) : Date.now()))}.${t.phase === "signup" ? ` Sign-up is open (${t.entrants} so far).` : " Sign-up opens 30 minutes before."}`;
}
/** /tournament: ask afresh, and say what is known. */
export function tournamentInfo(): string { room?.send("tour:me", {}); return tourState ? `${tournamentLine()} Type /tourrules for the rules and prizes.` : "Asking about the next tournament…"; }
/** The format the window shows (for the /rules window's first tab). */
export const tourFormatNow = () => tourState?.format;
/** An admin's /opentournament <format> <minutes>. */
export function openTournamentCmd(format: string, minutes: number): string {
  if (!room) return "Not connected.";
  if (!format) return `Usage: /opentournament <${TOUR_FORMATS.join(" | ")}> [minutes]. (${TOUR_FORMATS.map((f) => TOUR_NAME[f]).join(", ")})`;
  room.send("tour:open", { format, minutes });
  return "Asking for a tournament…";
}

function tourHtml(): string {
  const t = tourState;
  if (!t) return "";
  const button = t.phase !== "signup" ? ""
    : t.entered ? `<button class="pn-bq-btn pn-bq-small" data-tour="leave">Withdraw</button>`
    : `<button class="pn-bq-btn pn-bq-small" data-tour="join">Sign up</button>`;
  const mine = t.phase === "signup" ? (t.entered ? "You are signed up. Be online, and out of any other battle, when it starts." : "")
    : t.phase === "running" ? (t.entered ? "You are still in it. Your next match opens by itself." : "") : "";
  return `<div class="pn-bq-tour">
       <span class="pn-bq-trophy">🏆</span>
       <div style="flex:1"><b>${esc(t.name)} Tournament</b> <small>· Lv${t.level}</small><br>
         <small>${esc(tournamentLine())}</small>${mine ? `<br><small class="pn-bq-gold">${mine}</small>` : ""}</div>
       <button class="pn-bq-btn pn-bq-small pn-bq-ghost" data-rules title="Rules, bans and prizes">📜 Rules</button>
       ${button}
     </div>`;
}

function paint() {
  // the bar: only while searching with the window shut
  if (queued && !win) {
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "pn-bq-bar";
      bar.className = "pn-bq-bar";
      document.body.appendChild(bar);
    }
    bar.innerHTML = `<span class="pn-bq-spin"></span><span data-open style="cursor:pointer">${searching()}</span><button class="pn-bq-btn pn-bq-small" data-cancel>Cancel</button>`;
    bar.querySelector<HTMLElement>("[data-open]")!.onclick = () => showBattleQueue();
    bar.querySelector<HTMLElement>("[data-cancel]")!.onclick = () => leavePvpQueue();
  } else { bar?.remove(); bar = null; }
  if (win) drawWindow();
  if (boardWin) drawBoard();
}

// --- the main window: the original's layout ---------------------------------------------------
// Two columns, Ranked and Random: the big tier badge, "<Mode> Rating", "Weekly Battles", then the
// "<Mode> Match" and "Leaderboard" buttons. Under them "Exit", which becomes
// "Searching for Match… N in queue" and "Cancel Search" while a search is on.
function column(mode: PvpRatedMode): string {
  const st = standingOf(mode);
  const name = PVP_MODE_NAME[mode];
  const tier = st?.tier ?? "Unranked";
  const placing = !!st && st.played < st.placement;
  const caption = !st ? "&nbsp;" : placing ? `Placement ${st.played} / ${st.placement}` : `${esc(tier)}${st.rank ? ` · #${st.rank}` : ""}`;
  const week = st ? `${Math.min(st.weekPlayed, st.weekNeed)} / ${st.weekNeed}` : "…";
  const weekDone = !!st && st.weekPlayed >= st.weekNeed;
  return `<div class="pn-bq-col">
      <div class="pn-bq-mode">${name}</div>
      <div class="pn-bq-badgebox"><img class="pn-bq-badge" src="${tierImg(tier)}" alt="${esc(tier)}" title="${esc(tier)}" draggable="false"/></div>
      <div class="pn-bq-tier">${caption}</div>
      <div class="pn-bq-stat"><span>${name} Rating:</span><b>${st ? st.rating : "…"}</b></div>
      <div class="pn-bq-stat"><span>Weekly Battles:</span><b class="${weekDone ? "pn-bq-ok" : ""}">${week}</b></div>
      ${st ? `<div class="pn-bq-wl">${st.wins} won · ${st.losses} lost</div>` : ""}
      <button class="pn-bq-btn" data-join="${mode}"${queued ? " disabled" : ""}>${name} Match</button>
      <button class="pn-bq-btn" data-board="${mode}">Leaderboard</button>
    </div>`;
}

function drawWindow() {
  if (!win) return;
  const foot = queued
    ? `<div class="pn-bq-search">
         <span class="pn-bq-spin pn-bq-spin-big"></span>
         <div>Searching for a ${PVP_MODE_NAME[queued]} Match…<br><b>${size}</b> in queue</div>
         <button class="pn-bq-btn" data-cancel>Cancel Search</button>
       </div>`
    : `<div class="pn-bq-foot">
         <button class="pn-bq-btn pn-bq-wide" data-close>Exit</button>
       </div>`;
  win.innerHTML = `<div class="pn-window pn-bq-win">
      <div class="pn-titlebar"><span class="pn-title">Battle Queue</span><button class="pn-bq-help" data-help title="How it works">?</button><button class="pn-close" data-close></button></div>
      <div class="pn-content pn-bq-body">
        ${tourHtml()}
        <div class="pn-bq-cols">${column("ranked")}${column("random")}</div>
        ${foot}
        ${helpOpen ? `<div class="pn-bq-rules">
          <b>Ranked</b>: your own team of six, Over Used rules (you are told what is not allowed when you join).
          <b>Random</b>: a team is handed to you.<br>
          Your own Pokémon fight at Lv100 at full health, and are unchanged afterwards. One of each species and
          held item; 60 seconds a turn. Ranked and Random pay PvP Tokens, spent at the PvP Prize Exchanger in
          Vermilion City. Play ${me?.weekNeed ?? 15} Ranked and ${me?.random?.weekNeed ?? 5} Random battles a week or that rating falls.
        </div>` : ""}
      </div>
    </div>`;
  win.querySelectorAll<HTMLElement>("[data-close]").forEach((b) => (b.onclick = () => { closeWindow(); paint(); }));
  win.querySelector<HTMLElement>("[data-help]")!.onclick = () => { helpOpen = !helpOpen; drawWindow(); };
  win.querySelectorAll<HTMLElement>("[data-join]").forEach((b) => (b.onclick = () => {
    if (!room) return showToast("Not connected.", 1800);
    room.send("pvp:join", { mode: b.dataset.join, clanMates: queueClanMates() });
  }));
  win.querySelectorAll<HTMLElement>("[data-cancel]").forEach((b) => (b.onclick = () => leavePvpQueue()));
  win.querySelector<HTMLElement>("[data-rules]")?.addEventListener("click", () => showRules(tourState?.format));
  win.querySelectorAll<HTMLElement>("[data-tour]").forEach((b) => (b.onclick = () => room?.send(b.dataset.tour === "leave" ? "tour:leave" : "tour:join", {})));
  win.querySelectorAll<HTMLElement>("[data-board]").forEach((b) => (b.onclick = () => openBoard(b.dataset.board === "random" ? "random" : "ranked")));
}

// --- the leaderboard: the original's "Battle Rankings" window, drawn on its own background ------
// BG_Leaderboard.png (477×637) has the title, the column heads, 20 row stripes and the four page
// buttons painted in; the rows and the click areas are laid over it at the art's own positions.
const PER_PAGE = 20;
const ROW_TOP = 62, ROW_H = 25.95;
const COLS: [number, number][] = [[8, 61], [70, 99], [170, 81], [252, 108], [361, 107]]; // left, width
let boardWin: HTMLDivElement | null = null;
let page = 0;

function openBoard(mode: PvpRatedMode) {
  boardMode = mode; boardRows = []; page = 0;
  if (!boardWin) {
    boardWin = document.createElement("div");
    boardWin.className = "pn-bq-boardwrap";
    document.body.appendChild(boardWin);
  }
  room?.send("pvp:board", { mode });
  drawBoard();
}
function closeBoard() { boardWin?.remove(); boardWin = null; boardRows = null; }

function drawBoard() {
  if (!boardWin) return;
  const rows = boardRows ?? [];
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  page = Math.min(page, pages - 1);
  const myName = player.name?.toLowerCase();
  const cell = (i: number, text: string, cls = "") => `<div class="pn-bq-cell ${cls}" style="left:${COLS[i][0]}px;width:${COLS[i][1]}px">${text}</div>`;
  const shown = rows.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE);
  const lines = shown.map((r, k) => {
    const top = r.rank <= 3 ? ` pn-bq-top${r.rank}` : "";
    const mine = myName && r.name.toLowerCase() === myName ? " pn-bq-me" : "";
    return `<div class="pn-bq-line${top}${mine}" style="top:${(ROW_TOP + k * ROW_H).toFixed(1)}px">
        ${cell(0, String(r.rank))}${cell(1, `<img src="${smallBadge(r.tier)}" alt="" onerror="this.style.visibility='hidden'"/>${esc(r.name)}`, "pn-bq-name")}${cell(2, String(r.rating))}${cell(3, String(r.wins))}${cell(4, String(r.losses))}
      </div>`;
  }).join("");
  const st = standingOf(boardMode);
  const mine = st && st.rank ? `You are rank ${st.rank}` : st ? `Placement ${Math.min(st.played, st.placement)} / ${st.placement}` : "";
  const empty = rows.length ? "" : `<div class="pn-bq-empty">Nobody has finished their<br>placement matches yet.<br><small>Be the first!</small></div>`;
  // Shrink to fit a short screen; the art is pixel-exact at full size.
  const scale = Math.min(1, (window.innerHeight - 24) / 637, (window.innerWidth - 16) / 477);
  const still = boardWin.dataset.drawn ? " pn-lb-still" : ""; // it fades in once, not on every redraw
  boardWin.dataset.drawn = "1";
  boardWin.innerHTML = `<div class="pn-bq-board${still}" style="transform:translate(-50%,-50%) scale(${scale.toFixed(3)})">
      <div class="pn-bq-boardtitle">${PVP_MODE_NAME[boardMode]}</div>
      <button class="pn-bq-hit" style="left:446px;top:0;width:30px;height:30px" data-x title="Close"></button>
      ${lines}${empty}
      <button class="pn-bq-hit" style="left:9px;top:590px;width:90px;height:30px" data-pg="first" title="First Page"${page === 0 ? " disabled" : ""}></button>
      <button class="pn-bq-hit" style="left:102px;top:590px;width:29px;height:30px" data-pg="prev" title="Previous"${page === 0 ? " disabled" : ""}></button>
      <div class="pn-bq-pages">${page + 1} / ${pages}${mine ? `<br><small>${mine}</small>` : ""}</div>
      <button class="pn-bq-hit" style="left:344px;top:590px;width:29px;height:30px" data-pg="next" title="Next"${page >= pages - 1 ? " disabled" : ""}></button>
      <button class="pn-bq-hit" style="left:375px;top:590px;width:90px;height:30px" data-pg="last" title="Last Page"${page >= pages - 1 ? " disabled" : ""}></button>
    </div>`;
  boardWin.querySelector<HTMLElement>("[data-x]")!.onclick = () => closeBoard();
  boardWin.querySelectorAll<HTMLButtonElement>("[data-pg]").forEach((b) => (b.onclick = () => {
    const to = b.dataset.pg;
    page = to === "first" ? 0 : to === "last" ? pages - 1 : to === "prev" ? page - 1 : page + 1;
    drawBoard();
  }));
}

export function showBattleQueue() {
  if (win) { closeWindow(); paint(); return; }
  win = document.createElement("div");
  win.id = "pn-bq";
  win.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:35";
  document.body.appendChild(win);
  room?.send("pvp:me", {});
  room?.send("tour:me", {});
  ticker = setInterval(() => { room?.send("tour:me", {}); }, 20_000); // the countdown, and who has signed up
  paint();
}
