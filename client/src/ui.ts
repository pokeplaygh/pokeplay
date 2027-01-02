import { esc } from "./esc";
import { showDevPanel } from "./devpanel";
// DOM overlays for encounters, party, and bag — skinned with the recovered
// original game's UI sprites (see ui.css).
import { showCcPacks } from "./ccpacks";
import { isFriend, isIgnored, onSocial, requestSocial, socialAdd, socialRemove, socialState } from "./social";
import { whisperTo } from "./chat";
import { PP_PORTABLE_PC, PP_LURE, PP_HONEY } from "@pn/shared";
import { monSprite, installFormFallback } from "./monsprite";
installFormFallback();
import { showClan } from "./clan";
import { buyCredits, redeemVoucher, spendCredits, giftCredits, rememberPayment, playCfg, playInfo, watchPlay } from "./credits";
import { payCreditsWithPlay, playIconHtml } from "./playpay";
import { playShort } from "@pn/shared";
import { sendPresent } from "./presents";
import { GIFT_TYPES, GIFT_MAX_QTY } from "@pn/shared";
import { CREDITS_PER_USD, CREDIT_PACKS, voucherCredits, creditCost } from "@pn/shared";
import "./ui.css";
import { showLeaderboards } from "./leaderboards";
import { showBattleQueue } from "./pvp";
import { askPlayer, sendRequestPrefs } from "./trade";
import { showProfile } from "./profile";
import { openMarket } from "./market";
import { worldDexShort } from "./eventmaps";
import { altars, type GlobalBuff, keepInBank, blessedBy, boundItems } from "./state";
import { player, addToParty, addItem, useItem, spendItem, adminGrant, buyItem, spendMoney, markSeen, withdraw, deposit, recalcMaxHp, gainEvs, emptyEvs, rollIvs, healParty, saveNow, sendIntent, notifyGrant, notifyJackpot, rollNature, tryMapBoost, redeemGmTicket, natureMult, trainerLevelInfo, creationDateLabel, fishingLevel, miningLevel, sellItem, submitPlayBuy, useBlessing, dropBlessingActive, worldBlessingStacks, isDecoDyed, type OwnedPokemon, type StatKey } from "./state";
import { addHappiness } from "./happiness";
import { ROD_BY_NAME } from "./fishing";
import { PICK_BY_NAME, GEM_SELL, boxKind, type BoxKind, type StarterChoice } from "@pn/shared";
import { addSystemLine, type ChatColor } from "./chat";
import { ACHIEVEMENTS, progressOf, statusOf, runAchievementCheck, setAchievementNotifier, type Achievement } from "./achievements";
import { getShop, creditCatsSet, watchShops, CURRENCY_ITEM, type ShopItem, type Shop } from "./shops";
import { buyFromTokenShop, speciesKey } from "./shopbuy";
import { staffPass } from "./state";
import { ferryPorts, portBlockedReason, portLabel, portNote, ferryFare, type FerryPort } from "./ferry";
import { PILLAR_WORLDS, worldBlockedReason, hasWorldKey, type PillarWorld } from "./spearpillar";
import { EVENT_ISLES, landingOf, worldsOfSeason, isleBlockedReason, strandedOutOfSeason, type EventWorld, type EventIsle } from "./eventmaps";
import { SEASON_LABEL, activeSeason, type Season } from "./season";
import { undergroundDestinations, undergroundBlockedReason, type UndergroundStop } from "./transit";
import { ALTAR_KINDS, ALTAR_INFO, ALTAR_GOAL, altarRemaining, ppFor, type AltarKind } from "./altar";
import { ALTERING_TICKET, ALTERING_SCROLL, ALTERING_HOURS, ALTERING_LAND_LEGEND, alteringHoursLeft, alteringRoster, alteringFishLegend, alteringSurfLegend } from "./alteringcave";
import { payConfigured } from "@pn/shared";
import { PAYMENTS_OFF, DEV_SERVER } from "./testbuild";
import { getSolBalance, payWithSol, usdToSol } from "./playtoken";
import { FOSSIL_REVIVE, FOSSIL_SHARDS_NEEDED } from "./fossils";
import { effectiveAbility, abilityDesc, syncNature } from "./abilities";
import { species, maxHpFor, dexList, realStat, dexDescription, dexMoves, evoChain, rollShiny, isLegendary, ROAMING_LEGENDARIES, dailyRoamMap, type WildRoll, type Rarity } from "./pokedata";
import { isEvoItem, evolutionTarget, evolveFlow } from "./evolution";
import { BADGE_POS, firstRod, firstPick } from "@pn/shared";
import { setNoInvites, setRequestBlock, setHideCards } from "./settings";
import { sendInvitePref } from "./clan";
import { sponsorInfo, onSponsorChange, linkDiscord, refreshSponsor } from "./sponsor";
import { moveName, moveType, moveData, displayMoveType, learnsetUpTo, moveSlot, expForLevel, canLearnByTM, moveIdFromName, tutorOfferFor, initialMoves } from "./battle";
import { TUTOR_PLACE, PRE_EVO_FEE, tmUnlearnable } from "@pn/shared";
import { refreshPartyBar, setPartyClickOverride, setEmptySlots } from "./partybar";
import { itemDef, allItems, recipes, iconHtml, isUntradeable, heldItemTip, gmTicketDays, type ItemDef, type Recipe } from "./items";
import { editMon } from "./moneditor";
import { isAdmin, staffLevel } from "./commands";
import { defaultAppearance, decoDef, encodeAppearance, loadManifest, composeSheet, drawFrameTo, DIR_ROW, WALK_STEP_OFFSETS, WALK_STEP_MS, type RGB, type Appearance } from "./paperdoll";
import { runCharacterCreation } from "./charcreate";
import { getSettings, setMusic, setBrightness, setMoneyNotif, setGlobalNotif, setQueueClanMates, setBattleLog } from "./settings";

/** A local, read-only chat notification (per the "notifications = chat" rule). */
function systemNote(text: string, color: ChatColor = "green") { addSystemLine([{ t: text, c: color }], "system"); }

// WorldScene registers this so equipping/dyeing rebuilds + syncs the avatar.
let appearanceRebuild: (() => void) | null = null;
export function setAppearanceRebuild(fn: () => void) { appearanceRebuild = fn; }
// WorldScene registers these for item effects that touch the world (Repel steps, warps).
let repelHandler: ((steps: number) => void) | null = null;
export function setRepelHandler(fn: (steps: number) => void) { repelHandler = fn; }
// The Power Ticket (the World Boss pass): "when clicked will tell you how long until the next World
// Boss. Note: This does not get used up." The server answers in the chat.
let powerTicketHandler: (() => void) | null = null;
export function setPowerTicketHandler(fn: () => void) { powerTicketHandler = fn; }
let vermilionRopeHandler: (() => void) | null = null;
export function setVermilionRopeHandler(fn: () => void) { vermilionRopeHandler = fn; }
let itemBombHandler: ((enhanced: boolean) => void) | null = null;
export function setItemBombHandler(fn: (enhanced: boolean) => void) { itemBombHandler = fn; }
let portablePCHandler: (() => void) | null = null;
export function setPortablePCHandler(fn: () => void) { portablePCHandler = fn; }
let mapRegionProvider: (() => string) | null = null;
export function setMapRegionProvider(fn: () => string) { mapRegionProvider = fn; }
// WorldScene answers whether the CURRENT map permits riding (see mountsAllowedOnMap).
let mountAllowedProvider: (() => boolean) | null = null;
export function setMountAllowedProvider(fn: () => boolean) { mountAllowedProvider = fn; }
// The Social panel's "Online" list asks WorldScene (→ multiplayer) for the roster.
type OnlineRow = { name: string; gm: boolean; admin: boolean; staff?: string; sponsor?: boolean };
let onlineListProvider: (() => Promise<OnlineRow[]>) | null = null;
export function setOnlineListProvider(fn: () => Promise<OnlineRow[]>) { onlineListProvider = fn; }

const TYPE_COLORS: Record<string, string> = {
  Normal: "#9099a1", Fire: "#ff6b3d", Water: "#4d90d5", Grass: "#63bb5b",
  Electric: "#f3d23b", Ice: "#74cec0", Fighting: "#ce4069", Poison: "#ab6ac8",
  Ground: "#d97746", Flying: "#8fa9de", Psychic: "#f97176", Bug: "#90c12c",
  Rock: "#c7b78b", Ghost: "#5269ac", Dragon: "#0b6dc3", Dark: "#5a5366",
  Steel: "#5a8ea1", Fairy: "#ec8fe6",
};
const frontUrl = (s: string, shiny = false, form?: string) => `/pokemon/front/${monSprite(s, shiny, form)}.png`;
const sTag = (shiny?: boolean) => (shiny ? "[S] " : "");
const STATUS_SHORT: Record<string, string> = { brn: "BRN", psn: "PSN", tox: "TOX", par: "PAR", slp: "SLP", frz: "FRZ" };
const STATUS_COLOR: Record<string, string> = { brn: "#e8702a", psn: "#9c54b8", tox: "#9c54b8", par: "#d9b020", slp: "#8a7fa0", frz: "#4aaccc" };
/** Small coloured status pill (BRN/PSN/PAR/…) for a Pokémon, or "" if healthy. */
const statusBadge = (st?: string) =>
  st ? ` <span class="pn-statbadge" style="background:${STATUS_COLOR[st] ?? "#888"}">${STATUS_SHORT[st] ?? String(st).toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8)}</span>` : "";
const typeBadges = (types: string[]) =>
  types.map((t) => `<span class="pn-type" style="background:${TYPE_COLORS[t] ?? "#777"}">${t}</span>`).join("");

let root: HTMLDivElement | null = null;
/** The last thing pressed, and when: open() uses it to tell a window opened from a floating one. */
const lastDown: { el: Element | null; at: number } = { el: null, at: 0 };
if (typeof document !== "undefined") document.addEventListener("pointerdown", (e) => { lastDown.el = e.target as Element | null; lastDown.at = Date.now(); }, true);

function open(html: string, opts: { onBgClick?: boolean; topmost?: boolean; overDev?: boolean } = {}): HTMLDivElement {
  close();
  root = document.createElement("div");
  // `topmost` lifts the modal ABOVE the floating windows (the PC, the Inventory).
  // The default is deliberately BELOW them: the overlay is full-screen, and
  // floats have to stay reachable so a held item can be dragged out of the
  // Inventory onto an open summary card. Only a modal opened FROM a float needs
  // to cover it — otherwise it opens underneath and cannot be read.
  // A window opened by a click INSIDE a floating window covers it too, whoever opened it.
  const fromFloat = Date.now() - lastDown.at < 1500 && !!lastDown.el?.isConnected && !!lastDown.el.closest(".pn-float");
  root.className = `pn-root${opts.topmost || fromFloat ? " pn-root-top" : ""}${opts.overDev ? " pn-root-dev" : ""}`; // overDev: above the Dev Panel
  root.innerHTML = html;
  document.body.appendChild(root);
  root.querySelectorAll<HTMLElement>("[data-close]").forEach((b) => (b.onclick = close));
  if (opts.onBgClick) root.onclick = (e) => { if (e.target === root) close(); };
  return root;
}
/** Open a window in the shared modal layer (one at a time). For windows that live in their own files. */
export function openWindow(html: string, opts: { onBgClick?: boolean; topmost?: boolean; overDev?: boolean } = {}): HTMLDivElement { return open(html, opts); }
function close() {
  root?.remove();
  root = null;
}
export function uiOpen(): boolean {
  return root !== null || floats.size > 0;
}
/** True only when a MODAL panel is open (shop/summary/map/…). Floating windows
 *  (inventory, crafting, Item Box, PC, settings) are non-modal — you can walk with
 *  them open — so they're excluded here. The Casino overlays (slot machine / prize
 *  shop / confirm, class `cz-ov`) are full-screen modals built outside this system,
 *  so detect them by DOM so movement is blocked while they're up. */
export function modalOpen(): boolean {
  return root !== null || document.querySelector(".cz-ov, .pn-multi") !== null;
}
export function closePanels() {
  close();
  closeAllFloats();
}

function windowEl(title: string, body: string, hint?: string): string {
  return `<div class="pn-window">
    <div class="pn-titlebar"><span class="pn-title">${title}</span><button class="pn-close" data-close></button></div>
    <div class="pn-content">${body}</div>
    ${hint ? `<div class="pn-hint">${hint}</div>` : ""}
  </div>`;
}
const moneyBar = () =>
  `<span class="pn-money"><img src="/ui/Icon_Pokedollar.png"/>${player.money.toLocaleString()}</span>`;

// --- starter selection (Professor Oak's Lab) ---------------------------

/** First-load welcome: tells brand-new players (no starter yet) to find Oak. */
export function showWelcomeOak() {
  const body = `<div class="pn-welcome">
    <div class="pn-welcome-hero">
      <div class="pn-welcome-portrait" role="img" aria-label="Professor Oak"></div>
    </div>
    <p class="pn-welcome-lead">Welcome to your Pokémon adventure!</p>
    <div class="pn-welcome-rule"></div>
    <p class="pn-welcome-text">You don't have a Pokémon yet. Find <b>Professor Oak</b>
    in his Lab here in <b>Pallet Town</b>. Talk to him, then choose your first partner
    from the Poké Balls to begin your journey!</p>
    <div class="pn-welcome-actions">
      <button class="pn-btn gold" data-close>Let's go!</button>
    </div>
  </div>`;
  const el = open(windowEl("Welcome to PokePlay!", body));
  el.querySelector(".pn-window")!.classList.add("pn-softwin", "pn-welcomewin"); // header seats into the frame
}

export type { StarterChoice };

/** The Poké Ball pedestal chooser. Shows the starters as cards; picking one
 *  asks for confirmation (like the original SelectStarter), then calls onPick. */
export function showStarterSelect(starters: StarterChoice[], onPick: (s: StarterChoice) => void) {
  let confirming: StarterChoice | null = null;
  function render() {
    if (confirming) {
      const s = confirming;
      const body = `<div class="pn-starter-confirm">
        <div class="pn-starter-plaque">
          <img class="pn-starter-img big" src="${frontUrl(s.key)}" alt="${s.name}">
        </div>
        <div class="pn-starter-name">${s.name}</div>
        <div class="pn-starter-types">${typeBadges([s.type])}</div>
        <p class="pn-starter-q">So, you want <b>${s.name}</b>?</p>
        <div class="pn-starter-actions">
          <button class="pn-btn gold" data-yes>Yes, I choose you!</button>
          <button class="pn-btn" data-no>Let me look again</button>
        </div></div>`;
      const r = open(windowEl("Are you sure?", body));
      r.querySelector(".pn-window")!.classList.add("pn-softwin");
      r.querySelector<HTMLElement>("[data-yes]")!.onclick = () => { close(); onPick(s); };
      r.querySelector<HTMLElement>("[data-no]")!.onclick = () => { confirming = null; render(); };
    } else {
      const cards = starters.map((s, i) => `
        <div class="pn-starter">
          <div class="pn-starter-plaque">
            <img class="pn-starter-img" src="${frontUrl(s.key)}" alt="${s.name}">
          </div>
          <div class="pn-starter-name">${s.name}</div>
          <div class="pn-starter-types">${typeBadges([s.type])}</div>
          <div class="pn-starter-move">Comes with <b>${moveName(s.move)}</b></div>
          <button class="pn-btn gold" data-pick="${i}">Choose</button>
        </div>`).join("");
      const r = open(windowEl("Choose your first partner", `<div class="pn-starter-row">${cards}</div>`,
        "Pick the Pokémon that will start your journey!"));
      r.querySelector(".pn-window")!.classList.add("pn-softwin", "pn-starterwin");
      r.querySelectorAll<HTMLElement>("[data-pick]").forEach((b) => {
        b.onclick = () => { confirming = starters[+b.dataset.pick!]; render(); };
      });
    }
  }
  render();
}

// --- transient toast ---------------------------------------------------

let toastEl: HTMLDivElement | null = null;
let toastTimer = 0;
export function showToast(msg: string, ms = 1600) {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.style.cssText =
      "position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:25;" +
      "color:#fff;border:16px solid transparent;border-image:url(/ui/9Patch_BG1.png) 16 fill stretch;" +
      "padding:2px 10px;font:15px system-ui,sans-serif;pointer-events:none;transition:opacity .2s";
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.style.opacity = "1";
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl && (toastEl.style.opacity = "0"), ms);
}

// --- party -------------------------------------------------------------
// There is no Party WINDOW. It was only ever reachable from the X hotkey, and it did nothing the
// always-visible party bar doesn't already do — show your six, click one for its Summary. The
// hotkey was retired (2026-07-12) and the window went with it. See partybar.ts.

// --- summary -----------------------------------------------------------

// y-centers of the 4 baked slot bars in pokemonSummaryMoves.png (measured, 335x292)
const SLOT_TOPS = [29.8, 48.6, 67.5, 86.3];

function slotBtns(red: boolean, attrs: string): string {
  return [1, 2, 3, 4].map(n =>
    `<button class="pn-sum-slot-btn${red ? "" : " grey"}" ${attrs} data-to="${n - 1}">${n}</button>`
  ).join("");
}

const escAttr = (s: string) => esc(s);
/** Tooltip for a move: its type · category (· base power), then what it does. Pass the
 *  owner's IVs so Hidden Power shows its real IV-derived type (not the "Normal" placeholder). */
function moveTip(id: string, ivs?: OwnedPokemon["ivs"]): string {
  const d = moveData(id);
  if (!d) return "";
  const type = displayMoveType(id, ivs);
  const bp = d.basePower > 0 ? ` · ${d.basePower} BP` : "";
  return escAttr(`${type} · ${d.category}${bp}\n${d.desc || "No description available."}`);
}
let sumViewOnly = false; // the Summary is showing someone else's Pokémon (the market): nothing can be changed
function renderSumOverlay(p: OwnedPokemon, activeTab: 1 | 2, onStats: () => void) {
  root!.querySelector(".pn-sum-overlay")?.remove();
  const isMoves = activeTab === 1;

  const tab = (label: string, key: string, active: boolean) =>
    `<button class="pn-sum-ov-tab${active ? " active" : ""}" data-tab="${key}">${label}</button>`;

  let content = "";
  if (isMoves) {
    const slots = [...p.moves.slice(0, 4)];
    while (slots.length < 4) slots.push(null as any);
    content = slots.map((m, i) =>
      `<div class="pn-sum-move-row" style="top:${SLOT_TOPS[i]}%"${m ? ` data-tip="${moveTip(m.id, p.ivs)}"` : ""}>
        <span class="pn-sum-move-rowname">${m ? esc(moveName(m.id)) : '<span style="opacity:.4">---</span>'}</span>
        <div class="pn-sum-slot-btns">${slotBtns(true, `data-from="${i}"`)}</div>
      </div>`
    ).join("");
  } else {
    const levelUp = learnsetUpTo(p.species, p.level);
    const rows = [...levelUp, ...(p.bank ?? []).filter((id) => !levelUp.some((m) => m.id === id)).map((id) => ({ id }))].map(({ id }) =>
      `<div class="pn-sum-bank-row" data-tip="${moveTip(id, p.ivs)}">
        <span class="pn-sum-bank-rowname">${esc(moveName(id))}</span>
        <div class="pn-sum-slot-btns">${slotBtns(true, `data-bank-id="${esc(id)}"`)}</div>
      </div>`
    ).join("") || `<div style="padding:8px;opacity:.5;font-size:11px">No learnable moves found.</div>`;
    content = `<div class="pn-sum-bank-list">${rows}</div>`;
  }

  const overlay = document.createElement("div");
  overlay.className = `pn-sum-overlay ${isMoves ? "moves-view" : "bank-view"}`;
  overlay.innerHTML = `
    <div class="pn-sum-ov-title">${isMoves ? "Pokemon Summary - Moves" : "Pokemon Summary - Move Bank"}</div>
    <div class="pn-sum-ov-close"></div>
    <div class="pn-sum-ov-tabs">
      ${tab("Stats", "stats", false)}
      ${tab("Moves", "moves", isMoves)}
      ${tab("Move Bank", "bank", !isMoves)}
    </div>
    ${content}`;

  overlay.querySelector("[data-tab='stats']")!.addEventListener("click", onStats);
  overlay.querySelector("[data-tab='moves']")!.addEventListener("click", () => renderSumOverlay(p, 1, onStats));
  overlay.querySelector("[data-tab='bank']")!.addEventListener("click", () => renderSumOverlay(p, 2, onStats));
  overlay.querySelector(".pn-sum-ov-close")!.addEventListener("click", onStats);

  if (sumViewOnly) { /* someone else's Pokémon: its moves can't be rearranged */ }
  else if (isMoves) {
    overlay.querySelectorAll<HTMLElement>("[data-from]").forEach(btn => {
      btn.addEventListener("click", () => {
        const from = Number(btn.dataset.from);
        const to = Number(btn.dataset.to);
        if (from !== to) {
          const tmp = p.moves[from];
          if (p.moves[to]) { p.moves[from] = p.moves[to]; p.moves[to] = tmp; }
          else { p.moves[to] = tmp; p.moves.splice(from, 1); }
          sendIntent({ kind: "moves:set", uid: p.uid, moves: p.moves.map((m) => m.id) });
        }
        renderSumOverlay(p, 1, onStats);
      });
    });
  } else {
    overlay.querySelectorAll<HTMLElement>("[data-bank-id]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.bankId!;
        const to = Number(btn.dataset.to);
        // A move it already knows just changes places: putting a second copy in would be refused
        // by the server (a Pokémon knows one to four DIFFERENT moves) and snapped back.
        const at = p.moves.findIndex((m) => m.id === id);
        if (at === to) return;
        if (at !== -1) {
          if (p.moves[to]) [p.moves[at], p.moves[to]] = [p.moves[to], p.moves[at]];
          else p.moves.push(p.moves.splice(at, 1)[0]);
        } else {
          if (to >= p.moves.length) p.moves.push(moveSlot(id));
          else { keepInBank(p, p.moves[to]?.id); p.moves[to] = moveSlot(id); }
        }
        sendIntent({ kind: "moves:set", uid: p.uid, moves: p.moves.map((m) => m.id) });
        renderSumOverlay(p, 2, onStats);
      });
    });
  }

  attachTips(overlay); // hovering a move shows its type/category + description
  root!.appendChild(overlay);
}

/** The open PC grid, so a release from STORAGE can re-draw it. Null when closed. */
let storageRefresh: (() => void) | null = null;

function confirmRelease(p: OwnedPokemon) {
  // A Pokémon can now be opened from the PC as well as the party, so work out
  // where this one actually lives. Releasing a STORED Pokémon used to look like
  // it worked — party.indexOf() returned -1, nothing was removed, and it still
  // said "was released into the wild!".
  const inStorage = player.storage.indexOf(p) !== -1;
  if (!inStorage && player.party.length <= 1) { showToast("Can't release your last Pokémon!"); return; }
  root!.querySelector(".pn-rel-popup")?.remove();
  const el = document.createElement("div");
  el.className = "pn-rel-popup";
  el.innerHTML = `
    <div class="pn-rel-hdr">
      <span class="pn-rel-title">Confirmation</span>
      <button class="pn-rel-x">✕</button>
    </div>
    <div class="pn-rel-body">Are you sure you want to release Lv ${p.level} ${p.name}?</div>
    <div class="pn-rel-btns">
      <button class="pn-rel-btn" data-ok>Confirm</button>
      <button class="pn-rel-btn" data-cancel>Cancel</button>
    </div>`;
  const dismiss = () => el.remove();
  el.querySelector(".pn-rel-x")!.addEventListener("click", dismiss);
  el.querySelector("[data-cancel]")!.addEventListener("click", dismiss);
  el.querySelector("[data-ok]")!.addEventListener("click", () => {
    dismiss();
    sendIntent({ kind: "mon:release", uid: p.uid }); // gone from the server's copy too
    const si = player.storage.indexOf(p);
    if (si !== -1) {
      player.storage.splice(si, 1);
      storageRefresh?.(); // the PC is open behind this card — re-draw the grid
    } else {
      const idx = player.party.indexOf(p);
      if (idx === -1) return showToast("That Pokémon is no longer yours."); // never lie
      player.party.splice(idx, 1);
    }
    scheduleSaveLite(); // refreshes the party bar AND persists — a release must not
                        // survive a reload just because nothing saved after it
    close();
    showToast(`${p.name} was released into the wild!`, 2200);
  });
  root!.appendChild(el);
}

function statBar(label: string, val: number) {
  const pct = Math.min(100, (val / 200) * 100);
  return `<div style="display:flex;align-items:center;gap:8px;margin:3px 0">
    <span style="width:32px;opacity:.8;font-size:12px">${label}</span>
    <div style="flex:1;height:8px;background:#11151f;border-radius:4px;overflow:hidden">
      <div style="width:${pct}%;height:100%;background:#7fc66b"></div></div>
    <span style="width:30px;text-align:right;font-size:12px">${val}</span></div>`;
}

// Combined top-left status HUD (under the #hud text): active global BLESSINGS (Drop Rate
// + World) stacked above the Gold Rush / Swarm events, each with its ORIGINAL game icon and
// remaining time. Hidden when nothing is active.
let _glHud: HTMLElement | null = null;
const fmtDur = (secs: number) => { const m = Math.floor(secs / 60); return m > 0 ? `${m}m` : `${Math.max(1, secs)}s`; };
// An icon name resolves under /ui/events/; a path with a slash is used as-is (the Altars borrow
// real in-game art, since the original's altar_donate.png is a 223x26 button, not an icon).
// Every field is escaped (security follow-up 2026-12-08): an event's map name comes from the server's
// event feed, and markup in it would run in every player's page.
const glEsc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
// One line per buff, as in the original: "World Blessing Active +5% EXP (name, 16:44)" — who
// started it and the clock time it ends (local time). Hover for the time left.
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
const glRow = (icon: string, label: string, detail: string, endsAt: number, by?: string, left?: string) =>
  `<div class="pn-glrow"${left ? ` title="${glEsc(left)} left"` : ""}><img src="${glEsc(icon.includes("/") ? icon : `/ui/events/${icon}.png`)}" alt=""/><span class="pn-gl-label">${glEsc(label)} Active</span>` +
  `<span class="pn-gl-detail">${glEsc(detail)}</span><span class="pn-gl-time">(${by ? `${glEsc(by)}, ` : ""}${clock(endsAt)})</span></div>`;
// The three Altars, in the same HUD strip as the Blessings — an Altar IS a community-funded
// Blessing, and it applies to every player alive, so it belongs exactly where they are.
const ALTAR_HUD: Record<AltarKind, { icon: string; label: string; detail: string }> = {
  // Arceus, not the World Blessing's icon — the Altar of Experience was wearing its face and the
  // two are different buffs that can run at the same time, sitting one above the other in the HUD.
  // (Cropped from the front sprite to 27x27, the size of the other HUD icons — /ui/events/.)
  exp: { icon: "altar-exp", label: "Altar of Experience", detail: "×2 EXP" },
  fishing: { icon: "/items/Super Rod.png", label: "Altar of Fishing", detail: "×2 Fishing XP" },
  mining: { icon: "/items/Super Pickaxe.png", label: "Altar of Mining", detail: "×2 Mining XP" },
};
export function updateGlobalHud(
  blessings: GlobalBuff[],
  events: { kind: string; map: string; minsLeft: number }[],
  boss?: { species: string; name: string; map: string; hp: number; maxHp: number; ends?: number } | null,
) {
  const rows: string[] = [];
  const now = Date.now(), by = blessedBy();
  // The World Boss: "It will show on the left hand side of the screen when a World Boss has appeared"
  // (the original's Game Guide). First, above the rest: it lasts until it is beaten.
  if (boss) rows.push(`<div class="pn-glrow" title="${glEsc(`${boss.hp.toLocaleString("en-US")} / ${boss.maxHp.toLocaleString("en-US")} HP`)}">` +
    `<img src="/pokemon/front/${glEsc(boss.species)}.png" alt=""/><span class="pn-gl-label">World Boss ${glEsc(boss.name)}</span>` +
    `<span class="pn-gl-detail">${glEsc(boss.map)}</span><span class="pn-gl-time">(${glEsc((100 * boss.hp / Math.max(1, boss.maxHp)).toFixed(1))}% HP${boss.ends ? ` · ${Math.max(0, Math.ceil((boss.ends - now) / 60_000))}m left` : ""})</span></div>`);
  for (const b of blessings) {
    const ends = now + b.secsLeft * 1000, left = fmtDur(b.secsLeft);
    const altar = ALTAR_HUD[b.kind as AltarKind];
    if (altar) { rows.push(glRow(altar.icon, altar.label, altar.detail, ends, by[b.kind], left)); continue; }
    rows.push(b.kind === "drop"
      ? glRow("drop-blessing", "Drop Rate Blessing", "+20% Drop Rate", ends, by.drop, left)
      : glRow("world-blessing", "World Blessing", `+${b.stacks * 5}% Exp`, ends, by.world, left));
  }
  for (const e of events.slice().sort((a, b) => b.minsLeft - a.minsLeft)) {
    const ends = now + e.minsLeft * 60_000, left = `${e.minsLeft}m`;
    rows.push(e.kind === "fishcontest"
      ? glRow("fishcontest", "Fishing Contest", e.map, ends, undefined, left)
      : e.kind === "goldrush"
      ? glRow("goldrush", "Gold Rush", e.map, ends, undefined, left)
      : glRow("swarm", "Swarm", e.map, ends, undefined, left));
  }
  if (!rows.length) { _glHud?.remove(); _glHud = null; return; }
  if (!_glHud) { _glHud = document.createElement("div"); _glHud.className = "pn-global-hud"; document.body.appendChild(_glHud); }
  _glHud.innerHTML = rows.join("");
}

