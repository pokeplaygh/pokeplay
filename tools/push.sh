#!/usr/bin/env bash
# Push main to GitHub, then refresh the pokeplaygh mirrors, in one go.
#   bash tools/push.sh          push + mirror
#   bash tools/push.sh --dry    check + mirror dry run, push nothing
# Stops before pushing if you're not on main or have uncommitted changes to tracked files
# (the mirror copies the working tree, so it must match what was pushed).
# The mirror only runs if the push worked.
set -euo pipefail
cd "$(dirname "$0")/.."

[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || { echo "⛔ not on main — nothing pushed"; exit 1; }
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "⛔ uncommitted changes — commit or undo them first; nothing pushed:"
  git status --short --untracked-files=no
  exit 1
fi

if [ "${1:-}" = --dry ]; then
  echo "== dry run: would push $(git log -1 --format='%h %s')"
  exec bash tools/github-mirror.sh --dry
fi

echo "== pushing $(git log -1 --format='%h %s')"
git push origin main
echo "== mirroring to github.com/pokeplaygh (takes a few minutes)"
bash tools/github-mirror.sh
