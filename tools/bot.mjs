// Test bot: joins the world room near spawn and paces left/right so we can
// verify remote-player rendering. Usage: node tools/bot.mjs [name] [x] [y]
import { Client } from "@colyseus/sdk";

const name = process.argv[2] || "TestBot";
let x = Number(process.argv[3] || 28);
const y = Number(process.argv[4] || 26);

const client = new Client("ws://localhost:2567");
const room = await client.joinOrCreate("world", { name, x, y });
console.log(`${name} joined as ${room.sessionId} at ${x},${y}`);

let dir = "left";
setInterval(() => {
  if (dir === "left") {
    x--;
    if (x <= 26) dir = "right";
  } else {
    x++;
    if (x >= 30) dir = "left";
  }
  room.send("move", { x, y, direction: dir, moving: true });
  setTimeout(() => room.send("move", { x, y, direction: dir, moving: false }), 150);
}, 400);

process.on("SIGTERM", () => room.leave());
setInterval(() => {}, 1 << 30); // keep alive
