import { deflateSync } from 'node:zlib';
import { CHROME, expect, expectNotice, gotoStudio, noNotice, openChatAtWidth, test, waitForStudioPaint } from './studio-fixture';

// A PHOTO IN THE STUDIO CHAT, ON THE REAL SURFACE.
//
// The paperclip's "Add a photo…" opens the device's own picker (no `capture` attribute, so a phone
// offers Photo Library, Take Photo and Choose File). The picture goes through the Library's intake
// to the open deck's shelf, shows as a thumbnail, and travels to the model as an image part, with a
// note naming it `asset:<name>` so the model can put it on a slide. The model is MOCKED, not spent
// (HARD RULE #24); this spec reads the request body the mock receives.

// A real PNG, built here (zlib + CRC), so the browser's own decoder reads it — nothing is stubbed.
function makePng(w: number, h: number): Buffer {
	const crcTable = Array.from({ length: 256 }, (_, n) => {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const crc = (buf: Buffer) => {
		let c = 0xffffffff;
		for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
		return (c ^ 0xffffffff) >>> 0;
	};
	const chunk = (type: string, data: Buffer) => {
		const len = Buffer.alloc(4);
		len.writeUInt32BE(data.length);
		const body = Buffer.concat([Buffer.from(type), data]);
		const sum = Buffer.alloc(4);
		sum.writeUInt32BE(crc(body));
		return Buffer.concat([len, body, sum]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(w, 0);
	ihdr.writeUInt32BE(h, 4);
	ihdr[8] = 8; // bit depth
	ihdr[9] = 2; // RGB
	const rows = Buffer.alloc((w * 3 + 1) * h);
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows.set([(x * 255) / w, (y * 255) / h, 120], y * (w * 3 + 1) + 1 + x * 3);
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = makePng(160, 120);

const MODELS = (vision: boolean, video = false) => [{ id: 'test/model', name: 'Test Model', context_length: 100000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: [...(vision ? ['text', 'image'] : ['text']), ...(video ? ['video'] : [])] }, top_provider: { max_completion_tokens: 8000 } }];
const sse = (frames: unknown[]) => `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`;

async function seed(page: import('@playwright/test').Page, vision: boolean, video = false) {
	await page.addInitScript(() => {
		try {
			localStorage.setItem('lattice-db-or-key', 'sk-e2e-mock-not-a-real-key');
			localStorage.setItem('lattice-db-or-model', 'test/model');
			localStorage.setItem('lattice-db-dedup', 'off');
		} catch {
			/* storage unavailable — the spec fails loudly on the missing control */
		}
	});
	const bodies: { messages: { role: string; content: unknown }[] }[] = [];
	await page.route('https://openrouter.ai/**', async (route) => {
		const url = route.request().url();
		if (!url.includes('/chat/completions')) {
			await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(url.includes('/models') ? { data: MODELS(vision, video) } : { data: [] }) });
			return;
		}
		bodies.push(route.request().postDataJSON());
		await route.fulfill({
			status: 200,
			contentType: 'text/event-stream',
			body: sse([
				{ id: 'g', choices: [{ index: 0, delta: { content: 'I can see a small striped image.' } }] },
				{ id: 'g', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20, cost: 0.01 } },
			]),
		});
	});
	return bodies;
}

async function pickPhoto(page: import('@playwright/test').Page) {
	const chooser = page.waitForEvent('filechooser');
	await page.getByTestId('chat-attach-device').click();
	await (await chooser).setFiles({ name: 'Team Offsite.png', mimeType: 'image/png', buffer: PNG });
}

for (const [w, h] of [
	[1440, 900],
	[390, 844],
] as const) {
	test.describe(`at ${w}px`, () => {
		test.use({ viewport: { width: w, height: h } });

		test(`a picked photo is kept in the Library, shown, and sent to the model as an image${w === 390 ? ' @webkit-phone' : ''}`, async ({ page }) => {
			test.setTimeout(90_000);
			const bodies = await seed(page, true);
			await gotoStudio(page);
			await openChatAtWidth(page, w);
			await pickPhoto(page);

			// A thumbnail of what was picked, before anything is sent.
			const strip = page.getByTestId('chat-photo-strip');
			// The IMAGE, not the placeholder: a photo the map cannot resolve shows an `ImageOff` tile whose label
			// starts with the same words, so match the name exactly and read the decoded pixels.
			const thumb = strip.getByRole('img', { name: 'Attachment team-offsite', exact: true });
			await expect(thumb).toBeVisible({ timeout: 20_000 });
			await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth), { message: 'the thumbnail never decoded' }).toBeGreaterThan(0);
			await page.screenshot({ path: test.info().outputPath(`chat-photos-strip-${w}.png`) });

			await page.getByRole('textbox', { name: 'Message Mastro' }).fill('what is in this photo?');
			await page.getByRole('button', { name: 'Send', exact: true }).click();
			await expect(page.getByText('I can see a small striped image.')).toBeVisible({ timeout: 30_000 });

			// The sent bubble keeps the picture, and the strip is empty again.
			const sentThumb = page.getByTestId('chat-message-photos').getByRole('img', { name: 'Attachment team-offsite', exact: true });
			await expect(sentThumb).toBeVisible();
			await expect.poll(() => sentThumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
			await expect(page.getByTestId('chat-photo-strip')).toHaveCount(0);

			// What the model received: the LAST user message holds an image part (a real data URL) and a
			// note naming the asset. Its data URL is the picture, not a path.
			const sent = bodies.at(-1)?.messages.filter((m) => m.role === 'user').at(-1)?.content as { type: string; text?: string; image_url?: { url: string } }[];
			expect(Array.isArray(sent), 'the photo was sent as plain text').toBe(true);
			expect(sent.find((p) => p.type === 'image_url')?.image_url?.url).toMatch(/^data:image\/(jpeg|png|webp);base64,/);
			expect(sent.find((p) => p.type === 'text')?.text).toContain('asset:team-offsite');
			await page.screenshot({ path: test.info().outputPath(`chat-photos-sent-${w}.png`) });
		});
	});
}

