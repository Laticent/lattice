// ProseMirror throws away its whole view, every slide's DOM and controls, when an attribute of its ROOT node changes
// (prosemirror-view `updateStateInner`: `NodeViewDesc.update` refuses a node whose markup differs). Our root's attributes are
// the deck's front matter and the bytes around its slides, so a finish, palette or color-mode change rebuilt every slide's
// editor to show no difference: about 0.8 s on 40 slides at 4x.
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import frontMatterGroups from '../../../../lib/core/front-matter-groups.js';

/** The settings the editor draws NOTHING from. A key that is not here redraws the editor, as it always did: a picture's badge
 *  reads `class:`, `split:` and `backgroundImage:` (image-objects.ts `placementAt`), and only a redraw refreshes it. */
const UNDRAWN = new Set(['finish', 'chart-finish', 'palette', 'color-mode']);

/** The front matter without the settings above. */
function drawnFrom(frontMatter: unknown): string {
	const { groups, tail } = frontMatterGroups.keyGroups(String(frontMatter ?? ''));
	return JSON.stringify([groups.filter((g: { key: string }) => !UNDRAWN.has(g.key)).map((g: { text: string }) => g.text), tail]);
}

/** Tell the view its root already has `doc`'s attributes, when they differ only in settings the editor draws nothing from, so
 *  the update that follows compares only the slides. Call it right before `view.updateState`.
 *
 *  `docView` is internal to prosemirror-view (1.44.4). No public hook reaches it: `docViewDesc` builds the root itself and never
 *  asks `nodeViews`. If an upgrade moves the field, this does nothing, the editor redraws as it did before, and
 *  ComposeView.root-attrs.test.tsx fails. Then read `updateStateInner` in the new version: if a root whose attributes changed no
 *  longer redraws, delete this file and its two calls; otherwise point `docView`/`node` at the fields it compares. */
export function adoptRootAttrs(view: EditorView, doc: PMNode): void {
	const root = (view as unknown as { docView?: { node?: PMNode } }).docView;
	const drawn = root?.node;
	if (!root || !drawn || drawn.type !== doc.type || drawn.sameMarkup(doc)) return;
	if (drawnFrom(drawn.attrs.frontMatter) !== drawnFrom(doc.attrs.frontMatter)) return;
	root.node = doc.type.create(doc.attrs, drawn.content, drawn.marks);
}
