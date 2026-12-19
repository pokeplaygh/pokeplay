// READ-ONLY scan of every save for Pokémon and items that honest play can't produce
// (security follow-up, 2026-12-08). Pokémon saved before the server took over the inventory
// (2026-12-05) were never checked by it; this finds the ones a modified client made.
//
// It only READS: the JSON mirror of the saves (saves.json, kept beside saves.db). Nothing is
// changed, deleted or sent anywhere. What to do about each finding is the owner's call.
//
// Run on the server (from the server folder):
//   PP_DATA_DIR=/root/pokeplay-data npx tsx scripts/scan-saves.ts            (a summary)
//   PP_DATA_DIR=/root/pokeplay-data npx tsx scripts/scan-saves.ts --all      (every finding)
//   ... --file /path/to/saves.json                                           (any copy of it)
import fs from "node:fs";
import path from "node:path";
import { dexSpecies, allLearnableMoves, preEvoMoveIds, itemDef } from "../src/gamedata.js";

const args = process.argv.slice(2);
const fileArg = args.includes("--file") ? args[args.indexOf("--file") + 1] : undefined;
const FILE = fileArg ?? path.join(process.env.PP_DATA_DIR || process.cwd(), "saves.json");
const SHOW_ALL = args.includes("--all");

const NATURES = new Set(["Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax", "Timid", "Hasty", "Serious", "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash", "Calm", "Gentle", "Sassy", "Careful", "Quirky"]);
const STATS = ["hp", "atk", "def", "spa", "spd", "spe"];
const MAX_LEVEL = 100;

type Finding = { wallet: string; name: string; where: string; what: string; severity: "illegal" | "suspicious" };
const findings: Finding[] = [];
const uidSeen = new Map<string, string[]>();

const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
const saves: Record<string, any> = raw && typeof raw === "object" ? raw : {};

function checkMon(wallet: string, name: string, where: string, m: any) {
  const add = (what: string, severity: Finding["severity"] = "illegal") => findings.push({ wallet, name, where, what, severity });
  if (!m || typeof m !== "object") return add("not a Pokémon object");
  const sp = String(m.species ?? "");
  const dex = dexSpecies(sp);
  const label = `${dex?.name ?? sp}${m.uid ? " #" + String(m.uid).slice(0, 10) : ""}`;
  where = `${where} ${label}`;
  if (!dex) return add(`unknown species "${sp}"`);
  if (m.uid) uidSeen.set(String(m.uid), [...(uidSeen.get(String(m.uid)) ?? []), `${name} ${where}`]);
  else add("no uid", "suspicious");
  const lv = Number(m.level);
  if (!Number.isInteger(lv) || lv < 1 || lv > MAX_LEVEL) add(`level ${m.level}`);
  for (const s of STATS) {
    const iv = m.ivs?.[s];
    if (iv !== undefined && (!Number.isInteger(iv) || iv < 0 || iv > 31)) add(`IV ${s} = ${iv}`);
    const ev = m.evs?.[s];
    if (ev !== undefined && (!Number.isInteger(ev) || ev < 0 || ev > 252)) add(`EV ${s} = ${ev}`);
  }
  const evTotal = STATS.reduce((t, s) => t + (Number(m.evs?.[s]) || 0), 0);
  if (evTotal > 510) add(`EV total ${evTotal} (max 510)`);
  if (m.nature !== undefined && !NATURES.has(String(m.nature))) add(`nature "${m.nature}"`);
  const moves: any[] = Array.isArray(m.moves) ? m.moves : [];
  if (moves.length > 4) add(`${moves.length} moves`);
  const ids = moves.map((x) => String(x?.id ?? x ?? ""));
  if (new Set(ids).size !== ids.length) add(`a move twice (${ids.join(", ")})`);
  const learn = new Set([...allLearnableMoves(sp), ...preEvoMoveIds(sp)]);
  // A move may be stored by its id ("psychic") or by its display name ("Psychic"): both are the same move.
  const moveKey = (id: string) => id.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (learn.size) for (const id of ids) if (!learn.has(moveKey(id))) add(`move "${id}" not in its learnset`, "suspicious");
  for (const x of moves) if (Number(x?.maxPp) > 64 || Number(x?.pp) > Number(x?.maxPp)) add(`move ${x?.id} PP ${x?.pp}/${x?.maxPp}`);
  const abilities = Object.values(dex.abilities ?? {}) as string[];
  if (m.ability && abilities.length && !abilities.includes(String(m.ability))) add(`ability "${m.ability}" (species has ${abilities.join("/")})`, "suspicious");
  if (Number(m.hp) > Number(m.maxHp)) add(`HP ${m.hp}/${m.maxHp}`);
  if (Number(m.maxHp) > 800) add(`max HP ${m.maxHp}`, "suspicious");
  if (m.heldItem && !itemDef(String(m.heldItem).replace(/\s*\(untradeable\)$/i, ""))) add(`holds unknown item "${m.heldItem}"`, "suspicious");
}

