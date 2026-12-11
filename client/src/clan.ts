import { noInvites } from "./settings";
// The Clan window (rules and sources in shared clans.ts).
//
// The dock's Clan button opens it. In a clan it shows the roster (rank, who is online), the bank
// and the roster's size, with the buttons this player's rank allows. In none, it shows an
// invitation waiting for an answer, or where to found a clan. A clan is founded at the Clan
// Assistant's desk (the Clan Registration Center and the Clan Building): WorldScene opens
// `showClanCreate` there. The server decides everything; this window only asks.
import type { Room } from "@colyseus/sdk";
import {
  CLAN_CREATE_COST, CLAN_FIGHTER_MAX, CLAN_MAX_SIZE, CLAN_START_SIZE, CLAN_UPGRADE_STEP, CLAN_ROLE_NAME, canInvite, canKick, canSetRole, canUpgrade, canWithdraw, clanNameProblem, isFighter,
  WAR_NAME, WAR_TIERS, type ClanRank, type ClanRanking, type ClanRole, type ClanView, type WarView,
} from "@pn/shared";
import { showToast } from "./ui";
import { player } from "./state";
import { addSystemLine } from "./chat";

interface State { clan: ClanView | null; invite: { clan: string; by: string } | null; cost: number; war?: WarView }

let room: Room | undefined;
let state: State | null = null;
let win: HTMLDivElement | null = null;
let creating = false; // the window is showing the founding form (opened at the Clan Assistant)
let armed = "";       // a button that asks twice (leave, disband, kick): which one is waiting for the second press
let gotAt = 0;        // when `state` arrived (its times are the server's)
type Tab = "roster" | "bank" | "upgrades" | "war" | "rank";
let tab: Tab = "roster"; // which tab is showing (the original's Roster, Bank and Upgrades, plus Clan Wars and Rankings)
let inviting = false;    // the Invite button's name field is open
let ranks: ClanRanking | null = null;
let ticker: ReturnType<typeof setInterval> | null = null; // while the window is open: the war's clock and standings

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const money = (n: number) => `₽${Math.max(0, n).toLocaleString("en-US")}`;

/** Listen to this room's clan messages. */
export function bindClan(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("clan:state", (m: State) => {
    const had = state?.invite?.clan;
    state = m;
    gotAt = Date.now();
    player.clan = m?.clan?.name ?? null; // gates Clan chat (and the InClan map condition)
    if (m?.invite && m.invite.clan !== had && !win) showToast(`${m.invite.by} invited you to the clan ${m.invite.clan}. Open the Clan window to answer.`, 4000);
    if (m?.clan) creating = false;
    paint();
  });
  r.onMessage("clan:ranking", (m: ClanRanking) => { ranks = m; if (tab === "rank") paint(); });
  r.onMessage("clan:error", (m: { error: string }) => { showToast(String(m?.error ?? "That didn't work."), 3200); });
  r.send("clan:me", {});
  r.send("clan:opt", { noInvites: noInvites() });
}

function close() {
  win?.remove(); win = null; creating = false; tab = "roster"; inviting = false; armed = "";
  if (ticker) clearInterval(ticker);
  ticker = null;
}

// --- Clan Wars (shared clanwar.ts) -----------------------------------------------------------
/** How long until a server time, in words. */
function until(t: number, w: WarView): string {
  const mins = Math.max(0, Math.round((t - (w.now + Date.now() - gotAt)) / 60_000));
  if (mins < 1) return "under a minute";
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"}`;
  const h = Math.floor(mins / 60), d = Math.floor(h / 24);
  return d ? `${d} day${d === 1 ? "" : "s"} ${h % 24}h` : `${h}h ${mins % 60}m`;
}
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function nextWarLine(w: WarView): string {
  const at = new Date(w.next.start);
  return `Next Clan War: ${w.next.name}, ${DAYS[at.getUTCDay()]} ${String(at.getUTCHours()).padStart(2, "0")}:${String(at.getUTCMinutes()).padStart(2, "0")} UTC (in ${until(w.next.start, w)}).`;
}
const ROLE_ICON: Record<ClanRole, string> = { leader: "👑", general: "⚔️", warrior: "🛡️", member: "🌱" };
const UP: ClanRole[] = ["member", "warrior", "general", "leader"]; // lowest to highest