test('a model that cannot read images refuses the photo before anything is sent', async ({ page }) => {
	test.setTimeout(60_000);
	const bodies = await seed(page, false);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	await pickPhoto(page);
	await expectNotice(page, /can't read photos/, { timeout: 20_000 });
	await expect(page.getByTestId('chat-photo-strip')).toHaveCount(0);
	// Nothing was sent: the refusal happens at attach time, before any message exists.
	expect(bodies).toHaveLength(0);
});

test('a photo picked before the model module loads is judged by the model, not by the placeholder status', async ({ page }) => {
	// The status paints the stored selection with `generation: 'floor'` until the model module has loaded. On a slow load
	// (seen under 4-worker load) a photo picked in that window was told "Photos and video need a cloud model…" though a
	// cloud model was connected. The module is held back here so the pick lands in that window on every run.
	test.setTimeout(60_000);
	const bodies = await seed(page, false);
	let release = () => {};
	const held = new Promise<void>((r) => {
		release = r;
	});
	// Dev serves `mastro-model.js`; the e2e build serves a hashed chunk, `mastro-model.<hash>.js`.
	let requested = 0;
	await page.route(/\/mastro-model[^/]*\.js/, async (route) => {
		requested++;
		await held;
		await route.continue();
	});
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	// The hold took: the module was asked for and is still held when the photo is picked.
	await expect.poll(() => requested, { message: 'the model chunk was never requested, so nothing was held' }).toBeGreaterThan(0);
	await pickPhoto(page);
	release();
	// Toasts are recorded, not drawn, in tests (#3952): read the notice log, not the page.
	await expectNotice(page, /can't read photos/, { timeout: 20_000 });
	expect(await noNotice(page, /need a cloud model/)).toBe(true);
	expect(bodies).toHaveLength(0);
});

// A real clip, recorded in the page (canvas -> MediaRecorder), so the browser's own decoder reads it.
async function recordClip(page: import('@playwright/test').Page, seconds: number): Promise<Buffer> {
	const b64 = await page.evaluate(async (secs) => {
		const c = document.createElement('canvas');
		c.width = 160;
		c.height = 90;
		const ctx = c.getContext('2d') as CanvasRenderingContext2D;
		const rec = new MediaRecorder(c.captureStream(15), { mimeType: 'video/webm' });
		const chunks: Blob[] = [];
		rec.ondataavailable = (e) => chunks.push(e.data);
		const done = new Promise<void>((r) => {
			rec.onstop = () => r();
		});
		rec.start();
		const t0 = performance.now();
		await new Promise<void>((resolve) => {
			const tick = () => {
				ctx.fillStyle = `hsl(${((performance.now() - t0) / 8) % 360} 70% 50%)`;
				ctx.fillRect(0, 0, 160, 90);
				if (performance.now() - t0 < secs * 1000) requestAnimationFrame(tick);
				else resolve();
			};
			tick();
		});
		rec.stop();
		await done;
		const buf = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
		let s = '';
		for (const x of buf) s += String.fromCharCode(x);
		return btoa(s);
	}, seconds);
	return Buffer.from(b64, 'base64');
}

async function pickFile(page: import('@playwright/test').Page, file: { name: string; mimeType: string; buffer: Buffer }) {
	const chooser = page.waitForEvent('filechooser');
	await page.getByTestId('chat-attach-device').click();
	await (await chooser).setFiles(file);
}

test('a short clip is attached with a poster and a length, and goes to a video model as a video part', async ({ page }) => {
	test.setTimeout(90_000);
	const bodies = await seed(page, true, true);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	const clip = await recordClip(page, 2);
	await pickFile(page, { name: 'Walkthrough.webm', mimeType: 'video/webm', buffer: clip });

	const strip = page.getByTestId('chat-photo-strip');
	const poster = strip.getByRole('img', { name: /^Video walkthrough-[a-z0-9]+$/ });
	await expect(poster).toBeVisible({ timeout: 20_000 });
	await expect.poll(() => poster.evaluate((el: HTMLImageElement) => el.naturalWidth), { message: 'the poster never decoded' }).toBeGreaterThan(0);
	await expect(strip.getByText(/^0:0[1-3]$/)).toBeVisible();
	await page.screenshot({ path: test.info().outputPath('chat-video-strip.png') });

	await page.getByRole('textbox', { name: 'Message Mastro' }).fill('what happens in this clip?');
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(page.getByText('I can see a small striped image.')).toBeVisible({ timeout: 30_000 });
	await expect(page.getByTestId('chat-message-photos').getByRole('button', { name: /^Play video walkthrough-[a-z0-9]+, 0:0\d$/ })).toBeVisible();

	const sent = bodies.at(-1)?.messages.filter((m) => m.role === 'user').at(-1)?.content as { type: string; text?: string; video_url?: { url: string } }[];
	expect(Array.isArray(sent), 'the clip was sent as plain text').toBe(true);
	expect(sent.find((p) => p.type === 'video_url')?.video_url?.url).toMatch(/^data:video\/webm;base64,/);
	expect(sent.find((p) => p.type === 'text')?.text).toContain('short video');
	await page.screenshot({ path: test.info().outputPath('chat-video-sent.png') });
});

test('a clip over the size cap is refused before it is read, and nothing is attached', async ({ page }) => {
	test.setTimeout(60_000);
	const bodies = await seed(page, true, true);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	await pickFile(page, { name: 'Long.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(16 * 1024 * 1024) });
	await expectNotice(page, /limit is 15 MB/, { timeout: 20_000 });
	await expect(page.getByTestId('chat-photo-strip')).toHaveCount(0);
	expect(bodies).toHaveLength(0);
});

test('a clip too short for a model to see is refused in words, and nothing is attached', async ({ page }) => {
	test.setTimeout(60_000);
	const bodies = await seed(page, true, true);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	// A clip under a second gives a video model no frame to read (it samples about one a second); a real iPhone clip of
	// 0.13 s made Gemini describe a kitchen. So it is refused at the door instead of sent.
	const clip = await recordClip(page, 0.5);
	await pickFile(page, { name: 'Blink.webm', mimeType: 'video/webm', buffer: clip });
	const refused = await expectNotice(page, /seconds long\. A model looks at about one frame a second/, { timeout: 20_000 });
	expect(refused.message).toMatch(/record at least 2 seconds/);
	await expect(page.getByTestId('chat-photo-strip')).toHaveCount(0);
	expect(bodies).toHaveLength(0);
});

test('a model that reads images but not video refuses a clip up front', async ({ page }) => {
	test.setTimeout(60_000);
	await seed(page, true, false);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	const clip = await recordClip(page, 2);
	await pickFile(page, { name: 'Clip.webm', mimeType: 'video/webm', buffer: clip });
	await expectNotice(page, /can't read video/, { timeout: 20_000 });
	await expect(page.getByTestId('chat-photo-strip')).toHaveCount(0);
});

test('a mixed pick judges each kind on its own: the photo attaches, the refused clip is explained', async ({ page }) => {
	test.setTimeout(60_000);
	await seed(page, true, false);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	const clip = await recordClip(page, 2);
	const chooser = page.waitForEvent('filechooser');
	await page.getByTestId('chat-attach-device').click();
	await (
		await chooser
	).setFiles([
		{ name: 'Team Offsite.png', mimeType: 'image/png', buffer: PNG },
		{ name: 'Clip.webm', mimeType: 'video/webm', buffer: clip },
	]);
	await expectNotice(page, /can't read video/, { timeout: 20_000 });
	const strip = page.getByTestId('chat-photo-strip');
	await expect(strip.getByRole('img')).toHaveCount(1, { timeout: 20_000 });
	await expect(strip.getByRole('img', { name: /^Video/ })).toHaveCount(0);
});

test('a sent clip lives in Library → Videos, survives a reload, and Regenerate re-sends it from the shelf', async ({ page }) => {
	test.setTimeout(120_000);
	const bodies = await seed(page, true, true);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	const clip = await recordClip(page, 2);
	await pickFile(page, { name: 'Walkthrough.webm', mimeType: 'video/webm', buffer: clip });
	await expect(page.getByTestId('chat-photo-strip').getByRole('img', { name: /^Video walkthrough-[a-z0-9]+$/ })).toBeVisible({ timeout: 20_000 });
	await page.getByRole('textbox', { name: 'Message Mastro' }).fill('what happens in this clip?');
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(page.getByText('I can see a small striped image.')).toBeVisible({ timeout: 30_000 });
	const videoPart = (i: number) => (bodies[i]?.messages.filter((m) => m.role === 'user').at(-1)?.content as { type: string; video_url?: { url: string } }[] | undefined)?.find((p) => p.type === 'video_url')?.video_url?.url;
	expect(videoPart(0)).toMatch(/^data:video\/webm;base64,/);

	// A reload empties every in-memory copy: what is left is what the shelf and the thread kept.
	await page.reload();
	await waitForStudioPaint(page); // `reload` returns at the load event, before the Studio hydrates (F3)
	await openChatAtWidth(page, 1440);
	const playBtn = page.getByTestId('chat-message-photos').getByRole('button', { name: /^Play video walkthrough-[a-z0-9]+, 0:0\d$/ });
	const poster = playBtn.locator('img');
	await expect(poster).toBeVisible({ timeout: 20_000 });
	await expect.poll(() => poster.evaluate((el: HTMLImageElement) => el.naturalWidth), { message: 'the poster never decoded' }).toBeGreaterThan(0);

	// The clip on a sent message plays in place: the tile was a poster with a play mark that did nothing (#2691).
	await playBtn.click();
	const player = page.getByTestId('chat-message-video');
	await expect(player).toBeVisible();
	await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.readyState), { message: 'the clip never loaded' }).toBeGreaterThanOrEqual(2);
	await page.screenshot({ path: test.info().outputPath('chat-video-playing.png') });

	await page.getByRole('button', { name: 'Regenerate last reply' }).click();
	await expect.poll(() => bodies.length, { timeout: 30_000 }).toBe(2);
	expect(videoPart(1), 'Regenerate dropped the clip').toMatch(/^data:video\/webm;base64,/);
	expect(videoPart(1)).toBe(videoPart(0));
	expect(await noNotice(page, /left the Library/)).toBe(true);

	// And it is a Library asset: on the Videos tab, with a length, and playable.
	await page.getByRole('button', { name: CHROME.library }).click();
	await page.getByRole('tab', { name: 'Media', exact: true }).click();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'Videos' }).click();
	const card = page.locator('[data-media-card^="walkthrough-"]');
	await expect(card).toBeVisible();
	await expect(card).toContainText(/0:0[1-3]/);
	await expect(page.getByRole('button', { name: 'Filter' })).toBeVisible();
	await card.getByRole('button', { name: /^Play walkthrough-/ }).click();
	await expect(card.locator('video')).toBeVisible();
	// A playing clip is not the 88px still strip: it takes its own proportions (a portrait phone clip was a sliver).
	expect((await card.locator('video').boundingBox())?.height ?? 0).toBeGreaterThan(120);
	await page.screenshot({ path: test.info().outputPath('library-videos.png') });
});

test('the Library adds a clip from its own picker, and the Images tab does not list it', async ({ page }) => {
	test.setTimeout(90_000);
	await seed(page, true, true);
	await gotoStudio(page);
	const clip = await recordClip(page, 2);
	await page.getByRole('button', { name: CHROME.library }).click();
	await page.getByRole('tab', { name: 'Media', exact: true }).click();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'Videos' }).click();
	await page.getByTestId('library-import-input').setInputFiles({ name: 'Site Visit.webm', mimeType: 'video/webm', buffer: clip });
	await expect(page.locator('[data-media-card="site-visit"]')).toBeVisible({ timeout: 20_000 });
	await page.getByRole('tab', { name: 'Media', exact: true }).click();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'Images' }).click();
	await expect(page.locator('[data-media-card="site-visit"]')).toHaveCount(0);
	await page.getByRole('tab', { name: 'All', exact: true }).click();
	await expect(page.locator('[data-media-card="site-visit"]')).toBeVisible();
});

