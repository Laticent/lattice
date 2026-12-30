// One source for what the docs site tells crawlers and agents about itself (issue #3207).
//
// Three consumers read this file, and they must agree:
//   - `astro.config.mjs` passes `isIndexable` to the sitemap as its filter, so a page the
//     site asks search engines NOT to index is never also listed for them to index;
//   - `src/pages/robots.txt.ts` and `src/pages/llms.txt.ts` build their text from it;
//   - `scripts/check-discovery.mjs` reads the built `dist/` after `astro build` and fails
//     when a page's `<meta name="robots" content="noindex">` and this list disagree, in
//     either direction. That is what stops the list from rotting: a new noindex page that
//     nobody adds here fails the build rather than shipping a mixed signal.
//
// Kept pure (no `import.meta`, no fs) so the Astro config, the endpoints and a plain Node
// script can all import it.

/** The production origin. Matches the `site` fallback in astro.config.mjs. */
export const PRODUCTION_ORIGIN = 'https://feybon.com';

/**
 * Pages that carry `<meta name="robots" content="noindex">`, as path prefixes with a
 * trailing slash. Each one is a demo, a prototype or a gift card, not a page a stranger
 * should land on from a search: the per-library demo shells (their Learn pages ARE
 * indexed), the throwaway `/proto/` routes, the Vetrina fixtures, and the gift card.
 */
export const NOINDEX_PREFIXES = Object.freeze([
	'/gift/',
	// Where Buttondown sends a reader back after the email form and after the confirm link (lib/newsletter.mjs).
	'/news/check-your-inbox/',
	'/news/confirmed/',
	'/offline/',
	'/proto/',
	'/vetrina-exemplars/',
	'/vetrina-tour/',
	// `/libraries/<name>/` is noindex; `/libraries/` and `/libraries/<name>/learn/` are not.
	// A prefix cannot say that, so the pattern below does.
]);

const LIBRARY_DEMO = /^\/libraries\/[^/]+\/$/;

/**
 * Pages feybon.com once published and now answers with a plain 404, on purpose: no redirect stub, no forward. The
 * Studio lives on its own origin, https://feybon.studio, and the owner ruled out any Studio address on feybon.com
 * (2026-12-26: "it can't be a thing. no forwarding"). `/studio/` is still BUILT, because feybon.studio serves that
 * page at its root (scripts/stage-studio-origin.mjs), but feybon.com's deploy drops it (scripts/stage-site-origin.mjs),
 * so it is never indexable here. `/drawing-board/` and `/workbench/` forwarded to `/studio/` and retire with it.
 */
export const RETIRED_ROUTES = Object.freeze(['/studio/', '/drawing-board/', '/workbench/']);

/** True when `pathname` (e.g. `/guides/cli/`) should be listed in the sitemap. */
export function isIndexable(pathname) {
	if (LIBRARY_DEMO.test(pathname) || RETIRED_ROUTES.includes(pathname)) return false;
	return !NOINDEX_PREFIXES.some((p) => pathname.startsWith(p));
}

/**
 * Every URL the site once served at another path, old → new. `astro.config.mjs` passes this
 * map to Astro as `redirects`, which writes a stub at each old path that forwards to the new
 * one. GitHub Pages cannot send a real 301, so a stub is the redirect Google gets.
 *
 * A published page never just disappears: a search engine keeps asking for it, and so does
 * every bookmark, and they get a 404 (Search Console counted 14 on 2026-11-29). When a page
 * or a layout is renamed, retired or folded into another, add its old path here, pointing
 * at the page that now covers it. `scripts/check-discovery.mjs` holds the ledger of every
 * page the site has published (`PUBLISHED_ROUTES_FILE`) and fails the build when one is
 * neither built nor listed here, nor deliberately retired (`RETIRED_ROUTES`).
 *
 * Keys have no trailing slash (Astro's form); `movedRouteProblems` compares with one.
 */
/**
 * Every layout page the site served under `/components/` when the catalog moved to `/layouts/`
 * (2026-12-16-vocabulary-rename.md: the per-slide pick took the name layout). A frozen record,
 * bucket → names: a layout added after the move never had a `/components/` page, so it never joins.
 */
