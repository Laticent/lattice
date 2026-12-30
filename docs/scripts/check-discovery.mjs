// Discovery gate (#3207) — fails the build when what the site tells crawlers and agents about
// itself contradicts the pages it actually built.
//
// It reads the built dist/ and holds four things true:
//   1. A page says `noindex` exactly when src/lib/discovery.mjs's `isIndexable` says it is
//      not indexable. The sitemap filter reads that same function, so this is what stops a
//      new noindex page from shipping inside the sitemap (and an indexable page from being
//      dropped from it).
//   2. The sitemap lists every indexable page and nothing else: each URL resolves to a built
//      page, and no indexable page is missing. With git history, every URL carries the
//      lastmod src/lib/lastmod.mjs computes; on a shallow checkout, none carries one.
//   3. Every indexable page carries exactly one <title>, description, canonical link,
//      og:title, og:description, og:url, og:image and twitter:card, and the card is a PNG of
//      the size its tags declare.
//   4. robots.txt points at a sitemap that exists, and every link in llms.txt resolves to a
//      built file; llms.txt stays a router (under 4 KB), not an index. llms-full.txt carries
//      every LLMS_FULL_PARTS file whole, in order, and stays under LLMS_FULL_MAX_BYTES.
//   5. Every page (404 included, redirect stubs and playground frames not) names the llms.txt
//      router with exactly one DESCRIBEDBY_TAG, which md-twins.mjs writes. And the homepage's initial HTML carries the agent entry (#3522 E2-S01): one visible anchor
//      to AGENT_ENTRY and each HOME_AGENT_LINKS tag, every target a built file.
//   6. Every layout page's static HTML carries its agent contract (#3522 E2-S06): the
//      capacity, density and venue budgets, each slot's written form and each variant's slot
//      change, as tools/build-layout-docs.js writes them into <name>.docs.md.
//   7. Search signals (search-signals.mjs): each indexable page's canonical names the page itself;
//      no two indexable pages share a <title> or a description; the homepage carries a schema.org
//      WebSite record; /layouts/ links every layout page from its cards (<main>) with a plain <a href>.
//   8. No published page goes missing: every route in src/lib/published-routes.txt is still
//      built, or MOVED_ROUTES forwards it to a page that is. A new indexable page joins the
//      ledger through `npm run routes:record` (this script with `--record`). No page source
//      builds at a redirect's old path, where Astro would drop the page for the stub.
//
// Not checked: redirect stubs (Astro writes them with their own noindex + canonical), the
// 404 page, and the baked playground frames under /playground/v/, which are not routes.
//
// Runs post-`astro build` in the docs `build` script, beside check-studio-shell. Standalone:
// `npm run check:discovery` (needs a built dist/).

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isIndexable, LLMS_FULL_MAX_BYTES, LLMS_FULL_PARTS, LLMS_LINKS, llmsFullPart, MOVED_ROUTES, movedRouteProblems, OG_IMAGE, PUBLISHED_ROUTES_FILE, parsePublishedRoutes, RETIRED_ROUTES, recordPublishedRoutes, sourceRoute } from '../src/lib/discovery.mjs';
import { contentSources, hasHistory, makeLastmod } from '../src/lib/lastmod.mjs';
import { emailPath, listEmails } from '../src/lib/newsletter.mjs';
import { listVersions, releasePath } from '../src/lib/release-notes.mjs';
import { STUDIO_URL } from '../src/lib/studio-home.mjs';
import { layoutContractProblems } from './component-contract.mjs';
import { describedbyProblems, homeAgentEntryProblems } from './home-agent-entry.mjs';
import { canonicalProblems, catalogLinkProblems, duplicateSnippetProblems, selfCanonicalProblems, siteSchemaProblems } from './search-signals.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(HERE, '..', 'dist');
const LLMS_MAX_BYTES = 4096;
// Every entry in discovery.mjs's LLMS_LINKS, so a link the text builder silently drops fails.
const LLMS_MIN_LINKS = Object.values(LLMS_LINKS).flat().length;
const ONE_EACH = [
	['<title>', /<title>/g],
	['meta description', /<meta name="description"/g],
	['canonical link', /<link rel="canonical"/g],
	['og:title', /<meta property="og:title"/g],
	['og:description', /<meta property="og:description"/g],
	['og:url', /<meta property="og:url"/g],
	['og:image', /<meta property="og:image"(?!:)/g],
	['twitter:card', /<meta name="twitter:card"/g],
];

