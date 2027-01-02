// Vetrina — the STAGE: the parent-document theater layer. Everything a viewer SEES
// that isn't the host app itself: a fake cursor that glides between controls, the
// attention cues (anticipation streak + ping, click burst, the gesture vocabulary),
// a narration caption, and the "Live demo" chrome (Exit + take-over hint).
//
// FRAMEWORK-FREE and HOST-AGNOSTIC. A set of position:fixed, pointer-events:none nodes
// over the live app — never inside a preview iframe, never intercepting real input. The
// one exception is the Exit button, which opts back into pointer events.
//
// The cursor is THEATER: it only shows WHERE an action lands. The real state change is
// driven by the host's own setters (the runner's `act`), never by dispatching a synthetic
// event here — that split is what makes take-over unambiguous (I1/I2).
//
// PALETTE-BLIND: every color renders through a `var(--vt-*)` token with a sane default
// (no hex literals baked into a rule the host can't reach). A host themes by styling
// those tokens in CSS (light/dark rides its own cascade — the layer inherits from :root)
// or via the JS `Theme` convenience (theme.ts writes the tokens onto the layer).

import { clockNow, clockOf, onFrame } from './clock.js';
import { swallowLateClick } from './guard.js';
import { CAPTION_FADE_MS, type Pacing, resolvePacing } from './pacing.js';
import type { ResolvedTheme } from './theme.js';

/** A live source of a rectangle in VIEWPORT coordinates — everything the stage needs to
 *  aim at something. Every `HTMLElement` already satisfies it structurally, so this is a
 *  WIDENING of `Target`, not a new dialect: existing element and thunk targets are unchanged.
 *
 *  It exists so a HOST can hand the stage a target the stage itself cannot reach with a
 *  selector — a region inside an iframe, a canvas hit box, a virtualized row — WITHOUT the
 *  library learning anything about that host. The stage never inspects a `RectSource`; it
 *  only asks it, repeatedly, where it currently is. */
export interface RectSource {
	/** Current position + size in the STAGE's viewport coordinates. Called repeatedly (per
	 *  animation frame while a cue is live), so keep it cheap and keep it live. */
	getBoundingClientRect(): DOMRect;
	/** OPTIONAL, and the same shape of widening as `RectSource` itself: both `Element` and
	 *  `Range` already satisfy it, so nothing existing changes.
	 *
	 *  It exists because a bounding box is a LYING rectangle for anything that wraps. A phrase
	 *  running across three lines of a paragraph has three rectangles; its bounding box is the
	 *  whole paragraph's width and names words the phrase does not contain. `wash` paints one
	 *  band per rectangle and `underline` sweeps the line it was given, so a host that can
	 *  answer with more resolution gets a highlighter that follows the words. A host that
	 *  cannot is not penalized — every cue falls back to `getBoundingClientRect()`. */
	getClientRects?(): DOMRectList | DOMRect[];
	/** OPTIONAL, and the stage calls it before every AIM: a `point()`, a drag's pick-up, its
	 *  drop and its snap-back, and a gesture that actually uses its target (`wave` and `shake`
	 *  play at the cursor, and a cue silenced through `theme.cues` draws nothing — neither
	 *  scrolls). Exactly as it does on an element, so a target below the fold is brought into
	 *  view rather than pointed at off-screen. Leave it out and nothing breaks: the cue still
	 *  plays, it just cannot scroll — which is also how a host opts a target OUT (the right
	 *  answer for a region inside a frame the host positions itself). */
	scrollIntoView?(arg?: boolean | ScrollIntoViewOptions): void;
}

export type Target = string | RectSource | (() => RectSource | null);

/** The minimum a rect has to be for the pure geometry helpers below — so `gestureRest` can be
 *  called with a plain object in a test, or with a real `DOMRect` at runtime. */
export interface RectLike {
	left: number;
	top: number;
	width: number;
	height: number;
}

/** Narrow a resolved target to a real element, or null. Duck-typed rather than
 *  `instanceof HTMLElement`: the stage is framework-free and may be handed a node from
 *  another document or realm (a portal, a same-origin frame), where `instanceof` fails. */
export function asElement(src: RectSource | null | undefined): HTMLElement | null {
	return src && (src as unknown as Node).nodeType === 1 ? (src as HTMLElement) : null;
}

/** The cursor's body language — a curated alphabet, each carrying a distinct MEANING.
 *  Extending it is an allowlist edit gated in check-ownership (`SANCTIONED_GESTURES`), which
 *  is where the "what does this one SAY that the others don't" question gets asked.
 *
 *  Two families. The first five are about the TOUR's own state — hello, look-here, it worked,
 *  it failed, careful. The last four are DEICTIC: they name a piece of the host's content the
 *  way a presenter's hand does, and they are chosen by the SHAPE of the thing being named
 *  (`underline` a line, `wash` a phrase, `bracket` a block, `tap` something small); `circle`
 *  belongs to both families, since "look here" is already the right thing to say about a
 *  compact target. */
export type Gesture = 'wave' | 'circle' | 'check' | 'cross' | 'shake' | 'underline' | 'wash' | 'bracket' | 'tap' | 'trace' | 'encircle' | 'connect';

export interface GestureOptions {
	/** Emphasis. `'notable'` draws heavier ink and holds it longer — for when the HOST knows
	 *  this one matters more than the last one. Default `'quiet'`. */
	strength?: 'quiet' | 'notable';
	/** Keep the CURSOR — and the ring/bracket ink — this many px clear of the target's box.
	 *  Default `0`, so every call written before this existed is byte-identical.
	 *
	 *  It is a real number rather than a boolean because the cursor's footprint is the host's
	 *  business: a stage over a 1:1 app and a stage over a scaled preview want different
	 *  clearances for the same visual result. */
	clearance?: number;
	/** Where the cursor comes to rest when the gesture is done. Default: the gesture's own
	 *  outer end — see `gestureRest`, which is exported precisely so a host can ask what that
	 *  will be and override it when it knows something about what surrounds the target that
	 *  the stage cannot. `null` is the same as omitting it. */
	rest?: Target | null;
	/** How many screen px one px of the host's CONTENT is painted at. Every stroke, gap, pad,
	 *  radius and glow, and the hand, are designed at 1 and multiplied by this, so a cue drawn on a
	 *  slide shown at half size is half as heavy and one shown on a 4K wall is twice as heavy:
	 *  proportional to what it names, whatever the window or the screen. Default `1`, so a tour
	 *  over a 1:1 app is byte-identical. `clearance` is NOT scaled here; the host passes it in
	 *  screen px, already scaled (it knows its own hand). */
	unit?: number;
	/** How far, in screen px, a `circle` ring or a `bracket` box may stand off its target on each
	 *  side before it would cross something the host does not want crossed (a word beside the
	 *  target). Each side's outset is clamped to it, less a small gap, so the edge stops short.
	 *  Absent, or Infinity on a side: no limit, as before. */
	room?: { top: number; right: number; bottom: number; left: number };
}

/** Each side's outset: `out` clamped to the host's `room` less a `gap` (never below 0), and then
 *  even across each axis, so the mark stays centered on what it names. A pill pressed against the
 *  next line on one side and standing 44px off the other read as cutting its own words (owner,
 *  2026-12-18, "Part 01"); a text line box carries space above and below its glyphs, so an even,
 *  tight outset still stands clear of the letters. */
export function sideOutsets(out: number, room: GestureOptions['room'], gap: number): { top: number; right: number; bottom: number; left: number } {
	const side = (r: number | undefined) => (r !== undefined && Number.isFinite(r) ? Math.max(0, Math.min(out, r - gap)) : out);
	const v = Math.min(side(room?.top), side(room?.bottom));
	const h = Math.min(side(room?.left), side(room?.right));
	return { top: v, right: h, bottom: v, left: h };
}

/** The ink's unit from a gesture's options: a positive finite `unit`, else 1. */
export function unitOf(o?: { unit?: number }): number {
	const u = o?.unit;
	return typeof u === 'number' && Number.isFinite(u) && u > 0 ? u : 1;
}

/** THE HAND'S SCALE for an ink unit. The hand follows the content's scale like the ink does,
 *  except that it never shrinks below `HAND_MIN` of its 28px design size: below ~17px an arrow
 *  stops reading as a hand on a phone. A host that predicts where the hand rests asks this, so
 *  its keep-out and the hand the stage draws are the same size. */
export const HAND_MIN = 0.6;
export function handScale(unit: number): number {
	return Math.max(Number.isFinite(unit) && unit > 0 ? unit : 1, HAND_MIN);
}

/**
 * A sizer for the hand: called with a gesture's ink unit, it sizes the cursor's box and glyph to
 * `handScale(unit)`. The hand is sized by its BOX and its glyph, not a transform, because every
 * cursor animation writes `transform`. The glyph scales from its own declared size, so at unit 1
 * nothing is written and the hand is exactly what it was.
 */
function handSizer(cursor: HTMLElement): (unit: number) => void {
	const glyph = cursor.querySelector('svg');
	const gw = Number(glyph?.getAttribute('width'));
	const gh = Number(glyph?.getAttribute('height'));
	const scalesGlyph = !!glyph && gw > 0 && gh > 0;
	let at = 1;
	return (unit) => {
		const h = handScale(unit);
		if (h === at) return;
		at = h;
		cursor.style.width = cursor.style.height = `${28 * h}px`;
		if (!scalesGlyph) return;
		(glyph as SVGElement).style.width = `${gw * h}px`;
		(glyph as SVGElement).style.height = `${gh * h}px`;
	};
}

export interface DragHandle {
	/** Release/settle the dragged item at `to` (call on `act` success). */
	drop(signal?: AbortSignal): Promise<void>;
	/** Snap the item back to `from` (call on `act` failure) — the honest "it didn't happen". */
	snapBack(signal?: AbortSignal): Promise<void>;
}

export interface Stage {
	/** Narration text in the dock (textContent only). '' reverts to the take-over hint — the
	 *  dock stays up so Exit is always reachable; the narration cross-fades on change. */
	say(text: string): void;
	/** Report beat progress (current of total). OPTIONAL — only the `caption:'progress'` style
	 *  renders it (a beat ring); every other style ignores it, and a raw Walkthrough that never
	 *  reports leaves the ring empty. The storyboard interpreter feeds it (taught beats only). */
	progress?(current: number, total: number): void;
	/** Anticipation cue toward a target, then an eased glide to it. Null target = no-op. */
	point(target: Target, signal?: AbortSignal): Promise<void>;
	/** Click burst at the cursor's current position (theater; pair with a real `act`). */
	press(signal?: AbortSignal): Promise<void>;
	/** Demonstrate a move (mechanic): glide pick-up → hold at `to`. The caller gates the drop
	 *  on the real `act` (drop on success, snapBack on failure) so the theater never lies. */
	drag(from: Target, to: Target, signal?: AbortSignal): Promise<DragHandle>;
	/** Body language (§6.1). `circle` and the four DEICTIC gestures need a target; the rest play
	 *  at the cursor or a target. `opts` is emphasis + clearance + an explicit rest. */
	gesture(kind: Gesture, target?: Target, signal?: AbortSignal, opts?: GestureOptions): Promise<void>;
	/** Opening flourish: the cursor materializes at center + waves hello (once per run). */
	intro(signal?: AbortSignal): Promise<void>;
	/** TEACHING cue: draw the eye to the narration — the cursor dips to the dock edge and the
	 *  caption words pulse ("look here, read this"). The storyboard's `read` beat calls this, then
	 *  dwells `readMs()`. Pulse is opacity/glow-based, so it plays under 'legible'; the cursor dip
	 *  teleports when vestibular motion is suppressed. */
	emphasizeCaption(signal?: AbortSignal): Promise<void>;
	/** Resolve a Target to an ELEMENT. Selectors are ROOT-scoped; pass a thunk for portals.
	 *  A `RectSource` that is not an element (a host's cross-frame provider) resolves to null
	 *  here — it has no element to hand back — while still being a valid target for every cue. */
	resolve(target: Target): HTMLElement | null;
	/** True when VESTIBULAR motion is suppressed (the 'legible' and 'still' tiers) — glides
	 *  teleport, sweeps/rings/orbit/wave-translate are skipped. Content cadence is unaffected. */
	readonly reduced: boolean;
	/** True ONLY in the 'still' tier — CONTENT cadence collapses too: the runner sets typed text
	 *  at once (no reveal) and settles run short. 'legible' keeps the reveal, so this stays false. */
	readonly still: boolean;
	/** Pacing multiplier from the theme's speed — storyboard settle + typing cadence scale by it. */
	readonly pace: number;
	/** Show or hide the CURSOR, without tearing the stage down.
	 *
	 *  For a host that points at something it does not always have: a cue whose target cannot be
	 *  resolved leaves the cursor parked on whatever it pointed at LAST, which reads as a
	 *  confident claim about an unrelated thing — worse than not pointing at all. Hiding is the
	 *  honest state, and it has to be reversible within one run, so it is not `destroy()`.
	 *
	 *  The DOCK is deliberately unaffected: Exit must stay reachable at all times (I4), so this
	 *  hides the pointer and nothing else. Idempotent. */
	setCursorVisible(visible: boolean): void;
	/** Mark the host as PERFORMING, so the `caption:'cursor'` bubble steps aside.
	 *
	 *  The stage brackets its own verbs (point / press / drag / gesture) automatically; this is
	 *  for the one action it does not own — the runner's typing reveal, which lands text through
	 *  the HOST's setters and never touches the stage. Reference-counted, so nesting is safe.
	 *  A no-op in every caption style but `'cursor'`. */
	busy?(on: boolean): void;
	/** Tell the stage the words are being SPOKEN, not just shown.
	 *
	 *  It changes exactly one behavior and it is not cosmetic: a voiced caption does NOT step
	 *  aside during the action. Silent, the caption and the action compete for one pair of eyes;
	 *  voiced, the ear has the words and the eyes are free — and blanking a subtitle mid-sentence
	 *  is a regression for the viewer who is reading it because they cannot hear it. */
	setVoiced?(voiced: boolean): void;
	/** How long the cursor would need to REACH `target` from where it is now — the register beat
	 *  plus the Fitts travel, at this run's pace.
	 *
	 *  It exists so a word-cued action can start EARLY enough to land on its word: a presenter's
	 *  hand is already moving before they say the thing. Returns 0 for a target that will not
	 *  resolve. */
	leadMs?(target: Target): number;
	/** Where `target` sits across the viewport, -1 (left edge) … 1 (right edge), or null when it
	 *  will not resolve. The storyboard hands this to `Narrator.setPan` so the voice leans toward
	 *  what the cursor is about to point at. */
	panOf?(target: Target): number | null;
	/** PIN the caption visible for a beat, overriding the step-aside.
	 *
	 *  For the one beat where the caption is not competing with the action but TIMING it: a word
	 *  cue (`Step.at`) with no voice. The step-aside exists because a silent caption and the
	 *  action want the same eye — but when the caption is the thing being followed to the word,
	 *  hiding it removes the instruction at the exact moment it is being carried out. Measured on
	 *  the prototype: the click landed at 20.2s and "Now click Publish…" appeared at 21.1s.
	 *
	 *  Not reference-counted: holds do not nest the way `busy()` does, so a beat holds or it does
	 *  not. The storyboard clears it at the top of every beat AND when the walkthrough ends; an
	 *  aborted run is covered by teardown instead, since `destroy()` no-ops every method here.
	 *  Because that clear is unconditional, a HOST that pins the caption around a composed
	 *  storyboard will find its pin dropped at the first beat — pin around the run, not through
	 *  one. */
	holdCaption?(on: boolean): void;
	/** Take the caption down — the line has been read, and there is nothing to say until the
	 *  next one.
	 *
	 *  Distinct from `say('')`, which reverts the dock to the take-over hint: this leaves the
	 *  words in place (so the live region does not re-announce anything) and only stops SHOWING
	 *  them. Inert in every style but `'cursor'`, where the caption is transient by design rather
	 *  than furniture that waits to be replaced. */
	dismissCaption?(): void;
	/** Does this caption get out of the way while the cursor performs?
	 *
	 *  It is a question about PACING, not about looks, which is why the storyboard asks it: a
	 *  caption that vanishes for the action has to have been readable BEFORE the action, or its
	 *  whole reading budget is spent on a hidden box. True only for `caption:'cursor'` with no
	 *  voice — a voiced run keeps the caption up, so it can be read whenever. */
	captionStepsAside?(): boolean;
	/** Show or clear the paused state: the caption reads `note` (or "Paused") and a line said meanwhile waits behind
	 *  it; `canContinue` shows the Play button and `focus` moves the keyboard to it. */
	setPaused?(on: boolean, o?: { note?: string; canContinue?: boolean; focus?: boolean }): void;
	/** True if the event target belongs to the stage's own chrome (the Exit button). */
	contains(node: EventTarget | null): boolean;
	/** Remove every node. Idempotent; all methods no-op afterward (I6 / interleave safety). */
	destroy(): void;
}

/** The chrome of a run that holds stray input (`takeover.onStray: 'pause' | 'ignore'`): a labeled Stop in place of
 *  the bare ✕, and Pause or Play when the run can pause. */
export interface StageControls {
	onPause?: () => void;
	onContinue: () => void;
}

export interface StageOptions {
	/** The host app subtree; string Targets resolve within it (root-scoped — F/D2.1). */
	root: HTMLElement;
	/** Called when the viewer clicks the Exit button. */
	onExit: () => void;
	/** Set by `run()` when the tour keeps stray input from the app. Without it the chrome is the ✕ alone. */
	controls?: StageControls;
	/** Where the overlay mounts (default: the root's document body). Injectable — no hardcode. */
	portalRoot?: HTMLElement;
	/** Stacking context for hosts that go higher than the default. */
	zIndex?: number;
	/** Resolved theme — token values + pace + pointer shape + silenced cues (from theme.ts). */
	theme?: ResolvedTheme;
}

// ── Abort plumbing ───────────────────────────────────────────────────────────

class AbortError extends Error {
	constructor() {
		super('vetrina aborted');
		this.name = 'AbortError';
	}
}
export function isAbortError(e: unknown): boolean {
	return e instanceof Error && e.name === 'AbortError';
}

/** A cancelable sleep — resolves after `ms`, or rejects `AbortError` if `signal` aborts first. Inside a run it
 *  counts the run's own time (./clock): paused, it keeps what it had left. */
export function wait(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) return reject(new AbortError());
		const clock = clockOf(signal);
		let t = 0;
		let left = ms;
		let from = 0;
		const arm = () => {
			from = performance.now();
			t = window.setTimeout(() => {
				off?.();
				signal?.removeEventListener('abort', onAbort);
				resolve();
			}, left);
		};
		const off = clock?.watch((paused) => {
			window.clearTimeout(t);
			if (paused) left = Math.max(0, left - (performance.now() - from));
			else arm();
		});
		const onAbort = () => {
			off?.();
			window.clearTimeout(t);
			reject(new AbortError());
		};
		signal?.addEventListener('abort', onAbort, { once: true });
		if (!clock?.paused) arm();
	});
}

// ── Tokens: palette-blind defaults (the `--vt-*` contract, §9) ────────────────

