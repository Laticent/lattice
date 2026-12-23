// When the lens place rewrite's chunk will not load (a tab whose chunks a deploy replaced, a dropped network), the
// callers that wait on it go on with the places as written after the retries, rather than hold Present and the Stage
// window on a blank slide for good (the #4485 inversion). Its own file: the rewrite is module state.

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/core/lente-places-load.js', async () => await import('./lente-places-load-stub.js'));
let loads = 0;
vi.mock('../../../lib/core/lente-places.mjs', () => {
	loads++;
	throw new Error('chunk gone');
});

import { useLensPlaces } from './lens-places';
import { lensPlacesInstalled } from './lente-places-load-stub.js';

const DECK = '---\nstyle: |\n  section:nth-of-type(3) h1 { color: red; }\n---\n\n# One';

describe('a lens place rewrite that never loads', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('is retried, then the caller goes on with the places as written', async () => {
		const { result } = renderHook(() => useLensPlaces(DECK));
		expect(result.current).toBe(false);
		// Each attempt's rejection settles in a flushed microtask; each wait between attempts is a timer step.
		await act(async () => {
			await vi.runAllTimersAsync();
		});
		expect(result.current).toBe(true);
		expect(lensPlacesInstalled()).toBe(false);
		expect(loads).toBeGreaterThanOrEqual(1);
		expect(console.warn).toHaveBeenCalledTimes(1);
	});
});
