// Vetrina — THEMING: the JS convenience over the first-class `--vt-*` CSS token contract.
// A host can theme entirely in CSS (style the tokens; light/dark rides its own cascade —
// the stage layer inherits from :root). This module is the zero-CSS convenience: pass a
// `Theme` object of VALUES and Vetrina writes the tokens for you.
//
// Colors are VALIDATED (the human-not-machine tenet applied to color):
//   - no exfiltration sink: `url(` / `image(` / control chars are REJECTED (corrected I4).
//   - legibility floor: a light/same-hue `accent` can't render the cursor invisible - the
//     cue co-stroke adapts to CONTRAST with the accent (not always white).

export type Color = string;
export type VtToken =
	| 'accent'
	| 'cursorFill'
	| 'cursorStroke'
	| 'captionBg'
	| 'captionInk'
	| 'captionHint'
	| 'captionScrim'
	| 'ringHalo'
	| 'glowHalo'
	| 'tickHalo'
	| 'exitBg'
	| 'exitInk';

export interface Theme {
	/** Brand hue -> --vt-accent (validated; the co-stroke adapts so it can't go invisible). */
	accent?: Color;
	/** Curated, guaranteed-followable pacing (default 'moderate'). Not a free numeric. */
	speed?: 'slow' | 'moderate' | 'fast';
	/** Curated cursor SHAPE (default 'arrow'). */
	pointer?: 'arrow' | 'ring' | 'dot';
	/** Which edge the narration dock sits at (default 'bottom'). A curated choice, not a
	 *  free coordinate; shape (corner radius) is the CSS `--vt-caption-radius` token. */
	placement?: 'top' | 'bottom';
	/** The app's own controls along its edges: a header, a button that floats over the page. The bar stands beyond them,
	 *  unless that is more than a quarter of the window away. What the tour points at comes first. Asked each time the cursor aims. */
	keepClear?: () => Iterable<Element>;
	/** The narration dock STYLE — a curated set, not free CSS (default 'bar'):
	 *   - 'bar'      full-width caption bar, Exit as an icon (the safe, universal default);
	 *   - 'split'    a clean text-only caption + a separate Exit chip in the corner;
	 *   - 'scrim'    no box — a film-subtitle over a soft gradient (most premium; best over
	 *                busy/dark content, which is why the Studio demo opts into it);
	 *   - 'progress' the bar with a beat-progress ring in place of the live dot.
	 *   - 'none'     NO DOCK AT ALL — see the warning below.
 *
 *  Exit stays reachable in every style but 'none' (an icon button, always inside
 *  `.vetrina-caption`).
 *
 *  'none' is for a host driving the stage as a bare POINTER LAYER: no beats, no narration, no
 *  `awaitUser`, and the host's own chrome owning the exit. Feybon's Guide rung is the case it
 *  exists for — a cursor that points at what a narrator is currently saying, inside a Present
 *  overlay that already has its own controls, where a second Exit button and a "click anywhere
 *  to take over" hint would be chrome competing with chrome. Do NOT use it for a walkthrough:
 *  with no dock there is no Exit, and stranding a viewer inside a running tour is the one thing
 *  this library will not do. */
	caption?: 'bar' | 'split' | 'scrim' | 'progress' | 'cursor' | 'none';
	/** What box the tour's chrome is confined to (default 'viewport').
	 *
	 *  `'host'` keeps every caption — and the cursor-anchored bubble in particular — inside the
	 *  `root` element the walkthrough drives, instead of inside the window. Reach for it when the
	 *  tour runs in a PANE of a larger page: a caption bar spanning the whole window for a demo
	 *  confined to one panel is chrome about the wrong thing.
	 *
	 *  It is a CLAMPING box, not a containing block: the overlay layer stays `position: fixed`
	 *  and click-through, and only the chrome's geometry is measured against `root`. That
	 *  distinction is deliberate — making the layer a child of the host would put the tour inside
	 *  the host's own stacking, overflow and transform context, which is where an overlay goes to
	 *  get clipped. Nothing about the host's CSS has to change. */
	bounds?: 'viewport' | 'host';
	/** Which pacing model the run spends its time by (see ./pacing).
	 *
	 *  **Defaults to `'legacy'`** — the five hand-tuned literals this library shipped before the
	 *  model existed — so adding the model changes no tour that does not ask for it. That is not
	 *  a verdict on the model: `'grounded'` is the better set of numbers and every one of them is
	 *  sourced. It is that switching costs +21% run length on a measured tour, and the six
	 *  long-running galleries were paced by eye against the old numbers, so flipping the default
	 *  is a re-tune with a review attached rather than a default.
	 *
	 *  Opt in per run, and compare the two on one surface in one session — a pacing change that
	 *  cannot be A/B'd is a matter of taste, and taste is not evidence. */
	pacing?: 'grounded' | 'legacy';
	/** How to honor motion preference (default 'system'):
	 *   - 'system'  read `prefers-reduced-motion`: reduce → 'legible', else → 'full';
	 *   - 'full'    play everything, ignore the OS preference;
	 *   - 'legible' suppress VESTIBULAR motion (cursor glides, expanding rings, the orbit
	 *               circle, the translate/rotate wave, drag sweeps) but KEEP the content
	 *               cadence a viewer reads by — the typing reveal, caption cross-fades, and
	 *               full reading settles — plus a motion-safe in-place greeting;
	 *   - 'still'   collapse EVERYTHING to instant (the maximal-suppression escape hatch).
	 *  The default resolves a reduced-motion device to 'legible', never 'still': WCAG 2.3.3 /
	 *  Apple HIG target vestibular triggers (sweeps, parallax, spin, zoom), not typing or a
	 *  cross-fade — so the demo stays watchable instead of flashing past in an instant blur. */
	motion?: 'full' | 'legible' | 'still' | 'system';
	/** How much HAND is in the cursor's travel, 0..2 (default 1; 0 = the straight, perfectly
	 *  smooth glide this library shipped before).
	 *
	 *  A pointer that travels a straight line at a symmetric ease reads as a machine, because a
	 *  hand does neither: it bows its path into an arc, it overshoots-and-corrects rather than
	 *  arriving exactly, and it carries a physiological tremor the whole way. `hand` scales all
	 *  three; see `stage.ts` § "The hand". Suppressed entirely under the `legible` and `still`
	 *  motion tiers — a wobble is vestibular motion, and a viewer who asked for less of that did
	 *  not ask for a more realistic version of it. */
	hand?: number;
	/** Silence a cue (never replace one with a callback). The four DEICTIC cues are here for the
	 *  same reason `circle` is: a host that wants the cursor's TRAVEL as guidance but not the ink
	 *  drawn over its content should be able to say so without giving up the gesture API. */
	cues?: Partial<Record<'anticipate' | 'press' | 'circle' | 'intro' | 'underline' | 'wash' | 'bracket' | 'tap', false>>;
	/** Escape hatch: set any --vt-* token value directly, in JS. */
	tokens?: Partial<Record<VtToken, Color>>;
	/** Where the overlay mounts (default: the root's document body). */
	portalRoot?: HTMLElement;
	/** Stacking context for hosts that go higher than the default. */
	zIndex?: number;
}

