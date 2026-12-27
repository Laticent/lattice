// stage-site-origin.mjs: the built site staged for https://feybon.com, without the Studio (#4223).
// The pure halves on in-memory input, then one stage() over a tiny built tree in a temp folder.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_FILES, writeSiteFiles } from './site-files.mjs';
import { isStudioFile, stage, studioLinkProblems, studioOnlyBuildFiles } from './stage-site-origin.mjs';

/** A temp folder with an empty built tree, and `put(path, text)` to add a file to it. */
function builtTree() {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-site-'));
	const dist = path.join(tmp, 'dist');
	function put(rel, text) {
		const file = path.join(dist, ...rel.split('/'));
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
	}
	return { tmp, dist, put };
}

describe('stage-site-origin', () => {
	it("the Studio's own files are its page folder and its newcomer bake; the gallery decks and the engine tree are not", () => {
		expect(isStudioFile('studio/index.html')).toBe(true);
		expect(isStudioFile('studio/component-catalog.json')).toBe(true);
		expect(isStudioFile('playground/v/abc/studio-newcomer/light.json')).toBe(true);
		expect(isStudioFile('playground/v/abc/galleries/studio-present.md')).toBe(false);
		expect(isStudioFile('playground/v/abc/feybon-sandbox.html')).toBe(false);
		expect(isStudioFile('studio-samples/getting-started/present.jpg')).toBe(false);
		expect(isStudioFile('agents/skills/studio.md')).toBe(false);
	});

	it('drops a build file only the Studio reaches, through any depth of imports; a file a kept page reaches stays', () => {
		const files = new Map([
			['index.html', '<script src="/_astro/page.A.js"></script>'],
			['playground/index.html', '<link rel="modulepreload" href="/_astro/shared.B.js">'],
			['studio/index.html', '<script src="/_astro/StudioIsland.C.js"></script><link href="/_astro/studio.D.css">'],
			['_astro/page.A.js', 'import"./react.E.js"'],
			['_astro/react.E.js', ''],
			['_astro/shared.B.js', ''],
			['_astro/StudioIsland.C.js', 'import"./react.E.js";import"./shared.B.js";const p=()=>import("./panel.F.js")'],
			['_astro/panel.F.js', '__vite__mapDeps(["_astro/deep.G.js"])'],
			['_astro/deep.G.js', ''],
			['_astro/studio.D.css', ''],
			['_astro/orphan.H.js', ''],
			['_astro/font.I.woff2', null],
		]);
		// orphan.H.js is named by nobody: an unknown is kept, never guessed away.
		expect(studioOnlyBuildFiles(files)).toEqual(['_astro/StudioIsland.C.js', '_astro/deep.G.js', '_astro/panel.F.js', '_astro/studio.D.css']);
	});

	it('keeps a Studio build file that a kept file names anywhere, even one no page loads directly (a worker, the service worker)', () => {
		const files = new Map([
			['index.html', ''],
			['sw.js', 'const PRECACHE = ["/_astro/worker.W.js"]'],
			['studio/index.html', '<script src="/_astro/worker.W.js"></script>'],
			['_astro/worker.W.js', ''],
		]);
		expect(studioOnlyBuildFiles(files)).toEqual([]);
	});

	it('fails a kept page that links the Studio on feybon.com, and passes the Studio on its own origin and the gift page', () => {
		const page = (href) => `<p><a class="x" href="${href}">Studio</a></p>`;
		for (const href of ['/studio/', '/studio', '/studio/?lesson=a', '/studio#x', 'https://feybon.com/studio/', 'https://www.feybon.com/studio/'])
			expect(studioLinkProblems('overview/index.html', page(href)), href).toHaveLength(1);
		for (const href of ['https://feybon.studio/', 'https://feybon.studio/?lesson=a', '/studio-samples/a.jpg', '/guides/studio/', '/playground/'])
			expect(studioLinkProblems('overview/index.html', page(href)), href).toEqual([]);
		expect(studioLinkProblems('gift/index.html', page('/studio/'))).toEqual([]);
	});

	it('stage() copies the site without the Studio, its bake, its build files and the manifest; the source build is untouched', () => {
		const { tmp, dist, put } = builtTree();
		const out = path.join(tmp, 'out');
		put('index.html', '<a href="https://feybon.studio/">Studio</a><script src="/_astro/page.A.js"></script>');
		put('studio/index.html', '<script src="/_astro/StudioIsland.C.js"></script>');
		put('studio/component-catalog.json', '{}');
		put('playground/v/h/studio-newcomer/light.json', '{}');
		put('playground/v/h/feybon-sandbox.html', 'frame');
		put('site.webmanifest', '{"start_url":"/studio/"}');
		put('_astro/page.A.js', '');
		put('_astro/StudioIsland.C.js', '');
		// As the build leaves it: listing every file, the Studio's too, which must not count as a kept file naming them.
		writeSiteFiles(dist);
		try {
			const r = stage(dist, out);
			expect(r).toMatchObject({ dropped: 5, built: 1 });
			const left = fs.readdirSync(out, { recursive: true }).map(String).sort();
			expect(left).toEqual(['_astro', '_astro/page.A.js', SITE_FILES, 'index.html', 'playground', 'playground/v', 'playground/v/h', 'playground/v/h/feybon-sandbox.html']);
			// This copy's own list, not the build's.
			expect(JSON.parse(fs.readFileSync(path.join(out, SITE_FILES), 'utf8'))).toEqual(['_astro/page.A.js', 'index.html', 'playground/v/h/feybon-sandbox.html']);
			// The Cloudflare staging reads the same build, so this one must not change it.
			expect(fs.existsSync(path.join(dist, 'studio/index.html'))).toBe(true);
		} finally {
			fs.rmSync(tmp, { recursive: true, force: true });
		}
	});

	it('stage() refuses a build with a page that links /studio/, and one with no Studio page to drop', () => {
		const { tmp, dist, put } = builtTree();
		try {
			put('index.html', '<a href="/studio/">Studio</a>');
			put('studio/index.html', '<script src="/_astro/StudioIsland.C.js"></script>');
			put('_astro/StudioIsland.C.js', '');
			expect(() => stage(dist, path.join(tmp, 'out'))).toThrow(/index\.html links \/studio\//);
			// Refused before the copy: nothing staged that a later step could upload.
			expect(fs.existsSync(path.join(tmp, 'out'))).toBe(false);
			// A kept file that names every build file (an unfinished build's chunk-graph.json) would keep the Studio's code.
			put('index.html', '');
			put('chunk-graph.json', '["StudioIsland.C.js"]');
			expect(() => stage(dist, path.join(tmp, 'out'))).toThrow(/StudioIsland\.C\.js would stay on feybon\.com/);
			fs.rmSync(path.join(dist, 'chunk-graph.json'));
			fs.rmSync(path.join(dist, 'studio'), { recursive: true });
			put('index.html', '');
			expect(() => stage(dist, path.join(tmp, 'out'))).toThrow(/no longer writes the Studio page/);
		} finally {
			fs.rmSync(tmp, { recursive: true, force: true });
		}
	});
});
