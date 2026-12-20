import * as React from 'react';
import { buildDeckIndex, type DeckIndex } from '@/lib/deck-outline';
import { deckEdit } from '@/lib/deck-slots.mjs';

/** The slot writer, for the lazy writers that edit several slides at once (outside-review.ts): taken through this eager
 *  module, so the slot editor stays one chunk with it instead of splitting out (check:route-budget). */
export { deckEdit };

import { unitText } from '@/lib/fuoco/outline';
import { slideSourceHidden } from '../../../../lib/diagnostics/slice-equivalence-core.mjs';

// The deck-ops READ side, and the one editor write: what the strip, the map and the preview bar paint from, loaded at
// startup. The structural WRITES (add, duplicate, delete, move, hide, show) live in ./deck-apply, loaded on the click:
// they run through Lente's `applyOps` (engineering/decisions/2026-11-28-slide-spine-on-segno.md §5), exact or refused,
// and the planner and the writer would cost the Studio's startup JavaScript about 4.7 KB gzip (docs/route-budget.json).
//
// `replaceSlide` stays here because a dozen synchronous editor paths (a lens tag, a drawer edit, a photo fix) rewrite one
// slide's body. It is an editor write, like typing: it uses the same slot writer the applier does
// (docs/src/lib/deck-slots.mjs `deckEdit`), so every other byte of the deck comes back as it was, and it changes nothing
// for an index the deck does not have.

/** Default body for a freshly-added slide. */
export const NEW_SLIDE = '<!-- @meta{content} -->\n\n## New slide\n\nReplace this with your point.';

/** The canonical slide separator. Exported because the previews reassemble a viewed slide LIST back into a
 *  deck document too (they render the deck for context and display one slide, so the engine's page number
 *  is true), and that document must split back into the same slides the engine and the rail see. It is
 *  also the separator an op writes into a deck that has none of its own to copy. */
export const SLIDE_SEP = '\n\n---\n\n';

/** What an op returns: the new source, the written slide the caller should make active, and `moved`: for each old
 *  slide, its index in the new deck, or -1 if the op removed it. */
export type DeckOpResult = { source: string; active: number; moved?: number[] };

export const identity = (n: number) => Array.from({ length: n }, (_, k) => k);

/** Replace written slide `index`'s body in place (after editing its speaker note, a lens tag, a drawer setting). The
 *  body keeps its first line's indent: a slide that opens with indented code stays code. An index the deck does not
 *  have changes nothing (it used to rewrite the last slide). */
export function replaceSlide(source: string, index: number, body: string): DeckOpResult {
	const units = buildDeckIndex(source).units;
	const n = units.length;
	if (!Number.isInteger(index) || index < 0 || index >= n) return { source, active: Math.max(0, Math.min(Math.trunc(index) || 0, n - 1)), moved: identity(n) };
	const e = deckEdit({ text: source, units });
	e.replace(index, body);
	return { source: e.text(), active: index, moved: identity(n) };
}

// ── RENDERED slides (2026-10-27-slide-structure-strip.md §6) ───────────────────────────────────────────────────────────
// Under `split: headings` one block renders as several slides, and the strip shows those slides. These read the deck in
// those terms; ./deck-apply cuts a block at a slide's heading before an op on that slide.

/** A rendered slide: part `part` of block `unit` (0 when the block is not split). */
export type SlideAt = { unit: number; part: number };

/** The rendered slide after `s` (`dir` 1) or before it (`dir` -1), across blocks; null at either end of the deck. */
export function slideNext(source: string, s: SlideAt, dir: -1 | 1): SlideAt | null {
	const units = buildDeckIndex(source).units;
	const u = units[s.unit];
	if (!u) return null;
	if (dir > 0) return s.part + 1 < u.parts.length ? { unit: s.unit, part: s.part + 1 } : s.unit + 1 < units.length ? { unit: s.unit + 1, part: 0 } : null;
	return s.part > 0 ? { unit: s.unit, part: s.part - 1 } : s.unit > 0 ? { unit: s.unit - 1, part: units[s.unit - 1].parts.length - 1 } : null;
}