test('a clip taken out of the strip before it is sent is not left in the Library', async ({ page }) => {
	test.setTimeout(90_000);
	await seed(page, true, true);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	const clip = await recordClip(page, 2);
	await pickFile(page, { name: 'Draft.webm', mimeType: 'video/webm', buffer: clip });
	const strip = page.getByTestId('chat-photo-strip');
	await expect(strip.getByRole('img', { name: /^Video draft-[a-z0-9]+$/ })).toBeVisible({ timeout: 20_000 });
	await strip.getByRole('button', { name: /^Remove draft-/ }).click();
	await expect(strip).toHaveCount(0);
	await page.getByRole('button', { name: CHROME.library }).click();
	await page.getByRole('tab', { name: 'Media', exact: true }).click();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'Videos' }).click();
	await expect(page.getByText('No videos yet')).toBeVisible();
	await expect(page.locator('[data-media-card^="draft-"]')).toHaveCount(0);
});

/** A real MP4 a real browser recorded (MediaRecorder), as bytes. */
async function recordMp4(page: import('@playwright/test').Page, seconds: number): Promise<Buffer> {
	const b64 = await page.evaluate(async (secs) => {
		const c = document.createElement('canvas');
		c.width = 160;
		c.height = 90;
		const ctx = c.getContext('2d') as CanvasRenderingContext2D;
		const rec = new MediaRecorder(c.captureStream(15), { mimeType: 'video/mp4' });
		const chunks: Blob[] = [];
		rec.ondataavailable = (e) => chunks.push(e.data);
		const done = new Promise<void>((r) => {
			rec.onstop = () => r();
		});
		rec.start();
		const t0 = performance.now();
		await new Promise<void>((resolve) => {
			const tick = () => {
				ctx.fillStyle = `hsl(${((performance.now() - t0) / 8) % 360} 70% 50%)`;
				ctx.fillRect(0, 0, 160, 90);
				if (performance.now() - t0 < secs * 1000) requestAnimationFrame(tick);
				else resolve();
			};
			tick();
		});
		rec.stop();
		await done;
		const buf = new Uint8Array(await new Blob(chunks, { type: 'video/mp4' }).arrayBuffer());
		let s = '';
		for (const x of buf) s += String.fromCharCode(x);
		return btoa(s);
	}, seconds);
	return Buffer.from(b64, 'base64');
}

