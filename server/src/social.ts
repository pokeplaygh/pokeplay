// Friends and Ignore lists (the original's Social window had Friends / Ignore / Online tabs).
//
// Both lists are the SERVER's: they live in the save as wallets (`friends`, `ignored`), are changed
// only through the social:* messages, and the client's own save never writes them (WorldRoom strips
// them). The client is only ever shown NAMES — never another player's wallet.
//
// Ignoring someone blocks their whispers, trade requests and battle challenges to you (checked on
// the server), and hides their lines in your public chat (on your client: public chat is one
// broadcast). An admin can't be ignored, so a moderator's word always reaches the player.
import { getSave, updateSave, getName, walletByName } from "./saves.js";

export const SOCIAL_MAX = 100;
export type SocialList = "friends" | "ignored";

export interface SocialStore {
  get(wallet: string): Record<string, unknown> | null;
  patch(wallet: string, p: Record<string, unknown>): void;
  walletOf(name: string): string | undefined;
  nameOf(wallet: string): string | null;
}
const saveStore: SocialStore = {
  get: (w) => (getSave(w) as Record<string, unknown> | null) ?? null,
  patch: (w, p) => updateSave(w, p),
  walletOf: (n) => walletByName(n),
  nameOf: (w) => getName(w),
};
let store: SocialStore = saveStore;
/** Tests swap in a plain map. */
export function setSocialStore(s: SocialStore | null) { store = s ?? saveStore; }

const listOf = (wallet: string, list: SocialList): string[] => {
  const v = store.get(wallet)?.[list];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
};
export const friendsOf = (wallet: string) => listOf(wallet, "friends");
export const ignoredOf = (wallet: string) => listOf(wallet, "ignored");

/** Does `wallet` ignore `other`? (An admin is never ignored: pass `otherIsAdmin`.) */
export function ignores(wallet: string | undefined, other: string | undefined, otherIsAdmin = false): boolean {
  if (!wallet || !other || otherIsAdmin) return false;
  return ignoredOf(wallet).includes(other);
}

/** Add a trainer, by name, to one of the lists. Being on one list takes them off the other. */
export function addTo(wallet: string, list: SocialList, name: string, isAdmin?: (w: string) => boolean): { error?: string; name?: string } {
  const clean = String(name ?? "").trim().slice(0, 40);
  if (!clean) return { error: "Type a trainer's name." };
  const target = store.walletOf(clean);
  if (!target) return { error: `There is no trainer named "${clean}".` };
  const shown = store.nameOf(target) ?? clean;
  if (target === wallet) return { error: list === "friends" ? "You can't add yourself as a friend." : "You can't ignore yourself." };
  if (list === "ignored" && isAdmin?.(target)) return { error: "Admins can't be ignored." };
  const cur = listOf(wallet, list);
  if (cur.includes(target)) return { error: `${shown} is already on your ${list === "friends" ? "friends" : "ignore"} list.` };
  if (cur.length >= SOCIAL_MAX) return { error: `Your ${list === "friends" ? "friends" : "ignore"} list is full (${SOCIAL_MAX}).` };
  const other: SocialList = list === "friends" ? "ignored" : "friends";
  store.patch(wallet, { [list]: [...cur, target], [other]: listOf(wallet, other).filter((w) => w !== target) });
  return { name: shown };
}

/** Take a trainer, by name, off one of the lists. */
export function removeFrom(wallet: string, list: SocialList, name: string): { error?: string; name?: string } {
  const want = String(name ?? "").trim().toLowerCase();
  const cur = listOf(wallet, list);
  const target = cur.find((w) => (store.nameOf(w) ?? "").toLowerCase() === want);
  if (!target) return { error: `${String(name ?? "").slice(0, 40)} is not on that list.` };
  store.patch(wallet, { [list]: cur.filter((w) => w !== target) });
  return { name: store.nameOf(target) ?? String(name) };
}

/** What the Social window shows: names only, friends with whether they are online. */
export function socialView(wallet: string, online: Set<string>): { friends: { name: string; online: boolean }[]; ignored: string[] } {
  const named = (ws: string[]) => ws.map((w) => store.nameOf(w)).filter((n): n is string => !!n);
  const friends = named(friendsOf(wallet))
    .map((name) => ({ name, online: online.has(name.toLowerCase()) }))
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return { friends, ignored: named(ignoredOf(wallet)).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())) };
}

/** The wallets (among `candidates`) that have `wallet` as a friend: who to tell they came online. */
export function friendedBy(wallet: string, candidates: string[]): string[] {
  return candidates.filter((c) => c !== wallet && friendsOf(c).includes(wallet));
}
