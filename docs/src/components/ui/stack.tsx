import type * as React from 'react';
import { cn } from '@/lib/utils';

// stack.tsx — the one way to space a column of things: a flex column with a `gap`.
//
// Why `gap` and never `space-y-*` or a child's own `mt-*`: this site loads no global Preflight, and
// landing.css resets every h1-h3 to `margin: 0` OUTSIDE any layer, which beats a Tailwind margin
// utility. So margin-based spacing silently vanishes under a heading (a Settings heading sat flush
// on the card below it, reported from a real iPhone, 2026-12-12). `gap` is not a margin: no reset,
// global or browser default, can take it away. shadcn ships no layout primitives, so this is ours
// (HARD RULE #15: extend components/ui/, do not hand-roll per panel).
//
// The steps are the spacing scale the panels already use. Literal class names, because Tailwind
// only generates classes it can read in the source.
const GAP = {
	'0.5': 'gap-0.5',
	'1': 'gap-1',
	'1.5': 'gap-1.5',
	'2': 'gap-2',
	'3': 'gap-3',
	'4': 'gap-4',
	'6': 'gap-6',
} as const;

export type StackGap = keyof typeof GAP;

/** A vertical stack: children in a column, `gap` apart. Spread other props onto the element. */
export function Stack({ gap = '2', as: Tag = 'div', className, children, ...rest }: { gap?: StackGap; as?: 'div' | 'section' | 'ul' | 'ol' | 'fieldset'; className?: string; children?: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
	return (
		<Tag className={cn('flex min-w-0 flex-col', GAP[gap], className)} {...rest}>
			{children}
		</Tag>
	);
}
