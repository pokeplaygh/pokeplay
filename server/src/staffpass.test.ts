// Staff (admin, Global Mod) may use tools above their level; the pass never reaches a player and never fakes ownership.
import test from "node:test";
import assert from "node:assert/strict";
import { PICK_BY_NAME } from "@pn/shared";
import { ROD_BY_NAME } from "@pn/shared";
import { pickFor, breakRock } from "./miningbreak.js";
import { rodFor } from "./fishing.js";
import { checkBattleStart, pillarGate } from "./battlecheck.js";

const topPick = Object.values(PICK_BY_NAME).sort((a, b) => b.reqLevel - a.reqLevel)[0];
const topRod = Object.values(ROD_BY_NAME).sort((a, b) => b.reqLevel - a.reqLevel)[0];

test("a pickaxe above the level: staff only, and only when owned", () => {
  assert.ok(topPick.reqLevel > 1);
  const bag = { [topPick.name]: 1 };
  assert.equal(pickFor(bag, 1, topPick.name)?.name === topPick.name, false, "a player at level 1 does not get it");
  assert.equal(pickFor(bag, 1, topPick.name, true)?.name, topPick.name, "staff do");
  assert.notEqual(pickFor({}, 1, topPick.name, true)?.name, topPick.name, "not without owning it");
});

test("a rod above the level: staff only, and only when owned", () => {
  assert.ok(topRod.reqLevel > 1);
  const bag = { [topRod.name]: 1 };
  assert.notEqual(rodFor(bag, 1, topRod.name).name, topRod.name);
  assert.equal(rodFor(bag, 1, topRod.name, true).name, topRod.name);
  assert.notEqual(rodFor({}, 1, topRod.name, true).name, topRod.name);
});

test("a rock above the level is refused to a player and breaks for staff", () => {
  const blob = { miningXp: 0, bag: { [topPick.name]: 1 }, party: [] };
  const base = { blob, rarity: "Rainbow" as any, base: "Rainbow" as any, mapName: "Mt. Moon F1", region: "Kanto", honey: false, goldRush: false, altar: false, dropBlessing: false };
  const player = breakRock(base);
  assert.ok("error" in player, "player refused");
  const staff = breakRock({ ...base, staff: true });
  assert.ok(!("error" in staff), "staff may");
  assert.ok("error" in breakRock({ ...base, blob: { miningXp: 0, bag: {}, party: [] }, staff: true }), "staff still need a pickaxe");
});

test("battle check: staff skip only the Pokédex-count worlds; an impossible wild is still caught", () => {
  const map = ["Distortion World", "Hall of Origin", "Spear Pillar Past", "Temporal Tower"].find((m) => pillarGate(m, 0).length);
  if (map) {
    const claim = { map, foe: [{ species: "zzznotapokemon", level: 5 }], party: [] } as any;
    const asPlayer = checkBattleStart(claim, [], undefined, false, [], [], true, { caught: 0 });
    const asStaff = checkBattleStart(claim, [], undefined, false, [], [], true, { caught: 0, staff: true });
    assert.ok(asPlayer.some((p) => /Pokédex entries/.test(p)));
    assert.ok(!asStaff.some((p) => /wild battle on .* Pokédex entries/.test(p)));
    assert.ok(asStaff.length > 0, "the made-up wild is still a problem for staff");
  }
});
