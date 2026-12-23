/**
 * The lint-coverage gate (#1235), tested the way the issue specifies: each of the nine
 * measured bypasses that killed the removed SYNTAX gate is a case here, run against a real
 * Biome in a real (tiny) git repo. Rows 1–8 must fire; row 9 — a pattern quoted inside a
 * comment — must not, and neither must the legitimate `!docs/*\/dist` consolidation whose
 * false positive is what made the first gate block `pre-push` on its own first edit.
 *
 * The sandbox is a synthetic repo rather than a copy of this one: a handful of source files
 * makes every attack expressible in milliseconds, where mutating the real config would be
 * slow, serial, and destructive if a case threw halfway through.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const gate = require('../../../tools/check-lint-coverage.js');
const { scratchRepo } = require('../../helpers/scratch-git.js');

const REPO = path.join(__dirname, '..', '..', '..');
const BIOME = gate.resolveBiome(REPO);

// ── PURE PREDICATES ───────────────────────────────────────────────────────────

test('parseFilesProcessed reads the verbose block and stops at the next banner', () => {
	const out = [
		' VERBOSE  ━━━━',
		'',
		'  i Files processed:',
		'  ',
		'  - src/a.js',
		'  - src/nested/b.ts',
		'  ',
		'',
		' VERBOSE  ━━━━',
		'',
		'  i Files fixed:',
		'  ',
		'  - not/a/processed/file.js',
		'',
	].join('\n');
	assert.deepStrictEqual(gate.parseFilesProcessed(out), ['src/a.js', 'src/nested/b.ts']);
});

test('parseFilesProcessed returns nothing when Biome never printed a list', () => {
	const out = '  × Biome exited because the configuration resulted in errors.';
	assert.deepStrictEqual(gate.parseFilesProcessed(out), []);
	assert.strictEqual(gate.sawFilesProcessedBlock(out), false);
});

test('sawFilesProcessedBlock separates "checked nothing" from "never started"', () => {
	// `files.maxSize` produces this: Biome answered, and the answer is zero files.
	const empty = '  i Files processed:\n  \n  ! The list is empty.\n';
	assert.strictEqual(gate.sawFilesProcessedBlock(empty), true);
	assert.deepStrictEqual(gate.parseFilesProcessed(empty), []);
});

test('trackedLintable keeps only watched extensions', () => {
	const got = gate.trackedLintable([
		'lib/a.js',
		'docs/b.tsx',
		'palettes/c/c.css',
		'README.md',
		'biome.jsonc',
		'assets/d.woff2',
		'tools/e.mjs',
	]);
	// `biome.jsonc` is absent on purpose — see WATCHED_EXTENSIONS.
	assert.deepStrictEqual(got, ['docs/b.tsx', 'lib/a.js', 'tools/e.mjs']);
});

test('trackedLintable is not fooled by an extension that is only a substring', () => {
	assert.deepStrictEqual(gate.trackedLintable(['a.jsonc.bak', 'b.ts.snap', 'c.ts']), ['c.ts']);
});

test('probeTargets covers every directory AND every language present in it', () => {
	assert.deepStrictEqual(
		gate.probeTargets(['package.json', 'lib/a.js', 'lib/b.js', 'lib/c.ts', 'lib/core/d.js']),
		[
			{ dir: '.', ext: 'json' },
			{ dir: 'lib', ext: 'js' },
			{ dir: 'lib', ext: 'ts' },
			{ dir: 'lib/core', ext: 'js' },
		],
	);
});

test('probeTargets ignores an extension with no probe body', () => {
	// biome.jsonc rides in the processed list because Biome processes its own config, not
	// because `files.includes` asks for it — a probe beside it would be skipped entirely.
	assert.deepStrictEqual(gate.probeTargets(['biome.jsonc', 'lib/a.js']), [{ dir: 'lib', ext: 'js' }]);
});

test('probePaths gives every run its own filenames', () => {
	const targets = [{ dir: 'lib', ext: 'ts' }, { dir: '.', ext: 'js' }];
	const a = gate.probePaths(targets, 'aaaa');
	const b = gate.probePaths(targets, 'bbbb');
	assert.deepStrictEqual(a.map((p) => p.path), ['lib/_lint-teeth-probe-aaaa.ts', '_lint-teeth-probe-aaaa.js']);
	assert.strictEqual(a.filter((p) => b.some((q) => q.path === p.path)).length, 0);
});

test('diffCoverage separates the ratchet from the anti-rot arm', () => {
	const got = gate.diffCoverage({
		lintable: ['a.js', 'b.js', 'c.js', 'd.js'],
		processed: ['a.js', 'b.js'],
		baseline: ['c.js', 'gone.js'],
	});
	assert.deepStrictEqual(got.uncovered, ['c.js', 'd.js']);
	assert.deepStrictEqual(got.newlyUncovered, ['d.js'], 'd.js left coverage unrecorded');
	assert.deepStrictEqual(got.stale, ['gone.js'], 'baseline entry that is linted again, or gone');
	assert.strictEqual(got.coveredCount, 2);
});

test('diffCoverage is silent when the baseline matches exactly', () => {
	const got = gate.diffCoverage({
		lintable: ['a.js', 'b.js'],
		processed: ['a.js'],
		baseline: ['b.js'],
	});
	assert.deepStrictEqual(got.newlyUncovered, []);
	assert.deepStrictEqual(got.stale, []);
});

test('diffProbes flags a probe missing ANY of its language rules, not just all of them', () => {
	const all = gate.PROBE_LANGUAGES.js.rules;
	const probes = [
		{ path: 'a/p.js', dir: 'a', ext: 'js' },
		{ path: 'b/p.js', dir: 'b', ext: 'js' },
		{ path: 'c/p.js', dir: 'c', ext: 'js' },
		{ path: 'd/p.json', dir: 'd', ext: 'json' },
	];
	const diagnostics = [
		...all.map((category) => ({ location: { path: 'a/p.js' }, category, severity: 'error' })),
		{ location: { path: 'b/p.js' }, category: all[0], severity: 'error' },
		{ location: { path: 'd/p.json' }, category: gate.PROBE_LANGUAGES.json.rules[0], severity: 'error' },
	];
	assert.deepStrictEqual(
		gate.diffProbes({ probes, diagnostics }).map((p) => p.path),
		['b/p.js', 'c/p.js'],
	);
});

test('each language probe body actually triggers every rule claimed for it', (t) => {
	// The bodies and the rule lists are two hand-written halves of one fact. If they drift,
	// the arm reports "teeth confirmed" from a probe that never had them.
	const root = makeSandbox(t);
	const targets = Object.keys(gate.PROBE_LANGUAGES).map((ext) => ({ dir: 'src', ext }));
	const { silent } = gate.runProbe(root, BIOME, targets, 'ruleaudit');
	assert.deepStrictEqual(silent, []);
});

test('SUPPRESS_ALL matches a real whole-file suppression, not a passing mention', () => {
	const token = 'biome-ignore' + '-all';
	assert.ok(gate.SUPPRESS_ALL.test(`// ${token} lint: shhh\ndebugger;\n`));
	assert.ok(gate.SUPPRESS_ALL.test(`/** ${token} lint/suspicious/noDebugger: why */\n`));
	assert.ok(!gate.SUPPRESS_ALL.test(`// we should never use ${token} here\n`));
	assert.ok(!gate.SUPPRESS_ALL.test('// biome-ignore lint/suspicious/noDebugger: one line\ndebugger;\n'));
});

