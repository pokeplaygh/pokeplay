// End-to-end check of the 2026-12-08 features against a real local server: the x2 events (an admin
// turns them on and off, everyone hears, a player cannot), the AFK kick, and the PP payouts (twice
// the original's). NOT part of the test suite (it needs a server). all.sh starts one on a THROWAWAY
// data dir with PP_AFK_MS=6000, so "45 minutes idle" is six seconds here.
import crypto from "node:crypto";
import { Client } from "@colyseus/sdk";
import { loginMessage, ppForDonation, ppForBomb, PP_HONEY, PP_LURE, PP_PORTABLE_PC, PP_DROP_BLESSING, PP_WORLD_BLESSING } from "@pn/shared";
import { claimMessage } from "../src/wallet-auth.js";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m); } };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
async function bot(name: string) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const wallet = base58(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const ts = Date.now();
  const sign = (msg: string) => crypto.sign(null, Buffer.from(msg), privateKey).toString("base64");
  const claim = await (await fetch("http://localhost:2568/profile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, name, ts, sig: sign(claimMessage(wallet, name, ts)) }) })).json();
  const token = claim.token ?? (await (await fetch("http://localhost:2568/profile/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, ts, sig: sign(loginMessage(wallet, ts)) }) })).json()).token;
  const room: any = await new Client("ws://localhost:2567").joinOrCreate("world", { token, map: 1, x: 25, y: 26 });
  const got: Record<string, any[]> = {};
  let left = false;
  room.onMessage("*", (type: string, m: any) => { (got[type] ??= []).push(m); });
  room.onLeave(() => { left = true; });
  return { room, got, left: () => left, walk: (x: number) => room.send("move", { map: 1, x, y: 26, direction: "down", moving: false }) };
}

const admin = await bot("dev");   // "dev" is an admin name (ranks.ts); this is a throwaway server
const player = await bot("plain1");
await pause(1500);
ok(JSON.stringify(player.got.x2?.[0]) === '{"shiny":false,"legend":false}', "a player is told on join that no x2 event is running");

// A player cannot start an event
player.room.send("x2:set", { kind: "shiny", on: true });
await pause(800);
ok((player.got.x2?.length ?? 0) === 1, "a player's /x2 is ignored");

// The admin can, and everyone hears
admin.room.send("x2:set", { kind: "shiny", on: true });
await pause(1000);
const last = (b: any) => b.got.x2?.[b.got.x2.length - 1];
ok(last(player)?.shiny === true && last(admin)?.shiny === true && last(player)?.legend === false, "an admin's /x2 shiny on reaches every player");
ok((player.got.chat ?? []).filter((c: any) => c.notice).some((n: any) => /Shiny/i.test(JSON.stringify(n)) && /started/.test(JSON.stringify(n))), "with a global notice that it started");
admin.room.send("x2:set", { kind: "legend", on: true });
await pause(800);
ok(last(player)?.shiny === true && last(player)?.legend === true, "/x2 legend on runs alongside it");
admin.room.send("x2:set", { kind: "shiny", on: false });
admin.room.send("x2:set", { kind: "legend", on: false });
await pause(1000);
ok(last(player)?.shiny === false && last(player)?.legend === false, "and /x2 ... off ends them");
ok((player.got.chat ?? []).filter((c: any) => c.notice).some((n: any) => /ended/.test(JSON.stringify(n))), "with a notice that it ended");

// Private messages: the original's "[From: name]" / "[To: name]", in yellow
admin.room.send("chat:dm", { to: "plain1", text: "hello there" });
await pause(1000);
const pm = (b: any) => (b.got.chat ?? []).find((c: any) => /hello there/.test(c.text));
ok(pm(player)?.text === "[From: dev] hello there" && pm(player)?.color === "pm" && pm(admin)?.text === "[To: plain1] hello there", `a private message reads [From: dev] / [To: plain1] (${pm(player)?.text} / ${pm(admin)?.text})`);
ok((player.got.chat ?? []).filter((c: any) => c.notice && /Shiny/.test(c.text)).every((c: any) => c.global === true), "global notices are marked global (for the Disable Global Notifications option)");

// AFK kick: the admin keeps walking, the player stands still
for (let i = 0; i < 12; i++) { admin.walk(25 + (i % 2)); if (i === 0) player.walk(24); await pause(1000); }
ok((player.got.kicked ?? []).some((k: any) => k.reason === "afk") && player.left(), "an idle player is AFK-kicked");
ok(!(admin.got.kicked?.length) && !admin.left(), "a player who keeps moving is not");

// PP: twice the original's
ok(ppForDonation(1_000_000) === 5000 && ppForDonation(400) === 2 && ppForDonation(199) === 0, "an altar pays 1 PP per ₽200 (the original: per ₽400)");
ok(PP_HONEY === 2100 && PP_LURE === 2800 && PP_PORTABLE_PC === 800 && PP_DROP_BLESSING === 1000 && PP_WORLD_BLESSING === 700, "Honey 2,100, Lure 2,800, Portable PC 800, Blessings 1,000 / 700");
ok(ppForBomb(false, 10) === 3620 && ppForBomb(true, 10) === 15040, "Item Bombs (1,800 + online) x2 and (7,500 + 2 x online) x2");

try { admin.room.leave(); } catch { /* */ }
console.log(fail ? `❌ FAIL — ${pass} passed, ${fail} failed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
