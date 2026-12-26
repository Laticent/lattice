// The site's primary navigation — ONE source of truth.
//
// Every surface renders from this model through the single shared
// <SiteHeader> (src/components/site/SiteHeader.astro) + its <NavActions>
// island, plus the Starlight mobile sidebar (Sidebar.astro). Nothing
// re-declares the nav inline anymore, so it can't drift across pages.
//
// Taxonomy: three families besides Home (the logo) and GitHub —
//   • apps     — the interactive surfaces you OPEN: the Studio first, then the
//                Playground. Inline on desktop, ahead of the content links,
//                because the Studio is the product's front door (the
//                succession doc's P4 "nav demotion" slice). They used to sit
//                behind a "Tools" disclosure alongside the Drawing Board and
//                the Workbench; that disclosure is gone — one hop, not two.
//   • content  — Docs (the whole learning track), Layouts (the reference),
//                Features, Comparison. Always inline on desktop.
//   • catalog  — Libraries and Plugins: two plain links to the two hubs, which
//                introduce every library and plugin. The menus never list the
//                individual entries (that is what the hubs are for); the ⌘K
//                palette finds them by name.

// The Drawing Board and the Workbench are GONE — the Studio succeeded both and
// their routes were deleted (2026-07-03-studio-succession.md P5), and their old addresses
// retired with feybon.com/studio/ (src/lib/discovery.mjs RETIRED_ROUTES). Do not re-add them here.
//
// `match` lists the path segments that mark an item "current" (aria-current).
// Docs is a SECTION: any of its pages light up the single Docs entry. Callers
// pass their base-aware `url()` helper and compute current from the request
// pathname via `isCurrent` below.

import { STUDIO_URL } from './studio-home.mjs';

export const GITHUB_URL = 'https://github.com/Laticent/feybon';

// The inline content destinations — visible directly in the desktop bar.
export function contentNav(url) {
	return [
		{
			label: 'Docs',
			href: url('overview/'),
			// Every top-level entry under src/content/docs/ (nav.test.ts holds the list to the folder).
			match: ['overview', 'introduction', 'principles', 'pentimento', 'story', 'getting-started', 'guides', 'craft', 'typography', 'model', 'spec', 'reference', 'faq', 'privacy', 'trust'],
			desc: 'Guides, the model, the FFM spec',
		},
		{ label: 'Layouts', href: url('layouts/'), match: ['layouts'], desc: 'Every layout, live' },
		{ label: 'Features', href: url('features/'), match: ['features'], desc: 'What the engine does' },
		{ label: 'Comparison', href: url('comparison/'), match: ['comparison'], desc: 'Feybon vs the field' },
	];
}

// The interactive apps — inline on desktop, ahead of the content links, and
// listed first inside the mobile menu and the command palette. Order is the
// message: the Studio is the whole loop, the Playground is the quick try.
export function appsNav(url) {
	return [
		{
			label: 'Studio',
			// The Studio lives on its own origin (src/lib/studio-home.mjs); feybon.com never serves it.
			href: STUDIO_URL,
			match: [],
			desc: 'Write, review, present — in the browser',
			// A preview surface. The optional `badge` rides through every nav
			// surface via the shared renderers; it stays until the Studio drops
			// the preview label of its own accord, not because it got promoted.
			badge: 'Preview',
		},
		{ label: 'Playground', href: url('playground/'), match: ['playground'], desc: 'Paste Markdown, see it render' },
	];
}

// The CATALOG — two hubs, one link each. Every surface that lists destinations (the desktop
// bar, the mobile Sheet, the Starlight mobile sidebar) shows these two and NOT the individual
// libraries and plugins: the hub is the one place that introduces them, so the menus stay
// short (src/pages/libraries/, src/pages/plugins/). The individual entries below are still
// one ⌘K query away (`searchOnly`) and drawn as cards on the home page.
export function catalogNav(url) {
	return [
		{ label: 'Libraries', href: url('libraries/'), match: ['libraries'], desc: 'The parts Feybon is built from' },
		{ label: 'Plugins', href: url('plugins/'), match: ['plugins'], desc: 'New syntax for any slide' },
	];
}

