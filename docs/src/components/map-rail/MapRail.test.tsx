import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PooledThumbFace, PreviewPool } from '../studio/preview-pool';

import { geometryFor, MapRail, type MapRailProps } from './MapRail';
import type { Wire } from './wireframe';

const OPTIONS = { themeBase: '/t/', runtimeUrl: '/r.js', engineUrl: '/e.js' } as unknown as React.ComponentProps<typeof PooledThumbFace>['options'];

// jsdom lays nothing out, so the rail's thickness and view length are stated here.
beforeAll(() => {
	Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 148 });
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
});
afterEach(cleanup);

const wire = (): Wire => ({ title: 'T', kind: '', blocks: ['text', 'list'] });
function props(over: Partial<MapRailProps> = {}): MapRailProps {
	return { count: 500, focus: 0, onPick: vi.fn(), onStep: vi.fn(), wire, label: (i) => `Slide ${i + 1}`, aspect: 16 / 9, orientation: 'vertical', ...over };
}
const tiers = () => [...document.querySelectorAll<HTMLElement>('button[data-unit]')].map((b) => [Number(b.dataset.unit), b.dataset.tier] as const);

describe('geometryFor', () => {
	it('scales a tile to the rail and keeps the slide shape', () => {
		const g = geometryFor(10, 148, 16 / 9, 'vertical');
		expect(g.cross).toBe(132);
		expect(g.main).toBeCloseTo(132 / (16 / 9));
		expect(g.total).toBeCloseTo(16 + 10 * g.pitch - 8);
	});
	it('turns the axes over in a strip', () => {
		const g = geometryFor(10, 112, 16 / 9, 'horizontal');
		expect(g.cross).toBe(96);
		expect(g.main).toBeCloseTo(96 * (16 / 9));
	});
	it('adds a caption row to a tile without squashing its picture', () => {
		// A strip: the picture keeps the slide's shape in what the caption leaves of the height.
		const h = geometryFor(10, 115, 16 / 9, 'horizontal', 28);
		expect(h.cross).toBe(99);
		expect(h.main).toBeCloseTo(71 * (16 / 9));
		// A story deck keeps a 16:9 tile, so the caption keeps its room; its picture sits centered inside.
		expect(geometryFor(10, 115, 9 / 16, 'horizontal', 28).main).toBeCloseTo(71 * (16 / 9));
		// Without a caption the tile follows the slide's shape, as before.
		expect(geometryFor(10, 115, 9 / 16, 'horizontal').main).toBeCloseTo(99 * (9 / 16));
		// A column: the caption adds to the tile's length instead.
		const v = geometryFor(10, 148, 16 / 9, 'vertical', 28);
		expect(v.main).toBeCloseTo(132 / (16 / 9) + 28);
	});
	it('survives an empty list and a bad aspect', () => {
		expect(geometryFor(0, 100, 0, 'vertical').total).toBe(16);
	});
});

