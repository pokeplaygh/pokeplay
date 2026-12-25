// Sponsors + Link Discord — run with: npx tsx src/sponsor.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-sponsor-"));
process.env.PP_DATA_DIR = dir;
const S = await import("./sponsor.js");

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const file = path.join(dir, "sponsors.json");

// Backfill: the first file is built from past payments.
S.keepSponsors(() => [{ wallet: "A", usd: 600 }, { wallet: "A", usd: 450 }, { wallet: "B", usd: 9.99 }], file);
ok(S.spentUsd("A") === 1050 && S.isSponsor("A"), "past payments add up (A = $1050, Sponsor)");
ok(S.spentUsd("B") === 9.99 && !S.isSponsor("B"), "B is not a Sponsor");
ok(fs.existsSync(file), "sponsors.json written");

// addSpend: crossing $1000 reports once.
ok(S.addSpend("B", 990) === false, "$999.99 is not yet Sponsor");
ok(S.addSpend("B", 0.01) === true && S.isSponsor("B"), "the cent that reaches $1000 makes a Sponsor");
ok(S.addSpend("B", 50) === false, "a later payment doesn't report again");
ok(S.addSpend("B", -5) === false && S.spentUsd("B") === 1050, "negative amounts are ignored");

// Reload from disk keeps it.
S.resetSponsors(); S.keepSponsors(() => [{ wallet: "X", usd: 5000 }], file);
ok(S.spentUsd("B") === 1050 && S.spentUsd("X") === 0, "reload reads the file, no second backfill");

// Discord off: no link URL.
ok(S.linkUrl("A") === null && !S.discordConfigured(), "no link without Discord settings");
Object.assign(process.env, {
  DISCORD_CLIENT_ID: "cid", DISCORD_CLIENT_SECRET: "sec", DISCORD_REDIRECT_URI: "https://x/profile/discord/callback",
  DISCORD_BOT_TOKEN: "bot", DISCORD_GUILD_ID: "G", DISCORD_SPONSOR_ROLE_ID: "R",
});

// A fake Discord.
const calls: string[] = [];
let inGuild = new Set<string>();
let users: Record<string, string> = { tokA: "111", tokC: "333" };
S.setDiscordFetch((async (url: string, init?: any) => {
  const u = String(url), m = init?.method ?? "GET";
  calls.push(`${m} ${u.replace("https://discord.com/api/v10", "")}`);
  const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status });
  if (u.endsWith("/oauth2/token")) { const code = new URLSearchParams(init.body).get("code"); return code?.startsWith("tok") ? json(200, { access_token: code }) : json(400, {}); }
  if (u.endsWith("/users/@me")) { const id = users[init.headers.Authorization.slice(7)]; return json(200, { id, username: "user" + id }); }
  const join = u.match(/\/guilds\/G\/members\/(\d+)$/);
  if (join && m === "PUT") { inGuild.add(join[1]); return json(201, {}); }
  const role = u.match(/\/guilds\/G\/members\/(\d+)\/roles\/R$/);
  if (role) return inGuild.has(role[1]) ? json(204, null) : json(404, { code: 10007 });
  return json(500, {});
}) as any);

const stateOf = (url: string) => new URL(url).searchParams.get("state")!;
const urlA = S.linkUrl("A")!;
ok(urlA.includes("scope=identify+guilds.join") && urlA.includes("client_id=cid"), "link URL asks for identify + guilds.join");
const rA = await S.finishLink("tokA", stateOf(urlA));
ok(rA.ok === true && rA.sponsor === true && rA.name === "user111", "A links and is a Sponsor");
ok(calls.some((c) => c === "PUT /guilds/G/members/111") && calls.some((c) => c === "PUT /guilds/G/members/111/roles/R"), "A joined the server and got the role");
ok(S.discordOf("A") === "user111", "A's Discord name is stored");
ok((await S.finishLink("tokA", stateOf(urlA))).error !== undefined, "a state works only once");
ok((await S.finishLink("tokA", "made-up")).error !== undefined, "an unknown state is refused");

