import { render } from '@testing-library/react';
import { act, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The engine host is stubbed. These tests are about WHICH TILE GETS A FRAME and — the property
// the whole module exists for — WHETHER A FRAME IS EVER UNMOUNTED. They are not about rendering
// a slide; that is the e2e suite's job, on a real browser (HARD RULE #23).
//
// The mock counts mounts and unmounts, because "the pool reuses its frames" is not observable
// from the DOM: a reused DeckPreview and a recreated one look identical once rendered. A React
// remount is exactly the teardown WebKit does not reclaim, so the count IS the contract.
let mounts = 0;
let unmounts = 0;
/** A frame whose Mermaid flag CHANGED — a full `srcdoc` rewrite, a fresh document on WebKit. */
let reshapes = 0;
/** Samples the mock reports a paint for (DeckPreview's `onPaint`), so a test can say which slides land. Empty: none paints. */
const paints = new Set<string>();
/** The last `onRender` the mock was handed: a finished draw, whenever a test says so, of the props it holds or not. */
let renderNow: ((current: boolean) => void) | undefined;
/** The last `onPaint` the mock was handed, so a test can deliver a paint of any source at any moment. */
let paintNow: ((p: { sample: string; extraCss: string | undefined }) => void) | undefined;
vi.mock('@/components/DeckPreview', async () => {
	const React = await import('react');
	return {
		default: (props: Record<string, unknown>) => {
			React.useEffect(() => {
				mounts++;
				return () => {
					unmounts++;
				};
			}, []);
			paintNow = props.onPaint as typeof paintNow;
			renderNow = props.onRender as typeof renderNow;
			React.useEffect(() => {
				const s = String(props.sample);
				if (paints.has(s)) (props.onPaint as ((p: { sample: string; extraCss: string | undefined }) => void) | undefined)?.({ sample: s, extraCss: props.extraCss as string | undefined });
			}, [props.sample]);
			const shape = React.useRef(props.drawn);
			if (shape.current !== props.drawn) {
				shape.current = props.drawn;
				reshapes++;
			}
			return <figure data-testid="deck-preview" data-sample={String(props.sample)} data-specimen={props.specimen ? 'yes' : 'no'} />;
		},
	};
});

// The camera is stubbed: it asks `still`, as the real one does before and after it draws, and hands back a picture.
vi.mock('./pool-capture', async (real) => ({ ...(await real<typeof import('./pool-capture')>()), captureSlot: async (_slot: unknown, still: () => boolean) => (still() ? new Blob(['picture']) : null) }));

import { slotShows } from './pool-capture';
import { APPLY_MS, BASE_SLOTS, CAPTURE_INPUT_QUIET_MS, CAPTURE_QUIET_MS, CAPTURE_SETTLE_MS, captureWait, FRAME_BLEED, HARD_MAX_SLOTS, hearInput, PARK_MS, PENDING_HARD_MS, PooledThumbFace, type PoolReport, PreviewPool, paintedIsCurrent, RELEASE_GRACE, readerQuietFor, SHAPE_SPARE, showsOther, slotRoom, tierSlotCaps } from './preview-pool';

// A controllable IntersectionObserver: jsdom has none, and the pool's no-IO fallback treats
// every tile as in band, which would make every assertion here vacuous.
type Entry = { target: Element; isIntersecting: boolean };
type IOOptions = { root?: Element | Document | null; rootMargin?: string };
let observers: { cb: (e: Entry[]) => void; options: IOOptions; targets: Set<Element>; disconnected: boolean }[] = [];

class FakeIO {
	cb: (e: Entry[]) => void;
	options: IOOptions;
	targets = new Set<Element>();
	disconnected = false;
	// It TAKES THE OPTIONS, and not only because dropping them is a signature mismatch a static
	// analyzer flags: a fake that discards `root` cannot fail when the observer is rooted at the
	// wrong element, which is exactly the defect that shipped — `rootMargin` is applied to the root
	// only, so rooting at the viewport bought nothing on a grid that scrolls inside a container.
	constructor(cb: (e: Entry[]) => void, options: IOOptions = {}) {
		this.cb = cb;
		this.options = options;
		observers.push(this);
	}
	observe(el: Element) {
		this.targets.add(el);
	}
	unobserve(el: Element) {
		this.targets.delete(el);
	}
	disconnect() {
		this.disconnected = true;
		this.targets.clear();
	}
}

/**
 * Deliver a COALESCED BATCH — several entries for one target in one callback, which is what a
 * real IntersectionObserver does when the update-observations step runs more than once before its
 * task is serviced. Measured on the real Studio: 4-10 such batches per flick-scroll of the
 * gallery, overwhelmingly the shape `[true, false]`. The pool reads the LAST entry; a `([e])`
 * destructure reads the first, which is a stale answer and strands a tile in band forever.
 */
function deliver(el: Element, states: boolean[]) {
	act(() => {
		for (const o of observers) {
			if (!o.disconnected && o.targets.has(el)) o.cb(states.map((isIntersecting) => ({ target: el, isIntersecting })));
		}
	});
}

const intersect = (el: Element, isIntersecting: boolean) => deliver(el, [isIntersecting]);

/** Let the pool's throttle fire. Assignments settle rather than track (see `schedule`), so
 *  nothing at all happens until this runs. */
function settle(ms = APPLY_MS + 20) {
	act(() => {
		vi.advanceTimersByTime(ms);
	});
}

// Geometry, because the pool's priority order asks whether a tile is ON SCREEN and jsdom answers
// every rect with zeros. Tiles opt in through this map; anything absent reads as off screen,
// which is the conservative answer and the one an un-stubbed test would get anyway.
const rects = new Map<Element, { top: number; height: number }>();
/** Per-element width override, so a test can move a box horizontally only. */
const widths = new Map<Element, number>();
/** Live `scroll` listeners per element — the pool is supposed to give these back. */
const listeners = new Map<Element, number>();
const onScreen = (el: Element) => rects.set(el, { top: 10, height: 100 });
const offScreen = (el: Element) => rects.set(el, { top: 5000, height: 100 });
const at = (el: Element, top: number, height: number) => rects.set(el, { top, height });

/** A grid whose tiles live inside a NESTED scroller — the add-slide gallery's looks panel, which
 *  is `overflow-y-auto` inside the dialog's own scroller. The pool's frame layer is a sibling of
 *  that panel, not a child, so the panel cannot clip it. */
function NestedGrid({ n }: { n: number }) {
	return (
		<PreviewPool>
			<div data-testid="panel" style={{ overflowY: 'auto' }}>
				{Array.from({ length: n }, (_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length fake grid; the index IS the tile's identity.
					<div key={i} data-testid={`tile-${i}`}>
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={`# ${i}`} className="aspect-video w-full" />
					</div>
				))}
			</div>
		</PreviewPool>
	);
}

/** A grid inside an OUTER scroller, with a nested panel inside that — the gallery's real shape:
 *  dialog scroller → pool wrapper → looks panel scroller → tiles. */
function OuterAndNestedGrid() {
	return (
		<div data-testid="outer" style={{ overflowY: 'auto' }}>
			<PreviewPool>
				<div data-testid="panel" style={{ overflowY: 'auto' }}>
					{Array.from({ length: 2 }, (_, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length fake grid; the index IS the tile's identity.
						<div key={i} data-testid={`tile-${i}`}>
							<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={`# ${i}`} className="aspect-video w-full" />
						</div>
					))}
				</div>
			</PreviewPool>
		</div>
	);
}

/** A panel that can unmount while the pool stays mounted — the looks panel's lifecycle. */
function PanelGrid({ open }: { open: boolean }) {
	return (
		<PreviewPool>
			{open ? (
				<div data-testid="panel" style={{ overflowY: 'auto' }}>
					<div data-testid="tile-0">
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample="# 0" className="aspect-video w-full" />
					</div>
				</div>
			) : null}
		</PreviewPool>
	);
}

/** The two boxes a slot renders as: the OUTER one clips, the INNER one carries the frame at the
 *  tile's full size. Read as numbers, because the arithmetic between them is the thing. */
const boxesOf = (c: HTMLElement, sample: string) => {
	const f = [...c.querySelectorAll('[data-testid="deck-preview"]')].find((x) => x.getAttribute('data-sample') === sample);
	if (!f) return null;
	const inner = f.parentElement as HTMLElement;
	const outer = inner.parentElement as HTMLElement;
	const px = (v: string) => (v === '' ? Number.NaN : Number.parseFloat(v));
	return {
		outer: { top: px(outer.style.top), left: px(outer.style.left), width: px(outer.style.width), height: px(outer.style.height), hidden: outer.style.visibility === 'hidden' },
		inner: { top: px(inner.style.top), left: px(inner.style.left), width: px(inner.style.width), height: px(inner.style.height) },
	};
};

/** Every slot as the reader meets it: which sample, and whether it paints at all. */
const slotsOf = (c: HTMLElement) =>
	[...c.querySelectorAll('[data-testid="deck-preview"]')].map((f) => {
		const outer = f.parentElement?.parentElement as HTMLElement;
		return { sample: f.getAttribute('data-sample'), visible: outer.style.visibility !== 'hidden' };
	});

/** Four of the author's own tiles, then four catalog specimens — the one configuration in which
 *  "per tile" is a claim about `specimen` rather than a claim about the whole pool. */
function MixedGrid() {
	return (
		<PreviewPool>
			{Array.from({ length: 8 }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length fake grid; the index IS the tile's identity.
				<div key={i} data-testid={`tile-${i}`}>
					<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={`# ${i}`} specimen={i >= 4} className="aspect-video w-full" />
				</div>
			))}
		</PreviewPool>
	);
}

