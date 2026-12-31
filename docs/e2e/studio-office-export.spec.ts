// @critical: export PowerPoint or a web page, share
import { createRequire } from 'node:module';
import type JSZip from 'jszip';
import { currentSlide, expect, expectNotice, gotoStudio, railButtons, setEditorContent, test } from './studio-fixture';

// The Studio's Editable text export (PowerPoint and LibreOffice) runs the same capture the CLI does
// (`captureOfficeSlides`, docs/src/lib/calco/capture.ts). The oracle is the ARTIFACT, a real download:
// the text is live text in the file, slides that paint the same thing share one background, and the
// result is not one picture per slide.

test.describe.configure({ timeout: 180_000 });

const DECK = [
	'<!-- @meta{layout=title} -->\n\n# Atlas expansion plan\n\n`Growth · FY27`\n\nThree markets, one playbook.',
	'## Why now\n\n- First\n  - Demand is already there.\n- Second\n  - The platform is ready.',
	'## What we ask\n\n- One\n  - Approve the budget.\n- Two\n  - Name an owner.',
].join('\n\n---\n\n');

test.beforeEach(async ({ page }) => {
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await expect(railButtons(page)).toHaveCount(3);
	await railButtons(page).nth(0).click();
	await expect(currentSlide(page)).toContainText('Atlas expansion plan');
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
});

// The same conformance checks the CLI export is held to (test/conformance/office/office-conformance.js).
/**
 * The media part a slide's own picture shows (the `<p:pic>` Calco's writer names "Slide N", first on the slide), found
 * through the slide's relationships, or null when the slide has none. Media parts are named by a hash of their bytes,
 * so a part's file name says nothing about which slide uses it.
 */
async function slidePicture(zip: JSZip, n: number): Promise<string | null> {
	const xml = await zip.file(`ppt/slides/slide${n}.xml`)?.async('string');
	const rels = await zip.file(`ppt/slides/_rels/slide${n}.xml.rels`)?.async('string');
	const rid = xml?.match(new RegExp(`<p:cNvPr id="\\d+" name="Slide ${n}"[^>]*/>[\\s\\S]*?<a:blip r:embed="(rId\\d+)"`))?.[1];
	const target = rid && rels?.match(new RegExp(`Id="${rid}"[^>]*Target="\\.\\./media/([^"]+)"`))?.[1];
	return target ? `ppt/media/${target}` : null;
}

/** How many of a deck's slides carry a whole-slide picture of their own. */
async function slidesWithPicture(zip: JSZip): Promise<number> {
	const n = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length;
	let count = 0;
	for (let i = 1; i <= n; i++) if (await slidePicture(zip, i)) count++;
	return count;
}

const conformance = createRequire(import.meta.url)('../../test/conformance/office/office-conformance.js') as {
	checkPptxSchema(bytes: Buffer): Promise<unknown[]>;
	checkOdp(bytes: Buffer): Promise<unknown[]>;
	checkOpenXml(files: string[]): Array<{ errors: unknown[] }>;
	openXmlAvailable(): boolean;
};

async function exportEditable(page: import('@playwright/test').Page, row: RegExp, confirm: RegExp) {
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: row }).click();
	const editable = dialog.getByRole('switch', { name: 'Editable text' });
	if ((await editable.getAttribute('aria-checked')) !== 'true') await editable.click();
	const download = page.waitForEvent('download', { timeout: 120_000 });
	await dialog.getByRole('button', { name: confirm }).click();
	const d = await download;
	const fs = await import('node:fs');
	const { default: JSZip } = await import('jszip');
	const file = (await d.path()) as string;
	return { name: d.suggestedFilename(), file, zip: await JSZip.loadAsync(fs.readFileSync(file)) };
}

test('@gecko @webkit-tablet an editable PowerPoint export carries live text and shared backgrounds, not a picture per slide', async ({ page }) => {
	const { name, file, zip } = await exportEditable(page, /^PowerPoint/, /^Download PowerPoint/);
	expect(name).toMatch(/\.pptx$/);
	await expectNotice(page, /PowerPoint ready( \([^)]+\))?\./);
	const fs = await import('node:fs');
	expect(await conformance.checkPptxSchema(fs.readFileSync(file))).toEqual([]);
	if (conformance.openXmlAvailable()) expect(conformance.checkOpenXml([file])[0].errors).toEqual([]);
	const slide1 = await zip.file('ppt/slides/slide1.xml')!.async('string');
	expect(slide1).toContain('Atlas expansion plan');
	// Slides 2 and 3 paint the same background, so they inherit one layout rather than each carrying a full-slide picture.
	const layouts = Object.keys(zip.files).filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n));
	expect(layouts.length).toBeGreaterThan(1);
	const slide3 = await zip.file('ppt/slides/slide3.xml')!.async('string');
	const slide2 = await zip.file('ppt/slides/slide2.xml')!.async('string');
	const layoutOf = async (n: number) => (await zip.file(`ppt/slides/_rels/slide${n}.xml.rels`)!.async('string')).match(/slideLayouts\/(slideLayout\d+)\.xml/)?.[1];
	expect(await layoutOf(2)).toBe(await layoutOf(3));
	expect(slide2).toContain('Why now');
	expect(slide3).toContain('What we ask');
	// The picture-only export gives every slide a whole-slide picture; the editable one lifts the text and shapes off it.
	expect(await slidesWithPicture(zip)).toBeLessThan(3);
});

test('@gecko @webkit-tablet an editable LibreOffice export carries live text and master pages', async ({ page }) => {
	const { name, file, zip } = await exportEditable(page, /^LibreOffice/, /^Download LibreOffice/);
	expect(name).toMatch(/\.odp$/);
	expect(await conformance.checkOdp((await import('node:fs')).readFileSync(file))).toEqual([]);
	const content = await zip.file('content.xml')!.async('string');
	expect(content).toContain('Atlas expansion plan');
	expect(content).toContain('Demand is already there.');
	const styles = await zip.file('styles.xml')!.async('string');
	expect((styles.match(/<style:master-page /g) || []).length).toBeGreaterThan(1);
});

test('a slide the capture cannot process still exports, as a picture, and the export says so', async ({ page }) => {
	// No OffscreenCanvas: the capture's in-page image helpers throw on every slide.
	await page.evaluate(() => {
		(window as unknown as { OffscreenCanvas?: unknown }).OffscreenCanvas = undefined;
	});
	const { name, zip } = await exportEditable(page, /^PowerPoint/, /^Download PowerPoint/);
	expect(name).toMatch(/\.pptx$/);
	await expectNotice(page, 'one picture in the file');
	expect(await slidesWithPicture(zip)).toBe(3);
});
