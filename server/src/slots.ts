// Celadon Game Corner slot machine — SERVER-AUTHORITATIVE spin engine.
//
// You GAMBLE POKÉDOLLARS (₽) and WIN CASINO COINS. There is no buying coins — ₽ is
// the sink (server-owned, deducted per spin), casino coins are the faucet (won on a
// combo, held as "Casino Token" bag items, spent on prizes at the Prize Corner).
//
// Bet tiers (₽ per spin) scale the coin payout linearly, so coins-per-₽ is constant
// across tiers — higher bets just win proportionally more coins per spin:
//   ₽1,000   → ×1     ₽10,000  → ×10     ₽100,000 → ×100
//
// All 5 paylines are always live (3 rows + 2 diagonals). Coin payouts are calibrated
// against the Prize Corner prices (180-9999 coins) so the top prize is a real grind:
// ~12 coins/spin average at the ₽1,000 tier ⇒ Porygon (9999) ≈ 800 spins ≈ ₽800k,
// while a ₽100,000 jackpot (777 = ×100) can land it in one lucky pull.

export type Symbol = "rocket" | "seven" | "replay" | "pikachu" | "psyduck" | "magnemite" | "golbat" | "cherry";

// Coin payout for a matching TRIPLE on a payline (before the bet-tier multiplier). These are the
// original's, read off the guide's screenshots of each win at the $1,000 bet: 30, 50, 100, 200,
// 500, 1,000, 5,000 and "JACKPOT WINNER 50000 TOKENS" for three red R's (ten times each at $10,000).
const TRIPLE_COINS: Record<Symbol, number> = {
  rocket: 50000,  // the red R: the JACKPOT. It is not on the reels: see JACKPOT_CHANCE
  seven: 5000,
  replay: 1000,   // the blue R
  pikachu: 500,
  psyduck: 200,
  magnemite: 100,
  golbat: 50,
  cherry: 30,
};
/** "There is a 1/100k chance at hitting the Jackpot." */
export const JACKPOT_CHANCE = 1 / 100_000;

// ₽ bet tiers → coin multiplier.
export const BET_TIERS: { pd: number; mult: number }[] = [
  { pd: 100, mult: 0.1 }, // the original's four amounts: $100, $1,000, $10,000, $100,000
  { pd: 1000, mult: 1 },
  { pd: 10000, mult: 10 },
  { pd: 100000, mult: 100 },
];
export const tierFor = (pd: number) => BET_TIERS.find((t) => t.pd === pd);

// Three weighted reel strips. Sevens are rare; commons (cherry/golbat) fill out the
// strip so most spins miss. Tuned so the average payout per spin sits near the
// calibration target above.
function strip(counts: Partial<Record<Symbol, number>>): Symbol[] {
  const out: Symbol[] = [];
  for (const [sym, n] of Object.entries(counts) as [Symbol, number][]) for (let i = 0; i < n; i++) out.push(sym);
  return out;
}
const REELS: Symbol[][] = [
  strip({ seven: 1, replay: 2, pikachu: 3, psyduck: 4, magnemite: 4, golbat: 6, cherry: 2 }),
  strip({ seven: 1, replay: 2, pikachu: 3, psyduck: 4, magnemite: 5, golbat: 5, cherry: 2 }),
  strip({ seven: 1, replay: 2, pikachu: 4, psyduck: 4, magnemite: 4, golbat: 6, cherry: 1 }),
];

function window(reel: Symbol[], idx: number): [Symbol, Symbol, Symbol] {
  const L = reel.length;
  return [reel[(idx - 1 + L) % L], reel[idx % L], reel[(idx + 1) % L]];
}

// The 5 paylines as [row-in-reel0, row-in-reel1, row-in-reel2]; rows: 0=top,1=mid,2=bottom.
const LINES: { id: string; rows: [number, number, number] }[] = [
  { id: "mid", rows: [1, 1, 1] },
  { id: "top", rows: [0, 0, 0] },
  { id: "bot", rows: [2, 2, 2] },
  { id: "dtl", rows: [0, 1, 2] },
  { id: "dbl", rows: [2, 1, 0] },
];

export interface SpinResult {
  grid: [Symbol, Symbol, Symbol][]; // per reel (column): [top, centre, bottom]
  coinsWon: number;
  lines: string[]; // ids of the paylines that paid
  jackpot: boolean; // three red R's: the 1 in 100,000 jackpot
}

/** Roll the reels for a ₽ `bet` (must be one of BET_TIERS). Returns the grid + the
 *  coins won (already scaled by the tier multiplier). The caller deducts the ₽ bet. */
export function spin(bet: number): SpinResult {
  if (Math.random() < JACKPOT_CHANCE) return jackpotResult(bet);
  const mult = tierFor(bet)?.mult ?? 1;
  const grid = REELS.map((r) => window(r, Math.floor(Math.random() * r.length))) as [Symbol, Symbol, Symbol][];

  let coins = 0; const jackpot = false;
  const lines: string[] = [];
  for (const line of LINES) {
    const [s0, s1, s2] = [grid[0][line.rows[0]], grid[1][line.rows[1]], grid[2][line.rows[2]]];
    if (s0 === s1 && s1 === s2) {
      coins += TRIPLE_COINS[s0];
      lines.push(line.id);
    } else if (s0 === "cherry") {
      coins += s1 === "cherry" ? 15 : 5; // cherry pays from the left (ours: the original's table shows triples only)
      lines.push(line.id);
    }
  }
  return { grid, coinsWon: Math.round(coins * mult), lines, jackpot };
}

/** A forced 777 jackpot on the centre line (for the admin /jackpot test tool). The
 *  non-centre cells are deliberately mismatched so ONLY the centre line pays. */
export function jackpotResult(bet: number): SpinResult {
  const mult = tierFor(bet)?.mult ?? 1;
  const grid: [Symbol, Symbol, Symbol][] = [
    ["golbat", "rocket", "pikachu"],
    ["magnemite", "rocket", "replay"],
    ["psyduck", "rocket", "magnemite"],
  ];
  return { grid, coinsWon: Math.round(TRIPLE_COINS.rocket * mult), lines: ["mid"], jackpot: true };
}
