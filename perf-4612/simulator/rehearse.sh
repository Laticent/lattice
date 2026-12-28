#!/usr/bin/env bash
# The posted job on Linux, start to end, in a fresh clone: a fake Mac around run.sh, and a real WebKit behind it.
#   bash rehearse.sh <repo to clone> <command file> <empty work folder>
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); W=$3; B=$W/bin; mkdir -p "$B" "$W/temp" "$W/xc/Applications/Simulator.app"; export W HERE
git clone -q --no-hardlinks "$1" "$W/repo"; cd "$W/repo"; git remote set-url origin "$(git -C "$1" remote get-url origin)"
f() { { echo '#!/bin/bash'; cat; } > "$B/$1"; chmod +x "$B/$1"; }
f xcodebuild <<<'echo "Xcode 26.1"'; f xcode-select <<<"echo $W/xc"; f open <<<'exit 0'; f sysctl <<<'echo "{ 12.1 50 60 }"'
f sudo <<<'exit 0'
f osascript <<<"touch $W/turn"
f vmmap <<<'awk "/^Private_/ {n+=\$2} END {printf \"Physical footprint:         %.1fM\\n\", n/1024}" /proc/$2/smaps_rollup'
f xcrun <<'X'
case "$*" in
  *"runtimes --json"*) echo '{"runtimes":[{"platform":"iOS","isAvailable":true,"version":"26.1","identifier":"rt"}]}';;
  *"available --json"*) echo '{"devices":{"rt":[{"name":"iPhone 17","deviceTypeIdentifier":"dt"}]}}';;
  *"simctl create"*) echo UDID1;;
  *lowMemory*) sed 's/^MemAvailable:.*/MemAvailable:     200000 kB/' "$MEMINFO.real" > "$MEMINFO"; (sleep 11; cat "$MEMINFO.real" > "$MEMINFO") > /dev/null 2>&1 & ;;
esac
X
f safaridriver <<'X'
case "$*" in *--port*) exec env REPO="$W/repo" TURN="$W/turn" node "$HERE/wd-linux.mjs";; esac
X
# vmmap and ps speak of the Simulator's processes: here, of WebKit's page process.
f ps <<'X'
case "$*" in "-axo pid=,command=") /bin/ps -eo pid=,args= | grep WPEWebProcess | grep -v grep | sed 's/$/ CoreSimulator WebContent/';; *) exec /bin/ps "$@";; esac
X
export MEMINFO=$W/meminfo; cat /proc/meminfo > "$MEMINFO.real"; cat /proc/meminfo > "$MEMINFO"
unshare --mount --propagation private sh -c 'mount --bind "$MEMINFO" /proc/meminfo && exec "$@"' sh env PATH="$B:$PATH" RUNNER_TEMP="$W/temp" bash "$2"
