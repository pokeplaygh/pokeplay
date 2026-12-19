import Phaser from "phaser";

/** Overhead name text (players and NPCs). The game draws at 2x camera zoom with pixel-art
 *  (nearest) filtering, so small text came out blocky and smeared. This renders the text at the
 *  screen's real pixel density and smooths only this texture, so names stay crisp. */
export const NAME_FONT = '"Roboto", "Segoe UI", Arial, sans-serif';

export function crispName<T extends Phaser.GameObjects.Text>(t: T, zoom = 2): T {
  t.setResolution(Math.max(2, Math.ceil(zoom * (window.devicePixelRatio || 1))));
  t.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return t;
}

export function nameStyle(color: string, size = 7): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: NAME_FONT,
    fontSize: `${size}px`,
    fontStyle: "bold",
    color,
    stroke: "#1b1a19",
    strokeThickness: 2.2,
    shadow: { offsetX: 0, offsetY: 0.8, color: "rgba(0,0,0,0.55)", blur: 1, stroke: true, fill: true },
  };
}

/** The flags that colour a trainer's name (sent with requests, read from the room state). */
export interface NameFlags { admin?: boolean; gm?: boolean; staff?: string; sponsor?: boolean }

/** Overhead nameplate colour: admins are RED (priority), then global mods cyan, mods green,
 *  Sponsors purple, Gold Members gold, else white. Menus and popups use the same colours. */
export function nameplateColor(p: NameFlags | null | undefined): string {
  return p?.admin ? "#e91e1e" : p?.staff === "globalmod" ? "#00e1ff" : p?.staff === "mod" ? "#2ecc71" : p?.sponsor ? "#9b84ee" : p?.gm ? "#ffd23f" : "#ffffff";
}

/** The small tag shown beside a name in menus ("ADMIN", "GM", …), or null for a regular trainer. */
export function nameTag(p: NameFlags | null | undefined): { cls: string; text: string; title: string } | null {
  if (p?.admin) return { cls: "admin", text: "ADMIN", title: "Admin" };
  if (p?.staff === "globalmod") return { cls: "gmod", text: "GMOD", title: "Global Moderator" };
  if (p?.staff === "mod") return { cls: "mod", text: "MOD", title: "Chat Moderator" };
  if (p?.sponsor) return { cls: "sponsor", text: "SPONSOR", title: "Sponsor" };
  if (p?.gm) return { cls: "gm", text: "GM", title: "Gold Member" };
  return null;
}
