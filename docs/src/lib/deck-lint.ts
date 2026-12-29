// Pure, DOM-free helpers shared by the shell and its tests — so the splitting and
// the "unknown component" detection (the engine of the inline-validation badge)
// are property-testable without rendering anything.

import { type LensRegistry, lensPairs } from '@/lib/lente-host';
import { slideClassDirectives } from '../../../lib/core/class-directive-scan.mjs';
import { writtenSlideSpans } from '../../../lib/core/lente-host.mjs';
import { parsePaneMarker } from '../../../lib/core/meta-door.mjs';
import { slideTitles } from '../../../lib/core/slide-title.mjs';
import type { TitleRun } from '../../../lib/core/title-runs.mjs';
import { slideSourceHidden } from '../../../lib/diagnostics/slice-equivalence-core.mjs';
import { slideMemo } from './slide-memo';

// WHERE A SLIDE BEGINS — asked of Lente, the one cutter.
//
// This used to cut the body itself, first with a `\r?\n-{3,}\r?\n` scan (blind to `***`, `- - -`, an indented `---`,
// and fooled by a setext `Interlude` over `---`), then off the kernel's separators. Both slide lists are now Lente's
// written view (`writtenSlideSpans`, lib/core/lente-host.mjs): the units its adapter cuts for the outline, the pages and
// the export, so the rail, the lint, the coach and the chat cannot count a slide list the renderer does not have
// (engineering/decisions/2026-12-21-lente-code-complete-plan.md, PR 3).
//
// FRONT MATTER IS THE CALLER'S TO STRIP, and every caller does (`splitSlides(stripFrontMatter(src))`). This used to strip
// it a SECOND time, which was harmless until a body opened with a separator: then `---\n\n# A\n\n---\n` read as front
// matter, two slides read as one (the Fuoco checker, engineering/decisions/2026-10-15-fuoco-focus-sync.md §11). So the
// text is read as a body (`{ body: true }`), once.

/**
 * Split a deck BODY (front matter already stripped) into trimmed slide chunks, one per written slide. An EMPTY chunk is
 * a slide: `# A\n\n---\n\n---\n\n# C` renders three, and a trailing `---` renders a blank last slide. Only a blank
 * FIRST chunk is dropped, because the engine drops it too. A first chunk holding only a link reference definition is
 * KEPT: it renders nothing, but every caller that rejoins this list (deck-ops.ts, Compose) would otherwise delete it,
 * and with it every link that uses it. An empty body is no slides.
 */
export function splitSlides(src: string): string[] {
	const text = String(src ?? '');
	return writtenSlideSpans(text, { body: true }).map((r) => text.slice(r.start, r.to));
}

/**
 * Where each slide `splitSlides` returns sits in `src`: `[from, to)` of its TRIMMED text, so `src.slice(from, to)` is
 * exactly `splitSlides(src)[i]`. An edit to one slide splices this range and leaves every other byte of the deck alone
 * (deck-ops.ts `replaceSlide`).
 */
export function slideRanges(src: string): Array<{ from: number; to: number }> {
	return writtenSlideSpans(String(src ?? ''), { body: true }).map((r) => ({ from: r.start, to: r.to }));
}

// WHICH `_class` GOVERNS A SLIDE — asked of the ONE module that already knows.
//
// This used to be a regex here, and it was wrong twice in opposite directions. Unanchored,
// it matched a `_class:` comment anywhere on any line, so a stray character after the `-->`
// left the rail naming a layout the engine ignores. Anchoring it to column 0 then lost
// every CONTAINER-PREFIXED directive — and `lib/core/class-directive-scan.mjs` had already
// learned that exact lesson and written it down: markdown-it opens the `html_block` INSIDE
// the container, so `- <!-- … -->`, `> <!-- … -->` and `1. <!-- … -->` all render the class.
// Re-verified against `render()` on 2026-09-05: all three emit `kpi form`, as does a running
// global `<!-- class: kpi -->`, while a TAB-indented directive is an indented code block and
// emits `content form`.
//
// So this delegates (HARD RULE #1, #15). The kernel resolves spot directives, running
// globals, container prefixes, fences and the engine's own line geometry — none of which a
// regex here can carry without becoming a fifth copy of a parser that already exists.

