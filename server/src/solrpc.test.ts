// The Solana connection and its backups (solrpc.ts). No network: fetch is a stand-in.
import { endpoints, askSolana } from "./solrpc.js";
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.error("  ✗ " + m); } };
const A = "https://a.test/?api-key=SECRET", B = "https://b.test/?api-key=SECRET";
const logs: string[] = [];
console.warn = (...a: any[]) => { logs.push(a.join(" ")); };
const say = console.log; console.log = (...a: any[]) => { logs.push(a.join(" ")); };
type Ans = { status?: number; body?: any; text?: string; throws?: string };
let asked: string[] = [], reply: Record<string, Ans> = {};
globalThis.fetch = (async (url: any) => {
  const k = String(url).includes("a.test") ? "a" : String(url).includes("b.test") ? "b" : "public"; asked.push(k);
  const r = reply[k]; if (r.throws) throw new Error(r.throws);
  return new Response(r.text ?? JSON.stringify(r.body), { status: r.status ?? 200 });
}) as any;
const good = (v: unknown): Ans => ({ body: { jsonrpc: "2.0", id: 1, result: v } });
const run = async (list = endpoints(A, B)) => { asked = []; try { return { v: await askSolana(list, "m", []) }; } catch (e) { return { e: (e as Error).message }; } };

ok(endpoints(A, B).map((e) => e.name).join() === "main,backup,public", "main, backup, public, in that order");
ok(endpoints("", "").map((e) => e.name).join() === "public", "no keys: the public one alone");
ok(endpoints(A, A).length === 2, "the same address twice counts once");
ok(endpoints("http://127.0.0.1:28545", "").length === 1, "a test's stand-in never falls through to the real network");

reply = { a: good(1), b: good(2), public: good(3) };
ok((await run()).v === 1 && asked.join() === "a", "main answers: nobody else is asked");
for (const [what, bad] of Object.entries({
  "out of credits, in plain text": { text: "max usage reached" }, "out of credits, 429": { status: 429, text: "max usage reached" },
  "asked too fast": { status: 429, body: { error: { code: -32429, message: "rate limited" } } }, "key refused": { status: 401, body: { error: { code: -32401, message: "invalid api key" } } },
  "server trouble": { status: 503, text: "<html>" }, "no connection": { throws: "fetch failed" }, "node behind": { body: { error: { code: -32005, message: "Node is behind" } } },
} as Record<string, Ans>)) {
  reply = { a: bad, b: good(2), public: good(3) };
  ok((await run()).v === 2 && asked.join() === "a,b", `main ${what}: the backup answers`);
}
reply = { a: { text: "max usage reached" }, b: { throws: "fetch failed" }, public: good(3) };
ok((await run()).v === 3 && asked.join() === "a,b,public", "both keys fail: the public one answers");
const list = endpoints(A, B);
await run(list); await run(list);
ok(asked.join() === "public", "ones that failed are left alone for a while, not waited for every time");
list.forEach((e) => { if (e.restUntil) e.restUntil = 1; });
reply.a = good(1);
ok((await run(list)).v === 1 && list[0].restUntil === 0, "after the rest, main is used again");
reply = { a: { body: { error: { code: -32002, message: "Transaction simulation failed" } } }, b: good(2), public: good(3) };
let r = await run(); ok(r.e === "Transaction simulation failed" && asked.join() === "a", "Solana's own refusal is final: not asked elsewhere");
reply.a = { body: { error: { code: -32015, message: "Transaction version (2) is not supported" } } };
r = await run(); ok(/version/.test(r.e ?? "") && asked.join() === "a", "an unreadable transaction too");
reply.a = good(null); ok((await run()).v === null && asked.join() === "a", "an empty answer is an answer");
reply = { a: { throws: "main down" }, b: { throws: "x" }, public: { status: 429, text: "slow down" } };
r = await run(); ok(r.e === "main down" && asked.length === 3, "nobody answers: the first one's trouble is told");
reply.a = { throws: `bad ${A}` }; reply.b = good(2); await run();
ok(logs.length > 0 && !logs.some((l) => l.includes("SECRET")), "no key is ever logged");

say(`\n${fail === 0 ? "✅ ALL PASS" : "❌ FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
