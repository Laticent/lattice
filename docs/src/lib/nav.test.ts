// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { appsNav, catalogNav, contentNav, findableNav, isCurrent, librariesNav, pluginsNav, primaryNav, specsNav } from './nav.mjs';

// The site's primary navigation is ONE source of truth (nav.mjs) that every
// surface renders from: the desktop bar + mobile Sheet (SiteHeader/NavActions),
// the ⌘K palette (CommandMenu), and the Starlight mobile sidebar (Sidebar).
// These tests pin the parts of that model that are a PRODUCT decision rather
// than an implementation detail, so a future edit can't quietly undo them:
//
//   • the Studio leads — it is the front door (2026-07-03-studio-succession.md
//     §6 P4, "nav demotion"), and "first link" must mean the same thing in the
//     flat list every non-desktop surface renders;
//   • the Studio keeps its honest "Preview" badge while it is still a preview;
//   • the frozen Drawing Board and Workbench appear in NO nav surface;
//   • the menus carry two catalog links (Libraries, Plugins), never the individual
//     entries, and each entry matches its catalog file (src/content/catalog/).

const BASE = '/feybon/';
const url = (p: string) => `${BASE}${p}`;
const labels = (items: { label: string }[]) => items.map((l) => l.label);

describe('nav model', () => {
	it('leads with the Studio, then the Playground', () => {
		expect(labels(appsNav(url))).toEqual(['Studio', 'Playground']);
	});

	it('puts the apps first in the flat list every surface renders', () => {
		expect(labels(primaryNav(url)).slice(0, 2)).toEqual(['Studio', 'Playground']);
	});

	it('keeps the Studio honest with a Preview badge', () => {
		const studio = appsNav(url).find((l) => l.label === 'Studio');
		expect(studio?.badge).toBe('Preview');
	});

	it('links the Studio on its own origin, never a feybon.com page', () => {
		const studio = appsNav(url).find((l) => l.label === 'Studio');
		expect(studio?.href).toBe('https://feybon.studio/');
	});

	it('lists no frozen surface anywhere in the nav', () => {
		// primaryNav is the union of every family, so this covers the desktop bar,
		// the Sheet, the palette, and the Starlight sidebar in one assertion.
		const all = JSON.stringify(primaryNav(url));
		expect(all).not.toMatch(/drawing-board|Drawing Board/i);
		expect(all).not.toMatch(/workbench/i);
	});

	it('covers every family in the flat list, with no duplicates', () => {
		const flat = labels(primaryNav(url));
		const families = [...labels(appsNav(url)), ...labels(contentNav(url)), ...labels(catalogNav(url))];
		expect(flat).toEqual(families);
		expect(new Set(flat).size).toBe(flat.length);
	});

	it('marks a section current from any page inside it', () => {
		const docs = contentNav(url).find((l) => l.label === 'Docs');
		if (!docs) throw new Error('the Docs entry vanished from contentNav');
		expect(isCurrent(docs, '/feybon/guides/authoring/', BASE)).toBe(true);
		expect(isCurrent(docs, '/feybon/studio/', BASE)).toBe(false);
	});

	it('marks one section, by the first segment after the base, never a segment deeper in', () => {
		const current = (path: string) => [...contentNav(url), ...catalogNav(url)].filter((l) => isCurrent(l, path, BASE)).map((l) => l.label);
		// A Craft page about layouts is a docs page; a comparison layout is a layout.
		expect(current('/feybon/craft/components/build-a-component/')).toEqual(['Docs']);
		expect(current('/feybon/layouts/comparison/verdict-grid/')).toEqual(['Layouts']);
		expect(current('/feybon/comparison/')).toEqual(['Comparison']);
		expect(current('/feybon/')).toEqual([]);
		// The same rule holds at the root base the site deploys under.
		const docs = contentNav(url).find((l) => l.label === 'Docs');
		expect(docs && isCurrent(docs, '/typography/', '/')).toBe(true);
	});

	it('lights Docs from every top-level folder and page of the docs collection', () => {
		const docs = contentNav(url).find((l) => l.label === 'Docs');
		if (!docs) throw new Error('the Docs entry vanished from contentNav');
		const root = resolve(dirname(fileURLToPath(import.meta.url)), '../content/docs');
		const sections = readdirSync(root)
			.map((f) => f.replace(/\.mdx?$/, ''))
			.filter((f) => f !== '404');
		expect(sections.length).toBeGreaterThan(10);
		for (const s of sections) expect(isCurrent(docs, `/feybon/${s}/`, BASE), `/${s}/ should mark Docs`).toBe(true);
	});

	it('lists every workspace library, Battuta, Ordito, Lastra, Segno Languages and Cartiglio included, and FTT under Specs', () => {
		expect(labels(librariesNav(url))).toEqual(['Suono', 'Cadenza', 'Vetrina', 'Lente', 'Trama', 'Segno', 'Calco', 'Tavola', 'Fuoco', 'Mosaico', 'Veduta', 'Fluido', 'Filo', 'Squadra', 'Battuta', 'Ordito', 'Lastra', 'Segno Languages', 'Cartiglio']);
		expect(labels(specsNav(url))).toEqual(['FFM 1.0', 'Diagnostic Protocol', 'FTT 1.0']);
		for (const s of specsNav(url)) expect(s.href).toMatch(/\/spec\/[a-z]+\/$/);
	});

	it('keeps the menus to two catalog links, and the individual entries to search', () => {
		expect(labels(catalogNav(url))).toEqual(['Libraries', 'Plugins']);
		// No menu lists a library or a plugin by name — the hubs introduce them.
		for (const l of primaryNav(url)) expect(l).not.toHaveProperty('searchOnly');
		// …but the ⌘K palette finds every one of them once the visitor types.
		const findable = findableNav(url);
		for (const l of [...librariesNav(url), ...pluginsNav(url)]) {
			expect(findable).toContainEqual(l);
			expect(l.searchOnly).toBe(true);
		}
	});

	it('lights Libraries or Plugins from any page inside its hub', () => {
		const [libs, plugins] = catalogNav(url);
		expect(isCurrent(libs, '/feybon/libraries/', BASE)).toBe(true);
		expect(isCurrent(libs, '/feybon/libraries/trama/learn/', BASE)).toBe(true);
		expect(isCurrent(plugins, '/feybon/plugins/math/', BASE)).toBe(true);
		expect(isCurrent(libs, '/feybon/studio/', BASE)).toBe(false);
	});

	it('matches every library and plugin to its catalog file, in the hub order', () => {
		// The hubs and the Learn pages are built from src/content/catalog/<kind>/<slug>.md. A nav
		// entry with no file would link to a 404; a file with no nav entry would be unfindable.
		const catalog = resolve(dirname(fileURLToPath(import.meta.url)), '../content/catalog');
		const ordered = (kind: string) =>
			readdirSync(join(catalog, kind))
				.filter((f) => f.endsWith('.md'))
				.map((f) => ({ slug: f.slice(0, -3), order: Number(/^order:\s*(\d+)/m.exec(readFileSync(join(catalog, kind, f), 'utf8'))?.[1]) }))
				.sort((a, b) => a.order - b.order)
				.map((e) => e.slug);
		const slugOf = (href: string) => href.split('/').filter(Boolean).pop();
		expect(librariesNav(url).map((l) => slugOf(l.href))).toEqual(ordered('libraries'));
		expect(pluginsNav(url).map((l) => slugOf(l.href))).toEqual(ordered('plugins'));
	});

	it('lists exactly the workspace libraries in the root package.json, by package name', () => {
		// The drift that left FTT and Tavola off the site for weeks: a library joined `workspaces`
		// and nothing asked the nav to list it. Each workspace's own package.json names the package.
		const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
		const workspaces: string[] = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).workspaces;
		// A `private` package is not published, so it has no page.
		// The engine is a workspace too (packages/feybon, its publish folder), but it is the product, not a library page.
		// So are the names that release with it in one Changesets `fixed` group (the unscoped `feybon` and `faybon`,
		// owner 2026-12-27): the same CLI at the same version, not libraries.
		const fixed: string[][] = JSON.parse(readFileSync(join(root, '.changeset', 'config.json'), 'utf8')).fixed ?? [];
		const product = new Set(fixed.find((group) => group.includes('@laticent/feybon')) ?? ['@laticent/feybon']);
		const published = workspaces
			.map((dir) => JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')))
			.filter((p) => !p.private && !product.has(p.name))
			.map((p) => p.name);
		// Published but WITHOUT a page yet. @laticent/feybon depends on each, so each publishes for a
		// clean `npm i @laticent/feybon` (owner ruling 2026-11-22, first-npm-release §9). Every
		// published library is official and gets a page (ruling 2026-11-23), so this list only shrinks:
		// a library leaves it in the PR that adds its page. Each entry must be a published engine
		// dependency, so it cannot outlive its package.
		const unlisted: string[] = [];
		for (const name of unlisted) expect(published, `${name} is in \`unlisted\` but is not a published workspace`).toContain(name);
		const engineDeps = Object.keys(JSON.parse(readFileSync(join(root, 'packages', 'feybon', 'package.json'), 'utf8')).dependencies ?? {});
		for (const name of unlisted) expect(engineDeps, `${name} is in \`unlisted\` but @laticent/feybon does not depend on it`).toContain(name);
		// A spec's reference implementation counts: @laticent/battuta is listed under Specs (spec audit §8.5).
		const listed = new Set([...librariesNav(url), ...specsNav(url)].map((l) => l.pkg).filter((p) => p !== '@laticent/feybon'));
		expect([...listed].sort()).toEqual(published.filter((p) => !unlisted.includes(p)).sort());
	});

	it('points every library at its own demo page, which marks it current', () => {
		for (const l of librariesNav(url)) {
			// The label in lower case, words joined by a hyphen: "Segno Languages" lives at segno-languages/.
			const slug = l.label.toLowerCase().replaceAll(' ', '-');
			expect(l.href).toBe(url(`libraries/${slug}/`));
			expect(isCurrent(l, `/feybon/libraries/${slug}/`, BASE)).toBe(true);
			expect(isCurrent(l, `/feybon/libraries/${slug}/learn/`, BASE)).toBe(true);
		}
	});
});
