import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dismissNotice, notifySticky } from '@/lib/notify';
import { useWaitingWordsNotice } from './use-waiting-words-notice';
import { dropWords, keepWords, waitingWords } from './waiting-words';

// Words a page kept aside as it closed (#4929): their author is told when the deck opens, unless they reached their slide.
vi.mock('@/lib/notify', () => ({ notifySticky: vi.fn(() => ({ id: 1 })), dismissNotice: vi.fn() }));
afterEach(() => {
	cleanup();
	localStorage.clear();
	vi.clearAllMocks();
});
const two = '# Two\n\nSecond.';
const words = { id: 'w1', field: 'say' as const, text: 'about two', slide: two, was: '', tab: 'feybon-words-gone-0' };
function Notice({ slides, ready = true, shown = false }: { slides: string[]; ready?: boolean; shown?: boolean }) {
	useWaitingWordsNotice('d', shown, () => {}, slides, ready);
	return null;
}
/** The check of kept words loads its rule first: once that is here, the check has run. */
const settled = () => act(async () => void (await import('./words-arrived')));

describe('useWaitingWordsNotice', () => {
	it('says that words typed before the page closed are kept', async () => {
		keepWords('d', { ...words, id: 'told' });
		render(<Notice slides={['# One', two]} />);
		await waitFor(() => expect(notifySticky).toHaveBeenCalledWith("Words not on your slide yet are waiting in Slide settings.", expect.objectContaining({ label: 'Show' })));
		expect(waitingWords('d')).toHaveLength(1);
	});

	it('says so once, not each time the panel closes, and stops when the words are placed or thrown away', async () => {
		keepWords('d', { ...words, id: 'once' });
		const slides = ['# One', two];
		const view = render(<Notice slides={slides} />);
		await waitFor(() => expect(notifySticky).toHaveBeenCalledTimes(1));
		view.rerender(<Notice slides={slides} shown />);
		expect(dismissNotice).toHaveBeenCalledTimes(1);
		view.rerender(<Notice slides={slides} />);
		await settled();
		expect(notifySticky).toHaveBeenCalledTimes(1);
		act(() => keepWords('d', { ...words, id: 'another' }));
		expect(notifySticky).toHaveBeenCalledTimes(2);
		act(() => {
			dropWords('d', 'once');
			dropWords('d', 'another');
		});
		expect(dismissNotice).toHaveBeenCalledTimes(2);
	});

	it('takes its author to the box', async () => {
		keepWords('d', { ...words, id: 'box' });
		render(<><Notice slides={['# One', two]} /><textarea data-kept-words="box" /></>);
		await waitFor(() => expect(notifySticky).toHaveBeenCalled());
		const show = vi.mocked(notifySticky).mock.calls[0][1] as { onClick: () => void };
		show.onClick();
		await waitFor(() => expect(document.activeElement?.getAttribute('data-kept-words')).toBe('box'));
	});

	it('says nothing, and keeps nothing, when they are on their slide, even if it is edited later', async () => {
		keepWords('d', words);
		const view = render(<Notice slides={[]} ready={false} />);
		await settled();
		expect(waitingWords('d'), 'judged before the deck was here').toHaveLength(1);
		view.rerender(<Notice slides={['# One', `${two}\n\n<!-- @say{about two} -->`]} />);
		await waitFor(() => expect(waitingWords('d')).toEqual([]));
		view.rerender(<Notice slides={['# One', `# Two\n\nEdited.\n\n<!-- @say{about two} -->`]} />);
		await settled();
		expect(notifySticky).not.toHaveBeenCalled();
	});
});
