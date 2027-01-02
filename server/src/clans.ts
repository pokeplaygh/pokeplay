// Clans: the server's side (rules and sources in shared clans.ts).
//
// Clans belong to nobody's save: they are world state, kept in `clans.json` beside the saves (in
// PP_DATA_DIR, outside the deploy tree, written whole and atomically on every change, like
// world.json). Members are held by WALLET; names are looked up when a roster is shown.
//
// Everything here only moves clan state. Money leaving or entering a PLAYER (the creation fee, a
// deposit, a withdrawal) is the room's to do, around these calls. Invitations are kept in the same
// file, so one sent to a player who is offline is still there when they next sign in.
import fs from "node:fs";
import path from "node:path";
import {
  CLAN_FIGHTER_MAX, CLAN_FIGHTER_WAIT_MS, CLAN_INVITE_KEEP_MS, CLAN_INVITE_MS, CLAN_ROLE_NAME, CLAN_START_SIZE, canInvite, canKick, canSetRole, canUpgrade,
  canWithdraw, clanNameProblem, clanUpgrade, isFighter, CLAN_RANK_ROWS, type ClanRank, type ClanRanking, type ClanRole, type ClanView,
} from "@pn/shared";

export interface Clan {
  id: string; name: string; created: number; bank: number; size: number;
  /** Clan Wars: points scored in all, and wars won. */
  warPoints?: number; warWins?: number;
  members: Record<string, { role: ClanRole; joined: number }>; // by wallet
}
type Result<T = {}> = ({ error: string } & { [K in keyof T]?: undefined }) | ({ error?: undefined } & T);

const file = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "clans.json");
let clans = new Map<string, Clan>();
let byWallet = new Map<string, string>(); // wallet -> clan id
let loaded = false;
let persist = true;
const invites = new Map<string, { clan: string; by: string; at: number }>(); // invited wallet -> the offer

function index() {
  byWallet = new Map();
  for (const c of clans.values()) for (const w of Object.keys(c.members)) byWallet.set(w, c.id);
}
function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), "utf8"));
    clans = new Map((Array.isArray(raw?.clans) ? raw.clans : []).map((c: Clan) => [c.id, c]));
    index();
    for (const [w, i] of Array.isArray(raw?.invites) ? raw.invites : []) if (typeof w === "string" && clans.has(i?.clan)) invites.set(w, i);
    console.log(`[clans] ${clans.size} clans loaded from disk`);
  } catch { /* no file yet: no clans */ }
}
function flush() {
  if (!persist) return;
  try {
    const f = file();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + ".tmp", JSON.stringify({ clans: [...clans.values()], invites: [...invites] }));
    fs.renameSync(f + ".tmp", f); // atomic: a crash mid-write can't leave a torn file
  } catch (e: any) { console.warn("[clans] could not persist clans.json:", e?.message); }
}

/** For tests: start empty, and keep off the disk. */
export function resetClans(): void { clans = new Map(); byWallet = new Map(); invites.clear(); loaded = true; persist = false; }

export function clanOf(wallet: string | undefined): Clan | undefined {
  load();
  return wallet ? clans.get(byWallet.get(wallet) ?? "") : undefined;
}
export const roleOf = (wallet: string | undefined): ClanRole | undefined => (wallet ? clanOf(wallet)?.members[wallet]?.role : undefined);
export const allClans = (): Clan[] => { load(); return [...clans.values()]; };
export const clanById = (id: string): Clan | undefined => { load(); return clans.get(id); };
const fighters = (c: Clan) => Object.values(c.members).filter((m) => isFighter(m.role)).length;

/** Found a clan. (The room checks the founder can pay first, and takes the fee once this succeeds.) */
export function createClan(wallet: string, name: string, now: number): Result<{ clan: Clan }> {
  load();
  if (byWallet.has(wallet)) return { error: "You are already in a clan." };
  const problem = clanNameProblem(name);
  if (problem) return { error: problem };
  const clean = name.trim();
  if ([...clans.values()].some((c) => c.name.toLowerCase() === clean.toLowerCase())) return { error: "Clan name already in use." };
  const clan: Clan = { id: `c${now.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`, name: clean, created: now, bank: 0, size: CLAN_START_SIZE, members: { [wallet]: { role: "leader", joined: now } } };
  clans.set(clan.id, clan);
  byWallet.set(wallet, clan.id);
  invites.delete(wallet);
  flush();
  return { clan };
}

