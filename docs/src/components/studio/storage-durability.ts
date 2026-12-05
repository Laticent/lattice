/**
 * Ask the browser to keep this site's storage, and say so when it will not (#3782 B1, #3526).
 *
 * A browser may clear a site's storage when space runs low, and Safari clears an unvisited site's
 * after about a week. `navigator.storage.persist()` asks it not to. The Studio asked in six places and
 * never read the answer, so a person whose browser said no had no way to know their decks and photos
 * could go. Every ask now goes through `askToKeepStorage`, which reads the answer and, the first time
 * the browser refuses, fires `STORAGE_REFUSED_EVENT`. The Studio shell listens and offers a backup.
 *
 * The event, not a direct toast: three of the callers load lazily, and importing the toast kernel from a
 * lazy chunk reshuffles the first-paint chunks (lib/notify.ts §NOTIFY_ACTION_EVENT). The one-tap
 * backup also lives in the shell, which owns the Workspace drawer.
 *
 * Once ever: the browser's answer rarely changes, and a warning on every photo would be noise.
 */

/** Fired on `window`, cancelable, when the browser refuses to keep this site's storage and nobody has been told yet. */
export const STORAGE_REFUSED_EVENT = 'lattice:storage-refused';

/** Set once the refusal has been reported, so it is reported once ever. */
export const STORAGE_REFUSAL_WARNED_LS = 'lattice-studio-storage-refusal-warned';

function warnedBefore(): boolean {
	try {
		return localStorage.getItem(STORAGE_REFUSAL_WARNED_LS) != null;
	} catch {
		return true; // storage we cannot read is storage we cannot mark: never risk a warning on every ask
	}
}

function markWarned(): void {
	try {
		localStorage.setItem(STORAGE_REFUSAL_WARNED_LS, String(Date.now()));
	} catch {
		/* private mode: the warning may show again next visit, which is true there */
	}
}

/**
 * Ask the browser to keep this site's storage. Resolves `true` when it will, `false` when it refused,
 * and `null` where the browser has no such API or the ask failed. The first refusal fires
 * `STORAGE_REFUSED_EVENT`, and counts as reported once a listener cancels it; never throws. `warn: false`
 * asks without reporting a refusal, and leaves the report for a later ask: a photo or video add asks so (a
 * warning there covered the next photo dialog's Add button), and so does the Studio's boot until the person
 * has decks of their own to lose.
 */
export async function askToKeepStorage({ warn = true }: { warn?: boolean } = {}): Promise<boolean | null> {
	let kept: boolean;
	try {
		const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
		if (typeof storage?.persist !== 'function') return null;
		kept = await storage.persist();
	} catch {
		return null;
	}
	// The listener cancels the event to say it told the person. One that could not (a dialog was open) leaves the
	// refusal unreported, for the next ask to try again.
	if (!kept && warn && !warnedBefore() && !window.dispatchEvent(new Event(STORAGE_REFUSED_EVENT, { cancelable: true }))) markWarned();
	return kept;
}
