import { Check, ChevronLeft, ChevronRight,  EyeOff, Grid2x2, Maximize, Minimize, Minimize2, Monitor, MousePointer2, Pause, Play, RotateCcw, Rows3, Sparkles, StickyNote, Timer, Users, Volume2, VolumeX, X } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { type ChartDetailHandle, ChartDetailLayer } from '@/components/chart-detail-layer';
import DeckPreview from '@/components/DeckPreview';
import { slidesStep } from '@/components/studio/export-options';
import { bindPresentMedia, setPresentPlaybackState } from '@/components/studio/present/present-media';
import { buildPlanFromMetas, metasFromSource } from '@/components/studio/present/rehearsal.js';
import { SMOKE_CSS } from '@/components/studio/present/smoke.js';
import { STAGE_CHROME_CSS } from '@/components/studio/present/stage-chrome.js';
import { createStageController } from '@/components/studio/present/stage-window.js';
import { stepFrom } from '@/components/studio/present/step-from';
import { useLensEligibility } from '@/components/studio/present/use-lens-eligibility';
import { hintFadeClass, usePresentHint } from '@/components/studio/present/use-present-hint';
import { type StepAsk, usePresentPlace } from '@/components/studio/present/use-present-place';
import { voicePillLabel } from '@/components/studio/present/voice-pill-label';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tip } from '@/components/ui/tooltip';
import { type PaceName, slideBeatMs } from '@/lib/cadenza';
import { useLensPlaces, withPresentedPlaces } from '@/lib/lens-places';
import { FULL_LENS_ID, type LensProjection, type LensRegistry } from '@/lib/lente-host';
import { deckPluginsOff } from '@/lib/plugin-admission';
import { alreadyGreets, alreadyThanks, BOOKEND_GAP_MS, greetingPeriod, greetingText, resolveBookends } from '@/lib/resolve-bookends';
import { DELIVERY_STYLES, frontMatterDelivery, resolveDelivery } from '@/lib/resolve-delivery';
import { frontMatterLang, termsSpokenMap } from '@/lib/resolve-narration';
import { frontMatterPace, resolvePaceName } from '@/lib/resolve-pace';
import { CHROME_CHANGE_EVENT } from '@/lib/site-chrome';
import { slideFrameStyle } from '@/lib/slide-frame';
import { cn } from '@/lib/utils';
import { createStage, type Stage as VetrinaStage } from '@/lib/vetrina/index.js';
import { beatOverride, DEFAULT_LOOKAHEAD, onNarrationPrefsChange, pacePref, resolveLookahead } from '@/playground/narration-prefs.js';
// The chart narrators live once in lib/core/chart-narration.js (HARD RULE #1),
// bundled to the browser via read-along-core — the SAME kernel the CLI/export
// narrates chart slides from, so a given chart slide narrates identically on both
// surfaces (they agree on which Markdown is a chart slide under the house `---`-per-
// section convention; the export aligns to rendered sections, this to the `---` set). #902
import { narrateChartScript } from '@/playground/read-along-core.generated.js';
import { applyReadAloudDebugParam, onReadAloudOverlayEnabledChange, readAloudOverlayEnabled } from '@/playground/readaloud-overlay-prefs';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
// The frozen shared transport kernel (HARD RULE #1) — the SAME swipe geometry the
// vanilla export player uses, so a swipe means the same thing in both surfaces.
import { frontMatterMatch } from '../../../../lib/core/front-matter-fence.mjs';
import { feybonCutAdapter } from '../../../../lib/core/lente-cut.mjs';
import { keyAction, PRESENT_KEYMAP, stepMove } from '../../../../lib/core/present-transport.mjs';
import { slideSourceHidden } from '../../../../lib/diagnostics/slice-equivalence-core.mjs';
import { type PresentLens, presentationPairs } from '../../lib/deck-lint';
import { exitFullscreen, fullscreenSupported, isFullscreen, toggleFullscreen, watchFullscreen } from '../../lib/fullscreen';
import { attachPreviewZoom, type PreviewZoomHandle } from '../../lib/preview-zoom';
import { useLandscapePhone } from '../../lib/use-breakpoint';
import { attachLinkHold, noSelect } from '../../playground/link-hold-host.js';
import { attachLinkPress } from '../../playground/link-press';
import { SLIDE_SEP } from './deck-ops';
import { createGuideConductor, guideStageTheme } from './guide-conductor';
import { LENSES, LensPicker, lensEntriesFrom } from './lens-picker';
import { WakeKeeper } from './live/live-wake';
import { narrationDeck, resolveNarration } from './narration-resolve';
import { PresentCaption } from './PresentCaption';
import { PresentRail } from './PresentRail';
import { presentPageRuns } from './page-runs';
import { mayHavePaneSlides } from './pane-probe';
import { cueDisplayText, guideAimFor, guideAimIn, guideCueFor, guideCueInDoc, type SceneRef, type SceneStyle, sceneCue, shownSection as shownSlideSection } from './present-guide';
import { type PlayClaim, playClaimStep } from './present-play-claim';
import { PLAY_WAIT_MS, type PlayWait, readingIsFinal } from './present-play-wait';
import { isSectionBoundary, sectionsFromSlides } from './present-sections';
import ReadAloudOverlay from './ReadAloudOverlay';
import { narrationCanSynthesize, narrationLatencyKey, narrationReadiness, narrationStage, prefetchFrontOf, sentenceHash, setRoomClipSource, slideToSpeech, spokenSentencesPerSlide, useReadAloud, useSelectedVoiceLabel, warmNarrationWindow } from './read-aloud';
import { sizeFromSource, sizeRatio } from './slide-size';
import { deckVenue, defaultVenue, familyForAspect, type VenueName, venueOption, venueOptionsFor, withVenue } from './venue';

/** Emphasis spans over a slide's narration text — char offsets from the shared projection. */
type EmphasisSpans = readonly { start: number; end: number; weight: number }[];

import { notify } from '@/lib/notify';
import { slideNote } from '../../../../lib/core/slide-notes.mjs';
import { mergeReadiness, readinessWindow } from './readiness-window';
import { SlideOverview } from './SlideOverview';
import { hasDrawnFence } from './slide-thumb';
import { buildStageDocument } from './studio-stage';

// Present = a verb (plan §17): a full-screen takeover you ENTER and exit, with a
// reader-facing lens switch that actually RESHAPES the deck (meet the reader where
// they want to go) and real slide navigation (←/→/Space). The slide is the live
// engine render.
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Stable empty identities. Both feed memo/state comparisons that run on the audio thread —
// a fresh `[]` each pass would defeat exactly the re-render narrowing they exist for.
const EMPTY_SENTENCES: string[][] = [];
/** Is this focus a KEYBOARD focus? jsdom and old engines that lack `:focus-visible` count every focus as one. */
function focusVisible(target: EventTarget): boolean {
	try {
		return (target as Element).matches(':focus-visible');
	} catch {
		return true;
	}
}
// How long a silent slide the presenter moved to mid-play stays up before continuous play moves on (carryPlay).
const SILENT_DWELL_MS = 4000;
// The rotation hold (see `settling`): frames the window size must hold still, and the most it may ever take.
const ROTATE_STILL_FRAMES = 6;
// How long after a gesture starts its click still belongs to it (a tap's click follows its touchstart within a few frames).
const TAP_WINDOW_MS = 1000;
// How close a pointerdown and a touchstart must be to belong to the same touch (they arrive in the same task).
const SAME_TOUCH_MS = 100;
const ROTATE_SETTLE_MAX_MS = 1200;
// A toggle that is ON reads as a SOLID accent pill, an OFF one as an outline. The old on-state, a tinted
// outline, sat too close to off: in the dark theme CC, Voice and Rail on looked like Guide off (owner, 2026-11-20).
const ON_PILL = 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]';
/**
 * The voice's load, traced around the Voice button (owner, 2026-12-06: a ring, no tooltip, no counter). The track is
 * the button's own outline; the arc grows clockwise from the top-left as the model downloads, and with no progress
 * reported yet it is the faint track alone. Drawn as SVG (HARD RULE #29); `pathLength` makes the dash a percentage
 * whatever the pill's width, and a `rx` larger than half the height clamps to the pill's round ends.
 */
function VoiceLoadRing({ progress }: { progress: number | null }) {
	const pct = Math.max(0, Math.min(100, Math.round((progress ?? 0) * 100)));
	return (
		// OUTSIDE the button, 3px clear of its edge: drawn on the edge, an accent arc vanished into an accent-filled (on)
		// button. The track is the hairline the arc fills.
		<svg aria-hidden="true" data-voice-ring={pct} className="pointer-events-none absolute -inset-[5px] h-[calc(100%+10px)] w-[calc(100%+10px)] overflow-visible">
			<rect x="1" y="1" rx="999" pathLength={100} className="fill-none stroke-[var(--border)]" style={{ width: 'calc(100% - 2px)', height: 'calc(100% - 2px)' }} strokeWidth={1.5} />
			<rect x="1" y="1" rx="999" pathLength={100} strokeDasharray={`${pct} 100`} className="fill-none stroke-[var(--accent)] transition-[stroke-dasharray] duration-300 motion-reduce:transition-none" style={{ width: 'calc(100% - 2px)', height: 'calc(100% - 2px)' }} strokeWidth={2} strokeLinecap="round" />
		</svg>
	);
}
/** A held Play (present-play-wait.ts), traced round the transport: an arc that turns, or a still one where motion is reduced. */
function PlayWaitRing() {
	return (
		<svg aria-hidden="true" data-play-ring="" viewBox="0 0 52 52" className="pointer-events-none absolute -inset-1 size-[calc(100%+8px)] animate-spin fill-none motion-reduce:animate-none">
			<circle cx="26" cy="26" r="25" className="stroke-[var(--border)]" strokeWidth={1.5} />
			<circle cx="26" cy="26" r="25" pathLength={100} strokeDasharray="28 100" className="stroke-[var(--accent)]" strokeWidth={2} strokeLinecap="round" />
		</svg>
	);
}
const EMPTY_SENTENCES_N: number[] = [];
/** Cheap elementwise compare, so an unchanged readiness poll keeps its array identity. */
function sameFractions(a: number[], b: number[]): boolean {
	if (a === b) return true;
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}

// The narration-source priority read-aloud speaks: an author's `<!-- @say{…} -->`
// — else a recognized chart's
// computed facts — else the component-aware DOM projection (`projectDeckSpeech`, the SAME
// shared kernel the CLI export narrates, run in-browser) — else, until that projection is
// ready, the generic markdown flatten. The projection is the unification: it makes live
// read-aloud speak a deck exactly as the exported captions do (label-first KPIs,
// hidden-gloss handling, stripped URLs). Resolved per-index (below, `narrationAt`) so the
// current slide's reader AND the autoplay warm-ahead prefetch derive the same text.
//
// A SPEAKER NOTE IS NOT IN THAT LIST. It was the top rung once, and this comment went on
// saying so after the rung was removed — while `narrationAt` below says "NO NOTE RUNG" and
// `narration-resolve.ts` carries the reasoning. A note is the author's alone; it reaches
// the presenter's own panel and nothing else. The stale half of this sentence is what an
// e2e journey spec was written against, so it waited on a caption the code is built to
// keep out.

// A reader-facing explanation for a withheld lens. Fail-closed projection (design §6.3) never shows the
// full deck as a fallback for a scoped lens — it says, plainly, why the view isn't available, so the
// author can see (in Present) that an unapproved / stale / empty lens is gated exactly as a reader will.
const UNAVAILABLE_COPY: Record<string, { title: string; body: string }> = {
	unapproved: { title: 'This view is awaiting approval', body: 'A human hasn’t approved this reader view yet, so it isn’t shown. Approve it in the Reader views panel to make it readable.' },
	drifted: { title: 'This view is out of date', body: 'The deck changed since this view was approved, so it’s withheld until re-approved. Re-approve it in the Reader views panel.' },
	empty: { title: 'This view has no slides', body: 'No slide is tagged into this view, so there’s nothing to present. Tag slides into it, then approve.' },
	hidden: { title: 'This view isn’t available', body: 'This reader view is hidden.' },
	unknown: { title: 'This view doesn’t exist', body: 'No reader view by that name is defined for this deck.' },
};

/**
 * Is the console wide enough for its side panel? `lg` in Tailwind's scale, asked in JS
 * rather than left to a `hidden lg:flex` class — because the panel carries a LIVE ENGINE
 * FRAME (the next-slide preview), and a CSS-hidden one is still mounted, still rendering
 * and still costing memory on the device least able to spare it. The gallery keeps a
 * budget on exactly this (`docs/e2e/gallery-preview-budget.spec.ts`); a frame nobody can
 * see should not be in it. One rule also means the panel is either fully there or fully
 * absent, with no width band where its box shows and its preview is empty.
 */
function useConsolePanel(): boolean {
	return useMinWidth('(min-width: 1024px)');
}

/** Does `query` match right now? Kept current across resizes. */
function useMinWidth(query: string): boolean {
	const [wide, setWide] = React.useState(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false));
	React.useEffect(() => {
		const mq = window.matchMedia(query);
		const update = () => setWide(mq.matches);
		update();
		mq.addEventListener('change', update);
		return () => mq.removeEventListener('change', update);
	}, [query]);
	return wide;
}

type RehearsalBeat = { at: number; kind: string; text: string; hold: number };
type RehearsalSlide = { index: number; target: number; why: string; beats: RehearsalBeat[] };
type RehearsalPlan = { totalTarget: number; suggestMinutes: number; slides: RehearsalSlide[] };

/** A short fingerprint of a slide's text (FNV-1a), so a follower can find the presenter's slide by what it
 *  says when its own frozen deck differs. Not a security measure: the transport is already host-only. */
function slideHash(text: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
	return (h >>> 0).toString(16);
}

/** Present together in a live session (engineering/decisions/2026-10-20-live-uniform-experience.md §7.2). */
export type PresentLive = {
	/** This browser presents to everyone: where its Present is, as it moves. */
	onTransport?: (t: { idx: number; page: number; lens: string; hash: string; voice: boolean; step?: number }) => void;
	/** Where this Present is, as it moves; null when it closes or this person is following someone else's. Lets a
	 *  member who follows this person open Present at the same place. */
	onPlace?: (p: { idx: number; page: number; lens: string; hash: string; step?: number } | null) => void;
	/** This browser presents to everyone with Voice on: how it answers a member's request for one sentence's clip.
	 *  It serves only what this device already holds. Called with null when it stops. */
	serveClips?: (serve: ((hash: string) => Promise<{ bytes: Uint8Array; mime: string; lead?: number } | null>) | null) => void;
	/** This browser follows a presentation that has narration and is not hearing it on the call: the presenter's
	 *  clip for a sentence, by the hash of its text. While set, this Present's voice is the presenter's, never its own. */
	clips?: ((hash: string, textLen: number, signal?: AbortSignal) => Promise<{ bytes: Uint8Array; mime: string } | null>) | null;
	presentingToAll?: boolean;
	onStopPresentingToAll?: () => void;
	/** This browser follows someone's presentation: where they are. */
	follow?: { idx: number; page: number; lens: string; by: string; hash?: string; step?: number } | null;
	/** Opened by the room, not by this person: the keyboard does nothing until they click into Present. */
	inertKeys?: boolean;
};

/**
 * FILL STAGE: full screen for the Stage window, from the console, ONLY where this browser can hand the presenter's
 * click to the Stage (Chrome, Edge; owner, 2026-12-18, §16 of the stage-console decision note). Elsewhere there is no
 * button at all: the Stage shows its own "Tap or click to fill the screen" pill. Disabled only while the Stage document
 * is (re)starting; if the Stage ever says its browser will not go full screen, it is aria-disabled and dimmed but still
 * takes a press, and the press posts the reason as a notice (`onRefused`), since the hint opens only on keyboard focus.
 */
/** Pill mode has no button to dim, so a Stage whose browser will not go full screen (a policy, a setting) is said once. */
function useFillRefusedNotice(stageOn: boolean, mode: '' | 'console' | 'pill', state: { can: boolean; known: boolean }, notifyRef: React.RefObject<(msg: string) => void>) {
	const refused = stageOn && mode === 'pill' && state.known && !state.can;
	React.useEffect(() => {
		if (refused) notifyRef.current?.('This browser will not put the Stage full screen.');
	}, [refused, notifyRef]);
}

