// The slide a pane gallery was opened on, after a co-editor changed the deck. The pick follows the slide by its own id in the
// Studio's index: words cannot tell a slide from its copy.
import { act, fireEvent, render } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import { notify } from '@/lib/notify';
import { type ComposeHandle, ComposeView, type PaneRequest } from './ComposeView';

vi.mock('@/lib/notify', async (load) => ({ ...(await load<typeof import('@/lib/notify')>()), notify: vi.fn() }));
afterEach(() => {
	vi.restoreAllMocks();
	vi.mocked(notify).mockClear();
});

const pane = (name: string) => `<!-- @meta{layout=columns} -->\n\n## ${name}\n\n### Left\n\n- A point\n- Another point\n\n### Right\n\n- A point\n- Another point`;
const deckOf = (...slides: string[]) => slides.join('\n\n---\n\n');
const TWO = pane('Two');
const EDITED = TWO.replace('A point', 'Edited');

/** Opens the gallery on slide 2 of `decks[0]`, shows the later decks one by one, then picks. The slides that took the pick. */
function pickAfter(...decks: string[]): number[] {
	return pick(decks);
}
/** `writing`: a note is being written meanwhile, which holds a co-editor's change back in Compose. */
function pick(decks: string[], writing = false, picks = 1): number[] {
	const ref = React.createRef<ComposeHandle>();
	let req: PaneRequest | undefined;
	let out = '';
	let index = buildDeckIndex(decks[0]);
	const view = (source: string) => <ComposeView ref={ref} source={source} deck={index} onChange={(next) => { out = next; }} onOpenPanePicker={(r) => { req = r; }} />;
	const { container, rerender } = render(view(decks[0]));
	fireEvent.click(container.querySelectorAll('.cs-slide')[1].querySelector('.cs-pane-bar button') as HTMLElement);
	if (writing) {
		const panel = document.createElement('div');
		panel.className = 'cs-comment-panel';
		const field = document.createElement('textarea');
		panel.append(field);
		container.querySelector('.cs-slide-gutter, .cs-slide')?.append(panel);
		vi.spyOn(document, 'hasFocus').mockReturnValue(true);
		field.focus();
	}
	for (const next of decks.slice(1)) {
		index = updateDeckIndex(index, next);
		rerender(view(next));
	}
	if (!req) throw new Error('the gallery did not open');
	const asked = req;
	for (let n = 0; n < picks; n++) {
		act(() => { ref.current?.applyPane(asked, { cls: 'cards-stack', modifiers: [], skeleton: null }); });
		if (writing) {
			index = updateDeckIndex(index, out);
			rerender(view(out));
		}
	}
	return out.split('\n\n---\n\n').flatMap((s, i) => (s.includes('cards-stack') ? [i] : []));
}

describe('a pick in the pane gallery, after a co-editor changed the deck', () => {
	it.each([
		['with nothing changed', 1, [deckOf('# One', TWO, '# Three')]],
		['after a slide was added above', 2, [deckOf('# One', TWO, '# Three'), deckOf('# New', '# One', TWO, '# Three')]],
		['after its slide moved to first', 0, [deckOf('# One', TWO, '# Three'), deckOf(TWO, '# One', '# Three')]],
		['after its slide was edited', 1, [deckOf('# One', TWO, '# Three'), deckOf('# One', EDITED, '# Three')]],
		['after its slide was edited beside one that read the same', 1, [deckOf('# One', TWO, TWO), deckOf('# One', EDITED, TWO)]],
		['after its slide was copied, then edited', 1, [deckOf('# One', TWO, '# Three'), deckOf('# One', TWO, TWO, '# Three'), deckOf('# One', EDITED, TWO, '# Three')]],
	])('goes to its slide %s', (_, at, decks) => {
		expect(pickAfter(...decks)).toEqual([at]);
		expect(notify).not.toHaveBeenCalled();
	});

	it.each([
		['deleted', [deckOf('# One', TWO, pane('Three')), deckOf('# One', pane('Three'))]],
		['deleted, and the next one edited', [deckOf('# One', TWO, pane('Three')), deckOf('# One', pane('Three')), deckOf('# One', pane('Three, edited'))]],
	])('changes nothing and says so when its slide was %s', (_, decks) => {
		expect(pickAfter(...decks)).toEqual([]);
		expect(notify).toHaveBeenCalledWith(expect.stringMatching(/clashed/), { tone: 'error' });
	});

	it('goes to its slide while a note is being written, which holds a slide added above back', () => {
		expect(pick([deckOf('# One', TWO, '# Three'), deckOf('# New', '# One', TWO, '# Three')], true)).toEqual([2]);
	});
	it('and so does a second pick, while the change is still held back', () => {
		expect(pick([deckOf('# One', TWO, TWO), deckOf('# New', '# One', TWO, TWO)], true, 2)).toEqual([2]);
	});
});
