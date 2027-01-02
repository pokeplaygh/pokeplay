// Dev Panel → 🃏 Pack Prizes (admins only). A tournament winner's 5% bonus is a Collector Crypt pack
// (shared tournament.ts TOUR_PACK). The server can't pay one, so it records the win as owed (server
// packprizes.ts) and this tab lists them. The admin picks the prize pack once, then "Gift pack" opens
// the ordinary Collector Crypt gift dialog with the winner and that pack filled in; the admin approves
// the USDC in their own wallet, and the server marks the prize gifted when Collector Crypt takes it.
import { packChoices, giftPackTo } from "./ccpacks";

interface Prize { id: string; name: string; at: number; status: "owed" | "gifted"; giftedAt?: number; giftedBy?: string; pack?: string; event?: string; usd?: number; note?: string; stuck?: boolean; tries?: number }
/** `auto`: the PLAY wallet's key is installed, so the game sends prizes and Dev Panel gifts by itself (server packsend.ts). */
interface State { prizes: Prize[]; pack: string; owed: number; auto: boolean }
type Send = (type: string, m?: Record<string, unknown>) => void;

let st: State | null = null;
let packs: { id: string; label: string; price: number }[] | null = null;
let packErr = "";
let loadingPacks = false;
let showDone = false;

import { esc } from "./esc";
import { packGiftMessage } from "@pn/shared";
import { TEST_BUILD } from "./testbuild";