/** What the stage consumes - a Theme resolved to concrete token values + pacing + shape. */
export interface ResolvedTheme {
	tokens: Record<string, string>; // --vt-* -> value
	pace: number; // duration multiplier (slow > 1 > fast)
	pointer: 'arrow' | 'ring' | 'dot';
	placement: 'top' | 'bottom'; // which edge the narration dock sits at
	keepClear: (() => Iterable<Element>) | undefined; // the app's own controls the bar stays off when it can
	caption: 'bar' | 'split' | 'scrim' | 'progress' | 'cursor' | 'none'; // the narration dock style ('none' = pointer layer only)
	bounds: 'viewport' | 'host'; // what box the chrome is clamped to
	speed: 'slow' | 'moderate' | 'fast'; // the preset NAME (pacing needs it; `pace` is only its multiplier)
	pacing: 'grounded' | 'legacy'; // which pacing model the durations come from
	motion: 'full' | 'legible' | 'still' | 'system'; // motion policy; 'system' resolves against the device in the stage
	hand: number; // how much arc + tremor + overshoot the cursor's travel carries (0 = a straight glide)
	silenced: Set<string>; // cue names to skip
}

const TOKEN_VAR: Record<VtToken, string> = {
	accent: '--vt-accent',
	cursorFill: '--vt-cursor-fill',
	cursorStroke: '--vt-cursor-stroke',
	captionBg: '--vt-caption-bg',
	captionInk: '--vt-caption-ink',
	captionHint: '--vt-caption-hint',
	captionScrim: '--vt-caption-scrim',
	ringHalo: '--vt-ring-halo',
	glowHalo: '--vt-glow-halo',
	tickHalo: '--vt-tick-halo',
	exitBg: '--vt-exit-bg',
	exitInk: '--vt-exit-ink',
};
const SPEED_PACE: Record<'slow' | 'moderate' | 'fast', number> = { slow: 1.4, moderate: 1, fast: 0.72 };

