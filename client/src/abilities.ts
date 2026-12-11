// Ability descriptions (for the Summary) + the original game's OUTSIDE-battle
// ability effects. In-battle ability logic is handled by the Showdown sim on the
// server (every ability is implemented there) — here we just make sure each
// Pokémon battles with its real ability, and reproduce the overworld effects.
import { player, type OwnedPokemon } from "./state";
import { species } from "./pokedata";

interface AbilityText { name: string; shortDesc?: string; desc?: string }
let TEXT: Record<string, AbilityText> = {};
const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function loadAbilities() {
  try { TEXT = await fetch("/data/abilities.json", { cache: "no-cache" }).then((r) => r.json()); } catch { TEXT = {}; }
}

/** One-line description of an ability (for the summary tooltip). */
export function abilityDesc(name?: string): string {
  if (!name) return "";
  const t = TEXT[norm(name)];
  return t?.shortDesc || t?.desc || "";
}

/** The ability a Pokémon actually has: its stored ability, else its species'
 *  slot-0 default (so Pokémon caught before abilities existed still work). */
export function effectiveAbility(mon?: OwnedPokemon | null): string | undefined {
  if (!mon) return undefined;
  return mon.ability || (species(mon.species) as any)?.abilities?.["0"];
}

/** The lead party Pokémon's effective ability — drives all overworld effects.
 *  A FAINTED lead grants nothing (main-series behaviour). */
export function leadAbility(): string | undefined {
  const lead = player.party[0];
  if (!lead || lead.hp <= 0) return undefined;
  return effectiveAbility(lead);
}

// --- OUTSIDE-BATTLE EFFECTS (from the original) -----------------------

// The original's list of abilities that work outside battle (its guide): Illuminate, Arena Trap and No
// Guard make wild Pokémon "twice as likely to appear"; Stench, White Smoke and Quick Feet "only half as
// likely". Plus Compound Eyes, Synchronize, Run Away, Suction Cups and Sticky Hold, below and in battle
// and fishing. "If the ability is not listed here, it does not work out of battle currently!"
const RATE_UP = new Set(["Illuminate", "Arena Trap", "No Guard"]);
const RATE_DOWN = new Set(["Quick Feet", "Stench", "White Smoke"]);
export function encounterRateMult(): number {
  const a = leadAbility();
  if (a && RATE_UP.has(a)) return 2;
  if (a && RATE_DOWN.has(a)) return 0.5;
  return 1;
}

// No type "lure" abilities (Static, Magnet Pull, Flash Fire…): the original's list does not have them.
export function lureType(): string | undefined { return undefined; }

/** Synchronize: chance a caught/rolled Pokémon's nature matches the Synchronize Pokémon's — 26%
 *  normally, 63% for Legendaries. That Pokémon is the lead (not fainted), or any party member
 *  holding a Synchronize Stone. Twin of the server's sync.ts. Else undefined. */
export function syncNature(isLegendary = false): string | undefined {
  const can = (m: typeof player.party[number] | undefined) => !!m && m.hp > 0 && !!m.nature && effectiveAbility(m) === "Synchronize";
  const lead = player.party[0];
  const from = can(lead) ? lead : player.party.find((m) => can(m) && m.heldItem === "Synchronize Stone");
  if (!from) return undefined;
  return Math.random() < (isLegendary ? 0.63 : 0.26) ? from.nature : undefined;
}

/** True when the lead is alive and has Compound Eyes (drives all three drop boosts). */
function leadHasCompoundEyes(): boolean {
  const lead = player.party[0];
  return !!lead && lead.hp > 0 && effectiveAbility(lead) === "Compound Eyes";
}
/** Compound Eyes: +30% chance at ANY (non-guaranteed) wild drop. Stacks with the Greed Charm. */
export function dropChanceMult(): number { return leadHasCompoundEyes() ? 1.3 : 1; }
/** Compound Eyes: extra +20% chance at a species' "high quality" signature drop. */
export function qualityDropMult(): number { return leadHasCompoundEyes() ? 1.2 : 1; }
/** Compound Eyes: extra +10% chance at a Megastone / event-mount drop-table drop. */
export function megaDropMult(): number { return leadHasCompoundEyes() ? 1.1 : 1; }

/** Pickup does nothing outside battle (it is not on the original's list). */
export function pickupItem(): string | undefined { return undefined; }
