// THE PLAYGROUND'S FOCUS SYNC — one hub joins the editor, the preview and the slide map, and an
// alignment keeps the editor and the preview scrolled together.
//
// Before this, the Playground kept two unconnected answers to "which slide is the reader on": the
// caret moved the preview through a regex scanner over the preview's own text (`caretSlideIndex`)
// and a 140 ms timer, and the slide map ran a Fuoco hub of its own that the editor never heard. So
// scrolling the preview moved the map and nothing else.
//
// This module owns the one hub (docs/src/lib/fuoco) and the rules for who moves whom:
//
//   EITHER PANE DRIVES THE OTHER.
//     Scrolling the preview scrolls the editor, and scrolling the editor scrolls the preview, by one
//     map between their scroll positions (fuoco/align.ts): the first slide is level at the top, the
//     last at the bottom, every slide between centered in both. The slide the scrolled pane is on is
//     marked in BOTH: a band over its lines in the editor (`---` fences included) and an outline
//     around it in the preview.
//
//   THE CARET IS THE READER'S, AND PARKS.
//     A scroll in either pane changes what is VIEWED, never where the caret is. The next key the
//     reader presses in the editor reports the caret, the hub sees it is on a different slide, and
//     the marks return to it; CodeMirror scrolls its own caret into view, which drives the preview
//     back. Nothing is stored for that: CodeMirror holds the caret, and the hub learns of it again
//     on the next report.
//
//   A PICK MOVES THE CARET.
//     A click on a slide in the preview, or on a tile in the map, is an intent to edit that slide:
//     the caret goes to the end of its title, and the alignment puts its text beside its picture.
//
// Origins say who moved: 'editor' (a caret move or an edit), 'editor-view' (the editor scrolled),
// 'preview' (the preview scrolled, or a walk step), 'preview-pick' (a click on a slide), 'rail' (a
// map tile). A pane never reacts to its own origin.
//
// ECHOES. Setting a pane's scroll makes that pane scroll, and its scroll event would drive the
// other pane straight back. Each move records where it landed (`echo`), and the event that arrives
// at that position within a moment is the move's own and is dropped.
//
// TWO TEXTS. The hub holds the editor's live text; the rendered index (rendered-index.ts) is about
// the text last RENDERED, which trails typing by a debounce. A flat slide number means the same
// thing in both only when the two texts are equal, so every use of the index checks that first.
// While they differ the panes are left where they are, and the render that lands realigns them.
//
// This file imports no DOM and no React: everything it touches comes in through `SyncPorts`, so the
// rules above run under a fake in a unit test (playground-sync.test.ts).

import { deckFrame, deckTitleEnd } from './deck-outline/deck-frame';
import { centeredAt, createScrollMap, maxScroll, type PanelLayout, type ScrollMap, sectionAt } from './fuoco/align';
import type { FocusHub } from './fuoco/hub';
import { partCount, partOfFlat } from './fuoco/outline';
import { flatOfPage, pageOfFlat, type RenderedIndex } from './rendered-index';

/** A view's measurements and where it is scrolled. */
export type ScrolledLayout = PanelLayout & { scroll: number };

/** What the sync asks of the editor. A subset of `EditorAdapter` (components/playground/EditorHost.tsx). */
export interface SyncEditor {
	setBand(range: { from: number; to: number } | null): void;
	revealSlide(at: { from: number; to: number; caret: number; grab?: boolean; frame?: boolean }): void;
	getLayout(ranges: ReadonlyArray<{ from: number; to: number }>): ScrolledLayout;
	getScroll(): number;
	setScroll(y: number): number;
}

