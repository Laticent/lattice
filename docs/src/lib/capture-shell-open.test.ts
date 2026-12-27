// writeIntoCaptureShell (docs/src/lib/capture-shell-open.js): the export's document goes into the capture shell one slice
// per task, and it says when the last slide is in, so no export photographs half a deck.
// jsdom loads no frame, so a stand-in document records what was written and when; real engines are pinned by
// docs/e2e/studio-export-slow-capture.spec.ts.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAPTURE_FRAME_CSP } from '../../../lib/export/capture-frame-shell.mjs';
import { captureDocumentSlices, writeIntoCaptureShell } from './capture-shell-open.js';

const HEAD = '<!doctype html><html><head><meta charset="utf-8"><style>/* </head><body> <section> */</style><script src="feybon-frame-agents.js" data-agent="fontgate"></script></head><body>';
const slide = (n: number) => `<section id="s${n}"><img alt="a <script src=x> tag">Slide ${n}</section>`;
const TAIL = '<script src="runtime.js"></script><script src="feybon-frame-agents.js" data-agent="geom"></script><script src="feybon-frame-agents.js" data-agent="fit"></script></body></html>';
const doc = (n: number) => `${HEAD}<svg></svg><div class="feybon">${Array.from({ length: n }, (_, i) => slide(i + 1)).join('')}</div>${TAIL}`;

