// Unit tests for the pure halves of scripts/csp.mjs, plus one run of the step on a tiny fixture site.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LIVE_RELAYS } from '../src/components/studio/live/live-relays.js';
import { BEACONS, chunkTraits, classify, evaluatesCode, exemption, IMPORTED_RUNTIMES, LINK_ONLY_ORIGINS, OPEN_ORIGINS, ORIGIN_DIRECTIVES, ownOriginsIn, PAGE_SOURCES, PREVIEW_ORIGIN, policyFor, RUNTIME_ORIGINS, SHELL_FRAMED_CHUNKS, SOCKET_ORIGINS, selfOrigins, sha256, withPageSources, withPolicy, writesInlineFrameScript } from './csp.mjs';
import { BEACON_SRC, LOADER_TAG, REPORT_ORIGIN } from './web-analytics.mjs';

// The site's own origins, which every 'self' directive names beside it, as this run's environment builds them.
const OWN = selfOrigins([]).join(' '); // as this run's environment builds it (a PR run in CI adds the preview project)

const page = (head, body = '') => `<!doctype html><html><head><meta charset="utf-8"><title>t</title>${head}</head><body>${body}</body></html>`;
const scriptHashes = (html) => policyFor(html).match(/script-src ([^;]*)/)[1].split(' ').filter((t) => t.startsWith("'sha256-"));

