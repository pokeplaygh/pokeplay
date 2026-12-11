// Server-authoritative PC storage — STAGE 3d.
//
// Mirrors the client's state.ts withdraw/deposit + addToParty overflow. These
// operations only MOVE existing Pokémon between the party and the box — they never
// create or duplicate one — so the server's job at the flip is to enforce the party
// cap (6), the "can't store your last Pokémon" rule, and valid indices, then move
// the exact object across. ADDITIVE: pure mutations on server-owned arrays, unit-
// tested now; intent wiring lands at the flip (party + storage become server-owned).
import type { SrvMon } from "./progression.js";

export const PARTY_MAX = 6;

export interface BoxResult {
  ok: boolean;
  message: string;
  to?: "party" | "box"; // where the moved Pokémon ended up (for addMonToParty)
}

/** Deposit a party Pokémon into PC storage. You can't store your last party member
 *  (state.ts deposit). Mutates `party` + `storage` in place. */
export function depositToBox(party: SrvMon[], storage: SrvMon[], partyIndex: number): BoxResult {
  if (party.length <= 1) return { ok: false, message: "You can't deposit your last Pokémon!" };
  if (!Number.isInteger(partyIndex) || partyIndex < 0 || partyIndex >= party.length)
    return { ok: false, message: "There's no Pokémon in that slot." };
  const [p] = party.splice(partyIndex, 1);
  storage.push(p);
  return { ok: true, message: `${p.name} was sent to the PC.`, to: "box" };
}

/** Withdraw a stored Pokémon into the party (needs room). Mirrors state.ts withdraw. */
export function withdrawFromBox(party: SrvMon[], storage: SrvMon[], storageIndex: number): BoxResult {
  if (party.length >= PARTY_MAX) return { ok: false, message: "Your party is full." };
  if (!Number.isInteger(storageIndex) || storageIndex < 0 || storageIndex >= storage.length)
    return { ok: false, message: "There's no Pokémon in that box slot." };
  const [p] = storage.splice(storageIndex, 1);
  party.push(p);
  return { ok: true, message: `${p.name} was added to your team!`, to: "party" };
}

/** Place a newly caught/received Pokémon: into the party if there's room, else the
 *  box (the catch-with-a-full-party overflow in state.ts addToParty). Mutates arrays. */
export function addMonToParty(party: SrvMon[], storage: SrvMon[], mon: SrvMon): BoxResult {
  if (party.length < PARTY_MAX) { party.push(mon); return { ok: true, message: `${mon.name} joined your team!`, to: "party" }; }
  storage.push(mon);
  return { ok: true, message: `${mon.name} was sent to the PC (party full).`, to: "box" };
}

/** Swap a party Pokémon with a box Pokémon (both slots occupied) — the box UI's
 *  drag party↔box. Keeps the party size unchanged, so no cap/last-mon checks needed. */
export function swapPartyBox(party: SrvMon[], storage: SrvMon[], partyIndex: number, storageIndex: number): BoxResult {
  if (!Number.isInteger(partyIndex) || partyIndex < 0 || partyIndex >= party.length)
    return { ok: false, message: "There's no Pokémon in that party slot." };
  if (!Number.isInteger(storageIndex) || storageIndex < 0 || storageIndex >= storage.length)
    return { ok: false, message: "There's no Pokémon in that box slot." };
  const p = party[partyIndex];
  party[partyIndex] = storage[storageIndex];
  storage[storageIndex] = p;
  return { ok: true, message: `${p.name} ⇄ ${party[partyIndex].name}.` };
}
