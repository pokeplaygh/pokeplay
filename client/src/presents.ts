// Sending a present to another trainer (the original's "Send Gift" window). The server takes it
// from the stored bag and puts it in their Item Box ("gift:send" → "gift:sent"); our bag follows
// from the "inv:sync" it sends with the answer.
import type { Room } from "@colyseus/sdk";

export interface GiftSent { ok?: boolean; error?: string; item?: string; qty?: number; to?: string; online?: boolean; anon?: boolean }

let room: Room | undefined;
let waiting: ((m: GiftSent) => void) | null = null;

export function bindPresents(r: Room | undefined) {
  if (!r || r === room) return;
  room = r;
  r.onMessage("gift:sent", (m: GiftSent) => { const w = waiting; waiting = null; w?.(m ?? {}); });
}

export function sendPresent(item: string, to: string, qty: number, anon: boolean): Promise<GiftSent> {
  return new Promise((res) => {
    if (!room) return res({ error: "You're offline." });
    if (waiting) return res({ error: "One moment: the last gift is still being sent." });
    waiting = res;
    room.send("gift:send", { item, to, qty, anon });
    setTimeout(() => {
      if (waiting !== res) return;
      waiting = null;
      res({ error: "The server did not answer. Check your bag before trying again." });
    }, 20_000);
  });
}
