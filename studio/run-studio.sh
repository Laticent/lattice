#!/usr/bin/env bash
# The Studio's 40-slide PDF and PowerPoint exports in Safari on the iPhone Simulator, upright then sideways.
# Run on the warm harness, from the repo root: it lends run.mjs this one probe and takes it back afterwards.
# ARMS='main=http://localhost:4322 fix=http://localhost:4321' runs it once per site in one Safari, turning the phone upright between.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); D=docs/scripts/ios-safari
trap 'git checkout -q -- $D/run.mjs $D/run.sh; rm -f $D/deck-export.mjs $D/deck-export-probe.js' EXIT
cp "$HERE/deck-export.mjs" "$HERE/deck-export-probe.js" $D/
node - "$D/run.mjs" <<'JS'
const fs = require('node:fs'); const f = process.argv[2]; const s = fs.readFileSync(f, 'utf8'); const at = "const result = PROBE === 'jpeg'";
if (s.split(at).length !== 2) throw new Error('run.mjs has moved: no single place for the probe');
fs.writeFileSync(f, s.replace(at, "const result = PROBE === 'deck-export' ? await runDeckExportProbe(id) : PROBE === 'jpeg'") + `
async function runDeckExportProbe(id) {
	const os = await import('node:os');
	const { runDeckExport } = await import('./deck-export.mjs');
	const all = { ok: true, steps: [] };
	for (const [arm, base] of (process.env.ARMS || \`=\${BASE}\`).split(' ').map((a) => a.split(/=(.*)/s))) {
	console.log(\`== \${arm || 'this build'} at \${base}, load \${os.loadavg().map((n) => n.toFixed(0)).join(' ')}\`);
	await wd('POST', \`/session/\${id}/url\`, { url: \`\${base}/\` });
	const size = () => wd('POST', \`/session/\${id}/execute/sync\`, { script: 'return [innerWidth, innerHeight];', args: [] });
	let [w, h] = await size();
	if (w > h) execFileSync('osascript', ['-e', 'tell application "Simulator" to activate', '-e', 'delay 1', '-e', 'tell application "System Events" to tell process "Simulator" to click menu item "Rotate Right" of menu 1 of menu bar item "Device" of menu bar 1'], { timeout: 30000 });
	for (let i = 0; i < 60 && w > h; i++) { await sleep(500); [w, h] = await size(); }
	if (w > h) throw new Error('the phone did not turn upright again');
	await wd('POST', \`/session/\${id}/execute/sync\`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] });
	await wd('POST', \`/session/\${id}/url\`, { url: \`\${base}/studio/\` });
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'deck-export-probe.js'), 'utf8'));
	const call = async (name, ...args) => {
		const r = await wd('POST', \`/session/\${id}/execute/async\`, { script: \`\${source}\\nconst a = [...arguments]; const done = a.pop(); globalThis[a.shift()](...a).then((v) => done({ v }), (e) => done({ error: String(e?.message || e) }));\`, args: [name, ...args] });
		if (r?.error) throw new Error(\`\${name}: \${r.error}\`);
		return r.v;
	};
	const one = await runDeckExport({ call, sideways: () => turnSimulatorSideways(id), out: OUT, root: ROOT, label: arm ? \`\${LABEL}-\${arm}\` : LABEL, shot: async (n) => deviceShot(arm ? \`\${arm}-\${n}\` : n) });
	all.steps.push(...one.steps.map((s) => ({ ...s, name: \`\${arm} \${s.name}\` }))); all.ok &&= one.ok; all.error = [all.error, one.error].filter(Boolean).join('; ') || undefined; all.ua = one.ua; all.width = one.width;
	}
	return all;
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
