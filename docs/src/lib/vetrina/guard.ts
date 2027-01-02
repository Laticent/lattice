// Vetrina — the GUARD for `onStray: 'pause' | 'ignore'`: while the tour runs, the app does not hear the person.
//
// THE PROMISE. No press, key, paste or drop made during the tour reaches the app, so nobody's work is changed by a
// tap that was meant for the tour. And nobody is locked in: scrolling, zooming, Tab, and the browser's own
// shortcuts keep working, and Escape always ends the tour.
//
// HOW. Listeners in the capture phase on the window hear each event before the app. A held event is stopped
// there. Its browser default is canceled only where the default would DO something (focus, activate, type, drop):
// never on a pointer, touch or wheel event, because canceling those is what kills scrolling.
//
// A press is judged once, at `pointerdown`, and everything that follows from it (mouse events, the click) gets the
// same answer. It counts as a stray press only when it is RELEASED in place: a finger that scrolled or pinched was
// never a tap.
//
// Real input only. The tour itself drives the app with `click()` and dispatched events, which are untrusted.

/** Which events come from a person. A seam, because jsdom can only dispatch untrusted ones. */
export const inputSeam: { trusted: (e: Event) => boolean; reset: () => void } = {
	trusted: (e) => e.isTrusted,
	reset() {
		inputSeam.trusted = (e) => e.isTrusted;
	},
};

/** `match`: the press the tour asked for. `pass`: the app's to have. `hold`: kept, and it counts. `quiet`: kept, and
 *  it does not (the second half of a double tap). */
export type Verdict = 'match' | 'pass' | 'hold' | 'quiet';
export type StrayVia = 'pointer' | 'key' | 'click';

export interface GuardHost {
	/** Is this node the tour's own chrome? */
	own(node: EventTarget | null): boolean;
	/** What is this event? Asking changes nothing. */
	judge(e: Event): Verdict;
	/** The asked-for press has begun: it will either land or slip. Returns the turn it answers. */
	began(): unknown;
	/** The asked-for press reached the app and the app has handled it. Only the turn it was made in is done. */
	landed(e: Event, turn: unknown): void;
	/** The asked-for press was dragged away or taken over by a scroll: it never happened. */
	slipped(): void;
	stray(via: StrayVia): void;
	/** The focus went to a control of the app's. */
	focusLeft(to: HTMLElement): void;
	/** The person is moving the focus themselves. */
	tabbed(): void;
	escape(): void;
	/** True while code the tour calls is running: what it does to a field is not the person typing. */
	driving(): boolean;
}

/** How far a press may wander and still be a press. */
const SLOP_PX = 10;
/** How long after the release its click may still arrive (a touch's comes late on some engines). */
const CLICK_LATE_MS = 500;
/** When a press gets no click at all (the control left the page), how long until it counts as landed. */
const NO_CLICK_MS = 120;
const KEY_LANDS_MS = 250;

const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Fn', 'Dead']);
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);
/** With Ctrl or Cmd: zoom, reload, address bar, find, copy, tabs and windows. Never one that edits or saves. */
const BROWSER_KEYS = new Set(['+', '-', '=', '_', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'r', 'l', 'f', 'g', 'c', 'q', 'h', 'm', 't', 'n', 'w', 'Tab', ...SCROLL_KEYS]);

/** Set on the root element while input is held. A host whose own listener runs before the guard can check it. */
export const HOLDING_ATTR = 'data-vetrina-holding';
const SEALED_ATTR = 'data-vetrina-sealed';

const FIELD = 'input, textarea, [contenteditable]:not([contenteditable="false"])';
const WRITES = new Set(['beforeinput', 'compositionstart', 'paste']);

function refuseDrop(e: DragEvent): void {
	if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
}

interface Press {
	verdict: Verdict;
	/** The turn it answers, when it is a match. */
	turn?: unknown;
	own: boolean;
	event: Event;
	x: number;
	y: number;
	moved: boolean;
	multi: boolean;
	/** A press on a scrollbar: held from the app, left to the browser. */
	bar: boolean;
}

const elementOf = (t: EventTarget | null): Element | null => (t && (t as Node).nodeType === 1 ? (t as Element) : null);

/** Would an arrow key change a value here instead of scrolling? */
function arrowsChange(doc: Document): boolean {
	const a = doc.activeElement;
	return !!a?.matches?.('select, [role="slider"], [role="tab"], [role="radio"], input:is([type="number"], [type="range"], [type="radio"], [type="date"], [type="time"], [type="month"], [type="week"], [type="datetime-local"])');
}

/** Whose key is it while input is held: the browser's own (its default stands), one that would change a control here
 *  (`quiet`: canceled, and no stray press), or the app's. */
