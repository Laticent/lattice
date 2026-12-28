#!/usr/bin/env bash
# Does photographing slides freeze Safari on the iPhone Simulator? main's camera, then the branch's. Run on a macOS runner, in this folder.
set -euo pipefail
ROUNDS=${ROUNDS:-20}
rm -f results.txt reopen freeze-*.txt
TYPE=$(xcrun simctl list devicetypes | grep -oE 'com.apple.CoreSimulator.SimDeviceType.iPhone-1[5-7]\b' | tail -1)
RUNTIME=$(xcrun simctl list runtimes | grep -oE 'com.apple.CoreSimulator.SimRuntime.iOS-[0-9-]+' | tail -1)
DEVICE=$(xcrun simctl create freeze-check "$TYPE" "$RUNTIME"); trap 'xcrun simctl delete "$DEVICE" || true; kill "${SERVER:-0}" 2>/dev/null || true' EXIT
echo "$TYPE $RUNTIME"; xcrun simctl boot "$DEVICE"; xcrun simctl bootstatus "$DEVICE" -b
# main's camera first: on Linux this page freezes with it, so it is the control. Then the branch's, the same number of rounds.
for ARM in main=b-main.js branch=b-branch.js; do
  node serve.mjs "$ROUNDS" "$ARM" & SERVER=$!
  sleep 2; xcrun simctl openurl "$DEVICE" http://localhost:4777/
  while kill -0 "$SERVER" 2>/dev/null; do
    # A frozen page cannot reload itself: close Safari and open it again.
    if [ -f reopen ]; then rm reopen; xcrun simctl terminate "$DEVICE" com.apple.mobilesafari || true; sleep 2; xcrun simctl openurl "$DEVICE" http://localhost:4777/; fi
    sleep 2
  done
  xcrun simctl terminate "$DEVICE" com.apple.mobilesafari || true
done
xcrun simctl io "$DEVICE" screenshot last.png || true
cat results.txt
