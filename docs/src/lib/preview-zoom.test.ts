import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attachPreviewZoom, type PreviewZoomHandle } from './preview-zoom';

// The DOM half of pinch/wheel/middle-button zoom. These are GUARDS, not
// verification: jsdom has no compositor and no real touchscreen, so "the slide
// visibly zooms under a finger" is proven by the @parity e2e suite on a real
// browser (HARD RULE #23). What is worth pinning here is the DISPATCH logic —
// which gesture reaches which rule — because that is where the defect lived: a
// pinch and a swipe are the same two DOM events apart, and the old code could not
// tell them apart at all.

const VIEW = { width: 1000, height: 600, left: 0, top: 0 };

// jsdom ships no ResizeObserver. The controller uses one to re-clamp the pan when
// the viewport changes size, so the stub collects callbacks for the test to fire.
const resizeObserverCallbacks: Array<() => void> = [];
class StubResizeObserver {
	constructor(cb: () => void) { resizeObserverCallbacks.push(cb); }
	observe() {}
	disconnect() {}
	unobserve() {}
}
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = StubResizeObserver;

function harness(opts: Partial<Parameters<typeof attachPreviewZoom>[1]> = {}) {
	const surface = document.createElement('div');
	const box = document.createElement('div');
	const target = document.createElement('div');
	box.appendChild(target);
	surface.appendChild(box);
	document.body.appendChild(surface);
	onSurface = target;
	// jsdom lays nothing out, so the viewport box is stubbed — the kernel needs a size
	// to bound panning against, and 0×0 would make every clamp trivially true. The
	// controller reads the CONTENT box (clientWidth/clientLeft), not the border-box
	// rect, so both have to be present here or the tests would exercise a shape the
	// browser never sees.
	box.getBoundingClientRect = () => ({ ...VIEW, right: 1000, bottom: 600, x: 0, y: 0, toJSON: () => '' });
	for (const [prop, value] of [['clientWidth', 1000], ['clientHeight', 600], ['clientLeft', 0], ['clientTop', 0]] as const) {
		Object.defineProperty(box, prop, { value, configurable: true });
	}
	const onNav = vi.fn();
	const onZoom = vi.fn();
	const handle: PreviewZoomHandle = attachPreviewZoom(surface, {
		viewport: () => box,
		target: () => target,
		onNav,
		onZoom,
		...opts,
	});
	return { surface, box, target, onNav, onZoom, handle };
}

/** Where a contact lands unless a test says otherwise: inside the harness's surface. */
let onSurface: Node = document.body;
type Contact = { clientX: number; clientY: number; target: Node };
const at = (x: number, y: number, target: Node = onSurface): Contact => ({ clientX: x, clientY: y, target });

/**
 * A touch event carrying all THREE lists, as a real one always does: `touches`
 * (every contact on the document), `targetTouches` (those whose target is this
 * event's own target ELEMENT) and `changedTouches` (those that just moved or
 * lifted). Every contact carries its `target`, because which fingers belong to the
 * surface is decided by where each one landed. In these cases every contact is on
 * the surface; the cases where the lists DIVERGE are built with `raw`, because that
 * divergence is where the defects lived.
 */
function touch(type: string, points: Array<[number, number]>) {
	const list = points.map(([x, y]) => at(x, y));
	const still = type === 'touchend' ? [] : list;
	return raw(type, { touches: still, targetTouches: still, changed: list });
}
function raw(type: string, l: { touches: Contact[]; targetTouches: Contact[]; changed: Contact[] }) {
	const ev = new Event(type, { bubbles: true, cancelable: true });
	Object.defineProperty(ev, 'touches', { value: l.touches, configurable: true });
	Object.defineProperty(ev, 'targetTouches', { value: l.targetTouches, configurable: true });
	Object.defineProperty(ev, 'changedTouches', { value: l.changed, configurable: true });
	return ev;
}
/** A clean one-finger swipe to the left: 200px, well past the 45px threshold. */
function cleanSwipe(el: EventTarget) {
	el.dispatchEvent(touch('touchstart', [[700, 300]]));
	el.dispatchEvent(touch('touchend', [[500, 305]]));
}
function wheel(init: WheelEventInit) {
	return new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
}
/**
 * `buttons` is the live bitmask of what is HELD (bit 2 = middle) and is what the
 * controller reads to know a drag is still authorized — a real browser sends
 * `buttons: 4` on every mousemove during a middle drag, and 0 once released. It
 * defaults to 4 here so a drag models a real one; pass 0 for the release.
 */
