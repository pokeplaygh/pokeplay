// Account ranks. The server is the source of truth and tells each client its
// rank on join. You can grant a rank by WALLET or by USERNAME — usernames are
// unique (enforced on /profile), so granting by name is safe and convenient
// (no need to look up wallets). Edit the lists below to manage ranks.

export type Rank = "admin" | "player";

// Admin is granted by WALLET (2026-12-08): the owner's one dev account, named "dev" on live. The
// address is a SERVER SETTING, PP_ADMIN_WALLETS (comma list, systemd drop-in admin.conf), and never in
// the code: it is the owner's private wallet and the repos are mirrored publicly. Read on each call,
// so a test can set it. Earlier admin wallets and names are all retired.
const adminWallets = (): Set<string> =>
  new Set((process.env.PP_ADMIN_WALLETS ?? "").split(",").map((s) => s.trim()).filter(Boolean));

// Usernames are matched case-insensitively. NOTE: a name listed here is an OPEN
// admin slot — whoever registers it becomes admin on their next join, whether or
// not the account exists today. ("test3" was removed 2026-07-10 for that reason.)
// Empty since 2026-12-08: admin is by wallet now (the owner's old "aass" account was deleted).
const ADMIN_NAMES = new Set<string>([]);
// ⚠ "dev" is the TEST admin: every local server, e2e script and the staging twin signs in as it. It
// used to be listed above, which made it an OPEN admin slot on live — anyone who registered "dev"
// there would have been an admin on their next join (security audit 2026-12-08). It is an admin
// only off production now, and on production nobody can register it (http-api.ts reservedName).
const TEST_ADMIN_NAMES = new Set<string>(["dev"]);
const production = () => process.env.NODE_ENV === "production";

export function rankOf(wallet?: string, name?: string): Rank {
  if (wallet && adminWallets().has(wallet)) return "admin";
  const n = name?.trim().toLowerCase();
  if (n && (ADMIN_NAMES.has(n) || (!production() && TEST_ADMIN_NAMES.has(n)))) return "admin";
  return "player";
}

/** Names the test bots use (e2e scripts, the staging twin): "dev", "tst…", "Player-…", "secplayer",
 *  "secwatch", "bot…". On production nobody may register one, so a name like this is always a bot. */
const TEST_NAME = /^(dev|tst\d*|player-[a-z0-9]{1,8}|secplayer|secwatch|bot\d*)$/i;

/** Names that read as staff or as the game itself (audit 2026-12-17). A whisper from "Admin" or
 *  "Support" asking for a seed phrase is the oldest trick in a wallet game, and whispers carry no
 *  rank colour. Nobody may register one (an admin wallet aside). Accounts that already have one keep it. */
const STAFF_LIKE = /^(admin\d*|admins|administrator|adm1n\d*|mod\d*|mods|moderator|gmod|globalmod|chatmod|staff\d*|system|server|support\d*|owner|official\d*|pokeplay\d*|pokeplayhq|gm\d*|gamemaster|devs|devteam|developer|helpdesk|treasury)$/i;

/** A name a NEW account may not take: an admin name (registering it would make an admin), and on
 *  production a test bot's name too ("dev" included). An admin WALLET may take any of them: that is
 *  how the owner's wallet gets the name "dev" on live. */
export function reservedName(name: string, wallet?: string): boolean {
  if (wallet && adminWallets().has(wallet)) return false;
  const n = name.trim().toLowerCase();
  return ADMIN_NAMES.has(n) || STAFF_LIKE.test(n) || (production() && (TEST_ADMIN_NAMES.has(n) || TEST_NAME.test(n)));
}

/** Never on a leaderboard (2026-12-08): the admin account and the test bots. */
export function hiddenFromBoards(wallet?: string, name?: string): boolean {
  if (wallet && adminWallets().has(wallet)) return true;
  return !!name && TEST_NAME.test(name.trim());
}

/** The owner's PRIVATE dev server (dev.pokeplay.fun, unit pokeplay-dev, PP_ADMIN_ONLY=1): only an
 *  admin wallet may sign in, claim a name or join. Everyone else is refused. Off everywhere else. */
export function adminOnlyRefuses(wallet?: string): boolean {
  return process.env.PP_ADMIN_ONLY === "1" && !(wallet && (adminWallets().has(wallet) || devTesters().has(wallet)));
}
/** Wallets the owner lets onto the private dev server as ORDINARY players (PP_DEV_TESTERS, comma
 *  separated; 2026-12-23): a second account to trade, wager and buy with. They get no rank. */
const devTesters = (): Set<string> => new Set((process.env.PP_DEV_TESTERS || "").split(",").map((s) => s.trim()).filter(Boolean));

export function isAdmin(wallet?: string, name?: string): boolean {
  return rankOf(wallet, name) === "admin";
}