const TOKEN_DEFAULTS: Record<string, string> = {
	'--vt-accent': '#2b6ef2',
	'--vt-cursor-fill': 'var(--vt-accent)',
	'--vt-cursor-stroke': '#ffffff',
	// The narration dock. `-bg` is deliberately translucent (+ a backdrop blur) so the deck
	// ghosts through instead of being hidden; `-radius` is the corner shape of the boxed
	// caption styles (bar/split/progress; raise to 999px for a stadium pill); `-hint` is the
	// dimmed "take over" fallback text.
	'--vt-caption-bg': 'rgba(12,14,20,.92)',
	'--vt-caption-ink': '#f4f6fb',
	'--vt-caption-hint': 'rgba(244,246,251,.62)',
	'--vt-caption-radius': '16px',
	// The `scrim` style's darkening color + the split/scrim corner Exit chip derive from this
	// (via color-mix alpha), so both are themeable. It pairs with `--vt-caption-ink`: scrim ink
	// is near-white by default, so a host that darkens the ink should lighten this to match.
	'--vt-caption-scrim': '#06090f',
	'--vt-ring-halo': 'rgba(255,255,255,.92)',
	'--vt-glow-halo': 'rgba(255,255,255,.85)',
	'--vt-tick-halo': 'rgba(255,255,255,.70)',
	'--vt-exit-bg': 'rgba(255,255,255,.14)',
	'--vt-exit-ink': '#ffffff',
	// The shape of the bar and of its buttons, so a host can give them its own. Play is the filled one; Pause
	// and Stop take `--vt-exit-*`.
	'--vt-font': 'system-ui,-apple-system,sans-serif',
	'--vt-caption-border': '0 solid transparent',
	'--vt-caption-shadow': '0 10px 34px rgba(0,0,0,.40)',
	'--vt-exit-hover': 'var(--vt-exit-bg)',
	'--vt-go-bg': 'var(--vt-caption-ink)',
	'--vt-go-ink': 'var(--vt-caption-bg)',
	'--vt-go-hover': 'var(--vt-go-bg)',
	'--vt-control-radius': '16px',
	'--vt-control-border': '0 solid transparent',
	'--vt-control-focus': '2px solid currentColor',
	// The caption's type size for every boxed style (`scrim` sets its own, larger). A phone raises
	// it in `ensureDefaultTokens`; a host that sets it un-layered wins at every width.
	'--vt-caption-size': '13.5px',
	// How many lines of text the bar always has room for. An upright phone gets three.
	'--vt-bar-lines': '1',
};
const A = 'var(--vt-accent)';
// Cue rings pair the accent with a white co-stroke + accent bloom so they read on ANY
// ground (a same-hue accent washes out otherwise). The co-stroke is a token so a host
// can retune the legibility floor — its default is the mode-agnostic white.
const RING_SHADOW = '0 0 0 1.5px var(--vt-ring-halo), 0 0 22px 2px var(--vt-accent)';
const BAR_SHADOW = '0 0 8px var(--vt-accent), 0 0 0 1px var(--vt-tick-halo)';

// ── Deictic ink geometry (§ the gesture vocabulary) ──────────────────────────
//
// The gap between a target's edge and the cue's OWN ink. Deliberately small and independent
// of `clearance`: clearance is about the cursor's footprint, while ink hugging what it names is
// what makes an underline read as an underline. These are CONTENT px at unit 1; every use
// multiplies by the gesture's `unit` (`GestureOptions.unit`), so the ink keeps its proportion to
// its target at any host scale. Fixed viewport px made a phone's underline as thick as the
// words and a 4K screen's ring smaller than the row it circled.
const INK_GAP = 3; // underline / wash: below the text's bottom edge
const INK_OUT = 6; // bracket / ring: outside the target's box
/** How far a hand-drawn loop stands off the box it encircles, before its proportional bow. */
const ENCIRCLE_PAD = 6;

/** Right/bottom of a `RectLike`, without requiring a real `DOMRect`. */
const r2 = (r: RectLike) => ({ right: r.left + r.width, bottom: r.top + r.height });

/** An element's viewport box as a `RectLike`, or null when it paints nothing. A zero-area box
 *  is NOT an occluder — a hidden caption, or a `scrim` whose gradient has not been laid out
 *  yet, must not make a reveal dodge empty space. */
const rectOf = (el: HTMLElement | null | undefined): RectLike | null => {
	if (!el || typeof el.getBoundingClientRect !== 'function') return null;
	const r = el.getBoundingClientRect();
	return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
};

/** The smallest box containing both, skipping nulls. */
const unionRect = (a: RectLike | null, b: RectLike | null): RectLike | null => {
	if (!a) return b;
	if (!b) return a;
	const left = Math.min(a.left, b.left);
	const top = Math.min(a.top, b.top);
	return { left, top, width: Math.max(r2(a).right, r2(b).right) - left, height: Math.max(r2(a).bottom, r2(b).bottom) - top };
};

/**
 * Where a gesture LEAVES the cursor — the whole point of the deictic set.
 *
 * A pointer that picks its position independently of the cue has to be CHECKED for
 * occlusion afterwards, which is a search. A pointer that rides the cue's own stroke has
 * its position decided by geometry that already lives outside the thing being named, so
 * the named thing cannot be covered — there is nothing to check.
 *
 * Exported because that default is a promise this library makes to a host. A host that has
 * to decide whether the promise is safe in ITS layout (Feybon's Guide does: "past the
 * block's right edge" is the slide margin on one deck and the second column on another)
 * must be able to ASK, rather than re-deriving the geometry here and drifting from it.
 *
 * TWO RECTANGLES, TWO JOBS, and the split is the contract a host writes to:
 *
 *   `box`   — what the cursor must CLEAR. Every answer below is outside it by `clearance`.
 *   `rects` — what the INK follows, per line (see `RectSource.getClientRects`). Null = use
 *             the box.
 *
 * They are usually the same thing and are allowed not to be, which is the whole reason both
 * are parameters. Naming a phrase inside a paragraph is exactly that case: the ink belongs on
 * the phrase's own lines, while the cursor has to clear the WHOLE paragraph — resting just
 * past the phrase would put the hand on the words that follow it. So a host hands over a
 * source whose bounding box is the block and whose client rects are the phrase, and the rest
 * takes its Y from the last line of the ink and its X from the edge of the block.
 *
 * Returns null for the five NON-deictic gestures, whose cursor motion is defined by the
 * gesture itself and is not changing.
 */
export function gestureRest(kind: Gesture, box: RectLike, rects: readonly RectLike[] | null, clearance = 0, unit = 1): { x: number; y: number } | null {
	const pad = Math.max(0, clearance);
	const u = unitOf({ unit });
	const b = r2(box);
	switch (kind) {
		case 'underline':
		case 'wash': {
			// Along the stroke and out past the block's edge — where a hand ends an underline.
			// The Y is the stroke's own line, so the cursor sits BELOW the words it just swept,
			// never beside them at reading height.
			//
			// WHICH line depends on which stroke. `wash` paints every rect and ends on the LAST;
			// `underline` is the one-line gesture and strokes the FIRST. Reading the last for both
			// made the library disagree with itself — a host asking `gestureRest` about a
			// multi-line underline got a point one line-height from where the cursor would stop,
			// and six rests in the corpus landed on another block's text while the host's check
			// reported "clear". The host should not have to know that; now it does not.
			const line = rects?.length ? (kind === 'underline' ? rects[0] : rects[rects.length - 1]) : box;
			return { x: b.right + pad, y: r2(line).bottom + INK_GAP * u + pad };
		}
		case 'bracket':
			// The left margin, level with the middle — the flat hand held beside a card. Outside
			// the bracket's own ink as well as the box, or the cursor sits on the outline.
			return { x: box.left - INK_OUT * u - pad, y: box.top + box.height / 2 };
		case 'encircle': {
			// Off the ellipse's right side, level with its center: where a pen lifts after closing it.
			const rx = box.width / 2 + ENCIRCLE_PAD * u + Math.min(box.width * 0.12, 18 * u);
			return { x: box.left + box.width / 2 + rx + pad, y: box.top + box.height / 2 };
		}
		case 'connect': {
			// Beside the arrow's head: the end of the second rect, just past it.
			const pts = rects ?? [];
			const to = pts[pts.length - 1] ?? box;
			return { x: r2(to).right + pad, y: to.top + to.height / 2 };
		}
		case 'trace': {
			// Past the LAST point of the stroke, the way it was drawn: left to right.
			const pts = rects ?? [];
			if (pts.length < 2) return { x: box.left - INK_OUT * u - pad, y: box.top + box.height / 2 }; // it drew a bracket
			const last = pts.reduce((a, c) => (c.left + c.width / 2 > a.left + a.width / 2 ? c : a));
			return { x: r2(last).right + pad, y: last.top + last.height / 2 };
		}
		case 'tap':
			// Just off the corner, so the arrow's tip points back up-left at the thing it tapped.
			return { x: b.right + pad, y: b.bottom + pad };
		case 'circle':
			// ADVISORY for this one, and deliberately so. `circle` ends its orbit a quarter turn
			// past wherever the cursor came in from, which is not deterministic and is NOT being
			// changed — every tour written against it would move. So this reports the sane resting
			// place (the ring's right edge, level with its middle) for a host that needs one, and
			// that host passes it straight back as `opts.rest`. The gesture never applies it itself.
			return { x: b.right + INK_OUT * u + pad, y: box.top + box.height / 2 };
		default:
			return null; // wave / check / cross / shake — cursor motion is the gesture's own
	}
}

function easeInOut(t: number): number {
	return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

// ── The hand: why a straight line at a symmetric ease reads as a machine ──────
//
// Vetrina's cursor stands in for a PRESENTER'S HAND, and a hand does not move the way this
// tween did. Three departures, each with a name outside this file:
//
//  1. ARCS. Hands are hinged at the shoulder and elbow, so a reach traces a curve; a straight
//     path is the one trajectory a limb cannot take without actively correcting for it. "Arcs"
//     is one of Thomas & Johnston's twelve principles for exactly this reason, and it is the
//     single cheapest change that stops a cursor reading as a tween.
//  2. BALLISTIC + CORRECTIVE. Aimed human movement is two phases, not one (Woodworth 1899;
//     Meyer et al. 1988): a fast open-loop throw that covers most of the distance and lands
//     slightly off, then a slow closed-loop correction onto the target. A symmetric ease-in-out
//     has neither — it decelerates into the target perfectly, every time.
//  3. TREMOR. A held hand is never still: ~8-12 Hz physiological tremor rides on a ~1-3 Hz
//     postural drift. The amplitude is small; its ABSENCE is what the eye notices, the way a
//     perfectly steady camera reads as CGI.
//
// WHAT THIS IS NOT: it is not `Math.random()` per frame. White noise is a rattle, not a hand —
// it has energy at every frequency including ones no limb produces, and it is un-reproducible,
// so a test can never pin it. This is a sum of a few sinusoids at hand frequencies with a
// per-movement phase from a seeded hash: band-limited by construction, and deterministic given
// the same sequence of movements.
//
// TWO INVARIANTS THE DISPLACEMENT MUST HOLD, because the rest of this library depends on them:
//
//   ENDPOINTS ARE EXACT. The envelope is zero at t=0 and t=1, so a glide still STARTS where the
//   cursor is and ENDS on the point it was given. Everything about the deictic set — that a
//   gesture's ink lands on its target, that `gestureRest` predicts where the hand stops, that a
//   host's occlusion check means anything — rests on the destination being the destination.
//
//   THE LOGICAL POSITION NEVER WOBBLES. The displacement is applied when PAINTING, never to
//   `cx`/`cy`. A tween's start point, `centerOf`, the anticipation streak's angle and every
//   `gestureRest` answer read the logical position, so they see the clean path; only the pixels
//   the viewer looks at carry the hand.
//
// Suppressed entirely under 'legible'/'still': a wobble IS vestibular motion, and a viewer who
// asked for less of that did not ask for a more lifelike version of it.

/** Hand-frequency displacement along the two path axes, at `t` in 0..1 of a movement.
 *
 *  `along` is the direction of travel, `across` its perpendicular. Amplitudes scale with the
 *  distance covered (a longer reach wanders more, in the same way a longer stroke of a pen
 *  does) and are capped, so a cross-screen glide does not swing wildly.
 *
 *  Exported for the test battery, which pins the endpoints and the band rather than the shape. */
export function handOffset(t: number, dist: number, phase: number, amount: number, elapsedMs = 0): { along: number; across: number } {
	// EVERY input is guarded, not just the one a caller happened to get wrong. This writes straight
	// into the cursor's painted coordinates, and a NaN there is permanent — the pointer never comes
	// back. `t` and `phase` are sane at today's only call site; that is a property of the call site,
	// not of an exported function.
	if (!(amount > 0) || !Number.isFinite(dist) || !Number.isFinite(t) || !Number.isFinite(phase)) return { along: 0, across: 0 };
	const u = Math.min(1, Math.max(0, t));
	// Zero at both ends. `sin(pi u)` alone peaks flat and wide; the 0.65 power widens the
	// plateau so the wander lives through the middle of the reach and vanishes at the target.
	const env = Math.sin(Math.PI * u) ** 0.65;
	// 1 — the arc. One-sided (the sign is the seeded phase's), ~5.5% of the distance, capped so
	// a full-screen traverse bows by a hand's width rather than a fist's.
	const arc = Math.sin(Math.PI * u) * Math.min(dist * 0.055, 22) * (Math.cos(phase) >= 0 ? 1 : -1);
	// 2 — the two tremor bands, in HERTZ, driven by elapsed time.
	//
	// They were driven by the movement's own PROGRESS, which sounds frame-rate-independent and is
	// the opposite: the phase advanced a fixed number of radians per movement, so the frequency
	// that actually painted was the band divided by the glide's duration. A 260ms retarget put the
	// micro band at ~34 Hz — under two samples per cycle at 60fps, i.e. below Nyquist, so what
	// reached the screen was an alias whose apparent rate depended on frame timing. That is the
	// un-reproducible rattle this design is written against, arriving through the back door.
	// Against the clock, 1.7 Hz and 9 Hz are 1.7 Hz and 9 Hz at every duration.
	const secs = (Number.isFinite(elapsedMs) ? elapsedMs : 0) / 1000;
	const span = Math.min(1 + dist * 0.012, 4.2);
	const drift = Math.sin(2 * Math.PI * 1.7 * secs + phase) * span;
	const micro = Math.sin(2 * Math.PI * 9 * secs + phase * 2.3) * span * 0.28;
	// 3 — the overshoot. The ballistic phase lands past the mark around 78% of the way in and the
	// corrective phase pulls back; along-axis only, which is what an aimed reach does. A bump that
	// rises from zero at 78% and returns to zero at the target — the first version wrote it as
	// `sin(PI * min(1, u/0.78) ** 1.6)`, which is `sin(PI)` for every u past the threshold and
	// masked to zero before it, so the whole term evaluated to 1e-15 and the mechanism three
	// documents claimed did not exist.
	const over = u < OVERSHOOT_AT ? 0 : Math.sin((Math.PI * (u - OVERSHOOT_AT)) / (1 - OVERSHOOT_AT)) * Math.min(dist * 0.02, 9);
	return {
		along: (drift * 0.35 + micro + over) * env * amount,
		across: (arc + drift * 0.65 + micro) * env * amount,
	};
}
/** Where the ballistic phase hands over to the corrective one. */
const OVERSHOOT_AT = 0.78;

/** A stable, cheap phase for one movement. Not `Math.random()`: the same run of movements has to
 *  reproduce, or nothing about the hand is testable. */
function handPhase(n: number): number {
	// A 32-bit integer hash (xorshift-flavored), mapped onto a full turn.
	let h = (n * 2654435761) >>> 0;
	h ^= h >>> 15;
	h = (h * 2246822519) >>> 0;
	h ^= h >>> 13;
	return ((h >>> 0) / 4294967296) * Math.PI * 2;
}
function reducedMotion(): boolean {
	try {
		return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	} catch {
		return false;
	}
}

// ── The stage ─────────────────────────────────────────────────────────────────

function cursorInner(pointer: 'arrow' | 'ring' | 'dot'): string {
	const fill = 'var(--vt-cursor-fill)';
	const stroke = 'var(--vt-cursor-stroke)';
	if (pointer === 'ring')
		return `<svg width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r="8" fill="none" stroke="${fill}" stroke-width="3.5"/><circle cx="13" cy="13" r="8" fill="none" stroke="${stroke}" stroke-width="1"/></svg>`;
	if (pointer === 'dot')
		return `<svg width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r="6.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/></svg>`;
	return (
		'<svg width="28" height="28" viewBox="0 0 26 26" fill="none" xmlns="http://www.w3.org/2000/svg">' +
		`<path d="M5 3 L5 20 L9.5 15.8 L12.4 22.5 L15.4 21.2 L12.5 14.6 L18.6 14.4 Z" fill="${fill}" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round"/></svg>`
	);
}

// Inject the `--vt-*` defaults ONCE per document, in a low cascade layer on `:root`.
// Un-layered host CSS (the normal `:root { --vt-accent }` in §9) beats any layered rule,
// so the host's own theming — including its light/dark cascade — wins for free, and the
// stage inherits the resolved token. Id-guarded (idempotent across runs / re-mounts).
// Assumes `@layer` (all 2022+ browsers — the docs-site/Studio target); a host that instead
// declares its OWN --vt-* inside a NAMED @layer is off the §9 contract (which is un-layered
// :root) and would be out-prioritized by this default — pass a JS `theme` for that case.
function ensureDefaultTokens(doc: Document): void {
	if (doc.getElementById('vetrina-token-defaults')) return;
	const style = doc.createElement('style');
	style.id = 'vetrina-token-defaults';
	const decls = Object.entries(TOKEN_DEFAULTS)
		.map(([k, v]) => `${k}:${v}`)
		.join(';');
	// THE PHONE FLOOR (≤699px, the Studio's phone breakpoint): 15px caption text, and an Exit that
	// takes a press anywhere in a 44px square. Measured 2026-10-06 at 390px: Exit was 27-32px and
	// the text 13.5px in every style. The circle keeps its drawn size, so the bar does not grow;
	// the larger hit area is an invisible `::before`, which the browser hit-tests as the button.
	// Exit is never smaller than its circle, so `max()` keeps a bigger one as it is.
	const phone =
		'@media (max-width:699px){:root{--vt-caption-size:15px}}' +
		'@media (max-width:699px) and (min-height:501px){:root{--vt-bar-lines:3}}' +
		// The buttons read their fill through `--b`, because their own style is inline and a `:hover` rule could not beat it.
		'.vetrina-controls button{--b:var(--vt-exit-bg)}.vetrina-controls .vetrina-continue{--b:var(--vt-go-bg)}' +
		'@media (hover:hover){.vetrina-controls button:hover{--b:var(--vt-exit-hover)}.vetrina-controls .vetrina-continue:hover{--b:var(--vt-go-hover)}}' +
		// The bar's least height, and the buttons held in the middle of it. They stand one above the other only where the text
		// is so large that two buttons beside it would leave room for a few words.
		'.vetrina-bar{--vt-bar-least:max(58px,calc(var(--vt-bar-lines)*1.35*var(--vt-caption-size) + 14px));min-height:var(--vt-bar-least);font-size:var(--vt-caption-size);container:vetrina-bar/inline-size}' +
		'.vetrina-bar .vetrina-controls{margin-block:calc((var(--vt-bar-least) - 58px)/2)}' +
		'@container vetrina-bar (max-width:15em){.vetrina-bar .vetrina-controls{flex-direction:column;margin-block:0}}' +
		'.vetrina-controls button:focus-visible{outline:var(--vt-control-focus);outline-offset:2px}' +
		// A tablet is a finger too, whatever its width.
		'@media (max-width:699px),(pointer:coarse){' +
		".vetrina-exit::before{content:'';position:absolute;left:50%;top:50%;width:max(44px,100%);height:max(44px,100%);transform:translate(-50%,-50%)}}" +
		// A frame the guard cannot listen inside (another origin, a sandbox) takes no presses while the run holds the app.
		'html[data-vetrina-holding] iframe[data-vetrina-sealed]{pointer-events:none}';
	style.textContent = `@layer vetrina-defaults{:root{${decls}}${phone}}`;
	doc.head.appendChild(style);
}

// ── The narration DOCK, four curated styles (theme.caption; §redesign 2026-07-06) ─────
// The dock carries the narration (the a11y live spine) + Exit (the always-reachable escape).
// The STYLES trade off how much chrome sits over the deck; every one keeps Exit an icon
// button INSIDE `.vetrina-caption` (so the take-over guard's `layer.contains` still reads it
// as chrome, and the exemplar contract holds), and keeps the narration a single live region.
//   bar      one full-width bar; narration spans the width, Exit is a trailing ✕ (the default —
//            legible over ANY ground, which raw/generic hosts need).
//   split    a clean text-only caption + a separate ✕ chip in the far corner.
//   scrim    no box — a film-subtitle over a soft bottom gradient (most premium; assumes busy/
//            dark content behind, which is why the Studio demo opts in).
//   progress the bar, with a beat-progress ring in place of the live dot (fed by stage.progress).
const HINT = 'click anywhere to take over';
// What the idle caption says when the run holds stray input, where a press no longer takes over.
const HINT_PAUSE = 'Press anywhere to pause';
const HINT_STOP = 'Press Stop to end';
const PAUSED = 'Paused';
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

type Side = 'top' | 'bottom' | 'low';
/** The `bottom` of a bar at each place it can stand. */
const BOTTOM: Record<Side, string> = { top: '', bottom: LOW, low: 'max(14px, env(safe-area-inset-bottom, 0px))' };
const insetAt = (side: Side): number => (side === 'bottom' ? 78 : 14);
/** Where a bar may stand, its usual edge first. */
const placesFrom = (usual: 'top' | 'bottom'): Side[] => (usual === 'top' ? ['top', 'bottom', 'low'] : ['bottom', 'top', 'low']);
type CaptionStyle = 'bar' | 'split' | 'scrim' | 'progress' | 'cursor' | 'none';
interface BuiltDock {
	dock: HTMLElement;
	narration: HTMLElement;
	setNarration: (text: string) => void;
	/** Turn Pause into Play, and back. Present only when the run holds stray input. */
	setPaused?: (on: boolean, canContinue: boolean) => HTMLElement | null;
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
			const go = armed ?? arm();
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

const barShape = (controls?: StageControls): string => (controls ? 'gap:10px;padding:6px 9px 6px 14px;' : 'align-items:center;gap:11px;padding:9px 9px 9px 15px;');

/** The buttons stand at the edge the bar stands on, so a longer line grows the bar away from them. */
function pinButtons(dock: HTMLElement, top: boolean, controls?: StageControls): void {
	if (controls) dock.style.alignItems = top ? 'flex-start' : 'flex-end';
}

/** The words of a bar: the pulse dot, which belongs to their first line however many follow, and what Play and Stop do
 *  while the tour is paused. */
function barWords(doc: Document, narration: HTMLElement, setButtons: BuiltDock['setPaused']): { el: HTMLElement; setPaused: BuiltDock['setPaused'] } {
	const el = doc.createElement('div');
	el.style.cssText = 'flex:1 1 0;min-width:0;align-self:center;position:relative;padding-left:20px;line-height:1.35;font-size:var(--vt-caption-size,13.5px);';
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
		setPaused: (on, canContinue) => {
			show(on && canContinue);
			return setButtons(on, canContinue);
		},
	};
}

function buildDock(doc: Document, caption: CaptionStyle, placement: 'top' | 'bottom', onExit: () => void, controls?: StageControls): BuiltDock {
	// 'none' — a bare POINTER LAYER for a host that owns its own chrome and its own exit (the
	// Guide rung). An empty, zero-size, inert node keeps every dock-shaped call site
	// (`say`, the fade-in, `contains`, `emphasizeCaption`'s rect guard) working unchanged
	// rather than sprinkling null checks through the stage. It is deliberately NOT in the
	// accessibility tree: an empty live region announcing nothing is worse than no live region.
	if (caption === 'none') {
		const dock = doc.createElement('div');
		dock.className = 'vetrina-caption';
		dock.setAttribute('aria-hidden', 'true');
		dock.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
		const narration = doc.createElement('span');
		dock.appendChild(narration);
		return { dock, narration, setNarration: () => {}, setProgress: () => {}, layout: () => {}, occludes: () => null };
	}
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
				`position:absolute;box-sizing:border-box;left:50%;transform:translateX(-50%);${edge};z-index:10;width:calc(100% - 24px);max-width:680px;` +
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
				// box the tour runs in, less the 24px gutter it always had.
				//
				// The dock declares its own `box-sizing: border-box` rather than doing the padding
				// arithmetic here. Subtracting the padding by hand assumed content-box, and
				// `* { box-sizing: border-box }` is the most common reset there is — in a library
				// whose whole point is dropping into an arbitrary host, that assumption cost 24px
				// of width and doubled the gutter wherever it was wrong.
				const inner = Math.max(96, bounds.width - 24);
				dock.style.width = `${inner}px`;
				dock.style.maxWidth = `${Math.min(680, inner)}px`;
			};
		}
	}

	setNarration(''); // start on the hint
	return { dock, narration, setNarration, setPaused, setProgress, layout, place, reveal, occludes, setSide };
}