const COORDS = '+37.7749-122.4194+016.000/';
const u32 = (n: number) => Buffer.from([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const mp4Box = (type: string, ...payload: Buffer[]) => {
	const body = Buffer.concat(payload);
	return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'latin1'), body]);
};

/** The clip with a phone's two location shapes appended INSIDE its `moov`: Apple's `meta`/`keys`/`ilst` and `udta`/`©xyz`. */
function withLocation(mp4: Buffer): Buffer {
	let at = 0;
	while (at + 8 <= mp4.length) {
		const size = mp4.readUInt32BE(at);
		if (mp4.toString('latin1', at + 4, at + 8) === 'moov') {
			const apple = mp4Box('meta', mp4Box('hdlr', u32(0), Buffer.from('mdta'), Buffer.alloc(12)), mp4Box('keys', u32(0), u32(1), mp4Box('mdta', Buffer.from('com.apple.quicktime.location.ISO6709'))), mp4Box('ilst', mp4Box('\u0000\u0000\u0000\u0001', mp4Box('data', u32(1), u32(0), Buffer.from(COORDS)))));
			const android = mp4Box('udta', mp4Box('©xyz', Buffer.from([0, 26, 0, 0]), Buffer.from(COORDS)));
			const added = Buffer.concat([apple, android]);
			const moov = Buffer.concat([u32(size + added.length), mp4.subarray(at + 4, at + size), added]);
			return Buffer.concat([mp4.subarray(0, at), moov, mp4.subarray(at + size)]);
		}
		if (size < 8) break;
		at += size;
	}
	throw new Error('the recorded MP4 has no moov box');
}

