// The copy of a photo that a live session sends, made by each browser's own encoder, and checked by the code that receives it
// (#4901). A unit test can't do this: jsdom has no image decoder. The modules are bundled at test time and run in an empty page.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const SRC = path.join(process.cwd(), 'src');
let code = '';

test.beforeAll(async () => {
	const esbuild = await import('esbuild');
	const built = await esbuild.build({
		stdin: {
			contents: `import { copyToSend } from './photo-copy'; import { checkArrived, fingerprint } from './photo-arrive'; import { MAX_SENT_BYTES, SENT_EDGE } from './photo-limits'; import { webpSupported } from '../media-import'; window.P = { copyToSend, checkArrived, fingerprint, webpSupported, MAX_SENT_BYTES, SENT_EDGE };`,
			resolveDir: path.join(SRC, 'components/studio/live'),
			loader: 'ts',
		},
		bundle: true, write: false, format: 'iife', conditions: ['@laticent/source'], tsconfigRaw: '{}', logLevel: 'error',
		plugins: [{
			name: 'at', setup(b) {
				b.onResolve({ filter: /^@\// }, (a) => {
					const base = path.join(SRC, a.path.slice(2));
					const hit = [base, `${base}.ts`, `${base}.js`, path.join(base, 'index.ts')].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
					return hit ? { path: hit } : null;
				});
			},
		}],
	});
	code = built.outputFiles[0].text;
});

type Made = { mime: string; width: number; height: number; bytes: number; from: number; fits: boolean; taken: boolean; corner: number[] } | null;
type Lab = {
	copyToSend(b: Blob, mime: string): Promise<{ blob: Blob; mime: string; width: number; height: number } | null>;
	checkArrived(b: Uint8Array, hash: string): Promise<{ width: number; height: number } | null>;
	fingerprint(b: Uint8Array): Promise<string>;
	webpSupported(): boolean;
	MAX_SENT_BYTES: number;
	SENT_EDGE: number;
};

test('a copy fits, keeps what is see-through, and the other side takes it @gecko @webkit-tablet @crosswidth', async ({ page }) => {
	await page.route('https://copy.test/', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>copy</title>' }));
	await page.goto('https://copy.test/');
	await page.addScriptTag({ content: code });
	/** Draw a picture, save it as `mime`, and make the copy. `noise`: how many of its rows are noise, which no format can pack. */
	const make = (o: { w: number; h: number; mime: string; clear?: boolean; noise: number }): Promise<Made> =>
		page.evaluate(async ({ w, h, mime, clear, noise }) => {
			const P = (window as unknown as { P: Lab }).P;
			const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
			const g = c.getContext('2d') as CanvasRenderingContext2D;
			g.fillStyle = '#3a6ea5';
			g.fillRect(0, 0, w, h);
			const d = g.createImageData(w, noise);
			let x = 12345;
			for (let i = 0; i < d.data.length; i++) {
				x = (x * 48271) % 2147483647;
				d.data[i] = i % 4 === 3 ? 255 : x & 255;
			}
			g.putImageData(d, 0, h - noise);
			if (clear) g.clearRect(0, 0, w / 4, h / 4);
			const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b as Blob), mime, 0.95));
			const made = await P.copyToSend(blob, mime);
			if (!made) return null;
			const bytes = new Uint8Array(await made.blob.arrayBuffer());
			const taken = await P.checkArrived(bytes, await P.fingerprint(bytes));
			const bmp = await createImageBitmap(made.blob);
			const o = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d') as OffscreenCanvasRenderingContext2D;
			o.drawImage(bmp, 0, 0);
			return { mime: made.mime, width: made.width, height: made.height, bytes: bytes.length, from: blob.size, fits: bytes.length <= P.MAX_SENT_BYTES && Math.max(made.width, made.height) <= P.SENT_EDGE, taken: taken?.width === made.width && taken?.height === made.height, corner: [...o.getImageData(5, 5, 1, 1).data] };
		}, o);

	const photo = await make({ w: 4032, h: 3024, mime: 'image/jpeg', noise: 1000 });
	expect(photo).toMatchObject({ mime: 'image/jpeg', width: 2560, height: 1920, fits: true, taken: true });
	expect(photo?.bytes).toBeLessThan(photo?.from ?? 0);

	const logo = await make({ w: 800, h: 400, mime: 'image/png', clear: true, noise: 1 });
	expect(logo).toMatchObject({ mime: 'image/png', width: 800, height: 400, fits: true, taken: true });
	expect(logo?.corner[3], 'the corner is still see-through').toBe(0);

	// 2400 × 1800 of noise is over 12 MB as a PNG.
	const heavy = await make({ w: 2400, h: 1800, mime: 'image/png', clear: true, noise: 1800 });
	expect(heavy).toMatchObject({ fits: true, taken: true });
	expect(heavy?.from).toBeGreaterThan(8_000_000);
	expect(heavy?.corner[3], 'the corner is still see-through').toBe(0);

	expect(await page.evaluate(() => (window as unknown as { P: Lab }).P.copyToSend(new Blob(['not a picture']), 'image/jpeg'))).toBeNull();
});
