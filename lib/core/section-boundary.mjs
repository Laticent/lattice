/**
 * lib/core/section-boundary.mjs — THE ONE TEST for "does this slide open a section?"
 *
 * A slide opens a section when its class words hold `divider` and not `light`. `divider light` is "a narrower re-focus
 * within a section" (lib/components/anchor/divider/divider.docs.md), so it opens none: the owner's answer to the deck
 * facts note's §8 question 2 (engineering/decisions/2026-12-12-lente-deck-facts.md). Every reader that counts sections
 * asks here: Present's rail, the agenda fill and its lint, the numbered dividers' stamps, the footer rail and the
 * divider's marker, the watermark glyph, the topic eyebrow, the player's section hold and the Lente outline. Spelled
 * once, so they cannot disagree about what section 3 is (HARD RULE #1).
 *
 * `divider` anywhere in the list, not only first: the engine styles `section.divider` wherever the word sits. Hidden
 * slides are the caller's question (lib/core/hidden-slides.mjs): most readers skip a hidden divider, the Lente outline
 * keeps it untitled.
 *
 * @param {string | Iterable<string> | null | undefined} classes a class string (`divider light numbered`), a token
 *   list, or a live element's `classList`
 * @returns {boolean}
 */
export function opensSection(classes) {
	if (!classes) return false;
	const words = typeof classes === 'string' ? classes.split(/\s+/) : [...classes];
	return words.includes('divider') && !words.includes('light');
}
