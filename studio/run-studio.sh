#!/usr/bin/env bash
# The Studio's 40-slide PDF and PowerPoint exports in Safari on the iPhone Simulator, upright then sideways.
# Run on the warm harness, from the repo root: it lends run.mjs this one probe and takes it back afterwards.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); D=docs/scripts/ios-safari
trap 'git checkout -q -- $D/run.mjs; rm -f $D/deck-export.mjs $D/deck-export-probe.js' EXIT
cp "$HERE/deck-export.mjs" "$HERE/deck-export-probe.js" $D/
node - "$D/run.mjs" <<'JS'
const fs = require('node:fs'); const f = process.argv[2]; const s = fs.readFileSync(f, 'utf8'); const at = "const result = PROBE === 'jpeg'";
if (s.split(at).length !== 2) throw new Error('run.mjs has moved: no single place for the probe');
fs.writeFileSync(f, s.replace(at, "const result = PROBE === 'deck-export' ? await runDeckExportProbe(id) : PROBE === 'jpeg'") + `
async function runDeckExportProbe(id) {
	const { runDeckExport } = await import('./deck-export.mjs');
	await wd('POST', \`/session/\${id}/url\`, { url: \`\${BASE}/\` });
	await wd('POST', \`/session/\${id}/execute/sync\`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] });
	await wd('POST', \`/session/\${id}/url\`, { url: \`\${BASE}/studio/\` });
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'deck-export-probe.js'), 'utf8'));
	const call = async (name, ...args) => {
		const r = await wd('POST', \`/session/\${id}/execute/async\`, { script: \`\${source}\\nconst a = [...arguments]; const done = a.pop(); globalThis[a.shift()](...a).then((v) => done({ v }), (e) => done({ error: String(e?.message || e) }));\`, args: [name, ...args] });
		if (r?.error) throw new Error(\`\${name}: \${r.error}\`);
		return r.v;
	};
	return runDeckExport({ call, sideways: () => turnSimulatorSideways(id), out: OUT, root: ROOT, label: LABEL, shot: async (n) => deviceShot(n) });
}
`);
JS
node --check $D/run.mjs
echo "load before: $(uptime)"
PROBE=deck-export DEVICES=iPhone bash $D/run.sh || rc=$?
echo "load after: $(uptime)"
exit "${rc:-0}"
