import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { embedFinishInMarkdown, marpExportNote, withoutStampNonce } from './share-export';

// The source-handoff finish embed (Markdown / Marp share). A saved finish renders
// only from its generated CSS, so the exported copy must carry that CSS inline —
// for a PER-SLIDE finish (`_class: … finish-<slug>`) as well as a deck-wide one.
describe('embedFinishInMarkdown', () => {
	const CSS = 'section.finish.finish-shu { --fin-wash: radial-gradient(circle, red, transparent); }';

	it('embeds the finish CSS as a global <style> after the front matter — PER-SLIDE (no deck-wide class)', () => {
		const src = '---\npalette: indaco\n---\n\n<!-- @meta{layout=title, class=finish-shu} -->\n\n# Hi\n';
		// finishClass is empty (the finish is applied per-slide, not deck-wide).
		const out = embedFinishInMarkdown(src, '', CSS);
		expect(out).toContain('<style>');
		expect(out).toContain('--fin-wash'); // the CSS is inlined
		// the <style> lands right after the closing front-matter fence…
		expect(out.indexOf('<style>')).toBeGreaterThan(out.indexOf('\n---\n'));
		// …and BEFORE the first slide content, so it's a global rule.
		expect(out.indexOf('<style>')).toBeLessThan(out.indexOf('@meta{layout=title, class=finish-shu}'));
		// per-slide: the source's own class line is untouched (no deck-wide class merge).
		expect(out).not.toMatch(/^class:/m);
	});

	it('merges the deck-wide finish class AND strips the now-redundant finish: value', () => {
		const src = '---\nfinish: finish-shu\n---\n\n# Hi\n';
		const out = embedFinishInMarkdown(src, 'finish finish-shu', CSS);
		expect(out).toContain('<style>');
		expect(out).toMatch(/^class:.*\bfinish\b.*\bfinish-shu\b/m); // stamped deck-wide
		// the bare `finish: finish-shu` value is dropped — it names a finish the
		// recipient's register can't resolve (would trip unknown-finish), and the
		// class + embedded CSS already render it.
		expect(out).not.toMatch(/^finish:\s*finish-shu/m);
	});

	it('strips only the NAME: the strength and mask on the same finish: line still reach the recipient', () => {
		// Failing arm: delete the whole line (`writeFrontMatterLine(…, 'finish', null)`) and the recipient's deck renders
		// the finish unrestrained: no finish-40, no finish-clear.
		const require = createRequire(import.meta.url);
		const { finishAxisClassesFromFrontMatter } = require('../../../../lib/core/resolve-finish.js');
		const out = embedFinishInMarkdown('---\npalette: indaco\nfinish: finish-shu 40 clear\n---\n\n# Hi\n', 'finish finish-shu', CSS);
		expect(out).toMatch(/^finish: "?40 clear"?$/m);
		expect(out).not.toMatch(/finish-shu 40/);
		const fm = out.split('\n---\n')[0].replace(/^---\n/, '');
		expect(finishAxisClassesFromFrontMatter(fm)).toEqual(['finish-40', 'finish-clear']);
		// A line that is all name goes whole.
		expect(embedFinishInMarkdown('---\nfinish: finish-shu\n---\n\n# Hi\n', 'finish finish-shu', CSS)).not.toMatch(/^finish:/m);
	});

	it('does not corrupt the sender\u2019s front matter on the way out (#1256)', () => {
		// The worst of the 24 whole-block writers: this one damages the artifact you HAND
		// SOMEONE ELSE. The drawer controls hit your own copy, where Undo is one click away;
		// this one shipped the recipient a silently shredded `.md` and surfaced nothing.
		const rich = ['---', '# legal signed off on this footer', 'palette: indaco', '_class: lead', 'style: |', '  section.title h1 { color: red; }', 'tags: [alpha, beta]', 'finish: finish-shu', '---', '', '# Q4', ''].join('\n');
		const out = embedFinishInMarkdown(rich, 'finish finish-shu', CSS);
		expect(out).toContain('# legal signed off on this footer'); // the YAML comment
		expect(out).toContain('_class: lead');
		expect(out).toContain('style: |');
		expect(out).toContain('  section.title h1 { color: red; }'); // the block scalar's body
		expect(out).toContain('tags: [alpha, beta]');
		expect(out).not.toContain('style: "|"');
		// …and it still did the two jobs it came to do.
		expect(out).toMatch(/^class:.*\bfinish-shu\b/m);
		expect(out).not.toMatch(/^finish:\s*finish-shu/m);
	});

	it('is a no-op when the deck references no saved finish (nothing to embed)', () => {
		const src = '---\npalette: indaco\n---\n\n# Plain\n';
		expect(embedFinishInMarkdown(src, '', undefined)).toBe(src);
		expect(embedFinishInMarkdown(src, '', '')).toBe(src);
	});

	it('embeds combined CSS for multiple per-slide finishes', () => {
		const combined = `${CSS}\n\nsection.finish.finish-oct { --fin-texture: none; }`;
		const src = '---\npalette: indaco\n---\n\n<!-- @meta{class=a finish-shu} -->\n\n# A\n\n---\n\n<!-- @meta{class=b finish-oct} -->\n\n# B\n';
		const out = embedFinishInMarkdown(src, '', combined);
		expect(out).toContain('finish-shu');
		expect(out).toContain('finish-oct'); // both finishes' CSS present
	});
});

