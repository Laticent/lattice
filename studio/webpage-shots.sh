#!/usr/bin/env bash
# #4706: what a deck downloaded as a webpage looks like in Safari on the iPhone Simulator. No build and no WebDriver: finished files, two
# pictures of each. webpage: main and the fix, light and dark. plain: the command line's .html from main, as it is and with the rule added by hand. Run on the warm harness from any checkout: bash webpage-shots.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); OUT=platform-suite-artifacts/ios-safari; W=$(mktemp -d); mkdir -p "$OUT"; server=
trap '[ -z "$server" ] || kill "$server" 2>/dev/null || true; xcrun simctl shutdown all || true' EXIT
for f in main-light main-dark fix-light fix-dark plain-light plain-ruled; do gunzip -c "$HERE/webpage-shots/$f.html.gz" > "$W/$f.html"; done
python3 -u -m http.server 4333 --bind 127.0.0.1 --directory "$W" > "$W/log" 2>&1 & server=$!
rt=$(xcrun simctl list runtimes --json | jq -r '[.runtimes[] | select(.platform == "iOS" and .isAvailable)] | sort_by(.version | split(".") | map(tonumber)) | last.identifier')
type=$(xcrun simctl list devices available --json | jq -r --arg rt "$rt" '[.devices[$rt][] | select(.name | test("^iPhone [0-9]+ Pro$"))] | last.deviceTypeIdentifier')
xcrun simctl shutdown all || true
udid=$(xcrun simctl create webpage-shots "$type" "$rt"); echo "$type on $rt"; xcrun simctl boot "$udid"; xcrun simctl bootstatus "$udid" -b | tail -1
# The Simulator's own start-up work swamps the Mac: go on when the 1-minute load is under 40, or after 4 minutes.
for _ in $(seq 24); do l=$(sysctl -n vm.loadavg | awk '{print int($2)}'); echo "load $l"; [ "$l" -lt 40 ] && break; sleep 10; done
missing=0
for f in main-light fix-light main-dark fix-dark plain-light plain-ruled; do
  for try in 1 2 3; do xcrun simctl openurl "$udid" "http://127.0.0.1:4333/$f.html" && break; echo "$f: open $try failed"; sleep 10; done
  for _ in $(seq 60); do grep -q "GET /$f.html" "$W/log" && break; sleep 1; done
  grep -q "GET /$f.html" "$W/log" || { echo "$f: Safari never asked for the page"; missing=1; continue; }
  # Two pictures 5 s apart that show the same page: the clock in the status bar may move, so a person judges them.
  sleep 15; xcrun simctl io "$udid" screenshot "$OUT/webpage-$f-1.png" >/dev/null 2>&1; sleep 5; xcrun simctl io "$udid" screenshot "$OUT/webpage-$f-2.png" >/dev/null 2>&1
  ls -l "$OUT/webpage-$f-"*.png
done
exit "$missing"
