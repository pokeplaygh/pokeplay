// The screen for a double or triple battle (rules: shared pvp.ts MULTI_BATTLES_OPEN; the server
// runs it in multi.ts). It is the battle screen of a single battle (battle-ui.ts, battle.css) with
// two or three Pokémon a side: the same window, log, menus and animations (a Pokémon slides in,
// lunges when it attacks, shakes when hit, its HP bar drains, it drops away when it faints).
// ★ These battles are built but not released: only an admin can start one.
//
// The server decides everything. It sends "multi:state": the battle as it stands, and what just
// happened as steps, each with the field as it is after that step and what to animate. This
// plays them in order and then asks for a choice for each of the player's Pokémon in turn; the
// answers go back together as "multi:choose".
import { applyBattleLogSetting, askForfeitOnButton } from "./battlelog";
import type { Room } from "@colyseus/sdk";
import "./battle.css";
import { MULTI_NAME, MULTI_LINE_MS, MULTI_HP_MS, MULTI_FAINT_MS, type MultiActive, type MultiAsk, type MultiChoice, type MultiFx, type MultiMove, type MultiSnapshot, type MultiState, type MultiStep } from "@pn/shared";
import { monSprite } from "./monsprite";
import { player } from "./state";

type Who = "me" | "foe";
const TYPE_COLORS: Record<string, string> = {
  Normal: "#9099a1", Fire: "#ff6b3d", Water: "#4d90d5", Grass: "#63bb5b", Electric: "#f3d23b", Ice: "#74cec0",
  Fighting: "#ce4069", Poison: "#ab6ac8", Ground: "#d97746", Flying: "#8fa9de", Psychic: "#f97176", Bug: "#90c12c",
  Rock: "#c7b78b", Ghost: "#5269ac", Dragon: "#0b6dc3", Dark: "#5a5366", Steel: "#5a8ea1", Fairy: "#ec8fe6",
};
const STATUS_SHORT: Record<string, string> = { brn: "BRN", psn: "PSN", tox: "TOX", par: "PAR", slp: "SLP", frz: "FRZ" };
const STAT_ORDER: [string, string][] = [["atk", "Atk"], ["def", "Def"], ["spa", "SpA"], ["spd", "SpD"], ["spe", "Spe"], ["accuracy", "Acc"], ["evasion", "Eva"]];
// These match battle.css: `.bt-hpfill { transition: width 0.5s }` and `bt-faint .55s`. Shared, because
// the server adds the time a turn takes to play to the time to choose.
const HP_DRAIN_MS = MULTI_HP_MS, FAINT_ANIM_MS = MULTI_FAINT_MS, LINE_MS = MULTI_LINE_MS;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
import { esc } from "./esc";
const front = (s: string, shiny = false, form?: string) => `/pokemon/front/${monSprite(s, shiny, form)}.png`;
const back = (s: string, shiny = false, form?: string) => `/pokemon/back/${monSprite(s, shiny, form)}.png`;

let room: Room | undefined;
let root: HTMLDivElement | null = null;
let snap: MultiSnapshot | null = null;
let opponent = "";
/** What is on screen right now (the snapshot runs ahead of the animation). */
let shown: Record<Who, (MultiActive | null)[]> = { me: [], foe: [] };
let shownDown: Record<Who, number> = { me: 0, foe: 0 };
let picks: MultiChoice[] = [];
let megaArmed = false, forfeitArmed = false;
let busy = true;
let deadline = 0;
let clockTick: ReturnType<typeof setInterval> | null = null;
const queue: { m: MultiState; at: number }[] = [];
let playing = false;

export function bindMulti(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("multi:state", (m: MultiState) => {
    if (!m?.snapshot) return;
    queue.push({ m, at: Date.now() });
    if (!playing) void pump();
  });
}

async function pump() {
  playing = true;
  try { while (queue.length) await play(queue.shift()!); }
  finally { playing = false; }
}

// --- the stage ---------------------------------------------------------------------------------

/** Where a Pokémon stands, as a share of the stage's width. The other side is mirrored: their
 *  first slot is on our right, so that who faces whom reads right in a triple battle. */
function leftOf(who: Who, slot: number, size: number): number {
  const step = size === 3 ? 17.5 : 24;
  if (who === "me") return (size === 3 ? 47 : 52) + slot * step;
  return (size === 3 ? 44 : 50) + (size - 1 - slot) * step;
}

