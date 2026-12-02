// The display name of a front-matter key, or of one of its axes ("Card Lift", "Strength"). The
// names live on each key's own row in lib/core/deck-settings.js; the Studio reads the generated
// copy beside this file (tools/build-setting-labels.js), which carries the names and nothing else,
// because the whole table cost the Studio's first paint 3.5 KB gzipped. build:check fails on a stale
// copy. Throws on a missing name: there is no title-case fallback
// (engineering/decisions/2026-11-21-plain-english-key-renames.md §D3).
import { SETTING_LABELS } from './setting-labels.generated';

export function settingLabel(key: string, axis?: string): string {
	const entry = SETTING_LABELS[key];
	if (!entry) throw new Error(`setting-label: no label for the key "${key}"`);
	if (axis === undefined) return entry.label;
	const word = entry.axes?.[axis];
	if (!word) throw new Error(`setting-label: no label for the "${axis}" axis of "${key}"`);
	return word;
}

/** Every key's display name, for a reader that maps a name back to its key (Live follow). */
export const settingLabelEntries = (): [string, string][] => Object.entries(SETTING_LABELS).map(([key, e]) => [key, e.label]);
