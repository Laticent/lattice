// The kit's tokens.css is whole: one file an app outside the site imports after Tailwind, and the one source
// the site runs too (ui-kit plan on #4365, slice 4, proof plan row 1).
//
//   - styles/tailwind.css imports components/ui/tokens.css and declares none of the kit's own tokens, theme
//     blocks or `.lx-ui` reset rules itself, so a kit rule cannot live only in the site;
//   - the built file inlines every relative @import, keeps the package import first, ends with the kit-only
//     block-text reset, and carries every line of the source in order;
//   - every `var(--x)` a kit file reads resolves for an app that imports it: defined in the built file, a
//     palette role SKILL.md tells the app to set, set by a kit file itself, or a package's own variable.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, test, before } = require('node:test');

const ROOT = path.resolve(__dirname, '../../..');
const KIT = path.join(ROOT, 'docs/src/components/ui');
const read = (p) => fs.readFileSync(p, 'utf8');
const TAILWIND = read(path.join(ROOT, 'docs/src/styles/tailwind.css'));

/** Variables a kit file reads that belong to a package, not to the app or the kit. Exact: a stale entry fails. */
const PACKAGE_VARS = {
	'--offset': 'sonner: a toast\'s place in its stack',
	'--lift': 'sonner: how far a toast rises as the stack grows',
	'--tw-leading': 'tailwind: the line height a `leading-*` class gives an element, unset without one',
};

/** The site's own `.lx-ui` rules in tailwind.css, beside the kit's reset. Exact. */
const SITE_LX_UI = ['.lx-ui [data-settings-body]', '.lx-ui .cm-md-'];

/** CSS with its comments removed, so a token named in prose does not count as declared. */
const code = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

let assembleTokens;
let built;
before(async () => {
	({ assembleTokens } = await import(path.join(ROOT, 'tools/build-ui-kit.mjs')));
	built = assembleTokens();
});

