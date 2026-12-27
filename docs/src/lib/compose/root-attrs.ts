// ProseMirror throws away its whole view, every slide's DOM and controls, when an attribute of its ROOT node changes
// (prosemirror-view `updateStateInner`: `NodeViewDesc.update` refuses a node whose markup differs). Our root's attributes are
// the deck's front matter and the bytes around its slides, so a finish, palette or color-mode change rebuilt every slide's
// editor to show no difference.
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import frontMatterGroups from '../../../../lib/core/front-matter-groups.js';

/** The settings the editor draws NOTHING from. A key that is not here redraws the editor, as it always did: a picture's badge
 *  reads `class:`, `split:` and `backgroundImage:` (image-objects.ts `placementAt`), and only a redraw refreshes it. */
const UNDRAWN = new Set(['finish', 'chart-finish', 'palette', 'color-mode']);

/** The front matter without the settings above, and without its fences (a first setting adds them). A setting that holds more
 *  than its own line stays in, so nothing nested or commented is missed. */
function drawnFrom(frontMatter: unknown): string {
	const fm = String(frontMatter ?? '');
	const { groups, tail } = frontMatterGroups.keyGroups(/^---[ \t]*\r?\n([\s\S]*?)\r?\n?---[ \t]*\s*$/.exec(fm)?.[1] ?? fm);
	const kept = groups.filter((g: { key: string; text: string }) => !UNDRAWN.has(g.key) || g.text.includes('\n'));
	return JSON.stringify([kept.map((g: { text: string }) => g.text), tail]);
}

/** Tell the view its root already has `doc`'s attributes, when they differ only in settings the editor draws nothing from, so
 *  the update that follows compares only the slides. Call it right before `view.updateState`. True when it did.
 *
 *  `docView` is internal to prosemirror-view (1.44.4). No public hook reaches it: `docViewDesc` builds the root itself and never
 *  asks `nodeViews`. If an upgrade moves the field, this does nothing, the editor redraws as it did before, and
 *  ComposeView.root-attrs.test.tsx fails. Then read `updateStateInner` in the new version: if a root whose attributes changed no
 *  longer redraws, delete this file and its call; otherwise point `docView`/`node` at the fields it compares. */
export function adoptRootAttrs(view: EditorView, doc: PMNode): boolean {
	const root = (view as unknown as { docView?: { node?: PMNode } }).docView;
	const drawn = root?.node;
	if (!root || !drawn || drawn.type !== doc.type || drawn.sameMarkup(doc)) return false;
	if (drawnFrom(drawn.attrs.frontMatter) !== drawnFrom(doc.attrs.frontMatter)) return false;
	root.node = doc.type.create(doc.attrs, drawn.content, drawn.marks);
	return true;
}

/** `view.updateState`, leaving the slides in place when only such settings changed. The redraw that saves also repainted the
 *  pills a layout colors, so `onKept` asks for that. */
export function updateKeepingSlides(view: EditorView, next: EditorState, onKept: () => void): void {
	const kept = adoptRootAttrs(view, next.doc);
	view.updateState(next);
	if (kept) onKept();
}
