// Achievements, server-side — run with: npx tsx src/achievements.test.ts
import { achievementProgress, trainerLevelInfo } from "@pn/shared";
import { achievementTable, achStats, claimAchievements, claimedOf } from "./achievements.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

const table = achievementTable();
const byId = (id: number) => table.find((a) => a.id === id)!;
ok(table.length === 34, `the table loads (${table.length} achievements)`);
ok(new Set(table.map((a) => a.id)).size === table.length, "ids are unique");
ok(table.every((a) => a.requirement > 0 && a.rewards.length > 0 && a.rewards.every((r) => r.item && r.amount > 0)), "every achievement has a requirement and a real reward");

// A new account
let r = claimAchievements({}, {});
ok(r.done.length === 0 && r.rewards.length === 0, "an empty save is owed nothing");
r = claimAchievements(null, {});
ok(r.done.length === 0, "no save at all is owed nothing");

// The starter
const starter = { hasStarter: true, party: [{ level: 5 }], caught: ["bulbasaur"], flags: [] };
r = claimAchievements(starter, { "Poke Ball": 5 });
ok(r.done.join() === "0" && r.rewards.length === 1 && r.rewards[0].item === byId(0).rewards[0].item, "having a starter pays Starting Your Journey");
ok(r.bag["Poke Ball"] === 5 && r.bag[byId(0).rewards[0].item] === 1, "the reward lands in the bag beside what was there");
ok(r.claimed.join() === "0", "and it is ticked off");
r = claimAchievements({ ...starter, achievementsClaimed: r.claimed }, r.bag);
ok(r.done.length === 0 && r.rewards.length === 0, "it pays once");
ok(claimAchievements({ hasStarter: "yes" }, {}).done.length === 0, "hasStarter has to be true, not just set");

// Flags
r = claimAchievements({ flags: ["beatKantoE4", "caughtShiny"], achievementsClaimed: [] }, {});
ok(r.done.includes(1) && r.done.includes(13) && r.done.length === 2, "flags pay Champion I and Catcher III, nothing else");
ok(!r.bag["30 Day GM Ticket (untradeable)"] && r.bag["1 Day GM Ticket (untradeable)"] === 2, "with their tickets: a 1 Day GM Ticket each, as in the original");
ok(claimAchievements({ flags: "beatKantoE4" }, {}).done.length === 0, "flags that aren't a list count for nothing");

// Collector thresholds
const dex = (n: number) => Array.from({ length: n }, (_, i) => `mon${i}`);
ok(claimAchievements({ caught: dex(49) }, {}).done.length === 0, "49 species: no Collector I");
ok(claimAchievements({ caught: dex(50) }, {}).done.join() === "2", "50 species: Collector I");
r = claimAchievements({ caught: dex(200), achievementsClaimed: [2] }, {});
ok(r.done.join() === "7" && r.bag["Mystery Box"] === 3 && !r.bag["IV Reset (untradeable)"], "200 species, I already paid: only Collector II");
ok(claimAchievements({ caught: [...dex(10), ...dex(10)] }, {}).done.length === 0 && achStats({ caught: [...dex(60), ...dex(60)] }).caught.size === 60, "a species listed twice counts once");

// Pseudo: one of each family
const pseudo = ["dratini", "tyranitar", "shelgon", "beldum", "garchomp", "deino", "goodra"];
ok(achievementProgress(25, achStats({ caught: pseudo.slice(0, 6) })) === 6, "six families is 6 of 7");
ok(achievementProgress(25, achStats({ caught: ["dratini", "dragonair", "dragonite"] })) === 1, "three of one family is 1");
ok(claimAchievements({ caught: pseudo }, {}).bag["Mew Mask"] === 1, "all seven pays the Mew Mask");

// Skill levels
const xpFor = (want: number) => { let xp = 0; while (trainerLevelInfo(xp).level < want) xp += 50; return xp; };
ok(claimAchievements({ fishingXp: xpFor(9) }, {}).done.length === 0, "fishing 9: nothing");
ok(claimAchievements({ fishingXp: xpFor(10) }, {}).done.join() === "3", "fishing 10: Fisherman I");
r = claimAchievements({ miningXp: xpFor(100) }, {});
ok(r.done.join() === "29,30,31" && r.bag["Pokemon Box"] === 1 && !r.bag["Master Pickaxe"], "mining 100 from nothing pays Miner I, II and III together (the Master Pickaxe is crafted, not a prize)");
ok(r.rewards.every((x) => x.qty > 0) && r.rewards.reduce((n, x) => n + x.qty, 0) === Object.values(r.bag).reduce((n, x) => n + x, 0), "the reward list adds up to what entered the bag");
ok(claimAchievements({ fishingXp: "999999999" }, {}).done.length === 0, "XP that isn't a number counts for nothing");

// Millionaire and Maxed Out
ok(claimAchievements({ totalBattleEarnings: 999_999 }, {}).done.length === 0, "₽999,999 earned: nothing");
ok(claimAchievements({ totalBattleEarnings: 1_000_000 }, {}).done.join() === "14", "₽1,000,000 earned: Millionaire I");
ok(claimAchievements({ party: [{ level: 99 }], storage: [{ level: 60 }] }, {}).done.length === 0, "a Lv99: no Maxed Out");
ok(claimAchievements({ party: [{ level: 5 }], storage: [null, { level: 100 }] }, {}).done.join() === "22", "a Lv100 in the PC: Maxed Out");

// The claimed list
ok(claimedOf({ achievementsClaimed: [1, "2", 3.5, 4] }).join() === "1,4", "junk in the claimed list is dropped");
const before = { flags: ["beatKantoE4"], achievementsClaimed: [0] }, bag = { Potion: 1 };
r = claimAchievements(before, bag);
ok(before.achievementsClaimed.join() === "0" && Object.keys(bag).join() === "Potion" && r.claimed.join() === "0,1", "the save and bag passed in are not changed");

// Dormant ones can't be reached by anything but their flag
const everything = { hasStarter: true, caught: dex(600), fishingXp: xpFor(100), miningXp: xpFor(100), totalBattleEarnings: 1e9, party: [{ level: 100 }], flags: [] };
r = claimAchievements(everything, {});
ok(![1, 6, 15, 28, 33, 5, 12, 13, 19, 23, 10, 21, 26].some((id) => r.done.includes(id)), "maxed stats without the flags pay no flag achievement");

console.log(`achievements: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
