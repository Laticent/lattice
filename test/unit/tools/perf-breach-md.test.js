/**
 * tools/perf-breach-md.mjs: the text perf-nightly.yml files when a @perf spec breaches a ceiling (owner, 2026-12-18,
 * event dd79399a: a generic heading that quotes the breach lines). Pinned through the real CLI, on a log shaped like
 * Playwright's: an error line carrying the token, the code frame (which shows the source, `${BREACH_TOKEN}` and all, never
 * the token itself) and the summary repeating the error.
 *
 * The failing arm is the old step's text: one fixed paragraph about `preview-budget.json` for every breach. Swapped in
 * for the tool's output, it fails the first two tests (#4313).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const TOOL = join(__dirname, '../../../tools/perf-breach-md.mjs');
const TOKEN = `::perf-${'ceiling'}-breach::`;
const CHAT = 'chat typing: a keystroke after 30 card turns costs 9.58x an empty chat\'s (100.6 vs 10.5 ms of script), past the 3x ceiling — earlier replies re-render on every key again';
const PREVIEW = 'Q3 deck typing: RENDER p50 41.2ms is past the 30ms ceiling — an order-of-magnitude regression, not drift';

function run(log) {
	const dir = mkdtempSync(join(tmpdir(), 'perf-breach-'));
	try {
		const file = join(dir, 'perf-e2e.log');
		writeFileSync(file, log);
		return spawnSync(process.execPath, [TOOL, file], { encoding: 'utf8' });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const playwrightLog = (...messages) =>
	[
		'Running 4 tests using 2 workers',
		...messages.flatMap((m, i) => [
			`  ${i + 1}) [desktop] › e2e/some.spec.ts:60:1 › a test @perf`,
			`    \u001b[31mError: ${TOKEN} ${m}\u001b[39m`,
			// The code frame shows the source, never the built token.
			// biome-ignore lint/suspicious/noTemplateCurlyInString: the placeholder IS the point: a code frame prints the source text.
			'    > 85 | \texpect(ratio, `${BREACH_TOKEN} chat typing: ...`).toBeLessThan(CEILING);',
		]),
		'  1 failed',
		...messages.map((m) => `    Error: ${TOKEN} ${m}`), // the summary repeats each error
		// With CI set (as on GitHub Actions), Playwright's github reporter adds one annotation per failure: the whole failure
		// on one line, newlines escaped as %0A (the checker on #4313).
		...messages.map((m) => `::error file=e2e/chat-typing-perf.spec.ts,title=a test @perf,line=85,col=2::  1) [desktop] › a test @perf ──%0A%0A    Error: ${TOKEN} ${m}%0A%0A    expect(received).toBeLessThan(expected)%0A%0A    Expected: < 3%0A    Received:   9.58`),
	].join('\n');

test('a chat typing breach is filed under a generic heading that quotes the spec\'s own message', () => {
	const r = run(playwrightLog(CHAT));
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /^## A @perf ceiling was breached$/m);
	assert.ok(r.stdout.includes(CHAT), 'the issue quotes the chat typing breach');
	assert.ok(!r.stdout.includes('preview-budget.json'), 'and does not blame the preview budgets');
	assert.equal(r.stdout.split(CHAT).length - 1, 1, 'each breach is quoted once, though the log repeats it');
	assert.ok(!r.stdout.includes('\u001b['), 'colour codes are stripped');
	assert.ok(!r.stdout.includes(TOKEN), 'the token itself is not quoted');
	assert.ok(!r.stdout.includes('%0A'), 'a GitHub annotation adds no second, escaped copy');
	assert.match(r.stdout, /One assertion in the nightly @perf suite/);
});

test('two specs breaching in one night are both named', () => {
	const r = run(playwrightLog(PREVIEW, CHAT));
	assert.equal(r.status, 0, r.stderr);
	assert.ok(r.stdout.includes(PREVIEW) && r.stdout.includes(CHAT));
	assert.match(r.stdout, /2 assertions in the nightly @perf suite/);
});

test('a log with no breach line prints nothing and exits 2, so a broken harness is never filed as a breach', () => {
	const r = run('Running 4 tests using 2 workers\n  Error: Timed out 30000ms waiting for expect(locator).toHaveCount(0)\n  1 failed\n');
	assert.equal(r.status, 2);
	assert.equal(r.stdout, '');
});