/** The LAYOUT of a `_class` payload — its first token, tolerating trailing modifiers
 *  (`kpi dark scale-xl` → `kpi`). A pane layout (`columns ratio-60-40`, `rows`) names no layout:
 *  its panes do (lib/core/pane-spec.js `classLayout`). */
function layoutOf(payload: string): string {
	const first = String(payload ?? '').trim().split(/\s+/)[0] ?? '';
	return first === 'columns' || first === 'rows' ? '' : first;
}

/**
 * The `_class` layout names used in the source, in document order.
 *
 * ONE ENTRY PER DIRECTIVE LINE, not per slide. The kernel answers "what governs this
 * chunk?", so a running global resolves onto every slide below it — and counting that once
 * per slide would multiply a single typo into an issue count of five. Deduping on the
 * winning directive's own line collapses it back to the literal directives an author wrote,
 * which is what this function has always returned and what `issues` counts.
 */
export function usedLayouts(src: string): string[] {
	const seen = new Set<number>();
	const out: string[] = [];
	for (const d of slideClassDirectives(String(src ?? ''))) {
		if (!d?.payload || seen.has(d.line)) continue;
		seen.add(d.line);
		const name = layoutOf(d.payload);
		if (name) out.push(name);
	}
	return out;
}

/** Layout names used in the source that are NOT in the known set. */
export function unknownLayouts(src: string, known: Iterable<string>): string[] {
	const set = new Set(known);
	return usedLayouts(src).filter((n) => !set.has(n));
}

/** How many lines of `src` are a pane marker alone on its line, in any spelling: `_pane:`, the `pane:` alias, a record
 *  naming a pane. A record wrapped over several lines is not counted; the rail then labels the slide by its class. */
function paneMarkerLines(src: string): number {
	let n = 0;
	// A cheap shape test before the reader: a whole one-line comment that mentions a pane. String checks, not a
	// `<!--…-->` pattern: parsePaneMarker decides, and this only skips lines that cannot be a marker.
	for (const line of src.split('\n')) if (line.startsWith('<!--') && line.endsWith('-->') && /pane/i.test(line) && parsePaneMarker(line)?.pane) n++;
	return n;
}

/** The layout label for a single slide — the class the ENGINE would apply to it, or
 *  `content` for a bare-Markdown slide (the default layout, named as Source names it). Drives the slide-navigator chips.
 *
 *  THE LAST directive, not the first, because that is what the engine applies — measured:
 *  `<!-- _class: big-number -->` … `<!-- _class: stats -->` on one slide renders `stats
 *  form`. Not an exotic input: it is exactly what deleting a `---` to merge two slides
 *  leaves behind, after which the rail used to name the slide that had just been absorbed.
 *  The kernel resolves it; this only picks the layout out of the payload. */
export function slideClass(slideSrc: string): string {
	const src = String(slideSrc ?? '');
	const found = slideClassDirectives(src).filter((d) => d?.payload);
	// A panes slide (lib/core/pane-spec.js) is two layouts, neither of them the slide's: its
	// `_class` names a `columns` / `rows` layout, or it carries two pane markers. A marker is one comment alone on its
	// line, in any spelling (`_pane:`, a record `{pane="…"}`), read by lib/core/meta-door.mjs `parsePaneMarker`.
	const panes = paneMarkerLines(src) >= 2;
	if (found.length) {
		const payload = found[found.length - 1].payload;
		if (/(?:^|\s)(?:columns|rows)(?:\s|$)/.test(payload)) return 'panes';
		return layoutOf(payload) || (panes ? 'panes' : 'content');
	}
	return panes ? 'panes' : 'content';
}

