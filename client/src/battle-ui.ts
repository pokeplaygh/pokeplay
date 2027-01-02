// Battle screen — renderer for SERVER-AUTHORITATIVE battles. All resolution
// (damage, RNG, catches) happens on the Colyseus server; this sends actions
// and renders the snapshots it returns. EXP/leveling applied client-side.
import { applyBattleLogSetting, askForfeitOnButton } from "./battlelog";
import { ELITE_EXP_MULT, SHEDINJA_FROM, PARTY_MAX } from "@pn/shared";
import { monSprite } from "./monsprite";
import "./battle.css";
import { recordEncounter, player, markSeen, markCaught, flushSave, sendIntent, useItem, addItem, addToParty, firstAliveIndex, gainEvs, recalcMaxHp, recordExpEarned, recordBattleEarnings, recordCatch, expBoost, growthCharmHolder, type OwnedPokemon, type StatKey, keepInBank } from "./state";
import { syncNature } from "./abilities";
import { gainExp, expForLevel, xpFromBattle, initialMoves, moveName, moveSlot, moveData, typeEffect, hiddenPowerType } from "./battle";
import { levelUpEvolve } from "./evolution";
import { species, evYields, isLegendary, caughtLevel, maxHpFor, realStat, CATCH_LEVEL_CAP } from "./pokedata";
import { refreshPartyBar } from "./partybar";
import { addSystemLine } from "./chat";
import { moneyNotifEnabled } from "./settings";
import { runAchievementCheck } from "./achievements";
import { leavePvpQueue } from "./pvp";
import type { Room } from "@colyseus/sdk";

