import { type BarPlace, type BarPlacer, type BuiltDock, bareDock, type CaptionStyle, type Side, type StageControls } from './bare-dock.js';
import { swallowLateClick } from './guard.js';
import { CAPTION_FADE_MS } from './pacing.js';
import { type RectLike, r2, rectOf, unionRect } from './rect.js';

const A = 'var(--vt-accent)';

// ── The narration DOCK, four curated styles (theme.caption; §redesign 2026-07-06) ─────
// The dock carries the narration (the a11y live spine) + Exit (the always-reachable escape).
// The STYLES trade off how much chrome sits over the deck; every one keeps Exit an icon
// button INSIDE `.vetrina-caption` (so the take-over guard's `layer.contains` still reads it
// as chrome, and the exemplar contract holds), and keeps the narration a single live region.
//   bar      one full-width bar; narration spans the width, Exit is a trailing ✕ (the default —
//            legible over ANY ground, which raw/generic hosts need).
//   split    a clean text-only caption + a separate ✕ chip in the far corner.
//   scrim    no box — a film-subtitle over a soft bottom gradient (most premium; assumes busy/
//            dark content behind).
//   progress the bar, with a beat-progress ring in place of the live dot (fed by stage.progress).
const HINT = 'click anywhere to take over';
// What the idle caption says when the run holds stray input, where a press no longer takes over.
const HINT_PAUSE = 'Press anywhere to pause';
const HINT_STOP = 'Press Stop to end';
export const PAUSED = 'Paused';
/** Under it, for the eye: the buttons are pictures, and this says what each does. */
const PAUSED_HELP = 'Play goes on. Stop ends the tour.';
const EXIT_ICON =
	'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ' +
	'stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

