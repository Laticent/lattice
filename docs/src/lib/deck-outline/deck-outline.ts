// THE LATTICE DECK OUTLINER — a slide deck as a Fuoco outline (docs/src/lib/fuoco/outline.ts), read off the deck's one
// Lente `Doc` (engineering/decisions/2026-12-11-lente-deck-state-machine.md §2.2, §10.2; spine slice 1).
//
// A `DeckIndex` is an immutable snapshot of one deck source. Its UNITS are the authored slides (the text between two
// separators, what the editors edit); its PARTS are the RENDERED slides each one becomes (what the engine draws and
// numbers). A unit is one part unless the deck splits on headings, the engine's default, where every second-or-later
// `#`/`##` in a unit starts a new part (lib/core/heading-split-core.js). Counting parts is counting what the PDF counts.
//
// WHERE THE WORK IS. Since spine slice 1 this module owns none of it. The deck model, the separators, the region an
// edit touched and each slide's parts are Lente's Lattice adapter (lib/core/lente-host.mjs), which the CLI reaches too
// (HARD RULE #1); the slide ids, minted, carried through typing and retired, are Lente's (docs/src/lib/lente/doc.ts).
// A `DeckIndex` is the Fuoco view of one `Doc`: the same units, with Fuoco's numeric revision and `partBase` added.
// Fuoco holds the ids as opaque keys (`UnitId`, outline.ts), so Lente's `s<n>~<nonce>` crosses as it is, and a typing
// that removes the focused slide lands where Lente's change record says (`land`, §10.3), not where Fuoco guesses.
//
// WHY THIS EXISTS. Before it, each consumer derived its own answer: the markdown pane re-scanned the whole document per
// caret move, Compose counted ProseMirror nodes, the Playground ran a regex scanner, and none of them saw heading splits
// (#1570). The git history records about nine regressions from those answers disagreeing
// (engineering/decisions/2026-10-15-fuoco-focus-sync.md §3).
//
// INCREMENTAL. `updateDeckIndex(prev, next)` advances the Doc `prev` holds by one `type`: the adapter re-reads the
// slide the edit touched and Lente guesses ids for the slides in that region (three passes, with retirement: a slide
// whose whole content an edit deleted hands its id to no one). Splitting a slide in two keeps the first half's id;
// duplicating a slide gives the copy a new one. Parts are addressed as (unit id, ordinal), since a heading split only
// exists as part of its slide. The test suite holds every incremental result to the full build of the same text.

import { type Change, type Doc, type DocAdapter, pages } from '@laticent/lente';
import { boundaryRulesGeneration } from '../../../../lib/core/boundary-parser.mjs';
import { deriveFromNearest } from '../../../../lib/core/deck-model.mjs';
import { type DeckState, deckSourceStats, latticeDocAdapter, openDeck } from '../../../../lib/core/lente-host.mjs';
import { setBoundaryDeriver } from '../../../../lib/core/slide-boundaries.mjs';
import { type EditSpan, type Kinds, nextRevision, type Outline, type Outliner, partBaseOf, partEnd, partStart, type Unit } from '../fuoco/outline';

// THE EDITORS' BOUNDARY MEMO DERIVES A MISS FROM THE NEAREST MODEL IT HOLDS (engineering/decisions/
// 2026-10-22-segno-deck-pipeline.md §The Studio's readers derive, not parse). Every editor loads this module, the
// Studio at startup and the Playground just after (playground-engine.ts), and nothing else does, so installing here
// reaches exactly the readers that see keystrokes: the outline, the preview's sample (single-slide-render.ts) and the
// slide split (deck-lint.ts), which share this app's one copy of lib/core/slide-boundaries.mjs. The homepage hero
// renders through single-slide-render.ts without this module, so it pays nothing. The lint core (esm/lint.js) holds its
// own copy of the reader by design (tools/build-playground.js, the lint's own boundary parser) and is not reached from here.
setBoundaryDeriver(deriveFromNearest);

/** The part of `@laticent/segno-languages/markdown`'s DeckModel the outline reads (the model of a deck BODY). */
type BodyModel = DeckState['model'];

/** A Lattice deck as a Fuoco outline: units are authored slides (the text between separators),
 *  parts are the rendered slides a unit becomes (heading sections). */
export interface DeckIndex extends Outline {
	/** Length of the front-matter block (and the blank lines after it). */
	readonly bodyStart: number;
	readonly mode: 'rule' | 'headings';
	/** Separator ranges, absolute. Kept so an incremental update can bound its region. */
	readonly seps: readonly { index: number; length: number }[];
	/** The parser rules this was built under (a plugin admission change invalidates it). */
	readonly rulesGeneration: number;
	/** The deck model of the body (`normalizeSourceText` of it), kept so a keystroke updates it instead of parsing. */
	readonly model: BodyModel;
	/** The deck's Lente Doc this index is the view of. Its one writer is whoever advances this index. */
	readonly doc: Doc<DeckState>;
	/** What the `type` that made this index changed (absent on a fresh build): ids, so no reader diffs two outlines. */
	readonly change?: Change;
}

