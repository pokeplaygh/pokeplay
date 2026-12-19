// A trainer's profile (the player menu's Profile, the Online list's Profile): who they are, their
// progress and their team, with Trade / Battle / Whisper and Add Friend / Ignore. The server
// answers profile:get with an allow-list (WorldRoom: no bag, no money, no position).
import type { Room } from "@colyseus/sdk";
import { openWindow } from "./ui";
import { nameplateColor, nameTag, type NameFlags } from "./nameplate";
import { monSprite } from "./monsprite";
import { askPlayer } from "./trade";
import { whisperTo } from "./chat";
import { isFriend, isIgnored, onSocial, socialAdd, socialRemove } from "./social";
import { player } from "./state";

interface Profile {
  name: string; error?: string; online?: boolean; flags?: NameFlags;
  createdAt?: string | null; badges?: number; caught?: number; seen?: number; dexTotal?: number;
  achievements?: number; fishingLevel?: number; miningLevel?: number;
  clan?: { name: string; role: string } | null;
  ranked?: { rating: number; wins: number; losses: number; played: number; tier: string };
  party?: { species: string; name: string; level: number; shiny: boolean; form?: string }[];
  /** Their Collector Crypt cards: "hidden" when they turned that off in Settings. */
  cards?: "shown" | "hidden";
}
/** A card on a profile. No address: the server sends nothing that leads back to a wallet. */
interface ProfCard { name: string; grade: string | null; value: number; tier: string; front: string | null; frontFb: string | null; price?: number; currency?: string }
interface CardPage { name: string; cards: ProfCard[]; next: string; total: number; more?: boolean; hidden?: boolean; error?: string }
let cards: { list: ProfCard[]; next: string; total: number; hidden?: boolean; error?: string; loading?: boolean } | null = null;
const usd = (v: number) => `$${(Number(v) || 0).toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 0 : 2 })}`;

let room: Room | undefined;
let win: HTMLDivElement | null = null;
let want = "";
let shown: Profile | null = null;

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const n = (v: unknown) => (Number(v) || 0).toLocaleString("en-US");
const since = (s?: string | null) => {
  const d = s ? new Date(s) : null;
  return d && !isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "–";
};

export function bindProfile(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("profile", (m: Profile) => {
    if (!win?.isConnected || String(m?.name ?? "").toLowerCase() !== want.toLowerCase() && !m?.error) return;
    shown = m; paint();
    if (!m?.error && m.cards !== "hidden") { cards = { list: [], next: "", total: 0, loading: true }; paint(); r.send("profile:cards", { name: m.name }); }
  });
  r.onMessage("profile:cards", (m: CardPage) => {
    if (!win?.isConnected || !shown || String(m?.name ?? "").toLowerCase() !== shown.name.toLowerCase()) return;
    const got = Array.isArray(m.cards) ? m.cards : [];
    cards = { list: m.more && cards ? [...cards.list, ...got] : got, next: String(m.next ?? ""), total: Number(m.total) || 0, hidden: !!m.hidden, error: m.error };
    paint();
  });
}

function stat(label: string, value: string) { return `<div class="pn-prof-stat"><span>${label}</span><b>${value}</b></div>`; }

