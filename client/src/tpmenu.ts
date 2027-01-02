// Dev Panel → 🧭 Teleport (admins only; owner, 2026-12-16). Every map in the game, sorted by region:
// towns and cities in the order the games visit them, routes by number, then every other place —
// each with the buildings and floors that belong to it folded underneath. Pick a map to see it,
// click the picture to choose the tile you land on, and go.
//
// The list comes from the server (mapcatalog.ts: region, indoors/cave, and where the doors into a
// map land), so maps made in the Map Maker show up by themselves. The picture is the map's own
// texture chunks, the same files the game draws.
import { isWalkable } from "@pn/shared";
import { player } from "./state";
import { teleportToSpot } from "./commands";
import { openSpectator } from "./adminspectate";

interface CatalogMap { n: string; num: number; r: string; k: "in" | "cave" | "out"; w: number; h: number; ev?: string; at?: [number, number] }
interface Node { map?: CatalogMap; label: string; kids: CatalogMap[] }

const REGIONS = ["Kanto", "Johto", "Hoenn", "Sinnoh", "Unova"] as const;
const EVENTS = "Events", OTHER = "Other";
const SEASON_LABEL: Record<string, string> = { christmas: "🎄 Christmas", halloween: "🎃 Halloween", easter: "🥚 Easter", summer: "☀️ Summer", anniversary: "🎂 Anniversary" };

// Towns and cities in the order the games lead you through them. A town that is not listed (a new
// map) still shows, after these.
const TOWN_ORDER: Record<string, string[]> = {
  Kanto: ["Pallet Town", "Viridian City", "Pewter City", "Cerulean City", "Vermilion City", "Lavender Town", "Celadon City", "Saffron City", "Fuchsia City", "Cinnabar Island", "Indigo Plateau",
    "One Island", "Two Island", "Three Island", "Four Island", "Five Island", "Six Island", "Seven Island"],
  Johto: ["New Bark Town", "Cherrygrove City", "Violet City", "Azalea Town", "Goldenrod City", "Ecruteak City", "Olivine City", "Cianwood City", "Mahogany Town", "Blackthorn City"],
  Hoenn: ["Littleroot Town", "Oldale Town", "Petalburg City", "Rustboro City", "Dewford Town", "Slateport City", "Mauville City", "Verdanturf Town", "Fallarbor Town", "Lavaridge Town",
    "Fortree City", "Lilycove City", "Mossdeep City", "Sootopolis City", "Pacifidlog Town", "Ever Grande City"],
  Sinnoh: ["Twinleaf Town", "Sandgem Town", "Jubilife City", "Oreburgh City", "Floaroma Town", "Eterna City", "Hearthome City", "Solaceon Town", "Veilstone City", "Pastoria City",
    "Celestic Town", "Canalave City", "Snowpoint City", "Sunnyshore City", "Fight Area", "Survival Area", "Resort Area"],
  Unova: ["Nuvema Town", "Accumula Town", "Striaton City", "Nacrene City", "Castelia City", "Nimbasa City", "Driftveil City", "Mistralton City", "Icirrus City", "Opelucid City",
    "Lacunosa Town", "Undella Town", "Black City", "Humilau City", "Lentimas Town"],
};
const ROUTE_RE = /^(?:Unova )?Route (\d+)(?: ([A-Z]))?$/;
const natural = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
import { esc } from "./esc";

let catalog: CatalogMap[] | null = null;
let region: string = "";
let query = "";
const open = new Set<string>();     // expanded rows (by label)
let sel: CatalogMap | null = null;  // the map in the preview
let pick: [number, number] | null = null; // the tile chosen on it
let pickNote = "";
let scrollToSel = false; // bring the chosen row into view once, when the list first appears

/** The server sent the map list. */
export function onMapCatalog(m: { maps?: CatalogMap[] }) {
  if (!Array.isArray(m?.maps)) return;
  catalog = m.maps;
  groups.clear();
  // Open on the map you are standing on.
  const here = catalog.find((c) => c.num === player.lastPos?.map);
  if (!region) region = here ? tabOf(here) : "Kanto";
  if (!sel && here) select(here);
  scrollToSel = true;
}
export const mapCatalogLoaded = () => catalog !== null;

