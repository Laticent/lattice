// Another tab's text is in the editor by the time the store has told the shell of it (#4618). A key pressed before a later
// render would be typed on the old text, and the next save would then delete what the other tab typed.
import { render, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { loadStudioPanels } from '@/test/panels';
import { DECKS, deckSource } from './decks';
import StudioShell from './StudioShell';
import { SRC_PREFIX, shelfInternals } from './studio-store';

vi.mock('@/components/DeckPreview', () => ({ default: () => <div data-testid="deck-preview" /> }));
beforeAll(() => loadStudioPanels(), 30_000);
beforeEach(() => localStorage.clear());

it("another tab's text is on screen as soon as it is heard, before the next key", async () => {
	const deck = DECKS.find((d) => d.id === 'q3-board') ?? DECKS[0];
	const text = deckSource(deck);
	localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: deck.id, title: deck.title, builtin: true }]));
	localStorage.setItem(SRC_PREFIX + deck.id, JSON.stringify(text));
	localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'compose' }));
	render(<StudioShell options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} />);
	const editor = () => document.querySelector('.cs-host .ProseMirror')?.textContent ?? '';
	await waitFor(() => expect(editor()).not.toBe(''), { timeout: 20_000 });
	await waitFor(() => expect(shelfInternals.mergedListeners.size).toBeGreaterThan(0), { timeout: 20_000 });
	const heading = /^# (.+)$/m.exec(text)?.[1] ?? '';
	for (const fn of shelfInternals.mergedListeners) fn({ deckId: deck.id, from: text, text: text.replace(heading, `${heading} FROMTHEOTHERTAB`) });
	expect(editor()).toContain('FROMTHEOTHERTAB');
}, 60_000);
