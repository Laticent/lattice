// OPEN A DOCUMENT THE AUTHOR KEEPS IN THE CAPTURE SHELL, WHEN THE PAGE HAS A POLICY.
//
// The Studio's export capture frame (deck-export.js `createCaptureFrame`) and its vector Print frame
// (PrintOptionsPanel.tsx) both lay the deck out with its runtime drawing plugin figures in-page, as the CLI does. Written
// as `srcdoc`, either frame inherits the page's policy (docs/scripts/csp.mjs), which never grants `'unsafe-eval'`, and
// function-plot compiles each formula with `new Function`: every plot exported, and printed, as its source. So on a page
// with a policy the frame loads the capture shell from beside the runtime and the document is written into it
// (lib/export/capture-frame-shell.mjs has the policy and the reasoning). A page with no policy keeps `srcdoc`.
import { FRAME_AGENTS_FILE } from '../../../lib/core/frame-agents.mjs';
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

/** Frames whose document is still being written, in slices (`writeIntoCaptureShell`). */
const writing = new WeakSet();

/**
 * True while `frame` holds only part of its document. The slides land before the scripts, so a half-written document
 * already has a slide root, and a capture that only looked for one would export the deck short.
 * @param {HTMLIFrameElement} frame
 */
export function captureShellWriting(frame) {
	return writing.has(frame);
}

/**
 * The document in the pieces it is written in: up to `<body>`, each slide, each closing script, and the frame agents
 * together. A cut falls only beside a tag, so no text run is split and the parser builds the DOM it would build from one
 * write. The LAST `</head><body` is the builder's: a deck's stylesheet may hold one in a comment before it.
 * @param {string} doc
 * @returns {string[]}
 */
export function captureDocumentSlices(doc) {
	const headEnd = doc.lastIndexOf('</head><body');
	if (headEnd < 0) return [doc];
	const cut = doc.indexOf('>', headEnd + '</head>'.length) + 1;
	const slices = doc.slice(cut).split(/(?=<(?:section|script)[\s>])/);
	const agents = slices.findIndex(isAgent);
	if (agents >= 0) slices.push(slices.splice(agents).join(''));
	return [doc.slice(0, cut), ...slices];
}

/** A closing script. Each is a file: the shell's policy runs no inline script. A pattern, never the tag in quotes:
 *  docs/scripts/csp.mjs reads that as a chunk writing an inline script, and leaves the Studio without its policy. */
const isScript = (slice) => /^<script\b/.test(slice);

const isAgent = (slice) => isScript(slice) && slice.includes(FRAME_AGENTS_FILE);

/** A turn of the event loop. A MessageChannel, never a timer: a background tab holds timers to one a second, and the
 *  Print export runs with its tab in the background. */
function nextTask() {
	return new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => {
			port1.close();
			resolve();
		};
		port2.postMessage(0);
	});
}

/** Resolves once the parser has reached `<body>`: the head's script blocks it until that file has loaded. */
function bodyParsed(written) {
	if (written.body) return Promise.resolve();
	return new Promise((resolve) => {
		const seen = new MutationObserver(() => {
			if (!written.body) return;
			seen.disconnect();
			resolve();
		});
		seen.observe(written, { childList: true, subtree: true });
	});
}

/** How long the writer waits for a closing script. Past it the writer stops waiting and hands the parser the rest, which
 *  queues behind the script as it does in a document written at once. */
const SCRIPT_WAIT_MS = 2000;

/** Write a slice of closing scripts. Resolves true once each has run or failed, false after `SCRIPT_WAIT_MS`. Written on
 *  before that, the next script and `DOMContentLoaded` would all run in the task this one lands in. */
function writeScripts(written, slice) {
	return new Promise((resolve) => {
		let left = slice.split(/<script\b/).length - 1;
		const settle = (e) => {
			if (e && (e.target.localName !== 'script' || --left > 0)) return;
			clearTimeout(timer);
			written.removeEventListener('load', settle, true);
			written.removeEventListener('error', settle, true);
			resolve(!!e);
		};
		const timer = setTimeout(settle, SCRIPT_WAIT_MS);
		written.addEventListener('load', settle, true);
		written.addEventListener('error', settle, true);
		written.write(slice);
	});
}

/**
 * Load `shell` in `frame`, write `doc` into it, and call `ready` once the written document is complete. The caller puts
 * the frame in the page (setting `src` first, then inserting, is the order either way). `document.open()` drops the
 * document's listeners and the frame fires no second `load` for a written document (measured in all three engines;
 * player-prune-browser.ts), so readiness is the written document's own `readyState`. Replaces `frame.onload`.
 *
 * The document goes in slices, each slide and the runtime in a task of its own, then the agents, then the close. The agents
 * share a task: in a gap between two of them each font that lands would lay the whole deck out again. With its scripts cached, one `write()` of a whole deck parsed every slide, ran
 * the runtime and fitted the deck in a single task that froze the Studio for seconds. Until the last slice is in,
 * `captureShellWriting(frame)` is true and nothing may be captured. A frame taken out of the page stops the writing.
 * The frame stays out of layout until its slides are in, so the browser never lays out a half-written deck (measured: a
 * third more style work, about a second of the export at 4x CPU).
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
 * @param {() => void} [allWritten] the last slice is in, whatever is still loading
 */
export function writeIntoCaptureShell(frame, shell, doc, ready, fallback, allWritten) {
	frame.onload = async () => {
		frame.onload = null;
		const written = frame.contentDocument;
		const policy = written?.querySelector('meta[http-equiv="Content-Security-Policy" i]')?.getAttribute('content');
		if (!written || policy !== CAPTURE_FRAME_CSP) {
			fallback();
			return;
		}
		let done = false;
		const finish = () => {
			if (!done && !writing.has(frame) && written.readyState === 'complete') {
				done = true;
				ready();
			}
		};
		const [head, ...rest] = captureDocumentSlices(doc);
		writing.add(frame);
		written.open();
		written.addEventListener('readystatechange', finish);
		written.write(head);
		await bodyParsed(written);
		frame.style.display = 'none';
		for (let i = 0; i < rest.length; i++) {
			await nextTask();
			if (frame.contentDocument !== written) return;
			if (isAgent(rest[i])) frame.style.display = '';
			if (!isScript(rest[i])) written.write(rest[i]);
			else if (!(await writeScripts(written, rest[i]))) {
				if (frame.contentDocument === written) written.write(rest.slice(i + 1).join(''));
				break;
			}
		}
		frame.style.display = '';
		await nextTask();
		if (frame.contentDocument !== written) return;
		writing.delete(frame);
		written.close();
		allWritten?.();
		finish();
	};
	frame.src = shell;
}
