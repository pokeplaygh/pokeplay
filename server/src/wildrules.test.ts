// Two of the original's wild-battle rules (its forum guide): running fails 5% of the time and
// never for a Ghost type; a wild Pokemon has its Hidden Ability 30% of the time.
import { ServerBattle, wildAbility, rareWildMoves, rareWildBanned, RARE_WILD_BANNED_MOVES, HIDDEN_ABILITY_RATE, RUN_FAIL_CHANCE } from "./server-battle.js";
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.log("FAIL " + m); } };
const mon = (species: string, level: number) => ({ species, name: species, level, hp: 200, maxHp: 200, moves: [{ id: "tackle", pp: 35, maxPp: 35 }] });
const wild = () => [{ species: "jolteon", name: "Jolteon", level: 60, hp: 0, maxHp: 0, moves: [{ id: "tackle", pp: 35, maxPp: 35 }], nature: "Hardy", ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } }];
const run = (lead: string, n: number) => { let fled = 0; for (let i = 0; i < n; i++) if (new ServerBattle([mon(lead, 5)] as any, 0, wild() as any, { map: "Route 1" }).tryFlee()) fled++; return fled; };

ok(RUN_FAIL_CHANCE === 0.05 && HIDDEN_ABILITY_RATE === 0.3, "the two figures");
const slow = run("slowpoke", 1500);
ok(slow > 1380 && slow < 1470, `a slow level 5 Pokemon still gets away about 95% of the time (${slow} of 1500)`);
ok(run("gastly", 300) === 300, "a Ghost type always gets away");
{
  const b = new ServerBattle([mon("slowpoke", 5)] as any, 0, wild() as any, { map: "Route 1" });
  ok(b.turnNumber() === 1, `a new battle is on turn 1 (${b.turnNumber()})`);
  b.catchThrow(1, 0.9999); b.foeAttack();
  ok(b.turnNumber() > 1, "a missed ball spends turn 1: the next Quick Ball is a plain one");
  const c = new ServerBattle([mon("slowpoke", 5)] as any, 0, wild() as any, { map: "Route 1" });
  c.doMove(1);
  ok(c.turnNumber() > 1, "and so does a move");
}

// An Extremely Rare or a Legendary: no running from it, whatever the lead, and it has no move that
// takes it out of the fight itself.
{
  const mv = (...ids: string[]) => ids.map((id) => ({ id, pp: 10, maxPp: 10 }));
  const vs = (lead: string, foeSp: string, moves: any[], rarity: string) =>
    new ServerBattle([mon(lead, 50)] as any, 0, [{ ...mon(foeSp, 50), moves }] as any, { map: "Route 1", rarity });
  let fled = 0;
  for (let i = 0; i < 200; i++) {
    if (vs("gastly", "snorlax", mv("tackle"), "ExtremelyRare").tryFlee()) fled++;
    if (vs("rattata", "snorlax", mv("tackle"), "ExtremelyRare").tryFlee()) fled++;
    if (vs("gastly", "mewtwo", mv("confusion"), "ExtremelyRare").tryFlee()) fled++;
    if (vs("gastly", "mewtwo", mv("confusion"), "").tryFlee()) fled++;
  }
  ok(fled === 0, `nobody runs from an Extremely Rare or a Legendary, Ghost type or not (${fled})`);
  const ids = (b: ServerBattle) => ((b as any).side(1).pokemon[0].moveSlots as any[]).map((m) => m.id);
  const abra = ids(vs("rattata", "abra", mv("teleport"), "ExtremelyRare"));
  ok(abra.length >= 1 && !abra.includes("teleport"), `an Extremely Rare Abra has no Teleport (${abra})`);
  const elec = ids(vs("rattata", "electrode", mv("selfdestruct", "explosion", "spark", "charge"), "ExtremelyRare"));
  ok(elec.length === 4 && elec.includes("spark") && elec.includes("charge") && !elec.some((m) => RARE_WILD_BANNED_MOVES.has(m)), `Self-Destruct and Explosion are swapped for other level-up moves (${elec})`);
  const cress = ids(vs("rattata", "cresselia", mv("lunardance", "psychic", "moonlight", "moonblast"), ""));
  ok(!cress.includes("lunardance") && cress.includes("psychic"), `a Legendary loses them even with no tier given (${cress})`);
  const plain = ids(vs("rattata", "electrode", mv("selfdestruct", "explosion", "spark"), "Rare"));
  ok(!plain.includes("selfdestruct") && !plain.includes("explosion") && plain.includes("spark") && plain.length === 3, "no wild at all has Self-Destruct or Explosion: " + plain);
  const tele = ids(vs("rattata", "abra", mv("teleport"), "Common"));
  ok(tele.join() === "teleport", "an ordinary wild keeps the rest: Abra still has Teleport");
  const same = mv("tackle", "growl");
  ok(rareWildMoves("snorlax", 50, same) === same, "a clean moveset is left as it is");
  const hooh = ids(vs("rattata", "hooh", mv("bravebird", "sacredfire", "recover", "extrasensory"), ""));
  ok(hooh.length === 4 && !hooh.includes("bravebird") && hooh.includes("sacredfire"), `recoil moves go too (${hooh})`);
  ok(["doubleedge", "bravebird", "flareblitz", "takedown", "headsmash", "volttackle", "woodhammer", "wildcharge", "highjumpkick", "jumpkick", "mindblown", "steelbeam", "Double-Edge"].every(rareWildBanned), "recoil, crash and HP-cost moves are all barred");
  ok(!["tackle", "struggle", "substitute", "bellydrum", "curse", "recover", "psychic", "notamove"].some(rareWildBanned), "and nothing else is");
  ok(["teleport", "roar", "whirlwind", "selfdestruct", "explosion", "memento", "perishsong", "healingwish", "lunardance", "finalgambit"].every((m) => RARE_WILD_BANNED_MOVES.has(m)), "the list");
}

