// DECK LINT — the authoring linter run on the deck TEXT, for the mode that has no CodeMirror.
//
// The Source editor (Editor.tsx) lints inside CodeMirror and owns Fix all there. Compose has no
// such pass, so before 2026-11-10 the Studio's Fix all button did nothing in Compose and the
// count behind it fell back to the unknown-component estimate. Compose is now the default
// (2026-11-10-compose-first.md), so this module gives the Studio the same two answers from the
// text: how many findings, how many fixable, and the text with every fix applied. It runs the
// same kernel (lib/authoring/lint-core through the authoring door, HARD RULE #7) with the same
// vocabulary the Editor builds, through `studioVocabSets`, which both callers share.
//
// Loaded on demand (StudioShell imports it with `import()`): the lint core is 256 KB the first
// slide does not need.

import { buildVocabSets } from '@/lib/editor-diagnostics.js';
import type { FixRefusal } from '@/lib/fix-all-notice';
import { followDeckAdmission } from '@/lib/plugin-admission';

// biome-ignore lint/suspicious/noExplicitAny: the bundled CJS lint kernel.
type LintCore = any;
// biome-ignore lint/suspicious/noExplicitAny: the lint vocabulary is the kernel's own JSON shape.
type LintVocab = any;
// biome-ignore lint/suspicious/noExplicitAny: the kernel's vocabulary sets.
export type VocabSets = any;

let core: LintCore = null;
let loading: Promise<LintCore> | null = null;

/** The lint core once it has loaded, else null (a synchronous peek, for the Editor's completions). */
export const lintCoreNow = (): LintCore => core;

/** Load the lint core once; every caller shares the one promise. Resolves null if it cannot load. */
export function loadLintCore(): Promise<LintCore> {
	if (core) return Promise.resolve(core);
	loading ??= import('@/playground/authoring-door.js')
		.then((door) => door.loadAuthoring())
		.then((m) => {
			core = m.lintCore;
			return core;
		})
		.catch(() => {
			loading = null;
			return null;
		});
	return loading;
}

/**
 * The vocabulary the Studio lints against: the shipped lint vocab, plus the author's saved layouts,
 * finishes and palettes, so none of those is flagged unknown. ONE builder for both editors' passes.
 */
export function studioVocabSets(lintVocab: LintVocab, extra: { names?: readonly string[]; finishValues?: readonly string[]; palettes?: readonly string[] }): VocabSets | null {
	if (!lintVocab?.names) return null;
	const sets = buildVocabSets(lintVocab);
	// Your saved local layouts are first-class names, not unknown ones. (Built-in `names` stays authoritative.)
	for (const n of extra.names ?? []) sets.names.add(n);
	// The finish VALUE vocabulary (built-ins + saved, already prefixed), so `finish: <value>` is not flagged
	// `unknown-finish`. The bare slug of a prefixed saved value (`finish-shu` → `shu`) is accepted too, so a deck
	// authored before the prefix convention does not false-warn.
	const finishes = extra.finishValues ?? [];
	if (finishes.length) {
		const more = finishes.flatMap((v) => (v.startsWith('finish-') ? [v, v.slice('finish-'.length)] : [v]));
		sets.finishNames = [...(sets.finishNames || []), ...more];
	}
	// A palette the author saved is a theme this deck can name; the lint vocab carries only the shipped ones.
	const palettes = extra.palettes ?? [];
	if (palettes.length) sets.paletteNames = [...(sets.paletteNames || []), ...palettes];
	return sets;
}

/** Findings and fixable findings in `text`, or null when the pass could not run (never a made-up zero); undefined when a
 *  newer pass replaced this one before it ran (its text is stale; the caller drops it).
 *
 *  OFF THE MAIN THREAD. The pass runs in the Studio's lint worker (lint/lint-client.js), on the `compose-count` lane, as
 *  the Source editor's does. Loading the core here instead put its 256 KB, and a whole-deck lint, on the main thread
 *  about a second after every Compose boot (engineering/decisions/2026-12-19-studio-lighthouse.md, task 4). Where no
 *  worker can run (`{ fallback }`), it lints here, as it always did. */