test("a clip's location data is overwritten before it is stored, and the clip still plays", async ({ page }) => {
	test.setTimeout(90_000);
	await seed(page, true, true);
	await gotoStudio(page);
	const recorded = await recordMp4(page, 2);
	expect(recorded.toString('latin1', 4, 8), 'this Chromium did not record an MP4').toBe('ftyp');
	const dirty = withLocation(recorded);
	expect(dirty.toString('latin1')).toContain(COORDS);

	await page.getByRole('button', { name: CHROME.library }).click();
	await page.getByRole('tab', { name: 'Media', exact: true }).click();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'Videos' }).click();
	await page.getByTestId('library-import-input').setInputFiles({ name: 'Site Visit.mp4', mimeType: 'video/mp4', buffer: dirty });
	// It was probed after cleaning: a card with a length means the cleaned clip still decodes.
	const card = page.locator('[data-media-card="site-visit"]');
	await expect(card).toBeVisible({ timeout: 20_000 });
	await expect(card).toContainText(/0:0[1-3]/);

	const stored = Buffer.from(
		await page.evaluate(
			() =>
				new Promise<string>((resolve, reject) => {
					const r = indexedDB.open('lattice-workbench');
					r.onerror = () => reject(r.error);
					r.onsuccess = () => {
						const q = r.result.transaction('assets').objectStore('assets').index('kind').getAll('video');
						q.onsuccess = async () => {
							const rec = (q.result as { blob?: Blob }[])[0];
							const buf = new Uint8Array(await (await (window as unknown as { __latticeRowBlob: (row: unknown) => Promise<Blob> }).__latticeRowBlob(rec)).arrayBuffer());
							let s = '';
							for (const x of buf) s += String.fromCharCode(x);
							resolve(btoa(s));
						};
					};
				}),
		),
		'base64',
	);
	expect(stored.length, 'same length: nothing shifted').toBe(dirty.length);
	expect(stored.toString('latin1')).not.toContain('37.7749');
	expect(stored.toString('latin1')).not.toContain('com.apple.quicktime.location');
	expect(stored.toString('latin1')).toContain('free');
	// And it plays.
	await card.getByRole('button', { name: 'Play site-visit' }).click();
	await expect(card.locator('video')).toBeVisible();
	await expect.poll(() => card.locator('video').evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
});

