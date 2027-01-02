/**
 * Unit: the ui kit's manifests hold to their source.
 *
 * docs/src/components/ui is the source of the Laticent/kits `ui/` kit (ui-kit plan, #4365). Every kit
 * file has a `<name>.manifest.json`. Its prose is written by hand. Its exports, imports, CSS variables
 * and bridge colors are read from the code by tools/ui-kit-facts.mjs, and this test fails when a
 * manifest says something the code does not. It also pins which files are in the kit, and holds the
 * kit to importing only itself, `@/lib/utils` and npm. Each manifest's shape (ui.manifest.schema.json) is
 * checked by the manifest-family registry, tools/manifest-schemas.js, with every other family.
 */

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const UI = path.join(ROOT, 'docs/src/components/ui');

/** The kit: 38 components and 14 helpers. Adding a file here means writing its manifest. */
const KIT = [
	'app-menu', 'badge', 'breadcrumb', 'button', 'card', 'checkbox', 'collapsible', 'command', 'container', 'dialog', 'dropdown-menu',
	'fire-once-button', 'grid', 'help-tip', 'input', 'kbd', 'label', 'persistent-surface', 'pill-tabs', 'popover', 'radio-group', 'resizable',
	'scroll-area', 'select', 'separator', 'settings-window', 'sheet', 'slider', 'sonner', 'stack', 'switch', 'table', 'tabs',
	'textarea', 'title-runs', 'toggle-group', 'toolbar', 'tooltip',
	// helpers
	'focus-return', 'keep-mounted', 'keyboard-inset', 'screen-edge', 'swipe-dismiss', 'swipe-dismiss-hook', 'tap-away', 'tap-wobble', 'toast-reach', 'touch-overlay', 'touch-overlay-phone', 'use-isomorphic-layout-effect', 'use-phone', 'use-shortcut',
];

/** App-only: Studio chrome, or tied to app code. They stay out of the kit and carry no manifest. */
const APP_ONLY = [
	'panel', 'panel-actions', 'quick-scroll',
	'resizable-split-panel', 'settings-view', 'split-storage', 'use-resizable-split',
];

/**
 * Kit files that import app-only files or app code under @/lib. None: the kit stands alone (ui-kit slice 4 closed
 * the last three: persistent-surface, focus-return and keep-mounted joined the kit, and sonner's phone query moved
 * to ui/toast-reach.ts). Kept as an exact, empty list so a new entry is a visible, reviewed change.
 */
const EXCEPTIONS = {};

let facts;
let bridge;
const sourceOf = (name) => {
	for (const ext of ['.tsx', '.ts']) {
		const p = path.join(UI, name + ext);
		if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
	}
	throw new Error(`no source for ${name}`);
};
const manifestOf = (name) => JSON.parse(fs.readFileSync(path.join(UI, `${name}.manifest.json`), 'utf8'));

before(async () => {
	const mod = await import(path.join(ROOT, 'tools/ui-kit-facts.mjs'));
	facts = mod.factsOf;
	bridge = mod.bridgeColors(fs.readFileSync(path.join(ROOT, 'docs/src/components/ui/tokens.css'), 'utf8'));
});

describe('ui kit: membership', () => {
	test('every ui file is either in the kit or app-only, never both, never neither', () => {
		const files = fs
			.readdirSync(UI)
			.filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
			.map((f) => f.replace(/\.tsx?$/, ''))
			.sort();
		assert.deepEqual(files, [...KIT, ...APP_ONLY].sort(), 'a ui file is unclassified, or a listed one is gone: add it to KIT (with a manifest) or APP_ONLY');
		assert.deepEqual(KIT.filter((n) => APP_ONLY.includes(n)), []);
	});

	test('the manifests are exactly the kit', () => {
		const manifests = fs
			.readdirSync(UI)
			.filter((f) => f.endsWith('.manifest.json'))
			.map((f) => f.replace(/\.manifest\.json$/, ''))
			.sort();
		assert.deepEqual(manifests, [...KIT].sort(), 'a kit file has no manifest, or an app-only file has one');
	});
});

describe('ui kit: each manifest', () => {
	for (const name of KIT) {
		test(`${name}: its code-read fields match the source`, () => {
			const m = manifestOf(name);
			assert.equal(m.name, name);
			const f = facts(sourceOf(name), bridge);
			assert.deepEqual(m.exports, f.exports, `${name}: exports`);
			assert.deepEqual(m.dependencies.npm, f.npm, `${name}: npm imports`);
			assert.deepEqual(m.dependencies.ui, f.ui, `${name}: sibling imports`);
			assert.deepEqual(m.cssVars, f.cssVars, `${name}: CSS variables`);
			assert.deepEqual(m.themeColors, f.themeColors, `${name}: bridge colors`);
			for (const r of m.related ?? []) assert.ok(KIT.includes(r.name), `${name}: related "${r.name}" is not a kit file`);
		});
	}
});

/**
 * Margin utilities the kit still uses. Spacing is `gap` and padding, never a margin (owner, 2026-12-12: "we banned
 * margins"; components/studio/settings-no-margin.test.ts): a margin collapses or vanishes under a reset the host
 * page owns. ui-kit slice 4 replaced the last ones it inherited (shadcn's menu separators, flex `*-auto` pushes, the
 * sheet footer's push). Kept as an exact, empty list: a new margin fails.
 * `m-0` is allowed anywhere: it removes a margin.
 */
const KIT_MARGINS = {};
const MARGIN_CLASS = /(?<=^|[\s"'`:!])-?(?:m[trblxyse]?|space-[xy])-(?!0(?![\w./[]))[\w./[\]()%-]+/g;

describe('ui kit: no margins', () => {
	test('kit files space with gap and padding; the margins left are exactly KIT_MARGINS', () => {
		const found = {};
		for (const name of KIT) {
			const uses = [...new Set(sourceOf(name).match(MARGIN_CLASS) ?? [])].sort();
			if (uses.length) found[name] = uses;
		}
		assert.deepEqual(found, KIT_MARGINS, 'a kit file gained a margin class: space with gap or padding');
	});
});

describe('ui kit: self-contained', () => {
	test('kit files import only kit siblings, @/lib/utils and npm; the exceptions are exact', () => {
		const outside = {};
		for (const name of KIT) {
			const f = facts(sourceOf(name), bridge);
			const app = [...f.ui.filter((u) => !KIT.includes(u)), ...f.lib.filter((l) => l !== 'utils').map((l) => `@/lib/${l}`)];
			if (app.length) outside[name] = app;
		}
		assert.deepEqual(outside, EXCEPTIONS, 'the kit files that import app-only files changed: fix the import, or (S3 only) update EXCEPTIONS');
	});
});

test('a sibling loaded on demand counts as a dependency (dynamic and type-only import)', async () => {
	// The inbox motion test (2026-12-23) copied files by `dependencies.ui` and failed tsc: two manifests left out the
	// file their part loads with import().
	const { factsOf } = await import(path.join(ROOT, 'tools/ui-kit-facts.mjs'));
	const f = factsOf("type W = typeof import('./b');\nexport function go() { void import('./a').then(() => {}); }\n", new Map());
	assert.deepEqual(f.ui, ['a', 'b']);
});
