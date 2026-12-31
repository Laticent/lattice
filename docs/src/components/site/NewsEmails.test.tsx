import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { emailPictures, listEmails } from '../../lib/newsletter.mjs';
import { NewsEmails } from './NewsEmails';

/** A newsletter folder with its README, one picture and these emails. */
const folder = (emails: Record<string, string>) => {
	const dir = mkdtempSync(join(tmpdir(), 'newsletter-'));
	mkdirSync(join(dir, 'assets'));
	for (const [name, text] of Object.entries({ 'README.md': '# How\n', 'assets/a.webp': '', ...emails })) writeFileSync(join(dir, name), text);
	return dir;
};

describe('the emails on the newsletter page', () => {
	const pictures = emailPictures({ '../../../newsletter/assets/a.webp': { src: '/_astro/a.1.webp', width: 1200, height: 675 } });
	const page = (files: Record<string, string>) => {
		const root = document.createElement('div');
		root.innerHTML = renderToStaticMarkup(<NewsEmails emails={listEmails(folder(files))} pictures={pictures} url={(p) => `/${p}`} />);
		return root;
	};
	const words = (root: Element, css: string) => [...root.querySelectorAll(css)].map((e) => e.textContent);
	const JAN = { '2027-01-05-jan.md': '# January\n\nFirst one.\n' };
	const FEB = { '2027-02-01-feb.md': '# February\n\nSecond one.\n' };
	const MAR = { '2027-03-02-mar.md': '# March\n\nThird one.\n\n![A chart](assets/a.webp)\n' };

	it('0 emails: neither part shows', () => {
		expect(page({}).innerHTML).toBe('');
	});

	it('1 email: it is featured, and there is no "Past newsletters"', () => {
		const root = page(JAN);
		expect(words(root, 'h2')).toEqual(['January']);
		expect(words(root, 'time')).toEqual(['January 5, 2027']);
		expect(root.textContent).toContain('First one.');
		expect(root.querySelector('a')?.getAttribute('href')).toBe('/news/2027-01-05-jan/');
		expect(root.querySelector('img')).toBeNull();
		expect(root.textContent).not.toContain('Past newsletters');
	});

	it('3 emails: the newest is featured with its picture, the others are past ones, newest first', () => {
		const root = page({ ...JAN, ...FEB, ...MAR });
		expect(words(root, 'h2')).toEqual(['March', 'Past newsletters']);
		expect(root.querySelector('img')?.getAttribute('alt')).toBe('A chart');
		expect(root.querySelector('img')?.getAttribute('src')).toBe('/_astro/a.1.webp');
		expect(words(root, 'li time')).toEqual(['February 1, 2027', 'January 5, 2027']);
		expect(words(root, 'li h3')).toEqual(['February', 'January']);
		expect(words(root, 'li p')).toEqual(['Second one.', 'First one.']);
		expect([...root.querySelectorAll('li a')].map((a) => a.getAttribute('href'))).toEqual(['/news/2027-02-01-feb/', '/news/2027-01-05-jan/']);
	});
});
