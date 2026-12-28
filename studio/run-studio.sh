#!/usr/bin/env bash
# The Studio's 40-slide PDF and PowerPoint exports in Safari on the iPhone Simulator, upright then sideways.
# Run on the warm harness, from the repo root: it lends run.mjs this one probe and takes it back afterwards.
# ARMS='main=http://localhost:4322 fix=http://localhost:4321' runs it once per site in one Safari, every build upright first.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); D=docs/scripts/ios-safari
trap 'git checkout -q -- $D/run.mjs $D/run.sh; rm -f $D/deck-export.mjs $D/deck-export-probe.js' EXIT
cp "$HERE/deck-export.mjs" "$HERE/deck-export-probe.js" $D/
node - "$D/run.mjs" <<'JS'
const fs = require('node:fs'); const f = process.argv[2]; const s = fs.readFileSync(f, 'utf8'); const at = "const result = PROBE === 'jpeg'";
if (s.split(at).length !== 2) throw new Error('run.mjs has moved: no single place for the probe');
fs.writeFileSync(f, s.replace(at, "const result = PROBE === 'deck-export' ? await runDeckExportProbe(id) : PROBE === 'jpeg'") + `
async function runDeckExportProbe(id) {
	const { runAll } = await import('./deck-export.mjs'); const os = await import('node:os');
	const js = (script) => wd('POST', \`/session/\${id}/execute/sync\`, { script, args: [] });
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'deck-export-probe.js'), 'utf8')); const seeded = new Set();
	const go = async (base, page) => {
		console.log(\`load \${os.loadavg()[0].toFixed(0)}: \${base}\${page}\`);
		if (!seeded.has(base)) { seeded.add(base); await wd('POST', \`/session/\${id}/url\`, { url: \`\${base}/\` }); await js(fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8')); }
		await wd('POST', \`/session/\${id}/url\`, { url: \`\${base}\${page}\` });
	};
	const call = async (name, ...args) => {
		const r = await wd('POST', \`/session/\${id}/execute/async\`, { script: \`\${source}\\nconst a = [...arguments]; const done = a.pop(); globalThis[a.shift()](...a).then((v) => done({ v }), (e) => done({ error: String(e?.message || e) }));\`, args: [name, ...args] });
		if (r?.error) throw new Error(\`\${name}: \${r.error}\`);
		return r.v;
	};
	const turnUp = async () => {
		let [w, h] = await js('return [innerWidth, innerHeight];'); if (w <= h) return;
		execFileSync('osascript', ['-e', 'tell application "Simulator" to activate', '-e', 'delay 1', '-e', 'tell application "System Events" to tell process "Simulator" to click menu item "Rotate Right" of menu 1 of menu bar item "Device" of menu bar 1'], { timeout: 30000 });
		for (let i = 0; i < 60 && w > h; i++) { await sleep(500); [w, h] = await js('return [innerWidth, innerHeight];'); }
		if (w > h) throw new Error('the phone did not turn upright again');
	};
	const arms = (process.env.ARMS || \`branch=\${BASE}\`).split(' ').map((a) => a.split(/=(.*)/s));
	return runAll({ arms, call, go, turnUp, sideways: () => turnSimulatorSideways(id), out: OUT, root: ROOT, label: LABEL, shot: async (n) => deviceShot(n) });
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
echo "load before: $(uptime)"
PROBE=deck-export DEVICES=iPhone bash $D/run.sh || rc=$?
echo "load after: $(uptime)"
exit "${rc:-0}"
