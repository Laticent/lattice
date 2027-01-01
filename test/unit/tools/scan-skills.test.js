/**
 * tools/scan-skills.sh: the scan covers the whole kit, says so when it does not, and uploads only what is open.
 *
 * No night from 2026-12-23 to 2027-01-01 completed a scan: `components/` in the kit had become `layouts/`, the script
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
const YAML = require('yaml');

const ROOT = path.join(__dirname, '..', '..', '..');

/** A repository with one skill of its own, a kit with every target the script names, and a scanner that reports one open and one excused finding per target. */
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
	const repo = path.join(dir, 'repo');
	fs.mkdirSync(path.join(repo, '.claude/skills/own'), { recursive: true });
	fs.writeFileSync(path.join(repo, '.claude/skills/own/SKILL.md'), 'x\n');
	fs.mkdirSync(path.join(repo, 'tools'));
	const script = path.join(repo, 'tools/scan-skills.sh');
	fs.copyFileSync(path.join(ROOT, 'tools/scan-skills.sh'), script);
	const bin = path.join(dir, 'bin');
	fs.mkdirSync(bin);
	// Called as: skillspector scan <dir> … -f json|sarif -o <file>. BREAK="<format> <how>" spoils the `review` target:
	// `none` writes nothing, `exit1` and `exit2` write a whole file first (the real scanner does that), anything else is the file's text.
	fs.writeFileSync(path.join(bin, 'skillspector'), `#!/usr/bin/env bash
[ "$SKILLSPECTOR_MAX_STATIC_ANALYSIS_SECONDS_PER_ARTIFACT" = 900 ] || exit 3 # the scanner's own 300 s cut a file off
target="$2"
while [ $# -gt 0 ]; do case "$1" in -f) fmt="$2"; shift ;; -o) out="$2"; shift ;; esac; shift; done
how=""; [ "$(basename "$target")" = review ] && [ "\${BREAK%% *}" = "$fmt" ] && how="\${BREAK#* }"
case "$how" in none) exit 0 ;; "" | exit?) ;; *) echo "$how" >"$out"; exit 0 ;; esac
rc=0; case "$how" in exit?) rc="\${how#exit}" ;; esac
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
		repo,
		sarif: path.join(sarif, 'skillspector.sarif'),
		scan: (env) => spawnSync('bash', [script, kit, '--md', md, '--sarif-dir', sarif], {
			encoding: 'utf8',
			env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ...env },
		}),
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

test('an open finding is exit 1, and a complete scan: it is uploaded', (t) => {
	const f = fixture(t);
	const r = f.scan({ BREAK: 'json exit1' });
	assert.equal(r.status, 1, r.stderr);
	assert.match(f.report(), /\| kit\/review \| FINDINGS \|/);
	assert.equal(fs.existsSync(f.sarif), true);
});

test('a linked file and a skill folder without SKILL.md are gaps too', (t) => {
	const f = fixture(t);
	fs.symlinkSync('README.md', path.join(f.kit, 'linked.md'));
	fs.mkdirSync(path.join(f.repo, '.claude/skills/empty'));
	assert.equal(f.scan().status, 2);
	assert.match(f.report(), /^- no target covers linked\.md in the kit$/m);
	assert.match(f.report(), /^- \.claude\/skills\/empty has no SKILL\.md/m);
});

// The scanner exits 0 when a file reaches its time limit, and says so only here.
const CUT = {
	json: '{"issues":[],"analysis_completeness":{"ledger_exceptions":[{"reason_code":"static_parse_limit"},{"reason_code":"runtime_limit"}]}}',
	sarif: '{"runs":[{"tool":{"driver":{}},"invocations":[{"toolExecutionNotifications":[{"properties":{"reasonCode":"runtime_limit"}}]}]}]}',
};
for (const kind of ['json', 'sarif']) {
	test(`the ${kind} scan ran out of time on a file: incomplete, with the reason, nothing uploaded`, (t) => {
		const f = fixture(t);
		assert.equal(f.scan({ BREAK: `${kind} ${CUT[kind]}` }).status, 2);
		assert.match(f.report(), /^- kit\/review was scanned only in part \(runtime_limit\)$/m);
		assert.equal(fs.existsSync(f.sarif), false);
	});
}

test('a file the scanner skipped on purpose makes the scan incomplete too', (t) => {
	const f = fixture(t);
	assert.equal(f.scan({ BREAK: 'json {"issues":[],"analysis_completeness":{"scope_exclusions":[{"reason_code":"binary_artifact"}]}}' }).status, 2);
	assert.match(f.report(), /^- kit\/review was scanned only in part \(binary_artifact\)$/m);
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

// The night's own steps, run with a stand-in script that ends as told. Ten unfinished nights were green.
test('the nightly files the issue for anything but a clean scan, and goes red only for an unfinished one', () => {
	const wf = YAML.parse(fs.readFileSync(path.join(ROOT, '.github/workflows/skillspector-nightly.yml'), 'utf8'));
	const { steps } = wf.jobs.scan;
	const scan = steps.find((s) => s.id === 'scan');
	const red = steps.at(-1);
	assert.equal(red.if, "always() && steps.scan.outputs.complete != 'true'", 'the last step turns the night red');
	assert.match(red.run, /^exit 1$/m);
	assert.equal(red['continue-on-error'], undefined);
	const at = steps.findIndex((s) => /gh issue create/.test(s.run ?? ''));
	assert.ok(at < steps.length - 1, 'the issue is filed first');
	assert.equal(steps[at].if, "always() && steps.scan.outputs.found != 'false' && github.ref == 'refs/heads/main'", 'anything but a clean scan files it');
	assert.equal(steps[at]['continue-on-error'], undefined, 'a failed filing is red too');
	assert.equal(scan.if, '${{ !cancelled() }}', 'a failed install still reaches the scan, which then says so');
	const summary = steps.find((s) => s.name === 'Job summary');
	assert.deepEqual(summary.env, { COMPLETE: '${{ steps.scan.outputs.complete }}', RC: '${{ steps.scan.outputs.rc }}' });
	assert.ok(scan['timeout-minutes'] < wf.jobs.scan['timeout-minutes'], 'the scan stops before the job does, so the later steps still run');
	const night = (end, targets = 'echo targets=3') => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'night-'));
		fs.mkdirSync(path.join(dir, 'tools'));
		fs.writeFileSync(path.join(dir, 'tools/scan-skills.sh'), `#!/bin/bash\n${targets}\n${end}\n`, { mode: 0o755 });
		const env = { ...process.env, GITHUB_WORKSPACE: dir, GITHUB_OUTPUT: path.join(dir, 'outputs'), GITHUB_STEP_SUMMARY: path.join(dir, 'summary') };
		fs.writeFileSync(env.GITHUB_OUTPUT, '');
		// $STEP is the step's own shell: a limit stops that, not only the script.
		spawnSync('bash', ['-e', '-c', `export STEP=$$\n${scan.run}`], { cwd: dir, env, encoding: 'utf8' });
		const said = fs.readFileSync(env.GITHUB_OUTPUT, 'utf8');
		const get = (k) => new RegExp(`^${k}=(.*)$`, 'm').exec(said)?.[1];
		const sum = spawnSync('bash', ['-e', '-c', summary.run], { cwd: dir, env: { ...env, COMPLETE: get('complete') ?? '', RC: get('rc') ?? '' }, encoding: 'utf8' });
		assert.equal(sum.status, 0, sum.stderr);
		const why = /did not complete \((.*)\)\*\*/.exec(fs.readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8'))?.[1];
		fs.rmSync(dir, { recursive: true });
		return { found: get('found'), complete: get('complete'), why };
	};
	assert.deepEqual(night('exit 0'), { found: 'false', complete: 'true', why: undefined }, 'clean');
	assert.deepEqual(night('exit 1'), { found: 'true', complete: 'true', why: undefined }, 'an ordinary finding stays green');
	for (const code of [2, 127]) assert.deepEqual(night(`exit ${code}`), { found: 'true', complete: undefined, why: `exit ${code}` }, `exit ${code}: unfinished`);
	assert.deepEqual(night('exit 1', ':'), { found: 'true', complete: undefined, why: 'exit 1' }, 'a crash that looks like a finding counted no target');
	assert.deepEqual(night('exit 0', ':'), { found: 'true', complete: undefined, why: 'exit 0' }, 'a clean end that counted no target is not a clean night');
	assert.deepEqual(night('kill -9 $STEP'), { found: undefined, complete: undefined, why: 'stopped before its end' }, 'stopped half-way: files the issue and ends red');
});
