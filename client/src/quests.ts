// The quest engine. Four NPCs in the map data carry a `questId` and an `npcQuest<N>` customFunction
// that the original never shipped on the client: its quest logic ran on the SmartFoxServer side and
// is lost with it. What survives of the original is the SHAPE, not the content:
//
//   - `MapNpc.questId` + `customFunction: npcQuest0..3` on four NPCs: Milo (Viridian Forest),
//     James (Mt Moon Main 2, 48,10), Don (Altering Cave) and Flannery (Stark Mountain Volcano).
//   - `PlayerQuestData { questId, progress, data1, data2 }` — a per-quest progress counter.
//   - Map conditions `BeatEventQuest` (25) and `HasBeatenQuest` (29) keyed by a quest name, which
//     state.ts already reads off the `quest:<name>` flag. Completing a quest here sets that flag.
//
// So the engine keeps the original's data model (a counter per quest, a flag when it is beaten).
// The GOALS AND REWARDS are the original's, from its forum guide's Quests section (shared
// quests.ts quotes it). The dialogue is ours: the notes below are what each NPC's own map lines
// gave to write it from.
//
//   0  Bug Catcher Milo, Viridian Forest      — his dialogue is EMPTY in the map data; a bug-catching
//                                               quest is the only thing a Bug Catcher in that forest
//                                               with a questId can be asking for.
//   1  Explorer James, Mt Moon Main 2         — his NPC was deleted from the recovered maps; the
//                                               original's forum guide still documents him ("Find the
//                                               Explorer's Notes", a 1/50 drop in Mt Moon, for $2,000
//                                               and 15 Ultra Balls), so he is put back from that.
//   2  Scientist Don, Altering Cave           — "in the middle of doing some research... would you
//                                               like to help? I'll reward you". The cave's roster
//                                               changes daily, so his research does too: a DAILY quest.
//   3  Flannery, Stark Mountain Volcano       — "the rare Pokemon... a magma-like body and sharp
//                                               claws... too many strong pokemon in the way". That is
//                                               Heatran, which had no spawn in this game at all. Clear
//                                               the mountain for her and it appears in the Chamber
//                                               (for a Sinnoh Champion — the legendary rule still holds).
//
// ★ THE SERVER KEEPS THE COUNT AND PAYS THE REWARD (server/src/quests.ts). Progress moves when a wild
// battle the server ran ends, and comes back on that battle's result; accepting and handing in are
// requests the server answers. `player.quests` is a MIRROR of the server's record: this file never
// advances it on its own, and the server ignores the copy the client saves. The rules themselves
// (goal, count, reward) live in shared/src/quests.ts; what is here is who says what.
import { QUEST_RULES, QUESTS_OPEN, questDayOf, questPhaseOf, type QuestBook, type QuestProgress, type QuestRule } from "@pn/shared";
import { player, addItem, setFlag, hasFlag, scheduleSave, serverNow } from "./state";
import type { ChatSeg } from "./chat";
import { redraw } from "./esc";

export type { QuestGoal, QuestProgress } from "@pn/shared";

export interface QuestDef extends QuestRule {
  fn: string;            // the NPC's customFunction in the map data
  title: string;
  giver: string;
  where: string;
  offer: string[];       // said after the NPC's own map dialogue, when the quest is offered
  ask: string;           // the Yes/No prompt
  progress: string[];    // while active — {n} and {count} are substituted
  complete: string[];    // when the goal is met and the player comes back
  after: () => string[]; // once it is done (daily: done for today)
}

/** The rule for a quest id (goal, count, reward), from the table the server works from. */
const rule = (id: number): QuestRule => QUEST_RULES.find((q) => q.id === id)!;

