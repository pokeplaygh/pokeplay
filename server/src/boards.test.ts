// The website leaderboards added Dec 17: Ranked/Random, Achievements, Tournaments, the weekly view,
// "your rank" (me), and the top-100 cut. Run: npx tsx src/boards.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-boards-"));
process.env.PP_DATA_DIR = dir;
process.env.PP_BOARD_CACHE = "0";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 400)); } };

const saves = await import("./saves.js");
const lb = await import("./leaderboard.js");
const weekly = await import("./weekly.js");
const boards = await import("./boards.js");
const { createApiServer } = await import("./http-api.js");

// 120 trainers, so the top-100 cut and a rank below it can both be seen.
const W = (i: number) => `Wallet${String(i).padStart(4, "0")}xxxxxxxxxxxxxxxxxxxxxxxxxxxx`;
for (let i = 0; i < 120; i++) {
  saves.setSave(W(i), { name: `Trainer${i}`, fishingXp: 1000 + i, achievementsClaimed: Array.from({ length: i % 7 }, (_, k) => k) });
}
saves.updateSave(W(3), { tourWins: 4 });
saves.updateSave(W(5), { flags: ["pvpWeeklyWin"] }); // a champion from before the count
for (let i = 0; i < 120; i++) lb.recordCaught(W(i), `Trainer${i}`, Array.from({ length: (i % 10) + 1 }, (_, k) => `mon${k}`));

// ---- weekly ----
const mon = Date.UTC(2026, 11, 14); // a Monday
ok(weekly.weekStart(Date.UTC(2026, 11, 17, 15)) === mon, "Thursday's week starts on Monday 00:00 UTC");
ok(weekly.weekStart(Date.UTC(2026, 11, 20, 23, 59)) === mon, "Sunday night is still the same week");
ok(weekly.weekStart(Date.UTC(2026, 11, 21)) === Date.UTC(2026, 11, 21), "the next Monday starts a new week");

weekly.rollWeek(Date.UTC(2026, 11, 15));
ok(weekly.weeklyGains("fishing", Date.UTC(2026, 11, 15)).size === 0, "nobody has gained anything the moment the week's snapshot is taken");
saves.updateSave(W(7), { fishingXp: 1007 + 500 });
saves.updateSave(W(8), { fishingXp: 1008 + 50 });
saves.updateSave(W(9), { fishingXp: 10 }); // a reset save: that is not a gain
lb.recordCaught(W(8), "Trainer8", ["newmon1", "newmon2"]);
saves.setSave("NewWalletxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", { name: "Newbie", fishingXp: 300 });
const g = weekly.weeklyGains("fishing", Date.UTC(2026, 11, 16));
ok(g.get(W(7)) === 500 && g.get(W(8)) === 50 && !g.has(W(9)), "fishing gains count from the snapshot; a lower total is no gain", [...g]);
ok(g.get("NewWalletxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx") === 300, "a trainer who joined this week counts from zero");
const wb = boards.weeklyBoard("fishing", 100, Date.UTC(2026, 11, 16));
ok(wb.map((r) => r.name).join() === "Trainer7,Newbie,Trainer8", "the weekly board ranks this week's gains", wb);
ok(boards.weeklyBoard("caught", 100, Date.UTC(2026, 11, 16))[0]?.name === "Trainer8", "weekly caught counts new species");
ok(fs.existsSync(path.join(dir, "weekly.json")), "the snapshot is kept beside the saves");
// The week turns: a new snapshot, and everyone starts again.
ok(weekly.weeklyGains("fishing", Date.UTC(2026, 11, 22)).size === 0, "a new week starts everyone from zero");

// ---- tournaments + achievements ----
const tb = boards.tournamentBoard();
ok(tb[0]?.name === "Trainer3" && tb[0].score === 4, "most tournament wins first", tb);
ok(tb.some((r) => r.name === "Trainer5" && r.score === 1), "a champion from before the count shows one win");
const ab = boards.achievementsBoard();
ok(ab[0]?.score === 6 && ab.every((r, i) => i === 0 || ab[i - 1].score >= r.score), "achievements ranked by count claimed");

