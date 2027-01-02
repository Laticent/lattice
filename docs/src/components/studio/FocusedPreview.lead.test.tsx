import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDeckIndex, type DeckIndex, deckOutliner } from '@/lib/deck-outline';
import { createFocusHub, type FocusHub, type Scheduler } from '@/lib/fuoco/hub';
import { unitText } from '@/lib/fuoco/outline';
import { frontMatterBlock } from '../../lib/front-matter';
import { SLIDE_SEP } from './deck-ops';
import { FocusedPreview } from './FocusedPreview';
import { hasDrawnFence } from './slide-thumb';

// THE LEAD (FocusedPreview.tsx; engineering/decisions/2026-12-22-preview-from-hub.md): the preview draws the hub's text on
// the hub's frame lane, before the shell's transition commits it, only when every input is the one the shell would hand
// it for that text. These tests drive the real hub and the real deck outliner; only the renderer is a spy. Each
// `renderInto` call is checked for the one thing a lead must never do: pair a text with a slide index, count or slide
// text from another text (`consistent`).

const { renderInto, renderer } = vi.hoisted(() => {
	const spy = vi.fn((..._a: unknown[]) => Promise.resolve({ ok: true, slides: 1, error: null as string | null }));
	const noop = () => {};
	// Ready at once, never themed, never scaled: a renderer whose only behavior is the spy.
	return { renderInto: spy, renderer: { renderInto: spy, ready: () => true, whenReady: async () => {}, onThemeChange: () => noop, scaleFrame: noop, prefetchTheme: noop, dispose: noop } };
});
vi.mock('@/playground/single-slide-render', () => ({ createSingleSlideRenderer: () => renderer }));

const opts = { themeBase: '', runtimeUrl: '', engineUrl: '' };
const FM = '---\nmarp: true\npalette: cuoio\n---\n\n';
const deck = (...slides: string[]) => FM + slides.join('\n\n---\n\n');
const D0 = deck('# One\n\nAlpha.', '# Two\n\nBeta.', '# Three\n\nGamma.');
/** D0 with `extra` typed after "Beta" (slide 2). */
const typed = (extra: string) => D0.replace('Beta', `Beta${extra}`);

type Call = { sample: string; slideIndex: number; slideCount: number; slideMarkdown: string; drawn: boolean; palette?: string };
const calls = (): Call[] =>
	renderInto.mock.calls.map((c) => {
		const bag = c[7] as { slideIndex: number; slideCount: number; slideMarkdown: string };
		return { sample: c[1] as string, drawn: c[2] as boolean, palette: c[3] as string | undefined, slideIndex: bag.slideIndex, slideCount: bag.slideCount, slideMarkdown: bag.slideMarkdown };
	});
/** The render is one text's: its slide text, index and count all come from the deck it draws. */
function consistent(c: Call): boolean {
	const ix = buildDeckIndex(c.sample);
	return c.slideCount === ix.units.length && c.slideMarkdown === frontMatterBlock(c.sample) + unitText(ix, c.slideIndex);
}

/** What the shell hands the preview for `text` under the full lens (StudioShell.tsx: `slides`, `useLensEditorSample`,
 *  `editorSlideAlone`, `editorDrawn`), focused on full-deck chunk `at`. */
function shell(text: string, at: number) {
	const index: DeckIndex = buildDeckIndex(text);
	const slides = index.units.map((_, i) => unitText(index, i));
	const fm = frontMatterBlock(text);
	const sample = fm + slides.join(SLIDE_SEP);
	return { index, viewChunks: slides.map((_, i) => i), viewIndex: at, paneMod: null, slideText: slides[at], sample, slideMarkdown: fm + slides[at], slideCount: slides.length, drawn: hasDrawnFence(sample), source: text, fm, frontMatter: fm };
}

function manualScheduler() {
	const frames: Array<() => void> = [];
	const s: Scheduler & { drain(): void } = {
		frame: (cb) => void frames.push(cb),
		idle: () => {},
		drain: () => {
			for (const cb of frames.splice(0)) cb();
		},
	};
	return s;
}

const flushAll = () =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(300);
	});

