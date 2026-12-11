#!/usr/bin/env bash
# Release to live. Two speeds (the user's call, 2026-12-08: the full check every time takes too long;
# Claude keeps track and recommends --full when a change warrants it):
#
#   bash deploy/release.sh          QUICK: map pictures, live deploy, then live checks (map images + health)
#   bash deploy/release.sh --full   FULL: staging first (fresh saves, map images, the two-account twin),
#                                   and live only if all of that passes
#
# Both: refuse unless on main with a clean tree (what goes live is what is committed), and put any Map
# Maker pictures (maptex/) on the image mirror first (deploy/publish-maps.sh).
# A quick release lists what changed since the last FULL check (kept in local/last-full-release), so
# it is easy to see when one is due: changes to server/ or shared/ (battles, economy, saves) want --full.
set -uo pipefail
cd "$(dirname "$0")/.."
FULL=0; [ "${1:-}" = --full ] && FULL=1
MARK=local/last-full-release
stop() { echo "⛔ $1 — live NOT deployed"; exit 1; }

[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || stop "not on main"
[ -z "$(git status --porcelain --untracked-files=no)" ] || stop "uncommitted changes"
echo "== releasing $(git log -1 --format='%h %s') ($([ $FULL = 1 ] && echo FULL || echo quick))"

if [ $FULL = 0 ]; then
  last=$(cat "$MARK" 2>/dev/null || true)
  if [ -n "$last" ] && git cat-file -e "$last" 2>/dev/null; then
    n=$(git rev-list --count "$last"..HEAD)
    risky=$(git diff --name-only "$last" HEAD -- server shared | grep -v '\.test\.ts$' | wc -l)
    echo "   since the last full check ($last): $n commit(s), $risky server/shared file(s) changed"
    [ "$risky" -gt 0 ] && echo "   (server/shared changed: a full check is worth doing soon: bash deploy/release.sh --full)"
  else
    echo "   no full check on record yet"
  fi
fi

# Map Maker pictures (maptex/) go onto the image mirror FIRST: staging reads that same mirror, so the
# staging check sees them, and the map files that use them ship with the deploy after it. Nothing in
# the game asks for them until those map files are live, except an edited existing map, whose new
# pictures show (with its old layout) for the few minutes until the live step.
echo "== Map Maker pictures"
bash deploy/publish-maps.sh || stop "the Map Maker pictures could not be published"

if [ $FULL = 1 ]; then
  echo "== staging: fresh saves, deploy"
  bash deploy/staging-reset.sh 2>&1 | tail -n 1
  bash deploy/staging.sh 2>&1 | tail -n 2
  curl -s -m 15 -o /dev/null -w '%{http_code}' https://staging.pokeplay.fun/ | grep -q 200 || stop "staging does not answer"
  echo "== checks on staging"
  python3 deploy/check-maps.py https://staging.pokeplay.fun || stop "map images do not load on staging"
  out=$(bash server/e2e/staging.sh 2>&1)
  echo "$out" | grep -E '✗|ALL PASS|FAIL' | tail -n 15
  echo "$out" | grep -q 'ALL PASS' || stop "the staging two-account check did not pass"
fi

echo "== live deploy"
./deploy.sh 2>&1 | tail -n 3
bundle=$(curl -s -m 15 https://play.pokeplay.fun/ | grep -o 'index-[A-Za-z0-9_-]*\.js' | head -n 1)
[ -n "$bundle" ] || { echo "⚠ live does not answer after the deploy — check it NOW"; exit 1; }
python3 deploy/check-maps.py https://play.pokeplay.fun || { echo "⚠ live is deployed but map images fail — check it NOW"; exit 1; }
bash deploy/health.sh >/dev/null || { bash deploy/health.sh; echo "⚠ live is deployed but the health check fails — check it NOW"; exit 1; }
[ $FULL = 1 ] && { mkdir -p local; git rev-parse --short HEAD > "$MARK"; }
echo "✅ released: live serves $bundle"
