// Clans — run with: npx tsx src/clans.test.ts
import { CLAN_FIGHTER_MAX, CLAN_FIGHTER_WAIT_MS, CLAN_INVITE_KEEP_MS, CLAN_INVITE_MS, canKick, canSetRole, clanNameProblem, clanUpgrade } from "@pn/shared";
import { acceptInvite, clanOf, clanView, createClan, deposit, disband, invite, inviteFor, kick, leave, rejectInvite, resetClans, roleOf, setRole, upgrade, withdraw } from "./clans.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const T = Date.UTC(2026, 11, 6, 12);
const DAY = 86400_000;
const join = (leader: string, w: string, now = T) => { invite(leader, w, w, now); return acceptInvite(w, now); };

// Names, and the roster's prices
{
  ok(clanNameProblem("Team Rocket") === null && clanNameProblem("Aqua2") === null, "letters, numbers and single spaces");
  ok(!!clanNameProblem("ab") && !!clanNameProblem("x".repeat(21)) && !!clanNameProblem("Bad  Name") && !!clanNameProblem(" <b>") && !!clanNameProblem("Rocket!"), "3 to 20 characters, nothing else");
  ok(clanUpgrade(20)?.size === 30 && clanUpgrade(20)?.cost === 500_000 && clanUpgrade(30)?.cost === 1_000_000 && clanUpgrade(40)?.cost === 1_500_000 && clanUpgrade(40)?.size === 50 && clanUpgrade(50) === null, "20 -> 30 -> 40 -> 50 for 500k, 1M, 1.5M");
}

// Founding, inviting, joining
{
  resetClans();
  const c = createClan("L", "Team Rocket", T);
  ok(!c.error && clanOf("L")?.name === "Team Rocket" && roleOf("L") === "leader" && clanOf("L")?.size === 20 && clanOf("L")?.bank === 0, "a clan is founded: its founder leads, it holds 20");
  ok(createClan("L", "Other", T).error === "You are already in a clan.", "not while in one");
  ok(createClan("X", "team rocket", T).error === "Clan name already in use." && !!createClan("X", "a", T).error, "a name is used once, whatever the capitals");
  ok(invite("L", "L", "L", T).error === "You can't invite yourself to the clan!", "you can't invite yourself");
  ok(!invite("L", "A", "A", T).error && inviteFor("A", T)?.clan.name === "Team Rocket" && inviteFor("A", T)?.by === "L", "an invitation waits for an answer");
  ok(inviteFor("A", T + CLAN_INVITE_KEEP_MS - 1)?.by === "L" && inviteFor("A", T + CLAN_INVITE_KEEP_MS) === null && !!acceptInvite("A", T + CLAN_INVITE_KEEP_MS).error, "for seven days (so it reaches someone who was offline)");
  invite("L", "A", "A", T);
  ok(!acceptInvite("A", T).error && roleOf("A") === "member" && !!acceptInvite("A", T).error, "accepting makes a Member, once");
  ok(invite("L", "A", "A", T).error === "A is already a member of the clan.", "a member isn't invited again");
  createClan("X", "Team Aqua", T);
  ok(invite("L", "X", "X", T).error === "X is already a member of another clan!", "nor someone in another clan");
  ok(invite("A", "B", "B", T).error === "You don't have permission to do that.", "a Member can't invite");
  invite("L", "B", "B", T); rejectInvite("B");
  ok(inviteFor("B", T) === null && !clanOf("B"), "an invitation can be turned down");
  invite("L", "B", "B", T);
  ok(!!invite("X", "B", "B", T).error && !invite("X", "B", "B", T + CLAN_INVITE_MS).error, "another clan can't replace a fresh invitation");
  ok(inviteFor("B", T + CLAN_INVITE_MS)?.by === "X", "after five minutes it can, and theirs is the one that waits");
}

// Ranks
{
  resetClans();
  createClan("L", "Team Rocket", T);
  join("L", "A"); join("L", "B"); join("L", "C");
  ok(setRole("L", "A", "warrior", T + DAY).error?.includes("after 7 days") === true, "no Warrior before 7 days in the clan");
  ok(!setRole("L", "A", "warrior", T + CLAN_FIGHTER_WAIT_MS).error && roleOf("A") === "warrior", "after 7 days, yes");
  ok(!setRole("L", "B", "general", T + CLAN_FIGHTER_WAIT_MS).error && roleOf("B") === "general", "the leader makes a General");
  const late = T + CLAN_FIGHTER_WAIT_MS;
  ok(!setRole("B", "C", "warrior", late).error && !setRole("B", "C", "member", late).error, "a General moves people between Member and Warrior");
  ok(!setRole("B", "C", "general", late).error && roleOf("C") === "general" && !!setRole("B", "C", "member", late).error && !setRole("L", "C", "member", late).error, "a General promotes to General, but demotes no General (a Leader does)");
  ok(!!setRole("B", "L", "member", late).error && !!setRole("B", "A", "leader", late).error && !!setRole("A", "C", "warrior", late).error, "a General touches no Leader and makes none; a Warrior changes nobody");
  ok(!!setRole("L", "L", "member", late).error, "nobody changes their own rank");
  ok(canKick("leader", "general") && canKick("general", "warrior") && canKick("general", "member") && canKick("general", "general") && canKick("leader", "leader") && !canKick("warrior", "member") && !canKick("general", "leader"), "who may remove whom: a General anyone but a Leader");
  ok(canSetRole("leader", "member", "leader") && !canSetRole("general", "member", "leader") && canSetRole("leader", "leader", "member") && canSetRole("general", "member", "general") && !canSetRole("general", "general", "warrior"), "who may change whom");
  ok(!!kick("A", "C").error && !kick("B", "C").error && !clanOf("C") && !!kick("B", "B").error, "a General removes a Member; a Warrior can't; nobody removes themselves");
  ok(leave("L").error === "A leader must disband the clan, not leave it" && !leave("A").error && !clanOf("A"), "anyone but the leader can leave");
  ok(!setRole("L", "B", "leader", late).error && roleOf("B") === "leader" && roleOf("L") === "leader", "a clan can have several Leaders");
  ok(!!leave("L").error && !setRole("B", "L", "general", late).error && roleOf("L") === "general", "another Leader can demote the clan's creator");
  ok(!leave("L").error, "who may then leave");

  // at most 20 fighters
  resetClans();
  createClan("L", "Team Rocket", T);
  clanOf("L")!.size = 50;
  for (let i = 0; i < 25; i++) join("L", "m" + i);
  let made = 0;
  for (let i = 0; i < 25; i++) if (!setRole("L", "m" + i, "warrior", late).error) made++;
  ok(made === CLAN_FIGHTER_MAX - 1 && setRole("L", "m24", "warrior", late).error?.includes("at most 20") === true, "a clan has at most 20 Leaders, Generals and Warriors");
}

