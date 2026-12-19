// Sponsor status + Link Discord (server sponsor.ts). A Sponsor ($1,000+ real money spent) has a
// purple name; linking Discord gives them the Sponsor role in the PokePlay Discord as well.
// The server owns all of it: this only shows what it says and opens Discord's own login.
import type { Room } from "@colyseus/sdk";

export interface SponsorInfo { active: boolean; discord: string; canLink: boolean }
let room: Room | undefined;
let info: SponsorInfo = { active: false, discord: "", canLink: false };
const listeners = new Set<(i: SponsorInfo) => void>();
let popup: Window | null = null;
let poll: ReturnType<typeof setInterval> | undefined;

/** Window features for a 520×760 popup centred over the game window (on the same screen). */
function centred(w = 520, h = 760): string {
  const W = window.outerWidth || screen.availWidth, H = window.outerHeight || screen.availHeight;
  const left = Math.max(0, Math.round((window.screenX ?? 0) + (W - w) / 2));
  const top = Math.max(0, Math.round((window.screenY ?? 0) + (H - h) / 2));
  return `width=${w},height=${h},left=${left},top=${top}`;
}

export const sponsorInfo = (): SponsorInfo => info;
/** Called whenever the status changes (the Settings window re-draws its Discord row). */
export function onSponsorChange(cb: (i: SponsorInfo) => void): () => void { listeners.add(cb); return () => listeners.delete(cb); }

export function bindSponsor(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("sponsor", (m: Partial<SponsorInfo>) => {
    info = { active: !!m?.active, discord: String(m?.discord ?? ""), canLink: !!m?.canLink };
    (window as any).PP_SPONSOR = info.active;
    listeners.forEach((cb) => cb(info));
  });
  r.onMessage("discord:result", (m: { url?: string; error?: string }) => {
    if (m?.url && popup && !popup.closed) popup.location.href = m.url;
    else if (m?.url) popup = window.open(m.url, "pp-discord", centred());
    else { try { popup?.close(); } catch { /* ignore */ } popup = null; listeners.forEach((cb) => cb({ ...info, error: m?.error } as any)); }
  });
}

/** Open Discord's login in a popup. The window is opened NOW (inside the click) so a popup blocker
 *  lets it through, and pointed at Discord once the server answers with the link. */
export function linkDiscord() {
  if (!room) return;
  popup = window.open("about:blank", "pp-discord", centred());
  room.send("discord:link");
  clearInterval(poll);
  // When the popup closes, ask the server what is linked now.
  poll = setInterval(() => {
    if (popup && !popup.closed) return;
    clearInterval(poll);
    room?.send("discord:status");
  }, 1000);
}

/** Ask the server for the current status (the Settings window does this when it opens). */
export function refreshSponsor() { room?.send("discord:status"); }
