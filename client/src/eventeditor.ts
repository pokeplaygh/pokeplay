// Dev Panel → 🎄 Event Editor (admins only), and a trainer's 🎯 Next Encounter. The server checks
// admin rank on every message and validates everything (server eventcfg.ts, forcedwild.ts); this
// is only the face of it. Edits are drafts until Save, so nothing reaches players half-done.
import { iconHtml, allItems } from "./items";
import { showItemPicker } from "./ui";
import { dexList } from "./pokedata";

type Season = "christmas" | "halloween" | "easter" | "summer" | "anniversary";
interface ShopEntry { name: string; cost: number; type: "item" | "pokemon" }
interface DropEntry { item: string; qty: number; chance: number }
interface Leader { key: string; season: Season; map: string; name: string; boss: boolean; drops: { items: DropEntry[]; once: boolean } }
interface Cfg { seasons: Season[]; shops: Partial<Record<Season, { shop: string; items: ShopEntry[]; edited: boolean; currency: string }>>; leaders: Leader[] }

const SEASON_LABEL: Record<Season, string> = { christmas: "🎄 Christmas", halloween: "🎃 Halloween", easter: "🥚 Easter", summer: "☀️ Summer", anniversary: "🎂 Anniversary" };
const SHOP_TITLE: Record<string, string> = { christmasShop: "Santa's Christmas Shop", witchShop: "The Witch's Exchange", summerShop: "The Summer Sailor", anniversaryShop: "The Treat Exchanger" };

let cfg: Cfg | null = null;
let season: Season = "christmas";
let shopDraft: Record<string, ShopEntry[]> = {};
let dropDraft: Record<string, { items: DropEntry[]; once: boolean }> = {};
let shopFilter = "";
let addType: "item" | "pokemon" = "item";
// The item chosen in the picker for each add row, kept across repaints until it is added.
let pickShop = "";
const pickDrop: Record<string, string> = {};

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const monKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

let monList = "";
/** The name suggestions for the Pokémon add box. Built once. (Items are chosen in the picker.) */
function datalists(): string {
  if (!monList) monList = dexList().map((d) => `<option value="${esc(d.sp.name)}"></option>`).join("");
  return `<datalist id="pn-ee-mons">${monList}</datalist>`;
}
/** The "choose an item" button: opens the item picker; shows the chosen item's icon and name. */
const pickBtn = (name: string, attr: string) => `<button type="button" class="pn-dev-input pn-ee-pick" ${attr} title="Browse every item by category">${name
  ? `${iconHtml(name, "pn-dev-iicon")}<span title="${esc(name)}">${esc(name)}</span><i class="pn-ee-pickch">change</i>`
  : `<span class="pn-ee-pickph">🎒 Choose an item…</span>`}</button>`;

/** The server sent the settings: take them, and start every draft again from them. */
export function onEventCfg(m: Cfg) {
  if (!m || typeof m !== "object") return;
  cfg = m;
  shopDraft = {}; dropDraft = {};
  for (const s of Object.values(m.shops)) if (s) shopDraft[s.shop] = s.items.map((i) => ({ ...i }));
  for (const l of m.leaders) dropDraft[l.key] = { items: l.drops.items.map((d) => ({ ...d })), once: l.drops.once };
}
const shopDirty = (id: string) => { const s = Object.values(cfg?.shops ?? {}).find((x) => x?.shop === id); return !!s && !same(s.items, shopDraft[id]); };
const dropDirty = (key: string) => { const l = cfg?.leaders.find((x) => x.key === key); return !!l && !same({ items: l.drops.items, once: l.drops.once }, dropDraft[key]); };

