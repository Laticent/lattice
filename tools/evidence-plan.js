#!/usr/bin/env node
/**
 * tools/evidence-plan.js — which REAL surfaces does this diff owe evidence on, and the command for each.
 *
 * The pre-merge card's `ran` row and its confidence level rest on artifacts from the surfaces a change
 * reaches (HARD RULE #23). Before this, which surfaces to drive was the agent's memory: per-PR CI runs
 * Chromium and one WebKit player job, while the Gecko and WebKit e2e projects run nightly and the
 * macOS / Windows / iOS-Simulator suites run only on dispatch (since 2026-11-27), so a session got that
 * evidence only if it remembered to go and get it. This prints the plan from the diff, so the raise loop starts from a
 * list rather than a recollection (engineering/workflow/pre-merge-card.md §The raise loop).
 *
 * It REUSES the selectors that already exist rather than restating them (HARD RULE #15):
 *   - platform suites: tools/platform-suites-plan.js `plan()` over .github/platform-suites.json, the same
 *     path rule the platform-suites workflow used for a pull request, counting every suite (`everySuite`), since
 *     the workflow is dispatch-only and the row is `optional`: it never sets the card's grade;
 *   - unit tests: tools/affected-tests.js, named as a command (it runs the tests itself).
 *   - kinds of work: tools/work-kinds.js names the kinds the diff touches, and the verification profiles
 *     table in engineering/workflow/pre-merge-card.md (tools/lib/verification-profiles.js) turns them into
 *     a pre-filled proof plan: the union of their fixed proofs, the strictest ceiling, and one
 *     interaction claim per pair of kinds.
 * The browser-engine and owner-stop rows are the only rules defined here.
 *
 * Usage:
 *   node tools/evidence-plan.js                 # diff against origin/main...HEAD
 *   node tools/evidence-plan.js --base main     # another base
 *   node tools/evidence-plan.js --json          # machine-readable
 *   node tools/evidence-plan.js -- a.js b.css   # explicit file list (tests, dry runs)
 *
 * Exit 0 always on a plan; 2 on a usage error. It plans, it never runs: the e2e engines take minutes,
 * and the dispatch is a GitHub call the agent makes with its own tools.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { plan: platformPlan } = require('./platform-suites-plan');
const { kindsOf } = require('./work-kinds');
const profiles = require('./lib/verification-profiles');

const ROOT = path.resolve(__dirname, '..');

// One row per surface. `match` takes a repo-relative path. A row fires when any changed file matches.
// `kind` says who acts: `local` runs here, `dispatch` is a workflow_dispatch, `read` is a check the PR already runs, `owner` is the one
// legitimate stop (export bytes need the owner's sign-off; the Quality Bar's single exception), and `optional` is a dispatch that
// never sets the card's grade (the platform suites, dispatch-only since 2026-11-27).
const SURFACES = [
	{
		surface: 'docs site: Chromium at desktop, tablet and mobile, by mouse and by touch',
		kind: 'local',
		match: (f) => f.startsWith('docs/'),
		// The -touch projects run only the @parity tests, the touch half of input-verb parity. Per-PR CI
		// runs none of them, so a touch rule a change replaced first goes red in the nightly.
		command:
			'cd docs && npm run test:e2e -- --project=desktop --project=tablet --project=mobile --project=desktop-touch --project=tablet-touch --project=mobile-touch',
		why: 'every website change is first-class at three widths and on touch (Quality Bar)',
	},
	{
		surface: 'docs site: real WebKit (iPhone 15 Pro, iPad landscape) and Gecko',
		kind: 'local',
		match: (f) => f.startsWith('docs/') || f.startsWith('lib/runtime/') || f.startsWith('lib/playground/'),
		command: 'cd docs && npm run test:e2e -- --project=webkit-phone --project=webkit-tablet --project=gecko',
		why: 'per-PR CI runs neither; they install themselves when the suite needs them (#23)',
	},
	{
		surface: 'docs site: screenshots at 1440, 820 and 390',
		kind: 'local',
		// Any site source, not only UI folders: docs/src/lib renders what the Playground preview shows.
		match: (f) => f.startsWith('docs/src/') && !/^docs\/src\/test\//.test(f) && !/\.(test|spec)\.[jt]s$/.test(f),
		command: 'npm run look -- <url>   # 1440/820/390 × light/dark; then SendUserFile',
		why: 'no website change is done without evidence at all three widths',
	},
	{
		surface: 'exported player: touch, keyboard and host parity',
		kind: 'local',
		match: (f) => f.startsWith('lib/runtime/') || f.startsWith('lib/export/'),
		command: '(cd docs && npm run test:e2e -- --project=player-parity) && node tools/verify-player-input.mjs',
		why: 'the player is a surface a human holds; a unit test cannot tap it',
	},
	{
		// Since 2026-11-21 PR CI no longer runs this slice: it runs in the merge queue only (D2,
		// engineering/decisions/2026-11-21-ci-load-plan.md). So the match is ci.yml's own `code`
		// path filter, the paths that put the slice in CI, minus prose a render cannot read. A miss
		// here is a render break that first shows as a queue ejection.
		surface: 'rendered slides: the PR render slice and golden regress',
		kind: 'local',
		match: (f) =>
			['lattice.js', 'package.json', 'packages/lattice/package.json', 'package-lock.json', '.github/workflows/ci.yml'].includes(f) ||
			(/^(lib|palettes|tools|test|assets\/fonts|examples|exemplars|kit)\//.test(f) && !f.endsWith('.docs.md')),
		// The venue ratchet is a blocking queue leg of its own (`integration-venue`), so it travels with the slice.
		command:
			'tools/wait-for.sh --job integration --timeout 3600 -- npm run test:integration:pr && tools/wait-for.sh --job venue --timeout 1800 -- npm run --silent check:venue-conformance -- --strict && tools/wait-for.sh --job regress --timeout 3600 -- npm run regress',
		why: 'PR CI no longer renders; the queue does, and a miss there ejects the PR and the group behind it',
	},
	{
		surface: 'visual taste: demo deck, light and dark',
		kind: 'local',
		match: (f) => /^(lib\/components|lib\/base|palettes)\/.*\.css$/.test(f),
		command: 'npm run preview   # then SendUserFile the PNGs; the owner spot-checks taste only',
		why: 'the one visual check that may go to the owner, with the artifact attached',
	},
	{
		surface: 'export bytes: owner sign-off',
		kind: 'owner',
		// lattice.js drives page.pdf() for the CLI; print-sheet.mjs is the @page CSS that export uses.
		match: (f) => f === 'lattice.js' || /^lib\/(export|fonts)\//.test(f) || /^lib\/core\/(pdf-|export-|office-export|font-|print-sheet|corner-export)/.test(f),
		command: 'render a representative demo deck in dark and light; SendUserFile both for sign-off',
		why: 'a change to exported bytes is the Quality Bar\'s one stop-and-show',
	},
];

// Every plan carries these: what a contributor runs before any push (CLAUDE.md DEFAULT OP MODE #5).
const ALWAYS = [
	{ surface: 'gates', kind: 'local', command: 'npm run lint && npm run build:check', why: 'the floor, not evidence of behavior' },
	{ surface: 'unit tests for the changed files', kind: 'local', command: 'node tools/affected-tests.js <files>   # or npm test', why: 'the inner loop' },
];

const gitRun = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });

/**
 * The files the branch changes against `base`. By default it adds what is not committed yet (changed
 * tracked files and untracked ones), so a plan covers work in progress. `committedOnly` reads the commits
 * alone: `npm run card -- --check` uses it, so a check gives the same answer whatever is staged or lying
 * in the tree (a pre-commit hook runs it on a dirty tree; HARD RULE #32). `git` is injectable for tests.
 */
