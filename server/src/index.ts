import { Server, matchMaker } from "@colyseus/core";
import { reachableMaps } from "./mapgate.js";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { stampPeer } from "./ip.js";
import { WorldRoom, startGlobalSchedulers } from "./rooms/WorldRoom.js";
import { flushNow } from "./saves.js";
import { flushWorldBossNow } from "./worldboss.js";
import { createApiServer } from "./http-api.js";
import { readyReferee } from "./cardwager.js";
import { startPlayWatcher, setRefereeAddress } from "./playtoken.js";
import { refereeAddress } from "./cardwager.js";
import { startEscrow } from "./playescrow.js";
import { startCardEscrow } from "./cardescrow.js";
import { startLaunchWatcher } from "./playlaunch.js";
import { signerOn, signerReady } from "./signclient.js";

// A production server that is missing one of its safety settings does not start (audit 2026-12-17).
// Each of these fails OPEN when it is left out: without PP_OWN the client's word is taken for its
// bag and party, without PP_ENFORCE the checks only write a log line, and without PP_DATA_DIR the
// saves are read from (and written to) the folder the code is deployed into. A typo in a service
// file should be a server that won't start on staging, never a quiet hole on live.
if (process.env.NODE_ENV === "production") {
  const missing = [
    process.env.PP_OWN === "1" ? "" : "PP_OWN=1",
    process.env.PP_ENFORCE ? "" : "PP_ENFORCE (all)",
    process.env.PP_DATA_DIR ? "" : "PP_DATA_DIR",
  ].filter(Boolean);
  if (missing.length) {
    console.error(`[boot] REFUSING TO START in production without: ${missing.join(", ")}. Set them in the service's environment.`);
    process.exit(1);
  }
}

const PORT = Number(process.env.PORT) || 2567;
const LB_PORT = Number(process.env.LB_PORT) || 2568;

// On restart/shutdown (e.g. a deploy), flush any pending save to disk SYNC before
// exiting, so an in-flight save is never lost in the debounce window.
let shuttingDown = false;
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try { flushNow(); console.log(`[saves] flushed on ${sig}`); } catch { /* ignore */ }
    try { flushWorldBossNow(); } catch { /* ignore */ } // the World Boss's pool and damage tallies
    process.exit(0);
  });
}

// Last line of defence (audit 2026-12-08): a throw that escapes every handler is logged, the pending
// saves are flushed, and the process keeps serving instead of dropping everyone.
// An error nothing caught leaves the process in a state nobody planned for, and this process moves
// money (security review, 2026-12-19: "crashes are swallowed"). So: save, and stop. systemd starts it
// again in 3 seconds, and everything in flight (escrow deposits and payouts, wagers, trades, burns)
// is on disk and picked up at start. A promise nobody awaited is logged but does not stop the game:
// those come from a network call that failed, and the work they belonged to is retried by its own timer.
let dying = false;
process.on("uncaughtException", (err) => {
  console.error("[fatal] uncaughtException: saving and restarting.", err);
  if (dying) return;
  dying = true;
  try { flushNow(); } catch (e) { console.error("[fatal] the saves could not be flushed", e); }
  setTimeout(() => process.exit(1), 250).unref?.();
});
process.on("unhandledRejection", (err) => {
  console.error("[fatal-caught] unhandledRejection:", err);
});

// The largest message a client may send. The biggest real one is a save (a few KB; the largest on
// live in December 2026 was 5 KB): 2 MB leaves room for a completely full PC. It was 8 MB (security review 2026-12-19).
const MAX_PAYLOAD = Number(process.env.PP_MAX_PAYLOAD ?? 2 * 1024 * 1024);
const gameServer = new Server({
  // The default WS maxPayload is only 4KB — far too small for our save blobs
  // (party + PC storage + inventory + Pokédex). A save >4KB was overflowing the
  // socket → the connection dropped and the client reconnected (e.g. on /catch,
  // which triggers a save). Raise it generously to fit large saves.
  // verifyClient runs at the handshake, with the socket: the one place the real peer address is known (ip.ts)
  transport: new WebSocketTransport({ maxPayload: MAX_PAYLOAD, verifyClient: (info: { req: import("node:http").IncomingMessage }) => { stampPeer(info.req); return true; } }),
});

// One room type for now; later: one room per map name via filterBy.
gameServer.define("world", WorldRoom);
// ONE world room, ever (review 2026-12-23). A browser could ask the matchmaker to "create" a second
// one: its rocks were all unmined, and the tournament and Clan War clocks follow the newest room, so
// two accounts in a private room could drop every other entrant. Only "join the world, opening it if
// it is shut" is offered now; the room has no player cap, so that never opens a second one.
(matchMaker.controller as { exposedMethods: string[] }).exposedMethods = ["joinOrCreate", "reconnect"];

// PP_BIND_HOST=127.0.0.1 keeps both ports off every outside interface (security follow-up
// 2026-12-08): only the proxy on the same machine can reach them. Unset: every interface, as before.
// Set it only once the proxy is known to forward to localhost/127.0.0.1.
const BIND_HOST = process.env.PP_BIND_HOST || undefined;
// The World Boss timer and the season watcher run from start-up, with or without a room open.
void Promise.resolve(gameServer.listen(PORT, BIND_HOST)).then(() => startGlobalSchedulers(matchMaker.presence));
// The wallets' addresses, from the signer (live: the game itself holds no keys). Asked again while unknown.
await signerReady();
if (signerOn()) setInterval(() => void signerReady(), 30_000).unref?.();
// Card wagers: the referee key exists from the first start, so the nightly backup always holds it.
readyReferee();
// $PLAY: settles payments the network was slow to confirm, and burns what reaches the burn wallet.
startPlayWatcher();
// $PLAY between players (playescrow.ts): deposits into, and payouts from, the referee wallet.
setRefereeAddress(() => { try { return refereeAddress(); } catch { return ""; } });
startEscrow();
startCardEscrow();
startLaunchWatcher();
// Build the door graph (mapgate.ts) now, not on the first player's first step through a door.
setTimeout(() => { try { reachableMaps({}); } catch (e) { console.warn("[mapgate] warm-up failed", e); } }, 0);
console.log(`⚔  Poke Nexus server listening on ws://localhost:${PORT}`);

// Website-facing HTTP API (leaderboard + trainer profile), on its own port so it
// never interferes with Colyseus matchmaking. See http-api.ts.
createApiServer().listen(LB_PORT, BIND_HOST as string, () =>
  console.log(`📊 HTTP API (leaderboard + profile) on http://localhost:${LB_PORT}`),
);
