// The CLI's vector PDF step (lib/export/cli-pdf.js `printVectorPdf`): the shared writer, `--chrome-pdf` and the
// fallback to Chrome's printer. lattice.js owns the browser and hands `closeBrowser` in; this step must close it once it
// has the bytes, before the notes, author and embed passes, AND on every way it can fail, so no Chrome outlives an error
// (#4279). Each test drives a fake page: the real path needs Chrome, which the integration tier covers
// (test/integration/export/export-formats.test.js, writer vs `--chrome-pdf` and the after-hide fallback).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createCliPdf } = require('../../../lib/export/cli-pdf.js');

/** A pkgRoot whose writer bundle is present (`withBundle`) or missing. */
function root(withBundle) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-pdf-'));
	if (withBundle) {
		fs.mkdirSync(path.join(dir, 'dist'));
		fs.writeFileSync(path.join(dir, 'dist', 'lattice-pdf-compose-min.js'), '/* stub writer */');
	}
	return dir;
}

function printer(pkgRoot, extra = {}) {
	return createCliPdf({
		pkgRoot, quiet: true, slideW: 1280, slideH: 720, photoQuality: 90, photoFast: false, imageSetting: {}, fontPolicy: {},
		watchdogMs: 20, composeMaxMs: 60, slideCameraFor: async () => null, pdfAssets: { asset: async () => '', fontFaceRules: async () => '' },
		env: {}, ...extra,
	});
}

/**
 * A fake puppeteer page. `compose` answers the writer's one big evaluate: 'hang' never settles (the watchdog fires).
 * `pdf` answers Chrome's printer: a Buffer, or an Error to throw. `log` records the order of events.
 */
function fakePage({ compose = 'hang', pdf = Buffer.from('chrome'), log }) {
	const writerOut = { b64: Buffer.from('writer').toString('base64'), report: { words: 0, shapes: 0, images: 0, refusedText: {}, refusedShapes: {}, refusedImages: {} } };
	const browser = new EventEmitter();
	let evaluates = 0;
	return {
		browser: () => browser,
		addScriptTag: async () => {},
		$$: async () => [{}],
		exposeFunction: async () => {},
		evaluate: async () => {
			evaluates += 1;
			if (evaluates === 1 && compose === 'hang') return new Promise(() => {});
			if (evaluates === 1 && compose === 'ok') return writerOut;
			return undefined;
		},
		pdf: async () => {
			log.push('print');
			if (pdf instanceof Error) throw pdf;
			return pdf;
		},
	};
}

const g = (op) => op();

/** Run `fn` with console.error and console.log silenced; returns what was said on stderr. */
async function hushed(fn) {
	const said = [];
	const { error, log } = console;
	console.error = (m) => said.push(String(m));
	console.log = () => {};
	try {
		await fn();
	} finally {
		console.error = error;
		console.log = log;
	}
	return said;
}

function closer(log) {
	let calls = 0;
	const closeBrowser = async () => {
		calls += 1;
		log.push('close');
	};
	return { closeBrowser, calls: () => calls };
}

test('the writer runs: its bytes come back, Chrome never prints, and the browser is closed once', async () => {
	const log = [];
	const c = closer(log);
	const bytes = await printer(root(true)).printVectorPdf({ g, page: fakePage({ log, compose: 'ok' }), chromePdf: false, closeBrowser: c.closeBrowser });
	log.push('returned');
	assert.equal(String(bytes), 'writer');
	assert.deepEqual(log, ['close', 'returned']);
});

test('--chrome-pdf: Chrome prints, and the browser is closed before the bytes come back', async () => {
	const log = [];
	const c = closer(log);
	const bytes = await printer(root(false)).printVectorPdf({ g, page: fakePage({ log }), chromePdf: true, closeBrowser: c.closeBrowser });
	log.push('returned');
	assert.equal(String(bytes), 'chrome');
	assert.deepEqual(log, ['print', 'close', 'returned']);
});

test('--chrome-pdf: when Chrome\'s printer throws, the browser is still closed, once, before the error leaves', async () => {
	const log = [];
	const c = closer(log);
	const boom = new Error('print failed');
	await assert.rejects(
		printer(root(false)).printVectorPdf({ g, page: fakePage({ log, pdf: boom }), chromePdf: true, closeBrowser: c.closeBrowser }),
		(e) => e === boom,
	);
	assert.equal(c.calls(), 1);
	assert.deepEqual(log, ['print', 'close']);
});

test('the writer falls back (bundle missing) and Chrome\'s printer then throws: the browser is closed, once', async () => {
	const log = [];
	const c = closer(log);
	await assert.rejects(
		printer(root(false)).printVectorPdf({ g, page: fakePage({ log, pdf: new Error('print failed') }), chromePdf: false, closeBrowser: c.closeBrowser }),
		/print failed/,
	);
	assert.equal(c.calls(), 1);
});

test('the writer\'s watchdog fires: the fallback is said, Chrome prints, and the browser is closed once', async () => {
	const log = [];
	const c = closer(log);
	let bytes;
	const said = await hushed(async () => {
		bytes = await printer(root(true)).printVectorPdf({ g, page: fakePage({ log }), chromePdf: false, closeBrowser: c.closeBrowser });
	});
	assert.equal(String(bytes), 'chrome');
	assert.match(said.join('\n'), /PDF writer failed \(render watchdog: "compose pdf"[^\n]*printing with Chrome instead/);
	assert.equal(c.calls(), 1);
	assert.deepEqual(log, ['print', 'close']);
});

test('the writer\'s watchdog fires and the fallback print throws too: the browser is still closed, once', async () => {
	const log = [];
	const c = closer(log);
	await hushed(async () => {
		await assert.rejects(
			printer(root(true)).printVectorPdf({ g, page: fakePage({ log, pdf: new Error('print failed') }), chromePdf: false, closeBrowser: c.closeBrowser }),
			/print failed/,
		);
	});
	assert.equal(c.calls(), 1);
});
