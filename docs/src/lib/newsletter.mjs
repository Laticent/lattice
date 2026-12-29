// The newsletter archive (/news/ and /news/<slug>/): one Markdown file per email we sent, in docs/newsletter/ (its
// README says how to add one). The site reads the files at build time and never calls Buttondown. Node-only (fs).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseNotes } from './release-notes.mjs';

/** From cwd, not import.meta.url, for the reason NOTES_DIR gives (release-notes.mjs). */
export const NEWSLETTER_DIR = join(process.cwd(), 'newsletter');

const EMAIL_FILE = /^(\d{4}-\d{2}-\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

/** The two pages Buttondown sends a reader back to. Set by hand in its settings, so a rename here breaks them. */
export const NEWS_LANDINGS = Object.freeze({ subscribed: 'news/check-your-inbox/', confirmed: 'news/confirmed/' });

/** Every email, newest first: { slug, date, title, body, summary }. A misnamed file fails the build. */
export function listEmails(dir = NEWSLETTER_DIR) {
	return readdirSync(dir)
		.filter((f) => f.endsWith('.md') && f !== 'README.md')
		.sort()
		.reverse()
		.map((f) => {
			const date = f.match(EMAIL_FILE)?.[1];
			if (!date || Number.isNaN(Date.parse(date))) throw new Error(`newsletter: ${f} is not named YYYY-MM-DD-short-name.md`);
			return { slug: f.slice(0, -3), date, ...parseNotes(readFileSync(join(dir, f), 'utf8')) };
		});
}

export const emailPath = (slug) => `news/${slug}/`;

/** "January 5, 2027", the same on every build machine. */
export const longDate = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