function onKey(e: KeyboardEvent) {
  if (busy || !root) return;
  const el = document.activeElement as HTMLElement | null;
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return; // not while typing in chat
  const idx = ["1", "2", "3", "4"].indexOf(e.key);
  if (idx < 0) return;
  const moves = root.querySelectorAll<HTMLButtonElement>("[data-move]");
  const b = moves.length ? moves[idx] : root.querySelectorAll<HTMLButtonElement>(".bt-cmd[data-cmd]")[idx];
  if (b && !b.disabled) { e.preventDefault(); b.click(); }
}

function mount(size: number) {
  root = document.createElement("div");
  root.className = "bt-root pn-multi"; // "pn-multi": ui.ts modalOpen() looks for it, so the player can't walk about underneath
  const cell = (who: Who, k: number) => `
    <div class="btm-mon ${who} empty" data-who="${who}" data-slot="${k}" style="left:${leftOf(who, k, size)}%">
      <div class="btm-box">
        <div class="bt-boxtop"><span class="bt-bname"></span><span class="bt-blv"></span></div>
        <div class="bt-hpbar"><div class="bt-hpfill"></div></div>
        ${who === "me" ? `<div class="bt-hpnum"></div>` : ""}
        <div class="bt-stats"></div>
      </div>
      <img class="bt-sprite"/>
    </div>`;
  const cells = (who: Who) => Array.from({ length: size }, (_, k) => cell(who, k)).join("");
  root.innerHTML = `
    <div class="bt-frame">
      <div class="bt-vs"><span class="bt-vs-name me"></span><span class="bt-vs-name foe"></span></div>
      <div class="bt-main">
        <div class="bt-log"><div class="bt-log-lines"></div><div class="bt-log-prompt"></div></div>
        <div class="bt-window">
          <div class="bt-stage">
            <div class="bt-turn"><span class="bt-turn-label"></span><span class="bt-turn-n">1</span></div>
            <div class="btm-clock" style="display:none"></div>
            <div class="btm-balls foe"></div>
            <div class="btm-balls me"></div>
            ${cells("foe")}${cells("me")}
            <div class="bt-menu-wrap"><div class="bt-menu"></div></div>
          </div>
        </div>
      </div>
    </div>`;
  root.querySelector<HTMLElement>(".bt-vs-name.me")!.textContent = player.name || "You";
  root.querySelector<HTMLElement>(".bt-vs-name.foe")!.textContent = opponent;
  applyBattleLogSetting(root); // Settings -> Battles -> Battle log (battlelog.ts)
  document.body.appendChild(root);
  document.addEventListener("keydown", onKey);
  clockTick = setInterval(() => {
    const c = root?.querySelector<HTMLElement>(".btm-clock");
    if (!c) return;
    const s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const show = !busy && deadline > 0 && !snap?.result;
    c.textContent = show ? `${s}s to choose` : "";
    c.style.display = show ? "" : "none";
    c.style.color = s <= 10 ? "#ff7b7b" : "#fff";
  }, 400);
}

function unmount() {
  if (clockTick) clearInterval(clockTick);
  clockTick = null;
  document.removeEventListener("keydown", onKey);
  root?.remove();
  root = null; snap = null; picks = []; shown = { me: [], foe: [] }; shownDown = { me: 0, foe: 0 };
  busy = true; megaArmed = false; forfeitArmed = false; deadline = 0;
}

const cellOf = (who: Who, slot: number) => root?.querySelector<HTMLElement>(`.btm-mon[data-who="${who}"][data-slot="${slot}"]`) ?? null;
const spriteOf = (who: Who, slot: number) => cellOf(who, slot)?.querySelector<HTMLImageElement>(".bt-sprite") ?? null;