// Maps from past years' events that no running event uses any more ("Christmas Town 2017", "Summer
// Island Old", "Easter Island Forest 2018"): they sit with the events, not among a region's places.
const OLD_EVENT = /\b20\d\d\b| Old$|Christmas|Xmas|Santa|Easter|Halloween|Haunted|Corn Maze|Frostbite|Summer (Island|Forest)/i;
const OLD = "old";
const evOf = (c: CatalogMap) => c.ev ?? (OLD_EVENT.test(c.n) ? OLD : undefined);
const tabOf = (c: CatalogMap) => (evOf(c) ? EVENTS : (REGIONS as readonly string[]).includes(c.r) ? c.r : OTHER);

// --- grouping -----------------------------------------------------------------------------------
type Section = { title: string; nodes: Node[] };
const groups = new Map<string, Section[]>();

function sectionsFor(tab: string): Section[] {
  const hit = groups.get(tab); if (hit) return hit;
  const maps = (catalog ?? []).filter((c) => tabOf(c) === tab);
  let out: Section[];
  if (tab === EVENTS) {
    // One section per event, its maps folded the same way.
    const bySeason = new Map<string, CatalogMap[]>();
    for (const c of maps) { const e = evOf(c)!; (bySeason.get(e) ?? bySeason.set(e, []).get(e)!).push(c); }
    out = [...Object.keys(SEASON_LABEL), OLD].filter((s) => bySeason.has(s))
      .map((s) => ({ title: s === OLD ? "🗄 Older events" : SEASON_LABEL[s], nodes: fold(bySeason.get(s)!).sort((a, b) => natural(a.label, b.label)) }));
  } else {
    const nodes = fold(maps);
    const order = TOWN_ORDER[tab] ?? [];
    const isTown = (n: Node) => order.includes(n.label) || / (Town|City)$/.test(n.label);
    const routeKey = (s: string) => { const m = ROUTE_RE.exec(s); return m ? Number(m[1]) * 100 + (m[2] ? m[2].charCodeAt(0) - 64 : 0) : -1; };
    const towns = nodes.filter((n) => n.map && isTown(n))
      .sort((a, b) => (order.indexOf(a.label) + 1 || 999) - (order.indexOf(b.label) + 1 || 999) || natural(a.label, b.label));
    const routes = nodes.filter((n) => !towns.includes(n) && routeKey(n.label) >= 0).sort((a, b) => routeKey(a.label) - routeKey(b.label));
    const places = nodes.filter((n) => !towns.includes(n) && !routes.includes(n)).sort((a, b) => natural(a.label, b.label));
    out = [
      { title: "🏘 Towns & Cities", nodes: towns },
      { title: "🛣 Routes", nodes: routes },
      { title: "🗺 Places", nodes: places },
    ].filter((s) => s.nodes.length);
  }
  groups.set(tab, out);
  return out;
}

/** Fold buildings and floors under the place they belong to: "Vermilion City Pokecenter" under
 *  Vermilion City, "Route 3 Pokecenter" under Route 3. Floors with no map of their own to sit under
 *  ("Silph Co F1" … "F11") get a heading of their shared name. */
