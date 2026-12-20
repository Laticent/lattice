import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PresentOverlay } from './PresentOverlay';

// Present LAYOUT invariants — the slide card's box.
//
// jsdom computes no layout, so this asserts the CLASS that carries the invariant
// rather than a measured rectangle. That is the point: the bug (#1227) was a
// MISSING class, and the measured surface it broke on (WebKit/iOS Safari) is not
// reachable from the PR gate — Chromium keeps the sizer's height indefinite, so
// every screenshot baseline and every Chromium e2e stayed green while the real
// iPad showed a 910x540 card where 16:9 wanted 910x512.
//
// The rule: the card must NEVER be a stretch target. A stretched flex item gets a
// DEFINITE cross size, and a definite height beats `aspect-ratio` per spec — so
// the card's `aspect-ratio` is silently ignored wherever the sizer's own height resolves
// definite, and the slide grows out of its row, over the header and under the
// caption crawl. `items-center` on the sizer removes that path on every engine.
vi.mock('@/components/DeckPreview', () => ({ default: () => <div data-testid="dp" /> }));
vi.mock('./studio-stage', () => ({ buildStageDocument: vi.fn(async () => ({ doc: '', total: 0 })) }));

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };
const slides = ['<!-- @meta{layout=title} -->\n\n# One\n\nThe first slide.', '<!-- @meta{layout=kpi} -->\n\n# Two\n\nThe second slide.'];

afterEach(() => { localStorage.clear(); vi.clearAllMocks(); });

describe('Present — slide box', () => {
	it('sizes the slide card 16:9 and never lets it be stretched (#1227)', () => {
		render(<PresentOverlay open onClose={() => {}} options={options} slides={slides} />);
		const dialog = screen.getByRole('dialog', { name: 'Present' });
		// Find the sizer by what DEFINES it — it is the SIZE CONTAINER the card measures
		// itself against — rather than as `card.parentElement`: a wrapper inserted between
		// the two would otherwise silently move this assertion onto the wrong element
		// (passing while the real sizer goes unguarded). The marker used to be the inline
		// `max-width` the ResizeObserver wrote; the sizing is pure CSS now, so the
		// container declaration is what identifies it.
		const sizer = [...dialog.querySelectorAll<HTMLElement>('[class*="container-type:size"]')].find((el) => el.querySelector('[data-slide-frame]'));
		expect(sizer).toBeTruthy();
		// The card must be CENTERED in it, never stretched to its cross size.
		expect(sizer?.className).toMatch(/\bitems-center\b/);
		// It must also have a DEFINITE height for `100cqh` to resolve against — the sizer
		// stretches to the row's content box. Without this the card's height term is
		// meaningless and it falls back to being width-bound everywhere.
		expect(sizer?.className).toMatch(/\bself-stretch\b/);
		// And the box it wraps is the card itself, in the DECK's ratio (16:9 here), sized from
		// the container in BOTH axes — `min(100cqw, 100cqh x ratio)` is what makes it fill the
		// space it is given instead of only the width (#1282).
		const card = sizer?.querySelector<HTMLElement>('[data-slide-frame]');
		expect(card).toBeTruthy();
		expect(card?.style.aspectRatio).toBe('16 / 9');
		expect(card?.style.width).toMatch(/100cqw/);
		// jsdom folds the calc: 100cqh x 16/9 reads back as 177.77…cqh.
		expect(card?.style.width).toMatch(/100cqh \* 16 \/ 9|177\.7\d*cqh/);
	});

	it('takes a portrait deck\'s shape: a fixed 16:9 card cropped every 9:16 slide below its heading', () => {
		render(<PresentOverlay open onClose={() => {}} options={options} slides={slides} frontMatter={'---\nsize: 9:16\n---\n\n'} />);
		const dialog = screen.getByRole('dialog', { name: 'Present' });
		const card = dialog.querySelector<HTMLElement>('[class*="container-type:size"] [data-slide-frame]');
		expect(card?.style.aspectRatio).toBe('9 / 16');
		expect(card?.style.width).toMatch(/100cqh \* 9 \/ 16|56\.25cqh/);
	});

	const rowOf = (dialog: HTMLElement) =>
		[...dialog.querySelectorAll<HTMLElement>('[class*="container-type:size"]')].find((el) => el.querySelector('[data-slide-frame]'))?.parentElement;

	it('reserves the band below the slide only WHILE an overlay pill is up (#1282)', () => {
		// A clean store means the first-run cue shows, so the band is reserved. The row's
		// transient pills are `absolute … bottom-2/3` against IT, resolving against its
		// PADDING box while the card is confined to the content box — the bottom padding
		// is the whole reason they cannot overlap. jsdom computes no layout, so the class
		// carrying the invariant is what is asserted. The cue obeys the notices switch
		// (lib/notify.ts `noticesRecorded`), so this case draws notices, as a toast test does.
		localStorage.clear();
		const g = globalThis as { __latticeNotices?: unknown[] };
		const log = g.__latticeNotices;
		delete g.__latticeNotices;
		const { unmount } = render(<PresentOverlay open onClose={() => {}} options={options} slides={slides} />);
		expect(rowOf(screen.getByRole('dialog', { name: 'Present' }))?.className).toMatch(/\bpb-14\b/);
		unmount();
		g.__latticeNotices = log;

		// Cue already dismissed and no rehearsal → nothing occupies the band, so the slide
		// gets it back. Reserving it unconditionally cost ~56px of height for a cue shown
		// once ever (#1301 review).
		localStorage.setItem('lattice-present-hint', '1');
		render(<PresentOverlay open onClose={() => {}} options={options} slides={slides} />);
		const row = rowOf(screen.getByRole('dialog', { name: 'Present' }));
		expect(row?.className).not.toMatch(/\bpb-14\b/);
		expect(row?.className).toMatch(/\bpb-4\b/);
	});

	it('frames the slide with the READ stop\'s padding, so both surfaces match', () => {
		localStorage.setItem('lattice-present-hint', '1');
		render(<PresentOverlay open onClose={() => {}} options={options} slides={slides} />);
		const row = rowOf(screen.getByRole('dialog', { name: 'Present' }));
		// Read's preview holder is `p-4 sm:p-5`; Present matches it vertically.
		expect(row?.className).toMatch(/\bpt-4\b/);
		expect(row?.className).toMatch(/\bsm:pt-5\b/);
		expect(row?.className).toMatch(/\bsm:pb-5\b/);
		expect(row?.className).toMatch(/\brelative\b/);
	});
});
