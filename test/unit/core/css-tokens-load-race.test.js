/**
 * The CSS tokenizer (lib/core/css-tokens.js), the comment walk that reads it (lib/core/css-comments.js) and the stylesheet
 * sanitizer (lib/core/sanitize-style-text.js) each load on one path: CommonJS.
 *
 * CommonJS readers require() them and ES modules import them. When each was an ES module, Node 24 refused a require()
 * of it while an import() of it was still loading: `import('prose-projection.mjs')` and then `require('lib/engine')`
 * threw ERR_REQUIRE_ESM_RACE_CONDITION (the merge queue's node 24 leg ejected #3294 on the tokenizer, and main went red
 * on the other two once #3729 made the walk and the diagram sanitizer import the tokenizer). A CommonJS module loads
 * synchronously on both paths, so neither can race the other.
 *
 * Two arms:
 *   1. every ES module under lib/ that imports the tokenizer, and each one-path module's own entry, is import()ed in a
 *      fresh Node, and the engine is require()d while that import is still in flight. Neither may throw. This arm can
 *      only go red on a Node that enforces the race (24 and up): the merge queue runs one.
 *   2. each one-path module stays CommonJS: no `export` statement, a `module.exports`. Its ES module door, where it
 *      has one, only re-exports it. This arm goes red on any Node.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '../../..');
/** The one-path modules: the CommonJS file, and the ES module door that re-exports it (null: no door, and none may appear). */
const ONE_PATH = [
	{ cjs: 'lib/core/css-tokens.js', door: null },
	{ cjs: 'lib/core/css-comments.js', door: null },
	{ cjs: 'lib/core/sanitize-style-text.js', door: 'lib/core/sanitize-style-text.mjs' },
];
const ENGINE = path.join(ROOT, 'lib/engine/index.js');

/** Every ES module under lib/ whose source imports the tokenizer, found by reading the tree (so a new one is held too). */
function tokenizerImporters() {
	const found = [];
	const walk = (dir) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (entry.name !== 'node_modules') walk(full);
			} else if (entry.name.endsWith('.mjs') && /\bfrom\s+['"][^'"]*\/css-tokens\.js['"]/.test(fs.readFileSync(full, 'utf8'))) {
				found.push(full);
			}
		}
	};
	walk(path.join(ROOT, 'lib'));
	return found.sort();
}

test('the tokenizer has ES module importers to hold (the scan finds them)', () => {
	const names = tokenizerImporters().map((f) => path.relative(ROOT, f));
	assert.ok(names.includes('lib/transformers/prose-projection.mjs'), names.join(', '));
	assert.ok(names.length >= 6, `${names.length}: ${names.join(', ')}`);
});

/** What arm 1 import()s: the tokenizer's ES importers, then each one-path module's own entry (its door, or itself). */
const probes = [...new Set([...tokenizerImporters(), ...ONE_PATH.map((m) => path.join(ROOT, m.door || m.cjs))])];

for (const file of probes) {
	const rel = path.relative(ROOT, file);
	test(`import('${rel}') in flight, then require('lib/engine'): neither throws`, () => {
		// A fresh process, so nothing is cached: the import() starts loading the module graph, and the require() runs
		// synchronously before that load can finish.
		const script = [
			`const pending = import(${JSON.stringify(pathToFileURL(file).href)});`,
			'let required = null;',
			`try { require(${JSON.stringify(ENGINE)}); } catch (e) { required = e.code || String(e.message); }`,
			'pending.then(',
			"  () => { if (required) { console.error('require threw ' + required); process.exit(1); } },",
			"  (e) => { console.error('import threw ' + (e.code || e.message)); process.exit(1); },",
			');',
		].join('\n');
		const run = spawnSync(process.execPath, ['-e', script], { cwd: ROOT, encoding: 'utf8' });
		assert.equal(run.status, 0, `node ${process.version}: ${run.stderr.trim()}`);
	});
}

for (const { cjs, door } of ONE_PATH) {
	test(`${cjs} stays CommonJS, reached by one load path`, () => {
		const src = fs.readFileSync(path.join(ROOT, cjs), 'utf8');
		assert.doesNotMatch(src, /^(?:export|import)\s/m, 'an export or import statement makes it an ES module again, which Node 24 races');
		assert.match(src, /^module\.exports = \{/m);
		const twin = cjs.replace(/\.js$/, '.mjs');
		if (!door) {
			assert.equal(fs.existsSync(path.join(ROOT, twin)), false, 'one file, one load path');
			return;
		}
		// The door re-exports and defines nothing: a function of its own there is a second copy with its own load path.
		const doorSrc = fs.readFileSync(path.join(ROOT, door), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
		assert.match(doorSrc, new RegExp(`^import \\w+ from '\\./${path.basename(cjs).replace('.', '\\.')}';$`, 'm'));
		assert.doesNotMatch(doorSrc, /\bfunction\b|=>/, 'the door only re-exports');
	});
}

test('no CommonJS file loads a door: CommonJS reads the one-path module itself', () => {
	const doors = ONE_PATH.filter((m) => m.door).map((m) => path.basename(m.door));
	const offenders = [];
	const read = (full) => {
		const src = fs.readFileSync(full, 'utf8');
		for (const door of doors) if (new RegExp(`require\\(\\s*['"][^'"]*/${door.replace('.', '\\.')}['"]`).test(src)) offenders.push(path.relative(ROOT, full));
	};
	const walk = (dir) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (entry.name !== 'node_modules') walk(full);
			} else if (/\.c?js$/.test(entry.name) && !entry.name.includes('.generated.')) read(full);
		}
	};
	for (const dir of ['lib', 'tools', 'test']) walk(path.join(ROOT, dir));
	read(path.join(ROOT, 'lattice.js'));
	assert.deepEqual(offenders, [], 'a CommonJS load of the ES door puts it on two load paths again, which Node 24 races');
});
