// Friends / Ignore — run with: npx tsx src/social.test.ts
import { SOCIAL_MAX, addTo, friendedBy, ignores, removeFrom, setSocialStore, socialView } from "./social.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const db = new Map<string, Record<string, unknown>>();
const names: Record<string, string> = { wA: "Ash", wM: "Misty", wB: "Brock", wX: "dev" };
for (const w of Object.keys(names)) db.set(w, { name: names[w] });
setSocialStore({
  get: (w) => db.get(w) ?? null,
  patch: (w, p) => db.set(w, { ...(db.get(w) ?? {}), ...p }),
  walletOf: (n) => Object.keys(names).find((w) => names[w].toLowerCase() === n.trim().toLowerCase()),
  nameOf: (w) => names[w] ?? null,
});
const admin = (w: string) => w === "wX";

ok(addTo("wA", "friends", "misty").name === "Misty", "a friend is added by name, any capitals");
ok(!!addTo("wA", "friends", "Misty").error, "not twice");
ok(!!addTo("wA", "friends", "Ash").error && !!addTo("wA", "ignored", "ash").error, "not yourself");
ok(!!addTo("wA", "friends", "Nobody").error && !!addTo("wA", "friends", "  ").error, "only real trainers");
ok(JSON.stringify(db.get("wA")!.friends) === '["wM"]', "stored as wallets");
ok(!ignores("wA", "wB"), "nobody is ignored at first");
ok(addTo("wA", "ignored", "Brock").name === "Brock" && ignores("wA", "wB") && !ignores("wB", "wA"), "ignoring is one-way");
ok(addTo("wA", "ignored", "Misty").name === "Misty" && ignores("wA", "wM") && !(db.get("wA")!.friends as string[]).includes("wM"), "ignoring a friend unfriends them");
ok(addTo("wA", "friends", "Misty").name === "Misty" && !ignores("wA", "wM"), "and befriending un-ignores");
ok(addTo("wA", "ignored", "dev", admin).error === "Admins can't be ignored." && !ignores("wA", "wX", true), "admins can't be ignored");
const v = socialView("wA", new Set(["misty"]));
ok(v.friends.length === 1 && v.friends[0].name === "Misty" && v.friends[0].online && v.ignored.join() === "Brock", "the view: names and who is online");
ok(!JSON.stringify(v).includes("wM") && !JSON.stringify(v).includes("wB"), "the view never shows a wallet");
ok(friendedBy("wM", ["wA", "wB", "wM"]).join() === "wA", "who to tell that a friend came online");
ok(removeFrom("wA", "ignored", "brock").name === "Brock" && !ignores("wA", "wB"), "un-ignore by name");
ok(!!removeFrom("wA", "ignored", "brock").error, "only someone on the list");
db.set("wA", { name: "Ash", friends: Array.from({ length: SOCIAL_MAX }, (_, i) => `f${i}`) });
ok(!!addTo("wA", "friends", "Misty").error, `at most ${SOCIAL_MAX}`);

console.log(fail ? `❌ ${fail} failed, ${pass} passed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
if (fail) process.exit(1);
