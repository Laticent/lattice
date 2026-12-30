import { fireEvent, render, screen } from '@testing-library/react';
import { FileText } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LESSONS } from '@/lib/lesson-catalog';
import type { CommandPaletteProps } from './CommandPaletteBody';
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
const show = () =>
	render(
		<CommandPaletteBody
			inline open onOpenChange={() => {}} commands={COMMANDS} lessons={LESSONS} onLesson={(id) => ran(`lesson ${id}`)} decks={[deck]}
			palettes={['indaco', 'onyx']} onPickDeck={(d) => ran(`deck ${d.title}`)} onPalette={(p) => ran(`palette ${p}`)} onResetSplit={() => ran('Reset split')}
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
		['pdf', 'Export as PDF…'], // an action and a lesson that match alike: the action, as written
	])('"%s" still runs what it ran', (typed, expected) => {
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
