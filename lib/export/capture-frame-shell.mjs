/**
 * lib/export/capture-frame-shell.mjs — how the Studio opens its export capture frame on a page with a strict policy.
 *
 * Every Studio export (PDF, PNG, PPTX, Webpage) and the Read pane's article lay the deck out in a same-origin capture
 * frame and photograph or bake it there (docs/src/components/studio/export/deck-export.js `createCaptureFrame`). The
 * frame's runtime draws plugin figures IN-PAGE, as the CLI's export page does: a function plot loads function-plot.js
 * beside the runtime, and that library compiles each formula with `new Function`. Written as `srcdoc`, the frame
 * inherits the page's policy (docs/scripts/csp.mjs), which never grants `'unsafe-eval'`, so under the Studio's policy
 * every function plot exported as its source and the Read pane showed the fence (e2e/studio-function-plot.spec.ts).
 *
 * So the frame loads THIS shell from the site, beside the runtime, and the page writes the capture document into it
 * with `document.open()` + `write()` + `close()`, as the Webpage export's prune does with the player
 * (lib/export/player-frame-shell.mjs). A document loaded from a URL starts with no policy but its own, and the shell's
 * is kept across `document.open()`, so the capture document runs under two: this one and the one it carries
 * (lib/core/subresource-csp.mjs, which already allows `'unsafe-eval'` for function-plot).
 *
 * This policy is stricter than what the capture frame ran under before the Studio had a policy at all: scripts load
 * only from the site (the capture document has no inline script: deck-preview.js `buildSrcdoc` writes every script as
 * `src`, and the export settings are a data block), nothing reaches the network beyond the site, and no frame opens.
 * `'unsafe-eval'` lets a script that already runs evaluate a string. The strings evaluated here are function-plot's
 * compiled formulas, which reach the library only through the plugin's math-only grammar
 * (`lib/plugins/function-plot/function-plot.hydrate.js`); the markup itself is sanitized before it reaches the frame
 * (HARD RULE #22). The page's own policy stays without it.
 */

/** The shell's file name, beside `lattice-runtime.js` in the versioned asset directory. */
export const CAPTURE_FRAME_FILE = 'lattice-capture-frame.html';

/**
 * The shell's own policy: the site only, plus `data:` and `blob:` where the capture reads the deck's own pictures,
 * fonts and media, and `'unsafe-eval'` for function-plot. Closed everywhere else.
 */
export const CAPTURE_FRAME_CSP = [
	"default-src 'none'",
	"script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'",
	"style-src 'self' 'unsafe-inline' blob:",
	"img-src 'self' data: blob:",
	"font-src 'self' data: blob:",
	"media-src 'self' data: blob:",
	"connect-src 'self' data: blob:",
	"worker-src 'self' blob:",
	"frame-src 'none'",
	"child-src 'none'",
	"object-src 'none'",
	"manifest-src 'none'",
	"form-action 'none'",
	"base-uri 'none'",
].join('; ');

/** The text of `lattice-capture-frame.html`, staged by docs/scripts/sync-playground-assets.mjs. */
export function captureFrameShellHtml() {
	return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CAPTURE_FRAME_CSP}"><meta name="robots" content="noindex"></head><body></body></html>\n`;
}
