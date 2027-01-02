// npx tsx --test src/launchopen.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.PP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-launchopen-"));
const { maintenance, setMaintenance, _resetMaintenance } = await import("./maintenance.js");
const { openClosedGame } = await import("./launchopen.js");

const fakePresence = () => { const sent: { topic: string; data: any }[] = []; return { sent, publish: (topic: string, data: any) => { sent.push({ topic, data }); } }; };

test("a CLOSED game opens when the token goes live, with or without anyone to tell", () => {
  _resetMaintenance();
  setMaintenance(true, "", "admin", Date.now(), true);
  const p = fakePresence();
  assert.equal(openClosedGame(p, "launch watcher"), true);
  assert.equal(maintenance().on, false);
  assert.deepEqual(p.sent.map((s) => s.topic), ["maintenance"]);
  assert.equal(p.sent[0].data.on, false);
  // and it is written down: a restart right after still finds the game open
  _resetMaintenance();
  assert.equal(maintenance().on, false);

  setMaintenance(true, "", "admin", Date.now(), true);
  assert.equal(openClosedGame(undefined, "launch watcher"), true, "no room, no presence: still opens");
  assert.equal(maintenance().on, false);
});

test("maintenance (not closed) and an open game are left alone", () => {
  _resetMaintenance();
  setMaintenance(true, "back soon", "admin");
  const p = fakePresence();
  assert.equal(openClosedGame(p, "launch watcher"), false);
  assert.equal(maintenance().on, true);
  assert.equal(p.sent.length, 0);
  setMaintenance(false, "", "admin");
  assert.equal(openClosedGame(p, "launch watcher"), false);
  assert.equal(p.sent.length, 0);
});
