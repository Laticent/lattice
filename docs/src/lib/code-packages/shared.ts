// The code-package door's shared keys and its waits hook: a leaf the eager entry, the door and its lazy chunks all
// read, so none of them imports entry.ts back. entry.ts re-exports all of it, and it rides in the entry's chunk.

import type { Entry as WaitEntry } from './wait';

/** What the Studio shows in a listed plugin's place before the plugin draws (wait.ts, D1). */
export type Waits = { withWaits: (source: string) => string; waitMarkup: (e: WaitEntry, body: string) => string | null; waitKey: (sha16: string, body: string) => string };
// Only the Studio sets it (StudioShell), so the other routes that render through here, and the door's own chunks, reach
// the placeholder code through this one reference and never carry it themselves.
let waits: Waits | null = null;
export function setWaits(w: Waits | null): void {
	waits = w;
}
export const getWaits = (): Waits | null => waits;

/** The event a preview fires each time it paints, with its document (wait-capture.ts records the plugin drawings). */
export const PREVIEW_PAINTED = 'lattice-preview-painted';

/**
 * The localStorage key that holds this browser's code-package and plugin approvals (door.ts). Here, beside the eager entry,
 * so the Studio shell can hear an approval given in another tab (a `storage` event) without loading the door, and
 * without a chunk of its own on the Studio's first load (the route budget).
 */
export const CODE_APPROVALS_KEY = 'lattice-code-package-approvals';