function warHtml(): string {
  const w = state?.war;
  if (!w) return `<div class="pn-cl-empty">Asking about the next Clan War…</div>`;
  const l = w.live;
  if (!l) return `<div class="pn-cl-war"><div class="pn-cl-warhead">⚔️ ${esc(nextWarLine(w))}</div>
      <div class="pn-cl-note">Clans fight each other for points. Leaders, Generals and Warriors can fight; the war opens here when it starts.</div></div>`;
  const table = l.standings.length
    ? l.standings.map((s, i) => `<div class="pn-cl-trow${s.mine ? " pn-cl-mine" : ""}${i < 3 ? ` pn-cl-top${i + 1}` : ""}"><span>${i + 1}</span><span>${esc(s.clan)}</span><b>${s.points} pt${s.points === 1 ? "" : "s"}</b></div>`).join("")
    : `<div class="pn-cl-note">No clan has scored yet. Be the first!</div>`;
  const me = l.me ? `You: ${l.me.wins} won, ${l.me.losses} lost. ` : "";
  const action = l.over ? `The war is over. The last matches are finishing.`
    : l.waiting ? `${me}Looking for an opponent from another clan…`
    : l.problem ? `<span class="pn-cl-bad">${esc(l.problem)}</span>`
    : `${me}Ask for an opponent when you are ready.`;
  const button = l.over || (l.problem && !l.waiting) ? "" : `<button class="pn-bq-btn" data-war="${l.waiting ? "leave" : "join"}">${l.waiting ? "Stop" : "Fight!"}</button>`;
  return `<div class="pn-cl-war">
      <div class="pn-cl-warhead">⚔️ <b>${esc(l.name)} Clan War</b>${l.over ? "" : ` · ends in ${until(l.end, w)}`}</div>
      <div class="pn-cl-note">${esc(l.rules)}</div>
      <div class="pn-cl-table">${table}</div>
      <div class="pn-cl-waract">${l.waiting ? `<span class="pn-bq-spin"></span>` : ""}<span style="flex:1">${action}</span>${button}</div>
    </div>`;
}
/** `/clanwar`: what is on, or what is next. */
export function clanWarInfo(): string {
  room?.send("clan:me", {});
  const w = state?.war;
  if (!w) return "Asking about the next Clan War…";
  return w.live ? `The ${w.live.name} Clan War is on${w.live.over ? " (finishing)" : `, for another ${until(w.live.end, w)}`}. ${w.live.rules} Join from the Clan window.` : nextWarLine(w);
}
/** An admin's `/startclanwar <t1|t2> [minutes]`. */
export function startClanWarCmd(tier: string, minutes: number): string {
  if (!room) return "Not connected.";
  if (!WAR_TIERS.includes(tier.toLowerCase() as any)) return `Usage: /startclanwar <${WAR_TIERS.join("|")}> [minutes] (${WAR_TIERS.map((t) => `${t} = ${WAR_NAME[t]}`).join(", ")})`;
  room.send("war:open", { tier: tier.toLowerCase(), minutes });
  return `Starting the ${WAR_NAME[tier.toLowerCase() as "t1"]} Clan War…`;
}

function rankHtml(): string {
  const foot = `<div class="pn-cl-note" style="text-align:center">Ranked by Clan War points in all, then wars won.</div>`;
  if (!ranks) return `<div class="pn-cl-empty">Asking for the rankings…</div>`;
  if (!ranks.rows.length) return `<div class="pn-cl-empty">No clan has been founded yet.</div>`;
  const row = (r: ClanRank) => `<div class="pn-cl-rrow${r.mine ? " pn-cl-mine" : ""}${r.rank <= 3 ? ` pn-cl-top${r.rank}` : ""}">
      <span>${r.rank <= 3 ? ["🥇", "🥈", "🥉"][r.rank - 1] : r.rank}</span><span class="pn-cl-ell">${esc(r.name)}</span>
      <span>${r.points.toLocaleString("en-US")}</span><span>${r.wins}</span><span>${r.members}</span></div>`;
  const head = `<div class="pn-cl-rrow pn-cl-rhead"><span>#</span><span>Clan</span><span>Points</span><span>Wars won</span><span>Members</span></div>`;
  const mine = ranks.mine ? row(ranks.mine) : "";
  return `${head}<div class="pn-scroll pn-cl-list">${ranks.rows.map(row).join("")}${mine}</div>${foot}`;
}

