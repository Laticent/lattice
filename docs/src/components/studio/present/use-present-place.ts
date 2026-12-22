/**
 * Where Present stands: the reader view, the slide, the page of a split panes slide and the step of a stepping slide,
 * with the jump that moves the slide and the open transition that lands each showing on the editor's slide. Moved out
 * of PresentOverlay.tsx unchanged (#4277, rank 3), so a change to how Present opens, closes and reopens reads and tests
 * here without the overlay.
 *
 * PresentOverlay stays mounted across close and reopen (StudioShell's `presentEverOpened`) and renders nothing while
 * closed, so this state persists through a close. A fresh showing comes from the open TRANSITION, set during render,
 * never from a mount. The overlay calls this where the block stood. The block has no effects, so no effect reorders;
 * only the order of plain `useState` and `useRef` calls moved, which React keys by position and which stays fixed.
 */
import * as React from 'react';
import { slideSourceHidden } from '../../../../../lib/diagnostics/slice-equivalence-core.mjs';
import type { PresentLens } from '../../../lib/deck-lint';

/** Where Present opens for the editor's current slide `startIndex`: its place among the PRESENTED slides. A hidden
 *  slide (`@meta{hide}`) is not presented, so opening on one lands on the next shown slide, or the last. */
export function presentedStart(slides: string[], startIndex: number): number {
	const shown = slides.filter((s) => !slideSourceHidden(s)).length;
	const before = slides.slice(0, Math.max(0, startIndex)).filter((s) => !slideSourceHidden(s)).length;
	return Math.max(0, Math.min(before, shown - 1));
}

/** Which step of a stepping slide is asked for: a number, `null` at rest, or `{ enter }` for a slide entered before its
 *  walk is known (DeckPreview resolves it with `stepEnter`). */
export type StepAsk = number | null | { enter: 'next' | 'prev' | 'jump' };
/** How the NEXT slide is entered, set by a mover and consumed once the move lands. */
export type EnterHow = null | 'next' | 'jump' | 'rest';

export interface PresentPlaceInputs {
	slides: string[];
	/** The editor's slide, as an index into the authored deck. */
	startIndex: number;
	/** The deck's landing view, already checked eligible (Full otherwise). */
	landingLens: PresentLens;
	/** Every mover of this person's own detaches them from a presentation they follow. Stable. */
	detach: () => void;
	/** Does a move made now keep the deck playing? Stable, and read at move time: the overlay declares its ref further
	 *  down. It may mark the move's entry `rest` as it answers. */
	carryPlay: () => boolean;
}

