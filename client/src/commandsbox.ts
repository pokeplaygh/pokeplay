// The /commands window: every command a trainer can use, in groups, with a search box.
// commands.ts builds the list (from its own table, so the two cannot drift); this only draws it.
import { openWindow } from "./ui";

export interface CommandGroup { title: string; rows: [string, string][] }
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function showCommandsBox(groups: CommandGroup[], admin: [string, string][] = []): void {
  const all: (CommandGroup & { admin?: boolean })[] = [...groups, ...(admin.length ? [{ title: "Admin", rows: admin, admin: true }] : [])];
  openWindow(`<div class="pn-window pn-cmds">
      <div class="pn-titlebar"><span class="pn-title">Commands</span><button class="pn-close" data-close></button></div>
      <div class="pn-content pn-cmds-body">
        <div class="pn-cmds-list">
          ${all.map((g) => `<section class="pn-cmds-sec${g.admin ? " admin" : ""}"><h5>${esc(g.title)}</h5>
            ${g.rows.map(([c, d]) => `<div class="pn-cmds-row" data-k="${esc((c + " " + d).toLowerCase())}"><code>${esc(c)}</code><span>${esc(d)}</span></div>`).join("")}
          </section>`).join("")}
        </div>
      </div>
    </div>`, { onBgClick: true });
}
