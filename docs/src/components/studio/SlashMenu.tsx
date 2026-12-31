// THE CHAT'S `/` MENU (owner, 2026-12-15: "Go, as designed"). Typing `/` in the chat box, or pressing the `/` button,
// lists every action: the prompt actions FILL the box and never send; the Studio's verbs run at once. One experience at
// every width. The matching is pure (slash-actions.ts); this file holds the state, the keys and the list.
//
// FOCUS STAYS IN THE TEXTAREA. The list is a `listbox` the field points at with `aria-controls` and
// `aria-activedescendant`, and `aria-autocomplete="list"` says typing filters it. The field keeps its textbox role:
// ARIA in HTML allows no role on a <textarea>, so the `combobox` role (and its `aria-expanded`) is not used. ui/command
// (cmdk) needs its own input, so it does not fit here.

import { Slash, Sparkles } from 'lucide-react';
import * as React from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Tip } from '@/components/ui/tooltip';
import { openFeedback } from '@/lib/feedback-intent';
import { cn } from '@/lib/utils';
import { CHAT_TOOL, CHAT_TOOL_ON } from './chat-bar';
import { CHAT_ICON } from './panel-shells';
import { matchSlash, promptFill, resolveSlash, type SlashItem, slashQuery } from './slash-actions';

type Options = {
	input: string;
	/** The open deck: switching decks clears an Esc dismissal carried by the last deck's draft. */
	deckId: string;
	setInput: (next: string) => void;
	/** Every action available right now; read at each use, so a verb runs with the Studio's current state. */
	getItems: () => SlashItem[];
	field: React.RefObject<HTMLTextAreaElement | null>;
};

/**
 * Write `text` in the field and put the caret at its end, all before the event that asked for it is over. The caret used
 * to move a frame later: on a busy page that frame came after the person had selected the text to replace it, so the
 * selection was dropped and their words landed behind the old ones (slash-menu.spec.ts).
 */
function writeAtEnd(field: React.RefObject<HTMLTextAreaElement | null>, setInput: (next: string) => void, text: string) {
	flushSync(() => setInput(text));
	const el = field.current;
	if (!el) return;
	el.focus();
	el.setSelectionRange(el.value.length, el.value.length);
}

