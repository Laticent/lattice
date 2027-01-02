// THE INLINE OBJECT EDITOR HOST — one editor for every inline object in Compose.
//
// Opens on the object the notation plugin has open (lib/compose/inline-objects.ts): a popover
// anchored to the drawn object on desktop and tablet, a bottom sheet on a phone (owner, 2026-10-13).
// The host knows nothing about pills. It looks up the object's kind, hands the matching PANEL the
// object's fields, and writes each edit the panel reports through the kind's own kernel
// (`editObject`: only the changed word is replaced, or nothing is written). A spark or an avatar adds
// a panel to `PANELS` below; the anchor, the sheet, the close rules and the undo do not change.
//
// Design: engineering/decisions/2026-10-13-compose-inline-notation-editors.md (§12).
//
// Lazy: ComposeView loads this with React.lazy, as IconGrid is, so none of it is in the Studio's
// startup JavaScript.

import { ChartLine, Clapperboard, Code, Image as ImageIcon, Puzzle, Shapes, Sigma, Tag, UserRound } from 'lucide-react';
import type { EditorView } from 'prosemirror-view';
import * as React from 'react';
import { PanelBody, PanelHeader, PanelSheet } from '@/components/ui/panel';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { editImage, isImage, placeImage, placementAt, removeImage } from '@/lib/compose/image-objects';
import { closeObjectEditor, editObject, editObjectAsText, type InlineKernels, kindOf, leaveObject, type OpenObject, openObject } from '@/lib/compose/inline-objects';
import { editInlineMath, editRawBlock, type RawObjectKind, rawObjectKind, removeRaw } from '@/lib/compose/raw-objects';
import { hasFinePointer, useIsPhone } from '@/lib/use-breakpoint';
import { AvatarPanel } from './AvatarPanel';
import { IconPanel } from './IconPanel';
import { ImagePanel } from './ImagePanel';
import { PillPanel, readSlotColors } from './PillEditor';
import { PluginKindPanel } from './PluginKindPanel';
import { type BeginPanelSession, usePanelSession } from './panel-session';
import { RawPanel } from './RawPanel';
import { SparkPanel } from './SparkPanel';

/** What a panel is handed. It reports one edit per change and never writes the document itself. */
export interface ObjectPanelProps {
	fields: unknown;
	/** The object's source as the document has it now: a panel that draws the object larger needs it. */
	src: string;
	kernels: InlineKernels;
	slotColors: (string | null)[];
	/** Returns whether the edit was written. A refusal is shown by the panel, never swallowed. */
	onEdit: (edit: never) => boolean;
	onEditAsText: () => void;
	onDone: () => void;
	/** A panel that opens a surface of its own (the icon grid) holds the editor open while it is up: focus moving into it is not the author leaving. */
	holdOpen: (held: boolean) => void;
}

interface PanelEntry {
	title: string;
	Panel: (props: ObjectPanelProps) => React.JSX.Element;
}

/** One panel per kind id (`OBJECT_KINDS` in inline-objects.ts). */
const PANELS: Record<string, PanelEntry> = {
	pill: {
		title: 'Edit pill',
		Panel: (p) => <PillPanel {...(p as unknown as React.ComponentProps<typeof PillPanel>)} />,
	},
	spark: {
		title: 'Edit spark',
		Panel: (p) => <SparkPanel {...(p as unknown as React.ComponentProps<typeof SparkPanel>)} />,
	},
	avatar: {
		title: 'Edit avatar',
		Panel: (p) => <AvatarPanel {...(p as unknown as React.ComponentProps<typeof AvatarPanel>)} />,
	},
	icon: {
		title: 'Edit icon',
		Panel: (p) => <IconPanel {...(p as unknown as React.ComponentProps<typeof IconPanel>)} />,
	},
	check: {
		title: 'Edit check',
		Panel: (p) => <PluginKindPanel {...(p as unknown as React.ComponentProps<typeof PluginKindPanel>)} />,
	},
	video: {
		title: 'Edit video',
		Panel: (p) => <PluginKindPanel {...(p as unknown as React.ComponentProps<typeof PluginKindPanel>)} />,
	},
	plugin: {
		title: 'Edit plugin object',
		Panel: (p) => <PluginKindPanel {...(p as unknown as React.ComponentProps<typeof PluginKindPanel>)} />,
	},
};

/** The image's entry: its panel is not an inline object's, so the host renders it itself (the `image` branch below). */
const IMAGE_ENTRY: PanelEntry = {
	title: 'Edit image',
	Panel: () => <></>,
};

/** The header icon of each kind's sheet. */
const KIND_ICON: Record<string, React.ReactNode> = { pill: <Tag />, spark: <ChartLine />, avatar: <UserRound />, icon: <Shapes />, plugin: <Puzzle />, video: <Clapperboard />, image: <ImageIcon />, 'inline-math': <Sigma />, math: <Sigma />, html: <Code /> };

