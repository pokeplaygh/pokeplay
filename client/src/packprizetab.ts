// Dev Panel → 🃏 Pack Prizes (admins only). A tournament winner's 5% bonus is a Collector Crypt pack
// (shared tournament.ts TOUR_PACK). The server can't pay one, so it records the win as owed (server
// packprizes.ts) and this tab lists them. The admin picks the prize pack once, then "Gift pack" opens
// the ordinary Collector Crypt gift dialog with the winner and that pack filled in; the admin approves
// the USDC in their own wallet, and the server marks the prize gifted when Collector Crypt takes it.
import { packChoices, giftPackTo } from "./ccpacks";

interface Prize { id: string; name: string; at: number; status: "owed" | "gifted"; giftedAt?: number; giftedBy?: string; pack?: string }
interface State { prizes: Prize[]; pack: string; owed: number }
type Send = (type: string, m?: Record<string, unknown>) => void;

let st: State | null = null;
let packs: { id: string; label: string; price: number }[] | null = null;
let packErr = "";
let loadingPacks = false;
let showDone = false;

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function onPackPrizes(m: State) {
  if (!m || !Array.isArray(m.prizes)) return;
  st = { prizes: m.prizes, pack: String(m.pack ?? ""), owed: m.owed | 0 };
}

/** Load the packs on sale once per panel visit (for the dropdown). */
export function loadPackChoices(repaint: () => void) {
  if (packs || loadingPacks) return;
  loadingPacks = true;
  void packChoices().then((r) => { packs = r.list ?? null; packErr = r.error ?? ""; loadingPacks = false; repaint(); });
}

export function packPrizesHtml(): string {
  if (!st) return `<div class="pn-dev-scroll"><div class="pn-dev-empty">Loading pack prizes…</div></div>`;
  const owed = st.prizes.filter((p) => p.status === "owed").sort((a, b) => a.at - b.at);
  const done = st.prizes.filter((p) => p.status === "gifted");
  const chosen = packs?.find((p) => p.id === st!.pack);
  const options = packs
    ? `<option value="">Pick a pack…</option>` + packs.map((p) => `<option value="${esc(p.id)}"${p.id === st!.pack ? " selected" : ""}>${esc(p.label)} ($${p.price.toLocaleString("en-US")})</option>`).join("")
    : `<option value="">${esc(packErr || "Loading packs…")}</option>`;
  const row = (p: Prize) => `<div class="pn-dev-rowf" style="justify-content:space-between;padding:6px 0;border-top:1px solid rgba(255,255,255,.06)">
      <span><b>${esc(p.name)}</b> <span style="color:#8b94aa">won ${esc(when(p.at))}</span></span>
      <span class="pn-dev-rowf">
        <button class="pn-dev-btn green" data-ppgift="${esc(p.name)}"${chosen ? "" : " disabled title=\"Pick the prize pack first\""}>🎁 Gift pack</button>
        <button class="pn-dev-btn" data-ppdone="${esc(p.id)}" title="Already gifted it another way (e.g. on Collector Crypt's own site)">Mark gifted</button>
      </span></div>`;
  const doneRow = (p: Prize) => `<div style="padding:4px 0;color:#8b94aa;font-size:12px">✔ <b style="color:#cfd6e6">${esc(p.name)}</b> · won ${esc(when(p.at))} · gifted ${p.giftedAt ? esc(when(p.giftedAt)) : ""}${p.giftedBy ? ` by ${esc(p.giftedBy)}` : ""}${p.pack ? ` · ${esc(p.pack)}` : ""}</div>`;
  return `<div class="pn-dev-scroll"><div class="pn-dev-cards">
    <div class="pn-dev-card"><h4>🃏 Prize pack</h4>
      <p>1st place in a daily tournament has a 5% chance of winning a Collector Crypt pack. Pick which pack you gift; you pay it from your own wallet, in USDC.</p>
      <select class="pn-dev-input" data-pppack>${options}</select></div>
    <div class="pn-dev-card"><h4>⏳ Waiting to be gifted (${owed.length})</h4>
      <p>"Gift pack" opens the Collector Crypt gift with the winner and the pack filled in. Once the payment goes through, the prize is marked gifted by itself.</p>
      ${owed.length ? owed.map(row).join("") : `<div class="pn-dev-empty">No one is waiting for a pack.</div>`}</div>
    <div class="pn-dev-card"><h4>✔ Gifted (${done.length})</h4>
      ${done.length ? (showDone ? done.map(doneRow).join("") + `<button class="pn-dev-btn" data-ppshow>Hide</button>` : `<button class="pn-dev-btn" data-ppshow>Show</button>`) : `<div class="pn-dev-empty">None yet.</div>`}</div>
  </div></div>`;
}

export function wirePackPrizes(w: HTMLElement, send: Send, repaint: () => void, say: (ok: boolean, text: string) => void, confirmFirst: (key: string, act: () => void) => void, close: () => void) {
  const sel = w.querySelector<HTMLSelectElement>("[data-pppack]");
  if (sel) sel.onchange = () => {
    const p = packs?.find((x) => x.id === sel.value);
    if (!p) return;
    send("dev:packprize:pack", { id: p.id, label: p.label });
    say(true, `Prize pack set to ${p.label}.`);
  };
  w.querySelectorAll<HTMLButtonElement>("[data-ppgift]").forEach((b) => (b.onclick = async () => {
    if (!st?.pack) return say(false, "Pick the prize pack first.");
    const err = await giftPackTo(b.dataset.ppgift!, st.pack);
    if (err) return say(false, err);
    close(); // the gift dialog opens in the game, above where the panel was
  }));
  w.querySelectorAll<HTMLButtonElement>("[data-ppdone]").forEach((b) => (b.onclick = () =>
    confirmFirst(`ppdone:${b.dataset.ppdone}`, () => send("dev:packprize:done", { id: b.dataset.ppdone }))));
  w.querySelectorAll<HTMLButtonElement>("[data-ppshow]").forEach((b) => (b.onclick = () => { showDone = !showDone; repaint(); }));
}
