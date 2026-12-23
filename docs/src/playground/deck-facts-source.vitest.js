// vitest's stand-in for deck-facts-source.js (docs/vitest.config.ts): the deck facts from the source, which the browser
// loads as esm/deck-facts.js. Node reads deck-facts.mjs's CommonJS graph natively; only the dev server cannot.

export function loadDeckFacts() {
	return import('../../../lib/core/deck-facts.mjs');
}
