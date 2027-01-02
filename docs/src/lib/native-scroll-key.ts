/** Keys a browser scrolls a document for by itself. */
const NATIVE_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const UP = new Set(['ArrowUp', 'PageUp', 'Home']);

/** One of those keys, pressed inside another document than ours: the browser's to scroll, or a control's to use. */
export function isNativeScrollKey(e: KeyboardEvent): boolean {
	return NATIVE_SCROLL_KEYS.has(e.key) && (e.target as Node | null)?.ownerDocument !== document;
}

/** Whether the browser will scroll the key's document for it: there is room that way, and nothing else takes the key (Space
 *  presses a button, Alt+Arrow is the browser's own). */
export function keyScrollsDocument(e: KeyboardEvent): boolean {
	if (!isNativeScrollKey(e) || e.altKey) return false;
	const target = e.target as Element | null;
	if (target?.closest?.('button, summary, select, input, audio, video, [role="button"]')) return false;
	const root = target?.ownerDocument?.scrollingElement;
	if (!root) return false;
	const up = UP.has(e.key) || (e.key === ' ' && e.shiftKey);
	return up ? root.scrollTop > 0 : root.scrollTop + root.clientHeight < root.scrollHeight - 1;
}
