// A PHOTO IN COMPOSE, drawn from the preview's small copy of it.
//
// Compose shows a photo in a box about 300px wide. Drawn from the file itself, a 12 MP photo decodes to 48 MB for that box
// (#4591). The slide preview already makes copies for its frames (lib/preview-image-scale.ts); this draws from the same cache, and
// on a phone from the same copy. On a desktop the original stays, as it does in the main preview.
//
// The picture must not look any different, so:
//   · The original is drawn until a copy is decoded, then replaced in one step. The copy lays out at the original's size.
//   · The box is measured in real pixels: its width, times the screen's density, times a pinch zoom (`drawnTier`). One that outgrows its
//     copy gets a bigger one; past the biggest copy it gets the original back.
//   · A photo no copy can be made of (SVG, GIF, animated, unreadable, already small) keeps its original.
//
// Only what is drawn changes: the document, its export and its clipboard hold the reference the author wrote.

import type * as Scale from '@/lib/preview-image-scale';

let scale: typeof Scale | null = null;
/** The size of copy each photo is drawn from now, so one drawn again (another deck and back) starts from it, not from its original. */
const lastTier = new Map<string, number>();

/** Draw `url` in `slot`. `scroller` is the box the page scrolls in. Returns the function that stops watching it. */
export function drawPhoto(slot: HTMLElement, url: string, alt: string, scroller: Element | null, onerror: (() => void) | null = null): () => void {
	const picture = (src: string) => {
		const img = document.createElement('img');
		img.src = src;
		img.alt = alt;
		img.draggable = false;
		return img;
	};
	const start = scale?.drawnFrom(url, lastTier.get(url) ?? 0) ?? { url, width: 0 };
	let drawn = picture(start.url);
	drawn.onerror = onerror;
	slot.append(drawn);
	if (typeof IntersectionObserver !== 'function' || typeof ResizeObserver !== 'function') return () => {};

	/** How wide the copy on screen is, and the one being decoded to replace it; 0 is the original. */
	let shown = start.width;
	let next = shown;
	let width = 0;
	let turn = 0;
	const landed = new EventTarget();

	async function swap(to: { url: string; width: number }, tier: number) {
		const mine = ++turn;
		next = to.width;
		const img = picture(to.url);
		try {
			await img.decode();
		} catch {
			if (mine === turn) next = shown; // The picture on screen stays.
			return;
		}
		if (mine !== turn) return;
		size.unobserve(drawn);
		drawn.replaceWith(img);
		drawn = img;
		shown = to.width;
		if (shown) lastTier.set(url, tier);
		else lastTier.delete(url);
		size.observe(drawn);
	}

	function match() {
		if (!scale || !width) return;
		const tier = scale.drawnTier(width, window.devicePixelRatio * (window.visualViewport?.scale ?? 1));
		if (tier && next >= tier) return;
		const to = scale.drawnFrom(url, tier, landed);
		if (to && to.width !== next) void swap(to, tier);
	}

	const size = new ResizeObserver(([entry]) => {
		width = entry.contentRect.width;
		match();
	});
	// One screen ahead: a long deck copies the photos being read, not all of them on opening.
	const near = new IntersectionObserver(
		async (seen) => {
			if (!seen.some((e) => e.isIntersecting)) return;
			near.disconnect();
			const mine = turn;
			try {
				scale ??= await import('@/lib/preview-image-scale');
			} catch {
				return; // Offline: the original stays.
			}
			if (mine !== turn) return;
			landed.addEventListener(scale.READY_EVENT, match);
			window.addEventListener('resize', match);
			window.visualViewport?.addEventListener('resize', match);
			size.observe(drawn);
		},
		{ root: scroller, rootMargin: '100% 0px' },
	);
	near.observe(slot);

	return () => {
		turn++;
		near.disconnect();
		size.disconnect();
		if (scale) landed.removeEventListener(scale.READY_EVENT, match);
		window.removeEventListener('resize', match);
		window.visualViewport?.removeEventListener('resize', match);
	};
}