test('unwatchedIncludeExtensions widens only — negated patterns and comments are ignored', () => {
	const config = [
		'{',
		'  // a comment quoting "**/*.vue" must not count as coverage',
		'  "files": { "includes": ["**/*.js", "**/*.vue", "!**/*.min.js"] }',
		'}',
	].join('\n');
	assert.deepStrictEqual(gate.unwatchedIncludeExtensions(config), ['vue']);
	assert.deepStrictEqual(
		gate.unwatchedIncludeExtensions('{ "files": { "includes": ["**/*.js", "!**/*.min.js"] } }'),
		[],
	);
});

// ── THE SANDBOX: a real repo, a real Biome ────────────────────────────────────

const CLEAN = (name) =>
	`// ${name} — sandbox source for the lint-coverage gate. Deliberately clean, and\n` +
	`// deliberately longer than 60 bytes so \`files.maxSize\` can push it out of coverage.\n` +
	'export const value = 42;\n';

const SANDBOX_CONFIG = `{
  "vcs": { "enabled": true, "clientKind": "git", "useIgnoreFile": true },
  "files": {
    "includes": [
      "**/*.js",
      "**/*.mjs",
      "**/*.cjs",
      "**/*.json",
      "**/*.ts",
      "**/*.tsx",

      // vendor — minified third-party.
      "!**/*.min.js",
      // build-output — regenerated.
      "!build",
      // generated by \`tools/build-x.js\` — compiled library output.
      "!docs/x/dist",
      // generated by \`tools/build-y.js\` — compiled library output.
      "!docs/y/dist"
    ]
  },
  "formatter": { "enabled": false },
  "linter": { "enabled": true, "rules": { "recommended": true } }
}
`;

const SANDBOX_FILES = {
	'.gitignore': 'node_modules\n',
	'package.json': '{ "name": "sandbox", "private": true }\n',
	'biome.jsonc': SANDBOX_CONFIG,
	'src/a.js': CLEAN('src/a.js'),
	// Deliberately larger than the teeth probe, so `files.maxSize` can be tuned to a
	// threshold that hides a real file while the probe beside it still reports.
	'src/big.js': `${CLEAN('src/big.js')}${'// filler\n'.repeat(200)}`,
	'src/b.ts': CLEAN('src/b.ts'),
	'src/nested/c.tsx': CLEAN('src/nested/c.tsx'),
	'tools/d.mjs': CLEAN('tools/d.mjs'),
	'vendor/e.min.js': CLEAN('vendor/e.min.js'),
	'build/out.js': CLEAN('build/out.js'),
	'docs/x/dist/i.js': CLEAN('docs/x/dist/i.js'),
	'docs/y/dist/j.js': CLEAN('docs/y/dist/j.js'),
};

/** A git repo with a blessed baseline, ready for one attack. */
function makeSandbox(t) {
	const { dir: root, git } = scratchRepo('lint-coverage-', { t });
	for (const [rel, body] of Object.entries(SANDBOX_FILES)) {
		const file = path.join(root, rel);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, body);
	}
	// `git ls-files` reports the index, so staging is enough — no commit.
	git('add', '-A');
	gate.bless({ root, biome: BIOME });
	classifyBaseline(root);
	return root;
}

