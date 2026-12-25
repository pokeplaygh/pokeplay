// The address a player connects from, for one rule of the original's: "won't match you with
// players from the same IP" (the Battle Queue) and "not possible to battle players ... who have
// the same IP address" (Clan Wars). The server sits behind a proxy (Caddy, on the same machine),
// so the address is the one the proxy passes on. A local or private address means it passed none
// on: that counts as unknown, and an unknown address holds nobody back (the rule is then off, not
// everyone blocked).
//
// A header is only a claim, and whoever connects writes their own. So:
//  - the address the connection itself came from is stamped on the request by the server
//    (stampPeer, at the WebSocket handshake), over anything the client put there;
//  - what the proxy says is believed only when that address is this machine, i.e. the connection
//    really is the proxy's. Someone who reaches the game port directly is taken at their own
//    address, whatever headers they send;
//  - of X-Forwarded-For only the LAST entry counts: that is the one the proxy wrote. Earlier
//    entries, and every other header (CF-Connecting-IP, X-Real-IP), are the client's to forge.
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";

export const PEER_HEADER = "x-pp-peer";
const strip = (ip: string): string => ip.trim().replace(/^::ffff:/i, "");
const last = (v: string | string[] | undefined): string => strip(String(Array.isArray(v) ? v.join(",") : v ?? "").split(",").pop() ?? "");
const loopback = (ip: string): boolean => ip === "::1" || /^127\./.test(ip);
const local = (ip: string): boolean =>
  !ip || loopback(ip) || /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) || /^(f[cd]|fe80)/i.test(ip);

/** At the WebSocket handshake: write the address the connection came from onto the request, over
 *  whatever the client sent under that name. Colyseus hands onAuth the headers but not the socket. */
export function stampPeer(req: IncomingMessage): void {
  req.headers[PEER_HEADER] = req.socket?.remoteAddress ?? "";
}

type HeaderBag = Headers | IncomingHttpHeaders | Record<string, string | string[] | undefined>;

/** Colyseus 0.18 hands onAuth a web `Headers`; tests and older callers pass a plain object.
 *  (Never use the context's own `ip`: it believes X-Real-IP / X-Forwarded-For from anyone.) */
const header = (h: HeaderBag, name: string): string | string[] | undefined =>
  h instanceof Headers ? h.get(name) ?? undefined : h[name];

export function clientIp(ctx: { headers?: HeaderBag } | undefined): string | undefined {
  if (!ctx) return undefined;
  const h = ctx.headers ?? {};
  const peer = strip(String(header(h, PEER_HEADER) ?? ""));
  if (!peer) return undefined; // not stamped: nothing here can be trusted
  const ip = loopback(peer) ? last(header(h, "x-forwarded-for")) || peer : peer;
  // PP_LOCAL_IP=1 (a test server only): local addresses count, so the rule can be tried on one machine
  if (local(ip) && process.env.PP_LOCAL_IP !== "1") return undefined;
  return ip || undefined;
}
