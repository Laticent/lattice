// The slide a pane gallery was opened on, after a co-editor changed the deck.
import { act, fireEvent, render } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notify } from '@/lib/notify';
import { type ComposeHandle, ComposeView, type PaneRequest } from './ComposeView';

vi.mock('@/lib/notify', async (load) => ({ ...(await load<typeof import('@/lib/notify')>()), notify: vi.fn() }));
afterEach(() => vi.mocked(notify).mockClear());

const pane = (name: string) => `<!-- @meta{layout=columns} -->\n\n## ${name}\n\n### Left\n\n- A point\n- Another point\n\n### Right\n\n- A point\n- Another point`;
const deckOf = (...slides: string[]) => slides.join('\n\n---\n\n');
const TWO = pane('Two');
const EDITED = TWO.replace('A point', 'Edited');

/** Opens the gallery on slide 2 of `decks[0]`, shows the later decks one by one, then picks. The slides that took the pick. */
function pickAfter(...decks: string[]): number[] {
	const ref = React.createRef<ComposeHandle>();
	let req: PaneRequest | undefined;
	let out = '';
	const view = (source: string) => <ComposeView ref={ref} source={source} onChange={(next) => { out = next; }} onOpenPanePicker={(r) => { req = r; }} />;
	const { container, rerender } = render(view(decks[0]));
	fireEvent.click(container.querySelectorAll('.cs-slide')[1].querySelector('.cs-pane-bar button') as HTMLElement);
	for (const next of decks.slice(1)) {
		rerender(view(next));
	}
	if (!req) throw new Error('the gallery did not open');
	const asked = req;
	act(() => { ref.current?.applyPane(asked, { cls: 'cards-stack', modifiers: [], skeleton: null }); });
	return out.split('\n\n---\n\n').flatMap((s, i) => (s.includes('cards-stack') ? [i] : []));
}

describe('a pick in the pane gallery, after a co-editor changed the deck', () => {
	it.each([
		['with nothing changed', 1, [deckOf('# One', TWO, '# Three')]],
		['after a slide was added above', 2, [deckOf('# One', TWO, '# Three'), deckOf('# New', '# One', TWO, '# Three')]],
		['after its slide moved to first', 0, [deckOf('# One', TWO, '# Three'), deckOf(TWO, '# One', '# Three')]],
		['after its slide was edited', 1, [deckOf('# One', TWO, '# Three'), deckOf('# One', EDITED, '# Three')]],
		['after its slide was edited beside one that read the same', 1, [deckOf('# One', TWO, TWO), deckOf('# One', EDITED, TWO)]],
	])('goes to its slide %s', (_, at, decks) => {
		expect(pickAfter(...decks)).toEqual([at]);
		expect(notify).not.toHaveBeenCalled();
	});

	// Fails today: #4735. The fix turns `it.fails` into `it`.
	it.fails('goes to its slide after its slide was copied, then edited', () => {
		expect(pickAfter(deckOf('# One', TWO, '# Three'), deckOf('# One', TWO, TWO, '# Three'), deckOf('# One', EDITED, TWO, '# Three'))).toEqual([1]);
	});

	it.each([
		['deleted', [deckOf('# One', TWO, pane('Three')), deckOf('# One', pane('Three'))]],
		['deleted, and the next one edited', [deckOf('# One', TWO, pane('Three')), deckOf('# One', pane('Three')), deckOf('# One', pane('Three, edited'))]],
	])('changes nothing and says so when its slide was %s', (_, decks) => {
		expect(pickAfter(...decks)).toEqual([]);
		expect(notify).toHaveBeenCalledWith(expect.stringMatching(/clashed/), { tone: 'error' });
	});
});
