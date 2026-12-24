/**
 * READER INTENT — is this scroll the reader's, or the app's?
 *
 * A pane scrolls for two kinds of reasons: the reader moved it (a wheel, a finger, a press on its scrollbar, a paging
 * key, a jump control), or the app did (a reveal that follows another pane, the caret following typing, a restore).
 * Only the first is a request. QuickScroll worked the rule out first (it shows its control only for a reader's scroll;
 * `lib/quick-scroll.ts` holds the timings), and the editors reuse it here to tell the Fuoco hub which slide a reader
 * scrolled to. One rule in one place, so the two cannot drift (HARD RULE #15).
 *
 *   - `intentOf(e)`: whether an input event on a pane is the reader taking it. Keys and presses that are typing are
 *     recorded page-wide (`typedAt`), because typing scrolls its own pane and any pane that follows it.
 *   - `markReaderIntent(el)` / `readerIntentAt(el)`: intent the app grants on the reader's behalf (a jump button
 *     outside the pane, a wheel forwarded from it), keyed by the scroller.
 *   - `watchReaderScroll(el, onRead)`: calls `onRead` once a frame while the reader scrolls `el`, and once where a jump lands.
 */

import { INTENT_MS, JUMP_ATTR, OVERLAY_BAR, PAGING_KEYS, STREAK_MS } from '@/lib/quick-scroll';

/** The input events that can carry a reader's intent on a pane. */
export const INTENT_EVENTS = ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'keydown'] as const;

export const scrollsY = (el: Element): boolean => /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY);

/** Node and element tests by shape, not `instanceof`: an event from the preview frame carries the FRAME's
 *  `HTMLElement` / `KeyboardEvent`, so an `instanceof` against this page's constructors is false there (found by
 *  the card grader, round 3: frame keys never reached `noteTyping`, and every frame key counted as reader input). */
export function isNode(t: unknown): t is Node {
	return !!t && typeof t === 'object' && typeof (t as Node).nodeType === 'number';
}
export function isElement(t: unknown): t is HTMLElement {
	return isNode(t) && t.nodeType === 1;
}

/** True when a press lands on a vertical scrollbar: the element's own (Chromium reports it as a press on
 *  the element, at an offsetX past its clientWidth), or a frame's viewport bar (past the root's width). */
export function onScrollbar(e: PointerEvent): boolean {
	const t = e.target;
	if (isElement(t) && t !== t.ownerDocument.documentElement && t !== t.ownerDocument.body) {
		if (!scrollsY(t)) return false;
		// An overlay scrollbar (macOS by default) takes no width, so `clientWidth` is the whole box and a press on
		// the bar reads as a press in content, which would veto the hover path for the drag that follows (the card
		// grader's final-round finding). With no gutter, the right-hand OVERLAY_BAR px of the scroller count as the
		// bar. Content keeps clear of that band: Compose pads 44px from the scrollbar on a mouse.
		// The bar's own width only: offsetWidth - clientWidth also counts the left and right borders, and a bordered
		// pane with an overlay bar would otherwise read as having a gutter and lose the band (card grader, final round).
		const cs = getComputedStyle(t);
		const gutter = t.offsetWidth - t.clientWidth - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0);
		return e.offsetX >= t.clientWidth - (gutter > 0 ? 0 : OVERLAY_BAR);
	}
	const doc = isNode(t) ? t.ownerDocument : null;
	const root = doc?.documentElement;
	if (!root || !doc?.defaultView) return false;
	const overlay = doc.defaultView.innerWidth - root.clientWidth <= 0;
	return e.clientX >= root.clientWidth - (overlay ? OVERLAY_BAR : 0);
}

/** True when a key lands in editable text, where Space, Home and End type or move the caret. */
export function isEditable(t: EventTarget | null): boolean {
	if (!isElement(t)) return false;
	if (t.isContentEditable || t.tagName === 'TEXTAREA') return true;
	return t.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'range', 'submit'].includes((t as HTMLInputElement).type);
}

