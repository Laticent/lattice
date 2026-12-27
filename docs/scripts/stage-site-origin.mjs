#!/usr/bin/env node
// Stage the built site for https://feybon.com, without the Studio (#4223; the owner, 2026-12-26: "feybon.com/studio is
// janky … people should never go there", then "it can't be a thing. no forwarding").
//
// The site builds once (`npm run build` → docs/dist). That build still writes the Studio page, because the Studio's own
// origin, https://feybon.studio, serves it at its root (stage-studio-origin.mjs reads the same dist). GitHub Pages
// serves THIS copy, docs/.site-origin/dist, which drops everything that only the Studio uses:
//   1. The Studio's own files: `studio/` (its page and catalog JSON) and its newcomer bake under `playground/v/<hash>/`.
//   2. Every `_astro/` file that only those files reach: a build file the Studio names, directly or through other build
//      files, that no file feybon.com keeps names. A name counts wherever it appears as text, so the walk can only
//      keep too much, never drop a file a kept page loads.
//   3. The web manifest: the Studio's origin is the one installable app, and no feybon.com page links it.
// So feybon.com/studio/ is a plain 404: no page, no stub, no forward. Then it checks what it staged: no kept page links
// to `/studio/` on this origin (the site's links name https://feybon.studio/, src/lib/studio-home.mjs), and no kept
// file names a file it dropped.
//
//   node docs/scripts/stage-site-origin.mjs [--dist docs/dist] [--out docs/.site-origin/dist]
//
// .github/workflows/docs.yml runs it after the build and uploads --out as the Pages artifact.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, writeSiteFiles } from './site-files.mjs';
import { flag } from './stage-studio-origin.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** True for a file only the Studio uses, outside `_astro/` (paths relative to the dist root, `/`-separated). PURE. */
export function isStudioFile(f) {
	return f.startsWith('studio/') || /^playground\/v\/[^/]+\/studio-newcomer\//.test(f);
}

/** Site files feybon.com does not serve. PURE. */
export const DROP_FILES = new Set(['site.webmanifest']);

/** Files whose text can name a build file. Fonts, pictures and archives cannot. */
const TEXT = /\.(?:html|js|mjs|css|json|webmanifest|txt|xml|svg|md)$/;

/** A build file's name as it appears in text: `name.hash.ext` with any of the characters Vite and Rolldown use. */
const NAME = /[\w.~-]+\.(?:js|mjs|css|woff2?|ttf|wasm|png|jpe?g|webp|avif|gif|svg|json|txt|map)/g;

/**
 * The `_astro/` files to drop: every build file the Studio's files reach, through the names each text file holds, that
 * no kept file reaches. `files` maps each path to its text (`null` for a file that cannot name another). PURE.
 */
export function studioOnlyBuildFiles(files) {
	const built = new Map();
	for (const f of files.keys()) if (f.startsWith('_astro/')) built.set(f.slice('_astro/'.length), f);
	const named = (text) => {
		const out = new Set();
		if (text == null) return out;
		for (const [m] of text.matchAll(NAME)) {
			// A name may carry a path prefix (`/_astro/x.js`, `./x.js`): the last segment is the file.
			const f = built.get(m.slice(m.lastIndexOf('/') + 1));
			if (f) out.add(f);
		}
		return out;
	};
	const reach = (roots) => {
		const seen = new Set();
		const todo = [...roots];
		const rooted = new Set(roots);
		while (todo.length) {
			for (const f of named(files.get(todo.pop()))) {
				if (seen.has(f) || rooted.has(f)) continue;
				seen.add(f);
				todo.push(f);
			}
		}
		return seen;
	};
	const all = [...files.keys()];
	const kept = reach(all.filter((f) => !f.startsWith('_astro/') && !isStudioFile(f) && !DROP_FILES.has(f)));
	return [...reach(all.filter(isStudioFile))].filter((f) => !kept.has(f)).sort();
}

/** Links from a kept page to the Studio on this origin, as `page: href` messages. The gift page is the one exception: it
 *  forwards to feybon.studio/gift/ before anything renders (src/lib/studio-home.mjs), and its links work there. PURE. */
