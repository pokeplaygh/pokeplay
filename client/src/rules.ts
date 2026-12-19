// The /rules window: every tournament format's rules and ban lists, how a tournament runs, the
// prizes and the weekly schedule, in one clean popup. Opened by /tourrules [format], /rules <format> and by the Rules
// button in the Battle Queue window. The ban lists come from the server (clauses.ts banBook), the
// rest from shared tournament.ts, so the window always says what the game actually does.
import type { Room } from "@colyseus/sdk";
import {
  TOUR_FORMATS, TOUR_NAME, TOUR_GUIDE, TOUR_TEAM_ALWAYS, TOUR_FORMAT_BY_DAY, TOUR_HOURS_UTC,
  TOUR_FIRST_TOKENS, TOUR_SECOND_TOKENS, TOUR_FIRST_VOUCHERS, TOUR_SECOND_VOUCHERS, TOUR_WIN_FIRST_ROUND,
  TOUR_WIN_LATER_ROUND, TOUR_PARTICIPATION, TOUR_PARTICIPATION_TURNS, TOUR_CHARM_CHANCE, TOUR_MEGA_CHANCE,
  TOUR_PACK_CHANCE, TOUR_BONUS_CHANCE, TOUR_MEGA_STONES, TOUR_CHARMS,
  TOUR_ROUND_PAUSE_MS, TOUR_MATCH_CAP_MS, TOUR_SIGNUP_MS, PVP_TURN_MS, nextTournament, tourLevel,
  type TourFormat, type TourBanBook,
} from "@pn/shared";

type Tab = "formats" | "how" | "prizes" | "schedule";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

let room: Room | undefined;
let wrap: HTMLDivElement | null = null;
let tab: Tab = "formats";
let fmt: TourFormat = nextTournament(Date.now()).format;
let book: Record<TourFormat, TourBanBook> | null = null;
let search = "";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const pct = (x: number) => `${Math.round(x * 100)}%`;
const n = (x: number) => x.toLocaleString("en-US");
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function inTime(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}
/** The next start of that format, in the coming week. */
function nextOf(f: TourFormat, now = Date.now()): number | null {
  for (let t = now, i = 0; i < 30; i++) {
    const nx = nextTournament(t);
    if (nx.format === f) return nx.start;
    t = nx.start + 1;
  }
  return null;
}
/** Which format "ou", "over used", "Little Cup", "lc"... names. */
function formatNamed(s: string): TourFormat | null {
  const k = s.toLowerCase().replace(/[^a-z]/g, "");
  if (!k) return null;
  const short: Record<string, TourFormat> = { lc: "littlecup", sc: "selfcaught", mono: "monotype", uber: "ubers", overused: "ou", underused: "uu", rarelyused: "ru" };
  if (short[k]) return short[k];
  return TOUR_FORMATS.find((f) => f === k || TOUR_NAME[f].toLowerCase().replace(/[^a-z]/g, "") === k) ?? null;
}

/** Open the window (or bring it to that format / tab). Returns an error for the chat, or "". */
export function showRules(arg?: string): string {
  const a = String(arg ?? "").trim();
  if (a) {
    const t = ({ how: "how", prizes: "prizes", prize: "prizes", schedule: "schedule", times: "schedule" } as Record<string, Tab>)[a.toLowerCase()];
    const f = formatNamed(a);
    if (t) tab = t;
    else if (f) { fmt = f; tab = "formats"; }
    else return `No format called "${a}". Try /tourrules, or one of: ${TOUR_FORMATS.map((x) => TOUR_NAME[x]).join(", ")}.`;
  } else if (!wrap) { fmt = nextTournament(Date.now()).format; tab = "formats"; }
  if (!book) room?.send("tour:rules", {});
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.className = "pn-rules-wrap";
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) closeRules(); });
    for (const ev of ["keydown", "keyup", "keypress"]) wrap.addEventListener(ev, (event) => {
      const k = event as KeyboardEvent;
      if (ev === "keydown" && k.key === "Escape") { closeRules(); k.stopPropagation(); return; }
      if ((k.target as HTMLElement).matches("input")) k.stopPropagation();
    });
    document.body.appendChild(wrap);
  }
  paint();
  return "";
}
export function closeRules() { wrap?.remove(); wrap = null; search = ""; }
export function bindRules(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("tour:rules", (b: Record<TourFormat, TourBanBook>) => { if (b && typeof b === "object") { book = b; if (wrap && tab === "formats") paint(); } });
}

