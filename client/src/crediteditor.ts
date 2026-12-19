// Dev Panel → 💳 Credit Shop (admins only): the Credit Shop's tabs, what each sells and for how many
// Credits. The server checks admin rank and validates everything (server creditcfg.ts); this is only
// the face of it. Everything is a draft until Save, so players never see a half-made shop.
import { iconHtml, allItems } from "./items";
import { showItemPicker } from "./ui";

interface Cat { id: string; label: string }
interface Entry { name: string; credits: number; category: string; description?: string; season?: string; until?: number; left?: number }
interface Cfg { cats: Cat[]; items: Entry[]; edited: boolean; seasons: string[]; eventCat: string }

const SEASON_LABEL: Record<string, string> = { christmas: "🎄 Christmas", halloween: "🎃 Halloween", easter: "🥚 Easter", summer: "☀️ Summer", anniversary: "🎂 Anniversary" };

let cfg: Cfg | null = null;
let draft: { cats: Cat[]; items: Entry[] } = { cats: [], items: [] };
let view = ""; // the tab whose items are shown
let filter = "";
let openDesc = ""; // the item whose description is being edited

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const usd = (credits: number) => "$" + (credits / 100).toFixed(2);
const fresh = () => ({ cats: cfg!.cats.map((c) => ({ ...c })), items: cfg!.items.map((i): Entry => ({ name: i.name, credits: i.credits, category: i.category, ...(i.description ? { description: i.description } : {}), ...(i.season ? { season: i.season } : {}), ...(i.until != null ? { until: i.until } : {}), ...(i.left != null ? { left: i.left } : {}) })) });
/** A moment as a datetime-local input wants it (the admin's own clock), and back. */
const toLocal = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const fromLocal = (v: string) => { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : undefined; };
const untilText = (ms: number) => ms <= Date.now() ? "ended" : "until " + new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
let openLimit = ""; // the item whose time / amount limits are being edited
const dirty = () => !!cfg && !same(fresh(), draft);
const EV = () => cfg?.eventCat ?? "event";

let picked = ""; // the item chosen in the picker, kept across repaints until it is added

/** The server sent the shop: take it, and start the draft again from it. */
export function onCreditCfg(m: Cfg) {
  if (!m || typeof m !== "object" || !Array.isArray(m.cats)) return;
  cfg = m;
  draft = fresh();
  if (view !== EV() && !draft.cats.some((c) => c.id === view)) view = draft.cats[0]?.id ?? "";
}

function tabsCard(): string {
  const rows = draft.cats.map((c, i) => {
    const n = draft.items.filter((e) => e.category === c.id).length;
    return `<div class="pn-ee-row">
      <span class="pn-ce-order">${i + 1}</span>
      <input class="pn-dev-input pn-ce-label" value="${esc(c.label)}" maxlength="24" data-ce-label="${i}" title="The tab's name in the shop"/>
      <span class="pn-ce-count">${n} item${n === 1 ? "" : "s"}</span>
      <button class="pn-dev-btn ghost small" data-ce-up="${i}"${i === 0 ? " disabled" : ""} title="Move left in the shop">▲</button>
      <button class="pn-dev-btn ghost small" data-ce-down="${i}"${i === draft.cats.length - 1 ? " disabled" : ""} title="Move right in the shop">▼</button>
      <button class="pn-dev-del" data-ce-delcat="${i}" title="${n ? "Move or remove its items first" : "Remove this tab"}"${n || draft.cats.length < 2 ? " disabled" : ""}>✕</button></div>`;
  }).join("");
  return `<div class="pn-dev-card pn-ee-card">
    <div class="pn-dev-cardh"><h4>🗂 Tabs</h4><span class="pn-dev-pill">${draft.cats.length}</span></div>
    <p>The tabs along the top of the shop, left to right. The <b>🎉 Event</b> tab is extra: it shows up by itself while an event runs, with that event's items.</p>
    <div class="pn-ee-list">${rows}</div>
    <div class="pn-ee-add"><input class="pn-dev-input" data-ce-newcat maxlength="24" placeholder="New tab, e.g. Christmas Specials"/><button class="pn-dev-btn green" data-ce-addcat>＋ Add tab</button></div>
  </div>`;
}

