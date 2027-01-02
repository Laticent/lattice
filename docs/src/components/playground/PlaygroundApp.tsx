import { ChevronLeft, ChevronRight, Eye, GalleryVerticalEnd, Maximize2, Minimize2, PanelLeftClose, PanelRightClose, SquarePen } from 'lucide-react';
import * as React from 'react';
import { type ChartDetailHandle, ChartDetailLayer } from '@/components/chart-detail-layer';
import { PG_SPLIT_DEFAULTS, PG_SPLIT_KEY, PG_SPLIT_MIN, PG_SPLIT_PANEL_IDS, PG_SPLIT_RAIL } from '@/components/playground/pg-split';
import { LIFTED_MOBILE_OFFSET, LIFTED_OFFSET } from '@/components/studio/toast-lift';
import { Button } from '@/components/ui/button';
import { Frozen, useEverTrue } from '@/components/ui/keep-mounted';
import { ResizableHandle, ResizablePanelGroup } from '@/components/ui/resizable';
import { ResizableSplitPanel } from '@/components/ui/resizable-split-panel';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { Toaster } from '@/components/ui/sonner';
import { useResizableSplit } from '@/components/ui/use-resizable-split';
import type { CatalogItem, Lens } from '@/lib/component-search';
import { isTypingTarget, shellKeyAction } from '@/lib/deck-nav';
import { createFrameHosts, type FrameHosts } from '@/lib/frame-hosts';
import { createFrameScheduler } from '@/lib/frame-scheduler';
import type { FocusHub } from '@/lib/fuoco/hub';
import { isNativeScrollKey, keyScrollsDocument } from '@/lib/native-scroll-key';
import { notify, notifyAction, notifySticky } from '@/lib/notify';
import {
	adjacentLayout,
	BACKUP_KEY,
	type Catalog,
	classTokenLine,
	detectLayout,
	FOCUS_KEY,
	fingerprint,
	HANDOFF_KEY,
	INSERTED_HASH_KEY,
	isPristine,
	LAYOUT_KEY,
	LENS_KEY,
	loadClassReader,
	MAP_KEY,
	type Plan,
	parsePlaygroundUrl,
	readHandoff,
	readingSlideIndex,
	readPlan,
	resolveLayout,
	resolvePlanStep,
	resolveStartupView,
	SEARCH_KEY,
	type SlideBand,
	SOURCE_KEY,
	sanitizePalette,
	VIEW_KEY,
	variantSource,
	walkChipLabel,
	withPlaygroundQuery,
} from '@/lib/playground-controller';
import { createEngineBridge, type EngineBridge, type PreviewState } from '@/lib/playground-engine';
import type { PlaygroundSync, SyncPorts } from '@/lib/playground-sync';
import type { RenderedIndex } from '@/lib/rendered-index';
import { PLAYGROUND_SIDEWAYS_QUERY, usePlaygroundSideways } from '@/lib/use-breakpoint';
import { createCollageOverlay } from '@/playground/collage-host.js';
import { applyDebug } from '@/playground/debug-overlay.js';
import { getDebugOverride, onDebugOverrideChange } from '@/playground/debug-prefs.js';
import { readFrontMatter } from '@/playground/deck-config.js';
import { adoptBake } from '@/playground/newcomer-bake';
import { captureFirstSectionFromFrame, MAX_UNITS, savePlaygroundSnapshot } from '@/playground/snapshot-cache.js';
import { createVideoOverlay } from '@/playground/video-overlay.js';
import { swipeAction } from '../../../../lib/core/present-transport.mjs';
import { ComponentPicker } from './ComponentPicker';
import { DeckSetupSheet } from './DeckSetupSheet';
import { type EditorAdapter, EditorHost, type EditSpan } from './EditorHost';
import { type ExampleDeck, GalleriesSheet, type GalleryGroup } from './GalleriesSheet';
import { PlaygroundTourCard } from './PlaygroundTourCard';
import { WalkBar } from './WalkBar';

// Lazy: the control is needed only once a long pane scrolls, so it stays out of the Playground's startup
// JS (it measured +2,830 gzip bytes eager; docs/route-budget.json).
const QuickScroll = React.lazy(() => import('@/components/ui/quick-scroll').then((m) => ({ default: m.QuickScroll })));

// The slide map is loaded when the reader first turns it on: the hub, the preview pool and the
// rail are a separate chunk the Playground never fetches otherwise.
const PlaygroundMap = React.lazy(() => import('./PlaygroundMap'));

export type PlaygroundData = {
	catalog: Catalog;
	components: CatalogItem[];
	lenses: Lens[];
	galleryGroups: GalleryGroup[];
	themeBase: string;
	runtimeUrl: string;
	engineUrl: string;
	/** Self-hosted dagre / KaTeX URLs (staged assets); the filmstrip injects them
	 *  only when a deck has a branching chart / math AND the URL is present. (Mermaid
	 *  needs none: the runtime's plugin host loads it from beside `runtimeUrl`.) Optional so the
	 *  test harness may omit them — but there is NO CDN fallback behind them any more:
	 *  omitted means the tag is not injected and the diagram or math simply does not
	 *  render. See engineering/decisions/2026-09-03-self-hosted-runtime-deps.md. */
	dagreUrl?: string;
	palettes: string[];
	finishes: string[];
	// Deck-grammar lint vocabulary for the editor's inline validation (optional so
	// the test harness can omit it). The page passes it as one JSON string (playground.astro: a structured prop
	// costs ~8KB of raw HTML in Astro's per-value wrapping); a harness may pass the object. → EditorHost → createEditor.
	lintVocab?: unknown;
	starter: string;
	// Base URL of the staged plans/<name>.json walk plans (Explore surface).
	// Optional so the test harness (and any host without staged assets) degrades
	// to the editor-only playground.
	plansBase?: string;
	/** The default component's first Walk caption, rendered into the server HTML so the bar is not empty until the plan lands. */
	bakeCaption?: string;
	// Base URL of the staged galleries/ folder: `index.json` (every examples/*.md deck's id, title
	// and slide count) and `<id>.md` (one deck). Fetched on demand, never inlined. Optional like
	// `plansBase`: a host without staged assets simply has no "All examples" list.
	galleriesBase?: string;
};

// The Explore surface's walk position: a layout's gallery plan (stable step
// kinds) or a full gallery deck (slide-index positions — no plan exists).
/**
 * The split is NOT seeded through `useResizableSplit`'s `clientOnlyPanelIds`, deliberately.
 *
 * That option hands the saved layout to the library as `defaultLayout`, which reaches the
 * panel's inline style during RENDER — and this island is `client:load` (playground.astro), so
 * it server-renders and hydrates. React 19 does not patch inline-style hydration mismatches, so
 * seeding here froze the pane's flex-basis for the life of the page: a divider dragged to 412px
 * came back at 653px and then mis-tracked every drag after (#1553).
 *
 * This surface gets its pre-paint correctness the other way — the CSS-var seed in
 * `playground.astro` + `playground.css`, which touches nothing React renders — and the hook's
 * post-mount backstop lands the authoritative layout after hydration.
 */

type Walk =
	| { kind: 'plan'; plan: Plan; index: number }
	| { kind: 'deck'; label: string; index: number; count: number };

/** One pane at a time: under the tab breakpoint, and on a phone held sideways, whatever its width. playground.css draws
 *  both with the same two queries, so CSS and JS cannot disagree about who owns the layout. */
const ONE_PANE_QUERY = `(max-width: 820px), ${PLAYGROUND_SIDEWAYS_QUERY}`;

/** Whether the frame shows one slide at a time: Explore above the tab breakpoint, and a phone held sideways. */
function useOneSlideStage(explore: boolean): boolean {
	return usePlaygroundSideways() || explore;
}

/** A PHONE TURNED SIDEWAYS IN EDIT SHOWS EXPLORE. There is no room for an editor, and Explore already does what is wanted
 *  then: the editor's deck, opened on the slide the caret is in, with Prev and Next. Upright again, Edit is back. It is
 *  the same switch the toggle makes, so the words, the caret and the undo history are kept the same way. What is stored
 *  stays Edit: the person never chose Explore. `fromEdit` says that turning back goes to Edit (`stayInExplore` ends that). */
function useExploreSideways(view: 'read' | 'edit', setViewMode: (v: 'read' | 'edit', turned?: boolean) => void, fromEdit: React.RefObject<boolean>): void {
	const sideways = usePlaygroundSideways();
	React.useEffect(() => {
		if (sideways && view === 'edit') {
			fromEdit.current = true;
			setViewMode('read', true);
			try {
				localStorage.setItem(VIEW_KEY, 'edit');
			} catch {
				/* private mode */
			}
		} else if (!sideways && fromEdit.current) {
			fromEdit.current = false;
			setViewMode('edit');
		}
	}, [sideways, view, setViewMode, fromEdit]);
}
/** Explore is the person's choice after all: a deck or a layout picked while the phone is sideways, or a tour that began there.
 *  Turning back must not go to Edit then, which would put the picked deck over their own. */
function stayInExplore(fromEdit: React.RefObject<boolean>): boolean {
	if (!fromEdit.current) return false;
	fromEdit.current = false;
	try {
		localStorage.setItem(VIEW_KEY, 'read');
	} catch {
		/* private mode */
	}
	return true;
}
/** The deck picked while sideways never came, so the person is where they were: turned from Edit, or back in it if the phone
 *  is upright by now. */
function backFromExplore(fromEdit: React.RefObject<boolean>, toEdit: () => void): void {
	if (!window.matchMedia(PLAYGROUND_SIDEWAYS_QUERY).matches) {
		toEdit();
		return;
	}
	fromEdit.current = true;
	try {
		localStorage.setItem(VIEW_KEY, 'edit');
	} catch {
		/* private mode */
	}
}

/** How long #preview takes to fade in (`playground.css`'s `#preview` transition), and
 *  therefore how long the instant-shell must stay behind it before being torn down. One
 *  declaration would be better than two, but a CSS transition duration is not readable
 *  from here without a computed-style round-trip on an element that may not exist yet;
 *  `playground-first-paint.spec.ts` measures the hand-off itself, so a drift shows up as
 *  the defect rather than as a mismatched constant. */
const SHELL_FADE_MS = 200;
/** How long `landWalk` waits for the in-iframe FIT agent to settle the deck's geometry
 *  before scrolling anyway. Generous: the measured settle on a cold load is ~200ms, and a
 *  bounded fallback that lands on roughly the right slide beats one that never lands. */
const LAND_SETTLE_MS = 2500;
/** rAF-coalescing window for the scroll→index observer. One read per frame is plenty for
 *  a counter the eye is watching, and it keeps a momentum scroll off the layout path. */
const SCROLL_IDLE_MS = 120;
/** How many times `landWalk` starts over when the scroll it performed did not put the
 *  target slide on screen. Each attempt re-waits for the geometry, so this is a budget in
 *  settle windows, not in frames; two is enough for the late-FIT case that forced it. */
const LAND_ATTEMPTS = 2;
/** How many guard windows a walk scroll still on its way may hold the observer for (see `walkEnRoute`). */
const WALK_GUARD_CEILING = 4;
/** The reveal's own backstop, and it MUST outlast the land's worst case
 *  (`LAND_SETTLE_MS x (1 + LAND_ATTEMPTS)`) or the frame fades in and then jumps — the
 *  #1588 shape the reveal gate exists to prevent. Derived rather than written as a
 *  constant so raising either of those cannot silently reopen it. Found by an
 *  independent checker. */
const REVEAL_CAP_MS = LAND_SETTLE_MS * (1 + LAND_ATTEMPTS) + 500;
/** How long a cover over the preview may last with no render to lift it. */
const COVER_BACKSTOP_MS = REVEAL_CAP_MS + 1000;
/** Frames the reveal will wait for the sync to put the preview on the editor's slide (about 1 s). */
const REALIGN_TRIES = 60;

/** The filmstrip's slide bands in the frame document's own coordinates. One reader, used
 *  by BOTH directions of the walk↔scroll loop, so the index the observer reports and the
 *  scroll the stepper writes can never be computed from different geometry.
 *
 *  The height comes from `getBoundingClientRect()`, NOT `offsetHeight`: the in-iframe FIT
 *  agent sizes every section to a fixed 720px layout box and then `transform: scale()`s it
 *  to the pane, so `offsetHeight` reports 720 on a phone where the slide is really 179px
 *  tall.
 *
 *  The top comes from the rect too, plus the frame's scroll: the transform's origin is the
 *  section's top-left, so its rect top is its layout top, in the frame's viewport. (It used
 *  to come from `offsetTop`, which is measured from the section's `offsetParent` — the
 *  `.feybon` container, whose `filter` makes it one — so it left out the frame's html and
 *  body padding, and every band sat 36px high.) */
/** Line endings folded, for COMPARING two spellings of the same document — never for
 *  making one canonical. `\r\n?` and not `\r\n`: the second cannot match a classic-Mac
 *  lone CR at all, and the two cost the same (2026-08-04-line-endings-lf-boundaries.md). */
const lf = (t: string) => t.replace(/\r\n?/g, '\n');

/** A cheap fingerprint of the filmstrip's geometry — enough to tell "the fit agent has
 *  rescaled the deck" from "the reader scrolled it". */
function bandSig(bands: SlideBand[]): string {
	if (!bands.length) return '';
	return `${bands.length}:${Math.round(bands[0].height)}:${Math.round(bands[bands.length - 1].top)}`;
}

/**
 * The frame's slides as WALK UNITS: one entry per rendered section for a deck walk, and one per
 * AUTHORED slide for a component tour (`plan`).
 *
 * The two differ only when the preview split a slide (lib/engine/structural-split.js): at
 * portrait/square one authored slide renders as a run of pages, numbered `2`, `2.2`, `2.3` on
 * `data-feybon-slide`. A deck walk counts what it sees (its count comes from the render), so a
 * page is its unit. A tour's steps are the plan's AUTHORED slides, so step N has to address the
 * whole run of authored slide N+1, or every step after the first split lands on the wrong page.
 * An unsplit deck gives one page per slide either way.
 */
function walkUnits(frame: HTMLIFrameElement, byAuthored: boolean): HTMLElement[][] {
	let secs: NodeListOf<HTMLElement> | undefined;
	try {
		// Every slide, real or a virtual-filmstrip placeholder (deck-render.js), in deck order:
		// the walk, the bands and the reading index count slides, not mounted ones.
		secs = frame.contentDocument?.querySelectorAll<HTMLElement>('.feybon > section, .feybon > div[data-lv-ph]');
	} catch {
		return []; // a frame mid-navigation; the next poll gets it
	}
	if (!secs) return [];
	const all = Array.from(secs);
	if (!byAuthored) return all.map((el) => [el]);
	const units: HTMLElement[][] = [];
	let key = '';
	all.forEach((el, i) => {
		const k = (el.getAttribute('data-feybon-slide') || String(i + 1)).split('.')[0];
		if (units.length && k === key) units[units.length - 1].push(el);
		else units.push([el]);
		key = k;
	});
	return units;
}

function frameBands(frame: HTMLIFrameElement, byAuthored = false): SlideBand[] {
	const sy = frame.contentWindow?.scrollY ?? 0;
	return walkUnits(frame, byAuthored).map((u) => {
		const first = u[0].getBoundingClientRect();
		const last = u[u.length - 1].getBoundingClientRect();
		// Position from the RECT plus the scroll, not `offsetTop`: `offsetTop` is measured from
		// the `.feybon` container (its `filter` makes it the offsetParent), so it left out the
		// frame's html and body padding and every band sat 36px above where the slide really is. A step aimed with it landed the slide 16px low —
		// the previous slide's foot showing above it and the bottom of the target clipped, on
		// every Next and every Prev at every width.
		return { top: first.top + sy, height: last.bottom - first.top };
	});
}

/**
 * The boot view the pre-paint script resolved and published on `<html data-pg-view>`
 * (playground.astro). It is the same answer `resolveStartupView` is about to give — read
 * before paint so the Explore layout is drawn once rather than assembled after hydration
 * (#1563). Null on the server, and on a page whose seed did not run.
 */
function bootView(): 'read' | 'edit' | null {
	try {
		const v = document.documentElement.getAttribute('data-pg-view');
		return v === 'read' || v === 'edit' ? v : null;
	} catch {
		return null;
	}
}

/** The pane the same seed implies: Explore shows the deck, Edit the editor. */
function bootPane(): 'edit' | 'preview' {
	return bootView() === 'read' ? 'preview' : 'edit';
}

/**
 * Whether an incoming handoff was present BEFORE FIRST PAINT, per the seed. Null when
 * the seed did not run (no window, no storage), which is the caller's cue to fall back
 * to reading the key itself.
 *
 * This exists because the key is a one-shot that a child effect consumes: by the time
 * the startup effect reads storage the handoff can already be deleted, and the highest-
 * precedence rule in `resolveStartupView` then silently never fires. The seed's read is
 * the only one that happens before anything can consume it.
 */
function readBootHandoff(): boolean | null {
	try {
		const boot = (window as unknown as { __pgBoot?: { hasHandoff?: boolean } }).__pgBoot;
		return boot ? !!boot.hasHandoff : null;
	} catch {
		return null;
	}
}

/**
 * Hand layout ownership from the pre-paint seed to the app, in one step.
 *
 * The seeded `<html>` attributes and the app's `<body>` ones drive the SAME rules (the
 * `:is(:root[data-pg-…], body[data-…])` aliases in playground.css). Leaving a stale seed in
 * place while the app writes a different answer is not merely redundant — on the phone the
 * two would hide opposite panes and leave the surface blank. So the body attribute goes on
 * and the seed comes off together, in one task, so the pair is never observable.
 */
function adoptBootSeed(view: 'read' | 'edit', pane: 'edit' | 'preview') {
	const body = document.body;
	body.setAttribute('data-view', view);
	body.setAttribute('data-pane', pane);
	const root = document.documentElement;
	root.removeAttribute('data-pg-view');
	root.removeAttribute('data-pg-pane');
	// The split seed's PIXEL CLAMP goes with them (#1589). The grow vars can stay — the library
	// writes the `flex` SHORTHAND inline, which outranks any stylesheet — but the `min-width` the clamp
	// rules apply has no inline counterpart to lose to, so left up it would pin a pane the
	// visitor collapses at its 300px minimum instead of letting it reach the 28px rail.
	root.removeAttribute('data-pg-split-seed');
}

/**
 * The playground controller — the React port of the old inline IIFE
 * (playground.astro:407-714). React owns the chrome (pickers, tabs, sheets,
 * status) and the orchestration (frame-scheduled render, fresh-vs-patch, variant
 * population, component detection, source persistence, palette/mode reaction).
 * The irreducible engine pieces are WRAPPED: the CodeMirror editor (EditorHost),
 * the marp render + filmstrip iframe (playground-engine → window globals), and
 * the config panel (DeckSetupSheet). None are reimplemented.
 */
