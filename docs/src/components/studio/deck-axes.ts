// The deck-level axis tables the Studio reads at startup: `finish:`, `card-tag:` and `image-card:`, their
// deck-line readers and writers, and the image-card class helpers the photo tools use. Split out of
// slide-provenance.ts so the Studio's first load does not carry the slide drawer's provenance code:
// slide-provenance.ts is imported eagerly only through these, and SlideContext (lazy) takes the rest.
// slide-provenance.ts re-exports everything here, so its importers are unchanged.

import finishAxes from '../../../../lib/finishes/finish-axes.js';
import { getFrontMatter } from '../../lib/front-matter';
import { getClassTokens, setClassTokens } from '../../lib/slide-directives';

// ── finish (name, strength, mask) ────────────────────────────────────────────────────────────
// The engine's own lists (lib/finishes/finish-axes.js, a CommonJS leaf read through a default import, as
// finish-library.ts does). Three axes on ONE deck line (`finish: atrium 40 clear`): the finish's name, then its
// strength and mask, each overridden per slide by its own token (`finish-<name>`, `finish-40`, `finish-clear`); a slide
// token evicts the deck's on that axis only.
const AXES = finishAxes as unknown as {
	FINISH_STRENGTH_NAMES: readonly string[];
	FINISH_MASK_NAMES: readonly string[];
	splitFinishValue: (value: string) => { name: string; strength: string; mask: string };
};
export const FINISH_STRENGTHS: readonly string[] = AXES.FINISH_STRENGTH_NAMES;
// The keep-outs come last, as the engine orders them.
export const FINISH_MASKS: readonly string[] = AXES.FINISH_MASK_NAMES;
export type FinishAxis = 'strength' | 'mask';
export const finishAxisValues = (axis: FinishAxis): readonly string[] => (axis === 'strength' ? FINISH_STRENGTHS : FINISH_MASKS);

export type FinishWords = { name?: string; strength?: string; mask?: string };

/** A `finish:` value split onto its three axes: the first strength, the first mask, and the first other word (the name).
 *  Split by the engine's own reader (lib/finishes/finish-axes.js `splitFinishValue`: spaces, commas, a flow list's
 *  brackets, a `%` after a strength), after a trailing comment comes off. */
