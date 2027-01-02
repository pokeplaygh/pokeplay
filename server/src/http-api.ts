// The website-facing HTTP API (leaderboard + trainer profile).
//
// Runs on its own port so it never interferes with Colyseus matchmaking; Caddy
// proxies /leaderboard and /profile to it in prod. Kept in its own module (no
// Colyseus imports) so it can be booted on its own by tests.
import { recordClientError } from "./clienterr.js";
import http from "node:http";
import { leaderboard } from "./leaderboard.js";
import { getName, setName, isNameTaken, hasAppearance, walletByName } from "./saves.js";
import { issueSession, verifyClaim, verifyLogin, verifySession } from "./wallet-auth.js";
import { maintenancePublic, maintenanceLets } from "./maintenance.js";
import { reservedName, adminOnlyRefuses } from "./ranks.js";
import { clientIp, stampPeer } from "./ip.js";

/** The sign-in and name-claim bodies are a few hundred bytes. Anything far bigger is refused
 *  (audit 2026-12-08: there was no cap, so one POST could stream gigabytes into memory). */
const MAX_BODY = 4096;
import { profileSummary, DEX_TOTAL } from "./profile.js";
import {
  progressBoard, fishingBoard, miningBoard, towerBoard,
  rankedBoard, achievementsBoard, tournamentBoard, weeklyBoard, ACHIEVEMENT_TOTAL,
  MILESTONE_TOTAL, BADGE_TOTAL, E4_TOTAL, MAX_LEVEL, TOWER_BAR,
} from "./boards.js";
import { startWeeklyClock, weekEnds, type WeeklyMetric } from "./weekly.js";
import { tournamentRules } from "./tourinfo.js";
import { shopsInfo } from "./shopinfo.js";
import { getHoldings } from "./vault.js";
import { finishLink, keepSponsors } from "./sponsor.js";
import { pastPayments } from "./playbuy.js";
import { tokenInfo } from "./tokeninfo.js";
import { recentWinners } from "./eventwinners.js";

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The page Discord sends a player back to after "Link Discord" (a popup the game opened). */
const linkPage = (ok: boolean, text: string) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>PokePlay × Discord</title><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#1b1f2a;color:#fff;font:16px system-ui,sans-serif;text-align:center">
<div><div style="font-size:48px">${ok ? "✅" : "⚠️"}</div><h2 style="margin:8px 0">${ok ? "Discord linked!" : "Not linked"}</h2><p style="max-width:340px;color:#c9cfdb">${esc(text)}</p><p style="color:#8a93a6">You can close this window and go back to the game.</p></div>
<script>setTimeout(()=>{try{window.close()}catch(e){}},${ok ? 4000 : 15000})</script></body></html>`;

/** PP_CORS_ORIGINS (comma list, e.g. "https://pokeplay.fun,https://play.pokeplay.fun"): only those
 *  sites may read the API from a browser. Unset: any site, as before. The API sets no cookies (a
 *  session is a token the page holds), so "*" exposes only public data; this is a tightening for
 *  when every site that uses it is known (security follow-up 2026-12-08). */
const CORS = (process.env.PP_CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const corsOrigin = (origin: string | undefined): string | null =>
  !CORS.length ? "*" : origin && (CORS.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin)) ? origin : null;

// Per-address limits (audit 2026-12-17: there were none, and every request to a board sorted every
// save in the game). Counted per minute. Generous for people (a site visitor makes a handful of
// requests a page), tight for a script. A request with no address (a local test) is not counted.
const HITS_PER_MIN = Math.max(1, Number(process.env.PP_HTTP_PER_MIN) || 240);
const POSTS_PER_MIN = Math.max(1, Number(process.env.PP_HTTP_POSTS_PER_MIN) || 30);
const hits = new Map<string, { at: number; all: number; posts: number }>();
function overLimit(ip: string | undefined, post: boolean, now = Date.now()): boolean {
  if (!ip) return false;
  let h = hits.get(ip);
  if (!h || now - h.at >= 60_000) {
    if (hits.size > 20_000) for (const [k, v] of hits) if (now - v.at >= 60_000) hits.delete(k);
    h = { at: now, all: 0, posts: 0 };
    hits.set(ip, h);
  }
  h.all++;
  if (post) h.posts++;
  return h.all > HITS_PER_MIN || h.posts > POSTS_PER_MIN;
}
/** A board's full ranking, kept for a few seconds: built once for everyone who asks in that time.
 *  The whole list is kept (not just the top) so any trainer's own rank can be read from it. */
const BOARD_KEEP_MS = 15_000;
/** How many rows the website gets. */
const BOARD_TOP = 100;
type Rows = { name: string; score: number }[];
const boardKept = new Map<string, { at: number; head: Record<string, unknown>; rows: Rows }>();
function boardRows(key: string, build: () => { head: Record<string, unknown>; rows: Rows }) {
  const hit = boardKept.get(key), now = Date.now();
  if (hit && now - hit.at < BOARD_KEEP_MS && process.env.PP_BOARD_CACHE !== "0") return hit;
  const got = { at: now, ...build() };
  boardKept.set(key, got);
  return got;
}

/** Every board: how to rank it, and the figures the page needs beside the rows. */
const BOARDS: Record<string, { rows: (top: number) => Rows; head: (rows: Rows) => Record<string, unknown> }> = {
  caught: { rows: (n) => leaderboard(n).map((p) => ({ ...p, score: p.caught })), head: () => ({ total: DEX_TOTAL }) },
  progress: { rows: progressBoard, head: () => ({ total: MILESTONE_TOTAL, badgeTotal: BADGE_TOTAL, e4Total: E4_TOTAL }) },
  fishing: { rows: fishingBoard, head: () => ({ total: MAX_LEVEL }) },
  mining: { rows: miningBoard, head: () => ({ total: MAX_LEVEL }) },
  tower: { rows: towerBoard, head: () => ({ total: TOWER_BAR }) },
  ranked: { rows: (n) => rankedBoard("ranked", n), head: (r) => ({ total: Math.max(1, r[0]?.score ?? 1) }) },
  random: { rows: (n) => rankedBoard("random", n), head: (r) => ({ total: Math.max(1, r[0]?.score ?? 1) }) },
  achievements: { rows: achievementsBoard, head: () => ({ total: Math.max(1, ACHIEVEMENT_TOTAL()) }) },
  tournaments: { rows: tournamentBoard, head: (r) => ({ total: Math.max(1, r[0]?.score ?? 1) }) },
};
/** The boards that also have a "this week" view. */
const WEEKLY = new Set<string>(["caught", "fishing", "mining", "achievements", "tournaments"]);

export function createApiServer(): http.Server {
  startWeeklyClock(); // the weekly boards' snapshot turns over at Monday 00:00 UTC (weekly.ts)
  // SECURITY (review 2026-12-23): nothing a request does may throw out of here. An uncaught error
  // restarts the whole game (index.ts), so one bad URL was a way to disconnect every player.
  return http.createServer((req, res) => {
    try { handle(req, res); }
    catch (e) {
      console.error("[http] a request failed:", (e as Error)?.message);
      try { if (!res.headersSent) res.statusCode = 500; res.end(); } catch { /* the socket is gone */ }
    }
  });
}
function handle(req: http.IncomingMessage, res: http.ServerResponse): void | http.ServerResponse {
    const allow = corsOrigin(req.headers.origin);
    if (allow) res.setHeader("Access-Control-Allow-Origin", allow);
    if (allow && allow !== "*") res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type");
    if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }

    stampPeer(req); // the address the connection really came from (ip.ts), so the proxy's word is only taken from the proxy
    if (overLimit(clientIp(req), req.method === "POST")) {
      res.statusCode = 429;
      res.setHeader("Retry-After", "60");
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ error: "slow down" }));
    }
    // An address that can't be read ("//", a bad escape) is a bad request, not a crash (audit 2026-12-17).
    let url: URL;
    try { url = new URL(req.url || "/", "http://localhost"); }
    catch { res.statusCode = 400; return res.end(); }

    // The website's leaderboards. `?board=` picks one; no board = "caught", which
    // is what the endpoint has always returned, so old clients keep working.
    //
    // `total` is the bar's denominator and differs per board: the DEX for caught
    // (898 species — this was once a hardcoded 300, and disagreed with the
    // profile), 45 milestones for progress, level 100 for fishing/mining.
    //
    // `?period=week` gives this week's gains instead (weekly.ts) on the boards that have one.
    // `?wallet=` adds `me`: that trainer's own rank and row, even when they are below the top 100.
    // The website's Tournaments page: formats, ban lists, schedule and prizes (tourinfo.ts).
    // Checked before the boards because it shares their /leaderboard prefix.
    // The website's Shops page: every shop and what it sells right now (shopinfo.ts).
    if (url.pathname === "/leaderboard/shops") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "public, max-age=60");
      return res.end(JSON.stringify(shopsInfo()));
    }
    // The website's Token page: $PLAY's figures, burns, what was spent in the game and the packs
    // sent out (tokeninfo.ts). It never rejects; kept there for 30 seconds.
    if (url.pathname === "/leaderboard/token") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "public, max-age=30");
      void tokenInfo().then((t) => res.end(JSON.stringify(t)), () => { res.statusCode = 502; res.end(JSON.stringify({ error: "unavailable" })); });
      return;
    }
    // The website's Events page: who won the latest events (eventwinners.ts; trainer names only).
    if (url.pathname === "/leaderboard/winners") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "public, max-age=60");
      return res.end(JSON.stringify({ at: Date.now(), winners: recentWinners(60) }));
    }
    if (url.pathname === "/leaderboard/tournament-rules") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "public, max-age=300");
      return res.end(JSON.stringify(tournamentRules()));
    }
    if (url.pathname.startsWith("/leaderboard")) {
      res.setHeader("Content-Type", "application/json");
      const asked = url.searchParams.get("board") ?? "caught";
      const week = url.searchParams.get("period") === "week" && WEEKLY.has(asked);
      // (hasOwn: "?board=constructor" found Object's own and threw, which restarted the game)
      const board = Object.hasOwn(BOARDS, asked) ? asked : "caught";
      const spec = BOARDS[board];
      const got = boardRows(`${board}:${week ? "week" : "all"}`, () => {
        const rows = week ? weeklyBoard(board as WeeklyMetric, Infinity) : spec.rows(Infinity);
        const head = week ? { total: Math.max(1, rows[0]?.score ?? 1) } : spec.head(rows);
        return { head, rows };
      });
      const wallet = url.searchParams.get("wallet");
      const myName = wallet && wallet.length <= 64 ? getName(wallet) : null;
      const at = myName ? got.rows.findIndex((r) => r.name === myName) : -1;
      return res.end(JSON.stringify({
        board, period: week ? "week" : "all", ...(week ? { weekEnds: weekEnds() } : {}),
        ...got.head,
        count: got.rows.length,
        players: got.rows.slice(0, BOARD_TOP),
        me: at >= 0 ? { rank: at + 1, ...got.rows[at] } : null,
      }));
    }

    // The vault's real on-chain holdings. The website calls THIS, never Helius —
    // the key stays here. Cached, so traffic doesn't multiply upstream calls.
    if (url.pathname.startsWith("/vault/holdings")) {
      res.setHeader("Content-Type", "application/json");
      getHoldings()
        .then((h) => res.end(JSON.stringify(h)))
        .catch(() => {
          res.statusCode = 502;
          res.end(JSON.stringify({ error: "upstream" }));
        });
      return;
    }

    // Full trainer profile for the website (read-only, allow-listed).
    //
    // Two ways in:
    //   ?wallet=  — your own profile, when the site knows your address.
    //   ?name=    — ANOTHER trainer's public profile, reached from the leaderboard.
    //
    // ★ The name lookup resolves to a wallet HERE, on the server, and the wallet
    //   never leaves this function. profileSummary() is an allow-list that carries
    //   no wallet field, so a visitor browsing someone else's profile cannot learn
    //   their address — which is the whole point of looking a trainer up by name.
    if (url.pathname.startsWith("/profile/summary")) {
      res.setHeader("Content-Type", "application/json");
      const name = url.searchParams.get("name");
      const w = name ? walletByName(name) : url.searchParams.get("wallet") || undefined;
      const summary = w ? profileSummary(w) : null;
      if (!summary) {
        res.statusCode = 404;
        return res.end(JSON.stringify({ error: "no trainer" }));
      }
      return res.end(JSON.stringify(summary));
    }

    // Maintenance mode (maintenance.ts), for the game's screen. GET: is it on, and the owner's line.
    // POST { token } or { wallet }: the same, and whether that account may come in anyway (admins, Global Mods).
    // Under /profile because the proxy already forwards it.
    if (url.pathname === "/profile/maintenance") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      if (req.method !== "POST") return res.end(JSON.stringify(maintenancePublic()));
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > MAX_BODY) { res.statusCode = 413; res.end(); req.destroy(); } });
      req.on("end", () => {
        // A session token only (audit 2026-12-31). A bare wallet address used to be answered too, to
        // skip the screen for staff: it let anyone ask "is this address an admin?" of any address.
        let token = "";
        try { token = String(JSON.parse(body || "{}")?.token ?? ""); } catch { /* nobody */ }
        res.end(JSON.stringify({ ...maintenancePublic(), allowed: maintenanceLets(verifySession(token) ?? undefined) }));
      });
      return;
    }

    // Something broke on a player's screen (clienterr.ts). Always the same empty answer.
    if (url.pathname === "/profile/clienterror" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > MAX_BODY) { res.statusCode = 413; res.end(); req.destroy(); } });
      req.on("end", () => {
        if (res.writableEnded) return;
        try { recordClientError(JSON.parse(body || "{}"), clientIp(req)); } catch { /* not a report */ }
        res.statusCode = 204; res.end();
      });
      return;
    }

    // Sign in: a signature buys a session token. Under /profile because the proxy already forwards it.
    if (url.pathname === "/profile/session" && req.method === "POST") {
      res.setHeader("Content-Type", "application/json");
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > MAX_BODY) { res.statusCode = 413; res.end(); req.destroy(); } });
      req.on("end", () => {
        try {
          const { wallet, ts, sig } = JSON.parse(body || "{}");
          if (!verifyLogin(String(wallet || ""), Number(ts), String(sig || ""))) {
            res.statusCode = 401;
            return res.end(JSON.stringify({ ok: false, error: "unsigned" }));
          }
          if (adminOnlyRefuses(String(wallet))) {
            res.statusCode = 403;
            return res.end(JSON.stringify({ ok: false, error: "private", message: "This is a private server." }));
          }
          res.end(JSON.stringify({ ok: true, token: issueSession(String(wallet)) }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: "bad request" }));
        }
      });
      return;
    }

    // Link Discord (sponsor.ts): Discord sends the player here with ?code&state after they approve.
    if (url.pathname === "/profile/discord/callback" && req.method === "GET") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      keepSponsors(pastPayments);
      const denied = url.searchParams.get("error");
      if (denied) return res.end(linkPage(false, "You cancelled the Discord login. Nothing was changed."));
      void finishLink(String(url.searchParams.get("code") ?? ""), String(url.searchParams.get("state") ?? "")).then((r) => {
        res.end(r.ok
          ? linkPage(true, `Linked to ${r.name || "your Discord account"}. ${r.sponsor ? "You have the Sponsor role in our Discord now." : "Reach Sponsor ($1,000 spent) and the Sponsor role is given to you automatically."}`)
          : linkPage(false, r.error ?? "Something went wrong."));
      });
      return;
    }

    // Username lookup/claim (server-side, keyed by wallet).
    if (url.pathname.startsWith("/profile")) {
      res.setHeader("Content-Type", "application/json");
      if (req.method === "POST") {
        let body = "";
        req.on("data", (c) => { body += c; if (body.length > MAX_BODY) { res.statusCode = 413; res.end(); req.destroy(); } });
        req.on("end", () => {
          try {
            const { wallet, name, ts, sig } = JSON.parse(body || "{}");
            const clean = String(name || "").trim();
            if (typeof wallet !== "string" || !wallet || wallet.length > 64) { // (an array was a fresh key each time: one wallet, any number of names)
              res.statusCode = 400;
              return res.end(JSON.stringify({ error: "bad request" }));
            }
            // Username rules (authoritative): 3–10 chars, letters and digits only.
            if (!/^[A-Za-z0-9]{3,10}$/.test(clean)) {
              res.statusCode = 400;
              return res.end(JSON.stringify({ ok: false, error: "invalid", message: "Name must be 3–10 letters or numbers." }));
            }
            // A name is an identity: prove you hold the wallet before claiming one.
            // Without this, anyone could POST a username onto any unclaimed wallet.
            if (!verifyClaim(String(wallet), clean, Number(ts), String(sig || ""))) {
              res.statusCode = 401;
              return res.end(JSON.stringify({ ok: false, error: "unsigned", message: "Wallet signature required." }));
            }
            if (adminOnlyRefuses(String(wallet))) {
              res.statusCode = 403;
              return res.end(JSON.stringify({ ok: false, error: "private", message: "This is a private server." }));
            }
            // A trainer name is permanent — never let an existing one be overwritten.
            const current = getName(wallet);
            if (current) {
              res.statusCode = 409;
              return res.end(JSON.stringify({ ok: false, error: "exists", name: current, message: "This wallet already has a trainer name." }));
            }
            // Admin names are never up for grabs (ranks.ts): registering one would make an admin.
            if (reservedName(clean, String(wallet))) {
              res.statusCode = 409;
              return res.end(JSON.stringify({ ok: false, error: "taken" }));
            }
            // Usernames are unique: reject if another wallet already holds it.
            if (isNameTaken(clean, wallet)) {
              res.statusCode = 409;
              return res.end(JSON.stringify({ ok: false, error: "taken" }));
            }
            setName(wallet, clean);
            // That signature proved the wallet, so a new trainer needn't sign a second time.
            res.end(JSON.stringify({ ok: true, name: getName(wallet), token: issueSession(String(wallet)) }));
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "bad request" }));
          }
        });
        return;
      }
      const w = url.searchParams.get("wallet") || undefined;
      return res.end(JSON.stringify({ name: getName(w), hasLook: hasAppearance(w) }));
    }

    res.statusCode = 404;
    res.end("not found");
}
