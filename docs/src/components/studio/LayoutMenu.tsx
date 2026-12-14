// THE LAYOUT MENU — what Compose's layout button opens: the slide's component, its looks, and the layouts its manifest names
// as near alternatives, each with its "use when" line. Design 6 of the owner's 2026-11-15 round
// (engineering/decisions/2026-11-15-compose-layout-button.md).
//
//   · Choices apply LIVE and the menu stays open: the preview at its top is the author's own slide, drawn by the engine, so a
//     look that changes nothing in Compose's text (`three` → `four`) still shows its result.
//   · Closing it, any way at all, keeps what was chosen. StudioShell then offers one Undo for the whole visit.
//   · A layout that cannot read the slide's text starts from its example instead, and says so: it is its own group, and a pick
//     there asks before it replaces anything.
//   · A slide with no heading shows a Title field (lente §3.4): its record's title, or a guess from its own words marked as one.
//     Typing applies it LIVE, as every other choice here does (owner, 2026-12-14: "let's stick with done"): a short pause
//     after the last key writes it, and Escape in the field puts back what it held at the open. It goes into the slide's
//     record, never drawn. It lived in a row on the
//     slide's top edge in Compose until the owner moved it here (2026-12-13): out of the way, and a blank deck's reserved bar no
//     longer carries its height, so nothing on the page jumps for it.
//   · A box under the button off the phone; the Studio's standard sheet on it (the one height every phone panel shares,
//     components/ui/panel.tsx MOBILE_HEIGHT), with the same preview leading it.
//
// KEPT MOUNTED AFTER THE FIRST OPEN, and only hidden on close (`PersistentSurface`, the add-slide gallery's host). The previews
// are engine frames from a `PreviewPool`, and WebKit never frees a frame's document once the frame is destroyed (preview-pool.tsx
// header: ~11 MB each). A Radix popover and sheet unmount their content on close, so the first build made a fresh pool on every
// open: 6 to 7 new frames per open, measured on the real Studio, which on an iPhone or in Safari would have stranded about 70 MB
// each time. Kept mounted, the pool's frames are re-pointed at the next slide instead (`compose-layout-button.spec.ts` counts them).
//
// Lazy with the shell's other surfaces: mounted on first open.

import { Check, LayoutTemplate } from 'lucide-react';
import * as React from 'react';
import { PanelBody, PanelHeader, PanelSheet } from '@/components/ui/panel';
import { PersistentSurface, usePersistentIds } from '@/components/ui/persistent-surface';
import { notify, notifyAction } from '@/lib/notify';
import { cn } from '@/lib/utils';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import { keptModifiers } from '../../lib/compose/slide-layout';
import { getClassTokens, setClassTokens } from '../../lib/slide-directives';
import type { ComposeHandle, LayoutRequest } from './ComposeView';
import { PooledThumbFace, PreviewPool } from './preview-pool';
import type { ComponentEntry } from './SlidePicker';
import { applyVariant, componentLooks, variantActive } from './slide-variants';

/** One layout on offer: its class, how a person reads its name, why to pick it, and the slide as it would draw. */
export type LayoutChoice = { name: string; when: string; sample: string };
/** One look of the current layout: its token ('' is the default look), its label, and whether it is the one in effect. */
export type LayoutLook = { token: string; label: string; on: boolean };
/** A title a close is writing: its words, and the write. */
export type PendingTitle = { title: string; written: Promise<boolean> };
/** The slide's title as the menu reads it (`ComposeHandle.titleOf`): with a heading, the menu shows no field. */
export type LayoutTitle = { heading: boolean; recorded: string; guess: string | null };

export type LayoutMenuProps = {
	open: boolean;
	phone: boolean;
	/** The pill's layout button, which a popover hangs from and focus returns to. */
	anchor: HTMLElement | null;
	slideNumber: number;
	/** The slide as it stands now, with the deck's front matter: the preview at the top. */
	sample: string;
	current: string;
	looks: LayoutLook[];
	keeps: LayoutChoice[];
	fresh: LayoutChoice[];
	preview: { options: SingleSlideOptions; paletteOverride?: string; extraTheme?: { name: string; css: string }; modeOverride?: 'light' | 'dark'; extraCss?: string };
	onLook: (token: string) => void;
	onPick: (name: string, fresh: boolean) => void;
	/** The menu closed. `pending` is a title the author typed and the close is writing (`written` resolves once it lands). */
	onClose: (pending?: PendingTitle) => void;
	/** The slide's title, or null while it is read (or when the menu has none to offer). */
	title?: LayoutTitle | null;
	/** Write a confirmed title into the slide's record; resolves true when it was written. */
	onTitle?: (title: string) => Promise<boolean> | undefined;
};


