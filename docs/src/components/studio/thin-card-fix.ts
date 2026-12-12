import type { Diagnostic } from '@codemirror/lint';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { buildDeckIndex } from '@/lib/deck-outline';
import { flatPart, partAt, partStart, partText, unitAt } from '@/lib/fuoco/outline';
import { describe, SOLID, TEXT_FLOOR } from '../../../../lib/core/photo-contrast.mjs';
import { slideRanges, splitSlides } from '../../lib/deck-lint';
import { deckPlacingClasses } from '../../lib/deck-placing-classes';
import { stripFrontMatter } from '../../lib/front-matter';
import { slidePlacingAt } from '../../lib/slide-carried';
import { canEditClass, getClassTokens } from '../../lib/slide-directives';
import { photosAt } from './card-ink-pick';
import { cachedFix, cardOf } from './photo-ink-read';
import { applyFixToSlide, cardPolicy, type Fix, fixLabel, type PhotoVerdict, readVerdict } from './photo-verdict';

// The editor's view of the photo verdict (photo-verdict.ts), the one answer the Coach shows too:
//   - the `thin-card-no-ink` tooltip: lint's warning is instant and knows nothing about the picture; the tooltip then
//     shows the verdict's ONE fix (the ink that reads, or a solid card), and once the slide is measured, the Coach's
//     own message;
//   - the measured `photo-contrast` underline (`photoDiagnostic`): text on a photo under 4.5:1 on the slide on screen,
//     where lint flags nothing (a statement, a card that already names an ink), with the same message and button as
//     the Coach's finding.
// Both buttons make the verdict's edit (`applyFix`), so a fix means the same thing wherever it is clicked. Loaded when
// a photo warning is linted or measured, never on the shell's path.

/** What the editor knows about the slide on screen: its index, the heading part on screen when the `---` slide splits on
 *  its headings (0 otherwise), and its measured verdict (StudioShell, `measuredPhoto`). */
export type MeasuredPhoto = { slideIndex: number; part?: number; verdict: PhotoVerdict } | null;

/**
 * The deck with `fix` applied to slide `slideIndex` (0-based, front matter not counted), or null when that slide cannot
 * take it: no such slide, a `_class` the Studio cannot edit, or nothing would change. Only that slide's text changes
 * (deck-ops.ts `replaceSlide`).
 */
export function applyFixAt(source: string, slideIndex: number, fix: Fix, part = 0): string | null {
	// The heading part's own class takes the fix, keeping a class it only inherits (photo-verdict.ts `applyFixToSlide`).
	return applyFixToSlide(source, slideIndex, part, fix);
}

/** The deck with `image-card-<ink>` set on slide `slideIndex`, or null (see `applyFixAt`). */
export function addCardInk(source: string, slideIndex: number, ink: 'light' | 'dark'): string | null {
	return applyFixAt(source, slideIndex, `image-card-${ink}`);
}

/**
 * Apply a whole new document as the ONE span that changed. Replacing the whole document maps the caret to its end, so the
 * preview would follow it to the last slide (the jump engineering/gotchas/studio-playground.md describes); a minimal span
 * keeps the caret where it was.
 */
export function applyAsSpan(v: EditorView, next: string): void {
	const old = v.state.doc.toString();
	let p = 0;
	const max = Math.min(old.length, next.length);
	while (p < max && old.charCodeAt(p) === next.charCodeAt(p)) p++;
	let s = 0;
	while (s < max - p && old.charCodeAt(old.length - 1 - s) === next.charCodeAt(next.length - 1 - s)) s++;
	v.dispatch({ changes: { from: p, to: old.length - s, insert: next.slice(p, next.length - s) } });
}

type Handles = { slideOf: () => number; partOf: () => number; source: () => string; onApply: (next: string) => void; onScreen: () => boolean; measured: () => MeasuredPhoto };

/** The text a photo check reads for heading part `part` of slide `slideIndex`, the engine slide it is, and where it starts in
 *  the deck (so what it inherits is read at its own place, not by finding its text). */