describe('policyFor', () => {
	it('hashes each executed inline script, exactly as written', () => {
		const html = page('<script>var a = 1;</script>', '<script type="module">import "./x.js";</script>');
		expect(scriptHashes(html).sort()).toEqual([sha256('var a = 1;'), sha256('import "./x.js";')].sort());
	});

	it('skips scripts loaded by src and JSON data blocks, which CSP does not hash', () => {
		const html = page('<script src="/_astro/a.js"></script><script type="application/ld+json">{"a":1}</script><script type="application/json">{}</script>');
		expect(scriptHashes(html)).toEqual([]);
	});

	it('is not fooled by `<script>` or `<style>` written inside a comment or a style', () => {
		// The SiteHeader shape: a comment that names `<style>`, then a real style, then a script.
		const html = page('<!-- a <style> here, and a <script> too --><style>a{b:c}</style><script>real()</script>');
		expect(scriptHashes(html)).toEqual([sha256('real()')]);
		// A comment that mentions `<script>` before a real one: a scripts-only pass would start a
		// phantom element at the comment and hash ` mention --><script>real()` instead.
		const html1 = page('<!-- a <script> mention --><script>real()</script>');
		expect(scriptHashes(html1)).toEqual([sha256('real()')]);
		const html2 = page('<style>/* <script>x</script> */ a{}</style><script>y()</script>');
		expect(scriptHashes(html2)).toEqual([sha256('y()')]);
		// An end tag with attributes or whitespace is valid HTML and still closes the script.
		const html3 = page('<script>z()</script\t\n foo><script>w()</script >');
		expect(scriptHashes(html3).sort()).toEqual([sha256('z()'), sha256('w()')].sort());
	});

	it('allows nothing it was not given: no inline handlers, no eval, no other origin', () => {
		const p = policyFor(page(''), {}, ['https://feybon.com']);
		expect(p).toContain("default-src 'self'");
		expect(p).not.toMatch(/script-src[^;]*'unsafe-(inline|hashes)'/);
		expect(p).not.toMatch(/'unsafe-eval'/);
		expect(p).toContain("object-src 'none'");
		expect(p).toContain("frame-src 'none'");
		expect(p).toContain("img-src 'self' https://feybon.com data: blob:");
		expect(p).toContain("connect-src 'self' https://feybon.com");
		// The one exception, the desktop app's Windows save channel, has its own test below.
		expect(p.replace(' http://ipc.localhost;', ';')).not.toMatch(/https?:\/\/(?!feybon\.com)/);
	});

	// Gecko matches an inherited 'self' wrongly for a subresource the service worker answers to a srcdoc
	// preview, so every directive that names 'self' names the site's origins beside it.
	it('names the site’s own origins beside every \'self\' that a preview frame loads through', () => {
		const p = policyFor(page(''), {}, ['https://feybon.com']);
		for (const d of ['script-src', 'style-src', 'img-src', 'font-src', 'media-src', 'connect-src', 'worker-src']) {
			expect(p, d).toMatch(new RegExp(`${d} 'self' https://feybon\\.com(?: |;|$)`));
		}
		expect(p).toContain("default-src 'self';");
		expect(p).toContain("base-uri 'self';");
	});
	it('names the preview project only on a pull-request build, never in production', () => {
		expect(selfOrigins([], {})).toEqual(['https://feybon.com', 'https://feybon.studio']);
		expect(selfOrigins([], { GITHUB_HEAD_REF: 'claude/x' })).toEqual(['https://feybon.com', 'https://feybon.studio', PREVIEW_ORIGIN]);
		expect(selfOrigins([], { GITHUB_HEAD_REF: '' })).toEqual(['https://feybon.com', 'https://feybon.studio']);
	});
	it('takes a local origin with any port for the e2e build, and nothing looser', () => {
		expect(selfOrigins(['--self-origin=http://localhost:*'], {})).toEqual(['https://feybon.com', 'https://feybon.studio', 'http://localhost:*']);
		for (const bad of ['http://*', 'http://127.0.0.1:*/x', '*', 'http://127.0.0.1:**', 'javascript:1']) expect(() => selfOrigins([`--self-origin=${bad}`], {}), bad).toThrow(/self-origin/);
		const p = policyFor(page(''), {}, ['https://feybon.com', 'http://localhost:*']);
		expect(ownOriginsIn(`<meta content="${p}">`)).toEqual(['https://feybon.com', 'http://localhost:*']);
	});
	// --check rebuilds the policy with this run's origins; a page built with --self-origin (build:e2e)
	// differs only there, and reading the page's own origins back is what tells that from a rewrite.
	it('does not count a `<script>` code span inside a template literal as a frame script', () => {
		expect(writesInlineFrameScript('const doc=`| HTML tags like \\`<script>\\` printed |`')).toBe(false);
		// …while a real inline frame script in a template literal still counts.
		expect(writesInlineFrameScript('f.srcdoc=`<html><body><script>go()</script></body></html>`')).toBe(true);
		// A script BODY that starts with an escaped backtick is markup, not a code span (second checker, 32ab992).
		expect(writesInlineFrameScript('f.srcdoc=`<html><body>\\`<script>\\`x\\`;go()</script></body></html>`')).toBe(true);
		expect(writesInlineFrameScript('const t=`use a \\`<script>\\` tag.`')).toBe(false);
	});
	it('reads back the site origins a written policy names, so --check can tell them from a rewrite', () => {
		const page = '<!doctype html><html><head><meta charset="utf-8"><script>1</script></head><body></body></html>';
		const own = ['https://feybon.com', 'http://localhost:4321'];
		const written = withPolicy(page, {}, own);
		const meta = written.match(/<meta http-equiv="Content-Security-Policy"[^>]*>/)?.[0] ?? '';
		expect(ownOriginsIn(meta)).toEqual(own);
		expect(withPolicy(written, {}, ['https://feybon.com'])).not.toBe(written);
		expect(withPolicy(written, {}, ownOriginsIn(meta) ?? [])).toBe(written);
		expect(ownOriginsIn('<meta content="default-src \'self\'">')).toBeNull();
	});
	it('takes a local origin from --self-origin, and refuses anything that is not an origin', () => {
		expect(selfOrigins(['node', 'csp.mjs', '--self-origin=http://localhost:4321'], {})).toEqual(['https://feybon.com', 'https://feybon.studio', 'http://localhost:4321']);
		for (const bad of ["http://x; script-src 'unsafe-inline'", 'javascript:1', 'https://a.example/path', "'unsafe-eval'"]) {
			expect(() => selfOrigins([`--self-origin=${bad}`], {}), bad).toThrow(/not a scheme/);
		}
	});
});

