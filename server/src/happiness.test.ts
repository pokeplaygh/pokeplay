import { test } from "node:test";
import { strictEqual, ok } from "node:assert";
import { addHappiness, happyEnough, evoTimeOk, HAPPINESS_START, HAPPINESS_MAX, HAPPINESS_LEGACY, HAPPY_EVOLVE, STEPS_PER_HAPPINESS } from "./happiness.js";
import { buildCaughtMon } from "./progression.js";
import { evolutionTargetSrv, levelEvoOptionsSrv } from "./items.js";

const mon = (happiness: number, heldItem?: string) => ({ happiness, heldItem, level: 50 });
const DAY = Date.UTC(2026, 11, 6, 12), NIGHT = Date.UTC(2026, 11, 6, 23);

test("happiness: the original's three sources", () => {
  strictEqual(HAPPINESS_START, 0);
  strictEqual(STEPS_PER_HAPPINESS, 256);
  strictEqual(addHappiness(mon(0), "walk"), 1);
  strictEqual(addHappiness(mon(250), "walk"), 1);
  strictEqual(addHappiness(mon(0), "vitamin"), 10);
  strictEqual(addHappiness(mon(200), "vitamin"), 10);
  // a level-up pays 3-6, less the happier it is
  strictEqual(addHappiness(mon(0), "levelUp"), 6);
  strictEqual(addHappiness(mon(100), "levelUp"), 5);
  strictEqual(addHappiness(mon(150), "levelUp"), 4);
  strictEqual(addHappiness(mon(220), "levelUp"), 3);
});

test("happiness: the Soothe Bell doubles everything but a vitamin", () => {
  strictEqual(addHappiness(mon(0, "Soothe Bell"), "walk"), 2);
  strictEqual(addHappiness(mon(0, "Soothe Bell"), "levelUp"), 12);
  strictEqual(addHappiness(mon(220, "Soothe Bell"), "levelUp"), 6);
  strictEqual(addHappiness(mon(0, "Soothe Bell"), "vitamin"), 10);
});

test("happiness: the cap holds, and an old save's missing value reads as 70", () => {
  const top = mon(254);
  addHappiness(top, "levelUp");
  strictEqual(top.happiness, HAPPINESS_MAX);
  strictEqual(addHappiness(mon(HAPPINESS_MAX), "vitamin"), 0);
  const old: { happiness?: number } = {};
  addHappiness(old, "walk");
  strictEqual(old.happiness, HAPPINESS_LEGACY + 1);
});

test("happiness: a new Pokémon starts at 0 and gets to an evolution by level-ups", () => {
  const m = buildCaughtMon("golbat", 30)!;
  strictEqual(m.happiness, 0);
  let ups = 0;
  while (!happyEnough(m)) { addHappiness(m, "levelUp"); ups++; }
  ok(m.happiness! >= HAPPY_EVOLVE && ups > 30 && ups < 70, `about fifty level-ups (${ups})`);
});

test("happiness: it drives the evolutions again", () => {
  const golbat = buildCaughtMon("golbat", 60)!;
  strictEqual(evolutionTargetSrv(golbat, { kind: "level" }), null, "an unhappy Golbat stays a Golbat at any level");
  golbat.happiness = HAPPY_EVOLVE;
  strictEqual(evolutionTargetSrv(golbat, { kind: "level" }), "crobat");
  golbat.heldItem = "Everstone";
  strictEqual(evolutionTargetSrv(golbat, { kind: "level" }), null, "an Everstone still stops it");
  const pichu = buildCaughtMon("pichu", 5)!;
  pichu.happiness = HAPPY_EVOLVE - 1;
  strictEqual(evolutionTargetSrv(pichu, { kind: "level" }), null);
  pichu.happiness = HAPPY_EVOLVE;
  strictEqual(evolutionTargetSrv(pichu, { kind: "level" }), "pikachu");
});

test("happiness: Espeon by day, Umbreon by night, on one clock", () => {
  ok(evoTimeOk("during the day", DAY) && !evoTimeOk("during the day", NIGHT));
  ok(evoTimeOk("at night", NIGHT) && !evoTimeOk("at night", DAY));
  ok(evoTimeOk(undefined, NIGHT));
  const eevee = buildCaughtMon("eevee", 20)!;
  eevee.happiness = 255;
  const opts = levelEvoOptionsSrv(eevee);
  strictEqual(opts.length, 1, "exactly one of the two at any moment");
  ok(opts[0] === "espeon" || opts[0] === "umbreon");
  eevee.happiness = 0;
  strictEqual(levelEvoOptionsSrv(eevee).length, 0);
});