function paintCell(who: Who, slot: number) {
  const el = cellOf(who, slot);
  if (!el) return;
  const m = shown[who][slot];
  el.classList.toggle("empty", !m);
  if (!m) { const i = el.querySelector<HTMLImageElement>(".bt-sprite"); if (i) { i.dataset.sp = ""; i.classList.remove("fainted"); } return; }
  const img = el.querySelector<HTMLImageElement>(".bt-sprite")!;
  const key = `${m.species}|${m.shiny ? 1 : 0}|${m.form ?? ""}`;
  if (img.dataset.sp !== key) {
    img.dataset.sp = key;
    img.classList.remove("fainted");
    if (who === "me") {
      img.onerror = () => { img.onerror = () => { img.onerror = null; img.src = front(m.species, !!m.shiny); }; img.src = m.form ? back(m.species, !!m.shiny) : front(m.species, !!m.shiny); };
      img.src = back(m.species, !!m.shiny, m.form);
    } else {
      img.onerror = () => { img.onerror = null; img.src = front(m.species, !!m.shiny); };
      img.src = front(m.species, !!m.shiny, m.form);
    }
  }
  const pct = Math.max(0, Math.min(100, (m.hp / Math.max(1, m.maxHp)) * 100));
  el.querySelector(".bt-bname")!.innerHTML = `${m.shiny ? "[S] " : ""}${esc(m.name)}${m.status ? ` <span class="btm-status">${STATUS_SHORT[m.status] ?? esc(m.status.toUpperCase())}</span>` : ""}`;
  el.querySelector(".bt-blv")!.textContent = `Lv${m.level}`;
  const fill = el.querySelector<HTMLElement>(".bt-hpfill")!;
  fill.className = "bt-hpfill " + (pct > 50 ? "hi" : pct > 20 ? "mid" : "lo");
  fill.style.width = `${(pct * 0.876).toFixed(1)}%`;
  const num = el.querySelector<HTMLElement>(".bt-hpnum");
  if (num) num.textContent = `${Math.max(0, m.hp)}/${m.maxHp}`;
  el.querySelector<HTMLElement>(".bt-stats")!.innerHTML = STAT_ORDER.filter(([k]) => m.boosts?.[k]).map(([k, label]) => {
    const v = m.boosts![k];
    return `<span class="bt-stat ${v > 0 ? "up" : "down"}">${label} ${v > 0 ? "+" : ""}${v}</span>`;
  }).join("");
}
function paintBalls() {
  if (!root || !snap) return;
  const row = (n: number, down: number) => Array.from({ length: n }, (_, i) => `<img src="${i < down ? "/ui/Pokeball_empty.png" : "/ui/Pokeball.png"}"/>`).join("");
  root.querySelector<HTMLElement>(".btm-balls.foe")!.innerHTML = row(snap.foeParty.length, shownDown.foe);
  root.querySelector<HTMLElement>(".btm-balls.me")!.innerHTML = row(snap.myParty.length, shownDown.me);
}
function paintField() {
  if (!root || !snap) return;
  for (const who of ["me", "foe"] as Who[]) for (let k = 0; k < snap.size; k++) paintCell(who, k);
  paintBalls();
}

function retrigger(el: HTMLElement | null, cls: string) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
function statFx(who: Who, slot: number, dir: "up" | "down") {
  const el = cellOf(who, slot);
  if (!el) return;
  retrigger(spriteOf(who, slot), dir === "up" ? "statup" : "statdown");
  const arrow = document.createElement("div");
  arrow.className = "bt-statarrow " + dir;
  arrow.innerHTML = dir === "up" ? "▲<br>▲<br>▲" : "▼<br>▼<br>▼";
  el.appendChild(arrow);
  setTimeout(() => arrow.remove(), 900);
}

function logLine(text: string, side?: Who) {
  const lines = root?.querySelector<HTMLElement>(".bt-log-lines");
  if (!lines) return;
  const div = document.createElement("div");
  div.className = "bt-log-line" + (side ? " " + side : "");
  div.textContent = text;
  lines.appendChild(div);
  while (lines.children.length > 20) lines.removeChild(lines.firstChild!);
  lines.scrollTop = lines.scrollHeight;
}
const setPrompt = (msg: string) => { const p = root?.querySelector<HTMLElement>(".bt-log-prompt"); if (p) p.textContent = msg; };
async function say(msg: string, side?: Who) { logLine(msg, side); await sleep(LINE_MS); }

// --- playing what happened ---------------------------------------------------------------------

