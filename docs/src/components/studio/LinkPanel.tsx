// THE LINK PANEL — a link's address, edited by pointing at it.
//
// Opens three ways, all through ComposeView's one `linkEdit` state: a click on a link in the text (the panel shows the address
// and leaves the caret where the click put it, so the words stay editable in place), the selection bar's Link button (the
// address field takes focus), and Insert → Link (a placeholder word is written and selected; the field takes focus). There is
// no Mod-K: the Studio's command palette owns it.
// Every write goes through lib/compose/link-commands.ts, which refuses an address a slide cannot carry and says why.
//
// LIVE (Pentimento §3-4): the address is written as you type, whenever it is one a slide can carry. Done, Enter or a tap
// outside keeps it; Escape takes back everything the panel wrote as one step, and the toast offers Undo
// (panel-session.ts). An address a slide cannot carry is never written, and Done says why.
//
// Lazy: ComposeView loads this with React.lazy, as it does the inline object editor, so none of it is in the Studio's startup
// JavaScript. Design: engineering/decisions/2026-10-29-compose-links-markers-insert.md.

import { ExternalLink, Link2Off } from 'lucide-react';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { isOpenableHref, linkAt, linkBlocker, normalizeHref, removeLink, setLink } from '@/lib/compose/link-commands';
import { hasFinePointer } from '@/lib/use-breakpoint';
import { type BeginPanelSession, usePanelSession } from './panel-session';

/** What ComposeView has open: the text range the link covers (or will cover), and whether the field takes focus. */
export interface LinkEdit {
	/** A fresh id per opening, so a second opening on the same range remounts the panel with a clean draft. */
	id: number;
	from: number;
	to: number;
	focus: boolean;
}

export interface LinkPanelProps {
	view: EditorView;
	edit: LinkEdit;
	onClose: () => void;
	/** The panel's edit session (panel-session.ts). */
	beginSession?: BeginPanelSession;
}

/** The link the range covers, read from the document as it stands now. */
function linkOf(view: EditorView, from: number, to: number) {
	const at = linkAt(view.state.doc, Math.min(from + 1, to));
	return at && at.from <= from && at.to >= to ? at : null;
}