function noClanHtml(): string {
  const inv = state?.invite;
  const invite = inv ? `<div class="pn-cl-invite">
        <span class="pn-cl-bounce">✉️</span>
        <div style="flex:1"><b>${esc(inv.by)}</b> has invited you to join the clan <b>${esc(inv.clan)}</b>!</div>
        <button class="pn-bq-btn pn-bq-small" data-act="accept">Join</button><button class="pn-bq-btn pn-bq-small pn-cl-grey" data-act="reject">Decline</button>
      </div>` : "";
  if (creating) return `${invite}<div class="pn-cl-found">
        <div class="pn-cl-crest pn-cl-crest-big">?</div>
        <div class="pn-cl-note">Founding a clan costs <b>${money(state?.cost ?? CLAN_CREATE_COST)}</b>. You have <b>${money(player.money)}</b>.</div>
        <div class="pn-cl-field"><input data-in="name" maxlength="20" placeholder="Clan name" class="pn-cl-input"/><button class="pn-bq-btn" data-act="create">Create Clan</button></div>
        <div class="pn-cl-note">3 to 20 letters and numbers. A new clan holds ${CLAN_START_SIZE} members.</div>
      </div>`;
  return `${invite}<div class="pn-cl-found">
      <div class="pn-cl-crest pn-cl-crest-big">?</div>
      <div style="font:800 17px system-ui,sans-serif">You are not in a clan</div>
      <div class="pn-cl-note">To found one, talk to a Clan Assistant at the Clan Registration Center (${money(state?.cost ?? CLAN_CREATE_COST)}).<br>To join one, ask a Leader or General for an invitation.</div>
      <button class="pn-bq-btn" data-tab="rank">Clan Rankings</button>
    </div>`;
}

// --- the tabs --------------------------------------------------------------------------------
function rosterHtml(c: ClanView): string {
  // online first, then by rank, then by name
  const list = [...c.members].sort((a, b) => Number(b.online) - Number(a.online) || UP.indexOf(b.role) - UP.indexOf(a.role) || a.name.localeCompare(b.name));
  const rows = list.map((m) => {
    const i = UP.indexOf(m.role);
    const up = !m.me && i < UP.length - 1 && canSetRole(c.role, m.role, UP[i + 1]) ? UP[i + 1] : null;
    const down = !m.me && i > 0 && canSetRole(c.role, m.role, UP[i - 1]) ? UP[i - 1] : null;
    const upKey = `role:${m.name}:${up}`, kickKey = `kick:${m.name}`;
    // handing the clan over asks twice; so does removing someone
    const promote = up ? (up === "leader"
      ? `<button class="pn-cl-btn" data-arm="${esc(upKey)}" title="Hand the clan over">${armed === upKey ? "Sure?" : "Promote"}</button>`
      : `<button class="pn-cl-btn" data-role="${esc(m.name)}" data-to="${up}" title="Make ${CLAN_ROLE_NAME[up]}">Promote</button>`) : `<span class="pn-cl-gap"></span>`;
    const demote = down ? `<button class="pn-cl-btn" data-role="${esc(m.name)}" data-to="${down}" title="Make ${CLAN_ROLE_NAME[down]}">Demote</button>` : `<span class="pn-cl-gap"></span>`;
    const kick = !m.me && canKick(c.role, m.role) ? `<button class="pn-cl-btn" data-arm="${esc(kickKey)}">${armed === kickKey ? "Sure?" : "Kick"}</button>` : `<span class="pn-cl-gap"></span>`;
    return `<div class="pn-cl-row${m.online ? " pn-cl-on" : ""}${m.me ? " pn-cl-me" : ""}">
        <span class="pn-cl-ava">${esc(m.name.charAt(0).toUpperCase())}<span class="pn-cl-dot" title="${m.online ? "Online" : "Offline"}"></span></span>
        <span class="pn-cl-name pn-cl-ell">${esc(m.name)}${m.me ? ` <small>(you)</small>` : ""}</span>
        <span class="pn-cl-role pn-cl-role-${m.role}">${ROLE_ICON[m.role]} ${CLAN_ROLE_NAME[m.role]}</span>
        <span class="pn-cl-acts">${promote}${demote}${kick}</span>
      </div>`;
  }).join("");
  return `<div class="pn-cl-colhead"><span class="pn-cl-ava pn-cl-ava-head"></span><span class="pn-cl-name">Name</span><span class="pn-cl-role pn-cl-role-head">Rank</span><span class="pn-cl-acts"></span></div>
    <div class="pn-scroll pn-cl-list">${rows}${c.members.length === 1 && canInvite(c.role) ? `<div class="pn-cl-hint">It's just you for now. Press <b>Invite</b> to bring players into your clan.</div>` : ""}</div>`;
}

