import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildDeckIndex, deckOutliner } from '@/lib/deck-outline';
import { createFocusHub } from '@/lib/fuoco/hub';

// The pool draws iframes; what is under test is the host: which units the rail lists, which one it
// calls focused, and what a pick or a step asks the shell for.
// `capturing` turns on the pool's poster capture for the tests that need one: a face then hands its picture over once
// mounted, as the real pool does once the tile has rendered and the rail is still.
const pool = vi.hoisted(() => ({ capturing: false }));
vi.mock('./preview-pool', async () => {
	const React = await import('react');
	return {
		PreviewPool: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
		PooledThumbFace: (p: { slideIndex?: number; slideMarkdown?: string; onPicture?: (c: () => Promise<Blob | null>) => void }) => {
			React.useEffect(() => {
				if (pool.capturing) p.onPicture?.(async () => new Blob(['jpeg'], { type: 'image/jpeg' }));
			}, [p.onPicture]);
			return <i data-live-face={p.slideIndex} data-md={p.slideMarkdown} />;
		},
	};
});

// How many slide texts were read for a hidden mark: a count of work, never a timing.
const reads = vi.hoisted(() => ({ hidden: 0 }));
vi.mock('../../../../lib/diagnostics/slice-equivalence-core.mjs', async (real) => {
	const m = await real<typeof import('../../../../lib/diagnostics/slice-equivalence-core.mjs')>();
	return {
		...m,
		slideSourceHidden: (text: string) => {
			reads.hidden++;
			return m.slideSourceHidden(text);
		},
	};
});

import { SlideRail } from './SlideRail';
import StudioMap from './StudioMap';

beforeAll(() => {
	Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 148 });
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
});
afterEach(() => {
	cleanup();
	pool.capturing = false;
});

// Four authored slides; the second heading-splits into two rendered slides: five parts.
const DECK = '---\npalette: indaco\n---\n\n# One\n\n---\n\n# Two\n\n## Two B\n\n---\n\n# Three\n\n---\n\n# Four\n';

function setup(view?: number[], deck = DECK) {
	const hub = createFocusHub({ outliner: deckOutliner });
	hub.update(deck);
	hub.flush();
	const index = buildDeckIndex(deck);
	const onPick = vi.fn();
	const props = { hub, index, view: view ?? index.units.map((_, i) => i), onPick, options: { themeBase: '', runtimeUrl: '' }, sample: deck, front: deck.slice(0, index.bodyStart), aspect: 16 / 9, orientation: 'vertical' as const };
	return { hub, index, onPick, ui: <StudioMap {...props} /> };
}
const tiles = () => [...document.querySelectorAll<HTMLElement>('button[data-unit]')].map((b) => b.getAttribute('aria-label'));

