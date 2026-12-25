// Pre-game gate: before Phaser starts we require either spectator mode, or a
// connected Solana wallet + a chosen username (remembered per wallet).
//
// Resolves with the decided identity written to window globals that WorldScene
// reads: PP_SPECTATE (bool), PP_NAME (string), PP_WALLET (string|null),
// PP_APPEARANCE (encoded appearance string, set on first-time character creation).
import { loginMessage } from "@pn/shared";
import { runCharacterCreation } from "./charcreate";
import { encodeAppearance } from "./paperdoll";
import { TEST_BUILD, PAYMENTS_OFF, DEV_SERVER } from "./testbuild";

function getProvider(): any {
  const w = window as any;
  // Test builds only (dev, staging): the in-page test wallet (`?testwallet`, see devwallet.ts) wins over an extension.
  if (TEST_BUILD && w.__ppTestWallet) return w.__ppTestWallet;
  if (w.phantom?.solana?.isPhantom) return w.phantom.solana;
  if (w.solana?.isPhantom) return w.solana;
  if (w.solflare?.isSolflare) return w.solflare;
  return w.solana ?? null;
}

// Server profile endpoint (username storage). Same host in prod (Caddy proxies
// /profile → game server); the HTTP port in local dev.
const PROFILE_URL = location.hostname === "localhost" ? "http://localhost:2568/profile" : "/profile";

// The exact message the wallet signs to claim a name. MUST stay identical to the
// server's claimMessage() in server/src/wallet-auth.ts (and the website's copy) —
// the server rebuilds this string and verifies the signature against it.
function claimMessage(wallet: string, name: string, ts: number): string {
  return `PokePlay username claim\n\nwallet: ${wallet}\nname: ${name}\nissued: ${ts}`;
}

/** Ask the wallet to sign the claim; base64 signature, or null if the user declines. */
const signClaim = (wallet: string, name: string, ts: number) => signText(claimMessage(wallet, name, ts));

// --- the session token ---------------------------------------------------------------------
// The room only believes a server-issued token, and a wallet signature is what buys one. It's kept
// per wallet, so the player isn't asked to sign on every visit. The token carries its own expiry.
const sessionKey = (wallet: string) => `pp_session:${wallet}`;
const SESSION_MARGIN_MS = 60 * 60 * 1000; // re-sign rather than let one lapse mid-session
function storedSession(wallet: string): string | null {
  try {
    const t = localStorage.getItem(sessionKey(wallet));
    return t && Number(t.split(".")[1]) > Date.now() + SESSION_MARGIN_MS ? t : null;
  } catch { return null; }
}
function rememberSession(wallet: string, token: string) {
  try { localStorage.setItem(sessionKey(wallet), token); } catch { /* it just asks again next visit */ }
}
export function forgetSession(wallet: string | null) {
  try { if (wallet) localStorage.removeItem(sessionKey(wallet)); } catch { /* nothing stored, then */ }
}
/** A token for this wallet: the stored one, or a new one for a signature. Null if the wallet
 *  declined or the server is out of reach. */
async function ensureSession(wallet: string): Promise<string | null> {
  const stored = storedSession(wallet);
  if (stored) return stored;
  const ts = Date.now();
  const sig = await signText(loginMessage(wallet, ts));
  if (!sig) return null;
  try {
    const r = await fetch(`${PROFILE_URL}/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, ts, sig }) });
    const token: string | undefined = (await r.json())?.token;
    if (!r.ok || !token) return null;
    rememberSession(wallet, token);
    return token;
  } catch { return null; }
}

/** Ask the wallet to sign some text; base64 signature, or null if the user declines. */
async function signText(text: string): Promise<string | null> {
  const p = getProvider();
  if (!p?.signMessage) return null;
  try {
    const encoded = new TextEncoder().encode(text);
    const res = await p.signMessage(encoded, "utf8");
    // Phantom returns { signature }, some wallets return the bytes directly.
    const bytes: Uint8Array = res?.signature ?? res;
    if (!bytes?.length) return null;
    return btoa(String.fromCharCode(...bytes));
  } catch {
    return null; // user rejected the signature prompt
  }
}

const STYLE = `
/* Without this, width:100% on the input/button ADDS their padding + 3px border,
   so each overflows the card's content box by a different amount and the column
   reads as off-centre. */
#pp-gate,#pp-gate *,#pp-gate *::before,#pp-gate *::after{box-sizing:border-box;}
/* The tiled pixel map behind the gate, same art the website uses. The dark
   gradients on top of it are what keep the card and its text readable — without
   them the map is far too busy to sit type on. */
#pp-gate{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;
  font-family:"Baloo 2",system-ui,sans-serif;color:#fff;
  /* A real shot of the world behind the gate, same image the website hero uses.
     It is landscape and native-res, so cover fills the screen without the heavy
     upscaling that made the little portrait tilemap look blocky. The gradients
     on top are what keep the card readable.
     (No backticks in here - this whole block is a JS template literal.) */
  background-color:#060c16;
  background-image:
    radial-gradient(100% 80% at 50% 45%,rgba(6,12,22,.45),rgba(6,12,22,.8) 75%),
    url("/img/gate-bg.jpg");
  background-size:cover,cover;
  background-repeat:no-repeat,no-repeat;
  background-position:center,center 40%;}
#pp-gate .card{width:min(420px,92vw);text-align:center;background:rgba(10,16,28,.78);
  border:3px solid rgba(255,203,5,.5);border-radius:22px;padding:34px 30px 30px;
  box-shadow:0 18px 50px rgba(0,0,0,.55);backdrop-filter:blur(6px);}
#pp-gate img.logo{width:84px;height:84px;filter:drop-shadow(0 3px 5px rgba(0,0,0,.5));}
/* Wordmark set in type (matches the website + loading screen): rounded Baloo,
   black outline behind the fill, Poke white / Play red (red sampled from the logo). */
#pp-gate .wordmark{display:block;margin:10px auto 4px;font-weight:800;font-size:2.2rem;
  line-height:1;letter-spacing:.2px;
  -webkit-text-stroke:4px #000;paint-order:stroke fill;
  filter:drop-shadow(0 3px 3px rgba(0,0,0,.5));}
