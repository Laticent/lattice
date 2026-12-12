/**
 * The capture frame shell (lib/export/capture-frame-shell.mjs): the same-origin file the Studio's export capture frame
 * opens in, so the frame's runtime can draw a function plot (function-plot compiles each formula with `new Function`)
 * without the page's policy granting `'unsafe-eval'`.
 *
 * The shell's policy admits scripts from the site and no inline script, so it holds only while the capture document
 * has none: these pin that premise against the real document builder (deck-preview.js `buildSrcdoc`), and pin the
 * shell's policy shut where the capture needs nothing. What the browser does with the written document is driven by
 * docs/e2e/studio-function-plot.spec.ts (the Read pane bakes through the capture frame) and the export specs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../../lib/export/capture-frame-shell.mjs');

const directives = (policy) => new Map(policy.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...sources]) => [name, sources]));

test('the shell allows eval, scripts from the site only, and no inline script', async () => {
	const { CAPTURE_FRAME_CSP } = await load();
	const d = directives(CAPTURE_FRAME_CSP);
	assert.deepEqual(d.get('default-src'), ["'none'"]);
	assert.deepEqual(d.get('script-src'), ["'self'", "'unsafe-eval'", "'wasm-unsafe-eval'"]);
	assert.equal(d.has('script-src-elem'), false);
	assert.equal(d.has('script-src-attr'), false);
	for (const name of ['frame-src', 'child-src', 'object-src', 'base-uri', 'form-action']) assert.deepEqual(d.get(name), ["'none'"], name);
	// Nothing beyond the site, `data:` and `blob:`: no scheme source and no host.
	for (const [name, sources] of d) {
		for (const s of sources) assert.match(s, /^(?:'[a-z-]+'|data:|blob:)$/, `${name} ${s}`);
	}
});

test('the shell file carries its policy as the first thing in <head>', async () => {
	const { CAPTURE_FRAME_CSP, captureFrameShellHtml } = await load();
	const html = captureFrameShellHtml();
	assert.match(html, /^<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="([^"]*)">/);
	assert.ok(html.includes(`content="${CAPTURE_FRAME_CSP}"`));
	assert.equal(/<script\b/i.test(html), false);
});

test('the capture document loads every script by src, so the shell refuses none of them', async () => {
	const { buildSrcdoc } = await import('../../../docs/src/playground/deck-preview.js');
	const doc = buildSrcdoc({
		html: '<div class="lattice"><section><h1>One</h1></section></div>',
		css: '',
		mode: 'light',
		runtimeUrl: '/playground/v/x/lattice-runtime.js',
		dagreUrl: '/playground/v/x/dagre.js',
		diagrams: false,
		contentVisibility: false,
		cursor: false,
		sync: false,
		printRules: false,
	});
	const scripts = doc.match(/<script\b[^>]*>/gi) || [];
	assert.ok(scripts.length > 0);
	for (const tag of scripts) assert.match(tag, /\bsrc="\/playground\/v\/x\/[^"]+"/, tag);
});