// ── The export path must ask for KaTeX's faces itself ────────────────────────────
//
// The KaTeX faces are stripped from the registered base theme until something asks for
// them (2026-08-17 loading audit §9.6). The EXPORT path composes from that SAME registered
// base — `renderMarkdown` → `ThemeStore.cssFor` → `byName.get('lattice')` — so if it does
// not ask, an exported PDF/PPTX/player can carry math laid out in FALLBACK metrics. That is
// a change to exported artifact BYTES, which CLAUDE.md makes a stop-and-show gate, and it
// must not depend on a live preview having happened to warm the faces first.
//
// The trio's red team found this gap by reading the call graph; this pins it.
describe('buildDeckRender — KaTeX faces on the export path', () => {
	const options = { themeBase: '/palettes/', engineUrl: '/e.js', runtimeUrl: '/r.js' } as never;

	async function exportWith(source: string) {
		const ensurePluginFaces = vi.fn(async () => {});
		// `ensureReady` throws without the engine global, which would short-circuit the
		// theme handshake this test is about.
		(window as unknown as { LatticePlayground: unknown }).LatticePlayground = {
			addThemes: () => {},
			hasTheme: () => true,
		};
		vi.resetModules();
		vi.doMock('@/lib/theme-fetch', () => ({
			createThemeFetcher: () => ({
				ensure: async () => {},
				ensureBase: async () => {},
				ensurePluginFaces,
				pluginFacesActive: () => '',
				fetch: async () => '',
				has: () => true,
			}),
		}));
		vi.doMock('@/lib/load-engine', () => ({ ensureEngine: async () => {} }));
		vi.doMock('@/lib/render-engine', () => ({ renderMarkdown: async () => ({ html: '<section></section>', css: '' }) }));
		vi.doMock('@/playground/font-embed.js', () => ({ previewFontFaceCss: () => '' }));
		const mod = await import('./share-export');
		try {
			await mod.buildDeckRender(options, source, 'cuoio', 'light');
		} catch {
			/* the engine stubs are partial — we assert the theme handshake, not the render */
		}
		delete (window as unknown as { LatticePlayground?: unknown }).LatticePlayground;
		return ensurePluginFaces;
	}

	it('ensures the faces when the deck contains math', async () => {
		const ensurePluginFaces = await exportWith('# Title\n\nInline $E = mc^2$ here.\n');
		expect(ensurePluginFaces).toHaveBeenCalled();
	});

	it('does NOT ensure them for a deck with no math — the export pays nothing extra', async () => {
		const ensurePluginFaces = await exportWith('# Title\n\nNo math at all, just prose.\n');
		expect(ensurePluginFaces).not.toHaveBeenCalled();
	});
});

// The Export-to-Marp toast: what the bundle left out, what its HTML list refuses, and an open <title>.
describe('marpExportNote', () => {
	const none = { scripts: 0, handlers: 0, urls: 0 };
	it('says nothing when nothing was left out', () => {
		expect(marpExportNote(none)).toBeUndefined();
		expect(marpExportNote({ ...none, refused: { tags: {}, attrs: {}, unclosed: [] } })).toBeUndefined();
	});
	it('names the stripped script, the refused HTML and an unclosed <title>', () => {
		const note = marpExportNote({ scripts: 1, handlers: 0, urls: 0, refused: { tags: { iframe: 1 }, attrs: { 'span[data-foo]': 1 }, unclosed: ['title'] } });
		expect(note).toContain("it left out the deck's own script (1 piece)");
		expect(note).toContain('marp-cli will show <iframe> as text and drop span[data-foo]');
		expect(note).toContain('the deck leaves a <title> open, so the slides after it show as text');
	});
	it('counts the equations the export could not typeset', () => {
		expect(marpExportNote({ ...none, math: { failed: 1 } })).toBe('1 equation could not be typeset and shows as TeX');
		expect(marpExportNote({ ...none, math: { failed: 3 } })).toBe('3 equations could not be typeset and show as TeX');
	});
	it('reports an escaped deck on its own', () => {
		expect(marpExportNote({ ...none, escaped: true, refused: { tags: { iframe: 1 } } })).toMatch(/shows all of it as text/);
	});
});

