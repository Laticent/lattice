// The ui kit's build (tools/build-ui-kit.mjs): what Laticent/kits receives as `ui/` and as its Pages site `docs/`
// (ui-kit plan on #4365, slice 4; #4421 proof plan rows 17, 19 and 30). Runs on the code alone: it writes the plan
// to a temporary folder rather than reading a built dist/.
//
//   - the published kit IS the tested kit: every file with a manifest, byte for byte, and nothing else from the folder;
//   - every `@/` import in a published file resolves inside the published folder;
//   - the site has a page per kit part, and every link in it lands on a page it ships.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, test, before, after } = require('node:test');

const ROOT = path.resolve(__dirname, '../../..');
const KIT = path.join(ROOT, 'docs/src/components/ui');

let build;
let plan;
let site;
let shipped;
let tmp;
before(async () => {
	build = await import(path.join(ROOT, 'tools/build-ui-kit.mjs'));
	plan = build.kitPlan();
	site = build.sitePlan(plan.names);
	shipped = new Set([...Object.keys(site), ...Object.keys(build.siteFiles())]);
	tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-kit-'));
	for (const [rel, abs] of Object.entries(plan.copy)) {
		fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
		fs.copyFileSync(abs, path.join(tmp, rel));
	}
	for (const [rel, body] of Object.entries(plan.text)) fs.writeFileSync(path.join(tmp, rel), body);
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('the published ui/ folder', () => {
	test('is the files with a manifest, each beside its manifest, byte for byte', () => {
		const manifests = fs.readdirSync(KIT).filter((f) => f.endsWith('.manifest.json')).map((f) => f.slice(0, -'.manifest.json'.length)).sort();
		assert.deepEqual(plan.names, manifests);
		const published = fs.readdirSync(path.join(tmp, 'components/ui')).sort();
		const want = manifests.flatMap((n) => [path.basename(build.sourceOf(n)), `${n}.manifest.json`]).sort();
		assert.deepEqual(published, want, 'components/ui/ holds exactly the kit files and their manifests');
		for (const f of published) assert.ok(fs.readFileSync(path.join(tmp, 'components/ui', f)).equals(fs.readFileSync(path.join(KIT, f))), `${f} differs from the source`);
	});

	test('carries no test file, no app-only file and no unassembled stylesheet', () => {
		const all = Object.keys(plan.copy);
		assert.deepEqual(all.filter((f) => /\.test\.|panel\.tsx|settings-view|block-text\.css/.test(f)), []);
		assert.equal(plan.text['tokens.css'], build.assembleTokens());
	});

	test('every @/ import resolves inside the folder', () => {
		const missing = [];
		for (const rel of Object.keys(plan.copy).filter((f) => /\.tsx?$/.test(f))) {
			for (const m of fs.readFileSync(path.join(tmp, rel), 'utf8').matchAll(/from\s+["'](@\/[^"']+)["']/g)) {
				const target = m[1].slice(2);
				if (!['.tsx', '.ts'].some((ext) => fs.existsSync(path.join(tmp, target + ext)))) missing.push(`${rel} → ${m[1]}`);
			}
		}
		assert.deepEqual(missing, [], 'a published file imports something the folder does not ship');
	});

	test('ships the license, the schema, the skill and a README', () => {
		for (const f of ['LICENSE', 'ui.manifest.schema.json', 'SKILL.md', 'README.md', 'lib/utils.ts']) assert.ok(fs.existsSync(path.join(tmp, f)), f);
		assert.match(fs.readFileSync(path.join(tmp, 'LICENSE'), 'utf8'), /Apache License\s+Version 2\.0/);
	});
});

describe('the Pages site', () => {
	test('has the home page, the app, the guides, the license and a page per kit part', () => {
		for (const f of ['index.html', 'app.html', 'setup.html', 'theme.html', 'type.html', 'guide.html', 'license.html', 'style.css', 'site.js', '.nojekyll']) assert.ok(f in site, f);
		for (const n of plan.names) assert.ok(`components/${n}.html` in site, `no page for ${n}`);
	});

	test('every link and stylesheet in it lands on a file it ships', () => {
		const broken = [];
		for (const [rel, html] of Object.entries(site).filter(([f]) => f.endsWith('.html'))) {
			for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
				const href = m[1];
				if (/^(https?:|mailto:|#)/.test(href)) continue;
				const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), href.split('#')[0]));
				if (!shipped.has(target)) broken.push(`${rel} → ${href}`);
			}
		}
		assert.deepEqual(broken, []);
	});

	test('ships each typeface its stylesheet names, with the license they are under', () => {
		const files = build.siteFiles();
		const named = [...site['style.css'].matchAll(/url\("?(fonts\/[^")]+)"?\)/g)].map((m) => m[1]);
		assert.ok(named.length >= 3, `read ${named.length} typefaces`);
		for (const f of [...named, 'fonts/OFL.txt']) assert.ok(fs.existsSync(files[f] ?? ''), `${f} is not shipped`);
	});

	test('a region that scrolls sideways is focusable and uniquely named (axe: scrollable-region-focusable, landmark-unique)', () => {
		for (const [rel, html] of Object.entries(site).filter(([f]) => f.endsWith('.html'))) {
			const regions = [...html.matchAll(/<(div class="table"|pre)([^>]*)>/g)];
			for (const r of regions) assert.match(r[2], /tabindex="0"/, `${rel}: a scrolling ${r[1]} takes no keyboard focus`);
			const names = [...html.matchAll(/role="region" aria-label="([^"]+)"/g)].map((m) => m[1]);
			assert.equal(new Set(names).size, names.length, `${rel}: two regions share a name`);
		}
	});

	test('every page names its language, has a title and a skip link to its main region', () => {
		for (const [rel, html] of Object.entries(site).filter(([f]) => f.endsWith('.html'))) {
			assert.match(html, /<html lang="en">/, rel);
			assert.match(html, /<title>[^<]+<\/title>/, rel);
			assert.match(html, /href="#main"/, rel);
			assert.match(html, /<main id="main"/, rel);
		}
	});
});
