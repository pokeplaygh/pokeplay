// Player-adjustable client settings (music volume + screen brightness), persisted
// in localStorage so they survive across sessions / page reloads.
import { setMusicVolume } from "./audio";

export interface Settings { music: number; brightness: number; moneyNotif: boolean; globalNotif: boolean; queueClanMates: boolean; noInvites: boolean; noTradeReq: boolean; noBattleReq: boolean; noFriendReq: boolean; hideCards: boolean; battleLog: boolean } // music/brightness 0..1
const KEY = "pp-settings";
const DEFAULTS: Settings = { music: 1, brightness: 1, moneyNotif: true, globalNotif: true, queueClanMates: true, noInvites: false, noTradeReq: false, noBattleReq: false, noFriendReq: false, hideCards: false, battleLog: true };

function load(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; }
  catch { return { ...DEFAULTS }; }
}
let settings = load();
const clamp = (v: number) => Math.max(0, Math.min(1, v));
function persist() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ } }

export function getSettings(): Settings { return settings; }

/** Brightness is a CSS filter on the game canvas only (UI stays readable). */
export function applyBrightness() {
  const c = document.querySelector("canvas");
  if (c) (c as HTMLElement).style.filter = `brightness(${settings.brightness})`;
}

export function setMusic(frac: number) { settings.music = clamp(frac); setMusicVolume(settings.music); persist(); }
export function setBrightness(frac: number) { settings.brightness = clamp(frac); applyBrightness(); persist(); }
export function setMoneyNotif(on: boolean) { settings.moneyNotif = !!on; persist(); }
/** The original's "Disable Global Notifications" (other players' shinies, Extremely Rares, Elite Fours). */
export function setGlobalNotif(on: boolean) { settings.globalNotif = !!on; persist(); }
export function globalNotifEnabled(): boolean { return settings.globalNotif !== false; }
/** The original's option: may the Battle Queue match you with a member of your own clan? (Sent
 *  with each request to join a queue; the server does the matching.) */
export function setQueueClanMates(on: boolean) { settings.queueClanMates = !!on; persist(); }
export function queueClanMates(): boolean { return settings.queueClanMates !== false; }
/** The original's "Disable Invites": nobody can send you a clan invitation. The server keeps it (clan:opt). */
export function setNoInvites(on: boolean) { settings.noInvites = !!on; persist(); }
export function noInvites(): boolean { return settings.noInvites === true; }
/** "Disable Trade / Battle / Friend Requests": the server refuses them for you (prefs:requests). */
export function setRequestBlock(kind: "noTradeReq" | "noBattleReq" | "noFriendReq", on: boolean) { settings[kind] = !!on; persist(); }
/** "Hide my cards on my profile": other trainers do not see your Collector Crypt cards (the server keeps it). */
export function setHideCards(on: boolean) { settings.hideCards = !!on; persist(); }
/** The panel on the left of a battle that lists every move (battlelog.ts). On unless switched off. */
export function setBattleLog(on: boolean) { settings.battleLog = !!on; persist(); }
export function battleLogShown(): boolean { return settings.battleLog !== false; }
/** Show the green "You got ₽X!" battle-money message? */
export function moneyNotifEnabled(): boolean { return settings.moneyNotif !== false; }

/** Apply saved settings — call once the game canvas exists (WorldScene.create). */
export function applySettings() { setMusicVolume(settings.music); applyBrightness(); }

// Music scale can be applied immediately on load (no canvas needed yet).
setMusicVolume(settings.music);