const LAYOUT_PAGES_AT_RENAME = Object.freeze({
	anchor: ['closing', 'divider', 'title', 'topic'],
	arrangement: ['columns', 'rows'],
	chart: ['bar', 'bullet', 'ep-curve', 'flowchart', 'funnel', 'gantt', 'heatmap', 'histogram', 'hub-spoke', 'journey', 'kanban', 'line', 'map', 'matrix-grid', 'piechart', 'progress', 'quadrant', 'radar', 'risk-matrix', 'roadmap', 'scatter', 'slope', 'stacked-bar', 'state-chart', 'timeline-list', 'tower', 'waterfall', 'word-cloud'],
	code: ['code', 'compare-code'],
	comparison: ['compare-prose', 'decision', 'matrix-2x2', 'pricing', 'redline', 'split-compare', 'table', 'verdict-grid'],
	connect: ['contact', 'gift-card', 'wifi'],
	diagram: ['diagram'],
	evidence: ['kpi', 'stats'],
	imagery: ['collage', 'image', 'scene', 'video'],
	inventory: ['actors', 'agenda', 'cards-grid', 'cards-stack', 'checklist', 'glossary', 'inventory', 'list-tabular', 'list', 'logo-wall', 'q-and-a', 'team-profile'],
	legal: ['authority-chain', 'citation-card', 'obligation-matrix', 'policy-recommendation', 'regulatory-update', 'statute-stack'],
	math: ['math'],
	progression: ['cycle', 'list-steps'],
	statement: ['big-number', 'content', 'premise', 'quote', 'split-panel'],
});

export const MOVED_ROUTES = Object.freeze({
	// The layout catalog moved from /components/ to /layouts/ (2026-12-16-vocabulary-rename.md).
	'/components': '/layouts/',
	...Object.fromEntries(
		Object.entries(LAYOUT_PAGES_AT_RENAME).flatMap(([bucket, names]) => names.map((name) => [`/components/${bucket}/${name}`, `/layouts/${bucket}/${name}/`])),
	),
	// The theme contract became the palette contract (2026-12-16-vocabulary-rename.md): a theme is now
	// the whole look, and the spec covers the colors.
	'/spec/theme': '/spec/palette/',
	// The pane hosts' bucket became `arrangement`, which frees "layout" for the per-slide pick.
	'/components/layout/columns': '/layouts/arrangement/columns/',
	'/components/layout/rows': '/layouts/arrangement/rows/',
	// The Form model moved out of /spec/ into "The model" group: it is the engine's design
	// model, not part of the FFM standard.
	'/spec/form-model': '/model/form-model/',
	// The spec acronyms took an F for Feybon (FFM, FTT). These old addresses stay until the
	// domain moves (S8), which retires them with the rest of the old site.
	'/spec/lfm': '/spec/ffm/',
	'/spec/ltt': '/spec/ftt/',
	'/spec/understanding-lfm': '/spec/understanding-ffm/',
	// The one "Pills and marks" page became the "Status and labels" track.
	'/guides/pills': '/guides/status/',
	// Sparks moved under the Inline elements group, beside marks and pills.
	'/guides/sparks': '/guides/inline/sparks/',
	// The one-page layout reference became the layout catalog.
	'/reference/components': '/layouts/',
	// Each library's demo moved under the Libraries hub, beside its Learn page
	// (src/content/catalog/).
	...Object.fromEntries(
		['suono', 'cadenza', 'vetrina', 'lente', 'trama', 'segno', 'calco', 'tavola', 'fuoco', 'veduta', 'filo', 'squadra', 'battuta', 'ordito', 'lastra', 'segno-languages'].map(
			(name) => [`/${name}`, `/libraries/${name}/`],
		),
	),
	// Two libraries renamed before 1.0.0-rc.1 (#3806): ltt is battuta, markup is ordito.
	'/libraries/ltt': '/libraries/battuta/',
	'/libraries/ltt/learn': '/libraries/battuta/learn/',
	'/libraries/markup': '/libraries/ordito/',
	'/libraries/markup/learn': '/libraries/ordito/learn/',
	// Layouts retired into the layout that now renders them, each named by the change that
	// retired it: the 2026-06-07 consolidation (#80) and split-family decision (#82), featured
	// (#420), cards-wide (#61), compare-table (#2249) and list-criteria (#2367).
	'/components/anchor/subtopic': '/layouts/anchor/divider/',
	'/components/comparison/before-after': '/layouts/comparison/compare-prose/',
	'/components/comparison/compare-table': '/layouts/comparison/table/',
	'/components/imagery/featured': '/layouts/imagery/image/',
	'/components/inventory/cards-side': '/layouts/comparison/compare-prose/',
	'/components/inventory/cards-wide': '/layouts/inventory/cards-stack/',
	'/components/inventory/principles': '/layouts/inventory/list/',
	'/components/inventory/tldr': '/layouts/inventory/list/',
	'/components/progression/list-criteria': '/layouts/inventory/list/',
	'/components/progression/timeline': '/layouts/progression/list-steps/',
	...Object.fromEntries(['split-brief', 'split-list', 'split-metric', 'split-statement'].map((n) => [`/components/statement/${n}`, '/layouts/statement/split-panel/'])),
	'/components/progression/split-steps': '/layouts/statement/split-panel/',
});