// --- Instant hover tooltip for any [data-tip] element (styled, no native delay) ---
let _tipEl: HTMLElement | null = null;
function tipEl(): HTMLElement {
  if (!_tipEl) { _tipEl = document.createElement("div"); _tipEl.className = "pn-tip"; document.body.appendChild(_tipEl); }
  return _tipEl;
}
function hideTip() { _tipEl?.classList.remove("show"); }
document.addEventListener("pointerdown", hideTip); // dismiss on any click (close/release/etc)
/** `data-tip="..."` attribute for a HELD item (empty string for non-held items), so a hover
 *  in the bag/shops explains what the item does. Reused by every item list. */
export function heldTipAttr(name: string): string {
  const t = heldItemTip(name);
  return t ? ` data-tip="${t.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"` : "";
}
/** Wire every [data-tip] inside `scope` to show a floating tooltip near the cursor. */
export function attachTips(scope: HTMLElement) {
  scope.querySelectorAll<HTMLElement>("[data-tip]").forEach((el) => {
    const text = el.getAttribute("data-tip") || "";
    if (!text) return;
    el.addEventListener("mouseenter", () => { const t = tipEl(); t.textContent = text; t.classList.add("show"); });
    el.addEventListener("mousemove", (e) => {
      const t = tipEl(), pad = 14;
      let x = e.clientX + pad, y = e.clientY + pad;
      const r = t.getBoundingClientRect();
      if (x + r.width > window.innerWidth - 4) x = e.clientX - r.width - pad;
      if (y + r.height > window.innerHeight - 4) y = e.clientY - r.height - pad;
      t.style.left = `${Math.max(4, x)}px`; t.style.top = `${Math.max(4, y)}px`;
    });
    el.addEventListener("mouseleave", hideTip);
  });
  scope.addEventListener("mouseleave", hideTip); // safety: leaving the popup hides it
}

/** `owner`: whose Pokémon this is, for an admin's Edit button (your own when omitted and not view-only).
 *  `overDev`: draw it above the Dev Panel. */
export function showSummary(p: OwnedPokemon, opts: { topmost?: boolean; viewOnly?: boolean; owner?: string; overDev?: boolean } = {}) {
  sumViewOnly = !!opts.viewOnly;
  // Admins only (the server checks again): edit IVs / EVs / nature / ability (moneditor.ts).
  const editOwner = isAdmin() && p.uid ? (opts.owner ?? (opts.viewOnly ? undefined : player.name)) : undefined;
  const sp = species(p.species);
  const bs = (sp?.baseStats ?? { hp: 45, atk: 45, def: 45, spa: 45, spd: 45, spe: 45 }) as Record<string, number>;
  const ab = (sp as any)?.abilities || {};
  const eff = effectiveAbility(p) ?? "—"; // this Pokémon's actual ability
  const effTip = esc(abilityDesc(eff));
  const ivs = (p.ivs ?? { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }) as Record<string, number>;
  const evs = (p.evs ?? { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }) as Record<string, number>;
  const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
  const cur = expForLevel(p.level), nxt = expForLevel(p.level + 1);
  const inLvl = Math.max(0, p.exp - cur), span = Math.max(1, nxt - cur);
  const expPct = p.level >= 100 ? 100 : Math.max(0, Math.min(100, inLvl / span * 100));
  // right-aligned value row; stats also show (IV) yellow and (EV) green
  const val = (top: number, text: string, k?: string) =>
    `<div class="pn-sum-val" style="top:${top}%"><span class="v">${text}</span>${k ? ` <span class="iv">(${ivs[k]})</span> <span class="ev">(${evs[k]})</span>` : ""}</div>`;
  // Final stat = base formula × nature (×1.1 raised / ×0.9 lowered), coloured.
  const stat = (top: number, k: string) => {
    const m = natureMult(p.nature, k as StatKey);
    const v = Math.floor(realStat(bs[k], ivs[k], evs[k], p.level, false) * m);
    const cls = m > 1 ? "nat-up" : m < 1 ? "nat-down" : "";
    const arrow = m > 1 ? "▲" : m < 1 ? "▼" : "";
    return val(top, `<span class="${cls}">${v}${arrow}</span>`, k);
  };
  open(`<div class="pn-sumwin${opts.viewOnly ? " view-only" : ""}">
      <div class="pn-sum-title" id="pns-title">Pokemon Summary - Stats</div>
      <div class="pn-sum-close" data-close title="Close"></div>
      <div class="pn-sum-tabs">
        <button class="active" data-tab="0">Stats</button>
        <button data-tab="1">Moves</button>
        <button data-tab="2">Move Bank</button>
      </div>
      <img class="pn-sum-sprite" src="${frontUrl(p.species, p.shiny, p.form)}"/>
      <div class="pn-sum-name">Lv ${p.level} ${sTag(p.shiny)}${esc(p.name)}${statusBadge(p.status)}</div>
      <div class="pn-sum-bar hp" style="width:${(43.0 * hpPct / 100).toFixed(2)}%"></div>
      <div class="pn-sum-bar xp" style="width:${(43.0 * expPct / 100).toFixed(2)}%"></div>
      <img class="pn-sum-itemslot" src="/ui/slot.png" title="${p.heldItem ? `Holding ${esc(p.heldItem)} — click to take it off` : "No held item"}"/>
      ${p.heldItem ? `<span class="pn-sum-itemicon">${iconHtml(p.heldItem, "pn-iv-icon")}</span>` : ""}
      <div class="pn-sum-itemname">${esc(p.heldItem ?? "None")}</div>
      ${opts.viewOnly ? "" : `<div class="pn-sum-release" title="Release Pokémon"></div>`}
      ${editOwner ? `<button class="pn-sum-edit" title="Admin: edit IVs, EVs, nature and ability">✎ Edit</button>` : ""}
      ${val(16.1, `${sp?.num ?? 0}`)}
      ${val(22.0, (sp?.types ?? []).join(" / "))}
      ${val(27.8, esc(p.nature ?? "—"))}
      ${val(33.8, `${p.happiness ?? 70}`)}
      ${val(39.6, effTip ? `<span class="pn-ability" data-tip="${effTip}">${esc(eff)}</span>` : esc(eff))}
      ${val(45.5, esc(p.catcher ?? player.name))}
      ${val(52.6, `${p.hp}/${p.maxHp}`, "hp")}
      ${val(58.5, `${inLvl}/${span}`)}
      ${stat(64.4, "atk")}${stat(70.3, "def")}${stat(76.2, "spa")}${stat(82.0, "spd")}${stat(87.9, "spe")}
    </div>`, { onBgClick: true, topmost: opts.topmost, overDev: opts.overDev });

  const win = root!.querySelector<HTMLElement>(".pn-sumwin")!;
  win.querySelector<HTMLElement>(".pn-sum-edit")?.addEventListener("click", () => { if (editOwner) editMon(editOwner, p); });
  attachTips(win); // instant ability-description tooltip (and any future [data-tip])
  win.querySelector<HTMLElement>(".pn-sum-release")?.addEventListener("click", () => confirmRelease(p));
  // Click the held-item slot/name to take the item back into the bag.
  const takeHeld = () => {
    if (!p.heldItem) return;
    addItem(p.heldItem, 1);
    showToast(`${p.name} is no longer holding ${p.heldItem}.`);
    p.heldItem = undefined;
    sendIntent({ kind: "item:take-held", uid: p.uid }); // 3f shadow mirror
    scheduleSaveLite();
    refreshInventory();
    showSummary(p, opts); // keep it above the PC if that is where it came from
  };
  const slotEl = win.querySelector<HTMLElement>(".pn-sum-itemslot")!;
  const nameEl = win.querySelector<HTMLElement>(".pn-sum-itemname")!;
  if (!opts.viewOnly) { slotEl.addEventListener("click", takeHeld); nameEl.addEventListener("click", takeHeld); }
  // Drag a HELD item from the inventory onto the slot/name to equip it here.
  const onDrop = (e: DragEvent) => {
    e.preventDefault(); slotEl.classList.remove("drop");
    const name = e.dataTransfer?.getData("text/pp-item");
    if (!name) return;
    const d = itemDef(name);
    if (!d?.held) return showToast(`${name} can't be held.`);
    if (p.heldItem === name) return showToast(`${p.name} is already holding ${name}.`);
    if (!useItem(name)) return showToast(`You have no ${name}.`);
    if (p.heldItem) addItem(p.heldItem, 1); // swap the old held item back to the bag
    p.heldItem = name;
    sendIntent({ kind: "item:give-held", uid: p.uid, item: name }); // 3f shadow mirror
    scheduleSaveLite();
    showToast(`${p.name} is now holding ${name}.`);
    refreshInventory();
    showSummary(p, opts); // re-render with the new held item shown, same layer
  };
  for (const el of opts.viewOnly ? [] : [slotEl, nameEl]) {
    el.addEventListener("dragover", (e) => { e.preventDefault(); slotEl.classList.add("drop"); });
    el.addEventListener("dragleave", () => slotEl.classList.remove("drop"));
    el.addEventListener("drop", onDrop);
  }
  const titleEl = win.querySelector<HTMLElement>("#pns-title")!;
  const statVals = win.querySelectorAll<HTMLElement>(".pn-sum-val");

  const switchTab = (tab: number) => {
    win.querySelectorAll<HTMLElement>(".pn-sum-tabs button").forEach((b, i) =>
      b.classList.toggle("active", i === tab));
    root!.querySelector(".pn-sum-overlay")?.remove();
    statVals.forEach(v => (v.style.display = tab === 0 ? "" : "none"));
    if (tab === 0) {
      titleEl.textContent = "Pokemon Summary - Stats";
    } else {
      titleEl.textContent = "";
      renderSumOverlay(p, tab as 1 | 2, () => switchTab(0));
    }
  };

  win.querySelectorAll<HTMLElement>(".pn-sum-tabs button").forEach((b, i) =>
    b.addEventListener("click", () => switchTab(i)));
}

// --- pokedex -----------------------------------------------------------

export function togglePokedex() {
  if (root) return close();
  const list = dexList();
  const seen = player.seen, caught = player.caught;
  const ownedCount = new Set([...player.party, ...player.storage].map((p) => p.species.toLowerCase())).size;

  const rowHtml = ({ key, sp }: { key: string; sp: any }) => {
    const isCaught = caught.has(key), isSeen = seen.has(key) || isCaught;
    return `<div class="pn-dex2-row" data-key="${key}" data-seen="${isSeen ? 1 : 0}">
      <span class="pn-dex2-rid">${isCaught ? `<img class="pn-dex2-ball" src="/ui/Pokeball.png"/>` : `<span class="pn-dex2-dot"></span>`}<b>${sp.num}</b></span>
      <span class="pn-dex2-rname">
        <img class="pn-dex2-rspr${isSeen ? "" : " sil"}" src="${frontUrl(key)}" onerror="this.style.visibility='hidden'"/>
        <span>${isSeen ? sp.name : "???"}</span>
      </span></div>`;
  };
  const rows = list.map(rowHtml).join("");

  const lbl = (t: string) => `<div class="pn-dex2-lbl">${t}</div>`;
  const cell = (id: string) => `<div class="pn-dex2-cell" id="${id}"></div>`;
  const statRow = (name: string, id: string) =>
    `<div class="pn-dex2-lbl sm">${name}</div><div class="pn-dex2-bar"><i id="bar-${id}"></i></div><div class="pn-dex2-statn" id="stat-${id}"></div>`;

  open(`<div class="pn-dex2">
    <div class="pn-dex2-title"><span>Pokédex</span><button class="pn-dex2-x" data-close>✕</button></div>
    <div class="pn-dex2-body">
      <div class="pn-dex2-left">
        <div class="pn-dex2-sec">Pokédex Data</div>
        <div class="pn-dex2-data">
          <div class="pn-dex2-chip"><span class="lbl">Seen</span><span class="val">${seen.size}</span></div>
          <div class="pn-dex2-chip"><span class="lbl">Caught</span><span class="val">${caught.size}</span></div>
          <div class="pn-dex2-chip"><span class="lbl">Owned</span><span class="val">${ownedCount}</span></div>
        </div>
        <div class="pn-dex2-sec">Pokémon Entries</div>
        <div class="pn-dex2-searchrow">
          <input class="pn-dex2-search" placeholder="Search..."/>
          <label class="pn-dex2-only"><span>Seen/Caught Only</span><input type="checkbox" class="pn-dex2-onlycb"/></label>
        </div>
        <div class="pn-dex2-listhead"><span>Pokémon ID</span><span>Name</span></div>
        <div class="pn-dex2-list">${rows}</div>
      </div>
      <div class="pn-dex2-right">
        <div class="pn-dex2-inforow">
          <div class="pn-dex2-info">
            <div class="pn-dex2-sec">Pokémon Information</div>
            <div class="pn-dex2-infogrid">
              <div class="pn-dex2-icol">
                ${lbl("Name")}${cell("d-name")}
                ${lbl("ID")}${cell("d-id")}
                ${lbl("Category")}${cell("d-cat")}
                ${lbl("Height")}${cell("d-ht")}
                ${lbl("Weight")}${cell("d-wt")}
              </div>
              <div class="pn-dex2-mcol">
                ${lbl("Base Exp")}${cell("d-exp")}
                ${lbl("Type")}${cell("d-type")}
                ${lbl("Abilities")}${cell("d-abil")}
              </div>
              <div class="pn-dex2-scol">
                ${statRow("HP", "hp")}${statRow("ATK", "atk")}${statRow("DEF", "def")}
                ${statRow("SPD", "spe")}${statRow("SPATK", "spa")}${statRow("SPDEF", "spd")}
              </div>
            </div>
          </div>
          <div class="pn-dex2-spritebox"><img class="pn-dex2-cornerball" src="/ui/Pokeball.png"/><img class="pn-dex2-bigspr" id="d-spr"/></div>
        </div>
        <div class="pn-dex2-lower">
          <div class="pn-dex2-lcol">
            <div class="pn-dex2-sec">Description</div><div class="pn-dex2-box" id="d-desc"></div>
            <div class="pn-dex2-sec">Evolution Chain</div><div class="pn-dex2-box sm" id="d-evo"></div>
            <div class="pn-dex2-sec">Locations</div><div class="pn-dex2-box sm" id="d-loc"></div>
          </div>
          <div class="pn-dex2-rcol">
            <div class="pn-dex2-sec">Moves</div>
            <div class="pn-dex2-moves" id="d-moves"></div>
          </div>
        </div>
      </div>
    </div>
  </div>`, { onBgClick: true });

  const r = root!;
  const $ = (s: string) => r.querySelector<HTMLElement>(s)!;
  const listEl = $(".pn-dex2-list");
  const search = r.querySelector<HTMLInputElement>(".pn-dex2-search")!;
  const onlyCb = r.querySelector<HTMLInputElement>(".pn-dex2-onlycb")!;
  const setText = (id: string, t: string) => { const e = r.querySelector<HTMLElement>("#" + id); if (e) e.textContent = t; };

  const select = (key: string) => {
    const sp: any = species(key);
    if (!sp) return;
    const isSeen = seen.has(key) || caught.has(key);
    const spr = $("#d-spr") as HTMLImageElement;
    spr.src = frontUrl(key);
    spr.className = "pn-dex2-bigspr" + (isSeen ? "" : " sil");
    setText("d-name", isSeen ? sp.name : "???");
    setText("d-id", String(sp.num));
    setText("d-cat", ""); // Category left blank intentionally
    setText("d-exp", ""); // Base Exp left blank intentionally
    setText("d-ht", isSeen ? `${sp.heightm ?? "?"}m` : "???");
    setText("d-wt", isSeen ? `${sp.weightkg ?? "?"}kg` : "???");
    setText("d-type", isSeen ? sp.types.join(" / ") : "???");
    const ab = sp.abilities || {};
    const abText = [ab["0"], ab["1"]].filter(Boolean).join(", ");
    setText("d-abil", isSeen ? abText : "???");
    const bs = sp.baseStats;
    const stats: [string, number][] = [["hp", bs.hp], ["atk", bs.atk], ["def", bs.def], ["spe", bs.spe], ["spa", bs.spa], ["spd", bs.spd]];
    for (const [k, v] of stats) {
      const bar = r.querySelector<HTMLElement>("#bar-" + k);
      if (bar) bar.style.width = isSeen ? `${Math.min(100, (v / 180) * 100)}%` : "0%";
      setText("stat-" + k, isSeen ? String(v) : "?");
    }
    setText("d-desc", isSeen ? (dexDescription(key) || "No data.") : "This Pokémon has not been seen yet.");
    // Evolution chain
    const evoEl = $("#d-evo");
    const chain = evoChain(key);
    if (!isSeen) evoEl.innerHTML = `<span class="pn-dex2-na">Data not yet available</span>`;
    else if (chain.length <= 1) evoEl.innerHTML = `<span class="pn-dex2-na">This Pokémon does not evolve.</span>`;
    else evoEl.innerHTML = `<div class="pn-dex2-evorow">` + chain.map((ck, i) => {
      const csp: any = species(ck);
      return `${i ? `<span class="pn-dex2-arrow">▶</span>` : ""}<div class="pn-dex2-evo"><img src="${frontUrl(ck)}" onerror="this.style.visibility='hidden'"/><span>${csp?.name ?? ck}</span></div>`;
    }).join("") + `</div>`;
    // Locations — not present in the recovered game files
    $("#d-loc").innerHTML = `<span class="pn-dex2-na">Data not yet available</span>`;
    // Moves
    const movesEl = $("#d-moves");
    const mv = isSeen ? dexMoves(key) : [];
    movesEl.innerHTML = mv.length
      ? mv.map(([lv, nm]) => `<div class="pn-dex2-move"><span class="mn">${nm}</span><span class="ml">Level ${lv}</span></div>`).join("")
      : `<span class="pn-dex2-na">${isSeen ? "No level-up moves." : "Data not yet available"}</span>`;
  };

  listEl.querySelectorAll<HTMLElement>("[data-key]").forEach((el) =>
    (el.onclick = () => {
      listEl.querySelectorAll(".sel").forEach((s) => s.classList.remove("sel"));
      el.classList.add("sel");
      select(el.dataset.key!);
    }));

  const applyFilter = () => {
    const q = search.value.toLowerCase();
    const only = onlyCb.checked;
    listEl.querySelectorAll<HTMLElement>("[data-key]").forEach((el) => {
      const isSeen = el.dataset.seen === "1";
      const matchesText = !q || el.textContent!.toLowerCase().includes(q);
      el.style.display = matchesText && (!only || isSeen) ? "" : "none";
    });
  };
  search.oninput = applyFilter;
  onlyCb.onchange = applyFilter;

  // preselect first seen/caught (or first overall)
  const first = list.find((e) => caught.has(e.key) || seen.has(e.key)) ?? list[0];
  if (first) {
    select(first.key);
    listEl.querySelector(`[data-key="${first.key}"]`)?.classList.add("sel");
  }
}

// --- ₽ Poké Marts (faithfully restored from the original shops.json) ----------
// Titles shown for each pokedollar shop id.
const SHOP_TITLES: Record<string, string> = {
  pokemart: "Poké Mart", vermilionPokemart: "Poké Mart",
  celadonF2: "Celadon Dept. — 2F", celadonF3: "Celadon Dept. — 3F", celadonF4: "Celadon Dept. — 4F",
};

// The ₽ character, not the icon: Icon_Pokedollar.png is a mid-grey (#939393) glyph and these
// panels are a light #cfccc6, so it was all but invisible. A character inherits the text colour,
// so it is always legible wherever it is used.
const PDOLLAR = `<span class="pn-pd">₽</span>`;
const PDOLLAR_TXT = "₽"; // plain text — for attributes (placeholder/title) where HTML can't go

/** Open a ₽ shop by its shops.json id (defaults to the standard Poké Mart). Faithful to the
 *  original popup (red header, grey item cards, red price buttons, money footer). Clicking a
 *  price asks to confirm; the server validates every purchase; a chat line confirms the buy. */
/** Under a TM no Pokémon can learn (shared tmUnlearnable): the original's warning. */
const deadTmNote = (name: string): string => (tmUnlearnable(name) ? `<small style="display:block;color:#ff8a7a;font-weight:400">No Pokémon can learn this TM (Gen 7 learnsets).</small>` : "");
/** A titled message with a column of choices under it (the Pokémart Vendor's "Vendor Items" /
 *  "Global Marketplace"). Clicking outside, or Escape, just closes it. */
export function choiceDialog(title: string, text: string, options: { label: string; run: () => void }[]) {
  document.querySelector(".pn-choice")?.remove();
  const ov = document.createElement("div");
  ov.className = "pn-picker pn-choice";
  ov.innerHTML = `<div class="pn-choice-box"><div class="pn-choice-msg"><div class="pn-choice-title">${esc(title)}</div><div class="pn-choice-text">${esc(text)}</div></div>
    ${options.map((o, i) => `<button class="pn-choice-opt" data-opt="${i}">${esc(o.label)}</button>`).join("")}</div>`;
  document.body.appendChild(ov);
  const done = () => { ov.remove(); window.removeEventListener("keydown", onKey, true); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); done(); }
    const n = Number(e.key);
    if (n >= 1 && n <= options.length) { e.stopPropagation(); e.preventDefault(); done(); options[n - 1].run(); }
  };
  window.addEventListener("keydown", onKey, true);
  ov.onclick = (e) => { if (e.target === ov) done(); };
  ov.querySelectorAll<HTMLElement>("[data-opt]").forEach((b) => (b.onclick = () => { done(); options[Number(b.dataset.opt)].run(); }));
}

/** Talking to a Pokémart clerk (or its counter): what the original's Pokemart Vendor asks. */
export function showMartVendor(shopId = "pokemart") {
  choiceDialog("Pokémart Vendor", "Welcome to our Pokémart, how may I help you?", [
    { label: "Vendor Items", run: () => showShop(shopId) },
    { label: "Global Marketplace", run: () => openMarket() },
  ]);
}

/** "How many?" for a shop purchase: − / + / Max, the total, Buy. At most 99, and what the money covers.
 *  `pay` is for a shop that takes something other than ₽: what you hold of it, and its icon. */
function buyQtyDialog(name: string, cost: number, onBuy: (qty: number) => void, pay?: { have: number; icon: string }) {
  const coin = pay ? pay.icon : PDOLLAR;
  const max = Math.max(1, Math.min(99, Math.floor((pay ? pay.have : player.money) / cost)));
  const ov = document.createElement("div");
  ov.className = "pn-picker pn-buyqty";
  ov.innerHTML = `<div class="pn-picker-box"><div class="pn-picker-title">Buy ${name}</div>
      <div class="pn-byq-item">${iconHtml(name, "pn-mart2-icon")}<span>${coin}${cost.toLocaleString()} each</span></div>
      <div class="pn-byq-qty"><button data-d="-10">−10</button><button data-d="-1">−</button><input type="text" inputmode="numeric" maxlength="2" value="1"/><button data-d="1">+</button><button data-d="10">+10</button><button data-max>Max</button></div>
      <div class="pn-byq-total"><span>Total</span><b></b></div>
      <div class="pn-confirm-row"><button class="pn-cbtn yes" data-yes>Buy</button><button class="pn-cbtn" data-no>Cancel</button></div></div>`;
  document.body.appendChild(ov);
  const input = ov.querySelector("input")!, total = ov.querySelector<HTMLElement>(".pn-byq-total b")!;
  const qty = () => Math.max(1, Math.min(max, Math.floor(Number(input.value.replace(/[^\d]/g, ""))) || 1));
  const show = (n: number) => { input.value = String(Math.max(1, Math.min(max, n))); total.innerHTML = `${coin}${(cost * qty()).toLocaleString()}`; };
  const done = () => { ov.remove(); window.removeEventListener("keydown", onKey, true); };
  const buy = () => { const n = qty(); done(); onBuy(n); };
  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") done(); else if (e.key === "Enter") buy();
    else if (e.key === "ArrowUp") show(qty() + 1); else if (e.key === "ArrowDown") show(qty() - 1);
  };
  window.addEventListener("keydown", onKey, true);
  input.oninput = () => { total.innerHTML = `${coin}${(cost * qty()).toLocaleString()}`; };
  input.onblur = () => show(qty());
  ov.querySelectorAll<HTMLElement>("[data-d]").forEach((b) => (b.onclick = () => show(qty() + Number(b.dataset.d))));
  ov.querySelector<HTMLElement>("[data-max]")!.onclick = () => show(max);
  ov.querySelector<HTMLElement>("[data-yes]")!.onclick = buy;
  ov.querySelector<HTMLElement>("[data-no]")!.onclick = done;
  ov.onclick = (e) => { if (e.target === ov) done(); };
  show(1); input.focus(); input.select();
}

export function showShop(shopId = "pokemart") {
  const shop = getShop(shopId);
  const title = SHOP_TITLES[shopId] ?? "Poké Mart";
  if (!shop || !shop.items.length) return showToast("This shop is closed.", 1100);
  const rows = shop.items.map((it, i) => `
    <div class="pn-mart2-row"${heldTipAttr(it.name)}>
      <div class="pn-mart2-slot">${iconHtml(it.name, "pn-mart2-icon")}</div>
      <div class="pn-mart2-name">${it.name}${deadTmNote(it.name)}</div>
      <button class="pn-mart2-price" data-buy="${i}">${PDOLLAR}${it.cost.toLocaleString()}</button>
    </div>`).join("");
  open(`<div class="pn-mart2">
      <div class="pn-mart2-title"><span>${title}</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-mart2-list pn-scroll">${rows}</div>
      <div class="pn-mart2-foot"><span class="pn-mart2-moneypill">${PDOLLAR}Money</span><span class="pn-mart2-money">${player.money.toLocaleString()}</span></div>
    </div>`, { onBgClick: true });
  attachTips(root!); // held-item description tooltips
  const moneyEl = root!.querySelector(".pn-mart2-money") as HTMLElement;
  // Keep the money total + which buttons are affordable in sync WITHOUT re-opening the
  // window (so the scroll position is preserved after each purchase).
  const refresh = () => {
    moneyEl.textContent = player.money.toLocaleString();
    root!.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((b) => {
      b.disabled = player.money < shop.items[Number(b.dataset.buy)].cost;
    });
  };
  root!.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((b) => {
    b.onclick = () => {
      const it = shop.items[Number(b.dataset.buy)];
      if (player.money < it.cost) return showToast("Not enough money!", 1100);
      buyQtyDialog(it.name, it.cost, async (qty) => {
        const got = await buyItem(it.name, it.cost, qty);
        const what = qty > 1 ? `${qty}× ${it.name}` : it.name, paid = `₽${(it.cost * qty).toLocaleString()}`;
        if (got && got !== it.name) systemNote(`Lucky! You bought ${what} and one rolled SHINY! You received ${got}!`, "gold");
        else if (got) systemNote(`You bought ${what} for ${paid}!`);
        else showToast("Not enough money!", 1100);
        refresh(); // server's authoritative balance is now in player.money
      });
    };
  });
  refresh();
}

// --- Token shops (Elite Shop, Shiny Merchant) --------------------------------
// Shops paid for with a CURRENCY BAG ITEM instead of ₽. Unlike a mart they can stock
// Pokémon and mounts, so every purchase goes through the shared buyFromTokenShop (see
// shopbuy.ts) rather than buyItem — that's the one path where shiny rolls happen.
// Spending is client-side, like Casino Tokens (see the anti-cheat cutover).
const TOKEN_SHOP_TITLES: Record<string, string> = {
  eliteShop: "Elite Shop", shinyMerchantShop: "Shiny Merchant",
  ppShop: "Philanthropist Point Exchange", battleTowerPrizeShop: "Battle Tower Prizes",
  clanWarsShop: "Clan War Prizes", pvpPrizeShop: "PvP Prizes",
  witchShop: "The Witch's Exchange", christmasShop: "Santa's Christmas Shop",
  summerShop: "The Summer Sailor's Shop", anniversaryShop: "Treat Exchanger",
};
// The source phrase in a global shiny/legendary announcement ("... from the Elite Shop!").
const TOKEN_SHOP_FROM: Record<string, string> = {
  eliteShop: "the Elite Shop", shinyMerchantShop: "the Shiny Merchant",
  ppShop: "the Philanthropist Point Exchange",
  witchShop: "the Witch's Exchange", christmasShop: "Santa's Christmas Shop",
  summerShop: "the Summer Sailor", anniversaryShop: "the Treat Exchanger",
};