let arm: (key: string, label: string) => string = (_k, l) => l;
function shopCard(): string {
  const s = cfg!.shops[season];
  if (!s) return `<div class="pn-dev-card pn-ee-card"><div class="pn-dev-cardh"><h4>🛒 Shop</h4></div><div class="pn-dev-empty">${season === "easter" ? "Easter has no exchanger in the game, so there is no shop to fill." : "This event has no shop."}</div></div>`;
  const list = shopDraft[s.shop] ?? [];
  const f = shopFilter.trim().toLowerCase();
  const rows = list.map((e, i) => ({ e, i })).filter(({ e }) => !f || e.name.toLowerCase().includes(f))
    .sort((a, b) => b.e.cost - a.e.cost) // the shop shows priciest first: so does this
    .map(({ e, i }) => `<div class="pn-ee-row">
        <span class="pn-ee-ic">${e.type === "pokemon" ? `<img src="/pokemon/front/${esc(monKey(e.name))}.png" alt="" onerror="this.style.visibility='hidden'"/>` : iconHtml(e.name, "pn-dev-iicon")}</span>
        <span class="pn-ee-name">${esc(e.name)}${e.type === "pokemon" ? ` <i class="pn-ee-tag">Pokémon</i>` : ""}</span>
        <label class="pn-ee-price" title="Price in ${esc(s.currency)}s">${iconHtml(s.currency, "pn-ee-coin")}<input class="pn-dev-input" type="number" min="1" value="${e.cost}" data-ee-cost="${i}"/></label>
        <button class="pn-dev-del" data-ee-rm="${i}" title="Take it out of the shop">✕</button></div>`).join("");
  const dirty = shopDirty(s.shop);
  return `<div class="pn-dev-card pn-ee-card">
    <div class="pn-dev-cardh"><h4>🛒 ${esc(SHOP_TITLE[s.shop] ?? s.shop)}</h4><span class="pn-dev-pill${s.edited ? " on" : ""}">${s.edited ? "● Edited" : "○ Original stock"}</span></div>
    <p>Paid in ${iconHtml(s.currency, "pn-ee-coin")} <b>${esc(s.currency)}s</b> · ${list.length} for sale · players see changes as soon as you save.</p>
    <div class="pn-ee-add">
      <div class="pn-ee-seg"><button class="${addType === "item" ? "on" : ""}" data-ee-type="item">🎒 Item</button><button class="${addType === "pokemon" ? "on" : ""}" data-ee-type="pokemon">🐾 Pokémon</button></div>
      ${addType === "item"
        ? `${pickBtn(pickShop, "data-ee-pick")}<input type="hidden" data-ee-f="name" value="${esc(pickShop)}"/>`
        : `<input class="pn-dev-input" data-ee-f="name" list="pn-ee-mons" placeholder="Any Pokémon, e.g. Delibird"/>`}
      <input class="pn-dev-input w70" data-ee-f="cost" type="number" min="1" placeholder="Price"/>
      <button class="pn-dev-btn green" data-ee-add>＋ Add</button>
    </div>
    <input class="pn-dev-input pn-ee-filter" placeholder="🔎 Find in this shop" value="${esc(shopFilter)}"/>
    <div class="pn-ee-list">${rows || `<div class="pn-dev-empty">${list.length ? "Nothing matches." : "The shop is empty. Add something above."}</div>`}</div>
    <div class="pn-ee-foot">
      <button class="pn-dev-btn ghost" data-ee-reset${s.edited ? "" : " disabled"} title="Throw away the edits and sell the game's original stock">${arm("ee-reset", "↺ Original stock")}</button>
      <span class="pn-ee-grow"></span>
      <button class="pn-dev-btn ghost" data-ee-undo${dirty ? "" : " disabled"}>Undo</button>
      <button class="pn-dev-btn green" data-ee-saveshop${dirty ? "" : " disabled"}>${dirty ? "💾 Save shop" : "Saved"}</button>
    </div></div>`;
}

function leaderBlock(l: Leader): string {
  const d = dropDraft[l.key] ?? { items: [], once: true };
  const dirty = dropDirty(l.key);
  const rows = d.items.map((e, i) => `<div class="pn-ee-row">
      <span class="pn-ee-ic">${iconHtml(e.item, "pn-dev-iicon")}</span><span class="pn-ee-name">${esc(e.item)}</span>
      <label class="pn-ee-mini" title="How many">×<input class="pn-dev-input" type="number" min="1" max="999" value="${e.qty}" data-ee-dq="${esc(l.key)}|${i}"/></label>
      <label class="pn-ee-mini" title="Chance per win">%<input class="pn-dev-input" type="number" min="0.01" max="100" step="any" value="${e.chance}" data-ee-dc="${esc(l.key)}|${i}"/></label>
      <button class="pn-dev-del" data-ee-drm="${esc(l.key)}|${i}" title="Remove">✕</button></div>`).join("");
  return `<div class="pn-ee-leader${l.boss ? " boss" : ""}">
    <div class="pn-ee-lh"><b>${esc(l.name)}</b>${l.boss ? `<i class="pn-ee-tag boss">Gym boss</i>` : `<i class="pn-ee-tag">Trainer</i>`}<small>${esc(l.map)}</small></div>
    ${rows || `<div class="pn-ee-none">Drops nothing yet.</div>`}
    <div class="pn-ee-add">
      ${pickBtn(pickDrop[l.key] ?? "", `data-ee-dpick="${esc(l.key)}"`)}<input type="hidden" data-ee-di="${esc(l.key)}" value="${esc(pickDrop[l.key] ?? "")}"/>
      <input class="pn-dev-input w70" data-ee-dqn="${esc(l.key)}" type="number" min="1" value="1" title="How many"/>
      <input class="pn-dev-input w70" data-ee-dcn="${esc(l.key)}" type="number" min="0.01" max="100" step="any" value="100" title="Chance per win, %"/>
      <button class="pn-dev-btn green" data-ee-dadd="${esc(l.key)}">＋ Add</button>
    </div>
    <div class="pn-ee-foot">
      <label class="pn-dev-check" title="Off: every win pays the drops again"><input type="checkbox" data-ee-once="${esc(l.key)}"${d.once ? " checked" : ""}/> Only a trainer's first win</label>
      <span class="pn-ee-grow"></span>
      <button class="pn-dev-btn green small" data-ee-savedrops="${esc(l.key)}"${dirty ? "" : " disabled"}>${dirty ? "💾 Save" : "Saved"}</button>
    </div></div>`;
}

