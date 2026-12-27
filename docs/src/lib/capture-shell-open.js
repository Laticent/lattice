// OPEN A DOCUMENT THE AUTHOR KEEPS IN THE CAPTURE SHELL, WHEN THE PAGE HAS A POLICY.
//
// The Studio's export capture frame (deck-export.js `createCaptureFrame`: every export, the Print PDF included) lays the
// deck out with its runtime drawing plugin figures in-page, as the CLI does. Written as `srcdoc`, it inherits the page's
// policy (docs/scripts/csp.mjs), which never grants `'unsafe-eval'`, and function-plot compiles each formula with
// `new Function`: every plot exported as its source. So on a page with a policy the frame loads the capture shell from
// beside the runtime and the document is written into it (lib/export/capture-frame-shell.mjs has the policy and the
// reasoning). A page with no policy keeps `srcdoc`.
import { nextTask } from '@laticent/squadra';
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

/** Frames whose slides are still being written (`writeIntoCaptureShell`). */
const writing = new WeakSet();

/**
 * True while `frame` holds only some of its deck's slides. The first slide already gives it a slide root, so a capture that
 * only looked for one would export the deck short.
 * @param {HTMLIFrameElement} frame
 */
export function captureShellWriting(frame) {
	return writing.has(frame);
}

/**
 * The document in the pieces it is written in: `head` up to `<body>`, `slides` one at a time, and the closing `scripts`: the
 * runtime, then the frame agents together. A cut falls only beside a tag, so the parser builds the DOM one write would.
 * The LAST `</head><body` is the builder's (a deck's stylesheet may hold one in a comment), and the closing scripts are
 * what follows the last slide, so a script tag quoted in a slide's text is never taken for one.
 * @param {string} doc
 * @returns {{ head: string, slides: string[], scripts: string[] }}
 */
export function captureDocumentSlices(doc) {
	const headEnd = doc.indexOf('>', doc.lastIndexOf('</head><body') + '</head>'.length) + 1;
	const deckEnd = Math.max(headEnd, doc.lastIndexOf('</section>') + '</section>'.length);
	const [afterDeck, ...scripts] = doc.slice(deckEnd).split(SCRIPT_START);
	const agents = scripts.findIndex((s) => s.includes(FRAME_AGENTS_FILE));
	if (agents >= 0) scripts.push(scripts.splice(agents).join(''));
	return { head: doc.slice(0, headEnd), slides: (doc.slice(headEnd, deckEnd) + afterDeck).split(/(?=<section[\s>])/), scripts };
}

/** Where a closing script starts. A pattern, never the tag in quotes: docs/scripts/csp.mjs reads that as a chunk writing
 *  an inline script, and leaves the Studio without its policy. */
const SCRIPT_START = /(?=<script\b)/;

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

/** Write a slice of closing scripts, and resolve once each has run or failed to load. Written on before that, the next
 *  script and `DOMContentLoaded` would run in the task this one lands in. */
function writeScripts(written, slice) {
	return new Promise((resolve) => {
		let left = slice.split(SCRIPT_START).length;
		const settle = (e) => {
			if (e.target.localName !== 'script' || --left > 0) return;
			written.removeEventListener('load', settle, true);
			written.removeEventListener('error', settle, true);
			resolve();
		};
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
 * Each slice goes in a task of its own: one `write()` of a whole deck, with its scripts cached, parsed every slide, ran the
 * runtime and fitted the deck in a single task that froze the Studio for seconds. The agents share a task, because a font
 * landing between two of them lays the whole deck out again. The frame stays out of layout until its slides are in, so a
 * half-written deck is never laid out, and until then `captureShellWriting(frame)` is true. A script that never arrives
 * holds the rest of the document, as it holds the parser. A frame taken out of the page stops the writing.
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
			if (!done && written.readyState === 'complete') {
				done = true;
				ready();
			}
		};
		const { head, slides, scripts } = captureDocumentSlices(doc);
		/** The next task, and whether the frame still holds this document in it. */
		const turn = async () => {
			await nextTask();
			return frame.contentDocument === written;
		};
		writing.add(frame);
		written.open();
		written.addEventListener('readystatechange', finish);
		written.write(head);
		await bodyParsed(written);
		frame.style.display = 'none';
		for (const slide of slides) {
			if (!(await turn())) return;
			written.write(slide);
		}
		frame.style.display = '';
		writing.delete(frame);
		for (const script of scripts) {
			if (!(await turn())) return;
			await writeScripts(written, script);
		}
		if (!(await turn())) return;
		written.close();
		finish();
	};
	frame.src = shell;
}