/** The entry for a math span, a math block and a block of HTML: their panel is `RawPanel`, which the host renders itself. */
const RAW_ENTRY: Record<RawObjectKind, PanelEntry> = {
	'inline-math': { title: 'Edit math', Panel: () => <></> },
	math: { title: 'Edit math block', Panel: () => <></> },
	html: { title: 'Edit HTML block', Panel: () => <></> },
};

/** The edit session's label: "Spark edit", so a cancel reads "Discard spark edit". */
const editLabel = (entry: { title: string } | undefined): string => `${entry ? entry.title : 'Object'} edit`;

/** A virtual anchor that finds the object's place in the page again on every measurement. */
type Anchor = { getBoundingClientRect: () => DOMRect; contextElement?: Element };

export function InlineObjectEditorHost({
	view,
	kernels,
	open,
	onClose,
	onOpenLibrary,
	beginSession,
}: {
	view: EditorView;
	kernels: InlineKernels;
	/** The object as the document stands NOW: the plugin maps it through every edit. */
	open: OpenObject;
	onClose: () => void;
	/** Open the Library panel, for an image whose photo is not there yet. */
	onOpenLibrary?: () => void;
	/** The panel's edit session (panel-session.ts): Escape takes back what this editor wrote. */
	beginSession?: BeginPanelSession;
}) {
	const phone = useIsPhone();
	// The preview frame is read once per open: the theme can differ between two opens.
	const slotColors = React.useMemo(() => readSlotColors(), []);
	// An image is not an inline object: it has no source text, and its panel is its own (ImagePanel.tsx).
	const imageNode = view.state.doc.nodeAt(open.pos);
	const image = isImage(imageNode);
	// A math span, a math block and a block of HTML are not inline objects either: they have text, not a source a kernel reads.
	const rawKind = rawObjectKind(imageNode);
	const owner = image || rawKind ? null : kindOf(open.src, kernels);
	const entry = image ? IMAGE_ENTRY : rawKind ? RAW_ENTRY[rawKind] : owner ? PANELS[owner.kind.id] : undefined;
	// Every change this editor makes applies at once; Done or a tap outside keeps them, Escape takes them back (Pentimento §4).
	const session = usePanelSession(beginSession, editLabel(entry));
	const held = React.useRef(false);
	const boxRef = React.useRef<HTMLDivElement>(null);
	const holdOpen = React.useCallback((v: boolean) => {
		held.current = v;
		// A popover stands above every panel, so this one covered the edge of the picker it had opened: at 820 px, the grid's
		// first column of icons. While a picker is open it lies under it and its dimming. Radix reads the plane once, as the
		// popover mounts, and keeps it on the box's wrapper, so it is set there. It comes back up once the picker has slid away.
		const box = boxRef.current;
		const wrapper = box?.parentElement;
		if (!box || !wrapper) return;
		wrapper.style.transition = v ? '' : 'z-index 0s var(--dur-sheet)';
		wrapper.style.zIndex = v ? 'calc(var(--z-modal) - 1)' : getComputedStyle(box).zIndex;
	}, []);
	const openRef = React.useRef(open);
	openRef.current = open;

	// On a touch device the editor lowers the keyboard: the sheet is the thing being typed in now, and
	// the keyboard would cover its lower half. The selection stays; only focus leaves the text.
	React.useEffect(() => {
		if (!hasFinePointer()) (document.activeElement as HTMLElement | null)?.blur?.();
	}, []);

	// An object the document no longer reads as one (an undo, an edit elsewhere) closes the editor.
	React.useEffect(() => {
		if (!entry) {
			// Close the plugin's open state too, or the node stays selected with nothing open on it.
			closeObjectEditor(view);
			onClose();
		}
	}, [entry, onClose, view]);

	// Where the open object is NOW: the plugin's position when it still holds this editor's object (its id), else the last
	// render's. The anchor and the placement read it too, so neither points at the neighbor a moved position lands on.
	const livePos = React.useCallback((): number => {
		const o = openObject(view.state);
		return o && o.id === openRef.current.id ? o.pos : openRef.current.pos;
	}, [view]);
	const anchorRef = React.useRef<Anchor>({
		getBoundingClientRect: () => {
			// The object's live element: ProseMirror hands back the node view's DOM for a position.
			try {
				const pos = livePos();
				const el = view.nodeDOM(pos);
				if (el instanceof HTMLElement && el.isConnected) return el.getBoundingClientRect();
				const c = view.coordsAtPos(Math.min(pos, view.state.doc.content.size));
				return new DOMRect(c.left, c.top, Math.max(1, c.right - c.left), c.bottom - c.top);
			} catch {
				return new DOMRect(0, 0, 0, 0);
			}
		},
		contextElement: view.dom as Element,
	});

	// Done: caret after the object (a selected object would be replaced by the next keystroke), and
	// the text keeps focus only where a keyboard is a thing the author has.
	const close = React.useCallback(() => {
		leaveObject(view);
		onClose();
		if (hasFinePointer()) view.focus();
	}, [onClose, view]);

	// Escape cancels: what this editor wrote is taken back as one step, and the toast offers Undo (Pentimento §4). A tap
	// outside or Done keeps it. A held editor (a picker open inside it) lets the picker take the key.
	const cancelEdit = React.useCallback(
		(e: KeyboardEvent) => {
			if (held.current) return;
			e.preventDefault();
			session.cancel();
			closeObjectEditor(view);
			onClose();
			if (hasFinePointer()) view.focus();
		},
		[session, view, onClose],
	);

	// WHERE A WRITE GOES is read from the plugin at the moment of the pick, not from `openRef`, which is the open object as of
	// the last render: a transaction that moved positions before React re-rendered left `openRef.current.pos` on the NEXT
	// object, and a Size pick on a spark wrote `lg` to the pill beside it (compose-spark-phone.spec.ts:25, #3150-p1). The
	// live open object must be the one this editor opened (its id); otherwise nothing is written.
	const live = React.useCallback((): OpenObject | null => {
		const o = openObject(view.state);
		return o && o.id === openRef.current.id ? o : null;
	}, [view]);
	const onEdit = React.useCallback(
		(edit: unknown) => {
			const o = live();
			return o ? editObject(view, o.pos, edit, kernels, o.src) : false;
		},
		[view, kernels, live],
	);

	const onEditAsText = React.useCallback(() => {
		onClose();
		const o = live();
		if (o) editObjectAsText(view, o.pos);
	}, [onClose, view, live]);

	if (!entry || (!owner && !image && !rawKind)) return null;
	const panel =
		rawKind ? (
			<RawPanel
				kind={rawKind}
				text={open.src}
				onEdit={(text) => {
					const o = live();
					return o ? (rawKind === 'inline-math' ? editInlineMath(view, o.pos, text) : editRawBlock(view, o.pos, text)) : false;
				}}
				onRemove={() => {
					const o = live();
					const removed = o ? removeRaw(view, o.pos) : false;
					if (!removed) return false;
					onClose();
					if (hasFinePointer()) view.focus();
					return true;
				}}
				onDone={close}
			/>
		) : image && imageNode ? (
			<ImagePanel
				fields={{ src: imageNode.attrs.src as string, alt: (imageNode.attrs.alt as string | null) ?? null }}
				onEdit={(edit) => {
					const o = live();
					return o ? editImage(view, o.pos, edit) : false;
				}}
				onRemove={() => {
					const o = live();
					const removed = o ? removeImage(view, o.pos) : false;
					if (!removed) return false;
					onClose();
					if (hasFinePointer()) view.focus();
					return true;
				}}
				onDone={close}
				holdOpen={holdOpen}
				onOpenLibrary={onOpenLibrary}
				placement={(() => {
					const at = placementAt(view.state, livePos());
					return { value: at.placement, canPlace: at.canPlace };
				})()}
				onPlace={(p) => {
					const o = live();
					return o ? placeImage(view, o.pos, p) : false;
				}}
			/>
		) : owner ? (
			<entry.Panel fields={owner.fields} src={open.src} kernels={kernels} slotColors={slotColors} onEdit={onEdit as ObjectPanelProps['onEdit']} onEditAsText={onEditAsText} onDone={close} holdOpen={holdOpen} />
		) : null;
	const kindId = image ? 'image' : (rawKind ?? owner?.kind.id ?? 'pill');

	if (phone) {
		return (
			<PanelSheet open onOpenChange={(o) => !o && !held.current && close()} onEscapeKeyDown={cancelEdit} width="md">
				<PanelHeader icon={KIND_ICON[kindId]} title={entry.title} />
				{/* The sheet's body is the one scroll region on a phone, so a panel's own scroll area stands down here: a pinned
				    preview then pins to the body and stays in view while the author scrolls (owner, 2026-12-08). The body has no
				    top padding, because engines disagree on whether a pinned element sits at the padding edge or the scroll edge;
				    the panel inside takes that room instead, so its first row still clears the header. */}
				<PanelBody className="pt-0 [&>*]:pt-4 [&_.overflow-y-auto]:overflow-visible">{panel}</PanelBody>
			</PanelSheet>
		);
	}
	return (
		<Popover open onOpenChange={(o) => !o && !held.current && close()}>
			<PopoverAnchor virtualRef={anchorRef} />
			<PopoverContent
				ref={boxRef}
				align="start"
				collisionPadding={8}
				hideWhenDetached
				aria-label={entry.title}
				className="flex w-[min(21rem,90vw)] flex-col overflow-hidden max-h-[max(220px,calc(var(--radix-popover-content-available-height)-12px))]"
				onOpenAutoFocus={(e) => e.preventDefault()}
				onEscapeKeyDown={cancelEdit}
			>
				{panel}
			</PopoverContent>
		</Popover>
	);
}

export default InlineObjectEditorHost;