/** A grid inside a real scrolling container — the shape every shipped consumer has, and the one
 *  the bare `Grid` below does not model. */
function ScrollGrid({ n }: { n: number }) {
	return (
		<div data-testid="scroller" style={{ overflowY: 'auto', height: 400 }}>
			<PreviewPool>
				{Array.from({ length: n }, (_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length fake grid; the index IS the tile's identity.
					<div key={i} data-testid={`tile-${i}`}>
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={`# ${i}`} className="aspect-video w-full" />
					</div>
				))}
			</PreviewPool>
		</div>
	);
}

function Grid({ n, specimen = false, pooled = true, baseSlots, maxSlots, onSettle }: { n: number; specimen?: boolean; pooled?: boolean; baseSlots?: number; maxSlots?: number; onSettle?: (r: PoolReport) => void }) {
	const tiles = Array.from({ length: n }, (_, i) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length fake grid; the index IS the tile's identity.
		<div key={i} data-testid={`tile-${i}`}>
			<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={`# ${i}`} specimen={specimen} className="aspect-video w-full" />
		</div>
	));
	return pooled ? <PreviewPool baseSlots={baseSlots} maxSlots={maxSlots} onSettle={onSettle}>{tiles}</PreviewPool> : tiles;
}

/** The `sample` each mounted frame is currently showing — the pool's output, in one read. */
const showing = (c: HTMLElement) => [...c.querySelectorAll('[data-testid="deck-preview"]')].map((f) => f.getAttribute('data-sample'));

/** The observed element for tile `i` — the face's own span, not the wrapper. */
const face = (c: HTMLElement, i: number) => c.querySelector(`[data-testid="tile-${i}"] span`) as Element;

