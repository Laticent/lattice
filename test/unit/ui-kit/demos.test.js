// The ui kit site's live demos (tools/build-ui-kit-demos.mjs, tools/build-ui-kit.mjs; owner 2026-12-23: "Live demos on
// each page"). Runs on the code alone: the page markup comes from sitePlan with stand-in code, never from a built dist/.
//
//   - every component (kind "component") has a demo, and every demo is of a component the kit ships;
//   - a demo imports kit parts only through `@/components/ui/…`, the path an app copying the kit uses;
//   - a component page with a demo loads that demo's script and stylesheet and no other demo's;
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
		for (const n of demos.demoNames()) {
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
		const stand = new Map(demos.demoNames().map((n) => [n, `<code class="shiki" data-demo-code>${n}</code>`]));
		const site = build.sitePlan(names, stand);
		for (const n of names) {
			const html = site[`components/${n}.html`];
			const scripts = [...html.matchAll(/src="\.\.\/demos\/([^"]+)\.js"/g)].map((m) => m[1]);
			const sheets = [...html.matchAll(/href="\.\.\/demos\/([^"]+)\.css"/g)].map((m) => m[1]);
			if (stand.has(n)) {
				assert.deepEqual(scripts, [n], `${n}: loads another page's demo`);
				assert.deepEqual(sheets, [n], `${n}: loads another page's demo styles`);
				assert.match(html, /<div id="demo-stage" class="lx-ui /, `${n}: the stage carries lx-ui (SKILL.md step 4)`);
				assert.match(html, /<button type="button" class="tool" data-demo-mode aria-pressed="false" hidden>/, `${n}: no light/dark switch, hidden until the demo mounts`);
				assert.match(html, /<pre tabindex="0" aria-label="Code for this demo"><code class="shiki" data-demo-code>/, `${n}: no code beside the demo`);
			} else {
				assert.deepEqual([scripts, sheets], [[], []], `${n}: a page without a demo loads none`);
				assert.doesNotMatch(html, /demo-stage/, n);
			}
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
