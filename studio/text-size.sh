#!/usr/bin/env bash
# #4690: the same exports from main's site and from the PR's, in one Safari on the iPhone Simulator. Run on the warm harness from the PR's checkout:
#   bash text-size.sh <the PR's base commit on main, in full>
# It only makes the files. Judge them with compare-pages.py against the same exports made on a computer.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); BASE=$1; main_server=
trap '[ -z "$main_server" ] || kill "$main_server" 2>/dev/null || true; git checkout -q HEAD -- docs/src' EXIT
(cd docs && npm ci > /dev/null)
site() { # name, whether it must have the rule
  rm -rf docs/dist; (cd docs && npm run build:e2e > "$RUNNER_TEMP/build-$1.log" 2>&1) || { tail -30 "$RUNNER_TEMP/build-$1.log"; exit 1; }
  n=$( (grep -rlE 'text-size-adjust:100%\}\.feybon>section' docs/dist --include='*.js' || true) | wc -l | tr -d ' '); echo "$1: $n file(s) with the new rule, docs/src $(git diff --cached --name-only HEAD -- docs/src | wc -l | tr -d ' ') file(s) from main"
  if [ "$2" = yes ]; then [ "$n" -gt 0 ]; else [ "$n" = 0 ]; fi || { echo "the $1 build is not the one named"; exit 1; }
}
git cat-file -e "$BASE^{commit}" 2>/dev/null || git fetch -q --depth=1 origin "$BASE" # in a throwaway clone only: it cuts the history there
git checkout -q "$BASE" -- docs/src; site main no; rm -rf docs/dist-main; mv docs/dist docs/dist-main
git checkout -q HEAD -- docs/src; site fix yes; echo fix > docs/dist/.prebuilt
for d in docs/dist docs/dist-main; do gunzip -c "$HERE/webpage.html.gz" > $d/webpage.html; done
(cd docs && exec node --input-type=module -e "import { preview } from 'astro'; const s = await preview({ root: process.cwd(), outDir: './dist-main', server: { port: 4322, headers: { 'Access-Control-Allow-Origin': '*' } }, vite: { preview: { strictPort: true } } }); await s.closed();") > "$RUNNER_TEMP/main-server.log" 2>&1 &
main_server=$!
for _ in $(seq 60); do curl -sf http://localhost:4322/studio/ >/dev/null && break; sleep 1; done; curl -sf http://localhost:4322/studio/ >/dev/null
KINDS=${KINDS:-pdf,editable,print} ARMS="${ARMS:-main=http://localhost:4322 fix=http://localhost:4321}" bash "$HERE/run-studio.sh"