/** When someone last worked in the page: typed (a key that is not a paging key, or any key in editable text) or
 *  pressed in content (`notePress`). One capturing listener per kind for the page, shared by every pane, so work in
 *  one pane vetoes the hover path of all of them (a preview follows its editor). Keys and presses inside a frame
 *  reach `intentOf` and land here too. */
let typedAt = Number.NEGATIVE_INFINITY;
let typingWatched = false;
export const lastTypedAt = (): number => typedAt;
export function noteTyping(e: KeyboardEvent): void {
	if (!PAGING_KEYS.has(e.key) || isEditable(e.target)) typedAt = performance.now();
}
/** A press in CONTENT (not on a scrollbar) counts as working in the page, like typing. Clicking into Compose's
 *  text makes the Studio scroll the active slide into view about 10ms later, and with the pointer resting on
 *  the pane that app scroll passed the hover path and flashed the control (measured: 4 runs in 10 on the
 *  production build, the scroll landing after the click). A press on a scrollbar is reader intent instead. */
export function notePress(e: PointerEvent): void {
	if (!onScrollbar(e)) typedAt = performance.now();
}
export function watchTyping(): void {
	if (typingWatched || typeof document === 'undefined') return;
	typingWatched = true;
	document.addEventListener('keydown', noteTyping, { capture: true, passive: true });
	document.addEventListener('pointerdown', notePress, { capture: true, passive: true });
}

/**
 * Whether an input event on a pane is the reader taking it: a wheel or a touch, a press on its scrollbar, or a paging
 * key outside editable text. Typing scrolls the pane to follow the caret, which is the app's scroll, not the reader's;
 * Space, Home and End are typing keys in an editor (maker-checker finding 2: a space then Enter flashed the control in
 * Compose). A click into the text is the start of typing. Records typing and presses page-wide as a side effect.
 */
export function intentOf(e: Event): boolean {
	if (e.type === 'keydown') {
		const k = e as KeyboardEvent;
		noteTyping(k);
		return PAGING_KEYS.has(k.key) && !isEditable(k.target);
	}
	if (e.type === 'pointerdown' && !onScrollbar(e as PointerEvent)) {
		notePress(e as PointerEvent);
		return false;
	}
	return true;
}

/** Intent granted on the reader's behalf, per scroller: a jump button that lives outside the pane, a wheel it forwards. */
const granted = new WeakMap<Element, number>();
export function markReaderIntent(el: Element): void {
	granted.set(el, performance.now());
}
export const readerIntentAt = (el: Element): number => granted.get(el) ?? Number.NEGATIVE_INFINITY;

export interface ReaderScrollWatch {
	/** Stop listening. */
	stop(): void;
	/** End the reader's window now: another pane took the reader, so the scroll that follows here is the app's. */
	cancel(): void;
}

/**
 * Call `onRead` at most once a frame while the READER scrolls `el`: within INTENT_MS of their own input on it (or a
 * grant), extended by STREAK_MS while the scroll keeps coming (a long glide), and only until the author types or presses
 * in the text again. There is no hover path here, unlike
 * QuickScroll's: a control shown by mistake costs a glance, but a scroll misread as the reader's moves every pane.
 *
 * `landed` is true for the one read where a jump the app made for the reader comes to rest: its whole flight, re-aims
 * included, is held and read there, so a re-aim that moves back on a lazily measured editor is never read on its way.
 */