/** Ask the connected wallet to sign a message built for its own address; base64, or null if refused. */
async function approveInWallet(text: (wallet: string) => string): Promise<string | null> {
  const w = window as any;
  const p = (TEST_BUILD && w.__ppTestWallet) || (w.phantom?.solana?.isPhantom ? w.phantom.solana : null) || (w.solflare?.isSolflare ? w.solflare : null) || w.solana;
  const wallet = p?.publicKey?.toString();
  if (!wallet || !p.signMessage) return null;
  try {
    const res = await p.signMessage(new TextEncoder().encode(text(wallet)), "utf8");
    const bytes: Uint8Array = res?.signature ?? res;
    return bytes?.length ? btoa(String.fromCharCode(...bytes)) : null;
  } catch { return null; } // refused in the wallet
}
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function onPackPrizes(m: State) {
  if (!m || !Array.isArray(m.prizes)) return;
  st = { prizes: m.prizes, pack: String(m.pack ?? ""), owed: m.owed | 0, auto: !!(m as any).auto };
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
      <span><b>${esc(p.name)}</b> <span style="color:#8b94aa">${esc(p.event ?? "Tournament")}${p.usd ? ` · $${p.usd} pack` : ""} · won ${esc(when(p.at))}</span>${p.note && p.note !== "sending" ? `<br/><small style="color:${p.stuck ? "#ff8a80" : "#d6b25e"}">${p.stuck ? "⚠ " : ""}${esc(p.note)}</small>` : ""}</span>
      <span class="pn-dev-rowf">
        <button class="pn-dev-btn green" data-ppgift="${esc(p.name)}"${chosen ? "" : " disabled title=\"Pick the prize pack first\""}>🎁 Gift pack</button>
        <button class="pn-dev-btn" data-ppdone="${esc(p.id)}" title="Already gifted it another way (e.g. on Collector Crypt's own site)">Mark gifted</button>
      </span></div>`;
  const doneRow = (p: Prize) => `<div style="padding:4px 0;color:#8b94aa;font-size:12px">✔ <b style="color:#cfd6e6">${esc(p.name)}</b> · won ${esc(when(p.at))} · gifted ${p.giftedAt ? esc(when(p.giftedAt)) : ""}${p.giftedBy ? ` by ${esc(p.giftedBy)}` : ""}${p.pack ? ` · ${esc(p.pack)}` : ""}</div>`;
  return `<div class="pn-dev-scroll"><div class="pn-dev-cards">
    <div class="pn-dev-card${st.auto ? " live" : ""}"><div class="pn-dev-cardh"><h4>🤖 Automatic sending</h4><span class="pn-dev-pill${st.auto ? " on" : ""}">${st.auto ? "● On" : "○ Off"}</span></div>
      <p>${st.auto
        ? "The PLAY wallet pays. The Fishing Contest's and the Gold Rush's winner each get a $50 pack by themselves, and so do tournament pack winners (the pack picked below). A prize is tried three times, ten minutes apart; after that it waits here."
        : "The PLAY wallet's key is not installed on this server, so nothing is sent by itself: gift the prizes below from your own wallet."}</p></div>
    <div class="pn-dev-card"><h4>🎁 Gift a pack</h4>
      <p>Send any trainer a pack from the PLAY wallet. Everyone sees it in chat, and it is listed on the website's Token page.</p>
      <div class="pn-dev-rowf"><input class="pn-dev-input" data-ppname placeholder="Trainer name"/><input class="pn-dev-input w70" data-ppcount type="number" min="1" max="5" value="1" title="How many (1-5)"/></div>
      <div class="pn-dev-rowf"><select class="pn-dev-input" data-ppwhich>${options}</select><button class="pn-dev-btn green" data-ppsend${st.auto ? "" : " disabled title=\"The PLAY wallet's key is not installed here\""}>Send</button></div></div>
    <div class="pn-dev-card"><h4>🎬 A pack for filming</h4>
      <p>Puts a pack in your own Inbox, shown as a gift from PokePlay, so you can film opening it. Nothing is paid, nobody else sees it, and the card it shows is not really yours.</p>
      <div class="pn-dev-rowf"><select class="pn-dev-input" data-ppfilm>${options}</select><button class="pn-dev-btn green" data-ppfilmgo>Put in my Inbox</button></div></div>
    <div class="pn-dev-card"><h4>🃏 Tournament prize pack</h4>
      <p>1st place in a tournament has a 5% chance of winning a Collector Crypt pack. Pick which pack that is; with none picked, it is the $50 pack.</p>
      <select class="pn-dev-input" data-pppack>${options}</select></div>
    <div class="pn-dev-card"><h4>⏳ Waiting to be gifted (${owed.length})</h4>
      <p>${st.auto ? "These are sent by themselves within a minute or two. One that stays here could not be sent: the reason is under it." : "\"Gift pack\" opens the Collector Crypt gift with the winner and the pack filled in."} "Gift pack" pays from your own wallet instead; once the payment goes through, the prize is marked gifted by itself.</p>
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
  const sendBtn = w.querySelector<HTMLButtonElement>("[data-ppsend]");
  if (sendBtn) sendBtn.onclick = () => {
    const name = w.querySelector<HTMLInputElement>("[data-ppname]")?.value.trim() ?? "";
    const id = w.querySelector<HTMLSelectElement>("[data-ppwhich]")?.value ?? "";
    const count = Math.max(1, Math.min(5, Math.floor(Number(w.querySelector<HTMLInputElement>("[data-ppcount]")?.value) || 1)));
    const p = packs?.find((x) => x.id === id);
    if (!name) return say(false, "Type the trainer's name.");
    if (!p) return say(false, "Pick the pack.");
    // Real money: asked twice. The button itself turns into the question (no repaint: that would empty the form).
    const key = `${name}|${id}|${count}`;
    if (sendBtn.dataset.sure !== key) {
      sendBtn.dataset.sure = key;
      sendBtn.textContent = `Sure? $${(p.price * count).toLocaleString("en-US")} to ${name}`;
      setTimeout(() => { if (sendBtn.dataset.sure === key) { delete sendBtn.dataset.sure; sendBtn.textContent = "Send"; } }, 5000);
      return;
    }
    delete sendBtn.dataset.sure; sendBtn.textContent = "Send";
    // And approved in the admin's own wallet (the owner, 2026-12-27): a message to sign, which
    // names the pack, the trainer and the count. It costs nothing; the PLAY wallet pays.
    void (async () => {
      const shown = `${p.label} ($${(p.price * count).toLocaleString("en-US")})`, ts = Date.now();
      sendBtn.disabled = true;
      say(true, "Approve the gift in your wallet…");
      const signed = await approveInWallet((wallet) => packGiftMessage(wallet, name, id, count, shown, ts));
      sendBtn.disabled = false;
      if (!signed) return say(false, "Not sent: the gift was not approved in your wallet.");
      send("dev:packgift", { name, id, count, shown, ts, sig: signed });
      say(true, `Sending ${name} ${count} x ${p.label}…`);
    })();
  };
  const film = w.querySelector<HTMLButtonElement>("[data-ppfilmgo]");
  if (film) film.onclick = () => {
    const id = w.querySelector<HTMLSelectElement>("[data-ppfilm]")?.value ?? "";
    if (!id) return say(false, "Pick the pack.");
    send("dev:showpack", { id });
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
