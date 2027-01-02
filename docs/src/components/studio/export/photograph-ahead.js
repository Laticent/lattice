import { isLiteDevice, LITE } from '../../../lib/device-lite.js';

/** Slides' pictures held at once, the one being photographed included. 3 keeps both of the picture pool's workers writing while
 *  the next slide is photographed; 2 left one idle, and a 40-slide PowerPoint took 14 s instead of 11. */
export const PICTURES = 3;

/**
 * How many an export to PowerPoint, LibreOffice or an image set holds. Printing always holds `PICTURES`, as it did before them.
 * LITE holds one, start to finish. So does a browser that does not say how much memory the device has (Safari, Firefox): the
 * most memory an export takes at once is what closes a tab on a phone, and one picture keeps it below what it was before the
 * overlap, for a few seconds more on 40 slides (#4597).
 * It is here and not in device-lite.js because every Studio visit loads that file.
 */
export function picturesHeld(lite = isLiteDevice(), memoryKnown = !!globalThis.navigator?.deviceMemory) {
	return lite || !memoryKnown ? LITE.exportInFlight : PICTURES;
}

/**
 * Photograph the next slide while the last one's picture is still being written: the one loop behind every picture export
 * (PowerPoint, LibreOffice, image sets, the paper sheet).
 *
 * A picture is written in the picture pool, off this thread, and waiting for it before the next slide was photographed left
 * both threads idle in turn: 17 s of a 60 s, 50-slide print in Chromium, 21 s of 82 s in WebKit
 * (2026-11-11-deferred-asset-bytes.md §8). The same pixels go to the same writer and are placed in slide order, so the file is
 * the same.
 *
 * `held` bounds the memory: how many slides' pictures exist at once, the one being photographed included (14.7 MB of canvas each
 * at 2560 x 1440). 1 is one slide at a time, start to finish.
 *
 * @template T
 * @param {number} total
 * @param {{ held: number, shoot: (index: number) => Promise<{ encoded: Promise<T> }>, place: (index: number, picture: T) => unknown }} opts
 *   `shoot` resolves once the slide is photographed, its picture still being written; `place` is called in slide order.
 * @returns {Promise<void>}
 */
export async function photographAhead(total, { held, shoot, place }) {
	const waiting = [];
	const placeOldest = async () => {
		const { index, encoded } = waiting.shift();
		await place(index, await encoded);
	};
	for (let index = 0; index < total; index++) {
		while (waiting.length >= held) await placeOldest();
		waiting.push({ index, encoded: (await shoot(index)).encoded });
		// A macrotask between slides, so the progress line paints and input stays live.
		await new Promise((r) => setTimeout(r));
	}
	while (waiting.length) await placeOldest();
}