beforeEach(() => {
	mounts = 0;
	unmounts = 0;
	observers = [];
	rects.clear();
	widths.clear();
	paints.clear();
	listeners.clear();
	vi.useFakeTimers();
	(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = FakeIO;
	Element.prototype.getBoundingClientRect = function () {
		const r = rects.get(this) ?? { top: 0, height: 0 };
		const w = widths.get(this) ?? 200;
		return { top: r.top, left: 0, right: w, bottom: r.top + r.height, width: w, height: r.height, x: 0, y: r.top, toJSON: () => ({}) } as DOMRect;
	};
	// Count `scroll` listeners per element. The pool must hand back the ones it takes on a panel
	// that unmounts, and nothing else observable from the DOM shows whether it did.
	const add = EventTarget.prototype.addEventListener;
	const remove = EventTarget.prototype.removeEventListener;
	EventTarget.prototype.addEventListener = function (type, ...rest) {
		if (type === 'scroll' && this instanceof Element) listeners.set(this, (listeners.get(this) ?? 0) + 1);
		return add.call(this, type, ...rest);
	};
	EventTarget.prototype.removeEventListener = function (type, ...rest) {
		if (type === 'scroll' && this instanceof Element) listeners.set(this, Math.max(0, (listeners.get(this) ?? 0) - 1));
		return remove.call(this, type, ...rest);
	};
	restoreListeners = () => {
		EventTarget.prototype.addEventListener = add;
		EventTarget.prototype.removeEventListener = remove;
	};
});
/** Undo the listener counter, so the wrappers do not stack across tests. */
let restoreListeners = () => {};

afterEach(() => {
	restoreListeners();
	vi.useRealTimers();
	(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = undefined;
});

describe('PreviewPool — which tiles hold a frame', () => {
	it('gives a frame to a tile that scrolls into band, and nothing to one that has not', () => {
		const { container, unmount } = render(<Grid n={4} />);
		settle();
		expect(showing(container), 'a pool with no in-band tile mounted a frame anyway').toEqual([]);

		intersect(face(container, 1), true);
		settle();
		expect(showing(container)).toEqual(['# 1']);
		unmount();
	});

	it('never exceeds the slot ceiling for tiles that are merely in band', () => {
		const n = BASE_SLOTS * 3;
		const { container, unmount } = render(<Grid n={n} />);
		// In band and NOT on screen — no rect is stubbed, so every tile reads as off screen. This is
		// the half the ceiling is for: a band that reaches past the fold must not mint a document per
		// tile it admits.
		for (let i = 0; i < n; i++) intersect(face(container, i), true);
		settle();
		expect(showing(container).length, `the pool grew past its floor of ${BASE_SLOTS} for off-screen tiles`).toBeLessThanOrEqual(BASE_SLOTS);
		unmount();
	});

	it('takes a smaller floor from a surface that shows one tile at a time (the chat transcript)', () => {
		const n = BASE_SLOTS * 2;
		const { container, unmount } = render(<Grid n={n} baseSlots={3} />);
		for (let i = 0; i < n; i++) intersect(face(container, i), true);
		settle();
		const held = showing(container).length;
		expect(held, 'the pool ignored its `baseSlots` and kept the gallery floor').toBeLessThanOrEqual(3);
		expect(held, 'a smaller floor starved the pool entirely').toBeGreaterThan(0);
		unmount();
	});

	it('covers EVERY tile on screen, even past the base ceiling', () => {
		// The regression this pins, and it is the one a one-sided ceiling test cannot see: a fixed
		// cap of 10 left the 11th and 12th fully-visible tiles permanently blank on a desktop
		// gallery — permanently, because nothing re-runs the assignment pass while the grid sits
		// still. Measured on the real Studio at 1440x900, one blank card; at 1920x1200, two. The
		// design this replaced stated the opposite invariant outright: what is on screen is not
		// negotiable.
		const n = BASE_SLOTS + 5;
		const { container, unmount } = render(<Grid n={n} />);
		for (let i = 0; i < n; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		const shown = showing(container);
		for (let i = 0; i < n; i++) {
			expect(shown, `tile ${i} is on screen and has no preview`).toContain(`# ${i}`);
		}
		expect(shown.length).toBe(n);
		unmount();
	});

	it('stops growing at the hard ceiling', () => {
		// …but "cover what is on screen" is not unbounded. Past HARD_MAX_SLOTS the pool starves the
		// least-recently-seen tiles again — a visible defect rather than an invisible memory one,
		// which is the trade this constant makes.
		const n = HARD_MAX_SLOTS + 6;
		const { container, unmount } = render(<Grid n={n} />);
		for (let i = 0; i < n; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		expect(showing(container).length).toBe(HARD_MAX_SLOTS);
		unmount();
	});

	it('honors a host ceiling below the hard one, even for tiles on screen', () => {
		const n = BASE_SLOTS + 5;
		const { container, unmount } = render(<Grid n={n} maxSlots={6} />);
		for (let i = 0; i < n; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		expect(showing(container).length).toBe(6);
		unmount();
	});

	it('reports its capacity before any pass, and what it retains after each', () => {
		const reports: PoolReport[] = [];
		const { container, unmount } = render(<Grid n={8} maxSlots={5} onSettle={(r) => reports.push(r)} />);
		expect(reports[0], 'the capacity must be known before the first pass, so a host can honor it from its first ask').toEqual({ capacity: 5, slots: 0, held: 0 });
		for (let i = 0; i < 8; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		const last = reports[reports.length - 1];
		expect(last.capacity).toBe(5);
		expect(last.slots).toBe(showing(container).length);
		expect(last.held).toBe(5);
		// A pool never releases a frame, so `slots` is the high-water mark: tiles leaving keep it.
		for (let i = 0; i < 8; i++) intersect(face(container, i), false);
		vi.advanceTimersByTime(RELEASE_GRACE + APPLY_MS * 2);
		settle();
		expect(reports[reports.length - 1].slots).toBe(5);
		unmount();
	});

	it('on a LITE device reports the LITE ceiling, and FULL again once the tier is FULL', () => {
		const root = document.documentElement;
		root.setAttribute('data-device-tier', 'lite');
		try {
			const reports: PoolReport[] = [];
			const { unmount } = render(<Grid n={1} onSettle={(r) => reports.push(r)} />);
			expect(reports[0].capacity).toBe(12);
			unmount();
			root.setAttribute('data-device-tier', 'full');
			const full: PoolReport[] = [];
			const again = render(<Grid n={1} onSettle={(r) => full.push(r)} />);
			expect(full[0].capacity).toBe(HARD_MAX_SLOTS);
			again.unmount();
		} finally {
			root.removeAttribute('data-device-tier');
		}
	});

	it('a drop to LITE mid-session lowers the ceiling and gives back the free frames above it', async () => {
		const root = document.documentElement;
		root.setAttribute('data-device-tier', 'full');
		try {
			const reports: PoolReport[] = [];
			const { container, unmount } = render(<Grid n={20} onSettle={(r) => reports.push(r)} />);
			for (let i = 0; i < 20; i++) {
				onScreen(face(container, i));
				intersect(face(container, i), true);
			}
			settle();
			expect(reports[reports.length - 1].slots).toBe(20);
			// The observer reports on a microtask: let it run inside act.
			await act(async () => {
				root.setAttribute('data-device-tier', 'lite');
				await Promise.resolve();
			});
			settle();
			expect(reports[reports.length - 1].capacity).toBe(12);
			expect(reports[reports.length - 1].held).toBe(12);
			// Once nothing holds a frame, every frame above the LITE ceiling goes.
			for (let i = 0; i < 20; i++) intersect(face(container, i), false);
			vi.advanceTimersByTime(RELEASE_GRACE + APPLY_MS * 2);
			settle();
			expect(reports[reports.length - 1].slots).toBe(12);
			unmount();
		} finally {
			root.removeAttribute('data-device-tier');
		}
	});

	it('never reports a capacity above the hard ceiling', () => {
		const reports: PoolReport[] = [];
		const { unmount } = render(<Grid n={1} maxSlots={HARD_MAX_SLOTS * 4} onSettle={(r) => reports.push(r)} />);
		expect(reports[0].capacity).toBe(HARD_MAX_SLOTS);
		unmount();
	});

	it('never re-points a slot across the specimen boundary', () => {
		// `DeckPreview` builds its renderer ONCE, on first mount, so `specimen` is fixed per SLOT
		// however many times the document is rewritten. A pool that re-points a catalog sample into
		// a slot built for the author's own slide therefore silences that slide's overflow alarm —
		// the regression `specimen`'s docstring warns about, reappearing inside the pool. The
		// invariant is per slot, so it is read per slot: no slot ever changes its answer.
		const { container, unmount } = render(<MixedGrid />);
		const seenBySlot = new Map<number, Set<string>>();
		const record = () => {
			[...container.querySelectorAll('[data-testid="deck-preview"]')].forEach((f, i) => {
				const set = seenBySlot.get(i) ?? new Set<string>();
				set.add(String(f.getAttribute('data-specimen')));
				seenBySlot.set(i, set);
			});
		};
		// Wave 1: the author's own tiles. Wave 2: the specimens, with wave 1 released.
		for (let i = 0; i < 4; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		record();
		for (let i = 0; i < 4; i++) {
			offScreen(face(container, i));
			intersect(face(container, i), false);
		}
		// Let the grace window EXPIRE before the second wave asks for a slot, in two steps. A single
		// long settle does not do it: the pass runs once, APPLY_MS after the last event, while the
		// first wave is still inside its grace and holding — so the second wave would take fresh
		// slots and never approach the boundary this test is about. (That is also the behavior worth
		// knowing: assignments change on events, not on the clock.)
		settle(RELEASE_GRACE + APPLY_MS + 40);
		for (let i = 4; i < 8; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		record();
		for (const [slot, answers] of seenBySlot) {
			expect([...answers], `slot ${slot} served both a specimen and the author's own slide`).toHaveLength(1);
		}
		// And the specimens really did get previews, so the invariant is not held by showing nothing.
		expect(showing(container).filter((s) => s !== null && Number(s.slice(2)) >= 4).length).toBeGreaterThan(0);
		unmount();
	});

	it('RE-POINTS a slot instead of remounting it — the property the module exists for', () => {
		const n = BASE_SLOTS * 2;
		const { container, unmount } = render(<Grid n={n} />);
		for (let i = 0; i < BASE_SLOTS; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		const firstWave = showing(container);
		expect(firstWave.length).toBe(BASE_SLOTS);
		const mountedOnce = mounts;
		expect(unmounts, 'a frame was torn down before any tile left the band').toBe(0);

		// The first wave scrolls away, a second wave arrives. Past the grace window, so the slots
		// really do change hands rather than being held.
		for (let i = 0; i < BASE_SLOTS; i++) {
			offScreen(face(container, i));
			intersect(face(container, i), false);
		}
		for (let i = BASE_SLOTS; i < n; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle(RELEASE_GRACE + APPLY_MS + 40);

		const secondWave = showing(container);
		expect(secondWave.some((s) => s !== null && Number(s.slice(2)) >= BASE_SLOTS), 'the second wave never got a slot').toBe(true);
		// THE RELATION. The slots now show different slides and not one frame was recreated:
		// no unmount, and no mount beyond the ones that opened the pool. A pool that re-created
		// its frames would pass every count assertion above and fix nothing at all.
		expect(unmounts, `${unmounts} frames were torn down; a pooled frame must outlive the tile it shows`).toBe(0);
		expect(mounts, `the pool mounted ${mounts - mountedOnce} extra frames instead of re-pointing`).toBe(mountedOnce);
		unmount();
	});

	// A free slot is hidden, but its document still holds the last slide it showed — photos
	// included, ~48MB decoded per 12MP photo. A kept-mounted surface that closes frees every slot,
	// so the pool PARKS a slot that stays free: a blank slide into the SAME frame.
	it('parks a slot that stays free on a blank slide, in the same frame, and wakes it on reuse', () => {
		const { container, unmount } = render(<Grid n={4} />);
		for (let i = 0; i < 2; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		expect(showing(container).sort()).toEqual(['# 0', '# 1']);
		const mounted = mounts;
		// The surface closes: every tile leaves the band.
		for (let i = 0; i < 2; i++) {
			offScreen(face(container, i));
			intersect(face(container, i), false);
		}
		settle(RELEASE_GRACE + APPLY_MS + 40);
		expect(showing(container).sort(), 'parked before PARK_MS: a scroll that comes back would pay a re-point').toEqual(['# 0', '# 1']);
		settle(PARK_MS + 100);
		expect(showing(container), 'a free slot still holds its last slide').toEqual([' ', ' ']);
		expect(unmounts, 'parking tore a frame down').toBe(0);
		expect(mounts).toBe(mounted);
		expect(reshapes, 'parking changed the frame shape: a full srcdoc write').toBe(0);
		// Reopened: the same frames show the tiles again.
		onScreen(face(container, 3));
		intersect(face(container, 3), true);
		settle();
		expect(showing(container)).toContain('# 3');
		expect(mounts).toBe(mounted);
		unmount();
	});

	it('parks a free slot on time even while passes keep running (a scrolling grid)', () => {
		const { container, unmount } = render(<Grid n={6} />);
		for (let i = 0; i < 2; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		for (let i = 0; i < 2; i++) {
			offScreen(face(container, i));
			intersect(face(container, i), false);
		}
		settle(RELEASE_GRACE + APPLY_MS + 40);
		// Other tiles keep coming and going faster than PARK_MS: each one runs a pass. The timer used to be
		// re-armed at now + PARK_MS by every pass, so the free slots were never parked.
		const steps = Math.ceil((PARK_MS * 2) / 1000);
		for (let k = 0; k < steps; k++) {
			const t = face(container, 2);
			onScreen(t);
			intersect(t, k % 2 === 0);
			settle(1000);
		}
		expect(showing(container).filter((x) => x === ' ').length, 'a free slot was never parked').toBeGreaterThan(0);
		unmount();
	});

	it('does not park a slot whose tile comes back inside PARK_MS', () => {
		const { container, unmount } = render(<Grid n={2} />);
		onScreen(face(container, 0));
		intersect(face(container, 0), true);
		settle();
		offScreen(face(container, 0));
		intersect(face(container, 0), false);
		settle(RELEASE_GRACE + APPLY_MS + 40);
		onScreen(face(container, 0));
		intersect(face(container, 0), true);
		settle(PARK_MS + 100);
		expect(showing(container)).toEqual(['# 0']);
		unmount();
	});

	it('prefers a tile ON SCREEN over one that is merely inside its release grace', () => {
		// The bug this pins, seen on the real gallery as three blank cards: a tile that had
		// scrolled away kept squatting on its slot through the grace window while a tile filling
		// the screen waited. Priority has to decide who KEEPS a slot, not only who gets a free one.
		const n = BASE_SLOTS + 4;
		const { container, unmount } = render(<Grid n={n} />);
		for (let i = 0; i < BASE_SLOTS; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		expect(showing(container).length).toBe(BASE_SLOTS);

		// Four early tiles leave the band but stay INSIDE the grace window; four new tiles arrive
		// and are on screen. Settle by less than RELEASE_GRACE, so the grace-holders are still
		// eligible to keep their slots — and must lose them anyway.
		for (let i = 0; i < 4; i++) {
			offScreen(face(container, i));
			intersect(face(container, i), false);
		}
		for (let i = BASE_SLOTS; i < n; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();

		const shown = showing(container);
		for (let i = BASE_SLOTS; i < n; i++) {
			expect(shown, `tile ${i} is on screen and has no preview; a grace-holder kept the slot`).toContain(`# ${i}`);
		}
		unmount();
	});

	it('does not paint a tile that its own nested scroller has hidden', () => {
		// The defect: a look tile scrolled out of the gallery's looks panel is still inside the
		// DIALOG's scroller, so the pool called it visible and painted its frame at the tile's
		// coordinates — outside the panel, on top of the gallery rows above it. Measured at 390x844,
		// six frames bleeding, four of them over other tiles, and steady rather than a flicker. The
		// frames cannot be clipped by the panel because they are not inside it, so the pool clips
		// them itself.
		const { container, unmount } = render(<NestedGrid n={2} />);
		at(container.querySelector('[data-testid="panel"]') as Element, 400, 100);
		at(face(container, 0), 410, 50); // inside the panel
		at(face(container, 1), 200, 50); // scrolled above it — in the DOM, out of view
		intersect(face(container, 0), true);
		intersect(face(container, 1), true);
		settle();
		const shown = slotsOf(container);
		expect(shown.find((x) => x.sample === '# 0')?.visible, 'the tile inside the panel is not painted').toBe(true);
		const bleeding = shown.find((x) => x.sample === '# 1');
		if (bleeding) expect(bleeding.visible, 'a tile the panel scrolled away is painting outside it').toBe(false);
		unmount();
	});

	it('clips to the visible part and offsets the frame back into place', () => {
		// The arithmetic, which the painted/not-painted assertion above cannot see: the OUTER box is
		// the visible slice, and the INNER box is the tile's whole rect shifted back by the slice's
		// origin. The frame must keep the tile's full size — the renderer scales its output to the
		// host box, so a cropped box would shrink the slide instead of cropping it.
		const { container, unmount } = render(<NestedGrid n={1} />);
		at(container.querySelector('[data-testid="panel"]') as Element, 400, 100); // panel: 400..500
		at(face(container, 0), 450, 90); // tile: 450..540 — its bottom 40px are past the panel
		intersect(face(container, 0), true);
		settle();
		const b = boxesOf(container, '# 0');
		expect(b, 'the tile got no slot').not.toBeNull();
		// The clip grows by FRAME_BLEED where nothing clips the tile, so the slide frame's edge
		// and shadow are not clipped away (docs/src/lib/slide-frame.ts); the panel still cuts it.
		expect(b?.outer.height, 'the clip box is not the visible slice').toBe(50 + FRAME_BLEED); // (450 - FRAME_BLEED)..500
		expect(b?.outer.top).toBe(450 - FRAME_BLEED);
		expect(b?.inner.height, 'the frame was cropped instead of clipped').toBe(90);
		expect(b?.inner.top, 'the frame was not offset back into place').toBe(FRAME_BLEED); // 450 - (450 - FRAME_BLEED)
		unmount();
	});

	it('offsets the frame the right WAY when the clip cuts the top', () => {
		// The case above cuts the BOTTOM, where `rect.top - clip.top` is 0 either way round — so it
		// cannot tell the correct offset from its negation, and a sign flip passes it. Cutting the
		// TOP is the state a tile is in for most of a downward scroll, and there the sign is the
		// whole difference between a frame in place and a frame slid off by the cut.
		const { container, unmount } = render(<NestedGrid n={1} />);
		at(container.querySelector('[data-testid="panel"]') as Element, 400, 100); // panel: 400..500
		at(face(container, 0), 360, 90); // tile: 360..450 — its top 40px are above the panel
		intersect(face(container, 0), true);
		settle();
		const b = boxesOf(container, '# 0');
		expect(b?.outer.top, 'the clip box did not start at the panel').toBe(400);
		expect(b?.outer.height, 'the clip box is not the visible slice').toBe(50 + FRAME_BLEED); // 400..(450 + FRAME_BLEED)
		expect(b?.inner.top, 'the frame is offset the wrong way, so it slides off by the cut').toBe(-40);
		expect(b?.inner.height, 'the frame was cropped instead of clipped').toBe(90);
		unmount();
	});

	it('does not clamp the clip to the viewport', () => {
		// The other half of "keep the clip inside the pool", and it had no coverage: a clip stored in
		// LAYER coordinates must not carry a viewport term either, for the same reason it must not
		// carry the dialog's — the layer scrolls, the viewport does not. Measured on the real phone
		// sheet with only the clamp restored: 2 of 10 tiles painting a 15px blank strip, steady.
		// A tile below the fold keeps its full box here; the browser is what stops it painting.
		const { container, unmount } = render(<Grid n={1} />);
		at(face(container, 0), 5000, 100); // far below any viewport jsdom reports
		intersect(face(container, 0), true);
		settle();
		const b = boxesOf(container, '# 0');
		expect(b?.outer.height, 'the clip was clamped to the viewport').toBe(100 + 2 * FRAME_BLEED);
		unmount();
	});

	it('arms no pass after it unmounts', () => {
		// React runs a deleted tree's cleanups PARENT FIRST, so the pool's own cleanup cannot cancel
		// the pass each child's `unregister` arms after it. Clearing the timer there looks like a fix
		// and measurably is not: one timer stayed armed, holding this pool's closures for up to
		// APPLY_MS past unmount, in the module whose whole subject is retained memory.
		const { container, unmount } = render(<Grid n={3} />);
		for (let i = 0; i < 3; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		unmount();
		expect(vi.getTimerCount(), 'a pass is still armed after the pool unmounted').toBe(0);
	});

	it('still paints after a StrictMode remount', () => {
		// StrictMode (the dev server's Studio island) mounts, runs every cleanup, then re-runs every
		// effect on the SAME refs. The teardown sets `alive` false; if the re-run does not set it
		// back, `schedule()` refuses to arm for the pool's whole life and every tile stays blank on
		// `astro dev` while the production build paints — followups.d/2391-p2, measured 0 slots.
		const { container, unmount } = render(
			<StrictMode>
				<Grid n={2} />
			</StrictMode>,
		);
		onScreen(face(container, 0));
		intersect(face(container, 0), true);
		settle();
		expect(showing(container), 'the pool stopped scheduling after a StrictMode remount').toEqual(['# 0']);
		unmount();
		expect(vi.getTimerCount(), 'a pass is still armed after the pool unmounted').toBe(0);
	});

	it('releases the scroll listener when the scroller that needed it goes away', () => {
		// The memory half of the same commit: a looks panel is mounted per open with a FRESH scroller
		// element, so a map keyed by that element — holding a listener closure over it — pins the
		// whole detached panel subtree. Measured before the fix: twelve opens, twelve detached
		// scrollers, ~114 detached nodes alive through a forced GC.
		const { container, rerender, unmount } = render(<PanelGrid open />);
		const panel = container.querySelector('[data-testid="panel"]') as HTMLElement & { __off?: number };
		at(panel, 0, 400);
		at(face(container, 0), 10, 100);
		intersect(face(container, 0), true);
		settle();
		expect(listeners.get(panel), 'the pool never watched the panel').toBe(1);
		rerender(<PanelGrid open={false} />);
		settle();
		expect(listeners.get(panel), 'the listener outlived the panel it was watching').toBe(0);
		unmount();
	});

	it('re-measures when only the horizontal part of the clip moves', () => {
		// `reposition` skips the state write when nothing moved, and that comparison has to read
		// every field the render uses. It compared six of nine; the three it missed are silent —
		// a frame frozen at a stale box with no visible cause.
		const { container, unmount } = render(<NestedGrid n={1} />);
		const panel = container.querySelector('[data-testid="panel"]') as HTMLElement;
		at(panel, 0, 400);
		at(face(container, 0), 10, 100);
		intersect(face(container, 0), true);
		settle();
		expect(boxesOf(container, '# 0')?.outer.width).toBe(200);
		// Narrow the PANEL horizontally only: every vertical term stays put.
		widths.set(panel, 120);
		act(() => {
			panel.dispatchEvent(new Event('scroll'));
			vi.advanceTimersByTime(40);
		});
		expect(boxesOf(container, '# 0')?.outer.width, 'a horizontal-only move was skipped as "unmoved"').toBe(120);
		unmount();
	});

	it('does not fold an ancestor ABOVE the pool into the clip', () => {
		// A clip box is stored in LAYER coordinates, and the layer scrolls with the grid's content —
		// so a term taken from an ancestor above the layer is anchored to the viewport instead and
		// goes stale the moment anything outside scrolls. Measured on the real gallery before this
		// was fixed: one 40px wheel tick left 4 of 10 tiles painting a blank 40px strip, steady for
		// ten seconds. Those terms are also unnecessary: every ancestor above the layer clips the
		// LAYER too, so the browser already applies them.
		const { container, unmount } = render(<OuterAndNestedGrid />);
		at(container.querySelector('[data-testid="outer"]') as Element, 0, 200); // outer: 0..200
		at(container.querySelector('[data-testid="panel"]') as Element, 0, 900); // panel: 0..900
		at(face(container, 0), 300, 100); // tile: 300..400 — inside the panel, past the OUTER box
		intersect(face(container, 0), true);
		settle();
		const b = boxesOf(container, '# 0');
		expect(b, 'the tile got no slot').not.toBeNull();
		// The panel does not clip it, so the slot is the whole tile. If the outer scroller had been
		// folded in, this would be 0 — and stale the moment the outer scroller moved.
		expect(b?.outer.height, 'an ancestor above the pool was folded into the clip').toBe(100 + 2 * FRAME_BLEED);
		unmount();
	});

	it('roots its observer at the scroller the tiles actually scroll in', () => {
		// `rootMargin` is applied to the ROOT. With a null root the observer still clips against
		// intermediate scrollers, so the 150px margin — the head start a tile gets before it is
		// needed — silently bought nothing on every grid this ships to, all of which scroll inside a
		// container.
		const { container, unmount } = render(<ScrollGrid n={3} />);
		const scroller = container.querySelector('[data-testid="scroller"]');
		expect(observers.length).toBeGreaterThan(0);
		for (const o of observers) {
			expect(o.options.root, 'an observer was rooted at the viewport instead of the scroller').toBe(scroller);
			expect(o.options.rootMargin, 'the band margin is gone').toBeTruthy();
		}
		unmount();
	});

	it('reads the LAST entry of a coalesced batch, not the first', () => {
		// `[true, false]` is one batch saying "it came in and went out again". Reading entries[0]
		// leaves the tile marked in band forever, which strands a slot on a tile nobody can see.
		const { container, unmount } = render(<Grid n={3} />);
		deliver(face(container, 0), [true, false]);
		intersect(face(container, 1), true);
		settle(RELEASE_GRACE + APPLY_MS + 40);
		expect(showing(container), 'a tile that left in a coalesced batch kept its slot').toEqual(['# 1']);
		unmount();
	});
});

describe('PooledThumbFace — the tile box', () => {
	it('renders the caller box and no frame of its own', () => {
		const { container, unmount } = render(<Grid n={1} />);
		const box = face(container, 0) as HTMLElement;
		expect(box.tagName).toBe('SPAN');
		// The caller's box classes survive, so the grid's scroll height does not depend on whether
		// a preview happens to be mounted.
		expect(box.className).toContain('aspect-video');
		expect(box.className).toContain('w-full');
		// The box is EMPTY — no engine host anywhere inside the tile's own subtree. (The pool's
		// frames are elsewhere in the tree, which is the point; `showing()` finds them.)
		expect((container.querySelector('[data-testid="tile-0"]') as HTMLElement).querySelector('figure'), 'the tile mounted its own engine host instead of using the pool').toBeNull();
		unmount();
	});

	it('degrades to an empty box outside a pool rather than throwing', () => {
		const { container, unmount } = render(<Grid n={2} pooled={false} />);
		settle();
		expect(showing(container)).toEqual([]);
		expect(face(container, 0)).toBeTruthy();
		unmount();
	});

	it('forwards the specimen declaration per tile, and defaults to keeping the alarms', () => {
		// A catalog sample is silenced; the author's own slide is not. The default matters more
		// than the override: a face that declared `specimen` for everyone silenced Present's slide
		// overview, which is exactly where an author scans for a clipped slide.
		const plain = render(<Grid n={1} />);
		intersect(face(plain.container, 0), true);
		settle();
		expect(plain.container.querySelector('[data-testid="deck-preview"]')?.getAttribute('data-specimen'), "a thumbnail of the author's own slide was silenced").toBe('no');
		plain.unmount();

		const spec = render(<Grid n={1} specimen />);
		intersect(face(spec.container, 0), true);
		settle();
		expect(spec.container.querySelector('[data-testid="deck-preview"]')?.getAttribute('data-specimen'), 'a catalog specimen was not silenced').toBe('yes');
		spec.unmount();
	});
});

describe('PreviewPool — a tile of another shape', () => {
	it('gets a new slot of its own shape under the ceiling, never a rewrite of a free one', () => {
		// The Add slide gallery stays mounted between opens, so every rewrite it repeats is repeated on
		// every reopen. Its one Mermaid tile took a free slot of the plain shape — two `srcdoc` writes
		// per reopen on WebKit (measured) — until the pool gave it one of its own.
		reshapes = 0;
		const samples = ['# 0', '# 1', '```mermaid\ngraph TD\n```'];
		const { container } = render(
			<PreviewPool>
				{samples.map((sample, i) => (
					<div key={sample} data-testid={`tile-${i}`}>
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={sample} className="aspect-video w-full" />
					</div>
				))}
			</PreviewPool>,
		);
		for (const i of [0, 1]) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		for (const i of [0, 1]) {
			offScreen(face(container, i));
			intersect(face(container, i), false);
		}
		settle(RELEASE_GRACE + APPLY_MS + 50);
		onScreen(face(container, 2));
		intersect(face(container, 2), true);
		settle();
		expect(showing(container)).toContain(samples[2]);
		expect(reshapes, 'a free slot of the plain shape was rewritten for the Mermaid tile').toBe(0);
	});

	it('at the ceiling, still gives a shape the pool holds no slot of its own one', () => {
		reshapes = 0;
		const samples = [...Array.from({ length: BASE_SLOTS }, (_, i) => `# ${i}`), '```mermaid\ngraph TD\n```'];
		const { container } = render(
			<PreviewPool>
				{samples.map((sample, i) => (
					<div key={sample} data-testid={`tile-${i}`}>
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={sample} className="aspect-video w-full" />
					</div>
				))}
			</PreviewPool>,
		);
		for (let i = 0; i < BASE_SLOTS; i++) {
			onScreen(face(container, i));
			intersect(face(container, i), true);
		}
		settle();
		for (let i = 0; i < BASE_SLOTS; i++) {
			offScreen(face(container, i));
			intersect(face(container, i), false);
		}
		settle(RELEASE_GRACE + APPLY_MS + 50);
		onScreen(face(container, BASE_SLOTS));
		intersect(face(container, BASE_SLOTS), true);
		settle();
		expect(showing(container)).toContain(samples[BASE_SLOTS]);
		expect(reshapes, 'a full pool rewrote a plain slot for the one Mermaid tile').toBe(0);
	});

	it('never rewrites the one Mermaid frame for a plain tile whose own frames are all busy, even at the ceiling', () => {
		// The Add slide gallery under LITE (ceiling 12) put 12 plain tiles on screen at 1440x900. The 12th took the one free
		// Mermaid frame, and the Mermaid tile then rewrote a plain one: about two documents on every reopen, with no bound
		// (MR-3 under ?tier=lite, 31 steals in 12 runs). The same steal happened on FULL whenever the pool sat at its on-screen
		// cap. A ceiling of 4 here stands in for both: 3 plain + 1 Mermaid fill it, then 4 plain tiles want frames at once.
		reshapes = 0;
		const MER = '```mermaid\ngraph TD\n```';
		const samples = ['# 0', '# 1', '# 2', '# 3', MER];
		const reports: PoolReport[] = [];
		const { container } = render(
			<PreviewPool maxSlots={4} onSettle={(r) => reports.push(r)}>
				{samples.map((sample, i) => (
					<div key={sample} data-testid={`tile-${i}`}>
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={sample} className="aspect-video w-full" />
					</div>
				))}
			</PreviewPool>,
		);
		const show = (on: number[], off: number[]) => {
			for (const i of off) {
				offScreen(face(container, i));
				intersect(face(container, i), false);
			}
			for (const i of on) {
				onScreen(face(container, i));
				intersect(face(container, i), true);
			}
		};
		show([0, 1, 2, 4], []);
		settle();
		show([3], [4]);
		settle(RELEASE_GRACE + APPLY_MS + 50);
		expect(showing(container)).toEqual(expect.arrayContaining(['# 0', '# 1', '# 2', '# 3']));
		// And back: the Mermaid tile finds its own frame still built for it.
		show([4], [3]);
		settle(RELEASE_GRACE + APPLY_MS + 50);
		expect(showing(container)).toContain(MER);
		expect(reshapes, 'a frame was rewritten across the Mermaid boundary').toBe(0);
		const last = reports[reports.length - 1];
		expect(last.slots, 'one spare frame past the ceiling, and no more').toBe(4 + SHAPE_SPARE);
		expect(last.capacity, 'the spare is not more tiles on screen').toBe(4);
	});

	it('keeps the Mermaid frame through a filter round trip, and gives the spare back on a look change', () => {
		// A filter (or a looks panel remounted per open) unregisters the Mermaid tile for a while. Its frame must survive
		// that: reading staleness from the registered tiles trimmed it, or gave it to a plain tile, and a new frame was
		// made on every round trip (checker 18, measured: mounts and unmounts +1 each per round trip).
		const MER = '```mermaid\ngraph TD\n```';
		const reports: PoolReport[] = [];
		const Pool = ({ withMer, palette = 'a' }: { withMer: boolean; palette?: string }) => (
			<PreviewPool maxSlots={4} onSettle={(r) => reports.push(r)}>
				{['# 0', '# 1', '# 2', '# 3', ...(withMer ? [MER] : [])].map((sample, i) => (
					<div key={sample} data-testid={`tile-${i}`}>
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={sample} paletteOverride={palette} className="aspect-video w-full" />
					</div>
				))}
			</PreviewPool>
		);
		const { container, rerender } = render(<Pool withMer />);
		const show = (on: number[], off: number[]) => {
			for (const i of off) {
				offScreen(face(container, i));
				intersect(face(container, i), false);
			}
			for (const i of on) {
				onScreen(face(container, i));
				intersect(face(container, i), true);
			}
		};
		// Four plain frames first, so the Mermaid tile's frame is the spare at the END of the list, where the trim pops.
		show([0, 1, 2, 3], []);
		settle();
		show([4], [3]);
		settle(RELEASE_GRACE + APPLY_MS + 50);
		expect(reports[reports.length - 1].slots).toBe(4 + SHAPE_SPARE);
		reshapes = 0;
		const [m0, u0] = [mounts, unmounts];
		for (let round = 0; round < 3; round++) {
			rerender(<Pool withMer={false} />);
			settle(RELEASE_GRACE + APPLY_MS + 50);
			rerender(<Pool withMer />);
			show([0, 1, 2, 4], [3]);
			settle(RELEASE_GRACE + APPLY_MS + 50);
			expect(showing(container)).toContain(MER);
		}
		expect([mounts - m0, unmounts - u0], 'a filter round trip destroyed or made a frame').toEqual([0, 0]);
		expect(reshapes, 'a filter round trip rewrote a frame across the Mermaid boundary').toBe(0);
		// A look change with the Mermaid tile gone: every old frame is stale, the grid is one shape, the spare goes back.
		rerender(<Pool withMer={false} palette="b" />);
		show([0, 1, 2, 3], []);
		settle();
		show([], [0, 1, 2, 3]);
		settle(RELEASE_GRACE + APPLY_MS + 50);
		expect(reports[reports.length - 1].slots, 'the spare outlived the look that needed it').toBe(4);
		expect(slotRoom(12, false)).toBe(12);
		expect(slotRoom(12, true)).toBe(12 + SHAPE_SPARE);
		expect(slotRoom(HARD_MAX_SLOTS, true)).toBe(HARD_MAX_SLOTS);
	});

	it('keeps a local layout frame through a filter round trip, the gallery saying its CSS is per tile', () => {
		// The same round trip with a local layout's own CSS as the second shape. Inferring "deck-wide CSS" from the
		// registered tiles turned true once the filter hid the local tile (every tile left carried none), which made its
		// frame stale and trimmed it: slots 4,5,4,5, three frames made and destroyed in three round trips (card grader).
		const LOCAL = '# local';
		const Pool = ({ withLocal }: { withLocal: boolean }) => (
			<PreviewPool maxSlots={4} tileCss>
				{['# 0', '# 1', '# 2', '# 3', ...(withLocal ? [LOCAL] : [])].map((sample, i) => (
					<div key={sample} data-testid={`tile-${i}`}>
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={sample} extraCss={sample === LOCAL ? '.x{color:red}' : undefined} className="aspect-video w-full" />
					</div>
				))}
			</PreviewPool>
		);
		const { container, rerender } = render(<Pool withLocal />);
		const show = (on: number[], off: number[]) => {
			for (const i of off) {
				offScreen(face(container, i));
				intersect(face(container, i), false);
			}
			for (const i of on) {
				onScreen(face(container, i));
				intersect(face(container, i), true);
			}
		};
		show([0, 1, 2, 3], []);
		settle();
		show([4], [3]);
		settle(RELEASE_GRACE + APPLY_MS + 50);
		const [m0, u0] = [mounts, unmounts];
		for (let round = 0; round < 3; round++) {
			rerender(<Pool withLocal={false} />);
			settle(RELEASE_GRACE + APPLY_MS + 50);
			rerender(<Pool withLocal />);
			show([0, 1, 2, 4], [3]);
			settle(RELEASE_GRACE + APPLY_MS + 50);
			expect(showing(container)).toContain(LOCAL);
		}
		expect([mounts - m0, unmounts - u0], 'a filter round trip destroyed or made a frame').toEqual([0, 0]);
	});

	for (const kind of ['mermaid', 'local'] as const) {
		it(`keeps every frame through an empty-search bounce (${kind})`, () => {
			// A search that matches nothing renders an empty state, and every tile unregisters. Reading staleness from the
			// empty set called every frame stale and trimmed the spare on every bounce: slots 4,5,4,5, three frames made and
			// destroyed in three bounces, one document per typo on LITE (card grader, #3441).
			const MER = '```mermaid\ngraph TD\n```';
			const odd = kind === 'mermaid' ? MER : '# local';
			const Pool = ({ empty }: { empty: boolean }) => (
				<PreviewPool maxSlots={4} tileCss>
					{empty ? (
						<p>none</p>
					) : (
						['# 0', '# 1', '# 2', '# 3', odd].map((sample, i) => (
							<div key={sample} data-testid={`tile-${i}`}>
								<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={sample} extraCss={sample === '# local' ? '.x{color:red}' : undefined} className="aspect-video w-full" />
							</div>
						))
					)}
				</PreviewPool>
			);
			const { container, rerender } = render(<Pool empty={false} />);
			const show = (on: number[], off: number[]) => {
				for (const i of off) {
					offScreen(face(container, i));
					intersect(face(container, i), false);
				}
				for (const i of on) {
					onScreen(face(container, i));
					intersect(face(container, i), true);
				}
			};
			show([0, 1, 2, 3], []);
			settle();
			show([4], [3]);
			settle(RELEASE_GRACE + APPLY_MS + 50);
			const [m0, u0] = [mounts, unmounts];
			reshapes = 0;
			for (let round = 0; round < 3; round++) {
				rerender(<Pool empty />);
				settle(RELEASE_GRACE + APPLY_MS + 50);
				rerender(<Pool empty={false} />);
				show([0, 1, 2, 4], [3]);
				settle(RELEASE_GRACE + APPLY_MS + 50);
				expect(showing(container)).toContain(odd);
			}
			expect([mounts - m0, unmounts - u0, reshapes], 'an empty-search bounce made, destroyed or rewrote a frame').toEqual([0, 0, 0]);
		});
	}

	it('reuses the frames a palette change left stale instead of growing past them', () => {
		// A one-shape grid, its frames free while the reader is away (the Add slide gallery stays mounted, closed), then a
		// palette change. Every free frame is keyed to the old palette and matches no tile. Growing past them doubled the
		// pool on FULL (10 frames became 20); reusing them costs the same writes and keeps 10.
		const reports: PoolReport[] = [];
		const Pool = ({ palette }: { palette: string }) => (
			<PreviewPool onSettle={(r) => reports.push(r)}>
				{Array.from({ length: BASE_SLOTS }, (_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length fake grid; the index IS the tile's identity.
					<div key={i} data-testid={`tile-${i}`}>
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={`# ${i}`} paletteOverride={palette} className="aspect-video w-full" />
					</div>
				))}
			</PreviewPool>
		);
		const { container, rerender } = render(<Pool palette="a" />);
		const all = Array.from({ length: BASE_SLOTS }, (_, i) => i);
		const set = (on: boolean) => {
			for (const i of all) {
				(on ? onScreen : offScreen)(face(container, i));
				intersect(face(container, i), on);
			}
		};
		set(true);
		settle();
		expect(reports[reports.length - 1].slots).toBe(BASE_SLOTS);
		set(false);
		settle(RELEASE_GRACE + APPLY_MS + 50);
		rerender(<Pool palette="b" />);
		set(true);
		settle();
		const last = reports[reports.length - 1];
		expect(last.held).toBe(BASE_SLOTS);
		expect(last.slots, 'a palette change grew the pool past its stale frames').toBe(BASE_SLOTS);
	});

	it('reuses the frames a deck-wide CSS edit left stale, as it does after a palette change', () => {
		// The overview, the map, Reshape and the layout menu pass one deck-wide CSS to every tile, so an edit to it moves
		// every tile off its frames at once, as a palette change does (checker 18: 10 frames became 20 here before).
		const reports: PoolReport[] = [];
		const Pool = ({ palette }: { palette: string }) => (
			<PreviewPool onSettle={(r) => reports.push(r)}>
				{Array.from({ length: BASE_SLOTS }, (_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length fake grid; the index IS the tile's identity.
					<div key={i} data-testid={`tile-${i}`}>
						<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={`# ${i}`} extraCss={palette} className="aspect-video w-full" />
					</div>
				))}
			</PreviewPool>
		);
		const { container, rerender } = render(<Pool palette=".a{}" />);
		const all = Array.from({ length: BASE_SLOTS }, (_, i) => i);
		const set = (on: boolean) => {
			for (const i of all) {
				(on ? onScreen : offScreen)(face(container, i));
				intersect(face(container, i), on);
			}
		};
		set(true);
		settle();
		expect(reports[reports.length - 1].slots).toBe(BASE_SLOTS);
		set(false);
		settle(RELEASE_GRACE + APPLY_MS + 50);
		rerender(<Pool palette=".b{}" />);
		set(true);
		settle();
		const last = reports[reports.length - 1];
		expect(last.held).toBe(BASE_SLOTS);
		expect(last.slots, 'a deck CSS edit grew the pool past its stale frames').toBe(BASE_SLOTS);
	});
});

describe('slotShows, the frame-side check before a poster capture', () => {
	const props = { options: {} as never, sample: '# A', slideIndex: 2 };
	function slot(host: Record<string, unknown>, feybon = true) {
		const outer = document.createElement('div');
		const s = document.createElement('div');
		const h = document.createElement('figure');
		Object.assign(h, host);
		const f = document.createElement('iframe');
		h.appendChild(f);
		s.appendChild(h);
		outer.appendChild(s);
		document.body.appendChild(outer);
		if (feybon) f.contentDocument?.body.insertAdjacentHTML('beforeend', '<div class="feybon"><section></section></div>');
		return s;
	}
	it('is true for a painted frame on the asked slide', () => {
		expect(slotShows(slot({ __feybonShownSlide: { index: 2 } }), props)).toBe(true);
	});
	it('is false while a full write is still loading: the old document is still in the frame', () => {
		expect(slotShows(slot({ __feybonPendingLoad: true, __feybonShownSlide: { index: 2 } }), props)).toBe(false);
	});
	it('is false when the frame shows another slide (a deferred render of the tile the slot left)', () => {
		expect(slotShows(slot({ __feybonShownSlide: { index: 1 } }), props)).toBe(false);
	});
	it('is false with no slide in the frame', () => {
		expect(slotShows(slot({}, false), props)).toBe(false);
	});
});

describe('tierSlotCaps — the device tier', () => {
	it('keeps the host numbers on FULL', () => {
		expect(tierSlotCaps(BASE_SLOTS, HARD_MAX_SLOTS, false)).toEqual({ baseSlots: 10, maxSlots: 28 });
	});
	it('holds a LITE device to 6 to 12 frames, and a host asking for fewer keeps its own (device-capability-tiers §4)', () => {
		expect(tierSlotCaps(BASE_SLOTS, HARD_MAX_SLOTS, true)).toEqual({ baseSlots: 6, maxSlots: 12 });
		expect(tierSlotCaps(4, 8, true)).toEqual({ baseSlots: 4, maxSlots: 8 });
	});
});

// A capture's copy and draw are one main-thread task that cannot be interrupted (up to ~390 ms at 4x CPU with the slide's fonts embedded),
// so it waits for the READER to be still, not only the scroller: one started mid-word made the next keystroke wait.
describe('the capture gate waits for the reader as well as the scroller', () => {
	it('goes only once the scroller and the reader have both been still long enough', () => {
		expect(captureWait(CAPTURE_QUIET_MS, CAPTURE_INPUT_QUIET_MS)).toBe(0);
		expect(captureWait(CAPTURE_QUIET_MS, 0)).toBe(CAPTURE_INPUT_QUIET_MS);
		expect(captureWait(0, CAPTURE_INPUT_QUIET_MS)).toBe(CAPTURE_QUIET_MS);
		expect(captureWait(CAPTURE_QUIET_MS, CAPTURE_INPUT_QUIET_MS - 100)).toBe(100);
	});
	it('hears a keystroke anywhere on the page', () => {
		hearInput();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
		expect(readerQuietFor()).toBeLessThan(CAPTURE_INPUT_QUIET_MS);
	});
});

// The reader-input gate listens from the pool's MOUNT, not its first capture: the first capture is the costliest, and a
// reader typing before it must hold it back. A fresh module, so no earlier test has installed the listener already.
describe('the pool hears the reader from the moment it mounts', () => {
	it('notes a keystroke after mount, before any capture has run', async () => {
		vi.resetModules();
		const fresh = await import('./preview-pool');
		render(<fresh.PreviewPool>{null}</fresh.PreviewPool>);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
		expect(fresh.readerQuietFor()).toBeLessThan(fresh.CAPTURE_INPUT_QUIET_MS);
	});
});

describe('showsOther, the check that hides a frame until it paints its new slide (#3507)', () => {
	const p = (sample: string, extraCss?: string) => ({ sample, extraCss }) as unknown as Parameters<typeof showsOther>[1];
	it('a different slide or a different component stylesheet is another picture', () => {
		expect(showsOther(p('# A'), p('# B'))).toBe(true);
		expect(showsOther(p('# A', 'x{}'), p('# A', 'y{}'))).toBe(true);
	});
	it('the same slide is not, and a slot with no picture yet has nothing to hide', () => {
		expect(showsOther(p('# A'), p('# A'))).toBe(false);
		expect(showsOther(null, p('# A'))).toBe(false);
	});
	it('the backstop is short enough that a frame that never reports cannot leave a tile blank for long', () => {
		// Long enough for a slow phone's full write, short enough that a lost render never leaves a tile blank for long.
		expect(PENDING_HARD_MS).toBeGreaterThanOrEqual(3000);
		expect(PENDING_HARD_MS).toBeLessThanOrEqual(10000);
	});
});

describe('paintedIsCurrent, which paint may unhide a slot (#3507)', () => {
	const p = (sample: string, extraCss?: string) => ({ sample, extraCss }) as unknown as Parameters<typeof paintedIsCurrent>[0];
	it('a paint of the slide the slot holds unhides it', () => {
		expect(paintedIsCurrent(p('# B'), { sample: '# B', extraCss: undefined })).toBe(true);
		expect(paintedIsCurrent(p('# B', 'x{}'), { sample: '# B', extraCss: 'x{}' })).toBe(true);
	});
	it('a late paint of the slide it held before does not: that is the old picture', () => {
		expect(paintedIsCurrent(p('# B'), { sample: '# A', extraCss: undefined })).toBe(false);
		expect(paintedIsCurrent(p('# B', 'y{}'), { sample: '# B', extraCss: 'x{}' })).toBe(false);
		expect(paintedIsCurrent(null, { sample: '# B', extraCss: undefined })).toBe(false);
	});
});

describe('a slot handed another slide is hidden until it paints it, and never for long (#3507)', () => {
	function One({ sample }: { sample: string }) {
		return (
			<PreviewPool>
				<div data-testid="tile-0">
					<PooledThumbFace options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} sample={sample} className="aspect-video w-full" />
				</div>
			</PreviewPool>
		);
	}
	const shown = (c: HTMLElement) => slotsOf(c).map((s) => `${s.sample}:${s.visible ? 'shown' : 'hidden'}`);

	it('keeps the old picture hidden until the bound, then shows the slot', () => {
		paints.add('# A');
		const { container, rerender, unmount } = render(<One sample="# A" />);
		intersect(face(container, 0), true);
		settle();
		expect(shown(container)).toEqual(['# A:shown']);
		// The slot moves to a slide whose render never lands: the frame still holds `# A`, the wrong picture.
		rerender(<One sample="# B" />);
		settle();
		expect(shown(container)).toEqual(['# B:hidden']);
		act(() => {
			// The slot began waiting inside `settle()`, up to APPLY_MS before it returned: stay clear of the edge.
			vi.advanceTimersByTime(PENDING_HARD_MS - APPLY_MS - 100);
		});
		expect(shown(container), 'a slot showed the old picture before the bound').toEqual(['# B:hidden']);
		act(() => {
			vi.advanceTimersByTime(APPLY_MS + 200);
		});
		expect(shown(container), 'past the hard bound the tile must not stay blank').toEqual(['# B:shown']);
		unmount();
	});

	it('a late paint of the slide it held before does not show the slot (the render issued for it landed late)', () => {
		const { container, rerender, unmount } = render(<One sample="# A" />);
		intersect(face(container, 0), true);
		settle();
		rerender(<One sample="# B" />);
		settle();
		// A's first render, still in flight when the slot moved, lands now and reports A.
		act(() => paintNow?.({ sample: '# A', extraCss: undefined }));
		act(() => {
			vi.advanceTimersByTime(2000);
		});
		expect(shown(container), 'a paint of the old slide unhid the new tile').toEqual(['# B:hidden']);
		act(() => paintNow?.({ sample: '# B', extraCss: undefined }));
		expect(shown(container)).toEqual(['# B:shown']);
		unmount();
	});

	it('shows the slot the moment it paints the slide it now holds', () => {
		paints.add('# A');
		paints.add('# B');
		const { container, rerender, unmount } = render(<One sample="# A" />);
		intersect(face(container, 0), true);
		settle();
		rerender(<One sample="# B" />);
		settle();
		expect(shown(container)).toEqual(['# B:shown']);
		unmount();
	});
});

describe('a slot offers its picture to the tile that holds it (onPicture)', () => {
	const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };
	function One({ sample = '# A', theme, onPicture }: { sample?: string; theme?: { name: string; css: string }; onPicture: (capture: () => Promise<Blob | null>) => void }) {
		return (
			<PreviewPool>
				<div data-testid="tile-0">
					<PooledThumbFace options={{ ...options }} sample={sample} extraTheme={theme} onPicture={onPicture} className="aspect-video w-full" />
				</div>
			</PreviewPool>
		);
	}
	const away = (c: HTMLElement) => {
		intersect(face(c, 0), false);
		settle(RELEASE_GRACE + APPLY_MS + 50);
	};
	const back = (c: HTMLElement) => {
		intersect(face(c, 0), true);
		settle(); // the pass that hands the slot out
		settle(1000);
	};

	it('when the draw ended while the tile was out of reach, and the tile came back', () => {
		const onPicture = vi.fn();
		const { container, unmount } = render(<One onPicture={onPicture} />);
		intersect(face(container, 0), true);
		settle();
		away(container);
		act(() => renderNow?.(true));
		settle(1000);
		expect(onPicture, 'no tile holds the slot, so there is nobody to offer to').not.toHaveBeenCalled();
		back(container);
		expect(onPicture).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('not before the draw of what it holds now has ended', () => {
		const onPicture = vi.fn();
		const { container, rerender, unmount } = render(<One onPicture={onPicture} />);
		intersect(face(container, 0), true);
		settle();
		away(container);
		act(() => renderNow?.(true));
		rerender(<One sample="# B" onPicture={onPicture} />);
		back(container);
		expect(onPicture, 'the frame still shows the slide it drew before').not.toHaveBeenCalled();
		act(() => renderNow?.(true));
		settle(1000);
		expect(onPicture).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('not from a frame that was blanked meanwhile, until it has drawn again', () => {
		const onPicture = vi.fn();
		const { container, unmount } = render(<One onPicture={onPicture} />);
		intersect(face(container, 0), true);
		settle();
		away(container);
		act(() => renderNow?.(true));
		settle(PARK_MS + 1000);
		back(container);
		expect(onPicture, 'the frame is still blank').not.toHaveBeenCalled();
		act(() => renderNow?.(true));
		settle(1000);
		expect(onPicture).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('when the tile was handed new props with the same values just after the draw', () => {
		const onPicture = vi.fn();
		const { container, rerender, unmount } = render(<One onPicture={onPicture} />);
		intersect(face(container, 0), true);
		settle();
		act(() => renderNow?.(true));
		settle(CAPTURE_SETTLE_MS - 10);
		rerender(<One onPicture={onPicture} />);
		settle();
		settle(1000);
		expect(onPicture).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('not when an older slide finished drawing after the tile moved on, held or not', () => {
		const onPicture = vi.fn();
		const { container, rerender, unmount } = render(<One onPicture={onPicture} />);
		intersect(face(container, 0), true);
		settle();
		rerender(<One sample="# B" onPicture={onPicture} />);
		settle();
		act(() => renderNow?.(false));
		settle(1000);
		expect(onPicture, 'the tile held the slot').not.toHaveBeenCalled();
		away(container);
		act(() => renderNow?.(false));
		back(container);
		expect(onPicture, 'the tile came back').not.toHaveBeenCalled();
		act(() => renderNow?.(true));
		settle(1000);
		expect(onPicture).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('not of the old slide when the tile changes while the frame settles', () => {
		const onPicture = vi.fn();
		const { container, rerender, unmount } = render(<One onPicture={onPicture} />);
		intersect(face(container, 0), true);
		settle();
		act(() => renderNow?.(true));
		rerender(<One sample="# B" onPicture={onPicture} />);
		settle();
		settle(1000);
		expect(onPicture, 'the new slide has not drawn').not.toHaveBeenCalled();
		act(() => renderNow?.(true));
		settle(1000);
		expect(onPicture).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('when a host hands over a fresh theme object with the same rules, while the frame settles or the picture waits', async () => {
		let taken: Promise<Blob | null> | undefined;
		const onPicture = vi.fn((capture: () => Promise<Blob | null>) => {
			taken ??= capture(); // the map takes no second offer while the first is waiting
		});
		const tile = (css = 'section{}') => <One theme={{ name: 'mine', css }} onPicture={onPicture} />;
		const { container, rerender, unmount } = render(tile());
		intersect(face(container, 0), true);
		settle();
		act(() => renderNow?.(true));
		rerender(tile());
		settle();
		settle(CAPTURE_SETTLE_MS);
		expect(onPicture).toHaveBeenCalledTimes(1);
		// The frame shows a slide, and the picture is still in the queue when the next fresh object comes.
		const frame = container.querySelector('[data-testid="deck-preview"]')?.appendChild(document.createElement('iframe'));
		if (frame?.contentDocument) frame.contentDocument.body.innerHTML = '<div class="feybon"><section></section></div>';
		rerender(tile());
		settle();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(CAPTURE_QUIET_MS + CAPTURE_INPUT_QUIET_MS + 4000);
		});
		expect(await taken).toBeInstanceOf(Blob);
		// Other rules under the same name are another picture.
		onPicture.mockClear();
		rerender(tile('section{color:red}'));
		settle();
		settle(1000);
		expect(onPicture).not.toHaveBeenCalled();
		unmount();
	});
});
