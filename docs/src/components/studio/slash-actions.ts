// THE CHAT'S `/` ACTIONS — pure. Anything typed that starts with `/` is an action, not a message (owner, 2026-12-15).
// The menu (SlashMenu.tsx) lists them from ONE registry, studio-commands.ts: the Studio's own verbs (run at once) and
// the prompt actions (fill the box, never send). `//` sends a literal `/`; Esc dismisses the menu so Enter sends the
// text as typed. No word in a message is ever guessed into an action.

import { COMMAND_DESCRIPTIONS, PROMPT_ACTIONS, SLASH_NAMES, type StudioCommand } from './studio-commands';

export type SlashItem =
	| { kind: 'prompt'; slash: string; label: string; description: string; keywords: readonly string[]; prompt: string }
	| { kind: 'command'; slash: string; label: string; description: string; keywords: readonly string[]; command: StudioCommand };

/** Every action the menu offers right now: the prompt actions, then the Studio's commands in their list order (a command
 *  the Studio leaves out while it would do nothing is left out here too). */
export function slashItems(commands: readonly StudioCommand[]): SlashItem[] {
	return [
		...PROMPT_ACTIONS.map((p): SlashItem => ({ kind: 'prompt', slash: p.slash, label: p.label, description: p.prompt, keywords: [], prompt: p.prompt })),
		...commands.map((c): SlashItem => ({ kind: 'command', slash: SLASH_NAMES[c.id], label: c.label, description: COMMAND_DESCRIPTIONS[c.id], keywords: c.keywords ?? [], command: c })),
	];
}

/** The menu's filter while the box holds `/word` and no space yet; null when the menu should be shut. */
export function slashQuery(input: string): string | null {
	const m = /^\/([\w-]*)$/.exec(input);
	return m ? (m[1] ?? '').toLowerCase() : null;
}

/** How well an item answers the query: lower is better, null drops it. The name first, then the row's words. */
function rank(item: SlashItem, q: string): number | null {
	if (item.slash === q) return 0;
	if (item.slash.startsWith(q)) return 1;
	if (item.slash.split('-').some((w) => w.startsWith(q))) return 2;
	const words = [item.label, ...item.keywords].join(' ').toLowerCase().split(/[^a-z0-9]+/);
	return words.some((w) => w.startsWith(q)) ? 3 : null;
}

/**
 * The items that match, best first; ties keep the registry's order. An empty query lists everything. The menu shows
 * the two kinds as two groups, so the result is grouped too, the group with the best match first: the order the list
 * shows is the order the arrow keys walk, and the top row is the one Enter picks.
 */
export function matchSlash(items: readonly SlashItem[], query: string): SlashItem[] {
	const q = query.toLowerCase();
	if (!q) return [...items];
	const ranked = items
		.map((item, i) => ({ item, i, r: rank(item, q) }))
		.filter((x): x is { item: SlashItem; i: number; r: number } => x.r !== null)
		.sort((a, b) => a.r - b.r || a.i - b.i)
		.map((x) => x.item);
	const first = ranked[0]?.kind;
	return [...ranked.filter((x) => x.kind === first), ...ranked.filter((x) => x.kind !== first)];
}

export type SlashSend =
	/** A message for the model, as it should be sent (`//x` arrives as `/x`). */
	| { kind: 'send'; text: string }
	/** An action by its exact name, and any text after it (`/feedback the export is broken`). */
	| { kind: 'run'; item: SlashItem; rest: string }
	/** Starts with `/` but names no action: nothing is sent. */
	| { kind: 'unknown'; name: string };

/** What sending `text` (already trimmed) means. */
export function resolveSlash(text: string, items: readonly SlashItem[]): SlashSend {
	if (text.startsWith('//')) return { kind: 'send', text: text.slice(1) };
	if (!text.startsWith('/')) return { kind: 'send', text };
	const m = /^\/(\S*)(?:\s+([\s\S]*))?$/.exec(text);
	const name = (m?.[1] ?? '').toLowerCase();
	const item = items.find((x) => x.slash === name);
	return item ? { kind: 'run', item, rest: (m?.[2] ?? '').trim() } : { kind: 'unknown', name };
}

/** The box after a prompt action: its instruction, then whatever the person had typed after the name. */
export function promptFill(prompt: string, rest: string): string {
	return rest ? `${prompt} ${rest}` : prompt;
}