describe('StudioMap', () => {
	it('lists one tile per rendered slide, a heading-split slide as several, named by its title', () => {
		render(setup().ui);
		expect(tiles()).toEqual(['Slide 1, One', 'Slide 2, Two', 'Slide 3, Two B', 'Slide 4, Three', 'Slide 5, Four']);
	});

	// Hiding belongs to the `---` block, so each part of a heading-split block wears the mark, on its own tile also under a
	// filtered view; the caption follows the tile the same way (issue #4687 moved both lookups).
	it('marks every tile of a hidden block, and captions each tile with its own class, in a filtered view too', () => {
		const deck = '---\npalette: indaco\n---\n\n<!-- @meta{layout=quote} -->\n\n# One\n\n---\n\n<!-- @meta{hide} -->\n\n# Two\n\n## Two B\n\n---\n\n<!-- @meta{layout=title} -->\n\n# Three\n';
		const seen = (view?: number[]) => {
			render(React.cloneElement(setup(view, deck).ui, { classLabels: true }));
			const out = [...document.querySelectorAll<HTMLElement>('button[data-unit]')].map((b) => [b.getAttribute('aria-label'), !!b.parentElement?.querySelector('[data-map-hidden]')]);
			cleanup();
			return out;
		};
		expect(seen()).toEqual([
			['Slide 1, One (quote)', false],
			['Slide 2, hidden, Two (content)', true],
			['Slide 3, hidden, Two B (content)', true],
			['Slide 4, Three (title)', false],
		]);
		expect(seen([1, 2])).toEqual([
			['Slide 1, hidden, Two (content)', true],
			['Slide 2, hidden, Two B (content)', true],
			['Slide 3, Three (title)', false],
		]);
	});

	// A photo slide is slow to check (up to 400 ms, deck-lint.ts `hiddenBlocks`), so neither the map taking the strip's place
	// nor a filtered view and back may check a slide again.
	it('checks each slide for a hidden mark once, across the strip, the map and a filtered view', () => {
		// Its own slide texts, so no other test has had them read already.
		const deck = DECK.replace('# Four', '<!-- @meta{hide} -->\n\n# Four').replace(/^# .*$/gm, (h) => `${h}, checked once`);
		const all = [0, 1, 2, 3];
		const show = (what: 'strip' | 'map', view: number[]) => {
			const { hub, index, ui } = setup(view, deck);
			reads.hidden = 0;
			render(what === 'map' ? ui : <SlideRail hub={hub} index={index} view={view} readLabels liveBySlide={new Map()} onPick={() => {}} />);
			const hidden = screen.getAllByRole('button', { name: /^Slide \d+, hidden/ }).length;
			cleanup();
			return { read: reads.hidden, hidden };
		};
		expect(show('strip', [1, 3])).toEqual({ read: 2, hidden: 1 });
		expect(show('strip', all)).toEqual({ read: 2, hidden: 1 });
		expect(show('map', all)).toEqual({ read: 0, hidden: 1 });
		expect(show('map', [1, 3])).toEqual({ read: 0, hidden: 1 });
		expect(show('strip', all)).toEqual({ read: 0, hidden: 1 });
	});

	it('draws live tiles from the shell look with the part alone as the fallback', async () => {
		render(setup().ui);
		// The map promotes its tiles after mount (MapRail `ramp`), so the face arrives a step later.
		const first = await waitFor(() => {
			const f = document.querySelector('[data-live-face="0"]');
			expect(f).not.toBeNull();
			return f;
		});
		expect(first?.getAttribute('data-md')).toContain('palette: indaco');
		expect(first?.getAttribute('data-md')).toContain('# One');
	});

	// STILLS STAY STILLS: a frame exists to make a poster. Once the tile's poster is captured the tile shows it and its
	// frame goes back to the pool, so an unchanged map holds no engine documents (StudioMap.tsx `live`).
	it('shows a tile\'s poster in place of its live frame once the poster is captured', async () => {
		pool.capturing = true;
		URL.createObjectURL ??= () => 'blob:poster';
		URL.revokeObjectURL ??= () => {};
		render(setup().ui);
		const tile = () => document.querySelector<HTMLElement>('button[data-unit="0"]');
		await waitFor(() => expect(tile()?.dataset.shows).toBe('poster'));
		expect(tile()?.dataset.tier).toBe('live'); // still planned live: the host drew the poster instead
		expect(document.querySelector('[data-live-face="0"]')).toBeNull();
		expect(tile()?.querySelector('img')).not.toBeNull();
	});

	// A library photo can be replaced under its name, so its slide's text, and the poster key, stay the same while its
	// picture changes: that slide keeps its frame even once its poster exists (found by maker-checker).
	it('keeps a slide that shows a library photo live, poster or not', async () => {
		pool.capturing = true;
		URL.createObjectURL ??= () => 'blob:poster';
		URL.revokeObjectURL ??= () => {};
		render(setup(undefined, '---\npalette: indaco\n---\n\n# One\n\n---\n\n# Two\n\n![](asset:hero)\n').ui);
		const tile = (u: number) => document.querySelector<HTMLElement>(`button[data-unit="${u}"]`);
		await waitFor(() => {
			expect(tile(0)?.dataset.shows).toBe('poster');
			expect(tile(1)?.dataset.shows).toBe('live');
		});
		expect(document.querySelector('[data-live-face="1"]')).not.toBeNull();
	});

	// The photo check reads the front matter too, and matches as the resolver does, case-insensitively.
	it('keeps every slide live when the front matter names a library photo, in any case', async () => {
		pool.capturing = true;
		URL.createObjectURL ??= () => 'blob:poster';
		URL.revokeObjectURL ??= () => {};
		render(setup(undefined, '---\npalette: indaco\nbackgroundImage: url(Asset:hero)\n---\n\n# One\n\n---\n\n# Two\n').ui);
		const tile = (u: number) => document.querySelector<HTMLElement>(`button[data-unit="${u}"]`);
		await waitFor(() => {
			expect(tile(0)?.dataset.shows).toBe('live');
			expect(tile(1)?.dataset.shows).toBe('live');
		});
		// Captured all the same: the pool offered each picture, and a poster exists under each frame.
		expect(tile(0)?.querySelector('img')).not.toBeNull();
	});

	it('keeps a slide live whose own text names a photo in another case', async () => {
		pool.capturing = true;
		URL.createObjectURL ??= () => 'blob:poster';
		URL.revokeObjectURL ??= () => {};
		render(setup(undefined, '---\npalette: indaco\n---\n\n# One\n\n---\n\n# Two\n\n![bg](Asset:hero)\n').ui);
		const tile = (u: number) => document.querySelector<HTMLElement>(`button[data-unit="${u}"]`);
		// Once its poster exists (an img under the frame), a plain slide would switch to it; this one must stay live.
		await waitFor(() => expect(tile(1)?.querySelector('img')).not.toBeNull());
		expect(tile(0)?.dataset.shows).toBe('poster');
		expect(tile(1)?.dataset.shows).toBe('live');
	});

	it('keeps every slide live when the custom theme\'s CSS names a photo', async () => {
		pool.capturing = true;
		URL.createObjectURL ??= () => 'blob:poster';
		URL.revokeObjectURL ??= () => {};
		const { ui } = setup(undefined, '---\npalette: indaco\n---\n\n# One\n\n---\n\n# Two\n');
		render(React.cloneElement(ui, { extraTheme: { name: 'mine', css: 'section { background: url(asset:hero) center / cover; }' } }));
		const tile = (u: number) => document.querySelector<HTMLElement>(`button[data-unit="${u}"]`);
		await waitFor(() => {
			expect(tile(0)?.dataset.shows).toBe('live');
			expect(tile(1)?.dataset.shows).toBe('live');
		});
		expect(tile(0)?.querySelector('img')).not.toBeNull(); // captured all the same: the frame is kept, not the picture
	});

	it('keeps a slide live when a directive carried onto it names a photo', async () => {
		pool.capturing = true;
		URL.createObjectURL ??= () => 'blob:poster';
		URL.revokeObjectURL ??= () => {};
		render(setup(undefined, '---\npalette: indaco\n---\n\n# One\n\n---\n\n<!-- @meta{background-image="url(asset:hero)", carry} -->\n\n# Two\n\n---\n\n# Three\n').ui);
		const tile = (u: number) => document.querySelector<HTMLElement>(`button[data-unit="${u}"]`);
		// Slide three's text names no photo; the directive carried from slide two does. Once its poster exists it must stay live.
		await waitFor(() => expect(tile(2)?.querySelector('img')).not.toBeNull());
		expect(tile(0)?.dataset.shows).toBe('poster');
		expect(tile(2)?.dataset.shows).toBe('live');
	});

	it('picks through the shell: a tile asks for its chunk and heading section', () => {
		const { ui, onPick, index: idx } = setup();
		render(ui);
		fireEvent.click(screen.getByRole('button', { name: 'Slide 3, Two B' }));
		expect(onPick).toHaveBeenCalledWith(idx.units[1].id, 1, undefined);
	});

	it('follows the hub focus, and steps in parts through the same pick', () => {
		const { ui, hub, onPick, index: idx } = setup();
		render(ui);
		act(() => hub.go('shell', { unitIndex: 2 }));
		expect(screen.getByRole('button', { name: 'Slide 4, Three' }).getAttribute('aria-current')).toBe('true');
		fireEvent.click(screen.getByRole('button', { name: 'Map, next slide' }));
		expect(onPick).toHaveBeenLastCalledWith(idx.units[3].id, 0, undefined);
		fireEvent.click(screen.getByRole('button', { name: 'Map, previous slide' }));
		expect(onPick).toHaveBeenLastCalledWith(idx.units[1].id, 1, undefined);
		fireEvent.click(screen.getByRole('button', { name: 'Map, first slide' }));
		expect(onPick).toHaveBeenLastCalledWith(idx.units[0].id, 0, undefined);
		fireEvent.click(screen.getByRole('button', { name: 'Map, last slide' }));
		expect(onPick).toHaveBeenLastCalledWith(idx.units[3].id, 0, undefined);
	});

	it('a focus the lens hides before every shown slide highlights none, and Next goes to the first shown', () => {
		const { ui, onPick, index: idx } = setup([2, 3]);
		render(ui);
		expect(document.querySelector('button[aria-current="true"]')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Map, next slide' }));
		expect(onPick).toHaveBeenLastCalledWith(idx.units[2].id, 0, undefined);
	});

	it('an arrow key picks quietly (via.key) and a click does not', () => {
		const { ui, onPick, index: idx } = setup();
		render(ui);
		fireEvent.keyDown(screen.getByRole('button', { name: 'Slide 1, One' }), { key: 'ArrowDown' });
		expect(onPick).toHaveBeenLastCalledWith(idx.units[1].id, 0, { key: true });
		fireEvent.click(screen.getByRole('button', { name: 'Slide 3, Two B' }));
		expect(onPick).toHaveBeenLastCalledWith(idx.units[1].id, 1, undefined);
	});

	it('lists only the lens set, numbered within it, and a hidden focus sits on the nearest earlier slide', () => {
		const { ui, hub } = setup([0, 2]);
		render(ui);
		expect(tiles()).toEqual(['Slide 1, One', 'Slide 2, Three']);
		act(() => hub.go('shell', { unitIndex: 1 }));
		expect(screen.getByRole('button', { name: 'Slide 1, One' }).getAttribute('aria-current')).toBe('true');
	});
});