function dropsCard(): string {
  const leaders = cfg!.leaders.filter((l) => l.season === season);
  return `<div class="pn-dev-card pn-ee-card">
    <div class="pn-dev-cardh"><h4>🏆 Gym drops</h4><span class="pn-dev-pill${leaders.some((l) => l.drops.items.length) ? " on" : ""}">${leaders.filter((l) => l.drops.items.length).length} set</span></div>
    <p>What a leader drops when a trainer beats him. Every drop is <b>untradeable</b>: it can't be traded or sold.</p>
    <div class="pn-ee-list">${leaders.length ? leaders.map(leaderBlock).join("") : `<div class="pn-dev-empty">This event has no gym.</div>`}</div></div>`;
}

export function eventEditorHtml(armLabel?: (key: string, label: string) => string): string {
  if (armLabel) arm = armLabel; // "Sure? Click again" on a button that needs two clicks
  if (!cfg) return `<div class="pn-dev-scroll"><div class="pn-dev-empty">Loading the events…</div></div>`;
  const chips = cfg.seasons.map((s) => {
    const n = (cfg!.shops[s]?.edited ? 1 : 0) + cfg!.leaders.filter((l) => l.season === s && l.drops.items.length).length;
    return `<button class="pn-ee-chip${season === s ? " on" : ""}" data-ee-season="${s}">${SEASON_LABEL[s]}${n ? `<i>${n}</i>` : ""}</button>`;
  }).join("");
  return `<div class="pn-dev-scroll">${datalists()}
    <div class="pn-ee-top"><div class="pn-ee-chips">${chips}</div><button class="pn-dev-btn ghost" data-ee-refresh>↻ Refresh</button></div>
    <div class="pn-ee-grid">${shopCard()}${dropsCard()}</div></div>`;
}

