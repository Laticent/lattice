// The three real corpora the search bake-off ranks over
// (engineering/decisions/2026-12-12-search-library-bakeoff.md).
//
//   catalog — dist/docs/components.json, the Studio picker's catalog (run `npm run build` first);
//   decks   — every committed deck a person might keep in the Studio vault: exemplars/ (realistic
//             decks by sector), examples/ (feature demos) and the baseline gallery;
//   docs    — the docs site's pages plus each component's reference page, what ⌘K searches.
//
// Every document has the same three text fields, so one field-weight setting serves every library:
// `title` (weight 3), `headings` (2), `body` (1). The catalog keeps its own fields.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { clean } from '../intent-bakeoff/corpus.mjs';

export const FIELDS = ['title', 'headings', 'body'];
export const WEIGHTS = { title: 3, headings: 2, body: 1 };

function walk(dir, keep) {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
		const p = join(dir, e.name);
		if (e.isDirectory()) return walk(p, keep);
		return keep(e.name) ? [p] : [];
	});
}

/** Split YAML front matter off a Markdown file; return its `title:` and the rest. */
function frontMatter(src) {
	const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
	if (!m) return { title: '', rest: src };
	const t = m[1].match(/^title:\s*["']?(.*?)["']?\s*$/m);
	return { title: t ? t[1] : '', rest: src.slice(m[0].length) };
}

function toDoc(id, src, fallbackTitle) {
	const { title, rest } = frontMatter(src);
	const body = rest
		.replace(/^import .*$/gm, ' ')
		.replace(/<\/?[A-Z][^>]*>/g, ' ');
	const heads = [...body.matchAll(/^#{1,3}\s+(.+)$/gm)].map((h) => clean(h[1]));
	return {
		id,
		title: clean(title) || heads[0] || fallbackTitle,
		headings: heads.join(' · '),
		body: clean(body.replace(/^#{1,3}\s+.+$/gm, ' ')),
	};
}

/** The deck corpus as raw files: id, the title the Studio would show (front matter, else the first
 *  heading, else the file name) and the Markdown. studio-decks.mjs feeds these to the shipped code. */
export function deckSources(root) {
	const files = [
		...walk(join(root, 'exemplars'), (f) => f.endsWith('.md') && f !== 'README.md'),
		...walk(join(root, 'examples'), (f) => f.endsWith('.md') && f !== 'README.md'),
		join(root, 'test/integration/baseline-decks/gallery.md'),
	];
	return files.map((f) => {
		const id = relative(root, f).replace(/\.md$/, '').replace('test/integration/baseline-decks/', 'baseline/');
		const text = readFileSync(f, 'utf8');
		const { title, rest } = frontMatter(text);
		const head = rest.match(/^#{1,3}\s+(.+)$/m);
		return { id, title: title || (head ? head[1] : id.split('/').pop()), text };
	});
}

export function deckCorpus(root) {
	return deckSources(root).map(({ id, text }) => toDoc(id, text, id.split('/').pop()));
}

export function docsCorpus(root) {
	const base = join(root, 'docs/src/content/docs');
	const pages = walk(base, (f) => /\.mdx?$/.test(f) && f !== '404.md').map((f) =>
		toDoc(relative(base, f).replace(/\.mdx?$/, ''), readFileSync(f, 'utf8'), ''),
	);
	const comps = walk(join(root, 'lib/components'), (f) => f.endsWith('.docs.md') && !f.startsWith('_')).map((f) => {
		const name = f.split('/').pop().replace('.docs.md', '');
		return toDoc(`component/${name}`, readFileSync(f, 'utf8'), name);
	});
	return [...pages, ...comps];
}

export function catalogCorpus(root) {
	return JSON.parse(readFileSync(join(root, 'dist/docs/components.json'), 'utf8')).components.map((c) => ({
		id: c.name,
		name: c.name,
		tags: (c.tags ?? []).join(' '),
		searchTerms: (c.searchTerms ?? []).join(' '),
		description: c.description ?? '',
		purpose: c.purpose ?? '',
		bucket: c.bucket ?? '',
	}));
}
export const CATALOG_FIELDS = ['name', 'tags', 'searchTerms', 'description', 'purpose', 'bucket'];
export const CATALOG_WEIGHTS = { name: 4, tags: 2.2, searchTerms: 2.2, description: 1, purpose: 1, bucket: 0.5 };