export async function lintCounts(text: string, sets: VocabSets): Promise<{ total: number; fixable: number } | null | undefined> {
	const count = (findings: Array<{ autofixable?: boolean }>) => ({ total: findings.length, fixable: findings.filter((f) => f?.autofixable).length });
	let off: Awaited<ReturnType<typeof import('./lint/lint-client.js')['lintOffThread']>>;
	try {
		const { lintOffThread } = await import('./lint/lint-client.js');
		off = await lintOffThread('compose-count', text, sets);
	} catch {
		off = { fallback: true };
	}
	if ('superseded' in off) return undefined;
	if ('threw' in off) return null;
	if ('findings' in off) return count(off.findings);
	const c = await loadLintCore();
	if (!c) return null;
	try {
		followDeckAdmission(text);
		return count(c.lintTextWith(text, sets));
	} catch {
		return null;
	}
}

/**
 * The deck with every autofixable finding applied, plus what was applied and refused; null if the core cannot
 * load. `read` is called AFTER the loads, so a keystroke typed while the kernel arrived is kept (as Editor.fixAll).
 */
export async function fixAllText(read: () => string, sets: VocabSets): Promise<{ before: string; text: string; applied: number; skipped: FixRefusal[] } | null> {
	const c = await loadLintCore();
	if (!c) return null;
	// The fix driver is a chunk of its own, fetched on the first press (lint-core `loadFixDriver`).
	await c.loadFixDriver();
	const before = read();
	// Marks the page from the moment the run has read the deck it fixes until it ends: what an e2e waits on before it
	// types "during the run" (HARD RULE #32), since the driver's chunk loads first and a keystroke before the read is kept.
	document.documentElement.dataset.fixAllRunning = '';
	// One task per driver pass (lint-core `fixAllDetailed` with a pause), so the page is not frozen while it runs.
	const res = await c.fixAllDetailed(before, sets, true);
	return { before, text: res.text, applied: res.applied.length, skipped: res.skipped };
}

/** What Compose's pass last linted: the text and the vocabulary it used. */
export type Linted = { text: string; vocab: unknown; extras: unknown };

/**
 * COMPOSE'S PASS, for the Studio shell (moved here so its logic is not in the startup bundle). Lints the text `read`
 * returns unless `last` already covers it, and returns the new record and counts; undefined means nothing to do.
 */
export async function composeLintPass(read: () => string, last: Linted, lintVocab: LintVocab, extras: Parameters<typeof studioVocabSets>[1]): Promise<{ linted: Linted; counts: { total: number; fixable: number } | null } | undefined> {
	const sets = studioVocabSets(lintVocab, extras);
	const text = read();
	if (sets && last.text === text && last.vocab === lintVocab && last.extras === extras) return undefined;
	const counts = sets ? await lintCounts(text, sets) : null;
	// Replaced by a newer pass before it ran: nothing to record, and the newer pass answers.
	if (counts === undefined) return undefined;
	return { linted: { text, vocab: lintVocab, extras }, counts };
}

/**
 * FIX ALL IN COMPOSE, for the Studio shell: fixes the text `read` returns, hands the result to `apply` only when the
 * text has not changed meanwhile (one undo step, the caller's), and tells the author what was fixed and refused.
 */
export async function fixAllCompose(read: () => string, lintVocab: LintVocab, extras: Parameters<typeof studioVocabSets>[1], apply: (text: string, on: string) => void, notify: (msg: string) => void): Promise<void> {
	// One run at a time: a second press while the passes run would start a second run on the same text, and its
	// result would then read as stale against the first run's write.
	if (composeFixRunning) return;
	composeFixRunning = true;
	try {
		await fixAllComposeOnce(read, lintVocab, extras, apply, notify);
	} finally {
		composeFixRunning = false;
		delete document.documentElement.dataset.fixAllRunning;
	}
}

let composeFixRunning = false;

async function fixAllComposeOnce(read: () => string, lintVocab: LintVocab, extras: Parameters<typeof studioVocabSets>[1], apply: (text: string, on: string) => void, notify: (msg: string) => void): Promise<void> {
	const sets = studioVocabSets(lintVocab, extras);
	const res = sets ? await fixAllText(read, sets) : null;
	if (!res) {
		notify('The checker could not load, so nothing was fixed.');
		return;
	}
	// The author may have typed while the passes ran: write only onto the text they were computed from, and say so
	// when that text is gone (the notice used to report fixes that were never written).
	const stale = read() !== res.before;
	if (!stale && res.text !== res.before) apply(res.text, res.before);
	(await import('@/lib/fix-all-notice')).announceFixAll({ applied: res.applied, skipped: res.skipped, stale }, notify);
}
