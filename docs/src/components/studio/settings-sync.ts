// The settings that roam (storage slice 8; engineering/decisions/2026-11-22-local-first-drive-storage.md §6.1, §6.3).
// The engine is lib/drive-sync/engine.ts; this module is its settings `MergeHooks`. Loaded only by the tab that syncs.
//
// THE FILE. `.lattice/settings.json`: `{ v: 1, keys: { <key>: { value, at, by } } }`, one entry per roaming setting,
// stamped with when (`at`, ms) and where (`by`, the device id) it was last set. Every device writes it, so the engine
// merges it: LAST WRITER WINS PER KEY (§6.3, Conflicts: "Settings"), the later `at`, ties to the larger `by`. Two
// devices that change different settings both keep both.
//
// CLOCKS. A change made here is stamped `max(now, the newest stamp this device has seen for that key + 1)`, so a change
// made after another device's arrived always wins over it, even when that device's clock runs ahead. Only two changes
// made before either device saw the other's are ordered by the clocks.
//
// WHICH SETTINGS. Only `ROAMING_SETTINGS`, an allowlist: a new setting stays on its device until someone adds it here.
// Kept per device: the posture dial and the editor mode (they suit a screen), and crash reports (consent is given on
// the device it covers). Never a candidate: API keys, model keys and secrets, which are not Studio settings at all.
//
// WHAT IS STAMPED. A setting this browser stored, and any later change to one (a reset to the default included, which
// writes the default as a stamped value, so it roams too). A default this browser never touched is not stamped, so a new
// device's defaults never overwrite the settings another device chose.
//
// A FILE FROM DRIVE IS UNTRUSTED. Only allowlisted keys are read, with a boolean or a short string and a finite stamp;
// anything else is dropped. A value is APPLIED only when it is valid for its setting in this build (`VALID`: a boolean
// for a switch, one of the choices for a picker, a well-formed language tag or model id). An entry this build cannot
// use (a choice a newer build added) is kept in the file and merged by its stamp like any other, so this device never
// overwrites a newer device's choice: it neither applies it nor stamps its own value over it.
//
// ONLY REAL CHANGES ARE STAMPED. After the first publish, a setting is stamped only when it changed here since the last
// publish (`seen`), so a value this build normalizes never goes out as a change. A setting changed here after a publish
// and before Drive's copy arrived is not overwritten by it: the next publish stamps it, later than Drive's.
// Applying goes through `saveSettings`, which fires the event the open Studio listens to.

import type { MergeHooks } from '@/lib/drive-sync/engine';
import { SETTINGS_PATH } from '@/lib/drive-sync/scope';
import type { VaultHandle } from '@/lib/vault/types';

/** The settings that roam (`StudioSettings` keys). */
export const ROAMING_SETTINGS = ['validation', 'pageNumbers', 'headerFooter', 'language', 'readHintSeen', 'handleStyle', 'pdfPages', 'pdfWriter', 'overflowMarker', 'lensDefaults', 'intentSearch', 'imageModel', 'imageLook', 'calloutGrid'] as const;
export type RoamingKey = (typeof ROAMING_SETTINGS)[number];
const ROAMING = new Set<string>(ROAMING_SETTINGS);
const bool = (v: unknown) => typeof v === 'boolean';
const oneOf =
	(...xs: string[]) =>
	(v: unknown) =>
		typeof v === 'string' && xs.includes(v);
