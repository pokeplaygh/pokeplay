// Drive the running game via Chrome DevTools Protocol: press ArrowUp a few
// times to walk into the Pallet Town -> Route 1 warp, then screenshot.
// Usage: node tools/warpdrive.mjs <out.png> [presses]
import fs from "fs";

const out = process.argv[2] || "warp.png";
const presses = Number(process.argv[3] || 4);

const targets = await fetch("http://localhost:9222/json").then((r) => r.json());
const page = targets.find((t) => t.type === "page");
if (!page) throw new Error("no page target");
const ws = new WebSocket(page.webSocketDebuggerUrl);

let id = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((res) => {
    const i = ++id;
    pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m.result);
    pending.delete(m.id);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await new Promise((r) => (ws.onopen = r));
await send("Page.enable");
await sleep(5500); // let the game boot + first map load

async function press(code, vk) {
  const base = { code, key: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
  await sleep(90);
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  await sleep(420);
}

for (let i = 0; i < presses; i++) await press("ArrowUp", 38);
await sleep(1500); // let the warp fade/load settle

const { data } = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(out, Buffer.from(data, "base64"));
console.log("saved", out);
ws.close();
