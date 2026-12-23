// The ui kit site's live demos (tools/build-ui-kit-demos.mjs, tools/build-ui-kit.mjs; owner 2026-12-23: "Live demos on
// each page"; then "smooth navigation between components and showcasing different variations of components"). Runs on the code alone: the page markup comes from sitePlan with stand-in code, never from a built dist/.
//
//   - every component (kind "component") has a demo, and every demo is of a component the kit ships;
//   - a demo imports kit parts only through `@/components/ui/…`, the path an app copying the kit uses;
//   - a component page with a demo loads that demo's script and stylesheet and no other demo's;
//   - each value a manifest lists for a `variant`, `size`, `side` and so on, and each disabled, invalid or mixed state, is
//     shown by some example on that component's page;
//   - every page carries the whole list of parts once, and previous and next walk it in order;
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

	test('a page loads its own demo only, with the stage, the switch and the code', () => {
		const stand = new Map(demos.demoNames().flatMap((n) => demos.demoKeys(n)).map((n) => [n, `<code class="shiki" data-demo-code>${n}</code>`]));
		const site = build.sitePlan(names, stand);
		for (const n of names) {
			const html = site[`components/${n}.html`];
			const scripts = [...html.matchAll(/src="\.\.\/demos\/([^"]+)\.js"/g)].map((m) => m[1]);
			const sheets = [...html.matchAll(/href="\.\.\/demos\/([^"]+)\.css"/g)].map((m) => m[1]);
			if (stand.has(n)) {
				assert.deepEqual(scripts, [n], `${n}: loads another page's demo`);
				assert.deepEqual(sheets, [n], `${n}: loads another page's demo styles`);
				assert.match(html, /<div data-demo-stage="[^"]+" class="lx-ui /, `${n}: the stage carries lx-ui (SKILL.md step 4)`);
				const stages = [...html.matchAll(/data-demo-stage="([^"]+)"/g)].map((m) => m[1]);
				assert.deepEqual(stages, demos.demoKeys(n), `${n}: one stage per example, in examples.json's order`);
				for (const k of stages) assert.ok(html.includes(stand.get(k)), `${n}: no code for ${k}`);
			} else {
				assert.deepEqual([scripts, sheets], [[], []], `${n}: a page without a demo loads none`);
				assert.doesNotMatch(html, /data-demo-stage/, n);
			}
			assert.match(html, /data-site-mode aria-label="Dark mode" aria-pressed="false" hidden>/, `${n}: no light/dark switch, hidden until the script runs`);
			assert.match(html, /<script>\(function\(\)\{var m;try\{m=localStorage/, `${n}: the mode is set before first paint`);
		}
	});

	test("the site's own rules sit in a layer, under Tailwind's, and the palette has every role SKILL.md asks for", () => {
		const css = build.sitePlan(names)['style.css'];
		assert.match(css, /\n@layer site\{\n/);
		const skill = fs.readFileSync(path.join(KIT, 'SKILL.md'), 'utf8');
		const theme = skill.slice(skill.indexOf('## Theme it'), skill.indexOf('## Pick the component'));
		// The role table's first column: `| `--bg`, `--bg-alt` | …`.
		const roles = [...new Set(theme.split('\n').filter((l) => l.startsWith('| `--')).flatMap((l) => [...l.split('|')[1].matchAll(/`(--[a-z0-9-]+)`/g)].map((m) => m[1])))];
		assert.ok(roles.length >= 15, `read ${roles.length} roles from SKILL.md`);
		const root = css.match(/^:root\{([^}]*)\}/m)[1];
		const dark = css.match(/^:root\[data-mode=dark\]\{([^}]*)\}/m)[1];
		for (const r of roles) assert.match(root, new RegExp(`${r}:`), `light palette lacks ${r}`);
		for (const r of roles.filter((x) => !['--font-body', '--on-bg-inverse'].includes(x))) assert.match(dark, new RegExp(`${r}:`), `dark palette lacks ${r}`);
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
			const nav = html.slice(html.indexOf('<nav id="browse"'), html.indexOf('<main'));
			assert.deepEqual([...nav.matchAll(/data-part="([^"]+)"/g)].map((m) => m[1]), order, file);
			assert.equal((nav.match(/aria-current="page"/g) ?? []).length, 1, `${file}: one current mark`);
			for (const [, href] of html.matchAll(/ href="([^"#]*)(?:#[^"]*)?"/g)) {
				if (!href || href.startsWith('https:')) continue;
				const to = path.posix.join(path.posix.dirname(file), href);
				assert.ok(to in site, `${file}: ${href} goes nowhere`);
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

describe('the kits publish', () => {
	test('refuses a ui kit site that lacks a demo, and passes one that has them all', async () => {
		const { requireDemos } = await import(path.join(ROOT, 'tools/build-kit-repos.mjs'));
		const ui = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-kit-demos-'));
		try {
			fs.mkdirSync(path.join(ui, 'site/demos'), { recursive: true });
			const all = demos.demoNames();
			for (const n of all.slice(1)) for (const ext of ['js', 'css']) fs.writeFileSync(path.join(ui, 'site/demos', `${n}.${ext}`), '');
			assert.throws(() => requireDemos(ui), new RegExp(`no live demo for ${all[0]}:`));
			for (const ext of ['js', 'css']) fs.writeFileSync(path.join(ui, 'site/demos', `${all[0]}.${ext}`), '');
			assert.doesNotThrow(() => requireDemos(ui));
		} finally {
			fs.rmSync(ui, { recursive: true, force: true });
		}
	});
});
