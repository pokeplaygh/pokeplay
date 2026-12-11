// Quests, server-side — run with: npx tsx src/quests.test.ts
import type { QuestBook } from "@pn/shared";
import { acceptQuest, completeQuest, progressQuests, questBook } from "./quests.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const DAY = 86_400_000, t0 = Date.UTC(2026, 10, 25, 12);
const must = <T extends object>(r: T | { error: string }): T => { if ("error" in r) throw new Error(r.error); return r as T; };

const rare = { rarity: "Rare" }, common = { rarity: "Common" };
const go = (book: QuestBook, map: string | undefined, sp: string, result: "win" | "caught", wild: any = {}, now = t0) => progressQuests(book, map, sp, result, now, Math.random, wild);

// Milo: 15 Caterpie and 15 Weedle, beaten or caught, anywhere
{
  let book: QuestBook = {};
  ok(go(book, "Viridian Forest", "caterpie", "win").changed.length === 0, "nothing counts for a quest that was never taken");
  ok("error" in completeQuest(book, {}, 0, t0), "…and it can't be handed in");
  book = must(acceptQuest(book, 0, t0)).quests;
  ok(book["0"].status === "active" && book["0"].n === 0 && book["0"].day === undefined && book["0"].parts?.join() === "0,0", "accepting starts both counts at 0");
  ok("error" in acceptQuest(book, 0, t0), "it can't be accepted twice (that would reset it, or re-open a finished one)");
  ok(go(book, "Viridian Forest", "metapod", "win").changed.length === 0, "another Pokémon doesn't count");
  ok(go(book, undefined, "caterpie", "win").changed.length === 0, "…nor a battle with no map at all");
  const before = book;
  const one = go(book, "Route 2", "weedle", "caught");
  ok(one.changed.join() === "0" && one.quests["0"].n === 1 && one.quests["0"].parts?.join() === "0,1", "a Weedle counts, win or catch, wherever it is met");
  ok(before["0"].n === 0 && before["0"].parts?.join() === "0,0", "the stored book itself is not mutated");
  book = one.quests;
  for (let i = 0; i < 20; i++) book = go(book, "Viridian Forest", "caterpie", "win").quests;
  ok(book["0"].parts?.join() === "15,1" && book["0"].n === 16, "Caterpie stop counting at 15: extra ones do nothing for the Weedle still owed");
  ok("error" in completeQuest(book, {}, 0, t0), "16 of 30 can't be handed in");
  for (let i = 0; i < 20; i++) book = go(book, "Viridian Forest", "weedle", "win").quests;
  ok(book["0"].n === 30 && book["0"].parts?.join() === "15,15", "the count stops at the goal");
  const done = must(completeQuest(book, { "Great Ball (untradeable)": 2 }, 0, t0));
  ok(done.bag["Great Ball (untradeable)"] === 12 && done.money === 1000, "the reward lands in the bag, on top of what was there, with 1,000");
  ok(done.quests["0"].status === "done", "…and the quest is done");
  ok("error" in completeQuest(done.quests, done.bag, 0, t0), "it pays once");
  ok("error" in acceptQuest(done.quests, 0, t0 + 400 * DAY), "a one-off quest never comes back");
  ok(go(done.quests, "Viridian Forest", "caterpie", "win").changed.length === 0, "a finished quest stops counting");
  // a record from before the goal had parts: it reads as nothing done yet, and counts from there
  const old = go({ "0": { status: "active", n: 3 } }, "Viridian Forest", "caterpie", "win").quests["0"];
  ok(old.n === 1 && old.parts?.join() === "1,0", "an older record without parts starts its parts from 0");
}