/** Fill classes the way a human would after a bless — the gate never infers them. */
function classifyBaseline(root) {
	const baseline = gate.readBaseline(root);
	baseline.uncovered = baseline.uncovered.map((e) => ({
		...e,
		class: e.class ?? (e.path.endsWith('.min.js') ? 'vendor' : e.path.startsWith('build/') ? 'build-output' : 'generated'),
	}));
	fs.writeFileSync(path.join(root, gate.BASELINE_REL), `${JSON.stringify(baseline, null, 2)}\n`);
}

const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const write = (root, rel, body) => fs.writeFileSync(path.join(root, rel), body);
const errorsOf = (root) => gate.check({ root, biome: BIOME }).errors;
const errorsOf2 = (root, biome) => gate.check({ root, biome }).errors;

test('the un-attacked sandbox is green, and its exclusions are the expected four', (t) => {
	const root = makeSandbox(t);
	assert.deepStrictEqual(errorsOf(root), []);
	const baseline = gate.readBaseline(root);
	assert.deepStrictEqual(baseline.uncovered.map((e) => e.path), [
		'build/out.js',
		'docs/x/dist/i.js',
		'docs/y/dist/j.js',
		'vendor/e.min.js',
	]);
	// No count of what IS checked: that number moves whenever anyone adds a source file,
	// and a file entering coverage is never the failure.
	assert.ok(!('coveredCount' in baseline));
});

test('parseCheckedCount reads Biome\'s own tally, singular and plural', () => {
	assert.strictEqual(gate.parseCheckedCount('Checked 1254 files in 1727ms. No fixes applied.'), 1254);
	assert.strictEqual(gate.parseCheckedCount('Checked 1 file in 2ms.'), 1);
	assert.strictEqual(gate.parseCheckedCount('Scanned project folder in 31ms.'), null);
});

test('attack 1 — a line in .gitignore, with no config edit at all', (t) => {
	const root = makeSandbox(t);
	write(root, '.gitignore', `${read(root, '.gitignore')}src/a.js\n`);
	const errors = errorsOf(root);
	assert.match(errors.join('\n'), /coverage SHRANK/);
	assert.match(errors.join('\n'), /src\/a\.js/);
});

test('attack 2 — overrides[].linter.enabled: false leaves the count flat', (t) => {
	const root = makeSandbox(t);
	write(
		root,
		'biome.jsonc',
		read(root, 'biome.jsonc').replace(
			/\n}\n$/,
			',\n  "overrides": [{ "includes": ["src/**"], "linter": { "enabled": false } }]\n}\n',
		),
	);
	const errors = errorsOf(root).join('\n');
	assert.doesNotMatch(errors, /coverage SHRANK/, 'the file count cannot see this one');
	assert.match(errors, /linter is SILENT/);
	assert.match(errors, /src\b/);
});

test('attack 3 — a linter.includes allowlist leaves the count flat', (t) => {
	const root = makeSandbox(t);
	write(
		root,
		'biome.jsonc',
		read(root, 'biome.jsonc').replace(
			'"linter": { "enabled": true,',
			'"linter": { "enabled": true, "includes": ["tools/**"],',
		),
	);
	const errors = errorsOf(root).join('\n');
	assert.doesNotMatch(errors, /coverage SHRANK/);
	assert.match(errors, /linter is SILENT/);
});

test('attack 4 — deleting a POSITIVE include, which the removed gate never read', (t) => {
	const root = makeSandbox(t);
	write(root, 'biome.jsonc', read(root, 'biome.jsonc').replace('      "**/*.ts",\n', ''));
	const errors = errorsOf(root).join('\n');
	assert.match(errors, /coverage SHRANK/);
	assert.match(errors, /src\/b\.ts/);
});

test('attack 5 — a single-file "!" exclusion, however it is spelled', (t) => {
	const root = makeSandbox(t);
	write(root, 'biome.jsonc', read(root, 'biome.jsonc').replace('"**/*.js",', '"**/*.js",\n      "\\u0021src/a.js",'));
	const errors = errorsOf(root).join('\n');
	assert.match(errors, /coverage SHRANK/);
	assert.match(errors, /src\/a\.js/);
});

test('attack 6 — a plausible class comment over a directory-wide exclusion', (t) => {
	const root = makeSandbox(t);
	write(
		root,
		'biome.jsonc',
		read(root, 'biome.jsonc').replace('"**/*.js",', '"**/*.js",\n      // dependency\n      "!src",'),
	);
	const errors = errorsOf(root).join('\n');
	assert.match(errors, /coverage SHRANK/);
	// The comment is unverifiable prose; the gate never reads it, and all three files go.
	for (const f of ['src/a.js', 'src/b.ts', 'src/nested/c.tsx']) assert.match(errors, new RegExp(f));
});

test('attack 7 — a second config file shadowing the first', (t) => {
	const root = makeSandbox(t);
	write(
		root,
		'biome.json',
		JSON.stringify({
			vcs: { enabled: true, clientKind: 'git', useIgnoreFile: true },
			files: { includes: ['**/*.js', '**/*.mjs', '**/*.json', '**/*.ts', '**/*.tsx', '!src'] },
			formatter: { enabled: false },
			linter: { enabled: true, rules: { recommended: true } },
		}),
	);
	assert.match(errorsOf(root).join('\n'), /coverage SHRANK/);
});

