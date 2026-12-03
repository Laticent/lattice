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
export const PRODUCTION_ORIGIN = 'https://lattice.style';

/**
 * Pages that carry `<meta name="robots" content="noindex">`, as path prefixes with a
 * trailing slash. Each one is a demo, a prototype or a gift card, not a page a stranger
 * should land on from a search: the per-library demo shells (their Learn pages ARE
 * indexed), the throwaway `/proto/` routes, the Vetrina fixtures, and the gift card.
 */
export const NOINDEX_PREFIXES = Object.freeze([
	'/gift/',
	'/offline/',
	'/proto/',
	'/vetrina-exemplars/',
	'/vetrina-tour/',
	// `/libraries/<name>/` is noindex; `/libraries/` and `/libraries/<name>/learn/` are not.
	// A prefix cannot say that, so the pattern below does.
]);

const LIBRARY_DEMO = /^\/libraries\/[^/]+\/$/;

/** True when `pathname` (e.g. `/guides/cli/`) should be listed in the sitemap. */
export function isIndexable(pathname) {
	if (LIBRARY_DEMO.test(pathname)) return false;
	return !NOINDEX_PREFIXES.some((p) => pathname.startsWith(p));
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
		return '# A preview deploy. The real site is https://lattice.style.\nUser-agent: *\nDisallow: /\n';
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
		['/agents/start.md', 'Write a Lattice deck', 'Start here, under 1,500 tokens. The file shape, what a good deck is, the rules, the common layouts and modifiers, how to check and render', { file: true }],
		['/agents/layouts.md', 'Every layout', 'All layouts in one line each, the parts any slide can carry, the deck settings, the inline notation and the common skeletons', { file: true }],
		['/agents/components/README.md', 'Layouts', 'One file per layout: how much it holds, its variants, its skeleton, the mistakes reviewers flag. Read one for each layout you use', { file: true }],
		['/agents/skills/README.md', 'Craft guides', 'Edit or restyle a deck, chart from data, speaker notes, fix lint findings, diagrams, math, import', { file: true }],
		['/agents/render/lattice-render-a-deck.md', 'Render and check', '`npx @laticent/lattice deck.md deck.pdf`, the Studio, and the checker at /agents/review/check.mjs', { file: true }],
		['/agents/paste/lattice-instructions-solo.md', 'For a small model', '19 layouts in one self-contained file, for a 4k-token context', { file: true }],
		['/llms-full.txt', 'The whole authoring contract', 'One file, about 120 KB: start, every layout, the authoring guide, front matter and the LFM spec. For a tool that reads one URL', { file: true }],
	],
	Docs: [
		['/introduction/', 'Introduction', 'What Lattice is and the model behind it'],
		['/getting-started/', 'Getting started', 'Install, write a first deck, render a PDF'],
		['/guides/authoring/', 'Authoring guide', 'How to write a deck: front matter, slides, layouts'],
		['/reference/front-matter/', 'Front matter', 'Every deck-level front-matter key'],
		['/reference/cli/', 'CLI reference', 'The `lattice` command line: render, export, lint'],
		['/guides/themes/', 'Themes', 'Palettes and color modes'],
		['/faq/', 'Questions and answers', 'Where decks are kept, what exports, what the assistant can and cannot do, working together, licenses'],
		['/spec/lfm/', 'LFM specification', 'The Lattice Flavored Markdown specification'],
	],
	Optional: [
		['/components/', 'Full component reference', 'Every layout in one very large file (hundreds of KB). Prefer one file per layout above'],
		// A card-grid catalog, not an article, so it has no .md copy: linked as the page.
		['/features/', 'Features', 'The full capability list', { page: true }],
		['/comparison/', 'Comparison', 'Lattice against AI generators, Office, code engines and design tools'],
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
export const LLMS_FULL_PARTS = Object.freeze(['/agents/start.md', '/agents/layouts.md', '/guides/authoring.md', '/reference/front-matter.md', '/spec/lfm.md']);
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
		'# Lattice: the authoring contract in one file',
		'',
		`> Everything an agent needs to write a Lattice deck, as one Markdown file${version ? `, for engine ${version}` : ''}. The router is ${abs('/llms.txt')}; one file per layout is under ${abs('/agents/components/README.md')}.`,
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
	Object.freeze({ rel: 'help', type: 'text/markdown', href: AGENT_ENTRY, title: 'How an agent writes a Lattice deck' }),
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
 * path plus `.md`. `/components/` is the one page whose twin another step already writes: the
 * whole component reference, from tools/build-docs-portal.js.
 */
export const EXISTING_TWINS = Object.freeze({ '/components/': '/components.md' });

/** `/guides/cli/` → `/guides/cli.md`; `/` → `/index.md`. */
export const twinPath = (route) => EXISTING_TWINS[route] ?? (route === '/' ? '/index.md' : `${route.replace(/\/$/, '')}.md`);

/**
 * The social card a link preview shows for every page (tools/make-og-card.js draws it from the
 * brand lockup and three real engine renders). One card for the site: a per-page card would
 * be 181 images to keep current, for previews that mostly show the title beside it anyway.
 * scripts/check-discovery.mjs reads the PNG's own header, so a re-draw at another size fails.
 */
export const OG_IMAGE = Object.freeze({
	path: '/og/lattice.png',
	width: 1200,
	height: 630,
	alt: 'Lattice: You tell the story. Lattice designs the deck. Beside it, three slides the engine rendered.',
});

export const REPO_URL = 'https://github.com/Laticent/lattice';
export const AGENT_KIT_URL = 'https://github.com/Laticent/lattice/tree/dist-kits/agent';

/**
 * `version` is the engine version the agent pack describes (packages/lattice/package.json). The
 * route passes it in rather than this module importing the manifest, because the landing page's
 * client bundle imports this module too (`AGENT_ENTRY`). Without it, the line is left out.
 *
 * @param {{ site?: URL | string, version?: string }} opts
 */
export function llmsTxt({ site, version }) {
	const abs = (p) => (site ? new URL(p, site).href : p);
	const out = [
		'# Lattice',
		'',
		'> A slide-deck engine that renders boardroom-ready PDF, PPTX and HTML decks from plain Markdown. Each slide picks a layout with `<!-- @meta{layout=NAME} -->`; a theme supplies the palette. Open source (AGPL-3.0), runs offline.',
		'',
		...(version ? [`The agent pack below describes engine ${version}.`, ''] : []),
		'To write a deck, read /agents/start.md first, then /agents/layouts.md or the file for each layout you use. Everything an agent needs is on this domain, in plain Markdown.',
		'',
		`Source: ${REPO_URL}. The same agent pack is mirrored to ${AGENT_KIT_URL} for products that take uploaded files.`,
		'',
		'Every docs, component and catalog page also has a plain-Markdown copy at its own path plus `.md` (`/guides/cli/` → `/guides/cli.md`), linked from the page as `<link rel="alternate" type="text/markdown">`. The Docs links below point at those copies.',
		'',
	];
	for (const [section, links] of Object.entries(LLMS_LINKS)) {
		out.push(`## ${section}`, '');
		for (const [p, title, note, opts] of links) out.push(`- [${title}](${abs(p.endsWith('/') && !opts?.page && !opts?.file ? twinPath(p) : p)}): ${note}`);
		out.push('');
	}
	return out.join('\n');
}