/** Hook up the editor's buttons. `repaint` redraws the panel; `say` shows a status line. */
export function wireEventEditor(w: HTMLElement, send: (t: string, m?: Record<string, unknown>) => void, repaint: () => void, say: (ok: boolean, t: string) => void, confirmFirst: (key: string, act: () => void) => void) {
  const all = <T extends HTMLElement>(sel: string) => [...w.querySelectorAll<T>(sel)];
  const s = cfg?.shops[season];
  const keepFocus = (sel: string) => { repaint(); const f = w.querySelector<HTMLInputElement>(sel); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } };
  const footRefresh = () => {
    // Prices and counts are typed in place: only the Save/Undo buttons change, not the whole panel.
    if (s) { const dirty = shopDirty(s.shop); const b = w.querySelector<HTMLButtonElement>("[data-ee-saveshop]"); if (b) { b.disabled = !dirty; b.textContent = dirty ? "💾 Save shop" : "Saved"; } const u = w.querySelector<HTMLButtonElement>("[data-ee-undo]"); if (u) u.disabled = !dirty; }
    all<HTMLButtonElement>("[data-ee-savedrops]").forEach((b) => { const dirty = dropDirty(b.dataset.eeSavedrops!); b.disabled = !dirty; b.textContent = dirty ? "💾 Save" : "Saved"; });
  };
  all("[data-ee-season]").forEach((b) => (b.onclick = () => { season = b.dataset.eeSeason as Season; shopFilter = ""; repaint(); }));
  all("[data-ee-refresh]").forEach((b) => (b.onclick = () => send("dev:eventcfg")));
  all("[data-ee-type]").forEach((b) => (b.onclick = () => { addType = b.dataset.eeType as "item" | "pokemon"; repaint(); }));
  const filter = w.querySelector<HTMLInputElement>(".pn-ee-filter");
  if (filter) filter.oninput = () => { shopFilter = filter.value; keepFocus(".pn-ee-filter"); };
  if (s) {
    const list = () => (shopDraft[s.shop] ??= []);
    all<HTMLInputElement>("[data-ee-cost]").forEach((inp) => (inp.oninput = () => { const e = list()[Number(inp.dataset.eeCost)]; if (e) e.cost = Math.floor(Number(inp.value)) || 0; footRefresh(); }));
    all("[data-ee-rm]").forEach((b) => (b.onclick = () => { list().splice(Number(b.dataset.eeRm), 1); repaint(); }));
    const add = () => {
      const nameEl = w.querySelector<HTMLInputElement>('[data-ee-f="name"]'), costEl = w.querySelector<HTMLInputElement>('[data-ee-f="cost"]');
      const typed = (nameEl?.value ?? "").trim(), cost = Math.floor(Number(costEl?.value));
      if (!typed) return say(false, addType === "item" ? "Choose an item first." : "Type a Pokémon first.");
      let name = typed;
      if (addType === "item") {
        const hit = allItems().find((i) => i.name.toLowerCase() === typed.toLowerCase());
        if (!hit) return say(false, `No item called "${typed}". Pick one from the list.`);
        name = hit.name;
      } else {
        const hit = dexList().find((d) => d.sp.name.toLowerCase() === typed.toLowerCase() || d.key === monKey(typed));
        if (!hit) return say(false, `No Pokémon called "${typed}".`);
        name = hit.sp.name;
      }
      if (!(cost >= 1)) return say(false, "Give it a price (1 or more).");
      if (list().some((e) => e.type === addType && e.name === name)) return say(false, `${name} is already in the shop: change its price in the list.`);
      list().push({ name, cost, type: addType });
      if (addType === "item") pickShop = "";
      repaint();
      say(true, `Added ${name} for ${cost.toLocaleString("en-US")}. Save the shop to put it on sale.`);
      if (addType === "pokemon") w.querySelector<HTMLInputElement>('[data-ee-f="name"]')?.focus();
    };
    all("[data-ee-pick]").forEach((b) => (b.onclick = () => {
      const price = w.querySelector<HTMLInputElement>('[data-ee-f="cost"]')?.value; // survives the repaint
      showItemPicker({
        title: `Add to ${SHOP_TITLE[s.shop] ?? "the shop"}`,
        hint: "Click an item to choose it, then give it a price.",
        mark: (n) => (list().some((e) => e.type === "item" && e.name === n) ? "In this shop" : undefined),
        onPick: (n) => {
          pickShop = n; repaint();
          const c = w.querySelector<HTMLInputElement>('[data-ee-f="cost"]');
          if (c) { if (price) c.value = price; c.focus(); }
        },
      });
    }));
    all("[data-ee-add]").forEach((b) => (b.onclick = add));
    all<HTMLInputElement>('[data-ee-f="name"], [data-ee-f="cost"]').forEach((i) => (i.onkeydown = (e) => { if (e.key === "Enter") add(); }));
    all("[data-ee-undo]").forEach((b) => (b.onclick = () => { shopDraft[s.shop] = s.items.map((i) => ({ ...i })); repaint(); }));
    all("[data-ee-saveshop]").forEach((b) => (b.onclick = () => {
      const bad = list().find((e) => !(e.cost >= 1));
      if (bad) return say(false, `${bad.name} needs a price of 1 or more.`);
      send("dev:eventshop", { shop: s.shop, items: list() });
    }));
    all("[data-ee-reset]").forEach((b) => (b.onclick = () => confirmFirst("ee-reset", () => send("dev:eventshop", { shop: s.shop, reset: true }))));
  }
  // Gym drops
  const at = (v: string) => { const [key, i] = [v.slice(0, v.lastIndexOf("|")), Number(v.slice(v.lastIndexOf("|") + 1))]; return { d: dropDraft[key], i }; };
  all<HTMLInputElement>("[data-ee-dq]").forEach((inp) => (inp.oninput = () => { const { d, i } = at(inp.dataset.eeDq!); if (d?.items[i]) d.items[i].qty = Math.floor(Number(inp.value)) || 0; footRefresh(); }));
  all<HTMLInputElement>("[data-ee-dc]").forEach((inp) => (inp.oninput = () => { const { d, i } = at(inp.dataset.eeDc!); if (d?.items[i]) d.items[i].chance = Number(inp.value) || 0; footRefresh(); }));
  all("[data-ee-drm]").forEach((b) => (b.onclick = () => { const { d, i } = at(b.dataset.eeDrm!); d?.items.splice(i, 1); repaint(); }));
  all<HTMLInputElement>("[data-ee-once]").forEach((c) => (c.onchange = () => { const d = dropDraft[c.dataset.eeOnce!]; if (d) d.once = c.checked; footRefresh(); }));
  all<HTMLButtonElement>("[data-ee-dadd]").forEach((b) => (b.onclick = () => {
    const key = b.dataset.eeDadd!, box = b.closest(".pn-ee-add")!;
    const typed = (box.querySelector<HTMLInputElement>("[data-ee-di]")?.value ?? "").trim();
    const qty = Math.floor(Number(box.querySelector<HTMLInputElement>("[data-ee-dqn]")?.value));
    const chance = Number(box.querySelector<HTMLInputElement>("[data-ee-dcn]")?.value);
    const hit = allItems().find((i) => i.name.toLowerCase() === typed.toLowerCase());
    if (!hit) return say(false, typed ? `No item called "${typed}".` : "Choose an item first.");
    if (!(qty >= 1 && qty <= 999)) return say(false, "How many: 1 to 999.");
    if (!(chance > 0 && chance <= 100)) return say(false, "Chance: above 0, up to 100%.");
    (dropDraft[key] ??= { items: [], once: true }).items.push({ item: hit.name, qty, chance });
    delete pickDrop[key];
    repaint();
    say(true, `Added ${hit.name}. Save to make it drop.`);
  }));
  all<HTMLButtonElement>("[data-ee-dpick]").forEach((b) => (b.onclick = () => {
    const key = b.dataset.eeDpick!, l = cfg?.leaders.find((x) => x.key === key);
    // Keep what was typed in this row's boxes: the repaint after picking would reset them.
    const box = b.closest(".pn-ee-add")!;
    const qty = box.querySelector<HTMLInputElement>("[data-ee-dqn]")?.value, chance = box.querySelector<HTMLInputElement>("[data-ee-dcn]")?.value;
    showItemPicker({
      title: `${l?.name ?? "Leader"} drops…`,
      hint: "Click an item to choose it, then set how many and the chance.",
      mark: (n) => (dropDraft[key]?.items.some((e) => e.item === n) ? "Already drops" : undefined),
      onPick: (n) => {
        pickDrop[key] = n; repaint();
        const nb = w.querySelector<HTMLInputElement>(`[data-ee-dqn="${CSS.escape(key)}"]`), nc = w.querySelector<HTMLInputElement>(`[data-ee-dcn="${CSS.escape(key)}"]`);
        if (nb && qty) nb.value = qty;
        if (nc && chance) nc.value = chance;
        nb?.focus();
      },
    });
  }));
  all<HTMLButtonElement>("[data-ee-savedrops]").forEach((b) => (b.onclick = () => {
    const key = b.dataset.eeSavedrops!, d = dropDraft[key];
    if (d) send("dev:eventdrops", { key, items: d.items, once: d.once });
  }));
}

