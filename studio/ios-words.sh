#!/usr/bin/env bash
# #4690, #4698 and #4699 together, against main, in one Safari on the iPhone Simulator. Run on the warm harness from any checkout of the repo:
#   bash ios-words.sh <main's commit> <the commit that merges the three branches into it>, both in full
# It only makes the files. Judge them with compare-pages.py, compare-pptx.py, compare-odp.py and sizes.py against the same exports made on a computer.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); BASE=$1 FIX=$2 START=$(git rev-parse HEAD); main_server=
trap '[ -z "$main_server" ] || kill "$main_server" 2>/dev/null || true; git checkout -q -f "$START"' EXIT
for c in "$BASE" "$FIX"; do git fetch -q --depth=1 origin "$c"; done # in a throwaway clone only: it cuts the history there
site() { # name, commit, whether it must have the changes, where it goes
  git checkout -q -f "$2"; echo "$1 is $(git rev-parse HEAD)"
  n=$( (grep -lE 'inkBoxes|html\{-webkit-text-size-adjust:100%;text-size-adjust' docs/src/lib/calco/reader.ts docs/src/playground/frame-css.js lib/export/player-core.mjs || true) | wc -l | tr -d ' ')
  [ "$n" = "$3" ] || { echo "the $1 commit has $n of the 3 changes, not $3"; exit 1; }
  npm ci > /dev/null; npm run build > "$RUNNER_TEMP/root-$1.log" 2>&1 || { tail -30 "$RUNNER_TEMP/root-$1.log"; exit 1; }
  (cd docs && npm ci > /dev/null && npm run build:e2e > "$RUNNER_TEMP/build-$1.log" 2>&1) || { tail -30 "$RUNNER_TEMP/build-$1.log"; exit 1; }
  gunzip -c "$HERE/webpage-$1.html.gz" > docs/dist/webpage.html
  [ "$4" = docs/dist ] || { rm -rf "$4"; mv docs/dist "$4"; }
}
# main's site waits outside the checkout: inside, the next build's ownership check reads its decks as shipped ones.
KEPT="$RUNNER_TEMP/dist-main"; [ -z "${REUSE_MAIN:-}" ] || [ ! -f docs/dist-main/webpage.html ] || { rm -rf "$KEPT"; mv docs/dist-main "$KEPT"; echo "using the main site an earlier command built"; }
[ -n "${REUSE_MAIN:-}" ] && [ -f "$KEPT/webpage.html" ] || { rm -rf docs/dist-main; site main "$BASE" 0 "$KEPT"; }
site fix "$FIX" 3 docs/dist; echo fix > docs/dist/.prebuilt; mv "$KEPT" docs/dist-main
(cd docs && exec node --input-type=module -e "import { preview } from 'astro'; const s = await preview({ root: process.cwd(), outDir: './dist-main', server: { port: 4322, headers: { 'Access-Control-Allow-Origin': '*' } }, vite: { preview: { strictPort: true } } }); await s.closed();") > "$RUNNER_TEMP/main-server.log" 2>&1 &
main_server=$!
for _ in $(seq 60); do curl -sf http://localhost:4322/studio/ >/dev/null && break; sleep 1; done; curl -sf http://localhost:4322/studio/ >/dev/null
KINDS=${KINDS:-pdf,print,editable,odp} ARMS="${ARMS:-main=http://localhost:4322 fix=http://localhost:4321}" bash "$HERE/run-studio.sh"
