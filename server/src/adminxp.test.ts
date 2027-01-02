// Admin /xp is paid by the server (it owns EXP), and a Shedinja has 1 HP whatever its level.
import { test } from "node:test";
import assert from "node:assert/strict";
import { expShares } from "./battlegrants";
import { buildCaughtMon, recalcMaxHp } from "./progression";

const party = () => [{ hp: 10 }, { hp: 10 }] as any;
const foes = [{ species: "caterpie", level: 50, by: [0, 1] }];

test("/xp: each wild foe pays exactly the admin's figure, split between those who fought", () => {
  const got = expShares(party(), { result: "win", partyState: [], foes, adminXp: 5000 });
  assert.deepEqual(got, [{ pid: 0, xp: 2500 }, { pid: 1, xp: 2500 }]);
});

test("/xp: boosts do not multiply it, and a trainer battle ignores it", () => {
  const boosted = expShares(party(), { result: "win", partyState: [], foes, adminXp: 5000, gm: true, altarExp: true });
  assert.equal(boosted[0].xp, 2500);
  const plain = expShares(party(), { result: "win", partyState: [], foes, isTrainer: true });
  const trainer = expShares(party(), { result: "win", partyState: [], foes, isTrainer: true, adminXp: 5000 });
  assert.deepEqual(trainer, plain);
});

test("without /xp nothing changes", () => {
  const a = expShares(party(), { result: "win", partyState: [], foes });
  const b = expShares(party(), { result: "win", partyState: [], foes, adminXp: undefined });
  assert.deepEqual(a, b);
  assert.notEqual(a[0].xp, 2500);
});

test("Shedinja has 1 HP at any level, and an old stored one is brought down to it", () => {
  for (const lvl of [1, 20, 100]) {
    const m = buildCaughtMon("shedinja", lvl)!;
    assert.equal(m.maxHp, 1); assert.equal(m.hp, 1);
  }
  const old = { ...buildCaughtMon("shedinja", 20)!, hp: 35, maxHp: 35 };
  recalcMaxHp(old);
  assert.equal(old.maxHp, 1); assert.equal(old.hp, 1);
  const ninjask = buildCaughtMon("ninjask", 20)!;
  assert.ok(ninjask.maxHp > 30); // everyone else is untouched
});
