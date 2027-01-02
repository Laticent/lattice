import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';
import { isLiteDevice, LITE } from '@/lib/device-lite.js';
import { slideFrameStyle } from '@/lib/slide-frame';
import { cn } from '@/lib/utils';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import { hasDrawnFence } from './slide-thumb';

// ── A POOL OF PREVIEW FRAMES THAT ARE NEVER DESTROYED (#1538) ───────────────────────
//
// WHY THIS EXISTS. Every thumbnail grid in the Studio renders its tiles as real engine
// documents, and the windowing that bounds them works by TEARING ONE DOWN when a tile
// scrolls away. Measured on WebKit — the engine an iPhone runs — a torn-down preview
// document is never given back:
//
//   5 cycles of "create 16 engine frames, destroy them, idle 12s", MB over base AFTER
//   the teardown, with zero frames alive:
//     Chromium   170 → 86 → 87 → 79 → 78     (reclaims; flat)
//     WebKit     149 → 230 → 282 → 401 → 442 (monotonic ratchet)
//
// So browsing the 69-tile add-slide gallery costs ~69 documents' worth of memory on
// WebKit no matter how small the window is — the window is what CREATES the churn.
// Measured on the real Studio: +784 MB retained with 8 live tiles, against 69 × ~11 MB
// ≈ 760 MB predicted. Recycling harder makes it worse, not better.
//
// WHAT FIXES IT is not fewer live documents but fewer documents EVER CREATED. A pool
// keeps N frames alive for the lifetime of the grid and RE-POINTS them: a tile scrolling
// in takes a slot and the slot's existing document is patched to show the new slide.
// `single-slide-render.ts` already has that path and states its property outright — "the
// same iframe + same realm, restyled. No reparse of the runtime, no new realm." Measured,
// same harness, 5 rounds of swapping all 16 tiles to different content:
//
//     WebKit, recreate   175 → 274 → 357 → 480 → 579 → 603   (ratchets)
//     WebKit, re-point   197 → 195 → 198 → 205 → 209 → 213   (flat)
//
// ── WHY THE TILES STAY INTERACTIVE, which is the first question anyone asks ──────────
// They never stopped being. The preview frame is `pointer-events-none` today and always
// was — a decorative render behind a real button. Every interactive thing in these grids
// is parent DOM: the insert button, the looks toggle, the search field, the facet tabs,
// the variant panel. A tile now renders an EMPTY box where its frame used to be, keeps
// all of its chrome, and the pixels arrive from a pooled frame positioned over that box.
// Nothing about focus, hit-testing, keyboard or the accessibility tree changes.
//
// ── WHY THE LAYER SCROLLS WITH THE CONTENT ──────────────────────────────────────────
// The slot layer is `position:absolute` INSIDE the grid's own scroll content, not fixed
// over the viewport. So it scrolls natively with the tiles and a slot's offset from its
// tile is invariant under scroll — there is no per-frame sync, and therefore no way for
// a tile's picture to lag behind its label. Positions are recomputed only when the LAYOUT
// moves (resize, a filter changing the result set, a looks panel opening a row).
//
// ── WHY NOT ONE DOCUMENT FOR THE WHOLE GRID ─────────────────────────────────────────
// Measured cheaper still (~60 MB for all 69 tiles) and rejected: a local layout ships
// its own CSS (`extraCss`), and in one shared document that CSS applies to EVERY tile.
// One saved layout with a `.name` rule would restyle the gallery. Per-tile documents
// keep that isolation, which is why the pool is frames rather than sections.

export type PooledPreviewProps = {
	options: SingleSlideOptions;
	/** Slide markdown (front-matter already prepended by the caller for theme/size parity), or —
	 *  with `slideIndex` — a whole deck document. */
	sample: string;
	/** DECK CONTEXT (see DeckPreview's `slideIndex`): `sample` is a whole deck and this 0-based
	 *  slide is the one shown, so the thumbnail carries the page number the engine computes
	 *  against the real deck instead of "1" on every tile. Omit for a standalone sample (the
	 *  add-slide gallery's layout skeletons), where 1-of-1 is the truth. */
	slideIndex?: number;
	/** Required with `slideIndex` — see DeckPreview. The count the caller believes, and the shown
	 *  slide alone, so a deck whose sections do not correspond 1:1 to its slides falls back to the
	 *  right slide instead of painting a different one. */
	slideCount?: number;
	slideMarkdown?: string;
	/** Override Mermaid detection. Required alongside `slideIndex`: auto-detection reads
	 *  `sample`, and for a deck document that means ANY mermaid slide would inject the mermaid
	 *  runtime into EVERY thumbnail. Pass the shown slide's own markdown result. */
	drawn?: boolean;
	paletteOverride?: string;
	extraTheme?: { name: string; css: string };
	modeOverride?: 'light' | 'dark';
	/** A local layout's own CSS — the engine theme doesn't know a `.name` rule, so
	 *  without this a local-component thumbnail paints unstyled. It is also part of a slot's
	 *  shape key: one document's CSS must never reach another tile. */
	extraCss?: string;
	/**
	 * This tile shows a CATALOG SPECIMEN — a sample the author did not write and cannot edit
	 * — so the engine's authoring alarms (the overflow ring/tab and the type-floor alarm)
	 * have no addressee here and are silenced. See `SingleSlideOptions.specimen`.
	 *
	 * PER-CALLER, deliberately. An earlier face declared it for every thumbnail, which silenced
	 * the alarms in Present's slide overview and Reshape's variant tiles as well — and those show
	 * the AUTHOR'S OWN SLIDES, where a clipped slide is the whole thing the grid is being scanned
	 * for. Measured on the real Studio, an overflowing slide read `rings=1, tabs=1` in the main
	 * preview and `rings=0, tabs=0` on its own overview tile. Being small is not what makes a
	 * preview unworthy of the signal; not being yours is.
	 */
	specimen?: boolean;
};

type Box = { top: number; left: number; width: number; height: number };
/** Where a slot's frame goes, and how much of it the reader may see. `clip` is the part of the
 *  tile that its own scrolling ancestors have not hidden — see `visibleBox`. */
type Rect = Box & { clip?: Box };

/** Does this element CLIP what overflows it? Asked positively, never as `!== 'visible'`: an
 *  unresolved computed style (jsdom answers `''` for a plain div) would otherwise read as clipping,
 *  and a chain of them clips everything down to nothing. */
function clips(cs: CSSStyleDeclaration): boolean {
	return /(auto|scroll|hidden|clip|overlay)/.test(`${cs.overflowX} ${cs.overflowY} ${cs.overflow}`);
}

/**
 * How far a pooled frame's slide-frame filter paints PAST its tile. The pool uses the `flat`
 * frame — the edge line alone (docs/src/lib/slide-frame.ts) — because these tiles already sit
 * in a card of their own, and a lift shadow from this layer (which paints ABOVE the grid)
 * would fall across the card's border and label. The edge reaches ~1.2px, so the clip box
 * grows by 2 to keep it where nothing else clips the tile.
 *
 * This replaced `clipOf`, which copied the tile card's own `border-radius` onto the frame.
 * That made a thumbnail's corner the Studio's `rounded-xl`, not the deck's: a square deck
 * showed rounded tiles. The frame now never clips to a radius, and the tile's card no longer
 * wraps the preview edge to edge — the slide sits in it with its own corner.
 */
export const FRAME_BLEED = 2;

type Tile = {
	id: number;
	el: HTMLElement;
	props: PooledPreviewProps;
	inBand: boolean;
	/** Bumped every time the tile re-enters the band, so eviction order is LRU. */
	seq: number;
	/** The tile's `onPicture`, read through a ref so a new callback does not re-register the tile. */
	picture?: { current: PictureHandler | undefined };
};

/**
 * A still picture of what a slot shows: a JPEG of the slide at the tile's size, or null when the slot moved on to
 * another tile before the capture ran, or the capture failed. Rasterized with the shared slide camera (the export's route) and
 * run only after the pool's scroller has been still for CAPTURE_QUIET_MS and the reader for CAPTURE_INPUT_QUIET_MS, one
 * capture at a time.
 */
export type CapturePicture = () => Promise<Blob | null>;
/** Told each time the tile's own picture has rendered in a pooled frame, with a way to capture it. */
export type PictureHandler = (capture: CapturePicture) => void;

/** How long the pool's scroller must be still before a capture runs. A capture clones and inlines a slide on the main
 *  thread, so it never competes with a scroll the reader is making. */
