import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	sampleAssetNames,
	VSCODE_ONLY_ASSETS,
	VSCODE_STYLESHEET,
	vscodeStubPath,
	vscodeThemeStubs,
	withRuntimeScriptsReport,
	withSampleAssets,
} from '../../../../../lib/export/marp-bundle.js';
import { exportMarkdown, exportMarp, importedThemeNames } from './deck-export.js';

// The Marp bundle's THEME and COMPONENT supply (2026-09-23-portable-packages.md §1, §4).
//
// Two defects this pins:
//   1. A deck in a SAVED library theme shipped in `indaco`. The bundler fetched the
//      theme from the site's shipped-theme folder, found nothing, and retried with
//      `indaco` without a word. It now writes the saved theme's own CSS, and a theme
//      it can't find fails the export with the theme's name.
//   2. A saved component's CSS never reached the bundle, so its slides arrived
//      unstyled. It now rides as the same `<style>` block the Markdown export uses.
//
// The engine half (`window.LatticePlayground.marp`) is stubbed down to identity
// transforms and fixed templates: this suite pins what the BUNDLER writes, and the
// shared bundle spec is covered where it lives.

const SHIPPED: Record<string, string> = {
	// The engine stylesheet the bundle ships as lattice.css (marp-bundle.js STATIC_ASSETS), staged under export/.
	'lattice-min.css': '/* @theme lattice */\n/* @size 16:9 1280px 720px */\nsection{color:var(--fg)}',
	'lattice-vscode-bundle-min.css': 'section{color:var(--fg)}',
	'lattice-vscode-bundle-stub.css': '/* @theme lattice */\nsection{box-sizing:border-box}',
	'indaco.css': "/* @theme indaco */\n@import 'lattice';\n:root{--accent:#006FA8}",
	'indaco-dark.css': "/* @theme indaco-dark */\n@import 'indaco';",
};
// The sample art the site stages beside its themes (docs/src/lib/samples-base.ts).
const SAMPLES: Record<string, string> = {
	'portrait-ada.svg': '<svg id="ada"/>',
	'logo-acme-mark.svg': '<svg id="mark"/>',
};

let blobs: Blob[] = [];

/** A 200 with the body, or a 404. Its blob is jsdom's own Blob, not undici's: JSZip reads one with jsdom's FileReader. */
function served(body: string | undefined): Response {
	if (!body) return new Response('', { status: 404 });
	const res = new Response(body, { status: 200 });
	res.blob = async () => new Blob([body]);
	return res;
}

beforeEach(() => {
	blobs = [];
	(window as unknown as { LatticePlayground: unknown }).LatticePlayground = {
		marp: {
			bakeSplits: (s: string) => s,
			bakeHidden: (s: string) => s,
			stripPaneMarkers: (s: string) => s,
			appendAutoGlossary: (s: string) => s,
			fillAutoAgenda: (s: string) => s,
			sampleAssetNames,
			withSampleAssets,
			// Identity, except that it writes the one choice this suite pins: whether the trailer links the VS Code stylesheet.
			withRuntimeScriptsReport: (s: string, opts?: { vscodeLink?: boolean }) => ({
				markdown: opts?.vscodeLink === false ? s : `${s}\n<link rel="stylesheet" href="${VSCODE_STYLESHEET}">`,
				removed: { scripts: 0, handlers: 0, urls: 0 },
			}),
			marpScopableCss: (s: string) => s,
			withoutEmojiFont: (s: string) => s,
			fontAssetsFor: () => [],
			STATIC_ASSETS: [
				{ from: 'dist/lattice-min.css', to: 'lattice.css' },
				{ from: 'dist/lattice-vscode-bundle-min.css', to: VSCODE_STYLESHEET },
				{ from: 'dist/lattice-vscode-bundle-stub.css', to: '.vscode/themes/lattice.css' },
			],
			VSCODE_ONLY_ASSETS,
			vscodeStubPath,
			vscodeThemeStubs,
			AGENT_ASSETS: [],
			marpConfigCjs: () => 'module.exports = { options: { math: false } };',
			packageJson: (name: string) => ({ name }),
			vscodeSettings: (themes: string[]) => JSON.stringify({ themes }),
			vscodeExtensions: () => '{}',
			vscodeTasks: () => '{}',
			readme: ({ palette }: { palette: string }) => `palette: ${palette}`,
			agentsMd: undefined,
		},
	};
	vi.stubGlobal('fetch', vi.fn(async (url: string) => {
		const file = String(url).split('/').pop() || '';
		const body = String(url).includes('/samples/') ? SAMPLES[file] : SHIPPED[file];
		return served(body);
	}));
	URL.createObjectURL = vi.fn((b: Blob) => {
		blobs.push(b);
		return 'blob:probe';
	}) as typeof URL.createObjectURL;
	URL.revokeObjectURL = vi.fn();
	// jsdom can't navigate, so the download anchor's click is a no-op here.
	vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	delete (window as unknown as { LatticePlayground?: unknown }).LatticePlayground;
});

