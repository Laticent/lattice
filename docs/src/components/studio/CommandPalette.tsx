import { Search } from 'lucide-react';
import * as React from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Kbd } from '@/components/ui/kbd';
import type { CommandPaletteProps } from './CommandPaletteBody';
import { LoadFailedShell } from './load-failed-shell';
import { commandPalettePanel } from './studio-panels';

// CommandPalette.tsx — the ⌘K palette's always-mounted part (#3644). The palette's body (cmdk, the command list,
// the phone sheet) loads on first use, warmed with the Studio's panels after the first slide and on hover or focus
// of the pill. This wrapper keeps what must exist before that: the idle pill the pre-paint skeleton matches, and
// focus returning to it when the field closes. Until the body arrives, an opened inline palette keeps showing the
// pill, so the row never jumps.
const warm = () => void commandPalettePanel.load();

function Rethrow({ error }: { error: unknown }): never {
	throw error;
}

export function CommandPalette(props: CommandPaletteProps) {
	const { inline, open, onOpenChange } = props;
	const state = React.useSyncExternalStore(commandPalettePanel.subscribe, commandPalettePanel.getState, commandPalettePanel.getState);
	const Body = state.status === 'fulfilled' ? state.value : null;
	// A body that failed to load (offline, or a tab left open across a deploy) says so when opened, with the shared
	// chunk-load card and its Reload, instead of leaving ⌘K doing nothing (#3645 review).
	const failed =
		state.status === 'rejected' && open ? (
			<LoadFailedShell open={open} onOpenChange={onOpenChange} title="Search or run">
				<ErrorBoundary label={commandPalettePanel.name}>
					<Rethrow error={state.reason} />
				</ErrorBoundary>
			</LoadFailedShell>
		) : null;
	React.useEffect(() => {
		if (open) warm();
	}, [open]);
	/**
	 * FOCUS COMES BACK TO THE PILL WHEN THE FIELD CLOSES — the one thing the overlays got
	 * for free that a header-resident combobox does not. Radix restores focus to a dialog's
	 * trigger on close; replacing the dialog with an inline field that UNMOUNTS while focused
	 * dropped focus to `<body>` instead. Measured on the real surface: after Escape,
	 * `document.activeElement` was BODY, so Escape-then-Enter did nothing and a screen reader
	 * lost its place in the row. Tab appeared to work only by luck — Chromium resumes from the
	 * removed element's sequential-focus position, which happens to be where the pill
	 * re-renders. APG's combobox pattern asks for Escape to return focus to the combobox, and
	 * the collapsed pill IS the combobox.
	 *
	 * ONLY WHEN FOCUS WAS ORPHANED. The three ways this closes do not want the same answer,
	 * and the condition below distinguishes them without having to be told which happened:
	 *   - Escape             → activeElement is BODY  → reclaim. (measured)
	 *   - outside-click      → activeElement is what you clicked → LEAVE IT. Stealing focus
	 *                          back to the header after a click into the editor would fight
	 *                          the user. (measured: MAIN)
	 *   - ran a command      → BODY for a command that opens nothing → reclaim; a command that
	 *                          opens a dialog has already taken focus → leave it. Same test,
	 *                          both outcomes correct, which is why it keys on where focus IS
	 *                          rather than on why we closed.
	 * `wasOpen` keeps this from firing on mount, where nothing was dismissed and the pill
	 * grabbing focus would steal it from the page on every Studio load.
	 */
	const pillRef = React.useRef<HTMLButtonElement | null>(null);
	const wasOpen = React.useRef(false);
	React.useEffect(() => {
		if (!inline) return;
		if (open) {
			wasOpen.current = true;
			return;
		}
		if (!wasOpen.current) return;
		wasOpen.current = false;
		const a = document.activeElement;
		if (a === null || a === document.body) pillRef.current?.focus();
	}, [inline, open]);

	if (inline) {
		if (!open || !Body) {
			// Tablet launches from the ⋯ menu / ⌘K, so there is nothing to draw when closed —
			// see `idlePill` for the width measurement that forces it. Returning null keeps the
			// tablet row byte-identical to what the SSR skeleton draws.

			// The idle pill, reproduced EXACTLY — `studio-shell-parity` measures this against
			// the skeleton's copy, and `shrink-0 whitespace-nowrap` is the row's contract (the
			// deck switcher is the one item that gives).
			// `aria-expanded={false}` makes this a DISCLOSURE button — "I expand something, and
			// right now I am collapsed" — which is what it is. It is deliberately NOT
			// `role="combobox"`: the combobox is cmdk's input, which carries the role (verified
			// live: `role="combobox"`, `aria-expanded="true"`, populated `aria-controls`, over a
			// `role="listbox"`) once this expands. Two comboboxes in sequence for one control
			// would announce worse, not better. The pair reads as: a button that opens a
			// combobox, and Escape hands focus back here (see the effect above).
			return (
				<>
				<button
					ref={pillRef}
					type="button"
					onClick={() => onOpenChange(true)}
					onPointerEnter={warm}
					onFocus={warm}
					aria-label="Search or run ⌘K, command palette"
					aria-keyshortcuts="Meta+K Control+K"
					data-demo="search"
					aria-expanded={false}
					// `h-8` NOT `py-1.5` — #1687 normalized every header control to one 32px
					// height (`BAR_CONTROL` in chrome-parts.tsx) and the skeleton draws the pill
					// at that height. Padding-derived heights are what the alignment pass removed.
					className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-border bg-card px-2 text-[13px] text-[var(--text-body)] hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))] xl:px-3"
				>
					<Search className="size-4 shrink-0" />
					<span className="hidden xl:inline">Search or run…</span>{' '}
					<Kbd className="ml-2 hidden xl:inline-block">⌘K</Kbd>
				</button>
				{failed}
				</>
			);
		}
	}
	return Body ? <Body {...props} /> : failed;
}
