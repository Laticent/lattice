import fs from 'node:fs';
import { expect, gotoStudio, railButtons, setEditorContent, test } from './studio-fixture';

// A Play pressed in the navigation gap still plays the slide that is up.
//
// A move commits the slide index one render before the narration record and the reader rebuilt for
// it; a click can even run before the move commits at all. A Play landing in that gap used to start
// the PREVIOUS slide's reader, which the rebuild then tore down: no caption, the button back on Play.
// That is the journey-9 flake (author-present.spec.ts, ~1 run in 10 on CI). Here both clicks run in
// ONE task, so the gap is hit every time rather than by luck: before the fix this failed every run.
const SPOKEN = 'Approve the Atlas budget and we ship Q1.';
const DECK = ['# One\n\nFirst slide prose.', '# Two\n\nSecond slide prose.', `## ${SPOKEN}`].join('\n\n---\n\n');

test('Play pressed in the same task as Next reads the slide the move lands on', async ({ page }) => {
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await expect(railButtons(page)).toHaveCount(3);
	await railButtons(page).nth(1).click();
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog.getByText('2 / 3', { exact: true })).toBeVisible();

	await dialog.evaluate((d) => {
		(d.querySelector('[aria-label="Next slide"]') as HTMLElement).click();
		(d.querySelector('[aria-label="Play the presentation"]') as HTMLElement).click();
	});

	const dump = async (tag: string) => {
		const log = (await page.evaluate(() => (window as unknown as { __pg?: string[] }).__pg ?? [])).join('\n');
		// The gap ordering: the claim's effect ran while autoplay was still off (an earlier commit's effects after the press).
		if (tag === 'FAIL' || /playFor-eff want=\S+ live=false .* auto=false/.test(log)) {
			console.log(`PG${tag}\n${log}\nPGEND`);
			fs.writeFileSync(test.info().outputPath(`pg-${tag}.log`), log);
		}
	};
	try {
		await expect(dialog.getByText('3 / 3', { exact: true })).toBeVisible();
		await expect(dialog.getByText(SPOKEN).first()).toBeVisible();
	} catch (e) {
		await dump('FAIL');
		throw e;
	}
	await dump('GAP');
});