function arrayBuffer(blob: Blob): Promise<ArrayBuffer> {
	return new Promise((resolve, reject) => {
		const r = new FileReader();
		r.onload = () => resolve(r.result as ArrayBuffer);
		r.onerror = () => reject(r.error);
		r.readAsArrayBuffer(blob);
	});
}

async function bundle(): Promise<JSZip> {
	expect(blobs).toHaveLength(1);
	return JSZip.loadAsync(await arrayBuffer(blobs[0]));
}

const BASE = 'https://site/playground/v/abc/palettes/';
const SAVED = { name: 'brand', css: "/* @theme brand */\n@import 'lattice';\n:root{--accent:#123456}" };

describe('exportMarp — the bundle carries a saved theme', () => {
	it('writes the saved theme’s own CSS instead of falling back to indaco', async () => {
		await exportMarp('---\ntheme: brand\n---\n\n# Hi', 'deck', 'brand', BASE, { includeAgent: false, extraTheme: SAVED });
		const zip = await bundle();
		expect(await zip.file('deck/palettes/brand.css')?.async('string')).toContain('--accent:#123456');
		expect(zip.file('deck/palettes/indaco.css')).toBeNull();
		expect(await zip.file('deck/README.md')?.async('string')).toBe('palette: brand');
	});

	it('bundles a shipped parent the saved theme extends', async () => {
		const child = { name: 'brand', css: "/* @theme brand */\n@import 'indaco';\n:root{--accent:#123456}" };
		await exportMarp('# Hi', 'deck', 'brand', BASE, { includeAgent: false, extraTheme: child });
		const zip = await bundle();
		expect(zip.file('deck/palettes/brand.css')).not.toBeNull();
		expect(zip.file('deck/palettes/indaco.css')).not.toBeNull();
	});

	it('guards the saved theme against a `</style>` break-out (#22)', async () => {
		const hostile = { name: 'brand', css: "/* @theme brand */\n:root{--x:'</style><img src=x>'}" };
		await exportMarp('# Hi', 'deck', 'brand', BASE, { includeAgent: false, extraTheme: hostile });
		const css = await (await bundle()).file('deck/palettes/brand.css')?.async('string');
		expect(css).not.toMatch(/<\/style/i);
	});

	// The VS Code-shaped stylesheet is built from the SHIPPED palettes, so a bundle with a saved theme keeps the full themes in
	// VS Code and does not link the stylesheet (it would re-apply the engine's rules after the theme's own).
	it('registers the full themes with VS Code and links no VS Code stylesheet', async () => {
		await exportMarp('---\ntheme: brand\n---\n\n# Hi', 'deck', 'brand', BASE, { includeAgent: false, extraTheme: SAVED });
		const zip = await bundle();
		const settings = JSON.parse((await zip.file('deck/.vscode/settings.json')?.async('string')) ?? '{}');
		expect(settings.themes).toEqual(['lattice.css', 'palettes/brand.css']);
		expect(await zip.file('deck/deck.md')?.async('string')).not.toContain('lattice-vscode.css');
		expect(zip.file('deck/lattice-vscode.css')).toBeNull();
		expect(zip.file('deck/.vscode/themes/lattice.css')).toBeNull(); // the engine's built stub is not shipped either
	});

	it('still fetches a shipped theme, with its dark companion', async () => {
		await exportMarp('# Hi', 'deck', 'indaco', BASE, { includeAgent: false });
		const zip = await bundle();
		expect(zip.file('deck/palettes/indaco.css')).not.toBeNull();
		expect(zip.file('deck/palettes/indaco-dark.css')).not.toBeNull();
	});

	it('fails with the theme’s name when it can’t bundle it, and downloads nothing', async () => {
		await expect(exportMarp('# Hi', 'deck', 'ghost', BASE, { includeAgent: false })).rejects.toThrow(/ghost/);
		expect(blobs).toHaveLength(0);
	});

	it('registers directive-only stubs for a shipped theme, and the deck links the VS Code stylesheet', async () => {
		await exportMarp('# Hi', 'deck', 'indaco', BASE, { includeAgent: false });
		const zip = await bundle();
		const settings = JSON.parse((await zip.file('deck/.vscode/settings.json')?.async('string')) ?? '{}');
		expect(settings.themes).toEqual(['.vscode/themes/lattice.css', '.vscode/themes/indaco.css', '.vscode/themes/indaco-dark.css']);
		expect(await zip.file('deck/.vscode/themes/indaco-dark.css')?.async('string')).toMatch(/@theme indaco-dark/);
		// The engine's stub is the build's file (directives + pinned declarations), not one cut in the browser.
		expect(await zip.file('deck/.vscode/themes/lattice.css')?.async('string')).toContain('box-sizing:border-box');
		expect(await zip.file('deck/deck.md')?.async('string')).toContain('<link rel="stylesheet" href="lattice-vscode.css">');
		expect(zip.file('deck/lattice-vscode.css')).not.toBeNull();
	});

	it('ignores a saved theme whose name isn’t the palette being exported', async () => {
		await exportMarp('# Hi', 'deck', 'indaco', BASE, { includeAgent: false, extraTheme: SAVED });
		const zip = await bundle();
		expect(zip.file('deck/palettes/brand.css')).toBeNull();
		expect(zip.file('deck/palettes/indaco.css')).not.toBeNull();
	});
});