export const CAPTURE_QUIET_MS = 300;
/** How long the READER must be still (no key, pointer or wheel anywhere on the page) before a capture runs. A
 *  capture's copy and draw are one main-thread task that cannot be interrupted, and with the slide's fonts embedded it measured up to
 *  ~390 ms at 4x CPU; one that starts mid-word makes the next keystroke wait for it. A poster is never urgent: the live
 *  frame shows the slide meanwhile. Measured with a typing probe (map open, 4x CPU, 2026-11-15-studio-map-load-cost.md). */
export const CAPTURE_INPUT_QUIET_MS = 1500;

/** The last time the reader touched the page, shared by every pool. Listened for once, in the capture phase, passively.
 *  `keydown` covers typing, IME composition included (it fires as key 229), so there is no `input` listener. Exported
 *  for preview-pool.test.tsx. */
let lastInput = 0;
let inputHeard = false;
export function hearInput() {
	if (inputHeard || typeof window === 'undefined') return;
	inputHeard = true;
	const mark = () => {
		lastInput = Date.now();
	};
	for (const type of ['keydown', 'pointerdown', 'wheel']) window.addEventListener(type, mark, { capture: true, passive: true });
}
/** Exported for preview-pool.test.tsx: the clock the capture gate reads. */
export const readerQuietFor = () => Date.now() - lastInput;
/** How long a capture must still wait, given how long the scroller and the reader have each been still: 0 means go.
 *  Pure, for preview-pool.test.tsx. */
export const captureWait = (scrollStill: number, readerStill: number) => Math.max(0, CAPTURE_QUIET_MS - scrollStill, CAPTURE_INPUT_QUIET_MS - readerStill);
/** How long a slot must go without another render before its picture is offered for capture. A re-point that lands while
 *  a render is in flight is deferred and runs after it, and the in-flight render's own report would otherwise offer a
 *  picture of the slide the slot is leaving. */
export const CAPTURE_SETTLE_MS = 400;


/**
 * Which slots a tile may be re-pointed into WITHOUT a full document rewrite.
 *
 * `single-slide-render`'s patch path is taken only when the render signature is unchanged —
 * theme, mode, geometry, the mermaid flag and the author CSS. The MARKDOWN is deliberately not
 * in that signature, which is exactly what makes a pool possible: a slot can show any other
 * slide of the same shape for free. A tile whose shape differs forces a full srcdoc write, a
 * fresh realm, and on WebKit a permanent one — so slots are keyed by shape and a tile prefers a
 * slot that already matches. Within one gallery almost everything shares a key; the diagram
 * bucket (mermaid) and saved local layouts (their own CSS) are the two that do not.
 */
function shapeKey(p: PooledPreviewProps): string {
	const drawn = p.drawn ?? hasDrawnFence(p.sample);
	return `${drawn ? 'M' : '-'}|${p.extraCss || ''}|${p.paletteOverride || ''}|${p.modeOverride || ''}|${p.extraTheme?.name || ''}`;
}

/** The part of `shapeKey` that is the deck's LOOK rather than the tile's kind: a palette, mode or theme change moves
 *  every tile off its old look at once, which is what makes a frame of that look stale (the slot pass). `deckCss`: the
 *  grid's author CSS when every tile carries the same (the overview, the map, Reshape and the layout menu pass one
 *  deck-wide sheet), so an edit to it is a look change too; a grid whose tiles carry their own (the Add slide gallery's
 *  local layouts) says so with `PreviewPool tileCss`, and there the CSS is a tile's kind. PURE. */
export function lookKey(p: PooledPreviewProps, deckCss: boolean): string {
	return `${identityKey(p)}\u0000${p.paletteOverride || ''}|${p.modeOverride || ''}|${p.extraTheme?.name || ''}${deckCss ? `\u0000${p.extraCss || ''}` : ''}`;
}

/**
 * What a slot can NEVER be re-pointed across, as opposed to what it merely prefers.
 *
 * `shapeKey` above is a preference: crossing it costs a full `srcdoc` write, which is expensive
 * but correct. This is a HARD partition, because crossing it would be silently WRONG and no write
 * path fixes it — `DeckPreview` builds its renderer once, on first mount
 * (`createSingleSlideRenderer`, DeckPreview.tsx), so whichever tile lands in a slot first fixes
 * `specimen` and the engine/runtime/theme URLs for every later tile in that slot, however many
 * times the document is rewritten.
 *
 * `specimen` is the one that bites: a catalog sample re-pointed into a slot built for the author's
 * own slide would take that slide's overflow alarm away — the exact regression the `specimen`
 * docstring above exists to warn about, reappearing inside the pool. Every grid today is uniform,
 * so this partitions nothing; it is here so that stays true when one is not.
 */
function identityKey(p: PooledPreviewProps): string {
	const o = p.options;
	return `${p.specimen ? 'S' : '-'}|${o.themeBase}|${o.runtimeUrl}|${o.engineUrl}`;
}

/**
 * How much of a tile the reader can actually see, in viewport coordinates — its own box,
 * intersected with every ancestor that clips it, and with the viewport.
 *
 * PER TILE, walking the tile's OWN ancestors, and that is the whole point. An earlier cut measured
 * one box for the pool (the layer's scrolling ancestor) and applied it to every tile, which is
 * right until a grid nests a second scroller inside the first — the add-slide gallery's looks
 * panel is `max-h-[46vh] overflow-y-auto` INSIDE the dialog's own scroller. A look tile scrolled
 * out of that panel is still inside the dialog, so the pool called it visible, gave it a slot, and
 * painted its frame at the tile's coordinates: outside the panel, on top of the gallery rows above
 * it. Measured at 390x844, six frames bleeding, four of them over other tiles, and steady — not a
 * flicker. The frames cannot be clipped by the panel because they are not inside it (the layer
 * spans the OUTER scroll content), so the pool has to do the clipping itself, which is what the
 * returned box is for.
 *
 * `overflow: hidden` counts as clipping here, unlike in `scrollParent` where only scrollable
 * ancestors qualify: this asks what is VISIBLE, and a hidden overflow hides just as well.
 *
 * ── `stopAt`, AND WHY THE CLIP MUST NOT WALK PAST THE LAYER ─────────────────────────
 * A clip box is stored in LAYER coordinates and the layer scrolls with the grid's content, so a
 * term taken from an ancestor ABOVE the layer — the dialog's own scroller, the fixed dialog,
 * `body`, the viewport — is anchored to the viewport instead and goes stale the moment anything
 * outside scrolls. Measured: one 40px wheel tick over the gallery left 4 of 10 tiles painting a
 * blank 40px strip, steady across ten seconds, healing only when a scroll large enough to cross a
 * band edge happened to re-run the assignment pass.
 *
 * Those terms were never needed. Every ancestor at or above the layer clips the LAYER too, so the
 * browser already applies them — folding them into a layer-anchored rectangle buys nothing and
 * costs correctness. Only the clippers strictly BETWEEN the tile and the layer are missing from
 * what the browser does, and those are exactly the ones `watchNested` re-measures on scroll.
 *
 * So the CLIP passes `stopAt` (the pool's wrapper) and skips the viewport clamp, while `seen()`
 * walks the whole chain: ranking wants to know what the reader can actually see, and it is
 * recomputed from scratch on every pass rather than stored.
 */
function visibleBox(el: HTMLElement, stopAt: HTMLElement | null = null, clampToViewport = true, bleed = 0): { top: number; bottom: number; left: number; right: number } {
	const b = el.getBoundingClientRect();
	let top = b.top - bleed;
	let bottom = b.bottom + bleed;
	let left = b.left - bleed;
	let right = b.right + bleed;
	if (typeof getComputedStyle === 'function') {
		for (let a: HTMLElement | null = el.parentElement; a && a !== stopAt; a = a.parentElement) {
			const cs = getComputedStyle(a);
			if (!clips(cs)) continue;
			const r = a.getBoundingClientRect();
			top = Math.max(top, r.top);
			bottom = Math.min(bottom, r.bottom);
			left = Math.max(left, r.left);
			right = Math.min(right, r.right);
		}
	}
	if (clampToViewport && typeof window !== 'undefined') {
		top = Math.max(top, 0);
		left = Math.max(left, 0);
		bottom = Math.min(bottom, window.innerHeight);
		right = Math.min(right, window.innerWidth);
	}
	return { top, bottom, left, right };
}

/** The element a tile actually scrolls inside, or null for the viewport. The observer roots here
 *  so its `rootMargin` means something (see the call site). What is VISIBLE is a different
 *  question, asked per tile by `visibleBox` — a tile can be inside its scroller's subtree and
 *  scrolled out of view, and only one of those two is about clipping. */
