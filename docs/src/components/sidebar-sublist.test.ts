import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// Our copy of Starlight's SidebarSublist draws the group caret in CSS instead of inlining an <svg> in
// every group (#4350). Two things keep it honest: an upgrade of Starlight that changes the upstream
// file fails here until someone carries the change over, and the copy never inlines the caret again.
const here = (p: string) => new URL(p, import.meta.url);
const require = createRequire(import.meta.url);
const upstream = readFileSync(require.resolve('@astrojs/starlight/components/SidebarSublist.astro'), 'utf8');
const ours = readFileSync(here('./SidebarSublist.astro'), 'utf8');
const icons = readFileSync(here('../styles/chrome-icons.css'), 'utf8');

// sha256 of node_modules/@astrojs/starlight/dist/components/SidebarSublist.astro in @astrojs/starlight 0.43.2.
const UPSTREAM_SHA256_PREFIX = '3cfb8568028e0518';

describe('the docs sidebar list (our copy of Starlight\'s SidebarSublist)', () => {
	it('still copies the upstream file it was made from; on a Starlight upgrade, diff and carry the change over', () => {
		const sha = createHash('sha256').update(upstream).digest('hex');
		expect(sha.slice(0, 16), 'Starlight\'s SidebarSublist.astro changed: diff it against src/components/SidebarSublist.astro, carry the change over, then update UPSTREAM_SHA256_PREFIX').toBe(UPSTREAM_SHA256_PREFIX);
	});

	it('refuses a sidebar badge at build time rather than dropping it', () => {
		expect(ours).toMatch(/if \(badged\) \{\n\tthrow new Error\(/);
		expect(ours).not.toMatch(/import[^\n]*Badge|@astrojs\/starlight\/components';/);
	});

	it('draws the caret with one CSS mask, never an inline icon per group', () => {
		expect(ours.slice(ours.indexOf('---', 3))).not.toMatch(/<svg|<Icon\b/);
		expect(ours).toMatch(/<span class="caret" aria-hidden="true" \/>/);
		expect(ours).toMatch(/mask: var\(--icon-right-caret\)/);
		// A background-painted mask vanishes under forced colors unless the caret opts out.
		expect(ours).toMatch(/\.caret \{[^}]*forced-color-adjust: preserve-parent-color;/);
		// Chromium before 120 (the browser floor is 111, NFR-COMPAT-002) reads only the prefixed mask.
		expect(ours).toMatch(/\.caret \{[^}]*-webkit-mask: var\(--icon-right-caret\)/);
		expect(icons).toMatch(/--icon-right-caret: url\("data:image\/svg\+xml,/);
	});

	it('keeps upstream\'s markup and styles apart from the caret and the badges', () => {
		// Everything after the frontmatter, with the caret element and the caret rule's drawn lines put back,
		// and upstream's two badge blocks taken out (the copy refuses a badge instead; see its header).
		const body = (s: string) => s.slice(s.indexOf('---', 3) + 3);
		const noBadges = (s: string) => s.replace(/\n\t*\{entry\.badge && \([\s\S]*?\n\t*\)\}/g, '');
		const restored = body(ours)
			.replace('<span class="caret" aria-hidden="true" />', '<Icon name="right-caret" class="caret" size="1.25rem" />')
			.replace(/\n\t\t\t\/\* The size Starlight gave[^\n]*\n(\t\t\t(display|width|height|background-color|-webkit-mask|mask|forced-color-adjust):[^\n]*\n)+/, '\n');
		expect(restored).toBe(noBadges(body(upstream)));
	});
});
