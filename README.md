# PokePlay

A browser Pokémon MMO. Sign in with a Solana wallet, pick a starter and play in a shared world:
catch, train, battle other trainers, trade, fish, mine, join a clan, enter tournaments.

**Play:** https://play.pokeplay.fun · **Website, guide and leaderboards:** https://pokeplay.fun

This repository is a public snapshot of the game's source: the browser client, the game server and
the rules they share. It is refreshed from the working repository, so it has no commit history of
its own.

## Contents

- [What is in the game](#what-is-in-the-game)
- [How it is built](#how-it-is-built)
- [Where things are](#where-things-are)
- [Run it on your machine](#run-it-on-your-machine)
- [Tests](#tests)
- [Server settings](#server-settings)
- [Game data](#game-data)
- [Map Maker](#map-maker)
- [What is not in this repository](#what-is-not-in-this-repository)
- [Reporting a problem](#reporting-a-problem)
- [Credits](#credits)

## What is in the game

**The world.** 1,242 maps across Kanto, Johto, Hoenn, Sinnoh and Unova, plus event maps. The game
launches with Kanto; the other regions are in the data but not all open yet. A busy map splits into
instances of 30 players.

**Pokémon.** Wild encounters per map and per method (grass, fishing, surfing), five rarity tiers,
shinies, Elite wilds, swarms, roaming and fixed legendaries, a cave whose roster changes every day,
evolution, TMs, HMs and Move Tutors, Mega Stones, a PC with boxes, followers, mounts.

**Battles.** Every battle runs on the server with the Pokémon Showdown simulator: wild, trainer, gym
leaders, Elite Four and Champion, Battle Tower, story bosses, the World Boss. Against players: a
ranked Battle Queue, random battles, tournaments twice a day, Clan Wars and wager battles.

**Skills and things to do.** Fishing with a hook minigame, mining, crafting, fossils, the Safari
Zone, the Casino, quests and achievements, chests and hidden gifts.

**Events.** A daily Fishing Contest and Gold Rush, swarms, x2 Shiny and x2 Legendary days, the World
Boss, seasonal isles (Christmas, Halloween, Easter, Summer, Anniversary), presents between trainers.

**Trainers together.** Chat and private messages, friends, trades, a Global Market, clans, trainer
cards, leaderboards.

**Looks.** Character creation with a layered paperdoll, wearable cosmetics and dyes, mounts.

**Devices.** Desktop with keyboard and mouse; phones and tablets with touch controls (phones are
played sideways).

## How it is built

One npm workspace with three packages, all TypeScript.

| Package | What it is |
|---|---|
| `client/` | The game in the browser: [Phaser 3](https://phaser.io) for the world, plain DOM and CSS for every window. Built with [Vite](https://vite.dev). |
| `server/` | The game server: [Colyseus](https://colyseus.io) rooms over WebSocket on port 2567, and a plain HTTP API on port 2568 (leaderboards, profiles, shops). Runs from TypeScript with `tsx`. Battles use [`@pkmn/sim`](https://github.com/pkmn/ps). |
| `shared/` | Rules and tables both sides use (`@pn/shared`): tiles, gyms, fishing, tournaments, the messages a wallet signs. |

**The server decides.** The client draws and asks. The server keeps each trainer's party, bag, PC
and money, rolls wild encounters and their rewards, runs every battle, and checks what a client
claims: where it stands, what it fights, what it holds. `server/src/battlecheck.ts`, `encounter.ts`
and `enforce.ts` are the places to start reading.

**Signing in.** A wallet signs a short message (`loginMessage` in `shared/src/index.ts`); the server
checks the signature (`server/src/wallet-auth.ts`) and issues a session token. There are no
passwords, and signing in moves nothing.

**Saves.** One record per wallet in SQLite (Node's built-in `node:sqlite`), mirrored to JSON with a
rolling backup and hourly snapshots. Writes merge, a username is never dropped, and a store that
cannot be read is never overwritten (`server/src/saves.ts`).

**Wallet keys.** The live game process holds no private key. A separate signer service
(`server/src/signer.ts`) holds them and signs for the game.

## Where things are

| Path | What it holds |
|---|---|
| `client/src/scenes/WorldScene.ts` | The world: map loading, walking, encounters, NPCs, fishing, mining, events. |
| `client/src/` | One file per window or system: `battle-ui.ts`, `trade.ts`, `market.ts`, `touch.ts` and so on. `boot.ts` is sign-in and start-up. |
| `client/src/mapmaker/` | The Map Maker (dev server only, never in a build). |
| `client/public/data/` | Game data as JSON: Pokédex, moves, learnsets, items, shops, encounters, recipes, achievements. |
| `client/public/maps/` | `mapN.json` for every map, and `index.json` (name to number). |
| `client/public/` (rest) | Art and sound. |
| `maptextures/` | The map pictures, as the live game serves them. |
| `server/src/rooms/WorldRoom.ts` | The one room: every message a client can send. |
| `server/src/` | One file per system (`server-battle.ts`, `encounter.ts`, `market.ts`, `tournament.ts`, `worldboss.ts`, …), each with its `*.test.ts`. |
| `server/src/http-api.ts` | The HTTP API. |
| `shared/src/` | Shared rules and tables. |
| `tools/` | Scripts that prepared the art and the data. |
| `deploy/health.sh` | The check GitHub runs against the live game every 10 minutes (`.github/workflows/health.yml`). |

## Run it on your machine

Needs Node 22.5 or newer (the saves use the built-in SQLite).

```bash
npm install
npm run dev:server     # game server: ws://localhost:2567, API http://localhost:2568
npm run dev:client     # the game: http://localhost:5173
```

- **Signing in without a wallet extension:** open `http://localhost:5173/?testwallet=anyname`. A dev
  build makes a throwaway wallet in the page for that name (`client/src/devwallet.ts`). The live
  game does not have this.
- **Being admin on your own server:** start it with `PP_ADMIN_WALLETS=<your wallet address>`.
- **Saves** go to the folder the server starts in, or to `PP_DATA_DIR` if you set it.
- **Map pictures** are loaded from the live game through the dev server's `/cdn` proxy
  (`client/vite.config.ts`).

`npm run build` type-checks everything and builds the client into `client/dist`.

## Tests

```bash
cd server && npx tsx --test src/*.test.ts     # one test file per system
cd client && npx tsc --noEmit -p .            # type-check the client
```

## Server settings

Environment variables the game server reads. None is needed to run it locally.

| Variable | What it does |
|---|---|
| `PP_DATA_DIR` | Where saves and every other stored file live. |
| `PORT`, `LB_PORT` | The game socket (2567) and the HTTP API (2568). |
| `PP_SHADOW`, `PP_ENFORCE`, `PP_OWN` | The server's checks: log them, refuse on them, and own the inventory. The live game runs all three. |
| `PP_ADMIN_WALLETS` | Wallet addresses that are admins. |
| `PP_INSTANCE_CAP` | Players per map instance (30 without it). |
| `HELIUS_RPC_URL` | The Solana connection. Without it the public one is used. |
| `HELIUS_RPC_URL_BACKUP` | Used when the first one can't answer; after it, the public one. |

The rest are explained where they are read in `server/src/`.

## Game data

- **Encounters** (`client/public/data/encounters.json`): each map has what its own list gives it,
  on land and in water, and nothing else.
- **Maps** (`client/public/maps/mapN.json`): size, collision layers, exits, NPCs, shops and signs.
  `shared/src/index.ts` has the shape.
- **Pokédex, moves, learnsets and abilities** are JSON in `client/public/data/`, read by the client
  and the server alike, so the two cannot disagree.

## Map Maker

`client/src/mapmaker/` is a map editor that runs inside the dev server: paint collision and
pictures, place NPCs, warps, shops and wild Pokémon, and play-test. Start it with `npm run mapmaker`.
It also has a repository of its own: [pokeplay-mapmaker](https://github.com/pokeplaygh/pokeplay-mapmaker).

## What is not in this repository

- How the live game is deployed and released, and the server it runs on.
- The end-to-end tests and the working notes.
- Keys, settings files, saves and any player data.
- Commit history (each refresh replaces the last).

## Reporting a problem

Found a bug or a way to cheat? Tell the moderators on the game's Discord (type `/discord` in the
game for the invite) rather than in a public issue, so it can be fixed before it is used.

## Credits

Pokémon and all related names, art and music belong to Nintendo, Game Freak and The Pokémon Company.
PokePlay is an unofficial fan project and is not affiliated with or endorsed by them.

Built with Phaser, Colyseus, Vite and the Pokémon Showdown simulator.