function photoTarget(source: string, slideIndex: number, part: number): { chunk: string; section: number; at: number | undefined } {
	const ix = buildDeckIndex(source);
	const unit = ix.units[slideIndex];
	if (!unit) return { chunk: splitSlides(stripFrontMatter(source))[slideIndex] ?? '', section: slideIndex, at: undefined };
	const k = unit.parts.length > 1 ? Math.max(0, Math.min(part, unit.parts.length - 1)) : 0;
	return { chunk: unit.parts.length > 1 ? partText(ix, slideIndex, k) : (splitSlides(stripFrontMatter(source))[slideIndex] ?? ''), section: flatPart(ix, slideIndex, k), at: partStart(ix, slideIndex, k) };
}

/** One fix button, in CodeMirror's own action style, that keeps focus (and the caret) in the editor as its buttons do. */
function fixButton(label: string, edit: () => string | null, apply: (next: string) => void): HTMLButtonElement {
	const b = document.createElement('button');
	b.type = 'button';
	b.className = 'cm-diagnosticAction';
	b.textContent = label;
	b.setAttribute('aria-label', `Action: ${label}`);
	b.onmousedown = (e) => e.preventDefault();
	b.onclick = () => {
		const next = edit();
		if (next != null) apply(next);
	};
	return b;
}

/** The measured verdict for slide `slideIndex`, when the slide on screen is that slide and has been read. */
function measuredFor(h: Handles, slideIndex: number): PhotoVerdict | null {
	const m = h.measured();
	return m && m.slideIndex === slideIndex && (m.part ?? 0) === h.partOf() ? m.verdict : null;
}

/**
 * The tooltip body for a photo warning: a message, then ONE fix, filled in place.
 *   - the slide on screen already measured: the verdict's message and fix, on the first frame;
 *   - a fix already found for this photo (kept in the browser): that fix at once, upgraded if the measured read differs;
 *   - otherwise a disabled "Checking the photo…" pill while the verdict is read, replaced by the fix in the same row.
 * When the photo cannot be read, a full-bleed's fix is a solid card, which always reads, with a short note saying why.
 * The row is one line from the first frame (the note truncates rather than wraps), so the tooltip opens at its final
 * size: an earlier row that started empty grew when the fix arrived, and CodeMirror then moved the tooltip.
 * The message is sized for its final words too: when the measured verdict can still replace lint's words while the
 * tooltip is open, the message reserves the height of the longest words either can say (`reserveMessage`).
 */
/** The longest message a measured verdict can say, one per fix it can name (the kernel's `describe`, at its widest
 *  numbers). Live reads only: the watch below takes a measured verdict, never an estimate. */
const LONGEST_MEASURED: readonly string[] = (['image-card-light', 'image-card-dark', 'light', 'dark', SOLID, null] as const).map((fix) =>
	describe({ ratio: 88.8, atMost: true, floor: TEXT_FLOOR, fix, fixRatio: 88.8 }),
);

/**
 * Make `text` one grid cell that holds `message` and room for every message the measured verdict can swap in, so the
 * swap never changes its height. Before this the message opened as lint's words, the verdict's shorter words replaced
 * them, the tooltip shrank by a line and CodeMirror moved it 21 px under the reader's finger (F10, the webkit-phone
 * flake on photo-contrast-coach.spec.ts). The cost is blank space under shorter words while this tooltip stays open;
 * the next open is measured and sized to its words.
 */
function reserveMessage(text: HTMLElement, message: string): HTMLElement {
	text.textContent = '';
	text.style.display = 'grid';
	const shown = document.createElement('div');
	shown.style.gridArea = '1 / 1';
	shown.textContent = message;
	for (const words of [message, ...LONGEST_MEASURED]) {
		// The words ride in an attribute and the theme draws them (lint-theme.js `.cm-ink-sizer`), so they hold room without
		// joining the tooltip's text: a reader's copy, a screen reader and a test read only the words shown.
		const sizer = document.createElement('div');
		sizer.className = 'cm-ink-sizer';
		sizer.style.gridArea = '1 / 1';
		sizer.style.visibility = 'hidden';
		sizer.setAttribute('aria-hidden', 'true');
		sizer.dataset.words = words;
		text.append(sizer);
	}
	text.append(shown);
	return shown;
}