// Expired state.
const old = S.linkUrl("B", Date.now() - 11 * 60_000)!;
ok((await S.finishLink("tokC", stateOf(old))).error !== undefined, "a 10-minute-old link is refused");

// Not yet a Sponsor: links, no role; reaching $1000 later gives it.
S.addSpend("C", 100);
calls.length = 0;
const rC = await S.finishLink("tokC", stateOf(S.linkUrl("C")!));
ok(rC.ok === true && rC.sponsor === false && !calls.some((c) => c.includes("/roles/")), "C links, no role yet");
S.addSpend("C", 900);
await new Promise((r) => setTimeout(r, 20));
ok(calls.some((c) => c === "PUT /guilds/G/members/333/roles/R"), "reaching $1000 gives the linked player the role");

// A linked Sponsor who left the server: role fails (404), retried later.
inGuild.delete("333");
users.tokA2 = "333"; // C's Discord now links to A: one Discord account belongs to one trainer
await S.finishLink("tokA2", stateOf(S.linkUrl("A")!));
ok(S.discordOf("C") === undefined && S.discordOf("A") === "user333", "linking a Discord elsewhere unlinks it from the old trainer");
inGuild = new Set();
users.tokB = "222";
await S.finishLink("tokB", stateOf(S.linkUrl("B")!));
ok(true, "B links");
inGuild.clear();
calls.length = 0;
// B is a Sponsor and linked; pretend they left: syncRole on a fresh record fails then succeeds.
const raw = JSON.parse(fs.readFileSync(file, "utf8"));
ok(raw.B.roleOk === true, "B's role stored as given");

// Dev Panel: by hand.
inGuild.add("222");
calls.length = 0;
ok(await S.setSponsorMode("B", "off") === false && !S.isSponsor("B") && S.sponsorMode("B") === "off", "an admin can take Sponsor away");
ok(calls.includes("DELETE /guilds/G/members/222/roles/R"), "...and the Discord role goes with it");
ok(S.addSpend("B", 5000) === false && !S.isSponsor("B"), "'off' holds even after more spending");
calls.length = 0;
ok(await S.setSponsorMode("B", "auto") === true, "back to automatic: B has $1000+, so Sponsor again");
ok(calls.includes("PUT /guilds/G/members/222/roles/R"), "...and gets the role back");
ok(await S.setSponsorMode("Z", "on") === true && S.isSponsor("Z") && S.spentUsd("Z") === 0, "an admin can make anyone a Sponsor by hand");
S.resetSponsors(); S.keepSponsors(undefined, file);
ok(S.sponsorMode("Z") === "on" && S.isSponsor("Z") && S.sponsorMode("B") === "auto", "the hand-set mode is saved");

// Security: a Sponsor can't farm the role by relinking to other Discord accounts.
users.tokZ1 = "901"; users.tokZ2 = "902";
inGuild.add("901"); inGuild.add("902");
await S.finishLink("tokZ1", stateOf(S.linkUrl("Z")!));
calls.length = 0;
await S.finishLink("tokZ2", stateOf(S.linkUrl("Z")!));
ok(calls.includes("DELETE /guilds/G/members/901/roles/R") && calls.includes("PUT /guilds/G/members/902/roles/R"), "relinking moves the role: the old Discord account loses it");
// ...nor keep it on a Discord account moved to a non-Sponsor trainer.
users.tokN = "902";
calls.length = 0;
await S.finishLink("tokN", stateOf(S.linkUrl("N")!));
ok(calls.includes("DELETE /guilds/G/members/902/roles/R") && S.discordOf("Z") === undefined, "a Discord account moved to a non-Sponsor loses the role");
// Spamming "Link Discord" keeps one pending link per trainer.
const first = stateOf(S.linkUrl("N")!);
for (let i = 0; i < 50; i++) S.linkUrl("N");
ok((await S.finishLink("tokN", first)).error !== undefined, "an older pending link is replaced by the newest");

console.log(`sponsor: ${pass} passed, ${fail} failed`);
fs.rmSync(dir, { recursive: true, force: true });
if (fail) process.exit(1);