function fold(maps: CatalogMap[]): Node[] {
  const byName = new Map(maps.map((c) => [c.n, c]));
  const townByWord = new Map<string, CatalogMap>();
  for (const c of maps) if (c.k === "out" && / (Town|City)$/.test(c.n)) townByWord.set(c.n.split(" ")[0], c);
  const parentOf = (c: CatalogMap): CatalogMap | undefined => {
    // the longest other map whose name starts this one ("Route 104" for "Route 104 House 1")
    const words = c.n.split(" ");
    for (let i = words.length - 1; i > 0; i--) { const p = byName.get(words.slice(0, i).join(" ")); if (p && p !== c) return p; }
    // A building named after its town's first word ("Cerulean House 3" → Cerulean City). Indoors
    // only: Cerulean Cave is a place of its own.
    if (c.k === "in") { const t = townByWord.get(words[0]); if (t && t !== c) return t; }
    return undefined;
  };
  const top = (c: CatalogMap): CatalogMap => { let p = c, q = parentOf(c), guard = 0; while (q && guard++ < 8) { p = q; q = parentOf(q); } return p; };
  const nodes = new Map<string, Node>();
  const loose: CatalogMap[] = [];
  for (const c of maps) {
    const t = top(c);
    if (t === c) { const n = nodes.get(c.n) ?? { label: c.n, kids: [] }; n.map = c; nodes.set(c.n, n); }
    else loose.push(c);
  }
  for (const c of loose) { const t = top(c); (nodes.get(t.n) ?? nodes.set(t.n, { label: t.n, map: t, kids: [] }).get(t.n)!).kids.push(c); }
  // Floors and numbered parts with no parent map: group by their shared stem.
  const stem = (s: string) => (ROUTE_RE.test(s) ? s : s.replace(/ (?:\d+F|B\d+F?|F\d+|\d+|[AB]|Area \d+|Main(?: \d+)?|F\d+_\d+|R\d+(?: 20\d\d)?)$/i, ""));
  const byStem = new Map<string, Node[]>();
  for (const n of nodes.values()) { const s = stem(n.label); if (s !== n.label && !nodes.has(s)) (byStem.get(s) ?? byStem.set(s, []).get(s)!).push(n); }
  for (const [s, list] of byStem) {
    if (list.length < 2) continue;
    const g: Node = { label: s, kids: [] };
    for (const n of list) { nodes.delete(n.label); g.kids.push(n.map!, ...n.kids); }
    nodes.set(s, g);
  }
  // …and whatever else carries a heading's name goes under it ("Mt Silver Summit" under "Mt Silver").
  const heads = [...nodes.values()].filter((n) => !n.map).sort((a, b) => b.label.length - a.label.length);
  for (const n of [...nodes.values()]) {
    if (!n.map) continue;
    const h = heads.find((g) => n.label.startsWith(g.label + " "));
    if (h) { nodes.delete(n.label); h.kids.push(n.map, ...n.kids); }
  }
  for (const h of heads) { // a heading inside a shorter one ("Mt Silver Outside" in "Mt Silver")
    const g = heads.find((o) => o !== h && nodes.has(o.label) && h.label.startsWith(o.label + " "));
    if (g && nodes.has(h.label)) { nodes.delete(h.label); g.kids.push(...h.kids); }
  }
  for (const n of nodes.values()) n.kids.sort((a, b) => natural(a.n, b.n));
  return [...nodes.values()];
}

const regionLabel = (c: CatalogMap) => { const e = evOf(c); return e === OLD ? `Older event · ${c.r || "—"}` : e ? SEASON_LABEL[e] ?? e : c.r || "—"; };

// --- the window ---------------------------------------------------------------------------------
const kindIcon = (c?: CatalogMap) => (!c ? "📁" : c.k === "in" ? "🏠" : c.k === "cave" ? "⛰" : "🌳");
const isHere = (c?: CatalogMap) => !!c && c.num === player.lastPos?.map;

function row(c: CatalogMap, depth: number, label = c.n): string {
  return `<button class="pn-tp-row${sel?.num === c.num ? " on" : ""}${depth ? " kid" : ""}" data-tp-map="${c.num}" title="Map ${c.num}${c.at ? " · doors land at " + c.at.join(",") : ""}">
    <span class="pn-tp-ic">${kindIcon(c)}</span><span class="pn-tp-name">${esc(label)}</span>${isHere(c) ? `<i class="pn-tp-here">you are here</i>` : ""}</button>`;
}
function nodeHtml(n: Node): string {
  const has = n.kids.length > 0;
  const isOpen = open.has(n.label) || (sel != null && n.kids.some((k) => k.num === sel!.num));
  const short = (k: CatalogMap) => (k.n.startsWith(n.label + " ") ? k.n.slice(n.label.length + 1) : k.n);
  const head = n.map
    ? row(n.map, 0)
    : `<button class="pn-tp-row" data-tp-toggle="${esc(n.label)}"><span class="pn-tp-ic">📁</span><span class="pn-tp-name">${esc(n.label)}</span></button>`;
  return `<div class="pn-tp-node">
    <div class="pn-tp-line">${has ? `<button class="pn-tp-tw${isOpen ? " open" : ""}" data-tp-toggle="${esc(n.label)}" title="${isOpen ? "Fold" : "Show"} the ${n.kids.length} place${n.kids.length === 1 ? "" : "s"} inside">▸</button>` : `<span class="pn-tp-tw none"></span>`}${head}${has ? `<span class="pn-tp-n">${n.kids.length}</span>` : ""}</div>
    ${has && isOpen ? `<div class="pn-tp-kids">${n.kids.map((k) => row(k, 1, short(k))).join("")}</div>` : ""}
  </div>`;
}