function keyUse(e: KeyboardEvent, doc: Document): 'browser' | 'quiet' | 'app' {
	if (MODIFIERS.has(e.key) || /^F\d+$/.test(e.key) || e.key === 'Tab') return 'browser';
	const command = (e.ctrlKey || e.metaKey) && !e.getModifierState?.('AltGraph');
	if (!command) return SCROLL_KEYS.has(e.key) ? (arrowsChange(doc) ? 'quiet' : 'browser') : 'app';
	return !e.altKey && BROWSER_KEYS.has(e.key.length === 1 ? e.key.toLowerCase() : e.key) ? 'browser' : 'app';
}

const isComposing = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229;

function onScrollbar(e: MouseEvent): boolean {
	const el = elementOf(e.target);
	if (!el?.clientWidth || (el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)) return false;
	const root = el === el.ownerDocument.documentElement;
	const r = el.getBoundingClientRect();
	const x = e.clientX - (root ? 0 : r.left + el.clientLeft);
	const y = e.clientY - (root ? 0 : r.top + el.clientTop);
	return x >= el.clientWidth || y >= el.clientHeight;
}

function blurField(doc: Document): void {
	const a = doc.activeElement as HTMLElement | null;
	if (a && (a.isContentEditable || a.matches?.('input, textarea, select'))) a.blur();
}

