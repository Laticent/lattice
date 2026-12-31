import { act, fireEvent, render, screen } from '@testing-library/react';
import { FileText } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LESSONS } from '@/lib/lesson-catalog';
import type { CommandPaletteProps, DeckHit } from './CommandPaletteBody';
import { CommandPaletteBody } from './CommandPaletteBody';

// THE BEST MATCH IS THE ONE ENTER RUNS (#4806), whichever group it is in, with the shipped lessons. The commands are the
// Studio's own names and keywords for the rows a lesson competes with. In real browsers: e2e/studio-palette-order.spec.ts.

const ran = vi.fn();
const command = (id: string, group: string, label: string, keywords?: string[]) => ({ id, group, label, keywords, icon: FileText, run: () => ran(label) }) as unknown as CommandPaletteProps['commands'][number];
const COMMANDS = [
	command('export-pdf', 'actions', 'Export as PDF…', ['pdf', 'download', 'print']),
	command('shortcuts', 'actions', 'Keyboard shortcuts'),
	command('new-deck', 'deck', 'New deck', ['create', 'blank']),
	command('import-deck', 'deck', 'Import deck…', ['open', 'upload', 'feybon', 'pdf', 'pptx', 'powerpoint', 'markdown']),
];
const deck = { id: 'd1', title: 'Board review', source: '# Plan' } as unknown as CommandPaletteProps['decks'][number];
const show = (deckSearch?: CommandPaletteProps['deckSearch'], decks = [deck]) =>
	render(
		<CommandPaletteBody
			inline open onOpenChange={() => {}} commands={COMMANDS} lessons={LESSONS} onLesson={(id) => ran(`lesson ${id}`)} decks={decks} deckSearch={deckSearch}
			palettes={['indaco', 'onyx', 'shale', 'as-pdf']} onPickDeck={(d) => ran(`deck ${d.title}`)} onPalette={(p) => ran(`palette ${p}`)} onResetSplit={() => ran('Reset split')}
		/>,
	);
const field = () => screen.getByRole('combobox');
const type = (value: string) => fireEvent.change(field(), { target: { value } });
/** What the list holds, top to bottom: each group's name, and a line for each rule. */
const order = () => [...document.querySelectorAll('[cmdk-group-heading], [data-slot="command-separator"]')].map((e) => e.textContent || '—');

afterEach(() => ran.mockClear());

describe('the search runs its best match', () => {
	it.each([
		['New deck', 'New deck'],
		['Import deck', 'Import deck…'],
		['Board review', 'deck Board review'],
		['onyx', 'palette onyx'],
		['Reset split', 'Reset split'],
	])('"%s" typed in full, then Enter', (typed, expected) => {
		show();
		type(typed);
		expect(document.querySelector('[data-selected="true"]')?.textContent).toContain(typed);
		fireEvent.keyDown(field(), { key: 'Enter' });
		expect(ran.mock.calls).toEqual([[expected]]);
	});

	it.each([
		['graph', 'lesson add-chart'],
		['start', 'lesson new-deck'],
		['ony', 'palette onyx'], // letters scattered over a command are no match for a palette's first ones
		['ke', 'Keyboard shortcuts'],
		['sh', 'Keyboard shortcuts'], // a word in a command, and a palette that starts with it: the command
		['shale', 'palette shale'],
		['as pdf', 'palette as-pdf'], // a hyphen typed as a space is still the full name
		['pdf', 'Export as PDF…'], // an action and a lesson that match alike: the action, as written
	])('"%s", then Enter', (typed, expected) => {
		show();
		type(typed);
		fireEvent.keyDown(field(), { key: 'Enter' });
		expect(ran.mock.calls).toEqual([[expected]]);
	});

	it('pasted text runs the best lesson, not the first one written', () => {
		show();
		type('bar');
		fireEvent.keyDown(field(), { key: 'Enter' });
		expect(ran.mock.calls).toEqual([['lesson add-chart']]);
	});

	it('a deck found by its content arrives late, and the row Enter runs is still the one on top', async () => {
		let answer!: (hits: DeckHit[]) => void;
		show({ search: () => new Promise((r) => { answer = r; }) });
		type('churn'); // scattered letters in a lesson; the whole word is only inside the deck
		const top = () => document.querySelector('[cmdk-item]');
		const before = top();
		expect(before?.getAttribute('data-selected')).toBe('true');
		await act(async () => answer([{ id: 'd1', line: 'Churn fell' }]));
		expect(document.querySelector('[data-deck-hit]')).not.toBeNull();
		expect(top()).toBe(before);
		expect(top()?.getAttribute('data-selected')).toBe('true');
	});

	// cmdk picks the new row but reads the id of the one chosen before it. Once an arrow key or the mouse has named that row,
	// nothing changes and nobody looks again.
	it.each([
		['an arrow key', () => fireEvent.keyDown(field(), { key: 'ArrowDown' }), 'a'],
		['the mouse over a row', () => fireEvent.pointerMove(document.querySelectorAll('[cmdk-item]')[1]), 'a'],
	])('after %s, typing names the chosen row to a screen reader', (_, move, letter) => {
		show();
		move();
		type(letter);
		expect(field().getAttribute('aria-activedescendant')).toBe(document.querySelector('[data-selected="true"]')?.id);
	});

	// The index answers "Board" just as the next letter lands. The deck's row used to be replaced by a new one, which was not in
	// the list yet when cmdk chose and the groups were sorted, so Enter ran a command, or nothing.
	it('a deck typed by its title keeps its row when the index answers between two letters', async () => {
		const answers: ((hits: DeckHit[]) => void)[] = [];
		show({ search: () => new Promise((r) => answers.push(r)) } as unknown as CommandPaletteProps['deckSearch']);
		type('Board');
		const row = document.querySelector('[data-deck-id="d1"]');
		await act(async () => {
			answers[0]([{ id: 'd1', line: null } as unknown as DeckHit]);
			await Promise.resolve();
			type('Board r');
		});
		expect(document.querySelector('[data-deck-id="d1"]')).toBe(row);
		expect(row?.getAttribute('data-selected')).toBe('true');
		expect(document.querySelector('[cmdk-item]')).toBe(row);
	});

	// "ARR" is scattered through "Q3 Board Review", and "Board" is a word of it. Either way the index puts that deck first.
	it.each(['ARR', 'bar', 'Board'])('decks the index finds for "%s" are listed in its order', async (q) => {
		const decks = [{ id: 'd2', title: 'Hiring plan' }, { id: 'd1', title: 'Q3 Board Review' }] as CommandPaletteProps['decks'];
		show({ search: async () => [{ id: 'd1', line: null }, { id: 'd2', line: null }] }, decks);
		await act(async () => type(q));
		expect([...document.querySelectorAll('[data-deck-hit]')].map((r) => r.getAttribute('data-deck-id'))).toEqual(['d1', 'd2']);
	});

	it('a cleared search puts every group back, each under its own rule', () => {
		show();
		const written = order();
		expect(written).toEqual(['Actions', '—', 'Learn', '—', 'Layout', '—', 'Switch deck', '—', 'Palette']);
		for (const q of ['New deck', 'onyx', 'chart']) {
			type(q);
			type('');
			expect(order(), `after "${q}"`).toEqual(written);
		}
	});
});
