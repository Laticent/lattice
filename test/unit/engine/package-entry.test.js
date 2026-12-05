// THE PACKAGE'S ES ENTRY HOLDS THE COMMONJS CONTRACT. `@laticent/lattice` resolves to
// lib/engine/index.mjs, an ES module in front of the CommonJS engine (owner, 2026-11-30: the entry ships before 1.0,
// the inside converts after it; followups.d/3500-p1-engine-es-modules.md). These tests hold three things:
// - `import` offers exactly the names `require` returns, so a name added to the engine and missed here fails;
// - `require` of the entry returns the engine's own object, and `import`'s default is that object too;
// - nothing the engine loads uses top-level await, which would make `require('@laticent/lattice')` throw
//   ERR_REQUIRE_ASYNC_MODULE. esbuild follows every static import and every literal require(), lazy ones included,
//   and refuses top-level await when it writes CommonJS. It cannot follow a computed require, so each one the
//   engine makes is listed in COMPUTED with its target, the target is checked as an entry of its own, and a new
//   computed require fails the tripwire test until it is listed.
// The CI node 24 leg in the merge queue runs test/unit/engine/, so the entry is held on both 22 and 24.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..', '..', '..');
const ENTRY = path.join(ROOT, 'lib', 'engine', 'index.mjs');
const ENGINE = path.join(ROOT, 'lib', 'engine', 'index.js');
const MANIFEST = path.join(ROOT, 'packages', 'lattice', 'package.json');

// Not public names: `default` is the engine object itself, and Node returns the export named 'module.exports'
// from require(esm).
const NOT_NAMES = new Set(['default', 'module.exports']);

// Every load in the engine graph that esbuild cannot follow: file → the module it loads at run time, or null when
// that module is a third-party package (the walk leaves npm packages out by design).
const COMPUTED = {
	// sovereignFrames(): `module.require(['..', '..', 'forms'].join('/'))`, kept computed so the browser bundle
	// leaves node:fs out.
	'lib/integrations/markdown-it/form-frame.js': 'lib/forms/index.js',
	// `require(`highlight.js/lib/languages/${name}`)`: a grammar from the highlight.js package.
	'lib/plugins/code/shared/load-grammar.js': null,
};
const TARGETS = Object.values(COMPUTED).filter(Boolean);

