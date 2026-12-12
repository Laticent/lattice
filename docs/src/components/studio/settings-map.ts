// settings-map.ts — the Settings sheet's map: its sections, grouped by what a person is trying to
// do (engineering/decisions/2026-12-12-studio-settings-ia.md). Pure and React-free, so the loading
// frame, the sheet, the Live follow keys and the needs-key links all read one list.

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
			{ id: 'openrouter', label: 'OpenRouter', keywords: 'sign in connect key account ai' },
			{ id: 'models', label: 'Models', keywords: 'chat image reader voice model ai' },
			{ id: 'providers', label: 'Other providers', keywords: 'gemini anthropic openai key this device on-device webllm kokoro download' },
			{ id: 'spend', label: 'Spend and limits', keywords: 'balance wallet cap budget cost price prompt caching' },
			{ id: 'writing', label: 'How AI writes', keywords: 'standing instructions voice tone similar components duplicate' },
		],
	},
	{
		label: 'Studio',
		sections: [
			{ id: 'appearance', label: 'Appearance', keywords: 'theme palette dark light mode color' },
			{ id: 'language', label: 'Language and start', keywords: 'language english starting mode read write craft posture' },
			{ id: 'editing', label: 'Editing', keywords: 'placement handles callout grid reader views lens slide search intent' },
		],
	},
	{
		label: 'Present and export',
		sections: [
			{ id: 'narration', label: 'Narration', keywords: 'pace fetch ahead parallel requests keep audio cheapest voice speak' },
			{ id: 'export', label: 'Export', keywords: 'pdf photo page png jpeg overflow marker marp audio quality bitrate share' },
		],
	},
	{ label: 'Your data', sections: [{ id: 'storage', label: 'Storage and backup', keywords: 'backup restore delete clear cache decks library where decks live' }] },
	{ label: 'Help', sections: [{ id: 'help', label: 'Tours and help', keywords: 'guided tours install app keyboard shortcuts feedback' }] },
	{ label: 'Advanced', sections: [{ id: 'advanced', label: 'Advanced', keywords: 'diagnostics overlay performance mode full lite crash reports debug system storage viewport fidelity' }] },
];

export const SETTINGS_SECTIONS = SETTINGS_GROUPS.flatMap((g) => g.sections);
export const settingsSectionLabel = (id: SettingsSectionId) => SETTINGS_SECTIONS.find((s) => s.id === id)?.label ?? id;

/** Open the Settings sheet at a section (the sheet listens; StudioShell opens it). */
export const SETTINGS_SECTION_EVENT = 'lattice:settings-section';
export function openSettingsSection(id: SettingsSectionId) {
	dispatchEvent(new CustomEvent(SETTINGS_SECTION_EVENT, { detail: id }));
}
