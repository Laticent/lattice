import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ScrollArea } from './scroll-area';

// ui-kit inbox round 1, fix 1: Radix's inline `display: table` wrapper let rows run past the edge, so `truncate` never
// cut. jsdom applies no Tailwind, so the class that overrides it is pinned here; the browser check is in the PR's
// outside-app evidence (#4421, proof plan row 5).
describe('ScrollArea', () => {
	it('makes the viewport\'s wrapper a block, so truncate holds inside it', () => {
		const { container } = render(
			<ScrollArea className="h-24 w-40">
				<p className="truncate">A long subject line that does not fit</p>
			</ScrollArea>,
		);
		const viewport = container.querySelector('[data-slot="scroll-area-viewport"]');
		expect(viewport?.className).toContain('[&>div]:block!');
	});
});
