// The in-game Dev Panel (admins only): find any trainer, see and edit their Pokémon and items,
// mute / kick / ban, gifts, server health, events and a log of what admins did. The 🛠 button in
// the dock and /dev open it. The server re-checks admin rank on every dev:* message
// (server/src/devpanel.ts + WorldRoom), so this file is only the face of it.
import type { Room } from "@colyseus/sdk";
import { monSprite } from "./monsprite";
import { iconHtml, allItems } from "./items";
import { handleChatCommand, isAdmin, staffLevel } from "./commands";
import { addSystemLine, whisperTo } from "./chat";
import { showAdminShop } from "./ui";
import { viewMon, monEditorResult } from "./moneditor";
import { eventEditorHtml, wireEventEditor, onEventCfg, forceHtml, wireForce, onForceWild } from "./eventeditor";
import { creditEditorHtml, wireCreditEditor, onCreditCfg } from "./crediteditor";
import { packPrizesHtml, wirePackPrizes, onPackPrizes, loadPackChoices } from "./packprizetab";
import { playTabHtml, wirePlayTab, onPlayStatus } from "./playtab";
import { tpHtml, wireTp, onMapCatalog } from "./tpmenu";
import { showMaintenance } from "./maintenance";
import { namesHiddenWanted, setNamesHidden } from "./namevis";
import { openSpectator } from "./adminspectate";
import { player } from "./state";

interface DevMon { uid?: string; species: string; name: string; level: number; shiny: boolean; form?: string; nature?: string; ability?: string; heldItem?: string; ivTotal: number; moves: string[]; catcher?: string }
interface DevPlayer {
  name: string; wallet: string; online: boolean; map?: number; mapName?: string; clan?: string; isAdmin: boolean;
  money: number; pp: number; credits: number; caught: number; createdAt: string;
  gmUntil: number; mutedUntil: number; bannedUntil: number; staff?: string;
  sponsor?: { active: boolean; mode: "auto" | "on" | "off"; usd?: number; discord: string };
  party: DevMon[]; storage: DevMon[]; bag: { name: string; qty: number }[];
  boxItems: { name: string; qty: number }[]; boxMons: DevMon[];
}
interface Row { name: string; online: boolean; admin: boolean; staff?: string; banned: boolean; muted: boolean }
interface Stats { online: number; accounts: number; banned: number; muted: number; uptimeS: number; rssMb: number; heapMb: number; freeMb: number; totalMb: number; load: number; node: string; owns: boolean;
  live?: { battles: number; multi: number; matches: { mode: string; a: string; b: string; staked: boolean; turns: number }[] } }

type Tab = "players" | "give" | "server" | "events" | "eventeditor" | "creditshop" | "packprizes" | "play" | "teleport" | "tools" | "moderation" | "log";
type Sub = "party" | "storage" | "bag" | "box" | "chat" | "trades" | "give" | "encounter";

let room: Room | undefined;
let wrap: HTMLDivElement | null = null;
let tab: Tab = "players";
let sub: Sub = "party";
let query = "";
let pcFilter = "";
let rows: Row[] = [];
let total = 0;
let sel: DevPlayer | null = null;
/** The trainer typed on the Give tab (kept while the panel repaints). */
let giveTo = "";
let stats: Stats | null = null;
/** Maintenance mode as the server has it (server maintenance.ts). */
let maint: { on: boolean; closed?: boolean; message: string; since: number; by: string } | null = null;
let logRows: { at: number; admin: string; text: string }[] = [];
// The 🛡 Moderation tab (server modlog.ts): mutes, bans, kicks, automatic spam mutes, blocked messages.
type ModRow = { at: number; action: string; by: string; target: string; detail: string };
let modRows: ModRow[] = [];
let modFilter = "all";
let modQuery = "";
let status: { ok: boolean; text: string } | null = null;
let statusTimer: ReturnType<typeof setTimeout> | null = null;
let statsTimer: ReturnType<typeof setInterval> | null = null;
let armed = ""; // a dangerous button waiting for its second click
// Chat / trade logs of the selected trainer (server activity.ts, last seven days).
interface ActRow { at: number; kind: "chat" | "dm" | "trade"; channel: string; other: string; text: string; gave?: string; got?: string; out?: boolean }
let act: { name: string; what: "chat" | "trade"; rows: ActRow[] } | null = null;
let actChan = "all";
let actQuery = "";
let armTimer: ReturnType<typeof setTimeout> | null = null;

import { esc, redraw } from "./esc";
const send = (type: string, m: Record<string, unknown> = {}) => room?.send(type, m);
const money = (n: number) => `₽${Math.floor(n).toLocaleString("en-US")}`;
const sprite = (m: DevMon) => `/pokemon/front/${monSprite(m.species, m.shiny, m.form)}.png`;
const left = (until: number) => {
  const ms = until - Date.now();
  if (ms > 50 * 365 * 86_400_000) return "forever";
  const mins = Math.ceil(ms / 60_000);
  return mins >= 2880 ? `${Math.round(mins / 1440)} days` : mins >= 120 ? `${Math.round(mins / 60)} h` : `${mins} min`;
};
/** A Global Moderator sees the Staff Panel: the Players tab, read only, with mute / kick / ban. */
const staffOnly = () => !isAdmin();
const STAFF_NAME: Record<string, string> = { mod: "Chat Moderator", globalmod: "Global Moderator" };
const shortWallet = (w: string) => (w.length > 12 ? `${w.slice(0, 5)}…${w.slice(-4)}` : w);