function mouse(type: string, x: number, y: number, button = 1, buttons = 4) {
	return new MouseEvent(type, { bubbles: true, cancelable: true, button, buttons, clientX: x, clientY: y });
}

describe('attachPreviewZoom — which gesture reaches which rule', () => {
	beforeEach(() => { document.body.innerHTML = ''; });

	it('a one-finger swipe still turns the deck', () => {
		const { surface, onNav } = harness();
		cleanSwipe(surface);
		expect(onNav).toHaveBeenCalledWith('next');
	});

	it('a two-finger pinch NEVER turns the deck — the defect', () => {
		// Each finger travels 100px horizontally, twice the 45px swipe threshold. This
		// is the exact gesture that navigated on the real Studio before the fix.
		const { surface, onNav, target } = harness();
		surface.dispatchEvent(touch('touchstart', [[450, 300], [550, 300]]));
		surface.dispatchEvent(touch('touchmove', [[350, 300], [650, 300]]));
		surface.dispatchEvent(touch('touchend', [[350, 300], [650, 300]]));
		expect(onNav).not.toHaveBeenCalled();
		expect(target.style.transform).toContain('scale(3)');
	});

	it('a second finger joining a swipe retroactively cancels it', () => {
		const { surface, onNav } = harness();
		surface.dispatchEvent(touch('touchstart', [[700, 300]]));
		surface.dispatchEvent(touch('touchmove', [[600, 300]]));
		surface.dispatchEvent(touch('touchstart', [[600, 300], [700, 300]]));
		surface.dispatchEvent(touch('touchend', [[500, 300], [800, 300]]));
		expect(onNav).not.toHaveBeenCalled();
	});

	it('ctrl+wheel zooms and consumes the event; a plain wheel still navigates', () => {
		const { surface, onNav, target } = harness();
		const zoomEv = wheel({ deltaY: -240, ctrlKey: true, clientX: 500, clientY: 300 });
		surface.dispatchEvent(zoomEv);
		expect(onNav).not.toHaveBeenCalled();
		expect(target.style.transform).toContain('scale(');
		// preventDefault is the whole reason these listeners are native and non-passive:
		// without it the BROWSER zooms the page instead.
		expect(zoomEv.defaultPrevented).toBe(true);

		const navEv = wheel({ deltaY: 240, clientX: 500, clientY: 300 });
		surface.dispatchEvent(navEv);
		expect(onNav).toHaveBeenCalledWith('next');
	});

	it('⌘+wheel zooms too — the same gesture on a Mac', () => {
		const { surface, onNav } = harness();
		surface.dispatchEvent(wheel({ deltaY: -240, metaKey: true, clientX: 500, clientY: 300 }));
		expect(onNav).not.toHaveBeenCalled();
	});

	it('a middle-button DRAG zooms; a middle CLICK returns to fit', () => {
		const { surface, target, handle } = harness();
		surface.dispatchEvent(mouse('mousedown', 500, 400));
		window.dispatchEvent(mouse('mousemove', 500, 300)); // dragged up → zoom in
		window.dispatchEvent(mouse('mouseup', 500, 300));
		expect(handle.scale()).toBeGreaterThan(1);
		expect(target.style.transform).toContain('scale(');
		// A press that does not travel is a click: back to fit.
		surface.dispatchEvent(mouse('mousedown', 500, 300));
		window.dispatchEvent(mouse('mouseup', 500, 300));
		expect(handle.scale()).toBe(1);
		expect(target.style.transform).toBe('');
	});

	it('leaves the LEFT button alone — it belongs to clicks and selection', () => {
		const { surface, handle } = harness();
		surface.dispatchEvent(mouse('mousedown', 500, 400, 0));
		window.dispatchEvent(mouse('mousemove', 500, 200, 0));
		expect(handle.scale()).toBe(1);
	});

	it('with `dragPans`, a left drag moves a zoomed slide, and only a zoomed one', () => {
		const { surface, target, handle } = harness({ dragPans: true });
		const drag = (type: string, x: number, y: number, buttons = 1) => mouse(type, x, y, 0, buttons);
		surface.dispatchEvent(drag('mousedown', 500, 300));
		window.dispatchEvent(drag('mousemove', 400, 250));
		window.dispatchEvent(drag('mouseup', 400, 250, 0));
		expect(target.style.transform, 'at fit').toBe('');

		handle.stepBy(1);
		handle.stepBy(1);
		handle.stepBy(1);
		const at = () => target.style.transform.match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\)/)?.slice(1).map(Number) as number[];
		const [x, y] = at();
		surface.dispatchEvent(drag('mousedown', 500, 300));
		window.dispatchEvent(drag('mousemove', 480, 290));
		expect(at()[0]).toBeCloseTo(x - 20);
		expect(at()[1]).toBeCloseTo(y - 10);
		// A long drag stops at the slide's edge.
		window.dispatchEvent(drag('mousemove', 5000, 5000));
		expect(at()).toEqual([0, 0]);
		// The button came up where this window could not hear it: bare movement must not drag.
		window.dispatchEvent(drag('mousemove', 100, 100, 0));
		window.dispatchEvent(drag('mousemove', 50, 50));
		expect(at()).toEqual([0, 0]);
	});

	it('with `dragPans`, a reset ends a drag still held, so the next zoom does not jump', () => {
		const { surface, target, handle } = harness({ dragPans: true });
		handle.stepBy(1);
		surface.dispatchEvent(mouse('mousedown', 500, 300, 0, 1));
		handle.reset();
		window.dispatchEvent(mouse('mousemove', 300, 200, 0, 1));
		handle.stepBy(1);
		const before = target.style.transform;
		window.dispatchEvent(mouse('mousemove', 290, 195, 0, 1));
		expect(target.style.transform).toBe(before);
	});

	it('without `dragPans`, a left drag leaves a zoomed slide where it is', () => {
		const { surface, target, handle } = harness();
		handle.stepBy(1);
		const before = target.style.transform;
		surface.dispatchEvent(mouse('mousedown', 500, 300, 0, 1));
		window.dispatchEvent(mouse('mousemove', 400, 250, 0, 1));
		expect(target.style.transform).toBe(before);
	});

	it('`panBy` moves a zoomed slide to its edge and no further, and does nothing at fit', () => {
		const { target, handle } = harness();
		handle.panBy(-80, 0);
		expect(target.style.transform).toBe('');
		handle.stepBy(1);
		handle.panBy(9999, 9999);
		expect(target.style.transform).toContain('translate(0px, 0px)');
	});

	it('claims the touch stream so the browser cannot zoom the page under it', () => {
		const { surface } = harness();
		expect(surface.style.touchAction).toBe('none');
		const start = touch('touchstart', [[450, 300], [550, 300]]);
		surface.dispatchEvent(start);
		expect(start.defaultPrevented).toBe(true);
		const move = touch('touchmove', [[350, 300], [650, 300]]);
		surface.dispatchEvent(move);
		expect(move.defaultPrevented).toBe(true);
	});

	it('reports the scale for chrome, and reset returns to fit', () => {
		const { surface, onZoom, handle } = harness();
		surface.dispatchEvent(wheel({ deltaY: -400, ctrlKey: true, clientX: 500, clientY: 300 }));
		expect(onZoom).toHaveBeenCalled();
		expect(handle.scale()).toBeGreaterThan(1);
		handle.reset();
		expect(handle.scale()).toBe(1);
	});

	it('stands down entirely while `inert` — an open overlay owns the input', () => {
		const { surface, onNav, handle } = harness({ inert: () => true });
		surface.dispatchEvent(touch('touchstart', [[700, 300]]));
		surface.dispatchEvent(touch('touchend', [[500, 300]]));
		surface.dispatchEvent(wheel({ deltaY: -240, ctrlKey: true, clientX: 500, clientY: 300 }));
		expect(onNav).not.toHaveBeenCalled();
		expect(handle.scale()).toBe(1);
	});

	it('`inert` flipping MID-gesture does not strand the pinch flag', () => {
		// `up()` is the only thing that clears "this gesture was a pinch". If an overlay
		// opened between the pinch and the lift and we skipped it, every later swipe on
		// this surface would be silently muted for the life of the page.
		let inert = false;
		const { surface, onNav } = harness({ inert: () => inert });
		surface.dispatchEvent(touch('touchstart', [[450, 300], [550, 300]]));
		surface.dispatchEvent(touch('touchmove', [[350, 300], [650, 300]]));
		inert = true;
		surface.dispatchEvent(touch('touchend', [[350, 300], [650, 300]]));
		inert = false;
		// A clean one-finger swipe afterwards still navigates.
		cleanSwipe(surface);
		expect(onNav).toHaveBeenCalledWith('next');
	});

	it('reports input before it knows what the input MEANS', () => {
		// Present wakes its auto-hiding chrome from this. A pinch must wake the chrome
		// without also costing a slide, which is why it is separate from onNav.
		const onInput = vi.fn();
		const { surface, onNav } = harness({ onInput });
		surface.dispatchEvent(touch('touchstart', [[450, 300], [550, 300]]));
		expect(onInput).toHaveBeenCalled();
		expect(onNav).not.toHaveBeenCalled();
	});

	// ── Regressions found by the adversarial trio (HARD RULE #25) ──────────────
	// Each of these FAILED before its fix. They are the reason the trio ran.

	it('counts only the fingers on THIS surface, not on the page', () => {
		// A thumb parked on another pane while the index finger swipes the preview —
		// how a tablet is actually held. `e.touches` is every contact on the DOCUMENT,
		// so reading it turned that swipe into a phantom pinch: nav died and the slide
		// zoomed instead.
		const { surface, onNav, handle } = harness();
		const pane = document.body.appendChild(document.createElement('div'));
		const swipe = (type: string, x: number) => {
			const here = [at(x, 300)];
			const elsewhere = at(40, 700, pane); // a finger on another pane
			// `touches` carries BOTH contacts; only one of them landed on the surface.
			return raw(type, { touches: type === 'touchend' ? [elsewhere] : [...here, elsewhere], targetTouches: type === 'touchend' ? [] : here, changed: here });
		};
		surface.dispatchEvent(swipe('touchstart', 700));
		surface.dispatchEvent(swipe('touchmove', 600));
		surface.dispatchEvent(swipe('touchend', 500));
		expect(handle.scale()).toBe(1);
		expect(onNav).toHaveBeenCalledWith('next');
	});

	it('a pinch with one finger on a chart still zooms, and never turns the deck', () => {
		// A chart with detail pins a `pointer-events:auto` hit-surface over itself, inside
		// the surface. Each finger is then the target of its OWN events, so every event
		// carried one target touch: the pinch did nothing, and a horizontal one was
		// measured as a 300px swipe. Measured on the real Studio: touches=2,
		// targetTouches=1. The events below are the ones Chromium dispatched there.
		const { surface, box, target, onNav } = harness();
		const chart = box.appendChild(document.createElement('div'));
		const a = (x: number) => at(x, 300, chart);
		const b = (x: number) => at(x, 300, target);
		chart.dispatchEvent(raw('touchstart', { touches: [a(550)], targetTouches: [a(550)], changed: [a(550)] }));
		target.dispatchEvent(raw('touchstart', { touches: [a(550), b(450)], targetTouches: [b(450)], changed: [b(450)] }));
		chart.dispatchEvent(raw('touchmove', { touches: [a(650), b(350)], targetTouches: [a(650)], changed: [a(650)] }));
		target.dispatchEvent(raw('touchmove', { touches: [a(650), b(350)], targetTouches: [b(350)], changed: [b(350)] }));
		chart.dispatchEvent(raw('touchend', { touches: [b(350)], targetTouches: [], changed: [a(650)] }));
		target.dispatchEvent(raw('touchend', { touches: [], targetTouches: [], changed: [b(350)] }));
		expect(onNav).not.toHaveBeenCalled();
		expect(target.style.transform).toContain('scale(');
		expect(surface.contains(chart)).toBe(true);
	});

	it('Present: a pinch half on the slide card zooms, and never turns the slide', () => {
		// Present's gesture layer sits UNDER the slide card, and a chart's hit-surface
		// rides the card, so the chart finger's events go to the card and never reached
		// the layer, which then measured the other finger as a swipe. The card is
		// `alsoOwns`: bound, and counted.
		const card = document.body.appendChild(document.createElement('div'));
		const { surface, target, onNav } = harness({ alsoOwns: card });
		const a = (x: number) => at(x, 300, card);
		const b = (x: number) => at(x, 300, target);
		card.dispatchEvent(raw('touchstart', { touches: [a(550)], targetTouches: [a(550)], changed: [a(550)] }));
		target.dispatchEvent(raw('touchstart', { touches: [a(550), b(450)], targetTouches: [b(450)], changed: [b(450)] }));
		for (const d of [40, 80, 100]) {
			card.dispatchEvent(raw('touchmove', { touches: [a(550 + d), b(450 - d)], targetTouches: [a(550 + d)], changed: [a(550 + d)] }));
			target.dispatchEvent(raw('touchmove', { touches: [a(550 + d), b(450 - d)], targetTouches: [b(450 - d)], changed: [b(450 - d)] }));
		}
		target.dispatchEvent(raw('touchend', { touches: [a(650)], targetTouches: [], changed: [b(350)] }));
		card.dispatchEvent(raw('touchend', { touches: [], targetTouches: [], changed: [a(650)] }));
		expect(onNav).not.toHaveBeenCalled();
		expect(target.style.transform).toContain('scale(');
		expect(surface.contains(card)).toBe(false);
	});

	it('Present: a swipe wholly on the slide card turns the slide; dispose lets the card go', () => {
		const card = document.body.appendChild(document.createElement('div'));
		const { onNav, handle } = harness({ alsoOwns: card });
		expect(card.style.touchAction).toBe('none');
		const swipe = () => {
			card.dispatchEvent(raw('touchstart', { touches: [at(700, 300, card)], targetTouches: [at(700, 300, card)], changed: [at(700, 300, card)] }));
			card.dispatchEvent(raw('touchend', { touches: [], targetTouches: [], changed: [at(500, 305, card)] }));
		};
		swipe();
		expect(onNav).toHaveBeenCalledWith('next');
		handle.dispose();
		expect(card.style.touchAction).toBe('');
		onNav.mockClear();
		swipe();
		expect(onNav).not.toHaveBeenCalled();
	});

	it('a lift the surface never hears does not mute the next swipe', () => {
		// A contact whose target is removed mid-gesture (the preview re-renders, a
		// chart's hit-surface is rebuilt) delivers its touchend to a DETACHED node, which
		// never bubbles to the surface, so the pinch flag is never cleared. The next press
		// with nothing else of ours down is a fresh gesture, and must swipe.
		const { surface, box, onNav } = harness();
		const chart = box.appendChild(document.createElement('div'));
		const a = (x: number) => at(x, 300, chart);
		surface.dispatchEvent(raw('touchstart', { touches: [a(450), a(550)], targetTouches: [a(450), a(550)], changed: [a(450), a(550)] }));
		surface.dispatchEvent(raw('touchmove', { touches: [a(400), a(600)], targetTouches: [a(400), a(600)], changed: [a(400), a(600)] }));
		chart.remove(); // …both fingers lift on the detached node, unheard.
		cleanSwipe(surface);
		expect(onNav).toHaveBeenCalledWith('next');
	});

	it('re-clamps the pan when the viewport shrinks — the blank-preview defect', () => {
		// The splitter drag, "Collapse editor" and a window resize all shrink this box.
		// Nothing re-bounded the pan, so a zoomed-and-panned slide sat entirely outside
		// the new box and the surface rendered BLANK.
		const { surface, box, target, handle } = harness();
		surface.dispatchEvent(wheel({ deltaY: -600, ctrlKey: true, clientX: 1000, clientY: 600 }));
		expect(handle.scale()).toBeGreaterThan(1);
		const before = target.style.transform;
		expect(before).toMatch(/translate\(-\d/);
		// Shrink the box and fire the observer the controller registered.
		Object.defineProperty(box, 'clientWidth', { value: 260, configurable: true });
		Object.defineProperty(box, 'clientHeight', { value: 150, configurable: true });
		for (const cb of resizeObserverCallbacks) cb();
		const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(target.style.transform);
		expect(m).not.toBeNull();
		if (!m) return;
		const [x, y, s] = [Number(m[1]), Number(m[2]), Number(m[3])];
		// The content must still cover the (new) viewport in both axes.
		expect(Math.abs(x)).toBeLessThanOrEqual(260 * (s - 1) + 0.001);
		expect(Math.abs(y)).toBeLessThanOrEqual(150 * (s - 1) + 0.001);
	});

	it('a fresh handle announces its scale, so stale chrome cannot survive a remount', () => {
		// React state outlives the handle wherever the surface remounts without the
		// component unmounting (Present returns null while closed; the shell holder is
		// a callback ref). A new controller that stayed silent left a badge claiming
		// "246%" over a slide at fit — and clicking it did nothing.
		const onZoom = vi.fn();
		harness({ onZoom });
		expect(onZoom).toHaveBeenCalledWith(1);
	});

	it('reset announces even when already at fit — so the stale badge can be dismissed', () => {
		const { onZoom, handle } = harness();
		onZoom.mockClear();
		handle.reset();
		expect(onZoom).toHaveBeenCalledWith(1);
	});

	it('a pinch held through a reset does not zoom again until every finger has lifted', () => {
		// A phone turned while two fingers are down: the turn resets to fit, and the next move used to zoom once more.
		const { surface, target, handle } = harness();
		surface.dispatchEvent(touch('touchstart', [[400, 300], [600, 300]]));
		surface.dispatchEvent(touch('touchmove', [[350, 300], [650, 300]]));
		expect(target.style.transform).toContain('scale(');
		handle.reset();
		const move = touch('touchmove', [[300, 300], [700, 300]]);
		surface.dispatchEvent(move);
		expect(target.style.transform).toBe('');
		expect(move.defaultPrevented).toBe(true);
		// A third finger joins: the two from before are still down.
		surface.dispatchEvent(raw('touchstart', { touches: [at(300, 300), at(700, 300), at(500, 500)], targetTouches: [at(300, 300), at(700, 300), at(500, 500)], changed: [at(500, 500)] }));
		surface.dispatchEvent(touch('touchmove', [[200, 300], [800, 300], [500, 500]]));
		expect(target.style.transform).toBe('');
		surface.dispatchEvent(touch('touchend', [[200, 300], [800, 300], [500, 500]]));
		// Two fresh fingers in one event zoom at once.
		surface.dispatchEvent(touch('touchstart', [[400, 300], [600, 300]]));
		surface.dispatchEvent(touch('touchmove', [[350, 300], [650, 300]]));
		expect(target.style.transform).toContain('scale(1.5)');
	});

	it('after a reset with no finger down, two fingers that land in two events still pinch', () => {
		// One on a chart and one beside it: each event names only its own finger as changed, and both are down already.
		const { surface, target, handle } = harness();
		cleanSwipe(surface);
		handle.reset(); // the slide changed
		for (const x of [400, 600]) surface.dispatchEvent(raw('touchstart', { touches: [at(400, 300), at(600, 300)], targetTouches: [at(x, 300)], changed: [at(x, 300)] }));
		surface.dispatchEvent(touch('touchmove', [[350, 300], [650, 300]]));
		expect(target.style.transform).toContain('scale(1.5)');
	});

	it('a PARTIAL touchcancel re-anchors instead of lurching by the midpoint', () => {
		const { surface, target } = harness();
		surface.dispatchEvent(touch('touchstart', [[300, 300], [700, 300]]));
		surface.dispatchEvent(touch('touchmove', [[200, 300], [800, 300]]));
		const zoomedAt = target.style.transform;
		// One contact is canceled (palm rejection / a system edge gesture); one survives.
		surface.dispatchEvent(raw('touchcancel', { touches: [at(200, 300)], targetTouches: [at(200, 300)], changed: [at(800, 300)] }));
		// The survivor moves 5px. Without the re-anchor this jumped ~200px.
		surface.dispatchEvent(touch('touchmove', [[205, 300]]));
		const m = /translate\((-?[\d.]+)px/.exec(target.style.transform);
		const before = /translate\((-?[\d.]+)px/.exec(zoomedAt);
		expect(m).not.toBeNull();
		expect(before).not.toBeNull();
		if (!m || !before) return;
		expect(Math.abs(Number(m[1]) - Number(before[1]))).toBeLessThan(20);
	});

	it('a middle drag ends when the button is released, however the release arrives', () => {
		// The release that never delivers a mouseup here: focus stolen, the OS grabs the
		// pointer, a release outside the window. `buttons` going to 0 is the only signal,
		// and without reading it a stranded drag kept zooming on bare cursor motion.
		const { surface, handle } = harness();
		surface.dispatchEvent(mouse('mousedown', 500, 400));
		window.dispatchEvent(mouse('mousemove', 500, 300)); // still held (buttons: 4)
		const dragged = handle.scale();
		expect(dragged).toBeGreaterThan(1);
		window.dispatchEvent(mouse('mousemove', 500, 200, 1, 0)); // button no longer held
		const ended = handle.scale();
		window.dispatchEvent(mouse('mousemove', 500, 50, 1, 0));
		expect(handle.scale()).toBe(ended);
	});

	it('a release of a DIFFERENT button does not strand the middle drag', () => {
		const { surface, handle } = harness();
		const held = (type: string, x: number, y: number, button: number) =>
			new MouseEvent(type, { bubbles: true, cancelable: true, button, buttons: 4, clientX: x, clientY: y });
		surface.dispatchEvent(mouse('mousedown', 500, 400));
		window.dispatchEvent(held('mousemove', 500, 300, 1));
		const mid = handle.scale();
		expect(mid).toBeGreaterThan(1);
		window.dispatchEvent(held('mouseup', 500, 300, 2)); // right button released
		// The middle button is still down, so the drag continues.
		window.dispatchEvent(held('mousemove', 500, 200, 1));
		expect(handle.scale()).toBeGreaterThan(mid);
	});

	it('dispose unbinds everything and restores the surface', () => {
		const { surface, onNav, handle } = harness();
		handle.dispose();
		// jsdom reports an unset inline property as undefined where a browser reports
		// '', so assert the CLAIM is gone rather than its exact empty representation.
		expect(surface.style.touchAction).not.toBe('none');
		surface.dispatchEvent(touch('touchstart', [[700, 300]]));
		surface.dispatchEvent(touch('touchend', [[500, 300]]));
		surface.dispatchEvent(wheel({ deltaY: 240, clientX: 500, clientY: 300 }));
		expect(onNav).not.toHaveBeenCalled();
	});
});
