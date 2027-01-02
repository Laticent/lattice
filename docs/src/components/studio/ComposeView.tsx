import { Link2 } from 'lucide-react';
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { inputRules, textblockTypeInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { Mark, type MarkType, type Node as PMNode, type ResolvedPos, Slice } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem } from 'prosemirror-schema-list';
import { search } from 'prosemirror-search';
import { type Command, EditorState, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from 'prosemirror-state';
import { goToNextCell, isInTable, tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { FOCUS_RETURN } from '@/components/ui/focus-return';
import { QuickScroll } from '@/components/ui/quick-scroll';
import { CHANGE_FLASH_CSS, changeFlashPlugin, diffFlash, type FlashSpec, flashKey } from '@/lib/compose/change-flash';
import { defaultFenceTag, exitCodeOnBlankLine, indentInCode, isInCode, leadingTag, type SlideFences, slideClassToken } from '@/lib/compose/code-commands';
import { codeEdgePlugin, stepIntoCode, stepOutOfCode } from '@/lib/compose/code-edge';
import { type CommentKind, commentInner, commentKind, editableNote, stripChannelPrefix, writeNote } from '@/lib/compose/comment-block';
import { deckSchema, deckToDoc, type EmitBaseline, emitDeck, initBaseline, rebaselineSlides, serializeSlideNode } from '@/lib/compose/deck-doc';
import { classPayloadOf, slideClassOf } from '@/lib/compose/deck-source';
import { doubleClickCaretPlugin } from '@/lib/compose/double-click-caret';
import { deckFenceTags, highlightLanguageFor, isEngineFence } from '@/lib/compose/fence-catalog';
import { closeFiloGroup, closesFiloGroup, historyTransaction, isFiloHistory } from '@/lib/compose/filo-history';
import { composeFindTarget } from '@/lib/compose/find-target';
import { type HeldSlide, heldAt, holdSlide } from '@/lib/compose/held-slide';
import { descriptionAsAlt, insertImage, insertImageBlocker } from '@/lib/compose/image-objects';
import { type InlineKernels, inlineObjectsPlugin, isSilentPass, normalizeDeck, type ObjectsPluginOptions, type OpenObject, objectNodeView, onObjectsDrawn, onObjectsRepaint, type PluginKindEntry, repaintObjects, setPluginKindProvider, setPosterResolver } from '@/lib/compose/inline-objects';
import { insertLineBreak } from '@/lib/compose/line-break-command';
import { linkAt, linkBlocker, selectedLink, startLink } from '@/lib/compose/link-commands';
import { markdownClipboardPlugin } from '@/lib/compose/markdown-clipboard';
import { addPaneTitle, applyPaneChoice, type PaneChoice, type PaneDirection, type PaneInfo, paneChoices, paneFit, paneLabel, paneMarkerGuard, paneOwnsTitles, paneStarter, slidePanes, starterEditable } from '@/lib/compose/pane-model';
import { type PaneCatalogRow, paneNeedsFrom } from '@/lib/compose/pane-needs';
import { takePendingSelection } from '@/lib/compose/pending-selection';
import { applyPaint, drawnFromSettings, drewSection, headingOf, PaintMemo, PILL_SELECTOR, pillLabel, readSlidePaint, rowsOf, rowTexts, sameLabels, shapeKey } from '@/lib/compose/pill-context';
import { contextClasses, liveFrame, pillSheetReady, releasePillSheet, syncPillSheet } from '@/lib/compose/pill-sheet';
import { pointerFocusCaret } from '@/lib/compose/pointer-focus-caret';
import { activeRegister, applicableRegisters, applyRegister, type Reg, type SlideBlocks, type SlideHeadings, } from '@/lib/compose/registers';
import { updateKeepingSlides } from '@/lib/compose/root-attrs';
import { selectionSpansSlides, selectSlideThenDeck, touchesLockedSlide } from '@/lib/compose/selection-commands';
import { slideChange } from '@/lib/compose/slide-change';
import { applySlideLayout, layoutBlocker, restoreSlide, type SlideLayoutChoice, slideFit, slideLayout, slideStarter } from '@/lib/compose/slide-layout';
import { stripCellSpans, tabToNextCellOrAddRow } from '@/lib/compose/table-commands';
import { takeUnwritten, type Unwritten } from '@/lib/compose/unwritten';
import { isBlankDeck } from '@/lib/deck-empty';
import { type CarriedColumn, lineOffsetIn, plainColumnOf, plainColumnOfCarried, plainLine, rawColumnFor } from '@/lib/deck-outline/caret-line';
import { ensurePluginData } from '@/lib/ensure-plugin-data';
import type { FindTarget } from '@/lib/find-types';
import { afterFirstLayout } from '@/lib/first-layout';
import type { Outline } from '@/lib/fuoco/outline';
import { notify } from '@/lib/notify';
import { altFromAssetName } from '@/lib/photo-alt';
import { pastEndRoom } from '@/lib/quick-scroll';
import type { ReadingLayout } from '@/lib/reading-follow';
import { hasFinePointer } from '@/lib/use-breakpoint';
import { cn } from '@/lib/utils';
import { type Anchor, holdAcrossWidth, pickAnchor, type WidthAnchor } from '@/lib/width-anchor';
import { titleFallback, titleGuess } from '../../../../lib/authoring/title-guess.mjs';
import { readEditMarker } from '../../../../lib/core/cell-marker-edit.mjs';
// A DEFAULT import: it is a CommonJS leaf (docs/src/plugins/vite-cjs-lib-dev.mjs).
import stateMarks from '../../../../lib/core/checks-registry.js';
import { readMetaField } from '../../../../lib/core/meta-edit.mjs';
import { CodeControls, FencePicker } from './code-controls';
import { FormatMoreMenu } from './FormatMoreMenu';
import { InsertControls } from './InsertControls';
import { imageNodeView, pictureUrlNow } from './image-node-view';
import type { LinkEdit } from './LinkPanel';
import type { Known } from './live/text-carry';
import { applyOnto } from './live/text-rebase';
import { type MarkerEdit, MarkerPicker } from './MarkerPicker';
import type { BeginPanelSession, PanelEditSession } from './panel-session';
import { mathInlineNodeView, rawBlockNodeView } from './raw-node-view';
import { blurToDoorbell, undoChord, undoOwner } from './studio-filo';
import { TableControls } from './table-controls';
import { registerValue } from './theme-register';
import { loadTitleWriter } from './title-writer';
import { tourChromeOverlap } from './tour-chrome';
import { useRailLayout, useVisualViewport } from './use-visual-viewport';

// The inline object editor is lazy, like IconGrid: none of it is in the Studio's startup JavaScript.
const InlineObjectEditorHost = React.lazy(() => import('./InlineObjectEditor'));
// The Library photo picker loads the first time the Image door is used, as the icon grid does.
const PhotoPicker = React.lazy(() => import('./PhotoPicker'));
// The link panel loads the first time a link is opened or added.
const LinkPanel = React.lazy(() => import('./LinkPanel'));

const { stateClassesFor } = stateMarks;

// The slide divider borrows the deck's TRIM SPECTRUM (`trim-spectrum:`) — the same
// register that colors the rendered deck's `hr` rules, table rails, and timeline spine —
// so the Compose dividers preview the deck's chosen trim rather than a flat neutral line.
// Values mirror trim-spectrum-catalog.ts: quiet (an accent-tinted hairline, the default),
// restrained (a single-hue accent ramp), full (the full deck `--spectrum`, accent-ramp
// fallback when `--spectrum` isn't in scope). Returns the CSS the divider paints.
function trimGradient(source: string): string {
	switch (registerValue(source, 'trim-spectrum')) {
		case 'full':
			return 'var(--spectrum, linear-gradient(90deg, var(--accent,#006fa8), color-mix(in oklab, var(--accent,#006fa8) 40%, var(--bg,#fff))))';
		case 'restrained':
			return 'linear-gradient(90deg, var(--accent,#006fa8), color-mix(in oklab, var(--accent,#006fa8) 35%, var(--bg,#fff)))';
		default:
			return 'color-mix(in oklab, var(--accent,#006fa8) 55%, var(--border,#e4eaf2))';
	}
}

// The Compose editing MODE, on ProseMirror (Option B, one true document), dressed
// in the Quiet Page: a serif writing surface whose only chrome is a QUIET GRAMMAR
// GUTTER on the left — Feybon's registers (H1/H2/Eyebrow/Insight/Note), faint at
// rest, LIT for the block the caret is in, click-to-apply. H1 and H2 are the slide's title (design/editorial.md
// §One title per slide, one heading per pane). The empty margin becomes
// the toolbar; restraint stays. One document → selection/copy/undo span slides.

// `fold` is the order the styles move into the More menu when the pane is too narrow for all six: the least used first,
// counted over the 445 example decks (4,263 slides, 2026-12-07): H2 3148, eyebrow 1798, subtitle 575, H1 574, key
// insight 178, below-note 64. The CSS (`cs-fmt-fold-N`) hides fold 1 first; see the pill's container queries.
const REGISTERS: { key: Reg; glyph: string; label: string; mono?: boolean; fold: number }[] = [
	{ key: 'h1', glyph: 'H1', label: 'Big title', mono: true, fold: 3 },
	{ key: 'h2', glyph: 'H2', label: 'Title', mono: true, fold: 6 },
	{ key: 'eyebrow', glyph: '·e·', label: 'Eyebrow', mono: true, fold: 5 },
	{ key: 'subtitle', glyph: '·s·', label: 'Subtitle', mono: true, fold: 4 },
	{ key: 'insight', glyph: '❦', label: 'Key insight', fold: 2 },
	{ key: 'note', glyph: '—', label: 'Below-note', fold: 1 },
];
/** The accessible name of a style button: a glyph with a letter or digit in it leads, so a speech user can say what they see (WCAG 2.5.3). */
const registerName = (meta: (typeof REGISTERS)[number]) => (/[A-Za-z0-9]/.test(meta.glyph) ? `${meta.glyph} ${meta.label.toLowerCase()}` : meta.label);

// Whether a mark is on across the current selection (or in the stored marks at an
// empty caret) — drives the floating bar's pressed state.
function markActive(state: EditorState, type: MarkType): boolean {
	const { from, to, empty, $from } = state.selection;
	if (empty) return !!type.isInSet(state.storedMarks || $from.marks());
	return state.doc.rangeHasMark(from, to, type);
}

// The floating selection bar's model: where to sit (viewport coords, so it portals to
// <body> and dodges the surface's `overflow:hidden` + `container-type` clipping) and
// which inline marks are live. null = no non-empty text selection, so no bar.
type SelBar = { left: number; top: number; below: boolean; strong: boolean; em: boolean; code: boolean; link: boolean };

// The floating bar shows ONLY on a fine-pointer/hover device (desktop). On touch, the OS
// selection menu (Cut/Copy/Paste + Format B/I/U) owns formatting — our bar would fight it,
// stacking on top of the native popover (the iOS screenshots). So on coarse pointers we
// stand down and let the OS menu drive; its Bold/Italic map to our marks, Underline no-ops.
function canFloatBar(): boolean {
	return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function computeSelBar(view: EditorView): SelBar | null {
	if (!canFloatBar()) return null;
	const { state } = view;
	const sel = state.selection;
	if (sel.empty || !(sel instanceof TextSelection)) return null;
	const start = view.coordsAtPos(sel.from);
	const end = view.coordsAtPos(sel.to);
	const anchorTop = Math.min(start.top, end.top);
	// Near the top of the viewport there's no room above — flip below the selection.
	const below = anchorTop < 56;
	return {
		left: (start.left + end.left) / 2,
		top: below ? Math.max(start.bottom, end.bottom) : anchorTop,
		below,
		strong: markActive(state, deckSchema.marks.strong),
		em: markActive(state, deckSchema.marks.em),
		code: markActive(state, deckSchema.marks.code),
		link: selectedLink(state) !== null,
	};
}

// ── Tables ──────────────────────────────────────────────────────────────────
// The pure table commands live in `@/lib/compose/table-commands` (shared with TableControls);
// the divider-bar controls are the React `TableControls` island, mounted into a pill slot.
// We expose NO merge/split and NO column-resize — neither survives the GFM round-trip
// (2026-07-19-compose-table-editing.md, Axis B).

// The structural guard (the adversarial trio's CRITICAL). Two invariants a stray keystroke
// must never break: (1) the slide COUNT can't change from editing — Backspace at a slide
// start, Delete at its end, or a cross-slide selection-delete would otherwise `joinBackward`
// two slides into one, silently dropping the merged-away slide's `_class`; (2) a LOCKED
// slide (one whose prose Compose can't round-trip — a table, block HTML, strikethrough…)
// can't be edited, so its node identity never changes and `emitDeck` always re-emits its
// exact `raw` bytes. Selection-only transactions (no doc change) always pass, so you can
// still put the caret in / copy from a locked slide.
export function structuralGuard() {
	return new Plugin({
		filterTransaction(tr, state) {
			if (!tr.docChanged) return true;
			// A deliberate slide op (insert/delete/move from the slide rail) is allowed to
			// change the count and touch locked slides — it's intentional, not an accident.
			if (tr.getMeta('slideOp')) return true;
			// UNDO / REDO ARE NEVER FILTERED (Filo's, marked `FILO_HISTORY`: Compose keeps no history of its own). Every rule below reasons about the author's
			// CURRENT selection, and a history transaction has no such intent to read: it
			// restores a document state this guard already approved once. Judging it by the
			// caret that happens to be sitting there when ⌘Z is pressed is a category error,
			// and it was a destructive one — after ⌘A ⌘A Delete the caret is a collapsed
			// selection in the single remaining slide, so the restore looked exactly like an
			// accidental merge and was rejected. The deck wipe stood and ⌘Z did nothing.
			//
			// This hole predates the selection rule (an undo of a `slideOp` rail-delete was
			// rejected the same way), but the ⌘A path is what made it reachable by a
			// documented shortcut, so it is fixed here rather than filed.
			if (isFiloHistory(tr)) return true;
			const oldDoc = state.doc;
			const newDoc = tr.doc;
			// A locked slide is immutable, whatever else this transaction does. Checked by
			// NODE IDENTITY across the whole doc rather than index-for-index: a deliberate
			// cross-slide edit changes the count, which shifts every slide after it, and the
			// old index comparison then reported all of them as modified.
			if (touchesLockedSlide(oldDoc, newDoc)) return false;
			if (oldDoc.childCount === newDoc.childCount) return true;
			// The slide COUNT changed. That is the accident this guard was written for — a
			// Backspace at a slide boundary silently merging two slides — UNLESS the author
			// had deliberately selected across the boundary first (#1650). ⌘A⌘A then Delete,
			// a drag across two slides then Cut, and typing over such a selection are all
			// intentional; the pre-transaction selection is what tells them apart, and it
			// distinguishes them for EVERY route at once (keystroke, cut, paste, drop)
			// instead of one keymap entry at a time.
			//
			// EXCEPT for a PASTE or a DROP, where the selection is the wrong question and
			// asking it made multi-slide paste silently impossible. Reading the selection
			// works for a keystroke because a caret sitting at a slide join is genuinely
			// ambiguous — one Backspace there is far more often an accident than an intent to
			// merge. A paste carries its own intent: the author put slides on the clipboard
			// and asked for them here. Judged by the selection, every useful multi-slide paste
			// was rejected — copy three slides, click at the end of the deck, ⌘V, and NOTHING
			// happened, with no message. Measured: pasting a seven-slide clipboard at a caret,
			// over one slide's selection, and into an emptied deck all left the deck exactly as
			// it was; the only case that appeared to work was pasting the whole deck over a
			// whole-deck selection, which "worked" only because seven slides replaced seven.
			// So you could never GROW a deck by pasting, which is how a non-technical author
			// duplicates a section.
			//
			// PASTE ONLY — NOT DROP, and that distinction was measured, not assumed. An earlier
			// version of this line exempted `uiEvent: 'drop'` too, on the same "the author
			// declared intent" reasoning. A drop does not carry it: prosemirror-view's
			// `handleDrop` puts a `deleteSelection()` AND a `replaceRange()` in ONE transaction,
			// so dragging a slide's whole selected content into a neighbor empties the source
			// slide, invalidates its `block+` content, and ProseMirror removes the node. On the
			// real Studio that silently took a 7-slide deck to 6 and dropped the `big-number`
			// slide's `_class` — the exact accident the paragraph above says this guard exists
			// to prevent, reachable by an ordinary mouse gesture. Undo restored it, which is
			// mitigation, not permission.
			//
			// This sits AFTER the locked-slide check on purpose: a paste may add slides, and it
			// still may not silently rewrite one Compose cannot round-trip.
			if (tr.getMeta('paste') || tr.getMeta('uiEvent') === 'paste') return true;
			return selectionSpansSlides(state.selection);
		},
	});
}

// Collapse is view-only state that must OUTLIVE a nodeView recreation (a real click can
// make ProseMirror rebuild the slide's view), so it lives in a plugin as a node decoration
// — not on the SlideView instance. Toggling dispatches a `collapseKey` meta (doc unchanged,
// so the structural guard waves it through); the decoration maps through edits, and each
// SlideView reads it in its constructor/update to add the `cs-collapsed` class.
export const collapseKey = new PluginKey<DecorationSet>('cs-collapse');

/**
 * The identity of a slide ACROSS a full re-import — its serialized source chunk.
 *
 * Node identity carries collapse through an in-Compose `slideOp` (below), but it cannot
 * survive `resyncFrom`, which throws the whole `EditorState` away and re-parses the deck
 * from source. Every slide op that lives OUTSIDE Compose goes that way — the rail's
 * add/duplicate/move/delete, the add-slide gallery, a switch to Markdown and back — so
 * collapse was wiped by all of them while the unit tests, which only exercise the
 * `slideOp` path, stayed green. From the author's seat: you fold a slide away, do one
 * ordinary thing, and it is open again. The chunk is the right key because these ops
 * MOVE and REORDER slides without rewriting their text: matching on it follows the slide
 * to its new index, drops a slide that was deleted, and leaves an inserted one open.
 *
 * WHAT THIS DOES NOT GUARANTEE: slides with IDENTICAL content share a key, so the greedy
 * match may fold a different one of them than the author folded. Measured on a deck of
 * near-identical slides — fold index 3, resync, the fold lands on index 1. Only one slide
 * folds either way (the match is one-for-one) and collapse is view-only, so the cost is a
 * fold in the wrong place, not lost work; but "follows its slide" is true for distinct
 * slides, not for a deck of duplicates.
 */
export function slideKeyOf(node: PMNode): string {
	// Serialize BOTH sides rather than trusting `raw`: `raw` is the original chunk, so it is
	// stale for a slide the author edited in Compose, and the two sides would not match.
	return serializeSlideNode(node);
}

/** The chunk keys of every currently-collapsed slide, oldest-first. Read before a resync. */
export function collapsedKeys(state: EditorState): string[] {
	const set = collapseKey.getState(state);
	if (!set) return [];
	const keys: string[] = [];
	for (const d of set.find()) {
		const n = state.doc.nodeAt(d.from);
		if (n?.type.name === 'slide') keys.push(slideKeyOf(n));
	}
	return keys;
}

/** The offsets of the slides a restore folds: each remembered key claims the FIRST slide that still matches it and is not already claimed
 *  (greedy, one-for-one; see the plugin below). One matcher for the plugin and for the load caret, so the two cannot disagree on which slides are folded. */
function restoredSlideOffsets(doc: PMNode, keys: string[]): number[] {
	const want = new Map<string, number>();
	for (const k of keys) want.set(k, (want.get(k) ?? 0) + 1);
	const offsets: number[] = [];
	doc.forEach((node, offset) => {
		const k = slideKeyOf(node);
		const left = want.get(k) ?? 0;
		if (left <= 0) return;
		want.set(k, left - 1);
		offsets.push(offset);
	});
	return offsets;
}

type CollapseMeta = { pos: number } | { restore: string[] };

export function collapsePlugin() {
	return new Plugin({
		key: collapseKey,
		state: {
			init: () => DecorationSet.empty,
			apply(tr, set) {
				let next: DecorationSet;
				if (tr.getMeta('slideOp')) {
					// A structural op (SlideView.commit) rebuilds the whole doc from the SAME node
					// instances via one full-content replace step, so position-mapping the collapse
					// decorations through it DROPS them (their span falls inside the replaced range) —
					// collapsed slides would pop open on every move/insert/delete. Re-establish collapse
					// by NODE IDENTITY: note which slide instances were collapsed in the pre-op doc, then
					// re-decorate those same instances at their new offsets.
					const beforeDoc = tr.docs.length ? tr.docs[0] : tr.doc;
					const collapsed = new Set<PMNode>();
					for (const d of set.find()) {
						const n = beforeDoc.nodeAt(d.from);
						if (n) collapsed.add(n);
					}
					const decos: Decoration[] = [];
					tr.doc.forEach((node, offset) => {
						if (collapsed.has(node)) decos.push(Decoration.node(offset, offset + node.nodeSize, { class: 'cs-collapsed' }, { collapsed: true }));
					});
					next = DecorationSet.create(tr.doc, decos);
				} else {
					next = set.map(tr.mapping, tr.doc);
				}
				const meta = tr.getMeta(collapseKey) as CollapseMeta | undefined;
				if (meta && 'restore' in meta) {
					// Re-establish collapse after a full re-import, by source chunk (slideKeyOf).
					// GREEDY and ONE-FOR-ONE: each remembered key claims the FIRST slide that still
					// matches it and is not already claimed, so "duplicate slide" on a collapsed
					// slide folds one of the two copies rather than both — the copy stays where the
					// author left it and the new one arrives open, which is the one you want to read.
					const decos = restoredSlideOffsets(tr.doc, meta.restore).map((offset) => {
						const node = tr.doc.nodeAt(offset) as PMNode;
						return Decoration.node(offset, offset + node.nodeSize, { class: 'cs-collapsed' }, { collapsed: true });
					});
					return DecorationSet.create(tr.doc, decos);
				}
				if (meta && 'pos' in meta) {
					const node = tr.doc.nodeAt(meta.pos);
					if (node) {
						// MATCH THIS SLIDE'S DECORATION, NOT THE ONE THAT ENDS WHERE IT STARTS.
						// `DecorationSet.find(from, to)` returns everything that OVERLAPS the range,
						// and the previous slide's node decoration ends exactly at `meta.pos` — so
						// `find(pos, pos + 1)` matched the NEIGHBOR. Folding slide 1 and then slide 2
						// therefore unfolded slide 1 and left slide 2 open: two clicks, fully visible,
						// and invisible to every fuzz invariant because `aria-expanded` and the
						// `cs-collapsed` class both derive from this same set, so they agree while
						// being jointly wrong. Anchor on `from` instead.
						const existing = next.find(meta.pos, meta.pos + node.nodeSize).filter((d) => d.from === meta.pos);
						next = existing.length ? next.remove(existing) : next.add(tr.doc, [Decoration.node(meta.pos, meta.pos + node.nodeSize, { class: 'cs-collapsed' }, { collapsed: true })]);
					}
				}
				return next;
			},
		},
		props: {
			decorations(state) {
				return collapseKey.getState(state);
			},
		},
	});
}

// View-only badge chips for the six FFM state markers at the START of a table cell — the
// signature obligation-matrix / roadmap grammar. The underlying text stays the literal marker
// (so the round-trip is untouched and the marker is still editable); an inline decoration just
// tints it to the engine's semantics. The marker is read by the engine's list-text grammar
// (lib/core/cell-marker-edit.mjs) and each marker's meaning comes from lib/core/checks-registry.js,
// so the editor cannot drift from the render.
// Recomputed from the doc each update (tables are small), the same view-only pattern as the
// collapse decoration.

// The PIPE-TABLE components whose BODY cells carry FFM state markers the engine paints as stoplight
// chips (`obligationMatrixBadges` / roadmap gate on `<td>`, spec FFM-1.0 §3.2). The other stateful
// components (checklist / verdict-grid / pricing) carry markers in LIST items, not table cells, so
// they are correctly out of a table picker's scope. This is the single source of truth for BOTH the
// marker picker (which classes offer it) AND the badge decoration below (which cells get painted) —
// so the two never diverge. Add a class here when a new marker-bearing pipe-table layout ships.
const STATEFUL_CLASSES = new Set(['obligation-matrix', 'roadmap']);
function isStatefulClass(slide: PMNode): boolean {
	return STATEFUL_CLASSES.has(slideClassOf((slide.attrs.directives as string[]) || []));
}
// The components whose LIST items the engine draws a state marker on, and at which list depth: `checklistItemStates` stamps the
// top-level items of a checklist (`listDepth === 1`), `verdictGridBadges` badges the nested items of a verdict-grid or pricing
// slide (`listDepth >= 2`; the top-level item is the card title and prints `[x]` as text). Any other layout, and any other
// depth, prints `[x] text` as plain text, so Compose paints no chip there either: a chip the slide does not draw is a control
// that changes the source with nothing to see. The engine reads EVERY class token, so `compact checklist` counts; the slide's
// first token alone would not (lib/integrations/markdown-it/plugins.js, `checklistItemStates`, `verdictGridBadges`).
const LIST_MARKER_CLASSES = new Set(['checklist', 'verdict-grid', 'pricing']);
function listMarkerDrawn(slide: PMNode, listDepth: number): boolean {
	const name = slideClassToken((slide.attrs.directives as string[]) || [], LIST_MARKER_CLASSES);
	if (name === 'checklist') return listDepth === 1;
	return LIST_MARKER_CLASSES.has(name) && listDepth >= 2;
}
/** How many lists enclose `$pos`, counting the item's own: the engine's `listDepth`. */
function listDepthAt($pos: ResolvedPos): number {
	let depth = 0;
	for (let d = 1; d <= $pos.depth; d++) {
		const name = $pos.node(d).type.name;
		if (name === 'bullet_list' || name === 'ordered_list') depth++;
	}
	return depth;
}
function stateMarkerPlugin(onMarker?: (pos: number, marker: string) => void) {
	// Memoize by doc IDENTITY: `decorations` is called on every view update, but the marker set only
	// changes when the DOC changes — so a selection-only update (a caret move, the common case) skips
	// the whole-doc rescan and returns the cached set. Behavior is identical; it just avoids O(nodes)
	// work per keystroke-less update on a large deck.
	let cachedDoc: PMNode | null = null;
	let cached: DecorationSet = DecorationSet.empty;
	return new Plugin({
		props: {
			// A click on a list item's marker chip opens the six answers (MarkerPicker.tsx), and a pick moves only the three
			// marker bytes, one undo step. Without a picker host it flips `[ ]` and `[x]`, the behavior before the picker.
			handleClick(view, pos, event) {
				const el = event.target instanceof Element ? event.target.closest('[data-listmark]') : null;
				if (!el) return false;
				const $pos = view.state.doc.resolve(pos);
				const para = $pos.parent;
				if ($pos.depth < 2 || $pos.node($pos.depth - 1).type.name !== 'list_item' || !para.firstChild?.isText) return false;
				// A locked slide is edited in Markdown: its chip opens nothing, rather than a picker whose every pick is refused.
				if ($pos.node(1)?.attrs.locked) return false;
				if (!listMarkerDrawn($pos.node(1), listDepthAt($pos))) return false;
				const start = $pos.start();
				const m = readEditMarker(para.firstChild.text ?? '');
				if (!m) return false;
				if (onMarker) {
					onMarker(start, m.marker);
					return true;
				}
				const next = m.marker === 'x' ? ' ' : 'x';
				view.dispatch(view.state.tr.insertText(`[${next}]`, start, start + 3));
				return true;
			},
			decorations(state) {
				if (state.doc === cachedDoc) return cached;
				const decos: Decoration[] = [];
				let stateful = false;
				let listSlide: PMNode | null = null;
				state.doc.descendants((node, pos) => {
					// Only paint where the ENGINE renders a stoplight chip: a marker-bearing pipe-table
					// component's BODY cell. Descend stateful slides only (skip the rest wholesale — also
					// faster), and decorate `table_cell`, never `table_header` (headers carry column labels,
					// not statuses — `obligationMatrixBadges`/roadmap gate on `<td>`). Anything else the
					// author typed stays literal, matching what the export produces (no WYSIWYG lie).
					// A slide is entered whatever its class; its table cells wait on the stateful classes and its list items on
					// `listMarkerDrawn`, tracked here because `descendants` walks in document order.
					if (node.type.name === 'slide') {
						stateful = isStatefulClass(node);
						listSlide = node;
						return true;
					}
					if (node.type.name === 'list_item') {
						// A list item's leading marker (`- [x] done`): painted where the slide's layout draws it (`LIST_MARKER_CLASSES`),
						// and a click toggles it (below).
						if (!listSlide || !listMarkerDrawn(listSlide, listDepthAt(state.doc.resolve(pos)))) return true;
						const para = node.firstChild;
						const lead = para?.type.name === 'paragraph' ? para.firstChild : null;
						const lm = lead?.isText ? readEditMarker(lead.text ?? '') : null;
						if (lm) {
							const from = pos + 2; // list_item open + paragraph open
							decos.push(Decoration.inline(from, from + 3, { class: `cs-cellmark cs-cellmark-${stateClassesFor(lm.marker)?.sem}`, 'data-listmark': '' }));
						}
						return true;
					}
					if (node.type.name !== 'table_cell') return true;
					if (!stateful) return false;
					// Measure off the leading TEXT node: a leading inline atom (image) would offset the range.
					const first = node.firstChild;
					if (!first?.isText) return true;
					const m = readEditMarker(first.text ?? '');
					if (m) {
						const from = pos + 1; // inline content starts just inside the cell
						decos.push(Decoration.inline(from, from + 3, { class: `cs-cellmark cs-cellmark-${stateClassesFor(m.marker)?.sem}` }));
					}
					return true; // a cell can hold nested inline, but the marker is only ever at its start
				});
				cachedDoc = state.doc;
				cached = DecorationSet.create(state.doc, decos);
				return cached;
			},
		},
	});
}

// A click on a link in the text opens the link panel on it (LinkPanel.tsx). The click still places the caret, so the words
// stay editable where they are; the panel shows the address beside them. A link on a locked slide is the slide's own, and
// opens nothing. No Mod-K: the Studio's command palette owns it, in Compose as everywhere else.
function linkClickPlugin(onLink: (range: { from: number; to: number }, focus: boolean) => void) {
	return new Plugin({
		props: {
			handleClick(view, pos, event) {
				if (!(event.target instanceof Element) || !event.target.closest('a')) return false;
				const $pos = view.state.doc.resolve(pos);
				if ($pos.depth >= 1 && $pos.node(1)?.attrs.locked) return false;
				const link = linkAt(view.state.doc, pos);
				if (link) onLink({ from: link.from, to: link.to }, false);
				return false;
			},
		},
	});
}

/** The selection bar's Link button and Insert → Link: open the link panel for the caret's link or the selection, with the address field focused. */
function openLinkCommand(onLink: (range: { from: number; to: number }, focus: boolean) => void): Command {
	return (state, dispatch) => {
		if (linkBlocker(state)) return false;
		const range = startLink(state, dispatch);
		if (!range) return false;
		onLink(range, true);
		return true;
	};
}

/** The pointer surfaces ComposeView hosts as React: the marker picker and the link panel. */
interface ComposePointers {
	onMarker: (pos: number, marker: string) => void;
	onLink: (range: { from: number; to: number }, focus: boolean) => void;
}

// Marks the slide the caret is inside with a `cs-slide-active` node decoration so its
// control bar shows only when you're "inside the slide boundary" (recomputed from the
// selection every state change — stateless, no stored set).
function activeSlidePlugin() {
	return new Plugin({
		props: {
			decorations(state) {
				const { $from } = state.selection;
				if ($from.depth < 1) return DecorationSet.empty;
				const node = $from.node(1);
				if (node.type.name !== 'slide') return DecorationSet.empty;
				const pos = $from.before(1);
				return DecorationSet.create(state.doc, [Decoration.node(pos, pos + node.nodeSize, {}, { active: true })]);
			},
		},
	});
}

// Lucide icon geometry, inlined for the vanilla NodeView (a ProseMirror NodeView is
// imperative DOM, so the `lucide-react` components can't be used here). These are the exact
// lucide paths, so the slide bar matches the rest of the Studio — the move icons are the
// vertical twins of the filmstrip's ArrowLeftToLine/ArrowRightToLine, insert is Plus and
// delete is Trash2 (same as the filmstrip's slide controls). Keep in sync with lucide.
const LUCIDE_PATHS: Record<string, string> = {
	'arrow-up-to-line': '<path d="M5 3h14"/><path d="m18 13-6-6-6 6"/><path d="M12 7v14"/>',
	'arrow-down-to-line': '<path d="M12 17V3"/><path d="m6 11 6 6 6-6"/><path d="M19 21H5"/>',
	plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
	'trash-2': '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
	'chevron-right': '<path d="m9 18 6-6-6-6"/>',
	'chevron-down': '<path d="m6 9 6 6 6-6"/>',
	check: '<path d="M20 6 9 17l-5-5"/>',
	x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
	'sliders-horizontal': '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
	'grid-2x2-plus': '<path d="M12 3v17a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1H3"/><path d="M16 19h6"/><path d="M19 22v-6"/>',
	// The insert-fence door and the language chip. `square-code` reads as "a block of
	// code" where a bare `code` (the angle brackets) reads as an inline span — the
	// distinction the door is actually making.
	'square-code': '<path d="m10 9-3 3 3 3"/><path d="m14 15 3-3-3-3"/><rect x="3" y="3" width="18" height="18" rx="2"/>',
	'chevron-up-down': '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
	// Compose-wide undo / redo (a phone has no undo gesture the editor's history is visible to).
	'undo-2': '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
	'redo-2': '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"/>',
	// The insert-spark door.
	'chart-line': '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m19 9-5 5-4-4-3 3"/>',
	// The insert-pill door.
	tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
};
// One icon's node, from its `<svg>` markup: parsed once and cloned after. Every slide draws the same 26 or so icons (its
// bar, its title, its "+ note" row), and about 1,200 HTML parses for 40 slides were a third of the task a phone runs just
// after it looks ready (engineering/decisions/2026-12-27-studio-phone-ready-freeze.md).
const iconNodes = new Map<string, Node>();
function iconNode(svg: string): Node {
	let n = iconNodes.get(svg);
	if (!n) {
		const t = document.createElement('template');
		t.innerHTML = svg;
		n = document.importNode(t.content, true).firstChild as Node;
		iconNodes.set(svg, n);
	}
	return n.cloneNode(true);
}
function lucideNode(name: keyof typeof LUCIDE_PATHS): Node {
	return iconNode(`<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${LUCIDE_PATHS[name]}</svg>`);
}

// ── Pane slides: what each pane holds, and its `###` title as a field ────────────────────────────
// A `columns` / `rows` slide holds two panes (engineering/decisions/2026-09-28-generic-pane-layouts-
// authoring.md §7.2). A Studio user who never types Markdown inserts one from the "Two columns" / "Top
// and bottom" tiles; each pane then opens with a BAR — where it sits ("Left pane", 60%) and a button
// naming what it holds — and its title reads as a labeled field.
//
// The button opens the slide GALLERY in pane mode (SlidePicker, via StudioShell), not a list of
// names: a layout name alone does not say what the pane will become, and "- A point" under `bar`
// draws no bars. Each tile renders the component and says what picking it does to this pane — "Keeps
// your text" when the component can read the pane as it stands, "Starts with an example" when the
// pane's body will be swapped for the component's starter (pane-model.ts `paneFit`, `applyPaneChoice`).
// A first cut put a native <select> here; on iOS it relabeled the pane without touching its content,
// and its menu reopened after every pick (the owner's screen recording, 2026-10-05).
//
// The bar is a widget DECORATION, not a node: it is chrome over the document and never reaches the
// source. The `_pane` marker it stands for stays in the document as the comment node it parses to, so
// its bytes round-trip in place; its pill is hidden, since the bar says the same thing in words, and
// `paneMarkerGuard` keeps a hidden marker from being deleted unseen. Where each pane starts is the
// kernel's rule (`slidePanes`), read per doc and memoized by doc identity, the stateMarkerPlugin pattern.
const paneKey = new PluginKey<DecorationSet>('cs-panes');

/** What the layout menu (LayoutMenu.tsx, rendered by StudioShell) needs to open for one slide: which slide, and the
 *  pill button to anchor a popover to. The menu reads the rest through the handle (`layoutOf`). */
export type LayoutRequest = { slideIndex: number; /** The slide itself, as in `PaneRequest`. */ slide?: HeldSlide; anchor: HTMLElement };

/** A pick from the pane gallery: the component, its look's modifiers, and its gallery skeleton
 *  when the pane starts fresh (null when it keeps its text). */
export type PanePick = { cls: string; modifiers: string[]; skeleton: string | null };

/** What the pane gallery needs to open for one pane: where it is, what fits there, and what each
 *  candidate would do to the pane's content. StudioShell renders the gallery; Compose applies the pick. */
export type PaneRequest = {
	slideIndex: number;
	/** The slide itself: a co-editor can move it to another number, copy it, or delete it. */
	slide?: HeldSlide;
	paneIndex: number;
	/** "Left pane", "Bottom pane" — the gallery's heading. */
	where: string;
	share: number;
	current: string;
	/** The components that fit this pane (`fits` over the pane catalog), the current one included. */
	choices: string[];
	fit: Record<string, 'keeps' | 'fresh'>;
};

function paneBar(view: EditorView, getPos: () => number | undefined, info: { direction: PaneDirection; pane: PaneInfo; locked: boolean }, open: ((getPos: () => number | undefined, paneIndex: number) => void) | undefined): HTMLElement {
	const { direction, pane, locked } = info;
	const bar = document.createElement('div');
	bar.className = 'cs-pane-bar';
	bar.contentEditable = 'false';
	bar.setAttribute('role', 'group');
	const where = paneLabel(direction, pane.index);
	bar.setAttribute('aria-label', where);
	const label = document.createElement('span');
	label.className = 'cs-pane-where';
	label.textContent = where;
	const share = document.createElement('span');
	share.className = 'cs-pane-share';
	share.textContent = `${pane.share}%`;
	label.append(share);
	const change = document.createElement('button');
	change.type = 'button';
	change.className = 'cs-pane-change';
	change.disabled = locked || !open;
	change.title = locked ? 'This slide is edited in Source' : 'Change what this pane holds';
	change.setAttribute('aria-label', `${where} holds ${pane.cls}. Change what this pane holds`);
	change.setAttribute('aria-haspopup', 'dialog');
	const name = document.createElement('span');
	name.className = 'cs-pane-name';
	name.textContent = pane.cls;
	const verb = document.createElement('span');
	verb.className = 'cs-pane-verb';
	verb.textContent = 'Change';
	// A space between the two words. Without it the button's text reads "barChange", which no accessible name can
	// contain, so a speech user who says what they see is not understood (axe `label-content-name-mismatch`, WCAG 2.5.3).
	// The flex gap draws the space; the text node is for the accessibility tree and is not rendered in a flex box.
	change.append(name, ' ', verb);
	change.addEventListener('mousedown', (e) => e.preventDefault());
	change.addEventListener('click', (e) => {
		e.preventDefault();
		open?.(getPos, pane.index);
	});
	bar.append(label, change);
	if (pane.title === null && pane.marker !== null && !locked && !paneOwnsTitles(pane.cls)) {
		const add = document.createElement('button');
		add.type = 'button';
		add.className = 'cs-pane-add-title';
		add.textContent = 'Add heading';
		add.addEventListener('mousedown', (e) => e.preventDefault());
		add.addEventListener('click', (e) => {
			e.preventDefault();
			const at = getPos();
			if (at === undefined) return;
			const tr = addPaneTitle(view.state, view.state.doc.resolve(at).before(1), pane.index);
			if (!tr) return;
			view.dispatch(tr.scrollIntoView());
			view.focus();
		});
		bar.append(add);
	}
	return bar;
}
function panePlugin(getOpen: () => ((getPos: () => number | undefined, paneIndex: number) => void) | undefined) {
	let cachedDoc: PMNode | null = null;
	let cachedOpen: unknown;
	let cached: DecorationSet = DecorationSet.empty;
	return new Plugin({
		key: paneKey,
		props: {
			decorations(state) {
				const open = getOpen();
				if (state.doc === cachedDoc && open === cachedOpen) return cached;
				const decos: Decoration[] = [];
				state.doc.forEach((slide, slidePos) => {
					const info = slidePanes(slide);
					if (!info) return;
					const locked = !!slide.attrs.locked;
					const at = (k: number) => {
						let pos = slidePos + 1;
						for (let i = 0; i < k; i++) pos += slide.child(i).nodeSize;
						return pos;
					};
					for (const pane of info.panes) {
						const start = pane.marker ?? pane.anchor;
						const key = `pane:${pane.index}:${info.direction}:${pane.share}:${pane.cls}:${pane.title === null}:${pane.marker === null}:${locked}:${open ? 1 : 0}`;
						decos.push(Decoration.widget(at(start), (view, getPos) => paneBar(view, getPos, { direction: info.direction, pane, locked }, open), { side: -1, key, stopEvent: () => true, ignoreSelection: true }));
						if (pane.marker !== null) decos.push(Decoration.node(at(pane.marker), at(pane.marker) + slide.child(pane.marker).nodeSize, { class: 'cs-pane-marker' }));
						if (pane.title !== null) {
							const hidden = pane.mods.includes('no-title');
							decos.push(Decoration.node(at(pane.title), at(pane.title) + slide.child(pane.title).nodeSize, { class: 'cs-pane-title', 'data-pane-label': hidden ? 'Heading · hidden on the slide' : 'Heading' }));
						}
					}
				});
				cachedDoc = state.doc;
				cachedOpen = open;
				cached = DecorationSet.create(state.doc, decos);
				return cached;
			},
		},
	});
}

/** Which React island the divider pill's Format group is hosting. The group swaps
 *  between three modes — the register buttons (plain DOM), the table controls, and the
 *  fence language picker — and only one can be mounted at a time. */
type FormatIsland = 'table' | 'code';

// A per-slide NodeView — the slide's ONE control bar, on its top divider line, full-width and
// grouped: [collapse toggle] · [context-sensitive Format registers] · [insert · settings] · [delete].
// Controls show only when the caret is inside this slide (the cs-slide-active decoration).
// Structural ops rebuild the doc from the SAME node instances (identity preserved → emitDeck
// re-emits exact bytes) with a `slideOp` meta so the structural guard allows the count/lock change.
// Collapse is view-only (a class), never touching the source.
//
// Live instances are tracked so `formatSyncPlugin` can re-sync the Format group on every caret
// move — the applicable registers change as the caret moves between blocks WITHIN a slide, which
// no node- or outer-decoration change would otherwise signal.
const liveSlideViews = new Set<SlideView>();

// THE UNDO BRIDGE. Compose keeps no undo stack: the Studio's one history (Filo) owns it. A pane pick's Undo (`undoPane`)
// calls `run`. Module scoped; only one Compose is ever mounted.
const composeHistory: { run: (verb: 'undo' | 'redo') => void } = { run: () => {} };
// ⌘F's way to the shell's find bar, module scoped for the same reason: the keymap is built once, the prop changes.
const composeFind: { open: () => boolean } = { open: () => false };
function formatSyncPlugin() {
	return new Plugin({
		view() {
			return {
				update() {
					// Defense in depth: syncFormat rebuilds DOM from the pure register kernel; a throw here
					// runs inside view.updateState, so it would propagate out and ABORT the transaction's
					// emit branch — silently dropping the author's edits. Contain any per-view error so one
					// bad slide can never wedge the whole editor.
					for (const sv of liveSlideViews) {
						try {
							sv.syncFormat();
						} catch (e) {
							console.error('[compose] syncFormat', e);
						}
					}
				},
			};
		},
	});
}

// The title writer, once the first title written has loaded it (./title-writer).
let titleWriter: Awaited<ReturnType<typeof loadTitleWriter>> = null;

// THE SLIDE'S TITLE WHEN IT IS NOT SHOWN (design/editorial.md §One title per slide, one heading per pane). Every slide has
// one title. Most draw it: their `##`, edited where it is drawn. A slide that draws none (a quote, a big number, a contact
// card, a pull quote, any named component) keeps it in its record, `title=`, and Compose shows it in the spot a drawn title would take: a field in
// the pane heading's own frame (`.cs-pane-title`), dashed because the room never sees it, labeled "Title · not shown". It is
// edited there, never in a menu (owner, 2026-12-14). A plain `content` slide takes its title as a typed `##` and shows none,
// so a blank deck's first letter does not move (docs/e2e/compose-empty-deck.spec.ts). A slide with no record title shows the fill rule's suggestion
// (lib/authoring/slide-titles.js `titleGuess`), marked as one and never written until the author types.
const slideTitleKey = new PluginKey<DecorationSet>('cs-slide-title');
/** How long the field waits after the last key before it writes: one write per pause, not one per letter. */
const TITLE_PAUSE_MS = 500;

// WHICH COMPONENTS DRAW NO TITLE, read from the catalog the Studio fetches (`paneCatalog`): a component draws one when a slot
// of its manifest is the slide's `h1` or `h2` (columns, image, contact, title, every chart kind). Today that leaves `quote`
// and `big-number`. Empty until the catalog arrives, so no field shows before then. Module scoped, like `composeHistory`:
// only one Compose is ever mounted.
const titleless: { names: ReadonlySet<string> } = { names: new Set() };
const SLIDE_HEADING_SLOT = /^\s*h[12](?:\s*,\s*h[1-6])*\s*$/;
/** The components of `catalog` that draw no slide title. */
export function titlelessLayouts(catalog: readonly PaneCatalogRow[]): Set<string> {
	const out = new Set<string>();
	for (const c of catalog) {
		if (!c.name) continue;
		const slots = Array.isArray(c.slots) ? c.slots : Object.values(c.slots || {});
		if (!slots.some((slot) => SLIDE_HEADING_SLOT.test(String(slot?.selector ?? '')))) out.add(c.name);
	}
	return out;
}
// The slide whose title field has focus: its field stays while the author edits, even once the words are cleared.
const titleEditing: { index: number | null } = { index: null };

/** Whether `slide` draws a title of its own: a heading above its panes (a pane's `###` is that pane's heading). */
function drawsTitle(slide: PMNode): boolean {
	const info = slidePanes(slide);
	const end = info ? Math.min(...info.panes.map((p) => p.marker ?? p.anchor)) : slide.childCount;
	let found = false;
	for (let i = 0; i < end && !found; i++) {
		slide.child(i).descendants((n) => {
			if (n.type.name === 'heading') found = true;
			return !found;
		});
		if (slide.child(i).type.name === 'heading') found = true;
	}
	return found;
}

/** The index of the slide's own title among its top-level blocks: its first `#` or `##` above its panes, or -1. */
function ownTitleChild(slide: PMNode): number {
	const info = slidePanes(slide);
	const end = info ? Math.min(...info.panes.map((p) => p.marker ?? p.anchor)) : slide.childCount;
	for (let i = 0; i < end; i++) {
		const n = slide.child(i);
		if (n.type.name === 'heading' && Number(n.attrs.level) <= 2) return i;
	}
	return -1;
}

/** Whether `slide` holds anything but empty lines: an empty slide (a blank deck's first) shows no title field. */
const hasContent = (slide: PMNode) => {
	let any = false;
	slide.forEach((n) => {
		if (!(n.type.name === 'paragraph' && n.content.size === 0)) any = true;
	});
	return any;
};

/** The slide's recorded title (`title=` in its record), '' when it has none. */
const recordedTitle = (slide: PMNode) => String(readMetaField(((slide.attrs.directives as string[]) || []).join('\n'), 'title').value ?? '').trim();

/** The fill rule's suggestion for `slide`, slide number `n`, or null when no guess is good. Read from
 *  lib/authoring/title-guess.mjs, the module the lint core re-exports, so it is the guess `feybon lint` prints, without
 *  loading the 256 KB lint core at the Studio's boot (engineering/decisions/2026-12-19-studio-lighthouse.md, task 4). */
function suggestedTitle(slide: PMNode, n: number): string | null {
	const layout = slideLayout(slide);
	// A pane slide's suggestion comes from its own text above the panes, never a pane's (lib/authoring/slide-titles.js).
	const info = slidePanes(slide);
	let text = slide;
	if (info) {
		const end = Math.min(...info.panes.map((p) => p.marker ?? p.anchor));
		let size = 0;
		for (let i = 0; i < end; i++) size += slide.child(i).nodeSize;
		text = slide.copy(slide.content.cut(0, size));
	}
	return titleGuess(serializeSlideNode(text), { layout, fallback: titleFallback(layout, n) }) || null;
}

/** Write `title` into slide `index`'s record ('' takes it out), one history step. False when nothing changed. */
async function writeSlideTitle(view: EditorView, indexOf: number | (() => number), title: string): Promise<boolean> {
	// The writer (./slide-title-edit.mjs) loads on the first write, then the slide is found and read: a slide moved meanwhile
	// is still the one written, and nothing stale is written back.
	const writer = titleWriter ?? (titleWriter = await loadTitleWriter());
	const index = typeof indexOf === 'function' ? indexOf() : indexOf;
	if (!writer || view.isDestroyed || index < 0 || index >= view.state.doc.childCount) return false;
	const node = view.state.doc.child(index);
	if (layoutBlocker(node)) return false;
	const directives = writer.retitleDirectives((node.attrs.directives as string[]) || [], title);
	if (!directives) return false;
	let pos = 0;
	for (let i = 0; i < index; i++) pos += view.state.doc.child(i).nodeSize;
	view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, directives }).setMeta(STEP_LABEL, 'Slide title'));
	return true;
}

type TitleField = HTMLElement & { refresh?: () => void };

function slideTitleField(view: EditorView, getPos: () => number | undefined): TitleField {
	const box: TitleField = document.createElement('div');
	box.className = 'cs-slide-title';
	box.contentEditable = 'false';
	const id = `cs-slide-title-${Math.random().toString(36).slice(2, 9)}`;
	const label = document.createElement('label');
	label.className = 'cs-slide-title-label';
	label.htmlFor = id;
	label.textContent = 'Title · not shown';
	const input = document.createElement('input');
	input.type = 'text';
	input.id = id;
	input.className = 'cs-slide-title-input';
	input.placeholder = "Write the slide's point as a sentence";
	input.spellcheck = true;
	input.setAttribute('aria-describedby', `${id}-note`);
	const tag = document.createElement('span');
	tag.className = 'cs-slide-title-tag';
	tag.textContent = 'Suggested';
	const note = document.createElement('span');
	note.id = `${id}-note`;
	note.className = 'sr-only';
	note.textContent = 'Not on the slide. The outline and a lens read it.';
	box.append(label, input, tag, note);

	const indexOf = () => {
		const at = getPos();
		return at === undefined ? -1 : view.state.doc.resolve(at).index(0);
	};
	const slideAt = (i: number) => (i >= 0 && i < view.state.doc.childCount ? view.state.doc.child(i) : null);
	// What the field shows: the recorded title, else the suggestion (marked, and never written until the author types).
	let recorded = '';
	let shown: PMNode | null = null;
	let shownAt = -1;
	const show = () => {
		const i = indexOf();
		const slide = slideAt(i);
		if (!slide) return;
		shown = slide;
		shownAt = i;
		recorded = recordedTitle(slide);
		const guess = recorded ? null : suggestedTitle(slide, i + 1);
		input.value = recorded || guess || '';
		box.toggleAttribute('data-guess', !recorded && !!guess);
	};
	// Every transaction asks; only a field whose slide changed, or moved (the last step names its number), reads it again.
	box.refresh = () => {
		if (document.activeElement === input) {
			titleEditing.index = indexOf();
			return;
		}
		const i = indexOf();
		if (i !== shownAt || slideAt(i) !== shown) show();
	};
	let pause: ReturnType<typeof setTimeout> | null = null;
	let atFocus = '';
	const write = () => {
		if (pause) clearTimeout(pause);
		pause = null;
		if (box.hasAttribute('data-guess')) return;
		const words = input.value.replace(/\s+/g, ' ').trim();
		if (words === recorded) return;
		recorded = words;
		void writeSlideTitle(view, indexOf, words);
	};
	input.addEventListener('focus', () => {
		atFocus = recorded;
		titleEditing.index = indexOf();
	});
	input.addEventListener('input', () => {
		box.removeAttribute('data-guess');
		if (pause) clearTimeout(pause);
		pause = setTimeout(write, TITLE_PAUSE_MS);
	});
	input.addEventListener('blur', () => {
		write();
		titleEditing.index = null;
		show();
		// A field kept only for the edit (its words cleared on a slide that draws a title) leaves now.
		if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(slideTitleKey, 'blur'));
	});
	input.addEventListener('keydown', (e) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			input.blur();
		} else if (e.key === 'Escape') {
			// Escape puts back what the field held when it took focus.
			e.preventDefault();
			e.stopPropagation();
			if (pause) clearTimeout(pause);
			pause = null;
			input.value = atFocus;
			box.removeAttribute('data-guess');
			write();
			input.blur();
		}
	});
	show();
	return box;
}

function slideTitlePlugin() {
	return new Plugin({
		key: slideTitleKey,
		props: {
			decorations(state) {
				const decos: Decoration[] = [];
				state.doc.forEach((slide, slidePos, index) => {
					// A drawn title is boxed and labeled "Title", as a pane's `###` is boxed and labeled "Heading": one look for both.
					const own = ownTitleChild(slide);
					if (own >= 0) {
						let pos = slidePos + 1;
						for (let i = 0; i < own; i++) pos += slide.child(i).nodeSize;
						decos.push(Decoration.node(pos, pos + slide.child(own).nodeSize, { class: 'cs-slide-heading', 'data-pane-label': 'Title' }));
					}
					if (slide.attrs.locked || layoutBlocker(slide) || drawsTitle(slide) || !hasContent(slide)) return;
					// A slide whose component draws a title takes it as a typed `##`, in place, and shows no field unless it already
					// holds a recorded title, or the author is editing that title now. So a blank deck's first letter moves nothing
					// (docs/e2e/compose-empty-deck.spec.ts), and clearing the words keeps the field under the caret.
					if (!titleless.names.has(slideLayout(slide)) && !recordedTitle(slide) && titleEditing.index !== index) return;
					decos.push(Decoration.widget(slidePos + 1, (view, getPos) => slideTitleField(view, getPos), { side: -1, key: 'slide-title', stopEvent: () => true, ignoreSelection: true }));
				});
				return DecorationSet.create(state.doc, decos);
			},
		},
		view() {
			return {
				// A write, an Undo or an outside edit changes the record: every field the author is not typing in shows it again.
				update(view) {
					for (const el of view.dom.querySelectorAll<TitleField>('.cs-slide-title')) el.refresh?.();
				},
			};
		},
	});
}

class SlideView {
	dom: HTMLElement;
	contentDOM: HTMLElement;
	ctrl: HTMLElement;
	collapseBtn: HTMLButtonElement;
	private fmtGroup: HTMLElement;
	// The six style buttons, built once per activation and only toggled after (`syncChips`), and the More menu's slot.
	private chips: HTMLElement | null = null;
	readonly moreSlot: HTMLElement;
	private dangerGroup: HTMLElement;
	private deleteBtn: HTMLButtonElement;
	private confirmTimer = 0;
	// Explicit teardown hygiene: every button listener this view adds (structural btn() + the format
	// group rebuilt on each caret move) rides this ONE signal, so destroy() removes them all in a
	// single abort instead of relying on GC to reclaim them with the detached node. NOTE: the
	// "+91 listeners/cycle compose leak" that originally motivated this (2026-07-20-studio-degradation-
	// audit) turned out to be a TORTURE-HARNESS ARTIFACT — undisposed puppeteer ElementHandles pinned
	// each cycle's editor. A later "~1.7/cyc creep" reading was ALSO an artifact: the studio scenario
	// drives /studio?perf, whose PerfOverlay loads web-vitals, which arms a visibilitychange listener per
	// interaction; on production /studio the compose listener count is FLAT (0/cyc, JSEventListeners
	// 688→688 over 20 cycles even as these SlideView buttons mount+detach each cycle). So this abort is
	// kept as correct, cheap lifecycle hygiene, NOT as a measured perf win
	// (2026-07-21-studio-compose-listener-leak-is-a-perf-overlay-artifact.md). A per-rebuild controller
	// for the format group was trialed
	// and dropped: the red-team measured that Chromium holds an AbortSignal's removal step WEAKLY, so
	// churned detached buttons + their listeners are GC'd even while this controller is alive — a
	// second controller fixed nothing observable. (Correction: 2026-07-20-studio-audit-instrument-fix.)
	private ac = new AbortController();
	private locked: boolean;
	// The slide node this view renders, kept current in `update()`. `syncFormat` reads its
	// `directives` to decide whether this layout gets the table door.
	private node: PMNode;
	private stateful: boolean; // slide is a stateful table layout (obligation-matrix / roadmap) → offer the marker picker
	// Which React island this slide's Format group currently hosts, if any. One field
	// rather than one flag per kind: the group hosts AT MOST one island, and a second
	// boolean would make "both true" representable when it never is.
	private hosted: FormatIsland | null = null;
	// The slot the Insert menu island is portaled into, and whether it is mounted (only the active slide's bar is shown).
	private insertSlot: HTMLElement;
	private insertMounted = false;
	// THE LAYOUT BUTTON — the slide's component by name, as the pill's first control on the active slide and as a quiet copy
	// on every other slide (the pill is hidden there), so the column of slides reads as a list of layouts. One control in
	// two places: the same name, the same chevron, the same menu. engineering/decisions/2026-11-15-compose-layout-button.md.
	private layoutBtn: HTMLButtonElement;
	private ghostBtn: HTMLButtonElement;
	private layoutSig = '';
	constructor(
		node: PMNode,
		public view: EditorView,
		public getPos: () => number,
		decorations: readonly Decoration[] = [],
		onSettings?: (index: number) => void,
		private getHeadings?: () => SlideHeadings | undefined,
		onInsertBelow?: (index: number) => void,
		private mountIsland?: (slot: HTMLElement | null, owner: SlideView, kind: FormatIsland, stateful: boolean) => void,
		// Read LAZILY like getHeadings — the map arrives as a prop and a SlideView outlives
		// a prop change, so a getter keeps the gutter current without recreating node views.
		private getBlocks?: () => SlideBlocks | undefined,
		// The Insert menu's slot (see `insertSlot`): the island is mounted by ComposeView.
		private mountInsert?: (slot: HTMLElement | null, owner: SlideView) => void,
		// What a delete of slide `i` takes, in words ("“Pricing” (3 slides)"), read lazily like the rest.
		private describeDelete?: (index: number) => string,
		// The layout button's opener (LayoutMenu.tsx, via StudioShell): the slide, and the button to anchor the menu to.
		private openLayout?: (getPos: () => number | undefined, anchor: HTMLElement) => void,
		// Others are in a Live session, so a delete asks first (`askBeforeDelete`), read lazily like the rest.
		private askFirst?: () => boolean,
	) {
		this.node = node;
		this.locked = !!node.attrs.locked;
		this.stateful = isStatefulClass(node);
		const dom = document.createElement('section');
		dom.className = this.locked ? 'cs-slide cs-slide-locked' : 'cs-slide';
		// Mirror the schema's `data-directives` clipboard bridge (deck-doc.ts) onto the LIVE
		// node DOM as well. The nodeView's element — not `toDOM`'s — is what ProseMirror
		// re-parses when it recovers from a DOM mutation it could not map, and `parseDOM` reads
		// the class AND this attribute. Without it a recovery re-creates the slide with
		// `directives: []`, which is the same `_class` wipe the clipboard path had.
		dom.dataset.directives = JSON.stringify((node.attrs.directives as string[]) || []);
		const bar = document.createElement('div');
		bar.className = 'cs-slide-bar';
		bar.contentEditable = 'false';

		// THE LINE — the STRUCTURAL register, on EVERY slide: circular caps sitting on the hairline,
		// collapse at the left, delete at the right. Shape (circle) — not color — distinguishes this
		// structural/destructive register from the content pill below, so it reads for colorblind users.
		const line = document.createElement('div');
		line.className = 'cs-sb-line';
		line.setAttribute('role', 'group');
		line.setAttribute('aria-label', 'Slide'); // the structural register (collapse · delete) as a named set
		this.collapseBtn = this.btn('Collapse slide', 'chevron-down', () => this.toggleCollapse(), 'cs-sc-cap');
		this.dangerGroup = document.createElement('div');
		this.dangerGroup.className = 'cs-sb-danger';
		this.deleteBtn = this.btn('Delete slide', 'trash-2', () => (this.askFirst?.() ? this.askDelete() : this.remove()), 'cs-sc-cap cs-sc-delete');
		this.dangerGroup.append(this.deleteBtn);
		line.append(this.collapseBtn, this.dangerGroup);

		// THE PILL — the CONTENT register, shown only on the ACTIVE slide (below the line): the
		// context-sensitive Format group, a divider (grouping), then insert · settings. Rounded-rect
		// shape marks it as the content register; the active slide's pill blooms a soft accent halo.
		const pill = document.createElement('div');
		pill.className = 'cs-sb-pill';
		pill.setAttribute('role', 'toolbar');
		pill.setAttribute('aria-label', 'Slide formatting');
		this.fmtGroup = document.createElement('div');
		this.fmtGroup.className = 'cs-sb-format';
		this.fmtGroup.setAttribute('role', 'group');
		this.fmtGroup.setAttribute('aria-label', 'Formatting');
		// THE MORE MENU's slot, the group's last child. Shown only when the pane is too narrow for all six styles (the
		// container queries hide the least-used styles and show this); FormatMoreMenu, a React island, lists the hidden ones.
		this.moreSlot = document.createElement('span');
		this.moreSlot.className = 'cs-fmt-more-slot';
		const actions = document.createElement('div');
		actions.className = 'cs-sb-actions';
		// No Undo / Redo here: they act on the whole deck, so they live in the editor toolbar with Compose / Source, Reshape and
		// Fix all (and in the phone's header), not on each slide (owner, 2026-11-15). ⌘Z still works in the text.
		// "Add slide below" opens the unified add-slide gallery (SlidePicker) for this slide when
		// wired (onInsertBelow) — the #1058 "one insert door", its Blank tile a tap away — and
		// falls back to a direct blank insert if it isn't. It says "Add", like the other four
		// launchers and the gallery itself; "below" is the one thing this door adds (#1654).
		actions.append(this.btn('Add slide below', 'plus', () => { const i = this.index(); if (i < 0) return; if (onInsertBelow) onInsertBelow(i); else this.insertBelow(); }, 'cs-pill-btn'));
		// THE INSERT MENU: one door for a table, code, diagram, equation, plot, image, pill, spark, avatar and
		// icon (InsertControls.tsx). A React island mounted into this slot while the slide is active, so it is
		// the real dropdown menu (arrow keys, Escape, focus return), and it names what is unavailable here and
		// why. Four buttons for the first four had left no room for a fifth at 390px
		// (engineering/decisions/2026-10-21-compose-point-and-click.md §5).
		this.insertSlot = document.createElement('span');
		this.insertSlot.className = 'cs-ins-slot';
		actions.append(this.insertSlot);
		if (onSettings) actions.append(this.btn('Slide settings', 'sliders-horizontal', () => { const i = this.index(); if (i >= 0) onSettings(i); }, 'cs-pill-btn'));
		this.layoutBtn = this.layoutButton('cs-sb-layout');
		this.ghostBtn = this.layoutButton('cs-sb-layout cs-sb-ghost');
		// TWO GROUPS, in this order: what the slide IS and the doors that act on it (static: the layout, Add, Insert, Settings),
		// then what the block under the caret can BE (dynamic: its styles, or the table / code island). One row when the pane is
		// wide enough, the divider between them; on a narrow pane the dynamic group takes row two (owner, 2026-11-15).
		const fixed = document.createElement('div');
		fixed.className = 'cs-sb-static';
		fixed.append(this.layoutBtn, actions);
		// The divider between the groups is the dynamic group's own leading edge (`.cs-sb-format::before`), so a group with
		// nothing to show takes its divider with it, no sibling rule needed.
		pill.append(fixed, this.fmtGroup);

		bar.append(line, pill, this.ghostBtn);
		this.syncLayout();
		const content = document.createElement('div');
		content.className = 'cs-slide-content';
		dom.append(bar, content);
		this.dom = dom;
		this.contentDOM = content;
		this.ctrl = bar;
		liveSlideViews.add(this);
		this.applyDecos(decorations);
	}
	/** Write the open note's words before a slide control acts. The controls keep focus in the field (their mousedown is cancelled), so its blur,
	 *  which writes the words, never fires; a control that rebuilds the deck or hides the panel would drop them. True when words are left unwritten
	 *  (the note refused them). */
	private writeOpenNote(): boolean {
		const state = { dirty: false };
		this.view.dom.querySelector('.cs-comment-field')?.dispatchEvent(new CustomEvent('cs-note-commit', { detail: state }));
		return state.dirty;
	}
	private btn(label: string, icon: keyof typeof LUCIDE_PATHS, fn: () => void, cls: string, saveNote = true): HTMLButtonElement {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = cls;
		b.title = label;
		b.setAttribute('aria-label', label);
		b.append(lucideNode(icon));
		b.addEventListener('mousedown', (e) => e.preventDefault(), { signal: this.ac.signal });
		b.addEventListener('click', (e) => {
			e.preventDefault();
			// Undo and Redo step the history as it stands; writing the note first would make them undo the note instead.
			if (saveNote) this.writeOpenNote();
			fn();
		}, { signal: this.ac.signal });
		return b;
	}
	// Rebuild the Format group from the registers that APPLY to the caret's block — only when THIS
	// slide is active. Runs on every state change (formatSyncPlugin) so it tracks the caret; a
	// signature check skips the DOM churn when nothing changed.
	syncFormat() {
		// A destroyed view is dropped from `liveSlideViews`, so formatSyncPlugin never reaches it —
		// but guard anyway: after destroy() aborts `ac`, any stray call here would build buttons whose
		// listeners are silent no-ops (aborted signal) — dead buttons on a detached tree (red-team
		// latent-path #4 on Fix B). Cheap insurance against a future caller outside the plugin.
		if (this.ac.signal.aborted) return;
		const active = this.dom.classList.contains('cs-slide-active');
		// Caret inside an editable table → the Format group hosts the React TableControls island
		// (a shadcn dropdown + quick inserts), mounted by ComposeView into the slot below. A LOCKED
		// table slide is read-only (the guard eats every command), so it gets the register path, not
		// the controls (the register footgun, HARD RULE #18).
		const inTable = active && !this.locked && isInTable(this.view.state);
		// Caret inside a FENCE → the same slot hosts the language picker instead. Same locked-slide
		// reasoning, and the two are mutually exclusive: a GFM cell is `inline*` and cannot hold a
		// code block, so the caret is never in both.
		const inCode = active && !this.locked && !inTable && isInCode(this.view.state);
		// The Insert menu is mounted while this slide is active, and unmounted when it is not. Which of its items
		// is available where the caret is (a table inside a table, a block on a layout that draws its own figure)
		// is the menu's to say when it opens, not a class that hides a button.
		if (active !== this.insertMounted) {
			this.insertMounted = active;
			this.mountInsert?.(active ? this.insertSlot : null, this);
		}
		if (!inTable && !inCode) this.clearIsland(); // caret left the construct — unmount the island
		if (!active) {
			if (this.fmtGroup.childElementCount) {
				this.fmtGroup.replaceChildren();
				this.fmtGroup.dataset.sig = '';
				delete this.fmtGroup.dataset.island;
				this.chips = null;
			}
			return;
		}
		const chips = this.buildChips();
		if (inTable || inCode) {
			const kind: FormatIsland = inTable ? 'table' : 'code';
			const sig = `island:${kind}`;
			if (this.fmtGroup.dataset.sig === sig) return; // already hosting — leave the slot mounted
			// Swapping BETWEEN islands has to unmount the old one first, or the previous
			// owner's late null would tear down the new host (the owner-keyed guard reads
			// identity, and here both hosts are this same SlideView).
			if (this.hosted && this.hosted !== kind) this.clearIsland();
			this.fmtGroup.dataset.sig = sig;
			const slot = document.createElement('span');
			slot.className = 'cs-tblc-slot';
			// The island takes the styles' place, in the same grid cell over the hidden buttons, so the group keeps their width.
			this.fmtGroup.querySelector(':scope > .cs-tblc-slot')?.remove();
			this.fmtGroup.insertBefore(slot, this.moreSlot);
			this.fmtGroup.dataset.island = kind;
			this.hosted = kind;
			this.mountIsland?.(slot, this, kind, this.stateful);
			return;
		}
		if (this.fmtGroup.dataset.island) {
			delete this.fmtGroup.dataset.island;
			this.fmtGroup.querySelector(':scope > .cs-tblc-slot')?.remove();
		}
		const { keys, active: activeReg } = applicableRegisters(this.view.state, this.getHeadings?.(), this.getBlocks?.());
		const sig = `${keys.join(',')}|${activeReg ?? ''}`;
		if (this.fmtGroup.dataset.sig === sig) return;
		this.fmtGroup.dataset.sig = sig;
		// ALL SIX STYLES, ALWAYS, IN ONE ORDER: a style the block under the caret cannot take is dimmed, not removed. So the
		// pill is one width on every slide and every block, and a button never moves (owner, 2026-12-07: "it gets wider and
		// smaller which is jarring. it should have a stable width"). Before, the group held the styles the slide offered
		// anywhere: 175 to 315 px from slide to slide at 1440 px (measured 2026-12-07), with an empty hole on a video slide.
		// Which fold step the block's active style is in, so the More button can say it holds that style when the CSS has folded it away.
		const fold = REGISTERS.find((r) => r.key === activeReg)?.fold;
		if (fold) this.fmtGroup.dataset.activeFold = String(fold);
		else delete this.fmtGroup.dataset.activeFold;
		for (const b of chips.children as HTMLCollectionOf<HTMLButtonElement>) {
			const key = b.dataset.reg as Reg;
			const on = activeReg === key;
			b.disabled = !keys.includes(key);
			// A keyboard user's style button that just became unavailable would drop focus to the page: give it to the text.
			if (b.disabled && document.activeElement === b) this.view.focus();
			b.classList.toggle('cs-fmt-on', on);
			b.setAttribute('aria-pressed', on ? 'true' : 'false');
		}
	}
	/** The six style buttons, made once when the slide becomes active, in REGISTERS order. */
	private buildChips(): HTMLElement {
		if (this.chips) return this.chips;
		const chips = document.createElement('span');
		chips.className = 'cs-fmt-chips';
		for (const meta of REGISTERS) {
			const b = document.createElement('button');
			b.type = 'button';
			b.className = `cs-fmt-btn cs-fmt-fold-${meta.fold}${meta.mono ? ' cs-fmt-mono' : ''}`;
			b.dataset.reg = meta.key;
			b.dataset.label = meta.label;
			b.textContent = meta.glyph;
			b.title = `${meta.label} — apply to this block`;
			b.setAttribute('aria-label', registerName(meta));
			b.addEventListener('mousedown', (e) => e.preventDefault(), { signal: this.ac.signal });
			b.addEventListener('click', (e) => {
				e.preventDefault();
				applyRegister(this.view, meta.key, activeRegister(this.view.state));
			}, { signal: this.ac.signal });
			chips.append(b);
		}
		this.fmtGroup.replaceChildren(chips, this.moreSlot);
		this.fmtGroup.dataset.sig = '';
		this.chips = chips;
		return chips;
	}
	// Unmount the React TableControls this slide was hosting (caret left the table / slide went
	// inactive / view destroyed). Owner-keyed on the ComposeView side, so a late null from the
	// previous host can't clobber the new host.
	private clearIsland() {
		if (!this.hosted) return;
		const kind = this.hosted;
		this.hosted = null;
		this.mountIsland?.(null, this, kind, false);
	}
	private applyDecos(decorations: readonly Decoration[]) {
		const has = (k: 'collapsed' | 'active') => decorations.some((d) => (d.spec as Record<string, boolean> | undefined)?.[k]);
		const collapsed = has('collapsed');
		this.dom.classList.toggle('cs-collapsed', collapsed);
		this.dom.classList.toggle('cs-slide-active', has('active'));
		this.collapseBtn.replaceChildren(lucideNode(collapsed ? 'chevron-right' : 'chevron-down'));
		this.collapseBtn.setAttribute('aria-label', collapsed ? 'Expand slide' : 'Collapse slide');
		this.collapseBtn.title = collapsed ? 'Expand slide' : 'Collapse slide';
		// Expose the disclosure state programmatically, not just via the flipped label/glyph (trio a11y).
		this.collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
		if (!this.dom.classList.contains('cs-slide-active')) this.resetDelete();
		this.syncFormat();
	}
	private slides(): PMNode[] {
		const arr: PMNode[] = [];
		this.view.state.doc.forEach((n) => {
			arr.push(n);
		});
		return arr;
	}
	private index(): number {
		const pos = this.getPos();
		const doc = this.view.state.doc;
		let off = 0;
		for (let k = 0; k < doc.childCount; k++) {
			if (off === pos) return k;
			off += doc.child(k).nodeSize;
		}
		return -1;
	}
	/**
	 * Rebuild the doc from `nodes` as one structural op.
	 *
	 * `fallbackIndex` says where the caret should land when the slide it was IN is not in
	 * `nodes` — i.e. the author deleted the slide they were editing. Without it the caret
	 * had nowhere to re-anchor and `replaceWith` mapped the selection to the END of the
	 * document: delete slide 2 of 7 and both the caret AND the preview (which follows it)
	 * jumped to slide 7, so clearing a few slides in a row threw you to the back of the
	 * deck each time. The neighbor that slid into the deleted slide's place is the slide a
	 * reader is now looking at, so that is where the caret belongs.
	 */
	private commit(nodes: PMNode[], fallbackIndex?: number, step?: { label: string; undo: string }) {
		const { state } = this.view;
		// Preserve the caret's slide across the full-doc rebuild. The delete cap now acts on NON-active
		// slides too, so deleting a slide OTHER than the caret's must not fling the caret to doc start
		// (a full replaceWith collapses the mapped selection). We reuse the SAME node instances, so the
		// caret's slide keeps its identity unless it's the one removed — re-anchor to it at the same
		// in-slide offset. (Trio red-team: non-active delete displaced the caret.)
		const { $from } = state.selection;
		const caretSlide = $from.depth >= 1 ? $from.node(1) : null;
		const offsetInSlide = caretSlide ? $from.pos - $from.before(1) : 0;
		const tr = state.tr.replaceWith(0, state.doc.content.size, nodes).setMeta('slideOp', true);
		if (caretSlide) {
			let start = -1;
			tr.doc.forEach((n, off) => {
				if (start < 0 && n === caretSlide) start = off;
			});
			if (start >= 0) {
				const target = Math.min(start + offsetInSlide, start + caretSlide.nodeSize - 1);
				tr.setSelection(TextSelection.near(tr.doc.resolve(target)));
			} else if (fallbackIndex != null && tr.doc.childCount) {
				// The caret's own slide is gone. Land on the slide that took its place — clamped,
				// so deleting the LAST slide lands on the new last one rather than past the end.
				const idx = Math.min(Math.max(fallbackIndex, 0), tr.doc.childCount - 1);
				let off = 0;
				for (let k = 0; k < idx; k++) off += tr.doc.child(k).nodeSize;
				tr.setSelection(noteSafe(tr.doc, Selection.near(tr.doc.resolve(Math.min(off + 1, tr.doc.content.size)))));
			}
		}
		// A step of its own, with the words its Undo toast shows (`UNDO_NOTE`, read where the change is emitted).
		this.view.dispatch(step ? closeFiloGroup(tr).setMeta(STEP_LABEL, step.label).setMeta(UNDO_NOTE, step.undo) : tr);
		this.view.focus();
	}
	private insertBelow() {
		const i = this.index();
		if (i < 0) return;
		const nodes = this.slides();
		const blank = deckSchema.nodes.slide.create({ directives: ['<!-- @meta{content} -->'], raw: '', locked: false }, deckSchema.nodes.paragraph.create());
		nodes.splice(i + 1, 0, blank);
		this.commit(nodes);
	}
	// One tap deletes and the toast offers Undo (design/editorial.md §Studio buttons that commit): Filo records the delete
	// as one step, so a question first would be a second safety net. It asks in place only while other people are in a
	// Live session (`askFirst`), as the slide strip does: their view changes too, and an Undo after they have typed may no
	// longer apply. Works on a LOCKED slide too — removing a whole slide is a structural `slideOp` (waved through
	// by the structural guard), not a content round-trip, so it's safe even for a slide Compose can't
	// otherwise edit. (Guarding it here would leave a dead trash button and drop a capability the
	// pre-divider bar had.)
	private askDelete() {
		this.dangerGroup.classList.add('cs-confirming');
		this.dangerGroup.replaceChildren();
		const ask = document.createElement('span');
		ask.className = 'cs-sc-ask';
		// Say what goes, not just "Delete?": a block whose headings split it takes every slide it renders
		// (2026-10-27-slide-structure-strip.md §12 item 2).
		const i = this.index();
		ask.textContent = `Delete ${(i >= 0 && this.describeDelete?.(i)) || 'this slide'}?`;
		ask.title = ask.textContent; // the bar truncates a long title; the whole question stays one hover away
		this.dangerGroup.append(ask, this.btn('Confirm delete slide', 'check', () => this.remove(), 'cs-sc-cap cs-sc-confirm'), this.btn('Keep slide', 'x', () => this.resetDelete(), 'cs-sc-cap'));
		clearTimeout(this.confirmTimer);
		this.confirmTimer = window.setTimeout(() => this.resetDelete(), 4000);
	}
	private resetDelete() {
		clearTimeout(this.confirmTimer);
		this.dangerGroup.classList.remove('cs-confirming');
		if (this.dangerGroup.firstElementChild !== this.deleteBtn) this.dangerGroup.replaceChildren(this.deleteBtn);
	}
	private remove() {
		this.resetDelete();
		const nodes = this.slides();
		if (nodes.length <= 1) return; // a deck always keeps at least one slide
		const i = this.index();
		if (i < 0) return;
		// The toast says what went: a block whose headings split it takes every slide it renders (§12 item 2).
		const what = this.describeDelete?.(i) || 'this slide';
		nodes.splice(i, 1);
		this.commit(nodes, i, { label: 'Delete slide', undo: `Deleted ${what}.` });
	}
	/** One layout button: the slide's layout name and a chevron. The quiet copy (`ghost`) on an inactive slide
	 *  first makes its slide the active one, then opens the menu from the pill's button, so the menu always has one anchor. */
	private layoutButton(cls: string): HTMLButtonElement {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = cls;
		b.setAttribute('aria-haspopup', 'dialog');
		const name = document.createElement('span');
		name.className = 'cs-lb-name';
		const chev = document.createElement('span');
		chev.className = 'cs-lb-chev';
		chev.append(lucideNode('chevron-down'));
		b.append(name, chev);
		b.addEventListener('mousedown', (e) => e.preventDefault(), { signal: this.ac.signal });
		const ghost = cls.includes('cs-sb-ghost');
		b.addEventListener(
			'click',
			(e) => {
				e.preventDefault();
				if (layoutBlocker(this.node) || !this.openLayout) return;
				this.writeOpenNote();
				if (ghost) this.activate();
				// The pill's button is the anchor even when the quiet copy was tapped: the pill shows the moment the slide is active.
				// It also takes focus before the menu opens, so the menu gives focus back to it on close (a sheet returns focus to
				// what held it at open, components/ui/sheet.tsx), and a phone's keyboard goes down while the author chooses.
				requestAnimationFrame(() => {
					this.layoutBtn.focus({ preventScroll: true });
					this.openLayout?.(() => this.getPos(), this.layoutBtn);
				});
			},
			{ signal: this.ac.signal },
		);
		return b;
	}
	/** Make this the active slide without taking keyboard focus (on a phone, focus would raise the keyboard over the menu). */
	private activate() {
		const pos = this.getPos();
		const sel = TextSelection.near(this.view.state.doc.resolve(pos + 1));
		this.view.dispatch(this.view.state.tr.setSelection(sel));
	}
	/** Name the slide's component on both buttons, and disable them on a slide Compose cannot rewrite. */
	private syncLayout() {
		const cls = slideLayout(this.node);
		const shown = cls;
		const blocked = layoutBlocker(this.node);
		const sig = `${shown}|${blocked}|${!!this.openLayout}`;
		if (sig === this.layoutSig) return;
		this.layoutSig = sig;
		// Disabled, never absent, where Compose cannot rewrite the class: the name still reads, and the title says where to change it.
		for (const b of [this.layoutBtn, this.ghostBtn]) {
			(b.firstChild as HTMLElement).textContent = shown;
			b.disabled = !!blocked || !this.openLayout;
			// The whole name, since a narrow pane may end it in an ellipsis.
			b.title = `Layout: ${shown}. ${blocked ?? 'Change layout'}`;
			b.setAttribute('aria-label', `Layout: ${shown}. ${blocked ?? 'Change layout'}`);
		}
		// The quiet copy is a second way to the same menu: one tab stop per slide is the pill's button.
		this.ghostBtn.tabIndex = -1;
	}
	private toggleCollapse() {
		// Folding or unfolding closes an open note: its pill may be one the fold hides, and a panel with no visible pill is a dead end.
		// Its words are written first (`btn` does it on every control, and asks again here for the answer), because the panel leaves the page
		// before its field blurs. Words the note refuses stay open.
		const dirty = this.writeOpenNote();
		const pos = this.getPos();
		const tr = this.view.state.tr.setMeta(collapseKey, { pos });
		this.view.dispatch(dirty ? tr : tr.setMeta(commentOpenKey, { open: null }));
		this.view.focus();
	}
	update(node: PMNode, decorations: readonly Decoration[]) {
		if (node.type.name !== 'slide') return false;
		this.node = node;
		this.locked = !!node.attrs.locked;
		this.stateful = isStatefulClass(node);
		this.dom.classList.toggle('cs-slide-locked', this.locked);
		this.dom.dataset.directives = JSON.stringify((node.attrs.directives as string[]) || []);
		this.syncLayout();
		this.applyDecos(decorations);
		return true;
	}
	ignoreMutation(m: MutationRecord | { target: Node }) {
		return this.ctrl.contains(m.target as Node);
	}
	stopEvent(e: Event) {
		return this.ctrl.contains(e.target as Node);
	}
	destroy() {
		clearTimeout(this.confirmTimer);
		this.ac.abort(); // remove ALL button listeners in one shot (structural + format group)
		this.clearIsland();
		if (this.insertMounted) this.mountInsert?.(null, this);
		liveSlideViews.delete(this);
	}
}

// ── Fenced code: highlighting ────────────────────────────────────────────────
//
// Inline decorations carrying hljs token classes, tokenized by the ENGINE's own
// highlight.js through `highlightSpans` — the same instance, with Feybon's mermaid
// and augmented-shell grammars registered, that the export runs. So a fence's colors
// in Compose are the fence's colors on the slide, by construction rather than by a
// map somebody has to keep in sync (design § Axis A).
//
// Three things are deliberate:
//
//  · AN ENGINE SUB-LANGUAGE IS COLORED TOO, through its BODY grammar
//    (`highlightLanguageFor`): mermaid by Feybon's own hljs grammar, anima and
//    functionplot as the JSON they are. An earlier cut skipped all three, reading
//    `highlight-js.css`'s mermaid suppression as a blanket rule; it is scoped to the
//    transient source `<pre>` on a diagram SLIDE, where the fence is a placeholder for
//    a picture. In an editor the fence is source, and `mermaid.highlight.js` exists to color
//    exactly that. Two thirds of the fences we ship are mermaid, so this is most of
//    them.
//  · IT DEGRADES TO PLAIN MONO. The engine bundle is loaded by the preview, not by
//    this editor, so on the first frames (or with no engine at all) there is nothing
//    to ask. Decorations are then empty and the fence is honest monospace.
//  · IT IS RECOMPUTED PER CHANGED BLOCK, not per keystroke over the document. The
//    `code` component's own wall is fourteen lines, so a fence is small; the work is
//    bounded by the number of fences on screen, and a memo keyed on (text, tag)
//    means typing in prose re-tokenizes nothing.
const codeHighlightKey = new PluginKey('codeHighlight');

/** `hljs.highlight` results, keyed by the exact body + tag they came from. Bounded:
 *  a deck is a few dozen fences, and a stale key is dropped on the next sweep. */
type SpanList = { from: number; to: number; cls: string }[];

function highlightFences(doc: PMNode, cache: Map<string, SpanList>): DecorationSet {
	const pg = typeof window !== 'undefined' ? window.FeybonPlayground : undefined;
	if (!pg?.highlightSpans) return DecorationSet.empty;
	const decos: Decoration[] = [];
	const live = new Map<string, SpanList>();
	doc.descendants((node, pos) => {
		if (node.type.name !== 'code_block') return true;
		const tag = leadingTag((node.attrs.params as string) || '');
		const lang = highlightLanguageFor(tag);
		if (!lang) return false;
		const text = node.textContent;
		if (!text) return false;
		const key = `${lang}\u0000${text}`;
		let spans = cache.get(key);
		if (!spans) {
			try {
				spans = pg.highlightSpans?.(text, lang) ?? [];
			} catch {
				spans = []; // a grammar that throws costs one fence its color
			}
		}
		live.set(key, spans);
		// +1 for the code_block's own opening token: the text starts one position in.
		const start = pos + 1;
		for (const sp of spans) decos.push(Decoration.inline(start + sp.from, start + sp.to, { class: sp.cls }));
		return false; // a code block has no children worth walking
	});
	cache.clear();
	for (const [k, v] of live) cache.set(k, v);
	return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
}

function codeHighlightPlugin() {
	const cache = new Map<string, SpanList>();
	return new Plugin({
		key: codeHighlightKey,
		state: {
			init: (_c, state) => highlightFences(state.doc, cache),
			apply(tr, value) {
				// A pure selection move cannot change a token, and the engine landing
				// LATER is announced by an explicit meta rather than guessed at.
				if (!tr.docChanged && !tr.getMeta(codeHighlightKey)) return value;
				return highlightFences(tr.doc, cache);
			},
		},
		props: { decorations: (state) => codeHighlightKey.getState(state) as DecorationSet },
	});
}

// ── Fenced code: the language chip ───────────────────────────────────────────
//
// A NodeView over `code_block` whose only addition is the CHIP — the fence's language,
// legible without the caret, and the picker's trigger (design § Axis B). Everything
// else about the block stays exactly what ProseMirror's own `toDOM` produces
// (`pre > code`, `contentDOM` the `code`), because the block IS a native textblock:
// no nested editor, so the structural guard, `emitDeck`'s identity baseline and the
// clipboard bridge all keep working with nothing said to them (design § Axis A).
//
// The chip is `contenteditable=false` and its mousedown is swallowed, so clicking it
// neither moves the caret into the chip nor lets ProseMirror read the click as a
// selection change — the same two lines every control in this file carries.
/** A Floating UI virtual element: a rect read at position time, plus the element whose
 *  scroll ancestors should re-position it. */
/**
 * Fetch the drawings an avatar or an icon needs (the plugin's data script, not part of the engine bundle),
 * once per plugin, then repaint every object. The data loader dedupes by file, so a deck of fifty avatars asks
 * once; a failed load is retried by the next object that wants it.
 */
function ensureObjectData(src: string): void {
	// One ask per plugin (its sigil) every ten seconds: a load that fails would otherwise repaint, ask again and loop.
	const key = src.charAt(0);
	const last = dataAsked.get(key) ?? -Infinity;
	if (Date.now() - last < 10_000) return;
	dataAsked.set(key, Date.now());
	void ensurePluginData(`\`${src}\``).then(() => repaintObjects());
}
const dataAsked = new Map<string, number>();

export type ChipAnchor = { getBoundingClientRect: () => DOMRect; contextElement?: Element };

/** The chip currently in the DOM for the fence starting at `pos`, or null when that
 *  position no longer holds a fence (the doc moved under it, or the view is gone). */
function liveChip(view: EditorView | null, pos: number | undefined): HTMLElement | null {
	if (!view || typeof pos !== 'number') return null;
	const node = view.state.doc.nodeAt(pos);
	if (node?.type.name !== 'code_block') return null;
	const dom = view.nodeDOM(pos) as HTMLElement | null;
	return (dom?.querySelector?.('.cs-code-chip') as HTMLElement | null) ?? null;
}

class CodeBlockView {
	dom: HTMLElement;
	contentDOM: HTMLElement;
	private chip: HTMLButtonElement;
	private ac = new AbortController();
	private node: PMNode;
	constructor(
		node: PMNode,
		private view: EditorView,
		onChip: (el: HTMLElement, pos?: number) => void,
		// TAKEN IN THE CONSTRUCTOR, not assigned after it. `syncChip` reads the ancestor
		// slide's `locked` through this, and with the field assigned by the factory
		// afterwards it was `undefined` on the first paint — so the chip rendered ENABLED
		// on a locked slide until the first reconcile, which is exactly when a reader is
		// most likely to click a control they have just seen appear.
		public getPos: () => number | undefined,
	) {
		this.node = node;
		const pre = document.createElement('pre');
		pre.className = 'cs-code';
		const code = document.createElement('code');
		const chip = document.createElement('button');
		chip.type = 'button';
		chip.className = 'cs-code-chip';
		chip.contentEditable = 'false';
		this.chip = chip;
		// `dom` and `contentDOM` are assigned BEFORE syncChip, not after: syncChip writes
		// `this.dom.dataset.lang`, and reading it off an unassigned field threw inside the
		// NodeView constructor — which ProseMirror surfaces as a failed EditorState, so
		// Compose fell back to its plain textarea and the whole rich editor silently
		// disappeared on any deck with a fence. Caught only by driving the real Studio.
		pre.append(chip, code);
		this.dom = pre;
		this.contentDOM = code;
		this.syncChip();
		chip.addEventListener('mousedown', (e) => e.preventDefault(), { signal: this.ac.signal });
		chip.addEventListener('click', (e) => {
			e.preventDefault();
			// Put the caret in the fence FIRST. The picker reads the caret block — it is the
			// same `setFenceTag` command the pill drives — so opening it from a chip on a
			// block the caret is not in would otherwise retarget the wrong fence.
			// `getPos` returns undefined for a position ProseMirror cannot resolve mid-
			// transaction. Then the picker still opens on the caret's own fence, which is
			// the same thing the pill-hosted twin does — not a no-op, as an earlier note
			// here wrongly said.
			const pos = this.getPos();
			if (typeof pos !== 'number') return onChip(chip);
			const inside = Math.min(pos + 1, view.state.doc.content.size);
			view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(inside))));
			// THE DISPATCH ABOVE REBUILDS THIS NODE VIEW, so `chip` — the element the
			// click arrived on — is already detached by the time we get here. Measured on
			// the real Studio: after the dispatch the clicked button reported
			// `isConnected: false` and was no longer the one in the document, so a popover
			// anchored to it rendered nothing at all. Re-acquire the live chip from the
			// block's current DOM; fall back to the clicked one if the position no longer
			// resolves, which is no worse than before.
			const dom = view.nodeDOM(pos) as HTMLElement | null;
			onChip((dom?.querySelector?.('.cs-code-chip') as HTMLElement | null) ?? chip, pos);
		}, { signal: this.ac.signal });
	}
	private syncChip() {
		const tag = leadingTag((this.node.attrs.params as string) || '');
		this.chip.textContent = tag || 'plain';
		this.dom.dataset.lang = tag;
		this.dom.toggleAttribute('data-figure', isEngineFence(tag));
		// A LOCKED slide takes no edits — `structuralGuard` rejects every doc change that
		// touches one — so a chip that opened a 192-row picker there would offer choices
		// and then silently do nothing. That is the register footgun HARD RULE #18 names,
		// and the pill islands already stand down for it (`syncFormat`'s `!this.locked`).
		// The chip stays VISIBLE, because knowing the language is still worth having; it
		// just stops being a control and says why.
		const locked = this.slideLocked();
		this.chip.disabled = locked;
		this.chip.classList.toggle('cs-code-chip-locked', locked);
		this.chip.title = locked ? `Fence language: ${tag || 'none'} — this slide is edited in Source` : `Fence language: ${tag || 'none'} — click to change`;
		this.chip.setAttribute('aria-label', this.chip.title);
	}
	/** Is this fence on a slide Compose holds read-only? Read from the document rather
	 *  than cached: a slide's `locked` attr is recomputed on every resync. */
	private slideLocked(): boolean {
		const pos = this.getPos();
		if (typeof pos !== 'number') return false;
		try {
			const $pos = this.view.state.doc.resolve(pos);
			return $pos.depth >= 1 && !!$pos.node(1).attrs.locked;
		} catch {
			return false; // a position mid-transaction is not worth throwing over
		}
	}
	update(node: PMNode) {
		if (node.type !== this.node.type) return false;
		this.node = node;
		this.syncChip();
		return true;
	}
	// Everything outside `contentDOM` is ours — the chip's own rewrites included — so
	// ProseMirror never re-reads this node's DOM over chrome it does not own. The
	// standard shape for a node view with extra furniture, and wider than the "is this
	// the chip?" test it replaced.
	//
	// It is NOT what makes the chip's anchor stable, and the distinction cost an hour:
	// this node view is rebuilt on every caret move into or out of the fence whatever
	// this returns (measured both ways on the real Studio), so the click handler
	// re-acquires the live chip after its dispatch rather than trusting the element it
	// was called on.
	ignoreMutation(m: MutationRecord | { target: Node }) {
		return !this.contentDOM.contains(m.target as Node);
	}
	stopEvent(e: Event) {
		return this.chip.contains(e.target as Node);
	}
	destroy() {
		this.ac.abort();
	}
}

// ── Authoring comments: the pill row ─────────────────────────────────────────
// An HTML comment is a note TO the author, never a thing on the slide, so Compose — the mode for
// people who do not want markdown's machinery — must not set it as prose. The `comment` node
// (lib/compose/comment-block) carries the source bytes; what follows is what the author sees.
//
// NOT invisible, and that is a decision rather than a compromise. A zero-height node the author
// cannot see is two footguns: the caret lands in a gap that looks like nothing, and Backspace at
// the start of the following block silently destroys a note somebody wrote. A quiet pill costs one
// line of very small type and removes both.
//
// A RUN OF COMMENTS IS ONE CONTROL, not N stacked ones. Adjacent comments are extremely common —
// an `@say`, an `@alt` and an `@note` all belong to the same slide — and rendering each as its
// own block with its own panel and its own Remove button produced three identical "NOTE" boxes
// down the page (the shipped screenshot). So the run reads as a TAB BAR: the pills sit on one row,
// exactly one is open at a time, and the open one's text appears in a single panel BELOW the row.
//
// The open state lives in a PLUGIN keyed by the run's position, and the panel is a WIDGET
// DECORATION after the run — not per-view instance state. That is what makes the behavior
// coordinated at all (a nodeView cannot see its siblings), and it is also why removal is correct:
// ProseMirror maps the decoration through every transaction, so the panel follows its run through
// inserts, deletes and undo instead of a recycled view showing the wrong note's text.
export const commentOpenKey = new PluginKey<number | null>('cs-comment-open');

/** Every comment RUN in the document, in order — a run being consecutive `comment` siblings.
 *
 *  DEPTH-AGNOSTIC, and that is the point. An earlier version walked `slide.child(i)` only, while
 *  `nodeViews.comment` mounts a CommentView at ANY depth — so a comment inside a blockquote
 *  (which `comment-block.ts` deliberately models: `blkIndent` is 0 there) rendered a pill whose
 *  position no run ever yielded. Clicking it set the open state to a position `openIdx` could
 *  never match, so it showed no panel, no channel class and no Remove: a control that is visibly
 *  present and does nothing, on a surface this branch's own docs claim works.
 *
 *  Grouping is by PARENT plus adjacency, so `> quoted` / `> <!-- a -->` / `> <!-- b -->` is one
 *  run inside the blockquote and never merges with a comment outside it. */
function commentRuns(doc: PMNode) {
	type Run = { from: number; to: number; nodes: PMNode[]; positions: number[] };
	const runs: Run[] = [];
	let open: (Run & { parent: PMNode | null; lastIndex: number }) | null = null;
	doc.descendants((node, pos, parent, index) => {
		if (node.type.name !== 'comment') return true;
		if (open && open.parent === parent && index === open.lastIndex + 1) {
			open.nodes.push(node);
			open.positions.push(pos);
			open.to = pos + node.nodeSize;
			open.lastIndex = index;
		} else {
			const run = { from: pos, to: pos + node.nodeSize, nodes: [node], positions: [pos], parent, lastIndex: index };
			runs.push(run);
			open = run;
		}
		return false; // an atom has no children to walk
	});
	return runs.map(({ from, to, nodes, positions }) => ({ from, to, nodes, positions }));
}

/** The label a pill carries, by kind: one of the four notes, each named for where its words show up, or a plain
 *  `comment`, which reaches nothing (engineering/decisions/2026-11-20-four-notes.md). */
// Each kind has its own DRAWN shape (HARD RULE #29), so they read differently before the label does: note is a folded
// note, say a speech bubble, alt an eye (what a reader who cannot see the slide is told), handout an open book, and a
// plain comment the code-comment brackets.
const KIND_GLYPH: Record<CommentKind, string> = {
	note: '<path d="M3 2.5h7.5l3 3v8H3z"/><path d="M10.5 2.5v3h3M5.5 8h5M5.5 10.5h3"/>',
	say: '<path d="M13.5 3.5H2.5v7h3v2.2l2.6-2.2h5.4z"/>',
	alt: '<path d="M1.5 8s2.3-4 6.5-4 6.5 4 6.5 4-2.3 4-6.5 4S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/>',
	handout: '<path d="M8 4.2C6.5 3.2 4.5 2.8 2 2.8v9c2.5 0 4.5.4 6 1.4 1.5-1 3.5-1.4 6-1.4v-9c-2.5 0-4.5.4-6 1.4zM8 4.2v9"/>',
	comment: '<path d="M6 4.5 2.5 8 6 11.5M10 4.5l3.5 3.5L10 11.5"/>',
};
const KIND_LABEL: Record<CommentKind, string> = { note: 'note', say: 'say', alt: 'alt', handout: 'handout', comment: 'comment' };

/** The open panel's id, PER EDITOR INSTANCE.
 *
 *  It must be stable (a position-derived id went stale the moment an edit moved the comment) and it
 *  must be unique in the DOCUMENT, not merely in the editor. "Exactly one panel is open at a time"
 *  is true per `EditorState` — mount two Compose editors on one page and there are two live
 *  `#cs-comment-panel` nodes, so `getElementById` resolves one editor's `aria-controls` into the
 *  other's panel. Only one is mounted today, which is exactly the kind of premise that breaks
 *  silently later, so the id carries a per-instance suffix instead of relying on it. */
let commentPanelSeq = 0;

/** A note's words, laid out for reading rather than as the author's editor happened to wrap them.
 *
 *  PARAGRAPHS are meaning, so blank lines survive. Within a paragraph, WRAPPED lines are joined —
 *  showing the source breaks verbatim produced a ragged "for the rest of his / life, and the /
 *  distinction is…" in a panel narrower than the author's editor.
 *
 *  A paragraph whose lines are a LIST keeps its breaks AND its relative indent, so nesting reads as
 *  nesting. Two failures are guarded here, in opposite directions: trimming every line FLATTENED a
 *  nested list, and then dedenting by the minimum indent INVENTED one — because `commentBody`
 *  trims, so the first line arrived at zero and set a false baseline, making a flat `- a` / `- b`
 *  render as `- a` / `  - b`. Hence `commentInner` (untrimmed) and a first line handled on its own:
 *  it follows `<!--` directly, so its leading space is a separator, not indentation.
 *
 *  Display only — the node's bytes, and therefore the deck source, are never touched. */
function readableNote(text: string): string {
	const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s/;
	const lines = commentInner(text).split('\n').map((l) => l.replace(/\s+$/, ''));
	const head = (lines[0] ?? '').replace(/^\s+/, '');
	const rest = lines.slice(1);
	const indented = rest.filter((l) => l.trim());
	const strip = indented.length ? Math.min(...indented.map((l) => (l.match(/^[ \t]*/) as RegExpMatchArray)[0].length)) : 0;
	const body = [head, ...rest.map((l) => l.slice(strip))].join('\n');
	const prose = body
		.split(/\n[ \t]*\n/)
		.map((para) => {
			const raw = para.split('\n').filter((l) => l.trim());
			if (!raw.length) return '';
			if (raw.some((l) => LIST_LINE.test(l))) return raw.join('\n');
			return raw.join(' ').replace(/\s+/g, ' ').trim();
		})
		.filter(Boolean)
		.join('\n\n');
	// A note's `@name{…}` frame names the note; it is not part of what the author wrote. Shared with
	// `commentText` so the two can never disagree about what a prefix is.
	return stripChannelPrefix(prose, text);
}

/** Counts the openings of a note panel. The panel is keyed to its opening, not to the note's text or place, so it is built once per opening
 *  and left alone while the author writes: a write, an edit above the note, or a change to the note's own words never rebuilds it. A rebuild
 *  destroys the field the caret is in, which blurs it and can write twice or into the wrong note. */
let openSeq = 0;

/** The note the plugin says is open, followed through every edit by the plugin's own state, or null when none is. */
function openNote(view: EditorView): { at: number; node: PMNode } | null {
	const at = commentOpenKey.getState(view.state);
	const node = at == null ? null : view.state.doc.nodeAt(at);
	return at != null && node?.type.name === 'comment' ? { at, node } : null;
}

/** A text caret next to `pos`, inside the slide `pos` is in: the next text after it, else the last text before it. Never a selection of a
 *  note (the next block can be another note, and the next key would replace it) and never a position in another slide. Null when the slide
 *  holds no text at all (a slide that is only a note): there is nowhere on it to put a caret. */
function caretNear(doc: PMNode, pos: number): Selection | null {
	const $pos = doc.resolve(Math.min(pos, doc.content.size));
	const start = $pos.depth >= 1 ? $pos.start(1) : 0;
	const end = $pos.depth >= 1 ? $pos.end(1) : doc.content.size;
	const after = Selection.findFrom($pos, 1, true);
	if (after && after.from <= end) return after;
	const before = Selection.findFrom($pos, -1, true);
	if (before && before.from >= start) return before;
	return null;
}

/** A selection that is never a note selected by accident. A note is a selectable atom, so a selection helper that lands on one (the first block of a
 *  deck or slide, a slide picked in the rail) leaves the editor with the note selected, and the next replacing key (a paste, an input method, Backspace,
 *  Delete) removes it. A text position on the same slide is used when there is one, else the note stays selected (typing is swallowed). Selecting a note on purpose (an arrow key onto it) does not come through here. */
function noteSafe(doc: PMNode, sel: Selection): Selection {
	if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'comment') return sel;
	return caretNear(doc, sel.to) ?? sel;
}

/** Where a new editor state starts: the first text of the deck when the deck opens with a note, and never text on a folded slide (`folded` holds
 *  the slides' offsets): a folded slide hides everything but its heading, so keys typed at a caret in it edit words the author cannot see. When every
 *  slide is folded there is no visible text to prefer, and the start of the deck stands. */
function startSelection(doc: PMNode, folded?: ReadonlySet<number>): Selection {
	if (folded?.size) {
		let open: Selection | null = null;
		doc.forEach((slide, offset) => {
			if (open || folded.has(offset)) return;
			const sel = Selection.findFrom(doc.resolve(offset + 1), 1, true);
			if (sel && sel.from < offset + slide.nodeSize) open = sel;
		});
		if (open) return open;
	}
	const start = Selection.atStart(doc);
	const safe = noteSafe(doc, start);
	// A first slide that is only a note has no text to put a caret in; the start of the deck may be the first text of a later slide.
	return safe === start && start instanceof NodeSelection ? (Selection.findFrom(doc.resolve(0), 1, true) ?? start) : safe;
}

/** A drawn caret at the caret while Compose does not have focus: on a phone the real caret only shows with the keyboard
 *  up, so after a switch from the preview the author could not see where they were (owner, 2026-11-11). It is an OVERLAY,
 *  a sibling of the editable element, never a node inside it: a widget there was taken out on focus, and changing the
 *  editable DOM under a click made Firefox drop where the first click landed. `position: absolute` in the host (which
 *  is `position: relative` for it), so it scrolls and clips with the text; it lives in the host, so a hidden pane hides it.
 *  Styled by `.lx-ghost-caret` (styles/tailwind.css). */
/**
 * THE CARET'S LINE, marked as Source marks it (owner, 2026-11-12: "it would be nice not to have to search for the caret").
 * The textblock holding an empty selection gets `.cs-active-line`, the same 12% accent wash as CodeMirror's active line;
 * none while a selection is up, for the AA reason lib/editor-chrome.js gives (two washes stacked under the ink).
 */
function activeLinePlugin(): Plugin {
	return new Plugin({
		props: {
			decorations(state) {
				const sel = state.selection;
				if (!sel.empty || !(sel instanceof TextSelection)) return null;
				const { $head } = sel;
				if ($head.depth < 1 || !$head.parent.isTextblock) return null;
				return DecorationSet.create(state.doc, [Decoration.node($head.before(), $head.after(), { class: 'cs-active-line' })]);
			},
		},
	});
}

/** A Markdown paste's network check (markdown-clipboard.ts): the engine render and spine read Insert uses for a sample
 *  slide, loaded on the first paste so the eager bundle carries none of it. */
const pasteRemoteRefs = async (md: string): Promise<string[]> => (await import('./library/gallery-gate')).galleryRemoteRefs(md);

function ghostCaretPlugin(): Plugin {
	return new Plugin({
		view(view) {
			const host = view.dom.parentElement;
			const el = document.createElement('div');
			el.className = 'lx-ghost-caret';
			el.setAttribute('aria-hidden', 'true');
			el.style.display = 'none';
			host?.appendChild(el);
			// Placed in the HOST's content coordinates (the host is the scroll container and is positioned), never the
			// viewport's. It was `position: fixed` from viewport coordinates, re-measured only on focus, blur, scroll, window
			// resize and a state update, so opening or closing a pane, which reflows the column without any of those, left it
			// standing where the text had been, and nothing clipped it to the editor (owner, 2026-11-15). Inside the host it
			// scrolls with the text natively, is clipped by the host's overflow, and a ResizeObserver re-measures it whenever
			// the column's width or the text's flow changes, after layout and before paint, so it never trails a frame.
			// A frame asked for just before the editor goes away still runs; it must find the editor gone, not read a page that may be
			// gone with it (`view.hasFocus` reads the document: a torn-down test page threw "Cannot read properties of undefined").
			let gone = false;
			let frame = 0;
			const place = () => {
				if (gone) return;
				const sel = view.state.selection;
				if (!host || view.hasFocus() || !(sel instanceof TextSelection) || !sel.empty) {
					el.style.display = 'none';
					return;
				}
				try {
					const box = host.getBoundingClientRect();
					if (!box.height || !box.width) {
						el.style.display = 'none';
						return;
					}
					const c = view.coordsAtPos(sel.head);
					el.style.left = `${c.left - box.left + host.scrollLeft - host.clientLeft - 1}px`;
					el.style.top = `${c.top - box.top + host.scrollTop - host.clientTop}px`;
					el.style.height = `${Math.max(8, c.bottom - c.top)}px`;
					el.style.display = 'block';
				} catch {
					el.style.display = 'none';
				}
			};
			const later = () => {
				cancelAnimationFrame(frame);
				frame = requestAnimationFrame(place);
			};
			view.dom.addEventListener('focus', place);
			view.dom.addEventListener('blur', later);
			const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
			if (host) ro?.observe(host);
			ro?.observe(view.dom);
			// A web font arriving re-flows the text without changing the editor's box in every case, so it re-measures too.
			const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
			fonts?.addEventListener?.('loadingdone', place);
			later();
			return {
				update: place,
				destroy() {
					gone = true;
					cancelAnimationFrame(frame);
					view.dom.removeEventListener('focus', place);
					view.dom.removeEventListener('blur', later);
					ro?.disconnect();
					fonts?.removeEventListener?.('loadingdone', place);
					el.remove();
				},
			};
		},
	});
}

/** Where a view built while the author is ON a slide starts: in that slide, on the block whose text is the caret line the
 *  focus carries (`plainLine` reads a Markdown line and a Compose block alike), else at the slide's first text. One block
 *  with that text, or none: two would make the caret a guess. */
/**
 * A caret line from another pane, kept only when the deck's Markdown holds it exactly once. Compose checks uniqueness among
 * the blocks it SHOWS, and a line it does not show (a speaker note in `<!-- … -->`) matched a visible bullet with the same
 * words, so the author's next keystroke edited the slide (the trio's red team). The whole deck, not the slide: the Markdown
 * here has no slide bounds, and a repeated line falls back to the slide's start, which is the safe answer.
 */
function shownLine(source: string, line: string | null | undefined): string | null {
	return line && lineOffsetIn(source, 0, source.length, line) >= 0 ? line : null;
}

/** Where `offset` in `fromSlide`'s content lands in `toSlide`, the slide it became: before the change it stays, after the
 *  change it moves by the change's length, and inside the change it stays on its own line when that line is still there
 *  unchanged, else it goes to the change's end (the author's place in text another writer rewrote around it). The same answer
 *  a Yjs relative position gives, read off ProseMirror's own diff. */
function mapThroughDiff(fromSlide: PMNode, toSlide: PMNode, offset: number): number {
	const from = fromSlide.content;
	const to = toSlide.content;
	const start = from.findDiffStart(to);
	if (start == null) return offset;
	const end = from.findDiffEnd(to);
	if (!end) return offset;
	let { a, b } = end;
	// A repeated run at the change (typing "aa" after "a") makes the two scans overlap: clamp the end to the start.
	if (a < start) {
		b += start - a;
		a = start;
	}
	if (b < start) {
		a += start - b;
		b = start;
	}
	// Words put in right where the caret stands, behind a space: behind them, or the next key sticks to their first word.
	if (offset === start && a === start && /\s$/.test(toSlide.textBetween(0, start)) && /^\S.*\s$/.test(toSlide.textBetween(start, b))) return b;
	if (offset <= start) return offset;
	if (offset >= a) return offset + (b - a);
	// Inside what changed. A change to a wrapper (a list made loose by a blank line before a new item) starts the diff above
	// the caret's own line though the line is untouched: find that line in the new slide, the copy nearest the change's end.
	return sameLineIn(fromSlide, toSlide, offset, b) ?? b;
}

/** Where `offset` (in `from`'s content) is in `to`, by its line: the textblock in `to` with the same content as the one
 *  `offset` sits in, nearest `near`, at the same place in it. Null when the line is not there unchanged. */
function sameLineIn(from: PMNode, to: PMNode, offset: number, near: number): number | null {
	const $o = from.resolve(offset);
	const line = $o.parent;
	// An empty line is every empty line: it says nothing about where the caret was.
	if (!line.isTextblock || $o.depth === 0 || line.content.size === 0) return null;
	let best: number | null = null;
	to.descendants((n, pos) => {
		if (n.isTextblock && n.content.eq(line.content)) {
			const at = pos + 1 + $o.parentOffset;
			if (best == null || Math.abs(at - near) < Math.abs(best - near)) best = at;
		}
		return !n.isTextblock;
	});
	return best;
}

/**
 * The author's selection carried through an outside change that replaced slides `first`..`first + removed - 1` of `before`
 * with `added` slides of `after` (#4264). An end in a slide the change missed keeps its place through the transaction's own
 * `map`. An end in a replaced slide is mapped through that slide's diff against the slide that took its place (`pick`, the
 * index in the new run; by default the same place, or the run's last slide when it got shorter), so typing in another slide,
 * or another line of this one, never moves the caret. Null when the selection is not text, or no end sat in a replaced slide: the mapping already holds it.
 */
function keptSelection(before: PMNode, after: PMNode, sel: Selection, first: number, removed: number, added: number, map: (pos: number) => number, pick: (oldIndex: number) => number = (i) => Math.min(i - first, added - 1)): Selection | null {
	if (!(sel instanceof TextSelection) || added === 0) return null;
	const startsOld: number[] = [];
	let at = 0;
	for (let i = 0; i < before.childCount; i++) {
		startsOld.push(at);
		at += before.child(i).nodeSize;
	}
	let newRunStart = 0;
	for (let i = 0; i < first; i++) newRunStart += after.child(i).nodeSize;
	const replaced = (pos: number): number => {
		for (let i = first; i < first + removed; i++) if (pos > startsOld[i] && pos < startsOld[i] + before.child(i).nodeSize) return i;
		return -1;
	};
	const carry = (pos: number): number => {
		const i = replaced(pos);
		if (i < 0) return map(pos);
		const k = pick(i);
		let slideAt = newRunStart;
		for (let j = 0; j < k; j++) slideAt += after.child(first + j).nodeSize;
		const next = after.child(first + k);
		const offset = mapThroughDiff(before.child(i), next, pos - startsOld[i] - 1);
		return slideAt + 1 + Math.min(offset, next.content.size);
	};
	if (replaced(sel.anchor) < 0 && replaced(sel.head) < 0) return null;
	const anchor = after.resolve(carry(sel.anchor));
	const head = after.resolve(carry(sel.head));
	// At the end of a slide the nearest place is above: further down is the next slide, and the author's next word with it.
	const atEnd = head.depth === 1 && head.parentOffset === head.parent.content.size;
	return sel.empty ? TextSelection.near(head, atEnd ? -1 : 1) : TextSelection.between(anchor, head);
}

function selectionAtFocus(doc: PMNode, slide: number, line: string | null | undefined, col?: number | null): Selection {
	let pos = 0;
	for (let i = 0; i < slide; i++) pos += doc.child(i).nodeSize;
	const want = line ? plainLine(line) : '';
	let hit = -1;
	let block: PMNode | null = null;
	let hits = 0;
	if (want) {
		doc.child(slide).descendants((n, p) => {
			if (!n.isTextblock) return true;
			if (plainLine(n.textContent) === want) {
				hits++;
				if (hit < 0) {
					hit = pos + 1 + p + 1;
					block = n;
				}
			}
			return false;
		});
	}
	// The COLUMN, where one was carried: the same plain character of the block (caret-line.ts maps it), else its start.
	const found = block as PMNode | null;
	if (hits === 1 && found && typeof col === 'number' && col > 0) hit += textOffsetToPos(found, rawColumnFor(found.textContent, col));
	const at = hits === 1 ? hit : pos + 1;
	return noteSafe(doc, Selection.near(doc.resolve(Math.min(at, doc.content.size))));
}

/** The position inside a textblock (relative to its content start) of text offset `offset` in its `textContent`. */
function textOffsetToPos(block: PMNode, offset: number): number {
	let text = 0;
	let pos = 0;
	for (let i = 0; i < block.childCount; i++) {
		const child = block.child(i);
		const len = child.isText ? (child.text?.length ?? 0) : child.textContent.length;
		if (offset <= text + len) return child.isText ? pos + (offset - text) : pos + child.nodeSize;
		text += len;
		pos += child.nodeSize;
	}
	return pos;
}

/** What a note's field shows once `typed` is written as `written`. The spaces and line breaks at its end stay: the next word may be on its way
 *  (a note is also written while the phone turns). */
const afterWrite = (typed: string, written: string) => written.trimEnd() + typed.slice(typed.trimEnd().length);

/** Build the shared panel for an open comment: its words, read-only, plus the one control that
 *  removes it. Removal is a SECOND deliberate act inside a panel the author chose to open —
 *  reading a note must never arm a delete (see `stopEvent` on CommentView). */
function buildCommentPanel(view: EditorView, node: PMNode, pos: number, locked: boolean, panelId: string): HTMLElement {
	const wrap = document.createElement('div');
	wrap.className = 'cs-comment-panel';
	wrap.contentEditable = 'false';
	// A DISCLOSURE, not a tab bar — an earlier comment here said "tab bar" while the code built a
	// region, and only one of those can be true. The pills toggle one shared panel, which is what
	// `aria-expanded` on the pill plus a labeled region here describes. (It looks like a tab bar; it
	// does not behave like one — no roving focus, no arrow-key cycle — so claiming `tablist` would
	// promise keyboard behavior that is not implemented.)
	wrap.setAttribute('role', 'region');
	// Named for its KIND alone: one of the four notes, or a plain comment. The label used to end
	// "— authoring note", which put that word on every kind, where only a screen-reader user would meet it.
	wrap.setAttribute('aria-label', KIND_LABEL[commentKind(node.attrs.text as string)]);

	const body = document.createElement('div');
	body.className = 'cs-comment-body';
	// A CONSTANT id, because exactly one panel is open at a time. It used to embed `pos`, which moves
	// on every edit — and `render()` only re-runs when the node or its decorations change, not when
	// the node merely shifts. So after three keystrokes in a paragraph above, the pill still pointed
	// `aria-controls` at `cs-comment-panel-7` while the panel had become `cs-comment-panel-10`:
	// `aria-expanded="true"` aimed at nothing. The shipped test asserted the id resolved AT MOUNT,
	// certifying precisely the property that stops holding.
	body.id = panelId;
	// This panel belongs to one opening. Once the author opens another note, or closes this one, it must write nothing.
	const seq = openSeq;
	const isCurrent = () => seq === openSeq && !view.isDestroyed;
	// The field holds the words as written, line breaks and all, so changing one word writes one word. A note inside a quote or list stays one
	// line (see `commit`), so its field shows the joined reading form, as before.
	const editable = (text: string, at: number) => (view.state.doc.resolve(at).depth >= 2 ? readableNote(text) : editableNote(text));
	let original = editable(node.attrs.text as string, pos);
	body.textContent = readableNote(node.attrs.text as string);
	// On a slide Compose can write, the words are a live field: one click on the pill and the author types. On a locked slide they
	// are plain text, as before. The field is the panel's body (same class and id), and its default value is the words, so the
	// text a reader or a test sees is the same either way.
	const field = document.createElement('textarea');
	field.className = 'cs-comment-body cs-comment-field';
	field.id = panelId;
	field.defaultValue = original;
	field.rows = Math.min(12, Math.max(3, original.split('\n').length + 1));
	field.setAttribute('aria-label', `${KIND_LABEL[commentKind(node.attrs.text as string)]} text`);
	wrap.append(locked ? body : field);

	// The button names what it deletes (owner, 2026-12-08): `Delete Say`, `Delete Note`, `Delete Alt`, `Delete Handout`, or `Delete` for
	// the author's own plain comment. A lone "Remove" was unfamiliar (2026-12-07), and one "Delete note" on every aside named the wrong one.
	const openKind = commentKind(node.attrs.text as string);
	const removeLabel = openKind === 'comment' ? 'Delete' : `Delete ${KIND_LABEL[openKind][0].toUpperCase()}${KIND_LABEL[openKind].slice(1)}`;
	const remove = document.createElement('button');
	remove.type = 'button';
	remove.className = 'cs-comment-remove';
	// A LOCKED slide takes no edits — the structural guard filters the delete — so the control says
	// so instead of looking like it worked and doing nothing. This is reachable by accident: a note
	// containing `~~` or `$math$` locks its OWN slide, so `<!-- TODO: kill the ~~old~~ wording -->`
	// makes the slide read-only with no visible cause. `registers.ts` short-circuits for the same
	// reason on the same surface.
	if (locked) {
		remove.disabled = true;
		remove.textContent = 'Edit in Source to remove';
		remove.title = 'This slide carries a construct Compose cannot round-trip, so it is read-only here.';
	} else {
		remove.textContent = removeLabel;
		// Pressing Remove keeps the caret where it is: the field blurring first would write the words and rebuild the panel under the click.
		remove.addEventListener('mousedown', (e) => e.preventDefault());
		remove.addEventListener('click', () => {
			const open = isCurrent() ? openNote(view) : null;
			if (!open) return; // stale panel — another note was opened, or this one is gone
			const { at, node: n } = open;
			// A BOUNDED lift, not `deleteRange`. When the comment is a blockquote's only child a plain
			// delete leaves the emptied quote behind, so the author gets a bare `> ` line they never
			// wrote — that is why this stopped being a plain delete. But `deleteRange` was the wrong
			// instrument: it has no ceiling. `slide` content is `block+`, so a slide holding only this
			// comment is not a valid end state either, and deleteRange climbs to the SLIDE — where
			// `structuralGuard` rejects the whole transaction and Remove becomes the silently dead
			// control this design exists to stop shipping. On a single-slide deck it climbed to the
			// DOC, and ProseMirror's replacement slide came back without the `_class`: the author
			// removed a note and lost the slide's layout.
			//
			// So lift exactly one level, and only into a container that is NOT the slide: depth >= 2
			// means the comment sits inside a blockquote, and `childCount === 1` means that container
			// is about to be empty. Everything else is a plain delete, which is what base did and what
			// ProseMirror already handles (it refills an emptied slide with a paragraph).
			const $c = view.state.doc.resolve(at);
			const liftParent = $c.depth >= 2 && $c.parent.childCount === 1;
			const tr = liftParent ? view.state.tr.delete($c.before($c.depth), $c.after($c.depth)) : view.state.tr.delete(at, at + n.nodeSize);
			// The caret goes to where the note was: a click on a pill never moved the editor's selection, so refocusing without this puts
			// the next keys at the old caret, which can be the top of the deck.
			// Not on a folded slide, whose text is hidden: keys typed there would edit words the author cannot see (Escape stays in the field
			// for the same reason). The field is gone with the note, so focus leaves the editor.
			const anchor = view.domAtPos(at).node;
			const folded = Boolean((anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('.cs-collapsed'));
			const caret = folded ? null : caretNear(tr.doc, tr.mapping.map(at));
			if (caret) tr.setSelection(caret);
			// WebKit hands focus to the editor when the focused field leaves the page, with its caret in the hidden text, so focus leaves first.
			if (folded && wrap.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
			view.dispatch(tr.setMeta(commentOpenKey, { open: null }));
			if (caret) view.focus();
		});
	}
	// The words write when the author leaves the field or presses Ctrl/Cmd+Enter; Escape puts the original back and returns to the
	// slide. Nothing is written for words that did not change, so a note that is opened and left keeps its bytes. `writeNote` keeps
	// the opener, closer and a note's `@name{…}` frame, and refuses a result that would not be the same kind of comment: the panel says why and
	// keeps the author's words in the field. Remove stays its own control, a second deliberate act.
	const actions = document.createElement('div');
	actions.className = 'cs-comment-actions';
	const why = document.createElement('p');
	why.className = 'cs-comment-why';
	why.setAttribute('role', 'alert');
	why.hidden = true;
	// SAVE AND CANCEL (owner, 2026-12-07: "unfamiliar semantics with remove. It should have save, cancel"). The words still write when the author
	// leaves the field, so nothing typed is lost; Save writes them and closes the panel, Cancel puts the words back and closes it, and the Delete button is
	// the one destructive control, set apart. Each keeps focus in the field until it acts (its mousedown is cancelled), so the field's blur, which
	// writes, never runs ahead of Cancel. A note the notes row just made that Cancel leaves empty is taken back by the same commit path.
	const save = document.createElement('button');
	save.type = 'button';
	save.className = 'cs-comment-save';
	save.textContent = 'Save';
	const cancel = document.createElement('button');
	cancel.type = 'button';
	cancel.className = 'cs-comment-cancel';
	cancel.textContent = 'Cancel';
	if (!locked) {
		const commit = () => {
			const open = isCurrent() ? openNote(view) : null;
			// A note the notes row just made, left with no words: leaving the field takes it back and closes the panel, so a stray
			// tap on "+ say" writes nothing to the deck. An empty note the author wrote is not the row's to remove.
			if (open && !field.value.trim() && isEmptyNote(open.node) && notesRowKey.getState(view.state)?.includes(open.at)) {
				view.dispatch(view.state.tr.delete(open.at, open.at + open.node.nodeSize).setMeta(commentOpenKey, { open: null }));
				return;
			}
			if (!open || field.value === original) return;
			// A comment inside a quote or a list item is written with that container's prefix on every line, so a note there stays one line.
			const nested = view.state.doc.resolve(open.at).depth >= 2;
			const next = nested && field.value.trim().includes('\n') ? null : writeNote(open.node.attrs.text as string, field.value);
			if (next === null) {
				why.textContent = field.value.trim() ? 'These words cannot end the comment early, open with a directive word such as footer: or _class:, change which aside it is (an aside\'s braces must balance), or run to a second line inside a quote or list. Your words are kept here.' : `An aside cannot be empty. Use ${removeLabel} to delete it.`;
				why.hidden = false;
				return;
			}
			why.hidden = true;
			// Words that differ only by spacing write the same comment, so there is nothing to replace.
			if (next === open.node.attrs.text) {
				original = field.value;
				return;
			}
			view.dispatch(view.state.tr.setNodeMarkup(open.at, undefined, { ...open.node.attrs, text: next }).setMeta(commentOpenKey, { open: open.at }));
			original = editable(next, open.at);
			// The field shows what is now written, read the same way it was on opening. Words indented further than the note's hanging indent
			// become part of it; leaving the typed form in the field would put that indent back again on every later write.
			const shown = afterWrite(field.value, original);
			if (field.value !== shown) {
				const at = Math.min(field.selectionStart ?? shown.length, shown.length);
				field.value = shown;
				typed = shown;
				field.setSelectionRange(at, at);
			}
		};
		const close = () => {
			const open = isCurrent() ? openNote(view) : null;
			if (!open) return;
			const caret = caretAfterNote(view, open.at, open.node);
			const tr = view.state.tr.setMeta(commentOpenKey, { open: null });
			if (caret) tr.setSelection(caret);
			view.dispatch(tr);
			if (caret) view.focus();
			left();
		};
		for (const b of [save, cancel]) b.addEventListener('mousedown', (e) => e.preventDefault());
		save.addEventListener('click', () => {
			commit();
			// Words the note refuses keep the panel open, with the reason showing.
			if (why.hidden) close();
		});
		cancel.addEventListener('click', () => {
			field.value = original;
			typed = original;
			why.hidden = true;
			// An empty note the row made goes (commit takes it back and closes); any other note just closes with its words as they were.
			commit();
			close();
		});
		field.addEventListener('cs-note-commit', (e) => {
			commit();
			(e as CustomEvent<{ dirty: boolean }>).detail.dirty = field.value.trim() !== original.trim();
		});
		// Tell the editor the caret has left the note, so an outside change it held while the author wrote can land.
		const left = () => {
			if (!view.isDestroyed) view.dom.dispatchEvent(new CustomEvent('cs-note-left'));
		};
		field.addEventListener('keydown', (e) => {
			// A key that belongs to an input method (an Escape that cancels a composition) is not ours.
			if (e.isComposing) return;
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				field.value = original;
				typed = original;
				why.hidden = true;
				// Back to the slide, at the note: the editor's own selection may be anywhere else in the deck.
				const open = isCurrent() ? openNote(view) : null;
				// On a folded slide the blocks after the note are hidden, and the browser cannot hold a caret in hidden content, so it would land in the
				// next slide: the caret stays in the field there, as it does on a slide with no text.
				const anchor = open ? view.domAtPos(open.at).node : null;
				const folded = Boolean((anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('.cs-collapsed'));
				const caret = open && !folded ? caretNear(view.state.doc, open.at + open.node.nodeSize) : null;
				// A slide that is only a note has no text to return to, so the caret stays in the field rather than going to another slide.
				if (caret) {
					view.dispatch(view.state.tr.setSelection(caret));
					view.focus();
				}
			} else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
				e.preventDefault();
				commit();
			}
		});
		// The write waits for the blur's own turn, so it never dispatches from inside the view's update.
		field.addEventListener('blur', () =>
			queueMicrotask(() => {
				commit();
				left();
			}),
		);
		// Leaving the panel from Remove writes whatever the field holds, so the field and the deck cannot disagree.
		remove.addEventListener('blur', () =>
			queueMicrotask(() => {
				commit();
				left();
			}),
		);
		// The browser keeps one native undo stack for the page, so an undo or redo pressed on any button reaches into the field and changes it
		// without writing. The field only ever changes by what the author types into it: a change that arrives while it has no caret is undone.
		let typed = field.value;
		field.addEventListener('beforeinput', (e) => {
			if (document.activeElement !== field && e.inputType.startsWith('history')) e.preventDefault();
		});
		field.addEventListener('input', () => {
			if (document.activeElement === field) typed = field.value;
			else field.value = typed;
		});
		// Opening a note is the author choosing to write in it: the caret is in the field. The panel is built once per opening, so this
		// never fires for a panel that is merely redrawn. On a touch screen the tap that opened the note focuses the field itself
		// (`focusOpenNote`), inside the gesture, which is the only focus iOS answers with its keyboard: the note opens ready to type (the
		// owner's call, 2026-12-08, replacing 2026-10-23's "opens for reading"). This later focus is the pointer's.
		const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
		queueMicrotask(() => {
			if (touch || !field.isConnected || !isCurrent()) return;
			field.focus();
			// The caret goes to the end, where an author adds to a note; a bare focus() leaves it at the start.
			field.setSelectionRange(field.value.length, field.value.length);
		});
	}
	if (!locked) actions.append(save, cancel);
	actions.append(remove);
	wrap.append(why, actions);
	return wrap;
}

/** The caret to put back in the slide when a note's panel closes: just after the note, unless its slide is folded (the browser cannot hold a caret
 *  in hidden text) or has no text. */
function caretAfterNote(view: EditorView, at: number, node: PMNode): Selection | null {
	const anchor = view.domAtPos(at).node;
	const folded = Boolean((anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('.cs-collapsed'));
	return folded ? null : caretNear(view.state.doc, at + node.nodeSize);
}

/** The pill row + shared panel. Node decorations carry each pill's label and open state; one
 *  widget decoration renders the open panel directly after the run. */
export function commentRunPlugin() {
	const panelId = `cs-comment-panel-${++commentPanelSeq}`;
	return new Plugin<number | null>({
		key: commentOpenKey,
		state: {
			init: () => null,
			apply(tr, open) {
				const meta = tr.getMeta(commentOpenKey) as { open: number | null } | undefined;
				if (meta) return meta.open;
				if (open == null) return null;
				// Follow the open comment through every edit; drop it when it is gone.
				const mapped = tr.mapping.mapResult(open, 1);
				if (mapped.deleted) return null;
				const n = tr.doc.nodeAt(mapped.pos);
				return n && n.type.name === 'comment' ? mapped.pos : null;
			},
		},
		props: {
			// A selected note is a deliberate gesture (an arrow key onto it; Backspace or Delete then removes it), never something typed text may replace:
			// the editor can hold a node selection on a note it never meant to (a deck that opens with one, a slide-control refocus), and the
			// next printed character would delete it. The text goes to the nearest caret in the note's slide instead, or nowhere.
			// The same for a paste: it replaces the selection, so with a note selected the selection first moves to text. Where the slide has no
			// text the paste is dropped, not allowed to delete the note.
			handlePaste(view) {
				const sel = view.state.selection;
				if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'comment') return false;
				const caret = caretNear(view.state.doc, sel.to);
				if (!caret) return true;
				view.dispatch(view.state.tr.setSelection(caret));
				return false;
			},
			// And for an input method: starting a composition deletes a selected non-text node before any text input event is seen.
			handleDOMEvents: {
				compositionstart(view) {
					const sel = view.state.selection;
					if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'comment') return false;
					const caret = caretNear(view.state.doc, sel.to);
					if (caret) view.dispatch(view.state.tr.setSelection(caret));
					return false;
				},
			},
			// Backspace at the start of the block after a note, or Delete at the end of the block before one, SELECTS the note instead of removing it:
			// the next press removes it, so a caret that merely sits beside a note (a slide picked in the rail) never costs the author one.
			handleKeyDown(view, event) {
				// Held modifiers do not matter: Shift-, Ctrl- and Mod-Backspace are bound to join commands that delete a note outright.
			if (event.key !== 'Backspace' && event.key !== 'Delete') return false;
				const { selection } = view.state;
				// A note that is selected on purpose is removed by the next press (said here, not left to the engine's default, which Firefox does not run).
				if (selection instanceof NodeSelection && selection.node.type.name === 'comment') {
					view.dispatch(view.state.tr.deleteSelection());
					return true;
				}
				if (!(selection instanceof TextSelection) || !selection.empty) return false;
				const { $from } = selection;
				const forward = event.key === 'Delete';
				if (forward ? $from.parentOffset !== $from.parent.content.size : $from.parentOffset !== 0) return false;
				const $edge = view.state.doc.resolve(forward ? $from.after() : $from.before());
				const note = forward ? $edge.nodeAfter : $edge.nodeBefore;
				if (note?.type.name !== 'comment') return false;
				view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, forward ? $edge.pos : $edge.pos - note.nodeSize)));
				// Some engines move focus off the editor when a non-editable node becomes the selection; the next press has to arrive here.
				view.focus();
				return true;
			},
			handleTextInput(view, _from, _to, text) {
				const sel = view.state.selection;
				if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'comment') return false;
				const caret = caretNear(view.state.doc, sel.to);
				if (caret) view.dispatch(view.state.tr.setSelection(caret).insertText(text));
				return true;
			},
			decorations(state) {
				const open = commentOpenKey.getState(state);
				const decos: Decoration[] = [];
				for (const run of commentRuns(state.doc)) {
					const openIdx = run.positions.indexOf(open ?? -1);
					run.nodes.forEach((node, k) => {
						const pos = run.positions[k];
						const cls = ['cs-comment', `cs-comment-${commentKind(node.attrs.text as string)}`];
						if (k === 0) cls.push('cs-comment-first');
						if (k === run.nodes.length - 1) cls.push('cs-comment-last');
						if (pos === open) cls.push('cs-comment-open');
						// ARIA rides the DECORATION so it is recomputed from state every transaction.
						// `aria-controls` is set ONLY on the open pill: pointing at an id that does not
						// exist while the panel is closed is what axe's aria-valid-attr-value flags.
						const attrs: Record<string, string> = { class: cls.join(' '), 'aria-expanded': String(pos === open) };
						if (pos === open) attrs['aria-controls'] = panelId;
						decos.push(Decoration.node(pos, pos + node.nodeSize, attrs));
					});
					if (openIdx >= 0) {
						const node = run.nodes[openIdx];
						const pos = run.positions[openIdx];
						// `side: 1` keeps the panel after the run even when content is inserted at `to`.
						decos.push(
							Decoration.widget(run.to, (view) => buildCommentPanel(view, node, pos, Boolean(slideOfPos(view.state, pos)?.attrs.locked), panelId), {
								// After the notes row's adders (side 1) when the run ends the slide, so the panel opens under the whole row.
								side: 2,
								key: `cs-panel-${openSeq}`,
								// Keys and clicks inside the panel are the panel's, not the document's (Enter in the field would split a block, Mod-z would undo the deck, Enter on Remove would be cancelled).
								stopEvent: (e: Event) => e.target instanceof Element && e.target.closest('.cs-comment-panel') !== null,
								ignoreSelection: true,
							}),
						);
					}
				}
				return DecorationSet.create(state.doc, decos);
			},
		},
	});
}

/** The slide node containing document position `pos`, or null. */
function slideOfPos(state: EditorState, pos: number): PMNode | null {
	const $p = state.doc.resolve(pos);
	return $p.depth >= 1 ? $p.node(1) : null;
}

// The pill itself. Deliberately thin: it renders a label and reports a click. Everything that
// needs to know about SIBLINGS — which one is open, where the panel goes — belongs to the plugin.
export class CommentView {
	dom: HTMLElement;
	private tag: HTMLElement;
	private glyph: Element;
	private ac = new AbortController();

	constructor(
		private node: PMNode,
		private view: EditorView,
		private getPos: () => number | undefined,
	) {
		this.dom = document.createElement('button');
		(this.dom as HTMLButtonElement).type = 'button';
		this.dom.className = 'cs-comment';
		// The whole view is chrome, never editable text — an atom node with its own DOM.
		this.dom.contentEditable = 'false';
		// The shape is DRAWN, not typed (HARD RULE #29's reasoning: a typed glyph falls back to
		// whatever font the machine has). Inline SVG, currentColor, so it themes with the pill.
		this.dom.innerHTML =
			'<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g class="cs-comment-glyph"></g></svg><span class="cs-comment-tag"></span>';
		this.tag = this.dom.querySelector('.cs-comment-tag') as HTMLElement;
		this.glyph = this.dom.querySelector('.cs-comment-glyph') as Element;
		this.dom.addEventListener(
			'click',
			() => {
				const pos = this.getPos();
				if (pos === undefined) return;
				const open = commentOpenKey.getState(this.view.state);
				// A TOGGLE, and a radio at the same time: clicking the open pill closes it, clicking any
				// other pill moves the panel to that one. Selection-only transaction — no doc change —
				// so the structural guard waves it through and nothing re-emits the deck source.
				// The open note's words are written first, whether this click moves the panel or closes it: on a touch screen the tap may not
				// blur the field, and once the panel closes or `openSeq` moves it writes nothing. Words the note refuses keep it open, with
				// the reason showing, as folding does.
				if (open !== null) {
					const state = { dirty: false };
					this.view.dom.querySelector('.cs-comment-field')?.dispatchEvent(new CustomEvent('cs-note-commit', { detail: state }));
					if (state.dirty) return;
				}
				if (open !== pos) openSeq++;
				this.view.dispatch(this.view.state.tr.setMeta(commentOpenKey, { open: open === pos ? null : pos }));
				if (open !== pos) focusOpenNote(this.view);
			},
			{ signal: this.ac.signal },
		);
		this.render();
	}

	private render() {
		const text = this.node.attrs.text as string;
		const kind = commentKind(text);
		this.tag.textContent = KIND_LABEL[kind];
		this.dom.dataset.kind = kind;
		this.glyph.innerHTML = KIND_GLYPH[kind];
		this.dom.title = readableNote(text);
		// The pill NAMES a kind; it does not read the note out. Putting the whole body in the
		// accessible name made a screen reader announce the entire note as the button's label and
		// then again when the panel opened.
		this.dom.setAttribute('aria-label', `open the ${KIND_LABEL[kind]} comment`);
		// `aria-expanded` and `aria-controls` are NOT set here. They are decoration attributes (see
		// commentRunPlugin), because decorations are recomputed from state on every transaction while
		// this view is only updated when its node or decorations change — which is how the old
		// position-derived `aria-controls` went stale after a single keystroke.
	}

	update(node: PMNode) {
		if (node.type !== this.node.type) return false;
		this.node = node;
		this.render();
		return true;
	}
	// The pill rewrites its own DOM; without this ProseMirror reads that as an external mutation.
	ignoreMutation() {
		return true;
	}
	// The pill's own events stay in this view. Letting the mousedown through to ProseMirror was
	// tried, because it makes clicking a pill a NodeSelection and thus enables the ordinary atom
	// gesture (click, Backspace). It was REVERTED after measuring what else it enables: with the
	// node selected, the next printed character REPLACES it — so the innocent act of clicking a note
	// to read it, then carrying on typing, silently destroyed the note. Verified on the real Studio.
	// Reading must never arm a delete, so removal has its own control in the panel.
	//
	// `selectable: true` still earns its place on the spec: an arrow key, or a Backspace or Delete at the edge of the next block, selects a note
	// (`handleKeyDown` in `commentRunPlugin`), and a second Backspace or Delete removes it, on purpose (not on a slide that is only that note: the structural guard refuses an empty slide, so Remove in the panel is the way).
	stopEvent(e: Event) {
		return this.dom.contains(e.target as Node);
	}
	destroy() {
		this.ac.abort();
	}
}

/** Where the flashed lines are relative to what the author can see. Null when any of them is on screen (the eye finds it) or the lines have no drawing. */
function offscreenChip(view: EditorView, spec: FlashSpec): { dir: 'above' | 'below'; n: number; pos: number } | null {
	const host = view.dom.closest('.cs-host');
	if (!host) return null;
	const box = host.getBoundingClientRect();
	let above = 0;
	let below = 0;
	let nearestAbove: number | null = null;
	let nearestBelow: number | null = null;
	for (const b of spec.blocks) {
		const el = view.nodeDOM(b.from);
		if (!(el instanceof Element)) return null;
		const r = el.getBoundingClientRect();
		// A line on a folded slide draws nothing and cannot be scrolled to.
		if (r.width === 0 && r.height === 0) continue;
		if (r.bottom > box.top && r.top < box.bottom) return null;
		if (r.bottom <= box.top) {
			above++;
			nearestAbove = b.from;
		} else {
			below++;
			nearestBelow ??= b.from;
		}
	}
	// Changes on both sides: the one below, because a deck is written downward.
	if (nearestBelow != null) return { dir: 'below', n: below, pos: nearestBelow };
	if (nearestAbove != null) return { dir: 'above', n: above, pos: nearestAbove };
	return null;
}

// THE NOTES ROW (owner, 2026-12-07: "the say, handout, alt, note pill should always be present at the bottom and one click away so a
// user can edit or create them easily"). Every slide Compose can write ends in a quiet row: the note chips the slide already has
// (when they close it, as they usually do: they are the comment run drawn above), then "+ say", "+ handout", "+ alt" and
// "+ note" for each kind it does not have. A click on an adder writes that note at the slide's end and opens its panel with the
// field focused, so creating a note is one click and editing one is one click. The chips stay where the notes are: a note that is
// not drawn is one Backspace from deletion with nothing on screen (`commentNodeSpec`), so the row adds doors, it hides nothing.
//
// A note the row made and the author left empty is taken back when its panel closes (`freshNotes`), so a stray tap writes
// nothing to the deck. Only notes the row made: an empty note an author wrote keeps its bytes.
const NOTE_ORDER = ['say', 'handout', 'alt', 'note'] as const;
const notesRowKey = new PluginKey<number[]>('cs-notes-row');
const isEmptyNote = (n: PMNode | null | undefined) => n?.type.name === 'comment' && commentKind(n.attrs.text as string) !== 'comment' && !editableNote(n.attrs.text as string).trim();

/**
 * Put the caret in the note that was just opened, at the end of its words: ready to type, or to add to what is there. Called in the
 * same click or tap that opened it, after the dispatch built the panel: iOS raises the keyboard only for a focus inside the user's
 * own gesture, so a focus a frame later left the field unfocused and asked for a second tap (owner, iPhone, 2026-12-08).
 */
function focusOpenNote(view: EditorView): void {
	const field = view.dom.querySelector<HTMLTextAreaElement>('.cs-comment-field');
	if (!field || field.readOnly || field.disabled) return;
	field.focus();
	const end = field.value.length;
	field.setSelectionRange(end, end);
	holdCaret(field, end);
}

/** How long after a note opens its caret is held where the opening put it. */
const CARET_HOLD_MS = 700;

/**
 * Keep the caret where the opening put it while the opening tap settles. On an iPhone the note came up with its words all selected
 * (owner, 2026-12-08): the system applies its own selection after the gesture, over the one set in it. For a moment after opening, a
 * selection the author did not make (a range, before any touch or key of theirs in the field) collapses back to the caret: the end of
 * the words, or the start of an empty note. The author's own selection is never touched: their first pointer or key in the field ends it.
 */
function holdCaret(field: HTMLTextAreaElement, at: number): void {
	// The field's own document, not the global one: the hold can outlive the editor that opened it, and its last step must not reach a
	// page that is gone (a test torn down inside the hold threw from this timer: "document is not defined", docs-test on #4038).
	const doc = field.ownerDocument;
	const until = Date.now() + CARET_HOLD_MS;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let held = true;
	const restore = () => {
		if (Date.now() > until) return stop();
		if (doc.activeElement === field && field.selectionStart !== field.selectionEnd) field.setSelectionRange(at, at);
	};
	// Ends the hold once, whichever comes first: the author's pointer or key, or the time running out.
	const stop = () => {
		if (!held) return;
		held = false;
		clearTimeout(timer);
		doc.removeEventListener('selectionchange', restore);
		field.removeEventListener('select', restore);
		field.removeEventListener('pointerdown', stop);
		field.removeEventListener('keydown', stop);
	};
	doc.addEventListener('selectionchange', restore);
	field.addEventListener('select', restore);
	field.addEventListener('pointerdown', stop);
	field.addEventListener('keydown', stop);
	timer = setTimeout(stop, CARET_HOLD_MS);
}

function notesRowButtons(view: EditorView, getPos: () => number | undefined, missing: readonly NoteKind[]): HTMLElement {
	const row = document.createElement('span');
	row.className = 'cs-notes-add';
	row.contentEditable = 'false';
	for (const kind of missing) {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = 'cs-notes-add-btn';
		b.append(iconNode(`<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${KIND_GLYPH[kind]}</svg>`));
		// The word is drawn from an attribute, not written as text: the row sits inside the slide's content, and text there would read as the slide's
		// own words to anything that reads them (a copy of the slide's text, a test that the slide is empty: studio-smoke on #3965).
		b.dataset.label = `+ ${KIND_LABEL[kind]}`;
		b.setAttribute('aria-label', ADD_NAME[kind]);
		b.title = NOTE_HINT[kind];
		b.addEventListener('mousedown', (e) => e.preventDefault());
		b.addEventListener('click', () => {
			const at = getPos();
			if (at === undefined || view.isDestroyed) return;
			// The open note's words are written first, as a click on another chip does; words the note refuses keep it open.
			if (commentOpenKey.getState(view.state) != null) {
				const state = { dirty: false };
				view.dom.querySelector('.cs-comment-field')?.dispatchEvent(new CustomEvent('cs-note-commit', { detail: state }));
				if (state.dirty) return;
			}
			const pos = getPos() ?? at;
			const node = view.state.schema.nodes.comment.create({ text: `<!-- @${kind}{} -->` });
			openSeq++;
			view.dispatch(view.state.tr.insert(pos, node).setMeta(commentOpenKey, { open: pos }).setMeta(notesRowKey, { add: pos }));
			focusOpenNote(view);
		});
		row.append(b);
	}
	return row;
}

/** Each adder's accessible name: it holds the visible word, so a speech user can say what they see (WCAG 2.5.3). */
const ADD_NAME: Record<NoteKind, string> = { say: 'Add a say note', handout: 'Add a handout note', alt: 'Add an alt note', note: 'Add a speaker note' };
/** What each note is for, on its adder's hover (engineering/decisions/2026-11-20-four-notes.md). */
const NOTE_HINT: Record<NoteKind, string> = {
	say: 'Add what the narrator says on this slide',
	handout: 'Add words for the printed handout',
	alt: 'Add what a reader who cannot see the slide is told',
	note: 'Add a speaker note for you',
};
type NoteKind = (typeof NOTE_ORDER)[number];

export function notesRowPlugin() {
	return new Plugin<number[]>({
		key: notesRowKey,
		state: {
			init: () => [],
			apply(tr, fresh) {
				const meta = tr.getMeta(notesRowKey) as { add?: number; keep?: number[] } | undefined;
				let next = (meta?.keep ?? fresh).flatMap((p) => {
					const m = tr.mapping.mapResult(p, 1);
					return m.deleted ? [] : [m.pos];
				});
				if (meta?.add != null) next = [...next, meta.add];
				return next;
			},
		},
		// A note the row made, left empty when its panel closed, is taken back in the same step.
		appendTransaction(_trs, _old, state) {
			const fresh = notesRowKey.getState(state) ?? [];
			const open = commentOpenKey.getState(state);
			const closed = fresh.filter((p) => p !== open);
			if (!closed.length) return null;
			const tr = state.tr;
			for (const p of [...closed].sort((a, b) => b - a)) {
				const n = state.doc.nodeAt(p);
				if (isEmptyNote(n) && n) tr.delete(p, p + n.nodeSize);
			}
			return tr.setMeta(notesRowKey, { keep: fresh.filter((p) => p === open) });
		},
		props: {
			decorations(state) {
				const decos: Decoration[] = [];
				state.doc.forEach((slide, offset) => {
					if (slide.type.name !== 'slide' || slide.attrs.locked) return;
					const have = new Set<string>();
					slide.descendants((n) => {
						if (n.type.name === 'comment') have.add(commentKind(n.attrs.text as string));
						return n.isBlock && !n.isAtom;
					});
					const missing = NOTE_ORDER.filter((k) => !have.has(k));
					if (!missing.length) return;
					const end = offset + slide.nodeSize - 1;
					decos.push(Decoration.widget(end, (view, getPos) => notesRowButtons(view, getPos, missing), { side: 1, key: `cs-notes-add-${missing.join('-')}`, stopEvent: () => true, ignoreSelection: true }));
				});
				return DecorationSet.create(state.doc, decos);
			},
		},
	});
}

type PaneOpen = (getPos: () => number | undefined, paneIndex: number) => void;
function buildPlugins(getDefaultTag: () => string, getPaneOpen: () => PaneOpen | undefined = () => undefined, notation?: ObjectsPluginOptions, onFlashClear?: () => void, pointers?: ComposePointers) {
	return [
		structuralGuard(),
		commentRunPlugin(),
		notesRowPlugin(),
		// A refused pane-merging edit says why, as one status pill (lib/notify.ts), rather than doing nothing.
		paneMarkerGuard((reason) => notify(reason)),
		panePlugin(getPaneOpen),
		slideTitlePlugin(),
		collapsePlugin(),
		activeSlidePlugin(),
		changeFlashPlugin({ onClear: onFlashClear }),
		stateMarkerPlugin(pointers?.onMarker),
		...(pointers ? [linkClickPlugin(pointers.onLink)] : []),
		// A second click within 500 ms at the same screen spot is a double click to prosemirror-view, and where no word is
		// it selected nothing, so the caret stayed in the slide the first click chose (lib/compose/double-click-caret.ts).
		doubleClickCaretPlugin(),
		...(notation ? [inlineObjectsPlugin(notation)] : []),
		codeHighlightPlugin(),
		formatSyncPlugin(),
		// The find bar's query and highlights (lib/compose/find-target.ts drives them).
		search(),
		// ⌘F opens the Studio's find bar rather than the browser's, which cannot replace (only when one is wired).
		keymap({ 'Mod-f': () => composeFind.open() }),
		// No history() and no Mod-z binding: ⌘Z / ⌘⇧Z / Ctrl+Y bubble to the Studio root, which sends them
		// to Filo, and the undo comes back through `applyHistory` (Filo note §3.3).
		// Table cell navigation FIRST — Tab hops cells and appends a row off the end
		// (tabToNextCellOrAddRow), Shift-Tab hops back. Both return false outside a table, so Tab
		// falls through to list-item sink/lift. Enter is a no-op inside a table: a GFM cell is
		// single-line, and the default splitBlock would fracture the cell (cells are `inline*`
		// textblocks) — corrupting the grid.
		keymap({ Tab: tabToNextCellOrAddRow, 'Shift-Tab': goToNextCell(-1), Enter: (state) => isInTable(state) }),
		// FENCED CODE, and all three bindings close a trap rather than adding a nicety.
		//
		// `Tab` was bound by the table and list keymaps, both of which return false outside
		// their own context, and `baseKeymap` does not bind it at all — so a Tab pressed
		// inside a code sample fell through to the BROWSER and moved focus out of the
		// editor. `indentInCode` swallows it even when there is nothing to outdent, because
		// leaking focus is the failure, not the no-op.
		//
		// `Enter` on a blank last line leaves the fence. The only way out used to be
		// `Mod-Enter` (`exitCode`, from `baseKeymap`), which is undiscoverable on a desktop
		// and UNREACHABLE on a phone — the device this was reported from. Mod-Enter still
		// works; this is the exit a touch keyboard can actually press.
		keymap({ Tab: indentInCode(), 'Shift-Tab': indentInCode(true), Enter: exitCodeOnBlankLine }),
		keymap({
			Enter: splitListItem(deckSchema.nodes.list_item),
			Tab: sinkListItem(deckSchema.nodes.list_item),
			'Shift-Tab': liftListItem(deckSchema.nodes.list_item),
		}),
		// prosemirror-tables' editing plugin — cell selection, structural integrity, the
		// commands the toolbar drives. No columnResizing (GFM has no column widths).
		tableEditing(),
		keymap({ 'Mod-b': toggleMark(deckSchema.marks.strong), 'Mod-i': toggleMark(deckSchema.marks.em) }),
		// THE EDGE OF A CODE SPAN (lib/compose/code-edge.ts): → at its end steps outside the box, ← steps back in, and a tap
		// past the box puts the caret outside, so a phone with no arrow keys can still write after it.
		codeEdgePlugin(),
		keymap({ ArrowRight: stepOutOfCode, ArrowLeft: stepIntoCode }),
		// ⌘A scopes to the CURRENT SLIDE; a second ⌘A falls through to baseKeymap's own
		// `selectAll` for the whole deck. Must sit BEFORE `keymap(baseKeymap)` — the chain
		// runs in plugin order and stops at the first handler that returns true (#1650).
		keymap({ 'Mod-a': selectSlideThenDeck }),
		keymap(baseKeymap),
		inputRules({
			rules: [
				wrappingInputRule(/^\s*([-*])\s$/, deckSchema.nodes.bullet_list),
				wrappingInputRule(/^(\d+)\.\s$/, deckSchema.nodes.ordered_list, (m) => ({ order: +m[1] }), (m, node) => node.childCount + (node.attrs.order as number) === +m[1]),
				wrappingInputRule(/^\s*>\s$/, deckSchema.nodes.blockquote),
				textblockTypeInputRule(/^(#{1,6})\s$/, deckSchema.nodes.heading, (m) => ({ level: m[1].length })),
				// ``` opens a fence, TAGGED with what this slide's layout asks for — the same
				// default the toolbar door writes, so the two doors agree and neither can
				// produce the bare fence `code.docs.md` warns about three times. The tag is
				// read at RULE TIME (a function, not a captured value) because it depends on
				// the caret's slide, which is exactly what has just changed.
				//
				// prosemirror-inputrules disables every rule inside a `code` block, so this
				// cannot fire again from inside the fence it just opened.
				textblockTypeInputRule(/^```$/, deckSchema.nodes.code_block, () => ({ params: getDefaultTag() })),
			],
		}),
	];
}

// `visible` = whether the Compose surface is the active/visible pane. On mobile the editor and
// preview panes both stay mounted (the inactive one `inert`+hidden), and the grammar rail is
// portaled to <body> so it ESCAPES that hidden subtree — so it must render only for the active
// pane, else it would paint over the live preview (the body-portal render-gate).
/**
 * Compose's imperative surface — the twin of the markdown Editor's EditorHandle,
 * so the shell can drive either editor through the same two verbs.
 */
/** A transaction's name in the one undo history (Filo), when it is not "Typing" or "Change pane": Refine's `AI: …`. */
const STEP_LABEL = 'composeStepLabel';
/** The toast a step raises with its Undo ("Deleted slide 4."): set by a structural op that acts without asking. */
const UNDO_NOTE = 'composeUndoNote';

/**
 * The selection Refine may rewrite in Compose: non-empty, inside ONE textblock that is not code, on a slide Compose
 * can edit. Plain text in, plain text out, so the rewrite cannot break a list, a table or an object. Null otherwise.
 */
export function refinableRange(state: EditorState): { from: number; to: number } | null {
	const { from, to, $from, $to, empty } = state.selection;
	if (empty || !$from.sameParent($to) || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;
	if ($from.depth >= 1 && $from.node(1)?.attrs.locked) return null;
	// Only text, all in ONE set of marks. The rewrite comes back as plain text and replaces the range as one text node
	// carrying the marks at its start, so anything else in the range would be lost without a word: an inline object
	// (image, pill, math) or a line break never reaches the model at all, and a bold word inside plain text would
	// lose its bold. A selection like that is not offered.
	let marks: readonly Mark[] | null = null;
	let clean = true;
	// `nodesBetween` visits the ANCESTORS too (the slide, the block), so only inline nodes are judged; the walk
	// descends through everything else. (Judging every node failed every selection on the slide node itself, which a
	// real-browser spec caught: compose-refine.spec.ts.)
	state.doc.nodesBetween(from, to, (node) => {
		if (!clean) return false;
		if (!node.isInline) return true;
		if (!node.isText) clean = false;
		else if (marks === null) marks = node.marks;
		else if (!Mark.sameSet(marks, node.marks)) clean = false;
		return false;
	});
	return clean ? { from, to } : null;
}

/** What Compose tells the shell about an empty deck: whether it is blank (from the text Compose itself emits, so the first
 *  keystroke reports it in the same frame), and the empty line's bottom edge in client pixels, where the shell's start grid
 *  begins. The grid lives in the shell, not here: Compose unmounts on a switch to Source, Read or a lens, and a grid inside it
 *  rebuilt its four preview frames on every return (the checker on #3273, 4 → 8 → 12). */
export type EmptyState = { blank: boolean; lineBottom: number | null };

export type ComposeHandle = {
	/** Put the caret on a blank deck's empty line and focus it: the shell's start grid calls it on a tap outside its controls. */
	focusEmptyLine: () => void;
	/** The caret's column in its block, in the plain form both editors share (caret-line.ts), or null with no text caret. */
	caretColumn: () => CarriedColumn;
	/** The text Refine would rewrite: a selection inside one textblock of an editable slide, as plain text. */
	getSelection: () => { empty: boolean; text: string };
	/** Replace that selection with `text`, as its own undo step named `label`. False when there is no such selection now. */
	replaceSelection: (text: string, label?: string) => boolean;
	/** Scroll slide `index` into view. `focus` also takes keyboard focus and parks the
	 *  caret at the slide's first editable position (#1288). */
	revealSlide: (index: number, opts?: { focus?: boolean; keepCaret?: boolean; line?: string; col?: CarriedColumn }) => void;
	/** Scroll the document's END into view — the twin of `EditorHandle.revealTail`, and owed
	 *  for the same reason. A tour types through the CONTROLLED `source` path (`editorRef` is
	 *  null in Compose mode, so `buildTypeOps` never picks the native channel), which replaces
	 *  the document from React state and moves no caret, so nothing scrolls to follow it.
	 *
	 *  Like `revealSlide`, it scrolls the HOST rather than riding ProseMirror's own
	 *  `tr.scrollIntoView()` — measured not to move `.cs-host` at all (see that method). It is a
	 *  PURE scroll: no transaction, so it cannot disturb the document, move the caret, or fire
	 *  the caret→slide channel that would jump the preview on every keystroke of a demo. */
	revealTail: () => void;
	/** Apply a pick from the pane gallery (`PaneRequest`) — the component, its look's modifiers, and
	 *  the starter body when the pane starts fresh. Returns a token for `undoPane`, or null when
	 *  nothing changed (the slide moved on, or the pick is what the pane already holds). */
	applyPane: (req: PaneRequest, choice: PanePick) => unknown;
	/** Whether Compose could edit a component's starter once inserted (pane-model `starterEditable`):
	 *  StudioShell asks here so the pane gallery never offers one that would lock the slide, without
	 *  pulling the Compose model into the Studio's eager bundle. */
	starterEditable: (skeleton: string) => boolean;
	/** Undo that pick, but only while nothing has been written since (the token is the document
	 *  the pick produced): an Undo toast must never undo the author's later typing. */
	undoPane: (token: unknown) => boolean;
	/** The layout menu's reading of slide `index`: the component it holds, a fit test for every other one (whether it would keep
	 *  the slide's text), and the slide as it stands, to put back on Undo. Null when the slide is gone or locked. */
	/** The number `slide` has in Compose, which can trail the Studio (a co-editor's change waits while a note is written). -1: it is not there. */
	slideAt: (slide: HeldSlide) => number;
	layoutOf: (index: number) => { current: string; fit: (cls: string) => 'keeps' | 'fresh'; original: unknown } | null;
	/** Give slide `index` a layout (slide-layout.ts `applySlideLayout`), as its own history step: its class `tokens`, and, when
	 *  `skeleton` is set, that component's starter in place of the slide's body. False when nothing changed. */
	applyLayout: (index: number, choice: { tokens: string[]; skeleton: string | null }) => boolean;
	/** Put slide `index` back as `layoutOf` read it: the layout menu's Undo, one step for a whole visit. */
	restoreLayout: (index: number, original: unknown) => boolean;
	/** Slide `index`'s title as the "Title · not shown" field reads it (design/editorial.md §One title per slide, one heading per
	 *  pane): whether the slide draws its own heading (then that is its title), the title in its record, and the fill rule's
	 *  suggestion (the lint core's `titleGuess`, loaded on demand). Null when the slide is gone or locked. For a caller outside
	 *  the field (a test, the chat); the field itself reads the document. */
	titleOf: (index: number) => Promise<{ heading: boolean; recorded: string; guess: string | null } | null>;
	/** Write `title` into slide `index`'s record (`title=`, never drawn), adding a record when it has none, as its own history step.
	 *  False when nothing changed. */
	setTitle: (index: number, title: string) => Promise<boolean>;
	/** The selected text, whatever block it is in ('' when nothing is selected): what ⌘F seeds the find bar with. */
	selectedText: () => string;
	/** The find bar's way into Compose (lib/compose/find-target.ts): ProseMirror's search, highlighting in the slides. */
	findTarget: () => FindTarget;
	/** Show the text a Filo undo or redo produced, now, even while the editor has focus, with the caret
	 *  where the change was (an outside change keeps the caret where it was instead). Only the slides that differ change. */
	applyHistory: (text: string) => void;
	/** Is an IME composition running? An undo waits for it to end. */
	composing: () => boolean;
	/** Run `fn` once the running composition ends. */
	afterComposition: (fn: () => void) => void;
};

/**
 * THE COMPOSE PROBE, for the cross-tab e2e (#4264; owner's raise on #4300): how many outside changes the editor has taken in
 * and the text of the last one (the named signal a test waits on for ITS change, not a straggler),
 * the editor's OWN selection (not the page's, which lags while a change is drawn), and, when a test turns it on with
 * `window.__feybonComposeTrace = []`, every selection the editor's state passed through, with the kind of step that set
 * it. Nothing in the app reads it.
 */
const composeProbe = { outsideApplied: 0, lastOutside: '', view: null as EditorView | null };
type ProbeWindow = { __feybonComposeTrace?: unknown[]; __feybonComposeProbe?: () => unknown };
/** The kind of step a transaction is, for the trace: another writer's change, the pill pass, an undo, an edit, a move. */
function stepKind(tr: Transaction, changed: boolean): string {
	if (tr.getMeta(OUTSIDE)) return 'outside';
	if (isSilentPass(tr)) return 'silent';
	if (isFiloHistory(tr)) return 'history';
	return changed ? 'edit' : 'select';
}
function traceSelection(sel: Selection, step: Transaction | string, changed = false): void {
	const trace = typeof window === 'undefined' ? undefined : (window as unknown as ProbeWindow).__feybonComposeTrace;
	if (!trace) return;
	const kind = typeof step === 'string' ? step : stepKind(step, changed);
	const { $head } = sel;
	trace.push({ t: performance.now(), kind, from: sel.from, to: sel.to, line: $head.parent.textContent, offset: $head.parentOffset });
}
if (typeof window !== 'undefined')
	(window as unknown as ProbeWindow).__feybonComposeProbe = () => {
		const v = composeProbe.view;
		if (!v || v.isDestroyed) return { outsideApplied: composeProbe.outsideApplied, lastOutside: composeProbe.lastOutside, selection: null };
		const { $head, from, to } = v.state.selection;
		const slide = $head.depth >= 1 ? $head.index(0) : -1;
		return { outsideApplied: composeProbe.outsideApplied, lastOutside: composeProbe.lastOutside, selection: { from, to, slide, line: $head.parent.textContent, offset: $head.parentOffset } };
	};

/** Meta on the transaction that applies another writer's change in place (`applyInPlace`, caret kept). */
const OUTSIDE = 'csOutside';

/** What the scoped apply did (`scopedApply`): whether it placed the text, the flash it painted, and the budget e2e's measures. */
type ScopedApply = { applied: boolean; spec: FlashSpec | null; work: number; did: { scanned: number; removed: number; added: number } | null };

/** Record a User Timing entry, where the browser has User Timing. */
function measure(record: () => void): void {
	try {
		record();
	} catch {
		// No User Timing: nothing to record.
	}
}

/** Paint what a change changed, in the same transaction: a second, doc-less dispatch re-rendered the whole view again,
 *  measured at 38-57 ms in WebKit on the 134 KB deck. */
function flashInto(before: PMNode, tr: Transaction): FlashSpec | null {
	try {
		const spec = diffFlash(before, tr.doc);
		if (spec) tr.setMeta(flashKey, { flash: spec });
		return spec;
	} catch (e) {
		console.error('[compose] change flash', e);
		return null;
	}
}

/** THE CARET GOES WHERE THE CHANGE WAS (a Filo undo, Filo note §3.4). Replacing the slide the caret was in would otherwise
 *  map it to the slide's edge, and the next keystroke would land there. For one slide replaced by one, the slides' own diff
 *  says where the change ends. */
function caretAtChange(before: PMNode, r: { tr: Transaction; first: number; removed: number; added: number }): void {
	if (r.removed !== 1 || r.added !== 1) return;
	const end = before.child(r.first).content.findDiffEnd(r.tr.doc.child(r.first).content);
	if (!end) return;
	let at = 0;
	for (let i = 0; i < r.first; i++) at += r.tr.doc.child(i).nodeSize;
	r.tr.setSelection(TextSelection.near(r.tr.doc.resolve(Math.min(at + 1 + end.b, r.tr.doc.content.size)), -1));
}

/** Where `slide` (once at `at`) is in `doc`: the copy with the same text nearest its old place, else the slide that kept the
 *  caret's line and most of its others (`mostLinesShared`); -1 when none did. */
function slideByText(slide: PMNode, at: number, doc: PMNode, caretLine: string): number {
	const key = slideKeyOf(slide);
	const keys: string[] = [];
	doc.forEach((n) => {
		keys.push(slideKeyOf(n));
	});
	let best = -1;
	keys.forEach((k, j) => {
		if (k === key && (best < 0 || Math.abs(j - at) < Math.abs(best - at))) best = j;
	});
	return best >= 0 ? best : mostLinesShared(key, keys, new Set(), (j) => holdsLine(doc.child(j), caretLine));
}

/** A slide's own lines, for telling it apart: not blank, and not a directive or comment (`<!-- @meta{…} -->` is on nearly
 *  every slide, so it says nothing about which slide this is). */
const ownLines = (key: string): string[] => key.split('\n').filter((l) => l.trim() && !l.trim().startsWith('<!--'));

/** Whether `slide` still has a line whose text is `text` (plain text, as the caret's textblock reads: bold, a link or a pill
 *  change the Markdown, not this). Never for an empty line, which is every empty line. */
function holdsLine(slide: PMNode, text: string): boolean {
	if (!text.trim()) return false;
	let found = false;
	slide.descendants((n) => {
		if (found) return false;
		if (n.isTextblock) {
			if (n.textContent === text) found = true;
			return false;
		}
		return true;
	});
	return found;
}

/** The index in `keys` of the slide a moved AND rewritten slide became (a heading changed, its body did not), skipping
 *  `taken`: it must still hold the caret's own line (`holdsCaretLine`, by plain text) and at least half of the slide's other
 *  lines, and it is the one that shares the most. -1 when none does: then the hub decides, as it did before. */
function mostLinesShared(key: string, keys: string[], taken: ReadonlySet<number>, holdsCaretLine: (j: number) => boolean): number {
	const lines = new Set(ownLines(key));
	let best = -1;
	let most = 0;
	keys.forEach((k, j) => {
		if (taken.has(j) || !holdsCaretLine(j)) return;
		const own = ownLines(k);
		const n = own.filter((l) => lines.has(l)).length;
		if (n * 2 >= lines.size && n > most) {
			most = n;
			best = j;
		}
	});
	return best;
}

/** The text of the textblock the selection's head (else its anchor) sits in, when that is inside slide `i`; else empty. For a
 *  line with nothing on it yet (a new bullet), the line above. */
function caretLineIn(i: number, sel: Selection): string {
	for (const $p of [sel.$head, sel.$anchor]) {
		if ($p.depth < 1 || $p.index(0) !== i || !$p.parent.isTextblock) continue;
		const $line = $p.parent.content.size ? $p : Selection.findFrom($p.doc.resolve($p.before()), -1, true)?.$head;
		return $line && $line.index(0) === i ? $line.parent.textContent : '';
	}
	return '';
}

/**
 * Mark `r` as another writer's change and place the author's caret in it (#4264): where it was, mapped through the change
 * (`keptSelection`). A caret in a replaced slide follows THAT slide: the new slide with the same text (a move, a swap), else
 * the one that kept the caret's line and most of its others (moved and rewritten), else the slide the hub follows
 * (`hubSlide`), else the same place in the run. Never in a
 * folded slide's hidden text, the rule a rebuild keeps: the next key would land unseen.
 */
function placeOutsideCaret(r: { tr: Transaction; first: number; removed: number; added: number }, before: PMNode, prevSel: Selection, folded: string[], hubSlide: number | null, unwritten: Unwritten | null): void {
	r.tr.setMeta(OUTSIDE, true);
	if (unwritten) ({ doc: before, sel: prevSel } = unwritten);
	const newKeys: string[] = [];
	for (let j = 0; j < r.added; j++) newKeys.push(slideKeyOf(r.tr.doc.child(r.first + j)));
	const taken = new Set<number>();
	const became = new Map<number, number>();
	const pick = (i: number): number => {
		const known = became.get(i);
		if (known != null) return known;
		const key = slideKeyOf(before.child(i));
		let k = newKeys.findIndex((nk, j) => !taken.has(j) && nk === key);
		if (k < 0) {
			const line = caretLineIn(i, prevSel);
			k = mostLinesShared(key, newKeys, taken, (j) => holdsLine(r.tr.doc.child(r.first + j), line));
		}
		if (k >= 0) taken.add(k);
		else if (hubSlide != null && hubSlide >= r.first && hubSlide < r.first + r.added) k = hubSlide - r.first;
		else k = Math.min(i - r.first, r.added - 1);
		became.set(i, k);
		return k;
	};
	const kept = keptSelection(before, r.tr.doc, prevSel, r.first, r.removed, r.added, (p) => r.tr.mapping.map(p), pick);
	if (kept) {
		r.tr.setSelection(kept);
		unwritten?.putBack(r.tr);
	}
	const foldedAt = new Set(restoredSlideOffsets(r.tr.doc, folded));
	const { $head } = r.tr.selection;
	if (foldedAt.size && $head.depth >= 1 && foldedAt.has($head.before(1))) r.tr.setSelection(startSelection(r.tr.doc, foldedAt));
}

/** Where an open marker picker's marker went in `tr`: the same edit when the document did not change or the marker did not
 *  move, the moved one, or null to close.
 *  Another writer's change (`OUTSIDE`) and the pill pass after it (`isSilentPass`, which only redraws what is there) move it
 *  with its marker, while its `[` is still there; any other change is the author's, and closes it. */
function markerAfter(me: MarkerEdit | null, tr: Transaction, doc: PMNode, prevDoc: PMNode): MarkerEdit | null {
	if (!me || doc === prevDoc) return me;
	if (!tr.getMeta(OUTSIDE) && !isSilentPass(tr)) return null;
	const at = tr.mapping.mapResult(me.pos, 1);
	if (at.deleted || doc.textBetween(at.pos, Math.min(at.pos + 1, doc.content.size)) !== '[') return null;
	return at.pos === me.pos ? me : { ...me, pos: at.pos };
}

/** Whether the caret is in a note's panel inside this editor (its field, or its Remove button). */
function inNotePanel(view: EditorView): boolean {
	const el = document.activeElement;
	return el instanceof Element && view.dom.contains(el) && !!el.closest('.cs-comment-panel');
}

/** Whether a person is at this tab: on screen, with the window focused. A hidden tab keeps its focused element. */
/**
 * Focus the editor without moving its pane. ProseMirror focuses first and writes its selection to the page after; WebKit,
 * on that focus, scrolls the pane to the selection the PAGE still holds, `preventScroll` or not. After a reveal that had
 * just framed a picked slide, that old selection was the end of the deck: a rail pick of slide 41 of 60 left Compose
 * on slides 59 and 60 (webkit-tablet, 2026-12-18; Chromium and Gecko keep the scroll). The pane's scroll is put back.
 */
function focusInPlace(view: EditorView): void {
	const host = view.dom.closest('.cs-host');
	const keep = host?.scrollTop;
	view.focus();
	if (host && keep !== undefined && host.scrollTop !== keep) host.scrollTop = keep;
}

function personAtTab(): boolean {
	return document.visibilityState === 'visible' && document.hasFocus();
}

/** What a change Compose emits says about itself. */
export type ComposeChangeMeta = { close?: boolean; label?: string; undo?: string; origin?: string; /** The slide it put in, took out or moved. */ known?: Known };

/** A slide's top 8px under the pane's: where `revealSlide` puts it, and the place it names in a collapsed pane. */
const framedAt = (slide: Node | null): Anchor | undefined => (slide instanceof Element ? { el: slide, offset: 8 } : undefined);

export const ComposeView = React.forwardRef<ComposeHandle, { source: string; /** The Studio's index of `source`. */ deck?: Outline; /** The CSS of the deck's saved theme; none for a built-in palette (pill-sheet.ts). */ themeCss?: string; onChange: (next: string, meta: ComposeChangeMeta | undefined, /** The text this edit was made on: a co-editor's change can be on its way here. */ on: string) => void; /** Opens a live-edit panel's session (panel-session.ts): the link panel and the slide editor popup. */ panelSession?: BeginPanelSession; onHistory?: (verb: 'undo' | 'redo') => void; onCloseGroup?: () => void; resetKey?: string; className?: string; visible?: boolean; onTypingCollapse?: (collapsed: boolean) => void; onOpenSlideSettings?: (index: number) => void; slideHeadings?: SlideHeadings; slideBlocks?: SlideBlocks; slideFences?: SlideFences; onInsertBelow?: (index: number) => void; onCursorSlide?: (index: number) => void; onCursorText?: (text: string, quiet?: boolean) => void; /** Report the slide at the reading line while the READER scrolls `scroller` (lib/reading-follow.ts); returns a stop function. */ followReading?: (scroller: HTMLElement, measure: (units: number) => ReadingLayout | null) => () => void; /** The slide the Studio is on (the Fuoco hub's), read without side effects: the place Compose holds through a width change. */ focusSlide?: () => number; onSelectionChange?: (refinable: boolean) => void; focusAtMount?: (peek?: boolean) => { slide: number; line?: string | null; col?: CarriedColumn; focus?: boolean } | null; paneCatalog?: PaneCatalogRow[]; onOpenPanePicker?: (req: PaneRequest) => void; onOpenLayoutMenu?: (req: LayoutRequest) => void; onFind?: () => void; onView?: () => void; onOpenLibrary?: (filter?: 'motion') => void; pluginKinds?: readonly PluginKindEntry[]; onRetire?: (source: string, resetKey: string, on: string) => void; describeDelete?: (index: number) => string; /** Other people are in a Live session: a delete asks first, as the slide strip's does. */ askBeforeDelete?: boolean; emptyStart?: boolean; onEmpty?: (e: EmptyState) => void }>(function ComposeView({ source, deck, themeCss = '', onChange, panelSession, onHistory, onCloseGroup, resetKey = '', className, visible = true, onTypingCollapse, onOpenSlideSettings, slideHeadings, slideBlocks, slideFences, onInsertBelow, onCursorSlide, onCursorText, followReading, focusSlide, onSelectionChange, focusAtMount, paneCatalog, onOpenPanePicker, onOpenLayoutMenu, onFind, onView, onOpenLibrary, pluginKinds, onRetire, describeDelete, askBeforeDelete = false, emptyStart = false, onEmpty }, ref) {
	const hostRef = React.useRef<HTMLDivElement>(null);
	const viewRef = React.useRef<EditorView | null>(null);
	// WHERE "JUMP TO BOTTOM" LANDS: the last slide's box at the top of the pane (owner, 2026-12-18). The bottom padding
	// (the give, below) made the pane's own end a spot past the deck, with the last slide partway down a mostly empty pane.
	// A one-slide deck names nothing, so the jump goes to its real end. Read on scroll: one query for the editor, then its last child.
	const composeEnd = React.useCallback((): { top: number; bottom: number } | null => {
		const last = hostRef.current?.querySelector(':scope > .ProseMirror')?.lastElementChild;
		if (!last?.classList.contains('cs-slide') || !last.previousElementSibling?.classList.contains('cs-slide')) return null;
		const r = last.getBoundingClientRect();
		return { top: r.top, bottom: r.bottom };
	}, []);
	// Whether the pane is on screen: the end room below waits for the browser's own layout when it is not. Not through
	// `afterFirstLayout`, which waits once: a deck switched while the pane is hidden brings a new document to wait for.
	const visibleRef = React.useRef(visible);
	visibleRef.current = visible;
	/** Frame the new view's slide again once the end room is measured (set where the view is built, below). */
	const reframeRef = React.useRef<(() => void) | null>(null);
	// ROOM FOR THE LAST SLIDE TO REACH THE TOP. The fixed give below (`clamp(72px,38vh,520px)`) is a third of a screen, so
	// on a laptop the last slide's top could not scroll higher than partway down the pane, and "Jump to bottom" stopped
	// there. `--cs-end-room` tops it up to the pane's height less the last slide's, as Source's `scrollPastEnd()` does
	// (lib/quick-scroll.ts `pastEndRoom`); a deck that fits the pane gets none. Measured when the pane, the document or the
	// LAST SLIDE changes size, and when the slides are added, removed or reordered (a reorder can change which slide is last
	// without changing the document's height) or the editor's document element is replaced. The write waits a frame: done
	// inside the observer, the padding it changes resized a box the same observer watches, and a deck shrinking to fit
	// raised "ResizeObserver loop completed with undelivered notifications" (maker-checker on #4301).
	React.useEffect(() => {
		const host = hostRef.current;
		if (!host || typeof ResizeObserver !== 'function') return;
		let pm: Element | null = null;
		let last: Element | null = null;
		let room = -1;
		let frame = 0;
		const write = () => {
			frame = 0;
			if (!host.clientHeight) return; // collapsed: no height to measure against
			setRoom();
			// A new view was framed before this room was there, and could not scroll its slide to the top.
			const reframe = reframeRef.current;
			reframeRef.current = null;
			reframe?.();
		};
		const setRoom = () => {
			let r = 0;
			if (pm && last) {
				const lb = last.getBoundingClientRect();
				r = pastEndRoom(lb.bottom - pm.getBoundingClientRect().top, lb.height, host.clientHeight);
			}
			if (r === room) return;
			room = r;
			host.style.setProperty('--cs-end-room', `${r}px`);
		};
		const measure = () => {
			// A hidden pane waits for the observer's own first call with a slide in it, after the browser has laid the deck out.
			// The frame below would read before that layout, write, and lay the whole deck out a second time in one task.
			let taken = false;
			const nextPm = host.querySelector(':scope > .ProseMirror');
			if (nextPm !== pm) {
				if (pm) {
					ro.unobserve(pm);
					mo.disconnect();
					mo.observe(host, { childList: true });
				}
				pm = nextPm;
				if (pm) {
					taken = true;
					ro.observe(pm);
					mo.observe(pm, { childList: true });
				}
			}
			const tail = pm?.lastElementChild;
			const nextLast = tail?.classList.contains('cs-slide') ? tail : null;
			if (nextLast !== last) {
				if (last) ro.unobserve(last);
				last = nextLast;
				if (last) ro.observe(last);
			}
			if (!visibleRef.current && (taken || !last)) return;
			if (!frame) frame = requestAnimationFrame(write);
		};
		// A collapsed editor shown again: its last measure was of a pane squeezed to a strip on its way out. Measured before this
		// frame paints, and before the width anchor (its observer comes after this one) scrolls the last slide back to its place.
		let away = false;
		const ro = new ResizeObserver(() => {
			measure();
			const shown = host.clientHeight > 0;
			if (shown && away && room >= 0) setRoom();
			away = !shown;
		});
		const mo = new MutationObserver(measure);
		ro.observe(host);
		mo.observe(host, { childList: true });
		measure();
		return () => {
			cancelAnimationFrame(frame);
			ro.disconnect();
			mo.disconnect();
		};
	}, []);
	const onChangeRef = React.useRef(onChange);
	onChangeRef.current = onChange;
	// Where an emit goes while the editor is being torn down for another deck: to that deck's own id (`onRetire`), never to `onChange`, which by
	// then belongs to the next deck. Null the rest of the time.
	const onRetireRef = React.useRef(onRetire);
	onRetireRef.current = onRetire;
	const retiringRef = React.useRef<((src: string, meta: ComposeChangeMeta | undefined, on: string) => void) | null>(null);
	const onCloseGroupRef = React.useRef(onCloseGroup);
	onCloseGroupRef.current = onCloseGroup;
	// The baseline advance of the history transaction being dispatched (applyHistory).
	const historyCommitRef = React.useRef<((doc: PMNode) => void) | null>(null);
	// `resyncFrom`, for the handle (declared above it): the full rebuild a history apply falls back to.
	const resyncRef = React.useRef<((view: EditorView, src: string) => void) | null>(null);
	// `applyInPlace`, for the handle (declared above it): a whole new text applied as one transaction (assigned beside `resyncFrom`).
	const applyInPlaceRef = React.useRef<(view: EditorView, text: string, caret: 'change' | 'keep') => void>(() => {});
	// The Studio's history, through the bridge (a pane pick's Undo).
	const onHistoryRef = React.useRef(onHistory);
	onHistoryRef.current = onHistory;
	const onFindRef = React.useRef(onFind);
	onFindRef.current = onFind;
	// A new ProseMirror view exists: the find bar runs its query again on it (the handle reads the view live, but nothing
	// else tells the bar the view it searched is gone).
	const onViewRef = React.useRef(onView);
	onViewRef.current = onView;
	React.useEffect(() => {
		composeFind.open = () => {
			if (!onFindRef.current) return false;
			onFindRef.current();
			return true;
		};
		return () => {
			composeFind.open = () => false;
		};
	}, []);
	React.useEffect(() => {
		composeHistory.run = (verb) => onHistoryRef.current?.(verb);
		return () => {
			composeHistory.run = () => {};
		};
	}, []);
	const lastEmittedRef = React.useRef(source);
	const baselineRef = React.useRef<EmitBaseline | null>(null);
	// An outside change held back while an IME composition runs, or while the author writes a note (the outside-change
	// effect says why), applied when that ends. null = nothing pending.
	const pendingResyncRef = React.useRef<string | null>(null);
	// An outside change held while an IME composition is open or a note is being written: `base` is the text the editor's own
	// document says, so each local emit in the meantime (the composed text, the note's words) is moved onto the held change
	// instead of replacing it. The other writer's words are never dropped.
	const holdRef = React.useRef<{ base: string; refused?: boolean } | null>(null);
	// THE INDEX OF THE SLIDES COMPOSE SHOWS. While a co-editor's change is held back, the Studio's index is ahead of these
	// slides, and a number from it would be another slide here.
	const deckRef = React.useRef(deck);
	const deckShownRef = React.useRef(deck);
	const deckShown = React.useCallback(() => {
		if (!holdRef.current && deckRef.current?.source === lastEmittedRef.current) deckShownRef.current = deckRef.current;
		return deckShownRef.current;
	}, []);
	const paneSlideRef = React.useRef<HeldSlide | undefined>(undefined);
	deckShown();
	deckRef.current = deck;
	if (deck && paneSlideRef.current) heldAt(paneSlideRef.current, deck);
	const slideAt = React.useCallback((slide: HeldSlide) => {
		const now = deckShown();
		return now ? heldAt(slide, now) : -1;
	}, [deckShown]);
	// Apply a held outside change once no composition is open (assigned below, beside `resyncFrom`).
	const settleHoldRef = React.useRef<() => void>(() => {});
	const [failed, setFailed] = React.useState(false);
	// A change painted by the flash that is out of view: a chip says how many lines are above or below and scrolls to the nearest on a tap.
	const [flashChip, setFlashChip] = React.useState<{ dir: 'above' | 'below'; n: number; pos: number } | null>(null);
	// AN EMPTY DECK IS DRAWN EMPTY (engineering/decisions/2026-11-17-compose-empty-deck.md). The schema still holds one empty
	// slide (`doc → slide+`), but while the deck is blank (`isBlankDeck`) Compose draws none of its chrome: one empty line to
	// write on, as Source shows, and the host's start grid (`emptyStart`) under it. Read from the text Compose itself emits,
	// so the first keystroke clears it in the same frame, and from `source`, so an undo or a Source edit brings it back.
	// THE EDITOR'S OWN TEXT decides, never the `source` prop: an outside change held while the author writes a note (or for an
	// IME composition) is not on screen yet, and a flag that followed the prop showed the empty state over
	// text, or slide chrome over an empty line, until the next change (the checker on #3273). Set where the editor's text is
	// established: at creation, on every emitted edit, on a resync (`resyncFrom`) and on an undo applied in place.
	const [blank, setBlank] = React.useState(() => isBlankDeck(source));
	// The empty line's bottom edge, reported with `blank` to the shell, which places its start grid under it. Measured, not a
	// constant: the reserved bar's height depends on the pane's width (the pill wraps on a narrow pane) and on whether the slide
	// is active. Re-measured when the editor is rebuilt for another deck (`resetKey`): the slide node is new, and an observer
	// left on the old one would keep a stale edge (the checker on #3273).
	const onEmptyRef = React.useRef(onEmpty);
	onEmptyRef.current = onEmpty;
	const lastEmpty = React.useRef<EmptyState | null>(null);
	// The measure below, while one is live: the view is built in a passive effect, after the layout effect measured a host
	// with no line in it, so the view's construction measures again rather than waiting for a resize to say the line came.
	const measureEmptyRef = React.useRef<(() => void) | null>(null);
	const report = React.useCallback((e: EmptyState) => {
		const was = lastEmpty.current;
		if (was && was.blank === e.blank && was.lineBottom === e.lineBottom) return;
		lastEmpty.current = e;
		onEmptyRef.current?.(e);
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: resetKey stands for "the editor was rebuilt", so the slide node is new.
	React.useLayoutEffect(() => {
		const host = hostRef.current;
		if (!blank || !emptyStart || !host) {
			report({ blank, lineBottom: null });
			return;
		}
		// The slide too: its bar changes height when the slide turns active on a tap, and the host does not resize then. The
		// slide may not exist yet (the view comes later), so each measure observes the slide it finds.
		let watched: Element | null = null;
		const ro = new ResizeObserver(() => measure());
		const measure = () => {
			const slide = host.querySelector('.cs-slide');
			if (slide && slide !== watched) {
				if (watched) ro.unobserve(watched);
				watched = slide;
				ro.observe(slide);
			}
			const line = host.querySelector('.cs-slide-content');
			report({ blank: true, lineBottom: line ? Math.ceil(line.getBoundingClientRect().bottom) : null });
		};
		ro.observe(host);
		measure();
		measureEmptyRef.current = measure;
		return () => {
			ro.disconnect();
			if (measureEmptyRef.current === measure) measureEmptyRef.current = null;
		};
	}, [blank, emptyStart, resetKey, report]);
	// The floating selection bar (inline marks over a text selection) on DESKTOP, or null when there
	// is no non-empty selection — Bold / Italic / Code on the selected run. The block registers now
	// live on the slide's divider bar (context-sensitive), not a persistent gutter/rail.
	const [selBar, setSelBar] = React.useState<SelBar | null>(null);
	// `.cs-selbar` portals to <body> (below), escaping the mobile pane-swap wrapper's
	// `invisible`/`inert` entirely — the same class of leak `cs-paused` closes for `.cs-sb-pill`,
	// just via a different escape route (portal vs. CSS override). In practice `blur()` already
	// clears it before a pane swap can complete (canFloatBar() requires a fine pointer, mutually
	// exclusive with the touch-only paths that swap panes without a click), so this is a
	// structural belt-and-suspenders rather than a reproduced bug: if this pane goes inactive,
	// the bar can never legitimately still apply to a live selection.
	React.useEffect(() => { if (!visible) setSelBar(null); }, [visible]);
	// The pill slot (a DOM node owned by the ACTIVE slide's divider bar) into which a React
	// island is portaled — `TableControls` when the caret is in a table, the fence language
	// picker when it is in a code block. null = neither. The mount is owner-keyed
	// (islandHostRef) so a late unmount from the previous host can't clobber the new one.
	const [island, setIsland] = React.useState<{ slot: HTMLElement; kind: FormatIsland; stateful: boolean } | null>(null);
	const islandHostRef = React.useRef<object | null>(null);
	const mountIsland = React.useCallback((slot: HTMLElement | null, owner: object, kind: FormatIsland, stateful: boolean) => {
		if (slot) {
			islandHostRef.current = owner;
			setIsland({ slot, kind, stateful });
		} else if (islandHostRef.current === owner) {
			islandHostRef.current = null;
			setIsland(null);
		}
	}, []);
	// The Insert menu's slot: owned by the ACTIVE slide's bar, mounted by that slide and unmounted when it stops
	// being active. Owner-keyed like the island above, so a late unmount from the slide that just lost the bar
	// cannot clobber the one that just took it.
	// The slide's More menu (FormatMoreMenu) rides the same mount: both live while the slide is active.
	const [insertHost, setInsertHost] = React.useState<{ insert: HTMLElement; more: HTMLElement } | null>(null);
	const insertOwnerRef = React.useRef<object | null>(null);
	const mountInsert = React.useCallback((slot: HTMLElement | null, owner: SlideView) => {
		if (slot) {
			insertOwnerRef.current = owner;
			setInsertHost({ insert: slot, more: owner.moreSlot });
		} else if (insertOwnerRef.current === owner) {
			insertOwnerRef.current = null;
			setInsertHost(null);
		}
	}, []);

	// THE CHIP'S PICKER — one instance for the whole document, moved to whichever code
	// block's chip was clicked (the NodeView reports the element; Radix anchors to it
	// through `virtualRef`). A React root per fence would be the obvious shape and the
	// wrong one: a deck of 40 mermaid slides would carry 40 popovers that are shut.
	// WHICH BLOCK the last-clicked chip belongs to, re-measured every time Radix asks —
	// not the element, and not a rect frozen at click time. The node view holding the chip
	// is rebuilt on a caret move and again on blur — which opening the picker causes — so
	// an element anchor is detached before the popover can paint. A frozen rect survives
	// that but strands: scroll the editor and the popover stays where the chip WAS. So the
	// anchor keeps the block's document position and asks `nodeDOM` for the LIVE chip on
	// each call, falling back to the last rect it measured. `contextElement` is the
	// editor's own DOM, which is how Floating UI finds the scroll container to listen to:
	// with no element to walk up from, it only ever heard the window scroll.
	const [chipAnchor, setChipAnchor] = React.useState<ChipAnchor | null>(null);
	const openChipRef = React.useRef<HTMLElement | null>(null);
	const onChipClick = React.useCallback((el: HTMLElement, pos?: number) => {
		// Clicking the OPEN chip closes it. Identity is compared on the element we were
		// handed, which is enough: two chips never occupy the same rect.
		if (openChipRef.current === el) {
			openChipRef.current = null;
			setChipAnchor(null);
			return;
		}
		openChipRef.current = el;
		const view = viewRef.current;
		let last = el.getBoundingClientRect();
		setChipAnchor({
			contextElement: view?.dom,
			getBoundingClientRect: () => {
				const live = liveChip(view, pos) ?? (el.isConnected ? el : null);
				if (live) last = live.getBoundingClientRect();
				return last;
			},
		});
	}, []);
	// Ref-backed for the same reason the settings handler is: the NodeView factory is
	// built once per deck and must keep calling the CURRENT handler.
	const onChipRef = React.useRef(onChipClick);
	onChipRef.current = onChipClick;

	// THE ENGINE ARRIVES LATE, and the plugin cannot see it happen.
	//
	// `highlightFences` asks `window.FeybonPlayground` for tokens, but the engine is a
	// classic script the PREVIEW loads, not this editor — so on the first frames there
	// is nothing to ask, and a deck opened and never typed into would stay plain forever
	// because the plugin only recomputes on `docChanged`. The same applies a second time
	// to a LAZY grammar: `ensureFenceLanguages` fetches `powershell` on the preview's
	// render, and until it lands `languages.has('powershell')` is false and that fence
	// tokenizes to nothing.
	//
	// So: a BOUNDED poll that nudges the plugin until the picture stops changing. It ends
	// on the first settled tick (the engine is there and every visible fence has its
	// grammar) or at the cap, whichever comes first — never an open-ended interval. The
	// recompute is cheap and memoized per (tag, text), so a redundant tick costs a map
	// lookup per fence.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-armed per deck; the poll reads the live view through the ref.
	React.useEffect(() => {
		if (failed) return;
		let ticks = 0;
		const MAX_TICKS = 30; // ~12s at 400ms — past that the engine is not coming
		// What the picture looks like right now: the engine's presence plus the set of tags
		// it still cannot color. Two identical readings in a row means nothing more is
		// arriving — which is the honest stop, and it stops on a tag NO grammar will ever
		// have (```anima, a typo, a language highlight.js does not carry) instead of
		// spinning out the full cap waiting for something that is not coming.
		const snapshot = () => {
			const pg = typeof window !== 'undefined' ? window.FeybonPlayground : undefined;
			if (!pg?.highlightSpans) return null;
			const v = viewRef.current;
			if (!v) return null;
			const missing: string[] = [];
			v.state.doc.descendants((node) => {
				if (node.type.name !== 'code_block') return true;
				// Ask about the grammar that will actually COLOR it — `mermaid` registers into
				// the engine's hljs on its first render, so the poll has to wait for that too.
				const lang = highlightLanguageFor(leadingTag((node.attrs.params as string) || ''));
				if (lang && pg.languages?.has && !pg.languages.has(lang)) missing.push(lang);
				return false;
			});
			return missing.sort().join(',');
		};
		let last: string | null = null;
		const timer = setInterval(() => {
			const v = viewRef.current;
			// Never dispatch mid-composition: a transaction during IME composition is a
			// documented way to lose a half-typed character, and nothing here is urgent.
			if (v && !v.composing) {
				// A timer, not an input: take in a caret move ProseMirror has not read yet, or this
				// transaction writes the old caret back over it (pending-selection.ts).
				takePendingSelection(v);
				v.dispatch(v.state.tr.setMeta(codeHighlightKey, true));
			}
			const now = snapshot();
			const stable = now !== null && now === last;
			last = now;
			if (++ticks >= MAX_TICKS || stable) clearInterval(timer);
		}, 400);
		return () => clearInterval(timer);
	}, [resetKey, failed]);

	/**
	 * The tag the ``` input rule writes — the caret slide's own grammar default, i.e.
	 * exactly what the toolbar door writes, so the two doors cannot disagree.
	 *
	 * Read at RULE TIME rather than captured: it depends on the caret's slide, which is
	 * precisely what has just changed by the time the rule fires.
	 */
	const defaultTagAtCaret = React.useCallback(() => {
		const v = viewRef.current;
		const $from = v?.state.selection.$from;
		const directives = ($from && $from.depth >= 1 ? ($from.node(1).attrs.directives as string[]) : []) || [];
		return defaultFenceTag(directives, slideFencesRef.current, deckFenceTags(sourceRef.current));
	}, []);

	// The shell's handle onto this editor. `revealSlide` is the mirror of the markdown
	// Editor's: scroll the slide into view, and on a FOCUSING reveal put the caret at
	// the slide's first editable position so the next keystroke edits the slide the
	// preview picker just chose (#1288).
	React.useImperativeHandle(ref, () => ({
		focusEmptyLine: () => {
			const v = viewRef.current;
			if (!v || v.isDestroyed) return;
			v.dispatch(v.state.tr.setSelection(TextSelection.atStart(v.state.doc)));
			v.focus();
		},
		caretColumn() {
			const v = viewRef.current;
			if (!v || v.isDestroyed) return null;
			const sel = v.state.selection;
			if (!(sel instanceof TextSelection)) return null;
			let $h: ResolvedPos = sel.$head;
			// The page's own caret, when it is a move ProseMirror has not read yet (as `selectedText` does): ProseMirror reads
			// a caret the browser moved (an arrow key) into its state on a short delay, and a reload in that gap saved the
			// column from before the move (studio-pane-sync:148, under load). Only while Compose HAS FOCUS: unfocused,
			// ProseMirror does not write its selection to the page, so the page's caret can be stale (a phone: Preview, Next
			// slide, Compose left it in the slide before; the checker on #4008). And only on the SAME line as ProseMirror's
			// head: the caller saves the line from the focus hub, which follows ProseMirror, so a column from another line
			// would pair with the wrong text.
			const dom = typeof window === 'undefined' ? null : window.getSelection();
			if (v.hasFocus() && dom?.isCollapsed && dom.focusNode && v.dom.contains(dom.focusNode)) {
				try {
					const $dom = v.state.doc.resolve(v.posAtDOM(dom.focusNode, dom.focusOffset));
					if ($dom.parent === $h.parent && $dom.start() === $h.start()) $h = $dom;
				} catch {
					/* a node ProseMirror does not map (a widget): keep its own state */
				}
			}
			if (!$h.parent.isTextblock) return null;
			// Measured as `textContent` measures (each leaf's own `leafText`: inline math is its `$tex$`, a hard break is
			// nothing), so the count lines up with `plainColumnOf`; a ' ' per leaf put a caret after math inside the formula.
			return { col: plainColumnOf($h.parent.textContent, $h.parent.textBetween(0, $h.parentOffset).length) };
		},
		selectedText() {
			const v = viewRef.current;
			if (!v) return '';
			// The page's own selection first, when it is inside Compose: ProseMirror reads a keyboard selection (Shift+End)
			// into its state on a short delay, and ⌘F straight after it found the state still empty (measured).
			const dom = typeof window === 'undefined' ? null : window.getSelection();
			if (dom && !dom.isCollapsed && dom.anchorNode && v.dom.contains(dom.anchorNode)) return dom.toString();
			if (v.state.selection.empty) return '';
			const { from, to } = v.state.selection;
			return v.state.doc.textBetween(from, to, '\n');
		},
		getSelection() {
			const v = viewRef.current;
			const r = v && refinableRange(v.state);
			return v && r ? { empty: false, text: v.state.doc.textBetween(r.from, r.to) } : { empty: true, text: '' };
		},
		replaceSelection(text: string, label?: string) {
			const v = viewRef.current;
			const r = v && refinableRange(v.state);
			if (!v || !r) return false;
			// One textblock in, one out: a rewrite that came back in several lines joins into this one.
			const flat = text.replace(/\s*\n+\s*/g, ' ').trim();
			if (!flat) return false;
			v.dispatch(closeFiloGroup(v.state.tr.insertText(flat, r.from, r.to)).setMeta(STEP_LABEL, label));
			return true;
		},
		applyPane(req: PaneRequest, pick: PanePick) {
			const v = viewRef.current;
			if (!v) return null;
			const at = req.slide ? slideAt(req.slide) : req.slideIndex;
			if (at < 0 || at >= v.state.doc.childCount) {
				notify('Your change clashed with another edit. Check and try again.', { tone: 'error' });
				return null;
			}
			let slidePos = 0;
			for (let i = 0; i < at; i++) slidePos += v.state.doc.child(i).nodeSize;
			// The starter keeps a closing blockquote only for a component that reads one as its own
			// (quote, redline); anywhere else it would become a second Key Insight for the slide.
			const keepQuote = (paneNeedsRef.current?.[pick.cls]?.slots || []).some((sel) => sel.includes('blockquote'));
			const choice: PaneChoice = { cls: pick.cls, modifiers: pick.modifiers, starter: pick.skeleton === null ? null : paneStarter(pick.skeleton, keepQuote) };
			const tr = applyPaneChoice(v.state, slidePos, req.paneIndex, choice);
			if (!tr) return null;
			v.dispatch(tr);
			return v.state.doc;
		},
		starterEditable(skeleton: string) {
			return starterEditable(skeleton);
		},
		undoPane(token: unknown) {
			const v = viewRef.current;
			if (!v || v.state.doc !== token) return false;
			composeHistory.run('undo');
			return true;
		},
		findTarget() {
			return composeFindTarget(
				() => viewRef.current,
				(tr, name) => {
					tr.setMeta(STEP_LABEL, name);
				},
			);
		},
		slideAt,
		layoutOf(index: number) {
			const v = viewRef.current;
			if (!v || index < 0 || index >= v.state.doc.childCount) return null;
			const slide = v.state.doc.child(index);
			if (layoutBlocker(slide)) return null;
			return { current: slideLayout(slide), fit: slideFit(slide, paneNeedsRef.current, document), original: slide };
		},
		applyLayout(index: number, choice: { tokens: string[]; skeleton: string | null }) {
			const v = viewRef.current;
			if (index < 0) notify('Your change clashed with another edit. Check and try again.', { tone: 'error' });
			if (!v || index < 0 || index >= v.state.doc.childCount || !choice.tokens.length) return false;
			let pos = 0;
			for (let i = 0; i < index; i++) pos += v.state.doc.child(i).nodeSize;
			// A closing blockquote stays in the starter only for a component that reads one as its own, as in `applyPane`.
			const keepQuote = (paneNeedsRef.current?.[choice.tokens[0]]?.slots || []).some((sel) => sel.includes('blockquote'));
			const layout: SlideLayoutChoice = { tokens: choice.tokens, starter: choice.skeleton === null ? null : slideStarter(choice.skeleton, keepQuote) };
			const tr = applySlideLayout(v.state, pos, layout);
			if (!tr) return false;
			v.dispatch(tr.setMeta(STEP_LABEL, 'Change layout'));
			return true;
		},
		restoreLayout(index: number, original: unknown) {
			const v = viewRef.current;
			if (!v || index < 0 || index >= v.state.doc.childCount || !original) return false;
			let pos = 0;
			for (let i = 0; i < index; i++) pos += v.state.doc.child(i).nodeSize;
			const tr = restoreSlide(v.state, pos, original as PMNode);
			if (!tr) return false;
			v.dispatch(tr.setMeta(STEP_LABEL, 'Undo layout change'));
			return true;
		},
		async titleOf(index: number) {
			const read = () => {
				const v = viewRef.current;
				if (!v || index < 0 || index >= v.state.doc.childCount) return null;
				const slide = v.state.doc.child(index);
				return layoutBlocker(slide) ? null : slide;
			};
			const first = read();
			if (!first) return null;
			if (drawsTitle(first)) return { heading: true, recorded: '', guess: null };
			const recorded = recordedTitle(first);
			if (recorded) return { heading: false, recorded, guess: null };
			// The suggestion is the fill rule's guess (lib/authoring/title-guess.mjs), the one `feybon lint` prints.
			return { heading: false, recorded, guess: suggestedTitle(first, index + 1) };
		},
		async setTitle(index: number, title: string) {
			const v = viewRef.current;
			return v ? writeSlideTitle(v, index, title) : false;
		},
		applyHistory(text: string) {
			const v = viewRef.current;
			if (!v) return;
			// Filo's text supersedes anything held back: an outside change the undo just took back must not land later.
			pendingResyncRef.current = null;
			holdRef.current = null;
			if (text === lastEmittedRef.current) return;
			applyInPlaceRef.current(v, text, 'change');
		},
		composing() {
			return !!viewRef.current?.composing;
		},
		afterComposition(fn: () => void) {
			const dom = viewRef.current?.dom;
			if (!dom) return fn();
			dom.addEventListener('compositionend', () => setTimeout(fn, 0), { once: true });
		},
		revealSlide(index: number, opts?: { focus?: boolean; keepCaret?: boolean; line?: string; col?: CarriedColumn }) {
			const v = viewRef.current;
			if (!v) return;
			// Another pane navigated: the caret goes to the hub's slide, so the two agree again.
			readAwayRef.current = false;
			const doc = v.state.doc;
			if (index < 0 || index >= doc.childCount) return;
			let pos = 0;
			for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
			// For a collapsed pane, which cannot scroll until it is shown. The slide's top, even when the caret is lower.
			const place = framedAt(v.nodeDOM(pos));
			// An undo already put the caret where its change was; when that is inside this slide, leave it.
			if (opts?.keepCaret && v.state.selection.$head.depth >= 1 && v.state.selection.$head.index(0) === index) {
				lastSlideRef.current = index;
				// Bring the caret into view if it is off screen (the host scrolls, not the window).
				const host = hostRef.current;
				try {
					const c = v.coordsAtPos(v.state.selection.head);
					const box = host?.getBoundingClientRect();
					if (host && box && (c.top < box.top || c.bottom > box.bottom)) host.scrollTop += c.top - box.top - box.height / 3;
				} catch {
					// No layout (a hidden pane): nothing to scroll.
				}
				if (opts.focus) focusInPlace(v);
				anchorRef.current?.moved(place);
				return;
			}
			// `pos` is BEFORE the slide node; +1 enters it, and Selection.near finds the
			// nearest real text position from there — the slide's first editable spot,
			// whatever block happens to open it.
			const sel = shownLine(sourceNowRef.current, opts?.line) ? selectionAtFocus(doc, index, opts?.line, plainColumnOfCarried(opts?.col)) : noteSafe(doc, Selection.near(doc.resolve(Math.min(pos + 1, doc.content.size))));
			lastSlideRef.current = index; // pre-seed: this reveal must not echo back out
			v.dispatch(v.state.tr.setSelection(sel));
			// Scroll the HOST explicitly rather than riding ProseMirror's
			// `tr.scrollIntoView()`. Measured: with that flag the caret moved to the right
			// slide and `.cs-host` never scrolled at all — the target sat at y=1283 in a
			// 100–1024 viewport — so picking a slide in the preview left Compose showing a
			// different part of the deck. Positioning the slide's own node at the top of
			// the scroller is also the same answer every time, where a
			// scroll-the-caret-into-view would depend on where the caret happened to land.
			const node = v.nodeDOM(pos) as HTMLElement | null;
			const host = hostRef.current;
			if (node?.getBoundingClientRect && host) {
				const top = node.getBoundingClientRect().top - host.getBoundingClientRect().top;
				host.scrollTop += top - 8; // the same 8px breathing room the markdown editor leaves
				// A carried caret line (a reload's restore) lower than one screen shows: bring the caret into view too.
				if (opts?.line) {
					try {
						const c = v.coordsAtPos(v.state.selection.head);
						const b = host.getBoundingClientRect();
						if (b.height && (c.bottom > b.bottom - 24 || c.top < b.top)) host.scrollTop += c.top - b.top - b.height / 3;
					} catch {
						// No layout yet (a hidden pane): the slide's top stands.
					}
				}
			}
			if (opts?.focus) focusInPlace(v);
			// The reveal is the new place to hold: a width change in the same frame (a docked panel, the split opening) keeps it.
			anchorRef.current?.moved(place);
		},
		revealTail() {
			const v = viewRef.current;
			const host = hostRef.current;
			if (!v || !host) return;
			// The end of the DOCUMENT, not the last slide's box: a slide can be taller than the
			// pane, and scrolling its bottom edge in would race past the line being typed. This is
			// the direct analogue of CodeMirror's `coordsAtPos(doc.length)`.
			let bottom: number;
			try {
				bottom = v.coordsAtPos(v.state.doc.content.size).bottom;
			} catch {
				return; // a position ProseMirror cannot place (mid-resync) is not worth throwing over
			}
			const box = host.getBoundingClientRect();
			if (!(box.height > 0)) return;
			// Leave the room the TOUR'S OWN CAPTION is covering, for the reason `tour-chrome.ts`
			// documents: revealing to the bottom edge of the pane is revealing under the caption.
			const over = bottom - (box.bottom - tourChromeOverlap(host));
			// `nearest`, by hand: a tail already on screen moves nothing. The 8px is the same
			// breathing room `revealSlide` leaves.
			if (over > 0.5) {
				host.scrollTop += over + 8;
				anchorRef.current?.moved();
			}
		},
	}), [slideAt]);

	// The mobile shell (coarse pointer / ≤699px) drives the TYPING-MODE chrome collapse: when the
	// software keyboard is up, the shell's top bands collapse for a full writing surface.
	// `useVisualViewport` publishes the keyboard geometry only here, so desktop pays nothing.
	const railLayout = useRailLayout();
	const mobileShell = visible && railLayout && !failed;
	// MEASURE the keyboard on any device that HAS one, not only at rail widths. A
	// software keyboard is a property of the input device, not of viewport width, and
	// gating the measurement on `max-width: 699px` meant a TABLET got none of it: no
	// `--cs-kb-inset`, so nothing reserved scroll room under the caret, so when the
	// keyboard rose the browser satisfied "reveal the caret" by scrolling the LAYOUT
	// viewport — carrying the top nav and the editor's own toolbar off-screen with it.
	// Giving the scroller room below the caret lets the browser scroll THAT instead,
	// and the fixed chrome stays where it is.
	//
	// The typing-mode chrome COLLAPSE stays gated on `mobileShell`: that is the phone
	// treatment (fold the top bands away for a full writing surface) and a tablet has
	// the room not to need it. Measurement and collapse are separate concerns.
	const keyboardCapable = visible && !failed && !hasFinePointer();
	const { inset } = useVisualViewport(keyboardCapable);
	const keyboardUp = inset > 0;

	// TYPING MODE — when the software keyboard is up, the shell's top chrome collapses so the
	// writing surface gets the screen (the "so many toolbars while typing" fix). SCROLL is the
	// reveal driver: opening the keyboard collapses the chrome; scrolling UP on the writing
	// surface brings it back, scrolling down re-hides it — so every control stays reachable while
	// typing (a scroll-up away), which answers the inversion's keyboard-only-reachability objection.
	const onTypingRef = React.useRef(onTypingCollapse);
	onTypingRef.current = onTypingCollapse;
	// The caret's slide, published to the shell so the PREVIEW follows the slide you
	// are writing in — the direction Compose never had (#1288). Ref-backed (the
	// construct-once dispatchTransaction closes over it) and edge-triggered on
	// `lastSlideRef`, so it fires when the caret CROSSES a slide, not per keystroke.
	const focusAtMountRef = React.useRef(focusAtMount);
	focusAtMountRef.current = focusAtMount;
	// The deck (`resetKey`) the current view was built for, and the deck this render shows: they differ for one commit on
	// a deck switch, while the old view waits for its passive teardown.
	const viewKeyRef = React.useRef<string | null>(null);
	const resetKeyNowRef = React.useRef(resetKey);
	resetKeyNowRef.current = resetKey;
	const sourceNowRef = React.useRef(source);
	sourceNowRef.current = source;
	const onCursorSlideRef = React.useRef(onCursorSlide);
	onCursorSlideRef.current = onCursorSlide;
	// The caret block's text, for the preview's split-page pick (split-page-pick.ts). Plain text:
	// ProseMirror has already dropped the markdown syntax the picker would otherwise strip.
	const onCursorTextRef = React.useRef(onCursorText);
	onCursorTextRef.current = onCursorText;
	const lastCursorTextRef = React.useRef<string | null>(null);
	// Whether the selection is one Refine can rewrite (`refinableRange`), reported on change only, so the
	// Studio's Refine door shows in Compose as it does in Source (2026-11-10-compose-first.md §1.1).
	const onSelectionChangeRef = React.useRef(onSelectionChange);
	onSelectionChangeRef.current = onSelectionChange;
	const lastRefinableRef = React.useRef(false);
	const lastSlideRef = React.useRef(-1);
	// The reader scrolled the hub to a slide the caret is not on (lib/reading-follow.ts). The author's next caret move or
	// edit reports the caret's slide again, even inside the slide `lastSlideRef` already holds: the caret wins.
	const readAwayRef = React.useRef(false);
	/**
	 * Whether a transaction is NOT the author's own move, for a quiet caret-text report. The author moved the caret or
	 * changed the text; anything else (the silent pill pass, a meta-only step) is the editor's own, and its report only
	 * refreshes the hub's line, so a reader's scroll that took the focus elsewhere is not pulled back by a transaction
	 * nobody made. The author's move after a read clears the edge memory, so the caret's slide is reported again even
	 * inside the slide `lastSlideRef` holds.
	 */
	const settleReadAway = (tr: Transaction, restore: boolean, docChanged: boolean): boolean => {
		const author = !restore && (tr.selectionSet || (docChanged && !isSilentPass(tr)));
		if (author && readAwayRef.current) {
			readAwayRef.current = false;
			lastSlideRef.current = -1;
		}
		return !author;
	};
	const followReadingRef = React.useRef(followReading);
	followReadingRef.current = followReading;
	// Ref-backed so the construct-once NodeView factory always calls the CURRENT handler.
	const onOpenSlideSettingsRef = React.useRef(onOpenSlideSettings);
	onOpenSlideSettingsRef.current = onOpenSlideSettings;
	// The per-class grammar heading map (build-static), read live by each SlideView's syncFormat so
	// the Format group offers the grammar-correct heading register per the caret slide's `_class`.
	const slideHeadingsRef = React.useRef(slideHeadings);
	slideHeadingsRef.current = slideHeadings;
	const slideBlocksRef = React.useRef(slideBlocks);
	const describeDeleteRef = React.useRef(describeDelete);
	describeDeleteRef.current = describeDelete;
	const askBeforeDeleteRef = React.useRef(askBeforeDelete);
	askBeforeDeleteRef.current = askBeforeDelete;
	// A live-edit panel's session: while one is open, every change this view emits is the panel's (origin `panel`), since
	// the panel holds the focus. The shell's session takes back exactly those on Escape (panel-session.ts).
	const panelSessionRef = React.useRef(panelSession);
	panelSessionRef.current = panelSession;
	const panelOpenRef = React.useRef<{ label: string } | null>(null);
	/** What an emitted change says about itself: a live-edit panel's write (origin `panel`), a step of its own (`close`, with
	 *  its label and toast words), or nothing for ordinary typing. */
	const emitMeta = (tr: Transaction, known?: Known): ComposeChangeMeta | undefined => {
		const open = panelOpenRef.current;
		if (open) return { label: open.label, origin: 'panel' };
		if (known) return { ...emitMeta(tr), known };
		return closesFiloGroup(tr) ? { close: true, label: tr.getMeta(STEP_LABEL), undo: tr.getMeta(UNDO_NOTE) } : undefined;
	};
	const beginPanel = React.useCallback((label: string): PanelEditSession | null => {
		const s = panelSessionRef.current?.(label) ?? null;
		if (!s) return null;
		const mine = { label };
		panelOpenRef.current = mine;
		const end = () => {
			if (panelOpenRef.current === mine) panelOpenRef.current = null;
		};
		return {
			done: () => {
				end();
				s.done();
			},
			cancel: () => {
				end();
				return s.cancel();
			},
		};
	}, []);
	slideBlocksRef.current = slideBlocks;
	// The per-class FENCE map — a `_class` name → the fence language its own grammar
	// skeleton writes (`diagram` → mermaid, `code` → js). Same build-static route and
	// same lazy read as the two maps above, so the insert door and the ``` input rule
	// both default to the tag the layout already asks for rather than opening a modal.
	const slideFencesRef = React.useRef(slideFences);
	slideFencesRef.current = slideFences;
	// The pane gallery: what each layout needs to keep a pane's text (build-static, read live
	// like the maps above), and the opener. The opener the bars hold is ONE stable function that
	// reads the latest prop, so a re-render never invalidates the bars' decorations.
	// What each layout needs to find in a pane to keep its text, derived here from the catalog the
	// Studio fetches after the page (not inlined into it), so its code rides Compose's lazy chunk.
	const paneNeeds = React.useMemo(() => paneNeedsFrom(paneCatalog || []), [paneCatalog]);
	// Which components draw no title, for the "Title · not shown" field; the fields are drawn again when the catalog arrives.
	React.useEffect(() => {
		titleless.names = titlelessLayouts(paneCatalog || []);
		const v = viewRef.current;
		if (v && !v.isDestroyed) v.dispatch(v.state.tr.setMeta(slideTitleKey, 'catalog'));
	}, [paneCatalog]);
	const paneNeedsRef = React.useRef(paneNeeds);
	paneNeedsRef.current = paneNeeds;
	const onOpenPanePickerRef = React.useRef(onOpenPanePicker);
	onOpenPanePickerRef.current = onOpenPanePicker;
	// The layout button's opener, held by every SlideView: one stable function that reads the latest prop, like `openPane`.
	const onOpenLayoutMenuRef = React.useRef(onOpenLayoutMenu);
	onOpenLayoutMenuRef.current = onOpenLayoutMenu;
	const openLayout = React.useCallback((getPos: () => number | undefined, anchor: HTMLElement) => {
		const v = viewRef.current;
		const at = getPos();
		const opener = onOpenLayoutMenuRef.current;
		if (!v || at === undefined || !opener) return;
		const slideIndex = v.state.doc.resolve(at).index(0);
		opener({ slideIndex, slide: holdSlide(deckShown(), slideIndex, deckRef.current), anchor });
	}, [deckShown]);
	const openPane = React.useCallback<PaneOpen>((getPos, paneIndex) => {
		const v = viewRef.current;
		const at = getPos();
		const opener = onOpenPanePickerRef.current;
		if (!v || at === undefined || !opener) return;
		const slideIndex = v.state.doc.resolve(at).index(0);
		const slide = v.state.doc.child(slideIndex);
		const info = slidePanes(slide);
		const pane = info?.panes[paneIndex];
		if (!info || !pane) return;
		// A component that owns its `###`s (team-profile) would take the pane's title as one of its
		// own headings, so it is offered only to a pane that already holds it.
		const choices = paneChoices(info.direction, pane.share).filter((c) => c === pane.cls || !paneOwnsTitles(c));
		// The pane's own component stays on offer even where the manifest says it does not fit:
		// the gallery shows what the slide says, and lint:deck already names the misfit.
		if (!choices.includes(pane.cls)) choices.push(pane.cls);
		const fitOf = paneFit(slide, info, paneIndex, paneNeedsRef.current || {}, document);
		paneSlideRef.current = holdSlide(deckShown(), slideIndex, deckRef.current);
		opener({ slideIndex, slide: paneSlideRef.current, paneIndex, where: paneLabel(info.direction, paneIndex), share: pane.share, current: pane.cls, choices, fit: Object.fromEntries(choices.map((c) => [c, fitOf(c)])) });
	}, [deckShown]);
	// The live source, for the door's fallback (the tag this deck already uses most) and
	// for the picker's "In this deck" group. A ref, not a dep: the NodeView factory is
	// constructed once per deck and must not be rebuilt on every keystroke.
	const sourceRef = React.useRef(source);
	sourceRef.current = source;

	// THE INLINE-NOTATION KERNELS — the engine's own reader, writer and vocabulary for pills
	// (lib/authoring/inline-editors.js), loaded once from the authoring bundle the Markdown editor
	// already uses, so this is the same module instance and not a second copy. Null until it
	// lands; until then a pill is plain code and the "+ Pill" door declines.
	const kernelsRef = React.useRef<InlineKernels | null>(null);
	// The inline object the editor is open on, or null. One editor for the whole deck. The POSITION is
	// owned by the objects plugin, which maps it through every transaction; this is a mirror for
	// rendering (lib/compose/inline-objects.ts, "The open editor").
	const [objEdit, setObjEdit] = React.useState<OpenObject | null>(null);
	const closeObjEdit = React.useCallback(() => setObjEdit(null), []);
	// The link panel and the marker picker: one of each for the whole deck, opened by a click in the text (the plugins in
	// `buildPlugins`), the selection bar's Link button or Insert → Link. Each opening gets a fresh id, so the panel remounts.
	const [linkEdit, setLinkEdit] = React.useState<LinkEdit | null>(null);
	const linkEditRef = React.useRef<LinkEdit | null>(null);
	linkEditRef.current = linkEdit;
	const [markerEdit, setMarkerEdit] = React.useState<MarkerEdit | null>(null);
	const markerEditRef = React.useRef<MarkerEdit | null>(null);
	markerEditRef.current = markerEdit;
	const pointerSeq = React.useRef(0);
	const openLink = React.useCallback((range: { from: number; to: number }, focus: boolean) => {
		setSelBar(null);
		setLinkEdit({ id: ++pointerSeq.current, from: range.from, to: range.to, focus });
	}, []);
	const closeLink = React.useCallback(() => setLinkEdit(null), []);
	const openMarker = React.useCallback((pos: number, marker: string) => setMarkerEdit({ id: ++pointerSeq.current, pos, marker }), []);
	const closeMarker = React.useCallback(() => setMarkerEdit(null), []);
	/** Open the link panel from a button (the selection bar, Insert → Link): the caret's link, the selection, or a new placeholder. */
	const startLinkHere = React.useCallback(() => {
		const view = viewRef.current;
		if (!view) return;
		const why = linkBlocker(view.state);
		if (why) return notify(why);
		openLinkCommand(openLink)(view.state, view.dispatch);
	}, [openLink]);
	// Lazy readers for the Insert menu, stable so the menu island does not remount on every render.
	// The Library photo picker, opened by the Insert menu's Image door. The caret stays where it was in the document while it
	// is up, so a pick goes in at the place the author chose.
	const [pickerOpen, setPickerOpen] = React.useState(false);
	const openPicker = React.useCallback(() => setPickerOpen(true), []);
	// The inline kinds the installed plugins declare, read on every lookup (setPluginKindProvider). A change re-reads the deck so a
	// span of a kind just installed becomes an object without a keystroke.
	const pluginKindsRef = React.useRef<readonly PluginKindEntry[]>([]);
	pluginKindsRef.current = pluginKinds ?? [];
	setPluginKindProvider(() => pluginKindsRef.current);
	setPosterResolver(pictureUrlNow);
	React.useEffect(() => {
		const v = viewRef.current;
		const k = kernelsRef.current;
		if (v && k && pluginKinds) normalizeDeck(v, k, k.isLiteralFromSource(sourceRef.current));
	}, [pluginKinds]);
	const onOpenLibraryRef = React.useRef(onOpenLibrary);
	onOpenLibraryRef.current = onOpenLibrary;
	const getKernelsStable = React.useCallback(() => kernelsRef.current, []);
	const getSourceStable = React.useCallback(() => sourceRef.current, []);
	const getFencesStable = React.useCallback(() => slideFencesRef.current, []);
	React.useEffect(() => {
		let live = true;
		// Their own entry (esm/inline-editors.js), never the lint core: through the lint door they cost its whole 256 KB on the
		// main thread at boot (engineering/decisions/2026-12-19-studio-lighthouse.md, task 4).
		import('@/playground/inline-editors-source.js').then((src) => src.loadInlineEditors())
			.then((m) => {
				if (!live) return;
				const kernels = m as InlineKernels;
				kernelsRef.current = kernels;
				syncSheetRef.current();
				// Text that is an object becomes one now that the engine can say which spans those are.
				const v = viewRef.current;
				if (v) normalizeDeck(v, kernels, kernels.isLiteralFromSource(sourceRef.current));
				// A signal a test can wait for (HARD RULE #32: a signal, not network quiet): the kernels are in and the first
				// object pass has run, so no later transaction moves the caret on its own (studio-pane-sync.spec.ts).
				hostRef.current?.setAttribute('data-compose-kernels', '');
			})
			// Without the kernels a pill stays plain code and the insert door declines; say so in the console.
			.catch((e) => console.error('[compose] the pill editor could not load its kernels', e));
		return () => {
			live = false;
		};
	}, []);

	// THE PILL SHEET — the engine's pill rules, which come with the kernels, and the deck's tokens, read from the live
	// preview frame (lib/compose/pill-sheet.ts), so a pill is drawn here as the slide draws it. It is rebuilt
	// when what it was built from changes: the site palette or mode, the preview frame reloading, or
	// the deck's own front matter (a `palette:` edit restyles the preview without touching either of
	// those). `syncPillSheet` is cheap when nothing changed, so every trigger just asks.
	const syncSheetRef = React.useRef<() => void>(() => {});
	const themeCssRef = React.useRef(themeCss);
	themeCssRef.current = themeCss;
	React.useEffect(() => {
		let live = true;
		let tries = 0;
		let retry: number | undefined;
		let debounce: number[] = [];
		// Objects already on the page redraw with the new sheet.
		const repaint = () => {
			if (!live) return;
			// A new sheet means new tokens (a theme, a mode, an intensity): every remembered pill color is read again.
			forgetPaintRef.current();
			repaintObjects();
		};
		const sync = () => {
			const css = kernelsRef.current?.objectCss;
			if (css) syncPillSheet(css, themeCssRef.current, repaint);
		};
		syncSheetRef.current = sync;
		// The preview frame may not exist yet when Compose mounts: ask a bounded number of times. The kernels, which bring
		// the engine's rules, may not be in either: they ask again when they arrive.
		const waitForFrame = () => {
			if (!live || pillSheetReady() || tries++ >= 12) return;
			sync();
			retry = window.setTimeout(waitForFrame, 500);
		};
		waitForFrame();
		// The preview frame switches a moment AFTER the page does (a mode or palette change reaches it
		// asynchronously), so one read at 300ms can still see the old tokens. Measured on the real Studio:
		// one read left the pill light for good after a switch to dark. Reading again as the frame settles
		// is cheap (`syncPillSheet` rebuilds only when what it was built from changed).
		const later = () => {
			for (const t of debounce) window.clearTimeout(t);
			debounce = [300, 1000, 2500].map((ms) => window.setTimeout(sync, ms));
		};
		const mo = new MutationObserver(later);
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette', 'data-mode'] });
		// `load` does not bubble, so the capture phase is how a document-level listener hears an iframe's.
		const onFrameLoad = (e: Event) => {
			if (e.target instanceof HTMLIFrameElement && e.target.classList.contains('live')) later();
		};
		document.addEventListener('load', onFrameLoad, true);
		return () => {
			live = false;
			window.clearTimeout(retry);
			for (const t of debounce) window.clearTimeout(t);
			mo.disconnect();
			document.removeEventListener('load', onFrameLoad, true);
			releasePillSheet();
		};
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `source` and `themeCss` are the triggers (a front-matter theme edit, or an edited saved theme, restyles the preview); the body reads the frame.
	React.useEffect(() => {
		const t = window.setTimeout(() => syncSheetRef.current(), 600);
		return () => window.clearTimeout(t);
	}, [source, themeCss]);
	const onInsertBelowRef = React.useRef(onInsertBelow);
	onInsertBelowRef.current = onInsertBelow;
	const [chromeRevealed, setChromeRevealed] = React.useState(true);
	// Opening the keyboard collapses; closing it always restores the chrome.
	React.useEffect(() => {
		setChromeRevealed(!keyboardUp);
	}, [keyboardUp]);
	React.useEffect(() => {
		if (!mobileShell) return;
		const host = hostRef.current;
		if (!host) return;
		let last = host.scrollTop;
		const onScroll = () => {
			const y = host.scrollTop;
			const dy = y - last;
			if (Math.abs(dy) < 8) return; // ignore sub-threshold jitter
			if (dy < 0) setChromeRevealed(true); // scroll UP → reveal
			else if (y > 40) setChromeRevealed(false); // scroll DOWN (past the top) → hide
			last = y;
		};
		host.addEventListener('scroll', onScroll, { passive: true });
		return () => host.removeEventListener('scroll', onScroll);
	}, [mobileShell]);
	const chromeCollapsed = mobileShell && keyboardUp && !chromeRevealed;
	React.useEffect(() => {
		onTypingRef.current?.(chromeCollapsed);
	}, [chromeCollapsed]);

	// Re-import `src` into the editor, rebuilding the emit baseline. Shared by the
	// external-source effect and the on-blur flush.
	const resyncFrom = React.useCallback((view: EditorView, src: string) => {
		// Which slides the author had folded away, BEFORE the state is thrown out. A resync is
		// how every out-of-Compose slide op reaches this editor (rail add/duplicate/move/delete,
		// the add-slide gallery, a Markdown round trip), and each one used to silently unfold
		// everything. Read first, restore after — the doc the keys are matched against has to be
		// the new one.
		// A resync can start with no key or click (a co-editor's change in a live session, a held change settling on a
		// timer), and the caret it keeps is read from the state below: read a click ProseMirror has not taken in yet first,
		// or the rebuilt state puts the caret back on the slide the author just left (pending-selection.ts).
		takePendingSelection(view);
		const folded = collapsedKeys(view.state);
		const unwritten = baselineRef.current && takeUnwritten(view.state.doc, view.state.selection, baselineRef.current);
		const before = unwritten?.doc ?? view.state.doc;
		const doc = deckToDoc(src);
		// THE CARET STAYS ON ITS SLIDE AND LINE. The rebuilt state used to start at the top of the deck, and the next
		// transaction reported slide 1 as the author's move: after a reload the preview showed the restored slide for a
		// second and then jumped to slide 1 (owner, iPhone). A slide op that moves the author navigates after this, as before.
		// WHICH slide comes from the hub, which follows slides by identity: an outside change that inserts a slide above the
		// caret moves the caret's slide down one, and keeping the old INDEX put the caret on the slide before it with nothing
		// reported (the checker's catch). The old index is the fallback when there is no hub focus.
		const { $from } = unwritten?.sel ?? view.state.selection;
		const oldSlide = $from.depth >= 1 ? $from.index(0) : -1;
		// `peek`: where the caret belongs, without taking the keyboard or the carried column the next mount may need.
		// Not while the reader has scrolled the hub away from the caret (`readAwayRef`): the hub then names the slide being
		// read, and following it put the caret there on any resync, a co-editor's keystroke in Live included, so the author's
		// next words landed on the slide they were only reading (the checker's finding). The caret keeps its own slide.
		const hubAt = readAwayRef.current ? null : (focusAtMountRef.current?.(true) ?? null);
		// The caret's own slide by its text first (#4264): the hub follows a slide by identity, and loses it when another
		// writer moves AND rewrites it; then the slide that kept most of its lines is the one.
		const byText = oldSlide >= 0 ? slideByText(before.child(oldSlide), oldSlide, doc, $from.parent.isTextblock ? $from.parent.textContent : '') : -1;
		const slide = Math.min(byText >= 0 ? byText : hubAt && hubAt.slide >= 0 ? hubAt.slide : oldSlide, doc.childCount - 1);
		const sameSlide = byText >= 0 || !(hubAt && hubAt.slide !== oldSlide);
		const caretLine = sameSlide ? $from.parent.textContent : shownLine(src, hubAt?.line);
		const caretCol = sameSlide && $from.parent.isTextblock ? plainColumnOf($from.parent.textContent, $from.parent.textBetween(0, $from.parentOffset).length) : plainColumnOfCarried(hubAt?.col);
		const foldedAt = new Set(restoredSlideOffsets(doc, folded));
		let slideOffset = 0;
		for (let i = 0; i < slide; i++) slideOffset += doc.child(i).nodeSize;
		const keep = slide >= 0 && !foldedAt.has(slideOffset);
		if (keep) lastSlideRef.current = slide;
		// An empty line has no words to be found by: it is where the slides' own diff says.
		const onEmpty = keep && sameSlide && oldSlide >= 0 && $from.parent.isTextblock && !$from.parent.content.size;
		const selection = onEmpty ? Selection.near(doc.resolve(slideOffset + 1 + mapThroughDiff(before.child(oldSlide), doc.child(slide), $from.pos - $from.start(1)))) : keep ? selectionAtFocus(doc, slide, caretLine, caretCol) : startSelection(doc, foldedAt);
		let next = EditorState.create({ doc, selection, plugins: view.state.plugins });
		if (keep && sameSlide && unwritten) {
			const tr = next.tr;
			unwritten.putBack(tr);
			next = next.apply(tr);
		}
		view.updateState(next);
		// A rebuild is new text the preview has not drawn (an edit in Source or another tab), and it bypasses
		// `dispatchTransaction`, so it counts as an edit here (see `editSeq`).
		editSeq.current++;
		traceSelection(view.state.selection, 'rebuild');
		// BASELINE FIRST, DISPATCH SECOND. Both callers wrap this in a try/catch that only
		// logs, so a throw from the restore below would leave `updateState` already landed on
		// the NEW doc while `baselineRef` still held the OLD doc's node identities — every
		// slide would then miss the identity match and re-serialize, losing exactly the
		// byte-exactness the baseline exists to keep. No reachable throw was found (every
		// schema node that can sit inside a slide has a markdown serializer), so this is
		// ordering hygiene against a latent hazard, not a fixed break.
		baselineRef.current = initBaseline(doc);
		rebaselineSlides(next.doc, baselineRef.current);
		lastEmittedRef.current = src;
		setBlank(isBlankDeck(src));
		pendingResyncRef.current = null;
		holdRef.current = null;
		// The rebuilt doc has its pills as text again: turn them back into objects (a silent pass, so
		// no slide is re-serialized and the emit baseline keeps every untouched slide's bytes).
		const kernels = kernelsRef.current;
		if (kernels) normalizeDeck(view, kernels, kernels.isLiteralFromSource(src));
		if (folded.length) {
			// A selection-only transaction — no doc change — so the structural guard waves it
			// through and `dispatchTransaction`'s emit branch stays untouched (next.doc === prevDoc).
			view.dispatch(view.state.tr.setMeta(collapseKey, { restore: folded }));
		}
		setFlashChip(null);
		// Show what the outside change changed. A doc-less transaction, so nothing is emitted and nothing enters the undo history.
		try {
			const spec = diffFlash(before, view.state.doc);
			if (spec) {
				view.dispatch(view.state.tr.setMeta(flashKey, { flash: spec }).setMeta('addToHistory', false));
				setFlashChip(offscreenChip(view, spec));
			}
		} catch (e) {
			console.error('[compose] change flash', e);
		}
	}, []);

	resyncRef.current = resyncFrom;
	// APPLY A WHOLE NEW TEXT IN PLACE: only the slides it changed are replaced, in one transaction marked `FILO_HISTORY` (the
	// Studio already holds the text, so nothing is emitted and no filter refuses it). A Filo undo puts the caret where the change
	// was (`caret: 'change'`, Filo note §3.4). An outside change, another tab's or an actor's in this one, keeps the author's
	// caret and selection where they were (`caret: 'keep'`): ProseMirror maps them through the change, so a caret in a slide the
	// change missed stays exactly put, and one in the slide it changed moves with the text around it (#4264). When the scoped
	// apply cannot place the text, the full rebuild (`resyncFrom`) shows it, keeping the caret's slide, line and column.
	/** The scoped apply itself: one transaction, the flash and the caret in it. `applied` is false when it could not place
	 *  the text exactly, and the caller then rebuilds. `work` and `did` are the budget e2e's measures. */
	const scopedApply = (v: EditorView, text: string, history: boolean): ScopedApply => {
		const out: ScopedApply = { applied: false, spec: null, work: 0, did: null };
		const base = baselineRef.current;
		if (!base) return out;
		// Read before the change: the caret to carry, and the folds to keep by text (`slideKeyOf`; mapping drops a fold
		// inside a replaced run, as a full rebuild never did).
		const prevSel = v.state.selection;
		const folded = collapsedKeys(v.state);
		const before = v.state.doc;
		let t = performance.now();
		const r = historyTransaction(v.state, base, lastEmittedRef.current, text);
		if (!r) return out;
		out.did = { scanned: r.scanned, removed: r.removed, added: r.added };
		if (folded.length) r.tr.setMeta(collapseKey, { restore: folded });
		if (history) caretAtChange(before, r);
		else placeOutsideCaret(r, before, prevSel, folded, focusAtMountRef.current?.(true)?.slide ?? null, takeUnwritten(before, prevSel, base));
		out.spec = flashInto(before, r.tr); // last: it reads the deck as it will stand
		out.work += performance.now() - t;
		historyCommitRef.current = r.commit;
		try {
			v.dispatch(r.tr);
		} finally {
			historyCommitRef.current = null;
		}
		// Belt and braces: the scoped apply must emit exactly this text; if a deck shape ever defeats it, the full rebuild
		// shows the right text anyway.
		t = performance.now();
		out.applied = !!baselineRef.current && emitDeck(v.state.doc, baselineRef.current) === text;
		out.work += performance.now() - t;
		return out;
	};
	// APPLY A WHOLE NEW TEXT IN PLACE: only the slides it changed are replaced, in one transaction marked `FILO_HISTORY` (the
	// Studio already holds the text, so nothing is emitted and no filter refuses it). A Filo undo puts the caret where the change
	// was (`caret: 'change'`, Filo note §3.4). An outside change, another tab's or an actor's in this one, keeps the author's
	// caret and selection where they were (`caret: 'keep'`, `placeOutsideCaret`). When the scoped apply cannot place the text,
	// the full rebuild (`resyncFrom`) shows it, keeping the caret's slide, line and column.
	applyInPlaceRef.current = (v: EditorView, text: string, caret: 'change' | 'keep') => {
		const history = caret === 'change';
		// The e2e's named signal that an outside change is in the editor, whichever path placed it (`__feybonComposeProbe`).
		if (!history)
			queueMicrotask(() => {
				composeProbe.outsideApplied++;
				composeProbe.lastOutside = text;
			});
		// A click ProseMirror has not taken in yet is where the author is: read it before the change maps the caret.
		if (!history) takePendingSelection(v);
		let done: ScopedApply | null = null;
		try {
			done = scopedApply(v, text, history);
		} catch (e) {
			console.error(history ? '[compose] history apply' : '[compose] outside apply', e);
		}
		if (!done?.applied) return rebuild(v, text, history);
		lastEmittedRef.current = text;
		setBlank(isBlankDeck(text));
		pendingResyncRef.current = null;
		holdRef.current = null;
		// New slides arrive with their pills as text: a silent pass turns them back into objects.
		const kernels = kernelsRef.current;
		const t = performance.now();
		if (kernels) normalizeDeck(v, kernels, kernels.isLiteralFromSource(text));
		done.work += performance.now() - t;
		if (history) measure(() => performance.measure('filo:compose-work', { start: 0, duration: done.work, detail: { ...done.did, deck: text.length } }));
		// The chip that points at an off-screen change reads layout; it waits for the next frame rather than forcing one.
		const shown = done.spec;
		if (shown)
			requestAnimationFrame(() => {
				if (viewRef.current === v && !v.isDestroyed) setFlashChip(offscreenChip(v, shown));
			});
	};
	/** The full rebuild: every slide re-parsed, the whole view re-rendered. The budget e2e counts its mark and allows none. */
	const rebuild = (v: EditorView, text: string, history: boolean) => {
		if (history) measure(() => performance.mark('filo:compose-resync'));
		try {
			resyncRef.current?.(v, text);
		} catch (e) {
			console.error(history ? '[compose] history resync' : '[compose] resync', e);
		}
	};
	settleHoldRef.current = () => {
		const v = viewRef.current;
		const pending = pendingResyncRef.current;
		if (!v || pending == null || !holdRef.current) return;
		// A note still being written: it lands when the caret leaves the note (`cs-note-left`).
		if (inNotePanel(v)) return;
		// A new composition opened first: wait for that one to end, rather than rebuild under it.
		if (v.composing) {
			v.dom.addEventListener('compositionend', () => setTimeout(() => settleHoldRef.current(), 0), { once: true });
			return;
		}
		applyInPlaceRef.current(v, pending, 'keep');
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: construct-once per deck; `source` seeds the doc and syncs separately.
	React.useEffect(() => {
		if (!hostRef.current) return;
		setFlashChip(null);
		setFailed(false); // D3: a prior deck's parse failure must not stick to this one.
		let view: EditorView;
		// Apply an outside change held while a note field in the editor had the caret.
		const flushParkedResync = () => {
			const pending = pendingResyncRef.current;
			if (pending != null && viewRef.current) applyInPlaceRef.current(viewRef.current, pending, 'keep');
		};
		// Read ONCE per view: the shell hands out its "take the keyboard" decision a single time.
		const mountAt = focusAtMountRef.current?.() ?? null;
		try {
			const doc = deckToDoc(source);
			baselineRef.current = initBaseline(doc);
			lastEmittedRef.current = source; // this view starts from `source`, not from the last deck's text
			setBlank(isBlankDeck(source));
			// A NEW VIEW FOLLOWS THE FOCUS; it does not announce its own caret (the Markdown editor's rule, Editor.tsx). A view built
			// after a round trip through Source, or on a phone when the Compose pane comes back, started at the top of the deck, and
			// its first transaction reported slide 1 as the author's move: the preview and the rail jumped there (owner, iPhone).
			// It starts on the focused slide instead, with the slide memory seeded, so nothing is reported until the author moves.
			const at = mountAt;
			const onFocus = !!at && at.slide >= 0 && at.slide < doc.childCount;
			if (onFocus) lastSlideRef.current = at.slide;
			const clickCaret = pointerFocusCaret();
			view = new EditorView(hostRef.current, {
				state: EditorState.create({
					doc,
					selection: onFocus ? selectionAtFocus(doc, at.slide, shownLine(source, at.line), plainColumnOfCarried(at.col)) : startSelection(doc),
					plugins: buildPlugins(() => defaultTagAtCaret(), () => (onOpenPanePickerRef.current ? openPane : undefined), {
						getKernels: () => kernelsRef.current,
						getDeckLiteral: () => kernelsRef.current?.isLiteralFromSource(sourceRef.current) ?? false,
						onOpenChange: (open) => setObjEdit(open),
					}, () => setFlashChip(null), { onMarker: openMarker, onLink: openLink }).concat(ghostCaretPlugin(), activeLinePlugin(), markdownClipboardPlugin((message) => notify(message), pasteRemoteRefs)),
				}),
				nodeViews: {
					slide: (node, nodeView, getPos, decorations) =>
						new SlideView(node, nodeView, getPos as () => number, decorations, (i) => onOpenSlideSettingsRef.current?.(i), () => slideHeadingsRef.current, onInsertBelowRef.current ? (i) => onInsertBelowRef.current?.(i) : undefined, mountIsland, () => slideBlocksRef.current, mountInsert, (i) => describeDeleteRef.current?.(i) ?? 'this slide', onOpenLayoutMenuRef.current ? openLayout : undefined, () => askBeforeDeleteRef.current),
					comment: (node, nodeView, getPos) => new CommentView(node, nodeView, getPos as () => number | undefined),
					image: imageNodeView,
					inline_math: mathInlineNodeView,
					raw_block: rawBlockNodeView,
					inline_object: objectNodeView({ getKernels: () => kernelsRef.current, isRendered: () => pillSheetReady(), ensureData: ensureObjectData }),
					code_block: (node, nodeView, getPos) => new CodeBlockView(node, nodeView, (el, pos) => onChipRef.current(el, pos), getPos as () => number | undefined),
				},
				// Strip merged-cell spans on paste so the no-merge invariant holds on the DOCUMENT,
				// not just the toolbar — a pasted colspan/rowspan can't corrupt the serialized grid.
				transformPasted: (slice) => new Slice(stripCellSpans(slice.content), slice.openStart, slice.openEnd),
				dispatchTransaction(tr) {
					const prevDoc = view.state.doc;
					const next = view.state.apply(tr);
					updateKeepingSlides(view, next, repaintPillsRef.current);
					afterPaintTxRef.current(tr, next, prevDoc);
					traceSelection(next.selection, tr, next.doc !== prevDoc);
					retakeAnchorRef.current(tr);
					const refinable = refinableRange(next) !== null;
					if (refinable !== lastRefinableRef.current) {
						lastRefinableRef.current = refinable;
						onSelectionChangeRef.current?.(refinable);
					}
					// The open link panel follows its text through every change, and closes when the caret leaves the link
					// while the author is not in the panel, or when the link's text is gone.
					const le = linkEditRef.current;
					if (le) {
						const from = next.doc === prevDoc ? le.from : tr.mapping.map(le.from, 1);
						const to = next.doc === prevDoc ? le.to : tr.mapping.map(le.to, -1);
						const inPanel = document.activeElement instanceof Element && document.activeElement.closest('[data-link-panel]');
						const { from: sf, to: st } = next.selection;
						if (from >= to || (!inPanel && (sf < from || st > to))) setLinkEdit(null);
						else if (from !== le.from || to !== le.to) setLinkEdit({ ...le, from, to });
					}
					// The marker picker names a position it read on open: a change of the author's closes it. Another writer's
					// change (`OUTSIDE`) and the pill pass after it move it with its marker, and close it only when the `[` went.
					const marker = markerAfter(markerEditRef.current, tr, next.doc, prevDoc);
					if (marker !== markerEditRef.current) setMarkerEdit(marker);
					// Guard on the APPLIED doc, NOT `tr.docChanged`: a transaction the structural
					// guard REJECTS (a keystroke inside a locked slide, or a delete spanning a slide
					// boundary) still reports `tr.docChanged === true` — but `state.apply` returns the
					// unchanged state, so `next.doc === prevDoc`. Running the emit branch on that
					// no-op would null a HELD outside change (`pendingResyncRef`), silently dropping
					// it — for a keystroke that did nothing. Only a real doc change supersedes it.
					if (next.doc !== prevDoc && isFiloHistory(tr)) {
						// A Filo undo landing (applyHistory): the Studio already holds this text, so nothing
						// is emitted; the untouched slides keep their cached bytes.
						historyCommitRef.current?.(next.doc);
						pendingResyncRef.current = null;
						holdRef.current = null;
					} else if (next.doc !== prevDoc && isSilentPass(tr)) {
						// The inline-object pass changes how a slide is REPRESENTED, never what it says: re-point
						// the baseline at the new slide nodes and keep every cached byte, and emit nothing.
						if (baselineRef.current) rebaselineSlides(next.doc, baselineRef.current);
					} else if (next.doc !== prevDoc) {
						// A held outside change (an IME composition, a note being written) is MERGED with this
						// edit below. With no hold, nothing is pending (an outside change lands at once).
						// Edit-local emit: only the slide the caret changed is re-serialized;
						// every untouched slide re-emits its cached bytes (baselineRef).
						const base = baselineRef.current ?? initBaseline(next.doc);
						const src = emitDeck(next.doc, base);
						baselineRef.current = base;
						setBlank(isBlankDeck(src));
						// An outside change held for an IME composition or a note is MERGED, not superseded: the
						// author's edit (base to src) is moved onto it, and the merge goes out, so the deck keeps both. The
						// editor shows the merge when the composition ends. An edit that cannot be placed is refused, as the
						// session refuses one (live-controller.ts): the co-editor's change stays, the author is told, and the
						// editor shows the change when the composition ends.
						const hold = holdRef.current;
						const held = pendingResyncRef.current;
						if (hold && held != null) {
							const merged = applyOnto(hold.base, src, held);
							if (merged == null) {
								if (!hold.refused) notify("Your change clashed with another edit. Check and try again.", { tone: 'error' });
								hold.refused = true;
							} else {
								hold.base = src;
								pendingResyncRef.current = merged;
								lastEmittedRef.current = merged;
								(retiringRef.current ?? onChangeRef.current)(merged, emitMeta(tr), held);
							}
							// ProseMirror can end a composition without a `compositionend` (Android, on a timeout): settle on its last change.
							if (!view.composing) setTimeout(() => settleHoldRef.current(), 0);
						} else {
							pendingResyncRef.current = null;
							holdRef.current = null;
							const on = lastEmittedRef.current;
							lastEmittedRef.current = src;
							// `close`: this change is its own undo step (a pane pick), never joined to the typing before it.
							(retiringRef.current ?? onChangeRef.current)(src, emitMeta(tr, slideChange(prevDoc, next.doc)), on);
						}
					} else if (closesFiloGroup(tr)) {
						// An object edit just committed: the next change starts a new undo step.
						onCloseGroupRef.current?.();
					}
					// The caret's slide index — the top-level `slide` node it sits in. Edge-
					// triggered so the shell only hears about real crossings.
					//
					// A COLLAPSE RESTORE IS NOT A CROSSING. `resyncFrom` builds a fresh
					// EditorState, whose selection sits at doc start, and then dispatches the
					// restore; reading that selection here edge-fired `onCursorSlide(0)` and
					// snapped the shell's preview to slide 1 — but ONLY when something was
					// folded, i.e. only in the state the restore exists to preserve. Measured:
					// the same rail "move earlier" left the preview following the slide with no
					// fold, and jumped it to slide 1 with one. The author did not move the
					// caret, so nothing should be published. Seed the ref instead, so a later
					// real crossing still edge-fires.
					const { $from } = next.selection;
					const slideIdx = $from.depth >= 1 ? next.doc.resolve($from.before(1)).index() : -1;
					const isRestore = !!(tr.getMeta(collapseKey) as { restore?: string[] } | undefined)?.restore || tr.getMeta(flashKey) !== undefined;
					const quiet = settleReadAway(tr, isRestore, next.doc !== prevDoc);
					const blockText = $from.parent.textContent;
					if (!isRestore && blockText !== lastCursorTextRef.current) {
						lastCursorTextRef.current = blockText;
						onCursorTextRef.current?.(blockText, quiet);
					}
					if (slideIdx >= 0 && slideIdx !== lastSlideRef.current) {
						lastSlideRef.current = slideIdx;
						if (!isRestore) onCursorSlideRef.current?.(slideIdx);
					}
					// Selection-bar geometry LAST and guarded — a throw in coordsAtPos must never
					// abort the transaction and swallow the emit above.
					try {
						setSelBar(computeSelBar(view));
					} catch {
						setSelBar(null);
					}
				},
				handleDOMEvents: {
					// A click that focuses the editor keeps its caret: prosemirror-view's own focus timer could write the old caret
					// back before WebKit delivered the click's `selectionchange` (pointer-focus-caret.ts pins the internal it races).
					mousedown: clickCaret.mousedown,
					focus: clickCaret.focus,
					// Shift-Enter adds one line inside a paragraph (line-break-command.ts). A DOM handler, not a keymap entry: on iOS
					// prosemirror-view never passes an Enter keydown to the keymaps and answers it with a plain Enter, which splits the
					// block. A selected pill or image keeps Shift-Enter as the key that opens its editor, like Enter.
					keydown(v, event) {
						// ⌘Z / ⌘⇧Z / Ctrl+Y are Filo's. ProseMirror swallows Mod-[yz] itself (so the browser's
						// native undo never touches its DOM), which hides the chord from the Studio root, so it
						// is sent on from here. A note's own field keeps the browser's undo (`undoOwner`).
						const verb = undoChord(event);
						if (verb && !event.isComposing && undoOwner(event.target instanceof Element ? event.target : null) === 'filo') {
							event.preventDefault();
							composeHistory.run(verb);
							return true;
						}
						if (event.key !== 'Enter' || !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
						if (v.state.selection instanceof NodeSelection) return false;
						event.preventDefault();
						return insertLineBreak(v.state, v.dispatch);
					},
					// On blur, apply an outside change held while the caret was in a note.
					blur(_v, e) {
						// The undo doorbell's ring is not the author leaving: focus comes straight back, so the
						// selection bar stays.
						if (blurToDoorbell(e)) return false;
						setSelBar(null); // the selection bar never outlives focus
						flushParkedResync();
						return false;
					},
					// The same, when the caret leaves a note field (the note panel announces it after writing its words).
					'cs-note-left': (v) => {
						// Not while the caret sits on the panel's Remove button. Leaving a note gives the editor the caret (Escape,
						// Save, Remove, a click in the body), and nothing waits for the editor's blur any more: it lands now.
						if (!inNotePanel(v)) flushParkedResync();
						return false;
					},
				},
			});
			// A sheet that closes over Compose hands focus back through FOCUS_RETURN (ui/focus-return.ts): the view focuses and writes
			// its own selection in the same task, so the author's caret, or an insert's new slide, wins over the browser's reset
			// at the start of the deck however slow the machine (#3636).
			view.dom.addEventListener(FOCUS_RETURN, (e) => {
				e.preventDefault();
				view.focus();
			});
		} catch (e) {
			console.error('[compose] prosemirror', e);
			setFailed(true);
			return;
		}
		viewRef.current = view;
		composeProbe.view = view;
		viewKeyRef.current = resetKey;
		measureEmptyRef.current?.();
		onViewRef.current?.();
		// Frame the focused slide the way `revealSlide` does: its node at the top of the scroller, 8px of room. A pane with no
		// size yet (a desktop split collapsed to the preview hides it with `display: none`) is framed the first time it gets
		// a height, or it would show the right slide's caret scrolled to the top of the deck.
		let frameObserver: ResizeObserver | null = null;
		const observed = typeof ResizeObserver !== 'undefined';
		{
			const at = mountAt;
			const host = hostRef.current;
			if (at && at.slide >= 0 && (at.slide > 0 || !!at.line) && at.slide < view.state.doc.childCount && host) {
				let reframed = false;
				const frame = () => {
					// The slide the caret is on NOW, not the one at the mount: a pick, an edit above it or a rebuild may have moved
					// the caret before a hidden or collapsed pane is framed.
					const slide = view.state.selection.$from.index(0);
					let pos = 0;
					for (let i = 0; i < slide && i < view.state.doc.childCount; i++) pos += view.state.doc.child(i).nodeSize;
					const node = view.nodeDOM(pos) as HTMLElement | null;
					const box = host.getBoundingClientRect();
					if (!node?.getBoundingClientRect || !box.height) return false;
					host.scrollTop += node.getBoundingClientRect().top - box.top - 8;
					// Short of the top: the end room is not measured yet. Once more when it is, and only once.
					if (!reframed && node.getBoundingClientRect().top - box.top > 8.5) {
						reframeRef.current = () => void frame();
						reframed = true;
					}
					// The CARET, when the author left it lower in the slide than one screen shows (a long slide, a phone): bring it
					// a third of the way down, so the place they come back to is on screen, not just the slide's top.
					try {
						const c = view.coordsAtPos(view.state.selection.head);
						const b = host.getBoundingClientRect();
						if (c.bottom > b.bottom - 24 || c.top < b.top) host.scrollTop += c.top - b.top - b.height / 3;
					} catch {
						// No layout for the caret yet: the slide's top stands.
					}
					return true;
				};
				// A HIDDEN PANE NEVER FORCES LAYOUT HERE. On a phone this view is built behind the preview, just after the Studio
				// looks ready, and measuring a deck nobody can see laid out every slide inside the same task as the build. The
				// observer's first call comes after the browser's own layout, before that frame paints, so nothing shows unframed.
				// The reading watch and the width anchor below wait the same way (`afterFirstLayout`).
				if ((!visible && observed) || (!frame() && observed)) {
					frameObserver = new ResizeObserver(() => {
						if (!frame()) return;
						frameObserver?.disconnect();
						// This is the place to hold, caret included, over one a reveal named while the pane was hidden.
						anchorRef.current?.moved();
					});
					frameObserver.observe(host);
				}
			}
		}
		// The author switched INTO Compose from Source with a keyboard to hand (focusAtMount says so): take it, caret where they were.
		if (mountAt?.focus) focusInPlace(view);
		// Kernels that landed before the editor mounted: turn the pills into objects now.
		const loaded = kernelsRef.current;
		if (loaded) normalizeDeck(view, loaded, loaded.isLiteralFromSource(sourceRef.current));
		// The floating bar is positioned in viewport coords; a scroll of the writing surface
		// would strand it, so hide it on scroll (it returns on the next selection change).
		const host = hostRef.current;
		// A scroll of the writing surface would strand the viewport-positioned selection bar; hide it
		// (it returns on the next selection). The table controls live in the bar, so they scroll with it.
		const onScroll = () => {
			setSelBar(null);
		};
		host?.addEventListener('scroll', onScroll, { passive: true });
		// A READER'S SCROLL MOVES THE FOCUS: the shell reports the slide at the reading line to the hub. Each slide is a
		// top-level node, so its box is where it starts.
		const follow = followReadingRef.current;
		const stopReading = host && follow
			? afterFirstLayout(host, visible, () => follow(host, (units) => {
					if (view.isDestroyed || !host.isConnected) return null;
					const doc = view.state.doc;
					// The editor must show the text the hub counts: not while an outside change waits to be applied here, and
					// only with one slide node per slide, or a read would name an index in the other text.
					if (pendingResyncRef.current != null || doc.childCount !== units) return null;
					const base = host.getBoundingClientRect().top - host.scrollTop;
					const tops: number[] = [];
					let pos = 0;
					for (let i = 0; i < doc.childCount; i++) {
						const node = view.nodeDOM(pos) as HTMLElement | null;
						if (!node?.getBoundingClientRect) return null;
						tops.push(node.getBoundingClientRect().top - base);
						pos += doc.child(i).nodeSize;
					}
					readAwayRef.current = true;
					return { tops, level: 'unit' };
				}))
			: null;
		return () => {
			stopReading?.();
			frameObserver?.disconnect();
			reframeRef.current = null;
			host?.removeEventListener('scroll', onScroll);
			// A note still being written has not blurred (a deck switch removes the field without one), so its words are written now, to THIS deck:
			// `resetKey` is the deck this effect built the view for. The emit baseline is restored after, because the next deck's view does not share it.
			const field = view.dom.querySelector('.cs-comment-field');
			if (field && onRetireRef.current) {
				const emitted = lastEmittedRef.current;
				retiringRef.current = (src, _meta, on) => onRetireRef.current?.(src, resetKey, on);
				try {
					field.dispatchEvent(new CustomEvent('cs-note-commit', { detail: { dirty: false } }));
				} catch (e) {
					console.error('[compose] note write on teardown', e);
				} finally {
					retiringRef.current = null;
					lastEmittedRef.current = emitted;
					setSelBar(null);
				}
			}
			view.destroy();
			viewRef.current = null;
			baselineRef.current = null;
			pendingResyncRef.current = null;
			holdRef.current = null;
		};
	}, [resetKey, resyncFrom]);
	/** Holds the slide you are on across a width change (the effect below); retaken after each transaction. */
	const anchorRef = React.useRef<WidthAnchor | null>(null);
	const focusSlideRef = React.useRef(focusSlide);
	focusSlideRef.current = focusSlide;
	// THE PILL'S CONTEXT PAINT (lib/compose/pill-context.ts). A layout that colors a pill from where it sits (a kpi row's
	// status pill) does it on the pill's ancestors, which Compose does not draw, so the pill sheet alone left every such
	// pill an outline (owner, 2026-12-19). Compose reads those colors off the live preview when the preview changes,
	// remembers them under the slide's shape, and sets them on its own pills.
	const paintMemo = React.useRef(new PaintMemo()).current;
	/** The memo's version: a slide is painted again only when its node or the memo changed (or its pills were redrawn). */
	const paintVersion = React.useRef(0);
	const painted = React.useRef(new WeakMap<PMNode, number>()).current;
	/** A slide's settings, and the deck's front matter, as one string: the part of a shape that is not the pills. */
	const settingsOf = (doc: PMNode, slide: PMNode) => JSON.stringify([doc.attrs.frontMatter ?? '', slide.attrs.directives ?? []]);
	/** Does this slide's layout color its pills from context (pill-sheet.ts `contextClasses`)? */
	/** The palette the preview renders next: the one its host forces (the deck's theme, a live session's look), else the
	 *  site's (`<html data-palette>`; none, no theme check). A hidden preview's frame may still hold the old one (a `theme:` line changed or removed in Source). */
	const wantedPalette = (frame: HTMLIFrameElement | null) => frame?.closest('[data-palette-wanted]')?.getAttribute('data-palette-wanted') || document.documentElement.getAttribute('data-palette');
	/** Which pills carry their own color (`{Watch, c2}`): a frame drawn before the author added or removed one differs. */
	const ownColors = (pills: readonly Element[]) => pills.map((p) => p.getAttribute('data-c') ?? '').join('|');
	/** Every class the slide's settings name (`kpi attention`): the last settings comment that sets a class wins, as on the slide. */
	const slideClassesOf = (slide: PMNode) => {
		let payload = '';
		for (const d of (slide.attrs.directives ?? []) as string[]) payload = classPayloadOf(d) ?? payload;
		return payload;
	};
	const colorsFromContext = (slide: PMNode) => contextClasses().has(slideClassOf((slide.attrs.directives ?? []) as string[]));
	const paintFrame = React.useRef(0);
	/** Set the remembered paint on each slide's pills, once per frame however often it is asked. */
	const schedulePaintRef = React.useRef(() => {
		if (paintFrame.current) return;
		paintFrame.current = requestAnimationFrame(() => {
			paintFrame.current = 0;
			const view = viewRef.current;
			if (!view || view.isDestroyed) return;
			const doc = view.state.doc;
			const version = paintVersion.current;
			doc.forEach((slide, offset) => {
				if (painted.get(slide) === version) return;
				const dom = view.nodeDOM(offset);
				if (!(dom instanceof HTMLElement)) return;
				painted.set(slide, version);
				const pills = Array.from(dom.querySelectorAll<HTMLElement>(PILL_SELECTOR));
				if (pills.length) applyPaint(pills, paintMemo.get(shapeKey(settingsOf(doc, slide), dom, pills)), colorsFromContext(slide));
			});
		});
	});
	/** Paint every slide again on the next frame: the memo changed, or pills were redrawn. */
	const repaintAllRef = React.useRef(() => {
		paintVersion.current++;
		schedulePaintRef.current();
	});
	/** Forget every paint: the theme, the mode or the deck's tokens changed, so each color must be read again. */
	const forgetPaintRef = React.useRef(() => {
		paintMemo.clear();
		repaintAllRef.current();
		// The preview may have finished changing before the sheet caught up: read the slide it shows now.
		readPaintRef.current();
	});
	/** Read the paint of the slide the preview shows, if it is the slide Compose holds at that index. */
	const readPaintRef = React.useRef(() => {
		const view = viewRef.current;
		const frame = liveFrame();
		const fdoc = frame?.contentDocument;
		const win = frame?.contentWindow;
		if (!view || view.isDestroyed || !fdoc || !win || fdoc.readyState === 'loading' || frameSeq.current !== editSeq.current) return;
		const at = focusSlideRef.current?.() ?? -1;
		const doc = view.state.doc;
		if (at < 0 || at >= doc.childCount) return;
		const sections = fdoc.querySelectorAll('section');
		// The live preview draws the one slide the Studio is on; a frame holding the whole deck is read by position.
		const section = sections.length === 1 ? sections[0] : sections.length === doc.childCount ? sections[at] : null;
		if (!section) return;
		let offset = 0;
		for (let i = 0; i < at; i++) offset += doc.child(i).nodeSize;
		const dom = view.nodeDOM(offset);
		if (!(dom instanceof HTMLElement)) return;
		const pills = Array.from(dom.querySelectorAll<HTMLElement>(PILL_SELECTOR));
		if (!pills.length) return;
		const paint = readSlidePaint(section, (el) => win.getComputedStyle(el));
		if (!sameLabels(pills.map(pillLabel), paint.map((p) => p.label)) || headingOf(section) !== headingOf(dom)) return;
		// The frame must show THIS slide's rows: a hidden preview keeps the render from before an edit that moved a row.
		const framePills = Array.from(section.querySelectorAll(PILL_SELECTOR));
		if (rowsOf(section, framePills) !== rowsOf(dom, pills)) return;
		// …and those rows must say what Compose's say, drawn from the slide's classes and theme: that ties the read to what the frame
		// drew. `editSeq` alone counted a render started before an edit as drawn after it, and trusted any frame at mount.
		if (rowTexts(section, framePills) !== rowTexts(dom, pills) || ownColors(framePills) !== ownColors(pills)) return;
		if (!drawnFromSettings(section, slideClassesOf(doc.child(at)), wantedPalette(frame))) return;
		// Only a layout that colors pills from context is remembered: any other slide's pills need nothing, and keeping
		// their reads would crowd a seen kpi slide out of the bounded memo and back to the pending chip.
		if (!colorsFromContext(doc.child(at))) return;
		if (paintMemo.set(shapeKey(settingsOf(doc, doc.child(at)), dom, pills), paint)) repaintAllRef.current();
	});
	/** Read again over the next two seconds: the caret moved to another slide, and the Studio's slide, the preview and
	 *  Compose arrive at it in no fixed order. A frame that changed while the Studio still named the old slide was
	 *  rejected, and nothing else would ask again (3 in 45 runs under load). Each read is cheap, and guarded as ever. */
	const readSoonTimers = React.useRef<number[]>([]);
	const readSoonRef = React.useRef(() => {
		for (const t of readSoonTimers.current) window.clearTimeout(t);
		readSoonTimers.current = [150, 400, 1000, 2000].map((ms) => window.setTimeout(() => readPaintRef.current(), ms));
	});
	/** A deck setting changed and the pills kept their DOM: the paint they hold belongs to the old setting. */
	const repaintPillsRef = React.useRef(() => {
		repaintAllRef.current();
		readSoonRef.current();
	});
	const caretSlide = React.useRef(-1);
	/** After a transaction: an edit repaints the changed slides; a caret that moved to another slide reads again. */
	/** THE FRAME MUST HAVE DRAWN SINCE THE LAST EDIT. `editSeq` counts Compose's edits; `frameSeq` is the edit count the
	 *  preview had caught up to when it last drew (a new document, or a slide section replaced). A hidden preview follows
	 *  slide moves but not edits, so after an edit it keeps the old slide: an Enter that split two pills in a kpi row kept
	 *  the labels, the heading and the rows, and the old row's color was stored for the moved pill (the claim-5 review,
	 *  2026-12-19, reproduced on a phone). A read counts only when the frame drew after the last edit; until then a changed
	 *  shape waits as the neutral chip. */
	const editSeq = React.useRef(0);
	const frameSeq = React.useRef(0);
	const afterPaintTxRef = React.useRef((tr: Transaction, next: EditorState, prevDoc: PMNode) => {
		if (next.doc !== prevDoc) {
			// A silent pass (the kernels loaded, so code became pills; a resync) changes how a slide is held, not what it
			// says, so the preview has nothing new to draw. Counting it kept every read refused on a phone, whose hidden
			// preview never draws again until the author moves.
			if (!isSilentPass(tr)) editSeq.current++;
			schedulePaintRef.current();
		}
		const caretAt = next.selection.$from.depth >= 1 ? next.selection.$from.index(0) : -1;
		if (caretAt === caretSlide.current) return;
		caretSlide.current = caretAt;
		readSoonRef.current();
	});
	// When to read: only when the preview frame loads or changes (another slide, an edit it has rendered, a theme or mode),
	// never on an edit alone, which a hidden preview has not rendered. Its own observer on the frame's body, re-attached as
	// the frame is replaced; the wait is trailing, with a ceiling so a frame that never stops changing is still read.
	React.useEffect(() => {
		let fdoc: Document | null = null;
		let loading: { doc: Document; seq: number } | null = null;
		let mo: MutationObserver | null = null;
		let timer = 0;
		let first = 0;
		const fire = () => {
			window.clearTimeout(timer);
			timer = 0;
			first = 0;
			readPaintRef.current();
		};
		const read = () => {
			const now = performance.now();
			if (!first) first = now;
			window.clearTimeout(timer);
			if (now - first > 600) fire();
			else timer = window.setTimeout(fire, 120);
		};
		const watch = () => {
			const d = liveFrame()?.contentDocument ?? null;
			// A document still loading may have no body to watch yet: leave it for its load, or its draws would never be seen. Keep
			// the edit count it started from, so an edit made while it loads does not count as drawn.
			if (d && !d.body) {
				if (loading?.doc !== d) loading = { doc: d, seq: editSeq.current };
			} else if (d !== fdoc) {
				mo?.disconnect();
				mo = null;
				fdoc = d;
				// A new frame document is a fresh draw of the current source.
				if (d) frameSeq.current = loading?.doc === d ? loading.seq : editSeq.current;
				loading = null;
				if (d && typeof MutationObserver !== 'undefined') {
					mo = new MutationObserver((records) => {
						if (records.some(drewSection)) frameSeq.current = editSeq.current;
						read();
					});
					mo.observe(d.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
				}
			}
			// Always read: the pills may have just been drawn (a read before them finds nothing to compare). Never on an edit.
			read();
		};
		let loadTimer = 0;
		const onFrameLoad = (e: Event) => {
			if (!(e.target instanceof HTMLIFrameElement && e.target.classList.contains('live'))) return;
			window.clearTimeout(loadTimer);
			loadTimer = window.setTimeout(watch, 0);
		};
		document.addEventListener('load', onFrameLoad, true);
		// Redrawn pills lost their inline paint; a new frame document may have arrived with them.
		const stopRepaint = onObjectsRepaint(() => {
			repaintAllRef.current();
			watch();
		});
		// A pill drawn for the first time (the kernels loaded, so code became pills) has nothing to compare until now.
		const stopDrawn = onObjectsDrawn(() => {
			repaintAllRef.current();
			watch();
		});
		watch();
		return () => {
			window.clearTimeout(timer);
			// A frame load just before unmount would otherwise run `watch` after this and leave an observer attached.
			window.clearTimeout(loadTimer);
			mo?.disconnect();
			document.removeEventListener('load', onFrameLoad, true);
			stopRepaint();
			stopDrawn();
			cancelAnimationFrame(paintFrame.current);
			paintFrame.current = 0;
			for (const t of readSoonTimers.current) window.clearTimeout(t);
			paintMemo.clear();
		};
	}, [paintMemo]);
	/** After a transaction: the caret or the text moved, so the place to hold through a width change is taken again, once laid
	 *  out. A ref so the construct-once dispatch reaches it (and so the dispatch's own branching stays as it was). */
	const retakeAnchorRef = React.useRef((tr: Transaction) => {
		if (tr.docChanged || tr.selectionSet) anchorRef.current?.retake();
	});
	// THE SLIDE YOU ARE ON STAYS PUT WHEN THE PANE CHANGES WIDTH (lib/width-anchor.ts): a divider drag, a window resize, a
	// docked panel, a rotation. A narrower pane re-wraps every slide above it, and the pane kept its scrollTop, so the slide
	// slid away (8 → 2316px on a 60-slide deck, 2026-12-18 audit). The slide held is the one the Studio is on (the hub's,
	// which the preview and the rail show), or, when it is off screen, what is at the pane's top. Its own effect, after the
	// one that builds the view, so it follows each view that effect makes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the view effect above rebuilds on these; this follows it.
	React.useEffect(() => {
		const view = viewRef.current;
		const host = hostRef.current;
		if (!view || view.isDestroyed || !host || typeof ResizeObserver === 'undefined') return;
		return afterFirstLayout(host, visible, () => {
			const anchor = holdAcrossWidth(host, () => view.dom, () => {
				const doc = view.state.doc;
				const { $from } = view.state.selection;
				const hub = focusSlideRef.current?.() ?? -1;
				const at = hub >= 0 ? hub : $from.depth >= 1 ? $from.index(0) : -1;
				let focused: Element | null = null;
				if (at >= 0 && at < doc.childCount) {
					let pos = 0;
					for (let i = 0; i < at; i++) pos += doc.child(i).nodeSize;
					focused = view.nodeDOM(pos) as Element | null;
				}
				const caret = $from.depth >= 2 ? (view.nodeDOM($from.before(2)) as Element | null) : null;
				return pickAnchor(host, view.dom.children, focused, caret);
			});
			anchorRef.current = anchor;
			return () => {
				anchor.stop();
				if (anchorRef.current === anchor) anchorRef.current = null;
			};
		});
	}, [resetKey, resyncFrom]);

	// AN OUTSIDE CHANGE LANDS AT ONCE, IN PLACE, WITH THE CARET KEPT (#4264): another tab's edit, a co-editor's in a live
	// session, or an actor's in this tab (the Inspector stamping `_class`, an AI apply). Only the slides it changed are
	// replaced, and the author's caret and selection map through it (`applyInPlace`), so typing goes on where it was. It used
	// to be PARKED while the editor had focus and flushed on blur (D2): a hidden tab keeps its focus, so another tab's edit
	// waited for a blur that never came (#4257, #4265). Two things still hold a change back, each until it ends: an IME
	// composition (applying under it loses the composed text), and a note field being written (its panel would be rebuilt).
	// A LAYOUT effect, not a passive one: it runs inside the commit that brings the new `source`, so no input event can
	// reach the editor between the two. A passive effect runs later, and under load an IME's composition events landed
	// in that gap: the editor emitted its text with no hold in place, which deleted a co-editor's change the session had
	// already shown, or this effect then rebuilt the editor over a composition that had just ended and lost the composed
	// text (filo-live.spec.ts, the IME test: 15 of 32 runs at 4 workers with 4 CPU burners).
	React.useLayoutEffect(() => {
		const view = viewRef.current;
		if (!view) return;
		// A deck switch: this view is the OLD deck's, torn down by the passive effect above, and the new deck's view is built
		// from `source`. Syncing the new deck into the old view first was wasted work before paint, and in a live session it
		// reset the old view's note panel before the teardown could write a note still being typed (the checker's finding).
		if (viewKeyRef.current !== resetKeyNowRef.current) return;
		// `lastEmittedRef` is the exact string this editor last emitted, so this skips our
		// OWN echo without the old `docToDeck(doc) === source` guard — which compared through
		// the LOSSY serializer and so never matched a rich deck (dead code, per the trio).
		if (source === lastEmittedRef.current) return;
		// AN IME COMPOSITION holds it until the composition ends (the trio's inversion; filo-live.spec.ts). The author's edits
		// in the meantime are MERGED onto it (the emit branch, `applyOnto`), never superseding it: a superseded change was lost,
		// as the whole deck went back without the other writer's words.
		// Hold `source` back: `base` is the text the editor's document says now, read without moving the emit baseline.
		const hold = () => {
			const b = baselineRef.current;
			if (!holdRef.current) holdRef.current = { base: b ? emitDeck(view.state.doc, { nodes: [...b.nodes], raws: [...b.raws] }) : lastEmittedRef.current };
			pendingResyncRef.current = source;
		};
		if (view.composing) {
			hold();
			// ProseMirror's own `compositionend` handler runs first and flushes the composed text in a microtask, so by this
			// timeout the composed text has been emitted (and merged) and the view is no longer composing.
			view.dom.addEventListener('compositionend', () => setTimeout(() => settleHoldRef.current(), 0), { once: true });
			return;
		}
		// A NOTE BEING WRITTEN: its field and its Remove button are inside the editor, and the panel lands the change when the
		// caret leaves it (`cs-note-left`, 2026-10-21-compose-point-and-click.md). The note's write is merged onto the held change,
		// as the IME hold does. Only a person at THIS tab can be writing one: a hidden tab, or a window in the background, keeps
		// its `activeElement` (#4265).
		if (personAtTab() && inNotePanel(view)) return hold();
		applyInPlaceRef.current(view, source, 'keep');
	}, [source]);

	// The person left this tab (hidden, or the window lost focus): a change held back while they wrote a note applies now, so
	// the tab is current when they come back. An IME composition still holds it: it settles on its own (`settleHoldRef`).
	React.useEffect(() => {
		const left = () => {
			if (personAtTab()) return;
			const v = viewRef.current;
			const pending = pendingResyncRef.current;
			if (!v || pending == null || v.composing) return;
			applyInPlaceRef.current(v, pending, 'keep');
		};
		document.addEventListener('visibilitychange', left);
		window.addEventListener('blur', left);
		return () => {
			document.removeEventListener('visibilitychange', left);
			window.removeEventListener('blur', left);
		};
	}, []);

	// Toggle an inline mark from the floating bar, keeping the selection (the buttons
	// preventDefault on mousedown so focus never leaves the editor).
	const onMark = React.useCallback((mark: 'strong' | 'em' | 'code') => {
		const view = viewRef.current;
		if (!view) return;
		toggleMark(deckSchema.marks[mark])(view.state, view.dispatch);
		view.focus();
		setSelBar(computeSelBar(view));
	}, []);

	if (failed) {
		return (
			<textarea
				className={cn('h-full w-full resize-none border-none bg-[var(--bg)] p-4 font-mono text-[13px] text-[var(--text-body)] outline-none', className)}
				value={source}
				onChange={(e) => onChange(e.target.value, undefined, source)}
				spellCheck={false}
				aria-label="Deck source"
			/>
		);
	}
	return (
		<div className={cn('cs-surface', !visible && 'cs-paused', className)} data-empty={blank && emptyStart ? '' : undefined} style={{ '--cs-trim': trimGradient(source) } as React.CSSProperties}>
			<ComposeStyles />
			{/* No persistent formatting gutter/rail — the registers live on each slide's divider bar
			    (context-sensitive). Just the writing surface. */}
			<div className="cs-frame">
				{/* Compose's undo is the Studio's (Filo): the root keymap owns ⌘Z here as in the Markdown editor. */}
				<div ref={hostRef} className="cs-host" data-filo-owned="" />
				{/* Jump to the deck's top or bottom: appears while a long deck scrolls (components/ui/quick-scroll.tsx). */}
				<QuickScroll root={hostRef} label="deck" endAt={composeEnd} />
				{flashChip && (
					<button
						type="button"
						className="cs-flash-chip"
						data-quick-scroll-avoid=""
						data-dir={flashChip.dir}
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => {
							const v = viewRef.current;
							const el = v && !v.isDestroyed ? v.nodeDOM(flashChip.pos) : null;
							if (el instanceof Element) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
							setFlashChip(null);
						}}
					>
						{flashChip.n === 1 ? '1 change' : `${flashChip.n} changes`} {flashChip.dir}
					</button>
				)}
			</div>
			{selBar &&
				createPortal(
					<div
						className="cs-selbar"
						role="toolbar"
						aria-label="Text formatting"
						style={{ left: `${selBar.left}px`, top: `${selBar.top}px`, transform: selBar.below ? 'translate(-50%, 8px)' : 'translate(-50%, calc(-100% - 8px))' }}
						onMouseDown={(e) => e.preventDefault()}
					>
						<button type="button" aria-label="Bold" aria-pressed={selBar.strong} className={cn('cs-sb-btn', selBar.strong && 'cs-sb-on')} onClick={() => onMark('strong')} style={{ fontWeight: 700 }}>
							B
						</button>
						<button type="button" aria-label="Italic" aria-pressed={selBar.em} className={cn('cs-sb-btn', selBar.em && 'cs-sb-on')} onClick={() => onMark('em')} style={{ fontStyle: 'italic' }}>
							I
						</button>
						<button type="button" aria-label="Code" aria-pressed={selBar.code} className={cn('cs-sb-btn cs-sb-mono', selBar.code && 'cs-sb-on')} onClick={() => onMark('code')}>
							{'</>'}
						</button>
						<button type="button" aria-label={selBar.link ? 'Edit link' : 'Link'} aria-pressed={selBar.link} className={cn('cs-sb-btn', selBar.link && 'cs-sb-on')} onClick={startLinkHere}>
							<Link2 aria-hidden className="size-3.5" />
						</button>
					</div>,
					document.body,
				)}
			{insertHost && viewRef.current && createPortal(<InsertControls view={viewRef.current} onInsertLink={startLinkHere} getKernels={getKernelsStable} getSource={getSourceStable} getFences={getFencesStable} onInsertImage={openPicker} onInsertMotion={onOpenLibrary ? () => onOpenLibraryRef.current?.('motion') : undefined} />, insertHost.insert)}
			{insertHost && viewRef.current && createPortal(<FormatMoreMenu view={viewRef.current} slot={insertHost.more} />, insertHost.more)}
			{island?.kind === 'table' && createPortal(<TableControls view={viewRef.current as EditorView} stateful={island.stateful} />, island.slot)}
			{island?.kind === 'code' && createPortal(<CodeControls view={viewRef.current as EditorView} source={source} />, island.slot)}
			{/* The chip's picker — anchored, not wrapped, because the chip lives in a NodeView
			    React does not own. Rendered only while a chip is open, so a deck of forty
			    fences carries one popover rather than forty. */}
			{/* The inline object editor — one for the whole deck, opened by a tap on a drawn pill or by the
			    "+ Pill" door. Keyed on the open id so a tap on another object remounts it on that one. */}
			{objEdit && viewRef.current && kernelsRef.current && (
				<React.Suspense fallback={null}>
					<InlineObjectEditorHost key={objEdit.id} view={viewRef.current} kernels={kernelsRef.current} open={objEdit} onClose={closeObjEdit} beginSession={beginPanel} onOpenLibrary={onOpenLibrary ? () => onOpenLibraryRef.current?.() : undefined} />
				</React.Suspense>
			)}
			{linkEdit && viewRef.current && (
				<React.Suspense fallback={null}>
					<LinkPanel key={linkEdit.id} view={viewRef.current} edit={linkEdit} onClose={closeLink} beginSession={beginPanel} />
				</React.Suspense>
			)}
			{markerEdit && viewRef.current && <MarkerPicker key={markerEdit.id} view={viewRef.current} edit={markerEdit} onClose={closeMarker} />}
			{pickerOpen && viewRef.current && (
				<React.Suspense fallback={null}>
					<PhotoPicker
						open
						onOpenChange={(o) => !o && setPickerOpen(false)}
						onOpenLibrary={onOpenLibrary ? () => onOpenLibraryRef.current?.() : undefined}
						onPick={(p) => {
							const v = viewRef.current;
							setPickerOpen(false);
							if (!v) return;
							const blocked = insertImageBlocker(v.state);
							if (blocked) return notify(blocked);
							insertImage(`asset:${p.name}`, descriptionAsAlt(p.caption ?? altFromAssetName(p.name)))(v.state, v.dispatch);
						}}
					/>
				</React.Suspense>
			)}
			{chipAnchor && viewRef.current && <FencePicker view={viewRef.current} source={source} anchor={chipAnchor} open onOpenChange={(o) => { if (!o) { openChipRef.current = null; setChipAnchor(null); } }} align="start" />}
		</div>
	);
});

// The Quiet Page — serif writing surface + the quiet grammar gutter, on the studio
// tokens so it themes light + dark with the shell.
function ComposeStyles() {
	return (
		<style>{`
			.cs-surface{height:100%;overflow:hidden;background:var(--bg,#fff)}
			.cs-frame{display:flex;height:100%;position:relative}
			/* AN EMPTY DECK (2026-11-17-compose-empty-deck.md): no slide chrome, one line to write on, the start grid under it. */
			/* HIDDEN, NOT REMOVED: the bar keeps its height, so the first keystroke (which brings it back) does not push the
			   line down under the author's caret. Measured before this: 94px on a phone, 54px on a desktop. visibility also
			   takes its buttons out of the tab order and the accessibility tree, as display:none did. */
			/* …and every descendant, at a higher specificity: the active slide's pill sets visibility:visible, which beats a hidden
			   ancestor (the trap noted at the active pill's rule below). */
			.cs-surface[data-empty] .cs-slide-bar,.cs-surface[data-empty] .cs-slide .cs-slide-bar *{visibility:hidden}
			.cs-surface[data-empty] .cs-active-line{background:none}
			/* Every paragraph of a blank deck is empty, so the first one carries the placeholder. Not \`:has(> br:only-child)\`: an
			   Undo's change mark puts a widget beside the break and the placeholder vanished. */
			.cs-surface[data-empty] .cs-slide-content > p:first-child::before{content:"Start typing…";float:left;height:0;pointer-events:none;color:var(--text-muted,#6b7f9a);font-style:italic}
			@media (pointer:coarse){.cs-surface[data-empty] .cs-slide-content > p:first-child::before{content:"Tap here to start writing"}}
			/* No change marks on a blank deck: an Undo back to empty has no text to point at, and the deletion gap gave the
			   empty line a second row for the length of the flash, pushing the grid 27px down and back (measured, desktop). */
			.cs-surface[data-empty] .cs-flash-gap{display:none}
			/* The notes row (+ SAY, + HANDOUT, …) waits for the first word: on the empty first view it read as part of the start (owner, iPhone, 2026-12-08). */
			.cs-surface[data-empty] .cs-notes-add{display:none}
			.cs-surface[data-empty] .cs-flash-block{animation:none;background:none;box-shadow:none}
			${CHANGE_FLASH_CSS}
			/* the serif page — no persistent gutter; formatting lives on each slide's divider bar. */
			.cs-host{flex:1;min-width:0;overflow-y:auto;container-type:inline-size;position:relative}
			/* The bottom give — the Compose twin of the markdown editor's scrollPastEnd
			   (#1290). 72px was barely four lines, so the last slide sat jammed against the
			   pane edge exactly where authors do most of their work. A viewport-proportional
			   clamp reads the same on a laptop and a phone. min-height:100% + border-box
			   means this padding only COSTS scroll on a doc that already overflows: a short
			   deck still ends flush, with no phantom empty scroll. --cs-end-room (set in ComposeView, 0 for a deck
			   that fits) raises it to the pane's height less the last slide's, so the last slide's top can reach
			   the pane's top, as scrollPastEnd lets Source's last line: "Jump to bottom" lands there (2026-12-18). */
			.cs-host .ProseMirror{outline:none;min-height:100%;padding:6px 0 calc(max(clamp(72px,38vh,520px),var(--cs-end-room,0px)) + var(--cs-kb-inset,0px));font-family:var(--font-serif,Georgia,"Times New Roman",serif);font-size:16.5px;line-height:1.62;color:var(--text-body,#2b3a4f)}
			.cs-host .cs-slide{padding:0 clamp(24px,6cqw,64px) 22px;position:relative}
			/* Keep each slide's right-hand controls (the delete button) out of the jump rail's column. On a
			   mouse the rail (components/ui/quick-scroll.tsx) sits 8px inside the scrollbar and is 28px wide, so
			   everything keeps 44px clear of the scrollbar: 8 + 28 + 8. The slide pads its text that far; its
			   bar bleeds into that padding (the negative margin below), so the bar pads its own controls back
			   by the same 44px. Measured before, at 1440 / 1100 / 820px windows: the delete button overlapped
			   the rail column by 5, 2 and 0px. Wide panes already pad 64px, so nothing moves there. A touch
			   screen gets the corner stack, which needs no column, and a window under 641px pins the bar inside
			   the slide (the MOBILE block), where the slide's own padding is enough. */
			@media (pointer:fine){.cs-host .cs-slide{padding-right:max(clamp(24px,6cqw,64px),44px)}}
			@media (pointer:fine) and (min-width:641px){.cs-host .cs-slide-bar{margin-right:calc(-1 * max(clamp(24px,6cqw,64px),44px));padding-inline:max(clamp(16px,4cqw,44px),44px)}}
			/* THE DIVIDER = the slide's control bar, as a COLUMN: a full-width hairline carrying circular
			   STRUCTURAL caps (collapse left, delete right) on EVERY slide, and — only on the ACTIVE slide —
			   a centered CONTENT pill (context Format · insert · settings) below it. SHAPE (circle vs rounded
			   pill), not color, marks the two registers apart, so the split reads for colorblind users. The
			   line previews the deck's trim-spectrum. */
			.cs-slide-bar{position:relative;display:grid;align-items:center;justify-items:center;margin:12px calc(-1 * clamp(24px,6cqw,64px));padding:0 clamp(16px,4cqw,44px);user-select:none}
			/* the line + caps — structural register, on every slide */
			.cs-sb-line{grid-area:1/1;justify-self:stretch;position:relative;display:flex;align-items:center;justify-content:space-between;height:22px}
			.cs-sb-line::before{content:"";position:absolute;left:0;right:0;top:50%;height:2px;transform:translateY(-50%);border-radius:2px;background:var(--cs-trim,var(--border,#e4eaf2))}
			.cs-sc-cap{position:relative;z-index:1;flex:none;width:22px;height:22px;padding:0;border:1px solid var(--border,#e4eaf2);border-radius:999px;background:var(--bg,#fff);color:var(--text-muted,#6b7f9a);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:color .12s,border-color .12s,background .12s}
			.cs-sc-cap svg{display:block;width:13px;height:13px}
			.cs-sc-cap:hover{color:var(--text-heading,#0a1628);border-color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
			/* The danger caps tint OVER the surface, never toward transparency: a cap sits ON the
			   hairline, so a translucent hover background lets the 2px rule read straight through the
			   button (#1289). Mixing the same proportion of --fail into --bg keeps the identical wash
			   while staying opaque — the collapse cap's behavior, which was always correct. */
			.cs-sc-delete:hover{color:var(--fail,#b3261e);border-color:var(--fail,#b3261e);background:color-mix(in oklab,var(--fail,#b3261e) 10%,var(--bg,#fff))}
			.cs-sc-confirm{color:var(--fail,#b3261e);border-color:color-mix(in oklab,var(--fail,#b3261e),transparent 55%)}
			.cs-sc-confirm:hover{color:var(--fail,#b3261e);border-color:var(--fail,#b3261e);background:color-mix(in oklab,var(--fail,#b3261e) 12%,var(--bg,#fff))}
			/* delete → in-place confirm: "Delete?" + check/x, on a bg chip masking the line behind it */
			.cs-sb-danger{position:relative;z-index:1;display:flex;align-items:center;gap:4px}
			/* The question and its two buttons sit over the pill while they ask: on a phone the pill reaches the delete cap, and it
			   used to take the Confirm tap (the pill is later in the bar, at the same level). */
			.cs-sb-danger.cs-confirming{z-index:2;background:var(--bg,#fff);border-radius:999px;padding-left:9px}
			.cs-sc-ask{font-family:var(--font-mono,ui-monospace,monospace);font-size:9.5px;letter-spacing:.04em;text-transform:uppercase;color:var(--fail,#b3261e);align-self:center;max-width:min(48ch,60vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
			/* content pill — content register, ONLY on the active slide; a soft accent bloom (only the active
			   slide's pill is ever shown, so it never becomes a column of glows) */
			/* The pill RESERVES its space on every slide (visibility, not display) so focusing a slide
				   never reflows content down — it fades in place. Hidden = non-interactive + out of tab order. */
			.cs-sb-pill{grid-area:1/1;justify-self:center;z-index:1;box-sizing:border-box;display:inline-flex;visibility:hidden;opacity:0;align-items:center;gap:3px;padding:3px 5px;background:var(--bg-alt,#f2f5fa);border:1px solid var(--border,#e4eaf2);border-radius:12px;box-shadow:0 5px 15px -8px color-mix(in oklab,var(--accent,#006fa8),transparent 66%),0 1px 3px -1px color-mix(in oklab,var(--text-heading,#0a1628),transparent 84%);transition:opacity .12s ease}
			.cs-slide-active > .cs-slide-bar > .cs-sb-pill{visibility:visible;opacity:1}
			/* PAUSED (mobile: Compose isn't the active pane) — an ancestor 'invisible' class hides this
			   whole surface, but visibility is only INHERITED, and the rule above explicitly reasserts
			   visibility:visible on the active slide's pill, which wins over the ancestor regardless of
			   its computed value. That let the pill bleed through on top of the Preview pane after a
			   Compose to Preview pane swap (reported against the shipped mobile toolbar). Higher
			   specificity than the rule above (5 classes vs. 3) beats it deterministically. */
			.cs-surface.cs-paused .cs-slide-active > .cs-slide-bar > .cs-sb-pill{visibility:hidden;opacity:0}
			.cs-sb-format{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:2px}
			/* The table or code island draws over the hidden styles, so the group is the six buttons' width whichever shows (every
			   island fits in it: 70 to 85 px against about 175). */
			.cs-fmt-chips{display:inline-flex;align-items:center;gap:2px}
			.cs-sb-format > .cs-tblc-slot{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
			.cs-sb-format[data-island] > .cs-fmt-chips{visibility:hidden}
			.cs-fmt-more-slot{display:none}
			.cs-sb-actions{display:inline-flex;align-items:center;gap:2px}
			/* The static group: the layout button and the doors, kept together whatever the width. */
			.cs-sb-static{display:inline-flex;align-items:center;gap:2px;min-width:0}

			.cs-sb-format:empty{display:none}
			/* THE DIVIDER between the pill's two groups (static | dynamic): the dynamic group's leading edge, so an empty group (an
			   inactive slide's) hides it too. 4px of clear space each side of the 1px line, so the groups read as two (owner, 2026-11-15: it
			   hugged its neighbors at the pill's 3px gap): a transparent border with the background clipped to the line, space
			   without margin. A pseudo-element rather than a sibling :has(+ …) rule, which jsdom cannot parse (it broke every
			   Studio unit test that renders Compose). */
			.cs-sb-pill > .cs-sb-format::before{content:"";flex:none;align-self:center;width:1px;height:14px;border-radius:1px;box-sizing:content-box;border-inline:4px solid transparent;background:var(--border,#e4eaf2);background-clip:content-box}
			/* content-register buttons — ghost glyph; the ACTIVE one is a SOLID accent chip (in-effect highlight) */
			.cs-fmt-btn{min-width:22px;height:22px;padding:0 7px;border:none;border-radius:7px;background:transparent;font-family:var(--font-mono,ui-monospace,monospace);font-size:10.5px;font-weight:600;letter-spacing:.02em;line-height:1;color:var(--text-muted,#6b7f9a);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:color .12s,background .12s,box-shadow .12s}
			.cs-fmt-btn:not(.cs-fmt-mono){font-family:var(--font-serif,Georgia,serif);font-size:13px;font-weight:500;letter-spacing:0}
			.cs-fmt-btn:hover:not(:disabled){color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
			.cs-fmt-btn:disabled{opacity:.32;cursor:default;background:transparent;color:var(--text-muted,#6b7f9a)}
			.cs-fmt-on,.cs-fmt-on:hover{color:var(--on-accent,#fff);background:var(--accent,#006fa8);font-weight:700;box-shadow:0 1px 3px -1px color-mix(in oklab,var(--accent,#006fa8),transparent 45%)}
			.cs-pill-btn{flex:none;width:22px;height:22px;padding:0;border:none;border-radius:7px;background:transparent;color:var(--text-muted,#6b7f9a);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:color .12s,background .12s}
			.cs-pill-btn svg{display:block;width:13px;height:13px}
			.cs-pill-btn:hover:not(:disabled){color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
			.cs-pill-btn:disabled{opacity:.35;cursor:default}
			/* Find bar matches (prosemirror-search's classes): every match tinted, the current one stronger and outlined, so it reads
			   without color alone. The Source editor's are the same (lib/find-replace.ts). */
			.cs-host .ProseMirror-search-match{background:color-mix(in oklab,var(--accent,#006fa8) 22%,transparent);border-radius:2px}
			.cs-host .ProseMirror-active-search-match{background:color-mix(in oklab,var(--accent,#006fa8) 45%,transparent);outline:1px solid var(--accent,#006fa8)}
			/* THE LAYOUT BUTTON — the slide's component by name, with a chevron: the "Normal text ▾" a word processor puts first in its
			   toolbar. The pill's first control on the active slide; a quiet copy (.cs-sb-ghost) sits on the line of every other slide,
			   in the space the hidden pill reserves, so focusing a slide moves nothing. Its hit area reaches 38px (44px on a phone)
			   without taking room from its neighbors. engineering/decisions/2026-11-15-compose-layout-button.md. */
			.cs-sb-layout{flex:none;position:relative;display:inline-flex;align-items:center;gap:3px;height:22px;max-width:min(22ch,100%);padding:0 4px 0 7px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--text-heading,#0a1628);font-family:var(--font-mono,ui-monospace,monospace);font-size:11px;font-weight:600;letter-spacing:.01em;cursor:pointer;transition:color .12s,background .12s,border-color .12s}
			.cs-sb-pill .cs-sb-layout{width:112px;max-width:none;justify-content:space-between}
			.cs-sb-layout::after{content:"";position:absolute;inset:-8px -2px}
			.cs-sb-layout .cs-lb-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
			.cs-sb-layout .cs-lb-chev{flex:none;display:flex;color:var(--text-muted,#6b7f9a)}
			.cs-sb-layout .cs-lb-chev svg{width:12px;height:12px}
			.cs-sb-layout:hover:not(:disabled){color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
			.cs-sb-layout[aria-expanded="true"]{color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
			.cs-sb-layout:disabled{opacity:.5;cursor:default}
			.cs-sb-layout:focus-visible{outline:2px solid var(--accent,#006fa8);outline-offset:1px}
			.cs-sb-ghost{grid-area:1/1;justify-self:center;z-index:1;background:var(--bg,#fff);color:var(--text-muted,#6b7f9a);font-weight:500;padding:0 6px 0 9px}
			.cs-sb-ghost:hover:not(:disabled){border-color:var(--border,#e4eaf2)}
			.cs-slide-active > .cs-slide-bar > .cs-sb-ghost{visibility:hidden}
			/* COLLAPSED — the slide's TITLE, with the ellipsis riding the same line.
			   Keeping merely the FIRST block showed the eyebrow instead (an eyebrow is
			   p:has(> code:only-child) placed BEFORE the heading — see lib/base/base.docs.md),
			   so a collapsed slide announced "Q4 · FINANCE" rather than what it is, and the
			   block-level ⋯ cost a second line (#1287). Now: the first heading wins, whatever
			   precedes it; a slide with no heading at all falls back to its first block so the
			   row is never blank; and ⋯ is an inline ::after on whichever of those is shown. */
			.cs-slide.cs-collapsed .cs-slide-content > *{display:none}
			.cs-slide.cs-collapsed .cs-slide-content > :is(h1,h2,h3,h4){display:block}
			.cs-slide.cs-collapsed .cs-slide-content > :is(h1,h2,h3,h4) ~ :is(h1,h2,h3,h4){display:none}
			.cs-slide.cs-collapsed .cs-slide-content:not(:has(> :is(h1,h2,h3,h4))) > :first-child{display:block}
			/* A note's panel stays visible on a folded slide: its pill can be the visible first block, and a panel that opens hidden is a dead click. */
			.cs-slide.cs-collapsed .cs-slide-content > .cs-comment-panel{display:block}
			.cs-slide.cs-collapsed .cs-slide-content > :is(h1,h2,h3,h4)::after,
			.cs-slide.cs-collapsed .cs-slide-content:not(:has(> :is(h1,h2,h3,h4))) > :first-child::after{content:" ⋯";color:var(--text-muted,#6b7f9a);font-weight:400}
			/* a locked slide carries a construct Compose can't round-trip (table, block HTML,
			   strikethrough…) — read-only here, edited in Source. Dim it and badge it. */
			.cs-host .cs-slide-locked{position:relative;opacity:.72}
			/* Clear the delete cap. The badge and the danger group both sit at the top-right of the
			   slide, and at the badge's original inset the trash button LANDED ON IT — the label
			   read "· EDIT IN MARKDO", so the one piece of chrome that explains why the slide
			   will not take a keystroke was cut off mid-word. The resting cap is 22px (28px at
			   the coarse-pointer size below); 42px clears it with a gap. */
			.cs-host .cs-slide-locked::after{content:"◔ edit in Source";position:absolute;top:8px;right:calc(clamp(12px,4cqw,40px) + 42px);transition:opacity .12s ease;font-family:var(--font-mono,ui-monospace,monospace);font-size:8.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted,#6b7f9a);background:var(--bg-alt,#f2f5fa);border:1px solid var(--border,#e4eaf2);padding:2px 7px;border-radius:4px;pointer-events:none}
			/* AND STAND DOWN WHILE THE DELETE IS ARMED. A fixed inset cannot clear the danger
			   group in both states: at rest it is one 22px cap, and arming it expands the group
			   to "Delete? ✓ ✗", which is 64px wider than any inset that still leaves the badge
			   on the slide — measured, and it re-clipped the label to "· EDIT I". Yielding is
			   the right answer rather than a wider inset: the confirm is transient (it
			   auto-cancels after 4s), it is the thing the author is looking at, and "edit in
			   Markdown" is not the advice that matters while a delete is pending. */
			.cs-host .cs-slide-locked:has(.cs-sb-danger.cs-confirming)::after{opacity:0}
			/* AUTHORING COMMENTS — a PILL ROW, not a stack. A run of adjacent comments reads as one
			   control: the pills sit on a single row, exactly one is open, and its words appear in a
			   shared panel below. Three stacked NOTE boxes with three Remove buttons is what this
			   replaces. Faint at rest, LIT when open — the register gutter's posture. */
			.cs-host .cs-comment,.cs-host .cs-notes-add-btn{display:inline-flex;align-items:center;gap:5px;max-width:100%;margin:0 4px .25em 0;padding:2px 9px 2px 7px;border:1px dashed var(--border,#e4eaf2);border-radius:999px;background:transparent;color:var(--text-muted,#6b7f9a);font-family:var(--font-mono,ui-monospace,monospace);font-size:9.5px;letter-spacing:.09em;text-transform:uppercase;line-height:1.5;vertical-align:middle;cursor:pointer;user-select:none;transition:color .12s,border-color .12s,background .12s}
			.cs-host .cs-comment svg,.cs-host .cs-notes-add-btn svg{flex:none;width:11px;height:11px;opacity:.8}
			.cs-host .cs-comment:hover,.cs-host .cs-notes-add-btn:hover{color:var(--text-heading,#0a1628);border-color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
			/* the open pill is the selected tab — solid, accent, and visually joined to its panel */
			.cs-host .cs-comment-open,.cs-host .cs-comment-open:hover{color:var(--on-accent,#fff);background:var(--accent,#006fa8);border-style:solid;border-color:var(--accent,#006fa8)}
			.cs-host .cs-comment-open svg{opacity:1}
			/* THE NOTES ROW's adders (notesRowPlugin): the plain comment chip's look (shared rules above), its dashed outline saying it is a door, not a note,
			   quieter still until the pointer or focus is on the slide. The row sits on the slide's last line, after its note chips. */
			/* Display contents, so each adder flows and wraps beside the note chips one by one, rather than the four wrapping as one block. */
			.cs-host .cs-notes-add{display:contents;user-select:none}
			.cs-host .cs-notes-add > .cs-notes-add-btn{opacity:.6}
			.cs-host .cs-notes-add-btn::after{content:attr(data-label)}
			.cs-host .cs-slide-active .cs-notes-add > .cs-notes-add-btn,.cs-host .cs-notes-add > .cs-notes-add-btn:hover,.cs-host .cs-notes-add > .cs-notes-add-btn:focus-visible{opacity:1}
			.cs-host .cs-collapsed .cs-notes-add{display:none}
			/* KIND, not decoration: a note reaches a reader (the presenter, the voice, a screen reader, the
			   handout) and a plain comment reaches nobody, so the four notes read differently at rest. */
			.cs-host .cs-comment-note:not(.cs-comment-open),.cs-host .cs-comment-say:not(.cs-comment-open),.cs-host .cs-comment-alt:not(.cs-comment-open),.cs-host .cs-comment-handout:not(.cs-comment-open){border-style:solid;color:color-mix(in oklab,var(--text-muted,#6b7f9a),var(--accent,#006fa8) 45%)}
			/* the shared panel — one per run, below the row, never one per pill */
			.cs-host .cs-comment-panel{margin:.1em 0 .7em;padding:9px 12px;max-width:62ch;border:1px solid var(--border,#e4eaf2);border-left:2px solid var(--accent,#006fa8);border-radius:0 8px 8px 0;background:var(--bg-alt,#f2f5fa)}
			.cs-host .cs-comment-body{color:var(--text-body,#2b3a4f);font-family:var(--font-mono,ui-monospace,monospace);font-size:11.5px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
			/* Removal is the panel's own control — reading a note must never arm a delete. */
			.cs-host .cs-comment-actions{display:flex;gap:6px;margin-top:8px}
			.cs-host .cs-comment-field{display:block;box-sizing:border-box;width:100%;resize:vertical;padding:6px 8px;border:1px solid var(--border,#e4eaf2);border-radius:5px;background:var(--bg,#fff);color:var(--text-body,#16243b);font:inherit;line-height:1.45}
			.cs-host .cs-comment-why{margin:6px 0 0;font-size:11.5px;color:var(--fail,#b3261e)}
			.cs-host .cs-comment-save,.cs-host .cs-comment-cancel{padding:2px 10px;border:1px solid var(--border,#e4eaf2);border-radius:5px;background:var(--bg,#fff);color:var(--text-body,#16243b);font:inherit;font-size:12px;font-weight:600;cursor:pointer;transition:color .12s,border-color .12s,background .12s}
			.cs-host .cs-comment-save{border-color:var(--accent,#006fa8);background:var(--accent,#006fa8);color:var(--on-accent,#fff)}
			.cs-host .cs-comment-save:hover{background:color-mix(in oklab,var(--accent,#006fa8) 86%,var(--text-heading,#0a1628))}
			.cs-host .cs-comment-cancel:hover{border-color:var(--accent,#006fa8);color:var(--accent,#006fa8)}
			.cs-host .cs-comment-save:focus-visible,.cs-host .cs-comment-cancel:focus-visible{outline:2px solid var(--accent,#006fa8);outline-offset:1px}
			/* The Delete button stands apart, at the far end, so the destructive control is never next to Save. */
			.cs-host .cs-comment-remove{margin-inline-start:auto;margin-top:0;padding:2px 10px;border:1px solid var(--border,#e4eaf2);border-radius:5px;background:var(--bg,#fff);color:var(--text-muted,#6b7f9a);font:inherit;font-size:12px;font-weight:600;cursor:pointer;transition:color .12s,border-color .12s,background .12s}
			.cs-host .cs-comment-remove:hover:not(:disabled){color:var(--fail,#b3261e);border-color:var(--fail,#b3261e);background:color-mix(in oklab,var(--fail,#b3261e) 10%,var(--bg,#fff))}
			/* A locked slide takes no edits, so the control says why instead of doing nothing. */
			.cs-host .cs-comment-remove:disabled{cursor:default;opacity:.7}
			.cs-host h1{font-family:inherit;font-size:1.95rem;font-weight:700;line-height:1.12;margin:.1em 0 .35em;color:var(--text-heading,#14243a);letter-spacing:-.01em}
			.cs-host h2{font-family:inherit;font-size:1.45rem;font-weight:700;line-height:1.18;margin:.5em 0 .32em;color:var(--text-heading,#14243a);letter-spacing:-.005em}
			.cs-host h3{font-family:inherit;font-size:1.15rem;font-weight:600;margin:.5em 0 .25em;color:var(--text-heading,#14243a)}
			.cs-host p{margin:0 0 .6em}
			/* Pane slides (panePlugin): a bar opens each pane, and its title reads as a labeled field. */
			.cs-host .cs-pane-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:1.1em 0 .45em;padding:7px 0 0;border-top:1px solid var(--border,#e4eaf2);user-select:none}
			.cs-host .cs-pane-where{display:inline-flex;align-items:baseline;gap:7px;font-family:var(--font-mono,ui-monospace,monospace);font-size:10px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--text-muted,#6b7f9a)}
			.cs-host .cs-pane-share{font-weight:400;letter-spacing:.04em}
			.cs-host .cs-pane-change{display:inline-flex;align-items:center;gap:8px;max-width:100%;min-height:26px;padding:2px 10px 2px 9px;border:1px solid var(--border,#e4eaf2);border-radius:6px;background:var(--bg,#fff);color:var(--text-heading,#14243a);cursor:pointer;transition:border-color .12s,background .12s}
			.cs-host .cs-pane-change:hover:not(:disabled){border-color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
			.cs-host .cs-pane-change:focus-visible{outline:2px solid var(--accent,#006fa8);outline-offset:1px}
			.cs-host .cs-pane-change:disabled{cursor:default;opacity:.7}
			.cs-host .cs-pane-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--font-mono,ui-monospace,monospace);font-size:12px}
			.cs-host .cs-pane-verb{font-size:11px;font-weight:600;color:var(--accent,#006fa8)}
			.cs-host .cs-pane-change:disabled .cs-pane-verb{display:none}
			.cs-host .cs-pane-add-title{min-height:26px;padding:2px 9px;border:1px dashed var(--border,#e4eaf2);border-radius:6px;background:transparent;color:var(--text-muted,#6b7f9a);font-family:var(--font-mono,ui-monospace,monospace);font-size:10px;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;transition:color .12s,border-color .12s}
			.cs-host .cs-pane-add-title:hover{color:var(--accent,#006fa8);border-color:var(--accent,#006fa8)}
			/* The marker's own pill: the bar above already names the component in words. */
			.cs-host .cs-pane-marker{display:none}
			.cs-host h3.cs-pane-title{position:relative;margin:.1em 0 .5em;padding:17px 10px 6px;border:1px solid var(--border,#e4eaf2);border-radius:6px;background:var(--bg-alt,#f2f5fa);font-size:1rem}
			.cs-host .cs-slide-heading{position:relative;padding:19px 10px 8px;border:1px solid var(--border,#e4eaf2);border-radius:6px;background:var(--bg-alt,#f2f5fa)}
			.cs-host .cs-slide-heading::before,.cs-host h3.cs-pane-title::before{content:attr(data-pane-label);position:absolute;top:4px;left:10px;font-family:var(--font-mono,ui-monospace,monospace);font-size:9px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--text-muted,#6b7f9a);pointer-events:none}
			/* A slide's title that is not shown: the pane heading's frame (above), dashed because the room never sees it, with room
			   above it so it does not sit against the slide's pill menu. */
			.cs-host .cs-slide-title{position:relative;display:flex;align-items:center;gap:8px;margin:14px 0 .6em;padding:17px 10px 6px;border:1px dashed var(--text-muted,#6b7f9a);border-radius:6px;background:var(--bg-alt,#f2f5fa);font-family:var(--font-sans,system-ui,sans-serif)}
			.cs-host .cs-slide-title-label{position:absolute;top:4px;left:10px;font-family:var(--font-mono,ui-monospace,monospace);font-size:9px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--text-muted,#6b7f9a);pointer-events:none}
			.cs-host .cs-slide-title-input{flex:1;min-width:0;padding:0;border:0;outline:0;background:transparent;color:var(--text-heading,inherit);font:inherit;font-size:1rem;font-weight:600;line-height:1.35}
			.cs-host .cs-slide-title-input::placeholder{color:var(--text-muted,#6b7f9a);font-weight:500}
			.cs-host .cs-slide-title:focus-within{border-color:var(--accent,#2563eb)}
			.cs-host .cs-slide-title[data-guess] .cs-slide-title-input{color:var(--text-muted,#6b7f9a)}
			.cs-host .cs-slide-title-tag{display:none;flex:none;padding:1px 8px;border-radius:999px;background:var(--accent-soft,#e8efff);color:var(--accent,#2563eb);font-size:10px;font-weight:600}
			.cs-host .cs-slide-title[data-guess] .cs-slide-title-tag{display:inline-block}
			/* eyebrow / subtitle: an inline-code-only paragraph reads as a mono label */
			/* The kicker: a line that is one code span. The caret drawn outside the box (lib/compose/code-edge.ts) and ProseMirror's
			   separator and trailing break after it are not content, so they do not end the match (:only-child would). */
			.cs-host p > code:first-child:not(:has(~ :not(.cs-code-out-caret,.ProseMirror-separator,.ProseMirror-trailingBreak))){font-family:var(--font-mono,ui-monospace,monospace);font-size:.72em;letter-spacing:.12em;text-transform:uppercase;color:color-mix(in oklab,var(--text-muted,#6b7f9a),var(--text-heading) 35%);background:var(--bg-alt,#f2f5fa);border:1px solid var(--border,#e4eaf2);padding:2px 7px;border-radius:4px}
			/* key-insight panel: a blockquote */
			.cs-host blockquote{border-left:2.5px solid var(--accent,#1e5f96);background:var(--accent-soft,rgba(30,95,150,.08));padding:11px 17px;border-radius:0 8px 8px 0;margin:.6em 0;color:var(--text-heading,#14243a)}
			.cs-host blockquote > *:last-child{margin-bottom:0}
			/* hung bullets + numbers, marker in the margin, text flows normally */
			.cs-host ul,.cs-host ol{list-style:none;padding-left:1.5em;margin:0 0 .6em}
			.cs-host li{position:relative;margin:.18em 0}
			.cs-host li > p{margin:0}
			.cs-host ul > li::before{content:"—";position:absolute;left:-1.4em;color:var(--accent,#1e5f96)}
			.cs-host ol{counter-reset:cs-ol}
			.cs-host ol > li{counter-increment:cs-ol}
			.cs-host ol > li::before{content:counter(cs-ol) ".";position:absolute;left:-1.6em;color:var(--text-muted,#6b7280);font-variant-numeric:tabular-nums}
			.cs-host li ul,.cs-host li ol{margin:.15em 0 .1em}
			.cs-host code{font-family:var(--font-mono,ui-monospace,monospace);background:var(--bg-alt,#f2f5fa);border:1px solid var(--border,#e4eaf2);padding:.03em .32em;border-radius:4px;font-size:.85em}
			/* FENCED CODE — a mono PANEL, and the reset above it is the whole bug report.
			   Compose had no pre rule at all, so the INLINE-code chip (the rule above:
			   background, 1px border, padding, radius) applied to the <code> inside a
			   <pre>. An inline box that spans several lines FRAGMENTS, one box per line —
			   which is precisely what a diagram fence looked like on the reported phone:
			   graph LR in its own bordered chip, then each arrow line in another. The
			   :where reset costs no specificity and cannot be what a later rule fights. */
			.cs-host pre.cs-code :where(code){background:none;border:none;padding:0;border-radius:0;font-size:inherit;color:inherit;white-space:pre}
			.cs-host pre.cs-code{position:relative;margin:.6em 0;padding:26px 14px 12px;background:var(--bg-alt,#f2f5fa);border:1px solid var(--border,#e4eaf2);border-left:2px solid color-mix(in oklab,var(--accent,#006fa8) 55%,var(--border,#e4eaf2));border-radius:0 8px 8px 0;font-family:var(--font-mono,ui-monospace,monospace);font-size:12.5px;line-height:1.58;color:var(--text-body,#2b3a4f);tab-size:2}
			/* A long line SCROLLS rather than wrapping: a wrapped code line reads as two
			   statements, and the rendered slide does not wrap it either (the component's
			   own 14-line wall is about height, not width).
			   THE SCROLLER IS THE INNER CODE, NOT THE PANEL, and that placement is the
			   whole reason this rule is two rules. An absolutely-positioned child scrolls
			   WITH its scroll container, so with overflow on the pre the language chip slid
			   out of view the moment a line was wider than the panel — the one piece of
			   chrome that says what the fence is, gone on exactly the fences most likely to
			   need it. Scrolling the code leaves the chip anchored to the panel. */
			.cs-host pre.cs-code :where(code){display:block;min-width:0;overflow-x:auto}
			/* THE CHIP — the fence's language, legible without the caret, and the picker's
			   trigger. Top-right, the same corner and the same quiet mono voice as the
			   locked-slide badge, so the two read as one family of block-level labels. */
			/* AN INLINE OBJECT (a pill, later a spark or an avatar), drawn as the slide draws it
			   (lib/compose/pill-sheet.ts). One atom: a tap selects it and opens its editor. Until the
			   pill sheet is ready it shows its source in the code face, still one tappable thing. */
			.cs-npill{display:inline-block;vertical-align:baseline;user-select:none;-webkit-user-select:none}
			/* A video is a block on the slide: its figure sits on its own line, on a stage zoomed to the column (mediaStage). */
			.cs-npill.cs-npill-media,.cs-npill-media .cs-npill-btn{display:block}
			.cs-npill-media .cs-npill-btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
			.cs-npill-btn{all:unset;display:inline-block;cursor:pointer;vertical-align:baseline;border-radius:6px;-webkit-tap-highlight-color:transparent}
			.cs-npill-btn:focus-visible{outline:2px solid var(--accent,#1e5f96);outline-offset:2px}
			.cs-npill-text code{padding:0 .3em;border:1px solid var(--border,#e4eaf2);border-radius:5px;background:var(--bg-alt,#f2f5fa);font-size:.9em}
			.ProseMirror-selectednode .fey-pill,.ProseMirror-selectednode .fey-avatar,.ProseMirror-selectednode .fey-icon,.ProseMirror-selectednode .cs-npill-text code{outline:2px solid var(--accent,#1e5f96);outline-offset:1px}
			/* An image drawn as a picture: one button, the picture at most as wide as the line and as tall as a slide's body copy
			   reads comfortably, so a photo never pushes the text it sits among out of view. A background shows its side. */
			.cs-img{display:inline-block;max-width:100%;vertical-align:top;user-select:none;-webkit-user-select:none}
			.cs-img-btn{all:unset;position:relative;display:inline-block;max-width:100%;cursor:pointer;border-radius:8px;-webkit-tap-highlight-color:transparent}
			.cs-img-btn:focus-visible{outline:2px solid var(--accent,#1e5f96);outline-offset:2px}
			.cs-img-btn>*{pointer-events:none}/* a press targets the button itself: paint() replaces its children when the photo arrives, and a press that began on a removed child never becomes a click */
			.cs-img-btn img{display:block;max-width:100%;max-height:220px;border-radius:8px;border:1px solid var(--border,#e4eaf2);background:var(--bg-alt,#f2f5fa)}
			.cs-img-stand{display:flex;align-items:center;justify-content:center;min-width:160px;min-height:96px;max-width:100%;padding:12px 14px;border:1px dashed var(--border,#e4eaf2);border-radius:8px;background:var(--bg-alt,#f2f5fa);color:var(--text-muted,#5b6b7f);font-size:.8em;text-align:center;line-height:1.35}
			.cs-img-missing{border-color:var(--warn,#b45309);color:var(--warn,#b45309)}
			.cs-img-stand-label{overflow-wrap:anywhere}
			.cs-img-badge{position:absolute;left:8px;bottom:8px;max-width:calc(100% - 16px);padding:2px 8px;border-radius:999px;background:var(--bg,#fff);border:1px solid var(--border,#e4eaf2);color:var(--text-body,#1f2937);font:600 10px/1.6 var(--font-mono,ui-monospace,monospace);letter-spacing:.04em;text-transform:uppercase}
			.ProseMirror-selectednode .cs-img-btn{outline:2px solid var(--accent,#1e5f96);outline-offset:2px}
			.cs-math{display:inline-block;max-width:100%;vertical-align:baseline;user-select:none;-webkit-user-select:none}
			.cs-math-btn{all:unset;display:inline-block;max-width:100%;cursor:pointer;border-radius:5px;padding:0 .2em;-webkit-tap-highlight-color:transparent}
			.cs-math-btn:hover{background:color-mix(in oklab,var(--accent,#1e5f96),transparent 90%)}
			.cs-math-btn:focus-visible{outline:2px solid var(--accent,#1e5f96);outline-offset:2px}
			.cs-math-source{font-family:var(--font-mono,ui-monospace,monospace);font-size:.86em;color:var(--text-muted,#5b6b7f);background:color-mix(in oklab,var(--border,#e4eaf2),transparent 40%)}
			.ProseMirror-selectednode .cs-math-btn{outline:2px solid var(--accent,#1e5f96);outline-offset:2px}
			.cs-raw{display:block;max-width:100%;user-select:none;-webkit-user-select:none}
			.cs-raw-btn{all:unset;box-sizing:border-box;display:block;width:100%;cursor:pointer;border:1px dashed var(--border,#e4eaf2);border-radius:8px;background:var(--bg-alt,#f2f5fa);padding:8px 12px 10px;-webkit-tap-highlight-color:transparent}
			.cs-raw-btn:hover{border-color:color-mix(in oklab,var(--accent,#1e5f96),var(--border,#e4eaf2) 60%)}
			.cs-raw-btn:focus-visible{outline:2px solid var(--accent,#1e5f96);outline-offset:2px}
			.cs-raw-tag{display:block;font-family:var(--font-mono,ui-monospace,monospace);font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted,#5b6b7f);padding-bottom:4px}
			.cs-raw-body{overflow-x:auto;text-align:center;font-size:1.15em}
			.cs-raw-body>p{margin:0}
			.cs-raw-source{text-align:left;white-space:pre;font-family:var(--font-mono,ui-monospace,monospace);font-size:.8em;line-height:1.4;color:var(--text-muted,#5b6b7f)}
			.ProseMirror-selectednode .cs-raw-btn{outline:2px solid var(--accent,#1e5f96);outline-offset:2px}
			.cs-code-chip{position:absolute;top:5px;right:6px;z-index:1;display:inline-flex;align-items:center;min-height:17px;padding:1px 7px;border:1px solid var(--border,#e4eaf2);border-radius:999px;background:var(--bg,#fff);color:var(--text-muted,#6b7f9a);font-family:var(--font-mono,ui-monospace,monospace);font-size:9px;letter-spacing:.08em;text-transform:uppercase;line-height:1.5;cursor:pointer;user-select:none;transition:color .12s,border-color .12s,background .12s}
			.cs-code-chip:hover:not(:disabled){color:var(--text-heading,#0a1628);border-color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
			/* On a locked slide the chip is a LABEL, not a control — it still names the
			   language, it just cannot change it (the slide is edited in Source). */
			.cs-code-chip:disabled{cursor:default;opacity:.75}
			/* An engine sub-language is RENDERED, not colored — the chip says which register
			   the fence is in before the author reads a token of it. data-figure marks a
			   plugin's fence (isEngineFence, read from the plugins), so no fence is named here. */
			.cs-host pre.cs-code[data-figure] > .cs-code-chip{border-style:solid;color:color-mix(in oklab,var(--text-muted,#6b7f9a),var(--accent,#006fa8) 45%)}
			/* HIGHLIGHTING — hljs token classes, painted by the decoration plugin from the
			   ENGINE's own highlighter, so these are the slide's tokens and not a second
			   opinion about what a keyword is.
			   THE PALETTE IS THE STUDIO'S THREE SYNTAX INKS, not the render's fuller
			   --syntax-* tier. That tier is theme CSS and the docs site does not emit it
			   (feybon-tokens.generated.css carries keyword / string / number and no
			   more), and the three-ink reading is the deliberate one for a WRITING surface
			   — it is what the deck editor and the chat code blocks already use, and
			   syntax-highlight-parity.test.ts pins all three surfaces to the same
			   role → token map so they cannot drift apart again (#1688). Every row here is
			   one of five tokens: the three inks, plus --text-heading and --text-muted,
			   which are AA against the canvas by contract. --accent is NOT among them — it
			   bottoms out at 3.89:1. */
			.cs-host pre.cs-code .hljs-keyword,.cs-host pre.cs-code .hljs-selector-tag,.cs-host pre.cs-code .hljs-built_in,.cs-host pre.cs-code .hljs-section,.cs-host pre.cs-code .hljs-name,.cs-host pre.cs-code .hljs-tag,.cs-host pre.cs-code .hljs-type,.cs-host pre.cs-code .hljs-doctag{color:var(--syntax-keyword-ink)}
			.cs-host pre.cs-code .hljs-string,.cs-host pre.cs-code .hljs-regexp,.cs-host pre.cs-code .hljs-quote,.cs-host pre.cs-code .hljs-symbol,.cs-host pre.cs-code .hljs-link,.cs-host pre.cs-code .hljs-addition{color:var(--syntax-string-ink)}
			.cs-host pre.cs-code .hljs-number,.cs-host pre.cs-code .hljs-literal,.cs-host pre.cs-code .hljs-bullet,.cs-host pre.cs-code .hljs-deletion{color:var(--syntax-number-ink)}
			.cs-host pre.cs-code .hljs-comment,.cs-host pre.cs-code .hljs-meta,.cs-host pre.cs-code .hljs-punctuation,.cs-host pre.cs-code .hljs-operator{color:var(--text-muted)}
			.cs-host pre.cs-code .hljs-title,.cs-host pre.cs-code .hljs-attr,.cs-host pre.cs-code .hljs-attribute,.cs-host pre.cs-code .hljs-variable,.cs-host pre.cs-code .hljs-params,.cs-host pre.cs-code .hljs-property{color:var(--text-heading)}
			.cs-host pre.cs-code .hljs-emphasis{font-style:italic}
			.cs-host pre.cs-code .hljs-strong{font-weight:700}
			/* the pill-hosted twin of the chip — the Format group's third mode */
			.cs-codec{display:inline-flex}
			.cs-codec-trigger{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 7px;border:none;border-radius:7px;background:transparent;color:var(--text-muted,#6b7f9a);font-family:var(--font-mono,ui-monospace,monospace);font-size:10px;letter-spacing:.04em;line-height:1;cursor:pointer;transition:color .12s,background .12s}
			.cs-codec-trigger svg{display:block;width:13px;height:13px}
			.cs-codec-tag{max-width:9ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
			.cs-codec-trigger{position:relative}
			.cs-codec-dot{position:absolute;top:3px;right:3px;width:5px;height:5px;border-radius:999px;background:var(--accent,#006fa8)}
			.cs-codec-trigger:hover,.cs-codec-trigger[data-state=open]{color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
			.cs-host strong{font-weight:700;color:var(--text-heading,#14243a)}
			.cs-host em{font-style:italic}
			.cs-host a{color:var(--accent,#1e5f96);text-decoration:underline}
			.cs-host .ProseMirror-selectednode{outline:2px solid var(--accent,#006fa8)}
			/* A block that draws its own ring when selected (a picture, a math or HTML block) keeps only that one: the
			   outline above went around the picture's wrapper too, a square box with a strip under the picture (Compose sweep, 2026-12-07). */
			.cs-host .ProseMirror-selectednode:has(> :is(.cs-img-btn, .cs-math-btn, .cs-raw-btn)){outline:none}
			/* ProseMirror's one required rule (prosemirror-view/style/prosemirror.css, which the Studio does not load): under
			   white-space normal, a space at the end of a line collapses, and the next letter typed drops it. */
			.cs-host .ProseMirror{white-space:pre-wrap;word-wrap:break-word}
			/* ...for the text the author types, not for what Compose draws: a drawn block (display math's markup ends in a newline)
			   would show its source whitespace as blank lines. */
			.cs-host .ProseMirror [contenteditable=false]{white-space:normal}
			.cs-host .ProseMirror.cs-caret-out{caret-color:transparent}
			.cs-code-out-caret{display:inline-block;width:0;height:1.1em;vertical-align:text-bottom;border-left:2px solid var(--text-heading,currentColor);animation:cs-caret-blink 1.1s steps(1) infinite}
			/* A block that ends in a widget gets ProseMirror's separator and trailing break, which add a line; the real caret is in the text here. */
			.cs-code-out-caret ~ :is(.ProseMirror-separator,.ProseMirror-trailingBreak){display:none}
			@keyframes cs-caret-blink{50%{border-color:transparent}}
			@media (prefers-reduced-motion:reduce){.cs-code-out-caret{animation:none}}
				/* GFM TABLES — the editable grid, previewing the rendered table: a label-voice header on an accent rail, hairline body rows, emphasized first column. Column alignment comes from each cell's inline text-align (the align attr). */
				.cs-host table{border-collapse:collapse;width:100%;table-layout:auto;margin:.5em 0;font-size:.92em}
				.cs-host th,.cs-host td{position:relative;border:1px solid var(--border,#e4eaf2);padding:6px 10px;vertical-align:top;text-align:left}
				.cs-host tr:first-child th,.cs-host thead th{font-family:var(--font-mono,ui-monospace,monospace);font-size:.72em;letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:var(--text-heading,#0a1628);background:var(--bg-alt,#f2f5fa);border-bottom:2px solid var(--accent,#006fa8)}
				.cs-host td:first-child{font-weight:600;color:var(--text-heading,#0a1628)}
				.cs-host table p{margin:0}
				.cs-host .selectedCell{background:color-mix(in oklab,var(--accent,#006fa8),transparent 86%)}
				/* view-only badge chips for the four FFM state markers in a cell — literal text, just tinted */
				.cs-host .cs-cellmark{font-family:var(--font-mono,ui-monospace,monospace);font-size:.82em;font-weight:700;padding:.04em .34em;border-radius:5px;letter-spacing:-.02em}
				.cs-host .cs-cellmark-pass{color:var(--pass);background:color-mix(in oklab,var(--pass),transparent 88%)}
				.cs-host .cs-cellmark-warn{color:var(--warn,#b7791f);background:color-mix(in oklab,var(--warn,#b7791f),transparent 86%)}
				.cs-host .cs-cellmark-skip{color:var(--text-muted,#6b7f9a);background:color-mix(in oklab,var(--text-muted,#6b7f9a),transparent 88%);text-decoration:line-through}
				.cs-host .cs-cellmark-todo{color:var(--text-muted,#6b7f9a);background:color-mix(in oklab,var(--border,#e4eaf2),transparent 40%)}
				.cs-host .cs-cellmark-fail{color:var(--fail);background:color-mix(in oklab,var(--fail),transparent 88%)}
				.cs-host .cs-cellmark-unknown{color:var(--text-muted,#6b7f9a);background:color-mix(in oklab,var(--border,#e4eaf2),transparent 40%);text-decoration:underline dotted}
				/* the React TableControls island, mounted into the divider bar's Format-group slot: quick
				   insert-row/column buttons + a table-icon trigger for the shadcn dropdown (menu itself is
				   styled by shadcn/Tailwind, portaled by Radix). Buttons match the pill's icon buttons. */
				.cs-tblc-slot{display:inline-flex}
				.cs-tblc{display:inline-flex;align-items:center;gap:2px}
				/* A table with cell states shows the six state buttons, and its row and column inserts stay in the table menu, so the
				   island fits the six styles' width it draws over (217 px with them, measured at 1440 px). */
				.cs-tblc-stateful > .cs-tblc-quick{display:none}
				.cs-tblc-quick,.cs-tblc-more{flex:none;width:22px;height:22px;padding:0;border:none;border-radius:7px;background:transparent;color:var(--text-muted,#6b7f9a);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:color .12s,background .12s}
				.cs-tblc-quick svg,.cs-tblc-more svg{width:14px;height:14px}
				.cs-tblc-quick:hover,.cs-tblc-more:hover,.cs-tblc-more[data-state=open]{color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
				/* state-marker picker (obligation-matrix / roadmap): click to set the caret cell's marker;
				   each chip carries the engine's stoplight color, matching the rendered cell chip. */
				.cs-tblc-marks{display:inline-flex;align-items:center;gap:1px}
				.cs-tblc-mark{flex:none;width:22px;height:22px;padding:0;border:none;border-radius:7px;background:transparent;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background .12s}
				.cs-tblc-mark svg{width:13px;height:13px}
				.cs-tblc-mark:hover{background:color-mix(in oklab,currentColor,transparent 86%)}
				.cs-mk-pass{color:var(--pass)}
				.cs-mk-warn{color:var(--warn,#b7791f)}
				.cs-mk-fail{color:var(--fail)}
				.cs-mk-todo,.cs-mk-skip,.cs-mk-unknown{color:var(--text-muted,#6b7f9a)}
				/* Six marker buttons make the pill wider than a narrow pane's slide bar can hold
				   without covering the Collapse and Delete caps at its ends (measured at 390px:
				   the pill ran 34..356 over caps at 28..56 and 334..362). Below this pane width the
				   picker moves into the table menu, which holds all six — the same move the quick
				   insert buttons make on mobile. A container query, not a viewport one: the Compose
				   pane is what narrows, and it is narrow at tablet width too. */
				@container (max-width:460px){.cs-tblc-marks{display:none}}
				/* A NARROW PANE GETS A TWO-ROW BAR: the static group (the layout, Add, Insert, Settings) on row one and the dynamic
				   group (the block's styles, or the table / code island) on row two, with no divider, since the rows divide them. Wide
				   panes keep one row with the divider between the groups. Row two is RESERVED (min-height) on every slide, so
				   switching the active slide never moves the page. Undo and Redo left the pill for the editor toolbar (owner,
				   2026-11-15); before that, row one held them, and the layout name had room for about five characters at 390px. */
				@container (max-width:520px){
					/* A GRID, so the pill is as wide as its wider row and no wider. Row two always holds the same six styles (or
					   the island drawn over them), so it is one width on every slide. A fixed full width left wide empty margins on most
					   slides (owner, 2026-11-11, on an iPhone). */
					.cs-sb-pill{display:inline-grid;grid-template-columns:minmax(0,auto);grid-template-areas:"s" "f";justify-content:center;justify-items:center;row-gap:3px;max-width:calc(100% - 68px)}
					.cs-sb-pill > .cs-sb-static{grid-area:s;max-width:100%}
					.cs-sb-pill > .cs-sb-format::before{display:none}
					/* One width for the layout button, as on a wide pane: a name past about 13 characters ends in an ellipsis, and the full
					   name is in its title and accessible name. The narrowest panes shrink it below (96 px, then 72 px: about 5 characters). */
					.cs-sb-static > .cs-sb-layout{width:112px}
					.cs-sb-pill > .cs-sb-format{grid-area:f;justify-content:center;min-height:28px}
					/* Row two stays on an inactive slide too, where the group is empty: the hidden pill keeps its two-row height, so focusing
					   a slide never moves the page. This out-ranks the wide pane's rule that hides an empty group. */
					.cs-sb-pill > .cs-sb-format:empty{display:inline-flex}
				}
				/* THE MORE MENU. Too narrow a pane for all six styles: the least used fold into the More menu (FormatMoreMenu) two at a
				   time, the below-note and key insight first, then H1 and the subtitle; H2 and the eyebrow stay. The layout button gives
				   up width in steps too, so row one fits. Measured on a phone (28px buttons, the wider case), where the pane is the
				   whole screen and the pill has the pane less 136px: the six-style row needs a 370px pane. */
				@container (max-width:369px){
					.cs-fmt-fold-1,.cs-fmt-fold-2{display:none}
					.cs-sb-format > .cs-fmt-more-slot{display:inline-flex}
					/* Under a table's or a fence's controls the More button keeps its box, so row two does not narrow (checker, 340 to
					   355 px panes: 194 to 176 px). */
					.cs-sb-format[data-island] > .cs-fmt-more-slot{visibility:hidden}
					.cs-sb-static > .cs-sb-layout{width:96px}
				}
				@container (max-width:355px){.cs-sb-static > .cs-sb-layout{width:72px}}
				@container (max-width:339px){.cs-fmt-fold-3,.cs-fmt-fold-4{display:none}}
				/* The block's style folded into More: the More button wears the pressed style's accent, so the active style is never off screen
				   (card grader on #3962: a title slide at 320 px showed no style as on, its H1 being in the menu). */
				@container (max-width:369px){.cs-sb-format:is([data-active-fold="1"],[data-active-fold="2"]) .cs-fmt-more{color:var(--on-accent,#fff);background:var(--accent,#006fa8)}}
				@container (max-width:339px){.cs-sb-format:is([data-active-fold="3"],[data-active-fold="4"]) .cs-fmt-more{color:var(--on-accent,#fff);background:var(--accent,#006fa8)}}
				.cs-tblc-div{flex:none;width:1px;height:14px;background:var(--border,#e4eaf2);margin:0 3px}
			/* MOBILE — bigger touch targets; caps on every line, content pill on the active slide. */
			@media (max-width:640px){
				.cs-host .cs-pane-change,.cs-host .cs-pane-add-title{min-height:32px}
				.cs-slide-bar{margin:0 0 6px;padding:12px 4px 6px}
				/* The ACTIVE slide's bar stays on screen while its slide scrolls under it. A phone's keyboard scrolls the
				   pane to keep the caret in view, which left the bar half above the top edge, its buttons clipped and
				   hard to hit (reported from a real iPhone). Opaque, so text never shows through the hairline; the
				   containing block is the slide, so the bar leaves with its slide and the next slide's bar takes over. */
				.cs-slide-active > .cs-slide-bar{position:sticky;top:0;z-index:20;background:var(--bg,#fff)}
				/* EVERY bar on a phone has the spacing the sticky one needs (12px of padding above for the opaque band, 6px below),
				   so focusing a slide changes only its stickiness and background, never its box. The active bar used to swap its
				   12px top MARGIN for padding: an inactive bar's top margin collapses out through its slide, an active one's could
				   not, and the slide's text moved 5.6px down on every focus (measured; compose-layout-button.spec.ts). */
				.cs-sb-line{height:28px}
				.cs-sc-cap{width:28px;height:28px}
				.cs-sc-cap svg{width:15px;height:15px}
				.cs-sb-layout{height:28px;font-size:11.5px}
				.cs-sb-pill{gap:4px;padding:4px 6px;border-radius:14px}
				.cs-sb-pill > .cs-sb-format::before{height:16px}
				.cs-fmt-btn{min-width:28px;height:28px;padding:0 9px;font-size:12px}
				.cs-fmt-btn:not(.cs-fmt-mono){font-size:15px}
				.cs-pill-btn{width:28px;height:28px}
				.cs-pill-btn svg{width:15px;height:15px}
				/* space is tight — collapse the quick insert-row/column buttons into the table menu
				   (which holds all inserts), leaving just the table-icon dropdown. Desktop keeps them. */
				.cs-tblc-quick{display:none}
				.cs-tblc-more{width:28px;height:28px}
				.cs-tblc-more svg{width:16px;height:16px}
				/* keep the state-marker picker — it's the point of obligation-matrix / roadmap — just bigger */
				.cs-tblc-mark{width:28px;height:28px}
				.cs-tblc-mark svg{width:15px;height:15px}
				/* the pills are tap targets here, not just labels — 28px like the other caps. They
				   still share a row and wrap onto a second only when the slide really has that many. */
				.cs-host .cs-comment,.cs-host .cs-notes-add-btn{min-height:28px;padding:2px 11px 2px 9px;font-size:10px}
				.cs-host .cs-comment svg,.cs-host .cs-notes-add-btn svg{width:13px;height:13px}
				.cs-host .cs-comment-body{font-size:12px}
				.cs-host .cs-comment-remove,.cs-host .cs-comment-save,.cs-host .cs-comment-cancel{min-height:32px;font-size:13px}
				/* the chip is a tap target here, not just a label */
				.cs-code-chip{top:4px;right:5px;min-height:24px;padding:2px 10px;font-size:10px}
				.cs-host pre.cs-code{padding-top:32px;font-size:13px}
				.cs-codec-trigger{height:28px;padding:0 9px;font-size:11px}
				.cs-codec-trigger svg{width:15px;height:15px}
			}
			/* NO ZOOM WHEN A NOTE OPENS. iOS Safari zooms the page when a focused field computes under 16px; the landing sheet's
			   coarse-pointer net (landing.css) raises every field to 16px, but the note's own size above out-specified it. The field
			   you type in takes the net's value back; the note's read-only text keeps its size (owner, iPhone, 2026-12-08). */
			@media (pointer:coarse){.cs-host .cs-comment-field{font-size:max(16px,1em)}}
			/* floating selection bar — inline marks over a text selection (portaled to body).
			   DESKTOP ONLY: on touch the OS selection menu owns formatting (see canFloatBar). */
			.cs-selbar{position:fixed;z-index:60;display:flex;gap:2px;padding:3px;border-radius:9px;background:var(--bg-alt,#fff);border:1px solid var(--border,rgba(0,0,0,.1));box-shadow:0 6px 20px -6px rgba(0,0,0,.28),0 1px 2px rgba(0,0,0,.14);animation:cs-sb-in .1s ease-out}
			@keyframes cs-sb-in{from{opacity:0;scale:.94}to{opacity:1;scale:1}}
			.cs-sb-btn{min-width:28px;height:26px;padding:0 6px;border:none;border-radius:6px;background:transparent;color:var(--text-body,#1e3a5f);font-family:var(--font-serif,Georgia,serif);font-size:14px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:color .1s,background .1s}
			.cs-sb-mono{font-family:var(--font-mono,ui-monospace,monospace);font-size:11px}
			.cs-sb-btn:hover{background:color-mix(in oklab,var(--bg-alt,#eee),var(--text-muted) 16%);color:var(--text-heading,#0a1628)}
			.cs-sb-on{color:var(--accent,#006fa8);background:var(--accent-soft,#eff6fc)}
		`}</style>
	);
}

export default ComposeView;