export function useSlashMenu({ input, deckId, setInput, getItems, field }: Options) {
	const listId = React.useId();
	const [focused, setFocused] = React.useState(false);
	// Opened by the button over a draft that is not a `/` name: the list shows everything and the draft is kept.
	const [forced, setForced] = React.useState(false);
	// Esc: the menu stays shut for the `/name` it closed on, so Enter sends it as typed. Another name reopens it.
	const name = /^\/\S*/.exec(input)?.[0] ?? null;
	const [dismissedName, setDismissedName] = React.useState<string | null>(null);
	const dismissed = dismissedName !== null && dismissedName === name;
	// A send named no action (`/xyz more words`): the menu says so instead of sending.
	// EVERY EDIT OF THE TEXT RESETS the highlighted row and the "no such action" note. Each is stored with the EDIT it
	// belongs to (a count of text changes, not the text: an edit away and back would otherwise bring an old note back)
	// and reads as reset once another edit lands, so the reset costs no render. It used to be an effect on `input` that
	// set both back, which rendered the whole chat panel a second time on every keystroke.
	const editRef = React.useRef({ input, n: 0 });
	if (editRef.current.input !== input) editRef.current = { input, n: editRef.current.n + 1 };
	const edit = editRef.current.n;
	const [unknownFor, setUnknownFor] = React.useState<{ edit: number; name: string } | null>(null);
	const unknown = unknownFor?.edit === edit ? unknownFor.name : null;
	const setUnknown = (name: string | null) => setUnknownFor(name === null ? null : { edit, name });
	const [activeFor, setActiveFor] = React.useState({ edit, i: 0 });
	const active = activeFor.edit === edit ? activeFor.i : 0;
	const setActive = (next: number | ((i: number) => number)) => setActiveFor((a) => ({ edit, i: typeof next === 'function' ? next(a.edit === edit ? a.i : 0) : next }));

	const query = slashQuery(input);
	const open = focused && !dismissed && (query !== null || forced || unknown !== null);
	const items = open && unknown === null ? matchSlash(getItems(), query ?? '') : [];
	const current = items[Math.min(active, items.length - 1)];

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new deck starts with the menu's dismissal cleared.
	React.useEffect(() => setDismissedName(null), [deckId]);

	const close = () => {
		setForced(false);
		setUnknown(null);
	};

	/** `overDraft`: picked from the button's menu over a draft, which a Studio verb leaves in the box. */
	const run = (item: SlashItem, rest: string, overDraft = false) => {
		close();
		if (item.kind === 'prompt') {
			writeAtEnd(field, setInput, promptFill(item.prompt, rest));
			return;
		}
		if (!overDraft) setInput('');
		// `/feedback` takes the words after it into the popup (lib/feedback-intent.ts); every other verb runs as is.
		if (item.command.id === 'feedback') openFeedback(rest);
		else item.command.run();
	};

	/** Pick a row: re-read the list so the verb runs with the Studio's state now, not the state at the last render. */
	const pick = (item: SlashItem) => {
		const fresh = getItems().find((x) => x.slash === item.slash) ?? item;
		run(fresh, query === null ? input.trim() : '', query === null);
	};

	const dismiss = () => {
		setDismissedName(name ?? '');
		close();
	};

	// ESC IS THE MENU'S while it is open. The chat's sheet on a tablet or phone is a Radix dialog, which hears Escape on
	// `document` in the capture phase, before React's handler on the field: stopping it there came too late and closed
	// the whole chat. A capture listener on `window` runs first.
	const dismissRef = React.useRef(dismiss);
	dismissRef.current = dismiss;
	React.useEffect(() => {
		if (!open) return;
		const onEsc = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || document.activeElement !== field.current) return;
			e.preventDefault();
			e.stopPropagation();
			dismissRef.current();
		};
		addEventListener('keydown', onEsc, true);
		return () => removeEventListener('keydown', onEsc, true);
	}, [open, field]);

	/** The field's keys while the menu is open. True when the key was the menu's. */
	const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
		// An IME's Enter commits the composition; it must not pick a row.
		if (!open || e.nativeEvent.isComposing) return false;
		const n = items.length;
		if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) {
			e.preventDefault();
			setActive((i) => (Math.min(i, n - 1) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
			return true;
		}
		if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && n)) {
			e.preventDefault();
			if (current) pick(current);
			return true;
		}
		return false;
	};

	/** What sending `text` (trimmed) means: the message to send, or null when it was an action (run, or named none). */
	const resolve = (text: string): string | null => {
		if (dismissed) return text.startsWith('//') ? text.slice(1) : text;
		const r = resolveSlash(text, getItems());
		if (r.kind === 'send') return r.text;
		if (r.kind === 'run') run(r.item, r.rest);
		else {
			setUnknown(r.name);
			field.current?.focus();
		}
		return null;
	};

	const toggle = () => {
		if (open) {
			dismiss();
			if (input === '/') setInput('');
			return;
		}
		setDismissedName(null);
		if (!input.trim()) setInput('/');
		else if (query === null) setForced(true);
		field.current?.focus();
	};

	const fieldProps = {
		...fieldAria(open, listId, current),
		onFocus: () => setFocused(true),
		onBlur: () => {
			setFocused(false);
			setForced(false);
		},
	};

	const menu = open ? <SlashList id={listId} items={items} active={current} query={query} unknown={unknown} onPick={pick} onHover={(i) => setActive(i)} /> : null;

	const button = <SlashButton open={open} listId={listId} onToggle={toggle} />;

	return { open, onKeyDown, resolve, fieldProps, menu, button };
}

/** The field's side of the listbox pattern: which list it drives and which row is current. */
function fieldAria(open: boolean, listId: string, current: SlashItem | undefined) {
	return {
		'aria-autocomplete': 'list' as const,
		'aria-controls': open ? listId : undefined,
		'aria-activedescendant': open && current ? `${listId}-${current.slash}` : undefined,
	};
}

