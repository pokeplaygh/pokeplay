// Is this a TEST build? The dev server always is. The staging server's build is too: its deploy
// (deploy/staging.sh) builds with VITE_PP_TEST_BUILD=1. Live's deploy (deploy.sh) sets nothing, so
// in live's bundle this is the constant `false` and everything behind it (the in-page test wallet,
// the game handle for browser tests) is dropped from the bundle altogether.
export const TEST_BUILD: boolean = import.meta.env.DEV || import.meta.env.VITE_PP_TEST_BUILD === "1";

/** Real-money purchases are refused on the staging server: its players are throwaway test
 *  wallets, and a payment is sent on-chain by the browser BEFORE the server hears of it, so the
 *  only safe place to stop one is here. Keyed on the build AND the host, so either is enough. The
 *  server refuses them too (PP_PAYMENTS_OFF=1 in the staging unit). */
export const PAYMENTS_OFF: boolean =
  import.meta.env.VITE_PP_TEST_BUILD === "1" || (typeof location !== "undefined" && /^(staging|dev)\./i.test(location.hostname));

/** The owner's private dev server (dev.pokeplay.fun): admin wallet only, its own saves, purchases off. */
export const DEV_SERVER: boolean = typeof location !== "undefined" && /^dev\./i.test(location.hostname);
