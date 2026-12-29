import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isIndexable } from './discovery.mjs';
import { emailPath, listEmails, longDate, NEWS_LANDINGS } from './newsletter.mjs';

const folder = (files: Record<string, string>) => {
	const dir = mkdtempSync(join(tmpdir(), 'newsletter-'));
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
	});

	it('reads the real folder', () => {
		expect(() => listEmails()).not.toThrow();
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
