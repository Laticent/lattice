/**
 * Unit: the UI motion contract's ratchet (tools/check-chrome-motion.js, engineering/motion.md §5).
 *
 * Each rule has a failing arm (a planted hit is caught) and a passing arm (the contract's own way
 * passes), and the live tree passes, so the gate can neither pass vacuously nor stand red on main.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

const ccm = require('../../../tools/check-chrome-motion.js');
const { checkChromeMotion } = require('../../../tools/check-ownership.js');

const F = 'docs/src/components/ui/example.tsx';
const ids = (src, rel = F) => ccm.motionHits(rel, src).map((h) => h.id);

describe('each rule catches its hit', () => {
	const cases = [
		['cubic-bezier', "transition: transform 200ms cubic-bezier(0.2, 0.7, 0.3, 1);"],
		['ease-in', "el.animate(kf, { duration: 200, easing: 'ease-in' })"],
		['ease-in', '<div className="transition-opacity ease-in duration-150" />'],
		['layout-transition', '<div className="transition-[width] duration-300" />'],
		['layout-transition', '<div className="transition-[max-height,opacity] duration-200" />'],
		['layout-transition', '.pod { transition: left .3s, top .3s; }'],
		['layout-transition', '.x { transition: all 150ms; }'],
		// A transition set from code (owner, 2026-12-21, event d92ec2fa): the CSS rule stops at the value's quote.
		['layout-transition', "style={{ transition: active ? 'none' : 'width 240ms var(--ease-out)' }}"],
		['layout-transition', "style={{ transitionProperty: 'width' }}"],
		['layout-transition', "el.style.transition = 'left .3s'"],
		['layout-transition', "el.style.setProperty('transition', 'height 1s')"],
		['layout-transition', 'style={{ transition: `max-height ${ms}ms` }}'],
		['layout-transition', "style={{\n  transition: active\n    ? 'none'\n    : 'width 240ms',\n}}"],
		['layout-transition', "el.style['transition'] = 'width .3s'"],
		['layout-transition', "const s = { 'transition': 'width .3s' }"],
		['layout-transition', "const s = { WebkitTransition: 'width .3s' }"],
		['layout-transition', "el.style.setProperty(`transition`, 'width 1s')"],
		['transition-all', '<button className="transition-all" />'],
		['scale-zero', '.x { transform: scale(0); }'],
		['scale-zero', '<div className="data-[state=open]:zoom-in-0" />'],
		['no-reduced-motion', '<div className="data-[state=open]:animate-in data-[state=open]:fade-in-0" />'],
		// #4363: sheetBox's durations with no transition property ran over `transition: all`.
		['bare-duration', '<div className="ease-out data-[state=open]:duration-500" />'],
		['bare-duration', "cn('fixed inset-0 duration-[250ms]', className)"],
		['bare-duration', '<a class="duration-(--dur-menu) ease-out">'],
		// Off hover, the duration runs over `transition: all`.
		['bare-duration', '<div className="hover:transition-colors duration-150" />'],
	];
	for (const [id, src] of cases) test(`${id}: ${src}`, () => assert.deepEqual(ids(src), [id]));
});

describe("the contract's own way passes", () => {
	const clean = [
		'.x { transition: transform var(--dur-menu) var(--ease-out), opacity var(--dur-menu) var(--ease-out); }',
		'<div className="transition-[opacity,transform] ease-out duration-200" />',
		'<div className="transition-opacity ease-in-out" />',
		'<div className="data-[state=open]:animate-in motion-reduce:data-[state=open]:zoom-in-100" />',
		'.x { transform: scale(0.95); }',
		'// a comment may say cubic-bezier( or ease-in or transition-all\nconst a = 1;',
		'/* transition: width 1s */ .x { opacity: 1 }',
		"const url = 'https://example.com/a'; .x { transition: opacity 1s }",
		'<div className="transition-[translate,opacity] data-[state=open]:duration-500" />',
		'<div className="motion-safe:transition-opacity motion-safe:duration-300" />',
		'<div className="transition-colors hover:duration-150" />',
		"el.animate(kf, { duration: 200, easing: 'ease-out' }); const k = 'duration-label';",
		"style={{ transition: active ? 'none' : 'transform 240ms var(--ease-out)' }}",
		"const s = { transition: 'opacity .2s', top: 0, label: 'top' };",
		"el.style.transition = 'opacity 120ms ease-out';",
		"const s = {\n  transition: 'opacity .2s',\n  top: 0,\n  label: 'top'\n};",
		'type T = { transition?: string; width: number }',
		"type S = {\n  transition: Easing\n  side: 'left' | 'right'\n}",
		"type S = {\n  transition: 'fade' | 'none'\n  side: 'top'\n}",
		"<p>The transition: it moves\nfrom 'left' to 'right'.</p>",
		"el.style.cssText = `transition: opacity .2s`; el.style.width = '10px';",
		'<div className="[transition:opacity_.2s] w-4" style={{ width: 4 }} />',
	];
	for (const src of clean) test(src.slice(0, 70), () => assert.deepEqual(ids(src), []));
});

describe('scope and token files', () => {
	test('a token file may hold a curve; nothing else may', () => {
		const css = '--ease-out: cubic-bezier(0.23, 1, 0.32, 1);';
		assert.deepEqual(ids(css, 'docs/src/styles/tailwind.css'), []);
		assert.deepEqual(ids(css, 'lib/ui/controls.tokens.css'), []);
		assert.deepEqual(ids(css, 'docs/src/styles/landing.css'), ['cubic-bezier']);
	});
	test('deck motion, prototypes, tests and generated files are out of scope', () => {
		for (const rel of ['docs/src/lib/anima/easing.ts', 'docs/src/lib/vetrina/stage.ts', 'docs/src/pages/proto/x.astro', 'docs/src/components/ui/sheet.test.tsx', 'docs/src/playground/player-core.generated.js', 'lib/anima/x.js']) {
			assert.equal(ccm.inScope(rel), false, rel);
		}
		for (const rel of ['docs/src/components/ui/sheet.tsx', 'docs/src/styles/landing.css', 'lib/ui/controls.css', 'docs/src/pages/index.astro']) {
			assert.equal(ccm.inScope(rel), true, rel);
		}
	});
});

describe('the ratchet', () => {
	const hit = '<div className="transition-all" />';
	test('a file over its budget fails, naming the line and the rule', () => {
		const [p] = ccm.motionProblems({ [F]: `${hit}\n${hit}` }, { [F]: 1 });
		assert.match(p, /2 motion hits, budget 1: :1 transition-all/);
	});
	test('a file not listed holds none', () => {
		assert.equal(ccm.motionProblems({ [F]: hit }, {}).length, 1);
	});
	test('a file below its budget fails until the count is lowered', () => {
		assert.match(ccm.motionProblems({ [F]: '' }, { [F]: 1 })[0], /below its budget of 1/);
	});
	test('a budget entry for a gone file fails', () => {
		assert.match(ccm.motionProblems({}, { [F]: 1 })[0], /gone or out of scope/);
	});
	test('at its budget it passes', () => {
		assert.deepEqual(ccm.motionProblems({ [F]: hit }, { [F]: 1 }), []);
	});
	test('every budget entry is a positive count', () => {
		for (const [rel, n] of Object.entries(ccm.MOTION_BUDGET)) assert.ok(Number.isInteger(n) && n > 0, rel);
	});
});

describe('the live tree passes', () => {
	test('checkChromeMotion reports nothing on this checkout', () => {
		const errors = [];
		checkChromeMotion(errors);
		assert.deepEqual(errors, []);
	});
});
