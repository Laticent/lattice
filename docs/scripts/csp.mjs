// Post-build step: a strict Content-Security-Policy for every page whose code a strict policy
// cannot break (#3207 stage 1, #3277 stage 2). Runs LAST among the steps that rewrite HTML, so the hashes it writes
// are hashes of the bytes that ship.
//
// WHY OUR OWN STEP AND NOT ASTRO'S `security.csp`. Measured on this site (2026-11-17), Astro 7's
// CSP (a) does not hash `is:inline` scripts, which every route carries (the palette seed, the
// service-worker registration, `define:vars`); (b) is computed before the post-build steps
// rewrite the HTML (bake-*, inject-modulepreload, hoist-stylesheets, stable-island-uids), so its
// hashes can describe bytes that no longer exist; and (c) landed outside <head> on the landing
// page, where the browser ignores the whole policy. Hashing the final file avoids all three.
//
// WHICH PAGES. Every page, except the kinds a strict policy would still break:
//   frame    — it can write a same-origin document whose scripts are inline, into a srcdoc frame;
//   eval     — its code can evaluate a string as script (a WOFF2 decoder's Emscripten bindings);
//   network  — its code imports a runtime from an origin whose own requests have not been measured
//              (OPEN_ORIGINS, empty since the Studio's slice).
// A page whose code calls a KNOWN outside origin gets the policy with that origin added to exactly
// the directive the call needs (ORIGIN_DIRECTIVES), and a page that imports a MEASURED runtime gets
// every host that runtime reaches (IMPORTED_RUNTIMES), rather than losing the policy.
// A page that carries the analytics loader gets the one beacon file and its report origin (BEACONS).
// Every page's outside origins are reviewed against RUNTIME_ORIGINS and LINK_ONLY_ORIGINS, and its
// sockets against SOCKET_ORIGINS, an exempt page's too: one no list names fails the build whether or
// not the page gets a policy. A redirect stub is reviewed the same way and then left without one.
// Measured 2026-11-17: stage 1 covered 75 of 203 routes, stage 2 covers 199 of 204. The Studio's
// slice (2026-12-11, engineering/decisions/2026-12-11-studio-csp.md) covers 217 of 219, with the two
// voice demos held by name (HELD_ROUTES): MIN_POLICY_PAGES.
// What is left, and how each closes: followups.d/3277-p1-csp-remaining-pages.md.
//
// PREVIEW FRAMES ARE COVERED (stage 2, engineering/decisions/2026-11-17-site-discovery.md §2). A slide preview is a
// same-origin `srcdoc` frame, and a srcdoc document inherits its parent's policy. The engine used to
// write inline scripts into that frame at run time, some with per-deck values (`window.__SLIDE_W=…`),
// which no build-time hash covers: under a strict policy the Playground preview rendered blank. The
// three preview builders now name one same-origin file instead (lib/core/frame-agents.mjs),
// and the two SANDBOXED frames (the code-package runner and the draw host), whose documents carry
// their own strict policy and hashed script, load through a same-origin shell that escapes the
// inheritance (lib/packages/sandbox-shell.mjs).
//
// A PAGE IS STILL A FRAME PAGE when a module it can load (statically or dynamically) assembles a
// document with an interpolated inline `<script>` and no policy of its own in front of it. A
// document that DOES open with its own policy (the sandbox documents) is a sandbox document, which
// reaches its frame through the shell; it is not counted.
//
// THE POLICY. Scripts: our origin plus the exact hash of each inline script, and nothing else
// (no inline event handlers, no eval). Styles: our origin and inline. Inline styles have to stay
// allowed: Radix's dialog scroll lock (react-remove-scroll) injects a <style> carrying the
// visitor's measured scrollbar width, which no build-time hash can match, and blocking it lets
// the page scroll behind every open dialog (Gecko and Chromium both reported it; measured
// 2026-11-17). A nonce cannot help a static site: it would be the same public string on every
// load. What an injected style could do is read the page through attribute selectors and leak
// it in a url() — and every channel for that is closed here: images, fonts and media are our
// origin (plus data:/blob:) only, and fetches are our origin plus the desktop app's save channel
// (`ipc:`, which no browser can fetch, and Windows' `http://ipc.localhost`, a loopback address
// only our own scripts could call, and only fetch can reach: a url() is an image or a font). Everything else is our origin only. `frame-ancestors`
// is absent because a <meta> policy cannot carry it (browsers ignore it there).
//
// Also run with `--check` (by the build, after writing): re-reads every page and fails when a
// policy page lacks exactly one policy, an exempt page carries one, an outside origin or socket is
// in no list, or a hash no longer matches its script. Standalone: `npm run csp` (needs a built dist/).

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromHtml } from 'hast-util-from-html';
import { selectAll } from 'hast-util-select';
import { CAPTURE_FRAME_FILE } from '../../lib/export/capture-frame-shell.mjs';
import { PLAYER_FRAME_FILE } from '../../lib/export/player-frame-shell.mjs';
import { IMAGE_FETCH_FILE } from '../../lib/packages/image-fetch-shell.mjs';
import { SANDBOX_SHELL_FILE } from '../../lib/packages/sandbox-shell.mjs';
import { LIVE_RELAYS } from '../src/components/studio/live/live-relays.js';
import { BEACON_SRC, REPORT_ORIGIN } from './web-analytics.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// `--dist=<dir>` points the run at another built site (the tests' fixture site).
const DIST = process.argv.find((a) => a.startsWith('--dist='))?.slice('--dist='.length) ?? path.join(HERE, '..', 'dist');

const META_RE = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/gi;
// A data block (JSON, ld+json) is never run, so CSP does not govern it and it needs no hash.
const isDataBlock = (type) => /^application\/(?:ld\+)?json$/i.test(String(type ?? '').trim());

export const sha256 = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

