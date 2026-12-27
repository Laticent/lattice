// A render for a surface that stays in this tab (the preview, the Stage window, narration, Mastro's fit check): it draws
// under the live sheet, composed from the packed base (lib/engine/packed-base.js), so a palette's first slide does not
// re-scope the whole base. A file never comes through here: an export's sheet carries only the panes its deck uses.

import type { FeybonPlaygroundEngine } from './playground-global';
import { type RenderMarkdownOpts, type RenderMarkdownResult, renderMarkdown } from './render-engine';

/** Render `source` under the live sheet: the one with the pane twins when `panes` (`mayHavePanes` over the whole deck). */
export async function renderLiveMarkdown(
	PG: FeybonPlaygroundEngine,
	themes: { ensureBase(panes?: boolean): Promise<void> },
	source: string,
	theme: string,
	panes: boolean,
	opts: RenderMarkdownOpts,
): Promise<RenderMarkdownResult> {
	const out = await renderMarkdown(PG, source, theme, { ...opts, liveSheet: panes ? 'panes' : 'plain' });
	if (panes || !out.html.includes('<fey-pane')) return out;
	// `mayHavePanes` reads the source as typed, and only the engine knows what it draws: a pane spelled in a way that
	// reader does not know, written as HTML, or drawn by a plugin. Such a deck still gets the pane sheet.
	await themes.ensureBase(true);
	return renderMarkdown(PG, source, theme, { ...opts, liveSheet: 'panes' });
}
