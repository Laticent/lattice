import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadStudioPanels } from '@/test/panels';

// Every shell render calls `useOpenGate` once per gated overlay, so its calls are the shell's renders.
const shellRenders = vi.hoisted(() => ({ gates: 0 }));
const transitions = vi.hoisted(() => ({ count: 0, held: null as (() => void)[] | null }));
vi.mock('react', async (load) => {
	const real = await load<typeof import('react')>();
	return { ...real, startTransition: (fn: () => void) => { transitions.count++; if (transitions.held) transitions.held.push(fn); else real.startTransition(fn); } };
});
vi.mock('./open-gate', async (load) => {
	const real = await load<typeof import('./open-gate')>();
	return { ...real, useOpenGate: () => { shellRenders.gates++; return real.useOpenGate(); } };
});
vi.mock('@/components/DeckPreview', () => ({ default: () => <div data-testid="deck-preview" /> }));

const { createOpenGate, Gate, useGateChange, WhenShut } = await import('./open-gate');
const { default: StudioShell } = await import('./StudioShell');

describe('open-gate', () => {
	it('mounts its overlay at the first open and keeps it after the close', () => {
		const gate = createOpenGate();
		render(<Gate of={gate}>{(open) => <p>{open ? 'open' : 'shut'}</p>}</Gate>);
		expect(screen.queryByText(/open|shut/)).toBeNull();
		act(() => gate.set(true));
		expect(screen.getByText('open')).toBeTruthy();
		act(() => gate.set((was) => !was));
		expect(screen.getByText('shut')).toBeTruthy();
	});

	it('shows an open that came before it mounted', () => {
		const gate = createOpenGate();
		gate.set(true);
		render(<Gate of={gate}>{(open) => <p>{open ? 'open' : 'shut'}</p>}</Gate>);
		expect(screen.getByText('open')).toBeTruthy();
	});

	it('gives an open overlay the props of the newest render of its owner', () => {
		const gate = createOpenGate();
		const Owner = ({ title }: { title: string }) => <Gate of={gate}>{() => <p>{title}</p>}</Gate>;
		const { rerender } = render(<Owner title="one" />);
		act(() => gate.set(true));
		rerender(<Owner title="two" />);
		expect(screen.getByText('two')).toBeTruthy();
	});

	it('tells useGateChange of each change once, without rendering its owner', () => {
		const gate = createOpenGate();
		const seen: boolean[] = [];
		let renders = 0;
		const Owner = () => {
			renders++;
			useGateChange(gate, (open) => seen.push(open));
			return null;
		};
		render(<Owner />);
		act(() => { gate.set(true); gate.set(true); gate.set(false); });
		expect(seen).toEqual([true, false]);
		expect(renders).toBe(1);
	});
});

describe('WhenShut', () => {
	it('waits for the last gate, and sees a tap that shuts one overlay and opens another as one change', () => {
		const [a, b] = [createOpenGate(), createOpenGate()];
		const gates = [a, b];
		const onShut = vi.fn();
		a.set(true);
		render(<WhenShut gates={gates} onShut={onShut} />);
		act(() => { a.set(false); b.set(true); });
		expect(onShut).not.toHaveBeenCalled();
		act(() => b.set(false));
		expect(onShut).toHaveBeenCalledTimes(1);
	});

	it('fires at once when nothing is open', () => {
		const onShut = vi.fn();
		render(<WhenShut gates={[createOpenGate()]} onShut={onShut} />);
		expect(onShut).toHaveBeenCalledTimes(1);
	});
});