// The catch chance: the species' own catch rate, the mainline way (the original's database gives
// "3 (0.4%)" for Mewtwo and "25 (3.3%)" for Snorlax: a Poke Ball at full HP).
{
  const foe = (species: string, o: any = {}) => new ServerBattle([mon("slowpoke", 5)] as any, 0, [{ ...mon(species, 50), ...o }] as any, { map: "Route 1" });
  const pct = (b: ServerBattle, ball = 1) => Math.round(b.catchChance(ball) * 1000) / 10;
  ok(pct(foe("mewtwo")) === 0.4 && pct(foe("snorlax")) === 3.3 && pct(foe("pidgey")) === 33.3, `the database's own percentages (${pct(foe("mewtwo"))}, ${pct(foe("snorlax"))}, ${pct(foe("pidgey"))})`);
  ok(pct(foe("mewtwo"), 5) === 2 && pct(foe("mewtwo"), 2) === 0.8, "a Quick Ball on a Legendary's first turn is 2%, an Ultra Ball 0.8%");
  ok(foe("mewtwo").catchChance(255) === 1 && foe("mewtwo", { elite: true }).catchChance(255) === 1, "a Master Ball never fails");
  ok(pct(foe("pidgey", { elite: true })) === 16.7, "an Elite is half as easy");
  const low = foe("snorlax"); const f = (low as any).side(1).active[0]; f.hp = 1;
  ok(Math.abs(low.catchChance(1) - 25 / 255) < 0.002, `at 1 HP the chance is three times the full-HP one (${pct(low)})`);
  f.status = "slp";
  ok(Math.abs(low.catchChance(2) - 25 * 2 * 2.5 / 255) < 0.005, `asleep, with an Ultra Ball: about 49% (${pct(low, 2)})`);
  f.status = "par";
  ok(Math.abs(low.catchChance(1) - 25 * 1.5 / 255) < 0.002, "paralysis is worth half again");
  const easy = foe("pidgey"); (easy as any).side(1).active[0].hp = 1;
  ok(easy.catchChance(1) > 0.99, "a common Pokemon at 1 HP all but always stays in");
}

let h = 0; for (let i = 0; i < 20000; i++) if (wildAbility("pikachu") === "Lightning Rod") h++;
ok(h > 5700 && h < 6300, `a wild Pikachu has its Hidden Ability about 30% of the time (${h} of 20000)`);
ok(wildAbility("pikachu", () => 0.9) === "Static", "otherwise its ordinary one");
const two = new Set<string>(); for (let i = 0; i < 400; i++) two.add(String(wildAbility("rattata", () => 0.3 + Math.random() * 0.69)));
ok(two.has("Run Away") && two.has("Guts") && !two.has("Hustle"), "two ordinary abilities are picked between evenly");
ok(wildAbility("magikarp", () => 0) === "Rattled" && wildAbility("ditto", () => 0.99) === "Limber", "the roll decides, slot by slot");
// A free attack (after a failed run, a ball that broke, a potion) that would knock the player's
// Pokémon out leaves it at 1 HP, still IN the fight: it moves next turn, the wild's moves land, and
// the battle can end. (It used to stay on screen at 1 HP but out of play, and the battle never ended.)
{
  let hung = 0, stuck = 0, ended = 0;
  for (let i = 0; i < 30; i++) {
    const weak = { ...mon("slowpoke", 5), hp: 2, maxHp: 200, moves: [{ id: "quickattack", pp: 30, maxPp: 30 }] }; // goes first
    const b = new ServerBattle([weak] as any, 0, [{ ...mon("snorlax", 100), moves: [{ id: "bodyslam", pp: 15, maxPp: 15 }] }] as any, { map: "Route 1" });
    const free = b.foeAttack().flatMap((st) => st.events);
    if (!free.some((e) => /hung on with 1 HP/.test(e))) continue;
    hung++;
    const next = b.doMove(1).flatMap((st) => st.events);
    // (Body Slam may paralyze it, and a fully paralyzed Pokemon does not move: that is not stuck.)
    if (!next.some((e) => /Slowpoke used Quick Attack|paralyzed/i.test(e)) || next.some((e) => /But it failed/.test(e))) stuck++;
    for (let t = 0; t < 10 && !b.snapshot().result; t++) b.doMove(1);
    if (b.snapshot().result) ended++;
  }
  ok(hung > 0, `a free attack that would KO leaves the Pokémon at 1 HP (${hung} of 30)`);
  ok(stuck === 0, `and it is still in play: it moves, and the wild's move is not "But it failed!" (${stuck} stuck)`);
  ok(ended === hung, `and the battle ends (${ended} of ${hung})`);
}

console.log(`\n${fail === 0 ? "\u2705 ALL PASS" : "\u274c FAILURES"} \u2014 ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
