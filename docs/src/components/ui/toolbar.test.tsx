import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Toolbar, ToolbarSpacer } from './toolbar';

// ui-kit inbox round 1, fix 7: a toolbar had no way to push its groups apart, so the agent wrote a `flex-1` div.
describe('ToolbarSpacer', () => {
	it('takes the leftover space and hides from assistive tech', () => {
		const { container } = render(
			<Toolbar>
				<button type="button">Archive</button>
				<ToolbarSpacer />
				<button type="button">Settings</button>
			</Toolbar>,
		);
		const spacer = container.querySelector('[data-slot="toolbar-spacer"]');
		expect(spacer?.className).toContain('flex-1');
		expect(spacer?.getAttribute('aria-hidden')).toBe('true');
	});
});
