import type * as React from 'react';
import { cn } from '@/lib/utils';

// container.tsx — a page's content column: centered, capped at a readable width, and never flush
// with a phone's edge.
//
// Centered WITHOUT a margin. An auto side margin is the usual way, and the kit has no margins (they collapse
// and vanish under the site's resets; see stack.tsx). Instead the side padding grows to center the
// content: padding-inline is the larger of the gutter and half the space left over past the cap.
// Percent padding resolves against the parent's width, which is this element's own width, so one
// element does it. The gutter is 16px on a phone and 24px from `md`, which keeps text clear of the
// screen edge and of the rounded corners on a modern phone.
const MAX = {
	sm: '40rem',
	md: '48rem',
	lg: '64rem',
	xl: '80rem',
	prose: '65ch',
	full: '100%',
} as const;

export type ContainerSize = keyof typeof MAX;

export type ContainerProps = {
	/** The content's maximum width: `sm` 40rem, `md` 48rem, `lg` 64rem (default), `xl` 80rem, `prose` 65ch, `full` (gutter only). */
	size?: ContainerSize;
	as?: 'div' | 'main' | 'section' | 'header' | 'footer' | 'article';
	className?: string;
	children?: React.ReactNode;
} & React.HTMLAttributes<HTMLElement>;

/** A centered content column with a phone-safe side gutter. Spread other props onto the element. */
export function Container({ size = 'lg', as: Tag = 'div', className, style, children, ...rest }: ContainerProps) {
	return (
		<Tag
			className={cn('w-full min-w-0 [--container-gutter:1rem] md:[--container-gutter:1.5rem] px-[max(var(--container-gutter),calc((100%-var(--container-max))/2))]', className)}
			style={{ '--container-max': MAX[size], ...style } as React.CSSProperties}
			{...rest}
		>
			{children}
		</Tag>
	);
}
