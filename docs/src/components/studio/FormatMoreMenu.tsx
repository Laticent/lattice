// THE MORE MENU — the slide toolbar's styles that do not fit a narrow pane.
//
// The pill shows all six styles in one order (ComposeView `REGISTERS`). When the pane is too narrow for them, the pill's
// container queries hide the least used first (`cs-fmt-fold-1` is the below-note, then the key insight, H1 and the
// subtitle; counted over the example decks) and show this menu's button in their place. The CSS decides what is hidden;
// the menu reads it when it opens, so the two can never disagree. A pick clicks the hidden button itself, so there is one
// write path (`applyRegister`) and the dimmed, pressed and named states come from the same button.
//
// A React island, mounted by ComposeView into the active slide's `.cs-fmt-more-slot`, so it is the real shadcn
// DropdownMenu: arrow keys, typeahead, Escape. Focus goes back to the text on close after a tap or click, and to the button after a keyboard open.

import { Check, Ellipsis } from 'lucide-react';
import type { EditorView } from 'prosemirror-view';
import * as React from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

type Folded = { button: HTMLButtonElement; name: string; label: string; glyph: string; disabled: boolean; on: boolean };

/** The style buttons the pill's CSS has hidden in this group, in toolbar order. */
export function foldedStyles(group: Element | null): Folded[] {
	if (!group) return [];
	return [...group.querySelectorAll<HTMLButtonElement>('.cs-fmt-chips > .cs-fmt-btn')]
		.filter((b) => getComputedStyle(b).display === 'none')
		.map((b) => ({ button: b, name: b.getAttribute('aria-label') ?? '', label: b.dataset.label ?? '', glyph: b.textContent ?? '', disabled: b.disabled, on: b.getAttribute('aria-pressed') === 'true' }));
}

export function FormatMoreMenu({ view, slot }: { view: EditorView; slot: HTMLElement }) {
	const [items, setItems] = React.useState<Folded[]>([]);
	// Opened with a pointer, the menu gives focus back to the text, as a style button leaves it; opened from the keyboard, it
	// returns focus to its button, so a keyboard user keeps their place in the toolbar (the menu-button pattern).
	const byPointer = React.useRef(false);
	return (
		<DropdownMenu modal={false} onOpenChange={(open) => open && setItems(foldedStyles(slot.parentElement))}>
			<DropdownMenuTrigger asChild>
				<button type="button" className="cs-pill-btn cs-fmt-more" aria-label="More styles" title="More styles" onMouseDown={(e) => e.preventDefault()} onPointerDown={() => { byPointer.current = true; }} onKeyDown={() => { byPointer.current = false; }}>
					<Ellipsis aria-hidden />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="end"
				sideOffset={6}
				className="w-48"
				onCloseAutoFocus={(e) => {
					if (!byPointer.current) return;
					e.preventDefault();
					view.focus();
				}}
			>
				{items.map((it) => (
					<DropdownMenuItem key={it.name} aria-label={it.name} disabled={it.disabled} onSelect={() => it.button.click()}>
						<span aria-hidden className="w-6 text-center font-mono text-[11px] text-muted-foreground">
							{it.glyph}
						</span>
						<span className="flex-1">{it.label}</span>
						{it.on && <Check aria-hidden />}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