export function inkFixNode(message: string, h: Handles): HTMLElement {
	const root = document.createElement('div');
	const text = document.createElement('div');
	const row = document.createElement('div');
	row.style.display = 'flex';
	row.style.alignItems = 'center';
	row.style.gap = '0.5em';
	row.style.minWidth = '0';
	// The pill turns into the fix in place; say so to a screen reader too.
	row.setAttribute('aria-live', 'polite');
	root.append(text, row);

	const note = (words: string) => {
		const n = document.createElement('span');
		n.textContent = words;
		n.style.opacity = '0.7';
		n.style.whiteSpace = 'nowrap';
		n.style.overflow = 'hidden';
		n.style.textOverflow = 'ellipsis';
		n.style.minWidth = '0';
		row.append(n);
	};
	const show = (v: { fix: Fix | null; src: 'live' | 'estimate' } | null) => {
		row.textContent = '';
		const chunkNow = photoTarget(h.source(), h.slideOf(), h.partOf()).chunk;
		// No answer: a solid card, which always reads, where it does (a full-bleed; a statement's scrim fades out under its words).
		const fix = v ? v.fix : cardPolicy(chunkNow, h.source()).solidReads ? 'solid' : null;
		// A `_class` the Studio cannot edit takes no fix (the Coach hides its button there too): a button that does nothing on
		// click is worse than none.
		if (fix && canEditClass(chunkNow)) row.append(fixButton(fixLabel(fix), () => applyFixAt(h.source(), h.slideOf(), fix, h.partOf()), h.onApply));
		if (!v) note('Could not read this photo.');
		else if (!v.fix) note('No fix here clears it.');
		else if (v.fix === 'solid') note('No ink reads on this photo.');
		else if (v.src === 'estimate') note('Estimated from the photo file.');
	};

	const slideIndex = h.slideOf();
	const measured = measuredFor(h, slideIndex);
	// The measured message is the Coach's, word for word.
	text.textContent = measured?.low ? measured.message : message;
	if (measured) {
		show(measured);
		return root;
	}
	// Opened before this slide was measured: when the measured verdict lands, this tooltip takes it, words and button, so it
	// never goes on saying something other than the Coach while it stays open. The words change in a message already sized
	// for them (`reserveMessage`), so the tooltip neither resizes nor moves. Whether the slide is on screen NOW does not
	// matter: a tap on another slide's warning opens the tooltip before the caret's move reaches the preview, and the
	// preview then draws and measures this slide (the owner's iPhone, 2026-12-12: the estimate stayed on screen).
	let settled = false;
	{
		const words = reserveMessage(text, text.textContent ?? message);
		// As long as the tooltip is open, however late: a phone reads the photo far slower than a desktop, and on the owner's
		// iPhone a watch that gave up after ten seconds left lint's words on screen beside the Coach's finding (2026-12-12).
		// It stops when the verdict lands or the tooltip closes.
		const watch = setInterval(() => {
			const m = measuredFor(h, slideIndex);
			if (m || !root.isConnected) clearInterval(watch);
			if (!m || !root.isConnected) return;
			settled = true;
			words.textContent = m.low ? m.message : message;
			show(m);
		}, 200);
	}
	const showRead = (v: { fix: Fix | null; src: 'live' | 'estimate' } | null) => {
		if (!settled) show(v);
	};
	const { chunk, section, at } = photoTarget(h.source(), slideIndex, h.partOf());
	const card = cardOf(chunk, h.source(), at);
	const kept = card.ref ? cachedFix({ ...card, ref: card.ref }) : undefined;
	if (kept) {
		show({ fix: kept.fix, src: kept.src });
		// A kept answer shows at once; when the preview shows this slide, the measured read replaces it, and the button
		// changes only if the measured fix differs.
		if (h.onScreen())
			void readVerdict(chunk, h.source(), slideIndex, true, false, section, at).then((v) => {
				if (v && v.fix !== kept.fix) showRead(v);
			}, () => {});
		return root;
	}
	const checking = document.createElement('button');
	checking.type = 'button';
	checking.className = 'cm-diagnosticAction';
	checking.textContent = 'Checking the photo…';
	checking.disabled = true;
	checking.setAttribute('aria-busy', 'true');
	checking.style.opacity = '0.6';
	row.append(checking);
	void readVerdict(chunk, h.source(), slideIndex, h.onScreen(), false, section, at).then(showRead, () => showRead(null));
	return root;
}