/** How long the title waits after the last key before it is written: one write per pause, not one per letter. */
const TITLE_PAUSE_MS = 400;

export function LayoutMenu(props: LayoutMenuProps) {
	const { open, phone, anchor } = props;
	// CLOSING KEEPS WHAT WAS CHOSEN, a title the author typed included: the body hands its unsaved, edited words here, and any
	// close writes them first. An untouched guess is not the author's choice and is never written this way.
	const pendingTitle = React.useRef<(() => PendingTitle | undefined) | null>(null);
	const onClose = () => props.onClose(pendingTitle.current?.());
	// The button says whether its menu is open (aria-expanded), as a disclosure does.
	React.useEffect(() => {
		if (!anchor) return;
		anchor.setAttribute('aria-expanded', String(open));
		return () => anchor.setAttribute('aria-expanded', 'false');
	}, [anchor, open]);
	// Focus goes back to the button the moment the menu closes, however it closed: the author was choosing a layout, not
	// typing. Done at the close, not left to the surface's own return after its exit animation, which finds the page's body
	// focused by then (the hidden Done button let go of it) and can land elsewhere.
	const wasOpen = React.useRef(open);
	React.useEffect(() => {
		if (wasOpen.current && !open && anchor?.isConnected) anchor.focus({ preventScroll: true });
		wasOpen.current = open;
	}, [anchor, open]);
	const body = <LayoutMenuBody {...props} onClose={onClose} pendingTitle={pendingTitle} />;
	if (phone) {
		return (
			<PanelSheet persistent open={open} onOpenChange={(o) => !o && onClose()} width="md">
				<PanelHeader icon={<LayoutTemplate />} title={`Layout of slide ${props.slideNumber}`} />
				<PanelBody padded={false}>{body}</PanelBody>
			</PanelSheet>
		);
	}
	return (
		<PersistentSurface
			open={open}
			onOpenChange={(o) => !o && onClose()}
			// A menu, not a page-blocking dialog: no dimming. The backdrop is still there, so a click away closes it.
			overlayClassName="bg-transparent"
			className="fixed left-[var(--lm-left,50%)] top-[var(--lm-top,30%)] z-50 flex max-h-[var(--lm-max,70vh)] w-[min(23rem,92vw)] flex-col overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
		>
			<Placed anchor={anchor} open={open} slideNumber={props.slideNumber}>
				{body}
			</Placed>
		</PersistentSurface>
	);
}

/** Puts the surface's box under the button (above it when there is no room below), and names the dialog. The box is this
 *  element's parent, so the position goes on it as three custom properties its class reads. Measured on each open. */
function Placed({ anchor, open, slideNumber, children }: { anchor: HTMLElement | null; open: boolean; slideNumber: number; children: React.ReactNode }) {
	const ids = usePersistentIds();
	const ref = React.useRef<HTMLDivElement>(null);
	React.useLayoutEffect(() => {
		const box = ref.current?.parentElement;
		if (!open || !anchor || !box) return;
		const a = anchor.getBoundingClientRect();
		const gap = 6;
		const edge = 8;
		const width = Math.min(368, window.innerWidth * 0.92);
		const below = window.innerHeight - a.bottom - gap - edge;
		const above = a.top - gap - edge;
		const down = below >= 320 || below >= above;
		const room = Math.max(220, down ? below : above);
		const left = Math.min(Math.max(edge, a.left + a.width / 2 - width / 2), window.innerWidth - width - edge);
		box.style.setProperty('--lm-left', `${Math.round(left)}px`);
		box.style.setProperty('--lm-max', `${Math.round(room)}px`);
		// Above: the box's top is its bottom edge less its height, which the max height bounds; measured after it is drawn.
		box.style.setProperty('--lm-top', `${Math.round(down ? a.bottom + gap : Math.max(edge, a.top - gap - Math.min(room, box.scrollHeight)))}px`);
	}, [anchor, open]);
	return (
		<div ref={ref} className="flex min-h-0 flex-1 flex-col">
			<h2 id={ids?.titleId} className="sr-only">
				Layout of slide {slideNumber}
			</h2>
			{children}
		</div>
	);
}