/** A Studio in miniature: a hub, the editor's trailing emissions (`echoes`), and the shell's committed props. */
async function studio(o: { lead?: boolean; at?: number; paneCounts?: number[] } = {}) {
	const sch = manualScheduler();
	const hub: FocusHub = createFocusHub({ outliner: deckOutliner, scheduler: sch });
	let echoes: string[] = [];
	const lead = o.lead === false ? undefined : () => echoes.at(-1);
	let palette = 'cuoio';
	let props = shell(D0, o.at ?? 1);
	hub.update(D0);
	hub.go('test', { unitIndex: o.at ?? 1 });
	sch.drain();
	const view = render(<FocusedPreview hub={hub} {...props} lead={lead} paletteOverride={palette} paneCounts={o.paneCounts} options={opts} focused coalesce aria-label="p" />);
	const rerender = () => view.rerender(<FocusedPreview hub={hub} {...props} lead={lead} paletteOverride={palette} paneCounts={o.paneCounts} options={opts} focused coalesce aria-label="p" />);
	await flushAll();
	renderInto.mockClear();
	return {
		hub,
		/** The hub's next frame. */
		async frame() {
			await act(async () => sch.drain());
			await flushAll();
		},
		/** The editor applies a keystroke: it feeds the hub and queues the shell's transition (StudioShell `setSourceFromEditor`). */
		async key(text: string) {
			echoes.push(text);
			hub.update(text, { by: 'markdown' });
			await act(async () => sch.drain());
			await flushAll();
		},
		/** A keystroke's frame alone: what runs before the browser paints the letter. */
		async keyFrame(text: string) {
			echoes.push(text);
			hub.update(text, { by: 'markdown' });
			await act(async () => sch.drain());
		},
		/** The shell's transition commits `text`. An older echo (the editor is ahead: not paired) renders as the shell does
		 *  then: `deckIndex` skips the hub update and reads the hub's NEWER outline, so the slides, the sample and the index
		 *  are the hub's text while `source` and `fm` are the older one (StudioShell.tsx `deckIndex`). */
		async commit(text: string, at = o.at ?? 1) {
			const stale = text !== echoes.at(-1) && echoes.includes(text);
			props = stale ? { ...shell(hub.outline()?.source ?? text, at), source: text, fm: frontMatterBlock(text) } : shell(text, at);
			rerender();
			await flushAll();
		},
		/** A writer that is not typing (a deck switch, a load, an undo): it clears the echoes first and commits at once. */
		async write(text: string, at = 0) {
			echoes = [];
			hub.update(text, { by: 'shell' });
			props = shell(text, at);
			rerender();
			await act(async () => sch.drain());
			await flushAll();
		},
		async palette(p: string) {
			palette = p;
			rerender();
			await flushAll();
		},
	};
}

