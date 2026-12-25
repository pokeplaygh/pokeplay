import { enforcedBy, enforces } from "./enforce.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error("FAIL " + m)); };
const list = (v: string | undefined) => [...enforcedBy(v)].sort().join(",");

ok(list(undefined) === "", "unset refuses nothing");
ok(list("") === "", "empty refuses nothing");
ok(list("all") === "battle,flags,mine,npc", "all turns every check on");
ok(list("ALL") === "battle,flags,mine,npc", "case does not matter");
ok(list("npc") === "npc", "one check");
ok(list("npc, mine") === "mine,npc", "a comma list with spaces");
ok(list("npc,heal,nonsense") === "npc", "unknown names are ignored");
ok(list("1") === "", "a bare truthy value turns nothing on");

const before = process.env.PP_ENFORCE;
delete process.env.PP_ENFORCE;
ok(!enforces("npc") && !enforces("mine") && !enforces("battle"), "off by default");
process.env.PP_ENFORCE = "battle";
ok(enforces("battle") && !enforces("npc"), "read from the environment each time");
if (before === undefined) delete process.env.PP_ENFORCE; else process.env.PP_ENFORCE = before;

console.log(`enforce: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
