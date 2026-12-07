/**
 * The virtual filmstrip's mounted slides must stay ONE contiguous run.
 *
 * A window move mounts three slides either side of the view and unmounts only what is more than five
 * away, so a jump that leaves an old mounted slide inside the new keep range, with a slide that was
 * never mounted between it and the new run, used to leave a one-slide HOLE of placeholders: settle at
 * slide 5, land at 12: the old run's last slide is still inside the new keep range, and the slide
 * between it and the new run was never mounted. Nothing is wrong on screen, since the hole is four slides from the view, but
 * `contiguous` stays false, so every later scroll frame leaves the cached fast path and queries the
 * DOM until the hole fills. It was found in the audit (engineering/decisions/2026-10-16-preview-as-library-audit.md,
 * section 11b spike 2): 976 of 2,000 random walks with 20% jump frames hit one.
 */
import { describe, expect, it, vi } from 'vitest';
import { syncVirtual } from './deck-render.js';
import { placeholderOf, withIndex } from './virtual-window.js';

const N = 60;
const PITCH = 400;
const TOP = 20;
const sections = Array.from({ length: N }, (_, i) => `<section data-lattice-slide="${i + 1}" id="s${i}"><h1>Slide ${i}</h1></section>`);

function makeFrame(mounted: (i: number) => boolean) {
	const doc = document.implementation.createHTMLDocument('preview');
	doc.body.innerHTML = `<article class="lattice" data-lv="">${sections.map((s, i) => (mounted(i) ? withIndex(s, i) : placeholderOf(s))).join('')}</article>`;
	const win = {
		scrollY: 0,
		innerWidth: 800,
		innerHeight: 900,
		__latticeFit: vi.fn(),
		performance: { now: () => 0 },
		requestAnimationFrame: (fn: () => void) => {
			fn();
			return 1;
		},
		setTimeout: (fn: () => void) => {
			fn();
			return 1;
		},
		clearTimeout: () => {},
		addEventListener: vi.fn(),
	} as Record<string, unknown> & { scrollY: number };
	const lattice = doc.querySelector('.lattice') as HTMLElement;
	const reads = { geometry: 0 };
	const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
		reads.geometry++;
		const i = Array.prototype.indexOf.call(lattice.children, this);
		const top = TOP + i * PITCH - win.scrollY;
		return { top, bottom: top + 360, height: 360, left: 0, right: 640, width: 640, x: 0, y: top } as DOMRect;
	});
	return { frame: { contentDocument: doc, contentWindow: win } as unknown as HTMLIFrameElement, win, lattice, reads, restore: () => spy.mockRestore() };
}

/**
 * The indexes of the mounted slides, in order. It walks the siblings rather than indexing `lattice.children`: jsdom
 * answers every index read of a live HTMLCollection through a proxy, and the walk scanned 8,000 times, about a
 * quarter of the walk's time in that proxy alone (CPU profile, 2026-12-07).
 */
const mountedSet = (lattice: Element) => {
	const out: number[] = [];
	let i = 0;
	for (let el = lattice.firstElementChild; el; el = el.nextElementSibling, i++) if (el.tagName === 'SECTION') out.push(i);
	return out;
};
const holes = (m: number[]) => (m.length ? m[m.length - 1] - m[0] + 1 - m.length : 0);
const scrollTo = (win: { scrollY: number }, slide: number) => {
	win.scrollY = TOP + slide * PITCH;
};

describe('a window move leaves one contiguous run', () => {
	it('slides 0..7 mounted, land at 12: slide 7 stays only if mounted slides connect it to the new run', () => {
		// The state the random walk below reaches: the view sat at slide 4, so 0..7 are real.
		const { frame, win, lattice, restore } = makeFrame((i) => i <= 7);
		scrollTo(win, 12);
		syncVirtual(frame, { lastSections: sections });
		expect(holes(mountedSet(lattice)), JSON.stringify(mountedSet(lattice))).toBe(0);
		// Before the fix this was [7, 9..17]: slide 7 inside the keep range, slide 8 never mounted.
		expect(mountedSet(lattice)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
		restore();
	});

	// THE WALK, in two halves on their own seeds (flaky-tests note, F4). One 4,000-step walk timed out at its 20 s budget
	// under heavy load (4 Playwright workers and 6 CPU burners): 25.9-30.3 s on main, and still 14.1-20.0 s once its
	// harness was cut, because what remains is the window's own DOM work in jsdom, about ten times slower under that load.
	// Two walks of 2,000 steps keep the coverage, proven with the hole bug planted back (the `joined` growth in
	// applyWindow switched off): together they catch it on at least as many steps as the one long walk did (PR #3926).
	// Each walk is held to counted work, not to a clock:
	// - one scan of the mounted run a step, carried over as the next step's "before" (the old harness scanned twice and
	//   stringified once a step, about 40% of the walk);
	// - at most two slow-path geometry reads per window move, which holds deck-render.js `syncVirtual`'s cached fast
	//   path to every frame that leaves the run where it is;
	// - a floor on the moves, so a walk that stops moving the window fails instead of passing on nothing.
	const STEPS = 2000;
	// Each seed moves the window on 466-492 of its 2,000 steps, the jumps included.
	const MIN_MOVES = 450;
	function walk(seed: number) {
		const { frame, win, lattice, reads, restore } = makeFrame((i) => i < 3);
		let a = seed;
		const r = () => {
			a = (a + 0x6d2b79f5) >>> 0;
			let t = a;
			t = Math.imul(t ^ (t >>> 15), t | 1);
			t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
		let scans = 0;
		const scan = () => {
			scans++;
			return mountedSet(lattice);
		};
		let at = 0;
		let worst = 0;
		let moves = 0;
		const seen: string[] = [];
		let before = scan();
		for (let step = 0; step < STEPS; step++) {
			const prevAt = at;
			at = r() < 0.2 ? Math.floor(r() * (N - 2)) : Math.max(0, Math.min(N - 3, at + (r() < 0.5 ? -1 : 1)));
			scrollTo(win, at);
			syncVirtual(frame, { lastSections: sections });
			const m = scan();
			if (m.length !== before.length || m.some((v, k) => v !== before[k])) moves++;
			const h = holes(m);
			if (h > worst) {
				worst = h;
				seen.push(`step ${step}: from ${prevAt} (${JSON.stringify(before)}) to ${at}: ${JSON.stringify(m)}`);
			}
			before = m;
		}
		restore();
		expect(worst, seen.slice(0, 2).join('\n')).toBe(0);
		expect(moves, 'the walk moves the window').toBeGreaterThan(MIN_MOVES);
		expect(scans, 'the harness scans the mounted run once a step').toBeLessThanOrEqual(STEPS + 1);
		expect(reads.geometry, `${reads.geometry} slow-path geometry reads for ${moves} moves`).toBeLessThanOrEqual(2 * moves);
	}

	it('a seeded random walk with jumps never leaves a hole (walk 1)', () => walk(20260719));
	it('a seeded random walk with jumps never leaves a hole (walk 2)', () => walk(20261207));
});

