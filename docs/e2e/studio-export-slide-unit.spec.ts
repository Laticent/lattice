import type { Page } from '@playwright/test';
import { controlReady, downloadShareExport, expect, gotoStudio, persistedSource, test, typeDeck } from './studio-fixture';

// THE FIT SCRIPT AND THE RUNTIME AGREE ON A SLIDE'S 1% UNIT, AND THE RUNTIME HAS THE LAST WORD.
//
// The fit agent (lib/core/frame-agents.mjs) writes each slide's `--_sec-1cqi` and `--_sec-1cqh` from the deck's canvas, so
// the runtime, which measures the laid-out slide, has nothing to write: each of its writes restyles the whole deck, and an
// export froze for them. Two sources of one value can drift, so this records every write in the export's frame and
// asks that the runtime made none. A runtime that measured anything else would have written it. The wide canvas is the
// control: its unit is the runtime's to work out, so there the recorder must see the runtime write.
const SIZES = [['hd', 'fit'], ['standard', 'fit'], ['square', 'fit'], ['portrait', 'fit'], ['mobile-landscape', 'runtime']] as const;
// Canvases exported once more with every unit the fit script writes replaced by a wrong one.
const WRONG_ON = ['square', 'portrait'];

/** A title slide, then one with two panes, which a square or tall canvas puts on a slide each. */
const deck = (size: string) =>
	`---\nsize: ${size}\n---\n\n# First ${size}\n\n---\n\n<!-- @meta{layout=columns} -->\n\n## Panes\n\n<!-- @meta{pane=list} -->\n\n- One\n\n<!-- @meta{pane=list} -->\n\n- Two\n`;

/** Record each unit written in the export's frame, by whom. While `__fitIsWrong` is set, what the fit script writes is wrong. */
async function recordUnits(page: Page): Promise<string[]> {
	const writes: string[] = [];
	await page.exposeFunction('__unitWrite', (line: string) => writes.push(line));
	await page.addInitScript(() => {
		const set = CSSStyleDeclaration.prototype.setProperty;
		CSSStyleDeclaration.prototype.setProperty = function (this: CSSStyleDeclaration, name: string, value: string | null, priority?: string) {
			// The capture frame only: the live preview draws one slide at a time in frames of its own.
			const frame = window.frameElement;
			if (!name.startsWith('--_sec-1cq') || !frame?.closest('[data-feybon-export="capture"]')) return set.call(this, name, value, priority);
			const top = window.top as unknown as { __unitWrite(l: string): void; __fitIsWrong?: boolean };
			const by = /feybon-runtime/.test(new Error().stack ?? '') ? 'runtime' : 'fit';
			const given = by === 'fit' && top.__fitIsWrong ? '99px' : value;
			top.__unitWrite(`${by} ${name} ${given}`);
			return set.call(this, name, given, priority);
		};
	});
	return writes;
}

test('one writer sets each slide unit in an export, and the runtime corrects a wrong one @crosswidth @webkit-tablet @gecko', async ({ page }) => {
	test.setTimeout(300_000); // seven exports
	const writes = await recordUnits(page);
	const unitsBy = (writer: string) => writes.filter((w) => w.startsWith(`${writer} `)).map((w) => w.slice(writer.length + 1)).sort();
	await gotoStudio(page);
	for (const [size, writer] of SIZES) {
		await typeDeck(page, deck(size));
		await expect.poll(() => persistedSource(page)).toContain(`First ${size}`);
		writes.length = 0;
		await downloadShareExport(page, 'pdf', 'pdf');
		// Two or three slides, two units each, all by the one writer.
		expect(unitsBy(writer).length, size).toBeGreaterThanOrEqual(4);
		expect(writes, `${size}: nobody else wrote`).toHaveLength(unitsBy(writer).length);
		if (!WRONG_ON.includes(size)) continue;
		const right = unitsBy('fit');
		writes.length = 0;
		await page.evaluate(() => { (window as unknown as { __fitIsWrong?: boolean }).__fitIsWrong = true; });
		await downloadShareExport(page, 'pdf', 'pdf');
		await page.evaluate(() => { (window as unknown as { __fitIsWrong?: boolean }).__fitIsWrong = false; });
		expect(unitsBy('fit').map((w) => w.split(' ')[1]), `${size}: the fit script's units were all wrong`).toEqual(right.map(() => '99px'));
		expect(unitsBy('runtime'), `${size}: the runtime put back what the fit script had right`).toEqual(right);
	}
});

// The same runtime, in a frame that lives on: the Playground keeps its slides between edits, so changing the canvas leaves
// each with the last canvas's units until the runtime measures it again.
// Not on WebKit, whose Playground can stay on a blank preview after such an edit (#4643); the export above covers its runtime.
test("every slide's unit follows its box when an edit changes the canvas @gecko", async ({ page }) => {
	test.setTimeout(120_000);
	await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
	await controlReady(page.locator('#pg-template-trigger'));
	const editor = page.locator('.cm-content').first();
	const preview = page.frameLocator('#preview');
	/** Each slide's units, and 1% of the box it was laid out in. */
	const units = () =>
		preview.locator('.feybon section').evaluateAll((slides) =>
			slides.map((el) => {
				const s = el as HTMLElement;
				const px = (n: number) => `${(n / 100).toFixed(3)}px`;
				return { has: `${s.style.getPropertyValue('--_sec-1cqi')} ${s.style.getPropertyValue('--_sec-1cqh')}`, owes: `${px(s.offsetWidth)} ${px(s.offsetHeight)}` };
			}),
		);
	const boxes = new Set<string>();
	for (const size of ['square', 'portrait', 'hd']) {
		await editor.focus(); // a click could land on a tag's button in the text
		await page.keyboard.press('ControlOrMeta+a');
		await page.keyboard.press('Delete');
		await page.keyboard.insertText(deck(size));
		await expect(preview.locator('section', { hasText: `First ${size}` }).first()).toBeAttached({ timeout: 60_000 });
		await expect.poll(async () => (await units()).filter((u) => u.has !== u.owes), { message: size }).toEqual([]);
		boxes.add((await units())[0].owes);
	}
	expect(boxes.size, 'three canvases, three shapes').toBe(3);
});
