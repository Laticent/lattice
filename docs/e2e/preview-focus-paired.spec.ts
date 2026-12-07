import { expect, gotoStudio, LIVE_PREVIEW, test, typeDeck } from './studio-fixture';

// THE PREVIEW NEVER PAIRS ONE TEXT'S SLIDE NUMBER WITH ANOTHER TEXT'S SLIDES. The editor feeds the focus hub its
// newest text and caret at once; the shell's `source`, which the preview renders, follows in a transition. On a phone,
// an edit in Source then a tap on Preview drew the OLD deck at the NEW slide number first: a whole render of a slide
// nobody asked for (the Welcome deck's slide 3 under a three-slide deck), seconds on a slow device or a chart slide, and
// it held chunk-load.spec.ts:99 past its budget under load (StudioShell.tsx, "PAIRED WITH THE TEXT THIS RENDER SHOWS").
//
// Deck A has five slides, deck B three. Typing B replaces A with the caret at B's end, so B's focus is slide 3. On the
// way the frame passes through A's own states: the helper's tap into the editor (its middle; the test steps back to A's
// slide 1 first, so the editor opens on A's tall first slide and the tap lands in it) and its select-all (the caret at
// A's end, A's slide 5). A's slides 2 to 4 are reachable by no
// caret the edit makes, so A's slide 3 is only ever drawn by the stale pairing. Every heading the frame shows is recorded
// by an observer inside it, so a state that lasts one frame is still caught.
const deck = (tag: string, n: number, firstLines = 0) =>
	Array.from({ length: n }, (_, i) => `## ${tag} ${['alpha', 'beta', 'gamma', 'delta', 'epsilon'][i]}${i === 0 ? '\n'.repeat(firstLines) : ''}`).join('\n\n---\n\n');
const A = deck('Old', 5, 120);
const B = deck('New', 3);

test('an edit made in Source never draws the old deck at the new slide number @crosswidth @webkit-phone', async ({ page }) => {
	await gotoStudio(page);
	await typeDeck(page, A);
	const frame = page.frameLocator(LIVE_PREVIEW);
	await expect(frame.getByRole('heading', { name: 'Old epsilon' })).toBeVisible();
	// Back to A's slide 1, so the editor opens on A's tall first slide and the helper's tap lands there.
	for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Previous slide' }).first().click();
	await expect(frame.getByRole('heading', { name: 'Old alpha' })).toBeVisible();

	// One observer per frame document, re-attached when the frame loads a new one, all writing to the page's own list.
	await page.evaluate((sel) => {
		const seen: string[] = ((window as unknown as { __headsSeen: string[] }).__headsSeen = []);
		const docs = new WeakSet<Document>();
		const record = (doc: Document | null | undefined) => {
			for (const h of doc?.querySelectorAll('section h2') ?? []) seen.push(h.textContent?.trim() ?? '');
		};
		const attach = () => {
			const fr = document.querySelector(sel) as HTMLIFrameElement | null;
			const doc = fr?.contentDocument;
			if (!fr || !doc || docs.has(doc)) return;
			docs.add(doc);
			record(doc);
			new MutationObserver(() => record(fr.contentDocument)).observe(doc, { subtree: true, childList: true, characterData: true });
			fr.addEventListener('load', attach, { once: true });
		};
		attach();
		new MutationObserver(attach).observe(document.body, { subtree: true, childList: true });
	}, LIVE_PREVIEW);

	// THE RACE, MADE TO HAPPEN. The stale pairing needs a shell render between the hub's update and the transition that
	// carries `source`; on an idle machine that window is a few milliseconds and the bug showed in 3 runs of 12. A CPU
	// slowed sixfold widens it, so on Chromium (which can be slowed over CDP) a build without the fix fails every run.
	// WebKit cannot be slowed this way and keeps the plain race.
	const cdp = page.context().browser()?.browserType().name() === 'chromium' ? await page.context().newCDPSession(page) : null;
	await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 6 });
	await typeDeck(page, B);
	await expect(frame.getByRole('heading', { name: 'New gamma' })).toBeVisible();
	await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 });
	const seen = await page.evaluate(() => (window as unknown as { __headsSeen: string[] }).__headsSeen);
	expect(seen, 'the observer saw the edit land').toContain('New gamma');
	expect(seen.filter((h) => /^Old (beta|gamma|delta)$/.test(h)), 'A’s slides 2 to 4 show only when B’s slide number is paired with A’s text').toEqual([]);
});
