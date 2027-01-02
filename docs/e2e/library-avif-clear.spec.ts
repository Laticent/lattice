import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

// AN AVIF WITH A CLEAR BACKGROUND STAYS CLEAR IN THE LIBRARY. The importer re-encodes an AVIF to drop its metadata, and used to paint it on white. Whether it
// is see-through is read from its pixels, which only a browser can decode, so the importer itself runs here in three of them.

const IMPORTER = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/components/studio/media-import.ts');
/** 64 x 32, made with Pillow: the left half red. The right half is clear in one and red in the other. */
const CLEAR =
	'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAGGbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAACxpbG9jAAAAAEQAAAIAAQAAAAEAAAHHAAAAMwACAAAAAQAAAa4AAAAZAAAAQmlpbmYAAAAAAAIAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAABppbmZlAgAAAAACAABhdjAxQWxwaGEAAAAAGmlyZWYAAAAAAAAADmF1eGwAAgABAAEAAADDaXBycAAAAJ1pcGNvAAAAFGlzcGUAAAAAAAAAQAAAACAAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAAA5waXhpAAAAAAEIAAAADGF2MUOBABwAAAAAOGF1eEMAAAAAdXJuOm1wZWc6bXBlZ0I6Y2ljcDpzeXN0ZW1zOmF1eGlsaWFyeTphbHBoYQAAAAAeaXBtYQAAAAAAAAACAAEEAQKDBAACBAEFhgcAAABUbWRhdBIACgYYFT/7CoAyDRZAGGEAs5NNV4Aq0OUSAAoJGBU/+0QENBoQMiQXh4eGIYSSSSZQAAAAx5HIuAuJpadEeGJkFrBDmqlrebiFbqU=';
const SOLID =
	'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAKwAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAQAAAACAAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAM21kYXQSAAoJGBU/+0QENBoQMhwXh4eGIYSSSSZQAAAAx5HIuAuJpadEeGJkFrYY';

for (const tag of [' @gecko', ' @webkit-tablet']) {
	test(`an AVIF with a clear background keeps it in the Library, and a solid one is a JPEG${tag}`, async ({ page }) => {
		const esbuild = await import('esbuild');
		const built = await esbuild.build({ stdin: { contents: `import { importImage } from ${JSON.stringify(IMPORTER)}; window.importImage = importImage;`, resolveDir: path.dirname(IMPORTER) }, bundle: true, format: 'iife', platform: 'browser', write: false });
		await page.route('http://library.test/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body>' }));
		await page.goto('http://library.test/');
		await page.addScriptTag({ content: built.outputFiles[0].text });
		// Safari may not write WebP from a canvas: its answer is a PNG, and so is ours.
		const noWebp = () => page.evaluate(() => {
			const own = HTMLCanvasElement.prototype.toBlob;
			HTMLCanvasElement.prototype.toBlob = function (cb, type, quality) { own.call(this, cb, type === 'image/webp' ? 'image/png' : type, quality); };
			const url = HTMLCanvasElement.prototype.toDataURL;
			HTMLCanvasElement.prototype.toDataURL = function (type, quality) { return url.call(this, type === 'image/webp' ? 'image/png' : type, quality); };
		});
		const stored = (base64: string, format?: string) =>
			page.evaluate(
				async ({ base64, format }) => {
					const file = new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'logo.avif', { type: 'image/avif' });
					const importImage = (window as unknown as { importImage: (f: File, scope: string, format?: string) => Promise<{ blob: Blob; mime: string }> }).importImage;
					const { blob, mime } = await importImage(file, 'library', format);
					const img = await createImageBitmap(blob);
					const g = Object.assign(document.createElement('canvas'), { width: 64, height: 32 }).getContext('2d') as CanvasRenderingContext2D;
					g.drawImage(img, 0, 0);
					return { mime, solidHalf: g.getImageData(8, 16, 1, 1).data[3], otherHalf: g.getImageData(56, 16, 1, 1).data[3] };
				},
				{ base64, format },
			);
		const clear = { mime: 'image/webp', solidHalf: 255, otherHalf: 0 };
		expect(await stored(CLEAR), 'with no format asked for').toEqual(clear);
		expect(await stored(CLEAR, 'original'), 'kept as it is').toEqual(clear);
		expect((await stored(CLEAR, 'jpeg')).mime, 'a JPEG when JPEG is asked for').toBe('image/jpeg');
		for (const format of [undefined, 'original']) expect((await stored(SOLID, format)).mime).toBe('image/jpeg');
		await page.reload();
		await noWebp();
		await page.addScriptTag({ content: built.outputFiles[0].text });
		for (const format of [undefined, 'original']) expect(await stored(CLEAR, format), 'where the browser cannot write WebP').toEqual({ ...clear, mime: 'image/png' });
	});
}
