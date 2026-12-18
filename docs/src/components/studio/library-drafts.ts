// AN UNSAVED DRAFT SURVIVES WALKING AWAY (design/editorial.md §Studio buttons that commit; the Pentimento page §6). The
// Library details form writes where Undo cannot reach, so it is staged: Cancel and Save. Leaving it any other way (Escape,
// a tap outside, the close button, the tab closing) is not a choice, so it keeps what was typed here, on this device, and
// the form says so when it opens again: "Unsaved draft from 3:42", with Discard. Nothing asks "Discard changes?".
//
// A draft holds only the fields the person changed, each with the value it was changed FROM: a field the record has
// changed since (the chat wrote a description meanwhile) is not overwritten by a draft that never saw the new value.
// No secret is ever stored here: these forms hold a photo's name, description, credit and date.

export type DraftFields = { name?: string; caption?: string; credit?: string; taken?: string };
type Field = keyof DraftFields;
const FIELDS: Field[] = ['name', 'caption', 'credit', 'taken'];
type Draft = { t: number; was: DraftFields; now: DraftFields };

export const LIBRARY_DRAFTS_LS = 'lattice-library-drafts';

function load(): Record<string, Draft> {
	try {
		const raw = localStorage.getItem(LIBRARY_DRAFTS_LS);
		const all = raw ? (JSON.parse(raw) as unknown) : {};
		return all && typeof all === 'object' && !Array.isArray(all) ? (all as Record<string, Draft>) : {};
	} catch {
		return {};
	}
}
function store(all: Record<string, Draft>): void {
	try {
		if (Object.keys(all).length) localStorage.setItem(LIBRARY_DRAFTS_LS, JSON.stringify(all));
		else localStorage.removeItem(LIBRARY_DRAFTS_LS);
	} catch {
		// Storage refused: the draft lives only as long as this form; nothing else depends on it.
	}
}

/** Keep the fields of `now` that differ from `base`, for the record `id`; no difference clears its draft. */
export function keepDraft(id: string, base: Required<DraftFields>, now: Required<DraftFields>, t = Date.now()): void {
	const all = load();
	const was: DraftFields = {};
	const changed: DraftFields = {};
	for (const k of FIELDS) {
		if (now[k] === base[k]) continue;
		was[k] = base[k];
		changed[k] = now[k];
	}
	// The draft keeps the time it was first kept: "from 3:42" is when the typing was left, not the last close.
	if (Object.keys(changed).length) all[id] = { t: all[id]?.t ?? t, was, now: changed };
	else delete all[id];
	store(all);
}

/**
 * The draft for `id` laid over the record as it is now: each kept field whose record value is still the one it was
 * changed from. A field the record has changed since is left to the record. Null when nothing applies.
 */
export function readDraft(id: string, base: Required<DraftFields>): { t: number; fields: DraftFields } | null {
	const d = load()[id];
	if (!d || typeof d.t !== 'number' || !d.now || !d.was) return null;
	const fields: DraftFields = {};
	for (const k of FIELDS) {
		const v = d.now[k];
		if (typeof v !== 'string' || d.was[k] !== base[k] || v === base[k]) continue;
		fields[k] = v;
	}
	return Object.keys(fields).length ? { t: d.t, fields } : null;
}

/** The form's values to open with: the record's, with any draft for `id` laid over them, and when that draft was kept. */
export function draftOver(id: string | undefined, base: Required<DraftFields>): { values: Required<DraftFields>; t: number | null } {
	const d = id ? readDraft(id, base) : null;
	return { values: { ...base, ...d?.fields }, t: d ? d.t : null };
}

export function dropDraft(id: string): void {
	const all = load();
	if (!(id in all)) return;
	delete all[id];
	store(all);
}

/** Clearing the Library clears every draft: there is no record left to hold one. */
export function clearDrafts(): void {
	store({});
}

/** "3:42", the draft's time as the form shows it. */
export function draftTime(t: number, locale?: string): string {
	return new Date(t).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}
