// @vitest-environment node
// The chat reads Lente's built-in `chat` lens (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.5; the
// Lente plan's PR 7): `deckSlides` is every written slide, hidden ones included, by its written place, from one Doc it
// advances source to source. It must give the slides and numbers the kernel split gave (lib/core/slide-boundaries.mjs,
// through ./ai/mastro-edits.js), so no slide the chat names moves.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { slideCount, splitTopLevel } from './ai/mastro-edits.js';
import { deckSlides } from './mastro-agent';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

/** The kernel split the chat read before: the last `slideCount` top-level chunks, a blank deck none. */
function kernelSlides(source: string): string[] {
	const all = splitTopLevel(source) as string[];
	const out = all.slice(all.length - (slideCount(source) as number)).map((s) => s.trim());
	return out.every((s) => !s) ? [] : out;
}

/** Every Markdown deck under the folders the repo keeps decks in. */
function decks(): [string, string][] {
	const out: [string, string][] = [];
	const walk = (dir: string) => {
		for (const f of readdirSync(dir)) {
			if (f === 'node_modules' || f.startsWith('.')) continue;
			const p = join(dir, f);
			if (statSync(p).isDirectory()) walk(p);
			else if (f.endsWith('.md')) out.push([p.slice(ROOT.length + 1), readFileSync(p, 'utf8')]);
		}
	};
	for (const d of ['examples', 'test/integration/baseline-decks']) walk(join(ROOT, d));
	return out;
}

describe('the chat reads the `chat` lens', () => {
	const all = decks();
	it('reads the slides the kernel split read, on every deck in examples/ and the baseline decks', () => {
		expect(all.length).toBeGreaterThan(100);
		for (const [path, text] of all) expect(deckSlides(text), path).toEqual(kernelSlides(text));
	});

	it('one Doc carried across edits and across unrelated decks reads what a fresh read does', () => {
		// Alternate decks and edit each, so the held Doc is advanced over every kind of jump.
		const sample = all.filter((_, i) => i % 7 === 0).slice(0, 30);
		for (const [path, text] of sample) {
			for (const t of [text, `${text}\n\n---\n\n# Added`, text.replace(/\n---\n/, '\n'), '', text]) expect(deckSlides(t), path).toEqual(kernelSlides(t));
		}
	});

	it('a lead chunk of link definitions is no slide, as the kernel split read it (the checker on PR 7)', () => {
		for (const t of ['[a]: https://x.com\n\n---\n\n# One [a]\n\n---\n\n# Two\n', '---\ntitle: T\n---\n\n[a]: https://x.com\n\n---\n\n# One [a]\n\n---\n\n# Two\n']) {
			expect(deckSlides(t)).toEqual(kernelSlides(t));
			expect(deckSlides(t)).toEqual(['# One [a]', '# Two']);
		}
	});

	it('a hidden slide is read, in its written place: the chat may address it', () => {
		const text = '# One\n\n---\n\n<!-- @meta{hide} -->\n\n# Two\n\n---\n\n# Three\n';
		expect(deckSlides(text)).toEqual(['# One', '<!-- @meta{hide} -->\n\n# Two', '# Three']);
	});

	it('the caller gets its own array: changing it changes nothing the next read returns', () => {
		const text = '# One\n\n---\n\n# Two\n';
		const first = deckSlides(text);
		first.pop();
		expect(deckSlides(text)).toEqual(['# One', '# Two']);
	});
});
