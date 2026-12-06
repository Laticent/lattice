import { toast } from 'sonner';
import * as notifyModule from '@/lib/notify';

/**
 * End every toast a test raised, so the next test starts with none. `vitest.setup.ts` runs it after every test.
 *
 * Two stores outlive a test's unmount, and both are module-global:
 * - Sonner's `ToastState` keeps every toast that was never dismissed. A toast is dismissed only when its dwell runs
 *   out inside a mounted `Toaster` and its 200 ms exit finishes there. A test that ends sooner leaves it active, and
 *   the next test's `Toaster` replays every active toast when it subscribes.
 * - `notify.ts` keeps one slot per kind. A slot whose pill never closed stays `live`, so the next test's raise of
 *   that kind reuses the old id, and Sonner merges it into the replayed toast IN PLACE, at that toast's old position.
 *
 * Together these can bury a new Undo: Sonner prepends a new toast, but a raise that reuses a live slot's id merges into
 * the replayed toast at that toast's old index, and at index 3 or more Sonner sets `data-visible=false`, whose
 * `pointer-events: none` refuses the click. That is the error studio.controls "a settings change raises a one-click
 * Undo toast" hit in merge-queue run 47541814002. The log holds no stack, so the index there is inferred: three slots
 * alone reach index 2 at most, and the fourth entry ahead would be a pill that auto-closed in the 200 ms before its
 * Toaster unmounted, still active in Sonner's store while its slot had already moved on. `toasts.test.tsx` builds
 * that state. `toast.dismiss()` with no id dismisses every active toast, which is the half that clears it;
 * `__resetNotify` frees the slots. Neither rewinds an id, so no leftover can answer to the next test's ids.
 *
 * A file that mocks `@/lib/notify` with no `__resetNotify` gets that mock here, and Vitest throws on the missing
 * export. That file's kernel is the mock, with no slot to free, so only that throw is passed over.
 */
export function resetToasts(): void {
	toast.dismiss();
	let reset: (() => void) | undefined;
	try {
		reset = notifyModule.__resetNotify;
	} catch {
		return; // a mocked kernel without the export (ChatCost.test.tsx, ModelPicker.direct.test.tsx)
	}
	reset();
}
