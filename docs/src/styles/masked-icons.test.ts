// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// A glyph painted as a BACKGROUND under a CSS mask vanishes in high contrast (forced colors): the browser repaints
// every background as the page's ground, so the glyph takes the color of what it sits on. Chromium does it; Firefox
// keeps `currentColor`. `forced-color-adjust: preserve-parent-color` keeps the glyph in the forced color of the words
// beside it. The site's icon primitive (`.ico`), the catalog's menu glyph and the craft lab's expand glyph all shipped
// without it, after the sidebar's arrow had been fixed for the same fault (#4350): the frame's expand button on the
// home page, an icon and nothing else, was blank. This file reads every stylesheet and source file under src/ and
// fails on a masked glyph, in the text color or in another, that does not opt out. The browser's side is docs/e2e/masked-icons-forced-colors.spec.ts.
const src = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEEP = 'forced-color-adjust: preserve-parent-color';
// Known, and not fixed with the others: the playback control of the Studio's Motion studio. It is Studio code, which
// the home-page change that found this fault does not touch; followups.d/ holds it (masked-glyphs-studio-and-engine).
// The fix deletes this entry: the test below fails while a fixed glyph is still listed.
const KNOWN_UNGUARDED = ['components/studio/motion/MotionStage.tsx: .motion-stage .scene-control::before'];

function sources(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) return sources(full);
		return /\.(css|astro|tsx?|mdx)$/.test(entry.name) && !/\.(generated|test)\./.test(entry.name) ? [full] : [];
	});
}

/** A rule's own declarations: the block around `at`, with the blocks nested in it taken out. */
function ownDeclarations(css: string, at: number): { open: number; selector: string; body: string } {
	let open = at;
	for (let depth = 0; open >= 0; open--) {
		if (css[open] === '}') depth++;
		else if (css[open] === '{') {
			if (depth === 0) break;
			depth--;
		}
	}
	let close = at;
	for (let depth = 0; close < css.length; close++) {
		if (css[close] === '{') depth++;
		else if (css[close] === '}') {
			if (depth === 0) break;
			depth--;
		}
	}
	let body = css.slice(open + 1, close);
	for (let before = ''; before !== body; ) {
		before = body;
		body = body.replace(/[^{};]*\{[^{}]*\}/g, '');
	}
	const head = css.slice(0, Math.max(open, 0));
	return { open, selector: head.slice(Math.max(head.lastIndexOf('}'), head.lastIndexOf(';'), head.lastIndexOf('{')) + 1).trim(), body };
}

