// The pages that define the slide record keep the record's name when HTML comments are stripped
// (#3522 E2-S07, owner's option b). An indexer that unescapes a page and then deletes every
// `<!-- … -->` turned "`<!-- @meta{layout=NAME} -->`, the slide's record, picks the component" into
// ", the slide's record, picks the component": the one token an agent needs was gone. Each
// defining sentence now also names the record as `@meta{…}`, with no comment syntax. This test
// strips comments from the page source the way such an indexer does, then checks that each
// defining sentence still carries the name. Other mentions on these pages may stay comment-only;
// the agent kits are #3736.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DOCS = join(import.meta.dirname, '..', 'src', 'content', 'docs');

/**
 * Page text as a comment-stripping indexer leaves it: every `<!-- … -->` gone, code spans included.
 * Stripped until nothing changes, so a comment that a removal splices together is removed too. This
 * models a reader, not a sanitizer: nothing here reaches a rendered page.
 */
const stripComments = (text) => {
	let out = text;
	for (let prev = ''; prev !== out; ) {
		prev = out;
		out = out.replace(/<!--[\s\S]*?-->/g, '');
	}
	return out.replace(/\s+/g, ' ');
};

// [page, the defining sentence as it reads after the strip]. A regex, so line wrapping and
// Markdown emphasis around the name do not matter.
const DEFINITIONS = [
	['guides/authoring.md', /The slide's record, `@meta\{layout=NAME\}`\*\*, picks the component for that slide/],
	['guides/authoring.md', /A slide's `@meta\{layout=NAME\}` record \(``\) and its eyebrow are written \*above\*/],
	['guides/authoring.md', /`class=` in its `@meta\{…\}` record \(``\): the slide's classes are added to the deck's/],
	['getting-started.md', /a `@meta\{layout=…\}` record picks the layout/],
	['spec/lfm.md', /the §2\.1 slide record, `@meta\{layout=…\}` written inside an HTML comment \(``\), replaces 1\.1's `_class`/],
];

describe('the slide record survives a comment-stripping indexer', () => {
	for (const [page, sentence] of DEFINITIONS) {
		it(`${page}: ${sentence.source.slice(0, 48)}…`, () => {
			expect(stripComments(readFileSync(join(DOCS, page), 'utf8'))).toMatch(sentence);
		});
	}
	it('the strip removes a comment-only mention, which is why the plain name is needed', () => {
		expect(stripComments("`<!-- @meta{layout=NAME} -->`, the slide's record")).toBe("``, the slide's record");
	});
});
