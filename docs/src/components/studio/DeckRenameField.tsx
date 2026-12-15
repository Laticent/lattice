import * as React from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * RENAME IS AN INLINE FIELD (design/editorial.md §Studio buttons that commit): the deck switcher's title becomes this
 * field, holding the raw title. Enter or a tap elsewhere keeps it, Escape puts the old name back and writes nothing. It was
 * a browser prompt, whose OK named nothing. `onDone(name)` gets the new name, or null when nothing is to be written
 * (Escape, or the name unchanged: a deck with no title would otherwise store its shown name as a label, and say so), and
 * `refocus` when the switcher should take the focus back (Enter, Escape; not a tap elsewhere, which moved it).
 */
export function DeckRenameField({ rename, className, onDone, children }: { rename: { start: string; where: string } | null; className?: string; onDone: (name: string | null, refocus: boolean) => void; children: React.ReactNode }) {
	// Not renaming: the switcher itself.
	if (!rename) return <>{children}</>;
	return <RenameInput start={rename.start} where={rename.where} className={className} onDone={onDone} />;
}

function RenameInput({ start, where, className, onDone }: { start: string; where: string; className?: string; onDone: (name: string | null, refocus: boolean) => void }) {
	const [text, setText] = React.useState(start);
	const done = React.useRef(false);
	const finish = (keep: boolean, refocus: boolean) => {
		if (done.current) return;
		done.current = true;
		onDone(keep && text.trim() !== start.trim() ? text : null, refocus);
	};
	return (
		<Input
			autoFocus
			aria-label="Deck name"
			aria-description={where}
			title={where}
			value={text}
			onFocus={(e) => e.currentTarget.select()}
			onChange={(e) => setText(e.target.value)}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					finish(true, true);
				} else if (e.key === 'Escape') {
					e.preventDefault();
					e.stopPropagation();
					finish(false, true);
				}
			}}
			onBlur={() => finish(true, false)}
			className={cn('min-w-0 max-w-[22rem] flex-[1_1_14rem] px-2.5 text-sm font-semibold', className)}
			data-deck-rename
		/>
	);
}
