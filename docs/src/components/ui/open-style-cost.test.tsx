import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelSheet } from './panel';

// Two costs of opening any sheet or dialog that nothing on screen shows, held by what the code does and not by a clock
// (engineering/decisions/2026-12-27-studio-open-freezes.md).

describe('the scroll lock', () => {
	it('writes a variable that does not inherit, so <body> is all it restyles', () => {
		// The name the lock really writes: a rename in the package must fail here, not bring the restyle back unseen.
		const { removedBarSizeVariable } = createRequire(path.join(process.cwd(), 'package.json'))('react-remove-scroll-bar/constants') as { removedBarSizeVariable: string };
		const css = readFileSync(path.join(process.cwd(), 'src/components/ui/tokens.css'), 'utf8');
		const rule = css.split(`@property ${removedBarSizeVariable} {`)[1]?.split('}')[0];
		expect(rule).toMatch(/inherits:\s*false/);
	});
});

describe("a sheet's first focus", () => {
	// jsdom has no `checkVisibility`; in a browser each call resolves style on the spot.
	const check = vi.fn(() => true);
	const buttons = ['One', 'Two', 'Three'].map((n) => <button type="button" key={n}>{n}</button>);
	afterEach(() => {
		check.mockClear();
		delete (HTMLElement.prototype as { checkVisibility?: unknown }).checkVisibility;
	});
	const open = (body: React.ReactNode) => {
		Object.defineProperty(HTMLElement.prototype, 'checkVisibility', { configurable: true, value: check });
		render(
			<PanelSheet open onOpenChange={() => {}}>
				{body}
			</PanelSheet>,
		);
	};

	it('looks at no control when the header has no actions to skip', () => {
		open(buttons);
		expect(document.activeElement).toBe(screen.getByText('One'));
		expect(check).not.toHaveBeenCalled();
	});

	it('looks at one control when the header has actions, and skips past them', () => {
		open(
			<>
				<span data-panel-actions="">
					<button type="button">Action</button>
				</span>
				{buttons}
			</>,
		);
		expect(document.activeElement).toBe(screen.getByRole('dialog'));
		expect(check).toHaveBeenCalledTimes(1);
	});
});