/** What each setting may hold in this build (studio-store.ts `StudioSettings` and `loadSettings`). */
export const VALID: Record<RoamingKey, (v: unknown) => boolean> = {
	validation: bool,
	pageNumbers: bool,
	headerFooter: bool,
	readHintSeen: bool,
	lensDefaults: bool,
	intentSearch: bool,
	calloutGrid: bool,
	language: (v) => typeof v === 'string' && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/.test(v),
	handleStyle: oneOf('knob', 'reticle'),
	pdfPages: oneOf('png', 'jpeg'),
	pdfWriter: oneOf('text', 'photo'),
	overflowMarker: oneOf('author', 'reader'),
	imageModel: (v) => typeof v === 'string' && /^~?[\w.-]+\/[\w.:-]+$/.test(v),
	imageLook: oneOf('quick', 'careful', 'thorough'),
};
export const validFor = (k: RoamingKey, v: unknown) => VALID[k](v);
const MAX_STRING = 200;
const MAX_FILE_BYTES = 64 * 1024;

export type SettingEntry = { value: boolean | string; at: number; by: string };
export type SettingsFile = { v: 1; keys: Partial<Record<RoamingKey, SettingEntry>> };

function okValue(v: unknown): v is boolean | string {
	return typeof v === 'boolean' || (typeof v === 'string' && v.length <= MAX_STRING);
}

/** A settings file's text, checked; unknown keys and bad entries dropped. Null when it is not a settings file. */
export function parseSettingsFile(text: string): SettingsFile | null {
	const keys = fileKeys(text);
	if (!keys) return null;
	const out: SettingsFile = { v: 1, keys: {} };
	for (const [k, e] of Object.entries(keys)) {
		const entry = ROAMING.has(k) ? entryOf(e) : null;
		if (entry) out.keys[k as RoamingKey] = entry;
	}
	return out;
}

/** The `keys` object of a version-1 settings file, or null for anything else. */
function fileKeys(text: string): Record<string, unknown> | null {
	let raw: { v?: unknown; keys?: unknown } | null;
	try {
		raw = JSON.parse(text);
	} catch {
		return null;
	}
	const keys = raw && typeof raw === 'object' && raw.v === 1 ? raw.keys : null;
	return keys && typeof keys === 'object' && !Array.isArray(keys) ? (keys as Record<string, unknown>) : null;
}

/** One entry of the file, structurally checked (its value is checked against its key on apply), or null. */
function entryOf(e: unknown): SettingEntry | null {
	if (!e || typeof e !== 'object') return null;
	const { value, at, by } = e as Record<string, unknown>;
	const stamped = typeof at === 'number' && Number.isFinite(at) && typeof by === 'string' && by.length <= 128;
	return stamped && okValue(value) ? { value, at, by } : null;
}

/** The file's bytes: keys sorted, so two devices that hold the same settings write the same bytes (and stop sending). */
export function settingsBytes(f: SettingsFile): Uint8Array {
	const keys: Record<string, SettingEntry> = {};
	for (const k of Object.keys(f.keys).sort()) {
		const e = f.keys[k as RoamingKey] as SettingEntry;
		keys[k] = { value: e.value, at: e.at, by: e.by };
	}
	return new TextEncoder().encode(JSON.stringify({ v: 1, keys }));
}

const newer = (a: SettingEntry, b: SettingEntry) => a.at > b.at || (a.at === b.at && a.by > b.by);

/**
 * Stamp what changed here since `file` (this device's copy): every roaming setting whose current value differs from the
 * file's, and, for a key the file lacks, only one this browser stored (`stored`). Null when nothing changed.
 */
export function stampSettings(file: SettingsFile | null, current: Record<string, unknown>, stored: Record<string, unknown>, now: number, by: string, seen: Record<string, unknown> | null = null): SettingsFile | null {
	const next: SettingsFile = { v: 1, keys: { ...(file?.keys ?? {}) } };
	let changed = false;
	for (const k of ROAMING_SETTINGS) {
		const v = current[k];
		if (!validFor(k, v)) continue;
		const had = next.keys[k];
		if (seen) {
			// After the first publish: only what changed here since.
			if (seen[k] === v) continue;
		} else if (had ? had.value === v || !validFor(k, had.value) : !(k in stored)) continue; // a newer build's choice stands
		next.keys[k] = { value: v as boolean | string, at: Math.max(now, (had?.at ?? Number.NEGATIVE_INFINITY) + 1), by };
		changed = true;
	}
	return changed ? next : null;
}

