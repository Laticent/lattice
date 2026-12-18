/**
 * lib/core/section-boundary.mjs — THE ONE RULE for "does this slide open a section?"
 *
 * A slide opens a section when it IS a divider. Nothing else decides it: not `light` or `dark`, not a `color-*` mode,
 * not a layout or variant word. Those choose how a divider looks; whether a slide is there as a section break is a
 * structural fact, and structure never reads a color word (the owner, 2026-12-18: the rule, event 2a27495f; "what does
 * the color mode of a slide have to do anything with the presence or absence of a slide?" and "one shared model is the
 * right approach", event 2fdadcd2). It restates the owner's 2026-11-06 call that `divider light` still starts a section
 * (engineering/decisions/2026-11-06-section-rail-placement.md).
 *
 * Every reader that decides a section boundary asks here (HARD RULE #1): Present's rail, the Lente outline (and so its
 * `sections` fact), the agenda fill and its lint, the numbered dividers' stamps, the footer rail and its marker, legend
 * and page numbers, the watermark glyph, the topic track and eyebrow, the player's section hold and the preview's
 * supplied section. test/unit/core/section-boundary-gate.test.js fails on a boundary decided anywhere else.
 *
 * `divider` anywhere in the class list, as the engine styles `section.divider` wherever the word sits.
 *
 * A HIDDEN divider opens no section, in every reader: the audience's view decides (the owner's 2026-11-06 call,
 * engineering/decisions/2026-11-06-hidden-slides.md; restored for the Lente outline on 2026-12-18, event 9c99e86f, "we
 * want the sound solution"). The caller passes the slide's hide fact, read its own way (a record in the source,
 * `data-lattice-hidden` in the render); the Studio still shows the author the hidden slide, eye-off.
 *
 * @param {string | Iterable<string> | null | undefined} classes a class string (`divider numbered`), a token list, a
 *   Set, or a live element's `classList`
 * @param {{ hidden?: boolean }} [slide] the slide's hide fact; a hidden slide opens no section
 * @returns {boolean}
 */
export function opensSection(classes, slide) {
	if (!classes || slide?.hidden) return false;
	const words = typeof classes === 'string' ? classes.split(/\s+/) : [...classes];
	return words.includes(SECTION_COMPONENT);
}

/** The component whose slides open sections. Exported for the gate test, never for a reader's own check. */
export const SECTION_COMPONENT = 'divider';