/** Invite a player. One invitation at a time waits for an answer. */
export function invite(by: string, target: string, targetName: string, now: number): Result<{ clan: Clan }> {
  const c = clanOf(by);
  if (!c) return { error: "You are not in a clan." };
  if (!canInvite(c.members[by].role)) return { error: "You don't have permission to do that." };
  if (target === by) return { error: "You can't invite yourself to the clan!" };
  if (c.members[target]) return { error: `${targetName} is already a member of the clan.` };
  if (byWallet.has(target)) return { error: `${targetName} is already a member of another clan!` };
  if (Object.keys(c.members).length >= c.size) return { error: "The clan is full. Upgrade the roster size before adding new members." };
  const waiting = invites.get(target);
  if (waiting && now - waiting.at < CLAN_INVITE_MS && waiting.clan !== c.id) return { error: `${targetName} already has an invite to answer first.` };
  invites.set(target, { clan: c.id, by, at: now });
  flush();
  return { clan: c };
}
/** The invitation waiting for this player, if it still stands. */
export function inviteFor(wallet: string, now: number): { clan: Clan; by: string } | null {
  const i = invites.get(wallet);
  const c = i && clans.get(i.clan);
  if (!i || !c || now - i.at >= CLAN_INVITE_KEEP_MS) { invites.delete(wallet); return null; }
  return { clan: c, by: i.by };
}
export function acceptInvite(wallet: string, now: number): Result<{ clan: Clan }> {
  const i = inviteFor(wallet, now);
  if (!i) return { error: "Couldn't find a matching clan invite." };
  invites.delete(wallet);
  if (byWallet.has(wallet)) return { error: "You are already in a clan." };
  const c = i.clan;
  if (Object.keys(c.members).length >= c.size) return { error: "The clan is full. Upgrade the roster size before adding new members." };
  c.members[wallet] = { role: "member", joined: now };
  byWallet.set(wallet, c.id);
  flush();
  return { clan: c };
}
export function rejectInvite(wallet: string): void { if (invites.delete(wallet)) flush(); }

export function leave(wallet: string): Result<{ clan: Clan }> {
  const c = clanOf(wallet);
  if (!c) return { error: "You are not in a clan." };
  if (c.members[wallet].role === "leader") return { error: "A leader must disband the clan, not leave it" };
  delete c.members[wallet];
  byWallet.delete(wallet);
  flush();
  return { clan: c };
}

export function kick(by: string, target: string): Result<{ clan: Clan }> {
  const c = clanOf(by);
  if (!c) return { error: "You are not in a clan." };
  const t = c.members[target];
  if (!t) return { error: "That player is not in your clan." };
  if (target === by || !canKick(c.members[by].role, t.role)) return { error: "You don't have permission to do that." };
  delete c.members[target];
  byWallet.delete(target);
  flush();
  return { clan: c };
}

/** Change a member's rank. A clan can have several Leaders (the original's rule). */
export function setRole(by: string, target: string, role: ClanRole, now: number): Result<{ clan: Clan }> {
  const c = clanOf(by);
  if (!c) return { error: "You are not in a clan." };
  const t = c.members[target];
  if (!t) return { error: "That player is not in your clan." };
  if (target === by || !canSetRole(c.members[by].role, t.role, role)) return { error: "You don't have permission to do that." };
  if (isFighter(role) && !isFighter(t.role)) {
    const days = Math.ceil((t.joined + CLAN_FIGHTER_WAIT_MS - now) / 86400_000);
    if (days > 0) return { error: `A member can only be made a ${CLAN_ROLE_NAME[role]} after 7 days in the clan (${days} more day${days === 1 ? "" : "s"}).` };
    if (fighters(c) >= CLAN_FIGHTER_MAX) return { error: `A clan can have at most ${CLAN_FIGHTER_MAX} Leaders, Generals and Warriors.` };
  }
  t.role = role;
  flush();
  return { clan: c };
}

