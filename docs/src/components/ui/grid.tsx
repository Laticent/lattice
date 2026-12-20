import type * as React from 'react';
import { gapClass, type StackGap } from '@/components/ui/stack';
import { cn } from '@/lib/utils';

// grid.tsx — columns of equal things: a card gallery, a dashboard of tiles, a two-column form.
//
// Two ways to ask for columns. `cols` is a fixed count (1–12), for a layout that is the same at
// every width or that the caller makes responsive with its own `md:grid-cols-*`. `min` is a
// minimum column width: the grid fits as many columns as the width holds, each at least `min`
// wide, and falls to one column on a phone with no breakpoint at all. `min(…, 100%)` keeps a
// column from overflowing a container narrower than `min`.
//
// Spacing is gap from Stack's scale; no margins, no colors (the grid draws nothing).
const COLS = {
	1: 'grid-cols-1',
	2: 'grid-cols-2',
	3: 'grid-cols-3',
	4: 'grid-cols-4',
	5: 'grid-cols-5',
	6: 'grid-cols-6',
	7: 'grid-cols-7',
	8: 'grid-cols-8',
	9: 'grid-cols-9',
	10: 'grid-cols-10',
	11: 'grid-cols-11',
	12: 'grid-cols-12',
} as const;

export type GridCols = keyof typeof COLS;

export type GridProps = {
	/** A fixed column count. Ignored when `min` is set. */
	cols?: GridCols;
	/** A minimum column width, any CSS length (`12rem`, `240px`): as many columns as fit. */
	min?: string;
	gap?: StackGap;
	as?: 'div' | 'section' | 'ul' | 'ol';
	className?: string;
	children?: React.ReactNode;
} & React.HTMLAttributes<HTMLElement>;

/** A grid of equal columns, `gap` apart: `cols` for a fixed count, `min` to fit by width. */
export function Grid({ cols = 1, min, gap = '4', as: Tag = 'div', className, style, children, ...rest }: GridProps) {
	const fit = min ? { gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}, 100%), 1fr))` } : undefined;
	return (
		<Tag className={cn('grid min-w-0', !min && COLS[cols], gapClass(gap), className)} style={fit ? { ...fit, ...style } : style} {...rest}>
			{children}
		</Tag>
	);
}