/** A press on the tour's own buttons ends here. An open menu listens on the document for a press or a focus outside
 *  itself and would close under the lesson that is teaching it. */
function keepPressesIn(layer: HTMLElement, controls?: StageControls): void {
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

export function createStage(opts: StageOptions): Stage {
	const { root, onExit } = opts;
	const doc = root.ownerDocument ?? document;
	const portal = opts.portalRoot ?? doc.body;
	// Motion policy resolves to one of three tiers, which feed TWO independent flags:
	//   `reduced` — suppress VESTIBULAR motion (glides, expanding rings, orbit, translate/rotate
	//               wave, drag sweeps). True for BOTH 'legible' and 'still'.
	//   `still`   — collapse CONTENT cadence too (typing → instant, caption fades → instant,
	//               reading settles → short). True ONLY for 'still'.
	// A reduced-motion DEVICE ('system') lands on 'legible', never 'still': it loses the sweeps
	// but keeps the typing reveal + cross-fades + full reading time, so the demo stays watchable
	// (WCAG 2.3.3 / Apple HIG target vestibular motion, not content cadence).
	const motionPref = opts.theme?.motion ?? 'system';
	const motionMode: 'full' | 'legible' | 'still' = motionPref === 'system' ? (reducedMotion() ? 'legible' : 'full') : motionPref;
	const reduced = motionMode !== 'full';
	const still = motionMode === 'still';
	const pace = opts.theme?.pace ?? 1;
	// The one place durations come from (./pacing). `pace` stays the multiplier the speed preset
	// already applied everywhere; `pacing` is what decides the numbers it multiplies.
	// `opts.theme` here is a RESOLVED theme, so these fallbacks only cover a stage mounted without
	// one at all — and they must match `resolveTheme`'s own defaults, or a bare `createStage()`
	// silently runs a different model from a `run()`. They said `'grounded'` while resolveTheme
	// said `'legacy'`; the runner had the same split and there it reached production.
	const pacing: Pacing = resolvePacing(opts.theme?.speed ?? 'moderate', opts.theme?.pacing ?? 'legacy');
	const boundsMode = opts.theme?.bounds ?? 'viewport';
	// How much HAND the cursor's travel carries. Zero under 'legible'/'still' — the arc, the
	// tremor and the overshoot are all vestibular motion, which is precisely what those tiers
	// suppress. A host can also switch it off outright with `hand: 0`, which reproduces the
	// straight, perfectly-eased glide this library shipped before (a test pins that).
	const hand = reduced ? 0 : (opts.theme?.hand ?? 1);
	/** Movement counter — seeds each glide's phase, so a run reproduces frame for frame. */
	let moveSeq = 0;
	const silenced = opts.theme?.silenced ?? new Set<string>();
	const placement = opts.theme?.placement ?? 'bottom';
	const caption = opts.theme?.caption ?? 'bar';
	let destroyed = false;

	// Token DEFAULTS live in a LOW cascade layer on `:root` (injected once), NOT inline on
	// the stage — so a host's own un-layered `:root { --vt-accent }` / `:root[data-theme=dark]`
	// cascade OVERRIDES them (CSS-first, §9) and the layer inherits the resolved value.
	// Inline defaults would beat the host's :root cascade (inline > any selector), silently
	// breaking pure-CSS theming — the exact bug the exemplar battery caught.
	ensureDefaultTokens(doc);

	// Layer host — one fixed, full-viewport, click-through container.
	const layer = doc.createElement('div');
	layer.className = 'vetrina-stage';
	// The stage sits above everything, a host's modal included, and its Exit must work there too
	// (I4). A host modal that inerts the rest of the page skips an element carrying this marker
	// (the docs site's `PersistentSurface` does); without it, Exit drew over an open sheet and took
	// no clicks.
	layer.setAttribute('data-modal-exempt', '');
	// The layer is NOT aria-hidden: the Exit button must reach the a11y tree — it's the only
	// escape from the demo for an assistive-tech user, and the narration caption is a live
	// region. The purely decorative nodes (cursor, effect rings) are aria-hidden individually.
	// JS Theme convenience: an EXPLICIT per-run override, written inline (so it wins over the
	// default layer). The Studio's `accent: 'var(--accent,…)'` idiom keeps host-cascade-driven
	// values through the var() indirection — host CSS still leads when the JS value references it.
	//
	// LAYOUT FIRST, TOKENS SECOND — and the order is the whole point. This used to set the
	// tokens with `setProperty` and then `cssText +=` the layout on top. `cssText` serializes
	// only what an engine chooses to expose, and custom properties are historically among the
	// omissions; on any such engine the `+=` reads back a token-free string and writes it
	// whole, silently dropping every JS theme value. The 2026-07-05 decision doc asserts
	// tokens are "applied via setProperty, never concatenated into cssText" — the source
	// disagreed with it, which #1400 logged and did not own. Assigning the layout first and
	// setting the tokens after makes the doc true and removes the read-back entirely.
	layer.style.cssText = `position:fixed;inset:0;z-index:${opts.zIndex ?? 2147482000};pointer-events:none;font:500 14px var(--vt-font);`;
	if (opts.theme) for (const [k, v] of Object.entries(opts.theme.tokens)) layer.style.setProperty(k, v);

	const cursor = doc.createElement('div');
	cursor.className = 'vetrina-cursor';
	cursor.setAttribute('aria-hidden', 'true');
	cursor.style.cssText =
		'position:absolute;top:0;left:0;z-index:8;width:28px;height:28px;' +
		'transform:translate(-50%,-50%);will-change:transform,left,top;transition:opacity .25s ease;opacity:0;';
	cursor.innerHTML = cursorInner(opts.theme?.pointer ?? 'arrow');
	const sizeHand = handSizer(cursor);

	// ── The narration DOCK — one of four curated styles (theme.caption; §redesign 2026-07-06).
	// buildDock owns the per-style structure; the `dock` + `narration` it returns stay stable so
	// say() / the fade-in / contains() are style-agnostic. Exit is always an icon button inside
	// `.vetrina-caption`, so the take-over guard still reads it as chrome (layer.contains).
	const { dock, narration, setNarration, setPaused: setDockPaused, setProgress, layout: layoutDock, place: placeBubbleIn, reveal: revealBubble, occludes: dockOccludes, setSide: setDockSide } = buildDock(doc, caption, placement, onExit, opts.controls);

	// One-time keyframes for the live-dot pulse (idempotent — id-guarded).
	if (!doc.getElementById('vetrina-keyframes')) {
		const style = doc.createElement('style');
		style.id = 'vetrina-keyframes';
		style.textContent =
			'@keyframes vetrinaPulse{0%{box-shadow:0 0 0 0 var(--vt-accent)}70%{box-shadow:0 0 0 7px transparent}100%{box-shadow:0 0 0 0 transparent}}';
		doc.head.appendChild(style);
	}

	layer.append(dock, cursor);
	portal.appendChild(layer);
	keepPressesIn(layer, opts.controls);

	/** The box the chrome is confined to, in viewport coordinates.
	 *
	 *  `'host'` measures the `root` the walkthrough drives; `'viewport'` measures the window. A
	 *  root that has collapsed to nothing (detached, `display:none`) falls back to the window —
	 *  a zero-area bounds would clamp every caption into a single point.
	 *
	 *  IT IS THE VISIBLE PART OF THE HOST, not the whole host, and that intersection is the
	 *  difference between a working option and a broken one. A host taller than the window is
	 *  the ordinary case — a panel in a scrolling page — and seating Exit in the raw host's
	 *  corner put it 638px above the top of the window or 536px below the bottom, measured. Off
	 *  screen it cannot be pressed, and under `onStray: 'end'` it is POINTER-ONLY too (the first
	 *  `Tab` ends the run before focus can reach it). So an off-screen chip is not an
	 *  inconvenience, it removes the visible escape from the demo.
	 *
	 *  A host scrolled entirely out of view leaves an empty intersection, which is the same
	 *  degenerate case as a collapsed root: fall back to the window rather than clamp the
	 *  caption into a point somewhere nobody is looking. */
	const boundsRect = (): RectLike => {
		if (boundsMode === 'host') {
			const r = root.getBoundingClientRect();
			if (r.width > 1 && r.height > 1) {
				const left = Math.max(0, r.left);
				const top = Math.max(0, r.top);
				const right = Math.min(window.innerWidth, r.left + r.width);
				const bottom = Math.min(window.innerHeight, r.top + r.height);
				if (right - left > 1 && bottom - top > 1) return { left, top, width: right - left, height: bottom - top };
			}
		}
		return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
	};
	/** The LAYER's own box. Normally the viewport (it is `position:fixed; inset:0`), but a host
	 *  that puts a transform / filter / `contain:paint` on an ancestor makes that ancestor the
	 *  containing block instead — so this is read, never assumed. */
	const layerRect = (): RectLike => {
		const r = layer.getBoundingClientRect();
		return { left: r.left, top: r.top, width: r.width, height: r.height };
	};
	// ONLY under `bounds: 'host'`. Every edge style already positions itself correctly against
	// the viewport in pure CSS, so re-seating it from JS under the default would change the
	// geometry of every tour that never asked for any of this — measured at 704px → 680px on
	// the default bar before this guard existed, which is exactly the "nothing shipped changes
	// shape" claim being false.
	/** The seated geometry, rounded to whole pixels. Comparing this is what lets a scroll handler
	 *  do NOTHING on the overwhelmingly common scroll — one where the clamped intersection has not
	 *  moved, which is every scroll of a page whose host already spans the window.
	 *
	 *  It covers BOTH rects `layoutDock` consumes, not just the bounds. `layerRect`'s own note
	 *  says why: the layer is `position: fixed`, but a host transform, filter or `contain: paint`
	 *  on an ancestor makes that ancestor the containing block, and then the layer scrolls with
	 *  the page. A key on the bounds alone would compare equal on exactly that page — a host
	 *  spanning the window, so the clamped box never changes — while the thing the caption is
	 *  positioned inside moved under it every frame. */
	const rectKey = (r: RectLike) => `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
	const seatKey = (b: RectLike, l: RectLike) => `${rectKey(b)}|${rectKey(l)}`;
	let seatedKey = '';
	const relayout = () => {
		if (destroyed || boundsMode !== 'host') return;
		const b = boundsRect();
		const l = layerRect();
		seatedKey = seatKey(b, l);
		layoutDock(b, l);
	};

	// ── A scroll the VIEWER performs re-seats the chrome too ──────────────────────────────
	//
	// Under `bounds: 'host'` the chrome is measured against the VISIBLE part of `root`, and a
	// scroll changes that box while the chrome — inside a `position: fixed` layer — does not
	// move at all. So the caption and the Exit chip end up describing where the host used to be.
	// That is the same class of defect as the off-screen Exit chip the visible-part clamp exists
	// to prevent, arrived at by scrolling instead of by an oversized host.
	//
	// TWO things keep this off the jank budget the decision record asked to be measured, and the
	// second one is the load-bearing half:
	//   1. rAF-COALESCED — a burst of scroll events costs one re-seat per frame, not one each.
	//   2. IT COMPARES BEFORE IT WRITES. The handler reads the clamped box and returns if it has
	//      not moved. That is the common case, not an optimization for a rare one: `boundsRect`
	//      intersects the host with the window, so a host that already spans the window — the
	//      Studio's `100dvh` shell, every full-page tour — yields the SAME box at every scroll
	//      position, and the handler never writes a style or dirties layout. Work happens only
	//      while a partly-visible host is actually sliding through the window, which is the case
	//      that needs it.
	// It is registered only under `bounds: 'host'`, so the default pays nothing at all — not even
	// a handler that returns early.
	//
	// CAPTURE PHASE, because `scroll` does not bubble: a host inside its own scrolling box would
	// be invisible to a plain `window` listener. `passive` so it can never delay a scroll.
	//
	// A finger scroll reaches this too, except under `onStray: 'end'`, where the `pointerdown` it
	// starts with has already ended the run.
	let scrollRaf = 0;
	let scrollSeats = 0;
	const reseatForScroll = (): void => {
		scrollRaf = 0;
		if (destroyed || boundsMode !== 'host') return;
		if (seatKey(boundsRect(), layerRect()) === seatedKey) return; // scrolled, but nothing moved
		relayout();
		publishChromeInset();
		// How many re-seats a viewer's scroll has caused, published as `data-vt-scroll-seats` on the layer.
		// A re-seat onto the same box writes the same style values, which no MutationObserver can see,
		// so a test that must prove a scroll re-seated NOTHING counts this instead (HARD RULE #32).
		layer.dataset.vtScrollSeats = String(++scrollSeats);
	};
	const onViewerScroll = (): void => {
		if (!scrollRaf) scrollRaf = requestAnimationFrame(reseatForScroll);
	};
	if (boundsMode === 'host') window.addEventListener('scroll', onViewerScroll, { passive: true, capture: true });

	// ── The caption is an OCCLUDER, and everything that reveals has to clear it ───────────
	//
	// This is the half of the iPhone report that #2193 did not close. That change made a cue
	// scroll its target into view; `block: 'nearest'` then lands a target that was below the
	// fold FLUSH with the bottom edge of the window — which is exactly where this library is
	// painting its own caption. Under `caption: 'scrim'` that is a 230px gradient reaching 90%
	// opacity at that edge, so the thing the tour just scrolled to is the thing the tour is
	// covering. Measured on the Studio's phone tour, the freshly typed tail of the document
	// landed 115px inside the gradient on Chromium at 390x844 and 225px inside it on real
	// WebKit at an iPhone 15 Pro box — under the subtitle, not merely near it.
	//
	// `chromeInset()` is the number that fixes it, and it is deliberately published as well as
	// used: a HOST that scrolls its own content during a tour (the Studio's editor following
	// what the tour types) has exactly the same problem and no way to see the chrome, because
	// the stage is a body-portalled fixed layer the host knows nothing about.
	//
	// It is measured from the PAINTED box, not from the style constants — see `BuiltDock.occludes`.
	const chromeInset = (): { top: number; bottom: number; left: number; right: number } => {
		const zero = { top: 0, bottom: 0, left: 0, right: 0 };
		if (destroyed || !dockOccludes) return zero;
		const box = dockOccludes();
		if (!box) return zero;
		// MEASURED FROM THE WINDOW, not from `bounds`, and the frame is the whole contract. Every
		// consumer recovers the band's top edge as `innerHeight - inset`, so a bounds-relative
		// number is silently wrong by however far the host stops short of the window: a 400px host
		// parked at the top of a 768px window, caption box at y=280, published 120 — and a host
		// following the documented contract reserved 120px at the BOTTOM of the window, where
		// nothing is painted, and nothing over the band that is. `bounds` decides where the caption
		// is SEATED; it has no business deciding what frame the number is reported in.
		const vh = window.innerHeight;
		const vw = window.innerWidth;
		// THE HORIZONTAL EXTENT, in the same frame and the same sense as the vertical pair: each
		// number is the CLEAR strip between a window edge and the band, so a full-width caption
		// reports 0 and 0. That default is what makes this additive rather than breaking — a
		// consumer that never heard of these, or reads a missing property as 0, reconstructs
		// exactly the full-width band it reconstructed before they existed.
		//
		// It matters because most captions are NOT full width: a centered `progress` pill is
		// capped at 380px and a `split` cap at 560px, so on a 1440px window the old vertical-only
		// band claimed 1060px that nothing is painted over — and every reveal whose target sat in
		// that clear space scrolled the page for nothing. `scrim` is the honest full-width case,
		// and it is the one that still reports 0 and 0.
		const left = Math.max(0, Math.min(box.left, vw));
		const right = Math.max(0, Math.min(vw - r2(box).right, vw));
		// A box scrolled entirely off one side leaves no band at all; reporting `left + right >= vw`
		// would be an empty band that still reads as "covered" to anything comparing edges.
		if (left + right >= vw) return zero;
		// Which edge the chrome is against is `side`, but the number comes from the box:
		// a `bar` grows upward as its text wraps, and the inset has to grow with it.
		if (side === 'top') return { top: Math.max(0, Math.min(r2(box).bottom, vh)), bottom: 0, left, right };
		return { top: 0, bottom: Math.max(0, Math.min(vh - box.top, vh)), left, right };
	};

	// ── The bar steps aside ──────────────────────────────────────────────────────────────
	//
	// A bar at one edge covers whatever the app keeps there, and a tour points at exactly such things: a dock of play
	// controls, a New slide button, a menu. Scrolling clears a target that can scroll; a fixed one cannot. So each time
	// the cursor aims, the bar stands at its usual edge if the target is clear there, and at the other edge if it is not.
	// If neither is clear it may go right down on the bottom edge, where it is over the app's own bottom row. A target too
	// big to clear anywhere (a whole pane) gets the place that covers least of it, and never the point the cursor stands on
	// if another place leaves that free.
	let side: Side = placement;
	/** How much of `aim` the bar covers where it stands now. Touching edges do not count: a target scrolled clear of the
	 *  bar ends exactly there. */
	const covers = (aim: RectLike, pointedAt = true): number => {
		const box = dockOccludes?.();
		if (!box?.height) return 0;
		const wide = Math.min(box.left + box.width, aim.left + aim.width) - Math.max(box.left, aim.left);
		const high = Math.min(box.top + box.height, aim.top + aim.height) - Math.max(box.top, aim.top);
		if (wide <= 1 || high <= 1) return 0;
		const p = aimAt(aim as DOMRect);
		const onPoint = pointedAt && p.x >= box.left && p.x <= box.left + box.width && p.y >= box.top && p.y <= box.top + box.height;
		return wide * high + (onPoint ? 1e9 : 0);
	};
	const stand = (at: Side): void => {
		setDockSide?.(at);
		relayout();
	};
	const finger = holdWhilePressed(dock, () => stepAside());
	/** Try each place in turn and measure it there, all before the browser paints. */
	function stepAside(): void {
		if (destroyed || finger.held() || !setDockSide) return;
		const aim = lastAim?.width && lastAim.height ? lastAim : null;
		const own = opts.theme?.keepClear?.()?.getBoundingClientRect();
		let best: Side = placement;
		let least = Number.POSITIVE_INFINITY;
		for (const at of placesFrom(placement)) {
			stand(at);
			// What the tour points at weighs far more than the app's own controls.
			const cost = (aim ? covers(aim) * 1e6 : 0) + (own ? covers(own, false) : 0);
			if (cost < least) [best, least] = [at, cost];
			if (!cost) break;
		}
		stand(best);
		if (best === side) return;
		side = best;
		publishChromeInset();
		// It arrives as itself in the new place. No slide: that would cross the very thing it is clearing.
		if (!still) dock.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
	}

	/** Lifting a target over half the window clear of the bar pushes its head under the app's own header. For one that
	 *  tall the bar moves first, and only what it still covers is scrolled. */
	const roomForTall = (src: RectSource): void => {
		const r = liveRect(src);
		if (!r || r.height <= window.innerHeight / 2) return;
		lastAim = { left: r.left, top: r.top, width: r.width, height: r.height };
		stepAside();
	};

	// The published half. Two custom properties, inline on the document element so a host reads
	// them without a computed-style pass (`documentElement.style.getPropertyValue`) — the same
	// idiom the Studio's `--cs-kb-inset` already uses for the software keyboard, which is the
	// same SHAPE of problem: a band of the viewport that is covered without anything in the
	// layout knowing it. Removed on destroy, never zeroed: a stale inset would have every later
	// reveal leave room for chrome that is no longer there.
	const CHROME_TOP = '--vt-chrome-top';
	const CHROME_BOTTOM = '--vt-chrome-bottom';
	// The horizontal extent of the same band — the CLEAR strip at each side, so full width is
	// `0px` / `0px` and a consumer that ignores them is byte-identical to one written before they
	// existed. `publishedBottom` stays the single ownership token: all four are written together
	// in one place, so whoever owns the bottom owns the set.
	const CHROME_LEFT = '--vt-chrome-left';
	const CHROME_RIGHT = '--vt-chrome-right';
	let publishedBottom = '';
	const publishChromeInset = (): void => {
		if (destroyed) return;
		const el = doc.documentElement;
		const ins = chromeInset();
		const top = `${Math.round(ins.top)}px`;
		const bottom = `${Math.round(ins.bottom)}px`;
		const left = `${Math.round(ins.left)}px`;
		const right = `${Math.round(ins.right)}px`;
		// Skip the write when the property ALREADY HOLDS this value. A custom property on the
		// document element is a document-wide style invalidation, and this runs on every perform
		// bracket and (under `bounds: 'host'`) on a scroll that moved the box, so an unconditional
		// write would pay that repeatedly to re-state a number that does not move — a `scrim`'s
		// band is a constant 230px for a whole run.
		//
		// IT COMPARES THE LIVE VALUE, NOT A CACHE OF OUR LAST WRITE, and that difference was a
		// reproduced defect rather than a precaution. Two stages can share a document: the Studio's
		// Present guide builds a second one (`caption: 'none'`), and two shipped tours open Present
		// mid-run. The guide publishes 0px over the tour's 230px and then, on teardown, removes the
		// property outright. With a cache, the live stage's memo still agreed with a value that was
		// gone, so it never wrote again and every reveal for the rest of the run silently reverted
		// to the defect this whole change exists to fix.
		//
		// ALL FOUR join the comparison. Skipping on the vertical pair alone would certify a stale
		// horizontal extent for free: a `bar` re-seated by a resize can keep its height — so the
		// same `top`/`bottom` — while its left and right move by hundreds of pixels.
		if (
			el.style.getPropertyValue(CHROME_BOTTOM) === bottom &&
			el.style.getPropertyValue(CHROME_TOP) === top &&
			el.style.getPropertyValue(CHROME_LEFT) === left &&
			el.style.getPropertyValue(CHROME_RIGHT) === right
		)
			return;
		publishedBottom = bottom;
		el.style.setProperty(CHROME_TOP, top);
		el.style.setProperty(CHROME_BOTTOM, bottom);
		el.style.setProperty(CHROME_LEFT, left);
		el.style.setProperty(CHROME_RIGHT, right);
	};
	// A resize moves the box every caption is measured against. Cheap, idempotent, and removed
	// on destroy — the stage must not outlive its listeners.
	//
	// It re-publishes the chrome inset under EITHER bounds mode, which `relayout` alone does not:
	// `relayout` is a no-op under the default `'viewport'` because those styles seat themselves in
	// pure CSS, but the box they seat themselves into is the WINDOW — so a rotate changes what the
	// caption covers without `relayout` having anything to do. A stale inset there would have the
	// host leave room in the wrong place.
	const onViewportResize = (): void => {
		relayout();
		stepAside();
		publishChromeInset();
		if (!opts.controls) return;
		window.clearTimeout(reaimTimer);
		reaimTimer = window.setTimeout(reaim, 250);
	};
	// The app lays itself out again after a resize or a turned phone, and the cursor is left pointing at whatever is
	// there now. Once the size has settled, and if no movement is under way to correct it, point at the same thing.
	let reaimTimer = 0;
	const reaim = (): void => {
		if (destroyed || performDepth > 0 || lastTarget == null) return;
		const r = liveRect(resolveSource(lastTarget));
		if (!r?.width) return;
		lastAim = { left: r.left, top: r.top, width: r.width, height: r.height };
		stepAside();
		const { x, y } = aimAt(r);
		place(x, y);
	};
	window.addEventListener('resize', onViewportResize);

	// Born at the middle of the BOX the tour runs in, not always the middle of the window: a
	// stage confined to a pane used to spawn its cursor over whatever else was on the page.
	const bornIn = boundsMode === 'host' ? root.getBoundingClientRect() : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
	let cx = (bornIn.width > 1 ? bornIn.left + bornIn.width / 2 : window.innerWidth / 2) || window.innerWidth / 2;
	let cy = (bornIn.height > 1 ? bornIn.top + bornIn.height * 0.42 : window.innerHeight * 0.42) || window.innerHeight * 0.42;
	// The hand's per-frame displacement (see § "The hand"). PAINT-ONLY: `cx`/`cy` stay the clean
	// logical position, so a glide's start point, `centerOf`, the anticipation angle and every
	// `gestureRest` answer are unaffected by the wobble the viewer sees.
	let hx = 0;
	let hy = 0;
	const paintCursorAt = () => {
		cursor.style.left = `${cx + hx}px`;
		cursor.style.top = `${cy + hy}px`;
	};
	const place = (x: number, y: number) => {
		cx = x;
		cy = y;
		paintCursorAt();
	};
	place(cx, cy);

	function spawnFx(x: number, y: number, css: string, frames: Keyframe[], timing: KeyframeAnimationOptions, life: number, z = 4, cue?: Gesture): void {
		if (destroyed) return;
		const el = doc.createElement('div');
		el.setAttribute('aria-hidden', 'true');
		if (cue) el.dataset.vtCue = cue;
		el.style.cssText = `position:absolute;left:${x}px;top:${y}px;z-index:${z};transform:translate(-50%,-50%);pointer-events:none;${css}`;
		layer.appendChild(el);
		el.animate(frames, timing);
		window.setTimeout(() => el.remove(), life);
	}

	const aimAt = (r: DOMRect) => ({ x: r.left + Math.min(r.width * 0.5, 22), y: r.top + Math.min(r.height * 0.5, 18) });

	// ── Live geometry (D4.1, generalized) ────────────────────────────────────────
	//
	// A cue is anchored to a TARGET, not to a snapshot of one. Reading the rect once and
	// holding it for the cue's lifetime is how a cue ends up describing where its target
	// USED to be: a host's own `act` (a panel opening, a splitter moving, a pane collapsing)
	// commits asynchronously, so a rect taken the moment the act returns can be a whole pane
	// out of date by the time the cue paints — and nothing ever corrects it, because the
	// spawned node holds fixed pixels.
	//
	// Measured on the real Studio at 1180x703 (#1400): the `circle` cue for the preview pane
	// drew at left=699 w=481 while the pane it named was at left=571 w=609 — a ring beginning
	// mid-pane and running off the screen edge, and a cursor orbiting a center one pane-width
	// stale. Same shape on any host whose layout settles after its setter returns.
	//
	// So every LONG-LIVED cue re-reads its target each frame. Momentary bursts (the click
	// spark, the anticipation ping) stay snapshot-positioned — they are gone within one
	// layout change, and re-reading them would cost more than it could ever correct.
	//
	// "Gone" has three shapes and all of them must answer null, because every caller reads null
	// as "keep the last known position" and reads a rect as "this is where the thing IS":
	//
	//   THREW      — a detached node, or a host provider that blew up. Caught.
	//   NOT FINITE — one NaN poisons the layer for the rest of the session: `place(NaN,NaN)`
	//                writes NaN into the cursor's own coordinates, so every later `Math.hypot`
	//                → duration → `t = Δ/NaN` is NaN, `t < 1` is false, and every subsequent
	//                tween resolves on frame one having moved nothing. Unreachable from an
	//                element, reachable from the `RectSource` widening a host now supplies.
	//   ALL ZERO   — a `display:none` element, and (the case this was written for) a host
	//                provider whose frame or element has gone away: it cannot answer null, because
	//                `RectSource` must return a `DOMRect`, so it answers an all-zero one. Read
	//                literally that is the viewport's top-left corner, which is exactly the "snap
	//                to the origin" this guard is documented as preventing.
	//
	// ALL FOUR FIELDS, not just the size. A zero-AREA rect at a real position is a legitimate
	// target — a zero-size anchor or marker element is a perfectly ordinary thing to point a tour
	// at, `aimAt` lands exactly on it, and rejecting it would silently turn a working cue into a
	// no-op. What is meaningless is a box with no size AND no position: nothing renders there,
	// and both cases this guard exists for produce exactly that.
	const liveRect = (src: RectSource | null): DOMRect | null => {
		if (!src || destroyed) return null;
		let r: DOMRect;
		try {
			r = src.getBoundingClientRect();
		} catch {
			return null;
		}
		if (!r) return null;
		if (!Number.isFinite(r.left) || !Number.isFinite(r.top) || !Number.isFinite(r.width) || !Number.isFinite(r.height)) return null;
		if (r.left === 0 && r.top === 0 && r.width === 0 && r.height === 0) return null;
		return r;
	};

	// The per-line rectangles of a target, or null. Same three shapes of "gone" as `liveRect`,
	// applied per rectangle — a target that answers with a list of zero-area or non-finite boxes
	// is answering "nowhere", and the caller must fall back to the bounding box rather than paint
	// a band at the viewport corner. A source that does not implement it at all is not an error:
	// `getClientRects` is optional, and the whole point of the fallback is that a host with no
	// per-line resolution still gets the cue.
	const liveRects = (src: RectSource | null): DOMRect[] | null => {
		if (!src || destroyed || typeof src.getClientRects !== 'function') return null;
		let list: DOMRectList | DOMRect[];
		try {
			list = src.getClientRects();
		} catch {
			return null;
		}
		if (!list) return null;
		const out = Array.from(list).filter((r) => Number.isFinite(r.left) && Number.isFinite(r.top) && Number.isFinite(r.width) && Number.isFinite(r.height) && r.width > 0 && r.height > 0);
		return out.length ? out : null;
	};

	// ── Bringing a target into view ─────────────────────────────────────────────
	//
	// A cue can only name something the viewer can SEE, and for most of this library's life
	// nothing here scrolled: `point()` at a target below the fold aimed the cursor off the
	// bottom of the window and the beat played to an empty viewport. The library's own answer
	// to the question existed already — the drag path scrolled its DROP target (D4.1) — but it
	// was one call, on one verb, so every other cue was left pointing at nowhere. On a desktop
	// the host usually fits; on a phone almost nothing does, which is where it finally bit.
	//
	// `block: 'nearest'` is what makes this safe to run before EVERY aim: a target already in
	// view moves nothing at all, so a tour on a page that fits scrolls exactly never.
	//
	// INSTANT, not smooth, and that is the one real decision here. Smooth is the prettier
	// picture and it makes the landing a RACE between two animations: the glide's duration is
	// computed once, from the distance Fitts's law sees at kickoff, while a browser's smooth
	// scroll runs ~300-500ms — inside and sometimes past the 300-820ms travel envelope. The
	// cursor would then land where the target was going to be and the target would still be
	// moving. Instant makes the geometry final and synchronous BEFORE the duration is computed,
	// which is the property every aim in this file is built on. It also takes the host's
	// `scroll-behavior: smooth` out of the stage's hands, which the drag path was silently at
	// the mercy of, and it is the motion-safe answer anyway — a programmatic smooth scroll is
	// vestibular motion, so the `legible`/`still` tiers would have had to opt out of it.
	//
	// THE FALLBACK IS NOT DEFENSIVE PADDING. `behavior` is a WebIDL enum, and an enum member an
	// engine does not know throws TypeError from the dictionary conversion rather than being
	// ignored — `'instant'` shipped in Safari 15.4, so on an older iOS the whole call would
	// throw and nothing would scroll at all. Retrying without it leaves that engine exactly
	// where the drag path already left it: the host's own scroll behavior.
	//
	// It also RE-SEATS THE CHROME. Under `bounds: 'host'` the dock is measured against the
	// VISIBLE part of `root`, and scrolling changes that box — but only `resize` was wired to
	// `relayout`, because until now nothing in here could move the page. (What `relayout`
	// re-seats is what each style's `layout` owns: the whole bar for the edge docks, and under
	// `caption: 'cursor'` the Exit chip only — the balloon is placed per beat by `place`, so it
	// picks up the new geometry on its next show rather than here.) A stage
	// that scrolls owes the re-seat for its own scroll. Unconditionally, without measuring the
	// target twice to find out whether it actually moved: `relayout` returns immediately under
	// the default bounds, and under `'host'` it is idempotent and costs about what the
	// comparison would have cost anyway. (A scroll the VIEWER performs mid-run still goes
	// unseated; that one is pre-existing and noted in the decision record.)
	//
	// AND IT CLEARS THE CAPTION. `nearest` lands an off-screen target flush with the edge the
	// caption is painted against, so the scroll that put the target "in view" put it under the
	// tour's own chrome — see `chromeInset` above for the two measurements. The room is asked
	// for with `scroll-margin`, which is the platform's own mechanism for exactly this ("leave
	// this much space for the fixed thing over there") and, decisively, lets the BROWSER keep
	// choosing which ancestor scrolls. Correcting the scroll ourselves afterwards would mean
	// re-deriving that choice, which is the guess `revealTail` was written to stop making.
	//
	// The property is set INLINE and restored in a `finally`, because it is the host's element:
	// a tour must not leave a `scroll-margin` behind on a page it was only visiting. Restoring to
	// the previous inline value (usually `''`) puts any stylesheet-supplied value back.
	const reveal = (src: RectSource): void => {
		if (destroyed || typeof src.scrollIntoView !== 'function') return;
		/** One scroll, with the `behavior` retry. False means the source refused outright. */
		const into = src.scrollIntoView.bind(src);
		const scroll = (block: ScrollLogicalPosition): boolean => {
			try {
				into({ block, inline: 'nearest', behavior: 'instant' });
			} catch {
				try {
					into({ block, inline: 'nearest' });
				} catch {
					return false; // a host-supplied source may refuse entirely; a cue that cannot scroll still plays
				}
			}
			return true;
		};
		// SCROLL FIRST, THEN ASK WHETHER IT LANDED UNDER THE CAPTION. The order is not a style
		// choice: everything in a beat that reads this rect means "where the target is NOW", and an
		// arm in reveal.test.ts pins that the scroll precedes every read. Deciding the margin from
		// a PRE-scroll rect would have put a measurement first — and it would have been the wrong
		// measurement anyway, since whether a target ends up under the caption is a fact about
		// where it lands, not where it started.
		if (!scroll('nearest')) return;
		roomForTall(src);
		const ins = chromeInset();
		const el = src as Partial<Element> & Partial<HTMLElement>;
		const styled = typeof el.setAttribute === 'function' && typeof el.getAttribute === 'function' && el.style ? (el as HTMLElement) : null;
		if (styled && (ins.top > 0 || ins.bottom > 0) && typeof src.getBoundingClientRect === 'function') {
			const box = src.getBoundingClientRect();
			const vh = window.innerHeight;
			// Does it actually need lifting, and is there room to lift it? Both halves matter.
			//
			// AND IS IT EVEN BEHIND THE CAPTION? A centered `progress` pill is 380px wide; a target
			// in the 1060px of clear space beside it on a 1440px window is not covered by anything,
			// and scrolling the page to "clear" it moved the viewer's world for nothing. Edges only
			// touching is not an overlap, which is why both tests are strict.
			const bandLeft = ins.left;
			const bandRight = window.innerWidth - ins.right;
			const overlapsX = box.right > bandLeft && box.left < bandRight;
			const intrudes = overlapsX && (ins.bottom > 0 ? box.bottom > vh - ins.bottom : box.top < ins.top);
			// A TARGET THAT NO LONGER FITS GETS NO MARGIN, and skipping is the only safe answer.
			// Per CSSOM-View, `nearest` acts on the scroll-MARGIN box: once that box is taller than
			// the viewport, a target that was fully visible has one edge in and one out, so
			// `nearest` aligns the far edge and pushes the near one OFF SCREEN — a 500px target
			// with a 230px band in a 659px window ends 71px above the top. Shipped tours point at
			// whole panes, so this is the ordinary case rather than a corner, and leaving such a
			// target alone is right anyway: it is far too big to hide under a caption.
			const fits = box.height > 0 && box.height + ins.top + ins.bottom <= vh;
			if (intrudes && fits) {
				// The scroll is synchronous, so nothing can write between the borrow and the
				// restore. The restore goes through CSSOM rather than `setAttribute('style', …)`
				// because a host CSP without `'unsafe-inline'` for style ATTRIBUTES blocks the
				// attribute write while allowing the property write — which would strand our value
				// on the host's element permanently. (CSSOM re-serializes the declaration, so an
				// attribute may come back normalized; it is never semantically changed.) The
				// attribute is removed outright when the element had none, so a tour that was only
				// visiting leaves no `style=""` behind either.
				const hadAttr = styled.getAttribute('style');
				const had = { top: styled.style.scrollMarginTop, bottom: styled.style.scrollMarginBottom };
				try {
					if (ins.top > 0) styled.style.scrollMarginTop = `${Math.round(ins.top)}px`;
					if (ins.bottom > 0) styled.style.scrollMarginBottom = `${Math.round(ins.bottom)}px`;
					// `end` / `start`, NOT `nearest`, and this is an ENGINE fact rather than a
					// preference. Measured on both: with the target already flush against the edge,
					// Chromium's `nearest` ignores the scroll-margin entirely and scrolls nothing,
					// while WebKit honors it. `end` moves the margin box's end edge to the
					// scrollport's on both. `nearest` is still right for the FIRST pass — it is what
					// makes a reveal safe to run before every aim, since an in-view target moves
					// nothing — but by here the decision that this target is covered has already
					// been taken, and the alignment is no longer in question.
					scroll(ins.top > 0 ? 'start' : 'end');
				} finally {
					styled.style.scrollMarginTop = had.top;
					styled.style.scrollMarginBottom = had.bottom;
					if (hadAttr === null) styled.removeAttribute('style');
				}
			}
		}
		relayout();
		// The scroll moved the host's visible box, so the band the caption covers moved with it.
		// Every other re-seat site pairs these two; this one did not, and under `bounds: 'host'`
		// that left the PUBLISHED number describing the pre-scroll geometry until some later
		// caption change happened to differ from it.
		publishChromeInset();
	};

	// Every write to the cursor's opacity goes through here, so a host's `setCursorVisible(false)`
	// cannot be quietly undone by an intro or a gesture that hard-sets opacity to 1.
	let cursorHidden = false;
	// Nothing is on screen until the first frame paints the cursor (it is created at opacity 0).
	// A host that hides it before then (Present and the exported player hide a new stage at once)
	// must get no fade: fading 1 → 0 from a cursor never shown drew a full arrow at the center of
	// the slide for 180 ms, and over a second in a video capture (the red team, 2026-09-27).
	let painted = false;
	const paintCursorOpacity = (): void => {
		cursor.style.opacity = cursorHidden ? '0' : '1';
	};
	function setCursorVisible(visible: boolean): void {
		if (destroyed || cursorHidden === !visible) return;
		cursorHidden = !visible;
		// Cross-fade rather than pop: a host that hides on every unresolvable cue would otherwise
		// flicker the pointer several times a slide. 'still' snaps (content cadence collapses);
		// 'legible' keeps the fade, which is opacity-only and therefore motion-safe.
		if (!still && painted) cursor.animate([{ opacity: visible ? 0 : 1 }, { opacity: visible ? 1 : 0 }], { duration: 180, easing: 'ease-out' });
		paintCursorOpacity();
	}

	requestAnimationFrame(() => {
		if (destroyed) return;
		relayout();
		stepAside(); // off the app's own controls from the start
		publishChromeInset();
		dock.style.opacity = '1';
		paintCursorOpacity();
		painted = true;
	});

	// A rAF-driven tween of the cursor toward a destination, racing the signal.
	//
	// The destination is a THUNK, re-evaluated every frame, so a glide that is already in
	// flight when the host reflows lands on the target's new position instead of its old one
	// (#1400). A thunk that returns null keeps the last known destination — a target that
	// vanished mid-glide should let the cursor settle, not snap to the origin.
	function tween(to: () => { x: number; y: number } | null, dur: number, signal?: AbortSignal): Promise<void> {
		const fromX = cx;
		const fromY = cy;
		let dest = to() ?? { x: cx, y: cy };
		const start = clockNow(signal);
		// One phase per movement, so the arc's direction and the tremor's offset differ from glide
		// to glide the way a real hand's do — and reproduce exactly on a replay of the same run.
		const phase = handPhase(++moveSeq);
		return new Promise((resolve, reject) => {
			// An abandoned glide must not leave the hand's displacement painted: the next beat may
			// place the cursor without tweening, and it would sit `hx,hy` off the point it was
			// given — a permanent, compounding offset from one interrupted move.
			// An abandoned glide KEEPS the pixels it was last painted at and adopts them as the
			// logical position. Zeroing the displacement and repainting was correct about the state
			// and wrong about the picture: it snapped the cursor by up to the displacement's whole
			// amplitude in one frame, on the retarget path Present takes for every block change.
			// Adopting is exact in both — nothing moves, and the next glide starts from where the
			// hand actually is.
			const settleHand = () => {
				cx += hx;
				cy += hy;
				hx = 0;
				hy = 0;
			};
			const onAbort = () => {
				settleHand();
				reject(new AbortError());
			};
			signal?.addEventListener('abort', onAbort, { once: true });
			const tick = (now: number) => {
				// A teardown mid-glide SETTLES the promise rather than abandoning it. Dropping the
				// frame loop used to leave `point()` pending forever, held by whatever awaited it —
				// resolve, because teardown is terminal and there is nothing left to await.
				if (destroyed) {
					settleHand();
					signal?.removeEventListener('abort', onAbort);
					resolve();
					return;
				}
				if (signal?.aborted) return; // the abort listener rejects; do not settle twice
				dest = to() ?? dest;
				// Clamped at BOTH ends. `now` is the rAF timestamp, which is not guaranteed to be
				// at or after the `performance.now()` we started from (it is the frame's own
				// origin-relative time, and a frame already in flight can carry an earlier one). A
				// negative `t` runs `easeInOut` outside its domain and extrapolates: measured a
				// cursor thrown to left=27306px before it came back. Clamping costs nothing.
				const t = Math.min(1, Math.max(0, (now - start) / dur));
				const e = easeInOut(t);
				// THE HAND rides the path, not the destination. `handOffset`'s envelope is zero at
				// both ends, so the glide still starts where the cursor is and lands exactly on
				// `dest` — the property every deictic gesture's ink and every `gestureRest` answer
				// is built on. The offset is resolved into screen axes here, because "along" and
				// "across" mean nothing until there is a direction of travel.
				const dx = dest.x - fromX;
				const dy = dest.y - fromY;
				const dist = Math.hypot(dx, dy);
				if (hand > 0 && dist > 1) {
					const ux = dx / dist;
					const uy = dy / dist;
					const { along, across } = handOffset(t, dist, phase, hand, now - start);
					hx = ux * along - uy * across;
					hy = uy * along + ux * across;
				} else {
					hx = 0;
					hy = 0;
				}
				place(fromX + dx * e, fromY + dy * e);
				if (t < 1) onFrame(signal, tick);
				else {
					// Land clean. The envelope already reaches zero at t=1, but a frame loop can be
					// cut short by a clamp, and a cursor left permanently a pixel off its logical
					// position would drift by that pixel on every subsequent glide.
					hx = 0;
					hy = 0;
					paintCursorAt();
					signal?.removeEventListener('abort', onAbort);
					resolve();
				}
			};
			onFrame(signal, tick);
		});
	}
	/** Tween to a fixed point (the dock, a stored origin) — the thunk form's degenerate case. */
	const tweenTo = (tx: number, ty: number, dur: number, signal?: AbortSignal) => tween(() => ({ x: tx, y: ty }), dur, signal);

	// The anticipation cue — a streak from the cursor toward the target + two ping rings
	// where it lands, so the eye leads the glide. Non-blocking.
	function anticipate(src: RectSource): void {
		if (reduced || destroyed) return;
		const r0 = liveRect(src);
		if (!r0) return;
		const { x: tx, y: ty } = aimAt(r0);
		const ang = (Math.atan2(ty - cy, tx - cx) * 180) / Math.PI;
		const dist = Math.hypot(tx - cx, ty - cy);
		spawnFx(
			cx,
			cy,
			`height:5px;border-radius:5px;width:${Math.min(dist, 220)}px;transform-origin:left center;background:linear-gradient(90deg,transparent 4%,${A});box-shadow:0 0 12px ${A};`,
			[
				{ transform: `translate(0,-50%) rotate(${ang}deg) scaleX(0)`, opacity: 0 },
				{ transform: `translate(0,-50%) rotate(${ang}deg) scaleX(1)`, opacity: 1, offset: 0.55 },
				{ transform: `translate(0,-50%) rotate(${ang}deg) scaleX(1)`, opacity: 0 },
			],
			{ duration: 720, easing: 'cubic-bezier(.2,.7,.3,1)' },
			760,
		);
		for (let k = 0; k < 2; k++)
			spawnFx(
				tx,
				ty,
				`width:44px;height:44px;border-radius:50%;border:2.5px solid ${A};box-shadow:${RING_SHADOW};opacity:0;`,
				[
					{ transform: 'translate(-50%,-50%) scale(.35)', opacity: 0.8 },
					{ transform: 'translate(-50%,-50%) scale(2.0)', opacity: 0 },
				],
				{ duration: 1350, delay: k * 300, easing: 'ease-out' },
				1750 + k * 320,
			);
	}

	/** The width Fitts's law should use for a target: its SMALLER dimension, which is the one a
	 *  pointer has to be accurate about. Conservative on purpose — a narrower assumed target buys
	 *  more travel time, never less. */
	const fittsWidth = (r: DOMRect | null): number => (r ? Math.max(1, Math.min(r.width, r.height)) : NaN);

	async function moveToEl(src: RectSource, signal?: AbortSignal): Promise<void> {
		// NO `reveal()` HERE, deliberately, even though this is the choke point every aimed move
		// goes through. By the time a `point()` reaches it, two other things have already read the
		// target's rect — the anticipation streak + ping, and the register beat's `alreadyAimed` —
		// and a scroll after those prices them at the target's OLD position. The ping is the
		// visible one: it would flash where the target used to be while the cursor glided to where
		// it now is. So each verb reveals at the TOP of its own beat (`point`, `drag`, `gesture`),
		// which is also the only place that is once per beat.
		// Re-read the rect at glide time AND on every frame of the glide (D4.1, #1400): the
		// host may have scrolled or reflowed since the beat began, and may still be reflowing.
		const aim = () => {
			const r = liveRect(src);
			return r ? aimAt(r) : null;
		};
		const first = aim();
		if (!first) return;
		const r0 = liveRect(src);
		if (r0) lastAim = { left: r0.left, top: r0.top, width: r0.width, height: r0.height };
		stepAside();
		if (reduced) {
			place(first.x, first.y);
			return wait(160, signal);
		}
		// Fitts's law, not distance. The old law was linear in distance and blind to the target,
		// so landing on a 16px icon took exactly as long as landing on a 300px card — and a hand
		// does not work that way. `pacing.travelMs` keeps the same 300–820ms envelope and spends
		// it where the difficulty actually is.
		const dur = pacing.travelMs(Math.hypot(first.x - cx, first.y - cy), fittsWidth(r0)) * pace;
		return tween(aim, dur, signal);
	}

	async function press(signal?: AbortSignal): Promise<void> {
		if (destroyed) return;
		if (silenced.has('press')) return wait(reduced ? 80 : 300 * pace, signal);
		cursor.animate(
			[
				{ transform: 'translate(-50%,-50%) scale(1)' },
				{ transform: 'translate(-50%,-50%) scale(0.78)' },
				{ transform: 'translate(-50%,-50%) scale(1)' },
			],
			{ duration: 420, easing: 'ease-out' },
		);
		// The in-place cursor scale pulse above is the tap's non-vestibular feedback and always
		// plays. The expanding click ring + 10 radiating spark bars ARE vestibular (an outward
		// sweep), so the 'legible'/'still' tiers suppress them — same contract intro() honors for
		// its opening rings. The cursor pulse alone still marks where the tap landed.
		if (!reduced) {
			spawnFx(
				cx,
				cy,
				`width:44px;height:44px;border-radius:50%;border:3.5px solid ${A};box-shadow:${RING_SHADOW};`,
				[
					{ transform: 'translate(-50%,-50%) scale(.25)', opacity: 1 },
					{ transform: 'translate(-50%,-50%) scale(2.7)', opacity: 0 },
				],
				{ duration: 950, easing: 'cubic-bezier(.2,.7,.3,1)' },
				1000,
			);
			for (let i = 0; i < 10; i++) {
				const a = (i / 10) * Math.PI * 2;
				spawnFx(
					cx,
					cy,
					`width:15px;height:3.5px;border-radius:3px;background:${A};box-shadow:${BAR_SHADOW};transform-origin:center;`,
					[
						{ transform: `translate(-50%,-50%) rotate(${a}rad) translateX(10px)`, opacity: 1 },
						{ transform: `translate(-50%,-50%) rotate(${a}rad) translateX(44px)`, opacity: 0 },
					],
					{ duration: 820, easing: 'ease-out' },
					860,
				);
			}
		}
		return wait(reduced ? 80 : 480, signal);
	}

	async function drag(from: Target, to: Target, signal?: AbortSignal): Promise<DragHandle> {
		const fromEl = resolveSource(from);
		const toEl = resolveSource(to);
		// Pick up: glide to `from` + a grab pulse. The drop target has been revealed since D4.1;
		// the thing being PICKED UP owed it just as much — a drag that starts off-screen is a
		// hand appearing from nowhere carrying something the viewer never saw it take.
		if (fromEl) {
			reveal(fromEl);
			await moveToEl(fromEl, signal);
			if (!reduced)
				spawnFx(
					cx,
					cy,
					`width:30px;height:30px;border-radius:50%;border:2.5px solid ${A};box-shadow:${RING_SHADOW};`,
					[
						{ transform: 'translate(-50%,-50%) scale(1.6)', opacity: 0 },
						{ transform: 'translate(-50%,-50%) scale(.5)', opacity: 1 },
					],
					{ duration: 360, easing: 'ease-out' },
					400,
				);
			await wait(reduced ? 60 : 240, signal);
		}
		// A carried chip rides with the cursor (reads as "holding", not a plain move).
		const carried = doc.createElement('div');
		carried.style.cssText =
			`position:absolute;left:${cx}px;top:${cy}px;z-index:7;width:14px;height:14px;border-radius:4px;background:${A};` +
			'box-shadow:0 4px 10px rgba(0,0,0,.3),0 0 0 2px var(--vt-cursor-stroke);transform:translate(-50%,-50%);pointer-events:none;opacity:.92;';
		layer.appendChild(carried);
		let carrying = true;
		const followLoop = () => {
			if (!carrying || destroyed) return;
			carried.style.left = `${cx}px`;
			carried.style.top = `${cy}px`;
			requestAnimationFrame(followLoop);
		};
		requestAnimationFrame(followLoop);
		// Glide to `to` — re-read the rect at glide time + scroll it into view (D4.1), since the
		// reorder reflow hasn't happened yet (that waits on the gated drop).
		if (toEl) {
			reveal(toEl);
			// The scroll above is exactly the case a snapshot gets wrong, so aim LIVE (#1400).
			const aim = () => {
				const r = liveRect(toEl);
				return r ? aimAt(r) : null;
			};
			const first = aim();
			if (first) {
				if (reduced) place(first.x, first.y);
				else await tween(aim, Math.max(300, Math.min(820, Math.hypot(first.x - cx, first.y - cy))), signal);
			}
		}
		const stopCarry = () => {
			carrying = false;
			carried.remove();
		};
		return {
			async drop(sig?: AbortSignal) {
				if (destroyed) return;
				if (!reduced)
					spawnFx(
						cx,
						cy,
						`width:36px;height:36px;border-radius:50%;border:3px solid ${A};box-shadow:${RING_SHADOW};`,
						[
							{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 1 },
							{ transform: 'translate(-50%,-50%) scale(2)', opacity: 0 },
						],
						{ duration: 600, easing: 'ease-out' },
						650,
					);
				stopCarry();
				await wait(reduced ? 40 : 240, sig ?? signal);
			},
			async snapBack(sig?: AbortSignal) {
				// Glide back to `from` + a shake — the honest "the move didn't happen". The list
				// has NOT reordered (the drop was gated on an act that failed), but the host may
				// have re-rendered on the failure, so aim live here too.
				//
				// AND REVEAL `from` AGAIN, because the drag itself may have moved the page: the
				// glide to `to` scrolled it into view, and on a long list that can leave the place
				// the item came from off-screen. Aiming live tracks it there faithfully — off the
				// bottom of the window, where the shake that is supposed to say "it didn't happen"
				// says nothing at all.
				//
				// THE REDUCED TIER HAS TO BE PUT BACK EXPLICITLY, and getting that wrong is how the
				// first draft of this reveal broke the a11y path it was meant to help: `legible` and
				// `still` run no glide, so the scroll moved the page while `cx`/`cy` — viewport
				// coordinates taken before it — stayed on `to`. Measured on that draft at a 768px
				// window, the cursor sat at y=2415 and shook there. `place()` is the same instant
				// landing `moveToEl` gives these tiers, and it is motion-safe: a jump is not a
				// vestibular sweep.
				if (fromEl) reveal(fromEl);
				if (fromEl && !reduced) {
					await tween(
						() => {
							const r = liveRect(fromEl);
							return r ? aimAt(r) : null;
						},
						360,
						sig ?? signal,
					).catch(() => {});
				} else if (fromEl) {
					const r = liveRect(fromEl);
					if (r) {
						const p = aimAt(r);
						place(p.x, p.y);
					}
				}
				stopCarry();
				await shake(sig ?? signal).catch(() => {});
			},
		};
	}

	// A small SVG glyph that blooms at a point — used by check / cross.
	function glyphBloom(x: number, y: number, path: string): void {
		spawnFx(
			x,
			y,
			`width:52px;height:52px;`,
			[
				{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 },
				{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.35 },
				{ transform: 'translate(-50%,-50%) scale(1.1)', opacity: 1, offset: 0.8 },
				{ transform: 'translate(-50%,-50%) scale(1.25)', opacity: 0 },
			],
			{ duration: 1100, easing: 'cubic-bezier(.2,.8,.3,1)' },
			1200,
		);
		// The glyph itself, layered over the bloom node's box via innerHTML on a sibling.
		const g = doc.createElement('div');
		g.style.cssText = `position:absolute;left:${x}px;top:${y}px;z-index:6;transform:translate(-50%,-50%);pointer-events:none;`;
		g.innerHTML =
			`<svg width="40" height="40" viewBox="0 0 24 24" fill="none"><path d="${path}" stroke="${A}" stroke-width="3" ` +
			'stroke-linecap="round" stroke-linejoin="round" style="filter:drop-shadow(0 0 6px var(--vt-accent))"/></svg>';
		layer.appendChild(g);
		g.animate(
			[
				{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 },
				{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.4 },
				{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.8 },
				{ transform: 'translate(-50%,-50%) scale(1)', opacity: 0 },
			],
			{ duration: 1200, easing: 'ease-out' },
		);
		window.setTimeout(() => g.remove(), 1250);
	}

	async function circleGesture(src: RectSource, signal?: AbortSignal, opts?: GestureOptions): Promise<void> {
		const r0 = liveRect(src);
		if (!r0) return;
		// The RING, when it is used deictically: `clearance` inflates both the ink and the orbit
		// so a small target is circled rather than covered. Default 0 keeps every tour written
		// before this byte-identical — the ring is still drawn ON the target's own box.
		const { notable, alpha, u } = inkOf(opts);
		// The INK takes only the proportional share of the clearance: the host sizes the clearance
		// for a hand held at `HAND_MIN` on a small slide, and a ring inflated by that floor is
		// larger than its target warrants. The orbit rides the same ring.
		// A TRADE-OFF below the hand's floor: on a slide shown under ~0.34 of its size (a phone player)
		// the hand, held at `HAND_MIN`, is wider than this proportional ring's outset, so the orbiting
		// hand can touch a small target. The owner asked for marks in proportion; the hand stays legible.
		const out = clearanceOf(opts) ? INK_OUT * u + clearanceOf(opts) * (u / handScale(u)) : 0;
		// THE HOST'S ROOM. Each side stops short of the nearest word that is not the target's own.
		const o = sideOutsets(out, opts?.room, 2 * u);
		const bw = (notable ? 4.5 : 3) * u;
		const glow = doc.createElement('div');
		glow.dataset.vtCue = 'circle';
		// `box-sizing:border-box` so the 3px border sits INSIDE the target's box. Without it the
		// ring is drawn 6px wider and taller than the thing it names — the layer lives outside
		// the host's own reset (the Studio scopes `border-box` to `.lx-ui`), so the stage cannot
		// assume one and states its own.
		glow.style.cssText =
			'position:absolute;box-sizing:border-box;z-index:3;' +
			`border-radius:${14 * u + Math.min(o.top, o.right, o.bottom, o.left)}px;border-style:solid;border-color:${A};border-width:${bw}px;box-shadow:0 0 0 ${1.5 * u}px var(--vt-glow-halo),0 0 ${36 * u}px ${2 * u}px ${A};opacity:0;pointer-events:none;`;
		// The ring TRACKS its target for its whole life (#1400) — placed now, corrected every
		// frame. This is what makes the cue honest when the host is still settling: whatever the
		// ring is drawn around, it is the target's CURRENT box, never a snapshot of an older one.
		let box = r0;
		const paint = (r: DOMRect) => {
			box = r;
			glow.style.left = `${r.left - o.left}px`;
			glow.style.top = `${r.top - o.top}px`;
			glow.style.width = `${r.width + o.left + o.right}px`;
			glow.style.height = `${r.height + o.top + o.bottom}px`;
		};
		paint(r0);
		layer.appendChild(glow);
		glow.animate([{ opacity: 0 }, { opacity: alpha - 0.05, offset: 0.22 }, { opacity: alpha - 0.05, offset: 0.75 }, { opacity: 0 }], {
			duration: 1600,
			easing: 'ease-in-out',
		});
		let tracking = true;
		const track = () => {
			if (!tracking || destroyed) return;
			const r = liveRect(src);
			if (r) paint(r);
			requestAnimationFrame(track);
		};
		requestAnimationFrame(track);
		const stopTracking = () => {
			tracking = false;
			glow.remove();
		};
		window.setTimeout(stopTracking, 1700);
		// The reduced tier still owns its ink. Returning the bare `wait` here skipped the promise
		// below — the only thing that disposed the ring on an abort — so on a reduced-motion device
		// every retarget left the previous ring painted over the previous target for up to 1.7s,
		// stacking with the next one. `withInk` is the same disposer the deictic four use.
		if (reduced) return withInk(stopTracking, () => wait(500, signal));
		// The orbit rides the SAME live box, so the cursor circles where the ring is drawn —
		// the two cues cannot disagree, because there is one source of geometry for both.
		const a0 = Math.atan2(cy - (r0.top + r0.height / 2), cx - (r0.left + r0.width / 2));
		const dur = 1400;
		const start = clockNow(signal);
		return new Promise((resolve, reject) => {
			const onAbort = () => {
				stopTracking();
				reject(new AbortError());
			};
			signal?.addEventListener('abort', onAbort, { once: true });
			const tick = (now: number) => {
				// A teardown mid-orbit SETTLES, exactly as `tween` does: dropping the frame loop left
				// `gesture('circle')` pending forever, holding whatever awaited it — and with it the
				// target, its range and the frame document. `destroy()` is documented as terminal and
				// idempotent, so there is nothing left to await; an ABORT still rejects, via onAbort.
				if (destroyed) {
					stopTracking();
					signal?.removeEventListener('abort', onAbort);
					resolve();
					return;
				}
				if (signal?.aborted) return; // the abort listener rejects; do not settle twice
				const t = Math.min(1, (now - start) / dur);
				const a = a0 + easeInOut(t) * Math.PI * 2 * 1.25;
				const mx = box.left + (box.width + o.right - o.left) / 2;
				const my = box.top + (box.height + o.bottom - o.top) / 2;
				// The orbit radius carries `out` too, so a ring drawn with clearance is ORBITED with
				// clearance — otherwise the ink would clear a small target while the cursor sat on it.
				place(mx + (Math.min(box.width * 0.42, 260 * u) + (o.left + o.right) / 2) * Math.cos(a), my + (Math.min(box.height * 0.42, 180 * u) + (o.top + o.bottom) / 2) * Math.sin(a));
				if (t < 1) onFrame(signal, tick);
				else {
					signal?.removeEventListener('abort', onAbort);
					resolve();
				}
			};
			onFrame(signal, tick);
		});
	}

	// ── The DEICTIC set — naming a piece of the host's CONTENT ───────────────────────────
	//
	// Four gestures (five with `circle`) that say "this", picked by the SHAPE of the thing
	// being named. What separates them from the five above — which are all about the tour's
	// own state — is the property they share:
	//
	//   THE CURSOR'S POSITION IS A CONSEQUENCE OF THE STROKE.
	//
	// Each one glides along its own ink and stops where the ink stops (`gestureRest`), and
	// every one of those endings is outside the target's box by `clearance`. A pointer placed
	// independently has to be CHECKED against what it might be covering, which is a search;
	// a pointer that rides the stroke cannot cover the thing the stroke is drawn around.
	//
	// All four track their target every frame for their whole life (#1400) and all four honor
	// the three-tier motion policy: `legible` keeps the CUE (knowing where to look is content)
	// and drops the sweep — ink fades in place, the cursor teleports to rest; `still` also
	// collapses the dwell.

	/** Ink weight + dwell for the two emphasis levels. The HOST decides which; here it is only
	 *  ever "heavier and held longer", never a different gesture (that would put two inputs on
	 *  one output, and the shape rule would lose every argument it had with emphasis). */
	const inkOf = (o?: GestureOptions) => {
		const notable = o?.strength === 'notable';
		const u = unitOf(o);
		return { notable, u, weight: (notable ? 5 : 3) * u, alpha: notable ? 1 : 0.9, hold: still ? 160 : notable ? 1500 : 1050 };
	};
	// NOT `Math.max(0, x)` — `Math.max(0, NaN)` is NaN, and one NaN reaches `place()`, writes
	// "NaNpx" (which the CSSOM silently drops), and pins the cursor for the REST OF THE SESSION:
	// every later `Math.hypot` is NaN, every eased `t` is NaN, `t < 1` is false, and every
	// subsequent tween resolves having moved nothing. `liveRect` already guards this shape coming
	// from a rect; `clearance` is new public surface and needs the same guard.
	const clearanceOf = (o?: GestureOptions) => (Number.isFinite(o?.clearance) ? Math.max(0, o?.clearance as number) : 0);

	/**
	 * Where a deictic stroke should LEAVE the cursor: the host's explicit `rest` when it gave one,
	 * otherwise the stroke's own ending.
	 *
	 * THE STROKE ENDS THERE, rather than ending at its default and then withdrawing. A host passes
	 * `rest` precisely because it knows the default ending is occupied — so moving there first and
	 * correcting afterwards is a double hop THROUGH the position the host rejected, which is a
	 * visible stutter and, worse, a moment of the cursor sitting on the words it was placed to
	 * avoid. One continuous motion to the right place is what the host asked for.
	 *
	 * `circle` is the exception and keeps the post-gesture withdrawal: its orbit ends a quarter turn
	 * past wherever the cursor came in from, so there is no point in the stroke to redirect.
	 */
	const restOf = (kind: Gesture, opts: GestureOptions | undefined, box: RectLike, rects: readonly RectLike[] | null, pad: number): { x: number; y: number } => {
		const given = opts?.rest != null ? resolveSource(opts.rest) : null;
		const rect = given && liveRect(given);
		if (rect) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
		return gestureRest(kind, box, rects, pad, unitOf(opts)) as { x: number; y: number };
	};

	/** A cue node that re-reads its target every frame for as long as it is on screen. Returns
	 *  the node AND its disposer — the node so the caller can animate the thing it just made
	 *  (reading it back off `layer.lastElementChild` would break the moment any other cue
	 *  appended between the two statements), the disposer so an abort takes the ink away with
	 *  the motion instead of leaving it painted over a slide nobody is on any more. */
	function inkNode(kind: Gesture, src: RectSource, css: string, layout: (el: HTMLElement, r: DOMRect, rects: () => DOMRect[] | null) => void, life: number): { el: HTMLElement; stop: () => void } {
		const el = doc.createElement('div');
		el.setAttribute('aria-hidden', 'true');
		// A stable hook on the ink, in the same spirit as `.vetrina-stage` / `.vetrina-cursor`:
		// these cues are the thing an oracle has to find on a real surface, and matching them by
		// inline style (`div[style*="border-radius:14px"]`) is how a test ends up pinned to a
		// decoration value rather than to the cue.
		el.dataset.vtCue = kind;
		el.style.cssText = `position:absolute;box-sizing:border-box;pointer-events:none;${css}`;
		// The rect list is a THUNK, not a value: `bracket` and `circle` never read it, and computing
		// it eagerly cost them a cross-frame `getClientRects()` every animation frame for something
		// they discard. Cheap per frame is the only budget a cue on the narration path has.
		const paint = () => {
			const r = liveRect(src);
			if (r) layout(el, r, () => liveRects(src));
		};
		paint();
		layer.appendChild(el);
		let tracking = true;
		const tick = () => {
			if (!tracking || destroyed) return;
			paint();
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		let stopped = false;
		const stop = () => {
			if (stopped) return;
			stopped = true;
			tracking = false;
			el.remove();
		};
		window.setTimeout(stop, life);
		return { el, stop };
	}

	/** The travel INTO a gesture — from wherever the hand was resting to where the stroke begins. */
	async function approach(x: number, y: number, signal?: AbortSignal): Promise<void> {
		if (reduced) {
			place(x, y);
			return wait(still ? 40 : 140, signal);
		}
		return tweenTo(x, y, Math.max(260, Math.min(720, Math.hypot(x - cx, y - cy))) * pace, signal);
	}

	/** Run a deictic gesture's motion, guaranteeing the ink is disposed on abort as well as on
	 *  completion — every one of them owns a tracked node and a rAF loop. */
	async function withInk(stop: () => void, body: () => Promise<void>): Promise<void> {
		try {
			await body();
		} catch (e) {
			stop();
			throw e;
		}
	}

	/** Sweep the cursor along a stroke and out past its end — the shared motion of underline
	 *  and wash. `bands` are the line rectangles the ink was painted on. */
	async function sweepAlong(bands: readonly DOMRect[], rest: { x: number; y: number }, pad: number, signal?: AbortSignal, u = 1): Promise<void> {
		if (reduced) {
			place(rest.x, rest.y);
			return wait(still ? 60 : 200, signal);
		}
		for (let i = 0; i < bands.length; i++) {
			const b = bands[i];
			const y = b.top + b.height + INK_GAP * u + pad;
			// Start of the line — but only for the FIRST band; a wrapped phrase reads as one
			// continuous highlighter stroke, so the hand drops to the next line's start rather
			// than being re-placed there.
			if (i === 0) await approach(b.left, y, signal);
			else await tweenTo(b.left, y, 180 * pace, signal);
			// THE STROKE IS ALWAYS STROKED. The last band used to travel straight to `rest` instead
			// of along its own line, which is fine when `rest` is the stroke's own ending (it is
			// past the line's right edge, so the trip IS the sweep) and destroys the gesture when it
			// is anywhere else: a host rest to the LEFT — which is what `pointerAnchor` returns in
			// the overwhelming majority of cases — made the hand approach the line's start and then
			// move backwards over the words while the ink drew itself. The sweep, which is the whole
			// gesture, did not happen. So the line is swept first, and `rest` is a withdrawal from
			// its end.
			await tweenTo(b.left + b.width, y, Math.max(300, Math.min(900, Math.abs(b.width) * 1.15)) * pace, signal);
		}
		// …then out to where the hand belongs. Skipped when the stroke already ended there, so the
		// common case stays one continuous motion rather than a sweep plus a nudge.
		if (Math.hypot(rest.x - cx, rest.y - cy) > 1) await tweenTo(rest.x, rest.y, Math.max(240, Math.min(760, Math.hypot(rest.x - cx, rest.y - cy) * 1.15)) * pace, signal);
	}

	/** UNDERLINE — "this line". A stroke swept along the baseline of a single line of text.
	 *  The workhorse: it lives in the descender gap, so it occludes nothing by construction. */
	async function underlineGesture(src: RectSource, opts: GestureOptions | undefined, signal?: AbortSignal): Promise<void> {
		const r0 = liveRect(src);
		if (!r0) return;
		const { weight, alpha, hold, u } = inkOf(opts);
		const pad = clearanceOf(opts);
		const life = hold + 900;
		// THE INK FOLLOWS THE LINE, THE CURSOR CLEARS THE BOX (see `gestureRest`). Underline is
		// the one-line gesture, so it strokes the first line rect the target offers and falls
		// back to the bounding box for a host that offers none.
		const line0 = () => liveRects(src)?.[0] ?? liveRect(src);
		const l0 = line0() ?? r0;
		const { el, stop } = inkNode(
			'underline',
			src,
			`z-index:3;height:${weight}px;border-radius:${weight}px;background:${A};box-shadow:0 0 ${10 * u}px ${A},0 0 0 ${u}px var(--vt-glow-halo);transform-origin:left center;opacity:0;`,
			(node, r, rects) => {
				const l = rects()?.[0] ?? r;
				node.style.left = `${l.left}px`;
				node.style.top = `${l.top + l.height + INK_GAP * u}px`;
				node.style.width = `${l.width}px`;
			},
			life,
		);
		const rest = restOf('underline', opts, r0, [l0], pad);
		return withInk(stop, async () => {
			await approach(l0.left, l0.top + l0.height + INK_GAP * u + pad, signal);
			const draw = reduced
				? [{ opacity: 0 }, { opacity: alpha, offset: 0.18 }, { opacity: alpha, offset: 0.82 }, { opacity: 0 }]
				: [
						{ transform: 'scaleX(0)', opacity: alpha },
						{ transform: 'scaleX(1)', opacity: alpha, offset: 0.42 },
						{ transform: 'scaleX(1)', opacity: alpha, offset: 0.82 },
						{ transform: 'scaleX(1)', opacity: 0 },
					];
			el.animate?.(draw, { duration: life, easing: 'cubic-bezier(.2,.8,.3,1)' });
			await sweepAlong([l0], rest, pad, signal, u);
		});
	}

	/** TRACE — "follow this line". A stroke drawn through the target's points in order, left to
	 *  right, with the hand riding it: a chart line read as the motion it is. The points are the
	 *  centers of the target's line rects (a series offers its own dots), so the stroke is built from
	 *  rects like every other gesture and needs no path geometry across a frame. Fewer than two
	 *  points is not a line, and the gesture draws a bracket around the target instead. */
	async function traceGesture(src: RectSource, opts: GestureOptions | undefined, signal?: AbortSignal): Promise<void> {
		const r0 = liveRect(src);
		if (!r0) return;
		const centers = (rects: readonly DOMRect[] | null) => (rects ?? []).map((r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })).sort((a, b) => a.x - b.x);
		const p0 = centers(liveRects(src));
		if (p0.length < 2) return bracketGesture(src, opts, signal);
		const { weight, alpha, hold, u } = inkOf(opts);
		const pad = clearanceOf(opts);
		const life = hold + 900 + p0.length * 140;
		const pointsOf = (pts: readonly { x: number; y: number }[]) => pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
		const { el, stop } = inkNode(
			'trace',
			src,
			'z-index:3;left:0;top:0;width:100%;height:100%;overflow:visible;',
			(node, _r, rects) => {
				const line = node.querySelector('polyline');
				if (line) line.setAttribute('points', pointsOf(centers(rects())));
			},
			life,
		);
		el.innerHTML = `<svg width="100%" height="100%" style="overflow:visible"><polyline pathLength="1" fill="none" stroke="${A}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1" stroke-dashoffset="1" style="filter:drop-shadow(0 0 ${6 * u}px var(--vt-accent))" points="${pointsOf(p0)}"/></svg>`;
		const rest = restOf('trace', opts, r0, liveRects(src) ?? [r0], pad);
		return withInk(stop, async () => {
			await approach(p0[0].x, p0[0].y, signal);
			const line = el.querySelector('polyline');
			const draw = reduced
				? [
						{ strokeDashoffset: 0, opacity: 0 },
						{ strokeDashoffset: 0, opacity: alpha, offset: 0.18 },
						{ strokeDashoffset: 0, opacity: alpha, offset: 0.82 },
						{ strokeDashoffset: 0, opacity: 0 },
					]
				: [
						{ strokeDashoffset: 1, opacity: alpha },
						{ strokeDashoffset: 0, opacity: alpha, offset: 0.5 },
						{ strokeDashoffset: 0, opacity: alpha, offset: 0.85 },
						{ strokeDashoffset: 0, opacity: 0 },
					];
			line?.animate?.(draw, { duration: life, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
			// The hand rides the stroke point to point, over the half of the life the stroke draws in.
			if (!reduced) {
				const legs = p0.slice(1);
				const leg = (life * 0.5) / Math.max(1, legs.length);
				for (const p of legs) await tweenTo(p.x, p.y, leg, signal);
			}
			if (rest && Math.hypot(rest.x - cx, rest.y - cy) > 1) await tweenTo(rest.x, rest.y, Math.max(240, Math.min(760, Math.hypot(rest.x - cx, rest.y - cy) * 1.15)) * pace, signal);
		});
	}

	/** ENCIRCLE — "this one, among many". A pen stroke drawn around the target: a circle for a
	 *  compact box, an ellipse fitted to a wide or tall one, overshooting its start a little the way
	 *  a hand closes a loop. The hand rides the stroke. Unlike `circle` (a glow on the box and an
	 *  orbit), this is ink a viewer reads as "the presenter circled it". */
	async function encircleGesture(src: RectSource, opts: GestureOptions | undefined, signal?: AbortSignal): Promise<void> {
		const r0 = liveRect(src);
		if (!r0) return;
		const { weight, alpha, hold, u } = inkOf(opts);
		const pad = clearanceOf(opts);
		const life = hold + 1100;
		// The loop: 1.12 turns, starting upper-left, so the end crosses over the start.
		const loop = (r: DOMRect, steps = 48): { x: number; y: number }[] => {
			const cx0 = r.left + r.width / 2;
			const cy0 = r.top + r.height / 2;
			// The bow past the box is capped, so a wide row is circled snugly, not lassoed.
			const rx = r.width / 2 + ENCIRCLE_PAD * u + Math.min(r.width * 0.12, 18 * u);
			const ry = Math.max(r.height / 2 + ENCIRCLE_PAD * u + r.height * 0.18, 16 * u);
			const out: { x: number; y: number }[] = [];
			for (let i = 0; i <= steps; i++) {
				const t = -Math.PI * 0.75 + (i / steps) * Math.PI * 2 * 1.12;
				out.push({ x: cx0 + rx * Math.cos(t), y: cy0 + ry * Math.sin(t) });
			}
			return out;
		};
		const pointsOf = (pts: readonly { x: number; y: number }[]) => pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
		const { el, stop } = inkNode(
			'encircle',
			src,
			'z-index:3;left:0;top:0;width:100%;height:100%;overflow:visible;',
			(node, r) => {
				const line = node.querySelector('polyline');
				if (line) line.setAttribute('points', pointsOf(loop(r)));
			},
			life,
		);
		const p0 = loop(r0);
		el.innerHTML = `<svg width="100%" height="100%" style="overflow:visible"><polyline pathLength="1" fill="none" stroke="${A}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1" stroke-dashoffset="1" style="filter:drop-shadow(0 0 ${5 * u}px var(--vt-accent))" points="${pointsOf(p0)}"/></svg>`;
		const rest = restOf('encircle', opts, r0, [r0], pad);
		return withInk(stop, async () => {
			await approach(p0[0].x, p0[0].y, signal);
			const line = el.querySelector('polyline');
			const draw = reduced
				? [{ strokeDashoffset: 0, opacity: 0 }, { strokeDashoffset: 0, opacity: alpha, offset: 0.18 }, { strokeDashoffset: 0, opacity: alpha, offset: 0.82 }, { strokeDashoffset: 0, opacity: 0 }]
				: [{ strokeDashoffset: 1, opacity: alpha }, { strokeDashoffset: 0, opacity: alpha, offset: 0.45 }, { strokeDashoffset: 0, opacity: alpha, offset: 0.85 }, { strokeDashoffset: 0, opacity: 0 }];
			line?.animate?.(draw, { duration: life, easing: 'cubic-bezier(.3,.1,.3,1)', fill: 'forwards' });
			if (!reduced) {
				const legs = p0.filter((_, i) => i % 6 === 0).slice(1);
				const leg = (life * 0.45) / Math.max(1, legs.length);
				for (const p of legs) await tweenTo(p.x, p.y, leg, signal);
			}
			if (rest && Math.hypot(rest.x - cx, rest.y - cy) > 1) await tweenTo(rest.x, rest.y, Math.max(240, Math.min(760, Math.hypot(rest.x - cx, rest.y - cy) * 1.15)) * pace, signal);
		});
	}

	/** CONNECT — "from this to that". A curved arrow from the target's FIRST line rect to its LAST,
	 *  the hand traveling along it: a comparison read as the relation it is. The host hands the two
	 *  parts over as the target's rects, as `trace` takes its points. Fewer than two rects draws a
	 *  bracket around the target instead. */
	async function connectGesture(src: RectSource, opts: GestureOptions | undefined, signal?: AbortSignal): Promise<void> {
		const r0 = liveRect(src);
		if (!r0) return;
		const ends = (rects: readonly DOMRect[] | null) => {
			if (!rects || rects.length < 2) return null;
			const a = rects[0];
			const b = rects[rects.length - 1];
			const c = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
			const [p, q] = [c(a), c(b)];
			// Start and end at each box's edge along the line between their centers, not inside it.
			const edge = (r: DOMRect, from: { x: number; y: number }, to: { x: number; y: number }) => {
				const dx = to.x - from.x;
				const dy = to.y - from.y;
				const t = Math.min(dx ? r.width / 2 / Math.abs(dx) : Infinity, dy ? r.height / 2 / Math.abs(dy) : Infinity, 1);
				return { x: from.x + dx * t, y: from.y + dy * t };
			};
			const s0 = edge(a, p, q);
			const e0 = edge(b, q, p);
			// The bow: a quadratic curve lifted off the straight line by a fifth of its length, on the
			// perpendicular (dy, -dx), which bows a left-to-right arrow upward.
			const k = { x: (s0.x + e0.x) / 2 + (e0.y - s0.y) * 0.2, y: (s0.y + e0.y) / 2 - (e0.x - s0.x) * 0.2 };
			return { s0, e0, k };
		};
		const e = ends(liveRects(src));
		if (!e) return bracketGesture(src, opts, signal);
		const { weight, alpha, hold, u } = inkOf(opts);
		const pad = clearanceOf(opts);
		const life = hold + 1100;
		const pathOf = (g: { s0: { x: number; y: number }; e0: { x: number; y: number }; k: { x: number; y: number } }) => {
			const ang = Math.atan2(g.e0.y - g.k.y, g.e0.x - g.k.x);
			const h = 9 * u + weight * 2;
			const l = { x: g.e0.x - h * Math.cos(ang - 0.45), y: g.e0.y - h * Math.sin(ang - 0.45) };
			const r = { x: g.e0.x - h * Math.cos(ang + 0.45), y: g.e0.y - h * Math.sin(ang + 0.45) };
			const f = (p: { x: number; y: number }) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
			return { body: `M${f(g.s0)} Q${f(g.k)} ${f(g.e0)}`, head: `M${f(l)} L${f(g.e0)} L${f(r)}` };
		};
		const { el, stop } = inkNode(
			'connect',
			src,
			'z-index:3;left:0;top:0;width:100%;height:100%;overflow:visible;',
			(node, _r, rects) => {
				const g = ends(rects());
				if (!g) return;
				const d = pathOf(g);
				node.querySelector('.vt-connect-body')?.setAttribute('d', d.body);
				node.querySelector('.vt-connect-head')?.setAttribute('d', d.head);
			},
			life,
		);
		const d0 = pathOf(e);
		el.innerHTML = `<svg width="100%" height="100%" style="overflow:visible"><g fill="none" stroke="${A}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round" style="filter:drop-shadow(0 0 ${5 * u}px var(--vt-accent))"><path class="vt-connect-body" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" d="${d0.body}"/><path class="vt-connect-head" opacity="0" d="${d0.head}"/></g></svg>`;
		const rest = restOf('connect', opts, r0, liveRects(src) ?? [r0], pad);
		return withInk(stop, async () => {
			await approach(e.s0.x, e.s0.y, signal);
			const body = el.querySelector('.vt-connect-body');
			const head = el.querySelector('.vt-connect-head');
			const fade = [{ opacity: alpha }, { opacity: alpha, offset: 0.85 }, { opacity: 0 }];
			body?.animate?.(reduced ? [{ strokeDashoffset: 0, opacity: alpha }, { strokeDashoffset: 0, opacity: 0 }] : [{ strokeDashoffset: 1 }, { strokeDashoffset: 0, offset: 0.4 }, { strokeDashoffset: 0 }], { duration: life, easing: 'cubic-bezier(.3,.1,.3,1)', fill: 'forwards' });
			body?.parentElement?.animate?.(fade, { duration: life, fill: 'forwards' });
			head?.animate?.([{ opacity: 0 }, { opacity: 0, offset: reduced ? 0 : 0.38 }, { opacity: 1, offset: reduced ? 0.05 : 0.42 }, { opacity: 1 }], { duration: life, fill: 'forwards' });
			if (!reduced) {
				const n = 8;
				for (let i = 1; i <= n; i++) {
					const t = i / n;
					const x = (1 - t) * (1 - t) * e.s0.x + 2 * (1 - t) * t * e.k.x + t * t * e.e0.x;
					const y = (1 - t) * (1 - t) * e.s0.y + 2 * (1 - t) * t * e.k.y + t * t * e.e0.y;
					await tweenTo(x, y, (life * 0.4) / n, signal);
				}
			}
			if (rest && Math.hypot(rest.x - cx, rest.y - cy) > 1) await tweenTo(rest.x, rest.y, Math.max(240, Math.min(760, Math.hypot(rest.x - cx, rest.y - cy) * 1.15)) * pace, signal);
		});
	}

	/** WASH — "these words". A highlighter band per line rect of a phrase inside a longer
	 *  block: the only gesture that can name PART of a paragraph without naming the paragraph. */
	async function washGesture(src: RectSource, opts: GestureOptions | undefined, signal?: AbortSignal): Promise<void> {
		const r0 = liveRect(src);
		if (!r0) return;
		const { notable, hold, u } = inkOf(opts);
		const pad = clearanceOf(opts);
		const bands = liveRects(src) ?? [r0];
		const life = hold + 900 + bands.length * 180;
		// One node per band, each tracking the SAME index of the live rect list. A reflow that
		// changes the line count collapses the extras to zero width rather than leaving a band
		// painted where no words are — the #1400 rule applied to a multi-rect cue.
		const nodes = bands.map((_, i) =>
			inkNode(
				'wash',
				src,
				`z-index:2;border-radius:${3 * u}px;background:${A};opacity:0;transform-origin:left center;`,
				(node, r, rects) => {
					const b = (rects() ?? [r])[i];
					if (!b) {
						node.style.width = '0px';
						return;
					}
					node.style.left = `${b.left}px`;
					node.style.top = `${b.top - u}px`;
					node.style.width = `${b.width}px`;
					node.style.height = `${b.height + 2 * u}px`;
				},
				life,
			),
		);
		const stop = () => {
			for (const n of nodes) n.stop();
		};
		// A wash sits OVER the words (an overlay cannot get behind them), so the alpha is the
		// whole design: high enough to read as a highlighter, low enough that the sentence it is
		// naming stays legible underneath. Measured against the ink, not guessed — see the doc.
		const a = notable ? 0.34 : 0.22;
		const rest = restOf('wash', opts, r0, bands, pad);
		return withInk(stop, async () => {
			for (let i = 0; i < nodes.length; i++) {
				nodes[i].el.animate?.(
					reduced
						? [{ opacity: 0 }, { opacity: a, offset: 0.2 }, { opacity: a, offset: 0.84 }, { opacity: 0 }]
						: [
								{ transform: 'scaleX(0)', opacity: a },
								{ transform: 'scaleX(1)', opacity: a, offset: 0.3 },
								{ transform: 'scaleX(1)', opacity: a, offset: 0.84 },
								{ transform: 'scaleX(1)', opacity: 0 },
							],
					{ duration: life - i * 120, delay: i * 120, easing: 'cubic-bezier(.2,.8,.3,1)' },
				);
			}
			await sweepAlong(bands, rest, pad, signal, u);
		});
	}

	/** BRACKET — "this whole block". A soft outline just outside a multi-line block or card;
	 *  the cursor runs down its left side and rests there, the flat hand beside the thing. */
	async function bracketGesture(src: RectSource, opts: GestureOptions | undefined, signal?: AbortSignal): Promise<void> {
		const r0 = liveRect(src);
		if (!r0) return;
		const { notable, alpha, hold, u } = inkOf(opts);
		const pad = clearanceOf(opts);
		const w = (notable ? 4 : 2.5) * u;
		const o = sideOutsets(INK_OUT * u, opts?.room, 2 * u);
		const life = hold + 900;
		const { el, stop } = inkNode(
			'bracket',
			src,
			`z-index:3;border-radius:${16 * u}px;border-style:solid;border-color:${A};border-width:${w}px;box-shadow:0 0 0 ${1.5 * u}px var(--vt-glow-halo),0 0 ${30 * u}px ${2 * u}px ${A};opacity:0;`,
			(node, r) => {
				node.style.left = `${r.left - o.left}px`;
				node.style.top = `${r.top - o.top}px`;
				node.style.width = `${r.width + o.left + o.right}px`;
				node.style.height = `${r.height + o.top + o.bottom}px`;
			},
			life,
		);
		const rest = restOf('bracket', opts, r0, null, pad);
		return withInk(stop, async () => {
			el.animate?.(
				reduced
					? [{ opacity: 0 }, { opacity: alpha, offset: 0.2 }, { opacity: alpha, offset: 0.84 }, { opacity: 0 }]
					: [
							{ transform: 'scale(1.035)', opacity: 0 },
							{ transform: 'scale(1)', opacity: alpha, offset: 0.28 },
							{ transform: 'scale(1)', opacity: alpha, offset: 0.84 },
							{ transform: 'scale(1)', opacity: 0 },
						],
				{ duration: life, easing: 'cubic-bezier(.2,.8,.3,1)' },
			);
			if (reduced) {
				place(rest.x, rest.y);
				return wait(still ? 60 : 220, signal);
			}
			await approach(rest.x, r0.top + Math.min(r0.height * 0.18, 40 * u), signal);
			await tweenTo(rest.x, rest.y, Math.max(280, Math.min(760, r0.height * 0.9)) * pace, signal);
		});
	}

	/** TAP — "this one". A ripple on something small and discrete; a ring around a two-word chip
	 *  would be a dot. The cursor rests just off the corner, tip pointing back at what it named. */
	/** The Guide's tap: a pill around the target, clamped to the host's room, pulsing in place. */
	async function tapPill(src: RectSource, opts: GestureOptions, pad: number, signal?: AbortSignal): Promise<void> {
		const { notable, alpha, hold, u } = inkOf(opts);
		const o = sideOutsets(INK_OUT * u + pad * (u / handScale(u)), opts.room, 2 * u);
		const life = hold + 900;
		const ring = `0 0 0 ${1.5 * u}px var(--vt-ring-halo), 0 0 ${22 * u}px ${2 * u}px var(--vt-accent)`;
		const { el, stop } = inkNode(
			'tap',
			src,
			`z-index:4;border-style:solid;border-color:${A};border-width:${(notable ? 3 : 2.5) * u}px;box-shadow:${ring};opacity:0;`,
			(node, r) => {
				const w = r.width + o.left + o.right;
				const h = r.height + o.top + o.bottom;
				node.style.left = `${r.left - o.left}px`;
				node.style.top = `${r.top - o.top}px`;
				node.style.width = `${w}px`;
				node.style.height = `${h}px`;
				node.style.borderRadius = `${Math.min(w, h) / 2}px`;
			},
			life,
		);
		return withInk(stop, async () => {
			const a = [{ opacity: 0 }, { opacity: alpha, offset: 0.2 }, { opacity: alpha * 0.55, offset: 0.45 }, { opacity: alpha, offset: 0.7 }, { opacity: 0 }];
			el.animate?.(reduced ? [{ opacity: 0 }, { opacity: alpha, offset: 0.25 }, { opacity: alpha, offset: 0.8 }, { opacity: 0 }] : a, { duration: life, easing: 'ease-out' });
			if (!reduced) cursor.animate([{ transform: 'translate(-50%,-50%) scale(1)' }, { transform: 'translate(-50%,-50%) scale(0.8)' }, { transform: 'translate(-50%,-50%) scale(1)' }], { duration: 380, easing: 'ease-out' });
			await wait(still ? 120 : hold * 0.5, signal);
		});
	}

	async function tapGesture(src: RectSource, opts: GestureOptions | undefined, signal?: AbortSignal): Promise<void> {
		const r0 = liveRect(src);
		if (!r0) return;
		const { notable, alpha, hold, u } = inkOf(opts);
		const pad = clearanceOf(opts);
		const rest = restOf('tap', opts, r0, null, pad);
		const ring = `0 0 0 ${1.5 * u}px var(--vt-ring-halo), 0 0 ${22 * u}px ${2 * u}px var(--vt-accent)`;
		await approach(rest.x, rest.y, signal);
		// IN A HOST THAT MEASURES ROOM (the Guide), a tap names words on a slide: it draws a pill
		// around its target that stands off it like a ring does and stops short of the next word, and
		// pulses in place. The ripple that grows to twice its size cut the words beside a small
		// target ("Part 01", owner, 2026-12-18). A tour, which passes no room, keeps the ripple.
		if (opts?.room) return tapPill(src, opts, pad, signal);
		const c = { x: r0.left + r0.width / 2, y: r0.top + r0.height / 2 };
		const size = Math.max(30 * u, Math.min(96 * u, Math.hypot(r0.width, r0.height)));
		if (reduced) {
			// Motion-safe tap: the ring appears at the target's size and fades. No expansion —
			// that is the vestibular part — but the CUE still happens, which is the whole policy.
			spawnFx(c.x, c.y, `width:${size}px;height:${size}px;border-radius:50%;border-style:solid;border-color:${A};border-width:${(notable ? 3.5 : 2.5) * u}px;box-shadow:${ring};opacity:0;`, [{ opacity: 0 }, { opacity: alpha, offset: 0.3 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' }, 950, 4, 'tap');
		} else {
			for (let k = 0; k < (notable ? 3 : 2); k++)
				spawnFx(
					c.x,
					c.y,
					`width:${size}px;height:${size}px;border-radius:50%;border-style:solid;border-color:${A};border-width:${(notable ? 3 : 2.5) * u}px;box-shadow:${ring};opacity:0;`,
					[
						{ transform: 'translate(-50%,-50%) scale(.35)', opacity: alpha },
						{ transform: 'translate(-50%,-50%) scale(1.9)', opacity: 0 },
					],
					{ duration: 1000, delay: k * 220, easing: 'ease-out' },
					1100 + k * 240,
					4,
					'tap',
				);
			// The in-place press pulse — the cursor's own half of a tap, and motion-safe by
			// construction (a scale on the cursor is not a screen sweep), so it is not gated.
			cursor.animate([{ transform: 'translate(-50%,-50%) scale(1)' }, { transform: 'translate(-50%,-50%) scale(0.8)' }, { transform: 'translate(-50%,-50%) scale(1)' }], { duration: 380, easing: 'ease-out' });
		}
		await wait(still ? 120 : hold * 0.5, signal);
	}

	async function shake(signal?: AbortSignal): Promise<void> {
		if (destroyed) return;
		if (reduced) return wait(120, signal);
		cursor.animate(
			[
				{ transform: 'translate(-50%,-50%) translateX(0)' },
				{ transform: 'translate(-50%,-50%) translateX(-9px)' },
				{ transform: 'translate(-50%,-50%) translateX(9px)' },
				{ transform: 'translate(-50%,-50%) translateX(-6px)' },
				{ transform: 'translate(-50%,-50%) translateX(6px)' },
				{ transform: 'translate(-50%,-50%) translateX(0)' },
			],
			{ duration: 560, easing: 'ease-in-out' },
		);
		return wait(600, signal);
	}

	async function wave(signal?: AbortSignal): Promise<void> {
		if (destroyed) return;
		if (still) return wait(200, signal);
		if (reduced) {
			// Motion-safe hello: a gentle in-place scale pulse — no translateX, no rotate, so it
			// reads as a friendly greeting without the vestibular sweep of the full hand-wave.
			cursor.animate(
				[
					{ transform: 'translate(-50%,-50%) scale(1)' },
					{ transform: 'translate(-50%,-50%) scale(1.18)' },
					{ transform: 'translate(-50%,-50%) scale(1)' },
				],
				{ duration: 700, easing: 'ease-in-out' },
			);
			return wait(780, signal);
		}
		cursor.animate(
			[
				{ transform: 'translate(-50%,-50%) translateX(0) rotate(0deg)' },
				{ transform: 'translate(-50%,-50%) translateX(-11px) rotate(-15deg)' },
				{ transform: 'translate(-50%,-50%) translateX(11px) rotate(13deg)' },
				{ transform: 'translate(-50%,-50%) translateX(-7px) rotate(-9deg)' },
				{ transform: 'translate(-50%,-50%) translateX(0) rotate(0deg)' },
			],
			{ duration: 1000, easing: 'ease-in-out' },
		);
		return wait(1100, signal);
	}

	async function intro(signal?: AbortSignal): Promise<void> {
		if (destroyed) return;
		if (silenced.has('intro')) {
			paintCursorOpacity();
			return wait(200, signal);
		}
		// The middle of the BOX the tour runs in. Centring on the window put the opening cursor
		// somewhere else entirely whenever the stage was confined to a pane — measured at 390px,
		// where the greeting played over the page's own controls, above the app.
		{
			const b = boundsRect();
			place(b.left + b.width / 2, b.top + b.height * 0.46);
		}
		if (still) {
			paintCursorOpacity();
			return wait(300, signal);
		}
		if (reduced) {
			// Legible: the cursor materializes with an opacity/scale fade-in (motion-safe — no
			// translate, no expanding rings) and gives the in-place greeting, so the run still
			// opens with a "hello" the viewer registers, minus the vestibular ring sweep.
			cursor.animate(
				[
					{ opacity: 0, transform: 'translate(-50%,-50%) scale(.6)' },
					{ opacity: 1, transform: 'translate(-50%,-50%) scale(1)' },
				],
				{ duration: 460, easing: 'cubic-bezier(.2,.8,.3,1)' },
			);
			paintCursorOpacity();
			await wait(560, signal);
			await wave(signal);
			return;
		}
		for (let k = 0; k < 3; k++)
			spawnFx(
				cx,
				cy,
				`width:64px;height:64px;border-radius:50%;border:3px solid ${A};box-shadow:${RING_SHADOW};opacity:0;`,
				[
					{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0.7 },
					{ transform: 'translate(-50%,-50%) scale(2.6)', opacity: 0 },
				],
				{ duration: 1650, delay: k * 300, easing: 'ease-out' },
				2000 + k * 320,
			);
		cursor.animate(
			[
				{ opacity: 0, transform: 'translate(-50%,-50%) scale(.4)' },
				{ opacity: 1, transform: 'translate(-50%,-50%) scale(1)' },
			],
			{ duration: 520, easing: 'cubic-bezier(.2,.8,.3,1)' },
		);
		await wait(760, signal);
		await wave(signal);
	}

	async function gesture(kind: Gesture, target?: Target, signal?: AbortSignal, opts?: GestureOptions): Promise<void> {
		if (destroyed) return;
		// The hand takes the content's scale with the ink, so both stay in proportion to the target.
		sizeHand(unitOf(opts));
		const el = target != null ? resolveSource(target) : null;
		// A gesture is the one aimed cue that does not have to MOVE the cursor to draw — the
		// deictic four ink their target where it stands, and `check`/`cross` bloom on it — so a
		// gesture-only beat (the shape `sayAt: 'gesture'` exists for) never passes through
		// `point`. It reveals here instead, and it has to be before `lastAim` is recorded below:
		// a rect read across a scroll is off by exactly the scroll, and `lastAim` is the box the
		// cursor-anchored caption keeps out of the way of. `opts.rest` deliberately gets no
		// reveal — a withdrawal is where the hand goes to stop being in the way, not something
		// the viewer is being shown.
		//
		// TWO KINDS OF TARGET ARE EXCLUDED, and both were defects in the first draft of this.
		// `wave` and `shake` PLAY AT THE CURSOR and ignore `el` completely, so revealing for them
		// scrolls the page out from under a cue that has not moved — it lands over whatever the
		// scroll brought there. And a SILENCED cue draws nothing at all (`theme.cues`), so
		// scrolling for ink that never appears is a page move with no visible cause, which is
		// strictly worse than the off-screen cue this reveal exists to fix. The per-kind guards
		// below already return early for both; the reveal has to reach the same answer BEFORE it
		// fires, which is why the test is here rather than inside the switch.
		const aimsAtTarget = kind !== 'wave' && kind !== 'shake';
		if (el && aimsAtTarget && !silenced.has(kind)) reveal(el);
		// A GESTURE AIMS, so it records what it aimed at. `lastAim` is what the cursor-anchored
		// bubble keeps out of the way of, and only `point` and `drag` were writing it — so on a
		// gesture-only beat (the shape `sayAt: 'gesture'` exists for) the balloon was scored
		// against the PREVIOUS beat's target, and the deictic ink it had just drawn was not in
		// the avoid list at all. A caption covering the underline it is describing is the one
		// collision this whole placement pass is for.
		const aim = el && liveRect(el);
		if (aim) lastAim = { left: aim.left, top: aim.top, width: aim.width, height: aim.height };
		stepAside();
		// An explicit rest overrides the gesture's own ending — the host knowing something about
		// what surrounds the target that the stage cannot (see `gestureRest`). For `circle` it is a
		// withdrawal AFTER the orbit, because an orbit has no ending to redirect; the deictic four
		// consume it inside their own stroke instead (`restOf`).
		const withdraw = async (): Promise<void> => {
			const r = opts?.rest != null ? resolveSource(opts.rest) : null;
			const rect = r && liveRect(r);
			if (!rect) return;
			const x = rect.left + rect.width / 2;
			const y = rect.top + rect.height / 2;
			if (reduced) {
				place(x, y);
				return;
			}
			await tweenTo(x, y, Math.max(200, Math.min(560, Math.hypot(x - cx, y - cy))) * pace, signal);
		};
		switch (kind) {
			case 'wave':
				return wave(signal);
			case 'circle':
				if (!el || silenced.has('circle')) return; // circle needs a target; null-resolve/silenced = no-op
				await circleGesture(el, signal, opts);
				return withdraw();
			// The DEICTIC set — every one needs a target, and a null resolve is a no-op rather
			// than a throw, exactly as `circle` has always been: a cue you cannot place is a cue
			// that does not happen, never an error thrown into a host's narration loop.
			// The four DEICTIC gestures END on `opts.rest` themselves (`restOf`), so there is no
			// withdrawal to run afterwards — the stroke already went there, once.
			case 'underline':
				if (!el || silenced.has('underline')) return;
				return underlineGesture(el, opts, signal);
			case 'wash':
				if (!el || silenced.has('wash')) return;
				return washGesture(el, opts, signal);
			case 'bracket':
				if (!el || silenced.has('bracket')) return;
				return bracketGesture(el, opts, signal);
			case 'tap':
				if (!el || silenced.has('tap')) return;
				return tapGesture(el, opts, signal);
			case 'trace':
				if (!el || silenced.has('trace')) return;
				return traceGesture(el, opts, signal);
			case 'encircle':
				if (!el || silenced.has('encircle')) return;
				return encircleGesture(el, opts, signal);
			case 'connect':
				if (!el || silenced.has('connect')) return;
				return connectGesture(el, opts, signal);
			case 'shake':
				return shake(signal);
			case 'check': {
				const p = (el && centerOf(el)) ?? { x: cx, y: cy };
				glyphBloom(p.x, p.y, 'M5 13 l4 4 l10 -11');
				// The dwell is READING time (register the confirm), not motion — only 'still'
				// shortens it. 'legible' keeps the full 700ms, same as the storyboard settle: a
				// reduced-motion viewer needs MORE time to read, not less.
				return wait(still ? 120 : 700, signal);
			}
			case 'cross': {
				const p = (el && centerOf(el)) ?? { x: cx, y: cy };
				glyphBloom(p.x, p.y, 'M6 6 l12 12 M18 6 l-12 12');
				// Reading time, not motion (see 'check') — only 'still' shortens the confirm dwell.
				return wait(still ? 120 : 700, signal);
			}
		}
	}

	function centerOf(src: RectSource): { x: number; y: number } | null {
		const r = liveRect(src);
		return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
	}

	/** The internal resolve: a Target → whatever can answer "where are you now". This is what
	 *  every cue aims with, so a host-supplied `RectSource` is a first-class target everywhere
	 *  an element is — which is how a cue reaches INSIDE an iframe without the stage (which
	 *  never enters one) learning anything about the host's frames. */
	function resolveSource(target: Target): RectSource | null {
		if (destroyed) return null;
		if (typeof target === 'string') return root.querySelector<HTMLElement>(target); // ROOT-scoped
		if (typeof target === 'function') return target(); // the portal / cross-frame escape hatch
		return target;
	}

	/** The PUBLIC resolve, unchanged in contract: elements only. A host rect provider has no
	 *  element to return, so it resolves null here while remaining a valid cue target. */
	function resolve(target: Target): HTMLElement | null {
		return asElement(resolveSource(target));
	}

	/** Is the cursor already ON this rect? Then there is no saccade for the register beat to
	 *  wait for, and spending it anyway is a pause the viewer reads as hesitation. */
	const alreadyAimed = (r: DOMRect | null): boolean => !!r && cx >= r.left && cx <= r.left + r.width && cy >= r.top && cy <= r.top + r.height;

	/** What the cursor was last sent to, so a page that changed shape can be pointed at again. */
	let lastTarget: Target | null = null;
	async function point(target: Target, signal?: AbortSignal): Promise<void> {
		if (destroyed) return;
		const src = resolveSource(target);
		if (!src) return; // null-resolve = no-op (no wait, no throw)
		// FIRST, before anything in this beat measures the target. Three things read its rect —
		// the anticipation ping, the register beat's `alreadyAimed`, and the glide's own duration —
		// and every one of them means the target's CURRENT place, so the scroll has to precede
		// all three or they describe where it used to be.
		lastTarget = target;
		reveal(src);
		if (!silenced.has('anticipate')) anticipate(src);
		// The register beat: the pause that lets the viewer's eye reach the target before the
		// cursor does (a saccade takes ~200ms to launch, and in aimed movement the eye leads the
		// hand by another 100–200ms). Zero when the cursor is already there — see `pacing`.
		await wait(reduced ? 0 : pacing.registerMs(alreadyAimed(liveRect(src))) * pace, signal);
		await moveToEl(src, signal);
		// A sheet or a panel may have been sliding in under the glide.
		const landed = liveRect(src);
		if (!landed?.width || !landed.height) return; // nowhere on screen: the cursor stayed where it was
		lastAim = { left: landed.left, top: landed.top, width: landed.width, height: landed.height };
		stepAside();
		// For a host or a test that wants to look at what is being pointed at, once the cursor is there.
		layer.dispatchEvent(new CustomEvent('vetrina:landed', { detail: { target: src } }));
	}

	/** How long reaching `target` would take from here — the register beat plus the travel. The
	 *  storyboard asks this to start a word-cued action early enough to LAND on its word. */
	function leadMs(target: Target): number {
		if (destroyed) return 0;
		const r = liveRect(resolveSource(target));
		if (!r) return 0;
		const { x, y } = aimAt(r);
		const register = reduced ? 0 : pacing.registerMs(alreadyAimed(r));
		const travel = reduced ? 160 : pacing.travelMs(Math.hypot(x - cx, y - cy), fittsWidth(r));
		return (register + travel) * pace;
	}

	/** Horizontal position of a target across the viewport, -1 … 1. The target's centre, not the point
	 *  the cursor aims at: a pane that fills half the screen should pull the voice to that half. */
	function panOf(target: Target): number | null {
		if (destroyed) return null;
		const r = liveRect(resolveSource(target));
		if (!r) return null;
		const w = doc.defaultView?.innerWidth || 0;
		if (!w) return null;
		return Math.max(-1, Math.min(1, ((r.left + r.width / 2) / w) * 2 - 1));
	}

	// ── The caption's visibility state machine (the `caption:'cursor'` style) ───────────────
	//
	// Two inputs, one rule. `captionWanted` is whether there is anything to say; `performDepth`
	// is whether the cursor is in the middle of doing something. A silent caption steps aside
	// while the cursor performs, because at that moment it is a box parked next to the exact
	// thing the viewer is meant to be watching. A VOICED one does not — the ear is carrying the
	// words, so the eyes are already free, and blanking a subtitle mid-sentence takes the words
	// away from precisely the viewer who cannot hear them.
	//
	// Reference-counted rather than boolean: a beat can point (1) and gesture (2) inside one
	// performance, and a boolean would let the inner one's exit reveal the caption early.
	let performDepth = 0;
	let captionWanted = false;
	let voiced = false;
	let captionShown = false;
	let captionHeld = false;
	/** The last thing the cursor aimed at — what the bubble keeps out of the way of. */
	let lastAim: RectLike | null = null;
	/** True between `say()` and the moment its new text actually lands. The cross-fade swaps the
	 *  words 140ms after the call, and `captionWanted` is true for the whole of that window — so
	 *  any `syncCaption` arriving inside it (an `endPerform` from the typing reveal is the common
	 *  one) revealed the bubble carrying the PREVIOUS line. Measured on the real page: the balloon
	 *  faded up to 96% showing the last beat's caption, beside the new beat's cursor, for 134ms
	 *  before the words swapped underneath it. Intermittent, because it is a race against a
	 *  timer — which is why it survived a suite that only ever asked what was on screen at rest. */
	let sayPending = false;
	let paused = false;
	const captionShouldShow = () => paused || (captionWanted && !sayPending && (voiced || captionHeld || performDepth === 0));
	/** Reveal or hide the bubble, RE-ANCHORING it whenever it comes back.
	 *
	 *  Placing it once, when the line is set, is the bug this signature exists to prevent: the
	 *  line is set at the TOP of a beat, before the cursor has gone anywhere, so a bubble placed
	 *  there and then hidden for the performance reappears next to where the cursor was at the end
	 *  of the PREVIOUS beat. Measured at up to 561px away from the pointer it is supposed to be
	 *  speaking for. "Anchored to where the cursor is resting" means anchored at the moment it
	 *  comes to rest, which is here.
	 *
	 *  `force` re-places while already visible — for a text change, which changes the size. */
	const syncCaption = (force = false) => {
		const show = captionShouldShow();
		if (show && (force || !captionShown)) placeBubbleNow();
		captionShown = show;
		revealBubble?.(show, still);
		// The caption's painted box is what `--vt-chrome-*` reports, and a `bar` grows upward as
		// its text wraps — so the inset is republished wherever the caption changes. This is the
		// choke point for that: `say` routes both its branches through here, and the perform
		// brackets call it too. It is a handful of calls per beat, not a per-frame cost.
		publishChromeInset();
	};
	const beginPerform = () => {
		performDepth++;
		syncCaption();
	};
	const endPerform = () => {
		performDepth = Math.max(0, performDepth - 1);
		syncCaption();
	};
	/** Bracket one of the stage's own performance verbs. `finally`, not `then`: an aborted glide
	 *  must still release the caption, or a taken-over run leaves the bubble hidden forever. */
	function performed<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
		return async (...args: A): Promise<R> => {
			beginPerform();
			try {
				return await fn(...args);
			} finally {
				endPerform();
			}
		};
	}
	const placeBubbleNow = () => placeBubbleIn?.(cx, cy, lastAim, boundsRect(), layerRect());

	// Update the narration with a gentle cross-fade (the DOCK itself stays up — Exit must never
	// blink out). '' reverts to the take-over hint, so the dock is never empty.
	let sayTimer = 0;
	let line = '';
	function setPaused(on: boolean, o: { note?: string; canContinue?: boolean; focus?: boolean } = {}): void {
		if (destroyed) return;
		paused = on;
		window.clearTimeout(sayTimer);
		sayPending = false;
		narration.style.opacity = '1';
		setNarration(on ? (o.note ?? PAUSED) : line);
		const go = setDockPaused?.(on, !!o.canContinue);
		if (o.focus) go?.focus({ preventScroll: true });
		syncCaption(true);
	}
	function say(text: string): void {
		if (destroyed) return;
		captionWanted = !!text;
		// A NEW LINE ENDS THE PREVIOUS PERFORMANCE. The stage brackets its own verbs, but `drag`
		// spans two calls (lift, then drop-or-snapBack) and a raw Walkthrough — the total, always-
		// reachable primitive — can branch away without calling either. That would strand the
		// count above zero and hide the caption for the rest of the run. A beat that has started
		// saying something new is proof the last one finished, so it is also the right place to
		// re-zero. (The cost: a host calling `say` DURING a drag reveals the bubble mid-drag. That
		// is a cosmetic slip against a caption that never comes back.)
		if (text) performDepth = 0;
		line = text;
		if (paused) return; // it is shown when the run goes on
		// Only 'still' snaps the caption in place. Under 'legible' the 140ms opacity cross-fade
		// stays — it is the motion-SAFE swap (Apple HIG cross-fades in place of a slide), not a
		// vestibular trigger, and it keeps the narration readable rather than flickering.
		if (still) {
			sayPending = false;
			setNarration(text);
			syncCaption(true);
			return;
		}
		// The bubble goes out BEFORE the text changes and comes back in its new place, because a
		// caption that slides from one anchor to another is a moving target, and text that moves
		// during a fixation cannot be read — it has to be re-found and re-fixated. Fade, place,
		// fade: the reader's eye lands once.
		sayPending = true;
		revealBubble?.(false, false);
		narration.style.opacity = '0';
		window.clearTimeout(sayTimer);
		sayTimer = window.setTimeout(() => {
			if (destroyed) return;
			sayPending = false;
			setNarration(text);
			narration.style.opacity = '1';
			syncCaption(true);
		}, 140);
	}

	// Draw the eye to the narration — the teacher underlining what they just said. Two cues that
	// work across all four caption styles + both placements: (1) the cursor dips to the dock's
	// inner edge (a small "pointing" move), (2) the caption words glow-pulse. The glow is a
	// text-shadow (no transform, no layout shift), so it plays under 'legible' and never nudges
	// the text a reader is tracking; only 'still' skips it. The cursor glide teleports when
	// vestibular motion is suppressed. Non-fatal: if the dock hasn't laid out, it's a no-op.
	async function emphasizeCaption(signal?: AbortSignal): Promise<void> {
		if (destroyed) return;
		const r = dock.getBoundingClientRect();
		if (!r.width || !r.height) return;
		// The narration lives at the placement edge; aim just OUTSIDE its inner edge so the cursor
		// gestures toward the words without covering them.
		const nr = narration.getBoundingClientRect();
		const b = boundsRect();
		const tx = Math.min(Math.max(nr.left + nr.width / 2, b.left + 40), b.left + b.width - 40);
		const ty = placement === 'top' ? nr.bottom + 16 : nr.top - 16;
		// The DIP is for an edge dock — the cursor leaves the app and gestures at a caption on the
		// far side of the screen. With `caption:'cursor'` the caption is already AT the cursor, so
		// there is nothing to travel to: the dip would be the cursor walking away from the words it
		// is standing next to. The glow-pulse below still plays; it is the half that was ever
		// about the words.
		if (caption === 'cursor') {
			// no-op: the pulse below is the whole cue here
		} else if (reduced) place(tx, ty);
		// Let a take-over abort propagate straight out (as point()/moveToEl do) — don't swallow it,
		// or the glow-pulse below would fire during teardown and the abort would surface ~220ms late.
		else await tweenTo(tx, ty, Math.max(280, Math.min(640, Math.hypot(tx - cx, ty - cy))), signal);
		if (!still) {
			narration.animate(
				[
					{ textShadow: '0 0 0 rgba(0,0,0,0)' },
					{ textShadow: '0 0 15px var(--vt-accent)', offset: 0.4 },
					{ textShadow: '0 0 0 rgba(0,0,0,0)' },
				],
				{ duration: 900, easing: 'ease-in-out' },
			);
		}
		await wait(still ? 40 : 220, signal);
	}

	// A DRAG's performance window is not one call: it opens when the item lifts and closes when
	// it lands or snaps back, with the host's `act` awaited in between. So it is bracketed by
	// hand, and the close is latched — `drop` and `snapBack` are alternatives, but a host that
	// called both must not decrement twice.
	const performedDrag = async (from: Target, to: Target, signal?: AbortSignal) => {
		beginPerform();
		let released = false;
		const release = () => {
			if (released) return;
			released = true;
			endPerform();
		};
		try {
			const handle = await drag(from, to, signal);
			return {
				drop: async (sig?: AbortSignal) => {
					try {
						return await handle.drop(sig);
					} finally {
						release();
					}
				},
				snapBack: async (sig?: AbortSignal) => {
					try {
						return await handle.snapBack(sig);
					} finally {
						release();
					}
				},
			};
		} catch (e) {
			release();
			throw e;
		}
	};

	return {
		say,
		setPaused,
		emphasizeCaption,
		progress: (current, total) => {
			if (!destroyed) setProgress(current, total);
		},
		// The stage brackets its OWN performance verbs, so an author gets the step-aside behavior
		// without writing a line for it. `busy()` below is the seam for the one action the stage
		// does not own.
		point: performed(point),
		press: performed(press),
		drag: performedDrag,
		gesture: performed(gesture),
		intro,
		resolve,
		reduced,
		still,
		pace,
		setCursorVisible,
		busy: (on: boolean) => {
			if (destroyed) return;
			if (on) beginPerform();
			else endPerform();
		},
		setVoiced: (v: boolean) => {
			// Guarded like every sibling. Harmless today — `run()` calls this once, before play —
			// but without it a late call writes styles onto a detached bubble through `syncCaption`
			// -> `placeBubbleNow`, and it was the only verb on this object missing the check.
			if (destroyed) return;
			voiced = v;
			syncCaption();
		},
		holdCaption: (on: boolean) => {
			if (destroyed) return;
			captionHeld = on;
			syncCaption();
		},
		dismissCaption: () => {
			if (destroyed) return;
			captionWanted = false;
			syncCaption();
		},
		captionStepsAside: () => caption === 'cursor' && !voiced,
		leadMs,
		panOf,
		contains: (node) => node instanceof Node && layer.contains(node),
		destroy: () => {
			destroyed = true;
			window.clearTimeout(reaimTimer);
			window.clearTimeout(sayTimer);
			finger.end();
			window.removeEventListener('resize', onViewportResize);
			window.removeEventListener('scroll', onViewerScroll, { capture: true }); // no-op when it was never added
			if (scrollRaf) cancelAnimationFrame(scrollRaf);
			// REMOVE, not zero — a stale `--vt-chrome-*` would make every later reveal on this page
			// leave room for a caption that is no longer on it — but ONLY WHEN IT IS STILL OURS.
			// A second stage can outlive this one (the Present guide mounts one over a running
			// tour), and a departing stage that deletes the survivor's number turns its own
			// teardown into a silent regression for the tour still playing.
			if (doc.documentElement.style.getPropertyValue(CHROME_BOTTOM) === publishedBottom) {
				doc.documentElement.style.removeProperty(CHROME_TOP);
				doc.documentElement.style.removeProperty(CHROME_BOTTOM);
				doc.documentElement.style.removeProperty(CHROME_LEFT);
				doc.documentElement.style.removeProperty(CHROME_RIGHT);
			}
			layer.remove();
		},
	};
}