function LayoutMenuBody({ open, slideNumber, sample, current, looks, keeps, fresh, preview, onLook, onPick, onClose, title, onTitle, pendingTitle }: LayoutMenuProps & { pendingTitle: React.MutableRefObject<(() => PendingTitle | undefined) | null> }) {
	const [confirm, setConfirm] = React.useState<string | null>(null);
	const titleField = useTitleDraft({ open, title, onTitle, pendingTitle });
	// How many previews the pool has given a frame since this open (`PreviewPool` onSettle), as `data-pool-held` on the menu: the
	// signal a test waits on before it counts frames, instead of a guessed delay.
	const [held, setHeld] = React.useState(0);
	// Kept mounted between opens, so each open starts clean: no question left standing from the last visit.
	const [wasOpen, setWasOpen] = React.useState(open);
	if (wasOpen !== open) {
		setWasOpen(open);
		if (open) {
			setConfirm(null);
			setHeld(0);
		}
	}
	const root = React.useRef<HTMLDivElement>(null);
	// The arrow keys walk every control in order (Home / End jump to the ends), so the menu is one list to a keyboard.
	const onKeyDown = (e: React.KeyboardEvent) => {
		const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight'];
		if (!keys.includes(e.key)) return;
		// In the title field, the caret keys move the caret; Up and Down still walk the menu.
		if ((e.target as HTMLElement).tagName === 'INPUT' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
		const items = [...(root.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? [])];
		const at = items.indexOf(document.activeElement as HTMLElement);
		const inLooks = (document.activeElement as HTMLElement | null)?.hasAttribute('data-look');
		// Left and right move only along the looks, as along a toolbar; elsewhere they are left alone.
		if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !inLooks) return;
		e.preventDefault();
		const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
		const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + step + items.length) % items.length;
		items[next]?.focus();
	};
	// The question takes focus when it appears, so Enter answers it and a screen reader reads it.
	React.useEffect(() => {
		if (confirm) root.current?.querySelector<HTMLElement>('[data-confirm]')?.focus({ preventScroll: true });
	}, [confirm]);
	// Open on the choice in effect, so Enter on arrival changes nothing. A frame late on purpose: the sheet records what held
	// focus when it opened (the layout button) in its own open step, which runs after this effect, and gives focus back to
	// that on close. Focusing a row first made it record the row, and focus fell to the page on close.
	React.useEffect(() => {
		if (!open) return;
		const id = requestAnimationFrame(() => {
			const el = root.current?.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"]') ?? root.current?.querySelector<HTMLElement>('[data-nav]:not(input)');
			el?.focus({ preventScroll: true });
		});
		return () => cancelAnimationFrame(id);
	}, [open]);
	const thumb = (s: string, cls: string) => <PooledThumbFace sample={s} options={preview.options} paletteOverride={preview.paletteOverride} extraTheme={preview.extraTheme} modeOverride={preview.modeOverride} extraCss={preview.extraCss} className={cn('pointer-events-none aspect-video', cls)} />;
	const row = (c: LayoutChoice, isFresh: boolean) => {
		const on = c.name === current;
		return (
			<React.Fragment key={c.name}>
				<button
					type="button"
					// A row that starts from an example asks first (its confirm opens under it), so the example rows are a group of
					// buttons rather than options: a listbox may hold nothing but options.
					{...(isFresh ? {} : { role: 'option', 'aria-selected': on })}
					data-nav=""
					onClick={() => {
						if (on) return;
						if (isFresh) return setConfirm(c.name);
						setConfirm(null);
						onPick(c.name, false);
					}}
					className={cn('grid min-h-[52px] w-full grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-[var(--accent-soft)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)]', on && 'bg-[var(--accent-soft)]')}
				>
					{/* The preview fills its frame: the column is 64px and the frame's 1px border leaves 62px, so a 64px preview lost its right
					    2px to the frame's clip, in every engine (the owner saw it on an iPhone, 2026-12-07). */}
					<span className="block overflow-hidden rounded-[4px] border border-border">{thumb(c.sample, 'w-full')}</span>
					<span className="min-w-0">
						<span className="block truncate font-mono text-[12.5px] font-semibold text-[var(--text-heading)]">{c.name}</span>
						{!!c.when && <span className="block text-[12px] leading-snug text-muted-foreground">{c.when}</span>}
					</span>
					{on ? <Check className="size-4 text-[var(--accent)]" aria-label="Current layout" /> : isFresh ? <span className="whitespace-nowrap text-[11px] text-[var(--accent)]">Replaces text</span> : null}
				</button>
				{confirm === c.name && (
					// biome-ignore lint/a11y/useSemanticElements: a labeled group of two buttons, not a form field set.
					<div role="group" aria-label={`Replace this slide’s text with the ${c.name} example?`} className="flex flex-wrap items-center gap-2 pb-2 pl-[82px] pr-2 text-[12.5px]">
						<span className="basis-full text-muted-foreground">{c.name} cannot read this slide’s text, so it starts from its example. Undo brings your text back.</span>
						<button
							type="button"
							data-nav=""
							data-confirm=""
							className="min-h-11 rounded-lg bg-[var(--accent)] px-3 font-medium text-[var(--on-accent)]"
							onClick={() => {
								setConfirm(null);
								onPick(c.name, true);
							}}
						>
							Replace text
						</button>
						<button type="button" data-nav="" className="min-h-11 rounded-lg border border-border px-3 font-medium" onClick={() => setConfirm(null)}>
							Keep my text
						</button>
					</div>
				)}
			</React.Fragment>
		);
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the key handler only moves focus between the buttons inside.
		<div ref={root} onKeyDown={onKeyDown} data-pool-held={held} className="flex min-h-0 flex-1 flex-col">
			{/* The scroll area holds the pool, not the other way round: the pooled frames sit inside the scroll content and move
			    with the rows (ReshapePicker's shape, preview-pool.tsx). */}
			<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-2 [touch-action:pan-y]">
			<PreviewPool onSettle={(r) => open && setHeld(r.held)}>
				<div className="flex items-center gap-3 px-1 pb-2">
					<span className="block w-[45%] max-w-[180px] shrink-0 overflow-hidden rounded-md border border-border">{thumb(sample, 'w-full')}</span>
					<span className="min-w-0">
						<span className="block font-mono text-[13px] font-semibold text-[var(--text-heading)]">{current}</span>
						<span className="block text-[12px] text-muted-foreground">Slide {slideNumber}</span>
					</span>
				</div>
				{title && !title.heading && (
					<TitleField {...titleField} />
				)}
				{looks.length > 1 && (
					<div className="px-1 pb-2">
						<div id="lm-looks" className="pb-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
							Look
						</div>
						<div role="toolbar" aria-labelledby="lm-looks" className="flex flex-wrap gap-1.5">
							{looks.map((l) => (
								<button
									key={l.token || '__default'}
									type="button"
									data-nav=""
									data-look=""
									aria-pressed={l.on}
									onClick={() => onLook(l.token)}
									className={cn('min-h-11 rounded-lg border px-3 text-[12.5px] font-medium transition-colors', l.on ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-border hover:border-[var(--accent)]')}
								>
									{l.label}
								</button>
							))}
						</div>
					</div>
				)}
				<div id="lm-keeps" className="px-1 pb-1 pt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
					Same text, new layout
				</div>
				<div role="listbox" aria-labelledby="lm-keeps" className="flex flex-col gap-0.5">
					{keeps.map((c) => row(c, false))}
				</div>
				{fresh.length > 0 && (
					<>
						<div id="lm-fresh" className="px-1 pb-1 pt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
							Starts from an example
						</div>
						{/* biome-ignore lint/a11y/useSemanticElements: a labeled list of buttons, not a form field set. */}
						<div role="group" aria-labelledby="lm-fresh" className="flex flex-col gap-0.5 pb-2">
							{fresh.map((c) => row(c, true))}
						</div>
					</>
				)}
			</PreviewPool>
			</div>
			<div className="sticky bottom-0 flex justify-end border-t border-border bg-popover px-3 py-2">
				<button type="button" data-nav="" onClick={() => onClose()} className="min-h-11 rounded-lg bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--on-accent)]">
					Done
				</button>
			</div>
		</div>
	);
}

/** A new request's visit: what the slide was, so the visit can be put back in one step; null when it cannot be read. */
function startVisit(req: LayoutRequest, info: { original: unknown; current: string } | null | undefined, slides: string[]): Visit | null {
	return info ? { req, index: req.slideIndex, original: info.original, start: slides[req.slideIndex] ?? '', startCls: info.current } : null;
}

/** What a visit changed, said once: a title alone is not a new layout. */
function wording(done: { index: number; titled?: string; reshaped?: boolean }, cls: string) {
	const named = done.titled ? `titled “${done.titled}”` : '';
	if (!named) return `Slide ${done.index + 1} is now ${cls}.`;
	return done.reshaped ? `Slide ${done.index + 1} is now ${cls}, ${named}.` : `Slide ${done.index + 1} is ${named}.`;
}

/** One line of the field's words, as the record would hold them. */
const oneLine = (t: string) => t.replace(/\s+/g, ' ').trim();
/** The words a write would put in the record, or '' when there is nothing to write. */
const toWrite = (draft: string, title?: LayoutTitle | null) => {
	const t = oneLine(draft);
	return title && !title.heading && t !== title.recorded ? t : '';
};
/** A new reading refills the field unless the author's own, unwritten words are in it. */
const refills = (edited: boolean, draft: string, title?: LayoutTitle | null) => !edited || (!!title?.recorded && title.recorded === oneLine(draft));

/** What the field shows for a reading: the record's title, else the guess; nothing on a slide with a heading. */
const readingOf = (title?: LayoutTitle | null) => (title && !title.heading ? title.recorded || title.guess || '' : '');

/** LIVE: a pause after the last key writes the words; a close before the pause writes them at once (`pendingTitle`). */
function usePause() {
	const typing = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const stopTyping = () => {
		if (typing.current) clearTimeout(typing.current);
		typing.current = null;
	};
	// Unmounting drops a pending write: the menu stays mounted between opens, and a close writes before it hides.
	React.useEffect(
		() => () => {
			if (typing.current) clearTimeout(typing.current);
		},
		[],
	);
	return { typing, stopTyping };
}

/** The field still shows the slide's guess, untouched. */
const isGuess = (edited: boolean, draft: string, title?: LayoutTitle | null) => !edited && !title?.recorded && !!title?.guess && draft === title.guess;

/** The Title field's state: its words, typed or read, written live after a pause; Escape puts back what it held at the open. */
function useTitleDraft({ open, title, onTitle, pendingTitle }: { open: boolean; title?: LayoutTitle | null; onTitle?: (t: string) => Promise<boolean> | undefined; pendingTitle: React.MutableRefObject<(() => PendingTitle | undefined) | null> }) {
	// The title field's words, and whether the author has typed in it: typing writes them live; an untouched guess is never written.
	const [draft, setDraft] = React.useState('');
	const [edited, setEdited] = React.useState(false);
	const shownTitle = readingOf(title);
	const [titleFrom, setTitleFrom] = React.useState(shownTitle);
	const saveTitle = (): PendingTitle | undefined => {
		const t = toWrite(draft, title);
		if (!t) return undefined;
		const written = onTitle?.(t);
		if (!written) return undefined;
		// Written: the field takes the slide's next reading, whatever the writer made of the words (it may escape some).
		void written.then((ok) => {
			// Only when the field still holds those words and no write waits: a key since then stays the author's.
			if (!ok || typing.current || oneLine(latestDraft.current) !== t) return;
			setEdited(false);
			setTitleFrom('\u0000');
		});
		return { title: t, written };
	};
	const { typing, stopTyping } = usePause();
	const latestDraft = React.useRef(draft);
	latestDraft.current = draft;
	const latestSave = React.useRef(saveTitle);
	latestSave.current = saveTitle;
	const flush = () => {
		stopTyping();
		return saveTitle();
	};
	pendingTitle.current = open && edited ? flush : null;
	// What the field held at the open, and whether this visit wrote a title: Escape in the field puts both back.
	const opened = React.useRef<{ draft: string; recorded: string; wrote: boolean }>({ draft: '', recorded: '', wrote: false });
	const restoreTitle = () => {
		stopTyping();
		const at = opened.current;
		setDraft(at.draft);
		setEdited(false);
		if (at.wrote) {
			at.wrote = false;
			void onTitle?.(at.recorded);
		}
	};
	// A new reading (another slide, a save, a new guess) refills the field, unless the author's own words are in it.
	if (titleFrom !== shownTitle) {
		setTitleFrom(shownTitle);
		if (refills(edited, draft, title)) {
			setDraft(shownTitle);
			setEdited(false);
		}
	}
	// Kept mounted between opens, so each open starts from the slide's reading.
	const [wasOpen, setWasOpen] = React.useState(open);
	if (wasOpen !== open) {
		setWasOpen(open);
		if (open) {
			setDraft(shownTitle);
			setEdited(false);
			opened.current = { draft: shownTitle, recorded: title?.recorded ?? '', wrote: false };
		} else stopTyping();
	}
	// The slide's title is read after the open: until the author types, the field's reading is what Escape puts back.
	if (open && !edited && !opened.current.wrote) opened.current = { draft: shownTitle, recorded: title?.recorded ?? '', wrote: false };
	return {
		draft,
		guess: isGuess(edited, draft, title),
		onDraft: (t: string) => {
			setDraft(t);
			setEdited(true);
			stopTyping();
			typing.current = setTimeout(() => {
				typing.current = null;
				if (latestSave.current()) opened.current.wrote = true;
			}, TITLE_PAUSE_MS);
		},
		onSave: () => {
			if (flush()) opened.current.wrote = true;
		},
		restorable: draft !== opened.current.draft || opened.current.wrote,
		onRestore: restoreTitle,
	};
}

/** The Title field: a slide with no heading names itself here. Save, or Enter, writes it; a guess is tagged until edited. */
function TitleField({ draft, guess, onDraft, onSave, restorable, onRestore }: { draft: string; guess: boolean; onDraft: (t: string) => void; onSave: () => void; restorable: boolean; onRestore: () => void }) {
	// Escape here puts the field back, and only the field; with nothing to put back it closes the menu as anywhere else. The
	// surface hears Escape on the document in its capture phase, so the field claims it earlier, on the window.
	const ref = React.useRef<HTMLInputElement>(null);
	const restore = React.useRef({ restorable, onRestore });
	restore.current = { restorable, onRestore };
	React.useEffect(() => {
		const onEscape = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || e.target !== ref.current || !restore.current.restorable) return;
			e.preventDefault();
			e.stopPropagation();
			restore.current.onRestore();
		};
		window.addEventListener('keydown', onEscape, true);
		return () => window.removeEventListener('keydown', onEscape, true);
	}, []);
	return (
		<div className="px-1 pb-2">
			<label htmlFor="lm-title" className="block pb-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
				Title
			</label>
			<div className="flex items-center gap-1.5">
				<input
					ref={ref}
					id="lm-title"
					type="text"
					data-nav=""
					value={draft}
					placeholder="Name this slide"
					aria-describedby="lm-title-note"
					onChange={(e) => onDraft(e.target.value)}
					onKeyDown={(e) => {
						if (e.key !== 'Enter') return;
						e.preventDefault();
						onSave();
					}}
					className="min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-transparent px-3 text-[13px] font-semibold text-[var(--text-heading)] placeholder:font-medium placeholder:text-muted-foreground focus-visible:border-[var(--accent)] focus-visible:outline-none"
				/>
				{guess && <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">Guess</span>}
			</div>
			<span id="lm-title-note" className="block pt-1 text-[12px] leading-snug text-muted-foreground">
				{guess ? 'A guess from its own words. Type to change it.' : 'Never drawn: it names the slide in the outline, a lens and the chat.'}
			</span>
		</div>
	);
}