function bankHtml(c: ClanView): string {
  return `<div class="pn-cl-bank">
      <div class="pn-cl-plate"><span>Balance</span><b>${money(c.bank)}</b></div>
      <div class="pn-cl-plate pn-cl-mine-money"><span>You have</span><b>${money(player.money)}</b></div>
      <div class="pn-cl-field"><input data-in="amount" inputmode="numeric" placeholder="Amount" class="pn-cl-input"/></div>
      <div class="pn-cl-chips">${[1_000, 10_000, 100_000].map((n) => `<button class="pn-cl-chip" data-add="${n}">+${n >= 1000 ? `${n / 1000}k` : n}</button>`).join("")}<button class="pn-cl-chip" data-add="0">Clear</button></div>
      <div class="pn-cl-field" style="justify-content:center">
        <button class="pn-bq-btn" data-act="deposit">Deposit ▸</button>
        ${canWithdraw(c.role) ? `<button class="pn-bq-btn" data-act="withdraw">◂ Withdraw</button>` : ""}
      </div>
      <div class="pn-cl-note">Anyone in the clan can deposit. ${canWithdraw(c.role) ? "Only you, the Leader, can withdraw." : "Only the Leader can withdraw."}</div>
    </div>`;
}

function upgradesHtml(c: ClanView): string {
  const pips: string[] = [];
  for (let s = CLAN_START_SIZE; s <= CLAN_MAX_SIZE; s += CLAN_UPGRADE_STEP) pips.push(`<span class="pn-cl-pip${s <= c.size ? " pn-cl-pip-on" : ""}">${s}</span>`);
  const pct = Math.min(100, Math.round((c.members.length / c.size) * 100));
  const next = c.upgrade
    ? `<div class="pn-cl-note">Upgrade to <b>${c.upgrade.size}</b> members for <b>${money(c.upgrade.cost)}</b> from the clan bank (${money(c.bank)} in it).</div>
       ${canUpgrade(c.role) ? `<button class="pn-bq-btn" data-arm="upgrade"${c.bank < c.upgrade.cost ? " disabled title=\"Not enough in the clan bank\"" : ""}>${armed === "upgrade" ? "Sure?" : "Upgrade"}</button>` : `<div class="pn-cl-note">Only the Leader can upgrade.</div>`}`
    : `<div class="pn-cl-note">🎉 Your roster is the largest there is.</div>`;
  return `<div class="pn-cl-bank">
      <div class="pn-cl-plate"><span>Roster Size</span><b>${c.members.length} / ${c.size}</b></div>
      <div class="pn-cl-bar"><div style="width:${pct}%"></div></div>
      <div class="pn-cl-pips">${pips.join("")}</div>
      ${next}
    </div>`;
}

