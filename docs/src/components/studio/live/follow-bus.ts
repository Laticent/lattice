// The seam between a screen and the Live session, so a new thing to follow is one hook call in the
// component that owns it and nothing is plumbed through the Studio's props.
//
//   useViewKey('section', tab)        the component SAYS where it is (the live session shows it to the others)
//   useAppliedKey('section', setTab)  the component is TOLD where the person it follows is
//
// This file is small and always loaded; the session code that talks to Tavola loads on demand and
// shares this one instance. The session decides WHEN a value may be applied (one typing gate for
// everything Follow does); a component only decides HOW. Design: engineering/decisions/2026-10-21-follow-over-tavola.md §6–§7.

import * as React from 'react';
import { settingLabelEntries } from '../../../lib/setting-label';

/**
 * The settings rows a person can be seen to be in, and whose changes can be named: each is the slug of a row label
 * written in the code (never text a person typed). `follow-keys.test.ts` re-reads the Studio source and fails
 * when a row is added without joining this list, so a new row either rings for a follower or is left out on purpose.
 */
export const FOCUS_ROWS = [
	'accent', 'agenda', 'agenda-pages', 'agenda-style', 'ai-lang', 'align', 'align-horizontal', 'author',
	'align-vertical', 'canvas', 'card-lift', 'card-spectrum',
	'card-spectrum-edge', 'card-spectrum-weight', 'card-tag', 'card-tag-align', 'card-tag-color',
	'card-tag-placement', 'card-tag-size', 'chart-finish', 'claim', 'class', 'clean-slide', 'color-mode',
	'compact', 'corners', 'debug', 'deck-name', 'default-slide-class', 'delivery', 'drawing', 'eyebrow',
	'finish', 'finish-mask', 'finish-name', 'finish-strength', 'fit', 'footer', 'glossary', 'header', 'heading-rule', 'headline', 'headline-align',
	'headline-alignment', 'hide-footer', 'hide-header', 'hide-logo', 'hide-page-number', 'hide-rail',
	'image-card', 'image-card-backing', 'image-card-density', 'image-card-ink', 'image-card-placement',
	'image-card-shape', 'image-card-size', 'inline-code', 'inline-validation', 'lang', 'logo', 'logo-color',
	'logo-placement', 'logo-scope', 'logo-size', 'logo-style', 'marks', 'meta', 'meta-line', 'motion',
	'motion-speed', 'motion-style', 'pace', 'pagination', 'palette', 'play', 'player-motion', 'progress-track',
	'progress-track-placement', 'progress-track-style', 'remove-reader-view', 'rename', 'shape',
	'size', 'slide-corners', 'slide-splitting', 'spectrum', 'spectrum-edge', 'spectrum-weight', 'speed',
	'split', 'stamp-shape', 'status-shape', 'style', 'terms', 'theme', 'trim-spectrum',
	'type-scale', 'typography', 'venue',
	// The Content tab's switches (switch-controls.ts `CONTENT_SWITCHES`), drawn from the table, not typed labels.
	'below-note', 'heading-period', 'table-row-label', 'pane-spine', 'callouts', 'hide-the-deck-s-tints',
] as const;
const ROW_SET: ReadonlySet<string> = new Set(FOCUS_ROWS);
/** The row id for a label, or null when the label is not one of the listed rows (a dynamic or user-named one).
 *  A toggle writes "Section rail on" / "Section rail off": the row is "Section rail". */
export const rowIdOf = (label: string): string | null => {
	const id = labelRowId(label);
	if (ROW_SET.has(id)) return id;
	const bare = labelRowId(label.replace(/\s+(on|off)$/i, ''));
	return ROW_SET.has(bare) ? bare : null;
};
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** A front-matter key's display name, as a slug, back to its key ("ai-language" → "ai-lang"), so a
 *  write labeled with the name a row shows lands on the row's key-based id. */
