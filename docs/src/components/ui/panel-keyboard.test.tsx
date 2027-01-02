import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeViewport } from '@/test/fake-viewport';
import { MOBILE_HEIGHT, MOBILE_OFFSET, PINNED_FIELD_ROW, useKeyboardInset } from './panel';
import { touchWork, useTouchHold } from './touch-overlay';

/**
 * The `--kb` keyboard inset — the mechanism, not the layout.
 *
 * WHY a unit test when the tiers themselves are measured in Playwright: jsdom has no
 * layout, so asserting a sheet's height here would assert nothing. What jsdom CAN
 * hold is the part that silently breaks — that the variable is published while a
 * sheet is open, tracks the visual viewport, and is REMOVED on close. A stale `--kb`
 * left on <html> would shrink every subsequent sheet by a keyboard that is no longer
 * there, and nothing on screen would explain why.
 *
 * The real-device behavior this stands in for (does iOS Safari actually report the
 * keyboard through visualViewport, and does the sheet resize under a thumb) is owed
 * on a phone and tracked in #1216 — this is the wiring, not the verification.
 */

function Probe({ active }: { active: boolean }) {
	useKeyboardInset(active);
	return null;
}

const kb = () => document.documentElement.style.getPropertyValue('--kb');

afterEach(() => {
	document.documentElement.style.removeProperty('--kb');
	document.documentElement.style.removeProperty('--vvh');
	vi.unstubAllGlobals();
});

describe('useKeyboardInset', () => {
	it('reads the keyboard from the page\'s real height: iOS takes its own slide off innerHeight', () => {
		// The owner's iPhone (Firefox, 2026-12-22, #4421): a 651px page with a keyboard that leaves 349px. As iOS slid the
		// view down to a field, innerHeight fell by the slide, 651 to 597 to 469, while a fixed element kept its place.
		vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(651);
		const vv = fakeViewport(651);
		vi.stubGlobal('innerHeight', 651);
		const { unmount } = render(<Probe active />);
		for (const [slide, keyboard] of [[0, 302], [54, 248], [182, 120]]) {
			vi.stubGlobal('innerHeight', 651 - slide);
			vv.offsetTop = slide;
			vv.set(349);
			expect(kb(), `slid ${slide}px`).toBe(`${keyboard}px`);
		}
		unmount();
		vi.restoreAllMocks();
	});

	it('does not read a pinch zoom as a keyboard, and still reads a keyboard on a zoomed page', () => {
		vi.stubGlobal('innerHeight', 844);
		const vv = Object.assign(fakeViewport(844), { scale: 1 });
		const read = () => ['--kb', '--vvh', '--vv-top'].map((v) => document.documentElement.style.getPropertyValue(v));
		const { unmount } = render(<Probe active />);
		// Zoomed to 3x and panned: a third of the height, 200px down.
		Object.assign(vv, { scale: 3, offsetTop: 200 });
		vv.set(844 / 3);
		expect(read()).toEqual(['0px', '844px', '0px']);
		// The keyboard comes up over it: 336px of the page, 112 of the zoomed pixels.
		vv.set((844 - 336) / 3);
		expect(read()).toEqual(['336px', '508px', '0px']);
		unmount();
	});

	it('publishes the keyboard height while active and removes it on unmount', async () => {
		vi.stubGlobal('innerHeight', 844);
		const vv = fakeViewport(844);
		expect(kb()).toBe('');

		const { unmount } = render(<Probe active={true} />);
		await waitFor(() => expect(kb()).toBe('0px')); // open, no keyboard yet

		vv.set(508); // keyboard up: 844 - 508 = 336
		await waitFor(() => expect(kb()).toBe('336px'));

		vv.set(844); // dismissed
		await waitFor(() => expect(kb()).toBe('0px'));

		unmount();
		// Not "0px" — REMOVED. A leftover declaration would keep every later sheet
		// subtracting a keyboard that closed.
		expect(kb()).toBe('');
		expect(vv.listenerCount).toBe(0);
	});

	it('never reports a negative inset (rubber-banding must not GROW a sheet)', async () => {
		vi.stubGlobal('innerHeight', 844);
		const vv = fakeViewport(844);
		render(<Probe active={true} />);
		await waitFor(() => expect(kb()).toBe('0px'));

		// iOS overscroll can briefly report a visual viewport TALLER than innerHeight.
		vv.set(900);
		await waitFor(() => expect(kb()).toBe('0px'));
	});

	it('does nothing while inactive — no listener runs for the life of the page', () => {
		vi.stubGlobal('innerHeight', 844);
		const vv = fakeViewport(844);
		render(<Probe active={false} />);
		expect(kb()).toBe('');
		expect(vv.listenerCount).toBe(0);
	});
});

