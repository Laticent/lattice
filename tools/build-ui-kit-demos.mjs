/**
 * The ui kit site's live demos: each UI component page runs the real UI component from docs/src/components/ui/, with the
 * demo's own source beside it as the copy-paste code. Called by tools/build-ui-kit.mjs; the page markup is there.
 *
 *   docs/src/components/ui-kit-demos/<name>.demo.tsx   one demo per UI component (`export default function …`). Its source
 *                                                     is what the page shows: the code that runs is the code you copy.
 *   docs/src/components/ui-kit-demos/<name>.<id>.demo.tsx   one more example of it: a size, a state, another use
 *   docs/src/components/ui-kit-demos/examples.json     those examples, by UI component, in page order: { id, title, note }
 *   docs/src/components/ui-kit-demos/<name>.play.tsx   a playground for it: choices beside the part, and code that follows
 *   docs/src/components/ui-kit-demos/<name>.made.tsx   what its "What it is made of" picture shows, if not the demo
 *   docs/src/components/ui-kit-demos/<name>.pairs.tsx  live right and wrong versions, side by side
 *   docs/src/components/ui-kit-demos/<name>.which.tsx  each version live, with when to pick it
 *   docs/src/components/ui-kit-demos/<page>.entry.tsx  a page that belongs to no one UI component: home (the wall), app, shell
 *   docs/src/components/ui-kit-demos/mount.tsx         mounts every live part on its page, each in its own stage
 *   docs/src/components/ui-kit-demos/site.js, site.css, parts.css   the site's own script and styles, on every page
 *
 * Output, in the site folder:
 *   demos/<name>.js     the page's entry, an ES module; it imports the shared chunks it needs, nothing else
 *   demos/chunk-*.js    React, Radix and the kit files two or more demos share, cached across pages
 *   demos/<name>.css    Tailwind's theme and utilities for exactly the classes that page's bundle uses, then the
 *                       kit's published tokens.css (the same file an app imports), so the demo proves that file
 *
 * The bundle needs React, Radix and Tailwind, which the docs site installs (docs/package.json), not the repository root.
 * Without docs/node_modules the demos are skipped with a warning, and tools/build-kit-repos.mjs refuses to assemble a
 * kits repository whose site has none, so a publish never ships a site without them.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DOCS = path.join(ROOT, 'docs');
export const DEMO_SRC = path.join(DOCS, 'src/components/ui-kit-demos');
const MOUNT = path.join(DEMO_SRC, 'mount.tsx');

/** The UI components with a demo, by name, sorted. `<name>.<id>.demo.tsx` is an example of `<name>`, not a name. */
export function demoNames(dir = DEMO_SRC) {
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((f) => /^[^.]+\.demo\.tsx$/.test(f))
		.map((f) => f.slice(0, -'.demo.tsx'.length))
		.sort();
}

/** A UI component's further examples, in page order: `{ id, title, note }` each, from examples.json. */
export function examplesOf(name, dir = DEMO_SRC) {
	return JSON.parse(fs.readFileSync(path.join(dir, 'examples.json'), 'utf8'))[name] ?? [];
}

/** The file keys a page runs: the demo itself, then `<name>.<id>` for each example. */
export function demoKeys(name, dir = DEMO_SRC) {
	return [name, ...examplesOf(name, dir).map((e) => `${name}.${e.id}`)];
}

/** The code a page shows with a demo (`key` from demoKeys): the file, verbatim. A repo file, so already LF. */
export function demoCode(key, dir = DEMO_SRC) {
	return fs.readFileSync(path.join(dir, `${key}.demo.tsx`), 'utf8').trimEnd();
}

/** Whether the docs site's packages are installed, so the demos can be bundled. */
export function demosBuildable() {
	// Every package the demo build loads (docs/package.json declares each), so a partial install skips, not crashes.
	return ['react-dom', 'esbuild', '@tailwindcss/node', '@tailwindcss/oxide', 'shiki', 'radix-ui'].every((p) => fs.existsSync(path.join(DOCS, 'node_modules', p, 'package.json')));
}

/** The pages with a bundle of their own that are no one UI component's: the home page, the app, and every other page. */
export const PAGE_ENTRIES = ['home', 'app', 'shell'];

