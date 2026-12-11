# Gap audit: PokePlay vs the original Poke Nexus

Written 2026-12-08. List only: no code or data was changed.

Sources: the original client's data files (`~/backup/mac/pngame/pnassets/TextAsset/`) and the saved forum topics (`~/pp-frlg-data/forum/`). "GG1" means `game_guide_part1.txt` and "GG2" means `game_guide_part2.txt`; the `~N` after them is an approximate line number. "Ours" gives file:line in this repo.

## Summary

| Section | Items |
|---|---|
| 1. Missing systems / features | 20 |
| 2. Different numbers | 17 |
| 3. Unsourced choices | 24 |
| 4. Unresolved source conflicts | 9 |
| 5. Already decided (appendix) | 23 |

**The five that matter most to players**
1. **Shinies and Elites appear before the Kanto Elite Four.** In the original, both needed the Power Ticket (Kanto E4) first (§1.1, §1.2).
2. **Wild legendaries are Lv60 in ours; in the original they were Lv85.** This affects the difficulty and the value of every legendary catch (§2.1).
3. **Item Bombs reach 5 or 25 other players, and the user gets nothing.** In the original they reached 9 or 49 others plus the user (§2.3).
4. **Boxes have no pity counter and no TM Box or Evo Box jackpot.** In the original: a guaranteed rare every 30 Mystery / 20 TM / 10 Evo boxes, plus 1% jackpots (§1.5–1.7).
5. **Seasonal events lack the original's EXP ×1.5, the +25% stats for the event types, and the Easter Egg drops** (§1.10–1.12).

**The client data diff came back almost clean.** Achievements (34), starters (23), and the `tradable` flags on all 1,578 shared items are identical to the original's. Every shop price is identical too: the Credit Shop is stored in USD and converted ×100 (`shared/src/credits.ts:19`). The only real data differences are the held flags (§2.12), the Binding Band (§2.13) and the Paleozoic Tracker recipe (§1.18). Everything else is berries or Enhanced feathers, which are already decided.

---

## 1. Missing systems / features

Each item is one line, with the suggested action at the end.

