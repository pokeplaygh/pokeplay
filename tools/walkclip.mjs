// Capture a rapid sequence of frames while the character walks, so we can see
// the walk animation + grid alignment. Usage: node tools/walkclip.mjs <dir> <outprefix>
import fs from "fs";

const dirKey = process.argv[2] || "ArrowRight";
const vk = { ArrowRight: 39, ArrowLeft: 37, ArrowUp: 38, ArrowDown: 40 }[dirKey];
const prefix = process.argv[3] || "/tmp/walk";

const targets = await fetch("http://localhost:9222/json").then((r) => r.json());
const page = targets.find((t) => t.type === "page");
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
await sleep(5500);

// hold the key down (don't release) for continuous walking
const base = { code: dirKey, key: dirKey, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base, autoRepeat: false });

const N = 12;
for (let i = 0; i < N; i++) {
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(`${prefix}_${String(i).padStart(2, "0")}.png`, Buffer.from(data, "base64"));
  // re-assert key down to keep walking across captures
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base, autoRepeat: true });
  await sleep(80);
}
await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
console.log(`captured ${N} frames -> ${prefix}_NN.png`);
ws.close();
