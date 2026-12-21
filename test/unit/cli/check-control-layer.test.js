/**
 * Unit: the shared control layer's drift gate (tools/check-control-layer.js) and its generator
 * (tools/build-controls.js). lib/ui/README.md is the contract.
 *
 * Each surface has a failing arm (a planted copy of an owned value is caught) and a passing arm on
 * the live tree, so the gate can neither pass vacuously nor stand red on main.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ccl = require('../../../tools/check-control-layer.js');
const gen = require('../../../tools/build-controls.js');

const ROOT = path.resolve(__dirname, '../../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PLAYER = read('lib/export/player-core.mjs');

describe('the live tree passes', () => {
	test('layer, player, Studio components and the Tailwind bridge', () => {
		assert.deepEqual(ccl.layerProblems({ tokensCss: read('lib/ui/controls.tokens.css'), rulesCss: read('lib/ui/controls.css') }), []);
		assert.deepEqual(ccl.playerProblems(PLAYER), []);
		for (const n of ['button', 'dropdown-menu', 'toolbar']) assert.deepEqual(ccl.studioProblems(n, read(`docs/src/components/ui/${n}.tsx`)), [], n);
		assert.deepEqual(ccl.tailwindProblems(read('docs/src/components/ui/tokens.css')), []);
		assert.deepEqual(ccl.siteFocusProblems(read('docs/src/styles/native-widgets.css')), []);
	});
	test('the generated module is fresh', () => {
		assert.equal(read('lib/ui/controls.generated.mjs'), gen.generate(), 'run `node tools/build-controls.js`');
	});
});

describe('failing arms', () => {
	test('the layer: a hex token, a raw color in a rule, a rule reading the palette directly', () => {
		const p = ccl.layerProblems({
			tokensCss: ':root{--ctl-fill:#4338ca;--ctl-shadow-xs:0 1px 2px rgb(0 0 0 / .05)}',
			rulesCss: '.lx-ctl{color:rgb(1 2 3);background:var(--accent)}',
		});
		assert.equal(p.length, 3, p.join('\n'));
		assert.match(p[0], /--ctl-fill is a hex color/);
		assert.match(p[1], /writes a raw color/);
		assert.match(p[2], /reads --accent directly/);
	});

	test('the player: a radius, a hex fallback, a font stack or a font size on a control', () => {
		const planted = [
			['#lp-bar button{border-radius:8px}', /border-radius: 8px/],
			['#lp-full{border-color:var(--border,#ccc)}', /border-color/],
			["#lp-bar{font-family:'Outfit',system-ui}", /font-family/],
			['#lp-bar .lp-seg button{font-size:13px}', /font-size: 13px/],
			['html:not(.lp-js):has(#x:focus-visible) [for=lp-nj-flip]{outline:2px solid var(--accent)}', /outline: 2px/],
			// The holes an independent check found (2026-12-14): the layer's own class, a nav row's bare button, a tag
			// before an id, a data hook, a border shorthand, a % radius, named colors, a keyword weight, a palette var.
			['.lx-ctl{border-radius:6px}', /border-radius: 6px/],
			['.lx-ctl[data-variant=ghost]:hover{background:#eeeeee}', /background: #eeeeee/],
			['#lp-nav button{background:#ff0000}', /background: #ff0000/],
			['button#lp-prev{color:red}', /color: red/],
			['[data-lp-btn=present]{background:#123456}', /background: #123456/],
			['#lp-mode{border:1px solid #cccccc}', /border: 1px solid #cccccc/],
			['#lp-prev{border-radius:50%}', /border-radius: 50%/],
			['#lp-full{background:white}', /background: white/],
			['#lp-full{font-weight:bold}', /font-weight: bold/],
			['#lp-prev{background:var(--bg-alt)}', /background: var\(--bg-alt\)/],
		];
		for (const [rule, why] of planted) {
			const src = PLAYER.replace(':root{color-scheme:light dark}', `:root{color-scheme:light dark}\n${rule}`);
			const p = ccl.playerProblems(src);
			assert.equal(p.length, 1, `${rule}\n${p.join('\n')}`);
			assert.match(p[0], why);
		}
	});

	test('the player: layout, interpolated layer values, palette vars and non-controls stay legal', () => {
		const legal = [
			'#lp-bar .lp-seg button{height:auto;padding:10px;gap:0}',
			// An interpolation as it sits in the player's template source (a plain string here, not a template).
			'[for=lp-nj-present]{background:' + '${' + "CONTROL_VALUES['--ctl-fill']}}",
			"#lp-bar{background:" + '${' + "CONTROL_VALUES['--ctl-bar-glass']}}",
			'#lp-bar{background:transparent;color:inherit}',
			'#lp-bar .lp-brand{font-size:14px}',
			'#lp-prev svg{width:20px;height:20px}',
		];
		for (const rule of legal) {
			const src = PLAYER.replace(':root{color-scheme:light dark}', `:root{color-scheme:light dark}\n${rule}`);
			assert.deepEqual(ccl.playerProblems(src), [], rule);
		}
	});

	test('the player: a bar or nav button without the layer hook', () => {
		const src = PLAYER.replace('<button id="lp-full" class="lx-ctl" ', '<button id="lp-full" ');
		const p = ccl.playerProblems(src);
		assert.equal(p.length, 1, p.join('\n'));
		assert.match(p[0], /lp-full.*carries no class="lx-ctl"/);
	});

	test('a Studio component: an arbitrary literal, a Tailwind scale for an owned value, a hex', () => {
		const p = ccl.studioProblems('x.tsx', 'const c = "rounded-[6px] focus-visible:ring-[3px] shadow-md disabled:opacity-50 text-[#333]"');
		assert.equal(p.length, 6, p.join('\n'));
		// An opacity mix of a layer role; spacing steps pass, since Tailwind's spacing unit is the layer's.
		const scale = ccl.studioProblems('x.tsx', 'const c = "h-9 px-4 size-9 gap-2 hover:bg-primary/90 dark:bg-input/30 ring-ring/50"');
		assert.equal(scale.length, 3, scale.join('\n'));
		assert.ok(p.some((m) => /rounded-\[6px\]/.test(m)));
		assert.ok(p.some((m) => /ring-\[3px\]/.test(m)));
		assert.ok(p.some((m) => /`shadow-md`/.test(m)));
		assert.ok(p.some((m) => /`opacity-50`/.test(m)));
		assert.ok(p.some((m) => /hex color/.test(m)));
	});

	test('a Studio component: comments are prose, not classes (no false red on an issue number or a note)', () => {
		assert.deepEqual(ccl.studioProblems('x.tsx', '// see #4109 for why; this was shadow-md before\n/* h-9 once */\nconst c = "h-(--ctl-h)"'), []);
	});

	test('the Tailwind bridge: a literal radius, an unmapped key, a missing import', () => {
		const live = read('docs/src/components/ui/tokens.css');
		assert.match(ccl.tailwindProblems(live.replace('--radius: var(--ctl-radius);', '--radius: 0.5rem;')).join('\n'), /--radius: 0\.5rem; the control layer owns it/);
		assert.match(ccl.tailwindProblems(live.replace(/\t--text-sm: var\(--ctl-font-size\);\n/, '')).join('\n'), /--text-sm is not mapped/);
		assert.match(ccl.tailwindProblems(live.replace(/@import '[./]*lib\/ui\/controls\.tokens\.css';/, '')).join('\n'), /does not import/);
	});
});