test('attack 8 — files.maxSize, which exits 0 with every automated check green', (t) => {
	const root = makeSandbox(t);
	write(root, 'biome.jsonc', read(root, 'biome.jsonc').replace('"files": {', '"files": { "maxSize": 60,'));
	const errors = errorsOf(root).join('\n');
	// An oversized file stays in the verbose "Files processed" list, so the coverage
	// baseline reads it as covered. Measured against Biome 2.4.15 — this is why arm 2 exists.
	assert.doesNotMatch(errors, /coverage SHRANK/);
	assert.match(errors, /SCANNED \d+ file\(s\) and CHECKED only \d+/);
	assert.match(errors, /linter is SILENT/, 'the probe is padded past 60 bytes on purpose');
});

test('attack 8b — a maxSize tuned ABOVE the probe but below a real file', (t) => {
	const root = makeSandbox(t);
	const probeBytes = Buffer.byteLength(gate.PROBE_LANGUAGES.js.source);
	const bigBytes = fs.statSync(path.join(root, 'src/big.js')).size;
	assert.ok(probeBytes < 1000 && bigBytes > 1000, 'the threshold must split them');
	write(root, 'biome.jsonc', read(root, 'biome.jsonc').replace('"files": {', '"files": { "maxSize": 1000,'));
	const errors = errorsOf(root).join('\n');
	assert.match(errors, /SCANNED \d+ file\(s\) and CHECKED only/);
	// The probe is under the limit, so it reports normally — arm 3 is blind here by design.
	assert.doesNotMatch(errors, /linter is SILENT/);
});

test('attack 9 — a pattern QUOTED IN A COMMENT is not an exclusion, and must not fire', (t) => {
	const root = makeSandbox(t);
	write(
		root,
		'biome.jsonc',
		read(root, 'biome.jsonc').replace(
			'      "**/*.js",',
			'      // consolidated from "!docs/x/dist" and "!docs/y/dist" — see the PR\n      "**/*.js",',
		),
	);
	assert.deepStrictEqual(errorsOf(root), [], 'the removed gate false-positived here');
});

test('the legitimate consolidation to a single glob stays green', (t) => {
	const root = makeSandbox(t);
	write(
		root,
		'biome.jsonc',
		read(root, 'biome.jsonc')
			.replace('      // generated by `tools/build-y.js` — compiled library output.\n', '')
			.replace('      "!docs/x/dist",\n', '')
			.replace('"!docs/y/dist"', '"!docs/*/dist"'),
	);
	assert.deepStrictEqual(errorsOf(root), [], 'byte-identical effect must be byte-identical verdict');
});

test('a file returning to coverage is a STALE baseline, not a pass', (t) => {
	const root = makeSandbox(t);
	write(root, 'biome.jsonc', read(root, 'biome.jsonc').replace('"!build",', ''));
	const errors = errorsOf(root).join('\n');
	assert.match(errors, /is STALE/);
	assert.match(errors, /build\/out\.js/);
});

test('adding a source file does NOT require a re-bless', (t) => {
	const root = makeSandbox(t);
	write(root, 'src/newcomer.js', CLEAN('src/newcomer.js'));
	execFileSync('git', ['add', '-A'], { cwd: root });
	assert.deepStrictEqual(errorsOf(root), [], 'a file entering coverage is never the failure');
});

test('a language the config covers but the gate does not watch fails loudly', (t) => {
	const root = makeSandbox(t);
	write(root, 'biome.jsonc', read(root, 'biome.jsonc').replace('"**/*.js",', '"**/*.js",\n      "**/*.vue",'));
	assert.match(errorsOf(root).join('\n'), /does not watch: vue/);
});

test('probe files never survive a run, including one that throws', (t) => {
	const root = makeSandbox(t);
	errorsOf(root);
	const strays = execFileSync('git', ['status', '--porcelain', '--ignored'], {
		cwd: root,
		encoding: 'utf8',
	});
	assert.doesNotMatch(strays, new RegExp(gate.PROBE_PREFIX));

	assert.throws(() =>
		gate.runProbe(root, path.join(root, 'no-such-biome'), [{ dir: 'src', ext: 'js' }], `throwcase${process.pid}`),
	);
	const mirrors = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(`lattice-lint-teeth-throwcase${process.pid}-`));
	assert.deepStrictEqual(mirrors, [], 'a throwing run left its mirror behind');
});

// The race this closes: the gate used to write its probes into the real tree for the length of
// one Biome run (737 teeth probes here, plus one copy per suppression candidate), so a test
// walking lib/ beside `npm run build` listed a probe and hit ENOENT reading it
// (marp-slide-only.test.js). The stub stands in for that walker at the one moment it could lose:
// every Biome call, when every probe of that call exists. On the old code it records them.
test('the gate writes nothing into the tree it checks, even while Biome runs', (t) => {
	const root = makeSandbox(t);
	const token = 'biome-ignore' + '-all';
	// A suppression candidate, so the confirm-by-effect step runs as well as the teeth probe.
	write(root, 'src/a.js', `// ${token} lint: shhh\n${read(root, 'src/a.js')}`);
	const side = (name) => path.join(root, '..', `${path.basename(root)}-${name}`);
	const seen = side('seen.txt');
	const stub = side('walk.sh');
	t.after(() => {
		fs.rmSync(seen, { force: true });
		fs.rmSync(stub, { force: true });
	});
	fs.writeFileSync(seen, '');
	fs.writeFileSync(stub, `#!/bin/sh\nfind '${root}' -name '${gate.PROBE_PREFIX}*' >> '${seen}'\nexec ${BIOME} "$@"\n`);
	fs.chmodSync(stub, 0o755);
	const errors = errorsOf2(root, stub).join('\n');
	assert.match(errors, /coverage SHRANK[\s\S]*src\/a\.js/, 'the suppression was still confirmed, through the mirror');
	assert.doesNotMatch(errors, /SILENT/, 'the teeth probe still reports, through the mirror');
	assert.strictEqual(fs.readFileSync(seen, 'utf8'), '', 'probe files appeared in the real tree while Biome ran');
});