function scrollParent(el: HTMLElement): HTMLElement | null {
	if (typeof getComputedStyle !== 'function') return null;
	for (let a: HTMLElement | null = el.parentElement; a; a = a.parentElement) {
		const cs = getComputedStyle(a);
		if (/(auto|scroll|overlay)/.test(cs.overflowY + cs.overflowX)) return a;
	}
	return null;
}

type PoolApi = {
	register: (tile: Tile) => void;
	unregister: (id: number) => void;
	setInBand: (id: number, inBand: boolean) => void;
	updateProps: (id: number, props: PooledPreviewProps) => void;
};

const PoolContext = React.createContext<PoolApi | null>(null);

/**
 * The slot ceiling, and it FOLLOWS WHAT IS ON SCREEN rather than sitting at a constant.
 *
 * A fixed 10 shipped first and was wrong in the one way that matters: a desktop gallery puts
 * 11-12 tiles on screen at 1440x900 and 12 at 1920x1200, so the tiles that lost the cap rendered
 * as permanently empty cards — permanently, because nothing re-runs the assignment pass while the
 * grid sits still. Measured at 1440x900 scrolled to 60%: one fully-visible tile blank at 4s, 8s
 * and 15s; at 1920x1200, two. That is the invariant the design this replaced stated outright —
 * "the budget caps RETENTION, never what is on screen" — broken by its replacement.
 *
 * So the cap is `max(BASE_SLOTS, tiles on screen)`, bounded by `HARD_MAX_SLOTS`. A pool never
 * releases a frame, so it settles at the high-water mark of the biggest grid the session actually
 * looked at — which is the honest cost of never tearing a document down, and is still bounded.
 */
export const BASE_SLOTS = 10;
/** The stop. A runaway on-screen count (a huge display, a future dense grid) must not become a
 *  runaway document count — past this the pool starves the least-recently-seen tiles again, which
 *  is a visible defect rather than an invisible one. */
export const HARD_MAX_SLOTS = 28;

/** One frame a pool may hold past its ceiling, and only while it mixes tile shapes, so a shape never has to rewrite
 *  another shape's frame to show a tile (the slot pass below has the measurements). */
export const SHAPE_SPARE = 1;

/** How many frames a pool may hold: its ceiling, plus `SHAPE_SPARE` when `mixed` (shapes compete for the frames), never
 *  past HARD_MAX_SLOTS. PURE. */
export function slotRoom(ceiling: number, mixed: boolean): number {
	return Math.min(HARD_MAX_SLOTS, ceiling + (mixed ? SHAPE_SPARE : 0));
}

/**
 * A LITE device (device-capability-tiers §4) holds fewer frames: a floor of 6 and a ceiling of 12, where each frame is a
 * whole document in memory. 12 still covers the biggest grid measured above (12 tiles at 1920x1200), so the "never cap
 * what is on screen" invariant holds there; a bigger grid on a LITE device starves its least-recently-seen tiles, which
 * is the trade LITE makes. A host's own lower numbers win. PURE.
 */
export function tierSlotCaps(baseSlots: number, maxSlots: number, lite: boolean): { baseSlots: number; maxSlots: number } {
	return lite ? { baseSlots: Math.min(baseSlots, LITE.baseSlots), maxSlots: Math.min(maxSlots, LITE.maxSlots) } : { baseSlots, maxSlots };
}

/**
 * What a pool tells its host after it mounts and after every pass. `capacity` is the most tiles it will
 * show at once (its `maxSlots`, at most HARD_MAX_SLOTS): a host that asks for more live tiles than this gets
 * the rest blank, so it should ask for no more. `slots` is how many frames it retains now, which is its
 * high-water mark because a pool never releases one, and can sit `SHAPE_SPARE` above `capacity` in a grid
 * that mixes tile shapes; `held` is how many of them show a tile.
 */
export interface PoolReport {
	capacity: number;
	slots: number;
	held: number;
}

/** Minimum gap between re-point passes. Long enough that a flick settles into one reassignment
 *  rather than sixty, short enough that letting go feels immediate. */
export const APPLY_MS = 220;
/** How long a tile keeps its slot after leaving the band. Absorbs an edge flicker, and covers
 *  the common "scroll a little and come back" without a re-point. */
export const RELEASE_GRACE = 600;
/**
 * How long a slot sits with no tile before its frame is PARKED: re-pointed at a blank slide of the
 * same shape. A free slot is hidden but its document still holds the last slide it showed, photos
 * and all — and a photo is the expensive part of a frame, ~48MB decoded for a 12MP one against
 * ~6-12MB for the document itself. A surface that is kept mounted but closed (the settings dock,
 * Present's overview, the Print drawer, Add slide) frees EVERY slot, so without parking it held
 * the decoded photos of its last screenful for the rest of the session. Parking is one patch into
 * the same document, never a new one, so it costs none of what the pool exists to avoid. Long
 * enough that a scroll which comes back re-uses the slide still in the frame.
 */
export const PARK_MS = 5000;

/** Whether a frame that drew `a` has nothing to draw for `b`, as DeckPreview decides it: by value. A host may hand a fresh
 *  `extraTheme` or `options` object with the same content on every render, and such a change draws nothing and reports
 *  nothing. Of `options`, only the web origins are drawn. */
function drawsSame(a: PooledPreviewProps | null | undefined, b: PooledPreviewProps | null): boolean {
	if (!a || !b) return false;
	const drawn = (p: PooledPreviewProps): Record<string, unknown> => ({ ...p, options: p.options?.webOrigins?.join(' ') ?? '', extraTheme: p.extraTheme && `${p.extraTheme.name}\n${p.extraTheme.css}` });
	const [x, y] = [drawn(a), drawn(b)];
	return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => x[k] === y[k]);
}

/** How long a slot handed a different slide stays hidden waiting to paint it, counted from when THAT slot began waiting.
 *  Past this it shows whatever it holds, so no tile stays blank indefinitely. It is deliberately far past a slow phone's
 *  full write: an earlier 1.5 s backstop showed the old slide on the new tile whenever a paint landed late under load
 *  (checker on #3507), and a frame that has not painted shows nothing, so a shorter bound buys nothing. */
export const PENDING_HARD_MS = 6000;
/** Whether `next` puts a different SLIDE in a slot than `prev` did: the one change whose old picture is wrong rather than
 *  merely stale (a palette or mode change repaints the same slide). A slot with no props yet has no picture to hide. PURE. */
export const showsOther = (prev: PooledPreviewProps | null, next: PooledPreviewProps) => prev != null && (prev.sample !== next.sample || prev.extraCss !== next.extraCss);
/** Whether a paint the frame reported is of the slide the slot holds NOW. A render issued for the slot's previous slide
 *  can land after the slot moved on, and that paint must not unhide the old picture (checker on #3507). PURE. */
export const paintedIsCurrent = (props: PooledPreviewProps | null, painted: { sample: string; extraCss: string | undefined }) =>
	props != null && painted.sample === props.sample && (painted.extraCss ?? '') === (props.extraCss ?? '');
/** When a slot is due to be parked: free, holding a slide, not parked yet; else never. */
const parkDue = (s: { tileId: number | null; props: unknown; parked?: boolean; freeSince?: number | null }) => (s.tileId === null && s.props && !s.parked && s.freeSince != null ? s.freeSince + PARK_MS : Number.POSITIVE_INFINITY);
/** A parked slot's props: nothing to load. The caller keeps the slot's own `drawn` flag, so the
 *  shape is unchanged and the park and the next re-point both take the patch path. */
function parkedProps(p: PooledPreviewProps): PooledPreviewProps {
	return { ...p, sample: ' ', slideIndex: undefined, slideCount: undefined, slideMarkdown: undefined };
}

/**
 * Owns one grid's frames. Wrap the grid's scroll CONTENT — the element whose height is the
 * scrollable extent — so the slot layer scrolls with it.
 *
 * One pool per grid rather than one per app, deliberately: two grids open at once (the picker
 * and its looks panel) have different coordinate spaces, and a pool's positions are only
 * meaningful inside one of them.
 *
 * `baseSlots` is the floor of the cap (`BASE_SLOTS`, 10, for a gallery that shows a dozen tiles).
 * A surface that shows one or two at a time passes less: the chat transcript passes 4, because the
 * cap still grows to cover whatever is on screen and a frame it never needs is memory it never
 * spends (engineering/decisions/2026-10-12-chat-figures-bakeoff.md).
 *
 * `maxSlots` lowers the hard ceiling for a host that budgets its frames (never above HARD_MAX_SLOTS).
 * `onSettle` receives a `PoolReport`: the slide map (map-rail/MapRail.tsx) passes its `capacity` to
 * Veduta's `settle` as the live cap, so the core never asks this pool for more live tiles than it holds.
 */
