// Multiplayer chat, rebuilt to match the original game: channel tabs across the
// top (English / Trade / NonEnglish / Clan), a scrolling message list, and a
// bottom bar with a settings gear, the input ("Press Enter to chat"), a Submit
// button and a minimize toggle. Spectators can read but the input is disabled
// (the server also rejects chat from anyone without a player identity).
//
// Coloring (from the original): player NAMES are white by default; the chat
// message text is cyan/blue. Admins get a red name; gold names are reserved for
// a future Game Membership (GM) perk. System / command output uses per-segment
// colors (green totals, blue labels, red command names, etc).

export type ChatColor = "white" | "blue" | "green" | "red" | "gold" | "gray" | "yellow" | "purple" | "pm" | "mod" | "gmod" | "sponsor" | "admin"; // sponsor: a Sponsor's purple name ($1000+ spent); mod: a Moderator's green name, gmod: a Global Moderator's light blue
export interface ChatSeg { t: string; c?: ChatColor; b?: boolean }
export type Channel = "english" | "trade" | "local" | "nonenglish" | "clan";

// Tabs shown across the top. "system" (command output / welcome) is not a tab —
// those lines are always visible regardless of which channel you're viewing.
const TABS: { id: Channel; label: string }[] = [
  { id: "english", label: "English" },
  { id: "trade", label: "Trade" },
  { id: "local", label: "Local" }, // only the players on your map (the original had it too)
  { id: "nonenglish", label: "NonEnglish" },
  { id: "clan", label: "Clan" },
];

let wrap: HTMLDivElement | null = null;
let listEl: HTMLDivElement | null = null;
let inputEl: HTMLInputElement | null = null;
let active: Channel = "english";

/** Focus the chat input (so pressing Enter in the overworld starts typing). */
export function focusChat() { inputEl?.focus(); }
/** Start a whisper to `name` in the chat box ("@name "). */
export function whisperTo(name: string) { if (!inputEl) return; inputEl.value = `@${name} `; inputEl.focus(); }

/** Wipe the chat log — /clearchat. LOCAL ONLY: it empties this player's view, and nothing
 *  is sent to the server. Other players keep every line, and any message that arrives after
 *  this simply starts a fresh log. */
export function clearChat() {
  if (listEl) listEl.replaceChildren();
}

function applyVisibility(row: HTMLElement) {
  const ch = row.dataset.channel;
  row.style.display = ch === "system" || ch === active ? "" : "none";
}

function refilter() {
  if (!listEl) return;
  for (const row of Array.from(listEl.children) as HTMLElement[]) applyVisibility(row);
  listEl.scrollTop = listEl.scrollHeight;
}

function newRow(channel: Channel | "system"): HTMLDivElement {
  const row = document.createElement("div");
  row.className = "pn-chat-msg";
  row.dataset.channel = channel;
  return row;
}

function commit(row: HTMLDivElement) {
  if (!listEl) return;
  applyVisibility(row);
  listEl.appendChild(row);
  while (listEl.children.length > 200) listEl.removeChild(listEl.firstChild!);
  listEl.scrollTop = listEl.scrollHeight;
}

