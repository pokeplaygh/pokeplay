// Clans, as the ORIGINAL had them (its client's own strings and calls: create at the Clan
// Registration Center, invite / kick / leave / disband, roles, clan chat, a clan bank, and a
// roster that is upgraded with money from the bank, up to 50).
//
// The original kept the numbers on its server, so these are the owner's answers (2026-12-06):
//   · creating a clan costs ₽100,000;
//   · a new clan holds 20; each upgrade adds 10 and is paid from the bank: ₽500,000, ₽1,000,000,
//     ₽1,500,000 (so three upgrades reach the original's 50);
//   · the ranks that may fight in Clan Wars are Leader, General and Warrior, a clan has at most 20
//     of them, and a member can only be made one after 7 days in the clan (the original's rules,
//     from PPOBuddy's Clan Wars guide).
// Who may do what is the original's (its forum guide, "Clans"), since 2026-12-07: a clan can have
// several Leaders ("another leader can demote the clans creator"); a Leader withdraws, upgrades,
// promotes to any rank and removes anyone; a General "can ... promote others to general or kick,
// they cannot kick leaders"; the lowest rank is the Recruit.
// And these are Claude's, where nothing was recorded: that the 7 days
// apply to General as well as Warrior, that the bank holds money only, and that a disbanded
// clan's bank goes back to its leader.
export type ClanRole = "leader" | "general" | "warrior" | "member";
export const CLAN_ROLES: ClanRole[] = ["leader", "general", "warrior", "member"];
export const CLAN_ROLE_NAME: Record<ClanRole, string> = { leader: "Leader", general: "General", warrior: "Warrior", member: "Recruit" };
const RANK: Record<ClanRole, number> = { leader: 3, general: 2, warrior: 1, member: 0 };

export const CLAN_CREATE_COST = 100_000;
export const CLAN_START_SIZE = 20;
export const CLAN_UPGRADE_STEP = 10;
export const CLAN_MAX_SIZE = 50;
export const CLAN_UPGRADE_COST = [500_000, 1_000_000, 1_500_000];
export const CLAN_FIGHTER_MAX = 20;
export const CLAN_FIGHTER_WAIT_MS = 7 * 86400_000;
/** An invitation waits this long for an answer (so it reaches a player who was offline). */
export const CLAN_INVITE_KEEP_MS = 7 * 86400_000;
/** While an invitation is this fresh, another clan can't replace it with its own. */
export const CLAN_INVITE_MS = 5 * 60_000;

/** The ranks that may fight in Clan Wars. */
export const isFighter = (r: ClanRole): boolean => r !== "member";

/** The next roster upgrade for a clan of this size, or null at the top. */
export function clanUpgrade(size: number): { size: number; cost: number } | null {
  if (size >= CLAN_MAX_SIZE) return null;
  const step = Math.max(0, Math.round((size - CLAN_START_SIZE) / CLAN_UPGRADE_STEP));
  return { size: Math.min(CLAN_MAX_SIZE, size + CLAN_UPGRADE_STEP), cost: CLAN_UPGRADE_COST[Math.min(step, CLAN_UPGRADE_COST.length - 1)] };
}

/** Why this can't be a clan's name, or null if it can. */
export function clanNameProblem(name: string): string | null {
  const n = name.trim();
  if (n.length < 3 || n.length > 20) return "A clan name is 3 to 20 characters long.";
  if (!/^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/.test(n)) return "A clan name is letters and numbers, with single spaces between words.";
  return null;
}

// Who may do what.
export const canInvite = (r: ClanRole): boolean => RANK[r] >= RANK.general;
/** May `by` remove `target` from the clan? (Nobody removes the leader, or themselves.) */
export const canKick = (by: ClanRole, target: ClanRole): boolean => by === "leader" || (by === "general" && target !== "leader");
/** May `by` change `target` (who is `from`) to `to`? The leader may do anything, including hand
 *  the clan over; a general may move people between Member and Warrior. */
export function canSetRole(by: ClanRole, from: ClanRole, to: ClanRole): boolean {
  if (from === to) return false;
  if (by === "leader") return true; // "promote others to all ranks", and "another leader can demote the clans creator"
  return by === "general" && RANK[from] <= RANK.warrior && RANK[to] <= RANK.general; // "promote others to general"
}
export const canWithdraw = (r: ClanRole): boolean => r === "leader";
export const canUpgrade = (r: ClanRole): boolean => r === "leader";

/** The clan rankings: by Clan War points in all, then wars won, then the older clan first
 *  (Claude's order: the original's was not recorded). */
export const CLAN_RANK_ROWS = 20;
export interface ClanRank { rank: number; name: string; points: number; wins: number; members: number; mine: boolean }
export interface ClanRanking { rows: ClanRank[]; /** the asker's own clan, when it is below the rows shown */ mine: ClanRank | null; clans: number }

/** What a member's clan window shows. */
export interface ClanView {
  name: string; role: ClanRole; bank: number; size: number; created: number;
  members: { id: string; name: string; role: ClanRole; joined: number; online: boolean; me: boolean }[];
  upgrade: { size: number; cost: number } | null;
  /** Clan Wars: points scored in all, and wars won. */
  warPoints: number; warWins: number;
}