function FillStageButton({ shown, mode, state, ready, onFill, onRefused }: { shown: boolean; mode: '' | 'console' | 'pill'; state: { can: boolean; full: boolean; known: boolean }; ready: boolean; onFill: () => void; onRefused: () => void }) {
	if (!shown || mode !== 'console') return null;
	const refused = state.known && !state.can;
	const tip = refused ? 'This browser will not put the Stage full screen' : state.full ? 'Show the Stage in a window again' : 'Fill the Stage’s screen (F on the Stage)';
	const fill = state.known ? (state.can ? 'can' : 'cannot') : 'waiting';
	return (
		<Tip label={tip}>
			<button type="button" onClick={refused ? onRefused : onFill} disabled={!ready || !state.known} aria-disabled={refused ? true : undefined} data-stage-fill={fill} aria-pressed={state.full} aria-label="Fill Stage" className={cn('hidden shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold disabled:opacity-30 aria-disabled:opacity-30 sm:text-[13px] md:inline-flex', state.full ? ON_PILL : 'border-border text-muted-foreground hover:text-foreground aria-disabled:hover:text-muted-foreground')}>
				{state.full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
				<span className="hidden md:inline">Fill Stage</span>
			</button>
		</Tip>
	);
}

export function PresentOverlay({ open, onClose, onReady, options, slides, frontMatter: deckFrontMatter = '', lensFrontMatter, registry, startIndex = 0, paletteOverride, extraTheme, modeOverride, extraCss, webOrigins, live }: { open: boolean; onClose: () => void; /** Fires once, on this component's actual first mount — StudioShell uses it to know when it's safe to keep this mounted across future close/reopen (see StudioShell.tsx's `presentEverOpened`). */ onReady?: () => void; options: SingleSlideOptions; slides: string[]; frontMatter?: string; /** The front matter as written, for the reader gate (default `frontMatter`): a previewed finish class is not an edit. */ lensFrontMatter?: string; registry?: LensRegistry; startIndex?: number; paletteOverride?: string; extraTheme?: { name: string; css: string }; modeOverride?: 'light' | 'dark'; extraCss?: string; /** Web origins the reader allowed this deck's images to load from (trio follow-up 11). */ webOrigins?: string[]; live?: PresentLive }) {
	// biome-ignore lint/correctness/useExhaustiveDependencies: fire-once-on-mount by design; onReady is a stable callback.
	React.useEffect(() => { onReady?.(); }, []);
	// THE VENUE SWITCH — change the room size for THIS showing without editing the deck (owner
	// ruling 2026-09-27). The walk-in: the room is bigger than the deck was written for. It
	// rewrites `venue:` in the front matter every Present surface renders from (this stage, the
	// second-screen Stage, the overview grid), never the saved source. `undefined` = the deck's
	// own venue; `null` = the designed size. Reset when Present closes, like its other transients.
	const [venuePick, setVenuePick] = React.useState<VenueName | null | undefined>(undefined);
	React.useEffect(() => {
		if (!open) setVenuePick(undefined);
	}, [open]);
	const authoredVenue = React.useMemo(() => deckVenue(deckFrontMatter), [deckFrontMatter]);
	const frontMatter = React.useMemo(
		() => (venuePick === undefined || venuePick === authoredVenue ? deckFrontMatter : withVenue(deckFrontMatter, venuePick)),
		[deckFrontMatter, venuePick, authoredVenue],
	);
	const shownVenue = venuePick === undefined ? authoredVenue : venuePick;
	// The deck's shape: a square, portrait or story deck reads at `phone` by default (venue.ts).
	const venueFamily = React.useMemo(() => {
		const [w, h] = sizeRatio(sizeFromSource(deckFrontMatter));
		return familyForAspect(w / h);
	}, [deckFrontMatter]);
	const wideRoom = useConsolePanel();
	// Notes on a narrow console: opened deliberately, because a phone-width Present has no
	// room to keep them up. Reset whenever Present closes, like every other transient here.
	const [notesOpen, setNotesOpen] = React.useState(false);
	// The LANDING view — the deck's `lens-default:` (Lente's `registry.default`), which is where a
	// reader STARTS, not what they may see. The two are different levers with opposite failure
	// behavior, and conflating them is why this field sat parsed-but-unread since Lente landed
	// (2026-08-25-lens-view-defaults-and-depth.md §3):
	//   • LANDING (this) fails SOFT — an unapproved / drifted / empty / hidden target lands on Full.
	//     Safe by construction: the picker offers Full anyway, so falling back reveals nothing that
	//     wasn't already one click away.
	//   • A PIN (not this; the share-channel slice) fails CLOSED, because the sender chose that scope
	//     deliberately and withheld the picker; falling back to Full would silently override them.
	//     (Scoping, not confidentiality — client-side projection hides, it does not withhold.)
	// Resolving ELIGIBILITY HERE — before the id is ever selected — is what lets the landing lever
	// fail soft without weakening the fail-closed projection below: an ineligible id is never set as
	// the active lens, so the projection never has to fall open to honor a default.
	const { lensDoc, eligibilityOf } = useLensEligibility(lensFrontMatter, deckFrontMatter, slides);
	const landingLens = React.useMemo<PresentLens>(() => {
		if (!registry?.default || registry.default === FULL_LENS_ID) return 'full';
		return eligibilityOf(registry.default).status === 'ok' ? registry.default : 'full';
	}, [registry, eligibilityOf]);
	const [walk, setWalk] = React.useState<{ idx: number; slide: string; kind: string; count: number; at: number | null } | null>(null);
	// Live: a member following a presentation moves with the presenter until they move on their own;
	// every mover of this person's own (a key, the rail, the sorter, a lens) detaches them (§7.2).
	const [detached, setDetached] = React.useState(false);
	const followingRef = React.useRef(false);
	followingRef.current = !!live?.follow && !detached;
	const detach = React.useCallback(() => {
		if (followingRef.current) setDetached(true);
	}, []);
	// WHERE PRESENT STANDS — the view, slide, page and step, and the open transition that lands each showing on the
	// editor's slide (present/use-present-place.ts). `carryPlayRef` is declared further down, so it goes in as a stable
	// getter read at move time.
	const carryPlay = React.useCallback(() => carryPlayRef.current(), []);
	const { lens, setLens, idx, setIdx, setIdxRaw, pageAt, setPageAt, stepAt, setStepAt, enterRef, lastPlaceRef, queuedNavRef } = usePresentPlace(open, { slides, startIndex, landingLens, detach, carryPlay });
	// Read-aloud diagnostics overlay — a first-class, draggable on-brand readout
	// (ReadAloudOverlay), toggled by the shared cross-surface pref (the Workspace
	// "Read-aloud diagnostics" switch AND the `?readaloud-debug=1` URL param). When on,
	// the reader captures its live clock/sync/trace and the overlay renders it. Off, it's
	// a true no-op — no capture, no panel. Subscribes so a flip mounts/unmounts it live.
	const [readAloudDebug, setReadAloudDebug] = React.useState(false);
	React.useEffect(() => {
		applyReadAloudDebugParam();
		setReadAloudDebug(readAloudOverlayEnabled());
		return onReadAloudOverlayEnabledChange(setReadAloudDebug);
	}, []);
	const [playing, setPlaying] = React.useState(false);
	const [overviewOpen, setOverviewOpen] = React.useState(false); // slide sorter (G)
	const [autoplay, setAutoplay] = React.useState(false); // chain read-aloud across slides
	const [rehearse, setRehearse] = React.useState(false); // Practice mode — folded into Present (plan §line 266)
	const [elapsed, setElapsed] = React.useState(0); // rehearsal seconds
	const [captionsOn, setCaptionsOn] = React.useState(true); // CC — show/hide the caption crawl (independent of voice)
	// GUIDE — the third rung (#1397). CC shows the words, Voice speaks them, Guide points at the
	// part of the slide being narrated. Independent of both, and off by default: it is a delivery
	// flourish, not something to surprise a presenter with.
	const [guideOn, setGuideOn] = React.useState(false);
	// THE RAIL, as a presenter-owned toggle rather than a settled taste call. It sits with CC
	// and Guide and means the same kind of thing they do: show or hide a piece of AUDIENCE
	// chrome, wherever that chrome currently lives — the Stage when one is open, the
	// console's own dock when there is none. Default on, because deck progress is the one
	// piece of audience chrome a room reads without being told to.
	const [railOn, setRailOn] = React.useState(true);
	const [muted, setMuted] = React.useState(true); // Voice — muted by default (boardroom-safe); captions still run on the silent cadence
	// Quiet Bloom (S4): the chrome is quiet at rest (Play + position + section title + thin
	// rail) and BLOOMS the arrows / CC / Voice / caption on intent (pointer move, wheel, key,
	// touch), then folds back. `revealed` drives the bloom; `showHint` is the one-time cue.
	const [revealed, setRevealed] = React.useState(true);
	// IMMERSIVE: the slide takes the whole screen and the chrome floats over it, fading out a few seconds after the last
	// touch and coming back on the next one — a video player's bargain. Two ways in: a phone turned sideways (the
	// Studio's own landscape "cinema" signal, `useLandscapePhone`), where docked chrome left the slide a thumbnail; and
	// Fullscreen on a browser that cannot hand over the screen (iPhone Safari), where hiding our own chrome is the
	// nearest thing to it there is (`focusMode`).
	//
	// And a THIRD: real Fullscreen, on any device (owner, 2026-12-05). A desktop or a tablet that hands over the whole
	// display gets the same bargain the sideways phone does: the slide fills the screen, edge to edge, and the chrome
	// floats over it and fades. Docked chrome in fullscreen spent a third of the display on buttons nobody was pressing.
	// `full` is the document's own fullscreen state (see `watchFullscreen` below), so leaving by Escape, F11 or the
	// browser's own exit drops immersive with it.
	const landscapePhone = useLandscapePhone();
	const [focusMode, setFocusMode] = React.useState(false);
	const [canFull, setCanFull] = React.useState(false);
	const [full, setFull] = React.useState(false);
	// TURNING THE PHONE re-lays the deck out in steps: the page resizes a frame before React swaps in the immersive
	// layout (the slide shows docked and small), and iOS settles the viewport height over its rotation animation (the
	// slide shows oversized and cut off). Measured in the owner's screen recording, 2026-11-20: three sizes in ~0.5 s.
	// A video player hides that by holding the picture back until the screen is still, and so does Present: on an
	// orientation change the stage fades out and returns once the window size has held for ROTATE_STILL_FRAMES frames
	// (bounded by ROTATE_SETTLE_MAX_MS, so it can never stay hidden).
	const [settling, setSettling] = React.useState(false);
	React.useEffect(() => {
		if (!open || typeof window === 'undefined' || !window.matchMedia) return;
		// A phone or tablet turning, not a desktop window dragged across square or an on-screen keyboard squashing a
		// portrait viewport: those flip `orientation` too, and the cover would blank the deck for nothing (F6).
		if (!window.matchMedia('(pointer: coarse)').matches) return;
		const mq = window.matchMedia('(orientation: landscape)');
		let raf = 0;
		let cap = 0;
		const done = () => {
			cancelAnimationFrame(raf);
			window.clearTimeout(cap);
			setSettling(false);
		};
		const onTurn = () => {
			cancelAnimationFrame(raf);
			window.clearTimeout(cap);
			setSettling(true);
			let last = '';
			let still = 0;
			const look = () => {
				const vv = window.visualViewport;
				const size = `${window.innerWidth}x${window.innerHeight}|${vv?.width ?? 0}x${vv?.height ?? 0}`;
				still = size === last ? still + 1 : 0;
				last = size;
				if (still >= ROTATE_STILL_FRAMES) return done();
				raf = requestAnimationFrame(look);
			};
			raf = requestAnimationFrame(look);
			cap = window.setTimeout(done, ROTATE_SETTLE_MAX_MS);
		};
		mq.addEventListener('change', onTurn);
		return () => {
			mq.removeEventListener('change', onTurn);
			cancelAnimationFrame(raf);
			window.clearTimeout(cap);
			setSettling(false);
		};
	}, [open]);
	const focusModeRef = React.useRef(focusMode);
	focusModeRef.current = focusMode;
	// How far the over-the-slide captions rise while the floating dock shows: the part of the dock that overlaps the
	// slide, measured, so they sit just above it and come back down when it fades.
	const dockRef = React.useRef<HTMLDivElement>(null);
	const [ccLift, setCcLift] = React.useState(0);
	// The first-run gesture tip: when it shows, fades and retires (present/use-present-hint.ts).
	const { showHint, hintLeaving, hintBand, dismissHint, noteVisible: noteHintVisible } = usePresentHint(open);
	// Chart mark-detail reveal on the delivery slide. Present's card is pointer-events-none (a swipe
	// surface), so the reveal runs in PINNED mode — a parent hit-surface (pointer-events:auto) over the
	// current chart, re-pinned after each slide render (onRender → onSlide), plus number-key reveal
	// routed through the presenter key handler. The card is the positioning stage; the frame lives in it.
	const cardRef = React.useRef<HTMLDivElement>(null);
	const dialogRef = React.useRef<HTMLDivElement>(null);
	const chartDetailRef = React.useRef<ChartDetailHandle>(null);

	// Reader projection — FAIL CLOSED (design §6.3). A registry (tag-driven) lens routes through the
	// library's `lensEligibility`, which refuses to project a lens that is unapproved / drifted / hidden
	// / EMPTY (returns `{status:'unavailable', reason}`) rather than silently falling open to the whole
	// deck. A scoping lens can be a REDACTION, so a fail-open would leak to a reader exactly the slides
	// the author kept out — the human-in-the-loop breach this whole feature exists to prevent. `full` is
	// the identity (the whole deck) and gates nothing, so it projects directly.
	const projection = React.useMemo<LensProjection>(() => {
		// `full` is the identity — the whole deck, always safe. EVERY other id is reader-scoped and must
		// fail CLOSED: it projects only if it's an APPROVED registry lens, else the reader sees
		// "unavailable" — never deck content. Keying on `lens === 'full'` (not "is it a registry id?") is
		// deliberate: a non-full id that ISN'T a registry entry — a stale `lens-default: exec`, a typo, a
		// future pinned-link default — must also fail closed, not fall through to the whole deck.
		if (lens === 'full') return { status: 'ok', pairs: presentationPairs(slides, 'full', registry) };
		if (registry) {
			// unknown/unapproved/drifted/hidden/empty → unavailable. A slide the author hid never presents under any lens.
			const r = eligibilityOf(lens);
			return r.status === 'ok' ? { ...r, pairs: r.pairs.filter((p) => !slideSourceHidden(p.slide)) } : r;
		}
		return { status: 'unavailable', reason: 'unknown' };
	}, [slides, lens, registry, eligibilityOf]);
	// The presented slides — empty when the lens is unavailable, so the render shows the explicit
	// "unavailable" state (below) instead of a stale or full-deck fallback.
	const set = React.useMemo(() => (projection.status === 'ok' ? projection.pairs.map((p) => p.slide) : []), [projection]);
	// The reason a lens is withheld (null when it projects) — drives the reader-facing banner.
	const unavailable = projection.status === 'ok' ? null : projection.reason;
	// PLACES (engineering/decisions/2026-12-22-positional-css.md §3b). The presented set leaves out hidden slides (and,
	// under a lens, every slide the lens leaves out), so a rule in the deck's `style:` that picks a slide by its place
	// would land on another slide here than in the CLI's player, which stamps places over the full deck. Every deck
	// built from the set (the slide, the next tile, the Stage) has its rules rewritten to the places its slides take in
	// it, the way `--lens` cuts a deck; each waits for the rewrite to load, and a set that moved nothing stays as written.
	const placesReady = useLensPlaces(lensDoc.text);
	const presentedDeck = React.useCallback(
		(fm: string) => withPresentedPlaces(fm + set.join(SLIDE_SEP), projection.status === 'ok' ? projection.pairs.map((p) => p.index + 1) : [], lensDoc, feybonCutAdapter),
		[set, projection, lensDoc],
	);
	// Reader-side picker catalog: a registry deck offers ONLY reader-eligible lenses (approved,
	// non-empty, visible) — the human-in-the-loop gate at the UI. A deck with no reader views shows just
	// "Full deck" (the picker then renders a static label — nothing to switch to).
	const lensEntries = React.useMemo(
		() => (registry && registry.lenses.length > 1 ? lensEntriesFrom(lensDoc.registry.lenses.filter((l) => l.id === FULL_LENS_ID || eligibilityOf(l.id).status === 'ok')) : LENSES),
		[registry, lensDoc, eligibilityOf],
	);
	// Deck sections (from `divider` slides) — the grouping the single progress rail uses.
	const sections = React.useMemo(() => sectionsFromSlides(set), [set]);
	const count = set.length;
	const clamped = Math.min(idx, Math.max(0, count - 1));
	const cur = set[clamped] ?? '';
	// A split PANES slide (a square, portrait or story deck splits every panes slide into one
	// slide per pane, lib/core/panes.js) is one presented slide and several rendered ones, and so is a
	// heading-split slide. Lente's `pageRuns` says how many (the pane rule from ./pane-pages, loaded
	// only for a deck that may hold panes); `page` is the one
	// shown, and next/previous spend a split slide's pages before they leave it, as the editor's
	// preview does. The gate is the editor's own probe (./pane-probe), which takes every marker spelling
	// lib/core/meta-door.mjs `parsePaneMarker` reads (`_pane:`, the `pane:` alias, a record) and an
	// outline-form `columns` / `rows` slide. A local `<!-- pane:` regex here missed `_pane:` and the record.
	const hasPaneMarker = React.useMemo(() => set.some(mayHavePaneSlides), [set]);
	const [paneMod, setPaneMod] = React.useState<typeof import('./pane-pages') | null>(null);
	React.useEffect(() => {
		if (!hasPaneMarker || paneMod) return;
		let live = true;
		import('./pane-pages').then((m) => { if (live) setPaneMod(m); }).catch(() => {});
		return () => { live = false; };
	}, [hasPaneMarker, paneMod]);
	// Lente counts (lib/core/lente-host.mjs `pageRuns`) on the presented deck itself, so its slides ARE the set, under
	// any lens, hidden slides already out: heading parts and split panes are each a page of their slide, as in the
	// editor's preview and the Stage's document. Undefined when every slide is one page and no pane rule applies.
	const paneCounts = React.useMemo(() => presentPageRuns(set, frontMatter, SLIDE_SEP, paneMod, hasPaneMarker), [set, frontMatter, paneMod, hasPaneMarker]);
	const pages = Math.max(1, paneCounts?.[clamped] ?? 1);
	const page = pageAt.idx === clamped && pageAt.slide === cur ? Math.min(pageAt.page, pages - 1) : 0;
	// Live (§7.2). Presenting to everyone: say where this Present is whenever it moves.
	const onTransport = live?.onTransport;
	// Members are told to listen only when this Present's voice can produce clips for them: a read on the
	// silent rung (no key, an on-device model still downloading) has nothing to send.
	const [voiceMakesClips, setVoiceMakesClips] = React.useState(false);
	React.useEffect(() => {
		if (!open || !onTransport || muted) return;
		let alive = true;
		void narrationCanSynthesize().then((ok) => alive && setVoiceMakesClips(ok));
		return () => {
			alive = false;
		};
	}, [open, onTransport, muted]);
	// Live: say where this Present is, for anyone who follows this person. Not while following someone else (the
	// place is theirs), and cleared when Present closes.
	const onPlace = live?.onPlace;
	const followsSomeone = !!live?.follow && !detached;
	React.useEffect(() => {
		if (!open || !onPlace) return;
		return () => onPlace(null);
	}, [open, onPlace]);
	// Following a presentation: go where the presenter is, until this person moves on their own. A lens
	// this deck does not offer is not followed (the slide index would mean another slide).
	const follow = live?.follow ?? null;
	const followable = !follow || follow.lens === lens || follow.lens === 'full' || !!(registry && eligibilityOf(follow.lens).status === 'ok');
	React.useEffect(() => {
		if (!open || !follow || detached || !followable) return;
		const lensChanges = follow.lens !== lens;
		if (lensChanges) setLens(follow.lens);
		// The presenter's slide by its text first: a member whose frozen deck differs (they joined after an
		// edit) still lands on the slide the presenter is showing; the index only when no slide matches.
		const byHash = follow.hash && slideHash(set[follow.idx] ?? '') !== follow.hash ? set.findIndex((t) => slideHash(t) === follow.hash) : -1;
		const to = byHash >= 0 ? byHash : follow.idx;
		setIdxRaw(to);
		// The slide's text is known unless the lens changes with this step: a page step on a split slide
		// keeps its page instead of painting page 0 for a frame.
		setPageAt({ idx: to, page: follow.page, slide: lensChanges ? '' : (set[to] ?? '') });
		// The presenter's step on that slide (a walk), or rest.
		setStepAt({ idx: to, slide: lensChanges ? '' : (set[to] ?? ''), step: follow.step ?? null });
	}, [open, follow, detached, followable, lens, set]);
	// The page needs the slide's text, which the lens above may only now have changed: fill it in.
	React.useEffect(() => {
		if (follow && !detached && pageAt.idx === clamped && pageAt.slide === '' && cur) setPageAt((p) => ({ ...p, slide: cur }));
		if (follow && !detached && stepAt.idx === clamped && stepAt.slide === '' && cur) setStepAt((p) => ({ ...p, slide: cur }));
	}, [follow, detached, pageAt, stepAt, clamped, cur]);
	// Opened by the room: until this person clicks into Present, its keys do nothing, so someone typing in
	// the editor when it opened does not fire fullscreen (F), the Stage window (S) or a slide change. Focus
	// leaves the editor too, so their keystrokes stop landing in the deck underneath.
	const inertRef = React.useRef(false);
	React.useEffect(() => {
		if (!open || !live?.inertKeys) {
			inertRef.current = false;
			return;
		}
		inertRef.current = true;
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		const wakeKeys = () => {
			inertRef.current = false;
		};
		// A click, or a moment: the threat is keys already in flight from someone typing, so 1.5 s is enough,
		// and a keyboard-only member is never locked out.
		window.addEventListener('pointerdown', wakeKeys, { once: true });
		const t = window.setTimeout(wakeKeys, 1500);
		return () => {
			window.removeEventListener('pointerdown', wakeKeys);
			window.clearTimeout(t);
		};
	}, [open, live?.inertKeys]);
	// Leaving and coming back to Present starts following again.
	React.useEffect(() => {
		if (!open) setDetached(false);
	}, [open]);
	// The RENDERED section on screen: the Stage shows section n of the whole presented deck, and
	// after a split slide that is no longer the presented index.
	const shownSection = (paneCounts ? paneCounts.slice(0, clamped).reduce((a, b) => a + b, 0) : clamped) + page;
	// The ends of the deck count pages: a one-slide deck whose slide splits still has a second page.
	// The shown slide's step: what the cursor asked for, and the walk DeckPreview reported for it.
	const shownStep: StepAsk = stepAt.idx === clamped && stepAt.slide === cur ? stepAt.step : null;
	// `kind: ''` is a slide measured to have no steps; no entry at all is a slide not measured yet.
	const curWalk = walk && walk.idx === clamped && walk.slide === cur ? walk : null;
	// A move made while the shown slide's walk is still being measured (entered by next/prev, render in flight) is
	// queued and replayed once it is known, or a fast second press would skip a stepping slide's steps.
	// Only a slide that CAN step waits: one that sets `build` or `focusSteps` (a comment or a record), or a deck that builds by default.
	// Every other slide is known to have no steps before it renders, so an ordinary deck never queues a move.
	const mayStep = React.useMemo(() => slidesStep(cur) || /^build\s*:/m.test(frontMatter), [cur, frontMatter]);
	const walkPending = mayStep && !curWalk && shownStep !== null && typeof shownStep === 'object';
	// A slide that can step and has not reported its walk yet, however it was entered. Live holds its move until then.
	const walkUnknown = mayStep && !curWalk;
	// A slide entered by next: its entry step (S2) is set when the move lands, whatever slide that turns out to be.
	// Every render: if the shown slide changed, give it the entry step its mover asked for (before it paints); a mark
	// left from a move that landed on the same slide is dropped, so it can never reach a later, unrelated change.
	React.useLayoutEffect(() => {
		const moved = lastPlaceRef.current.clamped !== clamped || lastPlaceRef.current.cur !== cur;
		lastPlaceRef.current = { clamped, cur };
		const dir = enterRef.current;
		enterRef.current = null;
		// A jump re-enters a slide when a render follows it, even one already shown (a rail pick after an edit); `next`
		// only enters a slide it actually reached. A jump to the index already shown (Home on slide 1) renders nothing,
		// so it leaves the step where it was: the red team checked that its stale mark never eats the next press.
		if (dir === 'rest') {
			if (moved) setStepAt({ idx: clamped, slide: cur, step: null });
		} else if (dir && (moved || dir === 'jump')) setStepAt({ idx: clamped, slide: cur, step: { enter: dir } });
	});
	// A move steps from the step this slide was last ASKED for, clamped to its walk (present/step-from.ts says why the
	// frame's report lags a render). `askedRef` carries that ask between moves: each step move writes it at once, and every
	// render resets it to the committed state, so two moves before a re-render (a Stage key burst, a replayed queue)
	// compose instead of asking for the same step twice.
	const askedRef = React.useRef(stepAt);
	askedRef.current = stepAt;
	const askedStep = React.useCallback((): StepAsk => (askedRef.current.idx === clamped && askedRef.current.slide === cur ? askedRef.current.step : null), [clamped, cur]);
	const stepNext = curWalk ? stepMove(curWalk.kind, curWalk.count, stepFrom(shownStep, curWalk), 'next') : false;
	const stepPrev = curWalk ? stepMove(curWalk.kind, curWalk.count, stepFrom(shownStep, curWalk), 'prev') : false;
	const onSteps = React.useCallback(
		(r: { slide: number | null; kind: string; count: number; at: number | null } | null) => {
			// A report about another slide (a render still landing) is not this slide's walk.
			if (r && r.slide !== null && r.slide !== clamped) return;
			setWalk(r ? { idx: clamped, slide: cur, kind: r.kind, count: r.count, at: r.at } : { idx: clamped, slide: cur, kind: '', count: 0, at: null });
			// Pin a resolved entry step, so a re-render of the SAME slide (a theme change, a resize) keeps the step
			// instead of re-entering it. An edit changes the slide's text, so it lands the slide at rest.
			if (r) setStepAt((p) => (p.idx === clamped && p.slide === cur && p.step !== null && typeof p.step === 'object' ? { ...p, step: r.at } : p));
		},
		[clamped, cur],
	);
	// Live (§7.2) carries the step too, so a member following a presenter sees the same reveal or spotlight, not the
	// slide at rest. Only a measured step is sent, and a slide still being measured is not sent at all until it is
	// (`walkUnknown`, bounded by the 800 ms fallback below): an absent step means rest, so sending the move first showed
	// members a build whole before it hid (the red team, 2026-11-10).
	const liveStep = curWalk && curWalk.at !== null ? curWalk.at : undefined;
	React.useEffect(() => {
		if (walkUnknown) return;
		if (open && onTransport) onTransport({ idx: clamped, page, lens, hash: slideHash(cur ?? ''), voice: !muted && voiceMakesClips, ...(liveStep !== undefined ? { step: liveStep } : {}) });
	}, [open, onTransport, clamped, page, lens, cur, muted, voiceMakesClips, liveStep, walkUnknown]);
	React.useEffect(() => {
		if (!open || !onPlace) return;
		onPlace(followsSomeone ? null : { idx: clamped, page, lens, hash: slideHash(cur ?? ''), ...(liveStep !== undefined ? { step: liveStep } : {}) });
	}, [open, onPlace, followsSomeone, clamped, page, lens, cur, liveStep]);
	const atStart = clamped === 0 && page === 0 && stepPrev === false;
	const atEnd = clamped >= count - 1 && page >= pages - 1 && stepNext === false;

	// Component-aware DOM narration for the presented set — the SAME shared projection
	// the CLI export uses (`projectDeckToSpeech`), run in-browser, so live read-aloud
	// and the exported captions speak a deck identically. Async with a slideToSpeech
	// fallback until ready (Present opens instantly); a slide's note/chart narrator
	// still wins over it. Recomputed when the presented SET or theme changes. Dropped
	// wholesale if the render's section count doesn't match the slide count (an
	// autosplit would misalign indices) — the same guard the export's `mergeNarration`
	// applies. (A `glossary: auto` section is not a mismatch: `projectDeckScript` drops it
	// before this sees the list, as the bake and the CLI do.) TAGGED with the `set` it was computed for (a stable per-lens reference):
	// `narrationAt` only reads it when the tag still matches the current set, so a
	// same-length lens switch can never speak the previous lens's text (no stale read).
	const [projected, setProjected] = React.useState<{ set: string[]; texts: string[]; emphasis: EmphasisSpans[]; refs: (readonly SceneRef[] | undefined)[] }>({
		set: [],
		texts: [],
		emphasis: [],
		refs: [],
	});
	// The set no start waits for any more: its full reading failed, or a start has already waited its longest (present-play-wait.ts).
	const [unwaited, setUnwaited] = React.useState<string[] | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: recompute on presented SET or theme change; extraTheme keyed by name (its content hash).
	React.useEffect(() => {
		if (!open) return;
		let canceled = false;
		setUnwaited(null);
		const target = set; // the reference this render's projection belongs to
		const source = frontMatter + target.join(SLIDE_SEP);
		import('./narration-projection')
			.then(({ projectDeckScript }) => projectDeckScript(options, source, paletteOverride, extraTheme, extraCss, modeOverride))
			.then((scripts) => {
				if (canceled) return;
				if (scripts.length !== target.length) return setUnwaited(target);
				setProjected({ set: target, texts: scripts.map((x) => x.text), emphasis: scripts.map((x) => x.emphasis), refs: scripts.map((x) => x.refs) });
			})
			.catch(() => {
				if (!canceled) setUnwaited(target);
			});
		return () => { canceled = true; };
	}, [open, set, frontMatter, paletteOverride, extraTheme?.name, modeOverride, extraCss, options]);

	// Resolve a slide's narration by its index in the presented set, through the ONE shared
	// precedence ladder (`narration-resolve.ts`): the slide's `@say` line → chart facts → DOM projection. NO note rung. Index-based (not text-based) because the
	// projection is index-aligned to `set`.
	//
	// The ladder is shared with the exports because a mismatch there does not degrade, it
	// MISSES: the webpage export looks each spoken sentence up in the clip store by a
	// content-complete key, so narration resolved even slightly differently is audio the
	// author prepared and can never bake. See narration-resolve.ts.
	//
	// The projection wins ONLY when it was computed for the current set (reference tag) —
	// even as an EMPTY string then, which is why `fallback` is supplied only when the tag
	// does NOT match: a genuinely contentless slide must read silent (matching the export)
	// rather than fall through to the flatten. Until the projection lands (or after a lens
	// switch invalidates the tag) the markdown flatten keeps Present off dead air and off a
	// stale lens's narration.
	const chartDeck = React.useMemo(() => narrationDeck(frontMatter, deckPluginsOff(frontMatter)), [frontMatter]);
	const narrationAt = React.useCallback(
		(i: number): { text: string; emphasis?: EmphasisSpans; refs?: readonly SceneRef[]; ownWords: boolean } => {
			const md = set[i] ?? '';
			const aligned = projected.set === set;
			// The deck's switches (`callout: off`, the host's plugin switch) live in its front matter, which
			// `set[i]` does not carry; the narrator reads them from here (narration-resolve.ts `narrationDeck`).
			const script = narrateChartScript(md, chartDeck);
			const say = slideNote(md, 'say');
			const text = resolveNarration({
				say,
				// NO NOTE RUNG. A note is the presenter's, and it reaches the presenter's own
				// panel below — never this, which is what the room hears and reads.
				chart: script?.text ?? null,
				projected: aligned ? (projected.texts[i] ?? '') : null,
				fallback: aligned ? null : slideToSpeech(md, chartDeck),
			});
			// EMPHASIS ONLY WHERE THE RESOLVED TEXT IS STILL THE PROJECTED TEXT. The spans are char
			// offsets into the string the projection built; a say override or narrateChart's
			// substitution replaces it, and reusing those offsets would land a beat mid-phrase. The
			// same identity test the CLI export applies, so the two producers agree slide for slide.
			const isProjected = aligned && text === (projected.texts[i] ?? '');
			const emphasis = isProjected ? projected.emphasis[i] : undefined;
			// THE BINDING, by the same identity test: the chart narrator's refs, else the projection's
			// (headings, paragraphs, items, rows), are character spans over THEIR text, so they hold only
			// while that is the text being read (a caption replaces it).
			const refs = script?.refs.length && text === script.text ? script.refs : isProjected && projected.refs[i]?.length ? projected.refs[i] : undefined;
			return { text, emphasis, refs, ownWords: !!say?.trim() || !!script?.text };
		},
		[set, projected, chartDeck],
	);
	const narrationAtRef = React.useRef(narrationAt);
	narrationAtRef.current = narrationAt;
	// Does ANY slide say something? A deck that narrates nothing says no hello either, which is
	// the export's rule too (narration-bake.ts). Asked once, on the first Play.
	const anyNarrationRef = React.useRef<() => boolean>(() => false);
	anyNarrationRef.current = () => set.some((_md, i) => !!narrationAt(i).text.trim());

	// The text the reader actually speaks — a STATE, not a live derivation, so the
	// async fallback→projection upgrade never tears the reader down mid-read. A real
	// navigation (slide or lens change) always adopts the new slide's narration (the
	// reader SHOULD reset on navigation). A projection LANDING upgrades the current
	// slide's text only while it is NOT being read — otherwise the swap would rebuild
	// the track, stop playback, and (worst) hang autoplay on the slide, since the
	// teardown fires no onFinish. The projection is picked up on the next slide instead.
	//
	// It is a RECORD — `{ idx, text }` — not a bare string, and that is load-bearing (#1394).
	// The auto-advance effect below needs a signal meaning "the reader is now ready for the
	// slide we just moved to". A bare string cannot say that: React bails out of the whole
	// re-render when a `useState` setter is handed an equal string, so two consecutive slides
	// whose narration resolves IDENTICALLY (the same say override, or two slides carrying
	// the same words)
	// produced no commit, no new track, and therefore no effect — `autoAdvanceRef` stayed
	// armed, the new slide never spoke, and the chain was dead until the presenter stepped in.
	// A fresh record commits on every navigation regardless of what the text says, while the
	// `track` memo still keys on the STRING, so identical text keeps the same track object and
	// the reader is not needlessly torn down.
	const [narration, setNarration] = React.useState<{ idx: number; text: string; emphasis?: EmphasisSpans; refs?: readonly SceneRef[] }>({ idx: -1, text: '' });
	// THE BOOKENDS (2026-09-27-narration-bookends.md): the deck's `greeting:` before slide 1 and
	// `closing:` after the last slide. While one speaks, the reader reads IT instead of the slide —
	// the same reader, caption band and voice, so a bookend sounds and looks like the deck. Each
	// plays at most once per Present session (`greetedRef` / `closedRef`, reset when Present closes).
	// A fresh record per start, for the reason `narration` is a record: two bookends with the same
	// words must still commit. `bookendCueRef` is the pause the effect below waits before playing.
	const [bookend, setBookend] = React.useState<{ kind: 'greeting' | 'closing'; text: string } | null>(null);
	const bookendRef = React.useRef(bookend);
	bookendRef.current = bookend;
	const bookendCueRef = React.useRef<{ waitMs: number } | null>(null);
	// True while the greeting's gap runs before slide 1 speaks. STATE, not a ref, because the
	// empty-slide skip below must wait for it and then run: over a silent title slide the reader
	// has nothing to say the moment the greeting ends, and without this the skip advanced at once
	// and the gap's timer then started slide 2 before its own arrival beat (checker, 2026-09-27).
	const [bookendGap, setBookendGap] = React.useState(false);
	const greetedRef = React.useRef(false);
	const closedRef = React.useRef(false);
	const narrationText = bookend ? bookend.text : narration.text;
	const narrationEmphasis = bookend ? undefined : narration.emphasis;
	// The emphasis is compared alongside the text: a projection LANDING can resolve the same string
	// it already had while newly carrying spans, and a text-only guard would keep the unweighted
	// record forever on those slides.
	const setNarrationText = React.useCallback(
		(next: { text: string; emphasis?: EmphasisSpans }) =>
			setNarration((n) => (n.text === next.text && n.emphasis === next.emphasis ? n : { idx: n.idx, ...next })),
		[],
	);
	const playingRef = React.useRef(false);
	// Autoplay intent (chain across slides) + a per-advance flag. Declared HERE (read by
	// the projection-upgrade guard below) though set later; the guard runs post-commit
	// when both reflect the live state. `autoAdvanceRef` is true across the whole
	// between-slides hand-off — the window the plain `!playingRef` guard used to miss.
	const autoplayRef = React.useRef(false);
	autoplayRef.current = autoplay;
	const autoAdvanceRef = React.useRef(false);
	// CONTINUOUS PLAY SURVIVES NAVIGATION. Once Play is pressed (`autoplay` on) a prev, next, jump, rail or overview
	// move is the presenter choosing WHERE the deck plays, not asking it to stop: arm the same hand-off autoplay's own
	// advance uses, so the new slide lands at rest and speaks after its arrival beat. Pause is the only way to stop.
	// Returns whether it armed, so a mover knows the slide is entered at rest rather than by its own step rule.
	// Also marks the arrival as MANUAL, which the arrival beat reads: a silent slide the presenter moved to is held
	// for a moment before the deck moves on, so Previous onto a silent title is not bounced straight back.
	// `selfAdvanceRef` is set by autoplay's OWN moves (the advance after a slide, the empty-slide skip) just before they
	// move, and consumed here on every move, so a hand-off left armed by a move that changed nothing (Home on slide 1)
	// can never make a later presenter move look like autoplay's (checker F2).
	const manualArrivalRef = React.useRef(false);
	const selfAdvanceRef = React.useRef(false);
	// True while a silent slide the presenter moved to is being held; the empty-slide skip stands aside for it.
	const silentHoldRef = React.useRef(false);
	const carryPlayRef = React.useRef<() => boolean>(() => false);
	carryPlayRef.current = () => {
		const self = selfAdvanceRef.current;
		selfAdvanceRef.current = false;
		if (!autoplayRef.current) return false;
		manualArrivalRef.current = !self;
		autoAdvanceRef.current = true;
		enterRef.current = 'rest';
		return true;
	};
	// The record's IDENTITY is the advance effect's trigger, so it must change only when the
	// narration actually did. This effect fires on `set` as well as `clamped` (the lens can
	// re-derive the slide array without the deck changing), and a fresh `{idx,text}` object for
	// an unchanged pair would re-run the advance effect mid-beat: its cleanup clears the pending
	// timer and drops `holding`, the body then bails on the already-consumed `autoAdvanceRef`,
	// and the chain dies silently — the #1394 symptom through a new door. `setNarrationText`
	// already guards its half; this is the other half.
	// biome-ignore lint/correctness/useExhaustiveDependencies: navigation trigger (slide/lens); narrationAt read via ref so a projection landing doesn't re-fire this.
	React.useEffect(() => {
		const next = narrationAtRef.current(clamped);
		setNarration((n) => (n.idx === clamped && n.text === next.text && n.emphasis === next.emphasis ? n : { idx: clamped, ...next }));
		// Moving the deck ends a bookend that is speaking, or waiting to: the presenter chose a
		// slide, and the greeting or closing does not come back (it has been used up).
		if (bookendRef.current) {
			bookendCueRef.current = null;
			setBookend(null);
		}
	}, [clamped, set]);
	// Projection-landing upgrade: swap the CURRENT slide's fallback narration for the
	// richer DOM-projection text once it resolves — but ONLY when the slide is idle and
	// NOT in an autoplay run. During autoplay (including the brief between-slides hand-off
	// where `playingRef` is momentarily false) this in-place swap would rebuild the track
	// and tear the reader down WITHOUT firing onFinish, hanging the chain — the #904
	// regression. Every navigation already adopts projection text via the effect above
	// once `projected` has landed, so autoplay loses nothing by skipping the in-place swap.
	// Nor on a slide PAUSED partway: the swap rebuilds its track, and the slide would start over.
	// biome-ignore lint/correctness/useExhaustiveDependencies: projection-landing upgrade; reads clamped/narrationAt/intent via refs by design.
	React.useEffect(() => {
		if (playingRef.current || autoplayRef.current || autoAdvanceRef.current || readerRef.current.paused()) return;
		setNarrationText(narrationAtRef.current(clamped));
	}, [projected]);

	// ── THE STAGE — the audience's window ────────────────────────────────────────
	//
	// This overlay is the presenter's CONSOLE; the deck the room watches lives in a
	// separate, chrome-free top-level window built from the same `buildStageDoc`
	// primitive the slide card already uses (2026-08-24-stage-console-split.md §4).
	// The browser never leaves the laptop.
	//
	// The Stage is SAME-ORIGIN, which is what makes the audience chrome cheap: the
	// caption crawl and the rail are React, PORTALLED into two empty hosts in that
	// document, and the Guide's cursor is a Vetrina stage mounted on its body. So
	// there is one implementation of each, not a second hand-rolled copy — the cost
	// that ruled out putting the browser itself on the projector.
	const [stageHost, setStageHost] = React.useState<{ win: Window; cc: HTMLElement | null; rail: HTMLElement | null } | null>(null);
	// HAS THIS STAGE WINDOW EVER SHOWN THE DECK. Latched on its first `ready`, cleared when it goes. A rewrite drops
	// `stageHost` to null for a moment, and a failed rebuild in that moment must not read as "never live".
	const stageEverLiveRef = React.useRef(false);
	// The last build of the Stage document failed. A Stage pressed after that would wait forever on its holding page (the
	// build effect does not run again on the press), so the press retries the build (`stageBuildTry`).
	const stageBuildFailedRef = React.useRef(false);
	const [stageBuildTry, setStageBuildTry] = React.useState(0);
	// A STAGE IS OPEN, which is not the same as "its host nodes are live". A rewrite (a lens,
	// a site palette, a mode) drops `stageHost` to null until the new document says `ready`, so
	// the portals let go of detached nodes; the presenter view, its talk clock and the Stage pill
	// describe the open window and hold through it. Keyed on `stageHost` alone they blinked off
	// for a frame on every palette change, and the talk clock re-zeroed (stage-window.spec :372).
	const [stageRewriting, setStageRewriting] = React.useState(false);
	// WHEN THE STAGE DOCUMENT IS BUILT. Built whenever Present opened, it was the whole hang on a deck of
	// photos on a phone: ~13 s of main thread and ~0.5 GB on feybon.com for 18 phone photos, enough for
	// iOS to kill the tab, for a window a phone cannot even offer (engineering/decisions/2026-11-11-deferred-asset-bytes.md).
	// Now it is built while Present is open AND either a Stage window exists (`stageWanted`, from the press that
	// opened it to the teardown that ends it, an `S` on a narrow window included) or the Stage launcher is offered
	// (`stageOffered`, the launcher's own `md` breakpoint), so the Stage still opens on the deck at once on a laptop
	// and a phone never pays for it.
	const [stageWanted, setStageWanted] = React.useState(false);
	// What the Stage window last said about full screen (`onFull`): `can` is false where the browser will not put the
	// Stage window full screen (iPhone, or a refusal for this window), and the console's "Fill Stage" is then disabled.
	// `known` is false until the first beat: the button shows (disabled) from the Stage press, so it never pops in
	// later with no input to answer, and it holds its state through a rewrite (keyed on `stageOn`, like the pill).
	const [stageFull, setStageFull] = React.useState<{ can: boolean; full: boolean; known: boolean }>({ can: false, full: false, known: false });
	// How the Stage fills its screen (owner, 2026-12-18, §16 of the stage-console decision note): "console" where this
	// browser can hand the presenter's click to the Stage (Chrome, Edge: the Fill Stage button), "pill" elsewhere (the
	// Stage's own "Tap or click to fill the screen", and no button here). Told by the Stage controller when it opens the
	// window, so the button renders with the Stage press, never a beat later.
	const [fillMode, setFillMode] = React.useState<'' | 'console' | 'pill'>('');
	const fillModeRef = React.useRef(fillMode);
	fillModeRef.current = fillMode;
	const stageOffered = useMinWidth('(min-width: 768px)');
	// THE CONSOLE CHANGES ON THE PRESS, NOT A SECOND LATER. `stageWanted` is set inside the Stage press itself (true only
	// when a window really opened) and cleared by the teardown, so the presenter view, the pressed pill and the talk clock
	// arrive in the frame of the press. Keyed on `stageHost` alone they arrived when the Stage document said `ready`, 0.9
	// to 1.2 s later, and the Next arrow jumped 337 px (1440 wide) or 280 px (1180) under a pointer that had already moved
	// on: a click aimed at it could start on one layout and end on the other, and the browser fired none (the gecko flake
	// in present-steps.spec.ts, #3439). A layout change answers the input that caused it, or it does not happen.
	const stageOn = !!stageHost || stageRewriting || stageWanted;
	// Fullscreen turns on immersive only while no Stage is open. With a Stage the console is the PRESENTER's view
	// (notes, next slide, clock), laid out docked beside the slide; the room's full-screen picture is the Stage.
	const immersive = landscapePhone || focusMode || (full && !stageOn);
	// The tip's dwell starts when it is first on screen: in immersive, once the chrome is away (use-present-hint.ts).
	// Above the closed-Present early return, so the hook order never changes.
	React.useEffect(() => noteHintVisible(!immersive || !revealed), [immersive, revealed, noteHintVisible]);
	// The tip's wording follows the hand: a mouse moves to summon the controls, a finger taps. One line either way; the
	// long two-verb sentence wrapped to two lines on a phone (owner's iPhone, 2026-12-06).
	const coarsePointer = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
	const immersiveRef = React.useRef(immersive);
	immersiveRef.current = immersive;
	// A STALLED STAGE GIVES THE CAPTIONS AND THE RAIL BACK. The dock lets go of them on the press and the Stage takes them
	// on `ready`; a Stage whose deck has not said `ready` in time (`onStuck`), or loaded without its player (`onLost`
	// 'unloaded'), may still come up, so its window stays open (the room keeps whatever it shows), and the console shows
	// the captions and the rail meanwhile instead of leaving them on neither surface. Cleared on `ready` (they move to the
	// Stage then) and when the Stage closes. Both moves happen with no input to answer, the F10 shape (2026-11-06
	// flaky-tests note): a deliberate exception, because they happen only on these recovery paths and the alternative
	// is captions and a rail on neither surface.
	const [stageStalled, setStageStalled] = React.useState(false);
	const dockLetsGo = stageOn && !stageStalled;
	// ── PRESENT IS PRESENT UNTIL THERE IS A ROOM ───────────────────────────────────
	//
	// Present opens as Present: the slide, the transport, the lens, the grid. It becomes a
	// PRESENTER VIEW — notes and the next slide alongside — only while a Stage is open, and
	// goes back to being Present the moment that Stage closes.
	//
	// The first cut showed notes + next slide from the outset at any width ≥ lg, which made
	// every Present a presenter view whether or not anyone was presenting. The split only
	// means something once there are two surfaces: with no Stage there is no audience to be
	// separate FROM, so the panel is spending a third of the screen on an answer to a
	// question nobody asked. Tying it to `stageHost` also makes the morph legible — one
	// button changes the room and the console together, and closing it puts everything back
	// — rather than a layout that silently depends on viewport width.
	//
	// Width still gates the panel INSIDE that: a Stage opened from a narrow window still has
	// no room for a side column, and the notes pill carries them there instead.
	const presenterView = stageOn && wideRoom;
	// The narrow half of the same rule: a Stage is open, but this console has no room for a
	// side column, so the notes ride behind a pill instead. With NO Stage there is no notes
	// affordance at all — that is what "Present stays Present" means.
	const notesPill = stageOn && !wideRoom;
	/** Bumped when the SITE palette or mode changes, to force a Stage rebuild — see the
	 *  subscription effect below for why the deck-theme props cannot carry that signal. */
	const [chromeGen, setChromeGen] = React.useState(0);
	const stageDocRef = React.useRef('');
	const clampedRef = React.useRef(0);
	const countRef = React.useRef(0);
	const curRef = React.useRef('');
	clampedRef.current = clamped;
	const shownRef = React.useRef(0);
	shownRef.current = shownSection;
	// The step the Stage paints on the shown slide: the walk's resolved step, else the asked one. A slide just
	// entered by next/prev, whose walk the console has not measured yet, goes as its DIRECTION, and the Stage
	// resolves the entry step against its own copy of the slide, so the room never sees a build slide whole first.
	const stageStep: number | null | 'next' | 'prev' | 'jump' = curWalk ? curWalk.at : typeof shownStep === 'number' ? shownStep : shownStep ? shownStep.enter : null;
	const stageStepRef = React.useRef<number | null | 'next' | 'prev' | 'jump'>(null);
	stageStepRef.current = stageStep;
	countRef.current = count;
	curRef.current = cur;
	const notifyRef = React.useRef(notify);
	notifyRef.current = notify;
	useFillRefusedNotice(stageOn, fillMode, stageFull, notifyRef);
	// The deck movers, by ref. The Stage controller is constructed ONCE (below), so a
	// closure over `NAV` would pin the first render's `goNext`/`goPrev` — the same
	// stale-closure trap `notifyRef` and `clampedRef` above exist for. `NAV` is declared
	// further down (it needs the movers), so this is filled in after it.
	const stageNavRef = React.useRef<Record<string, () => void>>({});
	const stageRef = React.useRef<ReturnType<typeof createStageController> | null>(null);
	if (!stageRef.current) {
		stageRef.current = createStageController({
			getDoc: () => stageDocRef.current,
			getIndex: () => shownRef.current,
			getStep: () => stageStepRef.current,
			// A FRESH OBJECT every time, deliberately. `onChange` fires on each `ready`,
			// and a rewrite (a lens switch, a palette change) replaces the whole document
			// — so the host ELEMENTS the portals target are new nodes even though the
			// window handle is the same object. Setting the handle alone would let React
			// bail out on `Object.is` and leave both portals rendering into two detached
			// nodes in a document nobody is looking at any more.
			onChange: (win: Window | null, rewriting?: boolean) => {
				setStageRewriting(!win && !!rewriting);
				if (win) setStageStalled(false);
				// A real teardown (not a rewrite) ends the Stage. A write that THREW also arrives as a plain null, with
				// the window still open, so the window itself is asked: only a Stage that is gone stops the build. The
				// built document stays only while the build effect below keeps it current (its cleanup lets go of it).
				if (win) stageEverLiveRef.current = true;
				if (!win && !rewriting) {
					if (!stageRef.current?.isOpen()) {
						setStageWanted(false);
						setStageStalled(false);
						stageEverLiveRef.current = false;
					}
					// The window is open but a write THREW, so it cannot take the deck. The console lets go on the press now
					// (`stageOn` counts `stageWanted`), so leaving it up would keep the captions and the rail off both
					// surfaces with the room on a holding page. Close it: the teardown clears `stageWanted`, and the console
					// is Present again with its captions. Deferred a microtask, out of the controller's own paint.
					else
						queueMicrotask(() => {
							stageRef.current?.close();
							notifyRef.current('The Stage could not show this deck, so it closed. Press Stage to try again.');
						});
				}
				setStageHost(() => {
					if (!win) return null;
					try {
						return { win, cc: win.document.getElementById('fey-cc'), rail: win.document.getElementById('fey-rail') };
					} catch {
						return null; // not ours any more — the controller's poll will confirm it
					}
				});
			},
			// THE ROOM WENT DARK AND NOBODY MEANT IT — said out loud (§4). Everything else
			// about a lost Stage is already visible (the pill goes off, the captions and the
			// rail come back to the dock), but none of it says whether the ROOM still has the
			// deck, and that is the one fact a presenter mid-sentence needs.
			//
			// This fires for an UNINTENDED loss only. Neither deliberate close reaches it: not
			// the pill or `S`, and — since §13 — not the presenter closing the Stage window by
			// hand either. Announcing an act the presenter just performed is what teaches them
			// to dismiss the notice without reading it, which costs exactly the one case it is
			// here for.
			//
			// TWO SENTENCES, because the recovery differs. A window that is still open on
			// someone else's page is sitting on the projector showing the room the wrong
			// thing, and the presenter should know to look at it; a window that vanished has
			// left the projector blank. Both are re-opened with `S`.
			onLost: (reason: 'navigated' | 'gone' | 'unloaded') => {
				if (reason === 'unloaded') setStageStalled(true);
				notifyRef.current(
					reason === 'navigated'
						? 'The Stage left the deck — that window is showing the room something else. Press S to put the deck back on it.'
						: reason === 'unloaded'
							? 'The Stage could not load its player, so it shows the first slide and cannot follow you. Reload the Studio, then press S.'
							: 'Stage disconnected — press S to put the deck back on your second screen.',
				);
			},
			// The deadline can call a slow load lost (the agents file waits on a stylesheet before it). When
			// that deck says `ready` after all, the advice to reload no longer holds, so take it back.
			onRecovered: () => notifyRef.current('The Stage loaded its player after all — it follows you again. No need to reload.'),
			// DETECT to decide whether to OFFER; VERIFY the outcome to decide whether it
			// WORKED (§7). A popup has no transient activation of its own, so its
			// self-requested fullscreen may simply be declined — and a presenter looking at
			// a windowed deck on the projector deserves to be told which key fixes it
			// rather than left guessing. Silent when it worked, and silent when there was
			// no second screen to aim at in the first place (that is a normal single-screen
			// session, not a failure).
			// A DECK WENT IN AND HAS NOT SAID `ready` (its runtime died, or it is still loading on slow Wi-Fi). The window
			// stays: a slow load can still arrive, and the room keeps what it shows. The console takes the captions and the
			// rail back meanwhile (`stageStalled`), and they move to the Stage if it says `ready` after all.
			onStuck: () => {
				setStageStalled(true);
				notifyRef.current('The Stage has not started this deck, so its captions and progress rail are back here. Press S twice to try again.');
			},
			onPlaced: ({ placed, full }: { placed: boolean; full: boolean }) => {
				if (placed && !full) notifyRef.current(fillModeRef.current === 'console' ? 'Stage moved to your second screen. Press Fill Stage here to fill it.' : 'Stage moved to your second screen. Tap or click it to fill its screen.');
			},
			onFull: (state: { can: boolean; full: boolean }) => setStageFull({ ...state, known: true }),
			onMode: (mode: 'console' | 'pill') => setFillMode(mode),
			// THE STAGE DRIVES, and it drives through the SAME four verbs the console's own
			// keymap resolves to. It sends an action, never an index: `idx` has exactly one
			// writer, so a gesture on the projected window and a keypress on the console
			// cannot race to different answers, and the `{pv}` that goes back is what
			// repaints the Stage. Read through a ref because the controller is built once
			// and this closure would otherwise pin the first render's movers.
			onNav: (act: string) => {
				// AN ALLOWLIST, not a property lookup. `act` arrives on a postMessage, and
				// `NAV[act]` reaches Object.prototype — `constructor`, `toString`, `valueOf`
				// and `hasOwnProperty` all resolve to functions and would be CALLED. Nothing
				// there does anything today, and the nav is accepted strictly on
				// `e.source === stageWin`, so this is not reachable now.
				//
				// It is guarded anyway because both of those are one edit from untrue: the
				// `closed` path in this same controller already had to relax `e.source` to a
				// token match (a navigation's goodbye arrives with a different source), and
				// a dispatch table that grows a dangerous entry is a normal thing to happen.
				// A four-verb allowlist costs nothing and cannot become a primitive.
				if (act === 'next' || act === 'prev' || act === 'first' || act === 'last') stageNavRef.current[act]?.();
			},
		});
	}
	// ONE door for the Stage, from the pill and from `S` alike — and it hands the keyboard
	// BACK. `window.open` gives the new window focus, so the console's own keydown listener
	// (which is where every deck key is bound; the Stage binds only `f`) stopped receiving
	// anything the moment the Stage appeared. The first press of a presentation clicker did
	// nothing, and the remedy for a presenter looking at a dead clicker is to click the
	// laptop — which nothing on screen tells them. This cannot be driven from here
	// (Playwright's CDP input bypasses OS window focus, and headless has no window manager),
	// so it is reasoned from the platform rather than measured: `focus()` on the opener is a
	// no-op where the assumption is wrong and the whole fix where it is right.
	const openStage = React.useCallback(() => {
		const wasOpen = stageRef.current?.isOpen();
		stageRef.current?.toggle();
		const nowOpen = stageRef.current?.isOpen();
		setStageWanted(!!nowOpen);
		// The deck failed to build before the press (on a laptop the build runs when Present opens): build again for this
		// window. A second failure closes it with a notice (the build's catch below).
		if (!wasOpen && nowOpen && stageBuildFailedRef.current) setStageBuildTry((n) => n + 1);
		if (!wasOpen && !nowOpen) {
			notify('Allow pop-ups to open the Stage on your second screen.');
			return;
		}
		if (!wasOpen && nowOpen) {
			setStageFull({ can: false, full: false, known: false }); // a new window says its own state
			window.focus();
		}
	}, []);

	// "Fill Stage": the request has to run inside this click, so nothing awaits before it (stage-window.js `fullscreen`).
	const fillStage = React.useCallback(() => {
		void stageRef.current?.fullscreen().then((r) => {
			if (r === 'asked') notifyRef.current('Tap or click the Stage once to fill its screen.');
		});
	}, []);

	// Build (and rebuild) the Stage document while a Stage is open — async (engine render): the
	// window opens on the press with its holding page, and the deck is written once the doc lands.
	const fmAll = frontMatter;
	// The last Stage build's outcome on `<html data-stage-build>`, so a spec can wait for a build that failed before it
	// presses Stage instead of sleeping (HARD RULE #32; present-stage-errors.spec.ts). Nothing in the app reads it, like
	// `data-stage-placement`.
	const publishStageBuild = (outcome: 'built' | 'failed') => {
		try {
			document.documentElement.dataset.stageBuild = outcome;
		} catch {
			/* no document */
		}
	};
	// One boolean, so opening the Stage on a laptop (offered → offered and wanted) does not rebuild what is built.
	const stageBuild = open && (stageWanted || stageOffered);
	// biome-ignore lint/correctness/useExhaustiveDependencies: rebuild when the presented SET or theme changes, or a Stage press retries a failed build; extraTheme keyed by name (its content hash).
	React.useEffect(() => {
		if (!stageBuild || !placesReady) return;
		let canceled = false;
		const source = presentedDeck(fmAll);
		const build = () => buildStageDocument(options, source, set.length, paletteOverride, extraTheme, extraCss, modeOverride, stageRef.current?.token, webOrigins)
			.then(({ doc }) => {
				if (canceled) return;
				stageBuildFailedRef.current = false;
				publishStageBuild('built');
				stageDocRef.current = doc;
				stageRef.current?.write(doc);
			})
			.catch(() => {
				// NOT SILENT. A rejected render left the Stage on "Preparing the stage…"
				// forever while the console's pill read *not* pressed — the console telling
				// the presenter no Stage exists while the room reads a loading message.
				if (canceled) return;
				stageBuildFailedRef.current = true;
				publishStageBuild('failed');
				if (!stageRef.current?.isOpen()) return;
				// A Stage that never showed the deck closes: the console let go of its captions and rail on the press, and
				// they would otherwise be on neither surface while the room reads a holding page. One that is already showing
				// a deck (this was a rebuild for a palette or a lens) keeps the deck it has.
				if (!stageEverLiveRef.current) {
					stageRef.current.close();
					notifyRef.current('The Stage could not render this deck, so it closed. Press Stage to try again.');
				} else notifyRef.current('The Stage could not render this change; it is still showing the deck as it was.');
			});
		// Built NOW, while Present is opening, never deferred to idle. The render is one long main-thread task (~100 ms
		// on the owner's deck), and an idle build lands about when the presenter makes their first tap: the counter moved
		// and the slide stayed on the previous one for that long (supplied-page-position.spec). During the opening it
		// costs nothing anyone sees.
		void build();
		return () => {
			canceled = true;
			// The document stops being current the moment these inputs change or the build stops, so a Stage opened
			// before the next one lands shows its holding page, never a deck that has since changed.
			stageDocRef.current = '';
		};
	}, [stageBuild, placesReady, presentedDeck, set, fmAll, paletteOverride, extraTheme?.name, modeOverride, extraCss, options, chromeGen, (webOrigins ?? []).join(' '), stageBuildTry]);
	// The overview grid's thumbnails follow the deck's web-image choice like the stage does.
	const webKey = (webOrigins ?? []).join(' ');
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the list's value, not its identity.
	const overviewOptions = React.useMemo(() => ({ ...options, webOrigins }), [options, webKey]);
	// Keep the room's slide in step with the console's.
	React.useEffect(() => { stageRef.current?.show(shownSection, stageStep); }, [shownSection, stageStep]);
	// A SITE PALETTE CHANGE HAS TO REACH THE ROOM, and it could not.
	//
	// The chrome's palette is baked into the Stage document when it is BUILT, which is the
	// mechanism that works — an inline property on the popup's `<html>` is SHADOWED by the
	// baked rule on `#fey-chrome` itself (measured), so the painter that used to sit here
	// was writing where nothing could read it. Baking is only CURRENT, though, if the
	// document gets rebuilt: and the rebuild keys on `paletteOverride`, which is the deck's
	// own theme name and does not move when the SITE palette changes underneath it. So the
	// Stage kept the palette it opened with while the console changed around it — a mismatch
	// the audience is the one looking at. `site-chrome.ts` announces its own changes; listen.
	React.useEffect(() => {
		if (!open) return;
		const bump = () => setChromeGen((n) => n + 1);
		window.addEventListener(CHROME_CHANGE_EVENT, bump);
		return () => window.removeEventListener(CHROME_CHANGE_EVENT, bump);
	}, [open]);

	// Real read-aloud: a synchronized teleprompter over the current slide's prose,
	// with spoken audio when a voice is connected. Owns its own transport (the dock
	// play button drives it in read-aloud mode; the rehearsal clock in Rehearse).
	// Narration priority: an author's say override when the slide carries one —
	// else a recognized chart's computed facts (narrateChart; a funnel's
	// stage-to-stage conversion % exists only in the render, never the source
	// slideToSpeech reads) — else the generic on-slide prose. A speaker note is NOT
	// in this list: it is the author's alone and is never spoken or captioned.
	// Autoplay = read-aloud that chains across slides. Refs (declared above, near the
	// narration state the projection-upgrade guard reads) let the once-bound onFinish read
	// live position/intent without re-binding the reader each slide.
	// The deck's term registry (`terms:`), parsed from
	// front-matter. Author pronunciations beat the built-in dictionary, the symbol commons and the
	// patterns, on BOTH the live reader and the warm-ahead prefetch (same map → cache keys match).
	const terms = React.useMemo(() => termsSpokenMap(frontMatter), [frontMatter]);
	// The deck's language (Marp `lang:`). A non-English deck bypasses Cadenza's English
	// lexicon + number/period say-as so read-aloud doesn't inject English into it (#919) —
	// threaded into the reader AND the warm-ahead prefetch so both agree with the export.
	const lang = React.useMemo(() => frontMatterLang(frontMatter) ?? undefined, [frontMatter]);
	// The deck's `greeting:` / `closing:` (lib/core/resolve-bookends.mjs), read through a ref by the
	// once-bound onFinish and the transport.
	const bookends = React.useMemo(() => resolveBookends(frontMatter), [frontMatter]);
	const bookendsRef = React.useRef(bookends);
	bookendsRef.current = bookends;
	/** Start the closing, once: the gap after the last slide, then the line. False when there is none
	 *  to say (the deck sets no `closing:`, or it has already been said). */
	const startClosing = (): boolean => {
		const c = bookendsRef.current.closing;
		if (!c || closedRef.current) return false;
		// The last slide already thanked the room: saying it again sounds like a stutter.
		if (alreadyThanks(narrationAtRef.current(countRef.current - 1).text)) return false;
		closedRef.current = true;
		bookendCueRef.current = { waitMs: BOOKEND_GAP_MS };
		setBookend({ kind: 'closing', text: c.text });
		return true;
	};
	const startClosingRef = React.useRef(startClosing);
	startClosingRef.current = startClosing;

	// The presenter's voice, for a member who is following and not hearing it on the call. Set in a layout effect,
	// before the reader's own effects run, so a read never captures this member's own voice and bills their key
	// (§6 rule 7). Detaching hands the voice back, muted.
	const roomClipAsk = live?.clips ?? null;
	const following = !!live?.follow && !detached;
	const roomVoiceOn = open && !!roomClipAsk && following;
	// Following with no room voice (the narration comes through the call, or the presenter has none) means
	// this member's own voice stays off: the Voice button is disabled, so it could not be turned off again.
	React.useEffect(() => {
		if (following && !roomVoiceOn) setMuted(true);
	}, [following, roomVoiceOn]);
	React.useLayoutEffect(() => {
		if (!roomVoiceOn || !roomClipAsk) return;
		setRoomClipSource(async (spoken, signal) => {
			const c = await roomClipAsk(await sentenceHash(spoken), spoken.length, signal);
			return c ? new Blob([c.bytes as BlobPart], { type: c.mime }) : null;
		});
		return () => {
			setRoomClipSource(null);
			setMuted(true);
		};
	}, [roomVoiceOn, roomClipAsk]);

	const reader = useReadAloud(
		narrationText,
		{
			terms,
			lang,
			muted,
			emphasis: narrationEmphasis,
			debug: readAloudDebug,
			debugLabel: `slide ${clamped + 1}/${count}`,
			onFinish: () => {
				// A bookend finished. After the greeting, the slide it leads into speaks, once the
				// greeting's gap has passed; after the closing, the delivery is over.
				const b = bookendRef.current;
				if (b) {
					if (b.kind === 'greeting') bookendCueRef.current = { waitMs: BOOKEND_GAP_MS };
					else setAutoplay(false);
					setBookend(null);
					return;
				}
				if (!autoplayRef.current) return;
				if (clampedRef.current < countRef.current - 1) {
					// THE LEAVE BEAT. The last sentence lands on the slide it belongs to before the next
					// one appears; flipping on the frame it ended (measured, 2026-09-26) cut a closing
					// line off mid-breath. Scaled by the pace (`slideBeatMs('leave')`), cancelable like
					// the arrival beat, and dropped if the viewer navigated away in the meantime.
					leaveFromRef.current(clampedRef.current);
				} else if (!startClosingRef.current()) {
					setAutoplay(false); // walked off the last slide — autoplay is done
				}
			},
		},
	);
	// HOLDING A START FOR THE FULL READING: the rule and the reason are in present-play-wait.ts.
	const [playWait, setPlayWaitState] = React.useState<PlayWait | null>(null);
	const playWaitRef = React.useRef<PlayWait | null>(null);
	const setPlayWait = React.useCallback((next: PlayWait | null) => {
		playWaitRef.current = next;
		setPlayWaitState(next);
	}, []);
	const landed = projected.set === set;
	const reading = open ? narrationAt(clamped) : null;
	const adopted = !!reading && narration.text === reading.text && narration.emphasis === reading.emphasis;
	const stopWaiting = unwaited === set;
	const readingFinal = !reading || readingIsFinal({ landed, adopted, arrived: narration.idx === clamped, stopWaiting, ownWords: reading.ownWords });
	const readingFinalRef = React.useRef(readingFinal);
	readingFinalRef.current = readingFinal;
	// The greeting asks what the other slides say too, so with one to come a slide's own words are not enough.
	const greetingFinalRef = React.useRef(true);
	greetingFinalRef.current = landed || stopWaiting || greetedRef.current || !bookends.greeting || clamped !== 0;
	/** Take a held start back. */
	const dropPlayWait = React.useCallback(() => {
		if (playWaitRef.current === 'slide') setAutoplay(false);
		setPlayWait(null);
	}, [setPlayWait]);
	// A listening member's slide waits as well (the effect below); nobody pressed anything, so nothing shows it.
	const roomWait = roomVoiceOn && !muted && !bookend && !readingFinal;
	const holdingStart = open && (playWait !== null || roomWait);
	const setNowRef = React.useRef(set);
	setNowRef.current = set;
	React.useEffect(() => {
		if (!holdingStart) return;
		const id = window.setTimeout(() => setUnwaited(setNowRef.current), PLAY_WAIT_MS);
		return () => window.clearTimeout(id);
	}, [holdingStart]);
	// A member who starts following hands the deck to the presenter, so a Play of their own is dropped.
	React.useEffect(() => {
		if (following) dropPlayWait();
	}, [following, dropPlayWait]);
	// A member listening to the presenter's narration reads whichever slide the presenter is on, as it comes
	// up. This is not autoplay: it never advances (the presenter moves everyone), so it cannot detach them.
	// Each slide is started once; a slide that has finished is not read again, and a stop (mute) forgets it.
	const listenedRef = React.useRef(-1);
	const arrivedRef = React.useRef(-1);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the reader is read through its ref; its track and playing flag are the triggers.
	React.useEffect(() => {
		if (!roomVoiceOn || muted) {
			listenedRef.current = -1;
			return;
		}
		if (bookend || narration.idx !== clamped || listenedRef.current === clamped) return;
		const r = readerRef.current;
		// A Play of their own is held, or the reading is not final yet: this runs again when it is.
		if (playWaitRef.current || (!readingFinal && !r.paused())) return;
		if (r.track.cues.length === 0) return;
		// On the render that brings a new slide, a playing flag is the old slide's, still winding down. On any
		// later render of the same slide it is a read the member started by hand: theirs, not to be read again.
		const arrived = arrivedRef.current !== clamped;
		arrivedRef.current = clamped;
		if (r.playing) {
			if (!arrived) listenedRef.current = clamped;
			return;
		}
		listenedRef.current = clamped;
		r.play();
	}, [roomVoiceOn, muted, bookend, narration.idx, clamped, reader.track, reader.playing, readingFinal]);
	// After an autoplay advance, start the NEW slide's reader. Keyed on the NARRATION RECORD,
	// NOT on `clamped` and no longer on `reader.track`.
	//
	// Not `clamped` — the #904 fix. Narration is async STATE, so the slide index changes ONE
	// commit before the reader is rebuilt for the new text; a play() fired on the index-change
	// commit raced that rebuild and, on a loaded main thread, ran on a reader the pending
	// rebuild then tore down — reader.playing=false, no caption, chain frozen (the "two slides
	// then stops" report).
	//
	// Not `reader.track` either — the #1394 fix. `track` is memoized on its TEXT, so two
	// consecutive slides narrating identically produced the same object, the effect never
	// re-ran, and autoplay hung there permanently. The record commits once per navigation
	// whatever the text says, which is the honest "a new slide arrived" signal; and because it
	// commits in the same pass that (re)builds the reader — `useReadAloud` is called before
	// this effect, so its per-track rebuild effect is registered first and runs first in the
	// SAME commit — the reader is always ready by the time we play. When the text repeats, no
	// rebuild is needed at all and the intact reader is simply replayed from the top.
	//
	// The autoAdvanceRef guard still keeps manual prev/next/jump from auto-playing, and it is
	// what makes the extra fires this key can produce (a projection landing) free.
	const readerRef = React.useRef(reader);
	readerRef.current = reader;
	// The other half of the navigation gap (togglePresentation): registered after `useReadAloud`, so
	// the reader is already rebuilt for the record it sees. The claim names the record the Play was for
	// AND the track the reader held when it was pressed. A read running on that track, on the slide it
	// was for, clears it. A newer record (another slide), or a rebuilt track (the same slide's text
	// changed: a projection landing in the frame before the click commits), with the deck still meant
	// to play and nothing else about to start it (the autoplay hand-off, a beat), is the torn-down Play,
	// started again on what is up now.
	const narrationIdxRef = React.useRef(narration.idx);
	narrationIdxRef.current = narration.idx;
	// The decision is `playClaimStep` (present-play-claim.ts), which also says why a claim outlives an `autoplay` that is
	// still off: the effects of a commit made before the press can run before the press's own commit.
	const playForRef = React.useRef<PlayClaim<typeof reader.track> | null>(null);
	React.useEffect(() => {
		const want = playForRef.current;
		if (want === null) return;
		const step = playClaimStep(want, { narrationIdx: narration.idx, clamped, track: reader.track, playing: reader.playing, autoplay: autoplayRef.current, handOff: autoAdvanceRef.current || holdingRef.current });
		if (step === 'wait') return;
		playForRef.current = null;
		if (step === 'replay') playSlideRef.current();
	}, [narration, clamped, reader.playing, reader.track]);
	/** Read the slide that is up as part of the running deck: now, or as soon as its reading is final. */
	const playSlideRef = React.useRef(() => {});
	playSlideRef.current = () => {
		if (readingFinalRef.current) readerRef.current.play();
		else setPlayWait('slide');
	};
	// The held start goes. Registered after the reader, so the reader is already rebuilt for the reading it was waiting for.
	// biome-ignore lint/correctness/useExhaustiveDependencies: these are what can make the reading final; the reader, the start and the slide's reading are read as they are now.
	React.useEffect(() => {
		const kind = playWaitRef.current;
		if (!kind || !open || narration.idx !== clamped) return;
		if (landed && !adopted) {
			setNarrationText(narrationAtRef.current(clamped)); // the running deck does not take it by itself (#904)
			return;
		}
		if (!readingFinal || (kind === 'press' && !greetingFinalRef.current)) return;
		setPlayWait(null);
		if (kind === 'press') startPresentationRef.current();
		else if (autoplayRef.current && !readerRef.current.playing) readerRef.current.play();
	}, [open, playWait, landed, adopted, stopWaiting, readingFinal, narration, clamped]);
	playingRef.current = reader.playing;
	// Holding the between-slide beat: the new slide is up, the voice hasn't started yet.
	// Drives the caption band's reservation (below) so the band doesn't collapse and re-grow
	// across every transition — that flicker would be a new jank the beat itself introduced.
	const [holding, setHolding] = React.useState(false);
	// Read by `togglePresentation`, which is memoized: whether the transport reads Pause because a beat holds the deck.
	const holdingRef = React.useRef(holding);
	holdingRef.current = holding;
	// The pending between-slide beat, so a transport tap can CANCEL it rather than race it.
	const beatTimerRef = React.useRef(0);
	// The pace prefs, re-read on change so a Workspace switch takes effect on the live deck.
	const [pace, setPace] = React.useState<{ name: PaceName; slide?: number; section?: number }>({ name: 'natural' });
	React.useEffect(() => {
		const read = () => setPace({ name: pacePref() as PaceName, slide: beatOverride('slide'), section: beatOverride('section') });
		read();
		return onNarrationPrefsChange(read);
	}, []);
	// How long to hold on arriving at the CURRENT slide. Read through a ref by the
	// auto-advance effect so a pref change never re-fires that effect mid-transition.
	// The deck's OWN declared rhythm. Memoized on the front-matter block rather than derived
	// from the source, so an author typing in the editor does not re-create this on every
	// keystroke and thrash the beat effect that reads it.
	const deckPace = React.useMemo(() => frontMatterPace(frontMatter), [frontMatter]);
	// The deck's `delivery:` preset — how many moments a slide may gesture, how its focus looks
	// and paces, and where the cursor and ink still appear (lib/core/resolve-delivery.mjs). A deck register, not a
	// workspace setting, for the reason `pace:` gives: the author's choice travels with the deck.
	const delivery = React.useMemo(() => resolveDelivery(frontMatterDelivery(frontMatter)), [frontMatter]);
	const beatForArrival = React.useCallback((): number => {
		const md = set[clamped] ?? '';
		const kind = isSectionBoundary(md) ? 'section' : 'slide';
		// RESOLUTION ORDER (lib/core/resolve-pace.mjs states it once):
		//   ms override → deck `pace:` → workspace preset → natural.
		// The deck beats the workspace preset, which is the whole point: a deliberately slow,
		// weighty deck must not play brisk because the recipient's browser happens to hold that.
		// The presenter keeps a live escape hatch in the exact-millisecond override, which
		// `slideBeatMs` applies ahead of any name and which never persists into the artifact.
		const name = resolvePaceName(deckPace, pace.name) as PaceName;
		return slideBeatMs(kind, name, kind === 'section' ? pace.section : pace.slide);
	}, [set, clamped, pace, deckPace]);
	const beatForArrivalRef = React.useRef(beatForArrival);
	beatForArrivalRef.current = beatForArrival;
	// THE LEAVE BEAT's timer, apart from the arrival beat's: pausing inside it must not replay the
	// finished slide, so a pause there leaves `leavePendingRef` set and the next Play advances.
	const leaveTimerRef = React.useRef(0);
	const leavePendingRef = React.useRef(false);
	const advanceFrom = React.useCallback((from: number): boolean => {
		playForRef.current = null; // autoplay's own advance owns the next start
		leavePendingRef.current = false;
		if (clampedRef.current !== from) return false; // the viewer moved during the beat: they chose
		autoAdvanceRef.current = true; // play the next slide once it mounts
		selfAdvanceRef.current = true;
		enterRef.current = 'rest'; // narration is per slide: land it at rest, every point shown
		setIdx((i) => Math.min(i + 1, countRef.current - 1));
		return true;
	}, [setIdx]);
	const leaveFrom = React.useCallback(
		(from: number) => {
			const name = resolvePaceName(deckPace, pace.name) as PaceName;
			// The presenter's live "no beat" override (a 0ms slide beat) means no pause between slides
			// at all, on either side of the boundary.
			const beat = pace.slide === 0 ? 0 : slideBeatMs('leave', name);
			if (beat <= 0) {
				advanceFrom(from);
				return;
			}
			leavePendingRef.current = true;
			setHolding(true);
			leaveTimerRef.current = window.setTimeout(() => {
				leaveTimerRef.current = 0;
				// `holding` stays on through the advance: the arrival beat takes it over, so the deck
				// never reads as "not delivering" for a frame between the two beats.
				if (!autoplayRef.current || !advanceFrom(from)) {
					leavePendingRef.current = false;
					setHolding(false);
				}
			}, beat);
		},
		[deckPace, pace.name, pace.slide, advanceFrom],
	);
	const leaveFromRef = React.useRef(leaveFrom);
	leaveFromRef.current = leaveFrom;
	// A navigation or leaving Present drops a pending leave beat: it belonged to the slide it was on.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `clamped` and `open` are the triggers.
	React.useEffect(
		() => () => {
			// A pending beat set `holding`; nothing else would clear it once the timer is gone, and
			// the transport would read Pause with nothing playing (checker, reproduced).
			if (leaveTimerRef.current) {
				window.clearTimeout(leaveTimerRef.current);
				setHolding(false);
			}
			leaveTimerRef.current = 0;
			leavePendingRef.current = false;
		},
		[clamped, open],
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `narration` is the arrival signal (a fresh record per navigation, committed alongside the reader's rebuild); reader/pace are read via ref by design.
	React.useEffect(() => {
		if (!autoAdvanceRef.current) return;
		autoAdvanceRef.current = false;
		// A hand-off armed by a move that then changed nothing (the rail tapped on the slide already up) can sit armed
		// until a later move; by then the presenter may have paused, and Pause must win.
		const manual = manualArrivalRef.current;
		manualArrivalRef.current = false;
		if (playWaitRef.current === 'slide') setPlayWait(null); // it was for the slide just left; this one starts itself
		if (!autoplayRef.current) return;
		// A SILENT slide the presenter moved to mid-play is HELD — shown for a moment, then the deck moves on — rather than
		// skipped at once, which made Previous onto a silent title bounce straight back. The hold is this beat, stretched:
		// `holding` stays on and `beatTimerRef` owns the timer, so the transport reads Pause and Pause cancels it.
		if (manual && readerRef.current.track.cues.length === 0) {
			silentHoldRef.current = true;
			setHolding(true);
			const hold = window.setTimeout(() => {
				beatTimerRef.current = 0;
				silentHoldRef.current = false;
				if (!autoplayRef.current) return setHolding(false);
				if (clampedRef.current < countRef.current - 1) {
					selfAdvanceRef.current = true;
					autoAdvanceRef.current = true;
					enterRef.current = 'rest';
					setIdx((i) => Math.min(i + 1, countRef.current - 1));
				} else {
					setHolding(false);
					if (!startClosingRef.current()) setAutoplay(false);
				}
			}, Math.max(SILENT_DWELL_MS, beatForArrivalRef.current()));
			beatTimerRef.current = hold;
			return () => {
				window.clearTimeout(hold);
				beatTimerRef.current = 0;
				silentHoldRef.current = false;
				setHolding(false);
			};
		}
		// THE BETWEEN-SLIDE BEAT (Part 3). The new slide is already rendered and on screen;
		// hold here before speaking so the audience reads it first. Advancing and speaking in
		// the same tick — what this did before — is the reverse of what every practitioner
		// prescribes, and it is why delivery read as "way too fast" even while individual
		// slides sounded fine. The deliberate pause was literally 0 ms; the only gap was
		// whatever the network cost, which is the accidental pause Part 2 removed.
		//
		// Depth comes from the boundary: arriving at a `divider` slide is a section break and
		// gets the longer beat. A 0 beat (Brisk with an explicit 0 override) plays immediately
		// rather than scheduling a pointless timer.
		const beat = beatForArrivalRef.current();
		if (beat <= 0) {
			setHolding(false); // a leave beat may have handed the hold over
			playSlideRef.current();
			return;
		}
		setHolding(true);
		const id = window.setTimeout(() => {
			beatTimerRef.current = 0;
			setHolding(false);
			// Re-check intent at FIRE time, not schedule time: Pause (or leaving Present)
			// during the beat must not be overridden by a timer set before it. `autoplay` is
			// cleared by pause/close, so it is the honest signal that the chain is still wanted.
			//
			// `playing` is the second guard, and it is not redundant. Tapping the transport
			// during a beat starts the slide immediately; this timer is still pending and the
			// tap SET `autoplay`, so on autoplay alone it would fire a second, non-resume
			// play() — which is a barge-in: abort, reset, back to word one, cutting off the
			// sentence already sounding (red team, #1352).
			if (autoplayRef.current && !readerRef.current.playing) playSlideRef.current();
		}, beat);
		beatTimerRef.current = id;
		return () => {
			window.clearTimeout(id);
			beatTimerRef.current = 0;
			setHolding(false);
		};
	}, [narration]);
	// A BOOKEND CHANGED — one started, or the greeting ended and hands over to the slide. Keyed on
	// the bookend record for the reason the advance effect above is keyed on the narration record:
	// it commits in the same pass that rebuilds the reader for the new text, so the reader is ready
	// when this plays it. The pause before it is a between-slide beat in every way that matters —
	// shown as `holding`, and canceled by the transport through `beatTimerRef`.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `bookend` is the signal; the reader and intent are read via ref by design.
	React.useEffect(() => {
		const cue = bookendCueRef.current;
		bookendCueRef.current = null;
		if (!cue) return;
		// A silent slide has nothing to play: the skip below takes it once the gap is over.
		const go = () => {
			if (!autoplayRef.current || readerRef.current.playing || readerRef.current.track.cues.length === 0) return;
			if (bookendRef.current) readerRef.current.play();
			else playSlideRef.current();
		};
		if (cue.waitMs <= 0) {
			go();
			return;
		}
		// Only after the greeting: the closing's own pause is guarded by `bookend` being set.
		const handover = !bookendRef.current;
		setHolding(true);
		if (handover) setBookendGap(true);
		const id = window.setTimeout(() => {
			// Clear the shared handle only if it is still OURS — another beat may have taken it.
			if (beatTimerRef.current === id) beatTimerRef.current = 0;
			setHolding(false);
			setBookendGap(false);
			go();
		}, cue.waitMs);
		beatTimerRef.current = id;
		return () => {
			window.clearTimeout(id);
			if (beatTimerRef.current === id) beatTimerRef.current = 0;
			setHolding(false);
			setBookendGap(false);
		};
	}, [bookend]);
	// A slide with no readable prose never fires onFinish (nothing to read), which
	// would stall the chain — so while autoplaying, skip an empty slide straight to
	// the next (or, on the last, say the closing or end the run). This is the SECOND way a
	// delivery reaches the end of the deck: a silent "Thank you" slide ends here, never in
	// onFinish, and is exactly where a closing belongs.
	//
	// Only on the CURRENT slide's track. Narration is state, so the index moves one commit
	// before the reader is rebuilt (the #904 note above): on that commit `reader.track` is still
	// the slide just left. Leaving a silent slide for a spoken one read the OLD, empty track and
	// skipped the spoken slide too — Play from a silent title slide went straight past slide 2
	// (present-bookends.spec.ts, whose first pass hid it only because the greeting's gap held
	// this effect). `narration.idx` names the slide the track was built for.
	React.useEffect(() => {
		// A silent slide the presenter moved to is being held by the arrival beat, which moves on itself.
		if (!autoplay || bookend || bookendGap || silentHoldRef.current || narration.idx !== clamped || reader.track.cues.length > 0) return;
		playForRef.current = null; // the skip owns the next start, not a Play claim on this silent slide
		if (clamped < count - 1) {
			selfAdvanceRef.current = true;
			autoAdvanceRef.current = true;
			enterRef.current = 'rest';
			setIdx((i) => Math.min(i + 1, count - 1));
		} else if (!startClosingRef.current()) {
			setAutoplay(false);
		}
	}, [autoplay, bookend, bookendGap, narration.idx, reader.track.cues.length, clamped, count, setIdx]);
	// Warm-ahead: keep a WINDOW of upcoming slides synthesized in the background, so a
	// slide transition never pays a cold first-sentence round trip. The within-slide
	// scheduler only ever runs ahead of a slide's OWN remaining sentences, never across a
	// boundary — this is what closes that gap.
	//
	// Three things changed here (2026-08-03), each fixing a way the old version quietly
	// did nothing:
	//   · WINDOW, not one slide. It warmed exactly `clamped + 1`, so a 2-sentence slide
	//     followed by an 8-sentence one warmed a fraction of what was about to be spoken.
	//     The depth is a workspace pref, `auto` by default → sized from the measured p95
	//     synth latency for the ACTIVE voice (narration-prefs.js), so a slow link warms
	//     deeper without anyone configuring anything.
	//   · Not autoplay-only. It required `autoplay`, so arrow-key navigation — how a
	//     presenter actually drives a deck — prefetched nothing whatsoever. Voice being ON
	//     is the honest signal of intent to hear audio; that is the gate now. This also
	//     covers Present opening with Voice already on, and the moment the user unmutes:
	//     both land here, so the CURRENT slide is warm before Play is ever pressed.
	//   · The current slide is in the window. It was assumed already playing; on open (or
	//     on unmute before Play) it is not, and that first cold sentence IS the "press play
	//     and wait" the reporter described.
	// Still gated on `!muted`: never synthesize — never BILL — audio the user won't hear.
	//
	// KNOWN, ACCEPTED GAP (red-team finding, carried forward): a chain of several
	// consecutive EMPTY slides advances almost instantly (the skip-effect below), so this
	// re-fires at each transient index with little head start. A deeper window makes this
	// milder than it was — the slide after the chain is usually already in the window —
	// but it is not eliminated. Not a correctness bug: a slower warm just means playback
	// does the synth itself when it arrives.
	const [lookahead, setLookahead] = React.useState(DEFAULT_LOOKAHEAD);
	// Resolve the window against the live voice + pref, and re-resolve when either moves.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-resolve when the active voice changes (rung) as well as on a pref change.
	React.useEffect(() => {
		if (!open) return;
		let live = true;
		// Ask the voice model for the key it RECORDS under. Assembling one here is what
		// broke this the first time: Present built a calibration-shaped `openrouter-tts`
		// while the recorder wrote `openrouter-tts|hexgrad/kokoro-82m|af_heart`, so every
		// lookup missed, `n` stayed 0, and `auto` silently pinned to the default forever
		// while looking healthy (Copilot review, #1352).
		const resolve = () => {
			narrationLatencyKey().then((k) => {
				if (live) setLookahead(resolveLookahead(k));
			});
		};
		resolve();
		const unsubscribe = onNarrationPrefsChange(resolve);
		return () => {
			live = false;
			unsubscribe();
		};
	}, [open, reader.rung]);
	React.useEffect(() => {
		if (!open || muted || roomClipAsk || following) return; // never synth (bill) TTS the user won't hear while Voice is muted, or one the room's clips replace, or while following (the presenter's voice is not theirs to pay for)
		// Nearest-first: the slide being spoken now, then the ones after it. Order matters —
		// voice-model's prefetch queue is FIFO at a small fixed concurrency, so whatever is
		// enqueued first is what wins the race that is actually about to happen.
		const texts: string[] = [];
		// `.text` only: emphasis shifts WHEN a cue is spoken, never WHAT is spoken, so the clip cache
		// keys these prefetches build are identical with or without it.
		for (let i = clamped; i <= clamped + lookahead && i < set.length; i++) texts.push(narrationAt(i).text);
		if (!texts.length) return;
		// Stop this warm from firing any FURTHER requests once it's superseded — the slide
		// advanced again, Voice was muted, or Present closed — so an abandoned warm doesn't
		// keep working through the rest of the window in the background (independent-checker
		// finding). A request already in flight when this fires just finishes on its own;
		// see warm()'s own comment in voice-model.js.
		const ctl = new AbortController();
		warmNarrationWindow(texts, ctl.signal, terms, lang);
		return () => ctl.abort();
	}, [open, muted, roomClipAsk, following, clamped, lookahead, set, narrationAt, terms, lang]);
	// Per-slide narration readiness for the rail's "ready" band.
	//
	// Split into an EXPENSIVE part and a CHEAP part, because this has to be polled. The
	// band's whole job is to keep advancing while playback is frozen — that is what says
	// "buffering" rather than "crashed" — and a stall involves no navigation, so a
	// recompute-on-navigation would leave it motionless during exactly the event it exists
	// to report.
	//
	// The expensive part (splitting the deck into spoken sentences — one `buildTrack` per
	// slide) depends only on the deck, so it is memoized. The polled part is one
	// `getAllKeys` plus a set intersection.
	// `narrationAt` (not the ref) is the honest dependency: it already re-creates when the DOM
	// projection lands, which is exactly when a slide's narration text — and therefore its
	// cache keys — change.
	// GATED ON `open`. This memo sits above the `if (!open) return null` and PresentOverlay is
	// mounted for the whole Studio session, so ungated it ran a full buildTrack over every slide
	// on every deck edit — an O(deck) pass on the EDITOR's typing path, for a readiness display
	// nobody had open (Munger inversion, #1352). Present-only work belongs to Present.
	const readinessSentences = React.useMemo(
		() => (open ? spokenSentencesPerSlide(set.map((_, i) => narrationAt(i).text), { terms, lang }) : EMPTY_SENTENCES),
		[open, set, narrationAt, terms, lang],
	);
	// The presenter answers a member's request for a sentence's clip from what it already holds. It names the
	// run's sentences by hash, so a request for anything else (another deck's text) finds nothing (§7.3).
	const serveClips = live?.serveClips;
	const presentingToAll = !!live?.presentingToAll;
	React.useEffect(() => {
		if (!open || !presentingToAll || muted || !serveClips) return;
		const byHash = new Map<string, string>();
		// Only the slides around where the presenter is: a request for a sentence far off (an attacker's walk
		// through the deck) is not answered, and the clips a member needs are always inside this window.
		const near = readinessSentences.slice(Math.max(0, clamped - 1), clamped + 5).flat();
		const ready = Promise.all(near.map(async (sentence) => void byHash.set(await sentenceHash(sentence), sentence)));
		serveClips(async (hash) => {
			await ready;
			const sentence = byHash.get(hash);
			// The encoder loads only for a presenter that is serving, never with the first paint.
			return sentence ? (await import('./narration-bake')).narrationClipForRoom(sentence) : null;
		});
		return () => serveClips(null);
	}, [open, presentingToAll, muted, serveClips, readinessSentences, clamped]);
	const [readyFractions, setReadyFractions] = React.useState<number[]>([]);
	// WINDOWED, from the playhead forward (#1392). The poll used to ask about every sentence in
	// the deck, every 2s, on the same main thread as `decodeAudioData` — the surface a whole
	// commit went into proving must not stutter.
	//
	// It never needed to. The rail's prefetch front is contiguous from the playhead by
	// construction: it stops at the first slide that is not fully cached, because you would
	// stall at that gap before reaching anything beyond it. Slides far ahead therefore cannot
	// change what is drawn until you get there. Bounding the question at the lookahead depth
	// plus a small margin removes the deck-size term entirely — and at that point the store's
	// single `getAllKeys` is comfortably the right primitive, which is the other half of the
	// lesson: the previous attempt here replaced that read with one probe per sentence, on the
	// reasoning that it should scale with the deck rather than the store, and measured 7x SLOWER
	// on an empty store — the state every new user is in. It was reverted. Ask a smaller
	// question, don't buy a cleverer answer.
	//
	// A small look-BACK as well as the forward window. It buys nothing for the fills — the front
	// is floored at the playhead — but the per-slide `ready` array also feeds the rail's
	// assistive label, and presenters step backwards constantly. Without it, tabbing to the slide
	// you just left would stop announcing "narration ready" for audio that is plainly cached.
	//
	// WHAT THE WINDOW MAY NOT DO IS SHRINK WHAT THE RAIL DRAWS. Readiness reads the on-device
	// store, so a deck PREPARED in an earlier session is cached end to end — and a windowed poll
	// that zero-fills everything outside its bounds reports a 5-slide runway on a 60-slide deck
	// that is fully ready, because `prefetchFrontOf` stops at the first unmeasured slide. That
	// turns "prepared" into a bar that looks unprepared, on the one indicator whose entire job is
	// telling a buffering deck from a broken one (#1389). The optimization would have eaten the
	// feature it was optimizing.
	//
	// So: one FULL sweep when Present opens (or the deck changes), then windowed refreshes that
	// MERGE into what is already known instead of replacing it. The repeating 2s cost — the one
	// that lands on the same main thread as `decodeAudioData` — is what gets bounded; the
	// once-per-open cost is not worth bounding. A value outside the current window is the last
	// measurement of that slide, which can only be stale toward over-reporting runway the viewer
	// has not reached yet, and the window sweeps over it as they advance.
	const { from: windowStart, to: windowEnd } = readinessWindow(clamped, readinessSentences.length, lookahead);
	// False until this deck has had its one full sweep. Reset by the effect below whenever the
	// deck (or Present's openness) changes, so a new deck never inherits the previous one's
	// readiness and never skips its own sweep.
	const sweptRef = React.useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `readinessSentences` IS the trigger — its identity changing means a different deck, whose sweep has not happened.
	React.useEffect(() => {
		sweptRef.current = false;
	}, [readinessSentences]);
	React.useEffect(() => {
		if (!open || muted) {
			setReadyFractions([]);
			return;
		}
		let live = true;
		const refresh = () => {
			const full = !sweptRef.current;
			const from = full ? 0 : windowStart;
			const to = full ? readinessSentences.length : windowEnd;
			narrationReadiness(readinessSentences.slice(from, to))
				.then((slice) => {
					if (live && full) sweptRef.current = true;
					if (live)
						// Keep the OLD array identity when nothing moved. This fires every 2s for as
						// long as Present is open, and a fresh array each time re-rendered the whole
						// tree — including the rail — on the same main thread as audio decode, for no
						// visible change. Most polls report exactly what the last one did.
						setReadyFractions((prev) => {
							const r = mergeReadiness(prev, slice, from, readinessSentences.length);
							return sameFractions(prev, r) ? prev : r;
						});
				})
				.catch(() => {
					// A failed read invalidates the sweep too: otherwise the next tick would refresh
					// only the window and leave the rest of the deck zeroed for good.
					sweptRef.current = false;
					if (live) setReadyFractions((prev) => (prev.length === 0 ? prev : EMPTY_SENTENCES_N));
				});
		};
		refresh();
		// 2s: slow enough to be invisible against a single IndexedDB key read, fast enough
		// that a viewer watching a stall sees the runway grow rather than a frozen bar.
		const id = window.setInterval(refresh, 2000);
		return () => {
			live = false;
			window.clearInterval(id);
		};
		// `clamped` and `windowEnd` join the deps because the WINDOW moves with the playhead —
		// without them the poll would keep asking about the slides around wherever Present was
		// opened. Re-arming on navigation is also what refreshes the rail immediately on a jump
		// rather than up to 2s later.
	}, [open, muted, readinessSentences, windowStart, windowEnd]);

	// ── THE GUIDE RUNG (#1397) ───────────────────────────────────────────────────────────────
	//
	// A Vetrina cursor that points at the part of the slide currently being narrated. Two things
	// decide whether it feels right, and both are architectural rather than cosmetic.
	//
	// ONE CONDUCTOR. Read-aloud owns the clock. There is no timer anywhere in here: the cursor
	// moves when `reader.active.cueIndex` changes and at no other time. Vetrina's storyboard
	// would have paced itself on its own `readMs` dwell, and two clocks over one narration drift
	// apart WITHIN a slide — the cursor ends up pointing at the sentence before or after the one
	// being spoken, which is worse than not pointing at all. So this drives the bare stage, not
	// a walkthrough, and when synthesis stalls the cursor simply holds where it is.
	//
	// CROSS-FRAME. The slide is a same-origin iframe and Vetrina's stage never enters one. The
	// target is a `RectSource` (the #1400 widening) backed by the shared frame-geometry bridge,
	// so the library still knows nothing about iframes and the Studio supplies the mapping.
	const guideStageRef = React.useRef<VetrinaStage | null>(null);
	// WHERE the slide is, set by the beat below before each call: on the Stage the slide IS the
	// document; in the console it is an iframe. The conductor asks through this, never directly.
	const guideWhereRef = React.useRef<{ onStage: boolean; doc: () => Document | null; frame: () => HTMLIFrameElement | null } | null>(null);
	const setGuideAimingRef = React.useRef<(on: boolean) => void>(() => {});
	// THE CONDUCTOR (guide-conductor.ts): the plan, the rest, the hold, the walk, the focus and the
	// ink, one set of rules shared with the exported player (HARD RULE #1). This component feeds it
	// beats and owns only the stage's lifetime and where the slide is.
	const guide = React.useMemo(
		() =>
			createGuideConductor({
				stage: () => guideStageRef.current,
				aim: (t, p) => {
					const w = guideWhereRef.current;
					return !w ? null : w.onStage ? guideAimIn(w.doc(), t, p) : guideAimFor(w.frame, t, p);
				},
				cue: (t, p) => {
					const w = guideWhereRef.current;
					return !w ? null : w.onStage ? guideCueInDoc(w.doc(), t, p) : guideCueFor(w.frame, t, p);
				},
				onAiming: (on) => setGuideAimingRef.current(on),
				// A BOUND SENTENCE's scene reads the shown slide's section and draws on known parts.
				section: () => {
					const w = guideWhereRef.current;
					if (!w) return null;
					try {
						const found = w.onStage ? shownSlideSection(w.doc()) : (w.frame()?.contentDocument?.querySelector('section') ?? null);
						return found && 'classList' in found ? found : null;
					} catch {
						return null;
					}
				},
				sceneCue: (section, els, kind, strength) => {
					const w = guideWhereRef.current;
					return !w ? null : sceneCue(w.onStage ? null : w.frame, section, els, kind, strength);
				},
			}),
		[],
	);
	const guideLive = open && guideOn && !rehearse;
	// THE GUIDE AND THE HOVER NEVER SHARE THE SCREEN. They are two features: the Guide presents,
	// the hover is how a person digs in. While the Guide PLAYS it owns the slide's emphasis and the
	// chart hover (and its number keys) is off — the hover's inline opacity would override the
	// Guide's focus and open a card over the playing slide (measured, 2026-09-26). PAUSING hands the
	// slide to the pointer: the Guide lifts its focus and the hover comes back. Same test as
	// `delivering` below, which is declared too late in this body to read here.
	// `autoplay` covers the hand-off between slides: the finished reader stops a commit or two
	// before `holding` starts, and without it the hover layer mounted for a frame at every slide
	// change (checker, measured). It stays true for the whole presentation and clears on pause.
	const guideDelivering = reader.playing || holding || autoplay;
	const guidePlaying = guideLive && guideDelivering;
	// The hover layer comes back on pause as a NEW controller, bound to nothing: Present binds it to
	// the slide on each render (`onRender` below), and pausing renders no slide. So bind it here. The
	// layer's own effect (a child's) has already re-mounted it by the time this one runs.
	React.useEffect(() => {
		if (open && !guidePlaying) chartDetailRef.current?.onSlide(0);
	}, [open, guidePlaying]);
	// Does the CURRENT sentence have something on the slide to point at? Drives both the fake
	// cursor's visibility and whether the real one may be hidden — see the two notes below.
	const [guideAiming, setGuideAiming] = React.useState(false);
	setGuideAimingRef.current = setGuideAiming;
	// WHERE THE CURSOR LIVES follows the deck. Guide aims the ROOM's attention at the
	// text being narrated, so when a Stage is open the pointer belongs in that window,
	// over the slide the room is actually reading — pointing at the console's copy would
	// gesture at a screen nobody but the presenter can see. With no Stage the console is
	// the only surface and the cursor stays here, exactly as before. The stage is rebuilt
	// when this flips (`stageHost` is in the deps), because a Vetrina stage is bound to
	// the document it was created in.
	// GUARDED, because this runs in the RENDER BODY and the window it reaches into is not
	// always ours any more. Once the Stage had been navigated cross-origin, reading
	// `.document` threw a SecurityError during render — and there is no boundary between
	// here and the Studio's own ErrorBoundary, so the next re-render swapped the entire
	// Studio for its crash card, mid-talk. Measured: one ArrowRight after the navigation
	// took the whole surface down. The controller now notices and clears `stageHost`, but
	// a render can land inside that window, so this refuses to be the thing that crashes.
	const guideRoot = React.useMemo(() => {
		try {
			return stageHost?.win.document.body ?? null;
		} catch {
			return null;
		}
	}, [stageHost]);
	React.useEffect(() => {
		if (!guideLive) return;
		const host = guideRoot ?? dialogRef.current;
		if (!host) return;
		// `caption: 'none'` — a bare pointer layer. Present already owns its chrome and its exit;
		// a second Exit button and a "click anywhere to take over" hint would be chrome competing
		// with chrome. Guide never drives the deck, so there is nothing to take over FROM.
		// Two theme choices, both made by looking at it on the real surface rather than by taste:
		//
		// `cues: { anticipate: false }` — no streak. In a walkthrough the anticipation sweep leads
		// the eye across a whole app once per beat; here the cursor moves a short distance several
		// times per SLIDE, and a light streak drawn across the deck on every sentence reads as a
		// scratch on the slide rather than as guidance.
		//
		// `speed: 'fast'` — the cursor must not trail the voice. `point()` spends a "register
		// beat" before it glides, which exists because in a walkthrough the viewer reads the
		// caption FIRST and the cursor follows. Guide inverts that: the narration is already
		// speaking, so the same pause lands the cursor on a sentence the voice has half finished.
		// `fast` scales both the register beat and the glide by 0.72, which is the in-API lever
		// for this and keeps the motion curve the library curates.
		const stage = createStage({ root: host, onExit: () => setGuideOn(false), theme: guideStageTheme(delivery.motion) });
		// BORN HIDDEN. Vetrina spawns its cursor at the center of the screen, which in a walkthrough
		// is neutral chrome — and in Present is the middle of the slide card, directly on the title.
		// So switching Guide on dropped an arrow onto the deck's own words and left it there until
		// the first cue resolved. No target yet is the same state as no target later, and it gets
		// the same answer.
		stage.setCursorVisible(false);
		guide.reset();
		guideStageRef.current = stage;
		return () => {
			guideStageRef.current = null;
			guide.reset(); // the hand, the focus and the aim go with the stage that drew them
			stage.destroy();
		};
		// `motion: 'system'` for a full-motion preset, so a reduced-motion device still lands on
		// `legible`: a preset may ask for less motion than the viewer's setting, never more.
	}, [guideLive, guideRoot, delivery.motion, guide]);
	// A preset change to one with no ink (restrained → somber, mid-present) takes the cursor down
	// now, rather than leaving the last one up until a slide change rebuilds the stage.
	React.useEffect(() => {
		if (delivery.ink !== 'none') return;
		guide.dropInk();
	}, [delivery.ink, guide]);

	// Move on the reader's beat — but on the BLOCK, not on the sentence.
	//
	// A cue is a sentence, and gesturing on every one of them is what made Guide read as a
	// karaoke follower: six or eight trips per dense slide, several of them between two
	// sentences of the same paragraph. The hand of a presenter rests, moves to a thing worth
	// naming, makes a gesture that fits it, and withdraws. So a cue that resolves to the SAME
	// element as the last one is a REST: no move, no ink, nothing at all.
	//
	// Abort any gesture still in flight first: a block change while the cursor is mid-stroke
	// must retarget, not queue up behind it and arrive two sentences late.
	// The Guide runs GUIDE_LEAD_MS ahead of the reader (read-aloud.ts), so its focus lands as the
	// sentence's first word is heard rather than after it.
	const activeCue = reader.guideCue;
	// THE SLIDE IS PART OF THE TRIGGER, and leaving it out is a silent stop.
	//
	// A cue index is per-SLIDE, so it resets to 0 on every navigation. On a deck whose slides
	// narrate in one or two sentences, the index that ends slide 1 can be the index that begins
	// slide 2 — the state never changes, React bails out of the effect entirely, and Guide
	// simply stops after the first slide with no error anywhere. Measured on the real overlay: a
	// three-slide deck produced exactly ONE gesture in forty seconds.
	//
	// This is #1394's defect in a second place (the advance effect keyed on a memo that repeated
	// text made identical), and the same fix applies — trigger on a value that changes whenever a
	// navigation happens, regardless of what the narration says.
	const guideBeat = `${narration.idx}:${activeCue}:${guideDelivering ? 'play' : 'pause'}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: the beat (slide + cue index) IS the trigger; track/frame are read at fire time on purpose.
	React.useEffect(() => {
		if (!guideStageRef.current) return;
		// ONE DECISION, TWO GEOMETRIES. On the Stage the slide IS the document; in the console it is
		// an iframe and every rect is mapped out through the frame's scale. The conductor's choice of
		// element, gesture and resting place is the same function underneath both.
		guideWhereRef.current = {
			onStage: !!guideRoot,
			doc: () => stageHost?.win.document ?? null,
			frame: () => cardRef.current?.querySelector<HTMLIFrameElement>('iframe.live') ?? null,
		};
		// A BOUND SENTENCE plays its scene in the delivery's own style (engineering/decisions/
		// 2026-09-27-delivery-styles-and-component-scenes.md): the narrator named the part, the
		// component's scene finds it, the delivery's style file says what the act does. A slide the
		// narrator does not bind (prose, an authored caption) takes the text path.
		const cueAt = activeCue >= 0 ? (reader.track.cues[activeCue]?.charOffset ?? -1) : -1;
		const style = (DELIVERY_STYLES as Record<string, { express: SceneStyle } | undefined>)[delivery.name]?.express;
		// While a bookend (greeting, closing) speaks, the text being read is not the slide's, so the
		// slide's binding does not apply.
		const scene = !bookend && narration.refs && style ? { refs: narration.refs, at: cueAt, style } : null;
		const before = guide.aimed();
		guide.beat({ slide: narration.idx, cue: activeCue, texts: reader.track.cues.map(cueDisplayText), track: reader.track, delivering: guideDelivering, delivery, scene });
		// THE LEAD'S CALIBRATION: when this beat's focus reached the screen, reported back to the reader,
		// which sizes the lead from how long this device takes to get there (read-aloud.ts `guideLeadFor`).
		// Only a beat that MOVED the focus is a sample: a rest changes nothing on screen and would pull
		// the median toward React's commit alone. Two frames: the first frame's callback runs before its
		// paint, the second's after it, so the style, layout and paint of the swap are inside the sample.
		if (!guideDelivering || activeCue < 0 || guide.aimed() === before) return;
		let raf = requestAnimationFrame(() => {
			raf = requestAnimationFrame((paintedAt) => reader.reportGuidePaint(activeCue, paintedAt));
		});
		return () => cancelAnimationFrame(raf);
	}, [guideBeat, guideLive, guideRoot]);

	// THE READ-ALONG (owner, 2026-09-26). Inside the focused TEXT element, the word being spoken
	// lights, on the caption's own clock, so the slide, the caption and the voice agree. Only the
	// focused element reads along — never the whole slide — and a chart mark has no words to read.
	// Somber turns it off (`wordFocus: false`): a moving highlight is the motion it refuses.
	const saidCue = reader.active?.cueIndex ?? -1;
	const saidWord = reader.active?.wordIndex ?? -1;
	// biome-ignore lint/correctness/useExhaustiveDependencies: the active word IS the trigger; the refs are read at fire time on purpose.
	React.useEffect(() => {
		// Only while the Guide is on the sentence being said: in its lead it is already on the next
		// one, and this sentence's words must not light inside that one's element.
		const words = guideLive && saidCue >= 0 && saidCue === reader.guideCue ? (reader.track.cues[saidCue]?.words.map((w) => w.display) ?? []) : null;
		guide.readAlong(words, saidWord, delivery, captionsOn);
	}, [saidCue, saidWord, reader.guideCue, guideLive, delivery.wordFocus, captionsOn]);

	// HIDE THE REAL POINTER, with the safety rules that matter more than the effect: only over
	// the slide and its backdrop (never the dock — Pause must always be findable and clickable),
	// only while Guide is live AND actually aiming at something, back INSTANTLY on any movement,
	// and re-hidden after a few seconds of stillness so bumping the mouse does not kill the effect
	// for the rest of the deck.
	//
	// The `guideAiming` term is the one that matters: taking away the viewer's pointer is only
	// paid for by putting a better one in its place. On a slide narrated by a speaker note there
	// is no better one, so hiding would leave them with NO pointer at all — the two halves of
	// this feature have to fail together.
	//
	// AND IT IS THE POINTER ON THE SURFACE THE CURSOR IS DRAWN ON. With a Stage open the fake
	// cursor is over there, so the pointer to take away is the Stage's own — hiding the
	// CONSOLE's would leave the presenter mousing blind at their laptop to buy an effect on a
	// screen they aren't looking at, which is the inverse of the trade this makes. The idle
	// timer therefore watches whichever window owns the gesture, and the Stage (a display
	// nobody touches) simply goes quiet and stays that way.
	const [pointerHidden, setPointerHidden] = React.useState(false);
	React.useEffect(() => {
		if (!guideLive || !guideAiming) {
			setPointerHidden(false);
			return;
		}
		const view = guideRoot?.ownerDocument.defaultView ?? window;
		let idle = 0;
		const arm = () => {
			window.clearTimeout(idle);
			idle = window.setTimeout(() => setPointerHidden(true), 3000);
		};
		const onMove = () => {
			setPointerHidden(false);
			arm();
		};
		view.addEventListener('pointermove', onMove, { passive: true });
		arm();
		return () => {
			window.clearTimeout(idle);
			view.removeEventListener('pointermove', onMove);
			setPointerHidden(false);
		};
	}, [guideLive, guideAiming, guideRoot]);
	// The Stage has no React-rendered surface to hang `cursor: none` on — its document is a
	// built string — so it is written directly, and unwound on teardown so a Stage that
	// outlives Guide is never left without a pointer.
	React.useEffect(() => {
		const body = guideRoot;
		if (!body) return;
		body.style.cursor = pointerHidden ? 'none' : '';
		return () => {
			body.style.cursor = '';
		};
	}, [guideRoot, pointerHidden]);
	/** The console's own pointer — never taken away for a cursor drawn in the other window. */
	const consolePointerHidden = pointerHidden && !guideRoot;

	// The rail's prefetch edge: per-slide fractions collapsed into one contiguous front, floored
	// at the progress edge so an LRU eviction behind the playhead can never draw the buffer
	// trailing playback.
	//
	// The floor is the SLIDE index, deliberately not `clamped + reader.progress`. Mixing in the
	// within-slide fraction made this memo recompute on every progress tick — an O(slides) scan
	// plus a fresh rail render per frame — while buying nothing: the floor only exists to stop the
	// buffer drawing BEHIND the playhead, and slide granularity settles that. Sub-slide precision
	// there cost audio smoothness on the main thread.
	const prefetchFront = React.useMemo(() => prefetchFrontOf(readyFractions, clamped), [readyFractions, clamped]);

	// The ONE Play (present redesign S3): Play narrates the current slide AND advances (like a
	// video) — it enables autoplay-chaining and plays; Pause pauses (autoplay stays on, so resume
	// keeps chaining; the deck's natural end turns autoplay off via onFinish). No separate "Auto".
	//
	// THE BEAT COUNTS AS PLAYING. During a between-slide hold the previous slide's reader has
	// ended and the next has not started, so `reader.playing` is false — but the deck is
	// mid-delivery and the button says Pause. Without this branch the tap took the ELSE path:
	// it started the slide early AND left the beat's timer pending, which then fired a second,
	// non-resume play() — a barge-in that cut the sentence and restarted from word one. So a
	// beat is paused by CANCELING it, not by pausing a reader that isn't running yet.
	const startPresentationRef = React.useRef(() => {});
	const togglePresentation = React.useCallback(() => {
		// A press on a start still held takes it back.
		if (playWaitRef.current) {
			dropPlayWait();
			return;
		}
		// PAUSED IN THE LEAVE BEAT: the slide was finished, so Play goes on to the next one rather
		// than reading this one again from the top.
		if (leaveTimerRef.current) {
			window.clearTimeout(leaveTimerRef.current);
			leaveTimerRef.current = 0;
			setHolding(false);
			setAutoplay(false);
			return;
		}
		if (leavePendingRef.current && !readerRef.current.playing) {
			setAutoplay(true);
			advanceFrom(clampedRef.current);
			return;
		}
		if (beatTimerRef.current) {
			window.clearTimeout(beatTimerRef.current);
			beatTimerRef.current = 0;
			setHolding(false);
			setBookendGap(false); // a canceled greeting gap must not hold the empty-slide skip forever
			silentHoldRef.current = false; // nor a canceled silent-slide hold
			setAutoplay(false);
			return;
		}
		// PAUSED IN THE HAND-OFF: autoplay has moved the deck on, and the new slide's arrival beat is not armed yet (it
		// arms in the effect the move's commit runs). No timer is pending and no reader is playing, but the deck is
		// mid-delivery and the transport reads Pause, so a tap here pauses. Without this branch it took the Play branch
		// below and started a slide early. Across this span `autoAdvanceRef` is set and `holding` is on: the leave beat
		// keeps it on through the move. `autoAdvanceRef` alone is not enough, because a move that changed nothing (Home on
		// slide 1) can leave it armed with no beat holding, and there the tap must still Play. Clearing it stops the
		// arrival effect from starting the beat.
		if (autoAdvanceRef.current && holdingRef.current && autoplayRef.current && !readerRef.current.playing) {
			autoAdvanceRef.current = false;
			manualArrivalRef.current = false;
			setHolding(false);
			setAutoplay(false);
			return;
		}
		if (readerRef.current.playing) {
			readerRef.current.pause();
			setAutoplay(false); // pausing stops the chain; resume re-enables it. Prevents the empty-slide
			// auto-skip from resurrecting playback when you navigate onto a divider after Pause.
		} else if (!readerRef.current.paused() && !(readingFinalRef.current && greetingFinalRef.current)) {
			readerRef.current.prime();
			setPlayWait('press');
		} else startPresentationRef.current();
	}, [advanceFrom, dropPlayWait, setPlayWait]);
	startPresentationRef.current = () => {
		setAutoplay(true);
		// Narration reads the whole slide, so Play shows the whole slide: a build part-way through its walk (step 0 after
		// a jump or a next, D2/S2) comes to rest, every point shown, as each slide autoplay reaches does (`rest`).
		setStepAt((p) => (p.idx === clampedRef.current && p.step !== null ? { ...p, step: null } : p));
		// THE GREETING: only on the first Play of this Present session, and only from slide 1.
		// Starting anywhere else uses it up, so a presenter who began mid-deck is never greeted
		// later. The salutation is the presenter's local hour, read now.
		if (!greetedRef.current) {
			greetedRef.current = true;
			const g = bookendsRef.current.greeting;
			if (g && clampedRef.current === 0 && anyNarrationRef.current() && !alreadyGreets(narrationAtRef.current(0).text)) {
				bookendCueRef.current = { waitMs: 0 };
				setBookend({ kind: 'greeting', text: greetingText(g.template, greetingPeriod(new Date().getHours())) });
				playForRef.current = null; // the greeting owns the start; no older claim may replay inside it
				return;
			}
		}
		// PLAY IN THE NAVIGATION GAP. A move commits the slide index one render before the narration
		// record (and the reader rebuilt for it), and a click can even run before the move commits at
		// all. A Play landing in either gap starts the PREVIOUS slide's reader, which the rebuild then
		// tears down without a finish: no caption, the button back on Play. The same happens on ONE
		// slide when its projection lands a frame before the click: the swap's new text commits with
		// the Play and rebuilds the reader under it. So remember which record and which track this
		// Play was for; the effect after the reader replays it if either is replaced first (#904).
		playForRef.current = { idx: narrationIdxRef.current, track: readerRef.current.track, live: false };
		if (narrationIdxRef.current !== clampedRef.current) return;
		readerRef.current.play();
	};
	// The pill names the SELECTED voice (model spine) — the one this read speaks in, or is waiting
	// for: "Loading voice… n%" while it warms, then its name. The room's voice is the presenter's.
	const selectedVoice = useSelectedVoiceLabel();
	const rungLabel = voicePillLabel({ rung: reader.rung, playing: reader.playing, room: roomVoiceOn, selected: selectedVoice });


	// REAL rehearsal plan — the deterministic planner the Drawing Board ships
	// (drawing-board-rehearsal.js): metas → per-slide dwell targets, role-specific
	// "why", and timed delivery beats. Pure (no engine). Two-pass: probe for the
	// suggested length, then build the plan to it.
	const plan = React.useMemo<RehearsalPlan | null>(() => {
		try {
			const metas = metasFromSource(set.join(SLIDE_SEP));
			if (!metas.length) return null;
			const probe = buildPlanFromMetas(metas, 1) as RehearsalPlan;
			return buildPlanFromMetas(metas, Math.max(1, probe.suggestMinutes)) as RehearsalPlan;
		} catch {
			return null;
		}
	}, [set]);
	const slidePlan = plan?.slides[clamped] ?? null;
	// Target = the plan's total; "behind" once you run past the cumulative budget
	// for where you are in the deck.
	const target = plan?.totalTarget ?? Math.max(60, count * 40);
	const cumTarget = plan ? plan.slides.slice(0, clamped + 1).reduce((s, sp) => s + sp.target, 0) : Math.round((target * (clamped + 1)) / count);
	const behind = elapsed > cumTarget + 5;
	// Slide-local elapsed drives the timed beat (its `at` is a 0–1 fraction of the
	// slide's target). Reset slideStart whenever the slide changes.
	const elapsedRef = React.useRef(0);
	elapsedRef.current = elapsed;
	const [slideStart, setSlideStart] = React.useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: reset on slide change; elapsed read via ref to avoid re-reset each tick.
	React.useEffect(() => setSlideStart(elapsedRef.current), [clamped]);
	const slideElapsed = Math.max(0, elapsed - slideStart);
	const frac = slidePlan?.target ? slideElapsed / slidePlan.target : 0;
	const activeBeat = slidePlan?.beats?.filter((b) => frac >= b.at).slice(-1)[0] ?? null;
	const coach = activeBeat?.text || slidePlan?.why || '';

	// The current present slide, rendered by Present's OWN in-flow DeckPreview (below) — Present
	// no longer borrows a hoisted shared host. `null` while a lens is withheld (fail-closed) →
	// the slot shows the "unavailable" card instead of any slide. `mermaid` is DECK-scoped
	// (`presentMermaid` below) for the same reason the editor's is: keyed on the SHOWN slide it
	// flips as the presenter moves between a text slide and a diagram slide, and the flag is
	// part of the frame signature — so that move rebuilt this frame's whole realm mid-talk
	// instead of patching it (2026-09-05-diagram-fence-flash.md §4D). Present's signature is
	// its own: it renders its own DeckPreview into its own host, so this does not have to
	// match the editor's and never did.
	// DECK CONTEXT (see DeckPreview's `slideIndex`): render the whole presented set and display
	// `clamped`. Presenting one sliced-out slide printed "1" as the page number on every slide —
	// the engine numbers a slide by its position among the sections it parses, so a one-slide
	// document is page 1 of 1. Numbering over the PRESENTED set (not the authored deck) is
	// deliberate: under a reader lens the audience's "3 of 12" is its position in what is shown.
	// Memoized: it joins the whole presented set, and Present re-renders every second while the
	// rehearsal clock runs — the deck itself changes far less often than that.
	// Its rules re-placed for the presented set (`presentedDeck`, above); null until the rewrite has loaded.
	const presentSample = React.useMemo(() => {
		if (unavailable || !placesReady) return null;
		return presentedDeck(frontMatter);
	}, [unavailable, placesReady, frontMatter, presentedDeck]);
	// Alignment fallback — the presented slide alone (see DeckPreview's `slideMarkdown`).
	// It takes the set's RE-PLACED front matter: the frame renders this slice and reads the deck's sheet off the sample, and
	// a slice under the rule as written would earn the place class of another slide than the sheet now names.
	// Read off the fence, not by cutting the body off the end: the rewrite also re-places a positional rule in an in-slide
	// `<style>`, so the sample's body is not always the set as written (the #4485 trio). The gap after the fence is the
	// deck's own, so the slice joins its slide exactly as the unplaced front matter did.
	const placedFrontMatter = React.useMemo(() => {
		const placed = presentSample ? frontMatterMatch(presentSample)?.[0] : undefined;
		const own = frontMatterMatch(frontMatter)?.[0];
		return placed && own ? placed + frontMatter.slice(own.length) : frontMatter;
	}, [presentSample, frontMatter]);
	const presentSlideAlone = React.useMemo(() => placedFrontMatter + cur, [placedFrontMatter, cur]);
	// The frame takes the DECK's shape. It was a fixed 16:9 box, so a portrait, square or story
	// deck's slide overflowed it: a 9:16 section 2,020px tall in a 640px frame, with everything
	// below the heading cut off. Contained the way the editor's preview is (StudioShell
	// `previewRatio`): as wide as the stage allows, and no taller than it.
	const deckFrame = React.useMemo(() => {
		const [w, h] = sizeRatio(sizeFromSource(frontMatter));
		return { aspectRatio: `${w} / ${h}`, width: `min(100cqw, calc(100cqh * ${w} / ${h}))` };
	}, [frontMatter]);
	// The presenter's "next" tile, in the same shape. A landscape tile spans the column; a portrait
	// one would too, and a 9:16 tile the column's width is 560px tall, leaving the speaker notes
	// under it about 85px. Held to 40% of the column's height instead, its width following.
	const nextTile = React.useMemo(() => {
		const [w, h] = sizeRatio(sizeFromSource(frontMatter));
		return w >= h ? { aspectRatio: `${w} / ${h}`, width: '100%' } : { aspectRatio: `${w} / ${h}`, height: '40%', width: 'auto' };
	}, [frontMatter]);
	const presentDrawn = unavailable ? false : hasDrawnFence(presentSample || '');
	// ── THE CONSOLE'S OWN INSTRUMENTS (2026-08-24-stage-console-split.md §4) ─────
	//
	// Next slide and speaker notes are what the retired second window carried, and they
	// are presenter-facing by definition — the notes ESPECIALLY, since the one thing that
	// must never reach the audience screen is the talk track. So they come back here, on
	// the surface only the presenter is looking at, rather than being rebuilt in a window.
	//
	// A ≥ lg affordance. It is not gated on a Stage being open: notes are just as useful
	// on a laptop with nothing plugged in, and the panel only has to earn the width it
	// takes. Below `lg` the console is the slide alone, exactly as it was.
	// On a split panes slide with a page still to show, "next" is that page of the same slide.
	const nextPage = page < pages - 1 ? page + 1 : 0;
	const nextIdx = nextPage ? clamped : clamped + 1 < count ? clamped + 1 : -1;
	const nextSlide = nextIdx >= 0 ? (set[nextIdx] ?? '') : '';
	const nextSlideAlone = React.useMemo(() => placedFrontMatter + nextSlide, [placedFrontMatter, nextSlide]);
	// Paragraphs, split on blank lines — the shape the popup's notes pane used, kept so a
	// deck's notes read the same way they always have.
	const notePara = React.useMemo(() => {
		const raw = unavailable ? '' : slideNote(cur, 'note');
		return raw ? raw.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean) : [];
	}, [cur, unavailable]);

	function pickLens(nextLens: PresentLens) {
		setLens(nextLens);
		setIdx(0);
	}
	function toggleRehearse() {
		reader.stop(); // read-aloud and rehearsal are mutually exclusive transports
		setPlayWait(null);
		if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
		leaveTimerRef.current = 0;
		leavePendingRef.current = false;
		setHolding(false);
		setAutoplay(false);
		setRehearse((v) => !v);
		setElapsed(0);
		setPlaying(false);
	}

	// The rehearsal clock — ticks only while playing in Rehearse mode.
	React.useEffect(() => {
		if (!open || !rehearse || !playing) return;
		const id = setInterval(() => setElapsed((e) => e + 1), 1000);
		return () => clearInterval(id);
	}, [open, rehearse, playing]);
	// Reset rehearsal state whenever Present closes — and take the Stage down with it.
	// Leaving a deck on the projector after the presenter has walked back into the editor
	// is the one failure mode of a second window that a room actually notices.
	React.useEffect(() => {
		if (!open) { playForRef.current = null; setPlayWait(null); setRehearse(false); setElapsed(0); setPlaying(false); setAutoplay(false); setNotesOpen(false); setFocusMode(false); stageRef.current?.close(); }
		// LEAVING PRESENT SILENCES IT. This component stays mounted across close and reopen (it renders nothing while
		// closed), so the reader — and the narration it is sounding — would play on over the editor. Stop it, and drop
		// any beat still waiting to start the next slide.
		if (!open) {
			readerRef.current.stop();
			if (beatTimerRef.current) window.clearTimeout(beatTimerRef.current);
			if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
			beatTimerRef.current = 0;
			leaveTimerRef.current = 0;
			leavePendingRef.current = false;
			autoAdvanceRef.current = false;
			manualArrivalRef.current = false;
			selfAdvanceRef.current = false;
			silentHoldRef.current = false;
			setHolding(false);
		}
		// A new Present session greets, and closes, afresh.
		if (!open) {
			greetedRef.current = false;
			closedRef.current = false;
			bookendCueRef.current = null;
			setBookend(null);
		}
	}, [open, setPlayWait]);
	// THE TALK CLOCK. It counts from the moment the deck starts being delivered, which is
	// what the retired second window's clock was for and is not the same instrument as the
	// rehearsal clock above (that one measures a practice run against a plan, and stops when
	// you stop).
	//
	// The TIME is a direct DOM write; only the reset button's ARMED state is React state —
	// the same split `paintZoomBadge` above makes, and for the same reason. A `useState`
	// ticking once a second would re-render this whole component every second for the whole
	// talk, on the same main thread as `decodeAudioData`; the readiness poll two hundred
	// lines up goes to real trouble to avoid exactly that, and a clock is not worth undoing it.
	const talkStartRef = React.useRef(0);
	const clockRef = React.useRef<HTMLSpanElement>(null);
	const [resetArmed, setResetArmed] = React.useState(false);
	const paintClock = React.useCallback(() => {
		const el = clockRef.current;
		if (!el) return;
		const t = fmt(Math.max(0, (Date.now() - talkStartRef.current) / 1000));
		if (el.textContent !== t) el.textContent = t;
	}, []);
	React.useEffect(() => {
		if (!open) return;
		// A fresh talk starts a fresh clock. Present stays mounted across close/reopen, so
		// without this the second run would inherit the first one's elapsed time.
		talkStartRef.current = Date.now();
		setResetArmed(false);
		paintClock();
		const id = window.setInterval(paintClock, 1000);
		return () => window.clearInterval(id);
	}, [open, paintClock]);
	// Reset is destructive, so it ARMS on the first press and only wipes on a confirming
	// second — the guard the popup's "Confirm reset" carried, kept because the risk it
	// covers (a stray click near the clock losing the elapsed time mid-talk) is unchanged.
	// It disarms itself after 2.5s so an armed button never sits waiting to be hit.
	React.useEffect(() => {
		if (!resetArmed) return;
		const id = window.setTimeout(() => setResetArmed(false), 2500);
		return () => window.clearTimeout(id);
	}, [resetArmed]);
	// THE TALK STARTS WHEN THE ROOM DOES. The clock is presenter-view furniture — it
	// appears with the Stage — so its zero point has to be the Stage too. Keyed on `open`
	// alone it counted from Present-open, and a presenter who spent five minutes picking a
	// lens before projecting saw "Talk time 5:00" the instant the room first saw a slide
	// (measured). Only the closed -> open transition re-zeros. A rewrite (lens, palette, mode)
	// briefly drops `stageHost` to null and restores it, and that must NOT reset a talk in
	// progress, so this keys on `stageOn`, which holds through a rewrite (keyed on `stageHost`
	// it DID reset: the null it saw made the restore look like a fresh Stage).
	const hadStageRef = React.useRef(false);
	React.useEffect(() => {
		const has = stageOn;
		if (has && !hadStageRef.current) {
			talkStartRef.current = Date.now();
			setResetArmed(false);
			paintClock();
		}
		hadStageRef.current = has;
	}, [stageOn, paintClock]);
	const resetTalkClock = React.useCallback(() => {
		if (resetArmed) {
			talkStartRef.current = Date.now();
			paintClock();
			setResetArmed(false);
			return;
		}
		setResetArmed(true);
	}, [resetArmed, paintClock]);
	const goNext = React.useCallback(() => {
		dismissHint();
		detach();
		if (walkPending) return void queuedNavRef.current.push('next');
		// A stepping slide walks its steps before anything else moves.
		// While the deck PLAYS, slides are shown at rest and narrated whole, so a press moves the slide, never a step.
		const nextStep = curWalk ? stepMove(curWalk.kind, curWalk.count, stepFrom(askedStep(), curWalk), 'next') : false;
		if (nextStep !== false && !autoplayRef.current) {
			askedRef.current = { idx: clamped, slide: cur, step: nextStep };
			return setStepAt(askedRef.current);
		}
		if (page < pages - 1) {
			// Each page of a split slide carries its own walk (lib/core/step-rescope.js), entered like a slide's.
			setWalk(null);
			setStepAt({ idx: clamped, slide: cur, step: { enter: 'next' } });
			return setPageAt({ idx: clamped, page: page + 1, slide: cur });
		}
		if (clamped >= count - 1) return;
		// FUNCTIONAL, as before steps existed: two presses that land before a re-render must compose (i + 2), not
		// both compute "clamped + 1" off a stale render and lose one (a Stage key burst does exactly this). The entry
		// step is set once the new slide is known, in the layout effect below, before it paints.
		enterRef.current = 'next';
		setIdx((i) => Math.min(i + 1, count - 1));
	}, [count, dismissHint, detach, page, pages, clamped, cur, setIdx, curWalk, askedStep, walkPending]);
	const goPrev = React.useCallback(() => {
		dismissHint();
		detach();
		if (walkPending) return void queuedNavRef.current.push('prev');
		const prevStep = curWalk ? stepMove(curWalk.kind, curWalk.count, stepFrom(askedStep(), curWalk), 'prev') : false;
		if (prevStep !== false && !autoplayRef.current) {
			askedRef.current = { idx: clamped, slide: cur, step: prevStep };
			return setStepAt(askedRef.current);
		}
		if (page > 0) {
			setWalk(null);
			setStepAt({ idx: clamped, slide: cur, step: { enter: 'prev' } });
			return setPageAt({ idx: clamped, page: page - 1, slide: cur });
		}
		const to = Math.max(clamped - 1, 0);
		if (to === clamped) return;
		// Arriving from the slide after it, a split slide opens on its LAST page, and a stepping slide on its last step —
		// unless the deck is playing, when it lands at rest like every slide narration reads (carryPlay).
		const carried = carryPlayRef.current();
		setIdxRaw(to);
		setPageAt({ idx: to, page: carried ? 0 : Math.max(1, paneCounts?.[to] ?? 1) - 1, slide: set[to] ?? '' });
		setStepAt({ idx: to, slide: set[to] ?? '', step: carried ? null : { enter: 'prev' } });
	}, [dismissHint, detach, page, clamped, cur, paneCounts, set, curWalk, askedStep, walkPending]);
	const goFirst = React.useCallback(() => { dismissHint(); setIdx(0); }, [dismissHint, setIdx]);
	const goLast = React.useCallback(() => { dismissHint(); setIdx(Math.max(count - 1, 0)); }, [count, dismissHint, setIdx]);
	// The kernel's action names → this overlay's movers, so the shared keymap drives
	// navigation instead of a hand-written key list that drifts from every other surface.
	const NAV = React.useMemo<Record<string, () => void>>(() => ({ next: goNext, prev: goPrev, first: goFirst, last: goLast }), [goNext, goPrev, goFirst, goLast]);
	// ── KEEP THE DECK ALIVE ──────────────────────────────────────────────────────
	//
	// A phone sleeps its screen after its auto-lock delay, and a locked phone suspends the page: narration stops
	// mid-sentence and continuous play dies on whatever slide it reached. So Present holds a SCREEN WAKE LOCK for as
	// long as it is open — a presenter driving by hand needs the screen as much as a deck playing itself — and takes it
	// again when the page comes back to the front (a hidden page loses it). `WakeKeeper` is the Live room's keeper,
	// which already handles the overlapping-request and late-arrival cases.
	// The lock's state is PUBLISHED on the dialog (`data-wake`), because nothing outside can see it: the iOS Simulator
	// suite (ios-safari-present-keepalive) reads it to prove real Mobile Safari granted the lock.
	const [wakeState, setWakeState] = React.useState<'held' | 'not held' | 'unsupported'>('not held');
	// WebKit grants the lock only inside a user gesture (found by the iOS Simulator suite: a scripted open was refused,
	// a real tap was not). So the request on open can fail, and so can the re-request when the page comes back to the
	// front, which has no gesture behind it. Any tap or key press inside Present while the lock is not held asks again,
	// from inside that gesture (at the finger LIFTING, which is when a touch grants activation), which Safari can grant.
	React.useEffect(() => {
		if (!open) return;
		const keeper = new WakeKeeper();
		keeper.onChange = setWakeState;
		setWakeState(keeper.state);
		keeper.keep(true);
		const retry = () => {
			if (keeper.state === 'not held') keeper.keep(true);
		};
		// The events that GRANT user activation: for a touch that is the finger lifting (pointerup, then click), not the
		// finger landing: a retry on pointerdown asked a moment too early and WebKit refused it (iOS Simulator suite,
		// 8ccad23: a clean 160 ms tap, lock not held). A key press grants it on keydown.
		const GESTURES = ['pointerup', 'click', 'keydown'] as const;
		for (const t of GESTURES) window.addEventListener(t, retry, true);
		return () => {
			for (const t of GESTURES) window.removeEventListener(t, retry, true);
			keeper.onChange = null;
			keeper.keep(false);
		};
	}, [open]);
	// The OS media controls — lock screen, Control Center, headset buttons — drive the same verbs as the transport, and
	// the audio session is marked as media playback (present/present-media.ts). Read through a ref so the binding is
	// made once per open, not once per render.
	// In Rehearse the transport drives the rehearsal clock, not narration, and so do the media keys.
	const mediaRef = React.useRef({ toggle: togglePresentation, next: goNext, prev: goPrev, delivering: false });
	mediaRef.current = rehearse
		? { toggle: () => setPlaying((v) => !v), next: goNext, prev: goPrev, delivering: playing }
		: { toggle: togglePresentation, next: goNext, prev: goPrev, delivering: reader.playing || holding || playWait !== null };
	const deckTitle = React.useMemo(() => /^title:\s*["']?(.+?)["']?\s*$/m.exec(frontMatter)?.[1] ?? '', [frontMatter]);
	React.useEffect(() => {
		if (!open) return;
		return bindPresentMedia(
			{
				play: () => { if (!mediaRef.current.delivering) mediaRef.current.toggle(); },
				pause: () => { if (mediaRef.current.delivering) mediaRef.current.toggle(); },
				next: () => mediaRef.current.next(),
				prev: () => mediaRef.current.prev(),
				stop: () => { if (mediaRef.current.delivering) mediaRef.current.toggle(); },
			},
			deckTitle,
		);
	}, [open, deckTitle]);
	React.useEffect(() => {
		if (open) setPresentPlaybackState(reader.playing || holding || playWait !== null);
	}, [open, reader.playing, holding, playWait]);
	// A frame that never reports its walk (a lost `load` on iOS, a failed render) must not leave the verbs dead: after
	// a short wait an unmeasured slide counts as one with no steps. The queue is DROPPED, not replayed: a press made
	// while a slow slide was still measuring was meant for its steps, and replaying it as "leave the slide" would skip
	// a build the presenter never saw. The next press moves on.
	React.useEffect(() => {
		if (!walkPending && !walkUnknown) return;
		const t = window.setTimeout(() => {
			queuedNavRef.current = [];
			setWalk({ idx: clamped, slide: cur, kind: '', count: 0, at: null });
		}, 800);
		return () => window.clearTimeout(t);
	}, [walkPending, walkUnknown, clamped, cur]);
	// Replay a move queued while the walk was being measured, one per measurement, so each lands on the walk it saw.
	React.useEffect(() => {
		if (walkPending || !queuedNavRef.current.length) return;
		const a = queuedNavRef.current.shift();
		if (a) NAV[a]();
	}, [walkPending, NAV]);
	// …and the Stage reads them through this, so a gesture on the projected window runs
	// the CURRENT movers rather than the ones that existed when the controller was built.
	stageNavRef.current = NAV;

	// ── Quiet Bloom reveal (S4) ────────────────────────────────────────────────
	// `wake()` reveals the bloom chrome and arms a fold-back timer; a pointer over the
	// dock (or focus within it) PINS it open so it can't fold while you're aiming a click.
	const pinnedRef = React.useRef(false);
	const hideTimer = React.useRef<number | null>(null);
	const gestureRef = React.useRef<{ t: number; shown: boolean; mouse: boolean } | null>(null);
	const revealedRef = React.useRef(revealed);
	revealedRef.current = revealed;
	const wake = React.useCallback(() => {
		setRevealed(true);
		if (hideTimer.current) window.clearTimeout(hideTimer.current);
		hideTimer.current = window.setTimeout(() => {
			if (!pinnedRef.current) setRevealed(false);
		}, 2800);
	}, []);
	React.useEffect(() => {
		if (open) {
			pinnedRef.current = false; // a pin can't survive a close (pointerLeave/blur never fires on unmount)
			wake();
		}
		return () => {
			if (hideTimer.current) window.clearTimeout(hideTimer.current);
		};
	}, [open, wake]);
	// IMMERSIVE ON A MOUSE: any movement, anywhere on the screen, brings the chrome back. The backdrop's own
	// `onPointerMove` sees moves over the slide (the row and card are pointer-events-none), but not over the floating
	// chrome, the chart-detail layer or the notes, so the window listens instead. Touch keeps its tap rule
	// (`tapClick`), so only a mouse or a pen move counts. Entering immersive also shows the chrome once, so the reader
	// sees where the controls went before they fade.
	React.useEffect(() => {
		if (!open || !immersive) return;
		wake();
		const onMove = (e: PointerEvent) => {
			if (e.pointerType !== 'touch') wake();
		};
		window.addEventListener('pointermove', onMove, { passive: true });
		return () => window.removeEventListener('pointermove', onMove);
	}, [open, immersive, wake]);


	// Swipe (touch) + wheel (mouse or trackpad) navigation, alongside the keyboard. Both
	// reuse the shared kernel's geometry — swipe's threshold/ratio and the wheel gate's
	// dominant-axis + cooldown — so Present, the Studio shell and the export player all
	// turn a deck on the same numbers (#1294).
	// Every input verb on the backdrop — swipe, wheel, pinch, middle-drag — is bound
	// by ONE native-listener controller (`attachPreviewZoom`), not by React props.
	// Two reasons, both silent failures otherwise: React's synthetic touch/wheel
	// listeners are PASSIVE, so `preventDefault()` in them cannot stop the browser
	// zooming the whole page under the slide; and the swipe rule and the zoom rule
	// have to agree about what the current gesture IS — a pinch used to clear the
	// 45px swipe threshold here exactly as it did in the shell, so pinching to read a
	// dense slide mid-talk turned it instead.
	// Contract: engineering/decisions/2026-08-10-preview-pinch-zoom.md.
	const backdropRef = React.useRef<HTMLDivElement>(null);
	const cardShown = !unavailable;
	const zoomRef = React.useRef<PreviewZoomHandle | null>(null);
	// The badge's EXISTENCE is state; its NUMBER is a direct DOM write. A pinch
	// samples at pointer rate, so a numeric `useState` re-rendered this whole
	// component per sample — measured on the shell's identical badge as two ~55ms
	// long tasks per pinch under CPU throttle. A boolean bails out after the first.
	const [zoomed, setZoomed] = React.useState(false);
	const zoomScaleRef = React.useRef(1);
	const zoomBadgeRef = React.useRef<HTMLButtonElement>(null);
	const paintZoomBadge = React.useCallback((scale: number) => {
		zoomScaleRef.current = scale;
		setZoomed(scale > 1);
		const el = zoomBadgeRef.current;
		if (!el) return;
		const pct = `${Math.round(scale * 100)}%`;
		if (el.dataset.pct === pct) return;
		el.dataset.pct = pct;
		// textContent would wipe the icon child — replace only the trailing text node.
		el.lastChild && (el.lastChild.textContent = pct);
		el.setAttribute('aria-label', `Reset zoom to fit — currently ${pct}`);
	}, []);
	// Latest-ref idiom: the controller attaches ONCE per open (re-attaching mid-
	// gesture would drop it), so it must not close over a `goNext`/`overviewOpen`
	// that changes every slide.
	const navRef = React.useRef({ goNext, goPrev, wake, overviewOpen });
	navRef.current = { goNext, goPrev, wake, overviewOpen };
	// For the link taps (link-press.ts, attached with the gesture layer below): the lens pairs map a slide link's number
	// to this view's slide, and `clamped` is the slide the console is on.
	const linkNavRef = React.useRef({ projection, setIdx, clamped });
	linkNavRef.current = { projection, setIdx, clamped };
	const linkPressRef = React.useRef<ReturnType<typeof attachLinkPress> | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the slide is the trigger; a bubble for the last slide's link closes
	React.useEffect(() => {
		linkPressRef.current?.hide();
	}, [clamped]);
	React.useEffect(() => {
		const surface = backdropRef.current;
		if (!open || !surface) return;
		const handle = attachPreviewZoom(surface, {
			viewport: () => cardRef.current,
			target: () => cardRef.current?.querySelector<HTMLElement>('[aria-label="Presented slide"]') ?? null,
			onNav: (action) => { if (action === 'next') navRef.current.goNext(); else if (action === 'prev') navRef.current.goPrev(); },
			onZoom: (scale) => {
				paintZoomBadge(scale);
				linkPressRef.current?.hide();
				// A touch pinch in immersive brings the controls back, so its zoom badge shows (the touch itself did not, below).
				// Only a touch: a wheel or trackpad zoom keeps the wheel's rule and leaves them away.
				if (immersiveRef.current && scale !== 1 && window.event?.type.startsWith('touch')) navRef.current.wake();
			},
			// A wheel flick in immersive turns the deck without bringing the chrome back, like a key (above); so does a
			// touch while the chrome is away, which leaves it to the tap rule (below). The kind is read off
			// `window.event` here rather than passed by the controller: preview-zoom ships in the Studio's eager bundle,
			// which is over its size budget, and this file is not.
			onInput: () => {
				if (immersiveRef.current && window.event?.type === 'wheel') return;
				// A TOUCH on immersive Present with the controls away leaves them away until the tap rule (`tapClick`) decides:
				// a tap on the slide shows them, a tap that opens a link does not. Woken here, at the touch's start, they took
				// input before iOS sent the tap's click (about 20 ms after the lift), so a tap on a heading link under the top
				// bar pressed Slides (iOS Simulator, #4533, harness run 51732416865). A swipe turns the deck without them, like
				// a key or a wheel.
				if (immersiveRef.current && !revealedRef.current && window.event?.type === 'touchstart') return;
				navRef.current.wake();
			},
			// The overview owns navigation by tap while it is open, and zooming the
			// slide behind it would be invisible anyway.
			inert: () => navRef.current.overviewOpen,
			// The gesture layer sits UNDER the slide card, and a chart's detail hit-surface rides the card
			// (`pointer-events:auto`), so a finger, a wheel or a middle button over a chart never reached the
			// layer: a pinch half on a chart turned the slide, and one wholly on it did nothing. The card is
			// the slide, so it takes every verb too.
			alsoOwns: cardShown ? cardRef.current : null,
		});
		zoomRef.current = handle;
		// A PRESS-AND-HOLD ON A LINK shows its address (link-hold-host.js): the card is pointer-events-none, so the layer
		// that owns the gestures catches the hold, and so does the card while it owns them too (a chart slide).
		const presentedFrame = () => cardRef.current?.querySelector<HTMLIFrameElement>('[aria-label="Presented slide"] iframe.live');
		const linkHoldOff = attachLinkHold(surface, presentedFrame);
		const cardHoldOff = cardShown && cardRef.current ? attachLinkHold(cardRef.current, presentedFrame) : null;
		// A TAP OR CLICK ON A LINK OPENS IT, as in every slideshow (owner, 2026-12-20, "yes to links in Present";
		// 2026-12-23, "Edit shows, present opens"): the layer hit-tests the tap into the frame (link-press.ts) and opens
		// it by #4352's rule. A slide link moves to that slide when this view presents it. The card too, while it owns
		// the gestures (a chart slide). engineering/decisions/2026-12-23-link-gesture-model.md.
		const pressOpts = {
			frame: presentedFrame,
			mode: 'open' as const,
			slideArea: () => cardRef.current,
			hover: true,
			// The slide the console is on: a tap while the frame still shows the last one hits nothing.
			expect: () => linkNavRef.current.clamped,
			inert: () => navRef.current.overviewOpen,
			onSlide: (id: string) => {
				if (!/^\d+$/.test(id)) return;
				const nav = linkNavRef.current;
				const k = nav.projection.status === 'ok' ? nav.projection.pairs.findIndex((p) => p.index === Number(id) - 1) : -1;
				if (k >= 0) nav.setIdx(k);
			},
		};
		const linkPress = attachLinkPress(surface, pressOpts);
		const cardPress = cardShown && cardRef.current ? attachLinkPress(cardRef.current, pressOpts) : null;
		linkPressRef.current = linkPress;
		return () => {
			zoomRef.current = null;
			handle.dispose();
			linkHoldOff();
			cardHoldOff?.();
			linkPressRef.current = null;
			linkPress.dispose();
			cardPress?.dispose();
		};
		// `paintZoomBadge` is `useCallback([])` — stable, so this still attaches once
		// per open rather than re-binding (and dropping) an in-flight gesture.
	// `cardShown`: the card renders only while the lens is available, so a lens flip re-attaches to the new card.
	}, [open, paintZoomBadge, cardShown]);
	// Zoom belongs to the slide being read, not to the deck — and never survives the
	// talk: leaving Present at 3× would hand the next session a cropped first slide.
	// biome-ignore lint/correctness/useExhaustiveDependencies: these ARE the triggers; the handle is a ref.
	React.useEffect(() => {
		zoomRef.current?.reset();
	}, [clamped, open]);

	// ── Whole-screen delivery ────────────────────────────────────────────────────
	//
	// Present already covers the VIEWPORT; fullscreen is what removes the browser
	// around it — the tab strip, the URL bar, the OS dock. That is the difference
	// between a deck on a laptop and a deck in a room, and it is the one thing the
	// overlay could not do for itself.
	//
	// `canFull` is settled in an effect, never in initial state: the Studio is a
	// hydrated island, so seeding from `document` at render time would make the
	// server's `false` disagree with the client and warn. `full` is driven ONLY by
	// the document's own event (see `watchFullscreen`) — a reader can leave
	// fullscreen with Escape, F11, the traffic lights, or iPad Safari's own exit
	// chip, none of which pass through our button, so a boolean we set ourselves
	// would go stale on the first one of those.
	const leavingFullRef = React.useRef(false);
	React.useEffect(() => {
		setCanFull(fullscreenSupported());
		return watchFullscreen((on) => {
			setFull(on);
			// Chromium and Firefox keep the Escape that leaves full screen to themselves, so a Play still waiting to start
			// would go off after it. Leaving by our own button is not an Escape.
			if (!on && !leavingFullRef.current) dropPlayWait();
			leavingFullRef.current = false;
		});
	}, [dropPlayWait]);
	// A REFUSAL IS REPORTED, never silent. The browser can decline — a permissions
	// policy, an enterprise setting, an OS that says no — and to the reader every one
	// of those is a button that did nothing, which is the exact dead affordance the
	// hidden-not-disabled rule above exists to prevent. Saying so also turns "it's a
	// no-op in my browser" into a bug report with a cause in it, since Firefox's
	// rejection message names the reason.
	const toggleFull = React.useCallback(() => {
		// Only a refused ENTRY falls back to immersive; a failed exit must not switch it on.
		const entering = !isFullscreen();
		leavingFullRef.current = !entering;
		void toggleFullscreen().then(({ ok, reason, fatal }) => {
			if (ok || !entering) return;
			// A FATAL refusal retires the control. `fullscreenEnabled` can say yes for a
			// browser that will never deliver — Firefox/Chrome/Edge on iPad are WKWebViews,
			// where Apple gates this behind a flag that is OFF by default for third-party
			// apps — and a button that stays put after answering "no" is the dead affordance
			// this feature is otherwise careful to avoid. It comes back on the next reload,
			// which is the right cadence for a browser-level setting.
			if (fatal) setCanFull(false);
			// Either way the reader still gets the next best thing: Present hides its own chrome (immersive). iPhone
			// Safari is the real case — it reports the API and then throws from inside it.
			setFocusMode(true);
			notify(fatal ? 'This browser can’t go full screen, so the controls hid.' : reason ? `Full screen unavailable (${reason}), so the controls hid.` : 'Your browser refused full screen, so the controls hid.', { description: 'Tap the slide to bring them back.' });
		});
	}, []);
	// The Fullscreen control is offered EVERYWHERE now: real fullscreen where the browser grants it, immersive where it
	// cannot. So it is never a dead button, which is what the old hidden-where-absent rule was protecting against.
	const toggleWhole = React.useCallback(() => {
		if (focusModeRef.current) setFocusMode(false);
		else if (canFull) toggleFull();
		else setFocusMode(true);
	}, [canFull, toggleFull]);
	const wholeOn = full || focusMode;
	// Closing Present gives the window back at the size the reader had it. Without
	// this, exiting the deck leaves the EDITOR full-screen — a state nothing in the
	// Studio chrome explains, since the button that produced it just went away.
	React.useEffect(() => {
		if (open) return;
		void exitFullscreen();
	}, [open]);
	// The same guarantee for the path that never sets `open` to false: an unmount
	// while presenting — the crash boundary above, or the Studio island itself going
	// down. That is precisely when a stranded fullscreen is least explicable, because
	// the surface that owns the exit is the thing that just disappeared.
	//
	// The STAGE goes with it, and it is the more expensive of the two: a fullscreen
	// browser window strands the presenter, a live Stage strands a deck on the wall of
	// a room, with the only control that could close it gone. The controller is a ref
	// created once, so this reads the live one.
	React.useEffect(() => () => {
		void exitFullscreen();
		stageRef.current?.close();
	}, []);
	// …and the path React never runs: closing the tab, or quitting the browser. Unmount
	// cleanup does not fire there, so the Stage would outlive the Studio and sit frozen on
	// a projector with nothing left able to take it down.
	React.useEffect(() => {
		const drop = () => stageRef.current?.close();
		window.addEventListener('pagehide', drop);
		return () => window.removeEventListener('pagehide', drop);
	}, []);


	// A LAYOUT effect, not a passive one: the keyboard has to arrive in the same commit as the dialog. A passive effect
	// runs after paint, and React may defer it to a later task (a render that was not the click's own, a busy main
	// thread), so for that gap Present was on screen and Escape did nothing: lenses-landing.spec.ts lost 2 of 20 closes
	// with the unit suite running beside it. On a FIRST open the shell's loading handler covers the gap; on every later
	// open Present is already mounted and nothing did.
	//
	// ONE LISTENER PER OPEN, and it reads the handler through a ref. This effect used to subscribe `onKey` itself, so a
	// change to any of its deps (`NAV` follows the slide) took the listener off the window and put a new one on. Between
	// events that is harmless; inside one it loses the key. The shell's own window keydown listener, registered before
	// this one, sets state, and React flushes that render in the microtask that runs as soon as the listener returns.
	// When the render changes a dep here, the swap happens while the window is still working through its listeners for
	// the same event: the old one is skipped as removed and the new one was not on the list when dispatch reached the
	// window, so neither runs (measured in Chromium). An Escape was lost that way and Present stayed open over the
	// Studio: 5 of 130 runs under load in studio-warm-offline.spec.ts, the dialog still mounted 8 s after the press, and its
	// toolbar row took the next click. Now the subscription changes only with `open`, and a render mid-dispatch just
	// points the ref at the newest handler before the event reaches it.
	const keyRef = React.useRef<(e: KeyboardEvent) => void>(() => {});
	React.useLayoutEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			// Opened by the room and not clicked into yet: only Escape (leave) does anything.
			if (inertRef.current && e.key !== 'Escape') {
				// Swallowed, not passed on: a space or an arrow must not scroll or reach anything underneath.
				e.preventDefault();
				return;
			}
			// A key that only turns the deck leaves immersive chrome away, so a clicker or an arrow advances a
			// full-screen slide without flashing the controls over it for the room. Any other key (Tab, Escape, a
			// letter) still brings them back.
			if (!(immersiveRef.current && keyAction(e.key, PRESENT_KEYMAP))) wake();
			// In the overview, Escape just closes the sorter (not all of Present), and
			// the deck keys are inert (the grid owns navigation by click).
			if (overviewOpen) {
				if (e.key === 'Escape' || e.key === 'g' || e.key === 'G') {
					e.preventDefault();
					setOverviewOpen(false);
				}
				return;
			}
			// Chart-detail reveal FIRST: number keys (1–9 → mark, 0 clears) and an Escape that only
			// dismisses an OPEN popover get consumed here (handleKey returns true); an Escape with no
			// open popover returns false and falls through to close Present.
			if (chartDetailRef.current?.handleKey(e)) {
				e.preventDefault();
				return;
			}
			// A Play still waiting to start is the newest thing asked for, so Escape takes that back first.
			if (e.key === 'Escape' && playWaitRef.current) {
				e.preventDefault();
				dropPlayWait();
				return;
			}
			// ONE Escape, ONE effect: the first leaves the whole screen, the second exits
			// Present — the two-step every video player has trained people to expect.
			//
			// Without this, Escape did both at once for a Safari user: Chromium and Firefox
			// swallow the keydown that leaves fullscreen, but Safari delivers it, so one
			// press dropped out of fullscreen AND shut the deck down, dumping a presenter
			// into the editor mid-sentence.
			//
			// We exit fullscreen OURSELVES rather than just declining to close. Deferring to
			// the browser looks equivalent and is not: it makes the outcome depend on whether
			// this browser maps Escape to exit at all, and a browser that neither swallows the
			// key nor acts on it (measured: headless Chromium under Playwright) would trap the
			// reader in a fullscreen deck that no longer answers Escape. Calling exit is
			// idempotent where the browser already acted, and load-bearing where it did not.
			if (e.key === 'Escape') {
				if (isFullscreen()) { e.preventDefault(); void exitFullscreen(); return; }
				if (focusModeRef.current) { e.preventDefault(); setFocusMode(false); return; }
				onClose();
				return;
			}
			// `f` — the key every player binds for this, and the one the shared kernel's
			// docblock already reserved for each consumer to own (fullscreen `f`, notes `n`,
			// stage `s`, overview `g`). Like the button, it turns on immersive where the browser
			// cannot go full screen, so it always does something visible.
			if (e.key === 'f' || e.key === 'F') {
				e.preventDefault();
				toggleWhole();
				return;
			}
			if (e.key === 'g' || e.key === 'G') {
				e.preventDefault();
				setOverviewOpen(true);
				return;
			}
			// `n` — notes, the third of the four per-consumer keys the shared kernel reserves.
			// Only meaningful on a narrow console: at `lg` and up the notes are already on
			// screen in the side column, so there is nothing to toggle and the key stays out
			// of the way rather than collapsing something the presenter did not ask to lose.
			if ((e.key === 'n' || e.key === 'N') && notesPill) {
				e.preventDefault();
				setNotesOpen((v) => !v);
				return;
			}
			// `s` — the key the shared kernel's docblock already reserved for the second
			// window, now that there is one worth opening. A keydown IS a user gesture, so
			// `window.open` here is as popup-blocker-safe as the button; the same notify
			// covers a browser that refuses.
			if (e.key === 's' || e.key === 'S') {
				e.preventDefault();
				openStage();
				return;
			}
			// Everything that MOVES the deck comes from the shared keymap: arrows, Space,
			// and the PageUp/PageDown a presentation clicker actually emits, plus Home/End.
			// Escape and `g` stay local — they are this overlay's own verbs, not the deck's.
			// Pass the map EXPLICITLY. The one-argument form leans on `keyAction`'s
			// `map = PRESENT_KEYMAP` default, which is a module-scope read — fine here (this
			// module is bundled, not inlined), but it is the form someone would copy into a
			// document built as a STRING, where `.toString()` inlining drops the closure and the
			// default resolves to a minified name that does not exist there. The export player
			// is the live instance of that; the Stage is the other, and it inlines this same
			// kernel by `.toString()` — which is exactly why the explicit map matters here.
			// `test/unit/export/inlinable-kernels.test.js` pins both halves of that contract.
			const act = keyAction(e.key, PRESENT_KEYMAP);
			if (act && NAV[act]) {
				e.preventDefault();
				NAV[act]();
			}
		};
		keyRef.current = onKey;
	}, [open, onClose, NAV, overviewOpen, wake, toggleWhole, notesPill, openStage, dropPlayWait]);
	React.useLayoutEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => keyRef.current(e);
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [open]);
	// Close the sorter whenever Present closes, so re-opening starts on the slide.
	React.useEffect(() => {
		if (!open) setOverviewOpen(false);
	}, [open]);

	React.useLayoutEffect(() => {
		const measure = () => {
			const dock = dockRef.current;
			const card = cardRef.current;
			if (!open || !immersive || !revealed || !dock || !card) return setCcLift(0);
			setCcLift(Math.max(0, Math.round(card.getBoundingClientRect().bottom - dock.getBoundingClientRect().top + 4)));
		};
		measure();
		window.addEventListener('resize', measure);
		return () => window.removeEventListener('resize', measure);
	}, [open, immersive, revealed]);
	if (!open) return null;
	// The caption band owns its space while captions are on (`data-reserved`, stage-chrome.js `.fey-cc-band`), playing
	// or paused, so Play and Pause never resize the slide: `showCaption` only fades the crawl in and out. Turning CC on or
	// off adds or removes the band in one step, one resize. It used to reserve space only while crawling, so every Play
	// shrank the slide and every Pause grew it back, rescaling the slide frame each time. On an iPhone, with Guide on,
	// that rescale of a 4K deck reloaded the tab (2026-11-20).
	// The crawl stays shown through the between-slide beat (`holding`), not just while the voice is sounding: during
	// the hold it shows the new slide's opening line unhighlighted, so the audience reads it, then the voice starts.
	// DELIVERING = "the deck is mid-presentation", which is NOT the same as "a reader is
	// sounding". Between two slides the previous reader has ended and the next has not started,
	// yet the deck is plainly still presenting — so the transport must read Pause and the
	// caption band must stay reserved. Keying either on `reader.playing` alone made the primary
	// control flip to Play for 0.8–4s at every single slide transition.
	// A held Play counts too: that is how the press shows at once.
	const delivering = reader.playing || holding || playWait !== null;
	// Immersive chrome that has faded: invisible AND untouchable, so a tap anywhere reaches the slide and brings it back.
	// The immersive slide row keeps the Studio's landscape preview framing (`py-3`, the cinema morph's holder) so the
	// slide does not butt against Safari's toolbar, and the bottom clears the home indicator as well.
	const chromeHidden = immersive && !revealed;
	// The tap rule, shared by the backdrop and the slide row (a chart's detail layer takes pointer events over its box,
	// so a tap there reaches the row, never the backdrop). A TAP is a `click`: the browser sends one only for a tap, never
	// for a swipe or a pinch, and on every engine — Playwright's WebKit sends a tap as a click with no pointer events at
	// all, which is how the pointer-up rule this replaced was found wanting.
	// Whether the chrome was SHOWN is read at the gesture's start where the browser reports one (pointer- or touch-down):
	// the gesture controller's `onInput` reveals the chrome on touchstart, so read at the click it would always look shown
	// and every tap would hide it straight away. With no start reported, the state at the click decides.
	// TIME IS OURS, NOT THE EVENT'S: WebKit can stamp touch and mouse events on different clocks (wall clock vs time since
	// load), and comparing `event.timeStamp`s across them put every tap outside the window, so the rule fell back to "shown
	// now" (true: touchstart had just revealed it) and the tap hid the chrome it had just shown (owner, iPhone, 2026-11-20).
	// The FIRST start of ONE touch is kept (a tap sends pointerdown AND touchstart, a few ms apart), and the state is read
	// from a ref. Only that pair is merged: a swipe or a pinch sends no click, so its start would otherwise stand for a
	// whole TAP_WINDOW_MS and a real tap right after it would read the swipe's state (#3333's maker-checker, F4).
	// A MOUSE CLICK IS NOT A TAP. With a mouse the chrome is summoned by moving it (`onPointerMove={wake}`), the way a
	// video player works in fullscreen, so a click that also toggled it would hide the controls the move had just shown.
	// Only a pointer-down that says `mouse` opts out; a touch, a pen, or a tap that sends no pointer events at all (WebKit)
	// keeps the tap rule.
	const gestureStart = (e: React.PointerEvent | React.TouchEvent) => {
		const now = performance.now();
		if (gestureRef.current && now - gestureRef.current.t < SAME_TOUCH_MS) return;
		gestureRef.current = { t: now, shown: revealedRef.current, mouse: 'pointerType' in e && e.pointerType === 'mouse' };
	};
	const tapClick = (e: React.MouseEvent) => {
		const g = gestureRef.current;
		gestureRef.current = null;
		// A tap that opened a link on the slide (link-press.ts) is the link's, not a show-or-hide of the controls.
		if (e.nativeEvent.defaultPrevented) return;
		if (!immersive) return;
		if (g?.mouse && performance.now() - g.t < TAP_WINDOW_MS) return;
		if ((e.target as Element).closest?.('button, a, input, [role="menu"], [role="dialog"] [role="dialog"]')) return;
		const shown = g && performance.now() - g.t < TAP_WINDOW_MS ? g.shown : revealedRef.current;
		if (shown) {
			if (hideTimer.current) window.clearTimeout(hideTimer.current);
			setRevealed(false);
		} else wake();
	};
	const fadeCls = immersive ? cn('transition-opacity duration-300 motion-reduce:transition-none', chromeHidden ? 'pointer-events-none opacity-0' : 'opacity-100') : '';
	const showCaption = !rehearse && captionsOn && delivering && reader.track.cues.length > 0;
	// Faint-persistent flanking arrows: never fully gone (mouse-presenter "back" safety),
	// dim when the slide edge is reached, full on reveal.
	// Is a transient overlay pill occupying the band below the slide? Keyed on the
	// rehearsal SESSION rather than the current beat — see the row's note below.
	//
	// `plan`, not `coach`: the coach pill only renders when there is a rehearsal plan,
	// so rehearsing WITHOUT one used to reserve 56px for a pill that never appears.
	// `plan` is session-stable while `coach` changes per beat and per slide, so this
	// closes the empty-band case without reintroducing a band that flickers as you
	// cross beats — which is the whole reason this is keyed on the session.
	const coachPillUp = rehearse && playing && !!plan;
	// The band the row reserves BELOW the slide, sized to the pill that will occupy it.
	// It has to be per-pill, because the two are not the same height: the first-run cue
	// is one short line, while a coach beat is real prose that wraps. A single `pb-14`
	// for both was measured drawing the coach pill 9–28px ON TOP of the slide (57px and
	// 76px pills against a 48px clearance) — the one thing this layout promises never
	// happens. The coach pill is clamped to two lines to make its ceiling knowable;
	// `--present-band` and that clamp are set together, so neither can drift alone.
	const bandCls = coachPillUp ? 'pb-[4.75rem]' : hintBand ? 'pb-14' : 'pb-4 sm:pb-5';
	// ── THE SPEAKER NOTES, BUILT ONCE, PLACED TWICE ─────────────────────────────
	//
	// A note is the presenter's and reaches no other surface (narration-resolve.ts), so the
	// console owes it at EVERY width Present runs at — the window this replaced was a
	// separate popup and therefore had notes on a small laptop too. What is genuinely a
	// wide-console luxury is the NEXT-SLIDE preview, because that is a second live engine
	// frame; the notes are text. So the two are gated apart: the side column at `lg`, and
	// below it a panel the presenter opens with the Notes pill or `n`.
	const notesBody = (sizing: string) => (
		<div className={cn('overflow-auto rounded-xl border border-border bg-card px-3.5 py-3 text-[13px] leading-relaxed text-foreground [overflow-wrap:anywhere]', sizing)}>
			{notePara.length ? (
				notePara.map((para) => (
					<p key={para} className="mb-2 last:mb-0">{para}</p>
				))
			) : (
				<p className="italic text-muted-foreground">No speaker notes on this slide.</p>
			)}
		</div>
	);

	// ── THE AUDIENCE CHROME, BUILT ONCE ─────────────────────────────────────────
	//
	// Captions, the guide pointer and the rail follow the deck (§3): they are aimed at
	// the ROOM, not at the presenter. So these two elements render into the Stage window
	// when one is open, and into this console's own dock when there is none — never both,
	// which is the duplication the split exists to end. One implementation either way;
	// what changes is the host, and the scoped stylesheet below is injected into both
	// documents so they look identical.
	//
	// `announce=muted`: when Voice speaks the line the TTS is the audio, so the screen
	// reader announcement is suppressed. While captions are on the band holds its full height, and is
	// transparent when there is nothing to show, so a caption fading in never moves the slide.
	const captionBand = (
		<div className="fey-cc-band" data-reserved={captionsOn && !rehearse ? '1' : '0'} data-shown={showCaption ? '1' : '0'}>
			{showCaption && <PresentCaption track={reader.track} active={reader.active} announce={muted && !playWait} carry={!immersive || !!stageHost} className={delivery.caption === 'still' ? 'fey-cc--still' : undefined} />}
		</div>
	);
	const railBar = <PresentRail sections={sections} current={clamped} frac={rehearse ? 0 : reader.progress} prefetchFront={rehearse ? 0 : prefetchFront} ready={rehearse ? undefined : readyFractions} onJump={setIdx} />;
	const arrowCls = (disabled: boolean) => cn('hidden shrink-0 rounded-full border border-border bg-card/85 p-2.5 text-foreground shadow-[0_4px_16px_rgba(10,22,40,.12)] backdrop-blur transition-opacity duration-300 hover:text-[var(--accent)] motion-reduce:transition-none sm:block', disabled ? 'pointer-events-none opacity-20' : cn('pointer-events-auto', revealed ? 'opacity-100' : 'opacity-40'));
	// Two stacked fixed layers under the studio root: the opaque backdrop (z-100, which
	// carries the gesture/wake handlers) and this chrome dialog (z-102, which holds Present's
	// OWN in-flow slide card + the controls). The dialog is `pointer-events-none` and the
	// slide card is `pointer-events-none`, so a tap on the slide falls straight through both
	// to the z-100 backdrop's swipe/wake handlers; each control re-enables pointer events.
	return (
		<>
			{/* The audience chrome's sheet, in THIS document. The Stage bakes the identical
			    string into its own (buildStageDoc), which is what lets one PresentCaption and
			    one PresentRail render correctly in either.

			    A TEXT CHILD, not `dangerouslySetInnerHTML`. Both render the same stylesheet
			    today — the content is a module constant — but they differ in what a FUTURE
			    edit can do: `innerHTML` parses, so a `</style>` reaching it would end the
			    element and turn the rest into markup, which is the exact channel HARD RULE
			    #22's stylesheet arm exists for. A text child sets `textContent`, where that
			    sequence is inert. Worth noting because no arm of #22 can see this sink: it
			    assembles no whole document (`checkDocumentStyleSinks` keys on a doctype
			    opener) and is no preview builder (`checkPreviewHtmlSinks` keys on the split
			    runtime-`<script>` idiom), so the safety here is structural or it is nothing.

			    And the wording above is deliberate: an earlier draft SPELLED the doctype
			    opener out, which is the literal string `DOC_ASSEMBLER_MARKER` matches — so
			    a comment explaining why the gate stays quiet was itself enough to make it
			    fire. These gates are text matchers over the source; prose is source. */}
			<style>{STAGE_CHROME_CSS}</style>
			<style>{SMOKE_CSS}</style>
			{/* THE PORTALS. Same-origin, so the room's caption crawl and progress rail are the
			    console's own React subtree rendered into two empty hosts in the Stage document.
			    They are torn down with the window: `stageHost` goes null on `{stage:'closed'}`,
			    and the same render then puts both back in the dock. */}
			{stageHost?.cc ? createPortal(captionBand, stageHost.cc) : null}
			{stageHost?.rail && railOn ? createPortal(railBar, stageHost.rail) : null}
			{/* The gesture layer. Swipe / wheel / pinch / middle-drag are all bound to
			    this node natively by `attachPreviewZoom` (see the effect above) rather
			    than as React props — a passive synthetic listener cannot preventDefault
			    the browser's page zoom, which is the whole point of owning the pinch. */}
			<div
				ref={backdropRef}
				aria-hidden="true"
				className="lx-ui fixed inset-0 z-[100] bg-background"
				// The real pointer hides ONLY here and on the slide card — never on the dock, so
				// Pause is always findable. It returns on the first `pointermove` (the listener
				// above), before anything else happens.
				// …and in immersive it hides WITH the chrome, so an idle fullscreen slide carries no arrow over it.
				style={consolePointerHidden || chromeHidden ? { cursor: 'none' } : undefined}
				onPointerMove={wake}
				// IMMERSIVE: a TAP on the slide shows the chrome, and a tap while it shows hides it again (`tapClick`).
				onPointerDown={gestureStart}
				onTouchStart={gestureStart}
				onClick={tapClick}
			/>
			{/* THE ROTATION COVER. The stage is held back while the screen turns by fading THIS display-sized cover over it,
			    never by animating the opacity of a layer that holds the slide frame: on WebKit an opacity animation on the
			    frame's ancestor can promote a compositing layer at the frame's own (up to 4K) box size, the memory the 4K
			    Present crash fix (#3304) removed. Opaque in the app's background, so the relayout is never seen. */}
			<div aria-hidden="true" data-present-cover="" className={cn('pointer-events-none fixed inset-0 z-[103] bg-background', settling ? 'opacity-100' : 'opacity-0 transition-opacity duration-200 motion-reduce:transition-none')} />
			<div
				ref={dialogRef}
				role="dialog"
				aria-modal="true"
				// The smoked-glass material's hook (present/smoke.js): every floating control wears it while immersive.
				data-immersive={immersive ? '' : undefined}
				aria-label="Present"
				// The between-slide BEAT, as observable state. Present's transport deliberately
				// reads `Pause` throughout a hold (making Pause unreachable for the length of every
				// beat was a defect #1352 fixed), and the rail's fill still carries the previous
				// slide's progress until the reader rebuilds — so there is no other honest signal
				// for "the deck has arrived but is not speaking yet", and a test that guesses at one
				// measures the wrong window. This is the same trick the Vetrina tour uses for its
				// own oracles (`data-vt-phase`): publish the state rather than infer it.
				data-beat={holding ? 'hold' : undefined}
				data-play-wait={playWait ?? undefined}
				data-settling={settling ? '' : undefined}
				data-wake={wakeState}
				// WHICH TEXT the captions read, as observable state: `projected` once the DOM projection for
				// this set has landed AND the reader has adopted its resolution for this slide (it alone carries
				// the emphasis spans and the scene refs), `landed` while it has landed and this slide keeps the quick
				// reading it began on, `flatten` until then. The projection renders the deck
				// asynchronously and the adoption is a later effect (the debug overlay's "landed, not adopted"),
				// so a test that presses Play first can time the flatten's cues and see no emphasis hold at all
				// (present-emphasis.spec.ts, 1 in 10 under 4 workers). Publish it rather than guess, as `data-beat` does.
				data-narration={(() => {
					// The text AND its emphasis: a landing projection can resolve the same string as the flatten,
					// with spans the flatten lacks (the comparison `narrationEmphasis` above makes for the same reason).
					const at = narrationAt(clamped);
					if (projected.set !== set) return 'flatten';
					return narrationText === at.text && narrationEmphasis === at.emphasis ? 'projected' : 'landed';
				})()}
				className="lx-ui pointer-events-none fixed inset-0 z-[102] flex flex-col items-center overflow-x-hidden"
			>
			<div
				// Immersive takes NONE of the docked padding: a responsive `sm:px-5` would come later in the stylesheet than
				// the safe-area padding and win on every landscape phone, putting the Exit ✕ under the notch (checker F4).
				className={cn('pointer-events-auto flex w-full items-center gap-2', immersive ? 'absolute inset-x-0 top-0 z-10 bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--bg)_88%,transparent),transparent)] pb-6 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))]' : 'px-3 py-3 sm:px-5 sm:py-3.5', fadeCls)}
				data-present-chrome="top"
			>
				<button type="button" onClick={onClose} className="grid shrink-0 place-items-center rounded-md p-1.5 text-muted-foreground hover:text-foreground" aria-label="Exit present"><X className="size-5" /></button>
				{/* Live (§7.2): who leads this showing, and the way back to them. */}
				{live?.presentingToAll && (
					<span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--accent)] bg-[var(--accent-soft)] px-2.5 py-1 text-[12px] font-semibold" data-live-presenting>
						<span className="hidden sm:inline">Presenting to everyone</span>
						{muted && <span className="hidden font-normal text-muted-foreground md:inline">· Voice is off, so nobody hears narration</span>}
						<button type="button" onClick={live.onStopPresentingToAll} className="text-[var(--accent)] hover:underline">Stop</button>
					</span>
				)}
				{follow && (detached ? (
					<button type="button" onClick={() => { reader.stop(); setPlayWait(null); setAutoplay(false); setPlaying(false); setDetached(false); }} className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--accent)] px-2.5 py-1 text-[12px] font-semibold text-[var(--accent)]" data-live-rejoin>
						Rejoin {follow.by}
					</button>
				) : (
					<span role="status" className="inline-flex min-w-0 shrink items-center gap-1.5 truncate rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[12px] font-semibold" data-live-following={followable ? '' : 'paused'}>
						{followable ? `Following ${follow.by}` : `${follow.by} is on a view this deck can't show`}
					</span>
				))}
				{/* Only surfaced while zoomed — the way back to fit for a presenter who
				    pinched to make a point and now needs the whole slide again. A pinch-in
				    also returns to fit; this is the one-tap version, and the only route on a
				    trackpad, which has no middle button. */}
				{zoomed && (
					<Tip label="Reset zoom to fit"><button ref={zoomBadgeRef} type="button" onClick={() => zoomRef.current?.reset()} aria-label={`Reset zoom to fit — currently ${Math.round(zoomScaleRef.current * 100)}%`} className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--accent)] bg-[var(--accent-soft)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--accent)] sm:text-[13px]"><Minimize2 className="size-4" />{`${Math.round(zoomScaleRef.current * 100)}%`}</button></Tip>
				)}
				{/* THE ORDER IS BY HOW OFTEN A PRESENTER REACHES FOR IT (owner, 2026-12-06). Close sits at the far left,
				    where every window keeps it. Then what a talk uses: Slides (jump), Fullscreen, Stage. Then, past the
				    divider, what is set once before a talk: Rehearse, the Venue and the Lens. The markup is in this order,
				    not a CSS `order`, so the keyboard meets the controls in the order the eye does. */}
				<Tip label="All slides (G) — jump anywhere"><button type="button" onClick={() => setOverviewOpen((v) => !v)} aria-pressed={overviewOpen} aria-label="Slides" className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold sm:text-[13px]', overviewOpen ? ON_PILL : 'border-border text-muted-foreground hover:text-foreground')}><Grid2x2 className="size-4" /><span className="hidden md:inline">Slides</span></button></Tip>
				{/* ONE LADDER FOR THE WHOLE CLUSTER. Slides · Rehearse · Fullscreen · Stage
				    are all the same pill and all show their label at the SAME breakpoint,
				    collapsing to bare icons together below it. They used to disagree three ways —
				    Slides hid its label under `sm`, Rehearse never hid its own, and the second-
				    window launcher was not even a pill (a borderless ghost button) — so the row
				    read as four unrelated controls that happened to sit together.

				    Whole screen — the staging cluster (Slides · Rehearse · Stage), NOT the
				    delivery dock below. Fullscreen is a thing you do ONCE, before you
				    start talking, alongside the other "put this on the right surface" verbs;
				    the dock is Play/CC/Voice/Guide, it dims at rest, and its 760px width is
				    tightest on exactly the device (an iPhone) where this button can only offer immersive.
				    It also mirrors the Exit ✕ at the far left, which is the other window verb.

				    SHOWN EVERYWHERE, and never dead: where the browser cannot hand over the screen
				    (iPhone Safari, see `lib/fullscreen.ts`) it turns on IMMERSIVE instead — the
				    slide fills the viewport and this chrome fades until a tap. It used to be hidden
				    there, which left a phone with no way to give the slide the screen
				    (2026-11-20-present-keeps-playing.md). `aria-pressed` reads the DOCUMENT for real
				    fullscreen, so it is right after an Escape, an F11, or iPad Safari's exit chip. */}
				<Tip label={wholeOn ? 'Leave fullscreen (F)' : canFull ? 'Fullscreen (F) — hide the browser and fill the display' : 'Fullscreen (F) — the slide fills the screen and the controls hide until you tap'}>
						{/* The accessible name is STABLE and matches the VISIBLE label exactly — "Fullscreen",
						    not "Full screen" and not a state string. WCAG 2.5.3 (Label in Name) needs the
						    name to contain the visible text, so a speech-input user saying "click
						    Fullscreen" actually hits it; `aria-pressed` is what carries on/off, the same
						    rule the Stage and Voice buttons follow. */}
						<button type="button" onClick={toggleWhole} aria-pressed={wholeOn} aria-label="Fullscreen" className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold sm:text-[13px]', wholeOn ? ON_PILL : 'border-border text-muted-foreground hover:text-foreground')}>
							{wholeOn ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
							<span className="hidden md:inline">Fullscreen</span>
						</button>
					</Tip>
				{/* THE STAGE — the one control that puts the deck in front of the room.
				    It replaces "Presenter screen", and the swap is not a rename: that button
				    opened a SECOND presenter cockpit, which is why naming it was impossible
				    (2026-08-24-stage-console-split.md §5). This opens the AUDIENCE's window.
				    Still a ≥ md affordance — a phone has no second display to stage onto — and
				    still the same pill as the rest of the staging cluster. */}
				<Tip label={stageOn ? 'Close the Stage (S) — the deck window on your second screen' : 'Stage (S) — send the deck to your second screen, chrome-free'}><button type="button" onClick={() => openStage()} aria-pressed={stageOn} aria-label="Stage" className={cn('hidden shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold sm:text-[13px] md:inline-flex', stageOn ? ON_PILL : 'border-border text-muted-foreground hover:text-foreground')}><Monitor className="size-4" />{/* The label is STABLE — `aria-pressed` carries the on/off state. A label that
						    changes with state reads to a screen reader as the control itself becoming a
						    different control, and it is jarring mid-delivery. One rule, applied to every
						    toggle on this bar. */}
						<span className="hidden md:inline">Stage</span></button></Tip>
				<FillStageButton shown={stageOn} mode={fillMode} state={stageFull} ready={!!stageHost} onFill={fillStage} onRefused={() => notifyRef.current('This browser will not put the Stage full screen.')} />
				<span aria-hidden="true" data-smoke="sep" className="mx-1 h-5 w-px shrink-0 flex-1 bg-transparent" />
				<button type="button" onClick={toggleRehearse} aria-pressed={rehearse} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold sm:text-[13px]', rehearse ? ON_PILL : 'border-border text-muted-foreground hover:text-foreground')}><Timer className="size-4" /><span className="hidden md:inline">Rehearse</span></button>
				<DropdownMenu>
					<Tip label="Venue — the room size, for this showing only">
						<DropdownMenuTrigger asChild>
							<button type="button" aria-label={`Venue: ${venueOption(shownVenue ?? defaultVenue(venueFamily), venueFamily)?.label ?? 'Default'}`} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold sm:text-[13px]', venuePick !== undefined && venuePick !== authoredVenue ? ON_PILL : 'border-border text-muted-foreground hover:text-foreground')}><Users className="size-4" /><span className="hidden md:inline">{venueOption(shownVenue ?? defaultVenue(venueFamily), venueFamily)?.label ?? 'Venue'}</span></button>
						</DropdownMenuTrigger>
					</Tip>
					<DropdownMenuContent align="end" className="w-60 bg-card shadow-xl">
						<DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Venue · this showing</DropdownMenuLabel>
						<DropdownMenuItem onSelect={() => setVenuePick(null)}>Default<span className="ml-2 text-muted-foreground">{venueFamily === 'wide' ? 'designed size' : 'phone'}</span>{shownVenue === null && <Check className="ml-auto size-3.5 text-[var(--accent)]" />}</DropdownMenuItem>
						{venueOptionsFor(venueFamily).map((v) => (
							<DropdownMenuItem key={v.value} onSelect={() => setVenuePick(v.value)} className="gap-2">
								<span className="flex min-w-0 flex-col"><span>{v.label} · {v.scale}x{authoredVenue === v.value ? ' (deck)' : ''}</span><span className="text-[11px] text-muted-foreground">{v.who}</span></span>
								{shownVenue === v.value && <Check className="ml-auto size-3.5 shrink-0 text-[var(--accent)]" />}
							</DropdownMenuItem>
						))}
					</DropdownMenuContent>
				</DropdownMenu>
				{/* Lens switch — the shared LensPicker (same widget as the editor's preview
				    header), centered. Was a horizontally-scrolling chip row that clipped. */}
				<div data-smoke="lens" className="flex min-w-0 justify-center">
					<LensPicker value={lens} onChange={pickLens} count={count} total={slides.length} align="center" lenses={lensEntries} menuClassName="bg-card shadow-xl" />
				</div>
			</div>

			{/* Slide row. The slide centers in the space above the dock (flex-1 guarantees the
			    caption + controls + rail dock its full height, so the slide never crowds it).
			    Circular arrows flank the slide in the gutter — never over it. */}
{/* The slide is CENTERED and takes the largest 16:9 box its space allows — in
			    BOTH axes, so whatever room exists above and below is filled by the slide
			    itself rather than left as dead space (#1282).

			    This is pure layout: no ResizeObserver, no measured width in React state, no
			    inline geometry. The sizer is a SIZE container and the card asks for
			    `min(100cqw, 100cqh × 16/9)` — the identical formula the old JS computed, but
			    resolved by the engine at layout time. That removes a whole class of bug the
			    measured version had: a first paint at the stale 960px seed, a resize the
			    observer hasn't seen yet, and the iPad stretch case (#1227) where WebKit
			    resolved a stretched height against that first-layout max-width and never
			    re-resolved it. There is nothing left to go stale.

			    Vertical padding matches the READ stop's preview holder (`p-4 sm:p-5`), so
			    the slide sits in the same frame in both places.

			    The bottom grows to `pb-14` ONLY while a transient pill is up — the
			    first-run cue, or a rehearsal in progress. Those pills are `absolute …
			    bottom-2/3` against THE ROW, not the card; because the sizer stretches to the
			    row's CONTENT box the card can never reach into that band (nothing is ever
			    drawn on top of the slide) while an absolutely-positioned child resolves
			    against the PADDING box and lands inside it. Reserving it unconditionally
			    cost the slide ~56px it could otherwise fill, for a cue shown once ever.
			    The reserve is keyed on `rehearse && playing`, not on the current coach BEAT:
			    a beat comes and goes as you cross its mark, so keying on the beat would
			    resize the slide repeatedly mid-rehearsal. Keyed on the session it is one
			    transition in and one out — the same shape as the caption band appearing on
			    Play, which is the responsive behavior this is modeled on.

			    `items-center` on the sizer stays LOAD-BEARING (#1227): default `stretch`
			    makes a flex item's cross size definite, which beats `aspect-ratio` per spec
			    and would flatten the card. Centering the card removes the stretch. */}
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: the tap only shows or hides the immersive chrome, which every key press already shows (Present's key handler calls `wake`); there is no action here a keyboard lacks. */}
			{/* biome-ignore lint/a11y/noStaticElementInteractions: same reason; the row is the slide's frame, not a control, and the tap is a pointer shortcut for what any key already does. */}
			<div className={cn('relative flex min-h-0 w-full flex-1 items-center justify-center', immersive ? cn('pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]', full ? 'pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]' : 'pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3') : cn('gap-3 px-4 pt-4 sm:gap-5 sm:px-6 sm:pt-5', bandCls))} data-present-immersive={immersive ? '' : undefined} style={chromeHidden ? { cursor: 'none' } : undefined} onPointerDown={immersive ? gestureStart : undefined} onTouchStart={immersive ? gestureStart : undefined} onClick={immersive ? tapClick : undefined}>
				{!immersive && <button type="button" onClick={goPrev} disabled={atStart} className={arrowCls(atStart)} aria-label="Previous slide"><ChevronLeft className="size-5" /></button>}
				<div className="flex min-h-0 w-full min-w-0 items-center justify-center self-stretch [container-type:size]">
					{unavailable ? (
						// Fail-closed: a withheld lens NEVER renders deck content — it renders why it's withheld.
						<div role="status" style={deckFrame} className="relative flex flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border border-border bg-card px-8 text-center shadow-[0_24px_60px_rgba(10,22,40,.18)]">
							<EyeOff className="size-8 text-muted-foreground" />
							<div className="text-[15px] font-semibold text-[var(--text-heading)]">{(UNAVAILABLE_COPY[unavailable] ?? UNAVAILABLE_COPY.hidden).title}</div>
							<p className="max-w-[420px] text-[13px] leading-relaxed text-muted-foreground">{(UNAVAILABLE_COPY[unavailable] ?? UNAVAILABLE_COPY.hidden).body}</p>
						</div>
					) : (
						// Present's OWN live preview — IN-FLOW in this 16:9 card (no hoisted host, no
						// positioning controller). INTENTIONALLY `pointer-events-none`: Present is a
						// swipe/arrow DELIVERY surface, so the slide is a non-interactive poster and taps
						// pass straight through to the gesture layer behind. This preserves the prior
						// hoisted-host model, whose slot was ALSO pointer-events-none — not a regression.
						// The frame inherits `none` from this card (single-slide-render clears the iframe's inline
						// pointer-events on reveal). LINKS still open: the gesture layer hit-tests a tap into the frame
						// (link-press.ts; owner 2026-12-20, "yes to links in Present"). The video-bridge lightbox does
						// not fire here; that stays the editor preview's.
						// The card is a SLIDE FRAME (docs/src/lib/slide-frame.ts): no radius, border or
						// background of its own. The engine draws the slide's edge and corner; the card
						// adds only the lift shadow. A fixed
						// `rounded-2xl` here was 16px against a rounded slide's 1.5% of its width, and
						// on a desktop Present the two disagreed at every corner (#1649).
						<div ref={cardRef} data-slide-frame style={{ ...(consolePointerHidden || chromeHidden ? { cursor: 'none' } : {}), ...slideFrameStyle('stage'), ...deckFrame }} className={cn('pointer-events-none relative overflow-hidden', noSelect)}>
							<DeckPreview focused options={options} webOrigins={webOrigins} sample={presentSample ?? ''} slideIndex={clamped} slideCount={set.length} paneCounts={paneCounts} pageIndex={paneCounts ? page : undefined} slideMarkdown={presentSlideAlone} step={shownStep} onSteps={onSteps} drawn={presentDrawn} paletteOverride={paletteOverride} extraTheme={extraTheme} modeOverride={modeOverride} extraCss={extraCss} active={open} coalesce chromeless className="size-full" aria-label="Presented slide" loader onRender={() => chartDetailRef.current?.onSlide(0)} />
							{/* Pinned chart-detail reveal for the delivery slide (the frame here is one section, so
							    onSlide(0)). Enabled only while presenting; the popover portals to <body>. */}
							{/* IMMERSIVE CAPTIONS ride ON the slide, as subtitles, sized by the slide (`.fey-cc-over`); docked
							    below it they would float mid-slide once the dock floats. Lifted clear of the controls while
							    they show. */}
							{immersive && !dockLetsGo && (
								<div className="fey-cc-over" data-present-cc-over style={ccLift ? { transform: `translateY(-${ccLift}px)` } : undefined}>
									{captionBand}
								</div>
							)}
							<ChartDetailLayer ref={chartDetailRef} getFrame={() => cardRef.current?.querySelector<HTMLIFrameElement>('iframe.live') ?? null} getStage={() => cardRef.current} enabled={!guidePlaying} />
						</div>
					)}
				</div>
				{!immersive && <button type="button" onClick={goNext} disabled={atEnd} className={cn('self-center', arrowCls(atEnd))} aria-label="Next slide"><ChevronRight className="size-5" /></button>}
				{/* The presenter's side column — NEXT above, NOTES below, the proportions the
				    speaker view had. `w-[clamp(...)]` rather than a fraction so a wide display
				    gives the slide the extra room, not the panel. Hidden below `lg`: the slide
				    is what a narrow console owes you. */}
				{!unavailable && presenterView && (
					<aside className="pointer-events-auto flex min-h-0 w-[clamp(240px,22vw,340px)] shrink-0 flex-col gap-2 self-stretch py-1" aria-label="Notes and next slide">
						<div className="text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-muted-foreground">Next</div>
						{/* A slide frame while it shows a slide; the "End of the deck" note is app
						    chrome, not a slide, so the note carries a card of its own. The tile is a
						    glance at what comes next and takes no taps: a link on it shows nothing and
						    opens nothing (owner, 2026-12-25, #4533); the main slide's links open. */}
						<div className="pointer-events-none relative shrink-0 self-center overflow-hidden" data-slide-frame style={{ ...nextTile, ...(nextIdx >= 0 ? slideFrameStyle('tile') : {}) }}>
							{nextIdx >= 0 ? (
								// The SAME engine render as the main card, one slide on. `active` is tied
								// to Present being open so a closed overlay is not paying for a second
								// engine frame, and `coalesce` keeps a same-deck navigation a patch rather
								// than a remount — this frame re-renders on every slide change, which is
								// the one place a full rebuild per step would be felt.
								<DeckPreview options={options} webOrigins={webOrigins} sample={presentSample ?? ''} slideIndex={nextIdx} slideCount={set.length} paneCounts={paneCounts} pageIndex={paneCounts ? nextPage : undefined} slideMarkdown={nextSlideAlone} drawn={presentDrawn} paletteOverride={paletteOverride} extraTheme={extraTheme} modeOverride={modeOverride} extraCss={extraCss} active={open} coalesce chromeless className="size-full" aria-label="Next slide preview" />
							) : (
								<div className="grid size-full place-items-center rounded-xl border border-border bg-card px-3 text-center text-[12px] text-muted-foreground">End of the deck</div>
							)}
						</div>
						<div className="text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-muted-foreground">Speaker notes</div>
						{/* The talk track. Scrolls on its own — a long note must never push the
						    Next preview off the column. */}
						{notesBody('min-h-0 flex-1')}
					</aside>
				)}
				{/* Real delivery coaching — the plan's role-specific guidance, with the
				    active timed beat surfacing as you cross its mark in the slide. */}
				{rehearse && playing && coach && (
					<div data-smoke="coach" className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center px-4">
						<span className="inline-flex max-w-[680px] items-center gap-2 rounded-full border border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_14%,var(--bg))] px-3.5 py-2 text-center text-[13px] font-semibold leading-[1.35] text-[var(--text-heading)] shadow-[0_8px_24px_rgba(10,22,40,.14)]"><Sparkles className="size-3.5 shrink-0 text-[var(--accent)]" /><span className="line-clamp-2">{coach}</span></span>
					</div>
				)}
				{/* First-run cue — teaches the bloom + gestures until the reader swipes or closes it (use-present-hint.ts). */}
				{showHint && (
					// `pointer-events-auto` on the pill only — the row stays transparent to
					// taps so a swipe over it still reaches the gesture layer. The dismiss
					// control is what retires the cue for good, so it must be reachable:
					// an icon button with a real accessible name, not a bare glyph.
					//
					// NOT `motion-reduce:hidden`: a reduced-motion presenter would pay the reserved
					// band for an invisible pill. The fades are opacity only and stay under Reduce
					// Motion, where a dissolve is the kind of change iOS keeps (use-present-hint.ts).
					// The fade-in waits 500 ms: opening Present keeps the main thread busy for its first
					// frames, and a fade run inside them reached the screen as a cut (sampled 0, 0, 0, 1).
					// In immersive the tip moves to the TOP (the slide's bottom edge carries the captions) and shows only while
					// the floating chrome is away, saying how to call it back.
					<div data-present-hint={hintLeaving ? 'leaving' : ''} className={cn('pointer-events-none absolute inset-x-0 flex justify-center px-4 transition-[opacity,visibility] duration-[240ms] ease-out', immersive ? 'top-3' : 'bottom-3', hintFadeClass(hintLeaving, immersive, chromeHidden))}>
						<span data-smoke="tip" className="pointer-events-auto animate-in fade-in-0 animation-duration-300 ease-out [animation-delay:500ms] [animation-fill-mode:backwards] inline-flex items-center gap-2 rounded-full border border-border bg-card/90 py-1.5 pl-3.5 pr-1.5 text-[12px] font-medium text-muted-foreground shadow-[0_6px_20px_rgba(10,22,40,.12)] backdrop-blur">
							{full && !coarsePointer ? 'Arrow keys to move · move the pointer for controls' : immersive ? 'Swipe to move · tap for controls' : 'Swipe or use ← → to move · controls reveal as you go'}
							<button type="button" onClick={dismissHint} aria-label="Dismiss this tip" className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"><X className="size-3.5" /></button>
						</span>
					</div>
				)}
				{readAloudDebug && (
					<div className="pointer-events-auto contents">
						<ReadAloudOverlay
							live={reader.debugLive}
							events={reader.debugEvents}
							source={
								projected.set === set
									? narrationText === (projected.texts[clamped] ?? '')
										? 'projection'
										: 'fallback (landed, not adopted)'
									: 'fallback (projection pending)'
							}
						/>
					</div>
				)}
			</div>

			{/* The narrow-console notes panel. It sits ABOVE the dock and BELOW the slide row
			    rather than over the slide: the slide row is `flex-1`, so opening this shrinks
			    the deck instead of covering it — the same bargain the caption band makes, and
			    the reason neither ever hides what it is annotating. Scrolls on its own, capped
			    so a long note can never push the transport off a phone. */}
			{notesPill && notesOpen && !unavailable && (
				<section className="pointer-events-auto flex w-full max-w-[760px] shrink-0 flex-col gap-1.5 px-3 pb-1" aria-label="Speaker notes">
					<div className="flex items-center justify-between">
						<span className="text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-muted-foreground">Speaker notes</span>
						<button type="button" onClick={() => setNotesOpen(false)} aria-label="Hide speaker notes" className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"><X className="size-3.5" /></button>
					</div>
					{notesBody('max-h-[32vh]')}
				</section>
			)}

			{/* Bottom dock (layout A, 2026-07-12 redesign): caption (top) → controls (middle) →
			    section title → full-width rail (bottom). Pointer-over / focus-within PINS the
			    bloom open so aiming a click never makes it fold.

			    The caption and the rail are AUDIENCE furniture and are rendered above, into
			    whichever surface the room is watching — the Stage when one is open, this dock
			    when there is none. What is left here is presenter transport. */}
			<div
				className={cn('flex w-full max-w-[760px] flex-col items-center gap-2 pt-1', immersive ? cn('absolute inset-x-0 bottom-0 z-10 mx-auto pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]', chromeHidden ? 'pointer-events-none' : 'pointer-events-auto') : 'pointer-events-auto px-3 pb-6 sm:pb-8')}
				ref={dockRef}
				data-present-chrome="dock"
				onPointerEnter={() => { pinnedRef.current = true; setRevealed(true); }}
				onPointerLeave={() => { pinnedRef.current = false; wake(); }}
				// A touch browser can leave a tapped button FOCUSED, and a focus pin would then hold immersive chrome on
				// screen for good. There, only keyboard focus (`:focus-visible`) pins.
				onFocusCapture={(e) => {
					if (immersiveRef.current && !focusVisible(e.target)) return;
					pinnedRef.current = true;
					setRevealed(true);
				}}
				onBlurCapture={() => { pinnedRef.current = false; wake(); }}
			>
				{/* `dockLetsGo` (the Stage was pressed and has not stalled), not `stageHost`: the dock lets go of the band and the
				    rail on the Stage press, in that frame, and the Stage takes them when its document is live. Keyed on
				    `stageHost` they left a few frames later and the row shifted 12 px after the press. */}
				{dockLetsGo || immersive ? null : captionBand}

				{/* Controls row (middle). The transport pill is always-on and hugs its content
				    (Play + position); the CC / Voice cluster BLOOMS beside it — collapsing to zero
				    width at rest so the resting pill stays tight and centered, no trailing void. */}
				{/* WRAPS, and that is load-bearing at 390px. The cluster beside the transport
				    grew a fourth pill (Notes) and pushed Guide clean off the display —
				    measured at x=390 on a 390px viewport, i.e. entirely unreachable, with the
				    row overflowing 414 into 366. Nothing here may be unreachable at a width
				    Present runs at, so the cluster drops to its own line instead of being
				    clipped; `justify-center` keeps both rows centered under the slide. */}
				<div data-smoke="pill" className={cn('flex max-w-full flex-wrap items-center justify-center gap-2', fadeCls)}>
					<div data-smoke="flat" className="flex items-center gap-2.5 rounded-full border border-border bg-card px-3 py-2 shadow-[0_8px_24px_rgba(10,22,40,.10)] sm:gap-3">
						<button type="button" onClick={goPrev} disabled={atStart} className={cn('grid size-11 shrink-0 place-items-center rounded-full text-foreground hover:text-[var(--accent)] disabled:opacity-30', !immersive && 'sm:hidden')} aria-label="Previous slide"><ChevronLeft className="size-5" /></button>
						{/* The ring sits beside the button, not in it: the immersive look sizes every icon in a button (present/smoke.js). */}
						<span className="relative grid shrink-0">
							<button type="button" onClick={() => (rehearse ? setPlaying((v) => !v) : togglePresentation())} className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground" aria-label={rehearse ? (playing ? 'Pause rehearsal' : 'Start rehearsal') : delivering ? 'Pause' : 'Play the presentation'}>{(rehearse ? playing : delivering) ? <Pause className="size-5" /> : <Play className="size-5" />}</button>
							{playWait && <PlayWaitRing />}
						</span>
						<span role="status" className="sr-only">{playWait ? 'Getting the slide ready' : ''}</span>
						<button type="button" onClick={goNext} disabled={atEnd} className={cn('grid size-11 shrink-0 place-items-center rounded-full text-foreground hover:text-[var(--accent)] disabled:opacity-30', !immersive && 'sm:hidden')} aria-label="Next slide"><ChevronRight className="size-5" /></button>
						<span className="h-5 w-px shrink-0 bg-border" />
						<span className="shrink-0 whitespace-nowrap font-mono text-[12px] font-semibold tabular-nums text-[var(--text-heading)]">{clamped + 1} / {count}</span>
						{/* THE TALK CLOCK — how long you have been talking, which the retired second
						    window carried and nothing else replaced. Hidden in Rehearse, where the
						    clock beside it measures a practice run against a plan instead.

						    Reset is destructive, so it ARMS on the first press and only wipes on a
						    confirming second (auto-disarming after 2.5s). The label changes because
						    the ACTION changes — this is the one place on the bar where a stable label
						    would be the lie, since the second press does something the first did not. */}
						{/* The clock is PRESENTER-VIEW furniture, so it arrives with the Stage and
						    leaves with it. In plain Present there is no talk to time yet. */}
						{!rehearse && stageOn && (
							<>
								<span className="hidden shrink-0 whitespace-nowrap font-mono text-[12px] tabular-nums text-muted-foreground sm:inline"><span className="sr-only">Talk time </span><span ref={clockRef}>0:00</span></span>
								<Tip label={resetArmed ? 'Press again to reset the talk clock' : 'Reset the talk clock'}><button type="button" onClick={resetTalkClock} aria-label={resetArmed ? 'Confirm reset of the talk clock' : 'Reset the talk clock'} className={cn('hidden shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-semibold sm:inline-flex', resetArmed ? ON_PILL : 'border-border text-muted-foreground hover:text-foreground')}><RotateCcw className="size-3.5" />{resetArmed ? 'Confirm' : 'Reset'}</button></Tip>
							</>
						)}
						{rehearse && (
							<>
								<span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">{fmt(elapsed)} / {fmt(target)}</span>
								<span data-smoke="chip" data-pace={behind ? 'behind' : 'on'} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold', behind ? 'border-[color-mix(in_srgb,var(--warn)_45%,transparent)] text-[var(--warn)]' : 'border-[color-mix(in_srgb,var(--pass)_45%,transparent)] text-[var(--pass)]')}><Timer className="size-3.5" />{behind ? 'Behind pace' : 'On pace'}</span>
							</>
						)}
					</div>
					{/* CC + Voice are INDEPENDENT (S3) and bloom on intent (S4): CC shows/hides the
					    crawl; Voice speaks it aloud. Their FOOTPRINT is reserved (fixed) so the
					    transport pill never shifts as they bloom — at rest they dim to faint-persistent
					    (like the flanking arrows), brighten on intent, and stay reachable at rest so a
					    phone user can always find captions. Reduced-motion holds them fully lit. */}
					{!rehearse && (
						<div data-smoke="flat" className={cn('flex items-center gap-2 transition-opacity duration-300 motion-reduce:!opacity-100 motion-reduce:transition-none', revealed ? 'opacity-100' : 'opacity-50')}>
							<Tip label="Captions — show the narration as text"><button type="button" onClick={() => setCaptionsOn((v) => !v)} aria-pressed={captionsOn} aria-label="Captions" className={cn('inline-flex shrink-0 items-center rounded-full border px-2.5 py-2 text-[12px] font-extrabold tracking-wide', captionsOn ? ON_PILL : 'border-border bg-card text-muted-foreground hover:text-foreground')}>CC</button></Tip>
							<Tip label={roomVoiceOn ? `Tap to hear ${follow?.by ?? 'the presenter'}'s narration` : follow && !detached ? `${follow.by}'s voice comes through the call` : 'Narration — speak it aloud'}><button type="button" disabled={!!follow && !detached && !roomVoiceOn} onClick={() => {
								// An iPhone starts sound only from inside a tap: this one is the member's "Tap to listen".
								if (roomVoiceOn && muted) {
									try {
										narrationStage().unlock();
									} catch {
										/* best-effort */
									}
								}
								setMuted((v) => !v);
							}} aria-pressed={!muted} aria-label={muted ? 'Narration off — turn on to hear it spoken' : 'Narration on — turn off to mute it'} data-voice-status={muted ? (roomVoiceOn ? 'Tap to listen' : 'Muted') : rungLabel} className={cn('relative inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-2 text-[12px] font-semibold', muted ? 'border-border bg-card text-muted-foreground hover:text-foreground' : ON_PILL)}>{muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}{/* The label NEVER changes with transport state. Swapping it to a
							    status string mid-delivery is jarring, and for a screen reader it
							    reads as the control itself becoming a different control. Buffering
							    is reported on the rail, where it belongs. */}
							{/* THE LABEL IS THE CONTROL'S NAME, never its status (owner, 2026-12-06): it read "Muted", "Loading voice… 42%",
							    a voice's name, so the button changed its name under the cursor. The status lives where a person sees it without
							    words: the slashed speaker and the underline say off or on, and a ring traces the voice's load around the
							    button (VoiceLoadRing). `data-voice-status` keeps the old status text for the tests that pin its order
							    (model-spine.spec.ts), and the aria-label carries on/off to a screen reader. */}
							<span className="hidden sm:inline">Narration</span>{selectedVoice.loading && <VoiceLoadRing progress={selectedVoice.progress} />}</button></Tip>
							<Tip label="Highlight — mark the part of the slide being narrated"><button type="button" onClick={() => setGuideOn((v) => !v)} aria-pressed={guideOn} aria-label={guideOn ? 'Highlight on — turn off to stop marking the narrated part' : 'Highlight off — turn on to mark the part being narrated'} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-2 text-[12px] font-semibold', guideOn ? ON_PILL : 'border-border bg-card text-muted-foreground hover:text-foreground')}><MousePointer2 className="size-3.5" /><span className="hidden sm:inline">Highlight</span></button></Tip>
							{/* NOTES — only where the side column is not carrying them. A note is the
							    presenter's and the console owes it at every width; what it cannot afford
							    on a narrow screen is keeping it permanently on top of the slide. */}
							{notesPill && (
								<Tip label="Speaker notes (N) — what you'll say on this slide"><button type="button" onClick={() => setNotesOpen((v) => !v)} aria-pressed={notesOpen} aria-label="Speaker notes" className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-2 text-[12px] font-semibold', notesOpen ? ON_PILL : 'border-border bg-card text-muted-foreground hover:text-foreground')}><StickyNote className="size-3.5" /><span className="hidden sm:inline">Notes</span></button></Tip>
							)}
							<Tip label="Rail — show the deck's progress to the room"><button type="button" onClick={() => setRailOn((v) => !v)} aria-pressed={railOn} aria-label={railOn ? 'Progress rail on — turn off to hide it from the room' : 'Progress rail off — turn on to show the room where the deck is'} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-2 text-[12px] font-semibold', railOn ? ON_PILL : 'border-border bg-card text-muted-foreground hover:text-foreground')}><Rows3 className="size-3.5" /><span className="hidden sm:inline">Rail</span></button></Tip>
						</div>
					)}
				</div>

				{dockLetsGo || !railOn ? null : immersive ? <div className={cn('w-full', fadeCls)}>{railBar}</div> : railBar}
			</div>
			{/* The overview covers the whole surface when open (its own iframes) — re-enable
			    pointer events for it above the chrome's `pointer-events-none` root. */}
			<div className="pointer-events-auto contents"><SlideOverview open={overviewOpen} onClose={() => setOverviewOpen(false)} options={overviewOptions} set={set} frontMatter={frontMatter} current={clamped} onJump={setIdx} paletteOverride={paletteOverride} extraTheme={extraTheme} modeOverride={modeOverride} extraCss={extraCss} /></div>
			</div>
		</>
	);
}
