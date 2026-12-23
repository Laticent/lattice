import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import viteCjsLibDev, { hoistEsmSiblings, inlineSiblingLeaves } from './vite-cjs-lib-dev.mjs';

/**
 * ROT-GUARD for `vite-cjs-lib-dev.mjs`: a browser source in `docs/src` takes a CommonJS file
 * under `lib/` by DEFAULT import only.
 *
 * The dev-server shim offers `default` and nothing else, so a named import off a CJS leaf
 * (`import { fromBase64 } from '…/lib/core/base64-utf8.js'`) throws "does not provide an export
 * named …" the moment the module loads on `npm run dev`. `astro build` interops it fine, so the
 * built-site smoke job never sees it. It happened three times: the Studio island (#2119), the
 * webpage export's diagram bake, which then shipped raw Mermaid source, and the whole Compose
 * view (`lib/core/checks-registry.js`, `fence-languages.js`).
 *
 * Second arm: the shim wraps only a CJS file that requires NOTHING. A default import of a CJS
 * file with its own `require(` is served raw and fails the same way — every Studio preview
 * showed "does not provide an export named 'default'" when `image-size-memo.ts` default-imported
 * `lib/core/bg-image.js` for one regex. Import a require-free leaf instead
 * (`lib/core/bg-directive.js` is that split).
 *
 * Tests are exempt: vitest runs under Node, where a named import off CJS works.
 */

const DOCS_SRC = path.resolve(import.meta.dirname, '..');
const REPO = path.resolve(DOCS_SRC, '..', '..');
const LIB = `${path.join(REPO, 'lib')}${path.sep}`;

function sources(dir: string, out: string[] = []): string[] {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) sources(p, out);
		else if (/\.(?:[cm]?js|tsx?|astro)$/.test(e.name) && !/\.(?:test|spec)\./.test(e.name)) out.push(p);
	}
	return out;
}

/** The same test the shim applies: assigns `module.exports` and speaks no ESM. */
function isCjs(file: string): boolean {
	const src = fs.readFileSync(file, 'utf8');
	return /^\s*module\.exports\s*=/m.test(src) && !/^\s*(?:export|import)\s/m.test(src);
}