function clanHtml(c: ClanView): string {
  // Laid out like the original's Clan window: the clan's name is the title, the Roster / Bank /
  // Upgrades tabs share one row with Invite and Disband, and the roster is a Name | Rank list.
  // Clan Wars and Rankings (ours) sit as small links in the footer.
  const fighters = c.members.filter((m) => isFighter(m.role)).length;
  const online = c.members.filter((m) => m.online).length;
  const tabs: [Tab, string][] = [["roster", "Roster"], ["bank", "Bank"], ["upgrades", "Upgrades"]];
  const live = !!state?.war?.live && !state.war.live.over;
  const body = tab === "bank" ? bankHtml(c) : tab === "upgrades" ? upgradesHtml(c) : tab === "war" ? warHtml() : tab === "rank" ? rankHtml() : rosterHtml(c);
  const invite = inviting && canInvite(c.role) ? `<div class="pn-cl-field pn-cl-invitebar"><input data-in="invite" maxlength="24" placeholder="Player name to invite" class="pn-cl-input"/><button class="pn-cl-btn" data-act="invite">Send</button><button class="pn-cl-btn pn-cl-ghost" data-invite>Cancel</button></div>` : "";
  return `<div class="pn-cl-bar2">
      <div class="pn-cl-tabs">${tabs.map(([k, n]) => `<button class="pn-cl-tab${tab === k ? " pn-cl-tab-on" : ""}" data-tab="${k}">${n}</button>`).join("")}</div>
      <div class="pn-cl-topbtns">
        ${canInvite(c.role) ? `<button class="pn-cl-btn${inviting ? " on" : ""}" data-invite>+ Invite</button>` : ""}
        ${c.role === "leader"
          ? `<button class="pn-cl-btn pn-cl-danger" data-arm="disband">${armed === "disband" ? "Sure?" : "Disband"}</button>`
          : `<button class="pn-cl-btn pn-cl-danger" data-arm="leave">${armed === "leave" ? "Sure?" : "Leave"}</button>`}
      </div>
    </div>
    ${invite}
    <div class="pn-cl-panel">${body}</div>
    <div class="pn-cl-foot">
      <span><span class="pn-cl-dot pn-cl-dot-in"></span>${online} online · ${c.members.length}/${c.size} members · ⚔️ ${c.warPoints} pts · ${fighters}/${CLAN_FIGHTER_MAX} fighters</span>
      <span class="pn-cl-links"><button class="pn-cl-link${tab === "war" ? " on" : ""}" data-tab="war">Clan Wars${live ? ` <span class="pn-cl-live">LIVE</span>` : ""}</button><button class="pn-cl-link${tab === "rank" ? " on" : ""}" data-tab="rank">Rankings</button></span>
    </div>`;
}

