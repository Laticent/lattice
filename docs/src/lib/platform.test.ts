import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isDesktop, openPdf, preparePrintSheet, printsFluid, saveFile } from './platform';

// The platform seam's two hosts. The web half pins the property the whole design rests
// on: the download link is clicked SYNCHRONOUSLY, inside the caller's user gesture. The
// desktop half pins the IPC contract `desktop/src-tauri/src/lib.rs` will implement (the Tauri app arrives in slice S2 of #4024): raw
// bytes as the body, the file name URI-encoded in a header, a boolean back.

type W = Window & { __TAURI_INTERNALS__?: unknown };

describe('saveFile — outside the desktop app', () => {
	// The browser save is download.js's (download.test.ts pins its click inside the gesture);
	// the seam has nothing to do there and must not click a second link.
	it('does nothing and says so', async () => {
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
		await expect(saveFile('deck.pdf', new Blob(['%PDF']))).resolves.toBe('failed');
		expect(click).not.toHaveBeenCalled();
		click.mockRestore();
	});

	it('is not the desktop', () => {
		expect(isDesktop()).toBe(false);
	});

	it('a Linux browser is not the Linux app: it keeps the zoom print and tells no host about the sheet', async () => {
		expect(printsFluid('Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/133.0')).toBe(false);
		await expect(preparePrintSheet({ widthMm: 355.6, heightMm: 215.9, label: 'US Legal, landscape' })).resolves.toBeUndefined();
		await expect(openPdf('deck.pdf', new Blob(['%PDF']))).resolves.toBe('failed');
	});

	it('a plain browser download leaves the "ready" toast to its caller', async () => {
		const { saveReportsItself } = await import('@/components/studio/download');
		expect(saveReportsItself()).toBe(false);
	});
});