// ── THE HOST — everything between Compose's request and the menu, in this lazy chunk rather than the shell ───────────────
// What the menu offers for one slide, what each pick writes (through Compose, `applyLayout`: its own history step, shown at
// once), and the one Undo for the whole visit on close (`restoreLayout`). The family on offer is the one the slide STARTED the
// visit with, so the list does not reshuffle under the author's finger after each pick. It lived in StudioShell first, and put
// 1,179 bytes into the Studio's startup script (docs/route-budget.json); here it loads with the menu.

type Visit = { req: LayoutRequest; index: number; original: unknown; start: string; startCls: string; titled?: string; reshaped?: boolean };

export function LayoutMenuHost({ req, onDone, compose, slides, components, frontMatter, axes, phone, preview }: {
	/** The open request, or null when the menu is closed. */
	req: LayoutRequest | null;
	onDone: () => void;
	compose: React.RefObject<ComposeHandle | null>;
	/** The deck's slides as source chunks, by full-deck index (Compose's index). */
	slides: string[];
	components: ComponentEntry[];
	frontMatter: string;
	/** The vocabulary's exclusive axes: `applyVariant`'s fallback after a component's own. */
	axes: Record<string, readonly string[]>;
	phone: boolean;
	preview: LayoutMenuProps['preview'];
}) {
	const visit = React.useRef<Visit | null>(null);
	const slidesNow = React.useRef(slides);
	slidesNow.current = slides;
	// A new request starts a visit: what the slide was, so the visit can be put back in one step.
	if (req && visit.current?.req !== req) visit.current = startVisit(req, compose.current?.layoutOf(req.slideIndex), slides);
	const v = req ? visit.current : null;
	// Gone between the tap and the open (the slide was deleted or locked): nothing to show.
	React.useEffect(() => {
		if (req && !v) onDone();
	}, [req, v, onDone]);
	const menu = React.useMemo(() => {
		const c = compose.current;
		if (!v || !c) return null;
		const info = c.layoutOf(v.index);
		if (!info) return null;
		const chunk = slides[v.index] ?? '';
		const byName = new Map(components.map((x) => [x.name, x]));
		const current = info.current;
		const start = byName.get(v.startCls);
		const cur = byName.get(current);
		const tokens = getClassTokens(chunk);
		const variants = layoutVariants(cur);
		const variantAxes = cur?.variantAxes ?? [];
		const variantRequires = cur?.variantRequires ?? {};
		// A pane host (`columns`, `rows`) holds panes; it changes only into another host, and a single layout only into a single one.
		const isHost = (n: string) => !!byName.get(n)?.hosts;
		const family = [v.startCls, ...(start?.related ?? []).map((r) => r.name)];
		if (!family.includes(current)) family.splice(1, 0, current);
		// A manifest's `when` is a clause ("row of 2-3 metrics…"); the menu shows it as a line of its own, so it opens on a capital.
		// The slide's own layout says what it is for in the first sentence of its purpose; the rest is advice for authors.
		const sentence = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t);
		const purpose = (t: string) => t.split(/(?<=\.)\s/)[0] ?? '';
		const whenOf = (n: string) => sentence(n === v.startCls ? purpose(start?.purpose ?? '') : (start?.related?.find((r) => r.name === n)?.when ?? byName.get(n)?.purpose ?? ''));
		const keeps: LayoutChoice[] = [];
		const fresh: LayoutChoice[] = [];
		for (const n of family) {
			const e = byName.get(n);
			if (!e || e.bucket === 'local' || isHost(n) !== isHost(current) || keeps.some((k) => k.name === n) || fresh.some((k) => k.name === n)) continue;
			const fit = n === current ? 'keeps' : info.fit(n);
			// A starter Compose could not edit would lock the slide the moment it landed: not offered (the pane gallery's rule).
			if (fit === 'fresh' && !c.starterEditable(e.skeleton)) continue;
			const sample = frontMatter + (fit === 'keeps' ? setClassTokens(chunk, [n, ...keptModifiers(tokens, cur)]) : e.skeleton);
			(fit === 'keeps' ? keeps : fresh).push({ name: n, when: whenOf(n), sample });
		}
		const present = new Set(tokens);
		const looks = componentLooks(variants, axes, variantAxes);
		const anyOn = looks.some((l) => variantActive(present, l.token));
		return { index: v.index, chunk, current, keeps, fresh, looks: looks.map((l) => ({ token: l.token, label: l.label, on: l.token ? variantActive(present, l.token) : !anyOn })), variants, variantAxes, variantRequires, cur };
	}, [v, slides, components, axes, frontMatter, compose]);
	// THE SLIDE'S TITLE, read for the open slide and again whenever its text changes (a new layout changes the guess, a save the record).
	const [title, setTitle] = React.useState<{ index: number; chunk: string; value: LayoutTitle | null } | null>(null);
	const titleKey = menu ? `${menu.index}\u0000${menu.chunk}` : '';
	// biome-ignore lint/correctness/useExhaustiveDependencies: titleKey stands for the slide and its text.
	React.useEffect(() => {
		if (!menu) return;
		const { index, chunk } = menu;
		let live = true;
		void compose.current?.titleOf(index).then((value) => {
			if (live) setTitle({ index, chunk, value });
		});
		return () => {
			live = false;
		};
	}, [titleKey, compose]);
	const onTitle = (t: string) => {
		// The slide the menu is showing, held through a render where Compose cannot read it (as the rows are, below).
		const index = shown.current?.menu.index;
		if (index === undefined) return undefined;
		return compose.current?.setTitle(index, t).then((ok) => {
			if (ok && visit.current?.index === index) visit.current.titled = t;
			return ok;
		});
	};
	// Kept through the close, so the surface runs its own close and keeps its frames: the menu shows the last slide it was open on.
	const shown = React.useRef<{ menu: NonNullable<typeof menu>; anchor: HTMLElement } | null>(null);
	if (menu && req) shown.current = { menu, anchor: req.anchor };
	const onLook = (token: string) => {
		if (!menu) return;
		const next = applyVariant(menu.chunk, token, axes, menu.variants, menu.variantAxes, menu.variantRequires);
		if (visit.current) visit.current.reshaped = true;
		compose.current?.applyLayout(menu.index, { tokens: getClassTokens(next), skeleton: null });
	};
	const onPick = (name: string, starts: boolean) => {
		const target = components.find((x) => x.name === name);
		if (!menu || !target) return;
		const tokens = [name, ...keptModifiers(getClassTokens(menu.chunk), menu.cur)];
		if (visit.current) visit.current.reshaped = true;
		compose.current?.applyLayout(menu.index, { tokens, skeleton: starts ? target.skeleton : null });
	};
	const announce = (said: string, what: 'title' | 'layout', undo: () => boolean) =>
		notifyAction(said, {
			label: 'Undo',
			onClick: () => {
				// Only while the slide is as the menu left it: an Undo here must never take back typing done since.
				if (!undo()) notify(`That slide changed, so the ${what} wasn't undone.`);
			},
		});
	const onClose = (pending?: PendingTitle) => {
		const done = visit.current;
		visit.current = null;
		onDone();
		if (!done) return;
		if (pending) {
			// The close is writing a title the author typed. The deck's slides reach this host on a later render, so read the slide
			// from Compose once the write lands, and hold the Undo to that very slide node: any later edit makes a new one.
			void pending.written.then((ok) => {
				if (ok) done.titled = pending.title;
				const c = compose.current;
				const info = c?.layoutOf(done.index);
				if (!c || !info || (!done.titled && !done.reshaped)) return;
				const node = info.original;
				announce(wording(done, info.current), done.reshaped ? 'layout' : 'title', () => c.layoutOf(done.index)?.original === node && c.restoreLayout(done.index, done.original));
			});
			return;
		}
		const end = slidesNow.current[done.index];
		if (end === undefined || end === done.start) return;
		const cls = getClassTokens(end)[0] ?? 'content';
		announce(wording(done, cls), done.titled && !done.reshaped ? 'title' : 'layout', () => slidesNow.current[done.index] === end && !!compose.current?.restoreLayout(done.index, done.original));
	};

	const s = shown.current;
	if (!s) return null;
	const titleNow = title && title.index === s.menu.index ? title.value : null;
	// Open while there is a request for a slide the menu can show. A render where Compose cannot read the slide for a moment
	// (its view rebuilt, a resync after a save's echo) keeps the menu on the slide it is showing: closing and reopening for
	// that one render would reset the open question under the author's finger (the menu treats each open as a new visit).
	const holding = !!v && s.menu.index === v.index;
	return (
		<LayoutMenu
			open={!!req && (!!menu || holding)}
			phone={phone}
			anchor={s.anchor}
			slideNumber={s.menu.index + 1}
			sample={frontMatter + s.menu.chunk}
			current={s.menu.current}
			looks={s.menu.looks}
			keeps={s.menu.keeps}
			fresh={s.menu.fresh}
			preview={preview}
			onLook={onLook}
			onPick={onPick}
			onClose={onClose}
			title={titleNow}
			onTitle={onTitle}
		/>
	);
}

/** The looks the layout menu offers for a component: its declared variants, less those that are a way of WRITING the slide
 *  rather than a class (cards-grid `numbered` is an ordered list, not a token: its own sample's `_class` leaves it out). */
function layoutVariants(entry: ComponentEntry | undefined): string[] {
	if (!entry) return [];
	const grammar = entry.variantSkeletons ?? [];
	return (entry.variants ?? []).filter((v) => {
		const g = grammar.find((x) => x.name === v);
		return !g || getClassTokens(g.sample).includes(v.split(/\s+/)[0]);
	});
}

export default LayoutMenu;