// The roster's size, and the bank
{
  resetClans();
  createClan("L", "Team Rocket", T);
  for (let i = 0; i < 19; i++) join("L", "m" + i);
  ok(Object.keys(clanOf("L")!.members).length === 20 && invite("L", "Z", "Z", T).error === "The clan is full. Upgrade the roster size before adding new members.", "a full clan invites nobody");
  ok(!deposit("m0", 400_000).error && clanOf("L")!.bank === 400_000 && !!deposit("m0", 0).error && !!deposit("m0", 1.5).error && !!deposit("Q", 5).error, "any member can put money in");
  ok(!!withdraw("m0", 10).error && !!withdraw("L", 500_000).error && !withdraw("L", 100_000).error && clanOf("L")!.bank === 300_000, "only the leader takes it out, and only what is there");
  ok(upgrade("L").error?.includes("500,000") === true && !!upgrade("m0").error, "an upgrade needs the money in the bank, and the leader");
  deposit("L", 200_000);
  ok(!upgrade("L").error && clanOf("L")!.size === 30 && clanOf("L")!.bank === 0, "500,000 buys 30 places");
  ok(!invite("L", "Z", "Z", T).error, "and there is room again");
  deposit("L", 2_500_000); upgrade("L"); upgrade("L");
  ok(clanOf("L")!.size === 50 && clanOf("L")!.bank === 0 && upgrade("L").error === "You already have the maximum roster size of 50", "1,000,000 and 1,500,000 more reach 50, the top");
}

// The window, and disbanding
{
  resetClans();
  createClan("L", "Team Rocket", T);
  join("L", "zed"); join("L", "amy");
  setRole("L", "zed", "general", T + CLAN_FIGHTER_WAIT_MS);
  deposit("amy", 750);
  const v = clanView("amy", (w) => w.toUpperCase(), (w) => w !== "zed")!;
  ok(v.name === "Team Rocket" && v.role === "member" && v.bank === 750 && v.size === 20 && v.upgrade?.cost === 500_000, "the window: name, your rank, bank, size, the next upgrade");
  ok(v.members.map((m) => m.name).join() === "L,ZED,AMY" && v.members[2].me && !v.members[1].online && v.members[0].online, "the roster: leader first, with who is online and which is you");
  ok(clanView("nobody", (w) => w, () => true) === null, "nothing for someone in no clan");
  invite("L", "late", "late", T);
  ok(!!disband("zed").error, "only the leader disbands");
  const d = disband("L");
  ok(!d.error && d.bank === 750 && d.members!.length === 3 && !clanOf("L") && !clanOf("amy") && inviteFor("late", T) === null, "disbanding: everyone is out, the bank is handed back, invitations are gone");
  ok(!createClan("amy", "Team Rocket", T).error, "and the name is free again");
}

// The rankings
{
  const CL = await import("./clans.js");
  CL.resetClans();
  const a = CL.createClan("a", "Alpha", T).clan!, b = CL.createClan("b", "Beta", T + 1).clan!, c = CL.createClan("c", "Gamma", T + 2).clan!;
  CL.createClan("d", "Delta", T + 3);
  CL.addWarResult(b.id, 30, true); CL.addWarResult(a.id, 30, false); CL.addWarResult(c.id, 45, false);
  const r = CL.clanRanking("a");
  ok(r.rows.map((x) => x.name).join() === "Gamma,Beta,Alpha,Delta" && r.clans === 4, "most points first; then wars won; then the older clan");
  ok(r.rows[2].mine && r.rows[2].rank === 3 && r.rows[2].points === 30 && r.rows[1].wins === 1 && r.rows[0].members === 1 && r.mine === null, "your own clan is marked, with its points, wins and size");
  const short = CL.clanRanking("d", 2);
  ok(short.rows.length === 2 && short.mine?.name === "Delta" && short.mine.rank === 4, "below the rows shown, your clan's place is given too");
  const out = CL.clanRanking(undefined);
  ok(out.rows.every((x) => !x.mine) && out.mine === null, "in no clan: nothing is marked");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
