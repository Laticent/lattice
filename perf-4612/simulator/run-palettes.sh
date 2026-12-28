#!/usr/bin/env bash
# #4612 beside main in Safari on the iPhone Simulator, upright then sideways. Run on the warm harness, from the repo root:
#   bash run-palettes.sh <main's commit> <the PR's commit>, both in full
# It builds both sites, lends run.mjs one probe, and puts everything back. RULE.md says what counts as clean.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); MAIN=$1 NEW=$2 START=$(git rev-parse HEAD) D=docs/scripts/ios-safari; T=${RUNNER_TEMP:?}
trap 'git checkout -q -f "$START"; rm -f $D/palettes-*' EXIT
for c in "$MAIN" "$NEW"; do git cat-file -e "$c^{commit}" 2>/dev/null || git fetch -q --depth=1 origin "$c"; done
site() { # name, commit
  local t0=$SECONDS; git checkout -q -f "$2"; [ "$(git rev-parse HEAD)" = "$2" ]
  has=$(grep -c standsIn docs/src/lib/live-panes.ts 2>/dev/null || true); case "$1:${has:-0}" in main:0|new:[1-9]*) ;; *) echo "$1 is the wrong commit"; exit 1 ;; esac
  { npm ci && npm run build; } > "$T/root-$1.log" 2>&1 || { tail -30 "$T/root-$1.log"; exit 1; }
  (cd docs && npm ci && npm run build:e2e) > "$T/site-$1.log" 2>&1 || { tail -30 "$T/site-$1.log"; exit 1; }
  echo "$1 is $2, built in $((SECONDS - t0)) s"
}
# Main's site waits outside the checkout: inside, the next build's ownership check reads its decks as shipped ones.
KEPT="$T/palettes-main"
if [ "$(cat "$KEPT/.commit" 2>/dev/null || true)" = "$MAIN" ]; then echo "main's site is here from an earlier command"; else site main "$MAIN"; rm -rf "$KEPT"; mv docs/dist "$KEPT"; echo "$MAIN" > "$KEPT/.commit"; fi
if [ "$(cat docs/dist/.commit 2>/dev/null || true)" = "$NEW" ]; then echo "the PR's site is here from an earlier command"; git checkout -q -f "$NEW"; else site new "$NEW"; echo "$NEW" > docs/dist/.commit; fi
echo "$NEW" > docs/dist/.prebuilt
cp "$HERE"/palettes-{driver.mjs,server.mjs,page.js} $D/
node - "$D/run.mjs" <<'JS'
const fs = require('node:fs'); const f = process.argv[2]; const s = fs.readFileSync(f, 'utf8'); const at = "const result = PROBE === 'jpeg'";
if (s.split(at).length !== 2) throw new Error('run.mjs has moved: no single place for the probe');
fs.writeFileSync(f, s.replace(at, "const result = PROBE === 'palettes' ? await runPalettesProbe(id) : PROBE === 'jpeg'") + `
async function runPalettesProbe(id) {
	const { runAll } = await import('./palettes-driver.mjs'); const { simulatorWebContentMB } = await import('./photo-memory.mjs');
	const js = (script) => wd('POST', \`/session/\${id}/execute/sync\`, { script, args: [] });
	const source = fs.readFileSync(path.join(here, 'show-editor.js'), 'utf8') + '\\n' + fs.readFileSync(path.join(here, 'palettes-page.js'), 'utf8');
	const call = async (name, ...args) => {
		const r = await wd('POST', \`/session/\${id}/execute/async\`, { script: \`\${source}\\nconst a = [...arguments]; const done = a.pop(); globalThis[a.shift()](...a).then((v) => done({ v }), (e) => done({ error: String(e?.message || e) }));\`, args: [name, ...args] });
		if (!r || r.error) throw new Error(\`\${name}: \${r?.error || 'no answer'}\`);
		return r.v;
	};
	const tap = async (x, y) => {
		await wd('POST', \`/session/\${id}/actions\`, { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] });
		await wd('DELETE', \`/session/\${id}/actions\`).catch(() => {});
	};
	const turnUp = async () => {
		let [w, h] = await js('return [innerWidth, innerHeight];'); if (w <= h) return;
		execFileSync('osascript', ['-e', 'tell application "Simulator" to activate', '-e', 'delay 1', '-e', 'tell application "System Events" to tell process "Simulator" to click menu item "Rotate Right" of menu 1 of menu bar item "Device" of menu bar 1'], { timeout: 30000 });
		for (let i = 0; i < 60 && w > h; i++) { await sleep(500); [w, h] = await js('return [innerWidth, innerHeight];'); }
		if (w > h) throw new Error('the phone did not turn upright again');
	};
	// WebKit listens for this name on every Apple system, to rehearse a low-memory warning; the wait lets it finish giving back.
	const warn = async () => { execFileSync('xcrun', ['simctl', 'spawn', UDID, 'notifyutil', '-p', 'org.WebKit.lowMemory'], { timeout: 60000 }); await sleep(12000); };
	const page = async (n) => { const png = Buffer.from(await wd('GET', \`/session/\${id}/screenshot\`), 'base64'); fs.writeFileSync(path.join(OUT, \`palettes-\${n}.png\`), png); return png; };
	const r = await runAll({ warn, js, call, tap, turnUp, page, nav: (url) => wd('POST', \`/session/\${id}/url\`, { url }), sideways: () => turnSimulatorSideways(id), shot: async (n) => deviceShot(n), footprints: simulatorWebContentMB, root: ROOT, out: OUT, dist: { main: process.env.MAIN_SITE, new: path.join(ROOT, 'docs/dist') } });
	const at = await js('return [navigator.userAgent, innerWidth];'); return { ...r, ua: at[0], width: at[1] };
}
`);
JS
node --check $D/run.mjs
# The Simulator's own start-up work swamps the Mac for minutes: open Safari when the 1-minute load is under 40, or after 12 minutes.
node - "$D/run.sh" <<'JS'
const fs = require('node:fs'); const f = process.argv[2]; const s = fs.readFileSync(f, 'utf8'); const at = '    echo "$family: boot took $((SECONDS - t0)) s"\n';
if (s.split(at).length !== 2) throw new Error('run.sh has moved: no single place to wait for the load');
fs.writeFileSync(f, s.replace(at, () => `${at}    for _ in $(seq 72); do l=$(sysctl -n vm.loadavg | awk '{print int($2)}'); echo "load $l"; [ "$l" -lt 40 ] && break; sleep 10; done\n`));
JS
bash -n $D/run.sh
MAIN_SITE="$KEPT" PROBE=palettes DEVICES=iPhone bash $D/run.sh
