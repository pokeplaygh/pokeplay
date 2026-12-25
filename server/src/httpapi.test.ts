// The HTTP API never throws out of a request (review 2026-12-23): an uncaught error restarts the game.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.PP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-http-"));
const { createApiServer } = await import("./http-api.js");
let failed = 0;
const ok = (c: unknown, what: string) => { if (!c) { failed++; console.error("✗ " + what); } else console.log("✓ " + what); };
const server = createApiServer();
await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
let threw = false;
process.on("uncaughtException", () => { threw = true; });
for (const board of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf", "nothing"]) {
  const r = await fetch(`${base}/leaderboard?board=${board}`);
  const j: any = await r.json().catch(() => null);
  ok(r.status === 200 && j && Array.isArray(j.rows ?? j.top ?? []), `?board=${board} answers with the default board`);
}
const post = async (body: unknown) => (await fetch(`${base}/profile`, { method: "POST", body: JSON.stringify(body) })).status;
ok((await post({ wallet: ["abc"], name: "Tester", ts: Date.now(), sig: "x" })) === 400, "a name claim whose wallet is not text is refused");
ok((await post({ wallet: "x".repeat(65), name: "Tester", ts: Date.now(), sig: "x" })) === 400, "a name claim with an overlong wallet is refused");
await new Promise((r) => setTimeout(r, 50));
ok(!threw, "nothing threw out of a request");
server.close();
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("✅ ALL PASS — the HTTP API");
process.exit(0);