// The framework-free sibling LIBRARIES — every workspace library in the root package.json, each
// published to npm as `pkg` (engineering/decisions/2026-10-08-library-audit.md). Each has a demo
// at /libraries/<slug>/ and a Learn page beside it; the hub and both pages are built from
// src/content/catalog/libraries/<slug>.md, in the same order as this list (nav.test.ts holds
// both lines). Battuta is listed here and FTT under specsNav: the format comes first, and Battuta
// (@laticent/battuta) is its reference implementation (spec audit §8.5), and every published library joins the family
// (owner ruling 2026-11-23, first-npm-release §9). nav.test.ts fails when a workspace package is
// missing from both lists, which is how FTT and Tavola once went unlisted. Anima is internal (no
// package, no build), so it is not listed. Every published library has a page, so nav.test.ts's
// `unlisted` is empty. The slug is the label in lower case unless an entry names it: a two-word
// label ("Segno Languages") needs one.
const lib = (url, label, pkg, desc, slug = label.toLowerCase()) => {
	return { label, href: url(`libraries/${slug}/`), match: [`libraries/${slug}`], pkg, desc, searchOnly: true };
};
export function librariesNav(url) {
	return [
		lib(url, 'Suono', '@laticent/suono', 'Smooth, interruptible audio playback'),
		lib(url, 'Cadenza', '@laticent/cadenza', 'Captions that light up word by word'),
		lib(url, 'Vetrina', '@laticent/vetrina', 'Product tours that drive your real app'),
		lib(url, 'Lente', '@laticent/lente', 'A view for every reader, each approved'),
		lib(url, 'Trama', '@laticent/trama', 'Diagrams with lines that never collide'),
		lib(url, 'Segno', '@laticent/segno', 'Typed text into typed data, safely'),
		lib(url, 'Calco', '@laticent/calco', 'Web slides to editable PowerPoint'),
		lib(url, 'Tavola', '@laticent/tavola', 'Edit together from a link, no server'),
		lib(url, 'Fuoco', '@laticent/fuoco', 'Every view of a document on one focus'),
		lib(url, 'Mosaico', '@laticent/mosaico', 'Pictures of any shape, packed exactly'),
		lib(url, 'Veduta', '@laticent/veduta', 'Long lists that stay fast, because only what you see exists'),
		lib(url, 'Fluido', '@laticent/fluido', 'Content that fits any box, and breaks only where it may'),
		lib(url, 'Filo', '@laticent/filo', 'One undo history for every way a document changes'),
		lib(url, 'Squadra', '@laticent/squadra', 'Lint and fix text, with rules that have to prove they work'),
		lib(url, 'Battuta', '@laticent/battuta', 'When each word of a narration is spoken'),
		lib(url, 'Ordito', '@laticent/ordito', 'HTML read as a string, ended where a browser would'),
		lib(url, 'Lastra', '@laticent/lastra', 'Read, clean, resize and re-encode a picture'),
		lib(url, 'Segno Languages', '@laticent/segno-languages', "A deck's structure, read again only where it changed", 'segno-languages'),
		lib(url, 'Cartiglio', '@laticent/cartiglio', 'Labels set into a picture, placed where they are true'),
	];
}

// The author-facing PLUGINS (lib/plugins/<name>/), each with a live demo at /plugins/<slug>/
// and a Learn page beside it, built from src/content/catalog/plugins/<slug>.md. Two shipped
// plugins are deliberately absent: chart-family is plumbing no author names, and anima's scene
// format is not settled yet — the Plugins hub explains both under "Under the hood".
const plugin = (url, label, slug, desc) => ({ label, href: url(`plugins/${slug}/`), match: [`plugins/${slug}`], desc, searchOnly: true });
export function pluginsNav(url) {
	return [
		plugin(url, 'Math', 'math', 'TeX equations on any slide'),
		plugin(url, 'Mermaid', 'mermaid', 'Diagrams from a text fence'),
		plugin(url, 'Sparks', 'sparks', 'A chart the size of a word'),
		plugin(url, 'Pills', 'pills', 'A label set inside your sentence'),
		plugin(url, 'Checks', 'checks', 'Six answers, drawn the same everywhere'),
		plugin(url, 'Icons', 'icons', 'Drawn icons, written in a word'),
		plugin(url, 'Avatars', 'avatars', 'A face for every name'),
		plugin(url, 'Function plots', 'function-plot', 'Graphs of y = f(x)'),
		plugin(url, 'Code', 'code', 'Highlighted code in any language'),
		plugin(url, 'Video', 'video', 'A clip drawn as a poster that links to it'),
		plugin(url, 'Images', 'image', 'A picture the slide places and the deck frames'),
	];
}

// The public SPECS published on the site (spec/*.md, projected by tools/build-spec-docs.js), drawn
// as the home page's Specs group. `pkg` is each spec's reference implementation, so the workspace
// check in nav.test.ts counts @laticent/battuta here. A spec still in draft (FPM) is not
// listed until it is ratified and published.
export function specsNav(url) {
	return [
		{ label: 'FFM 1.0', href: url('spec/ffm/'), match: ['spec/ffm'], pkg: '@laticent/feybon', desc: 'The Markdown dialect decks are written in', cta: 'Read the spec' },
		{ label: 'Diagnostic Protocol', href: url('spec/diagnostics/'), match: ['spec/diagnostics'], pkg: '@laticent/feybon', desc: 'Findings and fixes a linter reports', cta: 'Read the spec' },
		{ label: 'FTT 1.0', href: url('spec/ftt/'), match: ['spec/ftt'], pkg: '@laticent/battuta', desc: 'When each word of a narration is spoken', cta: 'Read the spec' },
	];
}

// The flat ordered list (Studio · Playground · Docs · Layouts · Features ·
// Comparison · Libraries · Plugins), kept for surfaces that present one undivided
// menu — the Starlight mobile sidebar, the mobile Sheet and the command palette.
// The apps lead here too, so "first link" means the same thing on every
// surface, not just the desktop bar.
export function primaryNav(url) {
	return [...appsNav(url), ...contentNav(url), ...catalogNav(url)];
}

// What the ⌘K palette can reach: the primary nav, plus every library and plugin. Those carry
// `searchOnly`, so the palette lists them only once the visitor types a query — an empty
// palette shows the same short list as the menus.
export function findableNav(url) {
	return [...primaryNav(url), ...librariesNav(url), ...pluginsNav(url)];
}

// True when the current request path falls inside an item's section, so the
// same logic drives "you are here" on every surface (docs pages light up Docs).
// A `match` entry is a path PREFIX after the deploy base (`guides`, or
// `libraries/suono`), never a segment anywhere in the path: `/craft/components/…`
// is Docs, not Layouts, and `/layouts/comparison/…` is Layouts, not
// Comparison.
export function isCurrent(item, pathname, base = '/') {
	const root = base.endsWith('/') ? base : `${base}/`;
	const rest = `${pathname.startsWith(root) ? pathname.slice(root.length) : pathname.replace(/^\/+/, '')}/`;
	return item.match.some((m) => rest.startsWith(`${m}/`));
}
