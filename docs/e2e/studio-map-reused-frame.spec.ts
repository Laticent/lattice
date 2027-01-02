import { expect, test } from '@playwright/test';
import { gotoStudio, setEditorContent } from './studio-fixture';

// The slide map draws its tiles in a few shared frames (studio/preview-pool.tsx). A frame that moves to another tile still
// holds the slide it drew before, and until it has drawn the new one it must stay hidden: the tile's own sketch shows. The
// map hands every tile the whole deck, so the pool once took all of its slides for the same one, and on a slow machine a
// tile showed another slide's picture for up to 0.6 s. Read after every draw, with the processor slowed so a draw takes long.
test('a tile of the slide map never shows the slide its frame held before', async ({ page }) => {
	test.setTimeout(150_000);
	await gotoStudio(page);
	const body = [
		(n: number) => `# Review ${n}\n\nThe same words on every slide.`,
		(n: number) => `<!-- @meta{layout=cards-grid} -->\n\n## Review ${n}\n\n- One\n  - body\n- Two\n  - body\n- Three\n  - body`,
		(n: number) => `<!-- @meta{layout=bar} -->\n\n## Review ${n}\n\n- A \`$4M\`\n- B \`$3M\`\n- C \`$2M\``,
	];
	await setEditorContent(page, Array.from({ length: 40 }, (_, i) => body[i % 3](i + 1)).join('\n\n---\n\n'));
	await page.getByRole('button', { name: 'Slide map' }).click();
	await expect(page.locator('[data-map-rail] button[data-tier="live"]').first()).toBeVisible({ timeout: 40_000 });
	await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
	const { read, wrong } = await page.evaluate(async () => {
		const rail = document.querySelector('[data-map-rail] .overflow-y-scroll, [data-map-rail] .overflow-x-scroll') as HTMLElement;
		const across = rail.classList.contains('overflow-x-scroll');
		const wrong = new Set<string>();
		let read = 0;
		// What is on screen now: each visible frame, the tile it covers, and the heading it holds.
		const look = () => {
			const view = rail.getBoundingClientRect();
			const tiles = [...document.querySelectorAll<HTMLElement>('[data-map-rail] button[data-unit]')].map((b) => ({ n: Number(b.dataset.unit) + 1, r: b.getBoundingClientRect() }));
			for (const f of document.querySelectorAll<HTMLIFrameElement>('[data-map-rail] iframe')) {
				if (getComputedStyle(f).visibility === 'hidden' || f.style.opacity === '0') continue;
				const r = f.getBoundingClientRect();
				const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
				if (x < view.left || x > view.right || y < view.top || y > view.bottom) continue;
				const tile = tiles.find((t) => x > t.r.left && x < t.r.right && y > t.r.top && y < t.r.bottom);
				const shows = f.contentDocument?.querySelector('section h1, section h2')?.textContent;
				if (!tile || !shows) continue;
				read++;
				if (shows !== `Review ${tile.n}`) wrong.add(`tile ${tile.n} shows ${shows}`);
			}
		};
		// A message posted from a frame callback is answered after that frame is drawn.
		const drawn = new MessageChannel();
		let answer: () => void = () => {};
		drawn.port1.onmessage = () => answer();
		const nextDraw = () => new Promise<void>((r) => { answer = r; requestAnimationFrame(() => drawn.port2.postMessage(0)); });
		const full = across ? rail.scrollWidth : rail.scrollHeight;
		for (let at = 0; at < full; at += 500) {
			if (across) rail.scrollLeft = at;
			else rail.scrollTop = at;
			// A stop is over once its frames have been still for 1.2 s, well past the pool's own 220 ms between passes.
			let was = '';
			for (let since = performance.now(); performance.now() - since < 1200; ) {
				await nextDraw();
				look();
				const now = [...document.querySelectorAll<HTMLIFrameElement>('[data-map-rail] iframe')].map((f) => `${getComputedStyle(f).visibility}${f.contentDocument?.querySelector('section h1, section h2')?.textContent}`).join();
				if (now !== was) since = performance.now();
				was = now;
			}
		}
		return { read, wrong: [...wrong] };
	});
	expect(read, 'the map showed no frame to read').toBeGreaterThan(50);
	expect(wrong).toEqual([]);
});