/** Open a token shop by its shops.json id. Reads the shop's own currency, so it serves any
 *  of them. Priciest first, like the Prize Corner. Purchases confirm, debit the token bag
 *  item, then deliver through buyFromTokenShop. */
export function showTokenShop(shopId: string) {
  const shop = getShop(shopId);
  // Most token shops spend a BAG ITEM (Elite Token, Casino Token…). Philanthropist Points are not
  // an item at all — in the original's currency table they are flagged the same as $ and Credits:
  // an account BALANCE. So the shop reads and debits `player.pp` instead of the bag, and that is
  // the only difference between it and any other token shop.
  const balance = shop?.currency === "pp";
  const coin = CURRENCY_ITEM[shop?.currency ?? ""];
  if (!shop || !shop.items.length || (!coin && !balance)) return showToast("This shop is closed.", 1100);
  const title = TOKEN_SHOP_TITLES[shopId] ?? "Shop";
  const from = TOKEN_SHOP_FROM[shopId] ?? `the ${title}`;
  const items = [...shop.items].sort((a, b) => b.cost - a.cost);
  const bal = () => (balance ? (player.pp || 0) : (player.bag[coin] ?? 0));
  const tok = balance ? `<span class="pn-mart2-pd">PP</span>` : iconHtml(coin, "pn-mart2-pd");
  // What the currency is CALLED. A balance currency has no bag item, so `coin` is undefined and
  // would print as the literal string "undefined" in the footer and in "Not enough undefineds!".
  const coinName = balance ? "Philanthropist Point" : coin;
  // A Pokémon row shows its front sprite; everything else uses its item icon.
  const iconFor = (it: { name: string; type: string }) =>
    it.type === "pokemon"
      ? `<img class="pn-mart2-mon pn-iconimg" src="/pokemon/front/${speciesKey(it.name)}.png"/>`
      : iconHtml(it.name, "pn-iv-icon");
  const rows = items.map((it, i) => `
    <div class="pn-mart2-row"${heldTipAttr(it.name)}>
      <div class="pn-mart2-slot">${iconFor(it)}</div>
      <div class="pn-mart2-name">${it.name}${it.type === "pokemon" ? ` <small class="pn-mart2-tag">Pokémon</small>` : ""}${deadTmNote(it.name)}</div>
      <button class="pn-mart2-price" data-buy="${i}">${tok}${it.cost.toLocaleString()}</button>
    </div>`).join("");
  open(`<div class="pn-mart2">
      <div class="pn-mart2-title"><span>${title}</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-mart2-list pn-scroll">${rows}</div>
      <div class="pn-mart2-foot"><span class="pn-mart2-moneypill">${tok}${coinName}</span><span class="pn-mart2-money">${bal().toLocaleString()}</span></div>
    </div>`, { onBgClick: true });
  attachTips(root!);
  const balEl = root!.querySelector(".pn-mart2-money") as HTMLElement;
  // Keep the balance + which buttons are affordable in sync WITHOUT re-opening the window,
  // so the scroll position survives a purchase.
  const refresh = () => {
    balEl.textContent = bal().toLocaleString();
    root!.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((b) => {
      b.disabled = bal() < items[Number(b.dataset.buy)].cost;
    });
  };
  root!.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((b) => {
    b.onclick = () => {
      const it = items[Number(b.dataset.buy)];
      if (bal() < it.cost) return showToast(`Not enough ${coinName}s!`, 1100);
      // A Pokémon is one at a time (each is its own roll and its own announcement); items ask how many.
      if (it.type === "pokemon") return confirmDialog(`Trade ${it.cost.toLocaleString()} ${coinName}s for ${it.name}?`, async () => {
        if (bal() < it.cost) return; // re-check in case the balance moved
        const error = await buyFromTokenShop(shopId, it, from);
        if (error) showToast(error, 1400);
        refresh();
      });
      buyQtyDialog(it.name, it.cost, async (qty) => {
        if (bal() < it.cost * qty) return showToast(`Not enough ${coinName}s!`, 1100);
        const error = await buyFromTokenShop(shopId, it, from, qty);
        if (error) showToast(error, 1400);
        refresh();
      }, { have: bal(), icon: tok });
    };
  });
  refresh();
}

// --- Ferry service (Sailor NPCs) ---------------------------------------------
/** The destination list for a "Sailor (Ferry Service)" NPC: every port this one can sail to,
 *  grouped by region. Picking one confirms, then hands the port back to WorldScene to warp.
 *  See ferry.ts for the lines, and why they matter (they're the only link to Sinnoh/Unova). */
/** The Altars of PokePlay (they stand in Vermilion City). Donate ₽ into a shared pot; fill it
 *  and the WHOLE SERVER gets
 *  double of something for an hour. You keep Philanthropist Points for having paid for it — the
 *  PP Shop's only currency. The server owns the money, the pot and the points; this only asks. */
export function showAltar(onDonate: (kind: AltarKind, amount: number) => void) {
  const draw = () => {
    const now = Date.now();
    const rows = ALTAR_KINDS.map((k) => {
      const a = altars()[k], info = ALTAR_INFO[k];
      const pct = Math.min(100, (a.amount / ALTAR_GOAL) * 100);
      const live = a.until > now;
      const mins = live ? Math.ceil((a.until - now) / 60000) : 0;
      const left = altarRemaining(a);
      return `
      <div class="pn-altar-row">
        <div class="pn-altar-head">
          <b>${info.title}</b>
          ${live ? `<span class="pn-altar-live">${info.active} — ${mins} min left</span>` : ""}
        </div>
        <div class="pn-altar-blurb">${info.blurb}</div>
        <div class="pn-altar-bar"><div class="pn-altar-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <div class="pn-altar-foot">
          <span>${PDOLLAR}${a.amount.toLocaleString()} / ${PDOLLAR}${ALTAR_GOAL.toLocaleString()}</span>
          <span class="pn-altar-need">${left > 0 ? `${PDOLLAR}${left.toLocaleString()} to go` : "FULL"}</span>
        </div>
        <div class="pn-altar-give">
          <input type="number" min="1" step="1000" max="${left}" placeholder="${left > 0 ? `Up to ${PDOLLAR_TXT}${left.toLocaleString()}` : "Full"}" data-amt="${k}" ${left > 0 ? "" : "disabled"}/>
          <button class="pn-mart2-price" data-give="${k}" ${left > 0 ? "" : "disabled"}>Donate</button>
        </div>
      </div>`;
    }).join("");
    open(`<div class="pn-mart2 pn-altar">
        <div class="pn-mart2-title"><span>The Altars of PokePlay</span><button class="pn-mart2-close" data-close title="Close"></button></div>
        <div class="pn-mart2-list pn-scroll">${rows}</div>
        <div class="pn-mart2-foot">
          <span class="pn-mart2-moneypill">${PDOLLAR}Money</span><span class="pn-mart2-money">${player.money.toLocaleString()}</span>
          <span class="pn-mart2-moneypill" style="margin-left:10px">PP</span><span class="pn-mart2-money">${(player.pp || 0).toLocaleString()}</span>
        </div>
      </div>`, { onBgClick: true });
    root!.querySelectorAll<HTMLButtonElement>("[data-give]").forEach((b) => {
      b.onclick = () => {
        const kind = b.dataset.give as AltarKind;
        const input = root!.querySelector<HTMLInputElement>(`[data-amt="${kind}"]`);
        const amount = Math.floor(Number(input?.value ?? 0));
        const left = altarRemaining(altars()[kind]);
        if (!(amount > 0)) return showToast("Enter an amount to donate.", 1400);
        // An altar takes exactly what it still needs and not a coin more — overpaying would
        // simply burn the difference. (The server caps it too; this is so a player is told why,
        // rather than quietly being charged less than they typed.)
        if (amount > left) return showToast(`The altar only needs ₽${left.toLocaleString()} more.`, 2000);
        if (amount > player.money) return showToast("You don't have that much.", 1600);
        confirmDialog(`Donate ${PDOLLAR}${amount.toLocaleString()} to the ${ALTAR_INFO[kind].title}? You'll earn ${ppFor(amount).toLocaleString()} Philanthropist Points.`, () => {
          onDonate(kind, amount);       // the server validates, charges and owns the outcome
          closePanels();
        });
      };
    });
  };
  draw();
}

/** The Underground Man's choices. Below ground he lists the surface towns, above ground the
 *  tunnels — never the side you are already on. */
export function showUnderground(fromMap: string, onGo: (s: UndergroundStop) => void) {
  const stops = undergroundDestinations(fromMap);
  if (!stops.length) return showToast("There's nowhere to dig from here.", 1400);
  const below = stops[0].below; // they are all one side or the other
  const rows = stops.map((s, i) => {
    const why = undergroundBlockedReason(s);
    return `
      <div class="pn-mart2-row">
        <div class="pn-mart2-name${why ? " pn-ferry-locked" : ""}">${s.label}</div>
        ${why
          ? `<button class="pn-mart2-price" disabled title="${why}">${why}</button>`
          : `<button class="pn-mart2-price" data-ug="${i}">${below ? "Dig" : "Surface"}</button>`}
      </div>`;
  }).join("");
  open(`<div class="pn-mart2">
      <div class="pn-mart2-title"><span>${below ? "Dig down to…" : "Come up at…"}</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-mart2-list pn-scroll">${rows}</div>
    </div>`, { onBgClick: true });
  root!.querySelectorAll<HTMLButtonElement>("[data-ug]").forEach((b) => {
    b.onclick = () => {
      const s = stops[Number(b.dataset.ug)];
      if (undergroundBlockedReason(s)) return; // re-check: flags may have moved
      closePanels(); onGo(s);
    };
  });
}

/** Cynthia's portal at the top of Spear Pillar: the four worlds beyond it. Worlds you cannot open
 *  yet are shown GREYED with what they want, so a player can see the shape of the endgame instead
 *  of four doors that simply do not exist. */
export function showSpearPillar(onEnter: (w: PillarWorld) => void) {
  const rows = PILLAR_WORLDS.map((w, i) => {
    const why = worldBlockedReason(w);
    return `
      <div class="pn-mart2-row">
        <div class="pn-mart2-name${why ? " pn-ferry-locked" : ""}">${w.label}
          <small style="display:block;opacity:.7;color:#c77dff">${hasWorldKey(w) ? `${w.legend} waits here` : `${w.legend} shows only to the ${w.key}`}</small></div>
        ${why
          ? `<button class="pn-mart2-price" disabled title="${why}">${why}</button>`
          : `<button class="pn-mart2-price" data-world="${i}">Enter</button>`}
      </div>`;
  }).join("");
  open(`<div class="pn-mart2">
      <div class="pn-mart2-title"><span>Spear Pillar</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-mart2-list pn-scroll">${rows}</div>
    </div>`, { onBgClick: true });
  root!.querySelectorAll<HTMLButtonElement>("[data-world]").forEach((b) => {
    b.onclick = () => {
      const w = PILLAR_WORLDS[Number(b.dataset.world)];
      confirmDialog(`Step through into ${w.label}?`, () => {
        if (worldBlockedReason(w)) return; // re-check: the bag may have moved
        closePanels();
        onEnter(w);
      });
    };
  });
}

export function showFerry(fromMap: string, fn: string | undefined, onSail: (port: FerryPort) => void) {
  const ports = ferryPorts(fromMap, fn);
  if (!ports.length) return showToast("No boats are leaving from here.", 1200);
  // Group by region, keeping the timetable's order within each.
  const byRegion = new Map<string, FerryPort[]>();
  for (const p of ports) byRegion.set(p.region, [...(byRegion.get(p.region) ?? []), p]);
  const rows = [...byRegion].map(([region, ps]) => `
    <div class="pn-ferry-region">${region}</div>
    ${ps.map((p) => {
      const why = portBlockedReason(p);
      const fare = ferryFare(p);
      const poor = !why && fare > player.money; // it will let you look, not board
      return `
      <div class="pn-mart2-row">
        <div class="pn-mart2-name${why ? " pn-ferry-locked" : ""}">${portLabel(p)}${portNote(p) ? `<small style="display:block;opacity:.7;color:#c77dff">${portNote(p)}</small>` : ""}</div>
        ${why
          ? `<button class="pn-mart2-price" disabled title="${why}">${why}</button>`
          : `<button class="pn-mart2-price" data-sail="${ports.indexOf(p)}"${poor ? " disabled" : ""}>${fare ? PDOLLAR + fare.toLocaleString() : "Sail"}</button>`}
      </div>`;
    }).join("")}`).join("");
  open(`<div class="pn-mart2">
      <div class="pn-mart2-title"><span>Ferry Service</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-mart2-list pn-scroll">${rows}</div>
      <div class="pn-mart2-foot"><span class="pn-mart2-moneypill">${PDOLLAR}Money</span><span class="pn-mart2-money">${player.money.toLocaleString()}</span></div>
    </div>`, { onBgClick: true });
  root!.querySelectorAll<HTMLButtonElement>("[data-sail]").forEach((b) => {
    b.onclick = () => {
      const port = ports[Number(b.dataset.sail)];
      const fare = ferryFare(port);
      if (fare > player.money) return showToast("Not enough money for the fare!", 1400);
      const ask = fare ? `Sail to ${portLabel(port)} for ₽${fare.toLocaleString()}?` : `Sail to ${portLabel(port)}?`;
      confirmDialog(ask, () => {
        if (fare > player.money) return; // re-check: the balance may have moved
        if (fare) {
          spendMoney(fare); // the server validates the balance and pushes back the real total
          player.money -= fare;
          systemNote(`You paid ₽${fare.toLocaleString()} for the passage.`);
        }
        closePanels();
        onSail(port);
      });
    };
  });
}

/** The Event Sailor at his MAINLAND berth (the Vermilion Pokecenter): the seasonal isles he sails
 *  to. Out-of-season isles are listed GREYED with the season they want — a player in July should be
 *  able to see that there is an Easter out there, not have it simply be absent. */
export function showEventIsles(onSail: (isle: EventIsle) => void) {
  // Only the running event's isles are listed (owner, 2026-12-09); `i` stays the EVENT_ISLES index.
  const rows = EVENT_ISLES.map((isle, i) => ({ isle: landingOf(isle), i })).filter(({ isle }) => !isleBlockedReason(isle)).map(({ isle, i }) => {
    const why = isleBlockedReason(isle);
    const poor = !why && isle.fare > player.money; // he'll let you look, not board
    return `
      <div class="pn-mart2-row">
        <div class="pn-mart2-name${why ? " pn-ferry-locked" : ""}">${isle.label}
          <small style="display:block;opacity:.7">${SEASON_LABEL[isle.season]}</small></div>
        ${why
          ? `<button class="pn-mart2-price" disabled title="${why}">${why}</button>`
          : `<button class="pn-mart2-price" data-isle="${i}"${poor ? " disabled" : ""}>${isle.fare ? `${PDOLLAR}${isle.fare.toLocaleString()}` : "Go"}</button>`}
      </div>`;
  }).join("");
  open(`<div class="pn-mart2">
      <div class="pn-mart2-title"><span>Seasonal Isles</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-mart2-list pn-scroll">${rows || `<div class="pn-mart2-row"><div class="pn-mart2-name">No boats are sailing right now.<small style="display:block;opacity:.7">The isles open while an event is running.</small></div></div>`}</div>
      <div class="pn-mart2-foot"><span class="pn-mart2-moneypill">${PDOLLAR}Money</span><span class="pn-mart2-money">${player.money.toLocaleString()}</span></div>
    </div>`, { onBgClick: true });
  root!.querySelectorAll<HTMLButtonElement>("[data-isle]").forEach((b) => {
    b.onclick = () => {
      const isle = landingOf(EVENT_ISLES[Number(b.dataset.isle)]);
      if (!isle.fare) { closePanels(); return onSail(isle); } // free, like the original
      if (isle.fare > player.money) return showToast("Not enough money for the fare!", 1400);
      confirmDialog(`Sail to ${isle.label} for ₽${isle.fare.toLocaleString()}?`, () => {
        if (isleBlockedReason(isle) || isle.fare > player.money) return; // re-check: things may have moved
        spendMoney(isle.fare); // the server validates the balance and pushes back the real total
        player.money -= isle.fare;
        systemNote(`You paid ₽${isle.fare.toLocaleString()} for the passage.`);
        closePanels();
        onSail(isle);
      });
    };
  });
}

/** The Event Sailor on a seasonal isle: the worlds he can row you out to, and the boat home.
 *  Nothing is locked — the season is the only gate, so if you got here everything is open.
 *  Halloween and Christmas have NO instanced worlds (their sailors are the Witch and the Delibird,
 *  and the archipelago itself is the content), so for them this is purely the boat home.
 *  "Sail home" is free and never refused, in season or out — the isles have no exits either, so a
 *  player who lingered past the season's end has to be able to leave. */
/** `trade` is the Witch's second hat: she is an `npcEventSailor` (so she is the boat home) AND the
 *  ingredient trader her own dialogue describes. When given, her exchange gets a row of its own. */
export function showEventSailor(season: Season, onEnter: (w: EventWorld) => void, onSail: () => void,
                                trade?: { label: string; blurb: string; onTrade: () => void }) {
  const worlds = worldsOfSeason(season);
  const rows = worlds.map((w, i) => `
      <div class="pn-mart2-row">
        <div class="pn-mart2-name">${w.label}
          <small style="display:block;opacity:.7">${w.blurb}${w.legend ? ` <span style="color:#c77dff">${w.legend} ${w.legend.includes(" and ") ? "are" : "is"} said to live here.</span>` : ""}</small></div>
        ${worldDexShort(w.map)
          ? `<button class="pn-mart2-price" disabled title="You have caught ${player.caught.size}">Catch ${worldDexShort(w.map)} species</button>`
          : `<button class="pn-mart2-price" data-world="${i}">Row out</button>`}
      </div>`).join("");
  const tradeRow = trade ? `
        <div class="pn-ferry-region">Exchange</div>
        <div class="pn-mart2-row">
          <div class="pn-mart2-name">${trade.label}<small style="display:block;opacity:.7">${trade.blurb}</small></div>
          <button class="pn-mart2-price" data-trade>Trade</button>
        </div>` : "";
  open(`<div class="pn-mart2">
      <div class="pn-mart2-title"><span>${SEASON_LABEL[season]} Isles</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-mart2-list pn-scroll">
        ${rows}
        ${tradeRow}
        <div class="pn-ferry-region">${worlds.length ? "Set sail" : "The only way back"}</div>
        <div class="pn-mart2-row">
          <div class="pn-mart2-name">Sail home<small style="display:block;opacity:.7">Back to the Vermilion Pokecenter</small></div>
          <button class="pn-mart2-price" data-leave>Sail</button>
        </div>
      </div>
    </div>`, { onBgClick: true });
  const tradeBtn = root!.querySelector<HTMLButtonElement>("[data-trade]");
  if (tradeBtn && trade) tradeBtn.onclick = () => { closePanels(); trade.onTrade(); };
  root!.querySelectorAll<HTMLButtonElement>("[data-world]").forEach((b) => {
    b.onclick = () => {
      const w = worlds[Number(b.dataset.world)];
      confirmDialog(`Row out to ${w.label}?`, () => { closePanels(); onEnter(w); });
    };
  });
  const leave = root!.querySelector<HTMLButtonElement>("[data-leave]");
  if (leave) leave.onclick = () => { closePanels(); onSail(); };
}

/** The Event Sailor INSIDE one of the five instanced worlds. These maps have `exits: []` — he is
 *  the only way out — so this never refuses, not even once the season has ended. */
export function showEventExit(w: EventWorld, onLeave: () => void) {
  const stranded = strandedOutOfSeason(w);
  confirmDialog(
    stranded
      ? `The ${SEASON_LABEL[w.season]} season is over — the last boat is leaving ${w.label}. Go with it?`
      : `Leave ${w.label}?`,
    onLeave,
  );
}

// --- Credit Shop (USD prices, paid in native SOL) -----------------------------
const CREDIT_CATS: [string, string][] = [["default", "Main"], ["deco", "Decorative"], ["mount", "Mount"], ["voucher", "Voucher"]];
// The EVENT tab is not in the list above because it does not always exist: it appears only while
// its event is running, and it is labelled with the event itself ("Easter", not "Event") — the tab
// showing up at all IS the announcement that the seasonal stock is in. Out of season there is no
// tab and no items, for everyone.
const EVENT_CAT = "event";
const usd = (n: number) => "$" + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The Credit Shop — faithful pn-mart2 window with category tabs. Items are priced in USD ($)
 *  and paid in native SOL at the live rate: the wallet sends SOL → treasury, the server verifies
 *  it on-chain, then delivers to the Item Box. Purchases are gated until a treasury is set. */
