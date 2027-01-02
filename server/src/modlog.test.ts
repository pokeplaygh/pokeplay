// The moderation log. Run with: npx tsx src/modlog.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { keepModLog, modLog, modLogEntries, resetModLog } from "./modlog.js";

let pass = 0, fail = 0;
const ok = (c: boolean, what: string) => { if (c) pass++; else { fail++; console.log("  ✗", what); } };

resetModLog();
modLog("mute", "Brody", "spammer", "for 10 min", 1);
modLog("automute", "Auto", "flooder", "muted for 15 seconds (english chat)", 2);
modLog("blocked", "Auto", "shill", "contract address in trade chat: " + "x".repeat(400), 3);
const e = modLogEntries();
ok(e.length === 3 && e[0].action === "blocked" && e[2].action === "mute", "newest first");
ok(e[0].detail.length <= 160, "a long blocked message is trimmed");
for (let i = 0; i < 2100; i++) modLog("kick", "Brody", "p" + i, "", 10 + i);
ok(modLogEntries(5000).length === 2000, "keeps the last 2000");

// Survives a restart: written to disk, read back.
const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "modlog-")), "modlog.json");
fs.writeFileSync(f, JSON.stringify([{ at: 5, action: "ban", by: "Brody", target: "cheater", detail: "until lifted" }, { at: 6, action: "hack", target: "x" }]));
resetModLog();
keepModLog(f);
const back = modLogEntries();
ok(back.length === 1 && back[0].target === "cheater", "reads back the saved log, dropping bad rows");

console.log(fail ? `❌ FAIL — ${pass} passed, ${fail} failed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