// ── The attach control: two paths, from this device and from the Library ─────────────────────────────────────────────

const libraryButton = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Attach from your Library' });

test('the composer has two attach controls, and the paperclip is the native picker itself with no menu of ours in between', async ({ page }) => {
	test.setTimeout(60_000);
	await seed(page, true, true);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	const device = page.getByTestId('chat-attach-device');
	await expect(device).toHaveAttribute('aria-label', 'Attach from this device');
	await expect(libraryButton(page)).toBeVisible();
	// The old one-menu paperclip is gone: no menu, no docs search, no "Add a file…" row.
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect(page.getByPlaceholder('Search your docs…')).toHaveCount(0);

	// iOS anchors its native sheet to the input that was TAPPED. So the input is the paperclip's own box (invisible, over the
	// icon), real and receiving the tap, not `hidden` and not reached by a `click()` from a menu of ours (on a real iPhone
	// the sheet then floated mid-screen, above the tap, in two recordings).
	const box = await device.boundingBox();
	expect(box && box.width >= 24 && box.height >= 24, JSON.stringify(box)).toBe(true);
	await expect(device).toHaveCSS('opacity', '0');
	await expect(device).not.toHaveCSS('pointer-events', 'none');
	const accept = await device.getAttribute('accept');
	expect(accept).toContain('image/*');
	expect(accept).toContain('video/*');
	expect(accept).toContain('.pdf');

	// One tap, and the browser's own chooser is open (multiple files allowed). Nothing of ours opens first.
	const chooser = page.waitForEvent('filechooser');
	await device.click();
	expect((await chooser).isMultiple()).toBe(true);
	await expect(page.getByTestId('chat-attach')).toHaveCount(0);

	// The Library is the other control, and it opens straight onto the Library picker.
	await libraryButton(page).click();
	await expect(page.getByTestId('chat-attach').getByText('From your Library')).toBeVisible();
	await expect(page.getByTestId('chat-attach').getByRole('tab')).toHaveCount(3);
});