export function showCreditShop() {
  const first = getShop("creditShop");
  if (!first || !first.items.length) return showToast("The PokePlay Shop is unavailable right now.", 1200);
  let shop: Shop = first;
  const wallet: string = (window as any).PP_WALLET || "";
  // Off on the test servers (testbuild.ts): except the owner's dev server on its $PLAY test route.
  const configured = payConfigured() && (!PAYMENTS_OFF || (DEV_SERVER && !!playCfg.test));
  let tab = (creditCatsSet() ?? CREDIT_CATS)[0]?.[0] ?? "default";
  let packs = false; // showing the Credit packs instead of the shelves
  let sameTab = true; // keep the grid's scroll position on a re-render of the same tab
  let solBal = 0, balanceLoaded = false;
  const creds = (n: number) => `${n.toLocaleString("en-US")} Credits`;
  // $PLAY (shared playtoken.ts): once it has launched, Credits are bought with $PLAY only.
  const withPlay = () => playCfg.on;
  let playUsd = 0, playBal: number | null = null;

  const refreshBalance = async () => {
    if (!configured || !wallet) { balanceLoaded = true; return; }
    if (withPlay()) {
      const r = await playInfo();
      if (r.usd) playUsd = r.usd; // an answer without a price (asked too fast) keeps the last one
      if (r.balance != null) playBal = r.balance;
      balanceLoaded = true;
      if (packs && root?.querySelector(".pn-creditshop [data-pack]")) renderPacks(); // only if the pack list is still what is showing
      return;
    }
    solBal = await getSolBalance(wallet); balanceLoaded = true;
    const el = root?.querySelector("#pn-sol-bal"); if (el) el.textContent = `${solBal.toFixed(3)} SOL`;
  };
  // $PLAY went live, was paused or resumed while the shop is open: the pack list is drawn again, but
  // only if it is what is showing (never opened by itself), and the watch ends with the shop.
  const unwatchPlay = watchPlay(() => {
    if (root?.querySelector(".pn-creditshop [data-pack]")) { renderPacks(); void refreshBalance(); return; }
    if (!root?.querySelector(".pn-cs")) unwatchPlay();
  });

  // Sales paused: closed to players, open to the admin (who tries one purchase before opening them).
  const playHeld = () => playCfg.paused && !isAdmin();
  // Credits are sold in packs (shared credits.ts), paid on-chain. The server checks the payment
  // before it adds them.
  const renderPacks = () => {
    const play = withPlay();
    const rows = CREDIT_PACKS.map((n, i) => `<div class="pn-mart2-row">
        <div class="pn-mart2-name">${creds(n)}</div>
        <button class="pn-mart2-price pn-credit-price" data-pack="${i}"${play && playHeld() ? " disabled" : ""}><span class="pn-credit-amt">${usd(n / CREDITS_PER_USD)}</span></button>
      </div>`).join("");
    const balText = !configured ? "—" : !wallet ? "connect wallet" : !balanceLoaded ? "…" : play ? (playBal == null ? "—" : playUsd > 0 ? `${usd(playBal * playUsd)} <small>${playShort(playBal)} PLAY</small>` : `${playShort(playBal)} PLAY`) : `${solBal.toFixed(3)} SOL`;
    const note = !configured ? (PAYMENTS_OFF ? "<b>Purchases are off</b> on this test server." : "<b>Purchases open soon</b>: buying Credits turns on shortly.")
      : play ? (playHeld() ? "<b>Buying Credits is paused</b> for a moment." : "")
      : "100 Credits = $1.00, paid in SOL at the live rate. Credits are spent in the PokePlay Shop.";
    open(`<div class="pn-mart2 pn-creditshop">
        <div class="pn-mart2-title"><span>Buy Credits</span><button class="pn-mart2-close" data-close title="Close"></button></div>
        ${note ? `<div class="pn-credit-note">${note}</div>` : ""}
        <div class="pn-mart2-list pn-scroll">${rows}</div>
        <div class="pn-mart2-foot"><button class="pn-mart2-price" data-back>Back to the shop</button><div class="pn-cs-bal pn-credit-bal"><span class="pn-cs-pill">${play ? `${playIconHtml(14)} PLAY` : "◎ SOL"}</span><span class="pn-cs-num" id="pn-sol-bal">${balText}</span></div></div>
      </div>`, { onBgClick: true });
    root!.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => { packs = false; render(); };
    root!.querySelectorAll<HTMLButtonElement>("[data-pack]").forEach((b) => (b.onclick = () => buyPack(CREDIT_PACKS[Number(b.dataset.pack)], b)));
  };

  const buyPack = async (n: number, btn: HTMLButtonElement) => {
    if (!configured) return showToast(PAYMENTS_OFF ? "Purchases are off on this test server." : "Purchases open soon: buying Credits isn't live yet.", 2200);
    if (!wallet) return showToast("Connect your wallet to buy Credits.", 2200);
    if (withPlay()) return buyWithPlay(n, btn);
    const cost = n / CREDITS_PER_USD;
    let solText = "";
    try { solText = ` (≈ ${(await usdToSol(cost)).toFixed(4)} SOL)`; } catch { /* rate unavailable → confirm in USD only */ }
    confirmDialog(`Buy ${creds(n)} for ${usd(cost)}${solText}? You'll approve the SOL payment in your wallet.`, async () => {
      btn.disabled = true;
      let paid = false; // has the money left the wallet?
      try {
        systemNote(`Approve the payment for ${creds(n)} in your wallet…`, "gray");
        const sig = await payWithSol(cost);
        paid = true;
        rememberPayment(sig, n); // kept on this device until the server answers for it (credits.ts)
        // The payment is made. The network can take a moment to show it to the server, so ask again
        // a few times before giving up (the same signature is only ever credited once).
        systemNote("Payment sent. Waiting for the network to confirm it…", "gray");
        await new Promise((r) => setTimeout(r, 2500));
        let res = await buyCredits(sig, n);
        for (let tries = 0; !res.ok && /not found|reach the network|one moment|did not answer|offline|SOL price/i.test(res.error ?? "") && tries < 12; tries++) {
          await new Promise((r) => setTimeout(r, 4000));
          res = await buyCredits(sig, n);
        }
        if (res.ok) systemNote(`You bought ${creds(n)}! You now have ${creds(player.credits)}.`, "green");
        else {
          systemNote(`Your payment was sent but the Credits were not added yet: ${res.error ?? "it couldn't be verified"} The game will try again by itself the next time you sign in on this device. If they still don't arrive, keep this payment id and contact support: ${sig}`, "red");
          showToast(res.error || "The payment couldn't be verified.", 3200);
        }
      } catch (e: any) {
        showToast(e?.message || "Payment was cancelled.", 2200);
        // The chat still says "Approve the payment…": close that line off, so it isn't left hanging.
        if (!paid) systemNote(!e?.message || /reject|cancel|denied|declin|closed/i.test(e.message) ? `Payment for ${creds(n)} cancelled. Nothing was charged.` : `The payment for ${creds(n)} was not made: ${e.message}`, "gray");
      }
      await refreshBalance(); btn.disabled = false;
      if (packs) renderPacks();
    });
  };

  // $PLAY: the server builds the payment, this page checks it, the wallet signs, the server sends it
  // and adds the Credits (client playpay.ts). The $PLAY goes to the burn wallet and is burned.
  const buyWithPlay = (n: number, btn: HTMLButtonElement) => {
    if (playHeld()) return showToast("Buying Credits is paused for a moment.", 2200);
    confirmDialog(`Buy ${creds(n)} for ${usd(n / CREDITS_PER_USD)} in $PLAY?`, async () => {
      btn.disabled = true;
      try {
        systemNote(`Approve the $PLAY payment for ${creds(n)} in your wallet…`, "gray");
        const res = await payCreditsWithPlay(n, () => systemNote("Payment approved. Sending it and waiting for the network…", "gray"));
        if (res.cancelled) { showToast("Payment was cancelled.", 2000); systemNote(`Payment for ${creds(n)} cancelled. Nothing was charged.`, "gray"); }
        else if (res.ok) systemNote(`You bought ${creds(n)}! You now have ${creds(player.credits)}. 🔥 Your $PLAY is being burned.`, "green");
        else if (res.pending) systemNote(`Your payment was sent and the network is still confirming it. Your ${creds(n)} will be added by themselves as soon as it does (payment id: ${res.sig}).`, "yellow");
        else { systemNote(res.error || "The payment couldn't be made. Nothing was charged.", "red"); showToast(res.error || "The payment couldn't be made.", 3200); }
      } catch (e: any) { showToast(e?.message || "Payment was cancelled.", 2200); }
      await refreshBalance(); btn.disabled = false;
      if (packs) renderPacks();
    });
  };

  // A limited item sold, or an admin's edit: the shelf is drawn again if it is what is showing.
  const unwatch = watchShops(() => {
    if (!root?.querySelector(".pn-cs-grid")) { if (!root?.querySelector(".pn-cs")) unwatch(); return; }
    if (root.querySelector(".pn-gift-pop")) return; // not under a gift being written
    render();
  });
  const endsIn = (until: number) => {
    const m = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
    return m >= 2880 ? `${Math.floor(m / 1440)} days` : m >= 1440 ? `1 day ${Math.floor((m - 1440) / 60)}h` : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  };
  const render = () => {
    if (packs) return renderPacks();
    shop = getShop("creditShop") ?? shop;
    // Seasonal stock is only on the shelf while its event runs (the Lucky Egg is an Easter item).
    // `activeSeason()` prefers the SERVER's answer (including an admin /season override) over the
    // local calendar, so every player sees the same shelf. The server refuses it out of season too.
    const season = activeSeason();
    // …and a limited-time item only until its end (the server refuses it after, too).
    const inSeason = (it: ShopItem) => (!it.season || it.season === season) && !(it.until != null && it.until <= Date.now());
    const eventItems = shop.items.filter((it) => (it.category || "default") === EVENT_CAT && inSeason(it));
    // The event tab exists only while it has stock. If the season lapses while the shop is OPEN,
    // fall back to Items rather than leaving the player staring at an empty tab.
    // The tabs an admin set in the Credit Shop editor (server creditcfg.ts), or the game's own four.
    const baseCats = creditCatsSet() ?? CREDIT_CATS;
    const cats: [string, string][] = eventItems.length
      ? [...baseCats, [EVENT_CAT, "Event"]]
      : baseCats;
    if (!cats.some(([k]) => k === tab)) tab = cats[0]?.[0] ?? "default";
    const items = tab === EVENT_CAT ? eventItems : shop.items.filter((it) => (it.category || "default") === tab && inSeason(it));
    // A grid of cards, three across: name on top, icon + full description, then the price
    // (buy) and 🎁 (gift) buttons along the bottom of each card.
    const desc = (d?: string) => escAttr(d ?? "").replace(/\n/g, "<br>");
    const limits = (it: ShopItem) => {
      const t = it.until != null ? `<span class="pn-cs-lim time" title="On sale until ${escAttr(new Date(it.until).toLocaleString())}">⏳ ${endsIn(it.until)} left</span>` : "";
      const n = it.left != null ? `<span class="pn-cs-lim${it.left <= 0 ? " out" : ""}">${it.left <= 0 ? "Sold out" : `Only ${it.left.toLocaleString("en-US")} left`}</span>` : "";
      return t || n ? `<div class="pn-cs-lims">${t}${n}</div>` : "";
    };
    const out = (it: ShopItem) => it.left != null && it.left <= 0;
    const cards = items.map((it, i) => `<div class="pn-cs-card${out(it) ? " pn-cs-out" : ""}"${heldTipAttr(it.name)}>
        <div class="pn-cs-name" title="${escAttr(it.name)}">${escAttr(it.name)}</div>${limits(it)}
        <div class="pn-cs-body"><div class="pn-cs-icon">${iconHtml(it.name, "pn-mart2-icon")}</div><div class="pn-cs-desc">${desc(it.description)}</div></div>
        <div class="pn-cs-foot">
          <button class="pn-cs-buy" data-buy="${i}" title="Buy ${escAttr(it.name)}"${out(it) ? " disabled" : ""}><span class="pn-cs-c">Ȼ</span>${creditCost(it.cost).toLocaleString("en-US")}</button>
          <button class="pn-cs-gift" data-gift="${i}" title="Send ${escAttr(it.name)} to another trainer as a gift"${out(it) ? " disabled" : ""}>🎁</button>
        </div>
      </div>`).join("");
    const prevScroll = root?.querySelector(".pn-cs-grid")?.scrollTop ?? 0;
    open(`<div class="pn-mart2 pn-creditshop pn-cs">
        <div class="pn-mart2-title"><span>Credit Shop</span><button class="pn-mart2-close" data-close title="Close"></button></div>
        <div class="pn-cs-tabs">${cats.map(([k, l]) => `<button class="pn-cs-tab${k === tab ? " active" : ""}${k === EVENT_CAT ? " pn-cs-tab-event" : ""}" data-tab="${k}"${k === EVENT_CAT && season ? ` title="${SEASON_LABEL[season]} items, only while the event runs"` : ""}>${l}</button>`).join("")}</div>
        <div class="pn-cs-grid pn-scroll">${cards || `<div class="pn-cs-empty">Nothing here right now.</div>`}</div>
        <div class="pn-cs-bar">
          <div class="pn-cs-bal"><span class="pn-cs-pill"><span class="pn-cs-c">Ȼ</span>Credits</span><span class="pn-cs-num" id="pn-credit-bal">${player.credits.toLocaleString("en-US")}</span></div>
          <button class="pn-cs-get" data-packs><span class="pn-cs-c">Ȼ</span>Get Credits</button>
        </div>
      </div>`, { onBgClick: true });
    const grid = root!.querySelector<HTMLElement>(".pn-cs-grid"); if (grid && sameTab) grid.scrollTop = prevScroll;

    attachTips(root!); // held-item description tooltips
    root!.querySelectorAll<HTMLButtonElement>(".pn-cs-tab").forEach((b) => (b.onclick = () => { if (tab === b.dataset.tab) return; tab = b.dataset.tab!; sameTab = false; render(); sameTab = true; }));
    root!.querySelector<HTMLButtonElement>("[data-packs]")!.onclick = () => { packs = true; render(); refreshBalance(); };
    root!.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((b) => (b.onclick = () => buy(items[Number(b.dataset.buy)], b)));
    root!.querySelectorAll<HTMLButtonElement>("[data-gift]").forEach((b) => (b.onclick = () => gift(items[Number(b.dataset.gift)])));
  };

  // 🎁 Gift: pick a trainer (friends are one click), check the price, send. The server takes the
  // Credits and puts the item in their Item Box; they're told who it's from.
  const gift = (it: { name: string; cost: number }) => {
    const price = creditCost(it.cost);
    requestSocial();
    root!.querySelector(".pn-gift-pop")?.remove();
    const pop = document.createElement("div");
    pop.className = "pn-gift-pop";
    const friends = () => socialState().friends.slice().sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)).slice(0, 12);
    pop.innerHTML = `<div class="pn-gift-card" role="dialog" aria-label="Send a gift">
        <div class="pn-gift-h"><b>🎁 Send a gift</b><button class="pn-gift-x" data-x title="Close">✕</button></div>
        <div class="pn-gift-body"><div class="pn-gift-item">${iconHtml(it.name, "pn-mart2-icon")}<div><b>${escAttr(it.name)}</b><small>${creds(price)} · paid from your Credits</small></div></div>
        <label class="pn-gift-l">Who is it for?</label>
        <input class="pn-gift-in" maxlength="40" placeholder="Trainer name" autocomplete="off" spellcheck="false">
        <div class="pn-gift-friends"></div>
        <div class="pn-gift-msg"></div>
        <div class="pn-gift-foot"><span>You have ${creds(player.credits)}</span><button class="pn-gift-cancel" data-x>Cancel</button><button class="pn-gift-send" data-send>Send gift</button></div>
      </div></div>`;
    (root!.querySelector(".pn-creditshop") ?? root!).appendChild(pop);
    const input = pop.querySelector<HTMLInputElement>(".pn-gift-in")!;
    const msg = pop.querySelector<HTMLElement>(".pn-gift-msg")!;
    const send = pop.querySelector<HTMLButtonElement>("[data-send]")!;
    const close = () => { pop.remove(); unsub(); };
    const paintFriends = () => {
      const f = friends();
      pop.querySelector<HTMLElement>(".pn-gift-friends")!.innerHTML = f.length
        ? `<small>Friends:</small>${f.map((x) => `<button class="pn-gift-chip${x.name.toLowerCase() === input.value.trim().toLowerCase() ? " on" : ""}" data-pick="${escAttr(x.name)}"><i class="${x.online ? "on" : ""}"></i>${escAttr(x.name)}</button>`).join("")}`
        : "";
      pop.querySelectorAll<HTMLButtonElement>("[data-pick]").forEach((b) => (b.onclick = () => { input.value = b.dataset.pick!; paintFriends(); input.focus(); }));
    };
    const unsub = (() => { const t = setInterval(() => { if (!pop.isConnected) return clearInterval(t); paintFriends(); }, 1500); return () => clearInterval(t); })();
    const say = (text: string, bad: boolean) => { msg.textContent = text; msg.className = "pn-gift-msg " + (bad ? "bad" : "ok"); };
    const go = async () => {
      const to = input.value.trim();
      if (!to) { say("Type the trainer's name, or pick a friend.", true); return input.focus(); }
      if (player.credits < price) return say(`${it.name} costs ${creds(price)}. You have ${creds(player.credits)}.`, true);
      if (send.dataset.armed !== to) { send.dataset.armed = to; send.textContent = `Send to ${to}?`; send.classList.add("armed"); return say(`Click again to send ${it.name} to ${to} for ${creds(price)}.`, false); }
      send.disabled = true; send.textContent = "Sending…";
      const res = await giftCredits(it.name, to);
      const bal = root?.querySelector("#pn-credit-bal"); if (bal) bal.textContent = player.credits.toLocaleString("en-US");
      if (res.ok) {
        systemNote(`🎁 You sent ${res.shinyMount ? `a SHINY ${res.delivered}` : it.name} to ${res.to ?? to}! It's waiting in their Item Box${res.online ? "" : " for when they next log in"}.`, "green");
        close();
      } else {
        send.disabled = false; send.textContent = "Send gift"; send.classList.remove("armed"); delete send.dataset.armed;
        say(res.error || "The gift didn't go through.", true);
      }
    };
    input.oninput = () => { if (send.dataset.armed) { send.textContent = "Send gift"; send.classList.remove("armed"); delete send.dataset.armed; msg.textContent = ""; } paintFriends(); };
    for (const e of ["keydown", "keyup", "keypress"]) pop.addEventListener(e, (ev) => {
      const k = ev as KeyboardEvent;
      k.stopPropagation(); // typing a name must not walk the trainer or open windows
      if (e === "keydown" && k.key === "Enter") void go();
      if (e === "keydown" && k.key === "Escape") close();
    });
    pop.addEventListener("mousedown", (ev) => { if (ev.target === pop) close(); });
    pop.querySelectorAll<HTMLElement>("[data-x]").forEach((b) => (b.onclick = close));
    send.onclick = () => void go();
    paintFriends();
    setTimeout(() => input.focus(), 30);
  };

  const buy = (it: { name: string; cost: number }, btn: HTMLButtonElement) => {
    const price = creditCost(it.cost);
    if (player.credits < price) return showToast(`${it.name} costs ${creds(price)}. You have ${creds(player.credits)}.`, 2600);
    confirmDialog(`Buy ${it.name} for ${creds(price)}?`, async () => {
      btn.disabled = true;
      const res = await spendCredits(it.name); // the server takes the Credits and delivers
      if (res.ok) {
        if (res.itemBox) { player.itemBox = res.itemBox; saveNow(); } // adopt the server's authoritative box
        refreshItemBox?.();
        if (res.shinyMount) systemNote(`Lucky! Your ${it.name} rolled SHINY! ${res.delivered ?? "The Shiny mount"} is waiting in your Item Box.`, "gold");
        else systemNote(`You bought ${it.name}! It's waiting in your Item Box.`, "green");
      } else showToast(res.error || "The purchase didn't go through.", 2600);
      btn.disabled = false;
      const bal = root?.querySelector("#pn-credit-bal"); if (bal) bal.textContent = player.credits.toLocaleString("en-US");
    });
  };

  render();
}

/** A 100 Credit Voucher (a tournament or Clan War prize): used for Credits. The server takes it
 *  from the stored bag; this mirrors that. */
function useCreditVoucher(name: string) {
  if (!(player.bag[name] > 0)) return showToast(`You have no ${name}.`);
  void redeemVoucher(name).then((r) => {
    if (!r.ok) return showToast(r.error ?? "The voucher couldn't be used. Try again.", 2400);
    useItem(name);
    refreshInventory();
    systemNote(`You used the ${name}: +${(r.worth ?? voucherCredits(name)).toLocaleString("en-US")} Credits. You now have ${player.credits.toLocaleString("en-US")} Credits.`, "green");
  });
}

/** Mining Vendor — sell your mined gemstones for money (server-authoritative credit).
 *  Same faithful window as the Poké Mart, with per-gem Sell / Sell All buttons. */
export function showMiningVendor() {
  const render = () => {
    const owned = Object.keys(GEM_SELL).filter((g) => (player.bag[g] ?? 0) > 0);
    const rows = owned.length
      ? owned.map((n) => {
          const count = player.bag[n] ?? 0;
          return `<div class="pn-mart2-row">
            <div class="pn-mart2-slot">${iconHtml(n, "pn-mart2-icon")}</div>
            <div class="pn-mart2-name">${n} <span class="pn-mart2-qty">×${count}</span></div>
            <span class="pn-mart2-unit">${PDOLLAR}${GEM_SELL[n].toLocaleString()}</span>
            <button class="pn-mart2-price pn-mart2-sell" data-sell="${encodeURIComponent(n)}">Sell</button>
            <button class="pn-mart2-price pn-mart2-sell" data-sellall="${encodeURIComponent(n)}">Sell All</button>
          </div>`;
        }).join("")
      : `<div class="pn-mart2-empty">No gemstones to sell — go mine some rocks!</div>`;
    open(`<div class="pn-mart2">
        <div class="pn-mart2-title"><span>Mining Vendor</span><button class="pn-mart2-close" data-close title="Close"></button></div>
        <div class="pn-mart2-list pn-scroll">${rows}</div>
        <div class="pn-mart2-foot"><span class="pn-mart2-moneypill">${PDOLLAR}Money</span><span class="pn-mart2-money">${player.money.toLocaleString()}</span></div>
      </div>`, { onBgClick: true });
    const sell = async (n: string, qty: number) => {
      if (qty <= 0) return;
      if (await sellItem(n, qty)) systemNote(`Sold ${qty > 1 ? qty + "× " : ""}${n} for ₽${(GEM_SELL[n] * qty).toLocaleString()}!`);
      else showToast("Couldn't sell that.", 1100);
      render(); // re-render (a sell can empty a row) with the server's authoritative balance
    };
    root!.querySelectorAll<HTMLButtonElement>("[data-sell]").forEach((b) => { b.onclick = () => { b.disabled = true; sell(decodeURIComponent(b.dataset.sell!), 1); }; });
    root!.querySelectorAll<HTMLButtonElement>("[data-sellall]").forEach((b) => { b.onclick = () => { const n = decodeURIComponent(b.dataset.sellall!); b.disabled = true; sell(n, player.bag[n] ?? 0); }; });
  };
  render();
}

// --- map ---------------------------------------------------------------

/** PC storage — paginated multi-box UI (original Pokémon-Center PC).
 *  CLICK a box Pokémon to open its card (stats, moves, held item) — a stored
 *  Pokémon stays inspectable without taking it out. DRAG it onto the party bar
 *  to withdraw. While open, click a PARTY Pokémon to store it. Pokémon caught
 *  with a full party auto-deposit here. */
const PAGE_SIZE = 12;          // 12 Pokémon per page (a clean 6×2 grid)
const PAGES_PER_BOX = 5, BOX_CAP = PAGE_SIZE * PAGES_PER_BOX; // each box = 5 pages of 12
export function showStorage() {
  if (floats.has("pc")) return closeFloat("pc"); // toggle
  let selectedBox = 0, page = 0; // page = page WITHIN the current box
  let searchQ: string | null = null; // null = box view; string = search filter
  const boxCount = () => Math.max(10, Math.ceil((player.storage.length + 1) / BOX_CAP));
  const countInBox = (b: number) => Math.max(0, Math.min(BOX_CAP, player.storage.length - b * BOX_CAP));
  const pagesInBox = (b: number) => Math.max(1, Math.ceil(countInBox(b) / PAGE_SIZE));

  // Non-modal float (like the Inventory) so the party bar stays interactive —
  // drag Pokémon between your party (top) and the box, and vice-versa.
  const el = floatWin("pc", "Storage", `<div class="pn-store"></div>`);
  setEmptySlots(true); // the free party slots become drop targets while the PC is open
  const host = el.querySelector(".pn-store") as HTMLElement;

  const doWithdraw = (i: number) => {
    if (player.party.length >= 6) return showToast("Your party is full!");
    const name = player.storage[i]?.name;
    if (withdraw(i)) { refreshPartyBar(); systemNote(`${name} was added to your team!`); render(); }
  };
  // CLICK opens that Pokémon's card, so a stored Pokémon can still be inspected —
  // its stats, IVs/EVs, moves and held item — without first pulling it out.
  // Withdrawing is DRAG-ONLY: drag the Pokémon onto the party bar.
  const slotDrag = (e: PointerEvent, slot: HTMLElement, idx: number) => {
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY; let dragging = false; let ghost: HTMLElement | null = null;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) {
        dragging = true; slot.classList.add("dragging");
        const img = slot.querySelector("img");
        if (img) { ghost = img.cloneNode(true) as HTMLElement; ghost.className = "pn-store-ghost"; document.body.appendChild(ghost); }
      }
      if (dragging && ghost) { ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`; }
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      slot.classList.remove("dragging"); ghost?.remove();
      const mon = player.storage[idx];
      if (!dragging) return mon && showSummary(mon, { topmost: true }); // click = card, ABOVE the PC
      if (document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".pn-teambar")) doWithdraw(idx);
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  const render = () => {
    storageRefresh = render; // a release from a card re-draws this grid
    const bc = boxCount();
    selectedBox = Math.max(0, Math.min(bc - 1, selectedBox));
    page = Math.max(0, Math.min(pagesInBox(selectedBox) - 1, page));
    const tabs = Array.from({ length: bc }, (_, b) =>
      `<button class="pn-store-tab${b === selectedBox && searchQ == null ? " active" : ""}" data-box="${b}">${b + 1}</button>`
    ).join("");
    const entries = player.storage.map((p, idx) => ({ p, idx }));
    const pageStart = selectedBox * BOX_CAP + page * PAGE_SIZE;
    const shown = searchQ != null
      ? entries.filter(({ p }) => p.name.toLowerCase().includes(searchQ!.toLowerCase()))
      : entries.filter(({ idx }) => idx >= pageStart && idx < pageStart + PAGE_SIZE);
    const grid = shown.length
      ? shown.map(({ p, idx }) => `<button class="pn-store-slot" data-idx="${idx}" title="${p.name} · Lv${p.level}"><img src="${frontUrl(p.species, p.shiny, p.form)}"/>${p.shiny ? `<span class="pn-store-shiny">✦</span>` : ""}</button>`).join("")
      : `<div class="pn-store-empty">${searchQ != null ? "No matches." : "This box is empty"}</div>`;
    host.innerHTML = `
      <div class="pn-store-tabs">${tabs}<button class="pn-store-search${searchQ != null ? " active" : ""}" data-search>Search</button></div>
      ${searchQ != null ? `<input class="pn-store-searchin" placeholder="Search by name…" value="${searchQ}"/>` : ""}
      <div class="pn-store-grid">${grid}</div>
      <div class="pn-store-nav">
        <button class="pn-store-btn" data-first>First</button>
        <div class="pn-store-pagegrp">
          <button class="pn-store-arrow" data-prev>‹</button>
          <span class="pn-store-page">Page ${page + 1} / ${pagesInBox(selectedBox)}</span>
          <button class="pn-store-arrow" data-next>›</button>
        </div>
        <button class="pn-store-btn" data-last>Last</button>
      </div>`;
    const goBox = (b: number) => { selectedBox = Math.max(0, Math.min(bc - 1, b)); page = 0; searchQ = null; render(); };
    const goPage = (p: number) => { searchQ = null; page = Math.max(0, Math.min(pagesInBox(selectedBox) - 1, p)); render(); };
    host.querySelectorAll<HTMLElement>("[data-box]").forEach((b) => (b.onclick = () => goBox(Number(b.dataset.box))));
    host.querySelector<HTMLElement>("[data-search]")!.onclick = () => { searchQ = searchQ == null ? "" : null; render(); };
    const sin = host.querySelector<HTMLInputElement>(".pn-store-searchin");
    if (sin) { sin.oninput = () => { searchQ = sin.value; render(); }; sin.focus(); sin.setSelectionRange(sin.value.length, sin.value.length); }
    host.querySelector<HTMLElement>("[data-first]")!.onclick = () => goPage(0);
    host.querySelector<HTMLElement>("[data-last]")!.onclick = () => goPage(pagesInBox(selectedBox) - 1);
    host.querySelector<HTMLElement>("[data-prev]")!.onclick = () => goPage(page - 1);
    host.querySelector<HTMLElement>("[data-next]")!.onclick = () => goPage(page + 1);
    host.querySelectorAll<HTMLElement>("[data-idx]").forEach((s) => (s.onpointerdown = (e) => slotDrag(e, s, Number(s.dataset.idx))));
  };
  render();

  // While the PC is open, clicking a PARTY Pokémon deposits it (original behaviour).
  setPartyClickOverride((i) => {
    const name = player.party[i]?.name;
    if (deposit(i)) { refreshPartyBar(); render(); systemNote(`${name} was sent to the PC.`); }
    else showToast("You can't store your last Pokémon!");
  });
  // Clear the override once the popup closes (any close path).
  const obs = new MutationObserver(() => { if (!document.body.contains(el)) { setPartyClickOverride(null); obs.disconnect(); } });
  obs.observe(document.body, { childList: true });
}

/** Options popup — Music Volume + Brightness sliders (saved to localStorage). */
export function showSettings() {
  if (floats.has("settings")) return closeFloat("settings");
  const s = getSettings();
  // Options (tidied 2026-12-17): two even columns, every switch reads the same way (on = it
  // happens), and each one says in a line what it does.
  const slider = (key: string, label: string, val: number) => `
    <div class="pn-set-row">
      <div class="pn-set-head"><span>${label}</span><span class="pn-set-pct" data-pct="${key}">${Math.round(val * 100)}%</span></div>
      <input type="range" class="pn-slider" min="0" max="100" value="${Math.round(val * 100)}" data-set="${key}" style="--pct:${Math.round(val * 100)}%"/>
    </div>`;
  const tick = (key: string, label: string, on: boolean, hint: string) => `
    <label class="pn-set-sw"><span><b>${label}</b><small>${hint}</small></span><input type="checkbox" data-check="${key}" ${on ? "checked" : ""}/><i></i></label>`;
  const group = (title: string, inner: string) => `<div class="pn-opt-group"><div class="pn-opt-h">${title}</div>${inner}</div>`;
  const body = `<div class="pn-settings pn-opt">
      <div class="pn-opt-col">
        ${group("Sound &amp; Screen", slider("music", "Music volume", s.music) + slider("brightness", "Brightness", s.brightness))}
        ${group("Notifications",
          tick("money", "Money won", s.moneyNotif !== false, "Show the money you win after a battle")
          + tick("global", "Global announcements", s.globalNotif !== false, "Other players' shinies, rare catches and Elite Four wins"))}
        ${group("Discord", `<div class="pn-discord-row" data-discord></div>`)}
      </div>
      <div class="pn-opt-col">
        ${group("Requests",
          tick("trade", "Trade requests", s.noTradeReq !== true, "Trainers can ask you to trade")
          + tick("battle", "Battle requests", s.noBattleReq !== true, "Trainers can challenge you")
          + tick("friend", "Friend requests", s.noFriendReq !== true, "Trainers can add you as a friend")
          + tick("invites", "Clan invites", s.noInvites !== true, "Clans can invite you to join"))}
        ${group("Battles", tick("battleLog", "Battle log", s.battleLog !== false, "The panel on the left that lists every move"))}
        ${group("Battle Queue", tick("queueClanMates", "Face clan mates", s.queueClanMates !== false, "Clan mates can be your opponents"))}
        ${group("Profile", tick("showCards", "Show my cards", s.hideCards !== true, "Your Collector Crypt cards on your profile"))}
      </div>
    </div>`;
  const el = floatWin("settings", "Settings", body);
  el.querySelectorAll<HTMLInputElement>(".pn-slider").forEach((inp) => {
    inp.oninput = () => {
      const key = inp.dataset.set!, frac = Number(inp.value) / 100;
      el.querySelector(`[data-pct="${key}"]`)!.textContent = `${inp.value}%`;
      inp.style.setProperty("--pct", `${inp.value}%`);
      if (key === "music") setMusic(frac); else setBrightness(frac);
    };
  });
  const chk = (k: string) => el.querySelector<HTMLInputElement>(`[data-check="${k}"]`)!;
  chk("money").onchange = () => setMoneyNotif(chk("money").checked);
  chk("global").onchange = () => setGlobalNotif(chk("global").checked);
  chk("queueClanMates").onchange = () => setQueueClanMates(chk("queueClanMates").checked);
  chk("battleLog").onchange = () => setBattleLog(chk("battleLog").checked);
  chk("invites").onchange = () => { setNoInvites(!chk("invites").checked); sendInvitePref(); };
  chk("showCards").onchange = () => { setHideCards(!chk("showCards").checked); sendRequestPrefs(); };
  for (const [k, pref] of [["trade", "noTradeReq"], ["battle", "noBattleReq"], ["friend", "noFriendReq"]] as const) chk(k).onchange = () => { setRequestBlock(pref, !chk(k).checked); sendRequestPrefs(); };
  // Link Discord (sponsor.ts): shows who is linked, and links/relinks through Discord's own login.
  const drow = el.querySelector<HTMLElement>("[data-discord]")!;
  const drawDiscord = (i: ReturnType<typeof sponsorInfo> & { error?: string }) => {
    if (!i.canLink && !i.discord) { drow.innerHTML = `<span class="pn-discord-note">Discord linking isn't available here.</span>`; return; }
    drow.innerHTML = `${i.discord ? `<span class="pn-discord-linked">Linked: <b></b></span>` : ""}
      <button type="button" class="pn-discord-btn">${i.discord ? "Relink" : "Link Discord"}</button>
      ${i.active ? `<span class="pn-discord-note pn-c-sponsor">You are a Sponsor${i.discord ? "" : ": link to get the Sponsor role"}</span>` : ""}
      ${i.error ? `<span class="pn-discord-note pn-c-red"></span>` : ""}`;
    const b = drow.querySelector("b"); if (b) b.textContent = i.discord;
    const er = drow.querySelector(".pn-c-red"); if (er) er.textContent = i.error ?? "";
    drow.querySelector<HTMLButtonElement>(".pn-discord-btn")!.onclick = () => linkDiscord();
  };
  drawDiscord(sponsorInfo());
  refreshSponsor();
  const off = onSponsorChange((i) => { if (!el.isConnected) return off(); drawDiscord(i); });
}

/** Social panel — the "Online" list: everyone currently in the game. Opens upward
 *  from the Social dock icon. Admin/staff names show red and are pinned to the
 *  top; Gold-Membership names show gold; everyone else white. (No Friends/Ignore.) */
