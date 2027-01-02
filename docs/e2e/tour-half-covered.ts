import type { Page } from '@playwright/test';

/** The app's buttons the tour's bar covers in part: a piece of them shows beside the bar. A button in a list that scrolls
 *  can be anywhere, so those do not count, nor do those in a sheet's list that happens to be short. */
function halfCovered(): string[] {
	const bar = document.querySelector('.vetrina-caption')?.getBoundingClientRect();
	if (!bar) return [];
	const scrolls = (el: Element | null): boolean => {
		for (let at = el; at; at = at.parentElement) {
			const long = at.scrollHeight > at.clientHeight + 1 || at.scrollWidth > at.clientWidth + 1 || at.closest('[role="dialog"]');
			if (long && /auto|scroll/.test(getComputedStyle(at).overflow)) return true;
		}
		return false;
	};
	const found: string[] = [];
	for (const b of document.querySelectorAll('button, a[href], [role="button"], input, select')) {
		const q = b.getBoundingClientRect();
		const over = Math.min(bar.right, q.right) - Math.max(bar.left, q.left) > 1 && Math.min(bar.bottom, q.bottom) - Math.max(bar.top, q.top) > 1;
		if (!over || b.closest('.vetrina-stage')) continue;
		const corners = [q.left + 3, q.right - 3].flatMap((x) => [q.top + 3, q.bottom - 3].map((y) => [x, y]));
		const seen = corners.some(([x, y]) => (x < bar.left || x > bar.right || y < bar.top || y > bar.bottom) && b.contains(document.elementFromPoint(x, y)));
		if (!seen || scrolls(b.parentElement)) continue;
		const at = (r: DOMRect) => [r.left, r.top, r.right, r.bottom].map(Math.round).join(' ');
		found.push(`the bar (${at(bar)}) covers part of ${b.getAttribute('aria-label') ?? b.textContent?.slice(0, 30)} (${at(q)})`);
	}
	return found;
}

/** Put it in the page, as `__halfCovered()`. */
export const watchHalfCovered = (page: Page): Promise<unknown> => page.addInitScript(`window.__halfCovered = ${halfCovered}`);
export const halfCoveredNow = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __halfCovered: () => string[] }).__halfCovered());
