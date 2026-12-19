// Chat moderation: links and contract addresses. Run with: npx tsx src/chatmod.test.ts
import { checkChat, hasAddress, hasLink } from "./chatmod.js";

let pass = 0, fail = 0;
const ok = (c: boolean, what: string) => { if (c) pass++; else { fail++; console.log("  ✗", what); } };

// Links.
for (const s of ["check https://pump.fun/coin/x", "www.example.org", "join discord.gg/abc", "go to dexscreener.com", "free at grab.claim", "see photon.so"])
  ok(hasLink(s), `link caught: ${s}`);
for (const s of ["gg.ez", "Route 1.Go left", "1.5x exp", "see you at 5.30", "I caught a pikachu...nice"])
  ok(!hasLink(s), `normal chat passes: ${s}`);

// Contract addresses: Ethereum / Robinhood Chain (0x…) and Solana (base58).
for (const s of [
  "CA 0x6982508145454Ce325dDbE47a25d4ec3d2311933",
  "0X6982508145454CE325DDBE47A25D4EC3D2311933 buy now",
  "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
  "ca: DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 send it",
  "So11111111111111111111111111111111111111112",
]) ok(hasAddress(s), `address caught: ${s}`);
for (const s of ["anyone want to trade my shiny charizard for two legendaries?", "0x1234 is not an address", "wts mewtwo 500k"])
  ok(!hasAddress(s), `normal chat passes: ${s}`);

// checkChat refuses both (with their own notice), and lets staff through.
const v = checkChat("w-addr", "buy 7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", false, "english", 1_000);
ok(!v.ok && v.reason === "address" && /Contract addresses/.test(v.notice), "an address is refused with its own notice");
const l = checkChat("w-link", "pump.fun/abc", false, "english", 1_000);
ok(!l.ok && l.reason === "link", "a link is refused");
ok(checkChat("w-staff", "CA 0x6982508145454Ce325dDbE47a25d4ec3d2311933", true, "english", 1_000).ok, "staff may post one");
ok(checkChat("w-ok", "hello trainers", false, "english", 1_000).ok, "normal chat posts");

// Audit 2026-12-17: invisible characters, fullwidth forms, the cheap TLDs, and refused messages as a flood.
ok(hasLink("discord​.gg/abc") && hasLink("discord⁠.gg/abc") && hasLink("discord﻿.gg/abc"), "a zero-width character before the dot doesn't hide a link");
ok(hasLink("pokeplay．fun") && hasLink("ｄiscord.gg/x"), "fullwidth letters and dots are read as plain ones");
ok(hasLink("claim-pokeplay.top") && hasLink("free-mons.icu") && hasLink("airdrop.click"), "the cheap scam TLDs are caught");
ok(hasAddress("7GCihgDB8fe6KNjn​2MYtkzZcRjQy3t9GHdC8uHYmW2hr") && hasAddress("0x6982508145454Ce325dD‍bE47a25d4ec3d2311933"), "a zero-width character inside an address doesn't hide it");
ok(!hasLink("gg wp. top tier team") && !hasLink("that was a win.") && !hasLink("i am in. lets go") && !hasLink("what a game. nice"), "ordinary sentences still pass");
ok(!hasLink("I think that 1.5x is the max") && !hasLink("see you on Route 1.Go left"), "numbers and map names still pass");
{
  const a = checkChat("w-flood", "pump.fun/a", false, "english", 50_000);
  const b = checkChat("w-flood", "pump.fun/b", false, "english", 50_100);
  const c = checkChat("w-flood", "pump.fun/c", false, "english", 50_200);
  ok(!a.ok && a.reason === "link" && !b.ok && b.reason === "link" && !c.ok && c.reason === "spam", "three refused links in a row are a flood, and muted like one");
  const d = checkChat("w-flood", "pump.fun/d", false, "english", 50_300);
  ok(!d.ok && d.reason === "muted", "…and while muted, nothing more is judged (or logged)");
}

console.log(fail ? `❌ FAIL — ${pass} passed, ${fail} failed` : `✅ ALL PASS — ${pass} passed, 0 failed`);
process.exit(fail ? 1 : 0);