/**
 * Where the caret should land when navigation reveals section `k` of chunk `c`: the start of
 * its first line of CONTENT. A slide's first lines are usually machinery — the
 * `<!-- _class: … -->` directive and its siblings, plus blank lines — and a first keystroke
 * there corrupts the directive (#1288/#1291). Falls back to the section start when the
 * section is nothing but directives.
 *
 * A directive comment opens AND closes on its own line; a multi-line HTML comment is
 * authored content (a speaker note), so it is a landing spot. The body is "any run without
 * `-->`", not `[^>]*`, because a directive may carry inline HTML
 * (`<!-- _footer: <sup>1</sup> -->`); and `<!-- _class: kpi --> trailing text` carries
 * content, so it IS a landing spot. (Moved here from lint.ts `slideEditableOffset`.)
 */
export function deckEditableOffset(ix: Outline, c: number, k = 0): number {
	const src = ix.source;
	const start = partStart(ix, c, k);
	const end = partEnd(ix, c, k);
	let at = start;
	while (at < end) {
		const nl = src.indexOf('\n', at);
		const lineEnd = nl === -1 || nl > end ? end : nl;
		const line = src.slice(at, lineEnd).trim();
		if (line && !/^<!--(?:(?!-->).)*-->$/.test(line)) return at;
		if (nl === -1) break;
		at = nl + 1;
	}
	return start;
}

/** What a deck calls its two levels: an authored slide, and the page each one renders as. */
export const DECK_KINDS: Kinds = { unit: 'slide', part: 'page' };

// ── Building ───────────────────────────────────────────────────────────────────

function view(doc: Doc<DeckState>, rev: number, change?: Change): DeckIndex {
	const st = doc.state;
	const units = doc.units as readonly Unit[];
	return { rev, kinds: DECK_KINDS, source: doc.text, bodyStart: st.bodyStart, mode: st.mode, units, partBase: partBaseOf(units), seps: st.seps, rulesGeneration: st.rulesGeneration, model: st.model, doc, ...(change ? { change } : {}), ...(change?.land !== undefined ? { land: change.land } : {}) };
}

/** Build an index of `source` from nothing: a new Doc, with new ids. `adapter` is the suite's (`makeLatticeDocAdapter`
 *  with a test switch); every product caller leaves it out. */
export function buildDeckIndex(source: string, adapter: DocAdapter<DeckState> = latticeDocAdapter): DeckIndex {
	return view(openDeck(String(source ?? ''), adapter), nextRevision());
}

export interface UpdateOptions {
	span?: EditSpan;
}

/** Counters for tests and the benchmark: how many updates went incremental vs full (the adapter's). */
export const indexStats = deckSourceStats;

/**
 * The index of `next`, reusing everything in `prev` the edit did not touch. Returns `prev`
 * itself when the text is identical, so `===` on snapshots means "same text".
 *
 * `opts.span` is the editor's own account of what changed. A text diff cannot tell typing
 * `---\n\n# B2` after `# B` from typing `B2\n\n---\n\n# ` before `C`: both produce the same
 * string, and the second moves slide C's id onto the new slide. The editor knows which it
 * was, so it says. A span that does not describe the two texts is ignored, never trusted.
 */
export function updateDeckIndex(prev: DeckIndex | null | undefined, next: string, opts?: UpdateOptions): DeckIndex {
	const text = String(next ?? '');
	if (!prev) {
		indexStats.full++;
		return buildDeckIndex(text);
	}
	// Same text under the same parser rules is the same index. A plugin admission change
	// (the host narrowed its block rules) re-splits the SAME text, so it rebuilds.
	if (prev.source === text && prev.rulesGeneration === boundaryRulesGeneration()) return prev;
	const { doc, change } = prev.doc.type(text, opts?.span);
	// The SAME text re-split under new parser rules (a plugin admission change) is the same
	// revision: an editor that fed this text holds this revision, and its next report must not
	// read as stale (found by the checker: caret moves went dead until the next keystroke).
	return view(doc, prev.source === text ? prev.rev : nextRevision(), change);
}

/** How many pages the deck renders from its source (Lente's `pages` view, spine §7): every heading split, hidden slides
 *  left out, a panes slide whole unless `pieces` (the pane rule, studio/pane-pages.ts `paneRule`, which loads on demand)
 *  says where it splits. The count the deck chip and the deck list show; a render's own pages (a measured or structural
 *  split) can add more, which is why the chip says so. Remembered per Doc without `pieces`. */
export function deckPageCount(ix: Pick<DeckIndex, 'doc'>, o: { pieces?: (unitText: string) => number } = {}): number {
	if (o.pieces) return pages(ix.doc, { pieces: o.pieces }).length;
	let n = pageCounts.get(ix.doc);
	if (n === undefined) {
		n = pages(ix.doc).length;
		pageCounts.set(ix.doc, n);
	}
	return n;
}
const pageCounts = new WeakMap<Doc<DeckState>, number>();

/** The Lattice deck outliner, for `createFocusHub({ outliner: deckOutliner })`. */
export const deckOutliner: Outliner<DeckIndex> = {
	update: (prev, text, o) => updateDeckIndex(prev, text, o),
};
