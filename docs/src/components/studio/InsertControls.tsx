// THE INSERT MENU — one door for everything an author can put on a slide.
//
// It replaces four icon buttons (table, code, pill, spark) in the slide bar. At 390px the bar had room for
// eight 28px buttons and no ninth (engineering/decisions/2026-10-13-compose-inline-notation-editors.md §12b), and
// the list of things to insert had reached eleven: a table, a code block, a diagram, an equation, a plot, an
// image, a pill, a spark, an avatar and an icon. A button each would not fit a phone and would not teach a
// mouse-first author what exists. One menu names every one of them, with what it is for, and says WHY an item is
// unavailable where it is (a locked slide, a layout a table does not suit) instead of doing nothing.
//
// Design: engineering/decisions/2026-10-21-compose-point-and-click.md §5. Check, Link and installed-plugin kinds joined on
// 2026-10-29 (engineering/decisions/2026-10-29-compose-links-markers-insert.md §4).
//
//   · It is a React island, mounted by ComposeView into the active slide's bar slot (as TableControls and the
//     code picker are), so it is the real shadcn DropdownMenu: arrow keys, typeahead, Escape, focus return.
//   · Every item runs the SAME command its old button ran (`insertStarterTable`, `insertFence`, `insertObject`),
//     so there is one write path. The blockers are read when the menu opens, from the live editor state.
//   · The two doors that open a surface of their own (an image from the Library) are handed in as callbacks.

import { Clapperboard, Grid2x2Plus, Image as ImageIcon, Link2, Puzzle, Shapes, SquareCode } from 'lucide-react';
import { isInTable } from 'prosemirror-tables';
import type { EditorView } from 'prosemirror-view';
import * as React from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { defaultFenceTag, insertFence, isInCode, type SlideFences, slideTakesCode } from '@/lib/compose/code-commands';
import { deckFenceTags, LATTICE_FENCES } from '@/lib/compose/fence-catalog';
import { insertImageBlocker } from '@/lib/compose/image-objects';
import { aOrAn, type InlineKernels, type InsertKind, insertBlocker, insertObject, installedPluginKinds, isInsertKind, pluginInsertPlan, pluginStarter } from '@/lib/compose/inline-objects';
import { linkBlocker } from '@/lib/compose/link-commands';
import { composePaneBoundary } from '@/lib/compose/pane-boundary';
import { slideTakesTable } from '@/lib/compose/registers';
import { insertStarterTable } from '@/lib/compose/table-commands';
import { notify } from '@/lib/notify';
import { hasFinePointer } from '@/lib/use-breakpoint';
import { STUDIO_FENCES, STUDIO_INLINE_INSERTS } from '../../../../lib/plugins/studio.generated.mjs';
import { insertIcon } from './insert-icons';

type Entry = {
	id: string;
	group: 'Blocks' | 'Inline';
	label: string;
	hint: string;
	Icon: React.ComponentType<{ 'aria-hidden'?: boolean | 'true' | 'false' }>;
	/** Why this cannot be done here, or null. Said under the item, never swallowed. */
	blocked: string | null;
	run: () => void;
};

const fenceStarter = (tag: string) => LATTICE_FENCES.find((f) => f.tag === tag)?.starter;

const byOrder = (a: { order: number; label: string }, b: { order: number; label: string }) => a.order - b.order || a.label.localeCompare(b.label);

/** The fences plugins offer in the Insert menu (`insert`, spec/LPM.md §3.3), in their order. */
const PLUGIN_FENCE_INSERTS = STUDIO_FENCES.flatMap((f) => (f.insert && f.label ? [{ tag: f.tag, label: f.label, ...f.insert }] : [])).sort(byOrder);

/** The inline kinds plugins offer in the Insert menu, in their order: those Compose can start from a sample of its own. */
const PLUGIN_INLINE_INSERTS = STUDIO_INLINE_INSERTS.flatMap((k) => (isInsertKind(k.kind) ? [{ ...k, kind: k.kind as InsertKind }] : [])).sort(byOrder);

/** The blocker for a block that needs a place to sit: not locked, not in a table cell. */
function blockBlocker(view: EditorView, what: string): string | null {
	const { $from } = view.state.selection;
	if ($from.node(1)?.attrs.locked) return `This slide is edited in Source, so ${what} cannot be added here.`;
	return null;
}

