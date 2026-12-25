// Evolutions — faithful to the original dexData, where the evolution condition
// lives on the EVOLVED form (how it's reached from its `prevo`). Level-up
// evolutions trigger after a battle; stone/item evolutions trigger when the
// matching item is used. Everstone blocks evolution. A confirm/cancel screen
// (the original's `evolveConfirmation`) lets the player stop the evolution.
import { player, recalcMaxHp, rollAbility, markCaught, scheduleSave, type OwnedPokemon } from "./state";
import { species, dexList } from "./pokedata";
import { moveName } from "./battle";
import { happyEnough, evoTimeOk } from "./happiness";
import { levelBranch, itemBranch, branchParty, BRANCH_EVO_ITEMS } from "@pn/shared";

/** What the party means for Mantyke and Pancham (shared evobranch.ts). */
const partyNow = () => branchParty(player.party, (k) => species(k)?.types);

const KEY = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Trade evolutions are removed. An itemLESS trade evo (Machamp, Gengar, Alakazam,
 *  Golem…) instead evolves at this level. Trade evos that DO need an item (Steelix,
 *  Scizor, Politoed…) evolve ONLY by using that item — never by level. */
export const TRADE_EVO_LEVEL = 30;

// Items that trigger an evolution on USE = every `evoItem` from a `useItem` evo
// (real stones) OR a `trade` evo (Metal Coat, King's Rock…), derived from the dex
// so it auto-covers any current/future species. Trade items work on use exactly
// like real stones (the trade evo can ALSO still happen at level 40).
/** The Prize Corner's Moss Rock: on an Eevee it does what a Leaf Stone does (Leafeon). The Ice Rock
 *  needs no such rule: it is the dex's own item for Glaceon and the Alolan ice evolutions. */
const MOSS_ROCK = "Moss Rock";
const evoItemFor = (mon: { species: string }, item: string) => (item === MOSS_ROCK ? (mon.species === "eevee" ? "Leaf Stone" : "") : item);
let _evoItems: Set<string> | null = null;
function evoItemNames(): Set<string> {
  if (!_evoItems || _evoItems.size === 0) {
    const s = new Set<string>();
    for (const { sp } of dexList()) if ((sp.evoType === "useItem" || sp.evoType === "trade") && sp.evoItem) s.add(sp.evoItem);
    if (!s.size) return s; // dex not loaded yet — don't cache an empty set
    s.add(MOSS_ROCK);
    for (const i of BRANCH_EVO_ITEMS) s.add(i);
    _evoItems = s;
  }
  return _evoItems;
}
export const isEvoItem = (name: string) => evoItemNames().has(name);

// Day and night run on one clock for everyone (UTC, shared/src/happiness.ts), so the server
// agrees with what this screen offered.
const timeOk = evoTimeOk;

export type EvoTrigger = { kind: "level" } | { kind: "item"; item: string };

/** Which species (dex key) this Pokémon should evolve into for the given trigger,
 *  or null. Reads the condition off each candidate (the evolved form). */
export function evolutionTarget(mon: OwnedPokemon, trigger: EvoTrigger): string | null {
  if (mon.heldItem === "Everstone" || mon.heldItem === "Ever Share") return null; // block all evolution
  // The species with more than one way on (Tyrogue, Wurmple, Cosmoem…): shared evobranch.ts decides.
  if (trigger.kind === "item") { const ib = itemBranch(mon.species, trigger.item); if (ib) return ib; }
  else { const lb = levelBranch(mon, Date.now(), partyNow()); if (lb !== undefined) return lb; }
  const evos = species(mon.species)?.evos ?? [];
  for (const name of evos) {
    const key = KEY(name);
    const t = species(key);
    if (!t) continue;
    const type = t.evoType || "level";
    if (trigger.kind === "item") {
      // Real stones (useItem) AND trade-evo items (Metal Coat, King's Rock…) evolve on use.
      if ((type === "useItem" || type === "trade") && t.evoItem === evoItemFor(mon, trigger.item)) return key;
    } else {
      if (type === "level") { if (t.evoLevel && mon.level >= t.evoLevel) return key; }
      // Trade removed: itemLESS trade evos level up; item-based trade evos evolve ONLY by their item (below).
      else if (type === "trade") { if (!t.evoItem && mon.level >= TRADE_EVO_LEVEL) return key; }
      // A friendship evolution (Golbat → Crobat, Eevee → Espeon by day / Umbreon by night…): happy
      // enough, at the right time of day, on a level-up. As the original had it.
      else if (type === "levelFriendship") { if (happyEnough(mon) && evoTimeOk(t.evoCondition)) return key; }
      else if (type === "levelMove") { if (t.evoMove && mon.moves.some((m) => moveName(m.id) === t.evoMove)) return key; }
      else if (type === "levelHold") { if (mon.heldItem && mon.heldItem === t.evoItem && timeOk(t.evoCondition)) return key; }
      // levelExtra / other (party member, location, affection, crits…) + useItem: not on level-up
    }
  }
  return null;
}

/** Transform the Pokémon: change species + recalc HP, keep nickname/IV/EV/nature,
 *  carry the ability if the new form can have it, and register it in the Pokédex. */
export function applyEvolution(mon: OwnedPokemon, targetKey: string) {
  const fromName = species(mon.species)?.name ?? mon.species;
  const toName = species(targetKey)?.name ?? targetKey;
  const wasNicknamed = mon.name !== fromName;
  mon.species = targetKey;
  if (!wasNicknamed) mon.name = toName; // non-nicknamed mons take the new species name
  recalcMaxHp(mon);
  mon.hp = Math.max(1, Math.min(mon.hp, mon.maxHp)); // keep current HP, clamp to new max
  const abilities = Object.values(species(targetKey)?.abilities ?? {});
  if (!mon.ability || !abilities.includes(mon.ability)) mon.ability = rollAbility(targetKey);
  markCaught(targetKey);
  scheduleSave();
}

