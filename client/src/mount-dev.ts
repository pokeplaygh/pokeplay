// Admin-only LAND-mount origin tuner. A small in-game panel that appears while an
// admin has a LAND mount equipped: it live-adjusts the rendered origin — oy
// (vertical) and ox (horizontal) — visual only (no manifest write, no deploy) so
// you can dial in values, read them off, and pass them back to bake into
// export_mounts.py (LAND_SIG_OY/LAND_OY + LAND_SIG_OX/LAND_OX).
//
// Surf mounts are intentionally excluded (frozen). Self-contained DOM + inline
// styles so it never touches ui.ts / ui.css. Draggable + minimizable, with the
// position/minimized state persisted to localStorage.
import type { MountDef } from "./mount";

const DIRS: [string, number[]][] = [
  ["D", [0, 1, 2]], ["U", [3, 4, 5]], ["L", [6, 7, 8]], ["R", [9, 10, 11]],
];

/** Per-direction signature (matches export_mounts.land_sig): the key into LAND_SIG_OY. */
export function landSig(def: MountDef): string {
  const b = new Set(def.base), f = new Set(def.front);
  return DIRS.map(([lab, cells]) => {
    const hb = cells.some((c) => b.has(c)), hf = cells.some((c) => f.has(c));
    return `${lab}=${hb && hf ? "BF" : hb ? "B" : hf ? "F" : "-"}`;
  }).join(" ");
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const POS_KEY = "pp_oytuner"; // persisted {left, top, min}

interface TunerHooks { onOy: (oy: number) => void; onOx: (ox: number) => void; onOver: (over: boolean) => void }

export class MountOyTuner {
  private el: HTMLDivElement;
  private body!: HTMLDivElement;
  private minBtn!: HTMLButtonElement;
  private nameEl!: HTMLDivElement;
  private sigEl!: HTMLDivElement;
  private overEl!: HTMLInputElement;
  private curName = ""; // mount currently shown in the panel
  private minimized = false;
  // per-axis state: manifest baseline + current live value + its value <span>
  private oy = { manifest: 0, live: 0, el: null as HTMLSpanElement | null };
  private ox = { manifest: 0, live: 0, el: null as HTMLSpanElement | null };

  constructor(private hooks: TunerHooks) {
    this.el = document.createElement("div");
    Object.assign(this.el.style, {
      position: "fixed", right: "12px", top: "96px", zIndex: "99999",
      background: "rgba(20,22,28,0.92)", color: "#e8e8ea", font: '12px/1.4 "Baloo 2",system-ui,sans-serif',
      borderRadius: "10px", border: "1px solid #3a3f4b",
      boxShadow: "0 4px 16px rgba(0,0,0,.4)", display: "none", minWidth: "250px", userSelect: "none",
    });
    this.el.innerHTML = `
      <div data-head style="display:flex;align-items:center;gap:8px;padding:8px 10px;cursor:move;border-bottom:1px solid #3a3f4b">
        <span style="font-weight:700;color:#ffd84a">🛠 Mount tuner</span>
        <span style="opacity:.55;font-weight:400;font-size:11px">admin</span>
        <button data-min title="minimize" style="margin-left:auto;background:#2b3140;color:#e8e8ea;border:1px solid #444b5a;border-radius:5px;width:22px;height:20px;cursor:pointer;font:12px monospace;line-height:1">▁</button>
      </div>
      <div data-body style="padding:8px 10px 10px">
        <div data-name style="font-weight:600"></div>
        <div data-sig style="opacity:.75;font-size:11px;margin:1px 0 8px"></div>
        <div data-rows></div>
        <label style="display:flex;align-items:center;gap:6px;margin-top:6px;cursor:pointer">
          <input data-over type="checkbox" style="cursor:pointer"> <span>mount over rider (occlude character)</span>
        </label>
        <div style="display:flex;gap:4px;margin-top:8px">
          <button data-reset style="background:#2b3140;color:#e8e8ea;border:1px solid #444b5a;border-radius:6px;padding:4px 8px;cursor:pointer;font:11px monospace">reset</button>
          <button data-copy style="background:#2b3140;color:#e8e8ea;border:1px solid #444b5a;border-radius:6px;padding:4px 8px;cursor:pointer;font:11px monospace">copy</button>
        </div>
        <div style="opacity:.6;font-size:10.5px;margin-top:7px;max-width:250px">
          oy = vertical (↓ lower = higher) · ox = horizontal.<br>
          Category → <code>LAND_SIG_*</code> · this mount → <code>LAND_*</code>. Visual only — not saved.
        </div>
      </div>`;
    const head = this.el.querySelector("[data-head]") as HTMLDivElement;
    this.body = this.el.querySelector("[data-body]")!;
    this.minBtn = this.el.querySelector("[data-min]")!;
    this.nameEl = this.el.querySelector("[data-name]")!;
    this.sigEl = this.el.querySelector("[data-sig]")!;
    const rows = this.el.querySelector("[data-rows]") as HTMLDivElement;
    this.oy.el = this.buildAxisRow(rows, "oy", (v) => this.set(this.oy, v, this.hooks.onOy));
    this.ox.el = this.buildAxisRow(rows, "ox", (v) => this.set(this.ox, v, this.hooks.onOx));

    (this.el.querySelector("[data-reset]") as HTMLButtonElement).onclick = (e) => {
      this.set(this.oy, this.oy.manifest, this.hooks.onOy);
      this.set(this.ox, this.ox.manifest, this.hooks.onOx);
      (e.currentTarget as HTMLElement).blur();
    };
    (this.el.querySelector("[data-copy]") as HTMLButtonElement).onclick = (e) => {
      navigator.clipboard?.writeText(`ox=${this.ox.live.toFixed(3)} oy=${this.oy.live.toFixed(3)}`).catch(() => {});
      (e.currentTarget as HTMLElement).blur();
    };
    this.overEl = this.el.querySelector("[data-over]")!;
    this.overEl.onchange = () => this.hooks.onOver(this.overEl.checked);
    this.minBtn.onclick = (e) => { e.stopPropagation(); this.setMinimized(!this.minimized); this.minBtn.blur(); };
    this.makeDraggable(head);
    document.body.appendChild(this.el);
    this.restoreState();
  }

  /** One labelled row: "<label> <value> [−.02][−.01][−.005][+.005][+.01][+.02]". */
  private buildAxisRow(parent: HTMLDivElement, label: string, apply: (v: number) => void): HTMLSpanElement {
    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "5px", marginBottom: "5px", flexWrap: "wrap" });
    const lbl = document.createElement("span"); lbl.textContent = label;
    Object.assign(lbl.style, { opacity: ".7", width: "16px" });
    const val = document.createElement("span");
    Object.assign(val.style, { fontWeight: "700", fontSize: "14px", color: "#7fd1ff", minWidth: "46px", textAlign: "center" });
    row.append(lbl, val);
    const mk = (text: string, d: number) => {
      const b = document.createElement("button");
      b.textContent = text;
      Object.assign(b.style, { background: "#2b3140", color: "#e8e8ea", border: "1px solid #444b5a", borderRadius: "6px", padding: "3px 6px", cursor: "pointer", font: "11px monospace" });
      b.onclick = (e) => { apply(parseFloat(val.dataset.live || "0") + d); (e.currentTarget as HTMLElement).blur(); };
      row.appendChild(b);
    };
    for (const d of [-0.02, -0.01, -0.005]) mk(d.toString(), d);
    for (const d of [0.005, 0.01, 0.02]) mk("+" + d, d);
    parent.appendChild(row);
    return val;
  }

  private set(axis: { manifest: number; live: number; el: HTMLSpanElement | null }, v: number, hook: (n: number) => void) {
    axis.live = round3(Math.max(0, Math.min(1.2, v)));
    if (axis.el) { axis.el.textContent = axis.live.toFixed(3); axis.el.dataset.live = String(axis.live); }
    hook(axis.live);
  }

  private makeDraggable(handle: HTMLElement) {
    let off: { x: number; y: number } | null = null;
    handle.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      off = { x: e.clientX - this.el.offsetLeft, y: e.clientY - this.el.offsetTop };
      this.el.style.left = this.el.offsetLeft + "px";
      this.el.style.top = this.el.offsetTop + "px";
      this.el.style.right = "auto";
      e.preventDefault();
    });
    window.addEventListener("mousemove", (e) => {
      if (!off) return;
      this.el.style.left = Math.max(0, Math.min(window.innerWidth - 40, e.clientX - off.x)) + "px";
      this.el.style.top = Math.max(0, Math.min(window.innerHeight - 28, e.clientY - off.y)) + "px";
    });
    window.addEventListener("mouseup", () => { if (off) { off = null; this.saveState(); } });
  }

  private setMinimized(min: boolean) {
    this.minimized = min;
    this.body.style.display = min ? "none" : "block";
    this.minBtn.textContent = min ? "▢" : "▁";
    this.minBtn.title = min ? "expand" : "minimize";
    (this.el.querySelector("[data-head]") as HTMLElement).style.borderBottom = min ? "none" : "1px solid #3a3f4b";
    this.saveState();
  }

  private saveState() {
    try {
      localStorage.setItem(POS_KEY, JSON.stringify({ left: this.el.style.left || null, top: this.el.style.top || null, min: this.minimized }));
    } catch { /* ignore */ }
  }

  private restoreState() {
    try {
      const s = JSON.parse(localStorage.getItem(POS_KEY) || "{}");
      if (s.left && s.top) { this.el.style.left = s.left; this.el.style.top = s.top; this.el.style.right = "auto"; }
      if (s.min) this.setMinimized(true);
    } catch { /* ignore */ }
  }

  /** Drive from the scene each frame: active LAND mount def + its current effective
   *  oy/ox (or undefined to hide — no mount, surfing, or a surf mount). */
  sync(def: MountDef | undefined, manifestOy: number, manifestOx: number) {
    if (!def || def.surf) { this.el.style.display = "none"; this.curName = ""; return; }
    this.el.style.display = "block";
    if (def.name === this.curName) return; // same mount — leave the live values alone
    this.curName = def.name;
    this.nameEl.textContent = def.name;
    this.sigEl.textContent = landSig(def);
    this.overEl.checked = false; // renderer resets over-rider per mount; match the UI
    this.oy.manifest = round3(manifestOy);
    this.ox.manifest = round3(manifestOx);
    this.set(this.oy, this.oy.manifest, this.hooks.onOy);
    this.set(this.ox, this.ox.manifest, this.hooks.onOx);
  }
}