export function showOnline(start: "friends" | "online" | "ignored" = "online") {
  if (floats.has("online")) return closeFloat("online");
  // The original's Social window: Friends / Online / Ignore tabs (+ our Rankings).
  let tab = start;
  const body = `<div class="pn-online">
    <div class="pn-online-tabs">
      <button class="pn-online-tab" data-tab="friends" title="Your friends">Friends</button><button class="pn-online-tab" data-tab="ignored" title="Players you ignore">Ignore</button><button class="pn-online-tab" data-tab="online" title="Everyone online">Online</button><button class="pn-online-tab" data-lb title="Leaderboards">🏆</button>
    </div>
    <div class="pn-online-addrow"><input class="pn-online-find" maxlength="20"/><button class="pn-online-addbtn" title="Add">＋</button></div>
    <div class="pn-online-list"><div class="pn-empty">Loading…</div></div>
  </div>`;
  const el = floatWin("online", "Social", body);
  el.classList.add("pn-online-win");
  const titleEl = el.querySelector<HTMLElement>(".pn-ftitle")!;
  const listEl = el.querySelector<HTMLElement>(".pn-online-list")!;
  const findEl = el.querySelector<HTMLInputElement>(".pn-online-find")!;
  const addBtn = el.querySelector<HTMLButtonElement>(".pn-online-addbtn")!;
  el.querySelector<HTMLElement>("[data-lb]")!.onclick = () => showLeaderboards("caught");
  for (const ev of ["keydown", "keyup", "keypress"]) findEl.addEventListener(ev, (e) => e.stopPropagation()); // typing stays in the box
  let all: OnlineRow[] = [];
  let loaded = false;
  const me = () => String(player.name ?? "").toLowerCase();
  const empty = (text: string) => { const d = document.createElement("div"); d.className = "pn-empty"; d.textContent = text; listEl.appendChild(d); };
  const btn = (cls: string, label: string, fn: () => void, title = "") => {
    const b = document.createElement("button"); b.className = cls; b.textContent = label; if (title) b.title = title;
    b.onclick = (e) => { e.stopPropagation(); fn(); };
    return b;
  };
  // A row's actions open under it: Whisper / Trade / Battle (online) and Profile, where Add
  // Friend and Ignore live. The Friends tab adds Remove.
  const actions = (row: HTMLElement, name: string, online: boolean) => {
    row.classList.add("pn-online-pick");
    row.onclick = () => {
      const open = row.nextElementSibling?.classList.contains("pn-online-act");
      listEl.querySelectorAll(".pn-online-act").forEach((a) => a.remove());
      listEl.querySelectorAll(".pn-online-row.open").forEach((a) => a.classList.remove("open"));
      if (open) return;
      row.classList.add("open");
      const act = document.createElement("div");
      act.className = "pn-online-act";
      const add = (cls: string, icon: string, label: string, fn: () => void) => {
        const b = btn(`pn-oa ${cls}`, "", () => { fn(); act.remove(); row.classList.remove("open"); }, label);
        const i = document.createElement("i"); i.textContent = icon;
        const t = document.createElement("span"); t.textContent = label;
        b.append(i, t);
        act.appendChild(b);
      };
      add("pn-oa-prof", "👤", "Profile", () => showProfile(name));
      if (online) {
        add("pn-oa-dm", "💬", "Whisper", () => whisperTo(name));
        add("pn-oa-trade", "🔁", "Trade", () => { if (!askPlayer("trade", name)) showToast("You are not connected."); });
        add("pn-oa-battle", "⚔️", "Battle", () => { if (!askPlayer("battle", name)) showToast("You are not connected."); });
      }
      if (tab === "friends") add("pn-oa-rm", "✕", "Remove", () => socialRemove("friends", name));
      row.after(act);
    };
  };
  const nameRow = (name: string, online: boolean, cls = "pn-c-white") => {
    const row = document.createElement("div");
    row.className = `pn-online-row ${cls}`;
    const dot = document.createElement("span");
    dot.className = `pn-online-dot${online ? "" : " off"}`;
    const n = document.createElement("span");
    n.className = "pn-online-name";
    n.textContent = name; // textContent → names can't inject markup
    row.append(dot, n);
    listEl.appendChild(row);
    return row;
  };

  const renderOnline = () => {
    // Admins first, then Global Moderators, Moderators, everyone else; alphabetical within each.
    const lvl = (r: OnlineRow) => (r.admin ? 3 : r.staff === "globalmod" ? 2 : r.staff === "mod" ? 1 : 0);
    const sorted = [...all].sort((a, b) => lvl(b) - lvl(a) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    titleEl.textContent = `${all.length} online`;
    if (!loaded) return empty("Loading…");
    const find = findEl.value.trim().toLowerCase();
    const shown = (find ? sorted.filter((r) => r.name.toLowerCase().includes(find)) : sorted).filter((r) => !isIgnored(r.name));
    if (!shown.length) return empty(find ? "Nobody by that name is online." : "No one online.");
    for (const r of shown) {
      const kind = r.admin ? "admin" : r.staff === "globalmod" ? "gmod" : r.staff === "mod" ? "mod" : r.sponsor ? "sponsor" : r.gm ? "gm" : "";
      const row = nameRow(r.name, true, kind === "admin" ? "pn-c-admin" : kind === "gmod" ? "pn-c-gmod" : kind === "mod" ? "pn-c-mod" : kind === "sponsor" ? "pn-c-sponsor" : kind === "gm" ? "pn-c-gold" : "pn-c-white");
      if (kind) {
        const tag = document.createElement("span");
        tag.className = `pn-online-tag ${kind}`;
        tag.textContent = { admin: "ADMIN", gmod: "GMOD", mod: "MOD", sponsor: "SPONSOR", gm: "GM" }[kind];
        tag.title = { admin: "Admin", gmod: "Global Moderator", mod: "Chat Moderator", sponsor: "Sponsor", gm: "Gold Member" }[kind];
        row.appendChild(tag);
      }
      if (isFriend(r.name)) { const star = document.createElement("span"); star.className = "pn-online-star"; star.textContent = "⭐"; row.appendChild(star); }
      // Your own row: no Whisper / Trade / Battle with yourself, but your own profile opens from it.
      if (r.name.toLowerCase() === me()) {
        row.classList.add("pn-online-me");
        row.appendChild(btn("pn-online-unig", "My Profile", () => showProfile(r.name), "See your own trainer profile"));
        continue;
      }
      actions(row, r.name, true);
    }
  };
  const renderFriends = () => {
    const f = socialState().friends;
    titleEl.textContent = `Friends (${f.filter((x) => x.online).length}/${f.length} online)`;
    if (!f.length) return empty("No friends yet. Type a trainer's name above, or click someone in the Online tab.");
    for (const x of f) actions(nameRow(x.name, x.online), x.name, x.online);
  };
  const renderIgnored = () => {
    const ig = socialState().ignored;
    titleEl.textContent = `Ignored (${ig.length})`;
    if (!ig.length) return empty("You aren't ignoring anyone. Ignored trainers can't whisper, trade or battle you, and their chat is hidden.");
    for (const name of ig) {
      const row = nameRow(name, false);
      row.classList.add("pn-online-ignored");
      row.appendChild(btn("pn-online-unig", "Unignore", () => socialRemove("ignored", name)));
    }
  };
  const render = () => {
    el.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    findEl.placeholder = tab === "online" ? "🔎 Find a trainer" : tab === "friends" ? "Add a friend by name" : "Ignore a trainer by name";
    addBtn.style.display = tab === "online" ? "none" : "";
    listEl.replaceChildren();
    if (tab === "online") renderOnline(); else if (tab === "friends") renderFriends(); else renderIgnored();
  };
  const submit = () => {
    const name = findEl.value.trim();
    if (tab === "online" || !name) return;
    if (!socialAdd(tab, name)) return void showToast("You are not connected.");
    findEl.value = "";
  };
  addBtn.onclick = submit;
  findEl.onkeydown = (e) => { if (e.key === "Enter") submit(); };
  findEl.oninput = () => { if (tab === "online") render(); };
  el.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => (b.onclick = () => {
    tab = b.dataset.tab as typeof tab; findEl.value = "";
    if (tab !== "online") requestSocial(); // fresh online dots
    render();
  }));
  const off = onSocial(() => { if (!floats.has("online")) return off(); render(); });
  requestSocial();
  render();
  (onlineListProvider?.() ?? Promise.resolve([])).then((rows) => { all = rows; loaded = true; render(); }).catch(() => {
    loaded = true;
    if (tab === "online") { titleEl.textContent = "Online"; listEl.replaceChildren(); empty("Couldn't load the online list."); }
  });
}

const MAP_REGIONS = ["Kanto", "Johto", "Hoenn", "Sinnoh", "Unova"];
/** The region map popup (original asset per region). Opens to the player's CURRENT
 *  region; the corner button switches to the other regions' maps. */
export function showMap() {
  let idx = Math.max(0, MAP_REGIONS.indexOf(mapRegionProvider?.() ?? "Kanto"));
  const body = `<div class="pn-mapwrap">
    <img class="pn-mapimg" src="/ui/maps/${MAP_REGIONS[idx].toLowerCase()}.png" alt=""/>
    <button class="pn-mapswitch" data-mapswitch title="View another region"></button>
  </div>`;
  const el = open(windowEl(`${MAP_REGIONS[idx]} Map`, body), { onBgClick: true });
  el.querySelector(".pn-window")?.classList.add("pn-mapwin"); // wider, light frame like the original
  const img = el.querySelector<HTMLImageElement>(".pn-mapimg")!;
  const title = el.querySelector<HTMLElement>(".pn-title")!;
  el.querySelector<HTMLElement>("[data-mapswitch]")!.onclick = (e) => {
    e.stopPropagation();
    idx = (idx + 1) % MAP_REGIONS.length;
    img.src = `/ui/maps/${MAP_REGIONS[idx].toLowerCase()}.png`;
    title.textContent = `${MAP_REGIONS[idx]} Map`;
  };
}

// --- trainer card (faithful Frontbase2 front / Backbase2 levels back) ---------
// One modal with two faces; the TRAINER LEVELS / TRAINER INFO buttons flip between
// them. All values are real (ID, money, creation date) and the money field live-
// syncs with the server-authoritative balance while the card is open. Field labels
// + the grey badge placeholders are baked into the background PNGs; we only overlay
// the values, earned colour badges (centred on their placeholder), and the bars.

/** A back-face level row: red-tab label + level number + filled progress bar.
 *  `labelY`/`barY` are the CSS-% centres measured off Backbase2.png. */
function levelRow(name: string, xp: number, labelY: number, barY: number): string {
  const { level, into, need } = trainerLevelInfo(xp);
  const maxed = need <= 0; // level 100 cap
  const frac = maxed ? 1 : Math.max(0, Math.min(1, into / need));
  const exp = maxed ? "MAX" : `${into.toLocaleString()}/${need.toLocaleString()}`;
  return `
    <div class="pn-tl-label" style="top:${labelY}%">${name}</div>
    <div class="pn-tl-level" style="top:${labelY}%">${level}</div>
    <div class="pn-tl-bar" style="top:${barY}%">
      <div class="pn-tl-fill" style="width:${(frac * 100).toFixed(1)}%"></div>
      <div class="pn-tl-exp">${exp}</div>
    </div>`;
}

export function showTrainerCard() {
  // Front-face field: positioned by left% + vertical CENTRE% (translateY -50%).
  const f = (left: number, cy: number, text: string, cls = "") =>
    `<div class="pn-tc-f ${cls}" style="left:${left}%;top:${cy}%">${text}</div>`;
  const badges = [...player.badges].map((b) => {
    const pos = BADGE_POS[b];
    return pos ? `<img class="pn-tc-badge" src="/ui/badges/${b}.png" style="left:${pos.cx}%;top:${pos.cy}%"/>` : "";
  }).join("");

  const root = open(`<div class="pn-tcard-wrap">
    <div class="pn-tcard pn-tc-front">
      <div class="pn-tc-close" data-close title="Close"></div>
      <div class="pn-tc-levels" data-flip="back" title="Trainer Levels"></div>
      ${f(31, 7.5, player.trainerId.toLocaleString(), "pn-tc-id")}
      ${f(22, 19.4, player.name)}
      ${f(22, 29.1, "₽" + player.money.toLocaleString(), "pn-tc-money")}
      ${f(31.5, 45.4, creationDateLabel())}
      ${badges}
    </div>
    <div class="pn-tcard pn-tc-back" hidden>
      <div class="pn-tc-close" data-close title="Close"></div>
      <div class="pn-tc-info" data-flip="front" title="Trainer Info"></div>
      ${levelRow("Fishing", player.fishingXp, 18.3, 25.5)}
      ${levelRow("Mining", player.miningXp, 35.6, 43.2)}
    </div>
  </div>`, { onBgClick: true });

  const front = root.querySelector<HTMLElement>(".pn-tc-front")!;
  const back = root.querySelector<HTMLElement>(".pn-tc-back")!;
  root.querySelectorAll<HTMLElement>("[data-flip]").forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const toBack = b.dataset.flip === "back";
      front.hidden = toBack;
      back.hidden = !toBack;
    };
  });

  // Live money sync: refresh the MONEY field from the (server-authoritative)
  // balance while the card is open; self-cleans once the card leaves the DOM.
  const moneyEl = front.querySelector<HTMLElement>(".pn-tc-money")!;
  const tick = setInterval(() => {
    if (!moneyEl.isConnected) { clearInterval(tick); return; }
    moneyEl.textContent = "₽" + player.money.toLocaleString();
  }, 400);
}

// --- storage / PC box (faithful window_9patch) -------------------------

// --- bottom menu (exact original layout from World.unity) --------------
// The original "Menu" object holds these 11 icon buttons (31x34) in order.

const MENU_BUTTONS: [string, string, () => void][] = [
  ["btn_bagpack", "Bag", toggleInventory],
  ["btn_social", "Social", showOnline],
  ["btn_pokedex", "Pokedex", togglePokedex],
  ["btn_map", "Map", showMap],
  ["btn_achievement", "Achievements", showAchievements],
  ["btn_trainercard", "Trainer Card", showTrainerCard],
  ["btn_clan", "Clan", () => showClan()],
  ["btn_battlequeue", "Battle Queue", () => showBattleQueue()],
  ["btn_options", "Options", showSettings],
  ["btn_creditshop", "PokePlay Shop", showCreditShop],
  // The owner's own button (orange and blue, 2026-12-16): last of the row, with only the admin 🛠
  // after it (owner swapped them the same day). It opens the Collector Crypt packs (ccpacks.ts).
  ["btn_orangeblue", "Collector Crypt", () => showCcPacks()],
];

export function createDock() {
  if (document.getElementById("pn-dock")) return;
  const dock = document.createElement("div");
  dock.id = "pn-dock";
  for (const [icon, title, fn] of MENU_BUTTONS) {
    const b = document.createElement("button");
    b.className = "pn-menubtn";
    b.dataset.menu = icon;
    b.title = title;
    const base = `/ui/menu/${icon}.png`;
    const hover = `/ui/menu/${icon}_hover.png`;
    b.innerHTML = `<img src="${base}"/>`;
    const img = b.firstElementChild as HTMLImageElement;
    b.onmouseenter = () => (img.src = hover);
    b.onmouseleave = () => (img.src = base);
    img.onerror = () => (img.src = base); // missing hover -> base
    // Hand focus straight back to the game. A clicked button KEEPS keyboard focus, which means
    // the next SPACE (the interact key) would re-fire the button instead of interacting in the
    // world — and it is what leaves the blue ring around it.
    b.onclick = () => { b.blur(); close(); fn(); };
    dock.appendChild(b);
  }
  document.body.appendChild(dock);

  // Admin-only item shop button. It is only ADDED to the dock once the server
  // has confirmed admin rank — for any non-admin account the element is NEVER
  // created, so it cannot be seen (or found by inspecting the page). The poll
  // covers any timing between the server "rank" message and this code.
  if (isAdmin()) revealAdminTools();
  else {
    let tries = 0;
    const tick = setInterval(() => {
      if (isAdmin()) { revealAdminTools(); clearInterval(tick); }
      else if (++tries > 24) clearInterval(tick); // give up after ~12s
    }, 500);
  }
}

/** Add the admin item-shop button to the dock — ONLY for admin-rank accounts.
 *  Self-gating: a non-admin can never cause the button to be created. */
export function revealAdminTools() {
  // Admins get the 🛠 Dev Panel; Global Moderators the 🛡 Staff Panel (its Players tab, read only).
  const lvl = staffLevel();
  const old = document.getElementById("pn-admin-shop-btn");
  if (lvl < 2) { old?.remove(); return; } // hard gate — never build it for anyone else
  if (old) { old.textContent = lvl >= 3 ? "🛠" : "🛡"; old.title = lvl >= 3 ? "Dev Panel" : "Staff Panel"; return; }
  const dock = document.getElementById("pn-dock");
  if (!dock) return;
  const b = document.createElement("button");
  b.className = "pn-menubtn pn-admin-shop";
  b.id = "pn-admin-shop-btn";
  b.title = lvl >= 3 ? "Dev Panel" : "Staff Panel";
  b.textContent = lvl >= 3 ? "🛠" : "🛡";
  b.onclick = () => { b.blur(); close(); showDevPanel(); };
  dock.appendChild(b); // the far right, after the owner's orange-and-blue button
}

// --- inventory (2-column card grid) + use-on-click + crafting + item box ---

let bagFilter = "";

// Scene-registered handlers for item effects that need the running world.
let escapeRopeHandler: (() => void) | null = null;
export function setEscapeRopeHandler(fn: () => void) { escapeRopeHandler = fn; }

// Floating windows (Inventory / Crafting / Item Box) coexist so you can DRAG
// items from the inventory into the crafting grid, exactly like the original.
const floats = new Map<string, HTMLElement>();

// Every window opens in the middle of the screen (owner, 2026-12-14). Open together, they sit side by
// side as one centred row (Inventory beside Crafting, to drag items across), as long as they fit.
function floatWin(id: string, title: string, body: string): HTMLElement {
  closeFloat(id);
  const el = document.createElement("div");
  el.className = "pn-float";
  el.dataset.float = id; // lets one window be styled on its own (e.g. the Inventory)
  el.style.visibility = "hidden"; // until it has its size and its place (the next frame)
  el.innerHTML = `<div class="pn-fbar"><span class="pn-ftitle">${title}</span><button class="pn-fx" data-fclose></button></div><div class="pn-fbody">${body}</div>`;
  document.body.appendChild(el);
  floats.set(id, el);
  el.querySelector("[data-fclose]")!.addEventListener("click", () => closeFloat(id));
  makeDraggable(el, el.querySelector(".pn-fbar") as HTMLElement);
  // The caller fills and wires the window first (its size depends on that): place it next frame.
  requestAnimationFrame(() => { layoutFloats(el); el.style.visibility = ""; });
  return el;
}
/** Centre `added`; with other windows open, lay them all out as one centred row when they fit side
 *  by side, or else centre just the new one, on top. Positions are px, so dragging carries on. */
function layoutFloats(added: HTMLElement) {
  if (!added.isConnected) return;
  const GAP = 12;
  const open = [...floats.values()].filter((w) => w.isConnected);
  const widths = open.map((w) => w.getBoundingClientRect().width);
  const total = widths.reduce((a, b) => a + b, 0) + GAP * (open.length - 1);
  if (open.length < 2 || total > window.innerWidth - 16) {
    // A phone: two windows cannot sit side by side, and the new one centred on top hides the other
    // (the Crafting grid over the bag you drag from). The earlier ones go to the top of the screen
    // and the new one to the bottom, so a part of each stays in reach.
    if (open.length >= 2 && document.body.classList.contains("pp-compact")) {
      for (const w of open) {
        const r = w.getBoundingClientRect();
        w.style.right = "auto"; w.style.bottom = "auto";
        w.style.left = `${Math.max(0, Math.round((window.innerWidth - r.width) / 2))}px`;
        w.style.top = w === added ? `${Math.max(4, Math.round(window.innerHeight - r.height - 4))}px` : "4px";
      }
      return;
    }
    return centerFloat(added);
  }
  let x = Math.round((window.innerWidth - total) / 2);
  open.forEach((w, i) => {
    const h = w.getBoundingClientRect().height;
    w.style.right = "auto"; w.style.bottom = "auto";
    w.style.left = `${x}px`;
    w.style.top = `${Math.max(0, Math.round((window.innerHeight - h) / 2))}px`;
    x += widths[i] + GAP;
  });
}
function closeFloat(id: string) {
  floats.get(id)?.remove();
  floats.delete(id);
  if (id === "craft") craftSlots = Array(9).fill(null);
  if (id === "pc") { storageRefresh = null; setEmptySlots(false); } // drop targets go with it
}
function closeAllFloats() { for (const id of [...floats.keys()]) closeFloat(id); }
function fbody(el: HTMLElement) { return el.querySelector(".pn-fbody") as HTMLElement; }

function makeDraggable(el: HTMLElement, handle: HTMLElement) {
  handle.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("[data-fclose]")) return;
    const r = el.getBoundingClientRect();
    el.style.left = `${r.left}px`; el.style.top = `${r.top}px`; el.style.right = "auto"; el.style.bottom = "auto";
    const ox = e.clientX - r.left, oy = e.clientY - r.top;
    const move = (ev: PointerEvent) => { el.style.left = `${ev.clientX - ox}px`; el.style.top = `${ev.clientY - oy}px`; };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  });
}

export function toggleInventory() {
  if (floats.has("inv")) return closeFloat("inv");
  openInventory();
}

function bagCards(filter: string): string {
  const entries = Object.entries(player.bag).filter(([n, c]) => c > 0 && (!filter || n.toLowerCase().includes(filter.toLowerCase())));
  if (!entries.length) return `<div class="pn-empty">No items.</div>`;
  return entries.map(([n, c]) => {
    const tag = isDecoDyed(n) ? ` <span class="pn-iv-untrade">(dyed)</span>`
      : isUntradeable(n) && !/\(untradeable\)/i.test(n) ? ` <span class="pn-iv-untrade">(untradeable)</span>`
      : (boundItems[n] ?? 0) > 0 ? ` <span class="pn-iv-untrade">(${Math.min(c, boundItems[n]) >= c ? "untradeable" : `${Math.min(c, boundItems[n])} untradeable`})</span>` : "";
    const selRod = !!ROD_BY_NAME[n] && firstRod(player.bag)?.name === n; // active fishing rod
    const selPick = !!PICK_BY_NAME[n] && firstPick(player.bag)?.name === n; // active pickaxe
    const eq = isEquipped(n) || selRod || selPick;
    const onLabel = selRod || selPick ? "selected" : "equipped";
    return `<button class="pn-iv-card${eq ? " equipped" : ""}" draggable="true" data-item="${encodeURIComponent(n)}"${heldTipAttr(n)}>
      ${iconHtml(n, "pn-iv-icon")}
      <span class="pn-iv-info"><b>${n}${tag}</b><span class="pn-iv-qty">x${c}${eq ? ` · <span class="pn-iv-on">${onLabel}</span>` : ""}</span></span>
    </button>`;
  }).join("");
}
function invBody(): string {
  return `<input class="pn-iv-search" placeholder="Search..." value="${bagFilter}"/>
    <div class="pn-iv-grid">${bagCards(bagFilter)}</div>
    <div class="pn-iv-moneyrow"><span class="pn-iv-moneypill"><img src="/ui/Icon_Pokedollar.png"/>Money</span><span class="pn-iv-amt">${player.money.toLocaleString()}</span></div>
    <div class="pn-iv-foot">
      <button class="pn-iv-tabbtn" data-craft>Crafting</button>
      <button class="pn-iv-tabbtn" data-itembox>Item Box</button>
      <button class="pn-iv-tabbtn pn-iv-sortbtn" data-sort title="Sort Inventory">☰</button>
    </div>`;
}
function openInventory() { wireInventory(floatWin("inv", "Inventory", invBody())); }
/** After the server's inventory replaced ours: redraw whatever is open that shows it. */
export function refreshAfterSync() { refreshInventory(); refreshItemBox(); storageRefresh?.(); }
function refreshInventory() {
  const el = floats.get("inv");
  if (!el) return;
  const body = fbody(el);
  const top = body.querySelector(".pn-iv-grid")?.scrollTop ?? 0; // keep scroll position
  body.innerHTML = invBody();
  wireInventory(el);
  const grid = body.querySelector<HTMLElement>(".pn-iv-grid");
  if (grid) grid.scrollTop = top; // restore so activating a deco/mount doesn't jump to the top
}
/** Swap two items' positions in the bag (drag-to-reorder so players can organise). */
function swapBagItems(a: string, b: string) {
  if (a === b) return;
  const keys = Object.keys(player.bag);
  const ia = keys.indexOf(a), ib = keys.indexOf(b);
  if (ia < 0 || ib < 0) return;
  [keys[ia], keys[ib]] = [keys[ib], keys[ia]];
  const reordered: Record<string, number> = {};
  for (const k of keys) reordered[k] = player.bag[k];
  player.bag = reordered;
  sendIntent({ kind: "bag:swap", a, b });
  scheduleSaveLite();
}

function wireInventory(el: HTMLElement) {
  const grid = el.querySelector(".pn-iv-grid")! as HTMLElement;
  const wire = () => {
    attachTips(grid); // held-item description tooltips (re-run after each re-render)
    grid.querySelectorAll<HTMLElement>(".pn-iv-card").forEach((c) => {
      const name = decodeURIComponent(c.dataset.item!);
      c.onclick = () => useFromInventory(name);
      c.ondragstart = (e) => e.dataTransfer!.setData("text/pp-item", name);
      // Drop one item onto another to swap their positions (organise the bag).
      c.ondragover = (e) => { e.preventDefault(); c.classList.add("pn-iv-drop"); };
      c.ondragleave = () => c.classList.remove("pn-iv-drop");
      c.ondrop = (e) => {
        e.preventDefault(); c.classList.remove("pn-iv-drop");
        const from = e.dataTransfer?.getData("text/pp-item");
        if (from && from !== name) { swapBagItems(from, name); refreshInventory(); }
      };
    });
  };
  wire();
  const search = el.querySelector<HTMLInputElement>(".pn-iv-search")!;
  search.oninput = () => { bagFilter = search.value; grid.innerHTML = bagCards(bagFilter); wire(); };
  el.querySelector<HTMLElement>("[data-craft]")!.onclick = openCrafting;
  el.querySelector<HTMLElement>("[data-itembox]")!.onclick = openItemBox;
  el.querySelector<HTMLElement>("[data-sort]")!.onclick = () =>
    confirmDialog("Are you sure you want to sort your inventory?", () => { sortBag(); refreshInventory(); });
}

/** Sort Inventory: key items first, then Poké Balls, medicine, TMs, usable items, held items,
 *  Mega Stones, mounts, cosmetics and the rest, each kind A to Z. The server checks the new
 *  order holds the very same items (intent bag:order). */
function sortBag() {
  const rank = (n: string): number => {
    const d = itemDef(n);
    if (!d) return 99;
    if (["Map", "Dex", "Rod", "Ticket"].includes(d.type) || PICK_BY_NAME[n]) return 0;
    if (d.type === "Ball") return 1;
    if (d.tm || d.hm) return 3;
    if (d.type === "UseOnTeam") return 2;
    if (d.type === "Usable" || d.type === "UseMultiple" || d.type === "LocalUse") return 4;
    if (d.type === "MegaStone") return 6;
    if (d.held) return 5;
    if (d.type === "Mount" || d.type === "SurfMount") return 7;
    if (d.type === "Decorative" || d.type === "Dye") return 8;
    if (d.type === "Currency") return 9;
    return 10;
  };
  const order = Object.keys(player.bag).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, undefined, { numeric: true }));
  const sorted: Record<string, number> = {};
  for (const k of order) sorted[k] = player.bag[k];
  player.bag = sorted;
  sendIntent({ kind: "bag:order", order });
  scheduleSaveLite();
  showToast("Inventory sorted.", 1200);
}

// --- use-on-click (driven by the original ItemType) -------------------------