function listHtml(): string {
  if (!catalog) return `<div class="pn-dev-empty">Loading every map…</div>`;
  const q = query.trim().toLowerCase();
  if (q) {
    const hits = catalog.filter((c) => c.n.toLowerCase().includes(q) || String(c.num) === q).sort((a, b) => natural(a.n, b.n));
    return hits.length
      ? `<div class="pn-tp-sec"><h5>🔎 ${hits.length} match${hits.length === 1 ? "" : "es"}</h5>${hits.slice(0, 300).map((c) => row(c, 0).replace("</button>", `<i class="pn-tp-reg">${esc(regionLabel(c))}</i></button>`)).join("")}</div>`
      : `<div class="pn-dev-empty">No map matches "${esc(query)}".</div>`;
  }
  return sectionsFor(region).map((s) => `<div class="pn-tp-sec"><h5>${s.title} <small>${s.nodes.length}</small></h5>${s.nodes.map(nodeHtml).join("")}</div>`).join("")
    || `<div class="pn-dev-empty">No maps here.</div>`;
}

function previewHtml(): string {
  if (!sel) return `<div class="pn-tp-prev empty"><div class="pn-dev-empty">👈 Pick a map to see it here.</div></div>`;
  const spot = pick ?? sel.at;
  return `<div class="pn-tp-prev">
    <div class="pn-tp-ph"><b>${esc(sel.n)}</b><span>${esc(regionLabel(sel))} · map ${sel.num} · ${sel.w}×${sel.h}</span></div>
    <div class="pn-tp-canvas"><canvas></canvas><div class="pn-tp-coord"></div></div>
    <p class="pn-tp-hint">${pick ? `Landing on <b>${pick[0]}, ${pick[1]}</b>${pickNote ? ` · ${esc(pickNote)}` : ""}` : `Click the map to choose where you land.${sel.at ? ` <span class="pn-tp-dot"></span> = where its doors put you.` : ""}`}</p>
    <div class="pn-tp-go">
      ${pick ? `<button class="pn-dev-btn ghost" data-tp-clear>Clear spot</button>` : ""}
      <span class="pn-ee-grow"></span>
      <button class="pn-dev-btn" data-tp-spectate title="Opens a new tab that watches this map. Nobody sees a spectator, and your trainer stays where it is.">Spectate</button>
      <button class="pn-dev-btn green" data-tp-go>🧭 Teleport${spot ? ` to ${spot[0]}, ${spot[1]}` : ""}</button>
    </div></div>`;
}

export function tpHtml(): string {
  const tabs = [...REGIONS, EVENTS, OTHER].map((t) => {
    const n = catalog ? catalog.filter((c) => tabOf(c) === t).length : 0;
    return catalog && !n ? "" : `<button class="pn-ee-chip${region === t && !query ? " on" : ""}" data-tp-region="${t}">${t === EVENTS ? "🎉 Events" : t}${catalog ? `<i>${n}</i>` : ""}</button>`;
  }).join("");
  return `<div class="pn-tp">
    <div class="pn-tp-left">
      <div class="pn-tp-top"><div class="pn-ee-chips">${tabs}</div>
        <input class="pn-dev-input pn-tp-q" placeholder="🔎 Search every map, e.g. Mt Moon or 151" value="${esc(query)}"/></div>
      <div class="pn-tp-list">${listHtml()}</div>
    </div>
    ${previewHtml()}
  </div>`;
}

