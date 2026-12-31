import { nextTask } from '@laticent/squadra';
import * as React from 'react';
import { type ChartDetailHandle, ChartDetailLayer } from '@/components/chart-detail-layer';
import { isChunkLoadError, recoverStaleDeploy } from '@/lib/chunk-load';
import { engineBaseFor } from '@/lib/engine-base';
import { createFrameHosts, type FrameHosts } from '@/lib/frame-hosts';
import { createFrameScheduler } from '@/lib/frame-scheduler';
import { type SlideFrameLift, slideFrameStyle } from '@/lib/slide-frame';
import { cn } from '@/lib/utils';
import {
	createSingleSlideRenderer,
	type NewcomerBake,
	type SingleSlideOptions,
	type SingleSlideRenderer,
} from '@/playground/single-slide-render';
// The Nacre loader's CSS. Imported here beside the loader markup it styles (below). NOTE: this
// does NOT gate payload by consumer — Vite co-locates it into a shared chunk (resolve-narration,
// in single-slide-render's graph) that every DeckPreview host pulls, so Astro inlines the ~1.5KB
// into every page regardless of which component declares the import. It's screen-only and fully
// scoped to `.nacre-loader*` (no global leak); detaching it from the shared chunk is a separate
// bundling task (tracked in 2026-07-21-studio-preview-reframe-in-place.md), not an import-site move.
import '@/styles/nacre-loader.css';
import type { SparkFitReport } from '@/lib/spark-fit';
import { applyStepAt, stepEnter, stepsOfSection } from '../../../lib/core/step-state.mjs';

/** The tab's mark that the preview's Reload button reloaded it (DeckPreview `reloaded`). Per tab, so sessionStorage. */
const RELOADED_KEY = 'feybon-preview-engine-reloaded';
// How long a render on a loader host may go unsettled before the preview shows its failure card with Retry (owner,
// 2026-11-28, D4). The card clears itself if that render settles later.
const HUNG_RENDER_MS = 30000;

/**
 * The card's reason for a render that failed. The renderer's own reasons ("this slide's source renders as 2 slides…")
 * tell an author what to change, so they show as they are. A network error is the browser's wording, and different in
 * every browser ("Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", a module URL), so
 * the card says what to do and the console keeps the browser's words, as the engine-load card does (#3617's checker).
 */
const NETWORK_ERROR = /failed to fetch|load failed|networkerror|importing a module script failed|dynamically imported module|chunkloaderror|loading chunk/i;
function failureReason(error: string): string {
	if (!NETWORK_ERROR.test(error)) return error;
	console.warn('[preview] a render failed on the network:', error);
	return 'the server couldn’t be reached; check the connection, then Retry';
}

/**
 * The same-origin engine directory (`/playground/v/<hash>/`) a host's engine URL loads from, or null. A tab whose
 * directory the live page no longer names outlived a deploy (`recoverStaleDeploy`).
 */
function engineDirOf(engineUrl: string | undefined): string | null {
	if (!engineUrl || typeof location === 'undefined') return null;
	try {
		const url = new URL(engineUrl, location.href);
		if (url.origin !== location.origin) return null;
		return engineBaseFor(url.pathname);
	} catch {
		return null;
	}
}

// The React single-slide wrapper over single-slide-render.ts — the plain
// single-stage bridge HeroPreview renders through for its Preview face: a figure
// host that live-renders ONE deck on engine-ready and re-renders on the global
// palette/mode flip, deferring while hidden (a tab panel). It NEVER reimplements
// the engine; it owns a stable renderer instance (like the old createLandingEngine
// ref). The font-embed fix rides in single-slide-render.ts, so every consumer
// (landing included) now registers the vendored Caveat/Shantell faces.

