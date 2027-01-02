// The bans and clauses of PvP, as the ORIGINAL's own ruleset gives them: the forum topic "PVP
// Formats" (all of its PVP bans, clauses and formats, by Anubisius; last edited 2026-05-22),
// read 2026-12-06 and kept in ~/pp-frlg-data/forum/pvp_formats_57554.txt. It replaces what stood
// here before (the Clause Expert's older list, and Smogon's tiers in place of the ban lists).
//
//   · Global, "all formats of PVP": Mega Rayquaza; the abilities Sand Veil, Snow Cloak and Moody;
//     the items Bright Powder, King's Rock, Quick Claw and Razor Fang; the moves Acupressure, Baton
//     Pass, Double Team, Fissure, Guillotine, Horn Drill, Minimize and Sheer Cold; the Sleep
//     ("Status") clause; the Species clause (one Pokémon per Pokédex number, forms included).
//     The Freeze clause was removed on 2024-09-23.
//   · Under Used, Over Used, Rarely Used: each its own lists of abilities, items and Pokémon.
//   · "Overused, Self Caught Overused Tournaments and Battle Queue share the same clauses."
//   · Monotype: Over Used's, with the changes listed under it.
//   · Little Cup: its own moves and Pokémon. Ubers: "the only clauses/bans are the global ones".
//
// How each is applied (Claude's reading):
//   · Pokémon, items and moves are checked when a team enters, and the refusal says which one;
//   · an ability that is "not allowed" is replaced for the match by another of the species' own
//     (or by none), as before: the original's Clause Expert says such abilities are "prevented
//     from working", and a Pokémon whose only ordinary ability is on the list could not enter at all
//     otherwise;
//   · Mega Rayquaza needs no stone, so it is a Rayquaza that knows Dragon Ascent that stays out;
//   · the Sleep clause is the battle simulator's "Sleep Clause Mod".
// Our Casual queue is not one of the original's formats and stays free of all this.
import { Dex } from "@pkmn/sim";
import type { TourFormat } from "@pn/shared";
import type { InMon } from "./server-battle.js";

const gen7 = Dex.forGen(7);
const id = (s: string) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
const plainItem = (item?: string) => String(item ?? "").replace(/\s*\(untradeable\)$/i, "");
const ids = (s: string) => new Set(s.split(",").map(id).filter(Boolean));

/** The format a fight is held under. Ranked ("Battle Queue") and the Over Used Clan War are "ou",
 *  the Under Used Clan War is "uu". */
export type PvpFormat = TourFormat;

/** A Pokémon list. A plain name bans every form of that Pokémon; "=name" bans that form alone. */
interface Mons { all: Set<string>; only: Set<string> }
const mons = (s: string): Mons => {
  const parts = s.split(",").map((x) => x.trim()).filter(Boolean);
  return { all: new Set(parts.filter((x) => !x.startsWith("=")).map(id)), only: new Set(parts.filter((x) => x.startsWith("=")).map(id)) };
};
const plus = (a: Mons, b: Mons): Mons => ({ all: new Set([...a.all, ...b.all]), only: new Set([...a.only, ...b.only]) });

// --- global ---------------------------------------------------------------------------------
const GLOBAL_ABILITIES = ids("Sand Veil, Snow Cloak, Moody");
const GLOBAL_ITEMS = ids("Bright Powder, King's Rock, Quick Claw, Razor Fang");
const GLOBAL_MOVES = ids("Acupressure, Baton Pass, Double Team, Fissure, Guillotine, Horn Drill, Minimize, Sheer Cold");

// --- Over Used (and Self Caught, Ranked, the Over Used Clan War) ------------------------------
const OU_ABILITIES = ids("Arena Trap, Shadow Tag");
const OU_ITEMS = ids("Blazikenite, Gengarite, Kangaskhanite, Lucarionite, Metagrossite, Mewtwonite X, Mewtwonite Y, Sablenite, Salamencite");
const OU_MONS = mons(`Aegislash, Arceus, Blaziken, Blissey, Chansey, Darkrai, Deoxys, Dialga, Genesect, Giratina, Groudon, Ho-Oh,
  Kyogre, =Kyurem-White, =Landorus, Lugia, Lunala, Marshadow, Mewtwo, Naganadel, =Necrozma-Dawn-Wings, =Necrozma-Dusk-Mane,
  Palkia, Pheromosa, Rayquaza, Reshiram, =Shaymin-Sky, Shedinja, Solgaleo, Xerneas, Yveltal, Zekrom, =Zygarde`);