// --- picture + spot -----------------------------------------------------------------------------
const WEBP = (() => { try { return document.createElement("canvas").toDataURL("image/webp").startsWith("data:image/webp"); } catch { return false; } })();
const mapData = new Map<number, Promise<any>>();
const imgs = new Map<string, HTMLImageElement>();
const getMap = (num: number) => mapData.get(num) ?? mapData.set(num, fetch(`/maps/map${num}.json`, { cache: "no-cache" }).then((r) => r.json()).catch(() => null)).get(num)!;
const TILE = 32;

function select(c: CatalogMap) {
  if (sel?.num !== c.num) { pick = null; pickNote = ""; }
  sel = c;
  void getMap(c.num); // start loading while the panel paints
}

/** Walkable on foot? (Water counts as not: you would land in the sea.) */
function walkable(m: any, x: number, y: number): boolean {
  const v = m?.collision1?.[y]?.[x];
  return typeof v === "number" && isWalkable(v, { surfing: false });
}
/** The walkable tile closest to (x, y), searching outwards. */
function nearestWalkable(m: any, x: number, y: number): [number, number] | null {
  const w = m?.width ?? 0, h = m?.height ?? 0;
  for (let r = 0; r <= Math.max(w, h); r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const tx = x + dx, ty = y + dy;
      if (tx >= 0 && ty >= 0 && tx < w && ty < h && walkable(m, tx, ty)) return [tx, ty];
    }
  return null;
}

async function drawPreview(w: HTMLElement) {
  const c = sel; if (!c) return;
  const canvas = w.querySelector<HTMLCanvasElement>(".pn-tp-canvas canvas"); if (!canvas) return;
  const box = canvas.parentElement!;
  const m = await getMap(c.num);
  if (sel !== c || !canvas.isConnected) return;
  const W = c.w * TILE, H = c.h * TILE;
  const scale = Math.min((box.clientWidth || 380) / W, 320 / H, 1);
  canvas.width = Math.max(1, Math.round(W * scale)); canvas.height = Math.max(1, Math.round(H * scale));
  const g = canvas.getContext("2d")!;
  g.imageSmoothingEnabled = scale < 0.5;
  const paint = () => {
    if (!canvas.isConnected) return;
    g.fillStyle = "#0e1119"; g.fillRect(0, 0, canvas.width, canvas.height);
    const cols = m?.texCols ?? 0, rows = m?.texRows ?? 0;
    for (const layer of m?.texUpper ? [1, 2] : [1])
      for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
        const url = `/cdn/Maps//MapTextures/${c.num}/${layer}_${gy * cols + gx}.png${WEBP ? ".webp" : ""}${m?.texVersion ? `?v=${m.texVersion}` : ""}`;
        let im = imgs.get(url);
        if (!im) { im = new Image(); im.onload = () => { if (sel === c) paint(); }; im.src = url; imgs.set(url, im); }
        // A piece covers up to 2048 px of the map (its file is that size: the last row/column is smaller).
        if (im.complete && im.naturalWidth) g.drawImage(im, gx * 2048 * scale, gy * 2048 * scale, Math.min(2048, W - gx * 2048) * scale, Math.min(2048, H - gy * 2048) * scale);
      }
    if (!cols) { g.fillStyle = "#8a93a8"; g.font = "12px system-ui"; g.fillText("This map has no picture.", 10, 20); }
    const mark = (t: [number, number], color: string, ring: boolean) => {
      const s = Math.max(TILE * scale, 6), x = t[0] * TILE * scale + (TILE * scale) / 2, y = t[1] * TILE * scale + (TILE * scale) / 2;
      g.beginPath(); g.arc(x, y, s / 2 + (ring ? 3 : 0), 0, Math.PI * 2);
      g.fillStyle = color; g.fill(); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
    };
    if (c.at) mark(c.at, "rgba(46,204,113,.9)", false);
    if (pick) mark(pick, "rgba(224,83,61,.95)", true);
  };
  paint();
  const tileAt = (e: MouseEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [Math.floor(((e.clientX - r.left) / r.width) * c.w), Math.floor(((e.clientY - r.top) / r.height) * c.h)];
  };
  const coord = box.querySelector<HTMLElement>(".pn-tp-coord")!;
  canvas.onmousemove = (e) => { const [x, y] = tileAt(e); coord.textContent = `${x}, ${y}${walkable(m, x, y) ? "" : " · blocked"}`; coord.style.opacity = "1"; };
  canvas.onmouseleave = () => (coord.style.opacity = "0");
  canvas.onclick = (e) => {
    const [x, y] = tileAt(e);
    const ok = walkable(m, x, y) ? [x, y] as [number, number] : nearestWalkable(m, x, y);
    if (!ok) return;
    pick = ok;
    pickNote = ok[0] === x && ok[1] === y ? "" : `moved from ${x}, ${y} (not walkable)`;
    rerender?.();
  };
}