export function studioLinkProblems(f, html) {
	if (f === 'gift/index.html') return [];
	const out = [];
	for (const [, href] of html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/gi)) {
		if (/^(?:https?:\/\/(?:www\.)?feybon\.com)?\/studio(?:[/?#]|$)/.test(href)) out.push(`${f} links ${href}; link the Studio as https://feybon.studio/ (src/lib/studio-home.mjs STUDIO_URL)`);
	}
	return out;
}

// The Studio's own entry must go too. If a kept file names every build file (the build's chunk-graph.json, which
// inject-modulepreload.mjs deletes on a finished build), the walk keeps them all and would stage the Studio's code.
function assertEntryDropped(files, drop) {
	const entries = [...(files.get('studio/index.html') ?? '').matchAll(/\/_astro\/(StudioIsland\.[\w-]+\.js)/g)].map((m) => `_astro/${m[1]}`);
	const kept = entries.filter((f) => !drop.has(f));
	if (!entries.length || kept.length) throw new Error(`stage-site-origin: the Studio's entry ${kept.join(', ') || '(StudioIsland.*.js, not named by studio/index.html)'} would stay on feybon.com: a kept file names it; is this a finished production build?`);
}

// What a kept file still says: no link to a Studio on this origin, no name of a dropped build file.
function keptFileProblems(files, drop) {
	const problems = [];
	const droppedNames = new Set([...drop].filter((f) => f.startsWith('_astro/')).map((f) => f.slice('_astro/'.length)));
	for (const [f, text] of files) {
		if (drop.has(f) || text == null) continue;
		if (f.endsWith('.html')) problems.push(...studioLinkProblems(f, text));
		for (const [m] of text.matchAll(NAME)) {
			const name = m.slice(m.lastIndexOf('/') + 1);
			if (droppedNames.has(name)) problems.push(`${f} names _astro/${name}, which was dropped as Studio-only`);
		}
	}
	return problems;
}

export function stage(dist, out) {
	if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`${dist}/index.html is missing: build the site first`);
	const list = walk(dist);
	const files = new Map(list.map((f) => [f, TEXT.test(f) ? fs.readFileSync(path.join(dist, f), 'utf8') : null]));
	const drop = new Set([...list.filter((f) => isStudioFile(f) || DROP_FILES.has(f)), ...studioOnlyBuildFiles(files)]);
	if (!drop.has('studio/index.html')) throw new Error(`${dist}/studio/index.html is missing: the build no longer writes the Studio page, so this script has nothing to drop; check the build`);
	assertEntryDropped(files, drop);
	const problems = keptFileProblems(files, drop);
	if (problems.length) throw new Error(`stage-site-origin: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);

	// Checked first, so a refused build stages nothing that could be uploaded by mistake.
	fs.rmSync(out, { recursive: true, force: true });
	fs.cpSync(dist, out, { recursive: true, filter: (src) => !drop.has(path.relative(dist, src).split(path.sep).join('/')) });
	writeSiteFiles(out);
	// The folders the Studio's files lived in, now empty.
	for (const d of new Set([...drop].filter(isStudioFile).map((f) => (f.startsWith('studio/') ? 'studio' : f.split('/').slice(0, 4).join('/'))))) fs.rmSync(path.join(out, d), { recursive: true, force: true });
	const bytes = [...drop].reduce((n, f) => n + fs.statSync(path.join(dist, f)).size, 0);
	return { dropped: drop.size, built: [...drop].filter((f) => f.startsWith('_astro/')).length, bytes, files: list.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	const at = (name, fallback) => path.resolve(flag(process.argv.slice(2), name, path.join(HERE, fallback)));
	const out = at('--out', '../.site-origin/dist');
	try {
		const r = stage(at('--dist', '../dist'), out);
		console.log(`stage-site-origin: ${r.files} files staged into ${path.relative(process.cwd(), out)}, ${r.dropped} Studio-only files dropped (${r.built} build files, ${(r.bytes / 1024 / 1024).toFixed(1)} MB)`);
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