// `import X from`, `import { a } from`, `import X, { a } from`, `import * as X from` — one
// statement, possibly spanning lines. `import type` is erased before the browser sees it.
const IMPORT = /^import\s+(?!type\s)([^'";]*?)\s+from\s+['"]([^'"]+)['"]/gm;

describe('docs/src imports CommonJS lib/ files by default import only', () => {
	it('has no named or namespace import off a CJS leaf', () => {
		const offenders: string[] = [];
		let checked = 0;
		for (const file of sources(DOCS_SRC)) {
			const src = fs.readFileSync(file, 'utf8');
			for (const m of src.matchAll(IMPORT)) {
				const target = path.resolve(path.dirname(file), m[2]);
				if (!target.startsWith(LIB) || !target.endsWith('.js') || !fs.existsSync(target) || !isCjs(target)) continue;
				checked++;
				const clause = m[1].trim();
				if (!/^[A-Za-z_$][\w$]*$/.test(clause)) offenders.push(`${path.relative(REPO, file)}: import ${clause} from '${m[2]}'`);
			}
		}
		// The scan has to be finding something, or the pass means nothing.
		expect(checked).toBeGreaterThan(10);
		expect(offenders, 'use `import x from …` then `const { a } = x;`').toEqual([]);
	});

	it('imports no CJS file the dev-server shim refuses (one with its own require)', () => {
		const offenders: string[] = [];
		// docs/src, and every lib/ ES module it reaches: an ES door such as lib/core/sanitize-style-text.mjs loads its
		// CommonJS body through the same shim, and a body the shim refuses takes the Studio down under `npm run dev`.
		for (const file of [...sources(DOCS_SRC), ...reachableLibEsm()]) {
			const src = fs.readFileSync(file, 'utf8');
			for (const m of src.matchAll(IMPORT)) {
				const target = path.resolve(path.dirname(file), m[2]);
				if (!target.startsWith(LIB) || !target.endsWith('.js') || !fs.existsSync(target) || !isCjs(target)) continue;
				// The shim inlines a module whose every require is a require-free sibling leaf or an ESM sibling; nothing wider.
				// It also hoists a require of an ESM sibling (`./x.mjs`) to an import, so judge what is left after that.
				const body = hoistEsmSiblings(fs.readFileSync(target, 'utf8')).body;
				if (/\brequire\s*\(/.test(body) && inlineSiblingLeaves(body, path.dirname(target)) === null) offenders.push(`${path.relative(REPO, file)} -> ${m[2]}`);
			}
		}
		expect(offenders, 'split what the browser needs into a require-free lib/ leaf').toEqual([]);
	});
});

/**
 * Third arm (PR #3621): the ESM files under `lib/` that docs/src REACHES. The two scans above read
 * only `docs/src`, but a browser module that imports `lib/palette/chain.mjs` loads chain.mjs's own
 * imports too, through the same dev-server shim. chain.mjs took `{ cssImports }` off CommonJS
 * `css-tokens.js`, and every live slide on the home page rendered blank under `npm run dev`; six
 * more lib/ modules (slide-camera, inline-url-media, css-rules, read-slide, prose-projection,
 * player-core) failed to load the same way. So walk the import graph from docs/src into lib/ and
 * hold every ESM file it reaches to the same rule.
 */
function reachableLibEsm(): string[] {
	const seen = new Set<string>();
	const queue: string[] = [];
	const visit = (from: string, spec: string) => {
		if (!spec.startsWith('.')) return;
		const target = path.resolve(path.dirname(from), spec);
		if (!target.startsWith(LIB) || seen.has(target) || !fs.existsSync(target) || isCjs(target)) return;
		if (!/\.m?js$/.test(target)) return;
		seen.add(target);
		queue.push(target);
	};
	for (const file of sources(DOCS_SRC)) for (const m of fs.readFileSync(file, 'utf8').matchAll(IMPORT)) visit(file, m[2]);
	while (queue.length) {
		const file = queue.shift() as string;
		for (const m of fs.readFileSync(file, 'utf8').matchAll(IMPORT)) visit(file, m[2]);
	}
	return [...seen];
}

describe('lib/ ESM that docs/src reaches imports CommonJS lib/ files by default import only', () => {
	it('has no named or namespace import off a CJS file', () => {
		const reached = reachableLibEsm();
		// The walk has to be reaching lib/, or the pass means nothing.
		expect(reached.length).toBeGreaterThan(20);
		const offenders: string[] = [];
		for (const file of reached) {
			for (const m of fs.readFileSync(file, 'utf8').matchAll(IMPORT)) {
				const target = path.resolve(path.dirname(file), m[2]);
				if (!target.startsWith(LIB) || !target.endsWith('.js') || !fs.existsSync(target) || !isCjs(target)) continue;
				const clause = m[1].trim();
				if (!/^[A-Za-z_$][\w$]*$/.test(clause)) offenders.push(`${path.relative(REPO, file)}: import ${clause} from '${m[2]}'`);
			}
		}
		expect(offenders, 'use `import x from …` then `const { a } = x;`').toEqual([]);
	});
});

describe('inlineSiblingLeaves', () => {
	it('inlines remote-ref.js and its media-sources.js sibling into one working module', () => {
		const dir = path.join(REPO, 'lib', 'core');
		const inlined = inlineSiblingLeaves(fs.readFileSync(path.join(dir, 'remote-ref.js'), 'utf8'), dir);
		expect(inlined).not.toBeNull();
		expect(inlined).not.toMatch(/\brequire\s*\(/);
		const module = { exports: {} as Record<string, unknown> };
		new Function('module', 'exports', inlined as string)(module, module.exports);
		const isRemoteUrl = module.exports.isRemoteUrl as (u: string) => boolean;
		expect(isRemoteUrl('https://x/a.png')).toBe(true);
		expect(isRemoteUrl('sample:photo-pano.jpg')).toBe(false);
		expect(isRemoteUrl('blob:x')).toBe(true);
	});
	it('inlines a sibling whose one require is an ESM sibling, hoisting that import to the outer module', () => {
		// resolve-claim.js requires front-matter-key.js, which reads its keys from front-matter-keys.mjs.
		const dir = path.join(REPO, 'lib', 'core');
		const imports: string[] = [];
		const { body } = hoistEsmSiblings(fs.readFileSync(path.join(dir, 'resolve-claim.js'), 'utf8'));
		const inlined = inlineSiblingLeaves(body, dir, imports);
		expect(inlined).not.toBeNull();
		expect(inlined).not.toMatch(/\brequire\s*\(/);
		expect(imports.join('\n')).toBe("import * as __latticeEsm_front_matter_key_0_0 from './front-matter-keys.mjs';");
		const out = viteCjsLibDev(REPO).load(path.join(dir, 'resolve-claim.js'));
		expect(out).toContain("import * as __latticeEsm_front_matter_key_0_0 from './front-matter-keys.mjs';");
		expect(out).toContain("import * as __latticeEsm0 from './front-matter-fence.mjs';");
	});
	it('gives each inlined copy of a sibling its own import name', () => {
		const dir = path.join(REPO, 'lib', 'core');
		const imports: string[] = [];
		const inlined = inlineSiblingLeaves("const a = require('./front-matter-key');\nconst b = require('./front-matter-key');\nmodule.exports = { a, b };", dir, imports);
		expect(inlined).not.toBeNull();
		const names = imports.join('\n').match(/__latticeEsm_\w+/g) ?? [];
		expect(names).toHaveLength(2);
		expect(new Set(names).size).toBe(2);
	});
	it('refuses a require that is not a require-free sibling leaf', () => {
		const dir = path.join(REPO, 'lib', 'core');
		expect(inlineSiblingLeaves("const a = require('./bg-image');\nmodule.exports = { a };", dir)).toBeNull(); // sibling has its own requires
		expect(inlineSiblingLeaves("const a = require('./does-not-exist');\nmodule.exports = { a };", dir)).toBeNull();
		expect(inlineSiblingLeaves("const a = require('fs');\nmodule.exports = { a };", dir)).toBeNull();
	});
});

describe('hoistEsmSiblings', () => {
	it('turns a require of an ESM sibling into a hoisted namespace import, and leaves CJS requires alone', () => {
		const { imports, body } = hoistEsmSiblings("const { parsePaneMarker } = require('./meta-door.mjs');\nconst f = require('./fence-opener');\nmodule.exports = {};");
		expect(imports).toBe("import * as __latticeEsm0 from './meta-door.mjs';");
		expect(body).toContain('const { parsePaneMarker } = __latticeEsm0;');
		expect(body).toContain("require('./fence-opener')");
	});
	it('serves lib/core/pane-spec.js, which reads the pane-marker reader from an ESM sibling, instead of refusing it', () => {
		const out = viteCjsLibDev(REPO).load(path.join(REPO, 'lib', 'core', 'pane-spec.js'));
		expect(out).toMatch(/^import \* as __latticeEsm0 from '\.\/meta-door\.mjs';/);
		expect(out).not.toMatch(/\brequire\s*\(/);
	});
});
