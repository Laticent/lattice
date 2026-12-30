// @vitest-environment node
// The release pages read release-notes/<version>.md at the repo root and keep no copy. These
// tests hold the contract: every notes file gets a page, the newest release drives the footer's
// "What's new", the page never hotlinks GitHub for an image, and every footer carries the link.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compareVersions, latestVersion, listVersions, NOTES_DIR, parseNotes, readNotes, releasePath, renderNotes } from './release-notes.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const docsRoot = resolve(here, '../..');
const repoNotes = resolve(docsRoot, '../release-notes');

function fixture(names: string[]) {
	const dir = mkdtempSync(join(tmpdir(), 'release-notes-'));
	for (const n of names) writeFileSync(join(dir, n), `# Feybon ${n.slice(0, -3)}\n\nBody.\n`);
	return dir;
}

describe('versions', () => {
	it('reads the repo notes folder', () => {
		expect(NOTES_DIR).toBe(repoNotes);
		expect(listVersions()).toContain('1.0.0');
	});

	it('lists every notes file newest first and ignores anything else', () => {
		const dir = fixture(['1.0.0.md', '1.10.0.md', '1.2.0.md', '1.2.0-rc.1.md', 'README.md', 'notes.txt']);
		expect(listVersions(dir)).toEqual(['1.10.0', '1.2.0', '1.2.0-rc.1', '1.0.0']);
	});

	it('opens the newest release from the footer, a pre-release only when there is nothing else', () => {
		expect(latestVersion(fixture(['1.0.0.md', '1.1.0-rc.2.md']))).toBe('1.0.0');
		expect(latestVersion(fixture(['2.0.0-rc.1.md', '2.0.0-rc.10.md']))).toBe('2.0.0-rc.10');
		expect(compareVersions('1.1.0-rc.1', '1.1.0')).toBeGreaterThan(0);
		expect(releasePath('1.0.0')).toBe('releases/1.0.0/');
	});
});

describe('parseNotes', () => {
	it('splits the title from the body and finds the first plain paragraph for the description', () => {
		const n = parseNotes('# Feybon 9.9.9\r\n\r\n**A tagline.**\r\n\r\nWrite [what](https://x.test/) you *mean*.\r\n\r\n## Next\r\n');
		expect(n.title).toBe('Feybon 9.9.9');
		expect(n.body.startsWith('**A tagline.**')).toBe(true);
		expect(n.body).not.toContain('# Feybon');
		expect(n.summary).toBe('Write what you mean.');
	});

	it('reads the 1.0.0 notes as written', () => {
		const n = readNotes('1.0.0');
		const source = readFileSync(join(repoNotes, '1.0.0.md'), 'utf8');
		expect(n.title).toBe(source.match(/^# (.+)$/m)?.[1]);
		expect(n.summary.length).toBeGreaterThan(40);
	});

	it('fails on a file with no title', () => {
		expect(() => parseNotes('No title here.\n')).toThrow(/title/);
	});
});

describe('renderNotes', () => {
	const assets = { 'assets/hero.webp': { src: '/_astro/hero.abc.webp', width: 1700, height: 966 } };
	const url = (p: string) => `/${p}`;
	const tag = (html: string, alt: string) => html.match(new RegExp(`<img[^>]*alt="${alt}"[^>]*>`))?.[0] ?? '';

	it('serves a notes image from the site build, sized, the first one eager', async () => {
		const { html } = await renderNotes(
			'![Hero](https://raw.githubusercontent.com/Laticent/feybon/main/release-notes/assets/hero.webp)\n\n' +
				'![Again](https://raw.githubusercontent.com/Laticent/feybon/v1.0.0/release-notes/assets/hero.webp)\n',
			{ assets, url },
		);
		expect(html).not.toContain('raw.githubusercontent.com');
		const hero = tag(html, 'Hero');
		for (const attr of ['src="/_astro/hero.abc.webp"', 'width="1700"', 'height="966"', 'decoding="async"', 'fetchpriority="high"']) expect(hero).toContain(attr);
		expect(hero).not.toContain('loading=');
		expect(tag(html, 'Again')).toContain('loading="lazy"');
		expect(tag(html, 'Again')).not.toContain('fetchpriority');
	});

	it('fails the build on an image it cannot serve itself', async () => {
		await expect(renderNotes('![x](https://example.com/x.png)\n', { assets, url })).rejects.toThrow(/release-notes/);
		await expect(
			renderNotes('![x](https://raw.githubusercontent.com/Laticent/feybon/main/release-notes/assets/gone.webp)\n', { assets, url }),
		).rejects.toThrow(/gone\.webp/);
	});

	it('keeps feybon.com links on the site and leaves other links alone', async () => {
		const { html } = await renderNotes('[a](https://feybon.com/getting-started/#code) [b](https://github.com/x)\n', { assets, url });
		expect(html).toContain('href="/getting-started/#code"');
		expect(html).toContain('href="https://github.com/x"');
	});

	it('renders the 1.0.0 notes with every heading and no GitHub image', async () => {
		const notes = readNotes('1.0.0');
		const shown = Object.fromEntries(readdirSync(join(repoNotes, 'assets')).map((f) => [`assets/${f}`, { src: `/_astro/${f}`, width: 1, height: 1 }]));
		const { html, headings } = await renderNotes(notes.body, { assets: shown, url });
		expect(html).not.toContain('raw.githubusercontent.com');
		const source = readFileSync(join(repoNotes, '1.0.0.md'), 'utf8');
		expect(headings.filter((h: { depth: number }) => h.depth === 2).map((h: { text: string }) => h.text)).toEqual([...source.matchAll(/^## (.+)$/gm)].map((m) => m[1]));
	});

	it('every image the 1.0.0 notes show is a file in release-notes/', () => {
		const source = readFileSync(join(repoNotes, '1.0.0.md'), 'utf8');
		const shown = [...source.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1]);
		expect(shown.length).toBeGreaterThan(0);
		const files = readdirSync(join(repoNotes, 'assets'));
		for (const src of shown) expect(files).toContain(src.split('/release-notes/assets/')[1]);
	});
});

describe('the site keeps no copy of the notes', () => {
	it('no file under docs/src or docs/public repeats a notes file', () => {
		const walk = (d: string): string[] =>
			readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
		const notes = listVersions().map((v) => readFileSync(join(repoNotes, `${v}.md`), 'utf8').split('\n')[2]);
		const copies = ['src', 'public']
			.flatMap((d) => walk(join(docsRoot, d)))
			.filter((f) => /\.(md|mdx|astro|html)$/.test(f))
			.filter((f) => notes.some((line) => line && readFileSync(f, 'utf8').includes(line)));
		expect(copies).toEqual([]);
	});
});

describe('footers', () => {
	it('every standalone footer links to the newest release and the newsletter', () => {
		for (const f of ['src/pages/index.astro', 'src/pages/features.astro', 'src/pages/comparison.astro', 'src/layouts/CatalogLayout.astro']) {
			const text = readFileSync(join(docsRoot, f), 'utf8');
			const footer = text.slice(text.indexOf('<footer'), text.indexOf('</footer>'));
			expect(footer, f).toContain(`<a href={url(releasePath(latestVersion()))}>What's new</a>`);
			expect(footer, f).toContain(`<a href={url('news/')}>Newsletter</a>`);
		}
	});
});