const KEY_OF_LABEL: ReadonlyMap<string, string> = new Map(
	settingLabelEntries().map(([key, label]) => [slug(label), key] as [string, string]),
);
/** The row id a label names: a key's display name maps to its key; any other label is its slug. */
export const labelRowId = (label: string): string => {
	const id = slug(label);
	return KEY_OF_LABEL.get(id) ?? id;
};
/** A row id as words: a key's display name ("Card Lift"), else the id spelled out ("Card spectrum edge"). */
export const rowName = (id: string): string =>
	settingLabelEntries().find(([key]) => key === id)?.[1] ?? id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ');

/** Where a Present is, as the presenter sees it. */
/** `step`: the shown slide's step of a walk; absent at rest. */
export type PresentPlace = { idx: number; page: number; lens: string; hash?: string; step?: number };
/** What a screen reports, by key. */
export type LocalValues = {
	inspector: string;
	section: string;
	present: PresentPlace;
	/** The settings row with focus. A place, never a value: what is typed or picked there stays private. */
	focus: string;
	/** The Settings sheet is open, and its section. Shown to others, never applied (it holds a person's own keys and data). */
	shown: 'setup';
	setupTab: string;
	/** The last settings row this person changed, with a counter so each change is seen. Row name only, never the value. */
	changed: { what: string; n: number };
};
/** What the session tells a screen, by key. A `present` also names who it follows; `null` means "stop". */
export type AppliedValues = { inspector: string; section: string; present: PresentPlace & { by: string } };
/** What the person followed shows right now, for a screen that wants to mark it (the ghost ring). */
export type Leader = { name: string; focus: string | null; inspector: 'deck' | 'slide' | null; sameSlide: boolean };
export type BusKey = keyof LocalValues;
/** The keys a screen can be told to move for (the rest are only ever shown). */
export type ApplyKey = keyof AppliedValues;

type LocalSub = <K extends BusKey>(key: K, value: LocalValues[K] | null) => void;
type ApplySub = <K extends ApplyKey>(key: K, value: AppliedValues[K] | null) => void;
/** A value applied this recently is replayed to a component that mounts after it (a panel opened by the
 *  same Follow step that names its section). */
const REPLAY_MS = 3000;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const local = new Map<BusKey, unknown>();
const applied = new Map<ApplyKey, { value: unknown; at: number }>();
const localSubs = new Set<LocalSub>();
const applySubs = new Set<ApplySub>();

let leader: Leader | null = null;
const leaderSubs = new Set<() => void>();

export const followBus = {
	/** The session tells screens where the person it follows is looking (not an instruction to move). */
	setLeader(next: Leader | null) {
		if (same(leader, next)) return;
		leader = next;
		for (const s of [...leaderSubs]) s();
	},
	getLeader: (): Leader | null => leader,
	onLeader(cb: () => void) {
		leaderSubs.add(cb);
		return () => void leaderSubs.delete(cb);
	},
	/** A component reports where it is. `null` means it is not showing that thing. */
	setLocal<K extends BusKey>(key: K, value: LocalValues[K] | null) {
		if (same(local.get(key) ?? null, value)) return;
		if (value === null) local.delete(key);
		else local.set(key, value);
		for (const s of [...localSubs]) s(key, value);
	},
	getLocal: <K extends BusKey>(key: K): LocalValues[K] | null => (local.get(key) as LocalValues[K] | undefined) ?? null,
	onLocal(cb: LocalSub) {
		localSubs.add(cb);
		return () => void localSubs.delete(cb);
	},
	/** The session moves this screen to where the person it follows is (`null`: back out of it). */
	apply<K extends ApplyKey>(key: K, value: AppliedValues[K] | null) {
		applied.set(key, { value, at: Date.now() });
		for (const s of [...applySubs]) s(key, value);
	},
	/** What the session last applied for `key`, so a change a person makes themselves can be told from it. */
	lastApplied: <K extends ApplyKey>(key: K): AppliedValues[K] | null => (applied.get(key)?.value as AppliedValues[K] | undefined) ?? null,
	onApply(cb: ApplySub) {
		applySubs.add(cb);
		return () => void applySubs.delete(cb);
	},
	freshApplied: <K extends ApplyKey>(key: K): AppliedValues[K] | null => {
		const a = applied.get(key);
		return a && Date.now() - a.at < REPLAY_MS ? ((a.value as AppliedValues[K] | null) ?? null) : null;
	},
	/** Forget what was applied (a follow began or a session ended), keeping what screens report. */
	forgetApplied() {
		applied.clear();
	},
	/** Forget everything (tests). */
	reset() {
		local.clear();
		applied.clear();
		leader = null;
	},
};

