// Server-authoritative battle grants — STAGE 3f (battle rework).
//
// The server already RUNS the battle, so it owns the rewards too. This applies a
// finished battle's outcome onto the server's own party copy: carry over each mon's
// HP / status / PP, then on a win grant EVs + EXP (level-ups + level-up move learning)
// to the active mon, and on a catch add the server-built Pokémon. Mirrors the client's
// battle-ui onWin/onCaught so the two agree (the shadow diff watches for drift; at the
// cutover this becomes the only path and the client mirrors it).
//
// Keyed by `pid` (original party index) — the client party and the server party are in
// the same order at battle start, so index mapping is stable for the battle's duration.
import { type SrvMon, grantExp, gainEvs, recalcMaxHp, srvMoveSlot, xpFromBattle, type EvStat } from "./progression.js";
import type { Inventory } from "./inventory.js";
import { addMonToParty } from "./box.js";
import { SEASON_EXP_MULT, ELITE_EXP_MULT } from "@pn/shared";

export interface BattleOutcome {
  result: "win" | "lose" | "run" | "caught";
  partyState: { pid: number; hp: number; status: string; pp: number[]; fainted?: boolean; sashUsed?: boolean }[];
  activePid?: number;                          // EXP recipient on a win
  xp?: number;                                 // BASE EXP (sum over the foe team, pre-multiplier)
  /** Each foe knocked out, and the party slots that faced it and were still standing when it fell
   *  (ServerBattle.foeCredits). With this the EXP is worked out per foe and per Pokémon; without
   *  it (older callers, tests) everything goes the old way, off `xp` and `activePid`. */
  foes?: { species: string; level: number; by: number[] }[];
  evYields?: { stat: EvStat; amount: number }[]; // per defeated foe (wild wins only)
  isTrainer?: boolean;
  boss?: boolean;        // Gym Leader / Elite Four / Champion — a win raises party friendship
  foeTopLevel?: number;  // highest foe level — a KO by something 30+ levels up hurts friendship more
  caught?: SrvMon | null;                      // server-built caught Pokémon (catch only)
  // EXP ×multiplier inputs (mirror the client's expBoost() × swarm in battle-ui onWin) so
  // the server grant matches the client with boosts active — else these bonuses would be
  // lost at the cutover. Held-item factors (Hunter Charm / Shiny Egg lead, Growth Charm /
  // Exp Share / Effort Brace recipients) are read straight off the server-owned party.
  worldStacks?: number;                        // active World Blessing stacks (+5% EXP each, ≤20)
  altarExp?: boolean;                          // the Altar of Experience is running (×2 EXP, everyone)
  perfectHook?: boolean;                       // hooked in the green zone: x1.5 EXP from this Pokemon
  swarm?: boolean;                             // wild win on a Swarm map (+25% EXP)
  gm?: boolean;                                // Gold Membership (+50% EXP)
  event?: boolean;                             // a seasonal event is running (x1.5 EXP, the original's rule)
  elite?: boolean;                             // the wild was an Elite (ELITE_EXP_MULT)
  adminXp?: number;                            // admin /xp: each wild foe pays exactly this, no boosts (WorldRoom dev:xp)
}

/** The conditions that outlast a battle. Anything else a battle reports is not stored. */
export const KEPT_STATUS = new Set(["brn", "psn", "tox", "par", "slp", "frz"]);

export interface GrantResult { messages: string[]; shares: ExpShare[]; sashUsed: number[] }
/** The Focus Sash that "gets consumed after use" (the original's guide). The Permanent one is not. */
export const SASH = "Focus Sash";
/** EXP one party slot earned from a battle, boosts and all. What the client is told to show. */
export interface ExpShare { pid: number; xp: number }

/** Apply a battle outcome to `inv` (party + storage). Mutates in place. */
export function applyBattleGrants(inv: Inventory, o: BattleOutcome): GrantResult {
  const messages: string[] = [];
  const shares: ExpShare[] = [];
  const sashUsed: number[] = [];

  // 1. Carry over HP and STATUS onto each party Pokémon (by original index). A burn, poison,
  // paralysis, sleep or freeze stays after the battle until a Pokémon Center or a Full Restore
  // cures it (the owner, 2026-12-31; until then every battle ended with the status healed). A
  // fainted Pokémon has none. PP fully RESTORES (matches the client's end()): it only matters
  // within a single fight.
  for (const s of o.partyState) {
    const mon = inv.party[s.pid];
    if (!mon) continue;
    mon.hp = Math.max(0, Math.min(s.hp, mon.maxHp));
    mon.status = mon.hp > 0 && KEPT_STATUS.has(s.status) ? s.status : "";
    for (const mv of mon.moves) mv.pp = mv.maxPp;
    if (s.sashUsed && mon.heldItem === SASH) { mon.heldItem = undefined; sashUsed.push(s.pid); }
    // Happiness does not move here: in the original only walking, level-ups and vitamins change
    // it (shared/src/happiness.ts). A knockout costs nothing and a Gym Leader win pays nothing.
  }

  // 2. On a win, grant EVs + EXP (mirrors battle-ui onWin). EVs go to the ACTIVE mon; EXP
  // is scaled by the boost chain then SPLIT among recipients (Growth Charm redirect + Exp/
  // Ever Share holders, minus Effort Brace holders who get 0 EXP).
  if (o.result === "win" && o.activePid != null) {
    const active = inv.party[o.activePid];
    if (active) {
      // EVs — active mon only; a held Macho Brace OR Gold Effort Brace doubles the gain.
      if (!o.isTrainer && o.evYields?.length) {
        const macho = /^(Macho Brace|Gold Effort Brace)/.test(active.heldItem ?? "") ? 2 : 1;
        for (const y of o.evYields) gainEvs(active, y.stat, y.amount * macho);
        recalcMaxHp(active); // HP EVs can raise maxHp
      }
      // EXP: who gets how much (expShares), then the level-ups.
      for (const sh of expShares(inv.party, o)) {
        const r = inv.party[sh.pid];
        if (!r) continue;
        shares.push(sh);
        const { messages: levelMsgs, learns } = grantExp(r, sh.xp);
        messages.push(...levelMsgs);
        // Auto-learn level-up moves into a free slot. A full moveset needs the player's
        // "forget which?" choice (client-side) — left for the client/cutover.
        for (const id of learns) {
          if (r.moves.length < 4 && !r.moves.some((mv) => mv.id === id)) {
            r.moves.push(srvMoveSlot(id));
            messages.push(`${r.name} learned a new move!`);
          }
        }
      }
    }
  }

  // 3. On a catch, add the server-built Pokémon (party, or box if the party is full).
  if (o.result === "caught" && o.caught) {
    addMonToParty(inv.party, inv.storage, o.caught);
    messages.push(`${o.caught.name} was added to your team!`);
  }

  return { messages, shares, sashUsed };
}

