/**
 * The storage-refusal event's name, on its own so the Studio shell can listen for it without loading
 * storage-durability.ts at startup (it loads that module only when it asks, off the boot path).
 */

/** Fired on `window`, cancelable, when the browser refuses to keep this site's storage and nobody has been told yet. */
export const STORAGE_REFUSED_EVENT = 'lattice:storage-refused';