#pp-gate .wordmark .poke{color:#fff;}
#pp-gate .wordmark .play{color:#fe1d23;}
#pp-gate p.sub{color:#d9e0cf;font-weight:500;margin:6px 0 22px;font-size:1rem;}
#pp-gate button.main{display:block;width:100%;font-family:inherit;font-weight:800;font-size:1.1rem;cursor:pointer;
  padding:14px;border-radius:14px;border:3px solid #b81f00;background:#e3350d;color:#fff;
  box-shadow:0 5px 0 rgba(0,0,0,.3);transition:transform .08s,filter .15s;}
#pp-gate button.main.gold{background:#ffcb05;color:#5a3b00;border-color:#e0a800;}
#pp-gate button.main:hover{filter:brightness(1.07);}
#pp-gate button.main:active{transform:translateY(4px);box-shadow:0 1px 0 rgba(0,0,0,.3);}
#pp-gate button.main:disabled{opacity:.55;cursor:default;}
#pp-gate input{display:block;width:100%;font-family:inherit;font-weight:700;font-size:1.1rem;text-align:center;
  padding:14px;border-radius:14px;border:3px solid rgba(255,203,5,.55);background:rgba(0,0,0,.35);
  color:#fff;margin-bottom:12px;outline:none;}
#pp-gate input::placeholder{color:rgba(255,255,255,.35);font-weight:600;}
#pp-gate input:focus{border-color:#ffcb05;}
#pp-gate .addr{font-family:monospace;color:#7ab8e8;font-weight:700;margin:16px 0 4px;font-size:.86rem;}
#pp-gate .err{color:#ff8a7a;font-weight:700;min-height:20px;margin-bottom:6px;font-size:.92rem;}
#pp-gate .alt{display:block;margin:18px auto 0;background:none;border:none;cursor:pointer;color:#e9e6d6;
  font-family:inherit;font-weight:700;padding:4px 6px;}
#pp-gate .alt:hover{color:#ffcb05;}
/* Red & stone, like the Credit Shop and Collector Crypt windows (owner's call 2026-12-16): a stone card
   in a red frame over the darkened world shot, red title stripe, the shop's gold call-to-action. */
#pp-gate .card{background:#cfccc6;border:4px solid #9a3b30;border-radius:10px;backdrop-filter:none;
  box-shadow:inset 0 6px 0 #b34a3d,0 18px 50px rgba(0,0,0,.6);color:#2b2a28;}
#pp-gate p.sub{color:#3a3936;font-weight:600;}
#pp-gate button.main{border-radius:8px;border:1px solid #7e2b22;background:linear-gradient(#cf5442,#a5352a);
  text-shadow:0 1px 1px #5a140b;box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 3px 0 #7e2b22;}
#pp-gate button.main.gold{background:linear-gradient(#ffc93c,#e79a00);color:#fff;border-color:#a86c00;
  text-shadow:0 1px 1px #6b4300;box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 3px 0 #a86c00;}
