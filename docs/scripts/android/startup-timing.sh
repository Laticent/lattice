#!/usr/bin/env bash
# THROWAWAY (#4380, owner's pick 2026-12-21: "Throwaway branch"): times the Studio's cold start and first Next slide on an
# Android emulator, main against this branch, then the branch is deleted. Built from run.sh's emulator steps.
# Both docs sites are built here: the head from this checkout, the base from main in a worktree.
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
OUT="$ROOT/platform-suite-artifacts/android"
mkdir -p "$OUT"
API=${ANDROID_API:-34}
IMAGE="system-images;android-$API;google_apis;x86_64"
BOOT_LIMIT=${BOOT_LIMIT:-420}
infra() { echo "$1" >&2; printf 'no-session\n' > "$ROOT/platform-suite-artifacts/no-session"; exit 3; }

echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules >/dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm

SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-/usr/local/lib/android/sdk}}"
SDKMANAGER="$SDK/cmdline-tools/latest/bin/sdkmanager"
AVDMANAGER="$SDK/cmdline-tools/latest/bin/avdmanager"
yes | "$SDKMANAGER" --licenses >/dev/null || true
"$SDKMANAGER" --install emulator platform-tools "$IMAGE" >/dev/null
ADB="$SDK/platform-tools/adb"
export ANDROID_AVD_HOME="${RUNNER_TEMP:-$HOME}/android-avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | "$AVDMANAGER" create avd --force -n probe -k "$IMAGE" -d pixel_6
"$SDK/emulator/emulator" -list-avds | grep -qx probe || infra "avdmanager did not make the 'probe' AVD"

# Boot the emulator first: it boots while the base builds.
"$SDK/emulator/emulator" -avd probe -cores 4 -memory 4096 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > "$OUT/emulator.log" 2>&1 &
emu=$!

# HEAD: this branch's docs site. BASE: main at this branch's merge base, built in a worktree.
[ -f docs/dist/.prebuilt ] || (cd docs && npm ci && npm run build:e2e)
(cd docs && npm ci)
# The base is the main commit #4380's latest merge took in (c57e5641^2), pinned: the runner's checkout is shallow, so
# `git merge-base` against main finds no common ancestor (the first dispatch, run 50702914777, exited on it).
BASE_SHA=${BASE_SHA:-24d87f1529cf0cb33bdd8f310963b533aa1cc31b}
git fetch --no-tags --depth=1 origin "$BASE_SHA"
echo "base: main @ $BASE_SHA; head: $(git rev-parse HEAD)"
git worktree add -q --detach "$RUNNER_TEMP/base" "$BASE_SHA"
(cd "$RUNNER_TEMP/base" && npm ci --no-audit --no-fund >/dev/null && npm run build >/dev/null && cd docs && npm ci --no-audit --no-fund >/dev/null && npm run build:e2e >/dev/null)

(cd docs && PREVIEW_PORT=4321 PREVIEW_HOST=127.0.0.1 exec node scripts/preview-e2e.mjs > "$OUT/preview-head.log" 2>&1) &
s1=$!
(cd "$RUNNER_TEMP/base/docs" && PREVIEW_PORT=4322 PREVIEW_HOST=127.0.0.1 exec node scripts/preview-e2e.mjs > "$OUT/preview-base.log" 2>&1) &
s2=$!
trap 'kill "$s1" "$s2" "$emu" 2>/dev/null || true' EXIT
for p in 4321 4322; do
  for _ in $(seq 1 120); do curl -sf "http://127.0.0.1:$p/studio/" >/dev/null && break; sleep 1; done
  curl -sf "http://127.0.0.1:$p/studio/" >/dev/null
done

booted=0
for _ in $(seq 1 "$BOOT_LIMIT"); do
  kill -0 "$emu" 2>/dev/null || { tail -20 "$OUT/emulator.log" >&2; infra "the emulator exited"; }
  if [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then booted=1; break; fi
  sleep 1
done
[ "$booted" = 1 ] || infra "the emulator did not finish booting within ${BOOT_LIMIT} s"
"$ADB" shell pm list packages com.android.chrome | grep -q com.android.chrome || infra "this system image has no Chrome"
"$ADB" root >/dev/null; timeout 60 "$ADB" wait-for-device
"$ADB" shell 'echo "_ --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line; chmod 644 /data/local/tmp/chrome-command-line'
"$ADB" shell am set-debug-app --persistent com.android.chrome
"$ADB" shell pm grant com.android.chrome android.permission.POST_NOTIFICATIONS || true
"$ADB" shell settings put global window_animation_scale 0
"$ADB" shell settings put global transition_animation_scale 0
"$ADB" shell settings put global animator_duration_scale 0
"$ADB" shell am force-stop com.android.chrome
"$ADB" shell am start -a android.intent.action.VIEW -d about:blank com.android.chrome >/dev/null
for _ in $(seq 1 60); do "$ADB" shell cat /proc/net/unix 2>/dev/null | grep -q chrome_devtools_remote && break; sleep 1; done
"$ADB" forward tcp:9222 localabstract:chrome_devtools_remote
curl -sf http://127.0.0.1:9222/json/version || infra "Chrome's DevTools socket did not answer"
echo "Android $("$ADB" shell getprop ro.build.version.release | tr -d '\r'), Chrome $("$ADB" shell dumpsys package com.android.chrome | grep -m1 versionName | tr -d '\r ')"

ARMS="base=http://10.0.2.2:4322/studio/,head=http://10.0.2.2:4321/studio/" RUNS="${RUNS:-8}" OUT="$OUT" node docs/scripts/android/startup-timing.mjs