/** A frame whose written document records each write with the task it ran in, and whose scripts run at once. */
function standIn({ stalled = '' } = {}) {
	let task = 0;
	const writes: { text: string; task: number; display: string }[] = [];
	const listeners = new Map<string, Set<(e: unknown) => void>>();
	const fire = (type: string, target: unknown) => {
		for (const l of [...(listeners.get(type) ?? [])]) l({ type, target });
	};
	const frame = { style: { display: '' }, src: '', onload: null as null | (() => Promise<void>), contentDocument: null as unknown };
	const written = {
		readyState: 'complete',
		body: null as unknown,
		closed: null as number | null,
		querySelector: () => ({ getAttribute: () => CAPTURE_FRAME_CSP }),
		open() { written.readyState = 'loading'; written.body = null; },
		addEventListener(type: string, l: (e: unknown) => void) { listeners.set(type, (listeners.get(type) ?? new Set()).add(l)); },
		removeEventListener(type: string, l: (e: unknown) => void) { listeners.get(type)?.delete(l); },
		write(text: string) {
			writes.push({ text, task, display: frame.style.display });
			if (text.includes('<body')) written.body = {};
			if (text.startsWith('<script') && !(stalled && text.includes(stalled))) for (const _ of text.match(/<script/g) ?? []) fire('load', { localName: 'script' });
		},
		close() { written.closed = task; written.readyState = 'complete'; fire('readystatechange', written); },
	};
	frame.contentDocument = written;
	// Counts tasks: the writer yields through a MessageChannel, so each delivered message is one.
	const Real = globalThis.MessageChannel;
	vi.stubGlobal('MessageChannel', class {
		port1: { onmessage: null | (() => void); close(): void } = { onmessage: null, close() {} };
		port2 = {
			postMessage: () => {
				const c = new Real();
				c.port1.onmessage = () => { c.port1.close(); task++; this.port1.onmessage?.(); };
				c.port2.postMessage(0);
			},
		};
	});
	return { frame: frame as unknown as HTMLIFrameElement & { onload: () => Promise<void> }, written, writes, fire };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('captureDocumentSlices', () => {
	it('cuts at the body, each slide and each closing script, and loses nothing', () => {
		const { head, slides, scripts } = captureDocumentSlices(doc(3));
		expect(head + slides.join('') + scripts.join('')).toBe(doc(3));
		expect(head).toBe(HEAD); // the literal tags inside the stylesheet are not cuts
		expect(slides.map((s) => s.match(/<section/g)?.length ?? 0), 'the wrapper, then one slide each').toEqual([0, 1, 1, 1]);
		expect(scripts.map((s) => s.match(/<script/g)?.length), 'the runtime, then the agents together').toEqual([1, 2]);
	});

	it('loses nothing of a deck with no slides', () => {
		const { head, slides, scripts } = captureDocumentSlices(doc(0));
		expect(head + slides.join('') + scripts.join('')).toBe(doc(0));
	});
});

describe('writeIntoCaptureShell', () => {
	it('writes each slide and the runtime, then the agents, then closes, each in a task of its own', async () => {
		const { frame, written, writes } = standIn();
		const ready = vi.fn();
		writeIntoCaptureShell(frame, 'shell.html', doc(5), ready, vi.fn());
		await frame.onload();
		expect(writes.map((w) => w.text).join('')).toBe(doc(5));
		expect(writes, 'the head, the wrapper, five slides, the runtime, the agents').toHaveLength(9);
		const tasks = writes.map((w) => w.task);
		expect(new Set(tasks).size, 'no two slices share a task').toBe(writes.length);
		expect(written.closed, 'the close, which runs the deck\'s boot, shares none either').toBeGreaterThan(Math.max(...tasks));
		expect(ready).toHaveBeenCalledTimes(1);
	});

	it('is never ready, nor says the slides are in, while a slide is held', async () => {
		const { frame, writes } = standIn();
		const release: (() => void)[] = [];
		vi.stubGlobal('MessageChannel', class {
			port1: { onmessage: null | (() => void); close(): void } = { onmessage: null, close() {} };
			port2 = { postMessage: () => { release.push(() => this.port1.onmessage?.()); } };
		});
		const ready = vi.fn();
		const slidesIn = vi.fn();
		writeIntoCaptureShell(frame, 'shell.html', doc(4), ready, vi.fn()).then(slidesIn);
		const done = frame.onload();
		const next = async () => {
			await vi.waitFor(() => expect(release).toHaveLength(1));
			release.pop()?.();
			await new Promise((r) => setTimeout(r)); // its slice is in
		};
		while (writes.length < 4) await next();
		// Half the slides are in.
		expect(writes.map((w) => w.text).join('')).toContain(slide(2));
		expect(slidesIn).not.toHaveBeenCalled();
		expect(ready).not.toHaveBeenCalled();
		while (writes.length < 7) await next(); // the head, the wrapper, four slides, the runtime
		await next(); // the agents
		await next(); // the close
		await done;
		expect(slidesIn).toHaveBeenCalledTimes(1);
		expect(ready).toHaveBeenCalledTimes(1);
	});

	it('writes nothing into a page that is not the shell, and says so once the fallback has run', async () => {
		const { frame, written, writes } = standIn();
		written.querySelector = () => ({ getAttribute: () => "default-src 'self'" }); // the offline page's own policy
		const order: string[] = [];
		const ready = vi.fn();
		const slidesIn = writeIntoCaptureShell(frame, 'shell.html', doc(2), ready, () => order.push('fallback')).then(() => order.push('slides in'));
		await frame.onload();
		await slidesIn;
		expect(order).toEqual(['fallback', 'slides in']);
		expect(writes).toEqual([]);
		expect(ready).not.toHaveBeenCalled();
	});

	it('stops when the frame leaves the page', async () => {
		const { frame, written, writes } = standIn();
		const ready = vi.fn();
		writeIntoCaptureShell(frame, 'shell.html', doc(6), ready, vi.fn());
		const write = written.write;
		written.write = (text: string) => {
			write(text);
			if (writes.length === 3) (frame as unknown as { contentDocument: unknown }).contentDocument = null;
		};
		await frame.onload();
		expect(writes).toHaveLength(3);
		expect(written.closed).toBeNull();
		expect(ready).not.toHaveBeenCalled();
	});

	it('keeps the frame out of layout until its slides are in', async () => {
		const { frame, writes } = standIn();
		writeIntoCaptureShell(frame, 'shell.html', doc(3), vi.fn(), vi.fn());
		await frame.onload();
		expect(writes.filter((w) => w.text.startsWith('<section')).map((w) => w.display)).toEqual(['none', 'none', 'none']);
		expect(writes.filter((w) => w.text.startsWith('<script')).map((w) => w.display)).toEqual(['', '']);
	});

	it('holds the rest for a script still loading, with every slide in, and goes on when it lands', async () => {
		const { frame, written, writes, fire } = standIn({ stalled: 'runtime.js' });
		const ready = vi.fn();
		const slidesIn = writeIntoCaptureShell(frame, 'shell.html', doc(2), ready, vi.fn());
		const done = frame.onload();
		await vi.waitFor(() => expect(writes.at(-1)?.text).toContain('runtime.js'));
		await slidesIn; // the slides are in, so the export may go on without the file
		expect(frame.style.display).toBe('');
		fire('load', { localName: 'img' }); // a picture landing is not the script
		await new Promise((r) => setTimeout(r));
		expect(writes.at(-1)?.text).toContain('runtime.js');
		expect(ready).not.toHaveBeenCalled();
		fire('error', { localName: 'script' });
		await done;
		expect(writes.map((w) => w.text).join('')).toBe(doc(2));
		expect(written.closed).not.toBeNull();
		expect(ready).toHaveBeenCalledTimes(1);
	});
});
