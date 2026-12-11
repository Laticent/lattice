// OPEN A DOCUMENT THE AUTHOR KEEPS IN THE CAPTURE SHELL, WHEN THE PAGE HAS A POLICY.
//
// The Studio's export capture frame (deck-export.js `createCaptureFrame`) and its vector Print frame
// (PrintOptionsPanel.tsx) both lay the deck out with its runtime drawing plugin figures in-page, as the CLI does. Written
// as `srcdoc`, either frame inherits the page's policy (docs/scripts/csp.mjs), which never grants `'unsafe-eval'`, and
// function-plot compiles each formula with `new Function`: every plot exported, and printed, as its source. So on a page
// with a policy the frame loads the capture shell from beside the runtime and the document is written into it
// (lib/export/capture-frame-shell.mjs has the policy and the reasoning). A page with no policy keeps `srcdoc`.
import { CAPTURE_FRAME_CSP, CAPTURE_FRAME_FILE } from '../../../lib/export/capture-frame-shell.mjs';

/**
 * The capture shell beside `runtimeUrl`, or null when this page has no policy for a srcdoc to inherit, or the shell would
 * leave this page's origin.
 * @param {string} runtimeUrl
 * @returns {string | null}
 */
export function captureShellFor(runtimeUrl) {
	if (typeof document === 'undefined' || !document.querySelector('meta[http-equiv="Content-Security-Policy" i]')) return null;
	try {
		const url = new URL(CAPTURE_FRAME_FILE, new URL(runtimeUrl, window.location.href));
		return url.origin === window.location.origin ? url.href : null;
	} catch {
		return null;
	}
}

/**
 * Load `shell` in `frame`, write `doc` into it, and call `ready` once the written document is complete. The caller puts
 * the frame in the page (setting `src` first, then inserting, is the order either way). `document.open()` drops the
 * document's listeners and the frame fires no second `load` for a written document (measured in all three engines;
 * player-prune-browser.ts), so readiness is the written document's own `readyState`. Replaces `frame.onload`.
 *
 * What loaded must BE the shell: offline, before the shell was ever cached, the service worker answers the frame's
 * navigation with the offline page (docs/public/sw.js `networkFirst`), which carries the site's own policy, and a
 * document written into it would lose its plots without a word (found by the slice's checker). So unless the loaded
 * document's policy is exactly the shell's, nothing is written and `fallback` runs: the caller writes `srcdoc`, where a
 * plot settles as source and the export says so. The Studio's warm-up caches the shell (studio-warm.ts).
 * @param {HTMLIFrameElement} frame
 * @param {string} shell
 * @param {string} doc
 * @param {() => void} ready
 * @param {() => void} fallback
 */
export function writeIntoCaptureShell(frame, shell, doc, ready, fallback) {
	frame.onload = () => {
		frame.onload = null;
		const written = frame.contentDocument;
		const policy = written?.querySelector('meta[http-equiv="Content-Security-Policy" i]')?.getAttribute('content');
		if (!written || policy !== CAPTURE_FRAME_CSP) {
			fallback();
			return;
		}
		let done = false;
		const finish = () => {
			if (!done && written.readyState === 'complete') {
				done = true;
				ready();
			}
		};
		written.open();
		written.addEventListener('readystatechange', finish);
		written.write(doc);
		written.close();
		finish();
	};
	frame.src = shell;
}
