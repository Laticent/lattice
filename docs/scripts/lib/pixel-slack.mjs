// HOW CLOSE IS CLOSE ENOUGH, for the pixel gates of the home bake and the Studio's first slide
// (bake-studio-first-slide.mjs). It was set for the home bake (bake-home-slides.mjs, step 5;
// engineering/decisions/2026-12-05-home-bake.md §2, step 6). The gate compares each kept slide, drawn as the page draws it,
// against the live capture. It asked for every pixel to match, and on a macOS runner one pixel of close-0 in cuoio
// dark did not (platform-suites run 47698423450), while Linux matched all 42 pairs: text antialiasing differs by
// machine (flaky shape F8, engineering/decisions/2026-11-06-flaky-tests.md). The owner's call (Option A, 2026-12-06):
// up to 0.01% of the slide may differ, on every OS, with the count printed. A real drift moves far more: without the
// token step close-0 is 7,086 pixels off in cuoio dark, 77 times the slack.

/** The share of a slide's pixels that may differ: 0.01%, 92 pixels of a 1280x720 slide. */
export const PIXEL_SLACK = 0.0001;

/** How many pixels of a `width` x `height` image may differ. */
export const allowedPixels = (width, height) => Math.floor(width * height * PIXEL_SLACK);

/**
 * How many pixels differ between two decoded RGBA images (pngjs `PNG.sync.read` shapes: `{ width, height, data }`),
 * or -1 when their sizes differ, which no slack excuses.
 */
export function pixelsOff(a, b) {
	if (a.width !== b.width || a.height !== b.height) return -1;
	let off = 0;
	for (let p = 0; p < a.data.length; p += 4) {
		if (a.data[p] !== b.data[p] || a.data[p + 1] !== b.data[p + 1] || a.data[p + 2] !== b.data[p + 2] || a.data[p + 3] !== b.data[p + 3]) off++;
	}
	return off;
}

/** Whether a comparison passes: the same size, and no more pixels off than the slack allows. */
export const withinSlack = (off, width, height) => off >= 0 && off <= allowedPixels(width, height);
