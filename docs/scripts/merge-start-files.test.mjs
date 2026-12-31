// @vitest-environment node
// The whole step on a small site in a temp folder: files as the bundler writes them, pages that name them, and the start run
// for real before and after.

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { mergeStartFiles } from './merge-start-files.mjs';

const made = [];
afterEach(() => {
	for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true });
});

// Two pages. The Studio starts with `x`, `y` and `z` and may load `Late`; both start with `one` and `two`; the Playground may load `half`,
// which the Studio starts with.
const SITE = {
	'Studio.aaaaaaaa.js': 'import{a as p}from"./x.aaaaaaaa.js";import{t as y}from"./y.aaaaaaaa.js";import"./z.aaaaaaaa.js";import{t as o}from"./one.aaaaaaaa.js";import{h}from"./half.aaaaaaaa.js";ran("Studio");const late=()=>import("./Late.aaaaaaaa.js");export{p,y,o,h,late};',
	'x.aaaaaaaa.js': 'import{t as o}from"./one.aaaaaaaa.js";ran("x");const t="x sees "+o;export{t as a};',
	'y.aaaaaaaa.js': 'import{a as t}from"./x.aaaaaaaa.js";ran("y");let n=t+", y";export{n as t};',
	'z.aaaaaaaa.js': 'ran("z");',
	'half.aaaaaaaa.js': 'ran("half");const h="half";export{h};',
	'Late.aaaaaaaa.js': 'import{t}from"./y.aaaaaaaa.js";ran("Late");const l="late sees "+t;export{l};',
	'one.aaaaaaaa.js': 'import{t as two}from"./two.aaaaaaaa.js";ran("one");const t="one "+two;export{t};',
	'two.aaaaaaaa.js': 'ran("two");const t="two";export{t};',
	'Play.aaaaaaaa.js': 'import{t as o}from"./one.aaaaaaaa.js";import{t as two}from"./two.aaaaaaaa.js";ran("Play");const half=()=>import("./half.aaaaaaaa.js");export{o,two,half};',
};
function site(files = SITE) {
	const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-merge-'));
	made.push(dist);
	const put = (name, text) => {
		fs.mkdirSync(path.dirname(path.join(dist, name)), { recursive: true });
		fs.writeFileSync(path.join(dist, name), text);
	};
	put('package.json', '{"type":"module"}');
	const graph = {};
	for (const [name, code] of Object.entries(files)) {
		put(`_astro/${name}`, code);
		const named = (from) => [...code.matchAll(from)].map((m) => `_astro/${m[1]}`);
		graph[`_astro/${name}`] = { facadeModuleId: `/src/${name}`, moduleIds: [`/src/${name}`], imports: named(/(?:from|import)"\.\/([^"]+)"/g), dynamicImports: named(/import\("\.\/([^"]+)"/g), css: [] };
	}
	put('chunk-graph.json', JSON.stringify(graph));
	put('studio/index.html', '<astro-island component-url="/_astro/Studio.aaaaaaaa.js"></astro-island>');
	put('playground/index.html', '<script type="module" src="/_astro/Play.aaaaaaaa.js"></script>');
	return dist;
}
const entry = (dist, page) => /_astro\/[\w.-]+\.js/.exec(fs.readFileSync(path.join(dist, page, 'index.html'), 'utf8'))[0];
/** Start a page's script as a browser would, and say what ran and what it got. */
async function start(dist, page) {
	const order = [];
	globalThis.ran = (name) => order.push(name);
	const got = await import(pathToFileURL(path.join(dist, entry(dist, page))).href);
	const later = got.late ?? got.half;
	const values = Object.fromEntries(Object.entries(got).filter(([, v]) => typeof v === 'string'));
	return { order, values, later: { ...(await later()) } };
}
const joined = (groups) => groups.map((g) => g.map((f) => f.split('.')[0]).join()).sort();
const names = (dist) => fs.readdirSync(path.join(dist, '_astro')).map((name) => name.replace(/\.[\w-]{8}\.js$/, '')).sort();