export type DeckPreviewProps = {
	/** Renderer config (themeBase / runtimeUrl / engineUrl) — built from page data. */
	options: SingleSlideOptions;
	/** Markdown to render — one slide, or (with `slideIndex`) a whole deck. */
	sample: string;
	/**
	 * DECK CONTEXT. `sample` is a WHOLE DECK and only the slide at this 0-based index is
	 * shown. Set it whenever the host knows the slide's place in a deck, because the
	 * engine derives the page number from a slide's ordinal position among the sections
	 * it parses — so a host that hands it one sliced-out slide gets "1 of 1" printed on
	 * every slide. Omit for a genuinely standalone slide (a landing island, a component
	 * specimen), where 1-of-1 is the truth.
	 *
	 * Pass `slideCount` and `slideMarkdown` WITH it — they are not optional extras. The
	 * index only identifies a slide while the engine's section count matches the caller's
	 * slide count, and it does not for every deck (`split: headings` expands one authored
	 * slide into several). Without them a mismatch paints the WRONG
	 * SLIDE; with them it falls back to `slideMarkdown` — the right slide, numbered 1 of 1.
	 */
	slideIndex?: number;
	/** How many slides the host believes `sample` holds. Narrowing is skipped unless the
	 *  engine's section count agrees. Required with `slideIndex`. */
	slideCount?: number;
	/** The shown slide alone (front matter + that slide), rendered as the fallback when the
	 *  counts disagree. Required with `slideIndex`. */
	slideMarkdown?: string;
	/** The caret line's text. When the shown slide SPLITS (portrait/square), the preview shows the
	 *  page of its run that holds this line, and a page indicator under it. Ignored otherwise. */
	caretText?: string;
	/** An explicit page of the shown slide's split run, from the host's navigation (a swipe, an
	 *  arrow key, the ‹ › buttons). Wins over `caretText` while it is set. */
	pageIndex?: number;
	/** How many rendered slides each of the host's slides becomes, when a panes slide the engine
	 *  SPLITS makes one become two, or a heading split several (Lente's `pageRuns`,
	 *  lib/core/lente-host.mjs, with the pane rule from studio/pane-pages.ts). Index-aligned with
	 *  the host's slides; omit it when every slide is one. The preview then narrows to the right
	 *  section after a split, and shows a split slide one page at a time. */
	paneCounts?: number[];
	/** The page of the shown slide's pane split that holds the caret, or absent to keep the page
	 *  shown. `pageIndex` wins over it. */
	panePage?: number;
	/** The shown slide's run is SLIDES in their own right, not pages of one slide: a chunk the
	 *  deck splits on headings. Its members are already numbered by the host's counter and rail,
	 *  so the "page 2 of 3" pill would describe them wrongly; it is not drawn. */
	runIsSlides?: boolean;
	/** Reports each definitive render of a slide: which slide it showed, and, when that slide
	 *  split, which page of how many. `page` is `null` for an unsplit slide and for a failed
	 *  render. The host's navigation steps through the run, and waits for this after it moves. */
	onSplitPage?: (report: { slide: number; deck: string; canSplit: boolean; page: { index: number; count: number } | null }) => void;
	/** Stable identity for the DECK, not its text. Without it a single-slide deck cannot be
	 *  told from another single-slide deck, and a switch between two of them is stamped as an
	 *  edit — see lib/core/swap-kind.mjs. */
	deckId?: string;
	/** Web origins the reader chose to load this deck's images from (trio follow-up 11). Every
	 *  other web image shows as a placeholder; absent = none, the default on every surface. */
	webOrigins?: string[];
	/**
	 * THE preview the author is looking at — the only one the Preview-fidelity overlay may describe.
	 *
	 * Opt-in, because this component backs three surfaces at once: the editor preview, the Present
	 * overlay, and every visible tile of the slide-overview grid. The findings store is a single
	 * module-level slot, so without this every tile published into it and the panel ended up
	 * describing whichever thumbnail rendered last — and kept describing it after the grid closed.
	 * Unmarked instances render identically and simply do not publish.
	 */
	focused?: boolean;
	/** Whether the sample holds a fence a runtime draws (the plugin registry's drawn fences, lib/plugins/drawn-probe.mjs): the frame then stamps `data-feybon-diagrams` and preloads the library. */
	drawn: boolean;
	/** Force a specific palette instead of the global `<html data-palette>`. */
	paletteOverride?: string;
	/** Render against a raw in-memory theme (Foundry's live derived theme).
	 *  When set, `paletteOverride` should equal `extraTheme.name`. */
	extraTheme?: { name: string; css: string };
	/** Force a specific light/dark mode instead of the global `<html data-mode>`
	 *  — lets a surface audition a theme in both modes (Foundry's specimen). */
	modeOverride?: 'light' | 'dark';
	/** Raw author CSS appended after the theme — Foundry's Layout Studio live
	 *  local-component styles. */
	extraCss?: string;
	/**
	 * Render only while true. Lets a host that may be hidden (a tab panel) defer
	 * the render until it is shown — re-renders on the rising edge.
	 */
	active?: boolean;
	/**
	 * While `active` is false, still draw ONCE when the shown slide (or deck) changes, so a parked frame
	 * names the slide the author is on. Edits stay deferred; only a slide crossing renders. Off by default:
	 * a hidden host that nobody reads should not pay for it. The Studio's phone Source tab turns it on,
	 * because the editor's tooltips read the frame (the thin-card ink pick) and the frame is otherwise
	 * left on whichever slide was last shown there.
	 */
	followWhenParked?: boolean;
	/**
	 * FRAME-ALIGNED coalescing for a live-editing host (per-keystroke source
	 * edits). Instead of a trailing timer, a change marks the preview dirty and
	 * schedules ONE render on the next animation frame; a burst of keystrokes
	 * within a frame collapses into a single render of the LATEST state (the
	 * video-game render-loop model). An in-flight guard means a slow render never
	 * backs up — the newest state paints as soon as the previous one settles. The
	 * first paint is always immediate. Omit (default false) for a static-`sample`
	 * host (landing, showcases): it renders eagerly, a one-shot. See
	 * `engineering/decisions/2026-07-15-frame-aligned-preview-render.md`.
	 */
	coalesce?: boolean;
	className?: string;
	/**
	 * Frame the slide with the shared SLIDE FRAME (docs/src/lib/slide-frame.ts): an edge and
	 * a lift that trace the slide the engine painted, so the host shows the deck's own corner.
	 * A host that frames its slide passes this and puts NO `rounded-*`, `border`, `shadow-*` or
	 * `bg-*` on `className` — the gate in test/unit/tools/slide-frame-hosts.test.js pins it.
	 */
	frame?: SlideFrameLift;
	'aria-label'?: string;
	/** Hide the whole preview subtree from assistive tech — for a thumbnail whose
	 *  wrapping control already carries the accessible name (the figure would else
	 *  duplicate it). */
	'aria-hidden'?: boolean;
	role?: React.AriaRole;
	/**
	 * Fired ONCE, after the first successful render resolves — the signal that the
	 * live preview has taken over. studio.astro's SSG instant-shell listens for
	 * this to dismiss itself, so the static first slide stays up until the live one
	 * is ready (never a blank-preview gap).
	 */
	onFirstRender?: () => void;
	/** Told, before the paint, whether the failure card is up: at mount, whenever that changes, and `false` as the preview leaves. */
	onFailed?: (failed: boolean) => void;
	/**
	 * Fired after each render that actually committed (unlike `onFirstRender`, once) — a deferred
	 * inactive-host render that bails fires nothing. Lets a parent that hosts its own parent-side
	 * layer over this preview re-sync it to the freshly rendered slide (Present re-pins the
	 * chart-detail hit-surface here). It can fire per coalesced keystroke on a live-editing host, so
	 * keep the handler cheap and idempotent. `current`: this render drew what the props ask for now. False for a render
	 * that failed or was abandoned, and for one still in flight when the props moved on.
	 */
	onRender?: (current: boolean) => void;
	/**
	 * Fires once the frame SHOWS the render: at commit when the document is already the new one (a patch, or a write
	 * that has navigated), and on the frame's `load` when a full write was still holding the old document at commit.
	 * `onRender` fires at commit in both cases, so a reader of the frame's DOM that runs on it can still see the old
	 * slide. The Studio's photo verdict re-reads an unmeasured slide on this (coach/photo-contrast-watch.ts).
	 * `painted` names the source the frame now shows, which is the source the render was ISSUED with: a render still in
	 * flight when the props moved on paints the OLD source, and a host waiting for its new slide must not read that
	 * paint as its own (the preview pool, #3507).
	 */
	onPaint?: (painted: { sample: string; extraCss: string | undefined }) => void;
	/**
	 * The step of a stepping slide (`_build`, `_focusSteps`) to show
	 * (engineering/decisions/2026-11-09-steps-as-a-behavior.md). A number is that step; `null` or
	 * absent is the slide AT REST, the way every still shows it; `{ enter }` is "the step a slide
	 * entered by next/prev starts on", resolved here once the slide's walk is known, so the frame
	 * never paints the rest state first. Painted with lib/core/step-state.mjs `applyStepAt`, the
	 * same painter the exported player inlines. A slide with no steps ignores it.
	 */
	step?: number | null | { enter: 'next' | 'prev' | 'jump' };
	/** Reports the shown slide's walk after each paint: its kind and step count, and the step now
	 *  shown (`null` at rest). `null` for a slide that does not step. Present's cursor reads it. */
	onSteps?: (report: { slide: number | null; kind: string; count: number; at: number | null } | null) => void;
	/**
	 * Reports whether the shown slide CLIPS — the live runtime's overflow ring (`section.overflow`
	 * in the frame) — each time that changes, and `false` when this host unmounts. Read from the
	 * class the runtime already toggles, never measured here. The Studio shows its clip notice and
	 * one-click fix from it (a venue is a fixed size, so a slide too full for it clips).
	 */
	onOverflow?: (clipped: boolean) => void;
	/** Sparks measured too big for their space (docs/src/lib/spark-fit.ts), re-read on the same
	 *  mutations as the clip report and fired only when the verdict changes. */
	onSparkFit?: (reports: SparkFitReport[]) => void;
	/**
	 * Show the Nacre "no slide yet" loader behind the live iframe until the first slide
	 * paints (then it fades + freezes). Opt-in — only the Studio's live preview wants it;
	 * landing/showcase hosts render a known static sample with no meaningful load gap.
	 */
	loader?: boolean;
	/**
	 * A reload keeps everything this host shows: the Studio's deck preview, whose source the Studio writes on `pagehide`
	 * (studio-filo-persist.ts). Only then does an engine that failed again after Retry offer a Reload button. Every other
	 * host (the theme editor, the layout lab) can hold unsaved work in React state alone, so there the card keeps
	 * Retry and says to save first (the checker on PR #3385).
	 */
	reloadSafe?: boolean;
	/**
	 * Make the host's work durable before an automatic swap onto a newer deploy (`recoverStaleDeploy`). The Studio flushes
	 * the deck and waits for its storage vault, since `pagehide` alone starts an async write a navigation may cut short.
	 */
	beforeReload?: () => Promise<void>;
	/**
	 * A build-time first write to show before the engine has loaded (the Studio newcomer bake,
	 * studio/newcomer-bake.ts). Written once, when it resolves, if the renderer has not written yet
	 * and the bake still matches this host's render (single-slide-render.ts `adoptBake`).
	 */
	bake?: Promise<NewcomerBake | null> | null;
	/**
	 * Mount the parent-hosted chart mark-detail reveal over this preview (hover a chart mark to
	 * reveal its authored detail). Opt-in — ONLY the Studio's primary editing preview wants it; a
	 * thumbnail / specimen host must stay static (a grid of popovers would be noise). Off by default.
	 */
	chartDetail?: boolean;
	/** A catalog sample the author did not write: the runtime silences its overflow / type-floor
	 *  watcher (see `SingleSlideOptions.specimen`, which says why a thumbnail of the author's own
	 *  slide must NOT set it). */
	specimen?: boolean;
	/**
	 * This preview is WATCHED, not read: a tile in a grid of its peers, Present's delivered slide or
	 * its next-slide tile. Nobody acts on what is inside it. Folded into the renderer's options so the
	 * frame is stamped `<html data-feybon-chromeless>`, and the runtime draws no reader chrome into it
	 * (a code block's copy buttons, lib/core/code-copy.mjs). Unlike `specimen` it keeps the overflow
	 * watcher. Set for every tile the Studio's preview pool renders and for Present's two frames.
	 */
	chromeless?: boolean;
	/** The preview an author types into: its flowcharts redraw in a worker (single-slide-render `liveLayout`). */
	liveLayout?: boolean;
	/** A newer text than `sample` that the host already holds, drawn before its props catch up (FocusedPreview). */
	lead?: PreviewLead;
};

/**
 * THE LEAD: a text the host's hub holds before the host's props do (docs/src/components/studio/FocusedPreview.tsx;
 * engineering/decisions/2026-12-22-preview-from-hub.md). The host sets `inputs` and calls `run`, and the next render
 * draws them in place of `sample`, `slideMarkdown` and `drawn`. When the host clears it, `settle` draws the props unless
 * the frame already shows them. `at` is the slide index, count and pane counts the
 * text was checked against: a render whose props have another shape draws nothing until the host clears the lead.
 */
export type PreviewLead = { inputs: { sample: string; slideMarkdown: string; drawn: boolean; at: string } | null; run?: () => void; settle?: () => void };

/**
 * THE PREVIEW TRACE: what the live preview's scheduler decided, one line per step, written only while a test has
 * set `window.__feybonPreviewTrace` to an array (draw-frame-preview.spec.ts). Otherwise it is one property read.
 * It exists for one lost edit nobody could reproduce: the deck committed, and no render reached the renderer
 * (nightly 47657741151; `git log -S previewTrace` finds the PR that lists the forcing tried). Only the Studio's live preview (`liveLayout`) writes it.
 */
function previewTrace(e: string) {
	const w = window as unknown as { __feybonPreviewTrace?: string[] };
	if (w.__feybonPreviewTrace) w.__feybonPreviewTrace.push(`${Math.round(performance.now())} ${e}`);
}

/**
 * A host's first draw is a task of its own. With the engine loaded nothing before it really waits, so it ran on at the
 * end of the commit that mounted the host: opening Present drew its screen and wrote its slide in one freeze, and tiles
 * mounted together all wrote theirs in one. Not the Studio's own preview: at startup nothing may go ahead of its slide.
 */
async function ownFirstTask(first: { current: boolean }, live: boolean | undefined): Promise<void> {
	const wait = first.current && !live;
	first.current = false;
	if (wait) await nextTask();
}

/**
 * A figure host that live-renders ONE deck through the shared renderer. Renders
 * on engine-ready (lazy bundle load) and re-renders on a global palette/mode
 * flip; defers while `active` is false and renders on the rising edge.
 */