export function PreviewPool({ children, className, baseSlots: hostBase = BASE_SLOTS, maxSlots: hostMax = HARD_MAX_SLOTS, tileCss = false, onSettle }: { children: React.ReactNode; className?: string; baseSlots?: number; maxSlots?: number; /** Each tile's `extraCss` is its own (a local layout's sheet), not the deck's: it is then a tile's KIND, never part of the look, so a stale frame is never inferred from it. Only the Add slide gallery. */ tileCss?: boolean; onSettle?: (report: PoolReport) => void }) {
	// Read at render. The tier can change once mid-session (decided after the first slide): the effect below re-renders the
	// pool and runs a pass when it does, and the pass gives back the free frames above a lowered ceiling.
	const [, setTierTick] = React.useState(0);
	const { baseSlots, maxSlots } = tierSlotCaps(hostBase, hostMax, isLiteDevice());
	// Read by the assignment pass, which outlives a render: a ref, so a changed prop reaches it.
	const baseSlotsRef = React.useRef(baseSlots);
	baseSlotsRef.current = baseSlots;
	const ceiling = Number.isFinite(maxSlots) ? Math.max(1, Math.min(HARD_MAX_SLOTS, Math.floor(maxSlots))) : HARD_MAX_SLOTS;
	const ceilingRef = React.useRef(ceiling);
	ceilingRef.current = ceiling;
	const lastLooksRef = React.useRef<Set<string>>(new Set());
	const tileCssRef = React.useRef(tileCss);
	tileCssRef.current = tileCss;
	const onSettleRef = React.useRef(onSettle);
	onSettleRef.current = onSettle;
	const layerRef = React.useRef<HTMLDivElement>(null);
	const tiles = React.useRef(new Map<number, Tile>());
	const seq = React.useRef(0);
	// slot index → the tile it currently shows, and the shape its document was last built for.
	const [slots, setSlots] = React.useState<{ tileId: number | null; rect: Rect; props: PooledPreviewProps | null; key: string; id: string; gen: number; freeSince?: number | null; parked?: boolean; pending?: boolean; pendingSince?: number }[]>([]);
	/** The pending park pass (see PARK_MS). */
	const parkTimer = React.useRef<number | null>(null);
	/** The pass that runs when the last grace window ends. */
	const graceTimer = React.useRef<number | null>(null);
	const hardTimer = React.useRef<number | null>(null);
	const armHard = React.useCallback((delay: number) => {
		hardTimer.current = window.setTimeout(() => {
			hardTimer.current = null;
			setSlots((prev) => {
				const now = Date.now();
				const due = (x: { pending?: boolean; pendingSince?: number }) => x.pending === true && now - (x.pendingSince ?? 0) >= PENDING_HARD_MS;
				const out = prev.some(due) ? prev.map((x) => (due(x) ? { ...x, pending: false } : x)) : prev;
				const left = out.filter((x) => x.pending).map((x) => (x.pendingSince ?? now) + PENDING_HARD_MS - now);
				if (left.length && hardTimer.current === null) armHardRef.current(Math.max(0, Math.min(...left)));
				return out;
			});
		}, delay);
	}, []);
	const armHardRef = React.useRef(armHard);
	armHardRef.current = armHard;
	const slotsRef = React.useRef(slots);
	slotsRef.current = slots;
	const pending = React.useRef<number | null>(null);
	const lastApply = React.useRef(0);
	/** False once this pool has unmounted — see the teardown effect for why a cleared timer is not
	 *  enough on its own. */
	const alive = React.useRef(true);
	/** Tiles that have left the band but whose slot is not released yet — see RELEASE_GRACE. */
	const leftAt = React.useRef(new Map<number, number>());

	/** Where a tile sits inside the layer. Both scroll together, so this is scroll-invariant and
	 *  only has to be recomputed when the layout itself moves. */
	const rectOf = React.useCallback((el: HTMLElement): Rect => {
		const layer = layerRef.current;
		if (!layer) return { top: 0, left: 0, width: 0, height: 0 };
		const a = el.getBoundingClientRect();
		const b = layer.getBoundingClientRect();
		// The CLIP box comes along, in the same coordinates: the part of the tile that the clippers
		// INSIDE this pool leave visible. Without it a frame paints wherever its tile's coordinates
		// say, even where the tile itself is hidden. Stopping at the wrapper is load-bearing, not an
		// optimization — see `visibleBox`.
		const v = visibleBox(el, layer.parentElement, false, FRAME_BLEED);
		// IN THE LAYER'S OWN, UNTRANSFORMED UNITS. `getBoundingClientRect` reports what is on screen,
		// so under a scaled ancestor every box comes back scaled — and the frames, which live inside
		// that ancestor, get scaled AGAIN when painted. Add slide opens with a zoom from 95%, and it
		// is kept mounted between opens (ui/persistent-surface.tsx), so every reopen replays the
		// zoom: a pass measured mid-animation left every preview at 95% of its tile, shifted up and
		// left, until something moved the layout. Dividing by the layer's own scale makes the
		// measurement right at any point of the animation.
		// The laid-out size comes from the computed style, which is fractional and ignores transforms,
		// so the ratio is exact: 1 unscaled, 0.995 in the last frames of the zoom.
		const cs = getComputedStyle(layer);
		const laidW = Number.parseFloat(cs.width);
		const laidH = Number.parseFloat(cs.height);
		const sx = laidW > 0 && b.width > 0 ? b.width / laidW : 1;
		const sy = laidH > 0 && b.height > 0 ? b.height / laidH : 1;
		return {
			top: (a.top - b.top) / sy,
			left: (a.left - b.left) / sx,
			width: a.width / sx,
			height: a.height / sy,
			clip: { top: (v.top - b.top) / sy, left: (v.left - b.left) / sx, width: Math.max(0, v.right - v.left) / sx, height: Math.max(0, v.bottom - v.top) / sy },
		};
	}, []);

	/**
	 * Re-measure where the assigned slots go, WITHOUT re-deciding who holds one.
	 *
	 * The layer scrolls with the grid's own scroll content, so an outer scroll moves tiles and
	 * frames together and needs no work at all. A NESTED scroller does not: the gallery's looks
	 * panel scrolls its tiles underneath a layer that stays put, so a slot's offset from its tile
	 * changes with every wheel tick. Positions used to be recomputed only when the LAYOUT moved,
	 * and an inner scroll is not a layout move — so a look tile scrolled halfway out of the panel
	 * kept the box it had when it was fully in, and its frame painted over the gallery rows above.
	 *
	 * Cheap by construction: it touches `rect` only, so no slot changes hands and no document is
	 * written. Driven by rAF rather than the APPLY_MS throttle, because a frame that lags its tile
	 * by a fifth of a second while you scroll is exactly the jank the layer was placed inside the
	 * scroll content to avoid.
	 */
	const reposition = React.useCallback(() => {
		setSlots((prev) => {
			let moved = false;
			const next = prev.map((s) => {
				const t = s.tileId === null ? null : tiles.current.get(s.tileId);
				if (!t) return s;
				const rect = rectOf(t.el);
				// EVERY field the render reads, not the four that usually move. A partial comparison is a
				// frame frozen at a stale box with no visible cause — cheap to get right, expensive to
				// find later.
				const same =
					rect.top === s.rect.top &&
					rect.left === s.rect.left &&
					rect.width === s.rect.width &&
					rect.height === s.rect.height &&
					rect.clip?.top === s.rect.clip?.top &&
					rect.clip?.left === s.rect.clip?.left &&
					rect.clip?.width === s.rect.clip?.width &&
					rect.clip?.height === s.rect.clip?.height;
				if (same) return s;
				moved = true;
				return { ...s, rect };
			});
			return moved ? next : prev;
		});
	}, [rectOf]);

	/**
	 * Re-derive slot assignments from the current in-band set.
	 *
	 * THROTTLED, and this is the difference between the pool working and the pool being
	 * pointless. Re-pointing a slot is only free when the render takes `single-slide-render`'s
	 * PATCH path; a re-point that arrives while the previous write is still in flight falls
	 * through to a full srcdoc write, which mints a fresh realm — the exact thing WebKit does
	 * not reclaim. A flick delivers observer callbacks every frame, so an un-throttled pool
	 * re-points every slot ~60 times a second and manufactures realms faster than the old
	 * per-tile design did. Measured on the first cut: 9 iframe elements (the pool working) but
	 * 50 extra srcdoc writes across four traversals, and +472MB retained.
	 *
	 * So assignments settle rather than track: at most one re-point pass per APPLY_MS, and a
	 * slot is not taken away from a tile until that tile has been out of band for RELEASE_GRACE.
	 * Tiles you are actually looking at are unaffected — they hold their slots throughout.
	 */
	const armPark = React.useCallback((list: typeof slots) => {
		window.clearTimeout(parkTimer.current as number);
		const at = Math.min(...list.map(parkDue));
		if (at === Number.POSITIVE_INFINITY) return;
		parkTimer.current = window.setTimeout(
			() => {
				if (!alive.current) return;
				const now = Date.now();
				setSlots((cur) => {
					const out = cur.map((s) => (parkDue(s) <= now ? { ...s, parked: true } : s));
					armPark(out); // the ones freed later than the oldest are due later
					return out;
				});
			},
			at - Date.now() + 50, // a past due time is a 0 delay
		);
	}, []);

	const schedule = React.useCallback(() => {
		if (!alive.current || pending.current !== null) return;
		const wait = Math.max(0, APPLY_MS - (Date.now() - lastApply.current));
		pending.current = window.setTimeout(() => {
			pending.current = null;
			lastApply.current = Date.now();
			const now = Date.now();
			// A tile still inside its grace window keeps its slot, so a tile that flickers across
			// the band edge during a scroll does not cost two re-points.
			const holding = (t: Tile) => t.inBand || (leftAt.current.has(t.id) && now - (leftAt.current.get(t.id) as number) < RELEASE_GRACE);
			// ON SCREEN FIRST, then in-band, then most-recently-seen — and the order is
			// load-bearing, not tidy. Slots are handed out in this order and the list is capped at
			// the pool size, so whatever sorts last is what goes without a preview.
			//
			// Two earlier orderings were wrong in ways worth keeping. Ascending `seq` gave the slots
			// to the OLDEST tiles and starved the ones being looked at. Sorting on `inBand` alone is
			// not enough either: the band reaches 250px past the viewport, and during a downward
			// scroll the most recently entered tiles are the ones BELOW the fold — so recency
			// prefers tiles nobody can see yet over tiles filling the screen right now.
			//
			// ON SCREEN MEANS INSIDE THE SCROLLERS THE TILE ITSELF SITS IN, not inside the window, and
			// the difference is not academic: every grid this serves scrolls inside a container (the
			// picker's dialog, the phone sheet, Reshape's `max-h-[60vh]` popover, the overview's flex
			// column), and the gallery nests a SECOND one — the looks panel — inside the first.
			// Measuring against `window.innerHeight` counted tiles the scroller had clipped away as
			// visible (19 "on screen" against 12 really visible at one desktop offset), and measuring
			// against one box for the whole pool got the nested case wrong the same way one level
			// down. Both collapse this three-tier order into the pure LRU the paragraph above says is
			// not enough, by making almost everything rank 0.
			const seen = (t: Tile) => {
				const v = visibleBox(t.el);
				return v.bottom - v.top > 1 && v.right - v.left > 1;
			};
			const ranked = [...tiles.current.values()].filter(holding).map((t) => ({ t, on: seen(t) }));
			const rank = (x: { t: Tile; on: boolean }) => (x.on ? 0 : x.t.inBand ? 1 : 2);
			// THE CAP COVERS EVERYTHING ON SCREEN, so the sort decides who waits a beat, never who is
			// left staring at an empty card.
			const cap = Math.min(ceilingRef.current, Math.max(Math.min(baseSlotsRef.current, ceilingRef.current), ranked.filter((x) => x.on).length));
			const want = ranked
				.sort((a, b) => (rank(a) === rank(b) ? b.t.seq - a.t.seq : rank(a) - rank(b)))
				.slice(0, cap)
				.map((x) => x.t);
			const next = slotsRef.current.map((s) => ({ ...s }));
			const held = new Set<number>();
			// A STALE frame is one built for a LOOK (palette, mode, theme, and a grid's deck-wide CSS) no tile has any more: a palette change leaves every
			// free frame keyed to the old look, and such a frame is the first to reuse and never a reason to grow (growing past
			// them doubled a one-shape grid on FULL, 10 frames to 20). Staleness is read from the look and never from which
			// tiles happen to be registered (and with none registered, from the last looks the grid had): a filter or a remounted panel unregisters the Mermaid tile for a while, and
			// calling its frame stale then handed it to a plain tile, or trimmed it, on every round trip (checker 18).
			// `deckCss` comes from the HOST, never from the tiles: inferring it ("every registered tile carries the same CSS") turned
			// true when a filter hid the Add slide gallery's local layout, which then made its frame stale and trimmed it on
			// every round trip, the Mermaid churn again through another shape (card grader, #3441).
			const all = [...tiles.current.values()];
			const deckCss = !tileCssRef.current;
			// NO tile registered (a search that matched nothing renders an empty state, and every tile leaves) is not a look
			// change: judge staleness by the last looks the grid had. Reading it from the empty set called every frame stale
			// and trimmed the spare on every empty-search bounce, one document per typo on LITE (card grader, #3441).
			const looks = all.length > 0 ? new Set(all.map((t) => lookKey(t.props, deckCss))) : lastLooksRef.current;
			lastLooksRef.current = looks;
			const stale = (x: { props: PooledPreviewProps | null }) => !x.props || !looks.has(lookKey(x.props, deckCss));
			// `mixed`: the grid holds more than one shape of the current look, counting the frames a filtered-out tile left
			// behind. Only then is the spare for anything; a look change retires the rest and the trim gives it back.
			const mixed = new Set([...all.map((t) => `${identityKey(t.props)}\u0000${shapeKey(t.props)}`), ...next.filter((x) => !stale(x)).map((x) => `${x.id}\u0000${x.key}`)]).size > 1;
			// 1. A tile keeps the slot it already has — but ONLY if it survived the cap above.
			//
			//    Testing `holding()` here instead was a real bug and a visible one: a tile that had
			//    scrolled off but was still inside its grace window kept squatting on a slot while a
			//    tile now filling the screen waited for one. Caught by looking at the grid — three
			//    on-screen tiles rendered as empty cards. The priority order is only worth computing
			//    if it also decides who KEEPS a slot, not just who gets a free one.
			const wantIds = new Set(want.map((t) => t.id));
			for (const s of next) {
				if (s.tileId !== null && wantIds.has(s.tileId)) held.add(s.tileId);
				else {
					if (s.tileId !== null) s.freeSince = now;
					s.tileId = null;
					// A free slot is hidden anyway; clearing the flag keeps it from outliving the slide it was waiting on.
					s.pending = false;
				}
			}
			// 2. Everything else takes a free slot, preferring one whose document is already the
			//    right SHAPE so the render patches instead of rewriting.
			for (const t of want) {
				if (held.has(t.id)) {
					const mine = next.find((s) => s.tileId === t.id);
					if (mine) {
						if (showsOther(mine.props, t.props)) {
							mine.pending = true;
							mine.pendingSince = Date.now();
						}
						mine.props = t.props;
						// The KEY too. Without this a held slot keeps the shape it was built for while its props
						// move on — a palette or mode toggle changes the key of every tile at once — and the
						// shape-preference lookup below then matches an arriving tile against a document that no
						// longer exists, sending it down the full-write path it exists to avoid.
						mine.key = shapeKey(t.props);
						// The identity cannot change under a held tile — it is the same tile — so it is not
						// re-derived here.
						mine.rect = rectOf(t.el);
					}
					continue;
				}
				const k = shapeKey(t.props);
				const idk = identityKey(t.props);
				// A free slot of the same IDENTITY, preferring one that also matches the shape so the
				// render patches instead of rewriting. Never a slot of another identity, whatever the
				// pressure: that one is not a cost, it is a wrong answer.
				//
				// A NEW SLOT OF THIS SHAPE BEATS A FREE ONE OF ANOTHER, whenever no free slot of this shape
				// is left — not only when the pool holds none at all. Taking the other shape's slot is a full
				// rewrite now and another when a tile of that shape wants it back: two fresh documents, on
				// WebKit two permanent ones, on every traversal. Measured on the Add slide gallery, which is
				// kept mounted between opens: with 15 plain tiles on screen and 15 slots, the 15th plain tile
				// took the one Mermaid slot (its own slots were all held), and the Mermaid tile then rewrote
				// a plain one. The old test only grew the pool for a shape with NO slot, so it missed this.
				//
				// AND ONE PAST THE CEILING (`SHAPE_SPARE`) while that is the only way to avoid the steal. A
				// LITE pool's ceiling is 12, and the same gallery puts 12 plain tiles on screen at 1440x900:
				// at the ceiling the steal is forced, and it cost about two documents on every reopen, with no
				// bound (MR-3 under `?tier=lite`: 31 steals in 12 runs). With one spare frame: 0 steals, the
				// document count flat across reopens in 12 of 12 runs. Owner's call, 2026-11-22
				// (2026-11-12-device-capability-tiers.md §4.2). Still bounded by HARD_MAX_SLOTS.
				//
				// A STALE frame (built for a look no tile has now, see `stale`) goes before any new one: no tile can patch
				// into it, so reusing it costs the same write and keeps the frame count where it was.
				const free = next.filter((s) => s.tileId === null && s.id === idk);
				let slot = free.find((s) => s.key === k) ?? free.find(stale);
				if (!slot && next.length < slotRoom(ceilingRef.current, mixed)) {
					slot = { tileId: null, rect: { top: 0, left: 0, width: 0, height: 0 }, props: null, key: k, id: idk, gen: 0 };
					next.push(slot);
				}
				slot ??= free[0];
				if (!slot) {
					// LAST RESORT: re-key a free slot of another identity. Bumping `gen` makes React unmount
					// and remount it, which destroys a document — the thing this module exists to avoid — so it
					// happens only when the alternative is a tile that can never be shown at all. Reachable only
					// in a grid that MIXES identities (none does today) once every slot belongs to the other one:
					// without this the grid would render permanently blank, because nothing re-runs this pass
					// while it sits still. A blank grid is a worse answer than one recycled frame.
					const spare = next.find((x) => x.tileId === null);
					if (!spare) continue;
					spare.id = idk;
					spare.gen++;
					spare.props = null;
					slot = spare;
				}
				slot.tileId = t.id;
				if (showsOther(slot.props, t.props)) {
					slot.pending = true;
					slot.pendingSince = Date.now();
				}
				slot.props = t.props;
				slot.key = k;
				slot.rect = rectOf(t.el);
				slot.freeSince = null;
				slot.parked = false;
			}
			// A LOWERED CEILING (the device tier dropped to LITE mid-session) gives back the free frames above it. Only from the
			// END, because a slot's place in the list is its React identity; a held slot there is trimmed by a later pass, once its
			// tile leaves, since the cap above already keeps `want` within the ceiling. A pool that holds more than one shape keeps
			// its SHAPE_SPARE while `mixed`: trimming it would hand the steal straight back on the next traversal.
			// Once a look change leaves the grid one shape, the spare goes back with the rest.
			while (next.length > slotRoom(ceilingRef.current, mixed) && next[next.length - 1].tileId === null) next.pop();
			setSlots(next);
			// THE BOUND on a hidden slot: a frame that never reports a paint of its new slide must not leave its tile blank for
			// good. Each slot is shown PENDING_HARD_MS after it began waiting, whatever it holds. The next deadline is read from
			// the state the updater just produced, never from `slotsRef`, which can lag a queued `setSlots` (checker on #3507).
			if (hardTimer.current === null && next.some((x) => x.pending)) armHardRef.current(PENDING_HARD_MS);
			// A tile held only by its grace window loses its slot when the window ends — but only if a
			// pass runs then, and when a whole surface closes nothing else would arm one: every slot
			// stayed held by tiles nobody could see, for good, and none of them was ever parked.
			let graceLeft = Number.POSITIVE_INFINITY;
			for (const t of want) if (!t.inBand && leftAt.current.has(t.id)) graceLeft = Math.min(graceLeft, RELEASE_GRACE - (now - (leftAt.current.get(t.id) as number)));
			if (graceLeft !== Number.POSITIVE_INFINITY) {
				window.clearTimeout(graceTimer.current as number);
				graceTimer.current = window.setTimeout(schedule, graceLeft + 10);
			}
			// Park what stays free (see PARK_MS). One timer for the pool, armed for the OLDEST free slot's
			// due time: re-arming at now+PARK_MS on every pass meant a pool whose passes came faster than
			// that (a scrolling grid) never parked anything.
			armPark(next);
			onSettleRef.current?.({ capacity: ceilingRef.current, slots: next.length, held: next.filter((x) => x.tileId !== null).length });
		}, wait);
	}, [rectOf, armPark]);

	/** Scrollers BETWEEN a tile and the layer — the ones whose scrolling moves tiles under a layer
	 *  that stays still. Counted once per element and released with the pool. */
	const nested = React.useRef(new Map<HTMLElement, () => void>());
	const raf = React.useRef(0);
	const watchNested = React.useCallback(
		(el: HTMLElement) => {
			const wrapper = layerRef.current?.parentElement;
			if (!wrapper || typeof window === 'undefined') return;
			for (let a: HTMLElement | null = el.parentElement; a && a !== wrapper && wrapper.contains(a); a = a.parentElement) {
				if (nested.current.has(a) || typeof getComputedStyle !== 'function') continue;
				const cs = getComputedStyle(a);
				if (!/(auto|scroll|overlay)/.test(`${cs.overflowX} ${cs.overflowY}`)) continue;
				const onScroll = () => {
					if (raf.current) return;
					raf.current = window.requestAnimationFrame(() => {
						raf.current = 0;
						reposition();
					});
				};
				a.addEventListener('scroll', onScroll, { passive: true });
				nested.current.set(a, () => a.removeEventListener('scroll', onScroll));
			}
		},
		[reposition],
	);

	// ── CAPTURE ── a still of what a slot shows, for a host's poster tier (map-rail/poster-cache.ts).
	// The slot's frame is a same-origin document the pool already owns, so a capture reads its rendered section; no
	// second render and no new document. Captures queue, run one at a time, and wait until the scroller the pool sits
	// in has been still for CAPTURE_QUIET_MS (and for an idle callback where the browser has one).
	const slotEls = React.useRef(new Map<number, HTMLDivElement>());
	const lastScroll = React.useRef(0);
	const captureQueue = React.useRef<Array<{ run: () => Promise<void>; cancel: () => void }>>([]);
	const capturing = React.useRef(false);
	const quietTimer = React.useRef(0);
	const drainCaptures = React.useCallback(() => {
		if (!alive.current || capturing.current || captureQueue.current.length === 0 || quietTimer.current) return;
		// Both gates: the pool's scroller still for CAPTURE_QUIET_MS, and the reader for CAPTURE_INPUT_QUIET_MS.
		const wait = captureWait(Date.now() - lastScroll.current, readerQuietFor());
		const go = () => {
			quietTimer.current = 0;
			if (!alive.current) return;
			if (captureWait(Date.now() - lastScroll.current, readerQuietFor()) > 0) return drainCaptures();
			const job = captureQueue.current.shift();
			if (!job) return;
			capturing.current = true;
			job.run().finally(() => {
				capturing.current = false;
				drainCaptures();
			});
		};
		const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
		quietTimer.current = window.setTimeout(() => {
			if (idle) idle(go, { timeout: 1000 });
			else go();
		}, wait);
	}, []);
	// Follow the device tier: when `html[data-device-tier]` changes, re-render (new caps) and run a pass (trim to them).
	React.useEffect(() => {
		if (typeof MutationObserver === 'undefined') return;
		const mo = new MutationObserver(() => {
			setTierTick((n) => n + 1);
			schedule();
		});
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-device-tier'] });
		return () => mo.disconnect();
	}, [schedule]);
	React.useEffect(() => {
		const wrapper = layerRef.current?.parentElement;
		const scroller = wrapper ? scrollParent(wrapper) : null;
		const target: HTMLElement | Window | null = scroller ?? (typeof window === 'undefined' ? null : window);
		if (!target) return;
		const onScroll = () => {
			lastScroll.current = Date.now();
		};
		target.addEventListener('scroll', onScroll, { passive: true });
		// From the pool's mount, not its first capture: the first capture is the costliest (its fonts are fetched and
		// encoded), and a reader typing before it must hold it back like any other.
		hearInput();
		return () => {
			target.removeEventListener('scroll', onScroll);
			window.clearTimeout(quietTimer.current);
			quietTimer.current = 0;
			// A pool that is gone captures nothing, and every waiting caller hears so.
			for (const job of captureQueue.current) job.cancel();
			captureQueue.current = [];
		};
	}, []);
	/** The slot at `index` committed a render. Once it has gone CAPTURE_SETTLE_MS without another, and still shows its
	 *  tile's current props, the tile is offered a capture. */
	const settleTimers = React.useRef(new Map<number, number>());
	React.useEffect(
		() => () => {
			for (const t of settleTimers.current.values()) window.clearTimeout(t);
			settleTimers.current.clear();
		},
		[],
	);
	/** The props each slot's frame shows, whether or not a tile held the slot when it drew. No entry: blank, failed, or an
	 *  older render landed last. A picture is offered of nothing else: a tile keeps its first one, and it is stored. */
	const drew = React.useRef(new Map<number, PooledPreviewProps>());
	const offer = React.useCallback(
		(index: number) => {
			const s = slotsRef.current[index];
			const t = s && s.tileId !== null ? tiles.current.get(s.tileId) : undefined;
			const handler = t?.picture?.current;
			if (!alive.current || !s || !t || !handler || s.props !== t.props || !drawsSame(drew.current.get(index), s.props)) return;
			const tileId = t.id;
			const props = s.props;
			handler(
				() =>
					new Promise<Blob | null>((resolve) => {
						let tries = 0;
						const job = {
							run: async () => {
								// The capture code is its own chunk: every pool host loads this file, and only the slide map captures.
								const { captureSlot, slotShows, SCROLLED } = await import('./pool-capture');
								// Still this tile with these props, by value, and the frame itself shows them: true before the capture and after it.
								const holds = () => {
									const now = slotsRef.current[index];
									return !!now && now.tileId === tileId && drawsSame(now.props, props) && drawsSame(tiles.current.get(tileId)?.props, props);
								};
								const same = () => holds() && slotShows(slotEls.current.get(index), props);
								// A full write still loading is waited for (a few times), never captured.
								if (!same() && tries++ < 8 && holds()) {
									window.setTimeout(() => {
										if (!alive.current) return resolve(null);
										captureQueue.current.push(job);
										drainCaptures();
									}, 250);
									return;
								}
								const got = same() ? await captureSlot(slotEls.current.get(index), same, () => captureWait(Date.now() - lastScroll.current, readerQuietFor()) === 0) : null;
								// The reader scrolled or typed while the capture code loaded: back to the front of the queue, which
								// waits for the scroller and the reader to be quiet again before it runs anything.
								if (got === SCROLLED) {
									// A pool that is gone drains nothing: answer now, or the caller waits for good.
									if (!alive.current) return resolve(null);
									captureQueue.current.unshift(job);
									return;
								}
								resolve(got);
							},
							cancel: () => resolve(null),
						};
						captureQueue.current.push(job);
						drainCaptures();
					}),
			);
		},
		[drainCaptures],
	);
	// A slot handed a DIFFERENT slide stays hidden until its frame paints that slide (followup 3507-p2): the patch lands a beat
	// after the slot moves, and until then the frame still holds the last tile's picture. A search that re-ranked the gallery
	// showed `math`'s tile wearing the video slide's poster. Hiding costs nothing: the tile's own blank face shows through.
	// Only a paint OF THE SLIDE THE SLOT NOW HOLDS clears it: under load a render issued for the slot's previous slide lands
	// after the slot moved on, and reading that paint as the new one showed the old picture again (`movie` then `science`
	// under `--workers=4`, checker on #3507).
	const slotPainted = React.useCallback((index: number, painted: { sample: string; extraCss: string | undefined }) => {
		const s = slotsRef.current[index];
		if (!s?.pending || !paintedIsCurrent(s.props, painted)) return;
		setSlots((prev) => prev.map((x, j) => (j === index && x.pending ? { ...x, pending: false } : x)));
	}, []);
	const offerSoon = React.useCallback(
		(index: number) => {
			const s = slotsRef.current[index];
			const t = s && s.tileId !== null ? tiles.current.get(s.tileId) : undefined;
			if (!t?.picture?.current) return;
			window.clearTimeout(settleTimers.current.get(index));
			settleTimers.current.set(index, window.setTimeout(() => offer(index), CAPTURE_SETTLE_MS));
		},
		[offer],
	);
	const slotRendered = React.useCallback(
		(index: number, current: boolean) => {
			const s = slotsRef.current[index];
			if (current && s?.props && !s.parked) drew.current.set(index, s.props);
			else drew.current.delete(index);
			offerSoon(index);
		},
		[offerSoon],
	);
	// A SLOT THAT GOT ITS TILE BACK, or new props with the same values, draws nothing: its frame already shows them, so no
	// render reports. A frame that finished drawing while its tile was briefly out of reach of a scroll then never offered
	// its picture, and the tile stayed without a poster (studio-map-posters.spec.ts, WebKit, 27 of 224 runs).
	// In an effect, never in the pass itself: `offer` reads the committed slots. A parked frame is blank, and a remounted
	// (`gen`) or trimmed one is another document, so what they drew before does not count.
	const heldAs = React.useRef<typeof slots>([]);
	React.useEffect(() => {
		const before = heldAs.current;
		heldAs.current = slots;
		for (const i of [...drew.current.keys()]) if (!slots[i] || slots[i].parked || slots[i].gen !== before[i]?.gen) drew.current.delete(i);
		slots.forEach((s, i) => {
			if (before[i]?.tileId === s.tileId && before[i].props === s.props) return;
			if (s.tileId !== null && drawsSame(drew.current.get(i), s.props)) offerSoon(i);
		});
	}, [slots, offerSoon]);

	const api = React.useMemo<PoolApi>(
		() => ({
			register(tile) {
				tiles.current.set(tile.id, tile);
				watchNested(tile.el);
				schedule();
			},
			unregister(id) {
				tiles.current.delete(id);
				// RELEASE THE SCROLLERS THAT WENT WITH IT. A looks panel is mounted per open and its
				// scroller is a fresh element each time, so a Map keyed by that element — holding a
				// listener closure over it — pins the whole detached panel subtree for the dialog's
				// lifetime. Measured: twelve panel opens left twelve detached scrollers and ~114
				// detached nodes alive through a forced GC, in the one module whose subject is
				// retained memory. Unregister is the right moment: a panel unmounting is exactly what
				// unregisters its tiles.
				for (const [el, off] of nested.current) {
					if (el.isConnected) continue;
					off();
					nested.current.delete(el);
				}
				// FREE ITS FRAME NOW, not at the next throttled pass. A tile that left the page (a search dropped it) leaves its
				// frame where it stood, holding its picture, and the tile that moves into that spot wears it until the pass runs:
				// `movie` then `science` put the video slide's poster on `math` (followup 3507-p2). Freeing hides the frame; the
				// document stays alive for the next tile, so this costs no write.
				if (slotsRef.current.some((x) => x.tileId === id)) {
					const at = Date.now();
					setSlots((prev) => prev.map((x) => (x.tileId === id ? { ...x, tileId: null, freeSince: at, pending: false } : x)));
				}
				schedule();
			},
			setInBand(id, inBand) {
				const t = tiles.current.get(id);
				if (!t || t.inBand === inBand) return;
				t.inBand = inBand;
				if (inBand) {
					t.seq = ++seq.current;
					leftAt.current.delete(id);
				} else leftAt.current.set(id, Date.now());
				schedule();
			},
			updateProps(id, props) {
				const t = tiles.current.get(id);
				if (!t) return;
				t.props = props;
				if (t.inBand) schedule();
			},
		}),
		[schedule, watchNested],
	);

	// The layout moving is the ONLY thing that invalidates a position, so it is the only thing
	// that recomputes one. Covers a resize, a column-count change, a filter shortening the grid
	// and a looks panel opening a row — all of which move tiles without any of them scrolling.
	// TEARDOWN, and the ordering is the whole subtlety. React runs a deleted tree's cleanups PARENT
	// FIRST, and unmounting the grid unregisters every tile, each of which schedules a pass — so
	// clearing the timer here cannot cancel the ones armed after this runs. Measured: one timer
	// still armed after unmount. `alive` is what actually stops it: `schedule()` refuses to arm once
	// the pool is gone. Without it the callback holds this pool's closures for up to APPLY_MS past
	// unmount, in the one module whose subject is retained memory.
	// The body sets `alive` back to true because StrictMode (the dev server) runs this cleanup and
	// then re-runs the effect on the SAME refs; without that reset the pool never armed again and
	// painted nothing on `astro dev`. It then arms one pass, because the tiles' own effects re-ran
	// FIRST (children before parent) and their `schedule()` calls were refused while `alive` was
	// false. `schedule` is stable (its one dependency, `rectOf`, has none), so this runs once.
	React.useEffect(() => {
		alive.current = true;
		schedule();
		return () => {
			alive.current = false;
			if (pending.current !== null) window.clearTimeout(pending.current);
			pending.current = null;
			window.clearTimeout(parkTimer.current as number);
			window.clearTimeout(graceTimer.current as number);
			window.clearTimeout(hardTimer.current as number);
			hardTimer.current = null;
			if (raf.current) window.cancelAnimationFrame(raf.current);
			raf.current = 0;
			for (const off of nested.current.values()) off();
			nested.current.clear();
		};
	}, [schedule]);

	// THE CAPACITY IS KNOWN BEFORE ANY PASS, so it is reported at once, from a layout effect, which runs before
	// the effects of the host that wraps this pool. A host that settles in an effect (the map rail) therefore
	// has it at its first settle. It is reported again whenever the ceiling changes, and after every pass with
	// what the pool then retains.
	React.useLayoutEffect(() => {
		onSettleRef.current?.({ capacity: ceiling, slots: slotsRef.current.length, held: slotsRef.current.filter((x) => x.tileId !== null).length });
	}, [ceiling]);

	React.useEffect(() => {
		const layer = layerRef.current;
		if (!layer || typeof ResizeObserver === 'undefined') return;
		const ro = new ResizeObserver(() => schedule());
		if (layer.parentElement) ro.observe(layer.parentElement);
		return () => ro.disconnect();
	}, [schedule]);

	// A PASS WHEN THE SURFACE STOPS MOVING. Which tiles get a frame is decided by what is on screen (`seen`), measured
	// against the viewport, and a surface that slides or zooms in (the phone sheet rises from the bottom; the desktop
	// dialog zooms from 95%) moves its tiles with a transform: no scroll, no resize, nothing an observer reports. The pass
	// that a reopen runs lands mid-slide, while the lower tiles are still below the viewport, so it gives their frames to
	// tiles nobody can see, and nothing ran another pass once the sheet stopped. At 390x844 on LITE, 2 of the 6 tiles on
	// screen stayed blank after every reopen (1 before #3441; MR-3's note called it "the tile at the edge that is still
	// writing its srcdoc"). An animation or transition that ends on an ancestor of the layer now schedules a pass, which
	// only re-decides who holds a frame (`schedule` is throttled to APPLY_MS).
	React.useEffect(() => {
		const layer = layerRef.current;
		if (!layer) return;
		const onEnd = (e: Event) => {
			if (e.target instanceof Node && e.target.contains(layer)) schedule();
		};
		document.addEventListener('animationend', onEnd, true);
		document.addEventListener('transitionend', onEnd, true);
		return () => {
			document.removeEventListener('animationend', onEnd, true);
			document.removeEventListener('transitionend', onEnd, true);
		};
	}, [schedule]);

	return (
		<PoolContext.Provider value={api}>
			<div className={cn('relative', className)}>
				{children}
				{/* The frames. `aria-hidden` and `pointer-events-none`: every tile's chrome is a real
				    button in `children` above, and this layer must never take a click or a tab stop. */}
				<div ref={layerRef} aria-hidden className="pointer-events-none absolute inset-0">
					{slots.map((s, i) => {
						// TWO BOXES, and the outer one is what stops a frame painting where its tile is
						// hidden. The OUTER box is the visible part of the tile (`rect.clip`) and clips;
						// the INNER box is the tile's WHOLE rect, offset back into place. The frame has to
						// keep the tile's full size because `single-slide-render` scales its render to the
						// host box — cropping that box would shrink the slide instead of cropping it.
						const clip = s.rect.clip ?? { top: s.rect.top, left: s.rect.left, width: s.rect.width, height: s.rect.height };
						const hidden = s.tileId === null || s.pending === true || clip.width < 1 || clip.height < 1;
						return (
							<div
								// KEYED BY SLOT, NEVER BY TILE — the whole mechanism in one line. React then
								// reuses this DeckPreview across reassignments, so its iframe is never
								// unmounted and the new sample reaches a live document through the patch path.
								// Keying by tile would unmount and remount, which is precisely the teardown
								// WebKit does not reclaim.
								// biome-ignore lint/suspicious/noArrayIndexKey: the slot index IS the identity here.
								key={`${i}:${s.gen}`}
								ref={(el) => {
									if (el) slotEls.current.set(i, el);
									else slotEls.current.delete(i);
								}}
								className="absolute overflow-hidden"
								style={{ top: clip.top, left: clip.left, width: clip.width, height: clip.height, visibility: hidden ? 'hidden' : 'visible' }}
							>
								<div data-slide-frame className="absolute overflow-hidden" style={{ top: s.rect.top - clip.top, left: s.rect.left - clip.left, width: s.rect.width, height: s.rect.height, ...slideFrameStyle('flat') }}>
									{s.props ? <DeckPreview {...(s.parked ? parkedProps(s.props) : s.props)} drawn={s.props.drawn ?? hasDrawnFence(s.props.sample)} chromeless active className="size-full" aria-hidden onRender={(current) => slotRendered(i, current)} onPaint={(painted) => slotPainted(i, painted)} /> : null}
								</div>
							</div>
						);
					})}
				</div>
			</div>
		</PoolContext.Provider>
	);
}