describe('opening a sheet that covers the Studio does not render the Studio', () => {
	beforeAll(() => loadStudioPanels(), 30_000);
	beforeEach(() => {
		localStorage.clear();
		localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'q3-board', title: 'Q3 Board Review', builtin: true }]));
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, onboarded: true, editMode: 'source' }));
	});

	const settledStudio = async () => {
		const studio = <StudioShell options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} />;
		const { rerender } = render(studio);
		await screen.findAllByTestId('deck-preview');
		rerender(studio); // carries out the renders the boot had queued
	};
	// Settings opens by its chord; Share and History by their buttons.
	const press = (name: RegExp) => () => screen.getAllByRole('button', { name })[0].click();
	it.each([
		['Share', press(/^Share/)],
		['Version history', press(/^Version history/)],
		['Settings', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true }))],
	])('%s', async (_name, open) => {
		// One synchronous act: every render the open causes happens inside it, and nothing of the Studio's own boot can.
		await settledStudio();
		const before = shellRenders.gates;
		act(() => open());
		expect(screen.getByRole('dialog')).toBeTruthy();
		expect(shellRenders.gates - before).toBe(0);
		expect(before).toBeGreaterThan(0);
	});

	it('search opens in the header and closes again; the toolbar yields to it', async () => {
		await settledStudio();
		const chord = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })));
		const share = () => screen.queryAllByRole('button', { name: /^Share/ }).length;
		expect(share()).toBeGreaterThan(0);
		const before = shellRenders.gates;
		chord();
		expect(screen.getByRole('combobox', { name: /search or run/i })).toBeTruthy();
		expect(share()).toBe(0);
		expect(screen.getByRole('button', { name: 'More controls' })).toBeTruthy();
		chord();
		expect(share()).toBeGreaterThan(0);
		expect(shellRenders.gates - before).toBe(0);
		expect(before).toBeGreaterThan(0);
	});

	// A docked pane does render the Studio. As a transition React cuts that render into short pieces; as an urgent update
	// it is one long task, and the press is not painted until it ends.
	it.each(['Deck scope', 'Toggle Coach', 'Toggle Chat', 'Slide map'])('%s opens its pane in a transition', async (name) => {
		render(<StudioShell options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} />);
		await screen.findAllByTestId('deck-preview');
		const button = screen.getByRole('button', { name });
		transitions.count = 0;
		act(() => button.click());
		expect(transitions.count).toBe(1);
		await waitFor(() => expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true'));
	});

	it('swaps one open pane for another in the transition alone', async () => {
		render(<StudioShell options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} />);
		await screen.findAllByTestId('deck-preview');
		act(() => screen.getByRole('button', { name: 'Toggle Coach' }).click());
		await waitFor(() => expect(screen.getByRole('button', { name: 'Toggle Coach' })).toHaveAttribute('aria-pressed', 'true'));
		// Held back, the transition leaves nothing behind it: any render now would be an urgent one.
		transitions.held = [];
		const before = shellRenders.gates;
		act(() => screen.getByRole('button', { name: 'Toggle Chat' }).click());
		expect(shellRenders.gates - before).toBe(0);
		const held = transitions.held;
		transitions.held = null;
		act(() => { for (const fn of held) fn(); });
		await waitFor(() => expect(screen.getByRole('button', { name: 'Toggle Chat' })).toHaveAttribute('aria-pressed', 'true'));
	});

	// The reveal and the pane are one transition; Escape can come before it renders.
	it('Escape right after a press drops the pane it was opening, for good', async () => {
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, onboarded: true, editMode: 'source', posture: 'write' }));
		render(<StudioShell options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} />);
		await screen.findAllByTestId('deck-preview');
		act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })));
		const row = await screen.findByRole('option', { name: /Coach — check this deck/ });
		act(() => {
			row.click();
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		});
		act(() => screen.getByRole('button', { name: 'Craft — every panel' }).click());
		expect(await screen.findByRole('button', { name: 'Toggle Coach' })).toHaveAttribute('aria-pressed', 'false');
	});

	// matchMedia as StudioShell.test.tsx sets it: a phone matches both of the hook's queries, a tablet only the 1099 one.
	const atWidth = async (wide: RegExp, run: () => Promise<void>) => {
		const real = window.matchMedia;
		window.matchMedia = ((q: string) => ({ ...real(q), matches: wide.test(q) })) as typeof window.matchMedia;
		try {
			render(<StudioShell options={{ themeBase: '', runtimeUrl: '', engineUrl: '' }} />);
			await screen.findAllByTestId('deck-preview');
			await run();
		} finally {
			window.matchMedia = real;
		}
	};
	const pressEscape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

	// On a phone the pane is a sheet, which closes on Escape; before it renders there is no sheet to hear the key.
	it('on a phone, Escape right after a press drops the sheet it was opening', () => atWidth(/699|1099/, async () => {
		const coach = () => screen.getByRole('button', { name: 'Toggle Coach' });
		act(() => {
			coach().click();
			pressEscape();
		});
		expect(screen.queryByRole('dialog')).toBeNull();
		act(() => coach().click());
		expect(await screen.findByRole('dialog')).toBeTruthy();
	}));

	// A button that has the focus shows its tip, and an open tip uses the Escape too. The sheet would lie above it.
	it('on a phone, Escape drops the sheet still opening while the tip of its button is up', () => atWidth(/699|1099/, async () => {
		const coach = screen.getByRole('button', { name: 'Toggle Coach' });
		act(() => coach.focus());
		expect(await screen.findByRole('tooltip')).toBeTruthy();
		let used = false;
		act(() => {
			coach.click();
			used = !coach.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		});
		expect(used, 'the tip did not use the key').toBe(true);
		await act(async () => {});
		expect(screen.queryByRole('dialog')).toBeNull();
	}));

	it.each([
		['a press that changed nothing', () => { act(() => screen.getByRole('button', { name: 'Slide settings' }).click()); act(() => void pressEscape()); }],
		['a press still opening', () => act(() => { screen.getByRole('button', { name: 'Slide settings' }).click(); pressEscape(); })],
	])('on a tablet, Escape after %s leaves the docked settings open', async (_name, press) => {
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ validation: true, onboarded: true, editMode: 'source', posture: 'craft' }));
		await atWidth(/1099/, async () => {
			act(() => screen.getByRole('button', { name: 'Slide settings' }).click());
			await waitFor(() => expect(document.querySelector('#studio-tablet-inspector')).toBeTruthy());
			press();
			await act(async () => {});
			expect(document.querySelector('#studio-tablet-inspector')).toBeTruthy();
		});
	});
});
