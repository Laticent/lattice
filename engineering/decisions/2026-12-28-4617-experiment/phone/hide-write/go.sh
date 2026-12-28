# From the repo root. Needs no build. Borrows run.sh's codec-support mode: a plain page server and one iPhone.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); D=docs/scripts/ios-safari-hidewrite; OUT=$PWD/platform-suite-artifacts/ios-safari
trap 'rm -rf docs/scripts/ios-safari-hidewrite' EXIT
mkdir -p "$OUT" "$D" && cp -R docs/scripts/ios-safari/. "$D/" && node "$HERE/patch.cjs" "$D" "$HERE/hidewrite.mjs" && node --check "$D/run.mjs" && bash -n "$D/run.sh" || exit 1
export RUNNER_TEMP="${RUNNER_TEMP:-$(mktemp -d)}"
rc=0; PROBE=codec-support DEVICES=iPhone SUITE_DEADLINE="${SUITE_DEADLINE:-900}" bash "$D/run.sh" > "$OUT/hidewrite.log" 2>&1 || rc=$?
grep -E '^(WRITE|NOTE|VERDICT|iPhone:|runtime:)' "$OUT/hidewrite.log" | cut -c1-600
[ "$rc" = 0 ] || tail -15 "$OUT/hidewrite.log" | cut -c1-300
echo "exit $rc"; exit $rc
