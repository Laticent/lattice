import type { ReactNode } from 'react';
import { CAP, GAP, NAME_HEIGHT, NAME_WIDTH, SYMBOL } from './brand-lockup.generated';

/** A drawing's height rounded up to an even number of px. In a row of even height its middle then falls on a
 *  whole pixel, so the symbol and the name share one middle instead of landing half a pixel apart. Widths and
 *  the gap are whole px too: browsers snap a mask to whole pixels, each its own way. A drawing keeps its
 *  proportions inside its box. */
const even = (px: number) => 2 * Math.ceil(px / 2);

/**
 * The name in the logo's own letters, in the color of the text around it. `cap` is the height of its
 * capital F in px; every other measure follows. The outline is a mask in the shared stylesheet
 * (styles/brand-name.generated.css), so no page and no script carries it. In a row whose inside is an odd
 * number of px tall, like the Studio's bar, give an odd `height`, or Firefox puts the name half a pixel high.
 */
export function BrandName({ cap, height = even((NAME_HEIGHT * cap) / CAP), label, className = '' }: { cap: number; height?: number; label?: string; className?: string }) {
	return <span className={`brand-name ${className}`} style={{ width: Math.round((NAME_WIDTH * cap) / CAP), height }} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />;
}

/**
 * The Feybon logo at the site's small sizes: the small symbol and the name (design/logo/README.md,
 * "Symbol and name together"). The middle of the capital F is the middle of the box, so centering the
 * box in a row centers the logo.
 *
 * The header draws the symbol (HeaderLogo in BrandMark.tsx); every other place on the page points to that drawing.
 * Without a `label` the logo is hidden from screen readers, for a link or a title that already says the name.
 */
export function BrandLockup({ cap, label, className = '', children = <use href="#brand-mark" /> }: { cap: number; label?: string; className?: string; children?: ReactNode }) {
	const size = Math.round((SYMBOL * cap) / CAP);
	return (
		<span className={`brand-lockup ${className}`} style={{ gap: Math.round((GAP * cap) / CAP) }} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
			<svg viewBox="0 0 128 128" width={size} height={even(size)} aria-hidden="true">
				{children}
			</svg>
			<BrandName cap={cap} />
		</span>
	);
}
