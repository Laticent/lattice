import * as React from 'react';

// The Studio adapts its layout across three first-class widths (CLAUDE.md Quality
// Bar): desktop (~1440), tablet (~820), mobile (~390). At desktop the Mastro
// and Inspector are persistent grid columns; below 1100 they become slide-in
// sheets and the body drops a column; below 700 the body is a single swappable
// Edit/Preview pane. matchMedia drives the switch (the island is client:only, so
// `window` always exists at render; tests polyfill matchMedia → 'desktop').
export type Breakpoint = 'desktop' | 'tablet' | 'mobile';

/**
 * The breakpoint the viewport is at RIGHT NOW, read straight from the media queries. The hook
 * below renders this value, but only after a `change` event and a React commit; a caller that
 * must know whether the rendered layout has caught up with the viewport (the Studio's
 * preview-rect persistence at `pagehide`) compares the two.
 */
export function readBreakpoint(): Breakpoint {
	if (typeof window === 'undefined' || !window.matchMedia) return 'desktop';
	if (window.matchMedia('(max-width: 699px)').matches) return 'mobile';
	if (window.matchMedia('(max-width: 1099px)').matches) return 'tablet';
	return 'desktop';
}

/** Hear when any of `queries` changes. */
function onMedia(queries: readonly string[], tell: () => void): () => void {
	if (typeof window === 'undefined' || !window.matchMedia) return () => {};
	const lists = queries.map((q) => window.matchMedia(q));
	for (const mq of lists) mq.addEventListener('change', tell);
	return () => {
		for (const mq of lists) mq.removeEventListener('change', tell);
	};
}

// READ AT EVERY RENDER, not kept in a state (#4792). A phone turned sideways changes its width and its orientation at once, and the browser
// tells of the two one after the other. Two states then gave one render in between with a new width and the old turn: a phone laid out as a
// tablet. Read at the render, both are of the same moment.
const onWidth = (tell: () => void) => onMedia(['(max-width: 699px)', '(max-width: 1099px)'], tell);

export function useBreakpoint(): Breakpoint {
	return React.useSyncExternalStore(onWidth, readBreakpoint, () => 'desktop');
}

/**
 * Does this device have a real POINTER — a mouse or trackpad, with hover?
 *
 * The question is about INPUT capability, not screen size, so it must not be
 * derived from a width breakpoint: a large tablet is `desktop`-wide and still has
 * no mouse. Use it to gate behavior that is free with a pointer but costly with a
 * touchscreen — above all, taking keyboard FOCUS: on a tablet, focusing a text
 * editor raises the software keyboard, which covers half the screen and has to be
 * dismissed by hand. Doing that on every slide selection makes navigation feel
 * heavy (#1301 review). The same `(hover: hover) and (pointer: fine)` query already
 * gates Compose's floating selection bar, so this is one idiom, not a second one.
 *
 * Not a hook: callers ask at the moment of the action, and the answer cannot change
 * between a pointer event and its handler.
 */
export function hasFinePointer(): boolean {
	return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

// A phone held in LANDSCAPE is the one viewport the width-based breakpoints can't
// serve: it's wide (~844–932px → the two-pane 'tablet' layout) but only ~360–430px
// TALL, so the editor|preview split is already cramped and the software keyboard
// buries the caret the moment you type (there's nowhere for it to go). This detects
// that state — landscape, short, touch — so the Studio can lock it to a full-bleed
// PREVIEW (no editor, so no keyboard). The `max-height: 500px` + `orientation:
// landscape` + `pointer: coarse` triad is the SAME signal the Present surface already
// used for landscape phones (`@media (orientation: landscape) and
// (max-height: 500px)`); `pointer: coarse` additionally excludes a short desktop
// window. A small tablet in landscape (iPad mini ~744px tall) clears max-height and
// keeps the full layout. Width-independent by design: the phone's landscape WIDTH
// varies (667–932px) but its landscape HEIGHT is reliably ≤ ~430px.
export const LANDSCAPE_PHONE_QUERY = '(orientation: landscape) and (max-height: 500px) and (pointer: coarse)';

/** The landscape-phone state RIGHT NOW — see `readBreakpoint` for why a caller wants it raw. */
export function readLandscapePhone(): boolean {
	if (typeof window === 'undefined' || !window.matchMedia) return false;
	return window.matchMedia(LANDSCAPE_PHONE_QUERY).matches;
}

const onTurn = (tell: () => void) => onMedia([LANDSCAPE_PHONE_QUERY], tell);

export function useLandscapePhone(): boolean {
	return React.useSyncExternalStore(onTurn, readLandscapePhone, () => false);
}

/** The same state for the Playground, which then hides its toolbar and editor (playground.css has this query, word for
 *  word). An upright phone must not match, or there is no way to get them back: one whose window is cut short by a split
 *  screen or a keyboard is wider than tall too, but not this wide. The smallest phone held sideways is 568px. An unfolded
 *  phone in split screen (673x420) does match: it gets the whole slide, and its tools when it has the full screen. */
export const PLAYGROUND_SIDEWAYS_QUERY = `(min-width: 560px) and ${LANDSCAPE_PHONE_QUERY}`;
const onPlaygroundTurn = (tell: () => void) => onMedia([PLAYGROUND_SIDEWAYS_QUERY], tell);
const readPlaygroundSideways = () => window.matchMedia?.(PLAYGROUND_SIDEWAYS_QUERY).matches ?? false;
export function usePlaygroundSideways(): boolean {
	return React.useSyncExternalStore(onPlaygroundTurn, readPlaygroundSideways, () => false);
}

// The scope rail shows icon + caption at 72px, but at the NARROW end of desktop
// (1100–1160px) that column can't share the row with an open Mastro + Inspector
// without breaking the split's zero-void invariant (#721: pair-space ≥ 2×minB =
// 560px). In that band the rail falls back to 48px icons (when shown) and folds away
// entirely when both panels are open — a display override, not a preference change.
// 1160 is the width at which the 72px rail + both panels first meets pair-space=560.
export function useNarrowDesktop(): boolean {
	const read = React.useCallback((): boolean => {
		if (typeof window === 'undefined' || !window.matchMedia) return false;
		return window.matchMedia('(min-width: 1100px) and (max-width: 1160px)').matches;
	}, []);

	const [narrow, setNarrow] = React.useState<boolean>(read);

	React.useEffect(() => {
		const mq = window.matchMedia('(min-width: 1100px) and (max-width: 1160px)');
		const update = () => setNarrow(mq.matches);
		update();
		mq.addEventListener('change', update);
		return () => mq.removeEventListener('change', update);
	}, []);

	return narrow;
}

/**
 * True on a PHONE — narrow, or a landscape phone (wide but ~400px tall).
 *
 * Lived privately in `components/ui/panel.tsx` while `PanelSheet` was its only
 * consumer. It stopped being the only one when the off-Studio sheets adopted the
 * back-gesture guard, and four copies of `bp === 'mobile' || landscape` is exactly
 * how the app ended up with five ad-hoc height rules (#1211).
 */
export function useIsPhone(): boolean {
	const bp = useBreakpoint();
	const landscape = useLandscapePhone();
	return bp === 'mobile' || landscape;
}