// --- Monotype: Over Used's, and these ---------------------------------------------------------
const MONO_MONS = plus(OU_MONS, mons("=Hoopa-Unbound, Magearna, Tapu Lele, =Zygarde-10%, Kartana"));
const MONO_UNBANNED = ids("Deoxys-Defense, Deoxys-Speed, Landorus"); // forms, by their own names
const MONO_ABILITIES = new Set([...OU_ABILITIES, ...ids("Battle Bond")]);
const MONO_ITEMS = new Set([...OU_ITEMS, ...ids("Damp Rock, Smooth Rock, Terrain Extender, Medichamite, Mawilite")]);
/** Items a Monotype team of that type may not hold. */
const MONO_TYPE_ITEMS: Record<string, Set<string>> = { Flying: ids("Charizardite X, Gyaradosite, Altarianite"), Rock: ids("Aggronite") };

// --- Under Used (and the Under Used Clan War) -------------------------------------------------
const UU_ABILITIES = ids("Arena Trap, Drizzle, Drought, Shadow Tag");
const UU_ITEMS = ids(`Alakazite, Blazikenite, Charizardite X, Charizardite Y, Diancite, Galladite, Garchompite, Gardevoirite,
  Gengarite, Gyaradosite, Heracronite, Kangaskhanite, Latiasite, Latiosite, Lopunnite, Lucarionite, Mawilite, Medichamite,
  Metagrossite, Mewtwonite X, Mewtwonite Y, Pinsirite, Sablenite, Salamencite, Scizorite, Swampertite, Tyranitarite, Venusaurite`);
const UU_MONS = mons(`Aegislash, Alakazam, Alomomola, Arceus, Azumarill, Blacephalon, Blaziken, Blissey, Breloom, Buzzwole,
  Celesteela, Chansey, Clefable, Conkeldurr, Darkrai, Deoxys, Dialga, Diggersby, Dragonite, Excadrill, Ferrothorn, Garchomp,
  Genesect, Giratina, Gliscor, Greninja, Groudon, Gyarados, Hawlucha, Heatran, Ho-Oh, =Hoopa-Unbound, Jirachi, Kartana, Keldeo,
  Kommo-o, Kyogre, =Kyurem-White, =Kyurem-Black, Landorus, Latios, Lugia, Lunala, Magearna, Magnezone, Manaphy, Marshadow,
  Mewtwo, Naganadel, =Necrozma-Dusk-Mane, =Necrozma-Dawn-Wings, =Ninetales-Alola, Palkia, Pelipper, Pheromosa, Porygon-Z,
  Pyukumuku, Quagsire, Rayquaza, Reshiram, =Rotom-Wash, Salamence, Scolipede, Serperior, =Shaymin-Sky, Shedinja, Skarmory,
  Solgaleo, Staraptor, Tangrowth, Tapu Bulu, Tapu Fini, Tapu Koko, Tapu Lele, Thundurus, =Tornadus-Therian, Toxapex, Tyranitar,
  Victini, Volcarona, Weavile, Xerneas, Xurkitree, Yveltal, Zapdos, Zekrom, =Zygarde`);

// --- Rarely Used ------------------------------------------------------------------------------
const RU_ABILITIES = ids("Arena Trap, Drizzle, Power Construct, Shadow Tag");
const RU_MOVES = ids("Aurora Veil");
const RU_ITEMS = ids(`Absolite, Aerodactylite, Aggronite, Altarianite, Beedrillite, Charizardite X, Charizardite Y, Diancite,
  Gardevoirite, Galladite, Houndoominite, Kangaskhanite, Lopunnite, Manectite, Mawilite, Medichamite, Metagrossite, Pidgeotite,
  Pinsirite, Sablenite, Sharpedonite, Slowbronite, Steelixite, Venusaurite`);
