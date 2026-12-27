import type { Page } from '@playwright/test';
import { expect, LIVE_PREVIEW } from './studio-fixture';

// ── The glow recorder ─────────────────────────────────────────────────────────────────────────
//
// On every animation frame of the Studio page, for every finish layer in every same-origin frame
// (the editor preview and Present's live frame), it notes whether the finish layer shows the baked glow and whether it is
// visible (its frame is laid out, not transparent, and it is inside the frame's viewport). A finish layer whose glow
// changes between two frames in which it was visible both times is a violation.

/** Runs in the page: `page.evaluate(recordGlows)`, or `page.addInitScript(recordGlows)` to record from the first frame. */
export function recordGlows() {
	if (window.top !== window) return; // an init script runs in every frame; the page reads them all
	type Rec = { violations: string[]; bakedSeen: number; frames: number };
	const rec: Rec = { violations: [], bakedSeen: 0, frames: 0 };
	(window as unknown as { __glowRec: Rec }).__glowRec = rec;
	const ids = new WeakMap<Element, number>();
	let next = 0;
	const last = new Map<number, { baked: string; visible: boolean }>();
	const frameVisible = (f: HTMLIFrameElement) => f.checkVisibility({ opacityProperty: true, visibilityProperty: true });
	const tick = () => {
		// Scheduled first: a frame torn down mid-read throws (Firefox: "can't access dead object"), and a throw here
		// must not end the recording.
		requestAnimationFrame(tick);
		rec.frames++;
		for (const f of document.querySelectorAll('iframe')) {
			try {
				record(f);
			} catch {
				// a frame being replaced this instant; the next frame reads its successor
			}
		}
	};
	const visibleIn = (f: HTMLIFrameElement, doc: Document, bd: Element) => {
		const r = bd.getBoundingClientRect();
		const vw = doc.defaultView?.innerWidth ?? 0;
		const vh = doc.defaultView?.innerHeight ?? 0;
		const inside = r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
		return inside && frameVisible(f) && bd.checkVisibility();
	};
	const record = (f: HTMLIFrameElement) => {
		const doc = f.contentDocument;
		if (!doc) return;
		for (const bd of doc.querySelectorAll('section.finish > .finish-layer')) {
			if (!ids.has(bd)) ids.set(bd, next++);
			const id = ids.get(bd) as number;
			const visible = visibleIn(f, doc, bd);
			const baked = bd.getAttribute('data-glow-baked') ?? '';
			const before = last.get(id);
			if (before?.visible && visible && before.baked !== baked) {
				rec.violations.push(`frame ${rec.frames}: finish layer ${id} in ${f.className || 'iframe'} changed from "${before.baked ? 'baked' : 'css'}" to "${baked ? 'baked' : 'css'}" while visible`);
			}
			if (visible && baked && f.closest('[role="dialog"]')) rec.bakedSeen++;
			last.set(id, { baked, visible });
		}
	};
	requestAnimationFrame(tick);
}

/** Let the recorder see `n` more animation frames, so a change on the slide now showing would be on the record. */
export async function framesPass(page: Page, n: number) {
	const start = (await recorded(page)).frames;
	await expect.poll(async () => (await recorded(page)).frames - start, { timeout: 10_000 }).toBeGreaterThanOrEqual(n);
}

export const recorded = (page: Page) => page.evaluate(() => (window as unknown as { __glowRec: { violations: string[]; bakedSeen: number; frames: number } }).__glowRec);

/** Pictures the editor preview has decoded, so it can show them. */
export const previewDecoded = (page: Page) =>
	page.evaluate((sel) => ((document.querySelector(sel) as HTMLIFrameElement | null)?.contentWindow as (Window & { __feybonGlowLocal?: { decoded: Set<string> } }) | null)?.__feybonGlowLocal?.decoded.size ?? 0, LIVE_PREVIEW);
