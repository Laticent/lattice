// The display name of a front-matter key, or of one of its axes ("Card Lift", "Strength"), read
// from the key's own row in lib/core/deck-settings.js. Every settings row the Studio draws for a
// key takes its words from here, never a hand-typed string, so a label cannot drift from its key
// (engineering/decisions/2026-11-21-plain-english-key-renames.md §D3).
import deckSettings from '../../../lib/core/deck-settings.js';

export const settingLabel: (key: string, axis?: string) => string = deckSettings.settingLabel;
