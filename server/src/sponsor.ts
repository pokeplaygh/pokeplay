// Sponsors (2026-12-16): a trainer who has spent $1,000 or more of REAL money in the game.
// Real money = on-chain payments the server verified (playbuy.ts: Credits packs and PokePlay Shop
// items bought with SOL). Collector Crypt packs do NOT count (the owner's decision): that money goes
// to Collector Crypt, not to us.
//
// A Sponsor gets a purple name in the game (chat, nameplate, Online list) and, once they link their
// Discord account (Settings → Link Discord), the "Sponsor" role in the PokePlay Discord, which opens
// #sponsor-chat. Linking uses Discord's own login (OAuth2, scopes identify + guilds.join), so the
// link is proven, never typed in; guilds.join also adds them to the server if they aren't in it.
//
// Kept in sponsors.json in the data folder, by wallet, never on the save (the save is partly the
// client's to write): { usd, discordId?, discordName?, roleOk? }.
//
// Discord settings (server env; all needed for linking, none for the purple name):
//   DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI (…/profile/discord/callback),
//   DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, DISCORD_SPONSOR_ROLE_ID
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const SPONSOR_USD = 1000;

/** manual: set by an admin in the Dev Panel. "on" = Sponsor whatever was spent, "off" = never. */
export type SponsorMode = "auto" | "on" | "off";
interface Rec { usd: number; discordId?: string; discordName?: string; roleOk?: boolean; manual?: "on" | "off" }
let recs: Record<string, Rec> = {};
let file: string | null = null;

/** A one-off backfill source: every verified payment made before this file existed. */
export type PastPayments = () => Array<{ wallet: string; usd: number }>;

/** Read sponsors.json (once). When it doesn't exist yet, it is built from the past payments. */
export function keepSponsors(past?: PastPayments, f = path.join(process.env.PP_DATA_DIR || process.cwd(), "sponsors.json")) {
  if (file === f) return;
  file = f;
  recs = {};
  try {
    const raw = JSON.parse(fs.readFileSync(f, "utf8"));
    for (const [w, r] of Object.entries<any>(raw ?? {})) {
      if (!r || typeof r !== "object") continue;
      recs[w] = { usd: Math.max(0, Number(r.usd) || 0) };
      if (typeof r.discordId === "string") recs[w].discordId = r.discordId;
      if (typeof r.discordName === "string") recs[w].discordName = r.discordName;
      if (r.roleOk === true) recs[w].roleOk = true;
      if (r.manual === "on" || r.manual === "off") recs[w].manual = r.manual;
    }
  } catch {
    if (past) {
      for (const p of past()) if (p.wallet && p.usd > 0) rec(p.wallet).usd = cents(rec(p.wallet).usd + p.usd);
      const n = Object.keys(recs).length;
      if (n) console.log(`[sponsor] built sponsors.json from ${n} past buyer(s)`);
    }
    save();
  }
}
function save() {
  if (!file) return;
  try { fs.writeFileSync(file + ".tmp", JSON.stringify(recs, null, 1)); fs.renameSync(file + ".tmp", file); }
  catch (e: any) { console.warn("[sponsor] could not save:", e?.message); }
}
export function resetSponsors() { recs = {}; file = null; states.clear(); }

const cents = (n: number) => Math.round(n * 100) / 100;
const rec = (w: string): Rec => (recs[w] ??= { usd: 0 });

export const spentUsd = (wallet?: string): number => (wallet ? recs[wallet]?.usd ?? 0 : 0);
export const sponsorMode = (wallet?: string): SponsorMode => (wallet ? recs[wallet]?.manual ?? "auto" : "auto");
export const isSponsor = (wallet?: string): boolean => {
  const m = sponsorMode(wallet);
  return m === "on" || (m === "auto" && spentUsd(wallet) >= SPONSOR_USD);
};

/** Dev Panel: make someone a Sponsor by hand, take it away, or go back to automatic ($1000+).
 *  The Discord role follows: given when they become one, taken when they stop. */
