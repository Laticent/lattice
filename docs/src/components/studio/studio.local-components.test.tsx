import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadStudioPanels, waitForPanels } from '@/test/panels';
import { findPopup, findRegion, REGION } from '@/test/regions';
import StudioShell from './StudioShell';

// The Studio's panels load on first open; load them up front so no test races a shell.
beforeAll(loadStudioPanels);

// Slice: insert + render a SAVED LOCAL component. A component authored in the
// Foundry Layout Studio (component-library, IndexedDB) must (1) appear in the
// add-slide gallery under a "Your components" band, (2) insert its skeleton as a
// new slide, and (3) render styled — its `.<name>` CSS injected as `extraCss`
// everywhere the deck renders (compose preview, Share exports, Present).

// Expose the props we care about as data attributes so the test can assert the
// CSS actually threads through (the real engine never boots in jsdom).
vi.mock('@/components/DeckPreview', () => ({
	default: ({ 'aria-label': label, sample, extraCss }: { 'aria-label'?: string; sample?: string; extraCss?: string }) => (
		<div data-testid="deck-preview" data-extra-css={extraCss ?? ''} data-sample={sample ?? ''}>
			{label}
		</div>
	),
}));

// A single saved local component the store hands back.
const LOCAL = {
	id: 'component:mybox',
	name: 'mybox',
	bucket: 'local' as string | null,
	css: 'section.mybox{background:var(--accent-soft)}',
	skeleton: '<!-- @meta{class=mybox} -->\n\n## Boxed\n\nA local component.',
};
vi.mock('./component-library', () => ({
	listStudioComponents: vi.fn(async () => [LOCAL]),
	saveStudioComponent: vi.fn(async () => LOCAL),
	deleteStudioComponent: vi.fn(async () => {}),
}));

// Keep the heavy export pipeline out — assert the WIRING (extraCss reaches the
// exporter), not a real render.
const shareSpies = vi.hoisted(() => ({
	shareMarkdown: vi.fn(async () => {}),
	shareMarp: vi.fn(async () => {}),
	sharePdf: vi.fn(async () => {}),
	sharePptx: vi.fn(async () => {}),
	sharePrintSource: vi.fn(() => {}),
}));
vi.mock('./share-export', () => shareSpies);

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };

afterEach(() => {
	document.documentElement.removeAttribute('data-palette');
	vi.clearAllMocks();
});

function setup() {
	const user = userEvent.setup();
	render(<StudioShell options={options} />);
	return user;
}

/**
 * Open the add-slide gallery through its one door, "New slide" (the strip's, with the preview
 * open). `findAll` keeps this robust to a layout that draws the door elsewhere; the count is
 * pinned once, in `studio.controls.test.tsx`.
 */
async function openAddSlide(user: ReturnType<typeof userEvent.setup>): Promise<void> {
	const launchers = await within(await findRegion(REGION.preview)).findAllByRole('button', { name: 'New slide' });
	await user.click(launchers[0]);
	// The door splits into Before | After (2026-10-27-slide-structure-strip.md §5).
	await user.click(await within(await findRegion(REGION.preview)).findByRole('button', { name: 'New slide after' }));
}

describe('Studio — insert + render a saved local component', () => {
	it('lists the saved local component in the add-slide gallery under Your components', async () => {
		const user = setup();
		await openAddSlide(user);
		const dialog = await findPopup('dialog');
		const d = within(dialog);
		// Local components sit under a dedicated "Your components" band, previewed as a tile.
		expect(await d.findByText('Your components')).toBeInTheDocument();
		expect(d.getByText('mybox')).toBeInTheDocument();
	});

	it('inserts the component skeleton and renders it styled (extraCss threads to the preview)', async () => {
		const user = setup();
		// Before inserting, nothing uses `.mybox`, so no local CSS is injected.
		const previewBefore = await screen.findByTestId('deck-preview');
		expect(previewBefore.getAttribute('data-extra-css')).toBe('');

		await openAddSlide(user);
		await user.click(await screen.findByText('mybox'));

		// The New slide door confirms the insert in place (2026-10-27-slide-structure-strip.md §5), and the preview now
		// carries the component's CSS (the deck uses `.mybox`, so usedLocalCss → extraCss).
		expect((await screen.findAllByText(/^Added after/)).length).toBeGreaterThan(0);
		// The Studio's own preview. The closed gallery stays mounted and keeps its tiles' previews
		// (ui/persistent-surface.tsx), so a page-wide lookup now finds those too.
		const preview = (await screen.findAllByTestId('deck-preview')).find((el) => !el.closest('[data-slot="persistent-surface"]'));
		if (!preview) throw new Error("the Studio's own preview is missing");
		expect(preview.getAttribute('data-extra-css')).toContain('section.mybox');
	});

	it('threads the local CSS into Share exports once the deck uses the component', async () => {
		const user = setup();
		await openAddSlide(user);
		await user.click(await screen.findByText('mybox'));

		await user.click(screen.getByRole('button', { name: 'Share' }));
		await waitForPanels();
		const sheet = within(await findPopup('dialog', { name: /Share/ }));
		// PDF opens the Options step; Download runs the exporter.
		await user.click(sheet.getByText('PDF'));
		await user.click(sheet.getByRole('button', { name: /download pdf/i }));
		// The extraCss arg (index 7) must carry the component's rules so the exported
		// artifact is styled too (annotations is the trailing arg, undefined here).
		const call = shareSpies.sharePdf.mock.calls.at(-1) as unknown[];
		expect(call?.[7]).toContain('section.mybox');
	});

	// The source handoffs used to lose the component: the Markdown export passed `[]`
	// and the Marp bundle passed nothing, so a recipient saw the slide unstyled
	// (2026-09-23-portable-packages.md §1). Both now receive the components the deck uses.
	// The Markdown export carries no CSS (2026-11-16-markdown-export-is-the-source.md): it is handed the component's
	// NAME, for the note that points at .lattice. The Marp bundle still carries the CSS.
	it('names the used component to the Markdown export and hands its CSS to the Marp export', async () => {
		const user = setup();
		await openAddSlide(user);
		await user.click(await screen.findByText('mybox'));

		await user.click(screen.getByRole('button', { name: 'Share' }));
		await waitForPanels();
		const sheet = within(await findPopup('dialog', { name: /Share/ }));
		await user.click(sheet.getByText('Markdown'));
		const md = shareSpies.shareMarkdown.mock.calls.at(-1) as unknown[];
		expect((md?.[3] as { components?: string[] })?.components).toEqual(['mybox']);

		await user.click(sheet.getByText('Marp bundle'));
		await user.click(sheet.getByRole('button', { name: /download bundle/i }));
		const marp = shareSpies.shareMarp.mock.calls.at(-1) as unknown[];
		expect(marp?.[8]).toEqual([{ name: 'mybox', css: LOCAL.css }]);
	});

	it('hands no components to the exports when the deck uses none', async () => {
		const user = setup();
		await user.click(screen.getByRole('button', { name: 'Share' }));
		await waitForPanels();
		const sheet = within(await findPopup('dialog', { name: /Share/ }));
		await user.click(sheet.getByText('Markdown'));
		const md = shareSpies.shareMarkdown.mock.calls.at(-1) as unknown[];
		expect((md?.[3] as { components?: string[] })?.components).toEqual([]);
	});
});
