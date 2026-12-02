import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveFrame } from './LiveFrame';
import SlideExpand from './SlideExpand';
import { registerExpand } from './slide-expand-bus';

// The engine bridge is stubbed: these tests assert the frame's expand path (button and tap layer,
// the registry, the dialog, focus return), not the separately tested render.
vi.mock('@/components/DeckPreview', () => ({
	default: (props: { 'aria-label'?: string; paletteOverride?: string }) => (
		<div role="img" aria-label={props['aria-label']} data-palette-override={props.paletteOverride} />
	),
}));

const DATA = { themeBase: '/themes/', runtimeUrl: '/runtime.js', engineUrl: '/engine.js', dagreUrl: '/dagre.js', katexUrl: '/katex.css' };

function page() {
	return render(
		<>
			<LiveFrame title="Funnel" meta="live" expandId="t-funnel">
				<div role="img" aria-label="small slide" />
			</LiveFrame>
			<SlideExpand data={DATA} />
		</>,
	);
}

describe('LiveFrame expand', () => {
	const off: (() => void)[] = [];
	afterEach(() => {
		for (const u of off.splice(0)) u();
	});

	it('opens the registered slide large from the caption-bar button, and returns focus on close', async () => {
		off.push(registerExpand('t-funnel', () => ({ title: 'The pitch · Funnel', sample: '# x', drawn: false, paletteOverride: 'indaco' })));
		const user = userEvent.setup();
		page();
		const button = screen.getByRole('button', { name: 'Expand the slide: Funnel' });
		await user.click(button);
		const dialog = await screen.findByRole('dialog', { name: 'The pitch · Funnel' });
		expect(dialog.querySelector('[data-palette-override="indaco"]')).not.toBeNull();
		await user.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(button));
	});

	it('opens the same slide from a tap on the slide itself', async () => {
		off.push(registerExpand('t-funnel', () => ({ title: 'The pitch · Funnel', sample: '# x', drawn: false })));
		const { container } = page();
		const layer = container.querySelector('.live-frame-zoom') as HTMLElement;
		expect(layer.getAttribute('aria-hidden')).toBe('true');
		fireEvent.click(layer);
		expect(await screen.findByRole('dialog', { name: 'The pitch · Funnel' })).toBeTruthy();
	});

	it('leaves the click alone for a frame no island registered', () => {
		page();
		// fireEvent returns false when a handler called preventDefault: the listener claims (and
		// opens) only a click on a registered frame, so an unregistered one stays a plain click.
		expect(fireEvent.click(screen.getByRole('button', { name: 'Expand the slide: Funnel' }))).toBe(true);
		expect(screen.queryByRole('dialog')).toBeNull();
	});
});
