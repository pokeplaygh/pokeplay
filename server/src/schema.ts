import { Schema, MapSchema, type } from "@colyseus/schema";

export class Player extends Schema {
  @type("string") id = "";
  @type("string") name = "";
  @type("number") map = 1;
  @type("number") x = 0;
  @type("number") y = 0;
  @type("string") direction = "down";
  @type("boolean") moving = false;
  @type("string") appearance = ""; // encoded custom character look ("" = default trainer)
  @type("number") lead = 0; // national-dex # of the lead party Pokémon (follower; 0 = none)
  @type("string") mount = ""; // active ride the player is currently showing ("" = none)
  @type("boolean") gm = false; // Gold Membership active → gold name/nameplate
  @type("boolean") admin = false; // admin rank → red name/nameplate (takes priority over gm)
  @type("string") staff = ""; // "mod" (green name) | "globalmod" (light blue) | "" (staff.ts)
  @type("boolean") fishing = false; // true while a line is cast (others render the rod)
}

export class WorldState extends Schema {
  @type({ map: Player }) players = new MapSchema<Player>();
}
