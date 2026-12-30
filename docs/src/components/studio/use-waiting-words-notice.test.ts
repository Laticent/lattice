import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dismissNotice, notifySticky } from '@/lib/notify';
import { useWaitingWordsNotice } from './use-waiting-words-notice';
import { dropWords, keepWords } from './waiting-words';

vi.mock('@/lib/notify', () => ({ notifySticky: vi.fn(() => 'the notice'), dismissNotice: vi.fn(), notify: vi.fn(), notifyAction: vi.fn() }));

const words = (id: string) => ({ id, field: 'text' as const, text: id, was: '', slide: `# ${id}`, gone: true });

describe('the notice for waiting words', () => {
	afterEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
	});

	it('is one, however many words wait and however they came to, and goes with the last of them', () => {
		renderHook(() => useWaitingWordsNotice('deck', false, () => {}));
		expect(notifySticky).not.toHaveBeenCalled();
		act(() => keepWords('deck', words('one')));
		act(() => { keepWords('deck', words('two')); keepWords('deck', { ...words('three'), field: 'say' }); });
		expect(vi.mocked(notifySticky).mock.calls.map(([text]) => text)).toEqual(['Your words for a moved or deleted slide are kept in Slide settings.']);
		act(() => { dropWords('deck', 'one'); dropWords('deck', 'two'); });
		expect(dismissNotice).not.toHaveBeenCalled();
		act(() => dropWords('deck', 'three'));
		expect(dismissNotice).toHaveBeenCalledTimes(1);
	});
});
