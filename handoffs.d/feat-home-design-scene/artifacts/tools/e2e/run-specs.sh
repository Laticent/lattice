#!/bin/bash
# usage: run.sh <name> <workers> <playwright args...>: one run, JSON result, a summary per spec and project.
D=/tmp/claude-0/s/295132634508/scratchpad/s2/ev7; n=$1; w=$2; shift 2
cd /home/user/feybon-s2/docs || exit 1
export E2E_RECORD=off CHROME_PATH=${CHROME_PATH:-/opt/pw-browsers/chromium} PLAYWRIGHT_JSON_OUTPUT_NAME=$D/$n.json
echo "start $(date -u +%H:%M:%SZ) head $(git rev-parse --short HEAD) args: $*" > $D/$n.status
npx playwright test "$@" --workers=$w --reporter=json > $D/$n.out 2>&1; x=$?
python3 $D/sum.py $n >> $D/$n.status 2>&1
echo "DONE exit=$x $(date -u +%H:%M:%SZ)" >> $D/$n.status
