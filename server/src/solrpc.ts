// The game's Solana connection, with backups (the owner, 2027-01-01: the one Helius plan ran out on
// Dec 27 and everything that reads the chain stopped with it).
//
// Order: HELIUS_RPC_URL, then HELIUS_RPC_URL_BACKUP, then the free public one. The next is asked only
// when one can't ANSWER (down, out of credits, asked too often). A real answer from Solana, also a "no"
// (a refused transaction), is final and never asked again elsewhere. Sending the same signed
// transaction through a second connection is safe: Solana counts it once.
// A "no" that comes AFTER another connection gave no answer is marked `afterUnanswered`: the silent one
// may have passed a transaction on before it went quiet, so that "no" does not prove it was never sent.
// An address holds its key, so only these names are ever logged.
export interface Endpoint { name: string; url: string; restUntil: number }

const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";
/** How long one that failed is left alone: out of credits or down, or only asked too fast. */
const REST_MS = 60_000, REST_BUSY_MS = 5_000;

const isUrl = (u: string) => /^https?:\/\/\S+$/.test(u);
/** The connections to use, in order. A test's local stand-in never falls through to the real network. */
export function endpoints(main: string, backup: string): Endpoint[] {
  const out: Endpoint[] = [];
  const add = (name: string, url: string) => { if (isUrl(url) && !out.some((e) => e.url === url)) out.push({ name, url, restUntil: 0 }); };
  add("main", main);
  add("backup", backup);
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(main)) add("public", PUBLIC_RPC);
  return out;
}

class Unanswered extends Error { constructor(message: string, readonly busy = false) { super(message); } }

async function ask(url: string, method: string, params: unknown[], waitMs: number): Promise<any> {
  let status = 0, j: any;
  try {
    const r = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(waitMs),
    });
    status = r.status;
    j = await r.json(); // (out of credits, Helius answers in plain text: "max usage reached")
  } catch (e) { throw new Unanswered(status ? `the Solana connection gave no usable answer (${status})` : String((e as Error)?.message ?? e), status === 429); }
  const e = j?.error;
  if (e) {
    const code = Number(e.code), text = typeof e === "string" ? e : String(e.message || "RPC error");
    if (status === 429 || code === 429 || code === -32429) throw new Unanswered(text, !/max usage|credit|quota/i.test(text));
    if (status === 401 || status === 403 || status >= 500 || code === -32005 || /max usage|rate limit|too many requests|quota/i.test(text)) throw new Unanswered(text);
    throw new Error(text);
  }
  if (status >= 400 || !j || typeof j !== "object" || !("result" in j)) throw new Unanswered(`the Solana connection gave no usable answer (${status})`, status === 429);
  return j.result;
}

/** Ask Solana, through the first connection that answers. Throws Solana's own refusal, or, when none
 *  answers, what was wrong with the first. */
export async function askSolana(list: Endpoint[], method: string, params: unknown[]): Promise<any> {
  const now = Date.now();
  const order = [...list.filter((e) => e.restUntil <= now), ...list.filter((e) => e.restUntil > now)];
  let first: Error | null = null;
  for (let i = 0; i < order.length; i++) {
    const e = order[i];
    try {
      const r = await ask(e.url, method, params, i < order.length - 1 ? 6_000 : 12_000);
      if (e.restUntil) { e.restUntil = 0; console.log(`[solana] the ${e.name} connection answers again`); }
      return r;
    } catch (err) {
      if (!(err instanceof Unanswered)) { if (first && err && typeof err === "object") (err as { afterUnanswered?: boolean }).afterUnanswered = true; throw err; }
      first ??= err;
      if (!e.restUntil && list.length > 1) console.warn(`[solana] the ${e.name} connection failed (${err.message.replace(/https?:\/\/\S+/g, "...").slice(0, 120)}): using the next one`);
      e.restUntil = Date.now() + (err.busy ? REST_BUSY_MS : REST_MS);
    }
  }
  throw first ?? new Error("no Solana connection");
}
