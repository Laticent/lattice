// @vitest-environment node
import { describe, expect, it } from 'vitest';
// Astro's own guard, by file: the package's exports do not name it. A rename in an Astro upgrade fails this import, which is the point.
import { secFetchMiddleware } from '../../node_modules/astro/dist/vite-plugin-astro-server/sec-fetch.js';
import drawFrameCors, { FRAME_ASSETS } from './vite-draw-frame-cors.mjs';

/**
 * `vite-draw-frame-cors.mjs` lets the sandboxed draw frame (origin `null`) load its assets from the local servers.
 * The frame's requests are cross-site, and Astro's dev server answers every cross-site subresource request with a 403,
 * so the dev server drew every diagram twice (the frame's draw failed and the page drew again). These drive a request
 * through a middleware stack built in the order the dev server builds it, with Astro's REAL guard, and pin what the
 * plugin lets through and what it still leaves to the guard.
 */

type Req = { method: string; url: string; headers: Record<string, string> };
type Res = { statusCode: number; headers: Record<string, string>; setHeader: (k: string, v: string) => void; writeHead: (code: number) => void; end: () => void; body?: string };
type Mw = (req: Req, res: Res, next: () => void) => void;
type Layer = { route: string; handle: Mw };

// The guard only calls `logger.warn`, and only ever reads `url` and `headers` off the request, so these test doubles stand in for both.
const guard = secFetchMiddleware({ warn: () => {} } as never, undefined) as unknown as Mw;

/** The dev server's order: plugin pre hooks, then each post hook in turn (Astro's first: it unshifts its guard to the front). */
function devStack({ withPlugin = true } = {}): Layer[] {
	const stack: Layer[] = [];
	const middlewares = { stack, use: (handle: Mw) => stack.push({ route: '', handle }) };
	const post = withPlugin ? drawFrameCors().configureServer({ middlewares }) : undefined;
	stack.unshift({ route: '', handle: guard });
	post?.();
	return stack;
}

function previewStack(): Layer[] {
	const stack: Layer[] = [];
	drawFrameCors().configurePreviewServer({ middlewares: { use: (handle: Mw) => stack.push({ route: '', handle }) } });
	return stack;
}

/** Runs the stack the way connect does; a layer that never calls `next` answered the request. Reaching the end serves a 200. */
function serve(stack: Layer[], url: string, site?: string, method = 'GET') {
	const req: Req = { method, url, headers: { origin: 'null', 'sec-fetch-mode': 'cors', ...(site ? { 'sec-fetch-site': site } : {}) } };
	const res: Res = {
		statusCode: 200,
		headers: {},
		setHeader(k, v) {
			this.headers[k.toLowerCase()] = v;
		},
		writeHead(code) {
			this.statusCode = code;
		},
		end() {
			this.body = 'ended';
		},
	};
	let i = 0;
	const next = () => {
		const layer = stack[i++];
		if (layer) layer.handle(req, res, next);
		else res.writeHead(200);
	};
	next();
	return { status: res.statusCode, acao: res.headers['access-control-allow-origin'] };
}

const FRAME_MODULE = '/playground/v/abc123/frames/mermaid/mermaid.esm.min.mjs';

describe('vite-draw-frame-cors', () => {
	it('lets the frame load its Mermaid module past Astro’s guard on the dev server, with the CORS header', () => {
		expect(serve(devStack(), FRAME_MODULE, 'cross-site')).toEqual({ status: 200, acao: '*' });
	});

	it('fails without the plugin: Astro’s guard refuses the frame', () => {
		expect(serve(devStack({ withPlugin: false }), FRAME_MODULE, 'cross-site').status).toBe(403);
	});

	it('covers the frame’s fonts too', () => {
		for (const url of ['/playground/v/abc123/palettes/fonts/x.woff2', '/playground/v/abc123/katex/fonts/y.woff2?v=1']) {
			expect(serve(devStack(), url, 'cross-site')).toEqual({ status: 200, acao: '*' });
		}
	});

	it('leaves every other path to the guard', () => {
		for (const url of ['/playground/', '/src/lib/load-engine.ts', '/playground/v/abc123/esm/engine.js', '/x/playground/v/abc123/frames/a.mjs']) {
			expect(serve(devStack(), url, 'cross-site')).toEqual({ status: 403, acao: undefined });
		}
	});

	it('changes nothing for a same-origin request', () => {
		expect(serve(devStack(), FRAME_MODULE, 'same-origin')).toEqual({ status: 200, acao: '*' });
		expect(serve(devStack(), '/playground/', 'same-origin')).toEqual({ status: 200, acao: undefined });
	});

	it('sends the header on the preview server, which has no guard', () => {
		expect(serve(previewStack(), FRAME_MODULE, 'cross-site')).toEqual({ status: 200, acao: '*' });
		expect(serve(previewStack(), '/playground/', 'cross-site')).toEqual({ status: 200, acao: undefined });
	});

	it('names exactly the three frame folders', () => {
		for (const dir of ['frames/', 'palettes/fonts/', 'katex/fonts/']) expect(FRAME_ASSETS.test(`/playground/v/h/${dir}`)).toBe(true);
		for (const dir of ['esm/', 'palettes/', 'katex/', 'fonts/', 'frames']) expect(FRAME_ASSETS.test(`/playground/v/h/${dir}`)).toBe(false);
	});

	it('lets only a read past the guard', () => {
		for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) expect(serve(devStack(), FRAME_MODULE, 'cross-site', method).status).toBe(403);
		expect(serve(devStack(), FRAME_MODULE, 'cross-site', 'HEAD').status).toBe(200);
	});
});
