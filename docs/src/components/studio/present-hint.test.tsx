import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderNotices } from '@/test/notices';
import { PresentOverlay } from './PresentOverlay';
import { HINT_FADE_MS, HINT_LEAVE_AT_MS } from './present/use-present-hint';

// The first-run gesture cue leaves on its own after a toast's dwell (owner, 2026-12-18),
// but only the USER retires it for good (#1301 review): the X or a navigation writes the
// seen flag; the clock never does, so looking away never loses it forever.
//
// The cue obeys the notices switch, as a toast does: this file is about the cue, so it
// draws it (renderNotices), and one test below puts record mode back to prove it stays off.
renderNotices();
vi.mock('@/components/DeckPreview', () => ({ default: () => <div data-testid="dp" /> }));
vi.mock('./studio-stage', () => ({ buildStageDocument: vi.fn(async () => ({ doc: '', total: 0 })) }));

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };
const slides = ['<!-- @meta{layout=title} -->\n\n# One', '<!-- @meta{layout=kpi} -->\n\n# Two'];
const KEY = 'lattice-present-hint';
const cue = () => screen.queryByText(/Swipe or use/);

afterEach(() => {
	localStorage.clear();
	vi.clearAllMocks();
	vi.useRealTimers();
});

const open = () => render(<PresentOverlay open onClose={() => {}} options={options} slides={slides} />);

describe('Present — the first-run gesture cue', () => {
	it('appears on a first Present, and does NOT mark itself seen merely by appearing', () => {
		open();
		expect(cue()).toBeInTheDocument();
		// The flag is the record of a DISMISSAL. Writing it on show is what made a
		// reload inside the old 5.2s window silently consume the one showing.
		expect(localStorage.getItem(KEY)).toBeNull();
	});

	it('fades out after its fade-in and a full 5 s, without marking itself seen', () => {
		vi.useFakeTimers();
		open();
		act(() => vi.advanceTimersByTime(HINT_LEAVE_AT_MS - 1));
		expect(cue()).toBeInTheDocument();
		act(() => vi.advanceTimersByTime(1));
		// Fading: still in the tree for the fade, marked as leaving.
		expect(document.querySelector('[data-present-hint="leaving"]')).not.toBeNull();
		act(() => vi.advanceTimersByTime(HINT_FADE_MS));
		expect(cue()).not.toBeInTheDocument();
		expect(localStorage.getItem(KEY)).toBeNull();
	});

	it('stays off while notices are recorded (the test switch), seen flag or not', () => {
		(globalThis as { __latticeNotices?: unknown[] }).__latticeNotices = [];
		open();
		expect(cue()).not.toBeInTheDocument();
	});

	it('the dismiss control retires it and persists that', () => {
		open();
		fireEvent.click(screen.getByRole('button', { name: 'Dismiss this tip' }));
		expect(cue()).not.toBeInTheDocument();
		expect(localStorage.getItem(KEY)).toBe('1');
	});

	it('navigating also retires it — a swipe proves the gesture was learned', () => {
		open();
		// Two carry this name — the flanking arrow and the dock's compact control.
		// Either is a real navigation, so drive the first rather than narrowing.
		fireEvent.click(screen.getAllByRole('button', { name: 'Next slide' })[0]);
		expect(cue()).not.toBeInTheDocument();
		expect(localStorage.getItem(KEY)).toBe('1');
	});

	it('never returns once dismissed', () => {
		localStorage.setItem(KEY, '1');
		open();
		expect(cue()).not.toBeInTheDocument();
	});

	it('stays quiet when storage throws, rather than nagging every visit', () => {
		const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
		open();
		expect(cue()).not.toBeInTheDocument();
		spy.mockRestore();
	});
});
