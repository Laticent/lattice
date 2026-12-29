// The newsletter archive (/news/ and /news/<slug>/): one Markdown file per email we sent, in docs/newsletter/ (its
// README says how to add one). The site reads the files at build time and never calls Buttondown. Node-only (fs).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderCatalogMarkdown } from './catalog.mjs';
import { parseNotes } from './release-notes.mjs';

/** From cwd, not import.meta.url, for the reason NOTES_DIR gives (release-notes.mjs). */
export const NEWSLETTER_DIR = join(process.cwd(), 'newsletter');

const EMAIL_FILE = /^(\d{4}-\d{2}-\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

/** The two pages Buttondown sends a reader back to. Set by hand in its settings, so a rename here breaks them. */
export const NEWS_LANDINGS = Object.freeze({ subscribed: 'news/check-your-inbox/', confirmed: 'news/confirmed/' });

const IMAGE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
const PICTURE_FILE = /^assets\/[\w.-]+\.(?:webp|png|jpe?g|avif)$/;

/** An email's pictures. Each is a file in newsletter/assets/, so the page asks no other site for anything. */
function readPictures(body, file, dir) {
	return [...body.matchAll(IMAGE)].map(([, alt, src]) => {
		if (!PICTURE_FILE.test(src) || !existsSync(join(dir, src))) throw new Error(`newsletter: ${file} shows ${src}, which is not a picture in newsletter/assets/`);
		if (!alt.trim()) throw new Error(`newsletter: ${file} shows ${src} with no words for a reader who cannot see it`);
		return { alt, file: src };
	});
}

/**
 * Every email, newest first: { slug, date, title, body, summary, picture }. `picture` is its first one, or undefined.
 * A file with no date in its name, no first paragraph, or a picture we do not hold fails the build.
 */
export function listEmails(dir = NEWSLETTER_DIR) {
	return readdirSync(dir)
		.filter((f) => f.endsWith('.md') && f !== 'README.md')
		.sort()
		.reverse()
		.map((f) => {
			const date = f.match(EMAIL_FILE)?.[1];
			if (!date || Number.isNaN(Date.parse(date))) throw new Error(`newsletter: ${f} is not named YYYY-MM-DD-short-name.md`);
			const email = parseNotes(readFileSync(join(dir, f), 'utf8'));
			if (!email.summary) throw new Error(`newsletter: ${f} has no plain paragraph for its summary`);
			return { slug: f.slice(0, -3), date, ...email, picture: readPictures(email.body, f, dir)[0] };
		});
}

/** The site's copy of each picture, by the name an email gives it: { 'assets/x.webp': { src, width, height } }. Takes a page's glob. */
export const emailPictures = (files) => Object.fromEntries(Object.entries(files).map(([path, meta]) => [path.replace(/^.*\/newsletter\//, ''), meta]));

/** Render an email for its page, each picture as the site's copy with its size. */
export const renderEmail = (body, pictures) =>
	renderCatalogMarkdown(body, {
		rehypePlugins: [
			() => (tree) => {
				const walk = (node) => {
					const file = node.type === 'element' && node.tagName === 'img' && pictures[String(node.properties.src)];
					if (file) Object.assign(node.properties, { src: file.src, width: file.width, height: file.height, decoding: 'async' });
					for (const child of node.children ?? []) walk(child);
				};
				walk(tree);
			},
		],
	});

export const emailPath = (slug) => `news/${slug}/`;

/** "January 5, 2027", the same on every build machine. */
export const longDate = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