export async function setSponsorMode(wallet: string, mode: SponsorMode): Promise<boolean> {
  const was = isSponsor(wallet);
  const r = rec(wallet);
  if (mode === "auto") delete r.manual; else r.manual = mode;
  save();
  const now = isSponsor(wallet);
  if (now && !was) { r.roleOk = false; save(); await syncRole(wallet); }
  if (!now && was) await dropRole(wallet);
  return now;
}

/** Take the Discord Sponsor role away (manual "off"). */
async function dropRole(wallet: string) {
  const r = recs[wallet];
  if (!r?.discordId) return;
  if (await dropRoleOf(r.discordId, "PokePlay Sponsor removed in the Dev Panel")) { r.roleOk = false; save(); }
}
/** Remove the Sponsor role from one Discord account. True when it is gone (or they aren't in the server). */
async function dropRoleOf(discordId: string, why: string): Promise<boolean> {
  if (!discordConfigured()) return false;
  const e = env();
  try {
    const res = await http(`${API}/guilds/${e.guild}/members/${discordId}/roles/${e.role}`, {
      method: "DELETE", headers: { Authorization: `Bot ${e.bot}`, "X-Audit-Log-Reason": why },
    });
    return res.ok || res.status === 404;
  } catch (err: any) { console.warn("[sponsor] role removal failed:", err?.message); return false; }
}
export const discordOf = (wallet?: string): string | undefined => (wallet ? recs[wallet]?.discordName : undefined);

/** Count a verified real-money payment. Returns true when this payment made them a Sponsor. */
export function addSpend(wallet: string, usd: number): boolean {
  if (!wallet || !(usd > 0)) return false;
  const was = isSponsor(wallet);
  rec(wallet).usd = cents(rec(wallet).usd + usd);
  save();
  const now = isSponsor(wallet);
  if (now && !was) { console.log(`[sponsor] ${wallet.slice(0, 6)} became a Sponsor ($${rec(wallet).usd})`); void syncRole(wallet); }
  return now && !was;
}

// ── Discord ──
const env = () => ({
  clientId: process.env.DISCORD_CLIENT_ID ?? "",
  secret: process.env.DISCORD_CLIENT_SECRET ?? "",
  redirect: process.env.DISCORD_REDIRECT_URI ?? "",
  bot: process.env.DISCORD_BOT_TOKEN ?? "",
  guild: process.env.DISCORD_GUILD_ID ?? "",
  role: process.env.DISCORD_SPONSOR_ROLE_ID ?? "",
});
export const discordConfigured = (): boolean => Object.values(env()).every(Boolean);
const API = "https://discord.com/api/v10";
type Fetch = typeof fetch;
// Every Discord call gives up after 10 s, so a stalled Discord never leaves the "linked" page hanging.
let http: Fetch = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
/** Tests swap in a fake Discord. */
export function setDiscordFetch(f: Fetch) { http = f; }

/** Link attempts in flight: state → wallet. A state is single-use and lasts 10 minutes. */
const states = new Map<string, { wallet: string; at: number }>();
const STATE_MS = 10 * 60_000;

/** The Discord login page for this wallet's link, or null when linking isn't set up here. */
export function linkUrl(wallet: string, now = Date.now()): string | null {
  if (!wallet || !discordConfigured()) return null;
  // One link in flight per trainer: a new one replaces the old (so spamming the button can't pile them up).
  for (const [s, v] of states) if (now - v.at > STATE_MS || v.wallet === wallet) states.delete(s);
  const state = crypto.randomBytes(18).toString("base64url");
  states.set(state, { wallet, at: now });
  const e = env();
  const q = new URLSearchParams({ client_id: e.clientId, response_type: "code", redirect_uri: e.redirect, scope: "identify guilds.join", state, prompt: "consent" });
  return `https://discord.com/oauth2/authorize?${q}`;
}