describe('the site focus outline (native-widgets.css)', () => {
	test('failing arm: a literal outline width, and a missing rule', () => {
		const live = read('docs/src/styles/native-widgets.css');
		assert.match(ccl.siteFocusProblems(live.replace('outline: var(--ctl-focus-width) solid var(--ctl-ring-edge);', 'outline: 2px solid var(--accent);')).join('\n'), /sets outline: 2px solid var\(--accent\)/);
		assert.match(ccl.siteFocusProblems('a{color:red}').join('\n'), /rule is gone/);
	});
});

describe('the Radix attribute table (lib/ui/README.md)', () => {
	const files = Object.fromEntries(
		fs.readdirSync(path.join(ROOT, 'docs/src/components/ui')).filter((f) => f.endsWith('.tsx') && !f.includes('.test.')).map((f) => [f, read(`docs/src/components/ui/${f}`)]),
	);
	const readme = read('lib/ui/README.md');
	test('lists exactly what each Radix component keys on', () => {
		assert.deepEqual(ccl.radixDocProblems(readme, files), []);
	});
	test('failing arm: a newly keyed attribute, and a listed one no longer used', () => {
		const p = ccl.radixDocProblems(readme, { ...files, 'tabs.tsx': `${files['tabs.tsx']} "data-[state=inactive]:opacity-60"`, 'toggle-group.tsx': files['toggle-group.tsx'].replace(/data-\[state=on\]/g, '') });
		assert.equal(p.length, 2, p.join('\n'));
		assert.match(p[0], /tabs\.tsx keys on data-\[state=inactive\]/);
		assert.match(p[1], /toggle-group\.tsx's row lists data-\[state=on\], which it no longer uses/);
	});
});

describe('the generator', () => {
	test('inlines every --ctl- token for the player, recursively, and folds a step of the spacing unit', () => {
		const tokens = gen.readTokens(':root{--ctl-space:0.25rem;--ctl-h:calc(var(--ctl-space) * 9);--ctl-a:var(--accent);--ctl-b:color-mix(in oklab, var(--ctl-a) 50%, transparent)}');
		assert.equal(gen.inline('var(--ctl-h)', tokens), '2.25rem');
		assert.equal(gen.inline('var(--ctl-b)', tokens), 'color-mix(in oklab, var(--accent) 50%, transparent)');
		const chunks = gen.readChunks('/* @chunk button */\n.lx-ctl { height: var(--ctl-h); color: var(--ctl-b); }\n/* @chunk bar */\n.lx-ctl-bar { gap: var(--ctl-space); }', tokens);
		assert.equal(chunks.button, '.lx-ctl{height:2.25rem;color:color-mix(in oklab, var(--accent) 50%, transparent)}');
		assert.equal(chunks.bar, '.lx-ctl-bar{gap:0.25rem}');
	});
	test('failing arm: an unknown token and a cycle are refused, not shipped as an invalid custom property', () => {
		assert.throws(() => gen.inline('var(--ctl-nope)', {}), /unknown token --ctl-nope/);
		assert.throws(() => gen.inline('var(--ctl-a)', { '--ctl-a': 'var(--ctl-b)', '--ctl-b': 'var(--ctl-a)' }), /token cycle/);
	});
	test('the player copy names no --ctl- custom property (the older in-app WebKit rule)', async () => {
		const { CONTROL_CSS } = await import('../../../lib/ui/controls.generated.mjs');
		for (const [name, css] of Object.entries(CONTROL_CSS)) assert.doesNotMatch(css, /--ctl-/, name);
	});
});
