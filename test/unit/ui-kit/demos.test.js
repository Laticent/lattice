// The ui kit site's live demos (tools/build-ui-kit-demos.mjs, tools/build-ui-kit.mjs; owner 2026-12-23: "Live demos on
// each page"; then "smooth navigation between components and showcasing different variations of components"). Runs on the code alone: the page markup comes from sitePlan with stand-in code, never from a built dist/.
//
//   - every component (kind "component") has a demo, and every demo is of a component the kit ships;
//   - a demo imports kit parts only through `@/components/ui/…`, the path an app copying the kit uses;
//   - a component page with a demo loads that demo's script and stylesheet and no other demo's;
//   - each value a manifest lists for a `variant`, `size`, `side` and so on, and each disabled, invalid or mixed state, is
//     shown by some example on that component's page;
//   - every page carries the whole list of parts once, and previous and next walk it in order;
//   - every UI component has a lesson, a live tile on the home page, and a numbered picture of its pieces where it has any;
//   - every palette has every role, and the page's own colors come from them;
//   - the site's own rules sit in a layer below Tailwind's, so a page's element styles never reach a demo.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { describe, test, before } = require('node:test');

const ROOT = path.resolve(__dirname, '../../..');
const KIT = path.join(ROOT, 'docs/src/components/ui');

let build;
let demos;
let names;
before(async () => {
	build = await import(path.join(ROOT, 'tools/build-ui-kit.mjs'));
	demos = await import(path.join(ROOT, 'tools/build-ui-kit-demos.mjs'));
	names = build.kitNames();
});

/** Stand-in code for every example, so the pages come out whole without a bundler. */
const stand = () => new Map(demos.demoNames().flatMap((n) => demos.demoKeys(n)).map((k) => [k, `<code class="shiki">code of ${k}</code>`]));
let palettes;
const PALETTES = () => (palettes ??= build.kitPalettes());

const kindOf = (n) => JSON.parse(fs.readFileSync(path.join(KIT, `${n}.manifest.json`), 'utf8')).kind;