// ---- the HTTP API ----
const srv = createApiServer();
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
const port = (srv.address() as any).port;
const get = async (q: string) => (await fetch(`http://127.0.0.1:${port}/leaderboard${q}`)).json() as Promise<any>;

let j = await get("?board=fishing");
ok(j.players.length === 100 && j.count === 121, `the website gets the top 100 of ${j.count}`, { n: j.players.length, c: j.count });
ok(j.me === null, "no wallet, no `me`");
j = await get(`?board=fishing&wallet=${W(0)}`);
ok(j.me?.name === "Trainer0" && j.me.rank > 100, `a trainer below the top 100 still sees their own rank (#${j.me?.rank})`);
ok(!JSON.stringify(j).includes("Wallet0"), "no wallet address appears in a board");
j = await get("?board=achievements");
ok(j.board === "achievements" && j.total > 0 && j.players[0].score === 6, "achievements board served", j.players?.[0]);
j = await get("?board=tournaments&period=week");
ok(j.board === "tournaments" && j.period === "week" && typeof j.weekEnds === "number", "a weekly view says when the week ends");
j = await get("?board=tower&period=week");
ok(j.period === "all", "a board with no weekly view ignores period=week");
j = await get("?board=ranked");
ok(j.board === "ranked" && Array.isArray(j.players), "ranked board served (empty until someone finishes placements)");
j = await get("?board=nonsense");
ok(j.board === "caught", "an unknown board falls back to caught");
// The Tournaments page's rules (tourinfo.ts), under /leaderboard so the live proxy reaches it.
j = await get("/tournament-rules");
ok(Array.isArray(j.formats) && j.formats.length === 7, "seven tournament formats", j.formats?.length);
const lc = j.formats?.find((f: any) => f.id === "littlecup");
ok(lc?.level === 5 && lc.day === "Monday", "Little Cup is Monday at Lv5", lc && { level: lc.level, day: lc.day });
const ub = j.formats?.find((f: any) => f.id === "ubers");
ok(ub && !ub.bans.pokemon.length && !ub.bans.moves.length, "Ubers adds no bans of its own", ub?.bans);
ok(j.global?.moves?.includes("Baton Pass") && j.global.pokemon.includes("Mega Rayquaza"), "the global rules list Baton Pass and Mega Rayquaza", j.global);
ok(!j.formats.some((f: any) => f.bans.moves.includes("Baton Pass")), "a format's own list leaves out the global bans");
ok(j.prizes?.first?.tokens === 300 && j.schedule?.hoursUtc?.join() === "2,12,20", "prizes and schedule come from the game's numbers");
// The Shops page (shopinfo.ts).
j = await get("/shops");
const shop = (id: string) => j.groups?.flatMap((g: any) => g.shops).find((s: any) => s.id === id);
ok(Array.isArray(j.groups) && j.groups.length === 5, "five shop groups", j.groups?.map((g: any) => g.id));
ok(shop("pokemart")?.rows.find((r: any) => r.name === "Poke Ball")?.price === 100, "a Poké Ball is ₽100 at the Poké Mart");
ok(shop("celadonF4")?.rows.every((r: any) => r.price > 0), "every ₽ item has the server's own price");
const pvp = shop("pvpPrizeShop");
ok(pvp?.currency === "PvP Token" && pvp.rows.length > 50, `the PvP Prize shop lists its stock (${pvp?.rows.length})`);
ok(pvp?.rows.some((r: any) => r.kind === "pokemon" && r.sprite), "Pokémon in a shop carry a sprite key");
const cs = shop("creditShop");
ok(cs?.tabs?.length >= 3 && cs.tabs.every((t: any) => t.rows.every((r: any) => Number.isInteger(r.price))), "the Credit Shop has its tabs, priced in whole Credits", cs?.tabs?.map((t: any) => t.label));
ok(shop("gems")?.buys === true, "the Mining Vendor is marked as buying");
srv.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