// Every function that fetches an address or runs script, spelled as CSS spells it (`image-set(` and `-webkit-image-set(`
// included: `image\(` alone missed them). A function name takes its `(` with no space between, so each is spelled exactly. A color never needs a CSS escape, and an escape spells any of these
// (`u\72l(` is `url(`), so a backslash is refused outright (Segno P5c: both fetched through a `var()` in Chromium).
const SINK_FN = /url\(|image\(|image-set\(|cross-fade\(|src\(|element\(|paint\(|expression\(|\\/i;
/** True if the value carries a non-printable control char (C0/C1) — an injection tell. */
function hasControlChar(v: string): boolean {
	for (let i = 0; i < v.length; i++) {
		const c = v.charCodeAt(i);
		if (c < 32 || (c >= 127 && c < 160)) return true;
	}
	return false;
}
/** Reject a value that could exfiltrate (a url()-accepting sink fetches it), spell one with an escape, or inject control chars. */
function assertSafeColor(v: string): void {
	if (SINK_FN.test(v) || hasControlChar(v)) {
		throw new Error(`vetrina: unsafe color value rejected (url()/image()/control chars): ${JSON.stringify(v)}`);
	}
}

/** Approximate relative luminance (0..1). Returns 0.5 (neutral) for values we can't parse. */
function luminance(c: string): number {
	const m = c.trim().toLowerCase();
	let r = 0;
	let g = 0;
	let b = 0;
	const hex = m.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
	if (hex) {
		let h = hex[1];
		if (h.length === 3)
			h = h
				.split('')
				.map((x) => x + x)
				.join('');
		r = parseInt(h.slice(0, 2), 16);
		g = parseInt(h.slice(2, 4), 16);
		b = parseInt(h.slice(4, 6), 16);
	} else {
		// Anchored ^…$: `m` is a whole trimmed color token, so the match spans it entirely.
		// Anchoring also keeps this linear — an unanchored `rgba?\(([^)]+)\)` re-scans from
		// every `rgb(` occurrence, which is quadratic on a crafted string (CodeQL ReDoS).
		const rgb = m.match(/^rgba?\(([^)]+)\)$/);
		if (!rgb) return 0.5; // named / var() / gradient - the host's concern
		const parts = rgb[1].split(',').map((s) => parseFloat(s));
		r = parts[0] ?? 0;
		g = parts[1] ?? 0;
		b = parts[2] ?? 0;
	}
	const lin = (v: number) => {
		const s = v / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** The legibility floor: pick a co-stroke that contrasts with the accent (F4). */
function contrastInk(accent: string): string {
	return luminance(accent) > 0.6 ? '#0c0e13' : '#ffffff';
}

/** Resolve a `Theme` (validating colors) into concrete tokens + pacing + shape for the stage. */
export function resolveTheme(theme: Theme = {}): ResolvedTheme {
	const tokens: Record<string, string> = {};
	const set = (cssVar: string, v: string) => {
		assertSafeColor(v);
		tokens[cssVar] = v;
	};
	if (theme.accent != null) {
		set('--vt-accent', theme.accent);
		// The cursor BODY tints from the accent too. It MUST be written inline on the SAME
		// layer as --vt-accent: `--vt-cursor-fill`'s default lives on :root (in the @layer),
		// where its `var(--vt-accent)` substitutes :root's accent — an inline accent override
		// on the layer would NOT re-resolve that already-inherited value, leaving the body
		// unthemed while the cues track the accent. Emitting it here (it substitutes the
		// layer's accent) keeps body + cues one color. An explicit tokens.cursorFill wins below.
		tokens['--vt-cursor-fill'] = 'var(--vt-accent)';
		// Adaptive co-stroke so a light or same-hue accent stays legible on any ground.
		const ink = contrastInk(theme.accent);
		tokens['--vt-cursor-stroke'] = ink;
		tokens['--vt-ring-halo'] = ink;
		tokens['--vt-glow-halo'] = ink;
		tokens['--vt-tick-halo'] = ink;
	}
	if (theme.tokens) {
		for (const [k, v] of Object.entries(theme.tokens)) {
			const cssVar = TOKEN_VAR[k as VtToken];
			if (cssVar && v != null) set(cssVar, v); // explicit token override wins over the adaptive default
		}
	}
	return {
		tokens,
		pace: SPEED_PACE[theme.speed ?? 'moderate'],
		pointer: theme.pointer ?? 'arrow',
		placement: theme.placement ?? 'bottom',
		keepClear: theme.keepClear,
		caption: theme.caption ?? 'bar',
		bounds: theme.bounds ?? 'viewport',
		speed: theme.speed ?? 'moderate',
		pacing: theme.pacing ?? 'legacy',
		// 'system' stays symbolic here — the stage resolves it against the live device (matchMedia),
		// keeping the one media read in one testable place.
		motion: theme.motion ?? 'system',
		// Clamped rather than trusted: `hand` scales a per-frame displacement, so a NaN would put
		// the cursor at `NaN px` permanently and a large number would throw it off screen.
		hand: Number.isFinite(theme.hand) ? Math.min(2, Math.max(0, theme.hand as number)) : 1,
		silenced: new Set(
			Object.entries(theme.cues ?? {})
				.filter(([, v]) => v === false)
				.map(([k]) => k),
		),
	};
}