describe('exportMarp — the bundle carries the saved components the deck uses', () => {
	it('embeds each component’s CSS in the deck markdown', async () => {
		const src = '---\ntheme: indaco\n---\n\n<!-- _class: mybox -->\n\n# Boxed';
		await exportMarp(src, 'deck', 'indaco', BASE, { includeAgent: false, components: [{ name: 'mybox', css: 'section.mybox{padding:1rem}' }] });
		const md = await (await bundle()).file('deck/deck.md')?.async('string');
		expect(md).toContain('section.mybox{padding:1rem}');
		expect(md).toMatch(/^---\ntheme: indaco\n---\n/);
	});
});

describe('exportMarp — a panes deck', () => {
	it('bakes the pane markers out after the split bake (bake-splits.js stripPaneMarkers)', async () => {
		// The engine half is stubbed to identity above, so this swaps in stubs that leave a mark:
		// the deck must go through BOTH, split bake first, or a marker Marp would keep as a speaker
		// note reaches the bundle.
		const PG = (window as unknown as { LatticePlayground: { marp: Record<string, (s: string) => string> } }).LatticePlayground;
		const seen: string[] = [];
		const { bakeSplits, stripPaneMarkers } = PG.marp;
		PG.marp.bakeSplits = (s) => { seen.push('split'); return s; };
		PG.marp.stripPaneMarkers = (s) => { seen.push('panes'); return s.replace(/<!-- pane: \w+ -->\n/g, ''); };
		try {
			await exportMarp('## T\n\n<!-- pane: list -->\n- a\n\n<!-- pane: list -->\n- b\n', 'deck', 'indaco', BASE, { includeAgent: false });
			const md = await (await bundle()).file('deck/deck.md')?.async('string');
			expect(seen).toEqual(['split', 'panes']);
			expect(md).not.toContain('<!-- pane:');
		} finally {
			Object.assign(PG.marp, { bakeSplits, stripPaneMarkers });
		}
	});
});

