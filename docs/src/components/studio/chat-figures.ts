// Which fences in a chat reply are FIGURES — a diagram, an equation, a plot or a slide the chat
// draws instead of printing — and the one-slide deck each becomes.
//
// Pure and DOM-free so it is unit-tested alone. How the figure is drawn, and why a pool of frames
// rather than a frame per figure or a bake, is `engineering/decisions/2026-10-12-chat-figures-bakeoff.md`.
//
// The figure fences are read from the plugins (lib/plugins/studio.generated.mjs): every fence a plugin
// offers in the Insert menu (`insert`), under its name and its aliases, drawn on the layout its `insert.layout`
// names. No plugin is named here (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md).
import { metaClass } from '../../../../lib/core/meta-comment.mjs';
import { STUDIO_FENCES } from '../../../../lib/plugins/studio.generated.mjs';

/** A figure the chat draws: a plugin's fence, or a whole slide (`lattice`). */
type Figure = { tag: string; label: string; layout: string } | { tag: null; label: 'Slide'; layout: null };

const SLIDE: Figure = { tag: null, label: 'Slide', layout: null };

/** The fence languages the chat draws, lower-cased, and what each one is. A deprecated alias is accepted,
 *  because a model trained on older docs still writes it. A `Map`, so a prototype key is never a figure. */
const FIGURES: ReadonlyMap<string, Figure> = new Map<string, Figure>([
	...STUDIO_FENCES.filter((f) => f.insert && f.label).flatMap((f): [string, Figure][] => {
		const figure: Figure = { tag: f.tag, label: f.label as string, layout: f.insert?.layout ?? 'content' };
		return [f.tag, ...f.aliases].map((name) => [name, figure]);
	}),
	['lattice', SLIDE],
]);

/** A figure larger than this stays a code block. A model that pastes a whole deck into a fence
 *  should read as source, not as a slow draw. */
export const MAX_FIGURE_CHARS = 8000;

export const isFigureLang = (lang: string): boolean => FIGURES.has(lang.toLowerCase());

/** A fence long enough that nothing inside it can close it early. */
function fenceFor(code: string): string {
	const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((r) => r.length));
	return '`'.repeat(Math.max(3, longest + 1));
}

/**
 * The one-slide deck that draws a figure, with the open deck's front matter in front so the theme,
 * mode and size match the deck the author is looking at. `null` when the fence is not a figure or is
 * too large to draw.
 */
export function figureSample(lang: string, code: string, frontMatter: string): string | null {
	const figure = FIGURES.get(lang.toLowerCase());
	if (!figure || code.length > MAX_FIGURE_CHARS || !code.trim()) return null;
	const body = code.replace(/\s+$/, '');
	if (figure.tag === null) {
		// One slide: a model that writes several is shown the first. The author's own `---` rule
		// would otherwise start a second slide that the tile cannot show.
		const first = body.split(/^---\s*$/m)[0].trim();
		return first ? `${frontMatter}${first}\n` : null;
	}
	// The plugin's own fence (an alias is written as its canonical name), on the layout the plugin names
	// for a figure alone: an equation gets the `math` layout's room, where `content` set it small in a corner.
	const f = fenceFor(body);
	// The record comes from the one writer (`metaClass`), so it is the short form, `<!-- @meta{math} -->` (LFM §2.3).
	return `${frontMatter}${metaClass(figure.layout)}\n\n${f}${figure.tag}\n${body}\n${f}\n`;
}

/** What the caption says the figure is. */
export const figureLabel = (lang: string): string => FIGURES.get(lang.toLowerCase())?.label ?? lang;
