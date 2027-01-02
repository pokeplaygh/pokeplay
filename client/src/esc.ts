// The ONE HTML-escape helper (security review 2026-12-19: it was copied into 18 files, and half the
// copies let a single quote through). Everything that is not fixed text goes through this before it
// is put into innerHTML: in text, and in a double- or single-quoted attribute.
const MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v: unknown): string => String(v ?? "").replace(/[&<>"']/g, (c) => MAP[c]);

/** Redraw a window that rebuilds its whole HTML. Only the first draw plays the opening animation:
 *  these windows are drawn once when opened and again a moment later when the server's data arrives,
 *  and the animation playing twice looked like the window opening twice (the owner, 2026-12-24). */
export function redraw(el: HTMLElement, html: string): void {
  const again = el.dataset.drawn === "1";
  el.innerHTML = html;
  el.dataset.drawn = "1";
  el.classList.toggle("pn-drawn", again);
}