export function installGuard(doc: Document, host: GuardHost): { remove(): void } {
	const win = doc.defaultView ?? window;
	const life = new AbortController();
	const presses = new Map<number, Press>();
	let last: Press | null = null;
	let clickUntil = 0; // a click before this belongs to `last`
	let clickPasses = 0; // a passed click may cause another at once (a label clicks its field)
	// What a passed key may still cause: a click (until it is let go), and typing (until it has landed).
	let keyClicks: string | null = null;
	let keyEdits = false;
	const heldKeys = new Set<string>();
	let landing: { event: Event; turn: unknown; timer: number } | null = null;
	// Space clicks on its way up, so until then neither time nor another key may take its click away. Enter has
	// clicked before it is let go, and its release may never come (it opened a window of the system's).
	const dropKeyClick = () => {
		if (keyClicks !== ' ') keyClicks = null;
	};
	const forgetKeys = () => {
		keyClicks = null;
		keyEdits = false;
	};

	const swallow = (e: Event, cancel: boolean) => {
		e.stopImmediatePropagation();
		if (cancel && e.cancelable) e.preventDefault();
	};
	const land = () => {
		if (!landing) return;
		const { event, turn, timer } = landing;
		clearTimeout(timer);
		landing = null;
		keyEdits = false;
		dropKeyClick();
		host.landed(event, turn);
	};
	const landIn = (event: Event, turn: unknown, ms: number) => {
		if (landing) clearTimeout(landing.timer);
		landing = { event, turn, timer: setTimeout(land, ms) as unknown as number };
	};
	const slip = () => {
		if (landing) clearTimeout(landing.timer);
		landing = null;
		forgetKeys();
		host.slipped();
	};
	const passes = (v: Verdict) => v === 'match' || v === 'pass';

	const onPointerDown = (e: PointerEvent) => {
		const own = host.own(e.target);
		const bar = !own && onScrollbar(e);
		const asked: Verdict = own ? 'pass' : bar ? 'quiet' : host.judge(e);
		// The other button opens a menu, it does not press anything.
		const verdict = asked === 'match' && e.button > 0 ? 'hold' : asked;
		const p: Press = { verdict, own, event: e, x: e.clientX, y: e.clientY, moved: false, multi: presses.size > 0, bar };
		for (const other of presses.values()) other.multi = true;
		presses.set(e.pointerId, p);
		last = p;
		clickUntil = Number.POSITIVE_INFINITY;
		keyClicks = null;
		if (verdict === 'match') p.turn = host.began();
		if (!passes(verdict)) swallow(e, false);
	};
	const onPointer = (e: PointerEvent) => {
		if (!inputSeam.trusted(e)) return;
		if (e.type === 'pointerdown') return onPointerDown(e);
		const p = presses.get(e.pointerId);
		if (!p) return; // a bare hover
		if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP_PX) p.moved = true;
		if (!passes(p.verdict)) swallow(e, false);
		if (e.type === 'pointermove') return;
		presses.delete(e.pointerId);
		if (e.type === 'pointercancel') {
			clickUntil = 0;
			if (p.verdict === 'match') slip();
			return;
		}
		clickUntil = performance.now() + CLICK_LATE_MS;
		if (p.verdict === 'match') landIn(p.event, p.turn, NO_CLICK_MS);
		else if (p.verdict === 'hold' && !p.moved && !p.multi) host.stray('pointer');
	};

	/** A mouse event that belongs to a press already judged. */
	const followUp = (e: MouseEvent, p: Press) => {
		if (!passes(p.verdict)) return swallow(e, !p.bar);
		if (e.type !== 'click') return;
		clickUntil = 0;
		clickPasses = performance.now() + 50;
		if (p.verdict !== 'match') return;
		// Dragged off the control and let go elsewhere: the browser still sends a click, to whatever holds both.
		if (p.moved && !elementOf(p.event.target)?.contains(e.target as Node)) return slip();
		landIn(p.event, p.turn, 0);
	};
	/** A click no pointer made: a screen reader's, or the one a passed Enter or Space causes. */
	const onBareClick = (e: MouseEvent) => {
		if (keyClicks || performance.now() <= clickPasses) return;
		const verdict = host.judge(e);
		if (verdict === 'match') {
			return landIn(e, host.began(), 0);
		}
		if (verdict === 'pass') return;
		swallow(e, true);
		if (verdict === 'hold') host.stray('click');
	};
	const onMouse = (e: MouseEvent) => {
		if (!inputSeam.trusted(e)) return;
		if (last && performance.now() <= clickUntil && !(e.type === 'click' && e.detail === 0)) return followUp(e, last);
		if (host.own(e.target)) return;
		if (e.type === 'click') return onBareClick(e);
		if (host.judge(e) !== 'pass') swallow(e, true);
	};

	const onTouch = (e: Event) => {
		if (inputSeam.trusted(e) && last && !passes(last.verdict)) swallow(e, false);
	};

	/** The app's own key: the one asked for, or one the app may have. What the key itself causes may follow it. */
	const passKey = (e: KeyboardEvent, verdict: Verdict) => {
		heldKeys.delete(e.code || e.key);
		keyClicks = e.key;
		keyEdits = true;
		if (verdict !== 'match' || e.repeat) return;
		landIn(e, host.began(), KEY_LANDS_MS);
	};
	/** A key that was already down when the turn began is no answer to it: only a fresh press starts one. */
	const staleRepeat = (e: KeyboardEvent) => e.repeat && !keyClicks;
	/** Someone who taps the words and types at once is not too early: the press they made has landed. */
	const settleFirst = (e: KeyboardEvent) => {
		if (!e.repeat) land();
	};
	const onKeyDown = (e: KeyboardEvent) => {
		if (!inputSeam.trusted(e)) return;
		const composing = isComposing(e);
		if (e.key === 'Escape' && !composing) {
			swallow(e, true);
			swallowKeyTail(win, e.key);
			return host.escape();
		}
		if (host.own(e.target)) return;
		settleFirst(e);
		const verdict = host.judge(e);
		if (passes(verdict) && !(verdict === 'match' && staleRepeat(e))) return passKey(e, verdict);
		dropKeyClick();
		keyEdits = false;
		const frameDoc = elementOf(e.target)?.ownerDocument ?? doc;
		const use = keyUse(e, frameDoc);
		heldKeys.add(e.code || e.key);
		swallow(e, use !== 'browser');
		if (use !== 'app') return;
		if (composing) blurField(frameDoc);
		if (verdict === 'hold' && !e.repeat) host.stray('key');
	};
	const onKeyAfter = (e: KeyboardEvent) => {
		if (!inputSeam.trusted(e)) return;
		const id = e.code || e.key;
		if (heldKeys.has(id)) swallow(e, e.key === ' ');
		if (e.type !== 'keyup') return;
		heldKeys.delete(id);
		// Space clicks on its way up, right after this. Then the key has done all it does.
		setTimeout(() => {
			if (e.key === ' ') keyClicks = null;
			dropKeyClick();
			if (!landing) keyEdits = false;
		});
		if (landing && (landing.event as KeyboardEvent).key === e.key) landIn(landing.event, landing.turn, 0);
	};

	// What changes a document without a press or a key the guard can see: the Edit menu's Undo, dictation, a
	// shake to undo, a paste from the phone's menu, a file dropped on the page.
	/** A long press, or Ctrl and a click, asked for a menu: it was not the press the turn is waiting for. */
	const menuAsked = () => {
		if (last?.verdict !== 'match' || !presses.size) return;
		last.verdict = 'quiet';
		host.slipped();
	};
	const onEdit = (e: Event) => {
		if (!inputSeam.trusted(e) || host.own(e.target) || host.driving() || keyEdits) return;
		const verdict = host.judge(e);
		if (verdict === 'pass') return;
		// Dictated or pasted into the field the turn is about: that is the user doing it.
		if (verdict === 'match' && WRITES.has(e.type) && elementOf(e.target)?.closest(FIELD)) {
			keyEdits = true;
			return landIn(e, host.began(), 0);
		}
		if (e.type === 'contextmenu') menuAsked();
		if (e.type === 'compositionstart') blurField(elementOf(e.target)?.ownerDocument ?? doc);
		if (e.type === 'dragover') refuseDrop(e as DragEvent);
		// Canceled as well as stopped: the browser's own answer to an unclaimed file drop is to leave the page for it.
		swallow(e, true);
	};

	const listen = (w: Window) => {
		const on = (types: string[], fn: (e: never) => void, passive = false) => {
			for (const t of types) w.addEventListener(t, fn as EventListener, { capture: true, passive, signal: life.signal });
		};
		on(['pointerdown', 'pointermove', 'pointerup', 'pointercancel'], onPointer);
		on(['mousedown', 'mouseup', 'click', 'auxclick', 'dblclick'], onMouse);
		on(['touchstart', 'touchmove', 'touchend', 'touchcancel'], onTouch, true);
		on(['keydown'], onKeyDown);
		on(['keyup', 'keypress'], onKeyAfter);
		on(['beforeinput', 'compositionstart', 'paste', 'cut', 'contextmenu', 'dragstart', 'dragenter', 'dragover', 'drop'], onEdit);
		// A page inside the page is its own window: a press in it is never heard out here. One we may read gets the
		// same listeners; one we may not is sealed from presses while the tour runs, since it could not tell us.
		on(['load'], (e: Event) => void (elementOf(e.target)?.tagName === 'IFRAME' && enter(e.target as HTMLIFrameElement)));
		for (const f of w.document.querySelectorAll('iframe')) enter(f);
	};
	const entered = new WeakSet<Document>();
	const enter = (frame: HTMLIFrameElement) => {
		let inner: Document | null = null;
		try {
			inner = frame.contentDocument;
		} catch {
			inner = null;
		}
		if (!inner?.defaultView) return frame.setAttribute(SEALED_ATTR, '');
		frame.removeAttribute(SEALED_ATTR);
		if (entered.has(inner)) return;
		entered.add(inner);
		listen(inner.defaultView);
	};

	// An open menu or dialog watches for focus leaving it, and closes or pulls it back. Focus moving to the tour's
	// own buttons is not the user leaving. (While the app is the user's, it hears the field lose focus as usual.)
	const onFocusOut = (e: FocusEvent) => {
		if (host.own(e.relatedTarget) && host.judge(e) !== 'pass') e.stopImmediatePropagation();
	};
	win.addEventListener('focusout', onFocusOut, { capture: true, signal: life.signal });
	const onFocusIn = (e: FocusEvent) => {
		if (!host.own(e.target)) host.focusLeft(e.target as HTMLElement);
	};
	win.addEventListener('focusin', onFocusIn, { capture: true, signal: life.signal });
	const onTab = (e: KeyboardEvent) => e.key === 'Tab' && host.tabbed();
	win.addEventListener('keydown', onTab, { capture: true, signal: life.signal }); // before the guard's own, which stops it

	// Another window has the keyboard, and with it the release of whatever key was down.
	const onBlur = (e: FocusEvent) => !elementOf(e.target) && forgetKeys(); // the window's own, not a control's
	win.addEventListener('blur', onBlur, { capture: true, signal: life.signal });

	blurField(doc);
	listen(win);
	doc.documentElement.setAttribute(HOLDING_ATTR, '');
	return {
		remove() {
			life.abort();
			if (landing) clearTimeout(landing.timer);
			landing = null;
			doc.documentElement.removeAttribute(HOLDING_ATTR);
			for (const f of doc.querySelectorAll(`[${SEALED_ATTR}]`)) f.removeAttribute(SEALED_ATTR);
		},
	};
}