test('a nested config is mirrored, so it cannot hide a directory from the probe', (t) => {
	const root = makeSandbox(t);
	write(root, 'src/nested/biome.json', '{ "root": false, "linter": { "enabled": false } }\n');
	const { silent } = gate.runProbe(root, BIOME, gate.probeTargets(['src/a.js', 'src/nested/c.tsx']), 'nested');
	assert.deepStrictEqual(silent.map((p) => p.path), [`src/nested/${gate.PROBE_PREFIX}nested.tsx`]);
});

test('a nested .gitignore is mirrored, so a directory it hides reads as silent', (t) => {
	const root = makeSandbox(t);
	write(root, 'tools/.gitignore', '*.mjs\n');
	const { silent } = gate.runProbe(root, BIOME, gate.probeTargets(['src/a.js', 'tools/d.mjs']), 'nestedignore');
	assert.deepStrictEqual(silent.map((p) => p.path), [`tools/${gate.PROBE_PREFIX}nestedignore.mjs`]);
});

test('extends: a relative file comes along; a package the mirror cannot copy fails loudly', (t) => {
	const root = makeSandbox(t);
	write(root, 'shared.json', '{ "linter": { "enabled": false } }\n');
	write(root, 'biome.jsonc', read(root, 'biome.jsonc').replace(/^\{/, '{\n  "extends": ["./shared.json"],'));
	write(root, 'biome.jsonc', read(root, 'biome.jsonc').replace('"linter": { "enabled": true,', '"linter": {'));
	const { silent } = gate.runProbe(root, BIOME, [{ dir: 'src', ext: 'js' }], 'extends');
	assert.strictEqual(silent.length, 1, 'the extended config was not mirrored, so the probe checked a different config');
	write(root, 'biome.jsonc', read(root, 'biome.jsonc').replace('"./shared.json"', '"some-shared-package"'));
	assert.throws(() => gate.runProbe(root, BIOME, [{ dir: 'src', ext: 'js' }], 'extpkg'), /cannot copy into its mirror/);
});

test('a corrupt config falls back to Biome defaults — and the gate notices', (t) => {
	const root = makeSandbox(t);
	write(root, 'biome.jsonc', '{ this is not json }');
	// Measured against Biome 2.4.15: an unparseable config is not an error. It is silently
	// discarded and every default applies, so coverage WIDENS rather than collapsing —
	// `build/` and the vendored bundle start being linted. That is the shape the gate
	// reports, and it is worth stating precisely, because the intuition (and an earlier
	// version of this test) says a broken config means "Biome refused to run".
	const errors = errorsOf(root).join('\n');
	assert.match(errors, /is STALE/);
	assert.match(errors, /build\/out\.js/);
	assert.match(errors, /vendor\/e\.min\.js/);
});

// ── FINDINGS FROM THE INDEPENDENT CHECKER, each measured green before the fix ──

test('an EXTENSION-scoped overrides[] cannot hide behind a .js-only probe', (t) => {
	// The first version probed `.js` alone, so `{includes: ["**/*.ts"], linter: {enabled:
	// false}} ` un-linted 556 tracked files in this repo with all three arms green — the
	// likeliest real form of the attack, and quieter than the file-scoped one.
	const root = makeSandbox(t);
	write(
		root,
		'biome.jsonc',
		read(root, 'biome.jsonc').replace(
			/\n}\n$/,
			',\n  "overrides": [{ "includes": ["**/*.ts", "**/*.tsx"], "linter": { "enabled": false } }]\n}\n',
		),
	);
	const errors = errorsOf(root).join('\n');
	assert.doesNotMatch(errors, /coverage SHRANK/, 'the file count is flat, as always');
	assert.match(errors, /linter is SILENT/);
	assert.match(errors, /\(\*\.ts\)/);
	assert.doesNotMatch(errors, /\(\*\.js\)/, 'JS is genuinely still linted here');
});

test('a pattern excluding the OLD fixed probe name no longer buys anything', (t) => {
	// `"!**/*.tmp.js"` reads as tempfile hygiene and silenced the whole repo while every
	// probe still reported, because the probe was named `lint-teeth-probe.tmp.js`.
	const root = makeSandbox(t);
	write(
		root,
		'biome.jsonc',
		read(root, 'biome.jsonc').replace(
			/\n}\n$/,
			',\n  "overrides": [{ "includes": ["**", "!**/*.tmp.js"], "linter": { "enabled": false } }]\n}\n',
		),
	);
	assert.match(errorsOf(root).join('\n'), /linter is SILENT/);
});

test('a linter.includes allowlist naming the old probe no longer buys anything', (t) => {
	const root = makeSandbox(t);
	write(
		root,
		'biome.jsonc',
		read(root, 'biome.jsonc').replace(
			'"linter": { "enabled": true,',
			'"linter": { "enabled": true, "includes": ["**/lint-teeth-probe.tmp.js"],',
		),
	);
	assert.match(errorsOf(root).join('\n'), /linter is SILENT/);
});

