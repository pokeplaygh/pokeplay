// The /winners window: who won the latest events (server eventwinners.ts). Names only.
import { openWindow } from "./ui";

export interface EventWin { at: number; event: string; winner: string; what?: string; where?: string; pack?: number }
const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const icon = (ev: string) => (/fishing/i.test(ev) ? "🎣" : /gold rush/i.test(ev) ? "⛏" : /tournament/i.test(ev) ? "🏆" : "⭐");
const when = (at: number) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

let root: HTMLElement | null = null;
let filter = "all";
/** A tournament's rare bonus ("bonus: a Collector Crypt pack"): shown as the prize. */
const bonusOf = (w: EventWin) => { const m = /^bonus: (?:an? |the )?(.+)$/i.exec(w.what ?? ""); return m ? m[1] : ""; };

function rows(list: EventWin[]): string {
  const shown = list.filter((w) => filter === "all" || (filter === "tour" ? /tournament/i.test(w.event) : filter === "fish" ? /fishing/i.test(w.event) : /gold rush/i.test(w.event)));
  if (!shown.length) return `<div class="pn-wins-none">${list.length ? "No winners of that event yet." : "Nobody has won an event yet. The first one could be you."}</div>`;
  return shown.map((w) => `<div class="pn-wins-row">
      <span class="pn-wins-ic">${icon(w.event)}</span>
      <div class="pn-wins-main"><b>${esc(w.winner)}</b><small>${esc(w.event)}${w.where ? ` · ${esc(w.where)}` : ""}${w.what && !bonusOf(w) ? ` · ${esc(w.what)}` : ""}</small></div>
      <div class="pn-wins-side">${w.pack ? `<i>$${w.pack} pack</i>` : bonusOf(w) ? `<i>${esc(bonusOf(w))}</i>` : ""}<small>${esc(when(w.at))}</small></div>
    </div>`).join("");
}

/** Open the window (empty until the list arrives), or fill it when it does. */
export function showWinnersBox(list: EventWin[] | null): void {
  if (list === null) filter = "all";
  if (!root || !root.isConnected) {
    if (list !== null && !root) return; // the answer to a window that was closed meanwhile
    const tabs: [string, string][] = [["all", "All"], ["fish", "Fishing Contest"], ["gold", "Gold Rush"], ["tour", "Tournaments"]];
    root = openWindow(`<div class="pn-window pn-wins">
        <div class="pn-titlebar"><span class="pn-title">Past Winners</span><button class="pn-close" data-close></button></div>
        <div class="pn-content pn-wins-body">
          <div class="pn-wins-tabs">${tabs.map(([k, l]) => `<button data-f="${k}" class="${k === filter ? "on" : ""}">${l}</button>`).join("")}</div>
          <div class="pn-wins-list"><div class="pn-wins-none">Loading…</div></div>
        </div>
      </div>`, { onBgClick: true });
  }
  const box = root;
  if (list) (box as any)._wins = list;
  const have: EventWin[] | undefined = (box as any)._wins;
  const paint = () => { if (have || (box as any)._wins) box.querySelector<HTMLElement>(".pn-wins-list")!.innerHTML = rows((box as any)._wins); };
  box.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => (b.onclick = () => {
    filter = b.dataset.f!;
    box.querySelectorAll<HTMLElement>("[data-f]").forEach((x) => x.classList.toggle("on", x === b));
    paint();
  }));
  paint();
}