export function finishWords(value: string | null | undefined): FinishWords {
	const scalar = String(value ?? '').replace(/(^|\s)#.*$/, '');
	const { name, strength, mask } = AXES.splitFinishValue(scalar);
	return { ...(name ? { name } : {}), ...(strength ? { strength } : {}), ...(mask ? { mask } : {}) };
}

/** The deck line from its three axes, name first; every axis empty removes the key. */
export function finishLineValue(words: FinishWords): string | null {
	const v = [words.name, words.strength, words.mask].filter(Boolean).join(' ');
	return v || null;
}

/** The strength and mask the deck's own `finish:` line writes (not its theme's): each overridden per slide. */
export function deckFinishAxes(source: string): { strength?: string; mask?: string } {
	const { strength, mask } = finishWords(getFrontMatter(source, 'finish'));
	return { ...(strength ? { strength } : {}), ...(mask ? { mask } : {}) };
}

// ── card tag (the `card-tag:` register) ──────────────────────────────────────────────────────────
// Mirrors lib/core/resolve-card-tag.js, which the docs build cannot import (CJS); a unit test pins
// the lists to it. Four axes on ONE deck line (`card-tag: neutral band center`), each overridden per
// slide by its own `card-tag-*` token; a slide token evicts the deck's on that axis only.
export const CARD_TAG_AXES = {
	color: ['color', 'accent', 'neutral', 'bare'],
	size: ['small', 'regular', 'large'],
	placement: ['corner', 'foot', 'notch', 'band', 'inline'],
	align: ['start', 'center', 'end'],
} as const;
export type CardTagAxis = keyof typeof CARD_TAG_AXES;
export const CARD_TAG_AXIS_ORDER: readonly CardTagAxis[] = ['color', 'size', 'placement', 'align'];
/** The layouts that draw a card tag — the drawer shows the Tag rows only on these. */
export const CARD_TAG_LAYOUTS = ['cards-grid', 'cards-stack', 'decision', 'compare-prose', 'split-compare', 'list-steps'] as const;
export const cardTagValues = (axis: CardTagAxis): readonly string[] => CARD_TAG_AXES[axis];

/** The deck's `card-tag:` value split onto its four axes (first recognized word per axis). */
export function deckCardTag(source: string): Partial<Record<CardTagAxis, string>> {
	const raw = (getFrontMatter(source, 'card-tag') || '').replace(/\s#.*$/, '').trim().toLowerCase();
	const out: Partial<Record<CardTagAxis, string>> = {};
	for (const word of raw.split(/[\s,]+/).filter(Boolean)) {
		const axis = CARD_TAG_AXIS_ORDER.find((a) => cardTagValues(a).includes(word));
		if (axis && !out[axis]) out[axis] = word;
	}
	return out;
}

/** Write the deck line from its axes, in axis order; all empty removes the key. */
export function cardTagDeckValue(parts: Partial<Record<CardTagAxis, string | null | undefined>>): string | null {
	const v = CARD_TAG_AXIS_ORDER.map((a) => parts[a]).filter(Boolean).join(' ');
	return v || null;
}

// ── image card (the `image-card:` register) ─────────────────────────────────────────────────
// Mirrors lib/core/resolve-image-card.js, which the docs build cannot import (CJS); a unit test
// pins the maps to it. Six axes on ONE deck line (`image-card: top-right soft sm`). Every slide
// class is `image-card-<word>`, the deck word with a percent's `%` dropped (`65%` →
// `image-card-65`). A slide class evicts the deck's word on its axis only, on image slides only.
const imageCardMap = <const W extends readonly string[]>(words: W) =>
	Object.fromEntries(words.map((w) => [w, `image-card-${w.replace(/%$/, '')}`])) as Record<W[number], string>;
export const IMAGE_CARD_AXES = {
	placement: imageCardMap(['bottom-left', 'bottom', 'bottom-right', 'center', 'top-left', 'top', 'top-right'] as const),
	// The four named levels, then every other 5% step as a percent word.
	backing: imageCardMap(['solid', 'soft', 'sheer', 'clear', ...[5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 65, 70, 75, 85, 90, 95].map((n) => `${n}%`)]),
	ink: imageCardMap(['light', 'dark'] as const),
	size: imageCardMap(['md', 'sm', 'lg'] as const),
	density: imageCardMap(['regular', 'compact'] as const),
	shape: imageCardMap(['float', 'band'] as const),
} as const;
export type ImageCardAxis = keyof typeof IMAGE_CARD_AXES;
export const IMAGE_CARD_AXIS_ORDER: readonly ImageCardAxis[] = ['placement', 'backing', 'ink', 'size', 'density', 'shape'];
/** The words of one axis, in the kernel's order (the first is the default). */
export const imageCardWords = (axis: ImageCardAxis): string[] => Object.keys(IMAGE_CARD_AXES[axis]);
export const imageCardClass = (axis: ImageCardAxis, word: string): string | undefined =>
	(IMAGE_CARD_AXES[axis] as Record<string, string>)[word];
export const imageCardWordOf = (axis: ImageCardAxis, cls: string): string | undefined =>
	imageCardWords(axis).find((w) => imageCardClass(axis, w) === cls);

/** The deck's `image-card:` value split onto its five axes (first recognized word per axis). */
export function deckImageCard(source: string): Partial<Record<ImageCardAxis, string>> {
	const raw = (getFrontMatter(source, 'image-card') || '').replace(/\s#.*$/, '').trim().toLowerCase();
	const out: Partial<Record<ImageCardAxis, string>> = {};
	for (const word of raw.split(/[\s,]+/).filter(Boolean)) {
		const axis = IMAGE_CARD_AXIS_ORDER.find((a) => imageCardWords(a).includes(word));
		if (axis && !out[axis]) out[axis] = word;
	}
	return out;
}

/** Write the deck line from its axes, in axis order; all empty removes the key. */
export function imageCardDeckValue(parts: Partial<Record<ImageCardAxis, string | null | undefined>>): string | null {
	const v = IMAGE_CARD_AXIS_ORDER.map((a) => parts[a]).filter(Boolean).join(' ');
	return v || null;
}

/** Set one axis on the slide by its deck word; `null` clears it so the slide follows the deck. */
export function setImageCard(chunk: string, axis: ImageCardAxis, word: string | null): string {
	const classes = new Set(Object.values(IMAGE_CARD_AXES[axis]) as string[]);
	const kept = getClassTokens(chunk).filter((t) => !classes.has(t));
	const cls = word ? imageCardClass(axis, word) : undefined;
	if (cls) kept.push(cls);
	return setClassTokens(chunk, kept);
}

/** The classes the deck's `image-card:` line stamps on an image slide (each word as its class). */
export function deckImageCardClasses(source: string): string[] {
	const deck = deckImageCard(source);
	return (Object.keys(deck) as ImageCardAxis[]).flatMap((axis) => {
		const cls = imageCardClass(axis, deck[axis] as string);
		return cls ? [cls] : [];
	});
}