async function playStep(step: MultiStep) {
  const of = (kind: MultiFx["kind"]) => step.fx.filter((f) => f.kind === kind);
  const enters = of("enter"), faints = of("faint");
  for (const f of of("move")) retrigger(spriteOf(f.who, f.slot), "lunge");
  if (enters.length) {
    // the newcomer is on the field before the line that announces it
    for (const f of enters) { shown[f.who][f.slot] = step[f.who][f.slot]; paintCell(f.who, f.slot); retrigger(cellOf(f.who, f.slot), "enter"); }
  }
  for (const e of step.events) await say(e, step.side);
  // the field after this step; a Pokémon that is fainting stays (at 0 HP) until it has dropped away
  const next: Record<Who, (MultiActive | null)[]> = { me: [...step.me], foe: [...step.foe] };
  for (const f of faints) { const was = shown[f.who][f.slot]; next[f.who][f.slot] = was ? { ...was, hp: 0 } : null; }
  shown = next;
  paintField();
  for (const f of of("hit")) retrigger(spriteOf(f.who, f.slot), "hit");
  for (const f of of("up")) statFx(f.who, f.slot, "up");
  for (const f of of("down")) statFx(f.who, f.slot, "down");
  if (of("hit").length || of("heal").length) await sleep(HP_DRAIN_MS);
  if (faints.length) {
    for (const f of faints) spriteOf(f.who, f.slot)?.classList.add("fainted");
    await sleep(FAINT_ANIM_MS);
    for (const f of faints) { shown[f.who][f.slot] = null; shownDown[f.who]++; }
    paintField();
  }
  if (!step.events.length && !faints.length && !enters.length) await sleep(120);
}

async function play({ m, at }: { m: MultiState; at: number }) {
  const first = !root;
  opponent = m.opponent;
  if (first) {
    snap = m.snapshot;
    mount(m.snapshot.size);
    shown = { me: [...m.snapshot.me], foe: [...m.snapshot.foe] };
    shownDown = { me: m.snapshot.myParty.filter((p) => p.fainted).length, foe: m.snapshot.foeParty.filter((p) => p.fainted).length };
    paintField();
    root!.querySelectorAll<HTMLElement>(".btm-mon").forEach((c) => retrigger(c, "enter"));
    logLine(`${MULTI_NAME[m.snapshot.size]} battle`);
  }
  busy = true;
  setMenu("");
  setPrompt("");
  clearMarks();
  snap = m.snapshot;
  if (m.steps?.length) {
    for (const s of m.steps) await playStep(s);
    for (const l of m.closing ?? []) await say(l);
  } else {
    for (const l of m.events ?? []) await say(l);
  }
  if (!root) return; // closed meanwhile
  // the turn has played: what is on screen is now the truth, whatever the steps did not cover
  shown = { me: [...snap.me], foe: [...snap.foe] };
  shownDown = { me: snap.myParty.filter((p) => p.fainted).length, foe: snap.foeParty.filter((p) => p.fainted).length };
  paintField();
  const n = root.querySelector<HTMLElement>(".bt-turn-n");
  if (n) n.textContent = String(Math.max(1, snap.turn));
  deadline = at + (m.left | 0);
  if (queue.length) return; // more has already arrived: play that first
  if (snap.result) return endMenu();
  picks = []; megaArmed = false; forfeitArmed = false;
  if (!snap.ask.length) { setPrompt(`Waiting for ${opponent}…`); return; }
  nextAsk();
}

// --- menus -------------------------------------------------------------------------------------

function clearMarks() {
  root?.querySelectorAll<HTMLElement>(".btm-mon").forEach((c) => { c.classList.remove("asking", "target"); c.onclick = null; });
}
function setMenu(html: string, cls = "") {
  const el = root?.querySelector<HTMLElement>(".bt-menu");
  if (!el) return;
  el.className = "bt-menu" + (cls ? " " + cls : "");
  el.innerHTML = html;
}
const askNow = (): MultiAsk | undefined => snap?.ask[picks.length];
const nameAt = (slot: number) => shown.me[slot]?.name ?? `slot ${slot + 1}`;

function nextAsk(msg?: string) {
  const ask = askNow();
  if (!ask || !snap) return;
  if (ask.kind === "switch") return partyMenu(true);
  mainMenu(msg);
}

function mainMenu(msg?: string) {
  const ask = askNow();
  if (!ask) return;
  busy = false; megaArmed = false;
  clearMarks();
  cellOf("me", ask.slot)?.classList.add("asking");
  setPrompt(msg ?? `What will ${nameAt(ask.slot)} do?`);
  setMenu(`<button class="bt-cmd" data-cmd="fight">FIGHT</button><button class="bt-cmd" data-cmd="pokemon">POKEMON</button>
    <button class="bt-cmd" data-cmd="undo" ${picks.length ? "" : "disabled style=\"opacity:.45;cursor:default\""}>BACK</button><button class="bt-cmd" data-cmd="run">RUN</button>`);
  wire();
}

