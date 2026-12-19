# PokePlay (Poke Nexus MMO)

Browser Pokémon MMO: Phaser 3 client, Colyseus server, live at https://play.pokeplay.fun.
Handoff notes and production details: [docs/SESSION_CONTEXT.md](docs/SESSION_CONTEXT.md).

## Where things are

| Folder | What it holds |
|---|---|
| `client/` | The game (Phaser 3 + Vite, :5173). `client/src/mapmaker/` is the Map Maker (dev only, never in the build). |
| `server/` | Game server (Colyseus :2567, HTTP API :2568). Tests in `server/src/*.test.ts`, end-to-end runs in `server/e2e/`. |
| `shared/` | Types and rules used by both. |
| `deploy/` | Release, staging and map-image checks. `deploy.sh` at the root is the raw live deploy. |
| `tools/` | One-off asset and data scripts (sprite export, encounter import, bots). |
| `docs/` | Notes and plans. |
| `backups/` | One-off snapshots taken before bulk map/data edits (`maps/<name>/`, `data/<name>/`). |
| `maptex/` | Map Maker pictures not yet on live. The release uploads them first (`deploy/publish-maps.sh`), then moves them to `local/published/`. |
| `local/` | This PC only, gitignored, never deployed: old screenshots, old logs, the Map Maker's automatic backups. |

## Map Maker

Double-click **PokePlay Map Maker** on the Windows desktop (it runs `tools/Map Maker.cmd`). It starts the
editor and a game server for Play test (`tools/mapmaker.sh`, play-test saves in `local/mapmaker-play/`),
and opens the browser. Press a key in its window when done to switch it off.

**🚀 Publish** in the editor puts your maps in the live game (`tools/publish.sh`): pictures uploaded,
staging checked, and live only if every check passes. **Check only** runs the checks and changes nothing.

## Commands

```
npm run dev:client      # game at http://localhost:5173
npm run dev:server      # game server
npm run mapmaker        # Map Maker (play test also needs dev:server)
npm run build           # production build
bash deploy/release.sh  # LIVE release, quick (--full: staging + two-player check first)
bash deploy/health.sh   # is live up? (GitHub runs it every 10 min in pokeplaygh/pokeplay)
bash tools/github-mirror.sh  # refresh the four pokeplaygh repos (public ones without private details)
bash server/e2e/live.sh # the release's two-player check, on a throwaway local server
```

In a non-interactive WSL shell, run `source ~/.nvm/nvm.sh` first.

## About this repository

A public snapshot of the PokePlay project. The live server's deployment scripts and addresses are
not included. Pokémon names, art and music belong to Nintendo, Game Freak and The Pokémon Company;
this is a non-commercial fan project.