describe('importedThemeNames', () => {
	it('reads bare-name imports and nothing else', async () => {
		expect(await importedThemeNames("@import 'lattice';\n@import \"Indaco\";\n@import url(x.css);")).toEqual(['lattice', 'indaco']);
	});
	it('ignores an import inside a comment', async () => {
		expect(await importedThemeNames("/* @import 'ghost'; */\n@import 'lattice';")).toEqual(['lattice']);
	});
});

// The deck's math is typeset at export (lib/export/marp-bundle-math.js), so Marp's own typesetter is off
// in every bundle, whatever the deck's admission says.
describe('exportMarp — the bundle\'s Marp config turns Marp\'s own math off', () => {
	it('writes math: false with the math plugin on and off', async () => {
		await exportMarp('# Hi $x$', 'deck', 'indaco', BASE, { includeAgent: false });
		expect(await (await bundle()).file('deck/marp.config.cjs')?.async('string')).toContain('math: false');
		blobs = [];
		await exportMarp('# Hi $x$', 'deck', 'indaco', BASE, { includeAgent: false, pluginsOff: ['math', 'mermaid'] });
		expect(await (await bundle()).file('deck/marp.config.cjs')?.async('string')).toContain('math: false');
	});
});

describe('exportMarp — the bundle carries the deck\'s `sample:` pictures', () => {
	// A name the site does not stage. Assembled, so test/unit/core/sample-images.test.js
	// (every shipped `sample:` names a real file) does not read it as a real reference.
	const MISSING = ['portrait', 'missing.svg'].join('-');
	const DECK = [
		'---',
		'theme: indaco',
		'logo: sample:logo-acme-mark.svg',
		'---',
		'',
		'<!-- _class: team-profile -->',
		'',
		'## Team',
		'',
		'- ![Ada](sample:portrait-ada.svg)',
		'  - Ada',
		'- ![Ada again](sample:portrait-ada.svg "same file")',
		'  - Ada',
		`- ![Gone](sample:${MISSING})`,
		'  - Nobody',
		'',
	].join('\n');

	it('fetches each sample into assets/ and names it there, front-matter logo included', async () => {
		await exportMarp(DECK, 'deck', 'indaco', BASE, { includeAgent: false });
		const zip = await bundle();
		expect(await zip.file('deck/assets/portrait-ada.svg')?.async('string')).toBe('<svg id="ada"/>');
		expect(await zip.file('deck/assets/logo-acme-mark.svg')?.async('string')).toBe('<svg id="mark"/>');
		const md = (await zip.file('deck/deck.md')?.async('string')) ?? '';
		expect(md).toContain('logo: assets/logo-acme-mark.svg');
		expect(md).toContain('![Ada](assets/portrait-ada.svg)');
		expect(md).toContain('![Ada again](assets/portrait-ada.svg "same file")');
		// The site has no such file, so the reference stays as written rather than name a path
		// the bundle lacks.
		expect(md).toContain(`![Gone](sample:${MISSING})`);
		expect(zip.file(`deck/assets/${MISSING}`)).toBeNull();
		const fetched = vi.mocked(fetch).mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/samples/'));
		expect(fetched.sort()).toEqual([
			'https://site/playground/v/abc/samples/logo-acme-mark.svg',
			'https://site/playground/v/abc/samples/portrait-ada.svg',
			`https://site/playground/v/abc/samples/${MISSING}`,
		]);
	});

	it('keeps the reference when a body read fails, and still exports', async () => {
		vi.mocked(fetch).mockImplementation(async (url) => {
			const file = String(url).split('/').pop() || '';
			if (String(url).includes('/samples/')) {
				const r = new Response(SAMPLES[file] ?? '', { status: SAMPLES[file] ? 200 : 404 });
				if (file === 'portrait-ada.svg') r.arrayBuffer = () => Promise.reject(new Error('reset'));
				return r;
			}
			return served(SHIPPED[file]);
		});
		await exportMarp(DECK, 'deck', 'indaco', BASE, { includeAgent: false });
		const zip = await bundle();
		const md = (await zip.file('deck/deck.md')?.async('string')) ?? '';
		expect(md).toContain('![Ada](sample:portrait-ada.svg)');
		expect(zip.file('deck/assets/portrait-ada.svg')).toBeNull();
		expect(md).toContain('logo: assets/logo-acme-mark.svg');
	});

	// The deck's Lattice settings ride in ONE settings block under the front matter
	// (lib/core/settings-block.js). The block is asserted to EXIST first: slicing from a marker
	// that is absent read as "nothing there", which let the second half pass vacuously.
	const settingsOf = (md: string) => {
		const at = md.indexOf('<script type="application/lattice-settings">');
		expect(at).toBeGreaterThanOrEqual(0);
		return md.slice(at, md.indexOf('</script>', at));
	};

	it('keeps the fetched logo in the settings block, and still drops a relative one', async () => {
		const PG = (window as unknown as { LatticePlayground: { marp: Record<string, unknown> } }).LatticePlayground;
		PG.marp.withRuntimeScriptsReport = withRuntimeScriptsReport;
		await exportMarp(DECK, 'deck', 'indaco', BASE, { includeAgent: false });
		const md = (await (await bundle()).file('deck/deck.md')?.async('string')) ?? '';
		expect(settingsOf(md)).toContain('logo: assets/logo-acme-mark.svg');
		expect(md).not.toContain('sample:logo-acme-mark.svg');
		expect(md).not.toContain('application/lattice-front-matter');

		blobs = [];
		await exportMarp(DECK.replace('sample:logo-acme-mark.svg', 'brand/mark.svg'), 'deck', 'indaco', BASE, { includeAgent: false });
		const md2 = (await (await bundle()).file('deck/deck.md')?.async('string')) ?? '';
		// Its only Lattice key was the dropped logo, so it carries no block at all — and no `logo:` line
		// anywhere, which is the whole-document check (not a slice that could be empty).
		expect(md2).toMatch(/^marp: true$/m);
		expect(md2).not.toMatch(/^logo:/m);
	});
});

