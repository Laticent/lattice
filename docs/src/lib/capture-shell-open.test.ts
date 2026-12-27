// writeIntoCaptureShell (docs/src/lib/capture-shell-open.js): the export's document goes into the capture shell one slice
// per task, and until the last slice is in the frame says it is still being written, so no export photographs half a deck.
// jsdom loads no frame, so a stand-in document records what was written and when; real engines are pinned by
// docs/e2e/studio-export-slow-capture.spec.ts.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAPTURE_FRAME_CSP } from '../../../lib/export/capture-frame-shell.mjs';
import { captureDocumentSlices, captureShellWriting, writeIntoCaptureShell } from './capture-shell-open.js';

const HEAD = '<!doctype html><html><head><meta charset="utf-8"><style>/* </head><body> <section> */</style><script src="feybon-frame-agents.js" data-agent="fontgate"></script></head><body>';
const slide = (n: number) => `<section id="s${n}">Slide ${n}, a &lt; b</section>`;
const TAIL = '<script src="runtime.js"></script><script src="feybon-frame-agents.js" data-agent="geom"></script><script src="feybon-frame-agents.js" data-agent="fit"></script></body></html>';
const doc = (n: number) => `${HEAD}<svg></svg><div class="feybon">${Array.from({ length: n }, (_, i) => slide(i + 1)).join('')}</div>${TAIL}`;

/** A frame whose written document records each write with the task it ran in, and whose scripts run at once. */
function standIn({ scripts = true } = {}) {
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
			if (scripts && text.startsWith('<script')) for (const _ of text.match(/<script/g) ?? []) fire('load', { localName: 'script' });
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
	return { frame: frame as unknown as HTMLIFrameElement & { onload: () => Promise<void> }, written, writes };
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('captureDocumentSlices', () => {
	it('cuts at the body, each slide and each closing script, and loses nothing', () => {
		const slices = captureDocumentSlices(doc(3));
		expect(slices.join('')).toBe(doc(3));
		expect(slices[0]).toBe(HEAD); // the literal tags inside the stylesheet are not cuts
		expect(slices.filter((s) => s.startsWith('<section'))).toHaveLength(3);
		expect(slices.filter((s) => s.startsWith('<script')), 'the runtime, then the agents together').toHaveLength(2);
	});

	it('leaves a document without the builder\'s head in one piece', () => {
		expect(captureDocumentSlices('<p>no head</p>')).toEqual(['<p>no head</p>']);
	});
});

describe('writeIntoCaptureShell', () => {
	it('writes each slide and the runtime, then the agents, then closes, each in a task of its own', async () => {
		const { frame, written, writes } = standIn();
		const ready = vi.fn();
		writeIntoCaptureShell(frame, 'shell.html', doc(5), ready, vi.fn());
		await frame.onload();
		expect(writes.map((w) => w.text).join('')).toBe(doc(5));
		const tasks = writes.map((w) => w.task);
		expect(new Set(tasks).size, 'no two slices share a task').toBe(writes.length);
		expect(written.closed, 'the close, which runs the deck\'s boot, shares none either').toBeGreaterThan(Math.max(...tasks));
		expect(ready).toHaveBeenCalledTimes(1);
	});

	it('is never ready, and says so, while a slice is held', async () => {
		const { frame, written, writes } = standIn();
		const release: (() => void)[] = [];
		vi.stubGlobal('MessageChannel', class {
			port1: { onmessage: null | (() => void); close(): void } = { onmessage: null, close() {} };
			port2 = { postMessage: () => { release.push(() => this.port1.onmessage?.()); } };
		});
		const ready = vi.fn();
		writeIntoCaptureShell(frame, 'shell.html', doc(4), ready, vi.fn());
		const written_ = frame.onload();
		const next = async () => {
			await vi.waitFor(() => expect(release).toHaveLength(1));
			release.pop()?.();
		};
		while (writes.length < 4) await next();
		await vi.waitFor(() => expect(release).toHaveLength(1));
		// Half the slides are in. Even a document that claims to be complete is not one.
		written.readyState = 'complete';
		expect(writes.map((w) => w.text).join('')).toContain(slide(2));
		expect(captureShellWriting(frame)).toBe(true);
		expect(ready).not.toHaveBeenCalled();
		while (written.closed === null) {
			if (release.length) release.pop()?.();
			await Promise.resolve();
		}
		await written_;
		expect(captureShellWriting(frame)).toBe(false);
		expect(ready).toHaveBeenCalledTimes(1);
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

	it('keeps the frame out of layout until the agents that measure it', async () => {
		const { frame, writes } = standIn();
		writeIntoCaptureShell(frame, 'shell.html', doc(3), vi.fn(), vi.fn());
		await frame.onload();
		expect(writes.filter((w) => w.text.startsWith('<section')).every((w) => w.display === 'none')).toBe(true);
		expect(writes.filter((w) => /data-agent="(geom|fit)"/.test(w.text) && w.text.startsWith('<script')).every((w) => w.display === '')).toBe(true);
		expect(frame.style.display).toBe('');
	});

	it('waits once for a script that never arrives, then writes the rest', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const { frame, written, writes } = standIn({ scripts: false });
		const ready = vi.fn();
		writeIntoCaptureShell(frame, 'shell.html', doc(1), ready, vi.fn());
		const run = frame.onload();
		await vi.waitFor(() => expect(writes.at(-1)?.text).toContain('runtime.js'));
		vi.advanceTimersByTime(2000); // one wait in all: the clock never moves again
		await run;
		expect(written.closed).not.toBeNull();
		expect(writes.map((w) => w.text).join('')).toBe(doc(1));
		expect(ready).toHaveBeenCalledTimes(1);
	});
});
