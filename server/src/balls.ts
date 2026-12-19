// What each ball adds to a catch, from the original's own guide ("The Different Types of PokeBalls
// in game"). A ball it does not list, or one whose condition is not met, is a plain Poke Ball.
//   · Lure Ball: the guide says only "an increased capture rate" for a hooked Pokemon; x3 is ours.
//   · Dive Ball works like a Poke Ball and the Repeat Ball is "currently not working": both x1.
import { Dex } from "@pkmn/sim";

export interface BallContext {
  species: string;   // the wild Pokemon
  foeLevel: number;
  myLevel: number;   // the player's active Pokemon
  turn: number;      // the battle's turn, 1 on the first
  map?: string;
  fished?: boolean;  // it was hooked with a rod
}

/** Pokemon with a Moon Stone evolution in their line (the guide's list). */
const MOON_LINES = new Set(["nidoranf", "nidorina", "nidoqueen", "nidoranm", "nidorino", "nidoking", "igglybuff", "jigglypuff",
  "wigglytuff", "cleffa", "clefairy", "clefable", "skitty", "delcatty", "munna", "musharna"]);

export const ballName = (item: string) => item.replace(/ \(untradeable\)$/i, "");

export function ballBonus(item: string, c: BallContext): number {
  const sp: any = Dex.species.get(c.species);
  const types: string[] = sp?.types ?? [];
  const is = (...t: string[]) => t.some((x) => types.includes(x));
  switch (ballName(item)) {
    case "Great Ball": return 1.5;
    case "Ultra Ball": return 2;
    case "Master Ball": return 255;
    case "Quick Ball": return c.turn <= 1 ? 5 : 1;
    case "Net Ball": return is("Water", "Bug") ? 3.5 : 1;
    case "Fast Ball": return (sp?.baseStats?.spe ?? 0) >= 100 ? 3.5 : 1;
    case "Moon Ball": return MOON_LINES.has(String(sp?.id ?? "")) ? 4 : 1;
    case "Halloween Ball": return is("Ghost", "Dark") ? 5 : 1;
    case "Safari Ball": return /safari/i.test(c.map ?? "") ? 3 : 1;
    case "Lure Ball": return c.fished ? 3 : 1;
    case "Level Ball": {
      const r = c.myLevel / Math.max(1, c.foeLevel);
      return r >= 4 ? 8 : r >= 2 ? 4 : r > 1 ? 2 : 1;
    }
    case "Nest Ball": return c.foeLevel < 30 ? Math.min(4, Math.max(1, (41 - c.foeLevel) / 10)) : 1;
    default: return 1;
  }
}