// A slide's text as the class scan needs it (see `slideClasses`): '.' when it holds no comment, else the text with each long
// base64 payload cut to a marker. A scan with `indexOf`, not a regex: `/;base64,[A-Za-z0-9+/=]{1024,}/g` took 316 ms over a
// 60 MB deck of phone photos (the checker on #3239), where this takes a pass over the payload's characters once per text.
/** Characters `slideClasses` has read to cut payloads: a count of work a test asserts on (HARD RULE #32), never a timing. */
export const slideClassesStats = { charsCut: 0 };
const B64 = new Uint8Array(128);
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=') B64[c.charCodeAt(0)] = 1;
function leanSlide(text: string): string {
	if (!text.includes('<!--')) return '.';
	slideClassesStats.charsCut += text.length;
	const head = ';base64,';
	let out = '';
	let from = 0;
	for (let at = text.indexOf(head); at >= 0; at = text.indexOf(head, at + 1)) {
		const start = at + head.length;
		let end = start;
		while (end < text.length && B64[text.charCodeAt(end)] === 1) end++;
		if (end - start >= 1024) {
			out += `${text.slice(from, start)}x`;
			from = end;
		}
		at = end - 1;
	}
	return from ? out + text.slice(from) : text;
}
// Remembered per slide text, for the last deck asked about: `includes` alone would read a photo slide's megabytes again on
// every keystroke. The rail and the map ask about the same deck, so neither drops the other's.
const leanSlides = slideMemo(leanSlide);

/** Is a `---` block hidden, by its text: one memory for the slide strip and the slide map. Only one of them is on screen at a
 *  time, over the same slides, so opening the map reads no slide again: about 45 ms for each one with a phone photo. */
export const hiddenBlocks = slideMemo(slideSourceHidden);

/**
 * `slideClass` for every engine slide of a deck at once, in order: `texts` are the slides' texts (a `---` slide's heading parts
 * each count as one). A slide with no class comment of its own takes the running `<!-- class: … -->` from the slides before it,
 * as the engine does; `slideClass` on one slide's text alone cannot see that, and the strip and the map labelled such a slide
 * `text` (PR #3239). The parts are joined on `---`, so the class-directive kernel resolves the running class across them
 * exactly as it does across `---` slides; if that ever cuts them differently, each is read on its own.
 */
export function slideClasses(texts: readonly string[]): string[] {
	if (texts.length < 2) return texts.map((t) => slideClass(t));
	// Only a slide with a comment can set a class; the others stand in as one character, and a pasted photo's base64 is cut
	// short, so a deck of phone photos is not scanned whole on every keystroke. Kept per slide text, so a keystroke re-cuts
	// only the slide it touched.
	const pass = leanSlides.pass();
	const lean = texts.map(pass.get);
	pass.done();
	const dirs = slideClassDirectives(lean.join('\n\n---\n\n'));
	if (dirs.length !== texts.length) return texts.map((t) => slideClass(t));
	return texts.map((t, i) => {
		const payload = dirs[i]?.payload ?? '';
		const panes = paneMarkerLines(t) >= 2;
		if (!payload) return panes ? 'panes' : 'content';
		if (/(?:^|\s)(?:columns|rows)(?:\s|$)/.test(payload)) return 'panes';
		return layoutOf(payload) || (panes ? 'panes' : 'content');
	});
}

/** A slide's title as every reader names it: Lente's own rule (lib/core/slide-title.mjs `slideTitles`), the first
 *  heading above the panes outside comments and fences, else the record's `title=`, with link, code and emphasis marks
 *  stripped. Empty string when it has none; the caller falls back to "Slide N". */
export function slideTitle(slideSrc: string): string {
	return slideTitles(String(slideSrc ?? '')).title ?? '';
}

/** A slide's title in both its forms (engineering/decisions/2026-12-20-title-text-and-runs.md): `text`, the plain words
 *  `slideTitle` returns, for every string field; `runs`, the same words with their marks, for `TitleRuns` to draw. One
 *  read of the slide; empty when it has none. */
export function slideTitleForms(slideSrc: string): { text: string; runs: readonly TitleRun[] } {
	const t = slideTitles(String(slideSrc ?? ''));
	return { text: t.title ?? '', runs: t.title ? (t.runs ?? []) : [] };
}

