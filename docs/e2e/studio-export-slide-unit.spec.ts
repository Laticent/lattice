import { downloadShareExport, expect, gotoStudio, persistedSource, test, typeDeck } from './studio-fixture';

// THE FIT SCRIPT AND THE RUNTIME AGREE ON A SLIDE'S 1% UNIT.
//
// The fit agent (lib/core/frame-agents.mjs) writes each slide's `--_sec-1cqi` and `--_sec-1cqh` from the deck's canvas, so
// the runtime, which measures the laid-out slide, has nothing to write: each of its writes restyles the whole deck, and an
// export froze for them. Two sources of one value can drift, so this records every write in the export's frame and
// asks that the runtime made none. A runtime that measured anything else would have written it. The wide canvas is the
// control: its unit is the runtime's to work out, so there the recorder must see the runtime write.
const SIZES = [['hd', 'fit'], ['standard', 'fit'], ['portrait', 'fit'], ['mobile-landscape', 'runtime']] as const;

test('one writer sets each slide unit in an export @crosswidth @webkit-tablet @gecko', async ({ page }) => {
	test.setTimeout(240_000); // four exports
	const writes: string[] = [];
	await page.exposeFunction('__unitWrite', (line: string) => writes.push(line));
	await page.addInitScript(() => {
		const set = CSSStyleDeclaration.prototype.setProperty;
		CSSStyleDeclaration.prototype.setProperty = function (this: CSSStyleDeclaration, name: string, value: string | null, priority?: string) {
			// The capture frame only: the live preview draws one slide at a time in frames of its own.
			const frame = window.frameElement;
			if (name.startsWith('--_sec-1cq') && frame?.closest('[data-feybon-export="capture"]')) {
				const by = /feybon-runtime/.test(new Error().stack ?? '') ? 'runtime' : 'fit';
				(window.top as unknown as { __unitWrite(l: string): void }).__unitWrite(`${by} ${name} ${value}`);
			}
			return set.call(this, name, value, priority);
		};
	});
	await gotoStudio(page);
	for (const [size, writer] of SIZES) {
		writes.length = 0;
		await typeDeck(page, `---\nsize: ${size}\n---\n\n# First ${size}\n\n---\n\n# Second\n`);
		await expect.poll(() => persistedSource(page)).toContain(`First ${size}`);
		await downloadShareExport(page, 'pdf', 'pdf');
		// Two slides, two units each, all by the one writer.
		expect(writes.map((w) => w.split(' ')[0]), size).toEqual(Array(4).fill(writer));
	}
});