/** Solid, as on any player: an outlined square reads as a checkbox. */
const icon = (shape: string) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${shape}</svg>`;
const PAUSE_ICON = icon('<rect x="5" y="4" width="5" height="16" rx="1"/><rect x="14" y="4" width="5" height="16" rx="1"/>');
const PLAY_ICON = icon('<path d="M6 5.2a1.5 1.5 0 0 1 2.27-1.29l11.2 6.8a1.5 1.5 0 0 1 0 2.58l-11.2 6.8A1.5 1.5 0 0 1 6 18.8z"/>');
const STOP_ICON = icon('<rect x="5" y="5" width="14" height="14" rx="1.5"/>');

/** How far off the bottom the bar floats, to clear a host's bottom chrome. Less on a short window (a phone on its
 *  side), where 78px would put it across the middle of the page. */
const LOW = 'min(78px, 12vh)';

/** The bar's room at each side: the edge a phone's own notices and buttons keep, or the camera strip if that is wider. */
const SIDES = 'max(16px, env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px))';

/** The `bottom` of a bar at each place it can stand. */
const BOTTOM: Record<Side, string> = { top: '', bottom: LOW, low: 'max(14px, env(safe-area-inset-bottom, 0px))' };
const insetAt = (side: Side): number => (side === 'bottom' ? 78 : 14);
/** Where a bar may stand, its usual edge first. */
const placesFrom = (usual: 'top' | 'bottom'): Side[] => (usual === 'top' ? ['top', 'bottom', 'low'] : ['bottom', 'top', 'low']);

/** How far the caption bubble keeps off the cursor it is anchored to. The cursor glyph is
 *  28px square and drawn from its center, so anything under ~16px is behind the pointer. */
const BUBBLE_GAP = 20;

/** Choose where a `w × h` bubble goes, given the cursor at `(x, y)`, a rect to stay off, and
 *  the box it must stay inside. Pure and exported so the placement can be tested without a
 *  browser — it is geometry, and geometry does not need a DOM to be wrong.
 *
 *  Four candidates, one per quadrant around the cursor, scored on two costs that are NOT
 *  interchangeable: leaving `bounds` is disqualifying (a caption half off the app is not a
 *  caption), covering something in `avoid` is merely bad. So overflow is weighted far above
 *  overlap, and the winner is clamped back inside regardless — a bubble that cannot fit
 *  anywhere still has to land somewhere, and inside-and-overlapping beats outside-and-clean.
 *
 *  `avoid` is a LIST because there is always more than one thing to stay off: the target the
 *  cursor is naming, and the Exit chip, which is the one control the viewer must be able to
 *  find at any moment. */
export function placeBubble(
	x: number,
	y: number,
	w: number,
	h: number,
	avoid: RectLike | (RectLike | null)[] | null,
	bounds: RectLike,
	gap = BUBBLE_GAP,
): { left: number; top: number } {
	const avoidList = (Array.isArray(avoid) ? avoid : [avoid]).filter((r): r is RectLike => !!r);
	const candidates = [
		{ left: x + gap, top: y + gap },
		{ left: x - w - gap, top: y + gap },
		{ left: x + gap, top: y - h - gap },
		{ left: x - w - gap, top: y - h - gap },
	];
	const overlap = (a: RectLike, b: RectLike) => {
		const ow = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
		const oh = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
		return ow > 0 && oh > 0 ? ow * oh : 0;
	};
	const area = Math.max(1, w * h);
	let best = candidates[0];
	let bestScore = Number.POSITIVE_INFINITY;
	for (const c of candidates) {
		const box: RectLike = { left: c.left, top: c.top, width: w, height: h };
		const outX = Math.max(0, bounds.left - box.left) + Math.max(0, box.left + w - (bounds.left + bounds.width));
		const outY = Math.max(0, bounds.top - box.top) + Math.max(0, box.top + h - (bounds.top + bounds.height));
		// Coverage is scored as a FRACTION of the bubble, never as an area. Comparing pixels of
		// overflow against square-pixels of overlap made the two commensurable by accident: at a
		// weight of 1000, any avoid rect bigger than ~1000px² outranked leaving the box entirely,
		// so the "overflow is disqualifying" rule above was false for every real target and the
		// final clamp was quietly doing all the work.
		let covered = 0;
		for (const r of avoidList) covered += overlap(box, r);
		// Distance from the cursor is the tiebreak, because proximity is the entire premise of
		// this style: between two placements that are equally in-bounds and equally clear, the
		// nearer one is the one the eye does not have to travel to.
		const dist = Math.hypot(c.left + w / 2 - x, c.top + h / 2 - y);
		const score = (outX + outY > 0 ? 1e6 + (outX + outY) : 0) + Math.min(1, covered / area) * 1000 + dist / 1e4;
		if (score < bestScore) {
			bestScore = score;
			best = c;
		}
	}
	return {
		left: Math.min(Math.max(best.left, bounds.left), Math.max(bounds.left, bounds.left + bounds.width - w)),
		top: Math.min(Math.max(best.top, bounds.top), Math.max(bounds.top, bounds.top + bounds.height - h)),
	};
}

/** How long after the finger is up the click of a tap may still come. */
const CLICK_DUE_MS = 400;

/** The way out every style seats somewhere: the ✕, or the group that holds Stop beside Pause or Play. */
function buildButtons(doc: Document, onExit: () => void, controls?: StageControls): { exit: HTMLElement; setPaused?: BuiltDock['setPaused']; backing: number } {
	// `arm` says what a press does, asked when the finger comes down: the run may pause or go on by itself before it is up.
	const button = (cls: string, html: string, arm: () => () => void): HTMLButtonElement => {
		const b = doc.createElement('button');
		b.type = 'button';
		b.className = cls;
		b.innerHTML = html;
		// A phone can leave out the click of a tap when the page changes under it, and a tour changes the page all the
		// time. The finger came down and went up on this button, so that is a press: if no click follows, act without it.
		let down: PointerEvent | null = null;
		let armed: (() => void) | null = null;
		let late = 0;
		const drop = () => {
			down = null;
			armed = null;
		};
		b.addEventListener('pointerdown', (e) => {
			window.clearTimeout(late);
			down = e;
			armed = arm();
		});
		b.addEventListener('pointercancel', drop);
		b.addEventListener('pointerup', (e) => {
			const still = down?.pointerId === e.pointerId && down.button === 0 && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) <= 10;
			if (!still) return drop();
			down = null;
			late = window.setTimeout(() => {
				const go = armed;
				armed = null;
				if (!b.isConnected || !go) return;
				swallowLateClick(window);
				go();
			}, CLICK_DUE_MS);
		});
		b.addEventListener('click', (e) => {
			e.stopPropagation();
			window.clearTimeout(late);
			const go = (e.detail === 0 ? null : armed) ?? arm(); // a key's click has no finger behind it
			drop();
			go();
		});
		return b;
	};
	if (!controls) {
		const exit = button('vetrina-exit', EXIT_ICON, () => onExit);
		exit.setAttribute('aria-label', 'Exit the demo');
		return { exit, backing: 58 };
	}
	const exit = doc.createElement('div');
	exit.className = 'vetrina-controls';
	exit.setAttribute('role', 'group');
	exit.setAttribute('aria-label', 'Tour controls');
	// A dialog that hides the rest of the page from screen readers leaves live regions alone. `off` announces
	// nothing, and keeps the buttons reachable while the app has a menu or a dialog open.
	exit.setAttribute('aria-live', 'off');
	// A press on these buttons leaves the keyboard where it was, so Play returns to the same place.
	exit.addEventListener('mousedown', (e) => e.preventDefault());
	const named = (b: HTMLButtonElement, name: string) => {
		b.setAttribute('aria-label', name);
		b.title = name;
		b.style.cssText =
			'flex:none;position:relative;pointer-events:auto;cursor:pointer;box-sizing:border-box;display:grid;place-items:center;width:44px;height:44px;padding:0;' +
			'border:var(--vt-control-border);border-radius:var(--vt-control-radius);background:var(--b);color:var(--vt-exit-ink);';
		return b;
	};
	// One button, which is Pause while the tour runs and Play while it is paused: the finger, the mouse and the keyboard
	// find the other one exactly where they left the first.
	let isPaused = false;
	const press = () => {
		const play = isPaused;
		return () => {
			if (play !== isPaused) return; // the run got there first
			if (play) controls.onContinue();
			else controls.onPause?.();
		};
	};
	const toggle = named(button('vetrina-pause', PAUSE_ICON, press), 'Pause');
	exit.append(toggle, named(button('vetrina-exit', STOP_ICON, () => onExit), 'Stop'));
	const setPaused: BuiltDock['setPaused'] = (on, canContinue) => {
		isPaused = on && canContinue;
		named(toggle, isPaused ? 'Play' : 'Pause');
		toggle.className = isPaused ? 'vetrina-continue' : 'vetrina-pause';
		toggle.innerHTML = isPaused ? PLAY_ICON : PAUSE_ICON;
		if (isPaused) {
			toggle.style.color = 'var(--vt-go-ink)';
			toggle.style.borderColor = 'transparent';
		}
		// Held by the host there is nothing to press here, but its place is kept, so Stop does not move.
		if (!controls.onPause && !isPaused) toggle.style.display = 'none';
		else if (on && !isPaused) toggle.style.visibility = 'hidden';
		return isPaused ? toggle : null;
	};
	setPaused(false, false);
	return { exit, setPaused, backing: 90 };
}

/** What the caption says while it has nothing to say: how to stop, pause or take over. */
function hintFor(controls?: StageControls): string {
	if (!controls) return HINT;
	return controls.onPause ? HINT_PAUSE : HINT_STOP;
}

/** The lone ✕ is a circle of its own; the group of buttons is a row, with a backing when it stands in a corner. */
function exitStyle(group: boolean, px: number, bg?: string): string {
	if (!group) {
		return (
			`flex:none;position:relative;pointer-events:auto;cursor:pointer;border:0;display:grid;place-items:center;width:${px}px;height:${px}px;` +
			`border-radius:50%;color:var(--vt-exit-ink);background:${bg ?? 'var(--vt-exit-bg)'};`
		);
	}
	const row = 'flex:none;position:relative;pointer-events:none;display:flex;align-items:center;gap:4px;';
	return bg ? `${row}padding:4px;border-radius:calc(var(--vt-control-radius) + 4px);background:${bg};` : row;
}

const barShape = (controls?: StageControls): string => (controls ? 'gap:8px;padding:6px 7px 6px 12px;' : 'align-items:center;gap:11px;padding:9px 9px 9px 15px;');

/** The buttons stand at the edge the bar stands on, so a longer line grows the bar away from them. */
function pinButtons(dock: HTMLElement, top: boolean, controls?: StageControls): void {
	if (controls) dock.style.alignItems = top ? 'flex-start' : 'flex-end';
}

/** The words of a bar: the pulse dot, which belongs to their first line however many follow, and what Play and Stop do
 *  while the tour is paused. */
function barWords(doc: Document, narration: HTMLElement, setButtons: BuiltDock['setPaused']): { el: HTMLElement; setPaused: BuiltDock['setPaused'] } {
	const el = doc.createElement('div');
	el.style.cssText = 'flex:1 1 0;min-width:0;align-self:center;position:relative;padding-left:18px;line-height:1.35;font-size:var(--vt-caption-size,13.5px);';
	const dot = doc.createElement('span');
	dot.setAttribute('aria-hidden', 'true');
	dot.style.cssText = `position:absolute;left:0;top:calc(.675em - 4.5px);width:9px;height:9px;border-radius:50%;background:${A};box-shadow:0 0 0 0 ${A};animation:vetrinaPulse 1.8s ease-out infinite;`;
	narration.style.cssText = 'font-size:var(--vt-caption-size,13.5px);transition:opacity .18s ease;';
	const help = doc.createElement('small');
	help.setAttribute('aria-hidden', 'true'); // the buttons' own names say it
	help.textContent = PAUSED_HELP;
	help.style.cssText = 'font-size:.9em;color:var(--vt-caption-hint);';
	const show = (on: boolean) => {
		help.hidden = !on;
		help.style.display = on ? 'block' : 'none';
	};
	show(false);
	el.append(dot, narration, help);
	if (!setButtons) return { el, setPaused: undefined };
	return {
		el,
		setPaused: (on, canContinue, help = true) => {
			show(on && canContinue && help);
			return setButtons(on, canContinue);
		},
	};
}

export function buildDock(doc: Document, caption: CaptionStyle, placement: 'top' | 'bottom', onExit: () => void, controls?: StageControls): BuiltDock {
	if (caption === 'none') return bareDock(doc);
	let top = placement === 'top';
	const glass =
		'background:var(--vt-caption-bg);color:var(--vt-caption-ink);border:var(--vt-caption-border);box-shadow:var(--vt-caption-shadow);' +
		'backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);';

	// The narration — the say() text and the accessible spine (the only live region, so the
	// dot/ring/Exit stay out of the announced text). Idle shows the dimmed take-over hint.
	const narration = doc.createElement('span');
	narration.className = 'vetrina-narration';
	narration.setAttribute('role', 'status');
	narration.setAttribute('aria-live', 'polite');
	narration.setAttribute('aria-atomic', 'true');
	const setNarration = (text: string): void => {
		narration.textContent = text || hintFor(controls);
		narration.style.color = text ? 'var(--vt-caption-ink)' : 'var(--vt-caption-hint)';
	};

	// Exit — the always-reachable escape, an icon button in every style (aria-label carries the
	// name; the ✕ glyph is aria-hidden). pointer-events opts back in over the inert layer.
	// `exit` is what each style below seats: the ✕ itself, or the group that holds Stop beside Pause or Play.
	const { exit, setPaused: setButtons, backing } = buildButtons(doc, onExit, controls);
	// `position:relative` anchors the phone's 44px hit area (`ensureDefaultTokens`); the corner
	// styles append `position:absolute`, which anchors it just as well.
	const exitCircle = (px: number, bg?: string) => exitStyle(!!controls, px, bg);

	let setPaused = setButtons;

	// The corner chip's backing. Labeled buttons over a busy header need it nearly solid; the lone ✕ reads on less.
	const chip = `color-mix(in srgb, var(--vt-caption-scrim) ${backing}%, transparent)`;
	const dock = doc.createElement('div');
	dock.className = 'vetrina-caption';
	let setProgress: (c: number, t: number) => void = () => {};
	// NO no-op default, deliberately: every branch below assigns it (`'none'` returned above), so
	// an initializer here would be dead — and worse than dead. It would let a NEW caption style
	// compile without seating itself, silently, and a caption that is never seated is the shape of
	// the worst bug this file has had (Exit 638px off screen). Unassigned, the compiler asks.
	let layout: (bounds: RectLike, layer: RectLike) => void;
	let place: BuiltDock['place'];
	let reveal: BuiltDock['reveal'];
	// Left unassigned on purpose, exactly like `layout` above: the compiler makes every branch say.
	let occludes: BuiltDock['occludes'];
	let setSide: BuiltDock['setSide'];

	// Re-seat an EDGE-anchored caption inside `bounds`. The offsets are the ones each style
	// already used; what changes is what they are measured FROM. `bounds` and `layer` are both
	// in viewport coordinates, and the caption is absolutely positioned inside the layer, so
	// the layer's own box is what converts between the two.
	//
	// The inset is CAPPED at 12% of the box. 78px was tuned to clear a host's bottom chrome on
	// a viewport-sized stage; inside a 400px-tall app it would float the caption a fifth of the
	// way up the box, which is not what the number was for.
	/** Put a corner chip in the BOUNDS' corner rather than the layer's. Exit is the only thing
	 *  this applies to, and it is the one piece of chrome that must always be where the viewer
	 *  looks for it — which, for a tour confined to a pane, is that pane's corner and not the
	 *  far edge of the browser window. */
	const seatCorner = (el: HTMLElement, bounds: RectLike, layer: RectLike, inset = 12): void => {
		el.style.right = `${layer.left + layer.width - (bounds.left + bounds.width) + inset}px`;
		if (top) {
			el.style.bottom = `${layer.top + layer.height - (bounds.top + bounds.height) + inset}px`;
			el.style.top = '';
		} else {
			el.style.top = `${bounds.top - layer.top + inset}px`;
			el.style.bottom = '';
		}
	};

	const seat = (el: HTMLElement, bounds: RectLike, layer: RectLike, base: number): void => {
		const inset = bounds.height ? Math.min(base, bounds.height * 0.12) : base;
		el.style.left = `${bounds.left + bounds.width / 2 - layer.left}px`;
		if (top) {
			el.style.top = `${bounds.top - layer.top + inset}px`;
			el.style.bottom = '';
		} else {
			el.style.bottom = `${layer.top + layer.height - (bounds.top + bounds.height) + inset}px`;
			el.style.top = '';
		}
	};

	if (caption === 'cursor') {
		// The SPEECH BALLOON. The caption stops being furniture at the edge of the screen and
		// becomes the thing the presenter is saying, next to the hand that is saying it.
		//
		// Three properties do the work, and each one is a rejection of the obvious version:
		//
		// 1. ANCHORED, NOT FOLLOWING. The bubble is placed once, where the cursor is resting,
		//    and does not move again while it is readable. A caption that TRACKS the pointer
		//    cannot be read at all — reading is a sequence of fixations on stationary text, and
		//    a target that drifts during a fixation forces pursuit instead. Moving the caption
		//    means hiding it and showing it somewhere else, never sliding it.
		// 2. IT STEPS ASIDE. While the cursor is performing — typing, clicking, dragging,
		//    drawing a deictic stroke — the bubble fades out, because at that moment it is a box
		//    sitting next to the exact thing the viewer is supposed to be watching. This is the
		//    same reason the deictic gestures end the cursor OUTSIDE the target they name.
		// 3. EXIT NEVER GOES WITH IT. The bubble hides; the corner chip does not. Stranding a
		//    viewer inside a running tour is the one thing this library will not do, and a
		//    caption that can hide would otherwise take the only escape with it. So this style
		//    borrows `split`'s shape: a transparent full-area container carrying `.vetrina-caption`
		//    (which is what the take-over guard reads as chrome), a bubble that comes and goes,
		//    and an Exit chip that does not.
		dock.style.cssText = 'position:absolute;inset:0;z-index:10;pointer-events:none;opacity:0;transition:opacity .3s ease;';
		exit.style.cssText =
			exitCircle(32, chip) +
			`position:absolute;right:12px;${top ? 'bottom:12px' : 'top:12px'};backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);`;

		const bubble = doc.createElement('div');
		bubble.className = 'vetrina-bubble';
		bubble.style.cssText =
			`position:absolute;left:0;top:0;max-width:min(320px,68%);padding:9px 14px;border-radius:var(--vt-caption-radius);${glass}` +
			// The duration comes from ./pacing rather than being typed here: the storyboard waits it
			// out before acting, and two copies of a number that must agree is a comment away from
			// being wrong.
			`opacity:0;transition:opacity ${CAPTION_FADE_MS}ms ease;will-change:opacity;`;
		narration.style.cssText = 'display:block;min-width:0;line-height:1.4;text-align:left;font-size:var(--vt-caption-size,13.5px);';
		bubble.appendChild(narration);
		dock.append(bubble, exit);

		place = (x, y, avoid, bounds, layerRect) => {
			// Size to the BOX before measuring. A 320px bubble is right on a desktop pane and
			// most of the width of a phone, and a bubble that fills its box has stopped being a
			// balloon next to the pointer and become a caption bar with extra steps.
			bubble.style.maxWidth = `${Math.max(140, Math.min(320, bounds.width - 32))}px`;
			// Measure AFTER the text is in, or every bubble is placed for the size of the last
			// one. offsetWidth/Height are the border box, which is what `placeBubble` scores.
			const w = bubble.offsetWidth;
			const h = bubble.offsetHeight;
			if (!w || !h) return;
			// Exit is in the avoid set, not just the target: it is the escape hatch, and a
			// caption parked on top of it is the same failure as hiding it.
			const er = exit.getBoundingClientRect();
			const exitBox = er.width ? { left: er.left, top: er.top, width: er.width, height: er.height } : null;
			const at = placeBubble(x, y, w, h, [avoid, exitBox], bounds);
			// `placeBubble` works in VIEWPORT space (that is the space the cursor, the target rects
			// and Exit's rect are all in); the bubble is positioned inside the layer. Those are the
			// same space only while the layer IS the viewport — and a host that puts a transform,
			// filter or `contain:paint` on an ancestor makes the layer something else, which is the
			// case `bounds` exists for in the first place. Convert, exactly as `seat` does.
			bubble.style.left = `${Math.round(at.left - layerRect.left)}px`;
			bubble.style.top = `${Math.round(at.top - layerRect.top)}px`;
		};
		// Hide by OPACITY, never `display` or `visibility` — the narration inside is a live
		// region, and removing it from the layout tree removes it from the accessibility tree,
		// so a screen-reader user would stop being told what the tour is doing exactly when a
		// sighted one starts watching it happen.
		reveal = (visible, instant) => {
			bubble.style.transition = instant ? 'none' : `opacity ${CAPTION_FADE_MS}ms ease`;
			bubble.style.opacity = visible ? '1' : '0';
		};
		// The bubble is positioned per-beat by `place`; the only thing with a fixed home is Exit,
		// and it belongs in the corner of the box the tour is running in.
		layout = (bounds, layerRect) => seatCorner(exit, bounds, layerRect);
		// NOTHING, said out loud rather than by omission. This style places its bubble OUT of the
		// way of whatever is being pointed at, and its only fixed chrome is a 32px corner chip.
		// Note what a careless default would do here: this dock is a transparent `inset: 0`
		// container, so handing ITS box back would report the entire viewport as covered.
		occludes = () => null;
	} else if (caption === 'split' || caption === 'scrim') {
		// A full-area, transparent container: the caption sits at the placement edge, Exit rides
		// the opposite corner. The container carries `.vetrina-caption` so Exit stays inside it.
		dock.style.cssText = 'position:absolute;inset:0;z-index:10;pointer-events:none;opacity:0;transition:opacity .3s ease;';
		// The corner chip's backing derives from the scrim token (themeable), darkened enough to
		// read over arbitrary host content in the far corner.
		exit.style.cssText = exitCircle(32, chip) + `position:absolute;right:12px;${top ? 'bottom:12px' : 'top:12px'};backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);`;

		if (caption === 'split') {
			const cap = doc.createElement('div');
			// The bottom offset clears a host's bottom chrome (e.g. the Studio's ~70px pane/slide
			// bar) so the caption floats ABOVE it rather than colliding — real-surface tuned.
			cap.style.cssText =
				`position:absolute;left:50%;transform:translateX(-50%);${top ? 'top:14px' : 'bottom:78px'};` +
				`max-width:min(84%,560px);padding:9px 18px;border-radius:var(--vt-caption-radius);${glass}`;
			narration.style.cssText = 'display:block;min-width:0;line-height:1.4;text-align:center;font-size:var(--vt-caption-size,13.5px);transition:opacity .18s ease;';
			cap.appendChild(narration);
			dock.append(cap, exit);
			occludes = () => rectOf(cap);
			layout = (bounds, layerRect) => {
				seat(cap, bounds, layerRect, top ? 14 : 78);
				cap.style.maxWidth = `${Math.max(120, Math.min(560, bounds.width * 0.84))}px`;
				seatCorner(exit, bounds, layerRect);
			};
		} else {
			// scrim — a soft gradient lifts the content into shadow; the subtitle rides it. The
			// gradient goes edge-to-edge, but the SUBTITLE sits ~78px in so it clears a host's
			// bottom chrome AND lands on the gradient's dark band (legible over light content too).
			// The dark band reaches up UNDER the subtitle (dark by ~66%), so near-white text is
			// crisp even over a light host (the Studio's letterboxed light preview). Paired with a
			// tight text-shadow so the glyph edges read regardless of what's behind.
			const S = 'var(--vt-caption-scrim)';
			const stops = `transparent 0%, color-mix(in srgb, ${S} 45%, transparent) 30%, color-mix(in srgb, ${S} 82%, transparent) 62%, color-mix(in srgb, ${S} 90%, transparent)`;
			const grad = `linear-gradient(${top ? '0deg' : '180deg'}, ${stops})`;
			// The gradient is a SEPARATE, purely-decorative sibling — aria-hidden is safe HERE
			// because the narration is NOT inside it (an aria-hidden ancestor would drop the
			// role=status live region out of the a11y tree — the exact scrim a11y bug we hit).
			const scrim = doc.createElement('div');
			scrim.setAttribute('aria-hidden', 'true');
			scrim.style.cssText = `position:absolute;left:0;right:0;${top ? 'top:0' : 'bottom:0'};height:230px;background:${grad};`;
			// The gradient spans the BOX the tour is running in, not always the window: a scrim
			// drawn across the whole viewport for a stage confined to one pane darkens the rest of
			// the page for no reason.
			// The narration overlaps the gradient but is a DIRECT child of the dock, so it stays in
			// the a11y tree and is announced. It sits ~78px in (clears host bottom chrome) on the
			// gradient's dark band. Best for SHORT beats — a long multi-line block rides up into the
			// lighter gradient, so scrim suits a dark page, not a light one.
			narration.style.cssText =
				`position:absolute;left:50%;transform:translateX(-50%);${top ? 'top:78px' : 'bottom:78px'};` +
				'width:min(340px,86%);line-height:1.4;text-align:center;font-size:15px;font-weight:600;' +
				'text-shadow:0 1px 2px rgba(0,0,0,.85),0 2px 18px rgba(0,0,0,.7);transition:opacity .18s ease;';
			dock.append(scrim, narration, exit);
			// The gradient CONTAINS the subtitle at every length the style is for, but the two are
			// unioned rather than assumed: `scrim`'s narration is capped at `min(340px, 86%)` and a
			// long beat wraps upward, so a tall enough one reaches past the 230px band.
			occludes = () => unionRect(rectOf(scrim), rectOf(narration));
			layout = (bounds, layerRect) => {
				scrim.style.left = `${bounds.left - layerRect.left}px`;
				scrim.style.right = `${layerRect.left + layerRect.width - (bounds.left + bounds.width)}px`;
				scrim.style.height = `${Math.max(120, Math.min(230, bounds.height * 0.5))}px`;
				seat(narration, bounds, layerRect, 78);
				narration.style.width = `${Math.max(160, Math.min(340, bounds.width * 0.86))}px`;
				seatCorner(exit, bounds, layerRect);
			};
		}
	} else {
		// bar / progress — one boxed dock at the placement edge (the bottom offset clears a host's
		// bottom chrome, e.g. the Studio pane bar). `bar` spans the width with a leading pulse dot;
		// `progress` is centered with a beat-progress ring.
		//
		// These are the two styles whose DOCK *is* the painted box — every other branch makes the
		// dock a transparent full-area container and paints into a child. Assigned HERE rather
		// than as a trailing `if (!occludes)` default, which is the shape a unit arm caught: a
		// catch-all also claimed `caption: 'cursor'`, whose full-area transparent dock would then
		// have reported the whole viewport as covered and made every reveal dodge nothing.
		occludes = () => rectOf(dock);
		const edge = top ? 'top:14px' : `bottom:${LOW}`;
		let inset = insetAt(placement);
		setSide = (side) => {
			top = side === 'top';
			inset = insetAt(side);
			dock.style.top = top ? '14px' : '';
			dock.style.bottom = BOTTOM[side];
		};
		if (caption === 'progress') {
			dock.style.cssText =
				`position:absolute;left:50%;transform:translateX(-50%);${edge};z-index:10;max-width:min(90%,380px);` +
				`display:flex;align-items:center;gap:11px;padding:8px 9px 8px 11px;border-radius:var(--vt-caption-radius);${glass}` +
				'pointer-events:none;opacity:0;transition:opacity .3s ease;';
			const ring = doc.createElement('span');
			ring.setAttribute('aria-hidden', 'true');
			ring.style.cssText = 'flex:none;position:relative;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(var(--vt-accent) 0%, rgba(255,255,255,.18) 0);';
			const hole = doc.createElement('span');
			hole.style.cssText = 'width:16px;height:16px;border-radius:50%;background:var(--vt-caption-bg);display:grid;place-items:center;';
			const label = doc.createElement('b');
			label.style.cssText = 'font:800 8px/1 var(--vt-font);color:var(--vt-caption-ink);letter-spacing:.02em;';
			hole.appendChild(label);
			ring.appendChild(hole);
			narration.style.cssText = 'flex:1 1 auto;min-width:0;line-height:1.35;text-align:center;font-size:var(--vt-caption-size,13.5px);transition:opacity .18s ease;';
			dock.append(ring, narration, exit);
			exit.style.cssText += exitCircle(26);
			setProgress = (c, t) => {
				if (!(t > 0)) return;
				const pct = Math.max(0, Math.min(100, Math.round((c / t) * 100)));
				ring.style.background = `conic-gradient(var(--vt-accent) ${pct}%, rgba(255,255,255,.18) 0)`;
				label.textContent = `${c}/${t}`;
			};
			layout = (bounds, layerRect) => {
				seat(dock, bounds, layerRect, inset);
				dock.style.maxWidth = `${Math.max(120, Math.min(380, bounds.width * 0.9))}px`;
			};
		} else {
			// Responsive: near-full-width on a phone, a centered pill capped at 680px on a wide
			// screen (so a desktop host doesn't get a bar stretched across 1400px). One dock, both.
			//
			// With the tour's buttons its height has a floor: three lines of text on an upright phone, where most lines are
			// two or three long, and one row of buttons elsewhere. So it stays one size from line to line, and the buttons are
			// pinned to the edge the bar stands on: when a line is longer than that, the bar grows away from them.
			dock.style.cssText =
				`position:absolute;box-sizing:border-box;left:50%;transform:translateX(-50%);${edge};z-index:10;width:calc(100% - 2 * ${SIDES});max-width:680px;` +
				`display:flex;border-radius:var(--vt-caption-radius);${barShape(controls)}${glass}` +
				'pointer-events:none;opacity:0;transition:opacity .3s ease;';
			const words = barWords(doc, narration, setButtons);
			dock.append(words.el, exit);
			exit.style.cssText += exitCircle(27);
			setPaused = words.setPaused;
			const toEdge = () => pinButtons(dock, top, controls);
			toEdge();
			dock.classList.toggle('vetrina-bar', !!controls); // its height and the buttons' arrangement: `ensureDefaultTokens`
			const moveTo = setSide;
			setSide = (side) => {
				moveTo?.(side);
				toEdge();
			};
			layout = (bounds, layerRect) => {
				seat(dock, bounds, layerRect, inset);
				// `100vw` was the bug the containment probe found: a bar sized to the WINDOW is
				// 704px of caption inside a 642px app, hanging 31px off each side. The width is the
				// box the tour runs in, less the room at its sides.
				//
				// The dock declares its own `box-sizing: border-box` rather than doing the padding
				// arithmetic here. Subtracting the padding by hand assumed content-box, and
				// `* { box-sizing: border-box }` is the most common reset there is — in a library
				// whose whole point is dropping into an arbitrary host, that assumption cost 24px
				// of width and doubled the gutter wherever it was wrong.
				dock.style.width = `max(96px, ${bounds.width}px - 2 * ${SIDES})`;
			};
		}
	}

	setNarration(''); // start on the hint
	return { dock, narration, setNarration, setPaused, setProgress, layout, place, reveal, occludes, setSide };
}

/** A press on the tour's own buttons ends here. An open menu listens on the document for a press or a focus outside
 *  itself and would close under the lesson that is teaching it. */
export function keepPressesIn(layer: HTMLElement, controls?: StageControls): void {
	if (!controls) return;
	for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'focusin', 'focusout', 'keydown', 'keyup']) layer.addEventListener(t, (e) => e.stopPropagation());
}

/** A bar that leaves from under a finger takes the press with it: the browser sends the click to what is there now. So
 *  while one of its buttons is pressed, and until the click that follows, `held` is true; then `free` runs. */
function holdWhilePressed(dock: HTMLElement, free: () => void): { held: () => boolean; end: () => void } {
	const buttons = dock.querySelector('.vetrina-controls');
	let pressed = false;
	let letGo = 0;
	const releaseIn = (ms: number): void => {
		window.clearTimeout(letGo);
		letGo = window.setTimeout(() => {
			if (!pressed) return;
			pressed = false;
			free();
		}, ms);
	};
	const onLifted = (): void => {
		if (pressed) releaseIn(CLICK_DUE_MS);
	};
	const life = new AbortController();
	const listen = { capture: true, signal: life.signal };
	buttons?.addEventListener(
		'pointerdown',
		() => {
			pressed = true;
			releaseIn(8000); // in case the finger is lifted where nobody tells us
		},
		listen,
	);
	buttons?.addEventListener('click', () => releaseIn(0), listen);
	window.addEventListener('pointerup', onLifted, listen);
	window.addEventListener('pointercancel', onLifted, listen);
	return {
		held: () => pressed,
		end: () => {
			window.clearTimeout(letGo);
			life.abort();
		},
	};
}

/** How far the bar keeps from the app's own controls. */
const GAP = 12;
const meets = (a: RectLike, b: RectLike, by = 0): boolean => Math.min(r2(a).right, r2(b).right) - Math.max(a.left, b.left) > 1 && Math.min(r2(a).bottom, r2(b).bottom) - Math.max(a.top, b.top) > 1 - by;

/** Where a bar stands. Each time the cursor aims: at its usual edge if the target is clear there, else at the other one,
 *  else right down on the bottom edge. At an edge it stands beyond the controls the app named (`theme.keepClear`), unless
 *  that is more than a quarter of the window away. They stay put, and so does the bar. */
export function placeBar(o: BarPlace): BarPlacer {
	const { dock, placement } = o;
	let side: Side = placement;
	let shift = '';
	const finger = holdWhilePressed(dock, stepAside);
	/** How much of `aim` the bar covers where it stands now. Touching edges do not count: a target scrolled clear of the
	 *  bar ends exactly there. */
	const covers = (aim: RectLike, pointedAt: boolean): number => {
		const box = o.occludes();
		if (!box || !meets(box, aim)) return 0;
		const wide = Math.min(r2(box).right, r2(aim).right) - Math.max(box.left, aim.left);
		const high = Math.min(r2(box).bottom, r2(aim).bottom) - Math.max(box.top, aim.top);
		const p = o.aimAt(aim);
		const onPoint = pointedAt && p.x >= box.left && p.x <= r2(box).right && p.y >= box.top && p.y <= r2(box).bottom;
		return wide * high + (onPoint ? 1e9 : 0);
	};
	const stand = (at: Side, own: RectLike[]): void => {
		o.setSide?.(at);
		dock.style.translate = '';
		o.relayout();
		const from = o.occludes();
		if (at === 'low' || !from) return;
		let by = 0;
		for (let n = 0; n <= own.length; n++) {
			const box = { ...from, top: from.top + by };
			const hit = own.find((r) => meets(box, r, GAP));
			if (!hit) break;
			by = (at === 'top' ? r2(hit).bottom + GAP : hit.top - GAP - from.height) - from.top;
		}
		// Past a quarter of the window the bar would be in the middle of the work.
		if (by && Math.abs(by) <= window.innerHeight / 4) dock.style.translate = `0 ${by}px`;
	};
	/** Try each place in turn and measure it there, all before the browser paints. */
	function stepAside(): void {
		if (finger.held() || !o.setSide) return;
		const aim = o.aim();
		const own = [...(o.keepClear?.() ?? [])].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
		let best: Side = placement;
		let least = Number.POSITIVE_INFINITY;
		for (const at of placesFrom(placement)) {
			stand(at, own);
			// What the tour points at weighs far more than the app's own controls.
			const cost = (aim ? covers(aim, true) * 1e6 : 0) + own.reduce((sum, r) => sum + covers(r, false), 0);
			if (cost < least) [best, least] = [at, cost];
			if (!cost) break;
		}
		stand(best, own);
		const stayed = best === side && dock.style.translate === shift;
		side = best;
		shift = dock.style.translate;
		o.onMoved();
		if (stayed) return;
		// It arrives as itself in the new place. No slide: that would cross the very thing it is clearing.
		if (!o.still) dock.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
	}
	return { side: () => side, stepAside, end: finger.end };
}