// --- 🎯 Next Encounter (a trainer's sub-tab in the Players tab) ------------------------------------
const RARITIES = ["Common", "Uncommon", "Rare", "VeryRare", "ExtremelyRare"] as const;
const R_LABEL: Record<string, string> = { Common: "Common", Uncommon: "Uncommon", Rare: "Rare", VeryRare: "Very Rare", ExtremelyRare: "Extremely Rare" };
interface ForceInfo { name: string; forced: { rarity?: string; species?: string; shiny: boolean; by: string; at: number; text: string } | null; map: string; rarities: Record<"grass" | "surf" | "fish", string[]> | null }
let force: ForceInfo | null = null;
let fMode: "rarity" | "species" = "rarity";
let fRarity: string = "ExtremelyRare";
let fShiny = false;
export function onForceWild(m: ForceInfo) { if (m && typeof m === "object") force = m; }
export const forceFor = (name: string) => (force?.name === name ? force : null);

export function forceHtml(name: string): string {
  const f = forceFor(name);
  if (!f) return `<div class="pn-dev-empty">Loading…</div>`;
  const have = new Set(f.rarities ? [...f.rarities.grass, ...f.rarities.surf, ...f.rarities.fish] : []);
  const where = (r: string) => f.rarities ? (["grass", "surf", "fish"] as const).filter((m) => f.rarities![m].includes(r)).map((m) => (m === "grass" ? "🌿" : m === "surf" ? "🌊" : "🎣")).join("") : "";
  const pending = f.forced
    ? `<div class="pn-ee-pending"><span>🎯 Waiting: <b>${esc(f.forced.text)}</b></span><small>set by ${esc(f.forced.by)} · ${new Date(f.forced.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small><button class="pn-dev-btn small red" data-fw-clear>Clear</button></div>`
    : `<div class="pn-ee-none">Nothing set: their next wild Pokémon is a normal one.</div>`;
  return `<div class="pn-dev-cards"><div class="pn-dev-card pn-ee-force">
    <div class="pn-dev-cardh"><h4>🎯 Next encounter</h4>${f.forced ? `<span class="pn-dev-pill on">● Set</span>` : `<span class="pn-dev-pill">○ None</span>`}</div>
    <p>Their next wild battle, on grass, water or a rod, anywhere. Used once.${f.map ? ` They are on <b>${esc(f.map)}</b> now.` : " They are offline: it waits for them."}</p>
    ${pending}
    <div class="pn-ee-seg wide"><button class="${fMode === "rarity" ? "on" : ""}" data-fw-mode="rarity">🎲 Random of a rarity</button><button class="${fMode === "species" ? "on" : ""}" data-fw-mode="species">🐾 A Pokémon I pick</button></div>
    ${fMode === "rarity"
      ? `<div class="pn-ee-rar">${RARITIES.map((r) => `<button class="pn-ee-rbtn r-${r}${fRarity === r ? " on" : ""}${f.rarities && !have.has(r) ? " none" : ""}" data-fw-r="${r}" title="${f.rarities ? (have.has(r) ? `On ${esc(f.map)}: ${where(r)}` : `${esc(f.map)} has no ${R_LABEL[r]} Pokémon: it waits for a map that has one`) : ""}">${R_LABEL[r]}${f.rarities ? `<small>${have.has(r) ? where(r) : "not here"}</small>` : ""}</button>`).join("")}</div>
         <small class="pn-ee-hint">A random Pokémon of that rarity from wherever they meet it. If that map has none, it waits for a map that has one.</small>`
      : `<input class="pn-dev-input" data-fw-sp list="pn-ee-mons" placeholder="Any Pokémon, e.g. Dratini"/>${datalists()}
         <small class="pn-ee-hint">That Pokémon, at the area's level, wherever they meet it next.</small>`}
    <div class="pn-ee-foot"><label class="pn-dev-check"><input type="checkbox" data-fw-shiny${fShiny ? " checked" : ""}/> ✨ Make it shiny</label><span class="pn-ee-grow"></span>
      <button class="pn-dev-btn green" data-fw-set>Set next encounter</button></div>
  </div></div>`;
}

export function wireForce(w: HTMLElement, name: string, send: (t: string, m?: Record<string, unknown>) => void, repaint: () => void, say: (ok: boolean, t: string) => void) {
  const all = <T extends HTMLElement>(sel: string) => [...w.querySelectorAll<T>(sel)];
  all("[data-fw-mode]").forEach((b) => (b.onclick = () => { fMode = b.dataset.fwMode as "rarity" | "species"; repaint(); }));
  all("[data-fw-r]").forEach((b) => (b.onclick = () => { fRarity = b.dataset.fwR!; repaint(); }));
  all<HTMLInputElement>("[data-fw-shiny]").forEach((c) => (c.onchange = () => { fShiny = c.checked; }));
  all("[data-fw-clear]").forEach((b) => (b.onclick = () => send("dev:forcewild", { name, action: "clear" })));
  all("[data-fw-set]").forEach((b) => (b.onclick = () => {
    if (fMode === "species") {
      const sp = (w.querySelector<HTMLInputElement>("[data-fw-sp]")?.value ?? "").trim();
      if (!sp) return say(false, "Type a Pokémon first.");
      send("dev:forcewild", { name, action: "set", species: sp, shiny: fShiny });
    } else send("dev:forcewild", { name, action: "set", rarity: fRarity, shiny: fShiny });
  }));
}