/** A mask cut from a picture (`url(…)`, or a token that holds one). A gradient is a fade, not a glyph. */
const isPicture = (mask: string) => /url\(|var\(--/.test(mask) && !/gradient\(/.test(mask);

/**
 * Every masked glyph in one source that keeps no forced color: a color painted under a picture mask, whichever way
 * the mask is spelled. The text color is the usual one; a token color (`var(--accent)`) is repainted just the same.
 */
function unguardedGlyphs(text: string): string[] {
	const found: string[] = [];
	// In a stylesheet or a <style> block: a rule that declares a picture mask and a background color.
	const css = text.replace(/\/\*[\s\S]*?\*\//g, '');
	const seen = new Set<number>();
	for (const hit of css.matchAll(/(?:^|[;{\s])(?:-webkit-)?mask(?:-image)?\s*:([^;{}]*)/g)) {
		if (!isPicture(hit[1])) continue;
		const { open, selector, body } = ownDeclarations(css, (hit.index ?? 0) + hit[0].length - 1);
		if (seen.has(open)) continue; // one rule often spells its mask twice, with and without the prefix
		seen.add(open);
		if (!/(?:^|[;\s])background(?:-color)?\s*:\s*(?:currentcolor|var\(--)/i.test(body)) continue;
		if (!new RegExp(`(?:^|[;\\s])${KEEP.replace(': ', '\\s*:\\s*')}\\s*(?:;|$)`).test(body)) found.push(selector);
	}
	// In markup: a utility class list with an arbitrary `[mask:…]` and a `bg-…` color.
	for (const hit of text.matchAll(/class(?:Name)?=(["'`])((?:(?!\1)[^\n])*)\1/g)) {
		const classes = hit[2].split(/\s+/);
		if (!classes.some((c) => /^\[(?:-webkit-)?mask(?:-image)?:/.test(c) && isPicture(c)) || !classes.some((c) => c.startsWith('bg-'))) continue;
		if (!classes.includes(`[${KEEP.replace(': ', ':')}]`)) found.push(hit[2]);
	}
	return found;
}

describe('a glyph painted under a CSS mask', () => {
	const files = sources(src);
	const glyphs = files.flatMap((file) => {
		const text = readFileSync(file, 'utf8');
		const all = unguardedGlyphs(text.replaceAll(KEEP, '').replaceAll(`[${KEEP.replace(': ', ':')}]`, ''));
		// The name is read with the opt-out taken out, which leaves two spaces where a class was.
		return all.map((glyph) => ({ file: relative(src, file), glyph: glyph.replace(/\s+/g, ' '), guarded: !unguardedGlyphs(text).includes(glyph) }));
	});

	it('finds the five the site draws', () => {
		expect(glyphs.map((g) => `${g.file}: ${g.glyph}`).sort()).toEqual([
			'components/SidebarSublist.astro: .caret',
			'components/craft/CraftLab.tsx: size-4 bg-current [mask:var(--icon-maximize)_center/contain_no-repeat]',
			'components/studio/motion/MotionStage.tsx: .motion-stage .scene-control::before',
			'styles/components.css: .cnav-toggle-bars',
			'styles/landing.css: .ico',
		]);
	});

	it('keeps its forced color in high contrast, but for the one that is known', () => {
		expect(glyphs.filter((g) => !g.guarded).map((g) => `${g.file}: ${g.glyph}`)).toEqual(KNOWN_UNGUARDED);
	});

	it('is caught when it does not: in a rule, in a nested rule and in a class list', () => {
		expect(unguardedGlyphs('.a { background: currentColor; mask: var(--x) center / contain no-repeat; }')).toEqual(['.a']);
		expect(unguardedGlyphs('.a { background-color: currentColor; -webkit-mask: var(--x); mask: var(--x); forced-color-adjust: preserve-parent-color; }')).toEqual([]);
		// The opt-out of a rule nested inside does not cover the rule around it, nor the other way about.
		expect(unguardedGlyphs('.a { background: currentColor; mask: var(--x); .b { forced-color-adjust: preserve-parent-color; } }')).toEqual(['.a']);
		expect(unguardedGlyphs('.a { forced-color-adjust: preserve-parent-color; .b { background: currentColor; mask: var(--x); } }')).toEqual(['.b']);
		// `none` drops the forced color with the forced background: the glyph would keep the author's color.
		expect(unguardedGlyphs('.a { background: currentColor; mask: var(--x); forced-color-adjust: none; }')).toEqual(['.a']);
		// However the mask is spelled, and whatever color is painted under it: once each.
		expect(unguardedGlyphs('.a { background: currentColor; mask-image: url(x.svg); }')).toEqual(['.a']);
		expect(unguardedGlyphs('.a { background: currentColor; -webkit-mask: var(--x) center; }')).toEqual(['.a']);
		expect(unguardedGlyphs('.a { background: var(--accent); -webkit-mask: var(--x); mask: var(--x); }')).toEqual(['.a']);
		// A fade is not a glyph, and neither is a picture cut to a shape with no color of its own.
		expect(unguardedGlyphs('.a { background: var(--bg); mask: linear-gradient(black, transparent); }')).toEqual([]);
		expect(unguardedGlyphs('.a { mask: var(--x) center; }')).toEqual([]);
		expect(unguardedGlyphs('<span className="size-4 bg-current [mask:var(--x)_center/contain_no-repeat]" />')).toEqual(['size-4 bg-current [mask:var(--x)_center/contain_no-repeat]']);
		expect(unguardedGlyphs('<span class="bg-primary [mask-image:var(--x)]" />')).toEqual(['bg-primary [mask-image:var(--x)]']);
		expect(unguardedGlyphs('<span class="bg-current [forced-color-adjust:preserve-parent-color] [mask:var(--x)]" />')).toEqual([]);
	});
});