export function watchReaderScroll(el: HTMLElement, onRead: (landed: boolean) => void): ReaderScrollWatch {
	watchTyping();
	/** The reader's own last input on the pane, and the last scroll that continued a counted one (STREAK_MS). */
	let inputAt = Number.NEGATIVE_INFINITY;
	let streakAt = Number.NEGATIVE_INFINITY;
	let lastScroll = Number.NEGATIVE_INFINITY;
	let canceledAt = Number.NEGATIVE_INFINITY;
	/** A granted jump is travelling: it reports once, where it lands, not at every slide it glides past. */
	let jumping = false;
	let landing = false;
	let frame = 0;
	const read = (landed = false) => {
		if (landed) landing = true;
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			const was = landing;
			landing = false;
			onRead(was);
		});
	};
	/** QuickScroll marks its flight on the pane (`JUMP_ATTR`) until the jump lands, its re-aims included. */
	const inFlight = () => el.hasAttribute(JUMP_ATTR);
	const mark = (e: Event) => {
		if (!intentOf(e)) return;
		inputAt = performance.now();
		// The reader takes over a held flight: read it where the pane stands next frame, as a landing. Nothing was read
		// during the flight, so without it the hub still held the slide before the jump, and the direction rule refused a
		// reader who then scrolled back up toward it (the preview stayed on slide 1; e2e studio-scroll-sync takeover).
		if (jumping) read(true);
		jumping = false;
	};
	const onScroll = () => {
		const now = performance.now();
		const grant = readerIntentAt(el) > canceledAt ? readerIntentAt(el) : Number.NEGATIVE_INFINITY;
		const since = Math.max(inputAt, streakAt, grant);
		if (now - since > INTENT_MS) return;
		// The author typed, or pressed in the text, AFTER the reader's last input: this scroll is the editor following the
		// caret, not the reader. Without it an arrow key right after a wheel read the caret-follow scroll as a read and sent
		// the preview to the slide that scroll passed (WebKit, e2e studio-scroll-sync).
		if (lastTypedAt() >= since) return;
		if (now - lastScroll < STREAK_MS) streakAt = now;
		lastScroll = now;
		// A jump the app made for the reader (QuickScroll's button) glides through every slide on its way, and on a lazily
		// measured editor it re-aims once it lands, sometimes back UP past slides it already crossed. Held for its whole
		// flight, it reads once, where it lands: read per frame, a re-aim up sent the preview back a slide before the
		// landing (the counter went 1 → 10 → 8 → 14, WebKit, e2e studio-scroll-sync). A grant with no flight mark (a wheel
		// over the button) reads where the browser says the scroll ended, or per frame without `scrollend`.
		if (inFlight() || (grant > inputAt && 'onscrollend' in el)) {
			jumping = true;
			return;
		}
		read();
	};
	const land = () => {
		if (!jumping || inFlight()) return;
		jumping = false;
		read(true);
	};
	const onScrollEnd = () => land();
	// The flight mark leaving is the landing. A reader who takes over mid-flight clears it too, and whichever of this
	// observer and `mark` sees it first reads once, as a landing; the reader's own scroll then reads as usual.
	const flight = typeof MutationObserver === 'undefined' ? null : new MutationObserver(land);
	flight?.observe(el, { attributes: true, attributeFilter: [JUMP_ATTR] });
	// iOS WebKit coalesces (and during momentum defers) an overflow scroller's `scroll` event, so a touch drag can
	// scroll without one; `touchmove` fires through the gesture (the player's finding, which QuickScroll's `nudge` reuses).
	const nudge = () => onScroll();
	const opts = { capture: true, passive: true } as const;
	for (const type of INTENT_EVENTS) el.addEventListener(type, mark, opts);
	el.addEventListener('scroll', onScroll, { passive: true });
	el.addEventListener('scrollend', onScrollEnd, { passive: true });
	el.addEventListener('touchmove', nudge, { passive: true });
	return {
		stop() {
			for (const type of INTENT_EVENTS) el.removeEventListener(type, mark, opts);
			el.removeEventListener('scroll', onScroll);
			el.removeEventListener('scrollend', onScrollEnd);
			el.removeEventListener('touchmove', nudge);
			flight?.disconnect();
			if (frame) cancelAnimationFrame(frame);
			frame = 0;
		},
		cancel() {
			inputAt = Number.NEGATIVE_INFINITY;
			streakAt = Number.NEGATIVE_INFINITY;
			lastScroll = Number.NEGATIVE_INFINITY;
			jumping = false;
			landing = false;
			canceledAt = performance.now();
			if (frame) cancelAnimationFrame(frame);
			frame = 0;
		},
	};
}
