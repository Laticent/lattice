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
import { openFeedback } from '@/lib/feedback-intent';
import { cn } from '@/lib/utils';
import { matchSlash, promptFill, resolveSlash, type SlashItem, slashQuery } from './slash-actions';

type Options = {
	input: string;
	setInput: (next: string) => void;
	/** Every action available right now; read at each use, so a verb runs with the Studio's current state. */
	getItems: () => SlashItem[];
	field: React.RefObject<HTMLTextAreaElement | null>;
};

/** Put the caret at the end of the field once React has written the new value. */
function caretToEnd(field: React.RefObject<HTMLTextAreaElement | null>) {
	requestAnimationFrame(() => {
		const el = field.current;
		if (!el) return;
		el.focus();
		el.setSelectionRange(el.value.length, el.value.length);
	});
}

export function useSlashMenu({ input, setInput, getItems, field }: Options) {
	const listId = React.useId();
	const [focused, setFocused] = React.useState(false);
	// Opened by the button over a draft that is not a `/` name: the list shows everything and the draft is kept.
	const [forced, setForced] = React.useState(false);
	// Esc: the menu stays shut for this `/` text, so Enter sends it as typed.
	const [dismissed, setDismissed] = React.useState(false);
	// A send named no action (`/xyz more words`): the menu says so instead of sending.
	const [unknown, setUnknown] = React.useState<string | null>(null);
	const [active, setActive] = React.useState(0);

	const query = slashQuery(input);
	const open = focused && !dismissed && (query !== null || forced || unknown !== null);
	const items = open && unknown === null ? matchSlash(getItems(), query ?? '') : [];
	const current = items[Math.min(active, items.length - 1)];

	// Every edit of the text resets the menu's transient state.
	React.useEffect(() => {
		setActive(0);
		setUnknown(null);
		if (!input.startsWith('/')) setDismissed(false);
	}, [input]);

	const close = () => {
		setForced(false);
		setUnknown(null);
	};

	const run = (item: SlashItem, rest: string) => {
		close();
		if (item.kind === 'prompt') {
			setInput(promptFill(item.prompt, rest));
			caretToEnd(field);
			return;
		}
		setInput('');
		// `/feedback` takes the words after it into the popup (lib/feedback-intent.ts); every other verb runs as is.
		if (item.command.id === 'feedback') openFeedback(rest);
		else item.command.run();
	};

	/** Pick a row: re-read the list so the verb runs with the Studio's state now, not the state at the last render. */
	const pick = (item: SlashItem) => {
		const fresh = getItems().find((x) => x.slash === item.slash) ?? item;
		run(fresh, query === null ? input.trim() : '');
	};

	/** The field's keys while the menu is open. True when the key was the menu's. */
	const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
		if (!open) return false;
		const n = items.length;
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			setDismissed(true);
			close();
			return true;
		}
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
		if (dismissed) return text;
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
			setDismissed(true);
			close();
			if (input === '/') setInput('');
			return;
		}
		setDismissed(false);
		if (!input.trim()) setInput('/');
		else if (query === null) setForced(true);
		field.current?.focus();
	};

	const fieldProps = {
		'aria-autocomplete': 'list' as const,
		'aria-controls': open ? listId : undefined,
		'aria-activedescendant': open && current ? `${listId}-${current.slash}` : undefined,
		onFocus: () => setFocused(true),
		onBlur: () => {
			setFocused(false);
			setForced(false);
		},
	};

	const menu = open ? <SlashList id={listId} items={items} active={current} query={query} unknown={unknown} onPick={pick} onHover={(i) => setActive(i)} /> : null;

	const button = (
		<button
			type="button"
			// Keep the caret where it is: the menu filters from the field, and a tap must not close the keyboard.
			onMouseDown={(e) => e.preventDefault()}
			onClick={toggle}
			aria-label="Actions"
			aria-expanded={open}
			aria-controls={open ? listId : undefined}
			title="Actions: or type / in the box"
			className={cn('grid size-8 shrink-0 place-items-center rounded-lg', open ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-muted-foreground hover:text-foreground')}
		>
			<Slash className="size-3.5" />
		</button>
	);

	return { open, onKeyDown, resolve, fieldProps, menu, button };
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
	const note = unknown !== null ? `No action is called /${unknown}.` : items.length ? null : `No action matches /${query ?? ''}.`;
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