test.describe('the composer on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('the field is bare inside the composer\'s one border, in light and in dark', async ({ page }) => {
		test.setTimeout(60_000);
		await seed(page, true, true);
		await gotoStudio(page);
		await openChatAtWidth(page, 390);
		const field = page.getByLabel('Message Mastro');
		for (const mode of ['light', 'dark']) {
			await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
			// The shadcn Textarea fills itself in dark mode (`dark:bg-input/30`); inside the composer's own border that read as a
			// box in a box, in dark only.
			await expect(field, mode).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		}
	});

	test('the field has its own full-width line, and a tap anywhere on the Library button never reaches the file input beside it @crosswidth @webkit-phone', async ({ page }) => {
		test.setTimeout(60_000);
		await seed(page, true, true);
		await gotoStudio(page);
		await openChatAtWidth(page, 390);
		// The phone's sheet slides in: measure once ITS animations have finished. Only the sheet's: the page also runs
		// animations that never finish (the editor's drawn caret blinks for as long as the editor lacks focus, #3128), and a
		// wait on every animation in the document never resolves.
		await page.getByLabel('Message Mastro').evaluate((el) => {
			const sheet = el.closest('[role="dialog"]');
			if (!sheet) throw new Error('the chat field is not inside its sheet');
			return Promise.all(sheet.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null)));
		});
		const field = await page.getByLabel('Message Mastro').boundingBox();
		const device = await page.getByTestId('chat-attach-device').boundingBox();
		const library = await libraryButton(page).boundingBox();
		if (!field || !device || !library) throw new Error('composer controls not laid out');
		// The field is not squeezed beside the buttons: it is wider than the buttons' bar and sits above it.
		expect(field.width, JSON.stringify(field)).toBeGreaterThan(280);
		expect(field.y + field.height, JSON.stringify({ field, device, library })).toBeLessThanOrEqual(device.y);
		expect(device.y).toBeCloseTo(library.y, 0);
		// Tap targets: 32px, and 8px of clear space between the two attach controls (iOS adjusts a tap toward the nearest
		// clickable thing, so a 2px gap lets a Library tap land on the input).
		expect(device.width).toBeGreaterThanOrEqual(32);
		expect(library.width).toBeGreaterThanOrEqual(32);
		expect(library.x - (device.x + device.width)).toBeGreaterThanOrEqual(8);
		// Hit-test the Library button's centre and the corners of its box (inset past the rounding): each resolves to the button, never the file input.
		const hits = await page.evaluate(
			({ x, y, w, h }) =>
				[
					[x + w / 2, y + h / 2],
					[x + 5, y + 5],
					[x + w - 5, y + 5],
					[x + 5, y + h - 5],
					[x + w - 5, y + h - 5],
				].map(([px, py]) => {
					const el = document.elementFromPoint(px, py);
					return el?.closest('button')?.getAttribute('aria-label') ?? el?.getAttribute('data-testid') ?? el?.tagName;
				}),
			{ x: library.x, y: library.y, w: library.width, h: library.height },
		);
		expect(hits).toEqual(Array(5).fill('Attach from your Library'));
		// And a real tap there opens the Library, not the browser's chooser.
		let chooser = false;
		page.on('filechooser', () => {
			chooser = true;
		});
		await page.mouse.click(library.x + library.width / 2, library.y + library.height / 2);
		await expect(page.getByTestId('chat-attach')).toBeVisible();
		expect(chooser).toBe(false);
	});
});

test('a document picked from the device becomes a grounding chip, and a photo picked beside it a thumbnail', async ({ page }) => {
	test.setTimeout(60_000);
	await seed(page, true, true);
	await gotoStudio(page);
	await openChatAtWidth(page, 1440);
	const chooser = page.waitForEvent('filechooser');
	await page.getByTestId('chat-attach-device').click();
	await (await chooser).setFiles([
		{ name: 'Brief.md', mimeType: 'text/markdown', buffer: Buffer.from('# Brief\n\nCobalt, restrained.') },
		{ name: 'Team Offsite.png', mimeType: 'image/png', buffer: PNG },
	]);
	await expect(page.getByRole('button', { name: 'Remove Brief.md' })).toBeVisible({ timeout: 20_000 }); // the grounding chip (its name also appears in a notice)
	await expect(page.getByTestId('chat-photo-strip').getByRole('img', { name: /team-offsite/ })).toBeVisible({ timeout: 20_000 });
});