describe('savedLooksNote (2026-11-16-markdown-export-is-the-source.md)', () => {
	it('says nothing for a deck that uses only shipped looks', async () => {
		const { savedLooksNote } = await import('./share-export');
		expect(savedLooksNote({})).toBeUndefined();
		expect(savedLooksNote({ components: [] })).toBeUndefined();
	});
	it('names each saved look the .md leaves out, and points at .lattice', async () => {
		const { savedLooksNote } = await import('./share-export');
		const note = savedLooksNote({ theme: 'brand', finish: true, components: ['mybox'] });
		expect(note).toContain('the saved theme “brand”, a saved finish and the saved component “mybox”');
		expect(note).toContain('.lattice');
	});
});

describe('the code-package stamp an export writes (#3292)', () => {
	it('drops the per-page nonce wherever it sits in the extra CSS, so a reload exports the same text', async () => {
		const { setCodePackages, codePackagesStamp } = await import('@/lib/code-packages/entry');
		const { approvalsInStamp } = await import('@/lib/code-packages/door');
		await setCodePackages([{ name: 'acme', code: 'function t(s){return s.html}\nexport { t as default };\n' }]);
		const stamp = codePackagesStamp();
		const nonce = /^\/\* lattice code packages ([0-9a-z]+): /.exec(stamp)?.[1] as string;
		expect(nonce).toBeTruthy();
		// The stamp rides after a Library component's CSS and a finish, as in the Studio's extra CSS.
		const extra = `.card { color: red }\n\n${stamp}`;
		const written = withoutStampNonce(extra);
		expect(written).toMatch(/\/\* lattice code packages: acme@[0-9a-f]{16}- \*\//);
		expect(written).not.toContain(nonce);
		expect(withoutStampNonce(extra.replace(nonce, 'zz9'))).toBe(written);
		// A written stamp is never this page's stamp, so a file read back cannot narrow a preview.
		expect(approvalsInStamp(written)).toBeNull();
		await setCodePackages([]);
	});

	it('leaves CSS with no stamp as it is', () => {
		expect(withoutStampNonce('')).toBe('');
		expect(withoutStampNonce('.a { color: red }')).toBe('.a { color: red }');
	});
});

// The bound on the first stretch of a Webpage export (followups.d/3457): a step that never answers ends in an error
// naming it, and the progress log records each step's start and end.
describe('exportStep', () => {
	const clock = () => 0;

	it('passes the step’s value through and logs its start and end', async () => {
		const { exportStep } = await import('./share-export');
		const log = vi.spyOn(console, 'info').mockImplementation(() => {});
		await expect(exportStep('load the theme', async () => 'indaco', clock)).resolves.toBe('indaco');
		expect(log.mock.calls.map((c) => c[0])).toEqual(['lattice export +0 ms: load the theme: started', 'lattice export +0 ms: load the theme: done']);
		log.mockRestore();
	});

	it('rejects with an error naming the step when the step never answers', async () => {
		const { exportStep, ExportStepTimeoutError, EXPORT_STEP_MS } = await import('./share-export');
		vi.useFakeTimers();
		const log = vi.spyOn(console, 'info').mockImplementation(() => {});
		try {
			const stalled = exportStep('load the theme', () => new Promise<never>(() => {}), clock);
			const caught = stalled.catch((e: unknown) => e);
			await vi.advanceTimersByTimeAsync(EXPORT_STEP_MS - 1);
			expect(vi.getTimerCount(), 'still waiting one millisecond before the bound').toBe(1);
			await vi.advanceTimersByTimeAsync(1);
			const e = (await caught) as InstanceType<typeof ExportStepTimeoutError>;
			expect(e).toBeInstanceOf(ExportStepTimeoutError);
			expect(e.step).toBe('load the theme');
			expect(e.message).toMatch(/^the step “load the theme” did not finish within 60 s, so the export stopped\./);
			expect(log.mock.calls.at(-1)?.[0]).toMatch(/load the theme: failed/);
		} finally {
			log.mockRestore();
			vi.useRealTimers();
		}
	});

	it('passes a step’s own failure through unchanged and clears its timer', async () => {
		const { exportStep } = await import('./share-export');
		vi.useFakeTimers();
		const log = vi.spyOn(console, 'info').mockImplementation(() => {});
		try {
			const boom = new Error('theme indaco (500)');
			await expect(exportStep('load the theme', () => Promise.reject(boom), clock)).rejects.toBe(boom);
			expect(vi.getTimerCount(), 'no bound left running').toBe(0);
		} finally {
			log.mockRestore();
			vi.useRealTimers();
		}
	});
});