function itemsCard(): string {
  const ev = EV();
  const chips = [...draft.cats.map((c) => [c.id, c.label] as [string, string]), [ev, "🎉 Event"] as [string, string]]
    .map(([id, label]) => { const n = draft.items.filter((e) => e.category === id).length; return `<button class="pn-ee-chip${view === id ? " on" : ""}" data-ce-view="${esc(id)}">${esc(label)}<i>${n}</i></button>`; }).join("");
  const f = filter.trim().toLowerCase();
  const tabSelect = (e: Entry, i: number) => `<select class="pn-dev-input pn-ce-sel" data-ce-cat="${i}" title="Which tab it is in">${draft.cats.map((c) => `<option value="${esc(c.id)}"${c.id === e.category ? " selected" : ""}>${esc(c.label)}</option>`).join("")}<option value="${esc(ev)}"${e.category === ev ? " selected" : ""}>🎉 Event</option></select>`;
  const seasonSelect = (e: Entry, i: number) => e.category !== ev ? "" : `<select class="pn-dev-input pn-ce-sel" data-ce-season="${i}" title="Sold only while this event runs"><option value="">Which event?</option>${(cfg?.seasons ?? []).map((s) => `<option value="${s}"${s === e.season ? " selected" : ""}>${SEASON_LABEL[s] ?? s}</option>`).join("")}</select>`;
  const rows = draft.items.map((e, i) => ({ e, i }))
    .filter(({ e }) => f ? e.name.toLowerCase().includes(f) : e.category === view)
    .map(({ e, i }) => `<div class="pn-ee-row pn-ce-item">
        <span class="pn-ee-ic">${iconHtml(e.name, "pn-dev-iicon")}</span>
        <span class="pn-ee-name">${esc(e.name)}</span>
        <label class="pn-ee-price" title="Price in Credits (100 Credits = $1)"><span class="pn-ce-c">Ȼ</span><input class="pn-dev-input" type="number" min="1" value="${e.credits}" data-ce-cost="${i}"/><small data-ce-usd="${i}">${usd(e.credits)}</small></label>
        ${tabSelect(e, i)}${seasonSelect(e, i)}
        <button class="pn-dev-btn ghost small${e.until != null || e.left != null ? " pn-ce-limon" : ""}" data-ce-limit="${esc(e.name)}" title="Limited time and / or limited amount">⏳${e.until != null || e.left != null ? ` <small>${[e.until != null ? untilText(e.until) : "", e.left != null ? `${e.left} left` : ""].filter(Boolean).join(" · ")}</small>` : ""}</button>
        <button class="pn-dev-btn ghost small" data-ce-desc="${esc(e.name)}" title="The text on its card in the shop">✎</button>
        <button class="pn-dev-del" data-ce-rm="${i}" title="Take it out of the shop">✕</button>
      </div>${openLimit === e.name ? `<div class="pn-ce-limits">
          <label title="After this moment it leaves the shop by itself. Empty: no end.">⏳ On sale until <input class="pn-dev-input" type="datetime-local" value="${e.until != null ? toLocal(e.until) : ""}" data-ce-until="${i}"/></label>
          <button class="pn-dev-btn ghost small" data-ce-plus="${i}" data-h="24">+24h</button><button class="pn-dev-btn ghost small" data-ce-plus="${i}" data-h="168">+7 days</button><button class="pn-dev-btn ghost small" data-ce-notime="${i}"${e.until == null ? " disabled" : ""}>No end</button>
          <label title="How many can still be bought, by everyone together. Each purchase takes one; at 0 it shows Sold out. Empty: no limit.">📦 Amount left <input class="pn-dev-input w90" type="number" min="0" step="1" placeholder="no limit" value="${e.left != null ? e.left : ""}" data-ce-left="${i}"/></label>
          <small>Your own time zone. Players see a countdown and how many are left.</small>
        </div>` : ""}${openDesc === e.name ? `<textarea class="pn-dev-input pn-ce-desc" rows="3" maxlength="400" data-ce-desctext="${i}" placeholder="What the shop card says about it (empty: the item's own description)">${esc(e.description ?? "")}</textarea>` : ""}`).join("");
  const viewLabel = view === ev ? "🎉 Event" : draft.cats.find((c) => c.id === view)?.label ?? "";
  return `<div class="pn-dev-card pn-ee-card pn-ce-items">
    <div class="pn-dev-cardh"><h4>🛒 Items</h4><span class="pn-dev-pill">${draft.items.length} for sale</span></div>
    <div class="pn-ee-chips">${chips}</div>
    <div class="pn-ee-add">
      <button type="button" class="pn-dev-input pn-ee-pick" data-ce-pick title="Browse every item by category">${picked
        ? `${iconHtml(picked, "pn-dev-iicon")}<span title="${esc(picked)}">${esc(picked)}</span><i class="pn-ee-pickch">change</i>`
        : `<span class="pn-ee-pickph">🎒 Choose an item for ${esc(viewLabel)}…</span>`}</button>
      <input type="hidden" data-ce-f="name" value="${esc(picked)}"/>
      <input class="pn-dev-input w90" data-ce-f="cost" type="number" min="1" placeholder="Credits"/>
      <button class="pn-dev-btn green" data-ce-add>＋ Add</button>
    </div>
    <input class="pn-dev-input pn-ee-filter" placeholder="🔎 Find in every tab" value="${esc(filter)}"/>
    <div class="pn-ee-list">${rows || `<div class="pn-dev-empty">${f ? "Nothing matches." : view === ev ? "No event items. Add one above, then pick its event." : "This tab is empty. Add something above."}</div>`}</div>
  </div>`;
}