/** The trainer's Collector Crypt cards, under their team. */
function cardsHtml(p: Profile, me: boolean): string {
  const head = (extra = "") => `<div class="pn-prof-h">Cards${extra}</div>`;
  if (p.cards === "hidden" || cards?.hidden) return `${head()}<div class="pn-prof-nocards">🔒 ${me ? "Your cards are hidden from other trainers (Settings)." : "This trainer keeps their cards private."}</div>`;
  if (!cards || (cards.loading && !cards.list.length)) return `${head()}<div class="pn-prof-nocards">Looking for cards…</div>`;
  if (cards.error && !cards.list.length) return `${head()}<div class="pn-prof-nocards">${esc(cards.error)}</div>`;
  if (!cards.list.length) return `${head()}<div class="pn-prof-nocards">No Collector Crypt cards yet.</div>`;
  const total = Math.max(cards.total, cards.list.length);
  return `${head(` · ${n(total)}`)}
    <div class="pn-prof-cards pn-scroll">${cards.list.map((c, i) => `<button class="pn-prof-card t-${esc(c.tier)}" data-card="${i}" title="${esc(c.name)}${c.grade ? ` · ${esc(c.grade)}` : ""}">
        ${c.front ? `<img src="${esc(c.front)}" alt="" loading="lazy" ${c.frontFb && c.frontFb !== c.front ? `data-fb="${esc(c.frontFb)}"` : ""}/>` : `<span class="noimg">🃏</span>`}
        <b>${usd(c.value)}</b></button>`).join("")}</div>
    ${cards.next ? `<button class="pn-prof-morecards" data-morecards ${cards.loading ? "disabled" : ""}>${cards.loading ? "Loading…" : `Show more (${n(total - cards.list.length)} left)`}</button>` : ""}`;
}
/** One card, large, over the profile. */
function showCard(c: ProfCard) {
  const ov = document.createElement("div");
  ov.className = "pn-prof-cardov";
  ov.innerHTML = `<div class="pn-prof-cardbig t-${esc(c.tier)}">
      ${c.front ? `<img src="${esc(c.frontFb ?? c.front)}" alt=""/>` : ""}
      <div class="nm">${esc(c.name)}</div>
      <div class="row">${c.grade ? `<span>${esc(c.grade)}</span>` : ""}<span>Insured value <b>${usd(c.value)}</b></span>${c.price ? `<span>Listed for <b>${n(c.price)} ${esc(c.currency ?? "USDC")}</b></span>` : ""}</div>
    </div>`;
  const shut = () => { ov.remove(); window.removeEventListener("keydown", key, true); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); } };
  ov.onclick = shut;
  window.addEventListener("keydown", key, true);
  document.body.appendChild(ov);
}