function useFromInventory(name: string) {
  const d = itemDef(name);
  if (!d) return showToast(`${name} can't be used.`);
  if (tmMoveName(name)) return teachTM(name); // TMxx/HMxx — teach its move to a compatible Pokémon
  if (TUTOR_PLACE[name]) return showToast(`Take it to ${TUTOR_PLACE[name]}.`); // a tutor's ticket: used at the tutor, as in the original
  // Boxes, eggs and vouchers: opened by the server. (A held item that merely ends in "Egg" — Lucky
  // Egg, Shiny Egg — is not an egg.)
  if (voucherCredits(name)) return useCreditVoucher(name); // a Credit Voucher → its Credits
  if (GIFT_TYPES.has(d.type)) return showPresent(name); // a present: open it, or send it to a trainer
  const box = boxKind(name);
  if (box && !(box === "egg" && d.held)) return openOnServer(name, box);
  if (name === "Item Bomb" || name === "Item Bomb (Enhanced)") return useItemBomb(name); // gift items to random online players
  if (name === "Portable PC") return usePortablePC(name); // heal + storage station
  if (name === "Power Ticket") { closeAllFloats(); return powerTicketHandler ? powerTicketHandler() : showToast("You're offline."); }
  if (name === "Eon Ticket" || name === "Lunar Ticket") return showRoamLocations(name); // today's roaming legendary locations
  // (The Old Sea Map is Mew's key again: it is checked by the ferry and at the encounter, not used.)
  if (name === "Honey" || name === "Shiny Lure") return useMapBoost(name); // map-wide 1h boost
  if (BLESSING_ITEMS[name]) return useBlessingItem(name); // global 1h blessing (all players)
  if (gmTicketDays(name) != null) return useGmTicket(name); // GM ticket → grant membership
  if (name === "Ability Capsule" || name === "Ability Capsule (untradeable)") return useAbilityCapsule(name); // change a Pokémon's ability
  if (name.startsWith("Amnesia Potion")) return useAmnesiaPotion(name); // forget one active move
  if (name === "IV Deductor") return showToast("IV Deductor does nothing alone — craft it with a vitamin to target a stat."); // crafting base
  if (name in REPEL_STEPS) return useRepel(name); // suppress wild encounters for N steps
  // ★ THE ALTERING CAVE TICKET. Buying it only puts it in your pocket — USING it starts the 24-hour
  // clock, which is what the Ticket Seller means by a ticket. (It is not a held item and not a key:
  // it is consumed, and the pass it grants lapses.)
  if (name === ALTERING_TICKET) {
    const left = alteringHoursLeft();
    if (left > 0) return systemNote(`Your Altering Cave pass is already good for about ${left} more hour${left === 1 ? "" : "s"}.`, "gray");
    // The pass is the server's to start: it takes the ticket and says when the pass runs out.
    void (monAsker?.("altering", {}) ?? Promise.resolve({ error: "You're offline." } as { until?: number; error?: string })).then((r) => {
      if (r.until && r.error) player.alteringUntil = r.until; // it was already running: take the server's clock
      if (r.error || !r.until) return systemNote(r.error ?? "The ticket couldn't be used. Try again.", "gray");
      useItem(name); // mirrors the server, which has taken it from the stored bag
      player.alteringUntil = r.until;
      saveNow(); refreshInventory();
      systemNote(`You used the ${ALTERING_TICKET}. The Altering Cave is open to you for the next ${ALTERING_HOURS} hours.`, "gold");
    });
    return;
  }
  // ★ THE SCROLL — "to find out what is in AC". It reads today's roster, which is why it drops in
  // there: the cave's whole point is that you do not know what is in it until you look.
  if (name === ALTERING_SCROLL) return showAlteringScroll(name);
  if (name === "Beautiful Rose") return systemNote("The Beautiful Rose reminds you that you are loved.", "green"); // keepsake — not consumed
  if (name === "Amie Stone") return useAmieStone(name); // Eevee → Sylveon
  if (name === "Appearance Reset") return void useAppearanceReset(name); // re-open character creation
  if (name === "Vermilion Rope") return vermilionRopeHandler ? vermilionRopeHandler() : showToast("You can't use that here."); // warp to Vermilion City PC
  if (name === "Dye" || name === "Dye (untradeable)") return showToast("Wear a dyable accessory, then press its Dye button to apply a Dye."); // consumed via the deco's Dye button
  if (name === "Dye Remover" || name === "Dye Remover (untradeable)") return useDyeRemover(name); // strip dye from a dyed deco
  // Evolution items (stones like Fire Stone AND trade-evo items like Metal Coat / King's Rock)
  // evolve a Pokémon on USE — they must NOT be given as a held item, even though canon flags
  // some of them holdable. Checked before `d.held` so a holdable evo item still evolves.
  if (isEvoItem(name)) return pickTeamTarget(name, d);
  if (d.held) return giveHeldItem(name); // held battle items + mega stones attach to a Pokémon
  if (d.type === "Decorative" && d.slot) return decoPopover(name);
  if (d.type === "Mount" || d.type === "SurfMount") return toggleMount(name);
  switch (d.type) {
    case "UseOnTeam": return pickTeamTarget(name, d);
    case "Usable": return confirmUse(name, d);
    case "Ball": return showToast("Poké Balls are used during battle.");
    case "Rod": return selectRod(name);
    case "Pickaxe": return selectPickaxe(name);
    case "Map": closeAllFloats(); return showMap();
    case "Dex": closeAllFloats(); return togglePokedex();
    case "Currency": return showToast(`${name} is a currency — spend it at its shop.`);
    default: return showToast(`${name} can't be used yet.`);
  }
}

/** Select a fishing rod as the active (sticky) rod. Refuses with a self-only chat
 *  error if the player's Fishing level is below the rod's requirement. */
function selectRod(name: string) {
  const rod = ROD_BY_NAME[name];
  if (!rod) return showToast("Stand by water and press F to fish.");
  const lvl = fishingLevel();
  if (lvl < rod.reqLevel && !staffPass()) {
    addSystemLine([{ t: `You need Fishing Lv ${rod.reqLevel} to use the ${name}.`, c: "red" }], "system");
    return;
  }
  const first = firstRod(player.bag); // the first rod in the bag is the one F uses: put this one there
  if (first && first.name !== name) swapBagItems(name, first.name);
  addSystemLine([{ t: `${name} is now the first rod in your bag. Stand by water and press F to fish.`, c: "green" }], "system");
  refreshInventory();
}

/** Select a pickaxe as the active (sticky) mining tool. Refuses (self-only chat error)
 *  if the player's Mining level is below the pickaxe's requirement. */
function selectPickaxe(name: string) {
  const pick = PICK_BY_NAME[name];
  if (!pick) return showToast("Face a rock and press Space to mine.");
  const lvl = miningLevel();
  if (lvl < pick.reqLevel && !staffPass()) {
    addSystemLine([{ t: `You need Mining Lv ${pick.reqLevel} to use the ${name}.`, c: "red" }], "system");
    return;
  }
  const first = firstPick(player.bag);
  if (first && first.name !== name) swapBagItems(name, first.name);
  addSystemLine([{ t: `${name} is now the first pickaxe in your bag. Face a rock and press Space to mine.`, c: "green" }], "system");
  refreshInventory();
}

// --- Boxes, eggs and vouchers ---------------------------------------------------------------
// The SERVER opens them (server/src/boxes.ts): it takes the item from the stored bag, rolls, builds
// any Pokémon and stores the result, then answers with what came out. This asks, mirrors the answer
// into the local bag/party and says so. A special pull's global notice is sent by the server too.
let boxOpener: ((item: string) => Promise<any>) | null = null;
export function setBoxOpener(fn: (item: string) => Promise<any>) { boxOpener = fn; }
let openingBox = false;

function openOnServer(name: string, kind: BoxKind) {
  const run = async () => {
    if (!(player.bag[name] > 0)) return showToast(`You have no ${name}.`);
    if (!boxOpener) return showToast("You're offline.");
    if (openingBox) return;
    openingBox = true;
    saveNow(); // the server opens it from the STORED bag, so make sure that's current
    let r: any;
    try { r = await boxOpener(name); } finally { openingBox = false; }
    if (!r || r.error) return showToast(r?.error ?? "That couldn't be opened.", 2400);
    useItem(name);
    const items: { item: string; qty: number }[] = r.items ?? [];
    for (const it of items) addItem(it.item, it.qty);
    const won = items.map((it) => (it.qty > 1 ? `${it.qty}× ${it.item}` : it.item)).join(" + ");
    if (r.mon) {
      const toBox = player.party.length >= 6; // party full → it overflows to the PC box
      const disp = species(r.mon.species)?.name ?? r.mon.name;
      addToParty(r.mon as OwnedPokemon);
      refreshPartyBar();
      const what = `${r.shiny ? "a Shiny " : "a "}${disp}`, pc = toBox ? " (sent to your PC)" : "";
      if (r.jackpot) systemNote(`JACKPOT! You opened ${name} and got ${what} and the ${won}!${pc}`, "gold");
      else if (kind === "egg") systemNote(`Your ${name} hatched into ${what}!${pc}`, r.shiny ? "yellow" : "green");
      else systemNote(`You opened ${name} and got ${what}!${pc}`, r.shiny ? "yellow" : "green");
    } else if (r.jackpot) systemNote(`JACKPOT! You opened ${name} and won ${won}!`, "gold");
    else if (r.pity) systemNote(`Lucky number! Every few boxes brings a rare prize: you opened ${name} and got ${won}!`, "gold");
    else if (kind === "voucher") systemNote(`You redeemed the ${name} and received a ${won}!`, "green");
    else systemNote(`You opened ${name} and got ${won}.`, "green");
    refreshInventory();
  };
  if (kind === "voucher") return void run();
  confirmDialog(kind === "egg" ? `Hatch the ${name}?` : kind === "grant" ? `Open ${name}? You'll receive a random Pokémon!` : `Open ${name}?`, () => void run());
}

/** A present (a Gift / GiftMultiple / EventGiftUse item): the original's window. Open it yourself
 *  (if it can be opened), or tick "Send as Gift" and name a trainer; "Anonymous" hides your name
 *  from them. The server takes it from the stored bag and puts it in their Item Box. */
function showPresent(name: string) {
  const box = boxKind(name);
  document.getElementById("pn-present")?.remove();
  requestSocial();
  const have = () => player.bag[name] ?? 0;
  const pop = document.createElement("div");
  pop.id = "pn-present";
  pop.className = "pn-gift-pop pn-gift-fixed";
  const friends = () => socialState().friends.slice().sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)).slice(0, 12);
  pop.innerHTML = `<div class="pn-gift-card" role="dialog" aria-label="${escAttr(name)}">
      <div class="pn-gift-h"><b>🎁 ${escAttr(name)}</b><button class="pn-gift-x" data-x title="Close">✕</button></div>
      <div class="pn-gift-body"><div class="pn-gift-item">${iconHtml(name, "pn-mart2-icon")}<div><b>${escAttr(name)}</b><small>You have <span data-have>${have()}</span></small></div></div>
      ${box ? `<label class="pn-gift-l pn-gift-tick"><input type="checkbox" data-asgift> Send as Gift</label>` : ""}
      <div class="pn-gift-send-part"${box ? " hidden" : ""}>
        <label class="pn-gift-l">Who is it for?</label>
        <input class="pn-gift-in" maxlength="40" placeholder="Trainer name" autocomplete="off" spellcheck="false">
        <div class="pn-gift-friends"></div>
        <div class="pn-gift-row"><label class="pn-gift-l">How many?</label><input class="pn-gift-qty" type="number" min="1" max="${Math.max(1, Math.min(GIFT_MAX_QTY, have()))}" value="1"></div>
        <label class="pn-gift-l pn-gift-tick"><input type="checkbox" data-anon> Anonymous (they won't see your name)</label>
      </div>
      <div class="pn-gift-msg"></div>
      <div class="pn-gift-foot"><span></span><button class="pn-gift-cancel" data-x>Cancel</button><button class="pn-gift-send" data-send>${box ? "Open it" : "Send gift"}</button></div>
    </div></div>`;
  document.body.appendChild(pop);
  const input = pop.querySelector<HTMLInputElement>(".pn-gift-in")!;
  const qtyIn = pop.querySelector<HTMLInputElement>(".pn-gift-qty")!;
  const asGift = pop.querySelector<HTMLInputElement>("[data-asgift]");
  const anon = pop.querySelector<HTMLInputElement>("[data-anon]")!;
  const part = pop.querySelector<HTMLElement>(".pn-gift-send-part")!;
  const msg = pop.querySelector<HTMLElement>(".pn-gift-msg")!;
  const send = pop.querySelector<HTMLButtonElement>("[data-send]")!;
  const sending = () => !box || !!asGift?.checked;
  const timer = setInterval(() => { if (!pop.isConnected) return clearInterval(timer); paintFriends(); }, 1500);
  const close = () => { clearInterval(timer); pop.remove(); };
  const say = (text: string, bad: boolean) => { msg.textContent = text; msg.className = "pn-gift-msg " + (bad ? "bad" : "ok"); };
  const disarm = () => { delete send.dataset.armed; send.classList.remove("armed"); send.textContent = sending() ? "Send gift" : "Open it"; msg.textContent = ""; };
  const paintFriends = () => {
    const f = friends();
    pop.querySelector<HTMLElement>(".pn-gift-friends")!.innerHTML = f.length
      ? `<small>Friends:</small>${f.map((x) => `<button class="pn-gift-chip${x.name.toLowerCase() === input.value.trim().toLowerCase() ? " on" : ""}" data-pick="${escAttr(x.name)}"><i class="${x.online ? "on" : ""}"></i>${escAttr(x.name)}</button>`).join("")}`
      : "";
    pop.querySelectorAll<HTMLButtonElement>("[data-pick]").forEach((b) => (b.onclick = () => { input.value = b.dataset.pick!; disarm(); paintFriends(); input.focus(); }));
  };
  if (asGift) asGift.onchange = () => { part.hidden = !asGift.checked; disarm(); if (asGift.checked) input.focus(); };
  const go = async () => {
    if (!sending()) { close(); return openOnServer(name, box!); }
    const to = input.value.trim();
    const qty = Math.floor(Number(qtyIn.value) || 0);
    if (!to) { say("Type the trainer's name, or pick a friend.", true); return input.focus(); }
    if (to.toLowerCase() === player.name.toLowerCase()) return say('You cannot send a gift to yourself. Un-tick "Send as Gift" first', true);
    if (have() < 1) return say("You don't have any gifts to send!", true);
    if (qty < 1 || qty > have()) return say(`You can send between 1 and ${Math.min(GIFT_MAX_QTY, have())}.`, true);
    const what = qty > 1 ? `${qty}× ${name}` : name;
    if (send.dataset.armed !== `${to}|${qty}`) { send.dataset.armed = `${to}|${qty}`; send.textContent = `Send to ${to}?`; send.classList.add("armed"); return say(`Click again to send ${what} to ${to}${anon.checked ? ", anonymously" : ""}.`, false); }
    send.disabled = true; send.textContent = "Sending…";
    saveNow(); // the server takes it from the STORED bag
    const res = await sendPresent(name, to, qty, anon.checked);
    send.disabled = false;
    if (res.ok) {
      systemNote(`🎁 You sent ${what} to ${res.to ?? to}${res.anon ? " anonymously" : ""}! It's waiting in their Item Box${res.online ? "" : " for when they next log in"}.`, "green");
      refreshInventory();
      close();
    } else { disarm(); say(res.error || "The gift didn't go through.", true); }
  };
  input.oninput = () => { if (send.dataset.armed) disarm(); paintFriends(); };
  qtyIn.oninput = () => { if (send.dataset.armed) disarm(); };
  for (const e of ["keydown", "keyup", "keypress"]) pop.addEventListener(e, (ev) => {
    const k = ev as KeyboardEvent;
    k.stopPropagation(); // typing a name must not walk the trainer or open windows
    if (e === "keydown" && k.key === "Enter") void go();
    if (e === "keydown" && k.key === "Escape") close();
  });
  pop.addEventListener("mousedown", (ev) => { if (ev.target === pop) close(); });
  pop.querySelectorAll<HTMLElement>("[data-x]").forEach((b) => (b.onclick = close));
  send.onclick = () => void go();
  paintFriends();
}

/** Show today's roaming-legendary locations for a ticket (Eon → Latias/Latios, Lunar → lake
 *  trio). Locations rotate at 0:00 UTC and are the same for every player. Mew is NOT here: it has
 *  no ticket in this game — its island is shown on the ferry's Faraway Island row instead. */
function showRoamLocations(ticket: string) {
  const roamers = ROAMING_LEGENDARIES.filter((r) => r.ticket === ticket);
  if (!roamers.length) return;
  addSystemLine([{ t: `${ticket} — today's roaming legendaries:`, c: "gold" }], "system");
  for (const r of roamers) {
    const nm = species(r.species)?.name ?? r.species;
    addSystemLine([{ t: `  ${nm}: `, c: "blue" }, { t: dailyRoamMap(r.species) ?? "unknown", c: "white" }], "system");
  }
}

/** Item Bomb / Enhanced — a random item for you and for 9 / 49 random online trainers (server-run). */
function useItemBomb(name: string) {
  const enhanced = name.includes("Enhanced");
  const n = enhanced ? 49 : 9;
  confirmDialog(`Use the ${name}? It gives you and ${n} random online trainers a random item each — and earns you Philanthropist Points for the gift.`, () => {
    if (!useItem(name)) return showToast(`You have no ${name}.`);
    itemBombHandler?.(enhanced); refreshInventory();
    systemNote(`You set off an ${name}!`, "green");
  });
}
/** Portable PC — heals your party + opens storage, and (server) tells everyone on your map. */
function usePortablePC(name: string) {
  confirmDialog(`Use the ${name}? It heals your party and opens a PC that trainers here can use — and earns you ${PP_PORTABLE_PC.toLocaleString()} Philanthropist Points.`, () => {
    if (!useItem(name)) return showToast(`You have no ${name}.`);
    healParty(); refreshInventory();
    portablePCHandler?.(); // server broadcasts the map-wide notice
    systemNote("You set up a Portable PC and your party was healed to full.", "green");
    showStorage();
  });
}

// --- Achievements window (faithfully restored from the original) ---------------
// Auto-grants rewards on completion (retroactively) via runAchievementCheck; this
// window just presents status/progress. Status: green ✓ (done) / yellow ↗ (in
// progress) / red ✕ (not started), matching the original popup.
function achRewardIcons(a: Achievement): string {
  return a.rewards.map((r) =>
    `<span class="pn-ach-rw">${iconHtml(r.item, "pn-ach-rwimg")}<span class="pn-ach-rwq">${r.amount}</span></span>`).join("");
}
function achDetailHtml(a: Achievement): string {
  const prog = progressOf(a), req = a.requirement, st = statusOf(a);
  const pct = Math.max(0, Math.min(100, Math.round((prog / Math.max(1, req)) * 100)));
  return `
    <div class="pn-ach-dtop">
      <div class="pn-ach-dinfo"><b>${a.title}</b><span>${a.desc}</span></div>
      <div class="pn-ach-dprogwrap">
        <div class="pn-ach-dprog">${Math.min(prog, req).toLocaleString()}/${req.toLocaleString()}</div>
        <div class="pn-ach-dbar"><div class="pn-ach-dfill" style="width:${pct}%"></div></div>
        <div class="pn-ach-status ${st}"></div>
      </div>
    </div>
    <div class="pn-ach-drow"><span class="pn-ach-dlbl">Reward</span><span class="pn-ach-drewards">${achRewardIcons(a)}</span></div>`;
}
export function showAchievements() {
  runAchievementCheck(); // retroactive grants + chat notices for anything already earned
  if (!ACHIEVEMENTS.length) return showToast("Achievements are still loading…");
  const byId = (id: number) => ACHIEVEMENTS.find((a) => a.id === id) ?? ACHIEVEMENTS[0];
  let selId = ACHIEVEMENTS[0].id;
  const rowHtml = (a: Achievement) => `
    <div class="pn-ach-row" data-ach="${a.id}">
      <div class="pn-ach-cell pn-ach-cstatus"><div class="pn-ach-status ${statusOf(a)}"></div></div>
      <div class="pn-ach-cell pn-ach-cname">${a.title}</div>
      <div class="pn-ach-cell pn-ach-cdiff">${a.difficulty}</div>
      <div class="pn-ach-cell pn-ach-creward">${achRewardIcons(a)}</div>
    </div>`;
  const body = `
    <div class="pn-ach-grid">
      <div class="pn-ach-headrow">
        <div class="pn-ach-cell pn-ach-cstatus">Status</div>
        <div class="pn-ach-cell pn-ach-cname">Name</div>
        <div class="pn-ach-cell pn-ach-cdiff">Difficulty</div>
        <div class="pn-ach-cell pn-ach-creward">Reward</div>
      </div>
      <div class="pn-ach-list pn-scroll">${ACHIEVEMENTS.map(rowHtml).join("")}</div>
    </div>
    <div class="pn-ach-detail" id="pn-ach-detail"></div>`;
  const el = open(windowEl("Achievements", body), { onBgClick: true });
  el.querySelector(".pn-window")!.classList.add("pn-achwin");
  const listEl = el.querySelector(".pn-ach-list")!;
  const detailEl = el.querySelector("#pn-ach-detail")!;
  const select = (id: number) => {
    selId = id;
    listEl.querySelectorAll<HTMLElement>(".pn-ach-row").forEach((r) => r.classList.toggle("sel", +r.dataset.ach! === id));
    detailEl.innerHTML = achDetailHtml(byId(id));
  };
  el.querySelectorAll<HTMLElement>(".pn-ach-row").forEach((r) => (r.onclick = () => select(+r.dataset.ach!)));
  select(selId);
}

// Announce a completed achievement in chat (per the notifications-are-chat rule).
setAchievementNotifier((a) => {
  // Title on its own line, rewards on the line UNDERNEATH (cleaner than inline).
  addSystemLine([{ t: `Achievement unlocked: ${a.title}!`, c: "yellow" }], "system");
  const rewards = a.rewards.map((r) => `${r.amount}× ${r.item}`).join(", ");
  if (rewards) addSystemLine([{ t: `Reward: ${rewards}`, c: "green" }], "system");
});

/** Fossils Expert (Cinnabar Lab): revive a fossil Pokémon (Lv 5) from 100 of its shard.
 *  Shiny odds apply; a lead with Synchronize has a 50% chance to pass its nature. */
export function showFossilRevival() {
  const rows = Object.entries(FOSSIL_REVIVE).map(([shard, key]) => {
    const have = player.bag[shard] ?? 0;
    const nm = species(key)?.name ?? key;
    const ready = have >= FOSSIL_SHARDS_NEEDED;
    return `<div class="pn-fossil-row">
      <img class="pn-fossil-sp" src="${frontUrl(key)}" onerror="this.style.visibility='hidden'"/>
      <div class="pn-fossil-info"><b>${nm}</b><span class="${ready ? "ok" : ""}">${shard} ${have}/${FOSSIL_SHARDS_NEEDED}</span></div>
      <button class="pn-fossil-go" data-shard="${shard}" ${ready ? "" : "disabled"}>Revive</button>
    </div>`;
  }).join("");
  const el = open(windowEl("Fossils Expert", `<div class="pn-fossil-list pn-scroll">${rows}</div>`, `Collect ${FOSSIL_SHARDS_NEEDED} of a shard to extract its Fossil Pokémon.`), { onBgClick: true });
  el.querySelectorAll<HTMLButtonElement>(".pn-fossil-go").forEach((b) => (b.onclick = () => void reviveFossil(b.dataset.shard!)));
}
let monAsker: ((type: "revive" | "starter" | "altering", payload: Record<string, unknown>) => Promise<{ mon?: any; shiny?: boolean; until?: number; error?: string }>) | null = null;
export function setMonAsker(fn: NonNullable<typeof monAsker>) { monAsker = fn; }
let reviving = false;
/** The SERVER revives it (server/src/fossils.ts): it takes the shards from the stored bag, rolls the
 *  shiny, builds the Pokémon and announces a shiny one. This asks and mirrors the answer. */
async function reviveFossil(shard: string) {
  if (!FOSSIL_REVIVE[shard] || (player.bag[shard] ?? 0) < FOSSIL_SHARDS_NEEDED) return showToast(`You need ${FOSSIL_SHARDS_NEEDED} ${shard}.`);
  if (!monAsker) return showToast("You're offline.");
  if (reviving) return;
  reviving = true;
  saveNow(); // the server takes the shards from the STORED bag, so make sure that's current
  let r: { mon?: any; shiny?: boolean; error?: string };
  try { r = await monAsker("revive", { item: shard }); } finally { reviving = false; }
  if (r.error || !r.mon) return showToast(r.error ?? "The DNA couldn't be extracted.", 2400);
  useItem(shard, FOSSIL_SHARDS_NEEDED);
  const nm = species(r.mon.species)?.name ?? r.mon.name;
  const toBox = player.party.length >= 6;
  addToParty(r.mon as OwnedPokemon);
  refreshPartyBar();
  player.flags.add("revivedFossil"); runAchievementCheck(); // Archaeologist achievement
  refreshInventory();
  systemNote(`The DNA was extracted! You revived ${r.shiny ? "a Shiny " : "a "}${nm}!${toBox ? " (sent to your PC)" : ""}`, r.shiny ? "yellow" : "green");
  showFossilRevival(); // re-open with updated shard counts
}

/** GM ticket: redeem for N days of Gold Membership (server grants + sends the chat notice). */
function useGmTicket(name: string) {
  const days = gmTicketDays(name);
  if (days == null) return;
  confirmDialog(`Redeem ${name} for ${days} day${days === 1 ? "" : "s"} of Gold Membership?`, () => {
    if (!useItem(name)) return showToast(`You have no ${name}.`);
    redeemGmTicket(name); // server grants/extends GM + sends the "activated" chat notification
    refreshInventory();
  });
}

/** Honey / Shiny Lure: confirm, then spread a 1-hour, map-wide boost for everyone here.
 *  The success notice is GLOBAL (yellow) and broadcast by the server; locals only see
 *  the can't-use / already-active / out-of-stock cases. */
function useMapBoost(name: string) {
  const kind = name === "Shiny Lure" ? "lure" : "honey";
  confirmDialog(`Use ${name} here? It boosts ${kind === "lure" ? "shiny" : "rare-encounter"} rates for EVERYONE on this map for 1 hour — and earns you ${(kind === "lure" ? PP_LURE : PP_HONEY).toLocaleString()} Philanthropist Points.`, () => {
    const res = tryMapBoost(kind);
    if (res === "nomap") return systemNote("You can't use that right now.", "gray");
    if (res === "active") return systemNote(`A ${name} is already active on this map.`, "gray");
    if (!useItem(name)) return systemNote(`You have no ${name}.`, "red");
    refreshInventory();
  });
}

// Global blessing items → { which blessing, how many World-stacks it grants }.
const BLESSING_ITEMS: Record<string, { kind: "drop" | "world"; amount: number }> = {
  "Drop Rate Blessing": { kind: "drop", amount: 1 },
  "World Blessing": { kind: "world", amount: 1 },
  "Christmas Blessing": { kind: "world", amount: 1 },
  "Halloween Blessing": { kind: "world", amount: 1 },
};
/** Why a blessing can't be used right now (else null): Drop Rate can't stack; World caps at 20. */
function blessingBlocked(kind: "drop" | "world"): string | null {
  if (kind === "drop" && dropBlessingActive()) return "A Drop Rate Blessing is already active — it can't be stacked.";
  if (kind === "world" && worldBlessingStacks() >= 20) return "The World Blessing is already at its cap (+100%).";
  return null;
}
/** Blessing item: confirm, consume, activate the GLOBAL 1-hour blessing for everyone (only
 *  the activator sees the chat note). Won't consume if it's already active / at cap. */
function useBlessingItem(name: string) {
  const b = BLESSING_ITEMS[name];
  const pre = blessingBlocked(b.kind);
  if (pre) return systemNote(pre, "gray"); // don't even prompt if it can't be used
  const desc = b.kind === "drop"
    ? "It DOUBLES item drop rates for EVERY player in the game for 1 hour."
    : `It grants +${b.amount * 5}% EXP to EVERY player in the game for 1 hour (World Blessings stack up to +100%).`;
  confirmDialog(`Use ${name}? ${desc}`, () => {
    const now = blessingBlocked(b.kind); // re-check (state may have changed during the dialog)
    if (now) return systemNote(now, "gray");
    if (!useItem(name)) return systemNote(`You have no ${name}.`, "red");
    useBlessing(b.kind, b.amount);
    systemNote(b.kind === "drop"
      ? `You activated a ${name}! Item drop rates are doubled for everyone for 1 hour.`
      : `You activated a ${name}! +${b.amount * 5}% EXP for everyone for 1 hour.`, "green");
    refreshInventory();
  });
}

const HEAL: Record<string, number> = {
  "Potion": 20, "Super Potion": 60, "Hyper Potion": 120, "Max Potion": 9999, "Full Restore": 9999,
  "Fresh Water": 50, "Soda Pop": 60, "Lemonade": 80, "Moomoo Milk": 100,
};
const VITAMIN: Record<string, StatKey> = {
  "HP Up": "hp", "Protein": "atk", "Iron": "def", "Calcium": "spa", "Zinc": "spd", "Carbos": "spe",
};
// Stat prefix (from the crafted "<Stat> IV Deductor / <Stat> IV Reset" items) → StatKey.
const IV_STAT: Record<string, StatKey> = {
  HP: "hp", Attack: "atk", Defense: "def", "Special Attack": "spa", "Special Defense": "spd", Speed: "spe",
};
// Repel family → the number of encounter-free steps it grants.
const REPEL_STEPS: Record<string, number> = { Repel: 100, "Max Repel": 250, "Ultra Repel": 2500 }; // the original's: 100 / 250 / 2,500
/** ⚠ BERRIES ARE GONE (user's call, 2026-07-12), and the status-cure berries were the ONLY thing
 *  that cured a status outside a Pokémon Center. So FULL RESTORE now does what it does in the
 *  mainline games: heals to full AND cures the status. ⚠ TWIN of server/src/items.ts — keep them
 *  identical, the server re-validates every item use. */
const CURES_STATUS = "Full Restore";
export const STATUS_FULL: Record<string, string> = { brn: "burn", psn: "poison", tox: "bad poison", par: "paralysis", slp: "sleep", frz: "freeze" };
const PP_RESTORE = new Set(["Ether", "Max Ether", "Elixir", "Max Elixir", "PP Up", "PP Max"]);

/** Generic "which Pokémon?" picker over the party (own overlay; leaves windows open).
 *  `opts.ineligible(mon)` may return a short reason string (e.g. "Can't learn") for a
 *  Pokémon that can't be chosen: its row is shown greyed-out with that reason as a badge
 *  and is not selectable — so the player can SEE, up front, which picks are unavailable. */
