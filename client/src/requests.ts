// The request popup: a trade request, a battle challenge, a friend request or a clan invite,
// centred on the screen with Accept and Decline. One shows at a time; more wait in line behind it.
// What Accept and Decline do is the caller's (trade.ts, clan.ts): this file only draws and times.
import { PLAY_WAGER_BURN_BP } from "@pn/shared";
import { nameplateColor, nameTag, type NameFlags } from "./nameplate";

export type RequestKind = "trade" | "battle" | "friend" | "clan";
export interface Request {
  kind: RequestKind;
  from: string;
  flags?: NameFlags;
  /** How long the asker waits for an answer (the server's limit). */
  ms: number;
  /** A battle: 2 = doubles, 3 = triples. */
  size?: number;
  /** A battle with something at stake: money you both put up, or Collector Crypt cards. */
  wager?: { kind: "money"; amount: number } | { kind: "cards" } | { kind: "play"; amount: number };
  /** A clan invite: the clan's name. */
  clan?: string;
  accept: () => void;
  decline: () => void;
}
type Shown = Request & { until: number };

const title = (r: Request) => (r.kind === "battle" && r.wager ? "Wager Challenge" : TITLE[r.kind]);
const TITLE: Record<RequestKind, string> = { trade: "Trade Request", battle: "Battle Challenge", friend: "Friend Request", clan: "Clan Invite" };
const ICON: Record<RequestKind, string> = { trade: "🔁", battle: "⚔️", friend: "⭐", clan: "🛡️" };

let queue: Shown[] = [];
let el: HTMLDivElement | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

import { esc } from "./esc";
import { isAdmin } from "./commands";

// An admin answers a battle challenge from the keyboard: 5 accepts, 6 declines (the owner,
// 2026-12-31). Only while a battle challenge is the one showing, and never while typing.
let answerShown: ((ok: boolean) => void) | null = null;
window.addEventListener("keydown", (e) => {
  if ((e.key !== "5" && e.key !== "6") || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  if (!answerShown || queue[0]?.kind !== "battle" || !isAdmin()) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
  e.preventDefault(); e.stopImmediatePropagation(); // nothing else acts on this key press (the Inbox's 5, ccpacks.ts)
  answerShown(e.key === "5");
}, true);

function what(r: Request): string {
  if (r.kind === "trade") return "would like to trade with you.";
  if (r.kind === "friend") return "would like to be your friend.";
  if (r.kind === "clan") return `invited you to join the clan <b>${esc(r.clan)}</b>.`;
  const pd = (n: number) => `₽${n.toLocaleString("en-US")}`;
  if (r.wager?.kind === "money") return `challenges you to a <b>wager battle</b>!<div class="pn-req-stake"><span>You each put up</span><b>${pd(r.wager.amount)}</b><span>Winner takes</span><b class="pot">${pd(r.wager.amount * 2)}</b></div>`;
  if (r.wager?.kind === "play") { const t = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 4 })} $PLAY`; return `challenges you to a <b>$PLAY wager battle</b>!<div class="pn-req-stake"><span>You each stake</span><b>${t(r.wager.amount)}</b><span>Winner takes</span><b class="pot">${t(r.wager.amount * 2 * (1 - PLAY_WAGER_BURN_BP / 10_000))}</b></div><div class="pn-req-stake one"><span>You pay your stake from your wallet next. ${PLAY_WAGER_BURN_BP / 100}% of the pot is burned.</span></div>`; }
  if (r.wager?.kind === "cards") return `challenges you to a <b>wager battle</b> for Collector Crypt cards!<div class="pn-req-stake one"><span>You each pick the cards you stake next. The winner takes them.</span></div>`;
  return `challenges you to ${r.size === 3 ? "a triple battle" : r.size === 2 ? "a double battle" : "a battle"}!`;
}

function paint() {
  if (timer) { clearTimeout(timer); timer = null; }
  const now = Date.now();
  queue = queue.filter((r) => r.until > now);
  const r = queue[0];
  if (!r) { el?.remove(); el = null; answerShown = null; return; }
  if (!el) {
    el = document.createElement("div");
    el.className = "pn-req-ov";
    document.body.appendChild(el);
  }
  const left = r.until - now;
  // A battle challenge shows the name alone, with no Admin / Global Moderator tag beside it (the owner, 2026-12-31).
  const tag = r.kind === "battle" ? null : nameTag(r.flags);
  const yes = r.wager?.kind === "money" || r.wager?.kind === "play" ? "Accept wager" : r.wager ? "Pick cards" : r.kind === "battle" ? "Battle!" : r.kind === "clan" ? "Join" : "Accept";
  el.innerHTML = `<div class="pn-mart2 pn-req" role="dialog" aria-label="${title(r)}">
      <div class="pn-mart2-title"><span>${title(r)}</span><button class="pn-mart2-close" data-no title="Decline"></button></div>
      <div class="pn-req-body">
        <div class="pn-req-icon">${r.wager ? "🏆" : ICON[r.kind]}</div>
        <div class="pn-req-plate"><span class="pn-req-name" style="color:${nameplateColor(r.flags)}">${esc(r.from)}</span>${tag ? `<span class="pn-online-tag ${tag.cls}" title="${tag.title}">${tag.text}</span>` : ""}</div>
        <div class="pn-req-text">${what(r)}</div>
        <div class="pn-req-time" title="Time left to answer"><i style="animation-duration:${left}ms"></i></div>
      </div>
      <div class="pn-req-btns"><button class="pn-req-no" data-no>Decline</button><button class="pn-req-yes" data-yes>${yes}</button></div>
      ${queue.length > 1 ? `<div class="pn-req-more">${queue.length - 1} more waiting</div>` : ""}
    </div>`;
  const answer = (ok: boolean) => { queue.shift(); paint(); (ok ? r.accept : r.decline)(); };
  answerShown = answer;
  el.querySelectorAll<HTMLElement>("[data-no]").forEach((b) => (b.onclick = () => answer(false)));
  el.querySelector<HTMLElement>("[data-yes]")!.onclick = () => answer(true);
  timer = setTimeout(paint, left + 50); // ran out: the next one, or nothing
}

/** Show a request (one from the same trainer of the same kind replaces the old one). */
export function pushRequest(r: Request) {
  const until = Date.now() + Math.max(5_000, Math.min(120_000, Number(r.ms) || 60_000));
  queue = queue.filter((q) => !(q.kind === r.kind && q.from.toLowerCase() === r.from.toLowerCase()));
  queue.push({ ...r, until });
  paint();
}

/** Take requests of these kinds away (answered in chat, a trade opened, a battle started). */
export function dropRequests(kinds: RequestKind[]) {
  const before = queue.length;
  queue = queue.filter((q) => !kinds.includes(q.kind));
  if (queue.length !== before || !queue.length) paint();
}