/** A tap was acted on without its click. Should that click come after all, it must not press what stands there now.
 *  A new press ends the wait: its click is its own. */
export function swallowLateClick(win: Window): void {
	const ac = new AbortController();
	const on = { capture: true, signal: ac.signal };
	win.addEventListener('pointerdown', () => ac.abort(), on);
	win.addEventListener(
		'click',
		(e) => {
			if (e.detail === 0 || !inputSeam.trusted(e)) return; // a key made this one, or the tour's own press did
			ac.abort();
			e.preventDefault();
			e.stopImmediatePropagation();
		},
		on,
	);
	win.setTimeout(() => ac.abort(), 1000);
}

/** A key held down repeats. Once Escape has ended the tour, its repeats must not go on to close the app's sheet. */
function swallowKeyTail(win: Window, key: string): void {
	const ac = new AbortController();
	const eat = (e: KeyboardEvent) => {
		if (!inputSeam.trusted(e) || e.key !== key || (e.type === 'keydown' && !e.repeat)) return ac.abort();
		e.stopImmediatePropagation();
		if (e.type === 'keydown') e.preventDefault();
		else ac.abort();
	};
	win.addEventListener('keydown', eat, { capture: true, signal: ac.signal });
	win.addEventListener('keyup', eat, { capture: true, signal: ac.signal });
}