export interface SyncPorts {
	editor(): SyncEditor | null;
	/** The preview's pages grouped by deck part (`RenderedIndex.byFlat`): one section per part, from its first
	 *  page's top to its last page's bottom. Null when the preview cannot be measured (collapsed, not laid out). */
	previewLayout(groups: readonly (readonly number[])[]): ScrolledLayout | null;
	/** Where the preview is scrolled, without measuring anything else. */
	previewScroll(): number;
	/** Scroll the preview to `y`, at once. Returns where it landed. */
	setPreviewScroll(y: number): number;
	/** Mark these pages of the preview as the slide in focus (none: clear the mark). */
	markPages(pages: readonly number[] | null): void;
	/** Bring the preview to `page` the way a pick asks: centered, animated unless `instant`. Returns false when the
	 *  preview cannot move yet (collapsed, not laid out): the sync does not retry. Returns the scroll offset the
	 *  preview is heading to, clamped to where it can go, when this call scrolled it; `true` when something else
	 *  moves it (Explore's walk). The offset is how the sync tells a pick still in flight from one that has stopped. */
	show(page: number, opts: { instant: boolean }): boolean | number;
	/** The Edit view is showing: the editor's text IS the deck. In Explore the preview can show something the
	 *  editor does not hold (a component's gallery, a plan step), so the render is the text of record. */
	editing(): boolean;
	/** The Edit view with its preview on screen: the only time a click on a slide is a pick. */
	active(): boolean;
	/** Whether a pick may place a caret: false when the editor is not on screen (a phone's single pane). */
	canPick(): boolean;
	now(): number;
	raf(cb: () => void): number;
	cancelRaf(id: number): void;
}

export interface PlaygroundSync {
	/** The editor's text changed. `span` is its own account of the edit. */
	edited(text: string, span?: { from: number; toA: number; toB: number }): void;
	/** The editor's caret moved; `user` says the reader did it. */
	selected(at: { head: number; anchor: number; line: string; user: boolean }): void;
	/** A render landed: `source` is its text, `getIndex` the lazy rendered index. `patched`: the frame kept its
	 *  document. A full write has not replaced it yet (the frame still shows the outgoing one), so nothing may
	 *  scroll until `loaded()`. */
	rendered(source: string, getIndex: (() => Promise<RenderedIndex> | null) | null, patched: boolean): void;
	/** The reader is leaving Edit for Explore. Returns the slide (flat part number) Explore should open on, the one the
	 *  caret is in, or -1 when there is none. The caret stays where it is. */
	enterExplore(): number;
	/** The reader clicked page `page` of the Explore preview. */
	exploreClicked(page: number): void;
	/** The reader is back in Edit. A click in Explore on a slide other than the caret's puts the caret at the end of
	 *  that slide's title; without one the caret and the editor stay exactly as they were. */
	leaveExplore(): void;
	/** The preview scrolled. */
	previewScrolled(): void;
	/** The editor scrolled. */
	editorScrolled(): void;
	/** The preview mounted or replaced slides: put the focus mark back on the right ones. */
	remark(): void;
	/** The reader clicked the slide on `page` of the preview. */
	picked(page: number, opts: { grab: boolean }): void;
	/** A new preview document loaded: realign it with the editor if that was waiting. Returns whether it was. */
	loaded(): boolean;
	/** The preview pane is being collapsed: keep where the reader was in it. */
	collapsed(): void;
	/** The preview pane was collapsed and is open again. Collapsing squeezes the frame, which scrolls it to the top, so
	 *  in Edit it is owed the slide in focus (the one the reader was on, or the caret's after typing): the next
	 *  `loaded()` puts it there. */
	expanded(): void;
	/** True while a realign is waiting for the preview or its index. */
	pending(): boolean;
	destroy(): void;
}

/** A pick scrolls the preview, and a scroll in flight passes through every slide on the way. Until it
 *  has been still this long (or `MAX_OWN_MS` has passed) the preview scroll still moves the editor, but does
 *  not report a new focus, so it cannot move the focus off the slide the reader just asked for. */
const SETTLE_MS = 160;
const MAX_OWN_MS = 1500;
/** A scroll on a pane this soon after the sync moved it is that move's own (see `isEcho`). */
const ECHO_MS = 120;
/** The longest a move's first scroll event may trail the move and still be its echo. The event is delivered on a
 *  frame, so a busy page delivers it late: measured on WebKit under CPU load, 139 to 607 ms after the write. An event
 *  that arrives at the position the move set is the move's own for longer, since a reader's scroll lands elsewhere. */
