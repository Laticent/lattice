// FEWER STARTUP FILES, AT NO PAGE'S EXPENSE. Runs on dist/ right after `astro build`.
//
// The bundler gives every set of entries that shares a module a file of its own, and it counts a dynamic import as an entry. So the
// Studio page started from 195 files, most of them split off for something that is only asked for once the Studio is up and holds
// the module already. Each file is a request that can get lost, and one lost file stops the start.
//
// THE RULE: files are joined when the same scripts of the pages need them. A page names several scripts that start on their own: the
// Studio, the crash recorder, a device check. If one of them needs a file, it needs every file joined with it, so no script waits for more
// than it did before. A file that some page loads later, on demand, and does not start with stays as it is.
//
// NO CIRCLES: whatever needs a file needs what that file imports as well. So a way back into a joined file can only lead through a file
// that the same scripts need and that stays on its own. Members on the two sides of such a file are not joined with each other (`layers`).
//
// ORDER: joined files run in the order they had among themselves. Beside files left on their own, that order can change.
// So a file must not count on what an unrelated one did before it.
//
// NAMES: files under /_astro/ are kept by browsers for good, so a file whose text changes needs a new name. The merged files, and every
// file that can reach one, get a name made from every text they can reach.
//
// THE PRICE: one changed file takes its group along, so after a bigger publish a returning visitor downloads more in the Studio. Measured in
// engineering/decisions/2026-10-23-startup-bake-off.md, E4.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { parseAst } from 'vite';

/** `text` with every name of a file in `names` put through `to`. Found by the hash, since a name's start has no fixed shape. */
function eachName(text, names, to) {
	let out = '';
	let at = 0;
	for (const { index } of text.matchAll(/\.[\w-]{8}\.js(?![\w-])/g)) {
		const hash = text.slice(index, index + HASH);
		const file = names.get(hash)?.find((name) => text.endsWith(name.slice(0, -HASH), index));
		if (!file) continue;
		const start = index - (file.length - HASH);
		out += text.slice(at, start) + to(file);
		at = start + file.length;
	}
	return out + text.slice(at);
}
const HASH = '.12345678.js'.length;
/** A file heavier than this (gzipped) stays on its own: the Studio's island changes with nearly every publish, and its 109 KB
 *  would take the rest along each time. */
const ALONE = 20 * 1024;
const weight = (text) => gzipSync(text).length;
const short = (text) => createHash('sha256').update(text).digest('base64url').slice(0, 8);

/** Every file reachable from `from`, by the lists in `edges`. */
function reach(from, edges) {
	const seen = new Set();
	const todo = [...from];
	while (todo.length) {
		const file = todo.pop();
		if (seen.has(file) || !edges.has(file)) continue;
		seen.add(file);
		todo.push(...edges.get(file));
	}
	return seen;
}

/** The members in the order they run today: what a file imports comes before it. */
function inOrder(members, imports) {
	const inside = new Set(members);
	const done = new Set();
	const visit = (file) => {
		if (done.has(file)) return;
		done.add(file);
		for (const next of imports.get(file) ?? []) visit(next);
		if (inside.has(file)) out.push(file);
	};
	const out = [];
	for (const file of members) visit(file);
	return out;
}

/** `members` in layers, so that no layer reaches itself through a file that is not a member. */
function layers(members, imports) {
	const inside = new Set(members);
	const known = new Map();
	const layerOf = (file) => {
		if (!known.has(file)) {
			known.set(file, 0);
			// Out of the group and back in is one layer up.
			known.set(file, Math.max(0, ...(imports.get(file) ?? []).map((next) => layerOf(next) + (inside.has(next) && !inside.has(file) ? 1 : 0))));
		}
		return known.get(file);
	};
	return [...Map.groupBy(members, layerOf).values()];
}

/**
 * Which files to merge.
 * @param {{ imports: Map<string, string[]>, refs: Map<string, string[]>, pages: Map<string, string[]>, keep: (file: string) => boolean }} site
 *   `imports`: what a file imports at its start. `refs`: every file its text names, so also what it loads later. `pages`: the files a page names.
 */
export function mergeGroups({ imports, refs, pages, keep }) {
	const scripts = [...new Set([...pages.values()].flat())].sort();
	const neededBy = new Map();
	for (const script of scripts) for (const file of reach([script], imports)) neededBy.set(file, `${neededBy.get(file) ?? ''}${script}\n`);
	const later = new Set();
	for (const files of pages.values()) {
		const start = reach(files, imports);
		for (const file of reach(files, refs)) if (!start.has(file)) later.add(file);
	}
	const named = new Set(scripts);
	const joinable = [...neededBy.keys()].filter((file) => !later.has(file) && !named.has(file) && !keep(file)).sort();
	return [...Map.groupBy(joinable, (file) => neededBy.get(file)).values()]
		.flatMap((files) => layers(files, imports))
		.filter((files) => files.length > 1)
		.map((files) => inOrder(files, imports));
}