// The caret ↔ slide locators (`slideIndexAt`, `slideStartOffset`, `slideEditableOffset`) that
// lived here moved into the slide index, docs/src/lib/deck-outline/deck-outline.ts (`unitAt`,
// `partStart`, `deckEditableOffset`), which every pane now shares. Their history — the
// front-matter and empty-chunk defects, the blank-line gap — is pinned by the cases in
// lint.test.ts and slide-sync.test.ts, which now run against the index.

/** A reader-lens id. Any string so a deck-defined `lenses:` registry (projected by @laticent/lente)
 *  can name its own lenses. `full` is always the identity; every other id is a registry (tag-driven,
 *  author-approved) lens. The old author-blind `exec`/`onepager` heuristics are RETIRED. */
export type PresentLens = string;

/** The slides to present under a reader lens, EACH PAIRED with its original 0-based deck index (the
 *  author's slide order) — so a filtered/reordered lens still maps every shown slide back to the number
 *  the author wrote. Pure; always non-empty for a
 *  non-empty deck under `full` (falls back to the full deck for an unknown lens rather than nothing).
 *
 *  Projection source: when `registry` defines `lens`, the deterministic, tag-driven @laticent/lente
 *  read path (`lensPairs`) owns it. `full` (or an unknown lens with no registry entry) is the whole deck. */
export function presentationPairs(slides: string[], lens: PresentLens, registry?: LensRegistry): Array<{ slide: string; index: number }> {
	const all = (Array.isArray(slides) ? slides : [])
		.map((slide, index) => ({ slide, index })) // index = ORIGINAL author position (survives the lens filter)
		// A slide the author HID (`<!-- hide -->`) is never presented, under any lens (engineering/decisions/
		// 2026-11-06-hidden-slides.md). Filtered first, so a lens never brings one back.
		.filter((p) => typeof p.slide === 'string' && !slideSourceHidden(p.slide));
	if (lens === 'full' || all.length === 0) return all;
	// Registry (tag-driven) lens → the library projects it deterministically from approved tags.
	// HONEST projection: an empty lens returns an EMPTY set, NOT the whole deck — a fail-OPEN fallback
	// to `all` would show a scoped reader everything the author kept out of that view, on the one
	// path where nobody vetted the result. (Not a confidentiality claim: client-side projection hides,
	// it does not withhold — design §6.3 as corrected 2026-07-18.) The
	// reader path (PresentOverlay) gates through lensEligibility and renders an explicit "unavailable"
	// state; the author preview shows the real (possibly empty) membership.
	if (registry?.lenses.some((l) => l.id === lens && l.id !== 'full')) {
		return lensPairs(slides, registry, lens).filter((p) => !slideSourceHidden(p.slide));
	}
	return all; // unknown lens with no registry entry → safe fallback to the whole deck
}

/** The slides to present under a reader lens (plan §17: "meet the reader where
 *  they are"). Pure; always non-empty when given a non-empty deck (falls back to the
 *  full deck rather than nothing). */
export function presentationSet(slides: string[], lens: PresentLens, registry?: LensRegistry): string[] {
	return presentationPairs(slides, lens, registry).map((p) => p.slide);
}

/** The ORIGINAL 0-based deck index of each slide in `presentationSet(slides, lens)`,
 *  positionally aligned: `presentationIndices(...)[i]` is the author slide index of the
 *  i-th presented slide, under ANY lens, not just `full`. */
export function presentationIndices(slides: string[], lens: PresentLens, registry?: LensRegistry): number[] {
	return presentationPairs(slides, lens, registry).map((p) => p.index);
}

// NOTE: the toy `scoreDeck` heuristic (a 3-check 0–10 score) was DELETED here — the
// Studio Coach now renders the engine's REAL scorecard (`scorecard.scoreDeck` over
// lint + review findings) via coach/coach-core.ts, so there is one deck assessment,
// not two that drift (HARD RULE #1; succession doc §2.1).
