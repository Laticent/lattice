// flag-src.ts — split from tts-voice-catalog.ts: LanguageSelect (deck settings, in the Studio's startup graph)
// needs only this, and importing it from the catalog loaded the whole voice catalog at startup (#3644).

/** The static path to an ISO 3166 alpha-2 country's flag SVG (vendored flag-icons,
 *  served from docs/public/flags/), or null for a missing/short code. Rendered by a
 *  plain <img> so it looks identical on every platform (unlike an emoji flag, which
 *  some desktop browsers can't draw) — and, being a static asset, a flag is only
 *  fetched when a row that uses it renders; the rest are inert. */
export function flagSrc(country?: string): string | null {
	if (!country || country.length !== 2) return null;
	return `/flags/${country.toLowerCase()}.svg`;
}
