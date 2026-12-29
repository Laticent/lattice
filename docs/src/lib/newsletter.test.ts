// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isIndexable } from './discovery.mjs';
import { emailPath, emailPictures, listEmails, longDate, NEWS_LANDINGS, renderEmail } from './newsletter.mjs';

const folder = (files: Record<string, string>) => {
	const dir = mkdtempSync(join(tmpdir(), 'newsletter-'));
	mkdirSync(join(dir, 'assets'));
	for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
	return dir;
};

describe('the newsletter archive', () => {
	it('lists each email newest first, with its subject and first line, and skips the README', () => {
		const dir = folder({
			'README.md': '# How to add one\n',
			'2027-01-05-desktop.md': '# Feybon Studio Desktop is here\n\nDownload it for **Mac**.\n',
			'2027-02-01-charts.md': '# New charts\n\nTwo of them.\n',
		});
		expect(listEmails(dir).map(({ slug, date, title, summary }) => ({ slug, date, title, summary }))).toEqual([
			{ slug: '2027-02-01-charts', date: '2027-02-01', title: 'New charts', summary: 'Two of them.' },
			{ slug: '2027-01-05-desktop', date: '2027-01-05', title: 'Feybon Studio Desktop is here', summary: 'Download it for Mac.' },
		]);
		expect(emailPath('2027-02-01-charts')).toBe('news/2027-02-01-charts/');
		expect(longDate('2027-01-05')).toBe('January 5, 2027');
	});

	it('refuses a file whose name carries no date', () => {
		expect(() => listEmails(folder({ 'desktop.md': '# Desktop\n' }))).toThrow(/desktop\.md is not named/);
		expect(() => listEmails(folder({ '2027-13-40-desktop.md': '# Desktop\n' }))).toThrow(/is not named/);
		expect(() => listEmails(folder({ '2027-02-30-desktop.md': '# Desktop\n\nWords.\n' }))).toThrow(/is not named/);
	});

	it('refuses a file with no summary, a picture we do not hold, or a picture with no words', () => {
		const one = (body: string) => () => listEmails(folder({ '2027-01-05-a.md': `# A\n\n${body}\n`, 'assets/a.webp': '' }));
		expect(one('- only a list')).toThrow(/no plain paragraph/);
		expect(one('Words.\n\n![A](https://example.com/a.webp)')).toThrow(/not a picture in newsletter\/assets/);
		expect(one('Words.\n\n![A](https://example.com/a.webp "A chart")')).toThrow(/not a picture in newsletter\/assets/);
		expect(one('Words.\n\n![A](assets/missing.webp)')).toThrow(/not a picture in newsletter\/assets/);
		expect(one('Words.\n\n![](assets/a.webp)')).toThrow(/no words/);
		expect(one('Words.\n\n![A](assets/a.webp)')()[0].picture).toEqual({ alt: 'A', file: 'assets/a.webp' });
	});

	it('reads the real folder', () => {
		expect(() => listEmails()).not.toThrow();
	});
});

describe('an email’s own page', () => {
	const pictures = emailPictures({ '../../../newsletter/assets/a.webp': { src: '/_astro/a.1.webp', width: 1200, height: 675 } });

	it('refuses a picture from anywhere else, however the email names it', async () => {
		for (const body of [
			'![A](https://example.com/a.webp "A chart")',
			'![A][a]\n\n[a]: https://example.com/a.webp',
			'<img src="https://example.com/a.webp" alt="A">',
			"<img alt='A' src='https://example.com/a.webp'>",
			'<img src="assets/missing.webp" alt="A">',
			'<iframe src="https://example.com/"></iframe>',
			'<picture><source srcset="https://example.com/a.webp"><img src="/_astro/a.1.webp" alt="A"></picture>',
		]) {
			await expect(renderEmail(`Words.\n\n${body}`, pictures), body).rejects.toThrow(/not a picture in newsletter\/assets/);
		}
		await expect(renderEmail('Write `<img src="x">` in code, and [a link](https://example.com/).', pictures)).resolves.toBeTruthy();
	});

	it('shows the site’s copy of its picture, with its size', async () => {
		const { html } = await renderEmail('Words.\n\n![A chart](assets/a.webp)', pictures);
		expect(html).toMatch(/<img(?=[^>]*src="\/_astro\/a\.1\.webp")(?=[^>]*alt="A chart")(?=[^>]*width="1200")(?=[^>]*height="675")/);
	});
});

describe('the pages Buttondown sends a reader back to', () => {
	it('stay at the addresses set in its settings, and out of search', () => {
		expect(NEWS_LANDINGS).toEqual({ subscribed: 'news/check-your-inbox/', confirmed: 'news/confirmed/' });
		for (const p of Object.values(NEWS_LANDINGS)) {
			expect(isIndexable(`/${p}`), p).toBe(false);
			expect(readFileSync(`src/pages/${p.slice(0, -1)}.astro`, 'utf8')).toContain('<NewsLanding');
		}
		expect(isIndexable('/news/')).toBe(true);
	});
});