function paint() {
  if (!win) return;
  // keep what is being typed (and where) across a repaint
  const typed: Record<string, string> = {};
  win.querySelectorAll<HTMLInputElement>("[data-in]").forEach((i) => { typed[i.dataset.in!] = i.value; });
  const focus = (document.activeElement as HTMLElement | null)?.dataset?.in;
  const scroll = win.querySelector(".pn-cl-list")?.scrollTop ?? 0;
  const c = state?.clan ?? null;
  const title = c ? `<span class="pn-cl-tcrest">${esc(c.name.charAt(0).toUpperCase())}</span>${esc(c.name)}<span class="pn-cl-tcount">${c.members.length}/${c.size}</span>` : tab === "rank" ? "Clan Rankings" : creating ? "Create Clan" : "Clan";
  win.innerHTML = `<div class="pn-window pn-cl-win">
      <div class="pn-titlebar"><span class="pn-title">${title}</span><button class="pn-close" data-close></button></div>
      <div class="pn-content pn-cl-body">${!state ? `<div class="pn-cl-empty">…</div>` : c ? clanHtml(c) : tab === "rank" ? `${rankHtml()}<div class="pn-cl-field" style="justify-content:center"><button class="pn-bq-btn" data-tab="roster">Back</button></div>` : noClanHtml()}</div>
    </div>`;
  const list = win.querySelector(".pn-cl-list"); if (list) list.scrollTop = scroll;
  win.querySelectorAll<HTMLInputElement>("[data-in]").forEach((i) => {
    if (typed[i.dataset.in!] !== undefined) i.value = typed[i.dataset.in!];
    // the game listens for keys on the window: what is typed here stays here
    for (const ev of ["keydown", "keyup", "keypress"]) i.addEventListener(ev, (e) => e.stopPropagation());
    i.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter") win?.querySelector<HTMLElement>(`[data-act=${i.dataset.in === "name" ? "create" : i.dataset.in === "invite" ? "invite" : "deposit"}]`)?.click(); });
    if (focus === i.dataset.in) i.focus();
  });
  const val = (k: string) => win?.querySelector<HTMLInputElement>(`[data-in=${k}]`)?.value.trim() ?? "";
  const clear = (k: string) => { const i = win?.querySelector<HTMLInputElement>(`[data-in=${k}]`); if (i) i.value = ""; };
  win.querySelector<HTMLElement>("[data-close]")!.onclick = () => close();
  win.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => (b.onclick = () => {
    tab = b.dataset.tab as Tab; armed = "";
    if (tab === "rank") room?.send("clan:top", {});
    paint();
  }));
  win.querySelectorAll<HTMLElement>("[data-invite]").forEach((b) => b.addEventListener("click", () => { inviting = !inviting; paint(); win?.querySelector<HTMLInputElement>("[data-in=invite]")?.focus(); }));
  win.querySelectorAll<HTMLElement>("[data-add]").forEach((b) => (b.onclick = () => {
    const i = win?.querySelector<HTMLInputElement>("[data-in=amount]");
    if (!i) return;
    const add = Number(b.dataset.add);
    i.value = add ? String((Math.floor(Number(i.value.replace(/[, ]/g, ""))) || 0) + add) : "";
  }));
  win.querySelectorAll<HTMLElement>("[data-act]").forEach((b) => (b.onclick = () => {
    if (!room) return showToast("Not connected.", 1800);
    const act = b.dataset.act!;
    if (act === "create") {
      const problem = clanNameProblem(val("name"));
      if (problem) return showToast(problem, 2600);
      room.send("clan:create", { name: val("name") });
    } else if (act === "invite") {
      if (!val("invite")) return;
      room.send("clan:invite", { name: val("invite") }); clear("invite"); inviting = false; paint();
    } else if (act === "deposit" || act === "withdraw") {
      const amount = Math.floor(Number(val("amount").replace(/[, ]/g, "")));
      if (!(amount > 0)) return showToast("Type an amount first.", 1800);
      room.send(`clan:${act}`, { amount }); clear("amount");
    } else room.send(`clan:${act}`, {}); // accept, reject
  }));
  // buttons that ask twice
  win.querySelectorAll<HTMLElement>("[data-arm]").forEach((b) => (b.onclick = () => {
    const key = b.dataset.arm!;
    if (armed !== key) { armed = key; return paint(); }
    armed = "";
    if (key.startsWith("kick:")) room?.send("clan:kick", { name: key.slice(5) });
    else if (key.startsWith("role:")) { const [, name, role] = key.split(":"); room?.send("clan:role", { name, role }); }
    else room?.send(`clan:${key}`, {}); // leave, disband, upgrade
    paint();
  }));
  win.querySelectorAll<HTMLElement>("[data-war]").forEach((b) => (b.onclick = () => room?.send(b.dataset.war === "leave" ? "war:leave" : "war:join", {})));
  win.querySelectorAll<HTMLElement>("[data-role]").forEach((b) => (b.onclick = () => room?.send("clan:role", { name: b.dataset.role, role: b.dataset.to })));
}

function open() {
  if (!win) {
    win = document.createElement("div");
    win.id = "pn-clan";
    win.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:35";
    document.body.appendChild(win);
  }
  room?.send("clan:me", {});
  if (!ticker) ticker = setInterval(() => { room?.send("clan:me", {}); if (tab === "rank") room?.send("clan:top", {}); }, 15_000);
  paint();
}

/** The dock's Clan button. */
export function showClan() {
  if (win) return close();
  creating = false;
  open();
}
/** The Clan War Assistant: the Clan window, open on its Clan Wars tab. */
export function showClanWar() {
  creating = false;
  tab = "war";
  open();
}
/** The Clan Assistant's desk: found a clan (or, in one already, just the clan window). */
export function showClanCreate() {
  if (state?.clan) { addSystemLine([{ t: `You are already in the clan ${state.clan.name}.`, c: "gray" }], "system"); creating = false; }
  else creating = true;
  open();
}

/** Tell the server whether clan invitations are wanted (the Options window's "Disable clan invites"). */
export function sendInvitePref() { room?.send("clan:opt", { noInvites: noInvites() }); }
