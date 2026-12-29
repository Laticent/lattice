import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterFirstLayout } from './first-layout';

describe('afterFirstLayout', () => {
	let fire: Array<() => void> = [];
	const install = () => {
		fire = [];
		vi.stubGlobal(
			'ResizeObserver',
			class {
				live = true;
				constructor(cb: () => void) {
					fire.push(() => this.live && cb());
				}
				observe() {}
				disconnect() {
					this.live = false;
				}
			},
		);
	};
	afterEach(() => vi.unstubAllGlobals());
	const el = document.createElement('div');

	it('starts at once for a pane on screen', () => {
		install();
		const start = vi.fn(() => () => {});
		afterFirstLayout(el, true, start);
		expect(start).toHaveBeenCalledTimes(1);
	});

	it('waits for the browser\'s own layout when the pane is hidden, starts once, and passes the stop on', () => {
		install();
		const stop = vi.fn();
		const start = vi.fn(() => stop);
		const end = afterFirstLayout(el, false, start);
		expect(start).not.toHaveBeenCalled();
		fire[0]();
		fire[0]();
		expect(start).toHaveBeenCalledTimes(1);
		end();
		expect(stop).toHaveBeenCalledTimes(1);
	});

	it('never starts once stopped', () => {
		install();
		const start = vi.fn(() => () => {});
		afterFirstLayout(el, false, start)();
		fire[0]();
		expect(start).not.toHaveBeenCalled();
	});
});
