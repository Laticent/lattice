// The CDP drag the e2e specs use for a file dragged in from outside the window (Input.dispatchDragEvent takes paths, as
// the OS does). Used by deck-drop-import.spec.ts (#3942). compose-markdown-clipboard.spec.ts keeps its own inline drag:
// its drop does not depend on the dragover (measured, see `confirmOver` below).
import type { Locator, Page } from '@playwright/test';

/**
 * Drag `paths` in from outside the window to the center of `target`, then drop or cancel. `at` places the point
 * at an offset from the target's top-left corner instead of its center.
 *
 * HELD THE WAY A REAL DRAG IS HELD. A real drag sends `dragover` about every 350 ms while the
 * pointer sits still (HTML drag-and-drop processing model); a CDP drag sends only the one `dragOver` this helper
 * dispatches, so a single event the page never sees fails the test, where a real drag would bring the sign back on
 * its next `dragover`. That happened on #3920's head (1 run in 1,793, desktop, two workers): at the 820 px shot, right
 * after a real resize, no `dragover` reached the page at all (the #3463 witness logged only the 1440 shot's one). So the
 * helper waits for its `dragover` to arrive at the point it dispatched, and sends the next one
 * at the browser's own cadence while none has; if the page never saw the `dragenter` either, it enters again first.
 * The one-event helper this replaces modeled something no real drag does, which was the defect (#3942).
 * OPT IN with `confirmOver`, for a drag whose events the main window sees, and whose test needs the `dragover` itself:
 * the Studio header (the drop sign). Not the preview (its drag lands in the frame's document) and not the code editor
 * (the main window saw no dragenter there, measured): confirming those failed every time, so they keep the single
 * `dragOver`. A drop that does not depend on its `dragover` does not need it either: Compose's file drop
 * (compose-markdown-clipboard.spec.ts) still opened its deck with the first `dragover` swallowed (#3942). If nothing
 * arrives after the bound, it fails and names which event never came, rather than going on to a sign check that can
 * only time out.
 */
export async function nativeDrag(
	page: Page,
	target: Locator,
	paths: string[],
	{ drop = true, before, at, confirmOver = false }: { drop?: boolean; before?: () => Promise<void>; at?: { dx: number; dy: number }; confirmOver?: boolean } = {},
): Promise<void> {
	const box = await target.boundingBox();
	if (!box) throw new Error('drop target is not on screen');
	const x = box.x + (at ? at.dx : box.width / 2);
	const y = box.y + (at ? at.dy : box.height / 2);
	const cdp = await page.context().newCDPSession(page);
	const data = { items: [], files: paths, dragOperationsMask: 1 };
	try {
		if (confirmOver) await page.evaluate(ARM_DRAG_SEEN);
		await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data });
		await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data });
		if (confirmOver) {
			const HELD_OVERS = 10; // ten of the browser's ~350 ms dragovers: a held drag of about 3.5 s
			let seen = await page.evaluate(DRAG_SEEN, { x, y });
			for (let n = 1; !seen.over && n < HELD_OVERS; n++) {
				await new Promise((r) => setTimeout(r, 350)); // flaky-ok: paces the re-sent dragovers at the browser's ~350 ms cadence; the wait is on the signal (seen.over)
				if (!seen.enter) await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data });
				await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data });
				seen = await page.evaluate(DRAG_SEEN, { x, y });
			}
			if (!seen.over) throw new Error(`a held drag at ${Math.round(x)},${Math.round(y)} reached the page with no dragover after ${HELD_OVERS} sent (dragenter seen: ${seen.enter})`);
		}
		if (before) await before();
		if (drop) await cdp.send('Input.dispatchDragEvent', { type: 'drop', x, y, data });
		else await cdp.send('Input.dispatchDragEvent', { type: 'dragCancel', x, y, data });
	} finally {
		await cdp.detach();
	}
}

/** Start counting the drag events that reach the page, per point (`nativeDrag`'s `confirmOver`). */
const ARM_DRAG_SEEN = () => {
	const w = window as unknown as { __dragSeen?: { enter: string[]; over: string[] } };
	if (!w.__dragSeen) {
		const seen = { enter: [] as string[], over: [] as string[] };
		w.__dragSeen = seen;
		window.addEventListener('dragenter', (e) => seen.enter.push(`${Math.round(e.clientX)},${Math.round(e.clientY)}`), true);
		window.addEventListener('dragover', (e) => seen.over.push(`${Math.round(e.clientX)},${Math.round(e.clientY)}`), true);
	}
	w.__dragSeen.enter.length = 0;
	w.__dragSeen.over.length = 0;
};

/** Did a `dragenter` and a `dragover` reach the page at this point since `ARM_DRAG_SEEN`? */
const DRAG_SEEN = ({ x, y }: { x: number; y: number }) => {
	const seen = (window as unknown as { __dragSeen?: { enter: string[]; over: string[] } }).__dragSeen;
	// Within a pixel, not by exact rounding: a center on a half pixel can round one way here and the other in the event.
	const near = (p: string) => {
		const [px, py] = p.split(',').map(Number);
		return Math.abs(px - x) <= 1 && Math.abs(py - y) <= 1;
	};
	return { enter: !!seen?.enter.some(near), over: !!seen?.over.some(near) };
};