/** Discord sent the player back with `code`: prove who they are, store the link, join + role. */
export async function finishLink(code: string, state: string, now = Date.now()): Promise<{ ok?: boolean; name?: string; sponsor?: boolean; error?: string }> {
  const st = states.get(state);
  states.delete(state);
  if (!st || now - st.at > STATE_MS) return { error: "This link has expired. Start again from the game (Settings → Link Discord)." };
  if (!code) return { error: "Discord didn't approve the link." };
  const e = env();
  try {
    const tok = await http(`${API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: e.clientId, client_secret: e.secret, grant_type: "authorization_code", code, redirect_uri: e.redirect }),
    });
    const t: any = await tok.json().catch(() => null);
    if (!tok.ok || !t?.access_token) { console.warn("[sponsor] token exchange failed", tok.status); return { error: "Discord didn't accept the link. Try again." }; }
    const meRes = await http(`${API}/users/@me`, { headers: { Authorization: `Bearer ${t.access_token}` } });
    const me: any = await meRes.json().catch(() => null);
    if (!meRes.ok || typeof me?.id !== "string") return { error: "Couldn't read your Discord account. Try again." };
    // One Discord account belongs to one trainer: linking it here unlinks it anywhere else.
    let hadRole = false; // this Discord account got the role through another trainer
    for (const [w, r] of Object.entries(recs)) if (w !== st.wallet && r.discordId === me.id) { hadRole ||= !!r.roleOk; delete r.discordId; delete r.discordName; delete r.roleOk; }
    const r = rec(st.wallet);
    // ...and one trainer has one Discord account: relinking to another account takes the role off
    // the old one, or a Sponsor could hand the role to any number of accounts by relinking.
    const old = r.discordId && r.discordId !== me.id && r.roleOk ? r.discordId : null;
    r.discordId = me.id;
    r.discordName = String(me.global_name || me.username || "").slice(0, 40);
    r.roleOk = false;
    save();
    // Join the server (no-op when already in it). A Sponsor joins with the role already on.
    const sponsor = isSponsor(st.wallet);
    await http(`${API}/guilds/${e.guild}/members/${me.id}`, {
      method: "PUT",
      headers: { Authorization: `Bot ${e.bot}`, "Content-Type": "application/json" },
      body: JSON.stringify({ access_token: t.access_token, ...(sponsor ? { roles: [e.role] } : {}) }),
    }).catch(() => null);
    if (old) await dropRoleOf(old, "PokePlay Sponsor moved to another Discord account");
    if (sponsor) await syncRole(st.wallet);
    else if (hadRole) await dropRoleOf(me.id, "PokePlay Sponsor: linked to a trainer who isn't a Sponsor");
    console.log(`[sponsor] ${st.wallet.slice(0, 6)} linked Discord ${me.id}${sponsor ? " (Sponsor)" : ""}`);
    return { ok: true, name: r.discordName, sponsor };
  } catch (err: any) {
    console.warn("[sponsor] link failed:", err?.message);
    return { error: "Couldn't reach Discord. Try again in a moment." };
  }
}

/** Give a linked Sponsor the Discord role, if they don't have it yet. Called when they become a
 *  Sponsor, when they link, and on every join (in case they weren't in the server before). */
export async function syncRole(wallet?: string): Promise<boolean> {
  const r = wallet ? recs[wallet] : undefined;
  if (!r?.discordId || r.roleOk || !isSponsor(wallet) || !discordConfigured()) return !!r?.roleOk;
  const e = env();
  try {
    const res = await http(`${API}/guilds/${e.guild}/members/${r.discordId}/roles/${e.role}`, {
      method: "PUT", headers: { Authorization: `Bot ${e.bot}`, "X-Audit-Log-Reason": "PokePlay Sponsor ($1000+ spent)" },
    });
    if (res.ok) { r.roleOk = true; save(); console.log(`[sponsor] gave the Discord role to ${wallet!.slice(0, 6)}`); return true; }
    if (res.status !== 404) console.warn(`[sponsor] role for ${wallet!.slice(0, 6)} failed: ${res.status}`); // 404 = not in the server (yet)
  } catch (err: any) { console.warn("[sponsor] role failed:", err?.message); }
  return false;
}
