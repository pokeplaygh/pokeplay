// Wager battles: what is at stake, written to disk for as long as it is.
//
// MONEY (in-game ₽): when the challenge is accepted the stake leaves BOTH purses at once and is
// held here (wagers.json), so it cannot be spent, traded or wagered twice during the battle. When
// the match ends the winner is paid both stakes; a draw or a match called off before the first
// move pays each their own back. A trainer who leaves, forfeits or runs out of time has lost.
// A restart in the middle loses nothing: whatever is still on disk at boot is paid back.
//
// CARDS (Collector Crypt cards on Solana) are staked on chain, see cardwager.ts; their record is
// kept in the same file.
import fs from "node:fs";
import path from "node:path";

export interface WagerSide { wallet: string; name: string; cards: string[] }
export interface Wager {
  id: string; at: number;
  kind: "money" | "cards" | "play";
  /** $PLAY (playescrow.ts): what EACH trainer stakes, as a raw token amount, and each trainer's
   *  deposit once it is in the referee wallet. State: funding (stakes being paid) -> live -> won / void. */
  play?: string; deps?: Record<string, string>;
  /** Cards, the one-signature way (cardescrow.ts): each trainer pays their own cards into the referee
   *  wallet (`deps`: their deposits), and the game hands them on by itself. funding -> live -> won / void. */
  esc?: boolean;
  a: WagerSide; b: WagerSide;
  /** Money: what EACH trainer put up. */
  amount: number;
  /** Cards only (cardwager.ts): where the stake is in its life. */
  state?: "signing" | "sent" | "live" | "won" | "void" | "funding";
  /** Cards: the staking transaction, who signs it, until when Solana accepts it, and its signatures. */
  tx?: string; signers?: [string, string]; lastValid?: number; sigs?: Record<string, string>; signature?: string;
  /** Cards, once decided: the winner's wallet ("won"). */
  winner?: string;
  /** Cards: wallets whose part is finished (their cards claimed or taken back). */
  done?: string[];
  /** Cards: what each staked card is, for showing it (name, picture, value). */
  info?: Record<string, { mint: string; name: string; front: string | null; value: number; grade: string | null }>;
  /** Cards the winner could not be given: their owner pulled the referee's permission. They stay frozen. */
  withheld?: string[];
}

/** The most a trainer may put up, and the least. */
export const WAGER_MAX_MONEY = 999_999_999;
export const WAGER_MIN_MONEY = 1;

const FILE = () => path.join(process.env.PP_DATA_DIR || process.cwd(), "wagers.json");
let open: Record<string, Wager> | null = null;
function all(): Record<string, Wager> {
  if (open) return open;
  try { open = JSON.parse(fs.readFileSync(FILE(), "utf8")) as Record<string, Wager>; } catch { open = {}; }
  if (!open || typeof open !== "object" || Array.isArray(open)) open = {};
  return open;
}
function write(): void {
  const tmp = FILE() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(all()));
  fs.renameSync(tmp, FILE());
}
export const wagers = (): Wager[] => Object.values(all());
export const wagerById = (id: string): Wager | undefined => all()[id];
export function saveWager(w: Wager): void { all()[w.id] = w; write(); }
export function dropWager(id: string): void { if (all()[id]) { delete all()[id]; write(); } }
/** For tests: forget what was read from disk. */
export function resetWagers(): void { open = null; }

/** Is this a stake a trainer may name? (A whole number of ₽ in range.) */
export function moneyStakeProblem(amount: unknown): string | null {
  if (typeof amount !== "number" || !Number.isInteger(amount)) return "Enter a whole amount of money.";
  if (amount < WAGER_MIN_MONEY) return "A wager needs some money on it.";
  if (amount > WAGER_MAX_MONEY) return "That is more than a wager can hold.";
  return null;
}

/** Who gets what when a MONEY wager ends: the winner both stakes, nobody winning each their own. */
export function moneyPayout(w: Wager, winner: string | null): { wallet: string; name: string; pay: number }[] {
  if (winner === w.a.wallet) return [{ ...w.a, pay: w.amount * 2 }, { ...w.b, pay: 0 }];
  if (winner === w.b.wallet) return [{ ...w.a, pay: 0 }, { ...w.b, pay: w.amount * 2 }];
  return [{ ...w.a, pay: w.amount }, { ...w.b, pay: w.amount }];
}