// THE SITE'S OWN ORIGINS, NAMED BESIDE 'self'. A srcdoc preview inherits this policy, and Gecko then
// matches 'self' wrongly for a subresource the service worker (public/sw.js) answers: on any page
// after the first one a visitor opens (the worker controls a page only from then on), Firefox refused
// the frame's own same-origin runtime, agents file and theme fonts, and the preview fell back to the
// default serif. Chromium and WebKit were clean. Naming the origin explicitly is what Gecko matches
// (0 refusals against 5 on the same page; measured 2026-11-19, engineering/gotchas/docs-site.md).
// Production names its two origins: feybon.com, which GitHub Pages serves, and feybon.studio, where the Studio's
// Cloudflare Pages project serves the same build at its root (docs/scripts/stage-studio-origin.mjs). A PR build (GitHub sets GITHUB_HEAD_REF only on a
// pull_request run: docs-preview.yml deploys one, docs.yml's production deploy runs on push) also
// names our Cloudflare Pages project, where every preview is a subdomain, so production never
// trusts a script from a preview branch. `--self-origin=<origin>` (repeatable) adds the origin a
// local build is served from: `build:e2e` names http://localhost:4321, so the e2e runs the policy as
// a deploy does.
// A port may be `*`: the e2e build names `http://localhost:*` for the preview and for the specs that serve the build
// from their own throwaway server on an ephemeral port (e2e/serve-dist.ts), which Gecko must see named like any other
// origin. Never 127.0.0.1: the specs stand up OTHER sites there, which must stay foreign to the policy.
const SELF_ORIGIN_RE = /^https?:\/\/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::(?:\d{1,5}|\*))?$/;
/** The origins a production build is served from: the site, and the Studio's own origin. */
export const PRODUCTION_ORIGINS = Object.freeze(['https://feybon.com', 'https://feybon.studio']);
/** The PR previews' host: the `feybon-docs` Pages project on the Laticent account (docs-preview.yml). The one place it is named. */
export const PREVIEW_ORIGIN = 'https://*.feybon-docs.pages.dev';
export function selfOrigins(argv = process.argv, env = process.env) {
	const extra = argv.filter((a) => a.startsWith('--self-origin=')).map((a) => a.slice('--self-origin='.length));
	for (const o of extra) if (!SELF_ORIGIN_RE.test(o)) throw new Error(`--self-origin: "${o}" is not a scheme://host[:port] origin`);
	return [...new Set([...PRODUCTION_ORIGINS, ...(env.GITHUB_HEAD_REF ? [PREVIEW_ORIGIN] : []), ...extra])];
}

/**
 * The text of each inline script a browser would run on this page, exactly as the parser hands it
 * over: no `src`, not a data block. policyFor hashes these; classify reads them for outside origins
 * and string evaluation, the same as the module code a page loads.
 * @param {string} html
 * @returns {string[]}
 */
export function inlineScripts(html) {
	const out = [];
	for (const el of selectAll('script', fromHtml(html))) {
		if (el.properties.src !== undefined || isDataBlock(el.properties.type)) continue;
		out.push(el.children.map((c) => (c.type === 'text' ? c.value : '')).join(''));
	}
	return out;
}

/**
 * The policy for one page, from the final bytes of its inline scripts, plus the outside origins its
 * code calls (`allow`, from `classify`): each joins exactly the directives named for it.
 * @param {string} html
 * @param {Record<string, string[]>} [allow]
 */
export function policyFor(html, allow = {}, own = selfOrigins()) {
	// Parse the page the way the browser does (parse5, via hast) and hash each inline script's
	// text exactly as the parser hands it over. Pattern-matching the markup got this wrong twice
	// (an HTML comment that says `<style>` swallowed a real element; an end tag such as
	// `</script foo>` is valid HTML that a regex misses), and a hash of the wrong bytes blocks
	// the script it was meant to allow.
	const scripts = new Set(inlineScripts(html).map(sha256));
	const plus = (d) => (allow[d]?.length ? ` ${allow[d].join(' ')}` : '');
	const self = `'self' ${own.join(' ')}`;
	return [
		"default-src 'self'",
		// 'report-sample' puts the first 40 characters of a blocked script in the violation
		// event, so a regression names its own source (it is sent nowhere: a <meta> policy has
		// no report endpoint).
		// 'wasm-unsafe-eval' lets a page compile WebAssembly and nothing else (it is not JS eval).
		// A wasm library on a policy page (the first one found was Calco's HarfBuzz font subsetter,
		// which Chromium refused to compile; WebKit and Gecko did not enforce it) needs it.
		`script-src ${self} 'wasm-unsafe-eval' 'report-sample' ${[...scripts].sort().join(' ')}${plus('script-src')}`,
		// `blob:`: the single-slide preview shares one engine sheet across its frames as a blob URL
		// (single-slide-render.ts `sharedSheetHref`), and WebKit checks a srcdoc frame's <link> against
		// the inherited policy. A blob is a same-document payload; it reaches no network.
		`style-src ${self} 'unsafe-inline' blob:`,
		`img-src ${self} data: blob:${plus('img-src')}`,
		`font-src ${self} data:`,
		`media-src ${self} data: blob:${plus('media-src')}`,
		// `data:` and `blob:`: the Studio reads its own pictures back with `fetch` (a slide's capture, a Library photo's
		// `blob:` URL), and the editable PowerPoint export fetched each capture's `data:` URL; refused, every slide quietly
		// fell back to one picture (measured 2026-12-11, the Studio's first run under the policy). Both are payloads
		// already in the document; neither reaches the network.
		// `ipc:` and `http://ipc.localhost`: the Feybon Studio desktop app (desktop/, Tauri) saves a
		// file by sending its bytes with fetch (docs/src/lib/platform.js) to `ipc://localhost/save_file`
		// on Linux and macOS, and to `http://ipc.localhost/save_file` on Windows (WebView2). Without
		// them a save on a policy page fails in the app: Tauri falls back to a JSON message, which the
		// raw-byte save refuses. A browser cannot fetch an `ipc:` address. On the website the Windows
		// address names the visitor's own machine, but only this site's own scripts run on these pages
		// (script-src), and none of them calls it outside the app. The owner's calls, 2026-12-12: "allow
		// saving from those pages", and for the Windows address "Keep it" (plan #4024, D1).
		`connect-src ${self} data: blob:${plus('connect-src')} ipc: http://ipc.localhost`,
		`worker-src ${self} blob:`,
		"manifest-src 'self'",
		allow['frame-src']?.length ? `frame-src${plus('frame-src')}` : "frame-src 'none'",
		"object-src 'none'",
		"base-uri 'self'",
		`form-action 'self'${plus('form-action')}`,
	].join('; ');
}