/** Show the evolution screen with a Cancel option. Resolves true if it evolved. */
export function evolveFlow(mon: OwnedPokemon, targetKey: string): Promise<boolean> {
  return new Promise((resolve) => {
    const fromKey = mon.species, fromName = mon.name, sfx = mon.shiny ? "shiny" : "";
    const toName = species(targetKey)?.name ?? targetKey;
    const ov = document.createElement("div");
    ov.className = "pn-evo";
    ov.innerHTML = `
      <div class="pn-evo-card">
        <div class="pn-evo-stage"><img class="pn-evo-spr" src="/pokemon/front/${fromKey}${sfx}.png" alt=""/></div>
        <div class="pn-evo-msg">What? ${fromName} is evolving!</div>
        <div class="pn-evo-btns">
          <button class="pn-evo-btn go">Evolve</button>
          <button class="pn-evo-btn cancel">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    const msg = ov.querySelector(".pn-evo-msg") as HTMLElement;
    const spr = ov.querySelector(".pn-evo-spr") as HTMLImageElement;
    const btns = ov.querySelector(".pn-evo-btns") as HTMLElement;
    const close = (evolved: boolean, ms: number) => setTimeout(() => { ov.remove(); resolve(evolved); }, ms);

    (ov.querySelector(".cancel") as HTMLElement).onclick = () => {
      btns.remove(); msg.textContent = `${fromName} stopped evolving.`; close(false, 1100);
    };
    (ov.querySelector(".go") as HTMLElement).onclick = () => {
      btns.remove(); msg.textContent = ""; ov.classList.add("evolving");
      // Swap the sprite to the evolved form mid-flash, then reveal it.
      setTimeout(() => { spr.src = `/pokemon/front/${targetKey}${sfx}.png`; }, 1500);
      setTimeout(() => {
        applyEvolution(mon, targetKey);
        ov.classList.remove("evolving"); ov.classList.add("evolved");
        msg.textContent = `Congratulations! Your ${fromName} evolved into ${toName}!`;
        close(true, 2000);
      }, 2100);
    };
  });
}

/** Every dex key this Pokémon qualifies to LEVEL-evolve into right now (usually 0–1).
 *  Respects Everstone. */
export function levelEvoOptions(mon: OwnedPokemon): string[] {
  if (mon.heldItem === "Everstone" || mon.heldItem === "Ever Share") return [];
  const lb = levelBranch(mon, Date.now(), partyNow());
  if (lb !== undefined) return lb ? [lb] : [];
  const out: string[] = [];
  for (const name of species(mon.species)?.evos ?? []) {
    const key = KEY(name);
    const t = species(key);
    if (!t) continue;
    const type = t.evoType || "level";
    if (type === "level") { if (t.evoLevel && mon.level >= t.evoLevel) out.push(key); }
    else if (type === "trade") { if (!t.evoItem && mon.level >= TRADE_EVO_LEVEL) out.push(key); }
    else if (type === "levelMove") { if (t.evoMove && mon.moves.some((m) => moveName(m.id) === t.evoMove)) out.push(key); }
    else if (type === "levelHold") { if (mon.heldItem && mon.heldItem === t.evoItem) out.push(key); }
    else if (type === "levelFriendship") { if (happyEnough(mon) && evoTimeOk(t.evoCondition)) out.push(key); }
  }
  return out;
}

/** Pick which evolution, when a species has more than one level-up option at once. (Eevee used to:
 *  Espeon and Umbreon are told apart by the time of day again, so today nothing reaches this.)
 *  Resolves the chosen dex key, or null on cancel. */
export function chooseEvolution(mon: OwnedPokemon, options: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const fromKey = mon.species, fromName = mon.name, sfx = mon.shiny ? "shiny" : "";
    const ov = document.createElement("div");
    ov.className = "pn-evo";
    const choices = options.map((key) =>
      `<button class="pn-evo-choice" data-evo="${key}"><img src="/pokemon/front/${key}${sfx}.png" alt=""/><span>${species(key)?.name ?? key}</span></button>`).join("");
    ov.innerHTML = `
      <div class="pn-evo-card">
        <div class="pn-evo-stage"><img class="pn-evo-spr" src="/pokemon/front/${fromKey}${sfx}.png" alt=""/></div>
        <div class="pn-evo-msg">How should ${fromName} evolve?</div>
        <div class="pn-evo-choices">${choices}</div>
        <button class="pn-evo-btn cancel" data-evo="">Cancel</button>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelectorAll<HTMLElement>("[data-evo]").forEach((b) => (b.onclick = () => { ov.remove(); resolve(b.dataset.evo || null); }));
  });
}

/** Run a Pokémon's level-up evolution. Eevee gets to CHOOSE between its options;
 *  every other species keeps its single first-match evolution. Resolves true if it
 *  evolved. (Replaces the old `evolutionTarget(mon,{kind:"level"}) → evolveFlow`.) */
export async function levelUpEvolve(mon: OwnedPokemon): Promise<boolean> {
  if (mon.species === "eevee") {
    const opts = levelEvoOptions(mon);
    if (opts.length > 1) { const pick = await chooseEvolution(mon, opts); return pick ? evolveFlow(mon, pick) : false; }
    if (opts.length === 1) return evolveFlow(mon, opts[0]);
    return false;
  }
  const target = evolutionTarget(mon, { kind: "level" });
  return target ? evolveFlow(mon, target) : false;
}