function changedFiles(base, { committedOnly = false, git = gitRun } = {}) {
	const r = git(['diff', '--name-only', `${base}...HEAD`]);
	if (r.status !== 0) throw new Error(`git diff ${base}...HEAD failed: ${(r.stderr || '').trim()}`);
	if (committedOnly) return [...new Set(String(r.stdout).split('\n').filter(Boolean))].sort();
	const dirty = git(['diff', '--name-only', 'HEAD']);
	const untracked = git(['ls-files', '--others', '--exclude-standard']);
	return [...new Set([r.stdout, dirty.stdout || '', untracked.stdout || ''].join('\n').split('\n').filter(Boolean))].sort();
}

const readRegistry = () => JSON.parse(fs.readFileSync(path.join(ROOT, '.github', 'platform-suites.json'), 'utf8'));
const readProfiles = () => profiles.parseProfiles(fs.readFileSync(path.join(ROOT, profiles.DOC), 'utf8'));

/** The plan for a list of repo-relative paths. Pure apart from reading the platform-suites registry and the profiles table. */
function evidencePlan(changed, registry = readRegistry(), table = readProfiles()) {
	const proofPlan = profiles.profilePlan(kindsOf(changed), table);
	const steps = [...ALWAYS];
	for (const s of SURFACES) {
		const hits = changed.filter(s.match);
		if (hits.length) steps.push({ surface: s.surface, kind: s.kind, command: s.command, why: s.why, files: hits });
	}
	// Every suite the change reaches. Since 2026-11-27 platform-suites.yml is dispatch-only (owner decision: no PR run, no
	// nightly), so this is one `optional` row: a dispatch someone MAY run, never a row the card's grade waits on. Without a
	// green dispatched run, a claim about a real macOS / Windows / iOS device stays UNVERIFIED (HARD RULE #23).
	const suites = [...new Set(platformPlan(registry, { event: 'pull_request', changed, everySuite: true }).include.map((i) => i.suite))];
	if (suites.length) {
		steps.push({
			surface: `real macOS / Windows / iOS Simulator: ${suites.join(', ')} (dispatch-only, optional)`,
			kind: 'optional',
			command: `workflow_dispatch platform-suites.yml on this branch with suites=${suites.join(',')}`,
			why: 'no PR run or nightly starts these suites (dispatch-only since 2026-11-27), and they never set the card\'s grade. Dispatch one only if you want the evidence; without a green run, mark any device claim UNVERIFIED (#23)',
		});
	}
	return { changed, kinds: proofPlan.kinds, proofPlan, steps, ownerStop: steps.some((s) => s.kind === 'owner') };
}

