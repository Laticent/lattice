/**
 * tools/scan-skills.sh: the scan covers the whole kit, says so when it does not, and uploads only what is open.
 *
 * No night from 2026-12-23 to 31 completed a scan: `components/` in the kit had become `layouts/`, the script
 * stopped at the first missing target, and the job stayed green. These run the script on a made-up kit with a stand-in
 * scanner. Its target list is checked against the BUILT kit in agent-kit-structure.test.js, so the PR that renames or
 * adds a kit folder fails there.
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..', '..');
const SCRIPT = path.join(ROOT, 'tools', 'scan-skills.sh');

const run = (args, env = {}) => spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

/** A kit with every target the script names, and a scanner that reports one open and one excused finding per target. */
function fixture(t) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-skills-'));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	const kit = path.join(dir, 'kit');
	const files = [
		'plugin/skills/a/SKILL.md', 'repo/skills/a/SKILL.md', 'skills/deck.md', 'repo/CLAUDE.md', 'repo/AGENTS.md',
		'repo/feybon.mdc', 'plugin/.claude-plugin/plugin.json', 'plugin/.claude-plugin/marketplace.json', 'plugin/README.md',
		'README.md', 'start.md', 'layouts.md', 'LICENSE',
		...['start', 'paste', 'render', 'authoring', 'examples', 'layouts', 'plugins', 'reference', 'upload', 'review'].map((d) => `${d}/x.md`),
	];
	for (const f of files) {
		fs.mkdirSync(path.dirname(path.join(kit, f)), { recursive: true });
		fs.writeFileSync(path.join(kit, f), 'x\n');
	}
	const bin = path.join(dir, 'bin');
	fs.mkdirSync(bin);
	// Called as: skillspector scan <dir> … -f json|sarif -o <file>. BREAK="<format> <how>" spoils the `review` target:
	// `none` writes nothing, `exit2` writes a whole file and fails (the real scanner does that), anything else is the file's text.
	fs.writeFileSync(path.join(bin, 'skillspector'), `#!/usr/bin/env bash
target="$2"
while [ $# -gt 0 ]; do case "$1" in -f) fmt="$2"; shift ;; -o) out="$2"; shift ;; esac; shift; done
how=""; [ "$(basename "$target")" = review ] && [ "\${BREAK%% *}" = "$fmt" ] && how="\${BREAK#* }"
case "$how" in none) exit 0 ;; "" | exit2) ;; *) echo "$how" >"$out"; exit 0 ;; esac
rc=0; [ "$how" = exit2 ] && rc=2
if [ "$fmt" = json ]; then
  echo '{"issues":[],"suppressed_count":1,"analysis_completeness":{"partially_inspected_files":4}}' >"$out"; exit $rc
fi
loc='"locations":[{"physicalLocation":{"artifactLocation":{"uri":"x.md"}}}]'
echo '{"runs":[{"tool":{"driver":{"name":"s","rules":[]}},"results":[{"ruleId":"OPEN",'"$loc"'},{"ruleId":"EXCUSED","suppressions":[{"kind":"external"}],'"$loc"'}]}]}' >"$out"
exit $rc
`, { mode: 0o755 });
	const md = path.join(dir, 'out.md');
	const sarif = path.join(dir, 'sarif');
	return {
		kit,
		sarif: path.join(sarif, 'skillspector.sarif'),
		scan: (env) => run([kit, '--md', md, '--sarif-dir', sarif], { PATH: `${bin}${path.delimiter}${process.env.PATH}`, ...env }),
		report: () => fs.readFileSync(md, 'utf8'),
	};
}

test('a complete scan uploads what is open and leaves out what the baseline excuses', (t) => {
	const f = fixture(t);
	const r = f.scan();
	assert.equal(r.status, 0, r.stderr);
	assert.doesNotMatch(f.report(), /INCOMPLETE/);
	assert.match(f.report(), /\| kit\/review \| clean \| 1 \| 0 \| 1 \| 0 \| 4 \|/, 'files the scanner read only in part are not shown');
	const { results } = JSON.parse(fs.readFileSync(f.sarif, 'utf8')).runs[0];
	const targets = Number(/targets=(\d+)/.exec(r.stdout)[1]);
	assert.deepEqual([...new Set(results.map((x) => x.ruleId))], ['OPEN']);
	assert.equal(results.length, targets, 'one open finding per target');
});

test('a renamed kit folder: the rest is scanned, the report names both gaps, nothing is uploaded', (t) => {
	const f = fixture(t);
	fs.renameSync(path.join(f.kit, 'layouts'), path.join(f.kit, 'components'));
	const r = f.scan();
	assert.equal(r.status, 2, 'a partial scan read as a finished one');
	assert.match(f.report(), /INCOMPLETE[\s\S]*the target layouts is not in the kit[\s\S]*no target covers components in the kit/);
	assert.match(f.report(), /\| kit\/review \| clean \|/, 'the targets that exist were not scanned');
	assert.equal(fs.existsSync(f.sarif), false, 'a partial upload closes the alerts of whatever it left out');
});

test('a new folder inside a covered one is named by its own path', (t) => {
	const f = fixture(t);
	fs.mkdirSync(path.join(f.kit, 'plugin/commands/deep'), { recursive: true });
	fs.writeFileSync(path.join(f.kit, 'plugin/commands/deep/a.md'), 'x\n');
	assert.equal(f.scan().status, 2);
	assert.match(f.report(), /^- no target covers plugin\/commands in the kit$/m);
});

// One target's bad result must not pass for a clean one: an upload without it closes its alerts.
for (const [what, BREAK] of [
	['its report scan fails but writes a file', 'json exit2'],
	['its report is missing', 'json none'],
	['its report is not JSON', 'json oops'],
	['its SARIF scan fails but writes a file', 'sarif exit2'],
	['its SARIF is missing', 'sarif none'],
	['its SARIF holds no run', 'sarif {"runs":[]}'],
]) {
	test(`a target could not be scanned, ${what}: incomplete, named, nothing uploaded`, (t) => {
		const f = fixture(t);
		const r = f.scan({ BREAK });
		assert.equal(r.status, 2, r.stderr);
		assert.match(f.report(), /INCOMPLETE[\s\S]*^- kit\/review could not be scanned/m);
		assert.equal(fs.existsSync(f.sarif), false);
	});
}
