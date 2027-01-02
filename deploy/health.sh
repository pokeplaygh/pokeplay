#!/usr/bin/env bash
# Is the live game up? Checks what a player needs, from outside the server:
#   the page, its game code, the game server's own API, a map file and a map picture.
# Exit 0 = healthy; 1 = something a player would notice is broken (each failure is named).
# GitHub runs this every 30 minutes (.github/workflows/health.yml); a failed run emails the repo owner.
#   bash deploy/health.sh                       (live)
#   bash deploy/health.sh https://staging.pokeplay.fun
set -uo pipefail
H=${1:-https://play.pokeplay.fun}
fail=0
C=(curl -s -m 20 --retry 2 --retry-delay 5 --retry-all-errors)
check() { # name, ok?, detail
  if [ "$2" = 1 ]; then echo "✓ $1 ($3)"; else echo "✗ $1 ($3)"; fail=1; fi
}

page=$("${C[@]}" -w '\n%{http_code}' "$H/")
code=${page##*$'\n'}
bundle=$(printf '%s' "$page" | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -n 1)
check "the game page loads" "$([ "$code" = 200 ] && [ -n "$bundle" ] && echo 1)" "HTTP $code, ${bundle:-no game code linked}"

if [ -n "$bundle" ]; then
  r=$("${C[@]}" -o /dev/null -w '%{http_code} %{size_download}' "$H/$bundle")
  check "the game code downloads" "$([ "${r%% *}" = 200 ] && [ "${r##* }" -gt 10000 ] && echo 1)" "HTTP ${r%% *}, ${r##* } bytes"
fi

# The game server itself (not the web server in front of it): an unsigned sign-in must be refused
# by the game's own code with JSON. A 502/504 here means the game server is down.
r=$("${C[@]}" -X POST -H 'content-type: application/json' -d '{}' -w '\n%{http_code}' "$H/profile/session")
code=${r##*$'\n'}; body=${r%$'\n'*}
check "the game server answers" "$([[ "$code" =~ ^4 ]] && [[ "$body" == \{* ]] && echo 1)" "HTTP $code"

r=$("${C[@]}" -w '\n%{http_code}' "$H/maps/map1.json")
code=${r##*$'\n'}; body=${r%$'\n'*}
check "a map file loads (Pallet Town)" "$([ "$code" = 200 ] && [[ "$body" == *'"collision1"'* ]] && echo 1)" "HTTP $code"

r=$("${C[@]}" -o /dev/null -w '%{http_code} %{content_type}' "$H/cdn/Maps//MapTextures/1/1_0.png.webp")
check "a map picture loads" "$([ "${r%% *}" = 200 ] && [[ "$r" == *image/* ]] && echo 1)" "$r"

if [ $fail = 0 ]; then echo "✅ $H is healthy"; else echo "❌ $H has a problem a player would notice"; fi
exit $fail
