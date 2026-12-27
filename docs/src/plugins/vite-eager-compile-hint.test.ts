// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import eagerCompileHint, { EAGER_COMPILE_HINT } from './vite-eager-compile-hint.mjs';

/** Real Vite builds of a small app: the hint is worth nothing if the minifier drops it or the file's hash ignores it. */
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eager-compile-'));
const FILES = {
	'app.js': "import { shared } from './shared.js'; import { small } from './barrel.js'; import('./panel.js').then((m) => console.log(m.panel(), shared(), small()));",
	'other.js': "import { shared } from './shared.js'; import { deep } from './deep.js'; console.log('other', shared(), deep());",
	'shared.js': 'export const shared = () => Date.now();',
	// Startup reaches `large` through the barrel but uses only `small`, so `large` is built into the panel's file.
	'barrel.js': "export { small } from './small.js'; export { large } from './large.js';",
	'small.js': 'export const small = () => performance.now();',
	'large.js': 'export const large = () => Math.random();',
	// `deep` is a file of its own, so Vite writes the panel's preload table at the top of `app`.
	'panel.js': "import { deep } from './deep.js'; import { large } from './barrel.js'; export const panel = () => deep() + large();",
	'deep.js': 'export const deep = () => performance.timeOrigin;',
};

/** Build with `entries` hinted, and return each output file's name and text by its source name. */
async function run(entries: string[] | null) {
	const outDir = path.join(root, `out-${entries?.join('-').replace(/\W/g, '') ?? 'plain'}`);
	await build({
		root,
		configFile: false,
		logLevel: 'silent',
		build: { outDir, rolldownOptions: { input: { app: path.join(root, 'app.js'), other: path.join(root, 'other.js') } } },
		plugins: entries ? [eagerCompileHint(entries)] : [],
	});
	const dir = path.join(outDir, 'assets');
	return Object.fromEntries(fs.readdirSync(dir).map((file) => [file.split('-')[0], { file, text: fs.readFileSync(path.join(dir, file), 'utf8') }]));
}

let plain: Awaited<ReturnType<typeof run>>;
let hinted: Awaited<ReturnType<typeof run>>;
beforeAll(async () => {
	for (const [name, text] of Object.entries(FILES)) fs.writeFileSync(path.join(root, name), text);
	plain = await run(null);
	hinted = await run(['/app.js']);
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('vite-eager-compile-hint', () => {
	it('puts the hint first in every chunk the entry loads statically, after minifying', () => {
		for (const name of ['app', 'shared']) expect(hinted[name].text.split('\n')[0], name).toBe(EAGER_COMPILE_HINT);
		expect(hinted.app.text, 'the case where Vite adds its own first line').toContain('__vite__mapDeps=');
	});

	it('leaves code behind import(), and other entries, without it', () => {
		for (const name of ['panel', 'deep', 'other']) expect(hinted[name].text, name).not.toContain(EAGER_COMPILE_HINT);
		expect(hinted.deep).toEqual(plain.deep);
	});

	it('gives a hinted file a new name: a URL served as immutable must never change its bytes', () => {
		expect(hinted.shared.file).not.toBe(plain.shared.file);
	});

	it('fails the build when an entry is gone, rather than hinting nothing', async () => {
		await expect(run(['/renamed.js'])).rejects.toThrow(/no file in the client build starts from \/renamed\.js/);
	});
});