for (const [w, h] of [
	[1440, 900],
	[820, 1000],
	[390, 844],
] as const) {
	test(`from the Library: attach a photo, a clip and a file by tapping, and taking the clip off keeps it in the Library at ${w}px`, async ({ page }) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width: w, height: h });
		await seed(page, true, true);
		await gotoStudio(page);

		// One of each already in the Library (written the way the importers write them), before the chat opens.
		const clip = await recordClip(page, 2);
		await page.evaluate(
			async ({ png, webm }) => {
				const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
				const db: IDBDatabase = await new Promise((res, rej) => {
					const r = indexedDB.open('lattice-workbench');
					r.onsuccess = () => res(r.result);
					r.onerror = () => rej(r.error);
				});
				await new Promise<void>((resolve, reject) => {
					const t = db.transaction('assets', 'readwrite');
					const st = t.objectStore('assets');
					st.put({ id: 'm_img', kind: 'image', name: 'team-offsite', scope: 'library', blob: new Blob([bytes(png)], { type: 'image/png' }), mime: 'image/png', bytes: bytes(png).length, width: 160, height: 120, sourceName: 'Team Offsite.png', original: true, addedAt: 3 });
					st.put({ id: 'm_vid', kind: 'video', name: 'walk', scope: 'library', blob: new Blob([bytes(webm)], { type: 'video/webm' }), mime: 'video/webm', bytes: bytes(webm).length, width: 160, height: 90, sourceName: 'Walk.webm', original: true, durationMs: 2000, addedAt: 2 });
					st.put({ id: 'm_big', kind: 'video', name: 'img-4526', scope: 'library', blob: new Blob([bytes(webm)], { type: 'video/webm' }), mime: 'video/webm', bytes: 17_195_008, width: 160, height: 90, sourceName: 'IMG_4526.mov', original: true, durationMs: 9000, addedAt: 1 });
					st.put({ id: 'r_doc', kind: 'refdoc', name: 'Guide.md', docKind: 'text', text: '# Guide', bytes: 7, addedAt: 1 });
					t.oncomplete = () => resolve();
					t.onerror = () => reject(t.error);
				});
			},
			{ png: PNG.toString('base64'), webm: clip.toString('base64') },
		);
		await openChatAtWidth(page, w);

		await page.screenshot({ path: test.info().outputPath(`chat-composer-${w}.png`) });
		await libraryButton(page).click();
		const panel = page.getByTestId('chat-attach');
		await expect(panel.getByText('From your Library')).toBeVisible();
		// The popover stays inside the screen at every width.
		const box = await panel.boundingBox();
		expect(box && box.x >= 8 && box.x + box.width <= w - 8 && box.y >= 0 && box.y + box.height <= h, JSON.stringify(box)).toBe(true); // clear of the screen edge, not flush
		await page.screenshot({ path: test.info().outputPath(`chat-attach-library-${w}.png`) });

		await panel.getByRole('button', { name: /^Attach team-offsite/ }).click();
		await panel.getByRole('tab', { name: /^Videos/ }).click();
		// A clip that is too big says so in plain words with the number that matters, at full strength: the reason is not
		// inside the faded part of the row, not red-on-dark, and not tiny (a real iPhone clip, 9 s and 16.4 MB, was refused
		// in 10px red text under a half-faded row, and a tester could not read it).
		const why = panel.getByTestId('clip-refusal');
		await expect(why).toHaveText('This video is 16.4 MB and the limit is 15 MB. Trim it to about 7 seconds or less, then add it again.');
		for (const mode of ['light', 'dark']) {
			await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
			const look = await why.evaluate((el) => {
				let faded = 1;
				for (let n: Element | null = el; n && n.tagName !== 'BODY'; n = n.parentElement) faded *= Number(getComputedStyle(n).opacity);
				const name = el.closest('li')?.querySelector('span.truncate');
				return { size: Number.parseFloat(getComputedStyle(el).fontSize), faded, color: getComputedStyle(el).color, nameColor: name ? getComputedStyle(name).color : '' };
			});
			expect(look.size, `${mode} ${JSON.stringify(look)}`).toBeGreaterThanOrEqual(12);
			expect(look.faded, `${mode} ${JSON.stringify(look)}`).toBeGreaterThanOrEqual(0.99);
			expect(look.color, `${mode}: the reason reads in the same strong color as the clip name`).toBe(look.nameColor);
			await page.screenshot({ path: test.info().outputPath(`chat-attach-refusal-${mode}-${w}.png`) });
		}
		// Refused, but still reachable by keyboard, and its name carries the reason (a disabled button is skipped by Tab).
		const refused = panel.getByRole('button', { name: /^Attach img-4526\. This video is 16\.4 MB/ });
		await expect(refused).toBeDisabled();
		await expect(refused).not.toHaveAttribute('disabled', /.*/);
		await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
		await panel.getByRole('button', { name: /^Attach walk/ }).click();
		await panel.getByRole('tab', { name: /^Files/ }).click();
		await panel.getByRole('button', { name: /^Attach Guide\.md/ }).click();
		// What is attached is checked in the list, and shown on the message.
		await expect(panel.getByRole('button', { name: /^Remove Guide\.md/ })).toHaveAttribute('aria-pressed', 'true');
		await page.keyboard.press('Escape');
		await expect(panel).toBeHidden();
		const strip = page.getByTestId('chat-photo-strip');
		await expect(strip.getByRole('img', { name: /team-offsite/ })).toBeVisible();
		await expect(strip.getByRole('img', { name: /^Video walk/ })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Remove Guide.md' })).toBeVisible();

		// Taking the Library clip off the message does NOT delete it from the Library.
		await strip.getByRole('button', { name: /^Remove walk/ }).click();
		await expect(strip.getByRole('img', { name: /^Video walk/ })).toHaveCount(0);
		const stillThere = await page.evaluate(
			() =>
				new Promise<boolean>((resolve, reject) => {
					const r = indexedDB.open('lattice-workbench');
					r.onerror = () => reject(r.error);
					r.onsuccess = () => {
						const q = r.result.transaction('assets').objectStore('assets').get('m_vid');
						q.onsuccess = () => resolve(!!q.result);
					};
				}),
		);
		expect(stillThere, 'the clip is still in the Library').toBe(true);
	});
}