/**
 * THE PINNED ROW — the mechanism that replaced two cuts of a scroll-reveal hook.
 *
 * There is no arithmetic left to unit-test, which is the point: the row holds itself above
 * the keyboard with `position: sticky; bottom: 0` against its own scroll region, whose bottom
 * edge `--kb` has already lifted clear. jsdom has no layout, so what it CAN hold is that the
 * declaration is intact and correctly scoped — and that is worth holding, because every part
 * of it is load-bearing and one of them is a Tailwind trap this file has been bitten by
 * before: an interpolated arbitrary variant generates NO rule at all, so the class would ship
 * as dead text and the failure would be invisible everywhere but a real phone.
 *
 * The behavior itself is verified in a browser at 390px (the row pins to the scroll region's
 * bottom edge on focus and returns on blur) and is owed a pass on real iOS, where the
 * keyboard actually exists (HARD RULE #23).
 */
describe('PINNED_FIELD_ROW', () => {
	it('pins on focus, at the bottom, above the content it overlays', () => {
		expect(PINNED_FIELD_ROW).toContain('[&:has(input:focus,input[data-typing-held])]:fixed');
		// `bottom: var(--kb)` — the SAME declaration as `MOBILE_OFFSET`, so the row and the
		// sheet's own bottom edge are positioned by one variable and cannot disagree.
		expect(PINNED_FIELD_ROW).toContain(`[&:has(input:focus,input[data-typing-held])]:${MOBILE_OFFSET}`);
		// It overlays the rows it covers while pinned, so it needs a stacking order AND an
		// opaque background — without either it is unreadable text over text.
		expect(PINNED_FIELD_ROW).toContain('[&:has(input:focus,input[data-typing-held])]:z-50');
		expect(PINNED_FIELD_ROW).toContain('bg-[var(--bg)]');
	});

	it('is PHONE-only — every declaration carries the breakpoint', () => {
		// A pointer surface has no keyboard eating the viewport; a settings row that detached
		// itself on focus there would be motion with no purpose. 699px is the `useBreakpoint`
		// mobile cutoff, so the shell and this switch on one authority.
		const declarations = PINNED_FIELD_ROW.split(/\s+/).filter(Boolean);
		expect(declarations.length).toBeGreaterThan(4);
		for (const d of declarations) expect(d.startsWith('max-[699px]:'), `unscoped: ${d}`).toBe(true);
	});

	it('keys off a FOCUSED INPUT, not focus-within', () => {
		// `focus-within` would also fire for a dropdown or a switch in the same row, and a
		// settings row jumping to the bottom because you tapped a menu is worse than the
		// keyboard overlap it is there to fix.
		expect(PINNED_FIELD_ROW).not.toContain('focus-within');
		expect(PINNED_FIELD_ROW).toContain('input:focus');
	});

	it('is written as literal text, never interpolated', () => {
		// Tailwind's scanner reads SOURCE, not evaluated template literals: a class built by
		// interpolation type-checks, lints, ships — and generates no CSS whatsoever. This file
		// already documents that trap costing twelve drawers their height. Guard the shape by
		// asserting the arbitrary variants survive verbatim.
		expect(PINNED_FIELD_ROW).toMatch(/max-\[699px\]:\[&:has\(input:focus,input\[data-typing-held\]\)\]:fixed/);
		expect(PINNED_FIELD_ROW).not.toMatch(/\$\{|undefined|NaN/);
	});
});

// ── The refcount, which the hook's own note said a third caller would need ──────────
//
// The Playground's layout picker is that third caller. Before the count, whichever
// consumer unmounted FIRST removed `--kb`/`--vvh` outright, dropping any still-open
// surface back to the `100dvh` fallback with a keyboard still up.
describe('useKeyboardInset — refcounted across concurrent callers', () => {
	const vvh = () => document.documentElement.style.getPropertyValue('--vvh');

	it('a second caller unmounting leaves the first one still published', () => {
		const vv = fakeViewport(400);
		const a = render(<Probe active={true} />);
		const b = render(<Probe active={true} />);
		expect(vvh()).toBe('400px');
		b.unmount();
		expect(vvh(), 'the surviving caller lost its measurement when the other one closed').toBe('400px');
		a.unmount();
		expect(vvh()).toBe('');
		expect(vv.listenerCount).toBe(0);
	});

	it('the listener is installed once, not once per caller', () => {
		const vv = fakeViewport(400);
		const a = render(<Probe active={true} />);
		const one = vv.listenerCount;
		const b = render(<Probe active={true} />);
		expect(vv.listenerCount, 'each caller added its own resize/scroll pair').toBe(one);
		a.unmount();
		b.unmount();
		expect(vv.listenerCount).toBe(0);
	});

	it('a keyboard raised while two are open updates both, once', () => {
		const vv = fakeViewport(800);
		const a = render(<Probe active={true} />);
		const b = render(<Probe active={true} />);
		vv.set(460);
		expect(vvh()).toBe('460px');
		a.unmount();
		vv.set(800);
		expect(vvh(), 'the remaining caller stopped tracking when the other closed').toBe('800px');
		b.unmount();
	});
});

// ── The tap hold (followup 2547-p2) ──────────────────────────────────────────────────
//
// The layout it holds is measured in Playwright (e2e/phone-sheet-tap-after-typing.spec.ts);
// this pins the bookkeeping jsdom can see: which element is marked, and when it lets go.
describe('useTouchHold: taps — the typed-in field counts as focused until the tap lands', () => {
	function Sheet() {
		useTouchHold(true);
		return (
			<div role="dialog">
				<input aria-label="name" />
				<input aria-label="other" />
				<button type="button">Go</button>
			</div>
		);
	}
	const press = (el: Element, type: string) => el.dispatchEvent(new Event(type, { bubbles: true }));
	// Renders the sheet with `name` focused, once the hold is listening: its work loads on demand (ui/touch-overlay.ts).
	const typing = async () => {
		const view = render(<Sheet />);
		await touchWork();
		const name = view.getByLabelText('name');
		name.focus();
		return { ...view, name, button: view.getByRole('button') };
	};

	it('every focus rule reads the mark', () => {
		expect(MOBILE_HEIGHT).toContain('[data-typing-held]');
		expect(PINNED_FIELD_ROW).toContain('input[data-typing-held]');
	});

	it('marks the focused field on a press elsewhere in the sheet, and lets go after the click', async () => {
		const { button, name, unmount } = await typing();
		press(button, 'pointerdown');
		expect(name.hasAttribute('data-typing-held')).toBe(true);
		name.blur();
		press(button, 'pointerup');
		press(button, 'click');
		await waitFor(() => expect(name.hasAttribute('data-typing-held')).toBe(false));
		unmount();
	});

	it('lets go at once when the press becomes a scroll', async () => {
		const { button, name, unmount } = await typing();
		press(button, 'pointerdown');
		press(button, 'pointercancel');
		expect(name.hasAttribute('data-typing-held')).toBe(false);
		unmount();
	});

	it('leaves a press on another field alone, and marks nothing with no field focused', async () => {
		const { getByLabelText, button, name, unmount } = await typing();
		press(getByLabelText('other'), 'pointerdown');
		expect(name.hasAttribute('data-typing-held')).toBe(false);
		name.blur();
		press(button, 'pointerdown');
		expect(document.querySelector('[data-typing-held]')).toBeNull();
		unmount();
	});

	it('lets go on unmount, so a closed sheet leaves no mark behind', async () => {
		const { button, name, unmount } = await typing();
		press(button, 'pointerdown');
		unmount();
		expect(name.hasAttribute('data-typing-held')).toBe(false);
	});
});

describe('useTouchHold: the tapped field stays in view when the keyboard shortens the panel', () => {
	const inner = (el: Element, rect: () => DOMRect) => Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: rect });
	/** A panel body of `room` px over the keyboard, and a field of `height` px that stands `at` px down in it. jsdom has no layout. */
	function Panel({ tall, pinned, picture }: { tall?: boolean; pinned?: boolean; picture?: boolean }) {
		useTouchHold(true);
		return (
			<div role="dialog">
				<div data-testid="body" style={{ overflowY: 'auto' }}>
					{picture && <div data-testid="picture" className="sticky top-0" style={{ position: 'sticky', top: '0px' }} />}
					<div style={pinned ? { position: 'fixed' } : undefined}>{tall ? <textarea aria-label="field" /> : <input aria-label="field" />}</div>
				</div>
			</div>
		);
	}
	const shorten = async ({ room, height, at, start = 0, ...kind }: { room: number; height: number; at: number; start?: number; tall?: boolean; pinned?: boolean; picture?: boolean }) => {
		const vv = fakeViewport(700);
		const coarse = vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ matches: !q.includes('hover'), addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList);
		const view = render(<Panel {...kind} />);
		const body = view.getByTestId('body');
		const field = view.getByLabelText('field');
		let shown = 600;
		Object.defineProperty(body, 'scrollHeight', { value: 2000 });
		Object.defineProperty(body, 'clientHeight', { get: () => shown });
		inner(body, () => new DOMRect(0, 100, 300, shown));
		inner(field, () => new DOMRect(0, 100 + at - body.scrollTop, 300, height));
		const picture = view.queryByTestId('picture');
		if (picture) Object.defineProperty(picture, 'offsetHeight', { value: 50 });
		body.scrollTop = start;
		await touchWork();
		field.focus();
		await new Promise(requestAnimationFrame);
		shown = room;
		vv.set(330);
		await new Promise(requestAnimationFrame);
		await new Promise(requestAnimationFrame);
		const top = at - body.scrollTop;
		view.unmount();
		coarse.mockRestore();
		return { top, scrolled: body.scrollTop - start };
	};

	it('from below the new edge, it comes up to 12px above it', async () => {
		expect((await shorten({ room: 116, height: 80, at: 500 })).top).toBe(116 - 80 - 12);
	});

	it('from above the top edge, it comes down to 12px below it', async () => {
		expect((await shorten({ room: 116, height: 80, at: 480, start: 500 })).top).toBe(12);
	});

	it('under a picture pinned at the top edge, it comes down to 12px below the picture', async () => {
		expect((await shorten({ room: 200, height: 40, at: 480, start: 460, picture: true })).top).toBe(62);
	});

	it('a field that shows already does not move', async () => {
		expect((await shorten({ room: 200, height: 40, at: 60 })).scrolled).toBe(0);
	});

	it('a one-line field taller than the room is centered, so its text shows', async () => {
		expect((await shorten({ room: 24, height: 32, at: 500 })).top).toBe(-4);
	});

	it('a finger that scrolled the panel keeps it there through a small change, and a new keyboard finds the field again', async () => {
		const vv = fakeViewport(700);
		const coarse = vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ matches: !q.includes('hover'), addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList);
		const view = render(<Panel />);
		const body = view.getByTestId('body');
		const field = view.getByLabelText('field');
		Object.defineProperty(body, 'scrollHeight', { value: 2000 });
		Object.defineProperty(body, 'clientHeight', { value: 200 });
		inner(body, () => new DOMRect(0, 100, 300, 200));
		inner(field, () => new DOMRect(0, 600 - body.scrollTop, 300, 40));
		const at = async (height: number) => {
			vv.set(height);
			for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
			return body.scrollTop;
		};
		await touchWork();
		field.focus();
		const shown = await at(330);
		expect(shown).toBe(600 + 40 + 12 - 300);
		body.dispatchEvent(new Event('touchmove', { bubbles: true }));
		body.scrollTop = 900;
		expect(await at(322)).toBe(900);
		expect(await at(366)).toBe(900);
		field.dispatchEvent(new Event('input', { bubbles: true }));
		expect(await at(322)).toBe(600 - 100 - 12);
		body.dispatchEvent(new Event('touchmove', { bubbles: true }));
		body.scrollTop = 900;
		expect(await at(200)).toBe(600 - 100 - 12);
		// The keyboard goes, which moves nothing, and comes back as tall as it was.
		await at(330);
		body.dispatchEvent(new Event('touchmove', { bubbles: true }));
		body.scrollTop = 900;
		expect(await at(700)).toBe(900);
		expect(await at(330)).toBe(600 - 100 - 12);
		view.unmount();
		coarse.mockRestore();
	});

	it('a row above that grows brings the field back at once, unless a finger has scrolled the panel', async () => {
		const seen: { grow: () => void; rows: Set<Element> }[] = [];
		vi.stubGlobal('ResizeObserver', class {
			rows = new Set<Element>();
			grow: () => void;
			constructor(grow: () => void) { this.grow = grow; seen.push(this); }
			observe(row: Element) { this.rows.add(row); }
			unobserve() {}
			disconnect() { this.rows.clear(); }
		});
		fakeViewport(700);
		const coarse = vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ matches: !q.includes('hover'), addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList);
		const view = render(<Panel picture />);
		const body = view.getByTestId('body');
		const row = view.getByTestId('picture');
		const field = view.getByLabelText('field');
		let above = 0;
		Object.defineProperty(body, 'scrollHeight', { value: 2000 });
		Object.defineProperty(body, 'clientHeight', { value: 200 });
		inner(body, () => new DOMRect(0, 100, 300, 200));
		inner(field, () => new DOMRect(0, 150 + above - body.scrollTop, 300, 40));
		await touchWork();
		field.focus();
		await new Promise(requestAnimationFrame);
		expect(body.scrollTop).toBe(0);
		const grow = (px: number) => {
			above += px;
			for (const o of seen) if (o.rows.has(row)) o.grow();
			return body.scrollTop;
		};
		expect(grow(300)).toBe(150 + 300 + 40 + 12 - 300);
		body.dispatchEvent(new Event('touchmove', { bubbles: true }));
		body.scrollTop = 0;
		expect(grow(50)).toBe(0);
		field.dispatchEvent(new Event('input', { bubbles: true }));
		expect(grow(50)).toBe(150 + 400 + 40 + 12 - 300);
		view.unmount();
		expect(seen.every((o) => !o.rows.size)).toBe(true);
		coarse.mockRestore();
	});

	it('of a text taller than the room, the line with the caret comes up to 12px above the edge', async () => {
		// jsdom measures nothing: the caret's line is 500px down in the text, and the field shows all of it.
		Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [new DOMRect(0, 500, 1, 20)] });
		Object.defineProperty(HTMLTextAreaElement.prototype, 'clientHeight', { configurable: true, get: () => 900 });
		expect((await shorten({ room: 100, height: 900, at: 200, start: 300, tall: true })).top + 500).toBe(100 - 20 - 12);
		Reflect.deleteProperty(Range.prototype, 'getClientRects');
		Reflect.deleteProperty(HTMLTextAreaElement.prototype, 'clientHeight');
	});

	it('measuring a text area comes before the positions: Safari moves the panel during it', async () => {
		const append = vi.spyOn(document.body, 'append').mockImplementation((...nodes) => {
			Element.prototype.append.apply(document.body, nodes);
			const body = document.querySelector('[data-testid="body"]');
			if (body?.scrollTop) body.scrollTop -= 16;
		});
		expect((await shorten({ room: 116, height: 80, at: 500, start: 300, tall: true })).top).toBe(116 - 80 - 12);
		append.mockRestore();
	});

	it('a row pinned above the keyboard scrolls nothing', async () => {
		expect((await shorten({ room: 116, height: 40, at: 500, pinned: true })).scrolled).toBe(0);
	});
});