export function DeckPreview({
	options,
	sample,
	slideIndex,
	slideCount,
	slideMarkdown,
	caretText,
	pageIndex,
	paneCounts,
	panePage,
	runIsSlides = false,
	onSplitPage,
	deckId,
	webOrigins,
	focused,
	drawn,
	paletteOverride,
	extraTheme,
	modeOverride,
	extraCss,
	active = true,
	followWhenParked = false,
	coalesce = false,
	className,
	frame,
	role,
	onFirstRender,
	onFailed,
	onRender,
	onPaint,
	step,
	onSteps,
	onOverflow,
	onSparkFit,
	loader = false,
	reloadSafe = false,
	beforeReload,
	bake = null,
	chartDetail = false,
	specimen = false,
	chromeless = false,
	liveLayout = false,
	lead,
	...aria
}: DeckPreviewProps) {
	// Nacre loader = the SKELETON. It owns the screen for the whole load and yields ONLY
	// when the live slide is verified genuinely good — i.e. the renderer has actually
	// REVEALED `iframe.live` by fading its `opacity` 0→1, which single-slide-render.ts does
	// only once the slide has painted AND is scaled to a real width. The reveal-watcher below
	// keys off that same `opacity`. So "revealed" == "good", and a broken/racing render is never exposed:
	// the skeleton simply stays until the real thing is right. The reveal-watcher effect
	// (below, once stageRef exists) flips this on the reveal signal — NOT on a "a render
	// happened" timer, which would drop the skeleton onto a not-yet-good slide.
	const [painted, setPainted] = React.useState(false);
	// #1164 — terminal FAILURE state for a NON-LOADER host. A loader host that never paints keeps
	// its skeleton spinning (honest, by the skeleton contract), unless its render has not SETTLED after 30 s
	// (`stalled` below, owner 2026-11-28); a non-loader host (landing /
	// showcase / specimen — a KNOWN static sample with no meaningful load gap) had NO failure
	// surface: a render that errors, or a pathological srcdoc whose `.feybon` never paints, left
	// the iframe parked at opacity:0 forever — an indefinitely blank box with no signal. Two honest
	// triggers set this (below): (1) the render resolves `ok:false` (an engine/theme error) —
	// deterministic; and (2) a generous ceiling elapses with the frame still unrevealed — the
	// "renders ok but never paints" case. A later successful render clears it; Retry re-renders.
	const [failed, setFailed] = React.useState(false);
	// The page of a split run the frame holds (from the renderer's status), or null for an unsplit
	// slide. While it is set, a caret move re-renders to follow the caret; while it is null, caret
	// moves cost nothing — the deps below only carry the caret text when there is a run to walk.
	const [splitPage, setSplitPage] = React.useState<{ index: number; count: number; label: string } | null>(null);
	const caretRef = React.useRef(caretText);
	caretRef.current = caretText;
	const onSplitPageRef = React.useRef(onSplitPage);
	onSplitPageRef.current = onSplitPage;
	// The slide and deck the render in flight was ISSUED for. Renders on a host never overlap, so the
	// status that comes back belongs to these, not to whatever the props say by the time it lands.
	const issuedRef = React.useRef<{ slide: number; deck: string } | null>(null);
	// The slide the frame HOLDS, set once a render lands (`issuedRef` is set when one is asked for).
	const landedSlideRef = React.useRef<number | null>(null);
	// The source the render in flight was issued with, and the source the frame holds once it lands (`onPaint`'s `painted`).
	const issuedSourceRef = React.useRef<{ sample: string; extraCss: string | undefined } | null>(null);
	const landedSourceRef = React.useRef<{ sample: string; extraCss: string | undefined } | null>(null);
	// The document a full WRITE is replacing. A write sets `srcdoc` and returns before the frame navigates, so until
	// `load` the frame still holds the old document, and painting it would report the old slide's walk as the new one's.
	const staleDocRef = React.useRef<Document | null>(null);
	// A split PANES slide takes its page from `panePage`, which the host derives from the caret, so
	// the caret text itself need not re-render it.
	const splitCaret = splitPage && !((paneCounts?.[slideIndex ?? -1] ?? 1) > 1) ? caretText : undefined;
	// The pane map by VALUE: the host rebuilds the array per keystroke, and an identity dep would
	// re-render on every one of them for nothing.
	const paneKey = paneCounts ? paneCounts.join(',') : '';
	// One dot per page of the run, keyed by page position (the run is a fixed sequence, so position IS
	// the page's identity here).
	const splitDots = React.useMemo(
		() => (splitPage ? Array.from({ length: splitPage.count }, (_, i) => ({ key: `page-${i + 1}`, on: i === splitPage.index })) : []),
		[splitPage],
	);
	// WHY it failed, when the renderer can say something an author can act on (#1551: "this
	// slide's source renders as 2 slides…"). Generic "couldn't render" is visible but not
	// actionable, and the whole complaint in #1551 was that the author had no way to know what
	// was wrong. Empty for failures with nothing useful to add (the never-paint ceiling).
	const [failedWhy, setFailedWhy] = React.useState('');
	// The failure arrived while a correct slide was ALREADY SHOWING (the newcomer bake the head seed painted before the
	// engine loaded): the card then sits as a bar along the slide's foot instead of covering it, and the slide stays in
	// the accessibility tree. Only the engine-load failure sets it; any other failure covers a frame that never painted.
	const [failedOverSlide, setFailedOverSlide] = React.useState(false);
	// The failure is the ENGINE's (its import failed), not one render's. Kept so a slide that reveals after the failure
	// (the bake, landing late) turns the full card into the bar instead of being covered by it.
	const [engineFailed, setEngineFailed] = React.useState(false);
	// A render on a LOADER host that has not settled after HUNG_RENDER_MS (owner, 2026-11-28, D4: "card + Retry at 30 s").
	// #1164 let a loader host spin for good when it never painted; a render that hangs (a request that never answers:
	// the iPad's first-render stall, followups.d/3368-p1) then left a person with a spinner and no way out. Like an engine
	// failure, a slide that reveals meanwhile (the bake) keeps the failure as the bar; only a settled render clears it.
	// engineering/decisions/2026-11-28-hung-first-render-card.md.
	const [stalled, setStalledState] = React.useState(false);
	// Read by a settling render, which runs outside React's render: an older render must not clear a stall a newer one raised.
	const stalledRef = React.useRef(false);
	const setStalled = React.useCallback((v: boolean) => {
		stalledRef.current = v;
		setStalledState(v);
	}, []);
	// The hung-render clock: each render's number, the renders still unsettled, and the one timer.
	const renderClockRef = React.useRef(0);
	const pendingRendersRef = React.useRef(new Set<number>());
	const hungTimerRef = React.useRef(0);
	// The engine failed again after the author pressed Retry. An in-page retry imports the entry under a fresh URL, but
	// the entry's own sub-files keep theirs, and whether a browser fetches a failed sub-file again depends on its build:
	// measured on PR #3385, Playwright 1.65's Chromium and Gecko did on Retry and its WebKit on a reload, while 1.56's
	// Chromium and Gecko needed a reload and its WebKit a new tab. So a failed Retry offers both ways that can recover it,
	// a reload and a new tab. Sticky until the engine loads. The button reloads only on a `reloadSafe` host, whose work
	// a reload keeps.
	const [reloadNeeded, setReloadNeeded] = React.useState(false);
	const retriedRef = React.useRef(false);
	// The inputs of the last render issued (`toDraw`), so a commit that only catches up with a lead render draws nothing.
	const issuedKeyRef = React.useRef<unknown[] | null>(null);
	// This page is the reload the card's Reload button asked for (`RELOADED_KEY`, kept in the tab's sessionStorage). Real
	// Mobile Safari keeps a failed engine sub-file failed across that reload too, and across a tab the PAGE opens
	// (`window.open`: on the iOS Simulator, iPad and iPhone, the opened tab failed without one sub-file request); a tab the
	// person opens loads it (engine-retry.mjs, PR #3385). So when the engine fails again here the card offers no button that
	// would fail the same way: it tells the person to close the tab and open the page again. Only on a `reloadSafe` host;
	// cleared once the engine loads.
	const [reloaded, setReloaded] = React.useState(() => {
		try {
			return reloadSafe && sessionStorage.getItem(RELOADED_KEY) === '1';
		} catch {
			return false;
		}
	});
	// One renderer instance for this host (holds the theme + font caches).
	// Lazy-init: `options` is rebuilt each render from page data, so construct the
	// renderer exactly once on first render and keep that instance thereafter
	// (avoids re-running createSingleSlideRenderer every render).
	// `specimen`, `chromeless` and `liveLayout` are folded in HERE rather than pushed onto every
	// caller's `options`: each is a property of THIS HOST (a grid tile vs a full-size preview), while
	// `options` is page-level config the Studio hands identically to both. Read once, like `options`
	// itself — a host does not become a tile mid-life.
	const engineRef = React.useRef<SingleSlideRenderer | null>(null);
	// The FIRST render's arguments, held so a StrictMode remount can rebuild the renderer from
	// inside an effect (see `runRenderRef`) without reading a later render's `options`.
	// `scaleImages`: this host re-renders on `feybon:preview-images-ready` (the effect below), so it
	// may show preview-sized photo copies (./lib/preview-image-scale.ts).
	const makeEngineRef = React.useRef(() => createSingleSlideRenderer({ ...options, scaleImages: true, ...(specimen ? { specimen: true } : {}), ...(chromeless ? { chromeless: true } : {}), ...(liveLayout ? { liveLayout: true } : {}) }));
	if (engineRef.current === null) engineRef.current = makeEngineRef.current();
	const stageRef = React.useRef<HTMLElement>(null);
	const activeRef = React.useRef(active);
	activeRef.current = active;
	// One parked render is owed after a slide change (`followWhenParked`); the render guard spends it.
	const parkedOwedRef = React.useRef(false);
	// One-shot first-render signal (SSG instant-shell dismissal). Held in refs so
	// firing it never enters `render`'s dependency list.
	const onFirstRenderRef = React.useRef(onFirstRender);
	onFirstRenderRef.current = onFirstRender;
	// A preview that leaves takes its card with it, so its host hears `false` then too.
	React.useLayoutEffect(() => {
		onFailed?.(failed);
		return () => { onFailed?.(false); };
	}, [failed, onFailed]);
	const firstRenderFiredRef = React.useRef(false);
	// Every-paint signal (Present re-pins its chart-detail hit-surface here). Ref-held so it never
	// enters the render closure's dependency list.
	const onRenderRef = React.useRef(onRender);
	onRenderRef.current = onRender;
	const onPaintRef = React.useRef(onPaint);
	onPaintRef.current = onPaint;
	const stepRef = React.useRef(step);
	stepRef.current = step;
	const slideIndexRef = React.useRef(slideIndex);
	slideIndexRef.current = slideIndex;
	const onStepsRef = React.useRef(onSteps);
	onStepsRef.current = onSteps;
	// The clip report (onOverflow). One MutationObserver on the frame's document, re-attached when a
	// full write swaps that document; it reads `section.overflow`, the runtime's own verdict.
	const onOverflowRef = React.useRef(onOverflow);
	onOverflowRef.current = onOverflow;
	const onSparkFitRef = React.useRef(onSparkFit);
	onSparkFitRef.current = onSparkFit;
	const sparkFitLast = React.useRef('');
	const overflowWatch = React.useRef<{ doc: Document | null; mo: MutationObserver | null; last: boolean | null; frame: HTMLIFrameElement | null }>({ doc: null, mo: null, last: null, frame: null });
	const watchOverflow = React.useCallback(() => {
		const w = overflowWatch.current;
		if (!onOverflowRef.current && !onSparkFitRef.current) return;
		const report = () => {
			let clipped = false;
			try {
				clipped = !!w.doc?.querySelector('section[data-feybon-slide].overflow');
			} catch {
				clipped = false;
			}
			if (clipped !== w.last) {
				w.last = clipped;
				onOverflowRef.current?.(clipped);
			}
			// Sparks: the measuring module loads only once a slide actually holds one, so a deck
			// without sparks never pays for it (docs/route-budget.json).
			if (onSparkFitRef.current && w.doc) {
				const doc = w.doc;
				const emit = (fit: SparkFitReport[]) => {
					const key = fit.map((f) => `${f.src}>${f.to}`).join('|');
					if (key !== sparkFitLast.current) {
						sparkFitLast.current = key;
						onSparkFitRef.current?.(fit);
					}
				};
				if (!doc.querySelector('.fey-spark')) emit([]);
				else
					import('@/lib/spark-fit')
						.then((m) => emit(m.measureSparkFit(doc)))
						.catch(() => emit([]));
			}
		};
		const fr = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live') ?? null;
		if (fr !== w.frame) {
			w.frame?.removeEventListener('load', watchOverflowRef.current);
			w.frame = fr;
			fr?.addEventListener('load', watchOverflowRef.current);
		}
		let doc: Document | null = null;
		try {
			doc = fr?.contentDocument ?? null;
		} catch {
			doc = null;
		}
		if (doc !== w.doc) {
			w.mo?.disconnect();
			w.doc = doc;
			w.mo = null;
			if (doc?.documentElement && typeof MutationObserver !== 'undefined') {
				w.mo = new MutationObserver(report);
				w.mo.observe(doc.documentElement, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
			}
		}
		report();
	}, []);
	const watchOverflowRef = React.useRef(watchOverflow);
	React.useEffect(
		() => () => {
			const w = overflowWatch.current;
			w.mo?.disconnect();
			w.frame?.removeEventListener('load', watchOverflowRef.current);
			if (w.last) onOverflowRef.current?.(false);
			// A spark verdict belongs to the frame that measured it: clear it with the frame.
			if (sparkFitLast.current) onSparkFitRef.current?.([]);
			sparkFitLast.current = '';
			overflowWatch.current = { doc: null, mo: null, last: null, frame: null };
		},
		[],
	);

	// Reveal-watcher — the skeleton hand-off. Fade the Nacre loader AND fire onFirstRender
	// (dismiss the SSG instant-shell) exactly when the live `iframe.live` starts fading in.
	// single-slide-render reveals the frame (opacity 0→1) only once its slide has painted and
	// is scaled to a real width (never a broken/unscaled/0-wide frame) — so a non-'0' opacity
	// is our single source of truth for "the live slide is genuinely good". Watching the
	// frame's own style (MutationObserver) is reliable where the srcdoc `load` event is not
	// (iOS drops it). Until this fires, the skeleton owns the screen. The slide fades in over
	// the loader (both ease out together → a clean cross-fade, no pop). Runs for ANY host with
	// a loader OR an onFirstRender callback; the loader FADE is loader-gated, so onFirstRender
	// still fires on a non-loader host (it isn't silently coupled to the loader).
	React.useEffect(() => {
		if (!loader && !onFirstRender) return;
		const host = stageRef.current;
		if (!host) return;
		const handoff = () => {
			const fr = host.querySelector<HTMLIFrameElement>('iframe.live');
			if (!fr || fr.style.opacity === '0' || !fr.style.opacity) return false;
			if (loader) setPainted(true); // fade + freeze the skeleton (loader hosts only)
			if (!firstRenderFiredRef.current) {
				firstRenderFiredRef.current = true;
				onFirstRenderRef.current?.();
			}
			return true;
		};
		if (handoff()) return;
		const mo = new MutationObserver(() => {
			if (handoff()) mo.disconnect();
		});
		mo.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
		return () => mo.disconnect();
	}, [loader, onFirstRender]);

	// THE NEWCOMER BAKE (prop `bake`). Written the moment it resolves, which is usually before the engine
	// has evaluated: the renderer builds the frame's document from the bake's parts and keeps the state a
	// full write would have left, so the first real render patches it. Read through a ref so the props it
	// is matched against are the ones current when it lands, and never a dependency that re-arms it.
	const adoptPropsRef = React.useRef({ sample, slideIndex, paletteOverride, modeOverride });
	adoptPropsRef.current = { sample, slideIndex, paletteOverride, modeOverride };
	React.useEffect(() => {
		if (!bake) return;
		let live = true;
		bake.then(
			(b) => {
				const host = stageRef.current;
				if (!live || !b || !host) return;
				const p = adoptPropsRef.current;
				engineRef.current?.adoptBake(host, b, { markdown: p.sample, slideIndex: p.slideIndex, paletteOverride: p.paletteOverride, modeOverride: p.modeOverride });
			},
			() => {},
		);
		return () => {
			live = false;
		};
	}, [bake]);

	// Anti-stuck FLOOR — reveal-VERIFYING. The reveal-watcher above is the primary handoff; this is
	// its safety net for ONE failure: the frame IS good but the MutationObserver missed the opacity
	// flip. Recovery does the SAME full handoff the watcher would — fade the skeleton AND fire the
	// once-guarded onFirstRender (dismiss the SSG instant-shell) — but ONLY if the live frame was
	// genuinely revealed (the engine set a non-'0' opacity once its slide painted + scaled). Firing
	// onFirstRender here too matters: without it a missed flip would strand the pre-hydration shell
	// until its own 8s backstop even though the slide is already up. We must NOT act on a never-painted
	// frame: that would swap "loader forever" for a BLANK, which the skeleton contract explicitly
	// rejects (prefer the honest loader over a blank/broken slide). On a real never-paint failure the
	// loader keeps spinning — honest, and the preview is in-flow/boxed so the app stays fully usable
	// around it. The normal reveal (~1–3s) fires far sooner; 14s only ever reaches a defect.
	React.useEffect(() => {
		if (!loader || painted) return;
		const t = setTimeout(() => {
			const fr = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live');
			if (!fr?.style.opacity || fr.style.opacity === '0') return; // not genuinely revealed — keep the loader
			setPainted(true);
			if (!firstRenderFiredRef.current) {
				firstRenderFiredRef.current = true;
				onFirstRenderRef.current?.();
			}
		}, 14000);
		return () => clearTimeout(t);
	}, [loader, painted]);

	// #1164 — never-paint CEILING (non-loader hosts only). Deterministic `ok:false` (below) catches
	// a render that errors; this catches the "render resolved ok but the frame's runtime silently
	// never painted `.feybon`" case. Carefully gated to avoid a false "couldn't render" on a merely
	// slow or deferred host: it runs ONLY for an ACTIVE non-loader host, uses a generous budget, and
	// is reveal-verifying — if `iframe.live` DID reveal (opacity !== '0') we never fail. `sample` is
	// an intentional re-arm trigger: a content change starts a fresh render, so the clock restarts.
	// The budget MUST sit past the kernel reveal poll's own give-up point (single-slide-render.ts:
	// `revealTicks > 300` × 100ms = ~30s) so a slow-but-fine paint the poll still reveals in the
	// 25–30s window can't trip the ceiling first — otherwise we'd flash a failure over a good slide.
	// The RECOVERY effect just below is the belt to this suspenders: even if the ceiling fires, a
	// later reveal clears it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `sample` re-arms the ceiling per render; the body reads only refs + props.
	React.useEffect(() => {
		if (loader || failed || !active) return;
		const t = setTimeout(() => {
			const fr = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live');
			if (fr?.style.opacity && fr.style.opacity !== '0') return; // revealed — genuinely fine
			setFailed(true);
		}, 32000);
		return () => clearTimeout(t);
	}, [loader, failed, active, sample]);

	// #1164 RECOVERY — clear `failed` the moment the frame reveals. The ceiling fires fire-once, but
	// the frame's reveal is IMPERATIVE (single-slide-render's `scaleFrame` flips `iframe.live` opacity
	// 0→1 and touches NO React state), driven by the kernel poll AND the persistent host ResizeObserver
	// — either can reveal a good slide AFTER the ceiling already fired (slow cold load, a late width
	// change, a 0-width host that gains width). Without this, `failed` is a one-way latch and the opaque
	// failure card permanently OCCLUDES a correctly-painted slide — strictly worse than the blank box
	// this feature replaced. So while `failed`, watch the frame's opacity (the SAME signal the loader
	// hand-off uses) and drop the failure as soon as it reveals. Runs only while failed (rare), so it
	// adds no observer on the healthy path.
	// An ENGINE failure is different on every host: a slide that reveals then is one the engine did not draw (the
	// newcomer bake), and the engine is still missing, so the failure stays and becomes the bar along that slide's foot.
	React.useEffect(() => {
		if (!failed || (loader && !engineFailed && !stalled)) return;
		const host = stageRef.current;
		if (!host) return;
		const clearOnReveal = () => {
			const fr = host.querySelector<HTMLIFrameElement>('iframe.live');
			if (fr?.style.opacity && fr.style.opacity !== '0') {
				if (engineFailed || stalled) {
					setFailedOverSlide(true);
					return true;
				}
				setFailed(false);
				setFailedOverSlide(false);
				setFailedWhy('');
				return true;
			}
			return false;
		};
		if (clearOnReveal()) return;
		const mo = new MutationObserver(() => {
			if (clearOnReveal()) mo.disconnect();
		});
		mo.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
		return () => mo.disconnect();
	}, [loader, failed, engineFailed, stalled]);

	// #1164 a11y — while the failure card owns the surface, hide the PARKED opacity:0 `iframe.live`
	// from the accessibility tree. Opacity doesn't remove an element from that tree, so without this a
	// screen reader could still reach the hidden "Live-rendered Feybon slide" frame behind the card;
	// aria-hidden makes the message + Retry the only accessible surface. Cleared when the failure does.
	React.useEffect(() => {
		const fr = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live');
		if (!fr) return;
		if (failed && !failedOverSlide) fr.setAttribute('aria-hidden', 'true');
		else fr.removeAttribute('aria-hidden');
		// `loader` is no longer a dependency: the failure card is raised on loader and
		// non-loader hosts alike now (#1551), so this effect reads only `failed`.
	}, [failed, failedOverSlide]);

	// The allowed web origins by VALUE: a host that builds a fresh array each render must not
	// re-render the frame for the same list.
	// The prop wins; else the options a deck-scoped host (an overview grid, a picker) was handed.
	const allowWeb = webOrigins ?? options.webOrigins;
	const webOriginsKey = (allowWeb ?? []).join(' ');
	// Re-render when the theme's NAME or its CSS CONTENT changes. The live-derived
	// specimen has a content-hash name (so name alone would suffice), but a SAVED
	// library theme keeps a stable slug name while its CSS can change (re-save after
	// an edit) — so we must also depend on the css. Deps compare strings by value,
	// and `extraTheme.css` is a stable reference for a given theme, so identical
	// content never thrashes; only a real css change re-renders.
	// What a render would draw now. A lead text (`PreviewLead`) wins over these props, which trail it. Props of another
	// shape trail it too, and pairing its text with their slide index would draw the wrong slide: `held`, draw nothing
	// until the host clears the lead. `key` is every input, for the change trigger below to tell a commit that only
	// caught up with what the frame already shows.
	// biome-ignore lint/correctness/useExhaustiveDependencies: as `render` below: extraTheme by (name, css); `splitCaret` and the caret through `caretRef`.
	const toDraw = React.useCallback(() => {
		const L = lead?.inputs;
		const [src, md, dr] = L ? [L.sample, L.slideMarkdown, L.drawn] : [sample, slideMarkdown, drawn];
		const key = [src, md, dr, paletteOverride, extraTheme?.name, extraTheme?.css, modeOverride, extraCss, slideIndex, slideCount, deckId, focused, caretRef.current, pageIndex, paneKey, panePage, webOriginsKey];
		return { src, md, dr, key, held: !!L && L.at !== `${slideIndex}|${slideCount}|${paneKey}` };
	}, [sample, slideIndex, slideCount, slideMarkdown, splitCaret, pageIndex, paneKey, panePage, deckId, webOriginsKey, focused, drawn, paletteOverride, extraTheme?.name, extraTheme?.css, modeOverride, extraCss, lead]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: extraTheme is read whole; its identity is captured by (name, css) — depending on the wrapper object would thrash. paneCounts is captured by `paneKey`, its value, for the same reason.
	const render = React.useCallback(() => {
		const host = stageRef.current;
		if (liveLayout) previewTrace(`render host=${!!host} active=${activeRef.current} owed=${parkedOwedRef.current} sample=${sample.length}`);
		if (!host || (!activeRef.current && !parkedOwedRef.current)) return;
		const { src, md, dr, key, held } = toDraw();
		if (held) return;
		issuedKeyRef.current = key;
		parkedOwedRef.current = false;
		// The deck-context opts travel as one object, passed only when `slideIndex` is set, so an
		// omitting host hands the renderer no opts at all — byte-identical to the pre-deck-context call.
		const done = engineRef.current?.renderInto(host, src, dr, paletteOverride, extraTheme, modeOverride, extraCss, slideIndex === undefined ? (allowWeb?.length ? { webOrigins: allowWeb } : undefined) : { slideIndex, slideCount, slideMarkdown: md, deckId, focused, caretText: caretRef.current, pageIndex, ...(paneCounts ? { paneCounts, panePage } : {}), webOrigins: allowWeb });
		issuedRef.current = slideIndex === undefined ? null : { slide: slideIndex, deck: deckId ?? '' };
		issuedSourceRef.current = { sample: src, extraCss };
		// The skeleton hand-off (fade the loader + dismiss the SSG instant-shell) is NOT
		// driven from here on "a render happened" — it's driven by the reveal-watcher effect
		// when the live frame is actually made visible (== genuinely good). Keying it on the
		// render/load event was the bug: iOS fires the srcdoc load unreliably, and even when
		// it fired it fired before the frame was revealed/scaled, dropping the skeleton onto a
		// still-blank or broken slide.
		// Return the render promise so the frame scheduler can await it for
		// backpressure — never overlap two renders on the same host.
		return done;
		// `splitCaret` is read through `caretRef`; it is listed so a caret move re-renders ONLY while
		// the shown slide is split.
	}, [toDraw, sample, slideIndex, slideCount, slideMarkdown, splitCaret, pageIndex, paneKey, panePage, deckId, webOriginsKey, focused, drawn, paletteOverride, extraTheme?.name, extraTheme?.css, modeOverride, extraCss, lead]);

	// Always hold the LATEST render closure in a ref, so the frame scheduler and the
	// active rising-edge effect can reach the current render WITHOUT listing it as a
	// dependency — otherwise those effects re-fire on every content change and render
	// eagerly, silently defeating the frame-aligned coalescing below.
	const renderRef = React.useRef(render);
	renderRef.current = render;
	// Latest deck source, held in a ref so the live hosts read the CURRENT front matter on every sync
	// (a live edit re-resolves it) without listing `sample` as a dep.
	const sampleRef = React.useRef(sample);
	sampleRef.current = sample;

	// ── The plugins' live hosts ─────────────────────────────────────────────────
	// Bring a slide to life on THIS preview surface (Studio Present, and every other DeckPreview host):
	// each plugin's live host, run from this page over the frame (lib/frame-hosts.ts). A host loads its
	// heavy half lazily, and only when the rendered slide needs it. Shared with the home page's baked slides.
	const motionRef = React.useRef<FrameHosts | null>(null);
	if (motionRef.current === null) motionRef.current = createFrameHosts(() => stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live') ?? null, () => sampleRef.current);
	const frameBoundRef = React.useRef(false);
	// The parent-hosted chart mark-detail reveal (opt-in via `chartDetail`). Driven by rebind() after
	// each paint, like the live hosts — the shared ChartDetailLayer (rendered below) lazily binds once
	// `iframe.live` exists.
	const chartDetailRef = React.useRef<ChartDetailHandle | null>(null);
	const syncLive = React.useCallback(() => motionRef.current?.sync(), []);
	// Bind ONE persistent `load` listener to the live iframe: a srcdoc rewrite re-fires
	// `load` after the new slide has parsed — the reliable "its DOM is ready" signal, since
	// rebinding at render-resolve (srcdoc merely SET) can race the parse. Guarded to bind
	// once per host; if the frame is already parsed when we bind, sync straight away.
	// Paint the asked step on every stepping slide in the frame, and report the walk. Idempotent, so it
	// runs after each render, on the frame's `load` (a srcdoc rewrite), and when `step` changes.
	const paintStep = React.useCallback(() => {
		const doc = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live')?.contentDocument;
		if (!doc || doc === staleDocRef.current) return;
		// Only the slide the host asked for: a step move made while the next slide's render is still in
		// flight would otherwise paint (and report the walk of) the slide being left.
		const shown = landedSlideRef.current;
		if (slideIndexRef.current !== undefined && shown !== slideIndexRef.current) return;
		const secs = [...doc.querySelectorAll<HTMLElement>('section[data-step-kind]')];
		const info = secs.length ? stepsOfSection(secs[0]) : null;
		const asked = stepRef.current;
		const at = !info || asked == null ? null : typeof asked === 'number' ? Math.max(0, Math.min(info.count, asked)) : stepEnter(info.kind, info.count, asked.enter);
		for (const sec of secs) applyStepAt(sec, at);
		onStepsRef.current?.(info ? { slide: shown, kind: info.kind, count: info.count, at } : null);
	}, []);
	// The frame shows a render: the `onPaint` signal. Skipped while a write's old document is still in the frame; that
	// render's `load` (bound in bindFrame) fires it once the new document is in.
	// Also skipped while the engine says a full write's document is still loading (`__feybonPendingLoad`): the frame can hold
	// an EARLIER write's document by then, which document identity alone cannot tell apart (checker on #3507). Nothing is
	// reported before a render has landed, since there is no source to name.
	const firePaint = React.useCallback(() => {
		const host = stageRef.current as (HTMLElement & { __feybonPendingLoad?: boolean }) | null;
		const doc = host?.querySelector<HTMLIFrameElement>('iframe.live')?.contentDocument;
		if (!doc || doc === staleDocRef.current || host?.__feybonPendingLoad || !landedSourceRef.current) return;
		onPaintRef.current?.(landedSourceRef.current);
	}, []);
	// The `load` listener reports a tick later, so the engine's own onload has cleared `__feybonPendingLoad` first.
	const firePaintAfterLoad = React.useCallback(() => {
		window.setTimeout(firePaint, 0);
	}, [firePaint]);
	const bindFrame = React.useCallback(() => {
		const fr = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live');
		if (!fr || frameBoundRef.current) return;
		frameBoundRef.current = true;
		fr.addEventListener('load', paintStep);
		fr.addEventListener('load', syncLive);
		fr.addEventListener('load', firePaintAfterLoad);
		// The runtime draws some figures AFTER the render the hosts sync on: let each live host say when
		// to sync again. Bound to the <iframe> ELEMENT, like `load`, because it survives a srcdoc rewrite.
		motionRef.current?.watch(fr, syncLive);
		if (fr.contentDocument?.readyState === 'complete') syncLive();
	}, [syncLive, paintStep, firePaintAfterLoad]);
	// A step move repaints the frame in place: no render, the slide is already there.
	const stepKey = step == null ? 'rest' : typeof step === 'number' ? String(step) : `enter:${step.enter}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `stepKey` is the trigger; `paintStep` reads the step through its ref.
	React.useEffect(() => {
		paintStep();
	}, [stepKey, paintStep]);

	// FRAME-ALIGNED RENDER LOOP — driven by the SHARED scheduler (@/lib/frame-scheduler),
	// the same kernel the Playground filmstrip uses. A change schedules ONE render on the
	// next frame; a burst collapses to a single render of the LATEST state; a cheap patch
	// fires next-frame-instant while a heavy render (a full write, or one over the
	// scheduler's wall-clock backstop) coalesces so a slider drag / theme audition on a
	// full-write host (Finish, Foundry, Layout) can't strobe. First paint / eager hosts
	// flush immediately. See `engineering/decisions/2026-07-15-frame-aligned-preview-render.md`.
	const paintedRef = React.useRef(false);
	const firstDrawRef = React.useRef(true);
	// Edits collapsed into the NEXT committed paint — stamped on the host at render time so
	// the perf overlay's COALESCE chip reports what one paint absorbed.
	const coalesceRef = React.useRef(0);

	// The render the scheduler drives: stamp the coalesce count, prefetch the theme in
	// PARALLEL with the engine-bundle load, render the LATEST state (via renderRef), and
	// report whether it was a full WRITE (the scheduler adds its own wall-clock heavy
	// backstop on top). Held in a ref, reassigned each render, so the scheduler always
	// reaches the current palette/mode. whenReady() may reject (bundle load) — the
	// scheduler's own `.catch` swallows it, so no unhandled rejection.
	const runRenderRef = React.useRef<() => Promise<{ heavy: boolean } | undefined>>(async () => undefined);
	// Moves on at every unmount. The scheduler's dispose() lets a StrictMode remount of this same instance render at
	// once, and that render rebuilds the renderer; a render from before the unmount, resuming after its await, would
	// then draw through the NEW renderer too (measured on the dev server: a full write, then the remount's patch). It
	// stops instead: only the mount that started a render may finish it.
	const mountEpochRef = React.useRef(0);
	// A module that never arrived, on a host a reload keeps whole: if this tab outlived a deploy, swap onto the live
	// page now rather than leave the author a Reload button (chunk-load.ts `recoverStaleDeploy`). The card shows
	// meanwhile, and stays when the tab is current, since then the failure is the network's.
	const recoverIfStale = () => {
		if (!reloadSafe) return;
		const dir = engineDirOf(options.engineUrl);
		void recoverStaleDeploy(dir ? [dir] : [], beforeReload);
	};
	// The engine did not load: say why on the card and offer Retry (the #1551 rule; see renderOnce).
	const engineLoadFailed = (err: unknown) => {
		setSplitPage(null);
		if (issuedRef.current) onSplitPageRef.current?.({ ...issuedRef.current, canSplit: false, page: null });
		// The card says WHAT failed in words an author can act on; the browser's own message (a module URL, often
		// wider than a phone, which clipped it on both sides) goes to the console for whoever debugs it.
		console.warn('[preview] the slide engine did not load:', err);
		if (isChunkLoadError(err)) recoverIfStale();
		// A slide already on screen (the bake) is correct for this source, so keep it visible: the bar says the
		// preview cannot follow edits until the engine loads. Measured on Chromium and WebKit: the bake was adopted
		// and revealed when the import failed, and the full card hid a good slide (PR #3385).
		const shown = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live');
		setFailedOverSlide(!!(shown?.style.opacity && shown.style.opacity !== '0'));
		// A render an edit scheduled also lands here while the engine is down; only a failure after the author's
		// own Retry turns the card to Reload, and it stays Reload until the engine loads.
		const afterRetry = retriedRef.current;
		retriedRef.current = false;
		setEngineFailed(true);
		setStalled(false);
		setReloadNeeded((was) => was || afterRetry || reloaded);
		setFailed(true);
		setFailedWhy('the slide engine did not load; check the connection, then Retry');
	};
	// True when a render begun at `epoch` outlived its mount (mountEpochRef): it must draw and report nothing.
	const outlived = (epoch: number, clock: number) => {
		if (epoch === mountEpochRef.current) return false;
		if (liveLayout) previewTrace(`renderOnce ${clock} stale: the host unmounted`);
		return true;
	};
	const renderOnce = async (clock: number) => {
		if (liveLayout) previewTrace(`renderOnce ${clock}`);
		const epoch = mountEpochRef.current;
		const host = stageRef.current as (HTMLElement & { __feybonCoalesce?: number }) | null;
		if (host) host.__feybonCoalesce = coalesceRef.current || 1;
		coalesceRef.current = 0;
		// StrictMode (the dev server) runs the unmount cleanup, which disposes and NULLS the
		// renderer, then re-runs the effects on the same refs — with no render body in between to
		// rebuild it. The first mount's render is usually still in flight at that point, so it
		// resumes against the null renderer and draws nothing; the scheduler's catch-up pass then
		// lands here. Without this rebuild that pass draws nothing too, and a host whose props
		// never change afterwards (a pooled preview tile) stays blank for its whole life. Only
		// while mounted: after a real unmount `stageRef` is null.
		if (host && engineRef.current === null) engineRef.current = makeEngineRef.current();
		// Skip the prefetch entirely when this host renders against a RAW in-memory theme:
		// `extraTheme.name` is not a file under `themeBase`, so the warm-up fetch is a
		// guaranteed 404. It is swallowed (prefetchTheme catches) and the render is
		// unaffected — but every such host logged a console error per render, and the
		// docs Craft track puts nineteen of them across one reading path.
		if (!extraTheme) engineRef.current?.prefetchTheme?.(paletteOverride, modeOverride, focused);
		// NOTE (intentional, do NOT "fix" by hoisting whenReady out of the timed span):
		// the scheduler's wall-clock heavy backstop times this whole thunk, so `whenReady()`
		// is inside the measured span here — unlike the old inline loop, which timed only
		// renderInto. It's provably inert: whenReady() resolves in ~0 once the engine bundle
		// is loaded (steady-state typing), and the only renders where it's slow are pre-load
		// full WRITES, already heavy via writePath. So it can't push a real ~2ms patch past
		// the 50ms line.
		// AN ENGINE THAT DID NOT LOAD IS A FAILURE, ON EVERY HOST (the #1551 rule below). whenReady() rejects when
		// the engine's import fails, and that used to throw out of this thunk into the scheduler's `.catch`, which
		// swallows it: no failure card, so a loader host (the Studio's preview) spun for good with nothing to say
		// (flake desk, PR #3368's first-render notes). Say why and offer Retry: `load-engine` drops a rejected
		// import from its cache, so Retry imports again.
		try {
			await engineRef.current?.whenReady();
		} catch (err) {
			if (!outlived(epoch, clock)) engineLoadFailed(err);
			return undefined;
		}
		await ownFirstTask(firstDrawRef, liveLayout);
		if (outlived(epoch, clock)) return undefined;
		const docBefore = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live')?.contentDocument ?? null;
		const drawing = renderRef.current();
		const asked = issuedKeyRef.current;
		const status = await drawing;
		if (liveLayout) previewTrace(`renderOnce ${clock} status=${status ? `${status.ok}/${status.writePath}/${status.error}` : 'undefined'}`);
		// #1164 — surface a definitive render FAILURE on a non-loader host (a loader host owns its
		// own spinning affordance, unchanged here). `ok:false` is the engine/theme error signal; the
		// transient `'renderer disposed'` sentinel (a host detached mid-render — a mobile pane swap,
		// an unmount) is NOT a failure, so it's excluded (the reconnected host re-renders). A
		// successful render clears any prior failure. Guard on a PRESENT status: `render` returns
		// `undefined` when it bails on an inactive host, and an undefined status must NOT touch the
		// failure flag (else a deferred host would drop a real failure card without ever re-rendering).
		// A DETERMINISTIC failure counts on EVERY host, loader or not (#1551). The never-paint
		// CEILING below stays non-loader-only — there, a spinning skeleton is honest, because the
		// render may still land. Here it is not: `ok:false` means the render RESOLVED and cannot
		// produce a slide, so a skeleton that spins forever tells the author nothing, which is the
		// same silence #1551 was filed about. Present is a loader host, so without this the guard
		// that refuses to stack two sections into a one-section frame would trade a silently
		// missing slide for a permanently spinning one.
		if (status) {
			const isFailure = status.ok === false && status.error !== 'renderer disposed';
			if (status.ok) {
				setSplitPage(status.page ?? null);
				const issued = issuedRef.current;
				if (issued) onSplitPageRef.current?.({ ...issued, canSplit: status.canSplit === true, page: status.page ? { index: status.page.index, count: status.page.count } : null });
			} else if (isFailure) {
				// A failed render shows no run, so there are no pages to step: say so, or the host keeps
				// stepping a run that is no longer on screen and the verbs never leave the slide.
				setSplitPage(null);
				if (issuedRef.current) onSplitPageRef.current?.({ ...issuedRef.current, canSplit: false, page: null });
				// A render that failed must not hide the next render of the same inputs.
				issuedKeyRef.current = null;
			}
			// An older render settling under a stall a NEWER render raised says nothing about the newer one, which is
			// still unsettled: the card stays (the checker on #3617).
			const staleUnderStall = stalledRef.current && clock !== renderClockRef.current;
			if (!staleUnderStall) {
				setFailed(isFailure);
				setFailedOverSlide(false);
				setStalled(false);
				setFailedWhy(isFailure ? failureReason(String(status.error ?? '')) : '');
			}
			if (isFailure && status.chunkLoad) recoverIfStale();
			// A render ran, so the engine is loaded.
			retriedRef.current = false;
			setEngineFailed(false);
			setReloadNeeded(false);
			if (reloaded) {
				setReloaded(false);
				try {
					sessionStorage.removeItem(RELOADED_KEY);
				} catch {
					/* storage unavailable: nothing was kept */
				}
			}
		}
		// (Re)hydrate any live scene on the freshly rendered slide. `bindFrame` self-guards to
		// attach the load listener once; `syncLive` covers the in-place patch path (no `load`).
		bindFrame();
		syncLive();
		if (status) {
			landedSlideRef.current = issuedRef.current ? issuedRef.current.slide : null;
			// A render the engine abandoned (disposed, detached, stood down) drew nothing: the frame still holds what it held.
			if (status.error !== 'renderer disposed') landedSourceRef.current = issuedSourceRef.current;
			// A full write whose frame still holds the document from BEFORE this render has not navigated yet: it paints
			// on the frame's `load` instead (bound in bindFrame). A write that already swapped the document paints now.
			const docNow = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live')?.contentDocument ?? null;
			staleDocRef.current = status.writePath === 'write' && docNow && docNow === docBefore ? docNow : null;
			paintStep();
		}
		// Re-pin the chart-detail layer over THIS render's chart. A no-op unless the `chartDetail` opt-in
		// mounted it; it lazily binds on the first call once the frame exists. Pinned mode (not hoverAny):
		// the Studio preview box is pointer-events:none (a swipe surface), so hover can't reach the iframe
		// — the pinned hit-surface (pointer-events:auto) over the chart receives it. The frame holds one
		// slide, so onSlide(0). A keystroke mints a new section node, so this re-pins each render. Gated on
		// a real `status` (same as onRender below): a deferred inactive-host bail returns undefined and must
		// NOT mount/re-pin the layer over a slide that didn't paint.
		if (status) chartDetailRef.current?.onSlide(0);
		// Committed-render signal for a parent hosting its own layer over this preview (Present re-pins
		// here). Gated on a real `status` so a deferred inactive-host bail (status undefined) doesn't
		// fire it — matches the prop contract and can't drive a phantom re-pin on a host that didn't paint.
		if (status) onRenderRef.current?.(isCurrent(asked, status.ok));
		if (status && status.error !== 'renderer disposed') firePaint();
		if (status) watchOverflow();
		return { heavy: status?.writePath === 'write' };
	};
	// The hung-render clock (`stalled` above), on a loader host. It times the OLDEST render still unsettled since the frame was
	// last current: one timer, armed when the first render goes unsettled, never re-armed by the renders an edit starts after
	// it (a person typing into a stalled preview must still see the card), and stopped when the NEWEST render settles, which
	// leaves the frame current whatever older renders still hang.
	runRenderRef.current = async () => {
		const clock = ++renderClockRef.current;
		if (loader) {
			pendingRendersRef.current.add(clock);
			if (!hungTimerRef.current)
				hungTimerRef.current = window.setTimeout(() => {
					hungTimerRef.current = 0;
					if (!pendingRendersRef.current.size) return;
					const shown = stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live');
					setFailedOverSlide(!!(shown?.style.opacity && shown.style.opacity !== '0'));
					setStalled(true);
					setFailedWhy('the slide did not finish loading; check the connection, then Retry');
					setFailed(true);
				}, HUNG_RENDER_MS);
		}
		try {
			return await renderOnce(clock);
		} finally {
			if (loader) {
				pendingRendersRef.current.delete(clock);
				if (clock === renderClockRef.current) {
					pendingRendersRef.current.clear();
					window.clearTimeout(hungTimerRef.current);
					hungTimerRef.current = 0;
				}
			}
		}
	};

	// One scheduler instance per host (created once; drives runRenderRef via a stable thunk
	// so it always calls the latest closure). The heavy/coalesce/watchdog DEFAULTS (50 /
	// 120 / 4000ms) match the values this component used inline before the shared-kernel
	// convergence.
	const schedulerRef = React.useRef<ReturnType<typeof createFrameScheduler> | null>(null);
	if (!schedulerRef.current) {
		schedulerRef.current = createFrameScheduler({ render: () => runRenderRef.current(), trace: liveLayout ? (e) => previewTrace(`sched ${e}`) : undefined });
	}
	// Draw what is new, or say the frame already shows it (its paint re-arms the shell's saved slide).
	const toDrawRef = React.useRef(toDraw);
	toDrawRef.current = toDraw;
	const isCurrent = React.useCallback((asked: unknown[] | null, ok: boolean = true) => ok && !!asked && toDrawRef.current().key.every((v, i) => v === asked[i]), []);
	const settle = React.useCallback(() => {
		if (isCurrent(issuedKeyRef.current)) firePaint();
		else schedulerRef.current?.schedule();
	}, [firePaint, isCurrent]);
	// A lead text renders on the host's own frame (the hub's frame lane), not one frame later.
	React.useEffect(() => {
		if (lead) Object.assign(lead, { run: () => schedulerRef.current?.schedule(true), settle });
	}, [lead, settle]);

	// On every change the render closure's identity changes. The FIRST paint (and
	// any static `coalesce=false` host) paints immediately; an interactive host
	// marks dirty and schedules the next frame. `render` is the change-TRIGGER: it
	// isn't called in the body (the scheduler reaches it via renderRef), but its
	// identity flips whenever any render input changes, which is exactly when we
	// want to re-run — so it stays in the deps despite not being referenced.
	// A parked host that follows the slide: owe one render when the slide or deck changes. Declared BEFORE the
	// change-trigger effect below, so the debt is on the books when that effect schedules the frame.
	// A heading part (`panePage` on a heading-split slide) is a slide of its own, so crossing parts owes a render too: the
	// phone's parked frame stayed on the second part after the caret went back to the first, and the photo check, which
	// reads the frame, measured the wrong slide (PR #3239).
	const parkedSlideRef = React.useRef(`${deckId ?? ''}|${slideIndex ?? ''}|${panePage ?? ''}`);
	React.useEffect(() => {
		const at = `${deckId ?? ''}|${slideIndex ?? ''}|${panePage ?? ''}`;
		if (at === parkedSlideRef.current) return;
		parkedSlideRef.current = at;
		if (followWhenParked && !activeRef.current) parkedOwedRef.current = true;
	}, [deckId, slideIndex, panePage, followWhenParked]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `render` is the intentional change-trigger; the body reads only refs + `coalesce`.
	React.useEffect(() => {
		if (liveLayout) previewTrace(`change painted=${paintedRef.current} coalesce=${coalesce} sample=${sample.length}`);
		coalesceRef.current += 1;
		if (!paintedRef.current || !coalesce) {
			paintedRef.current = true;
			// First paint (SSG-shell dismissal depends on it) / eager static host: render
			// NOW via flush() — still backpressured — dropping any queued frame first so a
			// `coalesce` true→false flip can't fire both.
			schedulerRef.current?.cancel();
			schedulerRef.current?.flush();
			return;
		}
		// A commit that only caught up with what a lead render already drew (FocusedPreview THE LEAD), or a trailing one
		// that would draw the lead's text again: nothing new to draw. Its paint is the frame's (the shell's saved slide
		// re-arms on it). Only this change trigger skips; every other trigger (Retry, images ready, a palette flip, the
		// `active` edge) renders.
		settle();
	}, [render, coalesce]);

	// Dispose the scheduler (its frame, timers and an in-flight render's watchdog) AND the renderer on unmount (mount-once).
	// dispose() disconnects the host ResizeObserver + theme observer and drops the
	// scaleTargets entry — without it every remount (HeroPreview tab flip, Slide
	// Overview, Studio overlays) would leak this host's parsed ~560KB theme iframe.
	// The per-change effect above deliberately does NOT cancel — a mid-burst change
	// keeps the single scheduled frame rather than thrashing cancel/reschedule.
	React.useEffect(
		() => () => {
			mountEpochRef.current += 1;
			schedulerRef.current?.dispose();
			// #1186: an uncaught throw here (a React effect CLEANUP, part of the commit phase) is
			// what let a bad live-host teardown reach all the way to React's root and blank the whole
			// island — the docs-site had no error boundary anywhere to catch it. An ancestor
			// ErrorBoundary now contains that, but this host doesn't own whether its caller wraps
			// it in one, and an uncaught throw here would also skip the REST of this cleanup
			// (engineRef's dispose below never runs). Guard both independently so one fault can't
			// take out the other's teardown or rely on an ancestor that may not be present.
			try {
				motionRef.current?.dispose();
			} catch (err) {
				console.error('[DeckPreview] live host teardown failed', err);
			}
			try {
				engineRef.current?.dispose();
			} catch (err) {
				console.error('[DeckPreview] renderer teardown failed', err);
			}
			// Drop every MOUNT-SCOPED ref this teardown just invalidated, so a REMOUNT of the
			// same instance builds fresh state instead of reusing torn-down state. React only
			// reuses an instance's refs across mount→unmount→remount under StrictMode's
			// double-invoke (a real remount gets fresh refs), so in production this is inert —
			// and StrictMode is exactly where the bug showed. `engineRef` is created once in the
			// render body (`if (engineRef.current === null)`), so without this the second mount
			// reuses the DISPOSED renderer: it never renders, the Nacre loader spins forever, and
			// Present is stuck on its skeleton on the whole dev server. The motion host is the same
			// shape one level down: `dispose()` drops it, so `syncLive` never rebinds a destroyed scene host.
			// `paintedRef` / `firstRenderFiredRef` are first-paint guards: a fresh
			// mount's first paint must flush immediately and must be allowed to dismiss the SSG
			// shell again.
			//
			// `frameBoundRef` is DELIBERATELY NOT RESET, and an earlier cut of this reset it on
			// the theory that the listener was bound to an iframe the remount no longer has.
			// That is backwards. `dispose()` explicitly leaves the iframe in the DOM (the caller
			// owns the host node), and `renderInto` REUSES an existing `iframe.live` rather than
			// creating one — so under StrictMode the remount gets the SAME frame, with the same
			// `load` listener still attached, and nothing here ever removes one. Resetting the
			// flag made `bindFrame` add a SECOND listener to that frame, so every later srcdoc
			// rewrite ran `syncLive` twice and the count grew by one per cycle.
			engineRef.current = null;
			// A render still hung at unmount raises no card on a host that is gone.
			window.clearTimeout(hungTimerRef.current);
			hungTimerRef.current = 0;
			pendingRendersRef.current.clear();
			paintedRef.current = false;
			firstDrawRef.current = true;
			firstRenderFiredRef.current = false;
		},
		[],
	);

	// Re-render on palette / mode change (the shared topbar writes <html> attrs).
	// Routed through the SAME frame scheduler as edits (not a direct render) so it
	// honors the in-flight guard — a palette flip mid-render coalesces onto the next
	// frame instead of overlapping a second renderInto on the host (which would race
	// the resident document's pending-load / frame-sig state). Set up once.
	React.useEffect(() => {
		const obs = new MutationObserver(() => schedulerRef.current?.schedule());
		obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette', 'data-mode'] });
		return () => obs.disconnect();
	}, []);

	// The HOST's plugin defaults changed with no edit (`FeybonPlayground.setPluginDefaults`): the same
	// source now renders differently, and every render-cache key already moves with the defaults, so a
	// scheduled render is a real one. Without this the Studio kept a drawn diagram after its plugin went
	// off (#2759). The event's NAME, not an import of `@/lib/plugin-admission`, which statically imports
	// the lint bundle and would make it eager here (PlaygroundApp.tsx does the same).
	React.useEffect(() => {
		const rerender = () => schedulerRef.current?.schedule();
		window.addEventListener('feybon:plugin-defaults', rerender);
		return () => window.removeEventListener('feybon:plugin-defaults', rerender);
	}, []);

	// A preview-sized copy of a photo this host is showing the Underpainting for has landed
	// (lib/preview-image-scale.ts): re-render, through the scheduler like every other trigger.
	React.useEffect(() => {
		const host = stageRef.current;
		if (!host) return;
		const onReady = () => schedulerRef.current?.schedule();
		host.addEventListener('feybon:preview-images-ready', onReady);
		return () => host.removeEventListener('feybon:preview-images-ready', onReady);
	}, []);

	// The pause after an edit measured a `fit: pack` slide (single-slide-render.ts, §17 of
	// 2026-10-28-fit-everywhere-model.md): re-render, and the cached plan settles its pages.
	React.useEffect(() => {
		const host = stageRef.current;
		if (!host) return;
		const onSettled = () => schedulerRef.current?.schedule();
		host.addEventListener('feybon:measured-split-ready', onSettled);
		return () => host.removeEventListener('feybon:measured-split-ready', onSettled);
	}, []);

	// Render ONLY on the rising edge of `active` (e.g. switching back to a tab).
	// Also routed through the frame scheduler (was a bare requestAnimationFrame →
	// direct render), so a re-show mid-render can't overlap the in-flight one either.
	// On the FALLING edge, tear down any live scene so a hidden host (a HeroPreview
	// flipped to its Source tab) doesn't keep a parent-hosted rAF loop running unseen;
	// the rising-edge render re-hydrates it (a scene restarts on re-show, which is the
	// present-mode contract anyway). This bounds the eager-mount cost as scene hydration
	// now spans every DeckPreview host, not just the always-on Playground.
	const wasActiveRef = React.useRef(active);
	React.useEffect(() => {
		if (liveLayout) previewTrace(`active ${wasActiveRef.current}→${active}`);
		const rising = active && !wasActiveRef.current;
		const falling = !active && wasActiveRef.current;
		wasActiveRef.current = active;
		if (rising) schedulerRef.current?.schedule();
		else if (falling) motionRef.current?.pause();
	}, [active, liveLayout]);

	// #1164 — Retry after a failure: clear the failed flag and schedule a fresh render of the
	// current sample (still backpressured through the scheduler). A persistent engine error will
	// simply fail again; the point is to give the user agency instead of a dead blank box.
	const retry = React.useCallback(() => {
		retriedRef.current = true;
		issuedKeyRef.current = null;
		setFailed(false);
		setFailedOverSlide(false);
		setStalled(false);
		setFailedWhy('');
		schedulerRef.current?.schedule();
	}, [setStalled]);
	// The engine failed again after Retry: a reload clears a sub-file the browser cached as failed in Chromium and Gecko
	// (`reloadNeeded`). It marks the tab first, so the reloaded page knows a reload was already tried (`reloaded`).
	const reload = React.useCallback(() => {
		try {
			sessionStorage.setItem(RELOADED_KEY, '1');
		} catch {
			/* storage unavailable: the reloaded page offers Reload again */
		}
		window.location.reload();
	}, []);

	// `m-0` neutralizes the `<figure>` UA default margin (`0 40px`) — Tailwind
	// preflight doesn't reach inside the studio island, and that 40px inline margin
	// shoves a `w-full` preview off its track and overflows narrow viewports.
	// `relative` so the Nacre loader (absolute inset:0) and the imperatively-appended
	// `iframe.live` both anchor to the figure. The loader is the ONLY React child; the
	// engine appends the iframe AFTER it, so the iframe paints on top and — once opaque —
	// covers the loader, which `is-done` then fades + freezes. A stable single child means
	// React never adds/removes around the foreign iframe node.
	// `relative` when the loader is on OR a failure card is showing (#1164) — so the absolute
	// overlay anchors to the figure. A non-loader host with no failure stays static (byte-for-byte
	// unchanged anchoring).
	return (
		<>
		{/* `data-palette-wanted`: the palette the next render uses when the host forces one (a deck theme, a live session's
		    look). Compose reads it to tell a frame drawn under the current theme from one a hidden preview kept. */}
		<figure ref={stageRef} className={cn((loader || failed || chartDetail || splitPage) && 'relative', 'm-0', className)} style={frame ? slideFrameStyle(frame) : undefined} data-slide-frame={frame ? '' : undefined} data-palette-wanted={paletteOverride} role={role} {...aria}>
			{loader && !failed && (
				<span className={cn('nacre-loader', painted && 'is-done')} aria-hidden="true">
					<span className="nacre-loader__core" />
					<span className="nacre-loader__layer nacre-loader__layer--0">
						<i className="nacre-loader__blob" />
						<i className="nacre-loader__blob" />
						<i className="nacre-loader__blob" />
					</span>
					<span className="nacre-loader__layer nacre-loader__layer--1">
						<i className="nacre-loader__blob" />
						<i className="nacre-loader__blob" />
						<i className="nacre-loader__blob" />
					</span>
					<span className="nacre-loader__layer nacre-loader__layer--2">
						<i className="nacre-loader__blob" />
						<i className="nacre-loader__blob" />
						<i className="nacre-loader__blob" />
					</span>
					<span className="nacre-loader__vig" />
				</span>
			)}
			{/* A split slide's page indicator: which page of the run the frame holds, numbered as the
			    PDF prints it. Visual and announced; it takes no pointer events (the preview box is a
			    swipe surface). */}
			{splitPage && !failed && !runIsSlides && (
				<div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center" data-split-page>
					<span className="flex items-center gap-2 rounded-full border border-border bg-background/90 px-2.5 py-1 font-mono text-[11px] text-muted-foreground tabular-nums shadow-sm" role="status" aria-label={`Page ${splitPage.label}, ${splitPage.index + 1} of ${splitPage.count} in this slide`}>
						<span className="flex gap-1" aria-hidden="true">
							{splitDots.map((d) => (
								<span key={d.key} className={cn('size-1.5 rounded-full', d.on ? 'bg-primary' : 'bg-border')} />
							))}
						</span>
						<span aria-hidden="true">{splitPage.label} · {splitPage.index + 1} of {splitPage.count}</span>
					</span>
				</div>
			)}
			{/* #1164 — terminal failure affordance for a non-loader host (never shown on a loader host,
			    which keeps its skeleton). Overlays the parked opacity:0 iframe with a minimal message +
			    Retry, so a never-rendering preview reads as a recoverable failure, not a dead blank. */}
			{failed && (
				// The live-region role sits on the TEXT only — not the container — so a screen reader
				// announces "couldn't render" without sweeping the focusable Retry button into the
				// live-region update (which reads confusingly). Container is a block-level div.
				<div className={cn('nacre-failed', failedOverSlide && 'nacre-failed--bar')}>
					<span className="nacre-failed__text" role="status">
						{reloadNeeded
							? reloadSafe && reloaded
								? failedOverSlide
									? 'The slide engine still did not load after a reload. Close this tab and open the page again.'
									: 'This preview couldn’t render — the slide engine still did not load after a reload; close this tab and open the page again.'
								: reloadSafe
								? failedOverSlide
									? 'The slide engine still did not load. Reload, or open the page in a new tab.'
									: 'This preview couldn’t render — the slide engine still did not load; reload, or open the page in a new tab.'
								: failedOverSlide
									? 'The slide engine still did not load. Save your work, then reload or open a new tab.'
									: 'This preview couldn’t render — the slide engine still did not load; save your work, then reload the page or open it in a new tab.'
							: failedOverSlide
								? // The slide on screen is correct; what fails is everything after it. Short, so the bar stays one row.
									stalled
									? 'The preview stopped loading, so edits will not show here.'
									: 'The slide engine did not load, so edits will not show here.'
								: failedWhy
									? `This preview couldn’t render — ${failedWhy.replace(/\.$/, '')}.`
									: 'This preview couldn’t render.'}
					</span>
					{/* After a reload that did not help, no button: in Safari a reload or a page-opened tab fails the same way. */}
					{!(reloadNeeded && reloadSafe && reloaded) && (
						<button type="button" className="nacre-failed__retry" onClick={reloadNeeded && reloadSafe ? reload : retry}>
							{reloadNeeded && reloadSafe ? 'Reload' : 'Retry'}
						</button>
					)}
				</div>
			)}
		</figure>
		{/* The chart mark-detail reveal (opt-in), PINNED mode: the preview box is pointer-events:none (a
		    swipe surface), so the reveal rides a parent hit-surface (pointer-events:auto) over the chart —
		    getStage = the figure (its positioning context; kept `relative` above). The React node lives
		    OUTSIDE the figure so it never disturbs the figure's single-React-child / imperatively-appended
		    `iframe.live` invariant; the popover portals to <body>. Re-pinned each paint via onSlide(0). */}
		{chartDetail && (
			<ChartDetailLayer
				ref={chartDetailRef}
				getFrame={() => stageRef.current?.querySelector<HTMLIFrameElement>('iframe.live') ?? null}
				getStage={() => stageRef.current}
			/>
		)}
		</>
	);
}

export default DeckPreview;