describe('the site runs the kit\'s stylesheet', () => {
	test('tailwind.css imports components/ui/tokens.css', () => {
		assert.match(TAILWIND, /^@import '\.\.\/components\/ui\/tokens\.css';$/m);
	});

	test('tailwind.css declares none of the kit\'s tokens, theme blocks or reset rules', () => {
		const css = code(TAILWIND);
		const kitTokens = [...css.matchAll(/(?:^|[{;])\s*(--(?:ctl|z|color|spacing|ease|dur|radius|text|font|kb|vvh|vv-top|toast-reach|lx-ui)[\w-]*)\s*:/gm)].map((m) => m[1]);
		assert.deepEqual(kitTokens, [], 'a kit token is declared in styles/tailwind.css: move it to components/ui/tokens.css');
		assert.doesNotMatch(css, /@theme|@custom-variant/, 'a theme block belongs in components/ui/tokens.css');
		const lxUi = [...css.matchAll(/(?:^|[{},])\s*(\.lx-ui[^,{]*)/gm)].map((m) => m[1].trim()).filter((sel) => !SITE_LX_UI.some((site) => sel.startsWith(site)));
		assert.deepEqual(lxUi, [], 'an .lx-ui rule in styles/tailwind.css is not one of the site\'s own: move it to components/ui/tokens.css');
	});

	test('the site does not load the kit-only block-text reset', () => {
		assert.doesNotMatch(TAILWIND, /block-text\.css['"]/);
		assert.doesNotMatch(read(path.join(KIT, 'tokens.css')), /^@import .*block-text/m);
	});
});

describe('the built tokens.css', () => {
	test('keeps no relative @import, and puts the package import first', () => {
		assert.doesNotMatch(built, /^@import\s+['"]\./m);
		const firstRule = built.split('\n').find((l) => l.trim() && !/^\s*(\/\*|\*)/.test(l));
		assert.equal(firstRule, "@import 'tw-animate-css';");
	});

	test('inlines the control layer and ends with the block-text reset', () => {
		const controls = read(path.join(ROOT, 'lib/ui/controls.tokens.css')).trimEnd();
		assert.ok(built.includes(controls), 'lib/ui/controls.tokens.css is not inlined whole');
		assert.ok(built.trimEnd().endsWith(read(path.join(KIT, 'block-text.css')).trimEnd()), 'block-text.css is not the last part');
	});

	test('carries every line of the source, in order', () => {
		const lines = built.split('\n');
		let at = 0;
		for (const line of read(path.join(KIT, 'tokens.css')).split('\n')) {
			if (/^@import\s/.test(line)) continue;
			const found = lines.indexOf(line, at);
			assert.notEqual(found, -1, `source line missing or out of order: ${line}`);
			at = found + 1;
		}
	});

	test('a source edit reaches the built file (a planted token appears; a dropped part fails the checks above)', () => {
		const planted = assembleTokens((file) => (file.endsWith(`${path.sep}tokens.css`) && file.startsWith(KIT) ? `${read(file)}\n:root { --planted-check: 1px; }\n` : read(file)));
		assert.match(planted, /--planted-check: 1px/);
		const dropped = assembleTokens((file) => (file.endsWith('block-text.css') ? '' : read(file)));
		assert.ok(!dropped.trimEnd().endsWith(read(path.join(KIT, 'block-text.css')).trimEnd()));
	});
});

describe('the bridge carries the colors an app reaches for', () => {
	// ui-kit inbox round 1, fix 3: with no bridged color for strong text or the pale wash, a fresh agent wrote
	// `text-[var(--text-heading)]` eight times. Warning joins in destructive's two tiers.
	const WANT = {
		'--color-heading': 'var(--text-heading)',
		'--color-accent-soft': 'var(--accent-soft)',
		'--color-warning': 'var(--warn)',
		'--color-warning-mark': 'var(--warn-mark)',
		'--color-warning-foreground': 'var(--on-warn-mark)',
	};
	test('each maps to its palette role', () => {
		const block = /@theme\s+inline\s*\{([\s\S]*?)\n\}/.exec(code(read(path.join(KIT, 'tokens.css'))))[1];
		const declared = new Map([...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
		for (const [name, value] of Object.entries(WANT)) assert.equal(declared.get(name), value, `${name} should be ${value}`);
	});
});

describe('every variable a kit file reads resolves for an app', () => {
	const files = fs.readdirSync(KIT).filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\./.test(f));
	const source = Object.fromEntries(files.map((f) => [f, read(path.join(KIT, f))]));
	const reads = new Map();
	for (const [f, text] of Object.entries(source)) for (const m of code(text).matchAll(/var\((--[\w-]+)/g)) if (!reads.has(m[1])) reads.set(m[1], f);
	const setByKit = new Set(Object.values(source).flatMap((t) => [...t.matchAll(/(?:\[|['"])(--[\w-]+)(?::|['"]\s*:)/g)].map((m) => m[1])));
	const skill = read(path.join(KIT, 'SKILL.md'));
	const themeSection = skill.slice(skill.indexOf('## Theme it'), skill.indexOf('## Pick the component'));
	const roles = new Set([...themeSection.matchAll(/^\|([^|]+)\|/gm)].flatMap((m) => [...m[1].matchAll(/`(--[\w-]+)`/g)].map((r) => r[1])));
	for (const n of [1, 2, 3, 4, 5]) roles.add(`--cat-${n}`); // "Charts that use the chart-* colors also read --cat-1 to --cat-5."

	test('defined in tokens.css, a SKILL.md role, set by the kit, Radix\'s, or an exact package variable', () => {
		const defined = new Set([...code(built).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
		const unresolved = [...reads].filter(([v]) => !defined.has(v) && !roles.has(v) && !setByKit.has(v) && !v.startsWith('--radix-') && !(v in PACKAGE_VARS));
		assert.deepEqual(unresolved, [], 'a kit file reads a variable an app has no way to set: define it in tokens.css or name the role in SKILL.md');
	});

	test('the package list is exact', () => {
		for (const v of Object.keys(PACKAGE_VARS)) assert.ok(reads.has(v), `${v} is no longer read by a kit file: drop it from PACKAGE_VARS`);
	});
});
