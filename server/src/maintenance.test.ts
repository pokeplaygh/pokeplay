// Maintenance mode — run with: npx tsx src/maintenance.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-maint-"));
process.env.PP_DATA_DIR = dir;
process.env.PP_ADMIN_WALLETS = "ADMINW";
const { maintenance, maintenancePublic, setMaintenance, maintenanceLets, _resetMaintenance, MAINTENANCE_MESSAGE_MAX } = await import("./maintenance.js");
const { setStaff, resetStaff } = await import("./staff.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };

resetStaff();
setStaff("GLOBALW", "globalmod");
setStaff("MODW", "mod");

ok(!maintenance().on && maintenanceLets("PLAYERW") && maintenanceLets(undefined), "off by default: everyone comes in, spectators too");

const on = setMaintenance(true, "  Back at 18:00\nUTC \u0007 ", "dev", 1000);
ok(on.on && on.message === "Back at 18:00 UTC" && on.since === 1000 && on.by === "dev", "switched on: the message is cleaned to one line", on);
ok(maintenanceLets("ADMINW") && maintenanceLets("GLOBALW"), "on: the admin and a Global Moderator come in");
ok(!maintenanceLets("MODW") && !maintenanceLets("PLAYERW") && !maintenanceLets(undefined) && !maintenanceLets(""), "on: a Chat Moderator, a player, a spectator and a guest do not");
const pub = maintenancePublic() as Record<string, unknown>;
ok(pub.on === true && pub.message === "Back at 18:00 UTC" && !("by" in pub), "the screen is told it is on and the message, not who switched it", pub);

_resetMaintenance();
ok(maintenance().on && maintenance().message === "Back at 18:00 UTC" && !maintenanceLets("PLAYERW"), "it is still on after a restart (read back from the data folder)");

ok(setMaintenance(true, "x".repeat(500), "dev").message.length === MAINTENANCE_MESSAGE_MAX, "a long message is cut");

setMaintenance(false, "ignored", "dev");
_resetMaintenance();
ok(!maintenance().on && maintenance().message === "" && maintenancePublic().message === "" && maintenanceLets("PLAYERW") && maintenanceLets(undefined), "switched off: everyone comes in again, and it stays off after a restart");

// Closed: the same lock, told apart so the screen can say "Opening soon"
{
  const c = setMaintenance(true, "", "dev", 2000, true);
  ok(c.on && c.closed && maintenancePublic().closed === true, "closed: on, and the screen is told it is the closed one");
  ok(maintenanceLets("ADMINW") && maintenanceLets("GLOBALW") && !maintenanceLets("PLAYERW") && !maintenanceLets(undefined), "closed: staff come in, players and guests do not");
  _resetMaintenance();
  ok(maintenance().on && maintenance().closed, "closed survives a restart");
  setMaintenance(false, "", "launch watcher");
  ok(!maintenance().on && !maintenance().closed && !maintenancePublic().closed && maintenanceLets("PLAYERW"), "opened: everyone comes in, and nothing says closed");
  ok(!setMaintenance(true, "", "dev").closed, "plain maintenance is not the closed one");
  setMaintenance(false, "", "dev");
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(fail ? `\n❌ FAIL — ${pass} passed, ${fail} failed` : `\n✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
