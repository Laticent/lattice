import { render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PENDING_ATTR, PILL_SELECTOR } from '@/lib/compose/pill-context';

// A layout that colors its pills, and the preview each case sets (none at first).
let preview: HTMLIFrameElement | null = null;
vi.mock('@/lib/compose/pill-sheet', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/lib/compose/pill-sheet')>()),
	contextClasses: () => new Set(['kpi']),
	pillSheetReady: () => true,
	liveFrame: () => preview,
	syncPillSheet: () => {},
}));

import { ComposeView } from './ComposeView';

const deck = (mode: string) => `---\npalette: ardesia\ncolor-mode: ${mode}\n---\n\n<!-- @meta{kpi} -->\n\n## Revenue\n\n1. 2.4%\n   - Churn\n   - target \`{At risk}\`\n`;

// Leaving the slides in place (root-attrs.ts) saves the rebuild that also dropped each pill's old color.
it('a deck setting takes the old color off a pill its layout colors', async () => {
	const { container, rerender } = render(<ComposeView source={deck('light')} onChange={() => {}} />);
	const pill = await waitFor(() => {
		const el = container.querySelector<HTMLElement>(PILL_SELECTOR);
		expect(el?.hasAttribute(PENDING_ATTR)).toBe(true);
		return el as HTMLElement;
	});
	pill.style.setProperty('--fey-pill-bg', 'red');
	pill.removeAttribute(PENDING_ATTR);
	rerender(<ComposeView source={deck('dark')} onChange={() => {}} />);
	await waitFor(() => expect(pill.hasAttribute(PENDING_ATTR)).toBe(true));
	expect(pill.isConnected).toBe(true);
	expect(pill.style.getPropertyValue('--fey-pill-bg')).toBe('');
});

// Compose used to mark such a preview as watched with nothing to watch, and its pills then never saw another draw.
it('a pill takes the color of a preview that had no body yet when Compose opened', async () => {
	const frame = document.body.appendChild(document.createElement('iframe'));
	frame.className = 'live';
	preview = frame;
	const doc = frame.contentDocument as Document;
	doc.body.remove();
	const ui = (mode: string) => <ComposeView source={deck(mode)} onChange={() => {}} focusSlide={() => 0} />;
	const { container, rerender } = render(ui('light'));
	const pill = await waitFor(() => {
		const el = container.querySelector<HTMLElement>(PILL_SELECTOR);
		expect(el?.hasAttribute(PENDING_ATTR)).toBe(true);
		return el as HTMLElement;
	});
	rerender(ui('dark'));
	const body = doc.documentElement.appendChild(doc.createElement('body'));
	const section = doc.createElement('section');
	section.className = 'kpi';
	section.innerHTML =
		'<h2>Revenue</h2><ol><li>2.4%<ul><li>Churn</li><li>target <span class="fey-pill" data-shape="pill" style="--fey-pill-bg: red">At risk</span></li></ul></li></ol>';
	body.append(section);
	frame.dispatchEvent(new Event('load'));
	await waitFor(() => expect(pill.style.getPropertyValue('--fey-pill-bg')).toBe('red'), { timeout: 3000 });
	expect(pill.hasAttribute(PENDING_ATTR)).toBe(false);
	frame.remove();
	preview = null;
});