/** The ledger of every indexable page the site has published, one route per line (`#` comments). */
export const PUBLISHED_ROUTES_FILE = 'src/lib/published-routes.txt';

const slash = (route) => (route.endsWith('/') ? route : `${route}/`);

/** The routes in the ledger's text, in order; blank lines and `#` comments dropped. */
export function parsePublishedRoutes(text) {
	return text
		.split('\n')
		.map((line) => line.replace(/#.*/, '').trim())
		.filter(Boolean);
}

/**
 * The route a page source file builds, from its path under a source root (`src/pages`,
 * `src/content/docs`, or `public` for a static `index.html`); `null` for a file that builds no
 * page: a dynamic route (`[slug]`), a private file (`_name`), an endpoint (`robots.txt.ts`) or the
 * 404 page, which the build writes as `/404.html`.
 */
export function sourceRoute(rel) {
	if (/\[|(^|\/)_/.test(rel)) return null;
	const m = rel.match(/^(?:(.*)\/)?([^/]+)\.(astro|md|mdx|html)$/);
	if (!m) return null;
	const [, dir, name, ext] = m;
	if (ext === 'html' && name !== 'index') return null;
	if (name === '404' && !dir) return null;
	const parts = [dir, name === 'index' ? '' : name].filter(Boolean);
	return parts.length ? `/${parts.join('/')}/` : '/';
}

/**
 * What is wrong between the ledger, the build and `MOVED_ROUTES`, as messages; empty when
 * they agree.
 *
 * @param {{ ledger: string[], pages: Set<string>, indexable: Set<string>, sources: Set<string>, moved?: Record<string, string>, retired?: readonly string[] }} opts
 *   `pages` is every real page the build wrote (redirect stubs excluded); `indexable` the
 *   subset the sitemap lists; `sources` every route the site's sources would build (page
 *   files, docs content, layout manifests, catalog entries), read before Astro applies the
 *   redirects.
 *
 * Why `sources` and not `pages` for a page at a redirect source: Astro gives the redirect the
 * path and drops the page, silently for a page file and with a warning for a dynamic route,
 * so the built output never shows the clash. Every built page must have a source, which keeps
 * the source list complete: a new kind of page generator fails here until it is taught.
 */
export function movedRouteProblems({ ledger, pages, indexable, sources, moved = MOVED_ROUTES, retired = RETIRED_ROUTES }) {
	const out = [];
	const redirected = new Set(Object.keys(moved).map(slash));
	for (const [from, to] of Object.entries(moved)) {
		if (sources.has(slash(from)))
			out.push(`${from} is in MOVED_ROUTES, but a source still builds a page there, which the redirect replaces without a word; drop the redirect or the page`);
		if (!pages.has(to)) out.push(`${from} redirects to ${to}, which was not built; point it at the page that covers it now`);
	}
	for (const page of pages)
		if (!sources.has(page)) out.push(`${page} was built, but no page source explains it; teach check-discovery.mjs's pageSources, or a redirect could hide that page`);
	const listed = new Set(ledger);
	for (const route of ledger) {
		if (!pages.has(route) && !redirected.has(route) && !retired.includes(route))
			out.push(`${route} was published and is gone; add it to MOVED_ROUTES in src/lib/discovery.mjs, pointing at the page that covers it now`);
	}
	for (const route of indexable) if (!listed.has(route)) out.push(`${route} is a new indexable page missing from ${PUBLISHED_ROUTES_FILE}; run \`npm run routes:record\``);
	for (const source of redirected) if (!listed.has(source)) out.push(`${source} is in MOVED_ROUTES but not in ${PUBLISHED_ROUTES_FILE}; run \`npm run routes:record\``);
	return out;
}

/**
 * The ledger with every missing route added: the leading `#` header as it was, then every route,
 * old and new, one per line in sorted order. Sorted, so two branches that each add a page touch
 * different lines and merge cleanly, where appending would have them both edit the last line.
 * `null` when nothing is missing.
 */
export function recordPublishedRoutes(text, routes) {
	const have = parsePublishedRoutes(text);
	const known = new Set(have);
	if (![...new Set(routes)].some((r) => !known.has(r))) return null;
	const header = text.split('\n').filter((line, i, all) => line.startsWith('#') && all.slice(0, i).every((l) => l.startsWith('#')));
	const all = [...new Set([...have, ...routes])].sort();
	return `${[...header, ...all].join('\n')}\n`;
}

/**
 * The canonical URL for a page, or `undefined` when the build has no `site` (a bare
 * `astro dev` with SITE_URL unset). Absent is better than guessed: a wrong canonical
 * tells a search engine to drop the page in favor of a URL that may not exist.
 */
export function canonicalUrl(site, pathname) {
	return site ? new URL(pathname, site).href : undefined;
}

/**
 * robots.txt. Every crawler, search engines and AI crawlers alike (Googlebot, Bingbot, GPTBot,
 * ClaudeBot, PerplexityBot all read `User-agent: *`), may fetch everything. One exception has
 * its own group: Googlebot and Bingbot (Bing also feeds DuckDuckGo and Yahoo) are kept off the
 * `.md` copies, which exist for agents and would otherwise sit in search results as duplicates
 * of the pages they copy; on GitHub Pages a .md file cannot carry a canonical link or a
 * noindex header. This stops crawling, not linking: a search engine can still list a blocked URL
 * it finds linked, with no snippet. A named group REPLACES the `*` group for that bot, so it
 * repeats the allow.
 *
 * A preview build (`index: false`, per deploy-env.mjs) disallows everything. Today's PR
 * previews do not reach that branch — they are built in GitHub Actions without CF_PAGES —
 * so `public/_headers` sends them `X-Robots-Tag: noindex` instead (Cloudflare reads that
 * file; GitHub Pages, the production host, ignores it).
 */
export function robotsTxt({ site, index }) {
	if (!index) {
		return '# A preview deploy. The real site is https://feybon.com.\nUser-agent: *\nDisallow: /\n';
	}
	const lines = [
		'User-agent: *',
		'Allow: /',
		'',
		'# Search engines index the pages, not their Markdown copies (which are for agents).',
		'User-agent: Googlebot',
		'User-agent: Bingbot',
		'Allow: /',
		'Disallow: /*.md$',
		// The Playground fetches deck samples as .md at run time; a renderer obeys robots for
		// those fetches too. The longer rule wins, so this keeps them reachable.
		'Allow: /playground/v/',
		// Pages name Playground build folders in their embedded JSON (`themeBase`, `bakeBase`:
		// `palettes/`, `newcomer/`, `studio-newcomer/`, `home-bake/`), and Google tries them as links.
		// A folder has no page, so each one is a 404, and every deploy's new hash adds more (Search
		// Console listed 13 on 2026-12-05). This rule matches only a URL that ends in a slash (`$`),
		// so every file inside stays allowed: it is longer than the Allow above, so it wins only
		// there. One kind of folder URL is a real page: `/playground` renders a newcomer's first
		// preview from `newcomer/light/` or `newcomer/dark/`, so the second Allow (longer still)
		// keeps those two crawlable and leaves the bare `newcomer/` blocked.
		'Disallow: /playground/v/*/$',
		'Allow: /playground/v/*/newcomer/*/$',
		'',
	];
	if (site) lines.push(`Sitemap: ${new URL('/sitemap-index.xml', site).href}`, '');
	return lines.join('\n');
}

/**
 * llms.txt (https://llmstxt.org): a short router for an AI agent, not an index of every
 * page. engineering/decisions/2026-09-05-agent-kit-by-destination.md §4 set the shape:
 * "ship it then — as a router of ~2 KB, not an index". Every link below is a page this
 * site builds, and `scripts/check-discovery.mjs` fails the build when one is not.
 */
export const LLMS_LINKS = Object.freeze({
	// The agent pack: tools/build-agent-kit.mjs's dist/agent-kit/, staged at /agents/ by
	// scripts/sync-portal.mjs. Files, not pages, so they are linked as they are
	// (engineering/decisions/2026-11-17-agent-pack.md).
	'Write a deck': [
		['/agents/start.md', 'Write a Feybon deck', 'Start here, under 1,500 tokens. The file shape, what a good deck is, the rules, the common layouts and modifiers, how to check and render', { file: true }],
		['/agents/layouts.md', 'Every layout', 'All layouts in one line each, the parts any slide can carry, the deck settings, the inline notation and the common skeletons', { file: true }],
		['/agents/layouts/README.md', 'Layouts', 'One file per layout: how much it holds, its variants, its skeleton, the mistakes reviewers flag. Read one for each layout you use', { file: true }],
		['/agents/skills/README.md', 'Craft guides', 'Edit or restyle a deck, chart from data, speaker notes, fix lint findings, diagrams, math, import', { file: true }],
		['/agents/render/feybon-render-a-deck.md', 'Render and check', '`npx @laticent/feybon deck.md deck.pdf`, the Studio, and the checker at /agents/review/check.mjs', { file: true }],
		['/agents/paste/feybon-instructions-solo.md', 'For a small model', '19 layouts in one self-contained file, for a 4k-token context', { file: true }],
		['/llms-full.txt', 'The whole authoring contract', 'One file, about 120 KB: start, every layout, the authoring guide, front matter and the FFM spec. For a tool that reads one URL', { file: true }],
	],
	Docs: [
		['/introduction/', 'Introduction', 'What Feybon is and the model behind it'],
		['/getting-started/', 'Getting started', 'Install, write a first deck, render a PDF'],
		['/guides/authoring/', 'Authoring guide', 'How to write a deck: front matter, slides, layouts'],
		['/reference/front-matter/', 'Front matter', 'Every deck-level front-matter key'],
		['/reference/cli/', 'CLI reference', 'The `feybon` command line: render, export, lint'],
		['/guides/themes/', 'Palettes', 'Palettes and color modes'],
		['/faq/', 'Questions and answers', 'Where decks are kept, what exports, what the assistant can and cannot do, working together, licenses'],
		['/spec/ffm/', 'FFM specification', 'The Feybon Flavored Markdown specification'],
	],
	Optional: [
		['/layouts/', 'Full layout reference', 'Every layout in one very large file (hundreds of KB). Prefer one file per layout above'],
		// A card-grid catalog, not an article, so it has no .md copy: linked as the page.
		['/features/', 'Features', 'The full capability list', { page: true }],
		['/comparison/', 'Comparison', 'Feybon against AI generators, Office, code engines and design tools'],
	],
});

/**
 * /llms-full.txt (#3522 E2-S02/S03): the authoring contract in ONE file, for a tool that reads a
 * single URL and follows no links. The owner chose its scope on 2026-12-01: these five files and
 * nothing else, about 120 KB. The 80 per-layout files stay one link each in llms.txt, because all
 * of them together are about 1 MB, the size engineering/decisions/2026-09-05-agent-kit-by-destination.md
 * §4 calls unusable. Each part is a file the build already writes (the agent pack, or a page's
 * Markdown copy), so llms-full.txt repeats no source. scripts/llms-full.mjs writes it after
 * md-twins.mjs; scripts/check-discovery.mjs holds it to `LLMS_FULL_MAX_BYTES`.
 */
export const LLMS_FULL_PARTS = Object.freeze(['/agents/start.md', '/agents/layouts.md', '/guides/authoring.md', '/reference/front-matter.md', '/spec/ffm.md']);
export const LLMS_FULL_MAX_BYTES = 200 * 1024;

/**
 * A part's text with each relative Markdown link made absolute against the part's own URL. The
 * agent pack links its neighbors relatively (`./layouts.md`), and a tool reading /llms-full.txt
 * resolves those against /llms-full.txt, where they 404. Fenced code and inline code are left
 * alone: a link there is an example to copy, not a link.
 */
export function absoluteLinks(text, base) {
	let fence = null;
	return text
		.split('\n')
		.map((line) => {
			const open = line.match(/^\s*(`{3,}|~{3,})/);
			if (fence) {
				if (open && open[1][0] === fence[0] && open[1].length >= fence.length) fence = null;
				return line;
			}
			if (open) {
				fence = open[1];
				return line;
			}
			// Inline code is an example too: only the text between code spans is rewritten.
			return line
				.split(/(`+[^`]*`+)/)
				.map((seg, i) =>
					i % 2
						? seg
						: seg.replace(/\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g, (m, href, title) =>
								/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(href) ? m : `](${new URL(href, base).href}${title})`,
							),
				)
				.join('');
		})
		.join('\n');
}

/** A part as /llms-full.txt carries it: links absolute, trailing whitespace dropped. */
export const llmsFullPart = (path, text, site) => absoluteLinks(text, new URL(path, site ?? PRODUCTION_ORIGIN).href).replace(/\s+$/, '');

/**
 * The text of /llms-full.txt from its parts, in `LLMS_FULL_PARTS` order. Each part opens with a
 * `Source:` line naming its URL, so a reader can cite the file it came from.
 *
 * @param {{ site?: URL | string, version?: string, parts: { path: string, text: string }[] }} opts
 */
export function llmsFullTxt({ site, version, parts }) {
	const abs = (p) => (site ? new URL(p, site).href : p);
	const out = [
		'# Feybon: the authoring contract in one file',
		'',
		`> Everything an agent needs to write a Feybon deck, as one Markdown file${version ? `, for engine ${version}` : ''}. The router is ${abs('/llms.txt')}; one file per layout is under ${abs('/agents/layouts/README.md')}.`,
		'',
		`Parts: ${parts.map((p) => abs(p.path)).join(', ')}.`,
	];
	for (const { path, text } of parts) out.push('', '---', '', `Source: ${abs(path)}`, '', llmsFullPart(path, text, site));
	return `${out.join('\n')}\n`;
}

/**
 * Where an agent starts (#3522 E2-S01). `AGENT_ENTRY` is the target of the homepage's visible
 * anchor (the "I build with code" journey in components/landing/sections.tsx) and the first link llms.txt gives.
 *
 * `DESCRIBEDBY_LINK` names the llms.txt router from EVERY built page, the relation the llms.txt
 * proposal (llmstxt.org) recommends for "the llms.txt that covers this page". scripts/md-twins.mjs
 * writes it into each page's <head> after the build (`withDescribedBy`), because many routes
 * write their own <head> and an Astro integration can inject only scripts; one writer means no
 * route can forget it. `HOME_HEAD_LINKS` are the extra tags only the landing page carries:
 * `help` names the entry. scripts/check-discovery.mjs fails the build when a page lacks the
 * describedby tag, and scripts/home-agent-entry.mjs when the homepage loses its anchor or a
 * tag, or a target was not built.
 */
export const AGENT_ENTRY = '/agents/start.md';
export const DESCRIBEDBY_LINK = Object.freeze({ rel: 'describedby', type: 'text/plain', href: '/llms.txt' });
export const HOME_HEAD_LINKS = Object.freeze([
	Object.freeze({ rel: 'help', type: 'text/markdown', href: AGENT_ENTRY, title: 'How an agent writes a Feybon deck' }),
]);
/** Every head tag the homepage must carry, the site-wide one included. */
export const HOME_AGENT_LINKS = Object.freeze([DESCRIBEDBY_LINK, ...HOME_HEAD_LINKS]);

/** The describedby tag exactly as every page carries it. */
export const DESCRIBEDBY_TAG = `<link rel="${DESCRIBEDBY_LINK.rel}" type="${DESCRIBEDBY_LINK.type}" href="${DESCRIBEDBY_LINK.href}">`;

/** Add DESCRIBEDBY_TAG to a page's <head>, once; a page with no </head> is returned as it was. */
export function withDescribedBy(html) {
	if (!html.includes('</head>')) return html;
	return html.split(DESCRIBEDBY_TAG).join('').replace('</head>', `${DESCRIBEDBY_TAG}</head>`);
}

/**
 * Markdown twins (scripts/md-twins.mjs): every content page has a plain-Markdown copy at its own
 * path plus `.md`. `/layouts/` is the one page whose twin another step already writes: the
 * whole layout reference, from tools/build-docs-portal.js.
 */
export const EXISTING_TWINS = Object.freeze({ '/layouts/': '/layouts.md' });

/** `/guides/cli/` → `/guides/cli.md`; `/` → `/index.md`. */
export const twinPath = (route) => EXISTING_TWINS[route] ?? (route === '/' ? '/index.md' : `${route.replace(/\/$/, '')}.md`);

/**
 * The social card a link preview shows for every page (tools/make-og-card.js draws it from the
 * brand lockup and three real engine renders). One card for the site: a per-page card would
 * be 181 images to keep current, for previews that mostly show the title beside it anyway.
 * scripts/check-discovery.mjs reads the PNG's own header, so a re-draw at another size fails.
 */
export const OG_IMAGE = Object.freeze({
	path: '/og/feybon.png',
	width: 1200,
	height: 630,
	alt: 'Feybon: You tell the story. Feybon designs the deck. Beside it, three slides the engine rendered.',
});

export const REPO_URL = 'https://github.com/Laticent/feybon';
export const AGENT_KIT_URL = 'https://github.com/Laticent/kits/tree/main/ai';

/**
 * `version` is the engine version the agent pack describes (packages/feybon/package.json). The
 * route passes it in rather than this module importing the manifest, because the landing page's
 * client bundle imports this module too (`AGENT_ENTRY`). Without it, the line is left out.
 *
 * @param {{ site?: URL | string, version?: string }} opts
 */
export function llmsTxt({ site, version }) {
	const abs = (p) => (site ? new URL(p, site).href : p);
	const out = [
		'# Feybon',
		'',
		'> A slide-deck engine that renders boardroom-ready PDF, PPTX and HTML decks from plain Markdown. Each slide picks a layout with `<!-- @meta{NAME} -->`; a theme supplies the palette. Open source (AGPL-3.0), runs offline.',
		'',
		...(version ? [`The agent pack below describes engine ${version}.`, ''] : []),
		'To write a deck, read /agents/start.md first, then /agents/layouts.md or the file for each layout you use. Everything an agent needs is on this domain, in plain Markdown.',
		'',
		`Source: ${REPO_URL}. The same agent pack is mirrored to ${AGENT_KIT_URL} for products that take uploaded files.`,
		'',
		'Every docs, layout and catalog page also has a plain-Markdown copy at its own path plus `.md` (`/guides/cli/` → `/guides/cli.md`), linked from the page as `<link rel="alternate" type="text/markdown">`. The Docs links below point at those copies.',
		'',
	];
	for (const [section, links] of Object.entries(LLMS_LINKS)) {
		out.push(`## ${section}`, '');
		for (const [p, title, note, opts] of links) out.push(`- [${title}](${abs(p.endsWith('/') && !opts?.page && !opts?.file ? twinPath(p) : p)}): ${note}`);
		out.push('');
	}
	return out.join('\n');
}