export function creditEditorHtml(armLabel: (key: string, label: string) => string = (_k, l) => l): string {
  if (!cfg) return `<div class="pn-dev-scroll"><div class="pn-dev-empty">Loading the Credit Shop…</div></div>`;
  const d = dirty();
  return `<div class="pn-dev-scroll">
    <div class="pn-ee-top">
      <div><b>💳 Credit Shop</b> <span class="pn-dev-pill${cfg.edited ? " on" : ""}">${cfg.edited ? "● Edited" : "○ Original stock"}</span> <small class="pn-ce-hint">Prices are in Credits (100 = $1). Nothing changes for players until you save.</small></div>
      <span class="pn-ee-grow"></span>
      <button class="pn-dev-btn ghost" data-ce-refresh>↻ Refresh</button>
      <button class="pn-dev-btn ghost" data-ce-reset${cfg.edited ? "" : " disabled"} title="Throw away every edit and sell the game's original stock">${armLabel("ce-reset", "↺ Original stock")}</button>
      <button class="pn-dev-btn ghost" data-ce-undo${d ? "" : " disabled"}>Undo</button>
      <button class="pn-dev-btn green" data-ce-save${d ? "" : " disabled"}>${d ? "💾 Save shop" : "Saved"}</button>
    </div>
    <div class="pn-ce-grid">${tabsCard()}${itemsCard()}</div></div>`;
}