const RU_MONS = mons(`Aegislash, Alakazam, Alomomola, Amoonguss, Arceus, Azelf, Azumarill, Bisharp, Blacephalon, Blaziken,
  Blissey, Breloom, Buzzwole, Celebi, Celesteela, Chandelure, Chansey, Chesnaught, Clefable, Cobalion, Conkeldurr, Crawdaunt,
  Crobat, Darkrai, Deoxys, Darmanitan, Dialga, Diggersby, Doublade, Dragonite, Durant, Empoleon, Entei, Excadrill, Feraligatr,
  Ferrothorn, Froslass, Garchomp, Genesect, Gengar, Giratina, Gligar, Gliscor, Groudon, Gyarados, Hawlucha, Haxorus, Heatran,
  Heracross, Hippowdon, Ho-Oh, =Hoopa-Unbound, Hydreigon, Infernape, Jirachi, Kartana, Keldeo, Klefki, Kommo-o, Krookodile,
  Kyogre, Kyurem, Landorus, Latias, Latios, Linoone, Lucario, Lugia, Lunala, Magearna, Magneton, Magnezone, Mamoswine, Manaphy,
  Marshadow, Meloetta, Mew, Mewtwo, Mienshao, Mimikyu, Moltres, =Muk-Alola, Naganadel, =Necrozma-Dawn-Wings,
  =Necrozma-Dusk-Mane, Nidoking, Nihilego, =Ninetales-Alola, Palkia, Pelipper, Pheromosa, Porygon-Z, Primarina, Pyukumuku,
  Quagsire, Rayquaza, Reshiram, Reuniclus, =Rotom-Wash, =Rotom-Heat, Salamence, Scizor, Scolipede, Serperior, Sharpedo,
  =Shaymin-Sky, Shedinja, Skarmory, Solgaleo, Stakataka, Staraptor, Starmie, Suicune, Swampert, Sylveon, Talonflame, Tangrowth,
  Tapu Bulu, Tapu Fini, Tapu Koko, Tapu Lele, Tentacruel, Terrakion, Thundurus, Togekiss, Tornadus, Toxapex, Tyranitar,
  Venomoth, Victini, Volcanion, Volcarona, Weavile, Xerneas, Xurkitree, Yveltal, Zapdos, Zekrom, Zeraora, Zoroark, =Zygarde`);

// --- Little Cup -------------------------------------------------------------------------------
const LC_MOVES = ids("Dragon Rage, Sonic Boom, Sticky Web, Swagger");
const LC_MONS = mons(`Aipom, Cutiefly, Drifloon, Gligar, Gothita, Meditite, Misdreavus, Murkrow, Porygon, Scyther, Sneasel,
  Swirlix, Tangela, Trapinch, Vulpix, Wingull, Yanma`);

interface Rules { abilities: Set<string>; items: Set<string>; moves: Set<string>; mons: Mons; unbanned?: Set<string> }
const NONE: Mons = { all: new Set(), only: new Set() };
const rules = (abilities: Set<string>, items: Set<string>, moves: Set<string>, m: Mons, unbanned?: Set<string>): Rules => ({
  abilities: new Set([...GLOBAL_ABILITIES, ...abilities]), items: new Set([...GLOBAL_ITEMS, ...items]),
  moves: new Set([...GLOBAL_MOVES, ...moves]), mons: m, unbanned,
});
const OU_RULES = rules(OU_ABILITIES, OU_ITEMS, new Set(), OU_MONS);
const RULES: Record<PvpFormat, Rules> = {
  ubers: rules(new Set(), new Set(), new Set(), NONE),
  ou: OU_RULES, selfcaught: OU_RULES,
  monotype: rules(MONO_ABILITIES, MONO_ITEMS, new Set(), MONO_MONS, MONO_UNBANNED),
  uu: rules(UU_ABILITIES, UU_ITEMS, new Set(), UU_MONS),
  ru: rules(RU_ABILITIES, RU_ITEMS, RU_MOVES, RU_MONS),
  littlecup: rules(new Set(), new Set(), LC_MOVES, LC_MONS),
};

/** The rules a format gives the battle simulator. */
export const formatRules = (_format: PvpFormat): string[] => ["Sleep Clause Mod"];

type Entrant = { species: string; name: string; moves: { id: string }[]; heldItem?: string };

/** A wager battle (money, cards or $PLAY at stake) is fought as Over Used: the clauses every PvP
 *  format shares and the Over Used ban list, the same as Ranked (the owner, 2026-12-26; first the
 *  shared clauses alone, the ban list added later that day). A friendly /battle stays free of them. */
export const WAGER_FORMAT: PvpFormat = "ou";
export const wagerTeamProblem = (team: Entrant[]): string | null => formatProblem(team, WAGER_FORMAT, "wager battles");

/** Why this team may not fight in that format, or null. `where` finishes the sentence "… is not
 *  allowed in": "the Over Used tournament", "the Under Used Clan War", "Ranked battles". */
