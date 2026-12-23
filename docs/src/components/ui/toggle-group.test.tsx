import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ToggleGroup, ToggleGroupItem } from './toggle-group';

// ui-kit inbox round 1, fix 4: segments were 26px tall on WebKit's iPhone, under the 44px touch target, and an item's
// height followed the host page's line height. jsdom applies no Tailwind, so the classes are pinned here; the sizes are
// measured in Chromium and WebKit's iPhone profile in the PR's outside-app evidence (#4421, proof plan row 8).
describe('ToggleGroupItem', () => {
	it('plain adds no size of its own: its caller sizes it', () => {
		render(
			<ToggleGroup type="single">
				<ToggleGroupItem value="all">All</ToggleGroupItem>
			</ToggleGroup>,
		);
		const cls = screen.getByRole('radio', { name: 'All' }).className;
		expect(cls).not.toContain('leading-');
		expect(cls).not.toContain('min-h');
	});

	for (const variant of ['segment', 'chip'] as const) {
		it(`${variant}: states its own line height and is 44px tall on a coarse pointer`, () => {
			render(
				<ToggleGroup type="single" variant={variant}>
					<ToggleGroupItem variant={variant} value="all">All</ToggleGroupItem>
				</ToggleGroup>,
			);
			const cls = screen.getByRole('radio', { name: 'All' }).className;
			expect(cls).toContain('leading-[1.6]');
			expect(cls).toContain('pointer-coarse:min-h-11');
		});
	}
});
