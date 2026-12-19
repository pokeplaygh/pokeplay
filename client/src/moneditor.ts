// Admin Pokémon editor: open any trainer's Pokémon in the Summary window, and set its IVs, EVs,
// nature and ability. Admins only: the Edit button is drawn only for an admin, and the server
// (dev:mon / dev:monset in WorldRoom, devMonSet in server/src/devpanel.ts) re-checks the rank and
// every value, writes the save, logs it to the Dev Panel's Log and syncs the owner if online.
import type { Room } from "@colyseus/sdk";
import { showSummary, showToast } from "./ui";
import { player, NATURES, natureMult, type OwnedPokemon, type StatKey } from "./state";
import { species, realStat } from "./pokedata";
import { isAdmin } from "./commands";
import { monSprite } from "./monsprite";

interface MonMsg { name: string; where: "party" | "storage" | "boxMons"; mine: boolean; mon: OwnedPokemon; abilities: string[] }

const STATS: StatKey[] = ["hp", "atk", "def", "spa", "spd", "spe"];
const LABEL: Record<string, string> = { hp: "HP", atk: "Attack", def: "Defense", spa: "Sp. Atk", spd: "Sp. Def", spe: "Speed" };
const SHORT: Record<string, string> = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };
const PLACE: Record<string, string> = { party: "Party", storage: "PC", boxMons: "Item Box" };
const IV_MAX = 31, EV_MAX = 252, EV_TOTAL = 510;

let room: Room | undefined;
/** The answer we are waiting for: show the Summary, open the editor, or (after Save) show the result. */
let waiting: { uid: string; then: "view" | "edit" | "saved" } | null = null;
let editor: HTMLDivElement | null = null;

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export function bindMonEditor(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("dev:mon", (m: MonMsg) => {
    if (!waiting || !m?.mon || m.mon.uid !== waiting.uid) return;
    const then = waiting.then;
    waiting = null;
    if (then === "edit") return openEditor(m);
    closeEditor();
    showMonSummary(m);
  });
}

/** The Dev Panel's answer to an edit (it shows it too). A refusal stays in the editor. */
export function monEditorResult(ok: boolean, text: string) {
  if (!editor || waiting?.then !== "saved") return;
  if (ok) { showToast(text.length > 90 ? "Saved." : text, 2600); return; }
  waiting = null;
  setNote(text, true);
  editor.querySelector<HTMLButtonElement>("[data-save]")!.disabled = false;
}

/** Open a trainer's Pokémon (found by uid) in the Summary window, on top of the Dev Panel. */
export function viewMon(owner: string, uid: string) {
  if (!room || !isAdmin() || !uid) return;
  waiting = { uid, then: "view" };
  room.send("dev:mon", { name: owner, uid });
}

/** Open the editor for one Pokémon. It is read fresh from the server first. */
export function editMon(owner: string, mon: OwnedPokemon) {
  if (!isAdmin()) return;
  if (!room) return showToast("Not connected to the server.");
  if (!mon.uid) return showToast("This Pokémon can't be edited yet. Try again after it has been saved.");
  waiting = { uid: mon.uid, then: "edit" };
  room.send("dev:mon", { name: owner, uid: mon.uid });
}

/** Your own Pokémon opens as your live copy (held item, release …); anyone else's is read only. */
function showMonSummary(m: MonMsg) {
  const local = m.mine ? [...player.party, ...player.storage].find((x) => x.uid === m.mon.uid) : undefined;
  if (local) showSummary(local, { topmost: true, overDev: true });
  else showSummary(m.mon, { viewOnly: true, topmost: true, overDev: true, owner: m.name });
}

// --- the editor -------------------------------------------------------------------------------------
function closeEditor() { editor?.remove(); editor = null; }
function setNote(text: string, bad = false) {
  const n = editor?.querySelector<HTMLElement>(".pn-me-note");
  if (n) { n.textContent = text; n.classList.toggle("bad", bad); }
}

function natureLabel(n: string): string {
  const up = STATS.find((k) => natureMult(n, k) > 1), down = STATS.find((k) => natureMult(n, k) < 1);
  return up && down ? `${n}  (+${SHORT[up]}, −${SHORT[down]})` : `${n}  (neutral)`;
}

