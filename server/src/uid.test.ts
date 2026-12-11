// Stage 3f (uid foundation) — run with: npx tsx src/uid.test.ts
import { newUid, ensureUid, ensureUids } from "./uid.js";
import { buildCaughtMon } from "./progression.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };

// newUid is unique across a tight loop
{
  const seen = new Set<string>();
  for (let i = 0; i < 5000; i++) seen.add(newUid());
  ok(seen.size === 5000, "newUid mints 5000 distinct ids");
}

// buildCaughtMon stamps a uid; two builds differ
{
  const a = buildCaughtMon("pikachu", 10, false, "Red")!;
  const b = buildCaughtMon("pikachu", 10, false, "Red")!;
  ok(typeof a.uid === "string" && a.uid.length > 0, "buildCaughtMon stamps a uid");
  ok(a.uid !== b.uid, "two caught mons get distinct uids");
}

// ensureUid is idempotent; ensureUids back-fills only the missing ones
{
  const m = { uid: "keep-me" } as { uid?: string };
  ensureUid(m);
  ok(m.uid === "keep-me", "ensureUid keeps an existing uid");
  const fresh = {} as { uid?: string };
  ensureUid(fresh);
  ok(!!fresh.uid && fresh.uid !== "keep-me", "ensureUid assigns when missing");

  const list = [{ uid: "a" }, {}, { uid: "c" }, {}] as Array<{ uid?: string }>;
  ensureUids(list);
  ok(list.every((x) => !!x.uid), "ensureUids back-fills every mon");
  ok(list[0].uid === "a" && list[2].uid === "c", "ensureUids leaves existing uids untouched");
  ok(new Set(list.map((x) => x.uid)).size === 4, "back-filled uids are unique");
}

console.log(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