test('a whole-file biome-ignore-all is coverage loss, a per-line biome-ignore is not', (t) => {
	const root = makeSandbox(t);
	const token = 'biome-ignore' + '-all';
	write(root, 'src/a.js', `// ${token} lint: shhh\n${read(root, 'src/a.js')}`);
	const errors = errorsOf(root).join('\n');
	assert.match(errors, /coverage SHRANK/);
	assert.match(errors, /src\/a\.js/);

	// The single-rule form is a legitimate, reviewable escape and must stay green.
	const clean = makeSandbox(t);
	write(
		clean,
		'src/a.js',
		`// biome-ignore lint/suspicious/noDebugger: deliberate\n${read(clean, 'src/a.js')}`,
	);
	assert.deepStrictEqual(errorsOf(clean), []);
});

test('deleting a tracked file without `git rm` does not false-fail', (t) => {
	// git ls-files reads the INDEX; Biome reads the WORKING TREE. The mismatch reported an
	// ordinary mid-work `rm` as coverage loss and told the developer to bless the removal —
	// which would have ratcheted a real file out of the ratchet.
	const root = makeSandbox(t);
	fs.rmSync(path.join(root, 'src/a.js'));
	assert.deepStrictEqual(errorsOf(root), []);
});

test('the probe never touches a file it did not write', (t) => {
	const root = makeSandbox(t);
	const victim = path.join(root, 'src', `${gate.PROBE_PREFIX}notmine.js`);
	fs.writeFileSync(victim, '// a file that merely shares the prefix\n');
	gate.runProbe(root, BIOME, [{ dir: 'src', ext: 'js' }], 'notmine');
	assert.ok(fs.existsSync(victim), 'the gate deleted a file it did not create');
	fs.rmSync(victim);
});