function openEditor(m: MonMsg) {
  closeEditor();
  const mon = m.mon;
  const sp = species(mon.species) as any;
  const base = (sp?.baseStats ?? {}) as Record<string, number>;
  const hidden = sp?.abilities?.H as string | undefined;
  const abilities = m.abilities.length ? m.abilities : Object.values(sp?.abilities ?? {}).map(String);
  const current = mon.ability || abilities[0] || "";
  const ivs: Record<string, number> = { ...{ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ...(mon.ivs as any) };
  const evs: Record<string, number> = { ...{ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ...(mon.evs as any) };
  const orig = JSON.stringify({ ivs, evs, nature: mon.nature, ability: current });

  const row = (k: StatKey) => `
    <div class="pn-me-row" data-stat="${k}">
      <span class="pn-me-stat">${LABEL[k]}</span>
      <span class="pn-me-base">${base[k] ?? "?"}</span>
      <span class="pn-me-cell"><input type="range" min="0" max="${IV_MAX}" data-iv="${k}" value="${ivs[k]}"/><input type="number" min="0" max="${IV_MAX}" data-ivn="${k}" value="${ivs[k]}"/></span>
      <span class="pn-me-cell"><input type="range" min="0" max="${EV_MAX}" step="1" data-ev="${k}" value="${evs[k]}"/><input type="number" min="0" max="${EV_MAX}" data-evn="${k}" value="${evs[k]}"/></span>
      <span class="pn-me-total" data-total="${k}"></span>
    </div>`;

  editor = document.createElement("div");
  editor.className = "pn-me-wrap";
  editor.innerHTML = `
    <div class="pn-me" role="dialog" aria-label="Edit Pokémon">
      <div class="pn-me-top">
        <img class="pn-me-spr" src="/pokemon/front/${monSprite(mon.species, mon.shiny, mon.form)}.png" alt="" onerror="this.style.visibility='hidden'"/>
        <div class="pn-me-who">
          <b>${mon.shiny ? "✨ " : ""}${esc(mon.name)}</b> <span class="pn-me-lv">Lv ${mon.level}</span>
          <small>${esc(m.name)} · ${PLACE[m.where] ?? m.where}</small>
        </div>
        <span class="pn-me-badge">ADMIN</span>
        <button class="pn-me-x" data-cancel title="Close (Esc)">✕</button>
      </div>
      <div class="pn-me-body">
        <div class="pn-me-picks">
          <label><span>Nature</span><select data-nature>${NATURES.map((n) => `<option value="${n}"${n === mon.nature ? " selected" : ""}>${natureLabel(n)}</option>`).join("")}</select></label>
          <label><span>Ability</span><select data-ability>${abilities.map((a) => `<option value="${esc(a)}"${a === current ? " selected" : ""}>${esc(a)}${a === hidden ? "  (Hidden)" : ""}</option>`).join("")}</select></label>
        </div>
        <div class="pn-me-head"><span>Stat</span><span>Base</span><span>IV <i>0–31</i></span><span>EV <i>0–252</i></span><span>Stat</span></div>
        ${STATS.map(row).join("")}
        <div class="pn-me-evbar"><div class="pn-me-evfill"></div><span class="pn-me-evtext"></span></div>
        <div class="pn-me-quick">
          <span>IVs</span><button data-q="iv31">All 31</button><button data-q="iv0">All 0</button>
          <span class="gap">EVs</span><button data-q="ev0">Clear</button><button data-q="reset">Undo changes</button>
        </div>
      </div>
      <div class="pn-me-foot">
        <span class="pn-me-note">Changes are checked by the server and written to the Dev Panel's Log.</span>
        <button class="pn-me-btn" data-cancel>Cancel</button>
        <button class="pn-me-btn save" data-save>Save</button>
      </div>
    </div>`;
  document.body.appendChild(editor);
  const el = editor;
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const qa = <T extends HTMLElement>(s: string) => [...el.querySelectorAll<T>(s)];
  const natureSel = q<HTMLSelectElement>("[data-nature]"), abilitySel = q<HTMLSelectElement>("[data-ability]");
  const saveBtn = q<HTMLButtonElement>("[data-save]");

  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.floor(Number.isFinite(v) ? v : 0)));
  const evSum = () => STATS.reduce((s, k) => s + evs[k], 0);
  const paint = () => {
    for (const k of STATS) {
      q<HTMLInputElement>(`[data-iv="${k}"]`).value = String(ivs[k]);
      q<HTMLInputElement>(`[data-ev="${k}"]`).value = String(evs[k]);
      const ivn = q<HTMLInputElement>(`[data-ivn="${k}"]`), evn = q<HTMLInputElement>(`[data-evn="${k}"]`);
      if (document.activeElement !== ivn) ivn.value = String(ivs[k]);
      if (document.activeElement !== evn) evn.value = String(evs[k]);
      const mult = k === "hp" ? 1 : natureMult(natureSel.value, k);
      const v = Math.floor(realStat(base[k] ?? 45, ivs[k], evs[k], mon.level, k === "hp") * mult);
      const t = q<HTMLElement>(`[data-total="${k}"]`);
      t.textContent = `${v}${mult > 1 ? " ▲" : mult < 1 ? " ▼" : ""}`;
      t.className = `pn-me-total${mult > 1 ? " up" : mult < 1 ? " down" : ""}`;
      q<HTMLElement>(`[data-stat="${k}"]`).classList.toggle("maxiv", ivs[k] === IV_MAX);
    }
    const sum = evSum(), over = sum > EV_TOTAL;
    q<HTMLElement>(".pn-me-evfill").style.width = `${Math.min(100, (sum / EV_TOTAL) * 100)}%`;
    q<HTMLElement>(".pn-me-evbar").classList.toggle("over", over);
    q<HTMLElement>(".pn-me-evtext").textContent = over ? `EVs ${sum} / ${EV_TOTAL}: ${sum - EV_TOTAL} too many` : `EVs ${sum} / ${EV_TOTAL} used · ${EV_TOTAL - sum} left`;
    const changed = JSON.stringify({ ivs, evs, nature: natureSel.value, ability: abilitySel.value }) !== orig;
    saveBtn.disabled = over || !changed || waiting?.then === "saved";
    if (!waiting) setNote(over ? "EVs can add up to 510 at most." : changed ? "Unsaved changes." : "Changes are checked by the server and written to the Dev Panel's Log.", over);
  };

  for (const k of STATS) {
    const setIv = (v: number) => { ivs[k] = clamp(v, IV_MAX); paint(); };
    const setEv = (v: number) => { evs[k] = clamp(v, EV_MAX); paint(); };
    q<HTMLInputElement>(`[data-iv="${k}"]`).oninput = (e) => setIv(Number((e.target as HTMLInputElement).value));
    q<HTMLInputElement>(`[data-ivn="${k}"]`).oninput = (e) => setIv(Number((e.target as HTMLInputElement).value));
    q<HTMLInputElement>(`[data-ev="${k}"]`).oninput = (e) => setEv(Number((e.target as HTMLInputElement).value));
    q<HTMLInputElement>(`[data-evn="${k}"]`).oninput = (e) => setEv(Number((e.target as HTMLInputElement).value));
    for (const s of [`[data-ivn="${k}"]`, `[data-evn="${k}"]`]) q<HTMLInputElement>(s).onblur = paint; // tidy "07" / "" back to the number
  }
  natureSel.onchange = paint;
  abilitySel.onchange = paint;
  qa<HTMLButtonElement>("[data-q]").forEach((b) => (b.onclick = () => {
    const what = b.dataset.q;
    if (what === "iv31") for (const k of STATS) ivs[k] = IV_MAX;
    if (what === "iv0") for (const k of STATS) ivs[k] = 0;
    if (what === "ev0") for (const k of STATS) evs[k] = 0;
    if (what === "reset") {
      const o = JSON.parse(orig);
      Object.assign(ivs, o.ivs); Object.assign(evs, o.evs);
      natureSel.value = o.nature; abilitySel.value = o.ability;
    }
    paint();
  }));
  const cancel = () => { waiting = null; closeEditor(); };
  qa("[data-cancel]").forEach((b) => (b.onclick = cancel));
  el.onclick = (e) => { if (e.target === el) cancel(); };
  saveBtn.onclick = () => {
    if (!room || evSum() > EV_TOTAL) return;
    waiting = { uid: mon.uid!, then: "saved" };
    saveBtn.disabled = true;
    setNote("Saving…");
    room.send("dev:monset", { name: m.name, uid: mon.uid, ivs, evs, nature: natureSel.value, ability: abilitySel.value });
  };
  // Typing here must not walk the trainer; Esc closes.
  for (const t of ["keydown", "keyup", "keypress"]) el.addEventListener(t, (event) => {
    const k = event as KeyboardEvent;
    if (t === "keydown" && k.key === "Escape") { cancel(); k.stopPropagation(); return; }
    if (t === "keydown" && k.key === "Enter" && !saveBtn.disabled) { saveBtn.click(); k.stopPropagation(); return; }
    k.stopPropagation();
  });
  paint();
  q<HTMLSelectElement>("[data-nature]").focus();
}