describe('the live demos', () => {
	test('cover every component and nothing else', () => {
		const components = names.filter((n) => kindOf(n) === 'component');
		assert.deepEqual(demos.demoNames(), components);
	});

	test('import kit parts only as @/components/ui/<part>, and only parts the kit ships', () => {
		for (const n of demos.demoNames().flatMap((x) => demos.demoKeys(x))) {
			const code = demos.demoCode(n);
			assert.match(code, /^export default function \w+Demo\(/m, `${n}: a demo is one default-exported component`);
			for (const [, spec] of code.matchAll(/from\s+"([^"]+)"/g)) {
				if (spec.startsWith('.')) assert.fail(`${n}: relative import ${spec}; a reader copies this code`);
				const part = spec.match(/^@\/components\/ui\/(.+)$/);
				if (spec.startsWith('@/')) assert.ok(part && names.includes(part[1]), `${n}: imports ${spec}, which the kit does not ship`);
			}
		}
	});

	test('a page loads one bundle, its own, and stages every example with its code', () => {
		const site = build.sitePlan(names, stand(), PALETTES());
		for (const [file, html] of Object.entries(site).filter(([f]) => f.endsWith('.html'))) {
			const part = file.match(/^components\/([^.]+)/)?.[1];
			const own = part && demos.demoNames().includes(part) ? part : { 'index.html': 'home', 'app.html': 'app' }[file] ?? 'shell';
			const load = (attr, ext) => [...html.matchAll(new RegExp(`${attr}="(?:\\.\\.?/)+demos/([^"]+)\\.${ext}"`, 'g'))].map((m) => m[1]);
			assert.deepEqual([load('src', 'js'), load('href', 'css')], [[own], [own]], `${file}: loads one bundle, its own`);
			assert.match(html, /<script>\(function\(\)\{var m,p,/, `${file}: the mode and the palette are set before first paint`);
			if (file.endsWith('.picture.html')) continue;
			assert.match(html, /data-site-mode aria-label="Dark mode" aria-pressed="false" hidden>/, `${file}: no light/dark switch, hidden until the script runs`);
			assert.match(html, /class="lx-ui theme-menu" data-theme-menu/, `${file}: no theme menu`);
			if (own !== part) continue;
			const stages = [...html.matchAll(/data-demo-stage="([^"]+)"/g)].map((m) => m[1]).filter((k) => !/^(which|pairs):/.test(k));
			const keys = demos.demoKeys(part);
			assert.deepEqual(stages, keys, `${part}: one stage per example, in examples.json's order`);
			for (const [tag] of html.matchAll(/<\w+[^>]*data-(?:demo-stage|play-stage|play-controls)[^>]*>/g)) assert.match(tag, /class="lx-ui[ "]/, `${part}: a live part outside lx-ui (SKILL.md step 4)`);
			assert.equal(html.includes('data-play-stage'), Boolean(demos.extrasOf(part).play), `${part}: a playground page has a playground stage`);
			for (const k of keys) assert.ok(html.includes(`>code of ${k}<`), `${part}: no code for ${k}`);
		}
	});

	test('without bundles every page still reads: no stage and no script tag for one', () => {
		for (const [file, html] of Object.entries(build.sitePlan(names, new Map(), PALETTES())).filter(([f]) => f.endsWith('.html'))) {
			assert.doesNotMatch(html, /src="[^"]*demos\//, file);
			assert.doesNotMatch(html, /data-demo-stage/, `${file}: a stage with nothing to fill it`);
			assert.doesNotMatch(html, /<iframe/, `${file}: a picture with nothing to draw it`);
		}
	});

	test("the site's own rules sit under Tailwind's layers, its drawings above them, and nothing in them is a typed color", () => {
		const css = build.sitePlan(names, new Map(), PALETTES())['style.css'];
		assert.match(css, /^@layer site,theme,base,components,utilities,site-parts;/);
		assert.match(css, /\n@layer site\{\n/);
		for (const f of ['site.css', 'parts.css']) assert.doesNotMatch(fs.readFileSync(path.join(demos.DEMO_SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,8}\b(?=[;\s,)])/i, `${f}: a color that no palette can change`);
	});

	test('every palette has every role SKILL.md asks for, in light and in dark', () => {
		assert.ok(PALETTES().length >= 18, `read ${PALETTES().length} palettes`);
		const listed = build.themeRoles().flatMap((r) => r.roles);
		assert.ok(listed.length >= 15, `read ${listed.length} roles from SKILL.md`);
		const css = build.sitePlan(names, new Map(), PALETTES())['style.css'];
		const fallback = css.slice(0, css.indexOf('@layer site{'));
		for (const r of listed) assert.ok(fallback.includes(`${r}:`), `the site's theme lacks ${r}`);
		for (const p of PALETTES()) for (const mode of ['light', 'dark']) for (const r of build.PALETTE_ROLES) assert.match(String(p[mode][r]), /^(#|rgb|oklch|hsl|color)/, `${p.name} ${mode}: ${r}`);
	});
});

/** `"sm" | "lg"` in a manifest prop's type → ['sm', 'lg']. */
const literals = (type) => [...type.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
/** A state a manifest lists → how an example's code shows it. */
const STATES = [
	[/\bdisabled\b/, /\sdisabled(?=[\s=>/])/],
	[/aria-invalid/, /aria-invalid/],
	[/indeterminate/, /"indeterminate"/],
	[/^loading\b/, /\bloading:/],
	[/^(success|error|info|warning)$/, null],
	[/selected/, /"selected"/],
];
/** The four sides, for a `side` prop whose manifest names Radix's placement instead of listing them. */
const SIDES = ['top', 'right', 'bottom', 'left'];
/** Each value a manifest prop lists that `code` never sets. */
function unshownValues(p, code) {
	if (p.name === 'as' || /^on[A-Z]/.test(p.name)) return []; // the element it renders, and a callback: nothing a reader can see
	const name = p.name.split(' ')[0];
	// Written out (`size="sm"`, `size: "sm"`), or mapped from a list named for the prop (`SIZES = [… "sm" …]`).
	const lists = [...code.matchAll(new RegExp(`const ${name.toUpperCase()}S?\\b[^=]*= \\[([^\\]]*)\\]`, 'g'))].map((m) => m[1]).join(',');
	const shown = (v) => new RegExp(`\\b${name}(=|: )"${v.replace('.', '\\.')}"`).test(code) || lists.includes(`"${v}"`);
	const values = name === 'side' && /^Radix placement/.test(p.type) ? SIDES : literals(p.type);
	return values.filter((v) => v !== p.default && !shown(v)).map((v) => `${p.name}="${v}"`);
}
/** What a component's manifest lists that none of its page's `code` shows. */
function unshown(manifest, code) {
	const out = (manifest.props ?? []).flatMap((p) => unshownValues(p, code));
	for (const s of manifest.states ?? []) {
		const rule = STATES.find(([listed]) => listed.test(s.replace(/\(.*?\)/g, ''))); // "spent (disabled)" is about spent
		if (rule && !(rule[1] ?? new RegExp(`toast\\.${s}\\(`)).test(code)) out.push(`state "${s}"`);
	}
	return out;
}

describe('the variations', () => {
	const pageCode = (n) => demos.demoKeys(n).map((k) => demos.demoCode(k)).join('\n');
	const manifest = (n) => JSON.parse(fs.readFileSync(path.join(KIT, `${n}.manifest.json`), 'utf8'));

	test('are each in examples.json with a title and a note, and every example file is listed', () => {
		const files = fs.readdirSync(demos.DEMO_SRC).filter((f) => f.endsWith('.demo.tsx')).map((f) => f.slice(0, -'.demo.tsx'.length));
		assert.deepEqual(files.sort(), demos.demoNames().flatMap((n) => demos.demoKeys(n)).sort());
		const listed = Object.keys(JSON.parse(fs.readFileSync(path.join(demos.DEMO_SRC, 'examples.json'), 'utf8')));
		assert.deepEqual(listed.sort(), demos.demoNames(), 'every component shows at least one variation');
		for (const n of listed) for (const e of demos.examplesOf(n)) assert.ok(/^[a-z][a-z0-9-]*$/.test(e.id) && e.title && e.note, `${n}: ${JSON.stringify(e)}`);
	});

	test('show every kind, size, side and state a manifest lists', () => {
		const missing = demos.demoNames().flatMap((n) => unshown(manifest(n), pageCode(n)).map((m) => `${n}: ${m}`));
		assert.deepEqual(missing, []);
	});

	test('a removed example is caught', () => {
		const without = demos.demoKeys('button').filter((k) => k !== 'button.sizes').map((k) => demos.demoCode(k)).join('\n');
		assert.deepEqual(unshown(manifest('button'), without), ['size="xs"', 'size="lg"']);
		const align = demos.demoKeys('stack').map((k) => demos.demoCode(k)).join('\n').replace(/JUSTIFY: StackJustify\[\] = .*/, 'JUSTIFY: StackJustify[] = []');
		assert.deepEqual(unshown(manifest('stack'), align), ['justify="center"', 'justify="end"'], 'a value counts only for its own prop');
		const placed = demos.demoKeys('popover').filter((k) => k !== 'popover.place').map((k) => demos.demoCode(k)).join('\n');
		assert.equal(unshown(manifest('popover'), placed).length, 4, 'a side the manifest gives as Radix placement still needs its example');
		assert.deepEqual(unshown({ states: ['disabled', 'success'] }, '<Button />'), ['state "disabled"', 'state "success"']);
	});

	test('share a page with its own ids, and no id is used twice', () => {
		const site = build.sitePlan(names, stand(), PALETTES());
		for (const [file, html] of Object.entries(site).filter(([f]) => f.endsWith('.html'))) {
			const part = file.match(/^components\/([^.]+)\.html$/)?.[1];
			const live = demos.demoNames().includes(part) ? demos.demoKeys(part).map((k) => demos.demoCode(k)).join('\n') : '';
			const ids = [...html.matchAll(/\sid="([^"]+)"/g), ...live.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
			assert.deepEqual([...new Set(ids.filter((x, i) => ids.indexOf(x) !== i && !live.includes(`id="${x}"`)))], [], file);
			for (const x of new Set([...live.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))) assert.ok(!html.includes(` id="${x}"`), `${file}: a demo and the page both use the id ${x}`);
		}
	});

	test('share a page, so no two of its files use the same id', () => {
		for (const n of demos.demoNames()) {
			const ids = demos.demoKeys(n).flatMap((k) => [...new Set([...demos.demoCode(k).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]);
			assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), [], n);
		}
	});
});

describe('the navigation', () => {
	test('puts every part in one group, and refuses a part in none, in two, or not in the kit', () => {
		const order = build.grouped(names).flatMap((g) => g.parts);
		assert.deepEqual([...order].sort(), [...names].sort());
		const first = build.GROUPS[0].parts[0];
		assert.throws(() => build.grouped(names.filter((n) => n !== first)), new RegExp(`${first} is not a kit component`));
		const saved = build.GROUPS[0].parts;
		try {
			build.GROUPS[0].parts = saved.slice(1);
			assert.throws(() => build.grouped(names), new RegExp(`${first} is in no group`));
			build.GROUPS[0].parts = [...saved, first];
			assert.throws(() => build.grouped(names), new RegExp(`${first} is in two groups`));
		} finally {
			build.GROUPS[0].parts = saved;
		}
	});

	test('lists every part on every page, marks the current one, and every internal link resolves', () => {
		const site = build.sitePlan(names);
		const order = build.grouped(names).flatMap((g) => g.parts);
		for (const [file, html] of Object.entries(site).filter(([f]) => f.endsWith('.html'))) {
			if (file.endsWith('.picture.html')) continue;
			const nav = html.slice(html.indexOf('<dialog class="full" data-menu'));
			assert.deepEqual([...nav.matchAll(/data-part="([^"]+)"/g)].map((m) => m[1]), order, file);
			const part = file.match(/^components\/(.+)\.html$/)?.[1];
			assert.deepEqual([...nav.matchAll(/data-part="([^"]+)"[^>]*aria-current="page"|aria-current="page"[^>]*data-part="([^"]+)"/g)].map((m) => m[1] ?? m[2]), part ? [part] : [], `${file}: marks the part it is on`);
			assert.match(html, /aria-current="page"/, `${file}: no mark for the page it is on`);
			for (const [, href] of html.matchAll(/ href="([^"#]*)(?:#[^"]*)?"/g)) {
				if (!href || href.startsWith('https:')) continue;
				const to = path.posix.join(path.posix.dirname(file), href);
				assert.ok(to in site || to in build.siteFiles(), `${file}: ${href} goes nowhere`);
			}
		}
	});

	test('previous and next walk every part once, in the order of the list', () => {
		const site = build.sitePlan(names);
		const order = build.grouped(names).flatMap((g) => g.parts);
		const link = (n, rel) => site[`components/${n}.html`].match(new RegExp(`rel="${rel}" href="\\./([^"]+)\\.html"`))?.[1];
		assert.equal(link(order[0], 'prev'), undefined);
		const walked = [];
		for (let n = order[0]; n; n = link(n, 'next')) {
			if (walked.length) assert.equal(link(n, 'prev'), walked.at(-1));
			walked.push(n);
			assert.ok(walked.length <= order.length, 'the walk loops');
		}
		assert.deepEqual(walked, order);
	});
});

describe('the lessons', () => {
	const read = (f) => fs.readFileSync(path.join(demos.DEMO_SRC, f), 'utf8');

	test('name every part once, in one plain line, and explain only what is there', () => {
		assert.deepEqual(Object.keys(build.LESSONS).sort(), [...names].sort());
		for (const [n, l] of Object.entries(build.LESSONS)) {
			assert.ok(l.name && l.line && l.line.length <= 60, `${n}: a name and a line of 60 letters at most`);
			for (const m of l.made ?? []) assert.ok(m.at && m.name && m.text, `${n}: ${JSON.stringify(m)}`);
			if (kindOf(n) !== 'component') assert.ok(!l.made && !l.app, `${n}: a helper draws nothing, so it has no picture and no place in the app`);
		}
	});

	test('a page lists every file and package its part pulls in, not only its own', () => {
		const all = build.needs('command');
		assert.ok(['dialog', 'button', 'persistent-surface'].every((f) => all.ui.includes(f)), all.ui.join());
		assert.deepEqual(['class-variance-authority', 'clsx', 'cmdk', 'radix-ui', 'tailwind-merge'].filter((p) => !all.npm.includes(p)), []);
		for (const n of names) {
			const got = build.needs(n);
			for (const f of [n, ...got.ui]) {
				const src = fs.readFileSync(build.sourceOf(f), 'utf8');
				for (const [, spec] of src.matchAll(/^(?:import|export)\b[^"']*?from\s+["']([^"']+)["']/gm)) {
					if (/^(react|react-dom)(\/|$)/.test(spec)) continue;
					if (spec === '@/lib/utils') assert.ok(got.utils, `${n}: does not say it needs lib/utils`);
					else if (spec.startsWith('@/components/ui/')) assert.ok([n, ...got.ui].includes(spec.slice('@/components/ui/'.length)), `${n}: does not list ${spec}`);
					else if (!spec.startsWith('.')) assert.ok(got.npm.includes(spec.split('/').slice(0, spec[0] === '@' ? 2 : 1).join('/')), `${n}: does not list ${spec}`);
				}
			}
		}
	});

	test('the home page shows every UI component live, and the six groups', () => {
		const keys = (name, file = 'wall.tsx') => {
			const from = read(file).slice(read(file).indexOf(`export const ${name}:`));
			return [...from.slice(0, from.indexOf('\n}')).matchAll(/^ {2}"?([a-z-]+)"?(?::|,)/gm)].map((m) => m[1]).sort();
		};
		const tiles = [keys('PRESS_FILL', 'wall.press-fill.tsx'), keys('MOVE_OPEN', 'wall.move-open.tsx'), keys('READ_ARRANGE', 'wall.read-arrange.tsx')].flat();
		assert.deepEqual(tiles.sort(), [...demos.demoNames()].sort());
		const groups = build.GROUPS.filter((g) => g.parts.some((n) => kindOf(n) === 'component')).map((g) => g.id).sort();
		assert.deepEqual(keys('CHIPS'), groups);
	});

	test('the app explains exactly the parts it is built from', () => {
		const parts = JSON.parse(read('app.tsx').match(/export const PARTS = (\[[^\]]*\])/)[1]);
		const told = Object.entries(build.LESSONS).filter(([, l]) => l.app).map(([n]) => n);
		assert.deepEqual([...parts].sort(), told.sort());
		for (const n of parts) assert.match(read('app.tsx'), new RegExp(`spot\\(\\s*"${n}"`), `${n} has no place in the app`);
	});
});

describe('the kits publish', () => {
	test('refuses a ui kit site that lacks a demo, and passes one that has them all', async () => {
		const { requireDemos } = await import(path.join(ROOT, 'tools/build-kit-repos.mjs'));
		const ui = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-kit-demos-'));
		try {
			fs.mkdirSync(path.join(ui, 'site/demos'), { recursive: true });
			const all = [...demos.demoNames(), ...demos.PAGE_ENTRIES];
			for (const n of all.slice(1)) for (const ext of ['js', 'css']) fs.writeFileSync(path.join(ui, 'site/demos', `${n}.${ext}`), '');
			assert.throws(() => requireDemos(ui), new RegExp(`no live demo for ${all[0]}:`));
			for (const ext of ['js', 'css']) fs.writeFileSync(path.join(ui, 'site/demos', `${all[0]}.${ext}`), '');
			assert.doesNotThrow(() => requireDemos(ui));
		} finally {
			fs.rmSync(ui, { recursive: true, force: true });
		}
	});
});