export default function LinkPanel({ view, edit, onClose, beginSession }: LinkPanelProps) {
	const existing = linkOf(view, edit.from, edit.to);
	const [draft, setDraft] = React.useState(existing?.href ?? '');
	const [refused, setRefused] = React.useState<string | null>(null);
	const inputRef = React.useRef<HTMLInputElement>(null);
	const id = React.useId();
	// Any close the panel did not do itself is a tap outside: Compose unmounts the panel when the caret leaves the link
	// (a click on other text). Declared BEFORE the session, so this cleanup runs first and can still take back a draft
	// Done would refuse, before the session's own unmount keeps it. A remount in the same task (StrictMode) is not a close.
	const leaveRef = React.useRef<() => void>(() => {});
	const mounted = React.useRef(false);
	React.useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			queueMicrotask(() => {
				if (!mounted.current) leaveRef.current();
			});
		};
	}, []);
	const session = usePanelSession(beginSession, 'Link edit');
	// ComposeView maps the range through every change while the panel is open; the anchor reads the latest.
	const editRef = React.useRef(edit);
	editRef.current = edit;

	// The anchor re-measures the range on every call, so the panel follows the text when the deck scrolls.
	const anchorRef = React.useRef({
		getBoundingClientRect: (): DOMRect => {
			if (view.isDestroyed) return new DOMRect();
			const size = view.state.doc.content.size;
			try {
				const { from, to } = editRef.current;
				const a = view.coordsAtPos(Math.min(from, size));
				const b = view.coordsAtPos(Math.min(to, size), -1);
				// A link that wraps onto a second line anchors on its first line.
				const right = b.top === a.top ? b.right : a.right;
				return new DOMRect(a.left, a.top, Math.max(1, right - a.left), a.bottom - a.top);
			} catch {
				return new DOMRect();
			}
		},
		contextElement: view.dom as Element,
	});

	// Once the panel has closed one way (Done, Escape, Remove), the others do nothing: returning focus to the text after
	// Escape reads to the popover as focus leaving it, and a second close then wrote the cancelled draft back.
	const closed = React.useRef(false);
	const back = () => {
		closed.current = true;
		onClose();
		if (hasFinePointer()) view.focus();
	};

	/** Write `address` to the range now, or say why not. True when the deck holds it (written, or already there). */
	const write = (address: string, quiet: boolean): boolean => {
		const current = linkOf(view, editRef.current.from, editRef.current.to);
		if (current && address.trim() === current.href) return true; // never re-judge an address the deck already holds
		// An empty address is no link: the words stay, plain.
		if (!address.trim()) return !current || removeLink(current)(view.state, view.dispatch);
		const norm = normalizeHref(address);
		if ('error' in norm) {
			if (!quiet) setRefused(norm.error);
			return false;
		}
		const { doc } = view.state;
		const from = Math.min(editRef.current.from, doc.content.size);
		const to = Math.min(editRef.current.to, doc.content.size);
		view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, from, to)));
		const why = linkBlocker(view.state);
		if (why) {
			if (!quiet) setRefused(why);
			return false;
		}
		if (!setLink(norm.href, linkOf(view, from, to))(view.state, view.dispatch)) {
			if (!quiet) setRefused('This link cannot be written here. Edit this slide in Source.');
			return false;
		}
		return true;
	};

	/** Keep what is written and close, with the caret after the link so the next keystroke does not extend it. */
	const keep = () => {
		const { doc } = view.state;
		const at = linkOf(view, editRef.current.from, editRef.current.to);
		const end = at ? at.to : Math.min(editRef.current.to, doc.content.size);
		view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, end)));
		session.done();
	};

	/** Done or Enter: an address the slide cannot carry is refused, with the reason, and the panel stays open. */
	const apply = () => {
		if (!write(draft, false)) return;
		keep();
		back();
	};

	/** A tap outside keeps, like Done. But a draft Done would refuse is not left half-written in the deck (typing
	 *  `javascript:x` writes `javascript` on the way): the panel's writes are taken back instead, with Undo on the note. */
	const leave = () => {
		if (closed.current) return;
		closed.current = true;
		// The caret stays where the author put it: a click on other text is where they mean to type next. So nothing here
		// moves the selection. A valid draft is already written (live); an empty one removes the link; one Done would
		// refuse takes the panel's writes back.
		const current = linkOf(view, editRef.current.from, editRef.current.to);
		if (!draft.trim()) {
			if (current) removeLink(current)(view.state, view.dispatch);
			session.done();
		} else if ((current && draft.trim() === current.href) || !('error' in normalizeHref(draft))) session.done();
		else session.cancel();
		if (mounted.current) onClose();
	};
	leaveRef.current = leave;

	/** Escape: take back what the panel wrote (one step; the toast offers Undo), and close. */
	const cancel = () => {
		session.cancel();
		back();
	};

	const remove = () => {
		const target = linkOf(view, edit.from, edit.to);
		if (!target || !removeLink(target)(view.state, view.dispatch)) return setRefused('There is no link here to remove.');
		session.done();
		back();
	};

	const openable = existing && isOpenableHref(existing.href);

	return (
		// A tap outside keeps what is written, like Done.
		<Popover
			open
			onOpenChange={(o) => {
				if (!o) leave();
			}}
		>
			<PopoverAnchor virtualRef={anchorRef} />
			<PopoverContent
				align="start"
				collisionPadding={8}
				hideWhenDetached
				data-link-panel=""
				// No height limit: a refused address adds a line, and the panel then flips to the roomier side (ui/popover.tsx).
				className="flex max-h-none w-[min(22rem,86vw)] flex-col gap-2 overflow-visible p-3 text-[13px]"
				onOpenAutoFocus={(e) => {
					e.preventDefault();
					if (edit.focus) inputRef.current?.focus();
				}}
				// A tap on a link in the text is not "outside". On a touch screen Radix judges the tap by its `click`, which arrives
				// after this panel opened on the same tap, so without this the panel closed as it opened (seen on WebKit at phone
				// size). A tap on another link opens the panel there through the click plugin.
				onInteractOutside={(e) => {
					const t = e.target;
					if (t instanceof Element && t.closest('a') && view.dom.contains(t)) e.preventDefault();
				}}
				// Escape cancels and Done keeps; both return to the text. A click elsewhere keeps its own focus.
				onEscapeKeyDown={(e) => {
					e.preventDefault();
					cancel();
				}}
			>
				<label htmlFor={`${id}-href`} className="text-[11px] font-medium text-muted-foreground">
					{existing ? 'Link address' : 'Link to'}
				</label>
				<div className="flex items-center gap-1.5">
					<Input
						ref={inputRef}
						id={`${id}-href`}
						aria-label="Link address"
						placeholder="https://example.com"
						value={draft}
						spellCheck={false}
						autoComplete="off"
						autoCapitalize="off"
						inputMode="url"
						aria-invalid={refused ? true : undefined}
						aria-describedby={refused ? `${id}-why` : undefined}
						onChange={(e) => {
							setDraft(e.target.value);
							setRefused(null);
							write(e.target.value, true);
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								apply();
							}
						}}
						className="h-8 min-w-0 flex-1 font-mono text-[12px]"
					/>
					{openable ? (
						<Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" aria-label="Open link in a new tab" title="Open link in a new tab" onClick={() => window.open(existing.href, '_blank', 'noopener,noreferrer')}>
							<ExternalLink aria-hidden />
						</Button>
					) : null}
				</div>
				{refused ? (
					<p id={`${id}-why`} role="alert" className="text-[12px] text-destructive">
						{refused}
					</p>
				) : null}
				<div className="flex items-center justify-between gap-2 pt-1">
					{existing ? (
						<Button type="button" variant="ghost" size="sm" onClick={remove}>
							<Link2Off aria-hidden />
							Remove link
						</Button>
					) : (
						<span />
					)}
					<Button type="button" size="sm" onClick={apply}>
						Done
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	);
}
