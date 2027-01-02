// @vitest-environment node
// What is tried for which photo. That a browser's own encoder makes such a copy is checked in real browsers
// (docs/e2e/live-photo-copy.spec.ts): jsdom has no image decoder.
import { expect, it } from 'vitest';
import { copyEdges, copyFormats } from './photo-copy';
import { SENT_EDGE } from './photo-limits';

it('a photo that can be see-through never becomes a JPEG', () => {
	for (const mime of ['image/png', 'image/webp', 'image/gif', 'image/avif']) for (const webp of [true, false]) expect(copyFormats(mime, webp), mime).not.toContain('jpeg');
	expect(copyFormats('image/jpeg', true)).toEqual(['jpeg']);
	expect(copyFormats('image/png', true)).toEqual(['png', 'webp']);
});

it('starts at the photo’s own size, never above the limit, and gets smaller', () => {
	expect([...copyEdges(6000)][0]).toBe(SENT_EDGE);
	expect([...copyEdges(1000)][0]).toBe(1000);
	const all = [...copyEdges(6000)];
	expect(all).toEqual([...all].sort((a, b) => b - a));
	expect(all.at(-1)).toBeGreaterThanOrEqual(320);
});
