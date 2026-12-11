#!/usr/bin/env bash
# Every end-to-end script, each against its own local server on a THROWAWAY data dir (never the
# real saves). Stops any local server already running on this machine first.
#   bash server/e2e/all.sh            all six
#   bash server/e2e/all.sh bot        just the battle bot
# Exit code: how many scripts failed.
[ -s ~/.nvm/nvm.sh ] && source ~/.nvm/nvm.sh
cd "$(dirname "$0")/.." || exit 1
failed=0
run() { # name, env...
  name=$1; shift
  pkill -f "tsx src/index.ts" 2>/dev/null; sleep 1
  d=$(mktemp -d)
  env PP_DATA_DIR="$d" "$@" setsid nohup npx tsx src/index.ts > "/tmp/e2e-$name.log" 2>&1 &
  for i in $(seq 1 40); do grep -q -i "listening\|2567" "/tmp/e2e-$name.log" 2>/dev/null && break; sleep 1; done
  sleep 2
  env "$@" npx tsx "e2e/$name.ts" > "/tmp/e2e-$name.out" 2>&1; code=$?
  echo "== $name exit $code"; grep -E "✗|FAIL|passed|PASS|Error" "/tmp/e2e-$name.out" | tail -n 8
  [ $code -ne 0 ] && failed=$((failed+1))
  pkill -f "tsx src/index.ts" 2>/dev/null
  rm -rf "$d"
}
want=${1:-all}
pick() { [ "$want" = all ] || [ "$want" = "$1" ]; }
pick room && run room PP_SHADOW=1 PP_QUESTS=1 PP_BATTLE_GAP_MS=0 PP_CLIENT_WILD=1 PP_FREE_MOVE=1
pick bot && run bot PP_SHADOW=1 PP_OPEN_REGIONS=1 PP_BATTLE_GAP_MS=0 PP_CLIENT_WILD=1 PP_FREE_MOVE=1
pick own && run own PP_SHADOW=1 PP_OWN=1 PP_BATTLE_GAP_MS=0 PP_CLIENT_WILD=1 PP_FREE_MOVE=1
pick enforce && run enforce PP_SHADOW=1 PP_ENFORCE=all PP_OPEN_REGIONS=1 PP_BATTLE_GAP_MS=0 PP_CLIENT_WILD=1 PP_FREE_MOVE=1
pick regions && run regions PP_SHADOW=1 PP_ENFORCE=all PP_OPEN_REGIONS=1 PP_BATTLE_GAP_MS=0 PP_CLIENT_WILD=1 PP_FREE_MOVE=1
pick regionlock && run regionlock PP_SHADOW=1 PP_ENFORCE=all
pick security && run security PP_SHADOW=1 PP_ENFORCE=all PP_OWN=1
pick features && run features PP_SHADOW=1 PP_AFK_MS=6000 PP_BATTLE_GAP_MS=0 PP_CLIENT_WILD=1 PP_FREE_MOVE=1
# (the World Boss's admin is a throwaway test key from a fixed seed in e2e/worldboss.ts)
pick worldboss && run worldboss PP_SHADOW=1 PP_OWN=1 PP_BATTLE_GAP_MS=0 PP_CLIENT_WILD=1 PP_FREE_MOVE=1 PP_ADMIN_WALLETS=8ESb6S2iPPgUes97tCQJPn7PTNbkWtfQLGqKgFXyvwrr
echo "e2e scripts failing: $failed"
exit $failed
