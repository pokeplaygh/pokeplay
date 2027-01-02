// Shared types between client and server.
// Map schema mirrors the original game's recovered map JSON (pnassets/TextAsset/mapN).

// ─── Credit Shop payments (USD prices, paid in native SOL) ───────────────────
// Credit Shop items are priced in USD ($). A purchase is a native SOL transfer from the
// player's wallet → PAY.treasury for the SOL-equivalent of the price at the live SOL/USD
// rate. The SERVER re-checks the payment on-chain before delivering the item.
//
// ⚠ CONFIG — set `treasury` to go live (SOL is already on mainnet, so nothing else is
// required). While `treasury` is empty, the shop is fully browsable but purchases are
// disabled ("purchases open soon"). Optionally swap the public RPC for a dedicated one.
export const PAY = {
  treasury: "PLAYgMiFHnETD2KbT9RQD5RiUaVcRoH5xP5GJwnePvK",   // the SOL wallet that receives payments (set to go live)
  rpc: "https://api.mainnet-beta.solana.com",
  // Accept an on-chain SOL payment that's within this fraction UNDER the quoted price, to
  // absorb SOL/USD rate drift between the client quote and server validation. Since a SOL
  // payment is IRREVERSIBLE, keep this generous — rejecting a genuine payment loses the
  // buyer's SOL. (A server-issued quote is the tighter, more complex alternative.)
  tolerance: 0.10,
  // (playMint, until 2026-12-18: the $PLAY mint is now set in the Dev Panel's 🪙 $PLAY tab at launch,
  // with no release. Until it is set Credits sell for SOL; after, for $PLAY only. shared playtoken.ts.)
};
export const LAMPORTS_PER_SOL = 1_000_000_000;

/** True once a treasury is configured — gates real purchases. */
export function payConfigured(): boolean { return !!PAY.treasury; }

export * from "./tower";
export * from "./towertycoons";
export * from "./gyms";
export * from "./regionlock";
export * from "./trainers";
export * from "./storybosses";
export * from "./legendaries";
export * from "./currencies";
export * from "./roaming";
export * from "./fishcontest";
export * from "./altering";
export * from "./ccguard";
export * from "./cardswap";
export * from "./cardstake";
export * from "./playtoken";
export * from "./carddeposit";
export * from "./cardpnft";
export * from "./champions";
export * from "./seasonmaps";
export * from "./tiles";
export * from "./mining";
export * from "./rocks";
export * from "./trainerlevel";
export * from "./quests";
export * from "./gifts";
export * from "./achievements";
export * from "./deeds";
export * from "./fishing";
export * from "./boxes";
export * from "./fossils";
export * from "./starters";
export * from "./hms";
export * from "./exp";
export * from "./happiness";
export * from "./evobranch";
export * from "./lle";
export * from "./safari";
export * from "./pillar";
export * from "./dungeon";
export * from "./x2";
export * from "./pp";
export * from "./zones";
export * from "./chests";
export * from "./pvp";
export * from "./tournament";
export * from "./clans";
export * from "./clanwar";
export * from "./credits";
export * from "./tutors";

export const TILE_SIZE = 32;

/** Where a character's feet sit within their 32px tile (near the bottom, like
 *  classic Pokemon, rather than the tile center). Tune for visual alignment. */
export const FOOT_Y = 28;

/** Convert a tile coordinate to the character's world render position. */
export function tileToWorld(tx: number, ty: number): { x: number; y: number } {
  return { x: tx * TILE_SIZE + TILE_SIZE / 2, y: ty * TILE_SIZE + FOOT_Y };
}

export interface MapExit {
  x: number;
  y: number;
  targetMap: string;
  tarX: number;
  tarY: number;
  conditions?: unknown[];
}

export interface MapNpc {
  x: number;
  y: number;
  direction: string;
  npcType: string;
  isTrainer: boolean;
  name: string;
  dialogue: string[];
  number: number;
  isGymLeader?: boolean;
  defeatDialogue?: string[] | null;
  questId?: number;
  customFunction?: string | null;
}

export interface MapSign {
  x: number;
  y: number;
  messages: string[];
  title?: string;
  conditions?: unknown[];
}

export interface MapMessage {
  x: number;
  y: number;
  message: string;
  conditions?: unknown[];
}

/** A recovered map. `collision1[y][x]` === 1 means the tile is blocked. */
export interface MapData {
  number: number;
  name: string;
  width: number;
  height: number;
  texCols: number;
  texRows: number;
  texUpper: boolean;
  collision1: number[][];
  collision2: number[][] | null;
  /** Dive target: stepping/diving on a Diveable tile warps to (x,y) on `mapName`.
   *  The underwater map's own diveMap points back to resurface. */
  diveMap: { x: number; y: number; mapName: string } | null;
  region: string;
  battleBg: string;
  isIndoors: boolean;
  isCave: boolean;
  isUnderwater: boolean;
  music: string | null;
  exits: MapExit[];
  npcs: MapNpc[];
  signs: MapSign[];
  messages: MapMessage[];
}

export type Direction = "up" | "down" | "left" | "right";

/** Network message: a player's authoritative tile position. */
export interface PlayerState {
  id: string;
  name: string;
  map: number;
  x: number;
  y: number;
  direction: Direction;
  moving: boolean;
}

/** The exact message a wallet signs to sign in. Server and client both build it from this. */
export function loginMessage(wallet: string, ts: number): string {
  return `PokePlay sign in\n\nThis proves you own this wallet. It costs nothing and can't move funds.\n\nwallet: ${wallet}\nissued: ${ts}`;
}
/** The exact message the admin's wallet signs to approve a pack gift from the game's PLAY wallet
 *  (Dev Panel, Pack Prizes; the owner, 2026-12-27). `shown` is the pack's name and price for the
 *  reader; what the signature binds is who, which pack, how many and when. */
export function packGiftMessage(wallet: string, to: string, packId: string, count: number, shown: string, ts: number): string {
  const line = (s: string) => String(s).replace(/[\r\n]+/g, " ").slice(0, 80);
  return `PokePlay pack gift\n\nSend ${count} x ${line(shown)} to ${line(to)}, paid by the game's PLAY wallet.\nSigning this approves it. It moves nothing from your own wallet.\n\npack: ${line(packId)}\ncount: ${count}\nto: ${line(to)}\napproved by: ${wallet}\nissued: ${ts}`;
}
