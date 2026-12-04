import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deckFenceTags, fenceAdvice, fenceGroups, type HljsManifest, highlightLanguageFor, hljsOptions, isEngineFence, LATTICE_FENCES, latticeFencesCovered, PLAIN_FENCE, resolveFenceTag } from './fence-catalog';

// A stand-in manifest: lazy grammars with aliases, and the bundled shell grammar. Small on
// purpose — the REAL manifest is exercised by the last block, which reads the built
// file when it is there.
const MANIFEST: HljsManifest = {
	languages: {
		powershell: { file: 'powershell.js', bytes: 100 },
		dockerfile: { file: 'dockerfile.js', bytes: 100, requires: ['bash'] },
		javascript: { file: 'javascript.js', bytes: 100 },
		python: { file: 'python.js', bytes: 100 },
		shell: { file: 'shell.js', bytes: 100 },
	},
	aliases: { ps1: 'powershell', pwsh: 'powershell', docker: 'dockerfile', js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', py: 'python', gyp: 'python', console: 'shell', shellsession: 'shell' },
	bundled: { bash: ['sh', 'zsh'] },
};

describe('the Lattice group', () => {
	it('carries every engine sub-language, and each one is named for what it draws', () => {
		// The Insert menu's fences first, in its order (each plugin's `insert.order`), then the rest.
		expect(LATTICE_FENCES.map((f) => f.tag)).toEqual(['mermaid', 'math', 'functionplot', 'anima']);
		for (const f of LATTICE_FENCES) {
			expect(f.label).toBeTruthy();
			expect(f.highlight, `${f.tag} must declare the grammar that colors it`).toBeTruthy();
		}
	});

	it('covers every fence the LFM grammar registry declares', () => {
		// The direction that matters: a fourth engine fence cannot ship without the
		// picker learning it. The reverse holds too since `anima` joined the registry —
		// the body pin below asserts the two sets are equal.
		const grammarPath = path.resolve(__dirname, '../../../../dist/docs/grammar.json');
		if (!fs.existsSync(grammarPath)) return; // dist is generated, not committed
		const grammar = JSON.parse(fs.readFileSync(grammarPath, 'utf8')) as { fences?: Record<string, { deprecatedAliases?: string[] }> };
		const tags = Object.keys(grammar.fences || {});
		expect(tags.length).toBeGreaterThan(0);
		expect(latticeFencesCovered(tags)).toEqual([]);
		// The deprecated spellings resolve too, or a deck written before the rename
		// would show a language the picker cannot name.
		for (const [, spec] of Object.entries(grammar.fences || {})) {
			for (const alias of spec.deprecatedAliases || []) expect(isEngineFence(alias)).toBe(true);
		}
	});

	it('knows which fences the engine renders into a figure', () => {
		expect(isEngineFence('mermaid')).toBe(true);
		expect(isEngineFence('latticeplot')).toBe(true); // the deprecated alias of functionplot
		expect(isEngineFence('javascript')).toBe(false);
	});

	it('colors an engine fence through its BODY grammar', () => {
		// Rendered-into-a-figure is not the same question as how the SOURCE is colored, and
		// conflating them is what left a mermaid fence flat in Compose while the js fence
		// beside it was colored (reported from a real iPhone).
		expect(highlightLanguageFor('mermaid')).toBe('mermaid'); // our own hljs grammar
		expect(highlightLanguageFor('anima')).toBe('json');
		expect(highlightLanguageFor('functionplot')).toBe('json');
		expect(highlightLanguageFor('latticeplot')).toBe('json'); // the deprecated alias too
		// An ordinary language is its own grammar, normalized.
		expect(highlightLanguageFor('JS {highlight=1}')).toBe('js');
		expect(highlightLanguageFor('')).toBe('');
	});

	it('agrees with the LFM grammar registry about each fence body', () => {
		const grammarPath = path.resolve(__dirname, '../../../../dist/docs/grammar.json');
		if (!fs.existsSync(grammarPath)) return;
		const grammar = JSON.parse(fs.readFileSync(grammarPath, 'utf8')) as { fences?: Record<string, { body?: string }> };
		// The COUNT first: a loop over an empty or short registry passes without checking
		// anything, and that is how `anima` sat outside this pin while the decision doc
		// said the map matched the registry for all three fences.
		const entries = Object.entries(grammar.fences || {});
		expect(entries.map(([tag]) => tag).sort()).toEqual(LATTICE_FENCES.map((f) => f.tag).sort());
		let checked = 0;
		for (const [tag, spec] of entries) {
			expect(spec.body, `${tag} must declare its body grammar`).toBeTruthy();
			expect(highlightLanguageFor(tag), tag).toBe(spec.body);
			checked++;
		}
		expect(checked).toBe(LATTICE_FENCES.length);
	});
});

describe('the starter an engine fence is inserted with', () => {
	const starter = (tag: string) => LATTICE_FENCES.find((f) => f.tag === tag)?.starter ?? '';

	it('exists for the fences a starter can make work on their own, and for no other', () => {
		expect(LATTICE_FENCES.filter((f) => f.starter).map((f) => f.tag).sort()).toEqual(['functionplot', 'math', 'mermaid']);
		// An empty Anima scene draws nothing, so it has none: scenes come from the scene library.
		expect(starter('anima')).toBe('');
	});

	it('is the body grammar the fence declares: JSON for a plot, a Mermaid flowchart, TeX', () => {
		expect(() => JSON.parse(starter('functionplot'))).not.toThrow();
		expect(JSON.parse(starter('functionplot')).data[0].fn).toBeTruthy();
		expect(starter('mermaid')).toMatch(/^flowchart (LR|TD)\n/);
		expect(starter('math').trim().length).toBeGreaterThan(0);
	});

	it('never holds a fence line, which would end the fence it is written into', () => {
		for (const f of LATTICE_FENCES) expect(f.starter ?? '', f.tag).not.toMatch(/^ {0,3}(`{3,}|~{3,})/m);
	});
});

describe('resolving a tag', () => {
	it('follows aliases on both halves of the manifest', () => {
		expect(resolveFenceTag('ps1', MANIFEST)?.tag).toBe('powershell'); // lazy, via `aliases`
		expect(resolveFenceTag('js', MANIFEST)?.tag).toBe('javascript'); // lazy, via `aliases`
		expect(resolveFenceTag('sh', MANIFEST)?.tag).toBe('bash'); // bundled, scanned
		expect(resolveFenceTag('python', MANIFEST)?.tag).toBe('python');
	});

	it('normalizes case and marp attribute syntax, the way markdown-it does', () => {
		expect(resolveFenceTag('JS', MANIFEST)?.tag).toBe('javascript');
		expect(resolveFenceTag('js {highlight=1,3}', MANIFEST)?.tag).toBe('javascript');
	});

	it('answers null for a tag nothing knows, which is not an error', () => {
		expect(resolveFenceTag('klingon', MANIFEST)).toBeNull();
		expect(resolveFenceTag('', MANIFEST)).toBeNull();
	});

	it('gives the engine row for mermaid even though hljs also has a grammar for it', () => {
		const withMermaid = { ...MANIFEST, languages: { ...MANIFEST.languages, mermaid: { file: 'mermaid.js', bytes: 1 } } };
		expect(resolveFenceTag('mermaid', withMermaid)?.label).toBe('Diagram');
		expect(hljsOptions(withMermaid).some((o) => o.tag === 'mermaid')).toBe(false);
	});
});

describe('the picker model', () => {
	const DECK = ['# One', '', '```powershell', 'Get-Item', '```', '', '```mermaid', 'graph LR', '```', '', '```klingon', 'nuqneH', '```'].join('\n');

	it('reads the deck s own tags in first-appearance order', () => {
		expect(deckFenceTags(DECK)).toEqual(['powershell', 'mermaid', 'klingon']);
	});

	it('groups Lattice first, then this deck, then everything else — with no row twice', () => {
		const groups = fenceGroups({ source: DECK, manifest: MANIFEST });
		expect(groups.map((g) => g.key)).toEqual(['lattice', 'deck', 'all']);
		// `mermaid` is already in the Lattice group, so the deck group does not repeat it.
		expect(groups[1].options.map((o) => o.tag)).toEqual(['powershell', 'klingon']);
		const all = groups.flatMap((g) => g.options.map((o) => o.tag));
		expect(new Set(all).size).toBe(all.length);
	});

	it('says so when the deck uses a tag no grammar knows, instead of showing it bare', () => {
		const deck = fenceGroups({ source: DECK, manifest: MANIFEST })[1];
		expect(deck.options.find((o) => o.tag === 'klingon')?.note).toMatch(/uncolored/);
	});

	it('offers plain text as a choice, not as an absence', () => {
		const groups = fenceGroups({ source: '', manifest: MANIFEST });
		expect(groups.find((g) => g.key === 'all')?.options[0]).toEqual(PLAIN_FENCE);
	});

	it('filters every group once the query is a real search', () => {
		const groups = fenceGroups({ source: DECK, manifest: MANIFEST, query: 'py' });
		const tags = groups.flatMap((g) => g.options.map((o) => o.tag));
		expect(tags).toContain('python'); // matched by its `py` alias
		expect(tags).not.toContain('mermaid'); // the Lattice group is filtered too
	});

	it('caps the long group so the picker never renders 192 rows at once', () => {
		const big: HljsManifest = { languages: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`lang${i}`, { file: 'x', bytes: 1 }])), aliases: {}, bundled: {} };
		expect(fenceGroups({ manifest: big }).find((g) => g.key === 'all')?.options.length).toBe(40);
	});

	it('survives a manifest that has not loaded', () => {
		const groups = fenceGroups({ source: DECK, manifest: null });
		expect(groups.find((g) => g.key === 'lattice')?.options.length).toBe(LATTICE_FENCES.length);
		expect(groups.find((g) => g.key === 'all')?.options).toEqual([PLAIN_FENCE]);
	});
});

describe('coaching', () => {
	const SCRIPT = 'set -euo pipefail\nfor f in *.md; do\n  echo "$f"\ndone';
	const SESSION = '$ npm run build\nbuild OK';

	it('names the script-tagged-as-session mix-up and the fix', () => {
		const advice = fenceAdvice('shell', SCRIPT, MANIFEST);
		expect(advice).toMatch(/terminal-session/);
		expect(advice).toMatch(/`bash`/);
	});

	it('stays quiet on a real captured session', () => {
		expect(fenceAdvice('shell', SESSION, MANIFEST)).toBeNull();
	});

	it('stays quiet on an engine sub-language — it is rendered, not colored', () => {
		expect(fenceAdvice('mermaid', 'graph LR', MANIFEST)).toBeNull();
		expect(fenceAdvice('anima', '{"scenes":[]}', MANIFEST)).toBeNull();
	});

	it('warns on a tag with no grammar, and on no tag at all', () => {
		expect(fenceAdvice('klingon', 'nuqneH', MANIFEST)).toMatch(/No grammar/);
		expect(fenceAdvice('', 'x', MANIFEST)).toMatch(/Untagged/);
	});

	it('says nothing rather than guessing before the catalog loads', () => {
		expect(fenceAdvice('klingon', 'nuqneH', null)).toBeNull();
	});
});

describe('against the real built manifest', () => {
	const manifestPath = path.resolve(__dirname, '../../../public/playground/hljs/index.json');
	it('offers all 192 grammars the renderer actually carries', () => {
		if (!fs.existsSync(manifestPath)) return; // built artifact, gitignored
		const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as HljsManifest;
		expect(Object.keys(manifest.bundled || {})).toEqual(['bash']);
		// The count the picker can offer = lazy + bundled, minus the engine rows it hides.
		const options = hljsOptions(manifest);
		expect(options.length).toBeGreaterThan(180);
		// The tags our own decks use all resolve — the picker can name every fence we ship.
		for (const tag of ['js', 'javascript', 'python', 'bash', 'sh', 'css', 'yaml', 'html', 'powershell', 'console']) {
			expect(resolveFenceTag(tag, manifest), tag).not.toBeNull();
		}
	});
});