let nextTileId = 1;

/**
 * A tile's preview box. Renders NOTHING but an empty box of the right size — the pixels come
 * from a pooled frame positioned over it. Drop-in for `SlideThumbFace`: same props, same
 * `className` contract (the caller passes the box, e.g. `aspect-video w-full`).
 *
 * Outside a `PreviewPool` it renders the placeholder and no preview rather than throwing, so a
 * caller that has not been wrapped yet degrades to an empty tile instead of a crash.
 */
export function PooledThumbFace({ className, onPicture, ...props }: PooledPreviewProps & { className?: string; onPicture?: PictureHandler }) {
	const pool = React.useContext(PoolContext);
	// Read by the pool after a slot renders this tile, so a new handler never re-registers the tile.
	const pictureRef = React.useRef(onPicture);
	pictureRef.current = onPicture;
	const ref = React.useRef<HTMLDivElement>(null);
	const id = React.useRef(0);
	if (id.current === 0) id.current = nextTileId++;
	// The observer reports band membership; the POOL decides what that earns. Kept separate from
	// the props effect below so a prop change does not re-subscribe the observer.
	React.useEffect(() => {
		const el = ref.current;
		if (!el || !pool) return;
		const tileId = id.current;
		pool.register({ id: tileId, el, props: propsRef.current, inBand: false, seq: 0, picture: pictureRef });
		if (typeof IntersectionObserver === 'undefined') {
			// No observer (jsdom, very old engines): treat everything as in band. The pool's slot
			// ceiling still bounds the documents, so this degrades to "eager" rather than "unbounded".
			pool.setInBand(tileId, true);
			return () => pool.unregister(tileId);
		}
		const io = new IntersectionObserver(
			(entries) => {
				// READ THE LAST ENTRY, never `entries[0]` — a coalesced batch carries several records
				// for one target and only the last is the observer's current answer. The same hazard,
				// and the same fix, as `useInView` in slide-thumb.tsx, which documents the measurements.
				const e = entries[entries.length - 1];
				if (e) pool.setInBand(tileId, e.isIntersecting);
			},
			// ROOTED AT THE SCROLLER, not at the viewport, because `rootMargin` is applied to the
			// ROOT only: with a null root the observer still clips against intermediate scrollers and
			// the margin buys nothing on any of these grids (all three scroll inside a container).
			// The margin itself is TIGHTER than the 250px the per-tile window used, and for a
			// different reason: there it bought a head start on an expensive cold mount, while here a
			// re-point is a patch into a living document. 150px covers most of a row.
			{ root: scrollParent(el), rootMargin: '150px' },
		);
		io.observe(el);
		return () => {
			io.disconnect();
			pool.unregister(tileId);
		};
	}, [pool]);
	// THE TILE LEAVES THE POOL IN THE COMMIT THAT REMOVES IT, from a LAYOUT cleanup. `unregister` frees the tile's frame, and
	// the frame must be hidden in the same paint that removes the tile. A passive cleanup can run after the browser has
	// painted the new grid, so for one frame the old picture stood over whatever tile moved into its place: `movie` then
	// `science` left the video slide's poster visible after the video tile was gone, in 15 runs of 20 under load (the
	// check for followup 3507-p2). A layout cleanup runs inside the commit, and the pool's state update it makes is flushed
	// before the paint. Registering stays in the passive effect above: a layout effect runs before the pool's own layer ref
	// is attached, and `register` reads it to find the scrollers between a tile and the layer. That effect unregisters
	// again on its way out, which frees nothing twice: by then the tile's panel has left the document, and only then can
	// `unregister` release the scroll listener it held on it.
	React.useLayoutEffect(() => {
		if (!pool) return;
		const tileId = id.current;
		return () => pool.unregister(tileId);
	}, [pool]);

	const propsRef = React.useRef(props);
	propsRef.current = props;
	// Deliberately dependency-less: it runs after EVERY render, which is what keeps a slot's
	// content in step with a tile whose sample changed (a variant token applied, a search
	// re-ranking the same component into a different tile).
	React.useEffect(() => {
		if (pool) pool.updateProps(id.current, propsRef.current);
	});

	return <span ref={ref} className={cn('block', className)} />;
}
