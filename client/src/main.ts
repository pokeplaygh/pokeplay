// Browser polyfills for @solana/web3.js (used by the $PLAY Credit Shop): it expects
// Node's Buffer + a `global`. Must run before any Solana code imports.
import { Buffer } from "buffer";
const g = globalThis as any;
if (!g.Buffer) g.Buffer = Buffer;
if (!g.global) g.global = globalThis;

import Phaser from "phaser";
import { WorldScene } from "./scenes/WorldScene";
import { runGate } from "./boot";
import { TEST_BUILD } from "./testbuild";
import { showLoading } from "./loadingscreen";
import { setupDevice, isTouch } from "./touch";
import { watchErrors } from "./errorreport";

watchErrors(); // first: what breaks from here on is told to the server

setupDevice(); // phone / touch classes, before the sign-in screen is drawn

function startGame() {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: "game",
    backgroundColor: "#101014",
    pixelArt: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    render: { antialias: false, roundPixels: true },
    // A phone with a 90 or 120 Hz screen would draw the world that often for no visible gain in a
    // tile game, and pay for it in battery and heat. Touch devices draw at most 60 times a second;
    // a desktop is left exactly as it was.
    ...(isTouch() ? { fps: { limit: 60 } } : {}),
    scene: [WorldScene],
  });
  // Test builds only (dev, staging): a handle on the game for browser tests (see devwallet.ts). Not in live's build.
  if (TEST_BUILD) (window as any).__ppGame = game;
}

// Gate first (wallet + username, or spectator). Then show the loading screen
// (it fills as WorldScene preloads everything) and boot the game behind it.
runGate().then(() => {
  const loading = showLoading();
  (window as any).PP_LOADING = loading;
  // Hard fallback: never let the loading screen stick (offline / very slow).
  setTimeout(() => loading.finish(), 20000);
  startGame();
});