describe('the desktop app', () => {
	it('lets every policy page reach the desktop save channel and nothing else of the app', () => {
		const p = policyFor(page(''));
		const connect = p.match(/connect-src ([^;]*)/)[1].split(' ');
		// Linux and macOS (`ipc:`), Windows (`http://ipc.localhost`, WebView2's address for it).
		expect(connect.slice(-2)).toEqual(['ipc:', 'http://ipc.localhost']);
		expect(connect).not.toContain('http://tauri.localhost');
		// connect-src only: no other directive names either address.
		expect(p.split('; ').filter((d) => d.includes('ipc:') || d.includes('ipc.localhost'))).toEqual([expect.stringMatching(/^connect-src /)]);
	});
});

describe('withPolicy', () => {
	it('puts one policy right after <meta charset>, and is idempotent', () => {
		const once = withPolicy(page('<script>z()</script>'));
		expect(once).toMatch(/^<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"/);
		expect(withPolicy(once)).toBe(once);
		expect(once.match(/Content-Security-Policy/g)).toHaveLength(1);
	});
});

describe('exemption', () => {
	// A fake module graph: each entry chunk maps to what everything it can load contains.
	const reach = (graph) => (roots) => {
		const origins = new Set();
		const runtimes = new Set();
		const sockets = new Set();
		let frame = false;
		let evals = false;
		let sandbox = false;
		for (const r of roots) {
			frame ||= Boolean(graph[r]?.frame);
			evals ||= Boolean(graph[r]?.evals);
			sandbox ||= Boolean(graph[r]?.sandbox);
			for (const o of graph[r]?.origins ?? []) origins.add(o);
			for (const u of graph[r]?.runtimes ?? []) runtimes.add(u);
			for (const o of graph[r]?.sockets ?? []) sockets.add(o);
		}
		return { frame, evals, sandbox, origins, runtimes, sockets };
	};
	const withApp = page('<script type="module" src="/_astro/app.js"></script>');

	it('gives a policy to a page that builds a preview frame, whose scripts are now same-origin files', () => {
		// Stage 1 exempted any page whose HTML named the runtime; stage 2 does not.
		expect(exemption(page('', '<x-island props="{runtimeUrl:1}">'), reach({}))).toBeNull();
	});
	it('exempts a page that can load a module writing a same-origin document with an inline script', () => {
		expect(exemption(withApp, reach({ 'app.js': { frame: true } }))).toBe('frame');
	});
	it('exempts a page whose code can evaluate a string as script', () => {
		expect(exemption(withApp, reach({ 'app.js': { evals: true } }))).toBe('eval');
	});
	it('reviews a redirect stub like any page, then leaves it without a policy', () => {
		const stub = (body = '') => page(`<meta http-equiv="refresh" content="0; url=/next/">${body}`);
		expect(exemption(stub(), reach({}))).toBe('redirect');
		expect(exemption(stub('<script type="module" src="/_astro/app.js"></script>'), reach({ 'app.js': { origins: ['openrouter.ai'] } }))).toBe('redirect');
		expect(() => classify(stub('<script type="module" src="/_astro/app.js"></script>'), reach({ 'app.js': { origins: ['unlisted.example'] } }))).toThrow(/names unlisted\.example/);
		expect(() => classify(stub('<script>new WebSocket("wss://unlisted.example")</script>'), reach({}))).toThrow(/opens wss:\/\/unlisted\.example/);
		for (const kind of ['frame', 'evals']) expect(exemption(stub('<script type="module" src="/_astro/app.js"></script>'), reach({ 'app.js': { [kind]: true } })), kind).toBe('redirect');
	});
	it('reviews the outside origins and sockets of a frame or eval page too', () => {
		for (const kind of ['frame', 'evals']) {
			expect(() => classify(withApp, reach({ 'app.js': { [kind]: true, origins: ['unlisted.example'] } })), kind).toThrow(/names unlisted\.example/);
			expect(() => classify(withApp, reach({ 'app.js': { [kind]: true, sockets: ['wss://unlisted.example'] } })), kind).toThrow(/opens wss:\/\/unlisted\.example/);
			expect(classify(withApp, reach({ 'app.js': { [kind]: true, origins: ['openrouter.ai'] } })).exempt).toBe(kind === 'frame' ? 'frame' : 'eval');
		}
	});
	it('ignores the globalThis fallback that never runs in a browser, and counts real evaluation', () => {
		expect(evaluatesCode('var g=globalThis||Function(`return this`)();')).toBe(false);
		expect(evaluatesCode("var g=self||Function('return this')();")).toBe(false);
		expect(evaluatesCode('x=new Function(a,b)')).toBe(true);
		expect(evaluatesCode('y=eval(s)')).toBe(true);
		expect(evaluatesCode('this.Function(x)')).toBe(false);
		// At the very start of the code, as an inline script can open (found with the security desk's inline check).
		expect(evaluatesCode('eval(s)')).toBe(true);
		expect(evaluatesCode('Function(s)()')).toBe(true);
	});
	it('ignores the never-run and caught evaluations, each by its exact shape, and nothing near them', () => {
		// function-bind's polyfill, JSZip's setImmediate string callback, CodeMirror's Pug syntax probe.
		expect(evaluatesCode('r=Function(`binder`,`return function (`+o.join(`,`)+`){ return binder.apply(this,arguments); }`)(i)')).toBe(false);
		expect(evaluatesCode('u.setImmediate=function(e){typeof e!=`function`&&(e=Function(``+e));}')).toBe(false);
		expect(evaluatesCode('if(x)try{return Function(``,`var x `+r.attrValue),r.a=1}catch(e){}')).toBe(false);
		// The same names doing real evaluation still count.
		expect(evaluatesCode('r=Function(`binder`)+Function(src)')).toBe(true);
		expect(evaluatesCode('typeof e!=`function`&&(e=Function(``+f))')).toBe(true);
		expect(evaluatesCode('try{return Function(``,body)}catch(e){}')).toBe(true);
		// A PREFIX of a tolerated shape is not the shape: the tolerance reads the whole call (found by review).
		expect(evaluatesCode('r=Function(`binder`,userText)(i)')).toBe(true);
		expect(evaluatesCode('r=Function(`binder`,`return function (`+o.join(`,`)+`){`+body+`}`)(i)')).toBe(true);
		expect(evaluatesCode('try{return Function(``,`var x `+anyCode)}catch(e){}')).toBe(true);
	});
	it('counts a document with an interpolated inline script, and not a sandbox document that opens with its own policy', () => {
		expect(writesInlineFrameScript('a=`<main></main>\n<script>${js}<\\/script>`')).toBe(true);
		expect(writesInlineFrameScript('a="<script>"+fit()+"</script>"')).toBe(true);
		expect(writesInlineFrameScript('a=`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${p}"></head><body><script>${s}<\\/script>`')).toBe(false);
		// The shapes review found the first detector missed: the bundled nonce idiom, an interpolated
		// attribute, a module script, a literal body (stage 1's own failure), and a splice that calls a
		// function (a nonce getter: the `(` in the tag read as a regex until the second review).
		for (const code of ['x="<script"+n+">"+js', 'x=`<script${n}>${js}`', 'x=`<script type="module">${js}`', 'x="<script>window.__SLIDE_W="+w', 'x=`<script>var W=${w}`', 'x="<script nonce=\\""+getNonce()+"\\">"+body', "x='<script nonce=\"'+n()+'\">'+js",
			// …and the shapes the red team found it blind to: tag case, an empty or ecmascript type, a data-src.
			'x=`<SCRIPT>${js}`', 'x=`<script type="">${js}`', 'x=`<script type=text/ecmascript>${js}`', 'x=`<script data-src=1>${js}`']) {
			expect(writesInlineFrameScript(code), code).toBe(true);
		}
		// A module-loaded sandbox document: its import map sits between its policy and its script.
		expect(writesInlineFrameScript('a=`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${p}"><script type="importmap">${m}<\\/script></head><body><script type="module">${b}<\\/script>`')).toBe(false);
		// A script loaded from a file, a data block (its type interpolated or not), a pattern, and a
		// mention in prose are not inline scripts.
		expect(writesInlineFrameScript('a=`<script src="${u}"><\\/script>`')).toBe(false);
		expect(writesInlineFrameScript('a="<script"+n+" src=\\""+u+"\\"></script>"')).toBe(false);
		expect(writesInlineFrameScript('a=`<script type="${t}" id="d">${j}<\\/script>`')).toBe(false);
		expect(writesInlineFrameScript('re=/<script[^>]*>/gi')).toBe(false);
		expect(writesInlineFrameScript('never write `<script>` in a deck')).toBe(false);
		expect(writesInlineFrameScript('t.push(`policy:a <script> with a data: source`)')).toBe(false);
	});
	it('gives a page that calls a known origin the policy, with that origin in exactly the directives it needs', () => {
		const { exempt, allow } = classify(withApp, reach({ 'app.js': { origins: ['www.tiktok.com', 'openrouter.ai', 'github.com'] } }));
		expect(exempt).toBeNull();
		expect(allow).toEqual({ 'frame-src': ['https://www.tiktok.com'], 'connect-src': ['https://openrouter.ai', 'https://www.tiktok.com'] });
		const p = policyFor(page(''), allow);
		expect(p).toContain(`connect-src 'self' ${OWN} data: blob: https://openrouter.ai https://www.tiktok.com`);
		expect(p).toContain('frame-src https://www.tiktok.com');
		expect(p).not.toContain("frame-src 'none'");
		expect(p).not.toContain('github.com');
	});
	it("puts Live's relays, and only those, in connect-src as wss: origins, read from the list Live joins", () => {
		// The list Live hands Trystero (live-relays.js) is the list the policy names: one source, so they cannot drift.
		expect(SOCKET_ORIGINS).toEqual(LIVE_RELAYS);
		expect(LIVE_RELAYS.length).toBeGreaterThanOrEqual(3);
		for (const url of LIVE_RELAYS) expect(url).toMatch(/^wss:\/\/[a-z0-9.-]+\.[a-z]{2,}$/);
		// The scan reads a `wss://` origin out of a chunk, as it reads an `https://` one.
		const code = `const r=[${LIVE_RELAYS.map((u) => JSON.stringify(u)).join(',')}];new WebSocket(r[0]);`;
		expect(chunkTraits('live.js', code).sockets).toEqual(LIVE_RELAYS);
		const { exempt, allow } = classify(withApp, reach({ 'app.js': { sockets: LIVE_RELAYS } }));
		expect(exempt).toBeNull();
		expect(allow['connect-src']).toEqual([...LIVE_RELAYS].sort());
		const p = policyFor(page(''), allow);
		// The directive's own sources, token by token: each relay exactly, and never the whole scheme (a bare `wss:` would
		// let any script reach any socket server).
		const connect = (p.split(';').find((d) => d.trim().startsWith('connect-src ')) ?? '').trim().split(/\s+/);
		expect(connect).toEqual(expect.arrayContaining(LIVE_RELAYS));
		expect(connect).not.toContain('wss:');
		// A page whose code opens no socket gets none.
		expect(policyFor(page(''), classify(withApp, reach({ 'app.js': {} })).allow)).not.toContain('wss:');
	});
	it('fails the build on a WebSocket origin the code opens that is not on the list, inline or loaded', () => {
		expect(() => classify(withApp, reach({ 'app.js': { sockets: ['wss://relay.stranger.example'] } }))).toThrow(/relay\.stranger\.example.*live-relays\.js/);
		expect(() => classify(page('<script>new WebSocket("wss://relay.stranger.example")</script>'), reach({}))).toThrow(/relay\.stranger\.example/);
	});
	it('lets a page that can open the sandbox shell frame its own origin, and no other page', () => {
		expect(classify(withApp, reach({ 'app.js': { sandbox: true } })).allow).toEqual({ 'frame-src': ["'self'"] });
		expect(policyFor(page(''), classify(withApp, reach({ 'app.js': {} })).allow)).toContain("frame-src 'none'");
	});
	it('gives a page that imports a pinned runtime every source it was measured to reach, and nothing for the host alone', () => {
		const kokoro = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm';
		const { exempt, allow } = classify(withApp, reach({ 'app.js': { origins: ['cdn.jsdelivr.net', 'openrouter.ai'], runtimes: [kokoro] } }));
		expect(exempt).toBeNull();
		expect(allow['script-src']).toEqual(IMPORTED_RUNTIMES[kokoro]['script-src']);
		expect(allow['connect-src']).toEqual(['https://openrouter.ai', ...IMPORTED_RUNTIMES[kokoro]['connect-src']]);
		// Paths, never the CDN's host: jsDelivr serves any package.
		for (const src of allow['script-src']) expect(src).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/npm\/[^/]+(?:\/[^/]+)?\//);
		expect(policyFor(page(''), allow)).not.toMatch(/https:\/\/cdn\.jsdelivr\.net[ ;]/);
		// Naming the host (a map's provenance link) grants nothing.
		expect(policyFor(page(''), classify(withApp, reach({ 'app.js': { origins: ['cdn.jsdelivr.net'] } })).allow)).not.toMatch(/jsdelivr|hf\.co/);
	});
	it('holds every pinned import URL in the code to the table, so a bump without a re-measure fails', () => {
		const read = (f) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', f), 'utf8');
		const inCode = [read('components/studio/ai/mastro-model.js'), read('playground/voice-model.js')].flatMap((c) => c.match(/https:\/\/cdn\.jsdelivr\.net\/npm\/[^'"`\s]+\/\+esm/g) ?? []);
		expect(new Set(inCode)).toEqual(new Set(Object.keys(IMPORTED_RUNTIMES)));
		for (const url of Object.keys(IMPORTED_RUNTIMES)) expect(url).toMatch(/@\d[^/]*\/\+esm$/);
	});
	it('gives the analytics loader the one pinned beacon file and the report origin, and nothing broader', () => {
		const { exempt, allow } = classify(page(LOADER_TAG), reach({}));
		expect(exempt).toBeNull();
		expect(allow).toEqual({ 'script-src': [BEACON_SRC], 'connect-src': [REPORT_ORIGIN] });
		expect(BEACON_SRC).toMatch(/^https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\/v[0-9a-f]+$/);
		expect(REPORT_ORIGIN).toBe('https://cloudflareinsights.com');
		const p = policyFor(page(LOADER_TAG), allow);
		// The exact file (a path with no trailing slash matches that file only): never the bare host, a folder or a wildcard.
		expect(p.split('; ').find((d) => d.startsWith('script-src')).split(' ')).toContain(BEACON_SRC);
		expect(p).not.toMatch(/https:\/\/static\.cloudflareinsights\.com[ ;]|beacon\.min\.js[ ;]|\*\.cloudflareinsights|cloudflareinsights\.com\/[^ ;]*\/[ ;]/);
		expect(p.match(/cloudflareinsights/g)).toHaveLength(2);
		// A page that does not carry the loader gets neither.
		expect(policyFor(page(''), classify(page(''), reach({})).allow)).not.toMatch(/cloudflareinsights/);
	});
	it('names one source once in a directive, however many origins ask for it', () => {
		const { allow } = classify(withApp, reach({ 'app.js': { origins: ['www.tiktok.com'], runtimes: Object.keys(IMPORTED_RUNTIMES) } }));
		for (const list of Object.values(allow)) expect(new Set(list).size).toBe(list.length);
	});
	it('gives a policy to a page whose code only names link-only origins', () => {
		expect(exemption(withApp, reach({ 'app.js': { origins: ['github.com', 'react.dev'] } }))).toBeNull();
	});
	it('fails on an origin in no list, so a new one is a decision', () => {
		expect(() => exemption(withApp, reach({ 'app.js': { origins: ['tracker.example'] } }))).toThrow(/tracker\.example/);
	});
	it("reads the page's own inline scripts the same as the code it loads", () => {
		// An `is:inline` script runs under the page's policy too: before the security desk's finding,
		// both of these came out "strict, not exempt" and shipped a policy that refused them.
		const inline = (js) => page(`<script>${js}</script><script type="module" src="/_astro/app.js"></script>`);
		expect(() => classify(inline('fetch("https://tracker.example/x")'), reach({ 'app.js': {} }))).toThrow(/tracker\.example.*ORIGIN_DIRECTIVES/);
		expect(exemption(inline('eval("1")'), reach({ 'app.js': {} }))).toBe('eval');
		expect(classify(inline('fetch("https://openrouter.ai/api")'), reach({ 'app.js': {} })).allow).toEqual({ 'connect-src': ['https://openrouter.ai'] });
		expect(classify(inline('import("https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm")'), reach({ 'app.js': {} })).allow['script-src']).toContain('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/');
		// A data block and a script loaded from a file are not inline code.
		expect(exemption(page('<script type="application/ld+json">{"u":"https://tracker.example"}</script>'), reach({}))).toBeNull();
		expect(exemption(page('<script src="/x.js">eval("1")</script>'), reach({}))).toBeNull();
	});
});

describe('the policy', () => {
	it('lets a page compile WebAssembly (Calco’s font subsetter) without allowing JS eval', () => {
		const p = policyFor(page(''));
		expect(p).toContain(`script-src 'self' ${OWN} 'wasm-unsafe-eval'`);
		expect(p).not.toMatch(/'unsafe-eval'/);
	});
	it('lists every runtime and link-only origin once, in exactly one list', () => {
		const all = [...Object.keys(ORIGIN_DIRECTIVES), ...OPEN_ORIGINS, ...LINK_ONLY_ORIGINS];
		expect(new Set(all).size).toBe(all.length);
		expect(new Set(RUNTIME_ORIGINS)).toEqual(new Set([...Object.keys(ORIGIN_DIRECTIVES), ...OPEN_ORIGINS, 'static.cloudflareinsights.com']));
	});
	it('names only directives the policy writes, so an allowance cannot silently miss', () => {
		const written = policyFor(page('')).split('; ').map((d) => d.split(' ')[0]);
		for (const ds of Object.values(ORIGIN_DIRECTIVES)) for (const d of ds) expect(written).toContain(d);
		for (const r of Object.values(IMPORTED_RUNTIMES)) for (const d of Object.keys(r)) expect(written).toContain(d);
		for (const r of Object.values(BEACONS)) for (const d of Object.keys(r)) expect(written).toContain(d);
	});
	it('writes every measured runtime host as a full https source', () => {
		for (const r of Object.values(IMPORTED_RUNTIMES)) for (const list of Object.values(r)) for (const src of list) expect(src).toMatch(/^https:\/\/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?$/);
	});
	it("adds a page's own sources (PAGE_SOURCES) to exactly the directives named, once each", () => {
		const allow = withPageSources({ 'connect-src': ['https://a.example'] }, { 'img-src': ['https:'], 'connect-src': ['https://a.example', 'https://b.example'] });
		expect(allow).toEqual({ 'connect-src': ['https://a.example', 'https://b.example'], 'img-src': ['https:'] });
		const p = policyFor(page(''), allow);
		expect(p).toContain(`img-src 'self' ${OWN} data: blob: https:`);
		expect(p).toContain(`media-src 'self' ${OWN} data: blob:;`);
		// A form may post to our own origin only, unless the page names another.
		expect(p).toMatch(/form-action 'self'$/);
		expect(policyFor(page(''), withPageSources({}, { 'form-action': ['https://a.example'] }))).toMatch(/form-action 'self' https:\/\/a\.example$/);
		// The home page and the newsletter page are the only ones allowed to post elsewhere, and only to our own email list.
		expect(Object.entries(PAGE_SOURCES).filter(([, s]) => s['form-action'])).toEqual(['index.html', 'news/index.html'].map((p) => [p, { 'form-action': ['https://buttondown.com/api/emails/embed-subscribe/feybon'] }]));
		// The site's own origins still read back from img-src (ownOriginsIn), extra sources and all.
		expect(ownOriginsIn(`<meta content="${p}">`)).toEqual(OWN.split(' '));
	});
});

describe('chunkTraits', () => {
	// The shape the player's bundle has: an inline script whose document's policy is written in later, at a slot.
	const player = 'const out=`<!DOCTYPE html><html><head>${SLOT}</head><body><p>x</p><script>${js}</script></body></html>`;';
	it('excuses an inline-script document only in a chunk SHELL_FRAMED_CHUNKS names', () => {
		expect(SHELL_FRAMED_CHUNKS.some((re) => re.test('player-core.generated.Ab12.js'))).toBe(true);
		const named = chunkTraits('player-core.generated.Ab12.js', player);
		expect(named.frame).toBe(false);
		expect(named.shellFramed).toBe(true);
		// The same code in any other chunk still makes its page a frame page.
		const other = chunkTraits('deck-export.Cd34.js', player);
		expect(other.frame).toBe(true);
		expect(other.shellFramed).toBe(false);
	});
	it('excuses nothing in a named chunk that writes no inline-script document', () => {
		expect(chunkTraits('player-core.generated.Ab12.js', 'export const x = 1;')).toMatchObject({ frame: false, shellFramed: false });
	});
	it('marks a chunk that names either shell file, so its page may frame its own origin', () => {
		expect(chunkTraits('a.js', 'u("feybon-sandbox.html")').shell).toBe(true);
		expect(chunkTraits('a.js', 'u("feybon-player-frame.html")').shell).toBe(true);
		expect(chunkTraits('a.js', 'u("feybon-image-fetch.html")').shell).toBe(true);
		expect(chunkTraits('a.js', 'u("feybon-runtime.js")').shell).toBe(false);
	});
	it('reads evaluation, by text and by chunk name, and outside origins', () => {
		expect(chunkTraits('a.js', 'new Function("x")').evals).toBe(true);
		expect(chunkTraits('font-subset.Zz.js', 'export {}').evals).toBe(true);
		expect(chunkTraits('a.js', 'fetch("https://openrouter.ai/x")').origins).toEqual(['openrouter.ai']);
		expect(chunkTraits('a.js', 'import("https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm")').runtimes).toEqual(['https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm']);
		expect(chunkTraits('a.js', 'import("https://cdn.jsdelivr.net/npm/kokoro-js@1.3.0/+esm")').runtimes).toEqual([]);
	});
});

describe('the build step', () => {
	// The step itself, on a fixture site of two redirect stubs: one whose script names an unlisted origin, one clean.
	const run = (stubs) => {
		const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'csp-site-'));
		try {
			fs.mkdirSync(path.join(dist, '_astro'));
			for (const [dir, body] of Object.entries(stubs)) {
				fs.mkdirSync(path.join(dist, dir));
				fs.writeFileSync(path.join(dist, dir, 'index.html'), page('<meta http-equiv="refresh" content="0; url=/">', body));
			}
			return spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'csp.mjs'), '--check', `--dist=${dist}`], { encoding: 'utf8' });
		} finally {
			fs.rmSync(dist, { recursive: true, force: true });
		}
	};

	it('reviews a redirect stub, and leaves a clean one out of the summary', () => {
		const out = run({ named: '<script>fetch("https://unlisted.example/x")</script>', clean: '' });
		expect(out.status).toBe(1);
		expect(out.stderr).toMatch(/named\/index\.html: code on this page names unlisted\.example/);
		expect(out.stderr).not.toMatch(/clean\//);
	});
});