describe('mergeStartFiles', () => {
	it('joins what every page starts with together, and leaves a file that some page loads later', async () => {
		const dist = site();
		const { groups } = await mergeStartFiles(dist);
		expect(joined(groups)).toEqual(['two,one', 'x,y,z']);
		expect(names(dist)).toEqual(['Late', 'Play', 'Studio', 'half', 'start', 'start']);
	});

	it('runs the same code in the same order, and hands on the same values, now and later', async () => {
		const [plain, merged] = [site(), site()];
		await mergeStartFiles(merged);
		for (const page of ['studio', 'playground']) expect(await start(merged, page), page).toEqual(await start(plain, page));
	});

	it('keeps the graph true: every file in it is there, and imports only files that are', async () => {
		const dist = site();
		await mergeStartFiles(dist);
		const graph = JSON.parse(fs.readFileSync(path.join(dist, 'chunk-graph.json'), 'utf8'));
		expect(Object.keys(graph).map((name) => path.basename(name)).sort()).toEqual(fs.readdirSync(path.join(dist, '_astro')).sort());
		for (const one of Object.values(graph)) for (const file of [...one.imports, ...one.dynamicImports]) expect(graph).toHaveProperty([file]);
	});

	it('gives every file whose text changed a new name, and no other', async () => {
		// As a publish does: `y` changed, so it and the two files that name it come under new names.
		const edited = {};
		for (const [name, code] of Object.entries(SITE)) {
			const now = (text) => text.replace(/\b(y|Studio|Late)\.a{8}/g, '$1.bbbbbbbb');
			edited[now(name)] = name.startsWith('y.') ? now(code).replace(', y', ', new y') : now(code);
		}
		const [before, after] = [site(), site(edited)];
		fs.writeFileSync(path.join(after, 'studio/index.html'), '<astro-island component-url="/_astro/Studio.bbbbbbbb.js"></astro-island>');
		await mergeStartFiles(before);
		await mergeStartFiles(after);
		const text = (dist) => new Map(fs.readdirSync(path.join(dist, '_astro')).map((name) => [name, fs.readFileSync(path.join(dist, '_astro', name), 'utf8')]));
		const [old, now] = [text(before), text(after)];
		for (const [name, code] of now) if (old.has(name)) expect(code, name).toBe(old.get(name));
		expect([...now.keys()].filter((name) => !old.has(name)).map((name) => name.split('.')[0]).sort()).toEqual(['Late', 'Studio', 'start']);
	});

	it('makes no script wait for a file it did not need: one that starts on its own keeps its own files', async () => {
		// The Studio page's crash recorder needs `x` alone, and has to run while the Studio is still loading.
		const dist = site({ ...SITE, 'Crash.aaaaaaaa.js': 'import{a}from"./x.aaaaaaaa.js";ran("Crash");export{a};' });
		fs.appendFileSync(path.join(dist, 'studio/index.html'), '<script type="module" src="/_astro/Crash.aaaaaaaa.js"></script>');
		const { groups } = await mergeStartFiles(dist);
		expect(joined(groups)).toEqual(['two,one', 'y,z']);
	});

	it('leaves files alone that one script loads later, though another on the page starts with them', async () => {
		// The menu loads `x` later, and `x` needs `one` and `two`.
		const dist = site({ ...SITE, 'Menu.aaaaaaaa.js': 'ran("Menu");const open=()=>import("./x.aaaaaaaa.js");export{open};' });
		fs.appendFileSync(path.join(dist, 'studio/index.html'), '<script type="module" src="/_astro/Menu.aaaaaaaa.js"></script>');
		const { groups } = await mergeStartFiles(dist);
		expect(joined(groups)).toEqual(['y,z']);
	});

	it('joins around a file that stays on its own and lies between two members', async () => {
		// x and w need `mid`, which needs y and z; `mid` may be loaded later, so it is not joined.
		const between = {
			...SITE,
			'x.aaaaaaaa.js': 'import{m}from"./mid.aaaaaaaa.js";ran("x");const t="x "+m;export{t as a};',
			'w.aaaaaaaa.js': 'import{m}from"./mid.aaaaaaaa.js";ran("w");const w="w "+m;export{w};',
			'mid.aaaaaaaa.js': 'import{t}from"./y.aaaaaaaa.js";import"./z.aaaaaaaa.js";ran("mid");const m="mid "+t;export{m};',
			'y.aaaaaaaa.js': 'ran("y");const n="y";export{n as t};',
			'Studio.aaaaaaaa.js': SITE['Studio.aaaaaaaa.js'].replace('ran(', 'import{w}from"./w.aaaaaaaa.js";const again=()=>import("./mid.aaaaaaaa.js");ran(').replace('p,y,', 'p,y,w,'),
		};
		const [plain, merged] = [site(between), site(between)];
		expect(joined((await mergeStartFiles(merged)).groups)).toEqual(['two,one', 'w,x', 'y,z']);
		expect((await start(merged, 'studio')).values).toEqual((await start(plain, 'studio')).values);
	});

	it('stops the build when a file that names a joined one has no hash to change', async () => {
		const files = Object.fromEntries(Object.entries(SITE).map(([name, code]) => [name.replace('Late.aaaaaaaa', 'Late-aaaaaaaa'), code.replaceAll('Late.aaaaaaaa', 'Late-aaaaaaaa')]));
		await expect(mergeStartFiles(site(files))).rejects.toThrow('has no hash in its name');
	});

	it('leaves a heavy file on its own', async () => {
		const heavy = { ...SITE, 'z.aaaaaaaa.js': `ran("z");const s="${randomBytes(40_000).toString('base64')}";globalThis.s=s;` };
		const { groups } = await mergeStartFiles(site(heavy));
		expect(joined(groups)).toEqual(['two,one', 'x,y']);
	});

	it('stops the build at an export it cannot read, instead of losing it', async () => {
		await expect(mergeStartFiles(site({ ...SITE, 'z.aaaaaaaa.js': 'ran("z");export const s=1;' }))).rejects.toThrow('exports in a way this script does not know');
	});
});