function moveMenu() {
  const ask = askNow();
  if (!ask) return;
  busy = false;
  clearMarks();
  cellOf("me", ask.slot)?.classList.add("asking");
  const megaTaken = picks.some((p) => p.kind === "move" && p.mega);
  const btns = ask.moves.map((mv) => `<button class="bt-move" data-move="${mv.slot}" ${mv.disabled ? "disabled" : ""} style="border-bottom:3px solid ${TYPE_COLORS[mv.type] ?? "#777"}"><span>${esc(mv.name)}</span><small>${esc(mv.type)}<b>${mv.pp}/${mv.maxPp}</b></small></button>`).join("");
  const mega = ask.canMega && !megaTaken ? `<button class="bt-mega${megaArmed ? " armed" : ""}" data-mega><span class="bt-mega-box">${megaArmed ? "✓" : ""}</span>Mega Evolve</button>` : "";
  setPrompt(megaArmed ? `${nameAt(ask.slot)} will Mega Evolve, then attack!` : `Choose a move for ${nameAt(ask.slot)}.`);
  setMenu(`${mega}<div class="bt-moverow"><div class="bt-movegrid">${btns}</div><button class="bt-cmd back" data-cmd="back">Back</button></div>`, "moves");
  wire();
}

/** Who a move may be aimed at from that slot: the other side's slots as 1.., one's own as -1..
 *  In a triple battle most moves reach only who stands next to or across from the user; the
 *  server and the simulator have the last word. */
function targetsOf(mv: MultiMove, slot: number): number[] {
  if (!snap) return [];
  const size = snap.size, far = mv.target === "any";
  const foes = mv.target === "normal" || mv.target === "any" || mv.target === "adjacentFoe";
  const allies = mv.target === "normal" || mv.target === "any" || mv.target === "adjacentAlly" || mv.target === "adjacentAllyOrSelf";
  const out: number[] = [];
  if (foes) for (let f = 0; f < size; f++) if (shown.foe[f] && (far || Math.abs(slot + f + 1 - size) <= 1)) out.push(f + 1);
  if (allies) for (let j = 0; j < size; j++) if (j !== slot && shown.me[j] && (far || Math.abs(slot - j) <= 1)) out.push(-(j + 1));
  if (mv.target === "adjacentAllyOrSelf") out.push(-(slot + 1));
  return out;
}

function aimMenu(mv: MultiMove, mega: boolean) {
  const ask = askNow();
  if (!ask) return;
  const targets = targetsOf(mv, ask.slot);
  if (!targets.length) return mainMenu(`${mv.name} has nobody to hit.`);
  busy = false;
  clearMarks();
  cellOf("me", ask.slot)?.classList.add("asking");
  const pick = (t: number) => { if (!busy) done({ kind: "move", move: mv.slot, target: t, mega }); };
  const rows = targets.map((t) => {
    const who: Who = t > 0 ? "foe" : "me", slot = Math.abs(t) - 1, m = shown[who][slot]!;
    const el = cellOf(who, slot);
    if (el) { el.classList.add("target"); el.onclick = () => pick(t); }
    return `<button class="bt-listitem" data-aim="${t}"><img src="${front(m.species, !!m.shiny, m.form)}" onerror="this.style.visibility='hidden'"/><span>${esc(m.name)} <small>${who === "foe" ? "foe" : slot === ask.slot ? "itself" : "ally"}</small></span></button>`;
  }).join("");
  setPrompt(`Aim ${mv.name} at whom?`);
  setMenu(`<div class="bt-list">${rows}</div><button class="bt-cmd back wide" data-cmd="moves">Back</button>`, "list");
  root!.querySelectorAll<HTMLElement>("[data-aim]").forEach((b) => (b.onclick = () => pick(Number(b.dataset.aim))));
  wire();
}

