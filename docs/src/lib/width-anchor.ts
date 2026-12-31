/**
 * WIDTH ANCHOR — a scroller keeps what you are looking at in its place when it changes width.
 *
 * A narrower pane re-wraps every line above the place you are reading, so the content above it grows, while the
 * scroller keeps its `scrollTop`: what you were reading moves down, often out of view. Browsers' own scroll anchoring
 * (`overflow-anchor`) does not hold it in a contenteditable editor. Measured in Compose: a 60-slide deck on slide 41
 * moved 8 → 2316px on a 200px divider drag, in Chromium, Gecko and WebKit (Firefox held one narrow-pane case on its
 * own). CodeMirror holds its own place; this is the same promise for any other scroller (engineering/jank.md).
 *
 * HOW. The anchor is an element and its offset from the scroller's top, taken while the width is steady: on a scroll,
 * on a height change, and when the caller says the place changed (`retake`). When the WIDTH changes, a ResizeObserver
 * callback, which runs after layout and before paint, moves `scrollTop` by however far the anchor moved, so no frame is
 * painted with the content thrown off. The anchor is kept through the whole change (a divider drag is many widths), so
 * a width the scroller could not reach (its top, its end) does not lose the place: the next width puts it back.
 *
 * WHICH ELEMENT is the caller's choice (`pick`), made each time the anchor is taken. `pickAnchor` is the usual rule.
 */

/** The anchor: an element and where its top sat, from the scroller's top (CSS px). */
export interface Anchor {
	el: Element;
	offset: number;
}

/**
 * The usual rule: hold the focused unit if any of it is on screen, else what is at the top of the pane.
 *
 * - `focused` (say, the slide the Studio is on) when it intersects the pane. Its top, if that is on screen. If it starts
 *   above the pane, the `caret` block when that is on screen, else the first of its child blocks still showing.
 * - Otherwise the first of `units` that reaches into the pane, held the same way.
 */
export function pickAnchor(scroller: Element, units: ArrayLike<Element>, focused: Element | null, caret: Element | null): Element | null {
	const box = scroller.getBoundingClientRect();
	const top = box.top + (scroller as HTMLElement).clientTop;
	const bottom = top + (scroller as HTMLElement).clientHeight;
	const shows = (r: DOMRect) => r.bottom > top && r.top < bottom;
	const hold = (unit: Element): Element => {
		const r = unit.getBoundingClientRect();
		if (r.top >= top - 0.5) return unit;
		if (caret && unit.contains(caret) && shows(caret.getBoundingClientRect())) return caret;
		for (const child of Array.from(unit.children)) {
			const c = child.getBoundingClientRect();
			if (c.height > 0 && c.bottom > top) return child;
		}
		return unit;
	};
	if (focused?.isConnected && shows(focused.getBoundingClientRect())) return hold(focused);
	for (let i = 0; i < units.length; i++) {
		const r = units[i].getBoundingClientRect();
		if (r.bottom > top) return r.top < bottom ? hold(units[i]) : null;
	}
	return null;
}

export interface WidthAnchor {
	/** Take the anchor again after the next layout (the place changed without a scroll: the caret moved to another slide). */
	retake(): void;
	/** The app just scrolled the pane itself (a reveal): take that place now. If a width change is already laid out and
	 *  not yet observed, the observer takes the place instead of holding the old one. A hidden pane (`display: none`) cannot
	 *  scroll, so `to` names the place, and it is held when the pane is shown. */
	moved(to?: Anchor): void;
	/** Stop observing. */
	stop(): void;
}

/**
 * Hold the anchor `pick` names across every width change of `scroller`. `content` is the element whose height changes
 * when the text does (an editor's document element); `pick` is called with the scroller when the anchor is taken.
 */
export function holdAcrossWidth(scroller: HTMLElement, content: () => Element | null, pick: () => Element | null): WidthAnchor {
	let anchor: Anchor | null = null;
	let width = scroller.clientWidth;
	/** The `scrollTop` this module wrote last: the scroll event it causes is not a new place. */
	let wrote = Number.NaN;
	/** The app moved the pane while a width change was pending, so the anchor is stale: the observer takes the new place. */
	let stale = false;
	/** The last hold could not reach the anchor (the pane's top or end): the next content resize at this width tries again.
	 *  A bottom padding that follows the deck's end (Compose's end room) grows a frame after the width changes. */
	let owed = false;
	let frame = 0;
	const offsetOf = (el: Element) => el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
	const take = () => {
		// Hidden: nothing is on screen to take, and what was there is what to show again.
		if (scroller.clientWidth === 0) return true;
		// A width change is laid out but its observer has not run yet (a scroll event or a frame callback between a divider's
		// pointer move and the observer): the anchor read now would be the thrown-off place. The observer holds the old one.
		if (scroller.clientWidth !== width) return false;
		const el = pick();
		anchor = el ? { el, offset: offsetOf(el) } : null;
		stale = false;
		owed = false;
		return true;
	};
	const hold = () => {
		if (!anchor?.el.isConnected) {
			take();
			return;
		}
		const drift = offsetOf(anchor.el) - anchor.offset;
		if (Math.abs(drift) >= 0.5) {
			scroller.scrollTop += drift;
			wrote = scroller.scrollTop;
		}
		owed = Math.abs(offsetOf(anchor.el) - anchor.offset) >= 0.5;
	};
	const ro = new ResizeObserver(() => {
		const w = scroller.clientWidth;
		if (w === width) {
			if (owed) hold();
			else take();
			return;
		}
		const was = width;
		width = w;
		// Hidden (`display: none`): browsers drop the scroll position, so the anchor is kept and held once the pane is shown.
		// A slide picked meanwhile has named its own place (`moved`).
		if (!w) return;
		// Shown for the first time: there is no place yet. And when the app moved the pane (a reveal) while this width change
		// was pending, the reveal is the place.
		if ((!was && !anchor) || stale) {
			take();
			return;
		}
		hold();
	});
	let watched: Element | null = null;
	const watchContent = () => {
		const next = content();
		if (next === watched) return;
		if (watched) ro.unobserve(watched);
		watched = next;
		// Its border box: a padding change (the end room) moves what the pane can reach without changing the text.
		if (watched) ro.observe(watched, { box: 'border-box' });
	};
	const onScroll = () => {
		if (Math.abs(scroller.scrollTop - wrote) < 1) return;
		wrote = Number.NaN;
		take();
	};
	ro.observe(scroller);
	watchContent();
	scroller.addEventListener('scroll', onScroll, { passive: true });
	take();
	return {
		retake() {
			if (frame) return;
			// After the change has laid out: a caret move can restyle the slide it leaves and the one it enters.
			frame = requestAnimationFrame(() => {
				frame = 0;
				watchContent();
				take();
			});
		},
		moved(to) {
			if (scroller.clientWidth === 0) {
				if (to) anchor = to;
				stale = false;
			} else if (!take()) stale = true;
		},
		stop() {
			if (frame) cancelAnimationFrame(frame);
			ro.disconnect();
			scroller.removeEventListener('scroll', onScroll);
		},
	};
}