let rerender: (() => void) | null = null;

/** Hook the tab up. `close` shuts the Dev Panel once we go. */
export function wireTp(w: HTMLElement, send: (t: string, m?: Record<string, unknown>) => void, repaint: () => void, say: (ok: boolean, t: string) => void, close: () => void) {
  rerender = repaint;
  if (!catalog) send("dev:maps");
  const all = <T extends HTMLElement>(s: string) => [...w.querySelectorAll<T>(s)];
  const list = w.querySelector<HTMLElement>(".pn-tp-list");
  const keepScroll = (fn: () => void) => { const top = list?.scrollTop ?? 0; fn(); const l = w.querySelector<HTMLElement>(".pn-tp-list"); if (l) l.scrollTop = top; };
  all("[data-tp-region]").forEach((b) => (b.onclick = () => { region = b.dataset.tpRegion!; query = ""; repaint(); }));
  const q = w.querySelector<HTMLInputElement>(".pn-tp-q");
  if (q) q.oninput = () => { query = q.value; repaint(); const f = w.querySelector<HTMLInputElement>(".pn-tp-q"); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } };
  all("[data-tp-toggle]").forEach((b) => (b.onclick = () => { const k = b.dataset.tpToggle!; if (open.has(k)) open.delete(k); else open.add(k); keepScroll(repaint); }));
  const byNum = (n: string | undefined) => catalog?.find((c) => c.num === Number(n));
  all("[data-tp-map]").forEach((b) => {
    b.onclick = () => { const c = byNum(b.dataset.tpMap); if (c) { select(c); keepScroll(repaint); } };
    b.ondblclick = () => { const c = byNum(b.dataset.tpMap); if (c) { select(c); void go(); } };
  });
  all("[data-tp-clear]").forEach((b) => (b.onclick = () => { pick = null; pickNote = ""; repaint(); }));
  const go = async () => {
    const c = sel; if (!c) return;
    const m = await getMap(c.num);
    // Your spot, else where the doors land, else the walkable tile nearest the middle.
    const spot = pick ?? (c.at && walkable(m, c.at[0], c.at[1]) ? c.at : null) ?? c.at ?? nearestWalkable(m, c.w >> 1, c.h >> 1);
    if (!spot) return say(false, `${c.n} has nowhere to stand.`);
    if (!teleportToSpot(c.num, spot[0], spot[1], c.n)) return say(false, "Teleport isn't ready yet: try again in a moment.");
    close();
  };
  all("[data-tp-go]").forEach((b) => (b.onclick = () => void go()));
  // Spectate that map in a new tab (adminspectate.ts), looking at the chosen spot or where its doors land.
  all("[data-tp-spectate]").forEach((b) => (b.onclick = () => {
    const c = sel; if (!c) return;
    const spot = pick ?? c.at ?? [c.w >> 1, c.h >> 1];
    const opened = openSpectator(c.num, spot[0], spot[1]);
    say(opened, opened ? `Spectating ${c.n} in a new tab. Close the tab to stop.` : "Your browser blocked the new tab. Allow pop-ups for this site and try again.");
  }));
  void drawPreview(w);
  if (scrollToSel && catalog) { scrollToSel = false; w.querySelector<HTMLElement>(".pn-tp-row.on")?.scrollIntoView({ block: "center" }); }
}
