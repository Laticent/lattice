// THE DOCK WITH NOTHING IN IT, and the shape every dock has.
//
// `tools/build-guide-player.js` puts this file in the place of `dock.ts`. The Guide in an exported page is a pointer
// layer and never shows a caption, so the page does not carry the bar, its buttons and the styles nobody will see.
// That is why it exports everything `dock.ts` gives the stage (`guide-player.test.ts` holds the two lists equal).

import type { RectLike } from './rect.js';

/** The chrome of a run that holds stray input (`takeover.onStray: 'pause' | 'ignore'`): a labeled Stop in place of
 *  the bare ✕, and Pause or Play when the run can pause. */
export interface StageControls {
	onPause?: () => void;
	onContinue: () => void;
}

export type Side = 'top' | 'bottom' | 'low';
export type CaptionStyle = 'bar' | 'split' | 'scrim' | 'progress' | 'cursor' | 'none';
export interface BuiltDock {
	dock: HTMLElement;
	narration: HTMLElement;
	setNarration: (text: string) => void;
	/** Turn Pause into Play, and back. `help`: say under the caption what the buttons do. Present only when the run holds stray input. */
	setPaused?: (on: boolean, canContinue: boolean, help?: boolean) => HTMLElement | null;
	setProgress: (current: number, total: number) => void;
	/** Position the dock's caption inside `bounds` (viewport coordinates). Every EDGE style
	 *  needs this the moment `bounds` is the host's box rather than the viewport: the bar was
	 *  sized `calc(100vw - 24px)`, which is 704px of caption inside a 640px app — measured, in
	 *  a real Chromium, before this existed. */
	layout: (bounds: RectLike, layer: RectLike) => void;
	/** CURSOR style only: put the caption bubble next to `(x, y)`, out of `avoid`'s way, inside
	 *  `bounds`. Undefined for every edge style, which has nowhere to move to. */
	place?: (x: number, y: number, avoid: RectLike | null, bounds: RectLike, layer: RectLike) => void;
	/** CURSOR style only: show or hide the BUBBLE — never the dock, which carries Exit. */
	reveal?: (visible: boolean, instant: boolean) => void;
	/** The band of the viewport this style actually PAINTS OVER, in viewport coordinates —
	 *  what a reveal has to leave clear so the thing being revealed does not land underneath
	 *  the tour's own caption. Undefined means "nothing worth clearing".
	 *
	 *  It is measured, not derived from the style constants, because the painted box is what
	 *  matters and it changes with the text: a three-line beat in a `bar` is taller than a
	 *  one-line one. `scrim` is the case that forced this to exist — a 230px gradient reaching
	 *  90% opacity at the bottom edge, over whatever the host is doing underneath.
	 *
	 *  `cursor` deliberately declares nothing: its whole design is to place the bubble OUT of
	 *  the way of the thing being pointed at (`placeBubble`), and its only fixed chrome is a
	 *  32px corner chip. Making a reveal dodge that would move the page for nothing.
	 *
	 *  REQUIRED, for the same reason `layout` is (see its note): an optional member lets a NEW
	 *  caption style compile without saying what it covers, and a style that covers something
	 *  silently IS the defect this field exists to close. Say `() => null` out loud instead.
	 *
	 *  It is a CONSERVATIVE band, not a paint mask. For an edge dock the box is the dock's, and
	 *  the published inset runs from the window's edge up to it — so it includes the ~78px
	 *  transparent gutter the dock is seated above (123px published for a ~45px `bar`). That
	 *  over-reserves rather than under-reserves, which is the right direction, but it is why this
	 *  is "the band a reveal must stay clear of" and not "the pixels this style paints".
	 *
	 *  IT IS NO LONGER PURELY VERTICAL. The rect's `left`/`width` used to be read by nothing, so a
	 *  centered `progress` pill 380px wide reported a full-width band and every reveal whose target
	 *  sat in the 1060px beside it on a 1440px window scrolled the page for nothing. `chromeInset`
	 *  now carries the horizontal extent too — see its note, and
	 *  `engineering/decisions/2026-09-14-the-band-is-a-rect.md`. Nothing changed about what a style
	 *  has to RETURN: every one of them already handed back a full rect. */
	occludes: () => RectLike | null;
	/** Stand an edge bar here: at an edge, or (`low`) right down on the bottom one. Absent for a style that is not one
	 *  box against an edge. */
	setSide?: (side: Side) => void;
}

/** What the placing of a bar needs to know of its stage. */
export interface BarPlace {
	dock: HTMLElement;
	placement: 'top' | 'bottom';
	occludes: () => RectLike | null;
	setSide: BuiltDock['setSide'];
	relayout: () => void;
	/** What the cursor points at, and the point it stands on there. */
	aim: () => RectLike | null;
	aimAt: (r: RectLike) => { x: number; y: number };
	keepClear: (() => Iterable<Element>) | undefined;
	still: boolean;
	onMoved: () => void;
}
export interface BarPlacer {
	side: () => Side;
	stepAside: () => void;
	end: () => void;
}

// 'none' — a bare POINTER LAYER for a host that owns its own chrome and its own exit (the
// Guide rung). An empty, zero-size, inert node keeps every dock-shaped call site
// (`say`, the fade-in, `contains`, `emphasizeCaption`'s rect guard) working unchanged
// rather than sprinkling null checks through the stage. It is deliberately NOT in the
// accessibility tree: an empty live region announcing nothing is worse than no live region.
export function bareDock(doc: Document): BuiltDock {
	const dock = doc.createElement('div');
	dock.className = 'vetrina-caption';
	dock.setAttribute('aria-hidden', 'true');
	dock.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
	const narration = doc.createElement('span');
	dock.appendChild(narration);
	return { dock, narration, setNarration: () => {}, setProgress: () => {}, layout: () => {}, occludes: () => null };
}

export const buildDock = (doc: Document, ..._captioned: unknown[]): BuiltDock => bareDock(doc);
export const PAUSED = '';
export const keepPressesIn = (_layer: HTMLElement, _controls?: StageControls): void => {};
export const placeBar = (o: BarPlace): BarPlacer => ({ side: () => o.placement, stepAside: () => {}, end: () => {} });