export const QUESTS: QuestDef[] = [
  {
    ...rule(0), fn: "npcQuest0", title: "Milo's Bug Collection", giver: "Bug Catcher Milo", where: "Viridian Forest",
    offer: [
      "I'm Milo! I want to study the bugs of this forest, but there are far too many of them about.",
      "Could you defeat 15 Caterpie and 15 Weedle for me? Catching them counts too.",
    ],
    ask: "Help Milo thin out the Caterpie and Weedle?",
    progress: [
      "How's it going? Caterpie: {p0} of 15. Weedle: {p1} of 15.",
      "They're all over the forest. Keep at it!",
    ],
    complete: [
      "15 Caterpie and 15 Weedle? Amazing, now I can get some studying done!",
      "Here, take these Great Balls and a little money for your trouble.",
    ],
    after: () => ["Thanks again for the help! My collection's looking great."],
  },
  {
    ...rule(1), fn: "npcQuest1", title: "James's Lost Notes", giver: "Explorer James", where: "Mt Moon",
    offer: [
      "I'm James, an explorer. I was mapping these caves when a wild Pokemon ran off with my notes!",
      "One of the Pokemon in Mt Moon must still have them. Could you find my Explorer's Notes?",
    ],
    ask: "Help James find his Explorer's Notes?",
    progress: [
      "No luck yet? One of the wild Pokemon in Mt Moon has my notes. Keep battling them!",
    ],
    complete: [
      "My notes! You found them! Months of work, and not a page missing.",
      "Please, take these Ultra Balls and a little money for your trouble.",
    ],
    after: () => ["Thanks to you my map of Mt Moon is finished. Safe travels!"],
  },
  {
    ...rule(2), fn: "npcQuest2", title: "Don's Field Research", giver: "Scientist Don", where: "Altering Cave",
    offer: [
      "The Pokemon in this cave change every single day, and I'm collecting DNA samples from the rare ones.",
      "Catch 10 Rare or rarer Pokemon in here today and I'll make it worth your while.",
    ],
    ask: "Help Don with today's research?",
    progress: ["Still collecting? You've brought me {n} of {count} samples today. Only Rare Pokemon or rarer will do."],
    complete: [
      "Ten samples! This is exactly what my research needed.",
      "Take this Elite Token and some money as thanks. Come back tomorrow, the roster will have changed by then.",
    ],
    after: () => ["That's all I need for today. The roster changes tomorrow, come back then!"],
  },
  {
    ...rule(3), fn: "npcQuest3", title: "Flannery's Search", giver: "Flannery", where: "Stark Mountain Volcano",
    offer: [
      "Could you clear the way for me? The Elite Pokemon here are the worst of it. Defeat 5 Elite Pokemon in Stark Mountain today and the path to its lair should stay open.",
    ],
    ask: "Help Flannery clear the Elite Pokemon out of Stark Mountain?",
    progress: ["Keep at it! {n} of {count} Elite Pokemon cleared today. They are no joke."],
    complete: [
      "You cleared them? Then the path is open!",
      "I saw it slip into the chamber, deep inside the mountain. Heatran... it's yours to find.",
      "Take these as thanks. There will be more of them tomorrow, so come back then.",
    ],
    after: () => hasFlag("beatSinnohE4")
      ? ["Heatran is somewhere in the chamber. Good luck, and be careful in there!"]
      : ["The path is open, but Heatran only shows itself to a Sinnoh Champion. Beat the Elite Four first!"],
  },
];

export const questFor = (fn?: string | null): QuestDef | undefined => (fn ? QUESTS.find((q) => q.fn === fn) : undefined);

/** The server day, yyyy-mm-dd. ★ SERVER-OWNED CLOCK: a daily quest must not be reset by a player's
 *  own clock, so this reads the server's time (the same rule as every other timer in the game). */
export const questDay = () => questDayOf(serverNow());

const flagOf = (q: QuestDef) => `quest:${q.id}`;

export const questState = (q: QuestDef): QuestProgress | undefined => player.quests?.[String(q.id)];

/** Where the player stands with this quest right now. A daily quest that was finished on an earlier
 *  server day is "new" again, so its NPC offers it afresh. */
export function questPhase(q: QuestDef): "new" | "active" | "ready" | "done" {
  return questPhaseOf(q, questState(q), serverNow());
}

/** Adopt the server's quest record. Returns a chat line for every quest whose count just went up
 *  (a wild battle's result carries the record when it moved one). */
export function applyQuestBook(book: QuestBook | undefined | null): ChatSeg[][] {
  if (!book || typeof book !== "object") return [];
  const before = player.quests ?? {};
  const out: ChatSeg[][] = [];
  for (const q of QUESTS) {
    const was = before[String(q.id)], now = book[String(q.id)];
    if (!now || now.status !== "active") continue;
    const from = was && was.status === "active" && was.day === now.day && was.at === now.at ? was.n : 0;
    if (now.n <= from) continue;
    const g = q.goal;
    out.push(now.n >= g.count
      ? [{ t: `${q.title}: ${g.count}/${g.count}. Return to ${q.giver} in ${q.where}!`, c: "gold" }]
      : [{ t: `${q.title}: ${now.n}/${g.count}`, c: "green" }]);
  }
  player.quests = { ...book };
  scheduleSave();
  return out;
}

/** The server accepted a finished quest and paid `reward` into the stored bag: mirror the items,
 *  and set the `quest:<id>` flag that the map conditions BeatEventQuest / HasBeatenQuest read. */
export function questPaid(q: QuestDef, book: QuestBook, reward: { item: string; qty: number }[]) {
  for (const r of reward) addItem(r.item, r.qty);
  applyQuestBook(book);
  setFlag(flagOf(q));
  scheduleSave();
}

