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
	// Called as: skillspector scan <dir> … -f json|sarif -o <file>. FAIL_SARIF names a target it writes no SARIF for.
	fs.writeFileSync(path.join(bin, 'skillspector'), `#!/usr/bin/env bash
target="$2"
while [ $# -gt 0 ]; do case "$1" in -f) fmt="$2"; shift ;; -o) out="$2"; shift ;; esac; shift; done
if [ "$fmt" = json ]; then echo '{"issues":[],"suppressed_count":1}' >"$out"; exit 0; fi
[ -n "\${FAIL_SARIF:-}" ] && [ "$(basename "$target")" = "$FAIL_SARIF" ] && exit 1
loc='"locations":[{"physicalLocation":{"artifactLocation":{"uri":"x.md"}}}]'
echo '{"runs":[{"tool":{"driver":{"name":"s","rules":[]}},"results":[{"ruleId":"OPEN",'"$loc"'},{"ruleId":"EXCUSED","suppressions":[{"kind":"external"}],'"$loc"'}]}]}' >"$out"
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

test('a target whose SARIF is missing stops the upload, not the verdict', (t) => {
	const f = fixture(t);
	const r = f.scan({ FAIL_SARIF: 'review' });
	assert.equal(r.status, 0, r.stderr);
	assert.equal(fs.existsSync(f.sarif), false);
	assert.match(r.stderr, /no SARIF for kit__review/);
	assert.match(f.report(), /code scanning page was not updated/);
});