/** The composer bar's `/` button: opens the same menu as typing `/`, at every width. */
function SlashButton({ open, listId, onToggle }: { open: boolean; listId: string; onToggle: () => void }) {
	return (
		<Tip label="Or type / in the box">
			<Button
				variant="ghost"
				size="icon-sm"
				// Keep the caret where it is: the menu filters from the field, and a tap must not close the keyboard.
				onMouseDown={(e) => e.preventDefault()}
				onClick={onToggle}
				aria-label="Actions"
				aria-expanded={open}
				aria-controls={open ? listId : undefined}
				className={cn(CHAT_TOOL, open && CHAT_TOOL_ON)}
			>
				<Slash className={CHAT_ICON} />
			</Button>
		</Tip>
	);
}

const ROW = 'flex min-h-9 w-full cursor-default items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px]';

function SlashList({ id, items, active, query, unknown, onPick, onHover }: { id: string; items: SlashItem[]; active: SlashItem | undefined; query: string | null; unknown: string | null; onPick: (item: SlashItem) => void; onHover: (i: number) => void }) {
	React.useEffect(() => {
		if (!active) return;
		document.getElementById(`${id}-${active.slash}`)?.scrollIntoView({ block: 'nearest' });
	}, [id, active]);
	// The groups in the order the items come (matchSlash puts the best match's group first), so the list reads top to
	// bottom in the order the arrow keys walk.
	const groups = [
		{ kind: 'prompt' as const, title: 'Ask Mastro', hint: 'fills the box' },
		{ kind: 'command' as const, title: 'Studio', hint: 'runs now' },
	];
	if (items[0]?.kind === 'command') groups.reverse();
	const note = unknown !== null ? `No action called /${unknown} is available here.` : items.length ? null : `No action matches /${query ?? ''}.`;
	return (
		<div data-slash-menu="" className="absolute inset-x-2.5 bottom-[calc(100%-4px)] z-30 flex max-h-[min(28rem,55dvh)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg">
			<div id={id} role="listbox" aria-label="Actions" className="min-h-0 flex-1 overflow-y-auto p-1">
				{groups.map((g) => {
					const rows = items.filter((x) => x.kind === g.kind);
					if (!rows.length) return null;
					return (
						// biome-ignore lint/a11y/useSemanticElements: a listbox groups its options with role="group"; a <fieldset> is for form controls.
						<div key={g.kind} role="group" aria-label={`${g.title}, ${g.hint}`}>
							<div aria-hidden="true" className="flex items-baseline gap-1.5 px-2 pb-1 pt-1.5 text-[11.5px] font-medium text-muted-foreground">
								<span>{g.title}</span>
								<span className="font-normal">{g.hint}</span>
							</div>
							{rows.map((item) => {
								const Icon = item.kind === 'command' ? item.command.icon : null;
								const selected = item === active;
								return (
									// biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/useFocusableInteractive: focus stays in the chat box, which walks these options with the arrow keys and names the current one in aria-activedescendant (the ARIA listbox pattern); a click or tap is the pointer path.
									<div
										key={item.slash}
										id={`${id}-${item.slash}`}
										role="option"
										aria-selected={selected}
										onMouseDown={(e) => e.preventDefault()}
										onMouseMove={() => onHover(items.indexOf(item))}
										onClick={() => onPick(item)}
										className={cn(ROW, selected && 'bg-accent text-accent-foreground')}
									>
										<span className="grid size-4 shrink-0 place-items-center text-muted-foreground">{Icon ? <Icon className="size-4" /> : <Sparkles className="size-4" />}</span>
										<span className="shrink-0 font-mono text-[12.5px] text-[var(--accent)]">/{item.slash}</span>
										<span className="min-w-0 truncate">{item.label}</span>
									</div>
								);
							})}
						</div>
					);
				})}
				{note && <p className="px-2 py-2 text-[13px] text-muted-foreground">{note}</p>}
			</div>
			<p className="border-t border-border px-3 py-1.5 text-[11.5px] text-muted-foreground">
				Esc closes the menu. Start with <span className="font-mono">{'//'}</span> to send a message that begins with <span className="font-mono">/</span>.
			</p>
		</div>
	);
}