/** The optional live pieces of a UI component's page, by file: `play`, `made`, `pairs`, `which`. */
export function extrasOf(name, dir = DEMO_SRC) {
	return Object.fromEntries(['play', 'made', 'pairs', 'which'].map((k) => [k, fs.existsSync(path.join(dir, `${name}.${k}.tsx`))]));
}

/** The module a page's bundle starts from: its demo, every example and the optional pieces, each in its stage. */
function entrySource(name) {
	if (PAGE_ENTRIES.includes(name)) return `import ${JSON.stringify(path.join(DEMO_SRC, `${name}.entry.tsx`))};`;
	const file = (f) => JSON.stringify(path.join(DEMO_SRC, f));
	const keys = demoKeys(name);
	const has = extrasOf(name);
	const extras = ['play', 'made'].filter((k) => has[k]);
	const stages = keys.map((k, i) => `[${JSON.stringify(k)}, D${i}]`);
	const shown = ['pairs', 'which'].filter((k) => has[k]);
	stages.push(...shown.map((k) => `[${JSON.stringify(`${k}:${name}`)}, ${k}]`));
	return [
		...keys.map((k, i) => `import D${i} from ${file(`${k}.demo.tsx`)};`),
		...[...extras, ...shown].map((k) => `import ${k} from ${file(`${name}.${k}.tsx`)};`),
		`import { mount } from ${JSON.stringify(MOUNT)};`,
		`mount([${stages.join(', ')}], { ${extras.join(', ')} });`,
	].join('\n');
}

const gz = (buf) => zlib.gzipSync(buf, { level: 9 }).length;

