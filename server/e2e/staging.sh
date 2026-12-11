#!/usr/bin/env bash
# The live twin (live.ts) against the STAGING server: the real VPS, the real proxy, a production
# build, two new throwaway accounts. It refuses any host that is not a staging host, so it can never
# make accounts on live.
#   bash server/e2e/staging.sh                      (staging.pokeplay.fun)
#
# --no-experimental-websocket: Node's built-in WebSocket is refused by the proxy (seen on live),
# the `ws` package is not; without the built-in, colyseus.js falls back to `ws`.
[ -s ~/.nvm/nvm.sh ] && source ~/.nvm/nvm.sh
cd "$(dirname "$0")/.." || exit 1
H=${1:-staging.pokeplay.fun}
case "$H" in
  staging.*) ;;
  *) echo "refusing: $H is not a staging host"; exit 1 ;;
esac
TWIN_HTTP="https://$H" TWIN_WS="wss://$H" NODE_OPTIONS=--no-experimental-websocket npx tsx e2e/live.ts