export function InsertControls({
	view,
	getKernels,
	getSource,
	getFences,
	onInsertImage,
	onInsertMotion,
	onInsertLink,
}: {
	view: EditorView;
	getKernels: () => InlineKernels | null;
	getSource: () => string;
	getFences: () => SlideFences | undefined;
	/** Open the Library photo picker for the caret. Absent when the Library is not available. */
	onInsertImage?: () => void;
	/** Open the Library on its Motion scenes; a pick there adds the scene as a slide after this one. Absent when the Library is not available. */
	onInsertMotion?: () => void;
	/** Open the link panel on the selection, or on a new placeholder word at the caret. */
	onInsertLink?: () => void;
}) {
	const [open, setOpen] = React.useState(false);

	/** Rebuild every entry from the editor as it stands now, so a blocker is never one the caret has left behind. */
	const build = React.useCallback((): Entry[] => {
		const kernels = getKernels();
		const literal = kernels?.isLiteralFromSource(getSource()) ?? false;
		const directives = ((view.state.selection.$from.node(1)?.attrs.directives as string[]) || []).slice();
		const run = (fn: () => void) => fn;
		const fence = (id: string, label: string, hint: string, Icon: Entry['Icon'], tag: string | null): Entry => {
			const locked = blockBlocker(view, label.toLowerCase());
			const blocked = locked ?? (isInCode(view.state) ? 'The cursor is already in a code block.' : isInTable(view.state) ? 'A table cell cannot hold a block. Move the cursor out of the table.' : !slideTakesCode(directives) ? 'This layout draws its own figure, so a block does not belong on it.' : null);
			return {
				id,
				group: 'Blocks',
				label,
				hint,
				Icon,
				blocked,
				run: run(() => {
					const t = tag ?? defaultFenceTag(directives, getFences(), deckFenceTags(getSource()));
					insertFence(t, fenceStarter(t))(view.state, view.dispatch);
				}),
			};
		};
		const inline = (id: InsertKind, label: string, hint: string, Icon: Entry['Icon']): Entry => ({
			id,
			group: 'Inline',
			label,
			hint,
			Icon,
			blocked: insertBlocker(view.state, kernels, literal, id),
			run: () => {
				const why = insertBlocker(view.state, kernels, literal, id);
				if (why) notify(why);
				else insertObject(() => kernels, { getDeckLiteral: () => literal, kind: id })(view.state, view.dispatch);
			},
		});
		const imageBlocked = insertImageBlocker(view.state);
		return [
			{
				id: 'table',
				group: 'Blocks',
				label: 'Table',
				hint: 'Rows and columns',
				Icon: Grid2x2Plus,
				blocked: blockBlocker(view, 'a table') ?? (isInTable(view.state) ? 'The cursor is already in a table.' : !slideTakesTable(directives) ? 'A table does not suit this layout.' : null),
				run: run(() => {
					insertStarterTable(view.state, view.dispatch);
				}),
			},
			fence('code', 'Code', 'A code block, colored for its language', SquareCode, null),
			// Each fence a plugin offers (`insert` in its manifest), in its order. No plugin is named here.
			...PLUGIN_FENCE_INSERTS.map((f) => fence(f.label.toLowerCase(), f.label, f.hint, insertIcon(f.icon), f.tag)),
			...(onInsertImage
				? [
						{
							id: 'image',
							group: 'Blocks' as const,
							label: 'Image',
							hint: 'A photo from your Library',
							Icon: ImageIcon,
							blocked: imageBlocked,
							run: () => onInsertImage(),
						},
					]
				: []),
			...(onInsertMotion
				? [
						{
							id: 'motion',
							group: 'Blocks' as const,
							label: 'Motion',
							hint: 'A scene from your Library, on a new slide',
							Icon: Clapperboard,
							blocked: null,
							run: () => onInsertMotion(),
						},
					]
				: []),
			// Each inline kind a plugin offers, in its order. A kind whose plugin is not loaded has no kernel and is not offered;
			// with no kernels yet, every kind is offered and its blocker says why it waits.
			...PLUGIN_INLINE_INSERTS.filter((k) => !kernels || k.kind in kernels).map((k) => inline(k.kind, k.label, k.hint, insertIcon(k.icon))),
			...(onInsertLink
				? [
						{
							id: 'link',
							group: 'Inline' as const,
							label: 'Link',
							hint: 'A web or email address',
							Icon: Link2,
							blocked: linkBlocker(view.state),
							run: () => onInsertLink(),
						},
					]
				: []),
			// Each inline kind an installed plugin declares with a slot: its starter comes from that slot (`pluginStarter`).
			...installedPluginKinds().map((entry): Entry => {
				const title = entry.title ?? entry.name;
				const plan = pluginInsertPlan(entry);
				const blocker = () => insertBlocker(view.state, kernels, literal, plan.noun) ?? (kernels && !pluginStarter(entry, kernels) ? `Compose cannot start ${aOrAn(plan.noun)} from its fields. Type it in Source.` : null);
				return {
					id: `plugin:${entry.plugin}:${entry.name}`,
					group: 'Inline',
					label: title,
					hint: `From the ${entry.plugin} plugin`,
					Icon: Puzzle,
					blocked: blocker(),
					run: () => {
						const why = blocker();
						if (why) notify(why);
						else insertObject(() => kernels, { getDeckLiteral: () => literal, plan })(view.state, view.dispatch);
					},
				};
			}),
		];
	}, [view, getKernels, getSource, getFences, onInsertImage, onInsertMotion, onInsertLink]);

	// Read from the editor as it stands when the menu OPENS, in the same render that mounts the items, so the first arrow key
	// finds them all. (Built in an effect after the open, the first keys landed while the list was still being filled.)
	const entries = React.useMemo(() => (open ? build() : []), [open, build]);

	/**
	 * The chosen item waits here until the menu has let go of focus (`onCloseAutoFocus`, below), and only then runs. An item that
	 * opens an editor (a pill's popover, an avatar's sheet) must open AFTER the menu is gone: while the menu is still closing it moves
	 * focus about, the editor reads that as the author leaving, and it closes the moment it opens. Measured on the real Studio: the pill
	 * editor was mounted for 23 ms and dismissed. The menu has no exit animation (below), so the wait is one frame.
	 */
	const pending = React.useRef<Entry | null>(null);
	const flush = () => {
		const entry = pending.current;
		pending.current = null;
		// Focus goes back to the text first, so the document selection the command sets is the one the editor shows. On a touch
		// device the keyboard stays down.
		if (hasFinePointer()) view.focus();
		entry?.run();
	};

	return (
		<DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
			<DropdownMenuTrigger asChild>
				<button type="button" className="cs-pill-btn cs-insert-menu" aria-label="Insert" title="Insert" onMouseDown={(e) => e.preventDefault()}>
					<Shapes aria-hidden />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" sideOffset={6} collisionBoundary={composePaneBoundary()} collisionPadding={8} className="w-64 data-[state=closed]:animate-none!" onCloseAutoFocus={(e) => {
					// When an item was chosen, the dropdown's own return of focus to its button is declined and `flush` puts it on the text,
					// where the caret is. When the menu was dismissed instead (Escape, a click elsewhere) the default stands: Escape returns
					// to the Insert button, and a click into another field keeps its focus.
					if (!pending.current) return;
					e.preventDefault();
					flush();
				}}>
				{(['Blocks', 'Inline'] as const).map((group, gi) => (
					<React.Fragment key={group}>
						{gi > 0 ? <DropdownMenuSeparator /> : null}
						<DropdownMenuLabel>{group === 'Blocks' ? 'Add to the slide' : 'Add to a line of text'}</DropdownMenuLabel>
						{entries
							.filter((e) => e.group === group)
							.map((e) => (
								<DropdownMenuItem
									key={e.id}
									// Not Radix's `disabled`: that takes the item out of the arrow-key order, so a keyboard or screen-reader user could
									// never land on it to hear why it is unavailable. It stays focusable, says so, and a choice is declined.
									aria-disabled={e.blocked !== null ? true : undefined}
									data-disabled={e.blocked !== null ? '' : undefined}
									onSelect={(ev) => {
										if (e.blocked !== null) {
											ev.preventDefault();
											return;
										}
										pending.current = e;
									}} className="items-start gap-2.5 py-1.5">
									<e.Icon aria-hidden />
									<span className="flex min-w-0 flex-col">
										<span className="text-[13px]">{e.label}</span>
										<span className="text-[11px] font-normal text-muted-foreground">{e.blocked ?? e.hint}</span>
									</span>
								</DropdownMenuItem>
							))}
					</React.Fragment>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