const TYPE_COLORS: Record<string, string> = {
  Normal: "#9099a1", Fire: "#ff6b3d", Water: "#4d90d5", Grass: "#63bb5b",
  Electric: "#f3d23b", Ice: "#74cec0", Fighting: "#ce4069", Poison: "#ab6ac8",
  Ground: "#d97746", Flying: "#8fa9de", Psychic: "#f97176", Bug: "#90c12c",
  Rock: "#c7b78b", Ghost: "#5269ac", Dragon: "#0b6dc3", Dark: "#5a5366",
  Steel: "#5a8ea1", Fairy: "#ec8fe6",
};
const front = (s: string, shiny = false, form?: string) => `/pokemon/front/${monSprite(s, shiny, form)}.png`;
const back = (s: string, shiny = false, form?: string) => `/pokemon/back/${monSprite(s, shiny, form)}.png`;
const sTag = (shiny: boolean) => (shiny ? "[S] " : "");
// [E] marks an ELITE Pokémon — the rare wild variant, shown exactly like the shiny [S] it sits
// beside in the original's own battle payload. An Elite is no stronger; it pays Elite Tokens, and
// if you catch it, none of its IVs roll below ELITE_IV_FLOOR.
const eTag = (elite: boolean) => (elite ? "[E] " : "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const STATUS_SHORT: Record<string, string> = { brn: "BRN", psn: "PSN", tox: "TOX", par: "PAR", slp: "SLP", frz: "FRZ" };
const POTION_HEAL: Record<string, number> = { Potion: 20, "Super Potion": 60, "Hyper Potion": 120, "Max Potion": 9999, "Full Restore": 9999 };
// How long the HP bar takes to drain. MUST match `.bt-hpfill { transition: width 0.5s }` in
// battle.css — the bar empties in CSS, so nothing that ANNOUNCES a knockout may happen before this.
const HP_DRAIN_MS = 500;
// How long the faint itself takes. MUST match `.bt-sprite.fainted { animation: bt-faint .55s }`.
const FAINT_ANIM_MS = 550;

interface ActiveState { species: string; name: string; level: number; hp: number; maxHp: number; status: string; synced?: boolean; boosts?: Record<string, number>; }
interface MoveOption { slot: number; id: string; name: string; type: string; pp: number; maxPp: number; disabled: boolean; }
interface Snapshot { me: ActiveState; foe: ActiveState; myMoves: MoveOption[]; myParty: any[]; foeParty?: { fainted: boolean }[]; needSwitch: boolean; result: string | null; canMega?: boolean; }

/** How long the rare-encounter warning stays up unless OK is pressed (the original gives no figure). */
const ENCOUNTER_WARNING_MS = 8000;

export interface FoeDesc {
  team: { species: string; level: number; shiny?: boolean; elite?: boolean; item?: string }[];
  trainer?: boolean;
  trainerName?: string;
  rarity?: string; // wild encounter rarity tier (drives the money reward)
  region?: string; // battle's region (Kanto..Unova) — scales the money reward
  map?: string; // current map name (server checks it for the Gold Rush money bonus)
  npcAt?: { x: number; y: number }; // where the trainer stands (the server checks his team against it)
  swarm?: boolean; // land encounter during a Swarm → +25% EXP
  fish?: { perfect: boolean; rod: string; ms?: number }; // hooked with a rod: the server pays the Fishing XP, and judges a perfect hook from `ms` (when the press came)
  method?: "grass" | "surf"; // how a wild was met on foot (the server rolls the Pokémon itself: server/src/encounter.ts)
  lle?: number; // a legendary: the LLE it was waited for (sets its Synchronize rate, shared lle.ts)
  boss?: boolean; // Gym Leader / Elite Four / Champion — beating one raises party friendship
  /** ★ AN EXHIBITION MATCH — the Battle Tower.
   *
   *  `flatLevel` fights BOTH teams at that level whatever they really are: a Lv1 party fights the
   *  tower at 100 and is still Lv1 when it walks out. The tower is a test of the TEAM, not of the
   *  grind, and that only works if the levels are a costume.
   *
   *  So the costume must not be allowed to stick, and `exhibition` is what stops it: NO EXP, no
   *  EVs, no HP written back (a Lv100 HP bar means nothing to a Lv1 Pokémon), and no friendship
   *  lost for fainting — it was never really your Pokémon that got hurt. */
  flatLevel?: number;
  exhibition?: boolean;
  /** A Battle Queue match against another PLAYER (shared pvp.ts). The server already holds the
   *  battle; this screen says it is open (`pvp:ready`), then choices go out as usual and the
   *  answer comes once BOTH players have chosen. RUN forfeits. Always an exhibition: at Lv100, or
   *  (a challenge between two trainers, no `flatLevel`) at each Pokémon's own level. */
  pvp?: boolean;
  /** A Random match: the team on our side is one the server handed out, not the party. Everything
   *  about it comes from the server's snapshot; the party is not read (nor written, as ever). */
  rental?: boolean;
}

export function startBattle(room: Room | undefined, partyIndex: number, foe: FoeDesc, onEnd: (result: string, data?: any) => void) {
  if (!room) { onEnd("run"); return; } // battles require the server
  if (!foe.pvp) leavePvpQueue(); // some other battle: stop searching for a match
  const lead = player.party[partyIndex]?.hp > 0 ? partyIndex : firstAliveIndex();
  const atLevel = (real: number) => foe.flatLevel ?? real; // the tower fights everything at 100
  const party = player.party.map((o) => {
    const level = atLevel(o.level);
    // At a flat level the stored hp/maxHp are the WRONG scale entirely, so recompute the bar. A
    // Pokémon that was fainted stays fainted — the tower heals you between floors, it doesn't
    // resurrect you mid-run.
    //
    // ⚠ This MUST use the Pokémon's own IVs and EVs, exactly as the server will. `maxHpFor()`
    // ignores both (it is base stats only), so it gave a 31-HP-IV Xerneas 362 while the server
    // computed its real 393 — and the tower opened on a bar that read 362/393, looking like the
    // heal had failed. The two sides of a battle must derive maxHp the same way or the bar lies.
    const maxHp = foe.flatLevel
      ? realStat(species(o.species)?.baseStats.hp ?? 40, o.ivs?.hp ?? 0, o.evs?.hp ?? 0, level, true)
      : o.maxHp;
    const hp = foe.flatLevel ? (o.hp > 0 ? maxHp : 0) : foe.pvp ? maxHp : o.hp; // a challenge at their own levels: full health all the same
    // ⚠ Its OWN moves, always. Only the LEVEL is a costume — the tower normalises the playing
    // field, it does not hand you a movepool you never taught. (Mainline does the same.)
    return { species: o.species, name: o.name, level, hp, maxHp, moves: o.moves,
      ivs: o.ivs, evs: o.evs, item: o.heldItem, nature: o.nature, ability: o.ability, status: o.status, happiness: o.happiness };
  });
  const foeTeam = foe.team.map((m) => ({ species: m.species, name: species(m.species)?.name ?? cap(m.species), level: atLevel(m.level), hp: 0, maxHp: 0, moves: initialMoves(m.species, atLevel(m.level)), shiny: !!m.shiny, elite: !!m.elite, canBeElite: m.elite !== undefined, item: m.item }));
  // A wild Elite: worth tokens on defeat OR catch, and the server gives it an IV floor. The server
  // rolls the flag and says what's owed, in the first battle:update and the last.
  let foeElite = false;
  const paid = (item: string): number => lastData?.rewards?.find((r: { item: string; qty: number }) => r.item === item)?.qty ?? 0;
  const payElite = () => {
    const tokens = paid("Elite Token");
    if (!tokens) return;
    addItem("Elite Token", tokens);
    addSystemLine([{ t: `The Elite Pokémon dropped ${tokens} Elite Token${tokens === 1 ? "" : "s"}! Spend them at the Elite Shop.`, c: "gold" }], "system");
  };
  // A shiny WILD Pokémon pays Shiny Orbs — scaled by its rarity — whether you catch it or beat
  // it. Paid ONCE per battle: a wild fight is a single foe, so there is no way to bank two.
  // Trainers are excluded (their Pokémon aren't yours to find, and can't be caught anyway).
  let shinyOrbsPaid = false;
  const payShinyOrbs = () => {
    const orbs = paid("Shiny Orb");
    if (!orbs || shinyOrbsPaid) return;
    shinyOrbsPaid = true;
    addItem("Shiny Orb", orbs);
    addSystemLine([{ t: `You received ${orbs} Shiny Orbs! Spend them at the Shiny Merchant in Indigo Plateau.`, c: "gold" }], "system");
  };
  // Total EXP (client fallback; the server's grant is authoritative under shadow).
  // Scaled EXP depends on the WINNER's level, so this is computed at win time.
  const totalXpFor = (winnerLevel: number) => foe.team.reduce((s, m) => s + xpFromBattle(m.species, m.level, winnerLevel, !!foe.trainer), 0);
  // Shiny is cosmetic (client-side): map foe species -> shiny for sprite/[S]/catch.
  const foeShiny: Record<string, boolean> = {};
  for (const m of foe.team) foeShiny[m.species.toLowerCase()] = !!m.shiny;
  // Shiny flag for a given player species (for the back sprite + [S]). Resolves by
  // species so it's correct for whichever mon a turn step shows on the field, not just
  // the final active one (matters when a mid-turn phaze swaps mons).
  const meFormFor = (sp: string) => { if (foe.rental) return undefined; const e = snap?.myParty?.find((p: any) => p.species === sp); return e ? player.party[e.pid]?.form : undefined; };
  const meShinyFor = (sp: string) => { if (foe.rental) return false; const e = snap?.myParty?.find((p: any) => p.species === sp); return e ? !!player.party[e.pid]?.shiny : false; };

  const root = document.createElement("div");
  root.className = "bt-root";
  document.body.appendChild(root);
  let busy = true;
  let snap: Snapshot | null = null;
  let lastData: any = null; // the latest battle:update (carries the server's caughtMon + grant)
  let pendingPrize = 0; // ₽ won; its "You got ₽X!" line is shown AFTER the battle ends (below "<trainer> was defeated!")

  // Keyboard shortcuts: number keys pick a menu button by GRID POSITION (1 = top-left,
  // 2 = top-right, 3 = bottom-left, 4 = bottom-right). On the main command menu that's
  // FIGHT / POKEMON / BAG / RUN; on the move menu it's the four moves.
  const onKey = (e: KeyboardEvent) => {
    if (busy) return;
    const el = document.activeElement as HTMLElement | null;
    if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return; // don't hijack chat
    const idx = ["1", "2", "3", "4"].indexOf(e.key);
    if (idx < 0) return;
    // Move menu: the number selects the move in that grid cell.
    const moves = root.querySelectorAll<HTMLButtonElement>("[data-move]");
    if (moves.length) {
      const b = moves[idx];
      if (b && !b.disabled) { e.preventDefault(); b.click(); }
      return;
    }
    // Main command menu: 1=FIGHT 2=POKEMON 3=BAG 4=RUN (DOM order = grid order).
    if (root.querySelector('[data-cmd="fight"]')) {
      const b = root.querySelectorAll<HTMLButtonElement>(".bt-cmd[data-cmd]")[idx];
      if (b && !b.disabled) { e.preventDefault(); b.click(); }
    }
  };
  document.addEventListener("keydown", onKey);
  let bagItems: string[] = [];
  let megaArmed = false; // player toggled "Mega Evolve" for their next move
  let forgetResolver: ((idx: number) => void) | null = null;
  // VS header (original look): "<player> VS <foe>" banner + a turn counter.
  const meTitle = player.name || "You";
  const foeTitle = () => foe.trainer ? (foe.trainerName || "Trainer") : eTag(!!foe.team[0]?.elite) + (species(foe.team[0]?.species ?? "")?.name ?? cap(foe.team[0]?.species ?? "Wild"));
  let turn = 1;

  // network plumbing: one pending request at a time
  let pending: ((d: any) => void) | null = null;
  // A match can also be told things nobody asked for (the other player forfeited, ran out of
  // time, left). At a menu that is played at once; mid-animation it waits in `inbox` for its turn.
  const inbox: any[] = [];
  const unbind = room.onMessage("battle:update", (d: any) => {
    if (pending) { const r = pending; pending = null; r(d); }
    else if (foe.pvp) { if (busy) inbox.push(d); else { busy = true; void handle(d); } }
  });
  const nextUpdate = () => (inbox.length ? Promise.resolve(inbox.shift()) : new Promise<any>((res) => { pending = res; }));
  const request = (type: string, payload: any) => { const p = nextUpdate(); room.send(type, payload); return p; };
  // A match's clock: how long is left to choose (the server ends the match when it runs out).
  let pvpDeadline = 0;
  let forfeitArmed = false;
  const clock = foe.pvp ? document.createElement("div") : null;
  if (clock) clock.style.cssText = "position:absolute;top:6px;left:50%;transform:translateX(-50%);padding:3px 12px;border-radius:10px;background:rgba(0,0,0,.66);color:#fff;font:600 13px system-ui,sans-serif;z-index:5;pointer-events:none;display:none";
  const clockTick = clock ? setInterval(() => {
    if (!root.isConnected) return;
    const stage = root.querySelector<HTMLElement>(".bt-stage");
    if (!stage) return;
    if (clock.parentElement !== stage) stage.appendChild(clock);
    const s = Math.max(0, Math.ceil((pvpDeadline - Date.now()) / 1000));
    const show = !busy && pvpDeadline > 0;
    clock.textContent = show ? `${s}s to choose` : "";
    clock.style.display = show ? "" : "none";
    clock.style.color = s <= 10 ? "#ff7b7b" : "#fff";
  }, 400) : null;

  // --- render: stage built once, then painted in-place (HP tween / FX) --
  const hpClass = (s: ActiveState) => { const p = s.hp / s.maxHp; return p > 0.5 ? "hi" : p > 0.2 ? "mid" : "lo"; };
  const hpPct = (s: ActiveState) => Math.max(0, (s.hp / s.maxHp) * 100);
  const statusTag = (st: string) => st ? ` <span class="bt-status">${STATUS_SHORT[st] ?? String(st).toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8)}</span>` : "";
  // ★ The Poké Ball rows are painted from what the player has WATCHED, never from the snapshot.
  //
  // The snapshot runs ahead of the animation: it lands knowing the whole turn, so a Pokémon is
  // already "fainted" in the data before its HP bar has begun to fall. Painting the rows from that
  // greyed the ball the instant the turn arrived — before the damage was even on screen.
  //
  // The previous attempt tried to INFER "is a knockout still playing?" from the snapshot's active
  // Pokémon having 0 HP. That only reads true for the LAST Pokémon on a side: the moment a trainer
  // has another, the snapshot's active mon is already the REPLACEMENT, alive and at full HP, so the
  // test failed and the ball greyed immediately. Which is exactly the bug that came back.
  //
  // So the rows count SHOWN faints, and that count only moves when a knockout has finished playing
  // (see knockOut() in paintMon). It is reconciled against the real data at the end of every turn,
  // so nothing that was never animated can be lost.
  let shownMeDown = 0, shownFoeDown = 0;
  const dataMeDown = () => foe.rental ? (snap?.myParty ?? []).filter((p) => p.fainted).length : player.party.filter((m) => !(m.hp > 0)).length;
  const dataFoeDown = () => (snap?.foeParty ?? []).filter((m) => m.fainted).length;

  function ballRowInner(): string {
    // Balls empty left-to-right by faint COUNT (like the foe row), not by party slot —
    // so the leftmost ball dims on the first KO regardless of which slot fainted.
    const down = shownMeDown;
    let s = "";
    for (let i = 0; i < 6; i++) {
      const m = foe.rental ? (snap?.myParty ?? [])[i] ?? (snap ? undefined : true) : player.party[i];
      s += !m ? `<span class="bt-slot"></span>` : `<img src="${i < down ? "/ui/Pokeball_empty.png" : "/ui/Pokeball.png"}"/>`;
    }
    return s;
  }
  // The opponent's Poké Ball row: one ball per Pokémon on their team, emptied as each
  // faints. Only the count + KO status is known (not their species), like a real battle.
  // Balls empty left-to-right by faint COUNT, not by party slot — the opponent doesn't
  // send Pokémon out in party order, so keying off the slot index grays them out of order.
  function foeBallRowInner(): string {
    const party = snap?.foeParty ?? [];
    const down = shownFoeDown; // seen, not known — see ballRowInner
    return party.map((_, i) => `<img src="${i < down ? "/ui/Pokeball_empty.png" : "/ui/Pokeball.png"}"/>`).join("");
  }
  function hpBoxHtml(isPlayer: boolean): string {
    return `<div class="bt-box">
      <div class="bt-boxtop"><span class="bt-bname"></span><span class="bt-blv"></span></div>
      <div class="bt-hpbar"><div class="bt-hpfill"></div></div>
      ${isPlayer ? `<div class="bt-hpnum"></div><div class="bt-balls"></div>`
        : (foe.trainer ? `<div class="bt-balls"></div>` : "")}
    </div>`;
  }
  let mounted = false, prevMeHp = -1, prevFoeHp = -1;
  let pendingMeHp: number | null = null, pendingFoeHp: number | null = null;
  // A knockout that has HAPPENED but must not be SHOWN yet — the HP bar is still draining. Held
  // per side, because every log line repaints the stage: without this, the very next line would
  // repaint with the post-drop HP and grey the ball anyway, half a second early.
  let meKoPending = false, foeKoPending = false;
  // The mon to display on each side for the step currently animating (null = use the
  // final snapshot). Set while a turn's steps play so a mid-turn phaze/switch shows the
  // outgoing mon during its own events and swaps only when the incoming mon is sent out.
  let stepMe: ActiveState | null = null, stepFoe: ActiveState | null = null;
  function mount() {
    root.innerHTML = `
      <div class="bt-frame">
        <div class="bt-vs">
          <span class="bt-vs-name me"></span>
          <span class="bt-vs-name foe"></span>
        </div>
        <div class="bt-main">
          <div class="bt-log">
            <div class="bt-log-lines"></div>
            <div class="bt-log-prompt"></div>
          </div>
          <div class="bt-window">
            <div class="bt-stage">
              <div class="bt-turn"><span class="bt-turn-label"></span><span class="bt-turn-n">1</span></div>
              <div class="bt-foe enter"><img class="bt-sprite"/><div class="bt-box-wrap foe">${hpBoxHtml(false)}<div class="bt-stats"></div></div></div>
              <div class="bt-me enter"><img class="bt-sprite"/><div class="bt-box-wrap me">${hpBoxHtml(true)}<div class="bt-stats"></div></div></div>
              <div class="bt-menu-wrap"><div class="bt-menu"></div></div>
            </div>
          </div>
        </div>
      </div>`;
    // Names set via textContent (avoid injecting markup from a username).
    root.querySelector<HTMLElement>(".bt-vs-name.me")!.textContent = meTitle;
    root.querySelector<HTMLElement>(".bt-vs-name.foe")!.textContent = foeTitle();
    applyBattleLogSetting(root); // Settings -> Battles -> Battle log (battlelog.ts)
    mounted = true;
  }
  function hitFx(sel: string) {
    const el = root.querySelector<HTMLElement>(sel + " .bt-sprite");
    if (!el) return; el.classList.remove("hit"); void el.offsetWidth; el.classList.add("hit");
  }
  // Stat-stage change FX: pulse the affected mon (cyan/up, red/down) and float a column
  // of arrows over it, so raised/lowered stats are clearly visible.
  function statFx(side: "me" | "foe", dir: "up" | "down") {
    const sel = side === "me" ? ".bt-me" : ".bt-foe";
    const box = root.querySelector<HTMLElement>(sel);
    const sprite = root.querySelector<HTMLElement>(sel + " .bt-sprite");
    if (!box || !sprite) return;
    const cls = dir === "up" ? "statup" : "statdown";
    sprite.classList.remove(cls); void sprite.offsetWidth; sprite.classList.add(cls);
    const arrow = document.createElement("div");
    arrow.className = "bt-statarrow " + dir;
    arrow.innerHTML = (dir === "up" ? "▲<br>▲<br>▲" : "▼<br>▼<br>▼");
    box.appendChild(arrow);
    setTimeout(() => arrow.remove(), 900);
  }
  function paintMon(sel: string, s: ActiveState, isPlayer: boolean, prev: number) {
    const wrap = root.querySelector<HTMLElement>(sel + " .bt-box-wrap")!;
    const img = root.querySelector<HTMLImageElement>(sel + " .bt-sprite")!;
    const shiny = isPlayer ? meShinyFor(s.species) : !!foeShiny[s.species.toLowerCase()];
    const spKey = s.species + (shiny ? "_s" : "");
    const shownHp0 = (isPlayer ? pendingMeHp : pendingFoeHp) ?? s.hp; // HP currently on screen
    // Same Pokémon on the field as last render? Same species+shiny — EXCEPT when the sprite
    // is still faded-out (fainted) yet a mon with HP is now here: that's the opponent sending
    // out the SAME species as the one that just fainted, a switch that must render fresh (the
    // faint fade would otherwise stick and the new mon wouldn't be visible).
    const sameMon = img.dataset.sp === spKey && !(img.classList.contains("fainted") && shownHp0 > 0);
    if (!sameMon) {
      // A NEW Pokémon is on the field (a switch). The frozen/pending HP belonged to
      // the previous mon (different maxHp) — drop it so every render of this mon uses
      // its OWN real HP. Otherwise the stale value paints the wrong % (and clamps to
      // a full-looking bar when it exceeds the new maxHp → "HP regenerated").
      if (isPlayer) pendingMeHp = null; else pendingFoeHp = null;
      const form = isPlayer ? meFormFor(s.species) : (s as any).form as string | undefined; // the opponent's costume comes with the match
      img.src = isPlayer ? back(s.species, shiny, form) : front(s.species, shiny, form);
      if (isPlayer) img.onerror = () => { img.onerror = () => (img.src = front(s.species, shiny)); img.src = form ? back(s.species, shiny) : front(s.species, shiny); };
      img.dataset.sp = spKey; img.classList.remove("fainted");
    }
    const pending = isPlayer ? pendingMeHp : pendingFoeHp;
    const eff: ActiveState = pending !== null ? { ...s, hp: pending } : s;
    const syncTag = (!isPlayer && snap?.foe?.synced) ? `<span class="bt-sync" title="Synchronized nature">S</span>` : "";
    wrap.querySelector(".bt-bname")!.innerHTML = (isPlayer ? "" : eTag(foeElite)) + sTag(shiny) + syncTag + cap(String(eff.name ?? "")).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!)) + statusTag(eff.status);
    wrap.querySelector(".bt-blv")!.textContent = `Lv${eff.level}`;
    const fill = wrap.querySelector<HTMLElement>(".bt-hpfill")!;
    fill.className = "bt-hpfill " + hpClass(eff);
    fill.style.width = `${(Math.min(100, hpPct(eff)) * 0.876).toFixed(1)}%`; // clamp: never overflow the frame
    const num = wrap.querySelector<HTMLElement>(".bt-hpnum"); if (num) num.textContent = `${Math.max(0, eff.hp)}/${eff.maxHp}`;
    // The HP bar drains in CSS, over HP_DRAIN_MS. Everything that ANNOUNCES the knockout — the
    // Poké Ball going grey, the sprite dropping away — used to fire in this same frame, already
    // holding the new HP of 0. So the ball greyed and the mon fell while the bar was still visibly
    // falling: the UI gave the death away before the animation had finished telling it.
    // Hold them back until the bar has actually reached empty.
    const balls = wrap.querySelector<HTMLElement>(".bt-balls");
    const paintBalls = () => { if (balls) balls.innerHTML = isPlayer ? ballRowInner() : foeBallRowInner(); };
    const setKoPending = (v: boolean) => { if (isPlayer) meKoPending = v; else foeKoPending = v; };
    if (!sameMon) setKoPending(false);                     // a fresh mon on the field: nothing is falling
    const draining = sameMon && prev > 0 && eff.hp <= 0;   // THIS paint is the drop to zero
    const holding = draining || (isPlayer ? meKoPending : foeKoPending);
    paintBalls();                                          // the row shows what has been SEEN
    if (prev >= 0 && sameMon && eff.hp < prev) hitFx(sel);
    if (eff.hp <= 0) {
      const knockOut = () => {
        setKoPending(false);
        if (!mounted) return;
        // The bar is empty now: the player has SEEN this one die, so the row may finally say so.
        if (isPlayer) shownMeDown = dataMeDown(); else shownFoeDown = dataFoeDown();
        paintBalls();
        if (img.dataset.sp === spKey) img.classList.add("fainted"); // unless it already left the field
      };
      if (draining) { setKoPending(true); setTimeout(knockOut, HP_DRAIN_MS); }
      else if (!holding) knockOut();                       // already settled — paint it dead at once
    }
    updateStatPanel(sel, s.boosts); // persistent +/- per stat, always visible while any are changed
  }
  // Persistent stat-stage panel per side: a chip per non-neutral stat (green +, red −), so
  // the current boosts/drops from any move or ability stay on screen. Empty → hidden.
  const STAT_ORDER: [string, string][] = [["atk", "Atk"], ["def", "Def"], ["spa", "SpA"], ["spd", "SpD"], ["spe", "Spe"], ["accuracy", "Acc"], ["evasion", "Eva"]];
  function updateStatPanel(sel: string, boosts?: Record<string, number>) {
    const el = root.querySelector<HTMLElement>(sel + " .bt-stats");
    if (!el) return;
    el.innerHTML = STAT_ORDER.filter(([k]) => boosts?.[k]).map(([k, label]) => {
      const v = boosts![k];
      return `<span class="bt-stat ${v > 0 ? "up" : "down"}">${label} ${v > 0 ? "+" : ""}${v}</span>`;
    }).join("");
  }
  function paintStage() {
    if (!snap || !mounted) return;
    const foeMon = stepFoe ?? snap.foe, meMon = stepMe ?? snap.me;
    paintMon(".bt-foe", foeMon, false, prevFoeHp);
    paintMon(".bt-me", meMon, true, prevMeHp);
    // Track what's actually displayed (may be pending values, not snap's final values)
    prevFoeHp = pendingFoeHp !== null ? pendingFoeHp : foeMon.hp;
    prevMeHp = pendingMeHp !== null ? pendingMeHp : meMon.hp;
  }
  function setMenu(menu: string, cls = "") {
    const menuEl = root.querySelector<HTMLElement>(".bt-menu")!;
    menuEl.className = "bt-menu" + (cls ? " " + cls : "");
    menuEl.innerHTML = menu;
    wire();
  }
  // Append a line to the left battle log (accumulates, newest at bottom, capped). `side`
  // ("me"/"foe") aligns + colours the line so it's clear who acted; undefined = neutral.
  function logLine(text: string, side?: "me" | "foe") {
    const lines = root.querySelector<HTMLElement>(".bt-log-lines");
    if (!lines) return;
    const div = document.createElement("div");
    div.className = "bt-log-line" + (side ? " " + side : "");
    div.textContent = text;
    lines.appendChild(div);
    while (lines.children.length > 16) lines.removeChild(lines.firstChild!);
    lines.scrollTop = lines.scrollHeight;
  }
  // A menu prompt ("What will X do?" / "Choose a move.") — shown under the log; the
  // menu itself is the action. The accumulated events stay above it.
  function scene(menu: string, msg: string, cls = "") {
    if (!mounted) mount();
    paintStage();
    root.querySelector<HTMLElement>(".bt-log-prompt")!.textContent = msg;
    setMenu(menu, cls);
  }
  // A narration line during animation: log it, clear the menu/prompt while it plays.
  async function say(msg: string, side?: "me" | "foe") {
    if (!mounted) mount();
    paintStage();
    setMenu("");
    root.querySelector<HTMLElement>(".bt-log-prompt")!.textContent = "";
    logLine(msg, side);
    statFxFromLine(msg); // arrows/glow for ANY stat-change line (move, ability, or opening)
    await sleep(950);
  }
  // Fire the stat-stage FX by reading the (controlled) stat-change wording, so it works for
  // moves, mid-turn abilities, AND switch-in abilities (Intimidate) shown in the intro.
  const STAT_WORD = /'s (?:Attack|Defense|Sp\. Atk|Sp\. Def|Speed|accuracy|evasion) /;
  function statFxFromLine(msg: string) {
    if (/fell asleep/.test(msg)) return; // "X fell asleep!" is a status, not a stat drop
    const isStat = STAT_WORD.test(msg) || /maximized its /.test(msg);
    if (!isStat) return;
    const up = /\b(?:rose|maximized)\b/.test(msg);
    const down = /\bfell\b/.test(msg);
    if (up === down) return; // "won't go any higher/lower" (no change) → no FX
    const side: "me" | "foe" = /^The (?:foe's|wild) /.test(msg) ? "foe" : "me";
    statFx(side, up ? "up" : "down");
  }
  // Whose Pokémon a line is ABOUT, read from its wording: the foe's lines always open with "The foe…",
  // "The wild…" or "The World Boss…", yours with your Pokémon's name. So red is always the foe and
  // blue is always you, whoever's turn the line fell in (a foe fainting to your move, your ability
  // going off after its faint). Undefined: the line names neither (weather, "It's super effective!").
  function lineOwner(text: string): "me" | "foe" | undefined {
    if (/^(The foe|The wild|The World Boss|The opposing)\b/.test(text)) return "foe";
    const mine = [stepMe?.name, snap?.me?.name, ...player.party.map((m: any) => m?.name)].filter(Boolean) as string[];
    if (mine.some((n) => text.startsWith(n) && !/[A-Za-z0-9]/.test(text.charAt(n.length)))) return "me";
    return undefined;
  }
  /** Play a step's lines. A line that names nobody takes the colour of the line before it (the
   *  "not very effective" under a move), or the step's own side when it comes first. */
  async function playEvents(events: string[], side?: "me" | "foe") {
    if (!events?.length) return;
    let last = side;
    for (const e of events) { last = lineOwner(e) ?? last; await say(e, last); }
  }

  // --- menus -----------------------------------------------------------
  function mainMenu(msg = `What will ${cap(snap!.me.name)} do?`) {
    busy = false;
    megaArmed = false;
    scene(`<button class="bt-cmd" data-cmd="fight">FIGHT</button><button class="bt-cmd" data-cmd="pokemon">POKEMON</button>
      <button class="bt-cmd" data-cmd="bag">BAG</button><button class="bt-cmd" data-cmd="run">RUN</button>`, msg);
  }
  function moveMenu() {
    busy = false;
    // Type effectiveness of each move vs the CURRENT opponent's type(s) — shown per move.
    const foeTypes = species(snap!.foe.species)?.types ?? [];
    // Hidden Power's type is derived from the active Pokémon's IVs (the sim does this in
    // battle); resolve the displayed/effectiveness type from those IVs so the UI matches.
    const activePid = snap!.myParty.find((p) => p.active)?.pid ?? lead;
    const activeIvs = foe.rental ? { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } : player.party[activePid]?.ivs; // a handed-out team has perfect IVs
    const dispType = (mv: MoveOption) => (mv.id === "hiddenpower" ? hiddenPowerType(activeIvs) : mv.type);
    const effBadge = (mv: MoveOption) => {
      const d = moveData(mv.id);
      if (!d || d.category === "Status" || d.basePower <= 0) return ""; // status moves have no type effectiveness
      const e = typeEffect(dispType(mv), foeTypes);
      const cls = e === 0 ? "immune" : e > 1 ? "super" : e < 1 ? "resist" : "neutral";
      return `<span class="bt-eff ${cls}">${e}x</span>`;
    };
    // Hidden Power: the sim reports the name with its type appended ("Hidden Power Ice"),
    // and we already show the derived type in the label below — so show just "Hidden Power"
    // to avoid printing the type twice. The type still shows in the small label like any move.
    const btns = snap!.myMoves.map((mv) => {
      const t = dispType(mv);
      const name = mv.id === "hiddenpower" ? "Hidden Power" : mv.name;
      return `<button class="bt-move" data-move="${mv.slot}" ${mv.disabled ? "disabled" : ""} style="border-bottom:3px solid ${TYPE_COLORS[t] ?? "#777"}"><span>${name}</span><small>${t}<b>${mv.pp}/${mv.maxPp}</b></small>${effBadge(mv)}</button>`;
    }).join("");
    // Mega Evolution — a small tickable box ABOVE the moves (only when the active
    // Pokémon holds its matching stone). Doesn't take a full move-button row.
    const mega = snap!.canMega
      ? `<button class="bt-mega${megaArmed ? " armed" : ""}" data-mega><span class="bt-mega-box">${megaArmed ? "✓" : ""}</span>Mega Evolve</button>`
      : "";
    scene(`${mega}<div class="bt-moverow"><div class="bt-movegrid">${btns}</div><button class="bt-cmd back" data-cmd="back">Back</button></div>`,
      megaArmed ? "Will Mega Evolve, then attack!" : "Choose a move.", "moves");
  }
  function bagMenu(msg = "Use which item?") {
    busy = false;
    bagItems = Object.keys(player.bag).filter((n) => player.bag[n] > 0 && (/potion|restore/i.test(n) || (!foe.trainer && /ball/i.test(n))));
    if (!bagItems.length) return mainMenu("No usable items!");
    const rows = bagItems.map((n, i) => `<button class="bt-listitem" data-item="${i}"><img src="/items/${encodeURIComponent(n)}.png" onerror="this.style.visibility='hidden'"/><span>${n}</span><b>x${player.bag[n]}</b></button>`).join("");
    scene(`<div class="bt-list">${rows}</div><button class="bt-cmd back wide" data-cmd="back">Back</button>`, msg, "list");
  }
  function partyMenu(forced = false) {
    busy = false;
    const rows = snap!.myParty.map((p) => { const sh = !foe.rental && !!player.party[p.pid]?.shiny; return `<button class="bt-listitem ${p.fainted ? "dead" : ""}" data-switch="${p.index}" ${p.fainted || p.active ? "disabled" : ""}><img src="${front(p.species, sh, foe.rental ? undefined : player.party[p.pid]?.form)}"/><span>${sTag(sh)}${cap(p.name)} <small>Lv${p.level}</small></span><b>${Math.max(0, p.hp)}/${p.maxHp}${p.active ? " ●" : ""}</b></button>`; }).join("");
    scene(`<div class="bt-list">${rows}</div>${forced ? "" : `<button class="bt-cmd back wide" data-cmd="back">Back</button>`}`, forced ? "Choose your next Pokemon!" : "Switch to which Pokemon?", "list");
  }

  // --- flow ------------------------------------------------------------
  // HP carries out of battle, but status does NOT — it's healed when the battle ends (see end()).
  // Who actually went down this battle. Recorded as it happens rather than read off the party at
  // the end, so a Pokémon that faints and is then revived with an item still takes the friendship
  // hit — it was still knocked out.
  const faintedPids = new Set<number>();
  function syncPartyHp() {
    snap?.myParty.forEach((p) => {
      if (foe.rental) return; // not our Pokémon at all
      const o = player.party[p.pid];
      if (!o) return;
      // ⚠ An EXHIBITION (the tower) fights at a flat level, so these HP numbers are on a scale the
      // real Pokémon has never been on — writing 340/340 onto a Lv1 Caterpie would be nonsense.
      // Track who went down (the battle still needs to know), but leave the party's own bars alone.
      if (foe.exhibition) { if (p.hp <= 0) faintedPids.add(p.pid); return; }
      o.hp = Math.max(0, p.hp);
      if (o.hp <= 0) faintedPids.add(p.pid);
    });
    refreshPartyBar();
  }

  let warned = false;
  /** A blocking notice over the battle: it closes on OK, or by itself after ENCOUNTER_WARNING_MS. */
  function encounterWarning(text: string): Promise<void> {
    return new Promise((done) => {
      const box = document.createElement("div");
      box.className = "bt-warning";
      box.style.cssText = "position:absolute;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55)";
      box.innerHTML = `<div style="background:#1d2333;border:2px solid #f5c542;border-radius:8px;padding:18px 22px;text-align:center;color:#fff;max-width:320px;font:14px/1.4 sans-serif">
        <div style="font-weight:bold;color:#f5c542;margin-bottom:8px">⚠ Careful!</div><div></div>
        <button class="bt-cmd" style="margin-top:12px;min-width:90px">OK</button></div>`;
      (box.querySelector("div > div:nth-child(2)") as HTMLElement).textContent = text;
      const close = () => { clearTimeout(timer); box.remove(); done(); };
      const timer = setTimeout(close, ENCOUNTER_WARNING_MS);
      box.querySelector("button")!.addEventListener("click", close);
      root.appendChild(box);
    });
  }

  async function handle(data: any) {
    snap = data.snapshot;
    lastData = data;
    if (foe.pvp) {
      // The other player's Pokémon: whether each one shines comes with its state.
      for (const st of [data.snapshot?.foe, ...((data.steps ?? []) as any[]).map((s) => s.foe)])
        if (st && typeof st.shiny === "boolean") foeShiny[String(st.species).toLowerCase()] = st.shiny;
      pvpDeadline = typeof data.left === "number" ? Date.now() + data.left : 0;
    }
    // The server's roll for this wild, which is the one that counts.
    if (data.wild) {
      const w = foe.team[0];
      // Which Pokémon it is was the server's roll (server/src/encounter.ts): the one asked for was
      // only a stand-in. Its LLE counters come back with it (the /lle command reads them).
      if (data.wild.rolled && typeof data.wild.species === "string") {
        w.species = data.wild.species;
        if (typeof data.wild.level === "number") w.level = data.wild.level;
        if (data.wild.lle && typeof data.wild.lle === "object") player.lle = data.wild.lle;
      }
      markSeen(w.species);
      w.shiny = data.wild.shiny;
      w.elite = data.wild.elite;
      foe.rarity = data.wild.rarity;
      foeElite = data.wild.elite;
      foeShiny[w.species.toLowerCase()] = data.wild.shiny;
      // The banner was written from the stand-in: name the Pokémon the server actually rolled.
      const vsFoe = root.querySelector<HTMLElement>(".bt-vs-name.foe");
      if (vsFoe) vsFoe.textContent = foeTitle();
      recordEncounter(data.wild.rarity, { legendary: isLegendary(w.species), shiny: data.wild.shiny });
      // The original's guide: "When you encounter a Legendary, Shiny or Extremely Rare Pokémon you will
      // get a warning pop up which will prevent you taking further action until you either confirm or
      // it expires." Until then this handler does not return, so the battle menu stays shut.
      const what = isLegendary(w.species) ? "A Legendary" : data.wild.shiny ? "A Shiny" : data.wild.rarity === "ExtremelyRare" ? "An Extremely Rare" : "";
      if (what && !warned) { warned = true; await encounterWarning(`${what} Pokémon appeared: ${species(w.species)?.name ?? w.species}!`); }
    }
    // Money reward (server-granted on a win): a green chat line, only for this player.
    if (data.prize > 0) {
      recordBattleEarnings(Number(data.prize) || 0); // lifetime total → Millionaire achievements
      // Defer the "You got ₽X!" line to end() so it prints AFTER the trainer-defeat line
      // (which the battle callback emits), not before it as it used to.
      pendingPrize = Number(data.prize) || 0;
    }
    syncPartyHp();
    const steps: { events: string[]; meHpAfter: number | null; foeHpAfter: number | null; me?: ActiveState; foe?: ActiveState; fx?: { side: "me" | "foe"; dir: "up" | "down" }; side?: "me" | "foe" }[] = data.steps ?? [];
    if (steps.length && prevMeHp >= 0) {
      // Freeze display at pre-turn HP while each step's events play,
      // then apply that step's HP change before moving to the next.
      pendingMeHp = prevMeHp;
      pendingFoeHp = prevFoeHp;
      for (const step of steps) {
        // Show the mon that was on the field for THIS step (handles mid-turn phaze/switch).
        if (step.me) stepMe = step.me;
        if (step.foe) stepFoe = step.foe;
        await playEvents(step.events, step.side); // stat FX fires per-line inside say() (statFxFromLine)
        const meWas = pendingMeHp ?? 0, foeWas = pendingFoeHp ?? 0;
        if (step.meHpAfter !== null) pendingMeHp = step.meHpAfter;
        if (step.foeHpAfter !== null) pendingFoeHp = step.foeHpAfter;
        if (step.meHpAfter !== null || step.foeHpAfter !== null) paintStage();
        // Did this step kill something? Then let the knockout PLAY before moving on: the bar drains
        // (CSS), and only then does the Pokémon slump away. Without this the loop charged straight
        // into the next step — and when a trainer had another Pokémon, the switch-in repainted the
        // box while the bar was still falling, snapping it to the newcomer mid-drain and greying the
        // ball on the way past. The KO is the beat the animation is for; give it its beat.
        const ko = (meWas > 0 && (pendingMeHp ?? 1) <= 0) || (foeWas > 0 && (pendingFoeHp ?? 1) <= 0);
        if (ko) await sleep(HP_DRAIN_MS + FAINT_ANIM_MS);
      }
      pendingMeHp = null;
      pendingFoeHp = null;
      stepMe = null; // back to the final snapshot for the menus that follow
      stepFoe = null;
    } else {
      await playEvents(data.events);
    }
    // The turn is over and every knockout in it has now played. Reconcile the SEEN counts with the
    // truth — a faint that never got an animation of its own (the opening snapshot, a mon lost to
    // something we don't step through) still has to show up on the row.
    shownMeDown = dataMeDown();
    shownFoeDown = dataFoeDown();
    paintStage();
    if (data.caught) return onCaught();
    const result = data.result ?? snap?.result;
    if (foe.pvp) {
      if (result) return end(result === "win" ? "win" : result === "lose" ? "lose" : "draw");
      if (inbox.length) return handle(inbox.shift());
      // Nothing for us to choose: the other player is (picking who comes in next, say).
      if ((snap as any)?.wait) { busy = true; scene("", `Waiting for ${foe.trainerName ?? "the other player"}…`); return handle(await nextUpdate()); }
    }
    if (result === "win") return onWin();
    if (result === "lose") return end("whiteout");
    if (result === "run") return end("run");
    if (snap?.needSwitch) return partyMenu(true);
    mainMenu();
  }

  async function onCaught() {
    const f = snap!.foe;
    const srv = lastData?.caughtMon;
    const shiny = !!foeShiny[f.species.toLowerCase()] || !!(srv as any)?.shiny;
    // Catcher achievements: record the rarity/shininess/legendariness of what was caught.
    recordCatch({ rarity: foe.rarity, shiny, legendary: isLegendary(f.species) });
    // A high-level catch arrives at the cap. Say so, or a Lv67 Dragonite turning up as Lv40 reads
    // as a bug rather than a rule.
    if (f.level > CATCH_LEVEL_CAP)
      addSystemLine([{ t: `${cap(f.name)} was Lv${f.level} in the wild — it joins you at Lv${CATCH_LEVEL_CAP}.`, c: "gray" }], "system");
    payElite(); // ...and the same tokens if you catch it instead (its IV floor is the extra prize)
    payShinyOrbs(); // a shiny pays its orbs on the catch — and equally on the win, below
    if (srv) {
      // SERVER-AUTHORITATIVE catch (3f): adopt the server-built Pokémon — valid IVs /
      // nature / ability / moves and a server uid — so the catch can't be forged. (The
      // server already kept the wild's battle HP + shiny, so it matches what was shown.)
      addToParty(srv as OwnedPokemon);
    } else {
      // Fallback for an older server: build it client-side. Synchronize may inherit the
      // lead's nature (else addToParty rolls one); a caught mon is healed of any status.
      // Same Lv40 catch cap as the server (pokedata.ts caughtLevel) — the two must agree, or the
      // anti-cheat shadow sees a different Pokémon than the one the server built.
      const lvl = caughtLevel(f.level);
      const hp = maxHpFor(f.species, lvl);
      addToParty({ species: f.species, name: species(f.species)?.name ?? cap(f.name), level: lvl, exp: expForLevel(lvl), hp: Math.min(f.hp, hp), maxHp: hp, shiny: !!foeShiny[f.species.toLowerCase()], nature: syncNature(isLegendary(f.species)), status: "", moves: initialMoves(f.species, lvl) });
    }
    end("caught");
  }
  async function onWin() {
    // ⚠ An EXHIBITION (the Battle Tower) pays NOTHING here. The whole fight ran at a level your
    // Pokémon have never been — EXP earned by a Lv1 Caterpie "at Lv100" would be a level-up
    // machine, and EVs off a team that isn't really yours are just as wrong. The tower's reward is
    // Tower Tokens, granted by the caller once the floor is cleared.
    if (foe.exhibition) { end("win"); return; }
    payElite(); // an Elite pays its tokens whether you beat it or catch it
    payShinyOrbs(); // …and a shiny pays its orbs the same way — defeating one is still finding one
    const idx = snap!.myParty.find((p) => p.active)?.pid ?? lead;
    const o = player.party[idx];
    // Admin /xp override: a fixed XP per defeated wild Pokémon (wild battles only).
    // Otherwise prefer the SERVER's authoritative grant (3f); fall back to the client
    // sum only if an older server didn't send one.
    const serverXp = lastData?.grant?.xp;
    const baseXp = typeof serverXp === "number" ? serverXp : totalXpFor(o.level);
    const xp = Math.max(1, Math.round(baseXp * expBoost() * (foe.swarm ? 1.25 : 1) * (foeElite ? ELITE_EXP_MULT : 1))); // charms + Swarm +25% + Elite
    // EVs come ONLY from wild Pokémon (trainers give none), to the active mon. A held Macho
    // Brace OR Gold Effort Brace doubles the gain (Gold Effort has no speed penalty). Caps in gainEvs.
    if (!foe.trainer) {
      const evMult = /^(Macho Brace|Gold Effort Brace)/.test(o.heldItem ?? "") ? 2 : 1;
      for (const m of foe.team) {
        for (const y of evYields(m.species)) gainEvs(o, y.stat, y.amount * evMult);
      }
      recalcMaxHp(o); // HP EVs can raise maxHp
    }
    // EXP recipients: the active mon (a Growth Charm holder takes its share) plus every party
    // Pokémon holding an Exp Share / Ever Share. Effort Brace / Gold Effort Brace = 0 EXP
    // (EV-training). The total EXP is split equally among the recipients (1 share → 50/50, etc.).
    const held = (m: OwnedPokemon) => m.heldItem ?? "";
    const noExp = (m: OwnedPokemon) => /^(Effort Brace|Gold Effort Brace)/.test(held(m));
    const gh = growthCharmHolder();
    const primary = gh >= 0 ? player.party[gh] : o;
    const recipients: OwnedPokemon[] = [];
    if (!noExp(primary)) recipients.push(primary);
    for (const m of player.party) if (m !== primary && m.hp > 0 && /^(Exp Share|Ever Share)/.test(held(m)) && !noExp(m)) recipients.push(m);
    const share = recipients.length ? Math.max(1, Math.round(xp / recipients.length)) : 0;
    // ★ The SERVER says who earned what (grant.shares): each foe pays the Pokémon that fought it,
    // split between them, boosts already in. That replaces the list worked out above, which only
    // knows who was out at the end. (The admin /xp override keeps the old path.)
    const srvShares: { pid: number; xp: number }[] | undefined = lastData?.grant?.shares; // (admin /xp is in there too: the server pays it)
    const payouts: { r: OwnedPokemon; xp: number }[] = Array.isArray(srvShares)
      ? srvShares.filter((s) => player.party[s.pid] && s.xp > 0).map((s) => ({ r: player.party[s.pid], xp: s.xp }))
      : recipients.map((r) => ({ r, xp: share }));
    if (Array.isArray(srvShares)) { recipients.length = 0; recipients.push(...payouts.map((p) => p.r)); } // the evolution check below follows the same list
    for (const { r, xp: share } of payouts) {
      recordExpEarned(share); // lifetime + weekly EXP totals (for /exp, /weeklyexp)
      await say(`${r.name} gained ${share} EXP!`);
      const { messages, learns } = gainExp(r, share);
      for (const m of messages) await say(m);
      for (const id of learns) await learnMove(r, id);
    }
    // Pickup: a party Pokémon with Pickup may find an item after a wild win.
    if (!foe.trainer) {
      const found: string | undefined = lastData?.pickup;
      if (found) { addItem(found, 1); await say(`A Pokémon's Pickup found a ${found}!`); }
    }
    // Level-up evolution for each recipient (Everstone / Ever Share block it, handled in evolution.ts).
    let evolved = false;
    const shells: Record<string, unknown>[] = [];
    for (const r of recipients) { const was = r.species; if (await levelUpEvolve(r)) {
      // The player could have said no, so the server waits to be told. `to` is what it became.
      const intent = { kind: "mon:evolve", uid: r.uid, to: r.species, ability: r.ability };
      // Nincada's shell: with room in the party the server adds a Shedinja and sends the party back.
      // That answer is only taken once this screen is gone (state.ts adoptInventory), so it is asked
      // for last, right before the screen closes, and not while another evolution is still showing.
      if (was === SHEDINJA_FROM.from && r.species === SHEDINJA_FROM.to) shells.push(intent); else sendIntent(intent);
      evolved = true;
    } }
    for (const intent of shells) { if (player.party.length < PARTY_MAX) markCaught(SHEDINJA_FROM.extra); sendIntent(intent); }
    if (evolved) refreshPartyBar();
    end("win");
  }
  async function learnMove(o: OwnedPokemon, id: string) {
    if (o.moves.some((m) => m.id === id)) return;
    const name = moveName(id);
    if (o.moves.length < 4) { o.moves.push(moveSlot(id)); await say(`${o.name} learned ${name}!`); return; }
    await say(`${o.name} wants to learn ${name}.`);
    busy = false;
    const rows = o.moves.map((m, i) => `<button class="bt-listitem" data-forget="${i}"><span>${moveName(m.id)}</span><b>${m.pp}/${m.maxPp}</b></button>`).join("");
    scene(`<div class="bt-list">${rows}</div><button class="bt-cmd back wide" data-forget="-1">Don't learn ${name}</button>`, `Forget which move to learn ${name}?`, "list");
    const i = await new Promise<number>((res) => (forgetResolver = res));
    forgetResolver = null;
    if (i >= 0) {
      keepInBank(o, o.moves[i]?.id); // the Move Bank keeps what it gives up
      o.moves[i] = moveSlot(id);
      sendIntent({ kind: "moves:set", uid: o.uid, moves: o.moves.map((m) => m.id) }); // the server only fills a FREE slot itself
      await say(`${o.name} forgot a move and learned ${name}!`);
    }
    else await say(`${o.name} did not learn ${name}.`);
  }

  function bumpTurn() {
    turn++;
    const el = root.querySelector<HTMLElement>(".bt-turn-n"); if (el) el.textContent = String(turn);
  }
  async function choose(kind: string, extra: any = {}) {
    busy = true;
    if (kind === "move" || kind === "switch" || kind === "potion") bumpTurn(); // each consumes a turn
    const answer = request("battle:choose", { kind, ...extra });
    if (foe.pvp && kind !== "run") scene("", `Waiting for ${foe.trainerName ?? "the other player"}…`);
    await handle(await answer);
  }

  // The catch, as the original played it: the ball you actually threw flies in, the Pokémon goes
  // inside, and it shakes once per line ("It shakes.." / "It shakes again.." / "It shakes again...").
  // The SERVER says how many times (data.shakes): three and it holds, fewer and it breaks out.
  const SHAKE_LINES = ["It shakes..", "It shakes again..", "It shakes again..."];
  async function ballAnim(name: string, shakes: number, caught: boolean) {
    const foeEl = root.querySelector<HTMLElement>(".bt-foe");
    const sprite = root.querySelector<HTMLElement>(".bt-foe .bt-sprite");
    const ball = document.createElement("img");
    ball.className = "bt-catchball throw";
    ball.onerror = () => { ball.onerror = null; ball.src = "/ui/Pokeball.png"; }; // a ball with no icon of its own
    ball.src = `/items/${encodeURIComponent(name)}.png`;
    foeEl?.appendChild(ball);
    await sleep(430); // the throw
    if (sprite) { sprite.style.transition = "transform .28s ease-in, opacity .28s ease-in, filter .28s"; sprite.style.filter = "brightness(3)"; sprite.style.transform = "scale(.08)"; sprite.style.opacity = "0"; }
    await sleep(300);
    ball.className = "bt-catchball drop";
    await sleep(520); // falls and settles
    ball.className = "bt-catchball";
    for (let i = 0; i < shakes; i++) {
      logLine(SHAKE_LINES[Math.min(i, SHAKE_LINES.length - 1)]);
      ball.classList.remove("shake"); void ball.offsetWidth; ball.classList.add("shake");
      await sleep(900);
    }
    ball.classList.remove("shake");
    if (caught) { ball.classList.add("held"); await sleep(450); return; } // stays put, dimmed: it's yours
    ball.classList.add("burst");
    if (sprite) { sprite.style.transition = "transform .25s ease-out, opacity .2s, filter .35s"; sprite.style.transform = "scale(1)"; sprite.style.opacity = "1"; sprite.style.filter = ""; }
    await sleep(260);
    ball.remove();
  }
  async function throwBall(name: string) {
    if (!useItem(name)) return bagMenu();
    busy = true;
    const data = await request("battle:choose", { kind: "ball", ball: name });
    await say(data.events[0]); // "You threw a X!"
    await ballAnim(name, typeof data.shakes === "number" ? data.shakes : data.caught ? 3 : 1, !!data.caught);
    await playEvents(data.events.slice(1)); // "broke free!" + the foe's counter-attack
    snap = data.snapshot;
    lastData = data;
    syncPartyHp();
    if (data.caught) return onCaught();
    paintStage();
    const result = data.result ?? snap?.result;
    if (result === "lose") return end("whiteout");
    if (result === "win") return end("win");
    if (snap?.needSwitch) return partyMenu(true);
    mainMenu();
  }
  async function usePotion(name: string) {
    // A Full Restore also cures a status, so it is worth using at full HP on a statused Pokémon.
    if (snap!.me.hp >= snap!.me.maxHp && !(name === "Full Restore" && snap!.me.status)) return bagMenu(`${cap(snap!.me.name)} is already at full HP.`);
    if (!useItem(name)) return bagMenu();
    await choose("potion", { heal: POTION_HEAL[name] ?? 20, item: name }); // item → server consumes it (3f)
  }

  function end(result: string) {
    // Happiness does not move here: in the original only walking, level-ups and vitamins change
    // it (shared/src/happiness.ts). A knockout costs nothing and a Gym Leader win pays nothing.

    // PP fully restores for the whole party at battle end: it only matters within a single fight.
    // A STATUS stays (the owner, 2026-12-31) until a Pokémon Center or a Full Restore cures it; a
    // fainted Pokémon has none. The server does the same in applyBattleGrants. The Battle Tower
    // and a rental team still come out healed.
    const KEPT = new Set(["brn", "psn", "tox", "par", "slp", "frz"]);
    const after = new Map<number, string>(foe.exhibition || foe.rental ? [] : (snap?.myParty ?? []).map((p: any) => [p.pid, String(p.status ?? "")]));
    // A match against another trainer with your own team changes nothing: the server leaves the
    // stored status alone, so this does too (audit 2026-12-31: it showed a poisoned Pokémon as cured).
    const untouched = !!foe.pvp && !foe.rental;
    player.party.forEach((m, pid) => {
      for (const mv of m.moves) mv.pp = mv.maxPp;
      if (untouched) return;
      const st = after.get(pid) ?? "";
      m.status = m.hp > 0 && KEPT.has(st) ? st : "";
    });
    // A Focus Sash that worked is used up (the server has taken it from its copy; this mirrors it).
    for (const pid of (lastData?.sashUsed ?? []) as number[]) {
      const m = player.party[pid];
      if (m?.heldItem === "Focus Sash") { m.heldItem = undefined; addSystemLine([{ t: `${m.name}'s Focus Sash was used up.`, c: "gray" }], "system"); }
    }
    refreshPartyBar();
    // Achievements that a battle can complete: Catcher/Collector/Pseudo (caught),
    // Champion/Millionaire (win + earnings), Maxed Out (a mon may have hit Lv100).
    runAchievementCheck();
    document.removeEventListener("keydown", onKey);
    if (clockTick) clearInterval(clockTick);
    unbind?.(); root.remove(); onEnd(result, lastData);
    // onEnd() emits "<trainer> was defeated!"; print the money line right after it.
    if (pendingPrize > 0 && moneyNotifEnabled())
      addSystemLine([{ t: `You got ₽${pendingPrize.toLocaleString()}!`, c: "green" }], "system");
    pendingPrize = 0;
  }

  function wire() {
    root.querySelectorAll<HTMLElement>("[data-cmd]").forEach((b) => (b.onclick = () => {
      if (busy) return;
      const c = b.dataset.cmd;
      if (foe.pvp && c === "run") { // a match: RUN gives it up, so it asks twice
        if (forfeitArmed) { forfeitArmed = false; void choose("run"); }
        else { forfeitArmed = true; mainMenu("Press RUN again to forfeit the match."); askForfeitOnButton(root); }
        return;
      }
      forfeitArmed = false;
      if (c === "fight") moveMenu();
      else if (c === "pokemon") partyMenu(false);
      else if (c === "bag") { if (foe.trainer) mainMenu("There's no using items in a Trainer battle!"); else bagMenu(); }
      else if (c === "run") { if (foe.trainer) mainMenu("There's no running from a Trainer battle!"); else choose("run"); }
      else if (c === "back") mainMenu();
    }));
    root.querySelectorAll<HTMLElement>("[data-mega]").forEach((b) => (b.onclick = () => { if (!busy) { megaArmed = !megaArmed; moveMenu(); } }));
    root.querySelectorAll<HTMLElement>("[data-move]").forEach((b) => (b.onclick = () => { if (!busy) { const m = megaArmed; megaArmed = false; choose("move", { arg: Number(b.dataset.move), mega: m }); } }));
    root.querySelectorAll<HTMLElement>("[data-switch]").forEach((b) => (b.onclick = () => { if (!busy) choose("switch", { arg: Number(b.dataset.switch) }); }));
    root.querySelectorAll<HTMLElement>("[data-item]").forEach((b) => (b.onclick = () => {
      if (busy) return;
      const name = bagItems[Number(b.dataset.item)];
      if (/ball/i.test(name)) throwBall(name); else usePotion(name);
    }));
    root.querySelectorAll<HTMLElement>("[data-forget]").forEach((b) => (b.onclick = () => forgetResolver?.(Number(b.dataset.forget))));
  }

  scene("", "…");
  // ⚠ `exhibition` has to reach the SERVER, not just the UI: prize money is granted server-side on
  // a verified win (updateSave), so without it the tower — six Lv100 trainers, one after another —
  // would quietly be the best ₽ farm in the game.
  flushSave(); // the server checks `party` against the saved team: see flushSave
  if (foe.pvp) void request("pvp:ready", {}).then(handle);
  else request("battle:start", { party, lead, foe: foeTeam, trainer: foe.trainer, trainerName: foe.trainerName, rarity: foe.rarity, region: foe.region, map: foe.map, boss: foe.boss, exhibition: foe.exhibition, npcAt: foe.npcAt, fish: foe.fish, method: foe.method, lle: foe.lle }).then(handle);
}