function walk(dir, out = []) {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== '_astro') walk(p, out);
		} else if (entry.name.endsWith('.html')) out.push(p);
	}
	return out;
}

/** dist/a/b/index.html → /a/b/ ; dist/index.html → / */
function routeOf(file) {
	const rel = path.relative(DIST, file).split(path.sep).join('/');
	if (rel === 'index.html') return '/';
	return rel.endsWith('/index.html') ? `/${rel.slice(0, -'index.html'.length)}` : `/${rel}`;
}

const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);

if (!fs.existsSync(DIST)) {
	console.error('check-discovery: no dist/ — run `astro build` first.');
	process.exit(1);
}

/** Check 5, first half: one live llms.txt describedby link (home-agent-entry.mjs). */
function describedbyProblem(route, html) {
	for (const p of describedbyProblems(html)) fail(`${route} ${p}`);
}

// THE HEAD A BROWSER SEES. The HTML parser ends <head> at the first start tag that may not live there (an
// <astro-island>, a <div>) or at the first non-blank text, and everything after it, the <title> and the meta
// description included, goes into <body>. Splitting the file on its literal `</head>` misses that: 97 pages
// shipped their metadata in <body> behind two overlay islands and still passed this gate
// (engineering/decisions/2026-12-19-studio-lighthouse.md §SEO). Returns the head up to where the parser ends it,
// and the tag that ended it early, if any. Script, style, title, noscript and template bodies are skipped whole.
const HEAD_TAGS = new Set(['base', 'basefont', 'bgsound', 'link', 'meta', 'title', 'noscript', 'noframes', 'style', 'script', 'template']);
// Start tags the parser handles without ending the head: a repeated <html> merges its attributes, a second <head> is ignored.
const KEEP_OPEN = new Set(['html', 'head']);
// End tags that do end the head; every other end tag is ignored there.
const CLOSING_END = new Set(['head', 'body', 'html', 'br']);
const RAW_TEXT = new Set(['script', 'style', 'title', 'noscript', 'noframes', 'template', 'textarea']);
// Only these five are whitespace to HTML; JS trim() also strips U+00A0 and others, which the parser treats as text.
const NOT_HTML_SPACE = /[^\t\n\f\r ]/;
const TAG_NAME = /<\/?([a-zA-Z][\w-]*)/y;
// A whole tag at lt, one linear pass (no backtracking regex): { name, end } with end just past its `>`, or null when
// lt starts no tag. A quote right after `=` opens a value that may hold a raw `>` (a description often does).
function scanTag(written, lt) {
	TAG_NAME.lastIndex = lt;
	const m = TAG_NAME.exec(written);
	if (!m) return null;
	let last = '';
	for (let j = TAG_NAME.lastIndex; j < written.length; j++) {
		const c = written[j];
		if (c === '>') return { name: m[1].toLowerCase(), end: j + 1 };
		if ((c === '"' || c === "'") && last === '=') {
			const close = written.indexOf(c, j + 1);
			if (close < 0) return null;
			j = close;
			last = c;
		} else if (!/\s/.test(c)) last = c;
	}
	return null;
}
// Where the head-opening tag ends (quoted attributes included), or 0 for a file with no <head>.
function afterHeadTag(written) {
	const at = written.search(/<head[\s>]/i);
	if (at < 0) return 0;
	return scanTag(written, at)?.end ?? written.indexOf('>', at) + 1;
}

// The index just past a comment, a doctype or a bogus comment (`<!x>`, `<?xml?>`, CDATA) starting at lt, or -1.
function afterIgnored(written, lt) {
	if (written.startsWith('<!--', lt)) {
		const end = written.indexOf('-->', lt);
		return end < 0 ? written.length : end + 3;
	}
	if (written[lt + 1] !== '!' && written[lt + 1] !== '?') return -1;
	const end = written.indexOf('>', lt);
	return end < 0 ? written.length : end + 1;
}

// The index just past a raw-text element's end tag: `</scriptx>` does not close a script.
function afterRawText(written, name, from) {
	const close = new RegExp(`</${name}[\\t\\n\\f\\r />]`, 'ig');
	close.lastIndex = from;
	const hit = close.exec(written);
	return hit ? written.indexOf('>', hit.index) + 1 : written.length;
}

