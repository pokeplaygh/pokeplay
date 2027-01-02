// Chat moderation. SERVER-SIDE on purpose: a client-side filter is bypassed by
// anyone who opens devtools, so the rule has to live where the message actually
// arrives.
//
// Two rules:
//   1. SPAM — 3 messages inside 3 seconds is a flood. The offender is warned and
//      muted, and a repeat offence inside 5 minutes escalates the mute.
//   2. LINKS — no URLs in chat, from anyone who is not an admin.
//   3. CONTRACT ADDRESSES — no token addresses (Solana, Ethereum, Robinhood Chain) either: the
//      same rule as the Discord's AutoMod (user's call, 2026-12-16), so nobody shills a coin here.

/** A flood is 3 messages inside this window. */
const BURST = 3;
const BURST_MS = 3_000;

/** Mute lengths, in seconds, one per offence. The last one repeats. */
export const MUTE_LADDER = [15, 30, 60, 600];

/** Trade chat is an advert board, so it gets a hard cooldown of its own: one
 *  message a minute. The general burst rule does not help here — a trainer can
 *  repost the same "WTS shiny" every four seconds forever without ever tripping
 *  it, and that is exactly what makes a trade channel unreadable. */
const TRADE_COOLDOWN_MS = 60_000;

/** Offend again within this long OF THE LAST MUTE ENDING and you climb the ladder;
 *  stay clean for that long and it resets.
 *
 *  ⚠ Measured from the end of the mute, NOT from when the flood happened. Timed
 *  from the flood, a 10-minute mute outlasts this 5-minute window all by itself —
 *  so simply SERVING the longest punishment wiped the record, and the worst
 *  offender came back with a clean slate on 15 seconds. */
const ESCALATE_MS = 5 * 60 * 1000;

/**
 * A URL in chat.
 *
 * The bare-domain branch demands a real TLD from a list rather than matching
 * `word.word`, because ordinary chat is full of things that look like domains
 * otherwise — "Route 1.Go left", "gg.ez", "1.5x". Requiring a known TLD keeps
 * "discord.gg/x" and "grabfree.xyz" caught while letting normal sentences past.
 */
const TLD = "com|net|org|io|gg|xyz|fun|me|co|tv|ru|link|app|dev|shop|online|site|club|info|biz|to|cc|ly|store|live|pro|ai|so|sh|exchange|finance|money|meme|vip|bet|world|tech|wtf|claims?|airdrop"
  // the cheap ones scam links are registered on (audit 2026-12-17)
  // (not the ones that are also everyday words typed after a full stop: "in", "us", "art", "game"…)
  + "|top|icu|cfd|sbs|click|lol|gift|page|zone|cash|win|quest|buzz|cyou|monster|lat|bond|pics|website|network|bio|eu|uk|nl|cn";

/**
 * The text as the filters should read it (audit 2026-12-17): `discord<zero-width space>.gg/x` shows
 * as a normal link but slipped past the pattern, as did a fullwidth dot, and a zero-width character
 * inside a contract address. So: compatibility forms are folded to plain ones (NFKC turns the
 * fullwidth "．" and "ｄ" into "." and "d"), and characters that draw nothing are removed.
 */
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF]/g;
export const forFilter = (text: string): string => String(text ?? "").normalize("NFKC").replace(INVISIBLE, "");
const LINK_RE = new RegExp(
  [
    "https?://\\S+",                        // http://… https://…
    "www\\.\\S+",                           // www.…
    `\\b[a-z0-9][a-z0-9-]*\\.(?:${TLD})\\b`, // bare domain with a real TLD
  ].join("|"),
  "i",
);

export function hasLink(text: string): boolean {
  return LINK_RE.test(forFilter(text));
}

/**
 * A token contract address. Ethereum and Robinhood Chain (an Ethereum-style chain) use 0x + 40 hex;
 * Solana uses 32-44 base58 characters. No real chat word is 32+ letters and digits with no space,
 * so the Solana pattern does not catch normal sentences.
 */