/**
 * Say where this component is, while `value` is not null/undefined. Two components may report the same key (the Deck
 * and Slide panels both report `section`), and only one is showing at a time, so a component clears only what it set
 * itself: it never wipes the other one's value, whichever order React runs their effects in.
 */
export function useViewKey<K extends BusKey>(key: K, value: LocalValues[K] | null | undefined) {
	// An object value is compared by content, so a new object each render does not re-report.
	const stable = JSON.stringify(value ?? null);
	const mine = React.useRef<unknown>(null);
	const release = React.useCallback(() => {
		if (mine.current !== null && same(followBus.getLocal(key), mine.current)) followBus.setLocal(key, null);
		mine.current = null;
	}, [key]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `stable` stands for `value`.
	React.useEffect(() => {
		if (value === null || value === undefined) {
			release();
			return;
		}
		mine.current = value;
		followBus.setLocal(key, value);
	}, [key, stable, release]);
	React.useEffect(() => release, [release]);
}

/** `useViewKey` for a value the shell does not render: what is open behind a gate (studio/open-gate.tsx). */
export function ViewKey<K extends BusKey>({ name, value }: { name: K; value: LocalValues[K] | null }): null {
	useViewKey(name, value);
	return null;
}

/** Be moved when the session applies a value for `key`. `handler` should be cheap and idempotent. */
export function useAppliedKey<K extends ApplyKey>(key: K, handler: (value: AppliedValues[K] | null) => void) {
	const ref = React.useRef(handler);
	ref.current = handler;
	React.useEffect(() => {
		const fresh = followBus.freshApplied(key);
		if (fresh !== null) ref.current(fresh);
		return followBus.onApply((k, v) => {
			if ((k as ApplyKey) === key) ref.current(v as AppliedValues[K] | null);
		});
	}, [key]);
}

/** What the person this browser follows is looking at, or null when it follows no one. */
export function useLeader(): Leader | null {
	return React.useSyncExternalStore(followBus.onLeader, followBus.getLeader, () => null);
}

/**
 * A settings row's part in Follow: `props` go on its root (they say which row has focus), and `ghost` is the name of
 * the person we follow while they are in this row, else null. Only a listed row takes part (`FOCUS_ROWS`). `scope` is
 * the panel the row lives in: sixteen labels exist in both the Deck and Slide panels, so a ring needs the leader to be
 * in the same panel (and, for a Slide row, on the same slide).
 */
export function useFollowRow(label: string, scope: 'deck' | 'slide') {
	const id = rowIdOf(label);
	const leader = useLeader();
	const props = React.useMemo(
		() =>
			id
				? {
						onFocusCapture: () => followBus.setLocal('focus', id),
						onBlurCapture: (e: React.FocusEvent<HTMLElement>) => {
							const to = e.relatedTarget as HTMLElement | null;
							if (e.currentTarget.contains(to)) return;
							// A dropdown's menu lives in a portal outside the row: the row is still where they are while it is open.
							if (to?.closest('[data-radix-popper-content-wrapper],[role="listbox"],[role="menu"]')) return;
							followBus.setLocal('focus', null);
						},
					}
				: {},
		[id],
	);
	const ghost = id && leader?.focus === id && leader.inspector === scope && (scope === 'deck' || leader.sameSlide) ? leader.name : null;
	return { props, ghost };
}