// What a tag at lt does to the head: { end } to read on from end, or { stop, closedBy } where the head ends.
function readTag(written, lt) {
	const tag = scanTag(written, lt);
	// A `<` that starts no tag is text, and text ends the head.
	if (!tag) return { stop: lt, closedBy: `text "${written.slice(lt, lt + 30)}"` };
	const { name, end } = tag;
	if (written[lt + 1] === '/') return CLOSING_END.has(name) ? { stop: lt, closedBy: name === 'head' ? null : `</${name}>` } : { end };
	if (!HEAD_TAGS.has(name) && !KEEP_OPEN.has(name)) return { stop: lt, closedBy: `<${name}>` };
	return { end: RAW_TEXT.has(name) ? afterRawText(written, name, end) : end };
}

// A message's view of text: characters outside printable ASCII show as \uXXXX, so a U+00A0 that ends the head is visible.
const visible = (t) => t.replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

export function headAsParsed(written) {
	let i = afterHeadTag(written);
	while (i < written.length) {
		const lt = written.indexOf('<', i);
		const text = written.slice(i, lt < 0 ? written.length : lt);
		if (NOT_HTML_SPACE.test(text)) return { head: written.slice(0, i), closedBy: `text "${visible(text.replace(/^[\t\n\f\r ]+/, "").slice(0, 30))}"` };
		if (lt < 0) break;
		const skipped = afterIgnored(written, lt);
		const step = skipped >= 0 ? { end: skipped } : readTag(written, lt);
		if (step.stop !== undefined) return { head: written.slice(0, step.stop), closedBy: step.closedBy };
		i = step.end;
	}
	return { head: written, closedBy: null };
}

// Exactly one of each: a missing tag is a gap, and a second one is two pages' worth of
// metadata disagreeing about which is true (a crawler picks one, and not reliably ours).
function oneEach(route, head) {
	for (const [label, re] of ONE_EACH) {
		const n = (head.match(re) || []).length;
		if (n !== 1) fail(`${route} has ${n} ${label} (want exactly 1; use components/site/PageMeta.astro)`);
	}
}

// ── 1 + 3: every route's own signals ─────────────────────────────────────────
const indexable = new Set();
const indexableHtml = new Map();
const pages = new Set();
let checked = 0;
for (const file of walk(DIST)) {
	const route = routeOf(file);
	if (route === '/404.html') describedbyProblem(route, fs.readFileSync(file, 'utf8'));
	if (route === '/404.html' || route.startsWith('/playground/v/')) continue;
	const html = fs.readFileSync(file, 'utf8');
	const written = html.split('</head>')[0];
	if (/<meta http-equiv="refresh"/i.test(written)) continue; // a redirect stub
	checked++;
	pages.add(route);
	describedbyProblem(route, html);
	// The head as a browser parses it, not as the file spells it: see headAsParsed.
	const { head, closedBy } = headAsParsed(written);
	if (closedBy) fail(`${route} has ${closedBy} inside <head>; the HTML parser ends the head there, so the <title>, description, canonical and Open Graph tags after it land in <body>, where crawlers and Lighthouse do not read them. Mount it in <body>.`);
	// A retired route is built only for another origin and never served here (src/lib/discovery.mjs RETIRED_ROUTES):
	// the Studio page, which feybon.studio serves at its root. Its head still holds every tag once, and its canonical
	// names that home; feybon.com's sitemap and noindex rules do not apply to it.
	if (RETIRED_ROUTES.includes(route)) {
		oneEach(route, head);
		if (route === '/studio/') for (const p of canonicalProblems(html, route, STUDIO_URL)) fail(p);
		continue;
	}
	const noindex = /<meta name="robots" content="[^"]*noindex/i.test(head);
	const want = isIndexable(route);
	if (noindex && want) fail(`${route} says noindex, but discovery.mjs lists it as indexable — add it to NOINDEX_PREFIXES or drop the meta`);
	if (!noindex && !want) fail(`${route} is excluded by discovery.mjs but carries no <meta name="robots" content="noindex">`);
	if (!want) continue;
	indexable.add(route);
	indexableHtml.set(route, html);
	oneEach(route, head);
}

