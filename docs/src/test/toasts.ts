import { toast } from 'sonner';
import { __resetNotify } from '@/lib/notify';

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
 * Together these buried a new Undo under leftovers from earlier tests: at stack index 3 or more, Sonner sets
 * `data-visible=false`, whose `pointer-events: none` refused the click (studio.controls "a settings change raises a
 * one-click Undo toast", merge-queue run 47541814002). `toast.dismiss()` with no id dismisses every active toast;
 * `__resetNotify` frees the slots. Neither rewinds an id, so no leftover can answer to the next test's ids.
 */
export function resetToasts(): void {
	toast.dismiss();
	__resetNotify();
}