// A load esbuild cannot follow, read from code with its comments stripped: require() with an argument that is not a
// plain string (an expression or a template with `${`), require used as a value (aliased), createRequire, and
// module.require. lib/ is CommonJS, so all four apply there; the workspace libraries are ES modules, where only the
// last two can load anything, and their strings say "require" in prose.
const LIB_LOADS = [/(?<![\w$.])require\((?!["']|`[^`$]*`)/, /(?<![\w$.])require(?![\w$]|\s*\(|\s*\.)/, /\bcreateRequire\(/, /\bmodule\.require\b/];
const ESM_LOADS = LIB_LOADS.slice(2);

const externalNpm = {
	name: 'external-npm',
	setup(build) {
		build.onResolve({ filter: /^[^./]/ }, (a) => (a.path.startsWith('@laticent/') ? undefined : { path: a.path, external: true }));
	},
};

/**
 * Walk `entry`'s load graph as CommonJS. Every esbuild error comes back: a top-level await, or anything that kept
 * part of the graph from being walked (an unbuilt workspace library), so the check can never pass by seeing less.
 */
async function walk(entry) {
	try {
		const r = await esbuild.build({
			entryPoints: [entry],
			absWorkingDir: ROOT,
			bundle: true,
			platform: 'node',
			format: 'cjs',
			write: false,
			metafile: true,
			logLevel: 'silent',
			plugins: [externalNpm],
			loader: { '.node': 'empty', '.wasm': 'empty' },
		});
		return { errors: [], inputs: Object.keys(r.metafile.inputs) };
	} catch (err) {
		return { errors: err.errors || [{ text: String(err) }], inputs: [] };
	}
}

/** The graph's files that load something esbuild cannot follow (paths as the walk reports them). */
function unfollowed({ inputs }) {
	return inputs
		.filter((f) => !f.includes('node_modules') && /\.[cm]?js$/.test(f))
		.filter((f) => {
			const code = esbuild.transformSync(fs.readFileSync(path.resolve(ROOT, f), 'utf8'), { loader: 'js', minifyWhitespace: true, legalComments: 'none' }).code;
			const patterns = f.startsWith('docs/') ? ESM_LOADS : LIB_LOADS;
			return patterns.some((re) => re.test(code));
		})
		.sort();
}

test('import offers exactly the names require returns', async () => {
	const required = Object.keys(require(ENGINE)).sort();
	const imported = Object.keys(await import(ENTRY)).filter((k) => !NOT_NAMES.has(k)).sort();
	assert.ok(required.includes('render') && required.includes('createEngine'), 'the engine exports its public API');
	assert.deepEqual(imported, required, 'lib/engine/index.mjs must re-export every name lib/engine/index.js exports');
});

test('require and import of the entry return the engine object itself', async () => {
	const engine = require(ENGINE);
	assert.equal(require(ENTRY), engine, 'require(esm) must return the engine object, not a namespace');
	const ns = await import(ENTRY);
	assert.equal(ns.default, engine, "import's default must be the engine object");
	assert.equal(ns.render, engine.render, 'a named export must be the engine function itself');
});

test("the package's root is the ES entry, and the only engine path (#3776)", () => {
	const { exports } = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
	assert.equal(exports['.'], './lib/engine/index.mjs');
	const others = Object.entries(exports).filter(([k, v]) => k !== '.' && v === './lib/engine/index.mjs').map(([k]) => k);
	assert.deepEqual(others, [], 'a second subpath names the engine; 1.0 has one');
});

// THE PUBLIC API IS SIX NAMES (#3776; README.md "The engine API"). A name added to the engine object, or to an
// engine createEngine() returns, publishes it on npm for the life of 1.x; it must be documented first.
test('the engine publishes exactly the documented names', () => {
	const engine = require(ENGINE);
	const PUBLIC = ['addThemes', 'createEngine', 'geometry', 'hasTheme', 'languages', 'render'];
	assert.deepEqual(Object.keys(engine).sort(), PUBLIC);
	assert.deepEqual(Object.keys(engine.createEngine()).sort(), PUBLIC.filter((n) => n !== 'createEngine'));
	const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
	const table = readme.slice(readme.indexOf('### The engine API'), readme.indexOf('### Render to PDF'));
	for (const name of PUBLIC) assert.match(table, new RegExp('`' + name + '[`(]'), `README.md's engine API table does not document ${name}`);
});

test('nothing the engine loads uses top-level await', async () => {
	for (const entry of [ENTRY, ...TARGETS.map((f) => path.join(ROOT, f))]) {
		const { errors, inputs } = await walk(entry);
		assert.deepEqual(errors.map((e) => `${e.location?.file}: ${e.text}`), [], `walking ${path.relative(ROOT, entry)}`);
		assert.ok(inputs.length > 0, `the walk from ${path.relative(ROOT, entry)} saw no files`);
	}
});

test('every load the walk cannot follow is listed, with its target', async () => {
	const graph = await walk(ENTRY);
	assert.deepEqual(unfollowed(graph), Object.keys(COMPUTED).sort(), 'a computed require in the engine graph must be listed in COMPUTED');
	for (const target of TARGETS) assert.ok(fs.existsSync(path.join(ROOT, target)), `${target} exists`);
});

test('the checks catch top-level await behind a lazy require, and a computed require', async () => {
	// The failing arms: without them the checks above could pass because they see nothing, and the last one shows the
	// tripwire does not fire on a plain literal require or on prose in a comment.
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'entry-tla-'));
	try {
		fs.writeFileSync(path.join(dir, 'slow.mjs'), 'export const v = await Promise.resolve(1);\n');
		fs.writeFileSync(path.join(dir, 'engine.js'), "module.exports = { load() { return require('./slow.mjs'); } };\n");
		fs.writeFileSync(path.join(dir, 'index.mjs'), "import api from './engine.js';\nexport default api;\n");
		const lazy = await walk(path.join(dir, 'index.mjs'));
		assert.ok(lazy.errors.some((e) => e.location?.file.endsWith('slow.mjs')), 'a top-level await reached through a lazy require must be reported');

		fs.writeFileSync(path.join(dir, 'engine.js'), "module.exports = { load() { return module.require(['.', 'slow.mjs'].join('/')); } };\n");
		const hidden = await walk(path.join(dir, 'index.mjs'));
		assert.deepEqual(hidden.errors, [], 'esbuild cannot see behind a computed require, which is why it is listed');
		assert.ok(unfollowed(hidden).some((f) => f.endsWith('engine.js')), 'a computed require must be reported as unfollowed');
		for (const body of [
			"const s = './slow' + '.mjs'; module.exports = { load() { return require(s); } };",
			"const r = require; module.exports = { load() { return r('./slow.mjs'); } };",
			// A template with a placeholder; split so the source holds no `${` inside a plain string.
			"module.exports = { load(n) { return require(`./$" + "{n}.mjs`); } };",
			"module.exports = { load() { return require('node:module').createRequire(__filename)('./slow.mjs'); } };",
		]) {
			fs.writeFileSync(path.join(dir, 'engine.js'), `${body}\n`);
			// Caught either way: esbuild follows a relative template as a glob and reports the await it finds, or the
			// tripwire lists the file as one it cannot follow.
			const g = await walk(path.join(dir, 'index.mjs'));
			assert.ok(g.errors.length > 0 || unfollowed(g).some((f) => f.endsWith('engine.js')), `caught: ${body}`);
		}
		fs.writeFileSync(path.join(dir, 'engine.js'), "// require(x) in a comment is not a load\nmodule.exports = { load() { return require('./slow.mjs'); } };\n");
		assert.ok(!unfollowed(await walk(path.join(dir, 'index.mjs'))).some((f) => f.endsWith('engine.js')), 'a literal require, and a comment, are not unfollowed');

		fs.writeFileSync(path.join(dir, 'index.mjs'), "import api from './missing.js';\nexport default api;\n");
		assert.ok((await walk(path.join(dir, 'index.mjs'))).errors.length > 0, 'a walk that could not resolve a file must fail, not pass');
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