// ── 2: the sitemap is exactly the indexable routes ───────────────────────────
const sitemapIndex = path.join(DIST, 'sitemap-index.xml');
const listed = new Set();
let siteOriginFromSitemap;
const REPO_ROOT = path.join(HERE, '..', '..');
const withHistory = hasHistory(REPO_ROOT);
const lastmodFor = makeLastmod(REPO_ROOT);
if (!fs.existsSync(sitemapIndex)) fail('dist/sitemap-index.xml is missing');
else {
	for (const [, loc] of fs.readFileSync(sitemapIndex, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
		siteOriginFromSitemap ??= new URL(loc).origin;
		const part = path.join(DIST, new URL(loc).pathname);
		if (!fs.existsSync(part)) {
			fail(`sitemap-index.xml names ${loc}, which was not built`);
			continue;
		}
		for (const [, entry] of fs.readFileSync(part, 'utf8').matchAll(/<url>(.*?)<\/url>/gs)) {
			const route = new URL(entry.match(/<loc>([^<]+)<\/loc>/)[1]).pathname;
			listed.add(route);
			const lastmod = entry.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
			if (withHistory) {
				const want = lastmodFor(route);
				if (!contentSources(route, REPO_ROOT)) fail(`${route} has no content source in src/lib/lastmod.mjs contentSources — map it`);
				else if (!want) {
					// Mapped, but not committed yet (a new page on a local build): no date is the honest
					// answer, and CI never sees this because it builds commits.
					if (lastmod) fail(`${route} carries lastmod ${lastmod} but its source has no commit`);
					else warnings.push(`${route}: its source has no commit yet, so the sitemap gives it no lastmod`);
				} else if (lastmod !== want) fail(`${route} lastmod is ${lastmod ?? 'missing'}, want ${want}`);
			} else if (lastmod) fail(`${route} carries lastmod ${lastmod} from a shallow checkout, where every date is the latest commit`);
		}
	}
	// Static files under public/ (the offline fallback) are not Astro routes, so the sitemap
	// integration never sees them; `isIndexable` already marks them noindex above.
	for (const route of listed) if (!indexable.has(route)) fail(`sitemap lists ${route}, which is not an indexable built page`);
	for (const route of indexable) if (!listed.has(route)) fail(`${route} is indexable but missing from the sitemap`);
}

// ── the social card: the file every og:image names, at the size the tags declare ────────────
const og = path.join(DIST, OG_IMAGE.path);
if (!fs.existsSync(og)) fail(`${OG_IMAGE.path} is missing (node tools/make-og-card.js)`);
else {
	const png = fs.readFileSync(og);
	const isPng = png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
	const [w, h] = isPng ? [png.readUInt32BE(16), png.readUInt32BE(20)] : [0, 0];
	if (!isPng || w !== OG_IMAGE.width || h !== OG_IMAGE.height)
		fail(`${OG_IMAGE.path} is ${isPng ? `${w}x${h}` : 'not a PNG'}; the tags say ${OG_IMAGE.width}x${OG_IMAGE.height} PNG`);
	if (png.length > 1024 * 1024) fail(`${OG_IMAGE.path} is ${(png.length / 1024).toFixed(0)} KB; keep a link-preview card under 1 MB`);
}

// ── 4: robots.txt and llms.txt ───────────────────────────────────────────────
const robots = path.join(DIST, 'robots.txt');
if (!fs.existsSync(robots)) fail('dist/robots.txt is missing');
else {
	const m = fs.readFileSync(robots, 'utf8').match(/^Sitemap:\s*(\S+)/m);
	// A preview build disallows everything and names no sitemap; that is allowed.
	if (m && !fs.existsSync(path.join(DIST, new URL(m[1]).pathname))) fail(`robots.txt names ${m[1]}, which was not built`);
}

const llms = path.join(DIST, 'llms.txt');
if (!fs.existsSync(llms)) fail('dist/llms.txt is missing');
else {
	const size = fs.statSync(llms).size;
	if (size > LLMS_MAX_BYTES) fail(`llms.txt is ${size} bytes; keep it a router under ${LLMS_MAX_BYTES} (engineering/decisions/2026-09-05-agent-kit-by-destination.md §4)`);
	// Every link as the built file actually writes it: a page twin (`.md`) or a page. A twin's
	// page must be indexable; a dead link fails.
	const text = fs.readFileSync(llms, 'utf8');
	// The site's own origin is whatever the build's sitemap says it is (feybon.com, or a
	// preview host when SITE_URL points elsewhere), not a hard-coded name.
	const siteOrigin = siteOriginFromSitemap ?? 'https://feybon.com';
	const links = [...text.matchAll(/\]\(([^)]+)\)/g)].map(([, href]) => href).filter((href) => !/^https?:/.test(href) || new URL(href).origin === siteOrigin);
	if (links.length < LLMS_MIN_LINKS) fail(`llms.txt has ${links.length} site links; expected at least ${LLMS_MIN_LINKS}`);
	for (const href of links) {
		const p = new URL(href, siteOrigin).pathname;
		const target = p.endsWith('/') ? path.join(DIST, p, 'index.html') : path.join(DIST, p);
		if (!fs.existsSync(target)) fail(`llms.txt links ${p}, which was not built`);
		// The agent pack (/agents/) is files staged from dist/agent-kit/, not pages with copies.
		if (p.startsWith('/agents/')) continue;
		const page = p.endsWith('.md') ? (p === '/layouts.md' ? '/layouts/' : `${p.slice(0, -3)}/`) : p;
		if (page.endsWith('/') && !indexable.has(page)) fail(`llms.txt links ${p}, whose page ${page} is not indexable`);
	}
}