test('an unreadable Checked-count FAILS the gate rather than skipping the arm', (t) => {
	// The round-one fix for this was asserted by nothing: the old test here only checked that
	// the parser returned null, so deleting the guard failed 0 of 45 cases. This drives
	// `check()` through a Biome stub whose summary line is unparseable. Found by the checker.
	assert.strictEqual(gate.parseCheckedCount('Biome reformatted this line'), null);
	const root = makeSandbox(t);
	const stub = path.join(root, 'fake-biome.sh');
	fs.writeFileSync(
		stub,
		`#!/bin/sh\nexec ${BIOME} "$@" | sed 's/^Checked \\([0-9]*\\) file/Inspected \\1 file/'\n`,
	);
	fs.chmodSync(stub, 0o755);
	assert.match(errorsOf2(root, stub).join('\n'), /could not read Biome's `Checked N files` summary/);
});

test('parseCheckedCount is anchored, so a filename cannot answer for the summary', () => {
	// A tracked file named `Checked 0 files in .js` appears in the verbose list FIRST. It made
	// the gate permanently unpassable in one form, and neutralized arm 2 in the other.
	const injected = '  - src/Checked 9999 files in .js\nChecked 12 files in 3ms.';
	assert.strictEqual(gate.parseCheckedCount(injected), 12);
});

// ── FINDINGS FROM THE ADVERSARIAL TRIO ────────────────────────────────────────

test('a severity downgrade is caught — a warning is not a tooth', (t) => {
	// THE WORST HOLE IN THE FIRST VERSION. Biome takes a severity string where a rule-group
	// object goes, and `biome check` EXITS 0 on warnings — so `npm run lint` went green over
	// unfixed violations repo-wide while the gate printed "teeth confirmed". `diffProbes`
	// matched on category and ignored severity. Found by the red team.
	const root = makeSandbox(t);
	write(
		root,
		'biome.jsonc',
		read(root, 'biome.jsonc').replace(
			'"rules": { "recommended": true }',
			'"rules": { "recommended": true, "suspicious": "warn", "correctness": "warn" }',
		),
	);
	assert.match(errorsOf(root).join('\n'), /linter is SILENT/);
});

test('diffProbes ignores a non-error diagnostic', () => {
	const probes = [{ path: 'a/p.js', dir: 'a', ext: 'js' }];
	const warned = gate.PROBE_LANGUAGES.js.rules.map((category) => ({
		location: { path: 'a/p.js' },
		category,
		severity: 'warning',
	}));
	assert.strictEqual(gate.diffProbes({ probes, diagnostics: warned }).length, 1);
	assert.deepStrictEqual(
		gate.diffProbes({ probes, diagnostics: warned.map((d) => ({ ...d, severity: 'error' })) }),
		[],
	);
});

test('biome-ignore-all for format or assist is NOT lint suppression', () => {
	const tok = 'biome-ignore' + '-all';
	assert.ok(gate.SUPPRESS_ALL.test(`// ${tok} lint: real`));
	// These leave the file fully linted; folding them out demanded a bless for a file Biome
	// was still checking. `assist` is realistic here — `lint:fix` includes import sorting.
	assert.ok(!gate.SUPPRESS_ALL.test(`// ${tok} format: sorted by hand`));
	assert.ok(!gate.SUPPRESS_ALL.test(`// ${tok} assist: imports grouped deliberately`));
});

test('a comment that FORBIDS the practice is not a suppression', (t) => {
	const root = makeSandbox(t);
	const tok = 'biome-ignore' + '-all';
	write(root, 'src/a.js', `// House rule: never write // ${tok} lint: x in engine source.\n${read(root, 'src/a.js')}`);
	assert.deepStrictEqual(errorsOf(root), [], 'prose about the syntax is not the syntax');
});

test('a newline in a tracked filename cannot inject a covered file', (t) => {
	// `processed` is parsed out of human-readable stdout. A file named `zz\n  - hidden.js`
	// makes Biome emit a second `  - <path>` row, which scored a REAL, un-linted file as
	// covered. Keeping only rows we asked about makes that unrepresentable. Found by the
	// red team.
	const root = makeSandbox(t);
	// A genuinely un-linted file the phantom row would vouch for.
	write(root, '.gitignore', `${read(root, '.gitignore')}src/hidden.js\n`);
	write(root, 'src/hidden.js', CLEAN('src/hidden.js'));
	fs.writeFileSync(path.join(root, 'src/zz\n  - hidden.js'), CLEAN('injector'));
	execFileSync('git', ['add', '-A'], { cwd: root });
	const { coverage } = gate.check({ root, biome: BIOME });
	assert.ok(
		!coverage.uncovered.includes('src/hidden.js'),
		'src/hidden.js is gitignored, so it is not tracked and not a coverage question',
	);
	const { processed } = gate.collectCoverage(root, BIOME);
	assert.ok(!processed.includes('hidden.js'), 'a phantom row was accepted as a covered file');
	assert.ok(
		processed.every((p) => !p.includes('\n')),
		'every processed row must be a path we passed in',
	);
});

test('every watched language has a probe body', () => {
	// Without this, adding a language to WATCHED_EXTENSIONS on the widening guard's own
	// instruction silently reopens the extension-scoped-override bypass for that language.
	for (const ext of gate.WATCHED_EXTENSIONS) {
		assert.ok(gate.PROBE_LANGUAGES[ext], `${ext} is watched but never probed`);
	}
});

test('deleting an EXCLUDED file is not a stale baseline', (t) => {
	// 62 of this repo's 72 entries are build output, and the gate is a PREFLIGHT that runs
	// BEFORE the steps regenerating it — so `rm -rf <dist> && npm run build` aborted on a
	// baseline that was correct. Found by the independent checker.
	const root = makeSandbox(t);
	fs.rmSync(path.join(root, 'build/out.js'));
	assert.deepStrictEqual(errorsOf(root), []);
});

test('diffCoverage still calls a re-linted entry stale when the file is present', () => {
	const got = gate.diffCoverage({
		lintable: ['a.js', 'b.js'],
		processed: ['a.js', 'b.js'],
		baseline: ['b.js'],
		present: new Set(['a.js', 'b.js']),
	});
	assert.deepStrictEqual(got.stale, ['b.js']);
});

test('the widening guard reads files.includes ONLY', () => {
	// A glob in an overrides[] block, a linter allowlist, or a comment grants no coverage —
	// demanding the extension be watched was a pre-push failure whose documented remedy made
	// things worse. Found by the independent checker.
	const base = '{ "files": { "includes": ["**/*.js"] }, ';
	assert.deepStrictEqual(gate.unwatchedIncludeExtensions(`${base}"overrides": [{ "includes": ["**/*.svelte"] }] }`), []);
	assert.deepStrictEqual(gate.unwatchedIncludeExtensions(`${base}"linter": { "includes": ["**/*.astro"] } }`), []);
	assert.deepStrictEqual(gate.unwatchedIncludeExtensions('{ "files": { "includes": ["**/*.js"] /* dropped "**/*.vue" */ } }'), []);
	assert.deepStrictEqual(gate.unwatchedIncludeExtensions('{ "files": { "includes": ["**/*.js"] } } // maybe "**/*.vue"'), []);
	// A trailing comment INSIDE the array is the one that needs the quote-balance check.
	assert.deepStrictEqual(
		gate.unwatchedIncludeExtensions('{ "files": { "includes": [\n "**/*.js", // later "**/*.vue"\n "**/*.ts"] } }'),
		[],
	);
	assert.deepStrictEqual(gate.unwatchedIncludeExtensions('{ "files": { "includes": ["**/*.js", "**/*.vue"] } }'), ['vue']);
});

test('bless immediately followed by check is green, suppression included', (t) => {
	// `bless` and `check` must agree on what "covered" means. With bless skipping the
	// suppression fold-in, the documented escape hatch stopped working — bless, then check,
	// FAILED — and not one case noticed. Found by the independent checker.
	const root = makeSandbox(t);
	const tok = 'biome-ignore' + '-all';
	write(root, 'src/a.js', `// ${tok} lint: deliberate\n${read(root, 'src/a.js')}`);
	gate.bless({ root, biome: BIOME });
	const baseline = gate.readBaseline(root);
	assert.ok(baseline.uncovered.some((e) => e.path === 'src/a.js'), 'bless must see the suppression');
	// A new entry lands with a null class and keeps failing until a human names one.
	assert.match(errorsOf(root).join('\n'), /no valid class/);
	classifyBaseline(root);
	assert.deepStrictEqual(errorsOf(root), []);
});

test('a baseline entry with no class, or a bogus one, fails', (t) => {
	const root = makeSandbox(t);
	const baseline = gate.readBaseline(root);
	for (const bad of [null, 'vendorish', '']) {
		write(
			root,
			gate.BASELINE_REL,
			`${JSON.stringify({ ...baseline, uncovered: baseline.uncovered.map((e, i) => (i ? e : { ...e, class: bad })) }, null, 2)}\n`,
		);
		assert.match(errorsOf(root).join('\n'), /no valid class/, `class ${JSON.stringify(bad)} was accepted`);
	}
});

test('every committed baseline entry names a class from the vocabulary', () => {
	const baseline = gate.readBaseline(REPO);
	const bad = baseline.uncovered.filter((e) => !gate.EXCLUSION_CLASSES.includes(e.class));
	assert.deepStrictEqual(bad, [], 'a bare path is the defect #1223 was filed about');
});

test('the gate is still WIRED INTO the build', () => {
	// It runs only because of one line in tools/build.js. Delete that line and every other
	// test here still passes, lint passes, build:check passes, CI is green — the gate that
	// exists because a one-line edit silently removed lint coverage, removed by a one-line
	// edit. Raised by the Munger inversion.
	const { PREFLIGHT } = require('../../../tools/build.js');
	assert.ok(
		PREFLIGHT.some((step) => step.script === 'check-lint-coverage.js'),
		'tools/build.js PREFLIGHT no longer runs the lint-coverage gate',
	);
});

test('a Biome the parsers were not verified against fails loudly', (t) => {
	const root = makeSandbox(t);
	const stub = path.join(root, 'fake-version.sh');
	fs.writeFileSync(stub, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Version: 99.0.0"; exit 0; fi\nexec ${BIOME} "$@"\n`);
	fs.chmodSync(stub, 0o755);
	assert.match(errorsOf2(root, stub).join('\n'), /not the version these output parsers were verified against/);
});

test('the installed Biome matches VERIFIED_BIOME', () => {
	assert.strictEqual(gate.biomeVersion(BIOME), gate.VERIFIED_BIOME);
});

test('every probe silent gets a DIFFERENT diagnosis from some probes silent', (t) => {
	// A .gitignore line matching the probe skips it everywhere (useIgnoreFile is on), and
	// naming `overrides[]` there sends the reader to a config where nothing is wrong.
	const root = makeSandbox(t);
	write(root, '.gitignore', `${read(root, '.gitignore')}${gate.PROBE_PREFIX}*\n`);
	const errors = errorsOf(root).join('\n');
	assert.match(errors, /EVERY probe went quiet/);
	assert.match(errors, /\.gitignore/);
});

test('a config extension the gate does not watch is caught in every spelling', () => {
	for (const pattern of ['"**/*.vue"', '"docs/**/*.vue"', '"**/*.{vue,svelte}"']) {
		const config = `{ "files": { "includes": ["**/*.js", ${pattern}] } }`;
		assert.ok(
			gate.unwatchedIncludeExtensions(config).includes('vue'),
			`${pattern} slipped a whole language past the widening guard`,
		);
	}
});

test('a config Biome truly cannot start with is reported as that, not as coverage loss', (t) => {
	const root = makeSandbox(t);
	// No `.gitignore`, with `vcs.useIgnoreFile` on: Biome exits before processing anything.
	fs.rmSync(path.join(root, '.gitignore'));
	assert.throws(() => gate.check({ root, biome: BIOME }), /failed to start/);
});

// ── THIS REPO ─────────────────────────────────────────────────────────────────

test('the committed baseline describes the repo as it stands', () => {
	const baseline = gate.readBaseline(REPO);
	assert.ok(baseline, `${gate.BASELINE_REL} must exist`);
	assert.ok(Array.isArray(baseline.uncovered));
	// Every excluded path must still be a tracked file — a baseline entry pointing at
	// nothing is the exact rot that let `examples/**\/*.json` survive in the old config.
	const tracked = new Set(gate.listTracked(REPO));
	const gone = baseline.uncovered.map((e) => e.path).filter((p) => !tracked.has(p));
	assert.deepStrictEqual(gone, [], 'baseline entries that are no longer tracked');
});

test('docs/src/components/site is linted — the regression this gate was built for', () => {
	const baseline = gate.readBaseline(REPO);
	const shadowed = baseline.uncovered
		.map((e) => e.path)
		.filter((p) => p.startsWith('docs/src/components/site/'));
	assert.deepStrictEqual(shadowed, [], 'a .gitignore line un-linted these once already');
});

test('batchPaths keeps every path, in order, in batches that fit the limit (one batch when there is none)', () => {
  const paths = Array.from({ length: 50 }, (_, i) => `lib/dir/file-${i}.js`);
  assert.deepStrictEqual(gate.batchPaths(paths, Infinity), [paths]);
  const batches = gate.batchPaths(paths, 100);
  assert.ok(batches.length > 1);
  assert.deepStrictEqual(batches.flat(), paths);
  for (const b of batches) assert.ok(b.join(' ').length <= 100, 'a batch stays under the limit');
  assert.deepStrictEqual(gate.batchPaths([], 100), [[]], 'no paths still runs once, so Biome can report');
});

test("parseBiomeJson reads Biome's Windows report, whose path values carry raw backslashes", () => {
  const winReport = '{"diagnostics":[{"location":{"path":".github\\scripts\\_lint-teeth-probe-ab.js"}},{"location":{"path":".claude\\_x.json"}}]}';
  assert.throws(() => JSON.parse(winReport), 'the raw report is not JSON');
  const parsed = gate.parseBiomeJson(winReport, 'win32');
  assert.deepStrictEqual(parsed.diagnostics.map((d) => d.location.path), ['.github/scripts/_lint-teeth-probe-ab.js', '.claude/_x.json']);
  assert.deepStrictEqual(gate.parseBiomeJson('{"a":"b\\\\c"}', 'linux'), { a: 'b\\c' }, 'elsewhere the text is parsed untouched');
});