export function formatProblem(team: Entrant[], format: PvpFormat, where: string): string | null {
  const r = RULES[format];
  const nums = new Set<number>();
  // What a Monotype team shares decides two of its item bans.
  const shared = format !== "monotype" || !team.length ? [] : team.map((m) => (gen7.species.get(m.species)?.types ?? []) as string[]).reduce((a, b) => a.filter((t) => b.includes(t)));
  for (const m of team) {
    const sp = gen7.species.get(m.species);
    if (!sp?.exists) continue; // the caller's to refuse
    if (nums.has(sp.num)) return `Your team has two forms of ${sp.baseSpecies}. Only one Pokémon of each Pokédex number may enter (the Species clause).`;
    nums.add(sp.num);
    const own = id(sp.name), base = id(sp.baseSpecies);
    if (!r.unbanned?.has(own) && (r.mons.only.has(own) || r.mons.all.has(base))) return `${sp.name} is not allowed in ${where}.`;
    if (base === "rayquaza" && m.moves.some((mv) => id(mv.id) === "dragonascent")) return `${m.name} knows Dragon Ascent, and Mega Rayquaza may not be used in any PvP format. Replace the move, or bring another Pokémon.`;
    const item = gen7.items.get(plainItem(m.heldItem));
    const itemId = item?.exists ? item.id : id(plainItem(m.heldItem));
    if (itemId && (r.items.has(itemId) || shared.some((t) => MONO_TYPE_ITEMS[t]?.has(itemId)))) {
      const onType = !r.items.has(itemId) ? ` on a ${shared.find((t) => MONO_TYPE_ITEMS[t]?.has(itemId))} team` : "";
      return `${m.name} holds ${item?.exists ? item.name : plainItem(m.heldItem)}, which is not allowed in ${where}${onType}. Take it off, or bring another Pokémon.`;
    }
    for (const mv of m.moves) {
      const move = gen7.moves.get(mv.id);
      if (move?.exists && r.moves.has(move.id)) return `${m.name} knows ${move.name}, which is not allowed in ${where}. Replace the move, or bring another Pokémon.`;
    }
  }
  return null;
}

/** The team as it fights in that format: an ability that is not allowed is swapped for another of
 *  the species' own (or for none). */
export function formatTeam(team: InMon[], format: PvpFormat): InMon[] {
  const banned = RULES[format].abilities;
  return team.map((m) => {
    const sp = gen7.species.get(m.species);
    const slots = Object.values((sp?.abilities ?? {}) as unknown as Record<string, string>);
    const stored = gen7.abilities.get(m.ability ?? "");
    const has = stored?.exists ? stored.name : slots[0] ?? "No Ability"; // as the battle reads it (server-battle validAbility)
    if (!banned.has(id(has))) return m;
    return { ...m, ability: slots.find((a) => !banned.has(id(a))) ?? "No Ability" };
  });
}

// --- the /rules window ----------------------------------------------------------------------
/** A format's bans as players read them (the /rules window). Pokémon by name: a plain name is every
 *  form of it; a form's own name (Kyurem-White) is that form alone. Global bans included. */
export interface BanBook {
  pokemon: string[]; items: string[]; moves: string[]; abilities: string[];
  /** Forms allowed although their species is banned (Monotype). */
  allowed: string[];
  /** Items only some teams may not hold (Monotype: by the team's shared type). */
  typeItems: { type: string; items: string[] }[];
}
const nice = (kind: "species" | "items" | "moves" | "abilities", ids: Iterable<string>): string[] =>
  [...ids].map((x) => (gen7[kind].get(x) as { exists?: boolean; name?: string })).map((d, i) => (d?.exists && d.name ? d.name : [...ids][i]))
    .sort((a, b) => a.localeCompare(b));
let book: Record<PvpFormat, BanBook> | null = null;
export function banBook(): Record<PvpFormat, BanBook> {
  if (book) return book;
  const out = {} as Record<PvpFormat, BanBook>;
  for (const f of Object.keys(RULES) as PvpFormat[]) {
    const r = RULES[f];
    out[f] = {
      pokemon: nice("species", [...r.mons.all, ...r.mons.only]),
      items: nice("items", r.items), moves: nice("moves", r.moves), abilities: nice("abilities", r.abilities),
      allowed: nice("species", r.unbanned ?? []),
      typeItems: f === "monotype" ? Object.entries(MONO_TYPE_ITEMS).map(([type, set]) => ({ type, items: nice("items", set) })) : [],
    };
    if (f === "ubers" || f === "ou" || f === "selfcaught" || f === "monotype" || f === "uu" || f === "ru") out[f].pokemon.push("Mega Rayquaza");
  }
  return (book = out);
}