/** `import { Dialog as DialogPrimitive, Slot } from "radix-ui"`, one statement (the kit writes no type imports here). */
const RADIX_IMPORT = /import\s*\{([^}]*)\}\s*from\s*["']radix-ui["'];?/g;

/**
 * Rewrites the kit's `radix-ui` imports to the one package each name comes from, at bundle time only: the kit's files
 * and the code a page shows are unchanged. WHY: `radix-ui` is a barrel of `export * as Dialog from
 * "@radix-ui/react-dialog"` lines, and with code splitting esbuild keeps every namespace the barrel builds, so all
 * of Radix landed in one 175 KB chunk that every page loaded, a badge's included (measured 2026-12-23). The map is
 * read from the barrel itself, so a Radix release that adds or renames a part needs no change here.
 */
export function radixDirect(docsRequire) {
	const barrel = fs.readFileSync(docsRequire.resolve('radix-ui').replace(/index\.js$/, 'index.mjs'), 'utf8');
	const pkg = new Map([...barrel.matchAll(/import \* as (\w+) from "(@radix-ui\/[^"]+)"/g)].map((m) => [m[1], m[2]]));
	if (!pkg.size) throw new Error('ui kit demos: could not read the radix-ui barrel');
	return {
		name: 'radix-direct',
		setup(build) {
			build.onLoad({ filter: /[\\/]docs[\\/]src[\\/].*\.tsx?$/ }, (a) => {
				const src = fs.readFileSync(a.path, 'utf8');
				if (!src.includes('radix-ui')) return undefined;
				const contents = src.replace(RADIX_IMPORT, (_, names) =>
					names
						.split(',')
						.map((n) => n.trim())
						.filter(Boolean)
						.map((n) => {
							const [name, local = name] = n.split(/\s+as\s+/);
							const from = pkg.get(name);
							if (!from) throw new Error(`ui kit demos: ${a.path} imports ${name} from radix-ui, which the barrel does not export`);
							return `import * as ${local} from ${JSON.stringify(from)};`;
						})
						.join('\n'),
				);
				return { contents, loader: a.path.endsWith('.tsx') ? 'tsx' : 'ts' };
			});
		},
	};
}

/**
 * Bundle every demo into `outDir` (the site's `demos/`). `tokensCss` is the kit's published stylesheet text;
 * `palettes` is the theme menu's list, `{ name, colors }` each.
 * Returns { names, sizes: { [name]: { js, jsGzip, css, cssGzip } } }, where js counts the entry plus every chunk it
 * loads, transitively: what a first visit to that page downloads.
 */
export async function buildDemos(outDir, tokensCss, palettes, names = [...demoNames(), ...PAGE_ENTRIES]) {
	const docsRequire = createRequire(path.join(DOCS, 'package.json'));
	const esbuild = docsRequire('esbuild');
	const { compile, optimize } = docsRequire('@tailwindcss/node');
	const { Scanner } = docsRequire('@tailwindcss/oxide');

	fs.rmSync(outDir, { recursive: true, force: true });
	fs.mkdirSync(outDir, { recursive: true });

	// One virtual entry per page: import its demo and every example, and mount each in the stage that carries its key.
	const entry = {
		name: 'demo-entries',
		setup(build) {
			build.onResolve({ filter: /^demo-entry:/ }, (a) => ({ path: a.path.slice('demo-entry:'.length), namespace: 'demo-entry' }));
			build.onResolve({ filter: /^kit:palettes$/ }, () => ({ path: 'palettes', namespace: 'kit-data' }));
			build.onLoad({ filter: /.*/, namespace: 'kit-data' }, () => ({ contents: JSON.stringify(palettes), loader: 'json' }));
			build.onLoad({ filter: /.*/, namespace: 'demo-entry' }, (a) => ({
				contents: entrySource(a.path),
				loader: 'tsx',
				resolveDir: DEMO_SRC,
			}));
		},
	};
	const result = await esbuild.build({
		entryPoints: Object.fromEntries(names.map((n) => [n, `demo-entry:${n}`])),
		outdir: outDir,
		bundle: true,
		splitting: true,
		format: 'esm',
		target: 'es2022',
		minify: true,
		legalComments: 'none',
		jsx: 'automatic',
		alias: { '@': path.join(DOCS, 'src') },
		nodePaths: [path.join(DOCS, 'node_modules')],
		define: { 'process.env.NODE_ENV': '"production"' },
		chunkNames: 'chunk-[hash]',
		metafile: true,
		absWorkingDir: ROOT,
		logLevel: 'silent',
		plugins: [entry, radixDirect(docsRequire)],
	});

	// What each entry loads: itself plus its static chunk imports, transitively.
	const outputs = result.metafile.outputs;
	const rel = (abs) => path.relative(outDir, path.resolve(ROOT, abs)).split(path.sep).join('/');
	const byRel = new Map(Object.entries(outputs).map(([k, v]) => [k, v]));
	const closure = (key, seen = new Set()) => {
		if (seen.has(key)) return seen;
		seen.add(key);
		for (const imp of byRel.get(key)?.imports ?? []) if (imp.kind === 'import-statement') closure(imp.path, seen);
		return seen;
	};

	const tailwindInput = `@layer theme, base, components, utilities;\n@import 'tailwindcss/theme.css' layer(theme);\n@import 'tailwindcss/utilities.css' layer(utilities);\n`;
	const sizes = {};
	for (const n of names) {
		const key = Object.keys(outputs).find((k) => outputs[k].entryPoint === `demo-entry:${n}`);
		if (!key) throw new Error(`ui kit demos: no bundle for ${n}`);
		const files = closure(key);
		// Every source file this page's bundle holds, for Tailwind to scan: the demo, the kit files it imports, and the
		// packages whose class names render (none today, but scanning them costs nothing).
		const sources = new Set();
		for (const f of files) for (const input of Object.keys(outputs[f].inputs)) if (!/^(demo-entry|kit-data):/.test(input)) sources.add(path.resolve(ROOT, input));
		const scanner = new Scanner({});
		const candidates = scanner.scanFiles(
			[...sources].filter((f) => /\.(tsx?|jsx?|mjs)$/.test(f) && !f.includes(`${path.sep}node_modules${path.sep}`)).map((f) => ({ content: fs.readFileSync(f, 'utf8'), extension: path.extname(f).slice(1) })),
		);
		// The kit's tokens.css after Tailwind, as SKILL.md tells an app to load it.
		const compiler = await compile(`${tailwindInput}${tokensCss}`, { base: DOCS, onDependency: () => {} });
		const css = optimize(compiler.build(candidates), { minify: true }).code;
		fs.writeFileSync(path.join(outDir, `${n}.css`), css);
		const js = [...files].map((f) => fs.readFileSync(path.resolve(ROOT, f)));
		sizes[n] = {
			js: js.reduce((a, b) => a + b.length, 0),
			jsGzip: js.reduce((a, b) => a + gz(b), 0),
			css: Buffer.byteLength(css),
			cssGzip: gz(Buffer.from(css)),
			files: [...files].map(rel),
		};
	}
	return { names, sizes };
}