function partyPicker(
  title: string,
  onPick: (mon: OwnedPokemon) => void,
  opts?: { ineligible?: (mon: OwnedPokemon) => string | null | undefined },
) {
  if (!player.party.length) return showToast("You have no Pokémon.");
  const reasons = player.party.map((p) => opts?.ineligible?.(p) || null);
  const ov = document.createElement("div");
  ov.className = "pn-picker";
  ov.innerHTML = `<div class="pn-picker-box">
    <div class="pn-picker-title">${title}</div>
    <div class="pn-picker-list">${player.party.map((p, i) => {
      const off = reasons[i];
      return `<button class="pn-picker-row${off ? " pn-picker-off" : ""}" data-i="${i}"${off ? " disabled aria-disabled=\"true\"" : ""}>
        <img src="${frontUrl(p.species, p.shiny, p.form)}" onerror="this.style.visibility='hidden'"/>
        <span class="pn-picker-name">${sTag(p.shiny)}${p.name} <small>Lv ${p.level}</small>${p.heldItem ? `<small class="pn-picker-held">holding ${p.heldItem}</small>` : ""}</span>
        ${off
          ? `<span class="pn-picker-badge">${off}</span>`
          : `<span class="pn-picker-hp ${p.hp <= 0 ? "fnt" : ""}">${p.hp}/${p.maxHp} HP</span>`}</button>`;
    }).join("")}</div>
    <button class="pn-picker-cancel">Cancel</button></div>`;
  document.body.appendChild(ov);
  const done = () => ov.remove();
  ov.querySelector(".pn-picker-cancel")!.addEventListener("click", done);
  ov.addEventListener("click", (e) => { if (e.target === ov) done(); });
  ov.querySelectorAll<HTMLElement>(".pn-picker-row").forEach((el) => (el.onclick = () => {
    const i = Number(el.dataset.i);
    if (reasons[i]) return; // ineligible — not selectable
    done(); onPick(player.party[i]);
  }));
}

/** The abilities an Ability Capsule could switch a Pokémon TO — its species' other unique
 *  ability slots (0/1/Hidden) minus the one it already has. Empty = nothing to change to. */
function abilitySwitchOptions(mon: OwnedPokemon): string[] {
  const ab = (species(mon.species) as any)?.abilities;
  const slots = ab ? [...new Set([ab["0"], ab["1"], ab["H"]].filter(Boolean) as string[])] : [];
  const current = effectiveAbility(mon) ?? slots[0];
  return slots.filter((a) => a !== current);
}

/** Ability Capsule: change a party Pokémon's ability to a random OTHER one from its species'
 *  slots (0/1/Hidden). 3 abilities → 50/50 among the two others; 2 → the other; 1 → no change.
 *  Pokémon with only one possible ability (e.g. Mewtwo) are greyed out and unselectable. */
function useAbilityCapsule(name: string) {
  partyPicker(`Use the ${name} on which Pokémon?`, (mon) => {
    const others = abilitySwitchOptions(mon);
    if (!others.length) return showToast(`${mon.name} has only one Ability — nothing to change.`);
    // Which one is the SERVER's roll (server/src/intents.ts): it answers with the party, and the line
    // naming the new Ability. This guess only stands in until then.
    mon.ability = others[Math.floor(Math.random() * others.length)]; // 3 abilities → 50/50; 2 → the other
    useItem(name);
    sendIntent({ kind: "item:use", uid: mon.uid, item: name });
    scheduleSaveLite(); refreshInventory(); refreshPartyBar();
    systemNote(`You used the ${name} on ${mon.name}.`, "green");
  }, {
    // Grey out (and block) Pokémon with only one possible ability — nothing to switch to.
    ineligible: (mon) => (abilitySwitchOptions(mon).length ? null : "Only 1 Ability"),
  });
}

/** Amnesia Potion (the original's): a Pokémon forgets one of its active moves and is left with
 *  fewer. The move stays in its Move Bank, so it can be put back from the summary screen. */
function useAmnesiaPotion(name: string) {
  partyPicker(`Use the ${name} on which Pokémon?`, (mon) => {
    if (mon.moves.length < 2) return showToast(`${mon.name} can't forget its only move.`);
    forgetMovePicker(mon, "", (slot) => {
      const [gone] = mon.moves.splice(slot, 1);
      if (!gone) return;
      keepInBank(mon, gone.id); // it stays in the Move Bank
      useItem(name);
      sendIntent({ kind: "item:forget", uid: mon.uid, item: name, slot });
      scheduleSaveLite(); refreshInventory(); refreshPartyBar();
      systemNote(`${mon.name} forgot ${moveName(gone.id)}.`, "green");
    });
  }, { ineligible: (mon) => (mon.moves.length < 2 ? "Only 1 move" : null) });
}

/** Repel / Max Repel / Ultra Repel — no wild encounters for N steps (WorldScene counts them). */
function useRepel(name: string) {
  if (!repelHandler) return showToast("You can't use that here.");
  const steps = REPEL_STEPS[name];
  spendItem(name); repelHandler(steps); refreshInventory();
  systemNote(`You used a ${name} — wild Pokémon will keep away for ${steps} steps.`, "green");
}

/** Amie Stone — evolves Eevee into Sylveon (the game's custom Sylveon trigger). */
function useAmieStone(name: string) {
  partyPicker(`Use the ${name} on which Pokémon?`, async (mon) => {
    if (mon.species !== "eevee") return showToast(`The ${name} has no effect on ${mon.name}.`);
    if (await evolveFlow(mon, "sylveon")) { useItem(name); sendIntent({ kind: "mon:evolve", uid: mon.uid, to: "sylveon", item: name, ability: mon.ability }); scheduleSaveLite(); refreshInventory(); refreshPartyBar(); }
  });
}

/** Appearance Reset — re-open character creation, then apply + save the new look. */
async function useAppearanceReset(name: string) {
  const app = await runCharacterCreation((player.appearance as any)?.gender ?? "Male").catch(() => null);
  if (!app) return; // cancelled
  player.appearance = app;
  (window as any).PP_APPEARANCE = encodeAppearance(app);
  spendItem(name); saveNow(); refreshInventory();
  appearanceRebuild?.();
  systemNote("Your appearance has been updated!", "green");
}

function pickTeamTarget(name: string, d: ItemDef) {
  // For an evolution item, grey out (and block) party members it can't evolve — so the
  // player sees at a glance which Pokémon the item works on. Same eligibility as the
  // evolve itself (evolutionTarget null = no effect, incl. an Everstone holder).
  const evoIneligible = isEvoItem(name)
    ? { ineligible: (mon: OwnedPokemon) => evolutionTarget(mon, { kind: "item", item: name }) ? null : "No effect" }
    : undefined;
  partyPicker(`Use ${name} on which Pokémon?`, (mon) => {
    const msg = applyTeamItem(name, d, mon);
    // 3f shadow mirror: send item:use for non-evo items here (server re-validates, so a
    // no-op like "already full HP" stays consistent). Evolution sends inside its confirm.
    if (!isEvoItem(name)) sendIntent({ kind: "item:use", uid: mon.uid, item: name });
    if (msg) showToast(msg); // evolution items show their own screen instead (empty msg)
    refreshPartyBar(); refreshInventory();
  }, evoIneligible);
}

// --- TM / HM teaching ------------------------------------------------------
// Items are named "TMxx - Move" / "HMxx - Move" / "HM - Move"; a species can learn
// the move if its original learnset has an "M" (machine) code for it.

/** The move name carried by a TM/HM item, or null if it isn't one. */
function tmMoveName(itemName: string): string | null {
  const m = /^(?:TM|HM)\d* - (.+)$/.exec(itemName);
  return m ? m[1] : null;
}

function teachTM(name: string) {
  const moveDisp = tmMoveName(name);
  if (!moveDisp) return showToast(`${name} can't be used.`);
  const moveId = moveIdFromName(moveDisp);
  if (!moveId) return showToast(`${moveDisp} isn't a known move.`);
  const consumable = !!itemDef(name)?.consumable;
  partyPicker(`Teach ${moveDisp} to which Pokémon?`, (mon) => {
    if (!canLearnByTM(mon.species, moveId)) return showToast(`${mon.name} can't learn ${moveDisp}.`);
    if (mon.moves.some((mv) => mv.id === moveId)) return showToast(`${mon.name} already knows ${moveDisp}.`);
    // (rows below are already filtered by the `ineligible` predicate — these are just guards.)
    const teach = (slot?: number) => {
      const forgot = slot != null ? moveName(mon.moves[slot].id) : null;
      if (slot != null) { keepInBank(mon, mon.moves[slot]?.id); mon.moves[slot] = moveSlot(moveId); } else mon.moves.push(moveSlot(moveId));
      if (consumable) useItem(name);
      sendIntent({ kind: "item:teach", uid: mon.uid, item: name, forgetSlot: slot }); // 3f shadow mirror
      scheduleSaveLite(); refreshInventory();
      systemNote(forgot ? `${mon.name} forgot ${forgot} and learned ${moveDisp}!` : `${mon.name} learned ${moveDisp}!`);
    };
    if (mon.moves.length < 4) return teach();
    forgetMovePicker(mon, moveDisp, teach); // already knows 4 — choose one to replace
  }, {
    // Grey out (and block) party members that can't take this TM/HM: species that can't
    // learn it, or that already know the move.
    ineligible: (mon) =>
      !canLearnByTM(mon.species, moveId) ? "Can't learn"
        : mon.moves.some((mv) => mv.id === moveId) ? "Already learned"
          : null,
  });
}

/** Pick which of a full (4-move) set to replace when teaching a new move, or (with no `learning`)
 *  which move an Amnesia Potion takes away. */
function forgetMovePicker(mon: OwnedPokemon, learning: string, onForget: (slot: number) => void) {
  const ov = document.createElement("div");
  ov.className = "pn-picker";
  const rows = mon.moves.map((m, i) => {
    const md = moveData(m.id);
    return `<button class="pn-forget-row" data-slot="${i}"><span>${moveName(m.id)}</span><small>${md?.type ?? ""}</small></button>`;
  }).join("");
  ov.innerHTML = `<div class="pn-picker-box">
    <div class="pn-picker-title">${learning ? `${mon.name} wants to learn ${learning}` : `${mon.name} will forget a move`}<small style="display:block;opacity:.6;font-weight:600">Which move should be forgotten?</small></div>
    <div class="pn-forget-list">${rows}</div>
    <button class="pn-picker-cancel">${learning ? `Don't learn ${learning}` : "Cancel"}</button></div>`;
  document.body.appendChild(ov);
  ov.querySelectorAll<HTMLElement>("[data-slot]").forEach((b) =>
    b.addEventListener("click", () => { ov.remove(); onForget(Number(b.dataset.slot)); }));
  ov.querySelector(".pn-picker-cancel")!.addEventListener("click", () => ov.remove());
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
}

// --- Move teaching: tickets (bag) + move-tutor NPCs ------------------------
// The original taught egg/tutor/event/transfer/pre-evo/relearn moves either by a
// consumable ticket OR by talking to a Move Tutor NPC. Both share one flow: read
// the Pokémon's learnset, filter by source, charge a cost, and teach a chosen move.

type MoveCost = { kind: "ticket"; item: string } | { kind: "money"; amount: number } | { kind: "free" };
const costOk = (c: MoveCost) => c.kind === "ticket" ? (player.bag[c.item] ?? 0) >= 1 : c.kind === "money" ? player.money >= c.amount : true;
// A ticket leaves the bag here; the Pre-Evo tutor's money is taken by the server with the move
// (it answers with the new balance).
const payCost = (c: MoveCost) => { if (c.kind === "ticket") useItem(c.item); };

/** The move-tutor NPC custom functions → their teaching config (source + cost). */
export function isMoveTutorNpc(fn?: string): boolean { return !!fn && /movetutor/i.test(fn); }
export function runMoveTutor(fn: string) {
  switch (fn) {
    case "npcClanWarEggMoveTutor":
      return openMoveTeacher({ title: "Teach an egg move to which Pokémon?", label: "egg move", movesFor: (m) => tutorOfferFor("egg", m).moves, cost: { kind: "ticket", item: "Egg Move Ticket" } });
    case "npcClanWarMoveTutor":
      return openMoveTeacher({ title: "Teach a tutor move to which Pokémon?", label: "tutor move", movesFor: (m) => tutorOfferFor("tutor", m).moves, cost: { kind: "ticket", item: "Tutor Move Ticket" } });
    case "npcEventMoveTutor":
      return openMoveTeacher({ title: "Teach an event move to which Pokémon?", label: "event move", movesFor: (m) => tutorOfferFor("event", m).moves, cost: { kind: "ticket", item: "Event Move Ticket" } });
    case "npcTransferMoveTutor":
      return openMoveTeacher({ title: "Teach a transfer move to which Pokémon?", label: "transfer move", movesFor: (m) => tutorOfferFor("transfer", m).moves, cost: { kind: "ticket", item: "Transfer Move Ticket" },
        // "Generation 1+2 Transfer moves MUST have their hidden ability", 3+4 must not.
        note: (m) => { const b = tutorOfferFor("transfer", m).blocked; const h = b.filter((x) => x.needs === "hidden").length, p = b.length - h;
          return h ? `${h} more transfer move${h === 1 ? " needs" : "s need"} a ${m.name} with its hidden ability.` : p ? `${p} more transfer move${p === 1 ? "" : "s"} can't be taught to a ${m.name} with its hidden ability.` : ""; } });
    case "npcMoveTutor": // Move Relearner — free relearn of a forgotten level-up move
      return openMoveTeacher({ title: "Which Pokémon should recall a move?", label: "move", movesFor: (m) => learnsetUpTo(m.species, m.level).map((x) => x.id), cost: { kind: "free" } });
    case "npcPreEvoMoveTutor": // Pre-Evo Move Tutor — $50,000 for a pre-evolution move
      return openMoveTeacher({ title: "Which Pokémon should learn a pre-evolution move?", label: "pre-evolution move", movesFor: (m) => tutorOfferFor("preevo", m).moves, cost: { kind: "money", amount: PRE_EVO_FEE } });
  }
}

function openMoveTeacher(opts: { title: string; label: string; movesFor: (m: OwnedPokemon) => string[]; cost: MoveCost; note?: (m: OwnedPokemon) => string }) {
  partyPicker(opts.title, (mon) => {
    if (!costOk(opts.cost)) {
      const c = opts.cost;
      return showToast(c.kind === "ticket" ? `You need a ${c.item} for that.` : c.kind === "money" ? `You can't afford that ($${c.amount.toLocaleString()}).` : "That can't be done.");
    }
    const moves = opts.movesFor(mon).filter((id) => !mon.moves.some((m) => m.id === id));
    const note = opts.note?.(mon);
    if (note) systemNote(note);
    if (!moves.length) return showToast(`${mon.name} has no new ${opts.label}s to learn.`);
    moveTeachPicker(mon, opts.label, moves, opts.cost);
  });
}

/** Grid of available moves to teach; on pick, charge the cost and teach it. */
function moveTeachPicker(mon: OwnedPokemon, label: string, moveIds: string[], cost: MoveCost) {
  const ov = document.createElement("div");
  ov.className = "pn-picker";
  const rows = moveIds.map((id) => {
    const md = moveData(id);
    const meta = `${md?.type ?? ""}${md && md.basePower ? " · " + md.basePower : ""}`;
    return `<button class="pn-forget-row" data-id="${id}"><span>${moveName(id)}</span><small>${meta}</small></button>`;
  }).join("");
  const priceTag = cost.kind === "ticket" ? ` · 1 ${cost.item}` : cost.kind === "money" ? ` · $${cost.amount.toLocaleString()}` : "";
  ov.innerHTML = `<div class="pn-picker-box">
    <div class="pn-picker-title">Teach ${mon.name} which ${label}?<small style="display:block;opacity:.6;font-weight:600">${moveIds.length} available${priceTag}</small></div>
    <div class="pn-forget-list pn-scroll">${rows}</div>
    <button class="pn-picker-cancel">Cancel</button></div>`;
  document.body.appendChild(ov);
  const learn = (moveId: string) => {
    ov.remove();
    if (!costOk(cost)) return showToast("You can no longer afford that.");
    const disp = moveName(moveId);
    const finish = (slot?: number) => {
      const forgot = slot != null ? moveName(mon.moves[slot].id) : null;
      if (slot != null) { keepInBank(mon, mon.moves[slot]?.id); mon.moves[slot] = moveSlot(moveId); } else mon.moves.push(moveSlot(moveId));
      payCost(cost); scheduleSaveLite(); refreshInventory(); refreshPartyBar();
      // The server checks the move against that tutor's list, and takes the ticket or the fee.
      if (cost.kind === "money") player.money = Math.max(0, player.money - cost.amount); // its answer carries the real balance
      sendIntent({ kind: "move:tutor", uid: mon.uid, moveId, ticket: cost.kind === "ticket" ? cost.item : undefined, forgetSlot: slot });
      systemNote(forgot ? `${mon.name} forgot ${forgot} and learned ${disp}!` : `${mon.name} learned ${disp}!`);
    };
    if (mon.moves.length < 4) finish(); else forgetMovePicker(mon, disp, finish);
  };
  ov.querySelectorAll<HTMLElement>("[data-id]").forEach((b) => b.addEventListener("click", () => learn(b.dataset.id!)));
  ov.querySelector(".pn-picker-cancel")!.addEventListener("click", () => ov.remove());
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
}

/** Give a held item to a party Pokémon (mega stones too). Swaps the previous
 *  held item back into the bag, like the original. */
function giveHeldItem(name: string) {
  partyPicker(`Give ${name} to which Pokémon?`, (mon) => {
    if (mon.heldItem === name) return showToast(`${mon.name} is already holding ${name}.`);
    if (!useItem(name)) return showToast(`You have no ${name}.`);
    const prev = mon.heldItem;
    if (prev) addItem(prev, 1); // old held item returns to the bag
    mon.heldItem = name;
    sendIntent({ kind: "item:give-held", uid: mon.uid, item: name }); // 3f shadow mirror
    scheduleSaveLite();
    showToast(prev ? `${mon.name}'s ${prev} was swapped for ${name}.` : `${mon.name} is now holding ${name}.`);
    refreshInventory();
  });
}

function applyTeamItem(name: string, d: ItemDef, mon: OwnedPokemon): string {
  const consume = () => { if (d.consumable) useItem(name); };
  // Evolution stones / items: show the evolution screen; consume only if it evolves
  // (Cancel keeps the item). Wrong target → "won't have any effect" (like the original).
  if (isEvoItem(name)) {
    const target = evolutionTarget(mon, { kind: "item", item: name });
    if (!target) return `It won't have any effect on ${mon.name}.`;
    void evolveFlow(mon, target).then((evolved) => { if (evolved) { useItem(name); sendIntent({ kind: "item:use", uid: mon.uid, item: name, ability: mon.ability }); } refreshPartyBar(); refreshInventory(); });
    return ""; // the evolution screen handles all messaging
  }
  if (name in HEAL) {
    if (mon.hp <= 0) return `${mon.name} has fainted — revive it first.`;
    // Full Restore is the only status cure now the berries are gone, so it is worth using on a
    // Pokémon that is merely poisoned/paralysed at full HP — every other heal still is not.
    const was = name === CURES_STATUS ? (mon.status ?? "") : "";
    if (mon.hp >= mon.maxHp && !was) return `${mon.name} is already at full HP.`;
    mon.hp = Math.min(mon.maxHp, mon.hp + HEAL[name]); consume(); scheduleSaveLite();
    if (!was) return `${mon.name} recovered HP.`;
    mon.status = "";
    return `${mon.name} recovered HP and its ${STATUS_FULL[was] ?? "status"} was cured!`;
  }
  // Flawed Revive: a fainted Pokemon back at 1 HP. Endurance Potion: a healthy one down to 1 HP.
  if (/^Flawed Revive/.test(name)) {
    if (mon.hp > 0) return `${mon.name} doesn't need reviving.`;
    mon.hp = 1; consume(); scheduleSaveLite();
    return `${mon.name} was revived with 1 HP!`;
  }
  if (/^Endurance Potion/.test(name)) {
    if (mon.hp <= 1) return `It won't have any effect on ${mon.name}.`;
    mon.hp = 1; consume(); scheduleSaveLite();
    return `${mon.name} was brought down to 1 HP.`;
  }
  if (name === "Revive" || name === "Max Revive") {
    if (mon.hp > 0) return `${mon.name} doesn't need reviving.`;
    mon.hp = name === "Max Revive" ? mon.maxHp : Math.ceil(mon.maxHp / 2); consume(); scheduleSaveLite();
    return `${mon.name} was revived!`;
  }
  if (name === "Rare Candy") {
    if (mon.level >= 100) return `${mon.name} is already Lv 100.`;
    mon.level++; mon.exp = expForLevel(mon.level); recalcMaxHp(mon); mon.hp = mon.maxHp;
    addHappiness(mon, "levelUp"); // a Rare Candy is a level-up, and pays happiness like one
    consume(); scheduleSaveLite();
    return `${mon.name} grew to Lv ${mon.level}!`;
  }
  if (name in VITAMIN) { gainEvs(mon, VITAMIN[name], 10); recalcMaxHp(mon); addHappiness(mon, "vitamin"); consume(); scheduleSaveLite(); return `${mon.name}'s base points rose!`; }
  if (name.startsWith("EV Reset")) { mon.evs = emptyEvs(); recalcMaxHp(mon); consume(); scheduleSaveLite(); return `${mon.name}'s effort values were reset to 0.`; }
  // IV Reset (whole team) — randomize all 6 IVs. (Stat resets like "HP IV Reset" are handled below.)
  if (name.startsWith("IV Reset")) { mon.ivs = rollIvs(); recalcMaxHp(mon); consume(); scheduleSaveLite(); systemNote(`${mon.name}'s IVs were randomized!`, "green"); return ""; }
  // Stat IV items: "<Stat> IV Deductor" lowers that IV by 1; "<Stat> IV Reset" re-rolls just that IV.
  const ivm = /^(HP|Attack|Defense|Special Attack|Special Defense|Speed) IV (Deductor|Reset)$/.exec(name.replace(/\s*\(untradeable\)$/i, ""));
  if (ivm) {
    if (!mon.ivs) mon.ivs = rollIvs();
    const st = IV_STAT[ivm[1]];
    if (ivm[2] === "Deductor") { mon.ivs[st] = Math.max(0, mon.ivs[st] - 1); systemNote(`${mon.name}'s ${ivm[1]} IV dropped to ${mon.ivs[st]}.`, "green"); }
    else { mon.ivs[st] = Math.floor(Math.random() * 32); systemNote(`${mon.name}'s ${ivm[1]} IV was randomized to ${mon.ivs[st]}.`, "green"); }
    recalcMaxHp(mon); consume(); scheduleSaveLite(); return "";
  }
  if (PP_RESTORE.has(name)) { for (const m of mon.moves) m.pp = m.maxPp; consume(); scheduleSaveLite(); return `${mon.name}'s PP was restored.`; }
  return `${name} has no effect yet.`; // not consumed
}

// --- decoratives (wear / take off / dye) — shown on the paperdoll avatar ------

/** Equip or take off a decorative (one per slot). Decos aren't consumed — they
 *  stay in the bag; the avatar just shows them. */
/** A full-body outfit replaces the whole base look — costumes and onesies. */
function isFullBodyDeco(slot: string, id: number): boolean {
  return slot === "costume" || !!decoDef(id)?.fullBody;
}

function equipDeco(name: string) {
  const d = itemDef(name);
  if (!d?.slot) return showToast(`${name} can't be worn.`);
  if (!player.appearance) player.appearance = defaultAppearance();
  const decos = player.appearance.decos ?? (player.appearance.decos = {});
  const cur = decos[d.slot];
  if (cur && cur.id === d.id) { delete decos[d.slot]; showToast(`Took off ${name}.`); }
  else {
    // Full-body outfits (costumes + onesies) are mutually exclusive even across
    // slots — wearing one removes any other full-body outfit you have on.
    if (isFullBodyDeco(d.slot, d.id)) {
      for (const slot of Object.keys(decos)) {
        if (slot !== d.slot && isFullBodyDeco(slot, decos[slot].id)) delete decos[slot];
      }
    }
    // Re-apply a previously purchased dye (it's bound to the item, not the worn slot).
    decos[d.slot] = { id: d.id, ...(player.decoDye[name] ? { dye: [...player.decoDye[name]] as RGB } : {}) };
    showToast(`Now wearing ${name}.`);
  }
  saveNow();
  appearanceRebuild?.();
  refreshInventory();
}

/** Is this item currently equipped/active (deco worn, or active mount)? */
function isEquipped(name: string): boolean {
  const d = itemDef(name);
  if (!d) return false;
  if (d.type === "Mount") return player.mount === name;
  if (d.type === "SurfMount") return player.surfMount === name;
  if (d.type === "Decorative" && d.slot) return player.appearance?.decos?.[d.slot]?.id === d.id;
  return false;
}

/** Activate a mount. Land mounts (Mount) and surf mounts (SurfMount) are TWO
 *  independent slots — you can have one of each active at once. Equipping a new
 *  mount replaces the one in ITS OWN slot only; the other slot is untouched.
 *  Land mounts show on land (1.5x speed); surf mounts show while surfing. */
/** Hotkey (B): if already riding a land mount, dismount and walk; otherwise equip a
 *  RANDOM land mount from the bag and ride it. (Surf mounts are a separate slot.) */
/** The B hotkey: dismount if riding, otherwise get back on the mount you were LAST riding.
 *  Only falls back to a random one when there's nothing to remember — a first ride, or a
 *  remembered mount you no longer own (sold, traded). */
export function toggleRandomMount() {
  if (player.mount) { toggleMount(player.mount); return; } // riding → dismount, start walking
  if (mountAllowedProvider && !mountAllowedProvider()) return showToast("You can't ride that inside.");
  const owned = Object.keys(player.bag).filter((n) => (player.bag[n] ?? 0) > 0 && itemDef(n)?.type === "Mount");
  if (!owned.length) return showToast("You don't own any mounts.");
  const last = player.lastMount && owned.includes(player.lastMount) ? player.lastMount : null;
  toggleMount(last ?? owned[Math.floor(Math.random() * owned.length)]);
}

function toggleMount(name: string) {
  const surf = itemDef(name)?.type === "SurfMount";
  const slot = surf ? "surfMount" : "mount";
  const kind = surf ? "surf mount" : "mount";
  // Mounting (not dismounting) a LAND mount is refused inside a building.
  // Surf mounts are untouched — you can't surf indoors anyway.
  if (!surf && player[slot] !== name && mountAllowedProvider && !mountAllowedProvider()) {
    return showToast("You can't ride that inside.");
  }
  if (player[slot] === name) { player[slot] = undefined; showToast(`Put away ${name}.`); }
  else {
    player[slot] = name;
    // Remember the LAND mount so the B hotkey puts you back on this one. Set here rather than
    // in the hotkey, so riding a mount from the bag counts as "last used" too — B should bring
    // back whatever you actually rode last, however you got on it. (Dismounting doesn't clear
    // it: that's the whole point — B is what gets you back on.)
    if (!surf) player.lastMount = name;
    showToast(`${name} is now your active ${kind}.`);
  }
  saveNow();
  refreshInventory();
}

function decoPopover(name: string) {
  const d = itemDef(name);
  if (!d?.slot) return showToast(`${name} can't be worn.`);
  const equipped = () => player.appearance?.decos?.[d.slot!]?.id === d.id;
  // The Dye button works whenever a Dye is in the bag (the owner, 2026-12-31): it used to need the
  // item to be worn first, which read as a dead button. Dyeing an item that is not worn puts it on.
  const hasDye = () => ["Dye", "Dye (untradeable)"].some((n) => (player.bag[n] ?? 0) > 0);
  const ov = document.createElement("div");
  ov.className = "pn-picker";
  const render = () => {
    ov.innerHTML = `<div class="pn-picker-box">
      <div class="pn-picker-title">${name}<small style="display:block;opacity:.6;font-weight:600">${capw(d.slot!)}${d.dyable ? " · dyable" : ""}</small></div>
      <div class="pn-confirm-row">
        <button class="pn-cbtn yes" data-eq>${equipped() ? "Take off" : "Wear"}</button>
        ${d.dyable ? `<button class="pn-cbtn" data-dye ${hasDye() ? "" : `disabled title="You need a Dye in your bag"`}>Dye</button>` : ""}
      </div>
      <button class="pn-picker-cancel">Close</button></div>`;
    ov.querySelector("[data-eq]")!.addEventListener("click", () => { equipDeco(name); render(); });
    ov.querySelector("[data-dye]")?.addEventListener("click", () => { ov.remove(); dyeDialog(name); });
    ov.querySelector(".pn-picker-cancel")!.addEventListener("click", () => ov.remove());
  };
  render();
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
}