function say(ok: boolean, text: string) {
  status = { ok, text };
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { status = null; paintStatus(); }, 6000);
  paintStatus();
}
function paintStatus() {
  const el = wrap?.querySelector<HTMLElement>(".pn-dev-status");
  if (!el) return;
  el.className = `pn-dev-status${status ? (status.ok ? " ok" : " bad") : ""}`;
  el.textContent = status ? `${status.ok ? "✔" : "✖"} ${status.text}` : "Everything you do here is checked by the server and written to the Log.";
}
/** Run one of the admin chat commands and show what it said. */
function run(cmd: string) {
  const r = handleChatCommand(cmd);
  for (const line of r.lines ?? []) addSystemLine(line, "system");
  const text = r.toast || (r.lines ?? []).map((l) => l.map((s) => s.t).join("")).join(" ") || `Ran ${cmd}`;
  say(!/^(unknown|no |not |usage|can't|cannot)/i.test(text), text);
}
/** A dangerous button: the first click arms it ("Sure?"), a second within 4 s does it. */
function confirmFirst(key: string, act: () => void) {
  if (armed === key) { armed = ""; if (armTimer) clearTimeout(armTimer); act(); paint(); return; }
  armed = key;
  if (armTimer) clearTimeout(armTimer);
  armTimer = setTimeout(() => { armed = ""; paint(); }, 4000);
  paint();
}
const armLabel = (key: string, label: string) => (armed === key ? "Sure? Click again" : label);

// --- Players -------------------------------------------------------------------------------------
function listHtml(): string {
  const items = rows.map((r) => `<button class="pn-dev-prow${sel?.name === r.name ? " on" : ""}" data-pick="${esc(r.name)}">
      <span class="pn-dev-dot${r.online ? " live" : ""}"></span><span class="pn-dev-pname">${esc(r.name)}</span>
      ${r.admin ? `<i class="pn-dev-tag admin">ADMIN</i>` : r.staff === "globalmod" ? `<i class="pn-dev-tag gmod">GMOD</i>` : r.staff === "mod" ? `<i class="pn-dev-tag mod">MOD</i>` : ""}${r.banned ? `<i class="pn-dev-tag ban">BANNED</i>` : r.muted ? `<i class="pn-dev-tag mute">MUTED</i>` : ""}
    </button>`).join("");
  return `<div class="pn-dev-side">
      <input class="pn-dev-input pn-dev-q" placeholder="🔎 Search any trainer…" value="${esc(query)}" maxlength="40"/>
      <div class="pn-dev-count">${rows.filter((r) => r.online).length} online · ${total} accounts</div>
      <div class="pn-dev-plist">${items || `<div class="pn-dev-empty">No trainers found.</div>`}</div>
    </div>`;
}
function monCard(m: DevMon, where: "party" | "storage" | "boxMons", i: number): string {
  const key = `del:${where}:${m.uid ?? i}`;
  const facts = [m.nature, m.ability, m.heldItem ? `holds ${m.heldItem}` : "", `IVs ${m.ivTotal}/186`].filter(Boolean).join(" · ");
  const open = !staffOnly() && m.uid ? ` data-viewmon="${esc(m.uid)}" title="Open the Summary (stats, moves; Edit stats to change IVs, EVs, nature, ability)"` : "";
  return `<div class="pn-dev-mon${m.shiny ? " shiny" : ""}${open ? " clickable" : ""}"${open}>
      <img src="${sprite(m)}" alt="" onerror="this.style.visibility='hidden'"/>
      <div class="pn-dev-mtext"><b>${m.shiny ? "✨ " : ""}${esc(m.name)}</b> <span class="pn-dev-lv">Lv ${m.level}</span>
        <small>${esc(facts)}</small><small class="pn-dev-moves">${esc(m.moves.join(", ") || "no moves")}</small></div>
      ${staffOnly() ? "" : `<button class="pn-dev-del${armed === key ? " armed" : ""}" data-delmon="${where}" data-i="${i}" data-uid="${esc(m.uid ?? "")}" title="Delete this Pokémon">${armed === key ? "Delete?" : "🗑"}</button>`}
    </div>`;
}
function itemRows(list: { name: string; qty: number }[], where: "bag" | "boxItems"): string {
  if (!list.length) return `<div class="pn-dev-empty">${where === "bag" ? "Their bag is empty." : "No items waiting."}</div>`;
  return list.map((it, i) => {
    const key = `del:${where}:${it.name}`;
    if (staffOnly()) return `<div class="pn-dev-item">${iconHtml(it.name, "pn-dev-iicon")}<span class="pn-dev-iname">${esc(it.name)}</span><b class="pn-dev-qtyro">×${it.qty.toLocaleString("en-US")}</b></div>`;
    return `<div class="pn-dev-item">${iconHtml(it.name, "pn-dev-iicon")}<span class="pn-dev-iname">${esc(it.name)}</span>
      <input class="pn-dev-input pn-dev-qty" type="number" min="0" value="${it.qty}" data-was="${it.qty}"/>
      <button class="pn-dev-btn small green pn-dev-save" data-setitem="${esc(it.name)}" data-where="${where}" data-i="${i}" hidden>Save</button>
      <button class="pn-dev-del${armed === key ? " armed" : ""}" data-delitem="${esc(it.name)}" data-where="${where}" data-i="${i}" title="Delete">${armed === key ? "Delete?" : "🗑"}</button></div>`;
  }).join("");
}
/** Money / PP / Credits: add an amount, or set the exact balance (server "dev:balance"). */
function balCard(field: "money" | "pp" | "credits", title: string, have: string): string {
  return `<div class="pn-dev-card"><h4>${title}</h4><p>They have ${have}.</p>
        <div class="pn-dev-rowf"><input class="pn-dev-input" data-f="add-${field}" type="number" min="1" placeholder="Amount to add"/><button class="pn-dev-btn green" data-bal="${field}" data-mode="add">Add</button></div>
        <div class="pn-dev-rowf"><input class="pn-dev-input" data-f="set-${field}" type="number" min="0" placeholder="Exact amount"/><button class="pn-dev-btn" data-bal="${field}" data-mode="set">Set to</button></div></div>`;
}
// --- chat & trade logs ---------------------------------------------------------------------------
const CHANS: [string, string][] = [["all", "All"], ["english", "English"], ["trade", "Trade"], ["local", "Local"], ["nonenglish", "NonEnglish"], ["clan", "Clan"], ["whisper", "Whispers"]];
const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function dayLabel(t: number): string {
  const d = new Date(t), today = new Date();
  const key = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const yest = new Date(today.getTime() - 86_400_000);
  if (key(d) === key(today)) return "Today";
  if (key(d) === key(yest)) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" });
}
/** Rows under a header per day (newest day first). */
function byDay(rows: ActRow[], line: (r: ActRow) => string): string {
  let out = "", last = "";
  for (const r of rows) {
    const d = dayLabel(r.at);
    if (d !== last) { out += `<div class="pn-act-day">${d}</div>`; last = d; }
    out += line(r);
  }
  return out;
}
function loadAct() {
  if (!sel) return;
  const what = sub === "trades" ? "trade" : "chat";
  if (act?.name !== sel.name || act.what !== what) act = null;
  send("dev:activity", { name: sel.name, what });
}
function chatLogHtml(): string {
  if (!act || act.what !== "chat") return `<div class="pn-dev-empty">Loading their chat…</div>`;
  const q = actQuery.trim().toLowerCase();
  const count = (c: string) => act!.rows.filter((r) => c === "all" || r.channel === c).length;
  const shown = act.rows.filter((r) => (actChan === "all" || r.channel === actChan) && (!q || r.text.toLowerCase().includes(q) || r.other.toLowerCase().includes(q)));
  const chips = CHANS.map(([k, l]) => `<button class="pn-act-chip${actChan === k ? " on" : ""}" data-chan="${k}">${l}<i>${count(k)}</i></button>`).join("");
  const line = (r: ActRow) => `<div class="pn-act-row"><time>${hhmm(r.at)}</time><span class="pn-act-ch ${esc(r.channel)}">${esc(CHANS.find(([k]) => k === r.channel)?.[1] ?? r.channel)}</span>${
    r.kind === "dm" ? `<b class="pn-act-dm">${r.out ? "→" : "←"} ${esc(r.other)}</b>` : ""}<span class="pn-act-text">${esc(r.text)}</span></div>`;
  return `<div class="pn-act-bar"><div class="pn-act-chips">${chips}</div><input class="pn-dev-input pn-dev-actq" placeholder="🔎 Search their messages" value="${esc(actQuery)}"/></div>
    <div class="pn-act-list">${shown.length ? byDay(shown, line) : `<div class="pn-dev-empty">${act.rows.length ? "Nothing matches." : "No chat in the last 7 days."}</div>`}</div>
    <div class="pn-act-note">Every channel and whisper from the last 7 days, newest first. Older lines are deleted on their own.</div>`;
}
function tradeLogHtml(): string {
  if (!act || act.what !== "trade") return `<div class="pn-dev-empty">Loading their trades…</div>`;
  const line = (r: ActRow) => `<div class="pn-act-trade"><div class="pn-act-th"><time>${hhmm(r.at)}</time><span>with <b>${esc(r.other)}</b></span></div>
      <div class="pn-act-tcols"><div><small>They gave</small>${esc(r.gave || "nothing")}</div><div><small>They got</small>${esc(r.got || "nothing")}</div></div></div>`;
  return `<div class="pn-act-list">${act.rows.length ? byDay(act.rows, line) : `<div class="pn-dev-empty">No trades in the last 7 days.</div>`}</div>
    <div class="pn-act-note">Trades from the last 7 days, newest first.</div>`;
}

function giveHtml(p: DevPlayer): string {
  return `<div class="pn-dev-cards">
      <div class="pn-dev-card"><h4>Give an item</h4><p>Goes to their Item Box.</p>
        <input class="pn-dev-input" data-f="gitem" list="pn-dev-items" placeholder="Item name, e.g. Rare Candy"/>${itemList()}
        <div class="pn-dev-rowf"><input class="pn-dev-input w70" data-f="gqty" type="number" min="1" value="1" title="How many"/><button class="pn-dev-btn green" data-give="item">Give</button></div></div>
      <div class="pn-dev-card"><h4>Give a Pokémon</h4><p>Goes to their Item Box.</p>
        <input class="pn-dev-input" data-f="gmon" placeholder="Species, e.g. Pikachu"/>
        <div class="pn-dev-rowf"><input class="pn-dev-input w70" data-f="glv" type="number" min="1" max="100" value="5" title="Level"/>
        <label class="pn-dev-check"><input type="checkbox" data-f="gshiny"/> Shiny</label><button class="pn-dev-btn green" data-give="mon">Give</button></div></div>
      ${balCard("money", "💰 Money", money(p.money))}
      ${balCard("pp", "🌟 Philanthropist Points", `${p.pp.toLocaleString("en-US")} PP`)}
      ${balCard("credits", "💳 Credits", `${p.credits.toLocaleString("en-US")} Credits`)}
      <div class="pn-dev-card"><h4>Gold Membership</h4><p>${p.gmUntil > Date.now() ? `Active, ${left(p.gmUntil)} left.` : "Not a member."}</p>
        <div class="pn-dev-rowf"><input class="pn-dev-input w70" data-f="gdays" type="number" min="1" value="30" title="Days"/><button class="pn-dev-btn green" data-give="gm">Grant days</button><button class="pn-dev-btn" data-give="gmoff">Revoke</button></div></div>
    </div>`;
}
/** Every item's name, for the item boxes to suggest from as you type. */
function itemList(): string {
  return `<datalist id="pn-dev-items">${allItems().map((d) => `<option value="${esc(d.name)}"></option>`).join("")}</datalist>`;
}
/** The item as the game spells it, whatever capitals were typed; "" when there is no such item. */
function realItem(typed: string): string {
  const t = typed.trim().toLowerCase();
  return allItems().find((d) => d.name.toLowerCase() === t)?.name ?? "";
}
/** The Give tab: hand an item or a Pokémon to any trainer by name, online or not. */
function giveTabHtml(): string {
  const who = esc(giveTo || sel?.name || "");
  return `<div class="pn-dev-scroll"><div class="pn-dev-cards">
      <div class="pn-dev-card"><h4>Trainer</h4><p>Who gets it. They do not need to be online.</p>
        <input class="pn-dev-input" data-f="towho" placeholder="Trainer name" value="${who}"/></div>
      <div class="pn-dev-card"><h4>Give an item</h4><p>Goes to their Item Box. Start typing to pick from the list.</p>
        <input class="pn-dev-input" data-f="toitem" list="pn-dev-items" placeholder="Item name, e.g. Rare Candy"/>${itemList()}
        <div class="pn-dev-rowf"><input class="pn-dev-input w70" data-f="toqty" type="number" min="1" max="9999" value="1" title="How many"/><button class="pn-dev-btn green" data-giveto="item">Give</button></div></div>
      <div class="pn-dev-card"><h4>Give a Pokémon</h4><p>Goes to their Item Box.</p>
        <input class="pn-dev-input" data-f="tomon" placeholder="Species, e.g. Pikachu"/>
        <div class="pn-dev-rowf"><input class="pn-dev-input w70" data-f="tolv" type="number" min="1" max="100" value="5" title="Level"/>
        <label class="pn-dev-check"><input type="checkbox" data-f="toshiny"/> Shiny</label><button class="pn-dev-btn green" data-giveto="mon">Give</button></div></div>
    </div></div>`;
}
function detailHtml(): string {
  const p = sel;
  if (!p) return `<div class="pn-dev-main pn-dev-hello"><div class="pn-dev-big">👈</div><b>Pick a trainer</b><span>Search on the left to see their Pokémon and items, or to mute, kick or ban them.</span></div>`;
  const now = Date.now();
  const lead = p.party[0];
  const chips = [
    p.online ? `<i class="pn-dev-chip live">● Online${p.mapName ? ` · ${esc(p.mapName)}` : p.map != null ? ` · map ${p.map}` : ""}</i>` : `<i class="pn-dev-chip">○ Offline</i>`,
    p.isAdmin ? `<i class="pn-dev-chip admin">ADMIN</i>` : p.staff ? `<i class="pn-dev-chip ${p.staff === "globalmod" ? "gmod" : "mod"}">${STAFF_NAME[p.staff] ?? p.staff}</i>` : "",
    p.gmUntil > now ? `<i class="pn-dev-chip gold">👑 GM · ${left(p.gmUntil)}</i>` : "",
    p.mutedUntil > now ? `<i class="pn-dev-chip mute">🔇 Muted · ${left(p.mutedUntil)}</i>` : "",
    p.bannedUntil > now ? `<i class="pn-dev-chip ban">⛔ Banned · ${left(p.bannedUntil)}</i>` : "",
  ].join("");
  const tabs: [Sub, string][] = [["party", `Party (${p.party.length})`], ["storage", `PC (${p.storage.length})`], ["bag", `Bag (${p.bag.length})`], ["box", `Item Box (${p.boxItems.length + p.boxMons.length})`], ...(staffOnly() ? [] : [["chat", "💬 Chat"], ["trades", "🤝 Trades"]] as [Sub, string][]), ...(staffOnly() ? [] : [["give", "🎁 Give"], ["encounter", "🎯 Next Encounter"]] as [Sub, string][])];
  if (staffOnly() && (sub === "give" || sub === "chat" || sub === "trades" || sub === "encounter")) sub = "party";
  let pane = "";
  if (sub === "party") pane = p.party.length ? `<div class="pn-dev-mons">${p.party.map((m, i) => monCard(m, "party", i)).join("")}</div>` : `<div class="pn-dev-empty">No Pokémon in their party.</div>`;
  else if (sub === "storage") {
    const f = pcFilter.trim().toLowerCase();
    const shown = p.storage.map((m, i) => ({ m, i })).filter(({ m }) => !f || m.name.toLowerCase().includes(f) || (f === "shiny" && m.shiny));
    pane = `<input class="pn-dev-input pn-dev-pcf" placeholder="Filter the PC (a name, or 'shiny')" value="${esc(pcFilter)}"/>
      ${shown.length ? `<div class="pn-dev-mons">${shown.slice(0, 200).map(({ m, i }) => monCard(m, "storage", i)).join("")}</div>${shown.length > 200 ? `<div class="pn-dev-empty">…and ${shown.length - 200} more. Filter to find one.</div>` : ""}` : `<div class="pn-dev-empty">${p.storage.length ? "Nothing matches." : "Their PC is empty."}</div>`}`;
  } else if (sub === "bag") pane = itemRows(p.bag, "bag");
  else if (sub === "box") pane = `<h5 class="pn-dev-h5">Items</h5>${itemRows(p.boxItems, "boxItems")}<h5 class="pn-dev-h5">Pokémon</h5>${p.boxMons.length ? `<div class="pn-dev-mons">${p.boxMons.map((m, i) => monCard(m, "boxMons", i)).join("")}</div>` : `<div class="pn-dev-empty">No Pokémon waiting.</div>`}`;
  else if (sub === "chat") pane = chatLogHtml();
  else if (sub === "trades") pane = tradeLogHtml();
  else if (sub === "encounter") pane = forceHtml(p.name);
  else pane = giveHtml(p);
  const myLevel = staffLevel();
  const theirLevel = p.isAdmin ? 3 : p.staff === "globalmod" ? 2 : p.staff === "mod" ? 1 : 0;
  const modOff = theirLevel >= myLevel ? ` disabled title="${p.isAdmin ? "Admins can't be moderated" : "Staff of your rank or higher can't be moderated"}"` : "";
  // The admin's Rank control: Player / Moderator / Global Moderator (Gold Membership is under 🎁 Give).
  const rankGroup = !staffOnly() && !p.isAdmin ? `<div class="pn-dev-group"><span>Rank</span>
        <select class="pn-dev-input pn-dev-staff">${[["", "Player"], ["mod", "Chat Moderator"], ["globalmod", "Global Moderator"]].map(([v, l]) => `<option value="${v}"${(p.staff ?? "") === v ? " selected" : ""}>${l}</option>`).join("")}</select>
        <button class="pn-dev-btn green" data-staff>Set rank</button></div>` : "";
  // Sponsor (server sponsor.ts): purple name + the Discord Sponsor role. Automatic at $1,000 of real
  // money spent; an admin can also set it by hand either way.
  const sp = p.sponsor;
  const sponsorGroup = !staffOnly() && sp ? `<div class="pn-dev-group"><span>Sponsor ${sp.active ? "💜" : ""}</span>
        <select class="pn-dev-input pn-dev-sponsor">${[["auto", `Automatic ($1,000+)`], ["on", "Sponsor"], ["off", "Not a Sponsor"]].map(([v, l]) => `<option value="${v}"${sp.mode === v ? " selected" : ""}>${l}</option>`).join("")}</select>
        <button class="pn-dev-btn green" data-sponsor>Set</button>
        <small class="pn-dev-sponsor-note">${typeof sp.usd === "number" ? `Spent $${sp.usd.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : ""}${sp.discord ? ` · Discord: ${esc(sp.discord)}` : " · Discord not linked"}</small></div>` : "";
  return `<div class="pn-dev-main">
    <div class="pn-dev-head">
      <div class="pn-dev-avatar">${lead ? `<img src="${sprite(lead)}" alt="" onerror="this.style.visibility='hidden'"/>` : "?"}</div>
      <div class="pn-dev-who"><h2>${esc(p.name)}</h2><div class="pn-dev-chips">${chips}</div>
        <div class="pn-dev-meta">${p.wallet ? `<span title="${esc(p.wallet)}">👛 ${esc(shortWallet(p.wallet))}</span><button class="pn-dev-link" data-copy>copy</button>` : ""}
        ${p.createdAt ? `<span>· joined ${esc(p.createdAt.slice(0, 10))}</span>` : ""}${p.clan ? `<span>· clan ${esc(p.clan)}</span>` : ""}</div></div>
      <button class="pn-dev-btn ghost" data-refresh title="Reload this trainer">↻</button>
    </div>
    <div class="pn-dev-tiles">
      <div${staffOnly() ? "" : ` class="pn-dev-tilebtn" data-sub="give" title="Give or set"`}><span>Money</span><b>${money(p.money)}</b></div><div${staffOnly() ? "" : ` class="pn-dev-tilebtn" data-sub="give" title="Give or set"`}><span>PP</span><b>${p.pp.toLocaleString("en-US")}</b></div>
      <div${staffOnly() ? "" : ` class="pn-dev-tilebtn" data-sub="give" title="Give or set"`}><span>Credits</span><b>${p.credits.toLocaleString("en-US")}</b></div><div><span>Pokédex</span><b>${p.caught}</b></div>
    </div>
    <div class="pn-dev-actions">
      <div class="pn-dev-group"><span>Moderate</span>
        <select class="pn-dev-input pn-dev-dur"${modOff}><option value="10">10 minutes</option><option value="60" selected>1 hour</option><option value="1440">1 day</option><option value="10080">7 days</option><option value="0">Forever</option></select>
        ${p.mutedUntil > now ? `<button class="pn-dev-btn" data-mod="unmute"${modOff}>🔊 Unmute</button>` : `<button class="pn-dev-btn amber" data-mod="mute"${modOff}>🔇 Mute</button>`}
        <button class="pn-dev-btn amber${armed === "mod:kick" ? " armed" : ""}" data-mod="kick"${modOff}${p.online ? "" : " disabled"}>${armLabel("mod:kick", "⚡ Kick")}</button>
        ${p.bannedUntil > now ? `<button class="pn-dev-btn green" data-mod="unban"${modOff}>✅ Unban</button>` : `<button class="pn-dev-btn red${armed === "mod:ban" ? " armed" : ""}" data-mod="ban"${modOff}>${armLabel("mod:ban", "⛔ Ban")}</button>`}
      </div>
      ${rankGroup}${sponsorGroup}
      <div class="pn-dev-group"><span>Go</span>
        <button class="pn-dev-btn" data-go="tp"${p.online ? "" : " disabled"}>📍 Teleport to</button>
        <button class="pn-dev-btn" data-go="dm"${p.online ? "" : " disabled"}>💬 Whisper</button>
      </div>
    </div>
    <div class="pn-dev-subtabs">${tabs.map(([k, l]) => `<button class="${sub === k ? "on" : ""}" data-sub="${k}">${l}</button>`).join("")}</div>
    <div class="pn-dev-pane">${pane}</div>
  </div>`;
}

// --- Server / Events / Tools / Log ---------------------------------------------------------------
const MODE_NAME: Record<string, string> = { casual: "Challenge", ranked: "Battle Queue (Ranked)", random: "Battle Queue (Random)", tournament: "Tournament", clanwar: "Clan War" };
/** What is being fought right now (refreshed with the rest of the page, every 5 seconds). */
function liveHtml(): string {
  const l = stats?.live;
  if (!l) return "";
  const wagers = l.matches.filter((m) => m.staked);
  const row = (m: NonNullable<Stats["live"]>["matches"][number]) => `<div class="pn-dev-kv"><span>${m.staked ? `<b style="color:#ffd36a">Wager</b>` : esc(MODE_NAME[m.mode] ?? m.mode)}</span><b>${esc(m.a)} vs ${esc(m.b)} · turn ${m.turns}</b></div>`;
  return `<div class="pn-dev-card"><h4>Battles in progress</h4>
        <div class="pn-dev-kv"><span>Wager battles</span><b style="color:${wagers.length ? "#ffd36a" : "inherit"}">${wagers.length}</b></div>
        <div class="pn-dev-kv"><span>Other player-vs-player matches</span><b>${l.matches.length - wagers.length + l.multi}</b></div>
        <div class="pn-dev-kv"><span>Wild and trainer battles</span><b>${l.battles}</b></div>
        ${[...wagers, ...l.matches.filter((m) => !m.staked)].slice(0, 12).map(row).join("")}
        <p>Closing the game or starting maintenance calls every match in progress off with no result: wager stakes go back to both trainers, and no rating changes.</p>
      </div>`;
}
function serverHtml(): string {
  const s = stats;
  const up = s ? `${Math.floor(s.uptimeS / 86400)}d ${Math.floor((s.uptimeS % 86400) / 3600)}h ${Math.floor((s.uptimeS % 3600) / 60)}m` : "…";
  const memPct = s ? Math.round(((s.totalMb - s.freeMb) / s.totalMb) * 100) : 0;
  return `<div class="pn-dev-scroll">
    <div class="pn-dev-tiles big">
      <div><span>Online now</span><b>${s?.online ?? "…"}</b></div><div><span>Accounts</span><b>${s?.accounts ?? "…"}</b></div>
      <div><span>Banned</span><b>${s?.banned ?? "…"}</b></div><div><span>Muted</span><b>${s?.muted ?? "…"}</b></div>
    </div>
    <div class="pn-dev-cards">
      <div class="pn-dev-card"><h4>Server</h4>
        <div class="pn-dev-kv"><span>Up for</span><b>${up}</b></div>
        <div class="pn-dev-kv"><span>Game uses</span><b>${s ? `${s.rssMb} MB` : "…"}</b></div>
        <div class="pn-dev-kv"><span>Machine memory</span><b>${s ? `${s.freeMb} MB free of ${s.totalMb}` : "…"}</b></div>
        <div class="pn-dev-bar"><div style="width:${memPct}%" class="${memPct > 85 ? "hot" : ""}"></div></div>
        <div class="pn-dev-kv"><span>CPU load</span><b>${s ? s.load.toFixed(2) : "…"}</b></div>
        <div class="pn-dev-kv"><span>Server owns inventories</span><b>${s ? (s.owns ? "yes" : "no") : "…"}</b></div>
        <div class="pn-dev-kv"><span>Node</span><b>${esc(s?.node ?? "…")}</b></div>
      </div>
      ${liveHtml()}
      <div class="pn-dev-card"><h4>Game open / closed</h4>
        <p>Closed: players who press Play see an <b>Opening soon</b> screen and can't come in. Admins and Global Moderators still can. One click each way. If it is closed when $PLAY launches, the launch watcher opens it by itself (so does Go live by hand).</p>
        <div class="pn-dev-kv"><span>Status</span><b style="color:${maint?.on && maint.closed ? "#ffd36a" : "inherit"}">${!maint ? "…" : maint.on && maint.closed ? `CLOSED since ${new Date(maint.since).toLocaleString()}${maint.by ? `, by ${esc(maint.by)}` : ""}` : maint.on ? "Under maintenance (end that first)" : "Open"}</b></div>
        ${maint?.on && maint.closed ? `<button class="pn-dev-btn green" data-gate="open">Open the game</button>`
          : maint && !maint.on ? `<button class="pn-dev-btn red" data-gate="close">Close the game</button>` : ""}
        <button class="pn-dev-btn" data-gate="preview">Preview the screen</button></div>
      ${maint?.on && maint.closed ? "" : `<div class="pn-dev-card"><h4>Maintenance mode</h4>
        <p>While it is on, only admins and Global Moderators can be in the game. Everyone else is sent to the maintenance screen and stays there until you switch it off. It stays on through restarts and releases.</p>
        <div class="pn-dev-kv"><span>Status</span><b style="color:${maint?.on ? "#ff8a7a" : "inherit"}">${!maint ? "…" : maint.on ? `ON since ${new Date(maint.since).toLocaleString()}${maint.by ? `, by ${esc(maint.by)}` : ""}` : "Off"}</b></div>
        ${maint?.on
          ? `${maint.message ? `<div class="pn-dev-kv"><span>Line on the screen</span><b>${esc(maint.message)}</b></div>` : ""}
             <button class="pn-dev-btn${armed === "maintoff" ? " armed" : ""}" data-maint="off">${armLabel("maintoff", "End maintenance")}</button>`
          : `<textarea class="pn-dev-input pn-dev-maintmsg" maxlength="200" placeholder="Optional line for the screen, e.g. Back around 18:00 UTC."></textarea>
             <button class="pn-dev-btn red${armed === "mainton" ? " armed" : ""}" data-maint="on">${armLabel("mainton", "Start maintenance")}</button>`}
        <button class="pn-dev-btn" data-maint="preview">Preview the screen</button></div>`}
      <div class="pn-dev-card"><h4>Announcement</h4><p>A red line in every player's chat.</p>
        <textarea class="pn-dev-input pn-dev-ann" maxlength="200" placeholder="e.g. Server restart in 5 minutes!"></textarea>
        <button class="pn-dev-btn red${armed === "announce" ? " armed" : ""}" data-announce>${armLabel("announce", "Send to everyone")}</button></div>
    </div></div>`;
}
const ev = (title: string, desc: string, inner: string) => `<div class="pn-dev-card"><h4>${title}</h4><p>${desc}</p>${inner}</div>`;

// --- Events: everything that can be running, with Start and Stop -----------------------------------
interface Timed { map: string; until: number }
interface EvState {
  now: number; swarms: Timed[]; goldrush: Timed[]; x2: { shiny: boolean; legend: boolean };
  season: { season: string; until: number } | null; blessings: { drop: number; world: { until: number; stacks: number } };
  altars: Record<"exp" | "fishing" | "mining", { amount: number; until: number }>; boosts: { honey: Timed[]; lure: Timed[] };
  chests: { id: number; map: string; region: string; x: number; y: number; until: number }[];
  war: { tier: string; name: string; end: number } | null; tour: { format: string; name: string; phase: string; start: number; entrants: number } | null;
  auto: { swarm: boolean; goldrush: boolean; chest: boolean };
  options: { swarmMaps: string[]; goldRushAreas: string[]; chestMaps: string[]; seasons: string[]; warTiers: { id: string; name: string }[]; tourFormats: { id: string; name: string }[] };
}
let evs: EvState | null = null;
let evSkew = 0; // the server's clock minus ours, so "time left" is right whatever this PC's clock says
const serverNow = () => Date.now() + evSkew;
const tl = (until: number) => {
  const ms = until - serverNow();
  if (ms <= 0) return "ending";
  const m = Math.ceil(ms / 60_000);
  return m >= 120 ? `${Math.floor(m / 60)} h ${m % 60} min left` : `${m} min left`;
};
/** " · next: in 3 h 20 min" for an automatic event's next time (nothing when it is not set yet). */
const nextIn = (at?: number) => (at && at > serverNow() ? ` · next: in ${tl(at).replace(" left", "")}` : "");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pill = (on: boolean, text = on ? "Running" : "Off") => `<span class="pn-dev-pill${on ? " on" : ""}">${on ? "●" : "○"} ${esc(text)}</span>`;
const opts = (list: string[], none?: string) => `${none ? `<option value="">${esc(none)}</option>` : ""}${list.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join("")}`;
const minsBox = (f: string, v: number, title = "Minutes") => `<input class="pn-dev-input w70" data-f="${f}" type="number" min="1" value="${v}" title="${title}"/><span class="pn-dev-unit">min</span>`;
const running = (rows: { label: string; sub: string; stop: string }[]) => rows.length
  ? `<div class="pn-dev-live">${rows.map((r) => `<div class="pn-dev-liverow"><span class="pn-dev-dot live"></span><b>${esc(r.label)}</b><small>${esc(r.sub)}</small><button class="pn-dev-btn small red" ${r.stop}>Stop</button></div>`).join("")}</div>`
  : "";
const evCard = (title: string, state: string, desc: string, inner: string, live = false) =>
  `<div class="pn-dev-card${live ? " live" : ""}"><div class="pn-dev-cardh"><h4>${title}</h4>${state}</div><p>${desc}</p>${inner}</div>`;

/** The Fishing Contest: start or end it, pick the pool and legendary, and set the podium's prizes. */
function fishCard(e: EvState): string {
  const f = (e as any).fish as { until: number; poolName: string; legend: string; entrants: number; top: { name: string; label: string; rarity: string; shiny: boolean }[]; pools: string[]; nextPrizes: { item: string; qty: number }[][] } | undefined;
  if (!f) return "";
  const on = f.until > serverNow();
  const prize = (i: number) => (f.nextPrizes?.[i] ?? []).map((p) => (p.qty > 1 ? `${p.qty}x ${p.item}` : p.item)).join(", ");
  const lead = f.top[0];
  const prizeRow = (i: number, label: string) => `<div class="pn-dev-rowf"><span class="pn-dev-unit">${label}</span><input class="pn-dev-input" data-f="fc_p${i}" value="${esc(prize(i))}" placeholder="e.g. 5x Master Ball, Rare Candy"/><button class="pn-dev-btn small" data-evk="fishcontest" data-act="prize" data-place="${i}">Save</button></div>`;
  return evCard("Fishing Contest", pill(on, on ? `${f.poolName} · ${cap(f.legend)}` : "Off"),
    on ? `${tl(f.until)}. ${f.entrants} with a catch${lead ? `, ${esc(lead.name)} leads with ${lead.shiny ? "Shiny " : ""}${esc(lead.label)}` : ""}.` : `An hour at Angler's Lake: the rarest catch wins. ${(f as any).auto ? ((f as any).nextAt > serverNow() ? `Next automatic one: in ${tl((f as any).nextAt).replace(" left", "")}.` : "Starts by itself once a day, at a random time.") : "Automatic contests are paused."}`,
    (on ? `<button class="pn-dev-btn red" data-evk="fishcontest" data-act="stop">End it now (the winner gets the pack)</button>`
      : `<div class="pn-dev-rowf"><select class="pn-dev-input" data-f="fc_pool"><option value="">Pool: next in turn</option>${f.pools.map((n, i) => `<option value="${i}">${esc(n)}</option>`).join("")}</select>
           <select class="pn-dev-input" data-f="fc_legend"><option value="">Legend: next in turn</option><option value="suicune">Suicune</option><option value="manaphy">Manaphy</option></select>${minsBox("fc_min", 60)}</div>
         <button class="pn-dev-btn green" data-evk="fishcontest" data-act="start" data-mins="fc_min">Start a Fishing Contest</button>`)
    + `<p>One winner: the catch with the longest odds (first to catch it, if two are equal). The winner gets a $50 Collector Crypt pack (Pack Prizes tab). Extra items for the winner's Item Box, if you like:</p>${prizeRow(0, "Items")}`, on);
}

function eventsHtml(): string {
  const e = evs;
  if (!e) return `<div class="pn-dev-scroll"><div class="pn-dev-empty">Loading what is running…</div></div>`;
  const o = e.options;
  const now = serverNow();
  const live = (t: number) => t > now;
  const count = e.swarms.length + e.goldrush.length + (e.x2.shiny ? 1 : 0) + (e.x2.legend ? 1 : 0) + (e.season ? 1 : 0) + (live(e.blessings.drop) ? 1 : 0)
    + (live(e.blessings.world.until) ? 1 : 0) + (["exp", "fishing", "mining"] as const).filter((k) => live(e.altars[k].until)).length
    + e.boosts.honey.length + e.boosts.lure.length + e.chests.length + (e.war ? 1 : 0) + (e.tour ? 1 : 0);
  const altarRow = (k: "exp" | "fishing" | "mining", label: string, effect: string) => {
    const a = e.altars[k], on = live(a.until);
    return `<div class="pn-dev-toggle"><div><b>${label}</b><small>${effect} · ${on ? tl(a.until) : `pot ₽${a.amount.toLocaleString("en-US")}`}</small></div>
      ${on ? `<button class="pn-dev-btn small red" data-evk="altar" data-altar="${k}" data-act="stop">Stop</button>` : `${minsBox(`alt_${k}`, 60)}<button class="pn-dev-btn small green" data-evk="altar" data-altar="${k}" data-act="start" data-mins="alt_${k}">Start</button>`}</div>`;
  };
  const switchRow = (label: string, sub: string, on: boolean, attrs: string) =>
    `<div class="pn-dev-toggle"><div><b>${label}</b><small>${sub}</small></div><button class="pn-dev-switch${on ? " on" : ""}" ${attrs} data-act="${on ? "stop" : "start"}" title="${on ? "Turn off" : "Turn on"}"><i></i></button></div>`;
  return `<div class="pn-dev-scroll">
    <div class="pn-dev-logbar"><span>${count ? `<b class="pn-dev-livecount">● ${count} running now</b>` : "Nothing is running right now."}</span><button class="pn-dev-btn ghost" data-evrefresh>↻ Refresh</button></div>
    <div class="pn-dev-sech"><h3>Daily events</h3><small>Once a day each, by themselves. The one winner gets a $50 Collector Crypt pack.</small></div>
    <div class="pn-dev-cards">
    ${fishCard(e)}
    ${evCard("Gold Rush", pill(e.goldrush.length > 0), "Rocks turn to Gold and the Regis appear twice as often.",
      running(e.goldrush.map((s) => ({ label: s.map, sub: tl(s.until), stop: `data-evk="goldrush" data-act="stop" data-map="${esc(s.map)}"` })))
      + `<div class="pn-dev-rowf"><select class="pn-dev-input" data-f="gr_map">${opts(o.goldRushAreas, "🎲 Random cave")}</select>${minsBox("gr_min", 60)}</div>
         <button class="pn-dev-btn green" data-evk="goldrush" data-act="start" data-mapf="gr_map" data-mins="gr_min">Start a Gold Rush</button>`, e.goldrush.length > 0)}
    </div>
    <div class="pn-dev-sech"><h3>Competitions</h3><small>Tournaments and Clan Wars run on their own schedule; start or end one by hand here.</small></div>
    <div class="pn-dev-cards">
    ${evCard("Tournament", pill(!!e.tour, e.tour ? `${e.tour.name} · ${e.tour.phase === "signup" ? "sign-up" : "playing"}` : "Off"),
      e.tour ? (e.tour.phase === "signup" ? `${e.tour.entrants} signed up · starts in ${tl(e.tour.start).replace(" left", "")}.` : `Being played · ${e.tour.entrants} still in. Cancelling ends the matches with no result.`) : "Sign-up from the Battle Queue window.",
      e.tour ? `<button class="pn-dev-btn red${armed === "tour" ? " armed" : ""}" data-evk="tour" data-act="stop">${armLabel("tour", "Cancel the tournament")}</button>`
        : `<div class="pn-dev-rowf"><select class="pn-dev-input" data-f="to_fmt">${o.tourFormats.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select>${minsBox("to_min", 10, "Minutes until it starts")}</div>
           <button class="pn-dev-btn green" data-evk="tour" data-act="start" data-mins="to_min">Open sign-up</button>`, !!e.tour)}
    ${evCard("Clan War", pill(!!e.war, e.war ? e.war.name : "Off"), e.war ? `Ends: ${tl(e.war.end)}.` : "Clans fight for points and Clan War Tokens.",
      e.war ? `<button class="pn-dev-btn red${armed === "war" ? " armed" : ""}" data-evk="war" data-act="stop">${armLabel("war", "End the war now")}</button>`
        : `<div class="pn-dev-rowf"><select class="pn-dev-input" data-f="wa_tier">${o.warTiers.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select>${minsBox("wa_min", 40)}</div>
           <button class="pn-dev-btn green" data-evk="war" data-act="start" data-mins="wa_min">Start a Clan War</button>`, !!e.war)}
    </div>
    <div class="pn-dev-sech"><h3>Boosts for everyone</h3><small>Better odds, EXP or drops for the whole server.</small></div>
    <div class="pn-dev-cards">
    ${evCard("x2 Events", pill(e.x2.shiny || e.x2.legend), "On until you turn them off. Saved across restarts.",
      switchRow("x2 Shiny", "Double shiny odds (and shiny mounts)", e.x2.shiny, `data-evk="x2shiny"`)
      + switchRow("x2 Legendary", "Double legendary odds", e.x2.legend, `data-evk="x2legend"`), e.x2.shiny || e.x2.legend)}
    ${evCard("Blessings", pill(live(e.blessings.drop) || live(e.blessings.world.until)), "For every player at once.",
      `<div class="pn-dev-toggle"><div><b>Drop Rate</b><small>${live(e.blessings.drop) ? `2× item drops · ${tl(e.blessings.drop)}` : "2× item drops"}</small></div>
        ${live(e.blessings.drop) ? `<button class="pn-dev-btn small red" data-evk="drop" data-act="stop">Stop</button>` : `${minsBox("dr_min", 60)}<button class="pn-dev-btn small green" data-evk="drop" data-act="start" data-mins="dr_min">Start</button>`}</div>
       <div class="pn-dev-toggle"><div><b>World Blessing</b><small>${live(e.blessings.world.until) ? `+${e.blessings.world.stacks * 5}% EXP · ${tl(e.blessings.world.until)}` : "+5% EXP per stack, up to +100%"}</small></div>
        ${live(e.blessings.world.until) ? `<button class="pn-dev-btn small red" data-evk="world" data-act="stop">Stop</button>` : ""}</div>
       ${live(e.blessings.world.until) ? "" : `<div class="pn-dev-rowf"><input class="pn-dev-input w70" data-f="wb_stacks" type="number" min="1" max="20" value="4" title="Stacks (1-20)"/><span class="pn-dev-unit">stacks</span>${minsBox("wb_min", 60)}<button class="pn-dev-btn small green" data-evk="world" data-act="start" data-mins="wb_min">Start</button></div>`}`,
      live(e.blessings.drop) || live(e.blessings.world.until))}
    ${evCard("Altars", pill((["exp", "fishing", "mining"] as const).some((k) => live(e.altars[k].until))), "Bless an altar without filling its pot (the pot is kept).",
      altarRow("exp", "Experience", "2× EXP") + altarRow("fishing", "Fishing", "2× Fishing XP") + altarRow("mining", "Mining", "2× Mining XP"),
      (["exp", "fishing", "mining"] as const).some((k) => live(e.altars[k].until)))}
    ${evCard("Honey & Shiny Lure", pill(e.boosts.honey.length + e.boosts.lure.length > 0), "One map: more wild Pokémon (Honey) or more shinies (Lure).",
      running([...e.boosts.honey.map((b) => ({ label: `🍯 ${b.map}`, sub: tl(b.until), stop: `data-evk="honey" data-act="stop" data-map="${esc(b.map)}"` })),
        ...e.boosts.lure.map((b) => ({ label: `✨ ${b.map}`, sub: tl(b.until), stop: `data-evk="lure" data-act="stop" data-map="${esc(b.map)}"` }))])
      + `<div class="pn-dev-rowf"><select class="pn-dev-input w-auto" data-f="bo_kind"><option value="honey">🍯 Honey</option><option value="lure">✨ Shiny Lure</option></select><input class="pn-dev-input" data-f="bo_map" placeholder="Map, e.g. Route 1"/></div>
         <div class="pn-dev-rowf">${minsBox("bo_min", 60)}<button class="pn-dev-btn green" data-evk="boost" data-act="start" data-mins="bo_min">Start</button></div>`,
      e.boosts.honey.length + e.boosts.lure.length > 0)}
    </div>
    <div class="pn-dev-sech"><h3>In the world</h3><small>Things that appear on the maps.</small></div>
    <div class="pn-dev-cards">
    ${evCard("Swarm", pill(e.swarms.length > 0, e.swarms.length > 1 ? `${e.swarms.length} running` : undefined), "A route taken over by rarer Pokémon.",
      running(e.swarms.map((s) => ({ label: s.map, sub: tl(s.until), stop: `data-evk="swarm" data-act="stop" data-map="${esc(s.map)}"` })))
      + `<div class="pn-dev-rowf"><select class="pn-dev-input" data-f="sw_map">${opts(o.swarmMaps, "🎲 Random route")}</select>${minsBox("sw_min", 120)}</div>
         <button class="pn-dev-btn green" data-evk="swarm" data-act="start" data-mapf="sw_map" data-mins="sw_min">Start a Swarm</button>`, e.swarms.length > 0)}
    ${evCard("Treasure Chests", pill(e.chests.length > 0, e.chests.length ? `${e.chests.length} out` : "None out"), "Opened with a Treasure Key by whoever finds them first.",
      running(e.chests.map((c) => ({ label: c.map, sub: `${c.x},${c.y} · ${tl(c.until)}`, stop: `data-evk="chest" data-act="stop" data-id="${c.id}"` })))
      + `<div class="pn-dev-rowf"><select class="pn-dev-input" data-f="ch_map">${opts(o.chestMaps, "🎲 Random place")}</select><button class="pn-dev-btn green" data-evk="chest" data-act="start" data-mapf="ch_map">Drop</button></div>
         ${e.chests.length > 1 ? `<button class="pn-dev-btn red${armed === "chests" ? " armed" : ""}" data-evk="chest" data-act="stopall">${armLabel("chests", "Remove all chests")}</button>` : ""}`, e.chests.length > 0)}
    ${evCard("Seasonal event", pill(!!e.season, e.season ? cap(e.season.season) : "Off"), e.season ? (e.season.until ? `Closes by itself: ${tl(e.season.until)}.` : "Open until you close it.") : "Opens the season's maps, items and notices.",
      e.season ? `<button class="pn-dev-btn red" data-evk="season" data-act="stop">Close ${esc(cap(e.season.season))}</button>`
        : `<div class="pn-dev-rowf"><select class="pn-dev-input" data-f="se_season">${opts(o.seasons)}</select><input class="pn-dev-input w70" data-f="se_hours" type="number" min="0" placeholder="∞" title="Hours (empty = until you close it)"/><span class="pn-dev-unit">h</span></div>
           <button class="pn-dev-btn green" data-evk="season" data-act="start">Open the season</button>`, !!e.season)}
    </div>
    <div class="pn-dev-sech"><h3>Schedule</h3><small>What the game starts by itself.</small></div>
    <div class="pn-dev-cards">
    ${evCard("Automatic events", pill(!e.auto.swarm && !e.auto.goldrush && !e.auto.chest, !e.auto.swarm && !e.auto.goldrush && !e.auto.chest ? "All on" : "Some paused"),
      "The game starts these by itself. A pause stays until you resume it.",
      switchRow("Swarms", "Every 3–6 hours", !e.auto.swarm, `data-evk="auto" data-which="swarm"`)
      + switchRow("Gold Rushes", `Once a day, at a random time${nextIn((e as any).autoNext?.goldrush)}`, !e.auto.goldrush, `data-evk="auto" data-which="goldrush"`)
      + switchRow("Treasure Chests", "Every 1–2 hours", !e.auto.chest, `data-evk="auto" data-which="chest"`)
      + ((e as any).fish ? switchRow("Fishing Contest", `Once a day, at a random time${nextIn((e as any).autoNext?.fish)}`, !!(e as any).fish.auto, `data-evk="auto" data-which="fish"`) : ""))}
    </div>
  </div>`;
}
function toolsHtml(): string {
  return `<div class="pn-dev-scroll"><div class="pn-dev-cards">
    ${ev("Quick", "Things for yourself.", `<div class="pn-dev-rowf wrap"><button class="pn-dev-btn green" data-cmd="/heal">Heal party</button><button class="pn-dev-btn" data-cmd="/wtw">Walk through walls</button></div>
      <div class="pn-dev-rowf wrap"><span class="pn-dev-lbl">Speed</span><button class="pn-dev-btn" data-cmd="/speed 1.5">1.5×</button><button class="pn-dev-btn" data-cmd="/speed 2">2×</button><button class="pn-dev-btn" data-cmd="/speed off">Normal</button></div>`)}
    ${ev("Your view", "Only you see these. Nothing changes for players.", `<div class="pn-dev-kv"><span>Names above trainers and NPCs</span><b>${namesHiddenWanted() ? "Hidden" : "Shown"}</b></div>
      <div class="pn-dev-rowf wrap"><button class="pn-dev-btn" data-names>${namesHiddenWanted() ? "Show names" : "Hide names"}</button><button class="pn-dev-btn" data-spectate-here title="Opens a new tab that watches this map. Nobody sees a spectator.">Spectate this map</button></div>
      <p>To spectate another map, pick it on the Teleport page and press Spectate. Close the tab to stop.</p>`)}
    ${ev("Catch / Encounter", "Into your party, or as your next wild one.", `<div class="pn-dev-rowf"><input class="pn-dev-input" data-f="cmon" placeholder="Species"/><input class="pn-dev-input w70" data-f="clv" type="number" value="50" title="Level"/></div>
      <div class="pn-dev-rowf"><label class="pn-dev-check"><input type="checkbox" data-f="cshiny"/> Shiny</label><button class="pn-dev-btn green" data-ev="catch">Catch</button><button class="pn-dev-btn" data-ev="encounter">Next encounter</button></div>`)}
    ${ev("Yourself", "Items, money and PP for you.", `<div class="pn-dev-rowf"><input class="pn-dev-input" data-f="sitem" placeholder="Item"/><input class="pn-dev-input w70" data-f="sqty" type="number" value="1"/><button class="pn-dev-btn green" data-ev="give">Give</button></div>
      <div class="pn-dev-rowf"><input class="pn-dev-input" data-f="smon" type="number" placeholder="Money"/><button class="pn-dev-btn" data-ev="money">Set</button></div>
      <div class="pn-dev-rowf"><input class="pn-dev-input" data-f="spp" type="number" placeholder="PP"/><button class="pn-dev-btn" data-ev="pp">Add</button></div>`)}
    ${ev("Admin Item Shop", "Every item, free.", `<div class="pn-dev-rowf wrap"><button class="pn-dev-btn green" data-shop>Open the shop</button><button class="pn-dev-btn" data-cmd="/jackpot">Next spin = jackpot</button></div>`)}
  </div></div>`;
}
const MOD_KINDS: [string, string, (a: string) => boolean][] = [
  ["all", "All", () => true],
  ["mutes", "🔇 Mutes", (a) => a === "mute" || a === "unmute"],
  ["auto", "🤖 Auto-mutes", (a) => a === "automute"],
  ["bans", "⛔ Bans", (a) => a === "ban" || a === "unban"],
  ["kicks", "👢 Kicks", (a) => a === "kick"],
  ["blocked", "🚫 Blocked messages", (a) => a === "blocked"],
  ["flagged", "🕵 Bot flags", (a) => a === "flagged"],
];
const MOD_LABEL: Record<string, string> = { mute: "Muted", unmute: "Unmuted", ban: "Banned", unban: "Unbanned", kick: "Kicked", automute: "Auto-muted", blocked: "Blocked", flagged: "Flagged" };
function modHtml(): string {
  const fmt = (t: number) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const test = MOD_KINDS.find(([k]) => k === modFilter)?.[2] ?? (() => true);
  const q = modQuery.trim().toLowerCase();
  const rows = modRows.filter((r) => test(r.action) && (!q || r.target.toLowerCase().includes(q) || r.by.toLowerCase().includes(q)));
  return `<div class="pn-dev-scroll"><div class="pn-dev-logbar"><span>${rows.length} of the last ${modRows.length} moderation events · newest first</span><button class="pn-dev-btn ghost" data-reloadmod>↻ Refresh</button></div>
    <div class="pn-dev-modbar">${MOD_KINDS.map(([k, l]) => `<button class="pn-dev-btn ghost${modFilter === k ? " on" : ""}" data-modf="${k}">${l}</button>`).join("")}
      <input class="pn-dev-modq" placeholder="Search a player or staff name" value="${esc(modQuery)}"></div>
    ${rows.length ? rows.map((r) => `<div class="pn-dev-logrow pn-dev-modrow"><time>${fmt(r.at)}</time><span class="pn-dev-modact ${esc(r.action)}">${MOD_LABEL[r.action] ?? esc(r.action)}</span><b>${esc(r.target)}</b><span>${r.by === "Auto" ? "by the chat filter" : r.by === "Bot watch" ? "by the bot watch, please check" : "by " + esc(r.by)}${r.detail ? " · " + esc(r.detail) : ""}</span></div>`).join("")
      : `<div class="pn-dev-empty">${modRows.length ? "Nothing matches." : "Nothing yet. Mutes, bans, kicks, automatic spam mutes, blocked links or contract addresses, and bot-watch flags show up here."}</div>`}</div>`;
}

function logHtml(): string {
  const fmt = (t: number) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return `<div class="pn-dev-scroll"><div class="pn-dev-logbar"><span>The last ${logRows.length} admin actions · newest first</span><button class="pn-dev-btn ghost" data-reloadlog>↻ Refresh</button></div>
    ${logRows.length ? logRows.map((r) => `<div class="pn-dev-logrow"><time>${fmt(r.at)}</time><b>${esc(r.admin)}</b><span>${esc(r.text)}</span></div>`).join("") : `<div class="pn-dev-empty">Nothing yet. Bans, mutes, gifts and edits show up here.</div>`}</div>`;
}

// --- the window ------------------------------------------------------------------------------------
// The pages, grouped by what they are for (the owner, 2026-12-24: one row of twelve tabs had "become a
// chaos"). Each: its id, its name in the menu, and the line under its title.
const NAV: { title: string; tabs: [Tab, string, string][] }[] = [
  { title: "Players", tabs: [
    ["players", "Players", "Find a trainer: their Pokémon, items and balances, and mute, kick or ban."],
    ["give", "Give", "Send items, money or Pokémon to a trainer."],
    ["moderation", "Moderation", "Mutes, bans, kicks, and what the chat filter and the bot watch caught."],
  ] },
  { title: "World", tabs: [
    ["events", "Events", "Everything that can be running, with Start and Stop. It reaches every player."],
    ["eventeditor", "Event Editor", "Set up the seasonal event."],
    ["teleport", "Teleport", "Go to any map."],
    ["tools", "My tools", "Shortcuts for your own character."],
  ] },
  { title: "Economy", tabs: [
    ["creditshop", "Credit Shop", "What the Credit Shop sells, and for how much."],
    ["packprizes", "Pack Prizes", "Collector Crypt packs: the prize pack, what is owed, and gifting one."],
    ["play", "$PLAY", "The token: its mint, the burns and the players' escrow."],
  ] },
  { title: "Server", tabs: [
    ["server", "Status", "How the game server is doing, and a message to everyone."],
    ["log", "Log", "What admins did, newest first."],
  ] },
];
let paintedTab = ""; // the tab the last paint drew
function paint() {
  if (!wrap) return;
  const active = document.activeElement as HTMLInputElement | null;
  const focusSel = active && wrap.contains(active) ? (active.classList.contains("pn-dev-q") ? ".pn-dev-q" : active.classList.contains("pn-dev-pcf") ? ".pn-dev-pcf" : active.classList.contains("pn-dev-actq") ? ".pn-dev-actq" : "") : "";
  const paneScroll = wrap.querySelector<HTMLElement>(".pn-dev-pane")?.scrollTop ?? 0;
  const listScroll = wrap.querySelector<HTMLElement>(".pn-dev-plist")?.scrollTop ?? 0;
  // The long tabs (Credit Shop, Event Editor) scroll in their own box: a repaint of the SAME tab keeps its place.
  const bodyScroll = paintedTab === tab ? wrap.querySelector<HTMLElement>(".pn-dev-scroll")?.scrollTop ?? 0 : 0;
  const annText = wrap.querySelector<HTMLTextAreaElement>(".pn-dev-ann")?.value ?? "";
  const maintText = wrap.querySelector<HTMLTextAreaElement>(".pn-dev-maintmsg")?.value ?? "";
  if (staffOnly()) tab = "players";
  const page = NAV.flatMap((g) => g.tabs).find((t) => t[0] === tab) ?? NAV[0].tabs[0];
  redraw(wrap, `<div class="pn-dev${staffOnly() ? " pn-dev-staffmode" : ""}">
    <aside class="pn-dev-nav">
      <div class="pn-dev-title"><b>Dev Panel</b><span>admins only</span></div>
      ${NAV.map((g) => `<div class="pn-dev-navh">${g.title}</div>${g.tabs.map(([k, l]) => `<button class="${tab === k ? "on" : ""}" data-tab="${k}">${l}</button>`).join("")}`).join("")}
    </aside>
    <div class="pn-dev-frame">
      <div class="pn-dev-title"><div>${staffOnly() ? "<b>Staff Panel</b><span>Global moderators: find a trainer, mute, kick or ban.</span>" : `<b>${page[1]}</b><span>${page[2]}</span>`}</div>
        <button class="pn-dev-x" data-close title="Close (Esc)">✕</button></div>
      <div class="pn-dev-body${tab === "players" ? " split" : ""}">${tab === "players" ? listHtml() + detailHtml() : tab === "give" ? giveTabHtml() : tab === "server" ? serverHtml() : tab === "events" ? eventsHtml() : tab === "eventeditor" ? eventEditorHtml(armLabel) : tab === "creditshop" ? creditEditorHtml(armLabel) : tab === "packprizes" ? packPrizesHtml() : tab === "play" ? playTabHtml(armLabel) : tab === "teleport" ? tpHtml() : tab === "tools" ? toolsHtml() : tab === "moderation" ? modHtml() : logHtml()}</div>
      <div class="pn-dev-status"></div>
    </div>
  </div>`);
  paintStatus();
  wire();
  const pane = wrap.querySelector<HTMLElement>(".pn-dev-pane"); if (pane) pane.scrollTop = paneScroll;
  const list = wrap.querySelector<HTMLElement>(".pn-dev-plist"); if (list) list.scrollTop = listScroll;
  const body = wrap.querySelector<HTMLElement>(".pn-dev-scroll"); if (body && bodyScroll) body.scrollTop = bodyScroll;
  paintedTab = tab;
  const ann = wrap.querySelector<HTMLTextAreaElement>(".pn-dev-ann"); if (ann) ann.value = annText;
  const mm = wrap.querySelector<HTMLTextAreaElement>(".pn-dev-maintmsg"); if (mm) mm.value = maintText;
  if (focusSel) { const f = wrap.querySelector<HTMLInputElement>(focusSel); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }
}

function field(name: string): HTMLInputElement | null { return wrap?.querySelector<HTMLInputElement>(`[data-f="${name}"]`) ?? null; }
const val = (name: string) => (field(name)?.value ?? "").trim();
const num = (name: string) => Math.floor(Number(val(name)));
let qTimer: ReturnType<typeof setTimeout> | null = null;

function wire() {
  const w = wrap!;
  const all = <T extends HTMLElement>(sel: string) => [...w.querySelectorAll<T>(sel)];
  all("[data-close]").forEach((b) => (b.onclick = closeDevPanel));
  all("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab as Tab; armed = ""; openTab(); }));
  // Players
  const q = w.querySelector<HTMLInputElement>(".pn-dev-q");
  if (q) q.oninput = () => { query = q.value; if (qTimer) clearTimeout(qTimer); qTimer = setTimeout(() => send("dev:search", { q: query }), 200); };
  all("[data-pick]").forEach((b) => (b.onclick = () => { if (sel?.name !== b.dataset.pick) { sub = "party"; pcFilter = ""; } send("dev:lookup", { name: b.dataset.pick }); }));
  const pcf = w.querySelector<HTMLInputElement>(".pn-dev-pcf");
  if (pcf) pcf.oninput = () => { pcFilter = pcf.value; paint(); };
  all("[data-sub]").forEach((b) => (b.onclick = () => { sub = b.dataset.sub as Sub; armed = ""; if (sub === "chat" || sub === "trades") loadAct(); if (sub === "encounter" && sel) send("dev:forcewild", { name: sel.name, action: "get" }); paint(); }));
  if (tab === "players" && sub === "encounter" && sel) wireForce(w, sel.name, send, paint, say);
  if (tab === "eventeditor") wireEventEditor(w, send, paint, say, confirmFirst);
  if (tab === "creditshop") wireCreditEditor(w, send, paint, say, confirmFirst);
  if (tab === "play") wirePlayTab(w, send, say, confirmFirst);
  if (tab === "packprizes") wirePackPrizes(w, send, paint, say, confirmFirst, closeDevPanel);
  if (tab === "teleport") wireTp(w, send, paint, say, closeDevPanel);
  all("[data-chan]").forEach((b) => (b.onclick = () => { actChan = b.dataset.chan!; paint(); }));
  const aq = w.querySelector<HTMLInputElement>(".pn-dev-actq");
  if (aq) aq.oninput = () => { actQuery = aq.value; paint(); };
  all("[data-refresh]").forEach((b) => (b.onclick = () => sel && send("dev:lookup", { name: sel.name })));
  all("[data-copy]").forEach((b) => (b.onclick = () => { if (sel) void navigator.clipboard?.writeText(sel.wallet).then(() => say(true, "Wallet copied.")); }));
  all<HTMLButtonElement>("[data-bal]").forEach((b) => (b.onclick = () => {
    if (!sel) return;
    const field = b.dataset.bal!, mode = b.dataset.mode!;
    const raw = val(`${mode}-${field}`);
    if (raw === "" || !(Number(raw) >= (mode === "set" ? 0 : 1))) return say(false, "Enter an amount.");
    send("dev:balance", { name: sel.name, field, mode, amount: Math.floor(Number(raw)) });
  }));
  all<HTMLButtonElement>("[data-staff]").forEach((b) => (b.onclick = () => {
    if (!sel) return;
    const v = w.querySelector<HTMLSelectElement>(".pn-dev-staff")?.value ?? "";
    send("dev:staff", { name: sel.name, staff: v || null });
  }));
  all<HTMLButtonElement>("[data-sponsor]").forEach((b) => (b.onclick = () => {
    if (!sel) return;
    send("dev:sponsor", { name: sel.name, mode: w.querySelector<HTMLSelectElement>(".pn-dev-sponsor")?.value ?? "auto" });
  }));
  all<HTMLButtonElement>("[data-mod]").forEach((b) => (b.onclick = () => {
    if (!sel) return;
    const action = b.dataset.mod!, name = sel.name;
    const minutes = Number(w.querySelector<HTMLSelectElement>(".pn-dev-dur")?.value ?? 60);
    const go = () => send("dev:mod", { action, name, minutes });
    if (action === "ban" || action === "kick") confirmFirst(`mod:${action}`, go); else go();
  }));
  all("[data-go]").forEach((b) => (b.onclick = () => {
    if (!sel) return;
    if (b.dataset.go === "tp") run(`/tp ${sel.name}`); else { const n = sel.name; closeDevPanel(); whisperTo(n); }
  }));
  all("[data-viewmon]").forEach((b) => (b.onclick = (e) => {
    if (!sel || (e.target as HTMLElement).closest("button")) return; // the 🗑 button is its own thing
    viewMon(sel.name, b.dataset.viewmon!);
  }));
  all("[data-delmon]").forEach((b) => (b.onclick = () => {
    if (!sel) return;
    const where = b.dataset.delmon!, i = Number(b.dataset.i), uid = b.dataset.uid || undefined;
    const name = sel.name;
    confirmFirst(`del:${where}:${uid ?? i}`, () => send("dev:edit", { name, where, index: i, uid }));
  }));
  all("[data-delitem]").forEach((b) => (b.onclick = () => {
    if (!sel) return;
    const item = b.dataset.delitem!, where = b.dataset.where!, i = Number(b.dataset.i), name = sel.name;
    confirmFirst(`del:${where}:${item}`, () => send("dev:edit", { name, where, item, index: i, qty: 0 }));
  }));
  all<HTMLInputElement>(".pn-dev-qty").forEach((inp) => (inp.oninput = () => {
    const save = inp.parentElement!.querySelector<HTMLButtonElement>(".pn-dev-save")!;
    save.hidden = inp.value === inp.dataset.was;
  }));
  all("[data-setitem]").forEach((b) => (b.onclick = () => {
    if (!sel) return;
    const qty = Math.floor(Number(b.parentElement!.querySelector<HTMLInputElement>(".pn-dev-qty")!.value));
    if (!(qty >= 0)) return say(false, "Enter a number.");
    send("dev:edit", { name: sel.name, where: b.dataset.where, item: b.dataset.setitem, index: Number(b.dataset.i), qty });
  }));
  all("[data-give]").forEach((b) => (b.onclick = () => {
    if (!sel || !room) return;
    const target = sel.name, k = b.dataset.give;
    if (k === "item") { const item = realItem(val("gitem")); if (!item) return say(false, val("gitem") ? `There is no item called "${val("gitem")}".` : "Type an item name."); room.send("intent", { type: "admin:giveitemto", target, item, qty: Math.max(1, num("gqty") || 1) }); say(true, `Sent ${item} to ${target}'s Item Box (see chat).`); }
    else if (k === "mon") { if (!val("gmon")) return say(false, "Type a species."); room.send("intent", { type: "admin:givepokemonto", target, species: val("gmon"), level: Math.max(1, Math.min(100, num("glv") || 5)), shiny: !!field("gshiny")?.checked }); say(true, `Sent ${val("gmon")} to ${target}'s Item Box (see chat).`); }
    else if (k === "money") { if (!(num("gmoney") >= 1)) return say(false, "Enter an amount."); room.send("intent", { type: "admin:givemoneyto", target, amount: num("gmoney") }); say(true, `Gave ${money(num("gmoney"))} to ${target}.`); }
    else if (k === "setmoney") { if (!(num("smoney") >= 0) || val("smoney") === "") return say(false, "Enter an amount."); return void send("dev:money", { name: target, money: num("smoney") }); }
    else if (k === "gm") { if (!(num("gdays") >= 1)) return say(false, "Enter days."); room.send("intent", { type: "admin:gm", target, days: num("gdays") }); say(true, `Gold Membership for ${target} (see chat).`); }
    else if (k === "gmoff") { room.send("intent", { type: "admin:gm", target, days: 0 }); say(true, `Revoked ${target}'s Gold Membership.`); }
    setTimeout(() => sel && send("dev:lookup", { name: sel.name }), 600);
  }));
  // Give tab: any trainer by name
  const who = field("towho");
  if (who) who.oninput = () => { giveTo = who.value; };
  all("[data-giveto]").forEach((b) => (b.onclick = () => {
    if (!room) return;
    const target = val("towho");
    if (!target) return say(false, "Type the trainer's name first.");
    if (b.dataset.giveto === "item") {
      const item = realItem(val("toitem"));
      if (!item) return say(false, val("toitem") ? `There is no item called "${val("toitem")}".` : "Type an item name.");
      const qty = Math.max(1, Math.min(9999, num("toqty") || 1));
      room.send("intent", { type: "admin:giveitemto", target, item, qty });
    } else {
      if (!val("tomon")) return say(false, "Type a species.");
      room.send("intent", { type: "admin:givepokemonto", target, species: val("tomon"), level: Math.max(1, Math.min(100, num("tolv") || 5)), shiny: !!field("toshiny")?.checked });
    }
  }));
  // Server
  all("[data-announce]").forEach((b) => (b.onclick = () => {
    const ta = w.querySelector<HTMLTextAreaElement>(".pn-dev-ann");
    const text = (ta?.value ?? "").trim();
    if (!text) return say(false, "Type a message first.");
    confirmFirst("announce", () => { send("dev:announce", { text }); const t = wrap?.querySelector<HTMLTextAreaElement>(".pn-dev-ann"); if (t) t.value = ""; });
  }));
  // Tools: your view (namevis.ts, adminspectate.ts)
  all("[data-names]").forEach((b) => (b.onclick = () => { setNamesHidden(!namesHiddenWanted()); say(true, namesHiddenWanted() ? "Names are hidden, for you only." : "Names are shown again."); paint(); }));
  all("[data-spectate-here]").forEach((b) => (b.onclick = () => {
    const at = player.lastPos;
    const opened = openSpectator(at.map, at.x, at.y);
    say(opened, opened ? "Spectating this map in a new tab. Close the tab to stop." : "Your browser blocked the new tab. Allow pop-ups for this site and try again.");
  }));
  // Open / closed: one click each way, no second press (the owner, 2026-12-31).
  all("[data-gate]").forEach((b) => (b.onclick = () => {
    const what = b.dataset.gate;
    if (what === "preview") return void showMaintenance({ closed: true, preview: true });
    send("dev:maintenance", what === "close" ? { on: true, closed: true } : { on: false });
  }));
  all("[data-maint]").forEach((b) => (b.onclick = () => {
    const what = b.dataset.maint;
    const message = (w.querySelector<HTMLTextAreaElement>(".pn-dev-maintmsg")?.value ?? "").trim();
    if (what === "preview") return void showMaintenance({ message: maint?.on ? maint.message : message, preview: true, closed: false });
    if (what === "on") confirmFirst("mainton", () => send("dev:maintenance", { on: true, message }));
    else confirmFirst("maintoff", () => send("dev:maintenance", { on: false }));
  }));
  // Events / Tools
  all("[data-cmd]").forEach((b) => (b.onclick = () => run(b.dataset.cmd!)));
  all("[data-ev]").forEach((b) => (b.onclick = () => {
    const k = b.dataset.ev!;
    const cmd: Record<string, () => string | null> = {
      swarm: () => `/startswarm ${val("swmap")} ${num("swmin") || 120}`.replace(/\s+/g, " "),
      goldrush: () => (val("grmap") ? `/goldrush ${val("grmap")} ${num("grmin") || 60}` : null),
      season: () => `/season ${val("season")} ${val("shours")}`.trim(),
      chest: () => `/newchest ${val("chmap")}`.trim(),
      clanwar: () => `/startclanwar ${val("cwt")} ${num("cwmin") || 30}`,
      tour: () => (val("tourt") ? `/opentournament ${val("tourt")} ${num("tourmin") || 10}` : null),
      tp: () => (val("tp") ? `/tp ${val("tp")}` : null),
      catch: () => (val("cmon") ? `/catch ${val("cmon")} ${num("clv") || 50}${field("cshiny")?.checked ? " shiny" : ""}` : null),
      encounter: () => (val("cmon") ? `/encounter ${val("cmon")}${field("cshiny")?.checked ? " shiny" : ""}` : null),
      give: () => (val("sitem") ? `/give ${val("sitem")} ${num("sqty") || 1}` : null),
      money: () => (val("smon") ? `/money ${num("smon")}` : null),
      pp: () => (val("spp") ? `/givepp ${num("spp")}` : null),
    };
    const c = cmd[k]?.();
    if (!c) return say(false, "Fill in the box first.");
    run(c);
  }));
  // Events: every start / stop goes to the server as one dev:event (it answers, logs and re-sends the state).
  all("[data-evrefresh]").forEach((b) => (b.onclick = () => send("dev:events")));
  all<HTMLButtonElement>("[data-evk]").forEach((b) => (b.onclick = () => {
    const d = b.dataset;
    let kind = d.evk!;
    const m: Record<string, unknown> = { action: d.act === "stopall" ? "stop" : d.act };
    if (kind === "boost") { kind = val("bo_kind") || "honey"; m.map = val("bo_map"); if (!m.map) return say(false, "Type a map name."); }
    m.kind = kind;
    if (d.map) m.map = d.map;
    if (d.mapf) m.map = val(d.mapf);
    if (d.mins) m.minutes = num(d.mins);
    if (d.altar) m.altar = d.altar;
    if (d.which) m.which = d.which;
    if (d.id) m.id = Number(d.id);
    if (kind === "season" && d.act === "start") { m.season = val("se_season"); m.hours = num("se_hours") || 0; }
    if (kind === "world") m.stacks = num("wb_stacks");
    if (kind === "war") m.tier = val("wa_tier");
    if (kind === "fishcontest" && d.act === "start") { m.pool = val("fc_pool"); m.legend = val("fc_legend"); }
    if (kind === "fishcontest" && d.act === "prize") { m.place = Number(d.place); m.prizes = val(`fc_p${d.place}`); }
    if (kind === "tour") m.format = val("to_fmt");
    const go = () => send("dev:event", m);
    if (d.act === "stopall") confirmFirst("chests", go);
    else if ((kind === "war" || kind === "tour") && d.act === "stop") confirmFirst(kind, go);
    else go();
  }));
  all("[data-shop]").forEach((b) => (b.onclick = () => { closeDevPanel(); showAdminShop(); }));
  all("[data-reloadlog]").forEach((b) => (b.onclick = () => send("dev:log")));
  all("[data-reloadmod]").forEach((b) => (b.onclick = () => send("dev:modlog")));
  all("[data-modf]").forEach((b) => (b.onclick = () => { modFilter = b.dataset.modf || "all"; paint(); }));
  const mq = w.querySelector<HTMLInputElement>(".pn-dev-modq");
  if (mq) mq.oninput = () => { modQuery = mq.value; paint(); const n = w.querySelector<HTMLInputElement>(".pn-dev-modq"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
}

function openTab() {
  if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
  if (tab === "players") send("dev:search", { q: query });
  if (tab === "server") { send("dev:maintenance:get"); send("dev:stats"); statsTimer = setInterval(() => send("dev:stats"), 5000); }
  if (tab === "log") send("dev:log");
  if (tab === "moderation") send("dev:modlog");
  if (tab === "events") send("dev:events");
  if (tab === "eventeditor") send("dev:eventcfg");
  if (tab === "creditshop") send("dev:creditcfg");
  if (tab === "play") send("dev:play");
  if (tab === "packprizes") { send("dev:packprizes"); loadPackChoices(() => { if (tab === "packprizes") paint(); }); }
  paint();
}

export function closeDevPanel() {
  if (statsTimer) clearInterval(statsTimer);
  statsTimer = null;
  wrap?.remove(); wrap = null; armed = "";
}

/** Open (or close) the Dev Panel. Admins only; the server checks again on every action. */
export function showDevPanel() {
  if (staffLevel() < 2) return; // admins, and Global Moderators (Players tab only)
  if (wrap) return closeDevPanel();
  if (!room) return void addSystemLine([{ t: "The Dev Panel needs a connection to the server.", c: "red" }], "system");
  wrap = document.createElement("div");
  wrap.className = "pn-dev-wrap";
  // Typing in the panel must not walk the trainer or open other windows; Esc closes it.
  for (const e of ["keydown", "keyup", "keypress"]) wrap.addEventListener(e, (event) => {
    const k = event as KeyboardEvent;
    if (e === "keydown" && k.key === "Escape") { closeDevPanel(); k.stopPropagation(); return; }
    if ((k.target as HTMLElement).matches("input, textarea, select")) k.stopPropagation();
  });
  document.body.appendChild(wrap);
  openTab();
  if (sel) send("dev:lookup", { name: sel.name });
}

export function bindDevPanel(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("dev:results", (m: { rows: Row[]; total: number }) => { rows = Array.isArray(m?.rows) ? m.rows : []; total = m?.total | 0; if (tab === "players") paint(); });
  r.onMessage("dev:player", (p: DevPlayer) => {
    const changed = sel?.name !== p?.name;
    sel = p;
    if (changed) { act = null; actChan = "all"; actQuery = ""; if (sub === "chat" || sub === "trades") loadAct(); if (sub === "encounter" && p?.name) send("dev:forcewild", { name: p.name, action: "get" }); }
    if (tab === "players") paint();
  });
  r.onMessage("dev:activity", (m: { name: string; what: "chat" | "trade"; rows: ActRow[] }) => {
    if (!m || m.name !== sel?.name) return;
    act = { name: m.name, what: m.what, rows: Array.isArray(m.rows) ? m.rows : [] };
    if (tab === "players") paint();
  });
  r.onMessage("dev:result", (m: { ok: boolean; text: string }) => { say(!!m?.ok, String(m?.text ?? "")); monEditorResult(!!m?.ok, String(m?.text ?? "")); if (m?.ok && tab === "players" && wrap) send("dev:search", { q: query }); });
  r.onMessage("dev:stats", (s: Stats) => { stats = s; if (tab === "server") paint(); });
  r.onMessage("dev:maintenance", (m: typeof maint) => { if (!m || typeof m !== "object") return; maint = m; if (tab === "server") paint(); });
  r.onMessage("dev:events", (e: EvState) => { if (!e || typeof e !== "object") return; evs = e; evSkew = (Number(e.now) || Date.now()) - Date.now(); if (tab === "events") paint(); });
  r.onMessage("dev:log", (l: typeof logRows) => { logRows = Array.isArray(l) ? l : []; if (tab === "log") paint(); });
  r.onMessage("dev:modlog", (l: ModRow[]) => { modRows = Array.isArray(l) ? l : []; if (tab === "moderation") paint(); });
  r.onMessage("dev:eventcfg", (m: any) => { onEventCfg(m); if (tab === "eventeditor") paint(); });
  r.onMessage("dev:creditcfg", (m: any) => { onCreditCfg(m); if (tab === "creditshop") paint(); });
  r.onMessage("dev:play", (m: any) => { onPlayStatus(m); if (tab === "play" && wrap) paint(); });
  r.onMessage("dev:packprizes", (m: any) => { onPackPrizes(m); if (tab === "packprizes" && wrap) paint(); });
  r.onMessage("dev:maps", (m: any) => { onMapCatalog(m); if (tab === "teleport") paint(); });
  r.onMessage("dev:forcewild", (m: any) => { onForceWild(m); if (tab === "players" && sub === "encounter") paint(); });
}