export { keepTooltipOnSameDiagnostics } from './lint-tooltip-keep';

/**
 * Give each `thin-card-no-ink` diagnostic its tooltip body (`inkFixNode`) and drop lint's "Fix: …" prose, since a button
 * does the fix (#1658). `text` is the document the diagnostics were built from; `focusUnit` is the slide the hub says is
 * on screen; `measured` is the verdict for it. Lives here, not in the editor, so none of it rides the editor's startup chunk.
 */
export function attachInkFixes(diags: Diagnostic[], text: string, focus: () => { unit: number; part: number } | undefined, measured: () => MeasuredPhoto): void {
	const ix = buildDeckIndex(text);
	for (const d of diags) {
		const message = d.message.split('\n\nFix:')[0];
		const at = d.from;
		const slide = Math.max(0, unitAt(ix, at));
		// The heading part the warning sits in: one `---` slide split on its headings is several engine slides.
		const part = partAt(ix, at)?.part ?? 0;
		d.message = message;
		d.renderMessage = (v: EditorView) =>
			inkFixNode(message, {
				slideOf: () => Math.max(0, unitAt(buildDeckIndex(v.state.doc.toString()), at)),
				partOf: () => partAt(buildDeckIndex(v.state.doc.toString()), at)?.part ?? 0,
				source: () => v.state.doc.toString(),
				onApply: (next) => applyAsSpan(v, next),
				onScreen: () => {
					const f = focus();
					return !!f && f.unit === slide && f.part === part;
				},
				measured,
			});
	}
}

/**
 * The measured `photo-contrast` underline for the slide on screen, on its photo's line, or null when the verdict
 * passes or the line cannot be found. The editor adds it only where lint flags nothing on that slide: where lint does,
 * the `thin-card-no-ink` tooltip already carries this verdict.
 */
export function photoDiagnostic(doc: Text, m: NonNullable<MeasuredPhoto>, measured: () => MeasuredPhoto): Diagnostic | null {
	if (!m.verdict.low) return null;
	const text = doc.toString();
	const body = stripFrontMatter(text);
	const r = slideRanges(body)[m.slideIndex];
	if (!r) return null;
	const at = text.length - body.length + r.from;
	// The photo the slide renders: not one quoted in a comment or a code fence, which are blanked first (same length, so the
	// offsets hold).
	const slideText = text
		.slice(at, at + (r.to - r.from))
		.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
		.replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[ \t]*$/gm, (m) => m.replace(/[^\n]/g, ' '));
	// The photo's line: a record, or the record's shortcut on a placing slide (card-ink-pick.ts `photoAt`).
	// The comments were blanked above, which takes the slide's `_class` with them: what the slide inherits is read from the deck
	// as written (lib/slide-carried.ts), its carried class and background included.
	// A `---` slide split on its headings has a photo per part: the underline goes on the photo of the part that was measured.
	const photos = photosAt(slideText, slidePlacingAt(text, at) ?? [...getClassTokens(text.slice(at, at + (r.to - r.from))), ...deckPlacingClasses(text)]);
	const part = m.part ?? 0;
	const photo = photos.length > 1 ? photos[part] : photos[0];
	if (!photo) return null;
	const line = doc.lineAt(at + photo.index);
	const message = m.verdict.message;
	const slide = m.slideIndex;
	return {
		from: line.from + (line.text.length - line.text.trimStart().length),
		to: line.to,
		severity: 'warning',
		source: 'photo-contrast',
		message,
		renderMessage: (v: EditorView) =>
			inkFixNode(message, {
				slideOf: () => slide,
				partOf: () => part,
				source: () => v.state.doc.toString(),
				onApply: (next) => applyAsSpan(v, next),
				onScreen: () => true,
				measured,
			}),
	};
}
