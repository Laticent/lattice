import { act, fireEvent, render, screen } from '@testing-library/react';
import { FileText } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandPaletteProps, DeckHit } from './CommandPaletteBody';
import { CommandPaletteBody } from './CommandPaletteBody';

// THE ⌘K LIST STANDS STILL UNDER A PRESS (#4753), and always moves again after it. The browsers' side, the click that got
// lost, is e2e/studio-palette-press.spec.ts. Here: every way a press ends, and a finger's `click`, which comes in a task
// of its own after the release.

const deck = { id: 'd1', title: 'Plan', source: '# Plan' } as unknown as CommandPaletteProps['decks'][number];
const run = vi.fn();
const command = (id: string, label: string) => ({ id, group: 'actions', label, icon: FileText, run }) as unknown as CommandPaletteProps['commands'][number];
const BOTH = [command('shortcuts', 'Keyboard shortcuts'), command('late', 'Keyboard late row')];

// jsdom here has no PointerEvent, so testing-library would send a bare Event with no button.
class Pointer extends MouseEvent {
	pointerType: string;
	pointerId: number;
	constructor(type: string, init: PointerEventInit = {}) {
		super(type, init);
		this.pointerType = init.pointerType ?? '';
		this.pointerId = init.pointerId ?? 1;
	}
}

let answer: (hits: DeckHit[]) => void;
const deckSearch = { search: () => new Promise<DeckHit[]>((r) => { answer = r; }) };
const palette = (commands = BOTH.slice(0, 1)) => (
	<CommandPaletteBody inline open onOpenChange={() => {}} decks={[deck]} deckSearch={deckSearch} palettes={[]} onPickDeck={() => {}} onPalette={() => {}} commands={commands} />
);
const row = () => screen.getByRole('option', { name: /^Keyboard shortcuts/ });
const late = () => screen.queryByRole('option', { name: /^Keyboard late row/ });
const hit = () => document.querySelector('[data-deck-hit]');
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** Press the row, then let a deck match and a command arrive. */
async function pressThenArrive(pointerType: string) {
	const view = render(palette());
	fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Keyboard' } });
	const pressed = row();
	fireEvent.pointerDown(pressed, { button: 0, pointerType });
	await act(async () => answer([{ id: 'd1', line: 'Keyboard' }]));
	view.rerender(palette(BOTH));
	expect(hit()).toBeNull();
	expect(late()).toBeNull();
	return pressed;
}
const arrived = () => !!hit() && !!late();

beforeEach(() => {
	vi.stubGlobal('PointerEvent', Pointer);
	vi.useFakeTimers();
	run.mockClear();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('the ⌘K list under a press', () => {
	it('a mouse: still until the click is delivered, then the late rows show', async () => {
		const pressed = await pressThenArrive('mouse');
		fireEvent.pointerUp(pressed, { pointerType: 'mouse' });
		expect(arrived()).toBe(false);
		fireEvent.click(pressed);
		expect(run).toHaveBeenCalledTimes(1);
		await pass(0);
		expect(arrived()).toBe(true);
	});

	it.each(['touch', 'pen'])('%s: still until its click, which comes later than the release', async (pointerType) => {
		const pressed = await pressThenArrive(pointerType);
		fireEvent.pointerUp(pressed, { pointerType });
		await pass(350);
		expect(arrived()).toBe(false);
		fireEvent.click(pressed);
		await pass(0);
		expect(arrived()).toBe(true);
	});

	it('a finger that never clicks: the late rows show all the same', async () => {
		const pressed = await pressThenArrive('touch');
		fireEvent.pointerUp(pressed, { pointerType: 'touch' });
		await pass(500);
		expect(arrived()).toBe(true);
	});

	it('a second tap is not ended by the first one', async () => {
		const pressed = await pressThenArrive('touch');
		fireEvent.pointerUp(pressed, { pointerType: 'touch' });
		await pass(300);
		fireEvent.pointerDown(pressed, { button: 0, pointerType: 'touch', pointerId: 2 });
		await pass(1000);
		expect(arrived()).toBe(false);
		fireEvent.pointerUp(pressed, { pointerType: 'touch', pointerId: 2 });
		await pass(500);
		expect(arrived()).toBe(true);
	});

	it('another finger lifting ends nothing', async () => {
		await pressThenArrive('touch');
		fireEvent.pointerUp(document.body, { pointerType: 'touch', pointerId: 2 });
		await pass(1000);
		expect(arrived()).toBe(false);
	});

	it.each(['pointercancel', 'contextmenu', 'blur'])('a press that ends in %s, with no release', async (type) => {
		await pressThenArrive('mouse');
		fireEvent(window, type === 'pointercancel' ? new Pointer(type) : new Event(type));
		await pass(0);
		expect(arrived()).toBe(true);
	});

	it('the search field losing focus to the press ends nothing', async () => {
		await pressThenArrive('mouse');
		fireEvent.blur(screen.getByRole('combobox'));
		await pass(1000);
		expect(arrived()).toBe(false);
	});

	it('a command that stops applying during the press does not run, and its row leaves after it', async () => {
		const view = render(palette(BOTH));
		const pressed = screen.getByRole('option', { name: /^Keyboard late row/ });
		fireEvent.pointerDown(pressed, { button: 0, pointerType: 'mouse' });
		view.rerender(palette());
		expect(late()).toBe(pressed);
		fireEvent.pointerUp(pressed, { pointerType: 'mouse' });
		fireEvent.click(pressed);
		expect(run).not.toHaveBeenCalled();
		await pass(0);
		expect(late()).toBeNull();
	});

	it('the right button holds nothing', async () => {
		render(palette());
		fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Keyboard' } });
		fireEvent.pointerDown(row(), { button: 2, pointerType: 'mouse' });
		await act(async () => answer([{ id: 'd1', line: 'Keyboard' }]));
		expect(hit()).not.toBeNull();
	});
});