/** Disband: everyone is out, and what was in the bank comes back (the room pays it to the leader). */
export function disband(by: string): Result<{ clan: Clan; members: string[]; bank: number }> {
  const c = clanOf(by);
  if (!c) return { error: "You are not in a clan." };
  if (c.members[by].role !== "leader") return { error: "You don't have permission to disband the clan." };
  const members = Object.keys(c.members);
  for (const w of members) byWallet.delete(w);
  clans.delete(c.id);
  for (const [w, i] of invites) if (i.clan === c.id) invites.delete(w);
  flush();
  return { clan: c, members, bank: c.bank };
}

/** Put money in the bank. (The room has already taken it from the player.) */
export function deposit(wallet: string, amount: number): Result<{ clan: Clan }> {
  const c = clanOf(wallet);
  if (!c) return { error: "You are not in a clan." };
  if (!(amount > 0) || !Number.isInteger(amount)) return { error: "That is not an amount." };
  c.bank += amount;
  flush();
  return { clan: c };
}
/** Take money out. (The room pays it to the player.) */
export function withdraw(by: string, amount: number): Result<{ clan: Clan }> {
  const c = clanOf(by);
  if (!c) return { error: "You are not in a clan." };
  if (!canWithdraw(c.members[by].role)) return { error: "You don't have permission to do that." };
  if (!(amount > 0) || !Number.isInteger(amount)) return { error: "That is not an amount." };
  if (c.bank < amount) return { error: "The clan bank does not hold that much." };
  c.bank -= amount;
  flush();
  return { clan: c };
}
/** Buy the next roster upgrade from the bank. */
export function upgrade(by: string): Result<{ clan: Clan }> {
  const c = clanOf(by);
  if (!c) return { error: "You are not in a clan." };
  if (!canUpgrade(c.members[by].role)) return { error: "You don't have permission to do that." };
  const next = clanUpgrade(c.size);
  if (!next) return { error: "You already have the maximum roster size of 50" };
  if (c.bank < next.cost) return { error: `You need ₽${next.cost.toLocaleString("en-US")} in the clan bank to upgrade your roster size` };
  c.bank -= next.cost;
  c.size = next.size;
  flush();
  return { clan: c };
}

/** A Clan War ended: add what this clan scored to its record. */
export function addWarResult(id: string, points: number, won: boolean): void {
  const c = clanById(id);
  if (!c) return;
  c.warPoints = (c.warPoints ?? 0) + points;
  if (won) c.warWins = (c.warWins ?? 0) + 1;
  flush();
}

/** The clan rankings, as this player sees them (their own clan marked, and added below if it is not in the rows). */
export function clanRanking(wallet: string | undefined, rows = CLAN_RANK_ROWS): ClanRanking {
  const own = clanOf(wallet)?.id;
  const all: ClanRank[] = allClans()
    .sort((a, b) => (b.warPoints ?? 0) - (a.warPoints ?? 0) || (b.warWins ?? 0) - (a.warWins ?? 0) || a.created - b.created || a.name.localeCompare(b.name))
    .map((c, i) => ({ rank: i + 1, name: c.name, points: c.warPoints ?? 0, wins: c.warWins ?? 0, members: Object.keys(c.members).length, mine: c.id === own }));
  const mine = all.find((r) => r.mine);
  return { rows: all.slice(0, rows), mine: mine && mine.rank > rows ? mine : null, clans: all.length };
}

/** A member's clan window. `name` and `online` come from the room. */
export function clanView(wallet: string, name: (w: string) => string, online: (w: string) => boolean): ClanView | null {
  const c = clanOf(wallet);
  if (!c) return null;
  const order: Record<ClanRole, number> = { leader: 0, general: 1, warrior: 2, member: 3 };
  const members = Object.entries(c.members)
    .map(([w, m]) => ({ id: name(w), name: name(w), role: m.role, joined: m.joined, online: online(w), me: w === wallet }))
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
  return { name: c.name, role: c.members[wallet].role, bank: c.bank, size: c.size, created: c.created, members, upgrade: clanUpgrade(c.size), warPoints: c.warPoints ?? 0, warWins: c.warWins ?? 0 };
}