const ECHO_LATE_MS = 600;
const ECHO_LATE_AT_POSITION_MS = 3000;
/** Frames this far apart mean the page is dropping them; following on every one of those is what drops them. */
const FRAME_SLOW_MS = 24;
/** Gaps longer than this are a reader who stopped and started again, not a struggling page. */
const FRAME_IDLE_MS = 250;
/** While frames are slow, the follower pane is moved at most this often (about 30 per second). */
const FOLLOW_GAP_MS = 33;
/** A full write that has not loaded within this long is not coming (the render failed or was deferred): stop holding the panes. */
const LOAD_MAX_MS = 3000;
/** An editor scroll this soon after a caret move is the caret being scrolled into view, not the reader scrolling. */
const CARET_SCROLL_MS = 400;

/** An extent ends one past its last character, which for a section that closes on a line break is the
 *  start of the NEXT line. The editor takes lines by offset, so hand it the last character instead. */
const lastChar = (e: { from: number; to: number }) => Math.max(e.from, e.to - 1);

interface Pair {
	ed: ScrolledLayout;
	pv: ScrolledLayout;
	map: ScrollMap;
	ix: RenderedIndex;
}

export function createPlaygroundSync(hub: FocusHub, ports: SyncPorts): PlaygroundSync {
	let index: RenderedIndex | null = null;
	let indexSource: string | null = null;
	let renderedSource: string | null = null;
	let owed = false;
	/** The owed realign is a re-opened preview pane's: it goes to the focus slide, not to the editor's scroll. */
	let owedFocus = false;
	/** The preview's scroll the last time the reader could see it, and what `collapsed()` kept of it with its focus slide. */
	let lastShownScroll = -1;
	let keptScroll = -1;
	let keptFlat = -1;
	let awaitingLoad = false;
	/** Set by `leaveExplore`: the preview's scroll means nothing until the host says the frame has settled (`loaded()`),
	 *  whether that is a new document loading or the same one re-fitting to Edit's width. */
	let hold = false;
	let awaitingAt = -Infinity;
	/** The slide the caret is in (the last focus an editor move reported), apart from where a scroll has put the focus. */
	let caretSlide = -1;
	let ownUntil = 0;
	/** Where a pick's own scroll started and where it is going, when the host said (see `show`). */
	let ownTrip: { from: number; to: number } | null = null;
	let lastPreviewScroll = 0;
	/** When the reader last moved the caret or typed. The editor scrolling right after is CodeMirror bringing the
	 *  caret into view, and the caret, not the scroll, names the slide. */
	let lastCaretMove = -Infinity;
	/** When the text last changed by typing, and the slide the focus was on before the move being handled. */
	let lastEdit = -Infinity;
	/** When the caret last centered the preview. The editor scrolling right after is CodeMirror following the same caret. */
	let lastCenter = -Infinity;
	/** The slide the caret was in when Explore opened, and the page the reader last clicked there (-1: none). */
	let caretFlat = -1;
	let exploreClick = -1;
	/** When the last scroll frame ran and when the last follower move happened (see `followNow`). */
	let lastDrive = -Infinity;
	let lastFollow = -Infinity;
	let slow = false;
	let lastFlat = -1;
	/** The `seq` of the last focus delivered to this sync: a newer one is still on its way (see `pickPending`). */
	let seenSeq = -1;
	let previewRaf = 0;
	let settleRaf = 0;
	let editorRaf = 0;
	let bandRaf = 0;
	let bandKey = '';
	let epoch = 0;
	let dead = false;
	type Echo = { y: number; at: number; landed?: boolean };
	const echo: { editor: Echo | null; preview: Echo | null } = { editor: null, preview: null };
	let rangesRev = -1;
	let ranges: Array<{ from: number; to: number }> = [];

	/** The index, when it describes the text the hub holds. */
	function usable(): RenderedIndex | null {
		const ol = hub.outline();
		return index && ol && indexSource === ol.source ? index : null;
	}

	/** Each part's lines in the editor, in flat order. Built once per revision of the text. */
	function rangesOf(): Array<{ from: number; to: number }> | null {
		const ol = hub.outline();
		if (!ol) return null;
		if (rangesRev !== ol.rev) {
			ranges = [];
			for (let flat = 0, n = partCount(ol); flat < n; flat++) {
				const at = partOfFlat(ol, flat);
				const ext = at && deckFrame(ol as Parameters<typeof deckFrame>[0], at.unit, at.part);
				ranges.push(ext ? { from: ext.from, to: lastChar(ext) } : { from: 0, to: 0 });
			}
			rangesRev = ol.rev;
		}
		return ranges;
	}

	/** Both panes' layouts and the map between them, when the two describe the same sections. */
	function pair(): Pair | null {
		if (!ports.editing()) return null;
		const ix = usable();
		const ed = ports.editor();
		if (!ix || !ed) return null;
		const rs = rangesOf();
		if (!rs?.length || ix.byFlat.length !== rs.length) return null;
		const pv = ports.previewLayout(ix.byFlat);
		if (!pv || pv.tops.length !== rs.length) return null;
		const el = ed.getLayout(rs);
		return { ed: el, pv, map: createScrollMap(el, pv), ix };
	}

	function paintBand(f = hub.get()) {
		const ol = hub.outline();
		const ed = ports.editing() ? ports.editor() : null;
		if (!ol || !ed || f.unitIndex < 0) return;
		const key = `${ol.rev}:${f.unitIndex}:${f.part}`;
		if (key === bandKey) return;
		const ext = deckFrame(ol as Parameters<typeof deckFrame>[0], f.unitIndex, f.part);
		if (!ext) return;
		bandKey = key;
		ed.setBand({ from: ext.from, to: lastChar(ext) });
	}

	/** Mark the focused slide's pages in the preview. */
	function paintMark(f = hub.get()) {
		if (!ports.editing()) return ports.markPages(null);
		const ix = usable();
		// Typing runs ahead of the render, and until it lands the index describes older text: leave the mark where it
		// is rather than blink it off on every keystroke. The render that lands paints it again.
		if (!ix) return;
		ports.markPages(f.unitIndex >= 0 ? (ix.byFlat[f.flat] ?? null) : null);
	}

	/** A pick (a tile, a click) the hub has taken and not yet delivered here. The hub delivers on the next frame, and
	 *  a frame runs its callbacks first, so a scroll report in that gap describes where the preview WAS: naming that
	 *  slide replaced the pick before it could scroll, and the preview never moved. The pick, once delivered, scrolls
	 *  the preview and settles on its own. */
	function pickPending(): boolean {
		const f = hub.get();
		return f.seq !== seenSeq && (f.cause === 'nav' || f.cause === 'pick') && f.origin !== 'preview' && f.origin !== 'editor-view' && f.origin !== 'editor';
	}

	/** Say which slide a scrolled pane is on, unless that is already the focus or a newer pick is on its way. */
	function report(flat: number, origin: 'preview' | 'editor-view') {
		if (pickPending()) return;
		const ol = hub.outline();
		const at = ol && flat >= 0 ? partOfFlat(ol, flat) : null;
		if (at && flat !== hub.get().flat) hub.reportUnit(origin, { unitIndex: at.unit, part: at.part });
	}

	/** A scroll on a pane within a moment of this sync scrolling it is the move's own: the browser's scroll event,
	 *  or CodeMirror re-anchoring after it measured lines it had only estimated. Attributed by TIME, not position, and
	 *  kept for the whole window: a position match breaks when CodeMirror moves `scrollTop` after our write, and
	 *  consuming it on the first event let a stale event eat a newer move's echo (the editor stepped backward under a
	 *  wheel, and a big jump yanked the preview). A reader scrolls one pane at a time, so the pane we just moved is
	 *  not the one they are scrolling. */
	const isEcho = (e: Echo | null) => e !== null && ports.now() - e.at < ECHO_MS;

	/** A move's scroll event is delivered on a later frame, and a page under load delivers it after `ECHO_MS` has
	 *  run out (WebKit: 139 to 607 ms), which made the sync's own move read as the reader's and drove the other pane
	 *  (the editor jumped 136 px under a click). So the window starts when the FIRST event after the move lands, not
	 *  when the move was written; the events that follow it (CodeMirror re-anchoring) fall inside that window. Only the
	 *  first event counts, so a later scroll by the reader is never taken for the move's echo. */
	/** The record of a move. A write the pane clamped to where it already was fires no scroll event, so it has nothing
	 *  to land: the reader's next scroll must not be taken for its echo. */
	const written = (before: number, y: number): Echo => ({ y, at: ports.now(), landed: Math.abs(y - before) < 1 });

	function landEcho(e: Echo | null, y: number) {
		if (!e || e.landed) return;
		const t = ports.now();
		if (t - e.at < ECHO_LATE_MS || (t - e.at < ECHO_LATE_AT_POSITION_MS && Math.abs(y - e.y) < 1)) {
			e.landed = true;
			e.at = t;
		}
	}

	/** Note that a scroll event arrived. A scroll event comes once per frame, so the gap between two of them says
	 *  whether the page is keeping up: a gap over a frame and a half means it is dropping frames. */
	function noteScroll() {
		const t = ports.now();
		const dt = t - lastDrive;
		lastDrive = t;
		slow = dt > FRAME_SLOW_MS && dt < FRAME_IDLE_MS;
	}

	/** A full write is on its way: the frame still shows the outgoing document, whose scroll means nothing. */
	const loading = () => (awaitingLoad || hold) && ports.now() - awaitingAt < LOAD_MAX_MS;

	/** Whether this scroll frame should move the follower pane. A follower redraw (CodeMirror re-rendering lines, the
	 *  filmstrip mounting slides) is the cost of the whole feature, and it is paid on every frame. While frames are
	 *  already coming slowly the follower moves at most every `FOLLOW_GAP_MS` instead, so the page gets its frame
	 *  budget back; the caller runs the skipped frame again on the next one, so the follower always lands where the
	 *  reader stopped. */
	function followNow(): boolean {
		const t = ports.now();
		if (slow && t - lastFollow < FOLLOW_GAP_MS) return false;
		lastFollow = t;
		return true;
	}

	/** The preview scrolled: the editor follows, and the slide it is on becomes the focus. */
	function drivenByPreview() {
		previewRaf = 0;
		if (dead || !ports.active() || loading()) return;
		// The echo of our own move is the common case, and the cheap one to recognize: do it before measuring anything.
		if (isEcho(echo.preview)) return;
		if (!followNow()) {
			if (!previewRaf) previewRaf = ports.raf(drivenByPreview);
			return;
		}
		const L = pair();
		if (!L) return;
		const ed = ports.editor();
		const target = L.map.toA(L.pv.scroll);
		if (ed && Math.abs(target - L.ed.scroll) >= 1) echo.editor = written(L.ed.scroll, ed.setScroll(target));
		// A pick's own scroll passes through slides on the way; it moves the editor along but names no new focus
		// until the preview has been still for a moment, and then names the slide it stopped on.
		if (settling()) {
			if (!settleRaf) settleRaf = ports.raf(settle);
			return;
		}
		report(sectionAt(L.pv, L.pv.scroll), 'preview');
	}

	/**
	 * Whether a pick's scroll still owns the preview: inside its window, and either still moving or still on its way.
	 *
	 * STILL MOVING alone was the rule, and a busy page breaks it. A frame stall stops the scroll events for longer than
	 * `SETTLE_MS` while the pick is still in flight, so the next frame read the slide the preview was PASSING as where
	 * it had stopped: the focus moved there, the editor followed it, and the editor's scroll then drove the preview,
	 * which cancelled the pick halfway (the comment in `drivenByEditor`). Measured on the built Playground: one 300ms
	 * main-thread stall three frames into a map pick left the rail on the slide it had left, in 3 runs of 4, which
	 * is the `playground-map` failure the full e2e suite showed under load.
	 *
	 * ON ITS WAY means between where the pick started and where it is going, short of the target. A reader who scrolls
	 * past the target, or back past the start, is not the pick, so the stillness rule decides as before; a reader who
	 * stops between the two waits out the window (`MAX_OWN_MS`) before their slide is named.
	 */
	const enRoute = () => {
		if (!ownTrip) return false;
		const y = ports.previewScroll();
		const { from, to } = ownTrip;
		return Math.abs(y - to) >= 1 && y >= Math.min(from, to) - 1 && y <= Math.max(from, to) + 1;
	};
	const settling = () => ports.now() < ownUntil && (ports.now() - lastPreviewScroll < SETTLE_MS || enRoute());

	/** Wait out a pick's scroll (or the reader's, if it came during one), then name the slide the preview stopped on. */
	function settle() {
		settleRaf = 0;
		if (dead || !ports.active()) return;
		if (settling()) {
			settleRaf = ports.raf(settle);
			return;
		}
		const L = pair();
		if (L) report(sectionAt(L.pv, L.pv.scroll), 'preview');
	}

	/** The editor scrolled: the preview follows, and the slide it is on becomes the focus. */
	function drivenByEditor() {
		editorRaf = 0;
		if (dead || !ports.editing()) return;
		if (loading()) {
			owed = true;
			return;
		}
		if (isEcho(echo.editor)) return;
		// A pick's smooth scroll is still carrying the preview: whatever the editor does meanwhile is a follower
		// re-anchoring, and driving the preview from it cancels the pick halfway.
		if (settling()) return;
		if (!followNow()) {
			if (!editorRaf) editorRaf = ports.raf(drivenByEditor);
			return;
		}
		// The caret just centered the preview; the editor scrolling to show that caret must not pull it elsewhere.
		if (ports.now() - lastCenter < CARET_SCROLL_MS) return;
		const L = pair();
		if (!L) {
			// The render is behind the text (typing, a paste): the preview catches up when the render lands.
			owed = true;
			return;
		}
		const target = L.map.toB(L.ed.scroll);
		if (Math.abs(target - L.pv.scroll) >= 1) echo.preview = written(L.pv.scroll, ports.setPreviewScroll(target));
		if (ports.now() - lastCaretMove < CARET_SCROLL_MS) return;
		report(sectionAt(L.ed, L.ed.scroll), 'editor-view');
	}

	/** Put the preview where the editor says it should be. Waits (owed) until both can be measured. */
	function realign(): boolean {
		const L = pair();
		if (!L) return false;
		const target = L.map.toB(L.ed.scroll);
		if (Math.abs(target - L.pv.scroll) >= 1) echo.preview = written(L.pv.scroll, ports.setPreviewScroll(target));
		return true;
	}

	/** Pay what the preview is owed: the focus slide after a re-opened pane, else the editor's slide. False until it can be measured. */
	function settleOwed(): boolean {
		// A PICK OWNS THE PREVIEW: a tile tapped since the debt was run up has already sent the preview to its slide, and
		// the editor follows the preview from there (`drivenByPreview`). Paying the old debt would write the preview back
		// to where the editor was and throw the pick away: a tile tapped while a fresh document loaded left the preview on
		// slide 1 (`playground-map.spec.ts`, "a tile lands on the right page"). So the pick settles the debt, and is SENT
		// AGAIN, because the load that calls this has re-fit the deck: the pick's scroll was aimed in the old geometry and
		// goes on to the same pixel, which is another slide now (measured: aimed at 741px with 720px slides, the fit made
		// them 313px and the tile for slide 2 landed on slide 4, "the tiles after it land on their own slides").
		//
		// Paid only once the pick is actually sent: a host that cannot place it yet keeps the debt, and the next call
		// tries again. The focus debt goes with it: the re-sent pick is the slide the reader is on.
		if (ports.now() < ownUntil) {
			if (!showPage()) return false;
			owedFocus = false;
			keptScroll = -1;
			return true;
		}
		if (!owedFocus) return realign();
		const flat = hub.get().flat;
		if (flat < 0) {
			owedFocus = false;
			return realign();
		}
		const L = pair();
		if (!L || flat >= L.pv.tops.length) return false;
		// Same slide as at the collapse: put the preview back to the pixel (a first slide would otherwise be
		// centered, which scrolls it by the frame's padding). Another slide, or a scroll that no longer names the
		// focus (a drag-collapse squeezes the frame before the pane reports it): center the focus slide.
		if (keptScroll >= 0 && flat === keptFlat && sectionAt(L.pv, keptScroll) === flat) {
			if (Math.abs(keptScroll - L.pv.scroll) >= 1) echo.preview = written(L.pv.scroll, ports.setPreviewScroll(keptScroll));
		} else if (!centerPreview(flat)) return false;
		owedFocus = false;
		keptScroll = -1;
		return true;
	}

	/** Center slide `flat` in the preview (the first at the top, the last at the bottom: the alignment's own rule). */
	function centerPreview(flat: number): boolean {
		const L = pair();
		if (!L || flat < 0 || flat >= L.pv.tops.length) return false;
		const target = Math.max(0, Math.min(centeredAt(L.pv, flat), maxScroll(L.pv)));
		if (Math.abs(target - L.pv.scroll) >= 1) echo.preview = written(L.pv.scroll, ports.setPreviewScroll(target));
		lastCenter = ports.now();
		return true;
	}

	/** Put the editor where the preview says it should be (a click on a slide: the preview stays, the editor comes to it). */
	function alignEditor(): boolean {
		const L = pair();
		const ed = ports.editor();
		if (!L || !ed) return false;
		const target = L.map.toA(L.pv.scroll);
		if (Math.abs(target - L.ed.scroll) >= 1) echo.editor = written(L.ed.scroll, ed.setScroll(target));
		return true;
	}

	const unsubscribe = hub.subscribe(
		(f) => f,
		(f) => {
			seenSeq = f.seq;
			const ol = hub.outline();
			const before = lastFlat;
			if (f.unitIndex >= 0) lastFlat = f.flat;
			if (dead || !ol || f.unitIndex < 0) return;
			if (f.origin === 'editor') caretSlide = f.flat;
			paintBand(f);
			paintMark(f);
			// A click or key that puts the caret in another slide brings that slide to the middle of the preview; the
			// editor stays where it is, under the pointer. Typing does not: a `---` typed mid-sentence is not a request.
			if (ports.editing() && f.origin === 'editor' && f.cause === 'caret' && f.flat !== before && ports.now() - lastEdit > CARET_SCROLL_MS) centerPreview(f.flat);
			// Only in Edit: elsewhere the hub's text is the render's, and its offsets are not the editor's.
			if (!ports.editing()) {
				if (f.origin === 'rail') showPage(f);
				return;
			}
			const ed = ports.editor();
			const ext = deckFrame(ol as Parameters<typeof deckFrame>[0], f.unitIndex, f.part);
			// A pick (map tile, click on a slide) moves the caret; a scroll or a walk step only shows where a pane is.
			const picks = (f.cause === 'nav' || f.cause === 'pick') && f.origin !== 'preview' && f.origin !== 'editor-view' && f.origin !== 'editor';
			if (picks && ed && ext && ports.canPick()) {
				// The alignment places the slide; when it cannot yet (the render has not landed) the editor frames it itself.
				// A click on a slide centers it in the preview first, then brings the editor level with it.
				const aligned = f.origin === 'preview-pick' ? centerPreview(f.flat) && alignEditor() : pair() !== null;
				ed.revealSlide({ from: ext.from, to: lastChar(ext), caret: deckTitleEnd(ol, f.unitIndex, f.part), grab: f.grab, frame: !aligned });
			}
			// A tile asks the preview for an exact move; the editor then follows it through the preview's scroll.
			if (f.origin === 'rail') showPage(f);
		},
		{ equals: (a, b) => a.seq === b.seq },
	);

	/** Send the preview to the focus's page. False when it could not yet (no index, or the host said "not yet"). */
	function showPage(f = hub.get()): boolean {
		const ix = usable();
		const page = ix && f.unitIndex >= 0 ? pageOfFlat(ix, f.flat) : -1;
		if (page < 0) return false;
		ownUntil = ports.now() + MAX_OWN_MS;
		const from = ports.previewScroll();
		const to = ports.show(page, { instant: false });
		ownTrip = typeof to === 'number' ? { from, to } : null;
		return to !== false;
	}

	return {
		edited(text, span) {
			if (!ports.editing()) return;
			lastEdit = ports.now();
			hub.update(text, { span, by: 'editor' });
			// An edit can move a slide's edges (a `---` typed inside it) with no change of focus to say so.
			if (!bandRaf) {
				bandRaf = ports.raf(() => {
					bandRaf = 0;
					if (!dead) paintBand();
				});
			}
		},
		selected(at) {
			if (at.user) lastCaretMove = ports.now();
			hub.report('editor', { head: at.head, anchor: at.anchor, line: at.line, quiet: !at.user });
		},
		rendered(source, getIndex, patched) {
			// A click recorded on one Explore deck means nothing on another.
			if (!ports.editing() && source !== renderedSource) exploreClick = -1;
			renderedSource = source;
			// Outside Edit the render is the text of record: a Playground gallery or a plan walk renders
			// something other than what the editor holds, and the map and the walk speak about that.
			if (!ports.editing()) hub.update(source, { by: 'preview' });
			// A full write: the next document opens at the top, not on the editor's slide, and is not on screen yet.
			if (!patched) {
				awaitingLoad = true;
				awaitingAt = ports.now();
				owed = ports.editing();
			} else awaitingLoad = false;
			const mine = ++epoch;
			const p = getIndex?.();
			if (!p) return;
			p.then((next) => {
				if (dead || mine !== epoch) return;
				index = next;
				indexSource = renderedSource;
				paintBand();
				paintMark();
				if (owed && !awaitingLoad && settleOwed()) owed = false;
			}).catch(() => {});
		},
		remark() {
			if (!dead) paintMark();
		},
		enterExplore() {
			// The caret's slide, not wherever a scroll last put the focus.
			const f = hub.get();
			caretFlat = caretSlide >= 0 ? caretSlide : f.unitIndex >= 0 ? f.flat : -1;
			exploreClick = -1;
			// A realign is Edit's debt (the preview following the caret). Explore lands by its own walk, so one still
			// owed from a quick Edit in between must not be paid here: a frame load in Explore would scroll the preview
			// to the editor's slide in the middle of Explore's landing. `leaveExplore` owes it again on the way back.
			owed = false;
			return caretFlat;
		},
		exploreClicked(page) {
			exploreClick = page;
		},
		leaveExplore() {
			// Edit's preview is about to be written afresh. Until it has loaded, the outgoing document's scroll (still
			// Explore's, at another width) means nothing, and the editor is the one to follow.
			hold = true;
			awaitingAt = ports.now();
			owed = ports.editing();
			const page = exploreClick;
			exploreClick = -1;
			const ix = usable();
			if (page < 0 || !ix) return;
			const flat = flatOfPage(ix, page);
			if (flat >= 0 && flat !== caretFlat) hub.go('preview-pick', { flat, grab: false });
		},
		previewScrolled() {
			landEcho(echo.preview, ports.previewScroll());
			// The reader took the preview from a pick: it is past where the pick was going, or back past where it began.
			// The pick no longer owns the preview, and a load in the next moments must not send it back there. Not for our
			// own write (its echo). A load's re-fit can also clamp the scroll out of the trip, but `onFrameLoad` re-fits and
			// pays the debt (`loaded`) in one task, so the pick has been re-sent before that scroll event arrives.
			if (ownUntil && ownTrip && !isEcho(echo.preview)) {
				const y = ports.previewScroll();
				const { from, to } = ownTrip;
				if (y < Math.min(from, to) - 1 || y > Math.max(from, to) + 1) ownUntil = 0;
			}
			// Only the reader's scrolls say whether the page keeps up: the follower's own echo lands in the same frame.
			if (!isEcho(echo.preview)) noteScroll();
			lastPreviewScroll = ports.now();
			if (ports.active()) lastShownScroll = ports.previewScroll();
			if (!previewRaf) previewRaf = ports.raf(drivenByPreview);
		},
		editorScrolled() {
			landEcho(echo.editor, ports.editor()?.getScroll() ?? NaN);
			if (!isEcho(echo.editor)) noteScroll();
			if (!editorRaf) editorRaf = ports.raf(drivenByEditor);
		},
		picked(page, opts) {
			const ix = usable();
			if (!ix || !ports.active()) return;
			const flat = flatOfPage(ix, page);
			if (flat >= 0) hub.go('preview-pick', { flat, grab: opts.grab });
		},
		loaded() {
			awaitingLoad = false;
			hold = false;
			if (!owed) return false;
			if (settleOwed()) owed = false;
			return true;
		},
		collapsed() {
			keptScroll = lastShownScroll >= 0 ? lastShownScroll : ports.previewScroll();
			keptFlat = hub.get().flat;
		},
		expanded() {
			owed = ports.editing();
			owedFocus = owed;
		},
		pending: () => owed,
		destroy() {
			dead = true;
			unsubscribe();
			if (previewRaf) ports.cancelRaf(previewRaf);
			if (settleRaf) ports.cancelRaf(settleRaf);
			if (editorRaf) ports.cancelRaf(editorRaf);
			if (bandRaf) ports.cancelRaf(bandRaf);
		},
	};
}
