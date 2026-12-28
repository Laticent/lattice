/** Opening Compose must not lay out the whole deck before the first paint (0.5 s at 40 slides and 1.4 s at 120 on a phone at 4x CPU).
 *
 *  While the pane is hidden the host carries `data-defer`, and every slide is `content-visibility: auto` (ComposeStyles): the first
 *  frame lays out only the slides on screen. The rest follow in short steps, a frame between each, nearest first, and the attribute then comes off, so a
 *  settled editor is laid out exactly as if this were not here. Every slide is in the page throughout, so find, select-all, undo,
 *  spell check and a screen reader see the whole deck.
 *
 *  A slide whose real height differs from its reserved one would push the text the author is reading. Each step puts it back in
 *  the same task (`hold`), before the frame is drawn, in every engine: WebKit has no scroll anchoring of its own. */
export const DEFER = 'data-defer';
export const LAID = 'data-laid';
/** A step aims at this many ms, so a tap or a key between two steps is answered at once. */
const STEP_MS = 12;

/** After the next frame is drawn. Not `requestIdleCallback`: a blinking caret leaves it waiting for its timeout, step after step. */
const afterFrame = (fn: () => void): (() => void) => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const raf = requestAnimationFrame(() => {
		timer = setTimeout(fn, 0);
	});
	return () => {
		cancelAnimationFrame(raf);
		clearTimeout(timer);
	};
};

export interface DeferredLayout {
	/** The pane was hidden: its next opening lays out only what is on screen. */
	hide(): void;
	/** The pane is on screen: lay out the rest once this frame is drawn. */
	show(): void;
	/** Lay out every slide now: something is about to move to a place it measured. */
	settle(): void;
	stop(): void;
}

export function deferLayout(host: HTMLElement, slides: () => readonly Element[]): DeferredLayout {
	let cancel = () => {};
	/** Where the slide being read stands (`end`: the reader is at the end of the deck), taken when the pane opens and after each scroll. */
	let held: { el: Element; top: number; scroll: number; end: boolean } | null = null;
	/** The first slide that reaches into the pane: what the reader is looking at. */
	const atTop = (all: readonly Element[], top: number) => {
		let lo = 0;
		let hi = all.length - 1;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (all[mid].getBoundingClientRect().bottom > top) hi = mid;
			else lo = mid + 1;
		}
		return lo;
	};
	/** The furthest the pane could scroll at the last look: a scroll that far went to the end, whatever the heights say now. */
	let max = Number.POSITIVE_INFINITY;
	const take = () => {
		const all = slides();
		if (!all.length || !host.clientHeight) return;
		const top = host.getBoundingClientRect().top;
		// The slide being read is the first that STARTS in the pane; the one before it may still show its last few pixels, and it
		// would push the reader's slide down as it takes its real height. With none starting there, one tall slide fills the pane.
		const at = atTop(all, top);
		const next = all[at].getBoundingClientRect().top < top ? all[at + 1] : undefined;
		const el = next && next.getBoundingClientRect().top < top + host.clientHeight / 2 ? next : all[at];
		held = { el, top: el.getBoundingClientRect().top - top, scroll: host.scrollTop, end: host.scrollTop > 0 && host.scrollTop >= Math.min(max, host.scrollHeight - host.clientHeight) - 2 };
		max = host.scrollHeight - host.clientHeight;
	};
	/** Put the held slide back where it stood. */
	const hold = () => {
		if (!held?.el.isConnected) return;
		// Something scrolled the pane (find, a jump, a wheel) and its event is still on the way: that is the new place.
		if (host.scrollTop !== held.scroll) return moved();
		const off = held.el.getBoundingClientRect().top - host.getBoundingClientRect().top - held.top;
		if (held.end) host.scrollTop = host.scrollHeight;
		else if (Math.abs(off) >= 0.5) host.scrollTop += off;
		held.scroll = host.scrollTop;
		max = host.scrollHeight - host.clientHeight;
	};
	// The browser lays a slide out by itself as it nears the screen. This runs after that layout and before the frame is drawn.
	const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(hold);
	const scrolled = () => {
		if (host.scrollTop !== held?.scroll) moved();
	};
	/** The pane was scrolled before the rest was laid out: finish now, so the place it was sent to is the real one. */
	function moved(): void {
		take();
		done();
	}
	const done = () => {
		cancel();
		cancel = () => {};
		if (!host.hasAttribute(DEFER)) return;
		host.removeAttribute(DEFER);
		hold();
		sizes?.disconnect();
		host.removeEventListener('scroll', scrolled);
		held = null;
	};
	let shown = false;
	let batch = 4;
	const step = () => {
		const all = slides();
		if (!all.length) return;
		if (!held?.el.isConnected) take();
		const at = held ? Math.max(0, all.indexOf(held.el)) : 0;
		const t0 = performance.now();
		let below = at;
		let above = at - 1;
		for (let n = 0; n < batch; n++) {
			while (below < all.length && all[below].hasAttribute(LAID)) below++;
			while (above >= 0 && all[above].hasAttribute(LAID)) above--;
			if (below >= all.length && above < 0) return done();
			const down = above < 0 || (below < all.length && below - at <= at - above);
			all[down ? below : above].setAttribute(LAID, '');
		}
		hold(); // one layout for the whole batch
		const took = performance.now() - t0;
		if (took < STEP_MS / 2) batch *= 2;
		else if (took > STEP_MS && batch > 1) batch >>= 1;
		cancel = afterFrame(step);
	};
	// Paper has no idle time to wait for.
	window.addEventListener('beforeprint', done);
	host.setAttribute(DEFER, '');
	return {
		hide() {
			shown = false;
			cancel();
			sizes?.disconnect();
			host.removeEventListener('scroll', scrolled);
			held = null;
			for (const s of slides()) s.removeAttribute(LAID);
			host.setAttribute(DEFER, '');
		},
		show() {
			if (!host.hasAttribute(DEFER)) return;
			shown = true;
			cancel();
			max = Number.POSITIVE_INFINITY;
			take();
			for (const s of slides()) sizes?.observe(s);
			host.addEventListener('scroll', scrolled, { passive: true });
			// After the frame that shows the pane, never inside it.
			cancel = afterFrame(step);
		},
		settle() {
			if (shown) done();
		},
		stop() {
			window.removeEventListener('beforeprint', done);
			done();
		},
	};
}