const ADDRESS_RE = /\b0x[a-f0-9]{40}\b|\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/i;

export function hasAddress(text: string): boolean {
  return ADDRESS_RE.test(forFilter(text));
}

interface Record_ {
  times: number[];      // recent message timestamps, inside BURST_MS
  level: number;        // how far up MUTE_LADDER this trainer is
  lastMuteEnd: number;  // when their last mute expired (drives the escalation reset)
  mutedUntil: number;
  lastTrade: number;    // last message that actually POSTED to trade
}

const records = new Map<string, Record_>();

export type ChatVerdict =
  | { ok: true }
  | { ok: false; reason: "link" | "address" | "spam" | "muted" | "trade-cooldown"; notice: string };

const secs = (ms: number) => Math.max(1, Math.ceil(ms / 1000));

/** Human mute length: "15 seconds", "1 minute", "10 minutes". */
function muteLabel(sec: number): string {
  if (sec < 60) return `${sec} seconds`;
  const m = Math.round(sec / 60);
  return m === 1 ? "1 minute" : `${m} minutes`;
}

/**
 * Judge one chat message. Call this BEFORE broadcasting.
 *
 * `key` identifies the trainer — pass the WALLET, not the session id, or a
 * spammer sheds their mute by reconnecting.
 */
export function checkChat(
  key: string,
  text: string,
  isAdmin: boolean,
  channel = "english",
  now = Date.now(),
): ChatVerdict {
  if (isAdmin) return { ok: true }; // staff are not rate-limited or link-filtered

  let r = records.get(key);
  if (!r) {
    r = { times: [], level: 0, lastMuteEnd: 0, mutedUntil: 0, lastTrade: 0 };
    records.set(key, r);
  }

  if (now < r.mutedUntil) {
    return {
      ok: false,
      reason: "muted",
      notice: `You are muted for another ${secs(r.mutedUntil - now)}s.`,
    };
  }

  // A refused link or address is NOT a mute by itself (posting one is usually a mistake), but it
  // counts as a message (audit 2026-12-17): they were judged before the flood rule, so a script
  // could send 60 a second for ever, each one a new line in the moderation log.
  const refused: ChatVerdict | null = hasLink(text)
    ? { ok: false, reason: "link", notice: "Links are not allowed in chat." }
    : hasAddress(text) ? { ok: false, reason: "address", notice: "Contract addresses are not allowed in chat." } : null;

  r.times = r.times.filter((t) => now - t < BURST_MS);
  r.times.push(now);

  if (r.times.length >= BURST) {
    // Climb the ladder if the last mute ended recently; otherwise start over.
    const repeat = r.lastMuteEnd > 0 && now - r.lastMuteEnd <= ESCALATE_MS;
    r.level = repeat ? Math.min(r.level + 1, MUTE_LADDER.length - 1) : 0;
    const sec = MUTE_LADDER[r.level];
    r.mutedUntil = now + sec * 1000;
    r.lastMuteEnd = r.mutedUntil;
    r.times = [];
    return {
      ok: false,
      reason: "spam",
      notice: `Stop spamming the chat. You are muted for ${muteLabel(sec)}.`,
    };
  }

  if (refused) return refused;

  // Trade cooldown — checked AFTER the flood rule on purpose, so that hammering
  // the trade channel still counts towards a flood and can still earn a mute.
  // The clock only starts on a message that actually POSTS: a refused message
  // must not push the next attempt further away, or a spammer locks themselves
  // out forever and a normal trainer never gets a clear "now you can post".
  if (channel === "trade") {
    const since = now - r.lastTrade;
    if (r.lastTrade > 0 && since < TRADE_COOLDOWN_MS) {
      return {
        ok: false,
        reason: "trade-cooldown",
        notice: `Trade chat allows one message a minute. Try again in ${secs(TRADE_COOLDOWN_MS - since)}s.`,
      };
    }
    r.lastTrade = now;
  }

  return { ok: true };
}

/** Test seam — drops all mutes and histories. */
export function _resetChatMod() {
  records.clear();
}