export function usePresentPlace(open: boolean, { slides, startIndex, landingLens, detach, carryPlay }: PresentPlaceInputs) {
	// Both the initial mount AND every later open transition resolve the landing view — Present is
	// rendered with `open` already true in some hosts (and in tests), so a transition-only hook would
	// never fire and the deck default would be silently ignored on first open.
	const [lens, setLens] = React.useState<PresentLens>(() => landingLens);
	const [idx, setIdxRaw] = React.useState(() => (landingLens === 'full' ? presentedStart(slides, startIndex) : 0));
	// The page of a split panes slide that is shown (see `paneCounts` in the overlay). EVERY move of the
	// slide index — a jump, the rail, the overview, a lens pick, a reopen, autoplay — starts the
	// slide on its first page, so the setter resets it; only the page step (`goNext`/`goPrev`)
	// writes a page, and it goes through `setIdxRaw`. Keyed to the slide's TEXT as well as its
	// index, so an edit or a lens that puts another slide at the same index starts it on page 0.
	const [pageAt, setPageAt] = React.useState({ idx: -1, page: 0, slide: '' });
	// THE STEP CURSOR (engineering/decisions/2026-11-09-steps-as-a-behavior.md §2): which step of a
	// stepping slide (`_build`, `_focusSteps`) is shown, keyed to the slide's index AND text like
	// `pageAt`, so any other move, an edit, or a lens lands the slide at rest. `{ enter }` is a slide
	// entered by next/prev before its walk is known; DeckPreview resolves it with `stepEnter` and
	// reports the walk back through `onSteps`, which is what the movers read.
	const [stepAt, setStepAt] = React.useState<{ idx: number; slide: string; step: StepAsk }>({ idx: -1, slide: '', step: null });
	// How the NEXT slide is entered, set by the mover and consumed once the move lands (the overlay's layout effect): `next`
	// from the Next press, `jump` from everything else (the rail, the overview, Home/End, a lens, opening Present). A
	// jump lands a build at step 0 and a focus walk at rest (stepEnter's `jump`, the owner's D2).
	// A Present that MOUNTS open (some hosts render it only while open) has no open transition to mark, so it starts
	// with its jump pending.
	// 'rest': narrated autoplay moves slide to slide and never walks steps, so it lands every slide at rest, fully shown,
	// as the exported player's `go(i, true)` does. A build entered by autoplay would otherwise sit hidden while its points
	// are read aloud.
	const enterRef = React.useRef<EnterHow>(open ? 'jump' : null);
	const lastPlaceRef = React.useRef<{ clamped: number; cur: string }>({ clamped: -1, cur: '' });
	// A move made while the shown slide's walk is still being measured is queued and replayed once it is known (the
	// overlay's `walkPending`). A jump drops the queue.
	const queuedNavRef = React.useRef<Array<'next' | 'prev'>>([]);
	const setIdx = React.useCallback(
		(next: React.SetStateAction<number>) => {
			detach();
			setPageAt((p) => (p.idx === -1 ? p : { idx: -1, page: 0, slide: '' }));
			// A jump: the slide it lands on is entered by `jump` (a build starts hidden, D2) unless a mover already said
			// how (goNext's `next`). The layout effect sets the entry step before paint.
			queuedNavRef.current = [];
			// A move made while the deck is PLAYING keeps it playing (carryPlay): the new slide lands at rest and
			// speaks after its arrival beat. Pressing Play was the choice of continuous play; only Pause takes it back.
			if (!carryPlay() && !enterRef.current) enterRef.current = 'jump';
			setIdxRaw(next);
		},
		[detach, carryPlay],
	);
	// Start Present on the slide you were editing (full lens), set SYNCHRONOUSLY on the
	// open transition — DURING RENDER, not in an effect — so the first present slide IS
	// the cursor slide. `idx` state persists across open/close (the overlay stays
	// mounted, just returns null when closed), so a plain lazy-init alone wouldn't fix a
	// RE-open; adjusting state during render re-renders before paint, killing the
	// persisted-idx / slide-0 flash — Present's own preview mounts already showing the
	// cursor slide, not slide 0.
	//
	// Under a LANDING view the start slide is the top of THAT VIEW (idx 0), not the cursor: the
	// slide being edited often isn't a member at all, and `idx` indexes the PROJECTED set, so a
	// full-deck cursor position would point at an unrelated slide. Present opened on a landing view
	// is the reader's experience; the author's own position lives in the editor preview.
	const prevOpenRef = React.useRef(open);
	if (open !== prevOpenRef.current) {
		prevOpenRef.current = open;
		if (open) {
			setLens(landingLens);
			// Not `setIdx`: opening is not this person moving, so it must not detach them from a presentation.
			setPageAt((p) => (p.idx === -1 ? p : { idx: -1, page: 0, slide: '' }));
			// Opening Present is a jump onto its first slide, even the same slide as last time (D2).
			enterRef.current = 'jump';
			lastPlaceRef.current = { clamped: -1, cur: '' };
			setStepAt((p) => (p.idx === -1 ? p : { idx: -1, slide: '', step: null }));
			setIdxRaw(landingLens === 'full' ? presentedStart(slides, startIndex) : 0);
		}
	}
	return { lens, setLens, idx, setIdx, setIdxRaw, pageAt, setPageAt, stepAt, setStepAt, enterRef, lastPlaceRef, queuedNavRef };
}