/** A name in an import or export list: an identifier, or a string. */
const nameOf = (node) => node.name ?? JSON.stringify(node.value);

/** The text of `file` with what it took from a member taken from the merged file. */
function repoint(code, home) {
	let out = '';
	let at = 0;
	for (const node of parseAst(code).body) {
		const to = node.source && home.get(node.source.value.replace(/^\.\//, ''));
		if (!to) continue;
		const own = (name) => `${to.prefix}${name}`;
		const list = (node.specifiers ?? []).map((one) => {
			if (one.type === 'ImportSpecifier') return `${own(nameOf(one.imported))} as ${one.local.name}`;
			if (one.type === 'ExportSpecifier') return `${own(nameOf(one.local))} as ${nameOf(one.exported)}`;
			throw new Error(`merge-start-files: cannot take ${code.slice(node.start, node.end)} from a merged file`);
		});
		if (node.type === 'ExportAllDeclaration') throw new Error(`merge-start-files: cannot take ${code.slice(node.start, node.end)} from a merged file`);
		const verb = node.type === 'ImportDeclaration' ? 'import' : 'export';
		out += `${code.slice(at, node.start)}${verb}${list.length ? `{${list.join(',')}}from` : ''}"./${to.file}";`;
		at = node.end;
	}
	return out + code.slice(at);
}

/** The names a file exports. The bundler writes one list at the end, `export{a as b}`. */
function exportsOf(code, file) {
	return parseAst(code).body.filter((node) => node.type.startsWith('Export')).flatMap((node) => {
		if (node.type !== 'ExportNamedDeclaration' || node.declaration) throw new Error(`merge-start-files: ${file} exports in a way this script does not know: ${code.slice(node.start, node.start + 80)}`);
		return node.specifiers.map((one) => nameOf(one.exported));
	});
}

async function mergeFiles(dir, members, home) {
	const lines = [];
	for (const file of members) {
		const exported = exportsOf(fs.readFileSync(path.join(dir, file), 'utf8'), file);
		lines.push(`import "./${file}";`);
		if (exported.length) lines.push(`export { ${exported.map((e) => `${e} as ${home.get(file).prefix}${e}`).join(', ')} } from "./${file}";`);
	}
	const inside = new Set(members);
	const done = await build({
		stdin: { contents: lines.join('\n'), resolveDir: dir },
		bundle: true,
		format: 'esm',
		minify: true,
		target: 'esnext',
		write: false,
		logLevel: 'error',
		plugins: [{ name: 'members-only', setup: (b) => b.onResolve({ filter: /.*/ }, (a) => (inside.has(path.basename(a.path)) && a.kind !== 'dynamic-import' ? undefined : { path: a.path, external: true })) }],
	});
	return done.outputFiles[0].text;
}

const walk = (dir, out = []) => {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const at = path.join(dir, entry.name);
		if (entry.isDirectory()) walk(at, out);
		else out.push(at);
	}
	return out;
};

const bare = (file) => file.replace(/^_astro\//, '');
const from = (graph, file, key) => (graph[`_astro/${file}`]?.[key] ?? []).map(bare);

/** The built site: its scripts, what each imports and names, its pages and the scripts those name. */
function readSite(dist) {
	const dir = path.join(dist, '_astro');
	const graph = JSON.parse(fs.readFileSync(path.join(dist, 'chunk-graph.json'), 'utf8'));
	const files = fs.readdirSync(dir).filter((file) => file.endsWith('.js'));
	const byHash = Map.groupBy(files, (file) => file.slice(-HASH));
	const namesIn = (text) => {
		const found = new Set();
		eachName(text, byHash, (file) => found.add(file) && file);
		return [...found];
	};
	const code = new Map(files.map((file) => [file, fs.readFileSync(path.join(dir, file), 'utf8')]));
	const html = new Map(walk(dist).filter((file) => file.endsWith('.html')).map((file) => [file, fs.readFileSync(file, 'utf8')]));
	return {
		dist,
		dir,
		graph,
		files,
		byHash,
		code,
		html,
		imports: new Map(files.map((file) => [file, from(graph, file, 'imports')])),
		refs: new Map(files.map((file) => [file, namesIn(code.get(file)).filter((f) => f !== file)])),
		pages: new Map([...html].map(([file, page]) => [path.relative(dist, file), namesIn(page)]).filter(([, list]) => list.length)),
	};
}

/** Files that stay as they are: loaded on demand, unknown to the graph, bound to their own address, or heavy. */
function keeper({ graph, files, code }) {
	const lazy = new Set(files.flatMap((file) => from(graph, file, 'dynamicImports')));
	return (file) => lazy.has(file) || !graph[`_astro/${file}`] || /import\.meta/.test(code.get(file)) || weight(code.get(file)) > ALONE;
}

/** A new name for every file whose text changes, or that names one whose text changes: made from every text it can reach. */
function newNames({ files, refs }, groups, home, next) {
	const own = new Map([...next].map(([file, body]) => [file, short(body)]));
	const digest = (list) => {
		const seen = [...new Set([...reach(list, refs)].map((f) => home.get(f)?.file ?? f))].sort();
		return seen.some((f) => f.startsWith('start.')) && short(seen.map((f) => own.get(f)).join('\n'));
	};
	const rename = new Map();
	for (const members of groups) {
		const to = `start.${digest(members)}.js`;
		for (const file of [home.get(members[0]).file, ...members]) rename.set(file, to);
	}
	for (const file of files) {
		const to = !home.has(file) && digest([file]);
		if (!to) continue;
		// Kept under its old name, a browser would go on with the old text.
		if (!/\.[\w-]{8}\.js$/.test(file)) throw new Error(`merge-start-files: ${file} names a joined file, but has no hash in its name to change`);
		rename.set(file, file.replace(/\.[\w-]{8}\.js$/, `.${to}.js`));
	}
	return rename;
}

/** The chunk graph of the new files. */
function mergedGraph(graph, home, rename) {
	const merged = {};
	const now = (name) => `_astro/${rename.get(bare(name)) ?? bare(name)}`;
	for (const [name, one] of Object.entries(graph)) {
		const to = now(name);
		merged[to] ??= { facadeModuleId: home.has(bare(name)) ? null : one.facadeModuleId, moduleIds: [], imports: [], dynamicImports: [], css: [] };
		const into = merged[to];
		for (const key of ['moduleIds', 'css']) into[key] = [...new Set([...into[key], ...one[key]])];
		for (const key of ['imports', 'dynamicImports']) into[key] = [...new Set([...into[key], ...one[key].map(now)])].filter((f) => f !== to);
	}
	return merged;
}

/** Stops the build when a page, or one script of a page, would start from more than before, or a joined file would import itself. */
function check({ dir, files, code, imports, pages }, groups, rename, graph) {
	const after = new Map(Object.keys(graph).map((name) => [bare(name), from(graph, bare(name), 'imports')]));
	const before = new Map(files.map((file) => [file, weight(code.get(file))]));
	const size = new Map([...after.keys()].filter((file) => file.endsWith('.js')).map((file) => [file, weight(fs.readFileSync(path.join(dir, file)))]));
	const sum = (list, of) => [...list].reduce((n, file) => n + of.get(file), 0);
	const scripts = new Set([...pages.values()].flat());
	for (const [what, list] of [...pages, ...[...scripts].map((file) => [file, [file]])]) {
		const was = reach(list, imports);
		const is = reach(list.map((file) => rename.get(file) ?? file), after);
		const [a, b] = [sum(was, before), sum(is, size)];
		// A renamed file can pack a few bytes worse; anything more is a file it did not load before.
		if (is.size > was.size || b > a + 20 * is.size) throw new Error(`merge-start-files: ${what} would start from ${is.size} files and ${b} bytes, was ${was.size} and ${a}`);
	}
	for (const members of groups) {
		const file = rename.get(members[0]);
		if (reach(after.get(file), after).has(file)) throw new Error(`merge-start-files: ${file} would import itself`);
	}
}

export async function mergeStartFiles(dist) {
	const site = readSite(dist);
	const { dir, files, code, imports, html } = site;
	const groups = mergeGroups({ ...site, keep: keeper(site) });
	const home = new Map();
	for (const members of groups) {
		const file = `start.${short(members.join('\n'))}.js`;
		for (const [n, member] of members.entries()) home.set(member, { file, prefix: `m${n}_` });
	}
	// New text first, under the old names; then one renaming pass over everything.
	const next = new Map();
	for (const members of groups) next.set(home.get(members[0]).file, repoint(await mergeFiles(dir, members, home), home));
	for (const file of files) if (!home.has(file)) next.set(file, imports.get(file).some((f) => home.has(f)) ? repoint(code.get(file), home) : code.get(file));
	const rename = newNames(site, groups, home, next);
	const starts = Map.groupBy([...next.keys()].filter((file) => file.startsWith('start.')), (file) => file.slice(-HASH));
	const renamed = (text) => eachName(eachName(text, starts, (name) => rename.get(name)), site.byHash, (name) => rename.get(name) ?? name);

	for (const file of files) fs.rmSync(path.join(dir, file));
	for (const [file, body] of next) fs.writeFileSync(path.join(dir, rename.get(file) ?? file), renamed(body));
	for (const [file, page] of html) if (renamed(page) !== page) fs.writeFileSync(file, renamed(page));
	const graph = mergedGraph(site.graph, home, rename);
	check(site, groups, rename, graph);
	fs.writeFileSync(path.join(dist, 'chunk-graph.json'), JSON.stringify(graph));
	return { groups, before: files.length, after: next.size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const dist = process.argv[2] ?? fileURLToPath(new URL('../dist', import.meta.url));
	const { groups, before, after } = await mergeStartFiles(dist);
	console.log(`merge-start-files: ${before} files are ${after} now; ${groups.map((g) => g.length).join(' + ')} became ${groups.length}`);
}