describe('saveFile — desktop host', () => {
	const invoke = vi.fn();
	beforeEach(() => {
		// jsdom's Blob has no `arrayBuffer()` (every real webview does), so read it the way
		// jsdom can. Test-only: the seam itself calls the standard method.
		if (!Blob.prototype.arrayBuffer) {
			Blob.prototype.arrayBuffer = function (this: Blob) {
				return new Promise<ArrayBuffer>((resolve, reject) => {
					const r = new FileReader();
					r.onload = () => resolve(r.result as ArrayBuffer);
					r.onerror = () => reject(r.error);
					r.readAsArrayBuffer(this);
				});
			};
		}
		invoke.mockReset();
		(window as W).__TAURI_INTERNALS__ = { invoke };
	});
	afterEach(() => {
		delete (window as W).__TAURI_INTERNALS__;
	});

	it('sends the bytes raw with the name in a header', async () => {
		invoke.mockResolvedValue(true);
		const result = await saveFile('Q3 review — final.md', new Blob(['# Hi']));
		expect(isDesktop()).toBe(true);
		expect(result).toBe('saved');
		const [cmd, body, options] = invoke.mock.calls[0];
		expect(cmd).toBe('save_file');
		expect(body).toBeInstanceOf(Uint8Array);
		expect(new TextDecoder().decode(body)).toBe('# Hi');
		expect(decodeURIComponent(options.headers['x-lattice-filename'])).toBe('Q3 review — final.md');
	});

	it('openPdf sends the bytes raw with the name in a header, and reports an IPC error as failed', async () => {
		invoke.mockResolvedValueOnce(null);
		expect(await openPdf('Q3 review.pdf', new Blob(['%PDF']))).toBe('opened');
		const [cmd, body, options] = invoke.mock.calls[0];
		expect(cmd).toBe('open_pdf');
		expect(new TextDecoder().decode(body)).toBe('%PDF');
		expect(decodeURIComponent(options.headers['x-lattice-filename'])).toBe('Q3 review.pdf');
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		invoke.mockRejectedValueOnce(new Error('no viewer'));
		expect(await openPdf('a.pdf', new Blob(['x']))).toBe('failed');
		err.mockRestore();
	});

	it('lays print out to the page width in the Linux app only: WebKitGTK ignores @page; Windows and macOS keep the zoom print', () => {
		expect(printsFluid('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)')).toBe(true);
		expect(printsFluid('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe(false);
		expect(printsFluid('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)')).toBe(false);
	});

	it('preparePrintSheet hands the Linux app the drawer paper, and a failure never blocks the print', async () => {
		const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15');
		invoke.mockResolvedValueOnce(null);
		await preparePrintSheet({ widthMm: 355.6, heightMm: 215.9, label: 'US Legal, landscape' });
		expect(invoke).toHaveBeenCalledWith('print_sheet', { sheet: { widthMm: 355.6, heightMm: 215.9, label: 'US Legal, landscape' } });
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		invoke.mockRejectedValueOnce(new Error('bad sheet'));
		await expect(preparePrintSheet({ widthMm: 1, heightMm: 1, label: 'x' })).resolves.toBeUndefined();
		err.mockRestore();
		ua.mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Edg/131.0.0.0');
		invoke.mockClear();
		await preparePrintSheet({ widthMm: 355.6, heightMm: 215.9, label: 'US Legal, landscape' });
		expect(invoke).not.toHaveBeenCalled();
		ua.mockRestore();
	});

	it('reports a dismissed dialog as cancelled and an IPC error as failed', async () => {
		invoke.mockResolvedValueOnce(false);
		expect(await saveFile('a.md', new Blob(['x']))).toBe('cancelled');
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		invoke.mockRejectedValueOnce(new Error('disk full'));
		expect(await saveFile('a.md', new Blob(['x']))).toBe('failed');
		err.mockRestore();
	});
	it('opens one dialog at a time: a second save waits for the first to answer', async () => {
		let answerFirst: (v: boolean) => void = () => {};
		let firstAnswered = false;
		let secondSawFirstAnswered: boolean | null = null;
		invoke
			.mockImplementationOnce(() => new Promise((r) => { answerFirst = (v) => { firstAnswered = true; r(v); }; }))
			.mockImplementationOnce(async () => { secondSawFirstAnswered = firstAnswered; return true; });
		const first = saveFile('a.md', new Blob(['a']));
		const second = saveFile('b.md', new Blob(['b']));
		await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
		answerFirst(false);
		expect(await first).toBe('cancelled');
		expect(await second).toBe('saved');
		expect(invoke).toHaveBeenCalledTimes(2);
		// The second dialog opened only once the first had answered.
		expect(secondSawFirstAnswered).toBe(true);
	});
});

// The seam only works if nothing goes around it: the desktop app's webview ignores an
// <a download> click, so a save that bypasses saveFile fails there with no error at all.
// A grep for `a.download` alone missed one (a library's own saver, pptxgenjs `writeFile`),
// so this census also catches `writeFile(` called on a library object.
describe('every Studio save goes through the seam', () => {
	it('no source file outside the seam saves by itself', async () => {
		const { readFileSync, readdirSync, statSync } = await import('node:fs');
		const { join, relative } = await import('node:path');
		const root = join(__dirname, '..');
		const bypass = /\.download\s*=|setAttribute\(\s*['"]download['"]|\.writeFile\s*\(/;
		const offenders: string[] = [];
		const walk = (dir: string) => {
			for (const name of readdirSync(dir)) {
				const path = join(dir, name);
				if (statSync(path).isDirectory()) { walk(path); continue; }
				if (!/\.(js|mjs|ts|tsx|astro)$/.test(name) || /\.test\./.test(name)) continue;
				const rel = relative(root, path);
				// The seam's two halves: download.js clicks the browser's link and sends a desktop
				// save to lib/platform.js, which shows the native dialog.
				if (rel === 'lib/platform.js' || rel === 'components/studio/download.js') continue;
				readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
					if (bypass.test(line) && !/^\s*(\/\/|\*)/.test(line)) offenders.push(`${rel}:${i + 1}`);
				});
			}
		};
		walk(root);
		expect(offenders).toEqual([]);
	});
});

// The Studio calls download.js, not saveFile: in the desktop app download.js hands the save
// here, and its `onSaved` must mean "the file exists". The backup records itself in `onSaved`,
// so a dismissed dialog that still called it would switch off the backup nudge.
describe('download.js in the desktop app', () => {
	const invoke = vi.fn();
	beforeEach(() => {
		if (!Blob.prototype.arrayBuffer) {
			Blob.prototype.arrayBuffer = function (this: Blob) {
				return new Promise<ArrayBuffer>((resolve, reject) => {
					const r = new FileReader();
					r.onload = () => resolve(r.result as ArrayBuffer);
					r.onerror = () => reject(r.error);
					r.readAsArrayBuffer(this);
				});
			};
		}
		invoke.mockReset();
		(window as W).__TAURI_INTERNALS__ = { invoke };
	});
	afterEach(() => {
		delete (window as W).__TAURI_INTERNALS__;
	});

	it('saves through the native dialog, clicks no link, and calls onSaved only for a written file', async () => {
		const { downloadBlob, saveReportsItself } = await import('@/components/studio/download');
		// The dialog reports the outcome, so the Share sheet must not toast "ready" first.
		expect(saveReportsItself()).toBe(true);
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
		const onDismissedSaved = vi.fn();
		const onSaved = vi.fn();

		invoke.mockResolvedValueOnce(null); // the author dismissed the dialog
		downloadBlob('backup.zip', new Blob(['zip']), { onSaved: onDismissedSaved });
		invoke.mockResolvedValueOnce(true); // saved
		downloadBlob('backup.zip', new Blob(['zip']), { onSaved });
		// Saves run one after another, so once the second has reported, the first's answer
		// has been handled: its onSaved must never have run.
		await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
		expect(onDismissedSaved).not.toHaveBeenCalled();
		expect(invoke).toHaveBeenCalledTimes(2);
		expect(invoke.mock.calls[0][0]).toBe('save_file');
		expect(click).not.toHaveBeenCalled();
		click.mockRestore();
	});

	it('downloadText saves through the dialog too', async () => {
		const { downloadText } = await import('@/components/studio/download');
		invoke.mockResolvedValueOnce(true);
		downloadText('deck.md', '# Hi');
		await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
		expect(new TextDecoder().decode(invoke.mock.calls[0][1])).toBe('# Hi');
	});

	it('a failed save raises the Try again toast, and Try again saves again with the same onSaved', async () => {
		const { downloadBlob } = await import('@/components/studio/download');
		const raised: { message: string; opts: { label: string; onClick: () => void } }[] = [];
		const listen = (e: Event) => raised.push((e as CustomEvent).detail);
		window.addEventListener('lattice:notify-action', listen);
		const onSaved = vi.fn();
		invoke.mockRejectedValueOnce(new Error('disk full'));
		downloadBlob('backup.zip', new Blob(['zip']), { onSaved });
		await vi.waitFor(() => expect(raised).toHaveLength(1));
		expect(raised[0].message).toBe('Could not save backup.zip.');
		expect(raised[0].opts.label).toBe('Try again');
		expect(onSaved).not.toHaveBeenCalled();
		invoke.mockResolvedValueOnce(true);
		raised[0].opts.onClick();
		await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
		expect(invoke).toHaveBeenCalledTimes(2);
		window.removeEventListener('lattice:notify-action', listen);
	});

	it('desktop wins over iOS: an iPad-like webview still saves through the dialog, not the share sheet', async () => {
		const { downloadBlob, saveReportsItself } = await import('@/components/studio/download');
		const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)');
		try {
			invoke.mockResolvedValueOnce(true);
			const onSaved = vi.fn();
			downloadBlob('deck.pdf', new Blob(['%PDF']), { onSaved });
			await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
			expect(invoke.mock.calls[0][0]).toBe('save_file');
			expect(saveReportsItself()).toBe(true);
		} finally {
			ua.mockRestore();
		}
	});

	it('a downloadUrl whose URL cannot be read says so once, with no Try again to loop on', async () => {
		const { downloadUrl } = await import('@/components/studio/download');
		const raised: { message: string; opts: { label?: string } }[] = [];
		const listen = (e: Event) => { raised.push((e as CustomEvent).detail); e.preventDefault(); };
		window.addEventListener('lattice:notify-action', listen);
		const realFetch = globalThis.fetch;
		globalThis.fetch = vi.fn(async () => { throw new TypeError('revoked'); }) as unknown as typeof fetch;
		try {
			downloadUrl('blob:lattice/gone', 'Q3.pdf');
			await vi.waitFor(() => expect(raised).toHaveLength(1));
			expect(raised[0].message).toBe('Could not save Q3.pdf.');
			expect(raised[0].opts.label).toBeUndefined();
			expect(invoke).not.toHaveBeenCalled();
		} finally {
			globalThis.fetch = realFetch;
			window.removeEventListener('lattice:notify-action', listen);
		}
	});

	it('a failed save with no toast listener is logged, not lost', async () => {
		const { downloadBlob } = await import('@/components/studio/download');
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			invoke.mockRejectedValueOnce(new Error('disk full'));
			downloadBlob('deck.pdf', new Blob(['x']));
			await vi.waitFor(() => expect(err).toHaveBeenCalledWith('[download] Could not save deck.pdf. (no toast listener to say so)'));
		} finally {
			err.mockRestore();
		}
	});

	it('downloadUrl reads the bytes back from the URL and saves them through the dialog', async () => {
		const { downloadUrl } = await import('@/components/studio/download');
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
		const realFetch = globalThis.fetch;
		globalThis.fetch = vi.fn(async () => ({ blob: async () => new Blob(['%PDF-1.7']) })) as unknown as typeof fetch;
		try {
			invoke.mockResolvedValueOnce(true);
			downloadUrl('blob:lattice/abc', 'Q3.pdf');
			await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
			expect(decodeURIComponent(invoke.mock.calls[0][2].headers['x-lattice-filename'])).toBe('Q3.pdf');
			expect(new TextDecoder().decode(invoke.mock.calls[0][1])).toBe('%PDF-1.7');
			expect(click).not.toHaveBeenCalled();
		} finally {
			globalThis.fetch = realFetch;
			click.mockRestore();
		}
	});
});
