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
// A FILE FROM DRIVE IS UNTRUSTED. Only allowlisted keys are read, each value must have its setting's type (a string at
// most 200 characters), and stamps must be finite; anything else is dropped. Applying goes through `saveSettings`, whose
// read (`loadSettings`) normalizes the values it knows, and fires the event the open Studio listens to.

import type { MergeHooks } from '@/lib/drive-sync/engine';
import { SETTINGS_PATH } from '@/lib/drive-sync/scope';
import type { VaultHandle } from '@/lib/vault/types';

/** The settings that roam (`StudioSettings` keys). */
export const ROAMING_SETTINGS = ['validation', 'pageNumbers', 'headerFooter', 'language', 'readHintSeen', 'handleStyle', 'pdfPages', 'pdfWriter', 'overflowMarker', 'lensDefaults', 'intentSearch', 'imageModel', 'imageLook', 'calloutGrid'] as const;
export type RoamingKey = (typeof ROAMING_SETTINGS)[number];
const ROAMING = new Set<string>(ROAMING_SETTINGS);
const MAX_STRING = 200;
const MAX_FILE_BYTES = 64 * 1024;

export type SettingEntry = { value: boolean | string; at: number; by: string };
export type SettingsFile = { v: 1; keys: Partial<Record<RoamingKey, SettingEntry>> };

function okValue(v: unknown): v is boolean | string {
	return typeof v === 'boolean' || (typeof v === 'string' && v.length <= MAX_STRING);
}

/** A settings file's text, checked; unknown keys and bad entries dropped. Null when it is not a settings file. */
export function parseSettingsFile(text: string): SettingsFile | null {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return null;
	}
	if (!raw || typeof raw !== 'object' || (raw as { v?: unknown }).v !== 1) return null;
	const keys = (raw as { keys?: unknown }).keys;
	if (!keys || typeof keys !== 'object' || Array.isArray(keys)) return null;
	const out: SettingsFile = { v: 1, keys: {} };
	for (const [k, e] of Object.entries(keys as Record<string, unknown>)) {
		if (!ROAMING.has(k) || !e || typeof e !== 'object') continue;
		const { value, at, by } = e as Record<string, unknown>;
		if (!okValue(value) || typeof at !== 'number' || !Number.isFinite(at) || typeof by !== 'string' || by.length > 128) continue;
		out.keys[k as RoamingKey] = { value, at, by };
	}
	return out;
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
export function stampSettings(file: SettingsFile | null, current: Record<string, unknown>, stored: Record<string, unknown>, now: number, by: string): SettingsFile | null {
	const next: SettingsFile = { v: 1, keys: { ...(file?.keys ?? {}) } };
	let changed = false;
	for (const k of ROAMING_SETTINGS) {
		const v = current[k];
		if (!okValue(v)) continue;
		const had = next.keys[k];
		if (had ? had.value === v : !(k in stored)) continue;
		next.keys[k] = { value: v, at: Math.max(now, (had?.at ?? Number.NEGATIVE_INFINITY) + 1), by };
		changed = true;
	}
	return changed ? next : null;
}

/** Merge Drive's copy into this device's, key by key. `adopt`: the settings to apply here. `ahead`: this device's copy
 *  holds a winning entry Drive's lacks, so the merged file goes up. */
export function mergeSettings(local: SettingsFile | null, remote: SettingsFile): { merged: SettingsFile; adopt: Partial<Record<RoamingKey, boolean | string>>; ahead: boolean } {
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
			if (!l || l.value !== r.value) adopt[k] = r.value;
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
	return {
		owns: (path) => path === SETTINGS_PATH,
		async publish() {
			const file = await readFile(vault);
			const next = stampSettings(file, io.current(), io.stored(), io.now(), await vault.deviceId());
			if (next) await vault.write(SETTINGS_PATH, settingsBytes(next));
		},
		async merge(_path, bytes) {
			if (bytes.byteLength > MAX_FILE_BYTES) return null;
			const remote = parseSettingsFile(new TextDecoder().decode(bytes));
			if (!remote) return null;
			const { merged, adopt, ahead } = mergeSettings(await readFile(vault), remote);
			if (Object.keys(adopt).length) io.apply(adopt);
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