const llmsFull = path.join(DIST, 'llms-full.txt');
if (!fs.existsSync(llmsFull)) fail('dist/llms-full.txt is missing (scripts/llms-full.mjs)');
else {
	const full = fs.readFileSync(llmsFull, 'utf8');
	const size = Buffer.byteLength(full);
	if (size > LLMS_FULL_MAX_BYTES) fail(`llms-full.txt is ${size} bytes; the owner scoped it to the authoring contract, under ${LLMS_FULL_MAX_BYTES} (src/lib/discovery.mjs LLMS_FULL_PARTS)`);
	// Each part whole and in order, as llmsFullPart writes it: a stale, truncated or empty copy fails.
	const siteOrigin = siteOriginFromSitemap ?? 'https://feybon.com';
	let from = 0;
	for (const p of LLMS_FULL_PARTS) {
		const file = path.join(DIST, p);
		const part = fs.existsSync(file) ? llmsFullPart(p, fs.readFileSync(file, 'utf8'), siteOrigin) : '';
		const at = part ? full.indexOf(part, from) : -1;
		if (at < 0) fail(`llms-full.txt does not carry ${p} whole, after the parts before it`);
		else from = at + part.length;
	}
	// Every link to this site resolves to a built file, as a tool reading this one URL follows it.
	for (const [, href] of full.matchAll(/\]\((https?:\/\/[^)\s]+)/g)) {
		const u = new URL(href);
		if (u.origin !== siteOrigin) continue;
		const p = decodeURIComponent(u.pathname);
		const target = p.endsWith('/') ? path.join(DIST, p, 'index.html') : path.join(DIST, p);
		if (!fs.existsSync(target)) fail(`llms-full.txt links ${p}, which was not built`);
	}
}

// ── 5: the homepage's agent entry, in the HTML as served (no script runs here) ─────────────
// `homeAgentEntryProblems` reads a string so the unit test can feed it a page with the anchor
// or a tag removed and watch it fail.
const home = path.join(DIST, 'index.html');
if (fs.existsSync(home)) {
	for (const problem of homeAgentEntryProblems(fs.readFileSync(home, 'utf8'), (p) => fs.existsSync(path.join(DIST, p)))) fail(`index.html: ${problem}`);
} else fail('dist/index.html is missing');

// ── 6: each layout page's agent contract, in the HTML as served ────────────────────────
// The same generator the page reads, so the check and the page cannot drift apart.
{
	const require = createRequire(import.meta.url);
	const REPO = path.join(HERE, '..', '..');
	const { loadAll, manifestBucket } = require(path.join(REPO, 'lib/layouts/index.js'));
	const { agentContractFacts } = require(path.join(REPO, 'tools/build-layout-docs.js'));
	for (const m of loadAll()) {
		const route = `layouts/${manifestBucket(m)}/${m.name}/index.html`;
		const file = path.join(DIST, route);
		if (!fs.existsSync(file)) {
			fail(`${route} is missing`);
			continue;
		}
		for (const problem of layoutContractProblems(fs.readFileSync(file, 'utf8'), agentContractFacts(m))) fail(`${route}: ${problem}`);
	}
}

