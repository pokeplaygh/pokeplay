// Drive the running game via CDP: press a sequence of keys, then screenshot.
// Usage: node tools/keys.mjs <out.png> <Key1,Key2,...>
import fs from "fs";

const out = process.argv[2] || "/tmp/keys.png";
const seq = (process.argv[3] || "ArrowUp,Space").split(",");
const VK = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Space: 32, Enter: 13 };

// Build the CDP key fields for a token (arrow/Space/Enter or a single letter).
function keyInfo(token) {
  if (VK[token] !== undefined) {
    return { code: token, key: token === "Space" ? " " : token, vk: VK[token] };
  }
  const up = token.toUpperCase();
  return { code: `Key${up}`, key: token.toLowerCase(), vk: up.charCodeAt(0) };
}

const targets = await fetch("http://localhost:9222/json").then((r) => r.json());
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await new Promise((r) => (ws.onopen = r));
await send("Page.enable");
await sleep(5500);

for (const token of seq) {
  if (token.startsWith("click:")) {
    const [x, y] = token.slice(6).split("x").map(Number);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await sleep(40);
    }
    await sleep(550);
    continue;
  }
  const { code, key, vk } = keyInfo(token);
  const base = { code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
  await sleep(90);
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  await sleep(550);
}
await sleep(400);
const { data } = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(out, Buffer.from(data, "base64"));
console.log("saved", out);
ws.close();
