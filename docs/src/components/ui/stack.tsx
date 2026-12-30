import type * as React from 'react';
import { cn } from '@/lib/utils';

// stack.tsx — the one way to space a run of things: a flex column or row with a `gap`.
//
// Why `gap` and never `space-y-*` or a child's own `mt-*`: this site loads no global Preflight, and
// the Studio resets every h1-h3 to `margin: 0` OUTSIDE any layer (pages/studio.astro), which beats a Tailwind margin
// utility. So margin-based spacing silently vanishes under a heading (a Settings heading sat flush
// on the card below it, reported from a real iPhone, 2026-12-12). `gap` is not a margin: no reset,
// global or browser default, can take it away. shadcn ships no layout primitives, so this is ours
// (HARD RULE #15: extend components/ui/, do not hand-roll per panel). Grid and Container take the
// same gap scale from here.
//
// The steps are the spacing scale the panels already use (2.5 alone has 52 uses on the site).
// Literal class names, because Tailwind only generates classes it can read in the source.
const GAP = {
	'0': 'gap-0',
	'0.5': 'gap-0.5',
	'1': 'gap-1',
	'1.5': 'gap-1.5',
	'2': 'gap-2',
	'2.5': 'gap-2.5',
	'3': 'gap-3',
	'4': 'gap-4',
	'6': 'gap-6',
	'8': 'gap-8',
} as const;

export type StackGap = keyof typeof GAP;

/** The gap class for a step of the shared scale. Grid uses it, so the two cannot drift. */
export function gapClass(gap: StackGap): string {
	return GAP[gap];
}

const DIRECTION = { column: 'flex-col', row: 'flex-row' } as const;
const ALIGN = { start: 'items-start', center: 'items-center', end: 'items-end', stretch: 'items-stretch', baseline: 'items-baseline' } as const;
const JUSTIFY = { start: 'justify-start', center: 'justify-center', end: 'justify-end', between: 'justify-between' } as const;

export type StackDirection = keyof typeof DIRECTION;
export type StackAlign = keyof typeof ALIGN;
export type StackJustify = keyof typeof JUSTIFY;

export type StackProps = {
	gap?: StackGap;
	/** `column` (the default) stacks top to bottom; `row` runs side by side, for a label and its control or a row of buttons. */
	direction?: StackDirection;
	/** Cross-axis alignment. Unset, a column stretches its children and a row centers them, the two layouts people want. */
	align?: StackAlign;
	justify?: StackJustify;
	/** Let a row wrap onto more lines when it runs out of width, as a row of chips does on a phone. */
	wrap?: boolean;
	as?: 'div' | 'section' | 'ul' | 'ol' | 'fieldset' | 'nav' | 'header' | 'footer';
	className?: string;
	children?: React.ReactNode;
} & React.HTMLAttributes<HTMLElement>;

/** A stack: children in a column (or a row), `gap` apart. Spread other props onto the element. */
export function Stack({ gap = '2', direction = 'column', align, justify, wrap = false, as: Tag = 'div', className, children, ...rest }: StackProps) {
	const cross = align ?? (direction === 'row' ? 'center' : undefined);
	return (
		<Tag className={cn('flex min-w-0', DIRECTION[direction], GAP[gap], cross && ALIGN[cross], justify && JUSTIFY[justify], wrap && 'flex-wrap', className)} {...rest}>
			{children}
		</Tag>
	);
}
