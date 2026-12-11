import { defineConfig } from "vite";
import { mapMakerPlugin } from "./mapmaker-plugin";

export default defineConfig({
  // The Map Maker (/mapmaker.html) and its file API. Dev server only: `vite build` builds index.html
  // alone, so the editor never reaches players.
  plugins: [mapMakerPlugin()],
  server: {
    port: 5173,
    host: true,
    // Proxy map textures from the live CDN so they load same-origin (no CORS).
    proxy: {
      "/cdn": {
        target: "https://cdn.poke-nexus.com",
        changeOrigin: true,
        // The client asks for `.png.webp`, which only prod's own web server makes; the CDN has
        // just the PNG. Drop the suffix in dev, or every map texture is a 404 and no map draws.
        rewrite: (p) => p.replace(/^\/cdn/, "").replace(/\.png\.webp$/, ".png"),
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
          solana: ["@solana/web3.js", "@solana/spl-token", "buffer"],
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