// ── 7: search signals, on the HTML as served ────────────────────────────────────────────
{
	const origin = siteOriginFromSitemap ?? 'https://feybon.com';
	for (const [route, html] of indexableHtml) for (const p of selfCanonicalProblems(html, route, origin)) fail(p);
	for (const p of duplicateSnippetProblems(indexableHtml)) fail(p);
	if (indexableHtml.has('/')) for (const p of siteSchemaProblems(indexableHtml.get('/'), origin)) fail(`index.html: ${p}`);
	const layoutRoutes = [...indexable].filter((r) => /^\/layouts\/[^/]+\/[^/]+\/$/.test(r));
	if (indexableHtml.has('/layouts/')) for (const p of catalogLinkProblems(indexableHtml.get('/layouts/'), layoutRoutes)) fail(p);
	else fail('/layouts/ was not built as an indexable page');
}

// Every route the site's sources build, before Astro applies the redirects (movedRouteProblems
// says why). Four generators: page files and docs content (sourceRoute), a static index.html in
// public/, every layout manifest (components/[bucket]/[name].astro) and every catalog entry
// (libraries/[slug]/learn.astro, plugins/[slug]/index.astro and learn.astro).
function pageSources() {
	const DOCS = path.join(HERE, '..');
	const files = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
	const out = new Set();
	for (const root of ['src/pages', 'src/content/docs', 'public']) {
		const dir = path.join(DOCS, root);
		for (const rel of files(dir)) {
			if (root !== 'public' ? rel.endsWith('.html') : !rel.endsWith('index.html') || rel.startsWith('playground/')) continue;
			const route = sourceRoute(rel);
			if (route) out.add(route);
		}
	}
	const require = createRequire(import.meta.url);
	const { loadAll, manifestBucket } = require(path.join(HERE, '..', '..', 'lib/layouts/index.js'));
	for (const m of loadAll()) out.add(`/layouts/${manifestBucket(m)}/${m.name}/`);
	for (const kind of ['libraries', 'plugins']) {
		for (const file of fs.readdirSync(path.join(DOCS, 'src/content/catalog', kind))) {
			const slug = file.replace(/\.mdx?$/, '');
			out.add(`/${kind}/${slug}/learn/`);
			if (kind === 'plugins') out.add(`/${kind}/${slug}/`);
		}
	}
	// One release page per notes file at the repo root (src/lib/release-notes.mjs).
	for (const version of listVersions(path.join(DOCS, '..', 'release-notes'))) out.add(`/${releasePath(version)}`);
	// One page per newsletter email (src/lib/newsletter.mjs).
	for (const { slug } of listEmails(path.join(DOCS, 'newsletter'))) out.add(`/${emailPath(slug)}`);
	return out;
}

// ── 8: no published page goes missing (src/lib/discovery.mjs MOVED_ROUTES) ─────────────────
// `--record` (npm run routes:record) first appends every new indexable page and redirect source
// to the ledger; the check then runs on the ledger as written.
{
	const file = path.join(HERE, '..', PUBLISHED_ROUTES_FILE);
	let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
	if (process.argv.includes('--record')) {
		const next = recordPublishedRoutes(text, [...indexable, ...Object.keys(MOVED_ROUTES).map((r) => (r.endsWith('/') ? r : `${r}/`))]);
		if (next) {
			fs.writeFileSync(file, next);
			console.log(`check-discovery: recorded ${parsePublishedRoutes(next).length - parsePublishedRoutes(text).length} new route(s) in ${PUBLISHED_ROUTES_FILE}`);
			text = next;
		}
	}
	for (const p of movedRouteProblems({ ledger: parsePublishedRoutes(text), pages, indexable, sources: pageSources() })) fail(p);
}

for (const w of warnings) console.warn(`check-discovery: warning: ${w}`);
if (errors.length) {
	console.error(`check-discovery: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
	process.exit(1);
}
console.log(`check-discovery: ${checked} pages, ${indexable.size} indexable, sitemap and llms.txt agree; lastmod ${withHistory ? 'on every URL' : 'omitted (shallow checkout)'}.`);