/** Merge Drive's copy into this device's, key by key. `adopt`: the settings to apply here. `ahead`: this device's copy
 *  holds a winning entry Drive's lacks, so the merged file goes up. */
export function mergeSettings(local: SettingsFile | null, remote: SettingsFile, current: Record<string, unknown> | null = null): { merged: SettingsFile; adopt: Partial<Record<RoamingKey, boolean | string>>; ahead: boolean } {
	const merged: SettingsFile = { v: 1, keys: {} };
	const adopt: Partial<Record<RoamingKey, boolean | string>> = {};
	let ahead = false;
	for (const k of ROAMING_SETTINGS) {
		const l = local?.keys[k];
		const r = remote.keys[k];
		if (l && (!r || newer(l, r))) {
			merged.keys[k] = l;
			ahead = true;
		} else if (r) {
			merged.keys[k] = r;
			const here = current ? current[k] : l?.value;
			if (validFor(k, r.value) && here !== r.value) adopt[k] = r.value;
		}
	}
	return { merged, adopt, ahead };
}

/** What settings-sync needs from the Studio (studio-store in the app; plain objects in the tests). */
export interface SettingsIo {
	/** Every setting as the Studio reads it now (`loadSettings()`). */
	current(): Record<string, unknown>;
	/** The settings this browser stored (the raw stored object), so a never-touched default is not stamped. */
	stored(): Record<string, unknown>;
	/** Apply settings that won on another device (`saveSettings`). */
	apply(partial: Record<string, unknown>): void;
	now(): number;
}

async function readFile(vault: VaultHandle): Promise<SettingsFile | null> {
	try {
		return parseSettingsFile(await (await vault.read(SETTINGS_PATH)).text());
	} catch {
		return null;
	}
}

export function settingsSyncHooks(vault: VaultHandle, io: SettingsIo): MergeHooks {
	/** The settings as of the last publish: what "changed here since" is measured from. Null until the first publish. */
	let seen: Record<string, unknown> | null = null;
	return {
		owns: (path) => path === SETTINGS_PATH,
		async publish() {
			const file = await readFile(vault);
			const current = io.current();
			const next = stampSettings(file, current, io.stored(), io.now(), await vault.deviceId(), seen);
			if (next) await vault.write(SETTINGS_PATH, settingsBytes(next));
			seen = { ...current };
		},
		async merge(_path, bytes) {
			if (bytes.byteLength > MAX_FILE_BYTES) return null;
			const remote = parseSettingsFile(new TextDecoder().decode(bytes));
			if (!remote) return null;
			const current = io.current();
			// A setting changed here since the last publish keeps its value: the next publish stamps it after Drive's.
			const fresh = new Set(seen ? ROAMING_SETTINGS.filter((k) => seen?.[k] !== current[k]) : []);
			const { merged, adopt, ahead } = mergeSettings(await readFile(vault), remote, current);
			for (const k of fresh) delete adopt[k];
			if (Object.keys(adopt).length) {
				io.apply(adopt);
				if (seen) Object.assign(seen, adopt);
			}
			return { bytes: settingsBytes(merged), ahead };
		},
	};
}

/** The app's side: studio-store's settings, read and written as every other Studio control does. */
export async function studioSettingsIo(): Promise<SettingsIo> {
	const { loadSettings, saveSettings, SETTINGS_LS } = await import('./studio-store');
	return {
		current: () => loadSettings() as unknown as Record<string, unknown>,
		stored() {
			try {
				const raw = JSON.parse(localStorage.getItem(SETTINGS_LS) ?? '{}');
				return raw && typeof raw === 'object' ? raw : {};
			} catch {
				return {};
			}
		},
		apply: (partial) => saveSettings(partial),
		now: () => Date.now(),
	};
}