1. **Shiny gate.** The original says "You cannot encounter Shiny Pokémon until you have the Power Ticket (beat Kanto e4)" (GG1 ~2284). Ours rolls shinies from the start: `server/src/wildroll.ts:26-38`, and nothing in code mentions a Power Ticket. **Owner decides.**
2. **Elite gate.** The original: "After the Kanto Elite Four has been defeated, all pokemon will have a chance to spawn as an Elite" (GG1 ~3996). Ours has no E4 check (`server/src/wildroll.ts:38`). **Owner decides.**
3. **Moves blocked on no-run maps.** The original blocks Circle Throw, Destiny Bond, Dragon Tail, Roar, Teleport and Whirlwind (GG1 ~4779-4785). Ours blocks only Teleport (`server/src/server-battle.ts:595-601`). **Match original.**
4. **Innards Out is disabled for wild Pokémon** in the original (GG1 ~2313). Ours disables only Sturdy (`server/src/server-battle.ts:1122`). **Match original.**
5. **Box pity counters.** The original gives a rare prize every 30 Mystery Boxes, 20 TM Boxes and 10 Evo Boxes (GG1 ~5752-5755). Ours has no counter anywhere (`server/src/boxes.ts`). **Match original.**
6. **TM Box 1% jackpot** (a "TM Bundle", GG1 ~5769). Ours always gives one TM (`server/src/boxes.ts:110-113`). **Match original.**
7. **Evolution Stone Box 1% jackpot** (a random tradable Mega Stone, GG1 ~5784). Ours gives a stone only (`server/src/boxes.ts:108-109`). **Match original.**
8. **Sinnoh Underground.** The original needs Mining Lv50 to enter, and wild stats there are +40% (GG1 ~6523). Ours checks only the Sinnoh E4 (`client/src/transit.ts:78-79`) and has no stat buff. **Match original.**
9. **Event-season EXP ×1.5** (GG2 ~4119). Our `expMult` has no season term (`server/src/battlegrants.ts:111-123`). **Owner decides.**
10. **Event-type +25% stats in wild battles.** Easter boosts Bug/Grass/Normal/Psychic, Summer Ground/Fire/Steel/Water, Halloween Dark/Dragon/Flying/Ghost (GG2 ~4181). Ours has none of this (`server/src/server-battle.ts`). **Owner decides.**
11. **Easter Eggs drop at 1/35 from any wild once you have 8 badges** (GG2 ~4163). In ours, Easter Egg exists only as a box type (`shared/src/boxes.ts:49`) and nothing drops it. **Match original before the next Easter.**
12. **"x2" events** (double shiny and legendary rates, GG1 ~285-307). Ours has only stubs: `// TODO: x2 event ×2.` at `client/src/state.ts:572` and `:583`. **Owner decides.**
13. **Elite wilds give more EXP and money** (GG1 ~4000; no figure given). Ours gives no Elite bonus to EXP or money; only mining/fishing XP gets one (`server/src/rooms/WorldRoom.ts:2487`). **Owner decides** (it would need an invented figure).
14. **AFK kick after 45 minutes** (GG1 ~2257). No idle kick found in server or client. **Owner decides.**
15. **Pop-up warning on a Legendary, Shiny or Extremely Rare encounter** (GG1 ~2287). Unverified: no match found in `client/src`. **Check, then match.**
16. **Coin Pouch (₽3,000,000) as a possible 1st-place tournament item** (GG1 ~6103). Ours has no "Coin Pouch" anywhere; `TOUR_FIRST_ITEMS` is at `shared/src/tournament.ts:85-91`. **Match original.**
17. **Flash gift needs 10 species caught** (faq_32 ~77, and the NPC's own dialogue). Ours does no dex check (`shared/src/gifts.ts:10`, npcOaksAidHM05). **Match original.**
18. **Paleozoic Tracker.** The original's recipe is 1 of several Mega Stones + 100 each of 8 fossil shards (`TextAsset/recipes`; GG1 ~836), and Genesect needs the Tracker in the bag (GG1 ~6039). Ours has the item but no recipe, and Genesect needs the E4 instead (`shared/src/legendaries.ts:87`). Mossy Cave and Ancient Cave are in closed regions. **Match original when Johto/Hoenn open.**
19. **Cameruptite drop in Stark Crater during the Summer event** (mega_stones_58026 ~86). Ours has only the three Stark Mountain maps (`server/src/drops.ts:134`). **Match original.**
20. **TAB / ALT hotkeys that fill in the last PM partner** (faq_32 ~64-65). Ours has `/r` instead (`client/src/commands.ts:351`) and no such keys (`client/src/scenes/WorldScene.ts:467-476`). **Keep ours (minor).**

Also unverified: the named trainers "Gen I Pokemaster" (Jubilife Trainer School) and "Unova Master" (Celestial Tower Roof) from walkthrough_58847 ~864/~1169. They exist in the map data with no custom handler and probably get a generic team.

## 2. Different numbers

Format: what — original (source) — ours (file:line) — action.

1. **Wild legendary level** — 85 (GG1 ~5945, ~4890) — 60, with Mew and the Kanto birds at 50 (`client/src/pokedata.ts:297-301`) — **owner decides**.
2. **Altering Cave wild level** — fixed 80, legends 85 (GG1 ~4890) — scaled to the party (`client/src/scenes/WorldScene.ts:2667`) — **owner decides**.
3. **Item Bomb recipients** — the user + 9 random players; Enhanced: the user + 49 (GG1 ~7651-7652) — 5 / 25 others, the user gets no items (`server/src/rooms/WorldRoom.ts:1196, 1202-1207`) — **match original**.
4. **Altering Cave money** — wilds there pay nothing (GG1 ~4896) — ours pays the normal prize (`server/src/rooms/WorldRoom.ts:2588-2589`) — **match original**.
5. **Starters from Oak** — "cannot be shiny" (GG1 ~2270) — 1/1024 (`server/src/starter.ts:18`) — **match original**.
6. **Fleeing** — only Legendaries can't be fled (GG1 ~2286) — ours also bars Shinies and Extremely Rares (`server/src/server-battle.ts:837-838`). The Extremely Rare rule is backed by part 3 and the grinding guide; nothing backs the Shiny rule — **drop the Shiny rule**.
7. **Faraway Island level** — 85-100 (GG1 ~5303) — [40,50] (`shared/src/trainers.ts:213`), Island 9 [30,30] (`:200`) — **owner decides**.
8. **Mossy Cave level** — 80-90 (GG1 ~5546) — Johto default [50,66] (`shared/src/trainers.ts:157`, unverified that this is the path taken) — **match when Johto opens**.
9. **Event-map wild level** — (party average ÷ 1.2) + 1, capped at 84 (GG2 ~4166) — party average ±3, up to 100 (`client/src/eventmaps.ts:178-196`) — **match original**.
10. **Event gym level** — "parties max − 1" (GG2 ~4125) — party average + bump (`client/src/eventmaps.ts:205-207`) — **match original**.
11. **Out-of-battle abilities** — the original: abilities not on its list do nothing outside battle (GG1 ~605). Ours adds encounter effects for Swarm, Keen Eye, Intimidate, Sand Veil, Snow Cloak and Tangled Feet (`client/src/abilities.ts:42-43`), type-lure abilities (`:51-58`), and Pickup at 10% (`server/src/wildroll.ts:21-22, 61-66`) — **owner decides**.
12. **Held flags** — the original's `items` file marks King's Rock, Razor Claw, Razor Fang, Metal Coat, Deep Sea Scale and Deep Sea Tooth as holdable. Ours sets `held:false` (`client/public/data/items.json`), so they work only as use-to-evolve items. Soul Shard goes the other way: not holdable in the original, `held:true` in ours — **match original** (they are battle items; PvP already bans King's Rock and Razor Fang).
13. **Clan Wars shop Binding Band** — sold for 20 tokens (`TextAsset/shops`) — removed, and a test asserts it stays removed (`server/src/dex.test.ts:102`) — **owner confirm** (looks deliberate).
14. **Starter Pokemon Box pool** — includes Rowlet, Litten and Popplio (GG1 ~7820) — ours stops at Froakie (`shared/src/boxes.ts:19-20`) — **match original**.
15. **Monotype** — the original also unbans Dugtrio (pvp_formats_57554 ~791, changelog ~1018), i.e. Arena Trap is allowed — ours keeps the ban (`server/src/clauses.ts:60-61`) — **match original**.
16. **Mega Stone roll order** — Gold Rush > Swarm > map drop, one stone at most, next one rolled only if the first fails (mega_stones_58026 ~21) — ours rolls each rule independently, so two can drop at once (`server/src/drops.ts:249-253, 338-367`) — **match original**.
17. **Elite Tokens from Elites** — a 20% chance of one (GG1 ~4020) — always 1-10 by rarity (`server/src/wildroll.ts:14, 59`) — **owner decides** (may already count as "generous drops").

Added in ours, protected by tests (**keep ours**, listed only for completeness): Ultra Ball, Potion and Hyper Potion at Celadon F2 (`server/src/dex.test.ts:101`); Lucky Egg as a seasonal Credit Shop item (`server/src/playbuy.ts:18`); the "100 Credit Voucher" item (`shared/src/credits.ts:24`).

## 3. Unsourced choices (invented where no source gives a figure)

One line each with the location. Default action: **keep ours** unless a source turns up.

1. **Wild EXP formula:** base × level ÷ 7, ×1.5 for trainers — `shared/src/exp.ts:49`.
2. **Wild tier rates** ("tuned softer than the original") — `client/src/pokedata.ts:272-275` (known and deliberate).
3. **Wild levels by evolution stage** ("placeholders… pending the rarity/level pass") — `client/src/pokedata.ts:204`.
4. **Route-trainer teams** generated from a species pool by sprite class, "a bit harder than FireRed" — `shared/src/trainers.ts:1-7`.
5. **Mining (TUNE):** swing counts, Gold Rush chance 0.6, Common/Uncommon rock encounter odds, item odds 6% — `shared/src/mining.ts:57, 111-113, 155, 196-197`.
6. **Mining:** +30 s respawn after an encounter, and Elite ×2 skill XP — `shared/src/mining.ts:92-96`. Gold rock and fossil shard odds — `:203`.
7. **Fishing XP per catch** (tier multipliers, AFK rod half) — `shared/src/fishing.ts:64-70`.
8. **Full Moon / New Moon fish and surf tables** copied from Routes 225/229 as a stand-in — `shared/src/fishing.ts:106-107`.
9. **Evolution stone and TM drop rates** ("no official number") — `server/src/drops.ts:14-15`.
10. **Exp Share drop 1/300** from any wild; IV Reset drop 1/8000, 1/4000 in the Altering Cave — `server/src/drops.ts:51-53`.
11. **Raikou → Cat Mount 5%** ("ASSIGNED") — `server/src/drops.ts:319`.
12. **Elite drop:** 1-5 special balls, Rare Candy or a vitamin — `server/src/wildroll.ts:76-78`.
13. **Elite catch ×0.5** and status catch multipliers 2.5 / 1.5 — `server/src/server-battle.ts:1125, 736`.
14. **Lure Ball ×3** — `server/src/balls.ts:3`.
15. **Fish-drop shard rate 10% per win;** seasonal coin rate — `server/src/wilddrops.ts:18-20`.
16. **LLE scaled to our 1/10,000 legendary rate** (10k / 20k / 15k), and the logistic curve — `shared/src/lle.ts:14-24`.
17. **Encounter-up abilities halve wild money** — `shared/src/zones.ts:52-57`.
18. **Treasure chests:** reward weights and amounts, 2-hour lifetime — `shared/src/chests.ts:10-12, 68`.
19. **Box contents:** which prizes are rare, and the amounts (Trick or Treat Bag, Water Balloon) — `shared/src/boxes.ts:50, 65`.
20. **Battle Queue:** Elo 1000 / K 32, tier floors, placements, turn timer, the "no two of one held item" rule, a pair cap — `shared/src/pvp.ts:13-24`. Casual `/battle` is exempt from all clauses although the source says the global clauses apply to "all formats" — `server/src/clauses.ts:24` (**owner decides**).
21. **Tournaments:** sign-up from the queue window; a team need not be six; draws go to the side with more HP — `shared/src/tournament.ts:19-21`. The comment at `:14-16` is stale: it says tiers follow Gen 7, but `clauses.ts` now uses the original's lists. **Fix the comment.**
22. **Clan Wars:** pairing, at most 3 meetings per pair, tie-breaks, the grace window — `shared/src/clanwar.ts:15-21`. Clans: the 7-day rule also applies to General, the bank holds money only, a disbanded bank goes to the leader — `shared/src/clans.ts:16-18`.
23. **Market:** 5% fee, 30 listings, no expiry — `server/src/marketnet.ts:16-17`. **Credit packs** — `shared/src/credits.ts:14, 21`. **Casino reel weights** — `server/src/slots.ts:43-45`.
24. **Prices with no source:** ferry fares for regions (₽3k-15k) and islands other than Faraway (₽50k) — `client/src/ferry.ts:43-46`. Clan War shop "Ancient Key (Loop Half)" 700 tokens (`client/public/data/shops.json`; the grinding guide confirms the item but gives no price). Trainer-clause items are applied to the player's side only — `server/src/trainerclauses.ts:14`.

Stale comment, minor: `shared/src/gyms.ts:94` says Mossdeep needs "either" twin; the code needs both.

## 4. Unresolved source conflicts

1. **Mega Stone and prize-shop prices: client data vs the forum.** Ours equals the original client's `shops` file; the forum guide and the mega_stones topic disagree on these:
   - Cameruptite: forum 600, ours/client 400 CW tokens.
   - Latiasite, Latiosite, Lopunnite: forum 1,500, ours/client 1,000 CW tokens.
   - Galladite, Lucarionite, Sablenite: forum 100,000, ours/client 75,000 casino tokens.
   - Kangaskhanite: forum 2,000, ours/client 1,500 PvP tokens.
   - Greninja-Bond: forum 250k, ours/client 150k casino tokens.
   - Mystery Box: forum 80 credits, client 90 credits.

   Sources: GG1 ~7886-7907, ~2239, ~5760 and `TextAsset/shops`. **DECIDED 2026-12-08: keep ours** (the client file's prices).
2. **Shiny Lure PP:** GG1 ~997 and ~7800 say 1,050; part 4 ~9699 says 1,400. Ours uses 1,400 (`server/src/rooms/WorldRoom.ts:351`). **DECIDED 2026-12-08: keep ours** (1,400).
3. **Altering Cave legendaries:**
   - GG1 ~4906 gives fishing Articuno/Suicune/Mesprit/Uxie and surfing Zapdos/Raikou/Latias/Latios. Ours matches this (`shared/src/altering.ts:70-71`).
   - GG1 ~5977 lists Moltres, Articuno, Zapdos, Raikou, Entei, Suicune, the three Regis and Shaymin.
   - The grinding guide (~162) says a 10% chance of "the Birds, Dogs, Regis and Shaymin".

   **Owner decides.**
4. **Regigigas location:** GG1 ~4816 and ~6020 say the Ancient Cave at 1/125k. The grinding guide says the Ancient Dungeon, and ours follows it (`shared/src/legendaries.ts:146`). **Owner decides.**
5. **Base legendary rate:** GG1 ~1549 and ~5945 say 1/95k; part 3 ~8200 says 1/125k. This only matters for LLE scaling. **Keep ours.**
6. **Player Speed on generation maps:** the grinding guide (~25, July 2024 patch) says Speed stopped being boosted. The uber guide (Feb 2026) implies it is doubled. Ours doubles it (`shared/src/pillar.ts:33`). **DECIDED 2026-12-08: keep ours** (doubled).
7. **Greed Charm / Drop Rate Blessing:** the grinding guide ~105 says "+100% drop rate"; mega_stones ~19 says +20% for Mega Stones. Ours applies ×2 in general and ×1.2 on Mega Stones (`server/src/wilddrops.ts:68, 84`). Looks reconciled; **confirm**.
8. **Chest location "Giant Chasm"** (doc_chest_locations ~269) vs our "Giant Chasm Entrance" (`shared/src/chests.ts:60`). Both maps exist; which one the doc means is unverified.
9. **Altering Cave fee:** the walkthrough (~666) says "400k per entry"; ours charges ₽400,000 for a 24-hour pass (`client/src/alteringcave.ts:34-35`). The wording is ambiguous. **DECIDED 2026-12-08: keep ours** (a 24-hour pass).

## 5. Appendix: already decided (not re-reported)

- Easier encounter rates, shiny 1/1024, Elite 1/50, more generous drops.
- No Elite stat boost.
- Berries removed: Tower-shop berries, the Shiny Merchant Oran Berry, the Berry Juice/Lum/Sitrus recipes, and Miracle Berry in the Ability Capsule recipe.
- Enhanced feathers merged into plain feathers: 3 recipes gone, Legendary Map and Silver Feather use plain feathers.
- Johto and Hoenn closed to players.
- Old Pickaxe and Old Rod are free.
- Mining/fishing XP curve halved.
- Happiness and the Battle Tower restored to the original.
- Altar pays 1 PP per ₽100 (original ₽400).
- Clan upgrades start at 20 members, 500k/1M/1.5M.
- Clan creation costs ₽100,000.
- Tournaments run with 2 entrants and need no Lunar Ticket.
- Clan Wars have no arena map.
- Doubles and triples are built but closed.
- Quests are open.
- Regis from mining at 1/20,000.
- Water Temple stand-in drops for Hoenn-only items.
- Synchronize and Intimidate conflicts resolved via the grinding guide.
- Uber-legendary maps use the 600-dex gates and crafted keys.
- Mew needs the Kanto E4 while Johto is closed (`client/src/ferry.ts:104-107`).
- Shiny Orbs are paid on beating or catching a shiny rather than on release (an owner decision per `server/src/wildroll.ts:15-20`).
- Hunter Charm and Growth Charm follow the grinding guide.
- Battle Tower tokens ×4.