function partyMenu(forced: boolean) {
  const ask = askNow();
  if (!ask || !snap) return;
  busy = false;
  clearMarks();
  if (!forced) cellOf("me", ask.slot)?.classList.add("asking");
  const taken = new Set(picks.filter((p) => p.kind === "switch").map((p) => (p as { to: number }).to));
  const rows = snap.myParty.map((p) => {
    const own = player.party[p.index];
    const sh = !!own?.shiny && own?.species === p.species;
    const off = p.fainted || p.active || taken.has(p.index);
    return `<button class="bt-listitem ${p.fainted ? "dead" : ""}" data-switch="${p.index}" ${off ? "disabled" : ""}><img src="${front(p.species, sh, own?.species === p.species ? own?.form : undefined)}" onerror="this.style.visibility='hidden'"/><span>${sh ? "[S] " : ""}${esc(p.name)} <small>Lv${p.level}</small></span><b>${Math.max(0, p.hp)}/${p.maxHp}${p.active ? " ●" : taken.has(p.index) ? " ✓" : ""}</b></button>`;
  }).join("");
  setPrompt(forced ? `Choose who takes the ${["first", "second", "third"][ask.slot] ?? "empty"} place!` : ask.trapped ? `${nameAt(ask.slot)} can't be switched out!` : `Switch ${nameAt(ask.slot)} with which Pokémon?`);
  // a forced choice has no main menu to go back to, so giving up is offered here
  const backBtn = forced ? `${picks.length ? `<button class="bt-cmd back wide" data-cmd="undo">Back</button>` : ""}<button class="bt-cmd back wide" data-cmd="run">RUN</button>` : `<button class="bt-cmd back wide" data-cmd="back">Back</button>`;
  setMenu(`<div class="bt-list">${ask.trapped && !forced ? "" : rows}</div>${backBtn}`, "list");
  wire();
}

function endMenu() {
  if (!snap) return;
  busy = false;
  clearMarks();
  deadline = 0;
  setPrompt(snap.result === "win" ? "You won!" : snap.result === "lose" ? "You lost." : "A draw.");
  setMenu(`<button class="bt-cmd back" data-cmd="close">Close</button>`);
  wire();
}

function done(c: MultiChoice) {
  if (!snap) return;
  picks.push(c);
  megaArmed = false; forfeitArmed = false;
  if (picks.length < snap.ask.length) return nextAsk();
  busy = true;
  clearMarks();
  setMenu("");
  setPrompt(`Waiting for ${opponent}…`);
  room?.send("multi:choose", { choices: picks });
}

function wire() {
  if (!root) return;
  root.querySelectorAll<HTMLElement>("[data-cmd]").forEach((b) => (b.onclick = () => {
    if (busy) return;
    const c = b.dataset.cmd;
    if (c === "close") return unmount();
    if (c === "run") { // gives the match up, so it asks twice
      if (forfeitArmed) { forfeitArmed = false; busy = true; setMenu(""); room?.send("multi:forfeit", {}); }
      else { forfeitArmed = true; if (askNow()?.kind === "switch") setPrompt("Press RUN again to forfeit the match."); else mainMenu("Press RUN again to forfeit the match."); askForfeitOnButton(root); }
      return;
    }
    forfeitArmed = false;
    if (c === "fight") moveMenu();
    else if (c === "pokemon") partyMenu(false);
    else if (c === "moves") moveMenu();
    else if (c === "undo") { if (picks.length) { picks.pop(); nextAsk(); } }
    else if (c === "back") mainMenu();
  }));
  root.querySelectorAll<HTMLElement>("[data-mega]").forEach((b) => (b.onclick = () => { if (!busy) { megaArmed = !megaArmed; moveMenu(); } }));
  root.querySelectorAll<HTMLElement>("[data-move]").forEach((b) => (b.onclick = () => {
    if (busy) return;
    const ask = askNow(), mv = ask?.moves.find((m) => m.slot === Number(b.dataset.move));
    if (!ask || !mv || mv.disabled) return;
    const mega = megaArmed;
    if (!mv.aim) return done({ kind: "move", move: mv.slot, mega });
    const t = targetsOf(mv, ask.slot);
    if (t.length === 1) return done({ kind: "move", move: mv.slot, target: t[0], mega }); // only one it could be
    aimMenu(mv, mega);
  }));
  root.querySelectorAll<HTMLElement>("[data-switch]").forEach((b) => (b.onclick = () => { if (!busy) done({ kind: "switch", to: Number(b.dataset.switch) }); }));
}
