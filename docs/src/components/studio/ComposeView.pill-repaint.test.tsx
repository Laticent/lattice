import { render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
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

/** Compose beside a preview still loading: a document with no body yet. */
async function openBesideLoadingPreview() {
	const frame = document.body.appendChild(document.createElement('iframe'));
	frame.className = 'live';
	preview = frame;
	const doc = frame.contentDocument as Document;
	doc.body.remove();
	let reads = 0;
	Object.defineProperty(doc, 'readyState', { get: () => (reads++, 'complete') });
	const ui = (mode: string) => <ComposeView source={deck(mode)} onChange={() => {}} focusSlide={() => 0} />;
	const { container, rerender } = render(ui('light'));
	const pill = await waitFor(() => {
		const el = container.querySelector<HTMLElement>(PILL_SELECTOR);
		expect(el?.hasAttribute(PENDING_ATTR)).toBe(true);
		return el as HTMLElement;
	});
	const draw = (color: string) => {
		const section = doc.createElement('section');
		section.className = 'kpi';
		section.innerHTML = `<h2>Revenue</h2><ol><li>2.4%<ul><li>Churn</li><li>target <span class="fey-pill" data-shape="pill" style="--fey-pill-bg: ${color}">At risk</span></li></ul></li></ol>`;
		doc.body.replaceChildren(section);
	};
	const load = () => {
		doc.documentElement.append(doc.createElement('body'));
		draw('blue');
		frame.dispatchEvent(new Event('load'));
	};
	return { pill, draw, load, setMode: (mode: string) => rerender(ui(mode)), reads: () => reads, color: () => pill.style.getPropertyValue('--fey-pill-bg') };
}
afterEach(() => {
	preview?.remove();
	preview = null;
});

// Compose used to mark such a preview as watched with nothing to watch, and its pills then never saw another draw.
it('a pill follows a preview that had no body yet when Compose opened', async () => {
	const p = await openBesideLoadingPreview();
	p.load();
	await waitFor(() => expect(p.color()).toBe('blue'));
	p.setMode('dark');
	await waitFor(() => expect(p.pill.hasAttribute(PENDING_ATTR)).toBe(true));
	p.draw('red');
	await waitFor(() => expect(p.color()).toBe('red'), { timeout: 3000 });
	expect(p.pill.hasAttribute(PENDING_ATTR)).toBe(false);
});

it('a pill does not take a color drawn before a change made while the preview loaded', async () => {
	const p = await openBesideLoadingPreview();
	p.setMode('dark');
	const before = p.reads();
	p.load();
	// Three reads: the first may be an older timer's, from before Compose attached.
	await waitFor(() => expect(p.reads()).toBeGreaterThanOrEqual(before + 3), { timeout: 4000 });
	expect(p.color()).toBe('');
	p.draw('red');
	await waitFor(() => expect(p.color()).toBe('red'), { timeout: 3000 });
});