// --- drawing ---------------------------------------------------------------------------------------
function paint() {
  if (!wrap) return;
  const tabs: [Tab, string][] = [["formats", "📋 Formats"], ["how", "⚔️ How it works"], ["prizes", "🏆 Prizes"], ["schedule", "📅 Schedule"]];
  wrap.innerHTML = `<div class="pn-rules" role="dialog" aria-label="Tournament rules">
    <div class="pn-rules-top">
      <div class="pn-rules-title">📜 Tournament Rules</div>
      <nav>${tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? "on" : ""}">${l}</button>`).join("")}</nav>
      <button class="pn-rules-x" data-close title="Close (Esc)">✕</button>
    </div>
    <div class="pn-rules-body">${tab === "formats" ? formatsHtml() : tab === "how" ? howHtml() : tab === "prizes" ? prizesHtml() : scheduleHtml()}</div>
  </div>`;
  wrap.querySelector<HTMLElement>("[data-close]")!.onclick = closeRules;
  wrap.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab as Tab; paint(); }));
  wrap.querySelectorAll<HTMLElement>("[data-fmt]").forEach((b) => (b.onclick = () => { fmt = b.dataset.fmt as TourFormat; tab = "formats"; search = ""; paint(); }));
  const box = wrap.querySelector<HTMLInputElement>("[data-search]");
  if (box) box.oninput = () => { search = box.value; const el = wrap!.querySelector<HTMLElement>(".pn-rules-bans"); if (el) el.innerHTML = bansHtml(); };
}

function formatsHtml(): string {
  const now = Date.now(), next = nextTournament(now).format;
  const g = TOUR_GUIDE[fmt], when = nextOf(fmt, now);
  const day = DAYS[TOUR_FORMAT_BY_DAY.indexOf(fmt)];
  const list = TOUR_FORMATS.map((f) => `<button data-fmt="${f}" class="pn-rules-fmt${f === fmt ? " on" : ""}">
      <span class="ic">${TOUR_GUIDE[f].icon}</span><span class="nm"><b>${esc(TOUR_NAME[f])}</b><small>${DAYS[TOUR_FORMAT_BY_DAY.indexOf(f)]}s</small></span>
      ${f === next ? `<i class="pn-rules-badge">Next</i>` : ""}</button>`).join("");
  return `<aside class="pn-rules-side">${list}</aside>
    <section class="pn-rules-main">
      <div class="pn-rules-hero">
        <div class="big">${g.icon}</div>
        <div><h2>${esc(TOUR_NAME[fmt])}</h2><p>${esc(g.about)}</p>
          <div class="pn-rules-chips"><span>⭐ Lv${tourLevel(fmt)}</span><span>👥 6 Pokémon</span><span>📅 Every ${day}</span>
          ${when ? `<span class="hot">⏰ Next: ${new Date(when).toDateString() === new Date(now).toDateString() ? "today" : DAYS[new Date(when).getDay()].slice(0, 3)} ${clock(when)} · in ${inTime(when - now)}</span>` : ""}</div></div>
      </div>
      <div class="pn-rules-card"><h3>✅ Your team</h3><ul class="pn-rules-ul">${[...g.team, ...TOUR_TEAM_ALWAYS].map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
      <div class="pn-rules-card"><div class="pn-rules-cardh"><h3>🚫 Banned</h3>
        <input class="pn-rules-search" data-search placeholder="🔍 Is my Pokémon allowed? Search…" value="${esc(search)}" ${book ? "" : "disabled"}></div>
        <div class="pn-rules-bans">${bansHtml()}</div></div>
    </section>`;
}

function bansHtml(): string {
  if (!book) return `<div class="pn-rules-empty">Loading the ban lists…</div>`;
  const b = book[fmt];
  if (!b) return `<div class="pn-rules-empty">No ban list for this format.</div>`;
  const q = search.trim().toLowerCase();
  const hit = (s: string) => !q || s.toLowerCase().includes(q);
  const group = (title: string, note: string, names: string[], cls = "") => {
    const shown = names.filter(hit);
    if (!names.length) return "";
    return `<div class="pn-rules-group"><div class="gh"><b>${title}</b><span>${q ? `${shown.length} of ${names.length}` : names.length}</span></div>
      ${note ? `<small>${note}</small>` : ""}
      <div class="pn-rules-tags">${shown.length ? shown.map((x) => `<i class="${cls}">${esc(x)}</i>`).join("") : `<em>None match "${esc(search)}"</em>`}</div></div>`;
  };
  let out = group("Pokémon", "A name means every form of it; a form's own name (like Kyurem-White) is just that form.", b.pokemon)
    + group("Items &amp; Mega Stones", "", b.items)
    + b.typeItems.map((t) => group(`Items for ${esc(t.type)} teams`, `Only a team whose shared type is ${esc(t.type)} may not hold these.`, t.items)).join("")
    + group("Moves", "", b.moves)
    + group("Abilities that don't work", "A Pokémon with one of these still enters; for the match it gets another of its own abilities.", b.abilities, "soft")
    + group("Allowed anyway", "These forms may enter although their species is banned.", b.allowed, "ok");
  if (q) {
    const any = [b.pokemon, b.items, b.moves, b.abilities, ...b.typeItems.map((t) => t.items)].some((l) => l.some(hit));
    out = `<div class="pn-rules-verdict ${any ? "bad" : "good"}">${any ? `"${esc(search)}" is on this format's ban list.` : `Nothing called "${esc(search)}" is banned in ${esc(TOUR_NAME[fmt])}. ✓`}</div>` + out;
  }
  return out || `<div class="pn-rules-empty">Nothing banned beyond the global rules.</div>`;
}

function howHtml(): string {
  const steps: [string, string, string[]][] = [
    ["📝", "Sign up", [
      `Sign-up opens ${TOUR_SIGNUP_MS / 60_000} minutes before the start, in the Battle Queue window.`,
      "Your current party is checked against the day's rules. If something isn't allowed, you're told exactly what.",
      "You can withdraw any time before it starts.",
    ]],
    ["⏳", "Be ready", [
      "Be online, and out of any other battle, when your match opens.",
      `Each round gives you a ${TOUR_ROUND_PAUSE_MS / 1000}-second warning first.`,
      "Not there when your match opens? You're out, and your opponent goes through.",
    ]],
    ["⚔️", "The matches", [
      "Single elimination: you're paired with a random entrant each round, and the winner goes on.",
      "With an odd number of players, one gets a free pass to the next round.",
      `${PVP_TURN_MS / 1000} seconds a turn. Your Pokémon fight at Lv${tourLevel("ou")} (Lv${tourLevel("littlecup")} in Little Cup), with their own moves and held items.`,
    ]],
    ["⚖️", "Draws & time limit", [
      `A match still going after ${TOUR_MATCH_CAP_MS / 60_000} minutes is decided: whoever has more health left wins.`,
      "A draw is decided the same way, and a coin decides a perfect tie.",
    ]],
    ["👑", "The final", [
      "The last two players meet in the final, which decides 1st and 2nd place.",
      "The winner is announced to the whole server.",
    ]],
  ];
  return `<section class="pn-rules-main wide"><div class="pn-rules-steps">${steps.map(([ic, h, l], i) => `
    <div class="pn-rules-step"><div class="num">${i + 1}</div><div><h3>${ic} ${h}</h3><ul class="pn-rules-ul">${l.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></div>`).join("")}</div>
    <div class="pn-rules-tip">💡 Three tournaments every day, with a different format each weekday. See <a data-tab="schedule">📅 Schedule</a>.</div></section>`;
}

function prizesHtml(): string {
  const bar = (label: string, chance: number, what: string) => `<div class="pn-rules-odds"><div class="row"><b>${label}</b><span>${pct(chance)}</span></div>
    <div class="track"><div style="width:${(chance / TOUR_BONUS_CHANCE) * 100}%"></div></div><small>${what}</small></div>`;
  return `<section class="pn-rules-main wide">
    <div class="pn-rules-podium">
      <div class="pn-rules-place gold"><div class="medal">🥇</div><h3>1st place</h3><ul><li><b>${TOUR_FIRST_TOKENS}</b> PvP Tokens</li><li><b>${TOUR_FIRST_VOUCHERS}×</b> 100 Credit Voucher <small>(${TOUR_FIRST_VOUCHERS * 100} Credits)</small></li><li>🎁 ${pct(TOUR_BONUS_CHANCE)} chance of a rare bonus</li></ul></div>
      <div class="pn-rules-place silver"><div class="medal">🥈</div><h3>2nd place</h3><ul><li><b>${TOUR_SECOND_TOKENS}</b> PvP Tokens</li><li><b>${TOUR_SECOND_VOUCHERS}×</b> 100 Credit Voucher <small>(${TOUR_SECOND_VOUCHERS * 100} Credits)</small></li></ul></div>
    </div>
    <div class="pn-rules-card"><h3>🪙 Along the way</h3><ul class="pn-rules-ul">
      <li>Win your first-round match: <b>${TOUR_WIN_FIRST_ROUND}</b> PvP Tokens</li>
      <li>Win a later-round match: <b>${TOUR_WIN_LATER_ROUND}</b> PvP Tokens</li>
      <li>Lose your first match after at least ${TOUR_PARTICIPATION_TURNS} turns: <b>${TOUR_PARTICIPATION}</b> PvP Tokens, once a day</li>
      <li>Spend PvP Tokens at the PvP Prize Exchanger in Vermilion City.</li></ul></div>
    <div class="pn-rules-card"><h3>🎁 Rare bonus (1st place only)</h3>
      <p class="pn-rules-p">1 win in ${Math.round(1 / TOUR_BONUS_CHANCE)} comes with <b>one</b> bonus prize. Most wins don't. You're told which one you got. Mega Stones and Charms are <b>tradeable</b>.</p>
      ${bar("🃏 Collector Crypt Pack", TOUR_PACK_CHANCE, "A real card pack, gifted to you by the PokePlay team. It waits for you in Collector Crypt → Inbox")}
      ${bar("💎 Mega Stone", TOUR_MEGA_CHANCE, TOUR_MEGA_STONES.join(", "))}
      ${bar("🍀 Charm", TOUR_CHARM_CHANCE, TOUR_CHARMS.join(", "))}
    </div></section>`;
}

function scheduleHtml(): string {
  const now = new Date(), next = nextTournament(now.getTime());
  const today = now.getUTCDay();
  const times = TOUR_HOURS_UTC.map((h) => clock(Date.UTC(2026, 0, 1, h)));
  const rows = [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const f = TOUR_FORMAT_BY_DAY[d];
    return `<tr class="${d === today ? "today" : ""}"><td><b>${DAYS[d]}</b>${d === today ? ` <i class="pn-rules-badge">Today</i>` : ""}</td>
      <td><button class="pn-rules-link" data-fmt="${f}">${TOUR_GUIDE[f].icon} ${esc(TOUR_NAME[f])}</button></td><td>Lv${tourLevel(f)}</td></tr>`;
  }).join("");
  return `<section class="pn-rules-main wide">
    <div class="pn-rules-nextbox">⏰ Next up: <b>${esc(TOUR_NAME[next.format])}</b> at ${clock(next.start)} · in ${inTime(next.start - now.getTime())}</div>
    <div class="pn-rules-card"><h3>🕒 Every day at</h3><div class="pn-rules-times">${times.map((t) => `<span>${t}</span>`).join("")}</div>
      <small class="pn-rules-muted">Your local time. Days follow the server's clock (UTC).</small></div>
    <div class="pn-rules-card"><h3>📅 The week</h3><table class="pn-rules-table"><thead><tr><th>Day</th><th>Format</th><th>Level</th></tr></thead><tbody>${rows}</tbody></table></div>
  </section>`;
}
