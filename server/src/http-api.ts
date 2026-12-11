// The website-facing HTTP API (leaderboard + trainer profile).
//
// Runs on its own port so it never interferes with Colyseus matchmaking; Caddy
// proxies /leaderboard and /profile to it in prod. Kept in its own module (no
// Colyseus imports) so it can be booted on its own by tests.
import http from "node:http";
import { leaderboard } from "./leaderboard.js";
import { getName, setName, isNameTaken, hasAppearance, walletByName } from "./saves.js";
import { issueSession, verifyClaim, verifyLogin } from "./wallet-auth.js";
import { reservedName, adminOnlyRefuses } from "./ranks.js";

/** The sign-in and name-claim bodies are a few hundred bytes. Anything far bigger is refused
 *  (audit 2026-12-08: there was no cap, so one POST could stream gigabytes into memory). */
const MAX_BODY = 4096;
import { profileSummary, DEX_TOTAL } from "./profile.js";
import {
  progressBoard, fishingBoard, miningBoard, towerBoard,
  MILESTONE_TOTAL, BADGE_TOTAL, E4_TOTAL, MAX_LEVEL, TOWER_BAR,
} from "./boards.js";
import { getHoldings } from "./vault.js";

/** PP_CORS_ORIGINS (comma list, e.g. "https://pokeplay.fun,https://play.pokeplay.fun"): only those
 *  sites may read the API from a browser. Unset: any site, as before. The API sets no cookies (a
 *  session is a token the page holds), so "*" exposes only public data; this is a tightening for
 *  when every site that uses it is known (security follow-up 2026-12-08). */
const CORS = (process.env.PP_CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const corsOrigin = (origin: string | undefined): string | null =>
  !CORS.length ? "*" : origin && (CORS.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin)) ? origin : null;

export function createApiServer(): http.Server {
  return http.createServer((req, res) => {
    const allow = corsOrigin(req.headers.origin);
    if (allow) res.setHeader("Access-Control-Allow-Origin", allow);
    if (allow && allow !== "*") res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type");
    if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }

    const url = new URL(req.url || "/", "http://localhost");

    // The website's leaderboards. `?board=` picks one; no board = "caught", which
    // is what the endpoint has always returned, so old clients keep working.
    //
    // `total` is the bar's denominator and differs per board: the DEX for caught
    // (898 species — this was once a hardcoded 300, and disagreed with the
    // profile), 45 milestones for progress, level 100 for fishing/mining.
    if (url.pathname.startsWith("/leaderboard")) {
      res.setHeader("Content-Type", "application/json");
      const board = url.searchParams.get("board") ?? "caught";
      switch (board) {
        case "progress":
          return res.end(JSON.stringify({
            board, total: MILESTONE_TOTAL, badgeTotal: BADGE_TOTAL, e4Total: E4_TOTAL,
            players: progressBoard(100),
          }));
        case "fishing":
          return res.end(JSON.stringify({ board, total: MAX_LEVEL, players: fishingBoard(100) }));
        case "mining":
          return res.end(JSON.stringify({ board, total: MAX_LEVEL, players: miningBoard(100) }));
        case "tower":
          return res.end(JSON.stringify({ board, total: TOWER_BAR, players: towerBoard(100) }));
        default:
          return res.end(JSON.stringify({
            board: "caught", total: DEX_TOTAL,
            players: leaderboard(100).map((p) => ({ ...p, score: p.caught })),
          }));
      }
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
            if (!wallet) {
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
  });
}
