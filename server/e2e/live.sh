#!/usr/bin/env bash
# The live twin (see live.ts): a server started the way the live one runs, on a THROWAWAY data dir,
# and two new accounts playing by the rules on it. Stops any local server already running first.
#   bash server/e2e/live.sh
# It also counts the server's own complaints: a [battlecheck] / [healcheck] / refusal line about
# honest play would be a false alarm a real player would hit.
[ -s ~/.nvm/nvm.sh ] && source ~/.nvm/nvm.sh
cd "$(dirname "$0")/.." || exit 1
pkill -f "tsx src/index.ts" 2>/dev/null; sleep 1
d=$(mktemp -d)
env NODE_ENV=production PP_DATA_DIR="$d" PP_SHADOW=1 PP_ENFORCE=all PP_OWN=1 setsid nohup npx tsx src/index.ts > /tmp/e2e-live.log 2>&1 &
for i in $(seq 1 40); do grep -q -i "listening\|2567" /tmp/e2e-live.log 2>/dev/null && break; sleep 1; done
sleep 2
NODE_OPTIONS=--no-experimental-websocket npx tsx e2e/live.ts > /tmp/e2e-live.out 2>&1; code=$?
cat /tmp/e2e-live.out
echo "== server complaints about this play: $(grep -c -E '\[(battlecheck|healcheck|enforce|own|movecheck)[^]]*\]' /tmp/e2e-live.log)"
grep -E '\[(battlecheck|healcheck|enforce|own|movecheck)[^]]*\]' /tmp/e2e-live.log | cut -c1-200 | sort | uniq -c | sort -rn | head -n 8
pkill -f "tsx src/index.ts" 2>/dev/null
rm -rf "$d"
echo "== live twin exit $code"
exit $code