/** The boosts on a battle's EXP: World Blessing, the Altar, a Swarm map, Gold Membership and the
 *  lead's held item. Server twin of the client's expBoost() × swarm. */
/** "The Growth Charm gives +50% exp and -100% money" (the grinding guide), on top of its own text. */
export const GROWTH_CHARM_EXP = 1.5;
export function expMult(party: SrvMon[], o: BattleOutcome): number {
  const lead = party[0];
  let mult = 1 + 0.05 * Math.max(0, Math.min(20, o.worldStacks ?? 0)); // World Blessing
  if (o.altarExp) mult *= 2;                                            // Altar of Experience ×2
  if (o.perfectHook) mult *= 1.5;                                       // "perfect hooking gives 1.5x regular and fishing exp"
  if (o.swarm) mult *= 1.25;                                            // Swarm map +25%
  if (o.gm) mult *= 1.5;                                                // Gold Membership +50%
  if (o.event) mult *= SEASON_EXP_MULT;                                 // "During events exp is boosted to 1.5x"
  if (o.elite && !o.isTrainer) mult *= ELITE_EXP_MULT;                  // an Elite "will give more experience"
  if (lead && lead.hp > 0) {                                           // LEAD's held item
    if (lead.heldItem === "Hunter Charm") mult *= 0; // "-100% exp and money" (the grinding guide)
    else if (lead.heldItem === "Shiny Egg" || lead.heldItem === "Lucky Egg") mult *= 1.25; // "Lucky Egg Increases exp by 25% when held by lead Pokemon"
  }
  return mult;
}

/** Who earns EXP from a won battle, and how much. Party HP must already be the battle's final HP.
 *
 *  Each foe pays separately, to the Pokémon that FACED it and were still standing when it fell,
 *  split equally between them: lead with one Pokémon, switch, and finish with another, and both
 *  are paid. On top of that, the held items, by the ORIGINAL game's rules (its item texts survive
 *  in the community database):
 *   · Exp Share / Ever Share: "The holder receives 50% of experience gains. If multiple team
 *     members are holding Exp Share, the experience is split evenly." So the holders share half
 *     of every foe between them and the fighters share the other half; a holder that also fought
 *     gets both. With nobody able to take the fighters' half (all down), it is simply not paid.
 *   · Growth Charm: "The holder receives 100% of experience gains", the lowest team slot if
 *     several hold one. It takes everything; fighters and Exp Share holders get nothing.
 *   · Effort Brace / Gold Effort Brace: "Holder will not gain exp", and takes no share.
 *   · a Pokémon that is down gets nothing from a foe that fell after it did.
 *  Without `o.foes` this falls back to the old rule: the fighters are just the Pokémon out at the end. */
export function expShares(party: SrvMon[], o: BattleOutcome): ExpShare[] {
  if (o.result !== "win") return [];
  const held = (m: SrvMon) => m.heldItem ?? "";
  const noExp = (m: SrvMon) => /^(Effort Brace|Gold Effort Brace)/.test(held(m));
  const sharer = (m: SrvMon) => /^(Exp Share|Ever Share)/.test(held(m));
  const mult = expMult(party, o);
  if (mult <= 0) return [];
  const ghIdx = party.findIndex((m) => m && held(m) === "Growth Charm" && m.hp > 0);
  const earned = new Map<number, number>();
  const pay = (pids: number[], amount: number) => {
    const set = [...new Set(pids)].filter((pid) => party[pid] && !noExp(party[pid]));
    for (const pid of set) earned.set(pid, (earned.get(pid) ?? 0) + amount / set.length);
  };
  const sharers = party.map((m, pid) => (m && m.hp > 0 && sharer(m) && !noExp(m) ? pid : -1)).filter((pid) => pid >= 0);
  const split = (fighters: number[], amount: number) => {
    if (ghIdx >= 0) return pay([ghIdx], amount * GROWTH_CHARM_EXP); // all of it, and half as much again
    if (!sharers.length) return pay(fighters, amount);
    pay(sharers, amount / 2);
    pay(fighters, amount / 2);
  };

  if (o.foes) {
    const fixed = !o.isTrainer && typeof o.adminXp === "number" && o.adminXp >= 0 ? o.adminXp : null;
    for (const f of o.foes) split(f.by, fixed ?? xpFromBattle(f.species, f.level, 0, !!o.isTrainer) * mult);
  } else if (o.activePid != null && o.xp && o.xp > 0) {
    split([o.activePid], o.xp * mult);
  }
  return [...earned.entries()].sort((a, b) => a[0] - b[0]).map(([pid, xp]) => ({ pid, xp: Math.max(1, Math.round(xp)) }));
}