const toHex = (c: RGB) => "#" + c.map((v) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, "0")).join("");
const fromHex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0) as RGB;

/** Change a worn dyable decorative's colour. Faithful to the original: it CONSUMES a
 *  "Dye" item (one-time use) and the dyed deco becomes untradeable (tracked in
 *  player.decoDye). Shows a LIVE paperdoll of your character wearing the deco in the
 *  chosen colour (colour picker + RGB sliders); the real look isn't touched until you
 *  Apply, which commits + spends the Dye. Cancel changes nothing. */
function dyeDialog(name: string) {
  const d = itemDef(name);
  if (!d?.slot) return;
  const slot = d.slot;
  const dyeItem = ["Dye", "Dye (untradeable)"].find((n) => (player.bag[n] ?? 0) > 0);
  if (!dyeItem) return showToast("You need a Dye to change its colour.");
  const app = player.appearance ?? (player.appearance = defaultAppearance());
  const committed: RGB | undefined = player.decoDye[name] ? [...player.decoDye[name]] as RGB : undefined;
  const rgb: RGB = (committed ? [...committed] : [255, 255, 255]) as RGB;
  // A CLONE so the previewed colour never touches the real avatar until Apply.
  const previewApp: Appearance = { ...app, decos: { ...(app.decos ?? {}) } };
  const ov = document.createElement("div");
  ov.className = "pn-picker";
  ov.innerHTML = `<div class="pn-picker-box pn-dye-box">
    <div class="pn-picker-title">Dye ${name}<small style="display:block;opacity:.6;font-weight:600">Uses 1 ${dyeItem} · dyed items are untradeable</small></div>
    <div class="pn-dye-preview"><canvas class="pn-dye-doll"></canvas></div>
    <div class="pn-dye-controls">
      <input type="color" class="pn-dye-picker" value="${toHex(rgb)}" title="Pick a colour">
      <div class="pn-dye-sliders">
        ${["R", "G", "B"].map((ch, i) => `<label class="pn-dye-row"><span class="pn-dye-ch">${ch}</span><input type="range" min="0" max="255" value="${rgb[i]}" data-c="${i}"><span class="pn-dye-v">${rgb[i]}</span></label>`).join("")}
      </div>
    </div>
    <div class="pn-confirm-row"><button class="pn-cbtn yes" data-apply>Apply Dye</button><button class="pn-cbtn" data-cancel>Cancel</button></div>
  </div>`;
  document.body.appendChild(ov);
  const doll = ov.querySelector<HTMLCanvasElement>(".pn-dye-doll")!;
  const picker = ov.querySelector<HTMLInputElement>(".pn-dye-picker")!;
  const sliders = [...ov.querySelectorAll<HTMLInputElement>("input[data-c]")];

  // Live preview: recompose the paperdoll (debounced) + a gentle walk-down animation.
  let sheet: HTMLCanvasElement | null = null;
  let token = 0, animFrame = 0;
  const draw = () => { if (sheet) drawFrameTo(doll, sheet, DIR_ROW.down * 14 + WALK_STEP_OFFSETS[animFrame % WALK_STEP_OFFSETS.length], 3); };
  const recompose = async () => {
    const t = ++token;
    previewApp.decos![slot] = { id: d.id, dye: [...rgb] as RGB };
    await loadManifest();
    const c = await composeSheet(previewApp);
    if (t !== token) return; // superseded by a newer colour change
    sheet = c; draw();
  };
  const animT = setInterval(() => { animFrame++; draw(); }, WALK_STEP_MS);
  let recomposeT: ReturnType<typeof setTimeout> | null = null;
  const scheduleRecompose = () => { if (recomposeT) clearTimeout(recomposeT); recomposeT = setTimeout(recompose, 40); };

  sliders.forEach((inp) => (inp.oninput = () => {
    rgb[Number(inp.dataset.c)] = Number(inp.value);
    (inp.nextElementSibling as HTMLElement).textContent = inp.value;
    picker.value = toHex(rgb);
    scheduleRecompose();
  }));
  picker.oninput = () => {
    const cc = fromHex(picker.value);
    for (let i = 0; i < 3; i++) { rgb[i] = cc[i]; sliders[i].value = String(cc[i]); (sliders[i].nextElementSibling as HTMLElement).textContent = String(cc[i]); }
    scheduleRecompose();
  };

  const cleanup = () => { clearInterval(animT); if (recomposeT) clearTimeout(recomposeT); token++; };
  ov.querySelector("[data-apply]")!.addEventListener("click", () => {
    if (!spendItem(dyeItem)) return showToast(`You have no ${dyeItem}.`);
    player.decoDye[name] = [...rgb] as RGB; // commit — persists across unequip, marks untradeable
    const decos = app.decos ?? (app.decos = {});
    // Not worn yet: it goes on now, and a full-body outfit still replaces any other one (equipDeco).
    if (isFullBodyDeco(slot, d.id)) for (const s of Object.keys(decos)) if (s !== slot && isFullBodyDeco(s, decos[s].id)) delete decos[s];
    decos[slot] = { id: d.id, dye: [...rgb] as RGB }; // apply to the real worn deco
    saveNow(); appearanceRebuild?.(); refreshInventory();
    cleanup(); ov.remove();
    systemNote(`You dyed your ${name}! It's now untradeable.`, "green");
  });
  const close = () => { cleanup(); ov.remove(); };
  ov.querySelector("[data-cancel]")!.addEventListener("click", close);
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
  recompose();
}

/** Dye Remover (usable): pick one of your dyed decoratives to strip its colour —
 *  restoring the default look and making it tradeable again. Consumes 1 Remover. */
function useDyeRemover(remover: string) {
  const dyed = Object.keys(player.decoDye).filter((n) => (player.bag[n] ?? 0) > 0);
  if (!dyed.length) return showToast("You have no dyed items to remove dye from.");
  const ov = document.createElement("div");
  ov.className = "pn-picker";
  const row = (n: string) => {
    const [r, g, b] = player.decoDye[n];
    return `<button class="pn-cbtn pn-dyerm-row" data-deco="${encodeURIComponent(n)}">
      <span class="pn-dyerm-swatch" style="background:rgb(${r},${g},${b})"></span>${n}</button>`;
  };
  ov.innerHTML = `<div class="pn-picker-box">
    <div class="pn-picker-title">Remove Dye<small style="display:block;opacity:.6;font-weight:600">Uses 1 ${remover}</small></div>
    <div class="pn-dyerm-list">${dyed.map(row).join("")}</div>
    <button class="pn-picker-cancel">Cancel</button></div>`;
  document.body.appendChild(ov);
  ov.querySelectorAll<HTMLElement>("[data-deco]").forEach((b) => (b.onclick = () => {
    const deco = decodeURIComponent(b.dataset.deco!);
    if (!spendItem(remover)) return showToast(`You have no ${remover}.`);
    delete player.decoDye[deco];
    // If it's currently worn, drop the live colour too.
    const dd = itemDef(deco);
    if (dd?.slot && player.appearance?.decos?.[dd.slot]?.id === dd.id) delete player.appearance.decos[dd.slot].dye;
    saveNow(); appearanceRebuild?.(); refreshInventory(); ov.remove();
    systemNote(`Removed the dye from your ${deco}. It's tradeable again.`, "green");
  }));
  ov.querySelector(".pn-picker-cancel")!.addEventListener("click", () => ov.remove());
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
}

// --- usable (confirm) -------------------------------------------------------

function confirmUse(name: string, d: ItemDef) {
  confirmDialog(`Use ${name}?`, () => { systemNote(applyUsable(name, d)); refreshInventory(); });
}
function applyUsable(name: string, d: ItemDef): string {
  const consume = () => { if (d.consumable) spendItem(name); };
  if (name === "Escape Rope") {
    if (!escapeRopeHandler) return "You can't use that here.";
    closeAllFloats(); escapeRopeHandler(); consume(); return "You used the Escape Rope.";
  }
  return `${name} can't be used yet.`; // not consumed — keeps the item
}

// --- generic overlays (independent of the single-modal root) ----------------

/** `opts` lets a caller own BOTH answers and relabel the buttons — the Battle Tower's
 *  "Continue / Bank and leave" prompt needs a real No branch, not just a dismiss.
 *  ⚠ When `onNo` is given it also fires on a dismiss (backdrop click), because for the tower
 *  "No" is a decision (walk away with your tokens), not a way to duck the question. */
export function confirmDialog(
  msg: string,
  onYes: () => void,
  opts?: { onNo?: () => void; yes?: string; no?: string },
) {
  const ov = document.createElement("div");
  ov.className = "pn-picker";
  ov.innerHTML = `<div class="pn-picker-box"><div class="pn-picker-title">${msg}</div>
    <div class="pn-confirm-row"><button class="pn-cbtn yes" data-yes>${opts?.yes ?? "Yes"}</button><button class="pn-cbtn" data-no>${opts?.no ?? "No"}</button></div></div>`;
  document.body.appendChild(ov);
  let settled = false;
  const close = () => { if (settled) return true; settled = true; ov.remove(); return false; };
  const no = () => { if (!close()) opts?.onNo?.(); };
  ov.querySelector("[data-no]")!.addEventListener("click", no);
  ov.addEventListener("click", (e) => { if (e.target === ov) no(); });
  ov.querySelector("[data-yes]")!.addEventListener("click", () => { if (!close()) onYes(); });
}

// --- crafting (original 3x3 Materials -> Product, drag from inventory) -------

let craftSlots: (string | null)[] = Array(9).fill(null);

function totalQty(r: Recipe) { return r.requiredIngredients.reduce((s, g) => s + g.quantity, 0); }

/** Match the SET of item types placed in the grid against recipes.json
 *  (order-independent). If several variants share a set (e.g. Great Ball tiers),
 *  prefer the cheapest one the player can actually afford. */
function craftMatch(): Recipe | null {
  const set = [...new Set(craftSlots.filter(Boolean) as string[])];
  if (!set.length) return null;
  const cands = recipes().filter((r) => {
    const need = r.requiredIngredients.map((g) => g.itemName);
    return need.length === set.length && need.every((n) => set.includes(n));
  });
  if (!cands.length) return null;
  const afford = cands.filter((r) => r.requiredIngredients.every((g) => (player.bag[g.itemName] ?? 0) >= g.quantity));
  return (afford.length ? afford : cands).sort((a, b) => totalQty(a) - totalQty(b))[0];
}

function craftBody(): string {
  const slots = craftSlots.map((it, i) =>
    `<div class="pn-cs${it ? " filled" : ""}" data-slot="${i}">${it ? iconHtml(it, "pn-cs-icon") : ""}</div>`).join("");
  const r = craftMatch();
  const can = !!r && r.requiredIngredients.every((g) => (player.bag[g.itemName] ?? 0) >= g.quantity);
  const product = r ? `${iconHtml(r.craftedItem, "pn-cs-icon")}${r.quantity > 1 ? `<span class="pn-cs-q">×${r.quantity}</span>` : ""}` : "";
  const instr = !r
    ? `Place items into the <b>Materials</b> section to combine them`
    : can ? `Make <b>${r.craftedItem}</b> — click the Product to craft.`
      : `Need ${r.requiredIngredients.map((g) => `${g.itemName} ×${g.quantity}`).join(", ")}`;
  return `<div class="pn-craft">
    <div class="pn-craft-cols">
      <div class="pn-craft-col"><div class="pn-craft-label">Materials</div><div class="pn-craft-grid">${slots}</div></div>
      <div class="pn-craft-arrow">➭</div>
      <div class="pn-craft-col"><div class="pn-craft-label">Product</div><div class="pn-cs pn-cs-prod${can ? " can" : ""}" data-product>${product}</div></div>
    </div>
    <div class="pn-craft-instr">${instr}</div>
  </div>`;
}
function openCrafting() { wireCrafting(floatWin("craft", "Crafting", craftBody())); }
function refreshCrafting() { const el = floats.get("craft"); if (el) { fbody(el).innerHTML = craftBody(); wireCrafting(el); } }
function wireCrafting(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>(".pn-cs[data-slot]").forEach((s) => {
    const i = Number(s.dataset.slot);
    s.ondragover = (e) => { e.preventDefault(); s.classList.add("over"); };
    s.ondragleave = () => s.classList.remove("over");
    s.ondrop = (e) => {
      e.preventDefault(); s.classList.remove("over");
      const n = e.dataTransfer!.getData("text/pp-item");
      if (n) { craftSlots[i] = n; refreshCrafting(); }
    };
    s.onclick = () => { if (craftSlots[i]) { craftSlots[i] = null; refreshCrafting(); } }; // click a filled slot to clear it
  });
  const prod = el.querySelector<HTMLElement>("[data-product]");
  if (prod) prod.onclick = doCraft;
}
function doCraft() {
  const r = craftMatch();
  if (!r) return showToast("Place matching ingredients in the Materials grid.");
  if (!r.requiredIngredients.every((g) => (player.bag[g.itemName] ?? 0) >= g.quantity))
    return showToast("You don't have enough materials.");
  const make = () => {
    for (const g of r.requiredIngredients) useItem(g.itemName, g.quantity);
    addItem(r.craftedItem, r.quantity);
    sendIntent({ kind: "craft", ingredients: r.requiredIngredients.map((g) => g.itemName) }); // 3f shadow mirror
    craftSlots = Array(9).fill(null);
    systemNote(`Crafted ${r.craftedItem}${r.quantity > 1 ? ` ×${r.quantity}` : ""}!`);
    refreshCrafting(); refreshInventory();
  };
  if (isUntradeable(r.craftedItem)) confirmDialog("You are about to craft an untradeable item. Are you sure?", make);
  else make();
}

// --- item box (Items/Pokemon tabs + Receive = claim-all; original look) -----

let ibTab: "items" | "pokemon" = "items";

function itemBoxBody(tab: "items" | "pokemon"): string {
  const box = player.itemBox;
  let list: string;
  if (tab === "items") {
    list = box.items.length
      ? box.items.map((it) => `<div class="pn-ib-row">${iconHtml(it.name, "pn-iv-icon")}<b>${esc(it.name)}</b><span class="pn-iv-qty">x${esc(it.qty)}</span></div>`).join("")
      : `<div class="pn-ib-empty">Empty</div>`;
  } else {
    list = box.pokemon.length
      ? box.pokemon.map((p) => `<div class="pn-ib-row"><img class="pn-mon-icon" src="${frontUrl(p.species, (p as any).shiny, (p as any).form)}" onerror="this.style.visibility='hidden'"/><b>${sTag((p as any).shiny)}${esc(p.name)}</b><span class="pn-iv-qty">Lv ${esc(p.level)}</span></div>`).join("")
      : `<div class="pn-ib-empty">Empty</div>`;
  }
  return `<div class="pn-ib-tabs">
      <button class="pn-ib-tab${tab === "items" ? " active" : ""}" data-tab="items">Items</button>
      <button class="pn-ib-tab${tab === "pokemon" ? " active" : ""}" data-tab="pokemon">Pokemon</button>
    </div>
    <div class="pn-ib-area">${list}</div>
    <button class="pn-ib-receive" data-receive>Receive</button>`;
}
function openItemBox() {
  const el = floatWin("itembox", "Item Box", itemBoxBody(ibTab));
  wireItemBox(el);
}
/** Put a floating window in the middle of the screen, in px so dragging carries on from there. */
function centerFloat(el: HTMLElement) {
  el.style.right = "auto"; el.style.bottom = "auto";
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(0, Math.round((window.innerWidth - r.width) / 2))}px`;
  el.style.top = `${Math.max(0, Math.round((window.innerHeight - r.height) / 2))}px`;
}
/** Re-render the Item Box if it's currently open (e.g. after a Credit Shop delivery). */
export function refreshItemBox() { const el = floats.get("itembox"); if (el) { fbody(el).innerHTML = itemBoxBody(ibTab); wireItemBox(el); } }
function wireItemBox(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>(".pn-ib-tab").forEach((t) => (t.onclick = () => {
    ibTab = t.dataset.tab as "items" | "pokemon";
    fbody(el).innerHTML = itemBoxBody(ibTab); wireItemBox(el);
  }));
  el.querySelector<HTMLElement>("[data-receive]")!.onclick = () => receiveItemBox(el);
}
/** Receive = claim ALL of the active tab into the account (original behavior). */
function receiveItemBox(el: HTMLElement) {
  const box = player.itemBox;
  if (ibTab === "items") {
    if (!box.items.length) return showToast("Your Item Box has no items.");
    const names = box.items.map((it) => `${it.name}${it.qty > 1 ? ` (${it.qty})` : ""}`);
    for (const it of box.items) addItem(it.name, it.qty);
    box.items = [];
    sendIntent({ kind: "itembox:receive", tab: "items" }); // 3f shadow mirror
    systemNote(`${names.join(", ")} have been claimed to your account!`);
  } else {
    if (!box.pokemon.length) return showToast("Your Item Box has no Pokémon.");
    const names = box.pokemon.map((p) => p.name);
    for (const p of box.pokemon) addToParty(p);
    box.pokemon = [];
    sendIntent({ kind: "itembox:receive", tab: "pokemon" }); // 3f shadow mirror
    systemNote(`${names.join(", ")} have been claimed to your account!`);
  }
  scheduleSaveLite();
  fbody(el).innerHTML = itemBoxBody(ibTab); wireItemBox(el); refreshInventory();
}

// --- admin item shop (admin rank only) — pick any item to add to your bag ---

interface ShopCat { key: string; label: string; test: (d: ItemDef, ing: Set<string>) => boolean; subs?: { key: string; label: string; test: (d: ItemDef) => boolean }[]; }
const capw = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const COSMETIC_SLOTS = ["hat", "cape", "wings", "coat", "outfit", "costume", "face2", "pants", "belt", "neck", "shirt", "tail"];
// First matching category wins (priority order), so every item lands in exactly one.
const SHOP_CATS: ShopCat[] = [
  { key: "balls", label: "Poké Balls", test: (d) => d.type === "Ball" },
  { key: "mega", label: "Mega Stones", test: (d) => d.type === "MegaStone" },
  { key: "mounts", label: "Mounts", test: (d) => d.type === "Mount" || d.type === "SurfMount",
    subs: [{ key: "land", label: "Land", test: (d) => d.type === "Mount" }, { key: "surf", label: "Surf", test: (d) => d.type === "SurfMount" }] },
  { key: "cosmetics", label: "Cosmetics", test: (d) => d.type === "Decorative",
    subs: [...COSMETIC_SLOTS.map((s) => ({ key: s, label: capw(s), test: (d: ItemDef) => d.slot === s })), { key: "other", label: "Other", test: (d: ItemDef) => !COSMETIC_SLOTS.includes(d.slot || "") }] },
  { key: "currency", label: "Currency", test: (d) => d.type === "Currency" },
  { key: "rods", label: "Rods", test: (d) => d.type === "Rod" },
  // TMs/HMs before Medicine — both are UseOnTeam, so they'd otherwise fall into Medicine.
  { key: "tmhm", label: "TMs & HMs", test: (d) => !!d.tm || !!d.hm,
    subs: [{ key: "tm", label: "TMs", test: (d) => !!d.tm }, { key: "hm", label: "HMs", test: (d) => !!d.hm }] },
  { key: "medicine", label: "Medicine", test: (d) => d.type === "UseOnTeam" },
  { key: "usable", label: "Usable", test: (d) => d.type === "Usable" },
  { key: "held", label: "Held Items", test: (d) => d.held === true },
  { key: "materials", label: "Materials", test: (d, ing) => ing.has(d.name) },
  { key: "key", label: "Key Items", test: (d) => d.type === "Map" || d.type === "Dex" || d.type === "Ticket" },
  { key: "other", label: "Other", test: () => true },
];
let shopBuckets: Record<string, ItemDef[]> | null = null;
let shopCat = "balls", shopSub = "", shopPage = 0, shopSearch = "";
const SHOP_PER_PAGE = 60;
/** Set while the window is an item PICKER (the Dev Panel's shop editors), not the admin shop:
 *  a click then hands the item back instead of putting it in the bag. `shopMark` badges an item. */
let shopPick: ((name: string) => void) | null = null;
let shopMark: ((name: string) => string | undefined) | null = null;

function buildShopBuckets() {
  const ing = new Set(recipes().flatMap((r) => r.requiredIngredients.map((g) => g.itemName)));
  const b: Record<string, ItemDef[]> = {};
  for (const c of SHOP_CATS) b[c.key] = [];
  for (const d of allItems()) (b[(SHOP_CATS.find((c) => c.test(d, ing)) ?? SHOP_CATS[SHOP_CATS.length - 1]).key]).push(d);
  shopBuckets = b;
}
function shopCurrent(): ItemDef[] {
  if (shopSearch.trim()) { const q = shopSearch.toLowerCase(); return allItems().filter((d) => d.name.toLowerCase().includes(q)); }
  let list = shopBuckets![shopCat] ?? [];
  const cat = SHOP_CATS.find((c) => c.key === shopCat);
  if (cat?.subs && shopSub) { const sub = cat.subs.find((s) => s.key === shopSub); if (sub) list = list.filter((d) => sub.test(d)); }
  return list;
}
function shopInner(): string {
  const cats = SHOP_CATS.filter((c) => (shopBuckets![c.key]?.length ?? 0) > 0)
    .map((c) => `<button class="pn-shop-cat${c.key === shopCat && !shopSearch ? " active" : ""}" data-cat="${c.key}">${c.label} <span class="pn-shop-n">${shopBuckets![c.key].length}</span></button>`).join("");
  const cat = SHOP_CATS.find((c) => c.key === shopCat);
  const subs = cat?.subs && !shopSearch
    ? `<div class="pn-shop-subs">${cat.subs.filter((s) => shopBuckets![shopCat].some((d) => s.test(d))).map((s) => `<button class="pn-shop-sub${s.key === shopSub ? " active" : ""}" data-sub="${s.key}">${s.label}</button>`).join("")}</div>` : "";
  const items = shopCurrent();
  const pages = Math.max(1, Math.ceil(items.length / SHOP_PER_PAGE));
  if (shopPage >= pages) shopPage = 0;
  const slice = items.slice(shopPage * SHOP_PER_PAGE, shopPage * SHOP_PER_PAGE + SHOP_PER_PAGE);
  const grid = slice.length
    ? slice.map((d) => { const mark = shopMark?.(d.name); return `<button class="pn-iv-card${mark ? " pn-shop-marked" : ""}" data-give="${encodeURIComponent(d.name)}"${mark ? ` title="${mark}"` : ""}>${iconHtml(d.name, "pn-iv-icon")}<span class="pn-iv-info"><b>${d.name}</b><span class="pn-iv-qty">${mark ? `✓ ${mark}` : d.type}</span></span></button>`; }).join("")
    : `<div class="pn-empty">No items.</div>`;
  const nav = `<div class="pn-shop-nav"><button class="pn-cbtn" data-pp="prev"${shopPage <= 0 ? " disabled" : ""}>◀ Prev</button><span class="pn-shop-page">Page ${shopPage + 1} / ${pages}</span><button class="pn-cbtn" data-pp="next"${shopPage >= pages - 1 ? " disabled" : ""}>Next ▶</button></div>`;
  return `<input class="pn-iv-search pn-shop-search" placeholder="Search all ${allItems().length} items..." value="${shopSearch}"/>
    <div class="pn-shop-cats">${cats}</div>${subs}
    <div class="pn-iv-grid pn-shop-grid">${grid}</div>${nav}`;
}
function rerenderShop() {
  const c = root?.querySelector(".pn-content"); if (!c) return;
  const onSearch = root!.querySelector(".pn-shop-search") === document.activeElement;
  const pos = (document.activeElement as HTMLInputElement)?.selectionStart ?? null;
  c.innerHTML = shopInner(); wireShop();
  if (onSearch) { const s = root!.querySelector<HTMLInputElement>(".pn-shop-search")!; s.focus(); if (pos != null) s.setSelectionRange(pos, pos); }
}
function wireShop() {
  if (!root) return;
  root.querySelectorAll<HTMLElement>("[data-give]").forEach((el) => (el.onclick = () => {
    const n = decodeURIComponent(el.dataset.give!);
    if (shopPick) { const cb = shopPick; shopPick = shopMark = null; close(); cb(n); return; }
    addItem(n, 1); adminGrant({ item: n, qty: 1 }); showToast(`+1 ${n}`);
  }));
  root.querySelectorAll<HTMLElement>("[data-cat]").forEach((el) => (el.onclick = () => { shopCat = el.dataset.cat!; shopSub = ""; shopPage = 0; shopSearch = ""; rerenderShop(); }));
  root.querySelectorAll<HTMLElement>("[data-sub]").forEach((el) => (el.onclick = () => { shopSub = shopSub === el.dataset.sub ? "" : el.dataset.sub!; shopPage = 0; rerenderShop(); }));
  root.querySelectorAll<HTMLElement>("[data-pp]").forEach((el) => (el.onclick = () => { shopPage += el.dataset.pp === "next" ? 1 : -1; if (shopPage < 0) shopPage = 0; rerenderShop(); }));
  const s = root.querySelector<HTMLInputElement>(".pn-shop-search");
  if (s) s.oninput = () => { shopSearch = s.value; shopPage = 0; rerenderShop(); };
}
export function showAdminShop() {
  if (!isAdmin()) return showToast("Admins only.");
  if (!shopBuckets) buildShopBuckets();
  shopPick = shopMark = null;
  open(windowEl("Admin Item Shop", shopInner(), "Click an item to add it to your bag (admin only)."), { onBgClick: true });
  wireShop();
}
/** The admin shop's window — same categories, icons and search — as a picker drawn over the
 *  Dev Panel. A click closes it and hands the item's name to `onPick`; nothing goes in the bag.
 *  `mark` returns a short note (e.g. "In this shop") to badge items that are already used. */
export function showItemPicker(opts: { title: string; hint?: string; onPick: (name: string) => void; mark?: (name: string) => string | undefined }) {
  if (!isAdmin()) return showToast("Admins only.");
  if (!shopBuckets) buildShopBuckets();
  shopSearch = ""; shopPage = 0;
  shopPick = opts.onPick; shopMark = opts.mark ?? null;
  open(windowEl(opts.title, shopInner(), opts.hint ?? "Click an item to choose it."), { onBgClick: true, topmost: true, overDev: true });
  wireShop();
  root?.querySelector<HTMLInputElement>(".pn-shop-search")?.focus();
}

// Persist in-place mutations (HP/level/PP/box changes) + refresh the party bar.
function scheduleSaveLite() { refreshPartyBar(); saveNow(); }


// --- the Altering Cave Scroll -------------------------------------------------------
/** "To find out what is in AC, use the Altering Cave Scroll." It reads TODAY's roster — the same
 *  one every player sees, re-rolled at 00:00 UTC — and the legendaries in the water. Consumed. */
function showAlteringScroll(name: string) {
  closePanels(); // the Scroll is read INSTEAD of the bag — otherwise it opens behind it
  const roster = alteringRoster();
  const fish = alteringFishLegend();
  const surf = alteringSurfLegend();
  const nameOf = (k: string) => species(k)?.name ?? capw(k);
  const row = (label: string, keys: string[], colour: string) => keys.length ? `
      <div class="pn-mart2-row">
        <div class="pn-mart2-name" style="color:${colour}">${label}
          <small style="display:block;opacity:.75;color:#ddd">${keys.map(nameOf).join(", ")}</small></div>
      </div>` : "";
  const legends = [
    `<b style="color:#ffd23f">${nameOf(ALTERING_LAND_LEGEND)}</b> walks here — every day.`,
    fish ? `<b style="color:#7fd1ff">${nameOf(fish)}</b> is in the water today. Fish for it.` : "No legendary is in the water to fish for today.",
    surf ? `<b style="color:#7fd1ff">${nameOf(surf)}</b> is out on the water today. Surf for it.` : "Nothing is out on the water today.",
  ].map((l) => `<div style="margin:2px 0">${l}</div>`).join("");
  open(`<div class="pn-mart2">
      <div class="pn-mart2-title"><span>Altering Cave — today</span><button class="pn-mart2-close" data-close title="Close"></button></div>
      <div class="pn-mart2-list pn-scroll">
        ${row("Common", roster.Common ?? [], "#bbb")}
        ${row("Uncommon", roster.Uncommon ?? [], "#8fd18f")}
        ${row("Rare", roster.Rare ?? [], "#7fd1ff")}
        ${row("Very Rare", roster.VeryRare ?? [], "#c77dff")}
        ${row("Extremely Rare", roster.ExtremelyRare ?? [], "#ff9f43")}
        <div class="pn-ferry-region">Legendaries</div>
        <div class="pn-mart2-row"><div class="pn-mart2-name" style="font-weight:400">${legends}</div></div>
        <div class="pn-ferry-region">The roster changes at midnight UTC</div>
      </div>
    </div>`, { onBgClick: true });
  spendItem(name);
  refreshInventory();
}