/** Hook up the editor. `repaint` redraws the panel; `say` shows a status line. */
export function wireCreditEditor(w: HTMLElement, send: (t: string, m?: Record<string, unknown>) => void, repaint: () => void, say: (ok: boolean, t: string) => void, confirmFirst: (key: string, act: () => void) => void) {
  if (!cfg) return;
  const all = <T extends HTMLElement>(sel: string) => [...w.querySelectorAll<T>(sel)];
  const ev = EV();
  const footRefresh = () => {
    const d = dirty();
    const b = w.querySelector<HTMLButtonElement>("[data-ce-save]"); if (b) { b.disabled = !d; b.textContent = d ? "💾 Save shop" : "Saved"; }
    const u = w.querySelector<HTMLButtonElement>("[data-ce-undo]"); if (u) u.disabled = !d;
  };
  const keepFocus = (sel: string) => { repaint(); const f = w.querySelector<HTMLInputElement>(sel); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } };

  all("[data-ce-refresh]").forEach((b) => (b.onclick = () => send("dev:creditcfg")));
  all("[data-ce-undo]").forEach((b) => (b.onclick = () => { draft = fresh(); repaint(); }));
  all("[data-ce-reset]").forEach((b) => (b.onclick = () => confirmFirst("ce-reset", () => send("dev:creditshop", { reset: true }))));
  all("[data-ce-save]").forEach((b) => (b.onclick = () => {
    const noSeason = draft.items.find((e) => e.category === ev && !e.season);
    if (noSeason) return say(false, `${noSeason.name} is in the Event tab: pick which event sells it.`);
    const noPrice = draft.items.find((e) => !(e.credits >= 1));
    if (noPrice) return say(false, `${noPrice.name} needs a price of 1 Credit or more.`);
    const ended = draft.items.find((e) => e.until != null && e.until <= Date.now() && cfg!.items.find((x) => x.name === e.name)?.until !== e.until);
    if (ended) return say(false, `${ended.name}: the end of its sale has to be in the future.`);
    // leftWas: the amount this editor was shown, so the server can tell a number that was not touched.
    send("dev:creditshop", { cats: draft.cats, items: draft.items.map((e) => ({ ...e, leftWas: cfg!.items.find((x) => x.name === e.name)?.left })) });
  }));

  // Tabs
  all<HTMLInputElement>("[data-ce-label]").forEach((inp) => (inp.oninput = () => { const c = draft.cats[Number(inp.dataset.ceLabel)]; if (c) c.label = inp.value; footRefresh(); }));
  const swap = (i: number, j: number) => { const c = draft.cats; [c[i], c[j]] = [c[j], c[i]]; repaint(); };
  all("[data-ce-up]").forEach((b) => (b.onclick = () => { const i = Number(b.dataset.ceUp); if (i > 0) swap(i, i - 1); }));
  all("[data-ce-down]").forEach((b) => (b.onclick = () => { const i = Number(b.dataset.ceDown); if (i < draft.cats.length - 1) swap(i, i + 1); }));
  all("[data-ce-delcat]").forEach((b) => (b.onclick = () => {
    const i = Number(b.dataset.ceDelcat), c = draft.cats[i];
    if (!c || draft.items.some((e) => e.category === c.id)) return;
    draft.cats.splice(i, 1);
    if (view === c.id) view = draft.cats[0]?.id ?? "";
    repaint();
  }));
  const addCat = () => {
    const inp = w.querySelector<HTMLInputElement>("[data-ce-newcat]");
    const label = (inp?.value ?? "").trim().slice(0, 24);
    if (!label) return say(false, "Give the new tab a name.");
    if (draft.cats.some((c) => c.label.toLowerCase() === label.toLowerCase())) return say(false, `There is already a tab called "${label}".`);
    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20) || "tab";
    let id = base === ev ? `${base}-2` : base;
    for (let k = 2; draft.cats.some((c) => c.id === id); k++) id = `${base}-${k}`;
    draft.cats.push({ id, label });
    view = id; filter = "";
    repaint();
    say(true, `Added the tab "${label}". Add items to it, then save the shop.`);
    w.querySelector<HTMLElement>("[data-ce-pick]")?.focus();
  };
  all("[data-ce-addcat]").forEach((b) => (b.onclick = addCat));
  all<HTMLInputElement>("[data-ce-newcat]").forEach((i) => (i.onkeydown = (e) => { if (e.key === "Enter") addCat(); }));

  // Items
  all("[data-ce-view]").forEach((b) => (b.onclick = () => { view = b.dataset.ceView!; filter = ""; repaint(); }));
  const fl = w.querySelector<HTMLInputElement>(".pn-ce-items .pn-ee-filter");
  if (fl) fl.oninput = () => { filter = fl.value; keepFocus(".pn-ce-items .pn-ee-filter"); };
  all<HTMLInputElement>("[data-ce-cost]").forEach((inp) => (inp.oninput = () => {
    const i = Number(inp.dataset.ceCost), e = draft.items[i];
    if (!e) return;
    e.credits = Math.floor(Number(inp.value)) || 0;
    const u = w.querySelector(`[data-ce-usd="${i}"]`); if (u) u.textContent = usd(e.credits);
    footRefresh();
  }));
  all<HTMLSelectElement>("[data-ce-cat]").forEach((sel) => (sel.onchange = () => {
    const e = draft.items[Number(sel.dataset.ceCat)]; if (!e) return;
    e.category = sel.value;
    if (e.category !== ev) delete e.season;
    repaint();
    say(true, `${e.name} moved to ${sel.value === ev ? "the Event tab" : draft.cats.find((c) => c.id === sel.value)?.label}. Save to keep it.`);
  }));
  all<HTMLSelectElement>("[data-ce-season]").forEach((sel) => (sel.onchange = () => { const e = draft.items[Number(sel.dataset.ceSeason)]; if (e) { if (sel.value) e.season = sel.value; else delete e.season; } footRefresh(); }));
  all("[data-ce-limit]").forEach((b) => (b.onclick = () => { openLimit = openLimit === b.dataset.ceLimit ? "" : b.dataset.ceLimit!; repaint(); }));
  all<HTMLInputElement>("[data-ce-until]").forEach((inp) => (inp.onchange = () => {
    const e = draft.items[Number(inp.dataset.ceUntil)]; if (!e) return;
    const t = inp.value ? fromLocal(inp.value) : undefined;
    if (t != null) e.until = t; else delete e.until;
    repaint();
  }));
  all("[data-ce-plus]").forEach((b) => (b.onclick = () => {
    const e = draft.items[Number(b.dataset.cePlus)]; if (!e) return;
    e.until = Math.floor((Math.max(Date.now(), e.until ?? 0) + Number(b.dataset.h) * 3600_000) / 60_000) * 60_000;
    repaint();
  }));
  all("[data-ce-notime]").forEach((b) => (b.onclick = () => { const e = draft.items[Number(b.dataset.ceNotime)]; if (e) { delete e.until; repaint(); } }));
  all<HTMLInputElement>("[data-ce-left]").forEach((inp) => {
    inp.oninput = () => {
      const e = draft.items[Number(inp.dataset.ceLeft)]; if (!e) return;
      const n = Math.floor(Number(inp.value));
      if (inp.value.trim() !== "" && n >= 0) e.left = n; else delete e.left;
      footRefresh();
    };
    inp.onchange = () => repaint(); // the row's ⏳ label catches up
  });
  all("[data-ce-desc]").forEach((b) => (b.onclick = () => { openDesc = openDesc === b.dataset.ceDesc ? "" : b.dataset.ceDesc!; repaint(); }));
  all<HTMLTextAreaElement>("[data-ce-desctext]").forEach((t) => (t.oninput = () => { const e = draft.items[Number(t.dataset.ceDesctext)]; if (e) { if (t.value.trim()) e.description = t.value; else delete e.description; } footRefresh(); }));
  all("[data-ce-rm]").forEach((b) => (b.onclick = () => { draft.items.splice(Number(b.dataset.ceRm), 1); repaint(); }));
  const add = () => {
    const nameEl = w.querySelector<HTMLInputElement>('[data-ce-f="name"]'), costEl = w.querySelector<HTMLInputElement>('[data-ce-f="cost"]');
    const typed = (nameEl?.value ?? "").trim(), credits = Math.floor(Number(costEl?.value));
    if (!typed) return say(false, "Choose an item first.");
    const hit = allItems().find((i) => i.name.toLowerCase() === typed.toLowerCase());
    const name = hit?.name ?? draft.items.find((e) => e.name.toLowerCase() === typed.toLowerCase())?.name;
    if (!name) return say(false, `No item called "${typed}".`);
    if (!(credits >= 1)) return say(false, "Give it a price in Credits (1 or more; 100 = $1).");
    const had = draft.items.find((e) => e.name === name);
    if (had) return say(false, `${name} is already in the shop (${had.category === ev ? "Event" : draft.cats.find((c) => c.id === had.category)?.label ?? had.category} tab). Change it there.`);
    if (!view) return say(false, "Add a tab first.");
    draft.items.push({ name, credits, category: view });
    filter = ""; picked = "";
    repaint();
    say(true, view === ev ? `Added ${name}. Pick which event sells it, then save the shop.` : `Added ${name} for ${credits.toLocaleString("en-US")} Credits. Save the shop to put it on sale.`);
    // No focus on the picker button here: the Enter that added this would also "click" it.
  };
  all("[data-ce-pick]").forEach((b) => (b.onclick = () => {
    const price = w.querySelector<HTMLInputElement>('[data-ce-f="cost"]')?.value; // survives the repaint
    const tab = view === ev ? "🎉 Event" : draft.cats.find((c) => c.id === view)?.label ?? "the shop";
    const where = (n: string) => { const e = draft.items.find((x) => x.name === n); return e ? `In ${e.category === ev ? "Event" : draft.cats.find((c) => c.id === e.category)?.label ?? e.category}` : undefined; };
    showItemPicker({
      title: `Add to ${tab}`,
      hint: "Click an item to choose it, then give it a price in Credits.",
      mark: where,
      onPick: (n) => {
        picked = n; repaint();
        const c = w.querySelector<HTMLInputElement>('[data-ce-f="cost"]');
        if (c) { if (price) c.value = price; c.focus(); }
      },
    });
  }));
  all("[data-ce-add]").forEach((b) => (b.onclick = add));
  all<HTMLInputElement>('[data-ce-f="name"], [data-ce-f="cost"]').forEach((i) => (i.onkeydown = (e) => { if (e.key === "Enter") add(); }));
}
