// The search-engine signals check-discovery.mjs holds on the built HTML, beyond "one of each tag"
// (the 2026-12 SEO audit of feybon.com against Google's SEO Starter Guide):
//   - a page's canonical names the page itself, never another URL (a canonical to /layouts/
//     from a layout page would tell Google to drop the layout page). The one exception is a page
//     that moved to its own origin (/studio/ to feybon.studio, src/lib/studio-home.mjs): its
//     canonical names that home, so search engines keep one Studio URL;
//   - no two indexable pages share a <title> or a meta description (two pages with one snippet
//     read as one page twice);
//   - the homepage carries a schema.org WebSite record, where Google reads the site name;
//   - every layout page is a real <a href> on /layouts/ in the HTML as served, so a crawler
//     reaches it without running a script.
// Pages are parsed with the HTML parser home-agent-entry.mjs uses, so a tag inside a comment,
// a <template> or a script string is not a tag. Each function returns a list of problems, [] when
// the page passes, so a unit test can feed it a page with the signal removed and watch it fail.

import { fromHtml } from 'hast-util-from-html';
import { selectAll } from 'hast-util-select';

const headOf = (html) => fromHtml(html);

/** An element's text: its text nodes, in order. */
const textOf = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(textOf).join(''));

/** The canonical href a page declares, or undefined. */
export function canonicalOf(html) {
	const link = selectAll('link[rel~="canonical"]', headOf(html))[0];
	return link ? String(link.properties.href) : undefined;
}

/** [] when the page's canonical is its own URL (`origin` + `route`), or, for a route in `movedHome`
 *  (route → URL), the home it moved to. */
export function selfCanonicalProblems(html, route, origin, movedHome = {}) {
	const want = Object.hasOwn(movedHome, route) ? movedHome[route] : new URL(route, origin).href;
	const got = canonicalOf(html);
	if (got === undefined) return [`${route} has no canonical link`];
	return got === want ? [] : [`${route} has canonical ${got}; a page's canonical names the page itself (${want})`];
}

/** The <title> text and meta description of a page. */
export function snippetOf(html) {
	const tree = headOf(html);
	const title = selectAll('title', tree)[0];
	const desc = selectAll('meta[name="description"]', tree)[0];
	return { title: title ? textOf(title).trim() : undefined, description: desc ? String(desc.properties.content ?? '').trim() : undefined };
}

/** Problems for every title or description two or more pages share. `pages` maps route → html. */
export function duplicateSnippetProblems(pages) {
	const seen = { title: new Map(), description: new Map() };
	for (const [route, html] of pages) {
		const s = snippetOf(html);
		for (const key of ['title', 'description']) {
			if (!s[key]) continue;
			const list = seen[key].get(s[key]) ?? [];
			list.push(route);
			seen[key].set(s[key], list);
		}
	}
	const problems = [];
	for (const key of ['title', 'description'])
		for (const [value, routes] of seen[key])
			if (routes.length > 1) problems.push(`${routes.join(', ')} share one ${key} ("${value.slice(0, 60)}…"); give each page its own`);
	return problems;
}

/** [] when the homepage carries one schema.org WebSite record with a name and its own URL. */
export function siteSchemaProblems(html, origin) {
	const records = selectAll('script[type="application/ld+json"]', headOf(html)).flatMap((el) => {
		try {
			return [JSON.parse(textOf(el))];
		} catch {
			return [];
		}
	});
	const sites = records.filter((r) => r['@type'] === 'WebSite');
	if (sites.length !== 1) return [`expected one schema.org WebSite record, found ${sites.length} (components/site/SiteSchema.astro)`];
	const [site] = sites;
	const problems = [];
	if (!site.name) problems.push('the WebSite record has no name');
	if (site.url !== new URL('/', origin).href) problems.push(`the WebSite record's url is ${site.url}, want ${new URL('/', origin).href}`);
	return problems;
}

/**
 * [] when the catalog's cards, in <main>, carry a plain <a href> to every layout route. The left
 * nav links each page too; scoping to <main> keeps a card that turned into a click handler from
 * passing on the nav's link. An empty route list is a problem: a check over nothing proves nothing.
 */
export function catalogLinkProblems(html, routes) {
	if (routes.length === 0) return ['found no layout routes to check; the route filter in check-discovery.mjs matched nothing'];
	const hrefs = new Set(selectAll('main a[href]', headOf(html)).map((a) => new URL(String(a.properties.href), 'https://x.invalid').pathname));
	return routes.filter((r) => !hrefs.has(r)).map((r) => `its card on /layouts/ is not a plain <a href="${r}"> in <main>; a card must be a real link`);
}
