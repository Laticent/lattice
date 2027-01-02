import { autocompletion, completionStatus, currentCompletions, startCompletion } from '@codemirror/autocomplete';
import { defaultKeymap } from '@codemirror/commands';
import { syntaxHighlighting } from '@codemirror/language';
import { type Diagnostic, linter, lintGutter } from '@codemirror/lint';
import { Annotation, ChangeSet, EditorSelection as CmSelection, Compartment, EditorState, type Extension, StateEffect, type Text, Transaction } from '@codemirror/state';
import { closeHoverTooltips, EditorView, hasHoverTooltips, highlightActiveLine, highlightActiveLineGutter, hoverTooltip, keymap, layer, lineNumbers, RectangleMarker, scrollPastEnd, tooltips, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import * as React from 'react';
import { QuickScroll } from '@/components/ui/quick-scroll';
import { deckMarkdown } from '@/lib/deck-language/deck-language';
import { buildDeckIndex, deckEditableOffset } from '@/lib/deck-outline';
import { type CarriedColumn, lineOffsetIn, plainColumnOfCarried, plainLine, rawColumnFor } from '@/lib/deck-outline/caret-line';
import { externalInlineKinds, externalPluginsVersion, findingsToDiagnostics, subscribeExternalPlugins } from '@/lib/editor-diagnostics.js';
import { type FormatResult, formatCode, wantsFormat } from '@/lib/ensure-code-format';
import { cmFindExtension, cmFindTarget } from '@/lib/find-replace';
import type { FindTarget } from '@/lib/find-types';
import { guardFireOnce, onceDiagnostics } from '@/lib/fire-once.js';
import type { Focus, FocusHub } from '@/lib/fuoco/hub';
import { type Outline, partAt, unitAt } from '@/lib/fuoco/outline';
import { notify } from '@/lib/notify';
import { followDeckAdmission } from '@/lib/plugin-admission';
import { followReader, type ReadingLayout } from '@/lib/reading-follow';
import type { SparkFitReport } from '@/lib/spark-fit';
import { completionKeys, completionLoading as completionLoadingFacet, hasPendingAsk } from '@/playground/completion-keys.js';
import { lintCoreNow, loadLintCore, studioVocabSets, type VocabSets } from './deck-lint';
import { type AssetChoice, type CompletionLayout, type CompletionVocab, frontMatterKeyAt, type InlineNext, makeAssetCompletion, makeStudioCompletion, positionCompletionInfo, registerValueLists, studioCompletionSources, withLazyInlineCore } from './editor-complete';
import { largeInsert } from './editor-large-insert';
import { payloadFold } from './editor-payload-fold';
import { tapKeepsCaret } from './editor-tap-caret';
import { editorTheme, studioHighlight } from './editor-theme';
import { readTypedText } from './editor-typed-text';
import { typedTextFirst } from './editor-typed-text-first';
import { firstSlideShown } from './first-slide';
import { iconPreviewOption } from './icon-preview';
import { keepTooltipOnSameDiagnostics } from './lint-tooltip-keep';
import { rewriteLines } from './live/rewrite-lines';
import { applyOnto } from './live/text-rebase';
import { sameCaret } from './same-caret';
import { blurToDoorbell } from './studio-filo';
import type { MeasuredPhoto } from './thin-card-fix';
import { loadTitleWriter } from './title-writer';
import { tourChromeMargin } from './tour-chrome';

// The lint tooltip's `hideOn` (lint-tooltip-keep.ts): which cards survive a lint pass that changes nothing. Loaded with the
// editor, not with the thin-card chunk: the title card (title-missing) needs it on every deck, since a pass that closed it
// mid-typing would write half a title.



// The shared authoring linter (lib/authoring/lint-core via the browser bundle), lazily
// imported the first time the editor validates — surfaces that never lint don't pull the
// bundle. The loader and its cache live in deck-lint.ts, shared with Compose's lint pass.

// A small, self-contained CodeMirror 6 markdown editor for the Studio prototype.
// WRAP, DON'T REINVENT — but this is a fresh, bus-free wrapper (the playground's
// editor.js is coupled to its own globals). Single-init ref (StrictMode-safe),
// token-themed, with an inline "unknown component" linter that mirrors the shipped
// #562 inline validation (underline + Quick fix). Degrades to a <textarea> if
// CodeMirror can't construct (e.g. jsdom), so it never breaks tests.

// The slide's component is the record's first item when that names the layout: the bare word (`<!-- @meta{kpi, …} -->`,
// FFM §2.3), `layout=kpi`, or the first word of `class=`. A field (`footer=…`) and a flag (`build`, `carry`, …) are not
// a component. Since the cut an old `<!-- _class: kpi -->` comment sets nothing (record note §15), and the lint core
// names it with its own fix.
const CLASS_RE = /<!--\s*@meta\{\s*(?:(?:layout|class)\s*=\s*"?)?(?!(?:carry|hide|build|debug|lens|stress-slide)(?![A-Za-z0-9-]))([A-Za-z0-9-]+)(?![A-Za-z0-9-]*\s*=)/g;

// The "did you mean" for an unknown layout: the known name sharing the longest
// prefix, else one that is a prefix of the typo, else `kpi`. Shared by the inline
// linter AND fixAll so a one-click fix lands the SAME suggestion the underline
// promised (previously fixAll hardcoded `kpi` — bug A11).
export function suggestFor(name: string, known: Set<string>): string {
	return (
		[...known].find((k) => k.startsWith(name.slice(0, Math.max(2, name.length - 1)))) ||
		[...known].find((k) => name.startsWith(k)) ||
		'kpi'
	);
}

// Re-run the lint pass with no edit, when something outside the doc changed what it would say (a new preview measurement).
// `forceLinting` cannot do this: it only hurries a pass that is ALREADY scheduled, and an idle linter ignores it
// (@codemirror/lint `force()` checks `this.set`). `needsRefresh` on the linter schedules a fresh pass for this effect.
const relint = StateEffect.define<null>();
const wantsRelint = (u: ViewUpdate) => u.transactions.some((tr) => tr.effects.some((e) => e.is(relint)));

// ONE lint popup at a time (#1658).
//
// `@codemirror/lint` ships two independent tooltip sources over the same diagnostics:
// `linter()` installs a `hoverTooltip` on the underlined range, and `lintGutter()`
// opens its own tooltip from the marker's `onmouseover`. Neither knows about the
// other. Hover the squiggle, then move to the gutter icon — the path an author takes,
// because the icon is what tells them the line has a problem — and BOTH are up, two
// identical popups, which is what the report screenshotted. (Reproduced on the real
// Studio: hover text → 1 tooltip, then hover the marker → 2.)
//
// The gutter's own `tooltipFilter` cannot arbitrate this: it runs when the marker is
// BUILT, not when it is hovered, so it cannot see live tooltip state. The hover
// tooltip can be closed at any time, though, so the gutter wins the exchange — you
// pointed at the icon, so the icon's popup is the one you asked for — and the reverse
// direction already resolves to one (the gutter tooltip yields when the pointer
// returns to the content).
// The listener goes on `view.dom` through a ViewPlugin, NOT through
// `EditorView.domEventHandlers` — those attach to `contentDOM`, which is the text and
// excludes the gutters, so a handler registered that way never sees the marker hover at
// all (it looks correct, does nothing, and the two popups stay).
// THE ROOM A TOOLTIP HAS IS THE EDITOR'S, NOT THE WINDOW'S. CodeMirror decides whether a tooltip fits above its line by
// measuring against the window, but the Studio's own bars sit over the top of the window: on a phone the photo verdict's
// tooltip opened above the deck's first slide and its header slid under the tab bar (the owner's iPhone, 2026-12-12).
// Measured against the editor's visible box, a tooltip with no room above opens below its line instead.
const editorTooltips = tooltips({
	tooltipSpace: (view) => {
		const r = view.scrollDOM.getBoundingClientRect();
		const win = view.dom.ownerDocument.defaultView;
		// The visual viewport, where there is one: iOS Safari shrinks it, not the window, when the keyboard comes up.
		const vv = win?.visualViewport;
		const bottom = vv ? vv.offsetTop + vv.height : (win?.innerHeight ?? r.bottom);
		return { top: Math.max(r.top, 0), left: Math.max(r.left, 0), bottom: Math.min(r.bottom, bottom), right: Math.min(r.right, win?.innerWidth ?? r.right) };
	},
});

const oneLintTooltip = ViewPlugin.define((view: EditorView) => {
	const onMouseOver = (event: Event) => {
		const target = event.target as HTMLElement | null;
		if (!target?.closest?.('.cm-lint-marker')) return;
		// Never consume the event — the gutter still needs it to open its own tooltip.
		if (hasHoverTooltips(view.state)) view.dispatch({ effects: closeHoverTooltips });
	};
	view.dom.addEventListener('mouseover', onMouseOver);
	return { destroy: () => view.dom.removeEventListener('mouseover', onMouseOver) };
});

// THE DOCUMENT AS ONE STRING, built once per version. CodeMirror's `Text` is immutable and keeps no string of itself, and
// the editor asks for the whole text in several places per keystroke (the outward sync, the value check, the lint, the
// outline check). On a deck of phone photos that is 16 MB a time: about 0.6 s of a keystroke in Firefox (PR #3153, Gecko
// profile). Keyed by the `Text` object, so a version's string goes when the version does.
const docStrings = new WeakMap<Text, string>();
function docString(doc: Text): string {
	let s = docStrings.get(doc);
	if (s === undefined) {
		s = doc.toString();
		docStrings.set(doc, s);
	}
	return s;
}

// THE EDITOR IS AN INGEST — a leading BOM never reaches the deck source.
//
// A paste is external text entering the app, which is exactly what
// `docs/src/lib/normalize-source-text.ts` means by an ingest: Notepad, PowerShell `>` and
// Visual Studio all emit a U+FEFF at the head of a file, and it defeats the `^---`
// front-matter anchor. This door was not one of the boundaries. Measured on the built
// Studio, pasting the SAME deck with and without the BOM:
//
//   clean  slide 1 renders `One / body`, with pagination marks
//   BOM    slide 1 renders `palette: indaco paginate: true` — the front matter itself,
//          set as the slide, with `palette:`, `size:` and `paginate:` all ignored
//
// and it persisted and survived a reload, so the corruption was durable rather than a
// transient paint. Front matter is not front matter when a BOM precedes it: the block
// parses as a setext heading instead.
//
// ONLY THE BOM HALF of the canonical fold is done here, and that is measured rather than
// assumed — CodeMirror folds CRLF *and* a lone CR at this same door, through
// `EditorState.lineSeparator`, so a `\r` cannot reach the document at all. Both halves
// are pinned by oracles in `docs/e2e/markdown-stress.spec.ts`; if a CodeMirror upgrade
// ever stopped folding, that spec goes red rather than this comment going quietly stale.
//
// A FILTER ALONE IS NOT ENOUGH, and saying so is the point of this paragraph. A
// `transactionFilter` sees transactions, not the document, and it has two holes a checker
// pass measured against the real CodeMirror:
//   · `EditorState.create` is not filtered, so a `value` that ALREADY carries a BOM (a deck
//     stored before this landed) sits in the document until something edits it;
//   · `undo`/`redo` dispatch with `filter: false` (`@codemirror/commands`), so one ⌘Z puts
//     the BOM back — and it then left through `onChange` into `source`, which is what the
//     preview renders and the autosave persists.
// So the seed document is canonicalized at construction, and `onChange` is the outward
// boundary: whatever the document holds, what the shell receives is canonical. The filter
// stays because it keeps the EDITOR's own text clean on the common paste path, where the
// author would otherwise see a stray byte they cannot select. Not a call to
// `normalizeSourceText`: that helper takes a whole string, and re-scanning the document on
// every keystroke buys nothing CodeMirror has not already done. This asks one character.
const BOM = '\uFEFF';
const stripBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/**
 * Format the editor's code blocks and apply the result as ONE undoable change, block by block, so the
 * caret stays where it was. `all`: every block a formatter reads (the command); otherwise only the
 * blocks that ask (format-on-blur). The formatters are async, so if the author edited the deck while
 * they ran, the result is for text that no longer exists: nothing is applied, and null comes back.
 */
async function formatInto(view: EditorView, all: boolean): Promise<FormatResult | null> {
	const before = docString(view.state.doc);
	const result = await formatCode(before, { all });
	if (docString(view.state.doc) !== before) return null;
	if (result.changes.length) view.dispatch({ changes: result.changes, userEvent: 'input.format', annotations: editAs.of({ label: 'Format code' }) });
	return result;
}
const noLeadingBom = EditorState.transactionFilter.of((tr) => {
	if (!tr.docChanged || tr.newDoc.length === 0) return tr;
	if (tr.newDoc.sliceString(0, 1) !== BOM) return tr;
	// `sequential: true` IS LOAD-BEARING. Without it, `resolveTransaction` resolves this
	// second spec against the doc as it was BEFORE the transaction, so `{from: 0, to: 1}`
	// deletes the first character of the OLD document and the two changes merge into
	// nonsense — measured: a paste over a select-all left the document EMPTY. With it, the
	// range is read against the doc `tr` produces, which is where the BOM actually is.
	// Merged into the same transaction either way, so one ⌘Z takes the paste back whole
	// rather than leaving a stripped BOM behind as its own undo step.
	return [tr, { changes: { from: 0, to: 1 }, sequential: true }];
});

/** What a superseded lint pass returns: it never settles, so CodeMirror never dispatches it (see `buildLint`). A NEW promise
 *  each time: CodeMirror waits on it holding the editor state it linted, and one shared promise kept all of those (#4609). */
const neverLint = (): Promise<Diagnostic[]> => new Promise(() => {});

function makeLinter(known: Set<string>, report?: (view: EditorView, findings: Array<{ autofixable?: boolean }>) => void) {
	return linter((view): Diagnostic[] => {
		const text = docString(view.state.doc);
		const out: Diagnostic[] = [];
		let m: RegExpExecArray | null;
		CLASS_RE.lastIndex = 0;
		while ((m = CLASS_RE.exec(text))) {
			const name = m[1];
			if (known.size && !known.has(name)) {
				const from = m.index + m[0].indexOf(name);
				const to = from + name.length;
				const suggestion = suggestFor(name, known);
				out.push({
					from,
					to,
					severity: 'error',
					message: `Unknown layout “${name}”. Did you mean “${suggestion}”?`,
					actions: [
						{
							name: `Quick fix → ${suggestion}`,
							apply(v, a, b) {
								v.dispatch({ changes: { from: a, to: b, insert: suggestion }, annotations: editAs.of({ label: `Quick fix → ${suggestion}`, origin: 'lint' }) });
							},
						},
					],
				});
			}
		}
		// Every finding this fallback produces carries its own Quick fix, so all of them are
		// fixable — which is what the pre-existing `unknownLayouts` gate assumed too.
		// Reporting keeps the two lint paths saying the same thing to the shell.
		report?.(view, out.map(() => ({ autofixable: true })));
		return onceDiagnostics(out);
	});
}

/** Marks the value-sync's dispatch, so its caret is not reported as an author move. */
const fromValueSync = Annotation.define<boolean>();
/** How a command names its change in the undo history ("Fix all", "Format code"), and where it
 *  came from when that is not the author's typing ('lint'). Typing has none and is "Typing". A
 *  labeled change never coalesces with the typing around it. */
const editAs = Annotation.define<{ label: string; origin?: string }>();

/** What one editor change was, for the Studio's history (Filo): the edits against the text before
 *  it, the caret around it, and the command's label when a command made it. */
/** `was`: the editor's text before the change. `onto`: another text made from that one, with this change in it, or null when it can't be placed. */
export type EditorChange = { edits: { from: number; to: number; insert: string }[]; before: number; after: number; label?: string; origin?: string; was: () => string; onto: (text: string) => string | null };

/** One span covering every change in `changes`, in the shape the slide index takes. */
function changedSpan(changes: ChangeSet): { from: number; toA: number; toB: number } | undefined {
	let from = Number.POSITIVE_INFINITY;
	let toA = -1;
	changes.iterChangedRanges((fA, tA) => {
		if (fA < from) from = fA;
		if (tA > toA) toA = tA;
	});
	if (toA < 0) return undefined;
	return { from, toA, toB: toA + (changes.newLength - changes.length) };
}

/** The change an update made, for the Studio's history. Undefined when its offsets would not be the
 *  shell's: a leading BOM is stripped on the way out, so a document holding one shifts every offset. */
function editorChange(u: { startState: EditorState; state: EditorState; changes: ChangeSet; transactions: readonly Transaction[] }): EditorChange | undefined {
	if (u.startState.doc.sliceString(0, 1) === BOM || u.state.doc.sliceString(0, 1) === BOM) return undefined;
	const edits: EditorChange['edits'] = [];
	u.changes.iterChanges((from, to, _fb, _tb, inserted) => {
		edits.push({ from, to, insert: inserted.toString() });
	});
	let as: { label: string; origin?: string } | undefined;
	for (const tr of u.transactions) as = tr.annotation(editAs) ?? as;
	return { edits, before: u.startState.selection.main.head, after: u.state.selection.main.head, was: () => docString(u.startState.doc), onto: (text) => applyOnto(docString(u.startState.doc), docString(u.state.doc), text), ...as };
}

/** A genuine authoring edit carries a user-event annotation; the value-sync, a collaborator's
 *  change and the demo's typing do not. */
function isAuthorEdit(u: { transactions: readonly { isUserEvent(e: string): boolean }[] }): boolean {
	return u.transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move') || tr.isUserEvent('undo') || tr.isUserEvent('redo'));
}

export type EditorSelection = { empty: boolean; text: string; from: number; to: number };

/**
 * Where `caret` sits on screen: its own coordinates when its line is drawn, else the start of its line block (a line outside
 * CodeMirror's drawn viewport has no coordinates; its block is an estimate). A long wrapped line can be taller than the
 * pane, so the line block alone put the caret below it (the checker's catch).
 */
function caretBox(view: EditorView, caret: number): { top: number; bottom: number } {
	const at = Math.min(caret, view.state.doc.length);
	const c = view.coordsAtPos(at);
	if (c) return { top: c.top, bottom: c.bottom };
	const block = view.lineBlockAt(at);
	const top = view.documentTop + block.top;
	return { top, bottom: top + Math.min(block.height, 24) };
}

/** The framing in progress on a view: what cancels it when the author takes over, or a newer framing replaces it. */
const FRAMING = new WeakMap<EditorView, { caret: number; cancel: () => void }>();

/** Stop the framing on `v`, if any: its keyboard listener, its hidden-pane observer and its remaining checks. */
function stopFraming(v: EditorView): void {
	FRAMING.get(v)?.cancel();
	FRAMING.delete(v);
}

/**
 * Over the next `tries` layouts, scroll `caret` into the visible part of the pane whenever the measured heights leave it
 * outside. Only while this framing is current and the caret has not moved: once the author scrolls, taps or types, the view
 * is theirs (the checker: a keyboard resize yanked the view back to an old caret after the author had scrolled away).
 */
function keepCaretInView(v: EditorView, caret: number, tries: number): void {
	const mine = () => FRAMING.get(v)?.caret === caret && v.state.selection.main.head === Math.min(caret, v.state.doc.length);
	v.requestMeasure({
		read: () => null,
		// Never a dispatch or a scroll inside the measure cycle (CodeMirror refuses it): the next frame, measured there, after
		// CodeMirror's own scroll has landed.
		write: (_x, view) => {
			requestAnimationFrame(() => {
				if (!view.dom.isConnected || !mine()) return;
				const box = view.scrollDOM.getBoundingClientRect();
				const bottom = visibleBottom(view);
				const c = caretBox(view, caret);
				if (c.top < box.top || c.bottom > bottom) {
					// By hand, to sit in the space above the keyboard: CodeMirror's 'nearest' knows the pane, not the keyboard over it.
					const room = bottom - box.top;
					view.scrollDOM.scrollTop = Math.max(0, view.scrollDOM.scrollTop + c.top - box.top - Math.max(8, (room - (c.bottom - c.top)) / 2));
				}
				if (tries > 1) keepCaretInView(view, caret, tries - 1);
			});
		},
	});
}

/**
 * Where the editor's visible area ends on screen: the pane's bottom, or the top of an on-screen keyboard over it. An iPad's
 * keyboard covers the lower half of the pane without shrinking it, so a caret framed in the pane's full height sat under
 * the keyboard (owner, iPad, 2026-11-12). `visualViewport` is the part of the page the keyboard leaves.
 */
function visibleBottom(v: EditorView): number {
	const box = v.scrollDOM.getBoundingClientRect();
	const vv = typeof window !== 'undefined' ? window.visualViewport : null;
	return vv ? Math.min(box.bottom, vv.offsetTop + vv.height) : box.bottom;
}

/**
 * FRAME THE SLIDE, AS COMPOSE DOES. Scrolling the caret's line to the top of the pane hid the slide above it (its heading,
 * its eyebrow), so a switch from Compose, which shows the whole slide, landed on a line with no context (owner, iPad,
 * 2026-11-12). The slide's first editable line goes at the top (studio-jargon-alignment.spec.ts's contract for a rail pick)
 * when the slide down to the caret fits the visible part of the pane; when it does not, the caret goes in the middle.
 */
function frameSlide(v: EditorView, from: number, caret: number) {
	stopFraming(v);
	const cleanups: Array<() => void> = [];
	const cancel = () => {
		for (const c of cleanups.splice(0)) c();
	};
	FRAMING.set(v, { caret, cancel });
	// The author taking over ends the framing: a scroll, a tap or a key in the editor.
	const takeOver = () => {
		if (FRAMING.get(v)?.caret === caret) stopFraming(v);
	};
	for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const) {
		v.scrollDOM.addEventListener(type, takeOver, { passive: true, once: true });
		cleanups.push(() => v.scrollDOM.removeEventListener(type, takeOver));
	}
	// The keyboard rises AFTER focus (on a tablet, a moment after this frame): when it does, the caret is checked again
	// against the space it leaves. For a few seconds only, and only until the author takes over.
	const vv = typeof window !== 'undefined' ? window.visualViewport : null;
	if (vv) {
		const onResize = () => keepCaretInView(v, caret, 2);
		vv.addEventListener('resize', onResize);
		cleanups.push(() => vv.removeEventListener('resize', onResize));
	}
	const timer = setTimeout(takeOver, 3000);
	cleanups.push(() => clearTimeout(timer));
	const full = v.scrollDOM.clientHeight;
	// A pane with no height yet (a phone's hidden pane) cannot be measured: frame the slide the first time it gets one, and
	// meanwhile put the caret's line at the top. Framed while hidden, the heights were all estimates, and the caret drifted
	// below the pane once the phone drew its wrapped lines (studio-pane-sync's phone case). The observer goes with the framing.
	if (!full) {
		if (typeof ResizeObserver !== 'undefined') {
			const ro = new ResizeObserver(() => {
				if (!v.scrollDOM.clientHeight || !v.dom.isConnected) return;
				const at = Math.min(caret, v.state.doc.length);
				const current = FRAMING.get(v)?.caret === caret && v.state.selection.main.head === at;
				stopFraming(v);
				if (current) v.dispatch({ effects: frameSlide(v, Math.min(from, at), at) });
			});
			ro.observe(v.scrollDOM);
			cleanups.push(() => ro.disconnect());
		}
		return EditorView.scrollIntoView(caret, { y: 'start', yMargin: 8 });
	}
	// The heights are estimates until the lines are drawn (a phone wraps long lines taller than estimated: a caret line
	// estimated at 1076 px measured 2262 px), so the check repeats over the next few layouts.
	keepCaretInView(v, caret, 4);
	const room = Math.max(0, visibleBottom(v) - v.scrollDOM.getBoundingClientRect().top);
	const span = v.lineBlockAt(caret).bottom - v.lineBlockAt(from).top;
	return span + 16 <= room ? EditorView.scrollIntoView(from, { y: 'start', yMargin: 8 }) : EditorView.scrollIntoView(caret, { y: 'center' });
}

/**
 * Where each rendered slide (each PART of the outline, in flat order) starts in the scroller's coordinates, for the slide
 * at the reading line (lib/reading-follow.ts). A part's region runs from its unit's start (the slide break) for the first
 * part, or from its heading for a later one, to the next part's start. CodeMirror knows every line's height, measured or
 * estimated, so this reads no DOM per slide.
 */
function readingLayout(v: EditorView, ol: Outline, rev: number | undefined): ReadingLayout | null {
	if (!v.dom.isConnected) return null;
	const len = v.state.doc.length;
	const docTop = v.documentTop - v.scrollDOM.getBoundingClientRect().top + v.scrollDOM.scrollTop;
	const tops: number[] = [];
	for (const unit of ol.units) {
		for (let k = 0; k < unit.parts.length; k++) {
			const at = Math.min(len, k === 0 ? unit.from : unit.from + unit.parts[k]);
			tops.push(docTop + v.lineBlockAt(at).top);
		}
	}
	return { tops, level: 'part', rev };
}

export type EditorHandle = {
	/** The caret's column as Source sees it: a raw column in its Markdown line, which the other editor converts. */
	caretColumn: () => CarriedColumn;
	/** Resolves when the run has ended (applied, refused or stale), so a Fix all button can come back then. */
	fixAll: () => Promise<void>;
	/** Pretty-print every code block a formatter reads, except `format=off`, as one undoable edit
	 *  (lib/authoring/code-format/). Resolves with what changed and what was left alone, or null
	 *  when no editor is mounted or the deck changed while the formatters ran. */
	formatCode: () => Promise<FormatResult | null>;
	/** The current primary selection (text + range). `empty` when nothing is selected. */
	getSelection: () => EditorSelection;
	/** Replace the current selection with `text` as one undoable transaction, then
	 *  re-select the inserted run so a follow-up refine stacks on the same span. */
	replaceSelection: (text: string, label?: string) => void;
	/** Edit at the caret what `build` returns for the caret's line (`back` characters before the caret
	 *  deleted, any selection replaced, `text` inserted, caret after it), as one undoable change.
	 *  False when no editor is mounted or the one mounted is hidden or inert (Compose, the phone's
	 *  Preview pane, the Read stop, a collapsed editor), so the caller can hand the text over another
	 *  way instead of writing where the author cannot see. */
	insertAtCaret: (build: (lineBefore: string, lineAfter: string) => { back: number; text: string }) => boolean;
	/** Append `text` at the document end, move the caret there, and scroll to follow —
	 *  the self-driving demo's typing channel. A native CodeMirror insert (not a
	 *  full-doc replace via the value prop): the caret + scroll behave like real
	 *  typing, and the change flows back out through `onChange` like any edit. Carries
	 *  no user-event annotation, so it does NOT trip `onUserEdit` (the first-edit cue). */
	typeTail: (text: string) => void;
	/** Scroll the document's END into view WITHOUT touching the caret or the document — what
	 *  `typeTail` gets for free (a native insert moves the caret, and CodeMirror follows the
	 *  caret), and what the CONTROLLED `value`-prop path cannot get at all: that path replaces
	 *  the doc from React state, moves no caret, and so never scrolls. A phone types through
	 *  the controlled path, which is why its editor sat at the top while a long slide typed
	 *  below the fold.
	 *
	 *  It asks CODEMIRROR to scroll rather than setting `scrollTop` on a guessed element, and
	 *  both halves of that matter: CodeMirror measures the document in its own cycle (so it
	 *  cannot read a pre-update extent and clamp short), and it walks the real scrollable
	 *  ancestors (so it does not depend on `.cm-scroller` being the thing that scrolls on this
	 *  surface, on this engine). `y: 'nearest'` is the same reveal a real keystroke performs.
	 *
	 *  It also leaves room for the TOUR'S OWN CAPTION when one is running (`tour-chrome.ts`).
	 *  Revealing to the scroller's bottom edge is revealing under the caption on a phone, where
	 *  the stage paints a 230px scrim over exactly that edge. */
	revealTail: () => void;
	/** Replace the WHOLE document with `text` SYNCHRONOUSLY (a direct view dispatch,
	 *  not the async `value`-prop sync). The demo calls `resetDoc('')` before it starts
	 *  typing so the first `typeTail` can never append onto a stale seed (e.g. a freshly
	 *  created deck's `NEW_DECK_TEMPLATE`) — which would duplicate the slide's `_class`
	 *  and flip its settings drawer read-only. No user-event annotation (won't trip
	 *  `onUserEdit`); caret parked at the top so an empty reset can't jump the preview. */
	resetDoc: (text: string) => void;
	/** Put the caret at `offset` once the document holds `text` (an undo landing through the
	 *  `value` sync): the change's own place, not the mapped old caret. */
	placeCaret: (text: string, offset: number) => void;
	/** The find bar's way into this editor (lib/find-replace.ts): CodeMirror's own search, highlighting in the text. */
	findTarget: () => FindTarget;
};

/** A drawn caret where the caret is, while the editor does not have focus: on a phone the real caret only shows with the
 *  keyboard up, so after a switch from the preview the author could not see where they were (owner, 2026-11-11). A LAYER,
 *  CodeMirror's own place for a drawn cursor, outside the content DOM, so focusing never changes the text under a click.
 *  The class is `lx-ghost-caret-cm` (styles/tailwind.css); a tap puts the real caret wherever the author taps. */
const ghostCaret = layer({
	above: true,
	class: 'lx-ghost-caret-layer',
	markers(view) {
		const sel = view.state.selection.main;
		if (view.hasFocus || !sel.empty) return [];
		return RectangleMarker.forRange(view, 'lx-ghost-caret-cm', sel);
	},
	update: (u) => u.focusChanged || u.selectionSet || u.docChanged || u.geometryChanged || u.viewportChanged,
});

export const Editor = React.forwardRef<EditorHandle, {
	value: string;
	/** ⌘F / Ctrl+F in the text: open the Studio's find bar (FindBar.tsx) rather than the browser's, which cannot replace. */
	onFind?: () => void;
	/** A new CodeMirror view exists (mount, deck switch): the find bar runs its query again on it. */
	onView?: () => void;
	/** Every change to the document, with what changed when the editor knows it (an author's edit
	 *  or a command; not the `value` sync, whose text the shell already holds). */
	onChange: (next: string, change?: EditorChange) => void;
	knownLayouts?: string[];
	/** The layout catalog, for autocomplete (name/bucket/description). */
	completionLayouts?: CompletionLayout[];
	/** Reads the Library photos the open deck may name, for `asset:` completion. Called on the first image
	 *  reference typed, never at start-up. */
	completionAssets?: () => Promise<AssetChoice[]>;
	/** The names of Feybon's sample art (`sample:<name>`), offered inside an image reference beside the Library's photos. */
	completionSamples?: () => Promise<string[]>;
	/** True while the layout catalog is still loading: an empty Ctrl-Space then says "Loading suggestions…". */
	completionLoading?: boolean;
	/** `finish:` front-matter VALUE vocabulary — built-in finishes (bare) + saved
	 *  finishes (prefixed `finish-<slug>`). Drives both the value completion AND the
	 *  inline `unknown-finish` lint (a valid value is exactly what's offered). */
	completionFinishValues?: string[];
	/** `_class:` slide-level CLASS vocabulary — every finish as its `finish-<x>`
	 *  class. Drives the `_class:`-line completion only (not lint). */
	completionFinishClasses?: string[];
	/** `palette:` front-matter VALUE vocabulary — the palettes a deck can name
	 *  (built-in + saved). Drives the `palette:`-value completion only. */
	completionPalettes?: string[];
	/** The `_class:` completion's modifier registry (groups, surfaces, exclusive axes),
	 *  fetched after hydration (src/pages/studio/modifier-vocab.json.ts). Absent → the
	 *  completion falls back to the flat `lintVocab.universalModifiers` list. */
	completionVocab?: CompletionVocab | null;
	/** The deterministic lint vocabulary. When present, the editor runs the FULL
	 *  shared lint-core (severity tiers + per-finding fixes) instead of the
	 *  unknown-component-only fallback. */
	// biome-ignore lint/suspicious/noExplicitAny: serialized vocab handoff from the page (Sets-as-arrays).
	lintVocab?: any;
	/** Saved local-component names (Component Studio). Folded into the real lint-core
	 *  vocabulary so a `.<name>` you authored isn't flagged "unknown component". */
	extraLayoutNames?: string[];
	/** The focus hub (docs/src/lib/fuoco). The editor reports its text and caret to it, and
	 *  reveals the slide whenever another pane navigates. It is the editor's only sync channel:
	 *  no slide index or caret text leaves it any other way. */
	focusHub?: FocusHub | null;
	/** Read once when a view is built: true when the author switched INTO this editor and it should take the keyboard
	 *  (a real keyboard, or a phone switching straight from Compose). Otherwise it shows a drawn caret, not the keyboard. */
	focusOnMount?: () => boolean;
	/** The caret's column (in the line's plain form, caret-line.ts) carried from the editor the author left, or null. */
	caretColumn?: () => CarriedColumn;
	/** Fired when the selection emptiness changes — gates the Refine control. */
	onSelectionChange?: (hasSelection: boolean) => void;
	/** True for a `value` this editor emitted and has since typed past. The Studio commits typing as a React
	 *  transition, so `value` can trail the document by a keystroke or two; syncing such a value back would undo
	 *  what the author just typed. Every other `value` is a real write and is synced as before. */
	isStaleEcho?: (value: string) => boolean;
	/** The newest text the shell holds, read now. It runs AHEAD of `value` while a transition trails the keyboard, and
	 *  a view built in that window (a layout switch remounting the editor) must start from it, not from the render's
	 *  `value`. A `value` that differs from it is a trailing render; the render carrying the newest text follows. */
	latestValue?: () => string;
	/** Identity of the deck this editor is showing. A different key builds a new view, so nothing
	 *  of one deck's editor state (its caret, its selection) is ever shown on another. The undo
	 *  history is not the editor's: the Studio keeps it in Filo, one history per deck. */
	docKey?: string;
	/** Fired after every lint pass with what that pass actually found: how many findings
	 *  there are, and how many of them carry a machine fix. `null` when this editor is
	 *  going away, so a consumer falls back to its own estimate rather than holding a
	 *  count for a surface that is no longer mounted.
	 *
	 *  It exists because the two numbers are DIFFERENT and the shell could not tell them
	 *  apart: it gated "Fix all issues" on its own `unknownLayouts` count, which is
	 *  neither the set the linter underlines nor the set `applyAllFixes` can repair. */
	onLintCounts?: (counts: { total: number; fixable: number } | null) => void;
	/** Fired only on a genuine USER edit (typing/paste/delete) — NOT on the
	 *  programmatic doc sync when `value` changes. Distinguishes a real edit from
	 *  an external setSource so callers can react to authoring, not to their own writes. */
	onUserEdit?: () => void;
	/** Sparks the preview MEASURED too big for their space (docs/src/lib/spark-fit.ts), on the
	 *  slide at `slideIndex`. Lint cannot see a layout, so these arrive from the preview and
	 *  join the lint pass as `spark-too-big` warnings with a one-click resize. */
	measuredSparks?: { slideIndex: number; reports: SparkFitReport[] } | null;
	/** The PHOTO VERDICT for the slide on screen (photo-verdict.ts), the one the Coach shows too. It becomes the measured
	 *  `photo-contrast` underline where lint flags nothing, and the fix in the `thin-card-no-ink` tooltip where it does. */
	measuredPhoto?: MeasuredPhoto;
	/** A live-collaboration binding (live/use-live-session.ts). While present, the editor is bound
	 *  to the shared text: it rebuilds with `extension` IN PLACE OF its own undo history (which
	 *  would put everyone's edits on your stack), seeds its document from `seed()` — the shared
	 *  text, which may be ahead of `value` — and stops syncing from `value`, because the binding
	 *  already carries every change and a second copy would apply it twice. `key` changes when the
	 *  binding must be rebuilt (a role change makes it read-only). `isPeer` says whether a
	 *  transaction came in through the shared text rather than this editor: another person's edit, or this
	 *  browser's own Studio write (a strip op) reaching the editor through the session. Either only maps the caret. */
	collab?: { extension: Extension; key: string; readOnly: boolean; seed: () => string; isPeer?: (tr: Transaction) => boolean } | null;
	className?: string;
}>(function Editor({ value, onFind, onView, onChange, knownLayouts = [], completionLayouts = [], completionAssets, completionSamples, completionLoading = false, completionFinishValues = [], completionFinishClasses = [], completionPalettes = [], completionVocab = null, lintVocab, extraLayoutNames, focusHub = null, focusOnMount, caretColumn, onSelectionChange, isStaleEcho, onUserEdit, onLintCounts, measuredSparks = null, measuredPhoto = null, docKey, collab = null, latestValue, className }, ref) {
	const hostRef = React.useRef<HTMLDivElement>(null);
	const viewRef = React.useRef<EditorView | null>(null);
	// A Fix all is running (it awaits its passes, lint-core `fixAllDetailed` with a pause): a second press waits for it.
	const fixAllRunningRef = React.useRef(false);
	const onFindRef = React.useRef(onFind);
	onFindRef.current = onFind;
	const onViewRef = React.useRef(onView);
	onViewRef.current = onView;
	const pendingCaretRef = React.useRef<{ text: string; offset: number } | null>(null);
	const collabRef = React.useRef(collab);
	collabRef.current = collab;
	const collabKey = collab?.key ?? null;
	/** The view that had the keyboard when it was taken down: its deck, its text and its caret. */
	const rebuiltRef = React.useRef<{ deck: unknown; text: string; head: number } | null>(null);
	const onChangeRef = React.useRef(onChange);
	onChangeRef.current = onChange;
	// The text the value-sync last pushed IN. Its own transaction must not echo that same text back
	// OUT through `onChange`: the echo is stale by the time it lands. React runs this editor's sync
	// effect lazily, often only when it starts rendering the NEXT update, so a controlled writer
	// that has already moved on (the phone demo types one `setSource` per keystroke) gets the
	// previous value queued AFTER its new one, and the new one is lost. Mid-run the next keystroke
	// re-sends the whole text and hides it; the LAST keystroke stays lost, which is the
	// `- Sentiment \`5` deck that `demo-mobile.spec.ts` caught on WebKit (followup 2927).
	// A sync that produced DIFFERENT text (a leading BOM the filter stripped) still goes out.
	const syncedValueRef = React.useRef<string | null>(null);
	const hubRef = React.useRef(focusHub);
	const focusOnMountRef = React.useRef(focusOnMount);
	focusOnMountRef.current = focusOnMount;
	const caretColumnRef = React.useRef(caretColumn);
	caretColumnRef.current = caretColumn;
	hubRef.current = focusHub;
	const isStaleEchoRef = React.useRef(isStaleEcho);
	isStaleEchoRef.current = isStaleEcho;
	const latestValueRef = React.useRef(latestValue);
	latestValueRef.current = latestValue;
	// The index revision the editor's text was last fed as, so a caret report names the text
	// it was computed against (the hub drops a report against older text).
	const revRef = React.useRef<number | undefined>(undefined);
	// A reveal that arrived before this editor held the text it targets (the hub moved to a
	// slide of text the value-sync has not pushed in yet). Applied by the value-sync.
	const pendingRevealRef = React.useRef<Focus | null>(null);
	const onSelectionChangeRef = React.useRef(onSelectionChange);
	onSelectionChangeRef.current = onSelectionChange;
	const onUserEditRef = React.useRef(onUserEdit);
	onUserEditRef.current = onUserEdit;
	const onLintCountsRef = React.useRef(onLintCounts);
	onLintCountsRef.current = onLintCounts;
	// A finding is FIXABLE exactly when `findingsToDiagnostics` would hang a Quick fix
	// button on it — `autofixable`, which is lint-core's own answer. Reporting the same
	// predicate the inline buttons use is what makes "Fix all" and the underlines agree:
	// the toolbar offers a batch of precisely the fixes the author can already see.
	// GATED ON THE LIVE VIEW, because `@codemirror/lint`'s `destroy()` clears its timeout and
	// nothing else: an async source promise already in flight still resolves. The first lint
	// pass awaits `loadLintCore()`, so switching to Compose mid-load ran the cleanup's
	// withdrawal FIRST and then let the resolved pass write a non-null count back — gating
	// "Fix all" on a number belonging to an editor that no longer exists.
	//
	// GATED ON THE VIEW THAT ASKED, by identity — not merely on "a view exists". A deck switch
	// rebuilds the view inside the same synchronous effect, so `viewRef.current` is truthy again
	// immediately and a pass belonging to the PREVIOUS deck would sail through the old guard and
	// gate "Fix all" on the wrong deck's answer.
	// `text`: the document this pass linted. Its length goes on the editor's root as `data-linted-chars`, so anything
	// that must not race the lint (a test driving a 16 MB photo deck, where a pass holds the main thread for seconds in
	// Firefox) can wait for THIS text's answer rather than guess how long one takes. Read by no app code. Only the
	// LENGTH is stamped (hashing 16 MB per pass would cost what it measures), so it tells apart texts of different
	// lengths only: a test that edits without changing the length must wait on something else.
	const reportLint = React.useCallback((view: EditorView, findings: Array<{ autofixable?: boolean }> | null, text?: string) => {
		if (viewRef.current !== view) return;
		if (text !== undefined) view.dom.dataset.lintedChars = String(text.length);
		onLintCountsRef.current?.(findings && { total: findings.length, fixable: findings.filter((f) => f?.autofixable).length });
	}, []);
	const lastHasSelRef = React.useRef(false);
	const [failed, setFailed] = React.useState(false);
	const known = React.useMemo(() => new Set(knownLayouts), [knownLayouts]);
	// Real grammar lint when a vocabulary is supplied; otherwise the unknown-
	// component-only fallback (keeps tests + vocab-less surfaces working).
	const useRealLint = !!lintVocab?.names;
	// Stable join keys so the memo only rebuilds when a SET changes (not identity).
	const extraNamesKey = (extraLayoutNames || []).join(',');
	const finishKey = (completionFinishValues || []).join(',');
	const classKey = (completionFinishClasses || []).join(',');
	const compsKey = (completionLayouts || []).map((c) => c.name).join(',');
	const paletteKey = (completionPalettes || []).join(',');
	// Universal/base modifiers (`dark`, `light`, `numbered`, …) for the `_class:` /
	// `class:` completion, from the SAME lint vocabulary the linter validates against
	// (never a hand-kept list). Absent on vocab-less surfaces → no modifier options.
	const completionModifiers: string[] = React.useMemo(() => (Array.isArray(lintVocab?.universalModifiers) ? lintVocab.universalModifiers : []), [lintVocab]);
	const completionRegisters = React.useMemo(() => registerValueLists(lintVocab), [lintVocab]);
	const modifierKey = completionModifiers.join(',');
	const registersKey = React.useMemo(() => JSON.stringify(completionRegisters), [completionRegisters]);
	// The zip plugins the Studio holds: a plugin imported after the first lint pass must re-lint it (a deck may already name it).
	const pluginsVersion = React.useSyncExternalStore(subscribeExternalPlugins, externalPluginsVersion, externalPluginsVersion);
	// biome-ignore lint/correctness/useExhaustiveDependencies: extraNamesKey / finishKey / paletteKey are the stable content-proxies; depending on the arrays themselves would rebuild every render. pluginsVersion moves when the shared plugin vocabulary does.
	const vocabSets = React.useMemo(() => {
		if (!useRealLint) return null;
		// One builder for both editors' passes (deck-lint.ts): saved layouts, finishes and palettes are known names.
		return studioVocabSets(lintVocab, { names: extraLayoutNames, finishValues: completionFinishValues, palettes: completionPalettes });
	}, [lintVocab, useRealLint, extraNamesKey, finishKey, paletteKey, pluginsVersion]);

	/** The changes that make the document `text`: in a live session only the lines that differ, so a co-editor's letters on
	 *  their way here keep their place. */
	const rewrite = React.useCallback((v: EditorView, text: string) => (collabRef.current ? rewriteLines(docString(v.state.doc), text) : { from: 0, to: v.state.doc.length, insert: text }), []);
	// FIX ALL, for the toolbar (every rule) and for a lint card's "Fix all N in this deck" (`only`, one rule): every
	// fix in one undoable edit. One run at a time: a second press while the passes run would start a second run on the
	// same text, and its result would then read as stale against the first run's write.
	const runFixAll = React.useCallback((v: EditorView, sets: VocabSets, only?: string[]): Promise<void> => {
		if (fixAllRunningRef.current) return Promise.resolve();
		fixAllRunningRef.current = true;
		return (async () => {
			const core = lintCoreNow() || (await loadLintCore());
			if (!core) return;
			// The fix driver is a chunk of its own, fetched on the first press (lint-core `loadFixDriver`).
			await core.loadFixDriver();
			// Read the document AFTER the await, so a keystroke typed while it loaded is kept.
			const cur = docString(v.state.doc);
			// Marks the page from the moment the run has read the deck it fixes until it ends: what an e2e waits on before it
			// types "during the run" (HARD RULE #32), since the driver's chunk loads first and a keystroke before the read is kept.
			document.documentElement.dataset.fixAllRunning = '';
			// The passes run one task each (lint-core `fixAllDetailed` with a pause), so the click returns at once and
			// the page keeps painting: the synchronous call froze the Studio for 8.4 s on a deck that needs
			// the driver's 500 passes (editor-lint.spec.ts). The author can type meanwhile, so the result is
			// written only onto the text it was computed from, as one undo step; otherwise nothing is written.
			const res = await core.fixAllDetailed(cur, sets, true, only);
			// Stale also when this view was torn down meanwhile (Compose or another deck unmounts it): a destroyed
			// view keeps its old text and takes a dispatch silently, so the fixes would be announced and never written.
			const stale = viewRef.current !== v || docString(v.state.doc) !== cur;
			if (!stale && res.text !== cur) v.dispatch({ changes: rewrite(v, res.text), annotations: editAs.of({ label: 'Fix all', origin: 'lint' }) });
			// Say what it did, naming each fix the driver refused (a refused fix keeps its underline).
			// The wording loads here, after the click: the Studio's first paint is at its route-budget
			// ceiling (docs/route-budget.json, eagerJsGz), and a static import put it there.
			(await import('@/lib/fix-all-notice')).announceFixAll({ applied: res.applied.length, skipped: res.skipped, stale }, notify);
		})().finally(() => {
			fixAllRunningRef.current = false;
			delete document.documentElement.dataset.fixAllRunning;
		});
	}, [rewrite]);

	// The completion + lint extensions live in Compartments so they can be RECONFIGURED
	// in place when their vocabulary changes (e.g. you save a finish mid-session) —
	// without tearing down the editor. The editor itself rebuilds only on a new deck or
	// a new live session; vocab and `known` changes flow through the reconfigure effects
	// below, so a freshly-saved finish stops being flagged / starts completing immediately.
	const acComp = React.useRef(new Compartment());
	// Read at completion time, so a new callback never rebuilds the editor.
	const assetsRef = React.useRef(completionAssets);
	assetsRef.current = completionAssets;
	const samplesRef = React.useRef(completionSamples);
	samplesRef.current = completionSamples;
	const lintComp = React.useRef(new Compartment());
	// What may come next in a spark or pill, from the lint core once it has loaded (read at
	// completion time, so no reconfigure is needed). A span typed before the core arrived waits
	// for it (`withLazyInlineCore`), so the menu opens the moment it lands.
	// The `@` menu also lists the zip plugins' kinds the Studio holds (2026-10-14-plugin-inline-door.md).
	const inlineNext = (span: string): InlineNext | null => lintCoreNow()?.inlineCodeCompletions?.(span, externalInlineKinds()) ?? null;
	// The latest measured sparks, read by the lint pass; a new measurement re-runs it.
	const measuredRef = React.useRef(measuredSparks);
	measuredRef.current = measuredSparks;
	const measuredPhotoRef = React.useRef(measuredPhoto);
	measuredPhotoRef.current = measuredPhoto;
	const buildAutocomplete = () => [
		autocompletion({ override: studioCompletionSources(withLazyInlineCore(makeStudioCompletion(completionLayouts, completionFinishValues, completionFinishClasses, { modifiers: completionModifiers, palettes: completionPalettes, registers: completionRegisters, vocab: completionVocab, inlineNext }), () => lintCoreNow() !== null, loadLintCore), makeAssetCompletion(() => assetsRef.current?.() ?? [], () => samplesRef.current?.() ?? []), completionLayouts, completionRegisters), activateOnTyping: true, icons: false, maxRenderedOptions: 300, addToOptions: [iconPreviewOption], defaultKeymap: false, positionInfo: positionCompletionInfo }),
		// The completion keys (Ctrl-Space, Option-Esc on macOS, Tab to accept) and the "No suggestions here" note, shared
		// with CodeField and the Playground (completion-keys.js).
		completionKeys(),
		completionLoadingFacet.of(completionLoading),
		// Hover a front-matter key for what it does, its values and its default: the same row of
		// the engine's table (lib/core/deck-settings.js) that the completion menu and the
		// reference page print. In this compartment so a vocab change reaches it too.
		hoverTooltip((view, pos) => {
			const line = view.state.doc.lineAt(pos);
			const values = { ...completionRegisters, ...(completionPalettes.length ? { theme: completionPalettes } : {}), ...(completionFinishValues.length ? { finish: completionFinishValues } : {}) };
			const hit = frontMatterKeyAt(docString(view.state.doc), line.text, line.from, pos, values);
			if (!hit) return null;
			return {
				pos: hit.from,
				end: hit.to,
				// BELOW the line, not above: front matter is the top of the document, so a tooltip
				// opened above lines 1–3 runs into the pane's top edge, and WebKit clips it there
				// (the key's own heading disappeared behind the Edit toolbar at 1180×703). CodeMirror
				// flips it above when there is no room below.
				above: false,
				create: () => {
					const dom = document.createElement('div');
					dom.className = 'cm-fm-hover';
					const head = document.createElement('strong');
					head.textContent = `${hit.key}:`;
					const info = document.createElement('div');
					info.textContent = hit.info;
					dom.append(head, info);
					if (hit.values?.length) {
						const v = document.createElement('div');
						v.textContent = `Values: ${hit.values.join(' · ')}`;
						dom.append(v);
					}
					const d = document.createElement('div');
					d.textContent = `Default: ${hit.default}`;
					dom.append(d);
					return { dom };
				},
			};
		}),
	];
	// ONE LIVE LINT CONFIGURATION. Each `buildLint()` takes a generation; a pass from an older one that
	// resumes after an await (the first slide, the lint core, the ink-fix chunk) never answers. That used to
	// be the view rebuild's job: a pass from the destroyed view failed `reportLint`'s identity check. Since
	// `known` reconfigures the linter in place rather than rebuilding the view, the same view survives, so a
	// pass started with validation ON could land after validation was turned OFF and put back an underline and
	// a lit "Fix all" that does nothing (checker review, PR #3040). It must not resolve to `[]` either:
	// CodeMirror would dispatch that and wipe the newer pass's diagnostics. A promise that never settles is
	// dropped by `@codemirror/lint`, which holds no lock on a pending pass.
	const lintGenRef = React.useRef(0);
	const lintLane = React.useId();
	const buildLint = () => {
		const gen = ++lintGenRef.current;
		const stale = () => gen !== lintGenRef.current;
		return useRealLint && vocabSets
			? linter(async (view): Promise<Diagnostic[]> => {
					// Validation is gated by the Studio's toggle: with it off the editor is
					// handed an empty known-set, so we stand down too.
					if (known.size === 0) {
						reportLint(view, []);
						return [];
					}
					// The first pass waits for the first slide: the lint core is 256 KB of code the slide does not need, and
					// it ran before the slide on a phone (Studio performance audit, PR #2868). Later passes find it cached.
					if (!lintCoreNow()) await firstSlideShown;
					const core = lintCoreNow() || (await loadLintCore());
					if (stale()) return neverLint();
					if (!core) {
						reportLint(view, null); // the kernel never arrived — no answer, which is not "clean"
						return [];
					}
					let findings: Array<{ autofixable?: boolean }>;
					const asked = view.state;
					const doc = docString(asked.doc);
					// Under a host that narrowed its plugin set, parse as the engine does (math off →
					// a `---` inside `$$` is a slide break here too). A no-op on the default set. The page's
					// copy follows it for the quick fixes and the measured findings below; the worker's
					// copy is switched by the lint client.
					let off: Awaited<ReturnType<typeof import('./lint/lint-client.js')['lintOffThread']>>;
					try {
						followDeckAdmission(doc);
						// The pass runs in the Studio's lint worker, so typing never waits for it (lint/lint-client.js), and on
						// this thread where no worker can run. The client loads with the first pass, like the lint core, so it
						// and its worker pool stay off the Studio's startup path. One lane per editor, so two editors on a page
						// never replace each other's passes.
						const { lintOffThread } = await import('./lint/lint-client.js');
						off = await lintOffThread(lintLane, doc, vocabSets);
					} catch {
						reportLint(view, null);
						return [];
					}
					// A newer pass replaced this one, or the text moved on while it ran: its answer is for a stale
					// text, and CodeMirror runs a pass for the new one.
					if (stale() || 'superseded' in off || view.state.doc !== asked.doc) return neverLint();
					try {
						if ('threw' in off) throw new Error(off.threw);
						findings = 'fallback' in off ? core.lintTextWith(doc, vocabSets) : off.findings;
						// A title to confirm is on screen: fetch the writer now, so Done finds it here and a keystroke cannot
						// land in the module's load and drop the confirmed title (the checker's note on #4071).
						if (findings.some((f) => (f as { rule?: string }).rule === 'title-missing')) void loadTitleWriter();
					} catch {
						// The lint threw, so this pass knows NOTHING. Say so rather than reporting
						// zero, which would read as "clean" and disable Fix all over a real issue.
						reportLint(view, null);
						return [];
					}
					const fixOpts = {
						// biome-ignore lint/suspicious/noExplicitAny: lint-core finding + CM view.
						onFix: (v: any, f: any) => {
							// A whole-deck fix (the notes migration) loads first; a keystroke typed meanwhile wins, and the fix is dropped.
							const doc = v.state.doc;
							void core.applyFixWhenReady(docString(doc), f, vocabSets).then((out: string | null) => {
								if (out != null && v.state.doc === doc) v.dispatch({ changes: rewrite(v, out), annotations: editAs.of({ label: 'Quick fix', origin: 'lint' }) });
							});
						},
						// Done on a `title-missing` card: the confirmed title into the slide's or pane's record, one undo step. The
						// writer (docs/src/components/studio/slide-title-edit.mjs) loads on the first Done, not with the lint core; a keystroke typed
						// meanwhile wins, and the title is dropped, as a fix is.
						// biome-ignore lint/suspicious/noExplicitAny: lint-core finding + CM view.
						onTitle: (v: any, f: any, title: string) => {
							const doc = v.state.doc;
							void loadTitleWriter().then((w) => {
								const out = w ? w.applyTitle(docString(doc), f, title, { specs: core.PANE_SPEC }) : null;
								if (out != null && v.state.doc === doc) v.dispatch({ changes: rewrite(v, out), annotations: editAs.of({ label: 'Title', origin: 'lint' }) });
							});
						},
						// "Fix all N in this deck" on a lint card: that rule's fixes, every one, as one undoable edit.
						// biome-ignore lint/suspicious/noExplicitAny: CM view.
						onFixRule: (v: any, rule: string) => runFixAll(v, vocabSets, [rule]),
					};
					// Measured, not linted: sparks the preview found too big for their space. Only the
					// slide the preview shows was measured, so a span elsewhere with the same text is
					// not flagged — each warning is kept only if it lands on that slide.
					const m = measuredRef.current;
					const measured: Diagnostic[] = [];
					const measuredFindings: Array<{ autofixable?: boolean }> = [];
					if (m?.reports.length && core.sparkFitFindings) {
						const text = docString(view.state.doc);
						const live = hubRef.current?.outline();
						const ix = live && live.source === text ? live : buildDeckIndex(text);
						for (const f of core.sparkFitFindings(text, m.reports)) {
							const [d] = findingsToDiagnostics(view.state.doc, [f], fixOpts) as Diagnostic[];
							if (!d || Math.max(0, unitAt(ix, d.from)) !== m.slideIndex) continue;
							measured.push(d);
							// Counted, but NOT as bulk-fixable: "Fix all" runs applyAllFixes over the
							// linted findings only and cannot see a measurement, so counting these as
							// fixable would light a button that does nothing (StudioShell's lint-counts
							// comment records that bug). Each keeps its own one-click fix.
							measuredFindings.push({ ...f, autofixable: false });
						}
					}
					reportLint(view, measuredFindings.length ? findings.concat(measuredFindings) : findings, doc);
					const diags = findingsToDiagnostics(view.state.doc, findings, fixOpts) as Diagnostic[];
					// `thin-card-no-ink` is not auto-fixable in lint (which ink reads depends on the photo, which lint cannot see).
					// The tooltip builds its own buttons and fills them IN PLACE once the photo has been read from the preview, so
					// the tooltip never closes and reopens with different buttons: the one ink that reads, or both when the photo
					// cannot be read (this slide is not the one on screen, a cross-origin photo). Lint's "Fix: …" prose is dropped
					// since buttons do the fix (#1658).
					const thin = diags.filter((d) => d.source === 'thin-card-no-ink');
					// The photo verdict for the slide on screen, measured in the preview: the Coach's finding, as an underline
					// where lint flags nothing on that slide (a statement, a card that already names an ink).
					const photo = measuredPhotoRef.current;
					const photoWanted = !!photo?.verdict.low;
					if (thin.length || photoWanted) {
						// A chunk that will not load (offline after a deploy) must not take the editor's diagnostics with it.
						const fix = await import('./thin-card-fix').catch(() => null);
						if (stale()) return neverLint();
						if (fix) {
							const text = docString(view.state.doc);
							fix.attachInkFixes(
								thin,
								text,
								() => {
									const f = hubRef.current?.get();
									return f ? { unit: f.unitIndex, part: f.part ?? 0 } : undefined;
								},
								() => measuredPhotoRef.current,
							);
							if (photo && photoWanted) {
								const ix = buildDeckIndex(text);
								// Lint's warning on the same engine slide (the `---` slide, and its heading part when it splits) carries this verdict.
								const flagged = thin.some((d) => Math.max(0, unitAt(ix, d.from)) === photo.slideIndex && (partAt(ix, d.from)?.part ?? 0) === (photo.part ?? 0));
								const d = flagged ? null : fix.photoDiagnostic(view.state.doc, photo, () => measuredPhotoRef.current);
								if (d) measured.push(d);
							}
						}
					}
					// Every card's fix fires once, however it is pressed (lib/fire-once.js).
					return onceDiagnostics(measured.length ? diags.concat(measured).sort((x, y) => x.from - y.from || x.to - y.to) : diags);
				}, { hideOn: keepTooltipOnSameDiagnostics, needsRefresh: wantsRelint })
			: makeLinter(known, reportLint);
	};

	// SHOW THE FOCUS — the editor's half of navigation. Runs when another pane (the rail, a key,
	// a swipe, the shell after a slide operation, Live) moves the focus, and when a new view is
	// built. It is never called for this editor's own caret moves: the hub does not deliver a
	// pane its own origin, so typing never re-scrolls.
	//
	// TOP-ANCHORS the slide's first editable line. Two things it deliberately does NOT do:
	//
	//   • It does not center the whole slide range. Centering means the slide you just picked
	//     shows up mid-screen with the PREVIOUS slide's tail above it, and how much of it you see
	//     depends on how long it happens to be. `y: 'start'` on the editable line is the same
	//     answer every time.
	//   • It does not gate the caret on `grab`. Setting a selection costs nothing on a touch
	//     device — only `.focus()` raises the software keyboard — so bundling the two silently
	//     removed the caret placement on tablets along with the keyboard (#1291).
	//
	// The caret move this makes is reported like any other, and agrees with the focus that asked
	// for it (the editable line is inside the same slide), so the hub publishes nothing. That is
	// what replaced the `lastSlideRef` pre-seed: agreement, not suppression.
	//
	// WRONG TEXT, NOT YET. If the hub's index is for text this view does not hold yet (the shell
	// inserted a slide and went to it; the value-sync has not pushed the text in), the reveal
	// parks in `pendingRevealRef` and the value-sync applies it once the texts match.
	//
	// GUARDED BY `docs/e2e/studio-jargon-alignment.spec.ts` ("the editor frames the slide the
	// rail selected"), which measures the landed scroll position against this contract. It is
	// NIGHTLY, off the PR gate, so changing where this scrolls means updating that spec in the
	// same change (#1315).
	const revealFocus = React.useCallback((v: EditorView, f: Focus, onlyIfElsewhere = false) => {
		const ix = hubRef.current?.outline();
		if (!ix || f.unitIndex < 0) return;
		if (ix.source.length !== v.state.doc.length || ix.source !== docString(v.state.doc)) {
			pendingRevealRef.current = f;
			return;
		}
		pendingRevealRef.current = null;
		if (onlyIfElsewhere) {
			const here = partAt(ix, v.state.selection.main.head);
			if (here && here.unit === f.unitIndex && here.part === f.part) return;
		}
		if (f.cause === 'pick' && f.anchor !== null && f.head !== null) {
			// A preview pick selects the element's source span.
			v.dispatch({ selection: { anchor: f.anchor, head: f.head }, effects: EditorView.scrollIntoView(f.anchor, { y: 'center' }) });
		} else {
			// A focus Compose reported carries its caret block's text: land on that line of the slide rather than its first,
			// so a switch from Compose keeps the caret's line (caret-line.ts; the first line when it cannot tell).
			const unit = ix.units[f.unitIndex];
			// The hub's source offset is this editor's own caret only while the line there is still the focus's line: a
			// navigation keeps `head` while Compose then reports another line of the same slide (the trio's checker), and
			// putting the old offset back lost the line and the column Compose carried.
			const headOk = f.head !== null && (!f.line || plainLine(v.state.doc.lineAt(Math.min(f.head, v.state.doc.length)).text) === plainLine(f.line));
			// A focus with a line and no usable offset: Compose's report, or a restore after a reload.
			let onLine = !headOk && f.line && unit ? lineOffsetIn(ix.source, unit.from, unit.end, f.line) : -1;
			// And the column on it, when one was carried: the same plain character, past the line's Markdown markers.
			// A column Source carried itself, on this very line, goes back exactly: through the plain form a caret after
			// `**bold**` came back inside the closing `**` (the trio's red team).
			const carried = onLine >= 0 ? caretColumnRef.current?.() : null;
			if (onLine >= 0 && carried) {
				const end = ix.source.indexOf('\n', onLine);
				const text = ix.source.slice(onLine, end < 0 ? undefined : end);
				const col = carried.raw === text ? Math.min(carried.col, text.length) : plainColumnOfCarried(carried);
				if (col !== null && col > 0) onLine += carried.raw === text ? col : rawColumnFor(text, col);
			}
			// The hub still holding THIS editor's own caret (an exact source offset, carried through edits since): put it back
			// exactly. A Compose that took the keyboard and has not moved yet reports nothing, so this is the common case.
			const caret = Math.min(headOk && f.head !== null ? f.head : onLine >= 0 ? onLine : deckEditableOffset(ix, f.unitIndex, f.part), v.state.doc.length);
			v.dispatch({ selection: { anchor: caret }, effects: frameSlide(v, Math.min(deckEditableOffset(ix, f.unitIndex, f.part), caret), caret) });
		}
		// The boot restore's focus lands once this lazy editor arrives, about a second after load: only while nothing else has
		// the keyboard (the author may already be typing in search or chat; the trio's inversion).
		if (f.grab && (f.origin !== 'restore' || !document.activeElement || document.activeElement === document.body)) v.focus();
	}, []);
	// WHERE "JUMP TO BOTTOM" LANDS: the top of the last slide, at the top of the pane (owner, 2026-12-18). `scrollPastEnd()`
	// puts the scroll range's end in the give past the last line, so QuickScroll's own end showed a blank line with the last
	// slide's heading above the pane. The slide's first line of content (`Unit.start`, what a reveal frames) and its last
	// line of text, placed by CodeMirror's own geometry: `lineBlockAt` holds its estimate until the line is drawn, and
	// QuickScroll asks again as it re-aims. A one-slide deck names nothing, so the jump goes to its real end. Length only, not the whole text, to tell a
	// stale outline: this runs on scroll, and a slightly early answer is corrected on the next ask.
	const sourceEnd = React.useCallback((): { top: number; bottom: number } | null => {
		const v = viewRef.current;
		const ix = hubRef.current?.outline();
		if (!v || !ix || ix.units.length < 2 || ix.source.length !== v.state.doc.length) return null;
		const unit = ix.units[ix.units.length - 1];
		const at = Math.min(unit.start, v.state.doc.length);
		// Its last line of text (trailing blank lines are not the slide), for where its content ends.
		let end = Math.min(unit.end, v.state.doc.length);
		while (end > at && /\s/.test(ix.source[end - 1])) end--;
		return { top: v.lineBlockAt(at).top + v.documentTop, bottom: v.lineBlockAt(end).bottom + v.documentTop };
	}, []);
	const endFraming = React.useCallback(() => {
		if (viewRef.current) stopFraming(viewRef.current);
	}, []);
	// Navigation from every other pane. `frame` lane: a held key that crosses three slides in one
	// frame reveals once, the last.
	React.useEffect(() => {
		if (!focusHub) return;
		return focusHub.subscribe(
			(f) => f,
			(f) => {
				const v = viewRef.current;
				if (v && (f.cause === 'nav' || f.cause === 'pick')) revealFocus(v, f);
			},
			{ ignoreOrigin: 'markdown', equals: (a, b) => a.seq === b.seq },
		);
	}, [focusHub, revealFocus]);

	React.useImperativeHandle(ref, () => ({
		findTarget() {
			return cmFindTarget(() => viewRef.current);
		},
		caretColumn() {
			const v = viewRef.current;
			if (!v) return null;
			const head = v.state.selection.main.head;
			const line = v.state.doc.lineAt(head);
			return { col: head - line.from, raw: line.text };
		},
		formatCode() {
			const v = viewRef.current;
			return v ? formatInto(v, true) : Promise.resolve(null);
		},
		fixAll() {
			const v = viewRef.current;
			if (!v) return Promise.resolve();
			// Real lint: apply every autofixable lint-core finding in one undoable pass.
			if (useRealLint && vocabSets && known.size > 0) return runFixAll(v, vocabSets);
			// Fallback: swap each unknown record layout for its nearest known suggestion.
			let text = docString(v.state.doc);
			CLASS_RE.lastIndex = 0;
			text = text.replace(CLASS_RE, (full, name: string) =>
				known.size && !known.has(name) ? full.replace(name, suggestFor(name, known)) : full,
			);
			if (text !== docString(v.state.doc)) {
				v.dispatch({ changes: rewrite(v, text), annotations: editAs.of({ label: 'Fix all', origin: 'lint' }) });
			}
			return Promise.resolve();
		},
		getSelection(): EditorSelection {
			const v = viewRef.current;
			if (!v) return { empty: true, text: '', from: 0, to: 0 };
			const r = v.state.selection.main;
			return { empty: r.empty, text: v.state.sliceDoc(r.from, r.to), from: r.from, to: r.to };
		},
		replaceSelection(text: string, label?: string) {
			const v = viewRef.current;
			if (!v) return;
			const r = v.state.selection.main;
			if (r.empty) return;
			// One undoable transaction; re-select the inserted run so a follow-up refine
			// (or ⌘Z) acts on the same span the author was working.
			v.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: { anchor: r.from, head: r.from + text.length }, annotations: editAs.of(label ? { label, origin: 'ai' } : { label: 'Replace selection' }) });
			v.focus();
		},
		insertAtCaret(build: (lineBefore: string, lineAfter: string) => { back: number; text: string }) {
			const v = viewRef.current;
			if (!v) return false;
			// Mounted is not shown: the phone's Preview pane and the Read stop keep the editor in the
			// tree, hidden and inert. An insert there lands where nobody sees it.
			const dom = v.dom;
			if (dom.closest('[inert]') || dom.getClientRects().length === 0 || getComputedStyle(dom).visibility === 'hidden') return false;
			const r = v.state.selection.main;
			const line = v.state.doc.lineAt(r.from);
			const { back, text } = build(v.state.sliceDoc(line.from, r.from), v.state.sliceDoc(r.to, line.to));
			if (!text) return false;
			const from = Math.max(line.from, r.from - Math.max(0, back));
			v.dispatch({ changes: { from, to: r.to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true, userEvent: 'input', annotations: editAs.of({ label: 'Insert' }) });
			v.focus();
			return true;
		},
		typeTail(text: string) {
			const v = viewRef.current;
			if (!v || !text) return;
			const end = v.state.doc.length;
			// Insert at the tail, caret to the new end, scroll to follow. No userEvent
			// annotation → onUserEdit stays silent (this is the demo, not the author).
			v.dispatch({ changes: { from: end, insert: text }, selection: { anchor: end + text.length }, scrollIntoView: true });
		},
		revealTail() {
			const v = viewRef.current;
			if (!v) return;
			// No changes, no selection — a pure scroll effect, so it cannot disturb what the
			// author (or the value-sync) has in the document, and it is a no-op when the tail
			// is already on screen. `y: 'nearest'` is the same reveal the native typing path
			// performs.
			//
			// THE `yMargin` IS THE TOUR'S OWN CAPTION, and the distinction from the 48px one that
			// was tried and dropped is the whole point. That was a CONSTANT, aimed at WebKit's
			// frame lag, and it measured as a no-op because the lag was not what it was fighting
			// (53px worst gap with it and without). This is a MEASURED occlusion: `y: 'nearest'`
			// lands the tail flush with the bottom edge of the scroller, and on a phone a running
			// tour is painting a 230px gradient over that edge — so the line just typed arrived
			// under the caption, which is what "the editor doesn't follow" looked like on an
			// iPhone.
			//
			// `|| undefined` IS NOT NOISE. CodeMirror's default `yMargin` is 5, not 0
			// (`options.yMargin ?? 5`), and `0` is a value it keeps — so passing a plain 0 when no
			// tour is running would quietly drop the 5px of breathing room this reveal has always
			// had. `undefined` gives the default back, which makes the no-tour path genuinely
			// unchanged rather than nearly so.
			//
			// The margin is CLAMPED to half the usable scroller by `tourChromeOverlap`, because
			// CodeMirror applies `yMargin` at BOTH edges and tests the top one first — see that
			// function's note for the oscillation an unclamped value produces on a short pane.
			v.dispatch({
				effects: EditorView.scrollIntoView(v.state.doc.length, { y: 'nearest', yMargin: tourChromeMargin(v.scrollDOM) || undefined }),
			});
		},
		placeCaret(text: string, offset: number) {
			const v = viewRef.current;
			if (!v) return;
			if (stripBom(docString(v.state.doc)) === text) {
				const at = Math.max(0, Math.min(offset, v.state.doc.length));
				v.dispatch({ selection: { anchor: at }, scrollIntoView: true, annotations: fromValueSync.of(true) });
			} else pendingCaretRef.current = { text, offset };
		},
		resetDoc(text: string) {
			const v = viewRef.current;
			if (!v || docString(v.state.doc) === text) return;
			// Whole-doc replace, right now — the demo's guarantee that the canvas is exactly
			// `text` before the first typeTail (see the handle doc above). Caret to the top.
			v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text }, selection: { anchor: 0 } });
		},
	}));

	// Single init (StrictMode-safe): construct once, never on every render. `value`
	// is the seed doc only — later changes flow through the effect below, not a
	// re-init — so it is deliberately absent from the dep array.
	//
	// ONE EDITOR PER DECK — `docKey` (the deck id) is in the dep array, so opening a different
	// deck builds a new `EditorView` rather than replacing the text inside the old one. The editor
	// used to survive a deck switch, so the swap from deck A's text to deck B's was one more entry
	// in CodeMirror's undo history and one ⌘Z put deck A in front of you. The editor keeps no
	// history now (the Studio's is Filo's, one per deck), but a fresh view per deck still keeps
	// one deck's caret and selection off another (`2026-09-05-markdown-pane-fuzz-findings.md` §10).
	//
	// NO UNDO HISTORY HERE, and no keymap for it. ⌘Z / ⌘⇧Z / Ctrl+Y bubble to the Studio root,
	// which sends them to Filo (studio-filo.ts); `data-filo-owned` on the host tells the root this
	// editor's undo is Filo's. Every change leaves through `onChange` with its edits, and an undo
	// comes back through the `value` sync like any shell write.
	// NOT ON `known`. The layout list arrives a moment after the Studio paints, and rebuilding
	// here then replaced the editor's DOM under whatever the author had just typed: WebKit's own undo
	// step pointed at the removed element, so Safari's Edit → Undo, the iPad keyboard bar and shake
	// sent no `historyUndo` at all (ios-safari-undo, ci-flake-audit §3 (engineering/decisions/2026-11-04): the probe saw the editor
	// element change between a typed word and the undo command). The linter, the only consumer of
	// `known`, is reconfigured in place by the `[vocabSets, known]` effect below.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the editor is rebuilt only on `docKey`/`collabKey`; `value` seeds the doc and is synced separately, `collab` is read at build time through its key, and `known` reaches the linter through its reconfigure effect.
	React.useEffect(() => {
		if (viewRef.current || !hostRef.current) return;
		let stopReading: (() => void) | null = null;
		try {
			const seed = {
					// Canonicalized here because `EditorState.create` runs NO transaction filter — a
					// deck stored with a BOM before this landed would otherwise keep it on screen.
					// THE SHELL'S NEWEST TEXT, not this render's `value`, which can trail it (see `latestValue`). The hub
					// holds that newest text, and the build below restates the view's text to the hub: a view seeded
					// from a trailing `value` moved the hub BACK, and with it the caret's slide and the preview. Measured
					// on WebKit at phone size after typing a deck at 1440 px: the switch to one pane rebuilt the editor
					// from an empty `value` (Delete after select-all, still in a transition), and the preview went to
					// slide 1 for good, 3 runs in 16 under load (logo-wall-revisit.spec.ts).
					doc: collab ? collab.seed() : stripBom(latestValueRef.current?.() ?? value),
					extensions: [
						lineNumbers(),
						// The caret's line, marked as the Playground marks it (owner, 2026-11-12), and standing down while a selection
						// is up (the AA reason is lib/editor-chrome.js `activeLineTheme`'s).
						highlightActiveLine(),
						highlightActiveLineGutter(),
						EditorView.editorAttributes.compute(['selection'], (state): Record<string, string> => (state.selection.ranges.some((r) => !r.empty) ? { class: 'cm-has-selection' } : {})),
						noLeadingBom,
						...(collab ? [collab.extension, EditorState.readOnly.of(collab.readOnly), EditorView.editable.of(!collab.readOnly)] : []),
						// ⌘F opens the Studio's find bar, ahead of the default keymap. Only when a bar is wired: otherwise the
						// browser's own find stays the fallback.
						keymap.of([
							{
								key: 'Mod-f',
								run: () => {
									if (!onFindRef.current) return false;
									onFindRef.current();
									return true;
								},
							},
						]),
						cmFindExtension,
						keymap.of(defaultKeymap),
						// The deck language: CodeMirror's tree built from the deck model, the parser the engine
						// renders with (Segno P4b, lib/deck-language/deck-language.ts), so math, `~~`, tables and the
						// front matter read here as they render. Its front matter is the engine's, as a
						// `Frontmatter` node with the YAML parsed inside: before #1715 a deck's front matter was
						// parsed as a CommonMark SETEXT HEADING (the closing `---` read as the underline) and
						// rendered bold in the accent color, indistinguishable from `# Title`.
						deckMarkdown(),
						// The deck editor was the ONE Studio editing surface with no highlighting at
						// all: it composed `markdown()` + `editorTheme` and no `syntaxHighlighting(…)`,
						// so the deck source rendered as bare text nodes with ZERO token spans, while
						// CodeField (studioHighlight) and the Playground (feybonHighlight) both
						// highlighted. Found while verifying #1720 — a run pointed at this editor
						// measures nothing and reports a pass.
						//
						// `studioHighlight` rather than a bespoke Markdown-only style, so this surface and
						// CodeField cannot drift (syntax-highlight-parity.test.ts pins them per role).
						//
						// WHAT THIS ACTUALLY PAINTS, measured by running the real parser over a deck
						// rather than assumed. An earlier version of this comment claimed the Markdown
						// token set is "heading, emphasis, link, code span, quote"; three of those five
						// get no rule, because `studioHighlight` was written for CSS and JS:
						//
						//   heading (`#`, `##`)          -> --syntax-keyword-ink, weight 600
						//   `<!-- _class: X -->`         -> --text-muted, italic (it is a comment)
						//   front-matter keys            -> --text-heading, colons on --text-muted
						//   link / url                   -> --syntax-keyword-ink, underlined
						//   **strong**, *em*, `code`, "> -> UNSTYLED (no t.strong/t.emphasis/
						//                                 t.monospace/t.quote row in the map)
						//
						// So it is a HEADING SPINE plus quiet metadata, not full colorization — which is
						// the right amount for a writing surface, but it is not what "makes the directives
						// visible at a glance" would suggest: the directives are the QUIETEST thing here,
						// deliberately, because they are chrome an author reads past.
						syntaxHighlighting(studioHighlight),
						acComp.current.of(buildAutocomplete()),
						lintComp.current.of(buildLint()),
						lintGutter(),
						oneLintTooltip,
						editorTooltips,
						editorTheme,
						// Room to breathe past the last line — the give Monaco has by default
						// (`scrollBeyondLastLine`) and CodeMirror ships as a one-line extension.
						// Without it the final line is pinned to the container edge, so the line
						// an author is most often working on is the least comfortable to read
						// (#1290). Not reinvented as padding: `scrollPastEnd` teaches the
						// scroller its real extent, so `scrollIntoView` (revealSlide, the demo's
						// typeTail) can still center the last slide instead of clamping short.
						scrollPastEnd(),
						EditorView.lineWrapping,
						// An inline picture's bytes show as a chip with its size, so the editor never lays out megabytes of base64.
						payloadFold(),
						// A large typed insertion (an IME commit, a drop, dictation) is applied as one transaction, as a paste is.
						largeInsert(),
						// A tap that focuses the editor keeps its caret on a busy phone (#4744).
						tapKeepsCaret(),
						typedTextFirst,
						EditorView.contentAttributes.of({ 'aria-label': 'Deck source' }),
						// FORMAT ON LEAVING THE EDITOR, for the blocks that ask (`@code{format}`, or the
						// deck's `code: format`). The Studio autosaves on every keystroke, so leaving the
						// editor is its "save": formatting while the author types would move the text under
						// the caret, and code mid-edit does not parse anyway (lib/authoring/code-format/).
						EditorView.domEventHandlers({
							blur: (e, view) => {
								// The undo doorbell's ring is not the author leaving: focus comes straight back.
								if (blurToDoorbell(e)) return false;
								if (!view.state.facet(EditorState.readOnly) && wantsFormat(docString(view.state.doc))) void formatInto(view, false);
								return false;
							},
						}),
						ghostCaret,
						EditorView.updateListener.of((u) => {
							const hub = hubRef.current;
							// The value-sync pushing the SHELL's text in is not an author move: the hub
							// already has that text from the shell, and the caret it leaves is the editor's
							// own mapping, not a place the author chose.
							const fromSync = u.transactions.some((tr) => tr.annotation(fromValueSync));
							// The author acted (a click, a select-all, typing): a reveal still parked for text this view
							// did not hold yet is stale, and landing it later would move the caret out from under them
							// (a select-all collapsed to a slide's start, and the next Delete removed one character).
							if (pendingRevealRef.current && u.transactions.some((tr) => tr.annotation(Transaction.userEvent) !== undefined)) pendingRevealRef.current = null;
							if (u.docChanged) {
								// CANONICAL ON THE WAY OUT — see the `noLeadingBom` note above. A document seeded
								// before the filter landed can still hold a leading BOM, and `source` is what the
								// preview renders, the export ships and the autosave stores, so it is this boundary
								// that has to hold rather than the filter alone.
								const text = stripBom(docString(u.state.doc));
								// The hub first, with the editor's own account of what changed: a text diff
								// cannot tell which of two equal-looking edits the author made, and the slide
								// ids that keep the rail stable depend on it.
								if (hub) revRef.current = hub.update(text, { span: changedSpan(u.changes), by: isAuthorEdit(u) ? 'markdown' : 'sync' });
								// A sync echoing the very text it was handed is not news to the shell — see
								// `syncedValueRef`.
								if (!fromSync || text !== syncedValueRef.current) onChangeRef.current(text, fromSync ? undefined : editorChange(u));
								// A genuine authoring edit carries a userEvent annotation; the
								// external value-sync dispatch (deck switch, AI apply, restore)
								// does not — so this fires for typing/paste/delete only.
								if (u.transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move'))) {
									onUserEditRef.current?.();
								}
							}
								// A Live peer's edit only MAPS this editor's caret, and the hub maps the focus through the same
								// change itself, keeping it on the slide the reader was on. Reported here, the mapped caret would
								// override that: an insertion at the caret leaves it on the near side, inside the new text, and
								// pulled a Live viewer onto a slide a peer had just added (2026-10-27-slide-structure-strip.md
								// §10). Every other change reports as before: a lint fix that replaces the whole text maps the
								// caret to 0 here but to the END in the hub, and the report is what keeps the two in step.
								const isPeer = collabRef.current?.isPeer;
								const fromPeer = !!isPeer && u.transactions.some((tr) => isPeer(tr));
								// ...and the caret follows the hub when the hub kept the reader on a slide the mapped caret left: a
								// caret at the top of a slide stays on the near side of a peer's insertion, inside the new slide,
								// where the reader's next arrow press or keystroke would land. Deferred, since an update listener
								// may not dispatch; dropped if anything changed the text in between.
								if (fromPeer && hub && u.state.selection.main.empty) {
									const f = hub.get();
									const ix = hub.outline();
									const doc = u.state.doc;
									if (f.head !== null && f.head !== u.state.selection.main.head && f.head <= doc.length && ix && partAt(ix, u.state.selection.main.head)?.unit !== f.unitIndex) {
										const to = f.head;
										const v = u.view;
										queueMicrotask(() => {
											if (v.state.doc === doc && v.state.selection.main.empty) v.dispatch({ selection: { anchor: to } });
										});
									}
								}
								if (u.selectionSet || (u.docChanged && !fromPeer)) {
									// THE CARET, to the hub: where it is and the line it is on. Constant work per
									// update (a binary search in the hub), and the hub publishes only when a
									// subscriber's selected value changed — so an arrow press along a line costs
									// the rail and the shell nothing.
									const sel = u.state.selection.main;
									// `quiet` when no transaction is the author's: the editor's own reveal of what another
									// pane asked for. The hub then keeps that pane's page choice (see `report`).
									if (hub && !fromSync) hub.report('markdown', { head: sel.head, anchor: sel.anchor, line: u.state.doc.lineAt(sel.head).text, rev: revRef.current, quiet: !u.transactions.some((tr) => tr.annotation(Transaction.userEvent) !== undefined) });
									// Emit selection emptiness transitions only (gates the Refine control).
									const hasSel = !u.state.selection.main.empty;
									if (hasSel !== lastHasSelRef.current) {
										lastHasSelRef.current = hasSel;
										onSelectionChangeRef.current?.(hasSel);
									}
								}
						}),
					],
			};
			const view = new EditorView({ parent: hostRef.current, state: EditorState.create(seed) });
			// Every lint fix button in this page fires once (lib/fire-once.js): idempotent, so each new view may call it.
			guardFireOnce(view.dom.ownerDocument);
			viewRef.current = view;
			onViewRef.current?.();
			// A READER'S SCROLL MOVES THE FOCUS (lib/reading-follow.ts): the preview follows the slide at the reading line.
			stopReading = followReader(view.scrollDOM, () => hubRef.current, 'markdown', (ol) => readingLayout(view, ol, revRef.current));
			// THE LATEST-REF BELONGS TO THE COMPONENT, NOT THE VIEW, so a new view leaves it holding
			// the OLD one's answer — and the update listener above only emits on a CHANGE, so
			// nothing corrects it.
			//
			// SELECTION — ALWAYS, on every build. It gates a control ("Refine"), so it has to match
			// the view that is actually on screen, and the emit-on-change comparison is what keeps
			// that quiet: a first mount with an empty selection says nothing, because `false` is
			// already what the ref holds. (A carried editor state once brought a live selection back
			// after a Compose round trip with no announcement: measured, selection 0–1924 and no
			// Refine button. The carry is gone with the editor's own history; the rule stays.)
			const hasSel0 = !view.state.selection.main.empty;
			if (hasSel0 !== lastHasSelRef.current) {
				lastHasSelRef.current = hasSel0;
				onSelectionChangeRef.current?.(hasSel0);
			}
			// A NEW VIEW FOLLOWS THE FOCUS; it does not announce its own caret. A view built after
			// a Compose round trip, or for a deck switch, starts at the top, which is not where the
			// author is now. The hub is
			// (the slide the rail and preview show), so the view moves to it. Before Fuoco this
			// was a `lastSlideRef` seeded under rules that took three defects to get right.
			// The view's text is the shell's text, which the hub already holds (the shell feeds it
			// during render, before this effect): restate the revision this view's reports carry.
			// A view built without a dispatch — a deck switch — otherwise kept the PREVIOUS deck's
			// revision, and the hub dropped every caret report as stale until the next keystroke.
			const hub = hubRef.current;
			revRef.current = hub ? hub.update(stripBom(docString(view.state.doc)), { by: 'sync' }) : undefined;
			const f = hub?.get();
			// Taking the keyboard, or carrying a line or an offset: put the caret where it belongs even on the slide the view
			// opened on (slide 1), whose offset 0 is inside the front-matter fence (the trio's checker). Otherwise a view on the
			// focused slide stays put, as before.
			const again = rebuiltRef.current?.deck === docKey ? rebuiltRef.current : null;
			rebuiltRef.current = null;
			const take = !!focusOnMountRef.current?.() || !!again;
			if (f && f.unitIndex >= 0) revealFocus(view, f, !take && !f.line && f.head === null);
			if (again) view.dispatch({ selection: { anchor: sameCaret(again.text, again.head, docString(view.state.doc)) }, scrollIntoView: true });
			if (take) view.focus();
		} catch {
			setFailed(true);
		}
		return () => {
			stopReading?.();
			const v = viewRef.current;
			// Built again for the same deck (a live session starts it afresh): the author keeps typing where they were.
			rebuiltRef.current = v?.hasFocus ? { deck: docKey, text: docString(v.state.doc), head: v.state.selection.main.head } : null;
			v?.destroy();
			viewRef.current = null;
			// This editor's lint answers die with it. Withdraw them, so a consumer holding a
			// count (the Fix-all gate) falls back to its own estimate rather than gating on a
			// number for a surface that is no longer on screen — reaching Compose UNMOUNTS this.
			onLintCountsRef.current?.(null);
			// AND SO DOES ITS SELECTION. `hasSelection` gates "Refine", which lives in the toolbar
			// band ABOVE both editors — so it stays on screen after this one is gone. Select text,
			// switch to Compose, and Refine was still offered over an editor that no longer
			// exists; pressing it answered "Select some text in the editor to refine first."
			// Pre-existing rather than introduced here, but it is the same control, the same
			// channel and the same dead-button symptom as the rebuild case above, so it is fixed
			// with it rather than filed (#18, on-path).
			lastHasSelRef.current = false;
			onSelectionChangeRef.current?.(false);
		};
	}, [docKey, collabKey]);

	// Reconfigure the completion when its vocabulary changes (a saved finish appears,
	// a local layout is added) — so it offers the fresh set without a remount.
	// biome-ignore lint/correctness/useExhaustiveDependencies: compsKey/finishKey/classKey/paletteKey/modifierKey/registersKey are the stable content-proxies (completionVocab is set once, after its fetch; completionLoading flips once, when the catalog lands); buildAutocomplete reads the live props.
	React.useEffect(() => {
		const view = viewRef.current;
		if (view) {
			// A reconfigure builds the completion sources anew. CodeMirror matches its open query to a source by identity, so it
			// finds none, keeps the menu disabled, and asks the new sources again about 100 ms later (its typing delay), now as
			// an IMPLICIT ask. The Studio's source answers an implicit ask at an empty value with nothing, so the menu an author
			// had opened with Ctrl-Space closed, with no note, when the modifier vocabulary landed just after the catalog
			// (StudioShell `loadCompletionVocab`, #4120). So an author's ask is asked again explicitly, from the new sources:
			// a menu on screen, or a Ctrl-Space still waiting for its answer (it waits ~50 ms before it runs, and a vocabulary
			// landing then lost it too, with a false "No suggestions here"). A query pending from typing is left to answer as
			// typing does, so a rebuild never opens a menu nobody asked for.
			const shown = completionStatus(view.state) === 'active' && currentCompletions(view.state).length > 0;
			const askedByKey = hasPendingAsk(view);
			view.dispatch({ effects: acComp.current.reconfigure(buildAutocomplete()) });
			if (shown || askedByKey) startCompletion(view);
		}
		// The ready signals, read by tests: whether Ctrl-Space still waits on the layout catalog ("ready" means no longer
		// loading: the catalog arrived, or the shell stopped retrying it, StudioShell `catalogLoading`), and whether the
		// modifier vocabulary has arrived (it lands after the catalog).
		if (hostRef.current) {
			hostRef.current.dataset.completion = completionLoading ? 'loading' : 'ready';
			hostRef.current.dataset.completionVocab = completionVocab ? 'ready' : 'loading';
		}
	}, [compsKey, finishKey, classKey, paletteKey, modifierKey, registersKey, completionVocab, completionLoading]);

	// Reconfigure the linter when the vocab set changes, so a freshly-saved finish
	// stops being flagged `unknown-finish` inline (the Coach panel already reacts).
	// biome-ignore lint/correctness/useExhaustiveDependencies: vocabSets/known are the reactive inputs; buildLint reads the live props.
	React.useEffect(() => {
		viewRef.current?.dispatch({ effects: lintComp.current.reconfigure(buildLint()) });
	}, [vocabSets, known]);

	// A new measurement from the preview re-runs the lint pass, so the warning appears (or clears)
	// without waiting for the next keystroke. Keyed on the content, not the object identity. The
	// `relint` effect, not `forceLinting`, which does nothing to a linter with no pass scheduled.
	const measuredKey = `${measuredSparks ? `${measuredSparks.slideIndex}|${measuredSparks.reports.map((r) => `${r.src}>${r.to}`).join(',')}` : ''}#${measuredPhoto ? `${measuredPhoto.slideIndex}|${measuredPhoto.verdict.low}|${measuredPhoto.verdict.message}|${measuredPhoto.verdict.fix}` : ''}`;
	const lastMeasuredKey = React.useRef('#');
	React.useEffect(() => {
		// Nothing measured before and nothing now: no pass to re-run (and forcing one on mount
		// would run the linter before the real lint core is configured).
		if (measuredKey === lastMeasuredKey.current) return;
		lastMeasuredKey.current = measuredKey;
		viewRef.current?.dispatch({ effects: relint.of(null) });
	}, [measuredKey]);

	// External value changes — a version restore, an AI apply, a surgical slide-settings or
	// note write — replace the doc without losing the editor. Two shapes:
	//  • a LOCALIZED change dispatches only the changed span, so CodeMirror maps the caret
	//    through it and the author's cursor stays where it was;
	//  • a WHOLESALE replace resets the cursor to the top, because the old caret is
	//    meaningless in the new document and mapping it to the end fires a spurious
	//    cursor→preview jump to the last slide.
	// (The demo types through the `typeTail` handle, a native insert — NOT this path — so a
	// growing deck never round-trips as a full replace here.)
	//
	// A DECK SWITCH NO LONGER REACHES THE REPLACE. It rebuilds the view instead (see the init
	// effect), and React runs that effect first, so by the time this one runs the new view is
	// already seeded with the new deck's text and it returns at the guard below.
	React.useEffect(() => {
		const v = viewRef.current;
		// Bound to a live session: the binding carries every change (see `collab`).
		if (collabRef.current) return;
		if (!v || value === docString(v.state.doc)) return;
		// A trailing echo of the author's own typing, not a write (see `isStaleEcho`).
		if (isStaleEchoRef.current?.(value)) return;
		// A trailing render of any older text: the shell already holds a newer one, and the render that carries it
		// follows. A view built in between starts from that newer text, so syncing this one back would undo it.
		const behind = () => {
			const latest = latestValueRef.current?.();
			return latest !== undefined && latest !== value;
		};
		if (behind()) return;
		// Letters the editor has not read yet reach the shell first, which puts them into its newest text (`setSourceFromEditor`).
		// That text comes with a render of its own.
		readTypedText();
		if (behind() || value === docString(v.state.doc)) return;
		const old = docString(v.state.doc);
		// Minimal diff — the common prefix/suffix the two docs share.
		const minLen = Math.min(old.length, value.length);
		let p = 0;
		while (p < minLen && old.charCodeAt(p) === value.charCodeAt(p)) p++;
		let suf = 0;
		while (suf < minLen - p && old.charCodeAt(old.length - 1 - suf) === value.charCodeAt(value.length - 1 - suf)) suf++;
		const from = p;
		const toOld = old.length - suf;
		const insert = value.slice(p, value.length - suf);
		// A LOCALIZED change (a surgical slide-settings / note write) PRESERVES the caret:
		// dispatch only the changed span so CodeMirror maps the selection through it. Under the
		// old modal the caret-reset was invisible; beside the open Inspector column it was a
		// visible jump to doc-top. A WHOLESALE replace (restore / AI apply) resets to the top —
		// the old caret is meaningless in the new doc. Either way the dispatch carries
		// `fromValueSync`, so the caret it leaves is not reported as the author's: where the
		// author is after a shell edit is the shell's call (`go(…, { after })`), not this
		// mapping's.
		const localized = toOld - from <= old.length / 2 && insert.length <= value.length / 2;
		syncedValueRef.current = value;
		if (localized) {
			const change = { from, to: toOld, insert };
			// Map the WHOLE selection, not just its head: a select-all, or any range the author holds,
			// keeps both ends through a write elsewhere. Mapping only the head collapsed it to a caret,
			// so a Delete pressed next removed one character instead of the selection. The bias (1)
			// keeps a caret sitting at the write's start after the inserted text, as before.
			// A range strictly inside the replaced span maps its two ends to opposite sides of the insert
			// (CodeMirror keeps a range from growing), which leaves it inverted and makes the next edit
			// throw; such a range has nothing left to hold, so it becomes a caret at its far end, which
			// is where the old head-only mapping put it.
			const mapped = v.state.selection.map(ChangeSet.of(change, old.length), 1);
			const selection = CmSelection.create(
				mapped.ranges.map((r) => (r.from > r.to ? CmSelection.cursor(Math.max(r.anchor, r.head)) : r)),
				mapped.mainIndex,
			);
			v.dispatch({ changes: change, selection, annotations: fromValueSync.of(true) });
		} else {
			v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value }, selection: { anchor: 0 }, annotations: fromValueSync.of(true) });
		}
		// An undo's caret goes where its change was, once its text is here.
		const caret = pendingCaretRef.current;
		pendingCaretRef.current = null;
		if (caret && caret.text === value) v.dispatch({ selection: { anchor: Math.max(0, Math.min(caret.offset, v.state.doc.length)) }, scrollIntoView: true, annotations: fromValueSync.of(true) });
		// A navigation that was waiting for this text (see `revealFocus`) lands now.
		const parked = pendingRevealRef.current;
		if (parked) revealFocus(v, parked);
	}, [value, revealFocus]);

	if (failed) {
		return (
			<textarea
				className={className}
				style={{ width: '100%', height: '100%', resize: 'none', border: 'none', outline: 'none', background: 'var(--bg)', color: 'var(--text-body)', fontFamily: 'var(--font-mono)', fontVariantLigatures: 'none', fontSize: 13, padding: 14, lineHeight: 1.85 }}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				spellCheck={false}
				aria-label="Deck source"
			/>
		);
	}
	return (
		<>
			<div ref={hostRef} data-filo-owned="" className={className} style={{ height: '100%', overflow: 'auto' }} />
			{/* Whichever of the host or `.cm-scroller` scrolls on this engine, the capturing listener finds it. */}
			{/* A jump is the author's gesture: it ends a rail pick's framing, which would otherwise pull the view back to the
			    picked slide on the next visual-viewport resize (a keyboard, iOS's toolbar) within its 3 s (followups.d/3677). */}
			<QuickScroll root={hostRef} label="source" endAt={sourceEnd} onJump={endFraming} />
		</>
	);
});

// Throwaway: makes this build differ from the last one.
Object.assign(globalThis, { __throwaway: 2 });
