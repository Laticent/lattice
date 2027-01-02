// The iOS save state download.js and its lazy iOS half (download-ios.js) share. A leaf, so the lazy
// half reads it without importing download.js back (a cycle: the quality gate's no-circular rule).
// download.js re-exports all of it, so callers keep importing from there.

const nav = () => (typeof navigator === 'undefined' ? null : navigator);

/** Every iPhone and iPad browser saves through the share sheet — Safari included. The owner's
 *  call (2026-10-06): one native iOS save, the same in every iOS browser, rather than a
 *  one-tap download in Safari and a share sheet everywhere else. Every iOS browser is Safari's
 *  engine; the difference was only which ones drop the file name (Firefox does). */
export function iosNeedsShareSheet(ua = nav()?.userAgent || '', platform = nav()?.platform || '', touchPoints = nav()?.maxTouchPoints || 0) {
	return isIOSLike(ua, platform, touchPoints);
}

// The iOS "Save" toast a save is waiting on (download-ios.js), so a surface that moves on —
// the Share sheet switching format or closing — can retire it. Kept here, not in the lazy iOS
// chunk, so ShareSheet can call it without loading that chunk. The handle comes back from
// notify.ts's NOTIFY_ACTION_EVENT listener; the dismissal goes out as its NOTIFY_DISMISS_EVENT.
/** @type {unknown} */
let pendingSave = null;
let pendingAt = 0;

/** Retire the waiting iOS Save toast, if there is one. */
export function dismissPendingSave() {
	if (pendingSave && typeof window !== 'undefined') {
		window.dispatchEvent(new CustomEvent('feybon:notify-dismiss', { detail: { handle: pendingSave } }));
	}
	pendingSave = null;
}

/** Record the toast a new iOS save is waiting on. A raise into notify's still-live action slot
 *  reuses its id, so the handle can be the SAME toast: retiring it then would remove the toast
 *  just raised (the second export in a row showed nothing at all). Only a different toast is
 *  retired. @param {unknown} handle */
export function setPendingSave(handle) {
	if (handle !== pendingSave) dismissPendingSave();
	pendingSave = handle;
	pendingAt = Date.now();
}

/** Whether a Save toast is waiting (download-ios.js starts a new batch when none is). */
export function hasPendingSave() {
	return pendingSave !== null;
}

/** Whether that toast can still be on the screen. It lasts 30 s (download-ios.js) and does not say when it lapses. */
export function saveToastIsUp() {
	return pendingSave !== null && Date.now() - pendingAt < 35_000;
}
/** Forget the waiting toast without retiring it — it closed itself on the tap. */
export function clearPendingSave() {
	pendingSave = null;
}

/** iPhone, iPod or iPad. iPadOS 13+ reports as a Mac, so touch points disambiguate. A desktop mode
 *  can rewrite the user agent to a Mac's but leave `platform` as the device's own: Firefox for iOS
 *  (161, desktop site on) sends `Macintosh` with platform `iPhone`, measured on the owner's iPhone. */
export function isIOSLike(ua = nav()?.userAgent || '', platform = nav()?.platform || '', touchPoints = nav()?.maxTouchPoints || 0) {
	return /iPad|iPhone|iPod/.test(ua) || /^(iPhone|iPad|iPod)/.test(platform) || (platform === 'MacIntel' && touchPoints > 1);
}
