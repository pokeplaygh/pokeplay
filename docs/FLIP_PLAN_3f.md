# Stage 3f — THE FLIP: cutover plan (DRAFT for sign-off)

Make the SERVER the single source of truth for **party / bag / storage / itemBox**
(money is already server-owned). After the flip a tampered client save can no longer
set them; the client sends intents, the server validates via the 3a–3e engines and
pushes authoritative state, the client mirrors it. **Not additive — changes live
behaviour and touches the most sensitive player data, so nothing ships without
sign-off + a verified backup + a rollback.**

Engines already built + unit-tested (183 assertions): `progression.ts` (3a/3b),
`items.ts`+`gamedata.ts` (3c), `box.ts`+`crafting.ts` (3d), `inventory.ts`+`trade.ts`+`market.ts` (3e).

---

## 0. Prerequisite — stable Pokémon id (`uid`)

Intents reference a specific Pokémon over the network, but `OwnedPokemon`/`SrvMon`
have no stable id (3e used object identity, which doesn't survive serialization).

- Add `uid: string` to `OwnedPokemon` (client) + `SrvMon` (server).
- Assign on creation: `buildCaughtMon`, starter grant, any new mon.
- **Migration:** stamp a `uid` onto every existing party/storage/itemBox mon on first
  server load if missing (deterministic counter per wallet, e.g. `${wallet}-${n}` — do
  NOT use `Math.random`/`Date.now` in a way that breaks determinism; a per-blob counter
  is fine). One-time, idempotent.
- Trade/market then key off `uid` instead of object identity at the network edge
  (the engines still resolve `uid → SrvMon` then use identity internally).

---

## 1. End-state architecture

- **Authoritative store:** `party`, `bag`, `storage`, `itemBox` live in the per-wallet
  save blob (saves.db, same as `money`), mutated ONLY by server intent handlers.
- **`save` handler:** strips `party`/`bag`/`storage`/`itemBox` (like `money`) — a forged
  blob can't set them. Client still saves the non-cluster fields (seen/caught, badges,
  lastPos/lastHeal, HM flags, appearance, expTotal/expWeek, trainerId, mount) which stay
  client-trusted for now (out of this cluster's scope).
- **`load` handler:** unchanged — returns the full blob incl. server-owned fields; the
  client applies them as the initial mirror.
- **Client:** read-only mirror of the 4 fields; every mutation becomes an intent; server
  pushes the new state; client re-renders. No local writes to these 4 fields except
  applying a server push.

---

## 2. Intent protocol (new `WorldRoom` messages)

Each: server validates → mutates the stored blob → `updateSave` (merge-safe) → pushes
authoritative state. Reuse the existing `intent` channel or add `party:do`.

| Intent | Payload | Engine (already built) |
|---|---|---|
| `item:use` | `{uid, item}` | `applyItemToMon` (3c) — heal/revive/candy/vitamin/EVreset/status/PP/evo |
| `item:give-held` | `{uid, item}` | `giveHeldItemSrv` |
| `item:take-held` | `{uid}` | `takeHeldItemSrv` |
| `item:teach` | `{uid, item, forgetSlot?}` | `teachTMSrv` |
| `box:deposit` | `{partyIndex}` | `depositToBox` (3d) |
| `box:withdraw` | `{boxIndex}` | `withdrawFromBox` |
| `box:swap` | `{partyIndex, boxIndex}` | `swapPartyBox` |
| `craft` | `{ingredientNames[]}` | `craft` (3d) |
| `itembox:receive` | `{tab}` | claim queue → party/bag (uses `addMonToParty`) |
| `trade:*` | open/offer-item/offer-mon/confirm/cancel | `TradeSession` (3e) |
| `market:*` | list/buy/cancel/browse | `Market` (3e) |
| (battle grants) | — | applied at battle end, see §4 |

Server push after a mutation: `sync {party, bag, storage, itemBox}` (full snapshot;
simplest + safest; optimize to deltas later if payload size matters — note the 8 MB
WS maxPayload from the durability memory already covers a full party+box blob).

---

## 3. Client mirror (the biggest client rework)

Today these helpers mutate `player.*` locally then `scheduleSave`. Post-flip each
becomes **send-intent + apply server push**:

- `state.ts`: `addToParty`, `useItem`, `addItem`, `withdraw`, `deposit`, `buyItem`(bag
  part), `gainEvs`/`recalcMaxHp` (via grants), held-item set/swap.
- `ui.ts`: `applyTeamItem`, `giveHeldItem`, `teachTM`, `doCraft`, `receiveItemBox`, PC
  `doWithdraw`/deposit, evolution apply.
- `battle-ui.ts`: `onCaught`, `onWin` (stop applying locally — mirror the server result).
- `evolution.ts`: `applyEvolution` (server-driven; client plays the animation, server
  owns the species change).

**Decision needed (see §8): optimistic-then-reconcile vs wait-for-server.** Battles
mutate rapidly; recommend the server stays authoritative and the client applies the
post-action `sync` (it already waits on `battle:update` round-trips today, so the
latency model is unchanged for battles).

---

## 4. Battle integration (the largest single change)

Battles already run server-side, but the party is currently client-supplied and grants
applied client-side. Post-flip:

- `battle:start`: server uses the STORED party (ignore/validate the client's copy).
- During battle: track HP/PP/status on the server (the sim already does).
- `battle` end: server applies to the stored party — HP/PP/status carryover, **3b grants**
  (XP via `grantExp`, EV via `gainEvs`, level/move-learn), and **catch** via
  `buildCaughtMon` + `addMonToParty` — persists, then pushes `sync`.
- Move-learn that needs a "forget which move?" choice → a follow-up `item:teach`-style
  intent mid-flow, or auto-resolve server-side and let the client confirm.

This is where the 3b "flip-time reconciliation notes" land: Synchronize nature, Macho
Brace EV doubling, admin `/xp devXpOverride`, and sim-vs-dex learnset/stat parity.

---

## 5. Migration & durability (non-negotiable)

- **Data:** existing blobs ALREADY contain party/bag/storage/itemBox → they become the
  seed authoritative state. No data is moved; only ownership semantics change. Stamp
  `uid`s (idempotent).
- **Backups:** take a pre-flip snapshot of `/root/pokeplay-data` (the daily cron exists;
  add an explicit `saves.json.PREFLIP-*` + db copy before deploy).
- **Merge-never-drop:** server intent writes use `updateSave` (partial patch) which the
  durability contract already keeps merge-safe; verify the 4 fields are written whole
  (not partially) on each mutation.
- **Load-before-save:** unchanged (client still must not write before load).
- **Rollback:** revert the code (un-strip the 4 fields, disable intent handlers). Because
  the data was never relocated, the client resumes as the trusted writer with progress
  intact. Keep the pre-flip backup for 30 days regardless.

---

## 6. Recommended rollout — SHADOW first (mirrors the SQLite playbook)

The SQLite migration de-risked itself by running dual-store and proving **0 mismatches**
before trusting the new store. Do the same here:

- **3f-1 (shadow):** wire the intents + server-authoritative copy, but DON'T strip yet.
  Client keeps mutating + saving as today; on each save the server DIFFS its
  authoritative copy vs the client-sent party/bag/storage/itemBox and logs divergence.
  Deploy. Watch real players for N days until divergence ≈ 0 (any divergence = an engine
  parity bug to fix while the client is still the safety net).
- **3f-2 (cutover):** flip the strip + switch the client to mirror. Small, reversible
  diff once shadow is clean.
- **3f-3 (reconcile):** close the parity notes (nature/EV/xp/learnset), persist market
  listings, ship trade + market UI.

Trade-off: shadow doubles the client plumbing temporarily (send intents AND keep local
writes), but it's the only way to validate the engines against real behaviour before
betting player data on them. Big-bang is faster but bets the most sensitive data on
unit-tested-only parity.

---

## 7. Reconciliation backlog (carried from 3b/3c/3e)

1. Caught-mon nature: server random vs client `syncNature` (Synchronize) — server has
   the lead's ability/nature in `battle:start`, so parity is achievable.
2. `grant.evs` Macho Brace doubling (held items now server-owned → can apply).
3. Admin `/xp devXpOverride` not reflected server-side (admin self-affecting; decide).
4. sim (@pkmn) vs dex.json learnset/stat data — unify the party domain on one source.
5. Marketplace listings persistence (in-memory now → a table/blob; durability checklist).
6. Marketplace currency: server credits (now) vs on-chain SOL (like the hotel) — escrow/
   delivery logic is currency-agnostic, only the payment leg changes.

---

## 8. Decisions — LOCKED (2026-06-30)

- **Rollout: SHADOW-FIRST.** Wire intents + a server authoritative copy, log divergence
  vs the client save in prod until ≈0, then strip (§6).
- **Battle authority: FULL server-owned party** (§4) — closes the 3b parity notes.
- **Marketplace currency: SERVER CREDITS** (existing `money`); SOL payment leg is a
  later, escrow-preserving swap.
- **UI model:** per-domain — battles already wait on `battle:update` (keep); other
  domains optimistic-then-reconcile against the `sync` push.

## 9. Implementation order (shadow-first)

1. **uid foundation** (§0) — add `uid` to SrvMon/OwnedPokemon, stamp on build + a
   migration; server-side, additive, tested. ← STARTED
2. **Authoritative store layer** — a module that reads/writes the 4 fields from a
   wallet's blob and runs an intent through the 3a–3e engines + persists. Server-only,
   testable without the client.
3. **Client intent-send plumbing** — every local mutation ALSO sends its intent (client
   stays authoritative during shadow).
4. **Shadow diff + logging** — on each save, server diffs its authoritative copy vs the
   client-sent 4 fields, logs divergence (ignore `uid` ordering). Deploy. Watch.
5. **3f-2 cutover** — strip the 4 fields, switch client to mirror the `sync` push.
6. **3f-3 reconcile** — parity notes, market-listing persistence, trade/market UI.