#pp-gate button.main:active{box-shadow:inset 0 1px 0 rgba(255,255,255,.3);}
#pp-gate input{border-radius:8px;border:2px solid #8f8c85;background:#fff;color:#2b2a28;}
#pp-gate input::placeholder{color:#9a978f;}
#pp-gate input:focus{border-color:#c04a37;box-shadow:0 0 0 3px rgba(192,74,55,.2);}
#pp-gate .addr{color:#2b5aa5;}
#pp-gate .err{color:#b0301f;}
#pp-gate .alt{color:#3a3936;}
#pp-gate .alt:hover{color:#a5352a;}
`;

export async function runGate(): Promise<void> {
  // The staging server says so on every screen: it is a copy for testing, with its own saves.
  if ((TEST_BUILD && !import.meta.env.DEV) || DEV_SERVER) {
    const tag = document.createElement("div");
    tag.textContent = DEV_SERVER ? "DEV SERVER: private, its own saves, purchases off"
      : `STAGING: a test copy with its own saves${PAYMENTS_OFF ? ", purchases off" : ""}`;
    tag.style.cssText = "position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:99999;background:#b00020;color:#fff;font:bold 12px sans-serif;padding:2px 10px;border-radius:0 0 6px 6px;pointer-events:none";
    document.body.appendChild(tag);
  }
  // Test builds only (dev, staging): `?testwallet` plays with a throwaway in-page wallet instead of
  // an extension. The condition is false in live's build, so devwallet.ts is not even bundled there.
  if (TEST_BUILD) {
    const slot = new URLSearchParams(location.search).get("testwallet");
    if (slot !== null) await (await import("./devwallet")).installTestWallet(slot);
  }
  return new Promise((resolve) => {
    const q = new URLSearchParams(location.search);
    const w = window as any;

    // Spectator path — no wallet, no character.
    if (q.get("spectate") === "1" || q.get("spectate") === "true") {
      w.PP_SPECTATE = true;
      w.PP_NAME = "Spectator";
      w.PP_WALLET = null;
      return resolve();
    }

    const style = document.createElement("style");
    style.textContent = STYLE;
    document.head.appendChild(style);

    const gate = document.createElement("div");
    gate.id = "pp-gate";
    gate.innerHTML = `<div class="card">
      <img class="logo" src="/favicon.png" alt=""/>
      <div class="wordmark"><span class="poke">Poke</span><span class="play">Play</span></div>
      <div class="body"></div>
    </div>`;
    document.body.appendChild(gate);
    const body = gate.querySelector(".body") as HTMLElement;

    const finish = (name: string, wallet: string | null, returning = false) => {
      w.PP_SPECTATE = false;
      w.PP_NAME = name;
      w.PP_WALLET = wallet;
      // Returning = the wallet already had a username/save. WorldScene uses this
      // to refuse to overwrite a real save if the load comes back empty.
      w.PP_RETURNING = returning;
      gate.remove();
      style.remove();
      resolve();
    };

    // Into the world, signed in. Everyone with a wallet passes through here.
    const enter = async (name: string, wallet: string, returning = false) => {
      body.innerHTML = `<p class="sub">Confirm sign-in in your wallet…</p>`;
      const token = await ensureSession(wallet);
      if (token) {
        w.PP_SESSION = token;
        return finish(name, wallet, returning);
      }
      body.innerHTML = `
        <p class="sub">Sign in with your wallet to play. It costs nothing and can't move funds.</p>
        <button class="main gold" id="pp-signin">Sign in</button>`;
      (body.querySelector("#pp-signin") as HTMLButtonElement).onclick = () => void enter(name, wallet, returning);
    };

    const toSpectate = () => {
      const u = new URL(location.href);
      u.searchParams.set("spectate", "1");
      location.href = u.toString();
    };

    // Step 2: have a wallet → look up the username SERVER-SIDE (keyed by wallet,
    // so it persists across browsers/incognito), or ask for one.
    const askUsername = async (pubkey: string) => {
      body.innerHTML = `<p class="sub">Loading your trainer…</p>`;
      let saved: string | null = null;
      let hasLook = true; // assume yes if the lookup fails, so we never block a returning player
      try {
        const r = await fetch(`${PROFILE_URL}?wallet=${encodeURIComponent(pubkey)}`, { cache: "no-store" });
        const prof = await r.json();
        saved = prof?.name ?? null;
        hasLook = !!prof?.hasLook;
      } catch { /* server offline */ }
      if (saved) {
        // Returning player who predates character customization: show the creator
        // ONCE. Their chosen look is saved in-game, so hasLook is true next time.
        if (!hasLook) {
          const appearance = await runCharacterCreation("Male");
          (window as any).PP_APPEARANCE = encodeAppearance(appearance);
        }
        return enter(saved, pubkey, true); // existing account
      }

      body.innerHTML = `
        <p class="sub">Choose your trainer name</p>
        <div class="err"></div>
        <input id="pp-uname" maxlength="10" placeholder="Trainer name" autocomplete="off"/>
        <button class="main gold" id="pp-go">Start adventure</button>
        <div class="addr">✓ ${pubkey.slice(0, 4)}…${pubkey.slice(-4)}</div>`;
      const input = body.querySelector("#pp-uname") as HTMLInputElement;
      const err = body.querySelector(".err") as HTMLElement;
      input.focus();
      const submit = async () => {
        const name = input.value.trim();
        if (name.length < 3) { err.textContent = "Name must be at least 3 characters."; return; }
        if (name.length > 10) { err.textContent = "Name must be at most 10 characters."; return; }
        if (!/^[A-Za-z0-9]+$/.test(name)) { err.textContent = "Letters and numbers only."; return; }
        const btn = body.querySelector("#pp-go") as HTMLButtonElement;
        const reset = (msg: string) => {
          err.textContent = msg;
          btn.disabled = false; btn.textContent = "Start adventure";
          input.focus(); input.select();
        };
        btn.disabled = true; btn.textContent = "Confirm in wallet…";
        // Claiming a name writes your identity, so the wallet has to sign for it.
        const ts = Date.now();
        const sig = await signClaim(pubkey, name, ts);
        if (!sig) return reset("Signature declined. Approve it in your wallet to claim the name.");
        btn.textContent = "Saving…";
        try {
          const r = await fetch(PROFILE_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: pubkey, name, ts, sig }) });
          if (r.status === 409) {
            // Taken by another trainer, or this wallet already has a (permanent) name.
            const j = await r.json().catch(() => ({} as any));
            if (j.error === "exists" && j.name) return enter(j.name, pubkey, true);
            return reset("That name is already taken. Try another.");
          }
          if (r.status === 401) return reset("Wallet signature was not accepted. Try again.");
          if (r.status === 403) return reset("This is a private server.");
          if (r.status === 400) {
            // Server rejected the format (3–10 letters/numbers) — shouldn't normally
            // reach here since the client validates the same rules, but stay safe.
            const j = await r.json().catch(() => ({} as any));
            return reset(j.message || "Name must be 3–10 letters or numbers.");
          }
          if (!r.ok) return reset("Could not save your name. Try again.");
          // The claim signature already proved the wallet, and the server answers it with a
          // session token: keep it, so a new trainer isn't asked to sign twice in a row.
          const j = await r.json().catch(() => ({} as any));
          if (typeof j.token === "string") rememberSession(pubkey, j.token);
        } catch {
          // The name only exists once the server stores it (client saves can't set
          // it), so a failed claim must NOT fall through into the game unnamed.
          return reset("Could not reach the server. Try again.");
        }
        // First-time trainer: design your character. The chosen look is handed to
        // WorldScene via PP_APPEARANCE and persisted with the first save.
        const appearance = await runCharacterCreation("Male");
        (window as any).PP_APPEARANCE = encodeAppearance(appearance);
        void enter(name, pubkey);
      };
      (body.querySelector("#pp-go") as HTMLButtonElement).onclick = submit;
      input.onkeydown = (e) => { if (e.key === "Enter") submit(); };
    };

    // Step 1: connect wallet.
    const showConnect = (msg?: string) => {
      const provider = getProvider();
      body.innerHTML = `
        <p class="sub">${provider ? "Connect your Solana wallet to play" : "A Solana wallet is required to play"}</p>
        <div class="err">${msg ?? ""}</div>
        <button class="main gold" id="pp-connect">${provider ? "Connect Wallet" : "Get Phantom Wallet"}</button>
        <button class="alt" id="pp-spec">Spectate instead</button>`;
      (body.querySelector("#pp-spec") as HTMLButtonElement).onclick = toSpectate;
      (body.querySelector("#pp-connect") as HTMLButtonElement).onclick = async () => {
        const p = getProvider();
        if (!p) { window.open("https://phantom.app/download", "_blank", "noopener"); return; }
        const btn = body.querySelector("#pp-connect") as HTMLButtonElement;
        btn.disabled = true; btn.textContent = "Connecting…";
        try {
          const r = await p.connect();
          const pk = (r?.publicKey ?? p.publicKey)?.toString();
          if (pk) askUsername(pk);
          else showConnect("Connection failed. Try again.");
        } catch {
          showConnect("Connection was cancelled.");
        }
      };
    };

    // Try a silent (already-approved) connection first.
    const provider = getProvider();
    if (provider) {
      provider
        .connect({ onlyIfTrusted: true })
        .then((r: any) => {
          const pk = (r?.publicKey ?? provider.publicKey)?.toString();
          if (pk) askUsername(pk);
          else showConnect();
        })
        .catch(() => showConnect());
    } else {
      showConnect();
    }
  });
}