// Don: daily, 10 catches of Rare or rarer Pokémon in the Altering Cave
{
  let book = must(acceptQuest({}, 2, t0)).quests;
  ok(book["2"].at === t0, "a daily quest is stamped with when it was accepted");
  ok(go(book, "Altering Cave", "zubat", "caught", common).changed.length === 0 && go(book, "Altering Cave", "zubat", "caught").changed.length === 0, "a Common catch is no sample");
  ok(go(book, "Altering Cave", "zubat", "win", rare).changed.length === 0, "…nor a Rare one that was only beaten");
  ok(go(book, "Route 1", "zubat", "caught", rare).changed.length === 0, "…nor one caught elsewhere");
  for (const r of ["Rare", "VeryRare", "ExtremelyRare"]) book = go(book, "Altering Cave", "zubat", "caught", { rarity: r }).quests;
  ok(book["2"].n === 3, "Rare, Very Rare and Extremely Rare catches all count");
  for (let i = 0; i < 7; i++) book = go(book, "Altering Cave", "zubat", "caught", rare).quests;
  ok("error" in completeQuest(book, {}, 2, t0 + DAY), "yesterday's ten can't be handed in today");
  const done = must(completeQuest(book, {}, 2, t0));
  ok(done.bag["Elite Token"] === 1 && done.money === 10000, "Don pays an Elite Token and 10,000");
  ok("error" in acceptQuest(done.quests, 2, t0 + 3600_000) && "error" in acceptQuest(done.quests, 2, t0 + 13 * 3600_000) && "error" in acceptQuest(done.quests, 2, t0 + DAY - 1), "not again within 24 hours of accepting it, midnight or not");
  const again = must(acceptQuest(done.quests, 2, t0 + DAY)).quests;
  ok(again["2"].status === "active" && again["2"].n === 0 && again["2"].at === t0 + DAY, "it is on offer again 24 hours after it was accepted");
  // left unfinished overnight: stale progress neither counts nor carries
  let stale = must(acceptQuest({}, 2, t0)).quests;
  stale = go(stale, "Altering Cave", "zubat", "caught", rare).quests;
  ok(go(stale, "Altering Cave", "zubat", "caught", rare, t0 + DAY).changed.length === 0, "yesterday's unfinished quest doesn't keep counting");
  ok(must(acceptQuest(stale, 2, t0 + DAY)).quests["2"].n === 0, "…and starts from 0 when taken again");
}

// Flannery: daily, 5 Elite Pokémon beaten or caught anywhere in Stark Mountain
{
  let book = must(acceptQuest({}, 3, t0)).quests;
  ok(book["3"].at === t0, "it is a daily quest");
  ok(go(book, "Stark Mountain Entrance", "geodude", "win").changed.length === 0, "an ordinary wild doesn't count");
  ok(go(book, "Route 1", "geodude", "win", { elite: true }).changed.length === 0, "…nor an Elite somewhere else");
  book = go(book, "Stark Mountain Entrance", "geodude", "win", { elite: true }).quests;
  book = go(book, "Stark Mountain Chamber", "magcargo", "caught", { elite: true }).quests;
  ok(book["3"].n === 2, "Elites count, beaten or caught, on any of its maps");
  for (let i = 0; i < 3; i++) book = go(book, "Stark Mountain Volcano", "magcargo", "win", { elite: true }).quests;
  const done = must(completeQuest(book, {}, 3, t0));
  ok(done.bag["Elite Token"] === 1 && done.bag["Mystery Box"] === 1 && done.money === 10000, "Flannery pays an Elite Token, a Mystery Box and 10,000");
  ok(must(acceptQuest(done.quests, 3, t0 + DAY)).quests["3"].n === 0, "and asks again the next day");
  // someone who finished her old one-off quest is offered the daily one
  ok(must(acceptQuest({ "3": { status: "done", n: 15 } }, 3, t0)).quests["3"].status === "active", "a record from when it was a one-off is offered it afresh");
}

// Two quests at once only move the one the battle counts for
{
  let book = must(acceptQuest(must(acceptQuest({}, 0, t0)).quests, 3, t0)).quests;
  const r = go(book, "Viridian Forest", "caterpie", "caught");
  ok(r.changed.join() === "0" && r.quests["3"].n === 0, "only the matching quest advances");
}

// Explorer James: the notes are a 1-in-50 find on any wild Pokemon in Mt Moon, win or catch
{
  const book = must(acceptQuest({}, 1, t0)).quests;
  ok(progressQuests(book, "Mt Moon Main", "zubat", "win", t0, () => 0.5).changed.length === 0, "most battles in Mt Moon turn up nothing");
  ok(progressQuests(book, "Route 3", "zubat", "win", t0, () => 0).changed.length === 0, "a battle outside Mt Moon never counts");
  ok(progressQuests({}, "Mt Moon Main", "zubat", "win", t0, () => 0).changed.length === 0, "nor one before the quest is taken");
  const found = progressQuests(book, "Mt Moon E2", "geodude", "caught", t0, () => 0.019);
  ok(found.changed.join() === "1" && found.quests["1"].n === 1, "a roll under 1/50 finds the notes");
  let n = 0; for (let i = 0; i < 20000; i++) if (progressQuests(book, "Mt Moon Main 2", "zubat", "win", t0).changed.length) n++;
  ok(n > 300 && n < 500, `about 1 in 50 battles finds them (${n} of 20000)`);
  const paid = must(completeQuest(found.quests, { Potion: 1 }, 1, t0));
  ok(paid.bag["Ultra Ball (untradeable)"] === 15 && paid.money === 2000 && paid.quests["1"].status === "done", "handing them in pays 15 Ultra Balls and 2,000");
}

ok("error" in acceptQuest({}, 99, t0) && "error" in completeQuest({}, {}, 99, t0), "an unknown quest id is refused");
ok(Object.keys(questBook(null)).length === 0 && Object.keys(questBook({ quests: "x" })).length === 0, "a save with no quests reads as an empty book");

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