beforeEach(() => {
	vi.useFakeTimers();
	renderInto.mockReset();
	renderInto.mockImplementation(() => Promise.resolve({ ok: true, slides: 1, error: null }));
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe('FocusedPreview — the lead', () => {
	it('draws a keystroke from the hub before the shell commits it, with the inputs the shell would hand it, and the commit draws nothing more', async () => {
		const s = await studio();
		const t = typed('x');
		await s.key(t);
		expect(calls()).toHaveLength(1);
		const want = shell(t, 1);
		expect(calls()[0]).toEqual({ sample: want.sample, slideIndex: 1, slideCount: want.slideCount, slideMarkdown: want.slideMarkdown, drawn: want.drawn, palette: 'cuoio' });
		await s.commit(t);
		expect(calls(), 'the catch-up commit is the render the lead already drew').toHaveLength(1);
	});

	it('the frame that shows the letter does not draw the preview: the draw comes after it', async () => {
		const s = await studio();
		await s.keyFrame(typed('x'));
		expect(calls(), 'the preview drew inside the letter\'s own frame').toHaveLength(0);
		await flushAll();
		expect(calls().map((c) => c.sample)).toEqual([shell(typed('x'), 1).sample]);
	});

	it('a commit that lands between the letter\'s frame and the draw leaves one draw, not two', async () => {
		const s = await studio();
		const t = typed('x');
		await s.keyFrame(t);
		await s.commit(t);
		expect(calls().map((c) => c.sample)).toEqual([shell(t, 1).sample]);
	});

	it('a preview that leaves before the draw does not draw', async () => {
		const s = await studio();
		await s.keyFrame(typed('x'));
		cleanup();
		await flushAll();
		expect(calls()).toHaveLength(0);
	});

	describe('where the browser has task priorities', () => {
		type Posted = { fn: () => void; priority?: string; signal?: AbortSignal };
		let posted: Posted[];
		beforeEach(() => {
			posted = [];
			vi.stubGlobal('scheduler', {
				postTask: (fn: () => void, o: { priority?: string; signal?: AbortSignal }) => {
					posted.push({ fn, ...o });
					return new Promise<void>((_, reject) => o.signal?.addEventListener('abort', () => reject(new DOMException('canceled', 'AbortError'))));
				},
			});
		});
		afterEach(() => void vi.unstubAllGlobals());
		const live = () => posted.filter((p) => !p.signal?.aborted);

		it('the draw asks to run ahead of the shell\'s render', async () => {
			const s = await studio();
			await s.keyFrame(typed('x'));
			expect(live().map((p) => p.priority)).toEqual(['user-blocking']);
			expect(calls()).toHaveLength(0);
			await act(async () => live()[0].fn());
			await flushAll();
			expect(calls().map((c) => c.sample)).toEqual([shell(typed('x'), 1).sample]);
		});

		it('a key that finds the last draw still waiting draws in its own frame, so a held key keeps the slide moving', async () => {
			const s = await studio();
			await s.keyFrame(typed('x'));
			await s.keyFrame(typed('xx'));
			expect(live(), 'the first key\'s draw still waits').toHaveLength(0);
			expect(calls().map((c) => c.sample)).toEqual([shell(typed('xx'), 1).sample]);
			await s.keyFrame(typed('xxx'));
			expect(calls(), 'the key after it waits for its frame to paint again').toHaveLength(1);
			await s.keyFrame(typed('xxxx'));
			expect(calls().at(-1)?.sample).toBe(shell(typed('xxxx'), 1).sample);
		});

		it('leaving cancels a draw still waiting', async () => {
			const s = await studio();
			await s.keyFrame(typed('x'));
			expect(live()).toHaveLength(1);
			cleanup();
			await flushAll();
			expect(live()).toHaveLength(0);
			expect(calls()).toHaveLength(0);
		});
	});

	it('a paste and a run of keys each draw from the hub', async () => {
		const s = await studio();
		await s.key(typed(' pasted\n\nA whole paragraph.'));
		await s.key(typed(' pasted\n\nA whole paragraph!'));
		expect(calls().map((c) => c.sample)).toEqual([shell(typed(' pasted\n\nA whole paragraph.'), 1).sample, shell(typed(' pasted\n\nA whole paragraph!'), 1).sample]);
		expect(calls().every(consistent)).toBe(true);
	});

	for (const [what, text] of [
		['makes a slide', D0.replace('Beta.', 'Beta.\n\n---\n\n# New')],
		['removes a slide', D0.replace('\n\n---\n\n# Three', '\n\n# Three')],
		['splits a heading in ANOTHER slide', D0.replace('Gamma.', 'Gamma.\n\n## Gamma b')],
		['edits the front matter', D0.replace('palette: cuoio', 'palette: onyx')],
		['adds a pane slide', D0.replace('Beta.', 'Beta.\n\n<!-- pane: right -->\n\nMore.')],
	] as const) {
		it(`a key that ${what} waits for the shell's commit, which draws one consistent render`, async () => {
			const s = await studio();
			await s.key(text);
			expect(calls(), 'no lead render').toHaveLength(0);
			await s.commit(text);
			expect(calls()).toHaveLength(1);
			expect(calls()[0].sample).toBe(shell(text, 1).sample);
			expect(calls().every(consistent)).toBe(true);
		});
	}

	it('a focus that moved off the shown slide waits for the commit', async () => {
		const s = await studio();
		await act(async () => s.hub.go('test', { unitIndex: 2 }));
		await s.key(typed('x'));
		expect(calls().filter((c) => c.sample.includes('Betax')), 'the typed text waits for the commit').toHaveLength(0);
		expect(calls().every(consistent)).toBe(true);
	});

	it('NO ROLLBACK: a trailing commit of an older text never draws over a newer lead render', async () => {
		const s = await studio();
		const t1 = typed('1');
		const t2 = typed('12');
		await s.key(t1);
		await s.key(t2);
		await s.commit(t1); // the transition for t1 lands while the editor is at t2
		await s.commit(t2);
		expect(calls().map((c) => c.sample)).toEqual([shell(t1, 1).sample, shell(t2, 1).sample]);
	});

	it('NO ROLLBACK past a failed gate: a trailing commit of another shape waits, and the paired commit draws the newest text', async () => {
		const s = await studio();
		const t1 = typed('1');
		const t2 = t1.replace('Gamma.', 'Gamma.\n\n---\n\n# Four'); // gated: a new slide
		const t3 = t2.replace('Beta1', 'Beta13');
		await s.key(t1);
		await s.key(t2);
		await s.key(t3);
		await s.commit(t2); // older than the editor, and of another shape than the lead's t1
		expect(calls().map((c) => c.sample), 'the lead t1 stands; t2 neither draws nor pairs with t1').toEqual([shell(t1, 1).sample]);
		await s.commit(t3);
		expect(calls().map((c) => c.sample)).toEqual([shell(t1, 1).sample, shell(t3, 1).sample]);
		expect(calls().every(consistent)).toBe(true);
	});

	// A burst that ends on a gated key, with or without a trailing commit first. The trailing commit already carries the
	// new shape (the shell renders the hub's newer outline), so the paired commit after it changes no input at all.
	for (const [what, gate, trailing] of [
		['a burst that ends on a gated key', ['Beta1.', 'Beta1.\n\n---\n\n# New'], false],
		['a trailing commit that already carried the new shape', ['Gamma.', 'Gamma.\n\n---\n\n# New'], true],
	] as const) {
		it(`CATCHES UP after ${what}: the last render is the final text`, async () => {
			const s = await studio();
			const t1 = typed('1');
			const t2 = t1.replace(gate[0], gate[1]);
			await s.key(t1);
			await s.key(t2);
			if (trailing) await s.commit(t1);
			await s.commit(t2);
			expect(calls().at(-1)?.sample).toBe(shell(t2, 1).sample);
			expect(calls().every(consistent)).toBe(true);
		});
	}

	it('only the change trigger skips: a trigger that is not typing still renders after a lead render', async () => {
		const s = await studio();
		const t = typed('x');
		await s.key(t);
		await s.commit(t);
		const n = calls().length;
		for (const name of ['feybon:preview-images-ready', 'feybon:measured-split-ready']) {
			await act(async () => {
				for (const el of Array.from(document.querySelectorAll('*'))) el.dispatchEvent(new Event(name));
			});
			await flushAll();
		}
		await act(async () => {
			window.dispatchEvent(new Event('feybon:plugin-defaults'));
		});
		await flushAll();
		expect(calls().length, 'images ready, measured split ready and plugin defaults each draw').toBe(n + 3);
	});

	it('a writer that is not typing wins at once over a held lead text (a deck switch)', async () => {
		const s = await studio();
		await s.key(typed('1'));
		const other = deck('# Elsewhere\n\nAnother deck.');
		await s.write(other, 0);
		expect(calls().at(-1)?.sample).toBe(shell(other, 0).sample);
		expect(calls().every(consistent)).toBe(true);
	});

	it('a theme change while the lead text stands still draws, with the lead text', async () => {
		const s = await studio();
		const t1 = typed('1');
		await s.key(t1);
		await s.key(typed('12'));
		await s.commit(t1); // trailing
		await s.palette('onyx');
		expect(calls().at(-1)).toMatchObject({ sample: shell(typed('12'), 1).sample, palette: 'onyx' });
	});

	it('a lead render that fails does not hide the next render of the same text', async () => {
		const s = await studio();
		renderInto.mockImplementationOnce(() => Promise.resolve({ ok: false, slides: 0, error: 'boom' }));
		const t = typed('x');
		await s.key(t);
		await s.commit(t);
		expect(calls().map((c) => c.sample)).toEqual([shell(t, 1).sample, shell(t, 1).sample]);
	});

	it('no lead where the shell passes none (a reader lens, a live session, local components), or with pane slides', async () => {
		for (const o of [{ lead: false }, { paneCounts: [1, 2, 1] }]) {
			const s = await studio(o);
			await s.key(typed('x'));
			expect(calls(), JSON.stringify(o)).toHaveLength(0);
			cleanup();
		}
	});

	it('a hub text the editor did not emit (another panel\'s write, an older echo) waits for the shell', async () => {
		const s = await studio();
		await act(async () => {
			s.hub.update(typed('elsewhere'), { by: 'sync' });
		});
		await s.key(typed('1'));
		await act(async () => {
			s.hub.update(typed('elsewhere'), { by: 'sync' }); // the hub moves past the editor's newest emission
		});
		await s.frame();
		expect(calls().map((c) => c.sample)).toEqual([shell(typed('1'), 1).sample]);
	});

	it('an undo (a writer that clears the echoes) takes the commit path', async () => {
		const s = await studio();
		await s.write(typed('u'), 1);
		expect(calls().map((c) => c.sample)).toEqual([shell(typed('u'), 1).sample]);
	});
});
