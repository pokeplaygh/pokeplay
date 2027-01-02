// Server-owned story flags: run with: npx tsx src/flags.test.ts
import { catchFlags, guardBadges, guardFlags, guardHMs, hmFieldsFor, isServerFlag, questFlag, regionOfFlag, SERVER_FLAGS, storedFlags, withAll } from "./flags.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const same = (a: string[] | undefined, b: string[]) => JSON.stringify([...(a ?? ["<none>"])].sort()) === JSON.stringify([...b].sort());

ok(SERVER_FLAGS.has("beatKantoE4") && SERVER_FLAGS.has("caughtShiny") && SERVER_FLAGS.has("revivedFossil") && SERVER_FLAGS.has("enteredAncientDungeon") && SERVER_FLAGS.has("pvpWeeklyWin") && SERVER_FLAGS.size === 17, "the titles, the Catcher flags, the fossil flag, the Explorer flag and the tournament flag are the server's");
ok(isServerFlag("beatGiovanni") && isServerFlag("beatFrosty") && isServerFlag("beatDracula") && isServerFlag("beatEasterGym") && isServerFlag(questFlag(3)) && questFlag(3) === "quest:3", "so are the story bosses' flags and every quest's");
ok(!isServerFlag("momBike") && !isServerFlag("vitem:3") && !isServerFlag("quest:x"), "ordinary story flags are not");
{
  const q = guardFlags(["quest:3", "beatGiovanni", "vitem:3"], ["quest:1"], true);
  ok(same(q.flags, ["vitem:3", "quest:1"]) && same(q.claimed, ["quest:3", "beatGiovanni"]), "a save can't claim a quest or Giovanni, and keeps a quest the store has");
}
{
  const { CHAMPION_STONE, championStoneFlag, championStoneItem } = await import("@pn/shared");
  ok(Object.keys(CHAMPION_STONE).length === 5 && championStoneItem("beatKantoE4") === "Pidgeotite (untradeable)" && championStoneItem("beatUnovaE4") === "Audinite (untradeable)" && championStoneItem("beatGiovanni") === undefined, "each Champion has a Mega Stone to give");
  ok(isServerFlag(championStoneFlag("beatSinnohE4")) && guardFlags([], [championStoneFlag("beatSinnohE4")], true).flags?.includes("champStone:beatSinnohE4") === true, "and the mark that it was given is the server's: a save cannot drop it");
}
ok(regionOfFlag("beatHoennE4") === "Hoenn" && regionOfFlag("beatGiovanni") === undefined, "a title names its region");
ok(same(storedFlags({ flags: ["a", 3, "b"] }), ["a", "b"]) && storedFlags(null).length === 0, "stored flags are read defensively");

let g = guardFlags(["momBike", "vitem:3"], [], true);
ok(same(g.flags, ["momBike", "vitem:3"]) && g.claimed.length === 0, "ordinary story flags pass untouched");
g = guardFlags(["momBike", "beatKantoE4"], ["momBike"], false);
ok(same(g.flags, ["momBike", "beatKantoE4"]) && same(g.claimed, ["beatKantoE4"]), "a title the store never gave is reported, and kept while only reporting");
g = guardFlags(["momBike", "beatKantoE4"], ["momBike"], true);
ok(same(g.flags, ["momBike"]) && same(g.claimed, ["beatKantoE4"]), "and dropped when refusing");
g = guardFlags(["momBike", "beatKantoE4"], ["beatKantoE4"], true);
ok(same(g.flags, ["momBike", "beatKantoE4"]) && g.claimed.length === 0, "a title already stored is never a claim");
g = guardFlags(["momBike"], ["beatKantoE4", "old"], true);
ok(same(g.flags, ["momBike", "beatKantoE4"]), "a save that leaves a stored title out can't remove it (other flags are the client's)");
g = guardFlags(undefined, ["beatKantoE4"], true);
ok(g.flags === undefined && g.claimed.length === 0, "a save with no flags at all changes nothing");
g = guardFlags(["beatKantoE4", "beatKantoE4", "beatJohtoE4"], [], true);
ok(same(g.flags, []) && same(g.claimed, ["beatKantoE4", "beatJohtoE4"]), "several claims at once");

// what one catch earns (twin of the client's recordCatch)
ok(same(catchFlags({ rarity: "Common" }), []), "a Common catch earns no flag");
ok(same(catchFlags({ rarity: "Rare" }), ["caughtRare"]) && same(catchFlags({ rarity: "VeryRare" }), ["caughtVeryRare"]), "each tier is its own flag");
ok(same(catchFlags({ rarity: "ExtremelyRare", legendary: true, shiny: true }), ["caughtExtremelyRare", "caughtLegendary", "caughtShiny"]), "shiny and legendary stand apart from the tier");
ok(withAll(["a"], ["a"]) === null && same(withAll(["a"], ["b", "b", "a"])!, ["a", "b"]), "only what is new gets stored");

// badges: every one is the server's
g = guardBadges(["Boulder", "Cascade"], ["Boulder"], false);
ok(same(g.flags, ["Boulder", "Cascade"]) && same(g.claimed, ["Cascade"]), "a badge the store never gave is reported");
g = guardBadges(["Boulder", "Cascade"], ["Boulder"], true);
ok(same(g.flags, ["Boulder"]), "and dropped when refusing");
g = guardBadges([], ["Boulder"], true);
ok(same(g.flags, ["Boulder"]), "a save can't lose a stored badge");

// The field-move switches come with a badge, never with a save
{
  let save: Record<string, unknown> = { canSurf: true, canCut: true, canDive: false };
  let c = guardHMs(save, { badges: [] }, false);
  ok(c.join() === "Surf,Cut" && save.canSurf === true, "a save that switches Surf and Cut on is reported, and kept while only reporting");
  save = { canSurf: true, canCut: true, canWaterfall: true };
  c = guardHMs(save, { badges: ["Soul"] }, true);
  ok(c.join() === "Waterfall,Cut" && save.canSurf === true && save.canWaterfall === false && save.canCut === false, "refusing switches them back off, but not the one the Soul Badge gives");
  save = { canSurf: true };
  c = guardHMs(save, { badges: ["Cascade"], canSurf: true }, true);
  ok(!c.length && save.canSurf === true, "a save that already surfed under the old rule keeps Surf");
  save = { canSurf: false };
  c = guardHMs(save, { canSurf: true, canCut: true }, true);
  ok(c.length === 0 && save.canSurf === true && save.canCut === true, "a switch the store already has stays on, whatever the save says");
  save = {};
  ok(guardHMs(save, undefined, true).length === 0 && Object.keys(save).length === 0, "a save with no switches is left as it is");
  ok(JSON.stringify(hmFieldsFor("Soul")) === '{"canSurf":true}' && JSON.stringify(hmFieldsFor("Cascade")) === "{}", "Koga's Soul Badge brings Surf, the Cascade Badge nothing");
  ok(JSON.stringify(hmFieldsFor("Volcano")) === '{}', "Volcano brings no field move (Dive is the Casino's HM)");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
