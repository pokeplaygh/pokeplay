// Friends and Ignore lists — the server keeps them (server/src/social.ts); this mirrors what it sends.
// Ignoring someone: the server blocks their whispers, trades and challenges; this file hides their
// lines in public chat (one broadcast reaches everyone, so the filter has to be here).
import type { Room } from "@colyseus/sdk";

export interface SocialState { friends: { name: string; online: boolean }[]; ignored: string[] }
let room: Room | undefined;
let state: SocialState = { friends: [], ignored: [] };
const listeners = new Set<(s: SocialState) => void>();

export const socialState = () => state;
export const isIgnored = (name: string) => !!name && state.ignored.some((n) => n.toLowerCase() === name.toLowerCase());
export const isFriend = (name: string) => !!name && state.friends.some((f) => f.name.toLowerCase() === name.toLowerCase());
export function onSocial(fn: (s: SocialState) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

export function requestSocial() { room?.send("social:get", {}); }
export function socialAdd(list: "friends" | "ignored", name: string): boolean { if (!room) return false; room.send("social:add", { list, name }); return true; }
export function socialRemove(list: "friends" | "ignored", name: string): boolean { if (!room) return false; room.send("social:remove", { list, name }); return true; }

export function bindSocial(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("social:state", (m: SocialState) => {
    state = {
      friends: Array.isArray(m?.friends) ? m.friends.filter((f) => f && typeof f.name === "string").map((f) => ({ name: f.name, online: !!f.online })) : [],
      ignored: Array.isArray(m?.ignored) ? m.ignored.filter((n): n is string => typeof n === "string") : [],
    };
    for (const fn of listeners) fn(state);
  });
  requestSocial(); // the ignore list has to be here before chat starts arriving
}
