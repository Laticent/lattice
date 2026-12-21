/**
 * docs/src/components/studio/lens-style-render.ts
 *
 * The Lenses panel's "Check styles" (engineering/decisions/2026-12-11-lente-deck-state-machine.md §12): render the full
 * deck and the lens's deck as a reader gets them, flat, with hidden slides removed and the deck's fonts, the way the CLI's
 * `--lens` export renders both before its own check, then compare them in this page (@/lib/lens-style-check).
 *
 * The Studio's sheet and the CLI's export sheet are built by different paths, so the two can disagree on a pixel. The
 * digest binds a box's size only as zero area or not, so such noise does not change it; where they still disagree, the
 * CLI refuses and names the mismatch (fail closed).
 */

import { splitSections } from '@laticent/ordito';
import { type CheckDeck, lensStyleCheck, type StyleCheck } from '@/lib/lens-style-check';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import { buildDeckRender, type ExtraTheme } from './deck-render';

/** What the shell renders with: the preview's own options, palette, mode and extras. */
export type LensStyleContext = { options: SingleSlideOptions; palette: string; mode: 'light' | 'dark'; extra?: ExtraTheme; extraCss?: string };

/** A deck's shown sections and its flat sheet, as the check reads it. */
async function rendered(ctx: LensStyleContext, source: string): Promise<{ deck: CheckDeck; width: number }> {
	const r = await buildDeckRender(ctx.options, source, ctx.palette, ctx.mode, ctx.extra, ctx.extraCss, 'flat', 'live');
	const sections = splitSections(r.html)
		.filter((p) => p.type === 'section')
		.map((p) => (p.type === 'section' ? `${p.openTag}${p.inner}</section>` : ''));
	return { deck: { sections, css: `${r.fontCss ?? ''}\n${r.flatCss ?? r.css}` }, width: r.geom.w };
}

/** Compare the full deck `source` with the lens's deck `lensText` (from `previewLens`), as a reader would see each. */
export async function checkLensStyles(ctx: LensStyleContext, source: string, lensText: string): Promise<StyleCheck> {
	const [full, cut] = await Promise.all([rendered(ctx, source), rendered(ctx, lensText)]);
	return lensStyleCheck(full.deck, cut.deck, full.width);
}