export function createChat(opts: {
  spectator: boolean;
  onSend: (text: string, channel: Channel) => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  if (document.getElementById("pn-chat")) return;
  wrap = document.createElement("div");
  wrap.id = "pn-chat";
  const tabs = TABS.map(
    (t) => `<button class="pn-chat-tab${t.id === "english" ? " active" : ""}" data-ch="${t.id}" type="button">${t.label}</button>`,
  ).join("");
  wrap.innerHTML = `
    <div class="pn-chat-tabs">${tabs}</div>
    <div class="pn-chat-list"></div>
    <div class="pn-chat-settings">
      <div class="pn-chat-settings-title">Chat Settings</div>
      <div class="pn-chat-fonts">
        <button type="button" data-size="0.82rem">Small</button>
        <button type="button" data-size="0.92rem" class="active">Normal</button>
        <button type="button" data-size="1.05rem">Large</button>
      </div>
    </div>
    <div class="pn-chat-bottom">
      <button class="pn-chat-gear" type="button" aria-label="Chat settings">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm9.4 4c0-.5-.05-1-.13-1.47l2.02-1.58-2-3.46-2.39.96a7.4 7.4 0 0 0-2.54-1.47L15.6 2h-4l-.36 2.51a7.4 7.4 0 0 0-2.54 1.47l-2.39-.96-2 3.46 2.02 1.58a7.6 7.6 0 0 0 0 2.94L1.71 14.6l2 3.46 2.39-.96c.74.62 1.6 1.12 2.54 1.47L11 21.6h4l.36-2.51a7.4 7.4 0 0 0 2.54-1.47l2.39.96 2-3.46-2.02-1.58c.08-.48.13-.97.13-1.47z"/></svg>
      </button>
      <input class="pn-chat-input" type="text" maxlength="200"
        placeholder="${opts.spectator ? "Spectators can't chat" : "Press Enter to chat"}"
        ${opts.spectator ? "disabled" : ""}/>
      <button class="pn-chat-submit" type="button" ${opts.spectator ? "disabled" : ""}>Submit</button>
      <button class="pn-chat-min" type="button" aria-label="Minimize chat">–</button>
    </div>`;
  document.body.appendChild(wrap);
  listEl = wrap.querySelector(".pn-chat-list");

  // Channel tabs. Switching retargets where YOUR next message is posted; the
  // input placeholder stays "Press Enter to chat" for every channel.
  wrap.querySelectorAll<HTMLButtonElement>(".pn-chat-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      active = btn.dataset.ch as Channel;
      wrap!.querySelectorAll(".pn-chat-tab").forEach((b) => b.classList.toggle("active", b === btn));
      refilter();
    });
  });

  // Settings gear: toggle the font-size popover.
  const gear = wrap.querySelector(".pn-chat-gear") as HTMLButtonElement;
  const settings = wrap.querySelector(".pn-chat-settings") as HTMLElement;
  gear.addEventListener("click", () => settings.classList.toggle("open"));
  settings.querySelectorAll<HTMLButtonElement>(".pn-chat-fonts button").forEach((b) => {
    b.addEventListener("click", () => {
      if (listEl) listEl.style.fontSize = b.dataset.size!;
      settings.querySelectorAll(".pn-chat-fonts button").forEach((x) => x.classList.toggle("active", x === b));
    });
  });

  // Minimize / restore.
  const minBtn = wrap.querySelector(".pn-chat-min") as HTMLButtonElement;
  minBtn.addEventListener("click", () => {
    const min = wrap!.classList.toggle("minimized");
    minBtn.textContent = min ? "+" : "–";
    if (min) settings.classList.remove("open");
    minBtn.setAttribute("aria-label", min ? "Open chat" : "Minimize chat");
  });

  if (opts.spectator) return;

  const input = wrap.querySelector(".pn-chat-input") as HTMLInputElement;
  inputEl = input;
  const submit = wrap.querySelector(".pn-chat-submit") as HTMLButtonElement;
  const send = () => {
    const t = input.value.trim();
    if (t) opts.onSend(t, active); // post to the currently selected channel
    input.value = "";
  };
  input.addEventListener("focus", opts.onFocus);
  input.addEventListener("blur", opts.onBlur);
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); // keep keystrokes out of the Phaser game
    if (e.key === "Enter") { send(); input.blur(); }
    else if (e.key === "Escape") { input.value = ""; input.blur(); }
  });
  // Submit keeps focus so you can fire off several lines in a row.
  submit.addEventListener("mousedown", (e) => e.preventDefault());
  submit.addEventListener("click", () => { send(); input.focus(); });
}

/** A normal (broadcast) player message: colored name + cyan message text. */
export function addChatMessage(name: string, text: string, color: ChatColor = "white", channel: Channel | "system" = "english") {
  if (!listEl) return;
  const row = newRow(channel);
  const n = document.createElement("span");
  n.className = "pn-chat-name pn-c-" + color;
  n.textContent = name + ":";
  row.appendChild(n);
  const body = document.createElement("span");
  body.className = "pn-msg-body";
  body.textContent = " " + text;
  row.appendChild(body);
  commit(row);
}

/** A system / command-output line built from colored segments (no name). */
export function addSystemLine(segs: ChatSeg[], channel: Channel | "system" = "system") {
  if (!listEl) return;
  const row = newRow(channel);
  for (const s of segs) {
    const sp = document.createElement("span");
    sp.className = "pn-c-" + (s.c ?? "blue");
    if (s.b) sp.style.fontWeight = "700";
    sp.textContent = s.t;
    row.appendChild(sp);
  }
  commit(row);
}
