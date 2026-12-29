// The command line of tools/browser-memory/run.mjs. What it measures needs a browser and a built site, so it is not run here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseArgs, parsePlan, reportHeader, withOwnOrigin } from '../../../tools/browser-memory/run.mjs';

test('a plan reads a step, its argument and its repeats', () => {
	assert.deepEqual(
		parsePlan('ready,deck=@a/b-c.md,pdf*3,open=Q3 Board*2').map(({ name, arg, times }) => [name, arg, times]),
		[
			['ready', undefined, 1],
			['deck', '@a/b-c.md', 1],
			['pdf', undefined, 3],
			['open', 'Q3 Board', 2],
		],
	);
	assert.throws(() => parsePlan('ready,,pdf'), /cannot read the step/);
});

const args = (plan, ...rest) => parseArgs(['https://localhost:1/studio/', 'steps.js', plan, ...rest]);

test('the options are read', () => {
	const opts = args('ready,warn', '--size', '1440x900', '--set', 'a=b=c', '--json', 'out.json');
	assert.deepEqual([opts.browser, opts.size, opts.set, opts.json], ['webkit', '1440x900', { a: 'b=c' }, 'out.json']);
	assert.equal(args('ready', '--browser', 'firefox').browser, 'firefox');
});

test('a wrong option, or a step that cannot work, stops the run before a browser starts', () => {
	for (const bad of [
		['--browser', 'safari'],
		['--browser', 'constructor'],
		['--size', '393,852'],
		['--set', 'foo'],
		['--sise', '1x1'],
	])
		assert.throws(() => args('ready', ...bad), /cannot read the option/, bad.join(' '));
	assert.throws(() => args('ready', '--json'), /needs a value/);
	assert.throws(() => args('ready,idle'), /idle needs a number/);
	assert.throws(() => args('ready,warn', '--browser', 'firefox'), /WebKit only/);
});

test("the page's policy names the proxy wherever it says 'self', and nothing else changes", () => {
	const page = (policy) => `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"></head><p>'self'</p>`;
	assert.equal(withOwnOrigin(page("script-src 'self' https://feybon.com; object-src 'none'"), 'http://localhost:5'), page("script-src 'self' http://localhost:5 https://feybon.com; object-src 'none'"));
});

test("the page's policy is repeated as a header that only reports, and a page without one gets no header", () => {
	assert.deepEqual(reportHeader('<meta http-equiv="Content-Security-Policy" content="font-src &#39;self&#39;">', '/refused'), { 'content-security-policy-report-only': "font-src 'self'; report-uri /refused" });
	assert.deepEqual(reportHeader('<head></head>', '/refused'), {});
});