/** How many slides the deck renders: every block's parts. */
export function renderedCount(source: string): number {
	return buildDeckIndex(source).units.reduce((n, u) => n + u.parts.length, 0);
}

/** Where rendered slide `s` sits among the deck's rendered slides, 0-based; -1 for a slide the deck does not have. */
export function flatOfSlide(source: string, s: SlideAt): number {
	const units = buildDeckIndex(source).units;
	if (!units[s.unit] || s.part < 0 || s.part >= units[s.unit].parts.length) return -1;
	return units.slice(0, s.unit).reduce((n, u) => n + u.parts.length, 0) + s.part;
}

/** The rendered slide at flat position `f`, 0-based across blocks; null past either end. */
export function slideAtFlat(source: string, f: number): SlideAt | null {
	if (!Number.isInteger(f) || f < 0) return null;
	let n = f;
	for (const [unit, u] of buildDeckIndex(source).units.entries()) {
		if (n < u.parts.length) return { unit, part: n };
		n -= u.parts.length;
	}
	return null;
}

/**
 * What a delete of one block takes, in words a confirm can show (2026-10-27-slide-structure-strip.md §12
 * item 2): its title, and how many rendered slides go with it. A block whose headings split it renders as
 * several slides, and deleting it takes all of them; the confirm says so instead of "slide 4".
 */
export function deleteTargetName(title: string, slides: number): string {
	const t = title.trim();
	const named = t ? `“${t.length > 40 ? `${t.slice(0, 39).trimEnd()}…` : t}”` : '';
	if (slides > 1) return named ? `${named} (${slides} slides)` : `these ${slides} slides`;
	return named || 'this slide';
}

/** How many authored slides (blocks) the deck holds, as the ops count them. */
export function slideCount(source: string): number {
	return buildDeckIndex(source).units.length;
}

// ── Hidden slides (engineering/decisions/2026-11-06-hidden-slides.md) ─────────────────────────────────────────────────
// The READ stays here, because the strip, the map and the preview bar paint from it. The WRITE (Hide Slide / Show
// Slide) is an op in ./deck-apply, loaded on the click.

/** Is rendered slide `s` hidden? Hiding belongs to the `---` block (a heading-split part shares its block's state, as the
 *  engine renders it), so this reads block `s.unit`. Pass the deck index the caller holds (`ix`): its OWN text is read,
 *  never `source` sliced at its offsets, which may be a render behind (the checker's finding). */
export function isHiddenAt(source: string, s: SlideAt, ix: DeckIndex = buildDeckIndex(source)): boolean {
	return slideSourceHidden(unitText(ix, s.unit));
}

/**
 * The page map module (`./pane-pages`), loaded only once a deck may hold a pane slide (`wanted`, from
 * ./pane-probe `mayHavePaneSlides`), and null until then. It stays out of the eager bundle
 * (docs/route-budget.json). Never the lint core: pane-pages reads the split rule from its own small module
 * (lib/authoring/pane-split.mjs). Loading the core here put its 256 KB on the main thread at every panes deck's
 * boot, the welcome deck's included (engineering/decisions/2026-12-19-studio-lighthouse.md, task 4).
 *
 * `retryKey`: a failed load (a network blip, a chunk a deploy rotated away) is tried again when it changes,
 * not left null for the rest of the session. The Studio passes the deck id; Present has none to pass.
 *
 * It lives in this eager module, which both StudioShell and PresentOverlay import, so it adds no chunk of its own: as a
 * file of its own it split out a shared chunk and cost the Studio 300 eager bytes (check:route-budget). Not in
 * ./pane-probe, which pane-pages imports: that made a cycle.
 */
export function usePanePages(wanted: boolean, retryKey?: unknown): typeof import('./pane-pages') | null {
	const [mod, setMod] = React.useState<typeof import('./pane-pages') | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `retryKey` is a retry trigger, not a value the body reads.
	React.useEffect(() => {
		if (!wanted || mod) return;
		let live = true;
		import('./pane-pages').then((m) => { if (live) setMod(m); }).catch(() => {});
		return () => { live = false; };
	}, [wanted, mod, retryKey]);
	return mod;
}