export const questLines = (q: QuestDef, lines: string[]) => {
  const n = Math.min(questState(q)?.n ?? 0, q.goal.count);
  const parts = questState(q)?.parts ?? [];
  return lines.map((l) => l.replace(/\{n\}/g, String(n)).replace(/\{count\}/g, String(q.goal.count)).replace(/\{p(\d)\}/g, (_m, i) => String(parts[+i] ?? 0)));
};

/** The /quests command: every quest the player has touched, and where to find the rest. */
export function questSummary(): ChatSeg[][] {
  if (!QUESTS_OPEN) return [[{ t: "Quests are closed while they are being reworked.", c: "gray" }]];
  const lines: ChatSeg[][] = [[{ t: "Quests:", c: "green" }]];
  for (const q of QUESTS) {
    const phase = questPhase(q);
    const s = questState(q);
    const status =
      phase === "done" ? (q.repeat === "daily" ? "done for today" : "done")
      : phase === "ready" ? `${q.goal.count}/${q.goal.count}, return to ${q.giver}`
      : phase === "active" ? `${s?.n ?? 0}/${q.goal.count}`
      : q.repeat === "daily" && s ? "available again today" : "not started";
    const colour: ChatSeg["c"] = phase === "done" ? "gray" : phase === "ready" ? "gold" : phase === "active" ? "white" : "gray";
    lines.push([
      { t: q.title, c: "blue" },
      { t: ` (${q.giver}, ${q.where}${q.repeat === "daily" ? ", daily" : ""}): `, c: "gray" },
      { t: status, c: colour },
    ]);
    if (phase === "active" || phase === "new") lines.push([{ t: `   ${q.goal.label}`, c: "gray" }]);
  }
  return lines;
}

// --- the Quest Log window (2026-12-09; the original had none: its quests were told in chat) ------
let logWin: HTMLDivElement | null = null;
const escQ = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function questCard(q: QuestDef): string {
  const phase = questPhase(q);
  const st = questState(q);
  const n = phase === "ready" || phase === "done" ? q.goal.count : Math.min(st?.n ?? 0, q.goal.count);
  const pct = Math.round((n / Math.max(1, q.goal.count)) * 100);
  const chip = phase === "done" ? (q.repeat === "daily" ? "✔ Done for today" : "✔ Complete")
    : phase === "ready" ? `★ Return to ${q.giver}!` : phase === "active" ? "In progress" : q.repeat === "daily" && st ? "Available again" : "Not started";
  const reward = [...q.reward.map((r) => `${r.qty}× ${r.item.replace(/ \(untradeable\)$/, "")}`), ...(q.money ? [`₽${q.money.toLocaleString("en-US")}`] : [])].join(" · ");
  return `<div class="pn-ql-card pn-ql-${phase}">
      <div class="pn-ql-top"><b>${escQ(q.title)}</b>${q.repeat === "daily" ? `<span class="pn-ql-daily">DAILY</span>` : ""}<span class="pn-ql-chip">${chip}</span></div>
      <div class="pn-ql-who">📍 ${escQ(q.giver)} · ${escQ(q.where)}</div>
      ${phase === "done" ? "" : `<div class="pn-ql-goal">🎯 ${escQ(q.goal.label)}</div>
      <div class="pn-ql-bar"><div style="width:${pct}%"></div><span>${n} / ${q.goal.count}</span></div>`}
      <div class="pn-ql-reward">🎁 ${escQ(reward)}</div>
    </div>`;
}

export function closeQuestLog() { logWin?.remove(); logWin = null; }

/** The /quests window: every quest, how far along it is, and what it pays. */
export function showQuestLog() {
  if (logWin) return closeQuestLog();
  logWin = document.createElement("div");
  logWin.className = "pn-ql-wrap";
  const order = { ready: 0, active: 1, new: 2, done: 3 } as const;
  const list = [...QUESTS].sort((a, b) => order[questPhase(a)] - order[questPhase(b)]);
  const open = list.filter((q) => questPhase(q) !== "done").length;
  redraw(logWin, `<div class="pn-window pn-ql-win">
      <div class="pn-titlebar"><span class="pn-title">📜 Quest Log</span><button class="pn-close" data-close></button></div>
      <div class="pn-content pn-ql-body">
        ${QUESTS_OPEN ? `<div class="pn-ql-sum">${open} quest${open === 1 ? "" : "s"} to do · talk to the quest givers to start one</div>${list.map(questCard).join("")}`
          : `<div class="pn-ql-sum">Quests are closed while they are being reworked.</div>`}
      </div>
    </div>`);
  logWin.querySelector<HTMLElement>("[data-close]")!.onclick = () => closeQuestLog();
  document.body.appendChild(logWin);
}