function paint() {
  if (!win?.isConnected) return;
  const keep = win.querySelector(".pn-prof-cards")?.scrollTop ?? 0;
  const body = win.querySelector<HTMLElement>(".pn-prof-main")!;
  const p = shown;
  if (!p) { body.innerHTML = `<div class="pn-prof-wait">Loading ${esc(want)}'s profile…</div>`; return; }
  if (p.error) { body.innerHTML = `<div class="pn-prof-wait">${esc(p.error)}</div>`; return; }
  const tag = nameTag(p.flags);
  const me = p.name.toLowerCase() === String(player.name ?? "").toLowerCase();
  const friend = isFriend(p.name), ignored = isIgnored(p.name);
  const party = (p.party ?? []);
  const slots = Array.from({ length: 6 }, (_, i) => party[i]);
  const r = p.ranked;
  body.innerHTML = `
    <div class="pn-prof-head">
      <div class="pn-prof-plate"><span class="pn-prof-name" style="color:${nameplateColor(p.flags)}">${esc(p.name)}</span>${tag ? `<span class="pn-online-tag ${tag.cls}" title="${tag.title}">${tag.text}</span>` : ""}</div>
      <div class="pn-prof-sub"><span class="pn-prof-dot${p.online ? "" : " off"}"></span>${p.online ? "Online" : "Offline"}${p.clan ? ` · Clan <b>${esc(p.clan.name)}</b>` : ""}${friend ? " · ⭐ Friend" : ""}</div>
    </div>
    <div class="pn-prof-grid">
      ${stat("Trainer since", since(p.createdAt))}
      ${stat("Badges", n(p.badges))}
      ${stat("Pokédex", `${n(p.caught)} / ${n(p.dexTotal)}`)}
      ${stat("Achievements", n(p.achievements))}
      ${stat("Ranked", r && r.played ? `${n(r.rating)} · ${esc(r.tier)}` : "Unranked")}
      ${stat("Ranked W / L", r ? `${n(r.wins)} / ${n(r.losses)}` : "–")}
      ${stat("Fishing", `Lv ${n(p.fishingLevel)}`)}
      ${stat("Mining", `Lv ${n(p.miningLevel)}`)}
    </div>
    <div class="pn-prof-h">Team</div>
    <div class="pn-prof-party">${slots.map((m) => m
      ? `<div class="pn-prof-mon" title="${esc(m.name)} · Lv ${m.level | 0}${m.shiny ? " · Shiny" : ""}"><img src="/pokemon/front/${monSprite(m.species, m.shiny, m.form)}.png" alt="" onerror="this.style.visibility='hidden'"/><span>${m.shiny ? "✨" : ""}Lv ${m.level | 0}</span></div>`
      : `<div class="pn-prof-mon empty"></div>`).join("")}</div>
    ${cardsHtml(p, me)}
    ${me ? "" : `<div class="pn-prof-acts">
      ${p.online ? `<button data-a="trade"><i>🔁</i>Trade</button><button data-a="battle"><i>⚔️</i>Battle</button><button data-a="whisper"><i>💬</i>Whisper</button>` : ""}
      ${friend ? `<button data-a="unfriend" class="soft"><i>✕</i>Remove Friend</button>` : ignored ? "" : `<button data-a="friend" class="gold"><i>⭐</i>Add Friend</button>`}
      ${ignored ? `<button data-a="unignore" class="soft"><i>↺</i>Unignore</button>` : `<button data-a="ignore" class="soft"><i>🚫</i>Ignore</button>`}
    </div>`}`;
  const grid = body.querySelector<HTMLElement>(".pn-prof-cards");
  if (grid) grid.scrollTop = keep;
  body.querySelectorAll<HTMLImageElement>(".pn-prof-card img").forEach((img) => (img.onerror = () => {
    const fb = img.dataset.fb;
    if (fb) { delete img.dataset.fb; img.src = fb; } else img.style.visibility = "hidden";
  }));
  body.querySelectorAll<HTMLElement>("[data-card]").forEach((b) => (b.onclick = () => { const c = cards?.list[Number(b.dataset.card)]; if (c) showCard(c); }));
  const more = body.querySelector<HTMLElement>("[data-morecards]");
  if (more) more.onclick = () => { if (!cards?.next || cards.loading) return; cards.loading = true; paint(); room?.send("profile:cards", { name: p.name, cursor: cards.next }); };
  body.querySelectorAll<HTMLElement>("[data-a]").forEach((b) => (b.onclick = () => {
    const a = b.dataset.a!;
    if (a === "trade" || a === "battle") { askPlayer(a, p.name); close(); }
    else if (a === "whisper") { whisperTo(p.name); close(); }
    else if (a === "friend") { socialAdd("friends", p.name); b.setAttribute("disabled", ""); b.innerHTML = "<i>⭐</i>Request sent"; }
    else if (a === "unfriend") socialRemove("friends", p.name);
    else if (a === "ignore") socialAdd("ignored", p.name);
    else if (a === "unignore") socialRemove("ignored", p.name);
  }));
}

/** Through the window's own close button, so the shared modal layer (ui.ts) knows it closed. */
function close() { win?.querySelector<HTMLElement>("[data-close]")?.click(); win = null; }

/** Open a trainer's profile. */
export function showProfile(name: string) {
  want = String(name ?? "").trim();
  if (!want) return;
  shown = null; cards = null;
  win = openWindow(`<div class="pn-mart2 pn-prof">
      <div class="pn-mart2-title"><span>Trainer Profile</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-prof-main"></div>
    </div>`, { onBgClick: true, topmost: true }); // over the Online list it is opened from
  paint();
  if (!room) { shown = { name: want, error: "You are not connected." }; return paint(); }
  room.send("profile:get", { name: want });
  const off = onSocial(() => { if (!win?.isConnected) return off(); paint(); }); // friend / ignore changes
}
