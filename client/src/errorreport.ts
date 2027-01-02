// Tells the game server when something breaks on a player's screen (server clienterr.ts). At most five
// reports a visit, each error once. No wallet, name or chat is sent: the message, where in the code it
// was, the game's version and the kind of device.
const NOT_OURS = /ResizeObserver loop|^Script error\.?$|user rejected|user denied|user cancel|AbortError|play\(\) request|extension:\/\//i;
const sent = new Set<string>();
function report(err: unknown, where: string) {
  try {
    const e = err as any, msg = String(e?.message ?? e ?? "").slice(0, 200), stack = String(e?.stack ?? "").slice(0, 900);
    if (!msg || NOT_OURS.test(msg) || NOT_OURS.test(stack) || sent.has(msg) || sent.size >= 5) return;
    sent.add(msg);
    if (/^(localhost|127\.)/.test(location.hostname)) return;
    const build = document.querySelector<HTMLScriptElement>("script[type=module][src]")?.src.split("/").pop() ?? "";
    void fetch("/profile/clienterror", {
      method: "POST", headers: { "content-type": "application/json" }, keepalive: true,
      body: JSON.stringify({ msg, stack, where, build, device: `${innerWidth}x${innerHeight} ${navigator.userAgent}`.slice(0, 160) }),
    }).catch(() => { /* never a problem of its own */ });
  } catch { /* never a problem of its own */ }
}
export function watchErrors() {
  window.addEventListener("error", (ev) => { if (ev.error || ev.message) report(ev.error ?? ev.message, "error"); });
  window.addEventListener("unhandledrejection", (ev) => report(ev.reason, "promise"));
}