/**
 * The site origins a written policy names beside `'self'`, read back from its `img-src` (which holds
 * exactly `'self'`, those origins, then `data:`). `--check` uses them to tell a page built for other
 * origins (an e2e build's `--self-origin`, a pull-request build's preview project) from a page a later
 * step rewrote; both differ from this run's policy, and only the second is a broken page.
 * @param {string} meta the page's `<meta http-equiv="Content-Security-Policy">` tag
 * @returns {string[] | null} null when the policy has no such `img-src`
 */
export function ownOriginsIn(meta) {
	const m = /img-src 'self'((?: [^ ;']+)*?) data:/.exec(meta);
	return m ? m[1].trim().split(' ').filter(Boolean) : null;
}

/** Insert the policy right after <meta charset> (which must stay within the first 1024 bytes). */
export function withPolicy(html, allow = {}, own = selfOrigins()) {
	const clean = html.replace(META_RE, '');
	const meta = `<meta http-equiv="Content-Security-Policy" content="${policyFor(clean, allow, own)}">`;
	const charset = clean.match(/<meta charset="?utf-8"?\s*\/?>/i);
	if (!charset) throw new Error('no <meta charset> to anchor the policy after');
	const at = charset.index + charset[0].length;
	return clean.slice(0, at) + meta + clean.slice(at);
}

// ── what a page's code can reach ────────────────────────────────────────────
// Every outside origin found in code a policy page can load must be named in one of these lists,
// or the build fails: a new origin is a decision, not something the policy discovers at run time by
// breaking a feature. (The first review of this step found two that did: the voice demos call
// OpenRouter and Google and import a model runtime from esm.run.)
//
// ORIGIN_DIRECTIVES: an origin the page's code really calls, and the directive(s) that call needs.
// A page whose code reaches one gets the policy with `https://<origin>` added to just those
// directives; a page that does not reach it gets none of them.
export const ORIGIN_DIRECTIVES = Object.freeze({
	'openrouter.ai': ['connect-src'], // voice-model.js and the Studio's AI: speech, chat and the model catalog, on the visitor's key
	'generativelanguage.googleapis.com': ['connect-src'], // voice-model.js: Gemini speech, and the Studio's Gemini chat (ai/direct-providers.js), on the visitor's key
	// The Studio's direct providers (docs/src/components/studio/ai/direct-providers.js): chat and model lists, on the visitor's own key.
	'api.openai.com': ['connect-src'],
	'api.anthropic.com': ['connect-src'],
	// The video plugin's players (lib/plugins/providers.generated.mjs `embed`), mounted by
	// docs/src/playground/video-overlay.js in the PAGE when a reader taps a poster.
	'www.youtube-nocookie.com': ['frame-src'],
	'player.vimeo.com': ['frame-src'],
	'www.instagram.com': ['frame-src'],
	// TikTok's player, and its oEmbed lookup (video-overlay.js resolves a share link to a video id).
	'www.tiktok.com': ['frame-src', 'connect-src'],
	// The Drive sign-in (storage slice 5): Google Identity Services' script, loaded only when a storage surface opens
	// (docs/src/lib/drive-auth/gis.ts). script-src only: its window is a popup, which no page directive governs, and the
	// Drive calls run in the token worker, which the page policy does not govern either (measured on three engines,
	// engineering/decisions/2026-11-22-local-first-drive-storage.md §9.2).
	'accounts.google.com': ['script-src'],
});
// IMPORTED_RUNTIMES: a runtime a page imports as CODE from a CDN, keyed by its exact, PINNED import URL, with every
// source that code was MEASURED to reach on a real load, per directive. A page whose code names the URL gets all of
// them, and no page gets any of them for naming the CDN's host: jsDelivr serves any npm or GitHub package, so the
// policy names package PATHS, and an injected <script src> from any other package is refused. The URLs are written in
// the code that imports them (studio/ai/mastro-model.js, playground/voice-model.js), which `csp.test.mjs` holds to
// this table. A RUNTIME BUMP RE-MEASURES ITS PATHS: each pinned bundle imports its dependencies at versions of its own.
// Measured 2026-12-11 in Chromium, each runtime loaded the way the Studio loads it and run, every request logged,
// workers included (engineering/decisions/2026-12-11-studio-csp.md §4; web-llm fetched everything, then stopped at the
// f16 shader SwiftShader lacks):
//   - both transformers bundles import onnxruntime-common WITHOUT a version (`/npm/onnxruntime-common/+esm`): its path
//     is admitted exactly, and what it serves follows that package's latest release;
//   - every model's files come from huggingface.co, which redirects each weight file to a CDN host under hf.co chosen
//     by the visitor's region (us.aws.cdn.hf.co from the sandbox), so `*.hf.co`;
//   - web-llm fetches the model's compiled library from mlc-ai/binary-mlc-llm-libs on GitHub.
const JSD = 'https://cdn.jsdelivr.net/npm/';
const HF = ['https://huggingface.co', 'https://*.hf.co'];
const ORT_COMMON = `${JSD}onnxruntime-common/+esm`;
export const IMPORTED_RUNTIMES = Object.freeze({
	// transformers.js: the Studio's universal chat tier and its embedder (mastro-model.js).
	[`${JSD}@huggingface/transformers@4.3.2/+esm`]: Object.freeze({
		'script-src': [`${JSD}@huggingface/transformers@4.3.2/`, `${JSD}onnxruntime-web@1.31.0-dev.20260914-8d85527a0/`, ORT_COMMON],
		'connect-src': [`${JSD}onnxruntime-web@1.31.0-dev.20260914-8d85527a0/`, ...HF],
	}),
	// web-llm: the Studio's WebGPU chat tier (mastro-model.js). Its bundle imports nothing.
	[`${JSD}@mlc-ai/web-llm@0.2.89/+esm`]: Object.freeze({
		'script-src': [`${JSD}@mlc-ai/web-llm@0.2.89/`],
		'connect-src': [...HF, 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/'],
	}),
	// kokoro-js: the on-device voice (voice-model.js, kokoro-worker.js), on transformers.js 3.5.1 and phonemizer.
	[`${JSD}kokoro-js@1.2.1/+esm`]: Object.freeze({
		'script-src': [`${JSD}kokoro-js@1.2.1/`, `${JSD}@huggingface/transformers@3.5.1/`, `${JSD}onnxruntime-web@1.22.0-dev.20250409-89f8206ba4/`, `${JSD}phonemizer@1.2.1/`, ORT_COMMON],
		'connect-src': [`${JSD}@huggingface/transformers@3.5.1/`, `${JSD}onnxruntime-web@1.22.0-dev.20250409-89f8206ba4/`, ...HF],
	}),
});
// BEACONS: a measurement script a page loads by its exact URL, with every source it reaches, per directive; the same
// treatment as IMPORTED_RUNTIMES (a page whose code names the URL gets them). Cloudflare Web Analytics, the owner's call
// of 2026-12-26 (engineering/decisions/2026-12-26-web-analytics.md; the loader is scripts/web-analytics.mjs): the beacon
// file itself, pinned by version and loaded with SRI, and the origin it reports to. The exact FILE, never its host.
export const BEACONS = Object.freeze({
	[BEACON_SRC]: Object.freeze({ 'script-src': [BEACON_SRC], 'connect-src': [REPORT_ORIGIN] }),
});
/** Every URL a page loads that comes with measured sources: the CDN runtimes and the beacons. */
const MEASURED = Object.freeze({ ...IMPORTED_RUNTIMES, ...BEACONS });
// SOCKET_ORIGINS: a WebSocket (`wss:`) origin the page's code really opens, in `connect-src` as `wss://<host>`. They are
// read from ONE list, the one Live itself joins (docs/src/components/studio/live/live-relays.js), so the policy and the
// code cannot name different relays. Each is a Nostr relay that carries only Live's encrypted session offers (the room
// password seals them; the deck goes browser to browser over WebRTC), measured for uptime before it was picked:
// engineering/decisions/2026-12-11-studio-csp.md §8, the justification for every entry (#22). A `wss://` origin in code
// that is not here fails the build, as an unknown `https://` one does. Live shipped broken from 2026-12-12 because the
// scan read only `https://`, and Trystero writes its default relays as `"wss://" + host`, which no scan can read
// (2026-12-14): the list is what makes the relays visible to this step.
export const SOCKET_ORIGINS = Object.freeze(LIVE_RELAYS.map((url) => new URL(url).origin));
// OPEN_ORIGINS: an origin the page imports code from whose hosts are NOT measured yet. A page that reaches one keeps no
// policy ('network') until they are, and its imports move to IMPORTED_RUNTIMES, pinned. Empty since the Studio's slice
// pinned the three runtimes it imported from esm.run.
export const OPEN_ORIGINS = Object.freeze([]);
/** Every origin a page's code may call at run time (stage 1's name for the union). */
export const RUNTIME_ORIGINS = Object.freeze([...Object.keys(ORIGIN_DIRECTIVES), ...OPEN_ORIGINS, ...Object.keys(BEACONS).map((url) => new URL(url).hostname)]);
export const LINK_ONLY_ORIGINS = Object.freeze([
	'github.com', // repository and issue links
	'react.dev', // React's own error-message links
	'radix-ui.com', // Radix's own warning-message links
	'rolldown.rs', // the bundler's runtime error links
	'unpkg.com', // detect-gpu's default table URL; gpu-rank.ts replaces it with self-hosted tables
	'feybon.com', // our own production origin, in links, and the fallback origin string used when `location` is undefined (never in a browser)
	'feybon.studio', // the Studio's own origin, in links (src/lib/studio-home.mjs)
	'stuk.github.io', // JSZip's license link
	'evil.example', // a Vetrina fixture asserting that a hostile url() is rejected
	'placeholder.invalid', // lib/core/subresource-csp.mjs: the base a relative URL is parsed against, never fetched
	// The video plugin's WATCH and oEmbed templates: links a reader opens, and lookups only the CLI makes.
	'www.youtube.com',
	'youtu.be',
	'vimeo.com',
	// Data-source provenance (`sourceUrl`, lib/plugins/chart-family/kinds/map/map.basemap*.json): where a bundled map came from.
	'raw.githubusercontent.com',
	'cdn.jsdelivr.net',
	// The old-browser guide's "how to update your browser" links (one per browser and store).
	'support.google.com',
	'play.google.com',
	'support.microsoft.com',
	'support.mozilla.org',
	'support.apple.com',
	'help.opera.com',
	// The Studio's key and billing links, one pair per direct provider (studio/key-providers.ts, ai/direct-providers.js).
	'platform.openai.com',
	'aistudio.google.com',
	'console.anthropic.com',
	// A JSON Schema's `$schema` identifier: a name, never fetched (the layout and timing-track schemas).
	'json-schema.org',
	// The Drive sign-in's OAuth scope, `https://www.googleapis.com/auth/drive.file` (docs/src/lib/drive-auth/protocol.ts):
	// a name Google Identity Services is asked for, never fetched by the page. The Drive API calls on this host run in the
	// token worker (token-core.ts), outside the page policy (§9.2 of the Drive storage decision), so connect-src stays strict.
	'www.googleapis.com',
	// jsPDF's `pdfobjectnewwindow` output loads PDFObject from here into a NEW window; no caller asks for that output.
	'cdnjs.cloudflare.com',
	// Links in bundled docs and library error messages: the base modifiers' rough.js note, the math guide's KaTeX
	// reference, ProseMirror's schema error, and the QR samples' payload URLs.
	'roughjs.com',
	'katex.org',
	'prosemirror.net',
	'laticent.io',
	// The link panel's placeholder text.
	'example.com',
]);

// CODE THAT EVALUATES A STRING needs 'unsafe-eval', which this policy never grants, so a page
// that can reach it gets no policy. Two ways to find it: a direct `eval(` / `Function(` in the
// bundle, and modules known to do it INDIRECTLY, which no text search sees. HarfBuzz's
// Emscripten bindings (font-subset, hb-subset) build their invokers with `new Function` through
// an alias: under the policy Calco's PPTX export hung at "Embedding fonts…" (measured
// 2026-11-17; 1 s and 3 fonts without the policy). e2e/site-csp.spec.ts clicks every control on
// the library demos with a policy, which is what catches an indirect one this list lacks.
// The globalThis fallback `Function("return this")()` is excluded: it runs only where
// `globalThis` is missing, which is no browser this site supports, and counting it would quietly
// strip the policy from any page that reaches a bundled polyfill (found by review). Each exempt
// page and its reason is printed by every build, so a page that loses its policy is visible.
//
// NEVER-RUN AND CAUGHT EVALUATIONS are excluded the same way, each by its exact shape, because each
// one is in a bundle a frame page reaches and none of them evaluates anything in a supported
// browser (measured over the stage-2 build, 2026-11-17):
//   - the globalThis fallback above;
//   - the `function-bind` polyfill (`Function("binder", …)`), used only where
//     `Function.prototype.bind` is missing;
//   - JSZip's `setImmediate` polyfill, which builds a function from a STRING callback
//     (`typeof cb != "function" && (cb = Function("" + cb))`); every caller passes a function;
//   - CodeMirror's legacy Pug mode, which probes an attribute's JavaScript for syntax inside a
//     `try` (`try { return Function("", "var x " + …) }`). Under the policy the probe throws, the
//     mode catches it, and the attribute keeps its plain highlighting. The browser reports a
//     violation when someone edits Pug in the code editor; nothing else changes.
const TOLERATED_EVALS = [
	/Function\(\s*["'`]return this["'`]\s*\)/g,
	/Function\(\s*["'`]binder["'`]\s*,\s*["'`]return function \(["'`]\s*\+\s*[\w$]+\.join\(\s*["'`],["'`]\s*\)\s*\+\s*["'`]\)\{ return binder\.apply\(this,\s*arguments\); \}["'`]\s*\)/g,
	/typeof (\w+)\s*!==?\s*["'`]function["'`]\s*&&\s*\(\1\s*=\s*(?:new )?Function\(\s*(?:""|''|``)\s*\+\s*\1\s*\)\)/g,
	/try\s*\{\s*return\s+Function\(\s*(?:""|''|``)\s*,\s*["'`]var x ["'`]\s*\+\s*[\w$]+\.attrValue\b/g,
];
// A call at the very start of the code counts too: an inline script can open with one (`<script>eval(…)`).
const DIRECT_EVAL = /new Function\(|(?:^|[^.\w$])Function\(|(?:^|[^.\w$])eval\(/;
export const evaluatesCode = (code) => DIRECT_EVAL.test(TOLERATED_EVALS.reduce((c, re) => c.replace(re, ''), code));
export const INDIRECT_EVAL_CHUNKS = Object.freeze([/^font-subset\./, /^hb-subset\./]);

const ORIGIN_RE = /https:\/\/([a-z0-9.-]+\.[a-z]{2,})/g;
// A WebSocket origin, kept whole (`wss://host`): it goes into connect-src as written.
const SOCKET_RE = /wss:\/\/[a-z0-9.-]+\.[a-z]{2,}/g;

// A module that ASSEMBLES A DOCUMENT WITH AN INLINE SCRIPT: a `<script …>` opening tag in a string,
// with no `src`, an executable type, and a body (`<script>`+js, `<script${n}>${js}`, a literal
// `<script>window.__SLIDE_W=…`, `<script type="module">…`). Written into a same-origin frame, such a
// script is refused by the inherited policy. The tag may carry interpolated attributes (the builders'
// nonce idiom bundles to `"<script"+n+">"`), so the opening tag is read up to the first `>` that is
// not inside an interpolation. A document whose own policy sits right in front of the script is a
// SANDBOX document (`sandboxCsp`, `drawFrameCsp`): it reaches its frame through the sandbox shell,
// which escapes the inheritance (lib/packages/sandbox-shell.mjs), so it is not counted. That is a
// claim about the document, not the call site: a builder that wrote such a document into a srcdoc
// would pass here and fail in the browser, where the e2e reads it.
// What this cannot see is a script made with `createElement('script')` and given text at run time;
// e2e/site-csp.spec.ts, which reads refusals out of every frame, is the guard for that shape.
const SCRIPT_OPEN = /<script(?=[\s>"'`$+])/gi; // HTML tag names are case-blind (`<SCRIPT>` runs)
// The document the script sits in opens with its own policy: the last `<!doctype html` before it is
// followed by a CSP meta. (A module-loaded draw frame puts its import map between the two.)
const OWN_POLICY = /http-equiv=\\?["']?Content-Security-Policy/;
function ownPolicyBefore(code, at) {
	const pre = code.slice(Math.max(0, at - 2000), at);
	const doc = pre.toLowerCase().lastIndexOf('<!doctype html');
	return doc !== -1 && OWN_POLICY.test(pre.slice(doc));
}
// Any `type` but a script type is a data block the browser never runs, an interpolated one included:
// every builder that writes `type="${…}"` writes a data envelope (feybon-doc.js, data-block.js).
// An EMPTY type runs as JavaScript, and so do the ecmascript types, so neither is a data block.
const NOT_RUN_TYPE = /\btype=(?!\\?["']?(?:module\b|(?:text|application)\/(?:java|ecma)script\b)|\\?["']\\?["'])/i;
// Markup in a string starts the string, follows a tag or a line, or is spliced in; prose that names
// `<script>` follows a space ("no <script>, no <style>" in a model prompt, a lint message).
const MARKUP_BEFORE = /(?:[`"'>+]|\\n|\n)\s*$/;
export function writesInlineFrameScript(code) {
	for (const m of code.matchAll(SCRIPT_OPEN)) {
		if (!MARKUP_BEFORE.test(code.slice(Math.max(0, m.index - 3), m.index))) continue;
		// The opening tag: up to the first `>` outside an interpolation (`${…}` or a `"+x+"` splice).
		let i = m.index + 7;
		let depth = 0;
		const stop = Math.min(code.length, i + 200);
		for (; i < stop; i++) {
			const c = code[i];
			if (c === '$' && code[i + 1] === '{') depth++;
			else if (c === '}' && depth) depth--;
			else if (c === '>' && !depth) break;
		}
		if (i >= stop) continue; // not a tag (a regex, prose, a cut-off string)
		const tag = code.slice(m.index, i + 1);
		// A pattern, not markup: a `[`, `(` or `\` left once the interpolations (`${…}`, a `"+call()+"` splice),
		// escaped quotes and escaped slashes are taken out. A splice may call a function (a nonce getter).
		const bare = tag
			.replace(/\$\{[^}]*\}/g, '')
			.replace(/(["'`])\s*\+[^"'`]*?\+\s*\1/g, '')
			.replace(/\\["'`/]/g, '');
		if (/[[\\(]/.test(bare)) continue;
		if (/(?<![-\w])src=/i.test(tag) || NOT_RUN_TYPE.test(tag)) continue; // `data-src=` is not a source
		const body = code.slice(i + 1, i + 12);
		if (/^(?:<\\?\/script|`|"|')/.test(body) && !/^(?:`|"|')\s*\+/.test(body)) continue; // empty element, or the string ends
		// Prose, not markup: a code span (\`<script>\`) inside a template literal, its backticks escaped on
		// both sides. The engine bundle's troubleshooting table has exactly this (found by the code checker).
		// The span must END there: prose goes on with a space, a table bar or punctuation. A script body that
		// merely starts with an escaped backtick (\`<script>\`x\`;go()</script>) is markup, and the
		// second checker on 32ab992 showed the bare two-sided test let it through.
		if (code.slice(m.index - 2, m.index) === '\\`' && /^\\`(?:[\s|,.:)]|\\n|$)/.test(body)) continue;
		if (!ownPolicyBefore(code, m.index)) return true;
	}
	return false;
}

// A DOCUMENT WHOSE POLICY IS WRITTEN IN AFTER IT IS ASSEMBLED. The export player (lib/export/player-core.mjs
// `assemblePlayer`) writes its document with a slot where its own policy goes, and player-seal.mjs fills the slot with
// a policy that pins the player's one inline script by hash. So the text check above cannot see a policy in front of
// that script, and would count every page that can load the player as a frame page. The Studio opens the player in a
// frame only through the player frame shell (lib/export/player-frame-shell.mjs, docs/src/components/studio/
// player-prune-browser.ts), which escapes the inheritance the way the sandbox shell does; e2e/site-csp.spec.ts drives the
// Studio's Webpage export under the policy and reads refusals out of every frame, which is the guard for a new caller
// that writes the player into a srcdoc. Named by chunk, and checked: an entry that no longer writes an inline-script
// document, or that matches no chunk, fails the build.
export const SHELL_FRAMED_CHUNKS = Object.freeze([/^player-core\.generated\./]);

/**
 * What one bundled chunk does that bears on the policy: writes an inline-script frame document (`frame`), evaluates a
 * string as code (`evals`), opens a frame through one of the site's shells (`shell`, which needs `frame-src 'self'`), and
 * the outside origins it names. `shellFramed` is set when SHELL_FRAMED_CHUNKS excused an inline-script document.
 * @param {string} file the chunk's file name in `_astro/`
 * @param {string} code
 */
export function chunkTraits(file, code) {
	const writes = writesInlineFrameScript(code);
	const shellFramed = writes && SHELL_FRAMED_CHUNKS.some((re) => re.test(file));
	return {
		frame: writes && !shellFramed,
		shellFramed,
		evals: evaluatesCode(code) || INDIRECT_EVAL_CHUNKS.some((re) => re.test(file)),
		shell: [SANDBOX_SHELL_FILE, PLAYER_FRAME_FILE, CAPTURE_FRAME_FILE, IMAGE_FETCH_FILE].some((f) => code.includes(f)),
		origins: [...code.matchAll(ORIGIN_RE)].map(([, o]) => o),
		sockets: [...code.matchAll(SOCKET_RE)].map(([o]) => o),
		runtimes: Object.keys(MEASURED).filter((url) => code.includes(url)),
	};
}

function moduleGraph(dist) {
	const dir = path.join(dist, '_astro');
	const src = new Map();
	for (const f of fs.readdirSync(dir)) if (f.endsWith('.js')) src.set(f, fs.readFileSync(path.join(dir, f), 'utf8'));
	const deps = (code) => [...code.matchAll(/(?:from\s*|import\s*\(\s*|import\s*)["'`]\.\/([^"'`]+\.js)["'`]/g)].map((m) => m[1]);
	/** Everything a page can load from these entry chunks, statically or dynamically. */
	const reach = (roots) => {
		const seen = new Set();
		const stack = [...roots];
		while (stack.length) {
			const f = stack.pop();
			if (seen.has(f) || !src.has(f)) continue;
			seen.add(f);
			stack.push(...deps(src.get(f)));
		}
		let frame = false;
		let evals = false;
		let sandbox = false;
		const origins = new Set();
		const runtimes = new Set();
		const sockets = new Set();
		for (const f of seen) {
			const t = traits(f);
			if (t.shell) sandbox = true;
			if (t.frame) frame = true;
			if (t.evals) evals = true;
			for (const o of t.origins) origins.add(o);
			for (const r of t.runtimes) runtimes.add(r);
			for (const s of t.sockets) sockets.add(s);
		}
		return { frame, evals, sandbox, origins, runtimes, sockets };
	};
	const cache = new Map();
	const traits = (f) => {
		if (!cache.has(f)) cache.set(f, chunkTraits(f, src.get(f)));
		return cache.get(f);
	};
	/** SHELL_FRAMED_CHUNKS entries that excuse nothing in this build: each one names no chunk, or a chunk with no inline-script document. */
	reach.staleShellFramed = () => SHELL_FRAMED_CHUNKS.filter((re) => ![...src.keys()].some((f) => re.test(f) && traits(f).shellFramed));
	return reach;
}

const REDIRECT_RE = /<meta http-equiv="refresh"/i;

/** Why a reviewed page gets no policy for what it IS (a redirect stub) or what its code does, or null. */
function noPolicyReason(html, { frame, evals }) {
	if (REDIRECT_RE.test(html)) return 'redirect';
	if (frame) return 'frame';
	return evals ? 'eval' : null;
}

/**
 * How a page is treated: `exempt` is why it gets no policy ('frame', 'eval', 'network' or 'redirect'), or null
 * when it gets one; `allow` maps each directive to the outside origins the page's code calls
 * (ORIGIN_DIRECTIVES), which its policy names. 'frame': a module it can load writes a same-origin
 * document with an inline script. 'eval': its code can evaluate a string as script. 'network': it
 * imports code from an OPEN origin. 'redirect': it is a redirect stub, with no content to protect. Throws on an
 * outside origin or socket in no list, whether or not the page is exempt.
 */
export function classify(html, reach) {
	const loaded = reach([...html.matchAll(/\/_astro\/([^"'\s?&]+\.js)/g)].map(([, f]) => f));
	const { frame, sandbox } = loaded;
	// The page's own inline scripts run under the same policy as the code it loads, so an outside
	// origin or a string evaluation in one counts the same way (found by the security desk: an
	// `is:inline` fetch to an unlisted origin shipped a strict policy that refused it, build green).
	let evals = loaded.evals;
	const origins = new Set(loaded.origins);
	const runtimes = new Set(loaded.runtimes ?? []);
	const sockets = new Set(loaded.sockets ?? []);
	for (const code of inlineScripts(html)) {
		if (evaluatesCode(code)) evals = true;
		for (const [, o] of code.matchAll(ORIGIN_RE)) origins.add(o);
		for (const [o] of code.matchAll(SOCKET_RE)) sockets.add(o);
		for (const url of Object.keys(MEASURED)) if (code.includes(url)) runtimes.add(url);
	}
	// Every outside origin and socket is reviewed on every page, exempt or not: a page that loses its
	// policy must not also skip the review.
	const unknown = [...origins].filter((o) => !RUNTIME_ORIGINS.includes(o) && !LINK_ONLY_ORIGINS.includes(o));
	if (unknown.length) throw new Error(`code on this page names ${unknown.join(', ')}: add each to ORIGIN_DIRECTIVES, BEACONS, OPEN_ORIGINS or LINK_ONLY_ORIGINS in scripts/csp.mjs`);
	const unknownSockets = [...sockets].filter((o) => !SOCKET_ORIGINS.includes(o));
	if (unknownSockets.length) throw new Error(`code on this page opens ${unknownSockets.join(', ')}: a WebSocket origin is a policy decision; Live's relays live in docs/src/components/studio/live/live-relays.js (SOCKET_ORIGINS)`);
	// A page that gets no policy has no allowance to compute. A redirect stub has no content to protect,
	// so it gets none either, after the same review.
	const none = noPolicyReason(html, { frame, evals });
	if (none) return { exempt: none, allow: {} };
	/** @type {Record<string, string[]>} */
	const allow = {};
	// The shells are same-origin FILES a frame loads: the sandbox shell, for the code-package runner and the draw host
	// (lib/packages/sandbox-shell.mjs), and the player frame shell, for the Studio's Webpage export
	// (lib/export/player-frame-shell.mjs), and the sealed frame that fetches another site's picture
	// (lib/packages/image-fetch-shell.mjs). A page that can open one needs `frame-src 'self'`; a srcdoc preview is not
	// fetched and needs nothing. Every other page keeps `'none'`.
	if (sandbox) allow['frame-src'] = ["'self'"];
	const add = (d, source) => {
		const list = (allow[d] ??= []);
		if (!list.includes(source)) list.push(source);
	};
	for (const o of [...origins].sort()) for (const d of ORIGIN_DIRECTIVES[o] ?? []) add(d, `https://${o}`);
	for (const url of [...runtimes].sort()) for (const [d, sources] of Object.entries(MEASURED[url])) for (const source of sources) add(d, source);
	for (const o of [...sockets].sort()) add('connect-src', o);
	const exempt = [...origins].some((o) => OPEN_ORIGINS.includes(o)) ? 'network' : null;
	return { exempt, allow };
}

/** `allow` with a page's own sources (PAGE_SOURCES) added, each once. */
export function withPageSources(allow, extra = {}) {
	const out = Object.fromEntries(Object.entries(allow).map(([d, l]) => [d, [...l]]));
	for (const [d, sources] of Object.entries(extra)) for (const src of sources) if (!(out[d] ??= []).includes(src)) out[d].push(src);
	return out;
}

/** Why a page gets no policy, or null when it gets one (`classify(...).exempt`). */
export function exemption(html, reach) {
	return classify(html, reach).exempt;
}

function pages(dist) {
	const out = [];
	(function walk(dir) {
		for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
			const p = path.join(dir, e.name);
			if (e.isDirectory()) {
				if (e.name !== '_astro' && !p.includes(`${path.sep}playground${path.sep}v`)) walk(p);
			} else if (e.name.endsWith('.html')) out.push(p);
		}
	})(dist);
	return out;
}

/**
 * Pages that WOULD get the policy and are held back by name, each with why. A held page that would
 * not get a policy anyway, or that no longer exists, fails the build, so the list cannot rot.
 */
export const HELD_ROUTES = Object.freeze({
	// The two voice demos reach the same voice runtime as the Studio (docs/src/playground/voice-model.js), whose hosts
	// IMPORTED_RUNTIMES now names, so they would get the policy with the Studio. Held until the change that drives their
	// voices under it: the Studio's slice covered the Studio only (followups.d/3277-p1-csp-remaining-pages.md, NETWORK).
	'libraries/cadenza/index.html': 'its on-device voice is not yet driven under the policy',
	'libraries/suono/index.html': 'its on-device voice is not yet driven under the policy',
});

const EMAIL_FORM = Object.freeze({ 'form-action': Object.freeze(['https://buttondown.com/api/emails/embed-subscribe/feybon']) });

/**
 * Sources ONE page's policy names on top of what its code reaches, each with why: the place for a choice about a page
 * rather than about the code it loads, so it widens that page alone. What is queued for /studio/ (2026-12-11):
 * the owner's call on consented web images (`img-src` and `media-src`; engineering/decisions/2026-12-11-studio-csp.md
 * §6). The Drive sign-in's Google host is not here: its code names it, so ORIGIN_DIRECTIVES gives it to the page that
 * reaches that code. An entry for a page that gets no policy, or that the build did not produce, fails the build.
 * @type {Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>}
 */
export const PAGE_SOURCES = Object.freeze({
	// The home page's email form posts to Buttondown (WaitlistForm, src/components/landing/sections.tsx). A form is markup,
	// which `classify` does not read, so no list named it and the browser refused every sign-up (found live on
	// 2026-12-29). The full address, so the form can reach our list and no other. e2e/home-email-form.spec.ts submits it.
	// Chrome also holds the redirects that follow to this list: Buttondown sends the reader back to feybon.com/news/,
	// which `'self'` covers.
	'index.html': EMAIL_FORM,
	'news/index.html': EMAIL_FORM, // the same form, on the newsletter page
});

/** The fewest pages that must carry the policy (see the check in `main`). */
export const MIN_POLICY_PAGES = 217;

function main() {
	const check = process.argv.includes('--check');
	const reach = moduleGraph(DIST);
	const errors = [];
	let applied = 0;
	const exempt = { frame: 0, eval: 0, network: 0, held: 0 };
	const held = new Set();
	const paged = new Set();
	const named = [];
	for (const file of pages(DIST)) {
		const rel = path.relative(DIST, file);
		const html = fs.readFileSync(file, 'utf8');
		const metas = html.match(META_RE) ?? [];
		let why;
		let allow;
		const key = rel.split(path.sep).join('/');
		try {
			({ exempt: why, allow } = classify(html, reach));
		} catch (err) {
			errors.push(`${rel}: ${err.message}`);
			// The page exists, so a held page reports only the error above, not "HELD_ROUTES names a page the
			// build did not produce" (`held` is read only for HELD_ROUTES keys).
			held.add(key);
			continue;
		}
		if (why === 'redirect') continue; // reviewed above; no content, so no policy and no count
		if (Object.hasOwn(HELD_ROUTES, key)) {
			held.add(key);
			if (why) errors.push(`${key}: HELD_ROUTES holds it back, but it gets no policy anyway (${why}); remove the entry`);
			why = 'held';
		}
		if (why) {
			exempt[why]++;
			named.push(`${rel.replace(/index\.html$/, '') || '/'} (${why})`);
			// Applying is idempotent: a page that has become exempt since an earlier run loses
			// its old policy. Checking reports one, which would break the page.
			if (metas.length && !check) fs.writeFileSync(file, html.replace(META_RE, ''));
			else if (metas.length) errors.push(`${rel}: a ${why} page carries a CSP, which would break it`);
			continue;
		}
		applied++;
		if (Object.hasOwn(PAGE_SOURCES, key)) {
			paged.add(key);
			allow = withPageSources(allow, PAGE_SOURCES[key]);
		}
		if (!check) {
			fs.writeFileSync(file, withPolicy(html, allow));
			continue;
		}
		if (metas.length !== 1) {
			errors.push(`${rel}: ${metas.length} CSP meta tags (want 1)`);
			continue;
		}
		if (withPolicy(html, allow) !== html) {
			const theirs = ownOriginsIn(metas[0]);
			errors.push(
				theirs && withPolicy(html, allow, theirs) === html
					? `${rel}: the policy was written for other site origins (${theirs.join(' ')}, this run names ${selfOrigins().join(' ')}); check with the --self-origin the build used`
					: `${rel}: CSP hashes do not match the page's inline scripts (a step rewrote it after csp.mjs?)`,
			);
		}
	}
	for (const re of reach.staleShellFramed()) errors.push(`SHELL_FRAMED_CHUNKS names ${re}, which matches no chunk that writes an inline-script document; remove the entry`);
	for (const key of Object.keys(PAGE_SOURCES)) if (!paged.has(key)) errors.push(`${key}: PAGE_SOURCES names a page that gets no policy, or that the build did not produce; remove the entry`);
	for (const key of Object.keys(HELD_ROUTES)) if (!held.has(key)) errors.push(`${key}: HELD_ROUTES names a page the build did not produce; remove the entry`);
	// A FLOOR, so a page that silently loses its policy fails the build instead of printing one line
	// nobody reads (an exemption is computed, not declared: a new import can strip a page). Raise it
	// when a change covers more pages; lowering it is a decision a PR states.
	if (applied < MIN_POLICY_PAGES) errors.push(`only ${applied} page(s) got a policy, below the floor of ${MIN_POLICY_PAGES}: a change stripped the policy from a page (the exempt list below names each and why)`);
	if (errors.length) {
		console.error(`csp: ${errors.length} problem(s)\n  ${errors.join('\n  ')}${named.length ? `\n  exempt: ${named.join(', ')}` : ''}`);
		process.exit(1);
	}
	console.log(`csp: ${check ? 'verified' : 'applied'} a strict policy on ${applied} page(s); left without one: ${exempt.frame} that write an inline-script frame, ${exempt.eval} that evaluate code, ${exempt.network} that import from an open origin, ${exempt.held} held back by name${named.length ? ` (${named.join(', ')})` : ''}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