describe('MapRail', () => {
	it('mounts a window of a 500-slide deck, not the deck, and always the focused tile', () => {
		render(<MapRail {...props({ focus: 250 })} />);
		const units = tiers().map(([i]) => i);
		expect(units.length).toBeGreaterThan(3);
		expect(units.length).toBeLessThan(40);
		expect(units).toContain(250);
		expect(screen.getByRole('button', { name: 'Slide 251' }).getAttribute('aria-current')).toBe('true');
	});

	it('makes the tiles in view live and the overscan tiles sketches', () => {
		render(<MapRail {...props({ count: 40, live: (i) => <i data-live={i} />, liveBudget: 3 })} />);
		const t = tiers();
		const liveCount = t.filter(([, tier]) => tier === 'live').length;
		expect(liveCount).toBeGreaterThanOrEqual(3);
		expect(t.some(([, tier]) => tier === 'wireframe')).toBe(true);
	});

	// STILLS FIRST (`ramp`): no tile is live at mount; they go live one per step, the focused tile first, until the window
	// holds what it would have held without the ramp. Stepped with fake timers (jsdom has no requestIdleCallback, so each
	// step is a timer), so the test waits on no clock.
	it('with ramp, mounts no live tile at first and promotes them one per step, the focused one first', () => {
		const full = (() => {
			render(<MapRail {...props({ count: 40, focus: 6, live: (i) => <i data-live={i} />, liveBudget: 3 })} />);
			const n = tiers().filter(([, tier]) => tier === 'live').length;
			cleanup();
			return n;
		})();
		vi.useFakeTimers();
		try {
			render(<MapRail {...props({ count: 40, focus: 6, live: (i) => <i data-live={i} />, liveBudget: 3, ramp: true })} />);
			const live = () => tiers().filter(([, tier]) => tier === 'live').map(([u]) => u);
			// One promotion is two timers: the wait after the last promotion (none before the first), then the idle wait.
			const step = () => {
				act(() => vi.advanceTimersToNextTimer());
				act(() => vi.advanceTimersToNextTimer());
			};
			expect(live()).toEqual([]);
			step();
			expect(live()).toEqual([6]);
			step();
			expect(live()).toHaveLength(2);
			for (let i = 0; i < full + 2; i++) step();
			expect(live()).toHaveLength(full);
		} finally {
			vi.useRealTimers();
		}
	});

	// A step re-asks Veduta, and must not pull a hand-scrolled rail back to the focused tile: the scroll-to-focus effect
	// keyed on `refresh`, which keyed on the ramp, so every promotion snapped the rail home (found by maker-checker).
	it('with ramp, a promotion leaves a hand-scrolled rail where the reader put it', () => {
		vi.useFakeTimers();
		try {
			const { container } = render(<MapRail {...props({ count: 40, focus: 0, live: (i) => <i data-live={i} />, ramp: true })} />);
			const sc = container.querySelector<HTMLElement>('.overflow-y-scroll') as HTMLElement;
			let top = 0;
			Object.defineProperty(sc, 'scrollTop', { configurable: true, get: () => top, set: (v) => (top = v) });
			act(() => {
				top = 3000;
				fireEvent.scroll(sc);
			});
			for (let k = 0; k < 6; k++) act(() => vi.advanceTimersToNextTimer());
			expect(top).toBe(3000);
		} finally {
			vi.useRealTimers();
		}
	});

	// An empty rail, or one not measured yet (hidden), has nothing to promote: the ramp waits instead of counting up forever,
	// which re-rendered the rail every step and then promoted every tile at once when it appeared.
	it('with ramp, an empty rail schedules nothing', () => {
		vi.useFakeTimers();
		try {
			render(<MapRail {...props({ count: 0, live: (i) => <i data-live={i} />, ramp: true })} />);
			for (let k = 0; k < 20; k++) act(() => vi.advanceTimersToNextTimer());
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it('reports its ramp done at once on a rail with no live tiles, which never ramps', () => {
		const { container } = render(<MapRail {...props({ count: 40, ramp: true })} />);
		expect(container.querySelector('[data-ramp]')?.getAttribute('data-ramp')).toBe('done');
	});

	// A pool that reports its capacity, the way PreviewPool's `onSettle` does, from a layout effect.
	function Pool({ capacity, report, children }: { capacity: number; report: (p: { capacity: number }) => void; children: React.ReactNode }) {
		React.useLayoutEffect(() => report({ capacity }), [capacity, report]);
		return <>{children}</>;
	}
	const liveTiles = () => tiers().filter(([, tier]) => tier === 'live').length;

	it('never asks a pool for more live tiles than the capacity it reported', () => {
		// 600 px of rail shows 8 tiles, so the rail wants 9 live; a pool that holds 3 must get 3, not 9.
		const { rerender } = render(<MapRail {...props({ count: 100, live: (i) => <i data-live={i} />, wrap: (tiles, report) => <Pool capacity={3} report={report}>{tiles}</Pool> })} />);
		expect(liveTiles(), 'the rail asked past the capacity the pool reported').toBe(3);
		// The capacity is what settle holds, not a ceiling fixed in the rail: a pool that grows is used.
		rerender(<MapRail {...props({ count: 100, live: (i) => <i data-live={i} />, wrap: (tiles, report) => <Pool capacity={12} report={report}>{tiles}</Pool> })} />);
		expect(liveTiles()).toBeGreaterThan(3);
		expect(liveTiles()).toBeLessThanOrEqual(12);
		// And one that shrinks is re-asked at once, not left over-asked until the next scroll.
		rerender(<MapRail {...props({ count: 100, live: (i) => <i data-live={i} />, wrap: (tiles, report) => <Pool capacity={2} report={report}>{tiles}</Pool> })} />);
		expect(liveTiles()).toBe(2);
	});

	it('charges a priced stage to the same live budget and still gives the pool its full capacity', () => {
		// The stage costs 2; the page's cap is the pool's 3 plus the stage's 2, so the tiles keep all 3.
		render(<MapRail {...props({ count: 100, live: (i) => <i data-live={i} />, stage: { cost: 2 }, wrap: (tiles, report) => <Pool capacity={3} report={report}>{tiles}</Pool> })} />);
		expect(liveTiles()).toBe(3);
	});

	it('a real PreviewPool with a lowered ceiling caps the rail through settle', () => {
		render(<MapRail {...props({ count: 100, live: (i) => <i data-live={i} />, wrap: (tiles, report) => <PreviewPool maxSlots={4} onSettle={report}>{tiles}</PreviewPool> })} />);
		expect(liveTiles()).toBe(4);
	});

	it('with the stage priced, the tiles over a real pool\'s ceiling fall to sketches before they reach the pool', () => {
		// The rail wants 9 live tiles plus the stage; the pool holds 4. The live tiles are real pooled faces, so every one
		// the rail mounts registers with the pool. Veduta drops the extra tiles to `wireframe` first, so only 4 faces ever
		// register and the pool holds at most 4, and the stage's price takes none of the four.
		let held = 0;
		const wrap: MapRailProps['wrap'] = (tiles, report) => (
			<PreviewPool
				maxSlots={4}
				onSettle={(r) => {
					held = Math.max(held, r.held);
					report(r);
				}}
			>
				{tiles}
			</PreviewPool>
		);
		const face = (i: number) => <PooledThumbFace options={OPTIONS} sample={`# ${i}`} className="size-full" />;
		vi.useFakeTimers();
		try {
			render(<MapRail {...props({ count: 100, live: face, stage: { cost: 1 }, wrap })} />);
			act(() => {
				vi.advanceTimersByTime(1000);
			});
			expect(liveTiles()).toBe(4);
			expect(held, 'the pool never held a tile, so this test proves nothing').toBeGreaterThan(0);
			expect(held, 'the pool was handed more tiles than its ceiling').toBeLessThanOrEqual(4);
			expect(tiers().filter(([, t]) => t === 'wireframe').length).toBeGreaterThan(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it('draws a host\'s mark on mounted tiles only, hidden from assistive tech', () => {
		const mark = vi.fn((i: number) => (i === 2 ? <i data-mark={i} /> : null));
		render(<MapRail {...props({ count: 100, mark })} />);
		const dot = document.querySelector('[data-mark="2"]');
		expect(dot).not.toBeNull();
		expect(dot?.parentElement?.getAttribute('aria-hidden')).toBe('true');
		const mounted = new Set(tiers().map(([u]) => u));
		for (const [u] of mark.mock.calls) expect(mounted.has(u), `mark asked for unmounted tile ${u}`).toBe(true);
		expect(screen.getByRole('button', { name: 'Slide 3' })).toBeTruthy();
	});

	it('captions a mounted tile beside its number, and not at all without a caption', () => {
		const { rerender } = render(<MapRail {...props({ count: 100, caption: (i) => (i === 1 ? 'cards-grid' : '') })} />);
		expect(document.querySelector('button[data-unit="1"]')?.textContent).toBe('2cards-grid');
		expect(document.querySelector('button[data-unit="0"]')?.textContent).toBe('1');
		rerender(<MapRail {...props({ count: 100 })} />);
		expect(document.querySelector('button[data-unit="1"]')?.textContent).toBe('2');
	});

	it('asks for no poster unless the host gives a poster budget, and then fills the tiles past the live cap with them', () => {
		const live = (i: number) => <i data-live={i} />;
		const poster = (i: number) => <b data-poster={i} />;
		const wrap: MapRailProps['wrap'] = (tiles, report) => (
			<Pool capacity={3} report={report}>
				{tiles}
			</Pool>
		);
		const { rerender } = render(<MapRail {...props({ count: 100, live, poster, wrap })} />);
		expect(tiers().filter(([, t]) => t === 'poster').length).toBe(0);
		rerender(<MapRail {...props({ count: 100, live, poster, posterBudget: 4, wrap })} />);
		expect(liveTiles()).toBe(3);
		expect(tiers().filter(([, t]) => t === 'poster').length).toBe(4);
		// The 4 poster tiles show theirs, and so do the 3 live tiles, as the floor under a frame not yet re-pointed to them.
		expect(document.querySelectorAll('[data-poster]').length).toBe(7);
		for (const b of document.querySelectorAll<HTMLElement>('button[data-tier="live"]')) expect(b.querySelector('[data-poster]'), `live tile ${b.dataset.unit} has no poster floor`).not.toBeNull();
		// The posters go to the tiles nearest the rail's view after the live ones, never past the budget.
		expect(tiers().filter(([, t]) => t === 'wireframe').length).toBeGreaterThan(0);
	});

	it('puts no poster under a live tile without a poster budget, and reports the mounted window', () => {
		const onWindow = vi.fn();
		render(<MapRail {...props({ count: 100, live: (i) => <i data-live={i} />, poster: (i) => <b data-poster={i} />, onWindow })} />);
		expect(document.querySelectorAll('[data-poster]').length).toBe(0);
		const last = onWindow.mock.calls.at(-1)?.[0] as number[];
		expect(last).toEqual(tiers().map(([u]) => u));
	});

	it('a host with no pictures gets no live tiles whatever its pool reports', () => {
		render(<MapRail {...props({ count: 100, wrap: (tiles, report) => <Pool capacity={20} report={report}>{tiles}</Pool> })} />);
		expect(liveTiles()).toBe(0);
	});

	it('draws every tile as a sketch when the host has no pictures', () => {
		render(<MapRail {...props({ count: 40 })} />);
		expect(tiers().every(([, tier]) => tier === 'wireframe')).toBe(true);
	});

	it('reports a pick and each step, and disables the ends', () => {
		const p = props({ count: 20, focus: 0 });
		render(<MapRail {...p} />);
		fireEvent.click(screen.getByRole('button', { name: 'Slide 3' }));
		expect(p.onPick).toHaveBeenCalledWith(2);
		fireEvent.click(screen.getByRole('button', { name: 'Map, next slide' }));
		fireEvent.click(screen.getByRole('button', { name: 'Map, last slide' }));
		expect(p.onStep).toHaveBeenNthCalledWith(1, 'next');
		expect(p.onStep).toHaveBeenNthCalledWith(2, 'last');
		expect((screen.getByRole('button', { name: 'Map, first slide' }) as HTMLButtonElement).disabled).toBe(true);
		expect((screen.getByRole('button', { name: 'Map, previous slide' }) as HTMLButtonElement).disabled).toBe(true);
		cleanup();
		render(<MapRail {...props({ count: 20, focus: 19 })} />);
		expect((screen.getByRole('button', { name: 'Map, last slide' }) as HTMLButtonElement).disabled).toBe(true);
	});

	it('moves by the arrow keys the orientation names, and Home and End', () => {
		const p = props({ count: 20, focus: 5 });
		render(<MapRail {...p} />);
		const tile = screen.getByRole('button', { name: 'Slide 6' });
		fireEvent.keyDown(tile, { key: 'ArrowDown' });
		fireEvent.keyDown(tile, { key: 'ArrowUp' });
		fireEvent.keyDown(tile, { key: 'Home' });
		fireEvent.keyDown(tile, { key: 'End' });
		expect((p.onStep as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual(['next', 'prev', 'first', 'last']);
	});

	it('End on a long rail leaves keyboard focus on the new last tile once it mounts', () => {
		const p = props({ count: 200, focus: 0 });
		const { rerender } = render(<MapRail {...p} />);
		const tile = screen.getByRole('button', { name: 'Slide 1' });
		tile.focus();
		fireEvent.keyDown(tile, { key: 'End' });
		rerender(<MapRail {...p} focus={199} />);
		expect(document.activeElement?.getAttribute('data-unit')).toBe('199');
	});

	/** The rail with `ArrowDown` just pressed on its current tile, and a way to give it new props. */
	const downOn = (count: number, focus: number) => {
		const p = props({ count, focus });
		const { rerender } = render(<MapRail {...p} />);
		const tile = screen.getByRole('button', { name: `Slide ${focus + 1}` });
		tile.focus();
		fireEvent.keyDown(tile, { key: 'ArrowDown' });
		return (next: Partial<typeof p>) => rerender(<MapRail {...p} {...next} />);
	};

	it('a new layout between the key and its step does not leave the focus on the old tile', () => {
		const update = downOn(7, 5);
		update({ count: 20 });
		update({ count: 20, focus: 6 });
		expect(document.activeElement?.getAttribute('data-unit')).toBe('6');
	});

	it('a key that moves nothing cannot take keyboard focus later', () => {
		vi.useFakeTimers();
		try {
			const p = props({ count: 5, focus: 4 });
			const { rerender } = render(<MapRail {...p} />);
			const field = document.createElement('textarea');
			document.body.appendChild(field);
			fireEvent.keyDown(screen.getByRole('button', { name: 'Slide 5' }), { key: 'ArrowDown' });
			field.focus();
			act(() => vi.advanceTimersByTime(1500));
			rerender(<MapRail {...p} focus={1} />);
			expect(document.activeElement).toBe(field);
			field.remove();
		} finally {
			vi.useRealTimers();
		}
	});

	it('a key that moves nothing does not take the focus from a field the person clicked right after', () => {
		const update = downOn(5, 4);
		const field = document.createElement('textarea');
		document.body.appendChild(field);
		field.focus();
		update({ focus: 1 });
		expect(document.activeElement).toBe(field);
		field.remove();
	});

	it('has exactly one tab stop among its tiles: the focused one', () => {
		render(<MapRail {...props({ count: 30, focus: 4 })} />);
		const stops = [...document.querySelectorAll<HTMLElement>('button[data-unit]')].filter((b) => b.tabIndex === 0);
		expect(stops.map((b) => b.dataset.unit)).toEqual(['4']);
	});

	it('keeps a tab stop when a hand scroll has taken the focused tile out of the window', () => {
		render(<MapRail {...props({ count: 500, focus: 250 })} />);
		const scroller = document.querySelector('[data-map-rail] > div:last-child') as HTMLElement;
		Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: 0, writable: true });
		act(() => {
			scroller.scrollTop = 0;
			fireEvent.scroll(scroller);
		});
		const stops = [...document.querySelectorAll<HTMLElement>('button[data-unit]')].filter((b) => b.tabIndex === 0);
		expect(stops.length).toBe(1);
	});

	it('stamps the offset its plan on screen was asked for, only once that plan is committed', async () => {
		// The tiers follow a scroll a frame later; `data-plan-at` is what a reader waits on before trusting `data-tier`
		// (docs/e2e/studio-map-posters.spec.ts). The frame is held here, so the stale window is observable.
		const frames: FrameRequestCallback[] = [];
		const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
		try {
			render(<MapRail {...props({ count: 500, focus: 0 })} />);
			const scroller = document.querySelector('[data-map-rail] > div:last-child') as HTMLElement;
			let top = 0;
			Object.defineProperty(scroller, 'scrollTop', { configurable: true, get: () => top, set: (v) => { top = v; } });
			expect(scroller.dataset.planAt).toBe('0');
			const before = tiers();
			act(() => {
				top = 4000;
				fireEvent.scroll(scroller);
			});
			// The scroll has happened, the frame has not: the tiers are the old position's, and the stamp says so.
			expect(tiers()).toEqual(before);
			expect(scroller.dataset.planAt).toBe('0');
			// The frame runs outside act, as in a browser: React schedules the new plan instead of committing it at once.
			// Until it commits, the stamp still names the old offset.
			for (const f of frames.splice(0)) f(0);
			expect(tiers()).toEqual(before);
			expect(scroller.dataset.planAt).toBe('0');
			await act(async () => {});
			expect(scroller.dataset.planAt).toBe('4000');
			expect(tiers()).not.toEqual(before);
			// A scroll that keeps the same plan still moves the stamp, without a new plan.
			const same = tiers();
			act(() => {
				top = 4001;
				fireEvent.scroll(scroller);
			});
			act(() => {
				for (const f of frames.splice(0)) f(0);
			});
			expect(tiers()).toEqual(same);
			expect(scroller.dataset.planAt).toBe('4001');
		} finally {
			raf.mockRestore();
		}
	});

	it('asks for enough live tiles to cover what is on screen, above the base budget', () => {
		render(<MapRail {...props({ count: 100, live: (i) => <i data-live={i} />, liveBudget: 2 })} />);
		// 600 px of rail at about 82 px a tile shows 8 tiles: a budget of 2 would leave six sketches in view.
		expect(document.querySelectorAll('[data-live]').length).toBeGreaterThanOrEqual(8);
	});

	it('renders nothing for an empty deck and names itself for assistive tech', () => {
		render(<MapRail {...props({ count: 0 })} />);
		expect(tiers()).toEqual([]);
		expect(screen.getByRole('navigation', { name: 'Slide map' })).toBeTruthy();
	});
});