// The Library photos a deck names ride beside it (2026-10-12-library-media-assets.md §6): the caller
// rewrites the source to `assets/<name>.<ext>` and hands the bytes in as `files`.
describe('Markdown and Marp exports carry the photos the deck names', () => {
	const PHOTO = new Uint8Array([1, 2, 3, 4]);

	it('Marp writes the photo bytes at the path the deck names', async () => {
		await exportMarp('# Hi\n\n![](photos/team.jpg)', 'deck', 'indaco', BASE, { includeAgent: false, files: { 'photos/team.jpg': PHOTO } });
		const zip = await bundle();
		expect([...(await zip.file('deck/photos/team.jpg')!.async('uint8array'))]).toEqual([1, 2, 3, 4]);
		expect(await zip.file('deck/deck.md')!.async('string')).toContain('![](photos/team.jpg)');
	});

	it('Markdown stays a bare .md without photos, and becomes a zip with the .md beside them when it has some', async () => {
		await exportMarkdown('# Hi', 'deck');
		expect(blobs[0].type).toMatch(/markdown/);
		blobs = [];
		await exportMarkdown('# Hi\n\n![](photos/team.jpg)', 'deck', { 'photos/team.jpg': PHOTO });
		const zip = await bundle();
		expect(Object.keys(zip.files).filter((p) => !zip.files[p].dir).sort()).toEqual(['deck.md', 'photos/team.jpg']);
		expect(await zip.file('deck.md')!.async('string')).toBe('# Hi\n\n![](photos/team.jpg)');
	});

	// 2026-11-16-markdown-export-is-the-source.md: the `.md` is the deck, byte for byte. It used to carry a 10 KB
	// `<style>` theme dump even for a built-in theme.
	it('Markdown is the deck source byte for byte: no style, no CSS, no comment added', async () => {
		const deck = '---\ntheme: indaco\npagination: true\n---\n\n<!-- _class: title -->\n\n# Kickoff\n\n---\n\n## Plan\n\n- One\n';
		await exportMarkdown(deck, 'deck');
		expect(new TextDecoder().decode(await arrayBuffer(blobs[0]))).toBe(deck);
	});
});

