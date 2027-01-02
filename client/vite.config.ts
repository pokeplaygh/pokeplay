import { defineConfig } from "vite";
import { mapMakerPlugin } from "./mapmaker-plugin";

export default defineConfig({
  // The Map Maker (/mapmaker.html) and its file API. Dev server only: `vite build` builds index.html
  // alone, so the editor never reaches players.
  plugins: [mapMakerPlugin()],
  server: {
    port: 5173,
    host: true,
    // Map textures come from the live game's own image mirror, proxied so they load same-origin (no CORS).
    proxy: {
      "/cdn": {
        target: "https://play.pokeplay.fun", // serves /cdn/… as the client asks for it (.png.webp)
        changeOrigin: true,
      },
    },
  },
  build: {
    // The libraries go in their own files. A file's name is a hash of its contents and prod serves
    // them as immutable, so a deploy that only changes the game re-downloads the game and nothing
    // else: before this, every deploy made every player fetch Phaser and the Solana code again.
    rollupOptions: {
      output: {
        manualChunks: {
          phaser: ["phaser"],
          solana: ["@solana/web3.js", "buffer"],
          colyseus: ["@colyseus/sdk"],
        },
      },
    },
    chunkSizeWarningLimit: 1500, // Phaser alone is ~1.2 MB minified and can't be made smaller here
  },
  resolve: {
    alias: { "@pn/shared": new URL("../shared/src/index.ts", import.meta.url).pathname },
  },
});