function format({ changed, proofPlan, steps, ownerStop }) {
	const out = [
		`Proof plan for ${changed.length} changed file(s), pre-filled from ${profiles.DOC} §Verification profiles. Paste it into the PR body:`,
		'',
		profiles.formatPlan(proofPlan),
		'',
		'---',
		'',
		'Evidence plan: the surfaces this diff reaches and the command for each:',
		'',
	];
	for (const s of steps) {
		out.push(`[${s.kind}] ${s.surface}`, `    ${s.command}`, `    why: ${s.why}`);
		if (s.files) out.push(`    from: ${s.files.slice(0, 4).join(', ')}${s.files.length > 4 ? `, +${s.files.length - 4} more` : ''}`);
		out.push('');
	}
	out.push(ownerStop
		? 'One row needs the owner: send the artifacts and stop there. Everything else is yours to run before the card.'
		: 'Nothing here needs the owner. Run every row, then put the artifacts on the card.');
	if (steps.some((s) => s.kind === 'optional')) out.push('Except: [optional] rows never set the card\'s grade. Skip them, or run them and attach the result.');
	return out.join('\n');
}

if (require.main === module) {
	const argv = process.argv.slice(2);
	const dashdash = argv.indexOf('--');
	const explicit = dashdash === -1 ? null : argv.slice(dashdash + 1);
	const flags = dashdash === -1 ? argv : argv.slice(0, dashdash);
	const bi = flags.indexOf('--base');
	if (bi !== -1 && !flags[bi + 1]) {
		console.error('evidence-plan: --base needs a ref');
		process.exit(2);
	}
	let changed;
	try {
		changed = explicit || changedFiles(bi === -1 ? 'origin/main' : flags[bi + 1]);
	} catch (err) {
		console.error(`evidence-plan: ${err.message}`);
		process.exit(2);
	}
	const result = evidencePlan(changed);
	console.log(flags.includes('--json') ? JSON.stringify(result, null, 2) : format(result));
}

module.exports = { changedFiles, evidencePlan, format, SURFACES };
