import { Schema, MapSchema, type, view } from "@colyseus/schema";

export class Player extends Schema {
  @type("string") id = "";
  @type("string") name = "";
  @type("number") map = 1;
  @type("number") inst = 1; // which copy of the map (instances.ts): only trainers in the same one see each other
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
  @type("boolean") sponsor = false; // $1000+ real money spent (sponsor.ts) → purple name/nameplate
}

export class WorldState extends Schema {
  // @view: each client is sent only the trainers its StateView holds, those in its own map instance
  // (WorldRoom.showInstance), not every trainer on every map.
  @view() @type({ map: Player }) players = new MapSchema<Player>();
}
