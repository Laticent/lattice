// @vitest-environment node
//
// THE RECIPE A VITE USER FOLLOWS, run through Vite itself (followups.d/2568-p3-theme-css-plain-import-in-vite.md).
//
//     import '@laticent/lattice/css';
//     import '@laticent/lattice/palettes/<name>.css';
//
// The published theme file cannot be imported this way: its first rule is Marp's `@import 'lattice'`,
// which Vite's CSS pipeline reads as a file path. So the package publishes each palette's tokens with
// the imports resolved (tools/build-default-bundle.js writes dist/palettes/), and this test builds the
// recipe through the package's real `exports` map (packages/lattice/package.json), from a scratch
// node_modules package that links the repo's dist/ and palettes/.
//
// It lives in the docs suite because this is the one suite with Vite installed, and the CI job that
// runs it (docs-build) builds the root `dist/` first. The plain theme import is asserted to FAIL as
// well: the day Vite or the package makes it work, the README's warning and this recipe need a look.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const REPO = path.resolve(__dirname, '../../..');
let dir = '';

beforeAll(() => {
	if (!fs.existsSync(path.join(REPO, 'dist/palettes/cuoio.css'))) throw new Error('dist/palettes/ is missing: run `npm run build` at the repo root first');
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palette-vite-'));
	// The package: the engine's published manifest (packages/lattice/package.json, whose `exports`
	// map is what a consumer resolves through) beside links to the repo's dist/ and palettes/.
	const pkg = path.join(dir, 'node_modules/@laticent/lattice');
	fs.mkdirSync(pkg, { recursive: true });
	fs.copyFileSync(path.join(REPO, 'packages/lattice/package.json'), path.join(pkg, 'package.json'));
	for (const d of ['dist', 'palettes']) fs.symlinkSync(path.join(REPO, d), path.join(pkg, d), 'junction');
	fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
});
afterAll(() => {
	if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

/** Build an app whose entry is `imports`, and return its one stylesheet. */
async function buildCss(name: string, imports: string[]): Promise<string> {
	const app = path.join(dir, name);
	fs.mkdirSync(app, { recursive: true });
	fs.writeFileSync(path.join(app, 'index.html'), '<!doctype html><script type="module" src="./main.js"></script>');
	fs.writeFileSync(path.join(app, 'main.js'), imports.map((i) => `import '${i}';`).join('\n'));
	const out = (await build({ root: app, logLevel: 'silent', configFile: false, build: { write: false } })) as { output: { fileName: string; source?: string | Uint8Array }[] };
	const css = out.output.filter((o) => o.fileName.endsWith('.css'));
	expect(css).toHaveLength(1);
	return String(css[0].source);
}

/** The first custom property a theme file declares, as Vite's minifier writes it. */
function firstToken(theme: string): string {
	const css = fs.readFileSync(path.join(REPO, 'palettes', theme, `${theme}.css`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
	const m = /(--[a-z0-9-]+)\s*:\s*(#[0-9A-Fa-f]{3,8})\s*;/.exec(css);
	if (!m) throw new Error(`${theme} declares no hex token to look for`);
	// The minifier writes a doubled-pair hex in its short form (#777777 -> #777), so spell it that way too.
	const hex = m[2].toLowerCase().replace(/^#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3$/, '#$1$2$3');
	return `${m[1]}:${hex}`;
}

describe('a published palette imports cleanly in Vite', () => {
	it('THE FAILING ARM: a path the export map does not list does not resolve (the retired palette/ path)', async () => {
		await expect(buildCss('plain', ['@laticent/lattice/palette/cuoio.css'])).rejects.toThrow(/palette\/cuoio\.css/);
	});

	it.each([
		// [palette, the theme whose own hex token it must carry, why it is here]
		['cuoio', 'cuoio', 'a base palette'],
		['cuoio-dark', 'cuoio', 'a dark variant, whose tokens come from the base it imports'],
		['a11y-achromatopsia', 'a11y-achromatopsia', 'the deepest chain: a11y-achromatopsia -> a11y-base -> onyx'],
	])('engine + palettes/%s builds, and carries the engine and %s’s tokens (%s)', async (theme, source) => {
		const css = await buildCss(theme, ['@laticent/lattice/css', `@laticent/lattice/palettes/${theme}.css`]);
		expect(css.replace(/\s/g, '').toLowerCase()).toContain(firstToken(source));
		// The engine came with it: a component rule and its self-hosted fonts.
		expect(css).toMatch(/section\.title/);
		expect(css).toMatch(/@font-face/);
		expect(css).not.toMatch(/@import/);
	}, 60_000);

	it('a dark variant pins the dark canvas after its base declares the light one', async () => {
		const css = (await buildCss('dark-pin', ['@laticent/lattice/css', '@laticent/lattice/palettes/cuoio-dark.css'])).replace(/\s/g, '');
		const light = css.lastIndexOf('color-scheme:light');
		const dark = css.lastIndexOf('color-scheme:dark');
		expect(dark).toBeGreaterThan(light);
	}, 60_000);

	it('the packed slide pair builds: scoped to the slide, with the fonts and no import left', async () => {
		const css = await buildCss('packed', ['@laticent/lattice/slides.css', '@laticent/lattice/palettes/cuoio-dark.slides.css']);
		// Scoped to a slide, not :root, so a second palette can sit beside it on one page.
		expect(css).toMatch(/article\.lattice/);
		expect(css.replace(/\s/g, '').toLowerCase()).toContain(firstToken('cuoio'));
		expect(css).toMatch(/@font-face/);
		expect(css).not.toMatch(/@import/);
		// lightningcss turns the `border-image: none` shorthand into an empty one the browser drops.
		expect(css).not.toMatch(/border-image:\s*[;}]/);
	}, 60_000);

	it('a light packed palette keeps its light-dark() colors through the minifier', async () => {
		// lightningcss lowers light-dark() to a toggle that color-scheme must set on the slide. When it did not, a
		// token read `#f2f5fa#002847` and the slide drew white cards (19 of 51 slides matched the CLI in indaco).
		const css = await buildCss('packed-light', ['@laticent/lattice/slides.css', '@laticent/lattice/palettes/indaco.slides.css']);
		expect(css).toMatch(/article\.lattice>:where\(section\):not\(\[[^\]]*root\]\)\{[^}]*--lightningcss-light:initial[^}]*color-scheme:light[^}]*--brand-canvas/);
	}, 60_000);
});
