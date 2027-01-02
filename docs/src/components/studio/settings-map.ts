// settings-map.ts — the Settings sheet's map: its sections, grouped by what a person is trying to
// do (engineering/decisions/2026-12-12-studio-settings-ia.md). React-free, so the loading frame,
// the sheet, the Live follow keys and `openSettingsSection` callers all read one list.

import { KEY_PROVIDERS, providerKeyState } from '@/lib/openrouter-key.js';
import { settingsMatch, settingsMatchExact } from '@/lib/settings-search';

export type SettingsSectionId =
	| 'openrouter'
	| 'models'
	| 'providers'
	| 'spend'
	| 'writing'
	| 'appearance'
	| 'language'
	| 'editing'
	| 'narration'
	| 'export'
	| 'storage'
	| 'help'
	| 'advanced';

/** `keywords`: what a person might type that the label does not spell. The sidebar search matches
 *  label and keywords, so "pdf" finds Export and "backup" finds Storage and backup. */
export const SETTINGS_GROUPS: readonly { label: string; sections: readonly { id: SettingsSectionId; label: string; keywords: string }[] }[] = [
	{
		label: 'AI',
		sections: [
			{ id: 'openrouter', label: 'OpenRouter', keywords: 'sign in log in login sign out connect key api key account ai' },
			{ id: 'models', label: 'Models', keywords: 'chat image reader voice model ai llm language model gpt claude gemini' },
			{ id: 'providers', label: 'Other providers', keywords: 'gemini anthropic claude openai gpt api key this device on-device offline webllm kokoro download' },
			{ id: 'spend', label: 'Spend and limits', keywords: 'balance wallet cap budget cost price money credits usage prompt caching' },
			{ id: 'writing', label: 'How AI writes', keywords: 'standing instructions voice tone style similar components layouts duplicate' },
		],
	},
	{
		label: 'Studio',
		sections: [
			{ id: 'appearance', label: 'Appearance', keywords: 'theme palette dark light mode night color colour font look' },
			{ id: 'language', label: 'Language and start', keywords: 'language locale translation english starting mode read write craft posture' },
			{ id: 'editing', label: 'Editing', keywords: 'placement handles callout grid reader views lens slide search intent' },
		],
	},
	{
		label: 'Present and export',
		sections: [
			{ id: 'narration', label: 'Narration', keywords: 'pace speed rate fetch ahead parallel requests keep audio sound cheapest voice speak tts text to speech narrator' },
			{ id: 'export', label: 'Export', keywords: 'pdf photo page png jpeg overflow marker marp audio quality bitrate share print download' },
		],
	},
	{ label: 'Your data', sections: [{ id: 'storage', label: 'Storage and backup', keywords: 'backup restore delete clear reset cache decks library where decks live privacy data' }] },
	{ label: 'Help', sections: [{ id: 'help', label: 'Tours and help', keywords: 'guided tours install app keyboard shortcuts feedback version build number update about' }] },
	{ label: 'Advanced', sections: [{ id: 'advanced', label: 'Advanced', keywords: 'diagnostics overlay performance mode full lite crash reports error log copy debug system storage viewport fidelity' }] },
];

export const SETTINGS_SECTIONS = SETTINGS_GROUPS.flatMap((g) => g.sections);
export const settingsSectionLabel = (id: SettingsSectionId) => SETTINGS_SECTIONS.find((s) => s.id === id)?.label ?? id;

/**
 * Open Settings at a section, from anywhere. StudioShell listens and opens the sheet; the sheet,
 * once mounted, listens and moves to the section. The id is also kept until the sheet takes it,
 * because the sheet's code loads lazily: an ask made before it has loaded is not lost.
 */
export const SETTINGS_SECTION_EVENT = 'feybon:settings-section';
let pending: SettingsSectionId | null = null;
export function openSettingsSection(id: SettingsSectionId) {
	pending = id;
	dispatchEvent(new CustomEvent(SETTINGS_SECTION_EVENT, { detail: id }));
}
/** The section asked for and not yet shown. Read it while rendering; clear it once the sheet has shown it. */
export function askedSettingsSection(): SettingsSectionId | null {
	return pending;
}
export function clearAskedSettingsSection() {
	pending = null;
}

/**
 * Which cloud routes have a key stored in this browser, synchronously, so it is right on the first
 * frame: a sealed key still opening reads as present. Through the key module, the one reader of
 * stored keys (BYOK lifecycle note §3); it is already in the Studio's first chunk (mastro-seed).
 * The loading frame and the sheet both use it, so where they open and the OpenRouter row agree.
 */
export function storedCloudKeys(): { openrouter: boolean; any: boolean } {
	const has = (p: string) => providerKeyState(p) !== 'none';
	return { openrouter: has('openrouter'), any: KEY_PROVIDERS.some(has) };
}

/** Where Settings opens: OpenRouter until a cloud route is connected (nothing works before a model is), then Models. */
export function firstSettingsSection(onDevice = false): SettingsSectionId {
	return storedCloudKeys().any || onDevice ? 'models' : 'openrouter';
}

/**
 * The Settings window's search: the groups and sections `query` keeps. It matches as typed first (substring,
 * word stem, synonym) and repairs a typo only when nothing matched, so "speed" finds Narration and not also
 * Spend ("spend" is one edit away), and "model" finds Models and not every section that says "mode".
 */
export function filterSettingsGroups(query: string): typeof SETTINGS_GROUPS {
	if (!query.trim()) return SETTINGS_GROUPS;
	const by = (match: typeof settingsMatch) =>
		SETTINGS_GROUPS.map((g) => ({ ...g, sections: g.sections.filter((s) => match(query, s.label, s.keywords, g.label)) })).filter((g) => g.sections.length);
	const exact = by(settingsMatchExact);
	return exact.length ? exact : by(settingsMatch);
}