// The engine stylesheet ready for Marp (lib/export/marp-bundle.js MARP_SHEET): the Studio copies the pair the build
// worked out once (staged under export/) when its fingerprints match the served sheet, and works it out itself when not.
describe('exportMarp — the Marp-prepared engine stylesheet', () => {
	const sha = (s: string) => createHash('sha256').update(s).digest('hex');
	const fp = (s: string) => ({ bytes: Buffer.byteLength(s), sha256: sha(s) });
	const PREPARED = 'section{color:var(--fg)}/* from the pair */';
	const LIVE = 'section{color:var(--fg)}/* worked out live */';

	/** Serve the pair (with `source` as the sheet it says it came from), and arm the engine's MARP_SHEET. */
	function arm(source: string) {
		SHIPPED['lattice-marp-min.css'] = PREPARED;
		SHIPPED['lattice-marp-min.json'] = JSON.stringify({ source: fp(source), prepared: fp(PREPARED), fonts: [{ from: 'dist/fonts/a.woff2', to: 'fonts/a.woff2' }] });
		SHIPPED['a.woff2'] = 'A';
		SHIPPED['b.woff2'] = 'B';
		const marp = (window as unknown as { LatticePlayground: { marp: Record<string, unknown> } }).LatticePlayground.marp;
		marp.MARP_SHEET = { from: 'dist/lattice-min.css', prepared: 'dist/lattice-marp-min.css', facts: 'dist/lattice-marp-min.json' };
		marp.prepareMarpSheet = () => ({ css: LIVE, fonts: [{ from: 'dist/fonts/b.woff2', to: 'fonts/b.woff2' }] });
	}
	beforeEach(() => vi.stubEnv('PROD', true));
	afterEach(() => {
		vi.unstubAllEnvs();
		for (const f of ['lattice-marp-min.css', 'lattice-marp-min.json', 'a.woff2', 'b.woff2']) delete SHIPPED[f];
	});

	it('copies the pair when it was built from the sheet it serves', async () => {
		arm(SHIPPED['lattice-min.css']);
		await exportMarp('# Hi', 'deck', 'indaco', BASE, { includeAgent: false });
		const zip = await bundle();
		expect(await zip.file('deck/lattice.css')?.async('string')).toBe(PREPARED);
		expect(zip.file('deck/fonts/a.woff2')).not.toBeNull();
	});

	it('works the sheet out itself on the dev server, which serves lib/ as edited', async () => {
		arm(SHIPPED['lattice-min.css']);
		vi.stubEnv('PROD', false);
		await exportMarp('# Hi', 'deck', 'indaco', BASE, { includeAgent: false });
		expect(await (await bundle()).file('deck/lattice.css')?.async('string')).toBe(LIVE);
	});

	it('works the sheet out itself when the pair is from another build', async () => {
		arm(`${SHIPPED['lattice-min.css']} `);
		await exportMarp('# Hi', 'deck', 'indaco', BASE, { includeAgent: false });
		const zip = await bundle();
		expect(await zip.file('deck/lattice.css')?.async('string')).toBe(LIVE);
		expect(zip.file('deck/fonts/b.woff2')).not.toBeNull();
		expect(zip.file('deck/fonts/a.woff2')).toBeNull();
	});
});