for (const [wallet, s] of Object.entries(saves)) {
  if (!s || typeof s !== "object") continue;
  const name = String(s.name ?? s.playerName ?? "?");
  const party = Array.isArray(s.party) ? s.party : [];
  const storage = Array.isArray(s.storage) ? s.storage : [];
  const boxMons = Array.isArray(s.itemBox?.pokemon) ? s.itemBox.pokemon : [];
  if (party.length > 6) findings.push({ wallet, name, where: "party", what: `${party.length} Pokémon in the party`, severity: "illegal" });
  party.forEach((m: any, i: number) => checkMon(wallet, name, `party[${i}]`, m));
  storage.forEach((m: any, i: number) => checkMon(wallet, name, `PC[${i}]`, m));
  boxMons.forEach((m: any, i: number) => checkMon(wallet, name, `Item Box[${i}]`, m));
  const add = (what: string, severity: Finding["severity"] = "illegal") => findings.push({ wallet, name, where: "bag", what, severity });
  for (const [item, qty] of Object.entries(s.bag ?? {})) {
    const q = Number(qty);
    if (!Number.isInteger(q) || q < 0) add(`${item} × ${qty}`);
    else if (q > 100_000) add(`${item} × ${q.toLocaleString()}`, "suspicious");
    if (/^Master Ball/.test(item) && q > 50) add(`${q} Master Balls`, "suspicious");
  }
  const money = Number(s.money ?? 0);
  if (!Number.isFinite(money) || money < 0) findings.push({ wallet, name, where: "money", what: `money ${s.money}`, severity: "illegal" });
  else if (money > 1_000_000_000) findings.push({ wallet, name, where: "money", what: `₽${money.toLocaleString()}`, severity: "suspicious" });
}

// The same Pokémon (uid) in two places is a duplicate: the dupe exploits' fingerprint.
for (const [uid, at] of uidSeen) if (at.length > 1) findings.push({ wallet: "-", name: "-", where: "uid " + uid, what: `the same Pokémon in ${at.length} places: ${at.join(" | ")}`, severity: "illegal" });

const byWallet = new Map<string, Finding[]>();
for (const f of findings) byWallet.set(f.wallet, [...(byWallet.get(f.wallet) ?? []), f]);
const illegal = findings.filter((f) => f.severity === "illegal").length;
console.log(`Scanned ${Object.keys(saves).length} saves in ${FILE}`);
console.log(`${findings.length} findings: ${illegal} illegal, ${findings.length - illegal} suspicious, across ${byWallet.size} accounts.`);
const rows = [...byWallet.entries()].sort((a, b) => b[1].length - a[1].length);
for (const [wallet, fs_] of SHOW_ALL ? rows : rows.slice(0, 25)) {
  const ill = fs_.filter((f) => f.severity === "illegal").length;
  console.log(`\n${fs_[0].name} (${wallet.slice(0, 6)}…): ${ill} illegal, ${fs_.length - ill} suspicious`);
  for (const f of SHOW_ALL ? fs_ : fs_.slice(0, 8)) console.log(`  [${f.severity}] ${f.where}: ${f.what}`);
  if (!SHOW_ALL && fs_.length > 8) console.log(`  … ${fs_.length - 8} more (--all shows every one)`);
}
if (!SHOW_ALL && rows.length > 25) console.log(`\n… ${rows.length - 25} more accounts (--all shows every one)`);