export function PlaygroundApp({ data }: { data: PlaygroundData }) {
	const { catalog, components, lenses, galleryGroups, themeBase, runtimeUrl, engineUrl, dagreUrl, palettes, finishes, lintVocab: lintVocabProp, starter, plansBase, galleriesBase, bakeCaption } = data;
	const lintVocab = React.useMemo(() => (typeof lintVocabProp === 'string' ? JSON.parse(lintVocabProp) : lintVocabProp), [lintVocabProp]);

	// Two component states, one rule each (2026-07-05 decision §4): `draftLayout`
	// is DERIVED — what detectLayout reads out of the live editor, possibly '' when
	// the draft holds no recognized component (the honest "detached" state the old
	// `currentName` could never reach). `readerLayout` is the PERSISTED pointer —
	// it changes only on an explicit pick and survives reloads, so a pasted
	// plain-markdown draft can never wipe the remembered component.
	const [draftLayout, setDraftLayout] = React.useState('');
	const [readerLayout, setReaderLayout] = React.useState(() => {
		try {
			return resolveLayout(catalog, localStorage.getItem(LAYOUT_KEY)).name;
		} catch {
			return resolveLayout(catalog, null).name;
		}
	});
	// The pointer as last written, for a pick to hand its walk: a pick writes the pointer before the plan loads, so a
	// plan that fails to load puts back the one the pick replaced (`startWalk`'s `revertTo`).
	const pointerRef = React.useRef(readerLayout);
	// The component whose walk LANDED last (or the boot's): what a failed pick puts back. Not `pointerRef`, which an earlier
	// pick still loading has already moved to a component nobody is reading, and not the walk on screen, which is a deck
	// and names no component when a gallery is open.
	const settledRef = React.useRef(readerLayout);
	/** Point the persisted pointer at `name`: the label the picker shows in Explore, and the key a reload reads. */
	const rememberLayout = React.useCallback((name: string) => {
		pointerRef.current = name;
		setReaderLayout(name);
		try {
			localStorage.setItem(LAYOUT_KEY, name);
		} catch {
			/* private mode */
		}
	}, []);
	// The status line's FIRST value has to be true at first paint, not merely true later
	// (#1563). It said "Ready." — which nothing was: the island had not hydrated, the engine
	// bundle had not been requested, and nothing had rendered. A person watched it read
	// "Ready." → "Loading engine…" → "Rendered N slide(s)." on every reload, the first of
	// those three a claim the page could not support (and 57px narrower than the second, so
	// it moved as well). Starting at the state the app is actually in leaves two values,
	// both true, and the first one stable.
	const [status, setStatus] = React.useState('Loading engine…');
	const [isError, setIsError] = React.useState(false);
	// False through SSR and the first client render, true from the first effect — the
	// standard "has this hydrated yet" flag, and the honest answer for a toolbar value the
	// SERVER cannot know (#1563). The layout picker used to server-render the first
	// entry in the catalog, so a returning visitor read "actors (draft differs)" for a
	// second and then watched it become "verdict-grid". A value that is about to be
	// replaced is worse than no value: render nothing until there is something true to say.
	const [hydrated, setHydrated] = React.useState(false);
	React.useEffect(() => setHydrated(true), []);
	// Which pane the phone layout shows. Seeded from the pre-paint boot resolution
	// (playground.astro publishes it on <html data-pg-pane>) rather than defaulting to
	// 'edit': the mount effect below mirrors this into body[data-pane], and starting at
	// the wrong value made an Explore boot write 'preview' (startup), then 'edit' (this
	// state), then 'preview' again — the phone's single-pane layout flipping to the editor
	// and back. `pane` drives no markup, only that attribute, so reading a browser global
	// in the initializer cannot desync hydration.
	const [pane, setPane] = React.useState<'edit' | 'preview'>(() => bootPane());
	const [sourceVersion, setSourceVersion] = React.useState(0); // drives DeckSetup cue
	// Picker search + lens survive reopen AND reload (the "search is never
	// remembered" jank, fixed at its source: state owned here, persisted).
	const [pickerQuery, setPickerQuery] = React.useState(() => {
		try {
			return localStorage.getItem(SEARCH_KEY) ?? '';
		} catch {
			return '';
		}
	});
	const [pickerLens, setPickerLens] = React.useState(() => {
		try {
			return localStorage.getItem(LENS_KEY) ?? '';
		} catch {
			return '';
		}
	});
	// A parked handoff the user has not applied (arrived over a non-pristine
	// draft). `dismissedTs` hides the bar for THIS payload only — the key stays
	// parked, so a "no" never destroys the incoming content either.
	const [pendingHandoff, setPendingHandoff] = React.useState<{ md: string; from: string; ts: number } | null>(null);
	const [dismissedTs, setDismissedTs] = React.useState<number | null>(null);
	// Undo restorer for the draft-backup toast, held in a ref so `showToast`
	// (defined before onUndoRestore) can wire it into Sonner's action.
	const undoRestoreRef = React.useRef<() => void>(() => {});
	// ── The Explore surface (decision §4, PR 6) ────────────────────────────────
	// `view` is the mode ('read' internally; the UI says "Explore" — §0.6);
	// `walk` is the position. Explore NEVER writes the draft: it renders
	// `exploreSourceRef` through the same engine/iframe, leaving the editor's
	// source (and SOURCE_KEY) untouched.
	const [view, setView] = React.useState<'read' | 'edit'>('edit');
	// Focus mode — the user-controllable space reclaim: one toggle hides the whole
	// toolbar so the deck/editor owns the height (the walk bar stays, so Explore's
	// stepping is never lost). Persisted + seeded pre-paint (playground.astro) on
	// <html> so a returning focus visitor never sees the toolbar flash then vanish.
	const [focusMode, setFocusMode] = React.useState(() => {
		try {
			return localStorage.getItem(FOCUS_KEY) === '1';
		} catch {
			return false;
		}
	});
	const [walk, setWalk] = React.useState<Walk | null>(null);
	const [walkNotice, setWalkNotice] = React.useState<string | null>(null);
	const viewRef = React.useRef<'read' | 'edit'>('edit');
	const walkRef = React.useRef<Walk | null>(null);
	walkRef.current = walk;
	const exploreSourceRef = React.useRef<string | null>(null);
	const planBeforeTurnRef = React.useRef<Walk | null>(null);
	/** The layout that was walked before the turn is walked again, with its Step list, its address and the way to the next one. At the step it was
	 *  on, or at slide `at`. Only while its deck is still the one on screen, and not a layout or a gallery opened since. */
	const walkPlanBeforeTurnRef = React.useRef((at?: number) => {
		const before = planBeforeTurnRef.current;
		planBeforeTurnRef.current = null;
		const now = walkRef.current;
		if (before?.kind === 'plan' && now?.kind === 'deck' && now.label === 'draft') void startWalkRef.current(before.plan.name, before.plan.slides[at ?? before.index]?.kind ?? null);
	});
	const turnedFromEditRef = React.useRef(false);
	/** A deck picked while turned from Edit is on its way. If none arrives Edit comes back, unless the person chose a view since. */
	const pickLeftEditRef = React.useRef(false);
	const planCacheRef = React.useRef(new Map<string, Plan>());
	// Components whose plan the server ANSWERED for and that answer was not a plan (a 404 after a deploy, a malformed
	// file). A thrown fetch never lands here: a reload aborts the fetch in flight, and treating that as "missing" would
	// undo the reader's pick while the page unloads.
	const planMissingRef = React.useRef(new Set<string>());
	const urlSyncReadyRef = React.useRef(false);
	// Ref-indirected: render() (defined above the walk machinery) lands the walk
	// position after each paint; the real scroller is assigned below. Same for
	// startWalk — the pick/variant handlers are defined above it.
	const scrollWalkRef = React.useRef<(smooth: boolean) => void>(() => {});
	const landWalkRef = React.useRef<(attempt?: number) => void>(() => {});
	/** The in-flight programmatic scroll: the index it is traveling to, and when the
	 *  observer stops deferring to it. Cleared the moment the frame actually arrives.
	 *  `from` and `to` are the offsets it left and is going to, and `hardUntil` is the latest
	 *  the guard may hold while the scroll is still between the two: see `walkEnRoute`. */
	const walkScrollRef = React.useRef<{ index: number; until: number; armedAt: number; from: number; to: number; hardUntil: number } | null>(null);
	/** Fires when the guard above expires. The guard cannot be released by "the next scroll
	 *  event" alone: a single jumping scroll inside the window is never followed by one, so
	 *  the index stays where the step aimed while a different slide fills the pane. */
	const guardTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	/** Recompute the walk index from what is actually on screen. The one operation that
	 *  restores the invariant from any state, so every path that might have lost it —
	 *  the guard expiring, a land finishing, a rescale — ends here. */
	const reconcileRef = React.useRef<() => void>(() => {});
	/** The observer stays silent until the first walk position has been landed. Without
	 *  this a fresh frame — which starts at scrollY 0 — would report slide 1 and overwrite
	 *  the deep-linked index before `landWalk` ever got to honor it. */
	const observeReadyRef = React.useRef(false);
	/** True while `landWalk` is still placing the deck on the walk's slide. The REVEAL waits
	 *  on it: a frame that fades in and then scrolls is a slide moving under the reader's
	 *  eye, which is the #1588 defect in a different costume — caught by
	 *  `playground-first-paint.spec.ts` measuring the Explore reload at two geometries,
	 *  20px apart, after this change first landed the scroll a beat too late. */
	const landPendingRef = React.useRef(false);
	/** When the reader last acted AT ALL — a wheel, a drag, a step, a nav key, a Step-list row.
	 *  It answers "has the reader expressed an intent since X", which is what the two SCROLL
	 *  GUARD sites need: `done()`'s `oursInFlight` and `onDeckScroll`'s guard release both ask
	 *  whether a programmatic scroll still in flight is newer than the reader's last intent,
	 *  and a step counts there (it stamps, then arms, so its own guard survives). It is NOT
	 *  what the lander asks — see `driveAtRef` — and that split is the whole of the fix below.
	 *  The case this clock exists for: a resize followed straight away by a wheel, where the
	 *  observer is gated shut for the settle and would otherwise swallow the scroll the reader
	 *  just made — the bar held "1 / 22" at a scroll of 3033px (#2124). */
	const userInputAtRef = React.useRef(0);
	/**
	 * When the reader last MOVED THE DECK, as opposed to naming a slide.
	 *
	 * `userInputAtRef` above conflates two opposite intents, and a land has to tell them
	 * apart. A wheel, a drag or a key the browser scrolls for (Space) says "I am here now" — the index must follow the deck, and a
	 * land that finishes would scroll the reader off the position they chose. A step (Prev /
	 * Next, an arrow key, Home / End, the Step list, a swipe) says the opposite: "put me on
	 * slide N" — the deck must follow the index, and the land is the thing that will do it.
	 *
	 * Preempting on BOTH threw the second one away, and did it on the plainest interaction
	 * this surface has: press Next on a cold load. Measured, 3 runs in 8 at 1440x900 — the
	 * click landed at ~789ms, when the frame still had 0 sections, so `scrollWalk` found no
	 * target and returned without scrolling or arming its guard; the in-flight land then saw
	 * "the reader took over", stood down, and `done()` reconciled the index back to the slide
	 * the deck was still sitting on. The bar went 1 -> 2 -> 1 in 11ms and Next did nothing.
	 * A step during a land needs no guard at all — the land already scrolls to whatever
	 * `walkRef.current.index` says by the time it runs, which is the stepped one.
	 */
	const driveAtRef = React.useRef(0);
	const landStartedAtRef = React.useRef(0);
	/** Which land is current. `landWalk` can only cancel its own polling rAF; once a land
	 *  reaches `verify` its rAF pair is untracked and will fire regardless — and `done()`
	 *  would then open both gates in the middle of a NEWER land's settle, which is exactly
	 *  the window those gates exist to hold shut. Every stage checks its epoch before
	 *  acting. Found by an independent checker. */
	const landEpochRef = React.useRef(0);
	/** A re-land is already scheduled (the pane changed size). `onDeckGeometry` stands down
	 *  while it is set: both observers see the same rescale, and if the in-frame one
	 *  reconciled first it would rename the reader's slide from the post-resize scroll a beat
	 *  before the re-land put them back on it — the two would fight over one event. */
	const landScheduledRef = React.useRef(false);
	/**
	 * The geometry the current index was PLACED against.
	 *
	 * A scroll event only says where the frame is; it does not say whether the frame moved or
	 * the deck did. When the fit agent rescales, every band moves while `scrollY` stays put —
	 * so the very next scroll event reports the NEW geometry at the OLD offset, and reading an
	 * index out of that renames the reader's slide from a position they never chose. Measured:
	 * resizing ~0.6s after a step logged `onDeckScroll 3->4 sy=2024`, one slide past where they
	 * had asked to be, deterministically.
	 *
	 * So the index is only ever re-read from a scroll measured in the SAME geometry it was
	 * placed in. A mismatch means a rescale is in flight, and the re-land owns the position.
	 */
	const bandSigRef = React.useRef('');
	/** The frame DOCUMENT the deck listeners are currently bound to. Keyed on the document
	 *  and NOT on `contentWindow`, which is a WindowProxy whose identity survives a
	 *  navigation: a srcdoc write drops every listener registered on the old global while
	 *  `frame.contentWindow === bound` still reads true, so a window-keyed guard binds once
	 *  to about:blank and then silently declines to rebind for the rest of the session. */
	const boundFrameDocRef = React.useRef<Document | null>(null);
	const bindDeckInputRef = React.useRef<() => void>(() => {});
	const setViewModeRef = React.useRef<(v: 'read' | 'edit') => void>(() => {});
	const startWalkRef = React.useRef<(name: string, step: string | null, opts?: { warm?: boolean; keepEditedDraft?: boolean; revertTo?: string }) => Promise<boolean>>(async () => false);
	// Mobile error reveal: ≤560px hides .pg-status, so the badge expands it inline.
	const [errorOpen, setErrorOpen] = React.useState(false);
	// The variant-sync discriminator: the last seen `_class` token line. The
	// Variant select snaps only when this actually changes (the mid-edit
	// "variant resets to default under me" jank, fixed at its source).
	const lastClassLineRef = React.useRef<string | null>(null);
	// Filled below (needs applyDeck); called from onEditorReady above it.
	const consumeHandoffRef = React.useRef<() => void>(() => {});
	// The picker shows the draft's component when one is detected, else the
	// persisted pointer — the two never fight because only picks write the
	// pointer. While EXPLORING, the walked component is the truth (the draft may
	// hold something else entirely — it is not on screen).
	const currentName = view === 'read' ? readerLayout : draftLayout || readerLayout;

	const frameRef = React.useRef<HTMLIFrameElement>(null);
	// Live in-preview chart detail: hover/tap a chart mark in the rendered preview to reveal its
	// authored detail as you edit. The parent-hosted layer + its popover live in the shared
	// `ChartDetailLayer` (below in the tree); this ref drives its rebind() after each paint.
	const chartDetailRef = React.useRef<ChartDetailHandle | null>(null);
	const videoOverlayRef = React.useRef<{ rebind: () => void; destroy: () => void } | null>(null);
	const collageOverlayRef = React.useRef<{ rebind: () => void; destroy: () => void } | null>(null);
	// The plugins' live hosts on the preview frame (lib/frame-hosts.ts). Created on mount, synced
	// after each render (a srcdoc rewrite replaces the iframe doc). Exports are untouched.
	const liveHostsRef = React.useRef<FrameHosts | null>(null);
	const editorRef = React.useRef<EditorAdapter | null>(null);
	// Built once. `useRef(createEngineBridge(...))` evaluated its argument on every render and
	// threw the result away, so each commit of this surface built a bridge nobody used.
	const engineRef = React.useRef<EngineBridge>(null as unknown as EngineBridge);
	if (engineRef.current === null) engineRef.current = createEngineBridge(themeBase, runtimeUrl, engineUrl, palettes, { dagreUrl }, { stylesBase: themeBase.replace(/palettes\/$/, 'styles/') });
	const previewStateRef = React.useRef<PreviewState>({ frameSig: '', lastSections: null });
	const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	// Moves on at every unmount. A render awaiting the engine across an unmount (StrictMode remounts this same instance in
	// dev) writes nothing when it lands: the frame scheduler's dispose() lets the remount render at once, so the abandoned
	// render must not be the last to write the preview state.
	const mountEpochRef = React.useRef(0);

	// ── Instant-shell (anti cold-load flash) ────────────────────────────────────
	// A returning visitor's real first slide, painted BEFORE hydration by the
	// pre-paint replay in playground.astro (which stashes the chosen HTML on the
	// global below). React ADOPTS that node via dangerouslySetInnerHTML so neither
	// hydration nor a later render wipes the pre-painted slide; it's cleared on the
	// first live render. `null` = nothing to show (newcomer / no match → the dark
	// skeleton covers the window). See engineering/decisions/2026-07-11-preview-performance-diagnosis.md.
	const [shellHtml, setShellHtml] = React.useState<string | null>(() => {
		try {
			return (window as unknown as { __pgShellHtml?: string }).__pgShellHtml ?? null;
		} catch {
			return null;
		}
	});
	// Last resolved `@size` geometry, so a capture stamps the shell with THIS deck's
	// aspect (a `size: 4K` / portrait deck shouldn't replay at 16:9). Updated each render.
	const lastGeomRef = React.useRef<{ w: number; h: number }>({ w: 1280, h: 720 });
	// The slide map (a rail of every slide beside the preview, PlaygroundMap.tsx). Off until the reader
	// turns it on, and then loaded on demand. `mapRendered` is the source the preview last rendered and
	// a counter, which is what the map re-reads; `lastIndexRef` is that render's lazy rendered index.
	const [mapOn, setMapOn] = React.useState(false);
	const mapOnRef = React.useRef(false);
	mapOnRef.current = mapOn;
	const [mapRendered, setMapRendered] = React.useState<{ source: string; key: number } | null>(null);
	const mapKeyRef = React.useRef(0);
	const lastIndexRef = React.useRef<(() => Promise<RenderedIndex>) | null>(null);
	const lastRenderedSourceRef = React.useRef<string | null>(null);
	const getMapIndex = React.useCallback(() => lastIndexRef.current?.() ?? null, []);
	// Once opened the map stays mounted and is only hidden: WebKit never gives back a preview frame that is
	// destroyed, so closing it must not tear its pool down (ui/keep-mounted.tsx).
	const mapEver = useEverTrue(mapOn);
	// Stacked, the map's strip is drawn into the walk bar (WalkBar `mapSlot`), which shares it with Prev, the position and Next.
	const [walkMapEl, setWalkMapEl] = React.useState<HTMLElement | null>(null);
	// Capture dedupe + one-shot-after-first-render bookkeeping (mirrors the Studio).
	const lastPgCaptureRef = React.useRef({ t: 0, box: '' });
	const firstCaptureDoneRef = React.useRef(false);
	// The Edit-view source that produced the CURRENT frame (last COMPLETED render). The
	// snapshot's identity hash must describe the same bytes as the captured html — NOT the
	// synchronously-persisted SOURCE_KEY, which races ahead on every keystroke. Hashing the
	// live SOURCE_KEY would stamp `{ html: render(old), srcHash: fp(new) }`; the next load
	// re-reads SOURCE_KEY(new), the hashes match, and the STALE (or pasted-then-left: WRONG)
	// slide flashes. Stamping from the rendered source instead makes a mid-edit exit fail the
	// replay's srcHash gate → the dark skeleton shows, never a wrong paint. (inversion finding)
	const lastRenderedEditSrcRef = React.useRef<string | null>(null);
	// Ref-indirected so `render` (defined above the capture callback) can fire the
	// post-first-render capture without a use-before-declaration cycle.
	const captureFirstSlideRef = React.useRef<() => true | string>(() => 'not mounted');
	// Pending teardown of the instant-shell, held so unmount can cancel it (a setState
	// after unmount is a React warning, and on the Studio→Playground back-and-forth it is
	// reachable). See goLive below.
	const shellDropRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	React.useEffect(
		() => () => {
			if (shellDropRef.current) clearTimeout(shellDropRef.current);
		},
		[],
	);

	// Defer the "live" transition until the in-frame slides are actually VISIBLE. The
	// engine writes the srcdoc, then the in-iframe FIT agent scales the sections and only
	// THEN flips `.feybon` visible — for a ~900ms window on a cold load the iframe has
	// painted its own opaque body (a black box in dark mode) with the slides still hidden.
	// Going live at srcdoc-set (the old behavior) tore down the covering skeleton during
	// exactly that window → the black flash the returning-editor shell never masked. Poll
	// the same-origin frame for the FIT reveal and only then go live: add `is-live` (CSS
	// reveals #preview + drops the skeleton) and dismiss the instant-shell, so the dark
	// placeholder covers the whole gap and the hand-off is a single skeleton→slides step.
	// A fallback timeout guarantees a stuck/again-0-width FIT can't hide the preview forever.
	/** True from the switch until the walk has been pointed at that slide: the reveal waits for it (see `markLiveWhenSlidesVisible`). */
	const openOnPendingRef = React.useRef(false);
	/** True from a switch to Edit until the sync has put the preview on the editor's slide: the reveal waits for it too. */
	const realignPendingRef = React.useRef(false);
	/** Which switch the realign hold belongs to. Each switch moves it, so a settle loop a later switch overtook stops. */
	const realignSeqRef = React.useRef(0);
	const coverTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const markLiveWhenSlidesVisible = React.useCallback((frame: HTMLIFrameElement) => {
		const wrap = frame.parentElement;
		if (!wrap || wrap.classList.contains('is-live')) return; // already live (patch renders)
		const start = Date.now();
		const goLive = () => {
			// `is-live` starts BOTH halves of the hand-off at once: #preview fades in over
			// 0.2s and the instant-shell fades out from directly behind it. Since the replay
			// now paints the cached slide at the rect the filmstrip is about to use (#1563),
			// the two pictures coincide and the swap is invisible rather than a jump.
			wrap.classList.add('is-live');
			wrap.removeAttribute('data-hold');
			if (coverTimerRef.current) {
				clearTimeout(coverTimerRef.current);
				coverTimerRef.current = null;
			}
			// The app owns the reveal now; the bake's flag would hold a later write visible.
			document.documentElement.removeAttribute('data-pg-bake');
			// Tear the shell DOWN only once that fade has finished. Doing it here — as this
			// did — pulled the cached slide the instant the iframe *started* fading in, so a
			// half-transparent slide sat over the bare pane for the whole 200ms.
			if (shellDropRef.current) clearTimeout(shellDropRef.current);
			shellDropRef.current = setTimeout(() => {
				shellDropRef.current = null;
				setShellHtml(null);
				document.documentElement.removeAttribute('data-pg-shell');
			}, SHELL_FADE_MS + 60);
		};
		const check = () => {
			// A frame taken out of the page (the app unmounted) ends the poll: going live then would strip a bake flag the
			// next mount may own and arm a teardown timer the unmount has already run past.
			if (!frame.isConnected) return;
			let ready = false;
			try {
				const win = frame.contentWindow;
				const fey = frame.contentDocument?.querySelector('.feybon') as HTMLElement | null;
				ready = !!(fey && win && win.getComputedStyle(fey).visibility === 'visible');
			} catch {
				ready = true; // a same-origin srcdoc shouldn't throw; if it does, don't get stuck
			}
			// …and the deck is on the slide the chrome names. Both halves are capped (this
			// timeout, and `landWalk`'s own settle + retry budget), so neither can wedge the
			// reveal shut on a frame whose FIT never settles.
			if ((ready && !landPendingRef.current && !openOnPendingRef.current && !realignPendingRef.current) || Date.now() - start > REVEAL_CAP_MS) goLive();
			else {
				// What the reveal is waiting for, as observable state (`data-hold` on the wrapper, cleared on reveal): the
				// same idea as Present's `data-beat`. A test that guesses at this from timings measures the wrong thing.
				const hold = [!ready && 'fit', landPendingRef.current && 'land', openOnPendingRef.current && 'open-on', realignPendingRef.current && 'realign'].filter(Boolean).join(' ');
				// Not on a wrapper something else already revealed (the backstop, an engine error): it would read as held.
				if (wrap.classList.contains('is-live')) wrap.removeAttribute('data-hold');
				else if (wrap.getAttribute('data-hold') !== hold) wrap.setAttribute('data-hold', hold);
				requestAnimationFrame(check);
			}
		};
		check();
	}, []);

	/** Cover the preview for a full write that is about to replace its document. Switching between Edit and Explore
	 *  rewrites the document, and until the new one is fitted and on its slide the frame shows the OUTGOING document at
	 *  the wrong scroll, then a blank, then the new one at the top, then a jump. `is-live` is what shows the frame
	 *  (playground.css), so taking it off covers all of that with the pane's own fill, and `markLiveWhenSlidesVisible`
	 *  puts it back once the deck is on its slide. The timer is a backstop for a render that never comes (an engine
	 *  error, a collapsed pane): the old document is better than a frame that stays hidden. */
	const coverPreview = React.useCallback(() => {
		const wrap = frameRef.current?.parentElement;
		if (!wrap) return;
		// A frame that has not gone live yet (the first render is still on its way) is already covered by the first
		// reveal; a backstop armed now would show it before that render had landed. Only a switch that finds it
		// covered by an earlier switch re-arms the timer.
		if (!wrap.classList.contains('is-live') && !coverTimerRef.current) return;
		wrap.classList.remove('is-live');
		// Every switch re-arms the backstop: a second one must not inherit the first one's nearly spent timer.
		if (coverTimerRef.current) clearTimeout(coverTimerRef.current);
		coverTimerRef.current = setTimeout(() => {
			coverTimerRef.current = null;
			wrap.classList.add('is-live');
			wrap.removeAttribute('data-hold');
		}, COVER_BACKSTOP_MS);
	}, []);

	// ── Source accessors (prefer the live editor; safe before it mounts) ────────
	const getSource = React.useCallback(() => editorRef.current?.getValue() ?? starter, [starter]);
	const setSource = React.useCallback((text: string) => editorRef.current?.setValue(text), []);
	const saveSource = React.useCallback(() => {
		try {
			localStorage.setItem(SOURCE_KEY, getSource());
		} catch {
			/* private mode */
		}
	}, [getSource]);

	/** The last thing the RENDER said, so a transient chrome message ("Editor collapsed.")
	 *  can hand the line back rather than sitting there being wrong. */
	const lastRenderStatusRef = React.useRef('');
	const setStatusLine = React.useCallback((msg: string, err = false) => {
		setStatus(msg);
		setIsError(err);
		// The phone's error detail closes with its error, so the NEXT error shows the badge, not the opened detail.
		if (!err) setErrorOpen(false);
	}, []);

	// Whether the deck carries non-theme managed front matter — the Deck-setup
	// trigger cue. Recomputed each time the source changes (sourceVersion bumps).
	const [configured, setConfigured] = React.useState(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: sourceVersion is the explicit re-eval trigger; getSource reads the live editor.
	React.useEffect(() => {
		try {
			setConfigured(readFrontMatter(getSource()).configured);
		} catch {
			setConfigured(false);
		}
	}, [sourceVersion]);

	// Layout debug overlay. The deck's `debug:` front matter is the default (the
	// engine stamps `data-debug` per section); a viewer's toolbar toggle is a
	// per-session OVERRIDE (debug-prefs → localStorage: 'on'|'off'|follow). `force`
	// is what we pass the agent; a ref mirrors it so the iframe onLoad + the render
	// loop re-apply after a srcdoc rewrite / section patch without a stale closure.
	const [debugOverride, setDebugOverrideState] = React.useState<'on' | 'off' | null>(null);
	const forceRef = React.useRef<'on' | 'off' | null>(null);
	forceRef.current = debugOverride;
	React.useEffect(() => {
		setDebugOverrideState(getDebugOverride());
		return onDebugOverrideChange(setDebugOverrideState);
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-apply on override flip or a deck edit; the agent reads the live force via forceRef.
	React.useEffect(() => {
		applyDebug(frameRef.current, { force: forceRef.current });
	}, [debugOverride, sourceVersion]);
	// Re-apply after every full srcdoc rewrite (deck swap / theme / mode / size);
	// the render loop re-applies after a section patch (the doc stays live there).
	// The render-success path also rebinds these, but on a FRESH srcdoc write that
	// runs before the new document has loaded (setting the hook on the old window),
	// so re-install the parent-hosted bridges here against the now-live document.
	// THE VIRTUAL FILMSTRIP moved its window: sections were mounted or returned to placeholders
	// (deck-preview.js `attachVirtual`). The overlays bound to sections rebind to the new ones —
	// the same set the render loop rebinds after a patch.
	const onVirtualChange = React.useCallback(() => {
		applyDebug(frameRef.current, { force: forceRef.current });
		chartDetailRef.current?.rebind();
		videoOverlayRef.current?.rebind();
		collageOverlayRef.current?.rebind();
		liveHostsRef.current?.sync();
		// A slide that mounts replaces its empty placeholder, and the focus mark was on the placeholder.
		syncRef.current?.remark();
	}, []);
	/** Mount the slides around section `index` before scrolling to it, so the reader lands on a
	 *  real slide rather than a placeholder that fills in a frame later. */
	const mountAroundIndex = React.useCallback(
		(index: number) => {
			const frame = frameRef.current;
			if (frame && window.FeybonDeckPreview?.mountAround?.(frame, previewStateRef.current, index)) onVirtualChange();
		},
		[onVirtualChange],
	);
	// BACK INTO THE PAGE FROM THE BACK-FORWARD CACHE. iOS Safari restores the page with its
	// preview frame intact, and the frame then takes no touch scroll until it is laid out again
	// (reported on an iPhone: leave the Playground, come back, and the preview will not scroll;
	// switching apps, which does not unload the page, is fine). So on a restore, lay the frame out
	// afresh — take it out of layout for one forced reflow and put it back — re-fit it, and bring
	// the virtual window to wherever it is scrolled. Invisible in one task, and a no-op anywhere
	// the frame never lost its scroll.
	React.useEffect(() => {
		const onShow = (e: PageTransitionEvent) => {
			if (!e.persisted) return;
			// A gesture in flight when the page was left never got its touchend.
			touchRef.current = null;
			const frame = frameRef.current;
			if (!frame) return;
			const display = frame.style.display;
			frame.style.display = 'none';
			void frame.offsetHeight;
			frame.style.display = display;
			frame.contentWindow?.__feybonFit?.();
			if (window.FeybonDeckPreview?.syncVirtual?.(frame, previewStateRef.current)) onVirtualChange();
			bindDeckInputRef.current();
		};
		window.addEventListener('pageshow', onShow);
		return () => window.removeEventListener('pageshow', onShow);
	}, [onVirtualChange]);
	/** Put the preview on the editor's slide and lift the reveal's hold on it. The sync can only realign once it can
	 *  measure both panes (it needs the rendered index and a laid-out frame), so ask again for a few frames until it has
	 *  nothing owed; the hold is lifted then, or after the cap, which is the reveal's own budget in frames. */
	const settleRealign = React.useCallback((first: boolean, seq = realignSeqRef.current) => {
		let tries = 0;
		const step = () => {
			// A later switch owns the hold now: a switch to Explore dropped it, a new one to Edit runs its own settle.
			if (seq !== realignSeqRef.current) return;
			if (first && tries === 0) frameRef.current?.contentWindow?.__feybonFit?.();
			const sync = syncRef.current;
			sync?.loaded();
			if (!sync?.pending() || ++tries > REALIGN_TRIES) {
				realignPendingRef.current = false;
				return;
			}
			requestAnimationFrame(step);
		};
		step();
	}, []);
	const onFrameLoad = React.useCallback(() => {
		// A full srcdoc write replaced the frame's document: rebind the deck's keyboard,
		// touch and scroll listeners to the new one.
		bindDeckInputRef.current();
		// …and hand the new document's window to the virtual filmstrip, which follows its scroll.
		if (frameRef.current) window.FeybonDeckPreview?.attachVirtual?.(frameRef.current, () => previewStateRef.current, onVirtualChange);
		applyDebug(frameRef.current, { force: forceRef.current });
		videoOverlayRef.current?.rebind();
		collageOverlayRef.current?.rebind();
		liveHostsRef.current?.sync();
		// Close the expand-during-srcdoc-load race: an expand that fired before the
		// fresh document defined __feybonFit would silently no-op; the loaded doc
		// re-fits itself here against the now-final pane width.
		frameRef.current?.contentWindow?.__feybonFit?.();
		// A full write starts the new document at the top. Put the author on the slide they
		// are editing if they just edited; otherwise back where they were reading.
		const anchor = anchorRef.current;
		anchorRef.current = null;
		const owedRealign = syncRef.current?.loaded();
		if (syncRef.current?.pending()) settleRealign(false);
		else realignPendingRef.current = false;
		if (owedRealign) {
			// The caret's slide is owed the preview: the sync follows it as soon as it can.
		} else if (anchor && viewRef.current === 'edit') {
			const frame = frameRef.current;
			if (frame?.contentWindow) {
				// By AUTHORED slide when the frame numbers them: a size change can split one slide
				// into pages, and then the old section index names a different slide.
				const secs = walkUnits(frame, false).map((u) => u[0]);
				const byKey = anchor.slide ? secs.findIndex((el) => (el.getAttribute('data-feybon-slide') || '').split('.')[0] === anchor.slide) : -1;
				const i = byKey >= 0 ? byKey : anchor.index;
				mountAroundIndex(i);
				const band = frameBands(frame)[i];
				// The fraction only means something in the same slide at the same shape.
				if (band) frame.contentWindow.scrollTo({ top: band.top + (byKey === anchor.index ? anchor.frac * band.height : 0), behavior: 'auto' });
			}
		}
	}, [onVirtualChange, mountAroundIndex, settleRealign]);

	// While the preview pane is collapsed, rendering into its 0-width iframe is
	// both wasted work and the iOS FIT-blank precondition — defer instead, and
	// let the expand path run one authoritative render.
	const previewCollapsedRef = React.useRef(false);
	// Whether a render held back while collapsed was a deck swap (`fresh`), which opens at the top.
	// A held patch is not one: expanding must keep the reader on their slide (followup 2851-p3).
	const freshWhileCollapsedRef = React.useRef(false);

	// ── Edit view: the preview and the editor follow one focus ───────────────────
	// One hub (docs/src/lib/fuoco) holds which slide the reader is on; `playground-sync.ts` has the rules
	// for who moves whom (the caret parks while the preview is scrolled, a pick moves it, the preview
	// follows the caret). This is only the wiring: the ports hand it the real editor and preview.
	// Loaded after first paint (lib/playground-focus.ts): the deck outliner it reads is not worth the route's eager JS.
	const [hub, setHub] = React.useState<FocusHub | null>(null);
	const syncRef = React.useRef<PlaygroundSync | null>(null);
	/** Where the reader was when a full write replaced the document (deck-preview.js
	 *  `renderDeck` reads it off the old document), so the new one opens there. */
	const anchorRef = React.useRef<{ index: number; frac: number; slide?: string } | null>(null);
	const showPageRef = React.useRef<SyncPorts['show']>(() => false);
	/** The slide Explore should open on (the caret's, from `enterExplore`), until the render that shows it lands. */
	const exploreFlatRef = React.useRef(-1);
	React.useEffect(() => {
		let dead = false;
		let off: (() => void) | null = null;
		// The preview-frame helpers (page geometry, the focus bar) load with the sync: only it uses them.
		Promise.all([import('@/lib/playground-focus'), import('./reading-page')]).then(([{ createPlaygroundFocus }, { markPreviewPages, previewLayout }]) => {
			if (dead) return;
			const ports: SyncPorts = {
				editor: () => editorRef.current,
				previewLayout: (groups) => previewLayout(frameRef.current, groups),
				previewScroll: () => frameRef.current?.contentWindow?.scrollY ?? 0,
				setPreviewScroll: (y) => {
					const win = frameRef.current?.contentWindow;
					if (!win) return 0;
					win.scrollTo({ top: y, behavior: 'auto' });
					return win.scrollY;
				},
				markPages: (pages) => markPreviewPages(frameRef.current, pages),
				show: (page, opts) => showPageRef.current(page, opts),
				editing: () => viewRef.current === 'edit',
				active: () => viewRef.current === 'edit' && !previewCollapsedRef.current,
				// A phone shows one pane at a time; a pick that placed a caret in a hidden editor would only
				// surprise the reader later.
				canPick: () => (document.getElementById('editor-host')?.getClientRects().length ?? 0) > 0,
				now: () => performance.now(),
				raf: (cb) => requestAnimationFrame(cb),
				cancelRaf: (id) => cancelAnimationFrame(id),
			};
			const { hub: made, sync } = createPlaygroundFocus(ports);
			syncRef.current = sync;
			off = () => sync.destroy();
			// Everything that happened before this arrived: the editor's text and caret, and the last render.
			const ed = editorRef.current;
			if (ed && viewRef.current === 'edit') {
				sync.edited(ed.getValue());
				sync.selected({ ...ed.getCaret(), line: '', user: false });
			}
			if (lastRenderedSourceRef.current != null) sync.rendered(lastRenderedSourceRef.current, lastIndexRef.current, true);
			setHub(made);
		}).catch((err) => {
			// A chunk that fails to load (offline, a deploy in between) leaves the Playground as it was before the focus:
			// the editor and preview work, only the sync and the slide map stay off.
			console.warn('[playground] the focus sync did not load', err);
		});
		return () => {
			dead = true;
			off?.();
			syncRef.current = null;
		};
	}, []);
	// Back in Edit the editor's text is the deck again; Explore may have been showing a gallery or a plan.
	React.useEffect(() => {
		if (view !== 'edit') return;
		const text = editorRef.current?.getValue();
		if (text !== undefined) syncRef.current?.edited(text);
	}, [view]);
	const onEditorScroll = React.useCallback(() => syncRef.current?.editorScrolled(), []);
	const onEditorSelection = React.useCallback((at: { head: number; anchor: number; line: string; user: boolean }) => syncRef.current?.selected(at), []);
	// A click on a slide in the preview is a pick: the caret goes to the end of its title and the editor frames it.
	const onFrameClick = React.useCallback((e: MouseEvent) => {
		if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		const target = e.target as Element | null;
		// A control inside a slide keeps its own meaning, and a drag-select is not a pick.
		if (!target?.closest || target.closest('a[href], button, input, select, textarea, summary, video, audio, [contenteditable], [data-no-pick]')) return;
		if (!frameRef.current?.contentWindow?.getSelection()?.isCollapsed) return;
		const secs = frameRef.current.contentDocument?.querySelectorAll('.feybon > section, .feybon > div[data-lv-ph]');
		const hit = target.closest('.feybon > section, .feybon > div[data-lv-ph]');
		const page = hit && secs ? Array.prototype.indexOf.call(secs, hit) : -1;
		// In Explore a click only names a slide: it moves the caret when the reader goes back to Edit.
		if (page >= 0 && viewRef.current === 'read') {
			syncRef.current?.exploreClicked(page);
			return;
		}
		// Not a touch: a touch pick would raise the software keyboard.
		if (page >= 0) syncRef.current?.picked(page, { grab: ((e as PointerEvent).pointerType ?? (window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'mouse')) !== 'touch' });
	}, []);

	// ── The render loop (wraps the engine; never reimplements it) ───────────────
	const render = React.useCallback(
		async (fresh: boolean) => {
			const frame = frameRef.current;
			if (!frame) return;
			if (previewCollapsedRef.current) {
				if (fresh) freshWhileCollapsedRef.current = true;
				setStatusLine('Preview collapsed — render deferred.');
				return;
			}
			const engine = engineRef.current;
			if (!engine.ready()) {
				setStatusLine('Loading engine…');
				// SINGLE pending retry: clear any prior one first. The frame scheduler is a
				// separate concurrency domain from timerRef now, so without this a keystroke
				// during engine load would orphan the previous retry and let N timers fire
				// concurrent renders the moment the engine readies (flash/thrash + a possible
				// previewState mismatch). One timer, always.
				if (timerRef.current) clearTimeout(timerRef.current);
				timerRef.current = setTimeout(() => render(fresh), 60);
				return;
			}
			const root = document.documentElement;
			const rawPalette = root.getAttribute('data-palette') || 'cuoio';
			// Self-heal a stale persisted palette: `feybon-docs-palette` (seeded onto
			// data-palette pre-hydration) can hold a theme that no longer exists — a
			// renamed/retired palette from an earlier session. Its theme CSS 404s and
			// the render fails, blanking the preview (the "blank in my browser, fine in
			// private browsing" report; the error status is hidden on the mobile layout).
			// Fall back to a registered palette and rewrite the stored value so it heals
			// instead of failing every render.
			const palette = sanitizePalette(rawPalette, palettes);
			if (palette !== rawPalette) {
				root.setAttribute('data-palette', palette);
				try {
					localStorage.setItem('feybon-docs-palette', palette);
				} catch {
					/* private mode */
				}
			}
			const mode = root.getAttribute('data-mode') === 'dark' ? 'dark' : 'light';
			// "Rendering…" only for a render a person can WAIT on. A keystroke's render lands in
			// a frame or two, and flipping the line to "Rendering…" and back on every one of them
			// made the toolbar text flicker (and shift, the two strings differ in width) while
			// the author typed — and cost two extra React commits of this whole surface per key.
			const slowStatus = setTimeout(() => setStatusLine('Rendering…'), 300);
			// Explore renders the walk deck; Edit renders the draft. Ref-read so the
			// render loop sees a mode/walk change the moment it commits.
			const src = viewRef.current === 'read' && exploreSourceRef.current != null ? exploreSourceRef.current : getSource();
			// The walk THIS render was made for, when Explore asked for it. Only such a render may spend Explore's target
			// (below). A render started in Edit and resolving after the switch, or one the frame scheduler started after
			// the switch but before the warm-up walk landed, has no walk to aim the target at: it was spent on nothing and
			// Explore opened on slide 1 (playground-tab-switch.spec.ts, the warm-up cell, 1 to 2 runs in 10 on WebKit).
			const walkForRead = viewRef.current === 'read' ? walkRef.current : null;
			// THE NEWCOMER BAKE (playground.astro): the page may have loaded the document this very
			// render would write. The first render adopts it — takes over the render state baked
			// into it — and renders as an ordinary patch against that, so a current bake changes
			// nothing and a stale one is patched or restyled in place. A bake that does not match
			// this deck is dropped, and its reveal flag with it, before a new document is written.
			let state = previewStateRef.current;
			let isFresh = fresh;
			if (!(state as { writeId?: number }).writeId && root.hasAttribute('data-pg-bake')) {
				const baked = adoptBake(frame, src);
				if (baked) {
					state = baked;
					isFresh = false;
					window.FeybonDeckPreview?.attachVirtual?.(frame, () => previewStateRef.current, onVirtualChange);
				} else root.removeAttribute('data-pg-bake');
			}
			const epoch = mountEpochRef.current;
			const r = await engine.renderInto(frame, src, palette, mode, state, isFresh).finally(() => clearTimeout(slowStatus));
			if (epoch !== mountEpochRef.current) return;
			if (r.status === 'pending') {
				// Single pending retry (see the !engine.ready() note above).
				if (timerRef.current) clearTimeout(timerRef.current);
				timerRef.current = setTimeout(() => render(fresh), 60);
			} else if (r.status === 'error') {
				setStatusLine(r.message, true);
				// A cover with nothing coming to lift it would hide the old document for nothing.
				openOnPendingRef.current = false;
				realignPendingRef.current = false;
				exploreFlatRef.current = -1;
				frame.parentElement?.classList.add('is-live');
				frame.parentElement?.removeAttribute('data-hold');
			} else {
				previewStateRef.current = r.state;
				lastGeomRef.current = r.geom;
				lastIndexRef.current = r.index;
				lastRenderedSourceRef.current = src;
				syncRef.current?.rendered(src, r.index, r.patched === true);
				if (mapOnRef.current) setMapRendered({ source: src, key: ++mapKeyRef.current });
				// A document of the app's own replaced the bake: from here the frame shows only
				// once `is-live` says it has fitted.
				if (!r.patched) root.removeAttribute('data-pg-bake');
				if (!r.patched) anchorRef.current = r.anchor ?? null;
				// A patch can change the slide count or restyle every slide; re-fit the virtual
				// window to the scroll position (a full write does this on load, in onFrameLoad).
				else if (window.FeybonDeckPreview?.syncVirtual?.(frame, r.state)) onVirtualChange();
				// Record the source THIS frame renders, so a capture stamps the snapshot's
				// identity from the bytes actually on screen (see lastRenderedEditSrcRef).
				if (viewRef.current === 'edit') lastRenderedEditSrcRef.current = src;
				lastRenderStatusRef.current = `Rendered ${r.count} ${r.count === 1 ? 'slide' : 'slides'}.`;
				setStatusLine(lastRenderStatusRef.current);
				// A full-deck walk learns its slide count from the render itself
				// (no plan exists for authored gallery decks — slide-index positions).
				const w = walkRef.current;
				if (viewRef.current === 'read' && w?.kind === 'deck' && w.count !== r.count) {
					// The ref too, now: opening on the caret's slide (below) can come before React commits, and wrote the old
					// count of 0 back. The bar then stayed without a position.
					const counted: Walk = { ...w, index: Math.min(w.index, Math.max(0, r.count - 1)), count: r.count };
					walkRef.current = counted;
					setWalk(counted);
				}
				// Land the walk position ONCE THE FRAME'S GEOMETRY HAS SETTLED, not here: at
				// this point the in-iframe FIT agent has not rescaled the deck, and a scroll
				// written against pre-FIT offsets is thrown away when it does (#2124).
				bindDeckInputRef.current();
				if (viewRef.current === 'read') landWalkRef.current();
				// Explore was opened from Edit: open it on the slide the caret is in, once the render says which page that
				// is. The target is spent by the first render of Explore, whatever kind of walk it shows.
				const openOn = exploreFlatRef.current;
				const targetWaits = openOn >= 0 && viewRef.current === 'read';
				if (targetWaits && walkForRead !== null && walkRef.current !== null) {
					exploreFlatRef.current = -1;
					const opened = exploreSourceRef.current;
					void (async () => {
						try {
							const ix = await r.index?.();
							if (!ix) return;
							const { pageOfFlat } = await import('@/lib/rendered-index');
							const page = pageOfFlat(ix, openOn);
							const cur = walkRef.current;
							const f = frameRef.current;
							// Another deck picked meanwhile opens on its own first slide.
							if (page < 0 || viewRef.current !== 'read' || exploreSourceRef.current !== opened || !cur || !f) return;
							// A deck walk's index is the page; a plan walk's is the slide group that page belongs to.
							let at = page;
							if (cur.kind === 'plan') {
								const el = walkUnits(f, false)[page]?.[0];
								at = el ? walkUnits(f, true).findIndex((u) => u.includes(el)) : -1;
							}
							if (at < 0 || at === cur.index) return;
							const moved: Walk = { ...cur, index: at };
							walkRef.current = moved;
							setWalk(moved);
							landWalkRef.current();
						} finally {
							// The walk points at its slide now (or never will): the reveal may go ahead.
							openOnPendingRef.current = false;
						}
					})();
				} else if (!targetWaits) openOnPendingRef.current = false;
				// A render that lands after the reader has gone back to Edit must not leave Explore's target behind.
				if (viewRef.current !== 'read') exploreFlatRef.current = -1;
				// Go live only once the slides are actually revealed — NOT at srcdoc-set —
				// so the skeleton / instant-shell covers the FIT window instead of the iframe
				// flashing its opaque black body. This adds `is-live` (CSS reveals #preview +
				// drops the skeleton) and dismisses the shell when the frame is ready.
				markLiveWhenSlidesVisible(frame);
				// One capture after the first render (async chart/mermaid draws settle), so the
				// NEXT cold load has this slide to replay; ref-indirected past the capture
				// callback's TDZ. Its clock starts at the REVEAL, not the render: a capture
				// refuses a slide the FIT agent has not scaled, and on a slow machine a fixed
				// window after the render could close before the reveal, storing nothing until
				// the tab hid (the reload smoke test's 40 s timeout). It retries until a snapshot
				// lands or 45 s pass, and then says which check refused it.
				if (!firstCaptureDoneRef.current) {
					firstCaptureDoneRef.current = true;
					const wrap = frame.parentElement;
					const until = Date.now() + 45_000;
					let why = 'the slides never went live';
					const attempt = () => {
						if (Date.now() > until) { console.warn(`[playground] no first-slide snapshot stored: ${why}`); return; }
						if (wrap && !wrap.classList.contains('is-live')) { setTimeout(attempt, 500); return; }
						const got = captureFirstSlideRef.current();
						if (got === true) return;
						why = got;
						setTimeout(attempt, 1500);
					};
					setTimeout(attempt, 1500);
				}
				// Re-bind the hover layer to the (possibly new) iframe document.
				chartDetailRef.current?.rebind();
				// Re-install the parent-hosted video playback bridge on the (possibly new) frame.
				videoOverlayRef.current?.rebind();
				collageOverlayRef.current?.rebind();
				// Re-sync the live hosts on the (possibly new) frame document.
				liveHostsRef.current?.sync();
				// Re-apply the debug overlay: a section PATCH keeps the doc live but swaps
				// the <section> nodes the chips were bound to, so the agent must redraw.
				// (A full srcdoc write reloads → onFrameLoad handles that; this no-ops
				// until the fresh doc is ready.)
				applyDebug(frame, { force: forceRef.current });
				// Report the regime to the frame scheduler: a full srcdoc write (!patched)
				// is HEAVY → the next edit coalesces; a section patch is cheap → next-frame.
				return { heavy: !r.patched };
			}
		},
		[getSource, setStatusLine, palettes, markLiveWhenSlidesVisible, onVirtualChange],
	);

	// Latest render closure — the frame scheduler reaches it via this ref so it always
	// renders CURRENT state without re-creating the scheduler on every edit.
	const renderRef = React.useRef(render);
	renderRef.current = render;

	// ── Instant-shell capture (mirrors StudioShell.captureLastSlide) ─────────────
	// Snapshot the FIRST section of the live filmstrip so the NEXT cold load paints it
	// pre-hydration (killing the white→black→slides flash). Captured on leave (pagehide /
	// tab-hide) and once shortly after the first render — never per-keystroke.
	//
	// EDIT-VIEW ONLY. The preview shows the draft in Edit, but a gallery/plan deck in
	// Explore — which has no stable draft-source identity, so replaying it could flash
	// the WRONG deck. So capture (and, in playground.astro, replay) only when the draft
	// is on screen, keyed by a hash of the RENDERED source. Explore/newcomer cold loads
	// fall back to the (now dark) loading skeleton.
	const captureFirstSlide = React.useCallback((): true | string => {
		try {
			if (viewRef.current !== 'edit') return 'not the edit view';
			const fr = frameRef.current;
			if (!fr) return 'no preview frame';
			// Dedupe back-to-back captures: pagehide + visibilitychange both fire on a
			// mobile nav, and the post-first-render timer can overlap. Only a capture of the
			// SAME box is a duplicate: the replay paints only into the box a snapshot was
			// measured in, so a pane resized since the last capture (a dragged divider) needs a
			// new one. Keyed on time alone, a reload within 500 ms of the first capture kept the
			// pre-drag snapshot and the next load painted nothing (the studio-smoke flake,
			// run 40727236903's trace; engineering/gotchas/ci.md).
			const now = Date.now();
			const wrapBox = fr.parentElement;
			const boxKey = wrapBox ? `${wrapBox.clientWidth}x${wrapBox.clientHeight}` : '';
			const last = lastPgCaptureRef.current;
			if (now - last.t < 500 && last.box === boxKey) return 'a capture ran under 500 ms ago';
			// Stamp the identity from the source that produced THIS frame, not the live
			// SOURCE_KEY (which races ahead of the async render on every keystroke). Null →
			// no Edit render has landed yet → nothing trustworthy to snapshot; skip.
			const renderedSrc = lastRenderedEditSrcRef.current;
			if (renderedSrc == null) return 'no edit render has landed';
			lastPgCaptureRef.current = { t: now, box: boxKey };
			const root = document.documentElement;
			// captureFirstSectionFromFrame sanitizes at the chokepoint (#22) before the HTML
			// can be stored + replayed into the top document — nothing to do here.
			const snap = captureFirstSectionFromFrame(fr, {
				w: lastGeomRef.current.w,
				h: lastGeomRef.current.h,
				// The box the replay paints into — `.pg-preview-wrap`, the instant-shell's offset
				// parent. Given it, the capture records WHERE the live slide sits inside it, so the
				// next load's cached slide lands on the pixels the filmstrip is about to use rather
				// than on a second guess at the filmstrip's own geometry (#1563).
				box: fr.parentElement,
				palette: root.getAttribute('data-palette') || 'cuoio',
				mode: root.getAttribute('data-mode') === 'dark' ? 'dark' : 'light',
				// Hash the RENDERED source (matches the captured html). The replay recomputes
				// fp(SOURCE_KEY) next load; if the user edited after this render, the hashes
				// differ → it refuses and shows the skeleton, never a stale/wrong-deck flash.
				srcHash: fingerprint(renderedSrc),
				themeUrlBase: themeBase,
				ts: now,
			});
			// A slide it could not capture is worth another try; one captured but too large to
			// store is not (it will be as large next time).
			if (!snap) return 'the capture refused the slide (unfitted, a placeholder, or no CSS)';
			// Too large to store is not retried, but it is SAID: the next CSS change that pushes the
			// default deck past the cap otherwise shows up only as a first-paint test timing out.
			if (!savePlaygroundSnapshot(snap)) console.warn(`[playground] first-slide snapshot not stored (${JSON.stringify(snap).length} units, cap MAX_UNITS ${MAX_UNITS}; or storage refused it) — snapshot-cache.js`);
			return true;
		} catch (e) {
			/* best-effort — a failed capture just means the next visit uses the skeleton */
			return `the capture threw: ${String(e).slice(0, 80)}`;
		}
	}, [themeBase]);
	captureFirstSlideRef.current = captureFirstSlide;
	React.useEffect(() => {
		const onHide = () => {
			if (document.visibilityState === 'hidden') captureFirstSlide();
		};
		window.addEventListener('pagehide', captureFirstSlide);
		document.addEventListener('visibilitychange', onHide);
		return () => {
			window.removeEventListener('pagehide', captureFirstSlide);
			document.removeEventListener('visibilitychange', onHide);
		};
	}, [captureFirstSlide]);

	// Adaptive frame-aligned scheduler (Playground-owned) — replaces the fixed 220ms
	// trailing debounce with a render loop that fires a cheap patch on the next frame
	// (instant live typing) and coalesces a heavy full write on a short timer. Created
	// once; drives render(false), the edit/patch path.
	const schedulerRef = React.useRef<ReturnType<typeof createFrameScheduler> | null>(null);
	if (!schedulerRef.current) {
		schedulerRef.current = createFrameScheduler({ render: () => renderRef.current(false) });
	}
	React.useEffect(
		() => () => {
			mountEpochRef.current += 1;
			schedulerRef.current?.dispose();
		},
		[],
	);

	const scheduleRender = React.useCallback(() => {
		schedulerRef.current?.schedule();
	}, []);

	// freshRender resets the iframe (explicit deck swaps); render(false) patches.
	const freshRender = React.useCallback(() => {
		// A deck swap sets the editor source programmatically, and CodeMirror's
		// setValue dispatches synchronously — firing onChange → onEdit →
		// scheduleRender, which queues a frame-scheduled patch render. That pending
		// render races THIS authoritative fresh render: on a slow connection (or a large
		// deck) the fresh srcdoc has not finished loading when the scheduled render
		// fires, so it re-writes the iframe — a second full srcdoc write that reloads
		// the preview and flashes. Cancel it; the fresh render supersedes any queued
		// patch. (Also clear a pending engine-not-ready retry on timerRef.)
		schedulerRef.current?.cancel();
		if (timerRef.current) clearTimeout(timerRef.current);
		previewStateRef.current = { ...previewStateRef.current, frameSig: '' };
		render(true);
	}, [render]);

	// ── Resizable/collapsible split (2026-07-19 shadcn/react-resizable-panels) ──
	// Active only above the tab breakpoint — the SAME media string as
	// playground.css's single-pane block, so CSS and JS can't disagree about who
	// owns layout. Below it, the Edit/Preview tabs are the sole authority and the
	// group is `disabled` (the CSS flattens its flex row to one stacked column).
	// A phone held sideways has one pane too, the slide, though it can be wider than the breakpoint.
	const [splitActive, setSplitActive] = React.useState(true);
	// The slide map: beside the preview on a wide window, under it where the panes stack.
	const mapStacked = !splitActive;
	React.useEffect(() => {
		const mql = window.matchMedia(ONE_PANE_QUERY);
		const sync = () => setSplitActive(!mql.matches);
		sync();
		mql.addEventListener('change', sync);
		return () => mql.removeEventListener('change', sync);
	}, []);
	// Explore above the tab breakpoint shows one slide at a time (playground.css sizes the frame
	// to one slide), so the frame's fit agent widens the gap between slides until a centered one
	// shows none of its neighbors. Below it, Explore is a scrolling filmstrip and keeps its gap.
	const stage = useOneSlideStage(view === 'read' && splitActive);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `stage` is the explicit re-fit trigger; the fit agent reads the attribute off the frame.
	React.useEffect(() => {
		// The attribute is already on the frame by the time this runs; re-fit so the gap follows.
		frameRef.current?.contentWindow?.__feybonFit?.();
	}, [stage]);
	// px collapsed-pane rail width (the always-visible restore edge), declared in pg-split.ts.
	const RAIL_W = PG_SPLIT_RAIL;
	// Preview reveal choreography (was useSplit.onExpand): a deck change deferred
	// while collapsed needs a full fresh render; otherwise one re-fit + patch heals
	// the view. Double-rAF so the iframe is laid out + measurable first.
	const onPreviewExpand = React.useCallback(() => {
		// Collapsing squeezed the frame to a rail and scrolled it to the top. In Edit the reader is owed their slide
		// (the editor's), and the frame stays covered until it is there rather than showing slide 1 on the way.
		// A deck swap held back while collapsed opens at the top by design, so it needs neither.
		const owedSlide = viewRef.current === 'edit' && !freshWhileCollapsedRef.current;
		if (owedSlide) {
			realignPendingRef.current = true;
			realignSeqRef.current++;
			coverPreview();
		}
		// Taken with the hold, so a switch in the next two frames stops this settle rather than inheriting it.
		const seq = realignSeqRef.current;
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				const swapped = freshWhileCollapsedRef.current;
				freshWhileCollapsedRef.current = false;
				if (swapped) {
					freshRender();
				} else {
					frameRef.current?.contentWindow?.__feybonFit?.();
					render(false);
					if (owedSlide && seq === realignSeqRef.current) {
						syncRef.current?.expanded();
						settleRealign(true, seq);
						if (frameRef.current) markLiveWhenSlidesVisible(frameRef.current);
					}
				}
			}),
		);
	}, [freshRender, render, coverPreview, settleRealign, markLiveWhenSlidesVisible]);
	// react-resizable-panels split state (shared hook, 2026-07-19). The library
	// owns pointer capture, keyboard/ARIA, double-click reset, and persistence; we
	// own the srcdoc iframe pointer shield + __feybonFit re-fit via the callbacks:
	// onDragStart suspends the in-iframe FIT agent, onDragEnd/onSettle re-fit once.
	const split = useResizableSplit({
		storageKey: PG_SPLIT_KEY,
		active: splitActive,
		defaultRatio: PG_SPLIT_DEFAULTS.editor,
		configKey: 'ep', // the Playground group is always just editor|preview
		// …and those two ids are the storage bucket, so the hook can hand the remembered
		// widths to the library as its starting layout instead of laying out at 46/54 and
		// correcting after. Declared HERE (not derived in the hook) because the only runtime
		// source of the real ids is the mounted group, which is one mount too late.

		// STAYS ON THE LINE, and the kernel's own decision record says why: a CONDITION
		// has no dwell. "Preview collapsed — rendering paused." holds exactly as long as
		// the pane is collapsed, so a 2600ms pill would expire while it was still true
		// and hand the line back to `Rendered 7 slide(s).` over a preview that is doing
		// nothing — the lie the hand-back below was built to prevent, relocated rather
		// than removed. This was briefly moved to a pill and moved straight back.
		onCollapse: (side) => {
			if (side === 'b') syncRef.current?.collapsed();
			setStatusLine(side === 'b' ? 'Preview collapsed — rendering paused.' : 'Editor collapsed.');
		},
		onExpand: (side) => {
			if (side === 'b') {
				onPreviewExpand(); // its render writes a fresh status on the way through
			} else if (lastRenderStatusRef.current) {
				// The editor side renders nothing on expand, so without this the line goes on
				// reading "Editor collapsed." over an open editor — a small lie, but this whole
				// change is about the chrome not making them.
				setStatusLine(lastRenderStatusRef.current);
			}
		},
		onSettle: () => frameRef.current?.contentWindow?.__feybonFit?.(),
		onDragStart: () => frameRef.current?.contentWindow?.__feybonFitSuspend?.(),
		onDragEnd: () => frameRef.current?.contentWindow?.__feybonFitResume?.(),
	});
	// EXPLORE NEVER SHOWS A COLLAPSED PREVIEW. Explore hides the editor, so a preview collapsed
	// in Edit left the whole stage empty ("Preview collapsed — render deferred.") after any
	// route into Explore: a layout pick, a gallery load, the Explore tab. One rule here
	// covers every route; the expand runs the render the collapse deferred.
	React.useEffect(() => {
		if (view === 'read' && splitActive && split.collapsed === 'b') split.expand('b');
	}, [view, splitActive, split.collapsed, split.expand]);
	// Mirror synchronously each render (the forceRef pattern above): the render
	// loop must see the collapse the moment React commits it. Below the tab
	// breakpoint the retained collapse is inert — the tabs own visibility.
	previewCollapsedRef.current = splitActive && split.collapsed === 'b';
	// Re-entering the split regime (iPad rotate back above 820px) re-fits the
	// preview against its new width (no-op before the engine loads / empty frame).
	React.useEffect(() => {
		if (splitActive) frameRef.current?.contentWindow?.__feybonFit?.();
	}, [splitActive]);

	// Collapse via a header glyph: if focus was inside the now-inert pane it would
	// drop to <body>; hand it to the always-visible rail instead.
	const collapseFromHeader = React.useCallback(
		(side: 'a' | 'b') => {
			split.collapse(side);
			// Double rAF: the rail is display:none until React commits the collapse
			// (onResize→isCollapsed()→setState), so one frame can beat the reveal and
			// focus a hidden element (dropping focus to <body>). Two frames clear the commit.
			requestAnimationFrame(() =>
				requestAnimationFrame(() => {
					document.querySelector<HTMLButtonElement>(`.pg-split [data-slot='split-rail'][data-side='${side}']`)?.focus();
				}),
			);
		},
		[split.collapse],
	);

	// Mount the parent-hosted chart-interact layer over the preview iframe once,
	// for the component's lifetime (render() calls rebind() after each paint).
	// biome-ignore lint/correctness/useExhaustiveDependencies: intentionally mount-once; getSource is a stable ref-reader called live inside getDeckMotion (adding it as a dep would not change behavior and re-running would tear down the parent-hosted layers).
	React.useEffect(() => {
		const frame = frameRef.current;
		const stage = frame?.parentElement;
		if (!frame || !stage) return;
		// The chart-detail layer self-mounts as a component (ChartDetailLayer, in the tree below) —
		// no manual createChartInteract here anymore. The video bridge and the live hosts stay parent-mounted.
		// Parent-hosted video playback: plays an embedded clip OVER the preview poster
		// (never an iframe inside the slide — #22 + the iOS scaled-iframe traps).
		const vo = createVideoOverlay({ getFrame: () => frameRef.current ?? frame });
		videoOverlayRef.current = vo;
		// Parent-hosted collage lightbox: a click on a collage tile enlarges the photo over the preview.
		const co = createCollageOverlay({ getFrame: () => frameRef.current ?? frame });
		collageOverlayRef.current = co;
		// The plugins' live hosts (lib/frame-hosts.ts), run from this page over the live preview. They read
		// the deck's front matter live from the editor, so the Playground's own Deck Settings (Motion, for
		// one) reach this surface too. Eager: the Playground's first paint may already move, so each host
		// starts loading its heavy half now rather than on the first slide that asks.
		const as = createFrameHosts(() => frameRef.current ?? frame, getSource, { eager: true });
		liveHostsRef.current = as;
		return () => {
			vo.destroy();
			videoOverlayRef.current = null;
			co.destroy();
			collageOverlayRef.current = null;
			as.dispose();
			liveHostsRef.current = null;
		};
	}, []);

	// ── Picker sync (reflect what the editor holds — honestly) ──────────────────
	// The clear case is real: detect→null empties draftLayout so the picker
	// shows the truth instead of the last component it happened to see. It NEVER
	// writes the persisted pointer. The Variant select snaps only when the
	// `_class` token line actually changed — a keystroke in a body paragraph can
	// no longer reset a user-chosen variant to 'default'.
	const syncPickers = React.useCallback(() => {
		const src = getSource();
		const det = detectLayout(catalog, src);
		setDraftLayout(det ? det.name : '');
		const line = classTokenLine(src);
		if (lastClassLineRef.current !== line) {
			lastClassLineRef.current = line;
		}
	}, [catalog, getSource]);
	// The class reader loads on demand (playground-controller.ts `loadClassReader`): sync once more when it is here. Until it
	// is, the picker stays `pending` (it shows nothing) rather than "<name> (draft differs)", a claim made on no information
	// (#1563's rule). A failed load (offline, a chunk gone after a deploy) is logged and leaves the picker pending; the next
	// mount or Reset tries again, because a rejected load is not cached.
	const [classReaderReady, setClassReaderReady] = React.useState(false);
	React.useEffect(() => {
		let live = true;
		loadClassReader().then(
			() => {
				if (!live) return;
				setClassReaderReady(true);
				syncPickers();
			},
			(err) => console.warn('playground: the class reader did not load; the layout picker stays empty', err),
		);
		return () => {
			live = false;
		};
	}, [syncPickers]);

	// ── Draft protection: backup + undo toast (decision §4, invariant I2) ───────
	const showToast = React.useCallback((msg: string, undo: boolean) => {
		// The ACTION kind when it offers Undo, the STATUS kind when it does not — the
		// distinction the kernel exists to carry, and the reason the dwell is no longer
		// spelled here (`lib/notify.ts` owns it, unified across both apps).
		if (undo) notifyAction(msg, { label: 'Undo', onClick: () => undoRestoreRef.current() });
		else notify(msg);
	}, []);
	const recordInsert = React.useCallback((md: string) => {
		try {
			localStorage.setItem(INSERTED_HASH_KEY, fingerprint(md));
		} catch {
			/* private mode */
		}
	}, []);
	const draftIsPristine = React.useCallback(() => {
		try {
			return isPristine(getSource(), localStorage.getItem(INSERTED_HASH_KEY));
		} catch {
			return false;
		}
	}, [getSource]);
	/**
	 * Park the current draft before a programmatic overwrite; offer undo.
	 *
	 * Returns whether it SPOKE, so a caller that would otherwise add its own
	 * confirmation can stay quiet. That used to be invisible: Sonner's collapsed stack
	 * showed only the front pill, so the handoff's two near-identical sentences —
	 * "Loaded the deck from X — your previous draft is backed up." and "Loaded the deck
	 * handed off from X." — were never on screen together to be read as the repetition
	 * they are. Expanding the stack made it plain.
	 */
	const backupDraft = React.useCallback(
		(why: string) => {
			if (draftIsPristine()) return false;
			try {
				localStorage.setItem(BACKUP_KEY, getSource());
				showToast(`${why} — your previous draft is backed up.`, true);
				return true;
			} catch {
				/* private mode: nothing to park into */
				return false;
			}
		},
		[draftIsPristine, getSource, showToast],
	);

	// ── Edit handler: persist, sync pickers, debounced patch render ─────────────
	// The version bump re-renders this whole surface (the toolbar, both sheets, the split) to
	// refresh two things that only matter once the author pauses — the Deck settings cue and
	// the Reset arm. Bumping it on every keystroke was a React commit of all of that per key,
	// on top of the preview's own render. Trailing, so a burst of typing costs one commit.
	const versionTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	React.useEffect(
		() => () => {
			if (versionTimerRef.current) clearTimeout(versionTimerRef.current);
		},
		[],
	);
	const onEdit = React.useCallback(
		(value?: string, span?: EditSpan) => {
		if (value !== undefined) syncRef.current?.edited(value, span);
		saveSource();
		if (versionTimerRef.current) clearTimeout(versionTimerRef.current);
		versionTimerRef.current = setTimeout(() => {
			versionTimerRef.current = null;
			setSourceVersion((v) => v + 1);
		}, 250);
		syncPickers();
		scheduleRender();
		},
		[saveSource, syncPickers, scheduleRender],
	);

	// ── Editor ready: restore persisted source, then first render ───────────────
	const onEditorReady = React.useCallback(
		(adapter: EditorAdapter) => {
			editorRef.current = adapter;
			try {
				const saved = localStorage.getItem(SOURCE_KEY);
				if (saved != null) adapter.setValue(saved);
				else {
					// First visit: the starter is a programmatic insert too — record its
					// fingerprint so it reads as pristine and a handoff can auto-apply.
					localStorage.setItem(INSERTED_HASH_KEY, fingerprint(adapter.getValue()));
				}
			} catch {
				/* private mode */
			}
			// A reload of the same deck puts the caret back where it was left (saved by the focus module, on Fuoco's idle
			// lane). A caret the reader has already moved, or a different text, is left alone.
			void import('@/lib/playground-focus').then(({ savedCaret }) => {
				if (viewRef.current !== 'edit' || adapter.getCaret().head !== 0) return;
				const at = savedCaret(adapter.getValue());
				if (at) adapter.revealSlide({ from: at, to: at, caret: at, frame: true, grab: false });
			});
			syncRef.current?.edited(adapter.getValue());
			// Where the caret opens is a place too: the band marks its slide from the start.
			syncRef.current?.selected({ ...adapter.getCaret(), line: '', user: false });
			syncPickers();
			setSourceVersion((v) => v + 1);
			// An arriving handoff supersedes the restored draft when pristine; when
			// not, it parks and the restored draft renders untouched. (Ref-indirected:
			// the consumer is defined below with applyDeck, after this callback.)
			consumeHandoffRef.current();
			render(false);
		},
		[syncPickers, render],
	);

	// ── Deck swaps (pick / variant / gallery / scaffold) ────────────────────────
	const applyDeck = React.useCallback(
		(md: string, opts?: { toPreview?: boolean }) => {
			// RE-POINT THE WALK FIRST, because this deck is not the plan's any more.
			//
			// A plan walk counts a component GALLERY's slides and names them by kind. Every
			// route into this function replaces the deck with something else — a component's
			// one-slide sample, a reset, an undo, a handoff — so the moment it runs, a plan
			// walk is describing a deck nobody is looking at. `setViewMode` already re-points
			// on the Explore→Edit→Explore transition; this is the SAME rule at the choke point
			// every replacement passes through, which is where it should have been.
			//
			// Reported from a real iPhone, and reproduced on the deployed preview: pick a
			// component in EDIT, where `toPreview` flips the phone's single pane to the deck,
			// and the surface showed ONE slide under a bar reading "1 / 12" with a dead Step
			// list. The `setViewMode` copy could not catch it — nothing had changed view. Same
			// defect this branch exists to remove, one path further out (#2124).
			//
			// `label: 'draft'` and `count: 0` are the `deck` shape: it learns its count from
			// the render, the Step list correctly has nothing to offer, and the URL sync drops
			// `?c=`/`?s=` because they no longer describe the screen.
			if (walkRef.current?.kind === 'plan') {
				const w: Walk = { kind: 'deck', label: 'draft', index: 0, count: 0 };
				setWalk(w);
				walkRef.current = w;
				setWalkNotice(null);
			}
			planBeforeTurnRef.current = null; // turning back must not bring that plan to this deck either
			setSource(md);
			if (turnedFromEditRef.current) exploreSourceRef.current = md; // the turned phone shows the editor's deck
			saveSource();
			setSourceVersion((v) => v + 1);
			syncPickers();
			if (opts?.toPreview) {
				setPane('preview');
				// Reveal the preview pane SYNCHRONOUSLY (not only via the React effect,
				// which runs after commit) so `freshRender` below writes the srcdoc into a
				// laid-out, non-zero-width iframe. On the mobile single-pane layout the
				// inactive pane is display:none: if the deck is rendered while the pane is
				// still hidden, the in-iframe FIT agent measures a 0-width box and iOS
				// Safari never reveals it (unlike Chrome, which recovers via ResizeObserver).
				// This mirrors the Drawing Board's setPane, which sets data-pane THEN renders.
				document.body.setAttribute('data-pane', 'preview');
				// `toPreview` is INTENT — "ensure the preview is visible" — and above
				// the tab breakpoint the collapsed-pane analog is the split. Expanding
				// is a no-op when the preview is already open; when it was collapsed,
				// the freshRender below defers (render-skip) and the expand's onExpand
				// runs the one authoritative render into a laid-out pane. Without this,
				// a component/gallery pick with the preview collapsed would report
				// "Rendered N slide(s)" over a blank screen.
				split.expand('b');
			}
			freshRender();
		},
		[setSource, saveSource, syncPickers, freshRender, split.expand],
	);

	// Picking a component / variant swaps the deck AND switches to Preview, the same
	// as a gallery load (applyDeck's `toPreview`). Without it, on the mobile single-
	// pane layout the pick renders into the still-hidden (display:none, zero-width)
	// Edit pane, so the deck scales against a 0-width iframe and the FIT gate leaves
	// it blank until you manually toggle to Preview — and even then the reveal races
	// a browser-dependent ResizeObserver (blank on iOS Safari). Auto-switching routes
	// the pick through the same proven reveal path galleries already use.
	const onPickLayout = React.useCallback(
		(name: string) => {
			if (!catalog[name]) return;
			stayInExplore(turnedFromEditRef);
			pickLeftEditRef.current = false;
			exploreFlatRef.current = -1; // the caret's slide is of the deck before
			// A PICK IS A BROWSE ACTION, IN BOTH MODES — it shows you that component. Reported
			// from a real iPhone as the surprise it was: the same tap walked the component's
			// twelve-slide GALLERY in Explore and loaded its one-slide SAMPLE in Edit, and on a
			// phone both flip the single pane to the deck, so the two were indistinguishable
			// until you counted slides. One control, two meanings, chosen by a mode the phone
			// barely surfaces.
			//
			// SO EDIT SWITCHES TO EXPLORE. The route back is the one the surface already
			// documents: the pencil opens whatever deck you are looking at, so pick-then-pencil
			// edits the gallery you just chose.
			//
			// STATED PRECISELY, because the tempting claim is slightly false: the pick no longer
			// WRITES THE DRAFT ITSELF, but the pencil back into Edit still loads the deck on
			// screen over it (see `setViewMode`). So the replacement happens one control later,
			// by a control that says it opens the deck — instead of by a control that says
			// "pick a component". That is a legibility win, not a preservation guarantee.
			//
			// WHY NOT LOAD THE GALLERY INTO THE EDITOR INSTEAD — that was tried first, and it
			// fights the model rather than fitting it. `draftLayout` is DERIVED by detecting
			// the component from the source, and detection reads the first slide, which on a
			// gallery is the gallery's own title slide. So the picker renamed itself "title",
			// and applying the explicit pick last fixed it only until a reload re-derived the
			// label from the stored draft — `playground-state.spec.ts` caught exactly that.
			// The label, the Reset target and the pristine-draft check all assume the draft is
			// ONE component's markdown. Switching the surface keeps that assumption true.
			//
			// SWITCHED INLINE, not through `setViewMode`, for the reason `onLoadGallery` gives
			// three lines further down: its Edit→read save-back would render the editor's
			// content first and then the gallery over it — a flash of the wrong deck.
			if (viewRef.current !== 'read') {
				viewRef.current = 'read';
				setView('read');
				try {
					localStorage.setItem(VIEW_KEY, 'read');
				} catch {
					/* private mode */
				}
				document.body.setAttribute('data-view', 'read');
				setPane('preview');
				document.body.setAttribute('data-pane', 'preview');
			}
			// A pick is `toPreview` intent, as in `applyDeck`: a preview the author collapsed in
			// Edit would otherwise defer the walk's render, and Explore would show the previous
			// deck under the new layout's name. A no-op when the preview is already open; when
			// it was collapsed, the expand's `onExpand` runs the one deferred render.
			split.expand('b');
			// THE PICK IS REMEMBERED WHEN IT IS MADE, not when its plan lands. The walk below fetches the component's plan,
			// and until it resolves the picker went on naming the component before, and a reload in that window forgot the
			// pick (playground-state.spec.ts:52, red under load on a phone). The pointer changes only on a pick, so the pick
			// is the moment to write it; a plan that lands after a newer pick still returns before it writes anything. A
			// plan that fails to load puts the previous pointer back, so the picker never names a component nobody is reading.
			// What goes back is the component last SETTLED (`settledRef`), not the pointer as last written: an earlier pick
			// whose plan has not landed already moved the pointer to a component nobody is reading.
			const revertTo = settledRef.current;
			rememberLayout(name);
			void startWalkRef.current(name, null, { revertTo });
		},
		[catalog, split.expand, rememberLayout],
	);

	// Open a deck's source in Explore. Shared by the curated decks (looked up in the page's props)
	// and the examples (fetched on demand), so both land the same way.
	const openGalleryDeck = React.useCallback(
		(id: string, src: string) => {
			stayInExplore(turnedFromEditRef);
			exploreFlatRef.current = -1; // the caret's slide is of the deck before
			// A gallery is a deck to explore — walk it in place (slide-index
			// positions; no plan exists for authored decks). Always land in Explore,
			// so loading one from Edit flips to the rendered view and the mode/pane
			// stay in sync. Switch the surface inline (NOT setViewMode, whose Edit→read
			// save-back would overwrite this gallery with the editor's content).
			const w: Walk = { kind: 'deck', label: id, index: 0, count: 0 };
			setWalk(w);
			walkRef.current = w;
			setWalkNotice(null);
			exploreSourceRef.current = src;
			// The frame still shows the deck before. No landing or scroll of that one may say where this one is.
			landEpochRef.current++;
			bandSigRef.current = 'another deck';
			viewRef.current = 'read';
			setView('read');
			try {
				localStorage.setItem(VIEW_KEY, 'read');
			} catch {
				/* private mode */
			}
			document.body.setAttribute('data-view', 'read');
			setPane('preview');
			document.body.setAttribute('data-pane', 'preview');
			split.expand('b'); // the same `toPreview` intent as a layout pick
			freshRender();
			requestAnimationFrame(() => frameRef.current?.contentWindow?.__feybonFit?.());
		},
		[freshRender, split.expand],
	);

	// Bumped by EVERY pick that replaces the explored deck (curated deck, example, component), so a
	// slow example fetch that resolves after a later pick cannot replace what the reader chose next.
	const deckPickSeqRef = React.useRef(0);
	/** The walk warming up behind the editor at boot, while its plan is on the wire (null once it lands). */
	const warmWalkRef = React.useRef<Promise<boolean> | null>(null);
	/** Counts the switches to Explore that wait on that warm-up, so only the newest one lands. */
	const warmWaitRef = React.useRef(0);
	// A curated deck and an example are both static files under `galleriesBase`, fetched when chosen
	// (`loadDeck`, below); the route's props carry only their id, label and slide count.

	// The "All examples" list: the index is fetched once (the sheet asks when it first opens), a
	// deck when it is chosen. A failed fetch says "Gallery unavailable." like a missing curated
	// deck. `exampleSeqRef` makes the LAST pick win if two fetches overlap on a slow link.
	const exampleIndexRef = React.useRef<Promise<ExampleDeck[] | null> | null>(null);
	const loadExampleIndex = React.useCallback((): Promise<ExampleDeck[] | null> => {
		if (!galleriesBase) return Promise.resolve(null);
		if (!exampleIndexRef.current) {
			exampleIndexRef.current = fetch(`${galleriesBase}index.json`)
				.then((res) => (res.ok ? (res.json() as Promise<ExampleDeck[]>) : null))
				.catch(() => null)
				.then((list) => {
					// Do not cache a failure: reopening the sheet retries.
					if (!list) exampleIndexRef.current = null;
					return list;
				});
		}
		return exampleIndexRef.current;
	}, [galleriesBase]);
	const loadDeck = React.useCallback(
		async (id: string, path: string) => {
			const seq = ++deckPickSeqRef.current;
			if (stayInExplore(turnedFromEditRef)) pickLeftEditRef.current = true; // at the tap: the phone may turn back before the deck arrives
			const viewAtPick = viewRef.current;
			const failed = () => {
				if (seq !== deckPickSeqRef.current) return;
				// The person chose Explore meanwhile: a layout's own deck is walked again, with its Step list and its address.
				if (!pickLeftEditRef.current) {
					if (viewRef.current === 'read') walkPlanBeforeTurnRef.current(walkRef.current?.index); // they may have stepped on
					return;
				}
				pickLeftEditRef.current = false;
				backFromExplore(turnedFromEditRef, () => setViewModeRef.current('edit'));
			};
			// The same stale-tab path a plan fetch has: a 404 means a deploy replaced the staged tree
			// while this tab sat open, and retrying can never succeed.
			const stale = () => notifySticky('This page is out of date.', { label: 'Reload', onClick: () => window.location.reload() });
			try {
				const res = await fetch(`${galleriesBase}${path}.md`);
				if (!res.ok) {
					if (res.status === 404 && seq === deckPickSeqRef.current) stale();
					else if (seq === deckPickSeqRef.current) setStatusLine('Gallery unavailable.', true);
					failed();
					return;
				}
				const src = await res.text();
				// Drop the result if the reader picked something else, or left Explore for Edit,
				// while it was in flight.
				if (seq !== deckPickSeqRef.current || (viewAtPick === 'read' && viewRef.current !== 'read')) return;
				pickLeftEditRef.current = false;
				openGalleryDeck(id, src);
			} catch {
				if (seq === deckPickSeqRef.current) setStatusLine('Gallery unavailable.', true);
				failed();
			}
		},
		[galleriesBase, setStatusLine, openGalleryDeck],
	);
	const onLoadGallery = React.useCallback((id: string) => loadDeck(id, `curated/${encodeURIComponent(id)}`), [loadDeck]);
	const onLoadExample = React.useCallback((slug: string) => loadDeck(slug, encodeURIComponent(slug)), [loadDeck]);

	// Reset reads the DRAFT's component at click time; when the draft holds none
	// (exactly the state the honest clear case creates) it falls back to the
	// persisted pointer — named in the confirm, never a dead button (decision §4).
	const resetTarget = draftLayout || readerLayout;
	const onResetExample = React.useCallback(async () => {
		// The draft's own component needs the class reader; without it the reset would fall back to the stored pointer.
		await loadClassReader().catch(() => {});
		const name = detectLayout(catalog, getSource())?.name || readerLayout;
		if (!(name && catalog[name])) {
			setStatusLine('Pick a layout first.', true);
			return;
		}
		backupDraft(`Reset to the ${name} example`);
		recordInsert(catalog[name].sample);
		applyDeck(catalog[name].sample);
	}, [catalog, getSource, readerLayout, applyDeck, setStatusLine, backupDraft, recordInsert]);

	// Undo restores the parked draft (the toast's one-tap escape hatch).
	const onUndoRestore = React.useCallback(() => {
		try {
			const parked = localStorage.getItem(BACKUP_KEY);
			if (parked == null) return;
			setSource(parked);
			if (turnedFromEditRef.current) exploreSourceRef.current = parked;
			saveSource();
			setSourceVersion((v) => v + 1);
			syncPickers();
			freshRender();
			// A pill, not the render line: `freshRender()` above is already writing its own
			// status through, so this landed on a line that was about to be overwritten.
			notify('Draft restored.');
		} catch {
			/* private mode */
		}
	}, [setSource, saveSource, syncPickers, freshRender]);
	undoRestoreRef.current = onUndoRestore;

	// ── The Explore walk machinery (decision §4, PR 6) ──────────────────────────
	// Picker order IS the walk order (bucket, then A–Z — the same list the user
	// sees), so "next component" is never a surprise.
	const walkOrder = React.useMemo(() => components.map((c) => c.name), [components]);
	const fetchPlan = React.useCallback(
		async (name: string): Promise<Plan | null> => {
			const cached = planCacheRef.current.get(name);
			if (cached) return cached;
			if (!plansBase) return null;
			try {
				const res = await fetch(`${plansBase}${encodeURIComponent(name)}.json`);
				if (!res.ok) {
					planMissingRef.current.add(name);
					return null;
				}
				const p = readPlan(await res.text());
				if (p) planCacheRef.current.set(name, p);
				else planMissingRef.current.add(name);
				return p;
			} catch {
				return null;
			}
		},
		[plansBase],
	);
	// Scroll the preview filmstrip to the walk position — instant by default,
	// smooth as an enhancement on stepping (prefers-reduced-motion honored).
	// Same-origin srcdoc + the FIT agent's own `.feybon > section` geometry.
	//
	// It also ARMS the scroll observer's guard, because the two are the same loop run
	// in opposite directions: this writes a scroll from an index, `onDeckScroll` reads
	// an index back from a scroll. A smooth scroll emits a scroll event per frame all
	// the way there, so without the guard a step from slide 2 to 9 would report — and
	// address-bar — every slide in between.
	/**
	 * Whether the walk's own scroll is STILL ON ITS WAY: short of where it is going, and between there and where it
	 * started, with the reader silent since it began. The guard's window is how long a smooth scroll takes on an idle
	 * page, and that is a guess a loaded page breaks. Measured on the built Playground at `?c=kpi` with the map open,
	 * under `--workers=4`: "Map, last slide" scrolled for 1.9s (the main thread was blocked for 1.4s of it), the guard
	 * let go at 1.2s, the observer renamed the walk to slide 11 from the offset the scroll was passing, and the next
	 * step started from there while the scroll went on to slide 14 — the bar read "14 / 14" after "Map, previous
	 * slide", or "1 / 14" after "Next". So the window decides only once the scroll has stopped being ours. The same
	 * rule as the Edit sync's `enRoute` (lib/playground-sync.ts), for the same failure.
	 *
	 * NOT "still moving": a blocked main thread stops a smooth scroll between two looks, and that stillness is the
	 * very case this exists for (tried, and the flake came back: 2 in 144). What lets go of a scroll the READER
	 * canceled is the input clock: the native scroll keys and a drag in the frame stamp it
	 * (`onDeckKey`, `onDeckPress`), so their scroll releases the guard as a wheel's does. `hardUntil` is the ceiling
	 * over the rest: a scroll that never arrives does not hold the observer shut for good.
	 */
	const walkEnRoute = React.useCallback((p: { armedAt: number; from: number; to: number; hardUntil: number }) => {
		if (Date.now() >= p.hardUntil || userInputAtRef.current > p.armedAt) return false;
		const y = frameRef.current?.contentWindow?.scrollY;
		if (y == null) return false;
		return Math.abs(y - p.to) >= 1 && y >= Math.min(p.from, p.to) - 1 && y <= Math.max(p.from, p.to) + 1;
	}, []);
	const scrollWalk = React.useCallback((smooth: boolean) => {
		const frame = frameRef.current;
		const w = walkRef.current;
		if (!frame || !w || viewRef.current !== 'read') return;
		const win = frame.contentWindow;
		const target = walkUnits(frame, w.kind === 'plan')[w.index]?.[0];
		if (!win || !target) return;
		// Mount the target's slides before the scroll (the virtual filmstrip), so the step lands on
		// a real slide. Geometry is unchanged by a mount — a placeholder is sized like its slide.
		const di = Array.prototype.indexOf.call(frame.contentDocument?.querySelectorAll('.feybon > section, .feybon > div[data-lv-ph]') ?? [], target);
		if (di >= 0) mountAroundIndex(di);
		const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
		const animated = smooth && !reduce;
		const now = Date.now();
		// This scroll PLACES the index, so it also defines the geometry the observer may read
		// it back from.
		bandSigRef.current = bandSig(frameBands(frame, walkRef.current?.kind === 'plan'));
		const window_ms = animated ? 1200 : 400;
		// `to` is filled in below, once the destination is computed; until then nothing reads it.
		walkScrollRef.current = { index: w.index, until: now + window_ms, armedAt: now, from: win.scrollY, to: win.scrollY, hardUntil: now + window_ms * WALK_GUARD_CEILING };
		// ARM A TIMER TOO, not just a deadline other code checks when it happens to run. The
		// deadline alone is only ever read from `onDeckScroll`, so it needs a LATER scroll to
		// take effect — and the case it exists for is precisely a scroll with no successor
		// (an in-frame `scrollIntoView`, a fragment jump, a scrollbar drag past the target).
		// Measured: a step to slide 2 then one jump to slide 10 left the bar on "2 / 13"
		// forever. Found by an independent checker.
		if (guardTimerRef.current) clearTimeout(guardTimerRef.current);
		const expire = () => {
			guardTimerRef.current = null;
			const p = walkScrollRef.current;
			if (!p) return; // released normally
			// STILL ON ITS WAY: the window is a guess at how long the scroll takes, and a loaded page
			// takes longer. Hold, and look again, until the scroll arrives or the ceiling passes.
			if (walkEnRoute(p)) {
				guardTimerRef.current = setTimeout(expire, Math.min(window_ms, Math.max(40, p.hardUntil - Date.now())));
				return;
			}
			walkScrollRef.current = null;
			// NOT WHILE A LAND OWNS THE POSITION. This timer exists to un-strand a scroll that
			// no later event will correct; a land in flight IS that later correction, and it is
			// about to place the reader deliberately. Reconciling underneath it reads a frame
			// caught mid-refit and renames the slide from wherever it happens to be — measured
			// on a resize landing 400ms into a step's smooth scroll, which ended one slide past
			// what the reader asked for.
			if (landPendingRef.current) return;
			reconcileRef.current();
		};
		guardTimerRef.current = setTimeout(expire, window_ms + 40);
		// Where the slide lands. When it nearly fills the pane (Explore's one-slide stage),
		// CENTER it: one whole slide with an even margin above and below. When the pane is much
		// taller than a slide (a tablet or phone filmstrip), centering would leave the previous
		// slide showing above it, so pin it one gap below the top instead.
		const band = frameBands(frame, w.kind === 'plan')[w.index];
		const spare = band ? Math.max(0, (win.innerHeight - band.height) / 2) : 16;
		// 40 is shared with the fit agent's STAGE gap (deck-preview.js): it widens the gap only
		// where this centers, so the two agree on which regime a pane is in. The newcomer bake's
		// loader (playground.astro) mirrors this for slide 1 — keep the two in step.
		const inset = spare <= 40 ? spare : 16;
		// …except the FIRST slide in that pinned regime, which has no previous slide to hide: it
		// lands at the document's own top, the frame's padding above it. That is also where a
		// document opens, so the newcomer bake (playground.astro), revealed before the app has
		// run, is already where this lands it — pinning it 16px down moved the whole filmstrip
		// 20px up under the reader the moment the app went live (measured at 390px).
		const pinnedFirst = w.index === 0 && spare > 40;
		const want = pinnedFirst ? 0 : Math.max(0, (band ? band.top : win.scrollY + target.getBoundingClientRect().top) - inset);
		// Where the scroll will actually stop: the document clamps it, and `walkEnRoute` must know the real end.
		const se = frame.contentDocument?.scrollingElement;
		const dest = se?.scrollHeight ? Math.min(want, Math.max(0, se.scrollHeight - se.clientHeight)) : want;
		if (walkScrollRef.current) walkScrollRef.current.to = dest;
		win.scrollTo({ top: want, behavior: animated ? 'smooth' : 'auto' });
	}, [mountAroundIndex, walkEnRoute]);
	scrollWalkRef.current = scrollWalk;

	/**
	 * LAND the walk position once the frame's geometry is the geometry the reader will
	 * see — not the moment `renderInto` resolves.
	 *
	 * The render loop used to call `scrollWalk` directly there, and the scroll was simply
	 * lost: traced on a cold `?c=kpi&s=variant:trajectory`, at t=908ms the frame was still
	 * `visibility:hidden` with `scrollHeight` 9432 and slide 5 at 3636, and by t=1114ms the
	 * in-iframe FIT agent had rescaled the deck to 8739 / 3376 and put the scroll back at 0.
	 * So EVERY shared `?s=` link, and every reload, opened on the title slide while the walk
	 * bar, the caption and the Step dropdown all named a slide six further in — and so did
	 * Explore→Edit→Explore, which runs the same path (#2124).
	 *
	 * IT VERIFIES THE OUTCOME rather than predicting when FIT is done, and that distinction
	 * is the whole reliability of this function. Waiting for "the geometry stopped changing"
	 * is a guess: on a phone, FIT can run late enough that two consecutive frames of the
	 * PRE-scale layout look settled, the scroll goes to a stale offset, and the surface ends
	 * up naming a slide with 0% of it on screen — measured, intermittently, at 390x844 on a
	 * cross-layout step. So after scrolling it checks whether the target slide is
	 * actually visible and, if not, starts over. The bounded retry and the settle timeout
	 * together mean a frame whose FIT never settles still lands somewhere honest rather than
	 * silently on the first slide.
	 *
	 * Always INSTANT: this lands a freshly rendered deck, where there is no previous
	 * position to animate away from. Stepping inside a live deck smooths, via `scrollWalk`.
	 */
	const landRafRef = React.useRef<number | null>(null);
	const landWalk = React.useCallback(
		(attempt = 0) => {
			if (landRafRef.current != null) cancelAnimationFrame(landRafRef.current);
			// The observer stays shut for the whole settle: a fresh frame starts at scrollY
			// 0, and reporting that would overwrite the index we are about to honor. Owned
			// here rather than in `onFrameLoad` so the two callbacks' order cannot matter.
			observeReadyRef.current = false;
			landPendingRef.current = true;
			// Published for tests, as the overlay stack and the Stage publish theirs: `data-pg-land` is `pending` while a
			// land owns the position or a resize has asked for one, and `done` after, and `data-pg-lands` counts the lands that finished. The reveal waits
			// for the land (`markLiveWhenSlidesVisible`), so at `.is-live` both say a land is behind it.
			document.documentElement.dataset.pgLand = 'pending';
			const start = Date.now();
			// The retry re-enters this function, so the "has the reader taken over?" clock is
			// the FIRST attempt's start, not this one's — otherwise a retry would forget the
			// scroll that made it necessary.
			if (attempt === 0) landStartedAtRef.current = start;
			const startedAt = landStartedAtRef.current;
			const epoch = ++landEpochRef.current;
			/** True once a newer land has taken over; every stage below stands down on it. */
			const superseded = () => landEpochRef.current !== epoch;
			let lastKey = '';
			let stable = 0;
			const targetShare = () => {
				const frame = frameRef.current;
				const w = walkRef.current;
				const win = frame?.contentWindow;
				if (!frame || !w || !win) return 0;
				const b = frameBands(frame, walkRef.current?.kind === 'plan')[w.index];
				if (!b || b.height <= 0) return 0;
				const seen = Math.min(win.scrollY + win.innerHeight, b.top + b.height) - Math.max(win.scrollY, b.top);
				return Math.max(0, seen) / b.height;
			};
			/**
			 * Open both gates and stop — but RECONCILE the index against the frame first.
			 * The observer has been shut for the whole settle, so anything that moved the
			 * deck in that window (the reader taking over, a fallback scroll that clamped)
			 * left the walk index describing a position the frame is not at, and no further
			 * scroll event is coming to correct it. This is the one place that can restore
			 * the invariant, so it does.
			 */
			const done = () => {
				if (superseded()) return; // a newer land owns the gates now
				const frame = frameRef.current;
				// …EXCEPT while a scroll of OURS is still traveling to a position the reader
				// asked for after this land began. Reconciling then reads a scroll that has not
				// arrived and quietly throws their step away: a PageDown during a fresh
				// gallery's fit window set the index to 2, and the reconcile — running one
				// frame later at the old scroll — put it straight back to 1 and re-aimed the
				// scroll at the slide they had just left. `armedAt >= userInputAtRef` is what
				// tells "our scroll, still in flight" from "our scroll, already overtaken".
				const pending = walkScrollRef.current;
				// NOT also gated on "did we land on target". That was tried, to make the
				// invariant outrank the guard — and it re-broke the case the guard exists for:
				// a step taken while a fresh deck is still being fit has not arrived YET, so
				// "not on target" is its normal mid-flight state and reconciling there throws
				// the step away. The safety net lives on the guard's expiry timer instead,
				// which reconciles unconditionally once the scroll has had its window.
				const oursInFlight = !!pending && pending.armedAt >= userInputAtRef.current;
				// Through the SHARED reconcile, so the geometry check above applies here too — a
				// land that ends while another rescale is already in flight must not read the
				// index out of the geometry it is about to lose.
				if (!oursInFlight) reconcileRef.current();
				if (frame) bandSigRef.current = bandSig(frameBands(frame, walkRef.current?.kind === 'plan'));
				observeReadyRef.current = true;
				landPendingRef.current = false;
				const root = document.documentElement.dataset;
				root.pgLand = landScheduledRef.current ? 'pending' : 'done';
				root.pgLands = String(Number(root.pgLands || 0) + 1);
			};
			/** THE READER OUTRANKS THE LANDER — when they moved the DECK. A wheel or a drag
			 *  since this land began means they have chosen a position; finishing would scroll
			 *  them off it. A STEP is not that (see `driveAtRef`): it names a slide, and this
			 *  land is what will put them on it. */
			const preempted = () => driveAtRef.current > startedAt;
			const verify = () => {
				// Two frames after the scroll, so the frame has laid out and composited.
				requestAnimationFrame(() =>
					requestAnimationFrame(() => {
						if (superseded()) return;
						if (viewRef.current !== 'read' || preempted()) return done();
						if (targetShare() > 0.5) return done();
						if (attempt < LAND_ATTEMPTS) return landWalkRef.current(attempt + 1); // re-sets landPending
						done();
					}),
				);
			};
			// ABORT ANY SMOOTH SCROLL STILL TRAVELING before this land does anything. A step's
			// `scrollTo({behavior:'smooth'})` animates for ~400ms toward a target computed in
			// the geometry it was issued in; a resize landing inside that window re-fits the
			// deck under it, and the animation goes on finishing to a position that no longer
			// means anything. Measured: tapping Next three times and resizing immediately left
			// the bar on slide 4 with 13% of slide 4 on screen and slide 3 filling the pane.
			// An instant `scrollTo` to the CURRENT offset is the spec's way to cancel one.
			{
				const win = frameRef.current?.contentWindow;
				if (win) win.scrollTo({ top: win.scrollY, behavior: 'auto' });
			}
			const tick = () => {
				landRafRef.current = null;
				if (superseded()) return;
				const frame = frameRef.current;
				if (!frame || !walkRef.current || viewRef.current !== 'read' || preempted()) return done();
				const bands = frameBands(frame, walkRef.current?.kind === 'plan');
				const win = frame.contentWindow;
				const fey = frame.contentDocument?.querySelector('.feybon') as HTMLElement | null;
				const revealed = !!(fey && win && win.getComputedStyle(fey).visibility === 'visible');
				const key = bands.length ? `${bands.length}:${bands[0].height}:${bands[bands.length - 1].top}` : '';
				stable = key !== '' && key === lastKey ? stable + 1 : 0;
				lastKey = key;
				if (revealed && stable >= 2) {
					scrollWalk(false);
					verify();
					return;
				}
				if (Date.now() - start > LAND_SETTLE_MS) {
					if (bands.length) scrollWalk(false);
					return done();
				}
				landRafRef.current = requestAnimationFrame(tick);
			};
			landRafRef.current = requestAnimationFrame(tick);
		},
		[scrollWalk],
	);
	landWalkRef.current = landWalk;
	React.useEffect(
		() => () => {
			if (landRafRef.current != null) cancelAnimationFrame(landRafRef.current);
		},
		[],
	);

	/** Move the walk to an absolute index (Home / End / the step list) and land it. */
	const gotoIndex = React.useCallback(
		(i: number) => {
			const w = walkRef.current;
			if (!w) return;
			userInputAtRef.current = Date.now(); // Home/End and the Step list are the reader too
			const count = w.kind === 'plan' ? w.plan.slides.length : w.count;
			const ni = Math.max(0, Math.min(count - 1, i));
			if (ni === w.index) return;
			const moved: Walk = { ...w, index: ni };
			setWalk(moved);
			walkRef.current = moved;
			scrollWalk(true);
		},
		[scrollWalk],
	);
	/** Enter (or move) the component walk. `step` is a stable plan kind (or null →
	 * title; 'LAST' → the closing slide, for walking backwards across components). */
	const startWalk = React.useCallback(
		async (
			name: string,
			step: string | null,
			{
				warm = false,
				keepEditedDraft = false,
				revertTo,
			}: { warm?: boolean; keepEditedDraft?: boolean; revertTo?: string } = {},
		): Promise<boolean> => {
			const seq = ++deckPickSeqRef.current;
			const plan = await fetchPlan(name);
			// A LATER PICK WINS. Every route that replaces the explored deck bumps the counter, this walk included, so a
			// plan that lands after a newer walk or deck pick (a gallery, another component) must not take the deck back.
			// The one that mattered: the warm-up walk the Edit boot starts behind the editor, landing after the reader had
			// entered Explore, rendered the layout's gallery over the reader's draft (chart-detail-reveal.spec.ts at
			// 390px, red under load).
			if (seq !== deckPickSeqRef.current) return false;
			if (!plan) {
				// A PICK THE SERVER SAID IS NOT THERE puts the pointer back. A pick wrote the pointer before its plan loaded
				// (`onPickLayout`), so it goes back to the component last settled: a reload then opens it, and the picker
				// names it. A newer pick already returned above, so this never undoes one. When NO walk is on screen (the pick
				// came before the boot's own walk landed, and superseded it), that component is walked again, so the reader is
				// not left with an empty Explore and an address that lost its `?c=`. ONLY on an answer (`planMissingRef`): a
				// fetch that threw is most often the reload itself aborting it, and putting the pointer back then would write
				// the old component as the page unloads, the very race the early write closes (playground-state.spec.ts, #3586).
				if (revertTo !== undefined && revertTo !== name && planMissingRef.current.has(name)) {
					rememberLayout(revertTo);
					if (walkRef.current === null) void startWalkRef.current(revertTo, null, { warm: viewRef.current !== 'read' });
				}
				// The designed 404 path: the staged tree was rewritten by a deploy while
				// this tab sat open — never a dead Next button. (Silent when the walk is
				// only warming up behind the editor.)
				if (viewRef.current === 'read') {
					// STICKY: it must outlive every status message around it, because the tab is
					// serving stale code until someone reloads. Its own slot, so nothing evicts it.
					notifySticky('This page is out of date.', { label: 'Reload', onClick: () => window.location.reload() });
				}
				return false;
			}
			const planSource = plan.slides.map((s) => s.md).join('\n\n---\n\n');
			rememberLayout(name);
			settledRef.current = name;
			// EXPLORE ENTERED BEFORE ANY WALK HAD LANDED shows what the editor holds when it is not the plan, the same
			// answer `setViewMode` gives once a walk exists (its save-back). Without this the answer to one click on
			// Explore depended on how fast a plan fetch was: the draft, or the layout's gallery.
			const edited = keepEditedDraft ? getSource() : null;
			if (edited != null && lf(edited) !== lf(planSource)) {
				const w: Walk = { kind: 'deck', label: 'draft', index: 0, count: 0 };
				setWalkNotice(null);
				setWalk(w);
				walkRef.current = w;
				exploreSourceRef.current = edited;
				if (viewRef.current === 'read') freshRender();
				return true;
			}
			const at = step === 'LAST' ? { index: plan.slides.length - 1, notice: null } : resolvePlanStep(plan, step);
			setWalkNotice(at.notice);
			setWalk({ kind: 'plan', plan, index: at.index });
			walkRef.current = { kind: 'plan', plan, index: at.index };
			exploreSourceRef.current = planSource;
			// Warming up behind the editor (tour targets need #pg-walk mounted):
			// no render — Edit still shows the draft; entering Explore renders. A warm-up NEVER renders, even when the
			// reader has entered Explore while its plan was on the wire: Explore shows what the editor holds, and
			// writing the layout's gallery here replaced the reader's own deck a moment after the tab opened on it
			// (e2e/playground-tab-switch.spec.ts, "a warm-up that lands after the switch"). The switch waits for the
			// warm-up and lands Explore itself (`setViewMode`).
			if (viewRef.current === 'read' && !warm) freshRender();
			// Prefetch the continuation so "Next layout" never stalls.
			const next = adjacentLayout(walkOrder, name, 1);
			if (next) void fetchPlan(next);
			return true;
		},
		[fetchPlan, freshRender, walkOrder, getSource, rememberLayout],
	);
	startWalkRef.current = startWalk;
	const stepWalk = React.useCallback(
		(dir: 1 | -1) => {
			const w = walkRef.current;
			if (!w) return;
			// A PRESS OF PREV/NEXT IS THE READER, and this is where every route into a step
			// converges — the walk bar, the keyboard, a swipe. Stamping only in `onDeckKey`
			// left the two most obvious controls on the surface invisible to the SCROLL GUARDS,
			// which is what this clock feeds. Found by an independent checker.
			//
			// IT NO LONGER MAKES A LAND STAND DOWN, and that reversal is deliberate: the land
			// scrolls to `walkRef.current.index`, which by the time it runs is the stepped one,
			// so standing down for a step threw the step away instead of honoring it. The
			// lander reads `driveAtRef`. Do not "restore" this stamp's old reach by pointing
			// `preempted()` back at this clock — that is the cold-load lost step.
			userInputAtRef.current = Date.now();
			const count = w.kind === 'plan' ? w.plan.slides.length : w.count;
			const ni = w.index + dir;
			if (ni >= 0 && ni < count) {
				setWalk({ ...w, index: ni });
				walkRef.current = { ...w, index: ni };
				scrollWalk(true);
				return;
			}
			// Off either end of a component plan: the continuous read crosses into
			// the adjacent component (forward → its title; backward → its close).
			if (w.kind === 'plan') {
				const adj = adjacentLayout(walkOrder, w.plan.name, dir);
				if (adj) void startWalk(adj, dir === 1 ? null : 'LAST');
			}
		},
		[scrollWalk, startWalk, walkOrder],
	);
	const jumpLayout = React.useCallback(
		(dir: 1 | -1) => {
			const w = walkRef.current;
			const current = w?.kind === 'plan' ? w.plan.name : readerLayout;
			const adj = adjacentLayout(walkOrder, current, dir);
			if (adj) void startWalk(adj, null);
		},
		[readerLayout, startWalk, walkOrder],
	);
	/** Whether the document the frame holds is already `source`: the last render wrote it, and a plan walk (a component
	 *  gallery) is not a deck the frame was ever asked to hold. Then switching Edit and Explore needs no rewrite. */
	const reusableFrame = React.useCallback((source: string | null | undefined, walkKind: 'plan' | 'deck') => {
		const shown = lastRenderedSourceRef.current;
		// THE EDITOR'S OWN DRAFT, A KEYSTROKE AHEAD. Typing renders on the frame scheduler, and a render records its text
		// only when it resolves, so a switch made right after the last keystroke compared the draft with the text one
		// key behind it, read "another deck" and rewrote the whole preview: a reload and a blank, the switch test's
		// replaced document (4 runs in 16 on WebKit). A frame whose last render was the draft in Edit still holds the
		// draft; a patch brings in what the pending keystrokes changed.
		const draftShown = shown != null && shown === lastRenderedEditSrcRef.current && source != null && lf(source) === lf(getSource());
		if (walkKind !== 'deck' || source == null || shown == null || (lf(source) !== lf(shown) && !draftShown)) return false;
		// …and the document in the frame is the LAST write, fully loaded: `lastRenderedSourceRef` is set when a render
		// resolves, which is before its document loads, and a switch in that window would patch a document that is
		// about to be replaced.
		const doc = frameRef.current?.contentDocument;
		const wrote = (previewStateRef.current as { writeId?: number }).writeId;
		return !!doc && doc.readyState === 'complete' && doc.documentElement.getAttribute('data-feybon-write') === String(wrote ?? '');
	}, [getSource]);
	/** Flip the surface. Entering Explore walks the remembered component; leaving
	 * re-renders the untouched draft. Read mode never wrote it (invariant). */
	const setViewMode = React.useCallback(
		(v: 'read' | 'edit', turned = false) => {
			pickLeftEditRef.current = false; // the person's own choice stands, whatever a deck on its way does
			// RE-ENTERING THE MODE YOU ARE ALREADY IN IS A NO-OP, and it has to be said here
			// rather than at each call site: both branches below COPY ONE SOURCE OVER THE
			// OTHER, so re-entering destroys work. Clicking the already-active Explore tab
			// overwrote the walk deck with the editor's untouched draft — measured, 13 slides
			// became 1 while the bar still read "3 / 13" and the picker still said `kpi` — and
			// clicking the active Edit tab is the mirror image, replacing the author's draft
			// with the explore deck and pushing a backup nobody asked for. A `role="tab"` that
			// destroys the deck when you click the tab you are on is not a defensible control,
			// and `onLoadGallery` already had to route AROUND this function for the same
			// reason. Both tabs call this unconditionally, so the guard lives here (#2124).
			//
			// IT GUARDS THE SOURCE COPY, NOT THE WHOLE FUNCTION, and the difference is a
			// surface. An early return here also skipped the PANE sync — and `pane` routinely
			// disagrees with `view` already, because `applyDeck(..., {toPreview:true})` sets
			// it to `preview` while the view stays `edit`. Below the 820px breakpoint the
			// inactive pane is `display:none`, so picking a component in Edit on a phone left
			// the editor hidden and the Edit tab a no-op: **the only route back to the editor
			// was gone**, and `applyHandoff` produced it on an incoming deck whose whole point
			// is to be edited. Found by an independent checker on the first cut of this guard.
			const changing = v !== viewRef.current;
			viewRef.current = v;
			setView(v);
			try {
				localStorage.setItem(VIEW_KEY, v);
			} catch {
				/* private mode */
			}
			document.body.setAttribute('data-view', v);
			if (v === 'read') {
				// The caret stays where it is; Explore opens on its slide.
				if (changing) {
					exploreFlatRef.current = syncRef.current?.enterExplore() ?? -1;
					openOnPendingRef.current = exploreFlatRef.current >= 0;
					// The realign hold is Edit's: it waits for the preview to follow the editor's caret, which Explore does
					// not do. A quick Explore, Edit, Explore left it set by the Edit in between, and that Edit's settle loop
					// (two frames late, so it starts AFTER this switch) asks the sync for 60 frames, because the sync's
					// realign is only ever paid in Edit. Explore's reveal then waited out all 60: a second on an idle
					// machine, past the spec's 4 s on a loaded Firefox, where the preview stayed hidden.
					realignPendingRef.current = false;
					realignSeqRef.current++;
					coverPreview();
				}
				// Leaving Edit: save the edited deck back so Explore renders the edits
				// (the unified view/source model — 2026-07-06 simplification).
				//
				// …AND RE-POINT THE WALK WHEN THAT DECK IS NO LONGER THE PLAN'S. A plan walk
				// counts a COMPONENT GALLERY's slides and names them by kind; the deck Explore
				// actually renders is whatever the editor holds, and the two diverge the moment
				// the author touches it — picking a component in Edit loads that component's
				// one-slide sample, so the bar went on reading "1 / 13" over a single slide,
				// Next stepped to a slide that did not exist, and `?c=kpi` still named a deck
				// nobody was looking at: three readouts, three different answers (#2124). A
				// `deck` walk is the shape for this — it learns its count from the render, the
				// Step list correctly has nothing to offer, and the URL sync drops params that
				// no longer describe the screen.
				const land = (repoint: boolean) => {
					if (repoint && (turned || exploreSourceRef.current != null)) {
						// COMPARED AFTER NORMALIZING LINE ENDINGS. CodeMirror stores a document
						// with its own line separator, so a source that arrived with CRLF comes
						// back as LF and raw equality reports an edit nobody made — silently
						// dropping a plan walk and stripping `?c=`/`?s=`. Everything reaching this
						// ref is LF today, so this is a latent trap rather than a live defect;
						// it is closed here because the next ingest that is not (a paste, a
						// fetched deck) would open it with no message and nothing to grep for.
						// Found by an independent checker.
						const edited = getSource();
						const same = exploreSourceRef.current != null && lf(edited) === lf(exploreSourceRef.current);
						// A TURNED PHONE WALKS THE EDITOR'S DECK, a layout's own deck too. As a plan walk, Next went on into the
						// next layout, and turning back put that layout in the editor; and the address named the layout in
						// Explore, so a reload forgot Edit. The plan is kept for when the phone is upright again.
						if (!same || (turned && edited.trim())) {
							planBeforeTurnRef.current = same ? walkRef.current : null;
							exploreSourceRef.current = edited;
							const w: Walk = { kind: 'deck', label: 'draft', index: 0, count: 0 };
							setWalk(w);
							walkRef.current = w;
							setWalkNotice(null);
						}
					}
					// THE DOCUMENT THE FRAME HOLDS IS ALREADY THIS DECK when the text is unchanged: patch it instead of
					// rewriting it (a rewrite is a blank, a reload and a fit; the patch is a re-fit and a landing).
					if (walkRef.current) {
						if (reusableFrame(exploreSourceRef.current, walkRef.current.kind)) void render(false);
						else freshRender();
					} else void startWalk(readerLayout, null, { keepEditedDraft: true });
				};
				// Reveal the preview pane SYNCHRONOUSLY before the render measures the
				// iframe (the mobile 0-width FIT trap — same ordering as applyDeck).
				setPane('preview');
				document.body.setAttribute('data-pane', 'preview');
				// THE WARM-UP IS STILL ON THE WIRE (the walk the page starts behind the editor, below): wait for it, then land
				// exactly as if it had arrived first. Starting a second walk here showed the layout's gallery instead of
				// the reader's own deck, and the warm-up landing after the switch did the same with a reload.
				const warming = warmWalkRef.current;
				if (changing && !walkRef.current && warming) {
					// A pick made meanwhile (a gallery, a component) owns the screen; it moves the pick sequence. Only the
					// newest waiting switch lands, so Explore, Edit, Explore during one warm-up renders once, not twice. (Its
					// own counter: moving the pick sequence here would supersede the warm-up's walk itself.)
					const pick = deckPickSeqRef.current;
					const wait = ++warmWaitRef.current;
					void warming.then(() => {
						if (viewRef.current === 'read' && deckPickSeqRef.current === pick && warmWaitRef.current === wait) land(true);
					});
				} else land(changing);
			} else {
				// Entering Edit: open the current deck's markdown in the editor. Flipping
				// back to Explore renders whatever you changed. (Whole-deck edit; Explore
				// is the preview, so there is no separate preview pane on mobile.)
				// ONLY WHEN THE TEXT IS DIFFERENT. Explore normally shows what the editor holds, and copying it back
				// replaced the whole document: the caret and the scroll went to the top and a backup of an
				// unchanged deck was pushed. A gallery or a plan step is different text, and that still lands here.
				const before = planBeforeTurnRef.current;
				planBeforeTurnRef.current = null;
				if (before && walkRef.current?.kind === 'deck' && walkRef.current.label === 'draft') {
					walkRef.current = before;
					setWalk(before);
				}
				if (changing && exploreSourceRef.current != null && lf(exploreSourceRef.current) !== lf(getSource())) {
					backupDraft('Opened the deck in the editor');
					setSource(exploreSourceRef.current);
					// The whole-document replace puts the caret on line 1, which would make slide 1 the one Explore
					// reopens on. The slide the reader was reading is the one that stays: it is the same as a click
					// on it, so the caret goes to the end of its title when Edit's preview is written.
					const frame = frameRef.current;
					const wk = walkRef.current;
					if (frame && wk) {
						let page = wk.index;
						if (wk.kind === 'plan') {
							const first = walkUnits(frame, true)[wk.index]?.[0];
							page = first ? walkUnits(frame, false).findIndex((u) => u[0] === first) : -1;
						}
						if (page >= 0) syncRef.current?.exploreClicked(page);
					}
				}
				if (changing) {
					// Back in Edit: Explore's target means nothing now, and the preview is owed the editor's slide before it shows.
					exploreFlatRef.current = -1;
					openOnPendingRef.current = false;
					realignPendingRef.current = true;
					realignSeqRef.current++;
					coverPreview();
				}
				setPane('edit');
				document.body.setAttribute('data-pane', 'edit');
				// Same text as the frame already shows: patch it, do not rewrite it.
				if (changing && reusableFrame(getSource(), 'deck')) {
					void render(false);
					// No document load will say the frame has settled at Edit's width, so say it once it has re-fitted:
					// the sync holds the preview's own scroll until then and puts it on the editor's slide.
					const seq = realignSeqRef.current;
					requestAnimationFrame(() => requestAnimationFrame(() => settleRealign(true, seq)));
				} else freshRender();
				// A click in Explore on another slide puts the caret at the end of its title.
				if (changing) syncRef.current?.leaveExplore();
			}
			// The pane the frame lives in changed width (Explore is single-pane) —
			// re-fit after layout so the filmstrip scales to the new box.
			requestAnimationFrame(() => frameRef.current?.contentWindow?.__feybonFit?.());
		},
		[freshRender, render, reusableFrame, readerLayout, startWalk, backupDraft, getSource, setSource, coverPreview, settleRealign],
	);
	setViewModeRef.current = setViewMode;
	useExploreSideways(view, setViewMode, turnedFromEditRef);

	// ── The one-shot handoff (all three external writers land here) ─────────────
	// Applied automatically when the draft is pristine (identical UX on the
	// common path); otherwise parked with a persistent affordance. The key is
	// consumed on APPLY, never on load — a "no" destroys nothing (invariant I4).
	const applyHandoff = React.useCallback(
		(h: { md: string; from: string; ts: number }) => {
			const backedUp = backupDraft(`Loaded the deck from ${h.from}`);
			recordInsert(h.md);
			try {
				localStorage.removeItem(HANDOFF_KEY);
			} catch {
				/* private mode */
			}
			setPendingHandoff(null);
			// An incoming handoff carries content to EDIT — it forces the editor
			// surface (the startup precedence rule, live for an already-open tab too).
			if (viewRef.current !== 'edit') setViewMode('edit');
			applyDeck(h.md, { toPreview: true });
			// Only when the backup toast did not already say it — see `backupDraft`.
			if (!backedUp) notify(`Loaded the deck handed off from ${h.from}.`);
		},
		[applyDeck, backupDraft, recordInsert, setViewMode],
	);
	const consumeHandoffIfAny = React.useCallback(() => {
		let h: ReturnType<typeof readHandoff> = null;
		try {
			h = readHandoff(localStorage.getItem(HANDOFF_KEY));
		} catch {
			return;
		}
		if (!h) return;
		if (draftIsPristine()) applyHandoff(h);
		else setPendingHandoff(h);
	}, [applyHandoff, draftIsPristine]);
	consumeHandoffRef.current = consumeHandoffIfAny;
	// An already-open tab consumes on visibility/focus, so "Open in Playground"
	// from another tab reaches it without a reload.
	React.useEffect(() => {
		const onVis = () => {
			if (!document.hidden) consumeHandoffIfAny();
		};
		window.addEventListener('focus', onVis);
		document.addEventListener('visibilitychange', onVis);
		return () => {
			window.removeEventListener('focus', onVis);
			document.removeEventListener('visibilitychange', onVis);
		};
	}, [consumeHandoffIfAny]);

	// Persist picker search + lens as they change (reopen AND reload restore them).
	const onPickerQuery = React.useCallback((q: string) => {
		setPickerQuery(q);
		try {
			localStorage.setItem(SEARCH_KEY, q);
		} catch {
			/* private mode */
		}
	}, []);
	const onPickerLens = React.useCallback((l: string) => {
		setPickerLens(l);
		try {
			localStorage.setItem(LENS_KEY, l);
		} catch {
			/* private mode */
		}
	}, []);

	// ── Startup: URL scheme + the mode precedence rule (decision §4/§6) ─────────
	// view = handoff → Edit; explicit ?view= → that; persisted view → that; else
	// pristine draft → Explore, dirty draft → Edit. Target = URL > localStorage,
	// resolved through the tested fallbacks (never a blank frame). A host with
	// no staged plans (the test harness) degrades to the editor-only playground.
	const exploreAvailable = !!plansBase;
	// biome-ignore lint/correctness/useExhaustiveDependencies: mount-once by design — startup reads persisted state exactly once.
	React.useEffect(() => {
		const url = parsePlaygroundUrl(window.location.search);
		let savedView: string | null = null;
		let src = '';
		let ih: string | null = null;
		let hasHandoff = false;
		try {
			savedView = localStorage.getItem(VIEW_KEY);
			src = localStorage.getItem(SOURCE_KEY) ?? '';
			ih = localStorage.getItem(INSERTED_HASH_KEY);
			hasHandoff = !!readHandoff(localStorage.getItem(HANDOFF_KEY));
		} catch {
			/* private mode */
		}
		// …but the handoff key may ALREADY BE GONE by the time this runs, and then the
		// read above is a lie. `EditorHost` is a CHILD, React flushes child passive
		// effects before the parent's, and its `onReady` runs `consumeHandoff`, which
		// deletes the key — measured at t=338ms, six milliseconds before this effect's
		// own read. `resolveStartupView` then falls through to `isPristine`, and since
		// `applyHandoff` has just recorded the insert hash, the draft IS pristine, so a
		// visitor handed a deck from the Studio was dropped into the Explore gallery
		// instead of the editor holding their deck — after watching the editor pane sit
		// there for ~900ms and vanish. The pre-paint seed read the key BEFORE any of
		// that could run, so prefer its answer; the local read is the fallback for a
		// page whose seed did not run at all.
		const boot = readBootHandoff();
		if (boot !== null) hasHandoff = boot;
		let target = readerLayout;
		if (url.c) {
			const r = resolveLayout(catalog, url.c);
			target = r.name;
			// The address outranks the stored pointer at boot, so it is the pointer now: a pick whose plan then fails puts
			// back the component the address opened, not the one storage held before.
			pointerRef.current = r.name;
			settledRef.current = r.name;
			setReaderLayout(r.name);
			if (r.fallback) setWalkNotice(`“${url.c}” is not a layout any more — showing ${r.name}.`);
		}
		const v = exploreAvailable ? resolveStartupView({ hasHandoff, savedView, urlView: url.view, source: src, insertedHash: ih }) : 'edit';
		// Take the layout over from the pre-paint seed. `v` is what the seed predicted (the
		// e2e boot-view parity cases hold the two to that), so in the normal case this
		// changes which attribute carries the answer, not the answer — and therefore not a
		// single pixel. It is also the recovery path if they ever DO disagree: the app's
		// answer is the real one and it lands here, on the first commit, rather than
		// leaving the seed's wrong guess on screen.
		adoptBootSeed(v, v === 'read' ? 'preview' : 'edit');
		// An explicit ?view= is an explicit choice — persist it, so a reload (the
		// walk URL-sync strips edit params) and a new tab stay on the chosen surface.
		if (url.view) {
			try {
				localStorage.setItem(VIEW_KEY, url.view);
			} catch {
				/* private mode */
			}
		}
		// The pane STATE has to be corrected too, not just the attribute. It is seeded
		// from `bootPane()` now, and the effect that mirrors it into body[data-pane]
		// is declared below this one — so leaving it alone lets the SEED's value be
		// written back over the app's answer on the very next commit, and the phone
		// settles in Edit with its editor pane hidden. Set it on both branches.
		setPane(v === 'read' ? 'preview' : 'edit');
		if (v === 'read') {
			viewRef.current = 'read';
			setView('read');
			void startWalkRef.current(target, url.s);
		} else if (exploreAvailable) {
			// Warm the walk behind the editor so the Explore chrome (and the tour's
			// read-mode targets) exist before the first mode flip. Kept while it is on the wire, so a switch to Explore
			// that beats it waits for it (`setViewMode`).
			const warming = startWalkRef.current(target, url.s, { warm: true }).finally(() => {
				if (warmWalkRef.current === warming) warmWalkRef.current = null;
			});
			warmWalkRef.current = warming;
		}
		if (v === 'edit' && url.c && url.v && !hasHandoff) {
			// ?c&view=edit&v=<variant> — a guarded SEED link: route it through the
			// one-shot handoff pipeline (applies over a pristine draft, parks
			// otherwise), never a direct source write.
			const md = variantSource(catalog, target, url.v);
			if (md) {
				try {
					localStorage.setItem(HANDOFF_KEY, JSON.stringify({ md, from: 'a shared link', ts: Date.now() }));
				} catch {
					/* private mode */
				}
				consumeHandoffRef.current();
			}
		}
		urlSyncReadyRef.current = true;
	}, []);
	React.useEffect(() => () => document.body.removeAttribute('data-view'), []);

	// Focus mode → <html data-pg-focus> (CSS hides the toolbar) + persistence. On
	// <html>, not <body>, so the pre-paint seed can set it before <body> exists.
	React.useEffect(() => {
		document.documentElement.toggleAttribute('data-pg-focus', focusMode);
		try {
			localStorage.setItem(FOCUS_KEY, focusMode ? '1' : '0');
		} catch {}
	}, [focusMode]);
	React.useEffect(() => () => document.documentElement.removeAttribute('data-pg-focus'), []);
	const toggleFocus = React.useCallback(() => setFocusMode((v) => !v), []);

	// The slide map: remembered per browser, read after hydration so the server and client agree.
	React.useEffect(() => {
		try {
			if (localStorage.getItem(MAP_KEY) === '1') setMapOn(true);
		} catch {}
	}, []);
	const toggleMap = React.useCallback(() => {
		const next = !mapOnRef.current;
		setMapOn(next);
		try {
			localStorage.setItem(MAP_KEY, next ? '1' : '0');
		} catch {}
	}, []);
	// Turning the map on seeds it from the render already on screen.
	React.useEffect(() => {
		if (mapOn && lastRenderedSourceRef.current != null) setMapRendered({ source: lastRenderedSourceRef.current, key: ++mapKeyRef.current });
	}, [mapOn]);

	// Walking writes the address bar (replaceState — shareable position, no
	// history spam); leaving Explore strips our params.
	// TRAILING-EDGE, and that is load-bearing now that the walk index follows the reader's
	// own scroll: a flick through six slides used to be six `replaceState` calls in a
	// couple of frames, which Safari rate-limits outright (100 per 30s) and which writes
	// an address bar nobody can read mid-gesture. One call once the scroll rests.
	React.useEffect(() => {
		if (!urlSyncReadyRef.current) return;
		const write = () => {
			const { pathname, hash, search } = window.location;
			if (view === 'read' && walk?.kind === 'plan') {
				// A PICK WHOSE PLAN IS STILL ON THE WIRE owns the address. The pick records `readerLayout` at once
				// and flips to Explore, but `walk` is the previous component's plan until the new one lands, so this
				// wrote `?c=<previous>` — and a reload in that window honored the URL over the stored pick and came back
				// on the old component (playground-state.spec.ts at 390px under load). Name the pick, from its first
				// slide; the landing re-runs this effect with the real position.
				const pending = walk.plan.name !== readerLayout;
				const s = pending ? null : (walk.plan.slides[walk.index]?.kind ?? null);
				const c = pending ? readerLayout : walk.plan.name;
				// `history.state` passes through: it holds the back controller's marker (overlay-back.ts STATE_KEY) while a
				// sheet is open, and `null` wiped it, so a sheet opened just before this write lost its back entry's owner.
				window.history.replaceState(window.history.state, '', pathname + withPlaygroundQuery(search, { c, view: 'read', s }) + hash);
			} else if (search) {
				// Strip the Playground's keys only: a key it does not own (`?tier=`) is someone else's to keep.
				const rest = withPlaygroundQuery(search, {});
				if (rest !== search) window.history.replaceState(window.history.state, '', pathname + rest + hash);
			}
		};
		const t = setTimeout(write, SCROLL_IDLE_MS);
		return () => clearTimeout(t);
	}, [view, walk, readerLayout]);

	// The tour's mode hook: guided-tour steps declare the mode their target
	// needs and revealStep dispatches `pg-set-view` (playground-tour.js).
	React.useEffect(() => {
		const onSetView = (e: Event) => {
			const v = (e as CustomEvent).detail;
			if ((v === 'read' || v === 'edit') && v !== viewRef.current) setViewMode(v);
			else if (v === 'read' && stayInExplore(turnedFromEditRef)) {
				walkPlanBeforeTurnRef.current();
			}
		};
		document.addEventListener('pg-set-view', onSetView);
		return () => document.removeEventListener('pg-set-view', onSetView);
	}, [setViewMode]);

	// ── The deck's three input verbs, and the scroll that reads them back ───────
	//
	// THE RULE (engineering/decisions/2026-08-10-input-verb-parity.md): every surface
	// that shows a slide accepts keyboard, wheel and touch, at every breakpoint, with no
	// gating on device class. That note reconciled the STUDIO's surfaces; the Playground
	// — the one surface a non-technical visitor actually lands on — was never brought
	// with it, and measured on the real page it was short on all three (#2124):
	//
	//   keyboard  a hand-written two-key map (←/→) on `window` only. Clicking the deck
	//             moves focus to the <iframe>, after which every keystroke is delivered
	//             INSIDE the frame and the parent listener never sees it — so the arrows
	//             died the first time the reader touched the thing they were reading, with
	//             nothing on screen to say why. PageUp/PageDown (what a presentation
	//             clicker emits) and Home/End were never wired at all.
	//   touch     a horizontal swipe did nothing. On a phone that IS the gesture.
	//   wheel     scrolled the filmstrip, which is right — but nothing read the position
	//             back, so the chrome went on naming the slide you had scrolled away from.
	//
	// The keymap now comes from the kernel (`shellKeyAction` → `SHELL_KEYMAP`) rather than
	// a third hand-written list, and the swipe rule from `swipeAction`, so the Playground
	// turns a deck by the same rules as Present and the Studio shell. Every listener is
	// installed on BOTH the page and the frame document, which is what makes a click on
	// the slide harmless.
	//
	// WHEEL IS DELIBERATELY NOT GATED into discrete steps here, and that is the one place
	// this surface parts company with Present. The Playground preview is a FILMSTRIP the
	// reader skims, sharing its iframe with the editor's live preview; `createWheelGate`
	// would take the vertical wheel away from free scrolling to turn slides with it. The
	// verb is served by making the scroll HONEST instead — `onDeckScroll` below reports
	// what the wheel actually reached — which is the parity the rule is about: no reader
	// finds an input that the surface ignores.
	const onDeckKey = React.useCallback(
		(e: KeyboardEvent) => {
			if (viewRef.current !== 'read' || e.defaultPrevented) return;
			// THE TYPING GUARD RUNS FIRST, ahead of every branch. `shellKeyAction` carries
			// its own `isTypingTarget`, so putting the shifted chord in front of it took the
			// chord out from under that check: Shift+ArrowLeft to extend a selection in the
			// picker's search box swapped the walked component and rewrote the URL, and the
			// selection the keystroke asked for never happened. One text-editing keystroke
			// replaced the reader's deck. Found by an independent checker.
			if (isTypingTarget(e.target as Element | null)) return;
			// A key the browser scrolls the frame for on its own (no shell action claims it) is the reader moving the
			// deck too, and a walk scroll still on its way must stand down for it (`walkEnRoute`).
			// Only inside the frame: the same key on the page outside it scrolls the page, not the deck.
			const action = shellKeyAction(e, e.target as Element | null);
			if (isNativeScrollKey(e)) userInputAtRef.current = Date.now();
			// When it does move the deck, a land must not take it back, as for a wheel. A key that moves nothing leaves the
			// land its job: no scroll event would follow to put the deck right.
			if (!action && keyScrollsDocument(e)) driveAtRef.current = Date.now();
			// Shift+Arrow jumps a whole component. Checked ahead of the kernel because the
			// shell rule refuses every modified chord — correctly, since it cannot know
			// which chords this surface has claimed.
			if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
				const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
				if (!dir) return;
				e.preventDefault();
				userInputAtRef.current = Date.now();
				jumpLayout(dir as 1 | -1);
				return;
			}
			if (!action) return;
			e.preventDefault();
			userInputAtRef.current = Date.now();
			if (action === 'next') stepWalk(1);
			else if (action === 'prev') stepWalk(-1);
			else if (action === 'first') gotoIndex(0);
			else if (action === 'last') gotoIndex(Number.MAX_SAFE_INTEGER);
		},
		[stepWalk, jumpLayout, gotoIndex],
	);

	/** One-finger horizontal flick → a step, via the kernel's rule. A gesture that ever
	 *  held two fingers is a PINCH and never a swipe (the trap `swipeAction`'s own note
	 *  records), so it is dropped for as long as it lives. */
	const touchRef = React.useRef<{ x: number; y: number; multi: boolean; driveWas: number } | null>(null);
	const onDeckTouchStart = React.useCallback((e: TouchEvent) => {
		if (viewRef.current !== 'read') return;
		if (e.touches.length > 1) {
			if (touchRef.current) touchRef.current.multi = true;
			return;
		}
		const t = e.touches[0];
		// `driveWas` is the drive clock BEFORE this gesture, kept so `touchend` can put it back
		// if the gesture turns out to have been a step. See `onDeckTouchEnd`.
		if (t) touchRef.current = { x: t.clientX, y: t.clientY, multi: false, driveWas: driveAtRef.current };
	}, []);
	/** A press held in the frame while it scrolls, that is the reader dragging the deck: a press ON THE ROOT ELEMENT
	 *  (where a press on the frame's scrollbar lands; a scrollbar drag sends the page no pointer moves, measured in
	 *  Chromium) or a press whose pointer has MOVED (a drag anywhere else). `onDeckScroll` stamps the input clock while
	 *  it holds, so a walk scroll still on its way stands down (`walkEnRoute`). A click on a slide, held still, is
	 *  neither, and stamps nothing: it must not tell a land the reader took over (`done()`'s `oursInFlight`). */
	const pressRef = React.useRef<{ x: number; y: number; drag: boolean } | null>(null);
	const onDeckPress = React.useCallback((e: PointerEvent) => {
		if (e.type === 'pointerdown') {
			const t = e.target as Element | null;
			pressRef.current = { x: e.clientX, y: e.clientY, drag: !!t && t === t.ownerDocument?.documentElement };
		} else if (e.type === 'pointermove' && e.buttons !== 0 && pressRef.current) {
			if (Math.hypot(e.clientX - pressRef.current.x, e.clientY - pressRef.current.y) > 3) pressRef.current.drag = true;
		} else pressRef.current = null;
	}, []);
	/** A wheel or a finger actually moving the deck. Separate from the swipe rule above: a
	 *  drag that never clears the swipe threshold is still the reader scrolling. */
	const onDeckDrive = React.useCallback(() => {
		const now = Date.now();
		userInputAtRef.current = now;
		// A drive, not a step. The two others: a key the browser scrolls for by itself (`onDeckKey`) and a scroll under a
		// held press (`onDeckScroll`).
		driveAtRef.current = now;
	}, []);
	const onDeckTouchEnd = React.useCallback(
		(e: TouchEvent) => {
			const from = touchRef.current;
			if (e.touches.length === 0) touchRef.current = null;
			if (!from || from.multi || viewRef.current !== 'read') return;
			const t = e.changedTouches[0];
			if (!t) return;
			const action = swipeAction({ dx: t.clientX - from.x, dy: t.clientY - from.y });
			// A SWIPE IS A STEP, BUT IT ARRIVES AS A DRIVE. The finger emits `touchmove` all the
			// way across — eight of them for a 160px flick, measured — and each one stamps the
			// drive clock; only `touchend` can know the gesture was horizontal enough to be a
			// step. So by the time we get here the land has already been told the reader moved
			// the deck, and the step/drive split this file documents was false for one of the
			// five inputs it lists — on touch, which is the surface it was written for.
			// Rewinding the clock to what it was before the gesture is the honest correction:
			// the moves belonged to a gesture that turned out to name a slide, so they were
			// never a drive. A gesture that does NOT resolve to a step keeps its stamps, which
			// is right — an unresolved drag is the reader scrolling. Found by an independent
			// checker.
			//
			// NO SYMPTOM WAS DEMONSTRATED FOR THIS ONE, and that is worth saying rather than
			// implying: a touch has to reach the frame, and the frame existing is what closes
			// the cold window where a lost step is observable — 8 cold-window swipes at 6x
			// throttle all landed correctly, with and without this line. What was wrong was the
			// MODEL: three places in the tree, this file included, listed a swipe among the
			// inputs that do not preempt, and it was the one that did. The line is here because
			// a documented rule the code does not follow is the thing that gets reasoned from
			// next time, not because it fixed a bug anyone hit.
			if (action === 'next' || action === 'prev') driveAtRef.current = from.driveWas;
			if (action === 'next') stepWalk(1);
			else if (action === 'prev') stepWalk(-1);
		},
		[stepWalk],
	);

	/**
	 * THE SCROLL, READ BACK. The walk index was write-only: the bar, the caption, the Step
	 * dropdown and `?s=` were set by a step and never corrected, so a reader who scrolled
	 * — the wheel, a trackpad, a finger, the scrollbar — was told they were still on the
	 * slide they had left. Measured at 1440x900 on `?c=kpi`: a wheel to slide 7 left the
	 * bar reading "1 / 13", and the next press of Next then scrolled them BACKWARDS to
	 * slide 2 (#2124). Every one of those readouts now derives from `readingSlideIndex`.
	 */
	/**
	 * THE DECK'S OWN GEOMETRY CHANGED under a settled scroll — and there is no scroll event
	 * to notice it, which is why this needs its own observer rather than another branch of
	 * `onDeckScroll`. The in-iframe fit agent rescales a freshly written deck a few hundred
	 * milliseconds after it is parsed: measured on a 58-slide gallery, sections went from
	 * 2160px tall to 652 with the scroll left at 2180, so a step taken in the meantime had
	 * aimed at slide 2 and landed on slide 4 with the bar still reading "1 / 58" — and
	 * nothing was ever going to correct it, because the document's height did not clamp the
	 * scroll and no event fired (#2124).
	 *
	 * Two cases, and the split is the same one the rest of this loop makes: a programmatic
	 * scroll still in flight was AIMED at the old geometry, so re-aim it; otherwise the
	 * reader chose this position, so keep it and rename it.
	 */
	const onDeckGeometry = React.useCallback(() => {
		const frame = frameRef.current;
		const w = walkRef.current;
		if (!frame || !w || viewRef.current !== 'read' || previewCollapsedRef.current) return;
		if (landScheduledRef.current) return; // the pane resized; that re-land owns the position
		// RE-LAND, never rename, and never scroll straight away. A rescale is not something
		// the reader did — it is the fit agent moving the deck underneath them — so the right
		// response is to put them back on the slide the index already names. Two weaker
		// versions were measured and both moved the reader a slide: RENAMING reads a frame
		// caught mid-refit and reports whatever happens to sit under the old offset, and
		// scrolling IMMEDIATELY aims at geometry the fit agent has not finished settling and
		// records that transient as the geometry the observer may read back from.
		// `landWalk` already waits for two stable frames and verifies the result, which is
		// exactly what this needs; it is idempotent and epoch-guarded, so a burst of resize
		// ticks collapses into one landing.
		landWalkRef.current();
	}, []);

	/**
	 * THE reconcile. Sets the walk index to whatever the frame is actually showing — and it
	 * is the ONE place that re-reads the index from the frame, which is why the geometry
	 * check lives here rather than at each caller.
	 *
	 * Every caller can fire at a moment the deck has been rescaled but not yet re-landed: the
	 * guard's expiry timer most of all, since it is armed on a delay and knows nothing about
	 * what happened in between. Measured on two resizes 500ms apart, the timer from the first
	 * fired during the second and logged `reconcile 3->2` — reading the first resize's correct
	 * scroll offset against the second's already-rescaled bands.
	 */
	const reconcile = React.useCallback(() => {
		const frame = frameRef.current;
		const w = walkRef.current;
		const win = frame?.contentWindow;
		if (!frame || !w || !win || viewRef.current !== 'read') return;
		const bands = frameBands(frame, walkRef.current?.kind === 'plan');
		// A FRAME WITH NO SLIDES CARRIES NO POSITION, and reading one out of it is fabricating
		// one. `readingSlideIndex` returns 0 for an empty deck by contract, so a caller that
		// does not check writes the title slide over whatever the reader asked for — and the
		// `bandSig` guard below does NOT catch it, because `bandSig([])` is `''` and that is
		// also `bandSigRef`'s initial value, so an empty frame matches on a cold load.
		//
		// This is the hole the cold-load lost step actually came through, and splitting the
		// preemption clock only closed one route into it. The other route is still open
		// without this line: press Next before the deck exists (nothing to scroll to, so
		// `scrollWalk` arms no guard), then nudge the wheel — the drive preempts the land, the
		// land reconciles, and the step is gone. Measured on the shipped build at 6x CPU
		// throttle, 7 runs in 8: the bar back at `1 / 13` with the deck re-landed on slide 1
		// at scrollY 20. An empty frame is the one state where the honest answer is to leave
		// the index alone and let the next land place it.
		if (!bands.length) return;
		// Not the geometry this index was placed against — a re-land is what this needs, and
		// `onDeckGeometry` has already asked for one.
		if (bandSig(bands) !== bandSigRef.current) return;
		const idx = readingSlideIndex(bands, win.scrollY, win.innerHeight, w.index);
		if (idx === w.index) return;
		const moved: Walk = { ...w, index: idx };
		setWalk(moved);
		walkRef.current = moved;
	}, []);
	reconcileRef.current = reconcile;
	React.useEffect(
		() => () => {
			if (guardTimerRef.current) clearTimeout(guardTimerRef.current);
		},
		[],
	);

	const scrollRafRef = React.useRef<number | null>(null);
	const onDeckScroll = React.useCallback(() => {
		// A scroll under a press that is a drag is the reader dragging the deck (`onDeckPress`).
		if (pressRef.current?.drag) userInputAtRef.current = driveAtRef.current = Date.now();
		if (scrollRafRef.current != null) return; // one read per frame
		scrollRafRef.current = requestAnimationFrame(() => {
			scrollRafRef.current = null;
			const frame = frameRef.current;
			const w = walkRef.current;
			if (!frame || !w || viewRef.current !== 'read' || !observeReadyRef.current) return;
			if (previewCollapsedRef.current) return;
			const win = frame.contentWindow;
			if (!win) return;
			// `w.index` is passed so the rule can KEEP it while its slide is still on screen —
			// see the hysteresis clause. Without it the counter fights the stepper wherever the
			// pane shows more than one slide, which on a phone is everywhere.
			const bands = frameBands(frame, walkRef.current?.kind === 'plan');
			// An empty frame carries no position — the same refusal `reconcile` makes, for the
			// same reason: `bandSig([])` is `''`, which matches the initial `bandSigRef`.
			if (!bands.length) return;
			// THE DECK RESCALED UNDER THIS SCROLL — see `bandSigRef`. Not the reader's doing,
			// so not the reader's position; `onDeckGeometry` re-aims and re-records.
			if (bandSig(bands) !== bandSigRef.current) return;
			const idx = readingSlideIndex(bands, win.scrollY, win.innerHeight, w.index);
			// Defer to a programmatic scroll still in flight — a smooth `scrollTo` crosses
			// every slide between here and there — but let it end the moment it ARRIVES,
			// so a reader who scrolls straight out of a step is not ignored for a second.
			const pending = walkScrollRef.current;
			if (pending) {
				// EXPIRY IS CHECKED FIRST, and on the clock rather than on the next event.
				// Releasing it only when a LATER scroll arrives strands a single jumping
				// scroll that lands inside the window and is never followed by another — an
				// in-frame `scrollIntoView`, a fragment jump, a scrollbar drag past the
				// target. Measured: a step to slide 2 followed 80ms later by one jump to
				// slide 10 left the bar reading "2 / 13" with slide 10 filling the pane.
				// Found by an independent checker.
				//
				// …UNLESS IT IS STILL ON ITS WAY (`walkEnRoute`): the window is how long a smooth scroll takes
				// on an idle page, and a loaded one takes longer. Releasing a scroll that is still traveling
				// renames the walk from wherever it happens to be passing, and it then goes on to arrive
				// somewhere else.
				if (Date.now() >= pending.until && !walkEnRoute(pending)) walkScrollRef.current = null;
			}
			if (walkScrollRef.current) {
				const p2 = walkScrollRef.current;
				// THE READER OUTRANKS THE GUARD — on ANY input, which is broader than the rule
				// for the lander (a drive only, see `driveAtRef`). The two differ because they
				// ask different questions: the lander asks "should I still place you", where a
				// step is an instruction to place rather than a reason to stop; the guard asks
				// "is this scroll event mine or yours", where a step means the guard's own
				// scroll is the stale one. A wheel or
				// a drag after this guard was armed means the scroll being reported is theirs,
				// not the tail of ours — and dropping it strands the index for good, because no
				// further scroll event is coming to correct it. Measured under parallel load:
				// a wheel landing inside the 400ms window held the bar at "1 / 13" with the
				// deck five slides away, deterministically on a slow box and never in
				// isolation, which is the shape of race a fuzz walk finds and a demo does not.
				if (userInputAtRef.current > p2.armedAt) walkScrollRef.current = null;
				else if (idx === p2.index) walkScrollRef.current = null;
				else return; // still traveling; the expiry above is the only other way out
			}
			if (idx === w.index) return;
			const moved: Walk = { ...w, index: idx };
			setWalk(moved);
			walkRef.current = moved;
		});
	}, [walkEnRoute]);
	React.useEffect(
		() => () => {
			if (scrollRafRef.current != null) cancelAnimationFrame(scrollRafRef.current);
		},
		[],
	);

	/**
	 * Bind all of the above to the CURRENT frame document, and rebind when a full srcdoc
	 * write replaces it. Called from `onFrameLoad` and after every render, and keyed on the
	 * DOCUMENT's identity rather than a flag — a patch render keeps the same document and
	 * must not re-add a second copy of every listener.
	 */
	const bindDeckInput = React.useCallback(() => {
		const frame = frameRef.current;
		let doc: Document | null = null;
		try {
			doc = frame?.contentDocument ?? null;
		} catch {
			return; // mid-navigation
		}
		const win = doc?.defaultView;
		if (!doc || !win || boundFrameDocRef.current === doc) return;
		boundFrameDocRef.current = doc;
		win.addEventListener('scroll', onDeckScroll, { passive: true });
		win.addEventListener('scroll', () => syncRef.current?.previewScrolled(), { passive: true });
		doc.addEventListener('click', onFrameClick as EventListener);
		// A press in the frame is the reader taking hold of the deck (a scrollbar drag among them): see `onDeckPress`.
		for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'pointermove']) doc.addEventListener(type, onDeckPress as EventListener, { passive: true });
		win.addEventListener('wheel', onDeckDrive, { passive: true });
		// The frame's OWN ResizeObserver, on the filmstrip the fit agent rescales. Created
		// from the frame's window so it belongs to that document and dies with it — there is
		// nothing to disconnect on rebind, which is the same reason none of the listeners
		// above are torn down here.
		const feybon = doc.querySelector('.feybon');
		const RO = (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
		if (feybon && RO) new RO(() => onDeckGeometry()).observe(feybon);
		doc.addEventListener('keydown', onDeckKey as EventListener);
		doc.addEventListener('touchstart', onDeckTouchStart as EventListener, { passive: true });
		doc.addEventListener('touchmove', onDeckDrive, { passive: true });
		doc.addEventListener('touchend', onDeckTouchEnd as EventListener, { passive: true });
		// No teardown: the listeners die with the document they are on. The parent-side
		// copies below are the ones with a lifetime worth managing.
	}, [onDeckScroll, onDeckKey, onDeckTouchStart, onDeckTouchEnd, onDeckDrive, onDeckPress, onDeckGeometry, onFrameClick]);
	bindDeckInputRef.current = bindDeckInput;

	// The parent-side half of the same three verbs: a reader who has not touched the deck
	// still has focus on <body>, and a swipe that starts on the letterbox around the slide
	// never reaches the frame at all.
	React.useEffect(() => {
		const wrap = frameRef.current?.parentElement;
		window.addEventListener('keydown', onDeckKey);
		wrap?.addEventListener('wheel', onDeckDrive, { passive: true });
		wrap?.addEventListener('touchstart', onDeckTouchStart, { passive: true });
		wrap?.addEventListener('touchmove', onDeckDrive, { passive: true });
		wrap?.addEventListener('touchend', onDeckTouchEnd, { passive: true });
		return () => {
			window.removeEventListener('keydown', onDeckKey);
			wrap?.removeEventListener('wheel', onDeckDrive);
			wrap?.removeEventListener('touchstart', onDeckTouchStart);
			wrap?.removeEventListener('touchmove', onDeckDrive);
			wrap?.removeEventListener('touchend', onDeckTouchEnd);
		};
	}, [onDeckKey, onDeckTouchStart, onDeckTouchEnd, onDeckDrive]);

	// A pane that changed SIZE has re-scaled the deck under a scroll position measured
	// against the old geometry, so the reader silently drifts off their slide — measured
	// at 1440→900px mid-walk: the bar still said 3/8 with slide 4 on screen (#2124). One
	// observer covers the window, the split drag, a collapse and an orientation change.
	React.useEffect(() => {
		const wrap = frameRef.current?.parentElement;
		if (!wrap || typeof ResizeObserver === 'undefined') return;
		let t: ReturnType<typeof setTimeout> | null = null;
		// When this burst of resizing began. A reader who moves the deck after it has chosen a
		// position, and the re-land must not take it back. EXACT only when the drive follows the
		// burst's last tick; a wheel in the middle of a continuous drag keeps the reader near
		// where they wheeled (the index reads whatever slide the final geometry puts under their
		// offset), which beats the old behavior of pulling them back. Found by a checker.
		let resizeAt = 0;
		/** The land this resize asked for will not come. */
		const noLand = () => {
			landScheduledRef.current = false;
			if (!landPendingRef.current) document.documentElement.dataset.pgLand = 'done';
		};
		const ro = new ResizeObserver(() => {
			// Claimed SYNCHRONOUSLY, before the debounce: the frame's own rescale lands inside
			// that window, and `onDeckGeometry` must already know a re-land is coming.
			landScheduledRef.current = true;
			document.documentElement.dataset.pgLand = 'pending';
			if (!t) resizeAt = Date.now();
			if (t) clearTimeout(t);
			t = setTimeout(() => {
				t = null;
				if (viewRef.current !== 'read' || previewCollapsedRef.current) return noLand();
				const frame = frameRef.current;
				frame?.contentWindow?.__feybonFit?.();
				// THE READER OUTRANKS THE RE-LAND. A wheel inside the debounce window used to be
				// undone: resize, scroll to slide 4, and 120ms later the deck jumped back to the
				// slide the index still named (the stress spec "a wheel during the post-render
				// landing is obeyed" failed 4 of 4 on main). Adopt their position instead: take
				// the new geometry as the one the index is read against, and read it.
				if (frame && driveAtRef.current >= resizeAt) {
					bandSigRef.current = bandSig(frameBands(frame, walkRef.current?.kind === 'plan'));
					reconcileRef.current();
					return noLand();
				}
				landScheduledRef.current = false;
				landWalkRef.current();
			}, SCROLL_IDLE_MS);
		});
		ro.observe(wrap);
		return () => {
			if (t) clearTimeout(t);
			noLand();
			ro.disconnect();
		};
	}, []);

	// Deck setup operates on whatever deck the reader is walking (§0 amendment):
	// in Explore it reads/writes the walk deck (ephemeral — regenerated on the
	// next walk); in Edit it stays wired to the editor.
	const exploreGetSource = React.useCallback(() => exploreSourceRef.current ?? getSource(), [getSource]);
	const exploreSetSource = React.useCallback(
		(text: string) => {
			exploreSourceRef.current = text;
			freshRender();
		},
		[freshRender],
	);

	// ── Re-render when <html> data-palette / data-mode change ───────────────────
	// Routed through the SAME scheduler as edits (not a direct render(false)) so it
	// honors the in-flight guard: a palette/mode flip landing mid-edit-render would
	// otherwise run a second renderInto concurrently on the one iframe, mutating the
	// shared previewState (frameSig/lastSections) out from under the in-flight patch.
	// The scheduler serializes them; a palette change is a sig change → a full write.
	React.useEffect(() => {
		const root = document.documentElement;
		const obs = new MutationObserver(() => scheduleRender());
		obs.observe(root, { attributes: true, attributeFilter: ['data-palette', 'data-mode'] });
		return () => obs.disconnect();
	}, [scheduleRender]);

	// ── Re-render when the host changes its plugin defaults ─────────────────────
	// `FeybonPlayground.setPluginDefaults` changes what the same source renders (a deck that
	// relied on a default plugin loses it) with no edit, and fires PLUGIN_DEFAULTS_EVENT. The
	// editor re-lints on it (editor.js); the preview kept the render made under the old defaults
	// until the next keystroke. Through the same scheduler as an edit, for the in-flight guard above;
	// the defaults are part of every render-cache key, so the render it schedules is a real one.
	// The event's NAME, not an import of `@/lib/plugin-admission` (PLUGIN_DEFAULTS_EVENT): that module
	// statically imports the lint bundle, which this page loads lazily, and importing it for one
	// string made the bundle eager (+110 KB gzip, the route budget's ceiling). editor.js does the same.
	React.useEffect(() => {
		window.addEventListener('feybon:plugin-defaults', scheduleRender);
		return () => window.removeEventListener('feybon:plugin-defaults', scheduleRender);
	}, [scheduleRender]);

	// Trigger the on-demand engine load once the chrome has mounted/painted. The
	// preview is core to the playground, so load it promptly (on idle / next
	// tick) — but NOT eagerly in <head>, so the toolbar + editor host paint
	// first. The render loop already polls window.FeybonPlayground, so the first
	// render fires as soon as the bundle resolves.
	React.useEffect(() => {
		const engine = engineRef.current;
		// Kick the theme CSS fetch off in PARALLEL with the engine-bundle load
		// (not behind it) — the render loop's ready() poll otherwise means
		// renderInto's theme fetch never starts until the engine already has.
		const start = () => {
			let first = starter;
			try {
				first = localStorage.getItem(SOURCE_KEY) || starter;
			} catch {
				/* a blocked store: the starter deck is the best guess */
			}
			engine.prefetchTheme?.(first);
			engine.ensure();
		};
		const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
		if (ric) {
			ric(start);
		} else {
			const t = setTimeout(start, 0);
			return () => clearTimeout(t);
		}
	}, [starter]);

	// Cleanup any pending timer on unmount.
	React.useEffect(() => {
		return () => {
			if (timerRef.current) clearTimeout(timerRef.current);
		};
	}, []);

	// `pane` is the SINGLE source of truth for which pane is active; the body
	// data-pane attribute (the mobile single-pane layout keys off it —
	// playground.css `body[data-pane='…']`) mirrors it from one effect. The mode
	// toggle (setViewMode) drives `pane`: Explore → preview (deck), Edit → edit
	// (editor). Setting data-pane in one place keeps it in sync no matter how the
	// pane changed (mode flip OR a gallery load's `toPreview`).
	React.useEffect(() => {
		document.body.setAttribute('data-pane', pane);
		// Reveal a deck that was rendered while this pane was display:none (0-width):
		// on mobile the inactive pane is hidden, so a component/variant pick renders
		// the deck into a zero-width iframe and the FIT gate keeps `.feybon` hidden
		// (it can't scale a 0-width box). This effect runs AFTER the attribute above
		// makes the pane visible, so re-running the in-iframe FIT agent now measures
		// the real width and flips the deck visible. Direct (not a re-render) so it
		// can't race the fresh srcdoc write on a gallery/pick load. (The Drawing Board's
		// pane machine did the same — set data-pane THEN render — before it was removed.)
		if (pane === 'preview') frameRef.current?.contentWindow?.__feybonFit?.();
	}, [pane]);
	React.useEffect(() => () => document.body.removeAttribute('data-pane'), []);


	// ── Walk bar derivations (cheap; recomputed per render) ─────────────────────
	const walkVariantLabels = React.useMemo(() => {
		if (walk?.kind !== 'plan') return {};
		const out: Record<string, string> = {};
		for (const v of catalog[walk.plan.name]?.variants || []) out[v.key] = v.label;
		return out;
	}, [walk, catalog]);
	// The step jump list (consolidates the old variant Select + chip strip): one
	// entry per slide in the plan, labeled by its kind.
	const walkChips = walk?.kind === 'plan' ? walk.plan.slides.map((s) => ({ key: s.kind, label: walkChipLabel(s.kind, walkVariantLabels) })) : [];
	const walkCount = walk ? (walk.kind === 'plan' ? walk.plan.slides.length : walk.count) : 0;
	const walkSlide = walk?.kind === 'plan' ? walk.plan.slides[walk.index] : null;
	const stepValue = walkSlide?.kind ?? '';
	const walkAtEnd = walk != null && walk.index >= walkCount - 1;
	const walkNextComp = walk?.kind === 'plan' && walkAtEnd ? adjacentLayout(walkOrder, walk.plan.name, 1) : null;
	const walkPrevComp = walk?.kind === 'plan' && walk.index === 0 ? adjacentLayout(walkOrder, walk.plan.name, -1) : null;
	const onWalkChip = React.useCallback((key: string) => {
		const w = walkRef.current;
		if (w?.kind !== 'plan') return;
		userInputAtRef.current = Date.now();
		const at = resolvePlanStep(w.plan, key);
		const moved: Walk = { ...w, index: at.index };
		setWalk(moved);
		walkRef.current = moved;
		scrollWalkRef.current(true);
	}, []);

	// The map's two ties to the preview. Explore reports the walk's page; a pick goes through the walk
	// (so its scroll guards hold) or, in Edit, straight to a scroll.
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new render (mapRendered) can add or split slides, which moves the page.
	const mapWalkPage = React.useMemo(() => {
		if (!mapOn || view !== 'read' || !walk) return null;
		if (walk.kind === 'deck') return walk.index;
		const frame = frameRef.current;
		const first = frame ? walkUnits(frame, true)[walk.index]?.[0] : null;
		if (!frame || !first) return null;
		const page = walkUnits(frame, false).findIndex((u) => u[0] === first);
		return page >= 0 ? page : null;
	}, [mapOn, view, walk, mapRendered]);
	// Bring the preview to a page. The one mover for every pick (a map tile) and for the caret's follow:
	// Explore goes through the walk (so its scroll guards hold), Edit scrolls the filmstrip. `follow` is the
	// caret asking, which a page already mostly on screen does not need. False means "not yet" (the preview is
	// collapsed or not laid out), and the sync tries again.
	const showPreviewPage = React.useCallback<SyncPorts['show']>(
		(page, opts) => {
			const frame = frameRef.current;
			if (!frame) return false;
			const w = walkRef.current;
			if (viewRef.current === 'read' && w) {
				if (w.kind === 'deck') gotoIndex(page);
				else {
					const el = walkUnits(frame, false)[page]?.[0];
					const group = walkUnits(frame, true).findIndex((u) => el && u.includes(el));
					if (group >= 0) gotoIndex(group);
				}
				return true;
			}
			if (previewCollapsedRef.current) return false;
			const win = frame.contentWindow;
			if (!win || frame.clientHeight === 0) return false;
			// Edit: bring the page's slides in, then scroll to it.
			mountAroundIndex(page);
			const band = frameBands(frame)[page];
			if (!band) return false;
			const inset = Math.max(0, (win.innerHeight - band.height) / 2);
			const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
			// Clamped to where the document can scroll, so the sync can tell "arrived" from "still on its way" (see `show`).
			const se = frame.contentDocument?.scrollingElement;
			const want = Math.max(0, band.top - inset);
			const top = se?.scrollHeight ? Math.min(want, Math.max(0, se.scrollHeight - se.clientHeight)) : want;
			win.scrollTo({ top, behavior: opts.instant || reduce ? 'auto' : 'smooth' });
			return top;
		},
		[gotoIndex, mountAroundIndex],
	);
	showPageRef.current = showPreviewPage;
	const mapOptions = React.useMemo(() => ({ themeBase, runtimeUrl, engineUrl, dagreUrl }), [themeBase, runtimeUrl, engineUrl, dagreUrl]);

	// <main>, not <div>: this island IS the page body under the site header, so without
	// it the Playground shipped with no main landmark at all and the toolbar rows sat in
	// no landmark either (axe: landmark-one-main + region x2). `contents` stays — the
	// element must not introduce a box; a landmark role IS exposed on a display:contents
	// element, and the site axe gate is what holds that true rather than this comment.
	return (
		<main className="lx-ui contents">
			{/* The page's one H1, visually hidden — the visible label is the branded site
			    header, which is chrome, not a heading. */}
			<h1 className="sr-only">Feybon playground</h1>
			<PlaygroundTourCard />
			{/* Chart detail reveal — the shared parent-hosted layer + its popover (PREVIEW mode:
			    reveal whichever chart is under the pointer as the author edits). */}
			<ChartDetailLayer ref={chartDetailRef} getFrame={() => frameRef.current} getStage={() => frameRef.current?.parentElement ?? null} hoverAny />
			{/* Toolbar — one row: mode toggle · component · step · setup · galleries. */}
			<div className="pg-bar">
				{/* Explore / Edit — a compact two-icon toggle (◱ view the deck · ✎ edit
				    its markdown). Explore renders the deck; Edit opens the current slide's
				    source in the editor (2026-07-06 simplification). */}
				{exploreAvailable && (
					<div className="pg-mode" role="tablist" aria-label="Playground mode">
						{/* data-pg-mode is the stable hook the PRE-PAINT seed styles through
						    (playground.css): until the island hydrates, `view` is this component's
						    default and not the boot resolution, so the SSR markup marks Edit active
						    even on an Explore boot. The seed knows better and the stylesheet paints
						    from it; the class below takes over the moment the seed is dropped. */}
						<button
							type="button"
							role="tab"
							data-pg-mode="read"
							aria-selected={view === 'read'}
							aria-label="Explore"
							title="Explore — view the deck"
							className={`pg-mode-btn${view === 'read' ? ' is-active' : ''}`}
							onClick={() => setViewMode('read')}
						>
							<Eye aria-hidden="true" />
						</button>
						<button
							type="button"
							role="tab"
							data-pg-mode="edit"
							aria-selected={view === 'edit'}
							aria-label="Edit"
							title="Edit — the current slide's markdown"
							className={`pg-mode-btn${view === 'edit' ? ' is-active' : ''}`}
							onClick={() => setViewMode('edit')}
						>
							<SquarePen aria-hidden="true" />
						</button>
					</div>
				)}
				<div className="pg-bar-pickers">
					<div className="pg-picker pg-template-picker">
						<label className="pg-picker-label" htmlFor="pg-template-trigger">
							Component
						</label>
						<ComponentPicker
							components={components}
							lenses={lenses}
							current={currentName}
							pending={!hydrated || !classReaderReady}
							detached={!draftLayout}
							query={pickerQuery}
							onQueryChange={onPickerQuery}
							lensId={pickerLens}
							onLensChange={onPickerLens}
							onPick={onPickLayout}
						/>
					</div>
					<div className="pg-picker pg-step-picker">
						<label className="pg-picker-label" htmlFor="pg-step">
							Step
						</label>
						{/* Step jump list — consolidates the old variant Select AND the walk
						    chip strip: every slide in the deck (title, default, each variant,
						    stress, compositions, anti-patterns, see-also). Prev/Next step; this
						    jumps. Disabled in Edit or without a walk. */}
						{/* The value is shown only where it MEANS something. In Edit this control is
						    disabled — there is nothing to jump — yet it used to fill in with the
						    warmed walk's first step a second and a half after load, so a dead
						    dropdown quietly changed from "—" to "Title" while the visitor watched
						    (#1563). Empty means "no step selected", which is the truth here. */}
						<Select value={view === 'read' ? stepValue : ''} onValueChange={onWalkChip} disabled={view !== 'read' || walkChips.length === 0}>
							<SelectTrigger id="pg-step" size="sm" aria-label="Jump to slide" className="w-full">
								<SelectValue placeholder="—" />
							</SelectTrigger>
							<SelectContent>
								{walkChips.map((c) => (
									<SelectItem key={c.key} value={c.key}>
										{c.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				</div>
				<div className="pg-bar-actions">
					<span className={`pg-status${isError ? ' err' : ''}`} role="status" aria-live="polite">
						{status}
					</span>
					{/* ≤560px hides .pg-status — render errors must still reach the phone.
					    The badge appears only when there IS an error (CSS gates it to the
					    narrow layout); tapping it expands the full message inline. */}
					{isError && (
						<button
							type="button"
							className="pg-status-badge"
							aria-expanded={errorOpen}
							aria-label="Show render error"
							onClick={() => setErrorOpen((v) => !v)}
						>
							!
						</button>
					)}
					{/* Focus — hide the toolbar so the deck (Explore) or editor (Edit) owns
					    the full height. The walk bar stays, so stepping is never lost; a
					    floating pill (below) brings the toolbar back. */}
					<Button
						type="button"
						variant="outline"
						size="sm"
						aria-label="Slide map"
						aria-pressed={mapOn}
						title="Slide map — a rail of every slide beside the preview"
						onClick={toggleMap}
					>
						<GalleryVerticalEnd aria-hidden="true" />
						<span className="hidden sm:inline">Map</span>
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						aria-label="Focus"
						aria-pressed={focusMode}
						title="Focus — hide the toolbar to reclaim space"
						onClick={toggleFocus}
					>
						<Maximize2 aria-hidden="true" />
						<span className="hidden sm:inline">Focus</span>
					</Button>
					{/* Debug lives inside Deck setup (Preview · debug) — no separate icon. */}
					<DeckSetupSheet
						getSource={view === 'read' ? exploreGetSource : getSource}
						setSource={view === 'read' ? exploreSetSource : setSource}
						palettes={palettes}
						finishes={finishes}
						configured={configured}
					/>
					<GalleriesSheet
						groups={galleryGroups}
						resetTarget={resetTarget && catalog[resetTarget] ? resetTarget : ''}
						resetArm={!draftIsPristine()}
						onLoadGallery={onLoadGallery}
						loadExampleIndex={galleriesBase ? loadExampleIndex : undefined}
						onLoadExample={onLoadExample}
						onResetExample={onResetExample}
					/>
				</div>
			</div>

			{/* Focus restore — a slim floating pill shown only in focus mode; the one
			    way back to the toolbar the CSS has hidden. */}
			{focusMode && (
				<button
					type="button"
					className="pg-focus-restore"
					aria-label="Exit focus"
					title="Exit focus — show the toolbar"
					onClick={toggleFocus}
				>
					<Minimize2 aria-hidden="true" />
				</button>
			)}

			{/* The Walk bar — Explore's stepping (Prev · N / M · Next + caption). ALWAYS
			    mounted, including on the server and before any plan has been fetched (#1588):
			    in Explore it is chrome, not walk state, and mounting it with the walk meant a
			    ~100px band arriving a second after the deck and shoving it up mid-read. Its
			    height cannot vary (see WalkBar + playground.css), so the pane it shares the
			    column with has one geometry for the whole load. CSS hides it in Edit — where the
			    tour's reveal hook still needs it findable. Stepping jumps; the step dropdown
			    above jumps directly. Edit-this-slide and the transcript are gone — flip to Edit. */}
			<WalkBar
				index={walk?.index ?? 0}
				count={walkCount}
				caption={walk ? walkSlide?.caption || '' : bakeCaption || ''}
				baked={!walk && !!bakeCaption && !walkNotice}
				onPrev={() => stepWalk(-1)}
				onNext={() => stepWalk(1)}
				nextLabel={walkNextComp ? `Next layout: ${walkNextComp} →` : null}
				prevDisabled={!walk || (walk.index === 0 && !walkPrevComp)}
				nextDisabled={!walk || (walkAtEnd && !walkNextComp)}
				notice={walkNotice}
				mapSlot={mapStacked && mapEver ? { ref: setWalkMapEl, on: mapOn } : undefined}
			/>

			{/* Parked handoff: an external "Open in Playground" arrived over a dirty
			    draft. Apply consumes the key; Not now keeps it parked (nothing lost). */}
			{pendingHandoff && pendingHandoff.ts !== dismissedTs && (
				<section className="pg-handoff-bar" aria-label="Incoming deck">
					<span className="pg-handoff-msg">
						A deck from <strong>{pendingHandoff.from}</strong> is waiting — your current draft is unsaved work.
					</span>
					<button type="button" className="pg-handoff-apply" onClick={() => applyHandoff(pendingHandoff)}>
						Replace draft
					</button>
					<button type="button" className="pg-handoff-later" onClick={() => setDismissedTs(pendingHandoff.ts)}>
						Not now
					</button>
				</section>
			)}

			{/* Mobile error detail: the ≤560px layout hides the status line, so the
			    badge expands the full message here (visible at every width). */}
			{isError && errorOpen && (
				<div className="pg-error-detail" role="alert">
					{status}
					<button type="button" onClick={() => setErrorOpen(false)} aria-label="Dismiss error detail">
						✕
					</button>
				</div>
			)}

			{/* Lifted over the walk bar (WalkBar registers it, studio/toast-lift.ts): at the bottom of a phone it holds Prev
			    and Next, and a bottom toast spans the width. */}
			<Toaster offset={LIFTED_OFFSET} mobileOffset={LIFTED_MOBILE_OFFSET} />

			{/* Editor | preview split — react-resizable-panels Group (2026-07-19). Two
			    collapsible Panels + one Separator; each pane collapses to a labeled
			    rail (collapsedSize = RAIL_W) rendered INSIDE the collapsed pane, the
			    pane's real content kept mounted + inert so CodeMirror history and the
			    preview iframe survive the 0-width interlude. Disabled below the tab
			    breakpoint (the same 820px string as the mobile CSS) — there the
			    body[data-pane] tabs own layout. */}
			<ResizablePanelGroup
				id="pg-split"
				className="pg-split"
				orientation="horizontal"
				disabled={!splitActive}
				{...split.groupProps}
				data-split-collapsed={splitActive && split.collapsed ? split.collapsed : undefined}
				data-split-dragging={split.dragging ? '' : undefined}
			>
				<ResizableSplitPanel
					split={split}
					side="a"
					id={PG_SPLIT_PANEL_IDS[0]}
					className="pg-pane editor"
					minSize={PG_SPLIT_MIN.editor}
					defaultSize={String(PG_SPLIT_DEFAULTS.editor)}
					collapsedSize={RAIL_W}
				>
					<section id="pg-pane-editor" className="pg-pane-inner" inert={splitActive && split.collapsed === 'a' ? true : undefined}>
						<div className="pg-pane-label">
							Markdown
							<span className="pg-pane-label-spacer" />
							{splitActive && (
								<button
									type="button"
									className="pg-pane-collapse"
									aria-label="Collapse editor"
									title="Collapse editor"
									onClick={() => collapseFromHeader('a')}
								>
									<PanelLeftClose aria-hidden="true" />
								</button>
							)}
						</div>
						<EditorHost initialDoc={starter} vocab={lintVocab} onChange={onEdit} onReady={onEditorReady} onSelection={onEditorSelection} onScroll={onEditorScroll} />
					</section>
					<button
						type="button"
						data-slot="split-rail"
						data-side="a"
						className="pg-rail"
						aria-label="Expand editor"
						aria-expanded={splitActive && split.collapsed === 'a' ? false : undefined}
						title="Expand editor"
						onClick={() => split.expand('a')}
					>
						<ChevronRight aria-hidden="true" className="pg-rail-chevron" />
						<span className="pg-rail-label">Markdown</span>
					</button>
				</ResizableSplitPanel>
				<ResizableHandle aria-label="Resize editor and preview" elementRef={split.handleRef} />
				<ResizableSplitPanel
					split={split}
					side="b"
					id={PG_SPLIT_PANEL_IDS[1]}
					className="pg-pane preview"
					minSize={PG_SPLIT_MIN.preview}
					defaultSize={String(PG_SPLIT_DEFAULTS.preview)}
					collapsedSize={RAIL_W}
				>
					<section id="pg-pane-preview" className="pg-pane-inner" inert={splitActive && split.collapsed === 'b' ? true : undefined}>
						<div className="pg-pane-label">
							Rendered slides
							<span className="pg-pane-label-spacer" />
							{splitActive && (
								<button
									type="button"
									className="pg-pane-collapse"
									aria-label="Collapse preview"
									title="Collapse preview"
									onClick={() => collapseFromHeader('b')}
								>
									<PanelRightClose aria-hidden="true" />
								</button>
							)}
						</div>
						<div className="pg-preview-row" data-map={mapOn ? (mapStacked ? 'stacked' : 'side') : undefined}>
						<div className="pg-preview-wrap">
							{/* Instant-shell box — SSR'd empty; the pre-paint replay (playground.astro)
							    injects a returning visitor's cached first slide into it before hydration,
							    and React adopts that HTML here (dangerouslySetInnerHTML) so nothing wipes
							    it. Sits behind the transparent #preview iframe (like the skeleton) and is
							    dismissed on first live render. Empty + display:none when there's no snapshot. */}
							<div
								id="pg-ssr-slidebox"
								className="pg-ssr-shell"
								aria-hidden="true"
								suppressHydrationWarning
								{...(shellHtml != null ? { dangerouslySetInnerHTML: { __html: shellHtml } } : {})}
							/>
							<iframe id="preview" ref={frameRef} title="Rendered slides preview" onLoad={onFrameLoad} data-stage={stage ? '' : undefined} />
							{/* Jump to the first or last slide: binds to the frame's own document and rebinds on each load. */}
							<React.Suspense fallback={null}>
								<QuickScroll root={frameRef} label="slides" />
							</React.Suspense>
						</div>
						{mapEver && mapRendered && hub && (!mapStacked || walkMapEl) && (
							<div className="pg-map" hidden={!mapOn}>
								<Frozen active={mapOn}>
								<React.Suspense fallback={null}>
									<PlaygroundMap
										hub={hub}
										rendered={mapRendered}
										getIndex={getMapIndex}
										geom={lastGeomRef.current}
										walkPage={mapWalkPage}
										palettes={palettes}
										options={mapOptions}
										orientation={mapStacked ? 'horizontal' : 'vertical'}
										portal={mapStacked ? walkMapEl : null}
									/>
								</React.Suspense>
								</Frozen>
							</div>
						)}
						</div>
					</section>
					<button
						type="button"
						data-slot="split-rail"
						data-side="b"
						className="pg-rail"
						aria-label="Expand preview"
						aria-expanded={splitActive && split.collapsed === 'b' ? false : undefined}
						title="Expand preview"
						onClick={() => split.expand('b')}
					>
						<ChevronLeft aria-hidden="true" className="pg-rail-chevron" />
						<span className="pg-rail-label">Rendered slides</span>
						{/* Never edit blind: a render failure while collapsed lights the rail. */}
						{isError && <span aria-hidden="true" className="pg-rail-error-dot" />}
					</button>
				</ResizableSplitPanel>
			</ResizablePanelGroup>
		</main>
	);
}

export default PlaygroundApp;
