// @vitest-environment node
// Compose's Fix-all count (deck-lint.ts `lintCounts`, `composeLintPass`) runs in the Studio's lint worker, so the lint core
// is not evaluated on the main thread at boot (engineering/decisions/2026-12-19-studio-lighthouse.md §S2). What the
// author sees must not change: the worker's findings give the same count the page core gives, a pass a newer one replaced
// records nothing (so no stale number replaces the shown one), a lint that threw is "no answer" (null, never a made-up zero),
// and with no worker the page core counts, as it always did. Counted, never timed (HARD RULE #32).
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Off = { findings: Array<{ autofixable?: boolean }> } | { threw: string } | { fallback: true } | { superseded: true };
const worker = vi.hoisted(() => ({ answer: null as unknown as Off, calls: [] as Array<[string | null, string]> }));
vi.mock('./lint/lint-client.js', () => ({
	lintOffThread: async (lane: string | null, text: string) => {
		worker.calls.push([lane, text]);
		return worker.answer;
	},
}));

const { composeLintPass, lintCounts, loadLintCore, studioVocabSets } = await import('./deck-lint');

const DECK = '---\npalette: indaco\n---\n\n<!-- @meta{class=titel} -->\n\n# One\n\n---\n\n## Two\n\nA claim.';
const core = await loadLintCore();
// A two-name vocabulary: `titel` is unknown, so the deck has a finding to count.
const lintVocab = { names: ['title', 'statement'] } as unknown as Parameters<typeof studioVocabSets>[0];

beforeEach(() => {
	worker.calls.length = 0;
});

describe('Compose lint count off the main thread', () => {
	it('counts the worker\'s findings exactly as the page core counts the same deck', async () => {
		const sets = studioVocabSets(lintVocab, {});
		expect(sets).not.toBeNull();
		const pageFindings: Array<{ autofixable?: boolean }> = core.lintTextWith(DECK, sets);
		expect(pageFindings.length).toBeGreaterThan(0);
		worker.answer = { findings: pageFindings };
		const counts = await lintCounts(DECK, sets);
		expect(worker.calls).toEqual([['compose-count', DECK]]);
		expect(counts).toEqual({ total: pageFindings.length, fixable: pageFindings.filter((f) => f.autofixable).length });
	});

	it('a pass a newer one replaced records nothing, so the shown count stays until the newer pass answers', async () => {
		worker.answer = { superseded: true };
		const last = { text: '', vocab: null, extras: null };
		expect(await lintCounts(DECK, studioVocabSets(lintVocab, {}))).toBeUndefined();
		expect(await composeLintPass(() => DECK, last, lintVocab, {})).toBeUndefined();
	});

	it('a lint that threw in the worker is no answer, never zero', async () => {
		worker.answer = { threw: 'boom' };
		expect(await lintCounts(DECK, studioVocabSets(lintVocab, {}))).toBeNull();
	});

	it('with no worker, the page core counts, as before', async () => {
		const sets = studioVocabSets(lintVocab, {});
		const want: Array<{ autofixable?: boolean }> = core.lintTextWith(DECK, sets);
		worker.answer = { fallback: true };
		expect(await lintCounts(DECK, sets)).toEqual({ total: want.length, fixable: want.filter((f) => f.autofixable).length });
	});
});
